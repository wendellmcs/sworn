'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const comum = require('./lib/comum.js');

// a janela de compactacao da maquina de quem roda baixaria o limiar do handoff (lib/saude.js)
delete process.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW;

const RAIZ = path.join(__dirname, '..');
const PONTE = path.join(RAIZ, 'scripts', 'ponte.js');
const PASTA = path.join(__dirname, 'fixtures', 'harness');
const fixture = (nome) => JSON.parse(fs.readFileSync(path.join(PASTA, nome + '.json'), 'utf8'));

// O estado da ponte (prompt ja visto, Stop ja barrado) mora onde mora o dos portoes: SWORN_TMP no teste.
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-ponte-'));
process.env.SWORN_TMP = TMP;
test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));
const ponte = require('../scripts/ponte.js');
const estado = require('../scripts/lib/estado.js');

/** Portao de mentira: grava cada entrada que recebeu e responde o que `responder` devolver. */
function falso(responder) {
  const chamadas = [];
  return {
    chamadas,
    executar: function (script, entrada) {
      chamadas.push({ script: path.basename(script), entrada });
      return responder ? responder(entrada, chamadas.length) : '';
    }
  };
}
const negarSe = (pedaco) => (e) => String(e.tool_input && e.tool_input.file_path).includes(pedaco)
  ? JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny',
    permissionDecisionReason: 'fora do escopo: ' + e.tool_input.file_path } })
  : '';

test('ponte: o portao que respondeu e so depois estourou o tempo vale pela resposta; o que nada disse nao rodou', (t) => {
  const ditos = [];
  t.mock.method(process.stderr, 'write', (s) => { ditos.push(String(s)); return true; });
  const nega = '{"hookSpecificOutput":{"permissionDecision":"deny"}}';
  const demora = (stdout) => () => ({ error: Object.assign(new Error('x'), { code: 'ETIMEDOUT' }), stdout, stderr: '' });
  assert.strictEqual(ponte.executar('portao-escopo.js', {}, 1, demora(nega)), nega);
  assert.deepStrictEqual(ditos, [], 'a resposta valeu: dizer que o gancho seguiu sem o portao seria falso');
  for (const vazio of ['', null, undefined]) assert.strictEqual(ponte.executar('x.js', {}, 1, demora(vazio)), null);
  assert.strictEqual(ditos.length, 3);
});

test('ponte: o gancho que nada mudou no estado nao regrava por cima do que outro gravou enquanto ele rodava', () => {
  const ferramenta = Object.assign(fixture('codex-PreToolUse-Bash'), { session_id: 'sessao-dois-ganchos' });
  const prompt = Object.assign(fixture('codex-UserPromptSubmit'),
    { session_id: 'sessao-dois-ganchos', agent_id: 'a1', agent_type: 'sworn-reader' });
  let rodou = 0;
  ponte.rodar('codex', 'portao-shell', ferramenta, { plataforma: 'win32', executar: () => {
    rodou++;
    ponte.rodar('codex', 'abrir-turno', prompt, { executar: () => '' });
    return '';
  } });
  assert.strictEqual(rodou, 1);
  assert.deepStrictEqual(Object.keys(estado.ler('ponte-codex-sessao-dois-ganchos').agentes || {}), ['a1']);
});

test('ponte: apply_patch roda o portao uma vez por arquivo e um deny nega o chamado inteiro', () => {
  const f = falso(negarSe('proibido'));
  const saida = ponte.rodar('codex', 'portao-escopo', fixture('codex-PreToolUse-apply_patch'), { executar: f.executar });
  assert.deepStrictEqual(f.chamadas.map((c) => [c.script, c.entrada.tool_name, c.entrada.tool_input.file_path]),
    [['portao-escopo.js', 'Write', 'a.txt'], ['portao-escopo.js', 'Write', 'sub/b.txt'],
      ['portao-escopo.js', 'Write', 'proibido.txt']]);
  assert.deepStrictEqual(JSON.parse(saida), { hookSpecificOutput: { hookEventName: 'PreToolUse',
    permissionDecision: 'deny', permissionDecisionReason: 'fora do escopo: proibido.txt' } });
});

// s303 (Aberto B): o Codex roda os ganchos do PreToolUse ao mesmo tempo, e no Windows o rename do estado da ponte da
// EPERM enquanto outro processo o le: o deny ja dado se perdia (o blindar liberava). 2 em 30 rodadas ao vivo.
const ePerm = () => Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' });
// O PreToolUse nao muda o estado e por isso nao o grava; quem grava a cada barrada e o Stop emulado do OpenCode.
function barradoEm(sessao) {
  const stop = fixture('opencode-session.idle');
  stop.properties.sessionID = sessao;
  return stop;
}
const barra = () => JSON.stringify({ decision: 'block', reason: 'cole a prova' });

test('ponte: rename do estado com EPERM passageiro tenta de novo, grava e mantem a barrada', (t) => {
  const real = fs.renameSync;
  let falhas = 0;
  t.mock.method(fs, 'renameSync', function () {
    if (falhas++ < 2) throw ePerm();
    return real.apply(fs, arguments);
  });
  const saida = ponte.rodar('opencode', 'portao-fecho', barradoEm('eperm-passageiro'), { executar: barra, casa: casaFalsa() });
  assert.deepStrictEqual(JSON.parse(saida), { bloquear: 'cole a prova' });
  assert.ok(fs.existsSync(estado.caminhoSessao('ponte-opencode-eperm-passageiro')), 'o estado gravou depois das falhas');
});

