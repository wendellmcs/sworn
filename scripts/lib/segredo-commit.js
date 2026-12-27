'use strict';

/**
 * H6c (15.4, D895): o segredo no commit. Antes, so o cartao do push (push.js) via o segredo, e o commit ja o tinha
 * gravado no historico local. Aqui o portao de commit passa pela classe `segredo` da sanitacao.js (sk-, gh?_, AKIA,
 * JWT, Bearer, chave privada...) o que o commit vai levar: as linhas acrescentadas do diff staged; com `git add` no
 * mesmo comando, ou com `git commit -a`/`--all`/caminho, tambem as do diff nao staged dos rastreados; com `git add`,
 * tambem os nao rastreados fora do .gitignore e, com `git add -f`, os ignorados do caminho pedido (#112). O gancho roda antes do comando, entao o `git add x && git commit` ainda
 * nao pos x no indice: por isso o comando conta. O motivo cita arquivo:linha e a classe, nunca o trecho (o motivo vai
 * para a conversa). A saida e a marca "# sworn: segredo-visto" no comando (falso positivo, isca de teste).
 * R2 (D942): o mesmo levantamento (oQueOCommitLeva) serve ao aviso do commit (lib/aviso-commit.js).
 *
 * atalho: o `git add <caminho>` leva a varredura de todos os mudados e nao rastreados, e nao so os do caminho.
 * limite: o segredo num arquivo que o add nao pega nega do mesmo jeito (a marca passa).
 * trocar quando: um falso positivo assim aparecer no uso real (ler os caminhos do add).
 */
const fs = require('node:fs');
const path = require('node:path');
const git = require('./git.js');
const commit = require('./commit.js');
const sanitacao = require('./sanitacao.js');
const escopo = require('./escopo.js');
const shell = require('./estilo-shell.js');

const MARCA = '# sworn: segredo-visto';
const MAX_CITADOS = 5;
// Cada git com prazo e saida proprios, e todos juntos ate ORCAMENTO_MS: o portao-shell da 40 s ao conjunto de portoes.
const PRAZO_MS = 10000;
const ORCAMENTO_MS = 15000;
const SAIDA_MAX = 32 * 1024 * 1024;
// limite: o nao rastreado acima de 1 MiB, o binario, o que nao e arquivo comum (link, dispositivo), o que passa do
// 2000o e o que passa de 32 MiB lidos somados nao se leem, e o segredo neles passa por este portao. Saem em naoLidos,
// que o aviso do commit cita (menos o nome de imagem, pacote ou fonte), e o repositorio aninhado sai la tambem.
// O cartao do push varre de novo, com todas as classes, antes de publicar. O teto somado guarda os 40 s do gancho
// para os outros portoes (a revisao).
const ARQUIVO_MAX = 1024 * 1024;
const NAO_RASTREADOS_MAX = 2000;
const LIDOS_MAX = 32 * 1024 * 1024;

// As opcoes longas do git commit que levam o valor na palavra seguinte (`--author X`; com `=`, ele vem colado) e as que
// poem no commit o que esta no disco (git 2.53). O git aceita o comeco que e so de uma (`--messag x`, `--patc`), e
// recusa o que serve a duas (`--al`): esse conta como qualquer uma delas, porque o commit nem roda.
const LONGAS_COM_VALOR = ['message', 'file', 'reuse-message', 'reedit-message', 'template', 'author', 'date', 'cleanup',
  'fixup', 'squash', 'trailer', 'unified', 'inter-hunk-context'];
const LONGAS_DO_DISCO = ['all', 'patch', 'interactive', 'pathspec-from-file'];
// As letras curtas que levam valor: colado no resto do grupo (`-mx`) ou, no fim dele, na palavra seguinte. `u` e `S`
// so levam o valor colado.
const CURTAS_COM_VALOR = 'mFCctU';
const CURTAS_SO_COLADO = 'uS';

