#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const molde = require('./lib/molde.js');
const gerador = require('./lib/gerador.js').criar(process.exit);

const cwd = process.cwd();
const gravar = process.argv.indexOf('--gravar') !== -1;
const projeto = gerador.projetoOuSai(cwd);

const moldeTexto = gerador.lerMolde('agents-md.md');

if (process.argv.indexOf('--fatias') !== -1) {
  process.stdout.write(JSON.stringify(gerador.nomesDasFatias(moldeTexto), null, 2) + '\n');
  process.exit(0);
}

const arquivoRespostas = gerador.arquivoDeRespostas('gerar-agents-md.js');
const valores = gerador.respostasOuSai(arquivoRespostas);

const cheio = molde.preencher(moldeTexto, valores, projeto);
const v = molde.validar(cheio);
if (!v.ok) {
  process.stdout.write('RECUSADO: o AGENTS.md gerado tem pendencias, e nada foi gravado:\n');
  for (const e of v.erros) process.stdout.write('  - ' + e + '\n');
  // A4-10 (pedido 12, microcopy): as fatias vem do arquivo de respostas; o RECUSADO diz onde corrigir.
  process.stdout.write(arquivoRespostas
    ? 'Corrija ' + arquivoRespostas + ' e rode de novo.\n'
    : 'Passe as respostas com --respostas <arquivo.json>, uma chave por fatia (os nomes saem com --fatias).\n');
  process.exit(1);
}

const alvo = path.join(cwd, 'AGENTS.md');

if (!gravar) {
  process.stdout.write('PROPOSTA (nao gravei nada). Destino seria: ' + alvo + '\n');
  process.stdout.write('----- INICIO -----\n');
  process.stdout.write(cheio);
  process.stdout.write('\n----- FIM -----\n');
  process.stdout.write('Para gravar, rode de novo com --gravar, DEPOIS de o dono aprovar.\n');
  process.exit(0);
}

// Muitos projetos ja tem um AGENTS.md, e ele costuma ser trabalho de meses.
if (fs.existsSync(alvo)) {
  process.stdout.write('ERRO: ' + alvo + ' ja existe. Nao sobrescrevo o AGENTS.md deste projeto.\n');
  // A4-119 (a mesma frase do gerar-skill.js): o passo, e nao quem age
  process.stdout.write('Ele pode ser trabalho de meses. Para substituir, renomeie o atual e rode de novo.\n');
  process.exit(1);
}

gerador.gravarOuSai(alvo, cheio);
process.stdout.write('GRAVADO em ' + alvo + '\n');
process.exit(0);
