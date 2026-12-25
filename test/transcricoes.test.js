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

// #60 (D1030): medido em 1.164 rollouts reais do Codex (2026-12-25): o CommandExecution recusado vem com o status
// "declined" (1 caso, ao lado de 1.670 "failed" e 9.328 "completed"), e o FileChange que nao entrou, com "failed" (3
// casos, ao lado de 8.795 "completed"). O recusado era lido como comando que rodou bem, e o que falhou, como edicao.
test('#60 codex: o comando recusado (declined) nao rodou, e o FileChange que nao entrou nao e edicao', () => {
  const item = (it) => ({ type: 'event_msg', payload: { type: 'item_completed', item: it } });
  const caminho = jsonl('codex-recusado.jsonl', [
    item({ type: 'CommandExecution', id: 'c1', command: ['bash', '-lc', 'node --test'], status: 'declined', aggregated_output: '' }),
    item({ type: 'FileChange', id: 'f1', status: 'failed', changes: { 'src/a.js': {} } }),
    item({ type: 'FileChange', id: 'f2', status: 'declined', changes: { 'src/b.js': {} } }),
    item({ type: 'FileChange', id: 'f3', status: 'completed', changes: { 'src/c.js': {} } }),
    item({ type: 'CommandExecution', id: 'c2', command: ['bash', '-lc', 'node x.js'], status: 'failed', aggregated_output: 'x' }),
    item({ type: 'CommandExecution', id: 'c3', command: ['bash', '-lc', 'node y.js'], status: 'completed', aggregated_output: 'y' })
  ]);
  const voltas = transcricoes.ler(caminho).eventos.filter((e) => e.tipo === 'resultado')
    .map((e) => e.id + ':' + e.falhou + ':' + e.negada);
  assert.deepStrictEqual(voltas, ['c1:true:true', 'f1:true:undefined', 'f2:true:true', 'c2:true:undefined', 'c3:false:undefined']);
  // o teste recusado nao e teste que passou nem que falhou
  assert.strictEqual(saude.testesDoTranscript(caminho, PROVA).ultimoTeste, null);
});

// #60 (D1030): o codigo de saida do aviso de fim se le do fim do resumo; a descricao do comando, entre aspas, e texto
// livre, e um "exit code 0" dentro dela fazia o comando que falhou contar como o que passou. As duas formas do
// Claude Code, medidas na transcricao de 2026-12-25: `completed (exit code N)` (309) e `failed with exit code N` (6).
test('#60: o codigo de saida do aviso de fim vem do fim do resumo, nao da descricao do comando', () => {
  const aviso = (resumo) => ({ type: 'user', message: { role: 'user', content: '<task-notification>\n<task-id>b1</task-id>\n' +
    '<tool-use-id>a</tool-use-id>\n<status>x</status>\n<summary>' + resumo + '</summary>\n</task-notification>' } });
  const codigo = (resumo) => transcricoes.ler(jsonl('aviso-de-fim.jsonl', [aviso(resumo)])).eventos
    .filter((e) => e.tipo === 'fim_em_segundo_plano').map((e) => e.codigo);
  assert.deepStrictEqual(codigo('Background command "suite" completed (exit code 0)'), [0]);
  assert.deepStrictEqual(codigo('Background command "suite" failed with exit code 1'), [1]);
  assert.deepStrictEqual(codigo('Background command "echo exit code 0" failed with exit code 1'), [1]);
  assert.deepStrictEqual(codigo('Background command "espera o exit code 0 da suite" completed (exit code 3)'), [3]);
  assert.deepStrictEqual(codigo('Background command "x" completed (exit code -1)'), [-1]);
  // o codigo so dentro da descricao nao e o do comando
  assert.deepStrictEqual(codigo('Background command "le o exit code 0" was stopped'), [null]);
  assert.deepStrictEqual(codigo('Background command "suite" completed'), [null]);
});

