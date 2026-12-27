'use strict';
// Pendencia #105, segunda metade: a convencao dos vizinhos (scripts/lib/convencoes.js). A fiacao com o PostToolUse esta no
// fim do test/fiacao.test.js; aqui, os sinais e quando ela cala.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const comum = require('./lib/comum.js');
const { avisar, costume } = require('../scripts/lib/convencoes.js');

const VIZINHO = "const fs = require('fs');\nfunction f() {\n  return fs;\n}\n";

function aviso(vizinhos, texto, nome, tipo) {
  const dir = comum.temporaria('sworn-convencoes-');
  const ext = path.extname(nome || 'novo.js');
  vizinhos.forEach(function (v, i) { fs.writeFileSync(path.join(dir, 'v' + i + ext), v); });
  fs.writeFileSync(path.join(dir, nome || 'novo.js'), texto);
  return avisar({ cwd: dir, tool_input: { file_path: path.join(dir, nome || 'novo.js'), content: texto }, tool_response: { type: tipo || 'create' } });
}

test('#105: le o recuo, os modulos, as aspas e o ponto e virgula', () => {
  assert.deepStrictEqual(costume(VIZINHO, true), { recuo: '2 espacos', modulos: 'require', aspas: 'simples', 'ponto e virgula': 'com' });
  assert.deepStrictEqual(costume('import {\n\ta\n} from "a"\nimport "b"\nfunction f() {\n\treturn a\n}\n', true),
    { recuo: 'tab', modulos: 'import', aspas: 'duplas', 'ponto e virgula': 'sem' });
  assert.deepStrictEqual(costume('/*\n * nota\n */\n', true), { recuo: null, modulos: null, aspas: null, 'ponto e virgula': null });
});

test('#105: avisa so do sinal em que 3 vizinhos fazem igual e o novo faz diferente', () => {
  const novo = 'const fs = require("fs");\nfunction g() {\n  return fs;\n}\n';
  const a = aviso([VIZINHO, VIZINHO, VIZINHO], novo);
  assert.match(a, /"novo\.js".*aspas - aqui duplas, nos 3 vizinhos simples\./);
  assert.ok(a.indexOf('recuo') === -1 && a.indexOf('modulos') === -1, a);
  assert.strictEqual(aviso([VIZINHO, VIZINHO], novo), null, '2 vizinhos nao fazem convencao');
  assert.strictEqual(aviso([VIZINHO, VIZINHO, VIZINHO, novo], novo), null, 'vizinhos divididos');
  assert.strictEqual(aviso([VIZINHO, VIZINHO, VIZINHO], novo, 'novo.js', 'update'), null, 'so o arquivo novo');
  const py = 'def f():\n    return 1\n';
  assert.match(aviso([py, py, py], 'def g():\n\treturn 1\n', 'novo.py'), /recuo - aqui tab, nos 3 vizinhos 4 espacos/);
});

test('#105: a linha enorme nao trava a leitura', () => {
  const t0 = Date.now();
  costume('const a = require(' + ' '.repeat(200000) + '\n' + ('const x = require( '.repeat(15) + '\n').repeat(300), true);
  assert.ok(Date.now() - t0 < 2000);
});

test('#105: o arquivo grande e a pasta nao gastam as vagas dos 20 vizinhos', () => {
  const grande = 'x\n'.repeat(40000);
  const vizinhos = Array(20).fill(grande).concat([VIZINHO, VIZINHO, VIZINHO]);
  const dir = comum.temporaria('sworn-convencoes-');
  vizinhos.forEach((v, i) => fs.writeFileSync(path.join(dir, 'v' + String(i).padStart(2, '0') + '.js'), v));
  const texto = 'const fs = require("fs");\n';
  fs.writeFileSync(path.join(dir, 'z.js'), texto);
  assert.match(String(avisar({ cwd: dir, tool_input: { file_path: path.join(dir, 'z.js'), content: texto },
    tool_response: { type: 'create' } })), /aspas - aqui duplas, nos 3 vizinhos/);
});

test('#105: a linha de continuacao e o texto de template nao decidem o recuo', () => {
  assert.strictEqual(costume('const total = soma(a,\n                   b);\n', true).recuo, null);
  assert.strictEqual(costume('const u = `\n      uso:`;\n', true).recuo, null);
  assert.strictEqual(costume('if (a &&\n    b) c();\n', true).recuo, null);
  assert.strictEqual(costume('soma(\n    a);\n', true).recuo, '4 espacos');
  assert.strictEqual(costume('def f\n  1\nend\n', false).recuo, '2 espacos');
  assert.strictEqual(costume('const u = `uso:\nsworn abre\n      a ajuda\nfim`;\n', true).recuo, null, 'o meio do template');
  assert.strictEqual(costume("const c = '`';\nif (a) {\n  b();\n}\n", true).recuo, '2 espacos', 'a crase dentro de aspas nao abre template');
  assert.strictEqual(costume('const a = b\n    ? c\n    : d;\nlista\n    .map(f);\n', true).recuo, null);
  assert.strictEqual(costume('const a = {\n  ...b\n};\n', true).recuo, '2 espacos');
});

test('#105: a continuacao por outros operadores, o apostrofo no template e a crase solta nao decidem o recuo', () => {
  for (const op of ['- d', '/ d', '% d', '> d']) assert.strictEqual(costume('const t = base\n          ' + op + ';\n', true).recuo, null, op);
  const u = "const m = `it's ${x}` + 'fim';\nconst USO = `Uso: x\n         x --tudo`;\nfunction f() {\n  g();\n}\n";
  assert.strictEqual(costume(u, true).recuo, '2 espacos');
  assert.strictEqual(costume(u.slice(0, u.indexOf('function')), true).recuo, null);
  assert.strictEqual(costume('const r = /`/; // uma ` solta\n/* outra ` */\nif (r) {\n  r();\n}\n', true).recuo, '2 espacos');
  assert.strictEqual(costume('const u = `${a ? `x` : `y`}\n      meio`;\n', true).recuo, null, 'template aninhado');
  assert.strictEqual(costume('function f() {\n  g();\n}\nconst u = `aberto\n', true).recuo, null, 'em duvida, calado');
});
