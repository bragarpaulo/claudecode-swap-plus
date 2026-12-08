"use strict";
// Testes da "conta que acabou de bater o limite não é destino de troca" (servidor 2.11.2).
//
// O caso de 08/12/2026 17:58–18:08: com 13 contas Team recusadas, sobraram a 9 (Fable em 100%) e a 24 (sessão de 5h
// batida, mas a leitura de uso dela ainda velha, abaixo da linha). O grupo (NoteWin, Câmeras, Orca, OpenBot) ia da 9
// para a 24 pelo Fable; o Orca batia o limite da sessão na 24 e voltava todo mundo para a 9; o motor via o Fable da 9 e
// levava de novo para a 24 — dezenas de trocas em 10 min, às vezes a cada 2 s. Cada troca regrava o login no meio da
// conversa: o Orca mostrava "falha de conexão".
//
//   node --test server/test/limit-hit-hold.test.js

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Store } = require("../src/store");
const { Engine } = require("../src/engine");

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const START = Date.parse("2026-12-08T20:58:00Z"); // 17:58 de Brasília
const FABLE = "claude-fable-5-2";

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "swap-plus-limite-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const keyFile = path.join(dir, "master.key");
  fs.writeFileSync(keyFile, crypto.randomBytes(32).toString("hex"), { mode: 0o600 });
  const store = new Store({ dir: path.join(dir, "data"), keyFile });
  store.load();
  t.after(() => store.close());
  const clock = { t: START };
  const logs = [];
  const put = (...a) => logs.push(a.map(String).join(" "));
  const reads = {}; // número da conta → uso que a "Anthropic" devolve na próxima leitura
  const anthropic = { usage: async (token) => {
    const n = Number(String(token).replace("acesso-", ""));
    return reads[n] ? { ok: true, usage: reads[n] } : { ok: false, error: "transient", status: 500 };
  } };
  const engine = new Engine({ store, anthropic, now: () => clock.t, log: { info: put, warn: put, error: put, log: put }, env: { REFRESH_AHEAD_MIN: "120" } });
  return { store, clock, engine, logs, reads };
}

function usageOf(t, { session = 10, weekly = 40, fable = 10 } = {}) {
  return {
    fiveHour: { pct: session, resetsAt: new Date(t + 1 * HOUR).toISOString() },
    sevenDay: { pct: weekly, resetsAt: new Date(t + 5 * DAY).toISOString() },
    scoped: [{ name: "Fable", pct: fable, resetsAt: new Date(t + 5 * DAY).toISOString() }],
  };
}

function addAccount(ctx, number, use) {
  const t = ctx.clock.t;
  const usage = usageOf(t, use);
  ctx.store.state.accounts[String(number)] = {
    number,
    email: `c${number}@x.com`,
    orgUuid: `org-${number}`,
    cred: { accessToken: `acesso-${number}`, refreshToken: `login-${number}`, expiresAt: t + 8 * HOUR },
    gen: 1,
    lastRefreshAt: t,
    dead: null,
    disabled: false,
    priority: 0,
    usage,
    usageFetchedAt: t - 5 * MIN,
    usageError: null,
    lastGoodUsage: usage,
    lastGoodAt: t - 5 * MIN,
  };
}

function addDevice(ctx, id, assigned, extra = {}) {
  const d = { id, name: `Serviço ${id}`, platform: "linux", tokenHash: "0".repeat(64), createdAt: START, lastSeen: ctx.clock.t, assigned, lastSwitchAt: START - HOUR, lastSwitchBy: "auto", models: [FABLE], modelsAt: ctx.clock.t, held: { number: assigned, gen: 1 }, ...extra };
  ctx.store.state.devices[id] = d;
  return d;
}

function touch(ctx) {
  for (const d of Object.values(ctx.store.state.devices)) d.lastSeen = ctx.clock.t;
}

async function scenario(t) {
  const ctx = setup(t);
  await ctx.engine.setRules({ rules: { devicePlacement: "together", onModelLimit: "switchAccount", cooldownMin: 0 } });
  addAccount(ctx, 9, { session: 20, fable: 100 }); // Fable esgotado
  addAccount(ctx, 24, { session: 60, fable: 0 }); // a leitura é de antes: a sessão de 5h já acabou
  addDevice(ctx, "orca", 24);
  addDevice(ctx, "openbot", 24);
  return ctx;
}

test("bateu a sessão na 24, foi para a 9 (Fable esgotado): o motor não leva de volta para a 24 antes de reler o uso dela", async (t) => {
  const ctx = await scenario(t);
  const { engine, store, clock } = ctx;
  const res = await engine.limitHit("orca", "limite da sessão de 5h");
  assert.equal(res.switched, true);
  assert.equal(res.to, 9);
  assert.equal(store.state.devices.orca.assigned, 9);

  // Antes da 2.11.2: aqui o motor via o Fable da 9 em 100% e levava o grupo de volta para a 24 (o vai-e-volta).
  for (let i = 0; i < 6; i++) {
    clock.t += 30 * 1000;
    touch(ctx);
    engine.decideAll(clock.t);
    assert.equal(store.state.devices.orca.assigned, 9, `ficou na 9 (rodada ${i + 1})`);
    assert.equal(store.state.devices.openbot.assigned, 9);
  }
  const switches = engine.st.history.filter((h) => h.kind === "switch");
  assert.equal(switches.length, 1, "uma troca só (a do limite batido)");
});

