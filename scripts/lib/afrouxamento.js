'use strict';
// #88: o aviso da abertura do que o projeto.json afrouxa, para quem clona um repositorio que ja vem com protecao
// desligada. So mostra: nao liga, nao desliga e nao pergunta.
// Origem: affaan-m/ECC - ideia: mostrar o que a configuracao vinda do repositorio desliga, em vez de obedecer calado.
// "Visto" e uma marca (sha256) por item que afrouxa, num arquivo por projeto em <config>/sworn/, fora do repositorio.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const projetoLib = require('./projeto.js');

// As chaves de projeto.CHAVES_LIGA_DESLIGA que, em false, tiram um portao ou o aviso do commit.
// atalho: lista escrita a mao. limite: o portao novo de nome "portao..." o teste cobra; outro nome nao entra sozinho. trocar quando: nascer um portao de outro nome.
const PORTOES = ['portaoCommit', 'segredoNoCommit', 'avisoNoCommit', 'portaoRevisao', 'revisaoConjunto', 'portaoReferencia',
  'portaoManual', 'portaoAdvisor', 'portaoDecisao', 'portaoHandoff', 'vermelhoAntes'];

// acima disto as marcas mais velhas saem do arquivo, e o item delas avisa de novo
const TETO_DE_VISTOS = 500;
// #117: a linha da abertura mostra ate 8 nomes; o que nao coube nao conta como visto e sai na abertura seguinte
const TETO_DE_NOMES = 8;

function sha(texto) { return crypto.createHash('sha256').update(texto).digest('hex'); }

/** O item de `comandosLiberados` ou `dispensas` que hoje dispensa algum portao; o vencido e o torto nao dispensam. */
function emVigor(chave, item, dia) {
  return projetoLib.PORTOES_DISPENSAVEIS.some(function (portao) {
    return projetoLib.padroesEmVigor({ [chave]: [item] }, portao, dia).length > 0;
  });
}

/**
 * O que o projeto JA CARREGADO (com o perfil aplicado) afrouxa no `dia`: `nomes`, so de lista fixa (nenhum valor do
 * arquivo vai para o texto do gancho), e `itens`, um por coisa que afrouxa, cada um com a `marca` do nome e do valor.
 */
function levantar(projeto, dia) {
  const itens = [];
  if (projeto) {
    const leve = projeto.perfil === 'leve';
    // o que o perfil leve ja desliga sai pelo nome do perfil, uma vez
    const doPerfil = leve ? projetoLib.PERFIS.leve : { travas: {} };
    if (leve) itens.push(['perfil (leve)', '']);
    const travas = projetoLib.travasDe(projeto);
    for (const t of projetoLib.TRAVAS) {
      if (travas[t] === false && doPerfil.travas[t] !== false) itens.push(['travas.' + t, '']);
    }
    for (const chave of PORTOES) {
      if (projeto[chave] === false && doPerfil[chave] !== false) itens.push([chave, '']);
    }
    if (projeto.marchaPadrao === 'rapida') itens.push(['marchaPadrao (rapida)', '']);
    // todo caminho posto na marcha rapida sai dos portoes que ela dispensa: cada padrao e um item
    const rapida = projeto.marchas && projeto.marchas.rapida;
    for (const padrao of Array.isArray(rapida) ? rapida : []) {
      if (typeof padrao === 'string' && padrao) itens.push(['marchas.rapida', padrao]);
    }
    for (const chave of ['comandosLiberados', 'dispensas']) {
      for (const item of Array.isArray(projeto[chave]) ? projeto[chave] : []) {
        if (emVigor(chave, item, dia)) itens.push([chave, JSON.stringify(item)]);
      }
    }
  }
  itens.sort();
  return {
    nomes: Array.from(new Set(itens.map(function (i) { return i[0]; }))),
    itens: itens.map(function (i) { return { nome: i[0], marca: sha(JSON.stringify(i)) }; })
  };
}

/** Onde fica o que ja se viu do projeto em `raiz`: um arquivo por projeto, sem trava entre sessoes. */
function arquivoDoVisto(raiz, env) {
  const config = path.dirname(require('./gasto.js').pastaDosProjetos(env));
  return path.join(config, 'sworn', 'afrouxamento-visto', sha(require('./prova-no-fecho.js').normal(raiz)));
}

/**
 * A linha da abertura, so com o que esta maquina ainda nao viu neste projeto, ou '' (nada afrouxa, ou tudo ja foi
 * mostrado: o item que sai e volta igual nao avisa de novo). Marca como visto. Sem conseguir ler ou gravar as marcas, a
 * linha sai (e volta na proxima abertura): nunca cala por falha. `semMarcar` (o compact e o resume, a mesma conversa):
 * mostra e nao marca, porque a trava 5 le o visto como "o dono ja soube desta liberacao" (#103).
 */
function aviso(raiz, projeto, dia, env, semMarcar) {
  const r = levantar(projeto, dia);
  if (!r.itens.length) return '';
  let arquivo = null;
  let vistos = [];
  try {
    arquivo = arquivoDoVisto(raiz, env);
    vistos = fs.readFileSync(arquivo, 'utf8').split('\n').filter(Boolean);
  } catch (e) { /* fail-closed: sem as marcas legiveis, nada conta como visto */ }
  const novos = r.itens.filter(function (i) { return vistos.indexOf(i.marca) === -1; });
  if (!novos.length) return '';
  // as travas na frente: no fim da ordem alfabetica, o clone as esconderia atras de nomes menores
  const nomes = Array.from(new Set(novos.map(function (i) { return i.nome; })));
  const mostrados = nomes.length <= TETO_DE_NOMES ? nomes : nomes.slice().sort(function (a, b) {
    return b.startsWith('travas.') - a.startsWith('travas.');
  }).slice(0, TETO_DE_NOMES);
  const resto = nomes.length - mostrados.length;
  let marcado = false;
  if (!semMarcar) try {
    fs.mkdirSync(path.dirname(arquivo), { recursive: true });
    const marcas = vistos.concat(novos.filter(function (i) { return mostrados.indexOf(i.nome) !== -1; })
      .map(function (i) { return i.marca; })).slice(-TETO_DE_VISTOS);
    require('./compactacao.js').gravarInteiro(arquivo, marcas.join('\n') + '\n');
    marcado = true;
  } catch (e) { /* fail-closed: sem gravar, o aviso sai do mesmo jeito e volta na proxima abertura */ }
  return 'sworn: .claude/sworn/projeto.json afrouxa protecoes que esta maquina ainda nao tinha visto: ' + mostrados.join(', ') +
    (resto ? ' (e mais ' + resto + (marcado ? ', na proxima abertura)' : ', no projeto.json)') : '') + '. Diga ao dono quais sao e pergunte se foi ele quem desligou; se nao foi, a chave sai do projeto.json com o sim dele.';
}

module.exports = { PORTOES, TETO_DE_VISTOS, levantar, arquivoDoVisto, aviso };
