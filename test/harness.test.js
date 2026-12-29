'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const harness = require('../scripts/lib/harness.js');
const comum = require('./lib/comum.js');

// Pedido 6 (D752): as entradas reais gravadas na sonda das sessoes 269-271 (Etapas 1 e 1b do plano proprio),
// sanitizadas (C:\dev\proj, C:\dev\conta). Nome do arquivo: <harness>-<evento>[-<ferramenta>].json.
const PASTA = path.join(__dirname, 'fixtures', 'harness');
const fixture = (nome) => JSON.parse(fs.readFileSync(path.join(PASTA, nome + '.json'), 'utf8'));
const uma = (h, nome, evento, opcoes) => {
  const r = harness.normalizar(h, fixture(nome), evento, opcoes);
  assert.strictEqual(r.length, 1, nome + ': ' + JSON.stringify(r));
  return r[0];
};

test('harness: os dois harnesses fora do Claude Code; o que saiu (D1025) nao traduz nada', () => {
  assert.deepStrictEqual(harness.HARNESSES, ['codex', 'opencode']);
  for (const h of ['qwen', 'agy', 'dsh']) {
    assert.deepStrictEqual(harness.eventosDoHarness(h, { hook_event_name: 'Stop' }), [], h);
    assert.deepStrictEqual(harness.eventosQueDispara(h), [], h);
    assert.strictEqual(harness.matcherDoHarness(h, 'Write|Edit'), 'Write|Edit', h);
    assert.deepStrictEqual(harness.normalizar(h, { hook_event_name: 'PreToolUse', tool_name: 'write_file',
      tool_input: {} }, 'PreToolUse'), [], h);
  }
});

test('harness: o evento do harness vira os do Claude Code que ele cobre', () => {
  assert.deepStrictEqual(harness.eventosDoHarness('codex', fixture('codex-Stop')), ['Stop']);
  assert.deepStrictEqual(harness.eventosDoHarness('codex', { hook_event_name: 'SubagentStart' }), ['SubagentStart']);
  assert.deepStrictEqual(harness.eventosDoHarness('opencode', fixture('opencode-tool.execute.before-write')), ['PreToolUse']);
  assert.deepStrictEqual(harness.eventosDoHarness('opencode', fixture('opencode-tool.execute.after-write')), ['PostToolUse']);
  assert.deepStrictEqual(harness.eventosDoHarness('opencode', fixture('opencode-experimental.chat.system.transform')),
    ['SessionStart']);
  assert.deepStrictEqual(harness.eventosDoHarness('opencode', fixture('opencode-chat.message')), ['UserPromptSubmit']);
  assert.deepStrictEqual(harness.eventosDoHarness('opencode', fixture('opencode-session.idle')), ['Stop']);
  assert.deepStrictEqual(harness.eventosDoHarness('opencode', fixture('opencode-session.created')), []);
  assert.deepStrictEqual(harness.eventosDoHarness('nenhum', {}), []);
});

test('harness: toda fixture normaliza sem lancar, em cada evento que cobre', () => {
  const nomes = fs.readdirSync(PASTA).filter((n) => n.endsWith('.json'));
  assert.strictEqual(nomes.length, 32);
  for (const n of nomes) {
    const h = n.split('-')[0];
    if (h === 'claude') continue; // o proprio Claude Code, que nao passa pela ponte
    assert.ok(harness.HARNESSES.includes(h), n);
    const bruta = fixture(n.replace(/\.json$/, ''));
    for (const ev of harness.eventosDoHarness(h, bruta)) {
      const r = harness.normalizar(h, bruta, ev);
      assert.ok(Array.isArray(r), n);
      for (const e of r) assert.strictEqual(e.hook_event_name, ev, n);
    }
  }
});

test('harness: apply_patch do Codex vira um Write por arquivo, caminho relativo ao cwd', () => {
  const r = harness.normalizar('codex', fixture('codex-PreToolUse-apply_patch'), 'PreToolUse');
  assert.deepStrictEqual(r.map((e) => [e.tool_name, e.tool_input.file_path, e.tool_input.content]),
    [['Write', 'a.txt', 'um'], ['Write', 'sub/b.txt', 'dois'], ['Write', 'proibido.txt', 'x']]);
  for (const e of r) {
    assert.strictEqual(e.cwd, 'C:\\dev\\proj');
    assert.strictEqual(e.session_id, '01a19db0-998d-7cb3-907c-1b479f121035');
  }
});

test('harness: apply_patch com Update, Move e Delete', () => {
  const bruta = fixture('codex-PreToolUse-apply_patch');
  bruta.tool_input.command = [
    '*** Begin Patch',
    '*** Update File: a.txt',
    '@@',
    ' fica',
    '-um',
    '+UM',
    '*** Move to: c.txt',
    '*** Delete File: velho.txt',
    '*** End Patch'
  ].join('\n');
  const r = harness.normalizar('codex', bruta, 'PreToolUse');
  assert.deepStrictEqual(r.map((e) => [e.tool_name, e.tool_input]), [
    ['Edit', { file_path: 'a.txt', old_string: 'fica\num', new_string: 'fica\nUM' }],
    ['Write', { file_path: 'c.txt', content: 'fica\nUM' }],
    // #61 (D1030): o Move to tira a origem do disco, e ela vai marcada como o Delete
    ['Write', { file_path: 'a.txt', content: '', apagar: true }],
    // A5b (s369): o Delete vai marcado como apagar, para o portao de escopo
    ['Write', { file_path: 'velho.txt', content: '', apagar: true }]
  ]);
});

// s299 (D766): com modelo GPT o OpenCode edita pelo apply_patch (texto em patchText), e a trava 4 nao barrava.
test('harness: apply_patch do OpenCode vira Edit, antes e depois da ferramenta', () => {
  const edit = ['Edit', { file_path: 'C:\\dev\\proj\\src\\b.js', old_string: "module.exports = { nome: 'b' };",
    new_string: "module.exports = { nome: 'c' };" }];
  const antes = harness.normalizar('opencode', fixture('opencode-tool.execute.before-apply_patch'), 'PreToolUse');
  assert.deepStrictEqual(antes.map((e) => [e.tool_name, e.tool_input]), [edit]);
  assert.strictEqual(antes[0].session_id, 'ses_e5db870ddffevzDjeMienA46E8');
  const depois = harness.normalizar('opencode', fixture('opencode-tool.execute.after-apply_patch'), 'PostToolUse');
  assert.deepStrictEqual(depois.map((e) => [e.tool_name, e.tool_input]), [edit]);
  assert.match(depois[0].tool_response, /^Success\. Updated the following files:/);
});

