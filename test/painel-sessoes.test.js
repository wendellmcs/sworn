'use strict';
// Painel, fase 4, P2: as sessoes que o painel abre pelo Agent SDK. Um SDK falso faz o papel do Claude Agent SDK (as
// formas das mensagens sao as que a sonda P0 gravou com o SDK 0.3.337), e o estado e o da tela, de verdade.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const E = require('../painel/prototipo/estado.js');
const { criarSessoes, pastaConfiada, confiadaNoTerminal, LIMITE_DO_TEXTO_INICIAL, TETO_DE_SESSOES } =
  require('../scripts/lib/painel-sessoes.js');
const { sdkFalso } = require('./lib/sdk-falso.js');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'painel-sessoes-'));
test.after(function () { fs.rmSync(TMP, { recursive: true, force: true }); });
// Com espaco e acento: o caminho do dono no Windows costuma ter os dois.
const PASTA = path.join(TMP, 'meu projeto ção');
fs.mkdirSync(PASTA);
const OUTRA = path.join(TMP, 'outra');
fs.mkdirSync(OUTRA);
const ARQUIVO = path.join(TMP, 'nota.txt');
fs.writeFileSync(ARQUIVO, 'x');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ID_DO_PEDIDO = /^[0-9a-f]{32}$/;

function montar(o) {
  const op = o || {};
  const st = E.criar({ maquinas: [{ id: 'local', nome: 'Esta máquina', conexao: 'online' }], projetos: [], sessoes: [] },
    Date.now());
  const eventos = [];
  const sdk = op.sdk || sdkFalso();
  const sessoes = criarSessoes({
    sdk,
    binario: op.binario,
    env: op.env || { PATH: '/bin', OUTRA: 'sim' },
    aplicar: function (ev) { eventos.push(ev); return E.aplicar(st, ev, Date.now()); },
    ler: function (id) { return E.sessao(st, id); },
    confiada: op.confiada || function () { return true; },
  });
  return { st, eventos, sdk, sessoes, mesa: function (id) { return E.sessao(st, id); } };
}

function tique() { return new Promise(function (r) { setImmediate(r); }); }
async function ate(cond) {
  for (let i = 0; i < 100 && !cond(); i++) await tique();
  assert.ok(cond(), 'a condicao esperada nao chegou');
}
function falas(mesa) { return mesa.conversa.map(function (f) { return f.quem + ': ' + f.texto; }); }

const init = function (id) { return { type: 'system', subtype: 'init', session_id: id, model: 'claude-haiku-4-5', cwd: PASTA }; };
const uso = function (idUso, nome, input) {
  return { type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'tool_use', id: idUso, name: nome, input }] } };
};
const resultado = function (idUso, r, pai) {
  return { type: 'user', parent_tool_use_id: pai || null,
    message: { content: [{ type: 'tool_result', tool_use_id: idUso, content: 'ok' }] }, tool_use_result: r };
};
const fimDoTurno = function (texto, custo) {
  return { type: 'result', subtype: 'success', is_error: false, result: texto, total_cost_usd: custo };
};
const PERGUNTA = { questions: [{ question: 'Qual banco?', header: 'Banco', multiSelect: false,
  options: [{ label: 'Postgres', description: 'a' }, { label: 'SQLite', description: 'b' }] }] };
const VARIAS = { questions: [{ question: 'Quais testes?', header: 'Testes', multiSelect: true,
  options: [{ label: 'unidade' }, { label: 'tela' }, { label: 'carga' }] }] };
const DUAS_PARTES = { questions: [PERGUNTA.questions[0], { question: 'Qual porta?', header: 'Porta', multiSelect: false,
  options: [{ label: '80' }, { label: '8080' }] }] };
function pedir(s, nome, input) {
  return s.options.canUseTool(nome, input, { signal: new AbortController().signal, toolUseID: 'u-' + nome });
}

// ---------------------------------------------------------------- abrir

test('abrir: a mesa nasce com origem painel antes de o CLI subir, e o SDK recebe as opcoes da sessao', async function () {
  let mesaNaHora = null;
  const h = montar({ binario: 'C:/claude/claude.exe' });
  const st = h.st;
  h.sdk.query = (function (q) {
    return function (pedido) { mesaNaHora = E.sessao(st, pedido.options.sessionId); return q.call(this, pedido); };
  })(h.sdk.query);
  const r = h.sessoes.abrir({ pasta: PASTA, texto: '  Arrume o login\nsegunda linha  ' });
  assert.match(r.id, UUID);
  assert.ok(mesaNaHora, 'a mesa ja existia quando o query foi chamado');
  assert.strictEqual(mesaNaHora.origem, 'painel');
  const s = h.sdk.consultas[0];
  assert.strictEqual(s.options.cwd, PASTA);
  assert.strictEqual(s.options.sessionId, r.id);
  assert.strictEqual(s.options.permissionMode, 'default');
  assert.deepStrictEqual(s.options.settingSources, ['user', 'project', 'local']);
  assert.strictEqual(s.options.env.SWORN_PAINEL_SESSAO, r.id, 'a marca e o id da sessao');
  assert.strictEqual(s.options.env.OUTRA, 'sim');
  assert.strictEqual(s.options.pathToClaudeCodeExecutable, 'C:/claude/claude.exe');
  assert.strictEqual(typeof s.options.canUseTool, 'function');
  await ate(function () { return s.recebidas.length === 1; });
  assert.strictEqual(s.recebidas[0], 'Arrume o login\nsegunda linha');
  const m = h.mesa(r.id);
  assert.strictEqual(m.origem, 'painel');
  assert.strictEqual(m.maquina, 'local');
  assert.strictEqual(m.projeto, PASTA.replace(/\\/g, '/'));
  assert.strictEqual(m.nome, 'Arrume o login');
  assert.strictEqual(m.estado, 'trabalhando');
  assert.deepStrictEqual(falas(m), ['dono: Arrume o login\nsegunda linha']);
  assert.strictEqual(h.sessoes.quantasAbertas(), 1);
});

test('abrir: sem binario, o SDK escolhe o dele (a opcao nem vai)', function () {
  const h = montar();
  h.sessoes.abrir({ pasta: PASTA, texto: 'oi' });
  assert.ok(!('pathToClaudeCodeExecutable' in h.sdk.consultas[0].options));
});

