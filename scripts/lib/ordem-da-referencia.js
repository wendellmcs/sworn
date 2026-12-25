'use strict';
// D1024, etapa 5: a referencia de topo que falta (ou passou de 180 dias) vira ordem na primeira edicao grande do
// tipo, sem perguntar. O estudo custa caro: a marca no disco, gravada ANTES da ordem, deixa sair uma por tipo a cada 180 dias.
const fs = require('node:fs');
const path = require('node:path');
const config = require('./config.js');
const glob = require('./glob.js');
const { ehObjeto } = require('./texto.js');

const MARCA = 'referencia-ordem.json';
const DIAS = 180;
const DIA_MS = 86400000;
// O estudo custa buscas na web e uma ficha: a correcao de uma frase nao o paga.
// atalho: conta uma edicao por vez. limite: um trabalho grande feito so de edicoes pequenas nao recebe a ordem. trocar
// quando: a auditoria mostrar projeto trabalhado por semanas sem ela.
const LINHAS_DO_ESTUDO = 10;
const FICHA = /^(?:\.\/)?\.claude\/sworn\/referencias\/.+\.md$/i;
const TEXTO = /\.(?:md|markdown|txt)$/i;
// O texto que se le de um produto e o README, o guia; nao a licenca, o historico, a instrucao da IA, a lista de pacotes
// nem o papel de quem contribui. Licenca e historico vem com versao, idioma ou nome de licenca depois (CHANGELOG-2025.md,
// LICENSE_pt-BR.md, LICENSE-BSD-3-Clause.txt; o idioma so no fim do nome), e a lista de pacotes e .txt: license-activation.md e
// requirements-gathering.md sao texto que se le.
const NAO_E_ENTREGA = /(?:^|\/)(?:(?:changelog|licen[cs]e|history|copying)(?:[-_](?:[a-z]{2}(?:[-_][a-z]{2})?|(?:v?\d|mit|apache|bsd|isc|[al]?gpl|mpl|epl|ofl|bsl|zlib|unlicense|third|cc0|cc[-_]by)[^/]*))?(?:\.[^/]*)?|requirements[^/]*\.txt|(?:notice|claude|agents|gemini|robots|todo|contributing|code_of_conduct|security|pull_request_template|issue_template)\.[^/]*)$/i;
const PASTA_COM_PONTO = /(?:^|\/)\.[^./][^/]*\//;
// as pastas de trabalho da IA e do git nao tem entrega nenhuma; nas outras com ponto (docs/.vitepress/) ha tela e codigo
const PASTA_DE_TRABALHO = /(?:^|\/)\.(?:claude|sworn|context|agents|codex|opencode|git)\//i;

/** O tipo de entrega do arquivo, ou null quando ele nao pede referencia (teste, plano, marcha rapida, fora do projeto). */
function tipoDaEntrega(rel, projeto) {
  const roteador = require('./roteador.js');
  const caminho = glob.normalizar(rel);
  if (caminho.startsWith('../') || path.isAbsolute(caminho) || PASTA_DE_TRABALHO.test(caminho)) return null;
  if (require('./vermelho-antes.js').ehNomeDeTeste(caminho) || roteador.ehPlano(caminho)) return null;
  const marcha = require('./marcha.js').resolverMarcha(caminho, projeto);
  if (marcha === 'rapida') return null;
  if (roteador.ehTela(caminho, projeto)) return 'tela';
  if (TEXTO.test(caminho)) return NAO_E_ENTREGA.test(caminho) || PASTA_COM_PONTO.test(caminho) ? null : 'texto';
  return marcha === 'aaa' ? 'codigo' : null;
}

/** 'falta', 'velha' ou null (ha referencia em dia). So a ficha do sworn vence: um arquivo ou endereco do dono, nao. */
function estadoDaReferencia(cwd, lista, agora) {
  const declaradas = (Array.isArray(lista) ? lista : []).filter(function (r) { return typeof r === 'string' && r.trim(); });
  let velha = false;
  for (const r of declaradas) {
    const rel = glob.normalizar(r.trim());
    if (!FICHA.test(rel)) return null;
    let texto;
    try { texto = fs.readFileSync(path.join(cwd, rel), 'utf8'); } catch (e) { continue; }
    const data = (texto.match(/Estudo de (\d{4}-\d{2}-\d{2})/) || [])[1];
    // sem data que se leia, a conta da NaN: a ficha nao prova que esta em dia. A data no futuro tambem nao (um dia de
    // folga: a data e a do fuso de quem escreveu)
    const idade = agora - Date.parse(data + 'T00:00:00Z');
    if (idade >= -DIA_MS && idade <= DIAS * DIA_MS) return null;
    velha = true;
  }
  return velha ? 'velha' : 'falta';
}

