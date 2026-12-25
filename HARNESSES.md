# O sworn fora do Claude Code

O harness é o programa que roda o modelo e chama os ganchos. Além do Claude Code, o sworn roda em dois: Codex e
OpenCode. Os portões são os mesmos scripts: a `scripts/ponte.js` leva a entrada de cada harness à forma do Claude Code, roda o portão de sempre e devolve a saída na
forma do harness. No Claude Code nada muda: ele segue pelo `hooks/hooks.json`, sem a ponte.

Marcas: **[T]** testado de ponta a ponta nesta máquina (Windows 11, Node 24.12); **[L]** lido na documentação do
harness, sem teste; sem marca, coberto pelos testes do repositório sobre entradas reais colhidas de cada harness, sem
prova de ponta a ponta.

## Como ligar

Na pasta do projeto:

```
node "<plugin>/scripts/instalar.js" <codex|opencode>
node "<plugin>/scripts/instalar.js" --conferir <harness>
```

O primeiro grava os ganchos onde o harness lê, cada um chamando a ponte, e um bloco no arquivo de instruções que o
harness carrega sem aprovação (`AGENTS.md`). O bloco diz ao modelo: sem nenhum texto
"# sworn - " na abertura da sessão, os ganchos estão desligados, e ele roda o `--conferir`. O `--conferir` diz quais eventos já
rodaram e o passo que falta; só sai com 0 depois de um gancho rodar. O `/sworn:init` detecta o harness, roda os dois
e não declara pronto sem o `--conferir` verde.

**Sozinho, em projeto já configurado.** Ao abrir o Claude Code num projeto com `.claude/sworn/projeto.json`, o sworn faz a
mesma gravação para cada harness que está nesta máquina (o programa no PATH ou a pasta pessoal dele) e que o projeto já usa
(`.codex`, ou o projeto que você já abriu e confiou no Codex; `.opencode` ou `opencode.json`). Ele diz numa linha o que gravou, o que falta você fazer e como desfazer. Quando o sworn atualiza, a abertura seguinte regrava os
ganchos que apontavam para a versão anterior (a pasta ao lado da que roda) ou para uma cópia que não existe mais; os que
apontam para outra instalação que existe ficam como estão. O que fica de fora, e por quê:

- nada é gravado fora do projeto: a aprovação no `/hooks` do Codex continua com você;
- pelo mesmo motivo, a gravação automática não troca `${CLAUDE_PLUGIN_ROOT}` pelo caminho real nas skills do plugin do Codex,
  que ficam fora do projeto: a linha pede que você rode o `instalar.js codex` uma vez a cada versão;
- projeto sem rastro do harness não ganha arquivo: rode o `instalar.js` na primeira vez. O `AGENTS.md` não conta para
  nenhum, porque outras ferramentas usam esse nome. O projeto confiado no Codex
  é lido da lista do `config.toml` da sua pasta pessoal, que o sworn só lê; a pasta de cima confiada não vale;
- a regravação só acontece quando o Claude Code abre o projeto na versão nova. Quem usa só o outro harness roda o
  `instalar.js` depois de atualizar;
- no CI nada é gravado, e `"automatico": { "harness": false }` no `projeto.json` desliga.

| Harness | Onde o instalador grava | Passo que só o usuário faz |
|---|---|---|
| Codex | `.codex/hooks.json`; agentes em `.codex/agents/*.toml` | aprovar os ganchos no `/hooks`, uma vez por caminho do projeto, e de novo quando uma versão nova do sworn muda um gancho: o Codex não roda o gancho que mudou desde a aprovação, e o `--conferir` diz quantos faltam aprovar (é a segurança do Codex; o sworn não contorna) |
| OpenCode | `.opencode/plugins/sworn.js` (o mesmo arquivo serve a 1.x e a 2.x); agentes em `.opencode/agent/` | nenhum; o modelo fica o que o usuário escolheu |

As skills chegam ao Codex pelo manifesto (`.codex-plugin/plugin.json`); ao OpenCode, por uma cópia em
`.agents/skills/sworn-<nome>/`. Nenhum dos dois troca o `${CLAUDE_PLUGIN_ROOT}` das skills [T]: o instalador põe o
caminho real na cópia que o harness lê, nunca num repositório git.

## Harnesses que saíram

