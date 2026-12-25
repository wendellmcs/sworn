'use strict';
// D1023 (pendencia #53): fora do Claude Code o inspetor da revisao cega roda um nivel de esforco acima do da sessao.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-esforco-'));
process.env.SWORN_TMP = TMP;
delete process.env.CODEX_HOME;
test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));
const esforco = require('../scripts/lib/esforco.js');
const ponte = require('../scripts/ponte.js');
const harness = require('../scripts/lib/harness.js');

const CODEX = ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'];

test('esforco: o nivel acima e o proximo que o modelo tem; no topo, em ultra ou em nivel desconhecido nada muda', () => {
  const casos = [['low', CODEX, 'medium'], ['high', CODEX, 'xhigh'], ['high', ['low', 'high', 'max'], 'max'],
    ['none', ['none', 'high'], 'high'], ['max', CODEX, null], ['ultra', CODEX, null], ['high', ['low', 'high'], null],
    ['turbo', CODEX, null], [undefined, CODEX, null], ['low', [], null]];
  for (const [atual, niveis, quer] of casos) {
    assert.strictEqual(esforco.esforcoAcima(atual, niveis), quer, atual + ' em ' + niveis);
  }
});

/** Uma casa com o catalogo de modelos do Codex, um projeto e a transcricao com os `turnos` dados. */
function codex(turnos, sworn) {
  const casa = fs.mkdtempSync(path.join(TMP, 'casa-'));
  const nivel = (n) => ({ effort: n, description: n });
  fs.mkdirSync(path.join(casa, '.codex'));
  fs.writeFileSync(path.join(casa, '.codex', 'models_cache.json'), JSON.stringify({ models: [
    { slug: 'gpt-6-luna', default_reasoning_level: 'medium', supported_reasoning_levels: CODEX.map(nivel) },
    { slug: 'gpt-curto', default_reasoning_level: 'low', supported_reasoning_levels: ['low', 'high'].map(nivel) }] }));
  const projeto = fs.mkdtempSync(path.join(TMP, 'proj-'));
  fs.mkdirSync(path.join(projeto, '.git'));
  if (sworn) {
    fs.mkdirSync(path.join(projeto, '.claude', 'sworn'), { recursive: true });
    fs.writeFileSync(path.join(projeto, '.claude', 'sworn', 'projeto.json'), JSON.stringify(sworn));
  }
  const transcricao = path.join(casa, 'rollout.jsonl');
  fs.writeFileSync(transcricao, ['{"type":"session_meta","payload":{}}']
    .concat(turnos.map((p) => JSON.stringify({ type: 'turn_context', payload: p })),
      ['{"type":"event_msg","payload":{"m":"turn_context"}}', '{torta "turn_context"']).join('\n'));
  return { casa, projeto, transcricao };
}

const PEDIDO = { agent_type: 'sworn-inspector', message: 'cifrada', task_name: 'insp', fork_turns: 'none' };
let sessao = 0;
/** O que a ponte devolve ao Codex no despacho, com o portao respondendo `stdout`. */
function despachar(c, pedido, nome, stdout) {
  sessao += 1;
  const saida = ponte.rodar('codex', 'ganchos-do-agente', { hook_event_name: 'PreToolUse', session_id: 'esf-' + sessao,
    cwd: c.projeto, transcript_path: c.transcricao, tool_name: nome || 'collaborationspawn_agent',
    tool_input: pedido || PEDIDO }, { casa: c.casa, executar: () => stdout || '' });
  return saida ? JSON.parse(saida) : null;
}
const nivelDe = (s) => s && s.hookSpecificOutput.updatedInput && s.hookSpecificOutput.updatedInput.reasoning_effort;

test('ponte: Codex - o despacho do inspetor sobe um nivel, com allow e os outros campos como vieram', () => {
  const c = codex([{ model: 'gpt-6-luna', effort: 'low' }, { model: 'gpt-6-luna', effort: 'high' }]);
  for (const nome of ['collaborationspawn_agent', 'spawn_agent']) {
    // Sem o allow o Codex ignora a troca (sonda de 2026-12-24).
    assert.deepStrictEqual(despachar(c, PEDIDO, nome), { hookSpecificOutput: { hookEventName: 'PreToolUse',
      permissionDecision: 'allow', updatedInput: Object.assign({}, PEDIDO, { reasoning_effort: 'xhigh' }) } }, nome);
  }
});

test('ponte: Codex - o nivel sai do padrao do modelo quando a sessao nao diz, e do modelo que o despacho pede', () => {
  assert.strictEqual(nivelDe(despachar(codex([{ model: 'gpt-6-luna' }]))), 'high');
  const c = codex([{ model: 'gpt-6-luna', effort: 'low' }]);
  assert.strictEqual(nivelDe(despachar(c, Object.assign({ model: 'gpt-curto' }, PEDIDO))), 'high');
  // Fora do catalogo: o gpt- tem low, medium e high; o de outro provedor pode recusar o nivel, e o despacho falharia.
  assert.strictEqual(nivelDe(despachar(codex([{ model: 'gpt-7', effort: 'low' }]))), 'medium');
  assert.strictEqual(despachar(codex([{ model: 'gpt-7', effort: 'high' }])), null);
  assert.strictEqual(despachar(codex([{ model: 'minimax/m3', effort: 'low' }])), null);
});

