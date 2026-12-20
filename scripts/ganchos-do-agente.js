#!/usr/bin/env node
'use strict';
const path = require('node:path');
const io = require('./lib/io.js');

// P4.1 (D1001): os ganchos do despacho e do subagente num processo so, por evento, no molde do portao-shell.js. Antes eram
// tres processos no PreToolUse do Agent, dois na abertura, dois no SubagentHandback e tres no fim do subagente.
// A ordem vale: no despacho, a 1a negacao encerra a fila. O portao-apelido.js, que avisa uma vez por sessao, vem por
// ultimo: o despacho negado nao gasta o aviso dele. O gravar-veredito.js so age no inspetor e no refutador; o
// conferir-entrega.js, so no SubagentStop.
const FIM = ['gravar-veredito.js', 'escalar.js', 'conferir-entrega.js'];
const GANCHOS = new Map([
  ['PreToolUse', ['portao-agente.js', 'portao-juiz.js', 'portao-apelido.js']],
  ['SubagentStart', ['abrir-subagente.js', 'escalar.js']],
  ['PostToolUse', FIM],
  ['SubagentStop', FIM]
]);

io.blindar(function () {
  io.lerEntrada(function (entrada) {
    const evento = entrada.hook_event_name;
    const scripts = (GANCHOS.get(evento) || []).map(function (g) { return path.join(__dirname, g); });
    io.permitir(io.juntarSaidas(io.rodarJuntos(entrada, scripts, io.nega), evento));
  });
});