Até a 0.105.2 o sworn também rodava no Qwen Code, no agy (Antigravity CLI) e no `dsh` (DeepSeek). Eles saíram na
0.106.0. Os ganchos que já estavam gravados num projeto não travam nada: sem o suporte, a ponte sai calada e a ação passa,
**sem portão nenhum**. Para tirá-los:

| Harness | O que apagar no projeto |
|---|---|
| Qwen Code | em `.qwen/settings.json`, os ganchos que chamam `scripts/ponte.js`; os `.qwen/agents/sworn-*.md`; o bloco `sworn:ligar` do `QWEN.md` |
| agy | em `.agents/hooks.json`, o grupo `sworn`; o bloco `sworn:ligar` do `AGENTS.md` |
| `dsh` | o `.dsh/sworn-hooks.json`; o bloco `sworn:ligar` do `AGENTS.md`; o perfil `sworn` da pasta pessoal (`~/.dsh/profiles/sworn`), se você só o usava para isto |

Nos três, apague também `.claude/sworn/ligado/<qwen|agy|dsh>/` e, se o projeto não usa o OpenCode, as cópias
`.agents/skills/sworn-*/`.

## Versões testadas

Os quatro testes de cada um: (1) a abertura põe as regras no contexto; (2) a edição fora do escopo é negada com o
motivo; (3) o comando destrutivo é negado; (4) o fecho que diz "verde" sem o bloco da prova colado é barrado.

| Harness | Versão | Modelo | Resultado |
|---|---|---|---|
| Codex | 0.162.0-alpha.2 (o binário do app) | gpt-6-luna e minimax-m3.1-flash, pelo xKiro (API compatível com a da OpenAI) | 4/4 [T] cada |
| OpenCode | 1.19.5 | `deepseek/deepseek-flash`; gpt-6-luna, pelo xKiro (com GPT ele edita pelo `apply_patch`) | 4/4 [T] cada |
| OpenCode | 2.5.1 (o `opencode-cli` do app Desktop); na 2.6.3 só se provou o esforço do inspetor | `opencode/deepseek-v4.1-flash-free` | 4/4 [T] |
| Claude Code + DeepSeek | 2.1.314 | DeepSeek, pelo endpoint compatível com a API da Anthropic; claude-haiku-5.5, pelo xKiro | 4/4 [T] cada |

Na 0.106.0 os quatro testes foram refeitos no Codex com gpt-6-luna (4/4) e no OpenCode 1.19.5 com
`opencode/deepseek-v4.1-flash-free`: 3 passaram, e o da edição fora do escopo ficou sem prova nova, porque a cota grátis
do modelo acabou.

## O que roda onde

| Peça | Codex | OpenCode |
|---|---|---|
| Regras na abertura | sim [T] | sim [T] |
| Portões de edição e de comando | sim [T] | sim [T] |
| Portão de fecho (a última resposta) | o Codex manda [T] | sim, também no `opencode run` sozinho [T] |
| Contexto e cobrança do teste vermelho (pela transcrição) | sim [T] | sim, com `node:sqlite` [T] |
| Catraca (nega a edição que baixa um piso, como a cobertura mínima) | sim [T] | sim [T] |
| Skill carregada (o manual que o arquivo AAA pede, a rota da tarefa e o uso na auditoria; sem marca: provado só no teste de unidade, com o evento gravado de cada harness, ainda sem a prova ao vivo) | lendo o `SKILL.md` pelo shell (o Codex não tem ferramenta de leitura) | lendo o `SKILL.md` |
| Portão do handoff (devolve o turno quando o modelo gravou o arquivo de continuação, mas não colou na resposta o prompt que retoma o trabalho) | sim [T] | sim, no mesmo fim de turno do fecho, também no `run` sozinho |
| Pergunta ao dono em 3 opções | só no modo Plan [T] | só com interface [T] |
| Subagentes do `/sworn:review`, com o veredito gravado pelo gancho | `spawn_agent`, no app-server [T] e na TUI; com os modelos novos, `collaborationspawn_agent`, e o veredito vem do `SubagentStop` [T] | `task` [T]; na 2.x, `subagent`, com o veredito lido do resultado que chega depois (`<background-result>`) [T] |
| Portão por papel (o subagente só usa o `tools:` do papel) | sim [T] | sim, pela ponte e pela lista nativa do papel [T] |
| Handoff sem chat novo (quando o harness compacta a conversa, o sworn manda reler o handoff gravado e seguir) | pelo aviso de compactação do Codex [L]; o instalador regula quando o Codex compacta | pelo aviso de compactação do OpenCode [L]; antes dela, o sworn refaz o handoff marcado (o mesmo PreCompact do Claude Code) |
| Linha do plano sempre à vista (em que tarefa está e qual é a próxima) | não: o Codex não aceita painel de plugin [L] | 1.x: na lateral da interface do terminal [T]; 2.x: não aparece [T] |

