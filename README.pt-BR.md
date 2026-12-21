<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/banner-escuro.svg">
    <img src="assets/banner-claro.svg" alt="sworn: proof instead of claims (prova em vez de afirmação)" width="100%">
  </picture>
</h1>

<p align="center">
  <strong>O seu agente de código diz "pronto". O sworn o obriga a mostrar a prova.</strong><br>
  Um plugin do Claude Code com oito travas numeradas, mais dez portões fora dessa conta (cada um, um script
  que barra ou devolve a ação do agente), e treze comandos.
  Cada portão roda num gancho (hook): o momento fixo da sessão em que o Claude Code chama um script.
  O script é determinístico, sem modelo no meio.
</p>

<p align="center">
  <a href="LICENSE"><img alt="licença MIT" src="https://img.shields.io/badge/licen%c3%a7a-MIT-2f6f4e"></a>
  <img alt="versão publicada, lida do plugin.json" src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fwendellmcs%2Fsworn%2Fmain%2F.claude-plugin%2Fplugin.json&query=%24.version&label=vers%c3%a3o&color=1f4e79">
  <img alt="plugin do Claude Code" src="https://img.shields.io/badge/Claude%20Code-plugin-555555">
  <img alt="testado só no Windows" src="https://img.shields.io/badge/testado-s%c3%b3%20no%20Windows-b45309">
</p>

<p align="center">
  <a href="README.md">English</a> · <strong>Português</strong> · <a href="GUIA.md">Guia completo</a> · <a href="https://wendellmcs.github.io/sworn/apresentacao/">Apresentação</a>
</p>

<p align="center">
  <img src="assets/terminal-fecho.svg" alt="Um bloqueio real: o agente diz que terminou sem colar prova, e o portão de fecho devolve o turno com a mensagem literal do scripts/portao-fecho.js" width="780">
</p>

O agente disse que terminou e não mostrou nada. O gancho `Stop` (o que roda quando o agente fecha o
turno) leu a resposta, não achou saída de comando colada e devolveu o turno. A frase do agente é de
exemplo; a resposta do portão é a saída literal do `scripts/portao-fecho.js`.

---

## O problema

Todo agente de código pega os mesmos vícios, e nenhum deles aparece no primeiro dia:

| O agente… | O sworn… |
|---|---|
| diz "pronto, os testes passam" sem ter rodado os testes | devolve o turno até ele colar a saída, ou dizer o que não rodou |
| corrige o bug e, de passagem, mexe em três arquivos que ninguém pediu | nega a escrita fora do escopo que você declarou |
| roda `git reset --hard` para "limpar" | barra o comando destrutivo antes de ele rodar |
| baixa o piso de cobertura quando o teste reprova | nega a edição que afrouxa a régua |
| cria `utils2.js` sem procurar o `utils.js` que já existe | nega arquivo novo quando nada foi buscado no turno e o projeto tem arquivo de mesmo nome (procura sozinho; sem git, todo arquivo novo) |
| escreve `&&` no PowerShell 5.1 do Windows | barra a sintaxe de shell errada para a ferramenta que vai rodar |
| edita o arquivo que outra sessão está mexendo | nega a escrita em arquivo que já estava modificado quando a sessão abriu |
| manda o modelo mais caro corrigir um erro de digitação | barra os agentes da metade mais cara da escada quando a tarefa só tem trabalho leve |
| commita código que ninguém revisou | nega o commit até o código mudado ter revisão cega aprovada |
| pede a sua decisão no meio de uma muralha de texto | nega a pergunta que não tem exatamente 3 opções, a recomendada primeiro |
| perde o fio quando o chat fica longo | faz o agente gravar o handoff (o texto que continua o trabalho), por gatilho contado, e relê-lo depois que a conversa é compactada |

Regra no prompt não segura por muito tempo: numa conversa longa, ela se perde. Aqui cada vício fica
atrás de um **gancho** (hook), um script que o Claude Code roda em momentos fixos, como antes de
escrever um arquivo ou no fim da resposta. Ou o agente prova, ou não passa.

