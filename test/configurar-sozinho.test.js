'use strict';
// D1024 (etapa 4): a primeira edicao num repositorio sem projeto.json configura o sworn sozinha, com o lado rigoroso em
// cada duvida, e um projeto sem marcha aaa ganha os padroes que existem no disco. Tudo com linha dita e desfazer.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const comum = require('./lib/comum.js');
// a config do Claude de quem roda a suite nao se toca
const CONFIG = comum.pasta('configurar-cfg');
process.env.CLAUDE_CONFIG_DIR = CONFIG;
delete process.env.CI;
const automatico = require('../scripts/lib/automatico.js');
const ordens = require('../scripts/lib/ordens.js');
const projetoLib = require('../scripts/lib/projeto.js');
const { configurar, ligarAtualizacao, padroesAaa, AAA } = require('../scripts/lib/configurar-sozinho.js');

const PROJETO = '.claude/sworn/projeto.json';
const REGRAS = '.claude/sworn/regras.md';
let conta = 0;
// A hora de partida entra no id: o estado da sessao mora na temporaria da maquina, e um pid repetido acharia a marca de
// tentativa de outra rodada.
const RODADA = process.pid + '-' + Date.now().toString(36);
function sessao() { return 'cfg-' + RODADA + '-' + (++conta); }
function repo(arquivos) {
  const dir = comum.pasta('configurar');
  comum.repo(dir, Object.assign({ 'package.json': '{"scripts":{"test":"node --test"}}', 'a.js': '1' }, arquivos));
  return dir;
}
function edicao(dir, extra) {
  return Object.assign({ session_id: sessao(), cwd: dir, tool_name: 'Edit', tool_input: { file_path: path.join(dir, 'a.js') } }, extra);
}
const SEM_REDE = { atualizar: () => '' };
function agir(e, extra) { return configurar(e, Object.assign({}, SEM_REDE, extra)); }
function ha(dir, rel) { return fs.existsSync(path.join(dir, rel)); }
function ler(dir, rel) { return JSON.parse(fs.readFileSync(path.join(dir, rel || PROJETO), 'utf8')); }
function gravar(dir, rel, texto) {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), texto);
}

test('D1024: a primeira edicao grava projeto.json valido e regras.md, diz o que fez, e o desfazer tira os dois', () => {
  const dir = repo({ 'src/auth/login.js': '1', 'README.md': '# x', 'AGENTS.md': '# y' });
  const t = agir(edicao(dir));
  const p = ler(dir);
  assert.deepStrictEqual(projetoLib.validar(p).erros, []);
  assert.strictEqual(p.modeloDeAmeaca, 'publico');
  assert.strictEqual(p.marchaPadrao, 'padrao');
  assert.strictEqual(p.provaDePronto, 'npm test');
  assert.deepStrictEqual(p.marchas.aaa, ['**/auth/**']);
  assert.deepStrictEqual(p.fontesCanonicas, ['AGENTS.md'], 'o README de um clone nao vira fonte que manda');
  assert.deepStrictEqual(p.inferido, ['provaDePronto', 'fontesCanonicas', 'modeloDeAmeaca', 'quemDecide', 'marchas']);
  assert.strictEqual(fs.readFileSync(path.join(dir, REGRAS), 'utf8'),
    fs.readFileSync(path.join(__dirname, '..', 'modelos', 'regras.md'), 'utf8'));
  assert.match(t, /sworn \(automatico\): configurei o sworn neste projeto.*Desfazer: .*desfazer\.js/);
  assert.match(t, /escopo\.md/);
  assert.match(t, /\/sworn:init/);
  assert.strictEqual(automatico.desfazer(dir, 1).ok, true);
  assert.ok(!ha(dir, PROJETO) && !ha(dir, REGRAS));
  assert.strictEqual(agir(edicao(dir)), '', 'o que a pessoa desfez voltou');
  assert.ok(!ha(dir, PROJETO));
});

test('conjunto (D1031): a linha da configuracao manda declarar o escopo no lugar que vale no projeto', () => {
  // sem escopo nenhum, o lugar novo; com escopo so no antigo (a mudanca so roda na abertura do projeto ja configurado), o antigo
  assert.match(agir(edicao(repo())), /declare o escopo da tarefa em \.sworn\/escopo\.md\. Para ajustar/);
  const velho = repo();
  gravar(velho, '.claude/sworn/escopo.md', '**Objetivo:** x\n\n## Dentro\n- a.js\n');
  const t = agir(edicao(velho));
  assert.match(t, /declare o escopo da tarefa em \.claude\/sworn\/escopo\.md\. Para ajustar/);
  assert.ok(!/ em \.sworn\/escopo\.md/.test(t), t);
});

