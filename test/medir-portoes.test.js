'use strict';
// #92 (D1043): o corpus rotulado dos portoes roda na suite (decisao errada reprova), e o scripts/medir-portoes.js
// compara versoes, mede a latencia e monta o placebo do medir-travas.js.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const comum = require('./lib/comum.js');
const medir = require('../scripts/medir-portoes.js');
const corpus = require('../scripts/lib/corpus-portoes.js');

const RAIZ = path.join(__dirname, '..');

/** Copia do plugin com as pastas dadas. */
function copia(nome, pastas) {
  const dir = comum.pasta('medir-portoes-' + nome);
  for (const p of pastas) fs.cpSync(path.join(RAIZ, p), path.join(dir, p), { recursive: true });
  return dir;
}

test('#92: o caso do intocavel mede a lista intocaveis, e nao o escopo', async () => {
  const sem = JSON.parse(JSON.stringify(corpus));
  sem.casos = sem.casos.filter(function (c) { return c.nome === 'arquivo intocavel'; });
  sem.projetos.padrao['.claude/sworn/projeto.json'].intocaveis = [];
  const r = await medir.rodarCorpus(RAIZ, sem, 1);
  assert.deepStrictEqual(r.map(function (c) { return c.decisao; }), ['passa']);
});

test('#92: cada caso do corpus da a decisao certa no codigo do disco, e um terco ou mais tem de passar', async () => {
  const r = await medir.rodarCorpus(RAIZ, corpus, 4);
  assert.deepStrictEqual(r.map(function (c) { return c.nome; }), corpus.casos.map(function (c) { return c.nome; }));
  assert.deepStrictEqual(medir.erradas(r).map(function (e) {
    return '[' + e.portao + '] ' + e.nome + ': espera ' + e.espera + ', deu ' + e.decisao;
  }), [], 'portao mudou de decisao: conserte o portao, ou o rotulo se a mudanca e de proposito');
  assert.strictEqual(r.length, corpus.casos.length);
  assert.ok(corpus.casos.filter(function (c) { return c.espera === 'passa'; }).length * 3 >= corpus.casos.length);
  assert.ok(r.every(function (c) { return c.tempos.length >= 1; }), 'caso que nenhum gancho do hooks.json atendeu');
});

test('#92: contra outra versao, a decisao que mudou aparece com o caso e os dois lados', async () => {
  // a "outra versao" sem o gancho das perguntas ao dono
  const outra = copia('outra', ['scripts', 'hooks']);
  const arquivo = path.join(outra, 'hooks', 'hooks.json');
  const hooks = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
  hooks.hooks.PreToolUse = hooks.hooks.PreToolUse.filter(function (g) { return g.matcher !== 'AskUserQuestion'; });
  fs.writeFileSync(arquivo, JSON.stringify(hooks));
  const sub = { projetos: corpus.projetos, casos: corpus.casos.filter(function (c) { return c.nome === 'duas opcoes'; }) };
  assert.deepStrictEqual(medir.mudancas(await medir.rodarCorpus(RAIZ, sub), await medir.rodarCorpus(outra, sub)),
    ['[decisao] duas opcoes: passa -> barra']);
});

test('#92: o portao que cai, o processo que falha e a saida torta sao erro, nunca "passa"', () => {
  assert.strictEqual(medir.decisaoDe({ status: 0, stdout: '', stderr: 'sworn: portao falhou' }),
    'erro: o portao caiu e liberou');
  assert.match(medir.decisaoDe({ status: null, stdout: '', stderr: '', error: { code: 'ETIMEDOUT' } }), /^erro/);
  assert.match(medir.decisaoDe({ status: 1, stdout: '', stderr: '' }), /^erro/);
  assert.match(medir.decisaoDe({ status: 0, stdout: 'x', stderr: '' }), /^erro/);
  assert.strictEqual(medir.decisaoDe({ status: 0, stdout: '{"decision":"block"}', stderr: '' }), 'barra');
  assert.strictEqual(medir.decisaoDe({ status: 0, stdout: '{"systemMessage":"a"}', stderr: '' }), 'avisa');
});

test('#92: a latencia sai por gancho, com a mediana e o p95', () => {
  const tempos = Array.from({ length: 20 }, function (_, i) { return { gancho: 'g.js', ms: 20 - i }; });
  assert.deepStrictEqual(medir.latencia([{ tempos: tempos }, { tempos: [{ gancho: 'a.js', ms: 7.4 }] }]),
    [{ gancho: 'a.js', chamadas: 1, mediana: 7, p95: 7 }, { gancho: 'g.js', chamadas: 20, mediana: 10, p95: 19 }]);
});

test('#92: o placebo nao tem gancho, skill nem agente, e pre-registra igual ao plugin inteiro', () => {
  const dir = comum.pasta('medir-portoes-placebo');
  const destino = path.join(dir, 'placebo');
  medir.placebo(destino);
  for (const p of ['hooks', 'skills', 'agents']) assert.ok(!fs.existsSync(path.join(destino, p)), p);
  assert.ok(fs.existsSync(path.join(destino, '.claude-plugin', 'plugin.json')));
  const congelado = function (plugin, nome) {
    const saida = path.join(dir, nome);
    const r = comum.rodar(path.join(plugin, 'scripts', 'medir-travas.js'), ['--congelar', saida], {});
    assert.strictEqual(r.status, 0, r.stderr);
    return fs.readFileSync(path.join(saida, 'congelado.txt'), 'utf8');
  };
  assert.strictEqual(congelado(destino, 'do-placebo'), congelado(RAIZ, 'do-inteiro'));
  assert.throws(function () { medir.placebo(destino); }, /ja existe/);
});

test('revisao g8: projeto que o corpus nao tem e evento de antes que cai sao erro; perguntar difere de avisar', async () => {
  assert.strictEqual(medir.decisaoDe({ status: 0, stdout: '{"hookSpecificOutput":{"permissionDecision":"ask"}}', stderr: '' }), 'pergunta');
  const um = corpus.casos.find(function (c) { return c.nome === 'duas opcoes'; });
  const errado = await medir.rodarCorpus(RAIZ, { projetos: corpus.projetos, casos: [Object.assign({}, um, { projeto: 'nao-ha' })] });
  assert.match(errado[0].decisao, /^erro: .*nao-ha/);
  const plugin = comum.pasta('medir-portoes-antes');
  fs.mkdirSync(path.join(plugin, 'hooks'));
  fs.writeFileSync(path.join(plugin, 'cai.js'), 'process.exit(3);');
  fs.writeFileSync(path.join(plugin, 'hooks', 'hooks.json'), JSON.stringify({ hooks: { PostToolUse: [{ hooks: [
    { args: ['${CLAUDE_PLUGIN_ROOT}/cai.js'] }] }] } }));
  const r = await medir.rodarCorpus(plugin, { projetos: corpus.projetos, casos: [Object.assign({}, um,
    { antes: [{ hook_event_name: 'PostToolUse' }], espera: 'passa' })] });
  assert.match(r[0].decisao, /^erro: o evento de antes/);
});
