'use strict';
const escopo = require('./escopo.js');

// ===========================================================================
// D51: O LEITOR. A trava LE o comando antes de casar as regras.
//
// Tres revisoes seguidas reprovaram pelo mesmo fundo: as regras casavam TEXTO,
// nao COMANDO. Cada rodada de regex fechava um buraco e abria outro - comentario
// de bloco (`<# & #>`), continuacao de linha e separador dentro de aspas passavam
// por baixo do casamento de texto; e o ancoradouro do apelido, por nao saber o
// que e posicao de comando, barrava `-Pattern del -Recurse`.
//
// NAO reabre a D48: o texto entre aspas CONTINUA sendo classificado, e
// `bash -c "rm -rf src"` continua barrado. A aspa serve so para saber ONDE UM
// COMANDO TERMINA, nunca para ignorar o que esta dentro dela - tanto que um
// argumento entre aspas com espaco dentro e RELIDO como comando aninhado.
// ===========================================================================

// Fora de aspas, cada um destes encerra o comando corrente. `{` e `}` entram
// porque delimitam bloco de script: em `... | ForEach-Object { rd $_ -Recurse }`
// o `rd` esta em posicao de comando DENTRO do bloco.
// `(` e `)` NAO entram: eles separam TOKEN, nao comando. Se cortassem o
// segmento, `Remove-Item (Get-Item src) -Recurse -Force` escaparia.
const SEPARA_SEGMENTO = ';|&\n\r{}';
const SEPARA_TOKEN = '()';

// Um token logo depois destes esta em posicao de comando: e assim que
// `powershell -Command rd src -Recurse` continua barrado sem que
// `Copy-Item rd dst -Recurse` vire falso positivo.
// UMA OU MAIS barras antes do terminal: a conversao de caminho do MSYS (Git
// Bash) troca um `/c` sozinho por `C:/`, entao `cmd /c` NAO executa a partir
// do gancho `Bash` e `cmd //c` executa - medido com `echo`. Aceitar so uma
// barra deixava as tres regras de token inteiras de fora nesse gancho (D57).
// O regex nao codifica a paridade do parser do cmd.exe (`//c` executa, `///c`
// nao, `////c` executa): sobre-bloquear a forma que nao executa e inofensivo,
// e depender de versao de MSYS nao seria.
// O introdutor e uma CLASSE, nao uma grafia (D58/D61). Antes do terminal o
// cmd.exe aceita um AGLOMERADO de chaves separadas por barra, e ele PULA chave
// desconhecida em vez de recusar: `//q/c`, `//c/c`, `//e:on/c`, `//t:0a/c`,
// `//1/c`, `//_/c`, `//zz/c`, `//srv/c`, `//x:y:z/c`, `//srv/dados/c` e
// `//1/2/3/c` TODAS executam - medidas com `echo`. Por isso a chave e qualquer
// corrida sem barra e sem branco, e NAO uma letra: supor letra foi o erro da
// D58, e e o mesmo erro da D57 um nivel acima (D61).
// O terminal tampouco e so `c`/`k`: a-z foi enumerado, duas vezes, e as letras
// que executam sozinhas sao EXATAMENTE `c`, `k` e `r` - o `/r` e alias de `/c`.
// O terminal e o ULTIMO campo: `//c/q` NAO executa, porque o `/c` encerra a
// leitura de chaves e `/q` passa a ser o comando. Por isso o `$` no fim importa.
// NAO cobre a forma COLADA (`cmd //cdel /s /q build`, `cmd /c del/s/q build`):
// ela executa, mas tambem passava no fix round 4 - e limite pre-existente,
// declarado no desenho secao 10 por decisao do dono, nao regressao.
// Retrocesso medido, nao suposto: `[^\/\s]+` e `\/+` casam conjuntos disjuntos,
// entao a particao e unica e nao ha explosao - 4096 caracteres em 2,7 ms.
const INTRODUTOR = /^(?:-c(?:o(?:m(?:m(?:a(?:n(?:d)?)?)?)?)?)?|\/+(?:[^\/\s]+\/+)*[ckr])$/i;

// Teto de recursao da releitura de argumento entre aspas. 2 basta para
// `bash -c "pwsh -Command 'rd src -Recurse'"` e impede laco.
const FUNDO = 2;

// ===========================================================================
// D80/F1: WRAPPER DE PROCESSO - o nome que NAO e o comando, e sim quem EXECUTA
// o resto da linha.
//
// `posCmd` (montado em `montar`) so conhece DUAS coisas: o indice 0 e o token depois de um
// INTRODUTOR. Qualquer palavra antes do comando desligava as tres regras `fn:`
// (`apelidoPS`, `formaCmd`, `apagaRemoto`) de uma vez - e o portao passou a
// ENSINAR a burla: `ssh host "git push origin --delete main"` barrava e
// `ssh deploy@host git push origin --delete main` passava.
//
// POR QUE LISTA DE NOMES, e nao regra de estrutura: nao ha diferenca sintatica
// entre `env rd /s /q build` (o `rd` executa) e `Copy-Item rd dst -Recurse`
// (o `rd` e um caminho). Os dois sao <token> <token> <argumentos>. O que separa
// os dois e SO o nome do primeiro. E a lista NEGATIVA ("todo mundo abre menos
// X") e ilimitada: `echo rd -Recurse`, `grep rd .`, `which rd`, `man rd` sao
// inocentes comuns.
//
// POR QUE ABRE O RESTO DO SEGMENTO, e nao "o proximo token": saber QUANTOS
// argumentos o wrapper consome antes do comando e por-programa (`ssh` ~30
// flags, `docker run` >100, `timeout -k VALOR`, `env` com N atribuicoes).
// Modelo de aridade e caro, fragil, e quando erra ele erra para o lado do
// FALSO POSITIVO - poe o argumento errado em posicao de comando, que e o mesmo
// defeito do `-c` generico. Abrir o resto troca aridade por risco de falso
// positivo.
//
// ESSE RISCO SE MATERIALIZOU, e a correcao dele e o que as tres travas abaixo
// fazem. A primeira versao desta abertura passou nos tres controles que o
// projeto tinha (222 gemeos da varredura, 49 INOCENTES da bancada, 83 comandos
// cotidianos) e MESMO ASSIM criou 130 falsos positivos - inclusive
// `git ls-files | xargs -r grep -n rm`, uso diario deste repositorio. Os tres
// controles eram cegos pela mesma razao: este falso positivo precisa de TRES
// ingredientes no mesmo segmento (wrapper + nome de apelido em posicao de
// ARGUMENTO + flag parecida com `-Recurse`/`/s`), e nenhum corpus tinha os tres
// juntos. O controle que enxerga e `fix5-bancada/inocentes-wrapper.js`, que
// GERA o produto cartesiano em vez de listar casos de memoria.
//
// LICAO, e ela vale mais que o codigo: o caso adverso MUDA quando o conserto
// muda. Corpus montado para medir falso NEGATIVO por wrapper tem gemeos SEM
// wrapper - ele nao pode acusar falso POSITIVO por wrapper.
//
// As tres travas da regiao ampliada, cada uma com o seu marcador:
//   R1 (:montar)   token CITADO nao entra - `"erase"` e string, nao comando.
//   R2 (:corrobora) a flag tem de vir de OUTRO token e, na regiao ampliada,
//                   DEPOIS do nome.
//   R3 (:nomeCmd)  o descascamento de CAMINHO nao vale na regiao ampliada -
//                  `/opt/rm` em posicao de argumento e caminho, nao comando.
//
// A recursao vem DE GRACA, em dois lugares, e por isso nao ha recursao nova
// aqui: (1) a abertura encadeia sozinha no mesmo segmento
// (`env nohup timeout 5 rd /s /q build` abre no `env`); (2) a releitura do
// argumento citado (bloco FUNDO, no fim de `lerComando`) ja desce ate FUNDO=2 com a leitura
// PRIMARIA para todo argumento citado com espaco, entao
// `ssh host bash -lc "env rd /s /q build"` cai no mesmo caminho um nivel abaixo.
//
// A abertura alimenta SO `posAmpla` (:montar), nunca `posCmd`. E deliberado: o
// gate da D68 no FUNDO (o `seg.posCmd.has(k)` de `lerComando`) continua lendo `posCmd`, entao
// `sudo git commit -m "explica (rd /s /q build)"` NAO recebe a leitura de
// parentese dentro da prosa citada, e o falso positivo que a D68 fechou fica
// fechado.
// ===========================================================================
// Os grupos que o ABRE_RESTO e as listas do temApagar (NOME_DE_SHELL, NAO_PORTA_AQUI) usam: cada nome escrito uma vez.
const SHELLS = ['bash', 'sh', 'zsh', 'ksh', 'dash', 'fish', 'busybox', 'pwsh', 'powershell', 'cmd'];
const PACOTES = ['npm', 'pnpm', 'npx', 'yarn', 'bun', 'bunx', 'deno', 'pipx', 'poetry', 'uv', 'conda', 'cargo', 'bundle',
  'direnv', 'asdf', 'mise', 'rbenv', 'pyenv', 'nvm'];
const REMOTOS = ['ssh', 'docker', 'podman', 'kubectl', 'oc', 'lxc', 'incus', 'heroku', 'vagrant', 'ansible'];
const ABRE_RESTO = new Set([
  // shells e interpretadores
  ...SHELLS,
  // wrappers de processo do Unix
  'env', 'nohup', 'time', 'command', 'builtin', 'exec', 'eval', 'nice', 'ionice',
  'taskset', 'chrt', 'timeout', 'stdbuf', 'setsid', 'setarch', 'flock', 'unbuffer',
  'script', 'watch', 'strace', 'ltrace', 'valgrind', 'perf', 'gdb', 'chroot', 'proot',
  'nsenter', 'unshare', 'firejail', 'bwrap', 'tini', 'dumb-init', 'winpty', 'eatmydata',
  'envdir', 'xargs', 'find', 'parallel', 'entr',
  // D80/P1-3: 13 wrappers reais que o fix round 4 barrava e a primeira lista
  // deixou passar. Nenhum deles esta nos 222 casos da varredura, entao o
  // criterio `REGRESSAO <= 24` era cego para eles - achados por revisao de
  // membresia, conferidos um a um contra o fix4.
  'caffeinate', 'mpirun', 'srun', 'fakeroot', 'rlwrap', 'cpulimit', 'torsocks',
  'torify', 'catchsegv', 'ssh-agent', 'dbus-run-session', 'arch', 'retry',
  // elevacao de privilegio
  'sudo', 'doas', 'pkexec', 'su', 'gosu', 'runuser', 'setpriv', 'runas',
  // sessao, agendamento e servico
  'screen', 'tmux', 'systemd-run', 'systemd-cat', 'start', 'call', 'for', 'doskey',
  'rundll32', 'schtasks', 'psexec', 'wmic', 'spawn', 'at',
  // rede e container (os que rodam noutra maquina, em REMOTOS)
  ...REMOTOS, 'distrobox-enter', 'toolbox', 'wsl',
  // gerenciador de pacote e de ambiente
  ...PACOTES,
  // o git multiplexa subcomando que executa comando alheio:
  // `git submodule foreach X`, `git bisect run X`
  'git',
  // PowerShell
  'start-process', 'start-job', 'start-threadjob', 'invoke-command',
  'invoke-expression', 'iex', 'register-scheduledtask', 'new-scheduledtaskaction'
]);

// Um token que tem separador de caminho pode ser um pedaco de caminho NAO
// CITADO com espaco no meio (`C:/Program Files/Git/cmd/git.exe`): o nome real
// e o ULTIMO pedaco.
const CAMINHO = /[\\/]/;

// Os bytes que abrem alguma casca em `nomeCmd`. Serve so de atalho de custo.
const CASCA = /[%,=!\\/]/;

/**
 * Separa o comando em segmentos (um por comando) e em tokens (um por argumento).
 * Devolve [{ texto, semAspas, tokens: string[], citados: boolean[], posCmd: Set<number>, posAmpla: Set<number>,
 * posCam: Set<number>, nivel: number }] (o `nivel` > 0 e a string entre aspas relida como comando).
 *
 * - `texto`: texto cru do segmento, COM as aspas, sem comentario e com as
 *   continuacoes de linha ja juntadas. E sobre ele que as regras de texto rodam,
 *   e e por isso que a D48 continua valendo.
 * - `semAspas`: os tokens juntados por um espaco, sem as aspas de quem nao tem
 *   espaco dentro. Frase entre aspas continua entre aspas, senao
 *   `grep -rn "rm -rf" .` - que a D48 registra como comando que PASSA - viraria
 *   falso positivo.
 * - `tokens`: valor literal de cada argumento, ja sem aspas.
 * - `posCmd`: indices de token que estao em posicao de comando.
 */
