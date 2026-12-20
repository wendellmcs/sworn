#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const molde = require('./lib/molde.js');
const agentes = require('./lib/agentes.js');
const degrausLib = require('./lib/degraus.js');
const texto = require('./lib/texto.js');
const gerador = require('./lib/gerador.js').criar(process.exit);

const cwd = process.cwd();
const gravar = process.argv.indexOf('--gravar') !== -1;
const projeto = gerador.projetoOuSai(cwd);

const lista = degrausLib.normalizar((projeto.agentes || {}).degraus);
if (lista.length === 0) {
  process.stdout.write('ERRO: este projeto nao tem degraus gravados.\n');
  process.stdout.write('Rode /sworn:init: a entrevista pergunta os degraus, e sem eles nao ha o que gerar\n');
  process.stdout.write('(nem nome de agente, nem apelido para escrever no cabecalho do arquivo do agente).\n');
  process.exit(1);
}

// A escada torta nao estoura em lugar nenhum - so deixa um portao mudo. Aqui ela
// PARA, porque depois de gravado o arquivo ja esta na pasta da pessoa.
const desalinho = degrausLib.desalinhados(projeto.agentes || {});
if (desalinho.length > 0) {
  process.stdout.write(degrausLib.motivoDesalinhado(desalinho) + '\n');
  process.exit(1);
}

const moldeTexto = gerador.lerMolde('agente.md');

if (process.argv.indexOf('--fatias') !== -1) {
  process.stdout.write(JSON.stringify({
    degraus: lista.map(function (d) { return d.agente; }),
    fatias: gerador.nomesDasFatias(moldeTexto),
    observacao: 'nome, apelido e escalaPara saem do projeto.json, e o esforco tambem quando o degrau o tem; as outras fatias sao por agente'
  }, null, 2) + '\n');
  process.exit(0);
}

const arquivoRespostas = gerador.arquivoDeRespostas('gerar-agentes.js');
const respostas = gerador.respostasOuSai(arquivoRespostas);

/** O erro do molde.validar sobre um campo que falta no projeto.json, e nao nas respostas. */
const CAMPO_DO_PROJETO = /^fatia por preencher: campo \S+ nao existe em projeto\.json/;

let gravados = 0;
let pulados = 0;
let recusados = 0;
let naoGravados = 0;