test('ponte: Codex - outro agente, juizAcima false, topo da escala e sessao sem transcricao seguem como vieram', () => {
  const turnos = [{ model: 'gpt-6-luna', effort: 'low' }];
  const c = codex(turnos);
  assert.strictEqual(nivelDe(despachar(c)), 'medium', 'o controle sobe');
  assert.strictEqual(despachar(c, Object.assign({}, PEDIDO, { agent_type: 'sworn-reader' })), null);
  assert.strictEqual(despachar(codex(turnos, { juizAcima: false })), null);
  assert.strictEqual(despachar(codex([{ model: 'gpt-6-luna', effort: 'max' }])), null);
  assert.strictEqual(despachar(codex([])), null);
  assert.strictEqual(despachar(Object.assign({}, c, { transcricao: path.join(c.casa, 'nao-ha.jsonl') })), null);
});

test('ponte: Codex - a negacao do portao manda sobre a troca, e o contexto e o aviso dele seguem junto', () => {
  const c = codex([{ model: 'gpt-6-luna', effort: 'low' }]);
  const negado = despachar(c, PEDIDO, undefined, JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse',
    permissionDecision: 'deny', permissionDecisionReason: 'nao' } }));
  assert.strictEqual(negado.hookSpecificOutput.permissionDecision, 'deny');
  assert.strictEqual(nivelDe(negado), undefined);
  const s = despachar(c, PEDIDO, undefined, JSON.stringify({ systemMessage: 'aviso', hookSpecificOutput: {
    hookEventName: 'PreToolUse', additionalContext: 'contexto', updatedInput: { prompt: 'do Claude Code' } } }));
  assert.deepStrictEqual([s.systemMessage, s.hookSpecificOutput.additionalContext, s.hookSpecificOutput.updatedInput],
    ['aviso', 'contexto', Object.assign({}, PEDIDO, { reasoning_effort: 'medium' })]);
});

test('ponte: Codex - o SubagentStop leva o veredito ao portao, e o Stop do pai segue conferido', () => {
  const chamadas = [];
  const executar = (script, e) => { chamadas.push([path.basename(script), e.hook_event_name, e.agent_type]); return ''; };
  const e = { session_id: 'codex-pai', cwd: TMP, agent_id: 'f1', agent_type: 'sworn-inspector' };
  ponte.rodar('codex', 'ganchos-do-agente', Object.assign({ hook_event_name: 'SubagentStart' }, e), { executar });
  ponte.rodar('codex', 'ganchos-do-agente',
    Object.assign({ hook_event_name: 'SubagentStop', last_assistant_message: 'v' }, e), { executar });
  // O Codex abre e fecha o subagente com o session_id do pai: o Stop seguinte e o do pai.
  ponte.rodar('codex', 'portao-fecho', { hook_event_name: 'Stop', session_id: 'codex-pai', cwd: TMP,
    last_assistant_message: 'fim' }, { executar });
  assert.deepStrictEqual(chamadas, [['ganchos-do-agente.js', 'SubagentStart', 'sworn:inspector'],
    ['ganchos-do-agente.js', 'SubagentStop', 'sworn:inspector'], ['portao-fecho.js', 'Stop', undefined]]);
});

test('ponte: Codex - a troca de entrada sem allow, que ele recusa com erro, nao sai; a negacao e o aviso saem', () => {
  const h = (mais) => ({ hookEventName: 'PreToolUse', updatedInput: { command: '( cd sub && ls\n)' }, ...mais });
  const c = codex([{ model: 'gpt-6-luna', effort: 'max' }]);
  const sair = (s) => harness.escreverSaida('codex', 'PreToolUse', harness.lerSaida(JSON.stringify(s)));
  assert.strictEqual(despachar(c, PEDIDO, undefined, JSON.stringify({ hookSpecificOutput: h() })), null);
  // O contexto fala da troca ("o comando foi em subshell"), que ali nao houve.
  assert.strictEqual(sair({ hookSpecificOutput: h({ additionalContext: 'foi em subshell' }) }), '');
  assert.strictEqual(sair({ systemMessage: 'aviso', hookSpecificOutput: h() }), '{"systemMessage":"aviso"}');
  assert.strictEqual(JSON.parse(sair({ hookSpecificOutput: h({ permissionDecision: 'deny',
    permissionDecisionReason: 'nao' }) })).hookSpecificOutput.permissionDecisionReason, 'nao');
  const comAllow = { hookSpecificOutput: h({ permissionDecision: 'allow' }) };
  assert.strictEqual(sair(comAllow), JSON.stringify(comAllow));
});
