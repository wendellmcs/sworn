'use strict';
// O modelo do inspetor da revisao cega e o da sessao. D972: o inspetor roda sempre no modelo do agents/inspector.md, em
// toda ronda e com qualquer sessao. A medicao de 14 arquivos (um inspetor com todas as lentes) deu ao Opus em effort low
// 25 dos 38 achados P0/P1 conhecidos, e ao Sonnet 17 a 20; antes, o degrau mudava com a sessao e com a ronda (D808, D829).
const fs = require('node:fs');
const { apelidoDoId } = require('./efetivo.js');

// so o fim da transcricao interessa (o modelo que respondeu por ultimo): ler o arquivo inteiro custaria na conversa longa
const CAUDA = 512 * 1024;

function cauda(arquivo) {
  const fd = fs.openSync(arquivo, 'r');
  try {
    const tamanho = fs.fstatSync(fd).size;
    const n = Math.min(tamanho, CAUDA);
    const buf = Buffer.alloc(n);
    fs.readSync(fd, buf, 0, n, tamanho - n);
    return buf.toString('utf8');
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * O apelido do modelo que respondeu por ultimo na transcricao da sessao, ou '' quando nao se sabe (sem arquivo, sem
 * resposta, o id sem apelido conhecido). A 1a linha da cauda pode vir cortada: o JSON que nao fecha fica de fora.
 */
function modeloDaSessao(transcricao) {
  let texto;
  try {
    texto = cauda(transcricao);
  } catch (e) {
    return '';
  }
  const linhas = texto.split('\n');
  for (let i = linhas.length - 1; i >= 0; i--) {
    if (linhas[i].indexOf('"assistant"') === -1) continue;
    let r;
    try { r = JSON.parse(linhas[i]); } catch (e) { continue; }
    const modelo = r && r.type === 'assistant' && r.message ? r.message.model : null;
    // `<synthetic>` e a resposta que o proprio Claude Code escreve, nao um modelo
    if (typeof modelo !== 'string' || !modelo || modelo === '<synthetic>') continue;
    return apelidoDoId(modelo);
  }
  return '';
}

/**
 * O modelo que o despacho do inspetor deve levar, ou null para deixar como veio. So o pedido que nomeia outro modelo
 * conhecido, ou `inherit` (o da sessao), volta ao do agente; sem pedido a definicao do agente ja vale, e o id sem
 * apelido (o modelo de outro harness) fica como veio.
 */
function modeloDoInspetor(pedido, doAgente) {
  const p = String(pedido || '');
  if (!p || !doAgente) return null;
  const apelido = p.toLowerCase() === 'inherit' ? 'inherit' : apelidoDoId(p);
  return !apelido || apelido === doAgente ? null : doAgente;
}

module.exports = { modeloDaSessao, modeloDoInspetor };