/** O `git commit` leva o que nao esta no indice? `-a`, `--all`, `-p`/`--patch`/`--interactive` (o trecho escolhido
 *  vem do disco), ou um caminho (pathspec) nos argumentos. */
function levaONaoStaged(args) {
  const a = args.map(function (x) { return x.t; });
  for (let i = 0; i < a.length; i++) {
    const t = a[i];
    if (t === '--') return i + 1 < a.length;
    if (/^--/.test(t)) {
      const nome = t.slice(2).split('=')[0];
      const comeca = function (o) { return o.startsWith(nome); };
      if (LONGAS_DO_DISCO.some(comeca)) return true;
      if (t.indexOf('=') === -1 && LONGAS_COM_VALOR.some(comeca)) i++;
      continue;
    }
    if (/^-./.test(t)) {
      for (let k = 1; k < t.length; k++) {
        const ch = t[k];
        if (ch === 'a' || ch === 'p') return true;
        if (CURTAS_COM_VALOR.indexOf(ch) !== -1) { if (k === t.length - 1) i++; break; }
        if (CURTAS_SO_COLADO.indexOf(ch) !== -1) break;
      }
      continue;
    }
    return true;
  }
  return false;
}

/**
 * #112: o que um `git add` com -f/--force pede: { specs, incerto }, ou null sem o -f. `specs` sao os caminhos dele
 * (com -A/--all e sem caminho, o repositorio todo, ':/'); `incerto`, um caminho que so o shell sabe (`$X`, crase,
 * chaves, `~`) ou que vem de um arquivo (--pathspec-from-file): esse nao se le, e sai em naoLidos.
 * limite: o add por xargs, por apelido do arquivo de configuracao ou pelo `git stage` nao se le.
 */
