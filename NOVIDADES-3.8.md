# Novidades do Swap Plus 3.8

## Servidor 2.10.0, extensão 3.8.0 e cliente 1.3.0 (08/12/2026): organização que desliga o Claude Code sai da escolha

### O que aconteceu (08/12/2026, 09:09, no NoteWin)

- As conversas pararam com `Your organization has disabled Claude subscription access for Claude Code · Use an
  Anthropic API key instead, or ask your admin to enable access` (403, `oauth_not_allowed_for_organization`). O
  Claude Code grava o erro como `"error":"oauth_org_not_allowed"`.
- O bloqueio é da **organização** Team (Grupo Facial Academy), não de uma conta: consultadas às 09:30, as contas 1, 4 e
  18 respondem `organization_type: claude_team`, assinatura `active`, mas `seat_tier: unassigned`, e a leitura de uso
  diz `OAuth authentication is currently not allowed for this organization`. As contas pessoais Max (6 e 27) seguem
  normais. A leitura de uso de algumas contas Team já dava esse 403 desde 07:04 (o servidor registrava como
  "transient").
- O servidor não conhecia o erro: as trocas foram da conta 1 para a 4 e de volta para a 1, todas da mesma
  organização, até a pessoa entrar à mão com a conta 6 (09:15:45).
- O gancho que retoma a conversa mandou **várias** "Troquei de conta, pode continuar." por troca: cada erro da mesma
  conversa deixava um gancho esperando, e todos postavam quando a troca chegava.

### O que mudou

- **Servidor 2.10.0.** Evento novo `POST /v1/events { kind: "code_blocked" }`: marca a conta e **todas as outras da
  mesma organização** e tira o serviço (e o grupo, no modo "juntos") para uma conta de outra organização, com a troca
  automática ligada ou desligada. A marca vale 6 h e não aparece como "fora da rotação"; troca manual para uma dessas
  contas continua valendo. A leitura de uso reconhece o mesmo 403 (`org_blocked`) e marca a organização sozinha, sem
  esperar um erro no Claude Code; uma leitura boa depois solta a conta. `cli.js status` mostra a marca. Comando novo
  `cli.js switch <id|todos> <conta|melhor>`: o administrador troca um serviço (ou o grupo) de conta pela linha de
  comando, sem o painel.
- **Extensão 3.8.0.** Lê o erro nas transcrições e manda `code_blocked` (servidor antigo: o pedido de troca de
  sempre). O gancho de retomar manda **uma** mensagem por troca em cada conversa.
- **Cliente 1.3.0** (Hermes, Orca, OpenBot, Câmeras): lê o mesmo erro e manda o mesmo evento.

### Servidor 2.10.1 (08/12/2026, 12:15): o bloqueio é por assento

- Às 11:20 a leitura de uso do 2.10.0 marcou a organização inteira. Logo depois as contas 24, 15, 7, 21, 20 e 22
  voltaram a ler o uso, mas cada leitura recusada de outra conta marcava de novo a organização toda, inclusive elas.
- Conferido às 12:15: as que voltaram têm assento atribuído (`seat_tier` `team_tier_1` ou `team_standard`); as que
  continuam recusadas (1, 4, 11, 12, 13, 14, 16, 17, 18, 19, 23, 25, 26) têm `seat_tier: unassigned`. O erro diz
  "organization", mas na prática é o assento de cada conta.
- 2.10.1: a leitura de uso marca e solta **só a própria conta** (um aviso no histórico por organização). O erro visto
  num serviço marca a conta e as da mesma organização **sem leitura de uso boa nos últimos 30 min**. Texto: "a conta N
  não pode usar o Claude Code (a organização X recusa o login dela pela assinatura)".

### Servidor 2.11.0 (08/12/2026): o painel mostra a situação de cada conta

- No alto da lista de contas: "N contas: X atendem · Y com o Claude Code recusado · Z com login morto · W fora da
  troca".
- Conta recusada: etiqueta vermelha "Claude Code recusado", a linha "visto por último …" e, no cartão, o porquê
  (assento sem atribuição no Team) e que o servidor a devolve sozinho. Não entra na fila.
