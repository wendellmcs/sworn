'use strict';
// P4.1 (R5): os ganchos do despacho e do subagente num processo so (ganchos-do-agente.js). A prova e a equivalencia: com
// a mesma entrada e o mesmo estado de partida, o processo unico da a mesma saida e deixa o mesmo estado que os ganchos
// antigos, cada um no seu processo.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const io = require('../scripts/lib/io.js');
const { pasta, rodar, repo } = require('./lib/comum.js');

const RAIZ = path.join(__dirname, '..');
const JUNTO = 'ganchos-do-agente.js';
const VEREDITO = JSON.stringify({ lente: 'L1', veredito: 'aprovado', achados: [] });

/** Um lado da comparacao: projeto, estado e sessao proprios; devolve a saida junta e o estado que ficou. */
function lado(nome, scripts, caso) {
  const dir = repo(pasta('ag-' + nome), { 'a.js': 'a\n' });
  const tmp = pasta('ag-tmp-' + nome);
  const sworn = path.join(dir, '.claude', 'sworn');
  fs.mkdirSync(sworn, { recursive: true });
  fs.writeFileSync(path.join(sworn, 'projeto.json'), JSON.stringify(caso.projeto || { marchaPadrao: 'padrao' }));
  const arq = path.join(tmp, 'sworn', 'ag.json');
  if (caso.estado) {
    fs.mkdirSync(path.dirname(arq), { recursive: true });
    fs.writeFileSync(arq, JSON.stringify(caso.estado));
  }
  const roda = (script, entrada) => {
    const r = rodar('scripts/' + script, [], { cwd: dir, env: { SWORN_TMP: tmp },
      entrada: Object.assign({ session_id: 'ag', cwd: dir }, entrada) });
    assert.strictEqual(r.status, 0, script + ': ' + r.stderr);
    return r.stdout.trim() ? JSON.parse(r.stdout) : null;
  };
  const saida = io.juntarSaidas(scripts.map((s) => roda(s, caso.entrada)), caso.entrada.hook_event_name);
  const estado = fs.existsSync(arq) ? fs.readFileSync(arq, 'utf8') : '{}';
  // as horas e as pastas mudam de um lado para o outro
  const limpo = (t) => t.split(JSON.stringify(dir).slice(1, -1)).join('<dir>').split(dir.replace(/\\/g, '/')).join('<dir>')
    .replace(/\d{4}-\d\d-\d\dT[\d:.-]+Z/g, '<hora>').replace(/\b1\d{12}\b/g, '0');
  return { saida: JSON.parse(limpo(JSON.stringify(saida))), estado: JSON.parse(limpo(estado)) };
}

function comparar(nome, antigos, caso) {
  const junto = lado(nome + '-junto', [JUNTO], caso);
  assert.deepStrictEqual(junto, lado(nome + '-antigos', antigos, caso), nome);
  return junto;
}

const despacho = (t, extra) => Object.assign({ hook_event_name: 'PreToolUse', tool_name: 'Agent',
  tool_input: Object.assign({ description: 'ler', prompt: 'leia' }, t) }, extra);
const DESPACHO = ['portao-agente.js', 'portao-juiz.js', 'portao-apelido.js'];
const FIM = ['gravar-veredito.js', 'escalar.js', 'conferir-entrega.js'];
const ESCADA = { marchaPadrao: 'padrao', agentes: { escada: ['barato', 'caro'] } };

test('P4.1: PreToolUse do Agent - o guia guardado, o modelo do inspetor e a negacao saem iguais aos tres portoes', () => {
  const leitura = comparar('leitura', DESPACHO, { entrada: despacho({ subagent_type: 'Explore', model: 'haiku' }) });
  // os tres rodaram: o contador do agente, o guia do juiz e o registro do apelido
  assert.ok(leitura.estado.guiaDoSubagente && leitura.estado.gatilho3, JSON.stringify(leitura.estado));
  const juiz = comparar('inspetor', DESPACHO, { entrada: despacho({ subagent_type: 'sworn:inspector', model: 'haiku' }) });
  assert.ok(juiz.saida.hookSpecificOutput.updatedInput, JSON.stringify(juiz));
});

test('P4.1: a negacao do juiz encerra a fila: o aviso do apelido, que sai uma vez, fica para o despacho que passar', () => {
  const r = lado('auto', [JUNTO], { entrada: despacho({ subagent_type: 'sworn:inspector', model: 'haiku' },
    { permission_mode: 'auto' }) });
  assert.strictEqual(r.saida.hookSpecificOutput.permissionDecision, 'deny');
  assert.strictEqual(r.estado.gatilho3, undefined);
});

