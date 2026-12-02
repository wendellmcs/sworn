#!/usr/bin/env node
'use strict';
const io = require('./lib/io.js');
const config = require('./lib/config.js');
const enxuto = require('./lib/enxuto.js');
const fora = require('./lib/texto-de-fora.js');
const estado = require('./lib/estado.js');
const guias = require('./lib/guias-modelo.js');
const path = require('node:path');

/**
 * Plano 090 Tarefa 3, ultimo subitem (0.9.0): o contexto da abertura e so da conversa principal e nao chega ao
 * subagente; o bloco "menos codigo" vai a ele pelo SubagentStart, no formato da doc (hookSpecificOutput com
 * additionalContext; stdout puro a doc nao garante). Os agentes que so leem ficam de fora. Entrada torta falha
 * aberto: injeta, como no ponytail, de onde veio a ideia.
 * R1 (D939): a linha do texto de fora (lib/texto-de-fora.js) vai a todo subagente, os que so leem tambem: e o
 * subagente que le a pagina, o repositorio clonado e o arquivo de terceiro, onde o gancho do WebFetch nao chega.
 */
const SO_LEEM = ['sworn:inspector', 'sworn:dedupe-judge', 'sworn:refuter', 'sworn:reader', 'Explore', 'Plan'];
const RAIZ_DO_PLUGIN = path.join(__dirname, '..');

/**
 * D945/D946: o guia do modelo que o portao-juiz.js guardou para este tipo de agente (no Claude Code, em todo modo: o
 * guia fora do pedido nao pesa no contexto da conversa principal), com a frase final de sempre; '' sem guia guardado, sem a sessao ou com a familia que nao se conhece.
 */
function guiaGuardado(e) {
  try {
    if (typeof e.session_id !== 'string' || !e.session_id || typeof e.agent_type !== 'string') return '';
    const familia = (estado.ler(e.session_id).guiaDoSubagente || {})[e.agent_type];
    const guia = typeof familia === 'string' ? guias.bloco(RAIZ_DO_PLUGIN, familia) : '';
    return guia ? guias.comGuia('', guia) : '';
  } catch (err) { return ''; } // fail-open: o subagente abre sem o guia
}

io.blindar(function () {
  io.lerEntrada(function (e) {
    const partes = [fora.LINHA_DO_SUBAGENTE];
    if (SO_LEEM.indexOf(e.agent_type) === -1) {
      const cwd = config.raizDoProjeto(typeof e.cwd === 'string' ? e.cwd : process.cwd());
      const bloco = enxuto.bloco(config.carregarProjeto(cwd));
      if (bloco) partes.push(bloco);
    }
    const guia = guiaGuardado(e);
    if (guia) partes.push(guia);
    const contexto = partes.join('\n\n');
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SubagentStart', additionalContext: contexto } }));
  });
});
