'use strict';
// O que falta no commit, no aviso do commit (aviso-commit.js): so avisa.
// #95. Origem da ideia, em versao propria: affaan-m/ECC - o arquivo que o codigo carrega tem de ir junto: o import que
// so funciona nesta maquina quebra no clone.
// #110. Origem da ideia, em versao propria: mvanhorn/last30days-skill - o codigo muda, o CHANGELOG diz.
const fs = require('node:fs');
const path = require('node:path');
const git = require('./git.js');
const veredito = require('./veredito.js');
const config = require('./aviso-commit-config.js');
const { ehCodigo } = require('./aviso-commit-entra.js');

const JS = /\.(?:[cm]?[jt]sx?|vue|svelte)$/i;
const PY = /\.pyi?$/i;
// na ordem em que cada um procura: o Node e o Vite acham o .js antes; o TypeScript, o .ts
const FINAIS = ['', '.js', '.ts', '.tsx', '.jsx', '.mjs', '.cjs', '.mts', '.cts', '.d.ts', '.json', '.vue', '.svelte'];
const FINAIS_TS = ['', '.ts', '.tsx', '.d.ts', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.json', '.vue', '.svelte'];
const IMPORT_JS = /(?:\bfrom|\bimport|\brequire\s{0,4}\(|\bimport\s{0,4}\()\s{0,4}(["'])(\.{1,2}(?:\/[^"']{0,300})?)\1/g;
const IMPORT_PY = /^\s*from\s+(\.+)([\w.]*)\s+import\b\s*(.+)$/;
// o que uma ferramenta gera nao vai para o git de proposito
const GERADO = /(?:^|\/)(?:node_modules|dist|build|out|gen|generated|__generated__|coverage|target|\.[^/]+)\/|\.(?:gen|generated)\.|_pb2/i;
const DECLARACAO = /\.d\.[cm]?ts$/i;
const ALVOS_MAX = 500;
const ABRE_PY = /^\s*(from\s+\.+[\w.]*\s+import)\s*\([^)]*$/;
// o ultimo nome da lista pode vir sem a virgula
const NOME_SOLTO_PY = /^\s*(?!(?:pass|break|continue|return|raise|yield)\b)\w+(?:\s+as\s+\w+)?\s*(?:,|\)|#|$)/;
const ABERTURAS_MAX = 20;

/** Os arquivos que o import relativo pode querer dizer, relativos ao topo: uma lista por alvo. */
function alvos(rel, t, soNomes) {
  const pasta = path.posix.dirname(rel);
  const saida = [];
  if (JS.test(rel)) {
    for (const m of t.matchAll(IMPORT_JS)) {
      const base = path.posix.join(pasta, m[2].replace(/[?#].*$/, ''));
      const doTs = /ts(?:x)?$/i.test(rel);
      const finais = doTs ? FINAIS_TS : FINAIS;
      const lista = finais.map(function (f) { return base + f; }).concat(finais.slice(1).map(function (f) { return base + '/index' + f; }));
      // o import do TypeScript escreve .js e quer dizer .ts, que ele procura antes
      const m2 = /^(.*)\.([cm]?)js(x?)$/.exec(base);
      const ts = m2 ? [m2[1] + '.' + m2[2] + 'ts' + m2[3], m2[1] + '.tsx', m2[1] + '.d.' + m2[2] + 'ts'] : [];
      saida.push((doTs ? ts.concat(lista) : lista.concat(ts)).map(path.posix.normalize)); // o nome que o git devolve: sem ./ nem //
    }
  } else if (PY.test(rel)) {
    const m = IMPORT_PY.exec(t.slice(0, 500));
    if (!m) return saida;
    const modulo = function (base) { return [base + '/__init__.py', base + '.py', base + '.pyi'].map(path.posix.normalize); };
    const base = path.posix.join(pasta, '../'.repeat(m[1].length - 1), m[2].replace(/\./g, '/'));
    if (m[2] && !soNomes) saida.push(modulo(base));
    // cada nome pode ser um arquivo da pasta; o que nao e, nao existe no disco e cala
    m[3].replace(/#.*$/, '').replace(/[()]/g, '').split(',').forEach(function (n) {
      const nome = /^\s*(\w+)/.exec(n);
      if (nome) saida.push(modulo(base + '/' + nome[1]));
    });
  }
  return saida;
}

function ehArquivo(abs) {
  try { return fs.statSync(abs).isFile(); } catch (e) { return false; } // fail-open: o que nao existe nao e achado
}

/** `rel` fica dentro de outro repositorio (submodulo ou aninhado)? */
function deOutroRepositorio(topo, rel) {
  for (let p = path.posix.dirname(rel); p !== '.' && p !== '/'; p = path.posix.dirname(p)) {
    if (fs.existsSync(path.join(topo, p, '.git'))) return true;
  }
  return false;
}

/** Os `from x import` de parentese aberto do arquivo: Map linha de dentro -> o `from x import` dela. */
function abertosDoPython(texto) {
  const dentro = new Map();
  let de = null;
  String(texto || '').split('\n').forEach(function (bruta, i) {
    const t = bruta.slice(0, 500).replace(/#[^\n]*$/, '');
    if (de !== null) {
      dentro.set(i + 1, de);
      if (t.indexOf(')') !== -1) de = null;
      return;
    }
    const abre = ABRE_PY.exec(t);
    if (abre) de = abre[1];
  });
  return dentro;
}

/** #95: o import relativo acrescentado cujo arquivo existe no disco e nao esta no indice nem neste commit. */
function doImport(ctx) {
  const pedidos = [];
  // sem caixa: o disco do Windows e do Mac acha o ./Foo que o git guarda como foo.js
  const versionados = new Set(Array.from(ctx.novos, function (n) { return n.toLowerCase(); }));
  const vistos = new Map(); // o mesmo alvo pedido por muitos arquivos vai uma vez ao disco
  const chave = function (lista) { return lista.join('\0'); };
  function existentes(lista) {
    if (!vistos.has(chave(lista))) {
      const existem = lista.filter(function (rel) { return !rel.startsWith('..') && ehArquivo(path.join(ctx.topo, rel)); });
      // a linguagem carrega o primeiro; a declaracao de tipos so descreve o arquivo que roda, que tambem tem de ir
      const carrega = existem.slice(0, 1).concat(DECLARACAO.test(existem[0]) ? existem.filter(function (e) { return !DECLARACAO.test(e); }).slice(0, 1) : []);
      vistos.set(chave(lista), carrega.filter(function (e) { return !GERADO.test(e) && !deOutroRepositorio(ctx.topo, e); }));
    }
    return vistos.get(chave(lista));
  }
  let alem = false;
  const abertos = new Map();
  const semAbertura = new Set();
  /** O `from x import` em volta da linha de nome solto, quando a abertura ja estava no arquivo. */
  function abertura(l) {
    if (!PY.test(l.arquivo) || ctx.novos.has(l.arquivo) || !NOME_SOLTO_PY.test(l.texto.slice(0, 500))) return null;
    if (!abertos.has(l.arquivo)) {
      if (abertos.size >= ABERTURAS_MAX) { semAbertura.add(l.arquivo); return null; }
      const texto = ctx.depois(l.arquivo);
      if (texto === null) semAbertura.add(l.arquivo);
      abertos.set(l.arquivo, abertosDoPython(texto));
    }
    return abertos.get(l.arquivo).get(l.linha) || null;
  }
  let aberto = null; // o `from x import (` que segue nas linhas de baixo
  ctx.linhas.forEach(function (l) {
    if (l.removida) return;
    let t = l.texto;
    const de = aberto !== null && aberto.arquivo === l.arquivo && l.linha === aberto.linha + 1 ? aberto.de : abertura(l);
    const segue = de !== null;
    if (segue) {
      const nomes = t.replace(/#[^\n]*$/, '');
      t = de + ' ' + nomes;
      aberto = nomes.indexOf(')') === -1 ? { arquivo: l.arquivo, linha: l.linha, de: de } : null;
    } else {
      const abre = PY.test(l.arquivo) && ABRE_PY.exec(t.slice(0, 500).replace(/#[^\n]*$/, ''));
      aberto = abre ? { arquivo: l.arquivo, linha: l.linha, de: abre[1] } : null;
    }
    if (/^\s*(?:\/\/|\/\*|\*|#)/.test(t)) return;
    alvos(l.arquivo, t, segue).forEach(function (lista) {
      if (vistos.size >= ALVOS_MAX && !vistos.has(chave(lista))) { alem = true; return; }
      existentes(lista).forEach(function (alvo) { pedidos.push({ arquivo: l.arquivo, linha: l.linha, alvo: alvo }); });
    });
  });
  const perguntar = Array.from(new Set(pedidos.map(function (p) { return p.alvo; })));
  // em partes: a linha de comando do Windows tem teto
  for (let i = 0; i < perguntar.length; i += 50) {
    const r = ctx.git(['ls-files', '-z', '--'].concat(perguntar.slice(i, i + 50).map(function (e) { return ':(top,literal,icase)' + e; })));
    if (!git.ok(r)) throw new Error('o git nao listou');
    r.stdout.split('\0').forEach(function (e) { if (e) versionados.add(e.toLowerCase()); });
  }
  return {
    semGit: pedidos.filter(function (p) { return !versionados.has(p.alvo.toLowerCase()); }),
    naoConferidos: (alem ? [{ arquivo: '(imports)', motivo: 'so os ' + ALVOS_MAX + ' primeiros arquivos importados foram conferidos', parte: true }] : [])
      .concat(Array.from(semAbertura, function (a) { return { arquivo: a, motivo: 'o nome novo em import de varias linhas nao foi conferido', parte: true }; }))
  };
}

const REGISTRO = /^(?:changelog|changes|history|news)(?:\.(?:md|markdown|txt|rst|adoc))?$/i;
const PASTA_DE_REGISTRO = /(?:^|\/)(?:\.changeset|\.?changelog\.d|changelogs?|newsfragments)\//i;
const NAO_E_PRODUTO = /(?:^|\/)(?:tests?|__tests__|specs?|e2e|fixtures|examples?|docs?|\.[^/]+)\//i;
const HISTORICO = 40;
const CODIGO_MINIMO = 5;
const ACOMPANHA = 0.8;

function doProduto(rel) {
  return ehCodigo(rel) && !veredito.ehArquivoDeTeste(rel) && !/\.(?:test|spec)\./i.test(rel) && !NAO_E_PRODUTO.test(rel) && !config.ehConfig(rel);
}
function doRegistro(rel) { return REGISTRO.test(path.posix.basename(rel)) || PASTA_DE_REGISTRO.test(rel); }

/** #110: o codigo mudado sem linha no CHANGELOG, so onde o historico recente mostra que os dois andam juntos. */
function doChangelog(ctx) {
  if (ctx.semDiff || ctx.args.some(function (a) { return /^--(?:am|fixup|squash)/.test(a); })) return {};
  const arquivos = Array.from(new Set(ctx.linhas.map(function (l) { return l.arquivo; })));
  const codigo = arquivos.filter(doProduto);
  if (!codigo.length || arquivos.some(doRegistro)) return {};
  const registro = fs.readdirSync(ctx.topo).find(function (n) { return REGISTRO.test(n); });
  if (!registro) return {};
  const r = ctx.git(['log', '-n', String(HISTORICO), '--no-merges', '--name-only', '-z', '--format=%x01']);
  if (!git.ok(r)) {
    // o repositorio ainda sem commit nao tem historico a seguir; com HEAD, a falha se diz
    if (git.ok(ctx.git(['rev-parse', '-q', '--verify', 'HEAD']))) throw new Error('o git nao deu o historico');
    return {};
  }
  let total = 0;
  let juntos = 0;
  r.stdout.split('\u0001').forEach(function (c) {
    const nomes = c.split('\0').map(function (n) { return n.replace(/^\n+/, ''); }).filter(Boolean);
    if (!nomes.some(doProduto)) return;
    total++;
    if (nomes.some(doRegistro)) juntos++;
  });
  if (total < CODIGO_MINIMO || juntos / total < ACOMPANHA) return {};
  // o merge junta commits que ja trouxeram a linha deles
  if (git.ok(ctx.git(['rev-parse', '-q', '--verify', 'MERGE_HEAD']))) return {};
  return { changelog: [{ arquivo: codigo[0], mais: codigo.length - 1, registro: registro, juntos: juntos, total: total }] };
}

module.exports = { doImport, doChangelog };