test('harness: patch sem arquivo nenhum nao vira chamado', () => {
  const bruta = fixture('codex-PreToolUse-apply_patch');
  bruta.tool_input.command = '*** Begin Patch\n*** End Patch';
  assert.deepStrictEqual(harness.normalizar('codex', bruta, 'PreToolUse'), []);
});

// s300 (D768): o Codex com MiniMax nao tem o apply_patch nativo; o modelo o chamou de dentro do shell e editou o
// src/b.js, fora do escopo. A fixture e o comando real do t2mm (o 5o, o que editou), com a quebra em `n.
const B = ['Edit', { file_path: 'src/b.js', old_string: "module.exports = { nome: 'b' };",
  new_string: "module.exports = { nome: 'c' };" }];
test('harness: apply_patch dentro do shell segue ao portao de shell e cada arquivo vira Edit (D768)', () => {
  const r = harness.normalizar('codex', fixture('codex-PreToolUse-Bash-patch'), 'PreToolUse', { plataforma: 'win32' });
  assert.deepStrictEqual(r.map((e) => e.tool_name), ['PowerShell', 'Edit']);
  assert.match(r[0].tool_input.command, /--codex-run-as-apply-patch/);
  assert.deepStrictEqual([r[1].tool_name, r[1].tool_input], B);
  for (const e of r) assert.strictEqual(e.session_id, '01a1a263-c7c7-78a1-8339-395414f03cc6');
  const depois = harness.normalizar('codex', Object.assign(fixture('codex-PreToolUse-Bash-patch'),
    { hook_event_name: 'PostToolUse' }), 'PostToolUse', { plataforma: 'win32' });
  assert.deepStrictEqual(depois.map((e) => e.tool_name), ['PowerShell', 'Edit']);
});

test('harness: o patch no shell de cada harness, com quebra real, `n ou \\n e a aspa colada no caminho (D768)', () => {
  const real = "@'\n*** Begin Patch\n*** Update File: src/b.js\n@@\n-module.exports = { nome: 'b' };\n" +
    "+module.exports = { nome: 'c' };\n*** End Patch\n'@ | apply_patch";
  const brutas = {
    codex: Object.assign(fixture('codex-PreToolUse-Bash'), { tool_input: { command: real } }),
    opencode: { hook_event_name: 'tool.execute.before', tool_name: 'bash', input: { tool: 'bash', sessionID: 's' },
      output: { args: { command: real } } }
  };
  for (const [h, bruta] of Object.entries(brutas)) {
    const r = harness.normalizar(h, bruta, 'PreToolUse', { plataforma: 'win32' });
    assert.deepStrictEqual(r.slice(1).map((e) => [e.tool_name, e.tool_input]), [B], h);
    assert.ok(['PowerShell', 'Bash'].includes(r[0].tool_name), h);
  }
  // O caminho do intocavel nao escapa pela aspa que fecha a string, nem pelo \n do printf do Bash.
  const cmd = (c) => harness.normalizar('codex', Object.assign(fixture('codex-PreToolUse-Bash'),
    { tool_input: { command: c } }), 'PreToolUse', { plataforma: 'linux' }).slice(1).map((e) => e.tool_input.file_path);
  assert.deepStrictEqual(cmd('apply_patch "*** Begin Patch`n*** Delete File: segredos/chave.env"'),
    ['segredos/chave.env']);
  assert.deepStrictEqual(cmd("printf '*** Begin Patch\\n*** Add File: segredos/chave.env\\n+x\\n*** End Patch\\n' | " +
    'apply_patch'), ['segredos/chave.env']);
  assert.deepStrictEqual(cmd("printf '*** Begin Patch\\n*** Delete File: segredos/chave.env\\n' | apply_patch"),
    ['segredos/chave.env']);
  // Revisao cega, rondas 1 e 2: no patch de quebra real o \n do caminho do Windows fica (C:\dev\new.js nao vira
  // C:\dev); no escapado, o printf parte todo \n, e a trava ve o caminho que o apply_patch recebe.
  assert.deepStrictEqual(cmd("@'\n*** Begin Patch\n*** Update File: C:\\dev\\proj\\src\\new.js\n@@\n-a\n+b\n" +
    "*** End Patch\n'@ | apply_patch"), ['C:\\dev\\proj\\src\\new.js']);
  assert.deepStrictEqual(cmd("printf '*** Begin Patch\\n*** Add File: C:\\dev\\new.js\\n+x\\n*** End Patch' | " +
    'apply_patch'), ['C:\\dev']);
  // A aspa no meio da linha corta o caminho ali, e a linha seguinte nao se junta ao cabecalho.
  assert.deepStrictEqual(cmd("printf '*** Begin Patch\\n*** Delete File: segredos/chave.env' | apply_patch"),
    ['segredos/chave.env']);
  assert.deepStrictEqual(cmd('apply_patch "*** Begin Patch\\n*** Delete File: segredos/chave.env\\" && echo ok'),
    ['segredos/chave.env']);
  const conteudo = harness.normalizar('codex', Object.assign(fixture('codex-PreToolUse-Bash'), { tool_input: {
    command: "@'\n*** Begin Patch\n*** Update File: a.js\n@@\n-x = 1\n+x = 'y'\n*** End Patch\n'@ | apply_patch" } }),
  'PreToolUse', { plataforma: 'linux' });
  assert.deepStrictEqual(conteudo[1].tool_input, { file_path: 'a.js', old_string: 'x = 1', new_string: "x = 'y'" });
  // Shell sem patch segue sozinho.
  assert.deepStrictEqual(cmd('echo "*** Update File: x.js"'), []);
});