test('ponte: estado que nao grava de jeito nenhum nao leva a barrada junto e fica dito no stderr', (t) => {
  const real = fs.writeFileSync;
  t.mock.method(fs, 'writeFileSync', function (p) {
    if (String(p).includes('ponte-opencode-eperm-sempre')) throw ePerm();
    return real.apply(fs, arguments);
  });
  const ditos = [];
  t.mock.method(process.stderr, 'write', (s) => { ditos.push(String(s)); return true; });
  const saida = ponte.rodar('opencode', 'portao-fecho', barradoEm('eperm-sempre'), { executar: barra, casa: casaFalsa() });
  assert.deepStrictEqual(JSON.parse(saida), { bloquear: 'cole a prova' });
  assert.match(ditos.join(''), /estado da ponte nao gravou: sem permissao \(EPERM\);/);
});

// R2 s303 (borda): o valor lancado pode nao ser Error (D735); o catch que le e.code de null lancava e levava o deny.
test('ponte: estado que lanca valor que nao e Error (null, texto) tambem mantem a barrada', (t) => {
  const ditos = [];
  t.mock.method(process.stderr, 'write', (s) => { ditos.push(String(s)); return true; });
  let lancado;
  t.mock.method(estado, 'gravarAtomico', () => { throw lancado; });
  for (lancado of [null, 'falhou']) {
    const saida = ponte.rodar('opencode', 'portao-fecho', barradoEm('lanca-' + String(lancado)), { executar: barra, casa: casaFalsa() });
    assert.deepStrictEqual(JSON.parse(saida), { bloquear: 'cole a prova' });
  }
  assert.match(ditos.join(''), /nao gravou: null;[\s\S]*nao gravou: falhou;/);
});

test('ponte: apply_patch do OpenCode roda o portao de edicao e o deny nega', () => {
  const f = falso(negarSe('b.js'));
  const saida = ponte.rodar('opencode', 'portao-escopo', fixture('opencode-tool.execute.before-apply_patch'),
    { executar: f.executar });
  assert.deepStrictEqual(f.chamadas.map((c) => [c.script, c.entrada.tool_name, c.entrada.tool_input.file_path]),
    [['portao-escopo.js', 'Edit', 'C:\\dev\\proj\\src\\b.js']]);
  assert.deepStrictEqual(JSON.parse(saida), { negar: 'fora do escopo: C:\\dev\\proj\\src\\b.js' });
});

test('ponte: dois arquivos negados no mesmo patch levam os dois motivos', () => {
  const f = falso(negarSe('.txt'));
  const saida = JSON.parse(ponte.rodar('codex', 'portao-escopo', fixture('codex-PreToolUse-apply_patch'),
    { executar: f.executar }));
  const motivo = saida.hookSpecificOutput.permissionDecisionReason;
  for (const a of ['a.txt', 'sub/b.txt', 'proibido.txt']) assert.ok(motivo.includes('fora do escopo: ' + a), motivo);
});

// s300 (D768): o apply_patch chamado de dentro do shell (Codex com MiniMax, t2mm) editou o src/b.js fora do escopo.
test('ponte: apply_patch dentro do shell roda a trava 4 por arquivo e o portao de shell no comando (D768)', () => {
  const f = falso(negarSe('b.js'));
  const o = { executar: f.executar, plataforma: 'win32' };
  const saida = JSON.parse(ponte.rodar('codex', 'portao-escopo', fixture('codex-PreToolUse-Bash-patch'), o));
  assert.deepStrictEqual(f.chamadas.map((c) => [c.script, c.entrada.tool_name, c.entrada.tool_input.file_path]),
    [['portao-escopo.js', 'Edit', 'src/b.js']]);
  assert.strictEqual(saida.hookSpecificOutput.permissionDecision, 'deny');
  ponte.rodar('codex', 'portao-shell', fixture('codex-PreToolUse-Bash-patch'), o);
  assert.deepStrictEqual(f.chamadas.slice(1).map((c) => [c.script, c.entrada.tool_name]),
    [['portao-shell.js', 'PowerShell']]);
});

test('ponte: o matcher do hooks.json decide; portao de shell nao roda para o apply_patch', () => {
  const f = falso(() => 'nao devia rodar');
  assert.strictEqual(ponte.rodar('codex', 'portao-shell', fixture('codex-PreToolUse-apply_patch'),
    { executar: f.executar }), '');
  assert.strictEqual(f.chamadas.length, 0);
  // E o portao de shell roda para o shell, com o nome que o hooks.json espera.
  ponte.rodar('codex', 'portao-shell', fixture('codex-PreToolUse-Bash'), { executar: f.executar, plataforma: 'win32' });
  assert.deepStrictEqual(f.chamadas.map((c) => c.entrada.tool_name), ['PowerShell']);
});

test('ponte: script fora do evento, harness desconhecido ou nome torto passam sem rodar nada', () => {
  const f = falso(() => 'x');
  assert.strictEqual(ponte.rodar('codex', 'portao-fecho', fixture('codex-PreToolUse-Bash'), { executar: f.executar }), '');
  assert.strictEqual(ponte.rodar('nenhum', 'portao-escopo', fixture('codex-PreToolUse-apply_patch'),
    { executar: f.executar }), '');
  assert.strictEqual(ponte.rodar('codex', '../fora', fixture('codex-PreToolUse-Bash'), { executar: f.executar }), '');
  assert.strictEqual(ponte.rodar('codex', 'nao-existe', fixture('codex-PreToolUse-Bash'), { executar: f.executar }), '');
  assert.strictEqual(f.chamadas.length, 0);
});

test('ponte: a chamada do agente de memoria do harness passa direto', () => {
  const f = falso(() => 'x');
  assert.strictEqual(ponte.rodar('codex', 'portao-shell', fixture('codex-PreToolUse-Bash-memoria'),
    { executar: f.executar }), '');
  assert.strictEqual(ponte.rodar('codex', 'abertura', fixture('codex-SessionStart-memoria'), { executar: f.executar }), '');
  assert.strictEqual(f.chamadas.length, 0);
});

