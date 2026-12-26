'use strict';
// D1033 (#72): o Claude Code 2.1.353 consertou o modo auto, que recusava a chamada mudada por gancho (e as outras da
// mesma resposta). Dele em diante o sworn volta a consertar a chamada sozinho (o cd solto, o modelo do inspetor); nas
// versoes de antes, e quando a versao nao se le, segue a negacao curta da D945. A versao sai do campo `version` da
// raiz das linhas da transcricao: a entrada do gancho nao a traz.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const comum = require('./lib/comum.js');
const modoAuto = require('../scripts/lib/modo-auto.js');

/** As linhas (objeto vira JSON; texto vai como veio) numa transcricao nova. */
function transcricao(linhas) {
  const arquivo = path.join(comum.temporaria('sworn-modo-auto-'), 'sessao.jsonl');
  fs.writeFileSync(arquivo, linhas.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n') + '\n');
  return arquivo;
}

const fala = (versao, extra) => Object.assign({ type: 'assistant', version: versao,
  message: { model: 'claude-haiku-5-5', content: [] } }, extra);

test('D1033: a versao do Claude Code e o `version` da raiz da ultima linha que o traz', () => {
  assert.strictEqual(modoAuto.versaoDoClaudeCode(transcricao([fala('2.1.358')])), '2.1.358');
  // a sessao retomada num Claude Code mais novo: vale a ultima linha
  assert.strictEqual(modoAuto.versaoDoClaudeCode(transcricao([fala('2.1.300'), fala('2.1.358')])), '2.1.358');
  assert.strictEqual(modoAuto.versaoDoClaudeCode(transcricao([fala('2.1.358'), fala('2.1.300')])), '2.1.300');
  // a linha sem o campo (o resumo, a foto dos arquivos) nao esconde a de antes
  assert.strictEqual(modoAuto.versaoDoClaudeCode(transcricao([fala('2.1.353'), { type: 'summary', summary: 'x' },
    { type: 'file-history-snapshot', snapshot: {} }])), '2.1.353');
  // o `version` de dentro (a entrada de uma ferramenta, o resultado dela, um texto) nao e a versao do Claude Code
  const dentro = [
    { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Write', input: { version: '9.9.9' } }] } },
    { type: 'user', toolUseResult: { version: '9.9.9' }, message: { content: 'ok' } },
    { type: 'user', message: { content: 'o package.json diz "version":"9.9.9", e a linha {"version":"9.9.9"}' } }
  ];
  assert.strictEqual(modoAuto.versaoDoClaudeCode(transcricao(dentro)), null);
  assert.strictEqual(modoAuto.versaoDoClaudeCode(transcricao([fala('2.1.353')].concat(dentro))), '2.1.353');
  // o que nao e texto nao e versao; a linha cortada (o comeco da cauda) ou torta fica de fora, sem lancar
  assert.strictEqual(modoAuto.versaoDoClaudeCode(transcricao([{ type: 'user', version: 2 }, { type: 'user', version: '' },
    { type: 'user', version: null }, 'null', '[1]', '"version"'])), null);
  // e nao esconde a versao de verdade que veio antes, seja qual for o valor torto da ultima linha
  for (const torto of [2, '', null, false, ['2.1.300'], { a: '2.1.300' }]) {
    assert.strictEqual(modoAuto.versaoDoClaudeCode(transcricao([fala('2.1.340'), { type: 'user', version: torto }])),
      '2.1.340', 'version ' + JSON.stringify(torto));
  }
  assert.strictEqual(modoAuto.versaoDoClaudeCode(transcricao(['sion":"9.9.9","type":"user"}', fala('2.1.340'),
    '{"type":"user","version":"9.9.9"'])), '2.1.340');
});

test('D1033: sem transcricao que se leia, a versao e null', () => {
  for (const caminho of [undefined, null, '', 7, {}, path.join(comum.temporaria('sworn-modo-auto-'), 'nao-existe.jsonl')]) {
    assert.strictEqual(modoAuto.versaoDoClaudeCode(caminho), null, String(caminho));
  }
  assert.strictEqual(modoAuto.versaoDoClaudeCode(transcricao([])), null);
  // uma pasta no lugar do arquivo
  assert.strictEqual(modoAuto.versaoDoClaudeCode(comum.temporaria('sworn-modo-auto-')), null);
});

test('D1033: a versao sai da cauda; a linha de antes dela nao conta', () => {
  // a 1a linha traz a versao e fica antes da cauda de 1 KB; a cauda so tem linhas sem o campo
  const cheio = [fala('2.1.358')];
  for (let i = 0; i < 40; i++) cheio.push({ type: 'summary', summary: 'x'.repeat(100) });
  const arquivo = transcricao(cheio);
  assert.strictEqual(modoAuto.versaoDoClaudeCode(arquivo, 1024), null);
  assert.strictEqual(modoAuto.versaoDoClaudeCode(arquivo), '2.1.358', 'na cauda de sempre a linha cabe');
});

test('D1033: recusaMudanca - so no modo auto, com o Claude Code de antes do 2.1.353 ou de versao que nao se le', () => {
  const em = (versao, modo) => modoAuto.recusaMudanca({ permission_mode: modo === undefined ? 'auto' : modo,
    transcript_path: versao === null ? undefined : transcricao([fala(versao)]) });
  for (const v of ['2.1.353', '2.1.354', '2.1.358', '2.2.0', '2.10.0', '3.0.0', '10.0.0', '2.1.1000']) {
    assert.strictEqual(em(v), false, v + ' ja traz o conserto');
  }
  for (const v of ['2.1.352', '2.1.296', '2.1.99', '2.0.999', '1.9.999', '0.0.0']) {
    assert.strictEqual(em(v), true, v + ' ainda recusa a chamada mudada');
  }
  // a versao que nao se le fica no lado seguro: nega, como antes
  for (const v of [null, 'abc', '2.1', 'v2.1.358', '']) assert.strictEqual(em(v), true, 'versao ' + v);
  // fora do modo auto nunca recusa, com qualquer versao, e nem abre a transcricao
  for (const modo of ['default', 'plan', 'acceptEdits', 'bypassPermissions', '', null, 'AUTO']) {
    assert.strictEqual(em('2.1.100', modo), false, 'modo ' + modo);
    assert.strictEqual(em(null, modo), false, 'modo ' + modo);
  }
  assert.strictEqual(modoAuto.recusaMudanca(null), false);
  assert.strictEqual(modoAuto.recusaMudanca(undefined), false);
  assert.strictEqual(modoAuto.recusaMudanca({}), false);
  assert.deepStrictEqual(modoAuto.CONSERTO, [2, 1, 353]);
});

test('D1033: fora do modo auto a lib nao carrega o leitor de transcricao', () => {
  const r = comum.nodeSync(process.execPath, ['-e',
    'const m = require(' + JSON.stringify(path.join(__dirname, '..', 'scripts', 'lib', 'modo-auto.js')) + ');' +
    'm.recusaMudanca({ permission_mode: "default", transcript_path: "x" });' +
    'process.stdout.write(JSON.stringify(Object.keys(require.cache).map((f) => require("node:path").basename(f))));'],
  { encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.deepStrictEqual(JSON.parse(r.stdout).filter((n) => n === 'transcricoes.js' || n === 'harness.js'), []);
});
