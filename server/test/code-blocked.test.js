"use strict";
// Testes do "a organização desligou o Claude Code" (servidor 2.10.0).
//
// O caso de 08/12/2026 09:09: a organização Team (Grupo Facial Academy) passou a recusar o login pela assinatura —
// o Claude Code respondia 403 oauth_not_allowed_for_organization ("Your organization has disabled Claude subscription
// access for Claude Code") e a leitura de uso, "OAuth authentication is currently not allowed for this organization".
// O servidor não conhecia o erro: as trocas iam de uma conta Team para outra (todas bloqueadas) até a pessoa entrar à
// mão com uma conta pessoal.
//
//   node --test server/test/code-blocked.test.js

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Store } = require("../src/store");
const { Engine, CODE_BLOCK_TTL_MS } = require("../src/engine");
const { createAnthropic } = require("../src/anthropic");

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const START = Date.parse("2026-12-08T12:09:00Z"); // 09:09 de Brasília

function setup(t, usageReply = null) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "swap-plus-bloqueio-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const keyFile = path.join(dir, "master.key");
  fs.writeFileSync(keyFile, crypto.randomBytes(32).toString("hex"), { mode: 0o600 });
  const store = new Store({ dir: path.join(dir, "data"), keyFile });
  store.load();
  t.after(() => store.close());
  const clock = { t: START };
  const logs = [];
  const put = (...a) => logs.push(a.map(String).join(" "));
  const anthropic = { usage: async (token) => (usageReply ? usageReply(token) : { ok: false, error: "transient", status: 500 }) };
  const engine = new Engine({ store, anthropic, now: () => clock.t, log: { info: put, warn: put, error: put, log: put }, env: { REFRESH_AHEAD_MIN: "120" } });
  return { store, clock, engine, logs };
}

function addAccount(ctx, number, org, { weekly = 20, orgName = null, readAgo = 0 } = {}) {
  const t = ctx.clock.t;
  const usage = {
    fiveHour: { pct: 5, resetsAt: new Date(t + 3 * HOUR).toISOString() },
    sevenDay: { pct: weekly, resetsAt: new Date(t + 5 * DAY).toISOString() },
    scoped: [{ name: "Fable", pct: 10, resetsAt: new Date(t + 5 * DAY).toISOString() }],
  };
  ctx.store.state.accounts[String(number)] = {
    number,
    email: `c${number}@x.com`,
    orgUuid: org,
    orgName,
    cred: { accessToken: `acesso-${number}`, refreshToken: `login-${number}`, expiresAt: t + 8 * HOUR },
    gen: 1,
    lastRefreshAt: t,
    dead: null,
    disabled: false,
    priority: 0,
    usage,
    usageFetchedAt: t - readAgo,
    usageError: null,
    lastGoodUsage: usage,
    lastGoodAt: t,
  };
}

function addDevice(ctx, id, assigned, extra = {}) {
  const d = { id, name: `PC ${id}`, platform: "linux", tokenHash: "0".repeat(64), createdAt: START, lastSeen: ctx.clock.t, assigned, lastSwitchAt: 0, lastSwitchBy: "auto", models: [], held: { number: assigned, gen: 1 }, ...extra };
  ctx.store.state.devices[id] = d;
  return d;
}