test('abrir: cada entrada invalida recusa com a sua frase, sem mesa e sem sessao', function () {
  const casos = [
    [{ pasta: 'projeto', texto: 'oi' }, 'pasta-relativa', 'Use o caminho completo da pasta (por exemplo C:/Projetos/app)'],
    [{ pasta: path.join(TMP, 'nao-ha'), texto: 'oi' }, 'pasta-inexistente',
      'A pasta ' + path.join(TMP, 'nao-ha') + ' não existe. Crie-a antes de abrir a sessão'],
    [{ pasta: ARQUIVO, texto: 'oi' }, 'pasta-arquivo', ARQUIVO + ' é um arquivo, não uma pasta. Use a pasta que o contém'],
    // Debaixo de um arquivo: ENOTDIR no Linux e no macOS, ENOENT no Windows; os dois dizem que a pasta nao existe.
    [{ pasta: path.join(ARQUIVO, 'sub'), texto: 'oi' }, 'pasta-inexistente',
      'A pasta ' + path.join(ARQUIVO, 'sub') + ' não existe. Crie-a antes de abrir a sessão'],
    [{ pasta: 42, texto: 'oi' }, 'pasta-relativa', 'Use o caminho completo da pasta (por exemplo C:/Projetos/app)'],
    [{ pasta: null, texto: 'oi' }, 'pasta-relativa', 'Use o caminho completo da pasta (por exemplo C:/Projetos/app)'],
    [{ pasta: '', texto: 'oi' }, 'pasta-relativa', 'Use o caminho completo da pasta (por exemplo C:/Projetos/app)'],
    [{ texto: 'oi' }, 'pasta-relativa', 'Use o caminho completo da pasta (por exemplo C:/Projetos/app)'],
    [null, 'pasta-relativa', 'Use o caminho completo da pasta (por exemplo C:/Projetos/app)'],
    [{ pasta: PASTA, texto: '   \n ' }, 'texto-vazio', 'Escreva a primeira mensagem da sessão'],
    [{ pasta: PASTA }, 'texto-vazio', 'Escreva a primeira mensagem da sessão'],
    [{ pasta: PASTA, texto: null }, 'texto-vazio', 'Escreva a primeira mensagem da sessão'],
    [{ pasta: PASTA, texto: 'a'.repeat(LIMITE_DO_TEXTO_INICIAL + 1) }, 'texto-longo',
      `A primeira mensagem tem ${LIMITE_DO_TEXTO_INICIAL + 1} caracteres, e o limite é ${LIMITE_DO_TEXTO_INICIAL}. Encurte-a`],
  ];
  for (const [entrada, recusa, motivo] of casos) {
    const h = montar();
    assert.deepStrictEqual(h.sessoes.abrir(entrada), { recusa, motivo }, String(JSON.stringify(entrada)).slice(0, 80));
    assert.strictEqual(h.sdk.consultas.length, 0);
    assert.strictEqual(h.eventos.length, 0);
    assert.strictEqual(h.sessoes.quantasAbertas(), 0);
  }
  assert.strictEqual(LIMITE_DO_TEXTO_INICIAL, 4000);
  const h = montar();
  assert.match(h.sessoes.abrir({ pasta: PASTA, texto: 'a'.repeat(4000) }).id, UUID);
});

test('abrir: a pasta que o dono nao confiou no terminal recusa e diz como confiar', function () {
  let perguntada = null;
  const h = montar({ confiada: function (p) { perguntada = p; return false; } });
  assert.deepStrictEqual(h.sessoes.abrir({ pasta: PASTA, texto: 'oi' }), { recusa: 'pasta-nao-confiada',
    motivo: 'Esta pasta ainda não foi aberta no Claude Code do terminal. Abra-a lá uma vez, aceite a confiança, e tente de novo.' });
  assert.strictEqual(perguntada, PASTA);
  assert.strictEqual(h.sdk.consultas.length, 0);
});

test('abrir: o `..` do caminho e resolvido antes da confianca, e o cwd do SDK e a pasta resolvida', function () {
  const perguntadas = [];
  const h = montar({ confiada: function (p) { perguntadas.push(p); return true; } });
  const torta = PASTA + path.sep + '..' + path.sep + 'outra';
  assert.match(h.sessoes.abrir({ pasta: torta, texto: 'oi' }).id, UUID);
  assert.deepStrictEqual(perguntadas, [OUTRA]);
  assert.strictEqual(h.sdk.consultas[0].options.cwd, OUTRA);
});

test('pastaConfiada: a pasta ou uma acima dela com a confianca aceita, com barra e caixa do Windows', function () {
  const dados = { projects: {
    'C:\\dev\\dono\\Projetos\\app': { hasTrustDialogAccepted: true },
    'c:/dev/dono/Outra': { hasTrustDialogAccepted: true },
    'C:/dev/dono/Negada': { hasTrustDialogAccepted: false },
    'C:/dev/dono/Sem': {},
    'C:/dev/dono/Texto': { hasTrustDialogAccepted: 'true' },
  } };
  assert.strictEqual(pastaConfiada('C:/dev/dono/Texto', dados, 'win32'), false);
  assert.strictEqual(pastaConfiada('C:/dev/dono/Projetos/app', dados, 'win32'), true);
  assert.strictEqual(pastaConfiada('c:\\dev\\DONO\\projetos\\app\\', dados, 'win32'), true);
  assert.strictEqual(pastaConfiada('C:\\dev\\dono\\Outra\\sub\\pasta', dados, 'win32'), true);
  assert.strictEqual(pastaConfiada('C:/dev/dono/Projetos', dados, 'win32'), false);
  assert.strictEqual(pastaConfiada('C:/dev/dono/Projetos/app-2', dados, 'win32'), false);
  assert.strictEqual(pastaConfiada('C:/dev/dono/Negada', dados, 'win32'), false);
  assert.strictEqual(pastaConfiada('C:/dev/dono/Sem', dados, 'win32'), false);
  // O `..` sai antes de comparar: subir da pasta confiada nao herda a confianca dela.
  assert.strictEqual(pastaConfiada('C:/dev/dono/Projetos/app/../../Windows', dados, 'win32'), false);
  assert.strictEqual(pastaConfiada('C:\\dev\\dono\\Projetos\\app\\..\\app-2', dados, 'win32'), false);
  assert.strictEqual(pastaConfiada('C:/dev/dono/Projetos/app/src/../lib/./x', dados, 'win32'), true);
  assert.strictEqual(pastaConfiada('C:/dev/dono/Projetos/app', null, 'win32'), false);
  assert.strictEqual(pastaConfiada('C:/dev/dono/Projetos/app', { projects: 'x' }, 'win32'), false);
  const unix = { projects: { '/srv/dono/app': { hasTrustDialogAccepted: true } } };
  assert.strictEqual(pastaConfiada('/srv/dono/app/src', unix, 'linux'), true);
  assert.strictEqual(pastaConfiada('/srv/DONO/app', unix, 'linux'), false);
});