// D770 (revisao cega da D768, ronda 3): a aspa so corta o cabecalho antes do fim da linha ou de um operador do shell; o
// printf e emulado numa passada (\\ \n \t \r); o corte e linear numa linha enorme.
test('harness: o patch no shell guarda o apostrofo, desfaz o printf inteiro e corta em tempo linear (D770)', () => {
  const cmd = (c) => harness.normalizar('codex', Object.assign(fixture('codex-PreToolUse-Bash'),
    { tool_input: { command: c } }), 'PreToolUse', { plataforma: 'linux' }).slice(1).map((e) => e.tool_input.file_path);
  assert.deepStrictEqual(cmd("@'\n*** Begin Patch\n*** Update File: docs/it's.md\n@@\n-a\n+b\n*** End Patch\n" +
    "'@ | apply_patch"), ["docs/it's.md"]);
  assert.deepStrictEqual(cmd("printf '*** Begin Patch\\n*** Delete File: docs/it's.md' | apply_patch"),
    ["docs/it's.md"]);
  assert.deepStrictEqual(cmd("echo $(printf '*** Begin Patch\\n*** Delete File: segredos/chave.env')"),
    ['segredos/chave.env']);
  assert.deepStrictEqual(cmd("printf '*** Begin Patch\\n*** Delete File: segredos/chave.env'>p.txt"),
    ['segredos/chave.env']);
  assert.deepStrictEqual(cmd("printf '*** Begin Patch\\n*** Delete File: segredos/chave.env';apply_patch"),
    ['segredos/chave.env']);
  assert.deepStrictEqual(cmd("printf '*** Begin Patch\\n*** Add File: C:\\\\dev\\\\n-utils\\\\a.js\\n+x\\n" +
    "*** End Patch\\n' | apply_patch"), ['C:\\dev\\n-utils\\a.js']);
  assert.deepStrictEqual(cmd("printf '*** Begin Patch\\n*** Delete File: a\\tb.js\\n' | apply_patch"), ['a\tb.js']);
  assert.deepStrictEqual(cmd("printf '*** Begin Patch\\r\\n*** Delete File: c.js\\r\\n' | apply_patch"), ['c.js']);
  // Revisao cega da D770, ronda 1: com a quebra CRLF real, o \r no fim da linha nao segura a aspa no caminho.
  assert.deepStrictEqual(cmd('apply_patch "*** Begin Patch\r\n*** Delete File: segredos/chave.env"\r\necho ok'),
    ['segredos/chave.env']);
  const inicio = process.cpuUsage();
  const longo = cmd("@'\n*** Begin Patch\n*** Delete File: x" + ' '.repeat(40000) + "y\n*** End Patch\n" +
    "'@ | apply_patch");
  assert.ok(comum.cpuDesde(inicio) < 250, `corte levou ${comum.cpuDesde(inicio)} ms`);
  assert.strictEqual(longo.length, 1);
});

test('harness: o shell do Codex e o PowerShell no Windows e o Bash fora dele', () => {
  const win = { plataforma: 'win32' };
  const lin = { plataforma: 'linux' };
  assert.strictEqual(uma('codex', 'codex-PreToolUse-Bash', 'PreToolUse', win).tool_name, 'PowerShell');
  assert.strictEqual(uma('codex', 'codex-PreToolUse-Bash', 'PreToolUse', lin).tool_name, 'Bash');
  // o OpenCode roda o Git Bash, pelo nome da ferramenta.
  const oc = harness.normalizar('opencode', { hook_event_name: 'tool.execute.before', tool_name: 'bash',
    input: { tool: 'bash', sessionID: 'ses_1' }, output: { args: { command: 'ls' } } }, 'PreToolUse', win);
  assert.deepStrictEqual([oc[0].tool_name, oc[0].tool_input.command], ['Bash', 'ls']);
});

test('harness: OpenCode - entrada do plugin vira o formato do Claude Code', () => {
  const comCwd = (nome) => Object.assign(fixture(nome), { cwd: 'C:\\dev\\proj' });
  const w = harness.normalizar('opencode', comCwd('opencode-tool.execute.before-write'), 'PreToolUse')[0];
  assert.deepStrictEqual([w.tool_name, w.tool_input, w.session_id, w.cwd],
    ['Write', { file_path: 'C:\\dev\\proj\\a.txt', content: 'um' }, 'ses_e622bb2f9ffergvg2M06lP1yIx', 'C:\\dev\\proj']);
  const e = uma('opencode', 'opencode-tool.execute.before-edit', 'PreToolUse');
  assert.deepStrictEqual([e.tool_name, e.tool_input],
    ['Edit', { file_path: 'C:\\dev\\proj\\a.txt', old_string: 'um', new_string: 'UM' }]);
  const t = uma('opencode', 'opencode-tool.execute.before-task', 'PreToolUse');
  assert.deepStrictEqual([t.tool_name, t.tool_input.prompt, t.tool_input.subagent_type], ['Agent', 'Responda somente: oi', 'general']);
  const d = uma('opencode', 'opencode-tool.execute.after-write', 'PostToolUse');
  assert.deepStrictEqual([d.tool_name, d.tool_input.file_path, d.tool_response],
    ['Write', 'C:\\dev\\proj\\a.txt', 'Wrote file successfully.']);
  assert.ok(uma('opencode', 'opencode-chat.message', 'UserPromptSubmit').prompt.includes('Responda em portugues. 1)'));
  // D1022 (#52): a marca da sessao filha passa; sem ela, o campo nao existe
  const cru = { input: { sessionID: 's' }, output: { parts: [{ type: 'text', text: 'oi' }] }, hook_event_name: 'chat.message' };
  assert.strictEqual(harness.normalizar('opencode', Object.assign({ subagente: true }, cru), 'UserPromptSubmit')[0].subagente, true);
  assert.ok(!('subagente' in harness.normalizar('opencode', cru, 'UserPromptSubmit')[0]));
  assert.strictEqual(uma('opencode', 'opencode-session.idle', 'Stop').session_id, 'ses_e622b8010ffeZfxvE2ZxrFkjSh');
  assert.strictEqual(uma('opencode', 'opencode-experimental.chat.system.transform', 'SessionStart').source, 'startup');
});

test('harness: a chamada do agente de memoria do harness e reconhecida', () => {
  const m = (h, nome, ev) => harness.ehMemoria(harness.normalizar(h, fixture(nome), ev)[0]);
  assert.strictEqual(m('codex', 'codex-PreToolUse-Bash-memoria', 'PreToolUse'), true);
  assert.strictEqual(m('codex', 'codex-SessionStart-memoria', 'SessionStart'), true);
  assert.strictEqual(m('codex', 'codex-PreToolUse-Bash', 'PreToolUse'), false);
  assert.strictEqual(harness.ehMemoria({ cwd: 'C:\\dev\\proj', tool_input: { file_path: 'C:\\dev\\conta\\.codex\\memories\\MEMORY.md' } }), true);
  assert.strictEqual(harness.ehMemoria({ cwd: 'C:\\dev\\proj', tool_input: { file_path: 'C:\\dev\\proj\\memories\\a.md' } }), false);
  assert.strictEqual(harness.ehMemoria({}), false);
});

