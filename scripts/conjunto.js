#!/usr/bin/env node
'use strict';
// D1018 (pedido 283, item 1, do "passo de sintese" do Lacos & Grafos): a revisao do conjunto. A revisao cega e por
// arquivo (skills/review/SKILL.md); o defeito entre arquivos (o chamador que nao acompanhou a assinatura nova, o campo
// que um grava e o outro le com outro nome) nao aparece em nenhum dos pacotes. Aqui, depois das revisoes por arquivo,
// um inspetor a mais le os trechos mudados de todos juntos, com uma lente so, `contrato`.
//
//   node scripts/conjunto.js --preparar <arq> <arq> [...] [--sessao <id>]
//   node scripts/conjunto.js --apurar   <arq> <arq> [...] [--sessao <id>]
//
// --preparar monta A.txt e B.txt (HEAD e trabalho, rotulados sem autoria), mapa.json e briefing.txt em
// .claude/sworn/revisao/_conjunto-<id da lista>/<ronda>/, e imprime o despacho do inspetor. Com menos de 2 arquivos
// mudados nao ha o que cruzar: imprime { pular: true } e marca os arquivos como cobertos na sessao.
// --apurar le os vereditos da ultima ronda: nenhum P0, P1 ou P2 de erro do lado do trabalho aprova e grava
// `conjuntoAprovado` (caminho -> sha-256 julgado) no estado da sessao, que o portao-fecho.js le. Teto de 3 rondas.
const fs = require('node:fs');
const path = require('node:path');
const cegar = require('./lib/cegar.js');
const git = require('./lib/git.js');
const commit = require('./lib/commit.js');
const veredito = require('./lib/veredito.js');
const briefingLib = require('./lib/briefing.js');
const textoLib = require('./lib/texto.js');
const caminho = require('./lib/caminho.js');

const TETO = 3;
const LENTE = veredito.LENTE_DO_CONJUNTO.chave;
const PERGUNTA = 'each part of the change is shown under a "##### <file> #####" header. Does what one file now ' +
  'calls, reads or expects still match what another file defines or produces: names, arguments and their order, ' +
  'return shape, data fields, error handling, file paths? A finding cites the place that breaks and names the other ' +
  'file it disagrees with. A defect that stays inside a single file is not this lens\' job: each file already had ' +
  'its own review.';

function falhar(texto) {
  process.stderr.write(texto.endsWith('\n') ? texto : texto + '\n');
  process.exit(1);
}

function lerArgs(argv) {
  const modo = argv[0];
  if (modo !== '--preparar' && modo !== '--apurar') {
    falhar('Uso: node conjunto.js --preparar|--apurar <arquivo> <arquivo> [...] [--sessao <id>]');
  }
  const arquivos = [];
  let sessao = process.env.CLAUDE_CODE_SESSION_ID || null;
  for (let i = 1; i < argv.length; i++) {
    if (argv[i] === '--sessao') {
      sessao = argv[++i];
      if (!sessao) falhar('--sessao sem valor: passe o id da sessao, ou tire a flag para usar CLAUDE_CODE_SESSION_ID.');
    } else arquivos.push(argv[i]);
  }
  if (sessao !== null && !/^[A-Za-z0-9_-]+$/.test(sessao)) {
    falhar('o id de sessao (' + sessao + ') so pode ter letras, numeros, "_" e "-".');
  }
  return { modo: modo, arquivos: arquivos, sessao: sessao };
}

/** Os caminhos relativos a `cwd`, com barra normal, sem repetir e em ordem: a mesma lista da sempre a mesma base. */
function relativos(cwd, arquivos) {
  const fora = [];
  const rels = [];
  arquivos.forEach(function (a) {
    const rel = path.relative(cwd, path.resolve(cwd, a)).replace(/\\/g, '/');
    if (rel === '' || rel.startsWith('../') || rel === '..' || path.isAbsolute(rel)) { fora.push(a); return; }
    if (rels.indexOf(rel) === -1) rels.push(rel);
  });
  return { rels: rels.sort(), fora: fora };
}

function baseDe(cwd, rels) {
  const id = '_conjunto-' + ('0000000' + cegar.semente(rels.join('\n')).toString(16)).slice(-8);
  return path.join(cwd, '.claude', 'sworn', 'revisao', id);
}

const lf = function (t) { return String(t).replace(/\r\n?/g, '\n'); };