function forcadoDoAdd(args) {
  let forca = false;
  let todos = false;
  let incerto = false;
  let fim = false;
  const specs = [];
  for (let i = 0; i < args.length; i++) {
    const t = args[i].t;
    if (!fim && t === '--') fim = true;
    else if (!fim && /^--/.test(t)) {
      if (/^--f(o(r(ce?)?)?)?$/.test(t)) forca = true;
      else if (/^--(all?|no-ignore-removal)$/.test(t)) todos = true;
      else if (/^--pathspec-fr/.test(t)) { incerto = true; if (t.indexOf('=') === -1) i++; }
    } else if (!fim && /^-./.test(t)) {
      if (t.indexOf('f') !== -1) forca = true;
      if (t.indexOf('A') !== -1) todos = true;
    } else if (/[$`]|\{(?=[^{}]*(?:,|\.\.))[^{}]*\}|^~/.test(t)) incerto = true;
    else if (t !== '') specs.push(t);
  }
  if (!forca) return null;
  if (!specs.length && todos && !incerto) specs.push(':/');
  return { specs: specs, incerto: incerto };
}

/** O caminho do cabecalho `+++ b/x` (com aspas e escapes em C quando o git o citou), ou null em /dev/null. O git
 *  poe um TAB no fim do cabecalho quando o caminho tem espaco: ele sai junto do `\r`. */
function caminhoDoCabecalho(bruto) {
  let s = bruto.replace(/\r$/, '').replace(/\t$/, '');
  if (s === '/dev/null') return null;
  if (s.length > 1 && s[0] === '"' && s[s.length - 1] === '"') {
    const bytes = [];
    // por ponto de codigo, nao por unidade UTF-16: o emoji (par substituto) vira os 4 bytes dele, nao dois U+FFFD
    const corpo = Array.from(s.slice(1, -1));
    for (let i = 0; i < corpo.length; i++) {
      if (corpo[i] !== '\\' || i + 1 >= corpo.length) { bytes.push.apply(bytes, Array.from(Buffer.from(corpo[i], 'utf8'))); continue; }
      const oct = /^[0-7]{3}/.exec(corpo.slice(i + 1, i + 4).join(''));
      if (oct) { bytes.push(parseInt(oct[0], 8)); i += 3; continue; }
      const c = corpo[++i];
      bytes.push(({ t: 9, n: 10, r: 13, a: 7, b: 8, f: 12, v: 11 })[c] || c.charCodeAt(0));
    }
    s = Buffer.from(bytes).toString('utf8');
  }
  return s.replace(/^b\//, '');
}

/**
 * As linhas acrescentadas de um diff unificado: [{ arquivo, linha, texto }], com a linha no arquivo novo. Le pelo
 * estado (cabecalho ate o `@@`, trecho depois), para a linha acrescentada que comeca com `++` nao virar cabecalho.
 * Com `opcoes.removidas`, tambem as removidas: { arquivo, linha, texto, removida: true }, com a linha no arquivo velho.
 * Com `opcoes.combinado` (#83, o cartao do push), le tambem o diff combinado do merge (`@@@`, um sinal por pai): so a
 * linha que o proprio merge escreveu, com `+` contra todos os pais. limite: sem a opcao, o combinado nao se le.
 */
function linhasDoDiff(diff, opcoes) {
  const comRemovidas = !!(opcoes && opcoes.removidas);
  const combinado = !!(opcoes && opcoes.combinado);
  const saida = [];
  let arquivo = null;
  let linha = 0;
  let velha = 0;
  let noTrecho = false;
  let pais = 1;
  for (const l of String(diff == null ? '' : diff).split('\n')) {
    if (l.startsWith('diff --git ') || (combinado && l.startsWith('diff --cc '))) { arquivo = null; noTrecho = false; continue; }
    const c = combinado ? /^@@(@+) (?:-\d+(?:,\d+)? )+\+(\d+)(?:,\d+)? @@/.exec(l) : null;
    if (c) { pais = c[1].length + 1; noTrecho = arquivo !== null; linha = Number(c[2]); continue; }
    if (l.startsWith('@@')) {
      pais = 1;
      const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(l);
      noTrecho = !!m && arquivo !== null;
      if (noTrecho) { velha = Number(m[1]); linha = Number(m[2]); }
      continue;
    }
    if (!noTrecho) { if (l.startsWith('+++ ')) arquivo = caminhoDoCabecalho(l.slice(4)); continue; }
    if (pais > 1) {
      const sinais = l.slice(0, pais);
      if (!/^[ +]+$/.test(sinais)) continue; // removida contra algum pai, ou o "\ No newline"
      if (sinais.indexOf(' ') === -1) saida.push({ arquivo: arquivo, linha: linha, texto: l.slice(pais).replace(/\r$/, '') });
      linha++;
      continue;
    }
    if (l[0] === '+') { saida.push({ arquivo: arquivo, linha: linha, texto: l.slice(1).replace(/\r$/, '') }); linha++; }
    else if (l[0] === '-') {
      if (comRemovidas) saida.push({ arquivo: arquivo, linha: velha, texto: l.slice(1).replace(/\r$/, ''), removida: true });
      velha++;
    }
    else if (l[0] === ' ') { linha++; velha++; }
  }
  return saida;
}

/** O diff (staged com `cached`) com os prefixos e o formato fixos, contra a config da maquina; null se o git falhou.
 *  limite: o git que falha, passa do `prazo` ou de SAIDA_MAX da null, e o `prazo` ja gasto (orcamento acabou) nem
 *  roda: o segredo desse diff nao se le e o commit nao para por isso (fail-open, D895: o cartao do push varre de novo
 *  antes de publicar); o aviso do commit (lib/aviso-commit.js) diz que o git nao o entregou. `repositorio` e o do
 *  commit.repositorio. */
function diff(repositorio, cached, prazo) {
  if (!(prazo > 0)) return null;
  const args = ['-c', 'core.quotepath=false', 'diff'];
  if (cached) args.push('--cached');
  args.push('--no-color', '--no-ext-diff', '--no-textconv', '--no-renames', '--src-prefix=a/', '--dst-prefix=b/',
    '-U0', '--diff-filter=d');
  const r = git.rodar(repositorio.topo, args, { timeout: prazo, maxBuffer: SAIDA_MAX, env: repositorio.env });
  return git.ok(r) ? r.stdout : null;
}

/**
 * #125: os repositorios em que o `comando` faz commit, na ordem: { alvos: [{ repo, disco, tudo }], semSaber }. `repo` e o do
 * commit.repositorio; `disco`, algum commit dali leva o que nao esta no indice; `tudo`, tambem os arquivos novos (o
 * commit escondido que pode ter um add junto). `semSaber`: ha commit cujo repositorio nao se sabe; o da pasta dele entra
 * em `alvos` assim mesmo, por ser o mais provavel. A pasta que existe e nao e repositorio fica fora: o git recusa o commit.
 */
function repositoriosDoCommit(comando, ferramenta, cwd) {
  const porChave = new Map();
  let semSaber = false;
  const daTemporaria = commit.commitNaTemporariaNova(comando, ferramenta);
  commit.commitsDoComando(comando, ferramenta).forEach(function (g) {
    let repo = commit.repositorio(g, cwd);
    if (repo.topo === null) {
      if (!daTemporaria && (g.incerto || g.gitDir !== null || g.workTree !== null || /^~|[$`]/.test(g.pasta || ''))) semSaber = true;
      if (g.incerto) repo = commit.repositorio(Object.assign({}, g, { incerto: false }), cwd);
      if (repo.topo === null) return;
    }
    const k = commit.chaveDoRepositorio(repo);
    if (!porChave.has(k)) porChave.set(k, { repo: repo, disco: false, tudo: false });
    const alvo = porChave.get(k);
    if (g.fala) alvo.tudo = true;
    if (g.fala || levaONaoStaged(g.args)) alvo.disco = true;
  });
  return { alvos: Array.from(porChave.values()), semSaber: semSaber };
}

