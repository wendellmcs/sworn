#!/usr/bin/env node
'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const referencia = require('./lib/referencia.js');
const caminho = require('./lib/caminho.js');
const config = require('./lib/config.js');
const texto = require('./lib/texto.js');
const flags = require('./lib/flags.js');
const automatico = require('./lib/automatico.js');

/**
 * Plano do REA, Tarefa 3 (skill /sworn:reference, D580): confere a ficha e a poe na referencia (D1024: sem perguntar).
 *   node referencia.js <ficha>            confere (formato, tamanho, lugar e nome), nao grava nada
 *   node referencia.js <ficha> --gravar   confere e junta a ficha a lista do tipo em `referencias` do projeto.json; `linha`
 *                                         diz o que mudou, como desfazer e como desligar. Recusa com a chave desligada,
 *                                         com a ficha que o dono desfez e depois de 3 na mesma conversa
 *   node referencia.js <ficha> --gravar --confirmada   o dono disse sim a esta ficha: passa por essas tres recusas
 *   node referencia.js <ficha> --tipo radar   confere a ficha do radar (plano do radar, T2), em qualquer pasta; nao grava
 * A ficha mora em .claude/sworn/referencias/<tipo>-<assunto>.md (caminho a partir da pasta atual). Saida: JSON; com
 * problema na ficha, `problemas` e exit 1; na falha, `erro` e exit 1. Molde da escrita: scripts/calibrar.js.
 */
const RELATIVO = '.claude/sworn/projeto.json';
const USO = 'node referencia.js <ficha> [--gravar [--confirmada] | --tipo radar]';
const TETO = 3;
const OPCOES = ['--gravar', '--confirmada', '--tipo'];

function sair(codigo, dados) {
  process.stdout.write(JSON.stringify(dados, null, 2) + '\n');
  process.exit(codigo);
}

const args = process.argv.slice(2);
const gravar = args.indexOf('--gravar') !== -1;
const confirmada = args.indexOf('--confirmada') !== -1;
const iTipo = args.indexOf('--tipo');
// A4-43 (0.66.0): a regra da flag sem valor e a da lib/flags.js; antes `--tipo --gravar` dizia "veio --gravar", como
// se --gravar fosse um tipo. Vem antes da ficha: `--tipo` sozinho diz que falta o valor do --tipo.
const tipoPedido = flags.valor(process.argv, '--tipo', OPCOES, function (msg) {
  sair(1, { gravou: false, erro: msg.replace(/\.$/, '') + ': ' + USO });
});
// O argumento vazio (ou so espaco) nao e ficha: antes, `"" ficha.md` dizia "falta o caminho da ficha".
const soltos = args.filter(function (a, i) { return a.trim() !== '' && (iTipo === -1 || i !== iTipo + 1); });
const estranha = soltos.find(function (a) { return a.startsWith('--') && OPCOES.indexOf(a) === -1; });
if (estranha) sair(1, { gravou: false, erro: 'opcao desconhecida: ' + estranha + ': ' + USO });
const fichas = soltos.filter(function (a) { return !a.startsWith('--'); });
if (fichas.length > 1) sair(1, { gravou: false, erro: 'uma ficha por vez; vieram ' + fichas.length + ': ' + USO });
const arg = fichas[0];
if (!arg) sair(1, { gravou: false, erro: 'falta o caminho da ficha: ' + USO });
if (tipoPedido !== null && tipoPedido !== 'radar') sair(1, { gravou: false, erro: '--tipo so aceita radar; veio ' + tipoPedido + ': ' + USO });
if (confirmada && !gravar) sair(1, { gravou: false, erro: '--confirmada so vale junto de --gravar: ' + USO });
// O que o radar traz entra como codigo, com teste e revisao; a ficha dele nao e a referencia de topo.
if (tipoPedido && gravar) sair(1, { gravou: false, erro: 'a ficha do radar nao entra na referencias (--gravar): o candidato entra como tarefa, pelo chat' });

const raiz = config.raizDoProjeto(process.cwd());
const absoluto = path.resolve(arg);
const rel = caminho.relativoAoProjeto(absoluto, raiz) || absoluto;
const tipo = tipoPedido || referencia.tipoDaFicha(rel);
let conteudo;
try { conteudo = texto.semBom(fs.readFileSync(absoluto, 'utf8')); } catch (e) {
  sair(1, { gravou: false, erro: 'nao consegui ler a ficha ' + rel + ' (' + e.message + ')' });
}
const r = referencia.conferir(conteudo, { tipo: tipo });
if (!tipo) r.problemas.unshift('a ficha mora em .claude/sworn/referencias/<tipo>-<assunto>.md (tipo: tela, codigo ou texto); veio ' + rel);
const relatorio = { ficha: rel, tipo: tipo, achados: r.achados, semSaber: r.semSaber, abertos: r.abertos,
  cobertura: r.cobertura, naoCompleta: r.naoCompleta, bytes: r.bytes };
