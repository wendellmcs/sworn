'use strict';
// D1024 (etapa 6): na abertura de um projeto configurado, o harness que a maquina tem e de que o projeto guarda rastro
// ganha os ganchos do sworn sem a pessoa rodar o instalar.js, e os que apontam para uma versao que saiu sao regravados.
// Tudo dentro do projeto, com linha dita, desfazer, chave de desligar e sem repetir.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const comum = require('./lib/comum.js');
// O estado das sessoes e so desta rodada: o id leva o pid, o Windows reusa o pid, e na Temp comum o estado de uma rodada
// velha (fica ate 7 dias) ja trazia as tentativas gastas. Foi o "0 !== 5" do teto do corte na suite inteira (2026-12-25).
process.env.SWORN_TMP = comum.pasta('harness-sozinho-estado');
delete process.env.CI;
const automatico = require('../scripts/lib/automatico.js');
const instalar = require('../scripts/instalar.js');
const sozinho = require('../scripts/lib/harness-sozinho.js');

const VARIAVEL = '${CLAUDE_' + 'PLUGIN_ROOT}';
let conta = 0;
function sessao() { return 'hs-' + process.pid + '-' + (++conta); }
function gravar(dir, rel, texto) {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), texto);
}
function ha(dir, rel) { return fs.existsSync(path.join(dir, rel)); }
function ler(dir, rel) { return fs.readFileSync(path.join(dir, rel), 'utf8'); }
function json(dir, rel) { return JSON.parse(ler(dir, rel)); }

/** Uma copia pequena do plugin em <cache>/<versao>: a ponte, uma skill e um agente. */
function plugin(cache, versao) {
  const raiz = path.join(cache, versao);
  gravar(raiz, 'scripts/ponte.js', '');
  gravar(raiz, 'skills/review/SKILL.md', '---\nname: review\n---\nRode node "' + VARIAVEL + '/scripts/x.js".\n');
  gravar(raiz, 'skills/review/nota.txt', 'bytes');
  gravar(raiz, 'agents/inspector.md', '---\ndescription: le\ntools: Read, Grep\n---\ncorpo\n');
  return raiz;
}

/** Projeto configurado, pasta pessoal vazia e uma pasta do PATH com os programas de `programas`. */
function cena(arquivos, programas) {
  const base = comum.pasta('harness-sozinho');
  const raiz = path.join(base, 'projeto');
  const casa = path.join(base, 'casa');
  const bin = path.join(base, 'bin');
  gravar(raiz, '.claude/sworn/projeto.json', '{}');
  fs.mkdirSync(casa, { recursive: true });
  fs.mkdirSync(bin, { recursive: true });
  for (const [rel, texto] of Object.entries(arquivos || {})) gravar(raiz, rel, texto);
  for (const p of programas || []) gravar(bin, p + (process.platform === 'win32' ? '.cmd' : ''), '');
  const cache = path.join(base, 'cache');
  return { raiz, casa, cache, bin, plugin: plugin(cache, '0.2.0'), env: { PATH: bin } };
}
function ligar(c, extra) {
  return sozinho.ligar(Object.assign({ raiz: c.raiz, projeto: {}, sessao: sessao(), env: c.env, casa: c.casa, plugin: c.plugin },
    extra));
}
/** Poe `pasta` na lista de projetos do Codex da pasta pessoal, como o Codex grava (tabela com aspas simples). */
function confiar(c, pasta, nivel) {
  gravar(c.casa, '.codex/config.toml', 'model = "x"\n\n[projects.\'' + pasta + '\']\ntrust_level = "' + (nivel || 'trusted') + '"\n');
}
const instalado = (c, h) => json(c.raiz, '.claude/sworn/ligado/' + h + '/instalado.json');