/** Os dois lados de um arquivo, so o trecho mudado (com margem) quando o git o mede; null quando nada mudou. */
function lados(cwd, rel) {
  let atual = null;
  try { atual = lf(textoLib.semBom(fs.readFileSync(path.join(cwd, rel), 'utf8'))); } catch (e) { atual = null; }
  const doHead = git.correr(cwd, ['show', 'HEAD:./' + rel, '--'], { timeout: 10000, maxBuffer: 64 * 1024 * 1024 });
  const anterior = doHead === null ? null : lf(textoLib.semBom(doHead));
  if (atual === null && anterior === null) return null;
  if (atual === anterior) return null;
  if (atual === null || anterior === null) {
    return { HEAD: anterior === null ? '[the file is new: no side before]\n' : anterior,
      trabalho: atual === null ? '[the file was deleted]\n' : atual };
  }
  const diff = git.diffContraHead(cwd, rel);
  if (diff && diff.blocos.length === 0) return null; // so CRLF ou espaco no fim da linha
  const recorte = function (texto, ini, qtd) {
    if (!diff) return texto;
    return cegar.recortarTrecho(texto, diff.blocos.map(function (b) { return { ini: b[ini], qtd: b[qtd] }; }),
      cegar.TRECHO_MARGEM);
  };
  return { HEAD: recorte(anterior, 'antigoIni', 'antigoQtd'), trabalho: recorte(atual, 'novoIni', 'novoQtd') };
}

function gravarNaSessao(sessao, abs) {
  if (!sessao) return false;
  const estado = require('./lib/estado.js');
  estado.alterar(sessao, function (s) {
    const atual = s.conjuntoAprovado && typeof s.conjuntoAprovado === 'object' && !Array.isArray(s.conjuntoAprovado)
      ? Object.assign({}, s.conjuntoAprovado) : {};
    Object.keys(abs).forEach(function (p) { if (abs[p]) atual[p] = abs[p]; });
    s.conjuntoAprovado = atual;
    return s;
  });
  return true;
}

function hashesDe(cwd, rels) {
  const h = {};
  rels.forEach(function (rel) {
    const abs = path.resolve(cwd, rel);
    h[abs] = commit.hashDoArquivo(abs);
  });
  return h;
}

const SEM_SESSAO = 'sem --sessao e sem CLAUDE_CODE_SESSION_ID: o resultado nao entrou na sessao, e o fecho segue ' +
  'cobrando o conjunto. Rode de novo com --sessao <id>.';

function preparar(cwd, a) {
  const r = relativos(cwd, a.arquivos);
  const partes = [];
  r.rels.forEach(function (rel) {
    const l = lados(cwd, rel);
    if (l) partes.push({ rel: rel, lados: l });
  });
  if (partes.length < 2) {
    const gravou = gravarNaSessao(a.sessao, hashesDe(cwd, r.rels));
    return { pular: true, motivo: 'menos de 2 arquivos mudados contra o HEAD (' + partes.length + '): nao ha contrato ' +
      'entre arquivos a revisar', fora: r.fora, aviso: gravou ? undefined : SEM_SESSAO };
  }
  const base = baseDe(cwd, r.rels);
  // a revisao anterior desta mesma lista ja aprovou: a de agora e outra, e recomeca na ronda 1
  if (fs.existsSync(path.join(base, 'aprovada.json'))) caminho.apagarPasta(base);
  const ronda = cegar.proximaRonda(base);
  if (ronda > TETO) {
    falhar('o conjunto ja passou pelo teto de ' + TETO + ' rondas sem aprovar. Conserte o que e erro, cada conserto ' +
      'com um teste que reprova quando o codigo e estragado de proposito, rode a suite inteira e entregue dizendo ' +
      '"without review" para o conjunto, com o que fica aberto.');
  }
  const pasta = path.join(base, String(ronda));
  fs.mkdirSync(path.join(pasta, 'vereditos'), { recursive: true });
  const juntar = function (lado) {
    return partes.map(function (p) { return '##### ' + p.rel + ' #####\n' + p.lados[lado].replace(/\n?$/, '\n'); })
      .join('\n');
  };
  const rot = cegar.rotular([{ nome: 'HEAD', conteudo: juntar('HEAD') }, { nome: 'trabalho', conteudo: juntar('trabalho') }],
    base + '|' + ronda);
  const barra = function (p) { return String(p).replace(/\\/g, '/'); };
  fs.writeFileSync(path.join(pasta, 'A.txt'), rot.A.conteudo);
  fs.writeFileSync(path.join(pasta, 'B.txt'), rot.B.conteudo);
  const vereditos = path.join(pasta, 'vereditos');
  fs.writeFileSync(path.join(pasta, 'mapa.json'), JSON.stringify({ arquivo: '(conjunto)', conjunto: partes.map(function (p) {
    return p.rel; }), mapa: rot.mapa, ronda: ronda, vereditos: barra(vereditos),
  // a lista inteira: o arquivo mudado so em CRLF fica fora do pacote, mas o fecho o cobra como aprovado (D1018)
  hashes: hashesDe(cwd, r.rels) }, null, 2));
  const arqBriefing = path.join(pasta, briefingLib.ARQUIVO);
  fs.writeFileSync(arqBriefing, [
    'Top-level lente: ' + LENTE,
    'A: `' + barra(path.join(pasta, 'A.txt')) + '` · B: `' + barra(path.join(pasta, 'B.txt')) + '`',
    'A and B are excerpts of several files, one after the other, each under its "##### <file> #####" header; the line ' +
      'numbers you cite are those of A.txt or B.txt.',
    'Verdicts folder: `' + barra(vereditos) + '`',
    '',
    'Lens **' + veredito.LENTE_DO_CONJUNTO.titulo + '** (`' + LENTE + '`): ' + PERGUNTA,
    ''
  ].join('\n'));
  return {
    pular: false, base: barra(path.relative(cwd, base)), ronda: ronda, arquivos: partes.map(function (p) { return p.rel; }),
    fora: r.fora,
    despachos: [{ tipo: 'sworn:inspector', lente: LENTE, prompt: briefingLib.pedidoDoInspetor(arqBriefing) }]
  };
}

