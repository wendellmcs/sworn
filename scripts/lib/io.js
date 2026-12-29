'use strict';

/** O cache de codigo compilado do Node: cada gancho e um processo novo, que recompilava todos os modulos. O cache e codigo que
 *  roda dentro da trava: so vale numa pasta desta conta em que ninguem mais escreve (no /tmp do Linux, outra conta poderia
 *  deixar a dela pronta). O Windows nao diz o dono: la, so a pasta temporaria da conta (LOCALAPPDATA), nunca um TEMP que pode
 *  ser de todos. Sem a pasta, o gancho segue sem cache. */
function ligarCache() {
  const m = require('node:module');
  if (!m.enableCompileCache || process.env.NODE_COMPILE_CACHE || process.env.NODE_DISABLE_COMPILE_CACHE) return;
  const fs = require('node:fs');
  const path = require('node:path');
  const conta = process.getuid ? process.getuid() : null;
  if (conta === null && !process.env.LOCALAPPDATA) return;
  const pasta = conta === null ? path.join(process.env.LOCALAPPDATA, 'Temp', 'sworn-compilado')
    : path.join(require('node:os').tmpdir(), 'sworn-compilado-' + conta);
  try { fs.mkdirSync(pasta, { mode: 0o700 }); } catch (e) { if (e.code !== 'EEXIST') return; }
  const st = fs.lstatSync(pasta);
  if (!st.isDirectory() || (conta !== null && (st.uid !== conta || (st.mode & 0o022) !== 0))) return;
  m.enableCompileCache(pasta);
}
try { ligarCache(); } catch (e) { /* o cache so acelera: sem ele o gancho roda igual */ }

// A5-63: calculado no carregamento, para o tratador de falha (liberarPorFalha) nao chamar nada que possa lancar.
const TEXTO_JS = require('path').join(__dirname, 'texto.js');

// F3a (D828): varios ganchos num processo so (portao-shell.js, depois-do-shell.js). No modo embutido o gancho le a
// entrada guardada, e a decisao (permitir, negar, bloquear) fica registrada em vez de ir ao stdout com process.exit;
// a PARADA desenrola o gancho ate o rodarJuntos. Fora dele, nada muda: cada gancho segue rodando sozinho.
let embutido = null;
const PARADA = { swornParada: true };

// H6a2 (D892): o que o gancho pede para rodar antes da saida (a abertura solta o stdout que juntou), na decisao e na
// falha. Roda uma vez: a lista se esvazia antes de chamar, e o que lanca nao impede os outros nem a saida.
let antes = [];
function antesDeSair(fn) { if (typeof fn === 'function') antes.push(fn); }
function rodarAntes() {
  const fila = antes;
  antes = [];
  for (const fn of fila) { try { fn(); } catch (e) { /* a saida segue */ } }
}

/** Escreve a decisao e sai; no modo embutido, so a registra. */
function sair(saida) {
  rodarAntes();
  if (embutido) {
    // a 1a decisao vale, como o process.exit do gancho sozinho: um catch do gancho que engula a PARADA nao a troca
    if (!embutido.decidiu) { embutido.saida = saida || null; embutido.decidiu = true; }
    throw PARADA;
  }
  if (saida) process.stdout.write(JSON.stringify(saida));
  process.exit(0);
}

/** #84: o que ha de errado no pedido que se leu (tool_input ou um dos `campos` dele com o tipo errado), ou ''. */
function defeitoDoPedido(e, campos) {
  if (e.tool_input === undefined) return '';
  // tardio: o texto.js quebrado nao pode impedir o io.js de carregar (A5-63)
  const { ehObjeto } = require('./texto.js');
  if (!ehObjeto(e.tool_input)) return 'o tool_input da chamada nao e um objeto';
  const torto = (campos || []).find(function (c) {
    return e.tool_input[c] !== undefined && typeof e.tool_input[c] !== 'string';
  });
  return torto ? 'o campo ' + torto + ' da chamada nao e texto' : '';
}

/** #84: o motivo da negacao. Nunca leva o conteudo da entrada. */
function motivoIlegivel(oQue) {
  return 'sworn: chamada barrada: ' + oQue + ', e sem ler o pedido o portao nao confere nada. ' +
    'Repita a chamada com o pedido inteiro e o campo em texto; se barrar de novo, avise o dono: ' +
    'o programa que chama o sworn mandou o pedido torto.';
}

/**
 * #84: travas.destrutivo === false no projeto.json de `cwd` (sem cwd em texto, a pasta do processo).
 * fail-closed: o que nao se le conta como ligada.
 * limite: sem entrada, so a pasta do processo diz o projeto; e no portao-shell.js a trava desligada libera a chamada
 * ilegivel tambem para os portoes que vao junto (estilo, commit).
 */
