#!/usr/bin/env node
'use strict';
// D972: o inspetor da revisao cega (`sworn:inspector`, ou `sworn-inspector` fora do Claude Code) roda no modelo do
// agents/inspector.md em toda ronda: o despacho que pede outro volta a ele (lib/juiz.js), pelo `updatedInput` do
// PreToolUse; nao decide permissao. "juizAcima": false no projeto.json deixa o pedido como veio.
// F4e: todo agente (`sworn:<nome>` ou `sworn-<nome>`, e o de fora do sworn) leva no fim do pedido o guia oficial do
// modelo que vai roda-lo (lib/guias-modelo.js), uma vez so; "guiaDoModelo": false desliga. O modelo sai na ordem da
// doc oficial dos subagentes (familiaDoDespacho): o `model` do despacho, o da definicao, a variavel
// CLAUDE_CODE_SUBAGENT_MODEL, a sessao; com CLAUDE_CODE_SUBAGENT_MODEL_FORCE ligada, a variavel vale antes de tudo.
// A definicao do agente de fora: a do projeto (.claude/agents), depois a do usuario (a pasta agents do
// CLAUDE_CONFIG_DIR, ou da ~/.claude), depois a do embutido conhecido; sem definicao achada, so o pedido ou a variavel
// forcada dizem o modelo. A bifurcacao (fork) e o nome torto passam como vieram. Limite: o agente da politica
// gerenciada, o do --agents da linha de comando e o de outro plugin nao se leem daqui.
// D945: no modo auto do Claude Code ("permission_mode": "auto") nada se reescreve: o modelo do juiz sai numa negacao
// curta que pede o despacho de novo com ele, e o guia vai ao subagente pelo abrir-subagente.js (SubagentStart).
// D1033 (#72): essa negacao so vale no Claude Code de antes do 2.1.353 (que consertou o modo auto) ou de versao que
// nao se leu na transcricao (lib/modo-auto.js); do 2.1.353 em diante o modo auto segue o caminho dos outros modos.
// D946: o guia vai pela abertura em todo modo no Claude Code; so pela ponte ou sem a sessao ele segue no pedido.
// A abertura so sabe o tipo: dois despachos do mesmo tipo em modelos diferentes em 30 s deixam o tipo sem guia na
// abertura (MISTO) e o novo leva o seu no pedido; o primeiro pode abrir sem guia, nunca com o de outro modelo.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const io = require('./lib/io.js');
const config = require('./lib/config.js');
const juiz = require('./lib/juiz.js');
const guias = require('./lib/guias-modelo.js');
const agentes = require('./lib/agentes.js');
const estado = require('./lib/estado.js');

const RAIZ_DO_PLUGIN = path.join(__dirname, '..');
const INSPETOR = /^(?:sworn:inspector|sworn-inspector)$/;
const DO_SWORN = /^sworn[:-]([a-z0-9][a-z0-9-]*)$/;
const NOME = /^[A-Za-z0-9][A-Za-z0-9_.:-]*$/;
// os embutidos do Claude Code e o `model` de cada um: null segue a variavel e a sessao; inherit, so a sessao
const EMBUTIDOS = new Map([['general-purpose', null], ['claude', null], ['Explore', 'inherit'], ['Plan', 'inherit'],
  ['claude-code-guide', 'haiku'], ['web-fetch', 'haiku'], ['statusline-setup', 'sonnet']]);

/** O `model` do agents/<nome>.md do plugin, ou null (sem o arquivo, sem a chave). */
function modeloDoAgente(nome) {
  try {
    return agentes.frontmatter(fs.readFileSync(path.join(RAIZ_DO_PLUGIN, 'agents', nome + '.md'), 'utf8')).campos.model || null;
  } catch (e) { // fail-open: sem o arquivo do agente, o guia segue o pedido, a variavel ou a sessao (ele nunca nega)
    return null;
  }
}

