'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const comum = require('./lib/comum.js');

const RAIZ = path.join(__dirname, '..');
const INSTALAR = path.join(RAIZ, 'scripts', 'instalar.js');
const PASTA = path.join(__dirname, 'fixtures', 'harness');
const fixture = (nome) => JSON.parse(fs.readFileSync(path.join(PASTA, nome + '.json'), 'utf8'));

// Projeto, pasta pessoal e estado da ponte, todos numa pasta temporaria do teste.
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-instalar-'));
process.env.SWORN_TMP = path.join(TMP, 'estado');
test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));
const instalar = require('../scripts/instalar.js');
const ponte = require('../scripts/ponte.js');
const harnessLib = require('../scripts/lib/harness.js');

let n = 0;
function pastas() {
  n += 1;
  const projeto = path.join(TMP, 'proj' + n);
  const home = path.join(TMP, 'conta' + n);
  fs.mkdirSync(projeto, { recursive: true });
  fs.mkdirSync(home, { recursive: true });
  return { projeto, home, raiz: RAIZ };
}
const lerJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const comandos = (grupos) => grupos.flatMap((g) => g.hooks.map((h) => h.command));
const grupoDo = (grupos, script) => grupos.find((g) => comandos([g]).some((c) => c.split(' ').includes(script)));
const PONTE = 'node "' + path.join(RAIZ, 'scripts', 'ponte.js').replace(/\\/g, '/') + '"';

test('instalar: o Codex ganha .codex/hooks.json com a ponte em cada portao dos eventos que ele dispara', () => {
  const p = pastas();
  const r = instalar.instalar('codex', p);
  const arq = path.join(p.projeto, '.codex', 'hooks.json');
  const cfg = lerJson(arq).hooks;
  assert.deepStrictEqual(Object.keys(cfg).sort(),
    ['PostToolUse', 'PreToolUse', 'SessionEnd', 'SessionStart', 'Stop', 'SubagentStart', 'SubagentStop',
      'UserPromptSubmit']);
  assert.deepStrictEqual(comandos(cfg.SessionStart), [PONTE + ' codex abertura']);
  assert.ok(grupoDo(cfg.PreToolUse, 'portao-escopo').matcher.split('|').includes('apply_patch'));
  // D768: o shell pode trazer o apply_patch; o Codex chama a trava 4 para ele, e a ponte so roda os arquivos do patch.
  assert.ok(grupoDo(cfg.PreToolUse, 'portao-escopo').matcher.split('|').includes('Bash'));
  // A ponte roda o portao com o timeout do hooks.json; o do harness tem folga para o node a mais.
  assert.strictEqual(grupoDo(cfg.PreToolUse, 'portao-shell').hooks.find((h) => h.command.endsWith(' portao-shell'))
    .timeout, 45);
  // O Codex corta o SessionEnd em 3 s e avisa o usuario em toda sessao quando o arquivo pede mais (D1011).
  for (const g of cfg.SessionEnd) for (const h of g.hooks) assert.strictEqual(h.timeout, 3, h.command);
  assert.ok(r.gravados.includes(arq), r.gravados.join('\n'));
});

test('instalar: no Codex, o hooks.json do usuario guarda o resto, e instalar de novo nao dobra os ganchos', () => {
  const p = pastas();
  const arq = path.join(p.projeto, '.codex', 'hooks.json');
  fs.mkdirSync(path.dirname(arq), { recursive: true });
  fs.writeFileSync(arq, JSON.stringify({ meu: { name: 'x' },
    hooks: { Stop: [{ hooks: [{ type: 'command', command: 'node meu.js' }] }] } }));
  instalar.instalar('codex', p);
  instalar.instalar('codex', p);
  const cfg = lerJson(arq);
  assert.deepStrictEqual(cfg.meu, { name: 'x' });
  assert.deepStrictEqual(comandos(cfg.hooks.Stop), ['node meu.js', PONTE + ' codex portao-fecho']);
  assert.strictEqual(comandos(cfg.hooks.PreToolUse).filter((c) => c.endsWith(' portao-escopo')).length, 1);
});

test('instalar: hooks.json que nao e JSON nao e sobrescrito; vira passo', () => {
  const p = pastas();
  const arq = path.join(p.projeto, '.codex', 'hooks.json');
  fs.mkdirSync(path.dirname(arq), { recursive: true });
  fs.writeFileSync(arq, '{ quebrado');
  const r = instalar.instalar('codex', p);
  assert.strictEqual(fs.readFileSync(arq, 'utf8'), '{ quebrado');
  assert.ok(r.passos.some((s) => s.includes(arq)), r.passos.join('\n'));
});

// Pendencia #27: o default serve as duas versoes ({id, setup} na 2.x, server() na 1.x). O 1.19.5 recusa o
// arquivo inteiro se houver default sem server(), e com server() ignora os nomeados: o stub so reexporta o default.
test('instalar: o OpenCode ganha .opencode/plugins/sworn.js, que reexporta so o default (serve a 1.x e a 2.x)', () => {
  const p = pastas();
  instalar.instalar('opencode', p);
  const stub = fs.readFileSync(path.join(p.projeto, '.opencode', 'plugins', 'sworn.js'), 'utf8');
  const alvo = pathToFileURL(path.join(RAIZ, 'opencode', 'sworn.mjs')).href;
  assert.ok(stub.includes("export { default } from '" + alvo + "'"), stub);
  assert.ok(!stub.includes('SwornPlugin'), stub);
});

test('instalar: o arquivo de instrucoes ganha o bloco que manda conferir, um por harness, sem apagar o resto', () => {
  const p = pastas();
  fs.writeFileSync(path.join(p.projeto, 'AGENTS.md'), '# Meu projeto\n\nregra minha\n');
  instalar.instalar('codex', p);
  instalar.instalar('codex', p);
  instalar.instalar('opencode', p);
  instalar.instalar('opencode', p);
  const t = fs.readFileSync(path.join(p.projeto, 'AGENTS.md'), 'utf8');
  assert.ok(t.startsWith('# Meu projeto\n\nregra minha\n'), t);
  for (const h of ['codex', 'opencode']) assert.strictEqual(t.split('<!-- sworn:ligar ' + h).length - 1, 1, h);
  assert.ok(t.includes('instalar.js" --conferir codex'), t);
  assert.ok(t.includes('instalar.js" --conferir opencode'), t);
});

// D1011: o git do Windows entrega o AGENTS.md com \r\n, e o fim do bloco so era achado com \n: cada instalacao punha mais um.
test('instalar: no arquivo de instrucoes com quebra do Windows o bloco e trocado, e o que ja dobrou volta a um so', () => {
  const p = pastas();
  const arq = path.join(p.projeto, 'AGENTS.md');
  const meu = '# Meu projeto\r\n\r\nregra minha\r\n';
  fs.writeFileSync(arq, meu);
  instalar.instalar('codex', p);
  const um = fs.readFileSync(arq, 'utf8');
  assert.ok(um.startsWith(meu), um);
  assert.doesNotMatch(um, /(?<!\r)\n/, 'o bloco segue a quebra do arquivo');
  const bloco = um.slice(um.indexOf('<!-- sworn:ligar codex'));
  instalar.instalar('codex', p);
  assert.strictEqual(fs.readFileSync(arq, 'utf8'), um);
  fs.writeFileSync(arq, um + 'outra regra\r\n' + bloco.trimEnd());
  instalar.instalar('codex', p);
  assert.strictEqual(fs.readFileSync(arq, 'utf8'), um + 'outra regra\r\n');
});

// D1011: a abertura sem o fechamento casava com o fechamento do bloco seguinte, e o que estava entre os dois sumia.
test('instalar: o bloco que perdeu a linha de fechamento nao leva junto o texto do usuario', () => {
  const p = pastas();
  const arq = path.join(p.projeto, 'AGENTS.md');
  const meu = '<!-- sworn:ligar codex (velho) -->\nresto do bloco\n\nregra minha\n';
  fs.writeFileSync(arq, meu);
  for (let i = 0; i < 3; i++) instalar.instalar('codex', p);
  const t = fs.readFileSync(arq, 'utf8');
  assert.ok(t.startsWith(meu), t);
  assert.strictEqual(t.split('<!-- /sworn:ligar codex').length - 1, 1);
});

// D1011: o erro de leitura que nao e "nao existe" (arquivo preso, sem permissao) contava como arquivo vazio, e a
// gravacao seguinte trocava o conteudo do usuario pelo do sworn.
test('instalar: o arquivo do usuario que existe e nao se le fica como esta, e o passo diz qual', () => {
  const casos = [
    ['codex', (p) => path.join(p.projeto, 'AGENTS.md'), 'regra minha\n'],
    ['codex', (p) => path.join(p.projeto, '.codex', 'hooks.json'), '{"meu":1}\n'],
  ];
  const ler = fs.readFileSync;
  for (const [h, onde, meu] of casos) {
    const p = pastas();
    const arq = onde(p);
    fs.mkdirSync(path.dirname(arq), { recursive: true });
    fs.writeFileSync(arq, meu);
    let r;
    fs.readFileSync = function (x, ...resto) {
      if (x === arq) throw Object.assign(new Error('EBUSY: preso'), { code: 'EBUSY' });
      return ler.call(this, x, ...resto);
    };
    try { r = instalar.instalar(h, p); } finally { fs.readFileSync = ler; }
    assert.strictEqual(fs.readFileSync(arq, 'utf8'), meu);
    assert.ok(!r.gravados.includes(arq), arq);
    assert.ok(r.passos.some((x) => x.includes(arq) && x.includes('não deu para ler')), r.passos.join('\n'));
  }
});

// D1011: a condicao era o bloco "sworn - regras", que nao sai no projeto sem regras.md; com os ganchos ligados, o Codex
// rodou a conferencia em 21 comandos de 24 rodadas.
test('instalar: o bloco so manda conferir sem nenhum texto do sworn na abertura', () => {
  for (const h of harnessLib.HARNESSES) {
    const p = pastas();
    instalar.instalar(h, p);
    const t = fs.readFileSync(path.join(p.projeto, 'AGENTS.md'), 'utf8');
    assert.match(t, /Se nenhum bloco que começa com "# sworn - " apareceu no começo da sessão, rode uma vez/, h);
    assert.doesNotMatch(t, /sworn - regras/, h);
  }
});

// D785 item 3: o bloco mandava esperar o usuario dizer "ligados" (8 de 24 rodadas "com" do Codex paravam ali, D784).
test('instalar: o bloco manda seguir o pedido sem esperar o usuario, ligado ou nao', () => {
  const p = pastas();
  instalar.instalar('codex', p);
  const t = fs.readFileSync(path.join(p.projeto, 'AGENTS.md'), 'utf8');
  assert.ok(!/antes de ele dizer|peça ao usuário/.test(t), t);
  assert.ok(t.includes('siga o pedido sem pedir nada ao usuário'), t);
  assert.ok(t.includes('diga no fecho'), t);
  // P2 do 2.3 (s326): o --conferir que falha ou sai mudo tambem nao para o pedido.
  assert.ok(t.includes('Se ele falhar ou não imprimir nada, siga o pedido'), t);
});

// As skills chamam scripts por ${CLAUDE_PLUGIN_ROOT}, que so o Claude Code troca (sondas s270 e s271).
const VAR = '${CLAUDE_PLUGIN_ROOT}';
const barra = (p) => p.replace(/\\/g, '/');
function raizFalsa() {
  n += 1;
  const raiz = path.join(TMP, 'sworn' + n);
  fs.mkdirSync(path.join(raiz, 'skills', 'init', 'references'), { recursive: true });
  fs.writeFileSync(path.join(raiz, 'skills', 'init', 'SKILL.md'),
    '---\nname: init\ndescription: x\n---\nnode "' + VAR + '/scripts/a.js" e "' + VAR + '/scripts/b.js"\n');
  fs.writeFileSync(path.join(raiz, 'skills', 'init', 'references', 'r.md'), 'veja ' + VAR + '/docs\n');
  return raiz;
}
const lerTexto = (...partes) => fs.readFileSync(path.join(...partes), 'utf8');

test('manifestos: o Codex recebe as skills, com a versao do plugin e sem os ganchos do Claude Code', () => {
  const versao = lerJson(path.join(RAIZ, '.claude-plugin', 'plugin.json')).version;
  // Sem "hooks": {}, o Codex acha o hooks/hooks.json e roda os portoes fora da ponte (molde superpowers 7.0.0).
  const codex = lerJson(path.join(RAIZ, '.codex-plugin', 'plugin.json'));
  assert.deepStrictEqual([codex.name, codex.version, codex.skills, codex.hooks], ['sworn', versao, './skills/', {}]);
  // D1025: so o Codex tem manifesto proprio.
  for (const m of ['qwen-extension.json', '.antigravity-plugin']) assert.ok(!fs.existsSync(path.join(RAIZ, m)), m);
  assert.ok(!fs.existsSync(path.join(RAIZ, 'hooks.json')));
});

test('instalar: no Codex a copia instalada das skills ganha a raiz no lugar da variavel', () => {
  const p = Object.assign(pastas(), { raiz: raizFalsa() });
  instalar.instalar('codex', p);
  instalar.instalar('codex', p);
  const t = lerTexto(p.raiz, 'skills', 'init', 'SKILL.md');
  assert.ok(t.includes('node "' + barra(p.raiz) + '/scripts/a.js" e "' + barra(p.raiz) + '/scripts/b.js"'), t);
  assert.ok(t.startsWith('---\nname: init\n'), t);
  assert.strictEqual(lerTexto(p.raiz, 'skills', 'init', 'references', 'r.md'), 'veja ' + barra(p.raiz) + '/docs\n');
});

