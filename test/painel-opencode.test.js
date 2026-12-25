'use strict';
// #53, passo 2: o painel do plano na lateral da TUI do OpenCode 1.x (opencode/painel.mjs) e o que o instalar.js grava.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const estado = require('../scripts/lib/estado.js');
const instalar = require('../scripts/instalar.js');

const RAIZ = path.join(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-painel-oc-'));
test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));
process.env.SWORN_TMP = path.join(TMP, 'estado');
let n = 0;
function pastas() {
  const base = path.join(TMP, 'p' + (++n));
  const p = { projeto: path.join(base, 'proj'), home: path.join(base, 'home'), raiz: RAIZ };
  fs.mkdirSync(p.projeto, { recursive: true });
  fs.mkdirSync(p.home, { recursive: true });
  return p;
}
function escrever(dir, rel, texto) {
  const arq = path.join(dir, rel);
  fs.mkdirSync(path.dirname(arq), { recursive: true });
  fs.writeFileSync(arq, texto);
  return arq;
}
const ler = (p, rel) => fs.readFileSync(path.join(p.projeto, rel), 'utf8');
const painel = () => import(pathToFileURL(path.join(RAIZ, 'opencode', 'painel.mjs')).href);
const PLANO = '# Plano\n\n### Tarefa 1: a\n\n- [x] um\n\n### Tarefa 2: b\n\n- [ ] dois\n\n### Tarefa 3: c\n\n- [ ] tres\n';
function comPlano(arquivo) {
  const p = pastas();
  escrever(p.projeto, '.claude/sworn/projeto.json', '{}');
  escrever(p.projeto, 'plano.md', PLANO);
  escrever(p.projeto, '.claude/sworn/plano-ativo.json', JSON.stringify({ arquivo: arquivo || 'plano.md' }));
  return p;
}

test('instalar: o OpenCode ganha o painel fora de plugins/, com o tui.json apontando para ele', () => {
  const p = pastas();
  instalar.instalar('opencode', p);
  const alvo = pathToFileURL(path.join(RAIZ, 'opencode', 'painel.mjs')).href;
  assert.ok(ler(p, '.opencode/sworn-painel.js').includes("export { default } from '" + alvo + "'"));
  assert.deepStrictEqual(JSON.parse(ler(p, '.opencode/tui.json')).plugin, ['./sworn-painel.js']);
  assert.deepStrictEqual(fs.readdirSync(path.join(p.projeto, '.opencode', 'plugins')), ['sworn.js']);
});

test('instalar: o tui.json do usuario fica com o que era dele, e a 2a instalacao nao repete nem reescreve', () => {
  const p = pastas();
  escrever(p.projeto, '.opencode/tui.json', JSON.stringify({ theme: 'meu', plugin: ['outro', ['par', { a: 1 }]] }));
  instalar.instalar('opencode', p);
  const v = JSON.parse(ler(p, '.opencode/tui.json'));
  assert.deepStrictEqual(v, { theme: 'meu', plugin: ['outro', ['par', { a: 1 }], './sworn-painel.js'] });
  const compacto = JSON.stringify(v);
  escrever(p.projeto, '.opencode/tui.json', compacto);
  instalar.instalar('opencode', p);
  assert.strictEqual(ler(p, '.opencode/tui.json'), compacto);
  const comOpcao = JSON.stringify({ plugin: [['./sworn-painel.js', { x: 1 }]] });
  escrever(p.projeto, '.opencode/tui.json', comOpcao);
  instalar.instalar('opencode', p);
  assert.strictEqual(ler(p, '.opencode/tui.json'), comOpcao);
});

test('instalar: tui.json que nao da para juntar fica como estava, vira passo, e os portoes entram do mesmo jeito', () => {
  for (const texto of ['{ // comentario\n "theme": "x" }', '{"plugin":"solto"}', '[]']) {
    const p = pastas();
    const arq = escrever(p.projeto, '.opencode/tui.json', texto);
    const r = instalar.instalar('opencode', p);
    assert.strictEqual(fs.readFileSync(arq, 'utf8'), texto);
    assert.ok(r.passos.some((s) => s.includes(arq) && s.includes('"./sworn-painel.js"')), r.passos.join('\n'));
    assert.ok(!r.passos.some((s) => s.includes('não foi ligado')), 'sem ler a lista, o instalador nao sabe se ja esta ligado');
    assert.ok(!r.parou);
    assert.ok(fs.existsSync(path.join(p.projeto, '.claude', 'sworn', 'ligado', 'opencode', 'instalado.json')), texto);
  }
});