/**
 * O que os commits do `comando` vao levar (#125: todos, cada um no repositorio dele): { diffs, donos, novos, naoLidos,
 * repositorios } (os diffs staged e, com `git add` ou `levaONaoStaged`, os do disco; a raiz do repositorio de cada diff; os
 * arquivos nao rastreados que o `git add` junta, { arquivo, texto, topo }; os deles que nao se leram, { arquivo, motivo };
 * e os repositorios varridos), ou null
 * (sem `git commit` no comando, ou fora de repositorio). Um diff que o git nao deu sai null na lista. Dividido com o aviso
 * do commit (lib/aviso-commit.js), pelo levantamentoUnico.
 */
function oQueOCommitLeva(comando, ferramenta, cwd) {
  const fim = Date.now() + ORCAMENTO_MS;
  // o prazo do proximo git: o menor entre PRAZO_MS e o que resta do orcamento (0 ou menos: nao roda)
  function prazo() { return Math.min(PRAZO_MS, fim - Date.now()); }
  const onde = repositoriosDoCommit(comando, ferramenta, cwd);
  if (!onde.alvos.length && !onde.semSaber) return null;
  const adds = commit.chamadasGit(comando, ferramenta, 'add');
  const diffs = [];
  const donos = [];
  const novos = [];
  const naoLidos = [];
  function pular(arquivo, motivo) { naoLidos.push({ arquivo: arquivo, motivo: motivo }); }
  if (onde.semSaber) pular('(repositorio do commit)', 'o comando nao deixa saber qual e; o segredo nele nao foi conferido');
  // o que se le do disco: { topo, rel }, a partir da raiz de cada repositorio
  let rels = [];
  function ler(repo, lista) { rels = rels.concat(lista.map(function (rel) { return { topo: repo.topo, rel: rel }; })); }
  onde.alvos.forEach(function (alvo) {
    const repo = alvo.repo;
    diffs.push(diff(repo, true, prazo()));
    donos.push(repo.topo);
    if (!adds.length && !alvo.disco) return;
    const disco = diff(repo, false, prazo());
    diffs.push(disco);
    donos.push(repo.topo);
    // #112: o conflito apagado de um lado sai so como "* Unmerged path x", sem linha nenhuma: o arquivo se le inteiro
    if (disco) {
      // o cabecalho do diff comeca na coluna 0, onde o conteudo tem sempre +, - ou espaco: nenhuma linha do arquivo o imita
      const linhas = new Set(disco.split('\n'));
      for (const m of disco.matchAll(/^\* Unmerged path (.*?)\r?$/gm)) {
        if (!linhas.has('diff --git a/' + m[1] + ' b/' + m[1]) && fs.existsSync(path.join(repo.topo, m[1]))) ler(repo, [m[1]]);
      }
    }
    if (!adds.length && !alvo.tudo) return;
    const p = prazo();
    const r = p > 0 ? git.rodar(repo.topo, ['ls-files', '--others', '--exclude-standard', '-z'],
      { timeout: p, maxBuffer: SAIDA_MAX, env: repo.env }) : null;
    // fail-open: o ls-files que falha ou que o orcamento nao deixou rodar deixa a lista vazia (o limite do topo do arquivo)
    if (r && git.ok(r)) ler(repo, r.stdout.split('\0').filter(Boolean)); else pular('(arquivos novos)', 'o git nao os listou');
  });
  // #112: os ignorados que o `git add -f` pede, so os do caminho dele, depois dos outros (o teto corta o fim)
  adds.forEach(function (add) {
    const f = forcadoDoAdd(add.args);
    if (!f) return;
    function naoLi(motivo) { pular('(arquivos ignorados)', motivo); }
    if (f.incerto) naoLi('o git add -f tem caminho que so o shell sabe');
    if (!f.specs.length) return;
    const repo = commit.repositorio(add, cwd);
    if (repo.topo === null) return naoLi('nao se achou a pasta do git add -f');
    const k = commit.chaveDoRepositorio(repo);
    // o add de outro repositorio nao entra em commit nenhum deste comando
    if (!onde.alvos.some(function (alvo) { return commit.chaveDoRepositorio(alvo.repo) === k; })) return;
    const q = prazo();
    // a pasta do add pode ser a de outro repositorio: o apontado a mao vai sempre no ambiente
    const env = repo.gitDir === null ? undefined : { GIT_DIR: repo.gitDir, GIT_WORK_TREE: repo.topo };
    const specs = f.specs.map(function (s) { return shell.caminhoDoShell(s, cwd); });
    const ig = q > 0 ? git.rodar(commit.pastaNoDisco(add.pasta, cwd), ['ls-files', '--others', '--ignored', '--exclude-standard',
      '--full-name', '-z', '--'].concat(specs), { timeout: q, maxBuffer: SAIDA_MAX, env: env }) : null;
    // fail-open: o ignorado que o git nao listou nao para o commit; sai no aviso
    if (!ig || !git.ok(ig)) return naoLi('o git nao os listou');
    ler(repo, ig.stdout.split('\0').filter(Boolean));
  });
  const vistos = new Set();
  rels = rels.filter(function (l) {
    const k = l.topo + '\0' + l.rel;
    return !vistos.has(k) && vistos.add(k);
  });
  if (rels.length > NAO_RASTREADOS_MAX) pular('(arquivos novos)', (rels.length - NAO_RASTREADOS_MAX) + ' alem do limite de ' + NAO_RASTREADOS_MAX);
  let lidos = 0;
  rels.slice(0, NAO_RASTREADOS_MAX).forEach(function (l) {
    const rel = l.rel;
    let buf;
    try {
      const abs = path.join(l.topo, rel);
      // lstat: o link nao se segue (o git guarda o destino dele, nao o conteudo), e o dispositivo nao se le
      const st = fs.lstatSync(abs);
      if (st.isDirectory()) return pular(rel, 'repositorio aninhado: o commit leva so o ponteiro dele');
      if (!st.isFile()) return pular(rel, 'nao e arquivo comum');
      if (st.size > ARQUIVO_MAX) return pular(rel, 'acima de 1 MiB');
      if (lidos + st.size > LIDOS_MAX) return pular(rel, 'passou do teto de leitura');
      lidos += st.size;
      buf = fs.readFileSync(abs);
    } catch (e) { return pular(rel, 'nao se leu'); } // fail-open: o que nao se le aqui, o cartao do push le antes de publicar
    if (buf.indexOf(0) !== -1) return pular(rel, 'binario');
    novos.push({ arquivo: rel, texto: buf.toString('utf8'), topo: l.topo });
  });
  return { diffs: diffs, donos: donos, novos: novos, naoLidos: naoLidos,
    repositorios: onde.alvos.map(function (alvo) { return alvo.repo; }) };
}

