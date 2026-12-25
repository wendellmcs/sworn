'use strict';
/**
 * H15(b) (D923): o advisor do Claude Code (a ferramenta que consulta um modelo mais forte no meio da tarefa), lido do
 * disco para o portao-fecho.js. A bateria do H15(a) mediu 0 consultas em 9 rodadas com ele ligado e sem pedido; com
 * o pedido, 1 por rodada e o defeito da T5 em 1 de 3 rodadas, contra 3 de 3 sem ele (docs/bateria/metodo-advisor.md).
 *
 * Limite dito: a flag `--advisor` da linha de comando nao chega ao gancho; so o `advisorModel` das settings se ve.
 *
 * D1028 (#53, passo 3): pela ponte (Codex, OpenCode) nao ha a ferramenta; o advisor e imitado por um subagente so de
 * leitura, sworn-advisor, num modelo mais forte que o projeto escolhe na chave `advisor` do projeto.json, um por
 * harness. Sem a chave, nada muda. O instalar.js grava o agente; a consulta se le do estado da ponte (Codex) ou da
 * transcricao (OpenCode).
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const jsonio = require('./jsonio.js');
const texto = require('./texto.js');

// a regra de verdade das variaveis do Claude Code: 1, true, yes ou on, sem caixa e sem espaco nas pontas
const VERDADE = /^(1|true|yes|on)$/i;
// o nome da ferramenta entre aspas, o pre-filtro das linhas da transcricao
const NOME = '"advisor"';
// D1028: quem imita o advisor fora do Claude Code, e o arquivo dele, fora de agents/ (o Claude Code nao o carrega, D919)
const AGENTE = 'sworn:advisor';
const ARQUIVO = ['modelos', 'advisor.md'];
const HARNESSES = ['codex', 'opencode'];
// o nome do modelo vai ao TOML e ao YAML do agente: letras, numeros e a pontuacao dos nomes de modelo, sem espaco nem aspas
const MODELO = /^[A-Za-z0-9][A-Za-z0-9._\/:@#-]{0,119}$/;
// o OpenCode nomeia o modelo como provedor/modelo; sem o provedor o despacho do agente falha
const COM_PROVEDOR = /^[^\/]+\/./;

/** O valor e nome de modelo neste harness. */
function ehModelo(v, harness) {
  return typeof v === 'string' && MODELO.test(v) && (harness !== 'opencode' || COM_PROVEDOR.test(v));
}

/** D1028: o modelo do advisor imitado neste harness, ou '' (sem a chave, harness fora da lista, valor que nao e nome de modelo). */
function modeloDe(projeto, harness) {
  const v = projeto && typeof projeto === 'object' ? projeto.advisor : null;
  if (!v || typeof v !== 'object' || Array.isArray(v) || !HARNESSES.includes(harness)) return '';
  const m = Object.prototype.hasOwnProperty.call(v, harness) ? v[harness] : '';
  return ehModelo(m, harness) ? m : '';
}

/** D1028: os erros da chave `advisor` do projeto.json ([] = certa ou ausente). O valor nunca entra no texto. */
function erros(valor) {
  if (valor === undefined) return [];
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) {
    return ['advisor tem de ser objeto com o modelo de cada harness: ' + HARNESSES.join(', ')];
  }
  const r = [];
  for (const k of Object.keys(valor)) {
    if (!HARNESSES.includes(k)) r.push('advisor so aceita as chaves ' + HARNESSES.join(' e '));
    else if (typeof valor[k] !== 'string' || !MODELO.test(valor[k])) {
      r.push('advisor.' + k + ' tem de ser o nome de um modelo (letras, numeros e . _ / : @ # -, ate 120 caracteres)');
    } else if (!ehModelo(valor[k], k)) {
      r.push('advisor.' + k + ' tem de ser provedor/modelo (o provedor, uma barra e o nome do modelo)');
    }
  }
  return Array.from(new Set(r));
}

/** As settings na ordem em que o Claude Code as aplica, da que manda para a que cede: local, projeto, usuario. */
function arquivosDeSettings(cwd, env) {
  const usuario = env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  const projeto = cwd ? [path.join(cwd, '.claude', 'settings.local.json'), path.join(cwd, '.claude', 'settings.json')] : [];
  return projeto.concat([path.join(usuario, 'settings.json')]);
}

/**
 * O advisor esta ligado: o `advisorModel` da primeira settings que o declara e um texto nao vazio, e a variavel
 * CLAUDE_CODE_DISABLE_ADVISOR_TOOL nao o desliga. A settings que nao se le (rasgada, ilegivel) nao decide.
 */
