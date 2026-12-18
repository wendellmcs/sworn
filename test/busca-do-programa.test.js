'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

/**
 * Pendencia #25 (D964): no Windows, o processo filho chamado por nome solto ('git', 'taskkill') e
 * procurado primeiro na pasta atual, depois no PATH. Um git.exe plantado na pasta do projeto rodaria no lugar do git.
 * A busca so pula a pasta atual quando o processo PAI tem a variavel NoDefaultCurrentDirectoryInExePath (provado com
 * o node v24 na s383: a do env do filho nao conta). O Claude Code ja a liga; Codex, Qwen, OpenCode e o terminal, nao.
 */

const RAIZ = path.join(__dirname, '..');
const VAR = 'NoDefaultCurrentDirectoryInExePath';
const lib = require('../scripts/lib/busca-do-programa.js');

test('#25: protegerBusca liga a variavel no Windows, guarda o valor que ja havia e nao mexe fora dele', () => {
  const vazio = {};
  assert.strictEqual(lib.protegerBusca(vazio, 'win32'), vazio, 'devolve o mesmo ambiente');
  assert.strictEqual(vazio[VAR], '1');
  const ja = { [VAR]: 'x' };
  lib.protegerBusca(ja, 'win32');
  assert.strictEqual(ja[VAR], 'x', 'o valor que o dono pos fica');
  for (const so of ['linux', 'darwin']) {
    const fora = {};
    lib.protegerBusca(fora, so);
    assert.deepStrictEqual(fora, {}, so + ': fora do Windows a busca nao olha a pasta atual, nada muda');
  }
});

test('#25: git.exe plantado na pasta: o rodar do git.js chama o git do PATH, nao o plantado', { skip: process.platform !== 'win32' && 'so o Windows procura o programa na pasta atual' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-plantado-'));
  try {
    // o plantado e o proprio node: com --version ele responde "v<numero>", e o git responde "git version"
    fs.copyFileSync(process.execPath, path.join(dir, 'git.exe'));
    const env = Object.assign({}, process.env);
    for (const k of Object.keys(env)) if (k.toLowerCase() === VAR.toLowerCase()) delete env[k];
    const codigo = 'const r = require(' + JSON.stringify(path.join(RAIZ, 'scripts', 'lib', 'git.js')) + ')' +
      '.rodar(' + JSON.stringify(dir) + ', ["--version"]); process.stdout.write(String(r.stdout));';
    const r = spawnSync(process.execPath, ['-e', codigo], { cwd: dir, env: env, encoding: 'utf8', windowsHide: true, timeout: 30000 });
    assert.strictEqual(r.status, 0, 'o filho falhou: ' + JSON.stringify({ erro: r.error && r.error.message, sinal: r.signal, stderr: r.stderr }));
    assert.doesNotMatch(r.stdout, /^v\d+\./, 'rodou o plantado: ' + JSON.stringify(r.stdout));
    assert.match(r.stdout, /^git version /, 'o git do PATH nao respondeu (git fora do PATH?): ' + JSON.stringify(r.stdout));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// O guarda: todo script que carrega o child_process (require ou import(), com aspas ou crase) liga a protecao com a
// linha exata, no comeco da linha e sem argumento: um comentario que so cita o nome, ou a chamada com o env do filho
// (que nao vale, ver o comentario da lib), reprova aqui.
const CARREGA = /(?:require|import)\(\s*['"`](?:node:)?child_process['"`]\s*\)/;
const CHAMADA = /^require\('\.\/(?:lib\/)?busca-do-programa\.js'\)\.protegerBusca\(\);/m;
test('#25: todo arquivo de scripts/ que usa o child_process chama o protegerBusca', () => {
  assert.ok(CHAMADA.test("require('./lib/busca-do-programa.js').protegerBusca(); // x"), 'a linha certa passa');
  for (const errada of ["// require('./lib/busca-do-programa.js').protegerBusca();", "require('./lib/busca-do-programa.js').protegerBusca(env);"]) {
    assert.ok(!CHAMADA.test(errada), 'nao passa: ' + errada);
  }
  assert.ok(CARREGA.test('import(`node:child_process`)'), 'o import() com crase entra na varredura');
  const faltam = [];
  let vistos = 0;
  (function varrer(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { varrer(p); continue; }
      if (!e.name.endsWith('.js')) continue;
      const t = fs.readFileSync(p, 'utf8');
      if (!CARREGA.test(t)) continue;
      vistos++;
      if (!CHAMADA.test(t)) faltam.push(path.relative(RAIZ, p).replace(/\\/g, '/'));
    }
  })(path.join(RAIZ, 'scripts'));
  // 11 = os arquivos com child_process na 0.101.0 (eram 12; o painel-tailscale.js saiu na D976). Se um deixar de usar o
  // child_process de proposito, baixe o piso.
  assert.ok(vistos >= 11, 'achou so ' + vistos + ' arquivos com child_process: a varredura quebrou, ou um deixou de usar (baixe o piso)');
  assert.deepStrictEqual(faltam, []);
});