function destrutivoDesligado(cwd) {
  try {
    const config = require('./config.js');
    const projeto = config.carregarProjeto(config.raizDoProjeto(typeof cwd === 'string' && cwd ? cwd : process.cwd()));
    return require('./projeto.js').travasDe(projeto).destrutivo === false;
  } catch (e) { return false; } // fail-closed: a trava segue ligada
}

/** #84: o `ilegivel` dos portoes de PreToolUse que protegem. `peloDestrutivo`: a trava 5 desligada libera. */
function negarIlegivel(peloDestrutivo) {
  return function (oQue, cwd) {
    if (peloDestrutivo && destrutivoDesligado(cwd)) return permitir();
    return negarFerramenta(motivoIlegivel(oQue));
  };
}

/**
 * Le o JSON que o Claude Code entrega no stdin do hook.
 * Entrada vazia ou invalida vira objeto vazio (fail-open): o gancho decide sozinho o que fazer,
 * e nunca estoura por causa da entrada.
 * #84: o portao que protege passa `opcoes.ilegivel(oQue, cwd)`, chamado no lugar do callback (fail-closed) quando a
 * entrada vem vazia, nao e JSON, nao e objeto, ou o tool_input ou um dos `opcoes.campos` dele vem com o tipo errado.
 * limite: o stdin que nunca fecha segue ate o prazo do gancho, e o Claude Code deixa a chamada passar.
 */
function lerEntrada(callback, opcoes) {
  const ilegivel = opcoes && opcoes.ilegivel;
  const entregar = function (entrada) {
    const defeito = ilegivel ? defeitoDoPedido(entrada, opcoes.campos) : '';
    if (defeito) return ilegivel(defeito, entrada.cwd);
    return callback(entrada);
  };
  if (embutido) { entregar(embutido.entrada); return; }
  let bruto = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', function (pedaco) { bruto += pedaco; });
  process.stdin.on('end', function () {
    let entrada = {};
    let defeito = bruto.trim() === '' ? 'a entrada do gancho veio vazia' : '';
    try {
      if (!defeito) entrada = JSON.parse(bruto);
    } catch (e) {
      defeito = 'a entrada do gancho nao e um JSON inteiro';
    }
    if (ilegivel) {
      if (!defeito && !require('./texto.js').ehObjeto(entrada)) defeito = 'a entrada do gancho nao e um objeto JSON';
      if (defeito) return ilegivel(defeito);
    }
    if (entrada === null || typeof entrada !== 'object') entrada = {};
    entregar(entrada);
  });
}

/** Sai sem opiniao. `extra` permite anexar systemMessage sem tomar decisao. */
function permitir(extra) {
  sair(extra);
}

/** PreToolUse: nega a chamada de ferramenta. O motivo chega ao Claude. */
function negarFerramenta(motivo) {
  sair({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: motivo
    }
  });
}

/** Stop: impede o fecho do turno. `aviso` vai para o usuario, nao para o Claude. */
function bloquearFecho(motivo, aviso) {
  const saida = { decision: 'block', reason: motivo };
  if (aviso) saida.systemMessage = aviso;
  sair(saida);
}

/**
 * UserPromptSubmit (plano 084; forma curta da 0.11.0, D587): para o turno antes do Claude. O Claude Code mostra
 * "Operation stopped by hook: " + `motivo` so ao usuario, sem repetir o prompt, e o prompt fica no registro do chat
 * como mensagem do usuario (sonda da D587 com a claude.exe 2.1.306, custo zero). A forma `decision: block` de antes
 * repetia o prompt inteiro depois de "Original prompt:".
 */
function segurarMensagem(motivo) {
  sair({ continue: false, stopReason: motivo });
}

/**
 * Corpo comum da recuperacao: mesma mensagem, mesma saida, para o caminho
 * sincrono (catch) e o caminho assincrono (uncaughtException). Existe para
 * nao duplicar o bloco entre os dois pontos de captura de blindar().
 */
function liberarPorFalha(e) {
  rodarAntes();
  // A5-27/A5-29 (D735): o valor lancado pode nao ser Error (texto, null); o causaDoErro cobre os dois. Quebra final.
  // O tratador de falha nao pode falhar: objeto sem prototipo faz o String() lancar.
  let causa;
  // A5-63: a reserva tambem cobre o texto.js que nao carrega; diz as duas causas e o passo. A5-76: curta, para uma
  // linha de stderr. s266 (R2): diz o que o texto.js faz e o passo se o comando der erro.
  try {
    causa = require('./texto.js').causaDoErro(e);
  } catch (x) {
    // A5-82: sem o jargao "valor lancado" e sem o "ou ... ou"; duas frases, a causa e o passo
    causa = 'nao deu para ler o erro: o erro nao vira texto ou o texto.js do plugin, que o converte, nao carregou. ' +
      'Se node "' + TEXTO_JS + '" der erro, reinstale o plugin';
  }
  process.stderr.write('sworn: portao falhou e liberou por seguranca: ' + causa + '\n');
  // F3a: no modo embutido, o gancho que falha libera sem opiniao e os outros do mesmo processo seguem rodando.
  if (embutido) { if (!embutido.decidiu) { embutido.saida = null; embutido.decidiu = true; } return; }
  process.exit(0);
}