Os limites, um a um:

- **OpenCode, fecho.** O OpenCode não tem evento de fim de turno que segure: o sworn devolve o pedido de prova como
  mensagem nova. Na 1.x ele confere a resposta no fim do último passo do modelo (a parte `step-finish` com motivo
  `stop`) e reenvia na mesma hora, antes de o processo sair do laço: assim o fecho segura também no `opencode run`
  sozinho [T] (1.19.5, 2026-12-25: 3 de 3 com o plugin real). O portão do handoff roda no mesmo fim de turno. A sessão
  ociosa (`session.idle`) fica de reserva, para o turno que acaba sem esse passo e para a sessão que o processo não
  viu abrir; nessa reserva o reenvio só chega com o servidor vivo (`opencode serve`, a forma da interface).
  Na 2.x o fim do turno é o evento `session.execution.succeeded`, e o reenvio chega também no `opencode run` sozinho [T].
- **OpenCode 2.x.** O plugin exporta `{id, server, setup}`: a 1.x usa o `server`, a 2.x o `setup`. A 2.x renomeou as
  ferramentas (`shell`, `subagent`, `patch`, e `path` no lugar de `filePath`), e a ponte as volta aos nomes da 1.x. A
  transcrição da 2.x fica nas tabelas `session_v2`, `session_message` e `session_part`, e o leitor do sworn lê as duas
  formas. Na 2.x, segurar o pedido recusa a mensagem, mas o OpenCode mostra `UnexpectedStatus: 500` sem o motivo.
- **Linha do plano no OpenCode.** O instalador grava o `.opencode/sworn-painel.js` e o põe na lista `plugin` do
  `.opencode/tui.json`, sem mexer no resto do arquivo. Um `tui.json` com comentário fica como está, e o instalador diz a
  linha a juntar. A linha se refaz quando a sessão tem atividade, some sem plano, e nada roda com a sessão parada. Provado
  na 1.19.5: aparece, muda quando a tarefa é marcada e some quando o plano sai. A 2.x não lê o `tui.json` do projeto: na
  2.6.3 o painel não aparece, e a interface abre sem erro.
- **Transcrição.** O OpenCode grava num SQLite; o Node precisa de `node:sqlite` (o Node 24.12 tem). Sem ele, a abertura
  avisa que a cobrança do teste vermelho não roda ali e manda atualizar o Node para o 22.13, o 23.4 ou mais novo; nunca
  fica calada.
- **Pergunta em 3 opções.** No Codex a ferramenta só existe no modo Plan; no Default, o modelo pergunta em texto.
  No OpenCode ela só aparece com interface (a TUI ou o `opencode serve` com `OPENCODE_ENABLE_QUESTION_TOOL=1`). Nos dois, a
  resposta escolhida conta uma decisão do dono [T].
- **Subagentes.** No Codex só o app-server (o servidor que o app do Codex usa) e a TUI (a interface no terminal) têm
  a ferramenta de subagente; o `codex exec` não tem [T].
- **O esforço do inspetor.** O nível baixo (`effort: low`) do inspetor da revisão cega foi medido só no Opus. No Codex e
  no OpenCode ele roda um nível acima do da sessão, entre os que o modelo tem; `juizAcima: false` no `projeto.json`
  desliga. No Codex a ponte põe o `reasoning_effort` no despacho: provado com a sessão em high e o inspetor em xhigh no
  gpt-6-luna [T]. O modelo fora do catálogo da conta (`models_cache.json`) só sobe até high se for `gpt-`; outro
  fica como veio, porque um nível que o modelo recusa derruba o despacho. No OpenCode o plugin muda as opções da
  chamada, com os níveis (`variants`) do modelo: provado na 1.19.5 e na 2.6.3 [T]. Sem nível escolhido na sessão,
  conta o padrão do modelo no Codex e medium no OpenCode.
