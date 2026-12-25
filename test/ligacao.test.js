'use strict';
// D1024: nenhuma peca do sworn fica solta. A peca (skill, agente, workflow, script) tem gatilho automatico, ou uma
// lacuna declarada (o que falta e em que etapa), ou uma excecao com motivo. O mapa sai do disco a cada rodada.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const comum = require('./lib/comum.js');
const lig = require('../scripts/lib/ligacoes.js');
const { caminhoParaShell } = require('../scripts/lib/texto.js');

const RAIZ = path.join(__dirname, '..');
const CLI = path.join(RAIZ, 'scripts', 'ligacoes.js');
// o pacote publico sai sem docs/: la nao ha mapa gravado para conferir (aqui, o mapa que some reprova)
const SEM_DOCS = !fs.existsSync(path.join(RAIZ, 'docs')) && 'sem docs/ (pacote publico)';

function escrever(dir, rel, conteudo) {
  const alvo = path.join(dir, rel);
  fs.mkdirSync(path.dirname(alvo), { recursive: true });
  fs.writeFileSync(alvo, conteudo, 'utf8');
}

/** Um plugin de brinquedo: um gancho que da a ordem de aprender, e a skill learn que roda um script. */
function brinquedo(extra) {
  const dir = comum.pasta('ligacao');
  const arquivos = Object.assign({
    'hooks/hooks.json': JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'node',
      args: ['${CLAUDE_PLUGIN_ROOT}/scripts/fecho.js'] }] }] } }),
    'scripts/fecho.js': "const a = require('./lib/a.js');\ns.o = a.marcarDada(s, 'aprender');\n",
    'scripts/lib/a.js': '',
    'scripts/gravar.js': '',
    'skills/learn/SKILL.md': 'Run:\n\n    node "${CLAUDE_PLUGIN_ROOT}/scripts/gravar.js" --x\n'
  }, extra || {});
  for (const rel of Object.keys(arquivos)) escrever(dir, rel, arquivos[rel]);
  return dir;
}

const SEM = { excecoes: {}, lacunas: {} };
const nomes = (lista) => lista.map((p) => p.id).sort();

test('ligacao: neste repositorio, nenhuma peca orfa e nenhuma declaracao morta', () => {
  const m = lig.mapa(RAIZ);
  assert.deepStrictEqual(nomes(m.orfas), [], 'peca sem gatilho, sem lacuna e sem excecao: ligue-a a um gancho');
  assert.deepStrictEqual(m.mortas, [], 'excecao ou lacuna de peca que nao existe: tire a linha');
  assert.deepStrictEqual(m.semMotivo, [], 'excecao ou lacuna sem motivo');
  assert.deepStrictEqual(m.libsSoltas, [], 'modulo de scripts/lib que ninguem carrega');
  assert.ok(m.pecas.length > 80, 'o mapa leu poucas pecas: ' + m.pecas.length);
});

test('ligacao: o docs/ligacoes.md gravado e o gerado', { skip: SEM_DOCS }, () => {
  const gravado = fs.readFileSync(path.join(RAIZ, 'docs', 'ligacoes.md'), 'utf8').replace(/\r\n/g, '\n');
  assert.ok(gravado === lig.texto(lig.mapa(RAIZ)), 'mapa velho: rode node scripts/ligacoes.js --gravar');
});

test('ligacao: o teto das lacunas acompanha a lista', () => {
  assert.strictEqual(Object.keys(lig.LACUNAS).length, lig.TETO_DE_LACUNAS,
    'lacuna resolvida baixa o teto junto; subir o teto aparece no diff');
});

test('ligacao: o caminho gancho, ordem, skill e script fecha, e conclui sozinho', () => {
  const m = lig.mapa(brinquedo(), SEM);
  assert.deepStrictEqual(nomes(m.orfas), []);
  assert.deepStrictEqual(nomes(m.sozinhas), ['script:fecho.js', 'script:gravar.js', 'skill:learn']);
  assert.match(m.pecas.find((p) => p.id === 'script:gravar.js').caminho, /^Stop > fecho\.js > skill learn$/);
});