test('D1024: a pasta de dentro configura a raiz do repositorio, e o regras.md que ja existe fica', () => {
  const dir = repo({ 'sub/b.js': '1' });
  gravar(dir, REGRAS, '- ao a -> b\n');
  agir(edicao(path.join(dir, 'sub'), { tool_input: { file_path: 'b.js' } }));
  assert.ok(ha(dir, PROJETO) && !ha(dir, 'sub/' + PROJETO));
  assert.strictEqual(fs.readFileSync(path.join(dir, REGRAS), 'utf8'), '- ao a -> b\n');
});

test('D1024: nao configura quando a edicao nao e do dono do turno, nem fora de um repositorio de trabalho', () => {
  const casos = {
    subagente: { agent_id: 'x' },
    leitura: { tool_name: 'Read' },
    shell: { tool_name: 'Bash', tool_input: { command: 'ls' } },
    foraDaRaiz: { tool_input: { file_path: path.join(comum.pasta('configurar-fora'), 'x.js') } },
    semArquivo: { tool_input: {} }
  };
  for (const nome of Object.keys(casos)) {
    const dir = repo();
    assert.strictEqual(agir(edicao(dir, casos[nome])), '', nome);
    assert.ok(!ha(dir, '.claude'), nome);
  }
  const ci = repo();
  assert.strictEqual(agir(edicao(ci), { env: Object.assign({}, process.env, { CI: 'true' }) }), '', 'ci');
  const casa = repo();
  assert.strictEqual(agir(edicao(casa), { casa: casa }), '', 'pasta pessoal');
  assert.strictEqual(agir(edicao(casa), { casa: path.join(casa, 'usuario') }), '', 'acima da pasta pessoal');
  const semGit = comum.pasta('configurar-semgit');
  gravar(semGit, 'a.js', '1');
  assert.strictEqual(agir(edicao(semGit)), '', 'sem git');
  const arvore = comum.pasta('configurar-arvore');
  gravar(arvore, '.git', 'gitdir: x');
  gravar(arvore, 'a.js', '1');
  assert.strictEqual(agir(edicao(arvore)), '', 'arvore de trabalho de outro repositorio');
  for (const d of [ci, casa, semGit, arvore]) assert.ok(!ha(d, '.claude'));
});

test('D1024: o "nunca" gravado e o projeto.json ilegivel ficam como estao', () => {
  const nunca = repo();
  assert.strictEqual(ordens.recusarInit(nunca), true);
  assert.strictEqual(agir(edicao(nunca)), '');
  assert.ok(!ha(nunca, PROJETO));
  // o "nunca" dito na raiz vale para a pasta de dentro, e o dito na pasta de dentro vale para quem edita dela
  for (const onde of ['', 'sub']) {
    const dir = repo({ 'sub/b.js': '1' });
    assert.strictEqual(ordens.recusarInit(path.join(dir, onde)), true);
    assert.strictEqual(agir(edicao(path.join(dir, 'sub'), { tool_input: { file_path: 'b.js' } })), '', 'nunca em "' + onde + '"');
    assert.ok(!ha(dir, PROJETO));
  }
  const torto = repo();
  gravar(torto, PROJETO, '{torto');
  assert.strictEqual(agir(edicao(torto)), '');
  assert.strictEqual(fs.readFileSync(path.join(torto, PROJETO), 'utf8'), '{torto');
});

test('D1024: a falha ao gravar nao se repete na mesma sessao, e sobe para quem chama dizer', () => {
  const dir = repo();
  gravar(dir, '.claude/sworn', 'um arquivo no lugar da pasta');
  const e = edicao(dir);
  assert.throws(() => agir(e), (err) => ['EEXIST', 'ENOTDIR', 'ENOENT'].indexOf(err.code) !== -1);
  assert.strictEqual(agir(e), '');
});

test('D1024: projeto configurado sem marcha aaa ganha os padroes que existem no disco, uma vez e com desfazer', () => {
  const dir = repo({ 'src/auth.js': '1', 'manifest.json': '{}' });
  const base = Object.assign(projetoLib.montar({}, { modeloDeAmeaca: 'interno', quemDecide: 'x' }), { chaveMinha: 1 });
  gravar(dir, PROJETO, JSON.stringify(base, null, 2) + '\n');
  const t = agir(edicao(dir));
  assert.match(t, /\*\*\/auth\.\*.*\*\*\/manifest\.json/);
  assert.deepStrictEqual(ler(dir).marchas.aaa, ['**/auth.*', '**/manifest.json']);
  assert.deepStrictEqual(Object.assign(ler(dir), { marchas: null }), Object.assign({}, base, { marchas: null }), 'mudou outra chave');
  assert.strictEqual(automatico.desfazer(dir, 1).ok, true);
  assert.strictEqual(agir(edicao(dir)), '');
  assert.deepStrictEqual(ler(dir).marchas.aaa, []);
});

