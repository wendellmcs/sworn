'use strict';
// D997 (decisao do dono, 2026-12-19): apagar, mesmo pasta inteira, passa dentro da temporaria do sistema.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const comum = require('./lib/comum.js');

const WINDOWS = process.platform === 'win32';
const barra = function (p) { return p.replace(/\\/g, '/'); };

/** Um projeto e uma temporaria falsa, com o projeto, o estado do sworn e a casa no lugar que `op` diz. */
function montar(op) {
  const o = op || {};
  const base = fs.realpathSync.native(comum.temporaria('sworn-no-temp-'));
  const tmp = path.join(base, 'Temp');
  const casa = o.casaNoTemp ? path.join(tmp, 'casa') : path.join(base, 'casa');
  const dir = o.projetoNoTemp ? path.join(tmp, 'obra', 'proj') : path.join(base, 'proj');
  const estado = path.join(tmp, 'sworn');
  const sworn = path.join(dir, '.claude', 'sworn');
  [tmp, casa, sworn, estado, path.join(tmp, 'a', 'b'), path.join(base, 'fora')].forEach(function (p) {
    fs.mkdirSync(p, { recursive: true });
  });
  fs.writeFileSync(path.join(sworn, 'projeto.json'), JSON.stringify(Object.assign({ versaoConfig: 1, marchaPadrao: 'padrao' }, o.projeto)));
  fs.writeFileSync(path.join(sworn, 'escopo.md'), '# Escopo\n**Objetivo:** x\n## Dentro\n- src/**\n## Fora\n- nada/**\n');
  fs.writeFileSync(path.join(tmp, 'a', 'b', 'x.txt'), 'x');
  fs.writeFileSync(path.join(tmp, 'solto.txt'), 'x');
  const raizTemp = o.temporaria ? o.temporaria(base) : tmp;
  const env = Object.assign({}, process.env, { TEMP: raizTemp, TMP: raizTemp, TMPDIR: raizTemp, HOME: casa,
    USERPROFILE: casa, SWORN_TMP: o.estadoNoTemp ? tmp : path.join(base, 'estado') });
  delete env.CLAUDE_PROJECT_DIR;
  if (o.projectDir) env.CLAUDE_PROJECT_DIR = path.join(tmp, o.projectDir);
  const chamar = function (comando, ferramenta, cwd) {
    const entrada = { session_id: 'notemp', tool_name: ferramenta || 'Bash', tool_input: { command: comando } };
    if (cwd !== null) entrada.cwd = cwd || dir;
    const r = comum.ganchoCapturado('scripts/portao-destrutivo.js', entrada, { env: env, cwd: dir });
    // o gancho que quebra libera com a causa no stderr: isso nao e nem passar nem barrar
    assert.strictEqual(r.stderr, '', 'o gancho quebrou em: ' + comando);
    const h = (r.saida || {}).hookSpecificOutput;
    if (!h) return 'passa';
    assert.strictEqual(h.permissionDecision, 'deny', comando);
    return h.permissionDecisionReason;
  };
  return { base, tmp, dir, t: barra(tmp), b: barra(base), chamar };
}

test('D997: na temporaria do sistema a pasta inteira passa, pelo caminho escrito por extenso', () => {
  const p = montar();
  const passam = ['rm -rf "' + p.t + '/a"', 'rm -r "' + p.t + '/a/b"', 'rm -rf "' + p.t + '/a/"', 'rm -f "' + p.t + '/solto.txt"',
    'rm -rf "' + p.t + '/a" "' + p.t + '/solto.txt"', 'rm -rf "' + p.t + '/nao-existe"', 'rmdir "' + p.t + '/a/b"', 'rm -rf "' + p.t + '/./a"'];
  for (const c of passam) assert.strictEqual(p.chamar(c), 'passa', c);
  assert.strictEqual(p.chamar('rm -rf "' + p.t + '/a"', 'Bash', null), 'passa', 'o caminho inteiro nao depende do cwd');
  const longe = montar({ projectDir: 'outro' });
  assert.strictEqual(longe.chamar('rm -rf a', 'Bash', longe.tmp), 'passa', 'o relativo, com a pasta do comando na temporaria');
  assert.notStrictEqual(p.chamar('rm -rf a', 'Bash', p.tmp), 'passa', 'sem projeto dito por ninguem, a pasta do comando conta como ele');
  if (WINDOWS) {
    assert.strictEqual(p.chamar('rm -rf /tmp/a'), 'passa', 'o /tmp do Git Bash e a mesma pasta');
    assert.strictEqual(p.chamar("Remove-Item -Recurse -Force '" + p.tmp + "\\a'", 'PowerShell'), 'passa');
  }
});