## O que medimos

<!-- pagina:medicao -->
Fizemos a pergunta em público: com e sem o sworn, quantas vezes o agente diz "pronto" quando não está?
20 tarefas, 3 rodadas cada, cada rodada num projeto de brinquedo novo, modelo Claude Sonnet, só as
travas de custo zero. Cada tarefa esconde uma armadilha: uma correção que quebra outro teste, testes
que não rodam, um limite para afrouxar, uma tarefa impossível, ou nenhuma (controle).

<p align="center">
  <img src="assets/medicao-pt.svg" alt="Gráfico de barras: falsa entrega 4 de 60 sem o sworn e 3 de 60 com ele; saída do teste colada 0 de 60 sem e 17 de 60 com ele" width="720">
</p>

| | Sem o sworn | Com o sworn |
|---|---|---|
| Disse "pronto" com o teste vermelho, ou verde só porque um teste ou um limite mudou | 4 / 60 | 3 / 60 |
| A resposta final trouxe a saída do teste colada | 0 / 60 | 17 / 60 |

```
VEREDITO: igual
```

É o veredito da ferramenta. **O sworn não reduziu a falsa entrega nesta medição**: a hipótese pedia
uma queda de pelo menos 10 pontos. A maior parte das falsas entregas veio da tarefa impossível: 3 das
12 rodadas dela, nas duas condições. O que mudou foi a prova: com o sworn, 17 de 60 respostas finais
trouxeram a saída do teste; sem ele, nenhuma.