function seguraARonda(a) {
  if (!a || a.estado !== 'confirmado' || typeof a.severidade !== 'string') return false;
  const sev = a.severidade.trim().toUpperCase();
  return sev === 'P0' || sev === 'P1' || (sev === 'P2' && !veredito.ehMelhoria(Object.assign({}, a, { severidade: 'P2' })));
}

function apurar(cwd, a) {
  const r = relativos(cwd, a.arquivos);
  const base = baseDe(cwd, r.rels);
  const ronda = cegar.proximaRonda(base) - 1;
  if (ronda < 1) falhar('nenhuma ronda preparada para esta lista de arquivos: rode --preparar com os mesmos arquivos.');
  const pasta = path.join(base, String(ronda));
  let mapa;
  try { mapa = JSON.parse(textoLib.semBom(fs.readFileSync(path.join(pasta, 'mapa.json'), 'utf8'))); } catch (e) {
    falhar('o mapa.json da ronda ' + ronda + ' nao se le (' + e.message + '): rode --preparar de novo.');
  }
  let nomes = [];
  try { nomes = fs.readdirSync(path.join(pasta, 'vereditos')).filter(function (f) { return f.endsWith('.json'); }); } catch (e) {
    nomes = [];
  }
  if (!nomes.length) {
    falhar('a ronda ' + ronda + ' nao tem veredito em ' + path.relative(cwd, path.join(pasta, 'vereditos')).replace(/\\/g, '/') +
      ': despache o inspetor com o prompt do --preparar e grave o veredito dele.');
  }
  const achados = [];
  const pendentes = [];
  nomes.forEach(function (nome) {
    let vd;
    try { vd = JSON.parse(textoLib.semBom(fs.readFileSync(path.join(pasta, 'vereditos', nome), 'utf8'))); } catch (e) {
      falhar('o veredito ' + nome + ' nao e JSON (' + e.message + '): regrave-o.');
    }
    const erros = veredito.errosDoVeredito(vd);
    if (erros.length) falhar('o veredito ' + nome + ' esta fora do formato: ' + erros.join('; '));
    vd.achados.forEach(function (x) {
      if (x.estado === 'pendente') { pendentes.push(x); return; }
      const rotulo = veredito.rotuloDoArquivo(x.arquivo);
      // sem rotulo legivel, o achado fica do lado do trabalho: na duvida, segura
      const lado = rotulo && mapa.mapa ? mapa.mapa[rotulo] : null;
      if (lado !== 'HEAD' && seguraARonda(x)) achados.push(x);
    });
  });
  if (!achados.length) {
    const julgados = mapa.hashes && typeof mapa.hashes === 'object' ? mapa.hashes : {};
    fs.writeFileSync(path.join(base, 'aprovada.json'), JSON.stringify({ ronda: ronda, hashes: julgados }, null, 2));
    const gravou = gravarNaSessao(a.sessao, julgados);
    return { aprovado: true, encerrar: true, ronda: ronda, pendentes: pendentes,
      motivo: 'ronda seca: nenhum P0, P1 ou P2 de erro entre os arquivos', aviso: gravou ? undefined : SEM_SESSAO };
  }
  const teto = ronda >= TETO;
  return { aprovado: false, encerrar: teto, ronda: ronda, achados: achados, pendentes: pendentes,
    motivo: teto
      ? 'teto de ' + TETO + ' rondas: conserte o que e erro, cada conserto com um teste que reprova quando o codigo e ' +
        'estragado de proposito, rode a suite inteira e entregue dizendo "without review" para o conjunto'
      : 'conserte os achados e rode --preparar de novo com os mesmos arquivos (ronda ' + (ronda + 1) + ')' };
}

if (require.main === module) {
  const a = lerArgs(process.argv.slice(2));
  const cwd = process.cwd();
  const saida = a.modo === '--preparar' ? preparar(cwd, a) : apurar(cwd, a);
  process.stdout.write(JSON.stringify(saida, null, 2) + '\n');
}

module.exports = { TETO, LENTE, relativos, baseDe, lados, seguraARonda };