/**
 * R6: portao que falha, libera. Excecao vira exit 0, com uma linha da causa em stderr (liberarPorFalha).
 * stderr em exit 0 vai so para o log de debug e o Claude nunca ve. (A5-28)
 * Cobre tanto a excecao sincrona (try/catch em volta de fn()) quanto a
 * excecao lancada dentro de um callback assincrono que fn() registra:
 * por exemplo, dentro do callback de lerEntrada, que roda no evento 'end'
 * do stdin, depois que este try/catch ja saiu de escopo. Sem o
 * uncaughtException, esse caminho vazava com exit 1, violando o R6.
 * No modo embutido (rodarJuntos) a excecao libera so o gancho que falhou, sem sair do processo, e a PARADA (a decisao
 * ja registrada) nao conta como falha.
 */
function blindar(fn) {
  if (!embutido) process.on('uncaughtException', liberarPorFalha);
  try {
    fn();
  } catch (e) {
    if (e === PARADA) return;
    liberarPorFalha(e);
  }
}

/**
 * F3a (D828): roda os ganchos `scripts` (caminhos absolutos) um depois do outro, no mesmo processo, todos com a mesma
 * `entrada` (uma copia para cada um, como quando o Claude Code os roda em paralelo), e devolve a saida de cada um
 * (null = sem opiniao). Cada gancho e um script que roda no require: este processo carrega cada um uma vez so.
 * P4.1 (D1001): `parar(saida)` verdadeiro encerra a fila ali. A saida do processo so se escreve no fim, e um gancho lento
 * depois de uma negacao a segurava ate o prazo do Claude Code, que sem ela deixava a chamada passar.
 */
function rodarJuntos(entrada, scripts, parar) {
  const saidas = [];
  for (const script of scripts) {
    embutido = { entrada: JSON.parse(JSON.stringify(entrada || {})), saida: null, decidiu: false };
    try {
      require(script);
    } catch (e) {
      if (e !== PARADA) liberarPorFalha(e);
    }
    rodarAntes();
    const saida = embutido.saida;
    embutido = null;
    saidas.push(saida);
    if (parar && parar(saida)) break;
  }
  return saidas;
}

/** A saida nega a chamada de ferramenta (PreToolUse). */
function nega(saida) {
  return Boolean(saida && saida.hookSpecificOutput && saida.hookSpecificOutput.permissionDecision === 'deny');
}

/**
 * F3a: junta as saidas de varios ganchos do mesmo evento numa so, como o Claude Code junta as de ganchos paralelos: a
 * primeira negacao (`permissionDecision: deny`) volta sozinha; sem negacao, havendo um `decision: block`, a saida
 * bloqueia com os motivos de todos os bloqueios somados; `systemMessage` e `additionalContext` se somam; o
 * `updatedInput` e o `updatedToolOutput` (H6a) sao os do primeiro que os traz. Outros campos (nenhum dos ganchos
 * juntados os usa) nao passam. Sem nada a dizer, null.
 */
function juntarSaidas(saidas, evento) {
  const validas = saidas.filter(function (s) { return s && typeof s === 'object'; });
  const negacao = validas.find(nega);
  if (negacao) return negacao;
  const junta = {};
  const somar = function (alvo, chave, valor) {
    if (typeof valor !== 'string' || !valor) return;
    alvo[chave] = alvo[chave] ? alvo[chave] + '\n\n' + valor : valor;
  };
  const especifico = {};
  for (const s of validas) {
    if (s.decision === 'block') {
      junta.decision = 'block';
      somar(junta, 'reason', s.reason);
    }
    somar(junta, 'systemMessage', s.systemMessage);
    const h = s.hookSpecificOutput || {};
    somar(especifico, 'additionalContext', h.additionalContext);
    if (h.updatedInput && !especifico.updatedInput) especifico.updatedInput = h.updatedInput;
    // H6a (D891): a saida enxuta do recibo-da-prova.js (PostToolUse); um gancho so a troca
    if (h.updatedToolOutput && !especifico.updatedToolOutput) especifico.updatedToolOutput = h.updatedToolOutput;
  }
  if (Object.keys(especifico).length) junta.hookSpecificOutput = Object.assign({ hookEventName: evento }, especifico);
  return Object.keys(junta).length ? junta : null;
}

/** F3a: o gancho esta rodando dentro do rodarJuntos (para o que so roda como processo principal saber que e a vez). */
function embutidoAtivo() {
  return embutido !== null;
}

module.exports = { lerEntrada, permitir, negarFerramenta, bloquearFecho, segurarMensagem, blindar, rodarJuntos,
  nega, juntarSaidas, embutidoAtivo, antesDeSair, motivoIlegivel, destrutivoDesligado, negarIlegivel };
