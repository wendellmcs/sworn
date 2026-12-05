'use strict';
// Os arquivos da pasta do painel (scripts/lib/painel-ponte.js, fase 5, D961): o gravador seguro, o codigo da maquina
// (R4), a ligacao a um painel central (R5) e o registro da publicacao na 443 (R9). Cada teste usa uma pasta de config
// propria (CLAUDE_CONFIG_DIR num env de mentira), nunca a do dono.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ponte = require('../scripts/lib/painel-ponte.js');

function envNovo(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'painel-ponte-'));
  t.after(function () { fs.rmSync(dir, { recursive: true, force: true }); });
  return { CLAUDE_CONFIG_DIR: dir };
}

const HEX = 'a'.repeat(64);
const HEX2 = '0123456789abcdef'.repeat(4);

function sobra(env) {
  return fs.readdirSync(ponte.pasta(env)).filter(function (n) { return n.endsWith('.tmp'); });
}

test('gravarSeguro: grava o JSON, troca o arquivo inteiro e nao deixa temporario', function (t) {
  const env = envNovo(t);
  const arq = path.join(ponte.pasta(env), 'x.json');
  assert.strictEqual(ponte.gravarSeguro(arq, { a: 1 }), arq);
  ponte.gravarSeguro(arq, { b: 2 });
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(arq, 'utf8')), { b: 2 });
  assert.deepStrictEqual(sobra(env), []);
});

test('gravarSeguro: a falha tira o temporario e repassa o erro', function (t) {
  const env = envNovo(t);
  const arq = path.join(ponte.pasta(env), 'pasta-no-lugar');
  fs.mkdirSync(path.join(arq, 'dentro'), { recursive: true });
  // o erro repassado e o do sistema de arquivos (com code), nao um da limpeza nem um TypeError
  assert.throws(function () { ponte.gravarSeguro(arq, { a: 1 }); },
    function (e) { return typeof e.code === 'string' && /^E[A-Z]+$/.test(e.code); });
  assert.deepStrictEqual(sobra(env), []);
});

test('gravar da ponte segue igual pelo gravarSeguro (so os tres campos)', function (t) {
  const env = envNovo(t);
  ponte.gravar({ porta: 4321, token: HEX, pid: 99, extra: 'x' }, env);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(ponte.caminho(env), 'utf8')), { porta: 4321, token: HEX, pid: 99 });
  assert.throws(function () { ponte.gravar({ porta: 0, token: HEX, pid: 1 }, env); }, /fora da forma/);
});

test('lerCodigo: ausente, gravado e ilegivel sao tres respostas, nunca lanca (R4)', function (t) {
  const env = envNovo(t);
  assert.deepStrictEqual(ponte.lerCodigo(env), { ausente: true });
  ponte.gravarCodigo(HEX2, env);
  assert.deepStrictEqual(ponte.lerCodigo(env), { codigo: HEX2 });
  const arq = ponte.caminhoDoCodigo(env);
  // o arquivo vazio (queda entre criar e escrever) e ilegivel, nunca ausente: ausente geraria outro codigo por cima
  for (const cru of ['', 'nao e json', '{}', 'null', '{"codigo": ""}', '{"codigo": 5}', '{"codigo": "' + 'A'.repeat(64) + '"}',
    '{"codigo": "' + 'a'.repeat(63) + '"}', '{"codigo": "' + 'a'.repeat(64) + '\\n"}']) {
    fs.writeFileSync(arq, cru);
    assert.deepStrictEqual(ponte.lerCodigo(env), { ilegivel: true }, cru);
  }
  fs.unlinkSync(arq);
  fs.mkdirSync(arq);
  assert.deepStrictEqual(ponte.lerCodigo(env), { ilegivel: true }, 'uma pasta no lugar do arquivo e ilegivel, nao ausente');
});

test('gravarCodigo: so 64 hex minusculos', function (t) {
  const env = envNovo(t);
  for (const ruim of ['A'.repeat(64), 'a'.repeat(63), 'g'.repeat(64), '', 5, null, undefined]) {
    assert.throws(function () { ponte.gravarCodigo(ruim, env); }, /fora da forma/, String(ruim));
  }
  assert.deepStrictEqual(ponte.lerCodigo(env), { ausente: true });
});

