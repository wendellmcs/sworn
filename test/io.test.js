'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const comum = require('./lib/comum.js');

const RAIZ = path.join(__dirname, '..');
// T2 (D623): sem cwd na entrada a abertura usa a pasta do processo. Na do repositorio ela subia ate o projeto real
// (e migrava a pasta dele) e ligava o vigia da home real; aqui roda numa pasta vazia, com sessoes e vigia dentro dela.
const VAZIA = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-io-'));
test.after(() => fs.rmSync(VAZIA, { recursive: true, force: true }));

function rodar(script, entrada) {
  return comum.nodeSync(process.execPath, [path.join(RAIZ, 'scripts', script)], {
    cwd: VAZIA,
    input: typeof entrada === 'string' ? entrada : JSON.stringify(entrada),
    encoding: 'utf8',
    env: Object.assign({}, process.env, { SWORN_TMP: path.join(VAZIA, '_sessoes'), SWORN_VIGIA: path.join(VAZIA, '_vigia') })
  });
}

function rodarArquivo(caminhoRelativo, entrada) {
  return comum.nodeSync(process.execPath, [path.join(RAIZ, caminhoRelativo)], {
    input: typeof entrada === 'string' ? entrada : JSON.stringify(entrada),
    encoding: 'utf8'
  });
}

test('io: exporta os cinco nomes que os portoes usam', () => {
  const io = require('../scripts/lib/io.js');
  for (const nome of ['lerEntrada', 'permitir', 'negarFerramenta', 'bloquearFecho', 'blindar']) {
    assert.strictEqual(typeof io[nome], 'function', 'falta ' + nome);
  }
});

test('io: blindar engole excecao e sai com 0', () => {
  const io = require('../scripts/lib/io.js');
  const saidaOriginal = process.exitCode;
  let saiu = null;
  const exitOriginal = process.exit;
  process.exit = (c) => { saiu = c; throw new Error('__parar__'); };
  try {
    io.blindar(() => { throw new Error('estourou de proposito'); });
  } catch (e) {
    if (e.message !== '__parar__') throw e;
  } finally {
    process.exit = exitOriginal;
    process.exitCode = saidaOriginal;
  }
  assert.strictEqual(saiu, 0);
});

// A5-27/A5-29 (D735): valor lancado que nao e Error (texto, null) saia "undefined" no log; e sem quebra de linha.
// A5-63: a reserva diz as duas causas (valor sem texto ou texto.js que nao carrega) e o passo. A5-76: curta, sem
// parenteses com ponto e virgula dentro. s266 (R2): diz o que o texto.js faz e o passo se o comando der erro.
// A5-82: sem "valor lancado" nem "ou ... ou", em duas frases.
const semTexto = (texto) => 'nao deu para ler o erro: o erro nao vira texto ou o texto.js do plugin, que o ' +
  'converte, nao carregou. Se node "' + texto + '" der erro, reinstale o plugin';

test('A5-29: blindar poe no stderr a causa de qualquer valor lancado, com quebra de linha final', () => {
  const io = path.join(__dirname, '..', 'scripts', 'lib', 'io.js');
  for (const [lancado, causa] of [["'texto solto'", 'texto solto'], ['null', 'null'],
    ["new Error('de proposito')", 'Error: de proposito'],
    ['Object.create(null)', semTexto(path.join(__dirname, '..', 'scripts', 'lib', 'texto.js'))]]) {
    const r = comum.nodeSync(process.execPath, ['-e', 'require(' + JSON.stringify(io) + ').blindar(() => { throw ' +
      lancado + '; });'], { encoding: 'utf8' });
    assert.strictEqual(r.status, 0, r.stderr);
    assert.strictEqual(r.stderr, 'sworn: portao falhou e liberou por seguranca: ' + causa + '\n', lancado);
  }
});