test('instalar: o arquivo do painel que nao se grava nao entra no tui.json, e vira passo', () => {
  const p = pastas();
  fs.mkdirSync(path.join(p.projeto, '.opencode', 'sworn-painel.js'), { recursive: true });
  const r = instalar.instalar('opencode', p);
  assert.ok(!fs.existsSync(path.join(p.projeto, '.opencode', 'tui.json')));
  assert.ok(r.passos.some((s) => s.includes('sworn-painel.js')), r.passos.join('\n'));
});

test('instalar: apostrofo no caminho do plugin nao quebra o arquivo do painel', () => {
  const p = pastas();
  p.raiz = path.join(TMP, "d'agua");
  const r = instalar.instalar('opencode', Object.assign({ calcular: true }, p));
  const { novo } = r.calculados.find((x) => path.basename(x.arq) === 'sworn-painel.js');
  assert.match(novo, /^export \{ default \} from '[^']*d%27agua[^']*painel\.mjs'$/m);
});

test('instalar: no modo calcular o painel vem na conta e nada vai ao disco; o Codex nao ganha painel', () => {
  const p = pastas();
  const r = instalar.instalar('opencode', Object.assign({ calcular: true }, p));
  const nomes = r.calculados.map((c) => path.relative(p.projeto, c.arq).replace(/\\/g, '/'));
  assert.ok(nomes.includes('.opencode/sworn-painel.js') && nomes.includes('.opencode/tui.json'), nomes.join());
  assert.ok(!fs.existsSync(path.join(p.projeto, '.opencode')));
  instalar.instalar('codex', p);
  assert.ok(!fs.existsSync(path.join(p.projeto, '.opencode')));
});

const SESSAO = 'ses_painel_' + process.pid;
const PLANO_JS = path.join(RAIZ, 'scripts', 'plano.js');
const rodarPlano = (cwd, args, env) => spawnSync(process.execPath, [PLANO_JS, ...args],
  { cwd, encoding: 'utf8', timeout: 20000, env: Object.assign({}, process.env, env) });
const linha = (cwd, ...resto) => rodarPlano(cwd, ['--linha', '--sessao', SESSAO, ...resto]);

test('plano.js --linha: a linha do plano da sessao, tambem de uma subpasta, e vazia sem plano', () => {
  const p = comPlano();
  assert.match(linha(p.projeto).stdout, /^plano .*1 de 3.*\n$/);
  fs.mkdirSync(path.join(p.projeto, 'sub'));
  assert.match(linha(path.join(p.projeto, 'sub')).stdout, /1 de 3/);
  const sem = linha(pastas().projeto);
  assert.deepStrictEqual([sem.status, sem.stdout.trim(), sem.stderr], [0, '', '']);
  assert.match(linha(p.projeto, '--fatia').stderr, /nao se combina com --linha/);
});

test('plano.js --linha: junto de outro modo recusa com erro, antes de gravar o plano ativo', () => {
  const p = pastas();
  escrever(p.projeto, 'plano.md', PLANO);
  escrever(p.projeto, 'decisoes.md', '**D1**\n');
  for (const outro of [['--texto'], ['--abrir', 'plano.md'], ['--proxima-decisao', 'decisoes.md']]) {
    const r = linha(p.projeto, ...outro);
    assert.deepStrictEqual([r.status, r.stdout], [1, ''], outro[0]);
    assert.ok(r.stderr.includes('--linha nao se combina com ' + outro[0]), r.stderr);
  }
  assert.ok(!fs.existsSync(path.join(p.projeto, '.claude', 'sworn', 'plano-ativo.json')));
  assert.strictEqual(rodarPlano(p.projeto, ['--texto']).status, 0, 'sozinho, o outro modo segue valendo');
});

