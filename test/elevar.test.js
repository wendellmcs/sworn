'use strict';
// O instrumento do /sworn:elevate (D1013): mede cada eixo do projeto do mesmo jeito na partida, em cada etapa e na
// chegada, e escreve o placar. Os eixos sao comandos do projeto: aqui, um `node valor.js <nome>` que imprime o numero
// gravado em <nome>.txt, para o teste mudar o valor entre a partida e a chegada sem pagar nada.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const comum = require('./lib/comum.js');
const elevar = require('../scripts/elevar.js');

const SCRIPT = 'scripts/elevar.js';

const VALOR = "const fs = require('node:fs');\n" +
  "const n = process.argv[2];\n" +
  "fs.appendFileSync(n + '.rodou', 'x');\n" +
  "console.log('medida de ' + n + ': ' + fs.readFileSync(n + '.txt', 'utf8').trim());\n";

/** Um projeto de brinquedo com o valor.js, os valores iniciais e os eixos em .sworn/elevar/<dia>/eixos.json. */
function projeto(valores, eixos, dia) {
  const dir = comum.temporaria('sworn elevar-');
  fs.writeFileSync(path.join(dir, 'valor.js'), VALOR, 'utf8');
  por(dir, valores);
  const pasta = path.join(dir, '.sworn', 'elevar', dia || '2026-12-20');
  fs.mkdirSync(pasta, { recursive: true });
  fs.writeFileSync(path.join(pasta, 'eixos.json'), JSON.stringify(eixos, null, 2), 'utf8');
  return { dir, pasta };
}

function por(dir, valores) {
  Object.keys(valores).forEach(function (n) { fs.writeFileSync(path.join(dir, n + '.txt'), String(valores[n]), 'utf8'); });
}

function eixo(nome, sentido, extra) {
  return Object.assign({ nome: nome, comando: 'node valor.js ' + nome, sentido: sentido }, extra || {});
}

const EIXOS = [eixo('acertos', 'maior'), eixo('custo', 'menor', { guarda: true, piora: 10 })];

function rodar(dir, args) { return comum.rodar(SCRIPT, args, { cwd: dir, prazo: 60000 }); }

function medidas(pasta) { return JSON.parse(fs.readFileSync(path.join(pasta, 'medidas.json'), 'utf8')); }

// ── as contas ────────────────────────────────────────────────────────────

test('ultimoNumero: o ultimo numero da saida, com virgula ou ponto, e null sem numero', () => {
  assert.strictEqual(elevar.ultimoNumero('tempo 12 s\nfim: 3'), 3);
  assert.strictEqual(elevar.ultimoNumero('custo: 12,5'), 12.5);
  assert.strictEqual(elevar.ultimoNumero('custo: -0.25 USD\n'), -0.25);
  assert.strictEqual(elevar.ultimoNumero('\u001b[32m7\u001b[0m'), 7);
  assert.strictEqual(elevar.ultimoNumero('nada aqui'), null);
});

test('mediana: impar e par', () => {
  assert.strictEqual(elevar.mediana([3, 1, 2]), 2);
  assert.strictEqual(elevar.mediana([4, 1, 3, 2]), 2.5);
});

test('ganho: conforme o sentido, cortado para baixo em 2 casas, null sem conta', () => {
  assert.strictEqual(elevar.ganho(10, 35, 'maior'), 3.5);
  // 100/29 = 3,448...: o placar nao arredonda para cima
  assert.strictEqual(elevar.ganho(100, 29, 'menor'), 3.44);
  // 0,29 * 100 = 28,999... em ponto flutuante: o corte nao pode perder o centesimo
  assert.strictEqual(elevar.ganho(100, 29, 'maior'), 0.29);
  assert.strictEqual(elevar.ganho(0, 5, 'maior'), null);
  assert.strictEqual(elevar.ganho(5, 0, 'menor'), null);
});

test('piora: em porcentagem, conforme o sentido; melhora sai negativa', () => {
  assert.strictEqual(elevar.piora(100, 125, 'menor'), 25);
  assert.strictEqual(elevar.piora(10, 9, 'maior'), 10);
  assert.strictEqual(elevar.piora(100, 80, 'menor'), -20);
  assert.strictEqual(elevar.piora(0, 3, 'menor'), null);
});

