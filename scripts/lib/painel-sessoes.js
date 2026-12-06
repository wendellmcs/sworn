'use strict';
// Painel, fase 4: as sessoes que o painel abre pelo Agent SDK do Claude. Cada sessao e um `query` do SDK com a entrada
// em fluxo (as mensagens do dono), e o que volta dele vira as mesmas notas que o gancho manda de uma sessao do
// terminal: o tradutor (painel-vivo.js) faz os eventos da tela, e a mesa nasce com origem 'painel'. O pedido de
// permissao e a pergunta chegam pelo canUseTool e esperam o dono sem prazo; o processo da sessao so acaba no fechar,
// no fim do fluxo ou na falha, e cada um devolve a vaga. Nada aqui escuta rede: as rotas (painel-rotas.js) chamam.

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vivo = require('./painel-vivo.js');
const { ehObjeto } = require('./texto.js');
const E = require(path.join(__dirname, '..', '..', 'painel', 'prototipo', 'estado.js'));

const LIMITE_DO_TEXTO_INICIAL = 4000;
const TETO_DE_SESSOES = 4;
// O pedido que o dono nao chegou a decidir quando a sessao fechou: o agente nao deve seguir com ele.
const FECHADA = 'A sessão foi fechada pelo dono no painel.';
// O pedido de que o proprio SDK desistiu (o turno foi interrompido): a resposta ja nao chega a ninguem.
const DESISTIU = 'O pedido foi cancelado antes de o dono decidir.';

function ehTexto(x) { return typeof x === 'string' && x.trim() !== ''; }
// A recusa que as rotas devolvem: `codigo` e a chave estavel (vai no campo `recusa`), `frase` o que o dono le (`motivo`).
function recusa(codigo, frase) { return frase === undefined ? { recusa: codigo } : { recusa: codigo, motivo: frase }; }

// ---------------------------------------------------------------- a confianca da pasta

// A pasta como o .claude.json a grava: barra normal, sem `..` nem `.`, sem a barra do fim; no Windows, sem caixa.
// Sem resolver o `..`, uma pasta de fora passaria por dentro de uma confiada (C:/confiada/../outra).
function comparavel(p, plataforma) {
  const x = path.posix.normalize(String(p).replace(/\\/g, '/')).replace(/(.)\/+$/, '$1');
  return plataforma === 'win32' ? x.toLowerCase() : x;
}

/**
 * A pasta, ou uma acima dela, ja teve a confianca aceita no Claude Code do terminal (`projects[<pasta>]
 * .hasTrustDialogAccepted` do .claude.json). `dados` e o .claude.json lido; o que nao tem `projects` nao confia.
 */
function pastaConfiada(pasta, dados, plataforma = process.platform) {
  const projetos = ehObjeto(dados) ? dados.projects : null;
  if (!ehObjeto(projetos)) return false;
  const alvo = comparavel(pasta, plataforma);
  return Object.keys(projetos).some(function (chave) {
    const p = projetos[chave];
    if (!ehObjeto(p) || p.hasTrustDialogAccepted !== true) return false;
    const k = comparavel(chave, plataforma);
    return alvo === k || alvo.startsWith(k.endsWith('/') ? k : k + '/');
  });
}

// O .claude.json do Claude Code: na CLAUDE_CONFIG_DIR quando ela vem, senao na pasta pessoal. Ilegivel nao confia.
function confiadaNoTerminal(pasta, env = process.env) {
  const pastaDaConfig = ehTexto(env && env.CLAUDE_CONFIG_DIR) ? env.CLAUDE_CONFIG_DIR : os.homedir();
  let dados;
  try { dados = JSON.parse(fs.readFileSync(path.join(pastaDaConfig, '.claude.json'), 'utf8')); } catch { return false; }
  return pastaConfiada(pasta, dados);
}

// ---------------------------------------------------------------- a entrada da sessao

// As mensagens do dono, na forma que o SDK le da entrada em fluxo. Fechada, a entrada acaba e o SDK fecha o processo.
function criarEntrada() {
  const itens = [];
  let acorda = null;
  let fechada = false;
  function acordar() { if (acorda) { const a = acorda; acorda = null; a(); } }
  return {
    empurrar(texto) {
      if (fechada) return;
      itens.push({ type: 'user', message: { role: 'user', content: texto }, parent_tool_use_id: null, session_id: '' });
      acordar();
    },
    fechar() { fechada = true; acordar(); },
    fluxo: {
      [Symbol.asyncIterator]: async function* () {
        while (true) {
          while (itens.length) yield itens.shift();
          if (fechada) return;
          await new Promise(function (r) { acorda = r; });
        }
      },
    },
  };
}