test('plano.js --linha: sem plano ativo, vale o plano da frente em que a sessao trabalha', () => {
  const p = pastas();
  escrever(p.projeto, 'plano.md', PLANO);
  escrever(p.projeto, '.claude/sworn/projeto.json', '{}');
  escrever(p.projeto, '.claude/sworn/escopos/tela.md', '# Escopo\n\n**Objetivo:** a tela. Plano: plano.md\n## Dentro\n- src/**\n');
  const sem = linha(p.projeto);
  assert.deepStrictEqual([sem.status, sem.stdout.trim(), sem.stderr], [0, '', ''], 'a sessao sem frente nao mostra a dos outros');
  estado.gravar(SESSAO, { frente: 'tela' });
  assert.match(linha(p.projeto).stdout, /^plano .*1 de 3/);
  const vazio = { CLAUDE_CODE_SESSION_ID: '', CLAUDE_SESSION_ID: '' };
  for (const nome of Object.keys(vazio)) {
    const r = rodarPlano(p.projeto, ['--linha'], Object.assign({}, vazio, { [nome]: SESSAO }));
    assert.match(r.stdout, /^plano .*1 de 3/, 'sem --sessao vale a do ambiente: ' + nome);
  }
});

test('plano.js --linha: plano-ativo.json que aponta para a rede ou para fora do projeto nao e aberto', () => {
  const fora = escrever(pastas().projeto, 'fora.md', PLANO);
  // O espiao anota todo texto que chega como 1o argumento a uma funcao do fs (a .native do realpath tambem) e repassa.
  const espiao = escrever(TMP, 'espiao.js', "const fs = require('node:fs');\n" +
    "const por = (dono, f) => { const o = dono[f]; if (typeof o !== 'function' || !/^[a-z]/.test(f)) return;\n" +
    "  dono[f] = Object.assign(function (a) { if (typeof a === 'string') process.stderr.write('ABRIU ' + f + ' ' + a + '\\n');\n" +
    "    return o.apply(this, arguments); }, o);\n" +
    "  if (o.native) por(dono[f], 'native'); };\n" +
    "for (const dono of [fs, fs.promises]) for (const f of Object.keys(dono)) por(dono, f);\n");
  for (const alvo of ['\\\\servidor.invalid\\pasta\\plano.md', '//servidor.invalid/pasta/plano.md', fora]) {
    const p = comPlano(alvo);
    const r = spawnSync(process.execPath, ['-r', espiao, PLANO_JS, '--linha'], { cwd: p.projeto, encoding: 'utf8', timeout: 20000 });
    assert.strictEqual(r.stdout.trim(), '', alvo);
    assert.match(r.stderr, /ABRIU .*plano-ativo\.json/, 'o espiao viu as leituras');
    assert.doesNotMatch(r.stderr, /servidor\.invalid|fora\.md/);
  }
});

/** A TUI de mentira: sinais e memos sem reatividade, relogio e processo na mao do teste. */
async function montar(t, o = {}) {
  const { criar } = await painel();
  Object.assign(o, { lidas: 0, limpar: [], escutas: {}, relogios: new Set(), chamadas: [], p: { session_id: 'ses_1' } });
  t.mock.method(globalThis, 'setInterval', (f, ms) => { const r = { f, ms, unref() { r.solto = true; } }; o.relogios.add(r); return r; });
  t.mock.method(globalThis, 'clearInterval', (r) => o.relogios.delete(r));
  const pecas = { createElement: (tipo) => ({ tipo, filhos: [], props: {} }), insert: (no, f) => no.filhos.push(f),
    setProp: (no, k, v) => { no.props[k] = v; }, onCleanup: (f) => o.limpar.push(f),
    createSignal: (v) => [() => { o.lidas++; return v; }, (x) => { v = x; }],
    execFile: (exe, args, op, volta) => o.chamadas.push({ exe, args, op, volta }) };
  let slots;
  await criar(async () => pecas)({ state: { path: { directory: 'C:\\dev\\proj' } }, slots: { register: (s) => { slots = s.slots; } },
    event: { on: (tipo, f) => { o.escutas[tipo] = f; return () => { delete o.escutas[tipo]; }; } } });
  o.no = slots.sidebar_content({ theme: { current: { text: 'T', textMuted: 'M' } } }, o.p);
  o.bater = () => { for (const r of o.relogios) r.f(); };
  o.responder = (e, saida) => o.chamadas.at(-1).volta(e, saida);
  return o;
}
const textos = (no) => typeof no === 'string' ? [no] : typeof no === 'function' ? textos(no()) : Array.isArray(no) ? no.flatMap(textos) : no ? no.filhos.flatMap(textos) : [];

