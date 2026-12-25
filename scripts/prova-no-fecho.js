#!/usr/bin/env node
'use strict';
// D794: liga, desliga ou mostra, neste projeto (a raiz da pasta atual), a prova de pronto rodada pelo proprio gancho
// do fecho. A chave fica na maquina de quem roda, fora do repositorio. Uso: node prova-no-fecho.js ligar|desligar|ver
const config = require('./lib/config.js');
const lib = require('./lib/prova-no-fecho.js');

// Por que a prova que se ligou sozinha nao roda agora (lib/prova-no-fecho.js, porQueNaoRoda), e como ela volta.
const PARADA = {
  desligada: 'o projeto.json traz "prova": false (ou a chave "automatico" desligada)',
  lenta: 'ela passou de ' + (lib.TETO_MS / 1000) + ' s no fim do turno. Para tentar de novo: node prova-no-fecho.js ligar',
  shell: 'ela falhou no fim do turno e passou na mao, sem o sworn ver mudanca no codigo. Para tentar de novo: node prova-no-fecho.js ligar',
  comando: 'a provaDePronto do projeto.json mudou. Volta quando a de agora rodar verde de novo na conversa',
  semProva: 'o projeto.json nao declara provaDePronto. Volta quando a declarada rodar verde na conversa',
  grande: 'o sworn nao consegue conferir tudo o que ela roda (pastas ou arquivos demais). Para roda-la mesmo assim: ' +
    'node prova-no-fecho.js ligar',
  mudou: 'o que ela roda mudou (script, arquivo citado ou configuracao). Volta quando ela rodar verde de novo na conversa'
};

function main(argv, cwd, env) {
  const acao = argv[0];
  if (acao !== 'ligar' && acao !== 'desligar' && acao !== 'ver') {
    process.stderr.write('uso: node prova-no-fecho.js ligar | desligar | ver\n');
    return 2;
  }
  const raiz = config.raizDoProjeto(cwd);
  const projeto = config.carregarProjeto(raiz) || {};
  const prova = typeof projeto.provaDePronto === 'string' ? projeto.provaDePronto.trim() : '';
  if (acao === 'ver') {
    const entrada = lib.entrada(raiz, env);
    const ligada = entrada && entrada.prova.trim();
    if (entrada && entrada.sozinha) {
      // sem prova declarada, o que a para mesmo com ela de volta (desligada, lenta, shell) vem antes
      const vale = lib.porQueNaoRoda(entrada, prova, projeto);
      const motivo = !prova && ['desligada', 'lenta', 'shell'].indexOf(vale) === -1 ? 'semProva' : vale;
      // o `ligar` que a lenta e a shell pedem e recusado sem prova declarada
      const antes = !prova && (motivo === 'lenta' || motivo === 'shell')
        ? '. Antes, declare a provaDePronto no projeto.json' : '';
      process.stdout.write('sworn: prova no fecho ' + (motivo ? 'parada em ' + raiz + ': ' + PARADA[motivo] + antes
        : 'ligada (sozinha) em ' + raiz + ' (prova: ' + prova + '). Desligar: node prova-no-fecho.js desligar') + '\n');
      return 0;
    }
    // ligada para outro comando (o projeto.json mudou depois): o gancho nao roda o novo sem o dono ligar de novo
    if (ligada !== null && ligada !== prova) {
      process.stdout.write('sworn: prova no fecho parada em ' + raiz + ': foi ligada para "' + ligada + '", e o ' +
        'projeto.json declara ' + (prova ? '"' + prova + '"' : 'outra coisa (sem provaDePronto)') + '. O gancho so ' +
        'roda o comando que voce ligou; para rodar o de agora: node prova-no-fecho.js ligar\n');
      return 0;
    }
    process.stdout.write('sworn: prova no fecho ' + (ligada !== null ? 'ligada' : 'desligada') + ' em ' + raiz +
      (prova ? ' (prova: ' + prova + ')' : ' (sem provaDePronto no projeto.json)') + '\n');
    return 0;
  }
  if (acao === 'ligar' && !prova) {
    process.stderr.write('sworn: ' + raiz + ' nao declara provaDePronto no .claude/sworn/projeto.json; declare o ' +
      'comando da prova (o /sworn:init pergunta) e ligue de novo\n');
    return 1;
  }
  let mudou;
  try {
    mudou = acao === 'ligar' ? lib.ligar(raiz, prova, env) : lib.desligar(raiz, env);
  } catch (e) {
    process.stderr.write('sworn: ' + e.message + '\n');
    return 1;
  }
  if (acao === 'desligar') {
    process.stdout.write('sworn: prova no fecho ' + (mudou ? 'desligada' : 'ja estava desligada') + ' em ' + raiz + '\n');
    return 0;
  }
  process.stdout.write('sworn: prova no fecho ligada em ' + raiz + '. No fim do turno que editou codigo sem rodar a ' +
    'prova, o gancho roda: ' + prova + ' (teto de ' + (lib.TETO_MS / 1000) + ' s). Desligar: node prova-no-fecho.js ' +
    'desligar\n');
  return 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2), process.cwd(), process.env);

module.exports = { main };