test('confiadaNoTerminal: le o .claude.json da CLAUDE_CONFIG_DIR quando ela vem, e o ilegivel nao confia', function () {
  const cfg = path.join(TMP, 'cfg');
  fs.mkdirSync(cfg);
  const env = { CLAUDE_CONFIG_DIR: cfg };
  assert.strictEqual(confiadaNoTerminal(PASTA, env), false);
  fs.writeFileSync(path.join(cfg, '.claude.json'), '{ quebrado');
  assert.strictEqual(confiadaNoTerminal(PASTA, env), false);
  fs.writeFileSync(path.join(cfg, '.claude.json'), JSON.stringify({ projects: { [TMP]: { hasTrustDialogAccepted: true } } }));
  assert.strictEqual(confiadaNoTerminal(PASTA, env), true);
  assert.strictEqual(confiadaNoTerminal(path.join(os.tmpdir(), 'outra-coisa'), env), false);
  // A CLAUDE_CONFIG_DIR vazia conta como ausente: vale a pasta pessoal, nunca a pasta atual. A pasta do caso fica
  // na raiz do disco, fora da pasta pessoal, para o .claude.json de quem roda nao confiar nela por um ancestral.
  const soNaAtual = path.join(path.parse(os.tmpdir()).root, 'sworn-teste-' + process.pid + '-' + Date.now(), 'app');
  let pessoalConfia = false;
  try {
    pessoalConfia = pastaConfiada(soNaAtual, JSON.parse(fs.readFileSync(path.join(os.homedir(), '.claude.json'), 'utf8')));
  } catch (e) { /* sem .claude.json pessoal legivel: nao confia */ }
  assert.strictEqual(pessoalConfia, false, 'o .claude.json pessoal confia na raiz do disco; o caso nao separa as duas leituras');
  fs.writeFileSync(path.join(cfg, '.claude.json'), JSON.stringify({ projects: { [soNaAtual]: { hasTrustDialogAccepted: true } } }));
  assert.strictEqual(confiadaNoTerminal(soNaAtual, env), true);
  const antes = process.cwd();
  process.chdir(cfg);
  try { assert.strictEqual(confiadaNoTerminal(soNaAtual, { CLAUDE_CONFIG_DIR: '' }), false); } finally { process.chdir(antes); }
});

// ---------------------------------------------------------------- traduzir

test('traduzir: o init da o modelo, a edicao vira arquivo na mesa e o result vira a fala e o custo', async function () {
  const h = montar();
  const { id } = h.sessoes.abrir({ pasta: PASTA, texto: 'crie a.txt e mude b.txt' });
  const s = h.sdk.consultas[0];
  s.emitir(init(id));
  s.emitir(uso('t1', 'Write', { file_path: path.join(PASTA, 'a.txt'), content: 'um\ndois\n' }));
  s.emitir(resultado('t1', { type: 'create', filePath: path.join(PASTA, 'a.txt'), content: 'um\ndois\n',
    structuredPatch: [], originalFile: null, userModified: false }));
  s.emitir(uso('t2', 'Edit', { file_path: path.join(PASTA, 'b.txt'), old_string: 'x', new_string: 'y' }));
  s.emitir(resultado('t2', { filePath: path.join(PASTA, 'b.txt'), oldString: 'x', newString: 'y', originalFile: 'x\n',
    structuredPatch: [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: ['-x', '+y'] }], userModified: false,
    replaceAll: false }));
  // A ferramenta de um subagente (parent_tool_use_id) e o resultado sem tool_use conhecido nao viram arquivo.
  s.emitir(resultado('t9', { type: 'create', filePath: path.join(PASTA, 'c.txt'), content: 'z\n', structuredPatch: [] }));
  s.emitir(uso('t3', 'Write', { file_path: path.join(PASTA, 'd.txt'), content: 'w\n' }));
  s.emitir(resultado('t3', { type: 'create', filePath: path.join(PASTA, 'd.txt'), content: 'w\n', structuredPatch: [] }, 'pai'));
  // A ferramenta negada volta como tool_result com is_error: o arquivo nao mudou e nao entra na mesa.
  s.emitir(uso('t4', 'Write', { file_path: path.join(PASTA, 'e.txt'), content: 'q\n' }));
  s.emitir({ type: 'user', parent_tool_use_id: null, tool_use_result: 'Error: negado',
    message: { content: [{ type: 'tool_result', tool_use_id: 't4', is_error: true, content: 'negado' }] } });
  s.emitir(fimDoTurno('Pronto: criei a.txt.', 0.0123));
  await ate(function () { return h.mesa(id).estado === 'parada'; });
  const m = h.mesa(id);
  assert.strictEqual(m.modelo, 'claude-haiku-4-5');
  assert.deepStrictEqual(m.arquivos.map(function (a) { return [a.caminho, a.mais, a.menos]; }),
    [['a.txt', 2, 0], ['b.txt', 1, 1]]);
  assert.strictEqual(m.custoUsd, 0.0123);
  assert.deepStrictEqual(falas(m).slice(-1), ['agente: Pronto: criei a.txt.']);
});