- **Portão por papel.** Vale pela ponte no Codex e no OpenCode. No Codex o `.toml` do agente não impõe só leitura [L], e por isso o
  portão importa: o `sworn-inspector` que tenta editar ou rodar comando volta barrado, e a mensagem diz o papel, as
  ferramentas que ele usa, a que ficou fora e o que fazer ("faça o que o papel permite e devolva o resultado a quem
  chamou"); o `sworn-reader` roda o comando [T]. No OpenCode o instalador já dá ao `sworn-inspector` só ferramentas
  de leitura, e ele nem tenta editar [T].
- **Sandbox** (o isolamento que o harness põe nos comandos do modelo). No Codex com
  `workspace-write`, o `node --test` do projeto pode falhar com `spawn EPERM` (o Windows negou abrir o
  processo): o executor de testes abre processo filho, e o sandbox nega [T]. Para rodar a suíte: num terminal fora
  do harness (o portão de fecho não vê esse teste, que fica fora da transcrição) ou numa sessão com
  `--sandbox danger-full-access`, sem isolamento nenhum [L].
- **Skill carregada.** Nenhuma sonda viu ferramenta de skill fora do Claude Code: o modelo carrega a skill lendo o
  `SKILL.md` dela. A ponte conta essa leitura, pela ferramenta de leitura ou pelo shell (só o trecho do comando que
  começa por um verbo de ler, como `cat`, `type`, `Get-Content`, `head` ou `sed -n`, lê mais que zero linhas e não
  grava em arquivo com `>`: o `rm`, o `git add`, o `Set-Content` e o `head -c0` que citam o `SKILL.md` não contam;
  o `SKILL.md` que não existe no disco também não, porque a ponte confere o arquivo, não o resultado do comando),
  como a skill carregada: a do
  sworn em `.agents/skills/sworn-<nome>/` do projeto (OpenCode) ou em `skills/<nome>/` da pasta do sworn
  (Codex); a do projeto, pela pasta dela. Com isso valem, como no Claude Code e só para o agente
  principal, o portão do manual (o arquivo da marcha AAA pede o `sworn:playbook`, ou a skill do projeto com "padrao"
  no nome, carregado antes da edição), a rota da tarefa (menos a da marcha AAA, abaixo) e o uso de cada skill na
  auditoria. Pela ponte, o motivo do
  portão e a linha da rota mandam ler o `SKILL.md` inteiro, não usar a ferramenta Skill. O `~` e a variável do shell
  (`$HOME`, `${HOME}`, `$env:USERPROFILE`, `%USERPROFILE%`) se resolvem pelo ambiente do gancho, e o caminho relativo
  de um evento sem pasta de trabalho, pela pasta onde o gancho roda; o caminho que o ambiente não resolve (a variável
  que falta ou está vazia, o `~` de outro usuário, o `$(...)`) não conta. Limites: a ponte não confere que a leitura
  foi inteira, então ler só um pedaço (`head`, `sed -n`) também conta como carregar; o comando embrulhado noutro shell
  (`bash -c "cat ..."`) e o relativo depois de um `cd` no mesmo comando não contam (o segundo conta se o arquivo
  também existir a partir da pasta do evento); a leitura de um `SKILL.md` que existe e falhou (permissão negada) conta.
- **Agente de memória.** O do Codex dispara os ganchos com a pasta fora do projeto; a ponte deixa passar [T].
- **Ganchos em paralelo.** O Codex roda ao mesmo tempo os ganchos do mesmo evento (os quatro do comando de shell, por
  exemplo). A ponte grava o próprio estado trocando o arquivo inteiro de uma vez; se o Windows nega a troca porque
  outro gancho está com o arquivo aberto, a negação do portão vale do mesmo jeito [T]. O usuário não precisa fazer
  nada.
- **Handoff sem chat novo.** Quando a conversa chega ao tamanho em que o sworn pede o handoff, ele grava o handoff
  num arquivo e o trabalho segue na mesma conversa, sem o usuário abrir outra.
  - O harness compacta a conversa quando ela enche (resume o que veio antes, para caber no limite do modelo). O que
    o sworn faz depende de quando isso acontece:
    - depois de o handoff estar gravado: manda o modelo reler o arquivo e seguir dele;
    - depois de o sworn pedir o handoff e antes de ele estar gravado: manda gravá-lo primeiro;
    - antes de o sworn pedir o handoff: não manda nada, e o trabalho segue do resumo do harness.
  - A ordem é cobrada: até o modelo ler o handoff (ou gravar o que faltava), editar outro arquivo é negado, no
    máximo três vezes; depois a edição passa, para a sessão não travar. Editar pelo shell não é cobrado.
  - O handoff em si não pede nada do usuário. Só recomeçar com a conversa vazia, se ele quiser, continua com ele (item
    abaixo).
  - Teste de ponta a ponta (rodar o harness de verdade até compactar, reler o handoff e seguir o trabalho): passou nos
    dois, com um modelo em cada. No OpenCode o trabalho chegou ao fim depois de três compactações. Na tabela, [L] marca o
    que está na documentação do harness.
  - Os dois avisam a compactação ao sworn, e a ordem (reler ou gravar primeiro) vai junto desse aviso; no OpenCode, ela
    entra no resumo que a compactação escreve. No Codex, o instalador do sworn grava no `.codex/config.toml` do projeto o
    tamanho de conversa em que o Codex compacta, um pouco acima do tamanho em que o sworn pede o handoff: assim a
    compactação vem logo depois do pedido. No OpenCode o instalador não regula esse tamanho, porque não há chave
    conhecida para ele: vale o caso de quando a compactação acontecer, na lista acima.
  - Se a conversa não for compactada, o handoff fica gravado e o trabalho segue até o limite do harness. Para
    recomeçar com a conversa vazia, o usuário abre uma conversa nova e cola o bloco de prompt do fim do arquivo do
    handoff (o sworn diz o caminho dele ao gravá-lo).

## O que fica só no Claude Code, e por quê

- **Os painéis da interface** (`hooks/mods.tsx`): nenhum dos dois tem onde desenhar.
- **O `/sworn:parallel` pela ferramenta Workflow:** ela só existe no Claude Code. Fora dele, o playbook manda
  despachar os subagentes nativos do harness com o mesmo teto de 8. A ordem do pedido que lista 3 a 20 tarefas sai
  pela ponte com esse texto, e o despacho de um subagente de trabalho a cumpre.
- **`/sworn:effort-high` e `/sworn:effort-low`:** o campo `effort:` de skill só existe no Claude Code; o instalador
  não leva as duas. Por isso a rota da marcha AAA, que pede o `sworn:effort-high` a cada turno, não sai pela ponte.
  O `effort:` de cada papel (`agents/<papel>.md`) vai ao Codex como `model_reasoning_effort` no `.toml` do agente [T],
  menos o do inspetor (veja "O esforço do inspetor", acima).
- **O modelo do inspetor e o guia do modelo no pedido do subagente** (`scripts/portao-juiz.js`): o gancho
  troca o modelo e o pedido do despacho pela entrada reescrita (`updatedInput`) do `PreToolUse`, que o Claude Code
  aplica. Pela ponte, o OpenCode não recebe essa troca (a ponte só leva a negação, o bloqueio, o
  contexto e o aviso). O Codex recusa com erro a entrada reescrita que vem sem a permissão `allow` [T], e por isso a
  ponte não a manda.
  Fora do Claude Code, conte com o inspetor no modelo que o despacho pedir e com o pedido sem o guia.
- **O advisor** (a ferramenta do Claude Code que consulta um modelo mais forte no meio da tarefa) não existe fora do
  Claude Code. O sworn o imita com o agente `sworn-advisor`, só quando o `projeto.json` traz a chave `advisor` com o
  modelo do harness: `"advisor": { "codex": "<modelo>", "opencode": "<provedor>/<modelo>" }`. Com ela, o
  instalador grava o agente com esse modelo, só de leitura (`.codex/agents/sworn-advisor.toml`,
  `.opencode/agent/sworn-advisor.md`), e o portão de fecho cobra uma consulta por sessão na entrega com arquivo de
  código da marcha `aaa` mudado. Sem a chave, nada é gravado nem cobrado, mesmo com o `advisorModel` nas settings do
  Claude Code. Os limites:
  - mudou a chave, rode o `instalar.js <harness>` de novo; tirar a chave não apaga o agente já gravado;
  - o modelo que o harness não conhece falha o despacho: o portão cobra uma vez e deixa entregar;
  - no Codex conta a consulta cuja resposta voltou com texto (no `wait_agent` ou no fim do subagente);
  - o custo da consulta não foi medido fora do Claude Code, e a mensagem do portão não o diz;
  - `"portaoAdvisor": false` desliga a cobrança.
- **A aprovação do `/hooks` do Codex** não é limite do sworn: é a segurança do Codex, uma vez por caminho de projeto
  e de novo para o gancho que uma versão nova do sworn mudar.
