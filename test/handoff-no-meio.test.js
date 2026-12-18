'use strict';
// #33 (0.100.2): o handoff sai antes de o Claude Code compactar a conversa. O fecho so mede no fim do turno, e a
// compactacao roda no meio dele; aqui a ordem vem na ferramenta que cruza o gatilho, e o gatilho nunca fica colado no
// ponto da compactacao.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const comum = require('./lib/comum.js');
const saude = require('../scripts/lib/saude.js');

const uso = (n) => JSON.stringify({ type: 'assistant', message: { usage: { input_tokens: n,
  cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } }) + '\n';

/** Projeto com gatilho de 100 mil, e o `chama(gancho, entrada)` que roda os ganchos na mesma sessao. */
function cena(nome, janela) {
  const dir = comum.pasta('meio-' + nome);
  fs.mkdirSync(path.join(dir, '.claude', 'sworn'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'projeto.json'),
    JSON.stringify({ versaoConfig: 1, marchaPadrao: 'padrao', limiares: { tokensDeContexto: 100000 } }));
  const transcricao = path.join(dir, 'sessao.jsonl');
  const env = Object.assign({}, process.env, { SWORN_TMP: path.join(dir, 'tmp'), CLAUDE_CODE_DISABLE_ADVISOR_TOOL: '1' },
    janela ? { CLAUDE_CODE_AUTO_COMPACT_WINDOW: janela } : {});
  const chama = (script, entrada) => comum.ganchoComoProcesso(path.join('scripts', script),
    Object.assign({ session_id: 'm1', cwd: dir, transcript_path: transcricao }, entrada), { env: env });
  return { dir, transcricao, tamanho: (n) => fs.writeFileSync(transcricao, uso(n)), chama,
    le: (extra) => chama('marcar-trabalho.js', Object.assign({ hook_event_name: 'PostToolUse', tool_name: 'Read',
      tool_input: { file_path: path.join(dir, 'x.js') } }, extra)),
    grava: () => {
      const arq = path.join(dir, '.sworn', 'handoff', '2026-01-01-tema.md');
      fs.mkdirSync(path.dirname(arq), { recursive: true });
      fs.writeFileSync(arq, '# Handoff\n');
      return chama('marcar-trabalho.js', { hook_event_name: 'PostToolUse', tool_name: 'Write', tool_input: { file_path: arq } });
    } };
}
const ordemDe = (r) => (/meio do turno/.test(r.stdout) ? JSON.parse(r.stdout).hookSpecificOutput.additionalContext : null);

test('#33: a ferramenta que cruza o gatilho recebe a ordem do handoff, uma vez so', () => {
  const c = cena('uma');
  c.tamanho(99000);
  assert.strictEqual(ordemDe(c.le()), null, 'abaixo do gatilho nao ha ordem');
  c.tamanho(100500);
  const ordem = ordemDe(c.le());
  assert.ok(ordem, 'acima do gatilho a ordem sai no meio do turno');
  assert.match(ordem, /\/sworn:handoff/);
  assert.match(ordem, /100500 tokens de contexto/);
  assert.match(ordem, /Siga o trabalho na mesma resposta/);
  assert.strictEqual(ordemDe(c.le()), null, 'a ordem nao se repete na ferramenta seguinte');
});

test('#33: o subagente nao recebe a ordem, e a transcricao que sumiu nao derruba a ferramenta', () => {
  const c = cena('sub');
  c.tamanho(150000);
  assert.strictEqual(ordemDe(c.le({ agent_id: 'a1' })), null);
  const r = c.le({ transcript_path: path.join(c.dir, 'sumiu.jsonl') });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(ordemDe(r), null);
  assert.ok(ordemDe(c.le()), 'controle: o agente principal recebe');
});

test('#33: o handoff gravado acima do gatilho cumpre a ordem antes de ela sair', () => {
  const c = cena('cumpre');
  c.tamanho(120000);
  assert.strictEqual(ordemDe(c.grava()), null, 'quem acabou de gravar nao recebe a ordem de gravar');
  assert.strictEqual(ordemDe(c.le()), null);
});

test('#33: cumprida a ordem no meio do turno, o fecho nao a repete; nao cumprida, o fecho a da', () => {
  const fecho = (c) => c.chama('portao-fecho.js', { hook_event_name: 'Stop', last_assistant_message: 'Anotado.' });
  const feita = cena('feita');
  feita.tamanho(120000);
  assert.ok(ordemDe(feita.le()));
  feita.grava();
  feita.le();
  assert.doesNotMatch(fecho(feita).stdout, /saude do contexto disparou/);
  const devida = cena('devida');
  devida.tamanho(120000);
  assert.ok(ordemDe(devida.le()));
  devida.chama('marcar-trabalho.js', { hook_event_name: 'PostToolUse', tool_name: 'Write',
    tool_input: { file_path: path.join(devida.dir, 'x.js') } });
  assert.match(fecho(devida).stdout, /saude do contexto disparou/);
});

test('#33: o handoff de antes da ordem fica velho, e a compactacao sem outro manda gravar', () => {
  const c = cena('velho');
  c.tamanho(50000);
  c.grava();
  c.tamanho(120000);
  assert.ok(ordemDe(c.le()), 'o handoff gravado la atras nao cala a ordem');
  const aberta = c.chama('abertura.js', { hook_event_name: 'SessionStart', source: 'compact' });
  assert.match(aberta.stdout, /grave o handoff primeiro/);
});

test('#33: a compactacao rearma a ordem', () => {
  const c = cena('rearma');
  c.tamanho(120000);
  assert.ok(ordemDe(c.le()));
  c.grava();
  c.chama('abertura.js', { hook_event_name: 'SessionStart', source: 'compact' });
  c.tamanho(60000);
  assert.strictEqual(ordemDe(c.le()), null);
  c.tamanho(121000);
  assert.ok(ordemDe(c.le()), 'a conversa encheu de novo: outra ordem');
});

test('#33: com agente de fundo rodando a ordem espera', () => {
  const c = cena('fundo');
  c.tamanho(120000);
  const sub = path.join(c.dir, 'sessao', 'subagents');
  fs.mkdirSync(sub, { recursive: true });
  const meta = { agentType: 'x', description: 'y', requestShape: 'background' };
  fs.writeFileSync(path.join(sub, 'agent-a1.meta.json'), JSON.stringify(meta));
  fs.writeFileSync(path.join(sub, 'agent-a1.jsonl'), JSON.stringify({ type: 'assistant', timestamp: new Date().toISOString() }) + '\n');
  assert.strictEqual(ordemDe(c.le()), null);
  fs.writeFileSync(path.join(sub, 'agent-a1.meta.json'), JSON.stringify(Object.assign({ finished: true }, meta)));
  assert.ok(ordemDe(c.le()), 'terminado o agente, a ordem sai');
});

test('#33: o limiar fica 25 mil abaixo do ponto em que o Claude Code compacta', () => {
  const com = (limiar, janela) => saude.limiarAntesDoCompact(limiar, { CLAUDE_CODE_AUTO_COMPACT_WINDOW: janela });
  assert.strictEqual(com(160000, '200000'), 142000);
  assert.strictEqual(com(250000, '333000'), 250000, 'a janela que o proprio sworn grava ja tem a folga');
  for (const semJanela of [undefined, '', 'abc', '0', '-5']) assert.strictEqual(com(160000, semJanela), 160000);
  assert.strictEqual(com(160000, '50000'), 42000, 'o Claude Code nao aceita janela abaixo de 100 mil');
  const c = cena('janela', '150000');
  c.tamanho(91000);
  assert.strictEqual(ordemDe(c.le()), null);
  c.tamanho(92000);
  assert.match(ordemDe(c.le()), /limiar 92000/);
});
