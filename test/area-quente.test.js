'use strict';
// Item 7 do radar (D956): a area quente pelo git (scripts/lib/area-quente.js). O arquivo de codigo que mudou em pelo
// menos 5% dos ultimos 500 commits (e em 10, no minimo) avisa na 1a edicao da sessao; texto, dado, configuracao,
// lockfile e gerado nao contam; o historico se le uma vez por sessao; qualquer falha tira o aviso, nunca lanca.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const aq = require('../scripts/lib/area-quente.js');
const estado = require('../scripts/lib/estado.js');

const COMMITS = 25;
const PROJETO = { versaoConfig: 1 };
// o prazo de producao (3 s) estoura com a suite paralela pesando a maquina: o git destes testes tem de responder
const LENTO = { timeout: 60000 };
const SEM_CAIXA = process.platform === 'win32' || process.platform === 'darwin';

/**
 * Uma pasta temporaria fora de qualquer repositorio: o GIT_CEILING_DIRECTORIES para a busca do .git no tmpdir, que
 * podia estar dentro de um repositorio na maquina de quem roda.
 */
function foraDoGit(prefixo, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefixo));
  const antes = process.env.GIT_CEILING_DIRECTORIES;
  process.env.GIT_CEILING_DIRECTORIES = os.tmpdir();
  try { fn(dir); } finally {
    if (antes === undefined) delete process.env.GIT_CEILING_DIRECTORIES; else process.env.GIT_CEILING_DIRECTORIES = antes;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function gitNoDir(dir, args) {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false'].concat(args),
    { cwd: dir, encoding: 'utf8', shell: false, timeout: 20000 });
  assert.strictEqual(r.status, 0, 'git ' + args.join(' ') + ': ' + r.stderr + (r.error ? ' / ' + r.error.message : ''));
}

function criar(dir, rel, conteudo) {
  const alvo = path.join(dir, rel);
  fs.mkdirSync(path.dirname(alvo), { recursive: true });
  fs.writeFileSync(alvo, conteudo);
}

/**
 * O repositorio de 25 commits. lib/quente.js em 12 (quente), lib/morno.js em 10 (o piso, quente), lib/frio.js em 9
 * (abaixo do piso); config.json, notas.md, package-lock.json, dist/saida.js e lib/a.min.js em todos (nao contam);
 * sub/lib/s.js em 11 (a raiz do projeto em subpasta). Cada commit toca cada arquivo uma vez so.
 */
function montarRepo(dir) {
  gitNoDir(dir, ['init', '-q', dir]);
  for (let i = 0; i < COMMITS; i++) {
    const tocar = ['config.json', 'notas.md', 'package-lock.json', 'dist/saida.js', 'lib/a.min.js'];
    if (i < 12) tocar.push('lib/quente.js');
    if (i < 10) tocar.push('lib/morno.js');
    if (i < 9) tocar.push('lib/frio.js');
    if (i < 11) tocar.push('sub/lib/s.js');
    tocar.forEach(function (rel) { criar(dir, rel, '// ' + rel + ' versao ' + i + '\n'); });
    gitNoDir(dir, ['add', '-A']);
    gitNoDir(dir, ['commit', '-q', '-m', 'c' + i]);
  }
}

let REPO = null;
test.before(function () {
  REPO = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-i7-'));
  try { montarRepo(REPO); } catch (err) { fs.rmSync(REPO, { recursive: true, force: true }); REPO = null; throw err; }
});
test.after(function () { if (REPO) fs.rmSync(REPO, { recursive: true, force: true }); });