test('D1024: a marcha aaa escolhida, a desligada e a que nada casa ficam como estao', () => {
  const casos = [
    [{ 'src/auth.js': '1' }, { marchas: { aaa: ['x/**'], padrao: [], rapida: [] } }],
    [{ 'src/auth.js': '1' }, { automatico: { marcha: false } }],
    [{ 'src/auth.js': '1' }, { perfil: 'leve' }],
    [{}, {}]
  ];
  for (const [arquivos, muda] of casos) {
    const dir = repo(arquivos);
    const texto = JSON.stringify(Object.assign(projetoLib.montar({}, { modeloDeAmeaca: 'interno', quemDecide: 'x' }), muda));
    gravar(dir, PROJETO, texto);
    assert.strictEqual(agir(edicao(dir)), '', JSON.stringify(muda));
    assert.strictEqual(fs.readFileSync(path.join(dir, PROJETO), 'utf8'), texto);
  }
});

test('D1024: a atualizacao do plugin se liga junto com a configuracao nova, e so nela', () => {
  const dir = repo();
  let vezes = 0;
  const atualizar = () => { vezes++; return 'linha da atualizacao'; };
  assert.match(agir(edicao(dir), { atualizar }), /configurei[\s\S]*\nlinha da atualizacao$/);
  agir(edicao(dir), { atualizar });
  // acrescentar os padroes aaa a um projeto ja configurado tambem nao a chama
  const aaa = repo({ 'src/auth.js': '1' });
  gravar(aaa, PROJETO, JSON.stringify(projetoLib.montar({}, { modeloDeAmeaca: 'interno', quemDecide: 'x' })));
  assert.match(agir(edicao(aaa), { atualizar }), /auth/);
  assert.strictEqual(vezes, 1);
  const quebra = agir(edicao(repo()), { atualizar: () => { throw new Error('x'); } });
  assert.match(quebra, /configurei/, 'a falha da atualizacao calou a configuracao');
});

const SOURCE = { source: 'git', url: 'https://github.com/fulano/sworn.git' };
/** Uma pasta de config do Claude, com o marketplace instalado e o settings.json dado. */
function maquina(settings) {
  const dir = comum.pasta('configurar-maq');
  gravar(dir, 'plugins/known_marketplaces.json', JSON.stringify({ 'sworn-local': { source: SOURCE } }));
  if (settings !== undefined) gravar(dir, 'settings.json', typeof settings === 'string' ? settings : JSON.stringify(settings));
  return { dir: dir, env: comum.ambiente({ CLAUDE_CONFIG_DIR: dir, SWORN_PONTE: '' }), ligada: function () {
    return ler(dir, 'settings.json').extraKnownMarketplaces['sworn-local'].autoUpdate;
  } };
}

test('D1024: a atualizacao de verdade liga uma vez por maquina, e o que a pessoa desligou nao volta', () => {
  const m = maquina({ model: 'x' });
  const linha = ligarAtualizacao(m.env);
  assert.match(linha, /^sworn \(automatico\): liguei a atualizacao.*Desfazer: \/plugin/);
  assert.ok(/^[\x20-\x7E]*$/.test(linha), linha);
  assert.strictEqual(m.ligada(), true);
  assert.strictEqual(ler(m.dir, 'settings.json').model, 'x', 'o resto do settings.json fica');
  // a pessoa desligou tirando a chave: a marca da maquina segura
  gravar(m.dir, 'settings.json', '{}');
  assert.strictEqual(ligarAtualizacao(m.env), '');
  assert.deepStrictEqual(ler(m.dir, 'settings.json'), {});

  const falso = maquina({ extraKnownMarketplaces: { 'sworn-local': { source: SOURCE, autoUpdate: false } } });
  assert.strictEqual(ligarAtualizacao(falso.env), '');
  assert.strictEqual(falso.ligada(), false, 'religou o que a pessoa desligou');
  // o desligado pela tela do /plugin fica no known_marketplaces.json
  const tela = maquina({});
  gravar(tela.dir, 'plugins/known_marketplaces.json', JSON.stringify({ 'sworn-local': { source: SOURCE, autoUpdate: false } }));
  assert.strictEqual(ligarAtualizacao(tela.env), '');
  assert.deepStrictEqual(ler(tela.dir, 'settings.json'), {}, 'religou o que a pessoa desligou na tela');
  const ja = maquina({ extraKnownMarketplaces: { 'sworn-local': { source: SOURCE, autoUpdate: true } } });
  assert.strictEqual(ligarAtualizacao(ja.env), '', 'ja ligada: nada a contar');
  const rodar = (maq) => comum.rodar('scripts/ligar-atualizacao.js', ['--gravar', '--sozinho'], { env: maq.env });
  gravar(ja.dir, 'plugins/known_marketplaces.json', JSON.stringify({ 'sworn-local': { source: SOURCE, autoUpdate: false } }));
  assert.match(rodar(ja).stdout, /^JA LIGADA/, 'o settings.json manda');
  // o arquivo onde a tela grava a escolha nao se le: nao se sabe se a pessoa desligou
  const cego = maquina({ extraKnownMarketplaces: { 'sworn-local': { source: SOURCE } } });
  const conhecidos = path.join(cego.dir, 'plugins', 'known_marketplaces.json');
  for (const estraga of [() => fs.writeFileSync(conhecidos, '{torto'), () => { fs.unlinkSync(conhecidos); fs.mkdirSync(conhecidos); }]) {
    estraga();
    const r = rodar(cego);
    assert.strictEqual(r.status, 1, r.stdout);
    assert.match(r.stdout, /nao sei se a atualizacao foi desligada/);
    assert.strictEqual(cego.ligada(), undefined, 'ligou sem saber');
  }
});

