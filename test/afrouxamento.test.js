'use strict';
// Pendencia #88: o aviso da abertura do que o projeto.json afrouxa, uma vez por maquina e por projeto.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const comum = require('./lib/comum.js');
const afrouxamento = require('../scripts/lib/afrouxamento.js');
const projetoLib = require('../scripts/lib/projeto.js');

const DIA = '2026-06-15';
const nomes = (p) => afrouxamento.levantar(p, DIA).nomes;
const marca = (p) => afrouxamento.levantar(p, DIA).itens.map((i) => i.marca).join();
const maquina = () => ({ CLAUDE_CONFIG_DIR: comum.pasta('afrouxa-maquina') });

test('afrouxamento: o padrao, o projeto ausente e o valor que nao e o booleano nao afrouxam nada', () => {
  const padrao = { travas: { fecho: true, destrutivo: true, outraFrente: true }, comandosLiberados: [], dispensas: [],
    marchaPadrao: 'padrao', perfil: 'padrao', segredoNoCommit: true, portaoCommit: true };
  for (const p of [null, undefined, {}, padrao, { travas: 'x', portaoCommit: 'false', segredoNoCommit: 0,
    comandosLiberados: 'tudo', perfil: 'toString' }, { sugerirAprender: false, automatico: false }]) {
    assert.deepStrictEqual(nomes(p), [], JSON.stringify(p));
    assert.strictEqual(marca(p), '', JSON.stringify(p));
  }
});

test('afrouxamento: cada protecao desligada sai pelo nome da chave, sem o valor', () => {
  for (const t of projetoLib.TRAVAS) assert.deepStrictEqual(nomes({ travas: { [t]: false } }), ['travas.' + t]);
  for (const chave of afrouxamento.PORTOES) assert.deepStrictEqual(nomes({ [chave]: false }), [chave], chave);
  assert.deepStrictEqual(nomes({ marchaPadrao: 'rapida' }), ['marchaPadrao (rapida)']);
  assert.deepStrictEqual(nomes({ comandosLiberados: ['valor-que-nao-sai'] }), ['comandosLiberados']);
  assert.deepStrictEqual(nomes({ dispensas: [{ portao: 'commit', padrao: 'valor-que-nao-sai', motivo: 'm',
    ate: '2999-01-01' }] }), ['dispensas']);
});

test('afrouxamento: a dispensa vencida ou fora da forma, que o portao ignora, nao conta', () => {
  assert.deepStrictEqual(nomes({ comandosLiberados: [{ padrao: 'x', ate: '2000-01-01' }, 7] }), []);
  assert.deepStrictEqual(nomes({ dispensas: [{ portao: 'destrutivo', padrao: 'x', motivo: 'm', ate: '2000-01-01' },
    { portao: 'outro', padrao: 'x', motivo: 'm', ate: '2999-01-01' }] }), []);
});

test('afrouxamento: toda chave de portao conhecida esta na lista, e a lista so tem chave de liga/desliga', () => {
  for (const chave of projetoLib.CHAVES_LIGA_DESLIGA.filter((c) => /^portao/.test(c)).concat(['segredoNoCommit'])) {
    assert.ok(afrouxamento.PORTOES.indexOf(chave) !== -1, chave + ' fora da lista');
  }
  for (const chave of afrouxamento.PORTOES) {
    assert.ok(projetoLib.CHAVES_LIGA_DESLIGA.indexOf(chave) !== -1, chave + ' nao e de liga/desliga');
  }
});

test('afrouxamento: o perfil leve sai como perfil, sem repetir o que ele mesmo desliga', () => {
  const leve = projetoLib.comPerfil({ perfil: 'leve' });
  assert.deepStrictEqual(nomes(leve), ['perfil (leve)']);
  assert.deepStrictEqual(nomes(projetoLib.comPerfil({ perfil: 'leve', segredoNoCommit: false,
    travas: { destrutivo: false } })), ['perfil (leve)', 'segredoNoCommit', 'travas.destrutivo']);
});

test('afrouxamento: a impressao muda com o que afrouxa e so com isso', () => {
  const base = { travas: { destrutivo: false }, comandosLiberados: ['um', 'dois'], provaDePronto: 'a' };
  const igual = { provaDePronto: 'b', comandosLiberados: ['dois', 'um'], travas: { destrutivo: false, fecho: true } };
  assert.strictEqual(marca(igual), marca(base), 'ordem e chave alheia nao mudam');
  assert.notStrictEqual(marca(Object.assign({}, base, { comandosLiberados: ['um', 'tres'] })), marca(base),
    'o comando liberado trocado tem de avisar de novo');
  assert.notStrictEqual(marca(Object.assign({}, base, { portaoCommit: false })), marca(base));
});

