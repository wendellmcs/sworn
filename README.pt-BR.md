<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/banner-escuro.svg">
    <img src="assets/banner-claro.svg" alt="sworn: proof instead of claims (prova em vez de afirmação)" width="100%">
  </picture>
</h1>

<p align="center">
  <strong>O seu agente de código diz "pronto". O sworn o obriga a mostrar a prova.</strong><br>
  Um plugin do Claude Code que põe um supervisor em cada momento-chave da sessão: oito travas numeradas,
  mais onze portões fora dessa conta, treze comandos e três agentes.
  Os portões são scripts simples em ganchos (hooks): determinísticos, instantâneos, e gastam zero token de IA.
</p>

<p align="center">
  <a href="LICENSE"><img alt="licença MIT" src="https://img.shields.io/badge/licen%c3%a7a-MIT-2f6f4e"></a>
  <img alt="versão publicada, lida do plugin.json" src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fwendellmcs%2Fsworn%2Fmain%2F.claude-plugin%2Fplugin.json&query=%24.version&label=vers%c3%a3o&color=1f4e79">
  <img alt="plugin do Claude Code" src="https://img.shields.io/badge/Claude%20Code-plugin-555555">
  <img alt="roda também no Codex e no OpenCode" src="https://img.shields.io/badge/harnesses-3-1f4e79">
  <img alt="testado no Windows" src="https://img.shields.io/badge/testado-Windows-b45309">
</p>

<p align="center">
  <a href="README.md">English</a> · <strong>Português</strong> · <a href="GUIA.md">Guia completo</a> · <a href="https://wendellmcs.github.io/sworn/apresentacao/">Apresentação</a>
</p>

<p align="center">
  <img src="assets/terminal-fecho.svg" alt="Um bloqueio real: o agente diz que terminou sem colar prova, e o portão de fecho devolve o turno com a mensagem literal do scripts/portao-fecho.js" width="780">
</p>

O agente disse que terminou e não mostrou nada. O portão do fim do turno leu a resposta, não achou saída
de comando e devolveu o turno. O agente roda os testes, cola o resultado, e só então o turno fecha. Esse
é o sworn numa imagem: **"pronto" só vale com a prova na mesa.**

---

## Por que o sworn

Pense no seu agente de código como um estagiário brilhante e apressado. É rápido, confiante, e pega
atalho. Todo agente de código pega os mesmos vícios, e nenhum deles aparece no primeiro dia:

| O agente… | O sworn… |
|---|---|
| diz "pronto, os testes passam" sem ter rodado os testes | devolve o turno até ele colar a saída, ou dizer o que não rodou |
| corrige o bug e, de passagem, mexe em três arquivos que ninguém pediu | nega a escrita fora do escopo que você declarou |
| roda `git reset --hard` para "limpar" | barra o comando destrutivo antes de ele rodar |
| baixa o piso de cobertura quando o teste reprova | nega a edição que afrouxa a régua |
| cria `utils2.js` sem procurar o `utils.js` que já existe | procura sozinho e nega a duplicata |
| escreve `&&` no PowerShell 5.1 do Windows | barra a sintaxe de shell errada para a ferramenta que vai rodar |
| edita o arquivo que outra sessão está mexendo | protege o trabalho da outra sessão |
| manda o modelo mais caro corrigir um erro de digitação | barra a metade mais cara da escada de agentes em trabalho leve |
| commita código que ninguém revisou | nega o commit até uma revisão cega aprovar a mudança |
| pede a sua decisão no meio de uma muralha de texto | nega a pergunta sem exatamente 3 opções, a recomendada primeiro |
| perde o fio quando o chat fica longo | grava o handoff num gatilho contado e o relê depois da compactação |

Regra no prompt se perde numa conversa longa. Um **gancho** não: é um script que o Claude Code roda num
momento fixo (antes de escrever, antes de um comando, quando o agente fecha o turno), toda vez.

## O que você ganha