if (tipo === 'radar') Object.assign(relatorio, { candidatos: r.candidatos, adotar: r.adotar });
if (r.problemas.length) sair(1, Object.assign({ ok: false, gravou: false, problemas: r.problemas }, relatorio));
if (!gravar) sair(0, Object.assign({ ok: true, problemas: [] }, relatorio));

const arquivo = config.caminhoEmSworn(raiz, 'projeto.json');
if (!fs.existsSync(arquivo)) sair(1, { gravou: false, erro: 'sem ' + RELATIVO + ' neste projeto: rode /sworn:init antes' });
let bytes;
let obj;
try { bytes = fs.readFileSync(arquivo); } catch (e) {
  sair(1, { gravou: false, erro: RELATIVO + ' nao se le (' + texto.causaDoErro(e) + ')' });
}
// sem a mensagem do JSON.parse: ela cita o texto do arquivo, e o erro vai para dentro da conversa
try { obj = JSON.parse(texto.semBom(bytes.toString('utf8'))); } catch (e) {
  sair(1, { gravou: false, erro: RELATIVO + ' nao e JSON valido; corrija e rode de novo' });
}
if (!obj || typeof obj !== 'object' || Array.isArray(obj)) sair(1, { gravou: false, erro: RELATIVO + ' nao e um objeto JSON' });
const n = referencia.naReferencia(obj, tipo, rel);
if (n.erros.length) sair(1, { gravou: false, erro: RELATIVO + ': ' + n.erros.join('; ') + '; corrija e rode de novo' });
if (JSON.stringify(n.config) === JSON.stringify(obj)) {
  sair(0, Object.assign({ ok: true, gravou: false, jaEstava: true, arquivo: RELATIVO, referencias: obj.referencias }, relatorio));
}

const SO_COM_SIM = '; so grave com --gravar --confirmada, depois de o dono dizer sim a esta ficha';
function recusar(porQue) { sair(1, { gravou: false, erro: porQue + SO_COM_SIM }); }
if (!confirmada) {
  if (!automatico.ligada(config.carregarProjeto(raiz), 'referencia')) recusar('a referencia sozinha esta desligada neste projeto ("automatico")');
  // a que ele aprovou e depois desfez leva a hora no assunto, e o agir() so compara o assunto igual
  let desfeita;
  try {
    desfeita = automatico.acoes(raiz).some(function (a) {
      return a.desfeita && a.peca === 'referencia' && String(a.assunto).replace(/^com o sim \([^)]*\): /, '') === rel;
    });
  } catch (e) {
    sair(1, { gravou: false, erro: 'nao consegui ler as acoes automaticas deste projeto (' + texto.causaDoErro(e) + ')' });
  }
  if (desfeita) recusar('o dono ja desfez a entrada desta ficha');
}
let feito;
// fora do Claude Code nao ha o id da conversa: o teto passa a ser do projeto, e nao da maquina inteira
const sessao = process.env.CLAUDE_CODE_SESSION_ID || 'referencia-' + crypto.createHash('sha256').update(raiz).digest('hex').slice(0, 16);
try {
  feito = automatico.agir({
    raiz: raiz, projeto: {}, peca: 'referencia', teto: confirmada ? Infinity : TETO, sessao: sessao,
    assunto: (confirmada ? 'com o sim (' + new Date().toISOString() + '): ' : '') + rel,
    fez: 'pus a ficha ' + rel + ' em referencias.' + tipo + ' do projeto.json, para o /sworn:review comparar o trabalho com ela',
    arquivos: [{ rel: RELATIVO, lido: bytes, novo: JSON.stringify(n.config, null, 2) + '\n' }]
  });
} catch (e) {
  sair(1, { gravou: false, erro: 'nao consegui gravar ' + RELATIVO + ' (' + texto.causaDoErro(e) + ')' });
}
if (feito.motivo === 'mudou') sair(1, { gravou: false, erro: RELATIVO + ' mudou enquanto a ficha entrava; rode de novo' });
// so o teto chega aqui: a desligada, a desfeita e a repetida ja sairam acima
if (feito.motivo) recusar((process.env.CLAUDE_CODE_SESSION_ID ? 'esta conversa' : 'este projeto') + ' ja pos ' + TETO + ' fichas na referencia sozinha');
sair(0, Object.assign({ ok: true, gravou: true, arquivo: RELATIVO, referencias: n.config.referencias, linha: feito.linha }, relatorio));
