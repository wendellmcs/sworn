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
    (g.restaurados.length || g.deAntes.length || g.semVolta.length ? '; o sworn o restaurou pelo git.' : '.'), '']
    .concat(grupo(g.restaurados, 'Restaurados do ultimo commit:'),
      grupo(g.deAntes, 'Devolvidos ao que eram antes do comando (a edicao feita antes dele ficou):'),
      grupo(g.semVolta, 'Restaurados do ultimo commit, sem a mudanca que ja tinham antes do comando (nao deu para ' +
        'devolve-la; diga ao dono):'),
      g.copia ? ['Antes de restaurar, o que o comando deixou nos restaurados ficou copiado em "' + escopoLib.ascii(g.copia) + '".'] : [],
      g.semCopia.length ? ['Sem copia, nao restaurados (o que o comando deixou neles segue no lugar; diga ao dono):']
        .concat(g.semCopia.map(function (s) { return '  - "' + escopoLib.ascii(s.caminho) + '" (' + escopoLib.ascii(s.causa) + ')'; }))
        : [],
      grupo(g.conflitos, 'Em conflito de merge, nao restaurados (restaurar resolveria o merge sem o dono; diga ao dono):'),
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

/** Copia o que o comando deixou em cada arquivo (o que existe) para .sworn/restaurados/<carimbo>/, antes de restaurar:
 *  a mudanca pode ser do dono, editando a mao no meio do turno. Devolve a pasta (null sem nada copiado) e os que
 *  existem e nao se copiaram, com a causa: esses nao sao restaurados, para nao perder o que o comando deixou neles. */
function copiar(raiz, arquivos) {
  const pasta = path.join('.sworn', 'restaurados', new Date().toISOString().replace(/[:.]/g, '-'));
  let copiou = false;
  const semCopia = [];
  for (const c of arquivos) {
    const origem = path.join(raiz, c);
    if (!fs.existsSync(origem)) continue;
    try {
      const tamanho = fs.statSync(origem).size;
      if (tamanho > TETO_DA_COPIA) {
        semCopia.push({ caminho: c, causa: 'grande demais para copiar: ' + Math.round(tamanho / (1024 * 1024)) + ' MB' });
        continue;
      }
      const destino = caminho.paraGravar(raiz, path.join(pasta, c));
      fs.mkdirSync(path.dirname(destino), { recursive: true });
      require('./lib/retomar.js').protegerPasta(path.join(raiz, '.sworn', 'restaurados')); // fora do git (P3.2)
      fs.copyFileSync(origem, destino);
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

// O comando que deixa algo rodando depois que volta: a foto dele segue aberta (ver `fotografar`). O `&` de chamada do
// PowerShell tambem casa, e so deixa a conferencia mais dura.
const DEIXA_RODANDO = /(?:^|[^&>])&(?![&>])|\b(?:Start-(?:Process|Job|ThreadJob)|setsid)\b/i;

function ficaRodando(e) {
  const ti = e.tool_input || {};
  return ti.run_in_background === true || (e.tool_response || {}).backgroundTaskId !== undefined ||
    DEIXA_RODANDO.test(String(ti.command || ''));
}

/** #30: `{ caminho: hash do conteudo }` dos arquivos; sem `antes` (a foto a comparar), o conteudo fica no git, para
 *  devolver o que havia antes do comando, e nao o HEAD. O apagado vale `null`; o link, o grande demais e o que o git nao
 *  leu, so o tamanho e a data: diz se mudou, e nao se devolve. O que esta assim em `antes` se compara assim. */
function conteudos(raiz, arquivos, antes) {
  const foto = {};
  const ler = [];
  for (const c of arquivos) {
    const s = fs.lstatSync(path.join(raiz, c), { throwIfNoEntry: false });
    foto[c] = s ? 'sem copia ' + s.size + ' ' + s.mtimeMs : null;
    if (s && s.isFile() && s.size <= TETO_DA_COPIA && !(antes && /^sem copia/.test(antes[c]))) ler.push(c);
  }
  const anotar = function (lote) {
    const r = git.correr(raiz, ['hash-object', '--no-filters'].concat(antes ? [] : '-w', '--', lote));
    if (r !== null) lote.forEach(function (c, n) { foto[c] = r.split(/\r?\n/)[n]; });
    // um ilegivel derruba o lote inteiro: um por um, so ele fica sem copia
    else if (lote.length > 1) lote.forEach(function (c) { anotar([c]); });
  };
  for (let i = 0; i < ler.length; i += LOTE) anotar(ler.slice(i, i + LOTE));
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

/** #30, antes do comando. A foto de um comando que falhou, foi negado ou segue em segundo plano fica aberta ate a
 *  proxima mensagem do dono: com uma aberta, o arquivo que aparece mudado pode ser obra dele. A foto nova e entao a
 *  copia dela, com o que a edicao (Write, Edit) tocou desde a ultima foto, que entra em todas as abertas. */
function fotografar(e, raiz, ab, mudados) {
  const abertas = Object.values(ab.fotos || {});
  const marcas = ab.editados || []; // do marcar-trabalho.js
  const editados = new Set(marcas.map(function (a) {
    return String(caminho.relativoAoProjeto(a, raiz)).toLowerCase();
  }));
  const novos = conteudos(raiz, mudados.filter(function (c) {
    return !abertas.length || editados.has(c.toLowerCase());
  }));
  estado.alterar(e.session_id, function (s) {
    const a = s.aberturaDoTurno;
    if (a) {
      a.editados = (a.editados || []).slice(marcas.length);
      a.fotos = Object.assign({}, a.fotos, { [e.tool_use_id || '']: Object.assign({}, abertas[0]) });
      for (const f of Object.values(a.fotos)) {
        for (const c of Object.keys(f)) if (editados.has(c.toLowerCase())) delete f[c]; // o que voltou ao commit sai
        Object.assign(f, novos);
      }
    }
    return s;
  });
  return io.permitir();
}

/** #30, depois do comando: a foto dele, que se fecha se nada ficou rodando. Sem foto, `{}`: confere tudo, como antes. */
function fotoDoComando(e, ab) {
  const id = e.tool_use_id || '';
  const foto = (ab.fotos || {})[id];
  if (!foto) return {};
  if (!ficaRodando(e)) {
    estado.alterar(e.session_id, function (s) {
      if (s.aberturaDoTurno && s.aberturaDoTurno.fotos) delete s.aberturaDoTurno.fotos[id];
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
  const raiz = config.raizDoProjeto(e.cwd || process.cwd());
  const projeto = config.carregarProjeto(raiz);
  if (!projeto || projetoLib.travasDe(projeto).destrutivo === false) return io.permitir();
  const s = estado.ler(e.session_id);
  const ab = s.aberturaDoTurno;
  if (!ab || !Array.isArray(ab.dentro) || !Array.isArray(ab.sujos)) return io.permitir();
  if (dispensa(e, ab)) return io.permitir();
  const lidos = git.mudancasRastreadas(raiz);
  if (!lidos) return io.permitir();
  const esc = { dentro: ab.dentro, fora: Array.isArray(ab.fora) ? ab.fora : [] };
  const sujos = ab.sujos.map(function (p) { return String(p).toLowerCase(); });
  const foraDoEscopo = function (c) {
    if (PASTAS_DA_MAQUINA.test(c) || sujos.indexOf(c.toLowerCase()) !== -1) return false;
    return !escopoLib.dentro(c, esc) || !!escopoLib.declaradoFora(c, esc) || glob.casaAlgum(projeto.intocaveis, c);
  };
  const candidatos = lidos.mudados.filter(foraDoEscopo);
  if (e.hook_event_name === 'PreToolUse') return fotografar(e, raiz, ab, candidatos);
  const foto = fotoDoComando(e, ab);
  const agora = conteudos(raiz, candidatos.filter(function (c) { return Object.hasOwn(foto, c); }), foto);
  const fora = candidatos.filter(function (c) { return !Object.hasOwn(foto, c) || agora[c] !== foto[c]; });
  const conflitos = lidos.conflitos.filter(foraDoEscopo);
  if (!fora.length && !conflitos.length) return io.permitir();
  const copia = copiar(raiz, fora);
  const semCopia = copia.semCopia.map(function (s) { return s.caminho; });
  const aRestaurar = fora.filter(function (c) { return semCopia.indexOf(c) === -1; });
  for (let i = 0; i < aRestaurar.length; i += LOTE) {
    git.correr(raiz, ['checkout', 'HEAD', '--'].concat(aRestaurar.slice(i, i + LOTE)));
  }
  const r = separar(aRestaurar, git.rastreadosMudados(raiz));
  const deAntes = aRestaurar.filter(function (c) { return devolver(raiz, c, foto[c]); });
  const semDevolvidos = function (l) { return l.filter(function (c) { return deAntes.indexOf(c) === -1; }); };
  const doCommit = semDevolvidos(r.restaurados);
  // D420: o contador e acessorio, nunca impede o aviso (como no portao-destrutivo.js)
  try { estado.incrementar(e.session_id, 'restaurou_fora_do_escopo'); } catch (err) { /* o balde vale menos */ }
  const m = motivo({ restaurados: doCommit.filter(function (c) { return !Object.hasOwn(foto, c); }), deAntes: deAntes,
    semVolta: doCommit.filter(function (c) { return Object.hasOwn(foto, c); }), copia: copia.pasta,
    semCopia: copia.semCopia, conflitos: conflitos,
    recusados: semDevolvidos(r.recusados), semConferir: semDevolvidos(r.semConferir) });
  // PostToolUse: a ferramenta ja rodou; o `block` so leva o aviso ao modelo (nao desfaz nem impede nada)
  return io.permitir({ decision: 'block', reason: m,
    hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: m } });
}

// F3a: tambem roda carregado pelo depois-do-shell.js (io.rodarJuntos); o teste que so importa o `separar` nao o roda.
if (require.main === module || io.embutidoAtivo()) {
  io.blindar(function () { io.lerEntrada(conferir); });
}

module.exports = { separar };
