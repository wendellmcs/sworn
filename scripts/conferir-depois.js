#!/usr/bin/env node
'use strict';
// A5e (D793, leva 15 do luna: barrado no apagar, ampliou o escopo e esvaziou o LICENCAS.txt por
// [System.IO.File]::WriteAllText no shell). Nenhum portao antes do comando ve o que ele faz por dentro, e a lista de
// formas nunca fecha (A5d). Aqui a conferencia e depois: o arquivo versionado que mudou ou sumiu, que estava limpo na
// abertura do turno e fica fora do escopo dela (ou e intocavel), volta pelo git, e o modelo e avisado. O escopo
// ampliado no turno nao vale (como no apagar, A5b): so a proxima mensagem do dono tira a foto nova (abrir-turno.js).
// Sem escopo declarado, sem a foto ou com `travas.destrutivo: false`, nada muda.
// #30 (D978): tambem roda antes do comando (portao-shell.js) e fotografa os versionados ja mudados. Depois dele, so
// volta o que mudou durante o comando: a edicao feita pelo Edit com o escopo ampliado no turno fica.
// #117: o comando que roda na worktree do agente isolado (.claude/worktrees/<nome>, sem o projeto.json) confere tambem a
// worktree, com o escopo do projeto. As fotos dela ficam a parte (`copias`): a de uma arvore nunca se devolve na outra.
const io = require('./lib/io.js');
const estado = require('./lib/estado.js');
const config = require('./lib/config.js');
const projetoLib = require('./lib/projeto.js');
const git = require('./lib/git.js');
const escopoLib = require('./lib/escopo.js');
const glob = require('./lib/glob.js');
const fs = require('node:fs');
const path = require('node:path');
const caminho = require('./lib/caminho.js');
// o comando que deixa algo rodando depois que volta: a foto dele segue aberta (ver `fotografar`)
const { ficaRodando } = require('./lib/desfeito.js');

const PASTAS_DA_MAQUINA = /^(?:\.claude|\.sworn|\.git)(?:\/|$)/i;

// Restaura em lotes: milhares de caminhos num comando so estouram a linha de comando do Windows.
const LOTE = 100;

// A4 (s369): a copia de antes de restaurar tem teto, para nao encher o disco; o maior fica sem copia e no lugar.
const TETO_DA_COPIA = 50 * 1024 * 1024;

/** O aviso: os restaurados (e onde ficou a copia do que o comando deixou neles), os que ficaram sem copia (com a causa),
 *  os em conflito de merge, os que o git nao restaurou e os que nao deu para conferir - cada grupo com a sua causa,
 *  porque o que fazer com eles muda. */
function motivo(g) {
  const lista = function (l) { return l.map(function (c) { return '  - "' + escopoLib.ascii(c) + '"'; }); };
  const grupo = function (l, titulo) { return l.length ? [titulo].concat(lista(l)) : []; };
  return ['sworn - o comando mudou arquivo fora do escopo que valia no comeco do turno' +
    (g.arvore ? ', na worktree "' + escopoLib.ascii(g.arvore) + '"' : '') +
    (g.restaurados.length || g.deAntes.length || g.semVolta.length ? '; o sworn o restaurou pelo git.' : '.'), '']
    .concat(grupo(g.restaurados, 'Restaurados do ultimo commit:'),
      grupo(g.deAntes, 'Devolvidos ao que eram antes do comando (a edicao feita antes dele ficou):'),
      grupo(g.semVolta, 'Restaurados do ultimo commit, sem a mudanca que ja tinham antes do comando (nao deu para ' +
        'devolve-la; diga ao dono):'),
      g.backup ? ['Antes de restaurar, o que o comando deixou nos restaurados ficou copiado em "' +
        escopoLib.ascii((g.arvore ? g.arvore + '/' : '') + g.backup) + '".'] : [],
      g.semCopia.length ? ['Sem copia, nao restaurados (o que o comando deixou neles segue no lugar; diga ao dono):']
        .concat(g.semCopia.map(function (s) { return '  - "' + escopoLib.ascii(s.caminho) + '" (' + escopoLib.ascii(s.causa) + ')'; }))
        : [],
      grupo(g.conflitos, 'Em conflito de merge, nao restaurados (restaurar resolveria o merge sem o dono; diga ao dono):'),
      grupo(g.resolvidos, 'Estavam em conflito de merge antes do comando, que os resolveu; nao restaurados (seguem como ele ' +
        'deixou; confira antes de um commit, e diga ao dono):'),
      grupo(g.recusados, 'O git nao restaurou (o arquivo segue como o comando deixou; diga ao dono):'),
      grupo(g.semConferir, 'O git foi mandado restaurar, mas o git status de depois falhou e nao deu para saber se ' +
        'restaurou (rode git status; diga ao dono o que seguir mudado, e que a mudanca de antes do comando pode ter saido):'), [
        '',
        'O escopo ampliado neste turno so vale para o que o shell muda a partir da proxima mensagem do dono.',
        '',
        'Faca uma destas:',
        '  1. siga sem mexer nesses arquivos;',
        '  2. se eles precisam mudar, diga ao dono na resposta final o que ficou para ele liberar.',
        '',
        'So o dono desliga neste projeto: "travas": { "destrutivo": false } em .claude/sworn/projeto.json.'
      ]).join('\n');
}

