#!/usr/bin/env node
'use strict';
// D1024: desfaz uma acao automatica do sworn (scripts/lib/automatico.js).
//   node scripts/desfazer.js        lista as acoes deste projeto
//   node scripts/desfazer.js <n>    volta os arquivos ao que eram; a acao desfeita nao se repete sozinha
// Roda na pasta do projeto ou abaixo dela. Saida 1: nao desfez, e a mensagem diz se algo mudou; 2: erro de uso.
const automatico = require('./lib/automatico.js');
const config = require('./lib/config.js');
const { caminhoParaShell, causaDoErro } = require('./lib/texto.js');

// O registro pode ter vindo num repositorio alheio: cada texto dele perde o controle, a quebra de linha (que forjaria
// outra acao na lista) e a marca de direcao (que inverte o que se le).
const CONTROLE = /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g;
function limpo(t) { return String(t).replace(CONTROLE, '?'); }

function sair(msg, codigo) {
  process.stderr.write('sworn: ' + limpo(msg) + '\n');
  process.exit(codigo);
}

const args = process.argv.slice(2);
if (args.length > 1 || (args.length && !/^[1-9]\d{0,8}$/.test(args[0]))) {
  sair('uso: node desfazer.js [numero da acao]; sem numero, lista as acoes', 2);
}
try {
  const raiz = config.raizDoProjeto(process.cwd());
  if (!args.length) {
    const lista = automatico.acoes(raiz);
    process.stdout.write(lista.length ? lista.map(function (a) {
      return a.n + '  ' + limpo(a.quando).slice(0, 10) + '  ' + limpo(a.fez) + (a.desfeita ? '  (desfeita)' : '') + '\n';
    }).join('') + 'Para desfazer uma: node ' + caminhoParaShell(__filename) + ' <numero>\n'
      : 'o sworn ainda nao fez nada sozinho neste projeto\n');
  } else {
    const r = automatico.desfazer(raiz, Number(args[0]));
    if (!r.ok) sair(r.motivo, 1);
    process.stdout.write('acao ' + args[0] + ' desfeita: ' + limpo(r.arquivos.join(', ')) + '\n');
  }
} catch (e) { sair('nao deu para ler as acoes (' + causaDoErro(e) + ')', 1); }