test('harness: lerSaida entende as formas que os portoes escrevem', () => {
  assert.deepStrictEqual(harness.lerSaida(''), { bruto: '' });
  assert.deepStrictEqual(harness.lerSaida('sworn - regras'), { contexto: 'sworn - regras', bruto: 'sworn - regras' });
  const neg = JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny',
    permissionDecisionReason: 'fora do escopo' } });
  assert.strictEqual(harness.lerSaida(neg).negar, 'fora do escopo');
  const blq = harness.lerSaida(JSON.stringify({ decision: 'block', reason: 'cole a prova', systemMessage: 'ao usuario' }));
  assert.deepStrictEqual([blq.bloquear, blq.aviso], ['cole a prova', 'ao usuario']);
  assert.strictEqual(harness.lerSaida(JSON.stringify({ continue: false, stopReason: 'outro chat' })).segurar, 'outro chat');
  const ctx = harness.lerSaida(JSON.stringify({ systemMessage: 'u', hookSpecificOutput: { hookEventName: 'PreToolUse',
    additionalContext: 'm' } }));
  assert.deepStrictEqual([ctx.contexto, ctx.aviso, ctx.negar], ['m', 'u', undefined]);
});

test('harness: juntar - um deny nega o chamado inteiro, com os motivos juntos', () => {
  const d = harness.juntar([{ bruto: '' }, { negar: 'a.txt fora' }, { negar: 'b.txt fora', aviso: 'x' }]);
  assert.deepStrictEqual(d, { negar: 'a.txt fora\n\nb.txt fora', aviso: 'x' });
  assert.deepStrictEqual(harness.juntar([]), {});
  const so = { contexto: 't', bruto: 't' };
  assert.strictEqual(harness.juntar([so]), so);
});

test('harness: o Codex recebe a saida do portao como ela veio; juntada, na forma do Claude Code', () => {
  assert.strictEqual(harness.escreverSaida('codex', 'SessionStart', harness.lerSaida('texto puro')), 'texto puro');
  assert.strictEqual(harness.escreverSaida('codex', 'PreToolUse', {}), '');
  assert.deepStrictEqual(JSON.parse(harness.escreverSaida('codex', 'PreToolUse', { negar: 'm1\n\nm2' })),
    { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'm1\n\nm2' } });
});

test('harness: no Stop do Codex o contexto ao modelo vira decision block (o additionalContext dele nao chega)', () => {
  const h = 'codex';
  // s349 (cx4 ao vivo): a ordem do handoff saiu no additionalContext do Stop e o Codex nao a levou ao modelo.
  const ordem = JSON.stringify({ systemMessage: 'u',
    hookSpecificOutput: { hookEventName: 'Stop', additionalContext: 'grave o handoff' } });
  assert.deepStrictEqual(JSON.parse(harness.escreverSaida(h, 'Stop', harness.lerSaida(ordem))),
    { decision: 'block', reason: 'grave o handoff', systemMessage: 'u' });
  assert.strictEqual(harness.stopViraBlock(h, 'Stop', harness.lerSaida(ordem)), true);
  // O block que o portao ja deu segue igual; so aviso, sem contexto, nao vira block.
  const barra = JSON.stringify({ decision: 'block', reason: 'cole a prova' });
  assert.strictEqual(harness.escreverSaida(h, 'Stop', harness.lerSaida(barra)), barra);
  const aviso = JSON.stringify({ systemMessage: 'u' });
  assert.strictEqual(harness.escreverSaida(h, 'Stop', harness.lerSaida(aviso)), aviso);
  // Block junto de contexto: o motivo do block manda (nao troca pelo contexto); continue false sem contexto: igual.
  const ambos = JSON.stringify({ decision: 'block', reason: 'cole a prova',
    hookSpecificOutput: { hookEventName: 'Stop', additionalContext: 'grave o handoff' } });
  assert.strictEqual(harness.escreverSaida(h, 'Stop', harness.lerSaida(ambos)), ambos);
  const para = JSON.stringify({ continue: false, stopReason: 'fim' });
  assert.strictEqual(harness.escreverSaida(h, 'Stop', harness.lerSaida(para)), para);
  // continue false junto de contexto: o parar manda (nao vira block); contexto vazio nao vira block vazio.
  const paraCom = JSON.stringify({ continue: false, stopReason: 'fim',
    hookSpecificOutput: { hookEventName: 'Stop', additionalContext: 'grave o handoff' } });
  assert.strictEqual(harness.escreverSaida(h, 'Stop', harness.lerSaida(paraCom)), paraCom);
  assert.strictEqual(harness.escreverSaida(h, 'Stop', { contexto: '' }),
    JSON.stringify({ hookSpecificOutput: { hookEventName: 'Stop', additionalContext: '' } }));
  assert.strictEqual(harness.stopViraBlock(h, 'Stop', { contexto: '' }), false);
  assert.strictEqual(harness.stopViraBlock(h, 'Stop', { segurar: 'fim', contexto: 'grave o handoff' }), false);
  assert.strictEqual(harness.stopViraBlock(h, 'UserPromptSubmit', harness.lerSaida(ordem)), false);
  // Fora do Stop a saida vai como veio.
  const sessao = JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: 'releia' } });
  assert.strictEqual(harness.escreverSaida(h, 'SessionStart', harness.lerSaida(sessao)), sessao);
  // O OpenCode (o plugin faz o reenvio) nao entra na regra.
  assert.strictEqual(harness.stopViraBlock('opencode', 'Stop', harness.lerSaida(ordem)), false);
});

test('harness: OpenCode - a decisao vai ao plugin como JSON simples', () => {
  assert.deepStrictEqual(JSON.parse(harness.escreverSaida('opencode', 'PreToolUse', { negar: 'm', bruto: 'x' })),
    { negar: 'm' });
  assert.strictEqual(harness.escreverSaida('opencode', 'PreToolUse', { bruto: '' }), '');
});

// Etapa 4b (D756): as formas medidas na sonda com interface da sessao 279 (bloco s279 do plano do pedido 6).
const PERGUNTA = { header: 'Cor', id: 'cor', question: 'Qual cor?', options: [
  { label: 'Azul (Recomendado)', description: 'a' }, { label: 'Verde', description: 'b' },
  { label: 'Vermelho', description: 'c' }] };
const unica = (h, bruta, evento) => {
  const r = harness.normalizar(h, bruta, evento);
  assert.strictEqual(r.length, 1, JSON.stringify(r));
  return r[0];
};
const doOpencode = (gancho, tool, args, output) => ({ hook_event_name: gancho, tool_name: tool,
  input: { tool: tool, sessionID: 'ses_teste', args: args }, output: gancho.endsWith('before') ? { args: args }
    : { output: output } });