test('validarEixos: cada defeito do arquivo de eixos tem a sua mensagem', () => {
  assert.deepStrictEqual(elevar.validarEixos(EIXOS), []);
  const erros = function (lista) { return elevar.validarEixos(lista).join(' | '); };
  assert.match(erros([]), /lista/);
  assert.match(erros({}), /lista/);
  assert.match(erros([eixo('a', 'maior')]), /guarda/);
  assert.match(erros([eixo('c', 'menor', { guarda: true, piora: 5 })]), /valor/);
  assert.match(erros([eixo('a', 'alto'), EIXOS[1]]), /sentido/);
  assert.match(erros([eixo('a', 'maior'), eixo('a', 'maior'), EIXOS[1]]), /repetido/);
  assert.match(erros([eixo('a', 'maior'), eixo('c', 'menor', { guarda: true })]), /piora/);
  assert.match(erros([eixo('a', 'maior', { comando: '' }), EIXOS[1]]), /comando/);
  assert.match(erros([eixo('a', 'maior', { repeticoes: 0 }), EIXOS[1]]), /repeticoes/);
  assert.match(erros([eixo('a', 'maior', { prazo: -1 }), EIXOS[1]]), /prazo/);
});

// ── o ciclo inteiro ──────────────────────────────────────────────────────

test('partida, etapa, chegada e placar: ganho por eixo, guarda dentro do limite, a partida guarda os eixos', () => {
  const p = projeto({ acertos: 10, custo: 100 }, EIXOS);
  let r = rodar(p.dir, ['--gravar', 'partida']);
  assert.strictEqual(r.status, 0, r.stderr);
  const m = medidas(p.pasta);
  assert.strictEqual(m.partida.valores.acertos.valor, 10);
  assert.strictEqual(m.partida.valores.custo.valor, 100);
  assert.deepStrictEqual(m.partida.eixos, EIXOS);
  assert.ok(m.partida.hora);

  por(p.dir, { acertos: 20, custo: 105 });
  r = rodar(p.dir, ['--gravar', 'etapa']);
  assert.strictEqual(r.status, 0, r.stderr + r.stdout);
  assert.strictEqual(medidas(p.pasta).etapas.length, 1);

  por(p.dir, { acertos: 35, custo: 104 });
  r = rodar(p.dir, ['--gravar', 'chegada']);
  assert.strictEqual(r.status, 0, r.stderr + r.stdout);
  r = rodar(p.dir, ['--placar']);
  assert.strictEqual(r.status, 0, r.stderr);
  const placar = fs.readFileSync(path.join(p.pasta, 'placar.md'), 'utf8');
  assert.match(placar, /\| acertos \| maior \| 10 \| 35 \| 3,50x \|/);
  assert.match(placar, /\| custo \|[^\n]*ok/);
  assert.doesNotMatch(placar, /estourou/);
});

test('repeticoes: roda o comando N vezes e grava a mediana com as amostras', () => {
  const p = projeto({ acertos: 4, custo: 1 }, [eixo('acertos', 'maior', { repeticoes: 3 }), EIXOS[1]]);
  const r = rodar(p.dir, ['--gravar', 'partida']);
  assert.strictEqual(r.status, 0, r.stderr);
  const v = medidas(p.pasta).partida.valores.acertos;
  assert.deepStrictEqual(v.amostras, [4, 4, 4]);
  assert.strictEqual(fs.readFileSync(path.join(p.dir, 'acertos.rodou'), 'utf8'), 'xxx');
});

test('guarda estourada: a etapa sai com codigo 3 e diz qual eixo, e o placar marca estourou', () => {
  const p = projeto({ acertos: 10, custo: 100 }, EIXOS);
  assert.strictEqual(rodar(p.dir, ['--gravar', 'partida']).status, 0);
  por(p.dir, { acertos: 40, custo: 125 });
  const r = rodar(p.dir, ['--gravar', 'etapa']);
  assert.strictEqual(r.status, 3, r.stderr + r.stdout);
  assert.match(r.stdout + r.stderr, /custo[^\n]*estourou/);
  // a etapa fica gravada mesmo estourada: o placar precisa ver a piora
  assert.strictEqual(medidas(p.pasta).etapas.length, 1);
  assert.strictEqual(rodar(p.dir, ['--placar']).status, 0);
  assert.match(fs.readFileSync(path.join(p.pasta, 'placar.md'), 'utf8'), /\| custo \|[^\n]*estourou/);
});

