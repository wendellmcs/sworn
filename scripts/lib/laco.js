'use strict';
// Pendencia #87: o aviso de laco de ferramenta. Origem da ideia: affaan-m/ECC (notar o agente que repete a mesma
// chamada sem sair do lugar); so a ideia, o codigo e daqui.
// Quando avisa: a mesma ferramenta com a mesma entrada, 5 vezes sem outra chamada diferente entre elas (das que o
// sworn ve). So aviso, nunca bloqueio: esperar um processo tambem repete, e de proposito.
// O que guarda: no estado da sessao, a impressao (sha-256) da ultima chamada e quantas vezes ela veio seguida, nunca o
// texto da entrada, que pode ter segredo.
// O que mostra: o nome da ferramenta e, da entrada, so o caminho do arquivo (file_path ou notebook_path).
// Quem chama, cada chamada uma vez so: marcar-trabalho.js (a que passou), recibo-da-prova.js (o comando de shell que
// falhou), texto-de-fora.js (a web que passou) e contar-chamada.js (o MCP, o Agent e a falha das outras; #118).
// atalho: aqui qualquer ferramenta conta, mas so chega a que o hooks/hooks.json liga a um desses ganchos.
// limite: a ferramenta do harness que nao esta em nenhum matcher (TaskStop, ToolSearch...) nem conta nem zera.
// trocar quando: uma delas aparecer repetida em uso real; basta entrar no matcher do contar-chamada.js.
const { ehObjeto, causaDoErro } = require('./texto.js');

const REPETICOES = 5; // avisa na 5a, na 10a, na 15a...
const TETO_DE_AGENTES = 50; // os subagentes dividem o session_id; saem os que pararam ha mais tempo
const TETO_DO_ARQUIVO = 200;

/** O sha-256 da ferramenta com a entrada, sem depender da ordem das chaves. A `description` do shell e do
 *  Agent (antes Task) fica fora: o modelo a reescreve a cada tentativa da mesma chamada. */
function impressao(nome, entrada) {
  const ferramenta = nome.toLowerCase();
  const conta = ['bash', 'powershell', 'agent', 'task'].includes(ferramenta) ? Object.assign({}, entrada, { description: undefined }) : entrada;
  const emOrdem = JSON.stringify([ferramenta, conta], function (chave, valor) {
    if (!ehObjeto(valor)) return valor;
    return Object.fromEntries(Object.keys(valor).sort().map(function (c) { return [c, valor[c]]; }));
  });
  return require('node:crypto').createHash('sha256').update(emOrdem).digest('hex');
}

/** A lista do estado com a chamada nova do agente no fim: mais uma vez se for igual a ultima dele, 1 se nao for. */
function comAChamada(chamadas, agente, atual) {
  const lista = (Array.isArray(chamadas) ? chamadas : []).filter(ehObjeto);
  const ultima = lista.find(function (c) { return c.agente === agente; });
  const vezes = ultima && ultima.impressao === atual && Number.isInteger(ultima.vezes) ? ultima.vezes + 1 : 1;
  return lista.filter(function (c) { return c !== ultima; })
    .concat([{ agente: agente, impressao: atual, vezes: vezes }]).slice(-TETO_DE_AGENTES);
}

/** Conta a chamada no estado e devolve quantas vezes seguidas este agente ja a fez. */
function contar(e) {
  const atual = impressao(e.tool_name, e.tool_input);
  return require('./estado.js').alterar(e.session_id, function (s) {
    s.chamadasSeguidas = comAChamada(s.chamadasSeguidas, String(e.agent_id || ''), atual);
    return s;
  }).chamadasSeguidas.slice(-1)[0].vezes;
}

/** O aviso da chamada repetida, ou null. Nunca lanca: a falha vai ao stderr e o gancho que chamou segue. */
function avisar(e) {
  try {
    if (typeof e.tool_name !== 'string' || !ehObjeto(e.tool_input)) throw new Error('a chamada veio sem nome ou sem entrada');
    const vezes = contar(e);
    if (vezes % REPETICOES !== 0) return null;
    // o contador so mede o uso: a falha dele nao pode calar o aviso
    try { require('./estado.js').incrementar(e.session_id, 'laco_de_ferramenta'); } catch (err) { /* fail-open: so o contador */ }
    const { asciiEmUmaLinha } = require('./escopo.js');
    const arquivo = e.tool_input.file_path || e.tool_input.notebook_path;
    const limpo = arquivo ? asciiEmUmaLinha(arquivo) : '';
    // do caminho longo fica o fim: e la que esta o nome do arquivo
    const citado = limpo.length > TETO_DO_ARQUIVO ? '...' + limpo.slice(3 - TETO_DO_ARQUIVO) : limpo;
    return 'sworn - chamada repetida: ' + asciiEmUmaLinha(e.tool_name) + (citado ? ' em "' + citado + '"' : '') +
      ' rodou ' + vezes + ' vezes com a mesma entrada, sem outra chamada diferente que o sworn veja entre elas.\n' +
      'Leia o erro ou a saida inteira da ultima vez e mude de caminho, em vez de repetir. Se a repeticao e de ' +
      'proposito (esperar um processo, por exemplo), siga: isto e so um aviso.';
  } catch (err) {
    process.stderr.write('sworn: a chamada repetida nao foi conferida (' +
      require('./escopo.js').asciiEmUmaLinha(causaDoErro(err)) + ').\n');
    return null;
  }
}

module.exports = { avisar, impressao };