test("passados 10 min sem leitura nova, continua fora; a leitura nova decide (esgotada: fica fora; com folga: volta a ser destino)", async (t) => {
  const ctx = await scenario(t);
  const { engine, store, clock, reads } = ctx;
  await engine.limitHit("orca", "limite da sessão de 5h");
  assert.equal(store.state.devices.orca.assigned, 9);
  const hitAt = clock.t;

  clock.t = hitAt + 11 * MIN;
  touch(ctx);
  assert.ok(engine.limitHitNumbers().includes(24), "sem leitura depois do limite: ainda fora");
  engine.decideAll(clock.t);
  assert.equal(store.state.devices.orca.assigned, 9);

  // A releitura mostra a sessão da 24 batida: fica fora pela própria leitura (o decide vê os 100%).
  reads[24] = usageOf(clock.t, { session: 100, fable: 0 });
  await engine.pollAccount(24);
  assert.ok(!engine.limitHitNumbers().includes(24), "a marca cai com a leitura nova");
  engine.decideAll(clock.t);
  assert.equal(store.state.devices.orca.assigned, 9, "a leitura mostra a sessão batida: não vai");

  // A sessão da 24 zerou: a leitura mostra folga e o grupo vai para ela (o Fable da 9 está esgotado).
  clock.t += 50 * MIN;
  touch(ctx);
  reads[24] = usageOf(clock.t, { session: 0, fable: 0 });
  await engine.pollAccount(24);
  reads[9] = usageOf(clock.t, { session: 20, fable: 100 });
  await engine.pollAccount(9);
  engine.decideAll(clock.t);
  assert.equal(store.state.devices.orca.assigned, 24);
  assert.equal(store.state.devices.openbot.assigned, 24);
});

test("leitura nova logo depois do limite não encurta os 10 min mínimos", async (t) => {
  const ctx = await scenario(t);
  const { engine, clock, reads } = ctx;
  await engine.limitHit("orca", "limite da sessão de 5h");
  clock.t += 1 * MIN;
  reads[24] = usageOf(clock.t, { session: 70, fable: 0 }); // a Anthropic ainda mostra abaixo da linha
  await engine.pollAccount(24);
  assert.ok(engine.limitHitNumbers().includes(24));
  clock.t += 10 * MIN;
  assert.ok(!engine.limitHitNumbers().includes(24), "10 min depois, com leitura nova: a marca cai");
  clock.t += 60 * MIN;
  assert.equal(engine.st.accounts["24"].limitHitAt, undefined, "marca vencida é apagada");
});

// ------------------------------------------------------------------ 2.12.0: a hora da renovação vem junto

test("limite da sessão com a hora de renovar: a conta fica fora da escolha até essa hora, mesmo com leitura nova sem a sessão (Max/Ultra)", async (t) => {
  const ctx = await scenario(t);
  const { engine, store, clock, reads } = ctx;
  const resetsAt = clock.t + 52 * MIN; // "resets 6:50pm"
  await engine.limitHit("orca", "limite da sessão de 5h", { resetsAt, limitType: "five_hour" });
  assert.equal(store.state.devices.orca.assigned, 9);
  assert.equal(engine.st.accounts["24"].limitHitUntil, resetsAt);

  // 20 min depois, a leitura nova vem sem a sessão de 5h (como nas contas Max/Ultra) e o Fable da 9 esgotado.
  clock.t += 20 * MIN;
  touch(ctx);
  reads[24] = { sevenDay: usageOf(clock.t).sevenDay, scoped: [{ name: "Fable", pct: 0, resetsAt: new Date(clock.t + 5 * DAY).toISOString() }] };
  await engine.pollAccount(24);
  assert.ok(engine.limitHitNumbers().includes(24), "a leitura não diz nada da sessão: vale a hora que o serviço mandou");
  engine.decideAll(clock.t);
  assert.equal(store.state.devices.orca.assigned, 9, "não volta para a 24 antes de renovar");

  // Passou da hora: volta a ser destino.
  clock.t = resetsAt + MIN;
  touch(ctx);
  reads[24] = { ...reads[24] };
  await engine.pollAccount(24);
  reads[9] = usageOf(clock.t, { session: 20, fable: 100 });
  await engine.pollAccount(9);
  assert.ok(!engine.limitHitNumbers().includes(24));
  assert.equal(engine.st.accounts["24"].limitHitUntil, undefined, "marca vencida é apagada");
  engine.decideAll(clock.t);
  assert.equal(store.state.devices.orca.assigned, 24);
});

test("limite de um modelo (Fable) com a hora de renovar não segura a conta até lá; hora absurda também não", async (t) => {
  const ctx = await scenario(t);
  const { engine, clock } = ctx;
  await engine.limitHit("orca", "limite do Fable", { resetsAt: clock.t + 2 * DAY, limitType: "seven_day_overage_included" });
  assert.equal(engine.st.accounts["24"].limitHitUntil, undefined, "limite de modelo: só os 10 min de sempre");
  await engine.limitHit("orca", "limite da sessão de 5h", { resetsAt: clock.t + 30 * DAY, limitType: "five_hour" });
  assert.equal(engine.st.accounts["9"].limitHitUntil, undefined, "mais de 8 dias à frente: dado estranho, não vale");
  await engine.limitHit("orca", "limite da sessão de 5h", { resetsAt: clock.t - MIN, limitType: "five_hour" });
  assert.equal(engine.st.accounts[String(engine.st.devices.orca.assigned)].limitHitUntil, undefined, "hora já passada: não vale");
  assert.ok(engine.stateFor("orca").features.includes("limit_reset"));
});