test('ponte: o OpenCode nao manda stop_hook_active; a ponte emula o segundo Stop depois de um block', () => {
  const blk = JSON.stringify({ decision: 'block', reason: 'cole a prova' });
  // Barra nas duas primeiras: sem o prompt novo, o terceiro Stop chegaria com true.
  const f = falso((e, n) => n <= 2 ? blk : '');
  const opcoes = { executar: f.executar, casa: casaFalsa() };
  const stop = fixture('opencode-session.idle');
  stop.properties.sessionID = 'oc-stop-1';
  const saida = ponte.rodar('opencode', 'portao-fecho', stop, opcoes);
  assert.deepStrictEqual(JSON.parse(saida), { bloquear: 'cole a prova' });
  ponte.rodar('opencode', 'portao-fecho', stop, opcoes);
  assert.deepStrictEqual(f.chamadas.map((c) => c.entrada.stop_hook_active), [false, true]);
  // Prompt novo zera: o Stop seguinte volta a ser o primeiro.
  const prompt = fixture('opencode-chat.message');
  prompt.input.sessionID = 'oc-stop-1';
  ponte.rodar('opencode', 'abrir-turno', prompt, { executar: function () { return ''; } });
  ponte.rodar('opencode', 'portao-fecho', stop, opcoes);
  assert.strictEqual(f.chamadas[2].entrada.stop_hook_active, false);
});

// Etapa 4b (D756, sonda s279): no Codex o subagente manda o UserPromptSubmit no session_id do pai, com agent_id e
// agent_type, e o texto dele chega no PostToolUse do wait_agent, so com o id.
test('ponte: Codex - o prompt do subagente nao abre turno no pai; o wait_agent leva o tipo que ele disse', () => {
  const f = falso();
  const sub = (id, tipo) => ({ hook_event_name: 'UserPromptSubmit', session_id: 'codex-4b', agent_id: id,
    agent_type: tipo, prompt: 'briefing' });
  ponte.rodar('codex', 'abrir-turno', sub('id-1', 'sworn-inspector'), { executar: f.executar });
  ponte.rodar('codex', 'abrir-turno', sub('id-2', 'general'), { executar: f.executar });
  assert.strictEqual(f.chamadas.length, 0, 'o prompt do subagente nao e pedido do usuario');
  ponte.rodar('codex', 'abrir-turno', { hook_event_name: 'UserPromptSubmit', session_id: 'codex-4b', prompt: 'p' },
    { executar: f.executar });
  assert.strictEqual(f.chamadas.length, 1, 'o do usuario roda');
  const g = falso();
  ponte.rodar('codex', 'ganchos-do-agente', { hook_event_name: 'PostToolUse', session_id: 'codex-4b',
    tool_name: 'multi_agent_v1wait_agent', tool_input: { targets: ['id-1', 'id-2', 'id-3'] },
    tool_response: JSON.stringify({ status: { 'id-1': { completed: 'v1' }, 'id-2': { completed: 'v2' },
      'id-3': { completed: 'v3' } } }) }, { executar: g.executar });
  assert.deepStrictEqual(g.chamadas.map((c) => [c.entrada.tool_name, c.entrada.agent_id, c.entrada.agent_type,
    c.entrada.tool_input.message]), [['SubagentHandback', 'id-1', 'sworn:inspector', 'v1'],
    ['SubagentHandback', 'id-2', 'general', 'v2'], ['SubagentHandback', 'id-3', undefined, 'v3']]);
  // O tipo guardado e desta sessao: outra sessao com o mesmo id nao o herda.
  const h = falso();
  ponte.rodar('codex', 'ganchos-do-agente', { hook_event_name: 'PostToolUse', session_id: 'codex-4b-outra',
    tool_name: 'multi_agent_v1wait_agent', tool_response: '{"status":{"id-1":{"completed":"v"}}}' },
  { executar: h.executar });
  assert.strictEqual(h.chamadas[0].entrada.agent_type, undefined);
  // Dentro de um subagente, o wait_agent vem com o tipo de quem chamou: o handback leva o que o esperado disse.
  const d = falso();
  ponte.rodar('codex', 'ganchos-do-agente', { hook_event_name: 'PostToolUse', session_id: 'codex-4b', agent_id: 'pai',
    agent_type: 'sworn-reader', tool_name: 'multi_agent_v1wait_agent',
    tool_response: '{"status":{"id-1":{"completed":"v"},"toString":{"completed":"w"}}}' }, { executar: d.executar });
  assert.deepStrictEqual(d.chamadas.map((c) => [c.entrada.agent_id, c.entrada.agent_type]),
    [['id-1', 'sworn:inspector'], ['toString', undefined]]);
  // So o handback ganha o tipo guardado: outra ferramenta com o mesmo id segue como veio.
  const l = falso();
  ponte.rodar('codex', 'marcar-trabalho', { hook_event_name: 'PostToolUse', session_id: 'codex-4b', agent_id: 'id-1',
    tool_name: 'Read', tool_input: { file_path: 'a.txt' }, tool_response: 'x' }, { executar: l.executar });
  assert.deepStrictEqual(l.chamadas.map((c) => c.entrada.agent_type), [undefined]);
});

// D758 (sonda s287): no Codex o .toml do agente perde o tools:, e o PreToolUse do subagente chega com agent_id e
// agent_type. A ponte nega a ferramenta que o agents/<papel>.md nao lista, sem rodar o portao.
const doSub = (base, tipo) => Object.assign(fixture(base), { session_id: 'codex-d758', agent_id: 'id-9',
  agent_type: tipo });