test('ligacao: sem a ordem no gancho, a skill e o script dela ficam orfaos', () => {
  const m = lig.mapa(brinquedo({ 'scripts/fecho.js': "require('./lib/a.js');\n" }), SEM);
  assert.deepStrictEqual(nomes(m.orfas), ['script:gravar.js', 'skill:learn']);
});

test('ligacao: citacao em texto, comentario ou mensagem nao e gatilho', () => {
  const citado = [
    "require('./lib/a.js'); s.o = marcarDada(s, 'aprender');",
    "// require('./solto.js')",
    "/* spawn(node, ['solto.js']) */",
    "console.log('rode node solto.js');",
    "console.log('rode node \"' + path.join(__dirname, 'solto.js') + '\"');",
    "const url = 'https://exemplo/solto.js';",
    "avisar(x, 'solto.js', y);",
    "const NOMES = ['a.js', 'solto.js'];"
  ].join('\n');
  const dir = brinquedo({ 'scripts/fecho.js': citado, 'scripts/solto.js': '',
    'skills/outra/SKILL.md': 'Quem quiser usa /sworn:outra; o `scripts/solto.js` existe.\n' });
  assert.deepStrictEqual(nomes(lig.mapa(dir, SEM).orfas), ['script:solto.js', 'skill:outra']);
});

test('ligacao: processo filho, e a lista de quem roda a propria lista, contam como chamada', () => {
  const dir = brinquedo({
    'scripts/fecho.js': "require('./lib/a.js'); s.o = marcarDada(s, 'aprender');\n" +
      "spawn(process.execPath, [path.join(__dirname, 'um.js'), '--x']);\nspawn(process.execPath, [path.join(__dirname, 'portao-shell.js')]);\n",
    'scripts/portao-shell.js': "const G = [['dois.js', x[0]],\n  ['tres.js']];\n",
    'scripts/um.js': '', 'scripts/dois.js': '', 'scripts/tres.js': ''
  });
  assert.deepStrictEqual(nomes(lig.mapa(dir, SEM).orfas), []);
});

test('ligacao: quem so se alcanca por uma lacuna ou excecao nao conclui sozinho', () => {
  const dir = brinquedo();
  const m = lig.mapa(dir, { excecoes: {}, lacunas: { 'skill:learn': { etapa: 3, falta: 'pergunta antes de gravar' } } });
  assert.deepStrictEqual(nomes(m.sozinhas), ['script:fecho.js']);
  assert.deepStrictEqual(nomes(m.orfas), []);
  const gravar = m.pecas.find((p) => p.id === 'script:gravar.js');
  assert.strictEqual(gravar.estado, 'depende');
  assert.match(gravar.falta, /skill learn/);
});

test('ligacao: a excecao corta o caminho igual a lacuna', () => {
  const m = lig.mapa(brinquedo(), { excecoes: { 'skill:learn': 'so a pessoa chama' }, lacunas: {} });
  assert.deepStrictEqual(nomes(m.sozinhas), ['script:fecho.js']);
  assert.strictEqual(m.pecas.find((p) => p.id === 'script:gravar.js').estado, 'depende');
});

test('ligacao: excecao de peca que nao existe, ou sem motivo, aparece', () => {
  const m = lig.mapa(brinquedo(), { excecoes: { 'script:sumiu.js': 'x', 'script:gravar.js': ' ' },
    lacunas: { 'skill:foi': { etapa: 3, falta: 'y' }, 'skill:learn': { etapa: 3, falta: '' } } });
  assert.deepStrictEqual(m.mortas, ['script:sumiu.js', 'skill:foi']);
  assert.deepStrictEqual(m.semMotivo, ['script:gravar.js', 'skill:learn']);
});

test('ligacao: agente e workflow entram pela skill; modulo sem quem o carregue aparece', () => {
  const dir = brinquedo({ 'agents/juiz.md': '', 'agents/solto.md': '',
    'scripts/lib/perdido.js': "require('./par.js');", 'scripts/lib/par.js': "require('./perdido.js');",
    'workflows/lote.js': '', 'workflows/avulso.js': '',
    'skills/learn/SKILL.md': 'node "${CLAUDE_PLUGIN_ROOT}/scripts/gravar.js"\nlaunch `sworn:juiz` and `sworn:lote`\n' });
  const m = lig.mapa(dir, SEM);
  assert.deepStrictEqual(nomes(m.orfas), ['agente:solto', 'workflow:avulso']);
  assert.deepStrictEqual(m.libsSoltas, ['lib/par.js', 'lib/perdido.js'], 'dois modulos que so se chamam entre si estao soltos');
});

