#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
require('./lib/busca-do-programa.js').protegerBusca(); // #25 (D964): o Windows nao procura o programa na pasta atual
const harnessLib = require('./lib/harness.js');
const agentesLib = require('./lib/agentes.js');
const advisorLib = require('./lib/advisor.js');
const estado = require('./lib/estado.js');
const transcricoes = require('./lib/transcricoes.js');
const texto = require('./lib/texto.js');
const config = require('./lib/config.js');
const { esforcoNoCodex } = require('./lib/esforco.js');
const { linkLevaParaFora } = require('./lib/caminho.js');

/**
 * Pedido 6 (D752): `node ponte.js <harness> <script>` e o gancho que o instalador grava no Codex e no plugin do OpenCode (os
 * outros harnesses sairam na D1025). Le a entrada do harness, leva ao formato do Claude Code (lib/harness.js), roda
 * o portao de hoje sem mudar, com a mesma entrada que ele receberia do Claude Code, e devolve a saida na forma do
 * harness. O matcher e o evento de cada portao vem do hooks/hooks.json (fonte unica): o Claude Code segue lendo o
 * mesmo arquivo, sem a ponte no caminho. Falha da ponte libera (R6, pelo io.blindar), menos
 * a entrada que nao se le nos portoes que protegem (PROTEGEM, #84): essa nega.
 *
 * O que o OpenCode nao faz e a ponte emula, com o estado na pasta dos portoes (lib/estado.js):
 * - stop_hook_active: o Stop seguinte a um block chega com true, como no Claude Code;
 * - abertura: roda uma vez por sessao, e de novo na compactacao;
 * - transcript_path: achado na casa do usuario (transcricaoDe);
 * - last_assistant_message: a ultima resposta da transcricao.
 *
 * A prova de ligado (Etapa 3): cada gancho que roda grava a hora em `.claude/sworn/ligado/<harness>/<evento>--<script>`
 * do projeto, se o instalar.js criou a pasta; o `instalar.js --conferir` le.
 */
const GANCHOS = path.join(__dirname, '..', 'hooks', 'hooks.json');
/** #84: os portoes de PreToolUse que protegem contra perda de dado. */
const PROTEGEM = ['portao-shell', 'portao-destrutivo', 'portao-escopo'];
/**
 * #63 (D1030): o node do PATH, por inteiro (o mesmo do opencode/painel.mjs). Chamado so pelo nome, o Windows
 * procura o programa primeiro na pasta atual, a do projeto: um node.exe posto ali rodava no lugar dos portoes.
 * So vale o que e arquivo e, fora do Windows, tem permissao de execucao: a pasta chamada node nao e o programa, e a
 * busca segue para a entrada seguinte.
 */
