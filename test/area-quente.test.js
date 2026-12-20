'use strict';
// Item 7 do radar (D956): a area quente pelo git (scripts/lib/area-quente.js). O arquivo de codigo que mudou em pelo
// menos 5% dos ultimos 500 commits (e em 10, no minimo) avisa na 1a edicao da sessao; texto, dado, configuracao,
// lockfile e gerado nao contam; o historico se le uma vez por sessao e por repositorio, com ate TENTATIVAS leituras quando
// o git falha; qualquer falha tira o aviso, nunca lanca.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const comum = require('./lib/comum.js');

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

function gitNoDir(dir, args, entrada) {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false'].concat(args),
    { cwd: dir, encoding: 'utf8', shell: false, timeout: 20000, input: entrada });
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
  gitNoDir(dir, ['init', '-q', '-b', 'base', dir]);
  // P4.2: os commits entram por um fast-import so, no lugar de um add e um commit para cada (50 processos)
  let fluxo = '';
  for (let i = 0; i < COMMITS; i++) {
    fluxo += 'commit refs/heads/base\ncommitter t <t@t> ' + (1700000000 + i) + ' +0000\ndata <<FIM\nc' + i + '\nFIM\n';
    const tocar = ['config.json', 'notas.md', 'package-lock.json', 'dist/saida.js', 'lib/a.min.js'];
    if (i < 12) tocar.push('lib/quente.js');
    if (i < 10) tocar.push('lib/morno.js');
    if (i < 9) tocar.push('lib/frio.js');
    if (i < 11) tocar.push('sub/lib/s.js');
    tocar.forEach(function (rel) {
      fluxo += 'M 100644 inline ' + rel + '\ndata <<FIM\n// ' + rel + ' versao ' + i + '\nFIM\n';
    });
    fluxo += '\n';
  }
  gitNoDir(dir, ['fast-import', '--quiet'], fluxo);
  gitNoDir(dir, ['reset', '-q', '--hard']);
}

// o git de quem roda (assinatura de commit, gancho, lista de ignorados, o repositorio que um gancho do git exporta) nao
// entra: nem no que monta, nem no que o modulo le. Toda variavel GIT_* sai, e ficam so estas duas
const DO_GIT = {}, ANTES = {};
for (const k of Object.keys(process.env)) if (/^GIT_/i.test(k)) DO_GIT[k] = undefined;
DO_GIT.GIT_CONFIG_NOSYSTEM = '1';
const porNoAmbiente = function (valores) {
  for (const k of Object.keys(valores)) if (valores[k] === undefined) delete process.env[k]; else process.env[k] = valores[k];
};
let REPO = null, VAZIO = null;
test.before(function () {
  VAZIO = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-i7-git-'));
  DO_GIT.GIT_CONFIG_GLOBAL = path.join(VAZIO, 'config');
  // sem excludesFile escrito, o git ainda le o ~/.config/git/ignore de quem roda
  fs.writeFileSync(DO_GIT.GIT_CONFIG_GLOBAL, '[core]\n\texcludesFile = "' + path.join(VAZIO, 'ignorados').replace(/\\/g, '/') + '"\n');
  for (const k of Object.keys(DO_GIT)) ANTES[k] = process.env[k];
  porNoAmbiente(DO_GIT);
  REPO = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-i7-'));
  montarRepo(REPO);
});
test.after(function () {
  porNoAmbiente(ANTES);
  for (const d of [REPO, VAZIO]) if (d) fs.rmSync(d, { recursive: true, force: true });
});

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
    // P4.2: os 31 commits por um fast-import so. Marca: a raiz e a 1; a volta i tem c (ramo), b (base) e m (merge).
    const cabeca = function (ramo, marca, mensagem) {
      return 'commit refs/heads/' + ramo + '\nmark :' + marca + '\ncommitter t <t@t> ' + (1700000000 + marca) +
        ' +0000\ndata <<FIM\n' + mensagem + '\nFIM\n';
    };
    const arquivo = function (rel, i) { return 'M 100644 inline ' + rel + '\ndata <<FIM\n// v' + i + '\nFIM\n'; };
    let fluxo = cabeca('base', 1, 'raiz') + '\n';
    // a base anda junto com o ramo: o merge difere dos dois pais, e o `-- .` sozinho nao o tira do log
    for (let i = 0; i < 10; i++) {
      const antes = 1 + i * 3, c = antes + 1, b = antes + 2, m = antes + 3;
      const doRamo = arquivo('lib/ação.js', i) + arquivo('notas.txt', i);
      fluxo += cabeca('r' + i, c, 'c' + i) + 'from :' + antes + '\n' + doRamo + '\n' +
        cabeca('base', b, 'b' + i) + 'from :' + antes + '\n' + arquivo('lib/outro.js', i) + '\n' +
        cabeca('base', m, 'm' + i) + 'from :' + b + '\nmerge :' + c + '\n' + doRamo + '\n';
    }
    gitNoDir(dir, ['fast-import', '--quiet'], fluxo);
    const merges = spawnSync('git', ['rev-list', '--merges', '--count', 'base'], { cwd: dir, encoding: 'utf8' });
    assert.strictEqual(merges.stdout.trim(), '10', 'a montagem tem 10 merges: ' + merges.stderr);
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
    const s = estado.ler('i7-a');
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
    gitNoDir(dir, ['init', '-q', '-b', 'base', dir]);
    // pelo fast-import, sem passar pelo disco (no Windows os dois nomes seriam o mesmo arquivo)
    let fluxo = '';
    for (let i = 0; i < 10; i++) {
      fluxo += 'commit refs/heads/base\ncommitter t <t@t> ' + (1700000000 + i) + ' +0000\ndata <<FIM\nc' + i + '\nFIM\n';
      ['Lib/D.js', 'lib/d.js'].forEach(function (rel) { fluxo += 'M 100644 inline ' + rel + '\ndata <<FIM\nv' + i + '\nFIM\n'; });
      fluxo += '\n';
    }
    gitNoDir(dir, ['-c', 'core.ignorecase=false', 'fast-import', '--quiet'], fluxo);
    const nomes = spawnSync('git', ['ls-tree', '-r', '--name-only', 'base'], { cwd: dir, encoding: 'utf8' });
    assert.strictEqual(nomes.stdout, 'Lib/D.js\nlib/d.js\n', 'a montagem tem os dois caminhos: ' + nomes.stderr);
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
      assert.deepStrictEqual(estado.ler('i7-f').areaQuente['.'].quentes[0], ['lib/quente.js', 12]);
      fs.rmSync(path.join(copia, '.git'), { recursive: true, force: true });
      assert.match(aq.avisoDaEdicao('i7-f', copia, 'lib/morno.js', PROJETO, LENTO) || '', /mudou em 10 dos 25/,
        'a 2a leitura veio do estado, nao do git');
    } finally { fs.rmSync(copia, { recursive: true, force: true }); }
  });
});