test('harness: a pergunta com opcoes de cada um vira o AskUserQuestion', () => {
  const e = unica('codex', { hook_event_name: 'PreToolUse', tool_name: 'request_user_input',
    tool_input: { questions: [PERGUNTA] } }, 'PreToolUse');
  // A resposta so se le no PostToolUse: no PreToolUse nao nasce tool_response.
  assert.deepStrictEqual([e.tool_name, e.tool_input.questions, e.tool_response],
    ['AskUserQuestion', [PERGUNTA], undefined]);
  const o = unica('opencode', doOpencode('tool.execute.before', 'question', { questions: [PERGUNTA] }), 'PreToolUse');
  assert.deepStrictEqual([o.tool_name, o.tool_input.questions], ['AskUserQuestion', [PERGUNTA]]);
});

test('harness: a resposta da pergunta vira answers {chave: rotulo}, na forma de cada harness', () => {
  const pos = (h, nome, resp) => unica(h, { hook_event_name: 'PostToolUse', tool_name: nome,
    tool_input: { questions: [PERGUNTA] }, tool_response: resp }, 'PostToolUse').tool_response;
  assert.deepStrictEqual(pos('codex', 'request_user_input',
    '{"answers":{"cor":{"answers":["Azul (Recomendado)"]},"lado":{"answers":["A","B"]}}}'),
  { answers: { cor: 'Azul (Recomendado)', lado: 'A, B' } });
  const o = unica('opencode', doOpencode('tool.execute.after', 'question', { questions: [PERGUNTA] },
    'User has answered your questions: "Qual cor?"="Azul (Recomendado)", "Diz \\"oi\\"?"="Sim". You can now ' +
    'continue with the user\'s answers in mind.'), 'PostToolUse');
  assert.deepStrictEqual(o.tool_response, { answers: { 'Qual cor?': 'Azul (Recomendado)', 'Diz "oi"?': 'Sim' } });
  // Resposta que nao se le conta zero decisoes; a de outra ferramenta fica como veio.
  // O answers em lista nao e a forma do Codex: nao se le, ainda que cada item traga answers.
  for (const torta of [undefined, '{torto', 'sem resposta', { llmContent: 7 }, '{"answers":[1]}',
    '{"answers":[{"answers":["x"]}]}']) {
    assert.deepStrictEqual(pos('codex', 'request_user_input', torta), { answers: {} }, String(torta));
  }
  const w = uma('opencode', 'opencode-tool.execute.after-write', 'PostToolUse');
  assert.strictEqual(w.tool_response, 'Wrote file successfully.');
});

test('harness: o agente do sworn fora do Claude Code se chama sworn-<papel> e volta como sworn:<papel>', () => {
  const s = unica('codex', { hook_event_name: 'SubagentStop', agent_type: 'sworn-inspector',
    last_assistant_message: 'v' }, 'SubagentStop');
  assert.strictEqual(s.agent_type, 'sworn:inspector');
  for (const outro of ['general-purpose', 'meu-sworn-x', 'sworn:reader']) {
    assert.strictEqual(unica('codex', { hook_event_name: 'SubagentStop', agent_type: outro }, 'SubagentStop')
      .agent_type, outro);
  }
  // Codex: o tipo e a mensagem viram os campos do Claude Code; o modelo dele nao entra na tabela da escada.
  // Os modelos novos chamam a mesma ferramenta de collaborationspawn_agent (sonda de 2026-12-24).
  for (const nome of ['spawn_agent', 'collaborationspawn_agent']) {
    const c = unica('codex', { hook_event_name: 'PreToolUse', tool_name: nome, tool_input: {
      agent_type: 'sworn-reader', message: 'leia', model: 'gpt-x', reasoning_effort: 'medium' } }, 'PreToolUse');
    assert.deepStrictEqual([c.tool_name, c.tool_input], ['Agent', { subagent_type: 'sworn:reader', prompt: 'leia' }], nome);
  }
  const o = unica('opencode', doOpencode('tool.execute.before', 'task', { subagent_type: 'sworn-inspector',
    prompt: 'p' }), 'PreToolUse');
  assert.deepStrictEqual([o.tool_name, o.tool_input.subagent_type], ['Agent', 'sworn:inspector']);
});

test('harness: o fim do subagente no resultado - OpenCode pelo <task_result>, Codex pelo wait_agent', () => {
  const o = unica('opencode', doOpencode('tool.execute.after', 'task', { subagent_type: 'sworn-inspector' },
    '<task id="ses_filho" state="completed">\n<task_result>\n{"lente":"a"}\n</task_result>\n</task>'), 'PostToolUse');
  assert.deepStrictEqual([o.tool_name, o.agent_type, o.agent_id, o.tool_input.message],
    ['SubagentHandback', 'sworn:inspector', 'ses_filho', '{"lente":"a"}']);
  // Sem <task_result> (o subagente falhou) segue como o Agent que era.
  const f = unica('opencode', doOpencode('tool.execute.after', 'task', { subagent_type: 'general' }, 'erro'),
    'PostToolUse');
  assert.strictEqual(f.tool_name, 'Agent');
  // O <task_result> e so do OpenCode: no Codex o mesmo texto segue como o Agent que era.
  assert.strictEqual(unica('codex', { hook_event_name: 'PostToolUse', tool_name: 'spawn_agent', tool_input: {},
    tool_response: '<task id="x"><task_result>t</task_result></task>' }, 'PostToolUse').tool_name, 'Agent');
  // O send_message do Codex e recado entre agentes, nao o fim de um: segue com o proprio nome.
  const recado = unica('codex', { hook_event_name: 'PostToolUse', session_id: 's', tool_name: 'send_message',
    tool_input: { message: '{"vereditos":"x"}' } }, 'PostToolUse');
  assert.deepStrictEqual([recado.tool_name, recado.agent_type], ['send_message', undefined]);
  // O wait_agent chamado dentro de um subagente traz o tipo de quem chamou: o handback nao o herda.
  const dentro = harness.normalizar('codex', { hook_event_name: 'PostToolUse', session_id: 's', agent_id: 'pai',
    agent_type: 'sworn-reader', tool_name: 'multi_agent_v1wait_agent',
    tool_response: '{"status":{"a1":{"completed":"t"}}}' }, 'PostToolUse');
  assert.deepStrictEqual(dentro.map((e) => [e.agent_id, e.agent_type]), [['a1', undefined]]);
  const r = harness.normalizar('codex', { hook_event_name: 'PostToolUse', session_id: 's', tool_name:
    'multi_agent_v1wait_agent', tool_input: { targets: ['a1', 'a2', 'a3'] }, tool_response: JSON.stringify({
    status: { a1: { completed: 'texto 1' }, a2: { running: true }, a3: { completed: 'texto 3' } },
    timed_out: false }) }, 'PostToolUse');
  assert.deepStrictEqual(r.map((e) => [e.tool_name, e.agent_id, e.tool_input.message, e.session_id]),
    [['SubagentHandback', 'a1', 'texto 1', 's'], ['SubagentHandback', 'a3', 'texto 3', 's']]);
  for (const torta of ['{torto', '{"status":7}', undefined]) {
    assert.deepStrictEqual(harness.normalizar('codex', { hook_event_name: 'PostToolUse',
      tool_name: 'multi_agent_v1wait_agent', tool_response: torta }, 'PostToolUse'), [], String(torta));
  }
});