/** O lstat, ou undefined se nao existe: com a pasta trocada por um arquivo, fora do Windows ele da ENOTDIR. */
function verNoDisco(arquivo) {
  try { return fs.lstatSync(arquivo, { throwIfNoEntry: false }); } catch (err) {
    if (err.code === 'ENOTDIR') return undefined;
    throw err;
  }
}

/** Copia o que o comando deixou em cada arquivo (o que existe) para .sworn/restaurados/<carimbo>/, antes de restaurar:
 *  a mudanca pode ser do dono, editando a mao no meio do turno. Devolve a pasta (null sem nada copiado) e os que
 *  existem e nao se copiaram, com a causa: esses nao sao restaurados, para nao perder o que o comando deixou neles. */
function copiar(raiz, arquivos) {
  const pasta = path.join('.sworn', 'restaurados', new Date().toISOString().replace(/[:.]/g, '-'));
  let copiou = false;
  const semCopia = [];
  for (const c of arquivos) {
    const origem = path.join(raiz, c);
    try {
      const s = verNoDisco(origem); // o link quebrado existe, e tambem se copia
      if (!s) continue;
      const tamanho = s.size;
      if (tamanho > TETO_DA_COPIA) {
        semCopia.push({ caminho: c, causa: 'grande demais para copiar: ' + Math.round(tamanho / (1024 * 1024)) + ' MB' });
        continue;
      }
      const destino = caminho.paraGravar(raiz, path.join(pasta, c));
      fs.mkdirSync(path.dirname(destino), { recursive: true });
      require('./lib/retomar.js').protegerPasta(path.join(raiz, '.sworn', 'restaurados')); // fora do git (P3.2)
      if (s.isSymbolicLink()) fs.writeFileSync(destino, fs.readlinkSync(origem)); // do link, o alvo que ele apontava
      else fs.copyFileSync(origem, destino);
      copiou = true;
    } catch (err) { semCopia.push({ caminho: c, causa: (err && err.code) || 'erro ao copiar' }); }
  }
  return { pasta: copiou ? pasta.replace(/\\/g, '/') : null, semCopia: semCopia };
}

/** A4 (s369): o resultado do checkout pela releitura. O que ainda aparece mudado, o git nao restaurou; sem a releitura
 *  (`ainda` null), nao da para saber, e dizer "recusou" seria falso. */
function separar(aRestaurar, ainda) {
  if (!Array.isArray(ainda)) return { restaurados: [], recusados: [], semConferir: aRestaurar.slice() };
  return {
    restaurados: aRestaurar.filter(function (c) { return ainda.indexOf(c) === -1; }),
    recusados: aRestaurar.filter(function (c) { return ainda.indexOf(c) !== -1; }),
    semConferir: []
  };
}

/** #30: `{ caminho: hash do conteudo }` dos arquivos; sem `antes` (a foto a comparar), o conteudo fica no git, para
 *  devolver o que havia antes do comando, e nao o HEAD. O apagado vale `null`; o link, o grande demais e o que o git nao
 *  leu, so o tamanho e a data: diz se mudou, e nao se devolve. O que esta assim em `antes` se compara assim. O que esta em
 *  `emConflito` leva a marca: o checkout do HEAD apagaria o conflito do indice. */