/**
 * O `model` da definicao do agente de fora do sworn: o valor, null quando a definicao achada nao o declara, ou
 * undefined sem definicao achada. Uma pasta, ou um arquivo de agente nela, que nao se le pode ter o agente: undefined.
 */
function modeloDeFora(nome, raiz, env) {
  const pastas = [path.join(String(raiz), agentes.PASTA[0], agentes.PASTA[1]),
    path.join(env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'agents')];
  for (const dir of pastas) {
    const lida = agentes.listarPasta(dir);
    if (lida.erro || lida.agentes.some(function (a) { return a.erro; })) return undefined;
    const achado = lida.agentes.find(function (a) { return a.nome === nome; });
    if (achado) return achado.model;
  }
  return EMBUTIDOS.has(nome) ? EMBUTIDOS.get(nome) : undefined;
}

// A abertura (SubagentStart) so sabe o tipo do agente, nao o modelo: um guia guardado ha menos de JANELA_MS pode ser
// de um despacho do mesmo tipo que ainda nao abriu. Outra familia ali deixa o tipo em MISTO (nenhum guia na abertura).
const JANELA_MS = 30 * 1000;
const MISTO = '*';

/** O valor da chave propria (um tipo chamado `toString` nao le o membro herdado), ou `vazio`. */
function proprio(mapa, nome, vazio) {
  return mapa && Object.prototype.hasOwnProperty.call(mapa, nome) ? mapa[nome] : vazio;
}

/**
 * D945: guarda no estado da sessao a familia do guia do subagente `nome` (o abrir-subagente.js a le na abertura), ou a
 * tira com `familia` vazia. D946: com a hora (`guiaQuando`); outra familia do mesmo tipo dentro da janela vira MISTO,
 * e o despacho leva o guia no pedido: o subagente nunca abre com o guia de outro modelo. So grava quando muda (ou para
 * renovar a hora): o despacho de sempre nao trava o arquivo da sessao. Falha: o subagente abre sem o guia (fail-open,
 * o guia e acessorio). Devolve true quando o guia desta familia ficou para a abertura: a negacao so promete esse.
 */
function guardarGuia(sessaoId, nome, familia) {
  const quer = familia || '';
  const agora = Date.now();
  function decidir(s) {
    const atual = proprio(s.guiaDoSubagente, nome, '');
    const idade = agora - (Number(proprio(s.guiaQuando, nome, 0)) || 0);
    const recente = idade < JANELA_MS; // hora no futuro (relogio para tras): recente, o lado seguro
    const alvo = atual && atual !== quer && recente ? MISTO : quer;
    return { alvo, ficou: alvo === quer, igual: atual === alvo && (!alvo || idade < JANELA_MS / 2) };
  }
  try {
    // a leitura sem a trava so poupa a gravacao quando nada muda; a decisao sai do estado relido dentro da trava,
    // porque os despachos da mesma resposta rodam este gancho em paralelo
    const antes = decidir(estado.ler(sessaoId));
    if (antes.igual) return antes.ficou;
    let ficou = false;
    estado.alterar(sessaoId, function (s) {
      const d = decidir(s);
      ficou = d.ficou;
      if (d.igual) return s;
      s.guiaDoSubagente = s.guiaDoSubagente || {};
      s.guiaQuando = s.guiaQuando || {};
      if (d.alvo) { s.guiaDoSubagente[nome] = d.alvo; s.guiaQuando[nome] = agora; }
      else { delete s.guiaDoSubagente[nome]; delete s.guiaQuando[nome]; }
      return s;
    });
    return ficou;
  } catch (err) { return false; /* fail-open: sem o guia guardado */ }
}