test("motor, juntos: um serviço vê o bloqueio — saem a conta e as da organização sem leitura boa recente; a que leu bem há pouco continua", async (t) => {
  const ctx = setup(t);
  const { engine, store } = ctx;
  await engine.setRules({ rules: { devicePlacement: "together" } });
  addAccount(ctx, 1, "org-team", { weekly: 30, orgName: "Grupo" });
  addAccount(ctx, 4, "org-team", { weekly: 0, orgName: "Grupo", readAgo: 2 * HOUR }); // a "melhor" pelo uso, mas sem leitura recente
  addAccount(ctx, 7, "org-team", { weekly: 10, orgName: "Grupo" }); // leu o uso agora há pouco: o assento dela atende
  addAccount(ctx, 6, "org-max", { weekly: 50 });
  const mac = addDevice(ctx, "mac", 1);
  const hermes = addDevice(ctx, "hermes", 1);
  assert.ok(engine.stateFor("mac").features.includes("code_blocked"));
  const r = await engine.codeBlocked("mac");
  assert.equal(r.switched, true);
  assert.equal(r.to, 7, "nem a 4 (marcada junto): a 7 leu o uso há pouco");
  assert.deepEqual(r.blocked.sort(), [1, 4]);
  assert.match(r.text, /a conta 1 não pode usar o Claude Code \(a organização Grupo recusa/);
  assert.equal(mac.assigned, 7);
  assert.equal(hermes.assigned, 7, "juntos: o grupo vai junto");
  assert.ok(store.state.accounts["1"].codeBlocked && store.state.accounts["4"].codeBlocked);
  assert.equal(store.state.accounts["7"].codeBlocked, undefined);
  assert.equal(store.state.accounts["6"].codeBlocked, undefined);
  // A tela não mostra as contas como "fora da rotação" (é marca do motor, não escolha da pessoa).
  assert.equal(engine.records()["4"].disabled, false);
  // Antecipação/espalhar não volta para elas enquanto a marca vale.
  engine.decideAll();
  assert.equal(mac.assigned, 7);
  // Depois de 6 h a marca vence e as contas voltam à escolha.
  ctx.clock.t += CODE_BLOCK_TTL_MS + MIN;
  assert.deepEqual(engine.codeBlockedNumbers(), []);
  assert.equal(store.state.accounts["1"].codeBlocked, undefined);
});

test("motor, separados: o serviço bloqueado sai mesmo com a troca automática desligada", async (t) => {
  const ctx = setup(t);
  const { engine } = ctx;
  await engine.setRules({ rules: { devicePlacement: "separate" }, autoSwitch: false });
  addAccount(ctx, 1, "org-team");
  addAccount(ctx, 6, "org-max");
  const mac = addDevice(ctx, "mac", 1);
  const r = await engine.codeBlocked("mac");
  assert.equal(r.switched, true);
  assert.equal(mac.assigned, 6);
});

test("motor: nenhuma outra conta que atenda — fica, e diz por quê", async (t) => {
  const ctx = setup(t);
  const { engine } = ctx;
  await engine.setRules({ rules: { devicePlacement: "together" } });
  addAccount(ctx, 1, "org-team");
  addAccount(ctx, 4, "org-team", { readAgo: 2 * HOUR }); // sem leitura recente: marcada junto
  const mac = addDevice(ctx, "mac", 1);
  const r = await engine.codeBlocked("mac");
  assert.equal(r.switched, false);
  assert.match(r.text, /não há outra conta que atenda/);
  assert.equal(mac.assigned, 1);
});

test("motor: a leitura de uso vê o bloqueio — marca só aquela conta (um aviso por organização) e tira os serviços dela; leitura boa solta", async (t) => {
  let blocked = true;
  const ctx = setup(t, (token) => (blocked || token !== "acesso-1" ? { ok: false, error: "org_blocked", status: 403 } : { ok: true, usage: { fiveHour: null, sevenDay: { pct: 1, resetsAt: null }, scoped: [] } }));
  const { engine, store } = ctx;
  await engine.setRules({ rules: { devicePlacement: "together" } });
  addAccount(ctx, 1, "org-team", { orgName: "Grupo" });
  addAccount(ctx, 4, "org-team", { orgName: "Grupo" });
  addAccount(ctx, 6, "org-max");
  const mac = addDevice(ctx, "mac", 1);
  const alertas = () => store.state.history.filter((h) => h.kind === "alert" && /não pode usar o Claude Code/.test(h.text)).length;
  await engine.pollAccount(1);
  assert.ok(store.state.accounts["1"].codeBlocked);
  assert.equal(store.state.accounts["4"].codeBlocked, undefined, "a 4 é conferida pela leitura dela (o bloqueio é por assento)");
  assert.equal(store.state.accounts["1"].usageError, "org_blocked");
  // Relida no ritmo das contas paradas (20 min), não em 2/5/10 min: não gasta o orçamento das contas boas.
  assert.equal(store.state.accounts["1"].pollBackoffUntil, ctx.clock.t + 20 * MIN);
  assert.ok([4, 6].includes(mac.assigned), "saiu sem esperar um erro no Claude Code");
  assert.equal(alertas(), 1);
  // A leitura da 4 também é recusada: marca a 4, sem repetir o aviso da organização.
  await engine.pollAccount(4);
  assert.ok(store.state.accounts["4"].codeBlocked);
  assert.equal(mac.assigned, 6);
  assert.equal(alertas(), 1);
  // A organização liberou: a leitura boa solta a conta 1.
  blocked = false;
  await engine.pollAccount(1);
  assert.equal(store.state.accounts["1"].codeBlocked, undefined);
  assert.ok(store.state.accounts["4"].codeBlocked, "a 4 só solta com a leitura dela (ou em 6 h)");
});

test("anthropic.usage: 403 oauth_not_allowed_for_organization → org_blocked; outro 403 continua transient", async () => {
  const body = { type: "error", error: { type: "permission_error", message: "OAuth authentication is currently not allowed for this organization.", details: { error_visibility: "user_facing", error_code: "oauth_not_allowed_for_organization" } } };
  const mk = (status, b) => createAnthropic({ fetchImpl: async () => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } }) });
  const r1 = await mk(403, body).usage("x");
  assert.deepEqual([r1.ok, r1.error, r1.status], [false, "org_blocked", 403]);
  const r2 = await mk(403, { error: { type: "permission_error", message: "não" } }).usage("x");
  assert.deepEqual([r2.ok, r2.error, r2.status], [false, "transient", 403]);
});