function acharNode(caminhos, plataforma) {
  const nome = plataforma === 'win32' ? 'node.exe' : 'node';
  // O PATH do Windows aceita a pasta entre aspas; fora dele a aspa faz parte do nome.
  const lista = plataforma === 'win32' ? String(caminhos || '').replace(/"/g, '') : String(caminhos || '');
  const pasta = lista.split(path.delimiter).find(function (d) {
    try {
      if (!path.isAbsolute(d) || !fs.statSync(path.join(d, nome)).isFile()) return false;
      // fora do Windows o arquivo sem permissao de execucao nao e o programa: a busca segue, como a do shell
      if (plataforma !== 'win32') fs.accessSync(path.join(d, nome), fs.constants.X_OK);
      return true;
    } catch (e) { return false; } // fail-closed: o que nao se le nao e o node
  });
  return pasta ? path.join(pasta, nome) : null;
}

/**
 * No plugin do OpenCode a ponte roda dentro do processo dele (Bun), e o execPath nao e o node. Sem node de caminho
 * inteiro no PATH: null (o portao nao roda, e a ponte diz). Fora do Windows o nome solto tambem acharia o node da
 * pasta atual, a do projeto, quando o PATH traz `.` ou um item vazio: por isso nem la ele e chamado pelo nome.
 */
function nodeDaPonte(execPath, caminhos, plataforma) {
  if (/^node(\.exe)?$/i.test(path.basename(String(execPath || '')))) return execPath;
  return acharNode(caminhos, plataforma);
}
const NODE = nodeDaPonte(process.execPath, process.env.PATH || process.env.Path, process.platform);

function lerGanchos() {
  return JSON.parse(fs.readFileSync(GANCHOS, 'utf8')).hooks || {};
}

/** O nome do script de um gancho do hooks.json ("${CLAUDE_PLUGIN_ROOT}/scripts/abertura.js" -> "abertura"). */
function scriptDoGancho(h) {
  const args = h && Array.isArray(h.args) ? h.args : [];
  return path.basename(String(args[0] || ''), '.js');
}

/** Os scripts que o evento chama no hooks.json, na ordem do arquivo, sem repetir. */
function scriptsDe(ganchos, evento) {
  const r = [];
  for (const grupo of ganchos[evento] || []) {
    for (const h of (grupo && grupo.hooks) || []) {
      const s = scriptDoGancho(h);
      if (s && !r.includes(s)) r.push(s);
    }
  }
  return r;
}

/** Onde o script roda no hooks.json: por evento, os grupos ({matcher, timeout}) que o chamam. */
function ondeRoda(ganchos, script) {
  const r = {};
  for (const evento of Object.keys(ganchos)) {
    for (const grupo of ganchos[evento] || []) {
      for (const h of (grupo && grupo.hooks) || []) {
        if (scriptDoGancho(h) !== script) continue;
        (r[evento] = r[evento] || []).push({ matcher: grupo.matcher, timeout: h.timeout });
      }
    }
  }
  return r;
}

/** O matcher do Claude Code: nome da ferramenta no Pre/PostToolUse, tipo do agente no Subagent*. */
function casa(evento, grupo, entrada) {
  if (!grupo.matcher) return true;
  let alvo = null;
  if (evento === 'PreToolUse' || evento === 'PostToolUse') alvo = entrada.tool_name;
  if (evento === 'SubagentStart' || evento === 'SubagentStop') alvo = entrada.agent_type;
  if (alvo === null) return true;
  try { return new RegExp('^(?:' + grupo.matcher + ')$').test(String(alvo || '')); } catch (e) { return false; }
}

/**
 * O estado da ponte num arquivo proprio (`ponte-<harness>-<sessao>`, na pasta do estado, que o limparVelhos ja
 * limpa): nao e o da sessao que o fecho carrega. s303 (Aberto B): o Codex roda os ganchos do PreToolUse ao mesmo
 * tempo, e no Windows o rename dava EPERM depois de o portao negar; o blindar liberava e o deny se perdia (2 em 30
 * rodadas). Le pelo estado.ler e grava pelo gravarAtomico (o molde do descarregar: arquivo que nao e o da sessao),
 * com as novas tentativas; o estado que nao grava fica dito no stderr e a decisao segue.
 * Os dois passam por estas funcoes, e nao pelo estado.ler direto: o test/portao-fecho.test.js toma os campos de quem
 * chama o estado.ler por campos da sessao.
 */
function lerEstado(chave) {
  return estado.ler(chave);
}

function gravarEstado(chave, dados) {
  let travou = false;
  try {
    // D1028: os dois mapas do Codex so crescem. Sob a trava do estado.js, junta com o disco e grava: a marca que outro
    // gancho da mesma sessao gravou enquanto este rodava fica (dois subagentes que terminam juntos, o que abre no meio
    // do portao). Sem a trava no prazo (2 s) grava mesmo assim, como o estado.alterar faz.
    travou = estado.travar(chave);
    const disco = lerEstado(chave);
    for (const mapa of ['agentes', 'responderam']) {
      if (texto.ehObjeto(disco[mapa])) dados[mapa] = Object.assign({}, disco[mapa], dados[mapa]);
    }
    const destino = estado.caminhoSessao(chave);
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    estado.gravarAtomico(destino, JSON.stringify(dados));
  } catch (e) {
    // R2 s303: o valor lancado pode nao ser Error (D735); o causaDoErro cobre null e texto.
    process.stderr.write('sworn: o estado da ponte nao gravou: ' + texto.causaDoErro(e) + '; a decisao do portao ' +
      'segue.\n');
  } finally {
    if (travou) estado.soltar(chave);
  }
}

function pastaExiste(p) {
  try { return fs.statSync(p).isDirectory(); } catch (e) { return false; }
}

const raizDoLigado = (cwd) => (typeof cwd === 'string' ? cwd : process.cwd());

function pastaDoLigado(harness, cwd) {
  return path.join(raizDoLigado(cwd), '.claude', 'sworn', 'ligado', harness);
}

/** P3.2: o link recusado e dito no stderr, com `oQue` deixou de ser feito; o gancho segue. */
function recusouPorLink(cwd, destino, oQue) {
  if (!linkLevaParaFora(raizDoLigado(cwd), path.relative(raizDoLigado(cwd), destino))) return false;
  process.stderr.write('sworn: ' + oQue + ': ' + texto.causaDoErro({ code: 'ELINKFORA' }) + '. Tire o link ' + destino +
    ' ou a pasta ligada acima dele.\n');
  return true;
}

function marcar(harness, evento, script, cwd) {
  const pasta = pastaDoLigado(harness, cwd);
  if (!pastaExiste(pasta)) return;
  const destino = path.join(pasta, evento + '--' + script);
  try {
    if (recusouPorLink(cwd, destino, 'a marca de ligado nao gravou')) return;
    fs.writeFileSync(destino, new Date().toISOString());
  } catch (e) { /* a marca nao barra o gancho */ }
}

/**
 * Pedido 6, Etapa 4: onde o OpenCode grava a transcricao da sessao, na pasta `dados` (o XDG_DATA_HOME dele; vazio
 * ou relativo nao vale, como na regra do XDG) ou na casa do usuario: `<banco>#<sessao>`, que o lib/transcricoes.js le.
 * O Codex manda o caminho: undefined. Sessao so com letra, numero, `_` e `-`: vem do harness e entra num caminho.
 */
function transcricaoDe(harness, sessao, casa, dados) {
  if (harness !== 'opencode' || typeof sessao !== 'string' || !/^[\w-]+$/.test(sessao)) return undefined;
  const raiz = dados && path.isAbsolute(dados) ? dados : path.join(casa, '.local', 'share');
  return path.join(raiz, 'opencode', 'opencode.db') + '#' + sessao;
}

/**
 * Roda o portao como o Claude Code roda: node, a entrada no stdin, o cwd do projeto, o timeout do hooks.json.
 * `gerar` troca o spawnSync (teste).
 */
function executar(caminho, entrada, timeout, gerar, harness, node) {
  const g = gerar || spawnSync;
  const programa = node === undefined ? NODE : node;
  if (!programa) { // fail-open: sem node de caminho inteiro o portao nao roda, como o spawn negado (R1 s285)
    process.stderr.write('sworn: o portao ' + path.basename(caminho, '.js') + ' nao rodou: nao achei o node numa pasta ' +
      'de caminho inteiro do PATH, e pelo nome ele nao e chamado. Ponha a pasta do node no PATH e abra o harness de novo.\n');
    return null;
  }
  const cwd = typeof entrada.cwd === 'string' && pastaExiste(entrada.cwd) ? entrada.cwd : undefined;
  // H6a (D891): o portao sabe que roda pela ponte; o recibo-da-prova.js nao troca a saida fora do Claude Code
  const r = g(programa, [caminho], { input: JSON.stringify(entrada), encoding: 'utf8', cwd: cwd,
    timeout: (Number(timeout) || 10) * 1000, windowsHide: true,
    env: Object.assign({}, process.env, { SWORN_PONTE: '1', SWORN_HARNESS: typeof harness === 'string' ? harness : '' }) });
  if (r.stderr) process.stderr.write(r.stderr);
  dizerSeFalhou(caminho, r);
  // nao rodou: quem chama distingue do portao que rodou calado. O que respondeu e so depois estourou o tempo vale.
  // #61 (D1030): o que saiu com codigo diferente de 0 sem responder quebrou antes da resposta: tambem nao rodou, e a
  // abertura que quebra assim ganha a segunda chance. Com resposta, vale a resposta, seja qual for o codigo.
  if ((r.error || quebrou(r)) && !r.stdout) return null;
  return typeof r.stdout === 'string' ? r.stdout : '';
}

// R1 s285: o portao que nao rodou (timeout, spawn negado) libera, como a falha da ponte (R6), mas fica dito no stderr.
function dizerSeFalhou(caminho, r) {
  if (!r || r.stdout || !(r.error || quebrou(r))) return;
  process.stderr.write('sworn: o portao ' + path.basename(caminho, '.js') + ' nao rodou (' +
    (r.error ? r.error.code || r.error.message : typeof r.status === 'number' ? 'saiu com o codigo ' + r.status + ' sem responder' :
      'foi encerrado pelo sinal ' + r.signal + ' sem responder') +
    ') e o gancho seguiu sem ele.\n');
}

/** O processo do portao terminou com codigo diferente de 0, ou foi morto por um sinal. Sem codigo e sem sinal (o falso
 *  do teste), nao. */
function quebrou(r) {
  return typeof r.status === 'number' ? r.status !== 0 : typeof r.signal === 'string' && r.signal !== '';
}

/**
 * D758 (sonda s287): o motivo para negar a ferramenta que o subagente do sworn (agent_type sworn:<papel>) chama fora
 * do tools: do agents/<papel>.md; '' = passar. Papel sem arquivo nao e do sworn e passa; sem o campo tools: usa todas,
 * como no Claude Code. O arquivo que existe e nao se le, ou sem cabecalho, nega: papel so de leitura nao ganha escrita.
 */
function foraDoPapel(e, pasta) {
  const m = typeof e.agent_type === 'string' ? /^sworn:([\w-]+)$/.exec(e.agent_type) : null;
  if (!m) return '';
  // D1028: o advisor imitado mora fora de agents/ (o Claude Code nao o carrega), ao lado dela
  const fora = m[1] === 'advisor';
  const rel = (fora ? advisorLib.ARQUIVO[0] : 'agents') + '/' + m[1] + '.md';
  let f;
  try {
    f = agentesLib.frontmatter(fs.readFileSync(fora ? path.join(pasta, '..', advisorLib.ARQUIVO[0], advisorLib.ARQUIVO[1])
      : path.join(pasta, m[1] + '.md'), 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return '';
    f = { ok: false };
  }
  const barrado = 'sworn - ferramenta fora do papel barrada: ';
  if (!f.ok) return barrado + e.agent_type + ' sem ' + rel + ' legivel, e o papel nao usa ' + e.tool_name + '.';
  if (!Object.prototype.hasOwnProperty.call(f.campos, 'tools')) return '';
  // O tools: sem a lista na mesma linha (vazio ou lista YAML) vem null e nega: o instalar.js deixa esse agente fora.
  if (typeof f.campos.tools !== 'string') {
    return barrado + e.agent_type + ' tem tools: sem a lista na mesma linha (' + rel + '), e ' + e.tool_name +
      ' fica fora.';
  }
  const lista = f.campos.tools.split(',').map((t) => t.trim()).filter(Boolean);
  if (lista.includes(e.tool_name)) return '';
  return barrado + e.agent_type + ' so usa ' + lista.join(', ') + ' (' + rel + '), e ' + e.tool_name +
    ' fica fora. Faca o que o papel permite e devolva o resultado a quem chamou.';
}

/**
 * D1023: o despacho do inspetor no Codex com o nivel de esforco acima do da sessao, ou '' para seguir como veio. O Codex
 * so aplica o updatedInput com o allow (sonda de 2026-12-24), e ele troca a entrada inteira: os outros campos vao como
 * vieram (a `message` dos modelos novos e cifrada).
 */
function despachoNoCodex(bruta, e, decisao, casa) {
  if (decisao.negar !== undefined || e.tool_name !== 'Agent') return '';
  if (!e.tool_input || e.tool_input.subagent_type !== 'sworn:inspector') return '';
  const projeto = config.carregarProjeto(config.raizDoProjeto(e.cwd));
  if (projeto && projeto.juizAcima === false) return '';
  const nivel = esforcoNoCodex(e.transcript_path, bruta.tool_input.model, casa);
  if (!nivel) return '';
  const h = { hookEventName: 'PreToolUse', permissionDecision: 'allow',
    updatedInput: Object.assign({}, bruta.tool_input, { reasoning_effort: nivel }) };
  if (decisao.contexto !== undefined) h.additionalContext = decisao.contexto;
  return JSON.stringify(Object.assign({ hookSpecificOutput: h }, decisao.aviso !== undefined ? { systemMessage: decisao.aviso } : {}));
}

/**
 * O nucleo, sem processo: devolve o texto que vai ao stdout do harness ('' = passar). `opcoes.executar` troca o
 * portao (teste), `opcoes.plataforma` troca o SO do mapa do shell, `opcoes.ganchos` troca o hooks.json, `opcoes.casa`
 * troca a pasta pessoal, `opcoes.agentes` troca a pasta agents/ e `opcoes.legivel` diz se este Node le a transcricao
 * do harness.
 */
function rodar(harness, script, bruta, opcoes) {
  const o = opcoes || {};
  if (typeof script !== 'string') return '';
  // So roda script cujo nome exato esta nos args do hooks.json: nome com caminho ("../x") nao casa com nenhum. Harness
  // desconhecido nao tem evento (eventosDoHarness devolve []).
  const onde = ondeRoda(o.ganchos || lerGanchos(), script);
  const evento = harnessLib.eventosDoHarness(harness, bruta).find((ev) => onde[ev]);
  if (!evento) return '';
  const grupos = onde[evento];
  const todas = harnessLib.normalizar(harness, bruta, evento, { plataforma: o.plataforma })
    .filter((e) => !harnessLib.ehMemoria(e));
  // O gancho rodou, ainda que o matcher nao case: e o que o --conferir quer saber.
  if (todas.length) marcar(harness, evento, script, todas[0].cwd);
  const entradas = todas.filter((e) => grupos.some((g) => casa(evento, g, e)));
  if (!entradas.length) return '';
  if (evento === 'PreToolUse') {
    const pasta = o.agentes || path.join(__dirname, '..', 'agents');
    const negado = entradas.map((e) => foraDoPapel(e, pasta)).find(Boolean);
    if (negado) return harnessLib.escreverSaida(harness, evento, { negar: negado });
  }

  const chave = 'ponte-' + harness + '-' + entradas[0].session_id;
  const s = lerEstado(chave);
  let antes = JSON.stringify(s);
  // Etapa 4b (sonda s279): o subagente do Codex manda o prompt dele no session_id do pai, com agent_id e agent_type.
  // Nao e pedido do usuario (no Claude Code o subagente nao dispara o UserPromptSubmit): a ponte guarda o tipo, que o
  // wait_agent nao traz, e nao roda o portao.
  if (evento === 'UserPromptSubmit' && typeof entradas[0].agent_id === 'string') {
    s.agentes = Object.assign({}, s.agentes, { [entradas[0].agent_id]: entradas[0].agent_type });
    gravarEstado(chave, s);
    return '';
  }
  const agentes = s.agentes && typeof s.agentes === 'object' ? s.agentes : {};
  for (const e of entradas) {
    const guardado = Object.prototype.hasOwnProperty.call(agentes, e.agent_id);
    // D1028: o lib/advisor.js conta a consulta por esta marca; quem terminou sem texto nao respondeu, nos dois caminhos
    const respondeu = (texto.mensagemDoSubagente(e) || '').trim() !== '';
    if (e.tool_name === 'SubagentHandback' && guardado) {
      e.agent_type = agentes[e.agent_id];
      if (respondeu) s.responderam = Object.assign({}, s.responderam, { [e.agent_id]: true });
    }
    // com os modelos novos do Codex a resposta do subagente vem no SubagentStop, na sessao do pai e com o tipo no
    // proprio evento (sonda de 2026-12-24)
    if (evento === 'SubagentStop' && respondeu && typeof e.agent_id === 'string' && typeof e.agent_type === 'string') {
      s.agentes = Object.assign({}, s.agentes, { [e.agent_id]: e.agent_type });
      s.responderam = Object.assign({}, s.responderam, { [e.agent_id]: true });
    }
  }
  // gravada ja, antes do portao rodar: o subagente que abrir enquanto isso grava o tipo dele por cima do estado novo
  if (JSON.stringify(s) !== antes) {
    gravarEstado(chave, s);
    antes = JSON.stringify(s);
  }
  let abreAgora = false;
  // D786 passo 4: a compactacao do OpenCode roda a abertura de novo (a do compact manda reler o handoff).
  if (evento === 'SessionStart' && harnessLib.ABRE_UMA_VEZ.includes(harness) && entradas[0].source !== 'compact') {
    s.abriu = s.abriu || {};
    if (s.abriu[script] === true) return '';
    abreAgora = true;
  }
  if (evento === 'UserPromptSubmit') s.bloqueouStop = false;
  const emula = evento === 'Stop' && harnessLib.EMULA_STOP.includes(harness);
  if (emula) for (const e of entradas) e.stop_hook_active = s.bloqueouStop === true;
  const pessoal = o.casa || os.homedir();
  const dados = o.casa ? o.dados : process.env.XDG_DATA_HOME;
  for (const e of entradas) {
    if (!e.transcript_path) e.transcript_path = transcricaoDe(harness, e.session_id, pessoal, dados) || e.transcript_path;
    if (evento !== 'Stop' || e.last_assistant_message) continue;
    // Inferido, conferir na Etapa 5: a resposta final ja esta na transcricao quando o Stop dispara.
    const lido = transcricoes.ler(e.transcript_path);
    if (lido && lido.ultimaMensagem) e.last_assistant_message = lido.ultimaMensagem;
  }

  const roda = o.executar || executar;
  const caminho = path.join(__dirname, script + '.js');
  const timeout = Math.max.apply(null, grupos.map((g) => Number(g.timeout) || 10));
  const saidas = entradas.map((e) => roda(caminho, e, timeout, undefined, harness));
  // A abertura que nao rodou (tempo esgotado, saida com erro ou sinal sem resposta) tem mais uma chance; na segunda falha para, para nao atrasar cada mensagem.
  if (abreAgora) s.abriu[script] = saidas.includes(null) && s.abriu[script] !== 'falhou' ? 'falhou' : true;
  const decisao = harnessLib.juntar(saidas.map((t) => harnessLib.lerSaida(t || '')));
  if (emula) s.bloqueouStop = decisao.bloquear !== undefined;
  // Formato que este Node nao le fica dito na abertura, nunca calado (o contexto e a prova do fecho dependem dele).
  if (evento === 'SessionStart' && script === 'abertura' && !(o.legivel || transcricoes.legivel)(harness)) {
    decisao.contexto = [decisao.contexto, 'sworn: o Node ' + process.version + ' nao le a transcricao do ' + harness +
      ' (falta node:sqlite): a cobranca do teste vermelho nao roda aqui. Para liga-la, atualize o Node para o 22.13, ' +
      'o 23.4 ou mais novo.'].filter(Boolean).join('\n\n');
  }
  // so quando mudou: outro gancho da mesma sessao pode ter gravado enquanto este rodava o portao
  if (JSON.stringify(s) !== antes) gravarEstado(chave, s);
  if (harness === 'codex' && evento === 'PreToolUse') {
    const troca = despachoNoCodex(bruta, entradas[0], decisao, pessoal);
    if (troca) return troca;
  }
  return harnessLib.escreverSaida(harness, evento, decisao);
}

if (require.main === module) {
  const io = require('./lib/io.js');
  io.blindar(function () {
    const [harness, script] = process.argv.slice(2);
    const responder = function (saida) {
      if (saida) process.stdout.write(saida);
      process.exit(0);
    };
    // #84: sem ler a entrada nao se sabe o evento; o portao que protege so roda no PreToolUse, e a negacao sai nele
    // (fail-closed). Os outros ganchos seguem em {} (fail-open).
    const negar = function (oQue, cwd) {
      if (script !== 'portao-escopo' && io.destrutivoDesligado(cwd)) return responder('');
      responder(harnessLib.escreverSaida(harness, 'PreToolUse', { negar: io.motivoIlegivel(oQue) }));
    };
    io.lerEntrada(function (entrada) {
      responder(rodar(harness, script, entrada));
    }, PROTEGEM.includes(script) ? { ilegivel: negar } : undefined);
  });
}

module.exports = { rodar, executar, lerGanchos, scriptDoGancho, scriptsDe, acharNode, nodeDaPonte };
