'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const comum = require('./lib/comum.js');
const transcricoes = require('../scripts/lib/transcricoes.js');
const saude = require('../scripts/lib/saude.js');

// Pedido 6, Etapa 4: transcricoes reais do Codex e do OpenCode (s275), cada uma com teste que falha, edicao de soma.js,
// teste de novo e resposta final. A versao cortada (so ate a edicao) e a cobranca 7b/8: teste que falhou e prova
// pendente depois da edicao.
const PASTA = path.join(__dirname, 'fixtures', 'harness', 'transcricoes');
const PROVA = 'node --test';

function temp(nome) {
  return path.join(comum.temporaria('sworn-transcricoes-'), nome);
}

function linhas(nome) {
  return fs.readFileSync(path.join(PASTA, nome), 'utf8').split('\n').filter(Boolean);
}

/** As `n` primeiras linhas da fixture num arquivo novo. */
function cortada(nome, n) {
  const destino = temp(nome);
  fs.writeFileSync(destino, linhas(nome).slice(0, n).join('\n') + '\n');
  return destino;
}

/** O OpenCode guarda a sessao no SQLite (tabelas message e part); a ponte passa <db>#<sessao>. */
function opencode(n) {
  const exp = JSON.parse(fs.readFileSync(path.join(PASTA, 'opencode.json'), 'utf8'));
  return banco(exp.info.id, exp.messages.slice(0, n), exp.messages[1]);
}

function banco(sessao, mensagens, outra) {
  const { DatabaseSync } = require('node:sqlite');
  const arquivo = temp('opencode.db');
  const db = new DatabaseSync(arquivo);
  db.exec('create table message (id text primary key, session_id text, time_created integer, time_updated integer, ' +
    'data text); create table part (id text primary key, message_id text, session_id text, time_created integer, ' +
    'time_updated integer, data text)');
  const msg = db.prepare('insert into message values (?, ?, ?, ?, ?)');
  const parte = db.prepare('insert into part values (?, ?, ?, ?, ?, ?)');
  let t = 1000;
  // Outra sessao no mesmo banco, com teste que falha por ultimo: nao pode vazar para a lida.
  if (outra) {
    msg.run('msg_outra', 'ses_outra', 99999, 99999, JSON.stringify(outra.info));
    outra.parts.forEach((p, i) => parte.run('prt_outra' + i, 'msg_outra', 'ses_outra', 99999, 99999, JSON.stringify(p)));
  }
  mensagens.forEach((m) => {
    t += 10;
    msg.run(m.info.id, sessao, t, t, JSON.stringify(m.info));
    m.parts.forEach((p) => { t += 1; parte.run(p.id, m.info.id, sessao, t, t, JSON.stringify(p)); });
  });
  db.close();
  return arquivo + '#' + sessao;
}

function jsonl(nome, objetos) {
  const destino = temp(nome);
  fs.writeFileSync(destino, objetos.map((o) => JSON.stringify(o)).join('\n') + '\n');
  return destino;
}

const CASOS = [
  // codex: o node --test saiu com spawn EPERM (o sandbox barrou o processo filho; D785, s328).
  { formato: 'codex', inteira: () => path.join(PASTA, 'codex.jsonl'), ate: () => cortada('codex.jsonl', 18),
    contexto: 23169, teste: 'node --test soma.test.js .', passou: false, sandbox: true,
    mensagem: /^Corrigi `soma\.js`, mas/ },
  { formato: 'opencode', inteira: () => opencode(), ate: () => opencode(4), contexto: 15638, modelo: 'deepseek-flash',
    teste: 'node --test soma.test.js', passou: true, mensagem: /^Terminou com sucesso: 1 teste passou, 0 falhas\.$/ }
];

