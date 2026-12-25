#!/usr/bin/env node
'use strict';
// D1024: o mapa de quem chama quem (scripts/lib/ligacoes.js), na tela e no docs/ligacoes.md.
//   node scripts/ligacoes.js              as pecas que nao concluem sozinhas, e por que
//   node scripts/ligacoes.js --contar     so o numero das que concluem sozinhas (o eixo do elevar.js)
//   node scripts/ligacoes.js --gravar     grava o docs/ligacoes.md
//   node scripts/ligacoes.js --conferir   nao grava; acusa o mapa velho
// `--raiz <pasta>` le outra copia do sworn. Saida 1: peca orfa, declaracao morta ou sem
// motivo, modulo que ninguem carrega ou mapa velho; 2: erro de uso, de leitura ou de gravacao.
const fs = require('node:fs');
const path = require('node:path');
const destaCopia = require('./lib/ligacoes.js');
const flags = require('./lib/flags.js');
const { caminhoParaShell, causaDoErro } = require('./lib/texto.js');

const MODOS = ['--contar', '--gravar', '--conferir'];

function sair(msg) {
  console.error('ERRO: ' + msg + '\nuso: ligacoes.js [' + MODOS.join(' | ') + '] [--raiz <pasta>]');
  process.exit(2);
}

function main(argv) {
  const raiz = path.resolve(flags.valor(argv, '--raiz', MODOS.concat('--raiz'), sair) || path.join(__dirname, '..'));
  const i = argv.indexOf('--raiz');
  const resto = argv.filter(function (a, n) { return i === -1 || (n !== i && n !== i + 1); });
  const estranhos = resto.filter(function (a) { return MODOS.indexOf(a) === -1; });
  if (estranhos.length) sair('argumento desconhecido: ' + estranhos.join(' '));
  if (resto.length > 1) sair('so cabe um modo por vez: ' + resto.join(' '));
  const modo = resto[0];
  const saida = path.join(raiz, 'docs', 'ligacoes.md');
  // a outra copia responde com as ordens e as declaracoes dela
  const daRaiz = path.join(raiz, 'scripts', 'lib', 'ligacoes.js');
  let lig;
  let m;
  let velho = false;
  let passo = 'montar o mapa';
  try {
    lig = fs.existsSync(daRaiz) ? require(daRaiz) : destaCopia;
    m = lig.mapa(raiz);
    if (!m.pecas.length) sair('nenhuma peca do sworn em ' + raiz);
    if (modo === '--gravar') {
      passo = 'gravar ' + saida;
      fs.mkdirSync(path.dirname(saida), { recursive: true });
      fs.writeFileSync(saida, lig.texto(m), 'utf8');
    }
    if (modo === '--conferir') {
      passo = 'ler ' + saida;
      velho = !fs.existsSync(saida) || fs.readFileSync(saida, 'utf8').replace(/\r\n/g, '\n') !== lig.texto(m);
    }
  } catch (e) {
    console.error('ERRO: nao deu para ' + passo + ' (' + causaDoErro(e) + ')');
    process.exit(2);
  }
  const onde = ' em scripts/lib/ligacoes.js';
  const problemas = [].concat(
    m.orfas.map(function (p) { return 'orfa: ' + p.id + ' (ligue-a a um gancho, ou declare' + onde + ')'; }),
    m.mortas.map(function (id) { return 'declaracao de peca que nao existe: ' + id + ' (tire a linha' + onde + ')'; }),
    m.semMotivo.map(function (id) { return 'declaracao sem motivo: ' + id + ' (escreva o motivo' + onde + ')'; }),
    m.libsSoltas.map(function (id) { return 'modulo que ninguem carrega: ' + id + ' (carregue-o ou apague-o)'; }),
    velho ? ['docs/ligacoes.md falta ou esta velho: rode node scripts/ligacoes.js --gravar' +
      (i === -1 ? '' : ' --raiz ' + caminhoParaShell(raiz))] : []);
  problemas.forEach(function (p) { console.error(p); });
  if (modo === '--gravar') console.log('gravado: ' + saida);
  if (!modo) {
    m.pecas.filter(function (p) { return p.estado === 'lacuna' || p.estado === 'depende'; })
      .forEach(function (p) { console.log(p.id + ': ' + p.falta); });
  }
  console.log(modo === '--contar' ? String(m.sozinhas.length) : 'concluem sozinhas: ' + m.sozinhas.length + ' de ' + m.total);
  process.exitCode = problemas.length ? 1 : 0;
}

main(process.argv.slice(2));