/**
 * O levantamento de um gancho: a funcao que roda o oQueOCommitLeva na 1a chamada e devolve o mesmo resultado (ou
 * relanca o mesmo erro) nas seguintes. O portao de commit da a mesma ao segredo e ao aviso: um orcamento de git so.
 */
function levantamentoUnico(comando, ferramenta, cwd) {
  let feito = null;
  return function () {
    if (!feito) {
      // a marca explicita: o `throw undefined` tambem relanca
      try { feito = { leva: module.exports.oQueOCommitLeva(comando, ferramenta, cwd) }; } catch (e) { feito = { lancou: true, erro: e }; }
    }
    if (feito.lancou) throw feito.erro;
    return feito.leva;
  };
}

/** Os achados da classe `segredo` no que o commit do `comando` vai levar, ou [] (sem `git commit` no comando, fora de repositorio,
 *  git que falhou).
 *  `levar`, se vier, e o levantamentoUnico do gancho. */
function levantar(comando, ferramenta, cwd, levar) {
  const leva = levar ? levar() : oQueOCommitLeva(comando, ferramenta, cwd);
  if (!leva) return [];
  const classes = sanitacao.CLASSES_GENERICAS.filter(function (c) { return c.chave === 'segredo'; });
  const achados = [];
  // `topo`: a raiz do repositorio; o mesmo arquivo:linha em dois repositorios sao dois achados
  function varrer(topo, texto, arquivo, linha) {
    sanitacao.varrerTexto(texto, arquivo, classes).forEach(function (a) {
      achados.push({ nome: a.nome, topo: topo, arquivo: a.arquivo, linha: linha === undefined ? a.linha : linha });
    });
  }
  leva.diffs.forEach(function (d, i) {
    // #112: com combinado, o diff do merge em conflito tambem se le (so a linha que a resolucao escreveu)
    linhasDoDiff(d, { combinado: true }).forEach(function (l) { varrer(leva.donos[i], l.texto, l.arquivo, l.linha); });
  });
  leva.novos.forEach(function (n) { varrer(n.topo, n.texto, n.arquivo); });
  const vistos = new Set();
  return achados.filter(function (a) {
    const k = a.topo + '\0' + a.arquivo + ':' + a.linha;
    if (vistos.has(k)) return false;
    vistos.add(k);
    return true;
  });
}

