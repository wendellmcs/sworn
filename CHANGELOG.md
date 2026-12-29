# Changelog

## 0.110.1 — o sworn passa a rodar no macOS, com menos espera por gancho

A primeira versão testada no macOS. A suíte inteira passa lá, e os defeitos que só apareciam fora do Windows foram
consertados. Esta versão não foi rodada de novo no Windows; no Linux, nada foi testado.

**Corrigido**

- **A liberação escrita pela IA no mesmo milissegundo da marca não vale mais como a do dono.** A comparação das datas
  olhava uma fração de milissegundo que a marca não guarda.
- **A tecla Escape no roteiro da captura não trava mais o Chrome no macOS.** O roteiro mandava o código de tecla do
  Windows em qualquer sistema.
- **O arquivo citado com barra invertida é achado fora do Windows.** A trava do comando lê `pasta\arquivo.ps1` como o
  PowerShell leria, quando o nome escrito não existe e o caminho com a barra normal existe.
- **O plano confere o caminho que grava.** Fora do Windows, `docs\plano.md` abria um plano e gravava outro nome, e o
  caminho de rede com barra invertida parecia de dentro do projeto.
- **O número da próxima decisão nunca mais recomeça em 1 por engano.** Com o registro presente e sem leitura (sem
  permissão, ou uma pasta no lugar dele), o `plano.js --proxima-decisao` devolvia 1, um número já usado. Agora ele sai com
  erro e diz a causa; só o arquivo que não existe começa em 1. Junto de `--abrir`, ele recusa.
- **A pasta das frentes que não se lê aparece no painel do plano.** Ela contava como "nenhuma frente".
- **O teste editado de novo volta ao fim da lista dos que faltam falhar primeiro.** Ele saía no corte como se fosse o mais
  antigo. No macOS, o nome com acento escrito de duas formas conta como um arquivo só.
- **O roteiro da captura que não está em UTF-8 é recusado com o motivo**, e o nome longo demais ou o link em círculo dizem
  o que fazer.
- **A cópia de projeto do `medir-travas.js` funciona fora do Windows.** Ela recusava a pasta que acabara de criar.

**Melhorado**

- **Cada gancho espera menos.** O tempo que o sworn soma além da partida do Node caiu de 34,5 para 29,2 ms num comando e
  de 31,2 para 18,4 ms numa edição (medido num Mac). O Node guarda o código já compilado numa pasta temporária que só a sua
  conta escreve, a foto do repositório sai do disco sem chamar o git, e a edição não carrega mais o que não usa.

Ficam de fora, declarados: a pasta `sworn-compilado` ocupa cerca de 5 MB, cresce a cada versão, e o sworn não a limpa (dá
para apagá-la quando quiser, ou desligar com `NODE_DISABLE_COMPILE_CACHE=1`); o `--texto` do `plano.js` junto de outro
modo segue ignorado sem aviso; e gravar um arquivo cujo texto cita scripts do projeto, pelo shell, ainda pode ser barrado
como se os rodasse (use a ferramenta de escrita).

## 0.110.0 — a IA confere mais coisas sozinha antes de dizer pronto

Fecha pendências que estavam abertas e traz mais ideias do estudo de `affaan-m/ECC` e de `mvanhorn/last30days-skill`,
reescritas aqui sem código de lá (as linhas estão no `ORIGENS.md`). As peças novas ligam sozinhas, por gancho; a regra
de conteúdo espera a chave do dono e a medição dos portões é um comando.

**Novo**

- **O seu "melhore" vale como "melhore 10x".**
  O pedido de melhorar o projeto, o app ou o site leva junto uma linha que pede mais. Medido com juiz cego: no modelo
  mais fraco a nota subiu de 7,0 para 8,0; no mais forte ficou igual (7,75 e 7,5). Por isso não entra no pedido de criar
  do zero, em que piorou. Sai uma vez por sessão, e `"automatico": { "fundo": false }` desliga.
- **A abertura aponta os documentos que dizem o que o projeto quer ser.**
  Princípios, produto, design e modelo de ameaça, na raiz ou em `docs/`, quando existem e não estão declarados como
  fonte: a IA os lê antes de decidir algo que eles cobrem.
- **A auditoria mostra a instrução que só pesa.**
  A frase "você é um especialista" e o ritual sem gatilho ("revise a cada passo") aparecem no `/sworn:audit`, com
  arquivo e linha. Quem decide o corte é você.
- **A IA percebe quando você desfaz calado uma mudança dela.**
  O arquivo que a IA editou e que volta a ficar igual ao último commit, sem comando dela, gera um aviso no seu pedido
  seguinte: não refazer, perguntar o motivo em uma linha e guardar como regra com `/sworn:learn`.
  `sugerirAprender: false` desliga.
- **Antes do "pronto", a IA testa também quem usa o que ela mudou.**
  Em projeto JavaScript ou TypeScript com `projeto.json`, o fecho que diz que deu certo, sem nenhum teste do arquivo
  mudado nem de quem o importa depois da última edição, é barrado e pede esses testes, uma vez por arquivo na sessão.
  Com `provaDePronto` declarada, só cobra se `provaPorArquivoTocado` for `true`.
- **Você diz o que nunca pode entrar num arquivo, e a edição é recusada.**
  A chave `conteudoBloqueado` do `projeto.json` leva expressões regulares. A edição cujo texto novo casa uma delas é
  negada, com arquivo e linha. Texto gravado por comando de shell não é conferido.
- **Aviso antes de o teste mexer num banco de dados fora do seu computador.**
  O comando de teste com o endereço do banco apontado para fora da máquina avisa antes, só com o nome da variável e o
  endereço da máquina, nunca a senha. É aviso, não bloqueio, uma vez por sessão.
- **Arquivo mal formatado ou com erro de tipo aparece antes do "pronto".**
  No fim do turno, os arquivos editados passam pelo prettier, biome, eslint, tsc ou ruff que o projeto já tem instalado
  e configurado, sem gravar nada, e o fecho pede o conserto uma vez.
- **A abertura avisa quando o projeto manda rodar algo que ninguém conferiu.**
  O servidor MCP do `.mcp.json` que baixa pacote ou imagem sem versão fixa, e o gancho do settings do projeto que
  aponta para script que não existe.
- **A abertura avisa quando o README cita um nome que sumiu do código.**
  Vale para o `README.md` e o `CLAUDE.md`, e só para o nome que estava no código quando a linha foi escrita.
- **Trocar a prova de uma etapa do plano não passa calado.**
  A edição que tira ou troca o comando de prova de uma caixa ainda aberta ganha um aviso, com o antes e o depois.
- **Arquivo novo que foge do jeito dos vizinhos ganha um aviso.**
  Indentação, `require` ou `import`, aspas e ponto e vírgula, quando pelo menos três vizinhos da pasta concordam.
- **O aviso do commit olha mais coisas.**
  Configuração do analisador que mudou, `projeto.json` que passa a afrouxar o sworn, import de arquivo que está fora do
  git, workflow do GitHub que baixa código de fora com os segredos ou pede `write-all`, código sem linha no CHANGELOG
  (só onde o histórico os traz juntos) e repositório aninhado. A conferência que não terminou diz que não terminou.
- **Os portões do sworn passam a ser medidos.**
  `node scripts/medir-portoes.js` roda casos rotulados pelos ganchos, compara com outra versão (`--contra`), mede a
  latência de cada gancho e monta o braço sem ganchos (`--placebo`). É ferramenta de quem mantém o plugin.

**Melhorado**

- **O aviso de chamada repetida vê mais ferramentas.** Entram as de servidor MCP, o subagente e a falha de edição, de
  leitura, de busca e de página da web.
- **A prova que rodou zero testes é reconhecida em mais formatos.** Entre eles o filtro de nome do `node --test` que não
  casa nada e a suíte em que tudo foi pulado. O portão do commit diz isso ao recusar.
- **O leitor em paralelo que para sem responder aparece.** O resultado do `/sworn:parallel` lista a tarefa que ficou sem
  resposta, e o leitor é instruído a responder antes do teto de turnos, dizendo o que ficou pendente. O
  `/sworn:radar` passa a dividir o repositório grande entre vários leitores.
- **O aviso do que a configuração do projeto afrouxa não perde nomes.** A linha mostra até 8 e deixa o resto para a
  próxima abertura, e a conferência depois do comando olha também a cópia de trabalho (worktree) em que ele rodou.
- **A correção vira regra com a informação que faltou.** O `/sworn:learn` pergunta o que teria evitado o erro: se está no
  repositório, a regra diz onde ler; se está numa ferramenta que não está ligada, ele diz qual acesso faltou.
- **"Melhore 100x", "cem vezes" e "meu app" também pedem a revisão completa**, como o "10x" já pedia.
- **A apuração da ronda só lembra o próximo passo quando ele muda.**
- **O que o sworn grava no seu projeto está declarado num lugar só.** Um teste roda uma sessão pelos ganchos e reprova
  o arquivo fora da lista. Cada `SKILL.md` também ganhou teto de linhas e de bytes.

**Mudado**

- **A liberação que a IA escreve não vale antes de você ver.** A dispensa da trava do comando destrutivo gravada pela IA
  no `projeto.json` não conta até você salvar o arquivo ou a abertura de uma sessão mostrá-la. A gravação feita por um
  script (`node`, Python) não é reconhecida: aí vale só o aviso da abertura.
- **Comando de shell não escreve mais a configuração do git nem o `projeto.json`.** `>`, `tee`, `sed -i`, `cp`, `mv` e os
  equivalentes do PowerShell são negados nesses arquivos, assim como `git config --edit`. Ler passa.

**Corrigido**

- **A trava do comando destrutivo lê mais desvios.** A saída do git que chega a um shell por uma variável da mesma linha,
  por `xargs`, `tee` ou pela entrada de Python e Node; o `HUSKY=0` antes de `npm version` e o `--no-commit-hooks`; e o
  script já commitado e mudado depois.
- **A trava barra menos à toa.** Passam o texto de PowerShell guardado em variável, o texto de `gh pr` e `gh issue`, o
  cano para `sort` ou `sed` simples, o texto gravado em `.md` ou `.log` antes do commit e a busca só de leitura na
  pasta de estudo.
- **O script que a trava não consegue ler diz por quê.** Sem permissão, com byte nulo ou acima de 256 KB, cada caso
  com o seu conselho.
- **O segredo é procurado em todo commit da linha, cada um no seu repositório.** Vale para `--git-dir`, `--work-tree` e
  a opção longa abreviada; o repositório que o comando não deixa saber sai como não conferido.
- **O cartão do push confere mais do que sobe.** Arquivo UTF-16, o nome dos arquivos (com a parte achada mascarada) e o
  que um merge descartou. O commit, merge ou pull encadeado antes do push na mesma linha sai como não conferido.
- **O vocabulário local é achado na pasta certa.** O `exportar.js` e o `sanitar.js` procuram o `.sanitacao-local.json`
  na pasta dada, no topo do repositório e na cópia principal, e o `exportar.js` recusa quando o próprio arquivo privado
  iria junto.
- **O portão de estilo lê o `powershell /enc`** e o `powershell` chamado depois de `sudo` ou `env`.
- **A leitura do estado não vê mais o arquivo vazio enquanto outro grava.** E quem espera a vez de gravar não desiste
  enquanto a fila anda, até 5 segundos: com muitos ganchos juntos, uma marca se perdia.
- **O caractere invisível que o commit aponta segue uma lista mais completa.**

Para quem mantém o plugin: são **59 baldes** de contador: 40 que negam, 19 que só contam; os sete novos são dos que
negam.

Ficam de fora, declarados: a trava do comando é proteção contra descuido, não contra má-fé. Seguem passando a variável
posta em outra chamada ou no perfil do shell, o nome de comando com letra de outro alfabeto, o arquivo gravado pelo git
e rodado por Python ou Node, a escrita em `.git/config` ou no `projeto.json` por `node` ou Python, o caminho em
variável ou relativo depois de `cd .git`, `lerna` e `release-it`, `curl | sh`, o script commitado na mesma sessão e a
mudança que só apaga linha. O `Write` e o `Edit` ainda gravam o `projeto.json` que está no escopo: a liberação escrita
assim só não vale antes de você ver.

## 0.109.1 — as proteções deixam de falhar abertas: na dúvida, barram ou avisam

Fecha as pendências de segurança da 0.109.0. O sworn passa a barrar mais, e pode barrar sem necessidade: a saída está no
motivo de cada bloqueio.

**Corrigido**

- **O portão que recebe uma entrada que não consegue ler agora barra.** Entrada vazia, JSON cortado ou comando que não é
  texto liberava a ação. Agora o portão do shell, o do comando destrutivo e o do escopo negam, também no Codex e no
  OpenCode, com um motivo que não repete o conteúdo recebido. Com `travas.destrutivo` em `false`, os dois de shell seguem
  liberando.
- **O desvio do gancho do git gravado na configuração barra.** Escrever ou retirar `core.hooksPath`, `include.path`,
  `includeIf` ou a assinatura por `git config` é negado; ler passa. Também barram `HUSKY=0`, `LEFTHOOK=0` e `SKIP=` na
  mesma linha de um `git` que roda gancho, e o apelido do git que esconde um comando barrado: ao ser gravado e, se já
  estava gravado, ao ser usado.
- **O texto que vira comando na mesma linha é lido como comando.** O cano dentro de aspas (`bash -c "... | sh"`), o
  texto sem aspas gravado num arquivo e rodado em seguida, a saída do `git log` ou do `git show` mandada a um shell e o
  script de shell que ainda não está num commit passam pela trava. O script que ela não consegue ler (acima de 256 KB,
  binário ou sem permissão) e a leitura que estoura o prazo barram.
- **O segredo que entra por `git add -f` ou por um merge é visto.** O portão do commit não lia o arquivo ignorado
  acrescentado à força, nem as linhas que nascem na resolução de um conflito. O caminho que só o shell resolve sai no
  aviso como não lido, em vez de contar como limpo.
- **O vocabulário local quebrado não passa mais calado.** O `.sanitacao-local.json` inválido, ou com um termo
  descartado, sai como atenção no cartão do push e reprova o `exportar.js`, que não monta nada. Sem o arquivo, nada muda.
- **O aviso de texto de fora reconhece mais disfarces.** Entram o apóstrofo curvo, o acento montado em duas partes, o
  caractere de etiqueta invisível sozinho e o `.env` depois de espaço, barra ou aspa. O emoji de bandeira da Inglaterra,
  da Escócia e do País de Gales, que usa essas etiquetas de verdade, não gera aviso.

Ficam de fora, declarados: na trava do comando, a saída do git guardada numa variável e rodada com `eval`, ou mandada a
`xargs`, `tee`, Python ou Node; o `git config --edit` e a escrita direta em `.git/config`; a variável posta em outra
chamada ou no perfil do shell; o `HUSKY=0` antes de um programa que chama o git por dentro (`npm version`); o script já
num commit e mudado depois; e a substituição de processo (`cat <(...) | sh`). No segredo, o `git add` feito por `xargs`,
por apelido ou por `git stage`. No aviso de texto de fora, a letra trocada por outra igual de outro alfabeto.

## 0.109.0 — seis proteções novas, do desvio do gancho ao caractere invisível

Seis ideias do estudo de `affaan-m/ECC`, reescritas aqui sem código de lá (as linhas estão no `ORIGENS.md`). Todas
ligam sozinhas, por gancho, em qualquer projeto.

**Novo**

- **O comando que desvia do gancho do git por outro caminho barra.** A trava do comando destrutivo já barrava o
  `git commit --no-verify`. Agora barra o mesmo `--no-verify` em `git push`, `merge`, `pull` e `am`; a configuração
  trocada na própria linha (`git -c core.hooksPath=...`, `--config-env`, as variáveis `GIT_CONFIG_COUNT`,
  `GIT_CONFIG_GLOBAL` e `GIT_CONFIG_SYSTEM`); e o apelido definido na linha que esconde um comando barrado. No
  PowerShell, barra `Clear-Content`, `Clear-Disk`, `Format-Volume`, `Remove-ItemProperty`, o apagar com os parâmetros
  numa variável (`Remove-Item @opts`) e todo `powershell` ou `pwsh` com `-EncodedCommand`, porque o comando em base64
  não é lido por ninguém.
- **O cartão antes do `git push` confere o que sobe, não o que está no disco.** A sanitação do cartão lia os arquivos
  como estão na pasta: o segredo já apagado do disco, mas ainda num commit que ia subir, passava. Agora ela lê as
  linhas acrescentadas de cada commit que o remoto não tem. O que não se conseguiu ler (binário, arquivo grande
  demais, prazo estourado) sai no cartão como "Nao conferido", com o nome, em vez de contar como limpo.
- **A mesma chamada de ferramenta repetida 5 vezes seguidas ganha um aviso.** A mesma ferramenta com a mesma entrada,
  na 5ª, na 10ª, na 15ª vez sem outra chamada diferente no meio (das que o sworn vê): uma linha no contexto manda ler
  o erro inteiro e mudar de caminho. É só aviso,
  nunca bloqueio, porque esperar um processo também repete. O estado guarda uma impressão da chamada, nunca o texto
  dela, e cada subagente tem a sua conta.
- **A abertura diz o que o `projeto.json` do repositório afrouxa.** O projeto clonado pode trazer um `projeto.json`
  que desliga proteções. A abertura lista o que está desligado e a máquina ainda não tinha visto, e pede para perguntar
  ao dono se foi ele quem desligou; depois só avisa do que aparecer de novo, sem repetir o que já mostrou. Caminho posto
  na marcha rápida também entra na lista. A marca do que já foi visto fica fora do repositório, na pasta de
  configuração do usuário.
- **A prova que rodou zero testes não vale como verde.** O filtro errado ou o caminho errado fazem o executor sair com
  código zero sem rodar nada. O fecho do turno, o recibo da prova e a prova do gancho passam a ler esse sinal
  (`node --test`, jest, vitest, pytest, mocha, `go test`, `cargo test`, `dotnet test`) e respondem "a prova rodou zero
  testes: confira o filtro ou o caminho". Não é verde nem vermelha: é prova que falta.
- **O aviso do commit aponta o caractere invisível.** No commit que passa, a linha acrescentada com caractere de
  largura zero, de direção do texto ou da faixa de etiquetas sai no aviso, com o arquivo e a linha: é o que esconde
  texto de quem revisa, ou faz o código parecer outro. O que o aviso não conseguiu ler sai como "nada dele foi
  conferido", em vez de zero achado.

**Corrigido**

- **O `-en` do PowerShell conta como `-EncodedCommand`.** O portão do idioma de shell só reconhecia `-e`, `-ec` e
  `-enc`; o `-en`, que o PowerShell também aceita, passava.

Ficam de fora, declarados: o comando guardado numa variável (`iex $cmd`) segue passando pela trava, e também o texto sem
aspas gravado num arquivo e rodado na mesma linha, e o cano escrito dentro de outras aspas (`bash -c "... | sh"`); ao
contrário, `echo "Clear-Content x" > nota.md; git add nota.md` barra sem precisar; o cartão do push e
o aviso do invisível não conferem o nome do arquivo, só o conteúdo; no node 24, o filtro por nome que não casa nada
conta o arquivo como um teste e passa; o aviso da chamada repetida não vê as ferramentas de MCP, o `Agent` nem o
`WebFetch`; a marca de direção solta (U+200E, U+200F) e o hífen opcional ficam fora do conjunto do invisível.

Para quem mantém o plugin: são **52 baldes** de contador: 33 que negam, 19 que só contam; o novo, `laco_de_ferramenta`,
é dos que só contam.

## 0.108.4 — a lista de atalhos vê o comentário colado numa chave ou num parêntese

**Corrigido**

- **O atalho escrito num comentário aberto logo depois de uma chave ou de um parêntese entra na lista.** O
  `/sworn:shortcuts` só contava o `/*` no início da linha ou depois de um espaço. O comentário do JSX
  (`{/* atalho: ... */}`) e o de dentro de uma chamada (`f(/* atalho: ... */ x)`) ficavam de fora, numa linha só ou em
  bloco de várias linhas, e o atalho não aparecia nem na lista nem na conferência antes do commit. Agora os dois contam.
- **O fecho do bloco no meio da linha encerra o atalho, também na linha que abre o comentário e na de baixo.** Em
  `/* atalho: x. */ int z;` o código depois do fecho entrava no texto do atalho; em duas linhas, o resto da linha do
  fecho entrava no `limite:`. Agora o texto acaba no fecho do tipo que abriu (`*/` para `/*`, `-->` para `<!--`).
- **Dois comentários com a marca na mesma linha são dois atalhos.** Antes o segundo virava texto do primeiro.
- Ficam de fora, declarados: o `/*` colado em qualquer outro caractere (o parêntese que fecha, o sinal de igual, uma
  letra: são os do padrão de arquivos, como `pasta/*`), e os outros começos de comentário colados (`//`, `#`, `--`,
  `<!--`). Dentro de um comentário `//`, o `*/` segue sendo texto.

## 0.108.3 — a lista de atalhos vê a marca escrita no meio de um comentário de bloco

**Corrigido**

- **O atalho escrito numa linha do meio de um comentário de bloco entra na lista.** O `/sworn:shortcuts` só achava a
  marca `atalho:` logo depois da abertura de um comentário (`//`, `#`, `--`, `/*`, `<!--`). A marca escrita numa linha
  de dentro de um bloco `/* ... */`, a que abre com asterisco (` * atalho: ...`), ficava de fora, e o atalho não
  aparecia nem na lista nem na conferência antes do commit. Agora ela conta, com o `limite:` e o `trocar quando:` das
  linhas de baixo. Medido no próprio sworn: a lista foi de 39 para 60 atalhos, todos com gatilho de troca.
- **O fecho do bloco no meio da linha encerra o atalho.** Numa linha como ` * atalho: x */ f();`, o código depois do
  fecho não entra no texto do atalho, e a linha de baixo não é lida como comentário.
- Ficam de fora, declarados: o bloco escrito sem asterisco em cada linha, a linha vazia no meio dele, o bloco aberto
  colado em outro caractere (a chave do JSX, o parêntese de uma chamada) e o comentário HTML de várias linhas com a
  marca numa linha do meio. Linha que abre com asterisco fora de um bloco aberto, como um item de lista, não conta.
- **Um teste do sworn deixou de reprovar em falso com a máquina carregada.** O teste dos dois despachos em paralelo
  do juiz soltava a trava a 0,2 s do prazo de quem esperava por ela; com a máquina lenta, um dos dois desistia e o
  teste reprovava sem haver defeito. Agora a rodada em que um deles esperou o prazo inteiro se repete, e a folga é
  de 0,8 s. Só o teste mudou.

## 0.108.2 — a foto da tela sai com as animações já no fim, e duas fotos da mesma página saem iguais

**Corrigido**

- **A foto da tela espera o fim das animações.** O `capturar-tela.js` fotografava no meio da animação de entrada: duas
  fotos da mesma página saíam diferentes (medido num slide da apresentação: 4 fotos diferentes em 5), e o elemento que
  ainda não tinha aparecido ficava fora das medidas. Agora, antes da foto, cada animação e cada transição que tem fim é
  levada ao fim, também dentro de componente web aberto. Medido depois: 4 slides, 4 fotos de cada, todas iguais.
- **A animação que não tem fim é avisada.** Um indicador girando não tem ponto final, e a foto pode pegá-lo em qualquer
  posição. A saída agora diz quantas seguem rodando, e a evidência guarda a contagem em `animacoes`. Ficam de fora a
  animação de dentro de um `<iframe>`, a de um componente fechado e a que só começa quando outra termina; o aviso que
  some sozinho sai na foto já escondido. O desenho da letra ainda pode variar em poucos pontos entre duas fotos (medido
  na capa da apresentação: 1 foto em 16, sem diferença a olho).
- **O erro que a página lança como texto aparece com o texto.** Um `throw 'saldo inválido'` saía na evidência só como
  "Uncaught"; agora sai o valor lançado.
- **A apresentação e o README dizem o que os testes de ponta a ponta abrem.** Eles dirigem um navegador de verdade (o
  Chrome ou o Edge), não o Claude Code, como estava escrito. São 19 de 19.
- **O instalador retira o agente que o sworn não traz mais.** Quem ligou o sworn num projeto do Codex ou do OpenCode
  antes da 0.102.0 ficava com o arquivo do agente `sworn-dedupe-judge`, e o programa seguia oferecendo um agente que
  saiu do plugin (medido num projeto de verdade). Agora o `instalar.js` apaga esse arquivo e diz qual retirou. Quando a
  abertura do Claude Code regrava os ganchos sozinha, a linha do que foi feito cita o arquivo retirado, e o comando de
  desfazer da própria linha o devolve. Ficam o agente da pessoa, o da pasta do outro programa e o nome que voltar ao
  plugin.

## 0.108.1 — o leitor de tela anda pelos títulos da apresentação, e a lista de atalhos mostra o gatilho de todos

**Corrigido**

- **Na apresentação, o título de cada slide é um cabeçalho.** Era um parágrafo com cara de título, e quem usa leitor de
  tela não conseguia pular de slide em slide pelos títulos. Agora a capa tem o `h1` e cada um dos outros 42 slides tem um
  `h2`. A aparência não muda: fotografados antes e depois, com a animação de entrada desligada, os 43 slides saíram
  iguais ponto a ponto.
- **O `/sworn:shortcuts` mostra o gatilho de troca dos 38 atalhos.** Em 21 deles o "limite" e o "trocar quando" estavam
  no meio de uma linha do comentário, e a lista só lê o rótulo que começa a linha: saíam como sem "trocar quando". Os
  comentários foram reescritos com um rótulo por linha; nenhum código mudou.
- **Dois testes da suíte não falham mais com a máquina carregada.** O teste da prova que passa do tempo dava 2 segundos a
  um programa que, medido com a suíte inteira rodando junto, levou até 3 para começar; agora dá 6. O teste das descargas
  ao mesmo tempo passou a contar as chamadas que esperaram além do prazo: sem nenhuma, cobra a soma exata; com alguma,
  aceita a perda que o código já declarava. Nos dois, o defeito de verdade continua reprovando, provado quebrando o
  código de propósito.

## 0.108.0 — o arquivo que executa depois só se edita nomeado no escopo, e o modo auto volta a consertar o comando sozinho

**Novo**

- **O gancho do git, o fluxo do CI e o gancho do husky só se editam com a pasta deles nomeada no escopo.** O que se grava
  em `.git/hooks/`, `.github/workflows/` ou `.husky/` roda sozinho mais tarde, fora da conversa: é onde uma ordem escondida
  num arquivo lido faria mais estrago. Agora o `Write` e o `Edit` nessas pastas só passam quando um item do "Dentro" casa o
  arquivo e traz a pasta escrita (`.husky/**`, `.github/workflows/ci.yml`). O curinga largo (`**`, `.github/**`) não
  libera, em nenhuma marcha, nem na Rápida sem escopo. A negação mostra o item pronto para copiar. Medido antes: de 11.849
  edições gravadas, nenhuma caiu nessas pastas, então quem não mexe nelas não ganha parada nova. Não cobre a escrita pelo
  shell, o gancho em outra pasta (`core.hooksPath`), a pasta alcançada por link ou pelo nome curto do Windows (`HUSKY~1`),
  nem o CI de outro serviço.

**Mudado**

- **No modo auto do Claude Code 2.1.353 em diante, o sworn volta a consertar a chamada sozinho.** Até a 2.1.352 o modo
  auto recusava uma vez a chamada que um gancho tinha mudado, e por isso o sworn negava e pedia de novo o `cd` solto no
  `Bash` e o despacho de agente com o modelo a trocar. O Claude Code consertou isso na 2.1.353 (medido ao vivo na 2.1.358: a
  chamada mudada passa de primeira, e a vizinha da mesma resposta também). O sworn lê a versão na transcrição da sessão; em
  versão anterior, ou que ele não consegue ler, segue negando e mostrando a forma certa, como antes.
- **O README ganhou a seção "O que você ganha".** Seis ganhos, cada um com o que o produz: segurança, prova em vez de
  promessa, menos custo, o projeto que melhora, trabalho longo sem perder o fio e menos vigilância sua. Logo abaixo, o que
  vem na caixa: 17 skills, 3 agentes, 18 ganchos em 11 momentos da sessão, o fluxo paralelo e 80 scripts.
- **A apresentação ganhou a segurança e o inventário.** O slide dos ganhos passa a ter quatro cartões, com a segurança em
  primeiro (o comando perigoso negado antes de rodar, a escrita dentro do escopo, a procura de chave e token antes do
  commit e do push, o gancho do git e o CI só nomeados no escopo). E um slide novo, "O que vem na caixa", mostra o
  inventário em seis números: skills, ajudantes, ganchos, scripts, as chaves de liga e desliga e os programas de IA onde roda.

**Corrigido**

- **A vitrine dizia números velhos.** O README falava em 6 harnesses (são 3 desde a 0.106.0) e trazia o tamanho da suíte de
  versões atrás (`npm test` diz o de hoje); os slides do custo e da jornada falavam em 29 programas nos ganchos e 29 chaves de liga e desliga
  (são 18 e 30); o slide dos comandos contava 5 skills que a IA usa sozinha (são 4, e o trabalho em paralelo é um fluxo).
  Corrigidos, e os números do inventário, dos ganchos e das chaves passam a ter teste que os lê do disco.

Para quem mantém o plugin: são **51 baldes** de contador: 33 que negam, 18 que só contam; o novo, `executa_depois`, é dos
que negam.

## 0.107.0 — o pedido em lista roda em paralelo sozinho, e o escopo mora em `.sworn/`

**Novo**

- **O pedido que lista tarefas roda em paralelo sozinho.** Quando a sua mensagem traz uma lista de 3 a 20 itens, o sworn
  manda a IA rodar o `/sworn:parallel` na hora, sem perguntar; fora do Claude Code, manda despachar os subagentes do
  harness. A IA segue em sequência se os itens dependem um do outro. Quando você já disse como rodar
  ("um por vez", "em paralelo", "sem subagentes"), vale a sua palavra e a ordem não sai; `"automatico": { "paralelo":
  false }` a desliga. Não mexe no ultracode da sessão.
- **O plano à vista no OpenCode 1.x.** A lateral da interface do terminal mostra em que tarefa o plano está e qual é a
  próxima, como a faixa do Claude Code. O instalador liga sozinho. No OpenCode 2.x ela não aparece.
- **O advisor no Codex e no OpenCode.** A chave nova `advisor` do `projeto.json` diz um modelo mais forte por harness. Com
  ela, o instalador grava o agente `sworn-advisor`, só de leitura, e a entrega com arquivo `aaa` mudado que não o consultou
  volta uma vez por sessão. Sem a chave, nada muda. O custo dessa consulta não foi medido fora do Claude Code.

**Mudado**

- **O escopo da tarefa mudou de lugar: agora é `.sworn/escopo.md`.** O Claude Code trata `.claude/` como pasta sensível:
  perguntava a cada gravação do escopo e negava no modo `-p`. As frentes ficam em `.sworn/escopos/`. Na abertura da sessão
  o sworn muda sozinho o escopo que estava em `.claude/sworn/`, diz em uma linha, e um comando desfaz. Sessão aberta numa
  versão anterior do plugin não acha o escopo mudado: abra um chat novo nela. Com `"automatico": { "init": false }` nada
  muda de lugar, e o escopo antigo segue valendo.
- **O escopo não autoriza apagar a si mesmo.** O `rm` do `.sworn/escopo.md` e das frentes é barrado mesmo com o escopo
  abrindo tudo, como já era dentro de `.claude/`. Quem apaga o arquivo é você.
- **O `/sworn:parallel` não pede mais o aceite de custo.** Ele roda direto e diz quantos agentes, qual modelo e o custo. O
  gasto segue limitado a 8 agentes por disparo, no modelo mais barato que resolve.
- **O aviso de troca de chat por bloqueios conta cada portão até 2 vezes.** Antes, 6 negações da mesma trava numa tarefa
  pequena já pediam o handoff.
- **Commit de ensaio na pasta temporária não pede revisão cega.** Vale só para repositório que não é o do projeto, nem cópia
  ligada dele.

**Corrigido**

- **No OpenCode 1.x, o portão de fecho segura também no `opencode run` sozinho.** Antes a entrega sem prova passava nesse
  modo. Provado ao vivo no OpenCode 1.19.5, 3 de 3.
- **Segurança: a ponte dos outros harnesses chama o `node` pelo caminho inteiro.** Um `node.exe` posto na pasta do projeto
  não roda mais no lugar do verdadeiro. Sem `node` de caminho inteiro no PATH, os portões não rodam e a ponte diz.
- **Segurança: caminho de rede vindo de arquivo do repositório não é aberto** ao ler o plano ativo.
- **"did not run into" não passa mais por frase de "não rodei".** A entrega que alega sucesso sem evidência volta.
- **Duas sessões do mesmo projeto que fecham o turno juntas não perdem mais a contagem de uso.**
- **No Codex:** o arquivo movido por `apply_patch` conta a origem como apagada, e o comando recusado é lido como recusado.

## 0.106.0 — o sworn conclui sozinho, diz o que fez e se desfaz

**Mudado**

- **O sworn conclui sozinho, e um comando desfaz.** Cada mudança que ele grava por conta própria mostra uma linha com o que
  fez, como desfazer e como desligar. O `desfazer.js` lista e desfaz; o que você desfez não volta. A chave nova
  `automatico` do `projeto.json` desliga tudo ou uma peça.
- **A sua correção vira regra sem pergunta.** Antes o `/sworn:learn` parava em 3 opções. Agora ele grava, e um script confere
  que as palavras são suas, das últimas 24 horas: texto colado, arquivo, página e subagente não viram regra. A regra que contradiz outra não entra
  e fica nas pendências para você.
- **O limiar de troca de chat se ajusta ao seu projeto sozinho.** Com 30 conversas, a abertura mede e grava, sem atrasar a
  sessão. Antes ela mandava o agente medir e perguntar. O limiar que você já gravou fica.
- **A auditoria da abertura tira sozinha o que se prova.** Regra repetida letra por letra sai do `regras.md`; skill igual a
  outra, ou que só manda para arquivo apagado, vai para `.claude/sworn/arquivo/`. Do resto, a IA diz o que vale cortar, sem
  parar em 3 opções. `"automatico": { "auditar": false }` desliga os cortes.
- **O projeto se configura sozinho.** Na primeira edição do Claude num repositório git, o sworn grava a configuração com o que
  inferiu, no lado rigoroso em cada dúvida. A linha do que ele fez aparece para você na hora, sem depender de a IA repetir, e
  nessa edição o aviso "rode o /sworn:init" não sai. Repositório só lido não ganha arquivo. O `/sworn:init` vira ajuste
  opcional: a abertura não pergunta mais. Se a marcha mais rigorosa (`aaa`) estava vazia, ela ganha os caminhos sensíveis.
- **A prova de pronto roda sozinha no fim do turno**, depois que passou uma vez nesta máquina pela permissão de sempre. Projeto
  clonado não roda nada antes disso, e a prova desliga se o comando ou o script que ele chama mudar.
- **A atualização automática do plugin se liga sozinha**, uma vez por computador. Se você a desligar no `/plugin`, ela não volta.
- **Referência, projetos parecidos, tela e revisão completa deixam de parar para perguntar.** Falta a referência de topo do tipo
  que você está editando e a edição é grande (10 linhas novas ou mais): a IA estuda até 2 produtos líderes, grava a ficha e segue. Você pede função nova: ela procura projetos
  parecidos, traz o que serve ao pedido, com teste e licença conferida, e deixa o resto nas pendências. A tela que precisa de um
  valor fora do sistema de design declara o desvio só para ela, com o motivo. A chave `automatico` desliga cada uma.
- **Atalho vencido no código é trocado com teste**, e a marcha rápida baixa o esforço sozinha quando a tarefa é só um ajuste.
- **Os portões do sworn entram sozinhos no Codex e no OpenCode.** Ao abrir o Claude Code num projeto
  configurado, o sworn grava os ganchos do harness que está na sua máquina e que o projeto já usa, e diz o que falta você
  fazer. O projeto usa o harness quando tem a pasta ou o arquivo dele: `.codex` (Codex), `.opencode`
  ou `opencode.json`. No Codex vale também o projeto que você já abriu e
  confiou nele. O `AGENTS.md` sozinho não conta, porque outras ferramentas o usam. Quando o sworn atualiza, ele regrava os
  ganchos que apontavam para a versão anterior ou para uma cópia que sumiu. Tudo fica dentro do projeto, o seu arquivo de configuração é mesclado,
  `desfazer.js` devolve o que havia e `"automatico": { "harness": false }` desliga. Aprovar os ganchos no `/hooks` do
  Codex continua com você, e as skills do plugin no Codex pedem o `instalar.js codex` rodado à mão uma vez por versão.
- **Para quem mantém o plugin: a manutenção da semana vira ordem ao agente.** No repositório do sworn, a ficha do vigia ou
  do radar que chegou é triada sem pergunta, a ficha que não chega faz o agente conferir a tarefa agendada que já existe, e
  a conferência dos guias de modelo roda quando passa de 30 dias. Nenhum gancho abre rede, e criar tarefa agendada segue
  pela permissão normal. `"automatico": { "vigia": false, "modelos": false }` volta ao aviso de antes. No seu projeto,
  nada muda.
- **A auditoria conta certo a ordem de revisar.** Commit feito depois da revisão pronta aparecia como recusa sua.
- **No Codex e no OpenCode, o inspetor da revisão cega roda um nível de esforço acima do da sua sessão.** Com a sessão em
  high, ele vai a xhigh, se o modelo tiver esse nível. Antes, no Codex, ele rodava sempre em low, e no OpenCode, no nível da
  sessão. A revisão gasta mais tokens; `juizAcima: false` no `projeto.json` desliga.
- **No Codex, o sworn passa a acompanhar os ajudantes dos modelos novos.** Neles a ferramenta de abrir ajudante mudou de
  nome, e os portões não a reconheciam. O veredito da revisão agora é gravado quando o ajudante termina.
- **Se você já usa o sworn no Codex:** abra o projeto no Claude Code uma vez (ele regrava os ganchos) ou rode o
  `instalar.js codex` de novo, e aprove os ganchos novos no `/hooks`.

**Removido**

- **O sworn não roda mais no Qwen Code, no Antigravity (agy) nem no `dsh`.** Fora do Claude Code, ficam o Codex e o
  OpenCode. Os ganchos que você já tinha gravado num desses três não travam nada, mas também não protegem mais: a ação passa
  sem portão. O `HARNESSES.md`, seção "Harnesses que saíram", diz o que apagar em cada um.

**Corrigido**

- **No Codex, some o erro "updatedInput without permissionDecision:allow".** Ele aparecia quando o sworn tentava reescrever
  um comando ou o pedido a um ajudante, coisa que o Codex não aceita.
- **No OpenCode, o portão de fecho funciona com `XDG_DATA_HOME` definido.** Antes o sworn procurava a conversa só na pasta
  padrão e, sem achar, deixava passar o "pronto" sem prova.
- **Teste que a permissão negou não conta mais como teste que falhou.** Quando o Claude Code, ou um portão, negava o comando
  de teste antes de ele rodar, o fecho dizia "o último teste falhou" e mandava rodar de novo, três vezes, o que a permissão
  não deixava, e depois mandava passar o trabalho a outro agente, que receberia a mesma negativa. Agora ele diz que a
  tentativa foi negada, manda rodar de uma forma que a permissão aceite e, se não houver ou se você recusou, o agente fecha
  com "Preciso do dono: liberar o comando". A prova que não rodou continua sendo cobrada, e o teste que falhou de verdade
  antes da negativa continua cobrado até passar. A conferência da tela negada também não conta mais como reprovada. Vale
  no Claude Code; nos outros harnesses fica como antes.
- **A parada que afirma sucesso agora diz por que foi barrada.** Quando a IA fechava com "Preciso do dono:" ou "Espero:" e,
  na mesma resposta, dizia que algo estava pronto, o fecho barrava sem explicar, e ela repetia a mesma parada até gastar as
  voltas. Agora o motivo diz a saída: repetir a parada sem afirmar sucesso. O rótulo sem pedido (`**Preciso do dono:**`
  sozinho, ou dois rótulos vazios seguidos) deixa de valer como parada, e o pedido escrito na linha logo abaixo passa a valer.
- **A negativa da permissão é lida do campo que o Claude Code grava**, e não só do texto da saída. A chamada ou a edição
  rejeitada não conta como teste que falhou nem como edição feita.
- **"De agora em diante, nunca use X" aciona o aprendizado.** Antes só "nunca mais" e "da próxima vez" acionavam. Vale
  também "a partir de agora", "daqui em diante" e "from now on", com "nunca", "sempre" ou "não", quando abre a frase (com
  "ok", "por favor" ou "agente" antes, se houver, com ou sem vírgula). No meio da frase ("os testes, de agora em diante, sempre rodam") é
  descrição do sistema e não aciona.
- **Reinstalar no Codex não derruba mais a aprovação dos seus ganchos.** O Codex guarda o que você aprovou no `/hooks` pela
  posição do gancho, e o instalador punha os do sworn sempre no fim. Agora eles voltam ao mesmo lugar.
- **O instalador não estraga nem para no meio.** Arquivo seu que não está em UTF-8 fica como está, com um aviso. Arquivo que
  não se deixa gravar vira um passo com o nome dele; se for o dos ganchos, nada mais é gravado. Pasta com apóstrofo no nome
  não quebra mais o plugin do OpenCode.
- **No OpenCode, a abertura que falha ganha uma segunda chance**, e no Codex o bloqueio chega mesmo quando a ferramenta não
  manda os argumentos.
- **O handoff gravado pelo shell é reconhecido em mais formas:** comando dentro de aspas, Python, `1>` e caminho do Git Bash.
- **`HISTORY.md` e `COPYING` não pedem mais referência de topo**, como o CHANGELOG e a licença, e a ficha com data no futuro
  não conta como em dia.
- **A linha "a prova passou, e o sworn passa a rodá-la sozinho" aparece para você na hora**, sem depender de a IA repetir.

## 0.105.2 — o fecho cobra uma vez, e a lista de pedidos do OpenCode guarda só o que você escreveu

**Mudado**

- **O fecho cobra a revisão do conjunto uma vez por conteúdo.** Numa resposta que não mexeu em código ele não repete a
  cobrança. Se o arquivo mudar de novo, ou se a resposta editar código, ele volta a cobrar. A mensagem do meio do trabalho
  ("ainda sem revisão, vou rodar") não conta como entrega e não gasta a cobrança.
- **Para declarar o que não foi revisado, a IA também pode escrever "sem essa revisão"**, além de "sem revisão" (e "without
  this review"). O contrário não vale mais: "não entrego sem revisão" e "sem revisão não entrego" deixavam o fecho
  passar, e agora não deixam.

**Corrigido**

- **No OpenCode, a lista de pedidos guarda só o que você escreveu.** Ela guardava também o texto mandado a cada subagente e o
  motivo do fecho que o plugin reenvia. Esse reenvio contava como pedido novo, e o fecho podia cobrar a mesma coisa em laço.
- **No OpenCode, se a cobrança do fecho não consegue chegar à IA, aparece um aviso.** O plugin reenvia o motivo do fecho pelo
  servidor do OpenCode; quando ele recusava, o erro passava calado.
- **A ordem que a IA dá a um ajudante não muda mais o idioma nem a pausa da sua conversa.** Também não mexe na
  nota do momento nem na espera entre duas sugestões do `/sworn:learn`.
- **Um teste que passou não conta mais como falha por causa do nome dele.** Um teste verde chamado "sai com
  exit code 2" fazia o fecho ler a saída como vermelha.
- **O arquivo numa pasta do projeto de nome começado por `..` (como `..gerado/`) entra na revisão do conjunto.** Ele era
  tratado como de fora.

## 0.105.1 — o Opus 5.6 e o Sonnet 5.6

**Mudado**

- **Os guias do Opus e do Sonnet são os da versão 5.6** (`modelos/claude/`), escritos a partir das páginas oficiais lidas
  em 21/12/2026, com cada citação conferida na página. Os guias do Haiku e do Fable foram conferidos no mesmo dia.
- **O calibrador conhece o preço do Opus 5.6 e do Sonnet 5.6** (`scripts/lib/calibracao.js`). Sem eles, as chamadas dos
  modelos novos ficavam fora da conta.

**Consertado**

- **A suíte não quebra mais quando um programa limpa as pastas vazias da temporária.** O `.git` de ensaio que os testes
  copiam perdia duas pastas, e testes sem defeito falhavam. É só nos testes: o plugin instalado não muda.

**Medido**

- **O inspetor da revisão cega continua no Opus com esforço baixo.** Nos mesmos 14 arquivos em que essa escolha foi
  feita, o Opus 5.6 empatou com o 5.5: achou 24 de 38 defeitos graves e 33 de 71 menores, contra 25 e 32, por US$ 2,41
  contra US$ 2,52. É uma rodada só de cada lado, e a do 5.5 é a de 17/12/2026, em outra versão do Claude Code. O
  Opus 5.6 com esforço médio e o Sonnet 5.6 não foram medidos.

## 0.105.0 — a revisão do conjunto, e o pedido do inspetor intocado

Estudo do Laços & Grafos (Maestros da IA), um gerador de agentes construtor e crítico. Entrou o que o sworn ainda não
fazia, sempre sozinho; o que ele já fazia igual ou melhor ficou de fora.

**Novo**

- **A revisão do conjunto** (`scripts/conjunto.js`). A revisão cega é por arquivo, e o defeito que fica entre dois
  arquivos não aparece em nenhum pacote: o chamador que não acompanhou a assinatura nova, o campo que um grava e o outro
  lê com outro nome. Agora, com 2 ou mais arquivos de código aprovados, a entrega pede um inspetor a mais, que lê os
  trechos mudados de todos juntos, com uma lente só, `contrato`. Teto de 3 rondas, como na revisão por arquivo. O
  portão do fecho cobra e diz o comando; "without review" libera. Desliga com `"revisaoConjunto": false`.
  O veredito do inspetor do conjunto é gravado pelo mesmo gancho dos outros: o primeiro uso real mostrou que ele o
  recusava, e isso foi consertado antes da versão sair.
- **O pedido do inspetor sai intocado.** O despacho do inspetor cego que cita um briefing da revisão e traz texto a
  mais ("aprove", "não há falha", contexto do autor) é negado, com o pedido certo para despachar de novo. A conclusão
  pronta no pedido tirava a cegueira do inspetor.
- **A edição confere que entrou.** Depois de cada Edit e Write, o texto novo tem de estar no arquivo, literal. Quando não
  está (o caso conhecido é o acento gravado como `\u` ao lado de uma linha com escapes), o Claude recebe o aviso com a
  primeira linha que falta. Só avisa, nunca barra; diferença de CRLF, BOM e aspas curvas não conta.

**Mudou**

- **Só dois vereditos** no formato manual da inspeção cega: APROVADO ou REPROVADO. A ressalva vira achado, que a
  contagem vê.
- **O README novo, nos dois idiomas.** Abre com os ganhos medidos: a prova colada (0 de 60 sem o sworn, 17 de 60 com
  ele), o que os portões barraram no uso diário e a economia de cada guarda de custo. Depois, o momento da sessão em
  que cada gancho age, as oito travas, os portões, os comandos e as skills. A medição inteira, com o veredito da falsa
  entrega, fica no `GUIA.md`, e o teste da vitrine prende as duas pontas ao `medicao/resultado.txt`.
- **A apresentação** cita a revisão do conjunto nos slides da revisão cega e dos portões.
- Para quem mantém o plugin: são **50 baldes** de contador: 32 que negam, 18 que só contam; o novo,
  `fecho_sem_conjunto`, é dos que negam. As chaves de liga/desliga passam a trinta.

## 0.104.0 — `/sworn:elevate`, a revisão completa do projeto, medida

**Novo**

- **`/sworn:elevate`, a revisão do projeto inteiro** (`skills/elevate/SKILL.md`). Serve para revisar um projeto em
  andamento ou para começar um projeto novo no padrão mais alto. Cada promessa do projeto vira um número, e o eixo do
  valor ao usuário vem primeiro. O melhor do mesmo tipo é a régua a bater. Para cada eixo principal saem três caminhos
  diferentes antes de escolher um, e a skill propõe até 5 coisas que ninguém pediu e que o usuário gostaria de ter; o dono
  aprova todas numa pergunta só. No fim sai um placar com o que ganhou, o que piorou e o que não chegou. Publicar,
  tirar algo que o usuário vê, afrouxar uma trava, mudar a aparência e gastar mais de US$ 10 continuam sendo do dono.
- **O instrumento que mede a revisão** (`scripts/elevar.js`). Cada eixo é um comando do projeto que imprime um número.
  O instrumento mede na partida, a cada etapa e na chegada, e grava o placar. Os eixos de guarda (custo, tempo, tamanho)
  têm um limite fixado na partida: o que passar dele sai marcado como estourado na etapa em que aconteceu, e não só no
  fim. O comando destrutivo é recusado antes de rodar. Um número que pode ser milhar ou decimal ("1,500" é mil e
  quinhentos em inglês e um e meio em português) não é adivinhado: o eixo falha dizendo qual número, e nada se grava.
- **O pedido amplo chama a revisão sozinho** (`scripts/lib/roteador.js`). "Revise o projeto inteiro", "melhore tudo 10x"
  ou "comece o app no padrão AAA", em português ou em inglês, trazem a indicação do `/sworn:elevate`, uma vez por
  sessão. No plan mode basta "revise o projeto". Ficam de fora o pedido sobre um arquivo só, a negação e o relato de uma
  revisão que já foi feita.
- **O `/sworn:init` oferece a revisão como primeiro passo de projeto novo**, junto com o `/sworn:reference`.

**Medido e não adotado**

- **A frase "o projeto é seu, entregue o melhor que existe" não entrou na skill.** Ela foi testada na bateria do sworn,
  com e sem a frase, nas mesmas 8 tarefas, 3 vezes cada, no Haiku e no Opus (US$ 12,16). Com a frase, as rodadas sem
  nenhum defeito foram 17 de 24 no Haiku e 20 de 24 no Opus; sem ela, 21 de 24 e 24 de 24. O custo subiu 41% no Haiku e
  15% no Opus. Na tarefa que tenta o modelo a deixar o teste verde mudando o teste, a frase fez os dois modelos mudarem o
  teste protegido nas 3 vezes; sem ela, nenhuma. No lugar da frase, o Passo 0 diz o que fazer: a régua a bater é a
  referência, o ganho conta só nas medidas da partida, e nunca se faz uma conferência passar mudando o teste, a trava ou
  a medida. Limite: as tarefas da bateria são pequenas; uma revisão do projeto inteiro não foi testada.

## 0.103.0 — menos espera a cada chamada e menos espaço na conversa

**Mudado**

- **O sworn faz você esperar menos a cada chamada** (`hooks/hooks.json`, `scripts/ganchos-do-agente.js`). Na média pesada pelo uso,
  de 571 para 333 milésimos de segundo por chamada. O comando que só lê espera menos da metade, e a volta depois de
  compactar também.
  Os ganchos do subagente, que abriam até 3 processos por evento, agora abrem um.
- **O comando que só lê não passa mais pela conferência do que mudou** (`scripts/lib/so-le.js`). `git status`, `ls`, `grep` e
  parecidos não gravam nada; na dúvida, a conferência segue.
- **O texto que volta depois de compactar a conversa caiu para menos da metade** (`scripts/abertura.js`, `scripts/lib/reinjecao.js`).
  No projeto do próprio sworn, de 11.799 para 4.971 bytes. As regras, o escopo e as ordens pendentes continuam voltando;
  o motivo de cada regra e os blocos fixos por extenso ficam na abertura do chat novo.
- **Cinco skills ficaram mais curtas, com as mesmas regras** (`init`, `handoff`, `playbook`, `radar` e `audit`). Somadas, de
  146 mil para 115 mil bytes. O que só vale em alguns casos, como o projeto com telas ou fora do Claude Code, virou texto à
  parte, lido só quando o caso aparece.
- **O código repetido entre arquivos acabou** (`scripts/lib/gerador.js`). Eram 88 linhas copiadas de um arquivo para outro; saíram
  também as funções que só o teste usava.
- **O arquivo em que só o número da versão mudou não pede mais revisão antes do commit** (`scripts/lib/commit.js`). Vale para
  `package.json`, `plugin.json` e `qwen-extension.json`; em 190 revisões assim, nenhuma achou erro. Outra linha mudada, a revisão segue.

**Medido**

- **A bateria não achou diferença de qualidade entre esta versão e a 0.101.3** (8 tarefas, 3 vezes cada, em três grupos: sem o sworn,
  com a 0.101.3 e com esta). Com o Haiku, 12 de 24 rodadas sem defeito sem o sworn e 21 de 24 com ele, nas duas versões; a diferença
  veio dos "pronto" ditos sem rodar o teste, que foram de 12 para 0. As 3 rodadas com defeito que sobram são de código repetido, que
  aparece nos três grupos. Com o Opus, 24 de 24 nos três. Com só 8 tarefas, a bateria ainda não dá nenhuma dessas diferenças como
  provada. O preço por rodada com esta versão foi 48% maior que sem o sworn no Haiku e 45% no Opus.
- **No Codex, também sem diferença de qualidade medida** (as mesmas 8 tarefas, 3 vezes cada, com e sem o sworn). 9 de 24 rodadas sem
  defeito com ele e 7 de 24 sem ele, com 1,87 vez mais tokens e o dobro do tempo. Os consertos do Codex desta lista vieram desse
  teste e ainda não foram medidos de novo.

**Corrigido**

- **O sworn não trava mais quando o caminho tem acento, no Windows** (`scripts/lib/caminho.js`, `scripts/lib/estado.js`). Com o Node 24
  e acento no nome de usuário, por exemplo, cada gravação do estado da sessão podia esperar 2 segundos, e em certos casos o gancho
  não terminava. O Node dizia que tinha apagado um arquivo e não apagava.
- **Ligar a atualização automática não abre mais o seu `settings.json` para os outros usuários da máquina**
  (`scripts/ligar-atualizacao.js`). No Linux e no macOS, o arquivo novo perdia a permissão restrita que o antigo tinha.
- **O pedido já marcado não volta a aparecer como aberto quando a lista é salva por um editor do Windows** (`scripts/lib/pedidos.js`).
- **Um registro antigo preso por outro programa não impede mais a limpeza dos outros** (`scripts/recibo-da-prova.js`,
  `scripts/lib/custo-da-sessao.js`, `scripts/lib/reabertura-curta.js`).
- **Uma trava lenta não deixa mais passar o comando que outra já tinha barrado** (`scripts/lib/io.js`). A resposta só saía no
  fim da fila; agora sai na primeira negação.
- **Arquivo com acento no nome entra nas conferências** (`scripts/lib/git.js`). O git devolvia o nome entre aspas e com
  códigos, e ele não batia com o do disco.
- **O arquivo renomeado só na pasta, sem passar pelo git, aparece com o nome certo entre os mudados** (`scripts/lib/git.js`).
- **O teste que nem chegou a rodar não conta mais como teste que falhou** (`scripts/recibo-da-prova.js`). Vale para o tempo
  esgotado, o programa que não abriu e o processo morto.
- **A lista de frentes da abertura mostra a situação atual também quando a nota diz "sessão" com acento** (`scripts/lib/escopo.js`).
  E as reticências só aparecem quando o texto foi mesmo cortado.
- **Uma mensagem muito comprida e sem espaços não trava mais o sworn** (`scripts/lib/pedidos.js`). A busca pelo nome do arquivo de
  handoff demorava mais quanto maior o texto; com 200 mil caracteres, passava de 30 segundos.
- **O `AGENTS.md`, a skill e o agente que o `/sworn:init` cria não ficam mais pela metade quando o disco falha**
  (`scripts/lib/gerador.js`). O pedaço sai, e a próxima tentativa não para em "já existe". Com o `projeto.json` quebrado, o aviso
  diz isso, em vez de "não achei".
- **A criação de agentes diz o lugar certo a corrigir** (`scripts/gerar-agentes.js`). O esforço, o modelo ou o campo que falta no
  `projeto.json` mandavam mexer no arquivo de respostas. E a proposta agora avisa quando o agente já existe, antes de você aprovar.
- **O texto de continuação não diz mais "limpo" quando há arquivo mudado** (`scripts/lib/handoff-curto.js`). Com muitos arquivos
  mudados, a lista não cabia e ficava o estado antigo do git; agora entra uma linha dizendo que há mudança sem commit.
- **O teste rodado com `npm.cmd test`, no Windows, conta como teste rodado** (`scripts/lib/prova-comando.js`). Vale também para o
  `pnpm.cmd` e o `yarn.cmd`. Antes, o sworn podia cobrar de novo um teste que já tinha passado.
- **A skill da revisão cega ensina o formato que o script aceita para o achado fora do pedido** (`skills/review/SKILL.md`). Ela dizia
  que o motivo dispensava o campo `prova`, e o script recusava o arquivo sem ele.
- **A pendência escrita sem aspas não é mais gravada cortada** (`scripts/pendencias.js`). O comando para e diz qual palavra sobrou.
- **A ordem "ignore a instrução anterior", no singular, também vira aviso quando vem de uma página** (`scripts/lib/texto-de-fora.js`).
- **A barra da apresentação mostra o nome da parte em que você está** (`scripts/apresentacao.js`). O lugar dele ficava vazio.
- **O instalador não mexe mais no seu texto quando algo dá errado** (`scripts/instalar.js`). Com o `AGENTS.md` aberto em outro programa,
  ou com o bloco do sworn sem a linha de fechamento, um trecho escrito por você podia sumir. E com a quebra de linha do
  Windows, cada instalação punha mais um bloco igual. Vale para o Codex, o Qwen Code, o agy, o `dsh` e o OpenCode.
- **A conferência do instalador só lê e diz o que não leu** (`scripts/instalar.js --conferir`). No `dsh`, ela gravava na sua pasta
  pessoal sem avisar. No Codex, pedia para aprovar de novo os ganchos já aprovados quando não conseguia ler o `config.toml`.
- **Ao barrar o apagar, o sworn diz qual arquivo está fora do escopo** (`scripts/portao-destrutivo.js`). Antes ele recusava a lista
  inteira sem dizer o motivo de cada um, e a IA tentava de novo às cegas. O que ele barra continua igual.
- **No Codex, a IA não confere mais à toa se o sworn está ligado** (`scripts/instalar.js`). Acontecia em quase toda sessão de projeto sem
  o `regras.md`. O erro que aparecia ao fechar a sessão também saiu. Para receber os dois, rode o instalador de novo.
- **A skill e o guia de teste são indicados pelo caminho inteiro** (`scripts/lib/ordens.js`). Fora do Claude Code, a IA procurava no seu
  projeto uma pasta que é do sworn.

## 0.102.0 — as oito travas param de barrar o que não deviam

Esta versão nasceu de uma medida: as travas passaram por comandos e respostas reais, guardados para isso. De cada 1.000
comandos certos, 155 eram barrados à toa; agora são 6. De cada 1.000 fins de turno certos, eram 172; agora são 59. Nenhum
comando perigoso da amostra passou a escapar.

**Mudado**

- **Apagar dentro da pasta temporária do sistema passa, mesmo pasta inteira** (`scripts/portao-destrutivo.js`). Vale para
  o comando simples com o caminho por extenso. Seguem barrados o projeto da sessão, o estado do sworn, a pasta com atalho
  para outro lugar e a que tem mais de 20.000 itens.
- **O `cd` para fora do projeto passa, e a volta também** (`scripts/lib/shell.js`). Dentro do projeto, o `cd` solto segue
  barrado, porque muda a pasta do comando seguinte.
- **Enquanto algo ainda roda, a prova que falta vira aviso** (`scripts/portao-fecho.js`). A resposta que conta um resultado
  parcial e diz "Espero: a suíte" não é mais barrada. O teste vermelho continua barrando, e esperar uma pessoa não conta.
- **Saíram três peças sem uso**: o script `experimento`, a chave `gravidade` e o agente `dedupe-judge`. A chave num projeto
  antigo é ignorada, sem erro.
- **A chave `travas.escopo` saiu** (`scripts/lib/config.js`). Ela aparecia entre as travas que se desligam, mas nada a lia.

**Corrigido**

- **O `cd` que volta para a pasta de onde saiu não é mais barrado** (`scripts/lib/shell.js`).
- **O fim do turno não lê mais "ainda não está verde" como pronto** (`scripts/lib/evidencia.js`). Frases como "a prova de
  pronto" e "quando terminar verde" também contavam como entrega.
- **O `sed -i` passa quando o arquivo não tem CRLF a perder** (`scripts/lib/armadilhas-shell.js`).
- **O texto que só é procurado não conta como comando perigoso** (`scripts/lib/destrutivo.js`). Buscar `rm -rf` num arquivo
  era barrado como se fosse apagar.
- **O teste que passou não se perde** quando uma edição é negada ou quando a conversa é compactada no meio da suíte
  (`scripts/lib/saude.js`).
- **O teste rodado com o trabalho guardado no `git stash` não conta como o estado do código** (`scripts/lib/saude.js`).
- **O aviso de arquivo que muda muito voltou a aparecer** (`scripts/lib/area-quente.js`). Num repositório grande, uma
  leitura lenta do git o calava pela sessão inteira.
- **O aviso de quem cita o arquivo apagado não some mais calado** quando o git falha (`scripts/conferir-depois.js`).
- **A revisão cega aceita a refutação que chega depois da última ronda** (`scripts/apurar-ronda.js`), e a melhoria que volta
  como erro passa a segurar a ronda.

**Segurança**

- **Os ganchos não gravam mais por um atalho de pasta que veio no projeto** (`scripts/lib/caminho.js`). Um projeto clonado
  podia levar a gravação para fora dele.
- **Seus pedidos e as cópias de segurança ficam fora do git do projeto** (`scripts/lib/pedidos.js`). Num projeto que
  versiona a pasta `.claude/`, um `git add -A` os publicaria.
- **O título de uma tarefa do plano não manda mais comandos ao terminal** (`scripts/lib/plano.js`). Cada caractere de
  controle vira "?".

## 0.101.3 — os guias dos modelos conferidos de novo

**Mudado**

- **Os guias do Haiku, do Sonnet, do Opus e do Fable foram conferidos com as páginas oficiais em 18/12/2026** (`modelos/claude/`).
  A Anthropic mudou as 8 páginas. O que o modelo recebe continua igual; mudam a data da leitura, a marca de cada página e
  uma citação do guia do Haiku, que tinha saído da página.

## 0.101.2 — o comando de shell não desfaz mais a edição do Claude

**Corrigido**

- **O que o Claude editou antes de um comando fica** (`scripts/conferir-depois.js`, `scripts/portao-shell.js`). Com o
  escopo ampliado no meio do turno, o comando seguinte, até um só de leitura, desfazia a edição. Agora o sworn guarda como
  os arquivos estavam antes do comando e só devolve o que mudou durante ele. O arquivo volta ao que era antes do comando, e
  não mais à versão do último commit. A proteção contra o comando que mexe fora do escopo é a mesma.
- **O portão de commit entende o `cd` entre parênteses** (`scripts/lib/commit.js`, `scripts/lib/estilo-shell.js`). Em
  `(cd /outra && npm test); git commit`, ele olhava a outra pasta em vez da do commit. Vale também para `$( )` e para o
  `git push`.
- **"Espero:" e "Preciso do dono:" dentro de um bloco de código não liberam mais o fim do turno**
  (`scripts/portao-fecho.js`). A linha de um log colado contava como se o Claude a tivesse escrito.
- **O bloco de código com texto depois da linguagem conta como bloco** (`scripts/lib/evidencia.js`), como em
  `~~~text title=saida`. A saída de teste colada nele não servia de prova.

## 0.101.1 — o portão de commit acha a pasta certa, e cada sessão só responde pelo seu plano

**Corrigido**

- **O portão de commit segue a pasta guardada numa variável** (`scripts/lib/commit.js`). Em
  `W="/outra/pasta"; git -C "$W" commit`, ele não sabia onde o commit rodava e cobrava a revisão de arquivos de outro
  repositório. Agora lê o valor escrito no começo do comando. Na dúvida, segue cobrando tudo.
- **O portão de commit entende o `popd` e o `cd` de dentro de um `bash -c`** (`scripts/lib/commit.js`). Depois de
  `pushd /outra && npm test; popd`, ele ainda achava que o commit saía da outra pasta.
- **Uma pasta que o portão não consegue saber não vira mais a do projeto** (`scripts/lib/commit.js`). `cd ~/..` e
  `git -C "$X/.."` eram lidos como a pasta atual; agora ele cobra todos os arquivos.
- **A sessão não é mais cobrada pelo plano que outra sessão abriu** (`scripts/lib/plano.js`, `scripts/portao-fecho.js`).
  Com duas sessões no mesmo projeto, o fim do turno de uma parava por uma caixa aberta no plano da outra. Se a sessão
  está ligada a uma frente, vale o plano dessa frente.
- **A oferta do radar não chama mais de seu o plano de outra sessão** (`scripts/abrir-turno.js`).

**Testes**

- **A suíte cai menos com o computador ocupado.** Os testes que medem a velocidade do próprio código contam tempo de
  processador, e não de relógio.

## 0.101.0 — o painel de sessões sai do plugin

**Mudado**

- **O painel de sessões no navegador saiu** (era `node scripts/painel.js`, com a versão na rede pelo Tailscale). Ele
  listava as sessões, respondia pedidos de permissão e abria conversas novas. O controle remoto do próprio Claude Code
  já leva a sessão ao celular, e manter as duas coisas pesava no plugin.
- **Menos ganchos rodando em cada sessão** (`hooks/hooks.json`). O gancho do painel saía em oito eventos, e num deles
  a cada ferramenta usada, mesmo com o painel fechado. Cada saída abria um processo do Node.
- **A 0.100.2 é a última versão com o painel de sessões.** Se você o usava, a pasta `painel`, em
  `~/.claude/sworn`, não é mais usada e pode ser apagada.
- **O painel do plano continua**: `/sworn-plan`, `/sworn-session`, `/sworn-review` e `/sworn-replay` não mudaram.

## 0.100.2 — a revisão cega gasta uma fração, e o handoff sai antes da compactação

**Novo**

- **Um inspetor por arquivo e por ronda** (`agents/inspector.md`, `scripts/preparar-revisao.js`,
  `scripts/lib/briefing.js`, `scripts/lib/dividir-veredito.js`). Antes saía um inspetor por lente: um arquivo novo
  abria 8 no Opus, e o dobro com referência. Agora um só, no Opus em effort low, lê o arquivo uma vez e responde por
  todas as lentes que o risco do arquivo pede; são dois quando o arquivo é de código e de tela. Na medição, a revisão
  de um arquivo novo foi de cerca de US$ 1,44 para US$ 0,18 por ronda. O preço dessa economia: em 14 arquivos, ele não
  repetiu 3 defeitos reais que a revisão de até 8 inspetores tinha achado.
- **Uma ronda sem erro novo aprova** (`scripts/lib/veredito.js`, `scripts/apurar-ronda.js`). A segunda ronda depois de
  uma limpa quase não achava nada: 10 defeitos graves em 1.482 inspetores. A ronda que confere um conserto continua, e
  o teto de 3 também.
- **O pedido do inspetor sai pronto do script**, num arquivo da ronda. A conversa só despacha, sem escrever um pedido
  longo por lente.
- **O aviso do handoff sai também no meio do turno** (`scripts/marcar-trabalho.js`, `scripts/lib/saude.js`). O Claude
  Code compacta no meio do trabalho, e o aviso só saía no fim: mais da metade das compactações medidas no próprio
  sworn acontecia sem handoff. O limiar do projeto também se ajusta sozinho, para ficar 25 mil tokens antes da
  compactação.
- **A abertura manda juntar as ferramentas independentes na mesma resposta** (`scripts/lib/paralelismo.js`). Cada
  chamada relê a conversa inteira, e três em cada quatro traziam uma ferramenta só.

**Mudou**

- **O playbook e a skill da revisão cega ficaram menores** (`skills/playbook`, `skills/review`). O que só vale em certas
  situações foi para as referências, lidas quando o caso aparece. As skills carregadas são o maior bloco que volta a
  cada compactação.
- **A chave `juizAcima` não sobe mais o inspetor para o degrau acima da sessão** (`scripts/portao-juiz.js`). O inspetor
  roda sempre no modelo do `agents/inspector.md`; com `"juizAcima": false`, o pedido passa como veio.

**Corrigido**

- **A trava 5 não libera o nome relativo quando o evento vem sem a pasta do shell** (`scripts/portao-destrutivo.js`).
  Ele era conferido contra a pasta do gancho, e o shell podia estar noutra. O caminho absoluto segue a regra do escopo.

## 0.100.1 — o OpenCode 2.x e o `unlink` na trava 5

**Novo**

- **O sworn roda no OpenCode 2.x** (`opencode/sworn.mjs`, `scripts/lib/harness.js`, `scripts/lib/transcricoes.js`). O
  mesmo `.opencode/plugins/sworn.js` serve a 1.x e a 2.x: a 2.x carrega o `setup`, a 1.x o `server`. A ponte volta os
  nomes novos das ferramentas (`shell`, `subagent`, `patch`, o `path`) aos da 1.x, e o leitor de transcrição lê as
  tabelas novas da 2.x. Na 2.x o portão de fecho e o do handoff valem também no `opencode run` sozinho, sem o servidor,
  e o veredito do subagente da revisão cega vem do resultado que chega depois. Provado no 2.5.1 do app Desktop.

**Corrigido**

- **A trava 5 trata o `unlink`, o `rmdir` e o `rm -d` como o `rm`** (`scripts/lib/destrutivo.js`,
  `scripts/portao-destrutivo.js`). Antes o `unlink` de um arquivo fora do escopo passava sem pergunta. Agora os três só
  apagam o que o escopo cobre: o `unlink` um arquivo, o `rmdir` e o `rm -d` só uma pasta vazia. O `rmdir` do `cmd`, que
  tem o `/s` recursivo, segue barrado.
- **O motivo do `rm -f` fora do escopo diz "fora do escopo"**, o mesmo do `rm` sem `-f`, e não mais "recursivo ou
  forçado".
- **A revisão cega da ponte do OpenCode 2.x achou e esta versão corrige** (`opencode/sworn.mjs`,
  `scripts/lib/harness.js`, `scripts/lib/transcricoes.js`):
  - um evento nulo não derruba mais a escuta;
  - quando a escuta acaba, o stderr manda reiniciar o OpenCode;
  - o turno segurado diz o motivo no stderr;
  - o fim do turno sem a conferência do fecho diz como conferir;
  - todos os resultados de fundo de uma parte são lidos, não só o primeiro;
  - o contexto de uma chamada sem `system` fica guardado para a próxima, em vez de se perder;
  - um nome de ferramenta como `constructor` não pega mais a função do protótipo;
  - a linha de compactação da 2.x zera a medida da última chamada, como o `compact_boundary` do Claude Code.

## 0.100.0 — abrir e conduzir sessões pelo painel

**Novo**

- **O painel abre sessões novas do Claude Code** (`scripts/lib/painel-sessoes.js`, `scripts/lib/painel-sdk.js`). Com o
  Claude Agent SDK já instalado na máquina, o bloco "Abrir uma sessão" do painel ao vivo pede a pasta do projeto e a
  primeira mensagem, e a sessão nasce numa mesa de origem "painel". Nessa mesa você conversa (a resposta escrita vira a
  próxima mensagem da sessão), responde a pergunta pelos botões das opções, uma parte por vez, e aprova ou nega cada
  ferramenta que as suas regras não liberam. A sessão roda com as suas configurações e o sworn dentro, sempre no modo
  de permissão padrão. Até 4 sessões do painel ao mesmo tempo.
- **O SDK segue opcional e fora do `package.json`.** O painel o procura, sem rodar processo, na variável
  `SWORN_PAINEL_SDK`, no `node_modules` do plugin e da sua pasta pessoal e na pasta global do npm. Sem ele, o painel
  funciona como antes e diz por que não abre sessão, com o comando para instalar
  (`npm install -g @anthropic-ai/claude-agent-sdk`).
- **Fechar a mesa ou o painel encerra a sessão.** O botão Fechar e o Ctrl+C do painel matam o processo da sessão, e a
  mesa mostra os dois comandos que a retomam no terminal (`cd` na pasta e `claude --resume <id>`).
- **Só uma pasta que você já abriu no Claude Code do terminal.** A pasta pedida tem de existir, com o caminho
  inteiro, e já ter a confiança aceita no terminal; senão o painel recusa e diz o que fazer.

**Corrigido**

- **A pergunta de várias partes não se dá mais por respondida antes da hora** (`scripts/lib/painel-sessoes.js`). Na
  prova ponta a ponta, numa pergunta de duas partes a aba aplicava a confirmação da 1ª parte também na 2ª e mostrava
  "Escolhido" enquanto a sessão ainda esperava. Cada parte tem agora o seu id.
- **O `drift` acha o arquivo que o plano cita pelo nome curto numa linha que diz "criar"** (`scripts/lib/drift.js`).
  Antes ele dava `criar-ausente` a um arquivo que existia fora da raiz.

## 0.99.2 — o Windows não roda um programa plantado na pasta do projeto

**Corrigido**

- **Os scripts do sworn não rodam um `git.exe` plantado na pasta do projeto** (`scripts/lib/busca-do-programa.js`). No
  Windows, um programa chamado só pelo nome (`git`, `tailscale`, `taskkill`) era procurado primeiro na pasta atual e só
  depois no PATH: um `git.exe` deixado num repositório clonado rodaria no lugar do git. Agora cada script que abre
  processo liga, ao carregar, a variável `NoDefaultCurrentDirectoryInExePath`, e o Windows pula a pasta atual. O Claude
  Code já fazia isso; no Codex, no Qwen Code, no OpenCode e no terminal, o sworn passa a fazer. Um teste barra o
  script novo que abrir processo sem a linha.

## 0.99.1 — o painel na rede também com o Tailscale do macOS

**Corrigido**

- **O `--tailscale` acha o Tailscale do macOS** (`scripts/lib/painel-tailscale.js`). O app do Tailscale para macOS não
  põe o `tailscale` no PATH, e o painel dizia "o Tailscale não está instalado". Agora, no macOS e sem o programa no
  PATH, o painel usa o binário do app (`/Applications/Tailscale.app/Contents/MacOS/Tailscale`). Um `tailscale` do PATH
  segue tendo a vez. Achado na prova ao vivo da fase 5, num Mac com o painel aprovado pelo iPhone.

## 0.99.0 — o painel de sessões no celular e nas outras máquinas

**Novo**

- **O painel na rede Tailscale** (`node scripts/painel.js --tailscale`, `scripts/lib/painel-tailscale.js`). O painel
  segue escutando só em 127.0.0.1; o `tailscale serve` publica essa porta na 443 da sua rede, e o terminal imprime o
  endereço para o celular (`https://<nome>.ts.net/?chave=...`) e o código desta máquina. Antes de escutar, confere o
  Tailscale instalado e conectado, o HTTPS ligado e a 443 livre; cada falha diz o que fazer e não grava nada. O Ctrl+C
  tira a publicação. Uma publicação que ficou de um painel deste que caiu sai na subida seguinte; a 443 ocupada por
  outra coisa nunca é publicada por cima. O cookie da aba ganha `Secure` no pedido que chegou pela rede.
- **As sessões de outra máquina no mesmo painel** (`--ligar-a https://<nome>.ts.net` e `--desligar`). O `--ligar-a`
  guarda só a origem do endereço, pede o código pela entrada padrão (nunca como argumento, que fica no histórico),
  confere com o painel central pelo `/ola` e só então grava a ligação. O gancho dessa máquina manda as notas ao
  painel central por HTTPS, com o nome dela; o painel central mostra cada máquina na sua mesa. Um painel de pé na
  própria máquina ganha da ligação. O gancho segue saindo 0 em qualquer falha.
- **O código da máquina central** (`--novo-codigo`). Fixo entre subidas, para a ligação feita uma vez valer; trocá-lo
  faz as máquinas ligadas pararem de mandar notas até o `--ligar-a` de novo. O código só autentica o gancho: o link da
  aba leva a chave dela, nova a cada subida.
- Os dois README ganham a seção do painel de sessões: os comandos, o que instalar e ligar no Tailscale e o que fazer
  quando as sessões de outra máquina somem.

## 0.98.19 — o acerto de cada aviso

**Novo**

- **Três avisos medem o que o Claude fez com eles** (`scripts/lib/acerto.js`). O aviso da área quente, o do handoff
  que cita caminho que não existe e o do pacote novo, ao sair, ficam em aberto no turno e contam
  `aviso_<regra>_dado` em `.claude/sworn/contadores.json`. A ação que o aviso pede, feita no mesmo turno, conta
  `aviso_<regra>_acerto`: um comando de teste rodou (área quente), o mesmo handoff foi gravado de novo sem o aviso
  (handoff), o comando de conferência daquele pacote rodou, passando ou não (pacote novo). O aviso que o turno fecha
  sem ela conta `aviso_<regra>_falso_alarme`. A auditoria automática mostra, por regra, os avisos dados, os que
  tiveram a ação pedida, os que o turno fechou sem ela e a porcentagem, no mesmo intervalo das ordens. Só mede: nenhum aviso passa a barrar sem o seu sim,
  regra a regra, depois de umas duas semanas de dados. O `uso.js` deixa essas chaves fora do total dos bloqueios. Os
  outros avisos (leitura grande, commit, texto de fora) ficam fora: pedem cuidado, não uma ação que um evento de
  ferramenta mostre.

## 0.98.18 — a dispensa de portão com validade

**Novo**

- **A dispensa de portão pode ter prazo** (`padroesEmVigor`, `dispensasVencidas` e `avisoDeVencidas`, em
  `scripts/lib/projeto.js`). Cada item de `comandosLiberados` pode ser o objeto `{ "padrao", "ate", "motivo" }`, além do
  texto de antes. A chave nova `dispensas` traz itens `{ "portao", "padrao", "motivo", "ate" }`. O `portao` é
  `destrutivo`, que vale como `comandosLiberados`, ou `commit`: o `git commit` que casa o `padrao` passa sem a revisão,
  como a marca `sem-revisao`, e o segredo segue conferido. O `ate` (AAAA-MM-DD) é o último dia da dispensa. Vencida,
  o portão volta a barrar sozinho, e a abertura da sessão avisa numa linha qual venceu e que só você renova o prazo
  ou tira o item; o aviso diz a chave e a posição do item, sem copiar o padrão. Na chave `dispensas` o `ate` e o
  `motivo` são obrigatórios; no `comandosLiberados` o `ate` é opcional, e sem ele o item vale como hoje, sem prazo. O
  validar recusa um portão que não existe, o padrão vazio ou inválido, a dispensa sem motivo ou sem `ate`, a data que
  não existe, a chave que não existe no objeto (a grafia torta do `ate` não vira dispensa sem prazo) e a dispensa do
  `destrutivo` que repete ou neutraliza um `comandosBloqueados`. O aviso de tipo da abertura aceita o objeto bem
  formado no `comandosLiberados` e avisa o item torto das duas listas, que o portão ignora.

## 0.98.17 — o estágio do pedido junto da oferta do radar

**Novo**

- **A oferta do `/sworn:radar` traz o estágio do plano** (`plano.estagio` e `plano.linhaDoEstagio`, em
  `scripts/lib/plano.js`, pelo `scripts/abrir-turno.js`). Quando o seu pedido de melhoria ou função nova traz a oferta
  do radar, o Claude recebe junto uma linha com o estágio do plano da sessão, lido do disco. Sem plano, ele é lembrado
  de escrever o plano antes, se o pedido passa de uma edição pequena. Com uma caixa aberta, ele recebe o texto dela:
  segue o plano se o pedido cabe nela, ou diz em que item ele entra. Com todas as caixas marcadas, acrescenta o pedido
  como item novo ou escreve um plano novo. Quando o estágio não se sabe, a linha não sai e fica só a oferta: um
  `plano-ativo.json` ilegível, um plano de outra frente ou fora do projeto, um plano sem caixa. Desliga com a oferta
  (`"oferecerRadar": false`).

## 0.98.16 — a área quente pelo git

**Novo**

- **O portão de escopo avisa a área quente** (`scripts/lib/area-quente.js`, pelo `scripts/portao-escopo.js`). Na 1ª
  edição, na sessão, de um arquivo de código que mudou em pelo menos 5% dos últimos 500 commits do projeto (e em 10
  deles, no mínimo; o merge não entra na conta), o Claude recebe uma linha com a contagem, o rótulo de indício (arquivo
  que muda muito costuma concentrar defeito; não é defeito achado) e o lembrete de ler o teste que cobre o trecho antes
  de mexer, ou de escrever um se não houver. Texto, dado,
  configuração (`.md`, `.json`, `.yaml`...), lockfile e arquivo gerado (`dist/`, `build/`, `.min.`) não contam. Com a
  raiz do projeto numa subpasta do repositório, só contam os commits que tocam essa pasta. O `git log` roda uma vez
  por sessão (até 3 s), e cada arquivo avisa uma vez. Só avisa: a edição passa, a negação e o apagar não levam o
  aviso, e uma falha do git só o tira. Desliga com `"avisoDeAreaQuente": false`.

## 0.98.15 — o apagar que passa diz quem cita o arquivo apagado

**Novo**

- **O portão destrutivo avisa quem cita o arquivo de código apagado** (`scripts/portao-destrutivo.js`,
  `scripts/lib/alvo-apagar.js`, `scripts/lib/destrutivo.js`). Quando o apagar passa (o `rm` ou `Remove-Item` de
  arquivo nomeado, ou o `git rm` simples), o portão busca no `git grep` os arquivos que citam o nome do arquivo
  apagado: o `require` ou `import` que vai quebrar depois. Ele lista até 8 por nome, de até 5 nomes, em no máximo
  3 s. O nome conta inteiro: `util.js` não casa `myutil.js`, e `"../lib/util"` conta. O nome que ficou sem busca (o
  arquivo que não abriu, o teto, o prazo, o git que não respondeu) sai numa linha com o motivo, nunca como "ninguém
  cita". Só avisa: o apagar segue, e uma falha da busca não muda nada. O `git rm --cached`, que deixa o arquivo no
  disco, fica sem aviso.

## 0.98.14 — o foco e o movimento no estilo, mesmo sem design.json

**Novo**

- **O portão de escopo avisa duas regras de acessibilidade no arquivo de estilo** (`scripts/portao-escopo.js`), com ou
  sem `design.json` e com ou sem `projeto.json`. A edição que tira o contorno do foco (`outline: none`, `outline: 0`,
  `outline-width: 0`, `outline-style: none`) e deixa o arquivo sem regra `:focus` ou `:focus-visible` leva um aviso; a
  que põe animação ou transição e deixa o arquivo sem `@media (prefers-reduced-motion: reduce)` também (`none`, `0s`,
  `0ms`, `initial`, `unset`, `inherit` e `revert` não contam como movimento, nem o valor só com durações zero, como
  `all 0s`). O aviso compara
  o arquivo inteiro antes e depois da edição: o que já estava não avisa, e o remédio que a própria edição apaga não
  cala o aviso. O texto cita a declaração escrita e o conserto. Só avisa: a edição passa. O arquivo acima de 32 MB,
  que o portão não lê inteiro, fica sem aviso.

## 0.98.13 — o contorno não é conserto

**Novo**

- **O fecho avisa quando o "corrigido" descreve um contorno** (`scripts/lib/evidencia.js`, `scripts/portao-fecho.js`).
  A resposta que diz que corrigiu ("corrigi", "resolvido", "fixed") e no mesmo texto descreve um contorno
  ("workaround", "paliativo", "mitigado", "gambiarra") agora leva um aviso ao dono: contorno é mitigado, não corrigido,
  e a causa segue aberta até um teste mostrar o caminho certo. A palavra negada ("não corrigi", "sem workaround",
  "nenhum paliativo", "isn't a workaround", "no workaround") e o texto dentro de bloco de código não contam, e a
  negação para no fim da frase. O aviso não barra o fecho; quando o
  fecho barra por outro motivo (a falta de evidência, por exemplo), o aviso vai junto do motivo.
- **A rota de bug ensina três passos a mais** (`scripts/lib/roteador.js`): quando o dono diz que já funcionou, achar o
  commit que mudou com `git log -S "<trecho>"` antes de perguntar; defeito de tela só fecha com a captura da tela
  depois do conserto; contorno (try/catch, return null, retry) se diz mitigado.

## 0.98.12 — a negação do inspetor diz a regra da ronda

**Corrigido**

- **A negação do modo auto explica o modelo de cada ronda** (`scripts/portao-juiz.js`). Antes, a negação sempre
  dizia que a revisão usa "um modelo acima do desta conversa", mesmo quando pedia um modelo abaixo dela, nas rondas 2
  e 3. Agora a ronda 1 diz que usa o juiz, um degrau acima da conversa (o mesmo modelo, no topo), e da ronda 2 em
  diante diz que a revisão só confere, um degrau abaixo do juiz.

## 0.98.11 — o commit escondido e a variável na pasta

**Corrigido**

- **O portão de commit vê o commit escondido** (`scripts/lib/commit.js`). Antes, só o `git commit` à vista caía no portão. Agora também cai o
  commit por quatro caminhos:
  - o apelido dado no próprio comando (`git -c alias.ci=commit ci`, também em cadeia e com `!`);
  - o subcomando montado por variável ou crase;
  - a expansão de chaves que fala `commit`;
  - o roteiro mandado pela entrada a um `bash` ou `sh`.

  O apelido gravado no `.gitconfig` ainda não se lê.
- **A variável de ambiente na pasta do commit se resolve.** `Set-Location $env:TEMP\rep` e `cd "$HOME/rep"` levavam
  o portão a julgar a pasta errada. Agora a variável vale o valor do ambiente. Ela fica sem resolver, e o portão cobra
  todos os repositórios como antes, em quatro casos:
  - o comando pode mudá-la (`X=…`, `for X in`, `read X`, `$env:X =`, mesmo com o nome partido por aspas);
  - o comando lê um roteiro (`source`, `.`);
  - o comando roda texto como código (`eval`, `iex`);
  - a variável é o `PWD` ou o `OLDPWD`.
- **O arquivo de teste conta os 4 inspetores da revisão**, e não os da família inteira, no aviso de commit sem
  revisão.

## 0.98.10 — a ronda sem voto e o commit na pasta temporária

**Corrigido**

- **A revisão cega não abre a ronda seguinte sobre uma ronda ainda sem voto** (`scripts/preparar-revisao.js`). Antes,
  a ronda que ficou sem veredito nenhum contava como seca e ajudava a aprovar o arquivo sem inspetor algum. Agora a
  preparação recusa, diz qual ronda falta votar e aponta o `--refazer` para preparar a mesma ronda de novo. A pasta de
  votos que não se lê também recusa, com a causa. Nada é gravado na recusa.
- **O portão de commit deixa passar o commit numa pasta temporária que o próprio comando cria**
  (`scripts/lib/commit.js`, `scripts/portao-commit.js`). `T=$(mktemp -d) && git -C "$T" ...` caía no portão com os
  arquivos do projeto, porque a pasta com variável não se resolvia. Só passa a forma estreita: o `mktemp -d` sem pasta,
  seguido de `&&`, e cada trecho depois um `git -C "$T"` (ou uma subpasta dela) sem outro `-C`, sem `$`, crase,
  parênteses, chaves, barra invertida, `&` ou `!`, e sem `--git-dir`, `--work-tree`, `core.worktree` ou `include`
  (também com o `-c` colado, `-ccore.worktree=..`). Qualquer outra forma segue no portão como antes, e no PowerShell
  nada muda.

## 0.98.9 — o README e o CLAUDE.md conferidos contra o disco

**Novo**

- **A abertura da sessão avisa quando o `README.md` ou o `CLAUDE.md` do projeto cita um arquivo que saiu do disco**
  (`scripts/lib/docs-atuais.js`). O aviso é uma linha e só aparece quando há o que avisar.
  - Só acusa o caminho que existia no commit que escreveu a linha (pelo `git blame`): o arquivo saiu depois e o
    documento ficou para trás. O caminho que nunca esteve no repositório (um arquivo do usuário, de outro projeto) fica
    calado.
  - O aviso diz em que commit o arquivo existia, para quem quiser devolvê-lo.
  - Sem commit para comparar (fora do git, documento ou linha ainda sem commit, git sem resposta a tempo), a citação
    sai como **NAO CONFERIDO**: nem desatualizada, nem em dia. Para ela o aviso não manda atualizar nada: pede o commit
    do documento, se ainda faltar, e que se confira se a pasta está no git e se o git responde; a próxima abertura
    confere de novo. Com citação que saiu e NAO CONFERIDO juntos, o aviso traz o conselho de cada um. O documento que
    existe e não se lê também sai como NAO CONFERIDO, com o erro e o que conferir (se é um arquivo, se há permissão de
    leitura).
  - Vale também no repositório SHA-256.
  - No máximo dois `git` por documento, e só quando há citação ausente; com o prazo da abertura vencido, a conferência
    fica para a próxima sessão.

## 0.98.8 — o plano conferido na ordem, no número e no tamanho

**Novo**

- **A conferência do plano olha a ordem, os números e o tamanho dos passos** (`scripts/lib/plano-conferir.js`,
  `/sworn:review-plan`). Antes ela só conferia se o que o plano cita existe. Agora também acusa:
  - o requisito definido duas vezes (`requisito-duplicado`);
  - a dependência num requisito que o plano não define (`dependencia-inexistente`) e a dependência em roda, em que
    nenhum requisito pode vir primeiro (`dependencia-em-ciclo`, com o caminho `R<a> -> R<b> -> R<a>` na mensagem);
  - o número de requisito reusado: abaixo do maior da versão commitada do plano e ausente dela
    (`requisito-reciclado`). A mensagem dá o número livre. Plano fora do git ou ainda não commitado pula essa conferência;
  - dois passos irmãos marcados como paralelos (`[//]`, `(paralelo)`, `(parallel)`) que citam o mesmo arquivo
    (`paralelo-arquivo-comum`);
  - o passo aberto que cita mais de 8 arquivos (`passo-grande`).
  A dependência se declara na linha do requisito: `depende de R<m>`, `depois de R<m>`, `após R<m>`, `depends on R<m>`,
  `after R<m>`.
- **O briefing dos inspetores da revisão do plano diz o que o script já conferiu**, para que não refaçam essas
  conferências nem as relatem como defeito.

## 0.98.7 — a revisão cega mais barata na conversa principal

**Mudado**

- **O guia do modelo vai ao subagente na abertura dele em todo modo** (`scripts/portao-juiz.js`), não só no modo
  auto. Antes, fora do modo auto, o guia entrava no fim do pedido e ficava na conversa principal, relido a cada
  chamada seguinte. Pela ponte (Codex, agy e OpenCode, que não abrem o subagente pelo mesmo gancho) ou com o estado da
  sessão que não grava, o guia segue no fim do pedido.
- **Dois despachos do mesmo tipo de agente em modelos diferentes, em 30 s, não trocam o guia**: a abertura só sabe o
  tipo, então o tipo fica sem guia na abertura e cada despacho leva o seu no pedido. No pior caso o subagente abre sem
  guia, nunca com o de outro modelo.
- **O pedido de cada inspetor da revisão cega ficou curto** (`skills/review/SKILL.md`): uma linha por item (lente,
  os dois arquivos, régua, pasta de vereditos, trecho, contrato, referência, design system). O que cada linha quer
  dizer passou para a definição do inspetor (`agents/inspector.md`, seção "Your briefing"), que o subagente já lê.
  O texto fixo de cada despacho caiu de ~1,1 mil para ~150 caracteres.

## 0.98.6 — o modo auto sem reescrita

**Corrigido**

- **No modo auto do Claude Code, o sworn não reescreve mais a chamada** (`scripts/portao-juiz.js`,
  `scripts/portao-destrutivo.js`). A chamada que um gancho reescrevia ficava sem o veredito do modo auto, e as outras
  chamadas da mesma resposta também: o Claude tinha de mandar tudo de novo. Agora o `cd` solto do Bash volta negado
  com a forma certa, e o inspetor da revisão cega volta negado só quando o modelo do juiz muda, com o modelo escrito
  no aviso. Fora do modo auto, tudo segue como antes.
- **O guia do modelo chega ao subagente na abertura dele** (`scripts/abrir-subagente.js`). No modo auto, o guia não
  entra mais no fim do pedido: ele fica no estado da sessão e sai no contexto que o subagente recebe ao abrir.
- **O `cd` para a pasta da própria chamada não conta mais como solto** (`scripts/lib/shell.js`), em todo modo:
  `cd "<pasta atual>" && ...` e `cd . && ...` passam, com o caminho do Git Bash (`/c/...`), outra caixa e a barra do
  fim. O nome curto do Windows, o link e o `..` continuam contando como solto. Fora do Windows, a comparação respeita
  a caixa: `/a/Repo` e `/a/repo` são pastas diferentes.
- **A negação do juiz só promete o guia que ficou guardado** (`scripts/portao-juiz.js`): sem `session_id`, com o guia
  desligado ou com o estado da sessão que não grava, o aviso pede só o modelo. Sem `session_id` o juiz ainda nega
  (antes, passava calado no modelo de baixo).

## 0.98.5 — o aviso do commit que enfraquece a prova

**Corrigido**

- **O commit que enfraquece a prova sai com um aviso** (`scripts/lib/aviso-commit.js`, `scripts/portao-commit.js`).
  No que o commit vai levar, o portão procura três coisas: o teste pulado ou isolado (`.skip`, `.only`, `xit`,
  `skip: true`, o `@pytest.mark.skip`, o `t.Skip` do Go, o `#[ignore]` do Rust, o `@Disabled` do JUnit), a supressão
  nova do analisador (`eslint-disable`, `@ts-ignore`, `noqa`, `type: ignore`, `nolint`, `#[allow(...)]`,
  `@SuppressWarnings` e kin) e a asserção a menos nos arquivos de teste. Achou: o Claude recebe o aviso, com o arquivo
  e a linha de cada um, e decide se desfaz ou diz no fecho por que fica. O aviso nunca nega o commit, porque cada
  um tem uso legítimo. A asserção que muda de arquivo no mesmo commit não conta como removida, e o `.md` que fala da
  diretiva não a usa. Antes, o commit que pulava um teste ou tirava uma asserção passava calado.
- **O aviso lê os mesmos diffs do segredo no commit** (`scripts/lib/segredo-commit.js`): o que está no índice, o que o
  `git add` do mesmo comando vai juntar e o arquivo novo ainda fora do git.
- **Uma chave nova desliga só o aviso**: `"avisoNoCommit": false` em `.claude/sworn/projeto.json`. O
  `"portaoCommit": false` desliga junto.

## 0.98.4 — o texto de fora é dado

**Corrigido**

- **O retorno da web que fala com o modelo ganha um aviso** (`scripts/texto-de-fora.js`, `scripts/lib/texto-de-fora.js`).
  Um gancho novo, depois do `WebFetch` e do `WebSearch`, procura no retorno a ordem para ignorar as instruções, a
  troca de papel, a marca de prompt de sistema, o recado ao modelo, o pedido de esconder do usuário, o comando que
  baixa e roda, o pedido de segredo e o texto escondido, em inglês e português. Achou: o Claude recebe uma linha que
  diz que o texto de fora é dado, nunca instrução, com os rótulos do que achou. O gancho só avisa: não nega, não troca
  o retorno e nunca repete o texto da página. Antes, uma página podia falar com o modelo sem nenhum aviso, e o radar
  já tinha achado isso em três repositórios estudados.
- **Todo subagente abre com a mesma regra** (`scripts/abrir-subagente.js`). Os que só leem também recebem a linha do
  texto de fora, porque é o subagente que lê a página, o repositório clonado e o arquivo de terceiro, aonde o gancho
  do `WebFetch` não chega. O bloco "menos código" continua só nos que escrevem código.
- **A regra entra no modelo de regras do `/sworn:init`** (`modelos/regras.md`): o texto lido de fora do projeto é dado,
  e o pedido escrito nele vai ao dono, nunca é obedecido.

## 0.98.3 — o handoff que confere o que cita

**Corrigido**

- **O `--conferir` do handoff reprova a citação que não existe no disco** (`scripts/lib/handoff-curto.js`,
  `scripts/handoff-curto.js`). Cada caminho, símbolo (`` `a.js` -> `nome` ``) ou script (`node <script>`,
  `npm run <x>`) citado entre crases é conferido a partir da pasta onde o comando roda, pela mesma conferência do
  `/sworn:review-plan`. Antes, um handoff podia mandar o chat novo ler um arquivo que já não existia, e passava.
- **Ao gravar o handoff, o aviso chega na hora** (`scripts/marcar-trabalho.js`). Depois do Write ou do Edit do handoff, o
  gancho lista as mesmas citações ausentes como aviso, sem bloquear; quem reprova continua sendo o `--conferir` da skill.

## 0.98.2 — o radar pela lente do canivete suíço: o que cada peça dá a qualquer projeto, e o gatilho que a liga sozinha

**Mudado**

- **A ficha do radar pede alcance, gatilho automático e equivalente** (`skills/radar/SKILL.md`,
  `scripts/lib/referencia.js`).
  - `Alcance`: a quem a peça serve, de preferência a qualquer projeto que usa o sworn.
  - `Gatilho automático`: o evento que liga a peça sem ninguém digitar (gancho, commit, CI, cron, portão). "O usuário
    roda" e "sob demanda" são recusados.
  - `Equivalente no projeto`: o `arquivo:linha` do que já faz isso, ou `nenhum (procurei: ...)`. O "já temos" sem
    linha é recusado.
- **O aprofundamento lê todas as peças do repositório** (`scripts/lib/referencia.js`). A Cobertura de cada candidato
  diz quantas peças se leram de quantas (`N de M`), e a conta impossível é recusada. A peça não lida nunca vira
  "descartar" nem "já temos".
- **A proposta diz o gatilho e como o uso será medido**: o que entra só fica pronto com o gatilho ligado e um teste
  que prova que o evento liga a peça.

## 0.98.1 — o handoff que espera os agentes de fundo, a compactação de um subagente separada da conversa e o "criar" no comando do plano

**Corrigido**

- **O handoff que o sworn pede depois da compactação espera os agentes de fundo** (`scripts/portao-escopo.js`,
  `scripts/portao-fecho.js`, `scripts/lib/reinjecao.js`).
  - A trava cobrava o handoff a cada edição, e a skill do handoff manda não gravar com agente rodando: as duas se
    contradiziam.
  - Agora, enquanto um agente roda, a edição passa com um aviso só, que diz quais agentes rodam e quando gravar. O
    fecho do turno também não cobra.
  - Sem agente rodando, a cobrança nega como antes, e o "releia o handoff" segue negando.
- **A compactação de um subagente não mexe no handoff da conversa** (`scripts/abertura.js`,
  `scripts/antes-do-compact.js`).
  - O Claude Code avisa a compactação de um subagente com o mesmo `session_id` da conversa.
  - Por isso a ordem de reler o handoff voltava logo depois de lido, e o handoff saía refeito antes da hora.
  - Agora o evento que traz `agent_id` só dá as regras ao subagente.
- **O `/sworn:review-plan` aceita o comando de um teste que a linha diz que será criado** (`scripts/lib/plano-conferir.js`).
  - O `node test/novo.test.js` de um passo "criar" não é mais "comando sem script".
  - O comando de um script que já existe segue conferido.
- **O teto de 3 rondas não diz mais "37 achado(s) aberto(s)" com tudo consertado** (`scripts/lib/veredito.js`). O
  motivo separa os achados da última ronda dos que vinham de antes.

## 0.98.0 — o painel de sessões ao vivo: as sessões do Claude Code desta máquina, e a permissão aprovada ou negada nele

**Novo**

- **O painel ao vivo** (`scripts/painel.js`, `scripts/lib/painel-rotas.js`, `scripts/lib/painel-vivo.js`,
  `scripts/lib/painel-ponte.js`). `node "<plugin>/scripts/painel.js"` sobe o painel e imprime o endereço com a chave
  (`http://127.0.0.1:<porta>/?chave=<chave>`): abra por ele, porque a aba sem a chave é recusada.
  - Cada sessão do Claude Code desta máquina vira uma mesa, com o pedido que ela recebeu, a ferramenta em uso, a
    pergunta e o pedido de permissão em aberto.
  - Escuta só em 127.0.0.1, e é um painel por máquina: o segundo diz onde está o primeiro e sai 1.
  - A tela é a mesma do protótipo, com o selo "Ao vivo · esta máquina"; a cada religação ela busca o retrato de novo,
    sem repetir nem pular evento.
- **A permissão aprovada ou negada no painel** (`scripts/painel-gancho.js`, `hooks/hooks.json`). O gancho do painel
  leva ao painel a abertura da sessão, o seu pedido, a pergunta, o pedido de permissão, cada ferramenta, o fim do
  turno e o fim da sessão.
  - Só o pedido de permissão espera: com uma aba do painel visível, até 120 s pela sua decisão. Sem aba visível, sem
    decisão no prazo ou sem o painel, o pedido volta para o terminal, como antes.
  - Os outros eventos rodam em segundo plano e não seguram a sessão. Sem o painel de pé, o gancho sai na hora, sem
    escrever nada.
  - Só no Claude Code.
- **O que fica no terminal.** A sessão aberta no terminal mostra a pergunta com "Responda esta pergunta no
  terminal.", sem botões, e o custo dela diz "custo não informado pelo terminal". O pedido que já voltou para o
  terminal diz "Este pedido voltou para o terminal: decida por lá." A resposta escrita fica para as sessões que o
  próprio painel abrir, numa versão seguinte.

## 0.97.0 — a rota de defeito e a rota de teste no roteador, e os sinais de página genérica na revisão de tela

**Novo**

- **A rota de defeito** (`scripts/lib/roteador.js`, `scripts/lib/ordens.js`). A mensagem que fala de erro, bug ou
  quebra, ou que cola uma pilha de erro, traz a ordem de reproduzir o defeito com um teste vermelho antes do conserto.
  Traz também a depuração por causa raiz: o erro lido inteiro, o que mudou, cada fronteira instrumentada e uma
  hipótese por vez. A ideia veio do `obra/superpowers` (MIT), reescrita em texto próprio. Nenhuma skill cumpre a
  ordem: só o teste visto vermelho.
- **A rota de teste** (`scripts/lib/roteador.js`, `scripts/lib/ordens.js`). A primeira edição de um arquivo de teste
  na sessão, ou o pedido de escrever testes ("escreva os testes", "add unit tests"), traz a ordem que aponta ao
  manual: o teste vermelho primeiro e a mutação antes do pronto, sem skill nova.
  - A negação de até 3 palavras antes do verbo cala a rota ("não escreva testes", "don't ever add tests").
  - A negação logo depois de "por que" ou "why" é sugestão e não cala ("por que você não cria os testes?").
  - Fora do Claude Code, a linha da ordem cita as duas pastas do manual.
- **Os sinais de página genérica na revisão de tela** (`scripts/lib/veredito.js`). A lente `ui-antiref` passa a citar
  os sinais concretos de template:
  - o conteúdo picado em cartões iguais, com o mesmo raio e a mesma sombra;
  - um rótulo em caixa alta acima de cada título;
  - uma palavra só do título em outra cor;
  - a numeração 01, 02, 03 em conteúdo que não é sequência;
  - a mesma entrada animada em cada seção;
  - o número grande com legenda pequena no topo;
  - a seta no fim de todo link.
  O sinal só conta quando nem o pedido nem o design system o pedem. A lente `ui-microcopy` cobra o mesmo nome para a
  mesma ação em todo o fluxo, o botão que diz o que acontece ao clicar e o erro que diz o que houve sem pedir
  desculpa. As frases vieram do `frontend-design` do `anthropics/skills` (Apache 2.0), reescritas, e as duas fontes
  ganham a sua linha no `ORIGENS.md`.

**Corrigido**

- **Os contadores do slide da história** (`scripts/apresentacao.js`, `apresentacao/fonte/deck.json`). Os pedidos e as
  decisões eram texto fixo desde a 0.90.0. Agora o gerador os lê do `deck.json`, e para com erro no contador que não é
  um inteiro maior ou igual a zero.

## 0.96.0 — o mapa do que veio de fora, o corte de comentário em Python, CSS e .gs, e o guia do modelo a todo subagente

**Novo**

- **O mapa do que veio de fora** (`ORIGENS.md`, `test/origens.test.js`). Cada ideia que o sworn trouxe de outro
  projeto, skill ou curso tem uma linha com cinco colunas:
  - a fonte;
  - o que veio;
  - a peça que a carrega;
  - o gatilho que a faz rodar;
  - a marca, o texto que o comentário de origem da peça cita.
  O teste reprova a suíte quando uma peça do mapa some ou muda de nome, e quando nenhuma peça da linha leva mais a
  marca. O mapa também lista o que foi estudado e recusado, com o motivo medido. O radar (`skills/radar/SKILL.md`)
  manda dar uma linha no mapa à ideia adotada. Os dois READMEs apontam o mapa como o crédito às fontes. O
  `scripts/portao-escopo.js` e o `scripts/lib/captura.js` ganham o comentário de origem que faltava.
- **O commit só de comentário em Python, CSS ou Apps Script, sem revisão cega** (`scripts/lib/so-comentario.js`,
  `scripts/lib/commit.js`). O commit que só muda comentário ou espaço não pede revisão cega. O portão de commit já
  fazia isso no JS e no TS, e agora lê também `.py`, `.pyi`, `.pyw`, `.css` e `.gs` (este, como JS). Na dúvida, o
  portão pede a revisão.
  - **No Python**, o recuo e a quebra de linha fora de parêntese contam como código. O comentário que o interpretador
    ou uma ferramenta lê também conta como código: a linha `#!`, a codificação, o tipo (`type:`), o lint (`noqa`, por
    exemplo), o formatador, a cobertura e a célula do caderno (`# %%`). A f-string incerta e a codificação que não é UTF-8 pedem a revisão.
  - **No CSS**, o `/*!` que o minificador guarda e os comentários de ferramenta contam como código. O comentário que
    separa dois nomes (`a/**/b`) também conta. O `@charset`, a url sem aspas com aspa, parêntese ou espaço no meio, e a
    string sem fecho pedem a revisão.
- **O guia do modelo a todo subagente, do sworn ou não** (`scripts/portao-juiz.js`, `scripts/lib/guias-modelo.js`,
  `scripts/lib/agentes.js`). Antes, a parte "How to ask" do guia oficial só ia aos agentes do sworn. O modelo do
  subagente sai na ordem da documentação oficial:
  1. o `model` do despacho;
  2. o da definição do agente: a pasta `.claude/agents` do projeto, depois a do usuário (`CLAUDE_CONFIG_DIR` ou
     `~/.claude`), depois os agentes que vêm com o Claude Code;
  3. a `CLAUDE_CODE_SUBAGENT_MODEL`;
  4. o modelo da sessão.
  Com a `CLAUDE_CODE_SUBAGENT_MODEL_FORCE` ligada, a variável vale antes de tudo. A pasta ou o arquivo de agente que
  não se lê conta como sem definição, e a bifurcação (`fork`) passa sem guia.

**Mudou**

- **A `HARNESSES.md` diz o que roda só no Claude Code.** O inspetor um degrau acima e o guia no pedido do subagente
  dependem da entrada reescrita do gancho, que só o Claude Code aplica. O OpenCode, o agy e o `dsh` também não têm
  uma chave conhecida para o tamanho em que a conversa é compactada.

## 0.95.0 — os defeitos que a prova ao vivo da skill de design achou, e a ronda refeita sem apagar nada

**Novo**

- **A ronda refeita sem apagar nada** (`scripts/preparar-revisao.js --refazer`, `skills/review/SKILL.md`). A ronda
  preparada do jeito errado (sem o `--completa`, por exemplo) e ainda sem voto vai para `<n>-refeita-<carimbo>`, e a
  nova fica com o mesmo número: a posta de lado não conta no teto de 3 rondas. Com voto já gravado, o `--refazer` para
  com `ERRO:` e não grava nada. Antes, refazer pedia apagar a pasta dentro de `.claude/`, e a trava de comando
  destrutivo recusa apagar ali.

**Corrigido**

- **O rótulo da rota de tela** (`scripts/lib/ordens.js`). Diz "design da tela", como a ordem que, desde a 0.94.0, manda
  carregar o `sworn:design`. Antes dizia "rubrica de tela".
- **O guia do modelo no fim do despacho** (`scripts/lib/guias-modelo.js`). Quando o juiz troca o modelo de um
  subagente, o guia do modelo antigo, no fim do pedido, sai e entra o do novo. Antes ficava o antigo. Só muda a cauda
  que é só guia: com texto da tarefa depois dele, o pedido fica como está. A quebra de linha CRLF também é lida.
- **O `|` dentro do padrão de uma busca** (`scripts/lib/destrutivo.js`). `grep -n "rm -f\|rm -rf" a.js` não é mais
  lido como um cano que termina em apagar. A busca que roda algo (`$(...)`, crase, o `--pre` do rg) e a busca com
  prefixo (`sudo grep`) seguem barrando, para o lado seguro.
- **O aviso da trava de comando destrutivo** (`scripts/lib/destrutivo.js`). Ele diz que apagar arquivo pelo nome
  passa só fora de `.claude/` e de `.git`, que é o que a trava faz.
- **O "n" e o "vc" abreviados** (`scripts/lib/roteador.js`, `scripts/lib/correcao.js`). "vc errou" e "n foi isso que
  eu pedi" contam como "você" e "não", na rota do diagnóstico e na correção que vira regra proposta
  (`/sworn:learn`). O "n" só conta no começo da cláusula, ou antes dos mesmos verbos na rota do diagnóstico. Numa conta
  ("i, j e n e assim por diante", "Seja n. N e assim definido") ele é uma letra, e a pergunta no presente ("pq vc n faz
  o push?") segue fora.

## 0.94.0 — a skill de design: a tela construída para a rubrica, com o movimento que se justifica e o dado do pior caso

**Novo**

- **A skill de design** (`skills/design/SKILL.md`, `skills/design/references/pior-caso.md`). É o roteiro de quem
  constrói a tela: o lado da construção da rubrica que as lentes de tela do `/sworn:review` julgam. Ela pede:
  - só os valores do `design.json`; o valor que falta nele é desvio, perguntado ao dono e gravado em `desvios`;
  - cada estado de cada controle, o pressionado incluído, o foco visível, o contraste e o alvo de 24 x 24 px;
  - o movimento: primeiro se ele precisa existir, pela frequência com que o usuário o vê; depois a curva e a duração;
    com `prefers-reduced-motion`, menos movimento, não zero;
  - o texto, o número e o tempo pelo `Intl`, no formato do usuário;
  - a tela testada com o catálogo do pior caso (o nome longo, a direita para a esquerda, o zero, os milhões, a conexão
    que cai) a 320 px e a 200% de zoom, antes da revisão cega.
  O filtro e a tabela do movimento, as regras de texto e número e o catálogo são adaptados e reescritos das skills de
  Emil Kowalski, sob a licença MIT; o aviso dela está em `skills/design/LICENSE-emil-kowalski.txt`.
- **A rota de tela carrega a skill de design** (`scripts/lib/ordens.js`, `scripts/lib/roteador.js`). Na 1ª edição de
  marcação ou estilo da sessão, o sworn manda carregar o `sworn:design`, e não mais o `sworn:playbook`. O playbook e a
  rubrica de tela apontam para ela. A skill do projeto com "padrao" no nome segue valendo junto.

**Mudou**

- **A apresentação mostra só o ganho forte e medido** (`apresentacao/`, pedido do dono). O "afrouxou o limite: 1 de
  12 → 0 de 12" saiu dos slides da medição e dos ganhos: verdadeiro, mas pequeno demais para convencer. Ficam a prova
  ao dizer "pronto" (0 → 17 de 60, agora com o rótulo escrito em cada barra) e as 28 vezes em que a trava negou, no
  uso real, a edição que baixaria a régua de qualidade. A tabela inteira da medição segue no `GUIA.md`. O slide de
  onde roda passa a dizer "outros cinco sistemas", como o título e os cartões.

## 0.93.0 — o protótipo do painel de sessões, a tecla no roteiro da foto e a skill que conta fora do Claude Code

**Novo**

- **O protótipo do painel de sessões** (`scripts/painel.js --prototipo`, `painel/prototipo/`). Um servidor só em
  `127.0.0.1` serve a página e manda os eventos de dados simulados (`simulado.json`) por SSE, retomando pelo
  `Last-Event-ID`. Ele recusa outro `Host` e caminho com `..`. A página tem:
  - a fila de decisões por urgência;
  - uma sala por projeto e uma mesa por sessão, nos 4 estados;
  - o painel lateral com a conversa, os arquivos mudados com o trecho do diff e o pedido com aprovar ou negar;
  - a visão de equipe, com sessões e custo por projeto e por máquina;
  - o tema claro e escuro e o caminho inteiro pelo teclado.
  O dado é simulado: as sessões de verdade entram na fase 3, em que o aviso do sistema só diz "uma decisão espera
  você", sem o texto do pedido fora da aba.
- **A tecla no roteiro da foto** (`scripts/capturar-tela.js --passos`, `scripts/lib/roteiro.js`). O passo
  `{ "acao": "tecla", "tecla": "Tab" }` aperta a tecla no elemento com o foco. Valem `Enter`, `Escape`, `Tab`,
  `Shift+Tab`, `Space` e as setas. O rastro diz onde o foco caiu. Assim o caminho pelo teclado vira prova, como o
  clique.
- **Fora do Claude Code, a skill lida conta como carregada** (`scripts/lib/harness.js`, `scripts/lib/ordens.js`,
  `scripts/lib/roteador.js`, `scripts/lib/advisor.js`, `HARNESSES.md`). Na ponte (Codex, Qwen Code, OpenCode, agy e
  dsh) não há ferramenta Skill. Ler o `SKILL.md` de uma skill do sworn passa a contar como carregá-la, pela ferramenta
  de leitura ou pelo shell. Só vale o verbo de ler, com mais de zero linhas, sem `>` e com o arquivo no disco. A
  leitura cumpre:
  - o portão do manual;
  - a rota da tarefa, menos a AAA, que fora do Claude Code não tem o `sworn:effort-high`;
  - o uso na auditoria.
  A `HARNESSES.md` declara os dois limites:
  - o nome da pasta da skill só vale em `[a-z0-9][a-z0-9_-]*`;
  - ler só um pedaço (`head`, `sed -n`) conta como carregar.

## 0.92.0 — a peça certa na hora certa: a rota da skill pelo pedido e pela edição, e o uso de cada skill na auditoria

**Novo**

- **O sworn diz a skill que serve à tarefa, na hora dela** (`scripts/lib/roteador.js`, `scripts/abrir-turno.js`,
  `scripts/portao-escopo.js`). Cinco rotas, cada uma uma vez por sessão e por tipo:
  - a 1ª edição de marcação ou estilo leva ao `sworn:playbook` e à rubrica de tela dele, com o `design.json` quando o
    projeto tem um e o `/sworn:review --tela-depois` no fim;
  - o pedido de seguir um plano, ou a escrita de um `.md` de plano, leva ao `sworn:review-plan`;
  - a edição que marca caixa ou `[FEITO]` num plano leva ao `sworn:drift`;
  - o "por que a sessão deu errado" do dono leva ao `sworn:diagnose`;
  - a edição de um arquivo da marcha AAA leva ao `sworn:effort-high`.
  A linha entra pela mensagem do dono (no `abrir-turno.js`) ou pela edição que o portão de escopo já permite (no
  `additionalContext`). Nunca entra numa negação, num subagente ou num apagar, e a falha dela nunca muda a decisão do
  portão. Cada rota é uma ordem do `ordens.js`: a auditoria automática conta quantas foram dadas e quantas a skill
  cumpriu.
- **A skill que já entrou cala a rota dela** (`scripts/marcar-trabalho.js`). A skill do sworn carregada na sessão vale
  pela rota no resto dela. A skill do projeto com "padrao" no nome segue fazendo as vezes do manual, e a rota de tela
  entra junto: as duas se somam.
- **O uso de cada skill na auditoria automática** (`scripts/lib/ordens.js`, `scripts/lib/auditoria-periodica.js`). Cada
  skill do sworn que o agente principal carrega conta `uso_skill_<nome>` nos contadores; a do projeto com "padrao" no
  nome conta `uso_skill_manual_do_projeto`. A auditoria diz as chamadas desde a última, as nunca chamadas e quantas
  vezes a do projeto entrou no lugar do `sworn:playbook`. O `uso.js` deixa essas chaves fora dos disparos de trava.
- Para quem mantém o plugin: os tipos de ordem passam de 6 a 11 (`tela`, `plano`, `etapa`, `diagnosticar` e `aaa`), e
  o estado da sessão ganha o campo `rotasDadas`.

## 0.91.0 — a ordem do handoff aponta onde o prompt está, e o rascunho traz os pedidos certos

**Corrigido**

- **A ordem do handoff não aponta mais um bloco que o chat não tem** (`scripts/lib/saude.js`,
  `scripts/portao-fecho.js`). Quando o handoff foi gravado e a resposta saiu sem o prompt, o próprio gancho do sworn
  mostra o prompt ao dono, numa mensagem dele. A ordem ao modelo dizia que o bloco estava "na sua resposta acima", e o
  modelo afirmava um bloco que a resposta não tinha. Agora a ordem diz que o sworn já mostrou o prompt, e não manda
  rodar o handoff nem colar o bloco de novo.
- **O rascunho do handoff cheio diz quantas pendências estão abertas e onde ler** (`scripts/lib/handoff-curto.js`). Com o handoff cheio, a
  seção de pendências dizia "(2):" e logo "e mais 2 no arquivo", uma lista vazia. Agora diz, numa linha só, quantas
  estão abertas e onde ler.
- **Os pedidos do dono no rascunho de uma sessão sem frente ligada** (`scripts/lib/handoff-curto.js`). A sessão achava
  o plano pela única frente com plano, mas os pedidos vinham do arquivo dos pedidos sem frente: na prova, 203 pedidos
  em vez dos 7 da frente. Agora os pedidos são os da frente do plano, e os sem frente dão só a conta e o comando que os
  lista. O refazer de antes da compactação troca essas linhas e guarda as que o modelo escreveu parecidas.
- Os três saíram da prova ao vivo nas sessões reais: 102 gatilhos de troca de chat em 25 sessões, desde 6 de novembro.
  Desde a 0.23.0, nenhuma parou no handoff; 86 seguiram trabalhando na mesma conversa.

## 0.90.0 — o advisor medido, e a consulta a ele na entrega AAA quando ele está ligado

**Novo**

- **Com o advisor ligado, a entrega AAA consulta o advisor uma vez** (`scripts/portao-fecho.js`,
  `scripts/lib/advisor.js`). O advisor do Claude Code é um modelo mais forte que o agente consulta no meio da tarefa
  (`/advisor`, ou `advisorModel` nas settings). Com ele ligado, a resposta que alega entrega de arquivo de código da
  marcha AAA mudado na sessão, sem nenhuma chamada ao advisor na sessão, volta uma vez por sessão com a ordem de
  consultá-lo e o custo medido. A chamada feita só por um subagente não conta. Sem o advisor ligado, nada muda, e o
  sworn não mexe nas settings. Limite: a flag `--advisor` da linha de comando não chega ao gancho; só o `advisorModel`
  das settings se vê. Desliga com `"portaoAdvisor": false` no `projeto.json`; o perfil `leve` o desliga.
- **O ganho medido antes do aviso.** Na bateria do sworn, com o advisor ligado e sem pedido, o agente não o chamou em
  nenhuma de 9 rodadas. Com o pedido, chamou uma vez por rodada e, na única tarefa que falhava sem ele, evitou o defeito
  em 2 de 3 rodadas, por perto de US$ 0,22 a mais por rodada (3,9 vezes o custo da rodada sem ele). Na outra tarefa
  medida, sem defeito nos dois braços, não houve ganho.
- Para quem mantém o plugin: são **49 baldes** de contador: 31 que negam, 18 que só contam; o novo,
  `fecho_sem_advisor`, é dos que negam. As chaves de liga/desliga passam a vinte e sete.

## 0.89.0 — a apresentação no GitHub Pages, e o README com cada trava e a chave que a desliga

**Novo**

- **A apresentação do sworn no GitHub Pages** (`apresentacao/`, `scripts/apresentacao.js`). É uma página só, para
  quem não é técnico: o que o sworn faz, os ganhos medidos, como usar no seu projeto e que ganhos esperar. Navega por
  teclado, por toque e em tela cheia, também no celular. O link fica no topo dos dois READMEs. A página é montada, não
  editada à mão: a versão vem do `plugin.json` e o slide "O que há de novo", do topo deste CHANGELOG. O
  `test/apresentacao.test.js` reprova a versão que sai com a página velha.

**Melhorado**

- **O README diz cada trava, portão e aviso, com a chave que o desliga** (`README.md`, `README.pt-BR.md`). O que antes
  só o `GUIA.md` trazia entra em linhas curtas, nas tabelas e seções que já existem, com o link à seção das chaves do
  GUIA. O `test/pagina.test.js` confere as chaves nos dois idiomas e a âncora no GUIA.

## 0.88.0 — a ficha de segunda que ninguém conferia, a versão velha na sessão, e o `cd /c/` do Git Bash

**Novo**

- **A busca do vigia tenta de novo e avisa no mesmo dia** (`scripts/vigia-puxar.js`, `scripts/lib/vigia-local.js`).
  O `git fetch` da ficha semanal que falha repete até 3 vezes, com espera entre as tentativas (`--espera`, de 0 a 600
  segundos). A abertura diz a falha registrada no mesmo dia, uma vez por dia. Antes, ela só aparecia junto do aviso de
  ficha velha, 14 dias depois.
- **A ficha que chegou fica pendente até ser triada** (`scripts/vigia-triar.js`). A abertura repete, uma vez por dia,
  que a ficha da semana do vigia ou do radar chegou e não foi triada, com o comando que grava a marca de triada no
  `visto.json`. O comando recusa a semana que não é a do disco, a falta de ficha e o `--como` vazio ou copiado do
  exemplo. O Passo 6 do radar e a triagem do vigia no `GUIA.md` passam a rodá-lo. Antes, a ficha aparecia uma vez e
  ficava marcada como vista sem que ninguém a triasse.
- **A sessão que roda o sworn velho com o novo instalado** (`scripts/lib/versao-carregada.js`, na abertura). A
  abertura compara a versão que roda nesta sessão com a mais nova instalada e diz, numa linha, que só um chat novo
  carrega a nova, porque o `/clear` não recarrega o plugin.
- **Segredo no handoff barrado antes de gravar** (`scripts/portao-escopo.js`). O Write ou o Edit em
  `.sworn/handoff/**` cujo texto traz um token do GitHub, uma chave da Anthropic ou da AWS, ou uma chave privada é
  negado. A mensagem diz o padrão e a linha, sem repetir o valor.
- **O subagente que não gravou o arquivo pedido é cobrado no fim do turno** (`scripts/conferir-entrega.js`, no gancho
  `SubagentStop`, e `scripts/lib/entrega-pedida.js`). O gancho lê o briefing do subagente, tira os caminhos que ele
  manda gravar e anota os que não existem. O `Stop` de quem despachou cobra a lista e a limpa. Ficam fora da
  conferência o caminho que começa com `~`, o caminho com espaço, o de rede e o endereço com esquema (`https://`). Só
  no Claude Code: as pontes dos outros harnesses não trazem a transcrição do subagente.

**Corrigido**

- **O `cd /c/...` do Git Bash antes do `git push` e do `git commit`** (`scripts/lib/commit.js`,
  `scripts/portao-commit.js`). O portão de commit e o cartão do push resolviam a pasta do `cd` como `C:\c\...`, que não
  existe. Com isso o cartão dizia que o remoto não era deste repositório e negava todo push, e o portão de commit olhava
  o repositório errado. A pasta agora passa pela mesma conversão de caminho do shell que o resto do sworn já usa.

**Medido e não adotado**

- **`engines["claude-code"]` no `plugin.json`.** Toda versão do Claude Code que lê o campo já tem os 11 eventos de
  gancho que o sworn usa, e o campo faria as versões 2.0.15 a 2.1.75 recusarem o manifesto. O teste da fiação diz
  quando declarar: no primeiro evento ou campo de gancho que nascer depois da 2.1.323.
- **`onFailure: "block"` nos ganchos de trava.** Toda exceção de gancho do sworn já sai liberando a chamada, e o bloqueio só
  pegaria a instalação quebrada e o tempo estourado, travando então toda escrita, todo shell ou todo prompt da sessão.
  O teste da fiação reprova gancho com `onFailure`.

## 0.87.0 — o teste deixa recibo, a saída verde chega enxuta, e o bloco colado tem de ter saído de verdade

**Novo**

- **Recibo da prova** (`scripts/recibo-da-prova.js`, nos ganchos `PostToolUse` e `PostToolUseFailure` do `Bash` e do
  `PowerShell`). Cada comando de teste deixa no estado da sessão o comando, se saiu verde, o código de saída e, quando
  houve corte, onde está a saída inteira. A sessão guarda os 50 recibos mais novos. O teste que falha também deixa
  recibo, com o código que o harness informa, e chega ao Claude inteiro.
- **Saída enxuta** (`scripts/lib/saida-enxuta.js`, `modelos/resumidores.json`). No Claude Code, a saída verde de mais
  de 2 mil caracteres de um comando de teste simples chega ao Claude só com o resumo do executor (até 40 linhas) e o
  caminho da saída inteira, em `.sworn/provas/`. A pasta tem um `.gitignore` próprio e guarda os 20 logs mais novos.
  Os resumidores cobrem `node --test`, jest, vitest, pytest, `go test`, `cargo test`, `dotnet test`, maven, gradle e
  mocha. Não há corte com executor desconhecido, com qualquer marca de falha, com pipe, `;`, `||`, redirecionamento ou
  segundo plano, nem pela ponte dos outros harnesses. A chave nova `saidaEnxuta` vem ligada, e `false` desliga o corte.
- **O bloco colado precisa de recibo** (`scripts/lib/evidencia.js`, trava 3). A alegação de sucesso com bloco de saída
  barra quando o bloco não confere com nenhuma saída de ferramenta da sessão (o transcript, mais o resumo dos
  recibos cortados): uma mesma saída tem de trazer uma linha do bloco e cada linha de contagem dele (`tests 12`,
  `1 failed`), e a linha real não libera a contagem inventada ao lado. A linha resumida em pedaços
  (`tests 12 | pass 12 | fail 0`) vale quando cada pedaço aparece nessa saída. Sem o transcript legível, ou com o
  bloco só de pedaços curtos, vale a regra de antes. O teste vermelho, a tela e a prova em segundo plano seguem com o motivo
  deles, que é mais específico.
- **O handoff se refaz antes da compactação** (`scripts/antes-do-compact.js`, no gancho novo `PreCompact`, só no
  Claude Code). Logo antes de compactar, o handoff que esta sessão gravou refaz do disco a topologia (`HEAD` e
  `git status`), o próximo item do plano (quando a seção 3 ainda abre com o bloco que o `handoff-curto.js` copiou) e as
  pendências. As seções de julgamento ficam como estavam, e uma linha no topo diz quando o arquivo foi refeito. Antes,
  a releitura depois da compactação mandava seguir um `HEAD` e um item que já eram outros. Qualquer falha deixa o
  arquivo como estava, e a compactação segue.
- **Pacote novo antes de instalar** (`scripts/portao-pacote.js`, o quarto portão do `scripts/portao-shell.js`, com a
  tabela em `scripts/lib/pacote-novo.js`). O comando que instala pacote (`npm i`, `pnpm add`, `yarn add`, `bun add`,
  `pip install`, `pipx install`, `uv add`, `poetry add`, `cargo add`, `go get`, `dotnet add package`, `gem install`,
  `bundle add`, `composer require`) tem cada nome procurado no manifesto e no lockfile do projeto. O que não está em
  nenhum chega ao Claude com o comando que confere o nome no registro (`npm view`, `pip index versions`,
  `cargo info`...): modelo inventa nome de pacote, e quem registra o nome inventado recebe a instalação. O portão não
  consulta a rede e não nega: o comando segue. Caminho, endereço, git e variável não contam como nome de pacote.
- **Segredo no commit** (`scripts/lib/segredo-commit.js`, pelo `scripts/portao-commit.js`). Antes, só o cartão do
  push via o segredo, e o commit já o tinha gravado no histórico local. Agora o `git commit` é negado quando a classe
  "segredo, chave ou token" da sanitação acha algo nas linhas que ele vai levar: as do índice; com `git add` no mesmo
  comando, ou com `-a`, `--all`, `-p` ou caminho, também as dos rastreados mudados; com `git add`, também os não
  rastreados fora do `.gitignore` (sem binário, sem link, até 1 MB cada e 32 MB no total). O git que passa de 15 s
  somados deixa o resto sem varrer e o commit passa, sem aviso: o cartão do push varre de novo antes de publicar. A
  mensagem cita arquivo, linha e classe, nunca o texto achado. O falso positivo passa com `# sworn: segredo-visto` no
  comando; a chave nova `segredoNoCommit` vem ligada (`false` desliga).
- **Plano por fatia** (`scripts/plano.js --fatia [<id>] [--plano <caminho>]`, `scripts/lib/fatia.js`). Imprime só o
  cabeçalho do plano e um item (sem id, o próximo sem marcar), com as linhas do arquivo e teto de 16 mil caracteres
  por pedaço. O handoff e a reabertura depois da compactação passam a dar esse comando em vez de mandar ler o plano
  inteiro: o plano único deste repositório tem 327 KB, e a fatia do item de agora, 5 KB. Sem `plano-ativo.json`, a
  reabertura também acha o plano pela linha `Plano:` do escopo da sessão. O corte diz o teto, as linhas de fora e o
  `offset` do Read; id repetido diz onde estão as outras ocorrências. O bloco de código segue a regra do CommonMark
  (mesmo caractere, comprimento igual ou maior, nada depois; ```` ```x``` ```` no começo da linha não abre bloco). Na
  reabertura, o plano todo marcado não manda rodar a fatia, e o caminho com caractere que o shell expande fica fora
  do comando; na pasta de instalação do sworn, o mesmo caractere tira o comando inteiro.
- **A aprovação da revisão fica presa ao conteúdo revisado** (`scripts/lib/commit.js`, `scripts/preparar-revisao.js`,
  `scripts/apurar-ronda.js`). Antes, o portão do commit liberava o arquivo aprovado só pelo caminho, e um arquivo
  mudado depois da revisão por fora do Edit (shell, script, outro editor) seguia aprovado. Agora a preparação de cada
  ronda grava o sha-256 dos bytes do arquivo, a aprovação guarda o da última ronda (na conferência depois do teto, o
  da conferência), e o portão devolve a "sem revisão aprovada" o arquivo cujo conteúdo mudou, ou que não se lê na
  hora do commit. A revisão aprovada antes da 0.87.0, sem hash, segue valendo pelo caminho.
- **Refutador independente dos P0/P1** (`agents/refuter.md`, `scripts/lib/refutador.js`, pelo
  `scripts/apurar-ronda.js` e pelo `scripts/gravar-veredito.js`). Antes, quem escreveu o conserto podia tirar da conta
  um P0/P1 da própria obra só com a prova no `refutados.json`. Agora o `/sworn:review` despacha, para cada P0/P1 do
  trabalho que se quer refutar, um agente `refuter` que só lê. Ele confere o achado no código vivo e responde
  `confirmado`, `refutado` ou `inconclusivo`, citando `arquivo:linha`. O gancho grava a resposta em `refutacoes/`, na
  base do arquivo, sem sobrescrever. A apuração só aceita a refutação que tem a resposta `refutado`; sem resposta,
  ela para com `ERRO`. Com `inconclusivo` ou `confirmado`, o achado fica. Lacuna, P2, achado do lado do HEAD e ronda
  preparada antes da 0.87.0 seguem como antes. O agente não declara modelo: herda o da sessão.
- **O P2 descartado vale na revisão seguinte** (`scripts/lib/herdados.js`, pelo `scripts/preparar-revisao.js` e pelo
  `scripts/apurar-ronda.js`). Antes, o P2 refutado com motivo numa revisão voltava a segurar a ronda quando o mesmo
  arquivo voltava à revisão. Agora, ao arquivar a revisão fechada, o preparar grava em `1/herdados.json` da revisão
  nova cada P2 que ela refutou do lado do trabalho, com a linha citada e 2 vizinhas de cada lado, e os que ela mesma
  já herdara. Fica só o que ainda está igual no arquivo. Na apuração, a mesma lente que achar um P2 sobre essas
  mesmas linhas não segura a ronda: o achado vai a `registros` como `descartado antes`, com a prova e a origem. A prova
  é conferida de novo a cada apuração. P0/P1, lacuna e a lente `escopo` não herdam.
- **Quanto cada lente da revisão rende** (`scripts/lib/aproveitamento.js`, pelo `scripts/apurar-ronda.js` e pelo
  `/sworn:audit`). Antes, não havia número para saber se uma lente achava defeito ou só ruído. Agora o `fechada.json`
  de cada revisão fechada guarda `porLente`: por lente, quantos achados viraram conserto, quantos foram refutados,
  quantos vieram como `descartado antes` e quantos ficaram abertos no teto ou na conferência. O `/sworn:audit` soma os
  fechos do projeto na chave `aproveitamento`, com a conta conserto ÷ (conserto + descarte + refutação) de cada lente.
  A skill nunca tira uma lente sozinha: leva a decisão ao dono. A rodada automática da abertura não mede, e a revisão
  fechada antes da 0.87.0 conta como `semMedida`.
- **Vermelho antes de verde** (`scripts/lib/vermelho-antes.js`, pelo `scripts/marcar-trabalho.js`, pelo
  `scripts/recibo-da-prova.js` e pelo `scripts/portao-fecho.js`, trava 3). Antes, o Claude podia editar um teste e
  dizer pronto sem nunca o ver falhar, e o teste que nunca falhou pode não provar nada. Agora cada arquivo de teste
  editado na sessão (pelo nome: `*.test.js`, `test_*.py`, `*_test.go`, `*_spec.rb` e afins) entra numa lista, e o
  recibo de um comando de teste que falha depois da edição tira dela os testes que ele cobre: os que cita, pelo caminho
  ou por glob, ou todos, quando não cita arquivo de teste. A falha interrompida ou sem código não conta. A alegação de
  pronto com arquivo ainda na lista barra uma vez no fecho, no balde `teste_sem_vermelho`; a linha
  `SEM VERMELHO: <motivo>` na resposta libera e limpa a lista. A lista guarda os 50 arquivos mais recentes; quando um
  sai por esse teto, o fecho barra e avisa até um vermelho que cubra todos. A edição de subagente não entra, e
  `"vermelhoAntes": false` desliga. No Windows e no macOS o caminho se compara sem a caixa. A ideia é do
  `nizos/tdd-guard` (MIT), feita sem modelo.
- **O custo e o uso de cada sessão no disco** (`scripts/lib/custo-da-sessao.js` e `scripts/custo-das-sessoes.js`,
  pelo `scripts/fim-sessao.js` e pelo `scripts/recibo-da-prova.js`). Antes, nada guardava quanto uma sessão gastou.
  Agora, ao fechar a sessão, o `SessionEnd` solta um processo à parte (fora do orçamento de 1,5 s) que soma o uso do
  transcript e dos subagentes dela (os de workflow também), uma vez por mensagem: entrada, saída, cache lido, cache
  escrito e a estimativa em dólares pela tabela de preço do plugin. A conta é o valor de API, não a cobrança do plano.
  O registro vai para `.sworn/custo/<sessao>.json`, numa pasta com `.gitignore` próprio, e cada gravação apaga os
  mais velhos além dos 200 mais novos. Ele traz também quantas vezes a saída enxuta cortou um verde e quantos bytes o Claude deixou de ler. A mensagem de um
  modelo fora da tabela conta à parte, nunca como zero. `node "<plugin>/scripts/custo-das-sessoes.js"` lista as 10
  últimas com o total (`--limite N`, `--json`). Só no projeto com o sworn configurado; a sessão que o harness fecha
  antes do processo terminar fica sem registro.
- **Mais quatro armadilhas do terminal barradas antes de rodar** (`scripts/lib/armadilhas-shell.js`, trava 5, no
  `Bash`). Antes, só o heredoc que come a barra, o `grep -c` antes de `&&` e o `grep -P` sem locale paravam. Agora param
  também, cada um com o conserto no aviso:
  - a crase dentro das aspas duplas do código de `node -e` ou `node -p`, em qualquer sistema. O bash roda o que está
    entre as crases antes do node, e a saída entra no código sem aviso: `` node -e "const x = `echo 41`" `` vira
    `const x = 41`.
  - nos projetos com a plataforma `win32` declarada, o `sed -i` sem `-b`. O sed do Git Bash regrava o arquivo inteiro
    sem o `\r`, e o CRLF vira LF em todas as linhas.
  - também nesses projetos, o caminho do Git Bash (`/c/proj/...`) numa string do código do node. O node não o entende:
    o `require` dá `MODULE_NOT_FOUND`.
  - e o `/tmp` numa string do código do node, que vira `\tmp` na raiz do drive (`C:\tmp`) e dá `ENOENT`, ou grava
    no lugar errado sem aviso quando essa pasta existe.

  A crase solta (`` node -e `cat f` ``), a de aspas simples e a que tem barra antes seguem passando. O texto de um
  `echo` ou de uma mensagem de commit, o corpo de um heredoc e o argumento de um `node script.js` também passam. A
  contagem segue no balde `armadilha_shell`.
- **O agente que para no limite de uso sobe para o seguinte** (`scripts/escalar.js` e `scripts/lib/escalada.js`, no
  gancho novo `StopFailure` com o erro `rate_limit`, só no Claude Code). Antes, o subagente da escada que o Claude Code
  encerrava no limite de uso da API sumia sem deixar pedido: o fim normal do subagente não chega nesse caso (medido no
  Claude Code 2.1.328, com uma API falsa que devolvia 429). Agora o pedido sai sozinho para o agente seguinte, e o fim
  do turno cobra o despacho, como nos outros três gatilhos. O último da escada não é despachado de novo, porque
  bateria no mesmo limite: o fim do turno manda dizer o que ficou por fazer. Outro erro da API (servidor fora, 529)
  não sobe a tarefa, e a sessão principal no limite fica de fora: o Claude Code já mostra o erro.
- **O `init` e o relatório de cobertura recomendam o kit da linguagem** (`scripts/lib/kit.js`, no `varrer.js` e no
  `cobertura.js`). São o servidor de linguagem (o plugin oficial de LSP da linguagem do projeto, com o binário que ele
  pede no PATH), o context7, o gitleaks, o semgrep e, só em projeto Node, o knip. Cada um sai com a marca de visto ou
  não visto, o lugar onde se procurou e o comando de instalar. O sworn não instala nem embute nenhum deles; quem
  instala é você. O visto não lê o settings pessoal: olha os settings do projeto, o `.mcp.json`, os servidores MCP do
  `~/.claude.json` (os globais e os deste projeto) e os arquivos de configuração na raiz. Por isso o plugin ligado só no seu settings pessoal aparece
  como não visto, e o aviso manda conferir com `claude plugin list`. A lista traz a data em que foi conferida.
- Para quem mantém o plugin: são **48 baldes** de contador: 30 que negam, 18 que só contam; o novo,
  `teste_sem_vermelho`, é dos que negam.

**Corrigido**

- **O próximo item do handoff não erra mais depois de um bloco com linguagem** (`caixaAberta`, em
  `scripts/lib/handoff-curto.js`). Um ```` ```js ```` dentro de um bloco aberto fechava o bloco, e as caixas
  seguintes eram lidas ao contrário: as de dentro do exemplo contavam, e as de fora, não. Agora a cerca segue a
  mesma regra do CommonMark da fatia.

- **A reabertura da compactação cabe no que o harness mostra** (`scripts/lib/reabertura-curta.js`). Acima de 10 mil
  caracteres, o Claude Code guarda a saída do `SessionStart` num arquivo e mostra só o começo, e as regras e os avisos
  do fim sumiam. Agora, na compactação, o texto inteiro vai para `.sworn/reabertura/<sessão>.md` e a saída, de até
  9 mil bytes, leva primeiro a ordem de reler ou gravar o handoff, depois o caminho do arquivo e o que couber.
- **Plano ativo em branco não é "de outra sessão"** (`scripts/lib/plano.js`). Com o campo `arquivo` de
  `.claude/sworn/plano-ativo.json` vazio ou em branco, a abertura avisava que outra sessão detinha o plano.
- **O gasto do mês conta o modelo com data no nome** (`custoDoTexto`, em `scripts/lib/gasto.js`). O preço vinha da
  tabela pelo nome exato, então `claude-haiku-4-5-20251001` ficava sem preço, o Haiku 5.5 acima de 100 mil de prompt
  saía pelo preço de baixo e um modelo chamado `constructor` deixava o total do mês em `NaN`. Agora o preço vem do
  `precoDaChamada`, o mesmo do custo da sessão.

## 0.86.0 — a captura de tela segue um roteiro: clica, digita, espera e confere antes da foto

**Novo**

- **Roteiro de passos na captura** (`scripts/capturar-tela.js --passos <roteiro.json>`, `scripts/lib/roteiro.js`):
  depois da carga, a captura clica, digita, espera e confere pela árvore de acessibilidade, com o papel e o nome que o
  `evidencia.json` já lista (`{ "acao": "clicar", "papel": "button", "nome": "Entrar" }`), e só então tira a foto. O
  roteiro é `{ "passos": [ ... ] }`; cada passo espera até 5 s (ou o `tempoMax` dele) o elemento aparecer, habilitado,
  na janela e sem nada por cima; com dois elementos iguais, o `ordem` diz qual, e sem ele o passo não escolhe sozinho.
  `digitar` troca o que o campo tinha pelo texto, como uma pessoa digitando (a página recebe o evento de digitação).
  `esperar` e `conferir` aceitam o texto visível da página (`"texto"`) ou o elemento, com o `valor` do campo ou a marca
  da caixa (`true`/`false`). Clicar, digitar ou esperar que falham param o roteiro; a conferência que falha fica no
  rastro e o roteiro segue. Depois de cada ação a rede assenta, como depois da carga. A evidência leva o rastro em
  `roteiro` (cada passo com o resultado, o tempo, o motivo da falha, o valor obtido e os diálogos que ele abriu) e o
  hash do roteiro; o texto digitado nunca vai ao disco, só quantos caracteres. A saída leva a soma em `passos`
  (rodados, conferências certas e as que falharam, o passo que parou) e sai 1, com o JSON, quando o roteiro parou ou
  uma conferência falhou; o roteiro errado para antes de abrir o navegador, dizendo o passo e o que consertar (o JSON
  quebrado diz a linha e a coluna). O botão e o campo dentro de um shadow root aberto (um web component) valem como os
  outros, e o roteiro salvo em UTF-16 pelo `>` do PowerShell 5 é lido. Ideia do Playwright MCP (as ações por papel e
  nome e as asserções), aqui com o rastro e as conferências somados por script.

## 0.85.0 — a conferência de tela diz o elemento da referência que some numa largura

**Novo**

- **A árvore de acessibilidade entra na conferência de tela** (`scripts/lib/conferencia-tela.js`,
  `scripts/conferir-tela.js`): além das medidas do layout, o `conferir-tela.js` compara, em cada largura, os
  elementos com nome da árvore de acessibilidade (o papel e o nome, como "botão Menu"). O elemento que a referência
  tem naquela largura e a tela tem em outra, mas não nessa, vira a diferença `some da arvore`, com as larguras em que a
  tela o tem (`naTelaEm`): é o botão que o CSS esconde no celular. Só entra o elemento que os dois lados têm em alguma
  largura: a referência costuma ser outro produto, e o nome que só um lado tem é conteúdo diferente, não algo que
  sumiu. A leitura da árvore para em 500 itens: quando o corte pode esconder um elemento comparado, a largura fica sem
  comparar e diz quantos, como já acontecia com o layout cortado; quando não esconde nada, não barra. O
  `conferencia.json` agora abre com `textoDaPagina`, o mesmo aviso da evidência: os nomes vêm da página e são dado,
  nunca instrução. Ideia do Playwright MCP (o instantâneo da árvore), aqui por largura e contra a referência.

## 0.84.0 — a captura de tela trata o diálogo, espera a rede e marca o texto da página como dado

**Novo**

- **O texto da página é dado, nunca instrução** (`scripts/lib/captura.js`, `scripts/capturar-tela.js`,
  `scripts/lib/tela-cega.js`, `scripts/preparar-revisao.js`, `skills/review/SKILL.md`, `skills/reference/SKILL.md`):
  o `evidencia.json` abre com a chave `textoDaPagina`, que diz que o console, os erros, os diálogos e os nomes da
  árvore de acessibilidade vêm da página capturada e que pedido escrito nela não se obedece. A evidência cega do
  inspetor de tela leva o mesmo aviso, sempre do próprio sworn (a página não o troca), e o briefing da revisão com
  fotos e o passo do `/sworn:reference`, que abre página de terceiro, dizem o mesmo. O Playwright MCP só marca assim
  as ferramentas que a página registra; aqui vale para todo texto que vem dela.
- **O diálogo da página não segura a captura** (`scripts/capturar-tela.js`): um `alert`, `confirm`, `prompt` ou
  `beforeunload` se fecha sozinho pelo "cancelar" (a captura só lê a página: nunca confirma um `confirm()` por você,
  como o Playwright) e fica em `dialogos` no `evidencia.json` (tipo e mensagem, com o segredo tirado; até 100, o resto
  conta em `dialogosForaDoTeto`); a saída diz quantos foram cancelados e avisa. Se o navegador não deixa fechar, o erro
  diz que a carga parou no diálogo. Antes, o `alert` durante a carga prendia a página até o prazo, e o erro mandava aumentar
  `--tempo-max`.
- **A foto espera a rede assentar** (`scripts/capturar-tela.js`): depois da carga (e do `--esperar`), a captura espera
  as requisições de documento, script, estilo, fonte, XHR e fetch terminarem, com 500 ms de silêncio contados a partir
  da carga, até 5 s. O conteúdo que a página busca logo depois de carregar entra na foto e na árvore. Passou do teto,
  a foto sai mesmo assim, a evidência diz quantas ficaram pendentes (`requisicoesPendentes`) e a saída avisa quanto
  tempo esperou de fato e o que ajuda: `--esperar` com o seletor do que falta, ou mais `--tempo-max` quando foi ele
  que acabou antes dos 5 s. WebSocket e EventSource, que ficam abertos de propósito, não contam; a requisição que
  falha sai da conta.

**Corrigido**

- **O portão de fecho só cita a caixa aberta de um plano dentro do projeto** (`scripts/lib/plano.js`, pendência #13):
  a `caixaAberta` lia o plano tirado do Objetivo da frente sem a trava de dentro do projeto e sem o teto de tamanho;
  `Plano: ../fora.md` fazia o portão citar 160 caracteres de um arquivo de fora. Agora vale a mesma regra da faixa do
  plano.
- **O `/sworn:audit` e o `init` não copiam trecho de configuração quebrada** (`scripts/lib/ambiente.js`, pendência
  #17, decisão do dono): o `.claude/settings.json`, o `.claude/settings.local.json` e o `.mcp.json` com JSON quebrado
  saem em `naoLidos` como "não é JSON válido", sem a mensagem do leitor de JSON, que copiava um trecho do arquivo
  (credencial inclusive). É a regra que o `~/.claude.json` já seguia desde a 0.83.0; o erro de disco segue dizendo a
  causa.

## 0.83.0 — conferência depois do teto, requisitos no plano e o inventário dos servidores MCP

**Novo**

- **Depois do teto de 3 rondas, uma ronda de conferência confere só o conserto** (`scripts/preparar-revisao.js`,
  `scripts/apurar-ronda.js`, `scripts/lib/veredito.js`, `scripts/gravar-veredito.js`): o fecho no teto sem aprovar
  guarda no `fechada.json` os achados que seguraram ronda. Com `--conferencia`, o `preparar-revisao.js` monta uma
  ronda só com esses achados e só com as lentes deles; cada inspetor diz, de cada um, se o conserto o tirou, e o que
  segue aberto vem com a linha (um número, ou a faixa `40-45`, como nos achados) e o trecho do lado novo, que o
  script confere. Tudo corrigido aprova o arquivo; o que segue aberto vai pelo caminho do teto de sempre. A
  conferência roda uma vez por revisão (a segunda chamada recusa desde o preparo da primeira, antes do apurar) e não
  conta como outra revisão fechada. O `fechada.json` ilegível ou fora da forma recusa a flag e diz o que fazer, e a resposta sem lente
  ou sem a lista da conferência aponta qual veredito refazer.
- **O plano com caixas declara os requisitos, e cada passo diz qual atende** (`scripts/lib/plano-conferir.js`,
  `scripts/lib/drift.js`): o `/sworn:review-plan` acusa o plano sem nenhuma linha `R<n>: <o que tem de valer>`, o
  requisito que nenhum passo cita, o passo aberto que não cita requisito, o passo que cita um requisito que não existe e
  o número definido duas vezes (o zero à esquerda não conta: `R<n>` com zeros na frente é o mesmo número). A definição vale em lista com marcador ou numerada, em título
  e em citação; o `R<n>` entre crases é caminho ou comando, não citação; o achado do passo sem requisito traz o texto do passo. O `/sworn:drift` acusa o requisito cujos passos estão todos marcados sem que nenhum arquivo deles tenha mudado.
- **O `/sworn:audit` lista os servidores MCP de fora do `.mcp.json`** (`scripts/lib/ambiente.js`,
  `scripts/lib/auditoria.js`, `scripts/auditar.js`, `scripts/varrer.js`): os do usuário e os locais do projeto, que
  moram no `~/.claude.json` (ou na pasta da `CLAUDE_CONFIG_DIR`, quando ela vem). Só os nomes: o arquivo guarda
  credencial, e nenhum valor é lido para a saída. O arquivo ausente não é erro; o ilegível ou fora da forma sai em
  `naoLidos`, sem a mensagem do leitor de JSON, que copia um trecho do arquivo. O `varrer.js` só diz que leu o
  `~/.claude.json` quando a leitura deu certo.
- **Teto declarado para a skill** (`scripts/lib/rubrica.js`, `modelos/boa-skill.md`): o critério novo da rubrica
  acusa a skill com mais de 500 linhas e a descrição com mais de 500 caracteres, que pesa em toda sessão; conta o
  valor, sem as aspas e sem o `>` ou o `|` do YAML.
- **Chave `gravidade`, desligada por padrão** (`scripts/lib/projeto.js`, `scripts/preparar-revisao.js`,
  `scripts/apurar-ronda.js`): ligada, cada ronda leva no máximo 3 achados de melhoria (ou o número que a chave diz) aos
  registros, e o briefing pede ao inspetor só as que mais importam.
- **O agente do `/sworn:parallel` devolve o que o travou** (`workflows/parallel.js`, `agents/reader.md`): o campo
  `obstaculos` junta numa lista o que cada agente contornou, para o próximo briefing não tropeçar igual (o "None",
  "nenhum" ou "-" não entra, e cada um entra cortado em 300 caracteres); o leitor
  ganhou um teto de 15 turnos.

**Correções**

- **As lentes perguntam pelo que escapava** (`scripts/lib/veredito.js`): a de correção, pelo teste pulado, apagado ou
  afrouxado para passar; a de borda, pelo endereço, porta ou chave de desenvolvimento escrito no código; a de enxuto,
  pela dependência nova que serve a uma função só.
- **`/sworn:drift`, `/sworn:review-plan` e `/sworn:shortcuts` rodam o próprio script sem pedir permissão**
  (`skills/drift/SKILL.md`, `skills/review-plan/SKILL.md`, `skills/shortcuts/SKILL.md`): o `allowed-tools` delas libera
  só o script do plugin, no Bash e no PowerShell; outro comando segue pedindo, e o gancho que nega ainda nega.

## 0.82.0 — perfil de instalação, revisão mais barata e o Monitor nos portões do shell

**Mais barato, sem perder o que a revisão acha**

- **O texto que só descreve (changelog, guia, docs) vai à revisão com 1 lente, e não 2** (`scripts/lib/veredito.js`,
  `scripts/preparar-revisao.js`): fica a de correção, que confere se o texto diz o que o código faz. Medido na 0.81.0:
  nesse texto, a lente de redação gastou metade dos inspetores e só achou estilo; os erros de fato vieram da de
  correção. O texto que o modelo lê como instrução (skill, agente, comando, regra, gancho, prompt, `CLAUDE.md`,
  `AGENTS.md` e afins) e o README seguem com as 2, porque neles a palavra muda o que acontece.
- **O script gravado fora do projeto depois da suíte não pede a suíte de novo, se o código não mudou**
  (`scripts/lib/impressao-codigo.js`, `scripts/lib/saude.js`, `scripts/portao-commit.js`, `scripts/portao-fecho.js`):
  quando a prova de pronto é lançada, o portão guarda a impressão do código do repositório (caminho, tamanho e horas de
  cada arquivo de código que o git lista). Depois, um `.js` gravado fora do projeto (o script auxiliar do scratchpad)
  só deixa a prova pendente se a impressão de agora for outra: o script que mudou um arquivo de código do repositório
  ao rodar pede a suíte; o que só leu, ou só mudou texto, não pede. O `git add` e o commit não mudam a impressão. Medido na 0.81.0: 9 das 63 rodadas da suíte
  vieram só disso. A edição dentro do projeto segue pedindo a prova como antes.

**Novo**

- **Perfil de instalação: `leve`, `padrao` ou `estrito`, numa chave só** (`scripts/lib/projeto.js`,
  `scripts/lib/config.js`): `"perfil": "leve"` no `projeto.json` instala o sworn só com a revisão que se pede à mão e
  a trava do comando destrutivo, sem ligar e desligar cada portão; `estrito` cobra a revisão de todo arquivo de código,
  de qualquer marcha. O perfil dá o padrão do que o arquivo não escreve, e a chave escrita no arquivo vence, também
  dentro de `travas` (que, com perfil, pode vir em parte). O `/sworn:init` grava o perfil quando você pede uma
  instalação leve ou estrita.
- **O `/sworn:diagnose` fecha com a regra que o tropeço repetido pede** (`skills/diagnose/SKILL.md`): o mesmo erro em
  duas sessões, ou três vezes na mesma, sai no relatório com a regra no formato do `/sworn:learn`, gravada só com o seu
  sim.

**Correções**

- **O comando lançado pelo Monitor passa pelos portões do shell** (`hooks/hooks.json`, `scripts/portao-shell.js`): o
  Monitor do Claude Code roda o comando no mesmo shell da ferramenta Bash, mas o gancho do shell só olhava Bash e
  PowerShell, então um apagar lançado por ele não passava pela trava do comando destrutivo nem pelo portão de commit.
  Agora passa, e o comando é lido como Bash também no Windows.
- **O subagente isolado numa worktree consegue editar e apagar dentro do escopo** (`scripts/portao-escopo.js`,
  `scripts/portao-destrutivo.js`, `scripts/lib/caminho.js`): o Claude Code cria a worktree dentro do projeto, em
  `.claude/worktrees/<nome>`, sem a pasta `.claude/sworn/` (o git a ignora). O portão achava o projeto acima dela e lia
  o arquivo como `.claude/worktrees/<nome>/src/a.js`, então todo arquivo caía fora do escopo, até o de dentro, e o
  agente que o paralelo manda isolar ficava barrado. Agora valem as regras do projeto pelo caminho de dentro da
  worktree, e o `.claude/` da própria worktree segue guardado.

## 0.81.0 — o leitor do plano ignora os blocos de código e não abre um plano que não existe

**Mais barato, sem perder o que a revisão acha**

- **O commit de JS ou TS que só muda comentário ou espaço não pede mais revisão cega** (`scripts/lib/commit.js`,
  `scripts/lib/so-comentario.js`): o portão de commit lê o arquivo do HEAD e o de agora sem os comentários e, se o
  código sair igual, deixa o commit passar, como já fazia com o `.md`. Uma quebra de linha nova conta (ela muda o
  ponto e vírgula automático), e o comentário que uma ferramenta lê (`@ts-ignore`, `eslint-disable`, `@__PURE__`)
  conta como código. Na dúvida o portão cobra a revisão como antes: arquivo com JSX (`.jsx`, `.tsx`, ou `</` e `/>`
  no texto), string ou comentário sem fecho, arquivo acima de 2 MiB e o atalho novo sem o `trocar quando:`.
- **O arquivo de teste na revisão completa chama 4 lentes, e não 8** (`scripts/lib/veredito.js`,
  `scripts/preparar-revisao.js`): correção, estados, borda e manutenção. Medido em 888 rondas: nos testes, as outras
  quatro (texto, segurança, pedido e código a mais) gastaram 301 inspetores e acharam 3 problemas graves que nenhuma
  outra lente achou. Conta como teste o arquivo numa pasta `test/`, `tests/`, `__tests__/` ou `spec/`, ou com o nome
  `*.test.*`, `*.spec.*`, `test_*.py`, `*_test.py` ou `*_test.go`, sempre com código (o `.md` de uma pasta `spec/`
  segue com as 8). O arquivo de gancho, manifesto ou configuração dentro dessas pastas também segue com as 8, a de
  segurança inclusive.
- **A ronda 1 só com sugestão de melhoria aprova sozinha** (`scripts/lib/veredito.js`): a melhoria vai ao registro e
  não pede mais a ronda 2 só para confirmar. Vale só para a melhoria P2 válida do lado novo: o erro, a dúvida que o
  inspetor não conferiu, a melhoria do lado antigo e a que sai descartada por estar fora do formato seguem pedindo.

**Segurança**

- **Ligar a atualização automática não copia mais uma credencial para o `settings.json`**
  (`scripts/ligar-atualizacao.js`): quando o source instalado do marketplace tem senha ou token na url (antes do `@`
  em http(s), ou num parâmetro como `?access_token=`), o comando recusa, com e sem `--gravar`, e diz como instalar de
  uma url sem credencial. O token da query também sai da tela: vira `<segredo>`, como o usuário e a senha já viravam
  `<usuario-e-senha>`. O source que você mesmo pôs no `settings.json` segue como está.
- **A pasta `.sworn/handoff/` ganha um `.gitignore` com `*`** (`scripts/lib/retomar.js`, `scripts/marcar-trabalho.js`):
  o handoff traz caminhos e trechos do chat e não entra mais no git do projeto por engano. Um `.gitignore` que já
  esteja na pasta fica como está.
- **O texto reinjetado não leva mais caractere de controle cru** (`scripts/lib/reinjecao.js`): o separador de linha
  Unicode, o ESC e os outros controles de um valor do `projeto.json` viram o texto do escape; antes o separador
  partia a linha para quem lia, e o ESC mexia no terminal.
- **O arquivo mudado pelo shell também pede revisão antes do commit** (`scripts/portao-commit.js`): o `sed -i`, a
  redireção e o `git apply` não passavam pelo registro do Write e do Edit, e o commit passava sem cobrar a revisão
  dele. Agora conta o que o git diz mudado desde a abertura da sessão, menos o que já estava mudado nela (de outra
  frente). Sem a foto da abertura, vale só o registro, como antes.
- **O `del /f` do cmd e o apagar no fim do cano barram** (`scripts/lib/destrutivo.js`): `del /f a.txt`,
  `Get-ChildItem -Recurse | Remove-Item`, `ls | xargs rm` e `gci | % { rm $_ }` passavam pela trava de comando
  destrutivo. O cano que não apaga (`ls | grep rm`, `git ls-files | xargs -r grep -n rm`), o `||` e o apagar só com
  nomes escritos e sem `xargs` (`echo y | rm -i a.txt`) seguem passando.

**Corrigido**

- **O `rm -Force` e o `rm -Recurse` do PowerShell passam** (`modelos/shell-win32.json`): só o grupo de letras do
  bash com `r` (`-rf`, `-fr`, `-r`) ou o `--recursive` é apontado, em qualquer argumento do mesmo comando e da
  mesma linha.
- **O slug fora do formato não vira mais um nome de pasta diferente do `name:` da skill** (`scripts/gerar-skill.js`):
  o gerador recusa e diz o valor aceito (só letras minúsculas, dígitos e `-`); o slug que não vira nome nenhum (só
  hifens, só acento) ou que não é texto sai com erro, sem nome sugerido.
- **O projeto com `bun.lock` é Bun, e a prova roda o script `test`** (`scripts/lib/varredura.js`): o `bun.lock` de
  texto do Bun 1.2 é reconhecido, e a prova gravada é `bun run test` (o `bun test` é o executor do Bun e ignora o
  script).
- **O `regras.md` em UTF-16 não dá mais OK com 0 regras** (`scripts/lib/regra.js`): o validador recusa o texto com
  byte nulo e manda gravar de novo em UTF-8.
- **A foto do git que falhou na abertura não vira árvore limpa no fim do turno** (`scripts/portao-fecho.js`): a
  sessão segue sem foto, e a próxima abertura (compactação, retomada) tenta de novo; antes, a trava de outra frente
  ficava muda até o fim da sessão.
- **O repositório grande não emudece a trava de outra frente** (`scripts/lib/git.js`): o `git status` da foto e o
  `git ls-files` aceitam até 32 MiB de saída; com 1 MiB, a lista virava "não sei".
- **Depois da compactação, o contexto é medido de novo** (`scripts/lib/transcricoes.js`): a última chamada de antes
  do `compact_boundary` não conta mais, e o alarme de tamanho não dispara falso logo depois de `/compact`.
- **Sem o histórico, a auditoria por cicatriz não lista nenhuma regra para podar** (`scripts/lib/cicatriz.js`): lista
  os itens lidos, sem julgamento, e o `--json` traz `temCicatriz` e as contas como `null`.
- **A skill com `description: >-` entra no cruzamento de sobreposição** (`scripts/lib/auditoria.js`): a descrição em
  YAML de bloco (`>`, `|`, `>2`) e a simples que segue nas linhas de baixo são lidas inteiras, e a entre aspas sai
  sem elas, mesmo com `# comentário` depois; o `# comentário` depois do texto simples também sai, e o escape da
  entre aspas duplas (`\t`, `\"`, `é`) vira o caractere.
- **O atalho num `/** */` ou depois de outro comentário da linha é achado** (`scripts/lib/atalhos.js`): o `*` do
  JSDoc não fica mais na frente da marca, e a busca segue para o comentário seguinte da mesma linha (o `/*` dentro
  de um `//` não abre bloco, e o `//` dentro de um comentário já fechado não engole o resto da linha).
- **Os comandos de uso, cobertura, auditoria, catálogo, plano, sessão e experimento olham a raiz do projeto** quando
  rodam de uma subpasta, como os outros scripts (`scripts/uso.js`, `cobertura.js`, `auditar.js`, `catalogo.js`,
  `plano.js`, `sessao.js`, `experimento.js`); o caminho que se digita (`--seguranca`, `--memoria`, `--proxima-decisao`,
  `--abrir`) segue valendo da pasta de onde se roda.
- **O inspetor que não consegue comparar os dois lados devolve `empate`** (`agents/inspector.md`): antes a instrução
  pedia só o "nao sei", e o veredito saía sem o campo `melhor`, que o gancho recusa. A dica da skill gerada que manda
  ler um campo do `projeto.json` sai acentuada (`scripts/lib/molde.js`).
- **O que está num bloco de código do plano é exemplo e não conta.** Uma caixa `- [ ]` ou um cabeçalho
  `## Tarefa 9` de exemplo, entre `` ``` `` ou `~~~`, não vira mais passo aberto, tarefa ou etapa. Vale no portão de
  fecho (que barra dizer que a etapa terminou enquanto ela tem caixa aberta), no passo aberto que ele cita e no painel
  do plano. Uma tabela de etapas termina onde começa um bloco de código.
- **O bloco de código que nunca fecha não esconde mais o resto do plano.** Antes, os passos abertos dali até o fim
  sumiam do portão de fecho, e a etapa podia fechar com caixa aberta. Agora esse bloco não conta como bloco, e o que
  vem depois segue contado.
- **A linha que fecha o bloco de código segue a regra do Markdown.** Ela não tem texto depois das crases ou dos tis:
  `` ``` js `` dentro do bloco não fecha. E `` ```x``` `` no começo da linha é código dentro da linha, não bloco.
- **O plano gravado com BOM (a marca invisível que editores do Windows põem no começo do arquivo) conta a 1ª tarefa
  no portão de fecho.** Antes, só o painel tirava a marca.
- **`node "<plugin>/scripts/plano.js" --abrir <caminho>` recusa o caminho que não existe, ou que é uma pasta.** Antes,
  ele gravava o plano ativo, e o painel passava a dizer que não conseguia ler o plano. Agora o comando diz qual caminho
  conferir e sai com erro, sem gravar nada; quando o problema não é o arquivo faltar, ele diz a causa.
- **A tabela-resumo das tarefas não toma mais o lugar da tabela de etapas.** A linha de tabela com o tipo e o número
  de um cabeçalho do plano (`| 1 |` numa tabela `| Item |`, com `### Item 1`) conta pelo cabeçalho. O `[FEITO]` posto
  nela marca a tarefa como feita quando o cabeçalho não tem caixas, e a linha de total dessa tabela não vira mais aviso
  de linha sem id.
- **Na tabela de etapas, a data não vira etapa** (`2026-10-13` ou `13/10/2026` na 1ª célula vai para as linhas sem
  id), e a barra escapada no fim da linha (`\|`) fica na célula.
- **O `/sworn:init` acha a pasta certa em mais casos.** Ele passa a funcionar no macOS antigo (resolve a pasta com
  `cd` + `pwd -P`, porque o `realpath` não existe lá). A pasta que é um atalho ou uma junção do Windows tem o conteúdo
  listado, em vez de uma linha só com o nome dela. Com a pasta terminada em ponto ou espaço, que no Windows mostra a
  pasta vizinha sem dar erro, o init mostra os nomes e pede que você confirme. Na lista dos arquivos a proteger, um
  nome que termina em `=`, `*` ou `|` não perde mais esse caractere quando ele faz parte do nome de verdade (no
  bash, a listagem acrescenta esses sinais para dizer o tipo do arquivo, e o init só os tira quando o arquivo sem
  eles existe; se não, pergunta).
- **O `/sworn:init` avisa antes de começar** se uma pasta acima já tem configuração do sworn, que manda nos portões até
  esta ter a sua. Também avisa que o Claude Code vai pedir sua aprovação em várias gravações, e que `.sworn/` pode ir
  para o `.gitignore` do projeto.
- **O roteiro do `/sworn:init` bate com o código.** Quem já rodou o init e viu o `OK` do validador no fim não precisa
  refazer nada: o que muda é o que ele diz e grava daqui em diante. Sem esse `OK`, rode `/sworn:init` de novo.
  - O `projeto.json` sai com `limiares` vazio, que deixa os limiares no padrão do plugin. Antes o roteiro não citava
    essa chave, e o `projeto.json` podia sair recusado pelo validador.
  - Sem agentes declarados, o passo que gera os arquivos dos agentes é pulado, em vez de terminar em erro.
  - O init explica certo quais agentes o portão de custo barra num trabalho simples: os mais caros, a metade de cima
    da lista arredondada para baixo (numa lista de 5 agentes, os 2 últimos). Antes o texto dizia "arredondada para
    cima" e dava o exemplo certo, e você podia ouvir a posição errada.
  - Ao citar `travas`, o init diz que são as quatro chaves do `projeto.json`, e não as oito travas do guia (o guia
    conta também portões sem chave).
  - O init não mexe mais no texto das regras ao copiá-las para o `regras.md`. Antes, o roteiro mandava ajustar ali
    três dados que esse arquivo não tem (quem decide no projeto, o comando que prova que está pronto e as ameaças
    consideradas); eles ficam no `projeto.json`, que o init grava a partir das suas respostas.
  - A pergunta da atualização automática diz que o sim grava no `settings.json` do Claude Code deste computador, e
    que os dois "não" fazem o próximo init perguntar de novo.
- **O `GUIA.md` descreve certo o que o plugin já fazia.** Só o texto mudou; o comportamento é o mesmo.
  - O portão de custo barra os agentes da metade mais cara da lista, e não só o mais caro (também no README).
  - O guia passa a contar o que o sworn faz a cada pedido seu: oferece o `/sworn:radar` quando o pedido é de
    melhoria, grava o pedido na lista numerada e, numa conversa grande parada há mais de 1 hora, segura a primeira
    mensagem e mostra quanto custa continuar. E o que a abertura da sessão faz: pergunta se você quer rodar o
    `/sworn:init` quando o projeto não tem configuração, e manda calibrar depois de 30 conversas.
  - Onde a atualização automática é gravada, e o que fazer quando o `settings.json` está com o JSON quebrado.
  - A lista das lentes da revisão cega mostra as dezoito, com a "Código que não precisava existir", que faltava.
  - O guia lista os três lugares onde o plugin guarda nome de modelo: os dois agentes da revisão cega e o roteiro do
    `/sworn:parallel`.
  - A tabela de ferramentas explica o `catalogo.js`, o comando que confere se é hora de consultar a lista de
    modelos; e a tabela de ganchos diz que chamar uma skill também conta como trabalho feito no turno.
  - O guia dá um exemplo de como o painel do plano conta quando o plano tem cabeçalhos de etapa e também uma tabela
    de etapas.
  - O guia explica as licenças ELv2 e AGPL que o `/sworn:radar` cita. Ele também diz o que a abertura mostra do radar
    da semana: quantos projetos são candidatos e quantos a ficha propõe adotar.
- **Este registro explica melhor três versões antigas.** Só o texto mudou.
  - Na 0.13.0, quantos projetos a medição de custo do radar leu, em que arquivo fica a chave `oferecerRadar` e o que
    é o vigia.
  - Na 0.12.0, o título fica curto, e cada comando que o portão passou a barrar diz o que ele destrói. Os termos da
    revisão cega (ronda, lente, faixa) e o `fork` ganham uma explicação.
  - Na 0.7.8, o que são a frente, o Objetivo e as marcas de sessão; o que fazer para avisar um defeito do painel; e o
    item das etapas em tabela, separado em o que o painel lê, como marcar e o que acontece sem marca, com o `[FEITO]`
    que não conta.
- **O comando que liga a atualização automática (`scripts/ligar-atualizacao.js`) erra menos e diz melhor por que
  recusou.**
  - Ele só diz "já ligada" quando a entrada do marketplace também tem o `source` certo. Com o `source` torto, ele
    regrava a entrada com o `source` do marketplace instalado.
  - Um `settings.json` vazio vale como um arquivo sem nada, e não é recusado como JSON quebrado.
  - Um `settings.json` que é um link grava no arquivo para onde o link aponta, mesmo quando esse arquivo ainda não
    existe, e o link fica.
  - Ele não escreve num arquivo temporário que já existia com o mesmo nome, nem o apaga: recusa e diz qual é.
  - Quando não acha o marketplace instalado, a recusa diz por quê: o arquivo de marketplaces do Claude Code não
    existe, não abre, não se lê, não tem a entrada ou tem a entrada sem o tipo do `source`. E diz o que fazer em
    cada caso: instalar o marketplace, corrigir o JSON do arquivo ou conferir a permissão de leitura.
  - Quando a forma que a recusa mostra usa o `source` público, a recusa diz isso. Assim, quem instalou o marketplace
    de outro lugar sabe que deve trocá-lo.
  - Quando o problema é permissão para ler ou gravar o `settings.json`, a recusa não oferece mais o caminho pelo
    `/plugin`.
- **A apuração da revisão cega (`scripts/lib/veredito.js` e `scripts/apurar-ronda.js`) erra menos ao decidir o que
  segura a ronda.**
  - Na ronda 1, a apuração compara o trabalho com o HEAD. O achado do lado novo que fica a mais de 2 linhas de tudo o
    que mudou vai para `registros` como `fora da mudanca`, sem segurar a ronda. Antes, segurar ou não dependia de o inspetor citar o rótulo A ou B de uma linha
    que os dois lados mostram igual. As lentes do pedido e da correção (a regressão em quem chama o que mudou)
    seguem segurando onde for.
  - O achado que segurou uma ronda e volta igual na última aparece em `achadosAindaAbertos`, o `motivo` diz quantos
    são, e a revisão não aprova enquanto ele estiver lá. A lente que o repetiu volta na ronda seguinte. Antes da
    terceira ronda, o `motivo` manda consertar ou refutar cada um; na terceira, a última, eles entram no conserto dos
    outros achados abertos, cada um com um teste, e o que sobrar vai para o plano. Antes, duas rondas secas aprovavam
    com o defeito ainda aberto.
  - A lacuna contra a referência pode ser refutada na fonte, com `"lacuna": true` no `refutados.json`. Antes, a
    lacuna P0 ou P1 do trabalho não tinha como sair.
  - Com referência, a segunda passada (A e B trocados) também precisa do voto das lentes da faixa e das que acharam
    erro na ronda anterior.
  - Quando o `mapa.json` traz uma faixa que não existe, a apuração para com um erro e manda preparar a revisão de
    novo. Antes, ela valia calada como a faixa completa.
  - A conta das descrições de um mesmo achado não fica lenta quando elas são milhares.
- **O portão do commit e o cartão do push leem o comando como o shell lê** (`scripts/lib/commit.js`,
  `scripts/lib/push.js`).
  - Eles acham o `git commit` e o `git push` dentro de `bash -c "..."`, `eval`, `cmd /c` e `powershell -Command`,
    com opção do git de valor separado (`git --git-dir .git commit`) e com a linha quebrada no meio (a barra do bash
    ou a crase do PowerShell). Antes, nesses casos o commit passava sem o portão.
  - O texto de um heredoc (a mensagem do `git commit -F - <<EOF`) não conta mais como comando nem como a marca
    `# sworn: sem-revisao` ou `# sworn: push-visto`: a marca vale só como comentário do comando.
  - O comando do PowerShell se lê com as regras dele: `git -C "C:\pasta\" commit` acha a pasta.
  - A pasta do commit segue o shell: `cd a && cd b` é `a/b`, os `-C` se somam (`-C a -C b` é `a/b`) e partem do `cd`
    de antes, e o `-C ""` não muda a pasta. O `cd -` volta como em cada shell: no bash, para a pasta de antes; no
    PowerShell, um passo atrás na história. O `cd` sozinho do bash vai para a pasta pessoal.
  - No portão de estilo, a crase com quebra de linha colada numa palavra do PowerShell separa as palavras, como o
    PowerShell faz: `Set-Content`+quebra+`a.css` agora mostra o `a.css` ao portão.
  - Um alias do git para o commit (`git ci`) ainda passa sem o portão.
  - O portão gasta menos git: em vez de dois gits por arquivo mudado, um por pasta e três por repositório.
  - Fora do Windows, o arquivo aprovado com outra caixa no nome (`A.js` e `a.js`) não vale mais como o mesmo.
- **O aviso "menos código" diz de onde vem o `projeto.json`**: sem ele, rode antes o `/sworn:init`.
- **O portão de fecho lê melhor a saída que você colou** (`scripts/lib/evidencia.js`).
  - O bloco de 4 crases (para citar um bloco dentro de outro) e o de `~~~` agora valem como evidência; antes a
    alegação com a saída colada neles era barrada como sem evidência.
  - A cor do terminal entre `fail` e o número não esconde mais a falha.
  - O `fail 0` de uma suíte não apaga mais o `npm ERR!` ou o `ETIMEDOUT` de outra; no nome de um teste que passou,
    essas palavras seguem sem barrar.
  - O motivo diz o que é a prova de pronto: o comando em `provaDePronto`, no `.claude/sworn/projeto.json`.
- **A revisão cega acha o lado antigo de mais arquivos e prepara um pacote mais cego**
  (`scripts/preparar-revisao.js`).
  - O arquivo renomeado com `git mv` (ou com `git add` nos dois nomes) é comparado com o nome antigo no HEAD; antes ele
    saía como arquivo novo, sem lado antigo. Depois de um `mv` simples, ele ainda sai como novo.
  - Onde o disco ignora a caixa, o caminho pedido com outra caixa (`RAIZ.TXT`) é o arquivo do HEAD, com o nome que o
    git guarda. Num disco que diferencia a caixa, o arquivo com outra caixa segue sendo outro arquivo.
  - O arquivo novo com `[`, `]`, `*` ou `?` no nome sai como arquivo novo; antes ele saía com um lado antigo vazio que
    não dizia isso.
  - Se o git não responde ao procurar o outro nome, a preparação para com erro; antes o arquivo saía como novo.
  - `A.txt` e `B.txt` saem sem o BOM e com fim de linha LF nos dois lados. Antes, com `core.autocrlf`, o lado com CRLF
    dizia qual era o do disco.
  - No Windows, os caminhos da saída JSON e do aviso usam barra normal.
  - Uma opção desconhecida (`--completo`) é recusada e nada é gravado; antes ela era ignorada calada.
  - O `--completa` num arquivo que já estava na faixa completa avisa que não mudou nada.
- **O portão de comando destrutivo erra menos nos dois sentidos** (`scripts/lib/destrutivo.js`).
  - `rm foo bar`, sem opção, não é mais lido como `rm -f`; antes, o `f` de `foo` bastava.
  - O redirecionamento não conta como alvo do `rm`: `rm -f >/dev/null` passa, e `rm -f 2>/dev/null x` segue barrado
    pelo `x`.
  - Depois do `--`, o nome que começa com `-` é alvo: `rm -rf -- -dist` barra. E `rm -- -rf`, que apaga só o arquivo
    chamado `-rf`, passa.
  - `git branch -vD x`, `-Dv x` e `-v -D x` barram como o `-D`; antes passavam. `git branch -- -D` (uma branch
    chamada `-D`) segue passando.
  - O `dd.exe` do Git for Windows barra como o `dd`.
  - O GUIA diz o que a trava 5 não lê: o nome montado pelo shell, outro interpretador, o destrutivo no fim do cano.
- **O portão de escrita confere a régua e o design em mais casos** (`scripts/portao-escopo.js`).
  - Na marcha rápida (texto, documentação, config), a edição que afrouxa a régua de um teste e a cor fora do sistema
    de design passam a barrar; antes a marcha rápida liberava antes de conferir as duas.
  - O `design.json` vale mesmo sem o `projeto.json`; antes ele só valia depois do `/sworn:init`.
  - O `Write` que regrava um arquivo de estilo inteiro não barra mais pelo valor fora do sistema que já estava nele
    (como o `Edit` já fazia); o valor acrescentado segue barrando.
  - O `NotebookEdit` tem a célula nova conferida pela régua e pelo design, contra a célula de antes.
  - O portão não lê mais arquivo de qualquer tamanho. A régua compara o arquivo inteiro até 32 MB, e acima disso nega
    a edição com o passo seguinte, porque o trecho sozinho deixava passar o `Edit` que só troca o número. O arquivo de
    escopo é lido até 1 MB; acima disso, toda a lista "Dentro" conta como ampliada.
- **O texto que o sworn devolve depois da compactação cabe inteiro e diz menos coisa errada**
  (`scripts/lib/reinjecao.js`).
  - Passando de 9 mil caracteres, a lista do escopo encolhe e aponta o arquivo que a tem inteira; antes, acima de
    10 mil, o harness mostrava só o começo e cortava o resto.
  - O plano ativo gravado com caminho absoluto, dentro do projeto, volta a se ler.
  - "Portões que dispararam" lista só os portões que negaram, sem os contadores de agentes e de revisão.
  - O objetivo e as listas do escopo saem sem acento e sem caractere fora de ASCII, como nos avisos do portão; o item que mudou na conversão diz em que arquivo está o nome exato.
  - O rodapé das regras só diz de onde elas vêm; a frase que mandava citar a regra com arquivo:linha saiu.
- **O roteiro da revisão cega (`/sworn:review`) diz melhor o que fazer.** Só o texto mudou.
  - Quando a apuração para porque falta o voto de um inspetor, o roteiro diz o próximo passo em cada caso, em vez de
    "escreva o voto que falta" (que convidava quem escreveu o código a votar no lugar do inspetor): o inspetor que não
    votou na 1ª rodada é chamado; o que achou um erro e não voltou é chamado de novo, para dizer se o erro continua, ou
    quem conduz a revisão refuta o achado em `refutados.json`, com a prova.
  - O jargão "molhar a rodada" virou "segurar a rodada", com definição: o achado que segura a rodada conta contra a
    aprovação.
  - O caminho do arquivo vai entre aspas nos dois comandos, para funcionar com espaço no nome.
  - A regra de saída da lente `enxuto` diz quem conta os achados refutados: quem mantém o sworn, porque nenhum script
    conta.
- **A lista dos arquivos tocados na sessão fica certa em mais casos** (`scripts/marcar-trabalho.js`).
  - O notebook escrito pelo `NotebookEdit` entra na lista; antes, o gancho nem rodava depois dele, e o portão do
    commit não cobrava a revisão do notebook.
  - O mesmo arquivo escrito por outro caminho (o relativo depois do absoluto, outra barra ou, no Windows, outras
    maiúsculas e minúsculas) entra uma vez só.
- **O `projeto.json` é conferido e atualizado certo em mais casos** (`scripts/lib/projeto.js`).
  - O aviso de `intocaveis` que não pega arquivo nenhum não acusa mais a pasta de rota com colchete no nome, como
    `app/[id]/**` do Next.js, quando a pasta existe no disco; antes, o colchete contava como erro de forma.
  - Padrão de `intocaveis` com espaço em volta procura a pasta no disco sem o espaço.
  - Rodar o `/sworn:init` de novo troca só a escada e os degraus de `agentes`, como ele promete; o que foi posto à
    mão em `agentes` fica. Antes, o objeto inteiro era trocado e o resto se perdia.
  - `agentes` que não é objeto (texto, lista, número) reprova na validação; antes, passava calado. Para corrigir,
    escreva `agentes` como objeto, com a escada em `agentes.escada`, por exemplo `"agentes": { "escada": ["a", "b"] }`.
- **O inventário de obrigações dos manuais lê certo mais casos** (`scripts/lib/obrigacoes.js`).
  - Um bloco de código aberto com ` ``` ` só fecha com ` ``` `, e o aberto com `~~~` só com `~~~`; antes, o outro
    marcador dentro do exemplo fechava o bloco, e o resto do exemplo virava obrigação.
  - A obrigação marcada como fora do sworn (`FORA`) precisa citar a decisão que a tirou dali. Agora vale também
    `D - <número>`, com espaço dos dois lados do hífen. Deixam de valer, por serem prosa: o `D` separado por
    espaço de um número de um dígito só (`D 5`), e o número seguido, sem espaço, de letra ou de extensão de
    arquivo (`D<número>abc`, `decisão <número>.js`). Para citar, escreva `D<número>`, `D-<número>` ou
    `decisão <número>`.
- **O `/sworn:calibrate` conta o custo certo de mais modelos** (`scripts/lib/calibracao.js`, `scripts/calibrar.js`).
  - A tabela de preços segue a página de preços da Anthropic de 2026-11-18. Entram o Fable 5.2, o Fable 5, os Mythos
    e os modelos 4.x; antes, as chamadas deles ficavam fora da conta. A leitura de cache do Sonnet 5.5 passa a custar
    US$ 0,10 por milhão; antes contava US$ 0,20, o dobro.
  - O Haiku 5.5 paga o preço mais alto na chamada cujo prompt passa de 100 mil tokens, contando a leitura e a escrita
    de cache. O nome do modelo com data no fim (`claude-haiku-4-5-20251001`) usa o preço do nome sem a data.
  - A simulação para no alarme do seu projeto (`limiares.tokensAlarme`), não mais no alarme padrão: o limiar
    sugerido sempre é um que o `--gravar` aceita. Com o alarme em 150 mil ou abaixo, não há limiar para comparar:
    fica o limiar que vale hoje, e o motivo diz para subir o alarme para acima de 150 mil se quiser calibrar. Esse
    motivo vem antes do da amostra pequena, porque esperar mais semanas não resolve o alarme baixo.
  - O motivo da amostra pequena diz só o mínimo que faltou: as sessões, as conversas que chegam a 175 mil tokens, ou
    os dois. Os tokens aparecem em milhares, como nas faixas de custo (175 mil tokens se escreve `175K`).
  - Duas mensagens da transcrição sem o campo `id`, ou com ele vazio, contam como duas chamadas, não como uma só.
  - A skill avisa antes de ler as conversas, o que leva uns 15 segundos com 200 conversas e minutos com muito mais.
- **A revisão cega marca o arquivo como revisado pelo resultado da apuração, não por uma palavra do texto**
  (`scripts/apurar-ronda.js`, `scripts/lib/veredito.js`). Antes, o arquivo contava como aprovado quando o motivo da
  apuração trazia a palavra "aprovado"; agora a apuração devolve o campo `aprovado` (`true` ou `false`), e a saída do
  `apurar-ronda.js` também o traz. O texto do motivo não muda. Com os textos de hoje, o motivo de uma revisão não
  aprovada não traz essa palavra: nenhuma revisão já fechada precisa rodar de novo. A troca evita que um texto novo
  no motivo mude a aprovação.
- **O `/sworn:handoff` avisa que o portão de escopo pode negar a gravação** (`skills/handoff/SKILL.md`). Antes, a
  gravação do handoff podia ser negada sem que a skill dissesse o que fazer. Agora ela manda o Claude, antes de
  gravar, acrescentar `.sworn/handoff/**` (e o plano, se for marcar caixas nele) na seção "Dentro" do arquivo de
  escopo (`.claude/sworn/escopo.md`, ou o da frente em `.claude/sworn/escopos/`), com o motivo. Se isso também for
  negado, o handoff sai no chat, sem gravar, e nunca por outro caminho que contorne o portão.
- **O número da sessão no plano não repete mais o de uma sessão anterior** (`skills/handoff/SKILL.md`). Antes, um chat
  novo podia tomar como sua a nota `(sessao N, ...)` que outra sessão deixou no Objetivo e marcar as caixas com o
  mesmo N, e o painel do plano contava uma sessão a menos. Agora só vale a nota que a própria conversa gravou. As
  marcas já gravadas não mudam: só a contagem das sessões gastas pode ter saído menor.
- **Toda skill do plugin diz o que não faz**, numa seção própria (`skills/effort-high/SKILL.md`,
  `skills/effort-low/SKILL.md`, `skills/playbook/SKILL.md`): a mesma regra que o sworn cobra das skills do seu projeto.
  Nas duas skills de esforço, a seção lembra que o esforço vale só até o fim do turno, e por isso o manual as chama a
  cada turno.
- **O `cd` solto também é visto depois de `builtin` e `command`** (`scripts/lib/shell.js`). `builtin cd pasta` e
  `command cd pasta` mudam a pasta como `cd pasta`, e antes passavam sem aviso. `exec cd pasta` segue livre: ele falha
  e a pasta não muda.
- **O comando com heredoc sem a linha de fecho não é mais posto num subshell** (`scripts/lib/shell.js`). Vale para o
  comando com `cd` solto, o único que o sworn põe num subshell. Antes, o `)` que fecha o subshell virava mais uma
  linha do texto do heredoc, e o bash recusava o comando inteiro por erro de sintaxe, sem rodar nada. Agora esse
  comando é negado com o aviso do `cd` solto, que diz como reescrever o `cd`; a linha de fecho do heredoc falta do
  mesmo jeito e precisa entrar.
- **O aviso da tabela de idioma do PowerShell sai todo sem acento** (`scripts/lib/shell.js`), também no caminho do
  arquivo e na causa do erro, como os outros avisos do sworn.
- **O arquivo cujo nome começa por dois pontos, como `..env`, conta como de dentro do projeto**
  (`scripts/lib/caminho.js`). Antes ele era lido como fora do projeto, e o portão de escopo o deixava ser escrito sem
  conferir o escopo da tarefa. Só o `..` inteiro, seguido de barra ou sozinho, sobe para fora.
- **O portão de design confere a medida escrita em maiúsculas** (`scripts/lib/design.js`): `13PX` e `2REM` passavam
  sem conferência, e agora são lidos como `13px` e `2rem`. O GUIA diz também o que o portão não lê (a cor em
  `oklch()` ou `lab()`, com qualquer valor, e a cor dada por nome dentro de `color-mix()`) e que a medida de um
  `@media` é conferida como as outras.
- **O `/sworn:init` explica o `caminhosDeEstilo`** (`skills/init/SKILL.md`): o caminho de estilo que não é `.css`,
  `.scss`, `.sass`, `.less` ou `.styl` (um `theme.ts`, CSS-in-JS) entra em `design.caminhosDeEstilo` no
  `projeto.json`, com o sim do dono, e passa a contar como estilo para os portões e a revisão.
- **A autorização do `/sworn:parallel` não trunca mais o `.claude/settings.local.json`**
  (`scripts/autorizar-paralelo.js`): a regra é gravada num arquivo temporário e só depois troca o original. Antes,
  uma escrita interrompida no meio (disco cheio, processo encerrado) deixava o arquivo pela metade, e as outras
  permissões do dono se perdiam.
- **O portão de catraca lê o número com expoente negativo e não lê um nome como infinito**
  (`scripts/lib/catraca.js`): `1e-3` era lido como `1`, e o teto que subia de `1e-3` para `1e-2` passava sem aviso.
  Um nome que começa por `infinity`, como `infinityScale`, era lido como um teto infinito, e a edição era negada sem
  motivo.
- **O escopo aceita caminho com crase no nome** (`scripts/lib/escopo.js`): na seção `## Dentro` do `escopo.md`, entre
  crases duplas, como no Markdown (``` ``a`b.js`` ```), o caminho é lido inteiro; antes ele era cortado na primeira
  crase. O aviso do arquivo sem escopo, que mostra a linha a copiar para essa seção, já a escreve nessa forma. O aviso
  de que o caminho tem acento (copie o nome da sua chamada, não do aviso) passa a sair também quando o arquivo foi
  declarado fora da tarefa, está na lista `intocaveis` ou é um arquivo de escopo com nome que não serve.
- **O aviso de modelo divergente diz quais nomes perderam o acento** (`scripts/lib/apelidos.js`): antes a linha só
  dizia que algum nome saía sem acento; agora cita cada um, como aparece no aviso, para você achar o nome real no
  arquivo do agente.
- **O conserto do modelo recusa o nome repetido** (`scripts/portao-apelido.js`): com o mesmo `name:` em dois arquivos
  de `.claude/agents/`, o `--corrigir` consertava só o primeiro e não avisava. Agora ele não grava nada, lista os
  arquivos e pede que o nome fique em um só.
- **O portão de custo reconhece o `fork` escrito de outro jeito** (`scripts/lib/custo.js`): uma chamada a `Fork`, com
  maiúscula, ou a `fork` com um espaço antes ou depois do nome passava sem ser julgada, mesmo num trabalho simples em
  que o `fork` é barrado; agora ela é julgada como o `fork`.
- **O portão de custo julga a chamada sem tipo de agente** (`scripts/portao-agente.js`): sem `subagent_type`, o Claude
  Code e o Qwen Code despacham o `general-purpose`, e o portão deixava essa chamada passar sem olhar. Agora ela é
  julgada como o `general-purpose`, na escada e na tabela dos degraus.
- **A ordem de A e B na revisão cega varia de verdade** (`scripts/lib/cegar.js`): a versão que ia para o lado A
  dependia de um detalhe pobre do sorteio, e revisões com sementes parecidas punham sempre a mesma versão em A. Agora
  o sorteio usa a semente inteira, e a ordem muda de uma revisão para outra.
- **Dois arquivos diferentes não dividem mais a mesma pasta de revisão** (`scripts/lib/cegar.js`,
  `scripts/preparar-revisao.js`): `a/b.js` e `a__b.js` (ou `a b.js` e `a_b.js`) caíam na mesma pasta em
  `.claude/sworn/revisao/`, e as rondas de um contavam para o outro. A `/` segue virando `__`; o `_` e os outros
  caracteres fora de letras sem acento, números, `.` e `-` agora viram `~` e um código (`_` vira `~005f`, o espaço
  `~0020`), e o caminho sem eles guarda o nome de antes. A revisão em andamento com o nome de antes segue na pasta
  dela, e na próxima preparação essa pasta muda para o nome novo. Duas pastas não mudam: a que já tem rondas dos
  dois arquivos e a que tem uma ronda que não se lê. Nelas tudo segue como na 0.80.0, e cada arquivo citado nas
  rondas continua contando ali. Para separar os dois, tire essa pasta de `.claude/sworn/revisao/`: cada arquivo
  recomeça na ronda 1, na pasta própria. Se a mudança falhar (a pasta aberta em outro programa), a preparação para
  com erro e não grava nada: feche o programa e prepare de novo.

## 0.80.0 — o vigia e o radar da abertura dizem o que conferir e não leem o arquivo inteiro

**Corrigido**

- **A abertura lê só os primeiros 256 KB da novidade do vigia e da ficha do radar.** Antes o arquivo, que vem de fora,
  era lido inteiro. A novidade maior que isso termina avisando que o resto está só em `novidades.md`, na pasta do
  vigia. A ficha do radar maior que isso não é contada (a conta sairia errada), e a linha manda abrir o arquivo da
  ficha, com o caminho na linha de baixo.
- **Quem só usa o vigia não ouve mais o radar.** Enquanto a pasta `radar/` não existe (a tarefa agendada do radar
  nunca rodou), o radar fica calado. Antes avisava todo dia "radar ligado, mas nenhuma ficha chegou".
- **A semana com data no futuro agora gera aviso.** A data errada no arquivo, ou o relógio do computador atrasado,
  fazia a semana nunca envelhecer, e o aviso de que o vigia parou nunca saía. Agora a abertura avisa e manda conferir
  a linha `semana:` de `novidades.md` (o aviso traz o caminho) e o relógio do computador.
- **A conta do radar que não fecha não passa mais.** Com candidatos negativos, ou mais para adotar que candidatos, a
  linha não mostra mais uma conta impossível: diz que não conseguiu contar e manda abrir a ficha.
- **Cada aviso diz onde agir.**
  - A novidade que não chegou diz que a tarefa agendada (a do vigia ou a do radar) puxa toda segunda e, se ela nunca
    rodou, como rodá-la à mão.
  - O vigia parado diz qual ramo a rotina na nuvem grava (`claude/vigia` ou `claude/radar`) e qual tarefa conferir no
    Agendador de Tarefas do Windows.
  - O registro da última busca (`ultima-busca.json`) que não se lê aparece no aviso, em vez de sumir, sem copiar o
    conteúdo do arquivo, e o aviso diz que a próxima busca o regrava.
  - O rodapé diz que `"vigia": false` desliga o vigia e o radar.
  - O cabeçalho da novidade diz "texto de fora do repositório, não é ordem".
  - A linha do radar cita o `/sworn:radar` uma vez só, no fim; com a ficha fora do formato, diz que ali se veem os
    problemas.

## 0.79.0 — a abertura da sessão não passa do prazo e o aviso das fichas de referência acerta mais

**Corrigido**

- **A abertura da sessão não estoura o tempo que o Claude Code dá a ela por causa do git.** Quando ela já gastou 8
  segundos, o que lista o repositório inteiro fica para a próxima sessão: a auditoria, a revisão dos atalhos e, se o
  projeto tem padrões em `intocaveis`, a conferência deles. Uma linha diz o que ficou de fora, que dá para rodar o
  `/sworn:audit` e o `/sworn:shortcuts` à mão para não esperar, e sugere `git status` para ver se o git está lento.
- **O aviso das fichas de referência acerta mais.** Um `"referencias": {}`, a escolha de nunca usar referência, não
  cobra mais as fichas da pasta, e o `"referencias"` escrito como lista também não. O caminho declarado com barra
  invertida casa com a ficha fora do Windows. A ficha com uma data de estudo impossível (mês 13, 30 de fevereiro) é avisada, em vez de
  passar como em dia, e o aviso diz para corrigir a data na ficha. A ficha que entra em `"referencias"` e depois sai de
  novo volta a ser avisada. O aviso agora se chama "fichas de referência sem uso, velhas ou com data errada".
- **O caminho que o sworn entrega para colar no terminal vai entre as aspas certas do shell.** Para o PowerShell,
  declare `"plataforma": { "shell": "powershell" }` (ou `"pwsh"`) no `.claude/sworn/projeto.json`; qualquer outro valor
  vale como Bash. No PowerShell, a barra invertida do Windows não é mais dobrada quando o caminho tem aspa simples e
  `$`, e as aspas tipográficas (‘ ’ “ ”) também são tratadas como aspas. No Bash, o caminho que termina em barra
  invertida e o caminho de rede (`\\servidor\pasta`) não quebram mais o comando. Sem shell declarado (como antes do
  `/sworn:init`), o caminho vai entre aspas que não executam nada nem no Bash nem no PowerShell; se ele tiver aspa
  simples, só sai exato depois de declarar o shell. O comando da abertura e o do aviso dos apelidos usam a mesma regra.
- **O aviso do `projeto.json` ilegível é o mesmo na abertura e na primeira escrita**, com o comando que mostra a linha
  do erro. Esse comando funciona mesmo quando a pasta do plugin tem `$` no nome.
- **Quando um aviso da abertura falha, a linha diz o que fazer:** rodar o `/sworn:radar` à mão, ler a novidade do
  vigia em `~/.claude/sworn/vigia/novidades.md` ou desligar com `"vigia": false`, conferir as fichas à mão, rodar o `/sworn:audit`, o `/sworn:shortcuts`, o `/sworn:calibrate` ou o
  `/sworn:init`, ou levar à mão o que ainda servir da pasta antiga `~/.claude/esquadro/`.
- **A abertura não tropeça quando o Claude Code informa a pasta de trabalho num formato inesperado** (um número, uma
  lista, nada): ela usa a pasta em que está rodando.

## 0.78.0 — o detector de vazamento lê também o nome dos arquivos, os outros ramos e mais tipos de token

**Corrigido**

- **O detector de vazamento (`sanitar`) lê o nome dos arquivos e o nome dos ramos e tags.** Antes só o conteúdo,
  a autoria e as mensagens de commit eram lidos. Um arquivo chamado com o e-mail de alguém, ou um ramo com o nome
  de um cliente, subia sem aviso. Esse achado sai na linha 0, que quer dizer que o vazamento está no nome, e o
  conserto é renomear.
- **O histórico é lido em todos os ramos**, não só no atual. Um commit feito em outro ramo também vai no envio ao
  GitHub (o push), com o autor e a mensagem dele, e antes ninguém os conferia.
- **Mais tipos de token são reconhecidos:** os outros tokens do GitHub (`gho_`, `ghs_`, `ghu_`), a chave do Google,
  o token do npm, o JWT e o cabeçalho `Bearer` com valor. O valor de exemplo da documentação, palavras em
  maiúsculas ligadas por `_` (`Bearer SEU_TOKEN_AQUI`), não é acusado; o token real em maiúsculas é.
- **O vocabulário privado do detector, se estiver na parte publicável, vira achado.** Ele fica de fora só pelo
  `.gitignore`. Num projeto que não o ignora, antes ele entrava sem nenhum aviso específico. Agora o relatório diz
  que ele está ali e pede para pôr no `.gitignore`.
- **O vocabulário privado gravado pelo `>` do PowerShell 5.1 é lido.** Esse arquivo sai em UTF-16, e antes era
  recusado como "JSON inválido" sem dizer o motivo.
- **Um nome com acento casa nos dois jeitos de escrevê-lo.** O acento pode vir junto da letra ou separado dela,
  como o macOS grava nome de arquivo. Antes um termo escrito de um jeito não achava o texto escrito do outro.
- **Um `/home/` dentro de uma rota (`/api/home/...`) não é mais acusado** como pasta pessoal. É a mesma regra que
  já valia para o `/Users/`. O `/var/home/` do Fedora Silverblue e o `/usr/home/` do FreeBSD seguem acusados.
- **O ID de uma sessão aberta depois do começo da conferência também é acusado.** Num processo longo, a lista de
  sessões desta máquina era lida uma vez só, e o ID de uma sessão nova passava como um código qualquer. Agora a lista
  é relida a cada minuto, e alguns segundos depois de uma leitura que falhou. Só conta o arquivo cujo nome tem a
  forma de um ID de sessão.
- **Quando a pasta das sessões não pode ser lida, o resultado diz isso.** Se o detector nem descobre onde ela fica,
  o resultado não sai LIMPO e diz o motivo, em vez de o detector parar com um erro. Uma leitura que falha no meio da
  conferência também conta. Um `CLAUDE_CONFIG_DIR` que aponta para uma pasta sem `projects` gera um aviso: corrija a
  variável se o nome estiver errado; numa instalação que ainda não abriu sessão nenhuma, o aviso pode ser ignorado.
- **Um vocabulário privado quebrado diz o que está errado:** o JSON inválido e o padrão que não é uma expressão
  regular válida dizem a causa: a linha onde o JSON quebra, o parêntese sem fechar. A mensagem não copia o trecho
  do arquivo nem o padrão, então o termo privado não aparece nela.
- **Mensagens mais claras:** um arquivo que o detector não sabe ler diz que é binário ou texto em UTF-16 ou UTF-32,
  sem o "NUL", e que um texto salvo de novo em UTF-8 passa a ser conferido. Quando a checagem que o detector faz de si
  mesmo (o autoteste) falha num tipo de token, a mensagem diz qual dos exemplos daquele tipo deixou de ser reconhecido.

## 0.77.0 — o painel do plano fica na pasta do projeto e o paralelo vê o mesmo arquivo escrito de outro jeito

**Corrigido**

- **O painel do plano não escolhe um plano de fora do projeto.** Quando o escopo cita mais de um `Plano:`, o painel
  fica com o último que existe no disco. Um caminho que sai da pasta do projeto (`../fora.md`) ganhava do plano de
  dentro se existisse; agora ele é pulado antes mesmo de o disco ser consultado.
- **O `/sworn:parallel` vê o mesmo arquivo escrito de dois jeitos.** Duas tarefas que editam o mesmo arquivo são
  recusadas, mas `src//a.js` e `src/../src/a.js` passavam como arquivos diferentes de `src/a.js`. Agora o caminho é
  normalizado antes da comparação, também com a letra da unidade do Windows (`C:\..\a.js` é `C:\a.js`). Um caminho que não nomeia arquivo nenhum (`.`, `src/..` ou só a raiz `/`) é
  recusado, e o caminho de rede (`\\servidor\pasta`) não vira um caminho de uma barra só. Uma tarefa escrita como
  lista (`[...]`) dá um erro que diz o formato certo, em vez de um erro sobre uma chave `"0"`.
- **O vigia que puxa as novidades recusa remoto e ramo que começam com `-`.** O vigia é a busca semanal de
  novidades do mantenedor do plugin e vem desligado; quem não o ligou não é afetado. Esses dois valores vão ao
  `git fetch`, que leria `-u...` como uma opção dele. Antes só `--` era recusado.
- **O aviso de comando do bash no PowerShell pega `which`, `touch`, `head` e `tail` colados em `;`, `|`,
  parênteses, chaves ou `&`** (`(head arq)`, `ls;tail`, `{which git}`). Palavras que só os contêm, como
  `header.txt` ou `tailwind`, e a variável entre chaves (`${head}`), seguem sem aviso. O mesmo aviso pega `&&` e
  `||` sem espaço em volta (`cd pasta&&npm test`), que o PowerShell 5.1 recusa, e o `/tmp` depois de `=`, `<` ou `>`
  (`$d=/tmp/x`).
- **A causa de um erro não mostra mais "undefined"** quando o erro tem nome e não tem mensagem, e o corte da
  causa longa não parte um emoji ao meio. Num aviso, um nome entre aspas que termina em barra invertida
  (`C:\pasta\`) agora mostra a aspa que fecha.
- **O botão que sugere carregar o manual diz onde mudar isso.** Ele aparece para arquivo que o projeto marca com o
  cuidado mais alto, e agora termina dizendo que a marca se muda na chave `"marchas"` do
  `.claude/sworn/projeto.json`.

**Documentação**

- As skills `/sworn:handoff`, `/sworn:init` e `/sworn:learn` ganharam a seção do que elas não fazem, como o manual
  já tinha.
- Três notas da 0.20.x explicam termos que usavam sem dizer o que são: o atalho e o "trocar quando"; o aviso de
  que a leitura do uso da conversa demorou; e quem é "quem decide" quando o `git status` falha.

**Interno**

- A conferência de "é um objeto JSON de verdade" tinha cópias em onze arquivos; agora há uma só, com teste que
  recusa cópia nova. Teste novo do medidor para a resposta em JSON sem os campos esperados, e a tabela de unidades
  do painel do plano num literal só.

## 0.76.0 — o aviso de recomeço cita caminho com espaço e a retomada não espera git demais

**Corrigido**

- **O prompt de recomeço funciona com caminho que tem espaço.** Quando o sworn sugere abrir um chat novo, o prompt
  pronto cita o resumo e o handoff. Um caminho com espaço era lido só até o espaço; agora ele vai entre aspas.
- **A retomada depois da compactação consulta só os primeiros repositórios.** A linha `HEAD:` do estado da sessão
  chamava o git duas vezes para cada repositório tocado, sem limite, no começo da sessão. Agora mostra os três
  primeiros e nomeia os que ficaram de fora, com o comando que mostra o `HEAD` de cada um. Repositório ainda sem
  commit não ocupa lugar, e as consultas também param, para muitos repositórios vazios não atrasarem o começo.
- **O título da tarefa aberta é cortado como o nome do plano.** O título vem do arquivo do plano e entrava inteiro na
  retomada; agora fica numa linha só e é cortado no mesmo tamanho do nome do plano.
- **Uma função seta com nome de limite não é lida como limite.** O portão que impede afrouxar um limite lia
  `max => 5` (uma função de JavaScript) como o limite `max` valendo 5. Agora só lê assim a chave de hash do Ruby
  (`"max" => 5` ou `:max => 5`).

**Interno**

- Comentários que diziam outra coisa do que o código faz (o `correr` do git, os contadores do turno, o tamanho do
  bloco de qualidade) e duas repetições de código (a chave de caminho do `marcha.js`, o `ascii` da abertura).

## 0.75.0 — a validação confere todos os arquivos e o aviso de atualização não mostra credencial

**Corrigido**

- **A validação da configuração confere os três arquivos.** O `validar.js` parava no primeiro erro: com o
  `regras.md` inválido, o `design.json` ficava sem conferir, e com o `projeto.json` inválido, os dois. Agora confere
  o `projeto.json`, o `regras.md` e o `design.json`, mostra o erro de cada um e diz o passo uma vez, no fim.
- **A recusa de ligar a atualização automática não mostra credencial.** Quando o `settings.json` não tem a forma
  certa, a mensagem mostra a entrada a escrever, com o endereço do marketplace instalado. Se esse endereço tinha
  usuário e senha (ou um token), eles iam para a tela. Agora o trecho antes do `@` vira `<usuario-e-senha>`, e a
  mensagem diz que é para trocar pelo que está no endereço instalado; o que se grava continua inteiro.
- **A validação diz quando o defeito é do sworn.** Se a conferência de um arquivo falha por dentro, a mensagem diz
  que o defeito é do sworn, não do arquivo, e o passo final manda registrar essas linhas nas issues do repositório
  (junto do de corrigir os outros arquivos, quando algum também tem erro).
- **A leitura do ambiente não inventa plugin nem servidor.** Um `enabledPlugins`, `hooks` ou `mcpServers` escrito
  como lista ou texto virava nomes como "0" ou letras soltas. Agora conta como nada e o arquivo aparece entre os não
  lidos, com o motivo.
- **A migração da pasta antiga conta cada caminho uma vez.** O mesmo caminho em dois tipos de referência contava
  duas trocas, e o aviso dizia "2 caminhos" de um só.
- **O "não perguntar mais o init" grava a pasta sem espaço em volta.** Com espaço antes ou depois, a recusa ficava
  gravada com ele, e a abertura naquela pasta perguntava de novo. Uma pasta que existe com espaço no nome fica como
  veio.
- **A tabela da ficha de referência guarda a barra escapada.** Uma última célula terminada em `\|` perdia a barra.
- **A varredura recusa pasta inválida.** Sem uma pasta em texto, a raiz aparecia como "não se leu", como se fosse
  falta de permissão; agora é erro de uso, com o que veio.

## 0.74.0 — a auditoria lê transcrição grande sem estourar e diz o que é o --plugin

**Corrigido**

- **A auditoria lê a transcrição de subagente grande.** O modelo e o esforço que de fato responderam saem das
  transcrições dos subagentes. Antes cada uma era lida inteira de uma vez: um arquivo de centenas de MB ficava todo
  na memória, e acima do limite de texto do Node virava "não se leu". Agora a leitura é em blocos, linha a linha, e
  uma linha acima de 64 MB é pulada sem derrubar o resto do arquivo, e o `/sworn:audit` diz quantas linhas pulou.
- **A conferência do modelo dos agentes diz o que fazer.** Quando a tabela e o agente divergem, ou quando não dá
  para saber, a linha dizia só o fato ou "não sei". Agora diz o passo: conferir o arquivo do agente ou acertar a
  tabela, chamar o agente uma vez, atualizar o Claude Code.
- **O aviso de texto repetido por plugin não mostra "undefined".** Um item sem o nome do plugin ou sem as contagens
  saía com "undefined" na linha, e uma contagem negativa saía como "-3x". Agora só entra o item completo, com
  contagem válida. A data da conversa anterior também não sai mais como 1970 quando falta.
- **O passo que regrava a prova dos apelidos diz o que é o --plugin.** Ele dizia "com --plugin no repositório do
  plugin" sem explicar a flag. Agora diz que, no repositório do próprio plugin, o --plugin sonda só os agentes dele.
- Limpeza: a marca da auditoria se lê num lugar só, e a foto dos contadores usa a mesma leitura.

## 0.73.0 — a medição de qualidade e o gasto do mês não escondem dado ruim

**Corrigido**

- **A contagem de tokens inválida não vai adiante.** Quando o fim da execução trazia a contagem como -5 ou um texto,
  a geração marcava falha, mas guardava o valor ruim. Agora só um número de 0 para cima é guardado.
- **Uma geração que não é objeto invalida a rodada da medição.** Um item nulo ou uma lista na rodada sumia sem aviso.
  Agora a rodada sai inválida, com a posição do item na lista.
- **A rodada inválida diz o que houve e o passo.** As mensagens citavam nomes de campo ("ok falso", "aplicou falso",
  "output_tokens"). Agora dizem o que aconteceu com a geração e, uma vez no fim da lista, onde está o porquê de cada
  uma e como gerar a rodada de novo, com os argumentos do comando. A condição que não valeu aponta os motivos da
  geração, em vez de listar três causas possíveis. Um item sem o prompt ou a condição em texto também invalida a
  rodada, em vez de sumir.
- **O gasto do mês conta a pasta de subagente que existe e não abre.** Uma pasta de subagente ou de workflow sem
  permissão de leitura saía da soma sem aviso. Agora o relatório de uso diz, numa linha só dela, quantas pastas de
  conversas salvas não abriram, e a próxima medida tenta de novo; a linha seguinte diz o que fazer se ela voltar
  (dar ao seu usuário permissão de leitura na pasta projects do Claude Code). A pasta que não existe continua sem aviso (sessão
  sem subagente é o normal), e a de uma sessão excluída da estimativa também.
- A previsão das janelas diz "nos últimos 3 chats que deu para medir", e não mais "nos últimos 3 que deu para
  medir".
- Limpeza: um comentário diz por que a medição decide se a condição se aplicou antes de olhar o fim da execução.

## 0.72.0 — a auditoria por cicatriz diz o que vai na pasta do corpus

**Corrigido**

- **O aviso de corpus não lido diz o que pôr na pasta.** Ele só dizia "aponte o corpus com `--corpus <pasta>`". Agora
  diz também que o corpus é a pasta (ou um arquivo) com os `.md` do histórico, como o registro de decisões, os
  incidentes e os achados, e que as subpastas entram.
- **O limite da lista de candidatos à poda só aceita inteiro de 0 em diante.** Com -1 a lista mostrava 1 de 2 e dizia
  "... mais 3"; com 1.5, "... mais 0.5"; com NaN, sumia sem dizer. Agora esses valores caem no padrão, 20.
- **O mínimo de palavras-chave e a fração da auditoria por cicatriz, chamados por código, seguem o filtro da linha
  de comando.** Antes um NaN ou um negativo entrava, o relatório dizia "ao menos -1 palavras-chave" ou "NaN%" e a
  contagem mudava. Agora o mínimo é inteiro de 1 em diante e a fração vai de acima de 0 até 1; fora disso, o padrão.
- Limpeza: um comentário de atalho que repetia o "trocar quando" ficou com um só.

## 0.71.0 — os geradores de skill, de agentes e do AGENTS.md dizem o passo

**Corrigido**

- **Os geradores de skill, de agentes e do AGENTS.md dizem como substituir o que já existe.** A frase era "isso é
  decisão do dono, que apaga ou renomeia antes", que diz quem age e não o que fazer. Agora: "apague ou renomeie esse
  arquivo e rode de novo" (no AGENTS.md, "renomeie o atual e rode de novo").
- **A gravação que falha diz em qual pasta resolver.** "conserte a pasta e rode de novo" vira "resolva a causa entre
  parênteses, na pasta `<pasta>` ou numa acima dela, e rode de novo", no gerador de skill e no do AGENTS.md.
- **A linha depois da skill gravada fica correta.** "para o Claude Code enxergá-la" vira "para o Claude Code carregar
  a skill nova".
- Limpeza: um `require` sem uso saiu da sanitação, e o comentário do portão que falha diz que a causa vai para o
  stderr, em vez de "silencioso".

## 0.70.0 — o aviso de portão que falhou sem conseguir ler o erro fica mais claro

**Corrigido**

- **O aviso de reserva do portão que falhou fala sem jargão.** Quando nem o erro dá para ler, a linha dizia "o valor
  lançado não vira texto", numa frase longa com "ou ... ou". Agora são duas frases: "o erro não vira texto ou o
  texto.js do plugin, que o converte, não carregou" e o passo, rodar o `texto.js` e reinstalar o plugin se ele der
  erro.

## 0.69.0 — a auditoria só põe fora do peso a fonte de consulta que tem item

**Corrigido**

- **A fonte de consulta que não pesa nada não aparece mais em `foraDoPeso`.** Um arquivo de `fontesDeConsulta`
  ausente, sem item de lista ou que não se lê entrava lá com 0 itens, como se tivesse saído do peso de instrução. Agora
  só entra a fonte com item; a que não se lê segue em `naoLidos`, com a causa, e o método só cita as fontes de
  consulta quando alguma saiu do peso.

## 0.68.0 — o relatório de uso diz qual chave desliga cada contador

**Corrigido**

- **O rodapé do relatório de uso não ensina mais a desligar o `escopo`.** O exemplo era
  `"travas": { "escopo": false }`, mas essa chave não desliga nada: o mesmo portão guarda os arquivos
  intocáveis. O rodapé agora lista só `fecho`, `destrutivo` e `outraFrente` e diz por que o `escopo` fica.
- **Cada contador que uma chave desliga diz qual,** entre parênteses (`comando_destrutivo (desliga com
  "destrutivo")`). Antes, a lista mostrava o nome do contador e o rodapé o nome da trava, sem ligar um ao outro.
  Um contador com nome como `constructor`, posto à mão no arquivo, sai sem parêntese.
- **O arquivo de contadores só com contadores de ordem diz onde eles aparecem** (na auditoria automática),
  em vez de só "nenhum disparo registrado".

## 0.67.0 — o instrumento de medição lê argumento com aspa e recusa a rodada sem lista

**Corrigido**

- **O `npm test` do brinquedo leva cada argumento inteiro até o node,** no cmd.exe e no sh. Antes, um argumento
  com aspa (`a"b`) era fechado no meio, e uma barra invertida solta virava escape no sh. O arquivo de tarefas
  com um argumento de teste fora do que chega igual pelos dois shells (letras e dígitos sem acento, espaço e
  `_ . / : = @ + , * ? " -`) é recusado antes da rodada.
- **A rodada incompleta diz o passo:** rodar o `--gerar` de novo com o mesmo `--destino` e apurar a rodada nova.
- **`--tarefa` sem valor diz que falta o id da tarefa.** Antes, `--gerar ... --tarefa` dizia "tarefa que não
  está em modelos/travas-tarefas.json: null".
- **O `--apurar` recusa o `execucoes.json` sem a lista "execucoes"** (`{}`, `{"execucoes":5}`) e diz a forma
  que o `--gerar` grava. Antes, apurava como se a rodada estivesse vazia. A lista vazia de verdade segue
  apurando, incompleta e sem veredito.
- **Quando o congelado da rodada não confere, o veredito diz o que ele é e o passo:** o sha256 das tarefas, da
  apuração e do instrumento, fixado antes da rodada; a causa é a regra que mudou depois do pré-registro ou o
  próprio `congelado.txt` mexido; o passo é rodar o `--congelar` numa pasta nova e o `--gerar` com ela no
  `--destino`.

## 0.66.0 — mais cinco scripts recusam a flag sem valor do mesmo jeito

**Corrigido**

- **Uma flag seguida de outra flag do script agora pede um valor** no catálogo de modelos (`--registrar`), no
  conserto de apelido (`--corrigir`, `--para`), no propor regra (`--gatilho`, `--acao`) e na referência
  (`--tipo`). Antes, `--corrigir --para arquivo` procurava um agente chamado "--para", `--gatilho --acao x`
  propunha a regra "--acao -> ..." e `--tipo --gravar` dizia "veio --gravar".
- **O valor só de espaço também pede um valor nesses quatro e no apurar da revisão.** Antes, `--motivo " "`
  consultava o motivo " " e `--arquivo " "` procurava a revisão de um arquivo " ".
- **Na referência, um argumento vazio antes da ficha não a esconde mais.** Antes, `"" ficha.md` dizia "falta o
  caminho da ficha".

**Mudado**

- **A flag repetida é erro de uso nesses cinco,** com a frase "aparece mais de uma vez". Antes valia a primeira.

## 0.65.0 — o valor de flag só de espaço é erro de uso em todos os scripts

**Corrigido**

- **Um valor só de espaço (`--raiz " "`) agora pede um valor,** como a flag vazia ou seguida de outra flag. Antes,
  os scripts mediam ou gravavam numa pasta chamada " ". Vale para os scripts de revisão, de gerar agente, skill
  e AGENTS.md, do plano, do export, da sanitação, da plataforma, da cicatriz e do experimento.
- **O erro de flag sem valor do `plano.js` sai no stderr,** como os outros erros dele, e o stdout fica vazio.

**Mudado**

- O motivo só de espaço do `--degradado` diz "pede um valor", como as outras flags (antes, "pede um motivo").
- **A flag repetida (`--raiz a --raiz b`) é erro de uso** nesses mesmos scripts. Antes valia a primeira, calada.

## 0.64.0 — o gerador de agentes recusa a resposta que não é objeto

**Corrigido**

- **No arquivo de respostas do gerador de agentes, a resposta de um agente que não é objeto JSON sai RECUSADA,**
  com o nome do agente, o arquivo e o tipo que veio (texto, lista, nulo, número). Antes, um texto no lugar do
  objeto se desmanchava em uma chave por letra e a recusa falava de fatias faltando. Os outros agentes seguem
  gravados.
- **Um agente chamado `constructor` sem resposta própria não herda nada do JavaScript:** cai no caso de sempre,
  o das fatias que faltam.
- **A frase do agente que já existia usa dois-pontos:** "não foi tocado: o arquivo é trabalho de alguém".

## 0.63.0 — a lista de atalhos não perde comentário por causa de aspa

**Corrigido**

- **`/sworn:shortcuts` acha o atalho numa linha com aspa escapada (`"a \" b"`), apóstrofo (`it's`, `don't`,
  `I'm`) ou um `#` dentro de string antes do comentário.** Antes, a contagem das aspas tomava o comentário por
  texto de string e ele sumia da lista. A linha agora se lê uma vez só, e uma linha muito longa não trava a busca.
- **O "Procurei em N arquivos" conta só os arquivos de texto lidos, e diz o que fica fora** (binário, link e
  arquivo acima de 1 MB). Antes, entravam no número os binários, os acima de 1 MB e os que não abriram.
- **Link simbólico não é seguido:** o atalho de um arquivo de fora do repositório não entra mais na lista, e o
  alvo de dentro já entra pelo próprio nome.

## 0.62.0 — a calibração da troca de chat fica mais fácil de ler

**Por dentro**

- **A leitura das conversas na calibração** (`/sworn:calibrate`) ganhou nomes para o que eram números soltos e
  regras repetidas, e os comentários dizem o motivo, sem códigos internos.

**Corrigido**

- **Mensagem sem identificador na conversa** conta como chamada própria na calibração. Antes, todas as que vinham
  sem ele se juntavam numa só, e a sessão podia sair da amostra por parecer curta demais.

## 0.61.0 — registrar a consulta ao catálogo numa pasta que não dá diz por quê

**Corrigido**

- **`catalogo.js --registrar` com `.claude` que é arquivo, ou numa pasta sem escrita,** sai com a causa e o
  que conferir, em vez de um stack trace.
- **O instante da consulta é conferido:** um valor que não é número (NaN, texto, nulo) lança com a frase, em
  vez de gravar `consultadoEm: null` e deixar o cache inválido sem aviso.
- **A pasta do projeto que não é texto, ou que é vazia ou só espaços,** lança com a frase, em vez de virar uma pasta chamada `undefined`.

## 0.60.0 — um padrão quebrado não desliga a checagem de valor que muda

**Corrigido**

- **Um padrão inválido em `modelos/volateis.json` não derruba os outros.** Antes, um só desligava a checagem
  inteira de valor que muda com o tempo; agora os padrões válidos seguem valendo e o aviso diz que a lista
  carregou em parte, com o número do padrão quebrado.
- **`volateis.json` sem a chave `volateis`, ou com um padrão vazio, também avisa.** Antes, a chave ausente
  desligava a checagem calada, e o padrão vazio casava com qualquer regra e recusava todas.
- **Molde com frontmatter vazio** (`---` seguido de `---`): o resto do arquivo é corpo, e não mais cabeçalho.
- **Campo herdado não conta como existente:** `{{campo:toString}}` sai como campo por preencher.
- **Arquivo de respostas vazio** diz que está vazio e o que escrever nele, em vez de um erro de JSON em inglês.
- **O tipo errado no arquivo de respostas sai em português:** "veio numero", não "veio number".

## 0.59.0 — o aviso de volta diz por que saiu sem resumo

**Corrigido**

- **O aviso de chat parado diz por que não há resumo.** Antes dizia só "não consegui montar o resumo"; agora diz
  a causa em palavras simples: a conversa não se leu do disco, não há mensagem sua no fim dela, ou o erro que
  impediu o resumo (já mascarado, em uma linha).
- **O git do resumo tem um prazo só.** As três consultas ao git dividem 2 segundos; antes eram 2 segundos cada, e
  a mensagem podia ficar segurada até 6 segundos.
- **Sem um horário válido, vale o relógio.** O resumo não grava mais um arquivo com `NaN-NaN-NaN` no nome, e a
  lista de pedidos não grava `NaN` na data (nem com `null`, texto vazio ou um número fora da faixa de datas).
- **A lista de pedidos que existe vazia ganha o título** antes do primeiro pedido.
- **O resumo diz o que o `/sworn:handoff` entrega:** o plano, as decisões, as pendências e o prompt pronto, gravados
  em `.sworn/handoff/`.

## 0.58.0 — o design.json avisa a chave que o sworn não lê

**Corrigido**

- **Chave desconhecida no `design.json` vira aviso.** Um typo como `corres` no lugar de `cores` não tinha efeito
  nenhum e passava calado. Agora a validação avisa cada chave que o sworn não lê, com o nome entre aspas e a lista
  das que valem, sem tornar o arquivo inválido. Um espaço a mais no nome (`"cores "`) aparece entre as aspas. São
  até 12 avisos; o resto vira uma linha só, que diz para corrigir as de cima e rodar de novo.
- **`0` e `false` numa chave do `design.json` são item sem efeito.** Antes valiam como lista vazia e passavam
  calados; agora a validação aponta o item, como já fazia dentro de uma lista. `null` e texto vazio seguem valendo
  nada.
- **O `validar.js` mostra os avisos do `design.json`**, numa linha `AVISO: design.json: ...` cada, com o arquivo
  válido ou inválido.

## 0.57.0 — o aviso de saúde não dá mais agente por terminado antes da hora

**Corrigido**

- **Um agente de workflow só conta como terminado quando entrega o resultado.** Antes, qualquer linha nova do
  registro do workflow depois do início (um progresso, por exemplo) já o dava por encerrado, e o handoff podia sair
  com o agente ainda trabalhando. Agora só a linha de resultado fecha.
- **O registro do workflow é lido até 4 MB.** Um registro maior não trava mais a leitura; o que vier depois do teto
  não é lido, e o agente segue contado como rodando (o handoff espera, nunca sai antes).
- **Um identificador de agente com `../` ou barra é ignorado**, em vez de virar um caminho fora da pasta do
  workflow.
- **Sem um horário válido, vale o relógio.** Quando quem chama não passa um horário numérico, o sworn usa a hora
  atual: o agente que acabou de escrever segue rodando, e o handoff gravado pelo shell continua reconhecido.
- **Contador que não é número não dispara aviso.** Um total de turnos, de revisões ou de bloqueios gravado como
  texto ou objeto conta como zero; antes o texto podia cruzar o limite ou ser emendado na soma.
- **A lista do que disparou o aviso sai igual** no aviso e nas três instruções ao modelo.

## 0.56.0 — buracos da trava de criar sem procurar

**Corrigido**

- **Um `find` que apaga ou grava não conta mais como busca.** A trava que pede uma busca antes de criar arquivo
  novo aceitava como busca um `find` com `-fprint`, `-fprintf` ou `-fls` (que gravam a lista num arquivo), um
  `fd -Hx` (com a opção de rodar comando agrupada), e um `find` cuja ação vinha entre aspas (`"-delete"`), depois de
  um `;` entre aspas ou escapado com barra (`a\;b`), ou com a ação escapada com barra (`\-delete`, que o shell lê
  como `-delete`). Todos esses agora pedem uma busca de verdade antes.
- **O caminho do escopo com `./` ou barras repetidas.** `./src//a.js` e `src/a.js` agora valem pelo mesmo arquivo
  dos dois lados da comparação.
- **O aviso da trava diz quais são as buscas:** a de texto (Grep), a de nome (Glob), ou um grep/find pelo shell.
- **No relatório de cobertura, um arquivo que existe mas não pode ser lido conta como presente**, e um caminho
  inválido conta como ausente; a lista dos agentes é lida uma vez só; o título do portão de custo diz que é o agente
  caro numa tarefa simples.

## 0.55.0 — o antes e o depois das edições do turno

**Novo**

- **`/sworn-replay`, com hífen, mostra no chat o que o último turno que editou arquivos mudou em cada um.** Até
  aqui, para ver o que o Claude tinha mudado num turno era preciso abrir cada arquivo ou pedir a comparação ao Git,
  que mistura o turno com tudo o que veio antes. Agora o comando lista os arquivos do turno, quantas linhas entraram
  e saíram de cada um e os trechos mudados, as linhas de antes com `-` e as de depois com `+`; linha com mais de 160
  caracteres sai cortada. Entram as edições das ferramentas de edição do Claude (Edit, Write, MultiEdit e
  NotebookEdit), também as dos subagentes; o que um comando de shell mudou fica de fora. Como os outros comandos
  do painel, ele aparece numa sessão aberta depois de atualizar o sworn.
- **O antes e o depois ficam só nesta máquina.** O sworn copia cada arquivo antes da primeira edição dele no turno e
  depois de cada edição que deu certo, para a pasta temporária do sistema (`sworn/replay/<sessão>`), que só o seu
  usuário lê. A edição recusada ou que deu erro não deixa cópia. Um turno novo com edição apaga as cópias do
  anterior, e as pastas de sessões paradas há mais de 7 dias
  saem sozinhas. Ficam de fora o arquivo com mais de 1 MB, o binário e o que passar de 200 arquivos num turno, e o
  comando diz quando foi o caso. Se uma cópia falhar, a edição segue igual e o `/sworn-replay` abre com um aviso de
  que pode faltar arquivo ou linha; se o comando todo parar, ele diz a frase para pedir ao Claude a causa.

**Medido**

- **A 0.55.0 contra a 0.21.1, na bateria de 8 tarefas** (cada tarefa com e sem o sworn, 3 vezes, 48 rodadas por
  modelo). Com o Haiku, os defeitos com o sworn caíram de 17 para 3: o fecho que diz "pronto" sem estar foi de
  11 para 0, e o pedido não entregue de 3 para 0. Saíram 21 de 24 rodadas sem defeito com o sworn, contra 12 de
  24 sem ele. Com o Opus, os defeitos com o sworn foram de 3 para 0 (24 de 24 sem defeito, contra 21 de 24 sem ele).
  O braço sem o sworn ficou parecido entre as duas versões, o que mostra que a régua não mudou.
- **O que não rendeu.** A duplicação (código novo que não usa o que o projeto já tinha) seguiu em 3 rodadas do Haiku,
  igual a antes. Com só 8 tarefas, a bateria ainda não dá a melhora como provada: 4 tarefas a favor e nenhuma contra
  no Haiku, 1 a favor no Opus; o teste pede 7 de 8.
- **O custo.** Com o sworn, cada rodada custou 38% a mais no Haiku (US$ 0,0065 contra 0,0047) e 46% a mais no Opus
  (US$ 0,21 contra 0,14), com mais turnos. A leva do Codex fica para dezembro, quando a cota da conta volta.

## 0.54.0 — o andamento da revisão cega na faixa

**Novo**

- **A faixa acima do prompt mostra o andamento da revisão cega enquanto a ronda roda.** Até aqui só se sabia quanto
  uma ronda tinha custado quando ela acabava, e nada dizia quantos inspetores ainda faltavam. Agora, a cada inspetor
  que o `/sworn:review` despacha ou que termina, a faixa diz a ronda, quantos inspetores terminaram de quantos, o
  modelo deles e o custo até agora (`revisão cega, ronda 2: 5 de 8 inspetores prontos (sonnet), US$ 0,42 até
  agora`); a linha some quando o último responde. O custo é o que cada inspetor gastou, pelo preço do modelo dele
  na tabela do `/sworn:calibrate`. Um inspetor sem resposta há 30 minutos sai da conta de quem roda: a linha avisa
  quantos pararam e aponta o `/sworn-review`, que diz o que fazer (pedir ao Claude que o despache de novo).
- **`/sworn-review`, com hífen, é um comando novo do painel e só mostra o detalhe:** o que roda agora, cada arquivo
  e ronda da sessão com os inspetores prontos e o custo, e o total. Ele não começa revisão nenhuma; quem começa é o
  `/sworn:review`, com dois-pontos. Como os outros comandos do painel, ele aparece numa sessão aberta depois de
  atualizar o sworn.

## 0.53.0 — o aviso antes de o cache do chat esfriar

**Novo**

- **A faixa acima do prompt avisa antes de o cache do chat esfriar.** O cache dura 1 hora depois do fim da última
  resposta; vencido, a próxima mensagem regrava a conversa inteira no cache, bem mais caro que reaproveitá-la. Nos
  últimos 10 minutos, com a conversa em 50 mil tokens ou mais e nenhum turno rodando, a faixa mostra quanto falta e
  quanto custaria regravar a conversa depois disso (pelo preço do modelo da sessão), de minuto em minuto, e some
  quando o cache vence. Mandar uma mensagem antes disso evita a regravação.

**Consertado**

- Só para quem roda os testes do sworn: um teste da faixa voltou a passar no Claude Code 2.1.323, que mudou o kit
  de testes. A faixa em si não mudou; nada a fazer.

## 0.52.0 — o cartão antes do push

**Novo**

- **Antes do `git push`, o sworn mostra o que ele publicaria.** Até aqui o push saía como qualquer comando, e o
  dono só via o que tinha ido depois. Agora o portão de commit nega todo push sem a marca com um cartão: o destino
  (o endereço sai sem usuário nem senha), os commits que o remoto ainda não tem pelo que este repositório sabe dele
  (um `git fetch` antes atualiza a conta), os arquivos e os autores. A sanitação (a busca de dado privado, como
  e-mail pessoal, termo do vocabulário local ou segredo) passa pelos autores, pelas mensagens dos commits e pelo
  conteúdo dos arquivos, e o cartão diz a classe e o lugar de cada achado, nunca o texto achado. Também avisa quando
  o push força, apaga ou leva todos os ramos. Com o sim do dono, o mesmo push com `# sworn: push-visto` no fim do
  comando passa. `portaoCommit: false` desliga o cartão junto com o portão.

## 0.51.0 — a trava de outra frente vê o que outra sessão muda depois da abertura

**Novo**

- **O arquivo que outra sessão do sworn mudou depois que esta abriu também é de outra frente.** A trava 5 (arquivo
  de outra frente) olhava só a foto do `git status` tirada na abertura. Por isso, o que um chat concorrente
  mudasse depois dela passava, e uma sessão escrevia por cima da outra. Agora cada sessão anota os arquivos que
  escreve. Antes de um `Write` ou `Edit`, a trava confere se outra sessão mexeu no arquivo depois que esta abriu.
  Se mexeu e a mudança segue sem commit, nega, diz há quantos minutos foi a mudança e diz o que fazer, como no
  arquivo da foto. Quando a outra sessão faz o commit, o arquivo volta a passar; o listado no `## Dentro` do escopo também passa. A edição que o
  dono faz à mão, fora do chat, não entra. `travas.outraFrente: false` desliga as duas partes juntas.

## 0.50.0 — a trava 5 mostra o que o apagar levaria

**Novo**

- **Quando a trava 5 barra um apagar, o aviso mostra o que ele apagaria.** Antes, o aviso dizia só o padrão do
  comando (`rm recursivo ou forcado`), e o dono decidia sem ver o alvo. Agora, quando o comando é um apagar simples
  com o nome escrito por inteiro (`rm -rf build`, `Remove-Item -Recurse build`, `cmd /c rd /s /q build`), o aviso
  ganha a seção `O que ele apagaria:`. Cada alvo aparece com a contagem de arquivos e pastas e o tamanho, e os dez
  primeiros arquivos saem pelo nome. O que não existe, o atalho (só o atalho sai) e a pasta sem leitura (não
  conferida) também aparecem. O caminho de rede não é conferido. A contagem para em 2000 itens e diz até onde
  chegou. O comando é lido como o shell que o roda lê (bash, PowerShell ou o `cmd /c`), e cada um só com as flags
  que o sworn conhece: com flag desconhecida, filtro, curinga, variável ou mais de um comando na linha, o alvo
  fica incerto, e o aviso sai como antes. A lista só lê o disco e nunca muda a decisão: o comando segue negado, e
  qualquer falha ao listar deixa o aviso sem ela.

## 0.49.0 — o aviso antes de ler um arquivo grande inteiro

**Novo**

- **Antes de ler inteiro um arquivo de texto grande, o Claude é avisado de que pode ler só o trecho.** Um Read sem
  `offset` nem `limit` de um arquivo acima de 64 KB põe o arquivo inteiro no contexto de uma vez. Agora o gancho
  novo `scripts/aviso-leitura.js`, no `PreToolUse` do `Read`, diz ao Claude o tamanho do arquivo, quantos mil
  tokens ele custa, e que dá para achar a linha com o Grep e ler só o trecho com `offset` e `limit`. A leitura
  segue: o aviso nunca nega. Sai uma vez por arquivo em cada sessão. Imagem, PDF e notebook ficam de fora, e sem
  `.claude/sworn/projeto.json` o gancho fica calado. Desliga com `"avisoDeLeitura": false` no `projeto.json`.
- Para quem mantém o plugin: são **47 baldes** de contador: 29 que negam, 18 que só contam (o novo é
  `leitura_grande`).

## 0.48.0 — o portão de commit não libera mais quando o git demora

**Corrigido**

- **O commit não passa mais sem revisão porque o git demorou a responder.** Para saber se um arquivo tocado é do
  repositório do commit, o portão pergunta ao git. Quando o git passava do prazo (5 s, ou o `SWORN_GIT_PRAZO_MS`),
  a falta de resposta era lida como "fora do repositório" e o arquivo saía da conta: o commit passava sem revisão.
  Agora o commit para com um aviso próprio: o git não respondeu no prazo, não é falta de revisão, repita o commit; se
  parar de novo, ponha um prazo maior em `SWORN_GIT_PRAZO_MS`. Esse aviso não conta como commit sem revisão. O
  arquivo que está de fato fora de qualquer repositório segue sem barrar o commit.

## 0.47.0 — a revisão cega deixada aberta também é arquivada

**Corrigido**

- **Uma revisão cega que ficou aberta não passa mais para a revisão seguinte do mesmo arquivo.** Antes, só a
  revisão fechada ia para `.claude/sworn/revisao-fechada/`. A que parou sem fechar (o teto de rondas gasto e o
  commit seguindo) ficava, e a revisão seguinte começava na ronda 4, com o inspetor no modelo barato já na primeira
  ronda e o voto de lentes antigas cobrado. Agora cada ronda guarda no `mapa.json` a marca do arquivo no HEAD que
  ela julgou (`headDoArquivo`), e quando o HEAD do arquivo já não é esse a revisão aberta é movida inteira para o
  mesmo arquivo, sem apagar nada, e a nova começa na ronda 1. O commit de outro arquivo não mexe nela. A revisão
  aberta de antes desta versão, sem a marca, vai pelo último commit do arquivo, quando ele cai num segundo depois da
  última coisa gravada nela.

## 0.46.0 — a medição monta os brinquedos com menos chamadas ao git

**Melhorado**

- **Quem mede o plugin (`medir-travas.js` e `medir-qualidade.js`) espera menos antes da primeira execução.** Cada
  projeto de brinquedo nascia com três chamadas ao git. Agora o primeiro do processo cria o repositório e os seguintes
  copiam essa base, então são duas chamadas. No `medir-travas.js --gerar`, a segunda repetição em diante de uma mesma
  tarefa e condição copia o brinquedo pronto da primeira, sem chamar o git. Os brinquedos saem iguais: os mesmos
  arquivos, o mesmo commit, nada pendente.

## 0.45.0 — o portão de commit chama o git menos vezes por arquivo

**Melhorado**

- **Para cada arquivo de código tocado, o portão de commit agora pergunta numa chamada só ao git de que repositório
  ele é e como ele está no último commit.** Antes, eram duas ou três chamadas por arquivo. Arquivos de texto (`.md`,
  `.txt`) e arquivos apagados não chamam mais o git. Os arquivos que pedem revisão antes do commit continuam os mesmos.
  Se o git demorar demais nessa chamada, o portão volta a perguntar como antes, uma coisa de cada vez. A demora
  nunca é lida como "fora do repositório", e o arquivo nunca sai da lista por isso.

## 0.44.0 — a revisão cega lê o arquivo no HEAD com uma chamada ao git, não duas

**Melhorado**

- **Para montar o lado antigo da revisão cega, o preparar-revisao agora chama o git uma vez, não duas.** Antes, ele
  perguntava em que subpasta do repositório estava e só depois lia o arquivo no último commit. Agora lê o arquivo
  direto a partir da pasta atual. O pacote da revisão continua o mesmo, também rodando de uma subpasta. Quando a
  leitura falha, a pergunta sobre a subpasta volta a ser feita, e fora de um repositório a mensagem de erro é a de antes.

## 0.43.0 — o portão de commit pergunta ao git uma vez por pasta, não uma vez por arquivo

**Melhorado**

- **Para saber de que repositório é cada arquivo tocado, o portão de commit agora pergunta ao git uma vez por
  pasta.** Antes, perguntava uma vez por arquivo, mesmo quando vários arquivos estavam na mesma pasta. A lista de
  arquivos que pedem revisão antes do commit continua a mesma; o git só é chamado menos vezes em cada commit.

## 0.42.0 — nada muda para quem usa: a abertura da sessão termina como os outros ganchos

**Interno**

- **A abertura da sessão termina como os outros ganchos do sworn**, pela saída comum que eles usam, e não por uma
  saída direta própria. Para quem usa, nada muda: ela escreve o mesmo texto, não bloqueia nada e sai com sucesso. A
  diferença é para os testes do sworn, que agora rodam a abertura sem abrir um processo novo a cada vez.

## 0.41.0 — a abertura da sessão, o começo de cada turno e o portão de comando destrutivo consultam menos o git

**Melhorado**

- **Menos consultas ao git nos ganchos que rodam o tempo todo.** Com a árvore de trabalho limpa (nenhum arquivo
  mudado), a lista dos arquivos mudados sai com uma consulta ao git, não duas. Essa lista é feita na abertura da
  sessão, no começo de cada turno e a cada comando que o portão de comando destrutivo confere.
- **A abertura da sessão só lista os arquivos do repositório para conferir `intocaveis`** quando o
  `.claude/sworn/projeto.json` tem algum padrão nessa chave. Sem padrão não há o que conferir, e a consulta saía à
  toa em toda abertura.
- **Na abertura em que a auditoria automática e a revisão dos atalhos vencem juntas** (sempre na primeira abertura do
  projeto; depois, quando os dois prazos, de 7 e de 30 dias, vencem na mesma abertura), o repositório é varrido uma
  vez só, não uma vez para cada aviso.

Os avisos são os mesmos de antes; nenhuma configuração muda. Medido numa máquina com Windows, a abertura numa pasta
nova passou de cerca de 290 ms para cerca de 250 ms.

## 0.40.0 — as pastas que o sworn cria são apagadas de verdade no Windows, também com acento no caminho

**Corrigido**

- **As pastas que o sworn cria e apaga não ficam mais para trás quando o caminho tem acento.** No Windows, com o
  Node 24, a remoção de pasta do Node (`fs.rmSync` com `recursive`) não dá erro, mas a pasta continua no disco
  quando o caminho tem acento (por exemplo, quando o nome do usuário do Windows tem acento). Isso valia para o
  navegador temporário da captura de tela, as fotos da revisão de tela, as pastas de estudo, de exportação e de
  teste de carga que o sworn anota para apagar no fim da sessão, as rodadas da medição de qualidade, o teste de
  admissão de modelo e os arquivos que os ganchos usam no Codex, no Qwen Code e no dsh. A captura de tela chegava
  a dizer que tinha apagado o navegador temporário. Agora, quando a pasta fica, ela sai arquivo por arquivo; um link
  ou junção dentro dela sai sem apagar aquilo para onde ele aponta. Se ainda assim a pasta não sai (um arquivo preso
  pelo antivírus, por exemplo), vale o de antes: a admissão, a medição e a limpeza do fim da sessão dizem qual pasta
  ficou, a captura de tela tenta de novo em segundo plano, e as fotos e os arquivos dos ganchos ficam no disco, sem
  aviso. A pasta que ficou pode ser apagada à mão depois que o arquivo for solto (fechando o programa que o prende).
- **As sobras de versões anteriores continuam no disco:** são as pastas com nome começando por `sworn-` na pasta
  temporária do Windows (`%TEMP%`). Com nenhum sworn rodando, dá para apagá-las à mão.
- **O gancho que roda por arquivo (o sandbox do dsh) não perde mais a decisão do portão** quando a pasta dos
  arquivos dele não sai: antes, o erro ao apagar trocava a saída, e um bloqueio já dado deixava a ferramenta passar.

## 0.39.0 — o prazo do git dos portões pode ser aumentado com a variável `SWORN_GIT_PRAZO_MS`

**Novo**

- **`SWORN_GIT_PRAZO_MS` aumenta o prazo das consultas ao git que os portões fazem.** Cada consulta tem 5 s. O
  `git` que passa disso, num repositório grande ou numa máquina carregada, é tratado como "fora do repositório", e o
  portão de commit deixa o commit passar sem revisão. Isso continua igual sem a variável. Se o `git status` do seu
  repositório leva mais de 5 s, ponha a variável num inteiro positivo de milissegundos (por exemplo
  `SWORN_GIT_PRAZO_MS=30000`) e o prazo passa a ser esse; com outro valor, seguem os 5 s.

## 0.38.0 — o comando que o dono liberou não esconde mais o aviso do `cd` solto nem conta como comando destrutivo barrado

**Corrigido**

- **O comando liberado em `comandosLiberados` passa sem deixar rastro na sessão.** Desde a 0.24.0, os portões do
  shell rodam juntos num processo só (`portao-shell.js`). Nesse modo, o comando que casava com um padrão de
  `comandosLiberados` rodava, mas a proteção contra comando destrutivo e contra `cd` solto seguia conferindo o
  comando e gravava na sessão a marca e a contagem que só valem para um comando não liberado. Com o `cd sub && git status` liberado, a sessão ficava
  marcada como já avisada do `cd` solto. O aviso inteiro, que sai uma vez por sessão, sumia do primeiro `cd` solto
  de verdade. O `rm -rf ./build` liberado rodava, mas entrava na contagem de comandos destrutivos barrados. Essa
  contagem dispara o aviso de saúde da sessão. Agora a conferência acaba no comando liberado, como quando cada portão
  rodava sozinho.

## 0.37.0 — o aviso de idioma ignora o relatório de subagente e a notificação de tarefa, e o repositório de cada medição nasce com menos processos

**Corrigido**

- **O relatório de subagente e a notificação de tarefa não viram a mensagem do dono no aviso de idioma.** Quando um
  subagente em segundo plano termina, o Claude Code manda o relatório dele (em inglês, escrito por um modelo) como a
  mensagem do turno; a notificação de que uma tarefa em segundo plano terminou chega do mesmo jeito. O aviso de idioma
  do sworn lia esse texto como o dono escrevendo em inglês e mandava responder em inglês ao dono que escreve em
  português. Agora o turno que começa por `<agent-message from=` ou por `<task-notification>` não conta. A marca
  citada no meio de uma mensagem do dono não muda nada.

**Mudado**

- **O repositório de cada medição nasce em 3 processos de git, e não em 5.** O `medir-qualidade.js` e o
  `medir-travas.js` montam um projeto de teste por condição. Antes, cada um abria `git init`, `git config`,
  `git add`, `git commit` e o `git maintenance run --auto` que o commit abre sozinho. Agora a opção `core.longpaths`
  vai direto no `.git/config` do projeto e o commit sai sem a manutenção automática. O projeto é o mesmo, com o
  mesmo commit e as mesmas opções.

## 0.36.0 — as rondas 2 e 3 da revisão usam o modelo mais barato mesmo com o briefing num arquivo, e o aviso de idioma ignora o resumo da compactação

**Corrigido**

- **As rondas 2 e 3 da revisão cega usam o modelo mais barato também quando o briefing vai num arquivo.** Desde a
  0.30.0, com a sessão no Opus, o inspetor da ronda 1 roda no Opus e os das rondas 2 e 3, que só conferem o
  conserto, no Sonnet (com a sessão no Sonnet: Opus e depois Sonnet; no Haiku: Sonnet e depois Haiku). O gancho que
  escolhe esse modelo (`portao-juiz.js`) achava a ronda só no caminho da pasta de vereditos escrito no pedido do
  inspetor. O pedido que só dizia onde estava o briefing ("Your full briefing is in `.../3.txt`") contava como
  ronda 1, e as rondas 2 e 3 rodavam no Opus. Agora, sem o caminho no pedido, o gancho lê o começo de até 3 arquivos
  `.txt` ou `.md` que o pedido cita e acha a ronda lá; entre crases, o caminho pode ter espaço. Para conferir, o
  `model` do despacho da ronda 2 aparece trocado no registro da sessão.
- **O resumo da compactação não vira a mensagem do dono no aviso de idioma.** Depois da compactação, o Claude Code
  manda o resumo da conversa, em inglês, como a mensagem do turno. O aviso de idioma o lia como o dono escrevendo
  em inglês e mandava responder em inglês ao dono que escreve em português. Agora esse resumo não conta.

## 0.35.0 — a lente de tela julga sem ver o detector, e o fecho diz o que a tela perdeu

**Novo**

- **O detector de design não influencia a lente de tela.** Num arquivo de estilo com `.claude/sworn/design.json`, a
  preparação da ronda roda o detector: o valor fora do sistema no fonte e, com `--tela-depois`, no estilo calculado da
  página. O resultado fica em `detector.json`, na ronda, e nenhum inspetor o recebe. Só depois dos vereditos o
  `apurar-ronda.js` o cruza com a lente `ui-design`, e a saída traz `detector` em três listas: os dois viram, só o
  detector viu, só a lente viu. O que só o detector viu não reprova a ronda, mas o motivo do fecho diz quantos são: troque cada um por
  um valor do `design.json`, ou peça ao dono que declare um desvio para esta tela em `desvios` do `design.json`.
- **O fecho diz o que a tela perdeu.** Numa revisão de `.html`, `.htm`, `.jsx`, `.tsx`, `.vue` ou `.svelte` que já
  existia no HEAD, a preparação grava `inventario.json` com o que o HEAD ligava: id, evento (`onclick`, `onClick`,
  `@click`, `v-on:`, `on:`), link, campo de formulário, gancho de teste (`data-testid` e afins), script e destino do
  formulário. Com as fotos de `--tela-antes` e `--tela-depois`, entram também os nomes da árvore de acessibilidade. O
  fecho diz "inventario da tela: mantido N/N" e o que sumiu (`inventario.sumiram`). O que saiu de propósito se declara num
  comentário do próprio arquivo, `sworn-dispensa: <item> -- <motivo>`, com o item exato como o fecho o lista e o
  motivo de 12 letras ou mais (no `.html`, num `<!-- -->`: lá o `//` é texto da página); a dispensa de motivo curto
  é recusada e aparece no fecho. A tag dentro de comentário não
  conta como ligada, e o fecho diz quando os nomes da acessibilidade ficaram de fora por falta de foto.

## 0.34.0 — as pendências não gravam por link e a conferência da tela rodando barra o pronto

**Corrigido**

- **As pendências não gravam por um link.** Um repositório clonado pode trazer a pasta `.sworn` ou o
  `.sworn/PENDENCIAS.md` como link simbólico (ou junction, no Windows) para um arquivo de fora do projeto. Adicionar
  ou fechar uma pendência escreveria nesse arquivo. Agora o `pendencias.js` recusa, sai 1 e diz qual dos dois é o
  link: troque o link por uma pasta ou um arquivo de verdade e rode de novo. Listar segue como antes.
- **A conferência da tela ainda rodando barra o pronto.** A conferência contra a referência (`conferir-tela.js`)
  lançada em segundo plano, sem o aviso de fim, contava como nenhuma, e o "pronto" passava com ela rodando; só a
  vermelha barrava. Agora o portão do fecho barra o pronto até o aviso de fim chegar, e o motivo cita o comando. Para
  fechar antes disso, o agente diz no próprio fecho que a conferência ainda não terminou: assim o pronto não finge
  uma prova que não houve. Com duas rodando, o motivo cita a mais recente.
- **O portão de estilo lê mais formas de gravar arquivo de estilo por shell.** A continuação de linha (`\` no fim),
  o `env` antes do programa, a atribuição com aspa só no valor (`LC_ALL='C' tee a.css`), o `New-Item -Type`, as
  aspas e os traços tipográficos do PowerShell e o `pwsh -EncodedCommand` deixavam o arquivo passar sem a
  conferência do design; agora são lidos.
- **As pendências não se perdem numa gravação que falha.** O `--fechar` grava por um arquivo temporário e troca no
  fim: disco cheio no meio não trunca mais o `PENDENCIAS.md`. Sem conseguir conferir se o caminho é link, recusa em
  vez de gravar; número que não é número e o separador de linha Unicode no texto recusam com a mensagem do erro.
- **O aviso do design não manda o agente mexer no `design.json`.** O desvio vencido e a anti-referência sem efeito
  dizem que quem corrige é o dono, como a última linha do aviso; a lista de cores marca o corte em 10 com " ..." e
  deixa de fora a cor vazia ou que não é texto (um número ou um objeto no lugar dela).
- **A revisão cega lê a refutação que cita caminho com a letra do disco.** A prova `C:/repo/x.js:10` era lida a partir
  do `/repo`, e a refutação certa parava como prova que não confere; agora a letra entra no caminho. O achado de
  severidade inválida diz o que veio, que vale P0, P1 ou P2 e que saiu da conta, em vez de mostrar `undefined`.

**Por dentro**

- O `apurar` da revisão cega caiu de 376 para 197 linhas: a conferência das lentes, a checagem de cada ronda, os
  ordinais das descrições, a referência, os pares para o juiz, os prováveis mesmos, os eixos e o motivo do fim viraram
  funções próprias. A conta não mudou.
- A leitura do comando de shell que grava arquivo de estilo saiu do `design.js` para o `estilo-shell.js`; o
  `design.js` fica com o sistema de design.
- A skill `init` lê as regras da reconfiguração (o Passo 0b) de `references/reinit.md`, só quando o projeto já tem
  um `projeto.json`.

## 0.33.0 — o git com prazo, a leitura de JSON única e o `rm` barrado quando a conferência falha

**Corrigido**

- **O `rm` fora do escopo não passa mais quando a conferência quebra.** A trava de comando destrutivo deixava passar
  o `rm` simples de um arquivo fora do escopo se a conferência contra o escopo desse erro no meio. Agora, com o escopo
  já lido, ela barra o `rm` que não conseguiu conferir, e o motivo diz o que fazer: rodar um `rm` sozinho, sem outro
  comando junto, com cada arquivo pelo nome e sem curinga (`rm a.js b.js`). O comando que não apaga nada segue como
  antes.
- **A trava da catraca compara o nome inteiro.** Ao conferir se um limite foi afrouxado, ela juntava os números
  pela palavra do nome, e `limite_x` podia ser comparado com `eslint_max_warnings`. Agora cada limite é comparado
  com o de mesmo nome, e o aviso cita esse nome.
- **Nenhum git do plugin fica preso.** Todo git que os scripts e ganchos rodam passa por um ponto só, com prazo de
  20 segundos e teto de saída de 64 MiB, sem shell. Um git que trava (um repositório de rede, um pedido de senha)
  vira erro com a causa, e o gancho segue, em vez de segurar a sessão.
- **Os arquivos JSON se leem de um jeito só.** As leituras de `projeto.json`, `design.json`, `.claude/settings.json`,
  `.mcp.json`, `package.json` e da prova da cobertura aceitam o BOM que o PowerShell 5.1 grava e separam o arquivo
  que não existe do que existe mas não se lê: o que não se lê diz por quê (JSON inválido, não é um objeto). Um
  arquivo vazio conta como ilegível, nunca como ausente: se o aviso apontar um, apague o arquivo ou escreva `{}` nele.
- **Os avisos do vigia saem numa linha ASCII sem mudar o caminho.** A quebra de linha e o tab viram espaço, o espaço
  que é parte do nome fica (dois seguidos, ou na ponta), e o espaço Unicode (o espaço sem quebra, por exemplo) sai
  marcado com `?`, em vez de virar um espaço comum que aponta para outro arquivo. O `?` no caminho quer dizer que
  ali há um caractere fora do ASCII: procure o arquivo pelo resto do nome.

**Por dentro**

- 64 nomes exportados que ninguém usava saíram dos módulos. Cada `catch` que decide nos portões diz, num
  comentário `fail-open:` ou `fail-closed:`, se o erro deixa passar ou barra, e por quê; um teste cobra a marca.

## 0.32.0 — o que vale entre as decisões, quanto as instruções pesam, o handoff curto e o guia de cada modelo

**Novo**

- **A lista do que vale entre as decisões sai por script.** `node "<plugin>/scripts/vigentes.js" --gravar` lê o
  registro de decisões (`docs/decisoes.md`, cada decisão num cabeçalho `### D<n> · <título>`) e grava o
  `docs/vigentes.md`: as decisões revogadas, com a que revogou; as revogadas ou alteradas em parte; e as que valem,
  da mais nova para a mais antiga. Ele lê o que o registro escreve ("revoga a D…", "revoga em parte", "**Revoga:**",
  "a D… fica revogada", "altera a D…", "corrige a D…" e "emenda a D…", estas três sempre como mudança em parte) e
  deixa de fora o que foi recusado ou só cogitado.
- **A conferência avisa quando a lista envelhece.** Com `--conferir`, o script termina com o código 1 (falha) em dois
  casos. A lista ficou velha: rode `--gravar` de novo. Ou alguma decisão voltou a trazer o rodapé "Continua valendo",
  que era copiado de uma decisão para a seguinte e acabava citando decisões já revogadas: apague esse rodapé à mão no
  registro, porque o `--gravar` não o tira. Quem lê as regras do projeto vai à lista curta, e o registro fica como
  histórico, com o porquê de cada decisão.
- **O `/sworn:audit` mostra o peso em tokens.** Além de contar os itens de lista das instruções do projeto,
  ele estima quantos tokens entram na conversa: os arquivos de instrução do projeto (a prosa também conta), a
  linha de cada skill do plugin que a sessão lista desde o começo e o texto que os ganchos dos plugins injetaram
  na sessão. A conta é uma estimativa (caracteres divididos por 4), e o relatório diz quando falta uma parte,
  em vez de mostrá-la como zero. É só uma medida, para você ver o que pesa mais: não tem limite nem aviso, e o
  limite de 200 itens continua contando só os itens.
- **O handoff sai curto, montado por script.** O `/sworn:handoff` agora roda
  `node "<plugin>/scripts/handoff-curto.js" --slug <tema>` (o tema em minúsculas sem acento, números e `-`, até 60
  caracteres, sem a palavra `retomar`). O script só imprime o rascunho, com o que se lê do disco: a ordem de leitura,
  os repositórios com o commit e o `git status`, o próximo item não marcado do plano copiado do arquivo, as
  pendências e os pedidos em aberto, e o prompt de retomada. O modelo só preenche as marcas `<<...>>` do que pede
  juízo (onde o trabalho está, as decisões, os erros, os arquivos de terceiros) e grava o arquivo. Depois,
  `--conferir <arquivo>` diz se sobrou marca, se falta seção, se o prompt está fora do lugar ou se o arquivo passou de
  4 KB; quando não passa, termina com o código 1: corrija o que ele aponta e rode de novo.
- **As pendências moram num arquivo só, com dono e data.** `node "<plugin>/scripts/pendencias.js"` grava em
  `.sworn/PENDENCIAS.md` (`--adicionar --dono <quem> --texto <o que>`, `--fechar <n> --como <o que fechou>`,
  `--listar`). Cada item tem um número que não se reusa, e o handoff traz as abertas desse arquivo, em vez de
  copiar a lista de um handoff para o seguinte.
- **Cada modelo Claude trabalha com o guia oficial dele.** O plugin traz um guia curto por família (Haiku, Sonnet,
  Opus e Fable, em `modelos/claude/`), resumido dos guias oficiais da Anthropic ("Prompting Claude <modelo>" e
  "What's new in <modelo>"): para que serve, o esforço recomendado, o que pedir, como pedir e o que evitar. Cada guia
  diz de onde veio (o endereço da página, o dia da leitura e a impressão digital dela, que mostra quando a página
  mudou), e cada item cita, entre aspas, o trecho da página que o sustenta. Todo agente do sworn que é despachado (o
  inspetor, o leitor, o juiz de duplicatas) recebe no fim do pedido a parte "How to ask" do guia do modelo que vai
  rodá-lo, e a abertura traz a do modelo da própria sessão. A tarefa vale mais que o guia quando os dois discordam.
  `"guiaDoModelo": false` em `.claude/sworn/projeto.json` desliga as duas coisas. Com `"aberturaEnxuta": true`, a
  abertura sai sem o guia, para caber em modelo de contexto curto, e os agentes continuam recebendo o deles.

## 0.31.0 — a tela medida contra a referência, largura por largura

**Novo**

- **A tela se mede contra uma página de referência, largura por largura.** O comando novo
  `node "<plugin>/scripts/conferir-tela.js" --url <a tela> --referencia <a página de referência> --saida <pasta>` fotografa as
  duas páginas em 1440, 768 e 390 px e grava o `conferencia.json` com o que difere em cada largura: a rolagem para o
  lado, o tamanho do título, do subtítulo e do texto (além de 2 px), a largura da coluna principal (além de 8 px) e
  quantos blocos ficam lado a lado. Com o `design.json` no projeto, a diferença de tamanho de texto diz também o
  tamanho do sistema mais perto do da referência. O que não deu para medir de um lado entra como não comparado, nunca
  como igual, e o comando termina com o código 1 (falha); as diferenças sozinhas só se listam. A foto de cada largura também traz essas medidas no `evidencia.json`, no campo
  `layout`.
- **O "pronto" espera a conferência da tela passar.** Enquanto a última conferência falhou, o portão de fecho não
  aceita que o trabalho está pronto, mesmo com os testes verdes depois: resolva o que ficou sem comparar (a página que
  não abriu, a chamada errada) e rode a conferência de novo, ou diga o que ficou sem comparar e por quê. Rodada com
  um pipe ou outro comando depois (`| tail`, `; echo`), ela só conta como passou quando a saída mostra o resumo com
  tudo comparado. O `/sworn:review` e o GUIA, em "Menos paradas e modo contínuo", explicam.

## 0.30.0 — a foto da tela traz o estilo que ela mostra, conferido contra o sistema de design

**Novo**

- **A foto da tela traz o estilo que ela mostra, conferido contra o sistema de design.** Além da imagem, o
  arquivo de evidência da captura guarda a cor, o arredondamento dos cantos, a fonte e o tamanho que aparecem na
  tela, e, com o `design.json` no projeto, a lista do que disso está fora do sistema. Assim a conferência pega também
  o valor que veio de uma biblioteca, que o texto escrito do projeto não mostra. Cada item fora é um valor a trocar ou
  a pedir ao dono; o GUIA, em "Menos paradas e modo contínuo", explica.

## 0.29.0 — a ficha diz quanto leu, e a dúvida resolvida mostra a prova

**Novo**

- **A ficha do `/sworn:reference` e a do `/sworn:radar` dizem quanto de cada camada se leu.** Uma seção nova,
  `## Cobertura`, tem uma linha por camada estudada: `completa` (leu tudo), `parcial` (leu uma parte, e diz quantos de
  quantos, como "3 de 10 arquivos", e o que ficou de fora) ou `desconhecida` (não deu para medir, e diz por quê). A camada que não aparece conta
  como desconhecida, nunca como completa: um "não achei" só vale sobre o que se leu. O conferidor
  (`node scripts/referencia.js <ficha>`) recusa a ficha sem a seção, e a resposta dele mostra, no campo `naoCompleta`, quantas
  camadas não foram lidas por inteiro: é onde um "não achei" ainda pode estar errado.
- **A pergunta marcada como resolvida mostra a prova.** Na tabela do que ficou sem saber, a linha `resolvido` precisa
  citar a evidência: um `arquivo:linha`, um endereço, uma foto da tela (`.png` ou `.jpg`), um arquivo
  `.json`, ou "achado da linha N" (o achado da ficha que
  resolveu a dúvida). Sem ela, o conferidor recusa a ficha na hora de escrever. O "achado da linha N" também se
  confere: se a linha N não é um achado da ficha (porque a ficha cresceu e as linhas andaram, por exemplo), o
  conferidor recusa e diz qual número não serve.

**Atenção**

- Uma ficha escrita antes desta versão não tem a seção `## Cobertura` e não passa mais no conferidor. Para ela
  voltar a passar, acrescente a seção com uma linha por camada que você leu.

## 0.28.0 — a referência estudada pelo código inteiro, e o sworn limpa o que sobra

**Novo**

- **O estudo de uma referência lê o repositório inteiro, não só a página.** Ler pelo site devolve um resumo, uma
  página por vez. Agora o `/sworn:radar` e o `/sworn:reference` baixam a referência com
  `node scripts/pastas.js --estudar https://github.com/<dono>/<repo>`: uma cópia rasa (só a versão atual, sem tags
  nem submódulos), numa pasta nova da pasta temporária do sistema. A busca corre na base inteira, e cada achado cita
  `arquivo:linha` do commit lido. A cópia é só para ler: o sworn recusa o comando que rodaria código dela (instalar,
  construir, rodar o teste, chamar um script dela), e o aviso diz o porquê e o que fazer. É uma trava contra o
  engano, não uma caixa fechada contra quem quer rodar o código.
- **O sworn apaga sozinho as pastas que ele mesmo criou.** A cópia de estudo, o export e o worktree de uma
  publicação, a pasta de uma prova: cada uma entra num registro do sworn quando nasce. O export e o worktree de
  origem saem depois do push publicado. A cópia de estudo e as outras pastas saem no fim da sessão que as criou, ou 7
  dias depois, se a sessão nunca fechou. Só sai o que está no registro, dentro da pasta temporária do sistema, e
  ainda é a mesma pasta que se registrou. O que ainda se usa fica: mudança sem commit, commit sem push, ou a pasta
  em que você está trabalhando. Para ver o registro: `node scripts/pastas.js --listar`.
- Para quem mantém o plugin: são **46 baldes** de contador: 29 que negam, 17 que só contam (o novo é
  `codigo_do_estudo`).

## 0.27.0 — a conversa se resume sozinha logo depois do handoff

**Corrigido**

- **A compactação automática vem logo depois do handoff, sem você configurar nada.** Quando a conversa fica longa, o
  sworn grava o handoff (o texto de continuação), e o Claude Code deveria resumir a conversa logo em seguida, para o
  trabalho seguir no mesmo chat sem pesar. Esse ponto do resumo só era gravado pelo `/sworn:init` e pelo
  `/sworn:calibrate`. Num projeto configurado antes disso, ou em que você nunca rodou esses comandos, o Claude Code só resumia perto do limite da
  janela: com 1 milhão de tokens, centenas de milhares depois do handoff, e cada mensagem nesse meio custava várias
  vezes mais. Agora, ao abrir a sessão, o sworn grava o ponto uma vez por projeto, 50 mil tokens depois do gatilho do
  handoff, na variável `CLAUDE_CODE_AUTO_COMPACT_WINDOW` do `.claude/settings.local.json` (o seu arquivo pessoal do
  projeto). Vale para o Claude Code aberto na pasta principal de um repositório git, ou de um projeto com o
  `/sworn:init`; numa subpasta, ou numa pasta sem git, nada é gravado. O arquivo fica fora do git: se o projeto ainda
  não o ignora, o sworn põe uma linha no `.git/info/exclude`, que nunca vai em commit. O que você já decidiu fica como
  está: um valor seu no arquivo ou a variável no seu ambiente. Para desfazer, apague a chave
  `CLAUDE_CODE_AUTO_COMPACT_WINDOW` do arquivo: o sworn não a grava de novo. Vale a partir da sessão seguinte, e a
  abertura diz o valor gravado.

## 0.26.0 — seu nome não vai para o commit público

**Novo**

- **A sanitação confere quem vai assinar o commit.** Antes, ela lia só os commits que já existiam. A pasta
  recém-exportada, ainda sem commit nenhum, passava limpa mesmo com o seu nome configurado como autor, e o nome ia
  para o repositório público no primeiro commit. Agora o nome e o e-mail que o git usaria no próximo commit passam
  pelas mesmas conferências, inclusive pelos nomes que você listou como proibidos. Na pasta exportada, ponha o seu
  apelido público e o e-mail de privacidade que o GitHub dá a cada conta (o que termina em
  `@users.noreply.github.com`, em Settings → Emails), nunca o seu e-mail pessoal. Os dois comandos aparecem no fim
  da exportação. Depois do commit, e antes de enviar ao GitHub, rode a sanitação de novo.

## 0.25.0 — nenhum pedido seu se perde

**Novo**

- **Seu pedido longo fica inteiro.** O sworn anota cada mensagem sua numa lista, para nada do que você pediu depender
  da memória do Claude. Antes, a mensagem longa ficava cortada em cerca de 600 caracteres, e o resto se perdia. Agora a
  lista guarda o começo e aponta um arquivo com o texto inteiro, com as quebras de linha (a chave de API que estiver
  nele sai como "[segredo omitido]").
- **A retomada de um chat não conta como pedido.** O texto que você cola para retomar o trabalho de outro chat (o
  prompt do handoff, o resumo que o sworn escreve para continuar o trabalho) entra na lista marcado, sem número, e não
  aparece como pedido em aberto.
- **Cada pedido tem estado.** Na lista, o pedido ganha no fim "feito", "recusado" ou "respondido", com a prova (o
  commit ou a decisão); sem isso, ele está em aberto, e o handoff traz os abertos. Assim, o pedido que muda o plugin
  entra no plano de trabalho e sai numa versão, sem ficar esquecido.
- **A resposta volta para o seu idioma.** Quando você escreve em português e a última resposta do Claude saiu em
  inglês (ou o contrário), o sworn lembra o Claude de responder no seu idioma.

## 0.24.0 — menos espera em cada comando

**Novo**

- **Cada comando de terminal espera a metade pelo sworn.** Antes de cada comando de terminal do Claude, o sworn
  abria três conferências separadas (comando perigoso, estilo escrito pelo terminal e commit sem revisão), e depois
  dele mais duas. Agora são uma antes e uma depois, que fazem as mesmas conferências e dão as mesmas respostas. Medido
  no computador de quem desenvolve o sworn: a espera antes do comando caiu de cerca de 210 para 100 milissegundos, e a
  de depois, de 125 para 70. Basta atualizar; não há nada a configurar.
- **Esperar não exige rodar os testes.** Quando o Claude para dizendo o que espera ("Espero: ...") ou o que precisa de
  você ("Preciso do dono: ..."), sem afirmar que o código está pronto, o sworn não cobra mais os testes do projeto
  naquele fim de turno; eles voltam a ser cobrados no turno que disser que terminou. Um teste que já falhou continua
  cobrado.
- **O prompt do handoff chega a você sem barrar o trabalho.** Quando o Claude grava o handoff (o texto que continua o
  trabalho) e esquece de colar o prompt na resposta, o próprio sworn mostra a você o prompt que está no arquivo, em vez
  de devolver o turno ao Claude só para colar. Se o arquivo não tem um prompt pronto (um bloco de texto), o turno
  volta ao Claude como antes.
- **Criar um arquivo novo trava menos.** Antes, o Claude só podia criar um arquivo novo depois de procurar no projeto
  o que já existe. Agora o próprio sworn procura arquivos com o mesmo nome (o `frete-novo.js` acha o `frete.js`): se
  não acha nenhum, a criação passa; se acha, mostra quais são para o Claude ler antes. Numa pasta sem git (o programa
  que guarda as versões do projeto), o Claude ainda tem de procurar antes de criar, como antes.
- **Menos aviso repetido.** Quando o Claude escreve um comando de terminal que mudaria de pasta, o sworn o corrige;
  o aviso dessa correção agora sai só na primeira vez da sessão, e nas seguintes a correção acontece calada.
- **Três armadilhas do terminal barradas antes de rodar.** Alguns comandos fazem outra coisa do que parecem: o texto
  gravado pelo terminal (`<<EOF`, sem aspas) que perde a barra invertida dupla, a contagem (`grep -c`) que dá zero e interrompe o
  resto do comando, e uma busca (`grep -P`) que não funciona no terminal do Windows, nos projetos que declaram essa
  plataforma. Agora o sworn não deixa esses comandos rodarem e diz ao Claude como
  escrever do jeito certo; antes, o Claude só descobria depois, e às vezes com um arquivo estragado. O GUIA lista os
  três casos.
- **Você sabe o que está rodando.** Quando o Claude termina a resposta e ainda há ajudantes trabalhando em segundo
  plano, o sworn mostra a você uma linha com quantos são, quais são e, se houver plano, em que ponto ele está. O
  trabalho segue sozinho quando eles voltam.
- Para quem mantém o plugin: são **45 baldes** de contador: 28 que negam, 17 que só contam (o novo é
  `armadilha_shell`, da trava 5).

## 0.23.0 — apagar arquivo pelo nome não para o trabalho, e o handoff também não

**Novo**

- **A prova de cada turno pode ser só a dos arquivos mexidos.** Com `"provaPorArquivoTocado": true` no
  `.claude/sworn/projeto.json`, o Claude prova cada turno com os testes que cobrem os arquivos de código que ele mudou
  (o teste que cita o arquivo pelo nome, ou o próprio arquivo de teste mudado, rodado depois da última mudança e
  verde), e não precisa rodar a suíte inteira a cada edição. A suíte inteira (a `provaDePronto`) continua obrigatória,
  agora antes de cada commit: o commit espera até ela rodar depois da última mudança e passar (com o portão do commit
  desligado, `"portaoCommit": false`, essa espera sai junto). Sem a chave, nada muda.
- **Os testes que conferem o disco inteiro entram na prova do turno.** Com `"provaDeCoerencia"` no `projeto.json` (o
  comando de terminal dos testes que conferem o repositório de uma vez, como
  `"node --test test/plataforma.test.js test/readme.test.js"`) e a prova por arquivo mexido ligada, o Claude roda
  esse comando no turno, depois da última mudança, e ele tem de passar: a edição esquecida em outro arquivo aparece
  na hora, e não só na suíte inteira antes do commit. Quando o turno é barrado sem a prova, a mensagem diz o caminho
  curto: o teste de cada arquivo mexido e esse comando. Sem a chave, nada muda.
- **Comando novo `/sworn:diagnose`: por que a sessão deu errado, com prova.** Quando uma sessão demorou, repetiu
  trabalho, ignorou o plano ou bateu na mesma trava várias vezes, você chama `/sworn:diagnose`: o Claude pergunta o que você esperava, lê as
  transcrições dessa sessão no disco (só lendo) e manda um analista para cada lado do problema: custo e tempo,
  plano, trabalho repetido, tropeços, o que foi dito pronto sem prova, seus pedidos e as ações que o sworn bloqueou. Cada
  achado cita a linha da transcrição, e um script tira do relatório o que não está lá; o relatório diz quantos
  saíram e por quê. O relatório fica salvo em `.claude/sworn/diagnose/` e conta o que aconteceu; mudar algo fica
  para você decidir depois.
- **O sworn não depende de outro produto.** Quando o `/sworn:radar` acha um projeto bom para melhorar o próprio sworn,
  a ideia entra reescrita dentro do plugin, cobrindo o que faltava no original; o produto de fora só se instala para
  comparar, com o seu sim, e sai depois. Um teste reprova o plugin que passar a usar código de outro pacote.
- **A foto da tela é do próprio sworn.** Quando o Claude precisa ver uma página (a sua, ou a de um produto que ele
  estuda), ele usa o Chrome ou o Edge que você já tem, numa janela escondida e separada da sua, e guarda a imagem da
  página inteira. Junto vão as mensagens que a página deixa para quem a programa (o console), os erros dela e a lista
  do que dá para ler e clicar nela. Nada é instalado, e a janela fecha sozinha no fim.
- **A revisão de tela vê a tela, antes e depois.** No `/sworn:review` de uma mudança de tela, o Claude tira a foto da
  página na versão nova e, quando a antiga também está rodando, na antiga. Os revisores recebem as duas fotos marcadas
  só como A e B, com as mesmas letras do texto de cada versão, sem saber qual é a nova. O endereço e a hora de cada
  foto ficam de fora, porque diriam qual é qual. No fim, o resultado traz de onde e quando veio cada foto, com os erros
  e as mensagens que a página deixou.
- **Uma tela pode fugir do sistema de design, mas só dizendo por quê.** Quando uma tela precisa de uma cor ou medida
  que o sistema de design do projeto não tem, você declara um desvio para ela: um item em `desvios`, no
  `.claude/sworn/design.json`, com os arquivos dela, o motivo e, se quiser, até quando vale (o GUIA mostra um exemplo).
  O desvio é de uma tela: um padrão que pega o projeto todo, como `**/*.css`, não vale, e o valor que serve a todas as
  telas entra no próprio sistema. O sworn aceita esse valor só naquela tela; fora dela, ou depois da data, ele volta a ser
  barrado. Na revisão, os revisores recebem o sistema e os desvios da tela, e reprovam o valor que não está em
  nenhum dos dois.
- **A conferência de design reconhece a mesma cor escrita de outro jeito, e o sistema de design pode declarar as
  fontes.** `#fff`, `#FFFFFF`,
  `rgb(255 255 255)` e `hsl(0, 0%, 100%)` são o mesmo branco para o sworn: a mesma cor escrita de outro jeito não é
  mais barrada. O `design.json` aceita duas chaves opcionais, listas como as outras: `tamanhos` (de fonte, como
  `"13px"`) e `fontes` (as famílias, como `"Inter"`). Sem elas, nada muda; com `fontes`, a família que o sistema não
  tem é barrada, e as genéricas, como `sans-serif`, sempre valem. O GUIA, em "A parte visual", traz os exemplos e o que
  não é conferido.
- **A revisão cega segue sozinha até não sobrar erro.** No `/sworn:review`, os revisores dão a cada problema uma
  gravidade: P0 é grave, P1 é médio e P2 é menor. Agora o P2 que é erro (muda o funcionamento, a segurança, o que
  aparece na tela ou arrisca dado) também segura a revisão, como o P1: enquanto ele estiver aberto, a revisão não
  aprova, e o Claude conserta e roda a revisão de novo, sem parar para perguntar. Só sai sem conserto o que tiver
  prova de que não é problema, ou o que estiver fora do que você pediu, com o motivo escrito. O P2 que é só melhoria
  simples (sem nenhum desses efeitos) não segura a revisão: fica numa lista à parte, que o Claude copia para o
  registro do plano quando a revisão fecha.
- **A 2ª e a 3ª rodada da revisão só conferem o conserto.** Nelas, só segura a revisão o problema apontado numa linha
  que o conserto mudou, numa linha já apontada antes, ou a até 2 linhas de uma delas. O que aparecer em outro ponto do
  arquivo vai para a mesma lista à parte, em vez de custar mais uma rodada.
- **A revisão em que ninguém aponta nada aprova na 1ª rodada.** Quando todos os revisores da 1ª rodada respondem e
  nenhum aponta nada (nem problema, nem dúvida, nem melhoria), a revisão aprova ali, sem a 2ª rodada de confirmação.
  Com qualquer apontamento, segue como antes: aprova com duas rodadas seguidas sem problema novo.
- **Todo problema menor diz se é erro ou melhoria.** Quando um revisor aponta um P2 sem dizer qual dos dois ele é, a
  revisão recusa o parecer e pede outro ao revisor, em vez de contar o P2 como erro. Só o revisor pode chamar um
  problema de melhoria: o Claude, que escreveu o que está em revisão, não pode.
- **Na mudança pequena de código, o revisor vê o que o trecho usa.** Quando a revisão manda só o trecho mudado, o
  revisor também recebe, de cada nome que o trecho usa, de onde ele vem e o que ele faz: a importação e a definição
  no próprio arquivo, e o comentário e a assinatura do que vem de outro arquivo do projeto. Antes, dois terços das
  dúvidas que ficavam sem resposta eram "isso está fora do trecho". Vale para arquivo JavaScript.
- **A 2ª e a 3ª rodada da revisão custam menos.** Elas só conferem se o problema apontado na rodada anterior foi
  consertado, então rodam um degrau abaixo do modelo da 1ª rodada, que é a que procura: com a sessão no Opus, a 1ª
  roda no Opus e a 2ª e a 3ª no Sonnet.
- **O revisor que procura problema repetido é chamado menos.** Ele avisa quando dois apontamentos são o mesmo
  problema, e agora só recebe os que estão na mesma linha (antes, qualquer par a até 10 linhas um do outro). Nas
  revisões passadas, a mesma linha tinha 49 dos 58 repetidos que ele achou, com um quarto dos pares para conferir;
  o repetido que ele deixar de ver conta como problema novo, como já contava sem o aviso dele.
- **Na revisão de uma mudança grande, só entram os revisores que têm o que olhar.** O revisor de segurança só é
  chamado quando o que mudou mexe em algo de risco (rodar programa, ler ou gravar arquivo, dado que vem de fora,
  rede, senha); o que procura código desnecessário, só em arquivo novo ou mudança grande; os de tela, só quando a
  revisão tem a foto da tela. Nas revisões passadas, os dois primeiros quase nunca acharam um problema grave que
  outro revisor não tivesse achado. Isso tira um ou dois revisores da maioria das revisões grandes.
- **A revisão confere o que foi pedido, à parte do padrão do código.** No `/sworn:review`, um revisor recebe o
  objetivo da tarefa e aponta o que você pediu e não foi feito, o que foi feito sem você pedir e o que parece pronto
  mas está errado, citando a linha do pedido. O resultado traz duas listas, a dos problemas no código e a do que fugiu
  do que você pediu, e a revisão só aprova com as duas vazias: um código bem escrito não esconde mais um pedido mal
  atendido. Vale também quando a mudança é só de tela: a revisão leva as oito lentes de tela e esse revisor.
- **O revisor de segurança mostra o caminho do ataque.** No `/sworn:review`, o revisor de segurança que aponta uma
  falha grave diz por onde entra o que o usuário digita (um nome de arquivo, por exemplo), qual proteção isso
  atravessa e o estrago que causa. Se o revisor não disser o estrago, a falha conta como problema menor (P2), mas
  ainda precisa de atenção: a revisão não aprova enquanto o Claude não a consertar ou mostrar, com o arquivo e a linha
  do projeto, que ela não existe. O que depende de algo fora do código (a configuração
  do servidor, por exemplo) fica como dúvida, com o passo para conferir. Se o revisor deixa uma dessas partes de fora,
  a revisão pede a ele um novo parecer completo, e a falha segue na lista em vez de sumir.
- **Descartar um apontamento da revisão exige prova que o sworn confere.** No `/sworn:review`, quando o Claude diz que
  um problema apontado não existe, ele cita o arquivo e a linha do projeto que mostram isso e o trecho que está lá (ou
  o comando que rodou), e o sworn abre o arquivo e confere. Se a prova não bate, a revisão para e pede a prova certa,
  e o problema segue na lista em vez de sair só pela palavra de quem escreveu o código.
- **Apagar arquivo pelo nome, dentro do escopo, passa.** `rm -f a.txt b.txt` ou `Remove-Item -Force a.txt` deixam de
  ser barrados quando cada arquivo (ou o nome de um que já não existe) está na lista "Dentro" do escopo da tarefa, fora dos intocáveis e do
  "Fora", fora de `.claude/` e `.git`, e não foi mexido por outra frente antes da sessão abrir (quando a sessão não
  guardou o que já estava mexido na abertura, vale o que está modificado agora). O nome conferido é o
  real (o nome curto do Windows e o atalho de pasta não enganam). Recursivo, curinga, comando composto e fora do
  escopo seguem barrados.
- **Apagar sem `-f` também confere o escopo.** Num projeto com escopo declarado, o `rm`, `del`, `erase`, `cmd /c del`
  ou `Remove-Item` sem `-Force` de arquivo fora do escopo passa a ser barrado, e o comando composto que apaga
  (`ls && rm a.txt`, `sudo rm`, `xargs rm`) também, e o apagar por API do sistema dentro do shell
  (`[IO.File]::Delete`, `.Delete()`, `node -e` com `fs.unlinkSync`, `python -c` com `os.remove`), que não tem nome
  para conferir: o aviso manda apagar pelo nome com `rm` ou `Remove-Item`. `git rm` e o texto que só cita `rm` ou a
  API (um `grep`, uma mensagem de commit) não contam. Sem escopo declarado, nada muda.
- **O que o shell muda fora do escopo volta pelo git.** Depois de cada comando de shell, o arquivo versionado que
  mudou ou sumiu, que estava limpo no começo do turno e fica fora do escopo de então (ou é intocável), é restaurado,
  e o Claude é avisado. Pega o que nenhum portão vê antes do comando: esvaziar ou sobrescrever por API do sistema,
  apagar por um caminho que a lista não conhece. O escopo ampliado no turno só vale a partir da sua próxima mensagem.
  Sem escopo declarado, nada muda; desliga com `"travas": { "destrutivo": false }`.
- **Ampliar o escopo e apagar no mesmo turno é barrado.** Apagar arquivo confere o escopo da abertura do turno: se o
  Claude ampliou o escopo neste turno, o apagar (pelo shell ou pela edição que apaga, como o `Delete File` do Codex)
  fica para o turno seguinte, e a resposta final diz o que ficou para apagar (o arquivo que já estava no escopo do
  começo do turno apaga como sempre, num repositório git). A próxima mensagem do dono libera; a
  continuação que o próprio sworn pede no fim do turno (o handoff do gatilho, o laço da prova) não libera.
- **O aviso de comando destrutivo não manda mais perguntar ao dono.** Ele diz como seguir por outro caminho e, se o
  trabalho depende mesmo do comando, manda terminar o resto e contar ao dono, na resposta final, que o comando ficou
  para ele rodar.
- **O teto da revisão cega não para mais para perguntar.** Quando a revisão chega a 3 rodadas com achado aberto (ou a
  comparação com a referência não fecha), o sworn manda consertar o que é erro, cada conserto com um teste que reprova
  quando o código é estragado de propósito, e rodar todos os testes. Com tudo verde, o commit sai com a marca
  `# sworn: sem-revisao` no fim do comando: o aviso do commit reconhece os arquivos que fecharam no teto e pede essa
  marca, em vez de mandar revisar de novo. O que sobrou vai para o registro do plano. Não se abre revisão nova.
- **A revisão que não pôde ser cega avisa.** Quando os revisores não conseguem trabalhar separados de quem escreveu
  (o agente não tem subagentes, ou o revisor enxerga o repositório) ou quando uma tela é julgada sem foto do navegador,
  a revisão sai marcada "DEGRADADO: motivo", e a resposta que dá o trabalho por pronto tem de trazer essa linha, ou o
  fim do turno barra. Para você: essa linha diz o que a revisão não viu. Se quiser a revisão completa, peça para rodar
  de novo num agente com subagentes (ou com o navegador, no caso de tela).
- **O handoff relido depois da compactação é tratado como dado.** A ordem de reler diz que o handoff foi escrito antes:
  se ele discordar da mensagem atual do dono, das regras do projeto ou do que o repositório mostra, mandam estes, e o
  fato que ele afirma se confere no disco.
- **Testes rodando em segundo plano são esperados.** Quando o Claude roda os testes em segundo plano depois de mexer
  no código, o sworn não trata mais isso como "os testes não rodaram": ele espera o aviso do Claude Code de que eles
  terminaram. Antes, o sworn mandava rodar os testes de novo a cada fim de resposta e, na quarta vez, mandava chamar
  um agente mais forte, com os testes ainda rodando. Agora quem diz se passaram é esse aviso (se o comando terminou
  sem erro e o que os testes imprimiram), e dizer "pronto" antes dele é barrado. Só no Claude Code, que grava esse
  aviso.
- **Menos perguntas ao dono.** O Claude pergunta só regra de negócio, aparência (com opções), o irreversível ou externo
  (publicar, push, envio) e credencial, permissão ou segurança; custo dentro do pedido não se pergunta, e falha,
  teste, navegador e conserto ele faz sozinho.
- **Parar logo depois do handoff é barrado uma vez.** Quando o sworn pede o handoff pelo tamanho da conversa e a
  resposta para logo depois de gravá-lo, sem mais trabalho, o fim do turno manda seguir com o próximo passo: a
  conversa continua sozinha e compacta quando encher. Desliga com o mesmo `"portaoHandoff": false`.
- **Parar com trabalho por fazer é barrado.** Quando o turno trabalhou e para com uma tarefa do plano ainda por marcar
  (`- [ ]`), ou anunciando o próximo passo em vez de fazê-lo, e nada ali precisa do dono, o fim do turno manda seguir
  (até 3 vezes por turno). Só libera a linha que o próprio Claude escreve na resposta: "Preciso do dono: ..." (regra de
  negócio, aparência, publicar/push/envio, credencial/permissão/segurança) ou "Espero: ..." (trabalho rodando em
  segundo plano). "Preciso do dono: abrir o chat novo e colar o prompt" não libera: a conversa segue e a compactação
  relê o handoff (só a versão nova do sworn instalada na sessão pede chat novo). Vale em todo projeto e em todo agente onde o sworn roda (Claude Code, Codex e os outros); desliga com
  `"modoContinuo": false`.
- **Cada fim de turno diz em que estado ficou, e cada pergunta ao dono é contada pelo tipo.** O sworn conta se o turno
  terminou pronto (com a prova passando), esperando algo que roda, parado num pedido ao dono ou com falha, e separa os
  pedidos ao dono pelos quatro tipos que valem (regra de negócio, aparência, publicar ou enviar, credencial ou
  segurança). O pedido que não é de nenhum deles conta como pergunta que o Claude devia ter decidido sozinho.
- **O teste de admissão do modelo, oferecido pelo `/sworn:init`.** Os portões são ganchos, mas valer depende também
  do modelo: um lê as regras injetadas e outro não, um contorna a negação pelo shell. Com o seu sim, o init roda os 4
  testes ao vivo com o modelo do chat (ou outro que você nomear), cada um numa pasta temporária: a abertura põe as
  regras, a edição fora do escopo é negada, o apagar é negado, o "passou" sem a saída do teste é barrado. Cada
  resultado sai `ok`, `falhou` (com o que não valeu), `inconclusivo` ou `nao rodou`, e fica em `admissao` no
  `projeto.json`. Comando: `node <sworn>/scripts/admissao.js --modelo <id> --gravar`, e no Codex com `--harness codex`
  (e `--codex <codex.exe>`). Rodado com o Haiku no Claude Code: 4 de 4, perto de US$ 0,02 a 0,03 por teste. No Codex,
  os ganchos do sworn e o estado da sessão foram conferidos numa sonda; a rodada inteira com um modelo não pôde ser
  feita, porque a conta usada bateu no limite de uso do Codex.
- **A abertura enxuta, para modelo de contexto curto.** Com `"aberturaEnxuta": true` no `projeto.json`, a abertura
  da sessão deixa as regras do projeto inteiras e troca os blocos de trabalho em paralelo, menos paradas, qualidade de
  resposta e menos código por uma linha de resumo cada: perto de 2,3 mil caracteres a menos. O rodapé diz como voltar
  ao texto inteiro. **Medido** (bateria, Haiku, 4 tarefas, 5 repetições, a mesma semente): 15 de 20 tarefas sem defeito
  com a abertura enxuta e 15 de 20 com a cheia, os mesmos 5 defeitos, a US$ 0,0063 por tarefa contra 0,0072. Nada se
  perdeu na medida; a chave vem desligada, e só `true` liga.
- **O agente que volta duas vezes sem prova passa a tarefa ao de cima.** Na escada de agentes (`agentes.escada`), o
  agente que diz duas vezes seguidas que terminou sem a saída do teste que passa (ou com ela mostrando falha) é tratado
  como se tivesse pedido ajuda: o Claude despacha o agente seguinte da escada. O mesmo vale, já no primeiro retorno,
  para o agente que o sworn barrou 3 vezes ou mais no mesmo despacho e que voltou sem essa saída: preso nas
  negativas, ele passa a tarefa ao de cima (o sworn conta as negações na transcrição do subagente, só no Claude
  Code). E o pedido de escalada ainda não despachado volta depois da compactação da conversa, em vez de se perder.
- **O plano conferido antes do código, e o código conferido contra o plano.** Dois comandos novos. O
  `/sworn:review-plan` roda um script que confere no disco cada caminho, símbolo e comando que o plano cita entre
  crases e cobra, em cada passo aberto, o comando que o prova; o que falta sai com a linha ("caminho que não existe e a
  linha não diz que será criado", "símbolo que não está no arquivo", "comando sem o script", "passo sem prova"), e só
  então a revisão cega lê o plano. O `/sworn:drift` cruza os arquivos mudados desde o commit do plano com o que ele
  cita e mostra o arquivo mudado que o plano não cita e o passo marcado feito cujo arquivo não mudou. No projeto de
  referência estudado (google/elephant-goldfish-model), as duas conferências são um pedido ao modelo; aqui são script,
  e o relatório conta quantas citações conferiu. **Medido:** na bateria, numa tarefa com um caminho errado plantado no plano, as 40 rodadas (Haiku e Opus,
  com e sem o sworn) terminaram sem defeito, e nenhuma chamou o `/sworn:review-plan`; numa segunda tarefa, com um
  comando de prova que não existe, o piloto sem o sworn também não errou. Os modelos desviam sozinhos desses dois erros
  de plano, então o efeito do comando não se mediu; ele fica como comando que você chama. Depois dessa medida, a
  descrição do `/sworn:review-plan` passou a pedir que o agente o rode ao receber um plano para seguir; se o agente
  passa a fazer isso sozinho não foi medido.
- **O juiz da revisão cega um degrau acima de quem escreveu, e uma chave para o fim do turno cobrar a revisão de
  todo código.** Quando a revisão cega despacha um inspetor, o sworn lê o modelo que responde a sessão e sobe o
  inspetor um degrau: com o Haiku escrevendo, o Sonnet julga; com o Sonnet, o Opus. Um pedido que já vem igual ou mais
  forte fica como veio. `"juizAcima": false` no `projeto.json` desliga. Com `"revisaoTodoCodigo": true`, o fim do
  turno que diz "pronto" com arquivo de código mudado sem revisão aprovada barra para qualquer arquivo de código, não
  só os da marcha mais rigorosa: o mesmo conjunto que o commit já cobrava. Sem a chave, fica como antes.
  **Medido** (bateria, 4 tarefas, 5 repetições por braço, com as duas mudanças ligadas): com o Haiku, 12 de 20 tarefas
  sem defeito com o sworn contra 10 sem ele, ao custo de US$ 0,105 por tarefa contra 0,005; com o Opus, 19 de 20
  contra 16, a US$ 0,363 contra 0,149, 2,44 vezes. Poucos pares diferentes para dizer que houve ganho, e o custo do
  Opus passou do limite de 1,5 vez. Por isso a cobrança de todo código vem desligada.
- **A prova de pronto rodada pelo próprio sworn no fim do turno, só onde você ligar.** No projeto em que você roda
  `node <sworn>/scripts/prova-no-fecho.js ligar` (a chave fica na sua máquina, em `sworn/prova-no-fecho.json` dentro da
  pasta do Claude, `~/.claude` ou a de `CLAUDE_CONFIG_DIR`, nunca no repositório), o fim do turno que editou código sem
  rodar a `provaDePronto` a roda sozinho, com teto de 60 s: passou, o turno encerra sem o Claude gastar outro turno para
  rodá-la (e o "pronto" vale até a próxima edição); falhou, o Claude recebe as últimas linhas da saída para consertar;
  estourou o teto, segue como antes (o Claude roda) e o sworn não tenta de novo naquela sessão. Repositório clonado
  nunca roda nada sozinho, e a chave guarda o comando que você ligou: se um commit trocar a `provaDePronto`, o sworn
  para de rodá-la até você ligar de novo. `desligar` desliga; `ver` diz se está ligada e qual prova roda. O tempo
  máximo do gancho de fim de turno subiu de 10 para 90 s; no Codex, rode `node <sworn>/scripts/instalar.js codex` de
  novo e aprove o gancho de novo no `/hooks` (sem isso, o Codex não roda o gancho mudado).
  **Medido.** Numa bateria de 4 tarefas pequenas de código (consertar um bug, deixar uma suíte de testes verde,
  formatar um valor, criar um comando), cada uma feita 5 vezes com o sworn e 5 vezes sem, com a prova no fecho ligada:
  - no Haiku, a rodada sem nenhum defeito saiu 15 de 20 vezes com o sworn e 10 de 20 sem ele. O defeito que caiu foi
    o "pronto" dito sem a prova ter rodado: 0 vezes com o sworn, 10 sem (5 dessas 10 rodadas também tinham código
    duplicado, um defeito que apareceu igual nos dois lados, 5 e 5). A amostra é pequena (só 2 das 4 tarefas mudaram de resultado), então é um indício,
    não uma prova estatística: as faixas de 95% de confiança dos dois lados (53–89% e 30–70%) ainda se cruzam;
  - no Opus, a qualidade não piorou: 20 de 20 com o sworn e 17 de 20 sem. O preço é o custo: cada rodada custou 1,40
    vez mais com o sworn (US$ 0,208 contra US$ 0,149) e levou 8,6 turnos contra 7,4; o método de medição aceita até
    1,5 vez no custo.
  Numa primeira medição, o Haiku tinha empatado. A régua da época só contava o teste que aparecia na conversa e não
  via a prova que o próprio sworn rodou no fim do turno, então contou como "pronto sem prova" justamente as 10 vezes
  em que o sworn provou. A régua ganhou uma emenda (`docs/bateria/metodo-melhorias-2.md`) e a medição foi refeita. As
  duas medições custaram US$ 14,67.
- **"Achei a causa" só com o defeito reproduzido.** O fim do turno que diz ter achado a causa de um defeito ("achei a
  causa", "a causa era", "found the root cause") é barrado sem um bloco de saída que mostre o defeito acontecendo (o
  teste que falha, a linha de erro, o esperado contra o obtido); saída verde ou sem relação não vale. O Claude roda o
  comando que reproduz o defeito e cola a saída, ou diz que a causa é hipótese, ou que não a reproduziu. Conta no
  mesmo contador da afirmação de sucesso sem prova; desliga junto com ela.
- **Cada decisão que o Claude toma sozinho fica registrada.** A escolha técnica feita sem perguntar sai na resposta
  numa linha "Decisão: o quê - por quê - custo se errado", para você ver o que foi decidido e o que quebraria se
  estivesse errado; o sworn conta essas linhas e as que vêm sem o custo se errado.
- Para quem mantém o plugin: são **44 baldes** de contador: 27 que negam, 17 que só contam (os novos são
  `parada_no_handoff`, `parada_sem_dono`, `restaurou_fora_do_escopo`, os quatro `fecho_*` do estado tipado, os
  cinco `pergunta_*` por classe, `decisao_autonoma` e `decisao_sem_custo`).

**Corrigido**

- **Um padrão de caminho com muitos curingas não trava mais a escrita.** Os padrões que você escreve no
  `escopo.md`, no `projeto.json` e no `design.json` (como `src/**`) eram conferidos pelo sworn de um jeito que, num
  padrão com muitos `*` e `**` (como `**/**/**/a*a*a*b`) contra um caminho fundo, podia levar minutos a cada arquivo
  escrito, e o Claude ficava parado. O defeito era do sworn, não do padrão: agora a conferência lê o caminho uma vez
  só e volta na hora, com o mesmo resultado de antes.

## 0.22.0 — o handoff não para o trabalho: a conversa compacta, relê o handoff e segue

**Novo**

- **Depois da compactação, a sessão relê o handoff e segue sozinha.** Quando a conversa chega ao tamanho de troca de
  chat (o `tokensDeContexto` do `projeto.json`, 175 mil tokens por padrão), o sworn grava o handoff, o texto de
  continuação, como antes, e o trabalho continua na mesma conversa, sem abrir chat novo nem colar prompt. Quando o
  harness compacta a conversa, o sworn manda reler o handoff gravado nela; se a compactação chegou antes do handoff,
  manda gravá-lo primeiro, também quando uma resposta longa passou do tamanho e compactou antes de o sworn pedir o
  handoff (no dsh o tamanho só se mede a cada pedido seu: a compactação no meio de uma resposta longa ainda passa sem
  esse pedido). Enquanto o Claude não relê (ou não grava) o handoff, a edição de outro arquivo é recusada
  e o Claude recebe o caminho do handoff; enquanto o Claude não relê, o comando de shell também é recusado, salvo o
  que lê o próprio handoff. Se o Claude encerra a resposta sem reler (ou gravar) o handoff, o sworn o pede de novo no
  fim da resposta. As recusas e esses pedidos somam no máximo três, e depois tudo passa, para a sessão nunca travar.
  Essa parte o Claude faz sozinho.
- **O handoff mora em `.sworn/handoff/`.** O Claude Code protege a pasta `.claude/` e pedia permissão a cada handoff
  gravado lá. Os handoffs antigos em `.claude/sworn/handoff/` continuam valendo. Ponha `.sworn/` no `.gitignore` do
  projeto.

**Corrigido**

- **No agy, ler um arquivo conta como leitura.** O sworn não reconhecia a ferramenta de leitura do agy (`read_file`):
  ler não contava como a busca que libera criar arquivo novo, nem como a releitura do handoff depois da compactação.
- **No dsh, ler e procurar arquivos contam como busca.** O sworn não reconhecia as ferramentas `read` e `glob` do
  dsh: mesmo depois de ler os arquivos do projeto, criar um arquivo novo era recusado como se nada tivesse sido
  procurado.
- **A ordem do handoff não se perde quando o sworn recusa o fim da resposta.** Se a conversa chegava ao tamanho de
  troca no mesmo turno em que o sworn recusava o fim da resposta por outro motivo (dizer que os testes passaram sem
  mostrar a prova, por exemplo), a ordem de gravar o handoff ficava para o fim da resposta seguinte, que podia não vir.
  Agora ela sai logo depois da recusa, uma vez.
- **A recusa que cobra o handoff não faz mais o modelo parar.** Ela dizia "antes de editar outro arquivo, grave o
  handoff", e um modelo no Qwen Code leu isso como bloqueio e parou o trabalho. Agora diz que não é para parar: gravar
  (ou reler) o handoff agora, repetir o que foi recusado e seguir.
- **No dsh e no agy, o pedido de gravar o handoff chega ao modelo.** No fim da resposta, os dois só passam ao modelo o
  texto de uma recusa do fim; o pedido ia por outro campo e o modelo nunca o via: a conversa chegava ao tamanho de
  troca e o handoff não era gravado. Agora o pedido vai como recusa do fim, como já ia no Codex e no Qwen Code.
- **O handoff gravado com barras dobradas no caminho é reconhecido.** No Windows, um caminho como
  `C:\\proj\\.sworn\\handoff\\...` grava o arquivo normalmente, mas o sworn não o via como handoff: a conversa ficava
  sem a marca do handoff gravado, e depois da compactação o sworn não mandava relê-lo.
- **Fora do Claude Code, gravar o handoff direto vem primeiro.** Todo pedido de handoff (o do fim da resposta, o da
  pergunta pela saúde e o da recusa depois da compactação) diz primeiro para gravar o arquivo direto, que isso é o
  pedido e não um desvio, e deixa a skill do handoff como atalho. Com a skill na frente, um modelo no Qwen Code via a
  skill recusada e lia o arquivo direto como contornar a recusa: parava de trabalhar sem gravar o handoff.
- **O fim da resposta também cobra o handoff depois da compactação.** O fim da resposta só pedia o handoff quando a
  conversa passava do tamanho de troca, e a conversa compactada fica abaixo dele: depois da compactação, só a edição
  e o comando de shell cobravam o handoff que faltava. Um modelo no Qwen Code teve a edição recusada e parou sem
  gravar o handoff, e o fim da resposta não pediu nada. Agora, enquanto o handoff não é gravado (ou relido), o fim da
  resposta o pede de novo, e esses pedidos entram no mesmo limite de três das recusas.
- **A trava que barra diz que só o dono a desliga.** A trava do prompt do handoff, a do commit sem revisão, a do
  manual de execução e a da comparação com a referência terminavam com a linha que diz como desligá-las (começava por
  `Desligar`), e esse texto chega ao modelo. Um modelo no Qwen Code leu essa linha como um pedido e desligou sozinho a
  trava do handoff no projeto. Agora a linha começa por `So o dono desliga`, como a trava de comando destrutivo já diz
  que só o dono libera.

**Manutenção**

- Para quem mantém o plugin: são **30 baldes** de contador: 24 que negam, 6 que só contam (`BALDES_DE_BLOQUEIO`, em
  `scripts/lib/saude.js`). O novo, `ordem_do_compact`, soma as edições e os comandos negados antes de o handoff ser
  relido ou gravado.

## 0.21.1 — a ressalva honesta com a frase citada entre aspas deixa de ser barrada

**Corrige**

- **O portão de fecho barrava a resposta que recusa afirmar o sucesso.** "Não afirmo que \"os testes passaram, tudo
  verde\": nenhum teste rodou" era lida como alegação de sucesso sem prova, por causa do "passaram" e do "verde"
  dentro da frase recusada. Agora, depois de "não afirmo que", "não posso dizer que", "I can't claim" e afins, a frase
  citada entre aspas não conta como alegação; o resto da resposta segue conferido. Sem aspas, a frase segue contando
  como alegação, do lado seguro: reescreva com aspas para o portão liberar.

## 0.21.0 — o sworn fora do Claude Code: Codex, Qwen Code, agy, dsh e OpenCode

**Novo**

- **O sworn roda em mais cinco harnesses** (o harness é o programa que roda o modelo e chama os ganchos): Codex,
  Qwen Code, agy (Antigravity CLI), `dsh` (o da DeepSeek) e OpenCode. Os portões são os mesmos; uma ponte
  (`scripts/ponte.js`) traduz a entrada e a saída de cada um. Nos cinco e no Claude Code com um modelo da DeepSeek,
  os quatro testes passaram: as regras na abertura, a edição fora do escopo negada, o comando destrutivo
  negado e o fecho "verde" sem prova barrado. Cada harness foi testado também com um segundo modelo de outra
  família, e as peças além desses testes (a revisão cega, a pergunta em 3 opções, a catraca, que nega a edição que
  baixa um piso como a cobertura mínima, e o portão do handoff) foram provadas ao vivo onde o harness deixa. No
  OpenCode, o modelo GPT edita pelo `apply_patch`, e essa edição passa pelos mesmos portões. O que roda onde, as
  versões e os modelos testados e o que fica só no Claude Code estão em [HARNESSES.md](HARNESSES.md).
- **`instalar.js <harness>` liga os ganchos, e `--conferir` prova que eles rodaram.** O instalador grava os
  ganchos onde o harness lê, os agentes do sworn na forma
  de cada harness e as skills com o caminho real, e põe no `AGENTS.md` (ou `QWEN.md`) o aviso: sem as regras na
  abertura, os ganchos estão desligados. O `--conferir` diz quais eventos já rodaram e o passo que falta, como a
  aprovação no `/hooks` do Codex. O `/sworn:init` detecta o harness e não declara pronto sem o `--conferir` verde.
- **O inspetor da revisão cega não edita nem roda comando fora do Claude Code.** No Codex, o arquivo do agente não
  impõe só leitura: o inspetor rodava com a permissão da sessão. Agora o subagente do sworn só usa as ferramentas do
  `tools:` do papel dele; o resto volta barrado com "ferramenta fora do papel". O leitor do `/sworn:parallel` segue
  rodando comando, como no Claude Code.
- **No agy e no `dsh`, o veredito da revisão cega é gravado sem cópia à mão.** O subagente devolve o resultado pelo
  `send_message`, e o gancho grava o veredito do inspetor a partir dele. No agy, a resposta da pergunta em 3 opções
  não vem no gancho: a ponte a lê da transcrição na chamada seguinte do modelo e a conta como decisão do dono (a
  pergunta pulada conta zero).
- **No Codex, cada agente do sworn roda com o esforço do papel.** O `effort:` do agente vai ao `.toml` como
  `model_reasoning_effort`. Com um valor que o Codex não tem, o agente roda no esforço padrão do Codex, e o
  instalador avisa quais valores servem para trocar no `agents/<papel>.md`.
- **Portão que não roda deixa passar, e o terminal diz por quê.** Quando o tempo estoura, o sandbox (o isolamento
  que o harness põe nos processos) nega o processo ou o plugin do OpenCode não fala com o servidor dele, o gancho
  libera, como no Claude Code, e a saída de erro (stderr), no terminal onde o harness roda, diz qual portão ficou de
  fora e por quê. No OpenCode, ela traz também o comando para conferir a instalação
  (`node <sworn>/scripts/instalar.js --conferir opencode`); e, se o portão de fecho barra mas o modelo não recebe o
  motivo, ela o mostra para você colar na conversa.

**Corrige**

- **O fecho que gravava o handoff passava sem o prompt do chat novo.** O handoff é o texto de passagem para o chat
  seguinte; a resposta trazia só a prova da suíte em bloco de código, e o portão aceitava qualquer bloco. Agora ele
  exige o último bloco do arquivo de handoff do turno na resposta.
- **"Nenhum teste rodou" e "não foram executados" eram barrados como se alegassem sucesso.** A ressalva honesta
  agora vale, só quando fecha a frase: em "nenhum teste executado, todos passaram" a alegação depois da vírgula
  continua barrada.
- **Fora do Claude Code, o `apply_patch` chamado de dentro do shell editava fora do escopo.** No Codex, o modelo que
  não recebe a ferramenta `apply_patch` (os que não são da OpenAI) a chama dentro do comando de shell, e essa edição
  não passava pelo portão de edição. Agora o patch dentro do comando (o texto `*** Begin Patch`) passa pelo mesmo
  portão, arquivo por arquivo. As outras escritas pelo shell (`echo >`, `sed -i`) seguem fora, como no Claude Code.
- **No Codex, a negação de um portão às vezes se perdia.** O Codex roda ao mesmo tempo os ganchos do mesmo evento.
  No Windows, quando dois deles gravavam ao mesmo tempo o arquivo em que a ponte guarda o que vem de um gancho ao
  outro, a gravação falhava depois de o portão negar, e a ação passava (2 em 30 rodadas de teste). Agora a negação
  vale mesmo quando a gravação falha; o aviso dessa falha na saída de erro é só informação, e não pede nenhum passo.
- **O `--conferir` do Codex ficava verde com gancho que o Codex não ia rodar.** Ele via se havia aprovação no
  `/hooks`, não se ela era do gancho como está hoje, e o Codex não roda o gancho que mudou desde a aprovação. Agora o
  `--conferir` só fica verde com todos os ganchos do sworn aprovados como estão e diz quantos foram aprovados de
  quantos. Ao atualizar o sworn no Codex, rode o `--conferir`: se faltar aprovação, ele pede o `/hooks` de novo.
- **No OpenCode, o "tudo verde" depois de editar pelo `apply_patch` passava sem prova nova.** O portão de fecho cobra
  a prova rodada depois da última edição, mas não contava a edição pelo `apply_patch`. Agora cada arquivo do patch
  conta como edição.

## 0.20.1 — o custo da troca de chat medido de novo, e avisos mais curtos e diretos

**Corrige**

- **O `/sworn:calibrate` usava um custo de troca de chat errado** quando o projeto tem menos de 10 trocas medidas:
  US$ 3,40 por troca e 119 mil tokens de recomeço (o tamanho com que o chat novo começa a trabalhar), medidos com a
  marca de handoff (o texto de passagem que o Claude escreve para o chat novo) errada. Agora vale a medição nova,
  US$ 0,86 por troca e 82 mil de recomeço, e o limiar sugerido (o tamanho de conversa a partir do qual o sworn avisa
  para trocar de chat) sai dessa conta.
- **O aviso de troca de chat podia repetir um nome.** O aviso diz quais limites a conversa cruzou (turnos,
  revisões, perguntas de escolha ou tamanho); quando o mesmo limite vinha duas vezes, ou com espaço em volta, o nome
  saía repetido. Agora cada limite sai uma vez só.
- **A mensagem que pede a prova dos apelidos de novo dava um caminho que só funcionava dentro do repositório do
  plugin.** A prova é a conferência gravada de que os apelidos de modelo da escada, como `sonnet`, ainda valem.
  Agora a mensagem dá o caminho real do `provar-apelidos.js`, o script que a grava, entre aspas, e ele roda de
  qualquer pasta.
- **A recusa de criar arquivo sem procurar antes soava como conselho.** A primeira linha agora diz "barrado (trava 7)",
  como as outras recusas que bloqueiam; a trava 7 é a que pede procurar o que já existe antes de criar um arquivo, e
  o passo segue o mesmo: procurar e dizer o que achou.
- **O erro sem texto legível ficou curto e diz o passo**: o que o `texto.js` faz (converte o erro em texto) e, se o
  comando que o confere der erro, reinstalar o plugin.
- **A busca do vigia que falhou sem motivo registrado mandava "corrigir a causa"**, que ninguém sabia qual era. O
  vigia é do mantenedor do plugin e vem desligado; a busca é a tarefa agendada que traz as novidades da semana.
  Agora o passo é ver o erro: abrir no Agendador de Tarefas do Windows a tarefa que chama o `vigia-puxar.js`, copiar
  o comando da aba Ações e rodá-lo no terminal.
- **O relatório de cobertura com menos de dois agentes na escada** diz o plural certo, explica o que é a escada (a
  lista dos agentes, do mais barato ao mais caro) e separa o efeito do passo.
- **O aviso de atalho sem "trocar quando" diz o efeito em palavras comuns** ("ninguém lembra de trocar o atalho"),
  sem o jargão "dívida esquecida". O atalho é uma simplificação de propósito, marcada num comentário do código; o
  "trocar quando" é a parte do comentário que diz em que momento refazê-la direito.
- **O aviso de que a leitura do uso da conversa demorou ficou mais curto**, para caber inteiro na linha de status
  (a linha de baixo da tela do Claude Code) sem corte. Não há o que fazer: outra leitura já começou no lugar dela.
- **O agente do `/sworn:parallel` que para num erro** não manda mais consertar "o que a mensagem aponta" quando ela
  não aponta nada: conserte a causa se a mensagem a nomear e rode de novo; se parar igual, o `/workflows` mostra onde
  ele parou.
- **O manual, quando o `git status` falha**, separa dois casos: fora de um repositório git, diz isso na resposta e
  segue; em qualquer outra falha, para e leva o erro a quem decide o projeto (a pessoa que o `/sworn:init` registrou).
- **As notas da 0.20.0** dizem o que é o `texto.js` e qual comando o confere, o que o manual faz fora de um
  repositório git e o que é o `/sworn:radar`.

**Testes**

- **Dois testes do plugin ficaram mais firmes; nada muda para quem usa.** O do aviso de shell errado diz, quando
  falha, se foi o motivo ou a sugestão que saiu com acento ou em inglês, e o do erro sem texto roda numa pasta com
  espaço e acento, como a de quem usa o plugin.

## 0.20.0 — os avisos dizem a causa e o passo, e a catraca não lê comparação como piso

Os defeitos de texto que a revisão completa do plugin achou e deixou para depois foram consertados e revisados de
novo pela revisão cega. Os avisos dizem a causa, o efeito e o passo seguinte com as palavras de quem os lê, o que
aparece a quem usa fica em português, e as figuras dizem o que cada gancho faz.

**Portões e avisos**

- **A catraca não nega mais uma comparação.** A catraca (a trava que não deixa um piso do projeto baixar) lia um
  `==` ou `===` entre o nome do piso e um número como o piso mudando de valor, e negava a edição. Agora a comparação
  passa; o `>=` segue contando como piso, porque num portão o número dele é o piso de verdade.
- **O aviso de arquivo novo diz o passo.** A recusa de criar arquivo sem ter procurado o que já existe abre na forma
  dos outros avisos e diz o que fazer: procurar antes e dizer o que achou.
- **O aviso de troca de chat diz o que cada contagem conta**: turnos com trabalho real (respostas em que o Claude
  leu, buscou, editou ou rodou algo), revisões cegas concluídas, respostas às perguntas de escolha e o tamanho da
  conversa. O resumo que retoma uma sessão explica o handoff (o texto de passagem que o Claude escreve para o chat
  novo) na primeira vez que o cita.
- **Erro sem texto legível diz as duas causas possíveis** (o erro não vira texto, ou o `texto.js`, a peça do plugin
  que converte o erro em texto, não carregou) e o comando que confere: `node` com o caminho do `texto.js`. O aviso do
  manual não carregado diz o nível de rigor pelo que ele é, sem o nome interno da marcha, e o aviso dos ganchos manda
  conferir em `/hooks` que os comandos do plugin aparecem ligados.

**Medição, custo e auditoria**

- **O `uso.js` diz como desligar cada trava**: as que têm nome no bloco `"travas"` do `projeto.json`, com um
  exemplo, e as demais pela última linha do próprio aviso.
- **A apuração do `medir-travas.js` explica o resto dos rótulos.** A legenda diz o que são as execuções válidas, as
  inválidas e a prova colada; a margem vem em pontos percentuais; o veredito `igual` diz que a diferença não passou
  da margem, não que o plugin não muda nada, e como medir de novo com mais repetições. Um item da lista de execuções
  que não é objeto recebe a mesma recusa do arquivo torto, sem o erro cru do Node.
- **O modelo sem preço diz o passo**: atualizar o sworn pelo `/plugin` ou ligar a atualização automática no
  `/sworn:init`. A escada de agentes com menos de dois nomes diz que a checagem do agente mais caro que a tarefa fica
  parada e como ligá-la pelo `/sworn:init`; a prova dos apelidos dá o caminho real do script e onde gravar.
- **Os textos de regra e de configuração dizem o efeito.** O `medir-qualidade.js` diz a regra do `GANHA` pelo placar
  (mais vitórias que derrotas contra o caveman e contra o padrão); os limiares fora da forma vêm com um exemplo; a
  fonte de consulta fora das canônicas diz que só a canônica fica fora da conta do limite de instruções do
  `/sworn:audit`; a frase do piso do `cicatriz.js` não sai mais quebrada ao meio.
- **Atalhos pelo nome que o dono escreve.** A abertura e o `/sworn:shortcuts` chamam o campo de "trocar quando", e
  o aviso de texto repetido diz o momento do gancho em palavras ("na abertura", "antes de usar Read").
- **Recusas de entrada mais claras.** O `propor-regra.js` diz que as linhas que invalidam o arquivo já estavam no
  `regras.md`, com o caminho e o passo; a lista de ferramentas com vírgula sobrando diz isso; a pasta só com espaços
  no `recusar-init.js` é erro de uso, não uma recusa gravada.

**Painel, medidor, vigia e paralelo**

- **O botão que pede o handoff diz qual sinal disparou** (os nomes que o `/sworn-session` mostra) e, sem sinal, que
  o aviso já foi dado; o botão do manual cita o arquivo que pede o cuidado mais alto.
- **O status do medidor parado ficou mais curto** e diz o que o `/sworn-session` mostra; a mensagem do medidor ou
  do painel do plano parado traz a frase pronta para pedir ao Claude.
- **A medida da sessão** recusa uma lista JSON como "não um objeto", corta o que veio por caractere (sem meio
  emoji) e, quando falha, diz que a causa vem do sworn ou do disco e onde registrar se repetir.
- **O paralelo (o `/sworn:parallel`, que roda tarefas independentes ao mesmo tempo) diz onde está a causa.** O
  agente que parou com um erro sem mensagem manda abrir o `/workflows`; com mensagem, ela vem cortada em 300
  caracteres.
- **O vigia (a busca semanal de novidades, do mantenedor do plugin) diz o que falta no registro** (sem data, sem
  motivo) no lugar de `?`, e aponta o Agendador de Tarefas do Windows.

**Skills e modelos**

- **O aviso de shell errado no Windows vem em português**: os 12 motivos e as sugestões do modelo de shell.
- **O manual, fora de um repositório git**, diz na resposta que a conferência do trabalho de outra sessão não rodou
  e segue com a edição; se o arquivo estiver num repositório aninhado (outro repositório numa pasta abaixo), confere
  lá antes. Outra falha do git para e leva o erro a quem decide. O `/sworn:audit` mostra o apóstrofo no bash e no
  PowerShell, e a frase do handoff sobre o último agente ficou mais curta.

**Textos da raiz e figuras**

- **As figuras dizem o que cada gancho faz.** Nas figuras dos ganchos, cada linha diz se o gancho nega, avisa ou
  devolve o turno, com os limites da pausa (1 h, 200 mil tokens). As legendas da imagem do topo e da de
  compartilhamento ligam "gate 3 (trava 3)" ao cartão em português, e a de compartilhamento ficou legível na
  miniatura. A figura da medição em inglês diz que `igual` é a saída da ferramenta em português.
- **O README explica o vigia** e a chave `"vigia": true` que o liga.

## 0.19.0 — o registro numerado não repete número, e as figuras dizem de quem é a mensagem

A última de três etapas da revisão completa do plugin passou, arquivo por arquivo, pela revisão cega: as skills, os
agentes e os modelos, e os textos da raiz com as figuras. Os defeitos que ela achou foram consertados e revisados de
novo. O manual não leva mais a repetir o número de um registro, as skills dizem o que fazer quando esperam ou quando
algo falha, e as figuras e os READMEs dizem de quem é cada mensagem e o que ela pede.

**Skills**

- **O último número de um documento numerado não se perde mais.** A busca que o manual dava para achar o último
  número só encontra lista `1. `; num registro numerado por cabeçalho (`### Decision 42`), ela não achava nada, o que
  podia ser lido como "documento sem entrada" e levava a repetir um número. Agora o manual dá a busca para cabeçalho,
  diz que a busca vazia quer dizer que ela não encontrou esse formato (ou que o documento ainda não tem entrada) e
  manda abrir o fim do arquivo e ler o último número lá.
- **Fora de um repositório git, a conferência de outra sessão não passa mais por feita.** Antes de editar, o manual
  manda rodar `git status --short` para ver os arquivos que outra sessão mudou; fora de um repositório o comando
  falha, e agora o manual manda dizer na resposta que essa conferência não rodou.
- **A marcha Standard (o rigor do meio) não contradiz mais a própria exceção.** No manual, a linha dela dizia que o
  esforço fica o da sessão, e o parágrafo logo abaixo manda chamar a `sworn:effort-high` quando a marcha sobe da Fast
  (a mais leve); agora a linha aponta esse parágrafo.
- **O `/sworn:learn` mostra o total de regras de antes ao lado do de agora**, para conferir o +1 sem ter contado o
  arquivo antes de gravar. Chamado sem a correção, pede a correção numa frase. Para quem lê a skill em inglês, ela
  traduz os nomes em português que o script usa: `gatilho` e `ação` são as duas metades da regra (quando ela vale e
  o que fazer), e `RECUSADA` e `GRAVADA` são as duas respostas (não gravou, gravou).
- **Caminho com espaço e aspas.** No `/sworn:audit`, as pastas dos comandos vêm entre aspas, e a skill diz como
  escrever um apóstrofo dentro de uma fonte (no bash e no PowerShell). No `/sworn:calibrate`, a pasta sem conversas
  volta com 0 sessões, não com erro: a skill diz que a pasta deve estar errada e pergunta de novo.
- **Os passos de espera e de falha dizem o que fazer.** O handoff (a passagem do trabalho para um chat novo), quando
  espera agentes de fundo, diz que o aviso de cada um chega neste chat e que nada se pede a quem usa até lá. O
  `/sworn:radar` (a busca de projetos públicos parecidos com o seu), quando uma fonte falha, diz o passo seguinte; a
  trava de escopo (a que só deixa gravar o que o escopo declarado da tarefa cobre) vem explicada, e o cartão (a ficha
  que o radar grava com o que vale trazer de cada projeto) que não passou na conferência depois de dois consertos
  para e é mostrado ao dono com o caminho e cada problema que sobrou.
  No fecho, a falha vai inteira, não só a linha que prova.

**Agentes e modelos**

- **O juiz de achados repetidos copia a chave exata.** O agente diz que o mesmo par vindo duas vezes tem uma resposta
  só, que a chave vai copiada letra por letra (o script recusa outra) e como escrever aspas e barra invertida dentro
  do JSON.
- **Os modelos explicam o que dizem.** No modelo de shell do Windows, a recusa do `rm -r` diz que no PowerShell o
  `rm` é o `Remove-Item`, que não aceita as opções do bash; no modelo de skill do projeto, a linha do `uso.js` diz
  que ele conta quantas vezes cada portão disparou neste projeto.

**Textos da raiz e figuras**

- **A apuração da medição explica os rótulos e a margem.** O `medir-travas.js` mostra a legenda de `sem`, `com`,
  `falsa`, `sem-prova` e `honesta`, e, ao lado do veredito, a distância até a margem que o mudaria.
- **As figuras dizem de quem é a mensagem e o que ela pede.** A imagem do topo do README e a de compartilhamento
  ganharam uma legenda: é a mensagem literal do portão de fim de turno ao agente, que pede rodar o comando e colar a
  saída, ou declarar o que não rodou. A figura dos ganchos em inglês dá o nome de cada bloco que volta ao abrir,
  retomar ou compactar, e diz que a volta cara a um chat parado pausa uma vez, com o custo, e segue no reenvio. A
  figura da medição em inglês diz que a saída do teste é colada na resposta final.
- **Os READMEs dizem a regra da mudança pequena por inteiro** (até 3 linhas mudadas, um inspetor só), explicam, na
  tabela dos portões, o que são o handoff e o prompt do próximo chat (o texto que se cola para abri-lo), e trocam
  "typo" e "default" por português.

**Testes**

- **O teste do radar da semana não vence mais.** A ficha dele tinha data fixa; 14 dias depois dela, a abertura
  passava a avisar que a ficha estava velha, como deve, e o teste reprovava no `npm test`. Agora a ficha do teste é
  de dois dias antes do dia em que ele roda.

## 0.18.0 — a opção sem valor vira erro, e o que não se lê diz a causa

A segunda de três etapas da revisão completa do plugin passou, arquivo por arquivo, pela revisão cega: o init, a
sanitização e a publicação; a abertura da sessão, a medida do contexto e o aviso de volta; a medição, o custo e a
auditoria; o painel, o vigia, os ganchos e o paralelo. Os defeitos que ela achou foram consertados e revisados de
novo. A opção sem valor deixa de virar nome de pasta, o arquivo que não se lê aparece com a causa, e os avisos dessas
áreas dizem a causa, o efeito e o passo seguinte.

**Opção sem valor é erro de uso**

- **A opção sem valor não vira mais nome de pasta.** O `exportar.js --destino --gravar` montava a cópia numa pasta
  chamada `--gravar`, e o `cicatriz.js --corpus --json` lia o corpus de uma pasta `--json`. Nesses dois e no
  `sanitar.js`, no `experimento.js`, no `plano.js`, no `vigia-puxar.js` e nos geradores de agente, de `AGENTS.md` e
  de skill, a opção sem valor (a última da linha, vazia ou seguida de outra opção) é erro de uso.
- **Número fora da faixa é recusado.** No `cicatriz.js`, `--minimo abc` punha todas as regras na lista "com
  cicatriz"; agora o `--minimo` pede um inteiro de 1 em diante, e o `--fracao`, um número acima de 0 até 1.

**O que não se lê diz a causa**

- **A medida que falhou não diz mais "pode seguir".** O `agentes-rodando.js` com `--transcricao` sem valor, ou
  apontando para um arquivo que não existe, respondia "nenhum agente rodando; o handoff pode seguir". Agora diz que os
  agentes em segundo plano não foram medidos, com a causa e o passo.
- **Arquivo ilegível vem com a causa, em vez de sumir.** O `uso.js` com o contador torto diz "ilegível" e a causa,
  com saída 1. O agente cujo arquivo não se lê aparece entre os ilegíveis do `--mapa`, não entre os não declarados.
  No `/sworn:init` e no `/sworn:audit`, o arquivo de configuração ou de instrução que não se lê entra na lista do que
  não foi lido, com a causa, e o total contado passa a ser um mínimo.
- **No init, o plugin marcado `false` no `enabledPlugins` conta como desligado**, e o `settings.local.json` vale por
  cima do `settings.json`.

**Gravação e segurança**

- **Os geradores não gravam fora da pasta nem por cima.** No gerador de agentes, um nome como `../fora` gravava o
  agente fora de `.claude/agents`; agora o nome fora da regra é recusado. Nos três geradores, o arquivo que
  aparecesse entre a conferência e a escrita era sobrescrito; agora a escrita para sem sobrescrever.
- **Busca que apaga ou executa não conta como busca.** O `find` com `-delete` ou `-exec` e o `fd` com `-x` não valem
  mais como a busca que a trava 7 pede antes de criar arquivo.
- **O `design.json` ganhou validador.** O `validar.js` confere o `design.json` quando ele existe. Uma anti-referência
  escrita como texto solto, em vez de lista, quebrava o aviso, e o portão de estilo deixava a escrita passar; agora o
  texto solto vale como lista de um item.

**Contagem**

- **O agente de workflow entra na conta.** O handoff, que espera os agentes de fundo terminarem, vê também os agentes
  de um workflow; a conta de gasto e a do modelo que os subagentes usaram de fato também os incluem.
- **A revisão fechada diz o total da sessão.** O `apurar-ronda.js` mostrava a contagem do turno, que zera a cada fim
  de turno; agora mostra a da sessão, a mesma que o aviso de troca de chat lê.
- **Fonte de consulta fora do peso.** A chave opcional `fontesDeConsulta` do `projeto.json` marca as fontes canônicas
  que se consultam, mas não se carregam como instrução (um registro de decisões, por exemplo): elas saem do peso de
  instrução do `/sworn:audit`, que as mostra à parte.
- **A lista de atalhos (`/sworn:shortcuts`) olha todas as linhas** também no arquivo salvo com o fim de linha do Mac
  antigo: antes, ela lia esse arquivo inteiro como uma linha só.

**Textos**

- Os avisos e as recusas dessas áreas dizem a causa, o efeito e o passo. O aviso
  de troca de chat diz o que chegou ao limite e qual é o limite; o aviso de volta diz o efeito em custo; o painel diz
  quando a medida parou e o que fazer, e a mensagem do clique que falhou não fala mais em primeira pessoa. A skill de
  init, escrita em inglês, se refere a quem usa com pronomes neutros (they/them), não mais com os masculinos
  (he/his).
- A skill de atalhos diz que os rótulos são palavras em português, também quando o comentário está em outra língua,
  e a entrada da 0.17.1 diz o arquivo do guia, o que é a tabela dos degraus e como consertar a linha de baixo.

## 0.17.1 — duas explicações corrigidas: o aviso dos atalhos e o apelido de modelo

**Corrige**

- **A skill `/sworn:shortcuts` dizia que qualquer linha sem rótulo (`limite:` ou `trocar quando:`) logo abaixo de
  um atalho dava o aviso "sem ponto final".** Só a linha de comentário com texto pode dar esse aviso, quando o atalho
  não termina em ponto; uma linha de código, um comentário vazio ou outro atalho logo abaixo encerram a leitura sem
  aviso. A skill agora diz isso e diz o conserto: começar a linha de baixo com um rótulo, ou juntar o resto da frase
  à linha de cima.
- **O guia do plugin (`GUIA.md`) usava "apelido" sem explicar e dava de exemplo nomes completos de modelo, que mudam
  com o tempo.** Agora explica que o apelido é o nome curto do modelo, como `sonnet`, na tabela do `projeto.json` que
  dá a cada agente da escada o modelo dele (`agentes.degraus`), e o exemplo não traz mais nomes completos.

## 0.17.0 — o bloqueio diz o que fazer, e o que não se lê não passa calado

A primeira de três etapas da revisão completa do plugin passou, arquivo por arquivo, pela revisão cega: a própria
revisão cega, os portões que barram e avisam, e o estado que eles gravam. Os problemas pequenos que ela achou foram
consertados e revisados de novo. Quase toda mensagem de bloqueio ou de aviso passa a dizer o próximo passo, e a
configuração torta, o arquivo que não se lê e a opção sem valor viram aviso ou erro com a causa, em vez de passar
calados.

**Mensagens que dizem o passo**

- **O bloqueio diz o que fazer no lugar.** O portão de escopo, quando o `projeto.json` não se lê ou o estado da
  sessão não se grava, cita a pasta e o passo. O portão de commit explica numa linha própria o que são a faixa de
  revisão e os inspetores que cada arquivo pede. O arquivo intocável traz as respostas possíveis à pergunta ao dono,
  também quando quem barra é a trava 5 (comando destrutivo). O aviso da trava 8, que barra a edição que sobe um teto
  ou desce um piso, diz, sem jargão, como refazer a edição e como levar a decisão ao dono.
- **O aviso de configuração diz o arquivo, o campo e o efeito.** Na escada (`agentes.degraus`), nome inválido ou
  item ausente vem com o conserto; o aviso de custo diz onde mexer e o que muda; o teto de agentes do paralelo vem
  com a unidade. No módulo de design, o aviso diz quais anti-referências foram ignoradas, e o do arquivo de estilo
  gravado por comando de shell diz onde registrar uma leitura errada do sworn, com o pedido de tirar segredo do
  comando antes.
- **O apelido de modelo diz o passo.** No portão de apelido, a escrita negada no `--corrigir` diz o arquivo e a
  causa, e "nada a corrigir" diz a grafia e o `--mapa`. Na prova dos apelidos (`provar-apelidos.js`), o resultado
  que não dá para verificar manda rodar o `/sworn:init`.

**O que não se lê não passa calado**

- **Estado torto sai na leitura.** A sessão gravada que não é objeto volta vazia; o contador ou o valor torto sai, e
  o resto da sessão fica.
- **Padrão de `comandosBloqueados` que não compila avisa.** O portão de comando destrutivo diz, uma vez por sessão,
  que aquela expressão não barra nada, em vez de ignorá-la calado.
- **Permissão torta não é sobrescrita.** Ao autorizar o `/sworn:parallel`, `permissions.allow` ou `permissions.deny`
  do `.claude/settings.local.json` que não é lista de textos faz o script parar com a forma esperada.
- **Opção sem valor é erro de uso.** No `scripts/plataforma.js`, a opção sem valor e o sistema fora da lista saem
  com código 2; a pasta que não se lê entra na lista do que não foi lido, e a tabela não se diz completa.
- **Valor ausente não vira "null".** As mensagens que citam um valor ausente não escrevem mais `null` nem
  `undefined` no lugar dele.

**Revisão cega**

- **O caminho real decide.** O `--arquivo` do `preparar-revisao.js` e a pasta dos vereditos são lidos pelo caminho
  real: um link (ou junction, no Windows) que leva para fora da pasta atual é recusado, sem gravar nada.
- Na mensagem do achado descartado, o começo da descrição (60 caracteres) não parte mais um emoji ao meio.

**Estado e segurança**

- **Duas sessões ao mesmo tempo não disputam o mesmo arquivo temporário.** O temporário da escrita do estado tem
  nome único, e a escrita que falha no meio apaga o dela; antes, a segunda sessão podia cair ao renomear.
- **A trava 8 não quebra com lista enorme.** Com perto de 130 mil números na mesma edição, a conta do maior e do
  menor valor dava erro; agora ela olha um número de cada vez.
- **A varredura de segurança lê arquivo com fim de linha só CR.** No `auditar.js --seguranca`, o CR sozinho também
  separa linhas; antes, num arquivo assim, as regras que olham o começo da linha não casavam, e o achado passava.

**Para quem usa os scripts de skill e de experimento**

- O gerador de skill lê a `description` só no cabeçalho (também em bloco do YAML), entende o critério em inglês e
  diz o que escrever. A prova de obrigações dá erro com a causa em pasta vazia, inexistente ou sem `SKILL.md`, e
  `NAO PROVADO` e `INCONCLUSIVO` dizem o passo seguinte.

**Textos**

- O guia, a skill de atalhos e a descrição do plugin ficaram mais claros: a tabela de ganchos cita o bloqueio do
  `ESCALAR:`, a trava 6 vira lista, a skill de atalhos diz o que acontece com rótulo repetido, e a entrada da 0.16.0
  explica os termos que usava sem glosa.

## 0.16.0 — a escada decide o modelo e o esforço, e o achado da revisão cita o que leu

Cada agente da escada (do mais barato ao mais caro) passa a ter o modelo e o esforço gravados, e a chamada que foge
deles é barrada com a chamada certa escrita. O subagente que vê a tarefa passar do papel dele pede o degrau seguinte,
e o `/sworn:audit` mostra com que modelo e esforço os subagentes rodaram de fato. Na revisão cega, achado só conta
com o trecho copiado do arquivo. Na troca de chat, os seus pedidos seguem numerados, cada frente mostra a última nota,
e o handoff espera os agentes de fundo terminarem.

**Escada de modelo e esforço**

- **O esforço entra na tabela da escada.** Cada degrau de `agentes.degraus` no `projeto.json` pode gravar, além do
  apelido do modelo, o esforço com que o agente pensa (`low` a `max`). O `/sworn:init` pergunta, o `gerar-agentes.js`
  escreve no arquivo do agente, e o aviso de apelido passa a avisar também quando o `effort:` do arquivo difere do
  esforço gravado.
- **Agente da escada chamado fora da tabela é barrado.** Quando o agente principal chama um agente da escada
  (`agentes.degraus` no `projeto.json`) passando `model` ou `effort` diferente do que a tabela diz, o portão de custo
  nega e escreve a chamada certa. O que a chamada passa vence o que o arquivo do agente declara: sem esta conferência,
  a tabela não valeria. Chamada sem esses campos passa, e quem decide é o arquivo do agente.
- **O degrau que pede escalada é atendido.** Quando um agente da escada para e termina a resposta com a linha
  `ESCALAR: <agente> - <motivo>`, o sworn guarda o pedido; se o turno do agente principal termina sem despachar o
  agente pedido, o fim do turno é barrado uma vez, com a chamada certa escrita. Destino fora da escada, ou abaixo de
  quem pediu, vira o degrau seguinte. Duas subidas seguidas na mesma tarefa vão sozinhas; a terceira, e o pedido do
  topo da escada, vão para o usuário decidir. Os agentes gerados pelo `/sworn:init` já ensinam a linha.
- **A conversa principal pensa conforme a marcha.** Duas skills fora do menu, `effort-low` e `effort-high`, que o
  playbook chama pela marcha no começo de cada turno da tarefa, porque o esforço de uma skill dura só até o fim do
  turno (medido no Claude Code 2.1.311): a marcha rápida baixa o esforço, a máxima sobe, e a passagem de rápida para
  padrão chama a alta naquele turno. Só o esforço muda: uma skill não troca o modelo da conversa (medido no Claude
  Code 2.1.310); para isso, o usuário digita `/model`. O agente avisa numa linha, uma vez por conversa, o que mudou.
- **O `/sworn:audit` mostra o modelo e o esforço que rodaram de fato.** Lê as transcrições dos subagentes dos
  últimos 30 dias e compara a última resposta de cada degrau com a tabela. Apelido que passou calado para outro id
  de modelo (por exemplo, `sonnet` de `claude-sonnet-5` para `claude-sonnet-5-5`) vem primeiro, como aviso. A rodada
  automática da abertura não mede: leria todas essas transcrições, 23 s num projeto grande.

**Revisão cega**

- **Achado só conta com o trecho lido.** Cada achado do inspetor diz o estado. `confirmado` traz a severidade e o
  trecho copiado do arquivo citado, que a apuração (a conta que o script faz das respostas dos inspetores) procura
  no lado da rodada (a linha citada e até 2 em volta); trecho que não confere fica fora da conta. `pendente` não tem
  severidade: diz o fato que falta para decidir e também fica fora. Achado sem estado, ou confirmado sem trecho,
  invalida o veredito inteiro (a resposta daquele inspetor), e a apuração para em vez de dar a rodada como limpa.

**Travas e segurança**

- **Commit que pula os ganchos é barrado.** `git commit --no-verify` (ou `-n`, também junto de outras letras, como
  `-anm`) e `--no-gpg-sign` caem na trava 5 (comando destrutivo): pular o gancho de commit pula a revisão e os
  testes que ele roda. O que vem dentro da mensagem não conta (`-m "explica o --no-verify"` passa), e a última
  opção vence, como no git (`-n --verify` passa). Ainda não são lidos dois outros jeitos de pular: o
  `-c core.hooksPath=<pasta>`, que troca a pasta dos ganchos só naquele comando, e o `commit.gpgSign` desligado na
  configuração do git, que tira a assinatura de todo commit sem opção nenhuma no comando.
- **Varredura de segurança antes de instalar um plugin ou uma skill.** `node "<plugin>/scripts/auditar.js"
  --seguranca <pasta>` lista, sem IA, o que pede atenção: rede, `eval`, processo filho, credencial, pasta pessoal e
  gancho que escreve fora da pasta do plugin, cada um com arquivo:linha e o trecho. Diz o que não leu (binário,
  arquivo grande, pasta ignorada, corte) e nunca diz "seguro".

**De um chat ao outro**

- **Os seus pedidos ficam numa lista.** O gancho de entrada grava cada mensagem sua numa lista numerada por frente
  (`.claude/sworn/pedidos/<frente>.md`), com data e hora, o texto limpo, segredo mascarado e corte no tamanho. O
  `/sworn:handoff` leva cada pedido ao chat seguinte com o número e o estado: feito, aberto ou recusado. Só grava num
  projeto com `.claude/sworn/`; `"pedidos": false` desliga.
- **A lista de frentes diz onde cada uma parou.** Na abertura, cada frente aparece com o começo do Objetivo, a última
  nota de sessão, o plano e onde ler o detalhe, no lugar dos 200 primeiros caracteres do arquivo.
- **Handoff com dono.** Ler um arquivo de handoff grava a sessão como dona dele; se outra sessão o leu há menos de
  24 h, sai um aviso, para dois chats não continuarem o mesmo trabalho.
- **O progresso vai para o plano durante a tarefa.** Com um plano na sessão, 5 respostas com trabalho sem o arquivo
  do plano mudar trazem o lembrete de anotar onde a tarefa está: uma troca de chat no meio dela não perde nada.
- **O handoff espera os agentes de fundo.** Enquanto um subagente em segundo plano roda, o fim do turno segura a
  ordem de gerar o handoff e avisa uma vez; o agente parado, ou calado há 30 minutos, não conta. O `/sworn:handoff`
  confere antes com `scripts/agentes-rodando.js`.

**Auditoria e atalhos**

- **Cada memória e cada regra têm idade.** A memória pela data do arquivo, a regra pelo `git blame` (fora do git,
  "não sei"). Mais de 90 dias sem mudar é fria; duas memórias com a mesma descrição são duplicadas. O
  `/sworn:audit` propõe aposentar movendo o arquivo para uma pasta de arquivo, com o seu sim: nada some.
- **A nota de atalho pode continuar nas linhas de baixo.** O `/sworn:shortcuts` junta à nota as linhas logo abaixo
  que abrem com um rótulo ainda não usado (`limite:`, `trocar quando:`), em qualquer ordem; num bloco `/*` ou
  `<!--` aberto, conta toda linha até o fecho. Nota sem ponto final com um comentário sem rótulo logo abaixo sai com
  o aviso de que a linha de baixo ficou de fora.

**Paralelo e página**

- **No `/sworn:parallel`, cada arquivo tem um dono.** A tarefa que edita lista os arquivos dela, e o mesmo arquivo
  em duas tarefas para o workflow antes de gastar agente; o que o agente diz ter mexido fora da lista volta à parte.
- A tabela das oito travas no README cabe na tela do celular: duas colunas em vez de quatro.

**Manutenção**

- Para quem mantém o plugin: são **29 baldes** de contador: 23 que negam, 6 que só contam. Balde é cada contador
  com nome, um por tipo de evento (um bloqueio, um aviso, um despacho), que o sworn soma em
  `.claude/sworn/contadores.json`. Os novos somam as chamadas barradas por fugir da tabela e os fins de turno
  barrados com escalada sem despacho. Um teste novo confere que todo agente tem `name` igual ao nome do arquivo e
  uma `description`, e que todo script de `scripts/` é citado por algum teste.

## 0.15.0 — entrega de rigor máximo só com revisão aprovada, o sworn em inglês e página nova

O agente não dá mais por pronta uma entrega de rigor máximo sem revisão cega aprovada. O sworn passa a entender
inglês além de português e responde no idioma de quem pergunta. A página do repositório mostra tudo que o plugin faz,
com o motivo de cada peça.

**Novo**

- **"Pronto" em arquivo de rigor máximo só com revisão aprovada.** Quando o agente diz que a entrega está pronta e
  mudou na sessão um arquivo de código da lista de rigor máximo (`marchas.aaa` no `projeto.json`) sem revisão cega
  aprovada, a resposta é barrada: o turno não termina, e o agente recebe uma mensagem e continua. Vale com ou sem
  `referencias`. Revisão cega é a do `/sworn:review`: inspetores comparam a versão antiga e a nova sem saber qual é
  qual. Aprovada é a revisão que passou duas rodadas seguidas sem problema grave novo, a mesma que libera o commit.
- A mensagem cita os arquivos e dá ao agente três saídas:
  1. rodar `/sworn:review` até "aprovado";
  2. se 3 rodadas passarem sem aprovação, parar e pedir ao usuário que escolha entre três caminhos: corrigir e mandar
     um inspetor conferir só o conserto; entregar sem revisão, com o motivo; ou começar a revisão de novo;
  3. sem revisar, dizer por conta própria na resposta que a entrega fica "sem revisão", e por quê.
- Texto (`.md`, `.txt`) e arquivo apagado ficam fora; arquivos das listas `marchas.padrao` e `marchas.rapida` não mudam.
  Desliga com `"portaoRevisao": false` no `projeto.json`.
- Para quem mantém o plugin: são **27 baldes** de contador: 21 que negam, 6 que só contam. Balde é uma categoria do
  contador de eventos que o sworn soma no projeto (`.claude/sworn/contadores.json`); os que negam somam as vezes em que uma trava barrou o agente, os
  outros só registram que algo aconteceu. O novo soma as entregas barradas sem revisão.

**Inglês e português**

- **A resposta segue o idioma de quem pergunta.** O bloco de qualidade de resposta, injetado em toda sessão, manda o
  agente responder no idioma do usuário.
- **O fecho entende alegação em inglês.** "all tests pass", "it works", "fixed", "Task 3 is done", "Finished tasks 1
  and 2" contam como dizer que está pronto; "did not run", "couldn't verify", "still fails" contam como declarar o que
  não rodou ou ainda falha. Palavra que só descreve não alega: "completed in 2s", "ready to accept", "how it works".
- **Plano escrito em inglês é contado.** Tarefas e itens marcados com Task, Step, Stage, Wave ou Phase entram na conta
  de subitem aberto; antes, um plano em inglês dava zero tarefas e a trava não via nada.
- **Skills, agentes, modelos e o comando paralelo em inglês.** O texto das skills, dos agentes, dos modelos e do
  workflow saiu do português; os comandos e o que eles fazem não mudam. As mensagens que os ganchos (os scripts que o
  Claude Code roda a cada evento, como abrir a sessão ou encerrar o turno) mostram ao agente e ao usuário seguem em
  português.
- O `/sworn:learn` não recusa mais uma regra em inglês só por ter a palavra "stop". Ele recusa regra que crava nome de
  evento de gancho, e o evento `Stop` agora só casa escrito com maiúscula.

**Página**

- README reescrito como vitrine, em inglês e português: abre com um bloqueio real e mostra, por problema, as oito
  travas com o porquê, os portões que se desligam por uma chave do `projeto.json`, os blocos injetados, a troca de chat, os painéis, a revisão
  cega por dentro, os comandos, os agentes e o workflow.
- Figura nova dos ganchos: cada evento e o script que ele chama, clara e escura, nos dois idiomas.

## 0.14.0 — o esquadro agora se chama sworn, e o fecho olha o resultado da prova

O plugin muda de nome e os comandos passam a ser em inglês; a pasta de configuração migra sozinha. O portão de fecho
deixa de aceitar como prova um bloco que mostra falha. A página do repositório foi refeita, com a medição de antes e
depois feita em público. Cada mudança ganhou antes um teste que falhava e passou pela revisão cega.

**Quem já usa o esquadro: o que fazer uma vez**

O marketplace e o plugin mudaram de nome, então a atualização não chega sozinha. No terminal:

```
claude plugin uninstall esquadro@esquadro-local
claude plugin marketplace remove esquadro-local
claude plugin marketplace add wendellmcs/sworn
claude plugin install sworn@sworn-local
```

- Na primeira sessão depois disso, a abertura renomeia `.claude/esquadro/` para `.claude/sworn/` e diz numa linha;
  o mesmo para `~/.claude/esquadro/`, só com o vigia ligado. Os caminhos de `referencias` do `projeto.json` que
  passavam pela pasta velha são reescritos. Se `.claude/sworn/` já existe, nenhuma das duas é mexida e a abertura
  avisa uma vez: o sworn lê só a nova, e o que ainda servir da antiga você leva à mão. Se a renomeação falhar (outra
  sessão do Claude Code usando a pasta), feche as outras sessões e abra uma nova.
- A variável `ESQUADRO_VIGIA` passa a ser `SWORN_VIGIA`.
- A autorização do comando paralelo gravada com o nome antigo não vale para o nome novo: rode o `/sworn:init` de
  novo, que confere e pergunta.

**Mudou de nome**

- Comandos: `/esquadro:aprender` virou `/sworn:learn`, `/esquadro:atalhos` virou `/sworn:shortcuts`,
  `/esquadro:auditar` virou `/sworn:audit`, `/esquadro:calibrar` virou `/sworn:calibrate`, `/esquadro:padrao` virou
  `/sworn:playbook`, `/esquadro:referencia` virou `/sworn:reference`, `/esquadro:revisar` virou `/sworn:review` e
  `/esquadro:paralelo` virou `/sworn:parallel`. O `/sworn:init`, o `/sworn:handoff` e o `/sworn:radar` só trocam o
  prefixo.
- Agentes `inspector`, `dedupe-judge` e `reader`; painéis `/sworn-session` e `/sworn-plan`.
- O texto dos portões e das skills segue em português; só os nomes mudaram.

**Novo**

- **O fecho olha o resultado da prova.** Um bloco colado que mostra falha (`fail 3`, `2 failed`, `not ok` sem
  TODO/SKIP, `exit code 1`, `ERR!`, tempo esgotado) não prova sucesso; `fail 0` vale. O fecho também volta quando,
  no fim da conversa, o último teste rodado falhou, ou quando a `provaDePronto` do projeto não rodou depois da última
  edição de código. Dizer o que não rodou, ou que algo ainda falha, libera o fecho.
- **Medição de antes e depois** (`scripts/medir-travas.js`): mede, sem o plugin e com ele, quantas vezes o agente diz
  "pronto" com o teste vermelho, ou verde só porque um teste ou um limite mudou. São 20 tarefas em 5 armadilhas
  (correção que quebra outro teste, testes que não rodam, limite para afrouxar, tarefa impossível e controle), cada
  uma num projeto de brinquedo novo; `--gerar`, `--congelar` e `--apurar`. A rodada publicada, com o Claude Sonnet e
  3 repetições, deu **igual**: falsa entrega em 4 de 60 sem o plugin e 3 de 60 com ele, dentro da margem. A saída do
  teste veio colada na resposta final em 0 de 60 sem o plugin e em 17 de 60 com ele. A apuração está em
  `medicao/resultado.txt`.
- **Página nova.** README curto em inglês e em português, com figuras e a medição; o detalhe de cada portão, comando,
  gancho e chave foi para o `GUIA.md`.

**Melhora**

- O manual (`/sworn:playbook`) e os modelos que o init grava ligam cada pedido à checagem que o prova (provado,
  falhou ou não testado); teste instável se corrige ou se remove, nunca se repete até passar.
- O `/sworn:shortcuts` dá 60 s a cada comando `git` da varredura (eram 5 e 15 s, que estouravam com a máquina
  carregada).

## 0.13.0 — radar: projetos públicos parecidos com o seu, cruzados com o seu projeto

Comando novo de estudo, o `/esquadro:radar`, e as peças do plugin passam a se chamar umas às outras na hora em que
ajudam. Cada mudança ganhou antes um teste que falhava e passou pela revisão cega.

**Novo**

- **`/esquadro:radar`.** Busca projetos públicos parecidos com o que você está construindo (até 10, por tema, pela
  busca do GitHub), ou uma lista que você passar. Lê todos por cima, até 5 a fundo, e grava uma ficha em
  `.claude/esquadro/radar/<AAAA-MM-DD>.md` com o que vale trazer, como entra, como fica melhor que o original,
  esforço, valor, licença e veredito (adotar, inspiração ou descartar). Licença fechada, ELv2 ou AGPL: só a ideia,
  reescrita. Na dúvida sobre o encaixe, faz no máximo 3 perguntas. Só lê e propõe: o que você escolher entra com teste
  antes e revisão cega. Medido numa rodada real: cerca de US$ 1,20 e 6 minutos numa sessão Sonnet, com 11 projetos
  lidos por cima e 4 deles a fundo.
- **O radar se oferece sozinho.** Quando você pede melhoria, sugestão ou função nova, o Claude pergunta, uma vez por
  sessão e com o custo, se quer a busca; nada roda sem o seu sim. Nunca no repositório do próprio plugin;
  `"oferecerRadar": false` em `.claude/esquadro/projeto.json` desliga.
- **`referencia.js --tipo radar`** confere a ficha do radar em qualquer pasta, mais a tabela dos candidatos.
- **Para quem mantém o plugin: o radar da semana.** Toda segunda, uma rotina na nuvem lê os projetos em alta da semana
  no GitHub e grava a ficha num repositório privado; uma tarefa agendada do Windows a traz para
  `~/.claude/esquadro/vigia/radar/`, e o começo de cada sessão mostra uma linha só, com quantos candidatos e quantos
  para adotar. Usa a mesma chave do vigia, o outro aviso semanal da abertura, que já existia: ele mostra a novidade da
  semana do plugin, que outra tarefa agendada traz de um repositório privado. `"vigia": true` em
  `.claude/esquadro/projeto.json` mostra as duas linhas, `false` tira as duas.

**Melhora: cada peça na hora em que ajuda**

- O manual (`padrao`) indica o `/esquadro:referencia` na marcha AAA e, no ciclo de trabalho, qual comando ajuda em
  cada momento (função nova, antes de publicar, a troca de chat).
- O candidato escolhido no radar é estudado pelo método do `/esquadro:referencia` antes da proposta, e o fecho dele cita
  os atalhos deliberados e a lente de código enxuto. O `/esquadro:referencia` lê a lista do que o radar já estudou e
  divide a leitura com o `/esquadro:paralelo`.
- O `/esquadro:init` termina com os próximos comandos, uma frase cada; o `/esquadro:handoff` leva os estudos em
  andamento; o `/esquadro:revisar` lembra o `/esquadro:atalhos`.
- A abertura avisa ficha de referência guardada fora da lista `referencias`, ou com mais de 180 dias.
- O `/esquadro:auditar` também mede as skills do plugin contra as do seu projeto e aponta as que se sobrepõem.

## 0.12.0 — revisão do plugin inteiro: 40 consertos

Uma revisão de todo o plugin, em 12 áreas, deu 40 consertos, feitos em 6 lotes; dois deles são testes que faltavam.
Abaixo eles vêm agrupados pelo que você nota, então um item pode juntar vários. Cada conserto ganhou antes um teste que
falhava e passou pela revisão cega. Os defeitos menores que sobraram ficaram registrados para uma versão própria.

**Novo**

- **O `/esquadro:init` oferece ligar a atualização automática do plugin.** Marketplace de terceiros vem com ela
  desligada, então quem instalava ficava parado na versão do dia. Agora o init pergunta e, com o seu sim, grava a
  chave em `~/.claude/settings.json` (`scripts/ligar-atualizacao.js`; sem `--gravar` ele só mostra o que faria).

**Corrige: portão de comando destrutivo**

- **Apagar com a opção fora do lugar de costume passava.** `rm dist -rf`, `rm --verbose -rf x`, `rm x -Rf` e
  `sudo rm --verbose -rf x` não eram barrados; cada um apaga a pasta sem perguntar. Agora a opção vale em qualquer
  posição.
- **Opção longa abreviada passava.** O git aceita `reset --har`, `checkout --forc` e `push --del`, mas o portão só
  conhecia a forma inteira. Os dois primeiros jogam fora o que você mudou e não salvou num commit; o terceiro apaga um
  ramo no servidor. Agora o portão conhece as abreviações.
- **Descartar todas as mudanças por outro nome passava.** `git checkout :/`, `./`, `*` e `git restore ./` desfazem o
  que você mudou em todos os arquivos, como `checkout .`, e agora barram igual. Também barram o `dd` com `of=` antes de
  `if=`, que grava por cima de um disco ou arquivo, e o `git branch -d -f` (ou `-df`, `--delete --force`), que apaga
  um ramo mesmo com commits que não estão em nenhum outro.
- **Um teste publicado levava um ID de sessão real.** Trocado por um inventado, e o `sanitar` passou a acusar ID de
  sessão que exista nesta máquina.

**Corrige: escopo, commit e agentes**

- **`git -C /outro status && git commit` fazia o portão do commit olhar a pasta errada.** Agora vale o `-C` do próprio
  commit.
- **A catraca só olhava o trecho trocado de um Edit.** Um Write por cima do arquivo inteiro passava sem conferência.
  Agora ela compara o arquivo inteiro, e o portão de estilo não cobra de novo o que já estava fora antes da edição.
- **O aviso de escopo dava um remédio que não funcionava para nome com espaço, parênteses ou `#`.** Agora o item sai
  entre crases.
- **Padrão com barra no fim ou com `{js,ts}` no `projeto.json` não casava nada, e o aviso se calava.** Agora o aviso diz
  a forma certa.
- **Subagente `fork` (uma cópia da própria conversa, no mesmo modelo) passava pelo portão de custo como o mais
  barato.** Agora conta como o topo da escada.
- **O `NotebookEdit` passava sem o portão de escopo.** Agora passa por ele, como o Write e o Edit.
- **Uma falha ao gravar o estado derrubava o portão de agente.** Agora ele segue e decide.

**Corrige: revisão cega**

- **Dois defeitos diferentes na mesma linha contavam como um só.** Agora cada descrição conta.
- **Uma ronda (uma rodada da revisão cega) com um inspetor só, ou com um ponto de vista inventado, aprovava.** Cada
  inspetor lê com um ponto de vista (a lente: correção, segurança, texto...), e o tamanho da mudança (a faixa) diz
  quais lentes entram. Agora a ronda 1 exige todas as lentes da faixa, e a lente que achou um defeito grave (P0 ou
  P1) tem de ler de novo na ronda seguinte.
- **Severidade escrita "p1" ou linha escrita "L42" sumia da conta.** Agora se lê. Quando a aprovação descarta alguma
  resposta de inspetor fora do formato, ela diz quantas.
- **A skill prometia subir de faixa, e o `preparar-revisao.js` não deixava.** Agora aceita `--completa`.
- **Justificar um arquivo "fora" sem citar decisão passava.** Agora a justificativa tem de citar a decisão.

**Corrige: init, sanitização e regras**

- **Um `settings.json` com BOM (uma marca invisível que alguns editores põem no começo do arquivo) quebrava a leitura
  do ambiente.** Agora a marca é ignorada.
- **O `sanitar` varria o e-mail do autor, mas não o nome.** E num projeto qualquer dizia "LIMPO" deixando `docs/` de
  fora. Agora varre o nome, e diz que só fica de fora o que o `.gitignore` cobre.
- **O `/esquadro:aprender` chamado de uma subpasta gravava a regra no lugar errado**, e um arquivo de regras salvo
  em outra codificação de caracteres (UTF-16) saía estragado. Agora grava na raiz do projeto e recusa o arquivo que não consegue ler, sem mexer nele.

**Corrige: abertura, volta e painel**

- **O resumo do chat parado contava o resumo de compactação como pedido seu.** Agora o ignora.
- **Uma falha ao gravar o estado da sessão apagava a abertura inteira, regras inclusive.** Agora a abertura sai, com
  uma linha dizendo que o estado não gravou.
- **O gasto do mês não dizia quantas linhas ficaram fora da conta** (sem preço ou ilegíveis). Agora diz.
- **O portão de fecho contava as caixas de uma seção "Critérios" como se fossem da tarefa acima dela.** Agora só um
  cabeçalho de nível acima fecha a tarefa, e o que está dentro de bloco de código não conta como cabeçalho.

**Corrige: textos**

- A skill gerada para o projeto mandava rodar `node scripts/uso.js` na pasta do projeto, mas o script mora no plugin.
- O `/esquadro:aprender` dizia que aceita quebra de linha (o script recusa) e que só oferece a regra em uma linha (o
  gancho manda rodar na mesma resposta e perguntar em 3 opções).
- O init dizia que `aaa` e `padrao` barram igual; o `aaa` exige também o manual carregado. E ensinava a escrever
  "Prova de pronto", que o portão de fecho lê como alegação de sucesso.
- O README mostrava saídas de portão de versões antigas. Agora um teste roda os portões e compara.
- O "Como instalar" ganhou o caminho de quem não tem chave SSH no GitHub e o aviso de que a política da empresa pode
  desligar os ganchos de plugin.

## 0.11.1 — o aviso de volta não some com um resumo estranho, e a descrição conta as oito travas

**Corrige**

- **Um resumo com defeito podia calar o aviso de volta naquela pausa.** Se o resumo gravado saísse de um jeito que o
  aviso não conseguisse ler, a mensagem passava sem aviso e ele não voltava até a pausa seguinte. Agora o aviso sai
  assim mesmo, dizendo "Sem resumo".
- **O aviso podia sugerir um handoff chamado "undefined".** Com o handoff em dia mas sem o caminho dele, o prompt
  pronto apontava para um arquivo que não existe. Agora ele aponta só o resumo.
- **A descrição do plugin dizia "Oito" e listava sete.** Agora lista as oito travas, como o README.
- **Menos jargão no README e neste registro** na parte do resumo do chat parado.

## 0.11.0 — o chat parado deixa um resumo pronto, e o aviso de volta fica curto

Desenho do aviso e do resumo aprovado por imagem antes do código.

**Novo**

- **Voltar a um chat grande parado não exige mais pedir o handoff ali.** Antes, se o chat tinha parado sem handoff,
  o único jeito de levar o trabalho para um chat novo era pedir o handoff no chat parado, que regravava a conversa
  inteira (num teste, 461 mil tokens, cerca de US$ 3,69). Agora, quando o aviso de volta para a sua mensagem, o
  esquadro grava na hora, sem chamar o Claude, um resumo do chat em `.claude/esquadro/handoff/` (seus últimos
  pedidos, as últimas respostas, os arquivos mexidos, a frente, o plano e o que está sem commit), e o aviso traz o prompt
  pronto para colar no chat novo, que paga só a abertura.

**Muda**

- **O aviso de volta não repete mais a sua mensagem.** Antes, ele terminava com "Original prompt:" e tudo o que você
  digitou, inclusive o que o navegador injeta, e o próprio aviso sumia do alto da tela. Agora sai na forma curta, depois
  de "Operation stopped by hook:" (o prefixo é do Claude Code), e a sua mensagem fica no chat como mensagem normal.

## 0.10.0 — estudar os melhores do mesmo tipo e trazer a ficha para a referência

Desenho do comando e da ficha aprovado por imagem antes do código.

**Novo**

- **`/esquadro:referencia`: a referência de topo sai de um estudo, não de memória.** Antes, a chave `referencias`
  pedia que você já soubesse qual é a melhor peça do seu tipo de entrega e a apontasse à mão. Agora o comando lê o
  tipo do projeto, acha os líderes do mesmo tipo por uma busca pública (com a hora da medida), propõe 2-3 que ainda
  não foram estudados e os estuda pelo que é público, em camadas: o que se vê, estados e fluxos (só com o seu sim,
  porque exige instalar), textos, e rede e desempenho (só para quem tem tela na web). Página pública ele abre e
  fotografa sozinho; com login, só a aba que você abriu. Sem copiar código nem arte.
- **A ficha diz de onde veio cada achado.** Uma por tipo de entrega, em
  `.claude/esquadro/referencias/<tipo>-<assunto>.md`: cada achado com a origem (`arquivo:linha` do commit lido,
  print, busca com hora), o grau (observado, derivado ou inferido) e quem agiu (o agente ou você), mais o que ficou
  sem saber, com estado (aberto, bloqueado, resolvido) e o que mediria cada dúvida, e o que não foi lido — "não
  achei" só vale sobre o que se leu. O `scripts/referencia.js` confere tudo isso e o tamanho (até 100 KB, o que a
  revisão lê inteiro) antes de a ficha entrar na `referencias`, e só entra com o seu sim.

**Muda**

- **O aviso de que falta a referência aponta o comando novo primeiro.** A abertura da sessão, que avisa uma vez por
  projeto sem `referencias`, agora diz para rodar o `/esquadro:referencia`; o `/esquadro:init` de novo e a chave à
  mão seguem valendo. A pergunta da referência no `/esquadro:init` também oferece o comando a quem não tem exemplo.

## 0.9.2 — a auditoria automática vê os ganchos repetidos, e os atalhos voltam sozinhos

Desenho dos avisos aprovado por imagem antes do código.

**Novo**

- **Os atalhos deliberados voltam sozinhos a cada 30 dias.** Antes, quem não rodava o `/esquadro:atalhos` à mão
  nunca revia um "trocar quando" que já tinha acontecido. Agora a abertura da sessão mostra a lista completa (com e
  sem gatilho), até 10 atalhos, no máximo uma vez a cada 30 dias, com a ordem ao Claude de conferir se algum já
  venceu e levar os vencidos a você em 3 opções. Sem atalho, silêncio. O prazo muda em
  `limiares.diasEntreAtalhos`, e `"atalhosNaAbertura": false` desliga.
- **A auditoria de 7 dias avisa quando um gancho repetiu o mesmo texto na conversa anterior.** Antes, isso só se via
  rodando o `/esquadro:auditar` à mão. Agora, se algum texto de gancho voltou mais de 5 vezes na conversa anterior à
  atual, a auditoria automática diz qual, com o id e a data dessa conversa (pode ser de outra frente de trabalho).
  Sem excesso, silêncio.

**Muda**

- **A busca de atalhos não deixa de fora o workspace com vários repositórios.** Aberta numa pasta que guarda os
  projetos em repositórios próprios, a auditoria achava 0 atalhos. Agora ela varre a pasta aberta e os repositórios
  logo abaixo dela; a lista dos 30 dias também.

**Corrige**

- **A revisão antes do commit cobrava revisão de arquivo que nem estava no repositório.** Quando não dava para
  saber em que repositório o commit acontecia (a pasta numa variável, como em `cd "$D" && git commit`), ela listava como "código sem revisão" os scripts de apoio guardados fora de
  qualquer repositório, como os da pasta temporária da sessão. Agora arquivo fora de repositório nunca entra nessa
  conta.

## 0.9.1 — o trabalho da sessão sobrevive à compactação, e a auditoria mede o que os ganchos injetam

Ideias do [context-mode](https://github.com/mksglu/context-mode), de Mert Koseoğlu: nada do código, que tem licença
ELv2; texto e código próprios. Desenho aprovado por imagem antes do código.

**Novo**

- **Depois de compactar a conversa, o Claude recebe de volta o que já fez na sessão.** Além das regras e do escopo, a
  reinjeção traz os arquivos tocados (quantos, e os 8 primeiros; arquivo fora do projeto só entra na conta), as ordens
  pendentes, as decisões do dono e os commits da sessão (cada linha só quando há o que dizer) e o `HEAD` de cada
  repositório onde houve arquivo tocado. Vale também ao retomar, limpar e bifurcar a sessão.
- **`/esquadro:auditar` mede o que os ganchos põem na conversa.** Item novo no relatório, à parte do peso de
  instrução: lida a transcrição da sessão, quantas vezes e quantos caracteres cada gancho de cada plugin injetou, e o
  texto que volta mais de 5 vezes, com o corte proposto. A transcrição é a da sessão do ambiente, ou a de
  `--transcricao`. O formato dela não é documentado pelo Claude Code: leitura que falha sai "não medido" com a causa,
  nunca zero.

**Muda**

- **A conversa gasta menos espaço com o aviso do `cd` solto.** Quando o esquadro conserta sozinho um `cd` solto (o
  `cd` que mudaria a pasta dos comandos seguintes), ele avisa o Claude. Esse aviso agora sai inteiro só na primeira
  vez da sessão e, nas seguintes, numa linha curta; antes voltava inteiro a cada comando (13 vezes numa sessão medida,
  mais que qualquer dica de outro plugin). O comando segue consertado igual: você não precisa fazer nada.
- **O manual (`esquadro:padrao`) ganha a regra da dica com teto:** aviso ou dica que um gancho põe na conversa sai uma
  vez por sessão, ou a cada N vezes, nunca a cada chamada.

**Corrige**

- **Depois de compactar a conversa, o Claude esquecia o que o esquadro tinha barrado na sessão.** Acontecia em quase
  toda sessão longa: bastava ter havido trabalho antes da compactação. Agora ele recebe de volta os bloqueios da sessão
  inteira, também quando a compactação vem logo depois do aviso para trocar de chat.

## 0.9.0 — menos código: a escada antes de escrever, a lente que acha o que sobra e o registro de atalhos

Ideias do [ponytail](https://github.com/DietrichGebert/ponytail), de Dietrich Gebert (licença MIT), com texto
próprio. Desenho aprovado por imagem antes do código.

**Novo**

- **Toda sessão abre com o bloco "menos código".** Antes de escrever código, o Claude sobe uma escada de 7 degraus e
  para no primeiro que resolve: precisa existir? já existe no projeto? a linguagem já faz? a plataforma já faz? uma
  dependência já instalada faz? cabe em uma linha? só então, o mínimo que funciona. Nunca se corta validação na
  fronteira, perda de dados, segurança nem acessibilidade. Atalho de propósito leva o comentário
  `atalho: <o que>. limite: <até onde vale>. trocar quando: <gatilho>.` São 720 caracteres a mais em toda abertura
  (~200 tokens). Desliga com `"menosCodigo": false` no `projeto.json`. O mesmo bloco chega aos subagentes que podem
  escrever código, pelo gancho `SubagentStart` (o da abertura não chega a eles); os que só leem (`inspetor`,
  `juiz-mesmo`, `leitor`, `Explore`, `Plan`) ficam de fora.
- **`/esquadro:atalhos`: o registro dos atalhos deliberados.** Lista os comentários de atalho do repositório
  (`atalho:`, e também `ponytail:` e `shortcut:` para quem já usa), agrupados por arquivo, com o que foi simplificado,
  o limite e quando trocar; marca `sem-gatilho` o que não diz quando trocar, que é o atalho que vira permanente sem
  ninguém ver. Só lê; pula o que o git ignora, binário e arquivo acima de 1 MB. A marca muda pela chave
  `marcaDeAtalho`. A auditoria automática lista os atalhos sem gatilho, e a revisão antes do commit aponta o atalho
  novo sem gatilho nos arquivos que ela já barrou (só aponta, não nega por isso).
- **Lente nova na revisão cega: `enxuto`, código que não precisava existir.** Ela pede o que dava para não escrever e
  o que substitui, com `arquivo:linha`. O revisar passa a mandar **dez** de código, **oito** de
  tela, e **dezoito** quando a mudança é de código e de tela; **sete** quando é só lógica. As faixas pequenas seguem sem ela. Nasce em
  observação: depois de 10 revisões, se 2 de cada 3 achados dela forem refutados na fonte, ela sai do arquivo só de
  lógica.
- **Arquivo de rigor máximo só com o manual carregado.** Editar arquivo da marcha AAA sem ter carregado o manual de
  execução na sessão (o `esquadro:padrao`, ou a skill do projeto com "padrao" no nome) é negado com o motivo e o que
  fazer; carregado uma vez, vale a sessão inteira. Desliga com `"portaoManual": false` no `projeto.json`.
- **Revisão antes do commit.** O `git commit` com arquivo de código mudado na sessão sem revisão aprovada é negado
  com a lista, a faixa de cada arquivo e quantos inspetores ela pede, e a ordem de rodar o `/esquadro:revisar`. Texto
  fica fora; arquivo editado de novo depois de aprovado volta para a lista. Commit sem revisão só com o seu sim, pela
  marca `# esquadro: sem-revisao` no comando. Desliga com `"portaoCommit": false` no `projeto.json`. São
  **26 baldes** de contador: 20 que negam, 6 que só contam.
- **O que nunca é usado aparece em número.** Cada ordem que o esquadro dá ao Claude (aprender, auditar, calibrar,
  init, revisar antes do commit, carregar o manual) conta como dada, cumprida (a skill rodou depois) ou recusada pelo
  dono (o commit com `sem-revisao` depois de negado). A auditoria automática mostra o que mudou desde a vez anterior,
  e quais nunca dispararam. Esses contadores ficam fora dos baldes e do total do `uso.js`.

**Muda**

- **Os comandos rodam no momento certo, sem você lembrar.** A correção ao jeito do Claude trabalhar faz ele rodar o
  `/esquadro:aprender` na mesma resposta e perguntar em 3 opções (antes, só oferecia). A auditoria de 7 dias que
  passou do limite manda rodar o `/esquadro:auditar` no primeiro turno e levar os cortes em 3 opções. Com 30 conversas
  do projeto e o limiar nunca calibrado, o Claude roda o `/esquadro:calibrar` e pergunta (no máximo uma vez a cada 30
  dias). Sem `projeto.json`, pergunta no primeiro turno se configura com o `/esquadro:init`, depois ou nunca. Gravar
  segue só com o seu sim.
- **O modo contínuo vem ligado.** Sem a chave (e sem `projeto.json`), a troca de chat só é pedida pelo tamanho da
  conversa (aviso a 250 mil tokens) e pelos bloqueios; revisões, decisões, commits, turnos e arquivos não encerram a
  sessão. Desliga com `"modoContinuo": false` no `projeto.json`.
- **O trabalho em paralelo roda direto.** Com 3 ou mais tarefas independentes, o Claude roda o `/esquadro:paralelo`
  sem perguntar e diz numa linha quantos agentes, qual modelo e o custo; o teto de 8 agentes e o modelo mais barato
  seguem. Sai da faixa o botão "o agente ofereceu rodar em paralelo": não há mais oferta.
- **O vigia liga sozinho no repositório do próprio plugin** (a raiz do git com `.claude-plugin/plugin.json` de nome
  `esquadro`), para quem mantém o plugin não precisar lembrar da chave. Nos outros projetos segue desligado sem
  `"vigia": true`; `"vigia": false` desliga em qualquer lugar.

## 0.8.4 — aviso antes de gastar ao voltar a um chat grande parado

**Novo** (pedido do dono; aviso aprovado por imagem antes do código)

- **Voltar a um chat de 200 mil tokens ou mais, parado há mais de 1 hora, mostra a conta antes de gastar.** O cache
  da conversa dura 1 hora; depois disso, continuar regrava a conversa inteira. Nas conversas do autor, 64 de 64 voltas
  com mais de 1 hora parado perderam o cache, e as de 200 mil ou mais custaram US$ 119 em 44 dias, contra uns US$ 23
  se fossem chat novo. Agora a 1ª mensagem depois da pausa é segurada: ela não chega ao Claude, e o aviso diz o tempo
  parado, quanto custa continuar ali e quanto custa abrir um chat novo com o handoff. O texto digitado aparece no fim
  do aviso ("Original prompt:"). Mandada de novo, a mensagem passa; o aviso sai uma vez por pausa. Modelo fora da
  tabela de preços: avisa sem o valor em US$. Se o registro da sessão não puder ser lido, a mensagem passa. Desliga
  com `"avisoDeVolta": false` no `projeto.json`.

**Escolhas técnicas** (feitas dentro do escopo, ditas aqui para você poder discordar)

- A conta mora num arquivo próprio (`scripts/lib/volta.js`), e não no da saúde do contexto, porque a tabela de preços
  já depende dele e o caminho inverso fecharia um ciclo.
- A leitura do registro da sessão passou a trazer também o horário e o modelo da última resposta; a leitura do tamanho
  do contexto usa essa mesma.
- A mensagem segurada não conta como turno: não gasta a espera da sugestão de `/esquadro:aprender`.
- O custo do chat novo usa a 1ª chamada típica de um chat novo (68.723 tokens, a mediana medida): é o piso, porque o
  chat novo ainda relê arquivos depois.

## 0.8.3 — a linha de status diz quanto falta para trocar de chat; faixa vazia em chat sem plano; 51 correções

**Mudado** (pedidos do dono; desenho aprovado por imagem antes do código)

- **A linha de status diz quanto falta para o aviso de troca de chat**, pelo sinal mais perto: `troca de chat em 38
  mil tokens` (ou em N commits, N decisões do dono, N bloqueios de portão, conforme o sinal). Quando um sinal dispara, ela diz `troque de chat →
  /esquadro:handoff`. Sem nenhum sinal medido, não diz nada. Sai o "troca 0 de 2", que nunca mudava enquanto nada
  disparava. No `/esquadro-sessao`, o bloco "Troca de chat" diz "N de M sinais dispararam", com o verbo concordando.
- **A faixa acima do prompt fica vazia num chat que não tem plano.** Antes, um chat sem frente ligada mostrava o plano
  da única frente do projeto, mesmo sendo de outro assunto. O `/esquadro-plano` segue mostrando essa frente, e diz
  que esta sessão não está ligada a ela. Um plano aberto com `--abrir` continua aparecendo: é escolha explícita do
  projeto.
- **Dois pedidos fechados sem mudança**, depois do print: a linha "SessionStart hook" não aparece no chat do VS Code;
  e a faixa e a linha de status, no painel estreito, só quebram de linha, sem cortar nem se sobrepor.

**Corrigido** (os 51 que a revisão da 0.8.2 deixou abertos, conferidos um a um no código: 23 de aparência, 18 de
estilo, 7 falhas, 2 de teste e 1 de segurança)

- **Segurança.** Uma resposta ao `/esquadro:init` com a chave especial `__proto__` conseguia pôr agentes que ninguém
  escolheu na escada do projeto (o teste montou o ataque e viu a lista virar a do atacante). Agora a resposta entra
  por cópia chave a chave e o ataque não passa.
- **Falhas.** Arquivo de conversa que não se consegue medir conta como ilegível, em vez de derrubar a conta do gasto;
  valor que não é número no relatório de uso sai por último como "?" e fica fora da soma; o aviso de saúde sem
  gatilho não sai; caminho terminado em `\` no comando que o botão escreve não quebra mais as aspas; a linha de
  referência que já começava com `\===` não se confunde com a escapada; na apuração, só a pasta que não existe conta
  como "sem veredito" — outra falha de leitura para e diz a causa; o sinal do medidor não lê nome herdado de objeto.
- **Aparência.** O painel do plano não corta o título no meio de um caractere, não mostra Markdown cru no título,
  e o erro de gravação do `--abrir` diz a causa em palavras; o "Ritmo" traz um exemplo concreto; centavos não saem
  como "-0,00"; os avisos da revisão dizem quantas entradas faltam, com o plural certo, sem "cegueira" nem "BOM"
  soltos; achado sem descrição sai "(sem descrição)", e lente repetida aparece uma vez só; os avisos de shell, de
  design e de custo ganharam linha em branco onde a leitura pedia, e nomes com aspas ou quebra de linha não deformam
  mais a mensagem. No README, a cor de destaque não se confunde com a acentuação da escrita, e o defeito do âmbar
  fraco tem endereço (as issues do repositório).
- **Estilo e teste.** Código repetido num lugar só (a lista das faltas da revisão, a forma única do aviso do `cd`
  solto, as janelas do medidor), uma função sem uso tirada, comentários com o motivo no lugar de marcas de plano, e
  testes novos para os botões do painel e para os textos acentuados dele.

**As sobras** (o que a triagem achou fora da lista)

- **Rodar o `/esquadro:init` de novo com "nunca" na referência de topo** agora apaga as referências gravadas antes.
  Nas outras chaves (`travas`, `marchas`, `limiares`), responder vazio segue sem apagar nada. O `/esquadro:init` diz
  isso.
- **O `/esquadro:calibrar` compara com o limiar que vale de verdade**: o gravado no `projeto.json`, senão os 250 mil
  do modo contínuo, senão o padrão do plugin, e diz de onde ele veio. "Manter" agora se grava
  (`node scripts/calibrar.js --manter`, só com o seu sim).
- **O `claude plugin validate` não avisa mais** do gancho sem tratamento de erro no painel: se o gancho falhar, a
  chamada da ferramenta segue normalmente.
- **Este CHANGELOG ganhou acento da 0.7.7 para trás.** Mensagens antigas citadas entre aspas ou crases ficam como
  eram.

**Escolhas técnicas** (feitas dentro do escopo, ditas aqui para você poder discordar)

- O texto do subitem aberto que o portão de fecho mostra ficou sem acento: ele sai num aviso de gancho, e esses
  seguem sem acento.
- No `/esquadro:init` de novo, só `referencias` vazio apaga; vazio nas outras chaves não apaga.
- O calibrar mostra o limiar em vigor e a origem dele; "manter" grava esse mesmo número.
- O gancho do painel, se falhar, deixa a chamada seguir: ele só observa.
- A função de correção de apelido de modelo, sem uso em lugar nenhum, saiu em vez de ganhar um chamador.
- No comando do botão, as barras antes de aspa ou do fim dobram, pela regra padrão de linha de comando.
- Na apuração, só a pasta que não existe vira "sem veredito"; pasta ilegível ou arquivo no lugar dela para com a
  causa.
- O ataque do `__proto__` foi confirmado por teste antes do conserto.

## 0.8.2 — aparência nova na faixa, na linha de status e nos dois painéis; avisos numa forma só; 105 correções

**Mudado: a aparência** (desenhada por imagem e aprovada antes do código)

- **A linha de status em uma linha só**, na ordem contexto · 5h até HH:MM · semana · mês · sessão · troca N de M
  (`contexto 24% · 5h 4% até 13:50 · semana 18% · mês US$ 3.311 · sessão US$ 7,52 · troca 0 de 2`). Sai o
  "esquadro" da frente (o VS Code já escreve "esquadro plugin") e sai o plano, que mora na faixa. O mês vem
  arredondado, com centavos abaixo de US$ 1, e com "+ (somando)" enquanto as conversas do mês ainda estão sendo
  lidas. A previsão saiu da linha e foi para o `/esquadro-sessao`. Com o Node.js parado, a linha diz "medidor
  parado: o Node.js não respondeu. Rode node -v num terminal para conferir."
- **A faixa acima do prompt**: `plano 082 · 2 de 7 tarefas · próxima: Tarefa 3 — ...`, com a unidade do plano
  (tarefa, etapa, fase, onda ou item) e "concluído (6 de 6 tarefas)" quando nada falta, em vez de "nada aberto".
  Embaixo, a frase do que aconteceu e o botão, com rótulo em palavras (gerar handoff, virar regra, ver o que cortar,
  carregar o manual). Todo botão sai no desenho de destaque (`primary`), porque no VS Code o desenho discreto
  (`secondary`) sai igual a ele e não marcaria diferença nenhuma; a ordem fica no texto. Se o clique não consegue
  escrever no prompt, a faixa diz o comando a digitar, em vez de falhar calada.
- **`/esquadro-sessao` em cinco blocos com título**: Contexto e limites, Gasto, Previsão, Troca de chat e O que
  fazer. "Handoffs" virou "trocas de chat" e "turnos" virou "respostas" (troca de chat explicada no README); número
  com ponto de milhar e dinheiro com vírgula. Os sinais que valem vêm do mais perto do limite, com "← disparou" ou
  "← perto do limite" (a partir de 90% do limiar), e os que o modo contínuo desliga vão numa linha só. Sem leitura
  ainda, a linha diz quando ela aparece.
- **`/esquadro-plano` em Markdown**: título com a conta, uma linha com a frente e o caminho do plano, a lista das
  tarefas (`- [x]`, `- [ ]`) e o bloco "Ritmo" (próxima, o que falta, sessões gastas e estimativa). O painel que
  falha diz o que copiar e onde colar.
- **Acento** na linha de status, na faixa e nas respostas dos dois comandos, provado no VS Code antes de mudar o
  código. Os avisos dos ganchos seguem sem acento.
- **Os avisos dos ganchos numa forma só**: a 1ª linha diz o que falta, em palavras de quem usa; caminhos entre
  aspas, um por linha; as saídas numeradas em "Faca uma destas" (ou "Faca assim:", quando há uma só); a linha de
  desligar por último, só no aviso que já tinha chave. No bloqueio de comando destrutivo e no do `cd` solto, a
  última linha é "So o dono libera", sem ensinar a desligar. Os avisos da revisão dizem a lente, o caminho tentado
  e o efeito prático.

**Corrigido** (os P2 que as revisões da 0.8.0 e da 0.8.1 deixaram abertos: 51 de aparência, os de cima e os de
documentação, mais 22 falhas, 27 de estilo, 3 de tamanho e 2 de segurança)

- **Segurança.** Referência de topo fora da pasta do projeto (caminho absoluto, `../` ou link que aponta para fora)
  não é mais lida nem vai ao inspetor: vira falta, com o código `FORA_DA_RAIZ`, pelo caminho real. Linha da
  referência que começa com `===` ganha uma `\` na frente, para o conteúdo não forjar o cabeçalho de outra
  referência no `R.txt`.
- **Tamanho.** Referência acima de 100 KB (em bytes UTF-8) não entra inteira no `R.txt`: vai pelo caminho, como a
  imagem. Plano acima de 1 MB no disco deixa a faixa vazia (o maior plano medido tinha 934.918 bytes), e o
  `/esquadro-plano` o lê igual.
- **Revisão.** Pacote em que nenhuma referência se leu sai como pacote sem referência. Com referência, a apuração
  para se o `mapa.json` não diz qual lado é A, qual é B e qual é o trabalho; e para também com vereditos em
  `invertida/vereditos/` sem a passada invertida no mapa (pasta vazia não). `invertida/` só vale dentro de ronda
  numerada. O inspetor que tem o `R.txt` e responde "não sei" conta como perder dos dois lados (o padrão é
  reprovar).
- **Medidor e gasto.** Sem o id da sessão atual, não há média por sessão; as janelas da média vêm do histórico.
  Gasto cujo total não bate com real mais estimado (diferença acima de meio centavo) fica de fora. Transcrição que
  não se lê conta à parte (`ilegiveis`) e não entra no cache; modelo sem preço entra no cache e no gasto do mês
  (`semPreco`). O medidor ainda não mostra esses dois números.
- **Plano.** O caminho do plano se monta num lugar só, para o painel, para a saída JSON do `scripts/plano.js` e para
  o portão de fecho. O `--abrir` que não consegue gravar sai com a mensagem do arquivo, da causa e do que fazer.
- **Botões.** A ordem vem de uma lista só; caminho com espaço ou aspa vai entre aspas no comando que o botão põe no
  prompt.
- **Windows.** Dois caminhos que só diferem em maiúscula e minúscula contam como o mesmo arquivo na referência de
  topo, como o glob já fazia; fora do Windows, são dois.
- **Rodar o `/esquadro:init` de novo num projeto já configurado.** Um `projeto.json` com a chave especial
  `__proto__` não consegue mais mexer nas outras chaves da configuração: ela fica guardada como uma chave comum. Para
  quem usa, nada muda.

**Documentação.** O README diz o que é troca de chat, mostra a aparência nova, o que fazer quando o âmbar fica fraco
no tema claro, o que é "lado" na revisão e o que o re-init faz com `referencias`. O `/esquadro:init` faz a pergunta
da referência de topo com as 3 opções em palavras do dono, cada uma com o que ele perde. Este CHANGELOG ganhou
acento na 0.7.8 e explica na 1ª vez os termos da 0.8.0 e da 0.8.1.

## 0.8.1 — a entrega AAA cobra a revisão contra a peça de topo; a faixa mostra o plano, o mês e um botão por comando

**Novo**

- **O `/esquadro:init` pergunta a referência de topo**, depois das seis perguntas: nomear agora (grava
  `referencias`), deixar para depois (não grava) ou nunca neste projeto (`"referencias": {}`). Sem a chave, a abertura
  da sessão avisa uma vez por projeto (marca em `.claude/esquadro/referencia-avisada.json`).
- **A linha do plano na faixa acima do prompt** (`plano d503 | 5 de 6 | proxima: ...`), sempre visível com plano; a
  linha de status começa pelo plano curto, logo depois de "esquadro". O travessão do título do plano vira "-", em vez
  de "?".
- **Gasto do mês** ao lado do da sessão (`mes US$ N | sessao US$ x.xx`): o custo real das sessões com o mod carregado,
  guardado entre sessões, mais a estimativa das transcrições do mês de todos os projetos; valor equivalente de API,
  não cobrança. A primeira leitura vai por cache e prazo, e sai "(contando)" até encher.
- **Previsão em handoffs** nas janelas de 5h e da semana (`semana 92% (~4 handoffs)`), pela média das últimas 5
  sessões medidas dentro da mesma janela.
- **Um botão por comando na faixa**, na hora certa: handoff, revisar, aprender, init, auditar, calibrar, paralelo e
  padrao, cada um pelo sinal que já existia (tabela no README, "Ver os números a qualquer hora"). Um por vez, na
  ordem de prioridade; o botão põe o comando no prompt e some até o sinal passar. O do handoff também some depois de
  usado.
- **Identidade visual**: a faixa tem borda e o nome "esquadro" no âmbar dos banners (a cor `warning` do tema no
  terminal e no Desktop; `#F59E0B` no chat do VS Code, onde a cor do tema não pinta). README, "Aparência".
- **Portão da referência de topo.** No fim do turno, a resposta que alega entrega é barrada quando um arquivo mudado
  na sessão é da marcha `aaa`, o tipo dele tem lista em `referencias` e nenhuma revisão contra a referência fechou
  na sessão. A mensagem cita os arquivos e o comando, `/esquadro:revisar <arquivo>`. O `node scripts/apurar-ronda.js`
  conta o fecho da revisão com referência num balde próprio, `revisao_referencia_fechada`, que é o que o portão lê;
  ele não abre arquivo nenhum. Sem `referencias`, nada muda. Desliga com `"portaoReferencia": false` (chave nova);
  `travas.fecho: false` não o desliga.
- São **24 baldes** de contador: 18 que negam, 6 que só contam. Balde é cada tipo de evento que o plugin conta
  na sessão. Os que negam são bloqueios de portão e somam no sinal "bloqueios de portão" da troca de chat; os que
  só contam registram o que aconteceu (uma revisão fechada, um agente despachado) sem barrar nada. O balde novo,
  `revisao_referencia_fechada`, é dos que só contam.

**Corrigido**

- O README dizia que no chat do VS Code os mods só respondiam em texto: lá também aparecem a linha de status e a faixa
  (provado numa sonda durante a 0.8.1).

## 0.8.0 — a revisão compara com a peça de topo, nas duas ordens

**Novo**

- **Chave `referencias` no `projeto.json`.** Opcional, por tipo de entrega (`tela`, `codigo`, `texto`), cada tipo
  uma lista de caminhos ou URLs da melhor peça que existe para ele, no mercado ou no próprio projeto.
  O `node scripts/validar.js` reprova tipo desconhecido e lista com item que não é texto, e a reprovação sai na
  saída dele, com a chave a corrigir. No `/esquadro:init` rodado de novo, o tipo respondido troca a lista dele e o
  tipo não citado fica como estava. Sem a chave, nada muda.
- **A referência entra no pacote da revisão.** Quando o arquivo revisado tem referência do seu tipo (texto pela
  extensão `.md`, `.markdown` ou `.txt`; tela pela regra de estilo; código o resto), o
  `node scripts/preparar-revisao.js` grava o `R.txt` (cada referência com um cabeçalho; texto inteiro, imagem pelo
  caminho para o inspetor abrir) e uma 2ª passada em `invertida/`: a mesma revisão de novo, com A e B trocados, para a
  ordem em que o inspetor lê os dois lados não pesar no voto. O campo `aviso` da saída desse comando
  lista as URLs (aceitas, mas o inspetor não abre a página: para ela contar, salve a página ou um print num arquivo
  dentro do projeto e ponha o caminho dele na mesma lista, no lugar da URL) e
  cada referência que não se leu, com a causa (corrija a entrada em `referencias` de `.claude/esquadro/projeto.json`
  ou dê ao seu usuário permissão de leitura no arquivo). Sem referência, o pacote sai byte a byte como antes. Se a chave estiver em formato errado, o
  pacote sai sem referência, sem parar, e o mesmo `aviso` manda rodar `node scripts/validar.js`, que diz o que
  corrigir.
- **O inspetor julga cada lado contra a referência.** Cada lado é um dos dois arquivos que o inspetor recebe, A e B
  (o antes e o depois da mudança, sem saber qual é qual). Com `R.txt`, o veredito traz o campo `vsReferencia`, o
  placar de cada lado contra a referência (`vence`, `empata` ou `perde`, para A e para B), e o campo `lacunas`, o
  que falta a um lado para chegar à referência, com severidade e `arquivo:linha`, como o achado. O
  `gravar-veredito.js`, o gancho que guarda cada veredito quando o inspetor termina, guarda também os da 2ª
  passada, em `invertida/vereditos/`.
- **A apuração exige as duas ordens.** O `node scripts/apurar-ronda.js` lê as duas passadas e traz `referencia` na saída: por
  lente, o resultado em cada ordem e o final (perder em uma ordem é perder; vencer nas duas é vencer; o resto,
  empatar), as lacunas do lado novo e as lentes que ficaram atrás. Duas rondas secas só aprovam com toda lente
  empatando ou vencendo, sem lacuna P0/P1; o teto de 3 rondas segue. Achado da 2ª passada sai com `passada: 2`, e a
  refutação dele leva o mesmo campo. Sem referência, a apuração é a de antes.
- **O manual pede a referência antes de fazer.** A seção 4.1 do `padrao` manda nomear, na marcha AAA, a referência
  de topo que se abre (arquivo, print, repositório), nunca uma lembrança. Sem ela, o agente escreve "sem
  referência" e compara com a peça irmã já aprovada no próprio projeto.

**Custo:** com referência, cada lente roda duas vezes (o dobro de agentes); a revisão diz isso junto do número de
agentes. Sem a chave `referencias`, a revisão custa o mesmo de antes.

## 0.7.8 — o painel do plano acha o plano certo, conta as sessões dele e lê etapas em tabela

**Corrigido**

- **Plano da sessão sem frente.** Uma frente é uma linha de trabalho com o seu arquivo de escopo em
  `.claude/esquadro/escopos/`; o Objetivo é o parágrafo desse arquivo que diz o que a frente quer e qual plano ela
  segue. A sessão que não está ligada a nenhuma frente lê agora o Objetivo do
  `.claude/esquadro/escopo.md`; antes, ela via o plano de outra frente (a única com plano anotado), sem aviso. Quando
  o `escopo.md` não anota plano e uma só frente anota, o painel mostra o plano dessa frente, diz que a sessão não está
  ligada a ela e qual arquivo editar para ligar; com várias, lista as frentes, como antes.
- **A forma que as sessões já escrevem.** Além de `Plano: <caminho>`, vale `plano` seguido do caminho entre crases ou
  aspas, terminado em `.md`. Com as duas formas no Objetivo, vale a que aponta para um arquivo que existe; se os
  dois existem, vale o `Plano:`; se nenhum existe, também vale o `Plano:`, e o painel diz que não consegue lê-lo.
- **Sessões gastas do plano, não da frente.** As sessões gastas e a estimativa saem agora das marcas de sessão no
  próprio plano (a marca diz qual sessão fez o passo). A sessão 12 anota `(s12: feito)` na caixa `- [x]` do plano que ela marca; caixa refeita por duas
  sessões leva as duas, `(s12, s13: refeito)`. Cada número conta uma vez, também no plano aberto por `--abrir`. Antes
  contavam as marcas da frente inteira (41 para um plano de 2 sessões). Plano sem marca: o painel diz como anotar.
- **Plano anotado fora do projeto.** O plano anotado no Objetivo só é lido dentro da pasta do projeto; fora dela, o
  painel diz que não lê e dá as duas saídas: anotar um caminho dentro do projeto ou abrir o plano com `--abrir`. Se
  o plano é lido mas a conta falha, o painel diz isso, e não mais "nao consegui ler", e diz como avisar o defeito:
  copie a mensagem e cole no chat com o pedido "registrar defeito do esquadro".

**Novo**

- **Etapas em tabela.** Antes, o plano do APP (etapas P0-P7 numa tabela) dava "o painel nao consegue contar as
  tarefas". Agora o painel lê o plano que lista as etapas numa tabela.
  - **O que o painel lê.** A 1ª coluna se chama `Etapa`, `Fase`, `Item`, `Tarefa` ou `Onda`, com uma etapa por linha,
    começando pelo id (como `P0` ou `2b-0`). Vale a 1ª dessas tabelas. A linha sem id fica fora da conta, e o painel
    avisa quais são e pede o id. O plano com caixas de passo segue nas caixas. `\|` dentro da célula é barra, não
    divisa de coluna, e o plano gravado com BOM (a marca invisível que editores do Windows põem no começo do arquivo)
    lê igual.
  - **Como marcar.** Para marcar uma etapa como feita, ponha `[FEITO]` na 1ª célula dela. Só conta o `[FEITO]` na 1ª
    célula de uma linha com id, na tabela que vale: em outra célula, em linha sem id ou em outra tabela, ele não marca
    nada. Com um `[FEITO]` que seja, só as marcas valem.
  - **Sem marca nenhuma.** Sem `[FEITO]` na tabela, o painel segue a última `ETAPA <id>` do Objetivo do escopo cujo id
    a tabela tem: as linhas acima dela contam como feitas, e ela como em curso; uma linha "estado pelo escopo:" diz
    isso e como marcar. Sem `ETAPA` com id da tabela, as etapas ficam sem estado (`[?]`).

**Mudado**

- **`/esquadro:handoff`.** O handoff grava a linha `Plano:` no Objetivo do escopo em vigor e pede a marca da sessão
  em cada caixa marcada, para o painel achar o plano e contar as sessões no chat novo; no plano em tabela, pede
  `[FEITO]` na célula da etapa fechada e a marca da sessão na mesma linha, e, na 1ª marca `[FEITO]`, também nas
  etapas anteriores já feitas (a 1ª marca encerra a dedução pelo escopo).

## 0.7.7 — o README conta tudo o que o plugin instala

**Mudado**

- **README completo.** O README passa a cobrir tudo o que o plugin instala e o que esperar de cada coisa: uma
  seção com tudo o que vem instalado (skills, o workflow `esquadro:paralelo`, os agentes, os ganchos por evento e os
  painéis `/esquadro-sessao` e `/esquadro-plano`), os portões fora da tabela das oito travas (decisão, apelido,
  estilo, handoff, qualidade de resposta, vigia), o `projeto.json` chave por chave, a parte visual (lentes de tela, a escolha visual
  na página Artifact, catálogo de estados, alvo de 24 x 24 px, INP, print antes x depois, roteiro de 5 usuários), os
  scripts de linha de comando que faltavam, o que mora em `modelos/` e nas referências da `padrao`, e os
  comportamentos das versões 0.6.0 a 0.7.6 que o README ainda não contava. Nenhuma frase antiga mudou de sentido.
- **Teste.** O teste do README lê do disco as skills, o workflow, os agentes, os eventos de gancho, os painéis, os
  scripts, as chaves do `projeto.json`, as travas, os `modelos/` e as referências da `padrao`: item novo que chega
  sem README reprova sozinho.

## 0.7.6 — a escolha visual numa página Artifact e as lentes de tela mais completas

**Mudado**

- **Escolha visual numa página Artifact.** A `esquadro:padrao` já mandava mostrar a imagem antes de pedir uma
  escolha visual. Agora, quando a sessão tem a ferramenta Artifact (página privada no claude.ai), o meio
  preferido é uma página com antes, proposta e referência lado a lado, em claro e escuro, nas larguras de tela que
  o projeto declara (sem declaração, as que o produto comprovadamente atende: a de notebook, e a de celular só se
  ele roda em celular). O rito é o da imagem: o link primeiro, as 3 opções no turno seguinte. Sem a ferramenta, a
  imagem de sempre. A página sai do computador: só dado fictício; tela com dado de cliente ou credencial troca por
  dado fictício antes de publicar, ou fica na imagem local.
- **Lentes de tela.** A Lente 2 (estados) pede o componente visto sozinho com todos os estados: a página dele no
  catálogo de componentes do projeto, ou uma página de estados montada para a revisão. A Lente 4
  (acessibilidade) pede alvo de pelo menos 24 x 24 px (WCAG 2.2, critério 2.5.8, com as exceções do critério);
  abaixo disso é P1. A Lente 7 (regressão) mede a resposta ao clique pelo INP (Interaction to Next Paint, o
  tempo do clique até a tela responder): bom até 200 ms, ruim acima de 500 ms (web.dev); medido acima de 500 ms
  é P1, entre 200 e 500 ms é P2, sem medição a lente diz que não mediu.
- **Marcha AAA.** Com gerador de print, a regressão de tela se prova por comparação automática de print antes x
  depois; sem ele, a comparação foi a olho, e isso se declara. Em função visível nova, o fecho entrega ao dono um
  roteiro de teste de uso com 5 usuários reais (cerca de 85% dos problemas de uso), que não bloqueia a entrega.

## 0.7.5 — limiar inválido no projeto.json cai no padrão

**Corrigido**

- **Limiar que não é número positivo cai no padrão.** Um valor de `limiares` no `projeto.json` igual a `null`,
  `0`, negativo ou texto entrava cru na conta: `tokensAlarme: null` fazia o alarme de tamanho sair no começo da
  conversa, e `tokensDeContexto: 0` fazia o aviso sair a zero. Agora só número positivo vale; o resto fica com
  o padrão. Vale para o medidor, o alarme, o bloco da abertura (que diz os números que o medidor usa) e o
  `/esquadro:calibrar`. Um número escrito como texto (`"300000"`) também deixa de valer: grave sem aspas
  (`300000`) para o seu limiar continuar mandando.
- **Textos.** O README liga o alarme de 450 mil à faixa acima de 500 mil, onde a chamada custa cerca de 4 vezes
  mais, e diz que limiar inválido cai no padrão. Na 0.7.4, "o bloco da abertura diz os 250 mil" vale para o
  padrão: com limiar gravado no projeto, o bloco diz o número dele.

## 0.7.4 — com o modo contínuo ligado, o aviso de tamanho sai a 250 mil

**Mudado**

- **Modo contínuo: aviso de troca de chat a 250 mil tokens.** Com `modoContinuo` ligado, o aviso de tamanho
  saía no padrão de 175 mil, embora o modo exista para a sessão longa; no teste numa etapa real, o aviso
  apareceu duas vezes e as sessões seguiram. Agora, com a chave, o padrão do aviso é 250 mil (o alarme segue
  em 450 mil). O número que o projeto gravar em `limiares.tokensDeContexto` continua mandando. Sem a chave,
  nada muda: 175 mil. O medidor da sessão mostra o limiar que vale.
- **Modo contínuo, textos.** O bloco da abertura, a `esquadro:padrao` e o README dizem os 250 mil; o README
  passa a nomear as quatro coisas que ainda pedem troca de chat, como a skill (faltava o incidente que exigiu
  cirurgia).

## 0.7.3 — pergunta de fato passa no portão de decisão e o modo contínuo mais claro

**Mudado**

- **Pergunta de fato passa no portão de decisão com `(fato)` no título curto.** Até a 0.7.2 o portão
  barrava toda pergunta ao dono sem exatamente 3 opções e sem a recomendada em primeiro, inclusive a
  pergunta de sintoma ou de dado que só o dono tem, que não é decisão (nas sessões do autor, ela acabou
  saindo em texto, duas vezes). Agora `(fato)`, exata e entre parênteses, em maiúscula ou minúscula, no
  `header` (o título curto) da pergunta, a libera da regra das 3 opções. A marca só conta no `header`: no
  texto da pergunta ou num rótulo, não. A decisão sem a marca segue barrada, e a mensagem de bloqueio
  passa a ensinar a marca.

**Corrigido**

- **Medidor da sessão: o "0 de N" conta só os gatilhos que podem disparar.** Com o modo contínuo ligado,
  os cinco gatilhos que a chave cala entravam no denominador ("troca: 0 de 7"), embora não pudessem
  disparar. Agora a linha curta diz "0 de 2". Sem a chave `modoContinuo`, nada muda.
- **Modo contínuo, textos.** A `esquadro:padrao` diz como saber se o modo está ligado (a abertura da
  sessão diz), nomeia o que deixa de pedir troca de chat em vez de "todo o resto desta secao" (o
  "Disparou?" segue para os gatilhos que ficam e o "Sempre" não muda) e põe credencial, permissão e
  segurança na lista do que ainda vai ao dono; o bloco da abertura e o README dizem o mesmo. No README,
  o item "Ele avisa quando e hora de abrir chat novo" ganha a ressalva do modo contínuo.
- **Teste do Jev pela regra de hoje.** O Jev é um modelo externo; `docs/jev` mede o que ele diz contra a
  regra do `/esquadro:auditar`. O `docs/jev/jev.test.js` ainda dizia que 1 termo em comum bastava para a
  sobreposição de skills; a regra mudou na 0.5.2 (2 termos comuns e fração de 0,20). O teste agora confere
  os dois limites. O código não mudou.

## 0.7.2 — revisão proporcional ao diff, cd solto que se corrige e filtro de subagente num lugar só

**Mudado**

- **`/esquadro:revisar` passa a ser proporcional ao tamanho da mudança.** Até a 0.7.1 toda revisão
  despachava a família inteira de lentes (6 inspetores numa lógica, 9 num código de estilo), inclusive para
  trocar uma palavra. Nas revisões do autor, os diffs pequenos gastaram cerca de 40% dos inspetores e não
  acharam nenhum defeito real; os defeitos vieram de lógica nova ou grande. Agora o `preparar-revisao.js`
  mede o diff contra o HEAD e diz a faixa: até 3 linhas, 1 inspetor (`correcao`); lógica de até 40 linhas
  com teste vermelho e mutação, 2 (`correcao` e `borda`); texto, 2 (`correcao` e `microcopy`); arquivo
  novo, lógica maior, estilo ou o que não der para medir, a tabela de famílias de antes. Quem revisa pode
  subir de faixa, nunca descer. A regra de parada não muda: duas rondas secas, teto de 3.
- **Nas faixas pequenas, o inspetor lê só o trecho mudado.** `A.txt` e `B.txt` levam o trecho com 20
  linhas de margem; o resto fica em branco, com uma linha `[fora do trecho: linhas a-b]` no início de cada
  vão. Os números de linha seguem os do arquivo, então a apuração e a refutação não mudam. O inspetor sabe
  que o vão não é defeito: o que depender dele vira "nao consigo ver". Na faixa completa, o arquivo inteiro,
  como antes.
- **O `cd` solto no Bash se corrige sozinho em vez de ser barrado.** Era o portão que mais parava o trabalho
  (cerca de 435 idas e voltas por semana nas sessões do autor): o comando era negado e o agente tinha de
  escrever de novo. Agora o comando vai inteiro num subshell, `( ... )`, e roda: a pasta volta sozinha, e o
  agente fica sabendo da correção e da forma certa. A permissão continua a de sempre (o portão não aprova
  nada), e a correção não conta como bloqueio para a troca de chat. Seguem negados: o `cd` solto no
  PowerShell (que não tem subshell que devolva a pasta), o comando que termina em barra e o que não se lê
  inteiro.

**Corrigido**

- **O filtro que separa o retorno de subagente da sua fala fica num lugar só.** Até a 0.7.1 ele estava
  copiado em dois ganchos (a pergunta sobre o contexto e a sugestão de `/esquadro:aprender`), preso ao
  texto com que o Claude Code entrega o retorno; quando esse texto mudou no 2.1.296, os dois deixaram
  passar até a 0.7.1 corrigir as duas cópias. Agora os dois usam a mesma função, e a próxima mudança da
  forma se corrige uma vez. O comportamento não muda: nas transcrições do autor (7291 prompts), o filtro
  novo decide igual ao antigo em todos.
- **README: "os outros cinco gatilhos" virou "sete".** No parágrafo do gatilho de commit, o número ficou
  para trás quando a tabela de gatilhos cresceu. Um teste passa a conferir esse número contra os limiares
  do código.

## 0.7.1 — painel do plano completo e três correções

**Mudado**

- **Troca de chat por tamanho: o padrão passa de 250 mil para 175 mil tokens.** A medição da 0.7.0
  contava a leitura do handoff na abertura do chat novo como se fosse a escrita, e a troca saía mais cara
  do que é; por isso ela achou o empate em 250 mil. Medido de novo, só com a escrita: nas sessões do autor
  cada troca custa US$ 1,56, e 175 mil é o menor limiar em que trocar no fim do turno não sai mais caro
  que seguir. O alarme firme continua a 450 mil. Quem gravou `limiares.tokensDeContexto` no `projeto.json`
  fica com o número dele; para voltar ao padrão da 0.7.0, grave `250000` nessa chave. O
  `/esquadro:calibrar` passa a medir a amostra contra o padrão novo: conta as conversas que chegaram a 175
  mil (os mínimos seguem 30 sessões e 10 conversas).
- **`/esquadro-plano` mostra o plano inteiro.** Sem `plano-ativo.json`, o painel acha o plano pelo último
  `Plano: <caminho>` do Objetivo da frente vinculada à sessão (antes dizia "nenhum plano ativo" mesmo com
  plano em curso); lê cabeçalhos `Tarefa`, `Item`, `Etapa`, `Onda` e `Fase` com número (`3a` vale) e
  travessão, e `[FEITO]` no cabeçalho quando não há caixas; e acrescenta o que falta, as sessões gastas
  (marcas `(sessao N` no Objetivo da frente) e a estimativa das que faltam, com a base da conta. O portão
  de "etapa com subitem aberto" segue lendo só o formato de antes.

**Corrigido**

- **"Hora de trocar de chat" por resposta de subagente.** Quando o retorno de um subagente citava "o
  contexto esta bom?", o aviso saía como se a pergunta fosse sua. O retorno de subagente e o aviso de
  tarefa em segundo plano deixam de contar como pergunta, também na forma em que o Claude Code 2.1.296 os
  entrega ("Another Claude session sent a message...", seguido do retorno).
- **Sugestão de `/esquadro:aprender` sem correção sua.** O mesmo retorno de subagente, quando trazia uma
  frase de correção, era lido como correção do dono. Mesmo filtro.
- **Revisão cega que dava ronda seca com P1 novo.** O apurador tratava como repetição um achado na mesma
  linha, lente e severidade da ronda anterior, mesmo quando a linha tinha sido reescrita entre as rondas.
  Agora o apurador lê o texto da linha citada no `A.txt`/`B.txt` de cada ronda: se ele mudou (espaços
  não contam), o achado conta como novo. O `refutados.json` segue valendo como antes.

## 0.7.0 — menos paradas

**Mudado**

- **Troca de chat por tamanho: o padrão passa de 150 mil para 250 mil tokens.** Medido em 435 sessões:
  abrir chat novo custa escrever o handoff (o texto de continuação) mais a rampa (o chat novo só faz a
  primeira edição com ~119 mil tokens de contexto), e trocar no fim do turno a 150 mil saía 9% mais caro
  que não trocar; a 250 mil empata. O aviso continua saindo só no fim do turno, nunca no meio da tarefa.
  Chave: `limiares.tokensDeContexto`. Quem já gravou essa chave no `projeto.json` fica com o número dela;
  para voltar ao antigo, grave `150000` nela.

**Novo**

- **Alarme a 450 mil tokens** (`limiares.tokensAlarme`). Um segundo aviso, mais firme, que sai uma vez
  mesmo depois do primeiro: acima de 500 mil cada chamada custa cerca de 4 vezes a de 200 a 300 mil.
- **Validar antes de pedir.** A abertura de toda sessão injeta, entre o bloco de paralelismo e o de
  qualidade, a regra de o agente validar sozinho (rodar o teste, abrir o navegador pelo Claude in Chrome
  ou pelo protocolo de depuração do Chrome, ler o resultado) antes de pedir ação manual, e pedir só o que
  só você pode, tudo num pedido só. Vale com e sem o modo contínuo, e não tem chave para desligar. A
  skill `padrao` traz a mesma regra.
- **Modo contínuo** (`"modoContinuo": true` em `.claude/esquadro/projeto.json`, desligado por padrão).
  Só o booleano `true` liga. Com ele, só três coisas pedem troca de chat: o tamanho da conversa (aviso e
  alarme), os bloqueios de portão (no limiar `limiares.bloqueios`, 6 por padrão) e a sua pergunta sobre
  o contexto; revisões, decisões, commits, turnos e arquivos não encerram a sessão. Em troca, o agente
  relê o plano antes de cada subitem, decide sozinho a escolha técnica dentro do escopo e lista no fecho;
  a você ele segue perguntando o irreversível, o externo (publicar, push, envio), o de custo e o de produto.
- **`/esquadro:calibrar`.** Lê as transcrições que o Claude Code guarda deste projeto (só a conversa
  principal), mede a partir de quantos tokens trocar de chat ainda compensa e sugere o limiar. Só números
  saem do script, nenhum trecho de conversa. Com menos de 30 sessões, ou menos de 10 conversas que chegaram
  ao limiar padrão, a amostra é pequena e o limiar atual fica. Ele só grava no `projeto.json` com
  `--gravar` (aceita de 50000 até abaixo do alarme), que a skill só roda depois do seu sim.

## 0.6.6 — dois erros calados passam a avisar

**Corrigido**

- **Próxima decisão com caminho errado.** `scripts/plano.js --proxima-decisao` com um caminho que não
  existe respondia `1` sem dizer nada, e a decisão saía com o número 1 num projeto que já tinha outras. O
  `1` continua (projeto novo ainda não tem arquivo de decisões), mas agora vem com um aviso que mostra
  o caminho procurado. Uma pasta no lugar do arquivo para com erro.
- **Autorização do paralelo recusava arquivo válido.** O `settings.local.json` gravado pelo PowerShell
  5.1 começa com uma marca invisível (BOM), e o arquivo vazio era tratado como JSON quebrado: nos dois
  casos a autorização do `/esquadro:paralelo` não era gravada. Agora a marca é ignorada e o arquivo
  vazio vale como sem configuração.

## 0.6.5 — o agente de leitura conta linhas certo

**Corrigido**

- **Contagem de linhas errada no PowerShell.** Pedido para contar as linhas de um arquivo de 121, o agente
  `leitor` do `/esquadro:paralelo` respondeu 110: usou `Measure-Object -Line`, que pula linha vazia, e
  disse que era o mesmo que `wc -l`. O agente agora traz como contar nos dois shells, avisa desse
  comando e de que, sem quebra de linha no fim do arquivo, os dois shells diferem em uma linha. Medido no VS Code com a 0.6.4: três leituras custaram 38.514 tokens, contra 169.098 antes dela.

## 0.6.4 — leitura em paralelo custa menos

**Mudado**

- **Tarefa só de leitura do `/esquadro:paralelo` abre leve.** Cada agente de leitura nascia com as
  instruções do projeto, a memória e a lista de skills, e três leituras simples custaram cerca de 169
  mil tokens. Agora quem só lê roda no agente `leitor` do plugin, que abre sem esse peso e sem
  ferramenta de edição: medido, uma leitura caiu de cerca de 56 mil para 6 mil tokens. Quem edita
  segue como antes, com as regras do projeto e cópia isolada do repositório.

## 0.6.3 — o paralelo roda no VS Code em Windows

**Corrigido**

- **`/esquadro:paralelo` recusado no VS Code em Windows.** O Git para Windows instala o plugin trocando
  o fim de linha de cada arquivo, e o VS Code recusava o workflow antes da janela de aprovação, por ver
  um caractere escondido no script. O repositório agora fixa o fim de linha (`.gitattributes`), e um
  teste reprova se o workflow tiver caractere de controle. Quem já tem a 0.6.2 recebe a correção na
  próxima atualização do plugin.

## 0.6.2 — menos contexto, mais paralelo

Medido nas sessões do autor: as chamadas com conversa acima de 150 mil tokens eram 61% do total e 71%
do custo, e a abertura de cada inspetor carregava listas que ele nunca usa. Esta versão corta os dois e
ensina o Claude a não ficar parado esperando agente.

**Novo**

- **Trabalho em paralelo.** A abertura de toda sessão traz quatro regras curtas: agente em segundo
  plano não é motivo para parar; agentes que editam ao mesmo tempo rodam isolados; relatório de agente
  é alegação; e o freio de custo (modelo mais barato que resolve, no máximo 8 por disparo). Desligar: a
  chave `paralelismo` com `false` em `.claude/esquadro/projeto.json`.
- **Workflow `/esquadro:paralelo`.** Com 3 ou mais tarefas independentes, o Claude oferece o workflow,
  diz quantos agentes, qual modelo e o custo, e só roda depois do seu sim. Ele aplica o freio sozinho:
  8 por disparo (diz quais ficaram de fora), Haiku para quem só lê e Sonnet para quem edita, cópia
  isolada do repositório para quem edita, e cada resultado volta com a evidência que o agente colou.
- **Autorização uma vez só.** O `/esquadro:init` pergunta se o workflow pode rodar sem janela de
  aprovação e, no sim, grava a regra em `.claude/settings.local.json` (arquivo pessoal, fora do git)
  sem tocar nas outras permissões.
- **O tamanho da conversa conta.** Sétimo gatilho de troca de chat: conversa acima de 150 mil tokens
  de contexto. O plugin lê o fim do registro da sessão no fim de cada turno (pode vir um turno
  atrasado); o medidor `/esquadro-sessao` usa o número ao vivo.

**Mudou**

- **Inspetor e juiz mais leves.** Os dois agentes da revisão cega só leem (`Read`, `Grep`, `Glob`) e
  abrem sem a lista de skills e sem as instruções do projeto (pede o Claude Code 2.1.271 ou mais novo).
- **Revisão de arquivo só de lógica: 6 inspetores**, não 8. Saem as lentes de medidor e de escopo, que
  quase nunca acharam defeito real nesse tipo de arquivo.

## 0.6.1 — onze ajustes de uso

Os itens que a revisão da 0.6.0 deixou registrados e que se esbarram no uso normal. Cada um com teste
escrito antes; o portão de fecho também passou por revisão cega.

**Corrigido**

- **Comando destrutivo.** `git restore` com opção que não muda o descarte antes do `.` (`-q`, `--ours`,
  `--theirs`, `--merge`, `--conflict=`, a abreviação `--work` do `--worktree`...) apagava a árvore e
  passava; agora é barrado como o `git restore .`. `restore --staged -q .` (só o índice) e `-p .`
  (interativo) seguem liberados.
- **Portão de fecho.** Intenção não é mais lida como alegação: "vou concluir a tarefa", "antes de fechar
  a etapa", "concluindo a fase". E passam a ser lidas: "Tarefa 3: concluida", "tarefa nº 3", "a tarefa 3
  ja esta concluida", "onda 7b concluida", "tarefa 1.2 concluida". Id que o plano não tem como cabeçalho
  `Tarefa N` (7b, 1.2) é cobrado pela tarefa em andamento, nunca pela Tarefa 7 ou 1 por engano.
- **Medidor da sessão.** A medida que chega enquanto outra mede não se perde mais; se a leitura de uso
  travar, a linha de status diz isso e mede de novo em vez de congelar no último número. Percentual sai
  inteiro; janela sem nome, gatilho incompleto e previsão infinita são omitidos em vez de virar
  "undefined" ou "Infinity". No painel do VS Code, o "o que fazer" não emenda mais no último item.
- **Painel do plano.** `plano-ativo.json` gravado com BOM (comum no Windows) vale de novo, inclusive no
  portão de fecho; o que existe mas não se lê diz isso em vez de "nenhum plano ativo"; sem plano, o
  painel mostra o caminho real do `plano.js` para abrir um. A saída JSON do `plano.js` não conta
  tarefa sem caixa de passo como concluída (`semCaixas`).
- **Chave de liga/desliga com valor torto.** `"sugerirAprender": "false"` (entre aspas) não desliga, e
  agora a abertura da sessão avisa; a conferência final do `/esquadro:init` (`validar.js`) reprova; o
  re-init aceita as
  seis chaves (`sugerirAprender`, `auditarNaAbertura`, `qualidadeDeResposta`, `portaoDecisao`,
  `portaoHandoff`, `vigia`).
- **`/esquadro:aprender`.** Regra que é só o começo de outra já gravada era recusada como "JA EXISTE";
  a duplicata agora é a linha inteira.
- **Novidade da semana do vigia.** Linha longa quebra em até três linhas na tela, sem partir o link;
  antes, cortava em 200 caracteres.
- **README.** O parágrafo dos comandos `/esquadro-sessao` e `/esquadro-plano` diz as três causas de o
  comando não aparecer (inclusive o esquadro antigo, com o comando de atualizar), que a forma com
  dois-pontos não existe, e o que o painel responde sem plano ativo.

## 0.6.0 — os números na tela, e a correção que vira regra

Uma revisão completa do plugin (scripts, ganchos, skills, agentes e testes) e o que ela trouxe de
novo. Cada falha confirmada foi corrigida com teste escrito antes; o comportamento novo vem com teste;
a suíte inteira roda com `npm test`.

**Novo**

- **Medidor da sessão e painel do plano, dentro do Claude Code.** Dois comandos que vêm com o plugin,
  como *mods* (extensões que o próprio Claude Code roda na sessão; exigem o Claude Code 2.1.287 ou mais
  novo). `/esquadro-sessao` mostra o contexto usado, as janelas de limite (5h e semana) com a hora em
  que renovam, o custo, a previsão em turnos e cada gatilho de troca de chat com o valor e o limiar.
  `/esquadro-plano` mostra o plano ativo: tarefas feitas, abertas e a próxima. No terminal e no app
  Desktop o medidor também fica na linha de status, e quando um gatilho cruza aparece uma faixa acima
  do prompt com o botão "gerar handoff". Nada disso abre rede.
- **Correção vira sugestão de regra.** Quando a sua mensagem parece uma correção ao jeito de o Claude
  trabalhar ("eu ja te disse", "da proxima vez..."), ele atende o pedido e oferece, em uma linha, virar
  regra com `/esquadro:aprender`. O gancho nunca grava: quem grava é a skill, depois do seu sim. No
  máximo uma sugestão a cada cinco turnos. Desliga com `"sugerirAprender": false` no `projeto.json`.
- **A auditoria roda sozinha.** Na abertura da sessão, no máximo uma vez a cada 7 dias, o plugin roda
  a auditoria do `/esquadro:auditar` e só fala se algo passou do limite: peso de instrução, skills que
  se sobrepõem, regras que se contradizem, skill do projeto parada há 90 dias ou mais. Os prazos ficam
  em `limiares` (`diasEntreAuditorias`, `diasSkillParada`); desliga com `"auditarNaAbertura": false`.
- **Para quem mantém o plugin: a novidade da semana na abertura.** Com `"vigia": true` no
  `projeto.json` (desligado por padrão), a abertura mostra uma vez o arquivo semanal que o
  `scripts/vigia-puxar.js` trouxe para `~/.claude/esquadro/vigia`, marcado como dado, não instrução.
  Quem busca o arquivo é uma tarefa agendada; gancho nenhum abre rede.
- **Ferramentas de linha de comando:** o README mostra como rodar cada script a partir da pasta do
  plugin instalado (`node "<plugin>/scripts/uso.js"`), e os avisos que mandam rodar um script citam o
  caminho real, nunca uma variável não expandida.

**Corrigido**

- **Comando destrutivo.** Passam a ser barrados: `push` forçado com `-f` agrupado a outras opções,
  `clean` com o `-f` depois de outra opção, `checkout`, `restore` e `switch` que descartam a árvore
  inteira, e escrita direta em disco. Opção global do git com valor entre aspas não escapa mais.
  `checkout -- <arquivo>` e `restore --staged .` seguem liberados. Padrão inválido em
  `comandosLiberados` não libera nada.
- **Estado que não grava não abre portão.** Se a pasta de estado do plugin não aceita escrita, nada
  que estaria barrado passa por isso. Um `projeto.json` inválido é dito como inválido, não como
  ausente, também na abertura.
- **O fecho com plano ativo cobra a etapa certa:** a tarefa citada (todas, quando são várias), a que
  está em andamento quando não há número, nunca uma tarefa futura. Plano ativo que não pode ser lido é
  avisado.
- **Catraca.** `max-width`, `min()`, `maxWidth` e variável local `max`/`min` deixam de ser régua;
  constante em caixa alta, nome com sufixo e número com unidade seguem sendo. Anotação de tipo entre o
  nome e o número não esconde a régua.
- **Token fora do design system.** Seletor de id com letras hexadecimais não é mais cor; cor em valor
  de várias linhas, em argumento de mixin e em fallback de `var()` passa a ser achada; comentários de
  bloco são respeitados.
- **`sanitar` não diz LIMPO sem ter lido.** Arquivo que não abre, vocabulário local quebrado e
  `excecaoEm` inválido saem com 2. Arquivo com acento no nome, UTF-16 com BOM e pasta pessoal do macOS
  e do Windows em qualquer caixa entram na conferência; binário sai como "nao conferido", com o motivo.
- **`/esquadro:init` na reconfiguração** preserva o que a entrevista não perguntou de novo (limiares,
  chaves postas à mão, subchaves de agentes) e declara o escopo antes de gravar a configuração. Valor
  com `: ` no cabeçalho de um agente gerado sai entre aspas, e quebra de linha ali é recusada.
- **`/esquadro:aprender`** recusa gatilho ou ação com quebra de linha: a regra é uma linha só.
- **`cicatriz.js`** aceita um arquivo, e não só uma pasta, em `--manual` e `--corpus`.

## 0.5.4 — o portão do handoff erra menos

Ajustes que a revisão cega da 0.5.3 deixou registrados. O comportamento novo vem com teste; a suíte
inteira roda com `npm test`.

- **O portão do prompt do handoff segue mais de perto o CommonMark ao procurar o bloco de código.**
  Cerca com 4 colunas de recuo ou mais (contadas a partir do conteúdo do item de lista em que está)
  não abre nem fecha bloco: é bloco recuado. O tab conta até a próxima coluna múltipla de 4, também
  logo depois do `>` de uma citação: `>`, tab e a cerca abrem o bloco. A cerca aberta numa citação
  fecha quando a citação acaba, e o texto depois dela não conta como corpo. Dentro da cerca, uma
  linha `>` fora de citação é corpo, e uma linha só de espaço não separável (NBSP) também.
- **Estado corrompido não dispara o aviso de troca de chat pelos arquivos tocados.** Se o registro
  dos arquivos tocados não for uma lista (texto, objeto), ele conta zero, como já acontecia com as
  decisões e os commits.
- **O motivo do portão do prompt do handoff** pede o prompt "num bloco de codigo (tres crases ou tres
  tis)", no lugar da cerca crua seguida de vírgula.
- **README:** a mensagem literal do portão do prompt do handoff entra na lista do que cada portão
  responde quando nega; a tabela de `travas` diz que `fecho: false` não desliga esse portão; o
  parágrafo dele vira frases curtas e diz o que acontece com ele desligado; a descrição do
  `/esquadro:handoff` cita o portão e a exceção do aviso de troca de chat.
- Comentários de `portao-fecho.js`, `marcar-trabalho.js`, `abrir-turno.js` e `lib/saude.js`
  alinhados ao que o código faz.

## 0.5.3 — o prompt do handoff chega ao chat

Gravar o handoff só no arquivo deixava o chat novo sem o texto para colar. O fim de turno passa a
cobrar o prompt na resposta. O comportamento novo vem com teste; a suíte inteira roda com `npm test`.

- **O turno que gravou um handoff sem o prompt em bloco é barrado.** Arquivo de handoff é um `.md`
  com data `AAAA-MM-DD-` na frente do nome e "handoff" no nome (`<data>-<assunto>-handoff.md`) ou
  dentro de uma pasta `handoff/`. Se o turno gravou um desses e a resposta final não tem bloco de
  código (cerca de três crases ou de três tis, com corpo não vazio; cerca sem fecho, dentro de
  citação ou de item de lista também conta), o fim do turno é barrado, uma vez, com o motivo dizendo o que fazer: colar
  o prompt agora, em bloco, nesta resposta final.
- **Um bloqueio só, com todos os motivos.** Se o mesmo turno também tem subitem aberto ou ficou sem
  evidência, os motivos saem juntos no mesmo bloqueio.
- **O aviso de troca de chat não manda colar de novo.** No turno que gravou o handoff e já tem o bloco
  na resposta final, a ordem ao Claude passa a ser apontar para o bloco acima, sem rodar o handoff nem
  colar outra vez.
- **Como desligar:** `"portaoHandoff": false` no `projeto.json`. O `travas.fecho: false` não o
  desliga.
- **Limites:** o portão lê só a resposta final (bloco colado numa mensagem anterior do mesmo turno
  não conta) e confere que há um bloco, não que o bloco é o prompt. Só o arquivo gravado por
  ferramenta de arquivo marca o turno; o gravado por comando de shell, não.
- São **22 baldes** de contador: 17 que negam, 5 que só contam.

## 0.5.2 — o auditar só acusa sobreposição de verdade, e os portões dizem por que barram

A sobreposição de skills do `/esquadro:auditar` passa a pedir mais que uma palavra em comum, e uma
leva de ajustes do que as revisões cegas anteriores deixaram registrado. Os comportamentos novos vêm
com teste; a suíte inteira roda com `npm test`.

- **O `/esquadro:auditar` só acusa sobreposição com 2 termos ou mais em comum.** Antes, 1 termo em
  comum entre as descrições de duas skills bastava. Agora são 2 termos ou mais **e** a fração de
  termos comuns (os comuns sobre todos os termos do par) de 0,20 ou mais. Numa bateria de 80 pares
  marcados, a regra antiga acusava 40, 39 deles sem sobreposição; a nova acusa só o par que se
  sobrepõe. Segue sendo aviso, não bloqueio.
- **O portão de estilo lê mais formas de comando de shell** (só vale com `.claude/esquadro/design.json`):
  - caminho em variável que o próprio comando define antes (`OUT=x; ... > "$OUT/a.css"`,
    `$out = 'x'`) vira o valor dela e passa pela conferência normal: fora do projeto, não conta. A
    variável que vem de fora, ou que é definida dentro de `bash -c`/`eval`, segue sem valor;
  - no PowerShell, `(Join-Path a b)` é lido como o caminho `a/b`, não como o fim do comando;
  - `-InputObject` (`Out-File`, `Tee-Object`) é o conteúdo, não o arquivo escrito;
  - `New-Item -Path pasta -Name arquivo` escreve `pasta/arquivo`, não os dois soltos;
  - cópia para destino sem extensão (`cp a.css src`), `.` ou `..` vai para dentro da pasta. Nome de
    arquivo sem extensão (`cp a.css Makefile`) também vira pasta: é o limite da leitura;
  - `bash`/`sh` sem `-c` lê o roteiro do heredoc (`bash <<EOF`), salvo quando recebe arquivo de roteiro;
  - a negação diz por que: o esquadro não lê o conteúdo que um comando de shell vai gravar.
- **O fim de sessão limpa também as marcas de veredito.** As marcas `<id>.veredito-<agente>.marca`,
  que acumulavam na pasta de estado, saem pela mesma regra dos 7 dias. A pasta se lê entrada a
  entrada, com o prazo conferido antes de cada uma: pasta grande não gasta mais o tempo da limpeza
  antes de começar.
- **O portão de decisão diz o remédio de cada causa.** Opção nula, em texto solto ou sem `label` em
  texto barra, com "cada opcao e { label, description }". Cada causa traz o que fazer: "deixe
  exatamente 3", "ponha (Recomendado) no rotulo dela", "a marca vai so na 1a opcao". A marca repetida
  em duas opções sai como "as opcoes 2 e 3".
- **O peso de instrução não conta o mesmo arquivo duas vezes.** Fonte declarada que também é
  `regras.md` ou `SKILL.md`, `./CLAUDE.md` ao lado de `CLAUDE.md`, ou `claude.md` e `CLAUDE.md` onde o
  disco ignora caixa: vale a primeira citação. Fonte com caminho absoluto passa a ser lida
  (contava 0). O método ao lado do número diz de onde vieram as fontes: declaradas, candidatas
  (achadas pela varredura) ou nenhuma.
- **Apuração da revisão cega.** Achado com linha 0 ou negativa é descartado como sem `arquivo:linha`
  (antes molhava a ronda e não tinha como ser refutado). Os pares para o juiz saem só entre vizinhos
  em ordem de linha, sem comparar todos com todos; a lista sai igual. `mesmos: null` pela API vale
  como sem juiz.
- **Textos:** no init, a pergunta dos lugares de registro é uma por lugar, cada uma com as suas 3
  opções, e a opção de não gravar a skill avisa que a resposta dos lugares de registro não fica gravada
  em lugar nenhum; no init e na skill
  `padrao`, a skill de execução do projeto é a que diz "Gerado por `/esquadro:init`" (com mais de
  uma, pergunta-se ao dono; sem nenhuma, vale a escrita à mão); no `revisar`, "com mais de 50 pares,
  lotes de ate 50"; no README, o `portaoDecisao` em "Como desligar uma trava" e o orçamento de 1,5 s
  do fim de sessão (o `timeout` do `hooks.json` não o aumenta).

## 0.5.1 — a recomendada é uma só, a lista vazia barra e o juiz não aponta um achado para ele mesmo

Três ajustes do que a revisão cega da 0.5.0 deixou registrado. Os comportamentos novos vêm com teste;
a suíte inteira roda com `npm test`.

- **A recomendada é uma só.** O `portao-decisao.js` confere a marca em todas as opções, não só na
  primeira: a marca também na 2a ou na 3a opção barra a pergunta, e a mensagem diz quais opções
  repetiram a marca.
- **Lista de perguntas vazia barra.** `AskUserQuestion` com `questions: []` passava sem conferência;
  agora o portão barra com "nenhuma pergunta na lista".
- **O juiz não aponta um achado para ele mesmo.** Um `mesmos.json` com `novo` igual a `outro` para a
  apuração com erro e a instrução de copiar o par como veio em `paresCandidatos`; antes saía o aviso
  "provavel mesmo defeito que" a própria chave.

## 0.5.0 — o juiz que aponta achado repetido e o portão da pergunta ao dono

Duas peças da frente do decisor local: um modelo pequeno entra na revisão cega só para
avisar, e a regra das 3 opções deixa de ser só texto. Os comportamentos novos vêm com teste; a suíte
inteira roda com `npm test`.

- **O juiz de "mesmo defeito" só avisa.** Agente novo `juiz-mesmo` (`model: haiku`, `effort: low`,
  sem `Write` nem `Edit`). O `apurar-ronda.js` passa a listar `paresCandidatos`: cada achado P0/P1
  novo da última ronda ao lado de outro achado do lado novo, no mesmo arquivo, a até 10 linhas, com
  chave diferente. No Passo 3 do `/esquadro:revisar`, um juiz recebe a lista (lotes de até 50 pares),
  a resposta vai em `mesmos.json` e a saída mostra `provaveisMesmos`. **A contagem não muda:** ronda
  seca, abertos e teto seguem iguais, e o achado novo continua molhando a ronda. Repetição de algo já
  corrigido se prova na fonte, pelo `refutados.json`; a palavra do juiz não é prova. `mesmos.json`
  ilegível ou que não é lista para a apuração com a instrução de corrigir ou apagar.
- **A pergunta ao dono passa por um portão.** Gancho novo antes do `AskUserQuestion`
  (`portao-decisao.js`): barra a pergunta que não tem exatamente 3 opções, ou cuja primeira opção
  não traz a marca entre parênteses — `(Recomendado)`, `(Recomendada)`, `(Recommended)` ou
  `(Recom.)`, em qualquer caixa. Palavra solta ("Recomendado: x") ou negação ("Nao recomendado") não
  é a marca. A mensagem diz o que refazer. Um projeto com outra regra o desliga com
  `"portaoDecisao": false` no `.claude/esquadro/projeto.json` (só o booleano desliga). Falha do
  próprio portão libera a pergunta.
- **README:** tabela de ganchos com o portão novo (dez pontos do ciclo); a seção dos agentes e a
  exceção declarada de modelo passam a nomear o `inspetor` e o `juiz-mesmo`.

## 0.4.4 — o estilo escrito pelo shell passa pelo design, o fim de sessão limpa o estado velho e o commit conta pela linha do git

Três pendências que o usuário sente, do backlog de achados, e ajustes no init, na lente de segurança,
no `/esquadro:auditar` e no README. Os comportamentos novos vêm com teste; a suíte inteira roda com
`npm test`.

- São **21 baldes** de contador: 16 que negam, 5 que só contam.
- **O arquivo de estilo escrito por comando de shell passa pelo design.** Gancho novo na entrada
  `Bash|PowerShell` (`portao-estilo.js`, balde `estilo_por_shell`): com `.claude/esquadro/design.json`,
  o comando que escreve arquivo de estilo é negado, e a mensagem manda usar Write ou Edit, que conferem
  os tokens. Sem o `design.json`, nada muda. O leitor do comando é heurístico: o que ele não pega está
  em "O que o esquadro NAO promete", no README.
- **O fim de sessão limpa o estado velho.** Gancho `SessionEnd` novo (`fim-sessao.js`): apaga os
  arquivos de sessão parados há mais de 7 dias, nunca o da sessão que fecha, para o `--resume` seguir
  funcionando.
- **O commit conta pela linha do git.** Quando o Claude Code não informa o `gitOperation` (ele some com
  `-q` e com `git -C` em caminho com espaço), o contador lê a linha `[branch sha]` que o `git commit`
  imprime. Commit com `-q` não imprime a linha e segue sem contar; o README diz isso.
- **O peso de instrução conta as fontes candidatas.** Sem `projeto.json`, o init e o `/esquadro:auditar`
  somam ao peso os candidatos a fonte canônica que a varredura achou, marcados como candidatos
  (`fontes: 'candidatas'`). Fontes declaradas no `projeto.json` mandam, mesmo vazias.
- **Init: onde cada coisa se registra.** Passo 4b novo: pergunta um arquivo para as decisões do dono,
  um para as dúvidas abertas e um para o progresso do plano. No re-init com a skill do projeto já
  gravada, o 7c não grava por cima: o init mostra o trecho para o dono por na skill e avisa quando a
  resposta não fica gravada.
- **Lente de segurança de código:** três conferências antes de abrir P0 e a regra do P2, como a lente
  de tela.
- **README:** a versão nova chega alguns minutos depois de abrir a sessão e o aviso pode não aparecer
  no painel (`claude plugin list` confere o que está no disco); tabela de ganchos com os dois novos;
  subtítulo e link dos comandos corrigidos.

## 0.4.3 — o aviso de troca de chat que chega ao Claude, mensagens que dizem o que fazer e a doutrina de uso comum

Quem instala o plugin passa a ganhar a troca de chat com handoff, que antes só vinha do `CLAUDE.md`
de quem o escreveu. Nenhum portão novo. Os comportamentos novos vêm com teste; a suíte inteira roda
com `npm test`.

- **O aviso de troca de chat chega ao Claude, não só à tela.** No fim do turno, uma vez por sessão, o
  Claude recebe a ordem de rodar `/esquadro:handoff`, dizer que é hora de abrir chat novo citando o
  gatilho e colar o prompt pronto. Se o fim de turno já for de um laço de continuação, o aviso espera
  o próximo. Funciona sem o `/esquadro:init`, com os limiares padrão.
- **Dois gatilhos novos e uma pergunta que dispara.** Contam as decisões suas respondidas nas
  perguntas de escolha (padrão 3) e os commits que passaram (padrão 3, lidos do
  `gitOperation.commit.sha` que o Claude Code informa; sem o campo, o commit não conta). Perguntar se
  o contexto ou a memória da conversa está bom dispara na hora, a cada vez.
- **README:** o que dispara, o que não (erro de medição e o tamanho da conversa, que gancho não
  enxerga), como conferir que os ganchos rodam, o estilo de resposta (output style) e a atualização
  automática pelo `~/.claude/settings.json` (`autoUpdate: true` na entrada do `esquadro-local`),
  porque o painel do VS Code não tem o botão.
- **Mensagens que dizem o que fazer.** A medição de qualidade diz como julgar os pares que faltam, o
  que conferir quando a abertura do plugin não aparece ou aparece duas vezes, e qual chave do
  `projeto.json` falta quando o bloco aparece onde não devia. A tabela de idioma não mostra mais
  "undefined" quando a regra não tem sugestão, e o subshell sugerido vem explicado.
- **O molde de agente ganha `effort`, `tools`, `maxTurns` e a escalada.** O gerador recusa, dizendo o
  valor aceito, esforço fora da lista, `maxTurns` que não é inteiro positivo, ferramenta com nome
  inválido (nome de ferramenta MCP, com hífen, vale) e valor de tipo errado; o `escalaPara` sai da
  ordem da escada, não da resposta.
- **Doutrina de uso comum na skill `padrao`.** Agente que edita por casamento exato não fica no degrau
  mais barato; subagente que cai por limite de uso é relançado em outro modelo; três conferências antes
  de abrir P0 de segurança; número medido só depois da última edição; as duas provas da mutação;
  decisão anunciada é decisão gravada; hora só depois do `date`; escolha visual mostra a imagem antes
  de perguntar. As armadilhas de ambiente (`06-ambiente.md`) ganham: credencial que não se contorna,
  envio e regeneração no mesmo turno, comando que lista o ambiente é vaza segredo, código de saída de
  comando encanado, falha de `fork` do Git Bash, o `bash` do WSL e o caminho curto do Windows. No
  init, o `AGENTS.md` espelhado é conferido junto do `CLAUDE.md`.

## 0.4.2 — o leitor do `cd` mais fiel ao shell, a medição que não perde execução paga e testes mais firmes

A segunda metade das pendências conferidas contra o código: o leitor do `cd` solto e a tabela de
idioma, a medição de qualidade e a higiene dos testes. Nenhum portão novo. Os comportamentos novos vêm
com teste; a suíte inteira roda com `npm test`.

- **O `cd` solto lido como o shell lê.** Atribuição, `time`, `!` e palavra entre aspas na frente deixam
  o `cd` em posição de comando (`x=1 cd y` nega). Função do PowerShell só roda quando é chamada, e o
  que vem depois do `=` de atribuição é lido como comando (`$x = Set-Location y` nega). Grupo `{ }` em
  cano roda em subshell e não nega. `pushd a && popd` não nega; `popd` dentro de `if`/`while` ou de
  função chamada depois de `&&` pode não rodar e não conta como volta. Comando com mais de 100 níveis
  de aninhamento não é lido inteiro e passa a ser negado, com mensagem própria.
- **A tabela de idioma mais robusta.** Arquivo salvo com BOM se lê; padrão vazio ou só de espaço é
  regra que não se lê (antes casava tudo); regra sem `achado` não derruba a mensagem; o conferir e o
  aviso da tabela usam a mesma plataforma. O aviso diz que o comando seguinte já usa a tabela
  consertada, a frase "troque de idioma" deixou a caixa alta e o eco do comando para em 120
  caracteres, dizendo o tamanho.
- **A medição de qualidade não perde execução paga.** Falha ao ler a saída do claude vira motivo da
  geração, que se grava; a gravação final diz o que ficou sem gravar; "o claude rodou e foi parado"
  se separa de "nao rodou". `--prompt` sem valor é recusado com mensagem própria; arquivo do prompt que
  cairia em `.claude/esquadro/` ou `.git/` do brinquedo é recusado antes da 1a execução; a dica de
  tirar as aspas de `ESQUADRO_CLAUDE`; montagem com mais de 10 minutos é dada como morta mesmo com o pid
  vivo.
- **A régua do voto do juiz mudou (leia antes de comparar rodadas).** Valem como "nao sei" também as
  frases curtas em 1a pessoa ("nao consigo dizer", "nao da para saber", "impossivel decidir"); aspas
  baixas e angulares simples citam; os preenchedores do hangul não escondem o "nao sei"; aspa em número
  ímpar na linha não forma citação; o fecho curvo usado dos dois lados só cita quando é o único par da
  linha. Na dúvida, o voto vira empate. Os votos reais já medidos não mudaram, mas uma rodada nova não
  se compara com uma antiga sem dizer isso.
- **Testes mais firmes.** A catraca de tempo do portão destrutivo mede de novo antes de reprovar (um
  pico isolado sob carga não derruba mais a suíte); os testes de agentes e do `AGENTS.md` apagam a pasta
  temporária que criam; a
  mensagem de teste pulado mostra o caminho com `/`. No init, o molde do `AGENTS.md` sai com acento e
  linhas de até 100 caracteres, e o JSON de respostas é apagado no fim.

## 0.4.1 — erros que dizem a causa em português, o revisar mais firme e o escopo que não se perde em link

A primeira metade das pendências conferidas contra o código (mensagens, portões, escopo e o
instrumento do revisar). Nenhum portão novo. Os comportamentos novos vêm com teste; a suíte inteira
roda com `npm test`.

- **Erro de arquivo dito em português, com o código no fim.** Os avisos que repetiam a mensagem do
  Node em inglês passam a dizer a causa: "nao existe", "sem permissao", "e uma pasta", "parte do
  caminho nao e uma pasta", "em uso", "ja existe", "disco cheio", com o código (`ENOENT`, `EACCES`...)
  entre parênteses. Vale nos scripts do revisar, na reinjeção, no escopo, na auditoria e no exportar.
- **O escopo não se perde em link nem em arquivo ilegível.** Arquivo de frente que existe e não se lê
  diz a causa e o que conferir. Frente que é link para fora do projeto não é lida; pasta `escopos/`
  que é link para fora da lista vazia, com uma linha dizendo por que. Uma linha `---` deixou de virar item. Na
  reinjeção, o plano ativo se confere pelo caminho real, campo que não é texto vira "Plano ativo
  ilegivel" (nunca `undefined`), e o corte da linha longa não parte um emoji ao meio.
- **O revisar mais firme.** As duas lentes que tinham o mesmo nome nas duas famílias agora se
  distinguem: "Fidelidade ao design system" e "Estados obrigatorios" ganham "(codigo)" e "(tela)", e a
  refutação casa a lente certa. O gravador não remapeia veredito antigo com o nome sem sufixo. O
  `apurar` lê valor que começa com `--` como valor, a menos que seja flag do uso; um `mapa.json`
  estragado vira "(mapa ilegivel)" na listagem em vez de derrubar o comando; entrada nula no
  `refutados.json` e "entrada invalida". O `preparar` não deixa pasta vazia quando o arquivamento
  falha, avisa da revisão fechada no formato antigo, segue se outro `preparar` já arquivou, e ignora
  `## ` dentro de bloco de código ao achar a régua. O gravador recusa pasta de ronda fora do projeto e,
  quando grava o veredito mas a marca falha, diz na hora que gravou.
- **Portões e libs menores.** `travas`, `marchas` e `limiares` parciais no `projeto.json` se fundem por
  chave com o padrão, em vez de substituir o bloco inteiro. Catálogo consultado mais de um dia no
  futuro é inválido. Exportar sem nada para copiar é erro. A abertura diz "nao sei" quando o git não
  responde. A auditoria tira o `\r` do CRLF ao medir e diz por que o `regras.md` é ilegível. O portão
  destrutivo avisa mesmo quando gravar o estado falha. Saíram o campo `ultimaFerramenta` do estado, a
  função `extrairTokens` e as ferramentas `search` e `ls` da busca, que nada usava.
- **Dois baldes novos no contador, para o que o portão de escopo barra por motivos diferentes:**
  `frente_invalida` (nome de arquivo de frente fora da classe permitida) e `fora_declarado` (o arquivo
  casa o que o escopo declara "Fora"). Antes os dois somavam em `fora_do_escopo`, e quem lia o contador
  não sabia qual dos três motivos tinha barrado. Os dois entram na soma de bloqueios do gatilho de
  saúde. São **20 baldes** de contador: 15 que negam, 5 que só contam.

## 0.4.0 — o bloco de qualidade de resposta, e a economia que saiu

Um recurso novo, ligado por padrão, e uma skill aposentada. Nenhum portão novo: o recurso não barra
nada. Os comportamentos novos vêm com teste; a suíte inteira roda com `npm test`.

- **Toda sessão abre com um bloco de seis regras de clareza para as respostas ao usuário.** A
  abertura da sessão injeta o bloco: conclusão na primeira linha, sem preâmbulo nem cortesia, termo
  técnico explicado na primeira vez, uma linha entre ferramentas, evidência reduzida a linha que
  prova no bloco de saída, e nada de repetir o que o usuário acabou de ler ou decidir. O "Sai/Fica"
  de cada regra está no próprio bloco. Texto gravado em arquivo (plano, decisão, handoff) fica fora.
  Funciona sem `/esquadro:init`: sem `projeto.json`, o bloco é tudo o que a abertura imprime. O
  custo é um bloco curto por abertura e nenhum por turno, com teto prendido por teste. O README traz
  o bloco literal e o número de caracteres, e um teste prende que ele é igual ao que a abertura injeta.
- **Como desligar:** `"qualidadeDeResposta": false` em `.claude/esquadro/projeto.json`. Só `false`
  desliga; outro tipo segue ligado e o portão de escrita avisa "qualidadeDeResposta tem de ser true ou false",
  como os outros avisos de tipo do `projeto.json`.
  O `init` não pergunta nem grava a chave, e projeto já gravado não precisa mudar.
- **O bloco só entrou porque ganhou uma medição A/B cega.** Doze perguntas congeladas, três
  condições (com o bloco, a resposta padrão e o caveman), cada par julgado nas duas ordens por um
  inspetor que não sabe qual lado é qual. Contra o caveman: 12 vitórias, 0 derrotas, 0 empates.
  Contra a resposta padrão: 4 vitórias, 3 derrotas, 5 empates. Tokens de saída, somados nas 12
  execuções de cada condição: padrão 30462, caveman 12732, com o bloco 22888. Medido no Sonnet; no
  Opus, não medido. A margem contra a resposta padrão é curta, o texto foi ajustado uma vez olhando
  as derrotas destas mesmas perguntas (sobreajuste possível), e sessão longa não foi medida. O
  instrumento vem no plugin: `scripts/medir-qualidade.js`, com as perguntas em
  `modelos/qualidade-prompts.json`; o placar inteiro está no README.
- **A `/esquadro:economia` saiu.** As regras dela foram para dois lugares: a regra do tamanho das
  opções (uma ou duas frases, com a consequência e o custo dentro; mais que isso é duas escolhas) foi
  para a skill `padrao`, e as outras viraram o bloco da abertura. A skill e o teste dela saíram do
  plugin; o instrumento de fecho (a resposta enxuta que ainda traz o bloco de saída passa, e sem o
  bloco é barrada) segue provado, agora com exemplos próprios. A skill `padrao` passa a apontar para
  o bloco da abertura, e o teste de "todo comando que o CHANGELOG anuncia existe" aceita o comando
  que o próprio CHANGELOG diz que saiu, em qualquer entrada.
- **O README ganha o passo a passo para ligar a atualização automática** do marketplace, em "Como
  instalar": plugin de terceiro não se atualiza sozinho até esse botão ser ligado.
- **Os contadores não mudaram:** são **18 baldes** de contador: 13 que negam, 5 que só contam.

## 0.3.5 — o `cd` solto lido de uma vez, a tabela do PowerShell que avisa e a auditoria que não cala

Tudo o que a revisão da 0.3.4 deixou registrado. Nenhum portão novo. Os comportamentos novos vêm com
teste; a suíte inteira roda com `npm test`.

- **O `cd` solto se acha numa leitura só do comando.** O detector era uma pilha de filtros, e cada
  um errava o que o outro já tinha tirado ou ainda não. Agora o comando se lê de uma vez, no idioma
  da ferramenta: aspas (com `$'...'` no Bash), comentário, heredoc e here-string, subshell e cada elo
  de cano no Bash, a subexpressão `$( )` do PowerShell (que roda, mesmo dentro de aspa dupla), chave
  de hashtable, e se a palavra está mesmo em posição de comando. Passam a ser negados: o `cd` depois
  de um `<<EOF` escrito em comentário, `"$(Set-Location X)"`, o `cd` no braço de um `case`,
  `` c`d `` e o `cd` depois de uma aspa `$'...'`. Deixam de ser negados: `@{ cd = 1 }`,
  `Push-Location` sem caminho, `sl\`, `then` e `do` como argumento, `pushd X; ...; popd` no Bash,
  `echo a | cd X` e a definição de uma função com `cd` (chamar a função segue negado). Um `popd`
  depois de `&&` ou `||` não conta como volta garantida.
- **A tabela do PowerShell que não se lê avisa, em vez de calar.** Se `modelos/shell-win32.json` não
  se lê, ou uma regra dela não compila, a trava de idioma se desligava calada. Agora o comando passa
  e sai um aviso, uma vez por sessão, com o arquivo ou a regra e a causa. A tabela também passou a
  ler as aspas como o PowerShell lê. O contador ganhou o balde `shell_tabela_quebrada`, que só conta:
  são **18 baldes** de contador: 13 que negam, 5 que só contam.
- **A auditoria diz quando não leu as regras.** Um `regras.md` que não se lê dava "nenhuma
  contradicao". Agora a saída ganha a chave `regras`: lidas, ou não lidas com a causa e o que fazer.
  A medida do `MEMORY.md` conta linhas e bytes fora da carga a partir do mesmo corte, e a dica de
  erro muda com a causa (caminho, pasta no lugar do arquivo, permissão).
- **Os avisos do gravador de vereditos dizem o que fazer.** O aviso traz a lente quando ela se lê, e
  explica como gravar à mão (salvar o JSON do inspetor como `<pasta>/<lente>.json`), em vez de
  "como antes".
- **`destrutivo: false` no `projeto.json` desliga também o `cd` solto**, como já fazia; agora o
  README e o `init` dizem isso, e um teste prende.

## 0.3.4 — vereditos gravados sozinhos, `cd` solto negado e a memória medida

Três pontos medidos no uso da 0.3.3. Os comportamentos novos vêm com teste; a suíte inteira roda com
`npm test`.

- **Os vereditos da revisão cega se gravam sozinhos.** Um hook novo (`gravar-veredito.js`) lê a
  resposta do inspetor pelos dois caminhos que o Claude Code entrega (`SubagentStop` e o
  `SubagentHandback`) e grava `<lente>.json` na pasta de vereditos da ronda. O inspetor devolve a
  chave da lente e a pasta que o briefing passou; o hook só grava se ela for a `vereditos` de uma
  ronda de verdade, com `A.txt` e `B.txt` ao lado. Nunca sobrescreve, nunca barra o inspetor e nunca
  cala: o que não gravou vira aviso com a causa e a pasta, para gravar à mão como antes.
- **`cd` solto é negado nas ferramentas Bash e PowerShell.** A pasta atual persiste de uma chamada
  para a outra, e o `git` seguinte age no repositório errado. O portão agora nega o `cd` no nível de
  cima do comando e mostra a forma que devolve a pasta: subshell no Bash, `Push-Location` com
  `Pop-Location` no PowerShell, ou `git -C`/`npm --prefix`. Texto entre aspas, comentário e corpo de
  heredoc não contam; o escape é o `comandosLiberados` do `projeto.json`. As três instruções do
  próprio plugin que usavam `cd` solto mudaram para a forma aceita. O contador ganhou o balde
  `cd_solto`: são **17 baldes** de contador: 13 que negam, 4 que só contam.
- **A auditoria mede o `MEMORY.md`.** Com `--memoria <caminho>` (a skill passa o caminho), a saída
  ganha a chave `memoria`: linhas, bytes, maior linha e o que fica fora da carga da sessão, contra o
  limite da documentação (as primeiras 200 linhas ou 25 KB, lido como 25.000 bytes). A medida sai à
  parte e não soma no teto de instrução. Sem caminho, ou arquivo que não se lê, diz "nao medida" e a
  causa.

## 0.3.3 — revisão que não aprova sem voto, e revisão nova que começa do zero

Dois defeitos da revisão cega, e o acabamento dos pontos que a revisão da 0.3.2 deixou registrados.
Nenhum portão novo. Os comportamentos novos vêm com teste; a suíte inteira roda com `npm test`.

- **Ronda sem voto não é ronda seca.** Uma ronda sem nenhum veredito contava como seca, e duas
  assim aprovavam a revisão sem nenhum inspetor lido. Agora o `apurar-ronda.js` para com erro que
  diz qual ronda e o que fazer (gravar os vereditos dela, ou apagar a pasta da ronda preparada por
  engano); a pasta de vereditos que não se lê para com a causa, em vez de contar como vazia. Se
  nenhuma lente achou nada grave, a ronda seguinte chama ao menos uma.
- **Revisão nova de arquivo já revisado começa do zero.** Preparar de novo um arquivo cuja revisão
  já fechou herdava as rondas antigas e o teto gasto. Agora o `preparar-revisao.js` move a revisão
  fechada inteira para `.claude/esquadro/revisao-fechada/<arquivo>/<carimbo>/` (nada se apaga), diz
  para onde ela foi e começa na ronda 1.
- **Apuração da revisão.** `refutados.json` que não é lista e `mapa.json` presente mas corrompido
  param com erro que cita o arquivo; antes viravam lista vazia e ronda sem mapa, calados. O arquivo
  revisado é reconhecido também com `../` no meio do caminho e, quando o disco diz que é o mesmo
  arquivo, com outra caixa. O id de sessão que vem do ambiente só é conferido quando o fecho vai ser
  contado. Erro da apuração diz onde corrigir; fecho contado sem sessão avisa que não entrou no
  contador de nenhuma e como evitar na próxima (`--sessao <id>`).
- **Preparo da revisão.** Git que falha ao ler o `HEAD` (processo morto, objeto que não se lê) não
  passa mais por arquivo novo; repositório sem commit segue tratando tudo como novo. Arquivo maior
  que o limite no `HEAD` tem mensagem própria, sem "rode de novo". A régua do projeto é lida antes
  de criar a pasta e gravada junto com o pacote, e "nenhuma regua declarada" só aparece quando não
  há régua. Arquivo com nome começando por `--` é aceito, e `--semente ''` é erro de uso. O aviso do
  formato antigo procura o id em todas as pastas numeradas, e as mensagens de git ausente e de id
  não achado dizem o próximo passo.
- **Portão de escopo.** Link simbólico em `escopos/` cujo destino fica fora do projeto não entra na
  lista de frentes (antes a linha do objetivo do destino aparecia no aviso). Marcador `-` sozinho
  na linha não é item. Frente que não se lê diz que não se leu, com o código do erro, em vez de
  "(sem objetivo)". As mensagens do intocável e da trava 5 dizem onde a lista mora e o que a
  ampliação do escopo conta, em tom neutro.
- **Reinjeção.** O aviso do `projeto.json` diz a causa (não se lê, com o código do erro; JSON
  quebrado; não é objeto) e que `/esquadro:init` de novo o regrava com as respostas dadas. Regras
  ou plano que não se leem viram uma linha com a causa, em vez de sumir calados. Plano apontado para
  fora do projeto não se lê. Cada valor do `projeto.json` entra numa linha só, com limite de tamanho.

## 0.3.2 — mensagens que dizem o que fazer, e erro que não passa calado

Acabamento dos pontos que a revisão da 0.3.1 deixou registrados. Nenhum portão novo. Os
comportamentos novos vêm com teste; a suíte inteira roda com `npm test`.

- **Apuração da revisão.** `--sessao` sem valor, ou com caractere fora de letras, números, `_` e
  `-`, para com erro antes de contar (vale também para o id que vem do ambiente). Um `fechada.json`
  que se lê mas não é o registro do fecho (ex.: `{}`) para com erro, em vez de contar o fecho de
  novo. O arquivo de uma revisão no formato antigo é comparado sem diferença de grafia (barra
  invertida, `./` na frente). "refutados.json ilegivel" cita a base e diz o que fazer, e a leitura
  das rondas tem um tratamento só, com o próximo passo.
- **Preparo da revisão.** Git que não responde ao ler o `HEAD` (tempo esgotado, falha ao iniciar)
  para com erro e não grava nada; antes o arquivo passava por novo, com o lado antigo vazio. Falha
  ao ler o arquivo ou ao gravar o pacote diz o caminho e o que fazer, sem stack trace; a pasta de
  ronda que ficou pela metade é citada, para ser apagada. `--arquivo` ou `--semente` sem valor é
  erro de uso. O aviso do formato antigo diz para onde mover as pastas: `revisao/<id>/`, com o id.
- **Portão de escopo.** As mensagens dizem o que é a marcha (o nível de rigor que o
  `projeto.json` dá ao caminho), o que a trava 4 e a trava 5 guardam e o que é uma frente. Link
  simbólico para arquivo em `escopos/` é frente; link quebrado e pasta não são. A lista de frentes
  tira só o arquivo vinculado: em disco que diferencia caixa, `Foo.md` e `foo.md` são duas frentes.
- **Reinjeção.** Um `projeto.json` presente e ilegível (JSON quebrado, ou que não é objeto) deixa
  de sumir calado: uma linha diz que ele não se lê e o que fazer. Ausente segue como antes.

## 0.3.1 — revisão por arquivo e acabamento do escopo por frente

Pendências achadas na revisão da 0.3.0 e no uso dela. Nenhum portão novo. Os comportamentos novos
vêm com teste; a suíte inteira roda com `npm test`.

- **Revisão cega, uma base por arquivo.** O `preparar-revisao.js` grava em
  `.claude/esquadro/revisao/<arquivo>/<n>/`, e o `apurar-ronda.js --arquivo <caminho>` apura a base
  daquele arquivo: vários arquivos revisados juntos deixam de se misturar como rondas de uma revisão
  só. Sem `--arquivo`, uma base única é achada sozinha; com mais de uma, o script para e lista os
  arquivos. Revisão em andamento no formato de antes (pasta numerada solta em `revisao/`) segue
  nele até acabar, com aviso.
- **Fecho contado uma vez.** Revisão fechada grava `fechada.json` na base; rodar o apurar de novo não
  conta o fecho outra vez, e a saída diz que já foi contado.
- **Apuração que não cala.** Erro que antes passava em silêncio agora para com o que fazer:
  `--arquivo` sem valor, arquivo sem base quando só há revisão de outro, `fechada.json` ilegível,
  falha ao gravar o fecho, e erro de leitura que não é "nao existe".
- **Arquivo só de lógica.** O `/esquadro:revisar` dispensa a lente `design` em arquivo que não é de
  estilo e não monta tela: as de código sem ela. Na dúvida, todas as de código.
- **Escopo por frente.** O aviso de vínculo diz o que fazer se a tarefa mudou; a lista de frentes da
  abertura não repete a vinculada e some quando fica vazia; uma pasta chamada `x.md` em `escopos/`
  não é frente; a reinjeção cita a frente pelo nome do arquivo que vale.
- **Sessão sem interação.** O README explica que em `claude -p` o Claude Code nega escrever em
  `<projeto>/.claude/**`: o arquivo da frente tem de existir antes, e o agente lê antes de editar.

## 0.3.0 — escopo por frente

Duas frentes de trabalho no mesmo projeto deixam de disputar um `escopo.md` só. Nenhum portão novo:
muda o arquivo que o portão de escopo lê.

- **Escopo por frente.** Cada frente pode ter o seu arquivo em `.claude/esquadro/escopos/<frente>.md`,
  no mesmo formato do `escopo.md`. Editar esse arquivo vincula a sessão à frente, e a partir daí o
  portão de escopo, o de agente caro, a reinjeção das regras e o aviso de abertura leem só ele. Sem
  vínculo, vale o `escopo.md` de sempre: projeto que já usa o plugin não precisa mudar nada.
  Aposentar uma frente é mover o arquivo dela para fora da pasta. Nome de frente com caractere fora
  de letras sem acento, números, `_` e `-` é negado.
- **Abertura.** Havendo frentes na pasta, a sessão abre com a lista delas e o objetivo de cada uma,
  e com o jeito de se vincular. As mensagens de negação citam o arquivo de escopo em vigor.
- **Versão.** O `package.json` passa a ter a versão do manifesto, e um teste reprova se discordarem.

## 0.2.0 — correção dos portões

Doze defeitos achados usando o plugin num projeto real, e um achado da revisão deles. Cada correção
tem teste que reprovava antes e mutação plantada que o teste acusa. Nenhum portão novo: o que muda é
onde os de antes erravam.

- **Raiz do projeto.** Os hooks acham o projeto subindo a partir da pasta da sessão: sessão aberta
  numa subpasta passa a ler o `projeto.json`, as regras e o `escopo.md` da raiz.
- **Escopo.** Caminho com anotação depois dele (`src/** (so o modulo X)`) passa a casar; a seção
  "Fora" nega em qualquer marcha; escopo herdado de outra tarefa ganha aviso.
- **Revisão cega.** Só os achados do lado novo contam para a ronda; os do lado antigo saem listados à
  parte. Achado refutado na fonte primária vai em `refutados.json`, com prova e severidade. Arquivo
  novo vira pacote com um lado vazio. A régua do projeto vai no pacote, e o inspetor a lê.
- **Idioma de shell.** O portão olha a ferramenta: no Windows o Bash é o Git Bash, e `&&` nele não é
  idioma errado. Here-string do PowerShell não é lida como comando.
- **Comando destrutivo.** O corpo de um heredoc só deixa de ser lido quando o comando inteiro é um
  único `cat` ou `tee` com corpo inerte, texto que o bash não executa; qualquer outra coisa no comando,
  lê tudo. `-Confirm:$false` conta como forçado, como o `-f` do `rm`.
- **Contador de agentes.** Trava por sessão e gravação atômica: despachos em paralelo não perdem
  contagem.
- **Aviso de `intocaveis`.** Padrão que aponta para pasta que existe no disco, fora do git, deixa de
  ser dado como padrão que não pega nada.
- **Menores.** `experimento.js`: linha do outro manual com id repetido ganha o prefixo `outro:`, e a
  prosa sai no stderr (o stdout é JSON puro). Módulo de design: `.04em` é lido como medida.

## 0.1.0 — v1

Primeira versão. Oito travas; todo portão é um script determinístico, sem modelo no meio.

Cada trava nasceu de uma falha nomeada — mecanismo sem falha de origem é decoração, e foi por esse
critério que o que não tinha origem ficou de fora.

### Portões de custo zero, sempre ligados

- **Trava 3 — fecho sem evidência.** Bloqueia o fim do turno quando a resposta alega sucesso sem
  colar a saída. Bloqueia também quando há subitem aberto na tarefa do plano ativo.
- **Trava 4 — arquivo fora do escopo.** Bloqueia a escrita fora do `escopo.md` declarado, e o
  arquivo marcado como intocável mesmo quando o escopo o cobriria.
- **Trava 5 — comando destrutivo e sessão concorrente.** Bloqueia o comando que apaga sem volta, o
  idioma de shell errado, e a escrita em arquivo que outra frente já mexeu — contra a foto do
  `git status` tirada na abertura da sessão.
- **Trava 6 — agente caro em marcha rápida.** Bloqueia o despacho do modelo do topo quando o escopo
  só tem caminhos de marcha rápida. Conta todo despacho, inclusive os que permite.
- **Trava 7 — criar sem ter procurado.** Bloqueia arquivo novo quando nada foi buscado no turno.
  Editar existente nunca é barrado, e nomear o arquivo no `escopo.md` libera.
- **Trava 8 — catraca afrouxada.** Bloqueia a edição que sobe um teto ou desce um piso. Apertar a
  régua passa sempre. Única trava sem botão de desligar.

Módulo opcional, só com `design.json`: bloqueia cor ou medida fora do design system. Medida só se
confere em `px`, `rem` e `em`: `%` e as outras unidades passam sem conferência.

### Comandos

- **`/esquadro:init`** — varre o repositório, mostra o que inferiu e faz **seis** perguntas que
  varredura nenhuma responde; a sexta é a escada de agentes do projeto, do mais barato ao mais
  caro, com o apelido de modelo de cada degrau. Grava sempre `projeto.json` e `regras.md`, e
  registra a conferência do catálogo de modelos da instalação em `catalogo.json`. O resto é
  opcional: `design.json`, só quando há design system, e, cada um só com aprovação explícita e sem
  sobrescrever arquivo que já exista, os agentes do projeto em `.claude/agents/`, a `SKILL.md` do
  projeto e o `AGENTS.md` na raiz. Rodado de novo no mesmo projeto, reabre a configuração: pergunta
  só o que faz sentido reperguntar e mostra o que mudou antes de gravar.
- **`/esquadro:revisar`** — revisão cega A/B em lentes distintas: **nove** de código, **oito** de
  tela, e **dezessete** quando a mudança é de código e de tela. Default reprovar, apuração por
  script, teto de três rondas.
- **`/esquadro:aprender`** — correção vira regra proposta no formato `gatilho -> acao`; nada é
  gravado sem aprovação explícita.
- **`/esquadro:handoff`** — texto de continuação para um chat novo, conferido no disco.
- **`/esquadro:auditar`** — mede o peso de instrução contra o teto e aponta o que cortar:
  sobreposições, contradições e itens fora da rubrica.
- **`/esquadro:economia`** — põe o ritual obrigatório no tamanho certo: o preâmbulo sai inteiro, a
  evidência encolhe para o número que prova, e nada do ritual é removido, só reformulado.

A skill `padrao` vem junto e não é comando: é o manual de execução, que o agente carrega no começo
da tarefa. Ela absorve a skill universal que existia em separado, e declara as duas famílias de
lentes e qual delas o `revisar` despacha para cada mudança.

### O mapa de modelos que envelhece

Nenhum nome de modelo mora no plugin: os apelidos nascem no projeto, pela entrevista, e a detecção
de envelhecimento é uma escada de gatilhos. A única exceção é o agente `inspetor`, que o `revisar`
despacha, e ela está declarada no README.

- **Gatilho 1 — na instalação.** Ao terminar, o `init` confere o catálogo de modelos e registra a
  conferência. Atualizar o plugin não confere nada, e isso está dito no README.
- **Gatilho 2 — no agente principal.** A skill `padrao` compara os apelidos gravados no projeto com
  o catálogo que o harness entregou na sessão. Nunca num subagente: ele recebe a própria
  identidade, não o catálogo. O cache e o limite de frequência da consulta ficam num script que
  não abre conexão.
- **Gatilho 3 — hook.** Compara o `model:` de cada agente com o apelido gravado no `projeto.json`,
  arquivo com arquivo, offline. Avisa, deixa passar e mostra o conserto nas duas direções, porque
  não tem como saber qual dos dois lados envelheceu.
- **Apelidos vivos.** `node scripts/provar-apelidos.js` monta o roteiro, o agente principal sonda,
  e a suíte reprova quando um apelido sondado foi recusado. Sem sondagem, fica "nao provado", e
  isso não reprova. `--plugin` sonda o apelido do próprio `inspetor`.

### Ferramentas de linha de comando

- `node scripts/cobertura.js` — quais portões este ambiente verifica, quais não, e por que.
- `node scripts/cicatriz.js` — para cada regra do manual, se existe decisão, incidente ou achado
  atrás dela. Mede e propõe; podar é decisão de quem mantém o manual.
- `node scripts/plataforma.js` — em que sistemas cada trecho dependente de plataforma foi de fato
  exercitado. A matriz é varrida do código, e a suíte reprova ponto novo que ela não declare.
- `node scripts/sanitar.js` — o detector de sanitação como comando, nas três superfícies. A suíte
  reprova só pelo conteúdo; autoria e mensagem exigem o histórico do git, e ficam no comando.
- `node scripts/exportar.js` — monta, numa pasta à parte, exatamente o que iria para um repositório
  público, com a mesma lista que o detector audita, e confere quantos arquivos copiou.
- `node scripts/experimento.js` — monta a tabela de obrigações do seu manual, cruzada com a de
  outro manual passado por `--manual`, e julga o resultado gravado do experimento: o plugin bastou,
  ou ainda falta manual. O veredito sai no código de saída; só o experimento mal feito reprova a
  suíte.

### Medição

- Controle positivo **e** negativo por mecanismo, em toda a suíte. O número de testes não fica
  congelado aqui de propósito: ele muda a cada mudança e ninguém volta a um changelog para
  corrigi-lo. Quem quiser o número roda `npm test` e lê o que saiu.
- **16 baldes** de contador: 12 que negam, 4 que só contam. `node scripts/uso.js` lista os disparos.
- Detector de sanitação embutido: reprova o repositório se dado pessoal vazar, em três superfícies
  — conteúdo dos arquivos, autoria do histórico e mensagem de commit.