/** A edicao traz LINHAS_DO_ESTUDO ou mais linhas novas (com conteudo e ausentes do texto velho). `lerDisco` da o texto de
 * antes do arquivo (string; outro valor = nao ha), e so o Write precisa dele: o Edit traz o trecho velho. A celula de
 * notebook trocada chega sem o velho: so a inserida conta. */
function mudancaGrande(entrada, lerDisco) {
  if (!ehObjeto(entrada)) return false;
  const trocas = Array.isArray(entrada.edits) ? entrada.edits.filter(ehObjeto) : [entrada];
  let novas = 0;
  for (const t of trocas) {
    const inteiro = typeof t.content === 'string';
    const novo = inteiro ? t.content : typeof t.new_string === 'string' ? t.new_string : t.edit_mode === 'insert' ? t.new_source : null;
    if (typeof novo !== 'string') continue;
    const antes = inteiro ? lerDisco() : t.old_string;
    const velhas = new Set((typeof antes === 'string' ? antes : '').split('\n').map(function (l) { return l.trim(); }));
    novas += novo.split('\n').filter(function (l) { return l.trim() && !velhas.has(l.trim()); }).length;
  }
  return novas >= LINHAS_DO_ESTUDO;
}

/** Grava a marca do tipo; false quando ele ja recebeu a ordem no prazo ou a marca nao se grava. Com trava: a outra sessao
 * do projeto que gravasse entre a leitura e a gravacao perderia a marca dela. */
function marcar(cwd, tipo, agora) {
  const pedidos = require('./pedidos.js');
  let trava;
  try {
    trava = config.paraGravarEmSworn(cwd, MARCA) + '.trava';
    if (!pedidos.travar(trava)) return false;
  } catch (e) { return false; } // sem a trava nao ha marca, e sem marca a ordem sairia em toda edicao
  try { return marcarTravado(cwd, tipo, agora); } finally { pedidos.soltar(trava); }
}

function marcarTravado(cwd, tipo, agora) {
  let bruto = '{}';
  try { bruto = fs.readFileSync(config.caminhoEmSworn(cwd, MARCA), 'utf8'); } catch (e) {
    if (e.code !== 'ENOENT') return false; // existe e nao se leu: gravar por cima apagaria a marca dos outros tipos
  }
  // torta (editada a mao: a escrita daqui e atomica) se refaz, e um tipo pode sair de novo antes do prazo; devolver false aqui calaria a ordem para sempre
  let marca = {};
  try { marca = JSON.parse(bruto); } catch (e) { marca = {}; }
  if (!ehObjeto(marca)) marca = {};
  const passou = agora - Date.parse(marca[tipo]);
  if (passou >= 0 && passou <= DIAS * DIA_MS) return false;
  marca[tipo] = new Date(agora).toISOString();
  try { require('./estado.js').gravarAtomico(config.paraGravarEmSworn(cwd, MARCA), JSON.stringify(marca) + '\n'); } catch (e) { return false; }
  return true;
}

/** A ordem de estudar a referencia do tipo de `rel` (relativo ao projeto), ou null. `"referencias": {}` = nunca usar. */
function ordemDaReferencia(cwd, projeto, rel, agora) {
  if (!ehObjeto(projeto) || !require('./automatico.js').ligada(projeto, 'referencia')) return null;
  const refs = projeto.referencias;
  if (refs !== undefined && (!ehObjeto(refs) || !Object.keys(refs).length)) return null;
  const tipo = tipoDaEntrega(rel, projeto);
  if (!tipo) return null;
  const estado = estadoDaReferencia(cwd, (refs || {})[tipo], agora);
  if (!estado || !marcar(cwd, tipo, agora)) return null;
  return { tipo: tipo, texto: [
    estado === 'velha' ? 'sworn: a referencia de topo de ' + tipo + ' deste projeto tem mais de ' + DIAS +
      ' dias, ou nao diz a data do estudo.'
      : 'sworn: falta a referencia de topo de ' + tipo + ' deste projeto.',
    'Faca nesta tarefa, sem perguntar: ' + require('./ordens.js').comoCarregar('reference') + ' e estude ate 2 produtos',
    'lideres do mesmo tipo, so por material publico. Grave a ficha, ponha-a em "referencias" ("' + tipo + '") do projeto.json com',
    'node "' + require('./ordens.js').naPastaDoSworn('scripts/referencia.js') + '" <ficha> --gravar e repita ao dono a `linha` que ele devolve. Nunca instale nem rode produto de terceiro.',
    'Sai uma vez por tipo a cada ' + DIAS + ' dias. Desligar: "automatico": { "referencia": false } no projeto.json.'
  ].join('\n') };
}

module.exports = { MARCA, DIAS, mudancaGrande, ordemDaReferencia };