test('a partida nao se regrava sem --refazer', () => {
  const p = projeto({ acertos: 10, custo: 100 }, EIXOS);
  assert.strictEqual(rodar(p.dir, ['--gravar', 'partida']).status, 0);
  por(p.dir, { acertos: 99 });
  let r = rodar(p.dir, ['--gravar', 'partida']);
  assert.strictEqual(r.status, 2);
  assert.match(r.stderr, /--refazer/);
  assert.strictEqual(medidas(p.pasta).partida.valores.acertos.valor, 10);
  r = rodar(p.dir, ['--gravar', 'partida', '--refazer']);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(medidas(p.pasta).partida.valores.acertos.valor, 99);
});

test('--refazer: as etapas e a chegada da partida velha saem da conta e ficam guardadas em "refeitas"', () => {
  const p = projeto({ acertos: 10, custo: 100 }, EIXOS);
  assert.strictEqual(rodar(p.dir, ['--gravar', 'partida']).status, 0);
  por(p.dir, { acertos: 50 });
  assert.strictEqual(rodar(p.dir, ['--gravar', 'etapa']).status, 0);
  assert.strictEqual(rodar(p.dir, ['--gravar', 'chegada']).status, 0);
  assert.strictEqual(rodar(p.dir, ['--gravar', 'partida', '--refazer']).status, 0);
  const m = medidas(p.pasta);
  assert.deepStrictEqual(m.etapas, []);
  assert.strictEqual(m.chegada, undefined);
  assert.strictEqual(m.refeitas.length, 1);
  assert.strictEqual(m.refeitas[0].chegada.valores.acertos.valor, 50);
  // sem etapa nem chegada nova, o placar nao compara a partida nova com a medida velha
  assert.strictEqual(rodar(p.dir, ['--placar']).status, 2);
});

test('a guarda e julgada pelo limite da partida: afrouxar o eixos.json depois nao cala o estouro', () => {
  const p = projeto({ acertos: 10, custo: 100 }, EIXOS);
  assert.strictEqual(rodar(p.dir, ['--gravar', 'partida']).status, 0);
  const frouxo = [eixo('acertos', 'maior'), eixo('custo', 'menor', { guarda: true, piora: 500 })];
  fs.writeFileSync(path.join(p.pasta, 'eixos.json'), JSON.stringify(frouxo), 'utf8');
  por(p.dir, { custo: 150 });
  const r = rodar(p.dir, ['--gravar', 'chegada']);
  assert.strictEqual(r.status, 3, r.stderr + r.stdout);
  assert.match(r.stdout, /limite e 10%/);
});

test('ultimoNumero: milhar com ponto e virgula, expoente, e hifen colado a palavra nao e sinal', () => {
  assert.strictEqual(elevar.ultimoNumero('total: 1.234,56'), 1234.56);
  assert.strictEqual(elevar.ultimoNumero('total: 1,234.56'), 1234.56);
  assert.strictEqual(elevar.ultimoNumero('ops: 1e5'), 100000);
  assert.strictEqual(elevar.ultimoNumero('lote-3'), 3);
  assert.strictEqual(elevar.ultimoNumero('saldo: -3'), -3);
  // um separador so (ponto ou virgula) com exatamente 3 algarismos depois de 1 a 3 que nao comecam em 0 e ambiguo:
  // "1,500" e mil e quinhentos em ingles e um e meio em portugues; null, e numeroAmbiguo diz qual foi
  for (const s of ['1,234 tests passed', 'total: 12,345', 'tempo: 1.234 s', 'tempo: 1,500 s', 'saldo: -1.500']) {
    assert.strictEqual(elevar.ultimoNumero(s), null, s);
    assert.ok(elevar.numeroAmbiguo(s), s);
  }
  // fora dessa forma nao ha duvida: comeca em 0, 4 algarismos antes, 2 depois, ou o separador repetido
  assert.strictEqual(elevar.numeroAmbiguo('custo: 0,125'), null);
  assert.strictEqual(elevar.ultimoNumero('custo: 0,125'), 0.125);
  assert.strictEqual(elevar.ultimoNumero('total: 1,234,567'), 1234567);
  assert.strictEqual(elevar.ultimoNumero('total: 1.234.567'), 1234567);
  assert.strictEqual(elevar.ultimoNumero('custo: 1,23'), 1.23);
  assert.strictEqual(elevar.ultimoNumero('custo: 1234,567'), 1234.567);
});

