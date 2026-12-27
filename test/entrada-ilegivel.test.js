'use strict';
// #84: a entrada que o portao de protecao nao le nega (antes virava {} e a chamada passava). Os outros ganchos seguem
// em {}. Cada caso roda o script pelo processo de verdade, numa pasta temporaria.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { lerSaida } = require('../scripts/lib/harness.js');

const RAIZ = path.join(__dirname, '..');
const BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-ilegivel-'));
const LIGADO = path.join(BASE, 'ligado');
const DESLIGADO = path.join(BASE, 'desligado');
fs.mkdirSync(LIGADO);
fs.mkdirSync(path.join(DESLIGADO, '.claude', 'sworn'), { recursive: true });
fs.writeFileSync(path.join(DESLIGADO, '.claude', 'sworn', 'projeto.json'), '{"travas":{"destrutivo":false}}');
test.after(() => fs.rmSync(BASE, { recursive: true, force: true }));

function rodar(args, entrada, cwd) {
  const r = spawnSync(process.execPath, [path.join(RAIZ, 'scripts', args[0])].concat(args.slice(1)), {
    cwd: cwd || LIGADO, encoding: 'utf8', timeout: 30000, windowsHide: true,
    input: typeof entrada === 'string' ? entrada : JSON.stringify(entrada),
    env: Object.assign({}, process.env, { SWORN_TMP: path.join(BASE, '_sessoes'), SWORN_VIGIA: path.join(BASE, '_vigia'),
      CLAUDE_PROJECT_DIR: '' })
  });
  // o processo que nem abriu ou morreu no prazo sai com status null: a causa esta no error e no signal
  assert.strictEqual(r.status, 0, args.join(' ') + ': error ' + (r.error && r.error.message) + ', signal ' + r.signal +
    ', stderr ' + r.stderr);
  return r.stdout;
}

/** Nem nega a ferramenta, nem segura o fecho, nem segura a mensagem: as tres formas de barrar que o harness entende. */
function naoBarra(args) {
  const d = lerSaida(rodar(args, '{cortado'));
  assert.deepStrictEqual([d.negar, d.bloquear, d.segurar], [undefined, undefined, undefined], args.join(' ') + ': ' + d.bruto);
}

function motivo(stdout, rotulo) {
  assert.notStrictEqual(stdout, '', rotulo + ': passou');
  const h = JSON.parse(stdout).hookSpecificOutput;
  assert.strictEqual(h.permissionDecision, 'deny', rotulo);
  assert.strictEqual(h.hookEventName, 'PreToolUse', rotulo);
  assert.match(h.permissionDecisionReason, /^sworn: chamada barrada: .*Repita a chamada com o pedido inteiro e o campo em texto; se barrar de novo, avise o dono/, rotulo);
  return h.permissionDecisionReason;
}

const PORTOES = ['portao-shell.js', 'portao-destrutivo.js', 'portao-escopo.js'];
const ILEGIVEIS = ['', '  \n', '{"tool_name":"Bash","tool_input":{"command":"amostra-segredo', 'isto nao e json',
  'null', '[]', '42', '"amostra-segredo"'];

for (const portao of PORTOES) {
  test('#84: ' + portao + ' nega a entrada que nao le, sem colar o conteudo', () => {
    for (const bruto of ILEGIVEIS) {
      assert.doesNotMatch(motivo(rodar([portao], bruto), portao + ' ' + JSON.stringify(bruto)), /amostra/);
    }
  });

  test('#84: ' + portao + ' nega o tool_input que nao e objeto', () => {
    for (const ti of [null, 'x', 7, ['x']]) {
      motivo(rodar([portao], { cwd: LIGADO, tool_name: 'Bash', tool_input: ti }), portao + ' ' + JSON.stringify(ti));
    }
  });

  test('#84: ' + portao + ' passa o JSON valido sem comando nem caminho', () => {
    for (const e of [{}, { cwd: LIGADO, tool_name: 'Monitor', tool_input: { ws: { url: 'wss://x' } } },
      { cwd: LIGADO, tool_name: 'Bash', tool_input: {} }]) {
      assert.strictEqual(rodar([portao], e), '', portao + ' ' + JSON.stringify(e));
    }
  });
}

test('#84: command que veio e nao e texto nega nos portoes de shell', () => {
  for (const portao of ['portao-shell.js', 'portao-destrutivo.js']) {
    for (const [ferramenta, command] of [['Bash', 42], ['PowerShell', ['ls']], ['Monitor', null], ['Bash', { a: 1 }]]) {
      motivo(rodar([portao], { cwd: LIGADO, tool_name: ferramenta, tool_input: { command } }),
        portao + ' ' + ferramenta + ' ' + JSON.stringify(command));
    }
  }
});

test('#84: file_path ou notebook_path que veio e nao e texto nega no portao de escopo', () => {
  for (const ti of [{ file_path: 7 }, { file_path: null }, { file_path: ['a.js'] }, { notebook_path: {} }]) {
    motivo(rodar(['portao-escopo.js'], { cwd: LIGADO, tool_name: 'Write', tool_input: ti }), JSON.stringify(ti));
  }
});

test('#84: com travas.destrutivo false os portoes de shell passam, o de escopo nao', () => {
  for (const portao of ['portao-shell.js', 'portao-destrutivo.js']) {
    assert.strictEqual(rodar([portao], '{cortado', DESLIGADO), '', portao);
    assert.strictEqual(rodar([portao], { cwd: DESLIGADO, tool_name: 'Bash', tool_input: { command: 42 } }), '', portao);
  }
  motivo(rodar(['portao-escopo.js'], '{cortado', DESLIGADO), 'escopo');
});

test('#84: a ponte nega no formato do harness a entrada ilegivel dos portoes de protecao', () => {
  for (const script of ['portao-shell', 'portao-destrutivo', 'portao-escopo']) {
    motivo(rodar(['ponte.js', 'codex', script], '{cortado'), 'codex ' + script);
    const saida = rodar(['ponte.js', 'opencode', script], '');
    assert.notStrictEqual(saida, '', 'opencode ' + script + ': passou');
    assert.match(JSON.parse(saida).negar, /^sworn: chamada barrada: /, script);
  }
  assert.strictEqual(rodar(['ponte.js', 'codex', 'portao-shell'], '{cortado', DESLIGADO), '');
});

test('#84: a ponte le a trava do projeto da sessao (o cwd da entrada), nao da pasta em que o processo roda', () => {
  const torta = (cwd) => ({ cwd: cwd, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: 'x' });
  motivo(rodar(['ponte.js', 'codex', 'portao-destrutivo'], torta(LIGADO), DESLIGADO), 'ligada na sessao');
  assert.strictEqual(rodar(['ponte.js', 'codex', 'portao-destrutivo'], torta(DESLIGADO), LIGADO), '');
});

test('#84: os outros ganchos seguem sem barrar com a entrada ilegivel', () => {
  for (const script of ['portao-estilo.js', 'portao-commit.js', 'portao-pacote.js', 'portao-decisao.js',
    'portao-fecho.js', 'marcar-trabalho.js']) naoBarra([script]);
  for (const script of ['abertura', 'portao-fecho', 'portao-decisao']) naoBarra(['ponte.js', 'codex', script]);
});