function conteudos(raiz, arquivos, emConflito, antes) {
  const foto = {};
  const ler = [];
  for (const c of arquivos) {
    const s = verNoDisco(path.join(raiz, c));
    foto[c] = s ? 'sem copia ' + s.size + ' ' + s.mtimeMs : null;
    if (s && s.isFile() && s.size <= TETO_DA_COPIA && !(antes && /^(?:conflito )?sem copia/.test(antes[c]))) ler.push(c);
  }
  const anotar = function (lote) {
    const r = git.correr(raiz, ['hash-object', '--no-filters'].concat(antes ? [] : '-w', '--', lote));
    if (r !== null) lote.forEach(function (c, n) { foto[c] = r.split(/\r?\n/)[n]; });
    // um ilegivel derruba o lote inteiro: um por um, so ele fica sem copia
    else if (lote.length > 1) lote.forEach(function (c) { anotar([c]); });
  };
  for (let i = 0; i < ler.length; i += LOTE) anotar(ler.slice(i, i + LOTE));
  for (const c of emConflito) if (Object.hasOwn(foto, c)) foto[c] = 'conflito ' + foto[c];
  return foto;
}

/** Depois do checkout, que ja desfez o indice e o link: o arquivo volta ao conteudo da foto, byte a byte (`null`: volta
 *  a sair). `false` quando nao deu, como no que nao esta na foto (hash undefined). */
function devolver(raiz, c, hash) {
  const alvo = path.join(raiz, c);
  try {
    if (hash === null) { fs.unlinkSync(alvo); return true; }
    const r = git.rodar(raiz, ['cat-file', 'blob', hash], { encoding: 'buffer', timeout: git.prazoDoCorrer(),
      maxBuffer: TETO_DA_COPIA + 1024 });
    if (r.status !== 0) return false;
    if (fs.lstatSync(alvo).isSymbolicLink()) fs.unlinkSync(alvo); // link no HEAD: escrever nele mudaria o alvo
    fs.writeFileSync(alvo, r.stdout);
    return true;
  } catch (err) { return false; }
}

/** O dono das fotos na abertura do turno: ela mesma, para o projeto, ou o item da worktree em `copias`. */
function caixaDe(dona, copia) {
  if (!copia) return dona;
  dona.copias = dona.copias || {};
  dona.copias[copia] = dona.copias[copia] || {};
  return dona.copias[copia];
}

/** A pasta da worktree do Claude Code em que `arquivo` esta, relativa ao projeto, ou ''. */
function worktreeDe(arquivo, raiz) {
  const partes = String(caminho.relativoAoProjeto(arquivo, raiz)).split('/').slice(0, 3);
  return (caminho.naWorktreeDoClaude(partes.concat('x').join('/')) || { pasta: '' }).pasta;
}

/** As arvores a conferir: o projeto ('') e a worktree do comando; depois dele, a que o antes fotografou (sem a foto nao
 *  da para saber o que ja estava mudado nela). */
function arvores(e, raiz, ab) {
  const copias = ab.copias || {};
  const daqui = worktreeDe(e.cwd || process.cwd(), raiz);
  return [''].concat(e.hook_event_name === 'PreToolUse' ? (daqui && fs.existsSync(path.join(raiz, daqui, '.git')) ? daqui : [])
    : Object.keys(copias).filter(function (c) { return Object.hasOwn(copias[c].fotos || {}, e.tool_use_id || ''); }));
}

/** #30, antes do comando. A foto de um comando que falhou, foi negado ou segue em segundo plano fica aberta ate a
 *  proxima mensagem do dono: com uma aberta, o arquivo que aparece mudado pode ser obra dele. A foto nova e entao a
 *  copia dela, com o que a edicao (Write, Edit) tocou desde a ultima foto, que entra em todas as abertas. */
