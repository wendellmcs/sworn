'use strict';

/**
 * Plano 091 (#1, D558, D559): o portao do commit. Commit com arquivo de codigo mudado na sessao (Write/Edit, o
 * `arquivosTocados` do estado) que ainda difere do HEAD e nao tem revisao aprovada (`revisadosAprovados`, gravado pelo
 * apurar-ronda.js no "aprovado") e negado com a lista, a faixa de cada um (D485, a mesma do preparar-revisao.js) e a
 * ordem de rodar o /sworn:review. Texto (.md, .txt) fica fora, e o JS, TS, Apps Script, Python ou CSS que so mudou
 * comentario ou espaco tambem (H1-custo, so-comentario.js). A saida de emergencia e visivel: a marca
 * "# sworn: sem-revisao" no comando, so depois do sim do dono. Texto do motivo em ASCII (D532), o do mock.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const git = require('./git.js');
// O veredito.js e o briefing.js sao tardios: este modulo entra em todo comando de shell, e eles so servem ao commit.

const MAX_CITADOS = 5;
const MARCA = '# sworn: sem-revisao';

/*
 * A2-10/A2-20 (H1): o comando se le pelo leitor de shell do estilo-shell.js (aspas, escape, heredoc, continuacao de
 * linha e o de dentro de bash -c, eval, cmd /c e powershell -Command), e nao mais por regex sobre o texto com as aspas
 * mascaradas. O idioma vem da ferramenta: 'PowerShell' le como PowerShell (`-C "C:\x\"` fecha a aspa, L2-s103-08),
 * 'Bash' como bash; sem ferramenta, o ehCommit le dos dois jeitos e basta um achar o commit (o portao nao libera
 * por ter lido no idioma errado). Sem ferramenta, a marca sai da leitura do bash, e a pasta da primeira leitura que
 * acha a chamada (a do bash, se ela acha).
 * atalho: o apelido do git no arquivo de configuracao (`git ci`, alias.ci = commit) nao se le; o dado na linha (`git -c alias.ci=commit ci`) se le (#23).
 * limite: o commit por apelido do arquivo passa sem o portao.
 * trocar quando: um apelido de commit aparecer no uso real (ler `git config --get alias.<sub>` so para o subcomando que o git nao tem).
 */
const shell = require('./estilo-shell.js');

// As opcoes globais do git que levam o valor na palavra seguinte (`--git-dir X`); as outras, ou ficam sozinhas
// (--no-pager, -p), ou levam o valor colado (`--git-dir=X`).
const GLOBAL_COM_VALOR = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--super-prefix', '--config-env', '--attr-source']);
// Os subcomandos que os portoes procuram; o git ignora o apelido com nome de comando dele.
const PROCURADOS = new Set(['commit', 'add', 'push']);
// O repositorio apontado a mao (#125): a variavel antes do git, ou exportada para os comandos seguintes.
const APONTA_NA_FRENTE = /^GIT_(DIR|WORK_TREE)=([\s\S]*)$/;
const APONTA_NO_AMBIENTE = /^(?:\$\{?)?(?:env:[\\/]?)?GIT_(?:DIR|WORK_TREE)(?:[=}]|$)/i;
const EXPORTA = new Set(['export', 'declare', 'typeset', 'set-item', 'new-item', 'si', 'ni']);
// Os programas que trocam a pasta do shell; o PowerShell tem os dele (Set-Location e o apelido sl).
const TROCA_PASTA = new Set(['cd', 'pushd', 'chdir', 'set-location', 'sl', 'push-location']);
// o que roda texto no proprio shell: o cd de dentro dele vale para o que vem depois (no `bash -c`, nao)
const NO_MESMO_SHELL = new Set(['eval', 'iex', 'invoke-expression']);

/** As leituras do comando: [true] (PowerShell), [false] (bash) ou, sem ferramenta, as duas, a do bash primeiro. */
function idiomas(ferramenta) {
  if (ferramenta === 'PowerShell') return [true];
  if (ferramenta === 'Bash') return [false];
  return [false, true];
}

/**
 * As opcoes globais no comeco dos argumentos `a` de um git: { i, pastas, configs, gitDir, workTree }. `i` e a posicao do
 * subcomando (ou a.length, sem ele); `pastas`, os valores dos -C; `configs`, os dos -c (separado ou colado, `-cX`), na
 * ordem, e os do --config-env com o valor `$` (so o ambiente sabe); `gitDir` e `workTree`, os do --git-dir e do
 * --work-tree (o ultimo vale), ou null. O git nao abrevia opcao global, e ignora o `-c core.worktree` (conferido no 2.53).
 */
function opcoesDoGit(a) {
  const o = { i: 0, pastas: [], configs: [], gitDir: null, workTree: null };
  while (o.i < a.length && /^-/.test(a[o.i].t)) {
    const t = a[o.i].t;
    const seguinte = o.i + 1 < a.length ? a[o.i + 1].t : null;
    const colado = /^(--[a-z-]+)=([\s\S]*)$/.exec(t);
    const nome = colado ? colado[1] : t;
    const valor = colado ? colado[2] : seguinte;
    if (t === '-C' && seguinte !== null) o.pastas.push(seguinte);
    if (t === '-c') o.configs.push(seguinte === null ? '' : seguinte);
    else if (/^-c./.test(t)) o.configs.push(t.slice(2));
    else if (nome === '--config-env' && valor !== null) o.configs.push(valor.replace(/=[^=]*$/, '=$'));
    else if (nome === '--git-dir') o.gitDir = valor;
    else if (nome === '--work-tree') o.workTree = valor;
    o.i += GLOBAL_COM_VALOR.has(t) ? 2 : 1;
  }
  return o;
}

/**
 * Um comando simples que roda o git: { sub, args, pastas, gitDir, workTree, escondido, fala, incerto } (as pastas dos -C,
 * na ordem) ou null. O apelido dado na linha (`-c alias.ci="commit -a" ci`) sai trocado, seguindo a cadeia, como o git faz.
 * `escondido` (#23): pode rodar um commit que nao se le; `fala`: e o texto dele diz commit (ou e apelido de shell), entao
 * pode levar qualquer arquivo; `incerto`: nem o repositorio do commit se sabe.
 */
function lerGit(cmd) {
  const prog = shell.programa(cmd);
  if (!prog || prog.nome !== 'git') return null;
  const o = opcoesDoGit(prog.args);
  if (o.i >= prog.args.length) return null;
  const g = { sub: prog.args[o.i].t, args: prog.args.slice(o.i + 1), pastas: o.pastas, gitDir: o.gitDir, workTree: o.workTree,
    escondido: false, fala: false, incerto: false };
  for (const w of cmd.palavras.slice(0, -1 - prog.args.length)) {
    const m = APONTA_NA_FRENTE.exec(w.t);
    if (m && m[1] === 'DIR' && o.gitDir === null) g.gitDir = m[2];
    if (m && m[1] === 'WORK_TREE' && o.workTree === null) g.workTree = m[2];
  }
  const apelidos = new Map();
  for (const valor of o.configs) {
    const ap = /^alias\.([^=]+)=([\s\S]*)$/i.exec(valor);
    if (ap) apelidos.set(ap[1].toLowerCase(), ap[2]);
  }
  let palavra = prog.args[o.i];
  let texto = '';
  // apagar o apelido ja seguido corta o laco a=b, b=a
  for (let k = palavra.t.toLowerCase(); !PROCURADOS.has(palavra.t) && apelidos.has(k); k = palavra.t.toLowerCase()) {
    const ap = apelidos.get(k);
    apelidos.delete(k);
    texto += ' ' + ap;
    if (/^\s*!/.test(ap)) { g.escondido = true; break; }
    const dele = [].concat.apply([], shell.lerShell(ap, false).map(function (c) { return c.palavras; }));
    const i = opcoesDoGit(dele).i;
    if (i >= dele.length) break;
    palavra = dele[i];
    g.sub = palavra.t;
    g.args = dele.slice(i + 1).concat(g.args);
  }
  if (PROCURADOS.has(g.sub) && !g.escondido) return g;
  const falaNosArgs = falaCommit([palavra].concat(g.args).map(function (a) { return a.t; }).join(' '));
  const chaves = !palavra.q && CHAVES.test(palavra.t) && falaNosArgs;
  // a palavra incerta antes do commit (`git $OPCOES commit`) pode ser um -C
  if (INCERTA.test(palavra.t) || chaves) { g.escondido = true; g.incerto = falaNosArgs; }
  if (falaCommit(texto)) g.escondido = true;
  if (OUTRA_PASTA.test(texto)) g.incerto = true;
  g.fala = g.escondido && (falaNosArgs || texto !== '');
  return g;
}

// as variaveis que o proprio shell muda (no cd, no read sem nome, a cada comando): nunca se expandem
const DO_SHELL = new Set(['PWD', 'OLDPWD', 'REPLY', 'OPTARG', 'MAPFILE', '_']);
// o texto rodado como codigo (eval, iex) monta uma atribuicao que a linha nao mostra: em qualquer lugar, todas cruas
const RODA_TEXTO = /(?<![\w-])(?:eval|iex|invoke-expression)(?![\w-])/i;

