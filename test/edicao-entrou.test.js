'use strict';
// D1016 (pedido 283, item 3 do plano Lacos & Grafos): depois de um Edit ou Write, o texto novo tem de estar no arquivo.
// O caso real: o Edit gravou o acento como \u00e9 porque a linha vizinha usava escapes (memoria do projeto). So aviso.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const comum = require('./lib/comum.js');

const RAIZ = path.join(__dirname, '..');
const lib = require('../scripts/lib/edicao-entrou.js');

function temp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-edicao-entrou-'));
}

test('D1016: o Edit cujo texto novo nao esta no arquivo avisa, com o arquivo e a linha que faltou', () => {
  const aviso = lib.avisoDeEdicao('Edit', { file_path: 'a.js', new_string: "const nome = 'caf\u00e9';\nconst b = 2;" },
    "const nome = 'caf\\u00e9';\nconst b = 2;\n");
  assert.ok(aviso, 'devia avisar');
  assert.match(aviso, /a\.js/);
  assert.match(aviso, /caf\u00e9/, 'o aviso cita a linha que nao entrou: ' + aviso);
  assert.doesNotMatch(aviso, /const b = 2/, 'a linha que entrou nao e citada: ' + aviso);
});

test('D1016: a linha curta que existe noutro ponto do arquivo ainda e citada quando o pedaco pedido quebra nela', () => {
  const aviso = lib.avisoDeEdicao('Edit', { file_path: 'a.js', new_string: 'a();\nb();' }, 'b();\na();\nc();\n');
  assert.ok(aviso, 'devia avisar');
  assert.match(aviso, /a 1a linha que falta: "b\(\);"/, 'a linha onde o pedaco quebra: ' + aviso);
});

test('D1016: o Write grande que difere so na ultima linha cita essa linha, sem custo de uma busca por linha', () => {
  const linhas = [];
  for (let i = 0; i < 30000; i++) linhas.push('const v' + i + ' = ' + i + ';');
  const disco = linhas.join('\n') + '\n';
  const pedido = linhas.slice(0, -1).concat(['const fim = 0;']).join('\n') + '\n';
  const t0 = process.cpuUsage();
  const aviso = lib.avisoDeEdicao('Write', { file_path: 'g.js', content: pedido }, disco);
  const ms = comum.cpuDesde(t0); // CPU, nao relogio: a maquina ocupada nao reprova
  assert.ok(aviso && aviso.includes('"const fim = 0;"'), 'cita a linha certa: ' + aviso);
  assert.ok(ms < 1500, 'demorou ' + ms + ' ms');
});

test('D1016: o Edit que entrou fica em silencio, tambem com CRLF no arquivo e aspas curvas preservadas', () => {
  assert.strictEqual(lib.avisoDeEdicao('Edit', { file_path: 'a.js', new_string: 'x = 1;\ny = 2;' }, 'antes\r\nx = 1;\r\ny = 2;\r\n'), null);
  assert.strictEqual(lib.avisoDeEdicao('Edit', { file_path: 'a.md', new_string: 'diz "oi" e \'tchau\'' },
    'texto: diz \u201coi\u201d e \u2018tchau\u2019\n'), null);
  assert.strictEqual(lib.avisoDeEdicao('Edit', { file_path: 'a.js', new_string: '' }, 'qualquer'), null, 'apagar nao tem o que conferir');
});

test('D1016: o Write confere o arquivo inteiro', () => {
  assert.strictEqual(lib.avisoDeEdicao('Write', { file_path: 'b.txt', content: 'um\ndois\n' }, 'um\r\ndois\r\n'), null);
  assert.strictEqual(lib.avisoDeEdicao('Write', { file_path: 'b.txt', content: 'um\ndois\n' }, '\ufeffum\ndois\n'), null, 'BOM nao conta');
  const aviso = lib.avisoDeEdicao('Write', { file_path: 'b.txt', content: 'um\ndois\n' }, 'um\ntres\n');
  assert.ok(aviso && /b\.txt/.test(aviso) && /dois/.test(aviso), 'devia avisar citando a linha: ' + aviso);
});

test('D1016: outra ferramenta, arquivo que nao se le ou entrada torta ficam em silencio', () => {
  assert.strictEqual(lib.avisoDeEdicao('Read', { file_path: 'a.js' }, 'x'), null);
  assert.strictEqual(lib.avisoDeEdicao('Edit', { file_path: 'a.js', new_string: 'x' }, null), null);
  assert.strictEqual(lib.avisoDeEdicao('Edit', null, 'x'), null);
  assert.strictEqual(lib.avisoDeEdicao('Edit', { file_path: 'a.js', new_string: 7 }, 'x'), null);
});

function marcar(dir, entrada) {
  const r = comum.nodeSync(process.execPath, [path.join(RAIZ, 'scripts', 'marcar-trabalho.js')], {
    cwd: dir,
    encoding: 'utf8',
    input: JSON.stringify(Object.assign({ session_id: 'edicao-entrou', cwd: dir }, entrada)),
    env: Object.assign({}, process.env, { SWORN_TMP: path.join(dir, '_sessoes') })
  });
  assert.strictEqual(r.status, 0, r.stderr);
  return r.stdout;
}

test('D1016 pelo gancho: o Edit pos o aviso no contexto so quando o texto nao entrou', () => {
  const dir = temp();
  try {
    const arquivo = path.join(dir, 'c.js');
    fs.writeFileSync(arquivo, "const s = 'caf\\u00e9';\n");
    const torto = marcar(dir, { tool_name: 'Edit', tool_input: { file_path: arquivo, old_string: 'x', new_string: "const s = 'caf\u00e9';" } });
    assert.match(torto, /additionalContext/, 'sem aviso: ' + torto);
    assert.match(JSON.parse(torto).hookSpecificOutput.additionalContext, /c\.js/);
    fs.writeFileSync(arquivo, "const s = 'caf\u00e9';\n");
    const certo = marcar(dir, { tool_name: 'Edit', tool_input: { file_path: arquivo, old_string: 'x', new_string: "const s = 'caf\u00e9';" } });
    assert.doesNotMatch(certo, /additionalContext/, 'aviso falso: ' + certo);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