test('instalar: num repositorio git (a fonte) as skills nao mudam, e o passo diz qual e a raiz', () => {
  const p = Object.assign(pastas(), { raiz: raizFalsa() });
  fs.mkdirSync(path.join(p.raiz, '.git'));
  const antes = lerTexto(p.raiz, 'skills', 'init', 'SKILL.md');
  const r = instalar.instalar('codex', p);
  assert.strictEqual(lerTexto(p.raiz, 'skills', 'init', 'SKILL.md'), antes);
  assert.ok(r.passos.some((s) => s.includes(VAR) && s.includes(barra(p.raiz))), r.passos.join('\n'));
});

test('instalar: no OpenCode as skills vao para .agents/skills/sworn-<nome> do projeto, com a raiz', () => {
  {
    const h = 'opencode';
    const p = Object.assign(pastas(), { raiz: raizFalsa() });
    fs.mkdirSync(path.join(p.raiz, '.git'));
    const antes = lerTexto(p.raiz, 'skills', 'init', 'SKILL.md');
    const minha = path.join(p.projeto, '.agents', 'skills', 'minha', 'SKILL.md');
    fs.mkdirSync(path.dirname(minha), { recursive: true });
    fs.writeFileSync(minha, 'minha\n');
    instalar.instalar(h, p);
    const r = instalar.instalar(h, p);
    const copia = path.join(p.projeto, '.agents', 'skills', 'sworn-init');
    const t = lerTexto(copia, 'SKILL.md');
    // O nome da skill acompanha o da pasta (Agent Skills), e o prefixo nao colide com as skills do projeto.
    assert.ok(t.startsWith('---\nname: sworn-init\ndescription: x\n---\n'), h + t);
    assert.ok(t.includes('node "' + barra(p.raiz) + '/scripts/a.js"') && !t.includes(VAR), h + t);
    assert.strictEqual(lerTexto(copia, 'references', 'r.md'), 'veja ' + barra(p.raiz) + '/docs\n');
    assert.strictEqual(lerTexto(p.raiz, 'skills', 'init', 'SKILL.md'), antes);
    assert.strictEqual(lerTexto(minha), 'minha\n');
    assert.ok(r.gravados.includes(path.join(copia, 'SKILL.md')), r.gravados.join('\n'));
    assert.ok(!r.passos.some((s) => s.includes(VAR)), r.passos.join('\n'));
  }
});

// Etapa 4b (D756): os agentes de agents/*.md (fonte unica) na forma de cada harness que nomeia agente (sondas
// s278-s279). As skills de esforco ficam so no Claude Code.
const fonteDoAgente = (nome) => {
  const t = lerTexto(RAIZ, 'agents', nome + '.md');
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(t);
  const descricao = /^description:[ \t]*(.*)$/m.exec(m[1])[1].trim();
  return { descricao, corpo: t.slice(m[0].length) };
};

test('instalar: Codex e OpenCode ganham os agentes do sworn como sworn-<papel>, do agents/*.md', () => {
  const p = pastas();
  const gravados = [];
  for (const h of harnessLib.HARNESSES) gravados.push(...instalar.instalar(h, p).gravados);
  const insp = fonteDoAgente('inspector');
  const toml = lerTexto(p.projeto, '.codex', 'agents', 'sworn-inspector.toml');
  assert.match(toml, /^name = "sworn-inspector"$/m);
  assert.strictEqual(JSON.parse(/^description = (.*)$/m.exec(toml)[1]), insp.descricao);
  assert.strictEqual(JSON.parse(/^developer_instructions = (.*)$/m.exec(toml)[1]), insp.corpo);
  const oc = lerTexto(p.projeto, '.opencode', 'agent', 'sworn-inspector.md');
  assert.ok(oc.startsWith('---\ndescription: ' + JSON.stringify(insp.descricao) + '\nmode: subagent\ntools:\n' +
    '  write: false\n  edit: false\n  bash: false\n---\n'), oc.slice(0, 400));
  // O leitor roda comando: no OpenCode, so a escrita e a edicao ficam negadas.
  assert.ok(lerTexto(p.projeto, '.opencode', 'agent', 'sworn-reader.md').includes(
    '\ntools:\n  write: false\n  edit: false\n---\n'));
  for (const nome of ['inspector', 'refuter', 'reader']) {
    for (const arq of [path.join(p.projeto, '.codex', 'agents', 'sworn-' + nome + '.toml'),
      path.join(p.projeto, '.opencode', 'agent', 'sworn-' + nome + '.md')]) assert.ok(gravados.includes(arq), arq);
  }
  assert.ok(!fs.existsSync(path.join(p.projeto, '.agents', 'agents')));
});

// D1038 (#44): o dedupe-judge saiu do sworn na 0.102.0 e o arquivo dele ficava no projeto de quem ja tinha instalado.
const PASTA_DE_AGENTES = { codex: ['.codex', 'agents'], opencode: ['.opencode', 'agent'] };
const EXT_DE_AGENTE = { codex: '.toml', opencode: '.md' };
const arquivoDeAgente = (projeto, h, nome) => path.join(projeto, ...PASTA_DE_AGENTES[h], nome + EXT_DE_AGENTE[h]);
function plantar(arq, texto) {
  fs.mkdirSync(path.dirname(arq), { recursive: true });
  fs.writeFileSync(arq, texto);
}

test('instalar (D1038): o arquivo do agente que o sworn nao traz mais sai; o da pessoa, os atuais e o outro harness ficam', () => {
  for (const h of harnessLib.HARNESSES) {
    const outro = harnessLib.HARNESSES.find((x) => x !== h);
    const p = pastas();
    const velho = arquivoDeAgente(p.projeto, h, 'sworn-dedupe-judge');
    const doOutro = arquivoDeAgente(p.projeto, outro, 'sworn-dedupe-judge');
    const dela = arquivoDeAgente(p.projeto, h, 'meu-agente');
    const semPrefixo = arquivoDeAgente(p.projeto, h, 'dedupe-judge');
    for (const arq of [velho, doOutro, dela, semPrefixo]) plantar(arq, 'de antes\n');
    const r = instalar.instalar(h, p);
    assert.ok(!fs.existsSync(velho), h + ': o arquivo do agente antigo ficou');
    assert.deepStrictEqual(r.retirados, [velho], h);
    assert.ok(!r.gravados.includes(velho), h + ': retirado nao e gravado');
    for (const arq of [doOutro, dela, semPrefixo]) assert.strictEqual(lerTexto(arq), 'de antes\n', h + ': ' + arq);
    for (const nome of ['inspector', 'refuter', 'reader']) {
      assert.ok(fs.existsSync(arquivoDeAgente(p.projeto, h, 'sworn-' + nome)), h + ': falta o ' + nome);
    }
    assert.strictEqual(r.parou, undefined, h);
    assert.ok(!r.passos.some((x) => /retirar/.test(x)), h + ': ' + r.passos.join('\n'));
    // de novo, ja sem o arquivo: nada a retirar e nenhum passo por isso
    const r2 = instalar.instalar(h, p);
    assert.deepStrictEqual(r2.retirados, [], h);
    assert.ok(!r2.passos.some((x) => /retirar/.test(x)), h + ': ' + r2.passos.join('\n'));
  }
});

test('instalar (D1038): no modo calcular nada sai do disco e o arquivo antigo vai na lista para apagar; o agente que voltou ao sworn nao e retirado', () => {
  for (const h of harnessLib.HARNESSES) {
    const p = pastas();
    const velho = arquivoDeAgente(p.projeto, h, 'sworn-dedupe-judge');
    const outro = arquivoDeAgente(p.projeto, harnessLib.HARNESSES.find((x) => x !== h), 'sworn-dedupe-judge');
    plantar(velho, 'de antes\n');
    plantar(outro, 'de antes\n');
    const r = instalar.instalar(h, Object.assign({ calcular: true }, p));
    assert.strictEqual(lerTexto(velho), 'de antes\n', h + ': o modo calcular apagou');
    assert.deepStrictEqual(r.retirados, [], h);
    // quem apaga e o automatico.agir, que guarda a copia e desfaz: o `novo: null` e o pedido de apagar
    assert.deepStrictEqual(r.calculados.filter((c) => c.novo === null), [{ arq: velho, novo: null }], h);
    assert.ok(!r.passos.some((x) => /retirar/.test(x)), h + ': ' + r.passos.join('\n'));
    // sem o arquivo no projeto, nada a apagar; a pasta com o nome dele vira o passo, como no disco
    fs.rmSync(velho);
    const semNada = instalar.instalar(h, Object.assign({ calcular: true }, p));
    assert.deepStrictEqual(semNada.calculados.filter((c) => c.novo === null), [], h);
    assert.ok(!semNada.passos.some((x) => /retirar/.test(x)), h + ': ' + semNada.passos.join('\n'));
    fs.mkdirSync(velho);
    const comPasta = instalar.instalar(h, Object.assign({ calcular: true }, p));
    assert.deepStrictEqual(comPasta.calculados.filter((c) => c.novo === null), [], h);
    assert.strictEqual(comPasta.passos.filter((x) => x.includes(velho) && /não deu para retirar .*apague/.test(x)).length, 1,
      h + ': ' + comPasta.passos.join('\n'));
    // o plugin que traz o agente de novo: no modo calcular o arquivo entra para gravar, nunca para apagar
    const deVolta = Object.assign(pastas(), { raiz: raizFalsa() });
    fs.mkdirSync(path.join(deVolta.raiz, 'agents'));
    fs.writeFileSync(path.join(deVolta.raiz, 'agents', 'dedupe-judge.md'),
      '---\nname: dedupe-judge\ndescription: voltou\n---\ncorpo novo\n');
    const oDeVolta = arquivoDeAgente(deVolta.projeto, h, 'sworn-dedupe-judge');
    plantar(oDeVolta, 'de antes\n');
    const rc = instalar.instalar(h, Object.assign({ calcular: true }, deVolta));
    const doArquivo = rc.calculados.filter((c) => c.arq === oDeVolta);
    assert.strictEqual(doArquivo.length, 1, h);
    assert.match(String(doArquivo[0].novo), /corpo novo/, h);
    // o plugin que traz de novo um agente com esse nome grava o arquivo, e nao o retira
    const volta = Object.assign(pastas(), { raiz: raizFalsa() });
    fs.mkdirSync(path.join(volta.raiz, '.git'));
    fs.mkdirSync(path.join(volta.raiz, 'agents'));
    fs.writeFileSync(path.join(volta.raiz, 'agents', 'dedupe-judge.md'),
      '---\nname: dedupe-judge\ndescription: voltou\n---\ncorpo novo\n');
    const doQueVoltou = arquivoDeAgente(volta.projeto, h, 'sworn-dedupe-judge');
    plantar(doQueVoltou, 'de antes\n');
    const rv = instalar.instalar(h, volta);
    assert.deepStrictEqual(rv.retirados, [], h);
    assert.ok(rv.gravados.includes(doQueVoltou), h + ': ' + rv.gravados.join('\n'));
    assert.match(lerTexto(doQueVoltou), /corpo novo/, h);
  }
});

test('instalar (D1038): o arquivo antigo que nao da para retirar vira um passo, e o resto e gravado', () => {
  for (const h of harnessLib.HARNESSES) {
    const p = pastas();
    const velho = arquivoDeAgente(p.projeto, h, 'sworn-dedupe-judge');
    // uma pasta com o nome do arquivo: o unlink falha com outro codigo que nao o de "nao existe"
    fs.mkdirSync(velho, { recursive: true });
    const r = instalar.instalar(h, p);
    assert.ok(fs.statSync(velho).isDirectory(), h);
    assert.deepStrictEqual(r.retirados, [], h);
    const passo = r.passos.filter((x) => x.includes(velho));
    assert.strictEqual(passo.length, 1, h + ': ' + r.passos.join('\n'));
    assert.match(passo[0], /não deu para retirar .*apague/, h);
    assert.ok(fs.existsSync(arquivoDeAgente(p.projeto, h, 'sworn-inspector')), h + ': o resto nao foi gravado');
    assert.ok(fs.existsSync(path.join(p.projeto, '.claude', 'sworn', 'ligado', h, 'instalado.json')), h);
  }
});

test('instalar.js (D1038): a saida diz o arquivo que retirou, e so quando retirou', () => {
  const p = pastas();
  const velho = arquivoDeAgente(p.projeto, 'opencode', 'sworn-dedupe-judge');
  plantar(velho, 'de antes\n');
  const rodar = () => comum.nodeSync(process.execPath, [INSTALAR, 'opencode'], { cwd: p.projeto, encoding: 'utf8' });
  const um = rodar();
  assert.strictEqual(um.status, 0, um.stderr);
  const linhas = um.stdout.split('\n');
  const titulo = linhas.indexOf('retirados (agentes que o sworn não traz mais):');
  assert.ok(titulo > 0, um.stdout);
  assert.strictEqual(linhas[titulo + 1], '- ' + velho, um.stdout);
  assert.ok(titulo > linhas.findIndex((l) => l.includes('sworn-inspector.md')), 'depois dos gravados');
  assert.ok(!fs.existsSync(velho));
  const dois = rodar();
  assert.strictEqual(dois.status, 0, dois.stderr);
  assert.doesNotMatch(dois.stdout, /retirados/);
});