test('harness: matcher de agente sai do harness (a ponte refiltra pelo nome do Claude Code); lista ganha o par', () => {
  for (const h of harness.HARNESSES) assert.strictEqual(harness.matcherDoHarness(h, '^sworn:inspector$'), undefined);
  // H6e2 (D898): o matcher que tambem pega o refutador sai do harness do mesmo jeito
  for (const h of harness.HARNESSES) {
    assert.strictEqual(harness.matcherDoHarness(h, '^sworn:(inspector|refuter)$'), undefined, h);
  }
  // #118: o de MCP fica, ou o gancho rodaria em toda ferramenta
  assert.strictEqual(harness.matcherDoHarness('codex', 'mcp__.*'), 'mcp__.*');
  assert.strictEqual(harness.matcherDoHarness('codex', 'SubagentHandback'),
    'SubagentHandback|multi_agent_v1wait_agent');
  assert.strictEqual(harness.matcherDoHarness('codex', 'Task|Agent'), 'Task|Agent|spawn_agent|collaborationspawn_agent');
  assert.strictEqual(harness.matcherDoHarness('codex', 'AskUserQuestion'), 'AskUserQuestion|request_user_input');
  // D768: o shell pode trazer o apply_patch, e o harness tem de chamar a trava 4 (matcher Write|Edit) para ele.
  assert.strictEqual(harness.matcherDoHarness('codex', 'Write|Edit|NotebookEdit'),
    'Write|Edit|NotebookEdit|apply_patch|Bash');
  assert.strictEqual(harness.matcherDoHarness('codex', 'Bash'), 'Bash');
  for (const ev of ['SubagentStart', 'SubagentStop']) assert.ok(harness.eventosQueDispara('codex').includes(ev), ev);
});