test('painel: pede a linha ao plano.js num node a parte, desenha, e some quando ela vem vazia', async (t) => {
  const o = await montar(t);
  assert.deepStrictEqual(textos(o.no), [], 'antes da resposta nao ocupa linha');
  const c = o.chamadas[0];
  assert.ok(path.isAbsolute(c.exe) && /^node(\.exe)?$/i.test(path.basename(c.exe)), c.exe);
  assert.deepStrictEqual(c.args, [PLANO_JS, '--linha', '--sessao', 'ses_1']);
  assert.strictEqual(c.op.cwd, 'C:\\dev\\proj');
  assert.ok(c.op.windowsHide && c.op.timeout > 0);
  o.responder(null, 'plano x · 1 de 3 tarefas\n');
  assert.deepStrictEqual(textos(o.no), ['sworn', 'plano x · 1 de 3 tarefas']);
  o.escutas['session.idle']();
  o.bater();
  o.responder(null, '\n');
  assert.deepStrictEqual(textos(o.no), []);
});

test('painel: a medida que falha nao apaga a linha, e refeita uma vez, e nao entra em laco', async (t) => {
  const o = await montar(t);
  o.responder(null, 'boa');
  const falhar = () => { o.bater(); o.responder(new Error('tempo'), 'lixo'); };
  o.escutas['session.idle']();
  falhar();
  assert.deepStrictEqual(textos(o.no), ['sworn', 'boa']);
  falhar();
  assert.strictEqual(o.chamadas.length, 3, 'a falha e refeita sem esperar atividade');
  o.bater();
  assert.strictEqual(o.chamadas.length, 3, 'so uma vez');
  assert.deepStrictEqual(textos(o.no), ['sworn', 'boa (desatualizado)'], 'a 2a falha seguida aparece');
  o.escutas['session.idle']();
  falhar();
  assert.deepStrictEqual(textos(o.no), ['sworn', 'boa (desatualizado)'], 'e nao se acumula');
  o.escutas['session.idle']();
  o.bater();
  o.responder(null, 'nova');
  assert.deepStrictEqual(textos(o.no), ['sworn', 'nova']);
  o.escutas['session.idle']();
  falhar();
  o.bater();
  assert.strictEqual(o.chamadas.length, 7, 'depois de uma boa, a proxima falha tambem ganha a sua vez');
  o.p.session_id = 'ses_2';
  o.responder(new Error('tempo'), '');
  falhar();
  o.bater();
  assert.strictEqual(o.chamadas.length, 9, 'a sessao nova tem a vez dela');
  o.escutas['session.idle']();
  o.responder(new Error('tempo'), '');
  o.bater();
  assert.strictEqual(o.chamadas.length, 10, 'a atividade durante a medida que falhou nao se perde');
  assert.deepStrictEqual(textos(o.no), ['sworn', 'plano: não consegui ler'], 'sem linha boa antes, diz que nao leu');
});

test('painel: a troca de sessao apaga a linha da outra, e a resposta que era dela nao desenha', async (t) => {
  const o = await montar(t);
  o.responder(null, 'da 1');
  o.escutas['session.idle']();
  o.bater();
  o.p.session_id = 'ses_2';
  assert.deepStrictEqual(textos(o.no), [], 'some na troca, sem esperar o relogio');
  o.responder(null, 'da 1, atrasada');
  assert.deepStrictEqual(textos(o.no), [], 'a atrasada nao entra');
  o.bater();
  assert.deepStrictEqual(textos(o.no), []);
  o.responder(null, 'da 2');
  assert.deepStrictEqual(textos(o.no), ['sworn', 'da 2']);
  o.escutas['session.idle']();
  o.bater();
  o.p.session_id = 'ses_3';
  o.bater();
  assert.deepStrictEqual(textos(o.no), [], 'com a medida da outra ainda rodando, a linha dela sai no mesmo passo');
  assert.strictEqual(o.chamadas.length, 4, 'e nao abre a 2a ao mesmo tempo');
  o.responder(new Error('tempo'), '');
  o.bater();
  assert.strictEqual(o.chamadas.at(-1).args.at(-1), 'ses_3');
  o.responder(new Error('tempo'), '');
  assert.deepStrictEqual(textos(o.no), [], 'a falha da outra nao gasta a vez desta');
});