test('ponte: D758 - o papel so de leitura do sworn nao edita nem roda shell fora do tools: dele', () => {
  const f = falso();
  const o = { executar: f.executar, plataforma: 'win32' };
  for (const tipo of ['sworn-inspector', 'sworn-refuter']) {
    for (const [script, base, nome] of [['portao-escopo', 'codex-PreToolUse-apply_patch', 'Write'],
      ['portao-shell', 'codex-PreToolUse-Bash', 'PowerShell']]) {
      const s = JSON.parse(ponte.rodar('codex', script, doSub(base, tipo), o)).hookSpecificOutput;
      assert.strictEqual(s.permissionDecision, 'deny', tipo + ' ' + nome);
      for (const pedaco of [tipo.replace('sworn-', 'sworn:'), 'Read, Grep, Glob', nome]) {
        assert.ok(s.permissionDecisionReason.includes(pedaco), s.permissionDecisionReason);
      }
    }
  }
  assert.strictEqual(f.chamadas.length, 0, 'negado antes do portao');
  // O reader tem shell no tools: e o portao de shell roda; a edicao segue negada.
  ponte.rodar('codex', 'portao-shell', doSub('codex-PreToolUse-Bash', 'sworn-reader'), o);
  assert.deepStrictEqual(f.chamadas.map((c) => c.entrada.tool_name), ['PowerShell']);
  const r = JSON.parse(ponte.rodar('codex', 'portao-escopo', doSub('codex-PreToolUse-apply_patch', 'sworn-reader'), o));
  assert.strictEqual(r.hookSpecificOutput.permissionDecision, 'deny');
  assert.strictEqual(f.chamadas.length, 1);
  // Papel que nao e do sworn (o mesmo nome sem o prefixo inclusive) e o agente principal seguem para o portao.
  for (const tipo of ['inspector', 'sonda-shell', undefined]) {
    assert.strictEqual(ponte.rodar('codex', 'portao-shell', doSub('codex-PreToolUse-Bash', tipo), o), '');
  }
  assert.strictEqual(f.chamadas.length, 4);
  // So o PreToolUse nega: o PostToolUse do papel roda o portao dele.
  ponte.rodar('codex', 'depois-do-shell', doSub('codex-PostToolUse-Bash', 'sworn-inspector'), o);
  assert.strictEqual(f.chamadas.length, 5);
});

test('ponte: D758 - papel sem tools: libera tudo, papel sem arquivo passa e arquivo sem cabecalho nega', () => {
  const pasta = fs.mkdtempSync(path.join(TMP, 'agentes-'));
  fs.writeFileSync(path.join(pasta, 'livre.md'), '---\nname: livre\n---\ncorpo\n');
  fs.writeFileSync(path.join(pasta, 'torto.md'), 'sem cabecalho\n');
  const f = falso();
  const o = { executar: f.executar, plataforma: 'win32', agentes: pasta };
  for (const tipo of ['sworn-livre', 'sworn-outro']) {
    assert.strictEqual(ponte.rodar('codex', 'portao-shell', doSub('codex-PreToolUse-Bash', tipo), o), '');
  }
  assert.strictEqual(f.chamadas.length, 2);
  const t = JSON.parse(ponte.rodar('codex', 'portao-shell', doSub('codex-PreToolUse-Bash', 'sworn-torto'), o));
  assert.strictEqual(t.hookSpecificOutput.permissionDecision, 'deny');
  assert.ok(t.hookSpecificOutput.permissionDecisionReason.includes('agents/torto.md'));
  // O arquivo que existe e nao se le (aqui, uma pasta) nega como o sem cabecalho.
  fs.mkdirSync(path.join(pasta, 'pasta.md'));
  const p = JSON.parse(ponte.rodar('codex', 'portao-shell', doSub('codex-PreToolUse-Bash', 'sworn-pasta'), o));
  assert.strictEqual(p.hookSpecificOutput.permissionDecision, 'deny');
  // O tools: sem a lista na mesma linha (vazio ou em lista YAML) nega, como o instalar.js o deixa fora: o campo so le
  // a mesma linha, e liberar todas seria o contrario do papel.
  fs.writeFileSync(path.join(pasta, 'vazio.md'), '---\nname: vazio\ntools:\n---\ncorpo\n');
  fs.writeFileSync(path.join(pasta, 'yaml.md'), '---\nname: yaml\ntools:\n  - PowerShell\n---\ncorpo\n');
  for (const tipo of ['sworn-vazio', 'sworn-yaml']) {
    const s = JSON.parse(ponte.rodar('codex', 'portao-shell', doSub('codex-PreToolUse-Bash', tipo), o));
    assert.strictEqual(s.hookSpecificOutput.permissionDecision, 'deny', tipo);
    assert.ok(s.hookSpecificOutput.permissionDecisionReason.includes('mesma linha'), tipo);
  }
  assert.strictEqual(f.chamadas.length, 2);
});

test('ponte: Codex - o SessionStart da compactacao chega a abertura como compact, a cada vez (D786)', () => {
  const f = falso(() => 'releia o handoff');
  const e = fixture('codex-SessionStart-compact');
  assert.strictEqual(ponte.rodar('codex', 'abertura', e, { executar: f.executar }), 'releia o handoff');
  assert.strictEqual(ponte.rodar('codex', 'abertura', e, { executar: f.executar }), 'releia o handoff');
  assert.deepStrictEqual(f.chamadas.map((c) => c.entrada.source), ['compact', 'compact']);
});

test('ponte: OpenCode - o experimental.session.compacting roda a abertura de novo, como compact (D786)', () => {
  const f = falso((e) => 'abertura ' + e.source);
  const base = { input: { sessionID: 'oc-compacta-1' }, cwd: 'C:\\dev\\proj' };
  const abrir = (gancho) => ponte.rodar('opencode', 'abertura', Object.assign({ hook_event_name: gancho }, base),
    { executar: f.executar });
  assert.deepStrictEqual(JSON.parse(abrir('experimental.chat.system.transform')), { contexto: 'abertura startup' });
  assert.strictEqual(abrir('experimental.chat.system.transform'), '');
  assert.deepStrictEqual(JSON.parse(abrir('experimental.session.compacting')), { contexto: 'abertura compact' });
  assert.deepStrictEqual(JSON.parse(abrir('experimental.session.compacting')), { contexto: 'abertura compact' });
  assert.deepStrictEqual(f.chamadas.map((c) => c.entrada.hook_event_name), ['SessionStart', 'SessionStart',
    'SessionStart']);
});