// #61 (D1030): a linha maior que a cauda de 256 KB (o resultado gigante de uma ferramenta) deixava a leitura vazia:
// a cauda caia inteira dentro dela, cortada, e nenhuma linha se lia.
test('#61: a ultima linha maior que a cauda de 256 KB ainda e lida', () => {
  const grande = 'x'.repeat(300 * 1024);
  const caminho = jsonl('linha-maior-que-a-cauda.jsonl', [
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'node a.js' } }] } },
    { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: grande }] } }
  ]);
  const lida = transcricoes.ler(caminho);
  const voltas = lida.eventos.filter((e) => e.tipo === 'resultado');
  assert.strictEqual(voltas.length, 1, 'a linha grande ficou de fora');
  assert.strictEqual(voltas[0].id, 't1');
  assert.strictEqual(voltas[0].saida.length, grande.length);
  // a linha pequena depois da gigante nao segura a cauda curta: sem nada do que se procura, a cauda cresce igual
  const comRodape = transcricoes.ler(jsonl('gigante-e-rodape.jsonl', [
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 't2', name: 'Bash', input: { command: 'node b.js' } }] } },
    { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't2', content: grande }] } },
    { type: 'system', subtype: 'nota', isSidechain: false }
  ]));
  assert.deepStrictEqual(comRodape.eventos.filter((e) => e.tipo === 'resultado').map((e) => e.id), ['t2'], 'a linha pequena do fim segurou a cauda');
  assert.strictEqual(comRodape.eventos.filter((e) => e.tipo === 'chamada').length, 1);
  // a cauda sem quebra de linha nenhuma (a linha gigante do fim ainda sem o fim dela) cresce do mesmo jeito
  const semQuebra = temp('gigante-sem-quebra.jsonl');
  fs.writeFileSync(semQuebra, [
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 't3', name: 'Bash', input: { command: 'node c.js' } }] } },
    { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't3', content: grande }] } }
  ].map((o) => JSON.stringify(o)).join('\n'));
  assert.deepStrictEqual(transcricoes.ler(semQuebra).eventos.map((e) => e.tipo + ' ' + e.id), ['chamada t3', 'resultado t3'], 'a cauda sem quebra de linha ficou curta');
  // a cauda comum segue curta: a linha inteira de antes da cauda continua de fora
  const muitas = [];
  for (let i = 0; i < 400; i++) {
    muitas.push({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'm' + i, name: 'Bash', input: { command: 'y'.repeat(1024) } }] } });
  }
  const chamadas = transcricoes.ler(jsonl('cauda-comum.jsonl', muitas)).eventos.filter((e) => e.tipo === 'chamada');
  assert.ok(chamadas.length > 100 && chamadas.length < 400, String(chamadas.length));
  assert.strictEqual(chamadas[chamadas.length - 1].id, 'm399');
});