// uma atribuicao literal do bash no comeco do texto, sozinha no comando dela (`W="/a";`, `W=/a &&`, `W=/a` e a linha)
const ATRIBUICAO = /^\s*([A-Za-z_]\w*)=(?:"([^"$`\\]+)"|'([^']+)'|([\w./:@%+,-]+))[ \t]*(?:;|&&|\r?\n)/;

/** Pendencia #32: o valor que a fila de atribuicoes literais do comeco do comando da a `nome`, ou null. */
function atribuidaNoComeco(comando, nome) {
  let resto = comando;
  for (let m = ATRIBUICAO.exec(resto); m; m = ATRIBUICAO.exec(resto)) {
    if (m[1] === nome) return m[2] || m[3] || m[4];
    resto = resto.slice(m[0].length);
  }
  return null;
}

/**
 * Pendencia #24 (s380): a variavel de ambiente da pasta (`$env:X` no PowerShell; `$X` e `${X}` no bash) pelo valor do
 * ambiente do gancho, que o Claude Code herda como o shell. Fica crua a que nao esta no ambiente (ou esta vazia), a
 * que o shell muda sozinho no cd (DO_SHELL), a de um comando que roda texto como codigo (RODA_TEXTO) e a que o comando pode
 * atribuir (o valor dela so o shell sabe): o nome aparece fora de uma leitura dele (`X=`, `for X in`, `read X`,
 * `Set-Item env:X`), ou o PowerShell faz `$env:X =`. Sem repositorio ali, o portao cobra todos, como antes.
 * Pendencia #32: a atribuida uma vez so, por literal, no comeco do comando (`W="/a"; git -C "$W" commit`), vale o
 * literal. So no bash e no primeiro nivel (`raiz`): o `bash -c` de dentro nao herda a variavel sem export.
 * limite: o `'$X'` entre aspas simples do bash e literal, e aqui se expande (pasta com `$` no nome nao se usa).
 */
function comAmbiente(p, ps, comando, raiz) {
  if (p.indexOf('$') === -1 || RODA_TEXTO.test(comando)) return p;
  const re = ps ? /\$\{?env:([A-Za-z_]\w*)\}?/gi : /\$\{([A-Za-z_]\w*)\}|\$([A-Za-z_]\w*)/g;
  // as aspas e o escape (\ no bash, ` no PowerShell) saem antes de contar: `X"Y"=` e `X\Y=` atribuem a XY
  const sem = comando.replace(ps ? /["'`]/g : /["'\\]/g, '');
  return p.replace(re, function (todo, comChave, semChave) {
    const nome = comChave || semChave;
    const f = ps ? 'gi' : 'g';
    // toda aparicao do nome contra so as leituras dele ($X, ${X}, $env:X): a sobra e uma atribuicao possivel
    const aparicoes = (sem.match(new RegExp('(?<!\\w)' + nome + '(?!\\w)', f)) || []).length;
    const leituras = (sem.match(new RegExp(ps ? '\\$\\{?env:' + nome + '(?!\\w)' : '\\$\\{?' + nome + '(?!\\w)', f)) || []).length;
    if (DO_SHELL.has(ps ? nome.toUpperCase() : nome)) return todo;
    const literal = !ps && raiz && aparicoes === leituras + 1 ? atribuidaNoComeco(comando, nome) : null;
    if (literal !== null) return literal;
    if (aparicoes > leituras ||
        (ps && new RegExp('\\$\\{?env:' + nome + '\\}?\\s*=', 'i').test(sem))) return todo;
    const v = process.env[nome];
    return typeof v === 'string' && v !== '' ? v : todo;
  });
}

/** A pasta `p` vista de `base` (null = a do shell): a absoluta fica, a relativa se junta a base. */
function juntar(base, p) {
  if (base === null || /^(?:[A-Za-z]:|[\\/~])/.test(p)) return p;
  return base.replace(/[\\/]+$/, '') + '/' + p;
}

/**
 * O alvo de um `cd`: a primeira palavra que nao e opcao (no PowerShell, tambem o valor de -Path/-LiteralPath); `-`
 * sozinho e a volta a pasta de antes, e fica '-'.
 */
function alvoDoCd(args, ps) {
  for (let i = 0; i < args.length; i++) {
    const t = args[i].t;
    if (t === '-') return '-';
    if (ps && /^-(?:literal)?path$/i.test(t)) return i + 1 < args.length ? args[i + 1].t : null;
    if (!/^-/.test(t) && t !== '') return t;
  }
  // sem pasta, o cd do bash vai para o HOME ('~', que fica sem expandir: o portao nao acha repositorio ali e cobra
  // os de todos); o Set-Location sozinho do PowerShell 5.1 nao muda a pasta
  return ps ? null : '~';
}

/**
 * A primeira chamada `git <sub>` do comando, lido no idioma `ps`, e a pasta onde ela roda: { sub, args, pastas, pasta }
 * ou null; com `todas`, todas vao para essa lista, e com `escondidos` tambem os commits que nao se leem (#23). A pasta e a do ultimo `cd` antes dela, com os `-C` dela por cima, na ordem (A2-01: o -C de outro git antes
 * nao conta; L2-s103-10: `-C a -C b` e a/b; L2-s103-09: `-C ""` nao muda a pasta, como no git); sem nenhum, null.
 * `cd -` volta: no bash, a pasta do cd anterior (dois `cd -` voltam ao ponto); no PowerShell, um passo atras na
 * historia (dois `cd -` voltam dois passos). Sem cd anterior no comando, a pasta de antes e a do shell (null).
 * O `popd` volta para a pasta de antes do `pushd`, e o cd de dentro de um `bash -c`, de `( )` ou de `$( )` (#37) acaba
 * com ele. limite: o shell guarda a pasta de antes entre comandos; aqui ela comeca na do shell a cada comando. O cd antes
 * de `&` ou de `|`, que o bash tambem roda a parte, vale como o de fora.
 */
function chamadaNoIdioma(comando, ps, sub, todas, escondidos) {
  // historia: as pastas de antes, a mais recente no fim (o bash so olha a ultima); pilha: a do pushd
  let s = { cd: null, historia: [], pilha: [] };
  const fora = []; // o estado de cada nivel de fora do comando de agora
  let abertos = []; // os niveis (bash -c, parenteses) em volta do comando de antes
  let mesmoShell = false; // o comando de antes roda o texto dele no proprio shell (eval)?
  const simples = shell.comandosSimples(comando, ps);
  let textoDeTudo = null;
  // as palavras dos comandos, sem os comentarios, montadas uma vez so
  const palavras = function () {
    if (textoDeTudo === null) textoDeTudo = simples.map(function (c) { return c.palavras.map(function (w) { return w.t; }).join(' '); }).join(' ');
    return textoDeTudo;
  };
  let apontado = false; // um comando de antes exportou o GIT_DIR ou o GIT_WORK_TREE
  let arvoreApontada = false; // e foi o GIT_WORK_TREE
  // o que a linha pos na variavel: o valor da palavra (`X='...'`), a lista do bash (`X=(...)`, comandos um nivel abaixo)
  // e, no PowerShell, o comando da atribuicao (`$X = '...'`), com os seguintes ate um git ou outra
  // atribuicao, quando o valor segue adiante (`@(...)`, `(...)`, a linha de baixo): ali o leitor nao diz onde fecha
  const valorPosto = function (nome) {
    const atribui = function (n) { return new RegExp('^(?:\\[[^=]*\\]\\s*)?\\$\\{?(?:\\w+:)?' + n + '\\}?\\s*\\+?=', 'i'); };
    const noPs = atribui(nome);
    const outra = atribui('\\w+');
    const noBash = new RegExp('^' + nome + '\\+?=');
    return simples.map(function (c, i) {
      const linha = function (x) { return x ? x.palavras.map(function (w) { return w.t; }).join(' ') : ''; };
      const ehGit = function (x) { const p = shell.programa(x); return !!p && p.nome === 'git'; };
      let v = linha(c);
      if (c.ps) {
        if (!noPs.test(v)) return '';
        if (/[=@\],+]$/.test(v)) for (let k = i + 1; simples[k] && !ehGit(simples[k]) && !outra.test(linha(simples[k])); k++) v += ' ' + linha(simples[k]);
        return v;
      }
      v = c.palavras.filter(function (w) { return noBash.test(w.t); }).map(function (w) { return w.t; }).join(' ');
      if (/=$/.test(v)) for (let k = i + 1; simples[k] && simples[k].niveis.length > c.niveis.length; k++) v += ' ' + linha(simples[k]);
      return v;
    }).join('\n');
  };
  // uma das variaveis que fazem de subcomando (`git $X`, `git $P $X`) recebeu na linha um valor com outra pasta?
  const trazPasta = function (g) {
    const textos = [g.sub].concat(g.args.map(function (w) { return w.t; }));
    // ate o subcomando: a opcao literal (`git $P --no-pager $X`) e o valor dela ficam no meio
    const fim = textos.findIndex(function (t, i) { return !/^[$-]/.test(t || '') && !GLOBAL_COM_VALOR.has(textos[i - 1]); });
    const nomes = (fim < 0 ? textos : textos.slice(0, fim)).join(' ').match(/\$\{?(?:(?:env|script|global|local):)?\w+/gi) || [];
    return nomes.some(function (n) { return /[=\s,](?:-C|--git-dir|--work-tree)(?=[\s=,]|$)/m.test(valorPosto(/\w+$/.exec(n)[0])); });
  };
  // o roteiro lido por `source` ou `.` muda variaveis sem o nome delas na linha: com ele, nenhuma se expande
  const leRoteiro = simples.some(function (c) { const p = shell.programa(c); return !!p && (p.nome === 'source' || p.nome === '.'); });
  let ordem = 0;
  for (const cmd of simples) {
    ordem++;
    while (fora.length && cmd.niveis[fora.length - 1] !== abertos[fora.length - 1]) s = fora.pop();
    for (const nivel of cmd.niveis.slice(fora.length)) {
      fora.push(s);
      // o ( ) herda a pilha do pushd; o bash -c comeca com ela vazia
      const subshell = typeof nivel === 'number';
      if (subshell || !mesmoShell) s = { cd: s.cd, historia: s.historia.slice(), pilha: subshell ? s.pilha.slice() : [] };
    }
    abertos = cmd.niveis;
    const prog = shell.programa(cmd);
    mesmoShell = !!prog && NO_MESMO_SHELL.has(prog.nome);
    if (apontaNoAmbiente(cmd, prog)) {
      apontado = true;
      if (cmd.palavras.some(function (w) { return /GIT_WORK_TREE/i.test(w.t); })) arvoreApontada = true;
    }
    if (!prog) continue;
    const noAmbiente = function (p) { return leRoteiro ? p : comAmbiente(p, cmd.ps, comando, !cmd.profundidade); };
    const empilha = prog.nome === 'pushd' || prog.nome === 'push-location';
    const desempilha = prog.nome === 'popd' || prog.nome === 'pop-location';
    if ((empilha || desempilha) && !cmd.ps && prog.args.some(function (a) { return /^[+-]./.test(a.t); })) {
      // `popd +1`, `pushd -n`: a pilha muda por numero, e ela nao se segue ('~' = nao se sabe, o portao cobra tudo)
      s.historia.push('~');
      s.cd = '~';
      s.pilha = s.pilha.map(function () { return '~'; });
      if (empilha) s.pilha.push('~'); // o `pushd -n /b` guarda mais uma
      continue;
    }
    if (desempilha) {
      if (s.pilha.length) { s.historia.push(s.cd); s.cd = s.pilha.pop(); }
      continue;
    }
    if (TROCA_PASTA.has(prog.nome)) {
      const alvo = alvoDoCd(prog.args, cmd.ps);
      const antes = s.cd;
      if (empilha && !prog.args.length) {
        // sem pasta: o bash troca com o topo da pilha; o PowerShell so empilha a de agora
        if (!cmd.ps && s.pilha.length) { s.historia.push(antes); s.cd = s.pilha.pop(); s.pilha.push(antes); }
        if (cmd.ps) s.pilha.push(antes);
        continue;
      }
      if (alvo === '-') {
        const volta = s.historia.length ? s.historia.pop() : null;
        if (!cmd.ps) s.historia.push(s.cd); // no bash, a de agora vira a de antes (OLDPWD)
        s.cd = volta;
      } else if (alvo !== null) { s.historia.push(s.cd); s.cd = juntar(s.cd, noAmbiente(alvo)); }
      if (empilha) s.pilha.push(antes);
      continue;
    }
    let g = lerGit(cmd);
    if (!g && escondidos) g = commitDeOutroPrograma(cmd, prog, palavras);
    if (!g || !(g.sub === sub && !g.escondido) && !(escondidos && g.escondido)) continue;
    let pasta = s.cd;
    for (const p of g.pastas) if (p !== '') pasta = juntar(pasta, noAmbiente(p));
    g.pasta = pasta;
    g.ordem = ordem; // a posicao na linha, para saber que add vem antes de que commit
    if (g.gitDir !== null) g.gitDir = noAmbiente(g.gitDir);
    if (g.workTree !== null) g.workTree = noAmbiente(g.workTree);
    if (apontado && g.gitDir === null || arvoreApontada && g.workTree === null || g.escondido && trazPasta(g)) g.incerto = true;
    if (!todas) return g;
    todas.push(g);
  }
  return null;
}

/** A primeira chamada `git <sub>` em alguma das leituras da `ferramenta` (a primeira leitura que acha), ou null. */
function chamadaGit(comando, ferramenta, sub) {
  if (typeof comando !== 'string' || !comando) return null;
  for (const ps of idiomas(ferramenta)) {
    const g = chamadaNoIdioma(comando, ps, sub);
    if (g) return g;
  }
  return null;
}

/** Todas as chamadas `git <sub>` do comando, cada uma com a pasta dela, na primeira leitura que acha alguma (#112). */
function chamadasGit(comando, ferramenta, sub) {
  const todas = [];
  if (typeof comando !== 'string' || !comando) return todas;
  for (const ps of idiomas(ferramenta)) {
    chamadaNoIdioma(comando, ps, sub, todas);
    if (todas.length) break;
  }
  return todas;
}

/*
 * Pendencia #23 (s380): o commit que o leitor nao ve sem rodar o shell. A palavra com variavel ou substituicao ($X,
 * ${X}, crase) pode ser qualquer coisa; a expansao de chaves ({a,b}) vira varias palavras; o apelido de shell dado na
 * linha (`-c alias.x='!...'`) roda o que quiser; o texto mandado por pipe a um shell que le a entrada roda. Na duvida,
 * conta como commit: o portao fica fechado, e o caminho que passa e o de sempre (a revisao ou a marca).
 * limite: o apelido do arquivo de configuracao (o atalho acima) e o `| iex` do PowerShell seguem sem leitura.
 */
const INCERTA = /[$`]/;
const CHAVES = /\{[^{},]*,[^{}]*\}/;
const SHELL_DA_ENTRADA = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh']);
// o texto que o leitor nao segue pode levar o commit a outro repositorio
const OUTRA_PASTA = /(?:^|[\s"'({;&|])(?:-C|cd|pushd)(?=[\s"',]|$)|--git-dir|--work-tree|GIT_(?:DIR|WORK_TREE)/;

/** A palavra `commit` sozinha dentro do texto (nao `commit-tree`, nem `recommit`). */
function falaCommit(t) { return /(?:^|[^\w-])commit(?:$|[^\w-])/i.test(t); }

/** O comando deixa o GIT_DIR ou o GIT_WORK_TREE no ambiente dos seguintes (ou do que ele roda: `GIT_DIR=x bash -c`)? */
function apontaNoAmbiente(cmd, prog) {
  if (!prog || prog.nome !== 'git') {
    const naFrente = prog ? cmd.palavras.slice(0, -1 - prog.args.length) : cmd.palavras;
    if (naFrente.some(function (w) { return APONTA_NA_FRENTE.test(w.t); })) return true;
  }
  if (!prog) return false;
  if (cmd.ps && APONTA_NO_AMBIENTE.test(prog.nome)) return true; // $env:GIT_DIR = 'x'
  return EXPORTA.has(prog.nome) && prog.args.some(function (a) { return APONTA_NO_AMBIENTE.test(a.t); });
}

/** O commit escondido (#23) de um programa que nao e o git: a chamada, com `escondido`, ou null. */
function commitDeOutroPrograma(cmd, prog, palavras) {
  if (prog.nome === 'git') return null;
  const achado = { sub: null, args: [], pastas: [], gitDir: null, workTree: null, escondido: true, fala: true, incerto: true };
  // o programa que so o shell sabe qual e (`$G commit`), com a palavra commit solta; a atribuicao do PowerShell
  // (`$m = git log --grep commit`) nao roda o `$m`
  if ((INCERTA.test(prog.nome) || CHAVES.test(prog.nome)) && !(prog.args.length && prog.args[0].t === '=') &&
      prog.args.some(function (a) { return !a.q && a.t.toLowerCase() === 'commit'; })) return achado;
  // `echo git commit | sh`: o shell so com opcoes (o -c traz o roteiro depois) e sem heredoc le a entrada
  if (!SHELL_DA_ENTRADA.has(prog.nome) || cmd.docs.length || !prog.args.every(function (a) { return /^-/.test(a.t); })) return null;
  // o pipe nao fica no leitor, entao vale qualquer comando da linha (na duvida, fechado)
  if (!/\bgit\b/i.test(palavras()) || !falaCommit(palavras())) return null;
  achado.incerto = OUTRA_PASTA.test(palavras());
  return achado;
}

/**
 * Todos os commits do comando (#125): os visiveis e os escondidos (#23), cada um com a pasta e o repositorio apontado
 * dele, na primeira leitura que acha algum.
 */
function commitsDoComando(comando, ferramenta) {
  const todos = [];
  if (typeof comando !== 'string' || !comando) return todos;
  for (const ps of idiomas(ferramenta)) {
    chamadaNoIdioma(comando, ps, 'commit', todos, true);
    if (todos.length) break;
  }
  return todos;
}

/**
 * O comando roda um `git commit`? Entre aspas, em heredoc ou em comentario nao conta; o escondido (#23) conta, e o
 * texto que vai por pipe a um shell conta por qualquer comando da linha que fale de git e de commit.
 */
function ehCommit(comando, ferramenta) { return commitsDoComando(comando, ferramenta).length > 0; }

/** Algum comentario do comando (do primeiro nivel, lido no idioma da ferramenta) tem a marca `re`? */
function temMarca(comando, ferramenta, re) {
  if (typeof comando !== 'string' || !comando) return false;
  const ps = idiomas(ferramenta)[0];
  return shell.lerShell(comando, ps).comentarios.some(function (c) { return re.test(c); });
}

/** A marca de commit sem revisao, num comentario do comando (entre aspas ou num heredoc nao vale). */
function semRevisao(comando, ferramenta) {
  return temMarca(comando, ferramenta, /^#\s*sworn:\s*sem-revisao\b/);
}

/**
 * A pasta onde o `git <sub>` roda (`sub` = 'commit' sem ele; o push.js passa 'push'): os -C dele sobre o ultimo cd
 * antes; sem nenhum, ou sem a chamada, null.
 */
function pastaDoComando(comando, ferramenta, sub) {
  const g = chamadaGit(comando, ferramenta, sub || 'commit');
  return g ? g.pasta : null;
}

/**
 * A `pasta` do comando (a do `pastaDoComando`) no disco, a partir do `cwd`; sem ela, o proprio `cwd`. H12d: o `/c/...`
 * do Git Bash e `C:/...` no projeto num disco do Windows; o path.resolve sozinho o leria como `C:\c\...`.
 * A pasta que so o shell sabe (`~`, `$X`, crase) vira `<cwd>/~`, que nao existe: com `..` ela cairia no proprio `cwd`.
 */
function pastaNoDisco(pasta, cwd) {
  if (!pasta) return cwd;
  return path.resolve(cwd, /^~/.test(pasta) || INCERTA.test(pasta) ? '~' : shell.caminhoDoShell(pasta, cwd));
}

/**
 * Defeito da s379: o commit num repositorio temporario (`T=$(mktemp -d); git -C "$T" commit`) caia no portao com os
 * arquivos do projeto, porque a pasta com variavel nao se resolvia e, sem a pasta, o portao segue fechado. True so na
 * forma estreita em que todo git do comando roda com certeza numa temporaria que o proprio comando cria, sem arquivo
 * tocado pela sessao: no bash, o comando abre com `T=$(mktemp -d)` (sem argumento de pasta: `-p .`, `--tmpdir=.` ou o
 * modelo sem `-t` a criam dentro do projeto) seguido de `&&` (com `;`, o mktemp que falha deixa o `$T` vazio, e o
 * `git -C ""` roda na pasta atual), e cada trecho depois, separado por `&&`, `||`, `;`, `|` ou quebra de linha, e um
 * `git -C "$T"` ou `git -C "$T/sub"` e, no resto (lido sem as aspas, que o shell tira), sem outro `-C`, `$`, crase,
 * parentese, chave, barra invertida, `&`, `!`, `--git-dir`, opcao longa que comece por `--se` (o `--separate-git-dir` e as
 * formas abreviadas dele), `--work-tree`, `core.worktree` ou `include`: um segundo
 * commit em outra pasta, a variavel reatribuida ou a subida por `..` ficam de fora. Qualquer outra forma, false: quem chama
 * segue com o portao fechado, como antes.
 */
function commitNaTemporariaNova(comando, ferramenta) {
  if (typeof comando !== 'string' || ferramenta === 'PowerShell') return false;
  const a = /^\s*([A-Za-z_]\w*)=\$\(\s*mktemp(?:\s+(?:-d|--directory|-q|--quiet))+\s*\)[ \t]*&&/.exec(comando);
  if (!a) return false;
  // o nome colado a outra letra (`$Tx`) cai sozinho: depois do uso vem `/`, `"` ou espaco
  const uso = '(?:\\$' + a[1] + '|\\$\\{' + a[1] + '\\})';
  // a subpasta: cada parte comeca sem ponto (nem `..`, nem `.git`)
  const sub = '(?:/[\\w-][\\w.-]*)*';
  const chamada = new RegExp('^git\\s+-C\\s+(?:"' + uso + sub + '"|' + uso + sub + ')(?=\\s)');
  // o `||` cai no `|`: o trecho vazio entre os dois sai no filtro
  const partes = comando.slice(a[0].length).split(/&&|[;|\n]/)
    .map(function (p) { return p.trim(); }).filter(function (p) { return p !== ''; });
  if (!partes.length) return false;
  return partes.every(function (p) {
    const m = chamada.exec(p);
    if (!m) return false;
    // sem as aspas, que o shell tira: `"-C"` e `--git""-dir` chegam ao git como `-C` e `--git-dir`
    const resto = p.slice(m[0].length).replace(/["']/g, '');
    // o `&` que sobra roda outro comando em segundo plano; o `!` abre o alias de shell do git; a chave expande
    if (/[$`(){}\\&!]|\s-C\b/.test(resto)) return false;
    // o repositorio apontado por fora da pasta pode ser o do projeto; sem `\b` na frente: o git aceita o `-c` colado
    // (`-ccore.worktree=..`). O `-git-dir` pega o `--git-dir`; o `--se`, o `--separate-git-dir` do init e cada forma
    // abreviada dele que o git aceita (`--separate-git=`, `--sep`, `--se`: o prefixo que e so dele; `--s` o git recusa)
    return !/-git-dir\b|--se|--work-tree\b|core\.worktree\b|include(?:if)?\./i.test(resto);
  });
}

/** Quantos inspetores a faixa pede por ronda: um com todas as lentes (D972), ou dois quando ha codigo e tela juntos,
 *  a mesma divisao que o preparar-revisao despacha (briefing.grupos). */
function inspetores(faixa, estilo, teste) {
  const veredito = require('./veredito.js');
  const lentes = veredito.lentesDaFaixa(faixa) ||
    (estilo && teste !== true ? veredito.lentesSoTela() : veredito.lentesDaCompleta({ estilo: !!estilo, teste: teste === true }));
  return require('./briefing.js').grupos(lentes).length;
}

/**
 * A chave de comparacao de um caminho: o absoluto, sem caixa so no Windows (A2-21), onde o disco nao a distingue. Nos
 * outros sistemas a caixa conta: o caminho de outra caixa nao vale pelo aprovado, e o portao cobra de novo em vez de
 * liberar a mais. `plataforma` existe para o teste; sem ela, a do processo.
 */
function chave(p, plataforma) {
  return semCaixa(path.resolve(String(p)), plataforma);
}

/** O texto `t` sem caixa so no Windows (a `plataforma`; sem ela, a do processo): a regra da `chave` e do lote. */
function semCaixa(t, plataforma) {
  return (plataforma || process.platform) === 'win32' ? t.toLowerCase() : t;
}

/** Texto fica fora do portao (do commit e, D655, do fecho da marcha AAA). */
function ehTexto(p) { return /\.(md|markdown|txt)$/i.test(String(p)); }

/** D655: `arquivo` esta na lista de aprovados (o `pendentes` usa esta, A2-31). Lista torta = nenhum. */
function aprovado(aprovados, arquivo) {
  const k = chave(arquivo);
  return (Array.isArray(aprovados) ? aprovados : []).some(function (a) { return typeof a === 'string' && chave(a) === k; });
}

/**
 * A raiz do repositorio git de `pasta`, ou null fora de repositorio. `falha` (opcional, um objeto) recebe
 * `timeout: true` quando o null e do git que nao respondeu no prazo (D844), e nao de "fora do repositorio".
 * P4.1 (D1001): a resposta do git fica guardada por repositorio (a raizSemGit, conferida no disco a cada chamada, e a
 * chave): um `git commit` perguntava a mesma raiz ate 3 vezes. A falha nao se guarda.
 */
const toposLidos = new Map();
function topo(pasta, falha) {
  const k = git.raizSemGit(pasta);
  if (toposLidos.has(k)) return toposLidos.get(k);
  const s = git.correr(pasta, ['rev-parse', '--show-toplevel'], falha ? { falha: falha } : undefined);
  if (s === null) return null;
  if (k !== null) toposLidos.set(k, s.trim());
  return s.trim();
}

/** As respostas do `git rev-parse` que dizem o repositorio de `pasta` com o `env`: { topo, gitDir }, ou null. */
function perguntarRepositorio(pasta, env) {
  const r = git.rodar(pasta, ['rev-parse', '--show-toplevel', '--absolute-git-dir'], { timeout: git.prazoDoCorrer(), env: env });
  const l = git.ok(r) ? r.stdout.split(/\r?\n/) : [];
  return l[0] && l[1] ? { topo: real(l[0]), gitDir: real(l[1]) } : null;
}

/**
 * #125: o repositorio da chamada `g` (a do chamadaGit ou do commitsDoComando) no disco: { topo, gitDir, env }. `topo`
 * null: nao se sabe qual e, e quem chama barra ou avisa. `gitDir` so vem no apontado a mao, e `env` so quando o
 * --git-dir ou o --work-tree casam uma pasta com um .git que nao e o dela: e o ambiente que leva os outros gits ao par.
 */
function repositorio(g, cwd) {
  const nenhum = { topo: null, gitDir: null, env: undefined };
  if (g.incerto) return nenhum;
  const pasta = pastaNoDisco(g.pasta, cwd);
  if (g.gitDir === null && g.workTree === null) return { topo: topo(pasta), gitDir: null, env: undefined };
  const env = {};
  for (const par of [['GIT_DIR', g.gitDir], ['GIT_WORK_TREE', g.workTree]]) {
    if (par[1] !== null) env[par[0]] = pastaNoDisco(par[1], pasta);
  }
  const r = perguntarRepositorio(pasta, env);
  if (!r) return nenhum;
  const proprio = perguntarRepositorio(r.topo);
  if (proprio && chave(proprio.topo) === chave(r.topo) && chave(proprio.gitDir) === chave(r.gitDir)) {
    return { topo: r.topo, gitDir: r.gitDir, env: undefined };
  }
  return { topo: r.topo, gitDir: r.gitDir, env: { GIT_DIR: r.gitDir, GIT_WORK_TREE: r.topo } };
}

/** A chave que separa um repositorio (o do `repositorio`) de outro; '' no que nao se sabe. */
function chaveDoRepositorio(r) { return r.topo === null ? '' : chave(r.topo) + '\n' + (r.env ? chave(r.gitDir) : ''); }

/** Roda `fn` com o `env` de um repositorio apontado a mao: todo git de dentro vai a ele. Sem `env`, so roda. */
function noRepositorio(env, fn) {
  const antes = {};
  for (const n of Object.keys(env || {})) { antes[n] = process.env[n]; process.env[n] = env[n]; }
  try { return fn(); } finally {
    for (const n of Object.keys(antes)) { if (antes[n] === undefined) delete process.env[n]; else process.env[n] = antes[n]; }
  }
}

/** A pasta de trabalho dona do `gitDir` (a do lado do .git, ou a que a copia ligada anota em `gitdir`), ou null. */
function donaDoGitDir(gitDir) {
  let pasta = path.dirname(gitDir);
  try { pasta = path.dirname(fs.readFileSync(path.join(gitDir, 'gitdir'), 'utf8').trim()); } catch (e) { /* nao e copia ligada */ } // fail-closed: a dona errada nao passa na conferencia abaixo
  const r = perguntarRepositorio(pasta);
  return r && chave(r.gitDir) === chave(gitDir) ? r.topo : null;
}

/**
 * #125: os pendentes de cada repositorio de `alvos` (os do `repositorio`), sem repetir arquivo. `medirNo(arquivos, topo)`
 * e o `pendentes` de quem chama. No par apontado a mao, contam os arquivos da pasta dona do .git (o indice pode te-los)
 * e os da pasta de trabalho dada, medidos contra aquele .git.
 */
function pendentesNos(alvos, arquivos, raiz, medirNo) {
  const porRel = new Map();
  function somar(lista) { for (const p of lista) if (!porRel.has(p.rel)) porRel.set(p.rel, p); }
  const vistos = new Set();
  for (const r of alvos) {
    const k = chaveDoRepositorio(r);
    if (vistos.has(k)) continue;
    vistos.add(k);
    if (!r.env) { somar(medirNo(arquivos, r.topo)); continue; }
    const dona = donaDoGitDir(r.gitDir);
    if (dona !== null) somar(medirNo(arquivos, dona));
    const dentro = arquivos.filter(function (a) { return typeof a === 'string' && dentroDoTopo(r.topo, path.resolve(raiz, a)) !== null; });
    somar(noRepositorio(r.env, function () { return medirNo(dentro, r.topo); }));
  }
  return Array.from(porRel.values());
}

/** O caminho real de `p` (o nome curto do Windows e o link viram o caminho de verdade); sem ele, o resolvido. */
function real(p) {
  try { return fs.realpathSync.native(p); } catch (e) { return path.resolve(p); } // fail-closed: sem o real, a comparacao do ensaioNaTemporaria nao bate e o portao cobra
}

/**
 * #59 (D1030): `topoDoCommit` (a raiz do repositorio do commit, dita pelo git) e um repositorio de ensaio: fica dentro
 * da pasta temporaria do sistema (`tmp`, para o teste) e nao e o repositorio do projeto (`raiz`), nem o contem, nem
 * fica dentro dele, nem e uma copia de trabalho ligada dele (`git worktree`: o commit dela entra no repositorio do
 * projeto). O rascunho gravado nele nao e codigo do projeto, e o commit dele nao pede revisao. Sem o repositorio
 * resolvido (a pasta que so o shell sabe) ou sem o git dizer de quem e a pasta, false: o portao segue fechado. Isso
 * vale para as duas pastas: o projeto que nao e repositorio (o disco mostra, `false`) nao segura o ensaio; o projeto
 * de que o git nao respondeu (`null`) segura, porque so o git diria se o ensaio e copia de trabalho ligada dele.
 * `comum` existe para o teste; sem ele, o repositorioComum.
 * limite: o codigo de verdade versionado dentro da pasta temporaria, fora do projeto, sai sem revisao cega.
 */
function ensaioNaTemporaria(topoDoCommit, raiz, tmp, comum) {
  if (typeof topoDoCommit !== 'string' || !topoDoCommit || typeof raiz !== 'string' || !raiz) return false;
  const t = real(topoDoCommit);
  if (dentroDoTopo(real(tmp || os.tmpdir()), t) === null) return false;
  const r = real(raiz);
  if (chave(r) === chave(t) || dentroDoTopo(t, r) !== null || dentroDoTopo(r, t) !== null) return false;
  const doCommit = (comum || repositorioComum)(t);
  if (!doCommit) return false;
  const doProjeto = (comum || repositorioComum)(r);
  if (doProjeto === null) return false; // fail-closed: sem a resposta do git, o portao cobra
  return doProjeto === false || chave(doProjeto) !== chave(doCommit);
}

/** A pasta do repositorio de `pasta` que as copias de trabalho ligadas dividem (o `.git` do principal), pelo caminho
 *  real; `false` quando o disco mostra que `pasta` nao esta em repositorio nenhum; `null` sem resposta do git. */
function repositorioComum(pasta) {
  const s = git.correr(pasta, ['rev-parse', '--git-common-dir']);
  if (s !== null && s.trim()) return real(path.resolve(pasta, s.trim()));
  return semRepositorioNoDisco(pasta) ? false : null;
}

/** O disco mostra que `pasta` nao esta em repositorio: nem ela nem pasta nenhuma acima tem `.git` (pasta ou arquivo)
 *  ou `HEAD` (o repositorio sem arvore). Na duvida, false. O `GIT_DIR` do ambiente nao muda a conta de quem chama: com
 *  ele o git responde o mesmo repositorio para as duas pastas, ou nao responde para a do commit. */
function semRepositorioNoDisco(pasta) {
  try {
    for (let d = fs.realpathSync.native(pasta); ; d = path.dirname(d)) {
      if (fs.existsSync(path.join(d, '.git')) || fs.existsSync(path.join(d, 'HEAD'))) return false;
      if (path.dirname(d) === d) return true;
    }
  } catch (e) { return false; } // fail-closed: a pasta que nao se le nao prova nada
}

/** As linhas acrescentadas de um diff do diffContraHead, ou null sem diff (todas contam). */
function linhasNovas(diff) {
  if (!diff) return null;
  const novas = new Set();
  for (const b of diff.blocos) for (let n = b.novoIni; n < b.novoIni + b.novoQtd; n++) novas.add(n);
  return novas;
}

/**
 * Um arquivo tocado: { faixa, inspetores, novas } se e codigo, existe e difere do HEAD (ou e novo e o git nao o ignora);
 * senao null. Fora de repositorio ele mediria "novo": quem chama confere o repositorio antes (`pendentes`, D575).
 * `estilo` vem do chamador (regra do design.js, relativa a raiz do projeto); `teste` (D868), o arquivo de teste, que
 * na faixa completa conta so as lentes do teste. `blob`: o do HEAD ('' = o HEAD nao tem);
 * sem ele, o `cat-file -e` pergunta. `doLote` (A2-12): o que o lote do git ja disse, { ignorado } no novo ou { conta } no
 * do HEAD (conta null = igual ao HEAD; { linhas } com linhas null no binario); sem ele, um git deste arquivo pergunta.
 * `novas` (Plano 091 #8): a funcao que da as linhas acrescentadas contra o HEAD (null = todas: arquivo novo, ou diff
 * que nao se mediu); no do lote ela so roda o diff do arquivo quando e chamada, isto e, quando ha atalho a conferir.
 */
function medir(abs, estilo, blob, doLote, teste) {
  if (ehTexto(abs) || !fs.existsSync(abs)) return null;
  const pasta = path.dirname(abs);
  const nome = path.basename(abs);
  const lote = doLote || {};
  const novo = typeof blob === 'string' ? blob === '' : git.correr(pasta, ['cat-file', '-e', 'HEAD:./' + nome]) === null;
  let faixa;
  let novas;
  if (novo) {
    const ignorado = typeof lote.ignorado === 'boolean' ? lote.ignorado
      : git.correr(pasta, ['check-ignore', '-q', '--', nome]) !== null;
    if (ignorado) return null;
    faixa = 'completa';
    novas = function () { return null; };
  } else if (lote.conta !== undefined) {
    if (lote.conta === null) return null;
    faixa = require('./veredito.js').faixaDaMudanca({ linhasMudadas: lote.conta.linhas, estilo: estilo });
    novas = function () { return linhasNovas(git.diffContraHead(pasta, nome)); };
  } else {
    const diff = git.diffContraHead(pasta, nome);
    if (diff && diff.blocos.length === 0) return null;
    faixa = require('./veredito.js').faixaDaMudanca({ estilo: estilo,
      linhasMudadas: diff ? Math.max(diff.removidas, diff.acrescentadas) : null });
    const jaLidas = linhasNovas(diff);
    novas = function () { return jaLidas; };
  }
  return { faixa: faixa, inspetores: inspetores(faixa, estilo, teste), novas: novas };
}

/** Plano 091 #8: as linhas dos atalhos sem gatilho que a mudanca acrescentou em `abs` (`novas`: a do `medir`). */
function atalhosNovos(abs, novas, marcas) {
  const atalhos = require('./atalhos.js');
  const semGatilho = atalhos.varrer([abs], atalhos.lerArquivo, marcas).filter(function (a) { return !a.gatilho; });
  if (!semGatilho.length) return [];
  const linhas = novas();
  return semGatilho.filter(function (a) { return linhas === null || linhas.has(a.linha); }).map(function (a) { return a.linha; });
}

// A2-12 (H1): quantos caminhos vao num git so do lote; a linha de comando do Windows tem tamanho fixo.
const CAMINHOS_POR_GIT = 100;
const SAIDA_DO_LOTE = 16 * 1024 * 1024;

/** A chave de um caminho relativo dentro do lote: sem caixa so no Windows, como a `chave`. */
function chaveRel(rel) { return semCaixa(rel); }

/** Os campos de uma saida `-z` do git, sem os vazios. */
function porNulo(s) { return s.split('\0').filter(function (c) { return c !== ''; }); }

/** Roda `args` + cada pedaco de `rels` (com `prefixo` em cada caminho) e junta as saidas; null se um git falhar. */
function emPedacos(topoAbs, args, rels, prefixo) {
  let saida = '';
  for (let i = 0; i < rels.length; i += CAMINHOS_POR_GIT) {
    const pedaco = rels.slice(i, i + CAMINHOS_POR_GIT).map(function (r) { return prefixo + r; });
    const s = git.correr(topoAbs, args.concat(pedaco), { maxBuffer: SAIDA_DO_LOTE });
    if (s === null) return null;
    saida += s;
  }
  return saida;
}

/**
 * A2-12 (H1): o que o git diz dos arquivos `rels` (relativos a raiz `topoAbs`) em ate tres gits por pedaco, em vez de
 * dois por arquivo: `blobs` (rel -> blob do HEAD, so os que o HEAD tem), `vistos` (os novos que o git nao ignora) e
 * `contas` (rel -> { linhas }, so os que diferem do HEAD; linhas null no binario). Chaves pela `chaveRel`. Sem o HEAD
 * (repositorio sem commit) ou com o git falhando nos blobs, null; `vistos` ou `contas` que falham ficam null. Em todo
 * null, quem chama mede aquele arquivo um a um, como antes.
 */
function lote(topoAbs, rels) {
  const arvore = emPedacos(topoAbs, ['ls-tree', '-z', 'HEAD', '--'], rels, '');
  if (arvore === null) return null;
  const blobs = new Map();
  for (const l of porNulo(arvore)) {
    const m = /^\d+ blob ([0-9a-f]+)\t([\s\S]+)$/.exec(l);
    if (m) blobs.set(chaveRel(m[2]), m[1]);
  }
  const novos = [];
  const velhos = [];
  for (const r of rels) (blobs.has(chaveRel(r)) ? velhos : novos).push(r);
  let vistos = new Set();
  if (novos.length) {
    const s = emPedacos(topoAbs, ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--'], novos, ':(literal)');
    vistos = s === null ? null : new Set(porNulo(s).map(chaveRel));
  }
  let contas = new Map();
  if (velhos.length) {
    const s = emPedacos(topoAbs, ['diff', '--numstat', '-z', '--no-renames', '--no-color', '--no-ext-diff', '--no-textconv',
      '--ignore-cr-at-eol', 'HEAD', '--'], velhos, ':(literal)');
    if (s === null) contas = null;
    else {
      for (const l of porNulo(s)) {
        const m = /^(\d+|-)\t(\d+|-)\t([\s\S]+)$/.exec(l);
        if (!m) continue;
        const binario = m[1] === '-' || m[2] === '-';
        // so modo ou so fim de linha mudou: igual ao HEAD, como o diff sem bloco
        if (!binario && Number(m[1]) + Number(m[2]) === 0) continue;
        contas.set(chaveRel(m[3]), { linhas: binario ? null : Math.max(Number(m[1]), Number(m[2])) });
      }
    }
  }
  return { blobs: blobs, vistos: vistos, contas: contas };
}

/** O caminho de `abs` relativo a raiz `topoAbs`, pelo caminho real (o nome curto do Windows, WENDEL~1, vira o longo);
 *  null quando ele nao fica dentro da raiz (quem chama mede um a um). */
function dentroDoTopo(topoAbs, abs) {
  let real = abs;
  try { real = fs.realpathSync.native(abs); } catch (e) { /* fica o caminho dado */ } // fail-open: sem o real, o relativo pode sair com ".." e o arquivo cai no caminho de um a um
  const rel = path.relative(topoAbs, real);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return rel.split(path.sep).join('/');
}

/** O blob de `abs` no HEAD do repositorio dele; '' no arquivo que o HEAD nao tem (novo) e fora de repositorio. */
function blobNoHead(abs) {
  const s = git.correr(path.dirname(abs), ['rev-parse', 'HEAD:./' + path.basename(abs)]);
  return s === null ? '' : s.trim();
}

const ehMapa = function (v) { return Boolean(v) && typeof v === 'object' && !Array.isArray(v); };

/** F2a (D828.3): as marcas de teto ({ caminho: blob no HEAD }) sem a de `arquivo`. Entrada torta = sem marca nenhuma. */
function semTeto(tetos, arquivo) {
  const k = chave(arquivo);
  const novo = {};
  for (const c of Object.keys(ehMapa(tetos) ? tetos : {})) if (chave(c) !== k) novo[c] = tetos[c];
  return novo;
}

/** As marcas de teto com a de `arquivo` (absoluto): a revisao dele fechou no teto com o HEAD de agora. */
function comTeto(tetos, arquivo) {
  const novo = semTeto(tetos, arquivo);
  const abs = path.resolve(String(arquivo));
  novo[abs] = blobNoHead(abs);
  return novo;
}

/**
 * A revisao de `abs` fechou no teto e o HEAD dele ainda e o daquela hora? Editar o arquivo nao tira a marca (o conserto
 * depois do teto e esperado); o commit feito a vence, porque o blob do HEAD muda. Marca que nao e texto nao vale.
 */
function noTeto(tetos, abs, blob) {
  if (!ehMapa(tetos)) return false;
  const k = chave(abs);
  const c = Object.keys(tetos).find(function (x) { return chave(x) === k; });
  // F1h: o blob que o pendentes ja leu vale; sem ele, pergunta ao git
  return c !== undefined && tetos[c] === (typeof blob === 'string' ? blob : blobNoHead(abs));
}

/**
 * H6e1 (15.0): o sha-256 dos bytes de `abs` no disco, ou null quando ele nao se le. Le em blocos de 64 KiB: o arquivo
 * grande nao entra inteiro na memoria do gancho.
 */
function hashDoArquivo(abs) {
  let fd = null;
  try {
    fd = fs.openSync(String(abs), 'r');
    const h = require('node:crypto').createHash('sha256');
    const buf = Buffer.alloc(65536);
    let n;
    while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n));
    return h.digest('hex');
  } catch (e) {
    return null; // fail-closed: quem chama trata o null como ilegivel, nunca como igual
  } finally {
    if (fd !== null) try { fs.closeSync(fd); } catch (e) { /* ja fechado */ }
  }
}

/**
 * H6e1 (15.0): os hashes da revisao aprovada ({ caminho: sha-256 do que a ultima ronda julgou }) com o de `arquivo`
 * (absoluto). Hash que nao e texto so tira a marca antiga. Entrada torta = sem marca nenhuma.
 */
function comHash(hashes, arquivo, hash) {
  const novo = semTeto(hashes, arquivo); // o mapa sem a chave de `arquivo`, a mesma regra das marcas de teto
  if (typeof hash === 'string' && hash !== '') novo[path.resolve(String(arquivo))] = hash;
  return novo;
}

/**
 * H6e1 (15.0): o arquivo aprovado mudou depois da revisao? O Edit tira a aprovacao (marcar-trabalho.js), mas o shell
 * (`sed -i`, um script que grava) nao passa por ele. So com a marca: a ronda preparada antes da 0.87.0 nao a tem, e o
 * arquivo dela segue aprovado pelo caminho, como antes. Devolve false (igual, ou sem marca), 'conteudo' (os bytes
 * mudaram) ou 'ilegivel' (o arquivo nao se le agora, entao a aprovacao nao se confere: volta a pendente tambem).
 */
function mudouDepois(hashes, abs) {
  if (!ehMapa(hashes)) return false;
  const k = chave(abs);
  const c = Object.keys(hashes).find(function (x) { return chave(x) === k; });
  if (c === undefined) return false;
  // marca presente e torta (estado corrompido) nao prova o conteudo julgado: volta a pendente, nunca libera
  if (typeof hashes[c] !== 'string' || hashes[c] === '') return 'conteudo';
  const agora = hashDoArquivo(abs);
  if (agora === null) return 'ilegivel';
  return agora === hashes[c] ? false : 'conteudo';
}

/**
 * Os arquivos que barram o commit, na ordem em que foram tocados: [{ rel, faixa, inspetores, atalhos, teto }]. So os do
 * repositorio do commit (`topoDoCommit`; null = todos) e fora dos `aprovados`. `ehEstilo(rel)` diz se o arquivo e de
 * tela. `marcas` (lista do atalhos.js; sem ela, nenhuma) da as linhas dos atalhos novos sem gatilho em `atalhos`.
 * `tetos` (o `revisadosNoTeto` do estado; sem ele, nenhum) diz em `teto` se a revisao do arquivo fechou no teto.
 * D844: o arquivo cujo repositorio o git nao disse no prazo entra como { rel, semResposta: true }: sem saber o
 * repositorio, o portao nao libera.
 * A2-12 (H1): um git de raiz por repositorio (F1g, P4.1) e, por repositorio, o `lote` (blob, ignorado e tamanho da mudanca de
 * todos os arquivos dele de uma vez); o que o lote nao respondeu se mede um a um, como antes.
 * H1-custo (D868): o JS, TS, Apps Script, Python ou CSS que difere do HEAD so em comentario ou espaco
 * (dispensadosNoLote) fica fora, salvo com atalho novo sem gatilho. P5.2 (D1005): e o manifesto em que so mudou o
 * numero da versao (soVersao) tambem.
 * H6e1 (15.0): `hashes` (o `revisadosHash` do estado) prende a aprovacao ao conteudo julgado: o aprovado cujo arquivo
 * mudou depois volta a pendente, com `mudou` ('conteudo' ou 'ilegivel', o retorno do mudouDepois).
 */
function pendentes(arquivos, aprovados, raiz, topoDoCommit, ehEstilo, marcas, tetos, hashes) {
  if (!Array.isArray(arquivos)) return [];
  const glob = require('./glob.js');
  const itens = [];
  // o memo vive so nesta chamada (o repositorio nao muda nela)
  const topos = new Map();
  for (const a of arquivos) {
    if (typeof a !== 'string') continue;
    const abs = path.resolve(raiz, a);
    // o aprovado e o hash olham o mesmo arquivo: o de `raiz`, nao o do cwd do processo
    const ok = aprovado(aprovados, abs);
    const mudou = ok ? mudouDepois(hashes, abs) : false;
    if (ok && !mudou) continue;
    // F1h: texto e arquivo que nao existe o medir nunca conta, entao nao gastam git
    if (ehTexto(abs) || !fs.existsSync(abs)) continue;
    const rel = glob.normalizar(path.relative(raiz, abs));
    const pasta = path.dirname(abs);
    if (!topos.has(pasta)) {
      const falha = {};
      const raizDoGit = topo(pasta, falha);
      topos.set(pasta, { raiz: raizDoGit, lento: falha.timeout === true });
    }
    const t = topos.get(pasta);
    if (t.lento) { itens.push({ rel: rel, semResposta: true }); continue; }
    // D575: fora de qualquer repositorio (instrumento do scratchpad) nunca conta, mesmo com topoDoCommit null (`cd "$D"`).
    if (!t.raiz || (topoDoCommit && chave(t.raiz) !== chave(topoDoCommit))) continue;
    itens.push({ rel: rel, abs: abs, topo: t.raiz, doTopo: dentroDoTopo(t.raiz, abs), mudou: mudou });
  }
  // os relativos de cada repositorio, numa passada; depois um lote por repositorio
  const porTopo = new Map();
  for (const it of itens) {
    if (it.semResposta || it.doTopo === null) continue;
    const k = chave(it.topo);
    if (!porTopo.has(k)) porTopo.set(k, { topo: it.topo, rels: [] });
    porTopo.get(k).rels.push(it.doTopo);
  }
  const lotes = new Map();
  // por repositorio, os arquivos cuja mudanca contra o HEAD e so comentario, espaco ou o numero da versao
  const dispensados = new Map();
  for (const [k, g] of porTopo) {
    const l = lote(g.topo, g.rels);
    lotes.set(k, l);
    let conjunto;
    try { conjunto = dispensadosNoLote(g.topo, l, g.rels); } catch (e) { conjunto = new Set(); } // fail-closed: o erro do leitor deixa todos pendentes
    dispensados.set(k, conjunto);
  }
  const lista = [];
  for (const it of itens) {
    if (it.semResposta) { lista.push({ rel: it.rel, semResposta: true }); continue; }
    const l = it.doTopo === null ? null : lotes.get(chave(it.topo));
    const dispensado = it.doTopo !== null && dispensados.get(chave(it.topo)).has(chaveRel(it.doTopo));
    let blob;
    let doLote;
    if (l) {
      const k = chaveRel(it.doTopo);
      blob = l.blobs.has(k) ? l.blobs.get(k) : '';
      if (blob === '' && l.vistos) doLote = { ignorado: !l.vistos.has(k) };
      else if (blob !== '' && l.contas) doLote = { conta: l.contas.has(k) ? l.contas.get(k) : null };
    }
    const m = medir(it.abs, typeof ehEstilo === 'function' && ehEstilo(it.rel) === true, blob, doLote,
      require('./veredito.js').ehArquivoDeTeste(it.rel));
    if (!m) continue;
    const atalhos = Array.isArray(marcas) && marcas.length ? atalhosNovos(it.abs, m.novas, marcas) : [];
    // H1-custo (D868), P5.2 (D1005): o diff dispensado nao pede revisao, salvo o atalho novo sem gatilho
    if (dispensado && !atalhos.length) continue;
    const item = { rel: it.rel, faixa: m.faixa, inspetores: m.inspetores, atalhos: atalhos, teto: noTeto(tetos, it.abs, blob) };
    if (it.mudou) item.mudou = it.mudou;
    lista.push(item);
  }
  return lista;
}

// H1-custo: acima disto o arquivo nao se le para a conta dos dispensados (segue pendente, como antes)
const TAMANHO_DO_DISPENSADO = 2 * 1024 * 1024;

// P5.2 (D1005): so os manifestos medidos (0 erros em 190 revisoes); outro .json com "version" segue pendente
const MANIFESTO = /(?:^|\/)(?:package|plugin)\.json$/;
const LINHA_DA_VERSAO = /^\s*"version"\s*:\s*"(\d+\.\d+\.\d+(?:[-+][\w.+-]*)?)"\s*,?\s*$/;

/**
 * P5.2 (D1005): true quando o manifesto `atual` difere de `antes` numa linha so, e ela e a do "version" do primeiro
 * nivel (o JSON lido da o mesmo numero dos dois lados). JSON que nao se le lanca, e quem chama o deixa pendente.
 */
function soVersao(antes, atual) {
  const a = antes.split(/\r?\n/);
  const b = atual.split(/\r?\n/);
  if (a.length !== b.length) return false;
  const mudadas = a.map(function (l, i) { return i; }).filter(function (i) { return a[i] !== b[i]; });
  if (mudadas.length !== 1) return false;
  const de = LINHA_DA_VERSAO.exec(a[mudadas[0]]);
  const para = LINHA_DA_VERSAO.exec(b[mudadas[0]]);
  return Boolean(de && para) && JSON.parse(antes).version === de[1] && JSON.parse(atual).version === para[1];
}

/**
 * H1-custo (D868): as chaves (chaveRel) dos arquivos de `rels` com leitor (so-comentario.js, leitorDe) que diferem
 * do HEAD so em comentario ou espaco, e as dos manifestos que passam no soVersao. O texto do HEAD de todos vem num `git grep` por pedaco, e nao num git por arquivo.
 * Fail-closed: lote null, git que falha, arquivo binario, grande ou que nao se le, e o leitor em duvida deixam o
 * arquivo fora do conjunto, e ele segue pendente como antes.
 */
function dispensadosNoLote(topoAbs, l, rels) {
  const conjunto = new Set();
  if (!l || !l.contas) return conjunto;
  const sc = require('./so-comentario.js');
  const candidatos = rels.filter(function (r) {
    const k = chaveRel(r);
    const conta = l.contas.get(k);
    // o nome com quebra de linha fica fora: a saida do grep se corta por linha, e ele forjaria o texto de outro arquivo
    return (sc.EXTENSOES.test(r) || MANIFESTO.test(r)) && !/[\r\n]/.test(r) && !!conta && conta.linhas !== null;
  });
  if (!candidatos.length) return conjunto;
  // -e '' casa toda linha; -z separa o nome e o numero da linha por NUL; as flags explicitas vencem a config grep.*
  const saida = emPedacos(topoAbs, ['grep', '-n', '-z', '--full-name', '--no-color', '--no-column', '-I',
    '--basic-regexp', '-e', '', 'HEAD', '--'], candidatos, ':(literal)');
  if (saida === null) return conjunto;
  const doHead = new Map();
  for (const linha of saida.split('\n')) {
    const a = linha.indexOf('\0');
    const b = a === -1 ? -1 : linha.indexOf('\0', a + 1);
    if (b === -1 || !linha.startsWith('HEAD:')) continue;
    const k = chaveRel(linha.slice(5, a));
    if (!doHead.has(k)) doHead.set(k, []);
    doHead.get(k).push(linha.slice(b + 1));
  }
  for (const r of candidatos) {
    const k = chaveRel(r);
    if (!doHead.has(k)) continue;
    let atual;
    try {
      const abs = path.join(topoAbs, r);
      if (fs.statSync(abs).size > TAMANHO_DO_DISPENSADO) continue;
      atual = fs.readFileSync(abs, 'utf8');
    } catch (e) { continue; } // fail-closed: o arquivo que nao se le segue pendente
    const antes = doHead.get(k).join('\n');
    let passa;
    try {
      // o grep nao devolve o \n do fim do arquivo, e deixa o \r dele
      passa = MANIFESTO.test(r) ? soVersao(antes.replace(/\r$/, ''), atual.replace(/\r?\n$/, '')) : sc.soComentario(antes, atual, r);
    } catch (e) { continue; } // fail-closed: o que o leitor nao le segue pendente, sem levar os outros junto
    if (passa) conjunto.add(k);
  }
  return conjunto;
}

/** Ate MAX_CITADOS itens, cada um numa linha `  - <item>`, e a linha `  - e mais N` com o que passou. */
function citar(itens) {
  const linhas = itens.slice(0, MAX_CITADOS).map(function (i) { return '  - ' + i; });
  if (itens.length > MAX_CITADOS) linhas.push('  - e mais ' + (itens.length - MAX_CITADOS));
  return linhas;
}

// A11-09 (H1): o portao so para o commit com o projeto.json lido, entao o arquivo existe quando este texto aparece.
const DESLIGAR = 'So o dono desliga esta parada do commit neste projeto: "portaoCommit": false em .claude/sworn/projeto.json.';

/**
 * O motivo da negacao, no texto do mock: nomes alinhados, faixa e inspetores de cada um; os atalhos novos sem gatilho.
 * F2a (D828.3): o arquivo com a revisao fechada no teto nao se revisa de novo; com todos nesse caso, o texto manda
 * conferir a mutacao, rodar a suite, registrar o que ficou aberto e commitar com a marca, sem perguntar.
 */
function motivo(lista) {
  const ascii = require('./escopo.js').ascii;
  const nome = function (p) { return '"' + ascii(p.rel) + '"'; };
  const noTetoDaLista = lista.filter(function (p) { return p.teto === true; });
  const semRevisaoFeita = lista.filter(function (p) { return p.teto !== true; });
  const atalhos = [];
  for (const p of lista) for (const n of (Array.isArray(p.atalhos) ? p.atalhos : [])) atalhos.push('"' + ascii(p.rel) + ':' + n + '"');
  const blocoDosAtalhos = atalhos.length
    ? ['Atalho novo (simplificacao marcada no codigo) sem o "trocar quando:":'].concat(citar(atalhos)) : [];
  const passoDoAtalho = function (n) { return '  ' + n + '. escreva "trocar quando: ..." em cada atalho listado;'; };
  const teto = 'teto de ' + require('./veredito.js').TETO + ' rondas';
  if (!semRevisaoFeita.length) {
    return [
      'sworn - commit parado: a revisao destes arquivos fechou no ' + teto + ', sem aprovar.',
      '',
      'Arquivos de codigo com a revisao fechada no teto:'
    ].concat(citar(noTetoDaLista.map(nome)), blocoDosAtalhos, [
      '',
      'Nao pergunte ao usuario. Faca agora:',
      '  1. confira que cada conserto feito depois do teto tem um teste que reprova quando o codigo e',
      '     estragado de proposito;',
      '  2. rode a suite inteira e espere o verde;',
      '  3. registre no plano o que a revisao deixou aberto;'
    ], atalhos.length ? [passoDoAtalho(4)] : [], [
      '  ' + (atalhos.length ? 5 : 4) + '. repita o commit com "' + MARCA + '" no fim do comando.',
      DESLIGAR
    ]).join('\n');
  }
  const citados = semRevisaoFeita.slice(0, MAX_CITADOS).map(function (p) { return { nome: nome(p), p: p }; });
  const largura = citados.reduce(function (n, c) { return Math.max(n, c.nome.length); }, 0) + 3;
  const linhas = citados.map(function (c) {
    return '  - ' + c.nome.padEnd(largura) + 'faixa ' + c.p.faixa + ', ' + c.p.inspetores +
      (c.p.inspetores === 1 ? ' inspetor' : ' inspetores') +
      (c.p.mudou === 'conteudo' ? ' (a revisao aprovada julgou outro conteudo: o arquivo mudou depois dela, fora do Edit)'
        : c.p.mudou === 'ilegivel' ? ' (a revisao aprovada nao se confere: o arquivo nao se le agora)' : '');
  });
  if (semRevisaoFeita.length > MAX_CITADOS) linhas.push('  - e mais ' + (semRevisaoFeita.length - MAX_CITADOS));
  if (noTetoDaLista.length) {
    linhas.push('Com a revisao fechada no ' + teto + ' (nao se revisam de novo):');
    for (const l of citar(noTetoDaLista.map(nome))) linhas.push(l);
  }
  const passos = [noTetoDaLista.length
    ? '  1. rode /sworn:review "<arquivo>" so nos arquivos sem revisao aprovada (os do teto nao), ate sair "aprovado";'
    : '  1. rode /sworn:review "<arquivo>" para cada um, ate sair "aprovado";'];
  for (const l of blocoDosAtalhos) linhas.push(l);
  if (atalhos.length) passos.push(passoDoAtalho(2));
  // com arquivo no teto, o commit seguinte cai no ramo de cima, que da os passos deles
  passos.push('  ' + (passos.length + 1) + '. rode o commit de novo' +
    (noTetoDaLista.length ? ': ele para mais uma vez e diz o que fazer com os do teto.' : '.'));
  // A2-33: faixa, inspetor e atalho explicados na 1a vez; a chave de desligar diz o que desliga.
  return [
    'sworn - commit parado: falta a revisao antes do commit.',
    '',
    'Arquivos de codigo mudados nesta sessao sem revisao aprovada',
    '(faixa: o tamanho da revisao; inspetores: quantos revisores ela chama):'
  ].concat(linhas, [
    '',
    'Faca agora:'
  ], passos, [
    'Se o usuario quer este commit sem revisao, pergunte em 3 opcoes; com o sim,',
    'repita o commit com "' + MARCA + '" no fim do comando.',
    DESLIGAR
  ]).join('\n');
}

/**
 * D844: o motivo da negacao quando o git nao respondeu no prazo ao conferir o repositorio de algum arquivo. Nao e falta
 * de revisao: o portao nao soube se o arquivo e deste repositorio e nao libera sem saber.
 */
function motivoSemResposta(lista) {
  const ascii = require('./escopo.js').ascii;
  const ms = git.prazoDoCorrer();
  const prazo = ms % 1000 === 0 ? (ms / 1000) + ' s' : ms + ' ms';
  const lentos = (Array.isArray(lista) ? lista : []).filter(function (p) { return p && p.semResposta === true; });
  return [
    'sworn - commit parado: o git nao respondeu em ' + prazo + ' ao conferir de que repositorio sao estes arquivos:'
  ].concat(citar(lentos.map(function (p) { return '"' + ascii(p.rel) + '"'; })), [
    'Nao e falta de revisao: sem a resposta do git, o portao nao sabe se o arquivo e deste repositorio.',
    '',
    'Faca agora:',
    '  1. repita o commit;',
    '  2. se ele parar de novo com este aviso, o git esta lento nesta maquina: ponha SWORN_GIT_PRAZO_MS',
    '     (um prazo maior, em milissegundos, por exemplo "30000") no bloco "env" do settings.json do Claude',
    '     Code, abra o Claude Code de novo e repita (o export num comando do shell nao chega ao portao).',
    DESLIGAR
  ]).join('\n');
}

/** A lista de aprovados sem `arquivo` (editado de novo: volta a cobrar). Lista torta = vazia. */
function semAprovado(aprovados, arquivo) {
  const k = chave(arquivo);
  return (Array.isArray(aprovados) ? aprovados : []).filter(function (a) { return typeof a === 'string' && chave(a) !== k; });
}

/** A lista de aprovados com `arquivo` (absoluto), sem repetir. */
function comAprovado(aprovados, arquivo) {
  return semAprovado(aprovados, arquivo).concat([path.resolve(String(arquivo))]);
}

module.exports = { MARCA, ehCommit, semRevisao, pastaDoComando, pastaNoDisco, commitNaTemporariaNova, ensaioNaTemporaria, chamadaGit, chamadasGit, commitsDoComando, repositorio, noRepositorio, chaveDoRepositorio, pendentesNos, temMarca, inspetores, topo, pendentes, motivo,
  motivoSemResposta, semAprovado, comAprovado, ehTexto, aprovado, comTeto, semTeto, noTeto, chave, dispensadosNoLote,
  hashDoArquivo, comHash, mudouDepois };