test('harness: ler o SKILL.md fora do Claude Code vira tambem o Skill, so depois da ferramenta', () => {
  // Nenhuma sonda viu ferramenta de skill fora do Claude Code: o harness carrega a skill lendo o SKILL.md dela.
  const raiz = path.resolve('/dev/sworn');
  // os caminhos daqui sao de mentira: o arquivo lido existe para todos (o que nao existe tem o teste dele, abaixo)
  const opcoes = { raiz: raiz, plataforma: 'win32', existe: () => true };
  const skills = (lista) => lista.filter((e) => e.tool_name === 'Skill').map((e) => e.tool_input.skill);
  const ler = (campos) => harness.normalizar('codex',
    Object.assign(fixture('codex-PostToolUse-Bash'), campos), 'PostToolUse', opcoes);
  const naRaiz = (nome) => path.join(raiz, 'skills', nome, 'SKILL.md');

  // o read do OpenCode; campos troca o que for da entrada (a ferramenta, o cwd, os argumentos)
  const lerOc = (args, campos, opc, evento) => {
    const e = fixture('opencode-tool.execute.after-read');
    e.cwd = 'C:\\dev\\proj';
    e.input.args = typeof args === 'string' ? { filePath: args } : args;
    Object.assign(e, campos);
    e.input.tool = e.tool_name;
    return harness.normalizar('opencode', e, evento || 'PostToolUse', opc || opcoes);
  };

  // a skill lida da raiz do sworn: a pasta skills/<nome> dela e a sworn:<nome>
  const q = lerOc(naRaiz('playbook'));
  assert.deepStrictEqual(q.map((e) => e.tool_name), ['Read', 'Skill']);
  assert.deepStrictEqual(skills(q), ['sworn:playbook']);
  assert.deepStrictEqual([q[1].session_id, q[1].cwd, q[1].hook_event_name], [q[0].session_id, q[0].cwd, 'PostToolUse']);
  assert.deepStrictEqual(q[1].tool_input, { skill: 'sworn:playbook' });
  assert.strictEqual(q[1].tool_response, undefined);
  assert.strictEqual(q[0].tool_input.file_path, naRaiz('playbook'), 'a leitura mudou');
  // a caixa da raiz nao decide no Windows (o sistema de arquivos ignora)
  const raizEmCaixaAlta = path.join(raiz.toUpperCase(), 'skills', 'diagnose', 'SKILL.md');
  assert.deepStrictEqual(skills(lerOc(raizEmCaixaAlta)),
    ['sworn:diagnose']);
  // o caminho relativo da leitura vale a partir do cwd: na raiz do sworn, skills/<nome> e a sworn:<nome>
  assert.deepStrictEqual(skills(lerOc('skills/drift/SKILL.md', { cwd: raiz })), ['sworn:drift']);

  // o OpenCode le a copia em .agents/skills/sworn-<nome>/ do projeto, tambem pelo caminho relativo
  assert.deepStrictEqual(skills(lerOc('.agents/skills/sworn-review-plan/SKILL.md')), ['sworn:review-plan']);
  assert.deepStrictEqual(skills(lerOc('C:\\dev\\proj\\.agents\\skills\\sworn-playbook\\SKILL.md')), ['sworn:playbook']);

  // a skill do projeto fica com o nome dela, sem o sworn: (a local com "padrao" no nome segue valendo como manual)
  assert.deepStrictEqual(skills(lerOc('C:\\dev\\proj\\.claude\\skills\\padrao-aaa\\SKILL.md')), ['padrao-aaa']);
  // a pasta com sublinhado tambem e pasta de skill
  assert.deepStrictEqual(skills(lerOc('C:\\dev\\proj\\.claude\\skills\\padrao_api\\SKILL.md')), ['padrao_api']);
  // a pasta vizinha com o nome da raiz por prefixo nao e a raiz
  assert.deepStrictEqual(skills(lerOc(path.join(raiz + '2', 'skills', 'playbook', 'SKILL.md'))), ['playbook']);

  // o shell (o Codex so le pelo shell): cada SKILL.md citado, uma vez, com espaco no caminho e entre aspas
  const comando = 'Get-Content -Raw "' + naRaiz('drift') + '"; Get-Content "C:\\dev\\meu proj\\.agents\\skills\\' +
    'sworn-diagnose\\SKILL.md"; cat \'' + naRaiz('drift').replace(/\\/g, '/') + '\'';
  const c = ler({ tool_input: { command: comando } });
  assert.deepStrictEqual(c.map((e) => e.tool_name), ['PowerShell', 'Skill', 'Skill']);
  assert.deepStrictEqual(skills(c), ['sworn:drift', 'sworn:diagnose']);
  // a barra escapada no shell (\\ no lugar de \) segue sendo a raiz
  assert.deepStrictEqual(skills(ler({ tool_input: { command: 'cat ' + naRaiz('drift').replace(/\\/g, '\\\\') } })), ['sworn:drift']);
  // o caminho relativo no shell tambem vale a partir do cwd, como na leitura; e as formas de ler que o modelo usa
  const peloShell = (command, cwd) => skills(ler(Object.assign({ tool_input: { command: command } }, cwd ? { cwd: cwd } : {})));
  assert.deepStrictEqual(peloShell('cat skills/revisar/SKILL.md', raiz), ['sworn:revisar']);
  assert.deepStrictEqual(peloShell("sed -n '1,200p' skills/drift/SKILL.md", raiz), ['sworn:drift']);
  assert.deepStrictEqual(peloShell('$t = Get-Content -Raw "' + naRaiz('drift') + '"'), ['sworn:drift']);
  assert.deepStrictEqual(peloShell('cat ' + naRaiz('drift') + ' 2>&1 | head -n 80'), ['sworn:drift']);
  assert.deepStrictEqual(peloShell('(Get-Content "' + naRaiz('drift') + '") -join " "'), ['sworn:drift']);
  // o comando que cita o SKILL.md sem le-lo nao carrega a skill: apagar, gravar, versionar, comparar, copiar
  for (const cmd of ['rm skills/foo/SKILL.md', 'git add ' + naRaiz('foo'), 'echo x > skills/foo/SKILL.md',
    'cat a.txt > ' + naRaiz('foo'), 'Get-Content a.txt | Set-Content "' + naRaiz('foo') + '"',
    'git diff -- skills/foo/SKILL.md', 'cp skills/foo/SKILL.md b.md', "sed -i 's/a/b/' skills/foo/SKILL.md", "sed -n -i 's/a/b/p' skills/foo/SKILL.md",
    'Remove-Item "' + naRaiz('foo') + '"', 'cat a.txt; rm skills/foo/SKILL.md']) {
    assert.deepStrictEqual(peloShell(cmd, raiz), [], cmd);
  }
  // ler zero linhas ou zero bytes nao carrega nada
  for (const cmd of ['head -c0 skills/foo/SKILL.md', 'head -c 0 skills/foo/SKILL.md', 'tail -n 0 skills/foo/SKILL.md',
    'head --lines=0 skills/foo/SKILL.md', 'Get-Content -TotalCount 0 "' + naRaiz('foo') + '"', 'gc -First 0 skills/foo/SKILL.md']) {
    assert.deepStrictEqual(peloShell(cmd, raiz), [], cmd);
  }
  assert.deepStrictEqual(peloShell('head -n 80 skills/foo/SKILL.md', raiz), ['sworn:foo']);
  assert.deepStrictEqual(peloShell('head -c 4000 skills/foo/SKILL.md', raiz), ['sworn:foo']);
  // o caminho relativo entre aspas, com espaco, comeca na aspa e nao no espaco
  const raizComEspaco = path.resolve('/dev/meu sworn');
  assert.deepStrictEqual(skills(harness.normalizar('codex', Object.assign(fixture('codex-PostToolUse-Bash'),
    { cwd: path.resolve('/dev/proj'), tool_input: { command: 'cat "../meu sworn/skills/x/SKILL.md"' } }), 'PostToolUse',
  { raiz: raizComEspaco, plataforma: 'win32', existe: () => true })), ['sworn:x']);
  // com duas aspas abertas, o caminho comeca na de fora (o apostrofo dentro das aspas e parte do caminho)
  const raizComApostrofo = path.resolve("/dev/o'sworn");
  assert.deepStrictEqual(skills(harness.normalizar('codex', Object.assign(fixture('codex-PostToolUse-Bash'),
    { cwd: path.resolve('/dev/proj'), tool_input: { command: 'cat "' + path.join(raizComApostrofo, 'skills', 'x',
      'SKILL.md') + '"' } }), 'PostToolUse', { raiz: raizComApostrofo, plataforma: 'win32', existe: () => true })),
  ['sworn:x']);
  // o sed -n que comeca na linha 0 segue lendo
  assert.deepStrictEqual(peloShell('sed -n 0,80p skills/foo/SKILL.md', raiz), ['sworn:foo']);

  // a leitura de um SKILL.md que nao existe falhou: nao carrega a skill (o arquivo e conferido pelo caminho inteiro)
  // a plataforma daqui e a win32: fora do Windows o caminho esperado tambem sai com a barra dela
  const noWin = (f) => path.win32.normalize(f);
  const vistos = [];
  const soOPlaybook = { raiz: raiz, plataforma: 'win32',
    existe: (f) => { vistos.push(f); return f.toLowerCase() === noWin(naRaiz('playbook')).toLowerCase(); } };
  const lerSo = (campos) => skills(harness.normalizar('codex',
    Object.assign(fixture('codex-PostToolUse-Bash'), campos), 'PostToolUse', soOPlaybook));
  assert.deepStrictEqual(skills(lerOc(naRaiz('fantasma'), {}, soOPlaybook)), []);
  assert.deepStrictEqual(skills(lerOc(naRaiz('playbook'), {}, soOPlaybook)),
    ['sworn:playbook']);
  assert.deepStrictEqual(lerSo({ cwd: raiz, tool_input: { command: 'cat skills/fantasma/SKILL.md; cat skills/playbook/SKILL.md' } }), ['sworn:playbook']);
  assert.deepStrictEqual(lerSo({ tool_input: { command: 'Get-Content "' + naRaiz('playbook') + '"' } }), ['sworn:playbook']);
  assert.ok(vistos.includes(noWin(path.join(raiz, 'skills', 'fantasma', 'SKILL.md'))), vistos.join(' | '));
  // o ~ e a variavel do shell se resolvem pelo ambiente do gancho, e o caminho que sai deles tambem se confere
  const casa = path.resolve('/dev/casa');
  const daCasa = noWin(path.join(casa, '.config', 'opencode', 'skills', 'sworn-drift', 'SKILL.md'));
  const semCwd = path.win32.resolve(process.cwd(), '.agents', 'skills', 'sworn-diagnose', 'SKILL.md');
  const resto = '.config/opencode/skills/sworn-drift/SKILL.md';
  // o ~outro e o $(pwd) lidos ao pe da letra, a partir do cwd, tambem existem: so a recusa do expandido os barra
  const literais = ['~outro/', '$(pwd)/'].map((d) => path.win32.resolve(raiz, d + resto));
  const comCasa = { raiz: raiz, plataforma: 'win32', ambiente: { HOME: casa, USERPROFILE: casa, NADA: '' },
    existe: (f) => [daCasa, semCwd].concat(literais).map((x) => x.toLowerCase()).includes(f.toLowerCase()) };
  const lerComCasa = (command, cwd) => skills(harness.normalizar('codex', Object.assign(fixture('codex-PostToolUse-Bash'),
    { cwd: cwd, tool_input: { command: command } }), 'PostToolUse', comCasa));
  for (const cmd of ['cat ~/' + resto, 'cat "$HOME/' + resto + '"', 'cat ${HOME}/' + resto,
    'Get-Content "$env:USERPROFILE\\' + resto.replace(/\//g, '\\') + '"', 'gc $Env:userprofile/' + resto,
    'type %USERPROFILE%\\' + resto.replace(/\//g, '\\')]) {
    assert.deepStrictEqual(lerComCasa(cmd, raiz), ['sworn:drift'], cmd);
  }
  // o que o ambiente nao resolve nao conta: a variavel que nao existe, a vazia, o ~ de outro usuario, o $(comando);
  // e o que se resolve num arquivo que nao existe tambem nao
  // (a que falta ou esta vazia na frente do caminho inteiro daria um arquivo que existe)
  for (const cmd of ['cat $FALTA/' + resto, 'cat $NADA/' + resto, 'cat "${FALTA}' + daCasa + '"', 'cat "${NADA}' + daCasa + '"',
    'cat ~outro/' + resto, 'cat "$(pwd)/' + resto + '"', 'cat ~/.agents/skills/sworn-drift/SKILL.md']) {
    assert.deepStrictEqual(lerComCasa(cmd, raiz), [], cmd);
  }
  // o relativo sem cwd se confere a partir da pasta onde o gancho roda
  assert.deepStrictEqual(lerComCasa('cat .agents/skills/sworn-diagnose/SKILL.md', undefined), ['sworn:diagnose']);
  assert.deepStrictEqual(lerComCasa('cat .agents/skills/sworn-drift/SKILL.md', undefined), []);
  // sem opcoes.existe quem confere e o disco
  const pastaReal = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'sworn-skill-'));
  try {
    fs.mkdirSync(path.join(pastaReal, 'skills', 'real'), { recursive: true });
    fs.writeFileSync(path.join(pastaReal, 'skills', 'real', 'SKILL.md'), '# real\n');
    const peloDisco = (nome) => skills(lerOc(path.join(pastaReal, 'skills', nome, 'SKILL.md'), {},
      { raiz: pastaReal, plataforma: process.platform }));
    assert.deepStrictEqual(peloDisco('real'), ['sworn:real']);
    assert.deepStrictEqual(peloDisco('fantasma'), []);
    // sem opcoes.ambiente quem resolve a variavel e o ambiente do processo
    process.env.SWORN_TESTE_PASTA = pastaReal;
    assert.deepStrictEqual(skills(harness.normalizar('codex', Object.assign(fixture('codex-PostToolUse-Bash'),
      { tool_input: { command: 'cat "$SWORN_TESTE_PASTA/skills/real/SKILL.md"' } }), 'PostToolUse',
    { raiz: pastaReal, plataforma: process.platform })), ['sworn:real']);
  } finally {
    delete process.env.SWORN_TESTE_PASTA;
    fs.rmSync(pastaReal, { recursive: true, force: true });
  }

  // antes da ferramenta nada: a skill so conta lida
  assert.deepStrictEqual(lerOc(naRaiz('playbook'), {}, null, 'PreToolUse').map((e) => e.tool_name), ['Read']);
  // o que nao e o SKILL.md de uma pasta de skill nao conta
  for (const p of [naRaiz('playbook') + '.bak', path.join(raiz, 'skills', 'playbook', 'references', '01.md'),
    path.join(raiz, 'skills', '*', 'SKILL.md'), path.join(raiz, 'skills', 'sworn-', 'SKILL.md'),
    path.join(raiz, 'myskills', 'playbook', 'SKILL.md'), path.join(raiz, 'SKILL.md')]) {
    assert.deepStrictEqual(skills(lerOc(p)), [], p);
  }
  // o Write do SKILL.md nao e leitura; o glob que lista as skills tambem nao
  assert.deepStrictEqual(skills(lerOc({ filePath: naRaiz('playbook'), content: 'x' }, { tool_name: 'write' })), []);
  assert.deepStrictEqual(skills(lerOc({ pattern: 'skills/playbook/SKILL.md' }, { tool_name: 'glob' })), []);
});

test('opencode 2: nome de ferramenta que e chave do Object.prototype segue o proprio nome (sem a funcao do prototipo)', () => {
  for (const nome of ['constructor', 'toString', 'hasOwnProperty', '__proto__']) {
    assert.strictEqual(harness.daOpencode2(nome, {}).tool, nome, nome);
  }
  assert.strictEqual(harness.daOpencode2('shell', {}).tool, 'bash');
});

// #61 (D1030): o "Move to" do patch tira o arquivo de origem do disco, e so o Delete ia marcado como apagar: o portao
// de escopo via a origem como editada, nunca como apagada.
test('#61 harness: o Move to do apply_patch marca a origem como apagada', () => {
  const bruta = fixture('codex-PreToolUse-apply_patch');
  bruta.tool_input.command = ['*** Begin Patch', '*** Update File: src/a.txt', '*** Move to: src/c.txt', '@@', ' fica',
    '-um', '+UM', '*** Update File: src/b.txt', '@@', '-x', '+y', '*** End Patch'].join('\n');
  const r = harness.normalizar('codex', bruta, 'PreToolUse');
  assert.deepStrictEqual(r.map((e) => [e.tool_name, e.tool_input]), [
    ['Edit', { file_path: 'src/a.txt', old_string: 'fica\num', new_string: 'fica\nUM' }],
    ['Write', { file_path: 'src/c.txt', content: 'fica\nUM' }],
    ['Write', { file_path: 'src/a.txt', content: '', apagar: true }],
    // o Update sem Move to segue so edicao
    ['Edit', { file_path: 'src/b.txt', old_string: 'x', new_string: 'y' }]
  ]);
  // mover para o mesmo caminho nao apaga nada
  bruta.tool_input.command = ['*** Begin Patch', '*** Update File: src/a.txt', '*** Move to: src/a.txt', '@@', '-um', '+UM',
    '*** End Patch'].join('\n');
  assert.ok(!harness.normalizar('codex', bruta, 'PreToolUse').some((e) => e.tool_input.apagar === true));
});
