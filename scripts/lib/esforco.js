'use strict';
// D1023 (pendencia #53): fora do Claude Code o inspetor da revisao cega roda um nivel de esforco acima do da sessao. O
// `effort: low` do agents/inspector.md foi medido so no Opus (D972), e noutro modelo ele rebaixaria a revisao.
const fs = require('node:fs');
const path = require('node:path');
const texto = require('./texto.js');

// O `ultra` do Codex fica fora: nele o modelo delega sozinho, e a sessao em ultra ja esta no topo.
const ORDEM = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];

/** O proximo nivel acima de `atual` entre os que o modelo tem; null no topo, ou com o nivel atual desconhecido. */
function esforcoAcima(atual, niveis) {
  const i = ORDEM.indexOf(atual);
  return i === -1 ? null : ORDEM.slice(i + 1).find((n) => niveis.includes(n)) || null;
}

/** O ultimo `turn_context` da transcricao do Codex ({ model, effort }), ou null. */
function ultimoTurno(transcricao) {
  let linhas;
  // O arquivo inteiro: num turno longo, a linha do turno fica longe do fim.
  try { linhas = fs.readFileSync(transcricao, 'utf8').split('\n'); } catch (e) { return null; }
  for (let i = linhas.length - 1; i >= 0; i -= 1) {
    if (!linhas[i].includes('"turn_context"')) continue;
    let r;
    try { r = JSON.parse(linhas[i]); } catch (e) { continue; }
    if (r && r.type === 'turn_context' && r.payload) return r.payload;
  }
  return null;
}

/** O modelo no catalogo que o Codex guarda (models_cache.json): { padrao, niveis }, ou null. */
function modeloNoCodex(slug, casa) {
  try {
    const arq = path.join(process.env.CODEX_HOME || path.join(casa, '.codex'), 'models_cache.json');
    const m = JSON.parse(texto.semBom(fs.readFileSync(arq, 'utf8'))).models.find((x) => x.slug === slug);
    return { padrao: m.default_reasoning_level, niveis: m.supported_reasoning_levels.map((n) => n.effort) };
  } catch (e) { return null; }
}

/**
 * O nivel que o despacho do inspetor leva no Codex, ou null para deixar como veio. Nivel que o modelo nao aceita faz o
 * despacho falhar: o modelo fora do catalogo so sobe ate high, e so se for da OpenAI (`gpt-`).
 */
function esforcoNoCodex(transcricao, modeloPedido, casa) {
  const turno = ultimoTurno(transcricao);
  if (!turno) return null;
  const slug = String(modeloPedido || turno.model || '');
  const modelo = modeloNoCodex(slug, casa) || { niveis: slug.startsWith('gpt-') ? ['low', 'medium', 'high'] : [] };
  return esforcoAcima(turno.effort || modelo.padrao, modelo.niveis);
}

module.exports = { esforcoAcima, esforcoNoCodex };
