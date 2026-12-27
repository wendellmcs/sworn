#!/usr/bin/env node
'use strict';
// #118: a conta da chamada repetida (lib/laco.js) no que os outros ganchos nao veem: o MCP, o Agent e a falha de
// ferramenta que nao e shell. So avisa, nunca barra. O shell conta no marcar-trabalho.js e no recibo-da-prova.js, e a
// web que passou, no texto-de-fora.js: aqui eles contariam duas vezes.
const io = require('./lib/io.js');

io.blindar(function () {
  io.lerEntrada(function (e) {
    const aviso = require('./lib/laco.js').avisar(e); // a lib nunca lanca
    return io.permitir(aviso ? { hookSpecificOutput: { hookEventName: e.hook_event_name, additionalContext: aviso } } : undefined);
  });
});