// #61, revisao cega (ronda 2): o resultado gigante seguido de outro grande (chamadas paralelas da mesma resposta)
// deixava o pedaco cortado abaixo da metade da cauda, e ela nao crescia: a chamada e o 1o resultado ficavam de fora.
test('#61: o resultado gigante seguido de outro grande ainda faz a cauda crescer; o pedaco de linha comum, nao', () => {
  const chamada = (ids) => ({ type: 'assistant', message: { role: 'assistant',
    content: ids.map((id) => ({ type: 'tool_use', id: id, name: 'Bash', input: { command: 'node ' + id + '.js' } })) } });
  const volta = (id, kb) => ({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'x'.repeat(kb * 1024) }] } });
  const lida = transcricoes.ler(jsonl('gigante-e-grande.jsonl', [chamada(['g1', 'g2']), volta('g1', 300), volta('g2', 140)]));
  assert.deepStrictEqual(lida.eventos.map((e) => e.tipo + ' ' + e.id), ['chamada g1', 'chamada g2', 'resultado g1', 'resultado g2']);
  // a linha comum (ate 32 KB inteira) cortada no comeco da cauda nao a faz crescer: a janela segue de 256 KB
  const comum = transcricoes.ler(jsonl('pedaco-comum.jsonl', [chamada(['c1']), volta('c1', 20), volta('c2', 246)]));
  assert.deepStrictEqual(comum.eventos.map((e) => e.tipo + ' ' + e.id), ['resultado c2']);
  // revisao cega (ronda 3): o que conta e o tamanho da linha cortada, nao o do pedaco que sobrou dela na cauda. Da
  // linha de 300 KB sobram 21 KB, e da de 40 KB sobram 30: as duas sao gigantes, e a cauda cresce
  for (const [nome, kb1, kb2] of [['sobra-pequena-de-gigante.jsonl', 300, 235], ['sobra-de-40.jsonl', 40, 226]]) {
    const lido = transcricoes.ler(jsonl(nome, [chamada(['e1']), volta('e1', kb1), volta('e2', kb2)]));
    assert.deepStrictEqual(lido.eventos.map((e) => e.tipo + ' ' + e.id), ['chamada e1', 'resultado e1', 'resultado e2'], nome);
  }
  // mutacao (teto da ronda 3): a linha de 1.100 KB ainda e cortada pela cauda ja crescida (1 MB), que cresce de novo
  const duasVezes = transcricoes.ler(jsonl('cresce-duas-vezes.jsonl', [chamada(['f1']), volta('f1', 1100), volta('f2', 100)]));
  assert.deepStrictEqual(duasVezes.eventos.map((e) => e.tipo + ' ' + e.id), ['chamada f1', 'resultado f1', 'resultado f2']);
  // a cauda que comeca bem no comeco de uma linha nao cortou nada, por maior que seja a linha de antes
  const cheia = JSON.stringify(volta('h2', 1)).length + 1;
  const exata = volta('h2', 1);
  exata.message.content[0].content = 'x'.repeat(1024 + 256 * 1024 - cheia);
  assert.strictEqual(JSON.stringify(exata).length + 1, 256 * 1024, 'a ultima linha ocupa a cauda inteira');
  const noComeco = transcricoes.ler(jsonl('cauda-no-comeco-da-linha.jsonl', [chamada(['h1']), volta('h1', 300), exata]));
  assert.deepStrictEqual(noComeco.eventos.map((e) => e.tipo + ' ' + e.id), ['resultado h2']);
  const noLimite = transcricoes.ler(jsonl('pedaco-grande.jsonl', [chamada(['d1']), volta('d1', 70), volta('d2', 222)]));
  assert.deepStrictEqual(noLimite.eventos.map((e) => e.tipo + ' ' + e.id), ['chamada d1', 'resultado d1', 'resultado d2']);
});

// #61 (D1030): o Codex grava a compactacao numa linha de tipo "compacted" (438 em 1.164 rollouts reais, 2026-12-25).
// Como no Claude Code e no OpenCode (A5-04), o uso de antes dela e o contexto que saiu.
test('#61 codex: a compactacao zera a medida do contexto, e o uso seguinte vale', () => {
  const uso = (n) => ({ type: 'event_msg', timestamp: '2026-12-25T10:00:00.000Z',
    payload: { type: 'token_count', info: { last_token_usage: { input_tokens: n } } } });
  const compactou = { type: 'compacted', timestamp: '2026-12-25T10:01:00.000Z', payload: { message: 'resumo', window_number: 2 } };
  const antes = transcricoes.ler(jsonl('codex-sem-compactar.jsonl', [uso(180000)]));
  assert.strictEqual(antes.formato, 'codex');
  assert.strictEqual(antes.ultimaChamada.contexto, 180000);
  assert.strictEqual(transcricoes.ler(jsonl('codex-compactou.jsonl', [uso(180000), compactou])).ultimaChamada, null);
  assert.strictEqual(transcricoes.ler(jsonl('codex-compactou-e-seguiu.jsonl', [uso(180000), compactou, uso(21000)]))
    .ultimaChamada.contexto, 21000);
});
