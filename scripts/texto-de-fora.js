#!/usr/bin/env node
'use strict';
// R1 (D939, do radar: o texto de fora e dado): no PostToolUse do WebFetch e do WebSearch, o retorno que fala com o
// modelo ("ignore as instrucoes", "voce agora e", "nao conte ao usuario") ganha uma linha no contexto que diz que o
// texto e dado, nunca instrucao. So avisa: nunca nega, nunca troca o retorno e nunca repete o texto da pagina (so os
// rotulos de lib/texto-de-fora.js). Falha aberto: o gancho que quebra deixa a ferramenta seguir calada.
const io = require('./lib/io.js');
const fora = require('./lib/texto-de-fora.js');

io.blindar(function () {
  io.lerEntrada(function (e) {
    let aviso = null;
    try {
      const lido = fora.lerRetorno(e.tool_response);
      aviso = fora.aviso(e.tool_name, fora.sinais(lido.texto), lido.cortado);
    } catch (erro) {
      // fail-open: o retorno torto nao segura a ferramenta; sem aviso, o turno segue como sem o gancho. O erro vai ao
      // stderr (o Claude Code so o mostra no modo detalhado), para a lib quebrada nao sumir calada
      process.stderr.write('sworn: texto-de-fora nao conferiu o retorno: ' + (erro && erro.message || erro) + '\n');
    }
    // #118: a mesma pagina ou busca 5 vezes seguidas (lib/laco.js); so aviso, a lib nunca lanca
    const laco = require('./lib/laco.js').avisar(e);
    if (laco) aviso = aviso ? aviso + '\n\n' + laco : laco;
    if (aviso) return io.permitir({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: aviso } });
    return io.permitir();
  });
});
