#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const molde = require('./lib/molde.js');
const gerador = require('./lib/gerador.js').criar(process.exit);

const cwd = process.cwd();
const arquivoRespostas = gerador.arquivoDeRespostas('gerar-skill.js');
const gravar = process.argv.indexOf('--gravar') !== -1;

const projeto = gerador.projetoOuSai(cwd);
const valores = gerador.respostasOuSai(arquivoRespostas);

const moldeTexto = gerador.lerMolde('skill-projeto.md');

if (process.argv.indexOf('--fatias') !== -1) {
  const pedidas = molde.slots(moldeTexto).filter(function (s) { return s.tipo === 'texto'; });
  process.stdout.write(JSON.stringify(pedidas.map(function (s) { return s.nome; }), null, 2) + '\n');
  process.exit(0);
}

// A4-08: o slug vira o nome da pasta e o name: do frontmatter. Normalizado calado, a pasta saia meu-projeto e o name:
// ficava "Meu Projeto": o slug que nao e o normalizado e recusado, com o valor aceito.
// sem slug (ou vazio), a pasta segue "projeto", como antes
if (valores.slug != null && typeof valores.slug !== 'string') {
  process.stdout.write('ERRO: o slug nas respostas tem de ser texto (veio ' + (Array.isArray(valores.slug) ? 'lista' :
    typeof valores.slug) + '). Ponha um nome de letras minusculas, digitos e - e rode de novo.\n');
  process.exit(1);
}
const slugDado = valores.slug ? valores.slug : 'projeto';
// os hifens repetidos viram um e os das pontas saem: "a--o" e "--" nao sao nome de pasta que se proponha
const slugAceito = slugDado.replace(/[^a-z0-9-]/gi, '-').toLowerCase().replace(/-+/g, '-').replace(/^-|-$/g, '');
if (!slugAceito) {
  process.stdout.write('ERRO: o slug "' + slugDado + '" nao tem letra nem digito sem acento para virar nome de pasta. ' +
    'Ponha um nome de letras minusculas, digitos e - nas respostas e rode de novo.\n');
  process.exit(1);
}
if (slugDado !== slugAceito) {
  process.stdout.write('ERRO: o slug "' + slugDado + '" nao serve de nome de pasta e de skill. Use "' + slugAceito +
    '" (so letras minusculas, digitos e -) nas respostas e rode de novo.\n');
  process.exit(1);
}

const cheio = molde.preencher(moldeTexto, valores, projeto);
const v = molde.validar(cheio);

if (!v.ok) {
  process.stdout.write('RECUSADA: a skill gerada nao passou no validador.\n');
  for (const e of v.erros) process.stdout.write('  - ' + e + '\n');
  process.exit(1);
}

const rubrica = require('./lib/rubrica.js');
const vr = rubrica.conferir(cheio);
if (!vr.ok) {
  process.stdout.write('RECUSADA pela rubrica de boa skill:\n');
  for (const e of vr.erros) process.stdout.write('  - ' + e + '\n');
  process.stdout.write('\nCriterios em modelos/boa-skill.md. Os que a maquina nao confere\n');
  process.stdout.write('seguem sendo leitura humana - a rubrica inteira e mais larga que este teste.\n');
  process.exit(1);
}

const slug = slugAceito;
const alvo = path.join(cwd, '.claude', 'skills', slug, 'SKILL.md');

if (!gravar) {
  // D11/D24: o default e NAO escrever. A skill sai inteira na tela para o dono ler.
  process.stdout.write('PROPOSTA (nao gravei nada). Destino seria: ' + alvo + '\n');
  process.stdout.write('----- INICIO DA SKILL -----\n');
  process.stdout.write(cheio);
  process.stdout.write('\n----- FIM DA SKILL -----\n');
  process.stdout.write('Para gravar, rode de novo com --gravar, DEPOIS de o dono aprovar.\n');
  process.exit(0);
}

if (fs.existsSync(alvo)) {
  process.stdout.write('ERRO: ' + alvo + ' ja existe. Nao sobrescrevo skill de projeto.\n');
  // A4-119: o passo, e nao quem age
  process.stdout.write('Para substituir, apague ou renomeie esse arquivo e rode de novo.\n');
  process.exit(1);
}

gerador.gravarOuSai(alvo, cheio);
process.stdout.write('GRAVADA em ' + alvo + '\n');
// A4-11/A4-123: sem a regencia errada do "enxerga-la"
process.stdout.write('Rode /reload-plugins ou reabra a sessao para o Claude Code carregar a skill nova.\n');
process.exit(0);