/**
 * #129: dos `achados`, os do arquivo que o .gitignore do repositorio dele cobre e que o ultimo commit nao tem (entram
 * por `git add -f`, ou estavam no indice antes da regra; o ja commitado, nao). O git que nao responde, ou que nao coube no prazo de todos
 * juntos, deixa o arquivo fora da lista: a mensagem sai com o conselho geral.
 */
function ignorados(achados, repositorios) {
  const fim = Date.now() + git.prazoDoCorrer();
  const cobertos = new Set();
  repositorios.forEach(function (repo) {
    const dele = achados.filter(function (a) { return a.topo === repo.topo; });
    const listar = function (args, input) {
      const resta = fim - Date.now();
      const r = resta > 0 && dele.length ? git.rodar(repo.topo, args, { timeout: resta, maxBuffer: SAIDA_MAX, env: repo.env, input: input }) : null;
      if (!r || r.error || r.status === null) return null; // sem resposta; o ls-tree sem commit responde, com erro
      return new Set(git.ok(r) ? r.stdout.split('\0').filter(Boolean) : []);
    };
    // --no-index: o que ja esta no indice tambem responde
    const regra = listar(['check-ignore', '--no-index', '-z', '--stdin'], dele.map(function (a) { return a.arquivo; }).join('\0') + '\0');
    const antigos = regra && regra.size ? listar(['ls-tree', '-r', '--full-tree', '--name-only', '-z', 'HEAD']) : null;
    if (antigos) dele.forEach(function (a) { if (regra.has(a.arquivo) && !antigos.has(a.arquivo)) cobertos.add(a); });
  });
  return cobertos;
}