test('traduzir: o resultado repetido, o uso de subagente e dois resultados numa mensagem nao inventam linhas', async function () {
  const h = montar();
  const { id } = h.sessoes.abrir({ pasta: PASTA, texto: 'oi' });
  const s = h.sdk.consultas[0];
  const criaA = { type: 'create', filePath: path.join(PASTA, 'a.txt'), content: 'um\ndois\n', structuredPatch: [] };
  s.emitir(uso('t1', 'Write', { file_path: path.join(PASTA, 'a.txt'), content: 'um\ndois\n' }));
  s.emitir(resultado('t1', criaA));
  // O mesmo tool_result de novo: o uso ja foi contado e saiu da conta.
  s.emitir(resultado('t1', { type: 'create', filePath: path.join(PASTA, 'a.txt'), content: 'x\ny\nz\n', structuredPatch: [] }));
  // O tool_use de um subagente: o resultado dele, mesmo sem o pai, nao e da sessao.
  s.emitir({ type: 'assistant', parent_tool_use_id: 'pai',
    message: { content: [{ type: 'tool_use', id: 't5', name: 'Write', input: { file_path: path.join(PASTA, 'f.txt'), content: 'f\n' } }] } });
  s.emitir(resultado('t5', { type: 'create', filePath: path.join(PASTA, 'f.txt'), content: 'f\n', structuredPatch: [] }));
  // Dois tool_result numa mensagem: o tool_use_result e de um so, e nao se sabe de qual.
  s.emitir({ type: 'assistant', parent_tool_use_id: null, message: { content: [
    { type: 'tool_use', id: 't6', name: 'Write', input: { file_path: path.join(PASTA, 'g.txt') } },
    { type: 'tool_use', id: 't7', name: 'Write', input: { file_path: path.join(PASTA, 'h.txt') } }] } });
  s.emitir({ type: 'user', parent_tool_use_id: null, tool_use_result: { type: 'create', filePath: path.join(PASTA, 'g.txt'),
    content: 'g1\ng2\ng3\n', structuredPatch: [] }, message: { content: [
    { type: 'tool_result', tool_use_id: 't6', content: 'ok' }, { type: 'tool_result', tool_use_id: 't7', content: 'ok' }] } });
  s.emitir(fimDoTurno('pronto', 0));
  await ate(function () { return h.mesa(id).estado === 'parada'; });
  // g.txt e h.txt foram tocados, sem a conta das linhas (0/0): a do g nao vale para o h.
  assert.deepStrictEqual(h.mesa(id).arquivos.map(function (a) { return [a.caminho, a.mais, a.menos]; }),
    [['a.txt', 2, 0], ['g.txt', 0, 0], ['h.txt', 0, 0]]);
});

test('traduzir: o fim do fluxo encerra a mesa e devolve a vaga', async function () {
  const h = montar();
  const { id } = h.sessoes.abrir({ pasta: PASTA, texto: 'oi' });
  h.sdk.consultas[0].terminar();
  await ate(function () { return h.mesa(id).estado === 'concluida'; });
  assert.strictEqual(h.sessoes.quantasAbertas(), 0);
  assert.deepStrictEqual(h.sessoes.responder(id, 'mais'), { recusa: 'sem-sessao' });
});

// ---------------------------------------------------------------- pedidos pelo canUseTool

test('permissao: o canUseTool vira pedido na mesa e espera o dono; aprovar libera a entrada como veio', async function () {
  const h = montar();
  const { id } = h.sessoes.abrir({ pasta: PASTA, texto: 'oi' });
  const s = h.sdk.consultas[0];
  const entrada = { file_path: path.join(PASTA, 'a.txt'), content: 'um' };
  const promessa = pedir(s, 'Write', entrada);
  await ate(function () { return h.mesa(id).estado === 'precisa'; });
  const p = h.mesa(id).pedido;
  assert.strictEqual(p.tipo, 'permissao');
  assert.strictEqual(p.arquivo, 'a.txt');
  assert.match(p.id, ID_DO_PEDIDO);
  assert.deepStrictEqual(h.sessoes.decidir(id, p.id, 'aprovar'), { ok: true });
  assert.deepStrictEqual(await promessa, { behavior: 'allow', updatedInput: entrada });
  assert.strictEqual(h.mesa(id).estado, 'trabalhando');
  assert.deepStrictEqual(falas(h.mesa(id)).slice(-1), ['dono: Aprovado: a.txt']);
});

test('permissao: negar manda o motivo que diz ao agente para nao repetir', async function () {
  const h = montar();
  const { id } = h.sessoes.abrir({ pasta: PASTA, texto: 'oi' });
  const promessa = pedir(h.sdk.consultas[0], 'PowerShell', { command: 'rm x', description: 'Apaga x' });
  await ate(function () { return h.mesa(id).estado === 'precisa'; });
  const p = h.mesa(id).pedido;
  assert.strictEqual(p.comando, 'rm x');
  assert.deepStrictEqual(h.sessoes.decidir(id, p.id, 'negar'), { ok: true });
  const r = await promessa;
  assert.strictEqual(r.behavior, 'deny');
  assert.match(r.message, /^Negado pelo dono no painel de sessões\. Não repita o mesmo pedido/);
});

test('varios pedidos ao mesmo tempo: a mesa mostra o mais antigo, e o proximo entra quando ele resolve', async function () {
  const h = montar();
  const { id } = h.sessoes.abrir({ pasta: PASTA, texto: 'oi' });
  const s = h.sdk.consultas[0];
  const a = pedir(s, 'Write', { file_path: path.join(PASTA, 'a.txt'), content: '1' });
  const b = pedir(s, 'Write', { file_path: path.join(PASTA, 'b.txt'), content: '2' });
  await ate(function () { return h.mesa(id).estado === 'precisa'; });
  await tique();
  const p1 = h.mesa(id).pedido;
  assert.strictEqual(p1.arquivo, 'a.txt');
  // O pedido que entra na fila nao mostra de novo o da mesa (seria outra espera e outro aviso para o mesmo pedido).
  assert.strictEqual(h.eventos.filter(function (ev) { return ev.tipo === 'estado' && ev.estado === 'precisa'; }).length, 1);
  assert.deepStrictEqual(h.sessoes.decidir(id, p1.id, 'aprovar'), { ok: true });
  const p2 = h.mesa(id).pedido;
  assert.strictEqual(h.mesa(id).estado, 'precisa');
  assert.strictEqual(p2.arquivo, 'b.txt');
  assert.notStrictEqual(p2.id, p1.id);
  assert.deepStrictEqual(h.sessoes.decidir(id, p1.id, 'negar'), { recusa: 'ja-decidido' });
  assert.deepStrictEqual(h.sessoes.decidir(id, p2.id, 'negar'), { ok: true });
  assert.strictEqual((await a).behavior, 'allow');
  assert.strictEqual((await b).behavior, 'deny');
  assert.strictEqual(h.mesa(id).estado, 'trabalhando');
});