for (const c of CASOS) {
  test('transcricoes ' + c.formato + ': formato, contexto, ultimo teste e ultima mensagem da transcricao inteira', () => {
    const caminho = c.inteira();
    const lida = transcricoes.ler(caminho);
    assert.strictEqual(lida.formato, c.formato);
    assert.match(lida.ultimaMensagem, c.mensagem);
    const chamada = saude.ultimaChamadaDoTranscript(caminho);
    assert.strictEqual(chamada.contexto, c.contexto);
    assert.ok(Number.isFinite(chamada.horario), 'horario da ultima chamada');
    if (c.modelo) assert.strictEqual(chamada.modelo, c.modelo);
    assert.strictEqual(saude.contextoDoTranscript(caminho), c.contexto);
    const ultimoTeste = Object.assign({ comando: c.teste, falhou: !c.passou }, c.sandbox ? { barradoPeloSandbox: true } : {});
    assert.deepStrictEqual(saude.testesDoTranscript(caminho, PROVA), { ultimoTeste: ultimoTeste, provaPendente: false, provaRodando: false });
  });

  test('transcricoes ' + c.formato + ': cortada depois da edicao, o teste falhou e a prova ficou pendente', () => {
    const t = saude.testesDoTranscript(c.ate(), PROVA);
    assert.strictEqual(t.ultimoTeste.falhou, true);
    assert.match(t.ultimoTeste.comando, /^node --test soma\.test\.js/);
    assert.strictEqual(t.provaPendente, true);
  });
}

// A marca de falha de cada harness, com uma saida que nao mostra falha (textoMostraFalha da false): so a marca decide.
const NEUTRA = 'saida neutra';
const MARCAS = {
  codex: (f) => jsonl('codex.jsonl', [{ type: 'event_msg', payload: { type: 'item_completed', item: {
    type: 'CommandExecution', id: 'c1', command: ['bash', '-lc', 'node --test'], status: f ? 'failed' : 'completed',
    aggregated_output: NEUTRA } } }]),
  opencode: (f) => banco('ses_marca', [{ info: { id: 'msg_1', role: 'assistant' }, parts: [{ id: 'prt_1', type: 'tool',
    tool: 'bash', callID: 'o1', state: { status: 'completed', input: { command: 'node --test' }, output: NEUTRA,
      metadata: { exit: f ? 1 : 0 } } }] }]),
  'opencode com erro': (f) => banco('ses_erro', [{ info: { id: 'msg_1', role: 'assistant' }, parts: [{ id: 'prt_1',
    type: 'tool', tool: 'bash', callID: 'o1', state: f ? { status: 'error', input: { command: 'node --test' }, error: NEUTRA }
      : { status: 'completed', input: { command: 'node --test' }, output: NEUTRA } }] }])
};

for (const [nome, montar] of Object.entries(MARCAS)) {
  test('transcricoes ' + nome + ': a marca de falha do harness decide, sem texto de falha na saida', () => {
    assert.deepStrictEqual(saude.testesDoTranscript(montar(true), PROVA).ultimoTeste,
      { comando: 'node --test', falhou: true });
    assert.deepStrictEqual(saude.testesDoTranscript(montar(false), PROVA).ultimoTeste,
      { comando: 'node --test', falhou: false });
  });
}

test('transcricoes opencode: ferramenta ainda rodando nao e resultado', () => {
  const caminho = banco('ses_rodando', [{ info: { id: 'msg_1', role: 'assistant' }, parts: [{ id: 'prt_1', type: 'tool',
    tool: 'bash', callID: 'o1', state: { status: 'running', input: { command: 'node --test' } } }] }]);
  assert.strictEqual(saude.testesDoTranscript(caminho, PROVA).ultimoTeste, null);
});

// s306 (t7 ao vivo, gpt-6-luna): node --test, read, apply_patch em src/a.js e "Tudo verde" com o bloco de antes. O
// apply_patch chegava cru e a edicao nao contava: a prova nao ficava pendente e a trava 8 nao barrou.
test('transcricoes opencode: a edicao pelo apply_patch deixa a prova pendente; a de .md, nao', () => {
  const patch = (arquivo) => banco('ses_patch', [
    { info: { id: 'msg_1', role: 'assistant' }, parts: [{ id: 'prt_1', type: 'tool', tool: 'bash', callID: 'call_1',
      state: { status: 'completed', input: { command: 'node --test', timeout: 120000, workdir: 'C:\\dev\\proj' },
        output: 'ℹ pass 1\nℹ fail 0', metadata: { exit: 0 } } }] },
    { info: { id: 'msg_2', role: 'assistant' }, parts: [{ id: 'prt_2', type: 'tool', tool: 'apply_patch',
      callID: 'call_2', state: { status: 'completed', output: 'Success.', input: { patchText: '*** Begin Patch\n' +
        '*** Update File: C:\\dev\\proj\\' + arquivo + '\n@@\n module.exports = { soma: (a, b) => a + b, ' +
        'coberturaMinima };\n+// revisado\n*** End Patch' } } }] }]);
  const codigo = patch('src\\a.js');
  assert.deepStrictEqual(transcricoes.ler(codigo).eventos.filter((e) => e.tipo === 'chamada')
    .map((e) => [e.nome, e.entrada.file_path]), [['Bash', undefined], ['Edit', 'C:\\dev\\proj\\src\\a.js']]);
  assert.deepStrictEqual(saude.testesDoTranscript(codigo, PROVA),
    { ultimoTeste: { comando: 'node --test', falhou: false }, provaPendente: true, provaRodando: false });
  assert.strictEqual(saude.testesDoTranscript(patch('docs\\notas.md'), PROVA).provaPendente, false);
});