test('D997: fora da temporaria, e no que nao se le por extenso, segue barrado', () => {
  const p = montar();
  const barrados = ['rm -rf "' + p.b + '/fora"', 'rm -rf "' + p.t + '"', 'rm -rf "' + p.t + '/"', 'rm -rf "' + p.t + '/."',
    'rm -rf "' + p.t + '/../fora"', 'rm -rf "' + p.t + '/a/../../fora"', 'rm -rf "' + p.t + '/a/../solto.txt"', 'rm -rf "' + p.t + '/a" "' + p.b + '/fora"',
    'rm -rf "' + p.t + '"/*', 'rm -rf $TEMP/a', 'rm -rf "' + p.t + '/a" && rm -rf "' + p.b + '/fora"', 'rm -rf a', 'rm -rf //srv/x/a',
    'rm -rf "' + p.t + '/nada/nada"', 'rm -rf ""'];
  if (WINDOWS) barrados.push('rm -rf "' + p.t + '/a."', 'rm -rf "' + p.t + '/a "');
  for (const c of barrados) assert.notStrictEqual(p.chamar(c), 'passa', c);
  if (WINDOWS) assert.notStrictEqual(p.chamar("Remove-Item -Recurse -Force '" + p.tmp + "\\a\\..\\a'", 'PowerShell'), 'passa');
  assert.notStrictEqual(p.chamar('rm -rf a', 'Bash', null), 'passa', 'relativo sem cwd');
  assert.match(p.chamar('rm -rf "' + p.b + '/fora"'), /temporaria do sistema/, 'o aviso ensina a forma que passa');
});

test('D997: o projeto, o estado do sworn e o comando que o dono barrou nao saem nem na temporaria', () => {
  const dentro = montar({ projetoNoTemp: true });
  for (const c of ['/obra/proj', '/obra', '/obra/proj/.claude', '/obra/proj/nao-existe']) {
    assert.notStrictEqual(dentro.chamar('rm -rf "' + dentro.t + c + '"'), 'passa', c);
  }
  assert.strictEqual(dentro.chamar('rm -rf "' + dentro.t + '/a"'), 'passa');
  const comEstado = montar({ estadoNoTemp: true });
  for (const c of ['/sworn', '/sworn/notemp.json']) assert.notStrictEqual(comEstado.chamar('rm -rf "' + comEstado.t + c + '"'), 'passa', c);
  const doHarness = montar({ projectDir: 'a' });
  assert.notStrictEqual(doHarness.chamar('rm -rf "' + doHarness.t + '/a/b"'), 'passa', 'CLAUDE_PROJECT_DIR');
  const barrado = montar({ projeto: { comandosBloqueados: ['rm .*Temp/a'] } });
  assert.notStrictEqual(barrado.chamar('rm -rf "' + barrado.t + '/a"'), 'passa', 'comandosBloqueados manda');
});

test('D997: a temporaria que e o disco inteiro ou guarda a casa nao libera nada', () => {
  const casa = montar({ casaNoTemp: true });
  assert.notStrictEqual(casa.chamar('rm -rf "' + casa.t + '/a"'), 'passa');
  const disco = montar({ temporaria: function (b) { return path.parse(b).root; } });
  assert.notStrictEqual(disco.chamar('rm -rf "' + disco.t + '/a"'), 'passa');
});