test("ponte: OpenCode - a compactacao roda o antes-do-compact como PreCompact, antes da abertura (pendencia #27)", () => {
  const f = falso(() => "");
  const e = { hook_event_name: "experimental.session.compacting", input: { sessionID: "oc-compacta-2" }, cwd: "C:\\dev\\proj" };
  assert.deepStrictEqual(require("../scripts/lib/harness.js").eventosDoHarness("opencode", e), ["PreCompact", "SessionStart"]);
  ponte.rodar("opencode", "antes-do-compact", e, { executar: f.executar });
  assert.deepStrictEqual(f.chamadas.map((c) => [c.script, c.entrada.hook_event_name, c.entrada.session_id]),
    [["antes-do-compact.js", "PreCompact", "oc-compacta-2"]]);
});

test('ponte: OpenCode - deny vai ao plugin como {negar}', () => {
  const f = falso(negarSe('a.txt'));
  const e = Object.assign(fixture('opencode-tool.execute.before-edit'), { cwd: 'C:\\dev\\proj' });
  assert.deepStrictEqual(JSON.parse(ponte.rodar('opencode', 'portao-escopo', e, { executar: f.executar })),
    { negar: 'fora do escopo: C:\\dev\\proj\\a.txt' });
  assert.strictEqual(f.chamadas[0].entrada.cwd, 'C:\\dev\\proj');
});

// Pedido 6, Etapa 4: a casa do usuario entra por opcao; nada aqui le a pasta pessoal de verdade.
function casaFalsa() {
  return fs.mkdtempSync(path.join(TMP, 'casa-'));
}

test('ponte: OpenCode - sessao com caminho no id nao vira caminho de transcricao', () => {
  const f = falso();
  const idle = fixture('opencode-session.idle');
  idle.properties.sessionID = '../fora';
  ponte.rodar('opencode', 'portao-fecho', idle, { executar: f.executar, casa: casaFalsa() });
  assert.strictEqual(f.chamadas.length, 1);
  assert.ok(!f.chamadas[0].entrada.transcript_path, f.chamadas[0].entrada.transcript_path);
});

test('ponte: o Stop do OpenCode chega ao portao com a ultima resposta da transcricao', () => {
  const casa = casaFalsa();
  const f = falso();
  const pasta = path.join(casa, '.local', 'share', 'opencode');
  fs.mkdirSync(pasta, { recursive: true });
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(path.join(pasta, 'opencode.db'));
  db.exec('create table message (id text, session_id text, time_created integer, data text); ' +
    'create table part (id text, message_id text, session_id text, time_created integer, data text)');
  db.prepare('insert into message values (?, ?, ?, ?)').run('msg_1', 'ses_ultima1', 1,
    JSON.stringify({ role: 'assistant' }));
  db.prepare('insert into part values (?, ?, ?, ?, ?)').run('prt_1', 'msg_1', 'ses_ultima1', 2,
    JSON.stringify({ type: 'text', text: 'resposta do opencode' }));
  db.close();
  const idle = fixture('opencode-session.idle');
  idle.properties.sessionID = 'ses_ultima1';
  ponte.rodar('opencode', 'portao-fecho', idle, { executar: f.executar, casa: casa });

  assert.deepStrictEqual(f.chamadas.map((c) => c.entrada.last_assistant_message),
    ['resposta do opencode']);
  assert.strictEqual(f.chamadas[0].entrada.transcript_path, path.join(pasta, 'opencode.db') + '#ses_ultima1');
});

test('ponte: o OpenCode com XDG_DATA_HOME guarda a transcricao la; o valor relativo nao vale', () => {
  const casa = casaFalsa();
  const caminho = (dados) => {
    const f = falso();
    const idle = fixture('opencode-session.idle');
    idle.properties.sessionID = 'ses_xdg1';
    ponte.rodar('opencode', 'portao-fecho', idle, { executar: f.executar, casa: casa, dados: dados });
    return f.chamadas[0].entrada.transcript_path;
  };
  const banco = (raiz) => path.join(raiz, 'opencode', 'opencode.db') + '#ses_xdg1';
  const padrao = banco(path.join(casa, '.local', 'share'));
  assert.strictEqual(caminho(path.join(casa, 'dados')), banco(path.join(casa, 'dados')));
  const antes = process.env.XDG_DATA_HOME;
  process.env.XDG_DATA_HOME = path.join(casa, 'do-ambiente'); // com a casa do teste, o ambiente nao entra
  try { for (const v of [undefined, '', 'dados']) assert.strictEqual(caminho(v), padrao, String(v)); } finally {
    if (antes === undefined) delete process.env.XDG_DATA_HOME; else process.env.XDG_DATA_HOME = antes;
  }
});

test('ponte: sem a casa do teste, vale o XDG_DATA_HOME do ambiente', () => {
  const dados = path.join(casaFalsa(), 'dados');
  const idle = fixture('opencode-session.idle');
  idle.properties.sessionID = 'ses_xdg2';
  const f = falso();
  const antes = process.env.XDG_DATA_HOME;
  process.env.XDG_DATA_HOME = dados;
  try { ponte.rodar('opencode', 'portao-fecho', idle, { executar: f.executar }); } finally {
    if (antes === undefined) delete process.env.XDG_DATA_HOME; else process.env.XDG_DATA_HOME = antes;
  }
  assert.strictEqual(f.chamadas[0].entrada.transcript_path, path.join(dados, 'opencode', 'opencode.db') + '#ses_xdg2');
});