| O ganho | O que o produz |
|---|---|
| **Segurança** | O comando destrutivo é barrado antes de rodar (**93** vezes no uso real), a escrita fica dentro do escopo que você declarou, uma varredura de segredo roda antes do commit e do push, e o arquivo que executa depois (gancho do git, fluxo de CI, `.husky/`) só se edita com a pasta nomeada no escopo. |
| **Prova em vez de promessa** | O "pronto" só fecha com a saída do teste colada, e o commit só passa com a revisão cega aprovada: um inspetor que não sabe quem escreveu o código, e um script que conta o veredito. |
| **Menos custo, mais ritmo** | As travas são scripts: zero token, resposta em segundos. O ajudante de leitura abre **9×** mais barato, o plano longo é lido **65×** menos, e o pedido que lista três ou mais tarefas independentes roda em paralelo sozinho, no modelo mais barato que resolve. |
| **Um projeto que melhora** | O `/sworn:elevate` mede cada promessa do seu projeto em número e sobe a régua; o `/sworn:radar` traz o que os projetos parecidos fazem melhor; o `/sworn:reference` estuda os líderes do tipo; o `/sworn:learn` transforma a sua correção em regra. |
| **Trabalho longo sem perder o fio** | O handoff é gravado num gatilho contado e relido depois da compactação, o plano é lido uma tarefa por vez, e o `/sworn:drift` mostra onde o código saiu do plano. |
| **Menos vigilância sua** | A primeira edição configura o projeto sozinha, a decisão técnica é tomada e registrada, e o que precisa de você chega com exatamente 3 opções, a recomendada primeiro. |