test('medidas.json com a forma errada: codigo 2 com a mensagem, nunca a pilha', () => {
  const p = projeto({ acertos: 10, custo: 100 }, EIXOS);
  for (const ruim of ['{"partida":{"hora":"x"}}', '[]', '{"partida":{"eixos":[],"valores":{}},"etapas":"x"}']) {
    fs.writeFileSync(path.join(p.pasta, 'medidas.json'), ruim, 'utf8');
    for (const args of [['--placar'], ['--gravar', 'etapa']]) {
      const r = rodar(p.dir, args);
      assert.strictEqual(r.status, 2, ruim + ' ' + args + '\n' + r.stderr);
      assert.match(r.stderr, /medidas\.json/);
      assert.doesNotMatch(r.stderr, /at \w+ \(/);
    }
  }
});

test('etapa e chegada sem partida gravada sao recusadas', () => {
  const p = projeto({ acertos: 10, custo: 100 }, EIXOS);
  for (const momento of ['etapa', 'chegada']) {
    const r = rodar(p.dir, ['--gravar', momento]);
    assert.strictEqual(r.status, 2, momento);
    assert.match(r.stderr, /partida/, momento);
    assert.ok(!fs.existsSync(path.join(p.pasta, 'medidas.json')), momento);
  }
});

test('a chegada nao se regrava sem --refazer; refeita, a velha fica guardada em "chegadasRefeitas"', () => {
  const p = projeto({ acertos: 10, custo: 100 }, EIXOS);
  assert.strictEqual(rodar(p.dir, ['--gravar', 'partida']).status, 0);
  por(p.dir, { acertos: 50 });
  assert.strictEqual(rodar(p.dir, ['--gravar', 'chegada']).status, 0);
  por(p.dir, { acertos: 70 });
  let r = rodar(p.dir, ['--gravar', 'chegada']);
  assert.strictEqual(r.status, 2);
  assert.match(r.stderr, /chegada ja esta gravada/);
  assert.match(r.stderr, /--refazer/);
  assert.strictEqual(medidas(p.pasta).chegada.valores.acertos.valor, 50);
  r = rodar(p.dir, ['--gravar', 'chegada', '--refazer']);
  assert.strictEqual(r.status, 0, r.stderr);
  const m = medidas(p.pasta);
  assert.strictEqual(m.chegada.valores.acertos.valor, 70);
  assert.strictEqual(m.chegadasRefeitas.length, 1);
  assert.strictEqual(m.chegadasRefeitas[0].valores.acertos.valor, 50);
  // a etapa nao se refaz: cada uma e uma medida nova
  assert.strictEqual(rodar(p.dir, ['--gravar', 'etapa', '--refazer']).status, 2);
});

test('comando do eixo mudado desde a partida: recusado, a chegada mede o que a partida mediu', () => {
  const p = projeto({ acertos: 10, custo: 100 }, EIXOS);
  assert.strictEqual(rodar(p.dir, ['--gravar', 'partida']).status, 0);
  const outro = [eixo('acertos', 'maior', { comando: 'node valor.js custo' }), EIXOS[1]];
  fs.writeFileSync(path.join(p.pasta, 'eixos.json'), JSON.stringify(outro), 'utf8');
  const r = rodar(p.dir, ['--gravar', 'chegada']);
  assert.strictEqual(r.status, 2);
  assert.match(r.stderr, /acertos[^\n]*partida/);
});

// ── seguranca e prazo ────────────────────────────────────────────────────

test('comando destrutivo: recusado antes de rodar qualquer eixo', () => {
  // o comando do eixo roda fora do portao do shell: o instrumento faz a mesma conferencia
  const eixos = [eixo('acertos', 'maior'), eixo('custo', 'menor', { guarda: true, piora: 10, comando: 'git reset --hard' })];
  const p = projeto({ acertos: 10, custo: 100 }, eixos);
  const r = rodar(p.dir, ['--gravar', 'partida']);
  assert.strictEqual(r.status, 2);
  assert.match(r.stderr, /custo[^\n]*destrutivo/);
  assert.ok(!fs.existsSync(path.join(p.dir, 'acertos.rodou')), 'o eixo anterior rodou antes da recusa');
  assert.ok(!fs.existsSync(path.join(p.pasta, 'medidas.json')));
});

test('prazo estourado: o eixo para no prazo, nada se grava', () => {
  const eixos = [eixo('acertos', 'maior', { comando: 'node -e "setTimeout(function () {}, 60000)"', prazo: 2 }), EIXOS[1]];
  const p = projeto({ acertos: 10, custo: 100 }, eixos);
  const t = Date.now();
  const r = rodar(p.dir, ['--gravar', 'partida']);
  assert.ok(Date.now() - t < 30000, 'demorou ' + (Date.now() - t) + ' ms');
  assert.strictEqual(r.status, 2);
  assert.match(r.stderr, /acertos[^\n]*prazo/);
  assert.ok(!fs.existsSync(path.join(p.pasta, 'medidas.json')));
});

test('comando que falha ou sem numero: nada se grava, e o erro diz o eixo', () => {
  const p = projeto({ acertos: 10, custo: 100 }, [eixo('acertos', 'maior', { comando: 'node -e "process.exit(1)"' }), EIXOS[1]]);
  let r = rodar(p.dir, ['--gravar', 'partida']);
  assert.strictEqual(r.status, 2);
  assert.match(r.stderr, /acertos[^\n]*saiu com 1/);
  const q = projeto({ acertos: 10, custo: 100 }, [eixo('acertos', 'maior', { comando: 'node -e "console.log(\'ok\')"' }), EIXOS[1]]);
  r = rodar(q.dir, ['--gravar', 'partida']);
  assert.strictEqual(r.status, 2);
  assert.match(r.stderr, /acertos[^\n]*numero/);
  assert.ok(!fs.existsSync(path.join(q.pasta, 'medidas.json')));
});

// ── a pasta ──────────────────────────────────────────────────────────────

test('numero ambiguo na saida do eixo: nada se grava, e o erro diz o eixo e o numero', () => {
  const p = projeto({ acertos: '1,500', custo: 100 }, EIXOS);
  const r = rodar(p.dir, ['--gravar', 'partida']);
  assert.strictEqual(r.status, 2);
  assert.match(r.stderr, /acertos[^\n]*ambiguo[^\n]*1,500/);
  assert.ok(!fs.existsSync(path.join(p.pasta, 'medidas.json')));
});

test('sem --pasta: a revisao mais recente de .sworn/elevar; --pasta escolhe outra', () => {
  const p = projeto({ acertos: 10, custo: 100 }, EIXOS, '2026-12-20');
  const antiga = path.join(p.dir, '.sworn', 'elevar', '2026-11-01');
  fs.mkdirSync(antiga, { recursive: true });
  fs.writeFileSync(path.join(antiga, 'eixos.json'), JSON.stringify(EIXOS), 'utf8');
  assert.strictEqual(rodar(p.dir, ['--gravar', 'partida']).status, 0);
  assert.ok(fs.existsSync(path.join(p.pasta, 'medidas.json')));
  assert.ok(!fs.existsSync(path.join(antiga, 'medidas.json')));
  assert.strictEqual(rodar(p.dir, ['--gravar', 'partida', '--pasta', antiga]).status, 0);
  assert.ok(fs.existsSync(path.join(antiga, 'medidas.json')));
});

test('argumento desconhecido ou sem acao: codigo 2 com o uso', () => {
  const p = projeto({ acertos: 10, custo: 100 }, EIXOS);
  assert.strictEqual(rodar(p.dir, ['--gravar', 'meio']).status, 2);
  assert.strictEqual(rodar(p.dir, ['--xyz']).status, 2);
  const r = rodar(p.dir, []);
  assert.strictEqual(r.status, 2);
  assert.match(r.stderr, /--gravar/);
});
