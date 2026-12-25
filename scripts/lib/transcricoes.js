'use strict';

const fs = require('node:fs');
const { nomeDaFerramenta, camposDaFerramenta, arquivosDoPatch, TEXTO_DO_PATCH, daOpencode2 } = require('./harness.js');

/**
 * Pedido 6, Etapa 4: a transcricao de cada harness numa forma so, para o saude.js (contexto e cobranca 7b/8) e para a
 * ponte (ultima mensagem no Stop). O formato sai do conteudo, porque a ponte nao diz o harness ao portao:
 * `<banco .db>#<sessao>` = OpenCode; senao a 1a linha com assinatura (`payload` = Codex) e, sem nenhuma, Claude Code.
 * Formatos lidos nas transcricoes reais da s275 (test/fixtures/harness/transcricoes/).
 *
 * `ler` devolve { formato, ultimaChamada: {contexto, horario, modelo} | null, eventos, ultimaMensagem } ou null sem
 * leitura. Evento: { pos, tipo: 'chamada', id, nome, entrada } com o nome e os campos do Claude Code, ou
 * { pos, tipo: 'resultado', id, falhou, saida }, ou (so no Claude Code) { pos, tipo: 'fim_em_segundo_plano', id,
 * status, codigo, arquivo }. `pos` e a linha (ou a mensagem) de origem: chamadas da mesma resposta
 * tem a mesma, como na regra de hoje do Claude Code.
 */

// D445: so a cauda (passa de MB numa sessao longa); o ultimo uso esta no fim.
const CAUDA_DO_TRANSCRIPT = 256 * 1024;
// #61 (D1030): ate onde a cauda cresce quando ela comeca no meio de uma linha gigante (ler)
const TETO_DA_CAUDA = 16 * 1024 * 1024;
// A linha cortada pelo comeco da cauda que, inteira, passa disto e linha gigante (o resultado de uma ferramenta).
// atalho: tamanho fixo em vez de medir as linhas do arquivo. limite: a linha de ate 32 KB cortada segue de fora, como
// qualquer linha de antes da cauda. trocar quando: um transcript real perder a medida por isso.
const PEDACO_DE_LINHA_GIGANTE = 32 * 1024;
const BANCO = /^(.+\.db)#([^#]+)$/i;

/**
 * Os ultimos `bytes` do arquivo, com ate `recuo` bytes de antes deles (para medir a linha que o comeco da cauda corta):
 * { buf, comeco }, onde `comeco` e o indice em que a cauda comeca. Sem leitura, null.
 */
function bytesDaCauda(caminho, bytes, recuo) {
  try {
    const fd = fs.openSync(caminho, 'r');
    try {
      const tamanho = fs.fstatSync(fd).size;
      const n = Math.min(tamanho, bytes);
      const total = Math.min(tamanho, n + recuo);
      const buf = Buffer.alloc(total);
      fs.readSync(fd, buf, 0, total, tamanho - total);
      return { buf: buf, comeco: total - n };
    } finally { fs.closeSync(fd); }
  } catch (e) { return null; }
}

/** A cauda do transcript como texto; sem caminho ou sem leitura, null. `bytes` troca o tamanho da cauda. */
function caudaDoTranscript(caminho, bytes) {
  if (typeof caminho !== 'string' || !caminho) return null;
  const c = bytesDaCauda(caminho, bytes || CAUDA_DO_TRANSCRIPT, 0);
  return c === null ? null : c.buf.toString('utf8');
}

function ler(caminho) {
  if (typeof caminho !== 'string' || !caminho) return null;
  const banco = BANCO.exec(caminho);
  if (banco) return doOpencode(banco[1], banco[2]);
  // #61 (D1030): a linha maior que a cauda (o resultado gigante de uma ferramenta) entra cortada e fica de fora,
  // mesmo com linhas pequenas, ou outra linha grande, depois dela. Enquanto o comeco da cauda corta uma linha
  // gigante, a cauda cresce, de 4 em 4 vezes, ate o teto ou o arquivo inteiro. A cauda de linhas comuns segue do
  // tamanho de sempre.
  let n = CAUDA_DO_TRANSCRIPT;
  let cauda = bytesDaCauda(caminho, n, PEDACO_DE_LINHA_GIGANTE);
  while (cauda !== null && n < TETO_DA_CAUDA && cortaLinhaGigante(cauda)) {
    n *= 4;
    cauda = bytesDaCauda(caminho, n, PEDACO_DE_LINHA_GIGANTE);
  }
  if (cauda === null) return null;
  const texto = cauda.buf.toString('utf8', cauda.comeco);
  return porLinhas(formatoDe(texto), texto);
}