<!-- pagina:inventario -->
**O que vem na caixa:** **17** skills (**13** comandos que você chama e **4** que entram sozinhas), **3** agentes, **22** ganchos em
**11** momentos da sessão, um fluxo paralelo e **82** scripts. Grátis, licença MIT,
[dois comandos para instalar](#como-instalar).
<!-- /pagina:inventario -->

## Resultados

<!-- pagina:ganhos -->
**Medido num experimento controlado.** 20 tarefas com armadilhas escondidas, 3 rodadas cada, 60
execuções por lado, apuradas por script, com a hipótese escrita antes de rodar:

| | Sem o sworn | Com o sworn |
|---|---|---|
| O agente mostrou a saída do teste ao dizer "pronto" | **0** de 60 | **17** de 60 |

**Contado no uso diário**, pelo próprio sworn, no projeto onde ele é construído. Cada número é um momento
em que o agente ia fazer a coisa errada e um portão agiu:

| Portão | Vezes que agiu |
|---|---|
| "Pronto" sem prova, devolvido | **340** |
| Comando perigoso negado antes de rodar | **93** |
| Commit sem revisão aprovada, negado | **41** |
| Arquivo duplicado, negado até o agente procurar | **40** |
| Régua de qualidade prestes a baixar, negada | **28** |
| Escrita fora do escopo combinado, negada | **24** |

E mais **2.269** revisões cegas fechadas e **11.104** subagentes despachados e contados.
<!-- /pagina:ganhos -->

**E ainda economiza**, cada número medido em sessões reais:

| Onde | O ganho |
|---|---|
| Ajudante de leitura leve | **9× mais barato** para abrir: 6.347 tokens em vez de uns 56 mil |
| Revisão cega de arquivo novo | **8× mais barata**: US$ 0,18 a ronda em vez de uns US$ 1,44 |
| Planos longos | **65× menos** leitura: 5 KB, só a tarefa da vez, em vez de 327 KB |
| Volta a um chat parado | **US$ 23 em vez de US$ 119** em 44 dias, retomando de um resumo gravado |
| Três leituras no VS Code | **−77%**: 38.514 tokens em vez de 169.098 |
| Respostas | **−25%** de texto com a mesma qualidade; 12 a 0 contra um modo de resposta ultracurta |

E ele cumpre o próprio padrão: **mais de 5.000 testes automáticos**, nenhum falhando, **19 de 19** testes de
ponta a ponta dirigindo um navegador de verdade, e os testes centrais passando em **3 harnesses de IA**: Claude Code, Codex e OpenCode.

## Como funciona

<p align="center">
  <img src="assets/ganchos-pt.svg" alt="Onde o sworn se pendura numa sessão: da abertura ao fim, cada momento com os scripts que rodam ali e o que eles guardam" width="720">
</p>

| Momento da sessão | O que o sworn faz ali |
|---|---|
| **A sessão abre** | injeta as regras do projeto, o escopo em vigor e o que a sessão já fez |
| **Você manda uma mensagem** | numera o pedido, indica a skill certa, avisa antes de uma volta cara a um chat parado |
| **Antes de uma escrita ou de um comando** | escopo, comando destrutivo, armadilhas do shell, duplicatas, limite afrouxado, tokens de design |
| **Depois de uma escrita** | confere que a edição entrou mesmo no arquivo e registra o trabalho para os portões |
| **Antes de um agente rodar** | prende-o ao modelo e ao esforço do degrau dele, e mantém intocado o pedido do revisor cego |
| **O agente diz "pronto"** | cobra a prova colada, a revisão aprovada e as caixas do plano |
| **Antes do `git commit` / `git push`** | a revisão aprovada, a varredura de segredo e o que vai ser publicado |
| **Antes da compactação** | atualiza o handoff, para o trabalho seguir exatamente de onde parou |

As travas 3 a 8 custam zero token: nenhum modelo no meio, um script com limite de segundos que responde
sempre do mesmo jeito. IA só se gasta nos comandos que você roda, como a entrevista e a revisão cega.

## O que vem dentro

### As oito travas

Cada caminho do projeto tem uma **marcha** (`rapida` para texto e config, `padrao`, ou `aaa` para o que o
usuário vê ou o que tem risco): sem burocracia onde não há risco. A **escada** é a sua lista de agentes, do
mais barato ao mais caro, cada um com o modelo e o esforço dele.

<!-- pagina:travas -->
| # | Trava |
|---|---|
| 1 | **Entrevista → configuração sob medida**<br>A primeira edição num repositório git varre o projeto e grava a configuração sozinha, rigorosa em cada dúvida e com desfazer; o `/sworn:init` faz as seis perguntas que varredura nenhuma responde. Regra genérica não serve a projeto nenhum. |
| 2 | **Revisão cega A/B**<br>`/sworn:review`: o inspetor vê dois lados sem autoria e parte de reprovar; um script apura. Quem fez é o pior juiz do próprio trabalho. |
| 3 | **Fecho sem evidência**<br>Devolve o turno que alega sucesso sem saída colada, depois de um teste que falhou, sem a prova de pronto do projeto ou com caixa do plano ainda aberta. |
| 4 | **Arquivo fora do escopo declarado**<br>Nega a escrita. Correção que passeia por arquivo que ninguém pediu é como a regressão chega à produção. O arquivo que executa depois (`.git/hooks/`, `.github/workflows/`, `.husky/`) pede a pasta nomeada no escopo: curinga largo não abre. |
| 5 | **Comando destrutivo e sessão concorrente**<br>Barra o apagar, o `git reset --hard`, o `cd` solto, a sintaxe de shell errada e as armadilhas do shell que fariam outra coisa; protege o arquivo que outra sessão mexeu. Trabalho perdido não volta para revisão. |
| 6 | **Agente caro, modelo ou esforço trocado**<br>Tira a metade mais cara da escada do trabalho leve, prende cada agente ao modelo e ao esforço que a escada grava e despacha o degrau seguinte quando um subagente pede para subir. |
| 7 | **Criar sem ter procurado**<br>Nega o `utils2.js` enquanto o `utils.js` existe, e lista o que achou. |
| 8 | **Catraca afrouxada**<br>Nega a edição que sobe um teto ou desce um piso. Afrouxar é decisão humana. |
<!-- /pagina:travas -->

A trava 3 também devolve o "pronto" quando um teste editado nunca falhou depois da edição (`vermelhoAntes`:
teste que nunca falhou pode não testar nada); com `provaPorArquivoTocado`, cada turno roda só os testes dos
arquivos mexidos e a suíte inteira passa para o commit. Um arquivo que muda em muitos commits traz um aviso
de risco de uma linha na 1ª edição (`avisoDeAreaQuente`).

### Mais onze portões, fora da conta

Cada um tem chave `true`/`false` própria em `.claude/sworn/projeto.json`, depende de um módulo opcional ou
só avisa. O [guia](GUIA.md#o-projetojson-chave-por-chave) traz cada chave, uma por uma.

<!-- pagina:portoes -->
| Portão | O que faz | Desliga com |
|---|---|---|
| Revisão antes do commit | Nega o `git commit` enquanto o código mudado não tem revisão cega aprovada; varre as linhas preparadas atrás de chave e token e diz o arquivo e a linha, nunca o valor; avisa do teste pulado, da supressão nova do analisador ou das asserções a menos; mostra o que um `git push` publicaria. | `portaoCommit`; `segredoNoCommit`; `avisoNoCommit` |
| Revisão antes do "pronto" | A entrega de código `aaa` pede revisão aprovada ou o motivo dito; `revisaoTodoCodigo` estende a todo arquivo de código. | `portaoRevisao` |
| Revisão do conjunto | Com 2 ou mais arquivos aprovados um a um, mais um inspetor lê juntos todos os trechos mudados, atrás do defeito que fica entre dois arquivos: o chamador que não acompanhou a assinatura nova, o campo gravado com um nome e lido com outro. | `revisaoConjunto` |
| Consulta ao advisor | Com o advisor do Claude Code ligado, a entrega `aaa` que nunca o consultou volta uma vez, com o custo medido. No Codex e no OpenCode, o mesmo com a chave `advisor`, sem o custo. | `portaoAdvisor` |
| Referência de topo | Com referência declarada para o tipo do arquivo, a entrega `aaa` é revisada contra o melhor do mesmo tipo. | `portaoReferencia` |
| Manual antes | Nega editar arquivo `aaa` antes de o manual de execução ser carregado. | `portaoManual` |
| Três opções | Nega a pergunta a você sem exatamente 3 opções, a recomendada primeiro. | `portaoDecisao` |
| Prompt do handoff | O prompt pronto da continuação sempre chega a você, não só a um arquivo. | `portaoHandoff` |
| Apelido do modelo | Avisa quando o modelo ou o esforço de um agente se afasta do gravado no projeto. | não há |
| Estilo por shell | Com design system, nega o arquivo de estilo escrito pelo shell. | não ter `design.json` |
| Tokens de design | Nega cor ou medida em `px`, `rem` ou `em` que o design system não tem. | não ter `design.json` |
<!-- /pagina:portoes -->

### A revisão cega

O `/sworn:review` rotula os dois lados como A e B, sem autoria, e manda **um inspetor por arquivo** com
todas as lentes que a mudança pede: correção, borda, texto e, em tela, cada estado, contraste AA, alvo de
24 × 24 px e INP. Ele parte de reprovar, um script apura e o teto é de 3 rondas. Um inspetor com todas as
lentes custa quase o mesmo que cada um dos oito juízes de lente única que ele substituiu. O inspetor roda no
Opus com esforço baixo (`juizAcima`), e o agente da revisão não recebe veredito pronto: o despacho tem de
ser o pedido preparado, intocado.

### Toda sessão começa com o pé direito

A abertura injeta as suas regras e o escopo, mais quatro blocos que deixam o agente melhor de trabalhar:
**trabalho em paralelo** (`paralelismo`: cópia isolada para agente que edita, até 8 por disparo),
**menos paradas** (`modoContinuo`: escolha técnica decidida e registrada, a você só o de negócio, o
irreversível e o externo), **qualidade de resposta** (`qualidadeDeResposta`: conclusão primeiro, evidência
reduzida à linha que prova, no seu idioma) e **menos código** (`menosCodigo`: reusar o que existe antes de
escrever). O guia oficial do modelo entra em todo pedido de subagente (`guiaDoModelo`); a `aberturaEnxuta`
enxuga a abertura para modelo de contexto curto. Cinco rotas carregam a skill certa na hora certa: a edição
de tela, o plano a seguir, a etapa marcada no plano, a sessão que deu errado e o arquivo `aaa`.

### Trabalho longo que não deriva

- **Handoff por gatilho contado:** o tamanho da conversa, bloqueios de portão ou a sua pergunta "o contexto
  está bom?". O agente grava a continuação e segue no mesmo chat; depois de compactar, o sworn manda relê-la.
- **Todo pedido numerado** (`pedidos`), para nada do que você pediu se perder entre chats.
- **Guardas de custo:** aviso antes de uma volta cara a um chat grande e parado (`avisoDeVolta`), antes de
  ler inteiro um arquivo enorme (`avisoDeLeitura`), e saída de teste que passou reduzida ao resumo (`saidaEnxuta`).
- **Painéis:** `/sworn-session` (contexto, janelas de 5 horas e da semana, gasto, previsão), `/sworn-plan`,
  `/sworn-review` e `/sworn-replay`, mais uma linha de status e uma faixa acima do prompt.

### Aprender e estudar

- **Correção vira regra,** gravada sozinha, só do que você escreveu, e desfeita por um comando (`sugerirAprender`).
- **A auditoria roda sozinha** a cada 7 dias e tira regra repetida e skill morta ou duplicada, tudo com desfazer;
  também aponta peso de instrução, skills que se sobrepõem e regras que se contradizem (`auditarNaAbertura`); os atalhos deliberados são listados a cada 30 dias (`atalhosNaAbertura`).
- **Estudar antes de construir:** o `/sworn:reference` põe o melhor do seu tipo de produto como régua, e o
  `/sworn:radar` acha projetos públicos parecidos e o que vale trazer (`oferecerRadar`; o vigia da semana,
  do mantenedor do plugin, é o `vigia`).

## Comandos

<!-- pagina:comandos -->
| Comando | O que faz |
|---|---|
| `/sworn:init` | Ajusta a configuração que a primeira edição gravou sozinha: varre o repositório, mostra o que inferiu, faz seis perguntas que varredura nenhuma responde e grava a configuração do projeto. |
| `/sworn:review` | Revisão cega A/B de um arquivo mudado: um inspetor com todas as lentes, que parte de reprovar, apuração por script, no máximo 3 rondas. |
| `/sworn:elevate` | A revisão completa do projeto inteiro, medida: cada promessa vira um número com guardas de custo, três caminhos diferentes por eixo-chave, até 5 surpresas (as reversíveis entram sozinhas, as outras esperam você) e um placar honesto no fim. Também o primeiro passo de um projeto novo. |
| `/sworn:review-plan` | Confere o plano antes de codar: cada caminho, símbolo e comando citado existe, cada passo aberto tem o comando que o prova; depois a revisão cega lê o plano. |
| `/sworn:drift` | Mostra onde o código se afastou do plano. |
| `/sworn:handoff` | Escreve a continuação do trabalho: caminhos, `HEAD`, etapa atual, decisões tomadas, pendências. |
| `/sworn:diagnose` | Quando uma sessão deu errado, descobre por quê, e só relata o que um script confirma nas transcrições. |
| `/sworn:learn` | Transforma uma correção sua em regra `gatilho -> ação` e grava, depois de um script conferir que as palavras são suas. |
| `/sworn:audit` | Pesa as instruções do projeto, aponta o que cortar e mostra o modelo e o esforço com que os subagentes rodaram de fato. |
| `/sworn:calibrate` | Mede, nas suas conversas, quando um chat novo compensa, e grava o limiar. Com 30 conversas, roda sozinho. |
| `/sworn:shortcuts` | Lista os atalhos deliberados do código e marca os que não dizem quando trocar. |
| `/sworn:reference` | Estuda 2-3 produtos líderes do mesmo tipo e grava uma ficha com a fonte de cada achado. |
| `/sworn:radar` | Acha projetos públicos parecidos e diz o que vale trazer, com esforço, valor e licença. |
<!-- /pagina:comandos -->

Também vêm instalados, trabalhando sozinhos: o **`playbook`**, o manual de execução que o agente carrega
no começo da tarefa (marchas, lentes, gatilhos, o que o "pronto" tem de provar); a **`design`**, o roteiro
de qualquer tela, carregado na 1ª edição de tela; **`effort-low`** e **`effort-high`**, que o playbook chama
pela marcha a cada turno da tarefa para ajustar o quanto a conversa principal pensa; o workflow
**`/sworn:parallel`**, para 3 ou mais tarefas independentes de uma vez, que o sworn manda rodar sozinho quando a sua
mensagem lista de 3 a 20 tarefas; e três agentes: **`inspector`** e
**`refuter`** da revisão cega, **`reader`** para leitura leve em paralelo.

## Como instalar

```
claude plugin marketplace add wendellmcs/sworn
claude plugin install sworn@sworn-local
```

Precisa do Node.js no `PATH`. Depois é só trabalhar: a primeira edição num repositório git configura o projeto e
liga a atualização automática, e diz como desfazer cada uma; o `/sworn:init` ajusta as respostas. Política de empresa, máquina só com
SSH e atualização à mão estão no [guia](GUIA.md#como-instalar).

**Funciona onde você trabalha.** Os mesmos portões rodam no **Codex e no OpenCode**: `node "<plugin>/scripts/instalar.js" <harness>` grava os ganchos no seu projeto e
`--conferir <harness>` prova que eles rodaram. Os limites de cada harness estão em [HARNESSES.md](HARNESSES.md).

Cada portão e aviso acima diz a sua chave; `travas.fecho`, `travas.destrutivo` e `travas.outraFrente`
desligam as travas 3 e 5. As travas 4, 6, 7 e 8 não têm.

## O que ele já pegou em uso real

- **Sessão aberta numa subpasta desligava os portões de escrita, em silêncio.** Os ganchos agora sobem até a
  raiz do projeto para achar a configuração.
- **O contador de agentes perdia despachos:** uma revisão de 28 inspetores contou 11. Com trava por
  sessão e gravação atômica, 20 despachos em paralelo contam 20.
- **A primeira publicação, montada à mão, saiu sem 3 de 95 arquivos**, entre eles o detector de
  vazamento. O export agora copia a mesma lista que o detector audita.

## Bom saber

Só os portões de gancho são cobrados; as regras injetadas são instrução que o modelo segue. Uma correção
que você escreveu vira regra sem pergunta, e texto de arquivo, de página ou de subagente nunca vira. Foi testado no Windows e, desde a 0.110.1, no macOS;
o Linux não foi testado. O experimento inteiro, cada limite e cada chave estão no [guia](GUIA.md).

## Licença

MIT. Veja o [LICENSE](LICENSE). O sworn reescreve ideias de outros projetos, skills e cursos, e não depende
de nenhum deles. Cada ideia, com o crédito à fonte, está em [ORIGENS.md](ORIGENS.md).