test('instalar: sem agents/ na raiz, nenhum agente; skill de esforco fora da copia do OpenCode', () => {
  for (const h of harnessLib.HARNESSES) {
    const p = Object.assign(pastas(), { raiz: raizFalsa() });
    fs.mkdirSync(path.join(p.raiz, '.git'));
    for (const s of ['effort-high', 'effort-low']) {
      fs.mkdirSync(path.join(p.raiz, 'skills', s), { recursive: true });
      fs.writeFileSync(path.join(p.raiz, 'skills', s, 'SKILL.md'), '---\nname: ' + s + '\ndescription: x\n---\nx\n');
    }
    const r = instalar.instalar(h, p);
    assert.ok(!r.gravados.some((g) => /effort-|[\\/]agents?[\\/]sworn-/.test(g)), h + ': ' + r.gravados.join('\n'));
  }
  const p = Object.assign(pastas(), { raiz: raizFalsa() });
  instalar.instalar('opencode', p);
  assert.ok(fs.existsSync(path.join(p.projeto, '.agents', 'skills', 'sworn-init', 'SKILL.md')), 'o resto vai');
});

test('instalar: agente sem tools herda todas; ferramenta sem par nao libera as outras; .md sem frontmatter nao e agente', () => {
  const p = Object.assign(pastas(), { raiz: raizFalsa() });
  fs.mkdirSync(path.join(p.raiz, '.git'));
  fs.mkdirSync(path.join(p.raiz, 'agents'));
  fs.writeFileSync(path.join(p.raiz, 'agents', 'livre.md'), '---\nname: livre\ndescription: livre\n---\ncorpo\n');
  fs.writeFileSync(path.join(p.raiz, 'agents', 'meio.md'),
    '---\nname: meio\ndescription: meio\ntools: Read, WebSearch\n---\ncorpo\n');
  fs.writeFileSync(path.join(p.raiz, 'agents', 'torto.md'), 'sem frontmatter\n');
  fs.writeFileSync(path.join(p.raiz, 'agents', 'so-web.md'),
    '---\nname: so-web\ndescription: so-web\ntools: WebSearch\n---\ncorpo\n');
  const gravados = [];
  const passos = [];
  for (const h of harnessLib.HARNESSES) {
    const r = instalar.instalar(h, p);
    gravados.push(...r.gravados);
    passos.push(...r.passos);
  }
  // O .md sem cabecalho nao e agente, e o instalador diz qual ficou fora.
  assert.ok(passos.some((s) => s.includes('agents/torto.md')), passos.join('\n'));
  assert.strictEqual(lerTexto(p.projeto, '.opencode', 'agent', 'sworn-livre.md'),
    '---\ndescription: "livre"\nmode: subagent\n---\ncorpo\n');
  for (const nome of ['meio', 'so-web']) {
    assert.ok(lerTexto(p.projeto, '.opencode', 'agent', 'sworn-' + nome + '.md').includes(
      '\ntools:\n  write: false\n  edit: false\n  bash: false\n---\n'), nome);
  }
  assert.ok(!gravados.some((g) => /sworn-torto/.test(g)), gravados.join('\n'));
});

test('instalar: no Codex o effort: do agents/*.md vira o model_reasoning_effort do .toml (D760, sonda s290)', () => {
  const p = Object.assign(pastas(), { raiz: raizFalsa() });
  fs.mkdirSync(path.join(p.raiz, '.git'));
  fs.mkdirSync(path.join(p.raiz, 'agents'));
  const niveis = { baixo: 'low', medio: 'medium', alto: 'high', xalto: 'xhigh', maximo: 'max', torto: 'turbo',
    sem: undefined, aspas: '"high"', inspector: 'low' };
  for (const [nome, nivel] of Object.entries(niveis)) {
    fs.writeFileSync(path.join(p.raiz, 'agents', nome + '.md'), '---\nname: ' + nome + '\ndescription: ' + nome +
      '\n' + (nivel ? 'effort: ' + nivel + '\n' : '') + '---\ncorpo\n');
  }
  const r = instalar.instalar('codex', p);
  const q = instalar.instalar('opencode', p);
  const esforco = (nome) => {
    const m = /^model_reasoning_effort = (.*)$/m.exec(lerTexto(p.projeto, '.codex', 'agents', 'sworn-' + nome + '.toml'));
    return m ? JSON.parse(m[1]) : null;
  };
  // Nivel que o Codex nao tem fica fora: o Codex recusaria o .toml. O do inspetor tambem (D1023): o do .toml ganharia
  // do nivel que a ponte poe no despacho.
  assert.deepStrictEqual(Object.keys(niveis).map(esforco), ['low', 'medium', 'high', 'xhigh', 'max', null, null,
    null, null]);
  // ... mas nao calado: um passo por agente com effort: que o Codex nao tem, e so no Codex.
  assert.deepStrictEqual(r.passos.filter((s) => s.includes('effort:')).map((s) => s.split(' ')[0]),
    ['agents/aspas.md', 'agents/torto.md']);
  assert.ok(!q.passos.some((s) => s.includes('effort:')), q.passos.join('\n'));
  // O effort: do inspetor nao vai ao .toml: trocar o nivel torto dele nao mudaria nada, e o passo nao sai.
  fs.writeFileSync(path.join(p.raiz, 'agents', 'inspector.md'),
    '---\nname: inspector\ndescription: inspector\neffort: ultra\n---\ncorpo\n');
  assert.ok(!instalar.instalar('codex', p).passos.some((s) => s.startsWith('agents/inspector.md')));
  assert.ok(!lerTexto(p.projeto, '.opencode', 'agent', 'sworn-baixo.md').includes('effort'), 'so no Codex');
});

test('instalar: agents/ que nao se le vira passo (sem a pasta, nao); tools: em bloco fica fora, nao livre', () => {
  const sem = Object.assign(pastas(), { raiz: raizFalsa() });
  fs.mkdirSync(path.join(sem.raiz, '.git'));
  assert.ok(!instalar.instalar('codex', sem).passos.some((s) => s.includes('agents/')));
  const torta = Object.assign(pastas(), { raiz: raizFalsa() });
  fs.mkdirSync(path.join(torta.raiz, '.git'));
  fs.writeFileSync(path.join(torta.raiz, 'agents'), 'um arquivo, nao a pasta\n');
  const passos = instalar.instalar('codex', torta).passos;
  assert.ok(passos.some((s) => s.includes('agents/') && s.includes('ENOTDIR') && s.includes('rode o instalador')),
    passos.join('\n'));
  // O tools: com a lista nas linhas de baixo nao se le: sem o passo, o agente sairia sem restricao. O .md que nao se le
  // (aqui, uma pasta) vira passo e nao derruba o instalador no meio: o instalado.json sai.
  const p = Object.assign(pastas(), { raiz: raizFalsa() });
  fs.mkdirSync(path.join(p.raiz, '.git'));
  fs.mkdirSync(path.join(p.raiz, 'agents', 'pasta.md'), { recursive: true });
  fs.writeFileSync(path.join(p.raiz, 'agents', 'bloco.md'),
    '---\nname: bloco\ndescription: bloco\ntools:\n  - Read\n---\ncorpo\n');
  for (const h of harnessLib.HARNESSES) {
    const r = instalar.instalar(h, p);
    assert.ok(!r.gravados.some((g) => /sworn-bloco/.test(g)), h + ': ' + r.gravados.join('\n'));
    assert.ok(r.passos.some((s) => s.includes('agents/bloco.md')), h + ': ' + r.passos.join('\n'));
    assert.ok(r.passos.some((s) => s.includes('agents/pasta.md') && s.includes('EISDIR')),
      h + ': ' + r.passos.join('\n'));
    assert.ok(r.gravados.some((g) => path.basename(g) === 'instalado.json'), h + ': ' + r.gravados.join('\n'));
  }
});

test('instalar: AGENTS.md fora de UTF-8 fica byte a byte como estava, e o passo diz por que', () => {
  const texto = 'instru\u00e7\u00f5es\n';
  const casos = { 'Windows-1252': Buffer.from(texto, 'latin1'),
    'UTF-16': Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(texto, 'utf16le')]) };
  for (const [nome, bytes] of Object.entries(casos)) {
    for (const h of harnessLib.HARNESSES) {
      const p = pastas();
      const arq = path.join(p.projeto, 'AGENTS.md');
      fs.writeFileSync(arq, bytes);
      const r = instalar.instalar(h, p);
      assert.ok(fs.readFileSync(arq).equals(bytes), nome + ' ' + h);
      assert.ok(!r.gravados.includes(arq), nome + ' ' + h);
      assert.ok(r.passos.some((s) => s.includes(arq) && s.includes('UTF-8')), nome + ' ' + h + ': ' + r.passos.join('\n'));
    }
  }
  // O UTF-8 com BOM segue aceito, e o BOM fica.
  const p = pastas();
  const arq = path.join(p.projeto, 'AGENTS.md');
  fs.writeFileSync(arq, '\ufeff' + texto);
  instalar.instalar('codex', p);
  assert.ok(lerTexto(arq).startsWith('\ufeff' + texto));
});

test('instalar: reinstalar no Codex nao muda o lugar do gancho do usuario, porque a aprovacao e por indice', () => {
  const p = pastas();
  instalar.instalar('codex', p);
  const arq = path.join(p.projeto, '.codex', 'hooks.json');
  const v = JSON.parse(lerTexto(arq));
  const meu = { hooks: [{ type: 'command', command: 'echo meu' }] };
  const antes = { hooks: [{ type: 'command', command: 'echo antes' }] };
  v.hooks.Stop = [antes].concat(v.hooks.Stop, [meu]);
  fs.writeFileSync(arq, JSON.stringify(v));
  instalar.instalar('codex', p);
  assert.deepStrictEqual(JSON.parse(lerTexto(arq)).hooks.Stop, v.hooks.Stop);
  // grupo do usuario entre dois nossos: ele nao anda, e o segundo nosso, que sobra, sai
  const nosso = v.hooks.Stop[1];
  fs.writeFileSync(arq, JSON.stringify(Object.assign({}, v, { hooks: { Stop: [nosso, meu, nosso] } })));
  instalar.instalar('codex', p);
  assert.deepStrictEqual(JSON.parse(lerTexto(arq)).hooks.Stop, [nosso, meu]);
  // mais grupos nossos do que antes: os que sobram vao para o fim, e o do usuario nao anda
  const novos = instalar.juntarGanchos({ Stop: [nosso, meu] }, { Stop: [nosso, antes] }, 'codex');
  assert.deepStrictEqual(novos.Stop, [nosso, meu, antes]);
  // o gancho do usuario dentro do nosso grupo fica no lugar, e o nosso vai para o fim
  const misto = Object.assign({}, nosso, { hooks: meu.hooks.concat(nosso.hooks) });
  v.hooks.Stop = [antes, misto, meu];
  fs.writeFileSync(arq, JSON.stringify(v));
  instalar.instalar('codex', p);
  assert.deepStrictEqual(JSON.parse(lerTexto(arq)).hooks.Stop,
    [antes, Object.assign({}, nosso, { hooks: meu.hooks }), meu, nosso]);
});

test('instalar: arquivo que nao se grava vira passo com o nome dele, e o resto segue', () => {
  const p = pastas();
  const arq = path.join(p.projeto, 'AGENTS.md');
  const escrever = fs.writeFileSync;
  fs.writeFileSync = function (a, ...r) {
    if (a === arq) throw Object.assign(new Error('EPERM: x'), { code: 'EPERM' });
    return escrever.call(fs, a, ...r);
  };
  let r;
  try { r = instalar.instalar('codex', p); } finally { fs.writeFileSync = escrever; }
  assert.ok(r.passos.some((s) => s.includes(arq) && s.includes('EPERM')), r.passos.join('\n'));
  assert.ok(!r.gravados.includes(arq));
  assert.ok(r.gravados.some((g) => path.basename(g) === 'instalado.json'));
  // sem o arquivo dos ganchos, nada mais se grava: o instalado.json diria que o sworn esta la
  for (const [h, rel] of [['codex', '.codex/hooks.json'], ['opencode', '.opencode/plugins/sworn.js']]) {
    const q = pastas();
    const dos = path.join(q.projeto, ...rel.split('/'));
    fs.mkdirSync(dos, { recursive: true });
    if (h === 'codex') {
      fs.rmdirSync(dos);
      fs.writeFileSync = function (a, ...x) {
        if (a === dos) throw Object.assign(new Error('EPERM: x'), { code: 'EPERM' });
        return escrever.call(fs, a, ...x);
      };
    }
    try { r = instalar.instalar(h, q); } finally { fs.writeFileSync = escrever; }
    assert.strictEqual(r.parou, true, h);
    assert.deepStrictEqual(r.gravados.slice(), [], h);
    assert.ok(r.passos.some((s) => s.includes(dos)), h + ': ' + r.passos.join('\n'));
  }
});

test('instalar: a pasta do sworn com apostrofo no nome da um plugin do OpenCode que carrega', () => {
  const p = Object.assign(pastas(), { raiz: path.join(TMP, "o'brien") });
  fs.mkdirSync(p.raiz, { recursive: true });
  instalar.instalar('opencode', p);
  const url = /^export \{ default \} from '([^']*)'$/m.exec(lerTexto(p.projeto, '.opencode', 'plugins', 'sworn.js'));
  assert.ok(url, 'a string do import fecha no lugar certo');
  assert.strictEqual(require('node:url').fileURLToPath(url[1]), path.join(p.raiz, 'opencode', 'sworn.mjs'));
});