test('painel: sem node no PATH nao registra nada nem abre processo', async (t) => {
  const antes = process.env.PATH;
  t.after(() => { process.env.PATH = antes; });
  process.env.PATH = '';
  const o = {};
  await assert.rejects(montar(t, o), /sidebar_content/, 'nenhum slot foi registrado');
  assert.deepStrictEqual([o.chamadas.length, o.relogios.size, Object.keys(o.escutas).length], [0, 0, 0]);
});

test('painel: a lateral recebe a caixa pronta, e a linha so e lida dentro dela', async (t) => {
  // A TUI le a funcao devolvida no escopo dela: a linha mudava, o painel remontava e media de novo, em laco (1.19.5).
  const o = await montar(t);
  assert.strictEqual(typeof o.no, 'object');
  assert.strictEqual(o.no.tipo, 'box');
  assert.strictEqual(o.lidas, 0, 'a montagem nao le a linha');
});

test('painel: so mede de novo com atividade ou troca de sessao, e nunca duas vezes ao mesmo tempo', async (t) => {
  const o = await montar(t);
  o.escutas['message.updated']();
  o.bater();
  assert.strictEqual(o.chamadas.length, 1, 'a 1a ainda roda');
  o.responder(null, 'a');
  o.bater();
  assert.strictEqual(o.chamadas.length, 2, 'a atividade durante a medida nao se perde');
  o.responder(null, 'a');
  o.bater();
  assert.strictEqual(o.chamadas.length, 2, 'parada, nao abre processo');
  o.p.session_id = 'ses_2';
  o.bater();
  assert.strictEqual(o.chamadas.at(-1).args.at(-1), 'ses_2');
});

test('painel: ao sair da tela, o relogio e as escutas param, e a resposta atrasada nao desenha', async (t) => {
  const o = await montar(t);
  assert.strictEqual(o.relogios.size, 1);
  const [r] = o.relogios;
  assert.ok(r.solto && r.ms >= 2000, String(r.ms));
  o.limpar.forEach((f) => f());
  assert.strictEqual(o.relogios.size, 0);
  assert.deepStrictEqual(o.escutas, {});
  o.responder(null, 'atrasada');
  assert.deepStrictEqual(textos(o.no), []);
});

test('painel: o node vem so de pasta absoluta do PATH, nunca da pasta do projeto', async () => {
  const { acharNode } = await painel();
  const nome = process.platform === 'win32' ? 'node.exe' : 'node';
  const bin = path.dirname(escrever(TMP, 'bin/' + nome, ''));
  assert.strictEqual(acharNode(['', '.', 'rel', path.join(TMP, 'nada'), bin].join(path.delimiter)), path.join(bin, nome));
  const antes = process.cwd();
  process.chdir(bin);
  try { assert.strictEqual(acharNode(['.', path.join(TMP, 'nada')].join(path.delimiter)), null); } finally { process.chdir(antes); }
  escrever(TMP, 'bin/node', '');
  const real = Object.getOwnPropertyDescriptor(process, 'platform');
  const em = (plataforma) => {
    Object.defineProperty(process, 'platform', Object.assign({}, real, { value: plataforma }));
    try { return acharNode('"' + bin + '"'); } finally { Object.defineProperty(process, 'platform', real); }
  };
  if (process.platform === 'win32') assert.strictEqual(em('win32'), path.join(bin, nome), 'o PATH do Windows aceita a pasta entre aspas');
  assert.strictEqual(em('linux'), null, 'fora do Windows a aspa faz parte do nome da pasta');
  assert.strictEqual(acharNode(undefined), null);
});

test('painel: o modulo nao usa require: a TUI do OpenCode recusa ("async module is unsupported", 1.19.5)', () => {
  assert.doesNotMatch(fs.readFileSync(path.join(RAIZ, 'opencode', 'painel.mjs'), 'utf8'), /\brequire\(|createRequire/);
});

test('painel: o default e so { id, tui }: a 1.x recusa o modulo da TUI que tenha server', async () => {
  assert.deepStrictEqual(Object.keys((await painel()).default).sort(), ['id', 'tui']);
});