// As partes de uma AskUserQuestion: cada pergunta com texto. Sem nenhuma, o pedido vira permissao comum.
function partesDe(entrada) {
  const qs = Array.isArray(entrada.questions) ? entrada.questions : [];
  return qs.filter(function (q) { return ehObjeto(q) && ehTexto(q.question); });
}

// Os rotulos que a mesa mostra, na ordem e com o mesmo filtro do tradutor (painel-vivo.js, perguntaDe): o indice que
// o dono escolhe aponta para este mesmo rotulo, inteiro.
function rotulos(parte) {
  const opcoes = Array.isArray(parte.options) ? parte.options : [];
  return opcoes.filter(function (o) { return ehObjeto(o) && ehTexto(o.label); }).slice(0, vivo.LIMITES.opcoes)
    .map(function (o) { return o.label; });
}

// O result com erro e sem a lista de erros: o subtipo do SDK dito em portugues; o desconhecido vai como veio.
const SUBTIPOS = {
  error_max_turns: 'a sessão chegou ao limite de turnos',
  error_max_budget_usd: 'a sessão chegou ao limite de custo',
  error_during_execution: 'falha durante a execução',
};

// O texto do erro que a mesa mostra: os erros do result, o subtipo dele, ou a mensagem da excecao.
function textoDoErro(x) {
  if (ehObjeto(x) && x.type === 'result') {
    const erros = Array.isArray(x.errors) ? x.errors.filter(ehTexto) : [];
    if (erros.length) return erros.join('; ');
    if (!ehTexto(x.subtype)) return 'erro sem descrição';
    return Object.prototype.hasOwnProperty.call(SUBTIPOS, x.subtype) ? SUBTIPOS[x.subtype] : 'erro do SDK (' + x.subtype + ')';
  }
  const m = x && typeof x.message === 'string' ? x.message : String(x);
  return m.trim() || 'erro sem descrição';
}

/**
 * As sessoes do painel. `sdk` e o modulo do Agent SDK (painel-sdk.js); `aplicar(ev)` poe um evento no estado da tela e
 * o difunde; `ler(id)` da a mesa que o estado tem; `binario` e o claude do terminal (sem ele, o SDK usa o seu); `env`
 * e o ambiente do processo da sessao; `confiada(pasta)` diz se a pasta ja foi aceita no terminal.
 */