- A volta é automática: o servidor relê o uso das contas recusadas a cada 20 min, como as paradas (2.11.1; na 2.11.0
  era a cada 2 a 10 min e as recusadas gastavam o orçamento de 24 leituras/h das contas boas), e a primeira leitura
  boa devolve a conta à escolha. Com 23 contas, cada uma é lida mais ou menos uma vez por hora. Nada a atualizar nos clientes
  nem na extensão: quem decide é o servidor.
- Clientes do servidor na 1.3.0: Hermes, Orca (e a ponte) e OpenBot (variáveis `SWAP_PLUS_CLIENTE_VERSAO`,
  `ORCA_SWAP_VERSAO` e `OPENBOT_SWAP_VERSAO`).
- Ambiente local: `POST /_simular/uso { "conta": 2, "recusada": true }` faz a conta responder o 403 do assento.

### Servidor 2.11.2 (08/12/2026): sem vai-e-volta entre contas esgotadas

- Às 17:58–18:08 sobraram duas contas, cada uma esgotada num limite diferente: a 9 (Fable em 100%) e a 24 (sessão de
  5h batida, mas a leitura de uso dela ainda velha). O grupo (NoteWin, Câmeras, Orca, OpenBot) ia de uma para a outra
  dezenas de vezes em 10 min, às vezes a cada 2 s; cada troca regrava o login no meio da conversa — no Orca aparecia
  "falha de conexão".
- Agora a conta que um serviço acabou de ver bater o limite não é destino de troca por 10 min e, depois disso, até o
  servidor reler o uso dela. Sem outra conta com folga, os serviços ficam onde estão e o histórico diz "nenhuma outra
  conta tem folga". Só o servidor muda: nada a atualizar nos clientes nem na extensão.

### Extensão 3.8.1 (08/12/2026): sem Fable em conta nenhuma, passa sozinha para o Opus 5.5

- Antes, quando nenhuma conta tinha o Fable, o VS Code perguntava "Você quer mudar para o Opus 5.5?" (e o NoteWin,
  com o modelo fixo no Fable, ficava parado esperando a resposta). Agora, com a troca automática do modelo ligada (o
  padrão), ele muda sozinho: as conversas novas abrem no Opus 5.5, com um aviso. Quando o Fable volta na conta em uso,
  o modelo padrão volta para o Fable, como já acontecia. Com a troca automática do modelo desligada, continua
  perguntando.
- A conversa que já parou não muda de modelo por fora: nela, escolher o Opus 5.5 no seletor e mandar "continue".
- Orca e OpenBot: os dois passam o modelo na linha de comando de cada conversa (`--model=claude-fable-5-2`), então o
  modelo padrão do Claude Code não vale para eles; e o "modelo reserva" do Claude Code (`fallbackModel`) não entra em
  limite de uso (429; conferido no Claude Code 2.1.337). Neles o modelo é escolhido no próprio app.

### Servidor 2.12.0, cliente 1.4.0, extensão 3.8.2 (08/12/2026): o limite vem com a hora de renovar

- Quando um serviço bate o limite de 5 horas ou o semanal, o cliente (Hermes, Orca, OpenBot) e o VS Code mandam ao
  servidor a hora em que ele renova, que o Claude Code grava junto do erro. O servidor deixa a conta fora da troca até
  essa hora. Importa nas contas Max/Ultra (6, 9, 10, 27): a leitura de uso delas não mostra o limite de 5 horas, e às
  18:00 a 9 parecia ter folga com a sessão já esgotada até 18:50.
- No painel, a conta mostra a etiqueta "Limite batido · renova …".
- Limite só do Fable (ou de outro modelo) não segura a conta: ela ainda serve para os outros modelos.

### O que o Swap não resolve

O bloqueio é configuração do Team na Anthropic. Para as contas voltarem, o administrador do Team precisa atribuir um
assento a cada membro no claude.ai (Configurações da organização → Membros).