test('pergunta: a AskUserQuestion vira pergunta na mesa, e o indice da opcao vira a resposta', async function () {
  const h = montar();
  const { id } = h.sessoes.abrir({ pasta: PASTA, texto: 'oi' });
  const promessa = pedir(h.sdk.consultas[0], 'AskUserQuestion', PERGUNTA);
  await ate(function () { return h.mesa(id).estado === 'precisa'; });
  const p = h.mesa(id).pedido;
  assert.strictEqual(p.tipo, 'pergunta');
  assert.deepStrictEqual(p.opcoes, ['Postgres', 'SQLite']);
  assert.deepStrictEqual(h.sessoes.decidir(id, p.id, 1), { ok: true });
  assert.deepStrictEqual(await promessa, { behavior: 'allow',
    updatedInput: Object.assign({}, PERGUNTA, { answers: { 'Qual banco?': 'SQLite' } }) });
  assert.deepStrictEqual(falas(h.mesa(id)).slice(-1), ['dono: Escolhido: SQLite']);
});

test('decidir: indice fora da faixa, escolha que nao cabe, pedido ja decidido e sessao fechada recusam sem efeito', async function () {
  const h = montar();
  const { id } = h.sessoes.abrir({ pasta: PASTA, texto: 'oi' });
  const s = h.sdk.consultas[0];
  const pergunta = pedir(s, 'AskUserQuestion', PERGUNTA);
  await ate(function () { return h.mesa(id).estado === 'precisa'; });
  const p = h.mesa(id).pedido;
  for (const ruim of [2, -1, 0.5, '1', null, [1], 'aprovar']) {
    assert.deepStrictEqual(h.sessoes.decidir(id, p.id, ruim), { recusa: 'opcao-invalida' }, JSON.stringify(ruim));
  }
  assert.strictEqual(h.mesa(id).pedido.id, p.id);
  assert.deepStrictEqual(h.sessoes.decidir(id, 'f'.repeat(32), 0), { recusa: 'ja-decidido' });
  assert.deepStrictEqual(h.sessoes.decidir('nao-ha', p.id, 0), { recusa: 'sem-sessao' });
  assert.deepStrictEqual(h.sessoes.decidir(id, p.id, 0), { ok: true });
  assert.deepStrictEqual((await pergunta).updatedInput.answers, { 'Qual banco?': 'Postgres' });
  assert.deepStrictEqual(h.sessoes.decidir(id, p.id, 0), { recusa: 'ja-decidido' });
  const perm = pedir(s, 'Write', { file_path: path.join(PASTA, 'a.txt'), content: '1' });
  await ate(function () { return h.mesa(id).estado === 'precisa'; });
  const q = h.mesa(id).pedido;
  for (const ruim of [0, 'talvez', undefined, null, '']) {
    assert.deepStrictEqual(h.sessoes.decidir(id, q.id, ruim), { recusa: 'opcao-invalida' });
  }
  assert.deepStrictEqual(h.sessoes.fechar(id), { ok: true });
  assert.deepStrictEqual(h.sessoes.decidir(id, q.id, 'aprovar'), { recusa: 'sem-sessao' });
  assert.strictEqual((await perm).behavior, 'deny');
});

test('decidir: na pergunta multiSelect vem a lista de indices, distintos e validos, e a resposta junta os rotulos', async function () {
  const h = montar();
  const { id } = h.sessoes.abrir({ pasta: PASTA, texto: 'oi' });
  const promessa = pedir(h.sdk.consultas[0], 'AskUserQuestion', VARIAS);
  await ate(function () { return h.mesa(id).estado === 'precisa'; });
  const p = h.mesa(id).pedido;
  assert.strictEqual(p.multi, true, 'a mesa sabe que a pergunta aceita varias');
  for (const ruim of [[], [0, 0], [0, 3], [1.5], 1, ['0'], [-1], null, [null], [0, 'x']]) {
    assert.deepStrictEqual(h.sessoes.decidir(id, p.id, ruim), { recusa: 'opcao-invalida' }, JSON.stringify(ruim));
  }
  assert.deepStrictEqual(h.sessoes.decidir(id, p.id, [2, 0]), { ok: true });
  assert.deepStrictEqual((await promessa).updatedInput.answers, { 'Quais testes?': 'unidade, carga' });
  assert.deepStrictEqual(falas(h.mesa(id)).slice(-1), ['dono: Escolhido: unidade, carga']);
  assert.strictEqual(h.mesa(id).estado, 'trabalhando');
  // O mesmo evento da escolha unica: a aba que decidiu e as outras aplicam igual, sem a fala repetir.
  assert.deepStrictEqual(h.eventos.filter(function (ev) { return ev.tipo === 'decisao'; }),
    [{ tipo: 'decisao', sessao: id, pedido: p.id, escolha: [0, 2] }]);
  assert.strictEqual(falas(h.mesa(id)).filter(function (f) { return /Escolhido/.test(f); }).length, 1);
});

test('pergunta de varias partes: uma parte por vez na mesa, e a resposta leva todas', async function () {
  const h = montar();
  const { id } = h.sessoes.abrir({ pasta: PASTA, texto: 'oi' });
  const promessa = pedir(h.sdk.consultas[0], 'AskUserQuestion', DUAS_PARTES);
  await ate(function () { return h.mesa(id).estado === 'precisa'; });
  const p1 = h.mesa(id).pedido;
  assert.strictEqual(p1.texto, 'Qual banco?');
  assert.deepStrictEqual(h.sessoes.responder(id, 'MySQL'), { recusa: 'varias-partes',
    motivo: 'Esta pergunta tem 2 partes: responda pelos botões' });
  assert.deepStrictEqual(h.sessoes.decidir(id, p1.id, 0), { ok: true });
  const p2 = h.mesa(id).pedido;
  assert.strictEqual(h.mesa(id).estado, 'precisa');
  assert.strictEqual(p2.texto, 'Qual porta?');
  assert.deepStrictEqual(p2.opcoes, ['80', '8080']);
  assert.deepStrictEqual(h.sessoes.decidir(id, p2.id, 1), { ok: true });
  assert.deepStrictEqual((await promessa).updatedInput.answers, { 'Qual banco?': 'Postgres', 'Qual porta?': '8080' });
});