/**
 * O comeco da cauda cai no meio de uma linha gigante? Mede a linha inteira, nao o pedaco que sobrou dela na cauda: da
 * linha de 300 KB podem sobrar 20. A linha que comecou antes do recuo lido tem mais que o recuo, e conta. A cauda que
 * comeca no comeco de uma linha (ou do arquivo) nao cortou nada.
 */
function cortaLinhaGigante(cauda) {
  const buf = cauda.buf;
  const comeco = cauda.comeco;
  if (comeco === 0 || buf[comeco - 1] === 10) return false;
  const fim = buf.indexOf(10, comeco);
  return (fim === -1 ? buf.length : fim) - (buf.lastIndexOf(10, comeco - 1) + 1) > PEDACO_DE_LINHA_GIGANTE;
}

function formatoDe(texto) {
  for (const linha of texto.split('\n')) {
    const o = json(linha);
    if (!o) continue;
    if (o.payload && typeof o.type === 'string') return 'codex';
    if ('isSidechain' in o || (o.message && Array.isArray(o.message.content))) return 'claude';
  }
  return 'claude';
}

function json(texto) {
  if (typeof texto !== 'string') return null;
  try {
    const o = JSON.parse(texto);
    return o && typeof o === 'object' ? o : null;
  } catch (e) { return null; }
}

function porLinhas(formato, texto) {
  const r = { formato: formato, ultimaChamada: null, eventos: [], ultimaMensagem: null };
  // a primeira linha da cauda pode vir cortada no meio: o JSON.parse a recusa e ela fica de fora
  texto.split('\n').forEach(function (linha, i) {
    const o = json(linha);
    if (o) LEITORES[formato](o, i, r);
  });
  return r;
}

/** Uso de contexto com total > 0 (a linha sintetica vem zerada); `horario` em texto ISO ou ms. */
function uso(r, total, horario, modelo) {
  if (!(total > 0)) return;
  const h = typeof horario === 'string' ? Date.parse(horario) : horario;
  r.ultimaChamada = { contexto: total, horario: Number.isFinite(h) ? h : null,
    modelo: typeof modelo === 'string' && modelo ? modelo : null };
}

// Sem a plataforma, o shell de cada harness vira Bash: aqui so importa que e comando, nao qual shell.
function chamada(r, pos, harness, id, nome, args) {
  r.eventos.push({ pos: pos, tipo: 'chamada', id: id, nome: harness ? nomeDaFerramenta(harness, nome) : nome,
    entrada: harness ? camposDaFerramenta(harness, nome, args) : args });
}

function resultado(r, pos, id, falhou, saida, negada) {
  const ev = { pos: pos, tipo: 'resultado', id: id, falhou: falhou, saida: saida };
  // D1024 (F4): so o resultado rejeitado ganha o campo; os outros eventos seguem com a forma de antes
  if (negada === true) ev.negada = true;
  r.eventos.push(ev);
}

// A4 (s369): o aviso de fim de um comando em segundo plano, como o Claude Code o grava (medido no transcript da s369):
// mensagem do usuario cujo texto e so o bloco <task-notification>, com o tool-use-id do comando, o status, o codigo de
// saida no summary ("completed (exit code 0)") e o arquivo da saida. O mesmo bloco dentro de um tool_result (um grep,
// um cat) nao passa por aqui.
const AVISO_DE_FIM = /^<task-notification>([\s\S]*)<\/task-notification>$/;
function campoDoAviso(corpo, nome) {
  const m = new RegExp('<' + nome + '>([^<]*)</' + nome + '>').exec(corpo);
  return m ? m[1].trim() : null;
}
function fimEmSegundoPlano(r, pos, texto) {
  const m = typeof texto === 'string' ? AVISO_DE_FIM.exec(texto.trim()) : null;
  const id = m ? campoDoAviso(m[1], 'tool-use-id') : null;
  if (!id) return;
  // #60 (D1030): o codigo e o do fim do resumo ("completed (exit code 0)", "failed with exit code 1"); a descricao do
  // comando, entre aspas no meio, e texto livre e pode trazer um "exit code 0" que nao e o dele
  const codigo = /\bexit code (-?\d+)[).\s]*$/i.exec(campoDoAviso(m[1], 'summary') || '');
  r.eventos.push({ pos: pos, tipo: 'fim_em_segundo_plano', id: id, status: campoDoAviso(m[1], 'status'),
    codigo: codigo ? Number(codigo[1]) : null, arquivo: campoDoAviso(m[1], 'output-file') });
}

function textos(lista) {
  return lista.filter(function (t) { return typeof t === 'string' && t; }).join('\n') || null;
}

function textoDosBlocos(conteudo) {
  return Array.isArray(conteudo)
    ? conteudo.map(function (x) { return x && typeof x.text === 'string' ? x.text : ''; }).join('\n') : conteudo;
}