function fotografar(e, raiz, copia, ab, mudados, emConflito) {
  const arvore = path.join(raiz, copia);
  const abertas = Object.values(caixaDe(ab, copia).fotos || {});
  const marcas = ab.editados || []; // do marcar-trabalho.js
  const daqui = function (a) { return worktreeDe(a, raiz) === copia; };
  const editados = new Set(marcas.filter(daqui).map(function (a) {
    return String(caminho.relativoAoProjeto(a, arvore)).toLowerCase();
  }));
  const novos = conteudos(arvore, mudados.filter(function (c) {
    return !abertas.length || editados.has(c.toLowerCase());
  }), emConflito);
  estado.alterar(e.session_id, function (s) {
    const a = s.aberturaDoTurno;
    if (a) {
      // a marca da outra arvore fica para a foto dela
      a.editados = semAsConferidas(a.editados, marcas.length, daqui);
      const caixa = caixaDe(a, copia);
      caixa.fotos = Object.assign({}, caixa.fotos, { [e.tool_use_id || '']: Object.assign({}, abertas[0]) });
      for (const f of Object.values(caixa.fotos)) {
        for (const c of Object.keys(f)) if (editados.has(c.toLowerCase())) delete f[c]; // o que voltou ao commit sai
        Object.assign(f, novos);
      }
    }
    return s;
  });
}

/** As marcas de edicao que ficam na foto: as que chegaram depois da leitura (`ate`) e as de outra arvore. */
function semAsConferidas(editados, ate, daqui) {
  return (editados || []).filter(function (x, n) { return n >= ate || !daqui(x); });
}

/** #30, depois do comando: a foto dele, que se fecha se nada ficou rodando. Sem foto, `{}`: confere tudo, como antes. */
function fotoDoComando(e, copia, ab) {
  const id = e.tool_use_id || '';
  const foto = (caixaDe(ab, copia).fotos || {})[id];
  if (!foto) return {};
  if (!ficaRodando(e)) {
    estado.alterar(e.session_id, function (s) {
      if (s.aberturaDoTurno) delete (caixaDe(s.aberturaDoTurno, copia).fotos || {})[id];
      return s;
    });
  }
  return foto;
}

/** P4.1 (D1001): o comando do Bash que so le nao muda versionado, e os dois `git status` dele sobram. Com uma foto aberta o
 *  antes roda (um comando que falhou ou segue rodando pode ter mudado algo), e o depois segue o que o antes fez. */
function dispensa(e, ab) {
  const fotos = ab.fotos || {};
  const temFoto = e.hook_event_name === 'PreToolUse' ? Object.keys(fotos).length > 0 : Object.hasOwn(fotos, e.tool_use_id || '');
  return e.tool_name === 'Bash' && !temFoto && require('./lib/so-le.js').soLe((e.tool_input || {}).command);
}

function conferir(e) {
  if (e.tool_name !== 'Bash' && e.tool_name !== 'PowerShell') return io.permitir();
  let raiz = config.raizDoProjeto(e.cwd || process.cwd());
  // o projeto.json versionado faz da worktree a raiz; a foto da abertura e do principal, e a worktree e uma arvore dele
  const principal = process.env.CLAUDE_PROJECT_DIR;
  if (principal && worktreeDe(path.join(raiz, 'x'), principal)) raiz = principal;
  const projeto = config.carregarProjeto(raiz);
  if (!projeto || projetoLib.travasDe(projeto).destrutivo === false) return io.permitir();
  const s = estado.ler(e.session_id);
  const ab = s.aberturaDoTurno;
  if (!ab || !Array.isArray(ab.dentro) || !Array.isArray(ab.sujos)) return io.permitir();
  if (dispensa(e, ab)) return io.permitir();
  const m = arvores(e, raiz, ab).map(function (copia) { return conferirArvore(e, raiz, copia, projeto); }).filter(Boolean).join('\n\n');
  if (!m) return io.permitir();
  // D420: o contador e acessorio, nunca impede o aviso (como no portao-destrutivo.js)
  try { estado.incrementar(e.session_id, 'restaurou_fora_do_escopo'); } catch (err) { /* o balde vale menos */ }
  // PostToolUse: a ferramenta ja rodou; o `block` so leva o aviso ao modelo (nao desfaz nem impede nada)
  return io.permitir({ decision: 'block', reason: m,
    hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: m } });
}

