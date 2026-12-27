'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const gitLib = require('../scripts/lib/git.js');

/**
 * F5a (diagnostico de 2026-11-10, secao F): o git era chamado por spawnSync em 13 lugares, com prazo, teto de saida,
 * shell e tratamento de erro diferentes em cada um. `rodar` e o unico spawn do git; os outros passam por ele.
 */

const RAIZ = path.join(__dirname, '..');

test('F5a: rodar devolve o resultado do spawn, com stdout em texto, e ok() diz se deu certo', () => {
  const r = gitLib.rodar(RAIZ, ['--version']);
  assert.strictEqual(r.status, 0);
  assert.match(r.stdout, /^git version /);
  assert.strictEqual(gitLib.ok(r), true);
  // revisao cega: falha em qualquer pasta (o rev-parse --show-toplevel sai 0 se o tmpdir do CI estiver num repositorio)
  const fora = gitLib.rodar(RAIZ, ['rev-parse', '--verify', '--quiet', 'refs/sworn/nao-existe-' + process.pid]);
  assert.notStrictEqual(fora.status, 0);
  assert.strictEqual(gitLib.ok(fora), false);
  assert.strictEqual(gitLib.ok(null), false);
  assert.strictEqual(gitLib.ok({ status: 0, stdout: null }), false, 'stdout que nao e texto nao e sucesso');
  assert.strictEqual(gitLib.ok({ status: 0, stdout: '', error: new Error('x') }), false, 'erro com status 0 nao e sucesso');
});

// A3-11 (H1): com o nome antigo, o diff pareia o renome; o renome puro (git mv sem mudar o conteudo) so traz o cabecalho,
// sem bloco @@, e mede zero, e nao null ("nao sei medir", que dava a faixa completa).
test('A3-11: diffContraHead com o nome antigo mede o renome; o renome puro mede zero', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-git-mv-'));
  try {
    const g = function (args) {
      const r = gitLib.rodar(dir, args);
      assert.strictEqual(r.status, 0, args.join(' ') + ': ' + r.stderr);
    };
    g(['init', '-q']);
    g(['config', 'user.email', 'ensaio@ensaio']);
    g(['config', 'user.name', 'ensaio']);
    g(['config', 'commit.gpgsign', 'false']);
    g(['config', 'core.autocrlf', 'false']);
    fs.writeFileSync(path.join(dir, 'velho.txt'), 'um\ndois\ntres\n', 'utf8');
    g(['add', 'velho.txt']);
    g(['commit', '-qm', 'base']);
    g(['mv', 'velho.txt', 'novo.txt']);
    assert.deepStrictEqual(gitLib.diffContraHead(dir, 'novo.txt', 'velho.txt'),
      { removidas: 0, acrescentadas: 0, blocos: [] });
    fs.writeFileSync(path.join(dir, 'novo.txt'), 'um\nDOIS\ntres\n', 'utf8');
    const d = gitLib.diffContraHead(dir, 'novo.txt', 'velho.txt');
    assert.strictEqual(d.removidas, 1);
    assert.strictEqual(d.acrescentadas, 1);
    const sem = gitLib.diffContraHead(dir, 'novo.txt');
    assert.strictEqual(sem.removidas, 0, 'sem o nome antigo, o novo conta inteiro como acrescentado');
    assert.strictEqual(sem.acrescentadas, 3);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('F5a: rodar roda sem shell - argumento com espaco chega inteiro ao git', () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-git-espaco-'));
  try {
    fs.writeFileSync(path.join(pasta, 'arquivo com espaco.cfg'), '[sworn]\n\tchave = achou\n');
    const r = gitLib.rodar(pasta, ['config', '--file', 'arquivo com espaco.cfg', '--get', 'sworn.chave']);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.strictEqual(r.stdout.trim(), 'achou');
  } finally { fs.rmSync(pasta, { recursive: true, force: true }); }
});

test('F5a: rodar nunca lanca - pasta que nao existe, prazo e teto de saida voltam como erro no resultado', () => {
  const sumida = path.join(os.tmpdir(), 'sworn-git-sumida-' + process.pid + '-' + Date.now());
  const r = gitLib.rodar(sumida, ['--version']);
  assert.ok(r.error, 'pasta que nao existe vira r.error');
  assert.strictEqual(gitLib.ok(r), false);
  // 1 ms nao da para abrir um processo: o prazo sempre estoura (revisao cega: o `if` deixava o caso sem prova).
  const lento = gitLib.rodar(RAIZ, ['--version'], { timeout: 1 });
  assert.strictEqual(lento.error && lento.error.code, 'ETIMEDOUT');
  const grande = gitLib.rodar(RAIZ, ['--version'], { maxBuffer: 1 });
  assert.strictEqual(grande.error && grande.error.code, 'ENOBUFS', 'maxBuffer de 1 byte: o teto de saida volta como erro');
  const ruim = gitLib.rodar(RAIZ, ['--version\0']);
  assert.ok(ruim.error, 'argumento com byte nulo faz o spawnSync lancar; rodar devolve o erro');
  assert.strictEqual(ruim.status, null);
  assert.strictEqual(ruim.stdout, '');
});

test('F5a: com encoding buffer, a entrada em texto chega ao git como em Buffer (o contrato do rodar)', () => {
  const args = ['hash-object', '--stdin'];
  const texto = gitLib.rodar(RAIZ, args, { encoding: 'buffer', input: 'abc\n' });
  const bytes = gitLib.rodar(RAIZ, args, { encoding: 'buffer', input: Buffer.from('abc\n') });
  assert.strictEqual(texto.status, 0, texto.error && texto.error.message);
  assert.strictEqual(String(texto.stdout), String(bytes.stdout));
});

test('F5a: a saida padrao passa de 1 MiB (o padrao do spawnSync) sem virar ENOBUFS', () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-git-grande-'));
  try {
    fs.writeFileSync(path.join(pasta, 'vazio'), '');
    fs.writeFileSync(path.join(pasta, 'grande'), 'linha de teste\n'.repeat(160000)); // ~2,2 MiB
    const r = gitLib.rodar(pasta, ['diff', '--no-index', '--no-color', '--', 'vazio', 'grande']);
    assert.strictEqual(r.error, undefined, r.error && r.error.code);
    assert.strictEqual(r.status, 1, 'diff --no-index sai 1 quando ha diferenca');
    assert.ok(r.stdout.length > 2 * 1024 * 1024, 'esperava mais de 2 MiB (2097152 bytes); saiu ' + r.stdout.length);
    assert.strictEqual(gitLib.SAIDA_PADRAO_BYTES, 64 * 1024 * 1024);
  } finally { fs.rmSync(pasta, { recursive: true, force: true }); }
});