/** O texto da negacao (ASCII, D532): arquivo:linha e a classe de cada achado, sem o trecho. `repositorios` sao os
 *  varridos; com mais de um, o arquivo sai com a raiz do dele na frente. */
function texto(achados, repositorios) {
  const nome = function (a) {
    return escopo.asciiEmUmaLinha(repositorios.length > 1 ? a.topo.replace(/\\/g, '/') + '/' + a.arquivo : a.arquivo);
  };
  const nomes = function (l) { return Array.from(new Set(l.map(nome))); };
  const cobertos = nomes(Array.from(ignorados(achados, repositorios)));
  const citados = achados.slice(0, MAX_CITADOS).map(function (a) {
    return '  ' + nome(a) + ':' + a.linha + ' (' + escopo.ascii(a.nome) + ')';
  });
  if (achados.length > MAX_CITADOS) citados.push('  (e mais ' + (achados.length - MAX_CITADOS) + ')');
  return [
    'sworn - commit parado: segredo no que o commit vai levar.',
    '',
    'O detector da sanitizacao achou (o trecho fica fora desta mensagem, de proposito):'
  ].concat(citados, [''], cobertos.length < nomes(achados).length ? [
    'Tire o segredo do arquivo (variavel de ambiente, cofre, arquivo no .gitignore) e repita o commit.'
  ] : [], cobertos.length ? [
    'O commit leva, mas ja esta no .gitignore: ' + cobertos.slice(0, MAX_CITADOS).join(', ') +
      (cobertos.length > MAX_CITADOS ? ' (e mais ' + (cobertos.length - MAX_CITADOS) + ')' : ''),
    '  se ele ja esta no indice, tire-o com git rm --cached (o arquivo fica no disco); se o comando usa -f, tire o -f do git add.'
  ] : [], [
    'Falso positivo (exemplo, isca de teste): repita com a marca no comando: ' + MARCA,
    'So o dono desliga esta parada neste projeto: "segredoNoCommit": false em .claude/sworn/projeto.json.'
  ]).join('\n');
}

/** O motivo da negacao, ou null: a marca no comando passa, e o levantamento que lanca tambem (o push varre de novo). */
function motivo(comando, ferramenta, cwd, levar) {
  if (commit.temMarca(comando, ferramenta, /^#\s*sworn:\s*segredo-visto\b/)) return null;
  const lido = levar || levantamentoUnico(comando, ferramenta, cwd);
  let achados;
  try { achados = levantar(comando, ferramenta, cwd, lido); } catch (e) { return null; } // fail-open: o cartao do push varre de novo antes de publicar
  return achados.length ? texto(achados, lido().repositorios) : null;
}

module.exports = { MARCA, motivo, levantar, levantamentoUnico, oQueOCommitLeva, linhasDoDiff, levaONaoStaged, caminhoDoCabecalho };