test('pergunta de varias partes: cada parte tem o seu id, e a confirmacao da 1a nao responde a 2a', async function () {
  const h = montar();
  const { id } = h.sessoes.abrir({ pasta: PASTA, texto: 'oi' });
  const promessa = pedir(h.sdk.consultas[0], 'AskUserQuestion', DUAS_PARTES);
  let respondida = false;
  promessa.then(function () { respondida = true; });
  await ate(function () { return h.mesa(id).estado === 'precisa'; });
  const p1 = h.mesa(id).pedido;
  assert.deepStrictEqual(h.sessoes.decidir(id, p1.id, 0), { ok: true });
  const p2 = h.mesa(id).pedido;
  assert.match(p2.id, ID_DO_PEDIDO);
  assert.notStrictEqual(p2.id, p1.id, 'a 2a parte com o id da 1a');
  // A aba que decidiu aplica a decisao da 1a quando o servidor confirma, depois de a 2a ja ter chegado pelo fluxo.
  E.aplicar(h.st, { tipo: 'decisao', sessao: id, pedido: p1.id, escolha: 0 }, Date.now());
  assert.strictEqual(h.mesa(id).estado, 'precisa');
  assert.strictEqual(h.mesa(id).pedido.texto, 'Qual porta?');
  assert.deepStrictEqual(h.sessoes.decidir(id, p1.id, 0), { recusa: 'ja-decidido' });
  await tique();
  assert.strictEqual(respondida, false, 'o agente recebeu a resposta antes da 2a parte');
  assert.deepStrictEqual(h.sessoes.decidir(id, p2.id, 1), { ok: true });
  assert.deepStrictEqual((await promessa).updatedInput.answers, { 'Qual banco?': 'Postgres', 'Qual porta?': '8080' });
});

test('pergunta de varias partes: a parte sem opcao se responde pelo texto, que e a unica forma de responde-la', async function () {
  const h = montar();
  const { id } = h.sessoes.abrir({ pasta: PASTA, texto: 'oi' });
  const promessa = pedir(h.sdk.consultas[0], 'AskUserQuestion',
    { questions: [PERGUNTA.questions[0], { question: 'Qual nome?', header: 'Nome', options: [] }] });
  await ate(function () { return h.mesa(id).estado === 'precisa'; });
  assert.strictEqual(h.sessoes.responder(id, 'MySQL').recusa, 'varias-partes');
  assert.deepStrictEqual(h.sessoes.decidir(id, h.mesa(id).pedido.id, 1), { ok: true });
  const p2 = h.mesa(id).pedido;
  assert.strictEqual(p2.texto, 'Qual nome?');
  assert.deepStrictEqual(p2.opcoes, []);
  assert.deepStrictEqual(h.sessoes.decidir(id, p2.id, 0), { recusa: 'opcao-invalida' });
  assert.deepStrictEqual(h.sessoes.responder(id, 'app novo'), { ok: true, como: 'pergunta' });
  assert.deepStrictEqual((await promessa).updatedInput.answers, { 'Qual banco?': 'SQLite', 'Qual nome?': 'app novo' });
  assert.strictEqual(h.mesa(id).estado, 'trabalhando');
});

test('pergunta: a parte sem texto fica de fora, e sem nenhuma parte o pedido vira permissao comum', async function () {
  const h = montar();
  const { id } = h.sessoes.abrir({ pasta: PASTA, texto: 'oi' });
  const s = h.sdk.consultas[0];
  const misturada = { questions: [{ header: 'sem texto', options: [{ label: 'x' }] }, PERGUNTA.questions[0]] };
  const a = pedir(s, 'AskUserQuestion', misturada);
  await ate(function () { return h.mesa(id).estado === 'precisa'; });
  assert.strictEqual(h.mesa(id).pedido.texto, 'Qual banco?');
  assert.deepStrictEqual(h.sessoes.responder(id, 'MySQL'), { ok: true, como: 'pergunta' });
  assert.deepStrictEqual((await a).updatedInput.answers, { 'Qual banco?': 'MySQL' });
  const b = pedir(s, 'AskUserQuestion', { questions: [{ header: 'sem texto' }] });
  await ate(function () { return h.mesa(id).estado === 'precisa'; });
  const p = h.mesa(id).pedido;
  assert.strictEqual(p.tipo, 'permissao');
  assert.deepStrictEqual(h.sessoes.decidir(id, p.id, 'aprovar'), { ok: true });
  assert.strictEqual((await b).behavior, 'allow');
});

test('pergunta: so as opcoes que a mesa mostra (o teto do tradutor) podem ser escolhidas', async function () {
  const h = montar();
  const { id } = h.sessoes.abrir({ pasta: PASTA, texto: 'oi' });
  const muitas = [];
  for (let i = 0; i < 14; i++) muitas.push({ label: 'opcao ' + i });
  const promessa = pedir(h.sdk.consultas[0], 'AskUserQuestion', { questions: [{ question: 'Qual?', options: muitas }] });
  await ate(function () { return h.mesa(id).estado === 'precisa'; });
  const p = h.mesa(id).pedido;
  const mostradas = p.opcoes.length;
  assert.ok(mostradas < muitas.length, 'o tradutor corta as opcoes: ' + mostradas);
  assert.deepStrictEqual(h.sessoes.decidir(id, p.id, mostradas), { recusa: 'opcao-invalida' });
  assert.deepStrictEqual(h.sessoes.decidir(id, p.id, mostradas - 1), { ok: true });
  assert.deepStrictEqual((await promessa).updatedInput.answers, { 'Qual?': 'opcao ' + (mostradas - 1) });
});

test('o SDK que desiste do pedido (signal) tira o pedido da mesa e mostra o proximo', async function () {
  const h = montar();
  const { id } = h.sessoes.abrir({ pasta: PASTA, texto: 'oi' });
  const s = h.sdk.consultas[0];
  const ac = new AbortController();
  s.options.canUseTool('Write', { file_path: path.join(PASTA, 'a.txt'), content: '1' }, { signal: ac.signal, toolUseID: 'x' });
  const b = pedir(s, 'Write', { file_path: path.join(PASTA, 'b.txt'), content: '2' });
  await ate(function () { return h.mesa(id).estado === 'precisa'; });
  const p1 = h.mesa(id).pedido;
  ac.abort();
  await ate(function () { return h.mesa(id).pedido && h.mesa(id).pedido.id !== p1.id; });
  assert.strictEqual(h.mesa(id).pedido.arquivo, 'b.txt');
  assert.deepStrictEqual(h.sessoes.decidir(id, p1.id, 'aprovar'), { recusa: 'ja-decidido' });
  assert.deepStrictEqual(h.sessoes.decidir(id, h.mesa(id).pedido.id, 'aprovar'), { ok: true });
  assert.strictEqual((await b).behavior, 'allow');
});