/** Pasta de estado propria (SWORN_TMP), devolvida ao que era no fim. */
function comEstado(fn) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-i7-tmp-'));
  const antes = process.env.SWORN_TMP;
  process.env.SWORN_TMP = tmp;
  try { fn(tmp); } finally {
    if (antes === undefined) delete process.env.SWORN_TMP; else process.env.SWORN_TMP = antes;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

test('lerHistorico: conta os commits por arquivo, so codigo, do mais mexido ao menos, com o piso de 10', function () {
  const h = aq.lerHistorico(REPO, LENTO);
  assert.strictEqual(h.total, COMMITS);
  assert.deepStrictEqual(h.quentes, [['lib/quente.js', 12], ['sub/lib/s.js', 11], ['lib/morno.js', 10]],
    'frio.js (9) fica abaixo do piso; json, md, lockfile, dist/ e .min. nao contam');
});

test('lerHistorico: a raiz do projeto em subpasta conta so o de dentro, relativo a ela', function () {
  const h = aq.lerHistorico(path.join(REPO, 'sub'), LENTO);
  assert.strictEqual(h.total, 11, 'so os commits que tocam a subpasta');
  assert.deepStrictEqual(h.quentes, [['lib/s.js', 11]]);
});

test('lerHistorico: fora de um repositorio, null', function () {
  foraDoGit('sworn-i7-fora-', function (fora) { assert.strictEqual(aq.lerHistorico(fora, LENTO), null); });
});

test('lerHistorico: o repositorio sem commit e o git que passa do prazo dao null', function () {
  foraDoGit('sworn-i7-vazio-', function (vazio) {
    gitNoDir(vazio, ['init', '-q', vazio]);
    assert.strictEqual(aq.lerHistorico(vazio, LENTO), null, 'sem commit');
  });
  assert.strictEqual(aq.lerHistorico(REPO, { timeout: 1 }), null, 'prazo de 1 ms');
});

test('lerHistorico: o merge nao entra no total; o nome acentuado conta pelo nome', function () {
  foraDoGit('sworn-i7-merge-', function (dir) {
    gitNoDir(dir, ['init', '-q', '-b', 'base', dir]);
    gitNoDir(dir, ['commit', '-q', '--allow-empty', '-m', 'raiz']);
    // a base anda junto com o ramo: o merge difere dos dois pais, e o `-- .` sozinho nao o tira do log
    for (let i = 0; i < 10; i++) {
      gitNoDir(dir, ['checkout', '-q', '-b', 'r' + i]);
      criar(dir, 'lib/ação.js', '// v' + i + '\n');
      criar(dir, 'notas.txt', 'v' + i + '\n');
      gitNoDir(dir, ['add', '-A']);
      gitNoDir(dir, ['commit', '-q', '-m', 'c' + i]);
      gitNoDir(dir, ['checkout', '-q', 'base']);
      criar(dir, 'lib/outro.js', '// v' + i + '\n');
      gitNoDir(dir, ['add', '-A']);
      gitNoDir(dir, ['commit', '-q', '-m', 'b' + i]);
      gitNoDir(dir, ['merge', '-q', '--no-ff', '-m', 'm' + i, 'r' + i]);
    }
    const h = aq.lerHistorico(dir, LENTO);
    assert.strictEqual(h.total, 20, 'os 10 merges ficam fora do total');
    assert.deepStrictEqual(h.quentes, [['lib/ação.js', 10], ['lib/outro.js', 10]], 'notas.txt nao conta');
  });
});

test('escolher: acima de 200 commits manda a fracao de 5%; o empate sai pela chave; o teto corta', function () {
  const c = new Map([['b.js', 50], ['a.js', 50], ['c.js', 49], ['d.js', 10]]);
  assert.deepStrictEqual(aq.escolher(c, 1000), [['a.js', 50], ['b.js', 50]], 'em 1000 commits o piso e 50');
  assert.deepStrictEqual(aq.escolher(c, 100), [['a.js', 50], ['b.js', 50], ['c.js', 49], ['d.js', 10]],
    'em 100 commits o piso e 10');
  const muitos = new Map();
  for (let i = 0; i < aq.TETO_DE_QUENTES + 5; i++) muitos.set('f' + String(i).padStart(3, '0') + '.js', 20);
  assert.strictEqual(aq.escolher(muitos, 100).length, aq.TETO_DE_QUENTES);
});

test('conta: texto, dado, configuracao, lockfile e gerado ficam fora; codigo entra', function () {
  ['README.md', 'n.txt', 'a/b.json', 'c.yml', 'd.yaml', 'e.toml', 'Cargo.lock', 'go.sum', 'x/bun.lockb', 'yarn.lock', 'x/package-lock.json',
    'dist/a.js', 'build/b.js', 'node_modules/m/i.js', 'vendor/v.go', 'app.min.js', 'f.svg', '.env']
    .forEach(function (rel) { assert.strictEqual(aq.conta(rel), false, rel + ' nao conta'); });
  ['lib/a.js', 'src/b.ts', 'c.py', 'Dockerfile', 'estilo.css', 'distante/a.js']
    .forEach(function (rel) { assert.strictEqual(aq.conta(rel), true, rel + ' conta'); });
});

test('chave: barra normal e acento em NFC sempre; minusculas so onde o disco nao tem caixa (win32, darwin)', function () {
  assert.strictEqual(aq.chave('Lib\\Quente.JS'), SEM_CAIXA ? 'lib/quente.js' : 'Lib/Quente.JS');
  assert.strictEqual(aq.chave('lib/ac\u0327a\u0303o.js'), 'lib/a\u00e7\u00e3o.js', 'o nome decomposto vira o composto');
});

test('avisoDaEdicao: a 1a edicao do quente avisa com a contagem e o rotulo de proxy; a 2a, nao', function () {
  comEstado(function () {
    const t = aq.avisoDaEdicao('i7-a', REPO, 'lib/quente.js', PROJETO, LENTO);
    assert.match(t, /^sworn \(area quente, so aviso: a edicao passou\): lib\/quente\.js mudou em 12 dos 25 ultimos commits \(48%\)/);
    assert.match(t, /indicio \(proxy\) de risco/);
    assert.match(t, /nenhum defeito foi achado/);
    assert.match(t, /Leia o teste que cobre o trecho.*se nenhum teste cobre, escreva um\.$/);
    // D960: o aviso dado fica em aberto para a medida do acerto, e conta o dado
    const s = require('../scripts/lib/estado.js').ler('i7-a');
    assert.deepStrictEqual(s.avisosEmAberto, [{ regra: 'area_quente', alvo: 'lib/quente.js' }], JSON.stringify(s));
    assert.strictEqual(s.contadores.aviso_area_quente_dado, 1);
    assert.strictEqual(aq.avisoDaEdicao('i7-a', REPO, 'lib/quente.js', PROJETO, LENTO), null, 'uma vez por arquivo e sessao');
    assert.match(aq.avisoDaEdicao('i7-b', REPO, 'lib/quente.js', PROJETO, LENTO) || '', /area quente/, 'outra sessao avisa de novo');
  });
});

test('avisoDaEdicao: o frio, o que nao conta e o caminho torto ficam calados', function () {
  comEstado(function () {
    // o caminho torto e o que nao conta nem leem o historico: o estado fica sem `areaQuente`
    ['config.json', 'notas.md', 'dist/saida.js', 'lib/a.min.js', '../lib/quente.js', '..', path.join(REPO, 'lib', 'quente.js'),
      '\\\\host\\share\\lib\\quente.js', '//host/share/lib/quente.js', '', null, 7]
      .forEach(function (alvo) {
        assert.strictEqual(aq.avisoDaEdicao('i7-c', REPO, alvo, PROJETO, LENTO), null, String(alvo) + ' tinha de ficar calado');
      });
    assert.strictEqual(estado.ler('i7-c').areaQuente, undefined, 'o caminho torto e o que nao conta nao leram o historico');
    ['lib/frio.js', 'nao-existe.js'].forEach(function (alvo) {
      assert.strictEqual(aq.avisoDaEdicao('i7-c', REPO, alvo, PROJETO, LENTO), null, alvo + ' tinha de ficar calado');
    });
  });
});

test('lerHistorico: dois caminhos que so diferem na caixa, no mesmo commit, contam uma vez onde o disco nao tem caixa', function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-i7-caixa-'));
  try {
    gitNoDir(dir, ['init', '-q', dir]);
    // pelo indice, sem passar pelo disco (no Windows os dois nomes seriam o mesmo arquivo)
    for (let i = 0; i < 10; i++) {
      const r = spawnSync('git', ['hash-object', '-w', '--stdin'],
        { cwd: dir, input: 'v' + i + '\n', encoding: 'utf8', timeout: 20000 });
      assert.strictEqual(r.status, 0, 'git hash-object: ' + r.stderr + (r.error ? ' / ' + r.error.message : ''));
      const blob = r.stdout.trim();
      gitNoDir(dir, ['update-index', '--add', '--cacheinfo', '100644,' + blob + ',Lib/D.js']);
      gitNoDir(dir, ['update-index', '--add', '--cacheinfo', '100644,' + blob + ',lib/d.js']);
      gitNoDir(dir, ['commit', '-q', '-m', 'c' + i]);
    }
    const h = aq.lerHistorico(dir, LENTO);
    assert.deepStrictEqual(h.quentes, SEM_CAIXA ? [['lib/d.js', 10]] : [['Lib/D.js', 10], ['lib/d.js', 10]]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('avisoDaEdicao: sem projeto.json ou com "avisoDeAreaQuente": false, nada; com true, avisa', function () {
  comEstado(function () {
    assert.strictEqual(aq.avisoDaEdicao('i7-d', REPO, 'lib/quente.js', null), null);
    assert.strictEqual(aq.avisoDaEdicao('i7-d', REPO, 'lib/quente.js', { avisoDeAreaQuente: false }), null);
    assert.match(aq.avisoDaEdicao('i7-d', REPO, 'lib/quente.js', { avisoDeAreaQuente: true }, LENTO) || '', /area quente/);
  });
});

test('avisoDaEdicao: a barra invertida e, sem caixa no disco, a caixa diferente acham o mesmo arquivo', function () {
  comEstado(function () {
    assert.match(aq.avisoDaEdicao('i7-e', REPO, 'lib\\morno.js', PROJETO, LENTO) || '', /lib\/morno\.js mudou em 10 dos 25/);
    const outra = aq.avisoDaEdicao('i7-e2', REPO, 'LIB/Morno.js', PROJETO, LENTO);
    if (SEM_CAIXA) assert.match(outra || '', /mudou em 10 dos 25/);
    else assert.strictEqual(outra, null);
  });
});

test('avisoDaEdicao: o historico se le uma vez por sessao e fica no estado (sem o .git, a sessao ainda avisa)', function () {
  comEstado(function () {
    const copia = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-i7-copia-'));
    try {
      fs.cpSync(REPO, copia, { recursive: true });
      assert.match(aq.avisoDaEdicao('i7-f', copia, 'lib/quente.js', PROJETO, LENTO) || '', /area quente/);
      assert.deepStrictEqual(estado.ler('i7-f').areaQuente.quentes[0], ['lib/quente.js', 12]);
      fs.rmSync(path.join(copia, '.git'), { recursive: true, force: true });
      assert.match(aq.avisoDaEdicao('i7-f', copia, 'lib/morno.js', PROJETO, LENTO) || '', /mudou em 10 dos 25/,
        'a 2a leitura veio do estado, nao do git');
    } finally { fs.rmSync(copia, { recursive: true, force: true }); }
  });
});

test('avisoDaEdicao: o git que falha fica no estado e a sessao nao tenta de novo; o estado torto se le outra vez', function () {
  comEstado(function () {
    foraDoGit('sworn-i7-semgit-', function (fora) {
      assert.strictEqual(aq.avisoDaEdicao('i7-g', fora, 'lib/quente.js', PROJETO, LENTO), null);
      assert.deepStrictEqual(estado.ler('i7-g').areaQuente, { falhou: true });
      assert.strictEqual(aq.avisoDaEdicao('i7-g', REPO, 'lib/quente.js', PROJETO, LENTO), null, 'a falha vale a sessao');
    });
    estado.alterar('i7-h', function (x) { x.areaQuente = 'torto'; return x; });
    assert.match(aq.avisoDaEdicao('i7-h', REPO, 'lib/quente.js', PROJETO, LENTO) || '', /area quente/);
  });
});

test('avisoDaEdicao: a lista dos avisados guarda so os ultimos TETO_DE_AVISADOS', function () {
  comEstado(function () {
    const cheia = [];
    for (let i = 0; i < aq.TETO_DE_AVISADOS; i++) cheia.push('x/' + i + '.js');
    estado.alterar('i7-i', function (x) { x.quentesAvisadas = cheia; return x; });
    assert.match(aq.avisoDaEdicao('i7-i', REPO, 'lib/quente.js', PROJETO, LENTO) || '', /area quente/);
    const lista = estado.ler('i7-i').quentesAvisadas;
    assert.strictEqual(lista.length, aq.TETO_DE_AVISADOS);
    assert.strictEqual(lista[lista.length - 1], 'lib/quente.js');
    assert.strictEqual(lista[0], 'x/1.js', 'o mais antigo saiu');
  });
});