test('afrouxamento: a linha sai uma vez, volta quando muda, e nunca traz o valor', () => {
  const env = maquina();
  const raiz = comum.pasta('afrouxa-projeto');
  const p = { travas: { destrutivo: false }, comandosLiberados: ['valor-que-nao-sai'] };
  const linha = afrouxamento.aviso(raiz, p, DIA, env);
  assert.match(linha, /^sworn: .*projeto\.json.*comandosLiberados, travas\.destrutivo/);
  assert.match(linha, /pergunte se foi ele quem desligou/);
  assert.ok(linha.indexOf('valor-que-nao-sai') === -1, linha);
  assert.ok(/^[\x20-\x7E]+$/.test(linha) && linha.length < 400, 'uma linha curta e ASCII: ' + linha);
  assert.strictEqual(afrouxamento.aviso(raiz, p, DIA, env), '', 'ja visto');
  p.portaoCommit = false;
  const segunda = afrouxamento.aviso(raiz, p, DIA, env);
  assert.match(segunda, /visto: portaoCommit\. /, 'so o item novo, sem repetir o que ja foi mostrado: ' + segunda);
  assert.strictEqual(afrouxamento.aviso(raiz, p, DIA, env), '');
  assert.strictEqual(afrouxamento.aviso(raiz, {}, DIA, env), '', 'sem afrouxamento nunca');
  assert.strictEqual(afrouxamento.aviso(raiz, p, DIA, env), '', 'o item que saiu e voltou igual ja foi mostrado');
  p.comandosLiberados = ['outro-valor'];
  assert.match(afrouxamento.aviso(raiz, p, DIA, env), /visto: comandosLiberados\. /, 'o valor trocado e item novo');
});

test('afrouxamento: caminho posto na marcha rapida conta, um item por padrao', () => {
  assert.deepStrictEqual(nomes({ marchas: { rapida: ['**'] } }), ['marchas.rapida']);
  for (const nada of [{ marchas: { rapida: [] } }, { marchas: { rapida: [''] } }, { marchas: { rapida: 'docs/**' } },
    { marchas: { aaa: ['**'] } }, { marchas: null }]) {
    assert.deepStrictEqual(nomes(nada), [], JSON.stringify(nada));
  }
  const env = maquina();
  const raiz = comum.pasta('afrouxa-marcha');
  assert.match(afrouxamento.aviso(raiz, { marchas: { rapida: ['docs/**'] } }, DIA, env), /visto: marchas\.rapida\. /);
  assert.strictEqual(afrouxamento.aviso(raiz, { marchas: { rapida: ['docs/**'] } }, DIA, env), '');
  assert.match(afrouxamento.aviso(raiz, { marchas: { rapida: ['docs/**', 'scripts/**'] } }, DIA, env), /marchas\.rapida/,
    'o padrao novo avisa');
});

test('afrouxamento: o arquivo do visto guarda so as marcas mais novas, ate o teto', () => {
  const env = maquina();
  const raiz = comum.pasta('afrouxa-teto');
  const muitos = [];
  for (let i = 0; i < afrouxamento.TETO_DE_VISTOS + 5; i++) muitos.push('cmd-' + i);
  assert.notStrictEqual(afrouxamento.aviso(raiz, { comandosLiberados: muitos }, DIA, env), '');
  const gravadas = fs.readFileSync(afrouxamento.arquivoDoVisto(raiz, env), 'utf8').split('\n').filter(Boolean);
  assert.strictEqual(gravadas.length, afrouxamento.TETO_DE_VISTOS);
  assert.strictEqual(afrouxamento.aviso(raiz, { comandosLiberados: muitos.slice(-3) }, DIA, env), '', 'as mais novas ficam');
  assert.notStrictEqual(afrouxamento.aviso(raiz, { comandosLiberados: muitos.slice(0, 1) }, DIA, env), '', 'a mais velha saiu');
});

test('afrouxamento: o mesmo conteudo em outro projeto avisa (o visto e por projeto)', () => {
  const env = maquina();
  const p = { segredoNoCommit: false };
  assert.notStrictEqual(afrouxamento.aviso(comum.pasta('afrouxa-um'), p, DIA, env), '');
  assert.notStrictEqual(afrouxamento.aviso(comum.pasta('afrouxa-outro'), p, DIA, env), '');
});

test('afrouxamento: sem onde gravar ou sem conseguir ler o visto, o aviso sai mesmo assim', () => {
  const raiz = comum.pasta('afrouxa-falha');
  const p = { portaoCommit: false };
  const arquivoNoLugarDaPasta = path.join(comum.pasta('afrouxa-maquina-torta'), 'config');
  fs.writeFileSync(arquivoNoLugarDaPasta, 'x', 'utf8');
  const torta = { CLAUDE_CONFIG_DIR: arquivoNoLugarDaPasta };
  assert.match(afrouxamento.aviso(raiz, p, DIA, torta), /portaoCommit/);
  assert.match(afrouxamento.aviso(raiz, p, DIA, torta), /portaoCommit/, 'nao gravou: repete, nunca cala');
  const env = maquina();
  fs.mkdirSync(afrouxamento.arquivoDoVisto(raiz, env), { recursive: true });
  assert.match(afrouxamento.aviso(raiz, p, DIA, env), /portaoCommit/, 'visto ilegivel conta como nao visto');
});