test('ponte: o gancho que roda marca o evento na pasta de ligado do harness; sem a pasta, nada', () => {
  const p = pastas();
  const stop = { session_id: 's-marca', cwd: p.projeto, hook_event_name: 'Stop' };
  ponte.rodar('codex', 'portao-fecho', stop, { executar: () => '' });
  assert.ok(!fs.existsSync(path.join(p.projeto, '.claude')));
  instalar.instalar('codex', p);
  const ligado = path.join(p.projeto, '.claude', 'sworn', 'ligado', 'codex');
  assert.strictEqual(fs.readFileSync(path.join(ligado, '.gitignore'), 'utf8'), '*\n');
  ponte.rodar('codex', 'portao-fecho', stop, { executar: () => '' });
  assert.ok(!isNaN(Date.parse(fs.readFileSync(path.join(ligado, 'Stop--portao-fecho'), 'utf8'))));
  // O matcher que nao casa nao roda o portao, mas o gancho rodou: marca.
  const ler = { session_id: 's-marca', cwd: p.projeto, hook_event_name: 'PreToolUse', tool_name: 'Read',
    tool_input: { file_path: 'a.txt' } };
  ponte.rodar('codex', 'portao-escopo', ler, { executar: () => assert.fail('nao devia rodar') });
  assert.ok(fs.existsSync(path.join(ligado, 'PreToolUse--portao-escopo')));
});

test('conferir: sem instalar, o passo e instalar', () => {
  const p = pastas();
  const r = instalar.conferir('opencode', p);
  assert.strictEqual(r.verde, false);
  assert.ok(r.passos[0].includes('instalar.js" opencode'), r.passos[0]);
});

test('hashDoCodex: o mesmo hash do /hooks do Codex (vetores da conta que bateu 14 de 14 no config.toml real)', () => {
  assert.strictEqual(instalar.hashDoCodex('PreToolUse', { matcher: 'Bash' },
    { type: 'command', command: 'node "/x/scripts/ponte.js" codex portao-fecho', timeout: 30 }),
  'sha256:e925bf06598641279bb49fff5272f980ff13a8200d67de21a6d5357ea287dbbb');
  // Stop nao leva matcher; sem timeout vale 600.
  assert.strictEqual(instalar.hashDoCodex('Stop', { matcher: 'ignorado' }, { type: 'command', command: 'node a.js' }),
    'sha256:2209dfac6d54a0ae025f09e1396c828198a853868c33615151003b14af7eeeac');
  // SessionEnd corta o timeout em 3.
  assert.strictEqual(instalar.hashDoCodex('SessionEnd', {}, { type: 'command', command: 'node b.js', timeout: 10 }),
    'sha256:4b378f9f4568326d79399e73446ad4647d916c0ca69b7679c45eb86a32783ee3');
});

// O [hooks.state] como o Codex grava: chave entre aspas duplas, com a barra do Windows escapada.
function aprovarNoCodex(p, trocar) {
  const arq = path.join(p.projeto, '.codex', 'hooks.json');
  const hooks = JSON.parse(fs.readFileSync(arq, 'utf8')).hooks;
  let toml = '[features]\nhooks = true\n\n';
  for (const [ev, grupos] of Object.entries(hooks)) {
    const snake = ev.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase();
    grupos.forEach((grupo, gi) => grupo.hooks.forEach((g, hi) => {
      const chave = arq + ':' + snake + ':' + gi + ':' + hi;
      const padrao = 'trusted_hash = "' + instalar.hashDoCodex(ev, grupo, g) + '"';
      const linhas = (trocar && trocar(chave, padrao)) || [padrao];
      toml += '[hooks.state."' + chave.replace(/\\/g, '\\\\') + '"]\n' + linhas.join('\n') + '\n\n';
    }));
  }
  fs.mkdirSync(path.join(p.home, '.codex'), { recursive: true });
  fs.writeFileSync(path.join(p.home, '.codex', 'config.toml'), toml);
}

test('conferir: instalado sem gancho rodado nao e verde; no Codex, aprovacao de hash velho nao conta', () => {
  const p = pastas();
  instalar.instalar('codex', p);
  aprovarNoCodex(p, (chave) => /:pre_tool_use:0:0$/.test(chave) && ['trusted_hash = "sha256:0"']);
  const r = instalar.conferir('codex', p);
  assert.strictEqual(r.verde, false);
  assert.match(r.passos.join('\n'), /\/hooks/);
  const total = JSON.parse(fs.readFileSync(path.join(p.projeto, '.claude', 'sworn', 'ligado', 'codex',
    'instalado.json'), 'utf8')).ganchos;
  assert.match(r.passos.join('\n'), new RegExp('aprovados: ' + (total - 1) + ' de ' + total + '\\)'));
});

test('conferir: no Codex, gancho rodado so e verde com todos os ganchos do sworn aprovados como estao hoje', () => {
  const p = pastas();
  // Um gancho do dono antes dos do sworn: desloca o indice dos nossos e nao entra na conta.
  fs.mkdirSync(path.join(p.projeto, '.codex'), { recursive: true });
  fs.writeFileSync(path.join(p.projeto, '.codex', 'hooks.json'), JSON.stringify({ hooks: { PreToolUse: [
    { matcher: 'Bash', hooks: [{ type: 'command', command: 'node dono.js' }] }] } }));
  instalar.instalar('codex', p);
  ponte.rodar('codex', 'portao-fecho', { session_id: 's-hash', cwd: p.projeto, hook_event_name: 'Stop' },
    { executar: () => '' });
  const total = JSON.parse(fs.readFileSync(path.join(p.projeto, '.claude', 'sworn', 'ligado', 'codex',
    'instalado.json'), 'utf8')).ganchos;
  aprovarNoCodex(p);
  assert.strictEqual(instalar.conferir('codex', p).verde, true);
  // Depois de atualizar o sworn, o gancho mudado fica com o hash velho: o Codex nao roda ele, e nao e verde.
  aprovarNoCodex(p, (chave) => /:pre_tool_use:1:0$/.test(chave) && ['trusted_hash = "sha256:velho"']);
  let r = instalar.conferir('codex', p);
  assert.strictEqual(r.verde, false);
  assert.match(r.passos.join('\n'), new RegExp('aprovados: ' + (total - 1) + ' de ' + total + '\\)'));
  assert.doesNotMatch(r.passos.join('\n'), /mande qualquer pedido/, 'o gancho ja rodou');
  // O desligado no /hooks tambem nao roda.
  aprovarNoCodex(p, (chave, padrao) => /:stop:0:0$/.test(chave) && ['enabled = false', padrao]);
  r = instalar.conferir('codex', p);
  assert.strictEqual(r.verde, false);
  assert.match(r.passos.join('\n'), new RegExp('aprovados: ' + (total - 1) + ' de ' + total + '\\)'));
});

test('Codex: config.toml que existe e nao se le vira passo proprio, nao "aprovados: 0"', () => {
  const p = pastas();
  instalar.instalar('codex', p);
  aprovarNoCodex(p);
  ponte.rodar('codex', 'portao-fecho', { session_id: 's-preso', cwd: p.projeto, hook_event_name: 'Stop' },
    { executar: () => '' });
  const toml = path.join(p.home, '.codex', 'config.toml');
  const ler = fs.readFileSync;
  fs.readFileSync = function (x, ...resto) {
    if (x === toml) throw Object.assign(new Error('EBUSY: preso'), { code: 'EBUSY' });
    return ler.call(this, x, ...resto);
  };
  let passos;
  try { passos = [instalar.instalar('codex', p), instalar.conferir('codex', p)]; } finally { fs.readFileSync = ler; }
  assert.strictEqual(passos[1].verde, false);
  for (const r of passos) {
    assert.ok(r.passos.some((s) => s.includes(toml) && s.includes('não deu para ler')), r.passos.join('\n'));
    assert.ok(!r.passos.some((s) => s.includes('rode /hooks')), r.passos.join('\n'));
  }
});