function criarSessoes(o) {
  const { sdk, aplicar, ler, binario } = o;
  const env = o.env || process.env;
  const confiada = o.confiada || function (pasta) { return confiadaNoTerminal(pasta, env); };
  const abertas = new Map();

  // A entrada que o gancho mandaria, enxugada e traduzida contra a mesa que o estado ja tem. `ajustar` mexe em cada
  // evento antes de aplicar (a mesa nova com origem 'painel', o pedido com o id dele).
  function notar(s, entrada, ajustar) {
    const nota = vivo.enxugar(Object.assign({ session_id: s.id, cwd: s.pasta }, entrada));
    if (!nota) return;
    for (const ev of vivo.traduzir(nota, ler(s.id) || null)) {
      if (ajustar) ajustar(ev);
      aplicar(ev);
    }
  }

  // ---------------------------------------------------------------- os pedidos (canUseTool)

  // O pedido mais antigo na mesa; sem pedido, a mesa que esperava volta a trabalhar.
  function seguir(s) {
    const p = s.pedidos[0];
    if (!p) {
      const m = ler(s.id);
      if (m && m.estado === 'precisa') aplicar({ tipo: 'estado', sessao: s.id, estado: 'trabalhando' });
      return;
    }
    const entrada = p.partes
      ? { hook_event_name: 'PreToolUse', tool_name: 'AskUserQuestion', tool_input: { questions: [p.partes[p.parte]] } }
      : { hook_event_name: 'PermissionRequest', tool_name: p.nome, tool_input: p.entrada };
    notar(s, entrada, function (ev) { if (ev.tipo === 'estado' && ev.pedido) ev.pedido.id = p.id; });
  }

  function pedirAoDono(s, nome, entrada, extra) {
    return new Promise(function (resolver) {
      if (s.fechada) { resolver({ behavior: 'deny', message: FECHADA }); return; }
      const e = ehObjeto(entrada) ? entrada : {};
      const partes = nome === 'AskUserQuestion' ? partesDe(e) : [];
      const p = { id: crypto.randomBytes(16).toString('hex'), nome, entrada: e, resolver,
        partes: partes.length ? partes : null, parte: 0, respostas: {} };
      s.pedidos.push(p);
      const sinal = extra && extra.signal;
      if (sinal && typeof sinal.addEventListener === 'function') {
        if (sinal.aborted) { desistir(s, p); return; }
        sinal.addEventListener('abort', function () { desistir(s, p); }, { once: true });
      }
      if (s.pedidos[0] === p) seguir(s);
    });
  }

  // O SDK desistiu do pedido: ele sai da fila e, se era o da mesa, o proximo entra.
  function desistir(s, p) {
    const i = s.pedidos.indexOf(p);
    if (i < 0) return;
    s.pedidos.splice(i, 1);
    p.resolver({ behavior: 'deny', message: DESISTIU });
    if (i === 0 && !s.fechada) seguir(s);
  }

  // A parte respondida; com todas, o pedido sai da fila e o agente recebe as respostas. A parte seguinte tem um id
  // novo: a aba que decidiu aplica a decisao da anterior quando o servidor confirma, e com o mesmo id ela responderia
  // na tela a parte que o agente ainda espera.
  function responderParte(s, p, resposta) {
    p.respostas[p.partes[p.parte].question] = resposta;
    p.parte += 1;
    if (p.parte < p.partes.length) { p.id = crypto.randomBytes(16).toString('hex'); seguir(s); return; }
    s.pedidos.shift();
    p.resolver({ behavior: 'allow', updatedInput: Object.assign({}, p.entrada, { answers: p.respostas }) });
    seguir(s);
  }

  // ---------------------------------------------------------------- o fluxo do SDK

  // A sessao acaba: a vaga volta, os pedidos sao negados e a mesa encerra (com a fala do `erro`, quando ha). `abortar`
  // para o processo do CLI: o fluxo que acabou sozinho nao precisa. Devolve false se ela ja tinha acabado.
  function encerrar(s, erro, abortar) {
    if (s.fechada) return false;
    s.fechada = true;
    abertas.delete(s.id);
    for (const p of s.pedidos.splice(0)) p.resolver({ behavior: 'deny', message: FECHADA });
    s.entrada.fechar();
    if (erro) {
      notar(s, { hook_event_name: 'Stop', last_assistant_message: 'A sessão parou com erro: ' +
        String(erro).replace(/[.\s]+$/, '') + '. Para seguir, abra uma sessão nova.' });
    }
    notar(s, { hook_event_name: 'SessionEnd' });
    if (abortar) s.ac.abort();
    return true;
  }

  function blocos(m) {
    const c = ehObjeto(m.message) && Array.isArray(m.message.content) ? m.message.content : [];
    return c.filter(ehObjeto);
  }

  // Uma mensagem do SDK. A de um subagente (parent_tool_use_id) fica de fora: a mesa mostra a sessao, nao o subagente.
  function receber(s, m) {
    if (!ehObjeto(m)) return;
    if (m.type === 'system' && m.subtype === 'init') {
      if (ehTexto(m.model)) aplicar({ tipo: 'sessao', sessao: s.id, modelo: m.model });
    } else if (m.type === 'assistant' && !m.parent_tool_use_id) {
      for (const b of blocos(m)) {
        if (b.type === 'tool_use' && typeof b.id === 'string') s.usos.set(b.id, { nome: b.name, entrada: b.input });
      }
    } else if (m.type === 'user' && !m.parent_tool_use_id) {
      const resultados = blocos(m).filter(function (b) { return b.type === 'tool_result'; });
      for (const b of resultados) {
        const uso = s.usos.get(b.tool_use_id);
        if (!uso) continue;
        s.usos.delete(b.tool_use_id);
        // A ferramenta negada ou que falhou nao mudou nada: so a que deu certo vira PostToolUse.
        if (b.is_error === true) continue;
        // O tool_use_result e da mensagem, nao de cada bloco: com dois resultados nao se sabe de qual, e a conta das
        // linhas fica de fora (o arquivo entra tocado, 0/0).
        notar(s, { hook_event_name: 'PostToolUse', tool_name: uso.nome, tool_input: uso.entrada,
          tool_response: resultados.length === 1 ? m.tool_use_result : undefined });
      }
    } else if (m.type === 'result') {
      if (typeof m.total_cost_usd === 'number') aplicar({ tipo: 'custo', sessao: s.id, custoUsd: m.total_cost_usd });
      if (m.is_error === true) encerrar(s, textoDoErro(m), true);
      else notar(s, { hook_event_name: 'Stop', last_assistant_message: typeof m.result === 'string' ? m.result : '' });
    }
  }

  async function consumir(s, fluxo) {
    try {
      for await (const m of fluxo) {
        if (s.fechada) break;
        receber(s, m);
      }
      encerrar(s, null, false);
    } catch (e) {
      encerrar(s, textoDoErro(e), true);
    }
  }

  // ---------------------------------------------------------------- o que as rotas chamam

  /**
   * Abre uma sessao na pasta com a 1a mensagem. Devolve { id } ou { recusa, motivo }. O { id } vem tambem quando o SDK
   * falha ao subir: a mesa ja existe e mostra o erro, e a sessao ja esta encerrada.
   */
  function abrir(pedido) {
    const e = ehObjeto(pedido) ? pedido : {};
    if (typeof e.pasta !== 'string' || !path.isAbsolute(e.pasta)) {
      return recusa('pasta-relativa', 'Use o caminho completo da pasta (por exemplo C:/Projetos/app)');
    }
    // A pasta resolvida (sem `..`): a mesma vai a confianca e ao cwd do SDK.
    const pasta = path.resolve(e.pasta);
    let info;
    try {
      info = fs.statSync(pasta);
    } catch (erro) {
      const codigo = (erro && erro.code) || 'erro';
      if (codigo === 'ENOENT' || codigo === 'ENOTDIR') {
        return recusa('pasta-inexistente', `A pasta ${pasta} não existe. Crie-a antes de abrir a sessão`);
      }
      return recusa('pasta-ilegivel',
        `Não dá para ler a pasta ${pasta} (${codigo}). Confira se o seu usuário tem permissão de leitura nela`);
    }
    if (!info.isDirectory()) {
      return recusa('pasta-arquivo', `${pasta} é um arquivo, não uma pasta. Use a pasta que o contém`);
    }
    const texto = typeof e.texto === 'string' ? e.texto.trim() : '';
    if (!texto) return recusa('texto-vazio', 'Escreva a primeira mensagem da sessão');
    if (texto.length > LIMITE_DO_TEXTO_INICIAL) {
      return recusa('texto-longo', `A primeira mensagem tem ${texto.length} caracteres, e o limite é ` +
        `${LIMITE_DO_TEXTO_INICIAL}. Encurte-a`);
    }
    if (!confiada(pasta)) {
      return recusa('pasta-nao-confiada', 'Esta pasta ainda não foi aberta no Claude Code do terminal. ' +
        'Abra-a lá uma vez, aceite a confiança, e tente de novo.');
    }
    if (abertas.size >= TETO_DE_SESSOES) {
      return recusa('teto', `Já há ${TETO_DE_SESSOES} sessões abertas pelo painel. ` +
        'Feche uma (botão Fechar na mesa dela) para abrir outra.');
    }

    // A vaga e reservada antes de qualquer espera: dois abrir seguidos nao passam do teto.
    const s = { id: crypto.randomUUID(), pasta, ac: new AbortController(), entrada: criarEntrada(), pedidos: [],
      usos: new Map(), fechada: false };
    abertas.set(s.id, s);
    // A mesa nasce antes do processo: a tela mostra a sessao enquanto o CLI sobe.
    notar(s, { hook_event_name: 'SessionStart' }, function (ev) { if (ev.tipo === 'sessao') ev.origem = 'painel'; });
    notar(s, { hook_event_name: 'UserPromptSubmit', prompt: texto });
    s.entrada.empurrar(texto);

    const options = {
      cwd: pasta,
      sessionId: s.id,
      abortController: s.ac,
      permissionMode: 'default',
      settingSources: ['user', 'project', 'local'],
      env: Object.assign({}, env, { SWORN_PAINEL_SESSAO: s.id }),
      canUseTool: function (nome, entrada, extra) { return pedirAoDono(s, nome, entrada, extra); },
    };
    if (binario) options.pathToClaudeCodeExecutable = binario;
    try {
      consumir(s, sdk.query({ prompt: s.entrada.fluxo, options }));
    } catch (erro) {
      encerrar(s, textoDoErro(erro), true);
    }
    return { id: s.id };
  }

  /** A escolha do dono no pedido da mesa: 'aprovar'/'negar' na permissao, o indice (ou a lista, no multiSelect) na pergunta. */
  function decidir(id, idDoPedido, escolha) {
    const s = abertas.get(id);
    if (!s) return recusa('sem-sessao');
    const p = s.pedidos[0];
    if (!p || p.id !== idDoPedido) return recusa('ja-decidido');
    if (!p.partes) {
      if (escolha !== 'aprovar' && escolha !== 'negar') return recusa('opcao-invalida');
      s.pedidos.shift();
      p.resolver(escolha === 'aprovar' ? { behavior: 'allow', updatedInput: p.entrada }
        : { behavior: 'deny', message: vivo.NEGADO });
      aplicar({ tipo: 'decisao', sessao: s.id, pedido: p.id, escolha });
      seguir(s);
      return { ok: true };
    }
    const parte = p.partes[p.parte];
    const lista = rotulos(parte);
    const valido = function (i) { return Number.isInteger(i) && i >= 0 && i < lista.length; };
    if (parte.multiSelect === true) {
      if (!Array.isArray(escolha) || !escolha.length || !escolha.every(valido) ||
          new Set(escolha).size !== escolha.length) return recusa('opcao-invalida');
      // Na ordem das opcoes, nao na dos cliques: a resposta e a fala dizem o mesmo que a tela.
      const ordem = escolha.slice().sort(function (a, b) { return a - b; });
      aplicar({ tipo: 'decisao', sessao: s.id, pedido: p.id, escolha: ordem });
      responderParte(s, p, ordem.map(function (i) { return lista[i]; }).join(', '));
      return { ok: true };
    }
    if (!valido(escolha)) return recusa('opcao-invalida');
    aplicar({ tipo: 'decisao', sessao: s.id, pedido: p.id, escolha });
    responderParte(s, p, lista[escolha]);
    return { ok: true };
  }

  /** O texto do dono: a resposta livre da pergunta, o motivo de negar a permissao, ou a proxima mensagem. */
  function responder(id, texto) {
    const s = abertas.get(id);
    if (!s) return recusa('sem-sessao');
    const t = typeof texto === 'string' ? texto.trim() : '';
    if (!t) return recusa('vazia');
    if (t.length > E.LIMITE_DA_RESPOSTA) {
      return recusa('longa', `A resposta tem ${t.length} caracteres, e o limite é ${E.LIMITE_DA_RESPOSTA}. Encurte-a`);
    }
    const p = s.pedidos[0];
    if (p && p.partes) {
      // Na pergunta de varias partes, o texto so responde a parte sem opcao (a que nao teria botao para responder).
      if (p.partes.length > 1 && rotulos(p.partes[p.parte]).length) {
        return recusa('varias-partes', `Esta pergunta tem ${p.partes.length} partes: responda pelos botões`);
      }
      aplicar({ tipo: 'mensagem', sessao: s.id, quem: 'dono', texto: t });
      responderParte(s, p, t);
      return { ok: true, como: 'pergunta' };
    }
    if (p) {
      s.pedidos.shift();
      p.resolver({ behavior: 'deny', message: t });
      aplicar({ tipo: 'mensagem', sessao: s.id, quem: 'dono', texto: t });
      seguir(s);
      return { ok: true, como: 'permissao' };
    }
    s.entrada.empurrar(t);
    notar(s, { hook_event_name: 'UserPromptSubmit', prompt: t });
    return { ok: true, como: 'mensagem' };
  }

  /** Fecha a sessao: o processo para, o pedido que esperava e negado e a mesa encerra. */
  function fechar(id) {
    const s = abertas.get(id);
    if (!s) return recusa('sem-sessao');
    encerrar(s, null, true);
    return { ok: true };
  }

  /** Fecha todas (o painel que desliga). Devolve quantas fechou. */
  function fecharTodas() {
    let n = 0;
    for (const s of Array.from(abertas.values())) if (encerrar(s, null, true)) n += 1;
    return n;
  }

  return { abrir, decidir, responder, fechar, fecharTodas, quantasAbertas: function () { return abertas.size; } };
}

module.exports = { criarSessoes, pastaConfiada, confiadaNoTerminal, LIMITE_DO_TEXTO_INICIAL, TETO_DE_SESSOES };
