#!/usr/bin/env node
'use strict';

/**
 * Plano 091 (#7, D559): o "nunca neste projeto". Num projeto sem .claude/sworn/projeto.json, a primeira
 * edicao configura o sworn sozinha (D1024); se o dono disser que nao quer, o modelo roda este comando com a pasta, e
 * nem a configuracao nem o aviso da abertura voltam ali. Grava fora do projeto (lib/ordens.js, recusarInit).
 *
 *   node recusar-init.js <pasta>
 *
 * Sai 0 com a pasta gravada; 1 sem pasta, com pasta que nao existe, com a lista que nao se le ou sem conseguir gravar.
 */
const fs = require('node:fs');
const ordens = require('./lib/ordens.js');

// A4-120: sem o trim, ' /x ' gravava a recusa com os espacos (o chaveDaRaiz do ordens.js nao apara) e a abertura em
// /x avisava de novo. A pasta que existe com o espaco (o POSIX deixa um nome terminar nele) fica como veio.
function ehPasta(p) { try { return fs.statSync(p).isDirectory(); } catch (e) { return false; } }
const bruta = process.argv[2] || '';
const pasta = bruta.trim() !== '' && ehPasta(bruta) ? bruta : bruta.trim();
// A4-97 (pedido 12, borda): a pasta so com espacos e falta de pasta, nao uma recusa gravada.
if (!pasta) {
  process.stdout.write('ERRO: falta a pasta do projeto: node recusar-init.js <pasta>\n');
  process.exit(1);
}
// o caminho com espaco sem aspas chega partido: gravar um pedaco dele diria "nunca" para a pasta errada
if (process.argv.length > 3 || !ehPasta(pasta)) {
  process.stdout.write('ERRO: a pasta ' + process.argv.slice(2).join(' ').trim() +
    ' nao existe, nao e uma pasta ou veio partida em mais de um pedaco. Nada gravado.\n' +
    'Rode de novo com o caminho inteiro entre aspas: node recusar-init.js "<pasta>"\n');
  process.exit(1);
}
if (ordens.recusadas() === null) {
  process.stdout.write('ERRO: a lista ' + ordens.arquivoDaRecusa() + ' nao se le, e nao gravei por cima dela. Enquanto isso, ' +
    'nenhum projeto se configura sozinho.\nConfira a permissao de leitura e o JSON ({"raizes": []}), e rode o mesmo comando de novo. Apagar o arquivo tambem ' +
    'resolve,\nmas perde cada "nunca" ja gravado.\n');
  process.exit(1);
}
if (!ordens.recusarInit(pasta)) {
  // A4-22 (pedido 12, microcopy): a falha diz onde gravaria e o que conferir.
  process.stdout.write('ERRO: nao consegui gravar a recusa em ' + ordens.arquivoDaRecusa() +
    '; a primeira edicao ainda configura este projeto.\n' +
    'Confira se a pasta desse arquivo aceita escrita e rode o mesmo comando de novo.\n');
  process.exit(1);
}
process.stdout.write('sworn: nao configuro o sworn sozinho em ' + pasta + '.\n');
process.exit(0);