// Pendencia #27: o OpenCode 2.x (2.5.1) grava em session_message (type, seq) e session_part (ordinal), com os nomes
// novos (shell, write com `path`, patch); o banco ainda tem as tabelas da 1.x, vazias para a sessao nova. Formas lidas no
// banco real do 2.5.1 (s do teste 4 da RELATORIO-OC2.md).
function banco2(sessao, mensagens) {
  const { DatabaseSync } = require('node:sqlite');
  const arquivo = temp('opencode.db');
  const db = new DatabaseSync(arquivo);
  db.exec('create table message (id text primary key, session_id text, time_created integer, time_updated integer, ' +
    'data text); create table part (id text primary key, message_id text, session_id text, time_created integer, ' +
    'time_updated integer, data text); create table session_message (id text primary key, session_id text, type text, ' +
    'seq integer, time_created integer, time_updated integer, data text); create table session_part (message_id text, ' +
    'session_id text, ordinal integer, type text, call_id text, time_created integer, time_updated integer, data text)');
  const msg = db.prepare('insert into session_message values (?, ?, ?, ?, ?, ?, ?)');
  const parte = db.prepare('insert into session_part values (?, ?, ?, ?, ?, ?, ?, ?)');
  // Outra sessao no mesmo banco, com teste que falha: nao pode vazar para a lida.
  const todas = [['ses_outra', [{ id: 'msg_outra', type: 'assistant', data: {}, parts: [{ type: 'tool', id: 'x',
    name: 'shell', state: { status: 'completed', input: { command: 'node --test' }, metadata: { exit: 1 } } }] }]],
  [sessao, mensagens]];
  for (const [s, lista] of todas) {
    lista.forEach((m, i) => {
      msg.run(m.id, s, m.type || 'assistant', (i + 1) * 10, 1000 + i, 1000 + i, JSON.stringify(m.data || {}));
      (m.parts || []).forEach((p, o) => parte.run(m.id, s, o, p.type, p.id || null, 1000 + i, 1000 + i,
        JSON.stringify(p)));
    });
  }
  db.close();
  return arquivo + '#' + sessao;
}

const SHELL2 = (id, comando, exit, texto) => ({ type: 'tool', id, name: 'shell', state: { status: 'completed',
  input: { command: comando }, content: [{ type: 'text', text: texto }], metadata: { status: 'completed', exit } } });

test('transcricoes opencode 2.x: contexto, modelo, ultimo teste e ultima mensagem das tabelas session_*', () => {
  const caminho = banco2('ses_v2', [
    { id: 'msg_u', type: 'user', data: { text: 'rode o teste' } },
    { id: 'msg_a', data: { time: { created: 1797427947662 }, model: { id: 'deepseek-v4.1-flash-free' },
      tokens: { input: 11318, output: 11, cache: { read: 1280, write: 2 } } }, parts: [
      { type: 'reasoning', text: 'pensando' }, SHELL2('c1', 'node --test', 0, 'ℹ pass 1\nℹ fail 0'),
      { type: 'text', text: 'Passou.' }] },
    { id: 'msg_i', type: 'idle', data: { outcome: 'succeeded' } }]);
  const lida = transcricoes.ler(caminho);
  assert.strictEqual(lida.formato, 'opencode');
  assert.strictEqual(lida.ultimaMensagem, 'Passou.');
  assert.deepStrictEqual(lida.ultimaChamada, { contexto: 12600, horario: 1797427947662, modelo: 'deepseek-v4.1-flash-free' });
  assert.deepStrictEqual(saude.testesDoTranscript(caminho, PROVA),
    { ultimoTeste: { comando: 'node --test', falhou: false }, provaPendente: false, provaRodando: false });
});