test('ponte: o caminho e a ultima resposta que o Codex ja manda ficam como vieram', () => {
  const f = falso();
  const e = fixture('codex-Stop');
  ponte.rodar('codex', 'portao-fecho', e, { executar: f.executar, casa: casaFalsa() });
  // Sem caminho, a ponte nao inventa um: e o Codex quem o manda.
  ponte.rodar('codex', 'portao-fecho', Object.assign(fixture('codex-Stop'), { transcript_path: '' }),
    { executar: f.executar, casa: casaFalsa() });
  assert.deepStrictEqual(f.chamadas.map((c) => c.entrada.last_assistant_message),
    [e.last_assistant_message, e.last_assistant_message]);
  assert.deepStrictEqual(f.chamadas.map((c) => c.entrada.transcript_path), [e.transcript_path, '']);
});

test('ponte: sem leitor da transcricao no Node, a abertura do OpenCode diz que a cobranca nao roda', () => {
  // R1 s285 (microcopy): o aviso diz o que fazer.
  const aviso = /teste vermelho nao roda aqui\. Para liga-la, atualize o Node para o 22\.13, o 23\.4 ou mais novo\./;
  const f = falso(() => 'sworn - regras');
  const criada = (id) => {
    const c = fixture('opencode-experimental.chat.system.transform');
    c.input.sessionID = id;
    return c;
  };
  const abrir = (id, legivel) => JSON.parse(ponte.rodar('opencode', 'abertura', criada(id),
    { executar: f.executar, casa: casaFalsa(), legivel: () => legivel })).contexto;
  const sem = abrir('ses_semleitor1', false);
  assert.match(sem, aviso);
  assert.match(sem, /^sworn - regras/);
  assert.doesNotMatch(abrir('ses_semleitor2', true), aviso);
  // So a abertura: o aviso nao se repete em cada portao.
  const g = falso(() => '');
  const prompt = fixture('opencode-chat.message');
  prompt.input.sessionID = 'ses_semleitor1';
  assert.strictEqual(ponte.rodar('opencode', 'abrir-turno', prompt,
    { executar: g.executar, casa: casaFalsa(), legivel: () => false }), '');
  assert.strictEqual(g.chamadas.length, 1);
  // Nem em outro script da abertura do harness.
  const raiz = '${CLAUDE_PLUGIN_ROOT}/scripts/';
  const ganchos = { SessionStart: [{ hooks: [{ args: [raiz + 'abertura.js'] }, { args: [raiz + 'outro.js'] }] }] };
  assert.strictEqual(ponte.rodar('opencode', 'outro', criada('ses_semleitor1'),
    { executar: g.executar, casa: casaFalsa(), legivel: () => false, ganchos: ganchos }), '');
  assert.strictEqual(g.chamadas.length, 2);
});

test('ponte: H6a, o portao roda com SWORN_PONTE (o recibo-da-prova.js nao troca a saida fora do Claude Code)', (t) => {
  const ambiente = path.join(TMP, 'ambiente.js');
  fs.writeFileSync(ambiente, "process.stdin.resume(); process.stdin.on('end', () => " +
    "{ process.stdout.write(String(process.env.SWORN_PONTE)); });\n");
  // o pai com outro valor: o '1' so sai se a ponte o puser, nao por heranca do ambiente de quem roda o teste
  const antes = process.env.SWORN_PONTE;
  process.env.SWORN_PONTE = '0';
  t.after(() => { if (antes === undefined) delete process.env.SWORN_PONTE; else process.env.SWORN_PONTE = antes; });
  assert.strictEqual(ponte.executar(ambiente, { cwd: TMP, hook_event_name: 'PostToolUse' }, 10), '1');
});

test('ponte: portao que nao rodou (timeout, spawn negado) libera e diz no stderr', () => {
  const erro = (codigo) => ({ error: Object.assign(new Error('falhou'), { code: codigo }), stdout: null });
  const entrada = { cwd: TMP, hook_event_name: 'PreToolUse' };
  const portao = (nome) => path.join(TMP, nome + '.js');
  const ditos = [];
  let vezes = 0;
  const escrever = process.stderr.write;
  process.stderr.write = (t) => { ditos.push(String(t)); return true; };
  try {
    // null, e nao '': quem chama distingue do portao que rodou calado.
    assert.strictEqual(ponte.executar(portao('estourou'), entrada, 10, () => erro('ETIMEDOUT')), null);
    // O spawn negado nao tenta de outro jeito (D1025: o desvio por arquivo era de um harness que saiu).
    assert.strictEqual(ponte.executar(portao('negado'), entrada, 10, () => { vezes++; return erro('EPERM'); }), null);
    // O que rodou nao ganha aviso.
    assert.strictEqual(ponte.executar(portao('rodou'), entrada, 10, () => ({ status: 0, stdout: 'ok' })), 'ok');
  } finally {
    process.stderr.write = escrever;
  }
  assert.strictEqual(vezes, 1);
  assert.deepStrictEqual(ditos, [
    'sworn: o portao estourou nao rodou (ETIMEDOUT) e o gancho seguiu sem ele.\n',
    'sworn: o portao negado nao rodou (EPERM) e o gancho seguiu sem ele.\n']);
});

test('ponte: a abertura que nao rodou (tempo esgotado) tenta de novo uma vez; a que rodou, ainda que calada, nao repete', () => {
  const abrir = (sessao, saidas) => {
    const e = fixture('opencode-experimental.chat.system.transform');
    e.input = Object.assign({}, e.input, { sessionID: sessao });
    let vezes = 0;
    const executar = () => saidas[vezes++];
    const ditos = [0, 1, 2, 3].map(() => ponte.rodar('opencode', 'abertura', e, { executar, legivel: () => true }));
    return { vezes, ditos };
  };
  const falhou = abrir('ses_abre1', [null, 'regras do projeto']);
  assert.strictEqual(falhou.vezes, 2);
  assert.match(falhou.ditos[1], /regras do projeto/);
  assert.strictEqual(abrir('ses_abre2', [null, null, 'x']).vezes, 2, 'duas falhas: para, para nao atrasar cada mensagem');
  assert.strictEqual(abrir('ses_abre3', ['', 'x']).vezes, 1);
});