test('o pedido que ja chega desistido, ou depois de a sessao fechar, volta negado na hora e nao vai a mesa', async function () {
  const h = montar();
  const { id } = h.sessoes.abrir({ pasta: PASTA, texto: 'oi' });
  const s = h.sdk.consultas[0];
  const ac = new AbortController();
  ac.abort();
  const r = await s.options.canUseTool('Write', { file_path: path.join(PASTA, 'a.txt'), content: '1' },
    { signal: ac.signal, toolUseID: 'x' });
  assert.deepStrictEqual(r, { behavior: 'deny', message: 'O pedido foi cancelado antes de o dono decidir.' });
  assert.strictEqual(h.mesa(id).estado, 'trabalhando');
  h.sessoes.fechar(id);
  const depois = pedir(s, 'Write', { file_path: path.join(PASTA, 'b.txt'), content: '2' });
  const pendente = {};
  const ganhou = await Promise.race([depois, tique().then(function () { return pendente; })]);
  assert.deepStrictEqual(ganhou, { behavior: 'deny', message: 'A sessão foi fechada pelo dono no painel.' });
  assert.strictEqual(h.mesa(id).estado, 'concluida');
});

// ---------------------------------------------------------------- responder

test('responder sem pedido: o texto vira a proxima mensagem da sessao, tambem no meio do turno', async function () {
  const h = montar();
  const { id } = h.sessoes.abrir({ pasta: PASTA, texto: 'primeira' });
  const s = h.sdk.consultas[0];
  assert.deepStrictEqual(h.sessoes.responder(id, '  e agora isto  '), { ok: true, como: 'mensagem' });
  await ate(function () { return s.recebidas.length === 2; });
  assert.deepStrictEqual(s.recebidas, ['primeira', 'e agora isto']);
  assert.deepStrictEqual(falas(h.mesa(id)), ['dono: primeira', 'dono: e agora isto']);
  assert.strictEqual(h.mesa(id).nome, 'primeira');
});

test('responder com pergunta: o texto vira a resposta livre da pergunta', async function () {
  const h = montar();
  const { id } = h.sessoes.abrir({ pasta: PASTA, texto: 'oi' });
  const promessa = pedir(h.sdk.consultas[0], 'AskUserQuestion', PERGUNTA);
  await ate(function () { return h.mesa(id).estado === 'precisa'; });
  assert.deepStrictEqual(h.sessoes.responder(id, 'MySQL, por favor'), { ok: true, como: 'pergunta' });
  assert.deepStrictEqual((await promessa).updatedInput.answers, { 'Qual banco?': 'MySQL, por favor' });
  assert.strictEqual(h.mesa(id).estado, 'trabalhando');
  assert.deepStrictEqual(falas(h.mesa(id)).slice(-1), ['dono: MySQL, por favor']);
  assert.strictEqual(h.sdk.consultas[0].recebidas.length, 1);
});

test('responder com permissao: nega o pedido com o texto como motivo; com dois pedidos, vai ao mais antigo', async function () {
  const h = montar();
  const { id } = h.sessoes.abrir({ pasta: PASTA, texto: 'oi' });
  const s = h.sdk.consultas[0];
  const a = pedir(s, 'Write', { file_path: path.join(PASTA, 'a.txt'), content: '1' });
  const b = pedir(s, 'Write', { file_path: path.join(PASTA, 'b.txt'), content: '2' });
  await ate(function () { return h.mesa(id).estado === 'precisa'; });
  await tique();
  assert.deepStrictEqual(h.sessoes.responder(id, 'use c.txt'), { ok: true, como: 'permissao' });
  assert.deepStrictEqual(await a, { behavior: 'deny', message: 'use c.txt' });
  assert.strictEqual(h.mesa(id).pedido.arquivo, 'b.txt');
  assert.deepStrictEqual(h.sessoes.decidir(id, h.mesa(id).pedido.id, 'aprovar'), { ok: true });
  assert.strictEqual((await b).behavior, 'allow');
  assert.strictEqual(s.recebidas.length, 1);
});

test('responder: texto vazio, longo demais e sessao desconhecida recusam', function () {
  const h = montar();
  const { id } = h.sessoes.abrir({ pasta: PASTA, texto: 'oi' });
  assert.deepStrictEqual(h.sessoes.responder(id, '   '), { recusa: 'vazia' });
  assert.deepStrictEqual(h.sessoes.responder(id, 7), { recusa: 'vazia' });
  const n = E.LIMITE_DA_RESPOSTA + 1;
  assert.deepStrictEqual(h.sessoes.responder(id, 'a'.repeat(n)), { recusa: 'longa',
    motivo: `A resposta tem ${n} caracteres, e o limite é ${E.LIMITE_DA_RESPOSTA}. Encurte-a` });
  assert.deepStrictEqual(h.sessoes.responder('nao-ha', 'oi'), { recusa: 'sem-sessao' });
  assert.deepStrictEqual(h.sessoes.responder(id, 'a'.repeat(E.LIMITE_DA_RESPOSTA)), { ok: true, como: 'mensagem' });
});

// ---------------------------------------------------------------- o teto

test('o teto: 4 sessoes ao mesmo tempo, a 5a recusa, mesmo com os abrir seguidos sem esperar', function () {
  const h = montar();
  assert.strictEqual(TETO_DE_SESSOES, 4);
  const ids = [1, 2, 3, 4].map(function (n) { return h.sessoes.abrir({ pasta: PASTA, texto: 'sessao ' + n }).id; });
  assert.ok(ids.every(function (i) { return UUID.test(i); }));
  assert.strictEqual(new Set(ids).size, 4);
  assert.deepStrictEqual(h.sessoes.abrir({ pasta: PASTA, texto: 'quinta' }), { recusa: 'teto',
    motivo: 'Já há 4 sessões abertas pelo painel. Feche uma (botão Fechar na mesa dela) para abrir outra.' });
  assert.strictEqual(h.sdk.consultas.length, 4);
});