const LEITORES = {
  // Claude Code: pula a linha de subagente (isSidechain), como sempre.
  claude: function (o, i, r) {
    // A5-04: a fronteira da compactacao (/compact ou a automatica) zera a medida: o uso de antes dela e o contexto que
    // saiu, e o alarme de saude disparava falso ate a proxima chamada. Sem chamada depois dela, a medida e null.
    if (o.isSidechain !== true && o.type === 'system' && o.subtype === 'compact_boundary') {
      r.ultimaChamada = null;
      return;
    }
    if (o.isSidechain === true || !o.message) return;
    const u = o.message.usage;
    if (u) {
      uso(r, (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0),
        o.timestamp, o.message.model);
    }
    if (o.type === 'user' && typeof o.message.content === 'string') fimEmSegundoPlano(r, i, o.message.content);
    if (!Array.isArray(o.message.content)) return;
    // D1024 (F4): a decisao da permissao vem no topo da linha do resultado, gravada pelo harness e nao pela saida da
    // ferramenta (medido em 717 de 717 resultados rejeitados de transcricoes reais, Claude Code 2.1.332 a 2.1.357: a
    // permissao, o gancho de antes da ferramenta e a recusa do usuario). O campo e da linha: com mais de um resultado
    // nela, nao se sabe de qual ele fala, e nenhum e marcado.
    const rejeitada = Boolean(o.permissionDecision) && o.permissionDecision.decision === 'reject' &&
      o.message.content.filter(function (b) { return b && b.type === 'tool_result'; }).length === 1;
    for (const b of o.message.content) {
      if (b && b.type === 'tool_use') chamada(r, i, null, b.id, b.name, b.input);
      else if (b && b.type === 'tool_result') {
        resultado(r, i, b.tool_use_id, b.is_error === true, textoDosBlocos(b.content), rejeitada);
      }
    }
  },

  // Codex: o item_completed (o JS do `exec` nao diz o comando); o comando e o ultimo argumento do shell.
  codex: function (o, i, r) {
    const p = o.payload;
    // #61 (D1030): a compactacao e uma linha de tipo "compacted" (medido em rollouts reais, 2026-12-25): o uso de antes
    // dela e o contexto que saiu, como no compact_boundary do Claude Code (A5-04)
    if (o.type === 'compacted') { r.ultimaChamada = null; return; }
    if (o.type !== 'event_msg' || !p) return;
    if (p.type === 'token_count' && p.info && p.info.last_token_usage) {
      uso(r, p.info.last_token_usage.input_tokens || 0, o.timestamp, null);
    }
    const it = p.type === 'item_completed' ? p.item : null;
    if (!it) return;
    if (it.type === 'CommandExecution') {
      const comando = Array.isArray(it.command) ? it.command[it.command.length - 1] : it.command;
      chamada(r, i, 'codex', it.id, 'Bash', { command: comando });
      // #60 (D1030): "declined" e o comando que a aprovacao recusou: nao rodou (medido em rollouts reais, 2026-12-25)
      resultado(r, i, it.id, it.status === 'failed' || it.status === 'declined', it.aggregated_output || it.stdout,
        it.status === 'declined');
    } else if (it.type === 'FileChange' && it.changes && typeof it.changes === 'object') {
      for (const arquivo of Object.keys(it.changes)) chamada(r, i, 'codex', it.id, 'Edit', { file_path: arquivo });
      // #60 (D1030): a mudanca que falhou ou foi recusada nao entrou no disco: o resultado com falha tira a edicao da conta
      if (it.status === 'failed' || it.status === 'declined') resultado(r, i, it.id, true, null, it.status === 'declined');
    } else if (it.type === 'AgentMessage') {
      r.ultimaMensagem = textoDosBlocos(it.content) || r.ultimaMensagem;
    }
  }
};

/** node:sqlite sem o ExperimentalWarning, que sairia no stderr do gancho. */
function sqlite() {
  const emitir = process.emitWarning;
  process.emitWarning = function (aviso) {
    if (/SQLite/.test(String(aviso && aviso.message ? aviso.message : aviso))) return;
    return emitir.apply(process, arguments);
  };
  try { return require('node:sqlite'); } finally { process.emitWarning = emitir; }
}

/** Este Node le a transcricao do harness? O OpenCode pede node:sqlite. */
function legivel(harness) {
  if (harness !== 'opencode') return true;
  try { return typeof sqlite().DatabaseSync === 'function'; } catch (e) { return false; }
}

/**
 * OpenCode: o banco so leitura, mensagens e partes da sessao na ordem; `pos` = a mensagem. Sessao sem linha nas tabelas
 * da 1.x: le as da 2.x (doOpencode2). Sem a sessao em nenhuma, null.
 */