for (let i = 0; i < lista.length; i++) {
  const degrau = lista[i];
  // A4-gag-3 (pedido 12), seguranca: o nome do degrau vira o nome do arquivo (agentes.caminho); fora da regra NOME
  // (degraus.js:12) - com `..` - o agente ia parar fora de .claude/agents. Recusa antes de montar o caminho.
  if (!degrausLib.NOME.test(degrau.agente)) {
    recusados++;
    process.stdout.write('RECUSADO ' + JSON.stringify(String(degrau.agente)) + ':\n');
    process.stdout.write('  - nome de agente invalido: ele vira o nome do arquivo em .claude/agents. Renomeie em' +
      ' "agentes" de .claude/sworn/projeto.json: ate 40 caracteres, comecando por letra minuscula e so com' +
      ' minusculas, digitos e hifen\n');
    continue;
  }
  // O apelido vem do projeto.json, nunca das respostas: o vazio e o id de modelo param aqui, com o lugar certo.
  if (degrau.apelido === '' || degrausLib.ehNomeDeModelo(degrau.apelido)) {
    recusados++;
    process.stdout.write('RECUSADO ' + degrau.agente + ':\n');
    process.stdout.write('  - ' + (degrau.apelido === '' ? 'degrau sem apelido' : JSON.stringify(degrau.apelido) +
      ' e id de modelo, nao apelido') + ': em "agentes" de .claude/sworn/projeto.json, diga o modelo do degrau' +
      ' pelo apelido (como opus, sonnet ou haiku) e rode de novo\n');
    continue;
  }
  // A4-49: a resposta do agente tem de ser objeto; um texto ia ao Object.assign e virava { 0: 'a', 1: 'b', ... }, e o
  // lerRespostas so confere o nivel de cima. O hasOwn fica porque um degrau pode se chamar "constructor", e o
  // respostas["constructor"] acharia a funcao do Object.
  const resposta = Object.hasOwn(respostas, degrau.agente) ? respostas[degrau.agente] : undefined;
  if (resposta !== undefined && !molde.ehObjeto(resposta)) {
    recusados++;
    process.stdout.write('RECUSADO ' + degrau.agente + ':\n');
    process.stdout.write('  - a resposta de "' + degrau.agente + '" em ' + arquivoRespostas + ' tem de ser um objeto JSON' +
      ' ({ ... }) com uma chave por fatia do molde; veio ' + molde.tipoJson(resposta) + '\n');
    continue;
  }
  // nome, apelido e escalaPara vem do projeto.json e NAO do arquivo de respostas:
  // os dois primeiros sao a resposta que a entrevista ja validou; o terceiro e a
  // ordem da escada, e nao se reescreve aqui. O esforco (D678 T1) segue o apelido
  // quando o degrau o tem; sem ele, vale o do arquivo. O normalizar ja
  // tirou o esforco vazio ou nulo, e o validarFatias abaixo recusa o fora da lista.
  const valores = Object.assign({}, resposta || {}, {
    nome: degrau.agente,
    apelido: degrau.apelido,
    escalaPara: agentes.escalaPara(lista, i)
  });
  if (degrau.esforco !== undefined) valores.esforco = degrau.esforco;
  // Quem digita 8 em maxTurns nao errou: numero no JSON vira texto antes de preencher.
  for (const k of Object.keys(valores)) {
    if (typeof valores[k] === 'number') valores[k] = String(valores[k]);
  }
  const cheio = molde.preencher(moldeTexto, valores, projeto);
  const v = molde.validar(cheio);
  for (const e of agentes.validarFatias(valores)) v.erros.push(e);
  v.ok = v.erros.length === 0;
  const alvo = agentes.caminho(cwd, degrau.agente);

  if (!v.ok) {
    recusados++;
    process.stdout.write('RECUSADO ' + degrau.agente + ':\n');
    for (const e of v.erros) process.stdout.write('  - ' + e + '\n');
    // A4-09 (pedido 12, microcopy): o RECUSADO diz onde corrigir. As fatias vem do arquivo de respostas; o esforco do
    // degrau, quando ele o tem, vem do projeto.json.
    const doEsforco = degrau.esforco === undefined ? 0 : agentes.validarFatias({ esforco: degrau.esforco }).length;
    if (doEsforco > 0) {
      process.stdout.write('  Corrija o esforco do degrau ' + JSON.stringify(degrau.agente) +
        ' em "agentes" de .claude/sworn/projeto.json e rode de novo.\n');
    }
    // o campo que falta no projeto.json ja diz na propria linha onde se grava
    const doCampo = v.erros.filter(function (e) { return CAMPO_DO_PROJETO.test(e); }).length;
    if (v.erros.length > doEsforco + doCampo) {
      process.stdout.write(arquivoRespostas
        ? '  Corrija a chave ' + JSON.stringify(degrau.agente) + ' de ' + arquivoRespostas + ' e rode de novo.\n'
        : '  Passe as respostas com --respostas <arquivo.json>, uma chave por agente' +
          ' (os nomes das fatias saem com --fatias).\n');
    }
    continue;
  }
  if (!gravar) {
    process.stdout.write('PROPOSTA (nao gravei nada). Destino seria: ' + alvo + '\n');
    if (fs.existsSync(alvo)) {
      process.stdout.write('Esse arquivo ja existe, e o --gravar nao passa por cima: para trocar, apague ou renomeie antes.\n');
    }
    process.stdout.write('----- INICIO ' + degrau.agente + ' -----\n');
    process.stdout.write(cheio);
    process.stdout.write('\n----- FIM ' + degrau.agente + ' -----\n');
    continue;
  }
  if (fs.existsSync(alvo)) {
    pulados++;
    process.stdout.write('PULADO (ja existe): ' + alvo + '\n');
    continue;
  }
  try { gerador.gravarNovo(alvo, cheio); } catch (e) {
    naoGravados++;
    process.stdout.write('NAO GRAVADO: ' + alvo + ' (' + texto.causaDoErro(e) + ')' +
      (e.sobrou ? '; ficou um pedaco nesse arquivo: apague-o antes de rodar de novo' : '') + '\n');
    continue;
  }
  gravados++;
  process.stdout.write('GRAVADO: ' + alvo + '\n');
}

if (!gravar) {
  process.stdout.write('\nPara gravar, rode de novo com --gravar, DEPOIS de o dono aprovar.\n');
  process.exit(recusados > 0 ? 1 : 0);
}

process.stdout.write('\nGRAVADOS: ' + gravados + '  PULADOS: ' + pulados + '  RECUSADOS: ' + recusados +
  (naoGravados > 0 ? '  NAO GRAVADOS: ' + naoGravados : '') + '\n');
if (pulados > 0) {
  process.stdout.write('Agente que ja existia nao foi tocado: o arquivo e trabalho de alguem.\n');
  // A4-119 (a mesma frase do gerar-skill.js): o passo, e nao quem age
  process.stdout.write('Para substituir um deles, apague ou renomeie o arquivo e rode de novo.\n');
}
if (naoGravados > 0) {
  process.stdout.write('O que nao foi gravado traz a causa na linha NAO GRAVADO: conserte a pasta e rode de novo;\n');
  process.stdout.write('os agentes ja gravados saem como PULADOS.\n');
}
process.exit(recusados + naoGravados > 0 ? 1 : 0);