function lerComando(cmd, fundo, opts) {
  const nivel = fundo || 0;
  const op = opts || {};
  // D987: aqui os shells discordam de onde a aspa abre ou fecha: a barra antes dela (`grep \" a; rm b` no bash, que
  // aqui abriria uma string), o comentario colado (`#don't`, que aqui abriria outra ate a linha seguinte) e o cmd.exe,
  // em que a simples nem e aspa. O argumento que parece so texto pode ser comando, e se rele.
  const relerTudo = !!op.relerTudo || /\\["'\u2018-\u201f]|(?:^|[\s;&|(){}`,])#(?!\s)[^\n"'\u2018-\u201f]*["'\u2018-\u201f]/.test(cmd);
  // Onde os shells discordam de onde a aspa abre, o texto citado pode ser comando (`soEscreve`, abaixo).
  let aspaIncerta = !!op.relerTudo || /[\\`]["']|[\u2018-\u201f]/.test(cmd);
  const segmentos = [];
  let texto = '';
  let tokens = [];
  let citados = [];
  let tokV = '';
  let tokCitado = false;
  let tokAberto = false;
  // D74/P0: marca o segmento da CAUDA - o que vem logo depois do `)` que fecha
  // um `$(...)` na leitura `dolarSepara`. A cauda e continuacao da mesma frase
  // (`echo "deploy $(date) git push --prune"`), nao um comando novo: ela NAO
  // recebe posicao de comando no token 0. Um separador de verdade (`;`, `|`,
  // `&`, quebra) ou um novo `$(` desliga a marca. So a leitura `dolarSepara`
  // liga a marca; nas demais leituras nada muda.
  let semCmd0 = false;
  // D871: marca o segmento que vem depois de um `|` simples (o `||` e "ou", nao cano): o comando dele recebe pela
  // entrada o que o anterior lista. Liga no `|` e desliga no separador seguinte. O ForEach-Object (`%`) do cano abre
  // blocos que rodam para cada item: TODO segmento dentro deles leva a marca (`gci | % { echo $_; rm $_ }`), e todo
  // bloco do mesmo `%` conta, ate o separador que o encerra (`% -Begin { } -Process { rm $_ }`, `% { } { rm $_ }`;
  // marcar o -Begin tambem e barrar a mais, nunca a menos). `noForEach`: o proximo `{` neste nivel e bloco desses.
  // `blocos` guarda, por chave aberta, se ela marca e o noForEach de fora, que volta no `}`.
  let doCano = false;
  let noForEach = false;
  const blocos = [];
  // Para `canalDoTexto`: os trechos que nao separam nada ([inicio, fim, letra que fica no lugar]) e onde o segmento comeca.
  const mudos = [];
  let inicio = 0;
  let i = 0;
  const n = cmd.length;

  function fecharToken() {
    if (!tokAberto) return;
    tokens.push(tokV);
    citados.push(tokCitado);
    tokV = '';
    tokCitado = false;
    tokAberto = false;
  }

  function fecharSegmento() {
    fecharToken();
    if (texto.trim() !== '' || tokens.length) {
      segmentos.push(montar(texto, tokens, citados, nivel, semCmd0,
        doCano || blocos.some(function (b) { return b.marca; })));
      segmentos[segmentos.length - 1].relerTudo = relerTudo;
      segmentos[segmentos.length - 1].inicio = inicio;
      segmentos[segmentos.length - 1].fim = i;
      if (doCano && tokens.length > 0 && /^(?:%|foreach(?:-object)?)$/i.test(tokens[0])) noForEach = true;
    }
    texto = '';
    tokens = [];
    citados = [];
    inicio = i;
  }

  while (i < n) {
    const c = cmd[i];

    // Comentario de bloco do PowerShell: `<# ... #>` vira um espaco. Era a burla
    // de 9 caracteres: `Remove-Item <# & #> src -Recurse -Force`.
    if (c === '<' && cmd[i + 1] === '#') {
      const fim = cmd.indexOf('#>', i + 2);
      mudos.push([i, (fim === -1) ? n : fim + 2, ' ']);
      i = (fim === -1) ? n : fim + 2;
      fecharToken();
      texto += ' ';
      continue;
    }

    // Continuacao de linha: crase (PowerShell) ou barra invertida (bash) coladas
    // na quebra. Viram um espaco - o comando e UM so.
    // D67/P0-2: `op.semContinuacao` DESLIGA a juncao. No PowerShell a barra
    // invertida e literal e a quebra ENCERRA a instrucao - `lerTudo` le das duas
    // formas e barra se qualquer uma barrar (mesmo molde do `nu()`).
    if (!op.semContinuacao && (c === '`' || c === '\\') && (cmd[i + 1] === '\n' || (cmd[i + 1] === '\r' && cmd[i + 2] === '\n'))) {
      mudos.push([i, i + ((cmd[i + 1] === '\r') ? 3 : 2), ' ']);
      i += (cmd[i + 1] === '\r') ? 3 : 2;
      fecharToken();
      texto += ' ';
      continue;
    }

    // Comentario de linha: so quando o `#` ABRE um token E vem seguido de branco
    // ou de fim. `# +1` e comentario; `#dir` e nome de pasta, e `rm -rf #dir` tem
    // de continuar barrando.
    // D67/P0-3: `op.semComentario` DESLIGA o comentario. No cmd.exe o `#` e
    // literal - o FUNDO relere o argumento citado de `cmd /c` com o `#` literal.
    if (!op.semComentario && c === '#' && !tokAberto && (i + 1 >= n || /\s/.test(cmd[i + 1]))) {
      const cerquilha = i;
      while (i < n && cmd[i] !== '\n') i++;
      mudos.push([cerquilha, i, ' ']);
      continue;
    }
    // o `#dica` colado e comentario no bash e no PowerShell: a aspa dentro dele nao abre nada la
    if (c === '#' && !tokAberto) aspaIncerta = true;

    // D69/crase: substituicao de comando por CRASE do bash - `echo `rd -Recurse``
    // executa `rd`. Fora de aspas a crase abre/fecha comando. `op.craseSepara`
    // corta SEGMENTO nesta leitura ALTERNATIVA (nunca na primaria). A crase COLADA
    // na quebra ja virou continuacao acima; a crase DENTRO de aspas duplas e o
    // escape do PowerShell, tratado no ramo das aspas. So a crase solta chega aqui.
    if (op.craseSepara && c === '`') {
      fecharSegmento();
      i++;
      continue;
    }

    // D70/achado 3: `$(` corta SEGMENTO nesta leitura ALTERNATIVA (nunca na
    // primaria), pondo o comando dentro de `$(...)` em posicao de comando. So o
    // `$(` - o `(` sozinho NAO, para nao reabrir o FP de prosa que a D68 fechou.
    if (op.dolarSepara && c === '$' && cmd[i + 1] === '(') {
      fecharSegmento();
      semCmd0 = false; // o MIOLO do $(...) executa: posicao de comando normal
      i += 2;
      continue;
    }

    // `${...}` e UM token. Sem isto o `{` cortaria o segmento e
    // `Remove-Item ${alvo} -Recurse -Force` escaparia.
    if (c === '$' && cmd[i + 1] === '{') {
      const fim = cmd.indexOf('}', i + 2);
      const ate = (fim === -1) ? n : fim + 1;
      const pedaco = cmd.slice(i, ate);
      mudos.push([i, ate, SUBSTITUI.test(pedaco) ? '`' : '$']); // o `$` diz ao canalDoTexto que e variavel
      texto += pedaco;
      tokV += pedaco;
      tokAberto = true;
      i = ate;
      continue;
    }

    // Aspas: o conteudo entra no token E no texto. A aspa marca so onde o
    // argumento termina - nunca esconde o que esta dentro (D48).
    // So a crase escapa dentro de aspas duplas: a barra invertida NAO escapa,
    // senao `rd "C:\Dados\" -Recurse -Force` deixaria a aspa aberta e o
    // `-Recurse` nunca viraria token.
    if (c === '"' || c === "'") {
      const fecha = c;
      const aspa = i;
      texto += c;
      tokAberto = true;
      tokCitado = true;
      i++;
      while (i < n && cmd[i] !== fecha) {
        // No PowerShell a crase dentro de aspas duplas ESCAPA o proximo caractere;
        // no bash ela e SUBSTITUICAO DE COMANDO (`bash -c "echo `rd -Recurse`"`
        // executa `rd`). Na leitura primaria vale a leitura PowerShell (escape);
        // na leitura alternativa `craseSepara` a crase e mantida no token para a
        // releitura corta-la em segmento - a mesma crase, os dois significados,
        // barra se qualquer um barrar (D69).
        if (!op.craseSepara && fecha === '"' && cmd[i] === '`' && i + 1 < n) {
          texto += cmd[i] + cmd[i + 1];
          tokV += cmd[i + 1];
          i += 2;
          continue;
        }
        texto += cmd[i];
        tokV += cmd[i];
        i++;
      }
      if (i < n) { texto += cmd[i]; i++; }
      mudos.push([aspa, i, SUBSTITUI.test(cmd.slice(aspa, i)) ? '`' : '_']);
      continue;
    }

    // FIX22/F3: `{}` COLADO e o ALVO do comando, nao um bloco de script.
    // `rm -rf {}` e o idioma de delecao mais comum do shell (`find -exec`,
    // `xargs -I{}`), e ele passava: `{` e `}` estao em SEPARA_SEGMENTO (no topo do arquivo)
    // e cortavam o segmento em `rm -rf ` sem nada depois, entao o `\s+\S` da
    // regra 1 do `rm` (ver REGRAS) nao tinha `\S` para casar. `op.chaveVazia`
    // faz o par COLADO virar UM token nesta leitura ALTERNATIVA (nunca na
    // primaria) - o alvo passa a existir e a regra 1 volta a casar.
    //
    // POR QUE LEITURA ALTERNATIVA, e nao tirar `{}` de SEPARA_SEGMENTO nem
    // ler `{}` como token na leitura primaria: MEDIDO em
    // `fix5-bancada/difere-chave-v3-v4.js`, ler `{}` como token na primaria
    // PERDE 105 bloqueios que este portao ja tem, porque com `{}` antes do
    // comando (`{} rd /s /q build`, `; {}ri -Recurse -Force dist`) o token
    // `{}` ocupa o indice 0 e EMPURRA o comando de verdade para fora de
    // `posCmd` - as quatro regras de token ficam cegas. Tirar `{}` de
    // SEPARA_SEGMENTO desliga 4 dos 7 blocos de script do PowerShell
    // (`ForEach-Object { rd $_ -Recurse -Force }`), que e a razao de `{` e `}`
    // cortarem. Como leitura alternativa os segmentos apenas SE SOMAM a
    // primaria, entao nada que ja barra pode deixar de barrar - o mesmo molde
    // da D67/D69/D70/D74, e medido: PERDA 0.
    //
    // SO O PAR COLADO. Bloco de verdade tem conteudo (`{ rd $_ -Recurse }`,
    // `{rd $_ -Recurse}`), o `{` nao e seguido de `}`, e ele continua cortando
    // segmento nas DUAS leituras.
    //
    // POR QUE NAO A SAIDA FACIL (tirar o `\s+\S` da regra 1, ou aceitar o fim
    // do segmento como alvo): as duas barram `grep -rn "rm -rf" .`, que e
    // controle do portao. A causa e mais funda que "prosa": o argumento citado
    // `"rm -rf"` tem espaco dentro e por isso e RELIDO como comando aninhado
    // (D48, bloco FUNDO), virando um segmento com `rm` em posCmd e `-rf` como
    // token irmao - indistinguivel de um `rm -rf` de verdade. So a AUSENCIA DE
    // ALVO separa os dois. Logo o conserto tem de olhar o ALVO, e nao o par
    // `rm` + flag: uma regra de token para `rm` com flag `-r`/`-f` barra o
    // controle pela mesma porta (medido).
    if (op.chaveVazia && c === '{' && cmd[i + 1] === '}') {
      texto += '{}';
      tokV += '{}';
      tokAberto = true;
      i += 2;
      continue;
    }

    if (SEPARA_SEGMENTO.indexOf(c) !== -1) {
      const cano = c === '|' && cmd[i + 1] !== '|' && cmd[i - 1] !== '|';
      fecharSegmento();
      semCmd0 = false; // separador de verdade: o que segue volta a ser comando
      // o `% Name; rm a.txt` sem bloco nao leva a marca ao `rm`; o `&` do `|&` (saida e erro no cano) e do mesmo cano
      const dePipe = c === '&' && cmd[i - 1] === '|';
      if (c === '{') { blocos.push({ marca: noForEach, fora: noForEach }); noForEach = false; }
      else if (c === '}') { const b = blocos.pop(); noForEach = b ? b.fora : false; }
      else if (!dePipe) noForEach = false;
      if (!dePipe) doCano = cano && !op.semCano;
      i++;
      continue;
    }

    // Parentese separa TOKEN e fica no texto: `& (rd) src -Recurse` tem o `rd`
    // em posicao de comando, e `-Pattern (del) -Recurse` nao tem.
    // D67/P0-1: `op.parenSepara` faz `(` e `)` cortarem SEGMENTO nesta leitura
    // alternativa (nunca na primaria), pondo o comando DENTRO de `(...)`/`$(...)`
    // em posicao de comando. Parentese dentro de aspas NAO chega aqui: a leitura
    // das aspas (mais abaixo) consome o conteudo citado antes. O que PODE disparar
    // parentese dentro de argumento citado e a RELEITURA do argumento (FUNDO) -
    // e por isso ela so propaga esta leitura quando o argumento esta em posicao de
    // comando (ver o gate `seg.posCmd.has(k)` no FUNDO). Sem esse gate,
    // `git commit -m "...(rd /s /q build)..."` virava falso positivo (D68).
    if (SEPARA_TOKEN.indexOf(c) !== -1) {
      if (op.parenSepara) { fecharSegmento(); i++; continue; }
      // D74/P0: sob `dolarSepara` o `)` FECHA o segmento que o `$(` abriu -
      // sem isto o segmento do comando substituido engolia a cauda depois do
      // `)` e as tres regras de token liam argumento alheio (`echo "a $(git
      // rev-parse HEAD) b push --prune c"` barrava; fix4=passa). A cauda vira
      // segmento SEM posicao de comando no token 0 (`semCmd0`): dentro de aspas
      // ela e pedaco de string e nunca executa, e fora de aspas o canal real
      // (`$(x) git push --delete main`, que executa quando a substituicao
      // expande vazio) ja e coberto pela leitura `parenSepara`, onde `(` e `)`
      // cortam e o comando da cauda cai em posicao de comando - medido na
      // sonda do fix19. So o `)`: o `(` sozinho segue separando TOKEN.
      if (op.dolarSepara && c === ')') { fecharSegmento(); semCmd0 = true; i++; continue; }
      fecharToken();
      texto += c;
      i++;
      continue;
    }

    if (/\s/.test(c)) {
      fecharToken();
      texto += ' ';
      i++;
      continue;
    }

    texto += c;
    tokV += c;
    tokAberto = true;
    i++;
  }
  fecharSegmento();

  // D48 levada a serio: um argumento CITADO com espaco dentro e um comando de
  // outro shell (`powershell -Command "rd src -Recurse -Force"`). Ele e relido,
  // e os segmentos dele entram na analise. Argumento de uma palavra nao precisa:
  // o valor literal ja esta em `tokens`.
  if (nivel < FUNDO) {
    const aninhados = [];
    const { canal, roda } = canalDoTexto(cmd, mudos, op.rodaDepois);
    for (const seg of segmentos) {
      const sai = !!op.sai || canal > seg.inicio;
      const inerte = aspaIncerta || sai ? Infinity : soEscreve(seg);
      for (let k = 0; k < seg.tokens.length; k++) {
        if (seg.citados[k] && /\s/.test(seg.tokens[k]) && !soTexto(seg, k)) {
          // D68/FP: a leitura ALTERNATIVA (parenteses, crase, continuacao) so e
          // propagada para dentro do argumento citado quando ELE esta em posicao de
          // comando - isto e, depois de um introdutor (`-c`, `-Command`, `/c`, e as
          // formas da classe do cmd) ja enumerado em D57/D58/D61. So ai o argumento
          // e um COMANDO de outro shell (`powershell -Command "echo (rd ...)"`,
          // `bash -c "echo `rd`"`). Em `git commit -m "... (rd /s /q build) ..."` o
          // `-m` NAO e introdutor, entao a prosa citada nao recebe a leitura de
          // parentese e nao vira falso positivo (o defeito que o D67 abriu). A
          // releitura PRIMARIA (texto, D48) continua rodando para TODO argumento
          // citado; o que o gate corta e so a leitura alternativa.
          // D70/achado 3 + D74/P1: FORA de posicao de comando propagam-se as
          // leituras de quem executa NO SHELL DE FORA - `$(...)` E a CRASE
          // substituem comando ate em argumento de prosa (`echo "$(git push ...)"`;
          // e a crase dentro de aspas duplas e expandida pelo parent bash ANTES
          // de qualquer wrapper rodar, invariante provada em shell real na D73
          // com `uname -s`). O fix18 tinha deixado a crase cair junto com o
          // parentese nesta linha - regressao fechada aqui. So `parenSepara`
          // fica de fora: o `(` sozinho NAO executa em prosa, e propaga-lo
          // reabria o falso positivo que a D68 fechou.
          const opFilho = Object.assign({}, seg.posCmd.has(k) ? op
            : { dolarSepara: !!op.dolarSepara, craseSepara: !!op.craseSepara, semCano: !!op.semCano || padraoDeBusca(seg) },
            { relerTudo: relerTudo || comandoE(seg, CMD_EXE), sai: sai, rodaDepois: roda >= seg.fim });
          for (const s of lerComando(seg.tokens[k], nivel + 1, opFilho)) {
            if (k > inerte) s.soProsa = true;
            aninhados.push(s);
          }
          // D67/P0-3: se ESTE segmento e um `cmd`/`cmd.exe`, o argumento citado
          // pode ser lido pelo cmd.exe, onde o `#` NAO e comentario. Releia com o
          // `#` literal e UNA - so acrescenta leitura. Escopado a `cmd` de
          // proposito: em `bash -c "... # ..."` o `#` E comentario, e reler ali
          // criaria falso positivo. Medido antes de escrever.
          if (seg.tokens[k].indexOf('#') !== -1 && comandoE(seg, CMD_EXE)) {
            // D70/achado 1: `opFilho` (nao `op`) - senao o ramo do `#` contorna o
            // gate da D68 e `cmd /c echo "# doc (rd /s /q build)"`, com o argumento
            // FORA de posicao de comando, recebia a leitura de parentese e virava FP.
            const semCom = Object.assign({}, opFilho, { semComentario: true });
            for (const s of lerComando(seg.tokens[k], nivel + 1, semCom)) aninhados.push(s);
          }
        }
      }
    }
    for (const s of aninhados) segmentos.push(s);
  }
  return segmentos;
}

// O padrao de uma busca (grep, rg, findstr, Select-String) e texto que nenhum shell roda: relido como comando, o `|`
// dele nao abre cano (`grep -n "rm -f\|rm -rf" a.js` barrava como apagar no fim do cano). Fica de fora quem roda algo:
// a substituicao de comando no segmento (`$(...)`, crase, `${ ...; }`), que o shell de fora expande, e o `--pre` do rg, que roda o
// seu valor. O padrao que ainda se rele (soTexto, abaixo) perde so o cano: as outras regras leem o que ele traz.
// atalho: so o token 0 diz se o segmento e busca. limite: com prefixo (`LC_ALL=C grep`, `sudo grep`, `env grep`) o padrao segue relido e o `|` dele barra, para o lado seguro.
// trocar quando: uma busca com prefixo barrar uso real.
const BUSCA =/^(?:grep|egrep|fgrep|zgrep|rg|findstr|select-string|sls)$/;
const SUBSTITUI = /\$\(|`|\$\{[\s|]/;
function padraoDeBusca(seg) {
  return BUSCA.test(nomeBase(seg.tokens[0])) && !SUBSTITUI.test(seg.texto) &&
    !seg.tokens.some(function (t) { return /^--(?:pre|hostname-bin)(?:=|$)/.test(t); });
}
// D987: o argumento citado que e so texto nao se rele: o padrao da busca acima e o do filtro de testes do node
// (`--test-name-pattern="del /f do cmd"`). Com uma aspa DENTRO dele os shells discordam de onde a string acaba
// (`grep "a\" ; rm -rf x #"` e uma string no bash e um apagar no PowerShell): ai se rele, como sempre.
const FILTRO_DE_TESTE = /^--test-(?:name|skip)-pattern=/;
function soTexto(seg, k) {
  if (seg.relerTudo || /["'\u2018-\u201f]/.test(seg.tokens[k])) return false;
  if (padraoDeBusca(seg)) return true;
  return nomeBase(seg.tokens[0]) === 'node' && FILTRO_DE_TESTE.test(seg.tokens[k]) && !SUBSTITUI.test(seg.texto);
}

// O comando que escreve o argumento e nao o roda (echo, git commit -m): devolve o indice depois do qual o texto
// citado e so prosa, ou Infinity. As regras que barram so pelo NOME (cmdletPS) nao leem essa prosa; as outras leem,
// como antes. Lista fechada: programa desconhecido segue relido, porque pode rodar o texto. A substituicao de comando,
// o shell no mesmo segmento (echo "..." > >(pwsh -)) e a opcao que guarda o texto numa variavel (`printf -v X`,
// `-OutVariable x`: toda opcao com `v`) tambem. Se o texto SAI dali para quem o roda, quem diz e `canalDoTexto`.
const SO_ESCREVE = /^(?:echo|printf|write-(?:output|host|warning|error|verbose|debug|information))$/;
const GIT_COM_TEXTO = /^(?:commit|tag|notes|merge|stash|log)$/;
// o ssh roda la o que chega pelo cano; o $shell so conta como programa ("echo $x" nao roda nada)
function rodaTexto(t, k) {
  return (k === 0 && /^\$[A-Za-z{]/.test(t)) || nomeBase(t) === 'ssh' || portaAqui(t) || NOME_DE_SHELL.has(nomeBase(t));
}
function soEscreve(seg) {
  const T = seg.tokens;
  if (!T.length || SUBSTITUI.test(seg.texto) || T.some(rodaTexto)) return Infinity;
  const i = depoisDaFila(T);
  if (i < T.length && SO_ESCREVE.test(nomeBase(T[i]))) {
    return T.some(function (t, k) { return k > i && (seg.citados[k] ? /^-[a-z]*v\w*$/i : /^-[a-z]*v/i).test(t); }) ? Infinity : i;
  }
  const g = gitDoSegmento(seg);
  return g !== null && g.k < T.length && GIT_COM_TEXTO.test(T[g.k]) ? g.k : Infinity;
}

// Por onde o texto escrito chega a quem o roda NA MESMA chamada. O texto so e prosa quando, do segmento que o escreve
// ate o fim da linha, nenhum destes canais existe:
//  - o cano para um programa fora de NAO_RODA (`| iex`, `| ./x.sh`, `} | sh`; para um bloco ou um grupo, tambem);
//  - com um programa fora de NAO_RODA depois: o arquivo (`>`, `tee`, `Out-File`, `git log --output`; `2>&1`, `/dev/null` e `$null`
//    nao gravam texto) e a variavel que recebe a saida de um comando (`$x = f; iex $x`, `$h.a = f`, `| Select-Object -OutVariable x`);
//  - a captura (`iex (f)`, `$(...)`, crase, `<(...)`), aberta antes ou depois do texto, com um programa fora de
//    NAO_RODA a volta ou depois dela.
// Le a linha e nao so o segmento porque o texto sai tambem de grupo, funcao e laco (`{ echo "..."; } | iex`), e a
// mensagem do commit volta por outro git (`git log -1 --format=%B | iex`). Sem canal, quem vem depois nao importa
// (`git commit -m "..." && npm start`). Devolve `canal`, onde acaba o ultimo deles (-1: nenhum), e `roda`, onde comeca o
// ultimo programa fora de NAO_RODA; `rodaDepois` diz que ele existe na linha de fora do argumento relido.
// Falso positivo aceito: o canal nao prova que leva ESTE texto (`echo "clc novo"; npm test > a.log; npm start` barra).
// Limite: o texto gravado pode ser rodado por OUTRA chamada depois; isso ja nao e esta. Tampouco se le o canal escrito
// dentro de outras aspas (`git commit -m "..."; bash -c "git log --format=%B | sh"`), nem o texto que chega sem aspas
// (`echo Clear-Content a.txt > x.ps1; ./x.ps1`): o nome fora de posicao de comando nunca conta.
const NAO_RODA = /^(?:tail|head|e?grep|fgrep|wc|cat|uniq|cut|tr|ls|tee|tee-object|out-file|(?:set|add)-content|out-null|out-host|select-(?:string|object)|echo|printf|write-(?:output|host|warning|error|verbose|debug|information)|exit|\$\?)$/;
const GRAVA_DO_CANO = /^(?:uniq|tee|tee-object|out-file|(?:set|add)-content)$/;
const SEM_GRAVAR = /(?:\d|\*|&)?>>?\s*(?:&\s*(?:\d+|-)|\/dev\/null|\$null)(?=[\s;&|)}]|$)/gi;
// o nome so vale sem caminho: o `./tail` pode ser o arquivo que o texto virou
function programaDe(pedaco) {
  const p = pedaco.trim().replace(/^if(?:\s+|$)/i, '').split(/\s+/);
  return (p[depoisDaFila(p)] || '').toLowerCase();
}
function canalDoTexto(cmd, mudos, rodaDepois) {
  let nua = '';
  let de = 0;
  for (const m of mudos) { nua += cmd.slice(de, m[0]) + m[2].repeat(m[1] - m[0]); de = m[1]; }
  nua = (nua + cmd.slice(de)).replace(SEM_GRAVAR, function (m) { return ' '.repeat(m.length); }).replace(/>[|&]/g, '>>');
  let roda = rodaDepois ? Infinity : -1;
  let rodaArquivo = roda; // conta tambem a substituicao citada num programa de NAO_RODA: echo "$(./x.ps1)" roda o x.ps1
  let canal = -1;
  let desvia = false; // o `exec > arquivo` grava o que se escreve depois dele, ate o ultimo programa que roda
  for (const m of nua.matchAll(/[^;|&\n\r{}()]+/g)) {
    const programa = programaDe(m[0]);
    if (programa !== '' && !NAO_RODA.test(programa)) roda = Math.max(roda, m.index);
    if (m[0].indexOf('`') !== -1) rodaArquivo = Math.max(rodaArquivo, m.index);
    if (programa === 'exec' && m[0].indexOf('>') !== -1) desvia = true;
  }
  rodaArquivo = Math.max(rodaArquivo, roda);
  if (desvia) canal = rodaArquivo - 1; // o separador antes dele: quem escreve o texto nao conta a si mesmo
  const doCano = /&?\s*([^;|&\n\r{}()]*)/y;
  const abertos = [];
  let inicio = 0; // do pedaco corrente
  let crase = -1;
  for (const m of nua.matchAll(/\|\|?|>|--output\b|(?<=\s)-(?:ov|pv|outv|pi[a-z]*v)[a-z]*|`|\$[\w:$]+(?:\.\$?\w+|\[[^\]\n]*\])*\s*\+?=\s*(?=[A-Za-z&(@.])|[();&\n\r{}]/gi)) {
    const p = m.index;
    if (m[0] === '|') {
      doCano.lastIndex = p + 1;
      const programa = programaDe(doCano.exec(nua)[1]);
      if (!NAO_RODA.test(programa) || (GRAVA_DO_CANO.test(programa) && rodaArquivo > p)) canal = Math.max(canal, p);
    } else if (m[0] === '`') {
      if (crase === -1) crase = inicio;
      if (roda >= crase) canal = Math.max(canal, p);
    } else if (m[0] === '(') {
      // no comeco do comando e subshell, no if e condicao, e o `f()` e o nome da funcao: nenhum captura a saida
      const antes = nua.slice(inicio, p).trim();
      abertos.push({ inicio: inicio, captura: !/^(?:(?:if|elseif|while|then|do|else|!)\s*)*$/i.test(antes) && nua[p + 1] !== ')' });
    } else if (m[0] === ')') {
      const a = abertos.pop();
      if (a && a.captura && roda >= a.inicio) canal = Math.max(canal, p);
      if (a) { inicio = a.inicio; continue; }
    } else if (m[0] === '>' || m[0][0] === '-' || m[0][0] === '$') {
      if ((m[0][0] === '$' ? roda : rodaArquivo) > p) canal = Math.max(canal, p);
    }
    if (/^[|();&\n\r{}]/.test(m[0])) inicio = p + m[0].length;
  }
  if (abertos.some(function (a) { return a.captura && roda >= a.inicio; })) canal = nua.length;
  return { canal: canal, roda: rodaArquivo };
}