test('F5a: rodar soma o env pedido ao do processo (o PATH segue)', () => {
  const r = gitLib.rodar(RAIZ, ['var', 'GIT_AUTHOR_IDENT'],
    { env: { GIT_AUTHOR_NAME: 'Fulano Teste', GIT_AUTHOR_EMAIL: 'fulano.teste' } });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /^Fulano Teste <fulano\.teste>/);
});

test('F5a: rodar entrega ao spawnSync o prazo e a saida padrao finitos e o env somado (espiao no cp.spawnSync)', () => {
  // A mutacao mostrou: sem maxBuffer o spawnSync nao tem limite e sem PATH o Windows ainda acha o git, entao so a
  // configuracao entregue prova o padrao. rodar le cp.spawnSync na hora da chamada, por isso o espiao pega.
  const cp = require('node:child_process');
  const original = cp.spawnSync;
  const vistos = [];
  cp.spawnSync = function (cmd, args, config) { vistos.push(config); return { status: 0, stdout: '', stderr: '' }; };
  try {
    gitLib.rodar(RAIZ, ['status']);
    gitLib.rodar(RAIZ, ['status'], { timeout: 0, env: { SWORN_TESTE_ENV: 'x' } });
  } finally { cp.spawnSync = original; }
  assert.strictEqual(vistos[0].maxBuffer, gitLib.SAIDA_PADRAO_BYTES);
  assert.strictEqual(vistos[0].timeout, 20000);
  assert.strictEqual(vistos[0].shell, false);
  assert.strictEqual(vistos[0].env, undefined, 'sem opcoes.env herda o do processo');
  assert.strictEqual(vistos[1].timeout, 20000, 'timeout 0 vira o padrao, nunca "sem limite"');
  assert.strictEqual(vistos[1].env.SWORN_TESTE_ENV, 'x');
  assert.strictEqual(vistos[1].env.PATH || vistos[1].env.Path, process.env.PATH || process.env.Path);
});