test('remoto: grava, le e apaga; o que nao e a origem https de um .ts.net vira sem ligacao (R5)', function (t) {
  const env = envNovo(t);
  assert.strictEqual(ponte.lerRemoto(env), null);
  assert.strictEqual(ponte.apagarRemoto(env), false);
  ponte.gravarRemoto({ base: 'https://estacao.tail1234.ts.net', codigo: HEX, extra: 1 }, env);
  assert.deepStrictEqual(ponte.lerRemoto(env), { base: 'https://estacao.tail1234.ts.net', codigo: HEX });
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(ponte.caminhoDoRemoto(env), 'utf8')),
    { base: 'https://estacao.tail1234.ts.net', codigo: HEX }, 'so os dois campos vao ao disco');
  assert.strictEqual(ponte.apagarRemoto(env), true);
  assert.strictEqual(ponte.lerRemoto(env), null);
  const ruins = ['http://estacao.tail1234.ts.net', 'https://estacao.tail1234.ts.net/', 'https://Estacao.tail1234.ts.net',
    'https://estacao.tail1234.ts.net:8443', 'https://x' + '@estacao.ts.net', 'https://ts.net', 'https://estacao.ts.net.evil.com',
    'https://estacaoxts.net', 'https://127.0.0.1', 'https://-a.ts.net', 'https://' + 'a'.repeat(300) + '.ts.net',
    '', null, 5, 'https://a..ts.net', 'https://estação.tail1234.ts.net', ' https://estacao.tail1234.ts.net'];
  for (const base of ruins) {
    assert.throws(function () { ponte.gravarRemoto({ base, codigo: HEX }, env); }, /fora da forma/, String(base));
    fs.writeFileSync(ponte.caminhoDoRemoto(env), JSON.stringify({ base, codigo: HEX }));
    assert.strictEqual(ponte.lerRemoto(env), null, String(base));
  }
  // a base valida, so o codigo errado: a recusa e pelo codigo
  for (const codigo of ['A'.repeat(64), '', undefined]) {
    assert.throws(function () { ponte.gravarRemoto({ base: 'https://estacao.tail1234.ts.net', codigo }, env); },
      /fora da forma/, String(codigo));
  }
  // uma pasta no lugar da ligacao: ler e apagar nao lancam
  assert.strictEqual(ponte.apagarRemoto(env), true, 'o arquivo do ultimo caso ruim sai');
  fs.mkdirSync(ponte.caminhoDoRemoto(env));
  assert.strictEqual(ponte.lerRemoto(env), null, 'pasta no lugar');
  assert.doesNotThrow(function () { ponte.apagarRemoto(env); });
  fs.rmdirSync(ponte.caminhoDoRemoto(env));
  fs.writeFileSync(ponte.caminhoDoRemoto(env), 'nao e json');
  assert.strictEqual(ponte.lerRemoto(env), null);
});

test('publicacao: grava, le; so o proprio pid apaga; ilegivel conta como ausente (R9)', function (t) {
  const env = envNovo(t);
  assert.strictEqual(ponte.lerPublicacao(env), null);
  assert.strictEqual(ponte.apagarPublicacao(7, env), false);
  ponte.gravarPublicacao({ porta: 4321, pid: 7, extra: 1 }, env);
  assert.deepStrictEqual(ponte.lerPublicacao(env), { porta: 4321, pid: 7 });
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(ponte.caminhoDaPublicacao(env), 'utf8')), { porta: 4321, pid: 7 },
    'so os dois campos vao ao disco');
  assert.strictEqual(ponte.apagarPublicacao(8, env), false);
  assert.deepStrictEqual(ponte.lerPublicacao(env), { porta: 4321, pid: 7 }, 'outro pid nao apaga');
  assert.strictEqual(ponte.apagarPublicacao(7, env), true);
  assert.strictEqual(ponte.lerPublicacao(env), null);
  for (const borda of [1, 65535]) {
    ponte.gravarPublicacao({ porta: borda, pid: 7 }, env);
    assert.deepStrictEqual(ponte.lerPublicacao(env), { porta: borda, pid: 7 }, 'a porta ' + borda + ' vale');
  }
  assert.strictEqual(ponte.apagarPublicacao(7, env), true);
  for (const ruim of [{ porta: 0, pid: 7 }, { porta: 65536, pid: 7 }, { porta: 4321, pid: 0 }, { porta: '4321', pid: 7 },
    { porta: 4321.5, pid: 7 }, { porta: -1, pid: 7 }, { porta: 4321, pid: -1 }, { porta: null, pid: 7 }, { pid: 7 },
    { porta: 4321 }, null]) {
    assert.throws(function () { ponte.gravarPublicacao(ruim, env); }, /fora da forma/, JSON.stringify(ruim));
    fs.writeFileSync(ponte.caminhoDaPublicacao(env), JSON.stringify(ruim));
    assert.strictEqual(ponte.lerPublicacao(env), null, JSON.stringify(ruim));
  }
  fs.writeFileSync(ponte.caminhoDaPublicacao(env), '{');
  assert.strictEqual(ponte.lerPublicacao(env), null);
  assert.strictEqual(ponte.apagarPublicacao(7, env), false, 'ilegivel nao e apagado por pid nenhum');
});

test('os tres arquivos ficam na pasta da ponte', function (t) {
  const env = envNovo(t);
  const dir = ponte.pasta(env);
  assert.strictEqual(path.dirname(ponte.caminhoDoCodigo(env)), dir);
  assert.strictEqual(path.dirname(ponte.caminhoDoRemoto(env)), dir);
  assert.strictEqual(path.dirname(ponte.caminhoDaPublicacao(env)), dir);
});