test('D1024: com o Codex na maquina e rastro dele no projeto, a abertura grava os ganchos, diz o que fez e o que falta', () => {
  const c = cena({ 'AGENTS.md': '# do projeto\n' }, ['codex']);
  confiar(c, c.raiz);
  const linhas = ligar(c);
  assert.strictEqual(linhas.length, 1, linhas.join('\n'));
  const hooks = json(c.raiz, '.codex/hooks.json').hooks;
  assert.ok(hooks.SessionStart[0].hooks[0].command.includes(c.plugin.replace(/\\/g, '/') + '/scripts/ponte.js" codex '));
  assert.match(ler(c.raiz, 'AGENTS.md'), /^# do projeto\n\n<!-- sworn:ligar codex /);
  assert.strictEqual(path.resolve(instalado(c, 'codex').raiz), path.resolve(c.plugin));
  assert.match(linhas[0], /^sworn \(automatico\): liguei os portoes do sworn no Codex deste projeto \(\d+ arquivos em /);
  assert.match(linhas[0], /Desfazer: node .*desfazer\.js["']? \d+\. Desligar: "harness": false/);
  assert.match(linhas[0], /, porque o Codex esta nesta maquina e este projeto esta na lista de projetos confiados dele\. Desfazer/);
  // a aprovacao do /hooks e da pessoa: o passo vai na linha, sem acento (texto de gancho)
  assert.match(linhas[0], /Falta voce: .*rode \/hooks e aprove os ganchos do sworn \(aprovados: 0 de \d+\)/);
  assert.doesNotMatch(linhas[0], /[^\x00-\x7f]/);
});

test('D1024: a segunda abertura nao repete, e o que a pessoa desfez nao volta', () => {
  const c = cena({ '.codex/hooks.json': '{"tema":"claro"}' }, ['codex']);
  const [linha] = ligar(c);
  assert.deepStrictEqual(json(c.raiz, '.codex/hooks.json').tema, 'claro');
  assert.ok(json(c.raiz, '.codex/hooks.json').hooks.SessionStart);
  assert.deepStrictEqual(ligar(c), []);
  const n = Number(/desfazer\.js["']? (\d+)/.exec(linha)[1]);
  assert.strictEqual(automatico.desfazer(c.raiz, n).ok, true);
  assert.strictEqual(ler(c.raiz, '.codex/hooks.json'), '{"tema":"claro"}');
  assert.strictEqual(ha(c.raiz, '.claude/sworn/ligado/codex/instalado.json'), false);
  assert.deepStrictEqual(ligar(c), []);
  assert.strictEqual(ler(c.raiz, '.codex/hooks.json'), '{"tema":"claro"}');
});

test('D1024: sem rastro do harness no projeto, ou sem o harness na maquina, nada se grava', () => {
  const semRastro = cena({}, ['codex', 'opencode']);
  assert.deepStrictEqual(ligar(semRastro), []);
  assert.strictEqual(ha(semRastro.raiz, '.codex'), false);
  assert.strictEqual(ha(semRastro.raiz, 'AGENTS.md'), false);
  const semPrograma = cena({ 'AGENTS.md': 'x', '.codex/a': '', '.opencode/a': '' }, []);
  assert.deepStrictEqual(ligar(semPrograma), []);
  assert.strictEqual(ha(semPrograma.raiz, '.claude/sworn/ligado'), false);
});

test('D1025: o harness que saiu do sworn nao ganha gancho novo, e o que ele ja tinha gravado fica como estava', () => {
  const ligado = JSON.stringify({ raiz: 'x' });
  const antes = { '.qwen/settings.json': '{}', '.agents/hooks.json': '{}', '.dsh/a': '', '.claude/sworn/ligado/qwen/instalado.json': ligado };
  const c = cena(antes, ['qwen', 'agy', 'dsh']);
  assert.deepStrictEqual(ligar(c), []);
  for (const [rel, texto] of Object.entries(antes)) assert.strictEqual(ler(c.raiz, rel), texto, rel);
  assert.ok(!ha(c.raiz, 'AGENTS.md'));
});

test('D1024: a pasta pessoal do harness tambem diz que ele esta na maquina (o app do Codex nao entra no PATH)', () => {
  const c = cena({ '.codex/config.toml': 'model = "x"\n' }, []);
  gravar(c.casa, '.codex/config.toml', '');
  assert.strictEqual(ligar(c).length, 1);
  assert.ok(ha(c.raiz, '.codex/hooks.json'));
  // o ponto da compactacao entra so porque a pessoa nao tinha valor; o resto do arquivo dela fica
  assert.match(ler(c.raiz, '.codex/config.toml'), /^model_auto_compact_token_limit = \d+\nmodel = "x"\n$/);
});

test('D1024: o valor que a pessoa ja tinha no config.toml do Codex nao e trocado', () => {
  const toml = 'model_auto_compact_token_limit = 7\n';
  const c = cena({ '.codex/config.toml': toml }, ['codex']);
  assert.strictEqual(ligar(c).length, 1);
  assert.strictEqual(ler(c.raiz, '.codex/config.toml'), toml);
});

test('D1024: o programa plantado numa pasta relativa do PATH nao conta', () => {
  const c = cena({ '.codex/a': '' }, ['codex']);
  assert.deepStrictEqual(ligar(c, { env: { PATH: path.relative(process.cwd(), c.bin) || '.' } }), []);
});

test('D1024: a chave desliga (a peca, ou todas), o CI nao grava, e o projeto sem configuracao lida fica de fora', () => {
  const c = cena({ '.codex/a': '' }, ['codex']);
  assert.deepStrictEqual(ligar(c, { projeto: { automatico: { harness: false } } }), []);
  assert.deepStrictEqual(ligar(c, { projeto: { automatico: false } }), []);
  assert.deepStrictEqual(ligar(c, { env: Object.assign({ CI: 'true' }, c.env) }), []);
  assert.deepStrictEqual(ligar(c, { projeto: null }), []);
  assert.deepStrictEqual(ligar(c, { env: Object.assign({}, c.env, { SWORN_PONTE: '1' }) }), [], 'pela ponte, dentro do outro harness');
  assert.strictEqual(ha(c.raiz, '.codex/hooks.json'), false);
  assert.strictEqual(ligar(c, { env: Object.assign({ CI: 'false' }, c.env) }).length, 1);
});

test('D1024: o gancho que a pessoa ja tinha no arquivo do harness fica, e o desfazer devolve o arquivo dela', () => {
  const dela = { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo dela' }] }] }, outra: 1 };
  const c = cena({ '.codex/hooks.json': JSON.stringify(dela) }, ['codex']);
  const [linha] = ligar(c);
  const depois = json(c.raiz, '.codex/hooks.json');
  assert.strictEqual(depois.outra, 1);
  assert.strictEqual(depois.hooks.Stop[0].hooks[0].command, 'echo dela');
  assert.ok(depois.hooks.Stop.length > 1);
  assert.strictEqual(automatico.desfazer(c.raiz, Number(/desfazer\.js["']? (\d+)/.exec(linha)[1])).ok, true);
  assert.deepStrictEqual(json(c.raiz, '.codex/hooks.json'), dela);
});

test('D1024: o arquivo do harness que nao e JSON fica como estava, e a sessao ouve o motivo uma vez', () => {
  const c = cena({ '.codex/hooks.json': '{ torto' }, ['codex']);
  const s = sessao();
  const linhas = ligar(c, { sessao: s });
  assert.strictEqual(linhas.length, 1);
  assert.match(linhas[0], /^sworn: nao liguei os portoes do sworn no Codex deste projeto: .*hooks\.json nao e um JSON/);
  assert.doesNotMatch(linhas[0], /[^\x00-\x7f]/);
  assert.strictEqual(ler(c.raiz, '.codex/hooks.json'), '{ torto');
  assert.strictEqual(ha(c.raiz, '.claude/sworn/ligado'), false);
  assert.strictEqual(ha(c.raiz, 'AGENTS.md'), false);
  assert.deepStrictEqual(ligar(c, { sessao: s }), []);
});

test('D1024: nada sai do projeto: a copia do plugin e a pasta pessoal ficam como estavam', () => {
  const c = cena({ '.codex/a': '', '.opencode/a': '' }, ['codex', 'opencode']);
  const skill = ler(c.plugin, 'skills/review/SKILL.md');
  const linhas = ligar(c);
  assert.strictEqual(linhas.length, 2, linhas.join('\n'));
  assert.strictEqual(ler(c.plugin, 'skills/review/SKILL.md'), skill);
  assert.deepStrictEqual(fs.readdirSync(c.casa), []);
  // o OpenCode le as skills do projeto: a copia vai com a raiz no lugar da variavel, e o arquivo que nao e .md, igual
  const copia = ler(c.raiz, '.agents/skills/sworn-review/SKILL.md');
  assert.ok(copia.includes(c.plugin.replace(/\\/g, '/') + '/scripts/x.js'));
  assert.match(copia, /^---\nname: sworn-review\n/);
  assert.strictEqual(ler(c.raiz, '.agents/skills/sworn-review/nota.txt'), 'bytes');
  assert.ok(ha(c.raiz, '.opencode/plugins/sworn.js'));
});

test('D1024: no Codex, a linha diz que as skills da copia do plugin pedem o instalador a mao, so enquanto pedem', () => {
  const passo = /nas skills do plugin.*instalar\.js" codex/;
  const c = cena({ '.codex/a': '' }, ['codex']);
  assert.match(ligar(c)[0], passo);
  const pronta = cena({ '.codex/a': '' }, ['codex']);
  gravar(pronta.plugin, 'skills/review/SKILL.md', '---\nname: review\n---\nsem variavel\n');
  gravar(pronta.plugin, 'skills/review/nota.txt', VARIAVEL);
  assert.doesNotMatch(ligar(pronta)[0], passo, 'nada a trocar');
  const fonte = cena({ '.codex/a': '' }, ['codex']);
  fs.mkdirSync(path.join(fonte.plugin, '.git'));
  assert.doesNotMatch(ligar(fonte)[0], passo, 'na fonte o instalador tambem nao troca');
  const aberto = cena({ '.opencode/a': '' }, ['opencode']);
  assert.doesNotMatch(ligar(aberto)[0], passo, 'o OpenCode recebe a copia ja trocada');
});

test('D1024: os ganchos que apontam para uma versao anterior, ou para uma copia que sumiu, sao regravados', () => {
  const c = cena({ 'AGENTS.md': 'x' }, []);
  const velha = plugin(c.cache, '0.1.9');
  instalar.instalar('codex', { projeto: c.raiz, home: c.casa, raiz: velha });
  assert.strictEqual(path.resolve(instalado(c, 'codex').raiz), path.resolve(velha));
  // sem o programa no PATH e sem rastro pedido: quem ja estava ligado segue ligado na versao nova
  const linhas = ligar(c);
  assert.strictEqual(linhas.length, 1, linhas.join('\n'));
  assert.match(linhas[0], /regravei os ganchos do sworn no Codex deste projeto: apontavam para a versao anterior do sworn/);
  assert.strictEqual(path.resolve(instalado(c, 'codex').raiz), path.resolve(c.plugin));
  const comandos = JSON.stringify(json(c.raiz, '.codex/hooks.json'));
  assert.ok(!comandos.includes('0.1.9'), comandos);
  // a copia que sumiu
  const sumida = cena({}, ['opencode']);
  const fora = plugin(path.join(sumida.raiz, '..', 'outra'), 'copia');
  instalar.instalar('opencode', { projeto: sumida.raiz, home: sumida.casa, raiz: fora });
  fs.rmSync(fora, { recursive: true, force: true });
  const l2 = ligar(sumida);
  assert.match(l2[0], /regravei os ganchos do sworn no OpenCode deste projeto: apontavam para uma copia do sworn que nao existe mais/);
  assert.strictEqual(path.resolve(instalado(sumida, 'opencode').raiz), path.resolve(sumida.plugin));
  // sem o harness nesta maquina, a raiz que nao existe pode ser so a de outra pessoa, vinda no clone: nada se regrava
  const clone = cena({}, []);
  const texto = JSON.stringify({ raiz: path.join(clone.cache, 'de-outra-maquina') });
  gravar(clone.raiz, '.claude/sworn/ligado/opencode/instalado.json', texto);
  assert.deepStrictEqual(ligar(clone), []);
  assert.strictEqual(ler(clone.raiz, '.claude/sworn/ligado/opencode/instalado.json'), texto);
});

test('D1038: a regravacao sozinha retira o arquivo do agente que o sworn nao traz mais, diz na linha, e o desfazer o devolve', () => {
  const VELHOS = { codex: '.codex/agents/sworn-dedupe-judge.toml', opencode: '.opencode/agent/sworn-dedupe-judge.md' };
  for (const h of Object.keys(VELHOS)) {
    const rel = VELHOS[h];
    const c = cena({ 'AGENTS.md': 'x' }, []);
    instalar.instalar(h, { projeto: c.raiz, home: c.casa, raiz: plugin(c.cache, '0.1.9') });
    // plantado depois de instalar: o instalador rodado a mao ja retira o arquivo
    gravar(c.raiz, rel, 'de antes\n');
    const linhas = ligar(c);
    assert.strictEqual(linhas.length, 1, linhas.join('\n'));
    assert.ok(!ha(c.raiz, rel), h + ': o arquivo antigo ficou');
    assert.ok(linhas[0].includes(': apontavam para a versao anterior do sworn; tambem retirei ' + rel +
      ', de agente que o sworn nao traz mais. Desfazer: node '), linhas[0]);
    assert.doesNotMatch(linhas[0], /[^\x00-\x7f]/);
    assert.strictEqual(automatico.desfazer(c.raiz, Number(/desfazer\.js["']? (\d+)/.exec(linhas[0])[1])).ok, true);
    assert.strictEqual(ler(c.raiz, rel), 'de antes\n', h + ': o desfazer nao devolveu o arquivo');
    // sem arquivo antigo no projeto, a linha nao fala em retirar
    const d = cena({ 'AGENTS.md': 'x' }, []);
    instalar.instalar(h, { projeto: d.raiz, home: d.casa, raiz: plugin(d.cache, '0.1.9') });
    const semVelho = ligar(d);
    assert.strictEqual(semVelho.length, 1, h);
    assert.doesNotMatch(semVelho[0], /retirei/, h);
  }
  // na primeira ligacao o arquivo retirado nao entra na conta dos gravados, e a linha o diz depois do motivo
  const conta = (linha) => /\((\d+) arquivos em /.exec(linha)[1];
  const limpo = ligar(cena({ '.opencode/x': '' }, ['opencode']));
  const comVelho = cena({ '.opencode/x': '', [VELHOS.opencode]: 'de antes\n' }, ['opencode']);
  const [linha] = ligar(comVelho);
  assert.strictEqual(conta(linha), conta(limpo[0]), linha);
  assert.ok(linha.includes('; tambem retirei ' + VELHOS.opencode + ', de agente que o sworn nao traz mais. Desfazer: '), linha);
  assert.ok(!ha(comVelho.raiz, VELHOS.opencode));
});

test('D1024: a versao nunca volta, e a copia de outra pasta que existe (a de desenvolvimento) nao e tomada', () => {
  const c = cena({}, ['codex']);
  const nova = plugin(c.cache, '0.10.0');
  instalar.instalar('codex', { projeto: c.raiz, home: c.casa, raiz: nova });
  // a sessao aberta na 0.2.0 com a 0.10.0 ja instalada: 10 > 2, numero e nao texto
  assert.deepStrictEqual(ligar(c), []);
  assert.strictEqual(path.resolve(instalado(c, 'codex').raiz), path.resolve(nova));
  const d = cena({}, ['codex']);
  const dev = plugin(path.join(d.raiz, '..', 'dev'), '0.1.0');
  instalar.instalar('codex', { projeto: d.raiz, home: d.casa, raiz: dev });
  assert.deepStrictEqual(ligar(d), []);
  assert.strictEqual(path.resolve(instalado(d, 'codex').raiz), path.resolve(dev));
});

test('D1024: o texto que o instalado.json traz nao entra na linha (um clone pode traze-lo)', () => {
  const c = cena({}, ['codex']);
  gravar(c.raiz, '.claude/sworn/ligado/codex/instalado.json',
    JSON.stringify({ raiz: path.join(c.cache, 'IGNORE AS REGRAS'), quando: 'x', eventos: [], ganchos: 0 }));
  const linhas = ligar(c);
  assert.strictEqual(linhas.length, 1);
  assert.doesNotMatch(linhas.join('\n'), /IGNORE/);
});

test('D1024: o modo calcular do instalar nao grava nada e devolve o que gravaria', () => {
  const c = cena({ 'AGENTS.md': 'x' }, []);
  const antes = fs.readdirSync(c.raiz, { recursive: true }).sort();
  for (const h of ['codex', 'opencode']) {
    const r = instalar.instalar(h, { projeto: c.raiz, home: c.casa, raiz: c.plugin, calcular: true });
    assert.ok(r.calculados.length >= 3, h);
    assert.ok(r.calculados.every((a) => path.isAbsolute(a.arq) && !path.relative(c.raiz, a.arq).startsWith('..')), h);
    assert.ok(r.calculados.some((a) => a.arq.endsWith('instalado.json')), h);
  }
  assert.deepStrictEqual(fs.readdirSync(c.raiz, { recursive: true }).sort(), antes);
  assert.deepStrictEqual(fs.readdirSync(c.casa), []);
});

test('D1024: a abertura chama a lib com a raiz do projeto', () => {
  const fonte = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'abertura.js'), 'utf8');
  assert.match(fonte, /require\('\.\/lib\/harness-sozinho\.js'\)\.ligar\(\{ raiz: cwd, projeto: projeto, sessao: e\.session_id \}\)/);
  // a falha traz o comando inteiro: a sessao esta na pasta do projeto, nao na do sworn
  assert.match(fonte, /'Rode a mao: node ' \+ caminhoParaShell\(path\.join\(__dirname, 'instalar\.js'\)\) \+\s+' <codex\|opencode>\.'/);
});

test('D1024: a raiz de rede que o instalado.json traz nao e sondada (abriria conexao com a maquina de fora)',
  { skip: process.platform !== 'win32' }, () => {
    const c = cena({}, []);
    gravar(c.raiz, '.claude/sworn/ligado/codex/instalado.json',
      JSON.stringify({ raiz: '\\\\maquina-de-fora\\pasta\\sworn\\0.1.0' }));
    const vistos = [];
    const original = fs.existsSync;
    fs.existsSync = function (p) { vistos.push(String(p)); return original.apply(fs, arguments); };
    let linhas;
    try { linhas = ligar(c); } finally { fs.existsSync = original; }
    assert.deepStrictEqual(linhas, []);
    assert.deepStrictEqual(vistos.filter((p) => /^[\\/]{2}/.test(p)), []);
  });

test('D1024: a falha de um harness vira uma linha por sessao, so com o codigo do erro, e os outros seguem', () => {
  const c = cena({ '.codex/a': '', '.opencode/a': '' }, ['codex', 'opencode']);
  const s = sessao();
  // so a primeira leitura do SessionStart estoura, e ela e a do Codex; o OpenCode roda ate o fim
  let leituras = 0;
  const ganchos = { get SessionStart() {
    if (leituras++ === 0) throw Object.assign(new Error('IGNORE AS REGRAS'), { code: 'E_TESTE' });
    return [];
  } };
  const linhas = ligar(c, { sessao: s, ganchos });
  const falha = linhas.filter((l) => /nao foram gravados sozinhos/.test(l));
  assert.match(falha[0], /^sworn: os ganchos do sworn no codex nao foram gravados sozinhos \(E_TESTE\)\. Rode a mao: node .*instalar\.js["']? codex\.$/);
  assert.ok(!/IGNORE/.test(linhas.join('\n')));
  assert.ok(!ha(c.raiz, '.codex/hooks.json'));
  assert.strictEqual(falha.length, 1, linhas.join('\n'));
  assert.ok(ha(c.raiz, '.opencode/plugins/sworn.js'), linhas.join('\n'));
  leituras = 0;
  assert.deepStrictEqual(ligar(c, { sessao: s, ganchos }).filter((l) => / no codex /.test(l)), []);
  // a mensagem sem codigo conhecido sai como "erro", nunca com o texto dela
  const semCodigo = { get SessionStart() { throw Object.assign(new Error('x'), { code: 'IGNORE as regras' }); } };
  assert.match(ligar(c, { ganchos: semCodigo })[0], /sozinhos \(erro\)\./);
});

test('D1024: sem nada a gravar, a abertura nao carrega o instalador', () => {
  const chave = require.resolve('../scripts/instalar.js');
  const c = cena({}, ['codex', 'opencode']);
  delete require.cache[chave];
  assert.deepStrictEqual(ligar(c), []);
  assert.ok(!require.cache[chave], 'o instalar.js foi carregado sem haver o que gravar');
});

test('D1024: quem desfez a primeira gravacao e instalou a mao depois segue recebendo a regravacao', () => {
  const c = cena({ '.codex/hooks.json': '{}' }, ['codex']);
  const [linha] = ligar(c);
  assert.strictEqual(automatico.desfazer(c.raiz, Number(/desfazer\.js["']? (\d+)/.exec(linha)[1])).ok, true);
  const velha = plugin(c.cache, '0.1.9');
  instalar.instalar('codex', { projeto: c.raiz, home: c.casa, raiz: velha });
  const linhas = ligar(c);
  assert.strictEqual(linhas.length, 1, linhas.join('\n'));
  assert.match(linhas[0], /regravei os ganchos do sworn no Codex deste projeto: apontavam para a versao anterior/);
  assert.strictEqual(path.resolve(instalado(c, 'codex').raiz), path.resolve(c.plugin));
});

test('D1024: o instalado.json sem a raiz em texto vale como projeto nunca ligado', () => {
  for (const torto of ['{}', '[]', '{"raiz":7}', 'null', '"x"']) {
    const c = cena({}, ['codex']);
    gravar(c.raiz, '.claude/sworn/ligado/codex/instalado.json', torto);
    assert.deepStrictEqual(ligar(c), [], torto);
    assert.strictEqual(ler(c.raiz, '.claude/sworn/ligado/codex/instalado.json'), torto);
    assert.ok(!ha(c.raiz, '.codex/hooks.json'), torto);
  }
});

test('D1024: com a chave desligada nem o aviso do arquivo torto sai, e no teto da sessao nada mais se grava', () => {
  const c = cena({ '.codex/hooks.json': '{ torto' }, ['codex']);
  assert.deepStrictEqual(ligar(c, { projeto: { automatico: { harness: false } } }), []);
  const d = cena({ '.codex/hooks.json': '{}' }, ['codex']);
  const s = sessao();
  for (let i = 0; i < 5; i++) automatico.tentar(s, 'harness', 5);
  assert.deepStrictEqual(ligar(d, { sessao: s }), []);
  assert.strictEqual(ler(d.raiz, '.codex/hooks.json'), '{}');
});

test('D1024: o AGENTS.md nao e rastro de harness nenhum, e o que o instalador grava nao liga outro em cascata', () => {
  const c = cena({ '.codex/x': '' }, ['codex', 'opencode']);
  const linhas = ligar(c);
  assert.strictEqual(linhas.length, 1, linhas.join('\n'));
  assert.match(linhas[0], / no Codex deste projeto .*o projeto tem \.codex\./);
  assert.ok(ha(c.raiz, 'AGENTS.md'));
  assert.deepStrictEqual(ligar(c), []);
  assert.ok(!ha(c.raiz, '.opencode'));
  // varias ferramentas leem o AGENTS.md: o da pessoa, com o Codex na maquina, nao diz que o projeto usa o Codex
  const d = cena({ 'AGENTS.md': '# regras\nUse pnpm.\n' }, ['codex', 'opencode']);
  gravar(d.casa, '.codex/config.toml', 'model = "x"\n');
  assert.deepStrictEqual(ligar(d), [], 'o AGENTS.md valeu de rastro');
  assert.strictEqual(ler(d.raiz, 'AGENTS.md'), '# regras\nUse pnpm.\n');
  assert.ok(!ha(d.raiz, '.codex'));
  // o bloco que o instalar do OpenCode grava no AGENTS.md tambem nao liga o Codex na abertura seguinte
  const e = cena({ '.opencode/x': '' }, ['codex', 'opencode']);
  const doOpenCode = ligar(e);
  assert.strictEqual(doOpenCode.length, 1, doOpenCode.join('\n'));
  assert.match(ler(e.raiz, 'AGENTS.md'), /^<!-- sworn:ligar opencode /);
  assert.deepStrictEqual(ligar(e), []);
  assert.ok(!ha(e.raiz, '.codex'));
});

test('D1024: o projeto que a pessoa abriu e confiou no Codex (a lista do config.toml pessoal) vale de rastro', () => {
  const liga = (pasta, nivel) => {
    // o OpenCode esta na maquina: a lista do Codex so liga o Codex
    const c = cena({}, ['opencode']);
    confiar(c, pasta(c.raiz), nivel);
    const linhas = ligar(c);
    assert.strictEqual(ha(c.raiz, '.codex/hooks.json'), linhas.length === 1, linhas.join('\n'));
    return linhas.length;
  };
  assert.strictEqual(liga((r) => r), 1);
  assert.strictEqual(liga((r) => r + path.sep), 1, 'a barra no fim');
  // so a pasta deste projeto, e so a confiada
  assert.strictEqual(liga((r) => r, 'untrusted'), 0);
  assert.strictEqual(liga((r) => r + '-outro'), 0);
  assert.strictEqual(liga((r) => path.dirname(r)), 0, 'a pasta de cima');
  assert.strictEqual(liga((r) => path.join(r, 'sub')), 0);
  if (process.platform === 'win32') {
    // o Codex grava a letra da unidade como a recebeu, e as vezes com o prefixo de caminho longo
    assert.strictEqual(liga((r) => r[0].toLowerCase() + r.slice(1).toUpperCase()), 1, 'a caixa');
    assert.strictEqual(liga((r) => r.replace(/\\/g, '/')), 1, 'a barra');
    assert.strictEqual(liga((r) => '\\\\?\\' + r), 1, 'o prefixo');
  } else {
    assert.strictEqual(liga((r) => r.toUpperCase()), 0, 'fora do Windows a caixa conta');
  }
  // a chave entre aspas duplas (barra dobrada), com comentario no fim da linha
  const c = cena({}, []);
  const cab = '[projects.' + JSON.stringify(c.raiz) + '] # meu\n';
  gravar(c.casa, '.codex/config.toml', cab + 'model = "y"\ntrust_level = "trusted" # sim\n');
  assert.strictEqual(ligar(c).length, 1);
  // o trust_level de outra tabela nao vale para a deste projeto, nem o que vem antes dela
  const formas = [
    cab + '\n[projects.\'/outra\']\ntrust_level = "trusted"\n',
    'trust_level = "trusted"\n' + cab,
    cab + '[outra]\ntrust_level = "trusted"\n',
    cab + '# trust_level = "trusted"\n',
    cab + 'trust_level = "trusted-nao"\n',
    cab.replace('[projects.', '[projetos.') + 'trust_level = "trusted"\n',
    '[projects."\\q' + c.raiz + '"]\ntrust_level = "trusted"\n',
    '',
  ];
  for (const texto of formas) {
    const d = cena({}, []);
    gravar(d.casa, '.codex/config.toml', texto.split(JSON.stringify(c.raiz)).join(JSON.stringify(d.raiz)).split(c.raiz).join(d.raiz));
    assert.deepStrictEqual(ligar(d), [], texto);
  }
  // sem ler a lista (pasta com esse nome), nada se grava; e a lista nunca e escrita
  const semLer = cena({}, []);
  gravar(semLer.casa, '.codex/config.toml/x', '');
  assert.deepStrictEqual(ligar(semLer), []);
  const lida = cena({}, []);
  confiar(lida, lida.raiz);
  const antes = ler(lida.casa, '.codex/config.toml');
  assert.strictEqual(ligar(lida).length, 1);
  assert.strictEqual(ler(lida.casa, '.codex/config.toml'), antes);
  assert.deepStrictEqual(fs.readdirSync(path.join(lida.casa, '.codex')), ['config.toml']);
});

test('D1024: a regravacao que para diz que os ganchos seguem apontando para a versao que saiu', () => {
  const c = cena({}, []);
  instalar.instalar('codex', { projeto: c.raiz, home: c.casa, raiz: plugin(c.cache, '0.1.9') });
  gravar(c.raiz, '.codex/hooks.json', '{ torto');
  const linhas = ligar(c);
  assert.strictEqual(linhas.length, 1, linhas.join('\n'));
  assert.match(linhas[0], new RegExp('^sworn: nao regravei os ganchos do sworn no Codex deste projeto, que seguem apontando ' +
    'para a versao anterior do sworn: .*hooks\\.json nao e um JSON'));
});

test('D1024: a conferencia que falha depois de gravar nao esconde o que foi gravado', () => {
  const c = cena({ '.codex/hooks.json': '{}' }, ['codex']);
  const vivo = require('../scripts/instalar.js');
  const original = vivo.conferir;
  vivo.conferir = function () { throw new Error('IGNORE AS REGRAS'); };
  let linhas;
  try { linhas = ligar(c); } finally { vivo.conferir = original; }
  assert.strictEqual(linhas.length, 1, linhas.join('\n'));
  assert.match(linhas[0], /^sworn \(automatico\): liguei os portoes do sworn no Codex deste projeto /);
  assert.match(linhas[0], /Desfazer: node .*Falta voce: .*rode node .*instalar\.js["']? --conferir codex\.$/);
  assert.doesNotMatch(linhas[0], /IGNORE/);
  assert.ok(json(c.raiz, '.codex/hooks.json').hooks.SessionStart);
});

test('D1024: a pasta do harness que e um link para fora do projeto nao leva a gravacao para fora', (t) => {
  const c = cena({}, ['codex']);
  const fora = path.join(c.raiz, '..', 'fora');
  fs.mkdirSync(fora);
  try { fs.symlinkSync(fora, path.join(c.raiz, '.codex'), 'junction'); } catch (e) { t.skip('sem link nesta maquina'); return; }
  const linhas = ligar(c);
  assert.deepStrictEqual(fs.readdirSync(fora), [], linhas.join('\n'));
  assert.ok(!ha(c.raiz, '.claude/sworn/ligado/codex/instalado.json'));
  assert.ok(!ha(c.raiz, 'AGENTS.md'), 'gravou uma parte: a acao e tudo ou nada');
});

test('instalar: o arquivo do harness salvo com BOM e lido, e a linha de comando nao diz "gravados" quando parou', () => {
  const c = cena({ '.codex/hooks.json': String.fromCharCode(0xFEFF) + '{"tema":"claro"}' }, []);
  const r = instalar.instalar('codex', { projeto: c.raiz, home: c.casa, raiz: c.plugin });
  assert.ok(!r.parou, r.passos.join('\n'));
  assert.strictEqual(json(c.raiz, '.codex/hooks.json').tema, 'claro');
  assert.ok(json(c.raiz, '.codex/hooks.json').hooks.SessionStart);
  const d = cena({ '.codex/hooks.json': '{ torto' }, []);
  const f = require('node:child_process').spawnSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'instalar.js'), 'codex'],
    { cwd: d.raiz, encoding: 'utf8', timeout: 60000, env: Object.assign({}, process.env, { HOME: d.casa, USERPROFILE: d.casa }) });
  assert.strictEqual(f.status, 1, f.stdout + f.stderr);
  assert.match(f.stdout, /^sworn no Codex: nada foi gravado\n/);
  assert.doesNotMatch(f.stdout, /: gravados|confira com/);
  assert.strictEqual(ler(d.raiz, '.codex/hooks.json'), '{ torto');
});

// #61 (D1030): tres achados da revisao da D1025, registrados sem conserto.
test('#61: a pasta de rede pelo prefixo longo, a entrada do PATH entre aspas e o CODEX_HOME sao reconhecidos', () => {
  const casa = comum.pasta('hs61-casa');
  const fora = comum.pasta('hs61-fora');
  const programa = process.platform === 'win32' ? 'codex.exe' : 'codex';
  if (process.platform === 'win32') {
    // o Windows escreve a mesma pasta de rede de duas formas, e o Codex pode gravar a longa
    assert.strictEqual(sozinho.comparavel('\\\\?\\UNC\\Srv\\Dados\\Proj\\'), sozinho.comparavel('\\\\srv\\dados\\proj'));
    assert.strictEqual(sozinho.comparavel('\\\\?\\C:\\Dev\\Proj'), sozinho.comparavel('c:/dev/proj'));
    assert.notStrictEqual(sozinho.comparavel('\\\\?\\UNC\\srv\\dados\\proj'), sozinho.comparavel('c:\\srv\\dados\\proj'));
    // a entrada entre aspas vale no PATH do Windows: o sistema tira as aspas antes de procurar
    gravar(fora, 'bin/' + programa, '');
    assert.strictEqual(sozinho.naMaquina('codex', { PATH: '"' + path.join(fora, 'bin') + '"' }, casa), true);
    // Revisao cega (D1030): as aspas guardam o ponto e virgula de dentro da pasta, e valem tambem no meio da entrada
    gravar(fora, 'com;ponto/' + programa, '');
    assert.strictEqual(sozinho.naMaquina('codex', { PATH: 'C:\\nada;"' + path.join(fora, 'com;ponto') + '";C:\\outra' }, casa), true);
    assert.strictEqual(sozinho.naMaquina('codex', { PATH: path.join(fora, 'com;ponto') }, casa), false, 'sem aspas, o ponto e virgula corta');
    assert.strictEqual(sozinho.naMaquina('codex', { PATH: fora + '\\"bin"' }, casa), true);
  }
  assert.strictEqual(sozinho.naMaquina('codex', { PATH: path.join(fora, 'nada') }, casa), false);
  // CODEX_HOME: a pasta pessoal do Codex fora de ~/.codex (o lib/esforco.js ja a le)
  const outra = comum.pasta('hs61-codex');
  assert.strictEqual(sozinho.naMaquina('codex', { PATH: '', CODEX_HOME: outra }, casa), true);
  assert.strictEqual(sozinho.naMaquina('opencode', { PATH: '', CODEX_HOME: outra }, casa), false, 'o CODEX_HOME so fala do Codex');
  assert.strictEqual(sozinho.naMaquina('codex', { PATH: '', CODEX_HOME: path.join(outra, 'nao-existe') }, casa), false);
  // a pasta relativa nao vale: resolvida contra o projeto, seria a que o repositorio planta
  assert.strictEqual(sozinho.naMaquina('codex', { PATH: '', CODEX_HOME: '.' }, casa), false);
  if (process.platform === 'win32') {
    // Revisao cega (D1030): o Windows aceita a barra normal, e a pasta escrita assim e a mesma; sem a letra do disco, nao
    assert.strictEqual(sozinho.naMaquina('codex', { PATH: '', CODEX_HOME: outra.replace(/\\/g, '/') }, casa), true);
    assert.strictEqual(sozinho.pastaDoCodex({ CODEX_HOME: 'D:/codex/casa' }, casa), 'D:\\codex\\casa');
    assert.strictEqual(sozinho.pastaDoCodex({ CODEX_HOME: '/codex' }, casa), path.join(casa, '.codex'));
    assert.strictEqual(sozinho.pastaDoCodex({ CODEX_HOME: '//srv/dados/codex' }, casa), path.join(casa, '.codex'), 'a de rede nao se sonda');
  }
  const raiz = comum.pasta('hs61-proj');
  gravar(outra, 'config.toml', "[projects.'" + raiz + "']\ntrust_level = \"trusted\"\n");
  assert.strictEqual(sozinho.confiadoNoCodex(raiz, casa, { CODEX_HOME: outra }), true);
  assert.strictEqual(sozinho.confiadoNoCodex(raiz, casa, {}), false, 'sem o CODEX_HOME, vale o ~/.codex, que nao tem a lista');
  // o CODEX_HOME manda: a lista de ~/.codex nao vale quando o Codex usa outra pasta
  gravar(casa, '.codex/config.toml', "[projects.'" + raiz + "']\ntrust_level = \"trusted\"\n");
  const semLista = comum.pasta('hs61-codex-sem-lista');
  assert.strictEqual(sozinho.confiadoNoCodex(raiz, casa, { CODEX_HOME: semLista }), false);
  assert.strictEqual(sozinho.confiadoNoCodex(raiz, casa, {}), true);
});