// A5-07: o status da foto e o ls-files corriam com 1 MiB; a lista de um repositorio grande estourava e virava null
test('A5-07: modificados, mudancasRastreadas e rastreados pedem 32 MiB ao spawnSync, e a lista acima de 1 MiB nao vira null', () => {
  const cp = require('node:child_process');
  const original = cp.spawnSync;
  const grande = 'x'.repeat(2 * 1024 * 1024);
  const vistos = [];
  cp.spawnSync = function (cmd, args, config) {
    vistos.push([args[0], config.maxBuffer]);
    if (args[0] === 'rev-parse') return { status: 0, stdout: '\n', stderr: '' };
    // a resposta passa de 1 MiB: o spawnSync de verdade, com o buffer pequeno, daria ENOBUFS
    if (grande.length > config.maxBuffer) return { status: null, stdout: '', stderr: '', error: { code: 'ENOBUFS' } };
    return { status: 0, stdout: args[0] === 'status' ? '?? ' + grande + '\0' : grande + '\0', stderr: '' };
  };
  let foto;
  let mudancas;
  let lista;
  try {
    foto = gitLib.modificados(RAIZ);
    mudancas = gitLib.mudancasRastreadas(RAIZ);
    lista = gitLib.rastreados(RAIZ);
  } finally { cp.spawnSync = original; }
  assert.deepStrictEqual(vistos.filter((v) => v[0] !== 'rev-parse'), [['status', 32 * 1024 * 1024],
    ['status', 32 * 1024 * 1024], ['ls-files', 32 * 1024 * 1024]]);
  assert.ok(Array.isArray(foto) && foto.length === 1, 'a foto grande nao vira null');
  assert.deepStrictEqual(mudancas, { mudados: [], conflitos: [] }, 'a lista grande do que mudou nao vira null');
  assert.ok(Array.isArray(lista) && lista.length === 1, 'a lista grande nao vira null');
});

test('F5a: correr segue o contrato antigo (texto ou null) por cima de rodar', () => {
  assert.strictEqual(typeof gitLib.correr(RAIZ, ['--version']), 'string');
  assert.strictEqual(gitLib.correr(RAIZ, ['--version'], { maxBuffer: 1 }), null);
  assert.strictEqual(gitLib.correr(path.join(os.tmpdir(), 'sworn-git-sumida-' + process.pid), ['--version']), null);
});

// F1g (s372, 0.39.0): o prazo padrao do correr (5 s) vem do SWORN_GIT_PRAZO_MS quando e inteiro positivo; o pedido
// em opcoes ganha dele. Na suite carregada os 5 s estouravam e o portao de commit liberava (falso vermelho).
test('F1g: o prazo padrao do correr e 5 s, ou o SWORN_GIT_PRAZO_MS inteiro positivo; o timeout pedido ganha', () => {
  const cp = require('node:child_process');
  const original = cp.spawnSync;
  const antes = process.env.SWORN_GIT_PRAZO_MS;
  const prazos = [];
  cp.spawnSync = function (cmd, args, config) { prazos.push(config.timeout); return { status: 0, stdout: '', stderr: '' }; };
  const com = function (valor, opcoes) {
    if (valor === undefined) delete process.env.SWORN_GIT_PRAZO_MS; else process.env.SWORN_GIT_PRAZO_MS = valor;
    gitLib.correr(RAIZ, ['status'], opcoes);
    return prazos[prazos.length - 1];
  };
  try {
    assert.strictEqual(com(undefined), 5000, 'sem a variavel');
    assert.strictEqual(com('60000'), 60000);
    assert.strictEqual(com(' 7000 '), 7000, 'espaco nas pontas');
    assert.strictEqual(com('3000000000'), 3000000000, 'sem teto abaixo do inteiro seguro (o spawnSync aceita)');
    for (const ruim of ['', '   ', '0', '-5', 'abc', '1.5', '1e4', '30000ms', '99999999999999999999']) {
      assert.strictEqual(com(ruim), 5000, 'aceitou ' + JSON.stringify(ruim));
    }
    assert.strictEqual(com('60000', { timeout: 300 }), 300, 'o timeout pedido ganha da variavel');
  } finally {
    cp.spawnSync = original;
    if (antes === undefined) delete process.env.SWORN_GIT_PRAZO_MS; else process.env.SWORN_GIT_PRAZO_MS = antes;
  }
});

