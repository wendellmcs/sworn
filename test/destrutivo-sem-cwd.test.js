'use strict';
// #31 (revisao cega da 0.100.1): sem `cwd` no evento, a pasta do shell nao se conhece. O nome relativo resolvido contra
// a pasta do processo do gancho aprovava um arquivo do escopo enquanto o shell, numa subpasta, apagava outro.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const comum = require('./lib/comum.js');

/** Um projeto com `src/**` no escopo; `chamar(comando, comCwd)` devolve 'passa' ou o motivo da negacao. */
function montar() {
  const dir = fs.realpathSync.native(comum.pasta('sem-cwd'));
  const sworn = path.join(dir, '.claude', 'sworn');
  fs.mkdirSync(sworn, { recursive: true });
  fs.writeFileSync(path.join(sworn, 'projeto.json'), JSON.stringify({ versaoConfig: 1, marchaPadrao: 'padrao' }));
  fs.writeFileSync(path.join(sworn, 'escopo.md'),
    '# Escopo\n**Objetivo:** 31\n## Dentro\n- src/**\n## Fora\n- nada/**\n');
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'a.js'), 'x');
  fs.writeFileSync(path.join(dir, 'fora.txt'), 'x');
  const env = Object.assign({}, process.env, { SWORN_TMP: comum.pasta('sem-cwd-tmp') });
  const chamar = function (comando, comCwd) {
    const entrada = { session_id: 's31', tool_name: 'Bash', tool_input: { command: comando } };
    if (comCwd) entrada.cwd = dir;
    // a pasta do processo do gancho e a raiz do projeto: e a ela que o codigo antigo recorria
    const h = (comum.ganchoEmProcesso('scripts/portao-destrutivo.js', entrada, { env: env, cwd: dir }) || {})
      .hookSpecificOutput;
    return h && h.permissionDecision === 'deny' ? h.permissionDecisionReason : 'passa';
  };
  return { dir: dir.replace(/\\/g, '/'), chamar: chamar };
}

test('#31: sem cwd no evento, o nome relativo nao se libera pelo escopo', () => {
  const p = montar();
  for (const c of ['rm -f src/a.js', 'rm src/a.js', 'unlink src/a.js']) {
    assert.strictEqual(p.chamar(c, true), 'passa', 'com cwd segue livre no escopo: ' + c);
    assert.notStrictEqual(p.chamar(c, false), 'passa', 'sem cwd: ' + c);
  }
});

test('#31: sem cwd, o caminho absoluto nao depende da pasta do shell e segue a regra do escopo', () => {
  const p = montar();
  assert.strictEqual(p.chamar('rm -f "' + p.dir + '/src/a.js"', false), 'passa');
  assert.notStrictEqual(p.chamar('rm -f "' + p.dir + '/fora.txt"', false), 'passa');
  // um absoluto nao salva o relativo ao lado
  assert.notStrictEqual(p.chamar('rm -f "' + p.dir + '/src/a.js" src/a.js', false), 'passa');
});