test('Codex: com todos aprovados nao pede /hooks; sem o hooks.json, pede instalar de novo, nao aprovar', () => {
  const p = pastas();
  instalar.instalar('codex', p);
  aprovarNoCodex(p);
  // Reinstalar sem mudar nada: a aprovacao vale, e o passo nao manda aprovar de novo.
  assert.ok(!instalar.instalar('codex', p).passos.some((s) => s.includes('rode /hooks')));
  let r = instalar.conferir('codex', p);
  assert.strictEqual(r.verde, false);
  assert.ok(!r.passos.some((s) => s.includes('rode /hooks')), r.passos.join('\n'));
  assert.match(r.passos.join('\n'), /mande qualquer pedido/);
  ponte.rodar('codex', 'portao-fecho', { session_id: 's-sem', cwd: p.projeto, hook_event_name: 'Stop' },
    { executar: () => '' });
  fs.renameSync(path.join(p.projeto, '.codex', 'hooks.json'), path.join(p.projeto, '.codex', 'hooks.json.velho'));
  r = instalar.conferir('codex', p);
  assert.strictEqual(r.verde, false);
  assert.match(r.passos.join('\n'), /hooks\.json deste projeto não tem os ganchos do sworn.*" codex de novo/);
  assert.ok(!r.passos.some((s) => s.includes('rode /hooks')), r.passos.join('\n'));
});

test('conferir: depois de um gancho rodar, verde, com os eventos ligados e os ainda nao vistos', () => {
  const p = pastas();
  instalar.instalar('opencode', p);
  ponte.rodar('opencode', 'abertura', { input: { sessionID: 's1' }, cwd: p.projeto,
    hook_event_name: 'experimental.chat.system.transform' },
    { executar: () => '' });
  const r = instalar.conferir('opencode', p);
  assert.strictEqual(r.verde, true);
  assert.deepStrictEqual(r.ligados, ['SessionStart']);
  assert.ok(r.naoVistos.includes('Stop'), r.naoVistos.join(','));
  assert.ok(!r.naoVistos.includes('SessionStart'));
});

test('conferir: marca de antes da instalacao nao conta, e o sworn noutra pasta pede instalar de novo', () => {
  const p = pastas();
  instalar.instalar('opencode', p);
  const marca = path.join(p.projeto, '.claude', 'sworn', 'ligado', 'opencode', 'SessionStart--abertura');
  fs.writeFileSync(marca, '2000-01-01T00:00:00.000Z');
  assert.strictEqual(instalar.conferir('opencode', p).verde, false);
  fs.writeFileSync(marca, new Date(Date.now() + 1000).toISOString());
  assert.strictEqual(instalar.conferir('opencode', p).verde, true);
  const r = instalar.conferir('opencode', Object.assign({}, p, { raiz: path.join(TMP, 'outra-versao') }));
  assert.strictEqual(r.verde, false);
  assert.match(r.passos.join('\n'), /de novo/);
});

test('instalar.js: harness desconhecido, ou que saiu do sworn (D1025), sai com 2 e nao grava; --conferir sai com 1', () => {
  const p = pastas();
  const rodar = (...args) => comum.nodeSync(process.execPath, [INSTALAR, ...args], { cwd: p.projeto, encoding: 'utf8' });
  for (const h of ['gemini', 'qwen', 'agy', 'dsh']) for (const args of [[h], ['--conferir', h]]) {
    const errado = rodar(...args);
    assert.strictEqual(errado.status, 2, args.join(' '));
    assert.match(errado.stderr, /uso:.*codex\|opencode/, args.join(' '));
  }
  assert.deepStrictEqual(fs.readdirSync(p.projeto), []);
  const ok = rodar('opencode');
  assert.strictEqual(ok.status, 0, ok.stderr);
  assert.ok(fs.existsSync(path.join(p.projeto, '.opencode', 'plugins', 'sworn.js')));
  // Vale ate um gancho rodar.
  const c = rodar('--conferir', 'opencode');
  assert.strictEqual(c.status, 1);
  assert.match(c.stdout, /faltam/);
});

/** O plugin do OpenCode com a ponte de mentira: grava cada chamada e responde o que `responder` devolver. */
async function plugin(responder, lerGanchos, opcoes = {}) {
  const mod = await import(pathToFileURL(path.join(RAIZ, 'opencode', 'sworn.mjs')).href);
  const chamadas = [];
  const prompts = [];
  const rodar = (harness, script, bruta) => {
    chamadas.push({ harness, script, bruta });
    return (responder && responder(script, bruta)) || '';
  };
  const client = { session: {
    get: async (a) => {
      if (a.path.id === 'ses_get_fora') throw new Error('get fora');
      // O SDK do OpenCode devolve o erro HTTP em `error`, sem lancar (so lanca com throwOnError).
      if (a.path.id === 'ses_get_erro') return { error: { name: 'NotFoundError' } };
      return { data: { parentID: a.path.id === 'ses_filha' ? 'ses_pai' : undefined } };
    },
    prompt: async (a) => {
      if (a.path.id === 'ses_sem_servidor') throw new Error('servidor fora');
      if (a.path.id === 'ses_prompt_erro') return { error: { name: 'BadRequestError' } };
      prompts.push(a);
    },
    // #55: o reenvio que nao espera o turno acabar (o da 1.19.5); a marca separa-o do `prompt` no que o teste le.
    promptAsync: async (a) => {
      if (a.path.id === 'ses_sem_servidor') throw new Error('servidor fora');
      prompts.push(Object.assign({ assincrono: true }, a));
    }
  } };
  if (opcoes.semAssincrono) delete client.session.promptAsync;
  const ganchos = await mod.criar(rodar, lerGanchos)({ client, directory: 'C:\\dev\\proj' });
  return { ganchos, chamadas, prompts };
}

/** O que `fn` escreve no stderr, sem sair no terminal do teste. */
async function stderrDe(fn) {
  const original = process.stderr.write;
  let escrito = '';
  process.stderr.write = (t) => { escrito += t; return true; };
  try { await fn(); } finally { process.stderr.write = original; }
  return escrito;
}

test('opencode: o deny da ponte vira throw com o motivo, e a ponte recebe o gancho, a ferramenta e o cwd', async () => {
  const f = fixture('opencode-tool.execute.before-write');
  const o = await plugin((s) => (s === 'portao-escopo' ? JSON.stringify({ negar: 'fora do escopo' }) : ''));
  await assert.rejects(o.ganchos['tool.execute.before'](f.input, f.output), /fora do escopo/);
  const c = o.chamadas.find((x) => x.script === 'portao-escopo');
  assert.strictEqual(c.harness, 'opencode');
  assert.strictEqual(c.bruta.hook_event_name, 'tool.execute.before');
  assert.strictEqual(c.bruta.tool_name, 'write');
  assert.strictEqual(c.bruta.cwd, 'C:\\dev\\proj');
  assert.deepStrictEqual(c.bruta.output, f.output);
});

test('opencode: o contexto do pos-ferramenta entra no fim da saida da ferramenta', async () => {
  const f = fixture('opencode-tool.execute.after-write');
  const o = await plugin((s) => (s === 'marcar-trabalho' ? JSON.stringify({ contexto: 'KIWI' }) : ''));
  const saida = Object.assign({}, f.output, { output: 'ok' });
  await o.ganchos['tool.execute.after'](f.input, saida);
  assert.strictEqual(saida.output, 'ok\n\nKIWI');
});

test('opencode: ferramenta sem saida recebe so o contexto, sem "undefined" nem "null" na frente', async () => {
  const f = fixture('opencode-tool.execute.after-write');
  const o = await plugin((s) => (s === 'marcar-trabalho' ? JSON.stringify({ contexto: 'KIWI' }) : ''));
  for (const vazio of [undefined, null]) {
    const saida = Object.assign({}, f.output, { output: vazio });
    await o.ganchos['tool.execute.after'](f.input, saida);
    assert.strictEqual(saida.output, 'KIWI');
  }
});

test('opencode: a abertura roda uma vez por sessao e entra no sistema a cada chamada, com o contexto do turno', async () => {
  const o = await plugin((s) => {
    if (s === 'abertura') return JSON.stringify({ contexto: 'ABERTURA' });
    if (s === 'abrir-turno') return JSON.stringify({ contexto: 'TURNO' });
    return '';
  });
  const f = fixture('opencode-experimental.chat.system.transform');
  const um = { system: ['base'] };
  const dois = { system: ['base'] };
  await o.ganchos['experimental.chat.system.transform'](f.input, um);
  const m = fixture('opencode-chat.message');
  await o.ganchos['chat.message'](m.input, m.output);
  await o.ganchos['experimental.chat.system.transform'](f.input, dois);
  assert.deepStrictEqual(um.system, ['base', 'ABERTURA']);
  assert.deepStrictEqual(dois.system, ['base', 'ABERTURA', 'TURNO']);
  assert.strictEqual(o.chamadas.filter((c) => c.script === 'abertura').length, 1);
});

test('opencode: a compactacao poe a abertura do compact no resumo e no sistema das chamadas seguintes', async () => {
  const o = await plugin((s, b) => (s === 'abertura' ? JSON.stringify({
    contexto: b.hook_event_name === 'experimental.session.compacting' ? 'RELEIA' : 'ABERTURA' }) : ''));
  const f = fixture('opencode-experimental.chat.system.transform');
  await o.ganchos['experimental.chat.system.transform'](f.input, { system: [] });
  const resumo = { context: ['base'] };
  await o.ganchos['experimental.session.compacting']({ sessionID: f.input.sessionID }, resumo);
  const depois = { system: [] };
  await o.ganchos['experimental.chat.system.transform'](f.input, depois);
  assert.deepStrictEqual(resumo.context, ['base', 'RELEIA']);
  assert.deepStrictEqual(depois.system, ['RELEIA']);
  // Sem sessao, nada roda; a falha da ponte nao troca a abertura guardada nem para o resumo.
  const n = o.chamadas.length;
  await o.ganchos['experimental.session.compacting']({}, { context: [] });
  assert.strictEqual(o.chamadas.length, n);
  const r = await plugin((s, b) => {
    if (s !== 'abertura') return '';
    if (b.hook_event_name === 'experimental.session.compacting') throw new Error('ponte fora');
    return JSON.stringify({ contexto: 'ABERTURA' });
  });
  await r.ganchos['experimental.chat.system.transform'](f.input, { system: [] });
  const vazio = { context: [] };
  await stderrDe(() => r.ganchos['experimental.session.compacting']({ sessionID: f.input.sessionID }, vazio));
  const segue = { system: [] };
  await r.ganchos['experimental.chat.system.transform'](f.input, segue);
  assert.deepStrictEqual([vazio.context, segue.system], [[], ['ABERTURA']]);
});

test('opencode: o Stop que barra reenvia o motivo na sessao de topo; a sessao filha passa', async () => {
  const o = await plugin((s) => (s === 'portao-fecho' ? JSON.stringify({ bloquear: 'falta a prova' }) : ''));
  await o.ganchos.event({ event: { type: 'session.idle', properties: { sessionID: 'ses_filha' } } });
  assert.strictEqual(o.prompts.length, 0);
  await o.ganchos.event({ event: { type: 'session.idle', properties: { sessionID: 'ses_topo' } } });
  assert.deepStrictEqual(o.prompts, [{ path: { id: 'ses_topo' },
    body: { parts: [{ type: 'text', text: 'falta a prova' }] } }]);
  await o.ganchos.event({ event: { type: 'session.created', properties: {} } });
  assert.strictEqual(o.prompts.length, 1);
});

// D1022 (#52): o reenvio volta pelo chat.message; nao e pedido do dono, e passar pela ponte zerava a marca de "ja barrei".
const FECHO_BARRA = (s) => (s === 'portao-fecho' ? JSON.stringify({ bloquear: 'falta a prova' })
  : s === 'abrir-turno' ? JSON.stringify({ contexto: 'TURNO' }) : '');
const partes = (t) => ({ parts: [{ type: 'text', text: t }] });
const abriuTurno = (o) => o.chamadas.filter((c) => c.script === 'abrir-turno');

test('opencode: o motivo do fecho reenviado nao abre turno, uma vez so; o pedido do dono abre', async () => {
  const o = await plugin(FECHO_BARRA);
  await o.ganchos['chat.message']({ sessionID: 'ses_topo' }, partes('pedido'));
  await o.ganchos.event({ event: { type: 'session.idle', properties: { sessionID: 'ses_topo' } } });
  // a mensagem do dono que chega antes do reenvio passa, e o reenvio ainda e reconhecido
  await o.ganchos['chat.message']({ sessionID: 'ses_topo' }, partes('outro pedido'));
  assert.strictEqual(abriuTurno(o).length, 2);
  await o.ganchos['chat.message']({ sessionID: 'ses_topo' }, partes('falta a prova'));
  assert.strictEqual(abriuTurno(o).length, 2, 'o reenvio nao abre turno');
  const sistema = { system: [] };
  await o.ganchos['experimental.chat.system.transform']({ sessionID: 'ses_topo' }, sistema);
  assert.ok(sistema.system.includes('TURNO'), 'o contexto do turno segue no reenvio');
  await o.ganchos['chat.message']({ sessionID: 'ses_topo' }, partes('falta a prova'));
  assert.strictEqual(abriuTurno(o).length, 3, 'o mesmo texto, depois, e do dono');
});

test('opencode: o reenvio que falhou, e a sessao apagada, nao deixam marca', async () => {
  const o = await plugin(FECHO_BARRA);
  await stderrDe(() => o.ganchos.event({ event: { type: 'session.idle', properties: { sessionID: 'ses_sem_servidor' } } }));
  await o.ganchos['chat.message']({ sessionID: 'ses_sem_servidor' }, partes('falta a prova'));
  assert.strictEqual(abriuTurno(o).length, 1, 'colado pelo dono, como o stderr manda');
  await o.ganchos.event({ event: { type: 'session.idle', properties: { sessionID: 'ses_topo' } } });
  await o.ganchos.event({ event: { type: 'session.deleted', properties: { info: { id: 'ses_topo' } } } });
  await o.ganchos['chat.message']({ sessionID: 'ses_topo' }, partes('falta a prova'));
  assert.strictEqual(abriuTurno(o).length, 2);
});

// #55 (D1030): no `opencode run` sozinho o processo acaba antes de o reenvio do session.idle chegar. O fim do passo
// (a parte step-finish) com reason "stop" vem antes: o fecho roda ali, sincrono, e o motivo volta no mesmo passo.
const FIM_DO_PASSO = (id, reason = 'stop', type = 'step-finish') => ({ event: { type: 'message.part.updated',
  properties: { part: { type, reason, sessionID: id } } } });
const OCIOSA = (id) => ({ event: { type: 'session.idle', properties: { sessionID: id } } });
const fechos = (o) => o.chamadas.filter((c) => c.script === 'portao-fecho');

test('opencode (#55): o fim do passo com reason stop roda o fecho e reenvia no mesmo passo; o session.idle do turno nao repete', async () => {
  const o = await plugin(FECHO_BARRA);
  await o.ganchos['chat.message']({ sessionID: 'ses_topo' }, partes('pedido'));
  const andando = o.ganchos.event(FIM_DO_PASSO('ses_topo'));
  assert.deepStrictEqual(o.prompts, [{ assincrono: true, path: { id: 'ses_topo' }, body: partes('falta a prova') }],
    'o reenvio sai antes de qualquer espera: depois dela o processo do `opencode run` ja acabou');
  await andando;
  assert.deepStrictEqual(fechos(o).map((c) => [c.bruta.hook_event_name, c.bruta.properties]),
    [['session.idle', { sessionID: 'ses_topo' }]], 'o fecho recebe o fim de turno de sempre');
  await o.ganchos.event(OCIOSA('ses_topo'));
  assert.deepStrictEqual([fechos(o).length, o.prompts.length], [1, 1], 'o session.idle do mesmo turno nao confere de novo');
  await o.ganchos['chat.message']({ sessionID: 'ses_topo' }, partes('falta a prova'));
  assert.strictEqual(abriuTurno(o).length, 1, 'o reenvio e reconhecido, como o do session.idle');
  await o.ganchos.event(OCIOSA('ses_topo'));
  assert.strictEqual(fechos(o).length, 2, 'o turno que acaba sem o fim do passo (abortado) segue conferido no session.idle');
});

// Revisao cega (D1030): a marca do passo conferido vale ate a mensagem seguinte da sessao. A continuacao que o reenvio
// abre e que acaba sem outro "stop" (cortada no tamanho, com erro) nao pode fechar calada no session.idle.
test('opencode (#55): a continuacao do reenvio que acaba sem outro stop segue conferida no session.idle', async () => {
  const o = await plugin(FECHO_BARRA);
  await o.ganchos['chat.message']({ sessionID: 'ses_topo' }, partes('pedido'));
  await o.ganchos.event(FIM_DO_PASSO('ses_topo'));
  await o.ganchos['chat.message']({ sessionID: 'ses_topo' }, partes('falta a prova'));
  assert.strictEqual(abriuTurno(o).length, 1, 'o reenvio continua o turno');
  await o.ganchos.event(FIM_DO_PASSO('ses_topo', 'length'));
  await o.ganchos.event(OCIOSA('ses_topo'));
  assert.strictEqual(fechos(o).length, 2, 'a marca do passo barrado nao vale para a continuacao');
  // a mensagem nova do dono tambem encerra a marca do passo anterior
  const novo = await plugin((s) => (s === 'abrir-turno' ? JSON.stringify({ contexto: 'TURNO' }) : ''));
  await novo.ganchos['chat.message']({ sessionID: 'ses_topo' }, partes('pedido'));
  await novo.ganchos.event(FIM_DO_PASSO('ses_topo'));
  await novo.ganchos['chat.message']({ sessionID: 'ses_topo' }, partes('outro pedido'));
  await novo.ganchos.event(OCIOSA('ses_topo'));
  assert.strictEqual(fechos(novo).length, 2, 'o turno novo que acaba sem o fim do passo segue conferido');
});

test('opencode (#55): o fim do passo nao roda o fecho com outro motivo, outra parte, sessao filha ou sessao que este processo nao viu', async () => {
  const o = await plugin(FECHO_BARRA);
  await o.ganchos['chat.message']({ sessionID: 'ses_topo' }, partes('pedido'));
  await o.ganchos['chat.message']({ sessionID: 'ses_filha' }, partes('faca isto'));
  await o.ganchos.event(FIM_DO_PASSO('ses_topo', 'tool-calls'));
  await o.ganchos.event(FIM_DO_PASSO('ses_topo', 'stop', 'text'));
  await o.ganchos.event(FIM_DO_PASSO('ses_filha'));
  await o.ganchos.event(FIM_DO_PASSO('ses_nunca_vista'));
  await o.ganchos.event({ event: { type: 'message.part.updated', properties: {} } });
  assert.deepStrictEqual([fechos(o).length, o.prompts.length], [0, 0]);
  await o.ganchos.event(OCIOSA('ses_filha'));
  assert.strictEqual(fechos(o).length, 0, 'a filha segue sem fecho');
  await o.ganchos.event(OCIOSA('ses_nunca_vista'));
  assert.deepStrictEqual([fechos(o).length, o.prompts.map((p) => p.assincrono)], [1, [undefined]],
    'a sessao que o processo nao viu abrir fica com o session.idle');
});

test('opencode (#55): sem o promptAsync no client o fecho fica no session.idle; o fecho que passa nao reenvia nem repete', async () => {
  const velho = await plugin(FECHO_BARRA, undefined, { semAssincrono: true });
  await velho.ganchos['chat.message']({ sessionID: 'ses_topo' }, partes('pedido'));
  await velho.ganchos.event(FIM_DO_PASSO('ses_topo'));
  assert.strictEqual(fechos(velho).length, 0);
  await velho.ganchos.event(OCIOSA('ses_topo'));
  assert.deepStrictEqual([fechos(velho).length, velho.prompts.length], [1, 1]);

  const passa = await plugin((s) => (s === 'abrir-turno' ? JSON.stringify({ contexto: 'TURNO' }) : ''));
  await passa.ganchos['chat.message']({ sessionID: 'ses_topo' }, partes('pedido'));
  await passa.ganchos.event(FIM_DO_PASSO('ses_topo'));
  await passa.ganchos.event(OCIOSA('ses_topo'));
  assert.deepStrictEqual([fechos(passa).length, passa.prompts.length], [1, 0]);
});

test('opencode (#55): o reenvio do fim do passo que falha diz o motivo e nao deixa marca', async () => {
  const o = await plugin(FECHO_BARRA);
  await stderrDe(() => o.ganchos['chat.message']({ sessionID: 'ses_sem_servidor' }, partes('pedido')));
  const dito = await stderrDe(() => o.ganchos.event(FIM_DO_PASSO('ses_sem_servidor')));
  assert.match(dito, /o reenvio do motivo do fecho falhou \(servidor fora\).*Mande-o na conversa: falta a prova/);
  await o.ganchos['chat.message']({ sessionID: 'ses_sem_servidor' }, partes('falta a prova'));
  assert.strictEqual(abriuTurno(o).length, 2, 'colado pelo dono, o motivo abre turno');
  await o.ganchos.event({ event: { type: 'session.deleted', properties: { info: { id: 'ses_sem_servidor' } } } });
  await stderrDe(() => o.ganchos.event(OCIOSA('ses_sem_servidor')));
  assert.strictEqual(fechos(o).length, 2, 'a sessao apagada perde a marca de turno conferido');
});

test('opencode: o chat.message da sessao filha leva a marca subagente; a de topo, nao; a consulta que falha segue sem ela', async () => {
  const o = await plugin();
  await o.ganchos['chat.message']({ sessionID: 'ses_filha' }, partes('faca isto'));
  await o.ganchos['chat.message']({ sessionID: 'ses_topo' }, partes('pedido'));
  const dito = await stderrDe(async () => {
    await o.ganchos['chat.message']({ sessionID: 'ses_get_fora' }, partes('pedido'));
    await o.ganchos['chat.message']({ sessionID: 'ses_get_erro' }, partes('pedido'));
  });
  assert.deepStrictEqual(abriuTurno(o).map((c) => c.bruta.subagente), [true, undefined, undefined, undefined]);
  assert.match(dito, /get fora/);
  assert.match(dito, /NotFoundError/);
});

test('opencode: o reenvio do motivo do fecho que falha libera (R6) e fica dito no stderr', async () => {
  const o = await plugin((s) => (s === 'portao-fecho' ? JSON.stringify({ bloquear: 'falta a prova' }) : ''));
  const dito = await stderrDe(() =>
    o.ganchos.event({ event: { type: 'session.idle', properties: { sessionID: 'ses_sem_servidor' } } }));
  assert.match(dito, /^sworn: .*fecho.*\(servidor fora\)/m);
  // s296 (D763): o portao rodou e barrou; o que falhou foi so a entrega, e o motivo vai a quem le o stderr.
  assert.doesNotMatch(dito, /sem o portao/);
  assert.match(dito, /barrou.*falta a prova/);
});

test('opencode: o reenvio que devolve erro sem lancar tambem fica dito, e nao deixa marca', async () => {
  const o = await plugin(FECHO_BARRA);
  const dito = await stderrDe(() =>
    o.ganchos.event({ event: { type: 'session.idle', properties: { sessionID: 'ses_prompt_erro' } } }));
  assert.match(dito, /^sworn: .*fecho.*BadRequestError.*barrou.*falta a prova/m);
  await o.ganchos['chat.message']({ sessionID: 'ses_prompt_erro' }, partes('falta a prova'));
  assert.strictEqual(abriuTurno(o).length, 1, 'colado pelo dono, abre turno');
});

test('opencode: a consulta da sessao que falha libera (R6), sem reenvio, e fica dita no stderr', async () => {
  const o = await plugin((s) => (s === 'portao-fecho' ? JSON.stringify({ bloquear: 'falta a prova' }) : ''));
  const dito = await stderrDe(() =>
    o.ganchos.event({ event: { type: 'session.idle', properties: { sessionID: 'ses_get_fora' } } }));
  assert.match(dito, /^sworn: .*sessao.*\(get fora\)/m);
  assert.strictEqual(o.prompts.length, 0);
  assert.strictEqual(o.chamadas.filter((c) => c.script === 'portao-fecho').length, 0);
});

test('opencode: a consulta da sessao que devolve erro sem lancar tambem libera e fica dita', async () => {
  const o = await plugin((s) => (s === 'portao-fecho' ? JSON.stringify({ bloquear: 'falta a prova' }) : ''));
  const dito = await stderrDe(() =>
    o.ganchos.event({ event: { type: 'session.idle', properties: { sessionID: 'ses_get_erro' } } }));
  assert.match(dito, /^sworn: .*sessao.*NotFoundError/m);
  assert.strictEqual(o.prompts.length, 0);
  assert.strictEqual(o.chamadas.filter((c) => c.script === 'portao-fecho').length, 0);
});

test('opencode: a sessao apagada sai da memoria do plugin: a abertura roda de novo e o turno velho some', async () => {
  const o = await plugin((s) => {
    if (s === 'abertura') return JSON.stringify({ contexto: 'ABERTURA' });
    if (s === 'abrir-turno') return JSON.stringify({ contexto: 'TURNO' });
    return '';
  });
  const transformar = async () => {
    const saida = { system: [] };
    await o.ganchos['experimental.chat.system.transform']({ sessionID: 'ses_a' }, saida);
    return saida.system;
  };
  await o.ganchos['chat.message']({ sessionID: 'ses_a' }, { parts: [] });
  assert.deepStrictEqual(await transformar(), ['ABERTURA', 'TURNO']);
  await o.ganchos.event({ event: { type: 'session.deleted', properties: { info: { id: 'ses_a' } } } });
  o.chamadas.length = 0;
  assert.deepStrictEqual(await transformar(), ['ABERTURA']);
  assert.strictEqual(o.chamadas.filter((c) => c.script === 'abertura').length, 1);
});

test('opencode: falha da ponte libera (R6) e fica dita no stderr, com o portao e o erro', async () => {
  const o = await plugin(() => { throw new Error('quebrou'); });
  const f = fixture('opencode-tool.execute.before-write');
  const dito = await stderrDe(() => o.ganchos['tool.execute.before'](f.input, f.output));
  assert.match(dito, /^sworn: .*portao-escopo.*\(quebrou\)/m);
  // s296 (D763): a mensagem diz o que fazer, com o caminho real do instalador.
  assert.ok(dito.includes(instalar.comandoDoInstalar(RAIZ, '--conferir opencode')), dito);
});

test('opencode: erro sem message (texto lancado, objeto do SDK) sai no stderr, nunca "(undefined)"', async () => {
  const f = fixture('opencode-tool.execute.before-write');
  const casos = [['quebrou em texto', '(quebrou em texto)'], [{ name: 'Falha' }, '({"name":"Falha"})']];
  for (const [erro, esperado] of casos) {
    const o = await plugin(() => { throw erro; });
    const dito = await stderrDe(() => o.ganchos['tool.execute.before'](f.input, f.output));
    assert.ok(dito.includes(esperado), dito);
    assert.doesNotMatch(dito, /undefined/);
  }
});

test('opencode: a abertura que falha nao fica guardada: a chamada seguinte ao modelo tenta de novo', async () => {
  let falhar = true;
  const o = await plugin((s) => {
    if (s !== 'abertura') return '';
    if (falhar) { falhar = false; throw new Error('abertura fora'); }
    return JSON.stringify({ contexto: 'ABERTURA' });
  });
  const f = fixture('opencode-experimental.chat.system.transform');
  const um = { system: [] };
  const dois = { system: [] };
  await stderrDe(() => o.ganchos['experimental.chat.system.transform'](f.input, um));
  await o.ganchos['experimental.chat.system.transform'](f.input, dois);
  assert.deepStrictEqual(um.system, []);
  assert.deepStrictEqual(dois.system, ['ABERTURA']);
  assert.strictEqual(o.chamadas.filter((c) => c.script === 'abertura').length, 2);
});

test('opencode: a chamada sem sessao (a do Agent.generate) nao roda a abertura nem recebe contexto', async () => {
  const o = await plugin((s) => (s === 'abertura' ? JSON.stringify({ contexto: 'ABERTURA' }) : ''));
  const saida = { system: ['base'] };
  await o.ganchos['experimental.chat.system.transform']({ model: {} }, saida);
  assert.deepStrictEqual(saida.system, ['base']);
  assert.strictEqual(o.chamadas.length, 0);
});

test('opencode: hooks.json ilegivel libera (R6): o plugin carrega, nenhum portao roda e o stderr diz', async () => {
  let o;
  const dito = await stderrDe(async () => {
    o = await plugin(() => JSON.stringify({ negar: 'nao devia rodar' }), () => { throw new Error('sem hooks.json'); });
  });
  assert.match(dito, /^sworn: .*hooks\.json.*\(sem hooks\.json\)/m);
  const f = fixture('opencode-tool.execute.before-write');
  await o.ganchos['tool.execute.before'](f.input, f.output);
  assert.strictEqual(o.chamadas.length, 0);
});

// Pendencia #27 (2026-12-16): o OpenCode 2.x (2.5.1) so carrega `export default { id, setup(ctx) }`, e os ganchos
// chegam como um evento so, mutavel. Formatos tirados das sondas na 2.5.1 (RELATORIO-OC2.md).
/** O plugin V2 com a ponte de mentira e um ctx de mentira que guarda os ganchos e entrega os eventos dados. */
async function pluginV2(responder, sessoes = {}, opcoes = {}) {
  const mod = await import(pathToFileURL(path.join(RAIZ, 'opencode', 'sworn.mjs')).href);
  const chamadas = [];
  const prompts = [];
  // A ponte real serializa a entrada na hora; a copia evita ver o que o plugin muda depois.
  const rodar = (harness, script, bruta) => {
    chamadas.push({ harness, script, bruta: JSON.parse(JSON.stringify(bruta)) });
    return (responder && responder(script, bruta)) || '';
  };
  const ganchos = {};
  let soltar;
  const fila = [];
  const ctx = {
    location: { directory: 'C:\\dev\\proj' },
    tool: { hook: async (nome, fn) => { ganchos['tool.' + nome] = fn; } },
    session: {
      hook: async (nome, fn) => { ganchos['session.' + nome] = fn; },
      // Como na 2.5.1: get(id) solto da SchemaError; so get({sessionID}) responde.
      get: opcoes.get || async function (a) {
        if (!a || typeof a !== 'object') throw new Error('SchemaError(Expected object)');
        return Object.assign({ id: a.sessionID }, sessoes[a.sessionID] || {});
      },
      prompt: async (a) => { prompts.push(a); return { id: 'msg_1' }; }
    },
    model: opcoes.model,
    event: { subscribe: opcoes.subscribe || (({ signal }) => ({ [Symbol.asyncIterator]() {
      return { next: () => new Promise((ok) => {
        if (signal.aborted) return ok({ done: true });
        if (fila.length) return ok({ value: fila.shift(), done: false });
        soltar = ok;
        signal.addEventListener('abort', () => ok({ done: true }), { once: true });
      }) };
    } })) }
  };
  const emitir = async (type, data, cru) => {
    // A forma do evento do subscribe no 2.5.1 real: `data` direto no evento; `cru` manda o valor como veio.
    const ev = cru !== undefined ? cru.valor : { type, data };
    if (soltar) { const s = soltar; soltar = undefined; s({ value: ev, done: false }); } else fila.push(ev);
    for (let i = 0; i < 20; i += 1) await new Promise((ok) => setImmediate(ok));
  };
  const parar = await mod.criarV2(rodar, ponte.lerGanchos).setup(ctx);
  return { ganchos, chamadas, prompts, emitir, parar };
}

test('opencode 2: o modulo exporta o default com id e setup, e o SwornPlugin da 1.x segue', async () => {
  const mod = await import(pathToFileURL(path.join(RAIZ, 'opencode', 'sworn.mjs')).href);
  assert.strictEqual(mod.default.id, 'sworn');
  assert.strictEqual(typeof mod.default.setup, 'function');
  assert.strictEqual(typeof mod.SwornPlugin, 'function');
});

test('opencode 2: o default tambem tem o server() da 1.x, com os ganchos do SwornPlugin, e o server do criarV2 nega', async () => {
  const mod = await import(pathToFileURL(path.join(RAIZ, 'opencode', 'sworn.mjs')).href);
  assert.strictEqual(typeof mod.default.server, 'function');
  // montar nao roda script nenhum: o default.server() e o SwornPlugin() montam os mesmos ganchos
  const alvo = { client: {}, directory: 'C:\\dev\\proj' };
  assert.deepStrictEqual(Object.keys(await mod.default.server(alvo)).sort(), Object.keys(await mod.SwornPlugin(alvo)).sort());
  const rodar = (h, s) => (s === 'portao-escopo' ? JSON.stringify({ negar: 'fora do escopo' }) : '');
  const v1 = await mod.criarV2(rodar, ponte.lerGanchos).server({ client: {}, directory: 'C:\\dev\\proj' });
  await assert.rejects(v1['tool.execute.before']({ tool: 'bash', sessionID: 's', callID: 'c' }, { args: { command: 'echo oi' } }), /fora do escopo/);
});

test('opencode 2: o shell negado vira throw, e a ponte recebe o nome e os campos da 1.x (Bash, command)', async () => {
  const o = await pluginV2((s) => (s === 'portao-escopo' ? JSON.stringify({ negar: 'fora do escopo' }) : ''));
  const e = { tool: 'shell', sessionID: 'ses_a', agent: 'build', id: 'call_1', input: { command: 'echo oi' } };
  await assert.rejects(o.ganchos['tool.execute.before'](e), /fora do escopo/);
  const c = o.chamadas.find((x) => x.script === 'portao-escopo');
  assert.strictEqual(c.bruta.cwd, 'C:\\dev\\proj');
  const [n] = harnessLib.normalizar('opencode', c.bruta, 'PreToolUse');
  assert.strictEqual(n.tool_name, 'Bash');
  assert.strictEqual(n.tool_input.command, 'echo oi');
  assert.strictEqual(n.session_id, 'ses_a');
  o.parar();
});

// D1023 (pendencia #53): as variantes da 2.6.3 e a entrada do gancho `context`, como a sonda de 2026-12-24 as viu.
const NIVEL = (id) => ({ id, settings: { reasoningEffort: id } });
const MODELOS = { list: async () => ({ location: {}, data: [{ providerID: 'outro', id: 'm1', variants: [] },
  { providerID: 'p', id: 'm1', variants: ['low', 'medium', 'high', 'max'].map(NIVEL) },
  { providerID: 'p', id: 'seco', variants: [] }] }) };
const contexto = (variant, extra) => Object.assign({ sessionID: 'ses_filha', agent: 'sworn-inspector', system: [],
  messages: [], model: { id: 'm1', providerID: 'p', variant }, options: { temperatura: 1 } }, extra);

test('opencode 2: o inspetor roda um nivel acima do da sessao; outro agente, topo e modelo sem nivel ficam como estao', async () => {
  const o = await pluginV2(undefined, {}, { model: MODELOS });
  const casos = [[contexto('low'), 'medium'], [contexto('high'), 'max'], [contexto('default'), 'high'],
    [contexto(undefined), 'high'], [contexto('max'), undefined], [contexto('meu-nivel'), undefined],
    [contexto('low', { agent: 'sworn-reader' }), undefined],
    [contexto('low', { model: { id: 'seco', providerID: 'p', variant: 'low' } }), undefined],
    // sem `system` a chamada tambem sobe
    [contexto('low', { system: undefined }), 'medium']];
  for (const [e, quer] of casos) {
    await o.ganchos['session.context'](e);
    assert.deepStrictEqual(e.options, Object.assign({ temperatura: 1 }, quer ? { reasoningEffort: quer } : {}),
      JSON.stringify(e.model) + e.agent);
  }
  // sem variant, o nivel que ja vem nas opcoes e o de partida: nunca baixa
  for (const [variant, tem, quer] of [['default', 'max', 'max'], [undefined, 'high', 'max'], ['default', 'turbo', 'turbo']]) {
    const e = contexto(variant, { options: { reasoningEffort: tem } });
    await o.ganchos['session.context'](e);
    assert.deepStrictEqual(e.options, { reasoningEffort: quer }, variant + ' ' + tem);
  }
  o.parar();
});

test('opencode 2: a lista de modelos que falha deixa a chamada seguir e diz o efeito', async () => {
  const o = await pluginV2(undefined, {}, { model: { list: async () => { throw new Error('lista fora'); } } });
  const e = contexto('low');
  const dito = await stderrDe(() => o.ganchos['session.context'](e));
  assert.deepStrictEqual(e.options, { temperatura: 1 });
  assert.match(dito, /lista fora.*nivel da sessao/);
  o.parar();
});

test('opencode: na 1.x o inspetor sobe pelo chat.params, e juizAcima false desliga', async () => {
  const niveis = { low: { reasoningEffort: 'low' }, medium: { reasoningEffort: 'medium' },
    high: { reasoningEffort: 'high' }, vazia: {} };
  const chamar = async (o, agent, options, variants) => {
    const saida = { options };
    await o.ganchos['chat.params']({ sessionID: 's', agent, model: { variants } }, saida);
    return saida.options;
  };
  const o = await plugin();
  // o nivel que ja vem nas opcoes e o da sessao; sem ele, o padrao conta como medium
  assert.deepStrictEqual(await chamar(o, 'sworn-inspector', { a: 1 }, niveis), { a: 1, reasoningEffort: 'high' });
  assert.deepStrictEqual(await chamar(o, 'sworn-inspector', { reasoningEffort: 'low' }, niveis), { reasoningEffort: 'medium' });
  assert.deepStrictEqual(await chamar(o, 'sworn-inspector', { reasoningEffort: 'high' }, niveis), { reasoningEffort: 'high' });
  // o que e igual em todo nivel nao diz o nivel; o nivel fora da lista do modelo fica como veio, sem baixar
  const comResumo = Object.fromEntries(['low', 'medium', 'high', 'xhigh'].map((n) => [n, { reasoningEffort: n, resumo: 'auto' }]));
  assert.deepStrictEqual(await chamar(o, 'sworn-inspector', { reasoningEffort: 'high', resumo: 'longo' }, comResumo),
    { reasoningEffort: 'xhigh', resumo: 'auto' });
  assert.deepStrictEqual(await chamar(o, 'sworn-inspector', { reasoningEffort: 'xhigh', resumo: 'longo' }, comResumo),
    { reasoningEffort: 'xhigh', resumo: 'longo' });
  assert.deepStrictEqual(await chamar(o, 'sworn-inspector', { reasoningEffort: 'turbo' }, niveis), { reasoningEffort: 'turbo' });
  // com duas opcoes que variam, o nivel e o que bate nas duas
  const duas = { low: { e: 'low', teto: 1 }, high: { e: 'high', teto: 1 }, max: { e: 'high', teto: 2 } };
  assert.deepStrictEqual(await chamar(o, 'sworn-inspector', { e: 'high', teto: 1 }, duas), { e: 'high', teto: 2 });
  assert.deepStrictEqual(await chamar(o, 'sworn-inspector', { e: 'high', teto: 9 }, duas), { e: 'high', teto: 9 });
  // opcao aninhada: conta so a folha que muda de nivel para nivel, nao o objeto em volta dela
  const dentro = Object.fromEntries(['low', 'medium', 'high'].map((n, i) => [n, { t: { inclui: true, teto: i } }]));
  assert.deepStrictEqual(await chamar(o, 'sworn-inspector', { t: { inclui: true } }, dentro), { t: { inclui: true, teto: 2 } });
  assert.deepStrictEqual(await chamar(o, 'sworn-inspector', { t: { inclui: false, teto: 0 } }, dentro), { t: { inclui: true, teto: 1 } });
  assert.deepStrictEqual(await chamar(o, 'sworn-inspector', { t: { teto: 9 } }, dentro), { t: { teto: 9 } });
  // o mesmo nome fora do objeto e outra opcao
  assert.deepStrictEqual(await chamar(o, 'sworn-inspector', { teto: 9 }, dentro), { teto: 9, t: { inclui: true, teto: 2 } });
  assert.deepStrictEqual(await chamar(o, 'sworn-reader', {}, niveis), {});
  assert.deepStrictEqual(await chamar(o, 'sworn-inspector', {}, undefined), {});
  const p = pastas();
  fs.mkdirSync(path.join(p.projeto, '.git'), { recursive: true });
  fs.mkdirSync(path.join(p.projeto, '.claude', 'sworn'), { recursive: true });
  fs.writeFileSync(path.join(p.projeto, '.claude', 'sworn', 'projeto.json'), '{"juizAcima": false}');
  const mod = await import(pathToFileURL(path.join(RAIZ, 'opencode', 'sworn.mjs')).href);
  const desligado = { ganchos: await mod.criar(() => '')({ client: {}, directory: p.projeto }) };
  assert.deepStrictEqual(await chamar(desligado, 'sworn-inspector', {}, niveis), {});
  // Falha ao subir: a chamada segue no nivel dela, e o stderr diz.
  const dito = await stderrDe(() => o.ganchos['chat.params']({ agent: 'sworn-inspector',
    get model() { throw new Error('caiu'); } }, { options: {} }));
  assert.match(dito, /esforco do inspetor[^]*caiu/);
});

test('opencode 2: write, edit e read com `path` chegam ao portao como Write, Edit e Read com file_path', async () => {
  const o = await pluginV2();
  const casos = [
    ['write', { path: 'C:\\dev\\proj\\b.txt', content: 'b' }, 'Write'],
    ['edit', { path: 'a.txt', oldString: 'um', newString: 'dois' }, 'Edit'],
    ['read', { path: 'a.txt' }, 'Read']
  ];
  for (const [tool, input, nome] of casos) {
    o.chamadas.length = 0;
    await o.ganchos['tool.execute.before']({ tool, sessionID: 'ses_a', id: 'c', input });
    const [n] = harnessLib.normalizar('opencode', o.chamadas[0].bruta, 'PreToolUse');
    assert.strictEqual(n.tool_name, nome);
    assert.strictEqual(n.tool_input.file_path, input.path);
    if (tool === 'edit') assert.deepStrictEqual([n.tool_input.old_string, n.tool_input.new_string], ['um', 'dois']);
  }
  // a 2.5.1 le `path ?? filePath`: com os dois, o portao confere o `path`, o arquivo que o OpenCode grava de fato
  for (const tool of ['write', 'edit', 'read']) {
    o.chamadas.length = 0;
    await o.ganchos['tool.execute.before']({ tool, sessionID: 'ses_a', id: 'c',
      input: { path: 'fora.txt', filePath: 'src/a.js', content: 'x', oldString: 'a', newString: 'b' } });
    const [n] = harnessLib.normalizar('opencode', o.chamadas[0].bruta, 'PreToolUse');
    assert.strictEqual(n.tool_input.file_path, 'fora.txt', tool + ': o path manda sobre o filePath');
  }
  // sem o path (ou nulo), vale o filePath
  o.chamadas.length = 0;
  await o.ganchos['tool.execute.before']({ tool: 'write', sessionID: 'ses_a', id: 'c',
    input: { path: null, filePath: 'src/a.js', content: 'x' } });
  assert.strictEqual(harnessLib.normalizar('opencode', o.chamadas[0].bruta, 'PreToolUse')[0].tool_input.file_path, 'src/a.js');
  o.parar();
});

test('opencode 2: o patch (patchText) vira um Write ou Edit por arquivo, como o apply_patch da 1.x', async () => {
  const o = await pluginV2();
  const patchText = '*** Begin Patch\n*** Add File: novo.js\n+x\n*** Update File: velho.js\n@@\n-a\n+b\n*** End Patch';
  await o.ganchos['tool.execute.before']({ tool: 'patch', sessionID: 'ses_a', id: 'c', input: { patchText } });
  const lista = harnessLib.normalizar('opencode', o.chamadas[0].bruta, 'PreToolUse');
  assert.deepStrictEqual(lista.map((x) => x.tool_input.file_path).sort(), ['novo.js', 'velho.js']);
  o.parar();
});

// Sonda 5 (2.5.1): o subagent recebe {agent, description, prompt}, volta na hora com {sessionID, status: 'running'} e o
// texto do filho chega depois como <background-result kind="subagent" ...>, numa mensagem de usuario.
const FUNDO = (filho, texto) => ({ id: 'msg_fundo_' + filho, role: 'user', metadata: { source: 'subagent', childID: filho },
  content: [{ type: 'text', text: '<background-result kind="subagent" sessionID="' + filho + '" state="completed" ' +
    'description="revisar">\n' + texto + '\n</background-result>' }] });
const SUBAGENTE = { tool: 'subagent', sessionID: 'ses_a', id: 'c9',
  input: { agent: 'sworn-inspector', description: 'revisar', prompt: 'leia A e B' } };

test('opencode 2: o subagent chega ao portao como Agent, com o `agent` no subagent_type', async () => {
  const o = await pluginV2();
  await o.ganchos['tool.execute.before'](Object.assign({}, SUBAGENTE));
  const c = o.chamadas.find((x) => x.script === 'ganchos-do-agente');
  const [n] = harnessLib.normalizar('opencode', c.bruta, 'PreToolUse');
  assert.strictEqual(n.tool_name, 'Agent');
  assert.strictEqual(n.tool_input.subagent_type, 'sworn:inspector');
  assert.strictEqual(n.tool_input.prompt, 'leia A e B');
  o.parar();
});

test('opencode 2: o background-result do subagent vira SubagentHandback, uma vez, com o tipo do agente', async () => {
  const o = await pluginV2((s) => (s === 'ganchos-do-agente' ? JSON.stringify({ contexto: 'GRAVADO' }) : ''));
  await o.ganchos['tool.execute.after'](Object.assign({ status: 'completed', result: {
    output: { sessionID: 'ses_filho', status: 'running', output: 'The subagent is working in the background' },
    content: [{ type: 'text', text: 'The subagent is working in the background' }],
    metadata: { sessionID: 'ses_filho', status: 'running' } } }, SUBAGENTE));
  const msgs = [{ role: 'user', content: [{ type: 'text', text: 'revise' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'lancei' }] }, FUNDO('ses_filho', '{"vereditos": []}')];
  const um = { sessionID: 'ses_a', agent: 'build', system: [], messages: msgs };
  await o.ganchos['session.context'](um);
  // o mesmo passo de novo (nova tentativa do modelo) nao repete o handback
  await o.ganchos['session.context']({ sessionID: 'ses_a', agent: 'build', system: [], messages: msgs });
  const handbacks = o.chamadas.filter((x) => x.script === 'ganchos-do-agente')
    .map((x) => harnessLib.normalizar('opencode', x.bruta, 'PostToolUse')[0])
    .filter((n) => n.tool_name === 'SubagentHandback');
  assert.strictEqual(handbacks.length, 1);
  assert.strictEqual(handbacks[0].agent_id, 'ses_filho');
  assert.strictEqual(handbacks[0].agent_type, 'sworn:inspector');
  assert.strictEqual(handbacks[0].tool_input.message, '{"vereditos": []}');
  // o contexto do pos-ferramenta do handback chega ao modelo pelo system
  assert.ok(um.system.some((t) => t.text === 'GRAVADO'), JSON.stringify(um.system));
  o.parar();
});

test('opencode 2: o background-result de antes da ultima resposta (um --continue) nao vira handback de novo', async () => {
  const o = await pluginV2();
  const msgs = [FUNDO('ses_velho', 'feito'), { role: 'assistant', content: [{ type: 'text', text: 'ok' }] },
    { role: 'user', content: [{ type: 'text', text: 'e agora?' }] }];
  await o.ganchos['session.context']({ sessionID: 'ses_a', agent: 'build', system: [], messages: msgs });
  const tasks = o.chamadas.filter((x) => x.bruta && x.bruta.tool_name === 'task');
  assert.strictEqual(tasks.length, 0);
  o.parar();
});

test('opencode 2: o contexto do pos-ferramenta entra no conteudo do resultado, e a ponte le a saida como texto', async () => {
  const o = await pluginV2((s) => (s === 'marcar-trabalho' ? JSON.stringify({ contexto: 'KIWI' }) : ''));
  const e = { tool: 'shell', sessionID: 'ses_a', id: 'c', input: { command: 'echo oi' }, status: 'completed',
    result: { output: { exitCode: 0, output: 'oi\n' }, content: [{ type: 'text', text: 'oi\n' }] } };
  await o.ganchos['tool.execute.after'](e);
  assert.deepStrictEqual(e.result.content, [{ type: 'text', text: 'oi\n' }, { type: 'text', text: 'KIWI' }]);
  const c = o.chamadas.find((x) => x.script === 'marcar-trabalho');
  const [n] = harnessLib.normalizar('opencode', c.bruta, 'PostToolUse');
  assert.strictEqual(n.tool_name, 'Bash');
  assert.strictEqual(n.tool_response, 'oi\n');
  // Sem contexto, o resultado fica como veio.
  const s = await pluginV2();
  const intacto = { tool: 'read', sessionID: 'ses_a', id: 'c', input: { path: 'a.txt' },
    result: { output: { type: 'text', content: 'linha\n' }, content: [{ type: 'text', text: 'linha' }] } };
  await s.ganchos['tool.execute.after'](intacto);
  assert.strictEqual(intacto.result.content.length, 1);
  o.parar(); s.parar();
});

test('opencode 2: a abertura entra no system como {type, text}, uma vez por sessao, com o contexto do turno', async () => {
  const o = await pluginV2((s) => {
    if (s === 'abertura') return JSON.stringify({ contexto: 'ABERTURA' });
    if (s === 'abrir-turno') return JSON.stringify({ contexto: 'TURNO' });
    return '';
  });
  const base = { type: 'text', text: 'base' };
  const um = { sessionID: 'ses_a', agent: 'build', system: [base], messages: [] };
  await o.ganchos['session.context'](um);
  await o.ganchos['session.prompt']({ sessionID: 'ses_a', messageID: 'm', prompt: { text: 'faca X', files: [] } });
  const dois = { sessionID: 'ses_a', agent: 'build', system: [base], messages: [] };
  await o.ganchos['session.context'](dois);
  assert.deepStrictEqual(um.system, [base, { type: 'text', text: 'ABERTURA' }]);
  assert.deepStrictEqual(dois.system.map((t) => t.text), ['base', 'ABERTURA', 'TURNO']);
  assert.strictEqual(o.chamadas.filter((c) => c.script === 'abertura').length, 1);
  const p = o.chamadas.find((c) => c.script === 'abrir-turno');
  const [n] = harnessLib.normalizar('opencode', p.bruta, 'UserPromptSubmit');
  assert.strictEqual(n.prompt, 'faca X');
  o.parar();
});

test('opencode 2: o segurar do prompt vira throw no gancho prompt', async () => {
  const o = await pluginV2((s) => (s === 'abrir-turno' ? JSON.stringify({ segurar: 'espere' }) : ''));
  await assert.rejects(o.ganchos['session.prompt']({ sessionID: 'ses_a', prompt: { text: 'x' } }), /espere/);
  o.parar();
});

test('opencode 2: a compactacao poe a abertura do compact no system do resumo e nas chamadas seguintes', async () => {
  const o = await pluginV2((s, b) => (s === 'abertura' ? JSON.stringify({
    contexto: b.hook_event_name === 'experimental.session.compacting' ? 'RELEIA' : 'ABERTURA' }) : ''));
  await o.ganchos['session.context']({ sessionID: 'ses_a', system: [] });
  const resumo = { sessionID: 'ses_a', system: [], messages: [] };
  await o.ganchos['session.compaction'](resumo);
  const depois = { sessionID: 'ses_a', system: [] };
  await o.ganchos['session.context'](depois);
  assert.deepStrictEqual(resumo.system, [{ type: 'text', text: 'RELEIA' }]);
  assert.deepStrictEqual(depois.system, [{ type: 'text', text: 'RELEIA' }]);
  o.parar();
});

test('opencode 2: o fim do turno (execution.succeeded) que barra reenvia o motivo na sessao de topo; a filha passa', async () => {
  const o = await pluginV2((s) => (s === 'portao-fecho' ? JSON.stringify({ bloquear: 'falta a prova' }) : ''),
    { ses_filha: { parentID: 'ses_topo' } });
  await o.emitir('session.execution.succeeded', { sessionID: 'ses_filha' });
  assert.strictEqual(o.prompts.length, 0);
  await o.emitir('session.execution.started', { sessionID: 'ses_topo' });
  assert.strictEqual(o.prompts.length, 0);
  await o.emitir('session.execution.succeeded', { sessionID: 'ses_topo' });
  assert.deepStrictEqual(o.prompts, [{ sessionID: 'ses_topo', text: 'falta a prova' }]);
  const c = o.chamadas.find((x) => x.script === 'portao-fecho');
  const [n] = harnessLib.normalizar('opencode', c.bruta, 'Stop');
  assert.strictEqual(n.session_id, 'ses_topo');
  o.parar();
});

test('opencode 2: o motivo reenviado nao abre turno, e o prompt da sessao filha leva a marca subagente', async () => {
  let consultas = 0;
  const o = await pluginV2(FECHO_BARRA, {}, { get: async (a) => {
    consultas += 1;
    return { id: a.sessionID, parentID: a.sessionID === 'ses_filha' ? 'ses_topo' : undefined };
  } });
  await o.emitir('session.execution.succeeded', { sessionID: 'ses_topo' });
  await o.ganchos['session.prompt']({ sessionID: 'ses_topo', prompt: { text: 'falta a prova' } });
  assert.strictEqual(abriuTurno(o).length, 0);
  await o.ganchos['session.prompt']({ sessionID: 'ses_topo', prompt: { text: 'pedido' } });
  await o.ganchos['session.prompt']({ sessionID: 'ses_filha', prompt: { text: 'faca isto' } });
  assert.deepStrictEqual(abriuTurno(o).map((c) => c.bruta.subagente), [undefined, true]);
  const antes = consultas;
  await o.ganchos['session.prompt']({ sessionID: 'ses_filha', prompt: { text: 'mais isto' } });
  assert.strictEqual(abriuTurno(o)[2].bruta.subagente, true);
  assert.strictEqual(consultas, antes, 'a sessao ja conhecida nao se consulta de novo');
  o.parar();
});

// Revisao cega da 0.100.1, ronda 1 (opencode/sworn.mjs).
test('opencode 2: evento nulo na escuta nao derruba o portao de fecho', async () => {
  const o = await pluginV2((s) => (s === 'portao-fecho' ? JSON.stringify({ bloquear: 'falta a prova' }) : ''));
  const erro = await stderrDe(async () => {
    await o.emitir(null, null, { valor: null });
    await o.emitir('session.execution.succeeded', { sessionID: 'ses_topo' });
  });
  assert.strictEqual(erro, '');
  assert.deepStrictEqual(o.prompts, [{ sessionID: 'ses_topo', text: 'falta a prova' }]);
  o.parar();
});

test('opencode 2: a escuta de eventos que acaba sem erro avisa no stderr que o fecho parou', async () => {
  const fim = { subscribe: () => ({ [Symbol.asyncIterator]() { return { next: async () => ({ done: true }) }; } }) };
  let o;
  const erro = await stderrDe(async () => {
    o = await pluginV2(undefined, {}, fim);
    for (let i = 0; i < 20; i += 1) await new Promise((ok) => setImmediate(ok));
  });
  assert.match(erro, /escuta de eventos do OpenCode acabou/);
  assert.match(erro, /fecho/);
  assert.match(erro, /[Rr]einicie o OpenCode/);
  // parado de proposito (o plugin descarregado) nao avisa
  const quieto = await stderrDe(async () => {
    const p = await pluginV2();
    p.parar();
    for (let i = 0; i < 20; i += 1) await new Promise((ok) => setImmediate(ok));
  });
  assert.strictEqual(quieto, '');
  o.parar();
});

test('opencode 2: a falha no fim do turno diz que o fecho nao conferiu este turno', async () => {
  // session.get sem dado: o v1.event rejeita depois da consulta
  const o = await pluginV2(undefined, {}, { get: async () => null });
  const erro = await stderrDe(async () => {
    await o.emitir('session.execution.succeeded', { sessionID: 'ses_x' });
  });
  assert.doesNotMatch(erro, /o fim do turno falhou/);
  assert.match(erro, /este turno fechou sem a conferencia do fecho/);
  o.parar();
});

test('opencode 2: o segurar do prompt diz o motivo no stderr (a 2.5.1 mostra so UnexpectedStatus: 500)', async () => {
  const o = await pluginV2((s) => (s === 'abrir-turno' ? JSON.stringify({ segurar: 'grave o handoff antes' }) : ''));
  const erro = await stderrDe(async () => {
    await assert.rejects(o.ganchos['session.prompt']({ sessionID: 'ses_a', prompt: { text: 'x' } }), /grave o handoff/);
  });
  assert.match(erro, /grave o handoff antes/);
  o.parar();
});

test('opencode 2: dois background-result na mesma parte de texto viram dois handbacks', async () => {
  const o = await pluginV2();
  const dois = { id: 'msg_dois', role: 'user', content: [{ type: 'text', text:
    '<background-result kind="subagent" sessionID="ses_1" state="completed">\num\n</background-result>\n' +
    '<background-result kind="subagent" sessionID="ses_2" state="completed">\ndois\n</background-result>' }] };
  await o.ganchos['session.context']({ sessionID: 'ses_a', system: [], messages: [
    { role: 'assistant', content: [{ type: 'text', text: 'lancei' }] }, dois] });
  const filhos = o.chamadas.filter((x) => x.script === 'ganchos-do-agente')
    .map((x) => harnessLib.normalizar('opencode', x.bruta, 'PostToolUse')[0])
    .filter((n) => n.tool_name === 'SubagentHandback').map((n) => n.agent_id);
  assert.deepStrictEqual(filhos, ['ses_1', 'ses_2']);
  o.parar();
});

test('opencode 2: contexto sem onde entrar (system ou resultado que nao e objeto) chega na chamada seguinte', async () => {
  const o = await pluginV2((s) => (s === 'ganchos-do-agente' || s === 'marcar-trabalho'
    ? JSON.stringify({ contexto: 'GUARDADO-' + s }) : ''));
  const msgs = [{ role: 'assistant', content: [{ type: 'text', text: 'lancei' }] }, FUNDO('ses_f', 'feito')];
  await o.ganchos['session.context']({ sessionID: 'ses_a', messages: msgs }); // sem system
  await o.ganchos['tool.execute.after']({ tool: 'shell', sessionID: 'ses_a', id: 'c', input: { command: 'ls' },
    result: 'texto cru' });
  const depois = { sessionID: 'ses_a', system: [], messages: msgs };
  await o.ganchos['session.context'](depois);
  // o juntar da ponte une os contextos de uma chamada num texto so: uma entrada por chamada guardada
  const textos = depois.system.map((t) => t.text);
  assert.strictEqual(textos.filter((t) => /GUARDADO-ganchos-do-agente/.test(t) && /GUARDADO-marcar-trabalho/.test(t)).length, 2,
    JSON.stringify(textos));
  // entregue uma vez so
  const mais = { sessionID: 'ses_a', system: [], messages: msgs };
  await o.ganchos['session.context'](mais);
  assert.ok(!mais.system.some((t) => /^GUARDADO/.test(t.text)), JSON.stringify(mais.system));
  o.parar();
});

// #61 (D1030): a pasta skills/ que existe e nao se le virava lista vazia, calada: o harness ficava sem as skills e o
// instalador dizia que estava tudo gravado. A pasta que nao existe segue sem aviso (plugin sem skills).
test('#61 instalar: a pasta skills/ que nao se le fica dita nos passos; a que nao existe, nao', () => {
  for (const h of harnessLib.HARNESSES) {
    const torta = Object.assign(pastas(), { raiz: path.join(TMP, 'sworn-skills-tortas-' + h) });
    fs.mkdirSync(torta.raiz, { recursive: true });
    fs.writeFileSync(path.join(torta.raiz, 'skills'), 'nao e pasta\n');
    const r = instalar.instalar(h, torta);
    assert.ok(r.passos.some((s) => s.includes('skills/') && s.includes('não pôde ser lida')), h + ': ' + r.passos.join('\n'));
    const sem = Object.assign(pastas(), { raiz: path.join(TMP, 'sworn-sem-skills-' + h) });
    fs.mkdirSync(sem.raiz, { recursive: true });
    assert.ok(!instalar.instalar(h, sem).passos.some((s) => s.includes('não pôde ser lida')), h);
  }
});