function ligado(cwd, env, projeto) {
  const ambiente = env || process.env;
  // pela ponte (scripts/ponte.js poe SWORN_PONTE=1 e o SWORN_HARNESS) o harness nao e o Claude Code: a settings dele
  // nao decide, so a chave `advisor` do projeto (D1028)
  if (ambiente.SWORN_PONTE === '1') return modeloDe(projeto, ambiente.SWORN_HARNESS) !== '';
  if (VERDADE.test(String(ambiente.CLAUDE_CODE_DISABLE_ADVISOR_TOOL || '').trim())) return false;
  for (const arquivo of arquivosDeSettings(cwd, ambiente)) {
    const r = jsonio.ler(arquivo, { objeto: true });
    if (!r.valor || !Object.prototype.hasOwnProperty.call(r.valor, 'advisorModel')) continue;
    const v = r.valor.advisorModel;
    return typeof v === 'string' && v.trim() !== '';
  }
  return false;
}

function ehConsulta(b) { return Boolean(b) && b.type === 'server_tool_use' && b.name === 'advisor'; }

/** A linha do Buffer em volta da posicao `i`, de quebra a quebra, decodificada e sem o BOM; JSON ou null. */
function linhaEm(buf, i) {
  const ini = buf.lastIndexOf(10, i) + 1;
  const quebra = buf.indexOf(10, i);
  const fim = quebra === -1 ? buf.length : quebra;
  let o = null;
  try { o = JSON.parse(texto.semBom(buf.toString('utf8', ini, fim))); } catch (e) { o = null; }
  return { o: o, fim: fim };
}

/**
 * A sessao consultou o advisor: um bloco `server_tool_use` de nome `advisor` numa linha que nao e de subagente
 * (isSidechain). true ou false; null quando nao ha o que ler (sem caminho, arquivo que nao se le - inclusive o acima
 * de 2 GB, o teto do Node para um Buffer -, ou texto que nao e transcricao do Claude Code). O pre-filtro e o nome
 * entre aspas: o usage de toda linha de assistente traz "server_tool_use", entao ele nao separa nada. Le em Buffer e
 * decodifica so as linhas que trazem o nome: a transcricao longa passa do teto de uma string (512 MB) sem virar null.
 * O portao-fecho.js chama uma vez por sessao.
 */
function consultou(caminho) {
  if (typeof caminho !== 'string' || !caminho) return null;
  let buf;
  try { buf = fs.readFileSync(caminho); } catch (e) { return null; }
  if (buf.indexOf('"isSidechain"') === -1) return null;
  for (let i = buf.indexOf(NOME); i !== -1; ) {
    const { o, fim } = linhaEm(buf, i);
    if (o && o.isSidechain !== true && o.message && Array.isArray(o.message.content) &&
      o.message.content.some(ehConsulta)) return true;
    i = buf.indexOf(NOME, fim);
  }
  return false;
}

/**
 * D1028: a sessao da ponte consultou o sworn-advisor. Codex: a ponte guarda o tipo de cada subagente que abriu
 * (`agentes` do estado ponte-codex-<sessao>) e quais responderam (`responderam`: no wait_agent ou, com os modelos
 * novos, no SubagentStop com texto); conta o advisor que respondeu. O que abriu e falhou nao conta: o portao cobra,
 * uma vez. OpenCode: a chamada
 * do task com o agente, com resultado que nao falhou (o modelo que nao existe falha o despacho, sonda de
 * 2026-12-25). null quando nao ha o que ler.
 */
function consultouNaPonte(harness, e) {
  if (!e || typeof e.session_id !== 'string' || !e.session_id) return null;
  if (harness === 'codex') {
    const s = require('./estado.js').ler('ponte-codex-' + e.session_id);
    if (!texto.ehObjeto(s.agentes) || !texto.ehObjeto(s.responderam)) return false;
    return Object.keys(s.agentes).some(function (k) { return s.agentes[k] === AGENTE && s.responderam[k] === true; });
  }
  if (harness !== 'opencode') return null;
  const lida = require('./transcricoes.js').ler(e.transcript_path);
  if (!lida || !Array.isArray(lida.eventos)) return null;
  const pedidas = new Set();
  for (const ev of lida.eventos) {
    if (ev.tipo === 'chamada' && ev.nome === 'Agent' && ev.entrada &&
      String(ev.entrada.subagent_type).replace(/^sworn-/, 'sworn:') === AGENTE) pedidas.add(ev.id);
    else if (ev.tipo === 'resultado' && pedidas.has(ev.id) && ev.falhou !== true) return true;
  }
  return false;
}

module.exports = { ligado, consultou, consultouNaPonte, modeloDe, erros, AGENTE, ARQUIVO, HARNESSES };