test('avisoDaEdicao: o git que falha se tenta de novo na edicao seguinte, ate o teto; o estado torto se le outra vez', function () {
  comEstado(function () {
    assert.strictEqual(aq.avisoDaEdicao('i7-g', REPO, 'lib/quente.js', PROJETO, { timeout: 1 }), null);
    assert.deepStrictEqual(estado.ler('i7-g').areaQuente, { '.': { falhas: 1 } });
    assert.match(aq.avisoDaEdicao('i7-g', REPO, 'lib/quente.js', PROJETO, LENTO) || '', /area quente/, 'uma falha nao cala a sessao');
    for (let i = 0; i < aq.TENTATIVAS; i++) assert.strictEqual(aq.avisoDaEdicao('i7-j', REPO, 'lib/quente.js', PROJETO, { timeout: 1 }), null);
    assert.deepStrictEqual(estado.ler('i7-j').areaQuente, { '.': { falhas: aq.TENTATIVAS } });
    assert.strictEqual(aq.avisoDaEdicao('i7-j', REPO, 'lib/quente.js', PROJETO, LENTO), null, 'no teto a sessao desiste');
    for (const torto of ['torto', { '.': 'torto' }, { '.': { total: 0, quentes: [] } }, { falhou: true }]) {
      estado.alterar('i7-h', function (x) { x.areaQuente = torto; x.quentesAvisadas = []; return x; });
      assert.match(aq.avisoDaEdicao('i7-h', REPO, 'lib/quente.js', PROJETO, LENTO) || '', /area quente/, JSON.stringify(torto));
    }
  });
});

test('avisoDaEdicao: depois de uma leitura que falhou, a seguinte le menos commits', function () {
  comEstado(function () {
    for (const [falhas, total] of [[0, 25], [1, 20], [2, 12]]) {
      estado.alterar('i7-m', function (x) { x.areaQuente = { '.': { falhas: falhas } }; x.quentesAvisadas = []; return x; });
      aq.avisoDaEdicao('i7-m', REPO, 'lib/quente.js', PROJETO, Object.assign({ commits: [500, 20, 12] }, LENTO));
      assert.strictEqual(estado.ler('i7-m').areaQuente['.'].total, total, falhas + ' falhas');
    }
  });
});