test('ligacao: a linha de comando conta, grava e confere', () => {
  const daPessoa = Object.keys(lig.EXCECOES).find((id) => id.startsWith('script:')).slice('script:'.length);
  const dir = brinquedo({ ['scripts/' + daPessoa]: '' });
  const rodar = (args) => spawnSync(process.execPath, [CLI].concat(args, ['--raiz', dir]), { encoding: 'utf8', timeout: comum.PRAZO });
  const velho = /docs\/ligacoes\.md falta ou esta velho/;
  const ausente = rodar(['--conferir']);
  assert.strictEqual(ausente.status, 1);
  assert.match(ausente.stderr, velho, 'sem o mapa gravado');
  assert.ok(ausente.stderr.includes('--gravar --raiz ' + caminhoParaShell(dir)), 'o conserto grava na copia conferida: ' + ausente.stderr);
  const gravou = rodar(['--gravar']);
  assert.strictEqual(gravou.status, 1);
  assert.match(gravou.stdout, /gravado: .*ligacoes\.md/);
  assert.match(gravou.stderr, /peca que nao existe: \w+:[\w.-]+ \(tire a linha/, 'as declaracoes de verdade nao cabem no brinquedo');
  const emDia = rodar(['--conferir']);
  assert.match(emDia.stdout, /concluem sozinhas/, 'conferiu ate o fim');
  assert.doesNotMatch(emDia.stderr, velho, 'o gravado agora mesmo esta em dia');
  escrever(dir, 'docs/ligacoes.md', 'outro texto\n');
  const difere = rodar(['--conferir']);
  assert.strictEqual(difere.status, 1);
  assert.match(difere.stderr, velho, 'o gravado difere do gerado');
  // com as declaracoes de verdade: a learn e lacuna enquanto a etapa 3 nao fecha, e o gravar.js depende dela
  assert.strictEqual(rodar(['--contar']).stdout.trim(), String(lig.mapa(dir).sozinhas.length));
  assert.strictEqual(rodar(['--nada']).status, 2);
  assert.ok(gravou.stdout.includes('concluem sozinhas: ' + /Concluem sozinhas: (\d+ de \d+)/.exec(lig.texto(lig.mapa(dir)))[1] + '\n'),
    'a tela e o arquivo dizem o mesmo total: ' + gravou.stdout);
  // a copia lida com --raiz conta pelas ordens e declaracoes dela, nao pelas desta
  const outra = brinquedo({ 'scripts/lib/ligacoes.js':
    "exports.mapa = () => ({ pecas: [1], sozinhas: [1, 2, 3], orfas: [], mortas: [], semMotivo: [], libsSoltas: [], total: 3 });" });
  const daOutra = spawnSync(process.execPath, [CLI, '--contar', '--raiz', outra], { encoding: 'utf8', timeout: comum.PRAZO });
  assert.strictEqual(daOutra.stdout.trim(), '3', daOutra.stderr);
  const preso = brinquedo({ 'docs/ligacoes.md/x': '' });
  const falhou = spawnSync(process.execPath, [CLI, '--gravar', '--raiz', preso], { encoding: 'utf8', timeout: comum.PRAZO });
  assert.strictEqual(falhou.status, 2);
  assert.match(falhou.stderr, /nao deu para gravar .*ligacoes\.md/, 'a falha de gravacao nao culpa o mapa');
  const dois = rodar(['--gravar', '--conferir']);
  assert.strictEqual(dois.status, 2);
  assert.match(dois.stderr, /so cabe um modo/);
  const aqui = spawnSync(process.execPath, [CLI].concat(SEM_DOCS ? [] : ['--conferir']), { cwd: RAIZ, encoding: 'utf8', timeout: comum.PRAZO });
  assert.strictEqual(aqui.status, 0, aqui.stdout + aqui.stderr);
});