test('o teto: a vaga volta no fechar, no fim do fluxo e na falha', async function () {
  const h = montar();
  const ids = [1, 2, 3, 4].map(function (n) { return h.sessoes.abrir({ pasta: PASTA, texto: 'sessao ' + n }).id; });
  h.sessoes.fechar(ids[0]);
  assert.match(h.sessoes.abrir({ pasta: PASTA, texto: 'no lugar da 1' }).id, UUID);
  assert.strictEqual(h.sessoes.abrir({ pasta: PASTA, texto: 'x' }).recusa, 'teto');
  h.sdk.consultas[1].terminar();
  await ate(function () { return h.sessoes.quantasAbertas() === 3; });
  assert.match(h.sessoes.abrir({ pasta: PASTA, texto: 'no lugar da 2' }).id, UUID);
  h.sdk.consultas[2].terminar(new Error('o CLI caiu'));
  await ate(function () { return h.sessoes.quantasAbertas() === 3; });
  assert.match(h.sessoes.abrir({ pasta: PASTA, texto: 'no lugar da 3' }).id, UUID);
  h.sdk.consultas[3].emitir({ type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['x'] });
  await ate(function () { return h.sessoes.quantasAbertas() === 3; });
  assert.ok(h.sdk.consultas[3].abortado, 'o result com erro para o processo');
});

test('o fluxo que acaba ou cai sozinho nega o pedido que esperava e tira ele da mesa', async function () {
  for (const fim of [undefined, new Error('o CLI caiu')]) {
    const h = montar();
    const { id } = h.sessoes.abrir({ pasta: PASTA, texto: 'oi' });
    const s = h.sdk.consultas[0];
    const promessa = pedir(s, 'Write', { file_path: path.join(PASTA, 'a.txt'), content: '1' });
    await ate(function () { return h.mesa(id).estado === 'precisa'; });
    s.terminar(fim);
    assert.strictEqual((await promessa).behavior, 'deny');
    await ate(function () { return h.mesa(id).estado === 'concluida'; });
    assert.ok(!h.mesa(id).pedido, 'o pedido saiu da mesa');
    assert.strictEqual(h.sessoes.quantasAbertas(), 0);
  }
});

// ---------------------------------------------------------------- falha, fechar, fecharTodas

test('falha: o query que lanca vira a fala de erro na mesa e o fim dela, sem segurar vaga', async function () {
  const h = montar({ sdk: sdkFalso({ lancar: 'spawn claude ENOENT' }) });
  const { id } = h.sessoes.abrir({ pasta: PASTA, texto: 'oi' });
  assert.match(id, UUID);
  await ate(function () { return h.mesa(id).estado === 'concluida'; });
  assert.deepStrictEqual(falas(h.mesa(id)).slice(-1),
    ['agente: A sessão parou com erro: spawn claude ENOENT. Para seguir, abra uma sessão nova.']);
  assert.strictEqual(h.sessoes.quantasAbertas(), 0);
});

test('falha: o fluxo que lanca e o result com erro viram a fala de erro e o fim da sessao', async function () {
  const h = montar();
  const a = h.sessoes.abrir({ pasta: PASTA, texto: 'oi' }).id;
  const b = h.sessoes.abrir({ pasta: PASTA, texto: 'oi' }).id;
  const c = h.sessoes.abrir({ pasta: PASTA, texto: 'oi' }).id;
  h.sdk.consultas[0].terminar(new Error('Claude Code process exited with code 1.'));
  h.sdk.consultas[1].emitir({ type: 'result', subtype: 'error_max_turns', is_error: true, total_cost_usd: 0.5,
    errors: ['limite de turnos', 'outro'] });
  h.sdk.consultas[2].emitir({ type: 'result', subtype: 'error_during_execution', is_error: true });
  const d = h.sessoes.abrir({ pasta: PASTA, texto: 'oi' }).id;
  h.sdk.consultas[3].emitir({ type: 'result', subtype: 'error_novo', is_error: true, errors: [] });
  await ate(function () { return [a, b, c, d].every(function (i) { return h.mesa(i).estado === 'concluida'; }); });
  const fim = '. Para seguir, abra uma sessão nova.';
  assert.deepStrictEqual(falas(h.mesa(a)).slice(-1), ['agente: A sessão parou com erro: Claude Code process exited with code 1' + fim]);
  assert.deepStrictEqual(falas(h.mesa(b)).slice(-1), ['agente: A sessão parou com erro: limite de turnos; outro' + fim]);
  assert.strictEqual(h.mesa(b).custoUsd, 0.5);
  assert.deepStrictEqual(falas(h.mesa(c)).slice(-1), ['agente: A sessão parou com erro: falha durante a execução' + fim]);
  assert.deepStrictEqual(falas(h.mesa(d)).slice(-1), ['agente: A sessão parou com erro: erro do SDK (error_novo)' + fim]);
  assert.ok(h.sdk.consultas[1].abortado, 'a sessao com erro e encerrada');
  assert.strictEqual(h.sessoes.quantasAbertas(), 0);
});

test('fechar: aborta o processo, nega o pedido que esperava, fecha a entrada e encerra a mesa sem fala de erro', async function () {
  const h = montar();
  const { id } = h.sessoes.abrir({ pasta: PASTA, texto: 'oi' });
  const s = h.sdk.consultas[0];
  const promessa = pedir(s, 'Write', { file_path: path.join(PASTA, 'a.txt'), content: '1' });
  await ate(function () { return h.mesa(id).estado === 'precisa'; });
  assert.deepStrictEqual(h.sessoes.fechar(id), { ok: true });
  assert.ok(s.abortado);
  assert.strictEqual((await promessa).behavior, 'deny');
  await ate(function () { return s.entradaFechou; });
  await tique();
  await tique();
  const m = h.mesa(id);
  assert.strictEqual(m.estado, 'concluida');
  assert.ok(!falas(m).some(function (f) { return /parou com erro/.test(f); }), falas(m).join(' | '));
  assert.deepStrictEqual(h.sessoes.fechar(id), { recusa: 'sem-sessao' });
  assert.deepStrictEqual(h.sessoes.fechar('nao-ha'), { recusa: 'sem-sessao' });
  assert.strictEqual(h.sessoes.quantasAbertas(), 0);
});

test('fecharTodas: encerra cada sessao aberta e diz quantas', async function () {
  const h = montar();
  const ids = [1, 2, 3].map(function (n) { return h.sessoes.abrir({ pasta: PASTA, texto: 'sessao ' + n }).id; });
  h.sdk.consultas[2].terminar();
  await ate(function () { return h.sessoes.quantasAbertas() === 2; });
  assert.strictEqual(h.sessoes.fecharTodas(), 2);
  assert.ok(h.sdk.consultas[0].abortado && h.sdk.consultas[1].abortado);
  assert.strictEqual(h.sessoes.quantasAbertas(), 0);
  for (const i of ids) assert.strictEqual(h.mesa(i).estado, 'concluida');
  assert.strictEqual(h.sessoes.fecharTodas(), 0);
});