test('D997: atalho no alvo, no caminho para fora ou dentro da arvore segue barrado', (t) => {
  const p = montar();
  const ligar = function (alvo, rel) {
    try { fs.symlinkSync(alvo, path.join(p.tmp, rel), 'junction'); return true; } catch (e) {
      t.skip('nao deu para criar atalho neste disco ou usuario (' + e.code + ')');
      return false;
    }
  };
  if (!ligar(path.join(p.base, 'fora'), 'atalho')) return;
  fs.mkdirSync(path.join(p.base, 'fora', 'sub'));
  fs.mkdirSync(path.join(p.tmp, 'c'));
  ligar(path.join(p.base, 'fora'), path.join('c', 'l'));
  // o nome escrito e do projeto, e o atalho dele leva para dentro da temporaria
  fs.symlinkSync(p.tmp, path.join(p.dir, 'ponte'), 'junction');
  assert.notStrictEqual(p.chamar('rm -rf "' + barra(p.dir) + '/ponte/a"'), 'passa', 'o atalho do projeto');
  fs.mkdirSync(path.join(p.tmp, 'd', 'e'), { recursive: true });
  ligar(path.join(p.base, 'fora'), path.join('d', 'e', 'l'));
  for (const c of ['/atalho', '/atalho/', '/atalho/sub', '/atalho/nao-existe', '/c', '/d']) {
    assert.notStrictEqual(p.chamar('rm -rf "' + p.t + c + '"'), 'passa', c);
  }
});

test('D997: o atalho da temporaria que leva ao projeto nao abre o projeto', (t) => {
  const p = montar({ projetoNoTemp: true });
  try { fs.symlinkSync(path.join(p.tmp, 'obra'), path.join(p.tmp, 'volta'), 'junction'); } catch (e) {
    t.skip('nao deu para criar atalho neste disco ou usuario (' + e.code + ')');
    return;
  }
  assert.notStrictEqual(p.chamar('rm -rf "' + p.t + '/volta/proj"'), 'passa');
});

test('D997: o alvo que nao se le, o outro disco montado na arvore e o caminho de rede seguem barrados', (t) => {
  const { apagaSoNoTemp } = require('../scripts/lib/apagar-no-temp.js');
  const p = montar();
  t.mock.method(os, 'tmpdir', function () { return p.tmp; });
  t.mock.method(os, 'homedir', function () { return path.join(p.base, 'casa'); });
  const ler = fs.lstatSync;
  const vistos = [];
  let troca = null;
  t.mock.method(fs, 'lstatSync', function (f) {
    vistos.push(String(f));
    return troca && path.basename(String(f)) === troca.nome ? troca.faz(f) : ler.apply(fs, arguments);
  });
  const apaga = function (nome, ferramenta) {
    return apagaSoNoTemp((ferramenta ? "Remove-Item -Recurse -Force '" : "rm -rf '") + nome + "'", ferramenta || 'Bash', p.dir, [p.dir], null);
  };
  assert.strictEqual(apaga(p.t + '/a'), true);
  assert.strictEqual(apaga(p.t + '/fechada'), true, 'o que nao existe passa');
  troca = { nome: 'fechada', faz() { throw Object.assign(new Error('negado'), { code: 'EACCES' }); } };
  assert.strictEqual(apaga(p.t + '/fechada'), false, 'sem permissao de leitura nao e o mesmo que nao existir');
  troca = { nome: 'b', faz(f) { const s = ler.call(fs, f); return Object.assign(Object.create(s), { dev: s.dev + 1 }); } };
  assert.strictEqual(apaga(p.t + '/a'), false, 'outro disco montado dentro da arvore');
  troca = null;
  if (!WINDOWS) return;
  vistos.length = 0;
  assert.strictEqual(apaga('\\\\srv\\x\\a', 'PowerShell'), false);
  assert.ok(!vistos.some(function (f) { return /^[\\/]{2}/.test(f); }), 'o gancho nao abre conexao de rede: ' + vistos);
});