// O guarda da duplicacao: um spawn de git fora do lib/git.js volta a espalhar prazo, teto e erro diferentes.
test('F5a: nenhum script chama o git por spawn direto, so pelo scripts/lib/git.js', () => {
  // O texto inteiro do arquivo, nao linha a linha: `spawnSync(\n  'git', ...)` e `'git.exe'` tambem contam (revisao
  // cega). atalho: o nome do binario numa constante (`spawnSync(GIT, ...)`) nao se ve. limite: vale para o literal.
  // trocar quando: um script do plugin guardar o nome do git numa variavel.
  const achados = [];
  let lidos = 0;
  const CHAMADA = /\b(?:spawn|spawnSync|execFile|execFileSync|exec|execSync)\(\s*['"`]git(?:\.exe)?['"`]/g;
  function varrer(pasta) {
    for (const nome of fs.readdirSync(pasta, { withFileTypes: true })) {
      const caminho = path.join(pasta, nome.name);
      if (nome.isDirectory()) { varrer(caminho); continue; }
      if (!/\.(?:js|cjs|mjs)$/.test(nome.name)) continue;
      const rel = path.relative(RAIZ, caminho).split(path.sep).join('/');
      if (rel === 'scripts/lib/git.js') continue;
      const fonte = fs.readFileSync(caminho, 'utf8');
      lidos++;
      for (const m of fonte.matchAll(CHAMADA)) achados.push(rel + ':' + fonte.slice(0, m.index).split('\n').length);
    }
  }
  for (const p of ['scripts', 'hooks', 'workflows']) if (fs.existsSync(path.join(RAIZ, p))) varrer(path.join(RAIZ, p));
  assert.ok(lidos > 50, 'o guarda leu ' + lidos + ' arquivos: a varredura nao achou o scripts/');
  assert.deepStrictEqual(achados, [], 'spawn direto do git: chame rodar() ou correr() do scripts/lib/git.js, que ' +
    'ja trazem o prazo, o teto de saida e o erro no resultado');
  // o proprio padrao pega a chamada partida em duas linhas e o git.exe
  assert.ok('cp.spawnSync(\n  \'git\', [])'.match(CHAMADA) && 'execFile("git.exe")'.match(CHAMADA));
});

// F1g (s372, 0.41.0): a arvore limpa sai do `modificados` com um git so (o status). O prefixo so serve para converter
// os caminhos que o status listou; sem caminho, era um processo a mais em toda abertura, turno e comando destrutivo.
test('F1g: modificados na arvore limpa roda so o status; com arquivo mudado, o prefixo continua', () => {
  const comum = require('./lib/comum.js');
  const dir = comum.repo(comum.temporaria('sworn-git-limpo-'), { 'pacote/a.txt': 'um\n' });
  const sub = path.join(dir, 'pacote');
  const cp = require('node:child_process');
  const original = cp.spawnSync;
  let vistos = [];
  cp.spawnSync = function (cmd, args) { vistos.push(args.slice(0, 2).join(' ')); return original.apply(this, arguments); };
  let limpa; let suja; let daLimpa;
  try {
    limpa = gitLib.modificados(sub);
    daLimpa = vistos; vistos = [];
    fs.writeFileSync(path.join(sub, 'a.txt'), 'dois\n');
    suja = gitLib.modificados(sub);
  } finally { cp.spawnSync = original; }
  assert.deepStrictEqual(limpa, [], 'arvore limpa e lista vazia, nunca null');
  assert.deepStrictEqual(daLimpa, ['status --porcelain'], 'na arvore limpa so o status: ' + daLimpa.join(' | '));
  assert.deepStrictEqual(vistos, ['status --porcelain', 'rev-parse --show-prefix'], vistos.join(' | '));
  assert.deepStrictEqual(suja, ['a.txt'], 'da subpasta, o caminho vem relativo a ela: ' + JSON.stringify(suja));
});

// R4 (D939): o `input` em texto vai para a entrada do git (o cat-file --batch-check do docs-atuais); outro tipo fica fora.
test('R4: rodar entrega o input em texto a entrada do git, e o input que nao e texto nao vai', () => {
  const crypto = require('node:crypto');
  const blob = crypto.createHash('sha1').update('blob 4\0abc\n').digest('hex');
  const r = gitLib.rodar(RAIZ, ['hash-object', '--stdin'], { input: 'abc\n' });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(r.stdout.trim(), blob);
  const vazio = crypto.createHash('sha1').update('blob 0\0').digest('hex');
  const semTexto = gitLib.rodar(RAIZ, ['hash-object', '--stdin'], { input: Buffer.from('abc\n') });
  assert.strictEqual(semTexto.status, 0, semTexto.stderr);
  assert.strictEqual(semTexto.stdout.trim(), vazio, 'o Buffer nao passa: a entrada fica vazia');
});

// P4.1 (D1001): cada git custa de 55 a 75 ms so para abrir (Windows), e o prefixo era um a mais em todo comando com a
// arvore suja. Na pasta que tem o proprio `.git` ele e vazio por definicao: sai do disco, sem processo.
function contandoGit(fn) {
  const cp = require('node:child_process');
  const original = cp.spawnSync;
  const vistos = [];
  cp.spawnSync = function (cmd, args) { vistos.push(args.slice(0, 2).join(' ')); return original.apply(this, arguments); };
  try { return { valor: fn(), vistos: vistos }; } finally { cp.spawnSync = original; }
}

test('P4.1: modificados e mudancasRastreadas na raiz do repositorio sujo rodam so o status', () => {
  const comum = require('./lib/comum.js');
  const dir = comum.repo(comum.temporaria('sworn-git-raiz-'), { 'pacote/a.txt': 'um' });
  fs.writeFileSync(path.join(dir, 'pacote', 'a.txt'), 'dois');
  const m = contandoGit(() => gitLib.modificados(dir));
  assert.deepStrictEqual(m.valor, ['pacote/a.txt']);
  assert.deepStrictEqual(m.vistos, ['status --porcelain'], m.vistos.join(' | '));
  const r = contandoGit(() => gitLib.mudancasRastreadas(dir));
  assert.deepStrictEqual(r.valor, { mudados: ['pacote/a.txt'], conflitos: [] });
  assert.deepStrictEqual(r.vistos, ['status --porcelain'], r.vistos.join(' | '));
});

test('P4.1: onde o .git da pasta nao diz a raiz sozinho, o prefixo segue o do git', () => {
  const comum = require('./lib/comum.js');
  const dir = comum.repo(comum.temporaria('sworn-git-prefixo-'), { 'pacote/a.txt': 'um' });
  const sub = path.join(dir, 'pacote');
  fs.writeFileSync(path.join(sub, 'a.txt'), 'dois');
  // um `.git` que o git pula (sem HEAD que preste): o repositorio e o de cima
  fs.mkdirSync(path.join(sub, '.git', 'objects'), { recursive: true });
  fs.mkdirSync(path.join(sub, '.git', 'refs'));
  fs.writeFileSync(path.join(sub, '.git', 'config'), '');
  fs.writeFileSync(path.join(sub, '.git', 'HEAD'), 'lixo');
  assert.deepStrictEqual(gitLib.modificados(sub), ['a.txt'], 'HEAD invalido');
  fs.writeFileSync(path.join(sub, '.git', 'HEAD'), 'ref: refs/heads/x');
  fs.rmdirSync(path.join(sub, '.git', 'refs'));
  assert.deepStrictEqual(gitLib.modificados(sub), ['a.txt'], 'sem a pasta refs');
  fs.mkdirSync(path.join(sub, '.git', 'refs'));
  fs.rmdirSync(path.join(sub, '.git', 'objects'));
  assert.deepStrictEqual(gitLib.modificados(sub), ['a.txt'], 'sem a pasta objects');

  // core.worktree: o `.git` esta em b/, a arvore e a pasta de cima
  const fora = comum.temporaria('sworn-git-worktree-');
  fs.mkdirSync(path.join(fora, 'b'));
  const b = comum.repo(path.join(fora, 'b'), { 'a.txt': 'um' });
  assert.ok(gitLib.ok(gitLib.rodar(b, ['config', 'core.worktree', fora.split(path.sep).join('/')])));
  fs.writeFileSync(path.join(b, 'novo.txt'), 'x');
  assert.ok(gitLib.modificados(b).includes('novo.txt'), 'core.worktree: ' + JSON.stringify(gitLib.modificados(b)));

  // GIT_WORK_TREE no ambiente: o mesmo, sem nada no config
  const fora2 = comum.temporaria('sworn-git-env-');
  fs.mkdirSync(path.join(fora2, 'c'));
  const c = comum.repo(path.join(fora2, 'c'), { 'a.txt': 'um' });
  fs.writeFileSync(path.join(c, 'novo.txt'), 'x');
  const antes = [process.env.GIT_DIR, process.env.GIT_WORK_TREE];
  process.env.GIT_DIR = path.join(c, '.git');
  process.env.GIT_WORK_TREE = fora2;
  let lista;
  try { lista = gitLib.modificados(c); } finally {
    ['GIT_DIR', 'GIT_WORK_TREE'].forEach((n, i) => { if (antes[i] === undefined) delete process.env[n]; else process.env[n] = antes[i]; });
  }
  assert.ok(lista.includes('novo.txt'), 'GIT_WORK_TREE: ' + JSON.stringify(lista));
});

test('P4.1: raizSemGit acha a raiz de uma subpasta e responde null quando nao tem certeza', () => {
  const comum = require('./lib/comum.js');
  const dir = comum.repo(comum.temporaria('sworn-git-semgit-'), { 'p/q/a.txt': 'um' });
  const real = fs.realpathSync.native(dir);
  assert.strictEqual(gitLib.raizSemGit(dir), real);
  assert.strictEqual(gitLib.raizSemGit(path.join(dir, 'p', 'q')), real);
  assert.strictEqual(gitLib.raizSemGit(path.join(dir, '.git', 'refs')), null, 'dentro do .git o git nao da raiz');
  assert.strictEqual(gitLib.raizSemGit(path.join(dir, 'nao-existe')), null);
  assert.strictEqual(gitLib.raizSemGit(path.join(dir, 'p', 'q', 'a.txt')), null, 'arquivo nao e pasta');
  // com uma destas no ambiente, o git procura o repositorio de outro jeito
  for (const n of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_CEILING_DIRECTORIES']) {
    const antes = process.env[n];
    process.env[n] = dir;
    try { assert.strictEqual(gitLib.raizSemGit(dir), null, n); } finally { if (antes === undefined) delete process.env[n]; else process.env[n] = antes; }
  }
  // o HEAD solto (o SHA no lugar do ramo) e repositorio inteiro; o config com include pode trazer um core.worktree
  assert.ok(gitLib.ok(gitLib.rodar(dir, ['checkout', '--detach'])));
  assert.strictEqual(gitLib.raizSemGit(dir), real, 'HEAD solto');
  const inclui = comum.repo(comum.temporaria('sworn-git-include-'), { 'a.txt': 'um' });
  fs.appendFileSync(path.join(inclui, '.git', 'config'), '[include]\n\tpath = outro\n');
  assert.strictEqual(gitLib.raizSemGit(inclui), null, 'include no config');
  // o repositorio sem arvore (bare) que se chama `.git`: o git responde que nao ha raiz
  const bare = comum.repo(comum.temporaria('sworn-git-bare-'), { 'a.txt': 'um' });
  assert.ok(gitLib.ok(gitLib.rodar(bare, ['config', 'core.bare', 'true'])));
  assert.strictEqual(gitLib.raizSemGit(bare), null, 'core.bare no config');
  // o worktree ligado tem `.git` de arquivo: quem responde e o git
  const w = path.join(comum.temporaria('sworn-git-ligado-'), 'w');
  assert.ok(gitLib.ok(gitLib.rodar(dir, ['worktree', 'add', '--detach', w])));
  assert.strictEqual(gitLib.raizSemGit(w), null);
  fs.writeFileSync(path.join(w, 'p', 'q', 'a.txt'), 'dois');
  assert.deepStrictEqual(gitLib.modificados(w), ['p/q/a.txt']);
});

test('P4.1: o renome visto so na arvore (add -N) traz a origem nos dois leitores do status', () => {
  const comum = require('./lib/comum.js');
  const dir = comum.repo(comum.temporaria('sworn-git-renome-'), { 'velho.txt': 'um\ndois\ntres\n', 'z.txt': 'a' });
  fs.renameSync(path.join(dir, 'velho.txt'), path.join(dir, 'novo.txt'));
  fs.writeFileSync(path.join(dir, 'z.txt'), 'b');
  assert.ok(gitLib.ok(gitLib.rodar(dir, ['add', '-N', 'novo.txt'])));
  assert.match(gitLib.rodar(dir, ['status', '--porcelain']).stdout, /^ R /m, 'o caso existe neste git');
  assert.deepStrictEqual(gitLib.modificados(dir).sort(), ['novo.txt', 'velho.txt', 'z.txt']);
  assert.deepStrictEqual(gitLib.mudancasRastreadas(dir).mudados.sort(), ['velho.txt', 'z.txt']);
  // o arquivo que so o indice conhece, renomeado na arvore (` R` e `A `): nao tem o que restaurar do HEAD
  const so = comum.repo(comum.temporaria('sworn-git-renome-ar-'), { 'z.txt': 'a' });
  fs.writeFileSync(path.join(so, 'posto.txt'), 'um\ndois\ntres\n');
  assert.ok(gitLib.ok(gitLib.rodar(so, ['add', 'posto.txt'])));
  fs.renameSync(path.join(so, 'posto.txt'), path.join(so, 'outro.txt'));
  assert.ok(gitLib.ok(gitLib.rodar(so, ['add', '-N', 'outro.txt'])));
  assert.match(gitLib.rodar(so, ['status', '--porcelain']).stdout, /^ R posto[^]*^A {2}posto/m, 'o caso existe neste git');
  assert.deepStrictEqual(gitLib.mudancasRastreadas(so).mudados, []);
  // renomeado no indice e de novo na arvore (`R  b<-a` e ` R c<-b`): so o `a` existe no HEAD
  const dois = comum.repo(comum.temporaria('sworn-git-renome-dois-'), { 'a.txt': 'um\ndois\ntres\n' });
  assert.ok(gitLib.ok(gitLib.rodar(dois, ['mv', 'a.txt', 'b.txt'])));
  fs.renameSync(path.join(dois, 'b.txt'), path.join(dois, 'c.txt'));
  assert.ok(gitLib.ok(gitLib.rodar(dois, ['add', '-N', 'c.txt'])));
  assert.match(gitLib.rodar(dois, ['status', '--porcelain']).stdout, /^ R b\.txt -> c\.txt/m, 'o caso existe neste git');
  assert.deepStrictEqual(gitLib.mudancasRastreadas(dois).mudados, ['a.txt']);
});

test('P4.1: rastreados devolve o nome com acento como esta no disco', () => {
  const comum = require('./lib/comum.js');
  const dir = comum.repo(comum.temporaria('sworn-git-acento-'), { 'a\u00e7\u00e3o.md': 'um', 'b c.txt': 'dois' });
  assert.deepStrictEqual(gitLib.rastreados(dir).sort(), ['a\u00e7\u00e3o.md', 'b c.txt']);
});

test('git: o input em Buffer chega a entrada do git', () => {
  const dir = require('./lib/comum.js').temporaria('sworn-git-input-');
  const r = gitLib.rodar(dir, ['hash-object', '--stdin'], { encoding: 'buffer', input: Buffer.from('abc') });
  assert.strictEqual(String(r.stdout).trim(), 'f2ba8f84ab5c1bce84a7b441cb1959cfc7093b7f');
});
