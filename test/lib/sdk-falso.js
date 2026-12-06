'use strict';
// O SDK falso do painel, fase 4: faz o papel do Claude Agent SDK (as formas das mensagens sao as que a sonda P0 gravou
// com o SDK 0.3.337). Usado pelo test/painel-sessoes.test.js (as sessoes) e pelo test/painel.test.js (as rotas).
//
// Cada query guarda as opcoes, le a entrada (o fluxo de mensagens do dono) e devolve um fluxo que o teste alimenta com
// `emitir` e encerra com `terminar` (so o primeiro fim vale). O abort, antes ou depois do query, encerra o fluxo com o
// erro de abort, como o SDK. O fluxo tem um consumidor so, como o do SDK. O `interrupt` nao faz nada: devolve vazio.
// `o.lancar`: o texto do erro que o query lanca na hora. A entrada que falha fica em `erroDaEntrada`.
function sdkFalso(o) {
  const op = o || {};
  const consultas = [];
  return {
    consultas,
    query(pedido) {
      if (op.lancar) throw new Error(op.lancar);
      const s = { options: pedido.options, recebidas: [], fila: [], acorda: null, fim: false, erro: null, abortado: false,
        entradaFechou: false, erroDaEntrada: null };
      (async function () {
        for await (const m of pedido.prompt) s.recebidas.push(m.message.content);
        s.entradaFechou = true;
      })().catch(function (e) { s.erroDaEntrada = e; });
      function acordar() { if (s.acorda) { const a = s.acorda; s.acorda = null; a(); } }
      s.emitir = function (m) { s.fila.push(m); acordar(); };
      s.terminar = function (erro) {
        if (s.fim) return;
        s.fim = true;
        s.erro = erro || null;
        acordar();
      };
      function abortar() {
        s.abortado = true;
        s.terminar(Object.assign(new Error('Claude Code process aborted by user'), { name: 'AbortError' }));
      }
      const sinal = pedido.options.abortController.signal;
      if (sinal.aborted) abortar();
      else sinal.addEventListener('abort', abortar, { once: true });
      consultas.push(s);
      return {
        [Symbol.asyncIterator]: async function* () {
          while (true) {
            while (s.fila.length) yield s.fila.shift();
            if (s.fim) { if (s.erro) throw s.erro; return; }
            await new Promise(function (r) { s.acorda = r; });
          }
        },
        interrupt: async function () { return {}; },
      };
    },
  };
}

module.exports = { sdkFalso };