test('ponte: o despacho do Codex sem tool_input nao perde a negacao do portao', () => {
  const e = { hook_event_name: 'PreToolUse', session_id: 'sem-input', cwd: TMP, tool_name: 'spawn_agent' };
  const nega = JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny',
    permissionDecisionReason: 'proibido' } });
  const r = JSON.parse(ponte.rodar('codex', 'ganchos-do-agente', e, { executar: () => nega }));
  assert.strictEqual(r.hookSpecificOutput.permissionDecision, 'deny');
  assert.strictEqual(ponte.rodar('codex', 'ganchos-do-agente', e, { executar: () => '' }), '');
});

// Ponta a ponta: o processo de verdade, com o portao de verdade, sem mudar nada no portao.
function chamarPonte(args, entrada) {
  return comum.nodeSync(process.execPath, [PONTE].concat(args), {
    input: typeof entrada === 'string' ? entrada : JSON.stringify(entrada),
    encoding: 'utf8',
    env: Object.assign({}, process.env, { SWORN_TMP: TMP })
  });
}

test('ponte (processo): o portao destrutivo de hoje (dentro do portao-shell) nega pelo Codex; o do harness que saiu passa', () => {
  const proj = fs.mkdtempSync(path.join(TMP, 'proj-'));
  const c = fixture('codex-PreToolUse-Bash');
  c.cwd = proj;
  c.tool_input.command = 'git reset --hard';
  const r = chamarPonte(['codex', 'portao-shell'], c);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, 'deny');
  // D1025: o gancho que ficou gravado no projeto de quem usava um dos tres nao roda portao nenhum, e nao quebra a sessao.
  for (const h of ['qwen', 'agy', 'dsh']) {
    const saiu = chamarPonte([h, 'portao-shell'], c);
    assert.deepStrictEqual([saiu.status, saiu.stdout], [0, ''], h + ': ' + saiu.stderr);
  }
});

test('ponte (processo): fora dos portoes que protegem, a falha libera - entrada torta ou argumento faltando sai 0 sem saida', () => {
  // #84: nos portoes que protegem a entrada torta passou a negar (test/entrada-ilegivel.test.js); aqui, um que avisa
  for (const [args, entrada] of [[['codex', 'portao-decisao'], '{torto'], [[], '{}'], [['codex'], '{}']]) {
    const r = chamarPonte(args, entrada);
    assert.deepStrictEqual([r.status, r.stdout], [0, ''], JSON.stringify(args) + ': ' + r.stderr);
  }
});

test('ponte (processo): ler o SKILL.md do playbook pelo OpenCode carrega o manual no estado da sessao', () => {
  // Fora do Claude Code nao ha ferramenta Skill: sem esta conversao o portao do manual AAA negaria toda edicao AAA.
  const proj = fs.mkdtempSync(path.join(TMP, 'proj-skill-'));
  const ler = (id, arquivo) => {
    const e = fixture('opencode-tool.execute.after-read');
    e.input.sessionID = id;
    e.cwd = proj;
    e.input.args = { filePath: arquivo };
    const r = chamarPonte(['opencode', 'marcar-trabalho'], e);
    assert.strictEqual(r.status, 0, r.stderr);
    return estado.ler(id);
  };
  const lido = ler('oc-skill-lida', path.join(RAIZ, 'skills', 'playbook', 'SKILL.md'));
  assert.strictEqual(lido.manualCarregado, true, JSON.stringify(lido));
  // a leitura de outro arquivo nao carrega nada
  const outro = ler('oc-skill-outra', path.join(RAIZ, 'skills', 'playbook', 'references', 'x.md'));
  assert.notStrictEqual(outro.manualCarregado, true, JSON.stringify(outro));
});