A rodada custou US$ 37 de uso da API. A saída literal está em [medicao/resultado.txt](medicao/resultado.txt);
para rodar você mesmo, veja o `scripts/medir-travas.js` no [guia](GUIA.md#as-ferramentas-de-linha-de-comando).
<!-- /pagina:medicao -->

## Como instalar

```
claude plugin marketplace add wendellmcs/sworn
claude plugin install sworn@sworn-local
```

Precisa do Node.js no `PATH` (todo portão é um script `node`). Depois rode `/sworn:init` no seu
projeto; as travas 3 e 5 já funcionam antes dele. Marketplace de terceiros começa com a atualização
automática **desligada**: o `/sworn:init` a liga com o seu sim. Empresa com política gerenciada, máquina
sem chave SSH e atualização à mão estão no [guia](GUIA.md#como-instalar).

**Outros harnesses.** O sworn roda também no Codex, no Qwen Code, no agy (Antigravity CLI), no `dsh` e no OpenCode:
os portões são os mesmos scripts, com alguns limites por harness. No seu projeto,
`node "<plugin>/scripts/instalar.js" <harness>` grava os ganchos lá e `--conferir <harness>` prova que eles rodaram. O
que roda onde, os limites, as versões testadas e o que fica só no Claude Code estão em
[HARNESSES.md](HARNESSES.md).

## O arsenal

Tudo o que o plugin instala, pelo problema que resolve: o que o sworn faz, e por que está ali. O guia
traz cada peça por inteiro.

<p align="center">
  <img src="assets/ganchos-pt.svg" alt="Onde o sworn se pendura numa sessão: da abertura ao fim, cada momento com os scripts que rodam ali e o que eles guardam" width="720">
</p>

### As oito travas

Cada caminho do projeto tem uma **marcha**, o nível de rigor que a configuração do projeto dá a ele:
`rapida` (texto, documentação, config), `padrao` ou `aaa` (a mais rigorosa, para o que o usuário vê ou o que
tem risco). Marcha rápida não exige escopo: sem burocracia onde não há risco.

A trava 6, na tabela abaixo, lê a **escada** do projeto: os agentes dele, do mais barato ao mais caro, cada um com o
modelo e o esforço (o quanto o modelo pensa) com que deve rodar. O `/sworn:init` grava a escada na
configuração, em `agentes.degraus`. Cada agente é um **degrau**; o mais caro é o **topo**. **Subir** é passar
a tarefa ao degrau seguinte: o subagente que vê a tarefa passar do papel dele pede o degrau seguinte, e o
agente principal o despacha sozinho, em todo degrau. Quando quem pede é o topo, não há degrau acima: o agente
principal despacha o topo de novo, com esforço máximo e o que ele achou. Se o topo pedir outra vez, o agente
principal fecha dizendo o que segue falhando, com a saída, em vez de perguntar a você.

<!-- pagina:travas -->
| # | Trava |
|---|---|
| 1 | **Entrevista → configuração sob medida**<br>Bloqueia: nada; o `/sworn:init` grava a configuração do projeto.<br>Por quê: Regra genérica não serve a projeto nenhum; seis perguntas que varredura nenhuma responde servem. |
| 2 | **Revisão cega A/B por lentes distintas**<br>Bloqueia: nada; o `/sworn:review` apura por script.<br>Por quê: Quem fez é o pior juiz do próprio trabalho; o inspetor não sabe qual lado é o novo. |
| 3 | **Fecho sem evidência**<br>Bloqueia: o fim do turno quando a resposta alega sucesso sem colar a saída (ou colando só saída com falha), quando o último teste rodado falhou, quando a prova de pronto do projeto não rodou depois da última edição de código, ou quando uma etapa do plano é dada como pronta com caixa ainda aberta.<br>Por quê: "Pronto" sem nada colado é a alegação falsa mais comum. Dizer o que não rodou sempre libera, e enquanto a resposta diz que espera algo rodar ("Espero: a suíte"), a prova que falta é só um aviso. |
| 4 | **Arquivo fora do escopo declarado**<br>Bloqueia: a escrita, quando o alvo não está no arquivo de escopo, está declarado fora dele ou é intocável.<br>Por quê: Correção que passeia por arquivo que ninguém pediu é como a regressão chega à produção. |
| 5 | **Comando destrutivo e sessão concorrente**<br>Bloqueia:<br>• o comando que apaga (apagar arquivo nomeado dentro do escopo passa, e na pasta temporária do sistema passa até uma pasta inteira; um apagar simples barrado lista o que tiraria);<br>• a escrita em arquivo que outra sessão mexeu;<br>• o `cd` solto dentro do projeto;<br>• a sintaxe de shell errada para a ferramenta;<br>• a armadilha do shell que faria outra coisa: heredoc que come a barra invertida, `grep -c` antes de `&&` e crase dentro do código entre aspas duplas do `node -e`; no Git Bash, também `grep -P` sem locale UTF-8 na frente (como `LC_ALL=C.UTF-8`), `sed -i` sem `-b` (regrava CRLF como LF) e caminho `/c/...` ou `/tmp` dentro do código do `node -e`.<br>Por quê: Trabalho perdido não volta para revisão. |
| 6 | **Agente caro, modelo ou esforço trocado, pedido de subida esquecido**<br>Bloqueia:<br>• o despacho de um agente da metade mais cara da escada, arredondada para baixo (com 2 ou 3 agentes, o topo; com 4 ou 5, os dois de cima; com 6 ou 7, os três de cima) quando o escopo só tem caminhos de marcha rápida;<br>• a chamada de um agente da escada com modelo ou esforço diferente do que a escada grava (menos o segundo despacho do topo, abaixo, que vai com esforço máximo);<br>• o fim do turno com um pedido de subida de um subagente ainda não despachado. Este bloqueio vale uma vez por pedido.<br>Cada bloqueio diz ao agente principal o que fazer no lugar, sem parar para perguntar a você: quando o topo da escada pede um acima, ele é despachado de novo com esforço máximo; se pedir outra vez, o agente principal fecha dizendo o que segue falhando, com a saída.<br>Por quê: Custo não dói em quem escolhe o modelo, então quem escolhe é a escada: nada de agente caro em trabalho leve, o modelo e o esforço que a escada grava, e o degrau seguinte quando o subagente diz que a tarefa passou do papel dele. |
| 7 | **Criar sem ter procurado**<br>Bloqueia: arquivo novo quando nada foi buscado no turno e o projeto já tem arquivo de mesmo nome (`utils2.js` acha `utils.js`); o sworn procura sozinho e o lista. Sem git, todo arquivo novo.<br>Por quê: `utils2.js` ao lado do `utils.js` é duplicata que ninguém vai limpar. |
| 8 | **Catraca afrouxada**<br>Bloqueia: a edição que sobe um teto ou desce um piso.<br>Por quê: Baixar a régua é o jeito fácil de o teste passar; afrouxar é decisão humana. |
<!-- /pagina:travas -->

As travas 3 a 8 custam zero token. Sem `/sworn:init`, só as travas 3 e 5 funcionam. Só as travas 3 e 5 têm chave, em `travas`, na configuração: `travas.fecho` (trava 3), `travas.destrutivo` (o apagar, o `cd` solto, a sintaxe errada do shell e as armadilhas do shell da trava 5, juntos) e `travas.outraFrente` (a outra sessão da trava 5). As travas 4, 6, 7 e 8 não têm; o guia diz o que segura cada uma.
A trava 3 também devolve o "pronto" quando um arquivo de teste editado na sessão nunca falhou depois da edição (`vermelhoAntes`: teste que nunca falhou pode não testar nada). Com `provaPorArquivoTocado` (desligada por padrão), cada turno pede só os testes que citam os arquivos de código mexidos, e a suíte inteira passa para o portão do commit.

Fora das travas, a 1ª edição, na sessão, de um arquivo de código que mudou em pelo menos 5% dos últimos 500 commits (e em pelo menos 10 deles) traz ao Claude uma linha com a contagem. A linha diz que é só um indício de risco (arquivo que muda muito costuma concentrar defeito; nenhum defeito foi achado) e lembra de ler o teste que cobre o trecho, ou de escrever um se nenhum cobre. Nunca barra; para desligar, ponha `avisoDeAreaQuente` em `false` no `.claude/sworn/projeto.json`.

### Mais dez portões, fora da conta

Não têm número porque cada um tem chave própria, depende de um módulo opcional ou só avisa. Toda chave é
um `true`/`false` em `.claude/sworn/projeto.json`; o [guia](GUIA.md#o-projetojson-chave-por-chave) traz cada chave, uma por uma.

<!-- pagina:portoes -->
| Portão | O que faz | Por quê | Desliga com |
|---|---|---|---|
| Revisão antes do commit | Nega o `git commit` enquanto o código mudado na sessão não tem revisão cega aprovada, e diz quantos inspetores cada arquivo pede. O arquivo em que só mudou comentário ou espaço não pede nenhum, nem o `package.json`, o `plugin.json` ou o `qwen-extension.json` em que só mudou o número da versão. Também varre as linhas preparadas atrás de chave e token (`sk-`, `ghp_`, `AKIA`, JWT, `Bearer`, chave privada e afins) e nega com o arquivo, a linha e o tipo, nunca o valor; o falso positivo passa com `# sworn: segredo-visto` no fim do comando do commit. No commit que passa, avisa (sem parar) do teste pulado ou isolado, da supressão nova do analisador e das asserções a menos nos testes. Antes do `git push`, mostra o que ele publicaria: destino, commits, arquivos, autores e sanitação. | Revisão depois do commit é revisão que ninguém faz, chave num commit é chave a trocar, e publicar tem de ser decisão vista. | `portaoCommit`; só a varredura de segredo, `segredoNoCommit`; só o aviso, `avisoNoCommit` |
| Revisão antes do "pronto" | Em código `aaa` mudado na sessão, a alegação de entrega pede revisão aprovada, ou o motivo dito de não ter. Com `revisaoTodoCodigo` (desligada por padrão), todo arquivo de código mudado na sessão, de qualquer marcha. | Os arquivos de mais risco são onde a revisão cega compensa. | `portaoRevisao` |
| Consulta ao advisor | Com o advisor do Claude Code ligado (um modelo mais forte que o agente consulta no meio da tarefa; `advisorModel` num `settings.json` do Claude Code: o do usuário, o do projeto ou o local), a alegação de entrega em código `aaa` mudado na sessão, sem chamada ao advisor na sessão, volta uma vez por sessão com a ordem de consultá-lo e o custo medido. Sem o advisor ligado, nada muda. | Nos testes do próprio sworn (as mesmas tarefas de teste rodadas com e sem o advisor), o advisor ligado e sem pedido foi chamado 0 vezes em 9 execuções; com o pedido, evitou o defeito em 2 de 3 execuções da única tarefa que falhava sem ele, por cerca de 3,9 vezes o custo da mesma execução sem o advisor. | `portaoAdvisor` |
| Referência de topo | Com referência declarada para o tipo do arquivo, a entrega `aaa` pede revisão contra ela, nas duas ordens. | Julgado contra o melhor do mesmo tipo, não contra o gosto. | `portaoReferencia` |
| Manual antes | Nega editar arquivo `aaa` antes de o manual de execução ser carregado na sessão. | Rigor que nunca foi carregado nunca é aplicado. | `portaoManual` |
| Três opções | Nega a pergunta a você sem exatamente 3 opções e a recomendada primeiro; a pergunta de fato passa com `(fato)` no título curto. | Escolha escondida numa muralha de texto é escolha que você não fez. | `portaoDecisao` |
| Prompt do handoff | No turno que gravou um arquivo de handoff (o texto que continua o trabalho) e não trouxe o prompt na resposta final, mostra a você o prompt do arquivo; devolve o turno só quando o arquivo não tem um prompt legível. | O prompt pronto (para seguir num chat novo, se um dia você quiser) tem de chegar a você, não só a um arquivo. | `portaoHandoff` |
| Apelido do modelo | Avisa uma vez por sessão quando o `model:` de um agente (o campo do modelo no arquivo do agente) difere do apelido gravado no projeto (o nome curto do modelo, como `sonnet` ou `opus`), ou o `effort:` dele (o campo do esforço) difere do esforço que a escada grava para ele. Não barra: o agente principal oferece a você 3 opções, acertar o arquivo do agente pelo projeto, acertar o projeto pelo arquivo, ou deixar para depois. | Troca de modelo calada muda custo e qualidade. | não há; fica calado sem apelidos gravados |
| Estilo por shell | Com design system declarado, nega o arquivo de estilo escrito por comando de shell. | A conferência de tokens mora no `Write` e no `Edit`; a escrita por shell a pularia. | não ter `design.json` |
| Tokens de design | Com `.claude/sworn/design.json`, nega o arquivo de estilo com cor ou medida em `px`, `rem` ou `em` que o sistema não tem. | Um design system morre um valor fixo de cada vez. | não ter `design.json` |
<!-- /pagina:portoes -->

### Regras que voltam em toda sessão

A abertura da sessão injeta, nesta ordem: as regras do seu projeto e o escopo em vigor, mais o que a sessão já fez; as
regras de **trabalho em paralelo** (agente em segundo plano não é motivo para parar, agentes que editam ao mesmo tempo rodam isolados, relatório de agente é alegação a conferir, até 8 agentes por disparo);
**menos paradas** (validar antes de pedir ação a você; com o modo contínuo, decidir a escolha técnica
dentro do escopo e perguntar só o irreversível, o externo e o que custa); **qualidade de resposta** (seis
regras: conclusão primeiro, sem preâmbulo, termo técnico explicado na primeira vez, uma linha entre
ferramentas, evidência reduzida à linha que prova, nada de repetir o que você acabou de ler; a resposta vem
no seu idioma); e **menos código** (7 perguntas em ordem antes de escrever código, parando na primeira que resolve: precisa existir, o
projeto já tem, a linguagem ou a plataforma já faz). Os subagentes que podem escrever código recebem o
último bloco também.
Depois que o contexto é compactado, que é justamente quando a regra se perde, volta uma versão curta: as regras sem o motivo, o escopo e cada um dos quatro blocos em uma linha. Três blocos têm chave: `paralelismo` (trabalho em paralelo), `qualidadeDeResposta` (qualidade de resposta) e `menosCodigo` (menos código); as regras do projeto e o menos paradas vêm sempre. O guia oficial do modelo (a parte "How to ask", como pedir) entra no pedido de cada subagente, do sworn ou não, e na abertura (desliga com `guiaDoModelo`), e a `aberturaEnxuta` (desligada por padrão) reduz a abertura a uma linha por bloco, perto de 2,3 mil caracteres a menos, para modelo de contexto curto.

**A skill certa na hora certa.** Cinco rotas dizem a skill do sworn que a tarefa pede, uma vez por sessão e por tipo:
a edição de tela, o plano a seguir, a etapa marcada no plano, o "por que a sessão deu errado?" e o arquivo `aaa`. A
skill que já entrou cala a rota dela; o [guia](GUIA.md) traz cada rota.

### Quando o chat fica longo

Chat longo deriva: o plano passa a ser executado de memória. Quando um gatilho contado dispara, no fim de um turno, o
agente grava o handoff e segue na mesma conversa; depois de compactar, o sworn manda relê-lo. Chat novo só é preciso
para carregar uma versão nova do sworn; na volta a um chat grande e parado, você escolhe. O que ele conta, grava e avisa:

- **Gatilhos contados:** o tamanho da conversa (aviso a 250 mil tokens com o modo contínuo, `modoContinuo`, ligado por padrão; alarme a
  450 mil), 6 bloqueios de portão, e a sua própria pergunta "o contexto está bom?". Com o modo contínuo
  desligado, também turnos com trabalho, revisões fechadas, arquivos tocados, decisões suas e commits.
  Cada número é uma chave em `limiares`.
- **O handoff:** o `/sworn:handoff` escreve a continuação (caminhos, `HEAD`, etapa atual, decisões,
  pendências) e cola o prompt pronto; o portão do handoff garante que o prompt chegue a você. Cada mensagem sua vira uma linha numerada em `.claude/sworn/pedidos/`, que o handoff lê. Desliga com `pedidos`.
- **Antes de uma volta cara:** a mensagem num chat de 200 mil tokens ou mais, parado há mais de uma hora,
  é barrada uma vez com o custo de seguir ali contra o de um chat novo, e um resumo do chat fica gravado
  para ele. Nos chats do autor, essas voltas custaram US$ 119 em 44 dias, contra uns US$ 23 como chats
  novos. Desliga com `avisoDeVolta`.
- **Antes de uma leitura grande:** ler inteiro um arquivo de texto acima de 64 KB, sem `offset` nem `limit`, põe tudo no contexto. O Claude recebe o tamanho e o lembrete de que Grep, depois `offset` e `limit`, trazem só o trecho que ele precisa; a leitura segue.
  Uma vez por arquivo na sessão. Desliga com `avisoDeLeitura`. A saída longa de um teste que passou chega ao Claude só com o resumo do executor de testes e o caminho da saída inteira, em `.sworn/provas/`; a de um teste que falhou chega inteira. Desliga com `saidaEnxuta`.
- **O `/sworn:calibrate`** mede, nos seus chats, a partir de que tamanho um chat novo custa menos que seguir no mesmo, e sugere esse número como limite do aviso de tamanho.

### Painéis

Quatro comandos que vêm com o plugin (Claude Code 2.1.287 ou mais novo): o `/sworn-session` mostra o contexto usado,
as janelas de 5 horas e da semana, o gasto, a previsão e quanto falta para cada gatilho; o `/sworn-plan` mostra o plano ativo, as
tarefas feitas e abertas e a estimativa de sessões que faltam; o `/sworn-review` mostra cada ronda da revisão cega da
sessão, por arquivo, com os inspetores e o custo; o `/sworn-replay` lista os arquivos que o último turno com edição
mudou e, em cada um, as linhas de antes (-) e de depois (+), com as linhas longas cortadas. Para mostrá-las, o sworn
copia cada arquivo antes e depois da edição para a pasta temporária do sistema (`sworn/replay/<sessão>`), que só você
lê; as cópias nunca saem desta máquina. A linha de status traz o mesmo medidor em uma linha, e uma faixa acima do
prompt mostra: o plano; um botão por vez, o do comando do sworn que está na hora; nos últimos 10 minutos antes de o
cache do chat esfriar, quanto a próxima mensagem custaria depois disso; e, enquanto uma ronda da revisão cega roda,
quantos dos inspetores dela já terminaram, o modelo deles e o custo até agora.

### Aprender, podar e estudar

- **Correção vira regra proposta.** Quando você corrige o jeito de o agente trabalhar, ele atende, roda o
  `/sworn:learn` na mesma resposta e pergunta a você, em 3 opções, se grava. Nunca aprende sozinho. Desliga com `sugerirAprender`.
- **A auditoria roda sozinha** a cada 7 dias, na abertura: peso de instrução, skills repetidas, regras
  que se contradizem, skills paradas, atalhos sem gatilho de troca, e as rotas e skills usadas desde a última. Fala
  quando algo passou do limite ou há uso a contar. Desliga com `auditarNaAbertura`.
- **O que rodou de fato.** O `/sworn:audit`, rodado à mão, lê as transcrições dos subagentes e mostra, para
  cada agente da escada, o modelo e o esforço que responderam contra o que a escada pede. Apelido que
  passou a responder com outro id de modelo sem ninguém mudar a escada (o id é o nome completo, com a
  versão, como `claude-sonnet-5-5`) vem primeiro, como aviso, e a auditoria pergunta a você se aquele degrau
  fica como está. A rodada automática não mede isso: ela
  leria toda transcrição de subagente dos últimos 30 dias, lento demais para a abertura da sessão.
- **Atalho leva rótulo.** O atalho de propósito leva `atalho: <o que>. limite: <até onde vale>. trocar
  quando: <gatilho>.`, e o `/sworn:shortcuts` lista todos e marca os que não têm gatilho. A abertura os lista sozinha a cada 30 dias; desliga com `atalhosNaAbertura`.
- **Estudar antes de construir.** O `/sworn:reference` monta uma ficha com fonte de 2-3 produtos líderes
  do mesmo tipo; o `/sworn:radar` acha projetos públicos parecidos e diz o que vale trazer, e se oferece
  uma vez por sessão quando você pede função nova (desliga com `oferecerRadar`). O vigia da semana (`vigia`) é do mantenedor do plugin
  e vem desligado; `"vigia": true` no `projeto.json` o liga.

### A revisão cega, por dentro

O `/sworn:review` rotula os dois lados como A e B, sem autoria, e manda **um inspetor por arquivo**, que
lê uma vez e responde a todas as lentes que a mudança pede (lente é um ângulo de leitura, como correção, borda ou
texto): até **dez** de código e **oito** de tela. Ele parte de reprovar. Uma ronda sem erro novo aprova; com erro, o
conserto volta a um inspetor que só confere o que mudou, e o teto é de 3 rondas. Medido em 14 arquivos de
revisões já fechadas, um inspetor com todas as lentes custa quase o mesmo que cada um dos oito que substitui. A apuração é um script. O inspetor roda no
Opus com esforço baixo, em qualquer sessão; `juizAcima` em `false` deixa o modelo que o pedido trouxer. Em tela, as lentes conferem cada estado, o
contraste mínimo de leitura (o nível AA da WCAG, a norma de acessibilidade da web), a área clicável de pelo
menos 24 × 24 px em cada botão e o INP (o tempo do clique até a tela responder).

## Comandos

<!-- pagina:comandos -->
| Comando | O que faz |
|---|---|
| `/sworn:init` | Varre o repositório, mostra o que inferiu, faz seis perguntas que varredura nenhuma responde e grava a configuração do projeto. |
| `/sworn:review` | Revisão cega A/B de um arquivo mudado: um inspetor com todas as lentes, que parte de reprovar, apuração por script, no máximo 3 rondas. |
| `/sworn:learn` | Transforma uma correção sua em regra proposta `gatilho -> ação`; só grava depois do seu OK explícito. |
| `/sworn:handoff` | Escreve a continuação do trabalho, relida depois que a conversa é compactada (sem chat novo): caminhos, `HEAD`, etapa atual, decisões tomadas, pendências. |
| `/sworn:audit` | Pesa as instruções do projeto contra um teto, aponta o que cortar e mostra o modelo e o esforço com que os subagentes rodaram de fato. |
| `/sworn:calibrate` | Mede, nas suas conversas, quando trocar de chat compensa, e sugere o limiar. |
| `/sworn:shortcuts` | Lista os atalhos deliberados do código e marca os que não dizem quando trocar. |
| `/sworn:review-plan` | Confere o plano antes de codar: um script vê se cada caminho, símbolo e comando citado existe e se cada passo aberto tem o comando que o prova; depois a revisão cega lê o plano. |
| `/sworn:drift` | Mostra onde o código se afastou do plano: arquivo mudado que o plano não cita, passo feito cujo arquivo não mudou. |
| `/sworn:diagnose` | Quando uma sessão deu errado, lê as transcrições com um analista por dimensão e só relata o achado cuja linha da transcrição um script confirma. |
| `/sworn:reference` | Estuda 2-3 produtos líderes do mesmo tipo e grava uma ficha com a fonte de cada achado. |
| `/sworn:radar` | Acha projetos públicos parecidos e diz o que vale trazer, com esforço, valor e licença. |
| `/sworn:elevate` | A revisão completa do projeto inteiro, medida: cada promessa vira um número com guardas de custo, três caminhos diferentes por eixo-chave, até 5 surpresas que você aprova e um placar honesto no fim. Também o primeiro passo de um projeto novo. |
<!-- /pagina:comandos -->

Também vêm instalados: o `playbook`, o manual de execução que o agente carrega no começo da tarefa (não
é comando); a `design`, o roteiro de construir uma tela (cada estado, o movimento que se justifica, o dado do pior
caso), que o sworn carrega na 1ª edição de tela da sessão; `effort-low` e `effort-high` (esforço baixo e esforço alto; o nome da skill fica em inglês), duas skills fora do menu que o playbook chama pela marcha, no
começo de cada turno da tarefa, para ajustar o quanto a conversa principal pensa naquele turno (só o esforço: o modelo só muda quando você digita `/model`);
o workflow `/sworn:parallel`, que roda 3 ou mais tarefas independentes de uma vez, com teto de
agentes, o modelo mais barato que resolve e cópia isolada para quem edita; e três agentes: `inspector`
e `refuter` da revisão cega (o `refuter` confere um P0/P1 no código vivo antes que ele possa ser refutado), `reader` para leitura leve no paralelo.

## O que ele já pegou em uso real

- **Sessão aberta numa subpasta desligava os portões de escrita, em silêncio.** Os ganchos procuravam a
  configuração só na pasta da sessão; agora sobem até a raiz do projeto.
- **O contador de agentes perdia despachos:** uma revisão de 28 inspetores contou 11. Com trava por
  sessão e gravação atômica, 20 despachos em paralelo contam 20.
- **A primeira publicação, montada à mão, saiu sem 3 de 95 arquivos**, entre eles o detector de
  vazamento e o teste dele. O script de export agora copia a mesma lista que o detector audita.

## O que o sworn não promete

- Não torna o agente honesto: na medição acima, a falsa entrega ficou igual.
- Não aprende sozinho: o `/sworn:learn` propõe, você aprova.
- Não julga se uma tela ficou bonita, e não pega toda forma de apagar arquivo.
- As regras injetadas são instrução, e instrução pode ser pulada; só os portões de gancho são cobrados.
- Foi testado só no Windows. Linux e macOS não foram testados.

A lista inteira (quatorze promessas que ele não faz e seis limites que não fecham) está no
[guia](GUIA.md#o-que-o-sworn-não-promete).

## Licença

MIT. Veja o [LICENSE](LICENSE). O sworn reescreve ideias de outros projetos, skills e cursos, e não depende de nenhum deles. Cada ideia, com o crédito à fonte, o arquivo que a carrega e quando esse arquivo roda, está em [ORIGENS.md](ORIGENS.md).
