# Novidades do Swap Plus 3.7

## Servidor 2.9.0 e extensão 3.7.0 (29/11/2026): modelo fixo por equipamento; conta sem o modelo vira troca de conta

### O que aconteceu (29/11/2026, 01:44, no NoteWin)

- **O servidor voltou para uma versão antiga.** Às 01:44:45 o stack saiu da 2.8.0 para uma imagem `2.6.1` (depois
  `2.6.2`, às 01:49) e só às 02:08 foi para a 2.8.1: 24 minutos numa versão anterior à 2.7.0, a que passou a escolher a
  conta pelo modelo de cada serviço. É o que mostram as cópias que o Portainer guarda antes de cada mudança
  (`/var/backups/portainer-stacks/portainer-stack-12-20261129-*.json`, variável `SWAP_PLUS_VERSAO`). As duas imagens
  não existem mais no servidor; que elas não tinham essa escolha é deduzido do número da versão.
- Três segundos depois (01:44:48) esse servidor levou o grupo (NoteWin, Câmeras e Hermes) para a **conta 14**, que não
  tem Fable: `a cota semanal dela zera amanhã 12:00 com 100% sobrando`. O NoteWin estava no Fable.
- A extensão, falando com um servidor que não se dizia capaz de trocar a conta pelo modelo, fez o que fazia antes da
  3.5.0: **trocou o modelo padrão do Claude Code de Fable para Opus 5.5** (histórico local: `A conta 14 não tem o
  Fable: o modelo padrão do Claude Code passou de Fable para Opus 5.5`).
- Um subagente recebeu `Fable 5.2 requires usage credits`. Depois disso o **Claude Code 2.1.332 guarda o aviso na
  memória daquela conversa** e passa a barrar o Fable em qualquer conta: às 04:46–05:04 foram quatro `/model fable`
  nas contas 17, 24 e 22 (todas com Fable) e as quatro terminaram em `Switched to Opus 5.5 for this session`.
- O aviso na conversa principal não vem mais como erro da API: o Claude Code grava uma linha de sistema
  `model_consent_fallback`. A extensão 3.6.0 só lia o formato antigo e não viu nenhum dos quatro.

Conferido no binário do Claude Code 2.1.332: a trava (`accountCreditLatches.usageCreditsRequired`) é ligada quando a
API responde `credits_required`; o único ponto do código que a desliga é a rotina de troca de conta do próprio Claude
Code, e só com uma opção interna ligada. Nas quatro tentativas acima o login já tinha sido trocado pelo Swap e a trava
continuou. **Outra extensão não consegue soltá-la:** só fechando a conversa e abrindo de novo (o processo dela, que
neste caso estava no ar desde 27/11, recomeça).

### Para o servidor não voltar de versão sem ninguém ver

- `server/deploy/instalar.sh` **recusa montar uma versão menor que a que está no ar** (compara com a imagem do
  contêiner). Para fazer isso de propósito: `--rebaixar`.
- O servidor guarda no cofre a versão com que subiu. Quando ela muda, vai para o histórico:
  `Servidor atualizado da versão X para a Y` — ou o alerta `Servidor VOLTOU da versão X para a Y`.
- A extensão lembra o último modelo fixo que o servidor confirmou. Se o servidor for trocado por uma versão antiga, o
  modelo fixo continua valendo neste computador: o padrão não muda sozinho e o pedido de outra conta sai no formato que o
  servidor antigo entende.

### Modelo fixo por equipamento (servidor 2.9.0)

- Cada serviço pode ter um **modelo fixo**: painel › Serviços › abrir o serviço › **Modelo deste serviço**, ou, no VS
  Code, a tela do Swap Plus › Mais opções deste VS Code › **Modelo deste computador**. "Automático" é como antes.
- Com o modelo fixo, o serviço **só vai para conta que tem esse modelo**. Não depende do que os batimentos contam e não
  vence (o uso visto nas conversas vale 12 h). Se a conta de agora não tem o modelo, o servidor troca na hora; no modo
  "juntos", o grupo vai com ele.
- O painel e o `status` mostram, por serviço, o modelo fixo ou o que o servidor considera (`usa Fable`).
- A cada troca automática do grupo, o registro do servidor ganha uma linha `[troca] … modelos: NoteWin → Fable (fixo); …`,
  para a próxima vez dar para saber o que ele sabia.
- Pela linha de comando do servidor: `node server/src/cli.js model <id> <modelo|auto>` (ex.: `model 3f89 claude-fable-5-2`).
- API: `PUT /v1/device/model { model }` (o próprio serviço), `PATCH /web/api/devices/:id { model }` (painel) e
  `PUT /admin/devices/:id/model` (linha de comando).

### No VS Code (extensão 3.7.0)

- **Conta sem o modelo deste computador:** assim que o uso das contas mostra isso, a extensão **pede outra conta ao
  servidor** (um pedido por conta a cada 10 min), sem esperar a conversa parar. Antes ela esperava o servidor notar.
- **Com o modelo fixo:**
  - o modelo padrão do Claude Code (`model` do settings.json) **fica nele**. Se algo o tirar de lá (o aviso do Claude
    Code pode regravar o padrão), o Swap Plus põe de volta e registra no histórico;
  - o Swap Plus **não troca o modelo sozinho**, nem quando o modelo acaba na regra "mesma conta": vira pedido de outra
    conta. Só muda de modelo se você responder "Mudar" na pergunta de quando nenhuma conta tem o modelo.
- **O aviso novo do Claude Code** (`model_consent_fallback`) passa a ser lido:
  - a conta em uso não tem o modelo → pedido de outra conta ao servidor;
  - a conta em uso **tem** o modelo → é a conversa presa. Nada vai ao servidor (marcar uma conta boa como "sem o
    modelo" tiraria dela todos os serviços por 24 h). Aparece o aviso dizendo qual projeto e o que fazer: **fechar a aba
    da conversa e abrir de novo pelo histórico do Claude Code (ou recarregar a janela dela) e escolher o modelo de
    novo**.

### O que continua igual

- Quem não escolher modelo fixo fica no automático da 2.7.0.
- Se a sessão ou o semanal estouram e nenhuma conta tem o modelo, o servidor ainda troca para uma conta sem ele (sair
  do limite vem antes). Nesse caso a conversa em Fable recebe o aviso do Claude Code.
- O cliente sem VS Code (Hermes) não muda: o modelo fixo dele é escolhido no painel.

### Compatibilidade

- **Extensão 3.7.0 com servidor antigo:** "Modelo deste computador" fica desabilitado, com a explicação. O resto
  funciona como na 3.6.0, mais a leitura do aviso novo.
- **Servidor 2.9.0 com extensão 3.6.0:** o modelo fixo escolhido no painel já protege a conta. A extensão antiga não
  mantém o padrão do Claude Code nem lê o aviso novo.
- **Ordem para publicar:** servidor 2.9.0 primeiro, depois a extensão 3.7.0.
- O cofre ganha só o campo `model` em cada serviço: voltar para a versão anterior não precisa de nenhum passo.

### Conferido

- Testes do servidor e da extensão, com o caso das 01:44 reproduzido nos dois lados (`server/test/want-model.test.js`,
  `plus/test/servermode.test.js` 8j, 8k, 8l e 8m; a tela em `plus/test/panel.test.js`).
- A recusa do `instalar.sh` foi conferida só na comparação de versões e na sintaxe; o script não foi rodado no servidor.
- **Não foi visto ao vivo ainda.**