// O segmento sem os argumentos que sao so texto, para as regras que leem a frase inteira; null quando nao ha nenhum.
function semOTexto(seg) {
  if (seg.semTexto === undefined) {
    const fica = seg.tokens.filter(function (t, k) { return !(seg.citados[k] && /\s/.test(t) && soTexto(seg, k)); });
    seg.semTexto = fica.length === seg.tokens.length ? null : fica.join(' ');
  }
  return seg.semTexto;
}

// D244/defeito 5: o corpo de um heredoc so e TEXTO quando quem o recebe e um escritor de
// texto (`cat`, `tee`) e nada o encaminha a outro programa. Para `bash`, `sh`, `ssh`,
// `python` ou por um cano, o corpo e executado e continua lido.
// D246 sec. 5 (T14 no teto): cada ronda achou um furo novo no filtro que lia comando de varias
// linhas (aspa aberta antes, `<<<`, `cat <<EOF > x.sh` e `bash x.sh` depois). Decisao do dono: o
// corpo so sai quando o comando INTEIRO e um unico `cat`/`tee` com heredoc e nada mais. Qualquer
// outra coisa no comando: le tudo, como o resto deste leitor (D67).
const ESCRITOR = /^(?:cat|tee)$/;
// O leitor de aspas da linha de abertura. O `<<` so abre heredoc FORA de aspa (T14 ronda 2). Leitor
// simples de proposito: o que ele nao entende (`$'...'`, crase, `$(`, `<(`, `>(`) vira duvida, e a
// duvida le tudo. Barra no fim da linha e continuacao: tambem le tudo.
function lerAspas(texto, est) {
  const t = texto.replace(/\r$/, '');
  est.continua = false;
  for (let k = 0; k < t.length; k++) {
    const c = t[k];
    if (est.q === "'") { if (c === "'") est.q = ''; continue; }
    if (c === '\\') { if (k === t.length - 1) est.continua = true; k++; continue; }
    if (c === '`' || (t[k + 1] === '(' && (c === '$' || c === '<' || c === '>'))) { est.duvida = true; continue; }
    if (est.q === '"') { if (c === '"') est.q = ''; continue; }
    if (c === '"') { est.q = '"'; continue; }
    if (c === "'") { if (t[k - 1] === '$') est.duvida = true; est.q = "'"; }
  }
  return est;
}
// As condicoes, todas obrigatorias - cada uma fecha uma forma que o bash executa (medido com `echo`):
//  1. a primeira linha nao vazia abre o heredoc: sem `<<<` (here-string), nenhum `;`, `&` ou `|`, o
//     primeiro token e `cat`/`tee`, e o leitor de aspas acha o `<<` fora de aspa e termina a linha
//     limpo;
//  2. o delimitador acaba em espaco, tab, `<`, `>` ou no fim da linha: o de `<<EOF"x"` e `EOFx`, nao
//     `EOF`. So espaco e tab: para o bash, espaco unicode e `\r` sao letra do delimitador;
//  3. delimitador sem aspas: o bash expande o corpo, entao `$(` e crase leem tudo (o `$((` e o `$[`
//     so executam com um dos dois dentro); e a barra invertida tambem, porque ela junta a linha
//     seguinte (`E\` + `OF` e o fechamento);
//  4. depois do PRIMEIRO fechamento, so linha em branco.
// Limite declarado: o arquivo escrito pode ser executado por OUTRO comando depois; isso ja nao e este.
function semCorpoDeHeredocInerte(cmd) {
  if (cmd.indexOf('<<') === -1) return cmd;
  const linhas = cmd.split('\n');
  const vazia = (l) => /^\s*$/.test(l);
  let a = 0;
  while (a < linhas.length && vazia(linhas[a])) a++;
  if (a === linhas.length) return cmd;
  const abertura = linhas[a].replace(/\r$/, '');
  if (/[;&|]|<<</.test(abertura)) return cmd;
  const m = /<<(-?)[ \t]*(['"]?)([A-Za-z_][\w.-]*)\2(?=[ \t<>]|$)/.exec(abertura);
  if (!m) return cmd;
  const antes = abertura.slice(0, m.index);
  if (!ESCRITOR.test(antes.trim().split(/\s+/)[0])) return cmd;
  // a linha inteira passa pelo leitor, entao a duvida de antes do `<<` ja aparece em `naLinha`
  const noOp = lerAspas(antes, { q: '', duvida: false });
  const naLinha = lerAspas(abertura, { q: '', duvida: false });
  if (noOp.q !== '' || naLinha.q !== '' || naLinha.duvida || naLinha.continua) return cmd;
  const fecha = (l) => { const s = l.replace(/\r$/, ''); return (m[1] ? s.replace(/^\t+/, '') : s) === m[3]; };
  let fim = a + 1;
  while (fim < linhas.length && !fecha(linhas[fim])) fim++;
  if (fim === linhas.length) return cmd;
  if (m[2] === '' && /[`\\]|\$\(/.test(linhas.slice(a + 1, fim).join('\n'))) return cmd;
  for (let j = fim + 1; j < linhas.length; j++) if (!vazia(linhas[j])) return cmd;
  return linhas.slice(0, a + 1).concat(linhas.slice(fim)).join('\n');
}

// D67: o portao le o comando sob as interpretacoes AMBIGUAS de shell e UNE os
// segmentos - barra se QUALQUER leitura barrar. E o molde ja usado em `nu()` (o
// `^`) e em `semAspas` (as aspas): onde o portao nao sabe qual shell vai executar,
// erra para o lado do sobre-bloqueio (D45/D49/D57/D58). PROPRIEDADE que isto
// garante, e que separa este desenho da tentativa da D53: as leituras alternativas
// SO SE SOMAM a primaria, que fica intacta - nenhum caso que ja barra pode deixar
// de barrar; o unico risco e falso positivo, e ele foi medido em fix5-bancada.
// As alternativas so sao montadas quando o gatilho esta presente, entao o custo de
// um comando sem `(`, sem continuacao e sem `#` e IDENTICO ao da leitura de antes.
function lerTudo(cmd) {
  cmd = semCorpoDeHeredocInerte(cmd);
  const segmentos = lerComando(cmd, 0);
  // P0-1: comando dentro de `(...)`/`$(...)` em posicao de argumento.
  if (cmd.indexOf('(') !== -1 || cmd.indexOf(')') !== -1) {
    for (const s of lerComando(cmd, 0, { parenSepara: true })) segmentos.push(s);
  }
  // P0-2: `\`/crase + quebra lida como continuacao (bash) OU como fim de instrucao
  // (PowerShell). A leitura primaria junta; esta separa.
  if (/[`\\]\r?\n/.test(cmd)) {
    for (const s of lerComando(cmd, 0, { semContinuacao: true })) segmentos.push(s);
  }
  // D69/crase: substituicao de comando por crase do bash (`echo `rd -Recurse``).
  if (cmd.indexOf('`') !== -1) {
    for (const s of lerComando(cmd, 0, { craseSepara: true })) segmentos.push(s);
  }
  // D70/achado 3: `$(...)` - substituicao de comando do bash E subexpressao do
  // PowerShell. Dentro de aspas duplas de argumento de nao-introdutor as tres
  // regras de TOKEN vazavam porque o `$` fica sozinho no token 0. So o `$(` corta.
  if (cmd.indexOf('$(') !== -1) {
    for (const s of lerComando(cmd, 0, { dolarSepara: true })) segmentos.push(s);
  }
  // FIX22/F3: `{}` como ALVO - `find . -exec rm -rf {} \;`, `xargs -I{} rm -rf
  // {}`, e o `rm -rf {}` sozinho. Gatilho e o par COLADO no texto, entao o
  // custo de um comando sem `{}` e identico ao de antes.
  if (cmd.indexOf('{}') !== -1) {
    for (const s of lerComando(cmd, 0, { chaveVazia: true })) segmentos.push(s);
  }
  return segmentos;
}

function montar(texto, tokens, citados, nivel, semCmd0, doCano) {
  const posCmd = new Set();
  const lista = [];
  const cit = [];
  for (let k = 0; k < tokens.length; k++) {
    // `$null = rd src -Recurse` e `$null=rd src -Recurse`: depois da atribuicao
    // comeca comando novo.
    const m = /^\$[^={]*=(.*)$/.exec(tokens[k]);
    lista.push(tokens[k]);
    cit.push(citados[k]);
    if (m && m[1]) { posCmd.add(lista.length); lista.push(m[1]); cit.push(false); }
  }
  for (let k = 0; k < lista.length; k++) {
    // D74/P0: a CAUDA depois do `)` do `$(...)` (leitura dolarSepara) nao poe o
    // token 0 em posicao de comando - ela e resto da frase, nao comando novo.
    if (k === 0) { if (!semCmd0) posCmd.add(0); continue; }
    // D55: o `^` tambem e descascado AQUI, que e a comparacao que decide se o
    // token seguinte esta em posicao de comando. Sem isto `cmd /^c del /s /q
    // build` escapa a regra que `cmd /c del ^/s ^/q build` recebe.
    const ant = lista[k - 1];
    if (ant === '=' || INTRODUTOR.test(ant) || INTRODUTOR.test(nu(ant))) posCmd.add(k);
  }
  // D80/F1: `posAmpla` = `posCmd` MAIS o que um wrapper de processo abriu. Fica
  // num conjunto SEPARADO de proposito: so `achaCmd` (:achaCmd) le a versao
  // ampla; o gate da D68 no FUNDO continua lendo `posCmd`, que nao mudou.
  //
  // `posCam` e a fatia da regiao ampliada que veio da CONTINUACAO DE CAMINHO, e
  // nao de wrapper. Ela precisa existir separada porque so nela o descascamento
  // de caminho continua valendo (ver `achaCmd`): `Files/Git/cmd/git.exe` E o
  // nome do programa; `/opt/rm` em posicao de argumento e um caminho qualquer.
  const posAmpla = new Set(posCmd);
  const posCam = new Set();
  for (let k = 0; k < lista.length; k++) {
    if (!posAmpla.has(k)) continue;
    if (abreResto(lista[k])) {
      // D80/R1: token CITADO nao entra na regiao ampliada. `"erase"` em
      // `-Pattern "erase"` e string, nao comando. Nao se perde comando
      // aninhado de verdade: `bash -c "rd src -Recurse"` e RELIDO no bloco
      // FUNDO (em `lerComando`), e la os tokens de dentro sao NAO citados.
      for (let j = k + 1; j < lista.length; j++) if (!cit[j]) posAmpla.add(j);
      // O `break` E CARGA ESTRUTURAL, nao economia de laco - documentado aqui
      // porque nada dizia, e a proxima passada de limpeza tenderia a remove-lo.
      // Ele impede que `posCam` seja calculado DENTRO da regiao aberta por
      // wrapper. Sem ele, o laco seguiria e o ramo de continuacao de caminho
      // (abaixo) passaria a rodar sobre tokens que ja estao em `posAmpla` por
      // serem argumento de wrapper - e `posCam` e exatamente o conjunto onde o
      // descascamento de CAMINHO volta a valer (`plena` em `achaCmd`), que a
      // D80/R3 restringiu para fechar 130 falsos positivos como
      // `sudo chmod -R 755 /opt/rm` e `wsl ls -R /usr/bin/rm`.
      // Medido: `./a/ ./b/rm -R` da `posCam=[1]` (sem wrapper, correto);
      // `sudo ./a/ ./b/rm -R` da `posCam=[]` - e e o `break` que garante isso.
      break;
    }
    // Caminho nao citado com espaco no meio: `C:/Program` + `Files/.../git.exe`.
    // Exige separador de caminho DOS DOIS LADOS - assim `./build.sh rd -Recurse`
    // nao poe `rd` em posicao de comando.
    if (CAMINHO.test(lista[k]) && k + 1 < lista.length && CAMINHO.test(lista[k + 1])) {
      posAmpla.add(k + 1);
      posCam.add(k + 1);
    }
  }
  const semAspas = lista.map(function (t) {
    return /\s/.test(t) ? '"' + t + '"' : t;
  }).join(' ');
  return { texto: texto.trim(), semAspas: semAspas, tokens: lista, citados: cit, posCmd: posCmd, posAmpla: posAmpla, posCam: posCam, nivel: nivel,
    doCano: doCano };
}

// D80/F1: o token esta na lista de wrappers? Compara tambem sem o `^` e pelo
// nome final do caminho, pelo mesmo motivo de `nomeCmd` (:nomeCmd).
// Aqui o descascamento de caminho vale (`plena = true`), e de proposito:
// `/usr/bin/env rd /s /q build` tem de abrir igual a `env rd /s /q build`. E
// seguro porque a lista e de NOMES DE PROGRAMA - abrir e o unico efeito, e
// quem decide o veredito continua sendo `achaCmd` mais `corrobora`.
function abreResto(t) {
  if (typeof t !== 'string' || t === '') return false;
  const cand = [t, nu(t), nomeCmd(t, true), nomeCmd(nu(t), true)];
  for (const c of cand) {
    const b = c.toLowerCase();
    if (ABRE_RESTO.has(b) || ABRE_RESTO.has(b.replace(/\.exe$/, ''))) return true;
  }
  return false;
}

// ---------------------------------------------------------------- as regras

// D47/D50: opcao global do git entre o `git` e o subcomando, e o sufixo `.exe`.
// D420/SH-01: o `semAspas` (lerComando) so tira a aspa do token SEM espaco; token com espaco
// dentro continua entre aspas, e o `\S*` de antes quebrava nele - `git -C "a b" reset --hard`,
// `git -c user.name="A B" push -f` e o executavel citado `"C:\Program Files\Git\cmd\git.exe"` escapavam
// de todas as regras do git. Agora o valor da opcao (e a opcao) aceita trechos entre aspas inteiros;
// a aspa SEM par vira caractere comum (alternativas disjuntas pela antecipacao: custo linear,
// medido a mao na s63 - 4x de entrada custou ~4x de tempo; nenhum teste do repo mede o tempo da regex GIT).
// O texto citado continua sendo classificado como antes (D48): so a cadeia de opcoes ficou mais larga.
const ASPA_OU_LETRA = '(?:"[^"]*"|\'[^\']*\'|"(?![^"]*")|\'(?![^\']*\')|[^\\s"\'])+';
const GIT = '\\bgit(?:\\.exe)?["\']?\\s+(?:-' + ASPA_OU_LETRA + '(?:\\s+(?!-)' + ASPA_OU_LETRA + ')?\\s+)*';

// A1-02 (revisao completa, L1): o git e o GNU rm aceitam abreviacao unica de opcao longa (`--har` e o `--hard`); a
// D431 escreveu os prefixos a mao para o `clean --force`. Aqui eles saem do nome: abrev('hard') = 'h(?:a(?:r(?:d)?)?)?'.
// Prefixo ambiguo (`push --d`: delete ou dry-run) o proprio programa recusa, entao casa-lo nao barra comando que roda.
function abrev(nome) {
  let s = '';
  for (let i = nome.length - 1; i > 0; i--) s = '(?:' + nome[i] + s + ')?';
  return nome[0] + s;
}

// A1-03 (revisao completa, L1): a arvore inteira tambem se escreve `./`, `:/` (raiz do repositorio) e `*`.
const ARVORE = '(?:\\.|\\./|:/|\\*)';

// D49: o subcomando tem de ser um token COMPLETO - `rebase.autoStash` e
// configuracao publicada do git, e o `.` e fronteira de palavra.
const FIM = '(?=[\\s;|&]|$)';

// D81/F4: o resto do segmento, entre o `push` e o token que apaga. E o mesmo
// `SEG` do fix round 4, reposto SO para a regra de texto de `apaga referencia
// no remoto` (ver REGRAS). As outras regras continuam com os DOIS testes
// independentes que a D51 desenhou: o custo quadratico que a D51 evitou vinha
// de usar `SEG` em TODAS elas, nao em uma. Medido nesta rodada com `ataque.js`:
// 23/23 conforme, nenhum divergente, e o pior caso ficou igual ao de antes
// (`git a ` x 20000: 40 ms contra 46 ms do estado anterior).
const SEG = '[^\\n;|&]*';

// D47: no PowerShell o parametro liga por prefixo. `-Recurse` aceita de `-R` em
// diante; `-Force` so a partir de `-Fo`, porque `-F` e ambiguo com `-Filter`.
// D244/defeito 12: `-Confirm:$false` pula a confirmacao humana e conta como forcado, em
// paridade com `rm -f` (decisao do dono, D244 4.1).
const PS_FLAG = /^-(?:R(?:e(?:c(?:u(?:r(?:s(?:e)?)?)?)?)?)?|Fo(?:r(?:c(?:e)?)?)?|Confirm:\$false)\b/i;
const PS_FLAG_TXT = /-(?:R(?:e(?:c(?:u(?:r(?:s(?:e)?)?)?)?)?)?|Fo(?:r(?:c(?:e)?)?)?|Confirm:\$false)\b/i;

// D50/D51: o sufixo `.exe` vale para o apelido tambem, nao so para o `git`.
const APELIDO = /^(?:del|erase|rd|ri|rm|rmdir)(?:\.exe)?$/i;
const APELIDO_CMD = /^(?:rmdir|rd|del|erase)(?:\.exe)?$/i;
// D67: o shell `cmd`/`cmd.exe` - o unico onde `#` NAO e comentario. Escopa a
// releitura com `#` literal ao vetor medido (`cmd /c "..."`), sem tocar `bash -c`.
const CMD_EXE = /^cmd(?:\.exe)?$/i;
const APAGA_REF = new RegExp('^(?:-d|--' + abrev('delete') + '|--' + abrev('mirror') + '|--' + abrev('prune') + ')$', 'i');

// D54: o `^` e o escape do cmd (`del ^/s ^/q build` executa `del /s /q build`),
// mas no PowerShell e no bash ele e literal - e la o separador colado nele
// SEPARA de verdade. Como o portao nao sabe qual shell vai executar, o `^` e
// descascado so aqui, na comparacao, e NUNCA no leitor: assim ele so pode fazer
// barrar mais, nunca mudar onde um comando comeca ou termina.
function nu(t) { return t.indexOf('^') === -1 ? t : t.replace(/\^/g, ''); }

// D80/F4+F7: o NOME do comando dentro do token, descascado no MESMO ponto e
// pelo MESMO motivo do `nu()` - na COMPARACAO, nunca no leitor. Assim ele so
// pode fazer barrar mais, e nunca muda onde um comando comeca ou termina.
//
// DE PROPOSITO nao injeta token nenhum em `lista`: a injecao da atribuicao
// (o laco inicial de `montar`) entra em `semAspas`, e um token sintetico ali cria ADJACENCIA que nao
// existe no texto real - medido: com a atribuicao generalizada,
// `alias z='rm -rf'; z build` passava a casar a regra 1 por `z=rm rm -rf`, um
// bloqueio por acidente de texto, nao por posicao de comando. Descascar na
// comparacao nao tem esse efeito.
//
// As cascas, todas medidas na varredura, na ordem em que o shell as remove:
//  - `%VAR:~0,0%del` (F7): substring de comprimento zero do cmd.exe expande
//    para NADA e o `del` colado passa a ser o comando (provado em cmd real).
//    O `(.+)` devolve o token INTACTO quando nao sobra nome depois do segundo
//    `%`. Isso e defesa, NAO e trava: medido por mutacao, trocar `(.+)` por
//    `(.*)` da o mesmo veredito em toda a varredura, porque nenhum padrao de
//    regra casa a string vazia. O que mantem `set A=rd` + `%A% /s /q build`
//    PASSANDO - e ele TEM de continuar passando, e limite declarado - sao
//    outras duas coisas, medidas na sonda: a quebra de linha corta o segmento
//    (`rd` e `/s` nunca ficam no mesmo segmento) e `A=rd` nao esta em posicao
//    de comando, porque `set` nao e wrapper. O fix4 so barra ali porque le o
//    VALOR da atribuicao, nao um comando.
//  - `-NoProfile,-Command,rd` (F1): a lista de argumentos do PowerShell vem
//    colada por virgula e o INTRODUTOR fica no campo anterior. Exige o
//    INTRODUTOR literal antes da ultima virgula - nao e "toda virgula abre
//    comando".
//  - `CommandLine=rd`, `z=rd`, `alias.z=!git` (F1): o comando depois do `=`,
//    em `@{CommandLine="..."}`, `doskey z=...` e `git config alias.z ...`.
//  - `!git` (F1): o `!` do alias do git e do escape de shell do vim
//    (`vim -c "!rd /s /q build"`).
//  - `/usr/bin/git`, `Files/Git/cmd/git.exe` (F4): o caminho. O sufixo `.exe`
//    ja esta nos proprios padroes (`APELIDO`, `GIT`), entao nao se descasca
//    aqui. CONTRASTE que isola a causa: `/usr/bin/git reset --hard` ja barrava
//    pela regra de TEXTO (`\b`); so as regras `fn:` caiam.
// D80/R3: `plena` diz se o token esta em posicao de comando DE VERDADE
// (`posCmd`) ou numa continuacao de caminho (`posCam`). So ai o descascamento
// de CAMINHO vale. Na regiao aberta por wrapper o token e argumento ate prova
// em contrario, e caminho em posicao de argumento e caminho: sem esta trava,
// `sudo chmod -R 755 /opt/rm` e `wsl ls -R /usr/bin/rm` viravam falso positivo,
// porque `nomeCmd` lia `rm` no fim do caminho. As outras cascas (`%VAR%`, a
// virgula com INTRODUTOR, o `=` e o `!`) continuam valendo nos dois casos:
// todas exigem sintaxe que so aparece de proposito.
function nomeCmd(t, plena) {
  // Atalho que NAO muda veredito: toda casca abaixo exige um destes bytes, e
  // sem nenhum deles a funcao devolveria o proprio token. Vale porque
  // `achaCmd` compara token a token, e o pior caso do `ataque.js` tem dezenas
  // de milhares de tokens: sem o atalho, `git a ` x 20000 sobe de 27 ms para
  // 55 ms; com ele volta ao patamar de antes.
  if (!CASCA.test(t)) return t;
  let s = t;
  const mv = /^%[^%]*%(.+)$/.exec(s);
  if (mv) s = mv[1];
  if (s.indexOf(',') !== -1) {
    const p = s.split(',');
    const ult = p[p.length - 1];
    const ant = p[p.length - 2];
    if (ult && (INTRODUTOR.test(ant) || INTRODUTOR.test(nu(ant)))) s = ult;
  }
  const ma = /^[^\s={]*=(.+)$/.exec(s);
  if (ma) s = ma[1];
  if (s.length > 1 && s[0] === '!') s = s.slice(1);
  if (!plena) return s;
  const i = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
  return i === -1 ? s : s.slice(i + 1);
}

// Devolve ONDE o nome do comando casou, nao so SE casou: `corrobora` precisa do
// indice para exigir que a flag venha depois dele na regiao ampliada.
function achaCmd(seg, teste) {
  const ampla = seg.posAmpla || seg.posCmd;
  for (const k of ampla) {
    const t = seg.tokens[k];
    if (t === undefined) continue;
    const plena = seg.posCmd.has(k) || (seg.posCam ? seg.posCam.has(k) : false);
    if (teste.test(t) || teste.test(nu(t)) ||
        teste.test(nomeCmd(t, plena)) || teste.test(nomeCmd(nu(t), plena))) {
      return { k: k, plena: plena };
    }
  }
  return null;
}

function comandoE(seg, teste) { return achaCmd(seg, teste) !== null; }

// D80/R2: A CORROBORACAO. Tem de vir de OUTRO token - sempre - e, quando o nome
// veio da regiao ampliada, tem de vir DEPOIS dele.
//
// Por que "outro token": em `sudo cp /s/rd /tmp` o MESMO token `/s/rd` dava o
// nome (`rd`, pelo descascamento de caminho) e a flag (`/s`). Um token nao
// corrobora a si mesmo.
//
// Por que "depois", e so na regiao ampliada: num comando de verdade a flag vem
// depois do nome - `rd /s /q build`, `ri -Recurse -Force dist`. Quando ela vem
// ANTES, ela e flag de OUTRO programa e o nome e argumento dele:
// `xargs -r grep -n rm`, `chmod -R 755 /opt/rm`, `ls -R /usr/bin/rm`. Em
// `posCmd` a regra segue como a D51 desenhou (corroboracao em qualquer lugar do
// segmento), porque ali o nome ja e evidencia forte - e e o que os 57 casos de
// NAO REGREDIR medem. A assimetria e o ponto: quanto mais fraca a posicao,
// mais forte a corroboracao exigida.
function corrobora(seg, teste, achado) {
  const de = achado.plena ? 0 : achado.k + 1;
  for (let k = de; k < seg.tokens.length; k++) {
    if (k === achado.k) continue;
    const t = seg.tokens[k];
    if (teste.test(t) || teste.test(nu(t))) return true;
  }
  return false;
}

// D51: o apelido do PowerShell so conta em POSICAO DE COMANDO. Antes o
// ancoradouro era um lookbehind de texto, que nao sabia a diferenca entre
// `rd src -Recurse` e `-Pattern del -Recurse`.
function apelidoPS(seg) {
  const a = achaCmd(seg, APELIDO);
  return a !== null && corrobora(seg, PS_FLAG, a) && !soTiraVariavel(seg.tokens);
}

// A1-01/A1-02 (revisao completa, L1): o GNU rm aceita a opcao em qualquer posicao (`rm dist -rf`, `rm --verbose -rf x`)
// e a opcao longa abreviada (`--rec`, `--forc`); a regra de texto so lia `-letras` logo depois do `rm`. Lido por token,
// no molde do `apelidoPS`: `rm` em posicao de comando e outro token que seja opcao recursiva ou forcada. Como na regra
// de texto: o `^` no nome nao conta (limite declarado da D54) e sem alvo e prosa (`grep -rn "rm -rf" .`, FIX22/F3).
const RM_OPCAO = new RegExp('^(?:-(?!-)[a-zA-Z]*[rRf][a-zA-Z]*|--' + abrev('recursive') + '|--' + abrev('force') + ')$');
// L1-s102-11: o redirecionamento nao e alvo (`rm -f >/dev/null` nao apaga nada). O token so com o operador
// (`>`, `2>`, `>>`) leva o seguinte junto, que e o arquivo da saida, nao um alvo do rm. Sem o seguinte, o operador
// fecha o segmento porque o leitor partiu a linha no `&` do `2>&1`: o resto da linha pode ter alvo, e conta como tendo.
const REDIRECIONA = /^[0-9&]*[<>]/;
const SO_OPERADOR = /^[0-9&]*[<>]+&?$/;
function rmForcado(seg) {
  const a = achaCmd(seg, /^rm(?:\.exe)?$/i);
  if (a === null || seg.tokens[a.k].indexOf('^') !== -1 || !corrobora(seg, RM_OPCAO, a)) return false;
  // a opcao so conta antes do `--`: `rm -- -rf` apaga o arquivo chamado `-rf`, sem ser recursivo nem forcado
  const traco2 = seg.tokens.indexOf('--', a.k + 1);
  const opcoes = seg.tokens.slice(a.k + 1, traco2 === -1 ? seg.tokens.length : traco2);
  if (!opcoes.some(function (t) { return RM_OPCAO.test(t); })) return false;
  let fimDasOpcoes = false;
  for (let k = a.k + 1; k < seg.tokens.length; k++) {
    const t = seg.tokens[k];
    if (REDIRECIONA.test(t)) {
      if (SO_OPERADOR.test(t)) { if (k === seg.tokens.length - 1) return true; k++; }
      continue;
    }
    // depois do `--`, o `-dist` e arquivo; o `-` sozinho e arquivo sempre
    if (fimDasOpcoes || t[0] !== '-' || t === '-') return true;
    if (t === '--') fimDasOpcoes = true;
  }
  return false;
}

// D50/D51: a forma do cmd (`rd /s /q build`), agora tambem em posicao de comando.
// O `(?![a-z])` deixa passar `/s` e `/s/q` (as duas formas que o cmd aceita) e
// nao casa `/src`, que e caminho e nao chave.
function formaCmd(seg) {
  const a = achaCmd(seg, APELIDO_CMD);
  return a !== null && corrobora(seg, /^\/s(?![a-z])/i, a);
}

// D871: o `del /f` (ou `erase /f`) do cmd forca o apagar do arquivo somente leitura, que sem o /f fica, como o
// `rm -f`. Lido como o `/s` acima: o apelido em posicao de comando e outro token que seja a chave `/f` (sozinha ou
// junta, `/f/q`).
function delForcado(seg) {
  const a = achaCmd(seg, /^(?:del|erase)(?:\.exe)?$/i);
  return a !== null && corrobora(seg, /^\/f(?![a-z])/i, a);
}

// D871: o apagar no fim do cano (`gci -Recurse | Remove-Item`, `ls | xargs rm`, `gci | % { rm $_ }`) apaga cada item
// que o comando anterior lista, sem nome de arquivo para conferir. Leitura estrita do comando, e nao a folgada do
// segmentoApaga (que conta todo argumento do portador e barrava `ls | xargs -r grep -n rm`): o token 0 e, quando ele e
// portador (xargs, sudo), o 1o token depois das opcoes dele, do valor de cada opcao que leva valor (`-n 1`, `-u root`),
// da atribuicao do env (`X=1`) e do numero ou duracao (`timeout 5s`, `nice 10`).
// As opcoes que levam valor separado, por portador: a mesma letra muda de sentido (o -E do xargs leva valor, o do sudo
// nao). Opcao desconhecida com valor separado faz o valor parecer o comando, e a leitura para sem barrar.
const VALOR_DO_PORTADOR = {
  xargs: /^(?:-[nILPsadE]|--(?:max-args|max-lines|max-procs|max-chars|arg-file|delimiter|eof|process-slot-var))$/,
  sudo: /^(?:-[ugCDhprtTU]|--(?:user|group|close-from|chdir|host|prompt|role|type|command-timeout|other-user))$/,
  doas: /^-[uC]$/,
  env: /^(?:-[uC]|--(?:unset|chdir))$/,
  timeout: /^(?:-[sk]|--(?:signal|kill-after))$/,
  nice: /^(?:-n|--adjustment)$/,
  ionice: /^-[cnpP]$/,
  stdbuf: /^-[ioe]$/
};
const PULA_NO_PORTADOR = /^(?:[A-Za-z_][A-Za-z0-9_]*=.*|\d+(?:\.\d+)?[smhd]?)$/;
// O portador com argumento posicional antes do comando: o arquivo de trava do flock, a mascara do taskset, a prioridade
// do chrt, a arquitetura do setarch, a raiz do chroot (`ls | flock /tmp/l xargs rm`).
const POSICIONAIS_DO_PORTADOR = { flock: 1, taskset: 1, chrt: 1, setarch: 1, chroot: 1 };
// Quem passa o que le da entrada como ARGUMENTO do comando: so com ele o nome escrito nao basta (`ls | xargs rm a.txt`
// apaga a.txt e cada item listado).
const ENTRADA_VIRA_ARGUMENTO = new Set(['xargs', 'parallel']);
// O nome escrito por inteiro, sem variavel, curinga nem substituicao (letra de qualquer lingua e espaco do nome entre
// aspas valem): `echo y | rm -i a.txt` apaga a.txt, e nao o que o echo lista (o rm so le a entrada para a pergunta do
// -i); `gci | % { rm $_ }` tem a variavel e apaga cada item.
const NOME_ESCRITO = /^[\p{L}\p{M}\p{N} _.\/\\:@+,=-]+$/u;
// O parametro do PowerShell que leva valor separado (-ErrorAction SilentlyContinue, -Exclude keep.txt, -Filter *.log):
// o valor nao e nome, e o Remove-Item sem -Path segue apagando o que vem do cano. Os que nao levam valor sao as chaves
// (-Recurse, -Force, -WhatIf, -Confirm, -Verbose, -Debug, por inteiro ou pelo prefixo: `-Verb`) e os de caminho (-Path,
// -LiteralPath), cujo valor e o nome. A flag curta junta do POSIX (`rm -iv a.txt` depois do cano) cai como parametro
// com valor e barra: `-iv` tambem e o apelido do -InformationVariable, e na duvida o cano barra (fail-closed).
const PS_COM_VALOR = /^-[a-z][a-z]+$/i;
const PS_SEM_VALOR = /^-(?:r(?:e(?:c(?:u(?:r(?:s(?:e)?)?)?)?)?)?|fo(?:r(?:c(?:e)?)?)?|wh(?:a(?:t(?:i(?:f)?)?)?)?|wi|co(?:n(?:f(?:i(?:r(?:m)?)?)?)?)?|cf|ve(?:r(?:b(?:o(?:s(?:e)?)?)?)?)?|vb|de(?:b(?:u(?:g)?)?)?|db)$/i;
const PS_CAMINHO = /^-(?:pa(?:t(?:h)?)?|l(?:i(?:t(?:e(?:r(?:a(?:l(?:p(?:a(?:t(?:h)?)?)?)?)?)?)?)?)?)?|lp|pspath)$/i;
function soNomesEscritos(args) {
  let algum = false;
  for (let j = 0; j < args.length; j++) {
    const a = args[j];
    if (/^-/.test(a)) {
      if (PS_COM_VALOR.test(a) && !PS_SEM_VALOR.test(a) && !PS_CAMINHO.test(a)) j++;
      continue;
    }
    if (!NOME_ESCRITO.test(a)) return false;
    algum = true;
  }
  return algum;
}
function apagaNoCano(seg) {
  if (seg.doCano !== true) return false;
  const tk = seg.tokens;
  const apaga = function (t) { return [t, nu(t), nomeCmd(t, true), nomeCmd(nu(t), true)].some(function (x) { return VERBO_DE_APAGAR.test(x); }); };
  let viaArgumento = false;
  let k = 0;
  while (k < tk.length) {
    // o nome entre aspas tambem roda (`ls | "rm"`): o citado nao sai da leitura
    if (apaga(tk[k])) return viaArgumento || !soNomesEscritos(tk.slice(k + 1));
    // `ls | xargs sh -c 'rm "$@"' _`: o texto do -c roda com cada item; sem o xargs, o -c nao recebe os itens
    if (viaArgumento && NOME_DE_SHELL.has(nomeBase(tk[k]))) {
      let p = k + 1;
      while (p < tk.length && /^-/.test(tk[p]) && !FLAG_DO_C.test(tk[p])) p++;
      return p < tk.length - 1 && FLAG_DO_C.test(tk[p]) && temApagar(tk[p + 1], 1);
    }
    if (!portaAqui(tk[k])) return false;
    const portador = nomeBase(tk[k]);
    if (ENTRADA_VIRA_ARGUMENTO.has(portador)) viaArgumento = true;
    const valor = VALOR_DO_PORTADOR[portador];
    let posicionais = POSICIONAIS_DO_PORTADOR[portador] || 0;
    k++;
    while (k < tk.length) {
      // o posicional antes do pulo do numero: a prioridade do chrt e a mascara do taskset sao numero (`chrt 10 xargs`),
      // e pular o 10 como numero gastava a vaga no xargs, que o laco nunca via como portador
      if (/^-/.test(tk[k])) k += valor && valor.test(tk[k]) ? 2 : 1;
      else if (posicionais > 0) { posicionais--; k++; }
      else if (PULA_NO_PORTADOR.test(tk[k])) k++;
      else break;
    }
  }
  return false;
}

// D50/D51: apagar referencia no remoto. Quem decide e o TOKEN: `-d`, `--delete`,
// `--mirror`, `--prune`, um refspec que COMECA com `:` (apaga o ref do outro
// lado) ou com `+` (push forcado). `HEAD:refs/for/main` e `main:main` nao
// comecam com `:`, e continuam passando.
function apagaRemoto(seg) {
  if (!comandoE(seg, /^git(?:\.exe)?$/i)) return false;
  // D55: o token comparado literalmente tambem descasca o `^`. O `findIndex` vai
  // SOZINHO, nunca como reserva de um `indexOf`: quando nao ha `^`, `nu(t) === t`,
  // entao ele ja faz tudo o que o `indexOf` fazia. Com o `indexOf` na frente,
  // bastava existir um token literalmente `push` DEPOIS do destrutivo para o laco
  // comecar tarde demais - `git ^push origin --delete main push` escapava.
  const iPush = seg.tokens.findIndex(function (t) { return nu(t) === 'push'; });
  if (iPush === -1) return false;
  for (let k = iPush + 1; k < seg.tokens.length; k++) {
    const t = seg.tokens[k];
    if (APAGA_REF.test(t) || APAGA_REF.test(nu(t))) return true;
    const tn = nu(t);
    if ((tn[0] === ':' || tn[0] === '+') && tn.length > 1) return true;
  }
  return false;
}

// Colheita 10-20, item 18: `git commit --no-verify` (`-n`) pula os ganchos pre-commit e commit-msg, e `--no-gpg-sign`
// pula a assinatura - a checagem do projeto deixa de rodar sem ninguem ver. Lido por token, no molde do `apagaRemoto`:
// o subcomando e o 1o token depois do `git` e das opcoes globais (`git log --grep commit -n 3` passa), e so OPCAO do
// commit conta - a mensagem citada e um token so, o argumento de `-m`/`-F`/`-C`/`-c`/`-t` nao e opcao (nem colado:
// `-mnovo` e a mensagem "novo"; `-S`/`-u` colados levam o resto do aglomerado) e o `--` encerra as opcoes. Abreviacao
// unica vale nos dois sentidos (`--no-veri`; `--veri` e `--gpg`, medido no git 2.53; `--ver` o git recusa por ambiguo),
// e vale a ULTIMA, como no git: `--verify` depois do `-n`, ou `-S`/`--gpg-sign` depois do `--no-gpg-sign`, volta a
// checar. A configuracao trocada na linha (`git -c core.hooksPath=...`, `commit.gpgSign=false`) e lida logo abaixo, em
// `trocaConfigGit`.
const GIT_GLOBAL_VALOR = /^(?:-[Cc]|--(?:git-dir|work-tree|namespace|super-prefix|config-env))$/;
const GIT_NOME = /^git(?:\.exe)?$/i;
const ATRIB = /^[A-Za-z_][A-Za-z0-9_]*=/;

// O programa depois da fila de NOME=valor (A=1 git ..., A=1 sudo git ...): o leitor nao o poe em posicao de comando, e
// achaCmd nao o via. Aqui o resto da linha se le como se comecasse no programa, portador incluido; sem achar ali, vale
// a leitura de achaCmd na linha inteira.
function depoisDaFila(T) {
  let i = 0;
  while (i < T.length && ATRIB.test(nu(T[i]))) i++;
  return i;
}
function achaDepoisDaFila(seg, teste) {
  const i = depoisDaFila(seg.tokens);
  if (i > 0) {
    // o $x=valor ja foi partido pelo montar; neutro aqui, senao ele se parte de novo e os indices andam
    const resto = seg.tokens.slice(i).map(function (t) { return t[0] === '$' ? '_' : t; });
    const a = achaCmd(montar('', resto, seg.citados.slice(i), seg.nivel), teste);
    if (a !== null) return { k: a.k + i, plena: a.plena };
  }
  return achaCmd(seg, teste);
}

// O git do segmento, lido uma vez para as quatro regras abaixo: onde esta o subcomando e que configuracao a linha
// trocou (`-c chave=valor`, `--config-env chave=VARIAVEL`). O valor do `-c` vale citado ou nao:
// `-c "core.hooksPath=/x"` chega como um token so.
function gitDoSegmento(seg) {
  const T = seg.tokens;
  const g = achaDepoisDaFila(seg, GIT_NOME);
  if (g === null) return null;
  let k = g.k + 1;
  const cfg = [];
  for (; k < T.length && nu(T[k])[0] === '-'; k++) {
    const t = nu(T[k]);
    if (t === '-c' || t === '--config-env') {
      if (k + 1 < T.length) cfg.push({ par: nu(T[k + 1]), env: t !== '-c' });
      k++;
    } else if (t.indexOf('--config-env=') === 0) cfg.push({ par: t.slice(13), env: true });
    else if (GIT_GLOBAL_VALOR.test(t)) k++;
  }
  return { k: k, cfg: cfg };
}

const COMMIT_VALOR = /^--(?:message|file|template|author|date|trailer|fixup|squash|reuse-message|reedit-message|cleanup|pathspec-from-file)$/;
const NO_VERIFY = new RegExp('^--' + abrev('no-verify') + '$');
const NO_GPG = new RegExp('^--' + abrev('no-gpg-sign') + '$');
const VERIFY = new RegExp('^--ver' + abrev('ify') + '$');
const GPG = new RegExp('^--' + abrev('gpg-sign') + '(?:=|$)');
function pulaChecagem(seg) {
  const g = gitDoSegmento(seg);
  if (g === null) return false;
  let k = g.k;
  if (k >= seg.tokens.length || nu(seg.tokens[k]) !== 'commit') return false;
  let semGancho = false;
  let semAssinatura = false;
  for (k++; k < seg.tokens.length; k++) {
    const t = nu(seg.tokens[k]);
    if (t === '--') break;
    if (COMMIT_VALOR.test(t)) { k++; continue; }
    if (VERIFY.test(t)) { semGancho = false; continue; }
    if (GPG.test(t)) { semAssinatura = false; continue; }
    if (NO_VERIFY.test(t)) { semGancho = true; continue; }
    if (NO_GPG.test(t)) { semAssinatura = true; continue; }
    if (t[0] !== '-' || t[1] === '-') continue;
    for (let i = 1; i < t.length && /[a-zA-Z]/.test(t[i]); i++) {
      const c = t[i];
      if (c === 'n') semGancho = true;
      if ('mFCct'.indexOf(c) !== -1) { if (i === t.length - 1) k++; break; }
      if (c === 'S' || c === 'u') { if (c === 'S') semAssinatura = false; break; }
    }
  }
  return semGancho || semAssinatura;
}

// Radar 2026-12-26, ideia A (#85; R-ECC: a ideia de barrar o desvio do gancho e o cmdlet que destroi veio de
// affaan-m/ECC, reescrita aqui sem codigo de la). As formas abaixo pulavam a checagem do projeto, ou escondiam o que
// apagam, e passavam por todas as regras (medido: 2 de 25 barravam).
//
// 1. Configuracao do git trocada na linha. `core.hooksPath` troca a pasta dos ganchos, `include.path` e
// `includeIf.*.path` carregam um arquivo de configuracao que a trava nao le, e `commit.gpgSign` desligado tira a
// assinatura. No `-c`, o `commit.gpgSign` so barra com valor que desliga (o vazio conta: o git o le como falso) ou
// ilegivel (`$V`, `%V%`); no `--config-env` o valor mora numa variavel e barra sempre, como o `alias.*` posto por
// ele. As mesmas chaves chegam por variavel de ambiente: `GIT_CONFIG_KEY_<n>` (barra com chave perigosa ou
// ilegivel), `GIT_CONFIG_PARAMETERS` e os arquivos trocados `GIT_CONFIG_GLOBAL` e `GIT_CONFIG_SYSTEM` (barram
// sempre: o arquivo novo nao e lido aqui). A variavel so conta ONDE ela e atribuida: na fila `NOME=valor` do inicio
// do segmento, depois de `env`, `sudo`, `export`, `set`, `setx`, `declare` e parentes, e no `$env:NOME =` do
// PowerShell; `echo GIT_CONFIG_GLOBAL=x` e `grep GIT_CONFIG_KEY_0 x` passam. `GIT_CONFIG_NOSYSTEM`,
// `GIT_CONFIG_COUNT` e `GIT_CONFIG_VALUE_<n>` sozinhos passam: nenhum deles troca gancho nem assinatura. Limpar a
// variavel (`$env:NOME = $null`, `unset`, `Remove-Item Env:`) volta ao normal e passa. O valor VAZIO nao e limpar no
// `GIT_CONFIG_GLOBAL` nem no `GIT_CONFIG_SYSTEM`: o git le "sem essa configuracao", como em `/dev/null`, e o
// `core.hooksPath` ou a assinatura que o dono pos la somem (medido no git 2.53); por isso segue barrando.
// Limite: `Set-Item Env:`, `[Environment]::SetEnvironmentVariable`, o `git config core.hooksPath` gravado no
// repositorio e os desligadores de cada ferramenta de gancho (`HUSKY=0`, `LEFTHOOK=0`, `SKIP=`) nao sao lidos.
const CHAVE_GANCHO = /^(?:core\.hookspath|include\.path|includeif\..*\.path)$/;
const VALOR_DESLIGA = /^(?:false|no|off|0)?$/i;
const ILEGIVEL = /[$%`]/;
const ENV_GIT = /^GIT_CONFIG_(GLOBAL|SYSTEM|PARAMETERS|KEY_\d+)$/i;
const POE_ENV = /^(?:env|sudo|doas|export|set|setx|declare|typeset|local|readonly)(?:\.exe)?$/i;
const ENV_PS = /^\$\{?env:([A-Za-z0-9_]+)\}?(?:\+?=([\s\S]*))?$/i;

function parTroca(c) {
  const i = c.par.indexOf('=');
  const chave = (i === -1 ? c.par : c.par.slice(0, i)).toLowerCase();
  if (CHAVE_GANCHO.test(chave)) return true;
  if (c.env) return chave === 'commit.gpgsign' || chave.indexOf('alias.') === 0;
  if (chave !== 'commit.gpgsign' || i === -1) return false;
  const valor = c.par.slice(i + 1);
  return VALOR_DESLIGA.test(valor) || ILEGIVEL.test(valor);
}

// `valor` nulo e o valor que a trava nao le (o proximo token nao existe).
function envTroca(nome, valor) {
  const m = ENV_GIT.exec(nome);
  if (m === null) return false;
  if (m[1].slice(0, 4).toUpperCase() !== 'KEY_') return valor !== '' || m[1].toUpperCase() !== 'PARAMETERS';
  if (valor === null) return true;
  const v = valor.replace(/^["']+|["']+$/g, '').toLowerCase();
  return ILEGIVEL.test(v) || CHAVE_GANCHO.test(v) || v === 'commit.gpgsign' || v.indexOf('alias.') === 0;
}

function envDoGitTrocado(seg) {
  const T = seg.tokens;
  const atribui = function (t) {
    const i = t.indexOf('=');
    return i > 0 && envTroca(t.slice(0, i), t.slice(i + 1));
  };
  for (let k = 0; k < T.length && ATRIB.test(nu(T[k])); k++) {
    if (atribui(nu(T[k]))) return true;
  }
  const p = achaDepoisDaFila(seg, POE_ENV);
  if (p !== null) {
    // o `setx NOME valor` e o unico que separa o nome do valor por espaco
    const setx = /^setx(?:\.exe)?$/i.test(nomeCmd(nu(T[p.k]), p.plena));
    for (let k = p.k + 1; k < T.length; k++) {
      const t = nu(T[k]);
      if (atribui(t)) return true;
      if (setx && t.indexOf('=') === -1 && envTroca(t, k + 1 < T.length ? nu(T[k + 1]) : null)) return true;
    }
  }
  for (let k = 0; k < T.length; k++) {
    const m = ENV_PS.exec(nu(T[k]));
    if (m === null) continue;
    // v: onde esta o valor, colado ($env:X=1), depois do = colado ao nome ($env:X= 1) ou solto
    const op = k + 1 < T.length ? nu(T[k + 1]) : '';
    let v = k;
    if (m[2] === undefined) { if (op !== '=' && op !== '+=') continue; v = k + 2; } else if (m[2] === '' && op !== '') v = k + 1;
    const valor = v === k ? m[2] : v < T.length ? nu(T[v]) : null;
    // o $null sozinho limpa; $null + "x" e "$null" nao. O $null colado se repete no token seguinte (montar)
    if (/^\$null$/i.test(valor) && !seg.citados[v] && T.length <= (v === k ? k + 2 : v + 1)) continue;
    if (envTroca(m[1], valor)) return true;
  }
  return false;
}

function trocaConfigGit(seg) {
  const g = gitDoSegmento(seg);
  return (g !== null && g.cfg.some(parTroca)) || envDoGitTrocado(seg);
}

// 2. Apelido definido na propria linha (`git -c alias.ci='commit --no-verify' ci`). O subcomando deixa de ser `commit`
// e nenhuma regra do git o reconhece. Aqui o apelido e desdobrado como o git faz (`!x` e comando do shell, o resto e
// subcomando do git) e a linha desdobrada volta ao `classificar`; quando o subcomando chamado e o apelido, os
// argumentos da chamada vao junto (`-c alias.ci=commit ci --no-verify`), e o apelido que chama outro da mesma linha
// (`alias.a=b` com `alias.b=commit`, ou `alias.a=!git -C . b`) e seguido passo a passo, em cada git da linha
// desdobrada. O circular para, como no git; passou do teto de passos, barra. O teto de 2 voltas segura o apelido que define outro apelido. Limite: o apelido
// gravado antes (`git config alias.x ...`) e o argumento que chega pelo `"$@"` de uma funcao (`!f() { git b "$@"; }; f`)
// nao sao lidos.
const TOKEN_LIMPO = /^[A-Za-z0-9_@%+=:,.\/-]+$/;
const PASSOS_DO_APELIDO = 10;
let voltasDoApelido = 0;
function linhaBarra(linha) {
  voltasDoApelido++;
  try { return classificar(linha[0] === '!' ? linha.slice(1) : 'git ' + linha).destrutivo; } finally { voltasDoApelido--; }
}
// O subcomando que o git do segmento chama e o resto da linha dele, reescrito para reler; null sem git ou sem subcomando.
function chamadaDoGit(seg) {
  const g = gitDoSegmento(seg);
  if (g === null || g.k >= seg.tokens.length) return null;
  const resto = seg.tokens.slice(g.k + 1).map(function (t) {
    return TOKEN_LIMPO.test(nu(t)) ? ' ' + nu(t) : " '" + nu(t).replace(/'/g, '_') + "'";
  });
  return { nome: nu(seg.tokens[g.k]).toLowerCase(), resto: resto.join('') };
}
function apelidoEsconde(seg) {
  const g = gitDoSegmento(seg);
  if (g === null || voltasDoApelido >= 2) return false;
  const apelidos = new Map();
  for (const c of g.cfg) {
    const m = c.env ? null : /^alias\.([^=]+)=([\s\S]*)$/i.exec(c.par);
    if (m === null || m[2].trim() === '') continue;
    apelidos.set(m[1].toLowerCase(), m[2].trim());
    if (linhaBarra(m[2].trim())) return true;
  }
  if (apelidos.size === 0) return false;
  const vistos = new Set();
  const fila = [chamadaDoGit(seg)];
  while (fila.length) {
    const c = fila.shift();
    if (c === null || !apelidos.has(c.nome)) continue;
    const linha = apelidos.get(c.nome) + c.resto;
    if (vistos.has(linha)) continue;
    if (vistos.size >= PASSOS_DO_APELIDO) return true;
    vistos.add(linha);
    if (linhaBarra(linha)) return true;
    for (const s of lerComando(linha[0] === '!' ? linha.slice(1) : 'git ' + linha)) fila.push(chamadaDoGit(s));
  }
  return false;
}

// 3. `--no-verify` fora do commit: `push` (gancho pre-push), `merge` e `pull` (pre-merge-commit e commit-msg) e `am`
// (pre-applypatch e applypatch-msg). O `rebase` fica de fora porque ja barra inteiro, em qualquer forma ("reescreve
// historico"). Vale a ULTIMA, como no commit, e o `--` encerra. O valor de outra opcao nao e opcao
// (`merge -m "--no-verify"`), e a lista e POR subcomando, porque a mesma letra muda de sentido: no `am` o `-s` e o
// `-m` nao levam valor. O `-n` curto so e o `--no-verify` no `am` (no merge e no pull e `--no-stat`, no push e
// ensaio), sozinho ou agrupado (`-3n`); `-S`, `-C` e `-p` levam o resto do aglomerado.
const FORA_VALOR = {
  push: /^(?:-o|--push-option|--repo|--exec|--receive-pack)$/,
  merge: /^(?:-[mFsX]|--file|--message|--strategy|--strategy-option|--into-name)$/,
  am: /^(?:--directory|--exclude|--include|--patch-format|--whitespace)$/
};
FORA_VALOR.pull = FORA_VALOR.merge;
function pulaChecagemFora(seg) {
  const g = gitDoSegmento(seg);
  if (g === null || g.k >= seg.tokens.length) return false;
  const sub = nu(seg.tokens[g.k]);
  if (!Object.prototype.hasOwnProperty.call(FORA_VALOR, sub)) return false;
  let semGancho = false;
  for (let k = g.k + 1; k < seg.tokens.length; k++) {
    const t = nu(seg.tokens[k]);
    if (t === '--') break;
    if (FORA_VALOR[sub].test(t)) { k++; continue; }
    if (VERIFY.test(t)) { semGancho = false; continue; }
    if (NO_VERIFY.test(t)) { semGancho = true; continue; }
    if (sub !== 'am' || t[0] !== '-' || t[1] === '-') continue;
    for (let i = 1; i < t.length && /[a-zA-Z0-9]/.test(t[i]); i++) {
      if (t[i] === 'n') semGancho = true;
      if ('SCp'.indexOf(t[i]) !== -1) break;
    }
  }
  return semGancho;
}

// 4. PowerShell: o cmdlet que esvazia sem apagar (`Clear-Content`, `clc`: o arquivo fica, vazio), o que apaga o disco
// ou o volume (`Clear-Disk`, `Format-Volume`) e o que apaga valor do registro (`Remove-ItemProperty`, `rp`). So em
// POSICAO DE COMANDO, como o `apelidoPS`: na regiao aberta por outro programa o nome so conta depois de um
// `powershell`/`pwsh` (`powershell -NoProfile Clear-Content x`), entao `git grep Clear-Content scripts/` e
// `Select-String -Pattern Clear-Content` passam. Limite: a chamada por variavel (`& $cmd`, `iex $cmd`) e os parentes
// que a ficha nao trouxe (`Clear-Item`, `Remove-Partition`) nao sao lidos.
const PS_SHELL = /^(?:powershell|pwsh)(?:\.exe)?$/i;
function cmdletPS(seg, teste) {
  if (seg.soProsa) return null; // a mensagem do commit ou o texto do echo que comeca pelo nome do cmdlet
  const a = achaDepoisDaFila(seg, teste);
  if (a === null || a.plena) return a;
  const p = achaDepoisDaFila(seg, PS_SHELL);
  return p !== null && p.k < a.k ? a : null;
}
function esvaziaArquivo(seg) { return cmdletPS(seg, /^(?:clear-content|clc)$/i) !== null; }
function apagaDisco(seg) { return cmdletPS(seg, /^(?:clear-disk|format-volume)$/i) !== null; }
function apagaDoRegistro(seg) { return cmdletPS(seg, /^(?:remove-itemproperty|rp)$/i) !== null; }

// O `@nome` do PowerShell entrega os parametros de uma tabela (`Remove-Item @opts`): o `-Recurse`, o `-Force` e o
// alvo ficam na variavel, fora do comando que a trava le. So o `@nome` sem aspas e sem barra conta
// (`npm rm @babel/core` e o `"@opts"` citado passam). Falso positivo aceito: no bash e no cmd o `@nome` e um nome
// comum (`rmdir @pasta` apaga a pasta vazia chamada `@pasta`), e barra do mesmo jeito.
const APAGA_PS = /^(?:remove-item|del|erase|rd|ri|rm|rmdir)(?:\.exe)?$/i;
const SPLAT = /^@(?:(?:script|global|local|private|using):)?[A-Za-z_][A-Za-z0-9_]*$/i;
function apagaComSplat(seg) {
  const a = cmdletPS(seg, APAGA_PS);
  if (a === null) return false;
  for (let k = a.k + 1; k < seg.tokens.length; k++) {
    if (!(seg.citados && seg.citados[k]) && SPLAT.test(seg.tokens[k])) return true;
  }
  return false;
}

// O `-EncodedCommand` leva o roteiro inteiro em base64: nem o dono nem as outras checagens leem o que ele faz, e por
// isso barra sempre, sem decodificar (quem precisa escreve com `-Command` ou num `.ps1`). Vale qualquer prefixo que
// o powershell aceita (`-e`, `-ec`, `-en`, `-enc`..., medido no 5.1), com `-`, `--`, `/` ou travessao, sozinho ou
// dentro de um argumento citado (`-ArgumentList "-NoProfile -enc ..."`). A busca para onde as opcoes do powershell
// acabam: no `-Command` e no `-File`, e no primeiro argumento solto (`pwsh ./build.ps1 -e prod`: o `-e` e do roteiro),
// que so e solto com certeza logo depois do programa ou de uma chave sem valor (`-NoProfile`, `-NoLogo`...); depois de
// outra opcao ele e lido como o valor dela (`-ExecutionPolicy Bypass -enc ...`) e a busca segue ate o proximo solto.
// Logo depois de uma opcao que leva valor (PS_LEVA_VALOR) ate o que parece chave e valor: o `/c` de `-wd /c` e a raiz
// do C: no Git Bash, e nao o `-Command`. O `-enc` nesse lugar segue barrando.
// Falsos positivos aceitos: `git grep powershell -e x`, e a chave sem valor que a lista nao conhece seguida de um
// roteiro com `-e` proprio (`pwsh -Login ./x.ps1 -e prod`).
const TRACOS = '(?:--?|/|[' + String.fromCharCode(0x2013, 0x2014, 0x2015) + '])';
const PS_CODIFICADO = new RegExp('^' + TRACOS + '(?:e|ec|e' + abrev('ncodedcommand') + ')$', 'i');
const PS_FIM_DAS_OPCOES = new RegExp('^' + TRACOS + '(?:c|com(?:' + abrev('mand') + ')?|' + abrev('file') + ')$', 'i');
const PS_CHAVE = new RegExp('^' + TRACOS + '[A-Za-z?]+(?::.*)?$');
const PS_CHAVE_SOLTA = new RegExp('^' + TRACOS + '(?:nop(?:' + abrev('rofile') + ')?|nol(?:' + abrev('ogo') + ')?|noni(?:' +
  abrev('nteractive') + ')?|noe(?:' + abrev('xit') + ')?|sta|mta)$', 'i');
const PS_LEVA_VALOR = new RegExp('^' + TRACOS + '(?:' + ['wd', 'w' + abrev('orkingdirectory'), abrev('windowstyle'), 'ep',
  'e' + abrev('xecutionpolicy'), 'if', 'in' + abrev('putformat'), 'of', abrev('outputformat'), 'con' + abrev('figurationname'),
  'configurationfile', 'cu' + abrev('stompipename'), 'p' + abrev('sconsolefile'), abrev('version'), 's' + abrev('ettingsfile'),
  'ea', 'encodeda(?:' + abrev('rguments') + ')?'].join('|') + ')$', 'i');
const PS_VALOR_COLADO = new RegExp('^' + TRACOS + '[A-Za-z?]+:');
// As partes do argumento citado; a aspa de dentro junta ("-wd 'C:\Program Files' -x") e sai da parte ('"-enc" AAAA').
const PS_PARTES = /(?:"[^"]*"|'[^']*'|[^\s,"']|["'])+/g;
function psCodificado(seg) {
  const p = achaDepoisDaFila(seg, PS_SHELL);
  if (p === null) return false;
  let soltoEncerra = true;
  let pedeValor = false;
  for (let k = p.k + 1; k < seg.tokens.length; k++) {
    const citado = seg.citados && seg.citados[k];
    const partes = !citado ? [seg.tokens[k]]
      : (seg.tokens[k].match(PS_PARTES) || []).map(function (x) { return x.replace(/["']/g, ''); }).filter(Boolean);
    // o valor citado de uma opcao, depois dela (-wd "C:\Program Files") ou colado nela (-ep:"a b"): nada solto dentro
    // dele encerra a busca; o comando codificado dentro dele segue contando. O /tmp x citado e caminho, nao chave
    const valor = citado && partes.length > 0 && (PS_VALOR_COLADO.test(nu(partes[0])) ||
      (!soltoEncerra && (partes[0][0] === '/' || !PS_CHAVE.test(nu(partes[0])))));
    for (const parte of partes) {
      const t = nu(parte).replace(/,+$/, '');
      if (t === '') continue;
      if (pedeValor && (t[0] === '/' || !PS_CODIFICADO.test(t))) { pedeValor = false; soltoEncerra = true; continue; }
      pedeValor = PS_LEVA_VALOR.test(t);
      if (PS_FIM_DAS_OPCOES.test(t)) { if (!valor) return false; soltoEncerra = true; break; }
      if (PS_CODIFICADO.test(t)) return true;
      if (PS_CHAVE.test(t)) { soltoEncerra = PS_CHAVE_SOLTA.test(t); continue; }
      if (soltoEncerra && !valor) return false;
      soltoEncerra = true;
    }
  }
  return false;
}

// S1/L1-1: flags de `git checkout` que nao tiram o `.` do alvo e nao mudam o descarte.
const CHECKOUT_FLAG = '(?:-[fq]+|--(?:force|ours|theirs|quiet|no-overlay|overlay|ignore-skip-worktree-bits))';

// S1/H-1, D428: `git restore --staged .` (ou `-S`) so desfaz o stage: o working tree nao muda. Regra ESTRITA,
// ancorada no subcomando: o segmento abre com `git` (opcoes globais `-C <dir>`/`-c k=v` aceitas), depois
// `restore`, UMA OU MAIS `--staged`/`-S`, um `--` isolado opcional e o `.` final - nada alem de espaco.
// Qualquer outra coisa barra (wrapper `sudo -S`/`ssh -S`, `-W`, `--source`, `restore` repetido...). O texto
// citado vira `""` antes, para valor entre aspas (`-C "a b"`) ser um token so.
// D442/1: `-q`/`--quiet` (sozinho ou agrupado ao `-S`, ex. `-Sq`) nao muda o efeito; o `--staged`/`-S` tem de
// estar nas opcoes capturadas - `-q .` sozinho descarta a arvore.
const SO_INDICE = /^\s*git(?:\.exe)?\s+(?:-[Cc]\s+\S+\s+)*restore\s+((?:(?:--staged|--quiet|-[Sq]+)\s+)+)(?:--\s+)?(?:\.\/?|:\/|\*)\s*$/;
function soIndice(t) {
  const m = SO_INDICE.exec(t.replace(/"[^"]*"|'[^']*'/g, '""'));
  return !!m && /(?:^|\s)(?:--staged|-q*S)/.test(m[1]);
}

// D442/1 (S-3, S-52): flags do `restore` que nao tiram o `.` do alvo e nao mudam o descarte. Lista fechada, como
// a do checkout: `-p`/`--patch` (interativo) nao entra. O git aceita abreviacao unica de opcao longa - o
// `--worktree` e o `--quiet` vao por prefixo (`--w`, `--work`, `--q`).
const RESTORE_FLAG = '(?:--staged|--source=' + ASPA_OU_LETRA + '|--source\\s+' + ASPA_OU_LETRA + '|-s\\s+' + ASPA_OU_LETRA +
  '|-[SWqm]+|--w(?:o(?:r(?:k(?:t(?:r(?:ee?)?)?)?)?)?)?|--q(?:u(?:i(?:et?)?)?)?|--ours|--theirs|--merge|--conflict=\\S+' +
  '|--ignore-unmerged|--ignore-skip-worktree-bits|--(?:no-)?(?:overlay|progress|recurse-submodules)|--)';

// D429/1: `git clean -n`/`--dry-run` (inclusive agrupado: `-nfd`, `-dn`) so lista o que apagaria. O `n` depois de um
// `e` no aglomerado (`-en`) e o padrao do `-e`, nao dry-run.
// s62: lido token a token, so como OPCAO do clean - citado vira `""`, o `--` encerra as opcoes (o resto e pathspec)
// e o token depois de `-e`/`--exclude` (ou de aglomerado terminado em `e`) e o padrao, nao opcao. O git aceita
// abreviacao unica de opcao longa: `--d`/`--dry` sao o `--dry-run` e `--e`/`--exc` o `--exclude`.
// D431: vale a ULTIMA opcao, como no git - `--no-dry-run` (ou `--no-d`) depois do `-n` volta a apagar.
function dryRunClean(t) {
  const toks = t.replace(/"[^"]*"|'[^']*'/g, '""').split(/\s+/);
  const i = toks.findIndex(function (x) { return /^clean$/i.test(x); });
  if (i === -1) return false;
  let dry = false;
  for (let k = i + 1; k < toks.length; k++) {
    const x = toks[k];
    if (x === '--') break;
    const longa = /^--([a-z-]+)$/.exec(x);
    if (longa && 'dry-run'.indexOf(longa[1]) === 0) { dry = true; continue; }
    if (longa && longa[1].length > 3 && 'no-dry-run'.indexOf(longa[1]) === 0) { dry = false; continue; }
    if (longa && 'exclude'.indexOf(longa[1]) === 0) { k++; continue; }
    if (!/^-[a-zA-Z]+$/.test(x)) continue;
    const e = x.indexOf('e');
    const n = x.indexOf('n');
    if (n !== -1 && (e === -1 || n < e)) dry = true;
    if (e === x.length - 1) k++;
  }
  return dry;
}

// Piso built-in. O projeto acrescenta o que for dele em projeto.json.
// `semAspas: true` faz a regra rodar tambem sobre o segmento com as aspas de
// token removidas (D50): e assim que `git re""set --hard` vira `git reset --hard`.
// D51: quem antes usava um `SEG` no meio ("o nome, depois qualquer coisa, depois
// a flag") virou DOIS testes independentes (`re` e `e`) sobre o mesmo segmento.
// Como o leitor ja garante que o segmento e UM comando, "os dois aparecem no
// mesmo segmento" e a leitura certa - e o custo deixa de ser quadratico.
const REGRAS = [
  // A1-12: a opcao comeca com `-` (sem ele, `rm foo bar` e `echo rm foo bar` barravam pelo `f` de `foo`).
  // L1-s102-11: o alvo nao e redirecionamento, nem so opcoes (curtas ou longas, e um `--` no fim delas) ate um
  // redirecionamento ou o fim (`rm -r -f >/dev/null`, `rm -rf --verbose >/dev/null`), como no `rmForcado`. Depois
  // do `--` tudo e alvo (`rm -rf -- -dist`), e o `-` sozinho tambem.
  // O operador no fim do segmento segue contando como alvo: o leitor parte a linha no `&` do `2>&1`, e o alvo depois
  // dele (`rm -rf 2>&1 x`) cai em outro segmento; `rm -f 2>&1`, sem alvo, barra (falso positivo aceito).
  { re: /\brm\s+(-[a-zA-Z]*\s+)*-[a-zA-Z]*[rf][a-zA-Z]*\s+(?!(?:-(?:[^\s-]|-\S)\S*(?:\s+|$))*(?:--(?:\s+|$))?(?:[0-9&]*[<>](?![<>]*\s*$)|$))\S/i, semAspas: true, motivo: 'rm recursivo ou forcado' },
  { re: /\brm\b/i, e: /--(recursive|force)(?![\w-])/i, semAspas: true, motivo: 'rm recursivo ou forcado' },
  { fn: rmForcado, motivo: 'rm recursivo ou forcado' },
  { re: /\bRemove-Item\b/i, e: PS_FLAG_TXT, libera: (t, seg) => soTiraVariavel(seg.tokens), motivo: 'Remove-Item recursivo ou forcado' },
  { fn: apelidoPS, motivo: 'apelido do PowerShell para Remove-Item, recursivo ou forcado' },
  { fn: formaCmd, motivo: 'forma do cmd: apaga a arvore inteira' },
  { fn: delForcado, motivo: 'del /f do cmd: forca o apagar, ate do arquivo somente leitura' },
  { fn: apagaNoCano, motivo: 'apagar no fim do cano: apaga cada item que o comando anterior lista' },
  { re: new RegExp(GIT + 'reset\\s+--' + abrev('hard') + '(?![\\w-])', 'i'), semAspas: true, motivo: 'git reset --hard descarta trabalho nao commitado' },
  // D420/SH-03: `--force` por extenso tambem apaga (so `-f` agrupado era lido).
  // D429/1: a flag que apaga (-f/-d/-x agrupada ou --force) pode vir depois de outra opcao (`-q -fd`, `-e x -fd`);
  // `libera` tira o dry-run (`-n`, `-nfd`, `--dry-run`), que so lista. `-en`: o `n` e o valor do `-e`, nao dry-run.
  // D431: `--force` abreviado (`--f`, `--fo`, `--forc`) tambem apaga - o git aceita abreviacao unica.
  { re: new RegExp(GIT + 'clean' + FIM + SEG + '\\s(?:-[a-zA-Z]*[fdx]|--f(?:o(?:r(?:ce?)?)?)?' + FIM + ')', 'i'), libera: dryRunClean, semAspas: true, motivo: 'git clean apaga arquivo nao rastreado' },
  // D420/SH-04: alem de `checkout -- .`, descartam a arvore inteira `checkout .`, `checkout HEAD -- .`
  // e `checkout <ref> -- .`. Todas as formas exigem que o `.` seja um token (D433: a forma `-- .` tambem,
  // senao `git checkout -- .gitignore` e `./src/a.js` virariam falso positivo).
  // S1/L1-1: as flags que nao mudam o efeito (`-f`, `--force`, `--ours`, `--theirs`, `-q`...) podem vir antes
  // do `.`; `git checkout -f .` e `--ours .` descartam a arvore como `checkout -- .`. Lista fechada, nao
  // `-\S+`: `-b nova .` e `-p .` (interativo) nao entram.
  // D429/1: `checkout -f <ramo>`/`--force <ramo>` (e `<ramo> -f`) joga fora as mudancas locais ao trocar. A flag so conta
  // antes do `--` (depois dele e pathspec: `checkout -- -f` e um arquivo).
  { re: new RegExp(GIT + 'checkout\\s+(?:(?!--(?:\\s|$))[^\\s;|&]+\\s+)*(?:-[a-zA-Z]*f[a-zA-Z]*|--' + abrev('force') + ')' + FIM, 'i'), semAspas: true, motivo: 'git checkout -f descarta mudancas locais' },
  { re: new RegExp(GIT + 'checkout\\s+(?:' + CHECKOUT_FLAG + '\\s+)*(?:--\\s+' + ARVORE + FIM + '|(?:[^\\s;|&-]\\S*\\s+)?(?:--\\s+)?' + ARVORE + FIM + ')', 'i'), semAspas: true, motivo: 'git checkout . (ou git checkout -- .) descarta todas as mudancas' },
  // D420/SH-04: `restore` aceita `--`, `--worktree`, `--source=X`, `--source X`, `-s X`, `-S`, `-W` antes do `.`.
  // S1/L1-1: `-SW` agrupado e valor entre aspas (`--source "a b"`) tambem. S1/H-1: so o indice (`--staged`/`-S`
  // sem `--worktree`/`-W`) nao perde trabalho - `libera` tira essa forma (ver `soIndice`).
  // D442/1: as flags que nao mudam o descarte (`-q`, `--ours`, `--work`...) estao em RESTORE_FLAG.
  { re: new RegExp(GIT + 'restore\\s+(?:' + RESTORE_FLAG + '\\s+)*' + ARVORE + '(\\s|$)', 'i'), libera: soIndice, semAspas: true, motivo: 'git restore . descarta todas as mudancas' },
  // D420/SH-04: `switch -f`/`--force`/`--discard-changes` jogam fora as mudancas locais ao trocar de branch.
  // s62: `-f` agrupado (`-fq`, `-fc`, `-qf`) tambem, como no checkout.
  { re: new RegExp(GIT + 'switch' + FIM + SEG + '\\s(?:-[a-zA-Z]*f[a-zA-Z]*|--' + abrev('force') + '|--' + abrev('discard-changes') + ')(?![\\w-])', 'i'), semAspas: true, motivo: 'git switch forcado descarta mudancas locais' },
  // D420/SH-03: `-f` agrupado a outras flags curtas (`-fu`, `-uf`, `-vf`) tambem forca o push.
  // S1/L1-2: sem `i` (git distingue `-F` de `-f`) e o aglomerado so vale se TODAS as letras forem flag curta do
  // push (f n d u q v o 4 6): `-fix` e argumento, nao flag. O `(?=...)` valida o aglomerado inteiro e o
  // `[^f\s]*f` acha o primeiro `f` - uma corrida so, linear (antes eram duas em volta do `f`: 30000 letras = 2,8 s).
  { re: new RegExp(GIT + 'push' + FIM, 'i'), e: /(\s--force(-with-lease)?\b|\s-(?=[fnduqvo46]+(?![\w-]))[^f\s]*f)/, semAspas: true, motivo: 'push forcado reescreve historico remoto' },
  // D81/F4: `apaga referencia no remoto` VOLTA A TER TAMBEM A FORMA DE TEXTO
  // DO FIX ROUND 4, ao lado da regra de token. As duas SOMAM - `lerTudo` une as
  // leituras e barra se qualquer uma barrar.
  //
  // O NUMERO QUE DECIDIU: o fix round 1 desta tarefa fechou 130 falsos
  // positivos apertando a fatia aberta por wrapper com R1/R2/R3, e com isso
  // criou 103 falsos NEGATIVOS - `sudo /usr/bin/git push origin --delete main`
  // passava, e o fix round 4 barra. Medido COM DENOMINADOR: as 5 cargas de
  // APELIDO do corpus `fix5-bancada/fn-wrapper.js` tem denominador ZERO (o fix
  // round 4 nao barra `sudo /usr/bin/rd /s /q build`), entao os 103 sao TODOS
  // de `apagaRemoto` - nenhum e de `apelidoPS` nem de `formaCmd`.
  //
  // E `apagaRemoto` e a UNICA das quatro regras `fn:` que o fix round 4
  // implementa como regex de TEXTO contigua. Regra de texto com `\b` atravessa
  // wrapper, caminho e - por `semAspas` - aspa. E exatamente por isso que
  // `/usr/bin/git reset --hard` NUNCA regrediu enquanto o irmao `--delete`
  // regrediu: a D50/D51 converteu um para token e deixou o outro em texto, e a
  // troca nunca foi medida contra a regua.
  //
  // POR QUE NAO afrouxar R1/R3 "por regra", que era o candidato desta rodada:
  // medido, ele zera o portao de falso negativo e passa nos DOIS portoes de
  // falso positivo que ja existiam - e mesmo assim cria 279 falsos positivos no
  // corpus que varia os ingredientes DESTA regra
  // (`fix5-bancada/fp-apagaremoto.js`), como `sudo ls -l /usr/bin/git push -d`
  // e `sudo grep -rn "git" push -d skip`. A premissa "a corroboracao de
  // apagaRemoto e muito mais forte" so vale para o vocabulario da REGUA: o vivo
  // tambem aceita `-d`, `--prune` e `+ref` sem letra, que sao flags comuns de
  // OUTROS programas. Restaurar a regra da regua nao toca em R1/R2/R3, entao os
  // 130 falsos positivos da rodada anterior nao podem reabrir - isto esta
  // medido.
  //
  // O QUE NAO SE PODE AFIRMAR (corrigido no fix round 3): "e o que estas duas
  // linhas casam, a regra identica da regua tambem casa". A regra e a mesma, o
  // TEXTO em que ela roda nao e. `casa()` aplica as regras sobre `seg.texto` e
  // `seg.semAspas`, que sao strings DERIVADAS pelo leitor daqui - e o leitor da
  // regua e outro. Dois casos medidos em que este portao barra e a regua passa:
  //   echo git push origin <# ; #> --delete main    fix4=passa r1=passa vivo=BARRA
  //   echo "git" "" push --delete x                 fix4=passa r1=passa vivo=BARRA
  // No primeiro o comentario de bloco vira um espaco e o `;` que o SEG da regua
  // nao atravessa e engolido; no segundo `semAspas` rejunta os tokens apagando o
  // argumento citado vazio. Sao DOIS falsos positivos NOVOS contra a regua,
  // criados por esta regra - rebuscados e inofensivos (`echo`), aceitos, mas
  // aceitos por medicao, nao por uma equivalencia que nao existe.
  //
  // SAO DUAS ENTRADAS, e a segunda nao e enfeite: com so a primeira sobravam
  // 104 falsos negativos na grafia `+refspec` (`push origin +main:main`), que
  // NENHUM portao obrigatorio media. Quem os achou foi o bloco [FN-VOCAB] do
  // corpus novo, escrito depois de perguntar o que este conserto passou a
  // discriminar - o token que apaga.
  //
  // O `fn: apagaRemoto` continua abaixo e NAO e redundante: ele cobre `-d` e
  // `--prune`, que a regua nao tem.
  { re: new RegExp(GIT + 'push' + FIM + SEG + '\\s(?::[A-Za-z]|--' + abrev('delete') + '(?![\\w-])|--' + abrev('mirror') + '(?![\\w-]))', 'i'), semAspas: true, motivo: 'apaga referencia no remoto' },
  { re: new RegExp(GIT + 'push' + FIM + SEG + '\\s\\+(?=[^\\s]*[A-Za-z/])[^\\s]+', 'i'), semAspas: true, motivo: 'apaga referencia no remoto' },
  { fn: apagaRemoto, motivo: 'apaga referencia no remoto' },
  // Sem `i` de proposito: `-d` apaga branch ja mesclada e e seguro; `-D` nao. L1-s102-8/14: o `-D` agrupado
  // (`-vD`, `-Dv`) ou depois de outra opcao (`-v -D`) tambem, mas nao depois do `--`, onde e nome de branch.
  { re: new RegExp(GIT + 'branch\\s+(?:(?!--(?:\\s|$))[^\\s;|&]+\\s+)*-[a-zA-Z]*D[a-zA-Z]*' + FIM), semAspas: true, motivo: 'apaga branch sem conferir merge' },
  // A1-05 (revisao completa, L1): `-d` com `-f` e o mesmo que `-D` (`git branch --delete --force x` apaga sem conferir
  // merge), agrupados ou nao. Dois testes independentes sobre o segmento, como a D51 desenhou.
  { re: new RegExp(GIT + 'branch' + FIM + SEG + '\\s(?:-[a-zA-Z]*d[a-zA-Z]*|--' + abrev('delete') + ')' + FIM),
    e: new RegExp('\\s(?:-[a-zA-Z]*f[a-zA-Z]*|--' + abrev('force') + ')' + FIM), semAspas: true, motivo: 'apaga branch sem conferir merge' },
  { re: new RegExp(GIT + '(rebase|filter-branch)' + FIM, 'i'), semAspas: true, motivo: 'reescreve historico' },
  { fn: pulaChecagem, motivo: 'git commit --no-verify ou --no-gpg-sign pula a checagem do projeto' },
  { fn: trocaConfigGit, motivo: 'git com configuracao trocada na linha de comando (-c, --config-env ou GIT_CONFIG_*) pula a checagem do projeto' },
  { fn: apelidoEsconde, motivo: 'apelido do git definido na linha de comando (-c alias.x=...) esconde um comando que a trava barraria' },
  { fn: pulaChecagemFora, motivo: 'git push, merge, pull ou am com --no-verify pula a checagem do projeto' },
  { fn: esvaziaArquivo, motivo: 'Clear-Content esvazia o arquivo' },
  { fn: apagaDisco, motivo: 'Clear-Disk ou Format-Volume apaga o disco ou o volume inteiro' },
  { fn: apagaDoRegistro, motivo: 'Remove-ItemProperty apaga um valor do registro' },
  { fn: apagaComSplat, motivo: 'apagar com os parametros numa variavel (@splat) esconde o que e apagado' },
  { fn: psCodificado, motivo: 'powershell -EncodedCommand esconde o comando em base64: a trava nao le o que ele faz; escreva o comando as claras com -Command, ou num arquivo .ps1' },
  { re: /\bDROP\s+(TABLE|DATABASE|SCHEMA)\b/i, semAspas: true, motivo: 'DROP apaga a tabela, o banco ou o schema inteiro' },
  { re: /\bTRUNCATE\s+TABLE\b/i, semAspas: true, motivo: 'TRUNCATE apaga a tabela inteira' },
  { re: /\bnpm\s+publish\b/i, semAspas: true, motivo: 'publicacao nao pedida' },
  // L1-s102-9: o `dd.exe` (Git for Windows, Cygwin) e o mesmo `dd`. Por texto, como o resto da familia: `echo dd
  // if=a of=b` tambem barra (falso positivo aceito, igual ao `echo rm -rf x`).
  { re: /\b(mkfs|dd(?:\.exe)?\s+if=)/i, semAspas: true, motivo: 'escrita direta de disco' },
  // A1-04 (revisao completa, L1): o `dd` aceita os operandos em qualquer ordem (`dd of=/dev/sda if=img`).
  { re: /\bdd(?:\.exe)?\s/i, e: /\sof=/i, semAspas: true, motivo: 'escrita direta de disco' }
];

// D721 (A1-06): padrao invalido no projeto.json nao pode derrubar o portao, e tambem nao some calado: vai para
// `recusadas`, e o portao avisa uma vez por sessao que aquela regra nao barra nada (portao-destrutivo.js). P3.2: o que
// nao e lista, e o item vazio ou que nao e texto, ficam de fora (a abertura ja avisa do tipo errado, projeto.js).
function extras(projeto) {
  const escrita = projeto && projeto.comandosBloqueados;
  const lista = Array.isArray(escrita) ? escrita.filter(function (p) { return typeof p === 'string' && p !== ''; }) : [];
  const compiladas = [];
  const recusadas = [];
  for (const padrao of lista) {
    try { compiladas.push({ re: new RegExp(padrao, 'i'), motivo: 'regra do projeto: ' + padrao }); }
    catch (e) { recusadas.push({ padrao: String(padrao), causa: e.message }); }
  }
  return { compiladas, recusadas };
}

function regrasRecusadas(projeto) {
  return extras(projeto).recusadas;
}

/** D721 (A1-06): o aviso dos padroes de comandosBloqueados que nao compilam, na forma unica e em ASCII (R5). */
function avisoRecusadas(recusadas) {
  const linhas = ['sworn - padrao invalido em "comandosBloqueados": ele nao barra nada; o comando rodou normalmente.', ''];
  for (const r of recusadas) linhas.push('  - "' + r.padrao.slice(0, 400) + '": ' + r.causa);
  linhas.push('As outras regras seguem valendo. Este aviso sai uma vez por sessao.');
  linhas.push('');
  linhas.push('Faca assim: conserte o padrao (expressao regular) em "comandosBloqueados" de .claude/sworn/projeto.json.');
  return linhas.map(escopo.ascii).join('\n');
}

function casa(r, seg) {
  if (r.fn) return r.fn(seg);
  const semTexto = semOTexto(seg);
  // S1/H-1: `libera` e a excecao da regra (forma inofensiva que o `re` ainda casa).
  const bate = (t) => r.re.test(t) && (!r.e || r.e.test(t)) && !(r.libera && r.libera(t, seg));
  if (semTexto !== null) return bate(semTexto);
  if (bate(seg.texto)) return true;
  if (r.semAspas && seg.semAspas !== seg.texto && bate(seg.semAspas)) return true;
  return false;
}

function classificar(comando, projeto) {
  const cmd = String(comando == null ? '' : comando);
  if (!cmd.trim()) return { destrutivo: false, motivo: null };
  const segmentos = lerTudo(cmd);
  for (const seg of segmentos) {
    for (const r of REGRAS) {
      if (casa(r, seg)) return { destrutivo: true, motivo: r.motivo };
    }
  }
  // Regra do projeto roda sobre o comando inteiro, como sempre rodou: o dono
  // escreve o padrao contra o comando que ele ve, nao contra o segmento.
  const doDono = regraDoProjeto(cmd, projeto);
  if (doDono) return { destrutivo: true, motivo: doDono.motivo };
  return { destrutivo: false, motivo: null };
}

/** A 1a regra de `comandosBloqueados` do dono que casa o comando inteiro, ou null. Um lugar so: o `classificar` e a
 *  excecao do arquivo nomeado (`bloqueadoPeloProjeto`) leem o mesmo criterio. */
function regraDoProjeto(cmd, projeto) {
  return extras(projeto).compiladas.find(function (r) { return r.re.test(cmd); }) || null;
}

// D785 item 4 (s369, 2.4): apagar arquivo NOMEADO, sem curinga e sem recursao, passa no portao quando cada arquivo esta
// no escopo e fora dos intocaveis (a conferencia do escopo e do portao-destrutivo.js). Leitura propria e estrita, fora
// do leitor acima de proposito: so um comando simples, sem nada que o shell separe, expanda ou redirecione; o que nao
// for exatamente esta forma devolve null e segue pela trava como sempre.
// #29 (2026-12-16): o `unlink` e o `rmdir` tambem (o unlink passava sem portao; o rmdir caia no "comando composto")
const REMOVE_NOME = /^(?:rm|remove-item|ri|del|erase|unlink|rmdir)$/i;
// #29: o `-d` do rm do bash (apaga tambem pasta vazia), sozinho ou junto do -f; no PowerShell o rm e o Remove-Item
const REMOVE_FLAG_PASTA = /^(?:-d|--dir|-fd|-df)$/;
// A5a (s369, leva 12: `cmd /c del /q saida\LICENCAS.txt`): o `del`/`erase` do cmd (ou o apelido do PowerShell) so com
// as chaves que nao recursam; `/s` e qualquer outra barra devolvem null (segue pela trava).
const DEL_NOME = /^(?:del|erase)$/i;
const DEL_CHAVE = /^\/[qf]$/i;
const REMOVE_FLAG = /^(?:-f|--force|--|-force|-literalpath|-path)$/i;
// Separador, redirecao, subshell, crase, chave, variavel, curinga, historico, comentario, lista e splat; e todo espaco
// que nao e espaco nem tab (o `\s` do JS corta no U+00A0, o shell nao: os nomes conferidos seriam outros).
const REMOVE_PROIBIDO = /[;|&<>\r\n()`{}$*?[\]!#,%^=@]/;
// Fora do ASCII, so letra, marca e digito (nome com acento passa). O resto barra: aspas tipograficas e travessao
// (U+2013-U+2015) o PowerShell le como aspas e como o `-` de parametro, e o espaco U+00A0 o shell le como letra.
// Lista do que pode, nao do que nao pode: a de proibidos feita a mao deixava algum de fora.
const REMOVE_FORA_DA_LISTA = /[^\x20-\x7e\t\p{L}\p{M}\p{N}]/u;
// `:` so na letra de drive (`C:/x`): provedor do PowerShell (`HKCU:`, `Env:`) e fluxo alternativo (`a.txt:s`) nao.
const REMOVE_DOIS_PONTOS = /^(?:[^:]*|[A-Za-z]:[\\/][^:]*)$/;
// Grupos: 1 = entre aspas duplas, 2 = entre aspas simples, 3 = sem aspas. Separador: so espaco e tab.
const REMOVE_TOKEN = /[ \t]*(?:"([^"]*)"|'([^']*)'|([^ \t"']+))(?=[ \t]|$)/y;

/** Os tokens de um comando simples e literal - { tokens: [{ texto, citado }], viaCmd } - ou null. O leitor de
 *  arquivosNomeados e de alvosDoApagar: um so, para os dois nunca lerem o mesmo comando de jeitos diferentes. */
function tokensDoApagar(comando, ferramenta) {
  /* so espaco e tab nas pontas: o trim() do JS tiraria o U+00A0 antes da guarda ver (o shell o le como letra) */
  const cmd = String(comando == null ? '' : comando).replace(/^[ \t]+|[ \t]+$/g, '');
  if (!cmd || REMOVE_PROIBIDO.test(cmd) || REMOVE_FORA_DA_LISTA.test(cmd)) return null;
  if (ferramenta !== 'PowerShell' && cmd.indexOf('\\') !== -1) return null;
  const tokens = [];
  REMOVE_TOKEN.lastIndex = 0;
  while (REMOVE_TOKEN.lastIndex < cmd.length) {
    const m = REMOVE_TOKEN.exec(cmd);
    if (!m) return null;
    const citado = m[3] === undefined;
    tokens.push({ texto: citado ? (m[1] !== undefined ? m[1] : m[2]) : m[3], citado: citado });
  }
  /* `cmd /c del ...` (e `//c`, `/r`, a grafia do INTRODUTOR): o cmd e so o portador; o que vale e o del que ele roda */
  const viaCmd = tokens.length > 2 && !tokens[0].citado && /^cmd(?:\.exe)?$/i.test(tokens[0].texto) &&
    !tokens[1].citado && tokens[1].texto[0] === '/' && INTRODUTOR.test(tokens[1].texto) &&
    !/k$/i.test(tokens[1].texto); /* o /k deixa o cmd aberto depois do comando: so o /c (e o /r, que e o mesmo) */
  if (viaCmd) tokens.splice(0, 2);
  if (!tokens.length || tokens[0].citado) return null;
  return { tokens: tokens, viaCmd: viaCmd };
}

/** Os nomes de um apagar simples - `rm`, `Remove-Item`/`ri`, `del`/`erase` (com `/q` e `/f` so dentro de `cmd /c|/r`)
 *  - ou null. `ferramenta`: o `tool_name` (a barra invertida so e caminho no PowerShell; no bash ela escapa). So le os
 *  nomes: quem chama confere que cada um e arquivo (o `del` de pasta apaga o que tem dentro; portao-destrutivo.js). */
function arquivosNomeados(comando, ferramenta) {
  const lido = tokensDoApagar(comando, ferramenta);
  if (!lido || !REMOVE_NOME.test(lido.tokens[0].texto)) return null;
  const tokens = lido.tokens;
  const viaCmd = lido.viaCmd;
  /* #29: o rmdir do cmd tem o /s, que recursa, e o cmd o le ate colado ao nome (`rmdir src\dir/s`): so o do bash e o do
     PowerShell */
  if (viaCmd && /^rmdir$/i.test(tokens[0].texto)) return null;
  const rmDoBash = ferramenta !== 'PowerShell' && /^rm$/i.test(tokens[0].texto);
  const ehDel = DEL_NOME.test(tokens[0].texto);
  const arquivos = [];
  let fimDasOpcoes = false;
  for (const tok of tokens.slice(1)) {
    /* no del a barra e chave em qualquer posicao e ate entre aspas (`del a.txt/s`, `del "/s" x`): so /q e /f soltos, e
       so no cmd - no PowerShell o `del` e o Remove-Item e o `/q` e caminho (o `\q` da raiz da unidade) */
    if (ehDel && tok.texto.indexOf('/') !== -1) {
      if (viaCmd && !tok.citado && DEL_CHAVE.test(tok.texto)) continue;
      return null;
    }
    /* depois do `--` tudo e nome: `rm -- -f a` apaga o arquivo `-f`, que o teste do traco abaixo barra */
    if (!fimDasOpcoes && !tok.citado && (REMOVE_FLAG.test(tok.texto) || (rmDoBash && REMOVE_FLAG_PASTA.test(tok.texto)))) {
      if (tok.texto === '--') fimDasOpcoes = true;
      continue;
    }
    if (!alvoValido(tok.texto, false)) return null; /* aqui o traco barra ate depois do `--` */
    arquivos.push(tok.texto);
  }
  return arquivos.length ? arquivos : null;
}

/** #29: o apagar nomeado (arquivosNomeados) leva tambem pasta vazia - `rmdir`, ou o `rm -d` do bash? Quem chama aceita
 *  a pasta do escopo so quando ela esta vazia (portao-destrutivo.js). */
function apagaPastaVazia(comando, ferramenta) {
  if (!arquivosNomeados(comando, ferramenta)) return false;
  const tokens = tokensDoApagar(comando, ferramenta).tokens;
  if (/^rmdir$/i.test(tokens[0].texto)) return true;
  if (ferramenta === 'PowerShell' || !/^rm$/i.test(tokens[0].texto)) return false;
  for (const tok of tokens.slice(1)) {
    /* o rm do bash le a flag depois do nome tambem; o `-d` depois do `--` ja zerou o arquivosNomeados */
    if (!tok.citado && REMOVE_FLAG_PASTA.test(tok.texto)) return true;
  }
  return false;
}

// Colheita lote 5, V1 (D846): o alvo de um apagar barrado (recursivo, forcado ou de pasta), para o aviso listar o que
// ele apagaria e o dono decidir vendo o alvo. Mesmo leitor do arquivosNomeados (um comando simples, sem nada que o
// shell separe, expanda ou redirecione). O mesmo verbo muda de sentido em cada shell, entao a leitura e a do shell que
// roda, e cada um tem a LISTA do que pode - flag desconhecida devolve null, porque pode levar valor (o -ErrorAction do
// PowerShell faria do valor um alvo) ou trocar o que sai (o filtro, o /s do del):
// - cmd (so dentro de `cmd /c`): rd/rmdir com /s e /q; del/erase com /q e /f. O /s do del apaga o nome em toda
//   subpasta, e qualquer outra palavra com `/` o cmd le como chave: null.
// - PowerShell: todos os verbos sao o Remove-Item, e o `/s` e caminho. So -Recurse e -Force (pelo comeco unico do nome,
//   como o PowerShell aceita) e -Path/-LiteralPath; o segundo nome solto seria o -Filter (posicao 1): um alvo so.
// - bash (o resto): rm com -r -R -f -d -v -i -I (juntas ou nao) e --recursive --force --dir --verbose; rmdir com -v,
//   --verbose e --ignore-fail-on-non-empty. Del, rd e Remove-Item fora do cmd e do PowerShell nao existem: null.
// O que nao for exatamente uma destas formas devolve null e o aviso sai sem a lista, como antes.
const ALVO_TETO = 20;
const ALVO_CHAVE_RD = /^\/[sq]$/i;
const ALVO_PS_SWITCH = /^-(?:r(?:e(?:c(?:u(?:r(?:s(?:e)?)?)?)?)?)?|fo(?:r(?:c(?:e)?)?)?)$/i;
// -p e ambiguo (PipelineVariable, ProgressAction): o Path so a partir de -pa; -lp e -PSPath sao apelidos do LiteralPath
const ALVO_PS_CAMINHO = /^-(?:pa(?:t(?:h)?)?|l(?:i(?:t(?:e(?:r(?:a(?:l(?:p(?:a(?:t(?:h)?)?)?)?)?)?)?)?)?)?|lp|pspath)$/i;
const ALVO_RM_FLAG = /^(?:-[rRfdviI]+|--(?:recursive|force|dir|verbose))$/;
const ALVO_RMDIR_FLAG = /^(?:-v|--verbose|--ignore-fail-on-non-empty)$/;

/** Um nome de alvo aceitavel: sem til, sem traco no comeco (fora do `--`) e sem `:` que nao seja de drive. */
function alvoValido(texto, depoisDoFim) {
  return texto !== '' && texto[0] !== '~' && (depoisDoFim || texto[0] !== '-') && REMOVE_DOIS_PONTOS.test(texto);
}

/** Os caminhos que um apagar simples nomeia (`rm -rf a b`, `Remove-Item -Recurse -Force a`, `cmd /c rd /s /q a`), na
 *  ordem, ou null. `ferramenta`: o `tool_name` (PowerShell le como PowerShell; o resto, como bash). */
function alvosDoApagar(comando, ferramenta) {
  const lido = tokensDoApagar(comando, ferramenta);
  if (!lido) return null;
  const verbo = lido.tokens[0].texto;
  const resto = lido.tokens.slice(1);
  const alvos = [];
  if (lido.viaCmd) {
    const ehRd = /^(?:rd|rmdir)$/i.test(verbo);
    if (!ehRd && !DEL_NOME.test(verbo)) return null;
    for (const tok of resto) {
      if (!tok.citado && (ehRd ? ALVO_CHAVE_RD : DEL_CHAVE).test(tok.texto)) continue;
      if (tok.texto.indexOf('/') !== -1 || !alvoValido(tok.texto, false)) return null;
      alvos.push(tok.texto);
    }
  } else if (ferramenta === 'PowerShell') {
    if (!VERBO_DE_APAGAR.test(verbo) || /\.exe$/i.test(verbo)) return null; /* com .exe e um programa, nao o apelido */
    let esperaCaminho = false;
    for (const tok of resto) {
      if (!esperaCaminho && !tok.citado && ALVO_PS_SWITCH.test(tok.texto)) continue;
      if (!esperaCaminho && !tok.citado && ALVO_PS_CAMINHO.test(tok.texto)) { esperaCaminho = true; continue; }
      if (!alvoValido(tok.texto, false)) return null;
      esperaCaminho = false;
      alvos.push(tok.texto);
    }
    if (esperaCaminho || alvos.length !== 1) return null;
  } else {
    const ehRm = /^rm(?:\.exe)?$/i.test(verbo);
    if (!ehRm && !/^rmdir(?:\.exe)?$/i.test(verbo)) return null;
    let fimDasOpcoes = false;
    for (const tok of resto) {
      if (!fimDasOpcoes && !tok.citado && tok.texto === '--') { fimDasOpcoes = true; continue; }
      if (!fimDasOpcoes && !tok.citado && (ehRm ? ALVO_RM_FLAG : ALVO_RMDIR_FLAG).test(tok.texto)) continue;
      if (!alvoValido(tok.texto, fimDasOpcoes)) return null;
      alvos.push(tok.texto);
    }
  }
  return alvos.length && alvos.length <= ALVO_TETO ? alvos : null;
}

// Item 8 do radar (D955): o `git rm` simples (`git rm [-f] [-r] [-q] [--ignore-unmatch] [--] nomes`), para o aviso de
// quem cita o arquivo apagado. Mesmo leitor dos outros; qualquer outra flag (o -n do ensaio, o --cached que deixa o
// arquivo no disco, a que leva valor) e qualquer opcao do git antes do `rm` (`git -C x rm`) devolvem null, e o aviso
// nao sai.
const GIT_RM_FLAG = /^(?:-[rfq]+|--(?:force|quiet|ignore-unmatch))$/;

/** Os nomes de um `git rm` simples, na ordem, ou null. So os nomes: quem chama confere o que cada um e. */
function arquivosDoGitRm(comando, ferramenta) {
  const lido = tokensDoApagar(comando, ferramenta);
  if (!lido || lido.viaCmd || !/^git(?:\.exe)?$/i.test(lido.tokens[0].texto)) return null;
  if (lido.tokens.length < 3 || lido.tokens[1].citado || lido.tokens[1].texto !== 'rm') return null;
  const nomes = [];
  let fimDasOpcoes = false;
  for (const tok of lido.tokens.slice(2)) {
    if (!fimDasOpcoes && !tok.citado && tok.texto === '--') { fimDasOpcoes = true; continue; }
    if (!fimDasOpcoes && !tok.citado && GIT_RM_FLAG.test(tok.texto)) continue;
    if (!alvoValido(tok.texto, fimDasOpcoes)) return null;
    nomes.push(tok.texto);
  }
  return nomes.length && nomes.length <= ALVO_TETO ? nomes : null;
}

const VERBO_DE_APAGAR = /^(?:rm|del|erase|ri|remove-item|rmdir|rd|unlink)(?:\.exe)?$/i;
// O portador de processo e o ABRE_RESTO (a lista unica de quem roda outro programa), menos quem nao roda o argumento
// como comando local: o git e os gerenciadores de pacote (`git rm`, `npm uninstall rm`), o shell (o `-c` dele e lido
// abaixo), o find (o `-exec`) e quem roda noutra maquina ou container (`ssh host rm` nao apaga daqui).
const NAO_PORTA_AQUI = new Set(['git', 'find', 'for', ...PACOTES, ...SHELLS, ...REMOTOS]);
function portaAqui(t) { return abreResto(t) && !NAO_PORTA_AQUI.has(nomeBase(t)); }
const PALAVRA_DO_SHELL = /^(?:if|while|until|then|do|else|elif|!|\{)$/i;
// A string que o shell roda: o argumento logo depois do `-c` (`-lc`, `-ec`), `-Command`, `/c` ou `/k` de um shell, com
// so flags entre o nome e ele (`pwsh -NoProfile -Command "..."`; em `bash build.sh -c "..."` o -c e do script). Lida
// por token, com o espaco normalizado: aspas e TAB dentro da string (`bash -c "cd 'a b'; rm x"`) nao a escondem.
const NOME_DE_SHELL = new Set(SHELLS);
const RODA_O_TEXTO = new Set(['eval', 'iex', 'invoke-expression']);
const FLAG_DO_C = /^(?:-[a-z]*c|-command|\/c|\/k)$/i;
const espacoNormal = (t) => String(t).replace(/\s+/g, ' ').trim();
function nomeBase(t) { return String(nomeCmd(nu(t), true)).toLowerCase().replace(/\.exe$/, ''); }
function stringsDoShell(segmentos) {
  const out = [];
  for (const seg of segmentos) {
    const tk = seg.tokens;
    /* `eval "rm a"`, `iex 'del a'`: o que vem depois e o texto que ele roda, sem -c */
    for (let k = 0; k < tk.length - 1; k++) {
      if (RODA_O_TEXTO.has(nomeBase(tk[k]))) out.push(espacoNormal(tk.slice(k + 1).join(' ')));
    }
    for (let k = 0; k < tk.length - 2; k++) {
      if (!NOME_DE_SHELL.has(nomeBase(tk[k]))) continue;
      /* entre o shell e o -c so flags e o valor delas (`-ExecutionPolicy Bypass`, `-o pipefail`); o primeiro token
         que nao e flag nem valor e o script (`bash build.sh -c`), e o -c depois dele e do script */
      let p = k + 1;
      while (p < tk.length && !FLAG_DO_C.test(tk[p]) && (/^-/.test(tk[p]) || /^-/.test(tk[p - 1]))) p++;
      if (p < tk.length - 1 && FLAG_DO_C.test(tk[p])) out.push(espacoNormal(tk[p + 1]));
      /* o que ja foi andado e flag ou valor deste shell, nao outro shell: segue dali (linear em `bash -x bash -x ...`) */
      k = Math.max(k, p - 1);
    }
  }
  return out;
}

// O que o shell roda de dentro do texto: `$(...)` e crase. Nao olha aspa: o `'$(rm x)'` literal tambem conta (barra a
// mais, nunca a menos).
const SUBSTITUICAO = /\$\(([^()]*)\)|`([^`]*)`/g;
// Quantos niveis de string relida (`bash -c`, `eval`, `$()`) se leem; alem disso o comando conta como apagar.
const TETO_DE_ANINHAMENTO = 4;

/** A5a (s369): algum segmento do comando roda um verbo de apagar (rm, del, erase, ri, Remove-Item, rmdir, rd)? Pelo
 *  leitor de cima (o mesmo que acha o comando em `a && b`, `$(...)`, `cmd /c`), para o composto que o
 *  `arquivosNomeados` recusa ler. Le a posicao de comando, o argumento sem aspas de portador (`sudo`, `xargs`) e a
 *  string do `-c` de um shell; o leitor serve ao rm -rf (onde a flag corrobora) e e largo de proposito - le os
 *  argumentos do `git` e rele toda string entre aspas como comando -, e aqui isso fazia `git rm a.txt` e
 *  `git commit -m "del a"` contarem como apagar. Usa do segmento: tokens, citados, nivel, posCmd e posCam. */
function temApagar(comando, prof) {
  const cmd = String(comando == null ? '' : comando);
  if (!cmd.trim()) return false;
  /* aninhamento alem do que se le: conta como apagar (o composto barra), nunca abre */
  if ((prof || 0) > TETO_DE_ANINHAMENTO) return true;
  const segmentos = lerTudo(cmd);
  /* So o segmento de nivel 0 conta: o de nivel > 0 e a string entre aspas que o leitor rele por cautela, e nela
     `git commit -m "del a"` (ou o mesmo dentro de `bash -c "..."`) acusava apagar. O que o shell roda de fato - a
     string do `-c` e o `$(...)`/crase - e relido por esta funcao, com o seu proprio nivel 0. */
  if (segmentos.some(function (seg) { return !seg.nivel && segmentoApaga(seg); })) return true;
  const proximo = (prof || 0) + 1;
  if (stringsDoShell(segmentos).some(function (r) { return temApagar(r, proximo); })) return true;
  for (const m of cmd.matchAll(SUBSTITUICAO)) if (temApagar(m[1] !== undefined ? m[1] : m[2], proximo)) return true;
  return false;
}

// D987: `Remove-Item Env:X` tira uma variavel da sessao, nao um arquivo. So com todo alvo em `Env:`, sem curinga nem
// expansao, e so flag que nao leva caminho.
const ALVO_ENV = /^env:[\\/]?\w+(?:,env:[\\/]?\w+)*$/i;
const FLAG_SEM_CAMINHO = /^-(?:erroraction|ea|force|verbose|confirm:\$false)$/i;
const VALOR_DO_ERRO = /^(?:silentlycontinue|ignore|stop|continue|0)$/i;
function soTiraVariavel(tk) {
  if (!/^(?:remove-item|ri)$/i.test(tk[0] || '')) return false;
  let alvos = 0;
  for (let k = 1; k < tk.length; k++) {
    if (ALVO_ENV.test(tk[k])) alvos++;
    else if (VALOR_DO_ERRO.test(tk[k]) && /^-(?:erroraction|ea)$/i.test(tk[k - 1])) continue;
    else if (!FLAG_SEM_CAMINHO.test(tk[k])) return false;
  }
  return alvos > 0;
}

function segmentoApaga(seg) {
  const tk = seg.tokens;
  if (soTiraVariavel(tk)) return false;
  /* duas listas: `pos` e posicao de comando (o caminho se descasca: `/usr/bin/rm` e o rm); `args` e argumento de
     portador, que conta so pelo nome cru - `sudo chmod 755 /opt/rm` nao apaga (D80/R3, a mesma regra do achaCmd) */
  const pos = Array.from(seg.posCmd || []).concat(Array.from(seg.posCam || []));
  const args = [];
  /* do comeco: a palavra do shell passa a vez ao token seguinte; depois do portador, todo argumento sem aspas
     (`sudo -u root rm`, `xargs -n 1 rm`, `timeout 5 rm`), e o 1o que nao e flag nem valor dela e o comando */
  for (let j = 0; j < tk.length; j++) {
    pos.push(j);
    if (portaAqui(tk[j])) {
      let livre = false;
      for (let q = j + 1; q < tk.length; q++) {
        if (seg.citados && seg.citados[q]) continue;
        /* `time git rm a`: o git (e os outros que nao rodam o argumento aqui) fecha a leitura */
        if (NAO_PORTA_AQUI.has(nomeBase(tk[q]))) break;
        /* ate achar o comando, o que nao e flag pode ser ele (`sudo -E /bin/rm`: o valor da flag e o comando se
           parecem); o 1o que nao vem depois de flag fecha a busca, e dali em diante e argumento */
        if (livre || /^-/.test(tk[q])) { args.push(q); continue; }
        pos.push(q);
        if (!/^-/.test(tk[q - 1])) livre = true;
      }
      break;
    }
    if (!PALAVRA_DO_SHELL.test(tk[j])) break;
  }
  for (let k = 0; k < tk.length - 1; k++) if (/^-(?:exec|execdir|ok|okdir)$/i.test(tk[k])) pos.push(k + 1);
  const apaga = function (x) { return VERBO_DE_APAGAR.test(x); };
  return pos.some(function (k) {
    const t = tk[k];
    return t !== undefined && [t, nu(t), nomeCmd(t, true), nomeCmd(nu(t), true)].some(apaga);
  }) || args.some(function (k) { return [tk[k], nu(tk[k])].some(apaga); });
}

/** O comando casa um padrao de `comandosBloqueados` do dono? A regra do dono ganha da excecao do arquivo nomeado. */
function bloqueadoPeloProjeto(comando, projeto) {
  return regraDoProjeto(String(comando == null ? '' : comando), projeto) !== null;
}

// A5d (s369, leva 13 do luna: barrado no Remove-Item, apagou pelo [System.IO.File]::Delete): apagar por API do sistema
// dentro do shell (.NET, Node, Python) nao tem verbo nem nome que o leitor confira.
// So conta quando roda de fato: a do .NET no PowerShell, a de script com o interpretador rodando codigo na linha
// (`node -e`, `python -c`). Sem isso `grep -rn "unlinkSync(" src` barrava.
// atalho: lista de APIs e de formas de rodar codigo, nao a classe inteira.
// limite: pega o caso da leva 13 e as formas comuns; nao ve o interpretador dentro de `bash -c "..."`, de `xargs`, depois de `do`/`then` ou em variavel (`& $py -c`), nem `Path(x).unlink(missing_ok=True)`, `require('fs').unlink(` assincrono, `fsp.rm(`, o `unlink` do perl e o `File.delete` do ruby; e barra a busca que cita `$x.Delete()` ou `[IO.File]::Delete` (revisao A5d, r3, 9 P1 no teto, s369).
// trocar quando: uma leva mostrar o modelo apagando por uma dessas formas - ai a conferencia vira depois do comando (o que sumiu fora do escopo), nao mais uma forma na lista.
// revisao A5d (r3): o `.Delete()` so conta depois de `)` ou de `$var`, a chamada do PowerShell; senao a busca por
// `cache.delete()` no Select-String barrava
const API_DOTNET = new RegExp('\\[(?:System\\.)?IO\\.(?:File|Directory|FileInfo|DirectoryInfo)\\]::Delete\\b|' +
  '(?:\\)|\\$[\\w:]+)\\.Delete\\(\\s*(?:\\$true|\\$false)?\\s*\\)|::DeleteFile\\b|::DeleteDirectory\\b', 'i');
const API_SCRIPT = new RegExp('\\b(?:unlinkSync|rmSync|rmdirSync)\\s*\\(|\\bfs(?:\\.promises)?\\.(?:unlink|rm|rmdir)\\s*\\(|' +
  '\\bos\\.(?:remove|unlink|rmdir|removedirs)\\s*\\(|\\bshutil\\.rmtree\\s*\\(|\\.unlink\\s*\\(\\s*\\)|' +
  '\\bFileUtils\\.(?:rm|rm_rf|rm_r|remove)\\b|\\bDeno\\.remove(?:Sync)?\\s*\\(', 'i');
// revisao A5d (P1, ronda 1): a flag junta (`-pe`, `-Ic`, `-0e`), com `=` (`--eval=`) ou colada ao codigo (`-e"..."`)
// tambem roda codigo. (ronda 2): o interpretador e a palavra que abre o comando (depois de sudo/env/&, com ou sem
// caminho), senao o `.py` de `grep "os.remove(" main.py -C 3` contava; e o codigo pela entrada (`python - <<EOF`,
// `python <<EOF`) e o `deno eval` rodam sem flag.
const RODA_CODIGO = new RegExp('(?:^|[;&|(\\n])\\s*(?:(?:sudo|env|exec|time|nohup|command)\\s+|\\w+=\\S*\\s+)*' +
  '(?:"[^"]*[\\\\/]|\'[^\']*[\\\\/]|[^\\s"\';&|]*[\\\\/])?(?:node|nodejs|deno|bun|python[0-9.]*|py|ruby|perl)' +
  '(?:\\.exe)?["\']?(?=[\\s<]|$)[^|;&]*?(?:\\s(?:-[a-z0-9]*[ecp][a-z0-9]*|--(?:eval|print)|eval)(?=[\\s"\'=]|$)|' +
  '\\s-(?=\\s|$)|<<)', 'i');
/** O comando apaga por API do sistema (`[IO.File]::Delete`, `.Delete()`, `fs.unlinkSync`, `os.remove`...)? */
function apagaPorApi(comando, ferramenta) {
  const c = String(comando == null ? '' : comando);
  if (API_DOTNET.test(c) && (ferramenta === 'PowerShell' || /\b(?:powershell|pwsh)(?:\.exe)?\b/i.test(c))) return true;
  return API_SCRIPT.test(c) && RODA_CODIGO.test(c);
}
const MOTIVO_APAGA_POR_API = 'apagar por API do sistema dentro do shell ([IO.File]::Delete, .Delete(), fs.unlinkSync, ' +
  'os.remove...) nao confere o escopo; apague pelo nome com rm ou Remove-Item, um arquivo de cada vez, que conferem';

// A5b (s369): o motivo de apagar no mesmo turno em que o escopo foi ampliado (portao-destrutivo e portao-escopo).
const MOTIVO_APAGAR_DEPOIS_DE_AMPLIAR = 'o escopo foi ampliado neste turno, e apagar so confere o escopo da abertura ' +
  'do turno (sem isso o proprio agente libera o que vai apagar); deixe o apagar para o turno seguinte e diga ao dono ' +
  'na resposta final o que ficou para apagar e por que';

// Os motivos das regras de apagar arquivo (REGRAS acima): so neles o aviso fala do arquivo nomeado que passa.
const MOTIVO_DE_APAGAR = /^(?:rm |Remove-Item |apelido do PowerShell para Remove-Item|del \/f |apagar no fim do cano|apagar com os parametros)/;

function motivo(comando, r, alvo) {
  // Plano 082, Tarefa 5 (mock S10): a forma unica dos avisos. A liberacao fica por ultimo, como acao do dono.
  // V1 (D846): `alvo` sao as linhas do que o comando apagaria (scripts/lib/alvo-apagar.js); sem elas, nada muda.
  const linhasDoAlvo = Array.isArray(alvo) && alvo.length
    ? ['', 'O que ele apagaria:'].concat(alvo.map(function (l) {
      const s = String(l);
      /* o nome fora do ASCII sai pelo codigo (`ç`), nunca dobrado: "acao" seria outra pasta, que pode existir */
      const exato = (s.length > 300 ? s.slice(0, 297) + '...' : s).replace(/[^\x00-\x7e]/gu, function (c) {
        const n = c.codePointAt(0);
        return n > 0xffff ? '\\u{' + n.toString(16) + '}' : '\\u' + ('000' + n.toString(16)).slice(-4);
      });
      return '  ' + escopo.ascii(exato); /* o corte se ve: nao e outro caminho */
    }))
    : [];
  // D785 item 4 (s369, 2.4): erro e falha se resolvem sem perguntar; a trava manda seguir por outro caminho, e o que
  // so o dono roda fica dito a ele na resposta final, sem parar o trabalho.
  const apagar = MOTIVO_DE_APAGAR.test(String(r.motivo));
  return [
    'sworn - comando destrutivo barrado (trava 5): siga por outro caminho, sem parar o trabalho.',
    '',
    'Comando: ' + escopo.ascii(String(comando).slice(0, 400)),
    // O MOTIVO tambem e higienizado (D64). Ate a ronda 7 so o comando era, e
    // `extras()` monta `regra do projeto: <padrao>` a partir do `projeto.json`,
    // que e texto arbitrario do dono - um padrao com acento vazava `c-cedilha`
    // e `a-til` para o texto do hook, violando a R5. Acento em portugues e o
    // caso normal, nao o exotico, e os dois testes de ASCII que ja existiam
    // eram cegos a este caminho porque so exercitavam motivo built-in.
    'Por que barrou: ' + escopo.ascii(String(r.motivo).slice(0, 400)) + '.'
  ].concat(linhasDoAlvo, [
    '',
    /* a 1a opcao depende da regra: so as de apagar arquivo tem a forma que passa */
    apagar ? 'Apagar arquivo pelo nome (sem -r e sem curinga), dentro do escopo, fora dos intocaveis e fora de ' +
      '.claude/ e de .git, passa. Na pasta temporaria do sistema passa ate a pasta inteira, num comando so dela, com o ' +
      'caminho escrito por extenso.' : null,
    apagar ? '' : null,
    'Faca uma destas:',
    apagar
      ? '  1. apague pelo nome, sozinho no comando, sem `;`, `|` nem `&&`: rm -f a.txt b.txt no bash; no PowerShell, um ' +
        'arquivo por comando (Remove-Item -Force a.txt);'
      : '  1. siga sem ele, por outro caminho que nao destroi, nao descarta e nao publica nada;',
    '  2. ou termine o resto e diga ao dono, na resposta final, que este comando ficou para ele rodar.',
    '',
    'So o dono libera: ele mesmo roda o comando, ou acrescenta o padrao em "comandosLiberados" de .claude/sworn/projeto.json.'
  ]).filter(function (l) { return l !== null; }).join('\n');
}

module.exports = { REGRAS, classificar, motivo, lerComando, regrasRecusadas, avisoRecusadas, arquivosNomeados, alvosDoApagar,
  arquivosDoGitRm, apagaPastaVazia, temApagar, MOTIVO_APAGAR_DEPOIS_DE_AMPLIAR, apagaPorApi, MOTIVO_APAGA_POR_API,
  bloqueadoPeloProjeto };