test('A5-63: com o texto.js quebrado, um Error comum sai pela reserva, que aponta o texto.js', () => {
  // A5-77: pasta com espaco e acento, como o caminho de quem usa o plugin.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn io ação-'));
  try {
    fs.copyFileSync(path.join(RAIZ, 'scripts', 'lib', 'io.js'), path.join(dir, 'io.js'));
    fs.writeFileSync(path.join(dir, 'texto.js'), "throw new Error('texto.js quebrado');\n");
    const r = comum.nodeSync(process.execPath, ['-e', 'require(' + JSON.stringify(path.join(dir, 'io.js')) +
      ").blindar(() => { throw new Error('de proposito'); });"], { encoding: 'utf8' });
    assert.strictEqual(r.status, 0, r.stderr);
    assert.strictEqual(r.stderr, 'sworn: portao falhou e liberou por seguranca: ' +
      semTexto(path.join(dir, 'texto.js')) + '\n');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('abertura: hook responde 0 mesmo com stdin vazio', () => {
  const r = rodar('abertura.js', '');
  assert.strictEqual(r.status, 0, 'stderr: ' + r.stderr);
});

test('abertura: hook responde 0 com JSON invalido', () => {
  const r = rodar('abertura.js', '{isso nao e json');
  assert.strictEqual(r.status, 0, 'stderr: ' + r.stderr);
});

test('io: o gancho guarda o codigo compilado numa pasta so desta conta, e sem ela segue igual', (t) => {
  if (typeof require('node:module').enableCompileCache !== 'function') return t.skip('este Node nao tem o cache');
  const tmp = comum.pasta('io-compilado');
  const local = path.join(tmp, 'local');
  fs.mkdirSync(path.join(local, 'Temp'), { recursive: true });
  const doWindows = path.join(local, 'Temp', 'sworn-compilado');
  const pasta = process.getuid ? path.join(tmp, 'sworn-compilado-' + process.getuid()) : doWindows;
  // processo de verdade em toda chamada: o comum.nodeSync rodaria as repetidas aqui dentro, com o cache deste processo
  const roda = (extra) => {
    const env = Object.assign({}, process.env, { TMPDIR: tmp, TEMP: tmp, TMP: tmp, SWORN_TMP: path.join(tmp, 's'), LOCALAPPDATA: local }, extra);
    delete env.NODE_COMPILE_CACHE;
    delete env.NODE_DISABLE_COMPILE_CACHE;
    const r = spawnSync(process.execPath, [path.join(RAIZ, 'scripts', 'portao-shell.js')], { cwd: VAZIA, encoding: 'utf8', env,
      input: JSON.stringify({ session_id: 'c', cwd: VAZIA, tool_name: 'Bash', tool_input: { command: 'rm -rf /' } }) });
    assert.strictEqual(r.status, 0, r.stderr);
    assert.match(r.stdout, /"permissionDecision":"deny"/, 'a trava vale com e sem cache');
  };
  const guardados = (onde) => fs.readdirSync(onde || pasta, { recursive: true }).length;
  roda();
  assert.ok(guardados() > 5, 'nao guardou nada');
  // sem dono de arquivo para conferir (o Windows): so na pasta temporaria da conta, nunca num TEMP que pode ser de todos
  const semDono = path.join(tmp, 'sem-dono.js');
  fs.writeFileSync(semDono, 'process.getuid = undefined;\n');
  const comoWindows = { NODE_OPTIONS: '--require ' + JSON.stringify(semDono) };
  // a pasta vazia daria um caminho relativo: o cache sairia de dentro do projeto aberto
  const daqui = path.join(VAZIA, 'Temp');
  fs.mkdirSync(daqui);
  roda(Object.assign({ LOCALAPPDATA: '' }, comoWindows));
  assert.ok(!fs.existsSync(path.join(tmp, 'sworn-compilado')), 'guardou num TEMP sem saber de quem e');
  assert.strictEqual(guardados(daqui), 0, 'guardou na pasta do projeto');
  roda(comoWindows);
  assert.ok(guardados(doWindows) > 5, 'nao guardou na pasta da conta');
  assert.ok(!fs.existsSync(path.join(tmp, 'sworn-compilado')));
  if (!process.getuid) return undefined;
  assert.strictEqual(fs.statSync(pasta).mode & 0o777, 0o700);
  // a pasta que outra conta pode escrever, ou o link, nao serve: dali sairia codigo de outro para dentro da trava
  fs.rmSync(pasta, { recursive: true });
  fs.mkdirSync(pasta);
  fs.chmodSync(pasta, 0o777);
  roda();
  assert.strictEqual(guardados(), 0, 'usou a pasta aberta a outros');
  fs.rmdirSync(pasta);
  fs.mkdirSync(path.join(tmp, 'alheia'), { mode: 0o700 });
  fs.symlinkSync(path.join(tmp, 'alheia'), pasta);
  roda();
  assert.strictEqual(guardados(), 0, 'seguiu o link');
  return undefined;
});

test('io: blindar cobre excecao lancada dentro do callback assincrono de lerEntrada', () => {
  const r = rodarArquivo('test/auxiliar-blindar-async.js', '');
  assert.strictEqual(r.status, 0, 'stderr: ' + r.stderr);
});