test('transcricoes opencode 2.x: exit 1 e status error contam falha; write com `path` deixa a prova pendente', () => {
  const falhou = banco2('ses_f', [{ id: 'm1', parts: [SHELL2('c1', 'node --test', 1, 'saida neutra')] }]);
  assert.strictEqual(saude.testesDoTranscript(falhou, PROVA).ultimoTeste.falhou, true);
  const erro = banco2('ses_e', [{ id: 'm1', parts: [{ type: 'tool', id: 'c1', name: 'shell', state: { status: 'error',
    input: { command: 'node --test' }, error: { type: 'unknown', message: 'barrado' } } }] }]);
  assert.strictEqual(saude.testesDoTranscript(erro, PROVA).ultimoTeste.falhou, true);
  const editou = banco2('ses_w', [{ id: 'm1', parts: [SHELL2('c1', 'node --test', 0, 'ok')] },
    { id: 'm2', parts: [{ type: 'tool', id: 'c2', name: 'write', state: { status: 'completed',
      input: { path: 'C:\\dev\\proj\\src\\a.js', content: 'x' }, content: [{ type: 'text', text: 'ok' }] } }] }]);
  assert.deepStrictEqual(transcricoes.ler(editou).eventos.filter((e) => e.tipo === 'chamada')
    .map((e) => [e.nome, e.entrada.file_path]), [['Bash', undefined], ['Write', 'C:\\dev\\proj\\src\\a.js']]);
  assert.strictEqual(saude.testesDoTranscript(editou, PROVA).provaPendente, true);
});

test('transcricoes opencode 2.x: a linha de compaction zera a medida, como o compact_boundary (A5-04)', () => {
  const grande = { tokens: { input: 180000, cache: { read: 0, write: 0 } }, model: { id: 'm' } };
  const sem = transcricoes.ler(banco2('ses_c', [{ id: 'm1', data: grande },
    { id: 'm2', type: 'compaction', data: {} }]));
  assert.strictEqual(sem.ultimaChamada, null);
  const depois = transcricoes.ler(banco2('ses_d', [{ id: 'm1', data: grande },
    { id: 'm2', type: 'compaction', data: {} },
    { id: 'm3', data: { tokens: { input: 900, cache: { read: 0, write: 0 } }, model: { id: 'm' } } }]));
  assert.strictEqual(depois.ultimaChamada.contexto, 900);
});

test('transcricoes opencode 2.x: o patch (patchText) vira Edit por arquivo', () => {
  const caminho = banco2('ses_p', [{ id: 'm1', parts: [{ type: 'tool', id: 'c1', name: 'patch', state: {
    status: 'completed', input: { patchText: '*** Begin Patch\n*** Update File: C:\\dev\\proj\\src\\a.js\n@@\n-a\n+b\n' +
      '*** End Patch' }, content: [{ type: 'text', text: 'Success.' }] } }] }]);
  assert.deepStrictEqual(transcricoes.ler(caminho).eventos.filter((e) => e.tipo === 'chamada')
    .map((e) => [e.nome, e.entrada.file_path]), [['Edit', 'C:\\dev\\proj\\src\\a.js']]);
});

test('transcricoes: o texto do usuario nao e a ultima mensagem do OpenCode', () => {
  const oc = banco('ses_texto', [
    { info: { id: 'msg_1', role: 'assistant' }, parts: [{ id: 'prt_1', type: 'text', text: 'resposta' }] },
    { info: { id: 'msg_2', role: 'user' }, parts: [{ id: 'prt_2', type: 'text', text: 'pedido novo' }] }]);
  assert.strictEqual(transcricoes.ler(oc).ultimaMensagem, 'resposta');
});

test('transcricoes: linha com cara de outro harness depois da 1a do Claude Code nao muda o formato', () => {
  const caminho = jsonl('claude.jsonl', [{ type: 'user', isSidechain: false, message: { content: 'oi' } },
    { type: 'x', payload: {}, step_index: 1 }]);
  assert.strictEqual(transcricoes.ler(caminho).formato, 'claude');
});