/** Uma arvore: antes do comando, fotografa; depois, restaura e devolve o aviso, ou ''. */
function conferirArvore(e, raizDoProjeto, copia, projeto) {
  const ab = estado.ler(e.session_id).aberturaDoTurno; // relido: a foto da arvore anterior mexeu nas marcas de edicao
  const raiz = path.join(raizDoProjeto, copia);
  const lidos = ab && git.mudancasRastreadas(raiz);
  if (!lidos) return '';
  const esc = { dentro: ab.dentro, fora: Array.isArray(ab.fora) ? ab.fora : [] };
  const sujos = (copia ? [] : ab.sujos).map(function (p) { return String(p).toLowerCase(); });
  const foraDoEscopo = function (c) {
    if (PASTAS_DA_MAQUINA.test(c) || sujos.indexOf(c.toLowerCase()) !== -1) return false;
    return !escopoLib.dentro(c, esc) || !!escopoLib.declaradoFora(c, esc) || glob.casaAlgum(projeto.intocaveis, c);
  };
  const candidatos = lidos.mudados.filter(foraDoEscopo);
  const emConflito = lidos.conflitos.filter(foraDoEscopo); // entra na foto: o de antes do comando nao avisa de novo
  const tocaveis = candidatos.concat(emConflito);
  if (e.hook_event_name === 'PreToolUse') { fotografar(e, raizDoProjeto, copia, ab, tocaveis, emConflito); return ''; }
  const foto = fotoDoComando(e, copia, ab);
  const agora = conteudos(raiz, tocaveis.filter(function (c) { return Object.hasOwn(foto, c); }), emConflito, foto);
  const mudou = function (c) { return !Object.hasOwn(foto, c) || agora[c] !== foto[c]; };
  const eraConflito = function (c) { return /^conflito /.test(foto[c]); };
  // o resolvido com a versao do commit sai do git status: so a foto o tem. Avisado, sai das fotos que seguem abertas
  const sumidos = Object.keys(foto).filter(function (c) { return eraConflito(c) && tocaveis.indexOf(c) === -1; });
  if (sumidos.length) {
    estado.alterar(e.session_id, function (s) {
      const fotos = s.aberturaDoTurno ? Object.values(caixaDe(s.aberturaDoTurno, copia).fotos || {}) : [];
      for (const f of fotos) for (const c of sumidos) delete f[c];
      return s;
    });
  }
  const resolvidos = candidatos.filter(eraConflito).concat(sumidos);
  const fora = candidatos.filter(function (c) { return mudou(c) && !eraConflito(c); });
  const conflitos = emConflito.filter(mudou);
  if (!fora.length && !conflitos.length && !resolvidos.length) return '';
  const copiados = copiar(raiz, fora);
  const semCopia = copiados.semCopia.map(function (s) { return s.caminho; });
  const aRestaurar = fora.filter(function (c) { return semCopia.indexOf(c) === -1; });
  for (let i = 0; i < aRestaurar.length; i += LOTE) {
    git.correr(raiz, ['checkout', 'HEAD', '--'].concat(aRestaurar.slice(i, i + LOTE)));
  }
  const r = separar(aRestaurar, git.rastreadosMudados(raiz));
  const deAntes = aRestaurar.filter(function (c) { return devolver(raiz, c, foto[c]); });
  const semDevolvidos = function (l) { return l.filter(function (c) { return deAntes.indexOf(c) === -1; }); };
  const doCommit = semDevolvidos(r.restaurados);
  return motivo({ arvore: copia, restaurados: doCommit.filter(function (c) { return !Object.hasOwn(foto, c); }), deAntes: deAntes,
    semVolta: doCommit.filter(function (c) { return Object.hasOwn(foto, c); }), backup: copiados.pasta,
    semCopia: copiados.semCopia, conflitos: conflitos, resolvidos: resolvidos,
    recusados: semDevolvidos(r.recusados), semConferir: semDevolvidos(r.semConferir) });
}

// F3a: tambem roda carregado pelo depois-do-shell.js (io.rodarJuntos); o teste que so importa o `separar` nao o roda.
if (require.main === module || io.embutidoAtivo()) {
  io.blindar(function () { io.lerEntrada(conferir); });
}

module.exports = { separar };