function doOpencode(banco, sessao) {
  let db;
  try { db = new (sqlite().DatabaseSync)(banco, { readOnly: true }); } catch (e) { return null; }
  try {
    const mensagens = db.prepare('select id, data from message where session_id = ? order by time_created, id')
      .all(sessao);
    if (!mensagens.length) return doOpencode2(db, sessao);
    const partes = {};
    for (const p of db.prepare('select message_id, data from part where session_id = ? order by time_created, id')
      .all(sessao)) {
      (partes[p.message_id] = partes[p.message_id] || []).push(json(p.data));
    }
    const r = { formato: 'opencode', ultimaChamada: null, eventos: [], ultimaMensagem: null };
    mensagens.forEach(function (m, i) {
      const info = json(m.data);
      if (!info || info.role !== 'assistant') return;
      const t = info.tokens || {};
      const cache = t.cache || {};
      uso(r, (t.input || 0) + (cache.read || 0) + (cache.write || 0), info.time && info.time.created, info.modelID);
      const lista = (partes[m.id] || []).filter(Boolean);
      for (const p of lista) {
        const s = p.type === 'tool' && p.state ? p.state : null;
        if (!s) continue;
        // s306: o apply_patch (modelo GPT) vira um Edit ou Write por arquivo, como na ponte; cru, a edicao ficava fora
        // da cobranca 7b/8.
        if (p.tool === 'apply_patch') {
          for (const f of arquivosDoPatch((s.input || {})[TEXTO_DO_PATCH.opencode])) {
            chamada(r, i, null, p.callID, f.tool_name, f.tool_input);
          }
        } else chamada(r, i, 'opencode', p.callID, p.tool, s.input);
        if (s.status !== 'completed' && s.status !== 'error') continue;
        const saida = (s.metadata || {}).exit;
        resultado(r, i, p.callID, s.status === 'error' || (typeof saida === 'number' && saida !== 0), s.output);
      }
      const texto = textos(lista.map(function (p) { return p.type === 'text' ? p.text : null; }));
      if (texto) r.ultimaMensagem = texto;
    });
    return r;
  } catch (e) {
    return null;
  } finally { db.close(); }
}

/**
 * Pendencia #27: o OpenCode 2.x grava a sessao em session_message (type user, assistant, idle, compaction...; ordem
 * por seq) e session_part (por mensagem, na ordem de ordinal: reasoning, text, tool). A parte tool traz {name, state:
 * {status, input, content[], error, metadata.exit}}; o nome e os argumentos voltam a forma da 1.x (daOpencode2). Lido
 * no banco do 2.5.1. Sem a tabela (banco da 1.x) ou sem a sessao, null.
 */
function doOpencode2(db, sessao) {
  let mensagens;
  try {
    mensagens = db.prepare('select id, type, data from session_message where session_id = ? and type in ' +
      "('assistant', 'compaction') order by seq").all(sessao);
  } catch (e) { return null; }
  if (!mensagens.length) return null;
  const partes = {};
  for (const p of db.prepare('select message_id, data from session_part where session_id = ? order by message_id, ' +
    'ordinal').all(sessao)) {
    (partes[p.message_id] = partes[p.message_id] || []).push(json(p.data));
  }
  const r = { formato: 'opencode', ultimaChamada: null, eventos: [], ultimaMensagem: null };
  mensagens.forEach(function (m, i) {
    // A5-04, como o compact_boundary do Claude Code: o uso de antes da compactacao e o contexto que saiu.
    if (m.type === 'compaction') { r.ultimaChamada = null; return; }
    const info = json(m.data) || {};
    const t = info.tokens || {};
    const cache = t.cache || {};
    uso(r, (t.input || 0) + (cache.read || 0) + (cache.write || 0), info.time && info.time.created,
      info.model && info.model.id);
    const lista = (partes[m.id] || []).filter(Boolean);
    for (const p of lista) {
      const s = p.type === 'tool' && p.state ? p.state : null;
      if (!s) continue;
      const { tool, args } = daOpencode2(p.name, s.input);
      if (tool === 'apply_patch') {
        for (const f of arquivosDoPatch(args[TEXTO_DO_PATCH.opencode])) chamada(r, i, null, p.id, f.tool_name, f.tool_input);
      } else chamada(r, i, 'opencode', p.id, tool, args);
      if (s.status !== 'completed' && s.status !== 'error') continue;
      const saida = (s.metadata || {}).exit;
      resultado(r, i, p.id, s.status === 'error' || (typeof saida === 'number' && saida !== 0),
        s.status === 'error' ? (s.error && s.error.message) : textoDosBlocos(s.content));
    }
    const texto = textos(lista.map(function (p) { return p.type === 'text' ? p.text : null; }));
    if (texto) r.ultimaMensagem = texto;
  });
  return r;
}

module.exports = { ler, legivel, caudaDoTranscript };