test('D1024: a atualizacao que falha nao toca no settings.json e tenta de novo depois; pela ponte, nada', () => {
  const m = maquina('{torto');
  assert.strictEqual(ligarAtualizacao(m.env), '');
  assert.strictEqual(fs.readFileSync(path.join(m.dir, 'settings.json'), 'utf8'), '{torto');
  gravar(m.dir, 'settings.json', '{}');
  assert.notStrictEqual(ligarAtualizacao(m.env), '', 'a falha gastou a vez da maquina');
  const ponte = maquina({});
  assert.strictEqual(ligarAtualizacao(Object.assign({}, ponte.env, { SWORN_PONTE: '1' })), '');
  assert.deepStrictEqual(ler(ponte.dir, 'settings.json'), {});
});

test('D1024: o aviso da abertura cala na pasta de dentro de um repositorio ja configurado', () => {
  const m = maquina({});
  const raiz = repo({ 'sub/b.js': '1' });
  const aviso = () => ordens.avisoDoInit(path.join(raiz, 'sub'), null, { env: m.env });
  assert.match(aviso(), /primeira edicao o configura sozinha/);
  gravar(raiz, PROJETO, '{}');
  assert.strictEqual(aviso(), '');
});

test('D1024: desfeita a configuracao, a edicao nao a repete e o aviso nao promete que ela volta', () => {
  const m = maquina({});
  const dir = repo();
  assert.notStrictEqual(agir(edicao(dir), { env: m.env }), '');
  assert.strictEqual(automatico.desfazer(dir, 1).ok, true);
  assert.strictEqual(agir(edicao(dir), { env: m.env }), '');
  const t = ordens.avisoDoInit(dir, null, { env: m.env });
  assert.ok(t.indexOf('o configura sozinha') === -1, t);
  assert.match(t, /portoes de escopo e de\nintocaveis ficam desligados/);
  assert.match(t, /foi desfeita[\s\S]*nao se repete[\s\S]*\/sworn:init/);
  assert.match(t, /recusar-init\.js/);
  assert.ok(/^[\x20-\x7e\n]+$/.test(t), t);
});

test('D1024: a lista do "nunca" que nao se le conta como "nunca"', () => {
  const m = maquina({});
  const raiz = repo();
  assert.strictEqual(ordens.initRecusado(raiz, m.env), false);
  assert.strictEqual(ordens.recusarInit(raiz, m.env), true);
  assert.strictEqual(ordens.initRecusado(raiz, m.env), true);
  assert.strictEqual(ordens.initRecusado(repo(), m.env), false, 'o nunca de um projeto nao vale para o outro');
  for (const torto of ['{torto', '{}', 'null']) {
    fs.writeFileSync(ordens.arquivoDaRecusa(m.env), torto);
    assert.strictEqual(ordens.initRecusado(repo(), m.env), true, torto);
    assert.strictEqual(ordens.recusarInit(repo(), m.env), false, 'gravou por cima: ' + torto);
    assert.strictEqual(fs.readFileSync(ordens.arquivoDaRecusa(m.env), 'utf8'), torto);
  }
  fs.writeFileSync(ordens.arquivoDaRecusa(m.env), '\uFEFF{"raizes":[]}');
  assert.strictEqual(ordens.initRecusado(repo(), m.env), false, 'com BOM se le');
  const presa = maquina({});
  fs.mkdirSync(ordens.arquivoDaRecusa(presa.env), { recursive: true });
  assert.strictEqual(ordens.initRecusado(repo(), presa.env), true, 'a que existe e nao abre');
});

test('D1024: com a lista de arquivos cortada, todos os padroes aaa entram', () => {
  assert.deepStrictEqual(padroesAaa({ arquivos: ['a.js'], incompleta: true }), AAA);
  assert.deepStrictEqual(padroesAaa({ arquivos: ['a.js'], incompleta: false }), []);
});