// #63 (D1030): no plugin do OpenCode a ponte roda no Bun, e o node era chamado so pelo nome. No Windows o processo
// novo procura o programa primeiro na pasta atual, que e a do projeto: um node.exe posto ali rodava no lugar.
test('#63: fora do node, a ponte chama o node pelo caminho inteiro do PATH, nunca pelo nome no Windows', (t) => {
  const nome = process.platform === 'win32' ? 'node.exe' : 'node';
  const bin = path.join(TMP, 'bin63');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, nome), '', { mode: 0o755 });
  const caminhos = ['', '.', 'rel', path.join(TMP, 'nada63'), bin].join(path.delimiter);
  // o proprio node segue valendo pelo execPath
  assert.strictEqual(ponte.nodeDaPonte(process.execPath, '', process.platform), process.execPath);
  for (const outro of [path.join(TMP, 'bun.exe'), path.join(TMP, 'opencode'), path.join(TMP, 'node-falso.exe')]) {
    assert.strictEqual(ponte.nodeDaPonte(outro, caminhos, process.platform), path.join(bin, nome), outro);
  }
  // so entradas relativas (a pasta do projeto entre elas): nao ha node, em sistema nenhum. Fora do Windows o nome solto
  // tambem olharia a pasta atual quando o PATH traz `.` ou um item vazio.
  const antes = process.cwd();
  process.chdir(bin);
  try {
    assert.strictEqual(ponte.nodeDaPonte(path.join(TMP, 'bun.exe'), ['.', '', 'bin63'].join(path.delimiter), 'win32'), null);
    assert.strictEqual(ponte.nodeDaPonte(path.join(TMP, 'bun'), ['.', ''].join(path.delimiter), 'linux'), null);
    assert.strictEqual(ponte.nodeDaPonte(path.join(TMP, 'bun.exe'), undefined, 'win32'), null);
  } finally { process.chdir(antes); }
  if (process.platform === 'win32') {
    assert.strictEqual(ponte.nodeDaPonte(path.join(TMP, 'bun.exe'), '"' + bin + '"', 'win32'), path.join(bin, nome),
      'o PATH do Windows aceita a pasta entre aspas');
  }
  // a pasta chamada node (ou node.exe) nao e o programa: a busca segue para a proxima entrada, ou nao acha
  const pastaFalsa = path.join(TMP, 'falso63');
  fs.mkdirSync(path.join(pastaFalsa, nome), { recursive: true });
  assert.strictEqual(ponte.acharNode(pastaFalsa, process.platform), null, 'a pasta chamada ' + nome + ' valeu como o node');
  assert.strictEqual(ponte.acharNode([pastaFalsa, bin].join(path.delimiter), process.platform), path.join(bin, nome));
  // sem node achado, o portao nao roda e a ponte diz: nada e chamado pelo nome
  let chamou = 0;
  const erros = [];
  t.mock.method(process.stderr, 'write', (s) => { erros.push(String(s)); return true; });
  const saida = ponte.executar(path.join(TMP, 'portao-x.js'), { cwd: TMP }, 10, () => { chamou++; return { stdout: 'x' }; }, 'opencode', null);
  t.mock.restoreAll();
  assert.strictEqual(saida, null);
  assert.strictEqual(chamou, 0, 'chamou o node sem caminho');
  assert.ok(erros.some((e) => /portao-x/.test(e) && /node/.test(e) && /PATH/.test(e)), erros.join(''));
  // com o caminho, e ele o programa chamado
  let programa = null;
  ponte.executar(path.join(TMP, 'portao-x.js'), { cwd: TMP }, 10, (p) => { programa = p; return { stdout: '' }; }, 'opencode', path.join(bin, nome));
  assert.strictEqual(programa, path.join(bin, nome));
  ponte.executar(path.join(TMP, 'portao-x.js'), { cwd: TMP }, 10, (p) => { programa = p; return { stdout: '' }; });
  assert.ok(path.isAbsolute(programa), 'o padrao e caminho inteiro: ' + programa);
});

// #63, revisao cega (ronda 2): fora do Windows o arquivo chamado node sem permissao de execucao nao e o programa, e a
// busca segue para a proxima pasta do PATH, como a do shell. No Windows a permissao de execucao nao existe: nao se confere.
test('#63: fora do Windows o node sem permissao de execucao nao vale; no Windows a permissao nao se confere', (t) => {
  const semX = path.join(TMP, 'bin63-sem-x');
  const comX = path.join(TMP, 'bin63-com-x');
  for (const pasta of [semX, comX]) {
    fs.mkdirSync(pasta, { recursive: true });
    for (const nome of ['node', 'node.exe']) fs.writeFileSync(path.join(pasta, nome), '');
  }
  const vistos = [];
  t.mock.method(fs, 'accessSync', (p, modo) => {
    vistos.push([p, modo]);
    if (String(p).indexOf('bin63-sem-x') !== -1) throw Object.assign(new Error('EACCES'), { code: 'EACCES' });
  });
  try {
    assert.strictEqual(ponte.acharNode([semX, comX].join(path.delimiter), 'linux'), path.join(comX, 'node'));
    assert.strictEqual(ponte.acharNode(semX, 'linux'), null, 'o node sem permissao de execucao valeu');
    assert.deepStrictEqual(vistos[0], [path.join(semX, 'node'), fs.constants.X_OK]);
    vistos.length = 0;
    assert.strictEqual(ponte.acharNode([semX, comX].join(path.delimiter), 'win32'), path.join(semX, 'node.exe'));
    assert.deepStrictEqual(vistos, [], 'no Windows a permissao de execucao nao se confere');
  } finally { t.mock.restoreAll(); }
});

// #61 (D1030): o portao que saiu com codigo diferente de 0 sem dizer nada quebrou antes de responder. Valia como "rodou
// calado": a abertura que quebrava assim era dada por feita e nao ganhava a segunda chance.
test('#61 ponte: o portao que sai com codigo diferente de 0 e sem resposta nao rodou; com resposta, vale a resposta', (t) => {
  const ditos = [];
  t.mock.method(process.stderr, 'write', (s) => { ditos.push(String(s)); return true; });
  const saiu = (status, stdout) => () => ({ status: status, stdout: stdout, stderr: '' });
  assert.strictEqual(ponte.executar('abertura.js', {}, 1, saiu(1, '')), null);
  assert.strictEqual(ditos.length, 1);
  assert.ok(/abertura/.test(ditos[0]) && /codigo 1/.test(ditos[0]), ditos[0]);
  assert.strictEqual(ponte.executar('abertura.js', {}, 1, saiu(0, '')), '', 'o portao que rodou calado segue valendo');
  const nega = '{"hookSpecificOutput":{"permissionDecision":"deny"}}';
  assert.strictEqual(ponte.executar('portao-escopo.js', {}, 1, saiu(2, nega)), nega);
  assert.strictEqual(ponte.executar('x.js', {}, 1, saiu(null, '')), '', 'sem codigo (o falso do teste) nao e falha');
  assert.strictEqual(ditos.length, 1);
  // morto por sinal (sem codigo, sem erro do spawn) e sem resposta: tambem nao rodou, e fica dito
  const morto = (stdout) => () => ({ status: null, signal: 'SIGKILL', stdout: stdout, stderr: '' });
  assert.strictEqual(ponte.executar('abertura.js', {}, 1, morto('')), null);
  assert.strictEqual(ditos.length, 2);
  assert.ok(/abertura/.test(ditos[1]) && /SIGKILL/.test(ditos[1]) && !/codigo null/.test(ditos[1]), ditos[1]);
  assert.strictEqual(ponte.executar('portao-escopo.js', {}, 1, morto(nega)), nega, 'com resposta, vale a resposta');
  assert.strictEqual(ditos.length, 2);
});