/** A negacao do modo auto: o modelo certo e, so quando o guia ficou guardado para a abertura, o aviso dele. */
function motivoDoJuiz(model, comGuia) {
  return 'sworn - o inspetor da revisao roda no modelo da definicao dele: despache este agente de novo sem o campo ' +
    'model (ou com model: "' + model + '"), o resto igual. No modo auto deste Claude Code (anterior ao 2.1.353, ou de ' +
    'versao que o sworn nao leu) o sworn nao muda a chamada por conta propria (uma chamada mudada pelo gancho faz o ' +
    'modo auto recusar esta e as outras da mesma resposta)' +
    (comGuia ? '; o guia do modelo chega ao agente quando ele abrir.' : '.');
}

io.blindar(function () {
  io.lerEntrada(function (e) {
    const pedido = e.tool_input || {};
    const nome = String(pedido.subagent_type || '') || 'general-purpose';
    if (nome === 'fork' || !NOME.test(nome)) return io.permitir();
    const tipo = DO_SWORN.exec(nome);
    const raiz = config.raizDoProjeto(e.cwd || process.cwd());
    const projeto = config.carregarProjeto(raiz);
    const sessao = juiz.modeloDaSessao(e.transcript_path);
    const novo = Object.assign({}, pedido);
    if (INSPETOR.test(nome) && !(projeto && projeto.juizAcima === false)) {
      const alvo = juiz.modeloDoInspetor(pedido.model, modeloDoAgente('inspector'));
      if (alvo) novo.model = alvo;
    }
    let familia = '';
    if (!(projeto && projeto.guiaDoModelo === false)) {
      const padrao = tipo ? modeloDoAgente(tipo[1]) : modeloDeFora(nome, raiz, process.env);
      familia = guias.familiaDoDespacho(novo.model, padrao, sessao,
        { env: process.env, semDefinicao: padrao === undefined });
      const guia = familia ? guias.bloco(RAIZ_DO_PLUGIN, familia) : '';
      if (guia) novo.prompt = guias.comGuia(pedido.prompt, guia);
    }
    // D945 (estudo A): no modo auto do Claude Code, o despacho reescrito perde o veredito do modo auto, e as outras
    // chamadas da mesma resposta tambem (o modelo reenvia cada uma). Ali nada se reescreve: o guia fica no estado da
    // sessao, por tipo, e o abrir-subagente.js o leva na abertura do subagente; o modelo do juiz sai numa negacao
    // curta, so desta chamada. Sem session_id nao ha onde guardar o guia, mas a negacao do modelo vale do mesmo jeito.
    // D946 (D944, alavanca a1): fora do modo auto tambem, no Claude Code: o guia no fim do pedido ficava no contexto
    // da conversa principal, arrastado por todas as chamadas seguintes. Pela ponte (o OpenCode nao dispara
    // SubagentStart) ou com o estado que nao grava, o guia segue no fim do pedido, e o guardado do tipo sai.
    // D1033 (#72): o Claude Code 2.1.353 consertou o modo auto; dele em diante o despacho segue o caminho de fora do
    // modo auto (o modelo pelo updatedInput, o guia pela abertura). `auto` aqui e so o modo auto que ainda recusa a
    // chamada mudada: o de antes do conserto, ou o de versao que nao se leu (lib/modo-auto.js).
    const temSessao = typeof e.session_id === 'string' && !!e.session_id;
    const auto = require('./lib/modo-auto.js').recusaMudanca(e);
    const naAbertura = temSessao && (auto || process.env.SWORN_PONTE !== '1');
    const comGuia = novo.prompt !== pedido.prompt;
    const guardou = naAbertura && guardarGuia(e.session_id, nome, comGuia ? familia : null);
    if (auto) {
      if (novo.model !== pedido.model) {
        return io.negarFerramenta(motivoDoJuiz(novo.model, comGuia && guardou));
      }
      return io.permitir();
    }
    if (guardou) novo.prompt = pedido.prompt;
    else if (temSessao && !naAbertura) guardarGuia(e.session_id, nome, null);
    if (novo.model === pedido.model && novo.prompt === pedido.prompt) return io.permitir();
    return io.permitir({ hookSpecificOutput: { hookEventName: 'PreToolUse', updatedInput: novo } });
  });
});