test('D1024: o gancho da edicao diz a linha, e a falha ao gravar tambem, sem derrubar a edicao', () => {
  const env = ambienteDe('g');
  const rodar = function (dir) {
    const r = comum.ganchoComoProcesso('scripts/marcar-trabalho.js', edicao(dir), { cwd: dir, env: env });
    assert.strictEqual(r.status, 0, r.stderr);
    return (r.json && r.json.hookSpecificOutput.additionalContext) || '';
  };
  const dir = repo();
  assert.match(rodar(dir), /sworn \(automatico\): configurei o sworn neste projeto/);
  assert.ok(ha(dir, PROJETO));
  const preso = repo({ '.claude': 'um arquivo no lugar da pasta' });
  const t = rodar(preso);
  assert.match(t, /a configuracao automatica nao rodou inteira \(.+\)\. Rode \/sworn:init/);
  assert.ok(/^[\n\x20-\x7E]*$/.test(t), t);
});

// Prova ao vivo (2026-12-24): na primeira edicao o portao de escopo mandava rodar o /sworn:init e, logo depois, a
// edicao configurava o projeto; e a linha do que foi feito so ia ao modelo, que nao a repetiu ao dono.
test('D1024: a linha do que a edicao configurou vai ao dono (systemMessage) e o agente recebe a ordem de contar', () => {
  const env = ambienteDe('d');
  const dir = repo();
  const e = edicao(dir);
  const rodar = () => {
    const r = comum.ganchoComoProcesso('scripts/marcar-trabalho.js', e, { cwd: dir, env: env });
    assert.strictEqual(r.status, 0, r.stderr);
    return r.json || {};
  };
  const j = rodar();
  assert.match(j.systemMessage, /^sworn \(automatico\): configurei o sworn neste projeto .*Desfazer: node .*desfazer\.js"? 1\. Desligar: "init": false/);
  assert.ok(j.hookSpecificOutput.additionalContext.indexOf(
    'Diga ao dono, no fim desta resposta, o que o sworn fez sozinho neste projeto:\n' + j.systemMessage) !== -1,
  j.hookSpecificOutput.additionalContext);
  // a edicao seguinte nao fez nada sozinha: nada vai ao dono
  assert.strictEqual(rodar().systemMessage, undefined);
  // a falha tambem chega ao dono, e o agente nao recebe ordem de contar o que nao foi feito
  const preso = repo({ '.claude': 'um arquivo no lugar da pasta' });
  const r = comum.ganchoComoProcesso('scripts/marcar-trabalho.js', edicao(preso), { cwd: preso, env: env });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.ok(r.json, 'o gancho nao devolveu JSON. stderr: ' + r.stderr);
  assert.match(r.json.systemMessage, /^sworn: a configuracao automatica nao rodou inteira/);
  assert.ok(r.json.hookSpecificOutput.additionalContext.indexOf('Diga ao dono') === -1);
});

// O que o portao de escopo diz ao dono na edicao `e`, com o ambiente `env` (e `outro` por cima); '' quando cala.
function portaoDe(env) {
  return (e, outro) => {
    const r = comum.ganchoComoProcesso('scripts/portao-escopo.js', e, { cwd: e.cwd, env: Object.assign({}, env, outro) });
    assert.strictEqual(r.status, 0, r.stderr);
    return (r.json && r.json.systemMessage) || '';
  };
}
function escrita(dir, extra) {
  return edicao(dir, Object.assign({ tool_name: 'Write',
    tool_input: { file_path: path.join(dir, 'b.js'), content: '2' } }, extra));
}
const MANDA = /nao tem \.claude\/sworn\/projeto\.json\. Rode \/sworn:init/;
// O estado da sessao numa pasta so deste teste: na temporaria da maquina, um pid repetido acharia a marca de outra rodada.
function ambienteDe(nome, extra) {
  return comum.ambiente(Object.assign({ CLAUDE_CONFIG_DIR: comum.pasta('configurar-' + nome), SWORN_PONTE: '1', CI: '',
    SWORN_TMP: comum.pasta('configurar-estado-' + nome) }, extra));
}

test('D1024: o portao de escopo nao manda rodar o /sworn:init na edicao que vai configurar o projeto', () => {
  const env = ambienteDe('p');
  const portao = portaoDe(env);
  // vai configurar: calado. Na mesma sessao, o projeto ainda sem configuracao quer dizer que ela nao veio: o aviso sai, uma vez
  const e = escrita(repo());
  assert.strictEqual(portao(e), '');
  assert.match(portao(e), MANDA);
  assert.strictEqual(portao(e), '');
  // onde a edicao nao configura, o aviso sai ja na primeira: no CI, com o "nunca" e fora do git
  assert.match(portao(escrita(repo()), { CI: 'true' }), MANDA);
  const nunca = repo();
  assert.strictEqual(ordens.recusarInit(nunca, env), true);
  assert.match(portao(escrita(nunca)), MANDA);
  const solta = comum.pasta('configurar-solta');
  fs.writeFileSync(path.join(solta, 'a.js'), '1');
  assert.match(portao(escrita(solta)), MANDA);
  // edicao de subagente nao configura
  assert.match(portao(escrita(repo(), { agent_id: 'a1' })), MANDA);
  // o projeto.json que existe e nao se le nao e "vai configurar": o aviso de ilegivel sai ja na primeira
  const quebrado = repo();
  gravar(quebrado, PROJETO, '{');
  assert.match(portao(escrita(quebrado)), /projeto\.json existe mas nao se le/);
});

test('D1024: o silencio do portao vale uma vez por sessao, e o estado que nao grava nao cala o aviso', () => {
  const tmp = comum.pasta('configurar-tmp');
  const portao = portaoDe(ambienteDe('s', { SWORN_TMP: tmp }));
  // o fecho do turno carrega a marca: na sessao de uma edicao por turno, a configuracao que nao veio faz o aviso sair
  // na edicao seguinte, e nao nunca
  const e = escrita(repo());
  assert.strictEqual(portao(e), '');
  const arquivo = path.join(tmp, 'sworn', e.session_id + '.json');
  const s = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
  assert.strictEqual(s.esperouConfig, true);
  fs.writeFileSync(arquivo, JSON.stringify(require('../scripts/lib/estado.js').camposDaSessao(s)));
  assert.match(portao(e), MANDA);
  assert.strictEqual(portao(e), '');
  // o estado que nao grava nao guarda o "ja calei": o aviso sai em toda edicao, como antes da D1024 (D420/PT-03)
  const preso = path.join(tmp, 'e-um-arquivo');
  fs.writeFileSync(preso, 'x');
  const f = escrita(repo());
  assert.match(portao(f, { SWORN_TMP: preso }), MANDA);
  assert.match(portao(f, { SWORN_TMP: preso }), MANDA);
});

test('D1024: o projeto.json gravado por outra sessao durante a varredura fica como ela o deixou', () => {
  const varredura = require('../scripts/lib/varredura.js');
  const listar = varredura.listar;
  const durante = (dir, texto) => {
    varredura.listar = function () { gravar(dir, PROJETO, texto); return listar.apply(this, arguments); };
    try { return agir(edicao(dir)); } finally { varredura.listar = listar; }
  };
  const dela = JSON.stringify({ provaDePronto: 'dela' });
  const semNada = repo({ 'src/auth/login.js': '1' });
  assert.strictEqual(durante(semNada, dela), '');
  assert.strictEqual(fs.readFileSync(path.join(semNada, PROJETO), 'utf8'), dela, 'a configuracao nova passou por cima');
  const semMarcha = repo({ 'src/auth/login.js': '1' });
  gravar(semMarcha, PROJETO, JSON.stringify({ versaoConfig: 1, marchas: { aaa: [], padrao: [], rapida: [] } }));
  assert.strictEqual(durante(semMarcha, dela), '');
  assert.strictEqual(fs.readFileSync(path.join(semMarcha, PROJETO), 'utf8'), dela, 'a marcha passou por cima');
});

// ---------------------------------------------------- #57 (D1031): o escopo sai de .claude/sworn/ e vai para .sworn/

const { migrarEscopo } = require('../scripts/lib/configurar-sozinho.js');
const ESC57 = (objetivo) => '**Objetivo:** ' + objetivo + '\n\n## Dentro\n- a.js\n';
const ANTIGO57 = '.claude/sworn/escopo.md';
const NOVO57 = '.sworn/escopo.md';
function configurado(arquivos, projeto) {
  return repo(Object.assign({ [PROJETO]: JSON.stringify(Object.assign({ versaoConfig: 1 }, projeto)) }, arquivos));
}
function texto(dir, rel) { return fs.readFileSync(path.join(dir, rel), 'utf8'); }
// Revisao cega (D1031): o projeto que fica no lugar antigo ouve por que, em frase fixa, sem nome nem texto do repositorio
const ITEM57 = 'sworn: o escopo da tarefa segue em .claude/sworn/ e nao mudou sozinho para .sworn/: um item dele nao e arquivo comum ' +
  'do projeto (link, pasta no lugar de arquivo, arquivo de mais de 1 MB ou sem leitura). Mude a mao quando puder.';
const DEMAIS57 = 'sworn: o escopo da tarefa segue em .claude/sworn/ e nao mudou sozinho para .sworn/: ha mais de 200 frentes. ' +
  'Mude a mao quando puder.';

test('#57: o escopo e as frentes do lugar antigo mudam para .sworn/, com a linha dita, e o desfazer os devolve', () => {
  const dir = configurado({ [ANTIGO57]: ESC57('raiz'), '.claude/sworn/escopos/f1.md': ESC57('um'),
    '.claude/sworn/escopos/f2.md': ESC57('dois'), '.claude/sworn/escopos/notas.txt': 'fica' });
  const s = sessao();
  const t = migrarEscopo(dir, ler(dir), s);
  assert.match(t, /sworn \(automatico\): mudei o escopo da tarefa de \.claude\/sworn\/ para \.sworn\/ \(3 arquivos\)/);
  assert.match(t, /Desfazer: .*desfazer\.js.* Desligar: "init": false/);
  assert.strictEqual(texto(dir, NOVO57), ESC57('raiz'));
  assert.strictEqual(texto(dir, '.sworn/escopos/f1.md'), ESC57('um'));
  assert.strictEqual(texto(dir, '.sworn/escopos/f2.md'), ESC57('dois'));
  assert.ok(!ha(dir, ANTIGO57) && !ha(dir, '.claude/sworn/escopos/f1.md') && !ha(dir, '.claude/sworn/escopos/f2.md'));
  assert.ok(ha(dir, '.claude/sworn/escopos/notas.txt'), 'o que nao e frente fica onde estava');
  assert.strictEqual(migrarEscopo(dir, ler(dir), sessao()), '', 'ja mudado: nada a fazer');
  const n = automatico.acoes(dir).filter((a) => a.assunto === 'escopo')[0].n;
  assert.strictEqual(automatico.desfazer(dir, n).ok, true);
  assert.strictEqual(texto(dir, ANTIGO57), ESC57('raiz'));
  assert.ok(!ha(dir, NOVO57) && !ha(dir, '.sworn/escopos/f1.md'));
  assert.strictEqual(migrarEscopo(dir, ler(dir), sessao()), '', 'o que a pessoa desfez nao volta');
  assert.ok(ha(dir, ANTIGO57) && !ha(dir, NOVO57));
  fs.writeFileSync(path.join(dir, '.claude/sworn/escopos/f3.md'), 'x'.repeat(1024 * 1024 + 1));
  assert.strictEqual(migrarEscopo(dir, ler(dir), sessao()), '', 'quem desfez tambem nao ouve o aviso do que nao muda');
});

test('#57: nao muda com a peca desligada, sem escopo antigo, nem com escopo ja no lugar novo', () => {
  const desligada = configurado({ [ANTIGO57]: ESC57('raiz') }, { automatico: { init: false } });
  assert.strictEqual(migrarEscopo(desligada, ler(desligada), sessao()), '');
  assert.ok(ha(desligada, ANTIGO57) && !ha(desligada, NOVO57));
  const tudoDesligado = configurado({ [ANTIGO57]: ESC57('raiz') }, { automatico: false });
  assert.strictEqual(migrarEscopo(tudoDesligado, ler(tudoDesligado), sessao()), '');
  assert.ok(ha(tudoDesligado, ANTIGO57) && !ha(tudoDesligado, NOVO57));
  const semProjeto = configurado({ [ANTIGO57]: ESC57('raiz') });
  assert.strictEqual(migrarEscopo(semProjeto, null, sessao()), '', 'sem o projeto.json lido, nao mexe');
  assert.ok(ha(semProjeto, ANTIGO57));
  const semAntigo = configurado({});
  assert.strictEqual(migrarEscopo(semAntigo, ler(semAntigo), sessao()), '');
  assert.ok(!ha(semAntigo, NOVO57));
  const comNovo = configurado({ [ANTIGO57]: ESC57('velho'), [NOVO57]: ESC57('novo') });
  assert.strictEqual(migrarEscopo(comNovo, ler(comNovo), sessao()), '');
  assert.strictEqual(texto(comNovo, NOVO57), ESC57('novo'));
  assert.strictEqual(texto(comNovo, ANTIGO57), ESC57('velho'), 'o antigo que sobrou nao se apaga sozinho');
});

test('#57 (caso hostil): a pasta de frentes antiga que e link para fora do projeto nao e copiada, e nada muda', () => {
  const dir = configurado({ [ANTIGO57]: ESC57('raiz') });
  const fora = comum.pasta('configurar-fora');
  fs.writeFileSync(path.join(fora, 'segredo.md'), '**Objetivo:** texto de fora do projeto\n');
  try { fs.symlinkSync(fora, path.join(dir, '.claude', 'sworn', 'escopos'), 'junction'); } catch (e) { return; }
  assert.strictEqual(migrarEscopo(dir, ler(dir), sessao()), ITEM57, 'com um arquivo que nao e do projeto no meio, nada muda');
  assert.ok(ha(dir, ANTIGO57) && !ha(dir, NOVO57) && !ha(dir, '.sworn/escopos/segredo.md'));
  assert.ok(ha(fora, 'segredo.md'), 'o arquivo de fora segue onde estava');
});

test('#57 (caso hostil): frente grande demais ou escopo.md que e pasta: nada muda', () => {
  const grande = configurado({ [ANTIGO57]: ESC57('raiz'), '.claude/sworn/escopos/f1.md': 'x'.repeat(1024 * 1024 + 1) });
  assert.strictEqual(migrarEscopo(grande, ler(grande), sessao()), ITEM57);
  assert.ok(ha(grande, ANTIGO57) && !ha(grande, NOVO57) && !ha(grande, '.sworn/escopos/f1.md'));
  const pasta = configurado({ '.claude/sworn/escopos/f1.md': ESC57('um') });
  fs.mkdirSync(path.join(pasta, ANTIGO57), { recursive: true });
  assert.strictEqual(migrarEscopo(pasta, ler(pasta), sessao()), ITEM57);
  assert.ok(ha(pasta, '.claude/sworn/escopos/f1.md') && !ha(pasta, '.sworn/escopos/f1.md'));
});

test('#57: com uma frente ja no lugar novo, o escopo.md antigo que sobrou nao se mistura a ela', () => {
  const dir = configurado({ [ANTIGO57]: ESC57('velho'), '.claude/sworn/escopos/f2.md': ESC57('dois'), '.sworn/escopos/f1.md': ESC57('um') });
  assert.strictEqual(migrarEscopo(dir, ler(dir), sessao()), '', 'o lugar novo ja vale: nada muda sozinho');
  assert.ok(ha(dir, ANTIGO57) && ha(dir, '.claude/sworn/escopos/f2.md'));
  assert.ok(!ha(dir, NOVO57) && !ha(dir, '.sworn/escopos/f2.md'));
});

// Revisao cega (ronda 2): o limite conta as frentes, como o aviso diz; o escopo.md da raiz nao entra na conta
test('#57 (caso hostil): frentes demais (201) nao mudam; com 200, mais o escopo.md, mudam', () => {
  const frentes = (n) => {
    const o = { [ANTIGO57]: ESC57('raiz') };
    for (let i = 1; i <= n; i++) o['.claude/sworn/escopos/f' + i + '.md'] = ESC57('f' + i);
    return o;
  };
  const demais = configurado(frentes(201));
  assert.strictEqual(migrarEscopo(demais, ler(demais), sessao()), DEMAIS57);
  assert.ok(ha(demais, ANTIGO57) && !ha(demais, NOVO57) && !ha(demais, '.sworn/escopos/f1.md'));
  const noLimite = configurado(frentes(200));
  assert.match(migrarEscopo(noLimite, ler(noLimite), sessao()), /\(201 arquivos\)/);
  assert.ok(!ha(noLimite, ANTIGO57) && ha(noLimite, NOVO57) && ha(noLimite, '.sworn/escopos/f200.md'));
});

test('#57: quem desligou a peca, ou nao tem o projeto.json lido, nao ouve o aviso do que nao mudou; a gravacao que falha lanca', () => {
  const grande = (projeto) => configurado({ [ANTIGO57]: ESC57('raiz'), '.claude/sworn/escopos/f1.md': 'x'.repeat(1024 * 1024 + 1) }, projeto);
  const desligada = grande({ automatico: { init: false } });
  assert.strictEqual(migrarEscopo(desligada, ler(desligada), sessao()), '');
  const semProjeto = grande();
  assert.strictEqual(migrarEscopo(semProjeto, null, sessao()), '');
  // o lugar novo que nao se grava (um arquivo chamado .sworn no caminho): o erro sobe a quem chama, que o diz
  const travado = configurado({ [ANTIGO57]: ESC57('raiz'), '.sworn': 'isto e um arquivo\n' });
  assert.throws(() => migrarEscopo(travado, ler(travado), sessao()));
  assert.strictEqual(texto(travado, ANTIGO57), ESC57('raiz'), 'o antigo segue inteiro');
});

test('#57 (caso hostil): a frente que e link para um arquivo de dentro do projeto nao e copiada, e nada muda', () => {
  const dir = configurado({ [ANTIGO57]: ESC57('raiz'), 'segredo.env': 'CHAVE=1\n' });
  fs.mkdirSync(path.join(dir, '.claude', 'sworn', 'escopos'), { recursive: true });
  // no Windows o link de arquivo pede privilegio: sem ele este caso nao roda aqui
  try { fs.symlinkSync(path.join(dir, 'segredo.env'), path.join(dir, '.claude', 'sworn', 'escopos', 'f1.md'), 'file'); } catch (e) { return; }
  assert.strictEqual(migrarEscopo(dir, ler(dir), sessao()), ITEM57);
  assert.ok(ha(dir, ANTIGO57) && !ha(dir, NOVO57) && !ha(dir, '.sworn/escopos/f1.md'));
});
