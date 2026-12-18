'use strict';
// D972 (2026-12-17): um inspetor le o arquivo uma vez e responde por todas as lentes da ronda. Aqui a resposta unica vira
// um veredito por lente, o formato que o apurar-ronda.js, o historico e as medicoes ja leem. Medido na bateria de 14
// arquivos: um Opus com todas as lentes custa cerca de 1/8 dos oito inspetores e acha os defeitos que importam.
const veredito = require('./veredito.js');

// "todas" e a revisao inteira; "codigo" e "tela" dividem a lista quando a mudanca toca nas duas familias (dois briefings)
const GRUPOS = ['todas', 'codigo', 'tela'];

/** O grupo de lentes que a resposta cobre, ou null quando ela e de uma lente so (o formato de antes). */
function grupoDe(lente) {
  const g = typeof lente === 'string' ? lente.trim().toLowerCase() : '';
  return GRUPOS.indexOf(g) === -1 ? null : g;
}

/** As lentes da lista que o grupo cobre. */
function lentesDoGrupo(grupo, lentes) {
  const deTela = new Set(veredito.LENTES_UI.map(function (l) { return l.chave; }));
  return lentes.filter(function (l) { return grupo === 'todas' || deTela.has(l) === (grupo === 'tela'); });
}

/** Separa os itens pela lente de cada um; `semLente` recebe o que nao diz uma lente conhecida. */
function porLente(itens, semLente) {
  const mapa = new Map();
  itens.forEach(function (item) {
    const ehObjeto = !!item && typeof item === 'object' && !Array.isArray(item);
    const chave = (ehObjeto && veredito.chaveDaLente(item.lente)) || semLente;
    const copia = ehObjeto ? Object.assign({}, item) : item;
    if (ehObjeto) delete copia.lente;
    if (!mapa.has(chave)) mapa.set(chave, []);
    mapa.get(chave).push(copia);
  });
  return mapa;
}

/**
 * A resposta de um grupo em um veredito por lente: [{ lente, vd }]. `lentes` = as chaves que a ronda chamou (nao vazia).
 * Nenhum achado se perde: o de lente que a ronda nao chamou ganha veredito proprio, e o sem lente conhecida vai para a
 * `correcao` (ou a primeira da lista). A comparacao com a referencia vale para todas.
 */
function dividir(vd, lentes) {
  const padrao = lentes.indexOf('correcao') === -1 ? lentes[0] : 'correcao';
  const achados = porLente(vd.achados, padrao);
  const comLacunas = Array.isArray(vd.lacunas);
  const lacunas = porLente(comLacunas ? vd.lacunas : [], padrao);
  const todas = new Set(lentes.concat(Array.from(achados.keys()), Array.from(lacunas.keys())));
  return Array.from(todas).map(function (lente) {
    const um = Object.assign({}, vd, { lente: lente, achados: achados.get(lente) || [] });
    if (comLacunas) um.lacunas = lacunas.get(lente) || [];
    return { lente: lente, vd: um };
  });
}

/**
 * A resposta unica da conferencia em uma por lente, pelos `abertos` do mapa.json ([{ id, lente }]). Devolve { erro }
 * quando falta id ou vem id que a ronda nao pediu: gravar pela metade deixaria a conferencia sem fechar.
 */
function dividirConferencia(vd, abertos) {
  // a chave e o texto do id ("1" e 1 sao o mesmo achado); o gravado leva o id do mapa, que o apurar-ronda.js compara
  const donos = new Map();
  (Array.isArray(abertos) ? abertos : []).forEach(function (a) {
    // a lente fica como o mapa a escreveu: a que este script nao conhece tambem tem de ser respondida
    if (a && typeof a === 'object') donos.set(String(a.id), { id: a.id, lente: veredito.chaveDaLente(a.lente) || String(a.lente) });
  });
  if (!donos.size) return { erro: 'o mapa.json desta ronda nao traz os achados a conferir' };
  const respondidos = vd.conferencia.map(function (c) { return String(c && c.id); });
  const faltam = Array.from(donos.keys()).filter(function (id) { return respondidos.indexOf(id) === -1; });
  if (faltam.length) return { erro: 'falta a resposta do(s) id(s) ' + faltam.join(', ') };
  const alheios = respondidos.filter(function (id) { return !donos.has(id); });
  if (alheios.length) return { erro: 'a ronda nao pediu o(s) id(s) ' + alheios.join(', ') };
  const repetidos = respondidos.filter(function (id, i) { return respondidos.indexOf(id) !== i; });
  if (repetidos.length) return { erro: 'mais de uma resposta para o(s) id(s) ' + repetidos.join(', ') };
  const lentes = new Set(Array.from(donos.values()).map(function (d) { return d.lente; }));
  return { partes: Array.from(lentes).map(function (lente) {
    return { lente: lente, vd: Object.assign({}, vd, { lente: lente,
      conferencia: vd.conferencia.filter(function (c) { return donos.get(String(c.id)).lente === lente; })
        .map(function (c) { return Object.assign({}, c, { id: donos.get(String(c.id)).id }); }) }) };
  }) };
}

module.exports = { GRUPOS, grupoDe, lentesDoGrupo, dividir, dividirConferencia };