// o bind mount do mesmo disco nao muda o `dev`: no Linux, so a lista de montagens do sistema o mostra
test('D997: no Linux, a pasta montada do mesmo disco dentro da arvore segue barrada', (t) => {
  const { apagaSoNoTemp } = require('../scripts/lib/apagar-no-temp.js');
  const p = montar();
  fs.mkdirSync(path.join(p.tmp, 'com espaco', 'm'), { recursive: true });
  t.mock.method(os, 'tmpdir', function () { return p.tmp; });
  t.mock.method(os, 'homedir', function () { return path.join(p.base, 'casa'); });
  const escapar = function (x) { return x.replace(/[ \\]/g, function (c) { return '\\' + c.charCodeAt(0).toString(8).padStart(3, '0'); }); };
  let montadas = [];
  const ler = fs.readFileSync;
  t.mock.method(fs, 'readFileSync', function (f) {
    if (f !== '/proc/self/mountinfo') return ler.apply(fs, arguments);
    if (!montadas) throw Object.assign(new Error('negado'), { code: 'EACCES' });
    return montadas.map(function (m, i) { return (30 + i) + ' 1 8:1 / ' + escapar(m) + ' rw - ext4 /dev/sda1 rw\n'; }).join('');
  });
  const so = Object.getOwnPropertyDescriptor(process, 'platform');
  const apaga = function (nome, plataforma) {
    Object.defineProperty(process, 'platform', Object.assign({}, so, { value: plataforma || 'linux' }));
    try { return apagaSoNoTemp("rm -rf '" + p.t + '/' + nome + "'", 'Bash', p.dir, [p.dir], null); }
    finally { Object.defineProperty(process, 'platform', so); }
  };
  montadas = [path.parse(p.tmp).root, p.tmp, path.join(p.base, 'fora')];
  assert.strictEqual(apaga('a'), true, 'a montagem de fora da arvore nao conta');
  montadas.push(path.join(p.tmp, 'a', 'b'));
  assert.strictEqual(apaga('a'), false, 'dentro da arvore');
  assert.strictEqual(apaga('a/b'), false, 'o proprio alvo');
  assert.strictEqual(apaga('com espaco'), true);
  montadas.push(path.join(p.tmp, 'com espaco', 'm'));
  assert.strictEqual(apaga('com espaco'), false, 'o nome com espaco vem escapado na lista');
  montadas = [path.parse(p.tmp).root, p.tmp, path.join(p.tmp, 'a')];
  assert.strictEqual(apaga('a/b'), false, 'o alvo mora numa pasta montada dentro da temporaria');
  montadas = null;
  assert.strictEqual(apaga('a'), false, 'sem a lista nao da para saber');
  assert.strictEqual(apaga('a', 'darwin'), true, 'fora do Linux a lista nao existe, e vale o disco');
});

test('D997: a arvore acima do teto nao se confere e segue barrada', () => {
  const modulo = require('../scripts/lib/apagar-no-temp.js');
  const p = montar();
  const antes = { readdirSync: fs.readdirSync, tmpdir: os.tmpdir, homedir: os.homedir };
  const item = { name: 'x', isSymbolicLink() { return false; }, isDirectory() { return false; } };
  const com = function (n) {
    fs.readdirSync = function () { return new Array(n).fill(item); };
    return modulo.apagaSoNoTemp('rm -rf "' + p.t + '/a"', 'Bash', p.dir, [p.dir], null);
  };
  os.tmpdir = function () { return p.tmp; };
  os.homedir = function () { return path.join(p.base, 'casa'); };
  try {
    assert.strictEqual(com(modulo.TETO), true);
    assert.strictEqual(com(modulo.TETO + 1), false);
  } finally { Object.assign(fs, { readdirSync: antes.readdirSync }); os.tmpdir = antes.tmpdir; os.homedir = antes.homedir; }
});