test('avisoDaEdicao: a falha lida de um estado velho nao apaga o historico bom, e duas falhas ao mesmo tempo contam duas', function () {
  comEstado(function () {
    // a outra edicao grava enquanto esta le o git: a opcao lida na hora faz o papel dela
    const enquanto = function (gravado) {
      return { get timeout() { estado.alterar('i7-n', function (x) { x.areaQuente = { '.': gravado }; return x; }); return 1; } };
    };
    const bom = { total: 25, quentes: [['lib/quente.js', 12]] };
    assert.strictEqual(aq.avisoDaEdicao('i7-n', REPO, 'lib/quente.js', PROJETO, enquanto(bom)), null);
    assert.deepStrictEqual(estado.ler('i7-n').areaQuente, { '.': bom });
    estado.alterar('i7-n', function (x) { delete x.areaQuente; return x; });
    aq.avisoDaEdicao('i7-n', REPO, 'lib/quente.js', PROJETO, enquanto({ falhas: 1 }));
    assert.deepStrictEqual(estado.ler('i7-n').areaQuente, { '.': { falhas: 2 } });
  });
});

test('avisoDaEdicao: o caminho que comeca por barra invertida cala tambem onde ela nao e separador (Linux, macOS)', function () {
  // noutro processo e com prazo: o defeito e um laco sem fim
  const codigo = 'const path = require("node:path"), Module = require("node:module"), carregar = Module._load;' +
    'Module._load = function (nome, pai) { return nome === "node:path" && /area-quente/.test(pai.filename) ? Object.assign({}, path, { isAbsolute: path.posix.isAbsolute }) : carregar.apply(this, arguments); };' +
    'const aq = require(' + JSON.stringify(require.resolve('../scripts/lib/area-quente.js')) + ');' +
    'console.log(aq.avisoDaEdicao("i7-o", process.cwd(), "\\\\x.js", { versaoConfig: 1 }));';
  comEstado(function (tmp) {
    const r = comum.nodeSync(process.execPath, ['-e', codigo], { cwd: tmp, encoding: 'utf8', timeout: 20000 });
    assert.deepStrictEqual([r.status, r.stdout.trim()], [0, 'null'], String(r.error || r.stderr));
  });
});

test('avisoDaEdicao: fora de um repositorio fica calado e conta a falha', function () {
  comEstado(function () {
    foraDoGit('sworn-i7-fora2-', function (fora) {
      assert.strictEqual(aq.avisoDaEdicao('i7-p', fora, 'lib/quente.js', PROJETO, LENTO), null);
      assert.deepStrictEqual(estado.ler('i7-p').areaQuente, { '.': { falhas: 1 } });
    });
  });
});

test('avisoDaEdicao: o arquivo de um repositorio dentro do projeto conta pelo historico dele, e cada um fica no estado', function () {
  comEstado(function () {
    foraDoGit('sworn-i7-dentro-', function (projeto) {
      fs.cpSync(REPO, projeto, { recursive: true });
      const dentro = path.join(projeto, 'App Um');
      fs.cpSync(REPO, dentro, { recursive: true });
      // um commit a mais: a contagem diz de qual dos dois repositorios ela veio
      criar(dentro, 'lib/quente.js', '// mais um\n');
      gitNoDir(dentro, ['commit', '-q', '-a', '-m', 'c25']);
      const avisar = function (rel) { return aq.avisoDaEdicao('i7-k', projeto, rel, PROJETO, LENTO) || ''; };
      assert.ok(avisar('App Um/lib/quente.js').includes('App Um/lib/quente.js mudou em 13 dos 26'));
      assert.strictEqual(avisar('App Um/lib/pasta nova/novo.js'), '', 'a pasta que ainda nao existe nao quebra a busca');
      assert.ok(avisar('lib/morno.js').includes('lib/morno.js mudou em 10 dos 25'));
      assert.ok(avisar('sub/lib/s.js').includes('sub/lib/s.js mudou em 11 dos 25'), 'pasta comum nao e repositorio');
      const s = estado.ler('i7-k');
      assert.deepStrictEqual(Object.keys(s.areaQuente).sort(), ['.', aq.chave('App Um')]);
      assert.deepStrictEqual(s.quentesAvisadas, [aq.chave('App Um/lib/quente.js'), 'lib/morno.js', 'sub/lib/s.js']);
    });
  });
});

test('conta: o arquivo de configuracao do git e o de ignorados nao contam como codigo', function () {
  for (const f of ['.gitignore', 'sub/.gitattributes', '.npmignore', '.dockerignore', '.editorconfig']) assert.strictEqual(aq.conta(f), false, f);
  for (const f of ['lib/gitignore.js', '.eslintrc.js']) assert.strictEqual(aq.conta(f), true, f);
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