test('P4.1: SubagentStart - a linha e o bloco chegam ao subagente pelo processo unico', () => {
  const r = comparar('abre', ['abrir-subagente.js', 'escalar.js'], {
    entrada: { hook_event_name: 'SubagentStart', agent_id: 'a1', agent_type: 'general-purpose' } });
  assert.strictEqual(r.saida.hookSpecificOutput.hookEventName, 'SubagentStart');
  assert.match(r.saida.hookSpecificOutput.additionalContext, /menos codigo/);
  // o agente que o pedido esperava abriu: a baixa no pedido
  const pedido = { id: 'b1', de: 'barato', para: 'caro', motivo: 'nao fecha', n: 1 };
  const baixa = comparar('baixa', ['abrir-subagente.js', 'escalar.js'], { projeto: ESCADA,
    estado: { escalada: { pendentes: [pedido], aguardando: { caro: 1 }, subidas: {}, lidos: ['b1'] } },
    entrada: { hook_event_name: 'SubagentStart', agent_id: 'c1', agent_type: 'caro' } });
  assert.deepStrictEqual(baixa.estado.escalada.pendentes, []);
});

test('P4.1: SubagentStop e SubagentHandback - o aviso do veredito e o pedido de escalar saem iguais', () => {
  const fim = comparar('fim', FIM, { entrada: { hook_event_name: 'SubagentStop', agent_id: 'i1',
    agent_type: 'sworn:inspector', last_assistant_message: VEREDITO } });
  assert.match(fim.saida.systemMessage, /veredito/);
  const volta = comparar('volta', FIM, { entrada: { hook_event_name: 'PostToolUse', tool_name: 'SubagentHandback',
    agent_id: 'i2', agent_type: 'sworn:inspector', tool_input: { message: 'sem json' } } });
  assert.strictEqual(volta.saida.hookSpecificOutput.hookEventName, 'PostToolUse');
  const escala = comparar('escala', FIM, { projeto: ESCADA, entrada: { hook_event_name: 'SubagentStop',
    agent_id: 'b1', agent_type: 'barato', last_assistant_message: 'ESCALAR: caro - nao fecha' } });
  assert.ok(escala.estado.escalada, JSON.stringify(escala.estado));
  const briefing = path.join(pasta('ag-briefing'), 'agent-a1.jsonl');
  fs.writeFileSync(briefing, JSON.stringify({ type: 'user', message: { role: 'user', content: 'Grave em `falta.md`.' } }) + '\n');
  const falta = comparar('falta', FIM, { entrada: { hook_event_name: 'SubagentStop', agent_id: 'a1',
    agent_type: 'general-purpose', agent_transcript_path: briefing, last_assistant_message: 'Pronto.' } });
  assert.match(JSON.stringify(falta.estado.entregaFaltando), /falta\.md/);
});

test('P4.1: evento que nao e do agente, ou entrada torta, passa sem opiniao', () => {
  for (const entrada of ['', 'nao e json', { hook_event_name: 'Stop' }, { hook_event_name: 'toString' }]) {
    const r = rodar('scripts/' + JUNTO, [], { entrada });
    assert.deepStrictEqual([r.status, r.stdout, r.stderr], [0, '', ''], JSON.stringify(entrada));
  }
});

// O gancho que lanca ou demora nao leva os outros: a negacao do portao-agente sai antes dos que vem depois dele.
test('P4.1: o juiz que lanca ou que demora nao derruba a negacao do portao-agente', () => {
  const raiz = pasta('ag-plantado');
  for (const p of ['scripts', 'agents']) fs.cpSync(path.join(RAIZ, p), path.join(raiz, p), { recursive: true });
  fs.writeFileSync(path.join(raiz, 'scripts', 'portao-agente.js'), "'use strict';\nconst io = require('./lib/io.js');\n" +
    'io.blindar(function () { io.lerEntrada(function () { io.negarFerramenta("caro"); }); });\n');
  for (const corpo of ['throw new Error("plantado");',
    'Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60000);']) {
    fs.writeFileSync(path.join(raiz, 'scripts', 'portao-juiz.js'), "'use strict';\n" + corpo + '\n');
    const r = rodar(path.join(raiz, 'scripts', JUNTO), [], { cwd: raiz, prazo: 30000,
      env: { SWORN_TMP: pasta('ag-plantado-tmp') },
      entrada: Object.assign({ session_id: 'p', cwd: raiz }, despacho({ subagent_type: 'Explore' })) });
    assert.strictEqual(r.status, 0, r.stderr);
    assert.match(r.stdout, /"permissionDecisionReason":"caro"/);
  }
});