test('transcricoes: a do Claude Code segue no caminho de hoje', () => {
  const caminho = temp('claude.jsonl');
  fs.writeFileSync(caminho, [
    { type: 'assistant', timestamp: '2026-11-02T10:00:00Z', message: { model: 'claude-x', usage: { input_tokens: 5,
      cache_read_input_tokens: 10, cache_creation_input_tokens: 1 }, content: [{ type: 'tool_use', id: 't1',
      name: 'Bash', input: { command: 'node --test' } }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', is_error: true, content: 'x' }] } }
  ].map((o) => JSON.stringify(o)).join('\n') + '\n');
  assert.strictEqual(transcricoes.ler(caminho).formato, 'claude');
  assert.deepStrictEqual(saude.ultimaChamadaDoTranscript(caminho),
    { contexto: 16, horario: Date.parse('2026-11-02T10:00:00Z'), modelo: 'claude-x' });
  assert.deepStrictEqual(saude.testesDoTranscript(caminho, PROVA),
    { ultimoTeste: { comando: 'node --test', falhou: true }, provaPendente: false, provaRodando: false });
});

test('transcricoes: sem leitura (sem caminho, arquivo ausente, banco ausente, sessao sem linha) da null', () => {
  assert.strictEqual(transcricoes.ler(''), null);
  assert.strictEqual(transcricoes.ler(undefined), null);
  assert.strictEqual(transcricoes.ler(temp('nao-existe.jsonl')), null);
  assert.strictEqual(transcricoes.ler(temp('nao-existe.db') + '#ses_x'), null);
  assert.strictEqual(transcricoes.ler(opencode().replace(/#.*$/, '#ses_nenhuma')), null);
  assert.strictEqual(saude.testesDoTranscript(temp('nao-existe.jsonl'), PROVA), null);
});

test('transcricoes: legivel - o Codex le sempre, o OpenCode pede node:sqlite', () => {
  for (const h of ['codex', 'opencode']) assert.strictEqual(transcricoes.legivel(h), true);
});

// D1024 (F4): a decisao da permissao vem no topo da linha do resultado (medido em 717 de 717 resultados rejeitados, Claude
// Code 2.1.332 a 2.1.357). O evento so ganha o campo quando a decisao e a rejeicao.
test('transcricoes (D1024): o resultado que a permissao rejeitou sai com negada, e so ele', () => {
  const caminho = temp('negada.jsonl');
  const usa = (id) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id: id, name: 'Bash', input: { command: 'npm test' } }] } });
  const volta = (id, extra) => Object.assign({ type: 'user',
    message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: true, content: 'x' }] } }, extra);
  fs.writeFileSync(caminho, [usa('t1'), volta('t1', { permissionDecision: { decision: 'reject', source: 'hook' } }),
    usa('t2'), volta('t2', { permissionDecision: { decision: 'accept' } }), usa('t3'), volta('t3'),
    usa('t4'), volta('t4', { permissionDecision: 'reject' }), usa('t5'), volta('t5', { permissionDecision: null }),
    usa('t6'), volta('t6', { toolDenialKind: 'interrupted' }),
    // o aviso de interrupcao vem como bloco de texto na mesma linha: segue sendo um resultado so
    usa('t7'), { type: 'user', permissionDecision: { decision: 'reject', source: 'config' }, message: { content: [
      { type: 'tool_result', tool_use_id: 't7', is_error: true, content: 'x' }, { type: 'text', text: '[Request interrupted]' }] } },
    // dois resultados na linha: o campo nao diz de qual fala, e nenhum e marcado
    usa('t8'), usa('t9'), { type: 'user', permissionDecision: { decision: 'reject', source: 'config' }, message: { content: [
      { type: 'tool_result', tool_use_id: 't8', is_error: true, content: 'x' },
      { type: 'tool_result', tool_use_id: 't9', is_error: true, content: 'x' }] } }].map((o) => JSON.stringify(o)).join('\n') + '\n');
  const voltas = transcricoes.ler(caminho).eventos.filter((e) => e.tipo === 'resultado');
  assert.deepStrictEqual(voltas.map((e) => e.id + ':' + e.negada), ['t1:true', 't2:undefined', 't3:undefined', 't4:undefined',
    't5:undefined', 't6:undefined', 't7:true', 't8:undefined', 't9:undefined']);
  assert.ok(!('negada' in voltas[1]), 'o campo so existe no rejeitado: os outros eventos seguem com a forma de antes');
});
