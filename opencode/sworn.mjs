// Pedido 6, Etapa 3 (D755): o sworn no OpenCode. O OpenCode nao roda gancho por comando, so plugin no processo dele.
// Este plugin leva cada gancho a ponte.js (o lib/harness.js normaliza; o portao de hoje roda num node a parte) e
// aplica a decisao do jeito do OpenCode, como a sonda da s271 mostrou:
// - negar (PreToolUse): throw com o motivo, que o modelo recebe como erro da ferramenta;
// - contexto da abertura e do turno: no sistema (experimental.chat.system.transform), a cada chamada ao modelo; a
//   abertura roda uma vez por sessao e fica guardada aqui; a compactacao (experimental.session.compacting) a roda de
//   novo, como `compact`, e a poe no resumo;
// - contexto do pos-ferramenta: no fim da saida da ferramenta;
// - segurar (prompt): throw no chat.message (a provar na Etapa 5);
// - bloquear (Stop): o OpenCode nao tem fim de turno que segure; o motivo volta como prompt novo, na sessao de topo.
//   #55 (D1030): no fim do passo com reason "stop" (a parte step-finish), com o fecho rodando sincrono e o reenvio no
//   mesmo passo, o `opencode run` sozinho segura o turno (sonda na 1.19.5: 9 de 9); o session.idle e a reserva;
// - esforco do inspetor (D1023): um nivel acima do da sessao, no chat.params (1.x) e no `context` (2.x);
// - aviso (systemMessage): sem canal ao usuario aqui (vai a matriz).
// Falha da ponte ou do client do OpenCode libera (R6) e fica dita no stderr, como no ponte.js. O .opencode/plugins/sworn.js do projeto,
// gravado pelo instalar.js, so reexporta o default deste arquivo (`export { default } from ...`): o objeto do criarV2,
// que serve a 2.x pelo setup e a 1.x pelo server (o SwornPlugin nomeado fica para quem importa direto).
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const require = createRequire(import.meta.url);
const ponte = require('../scripts/ponte.js');
const harnessLib = require('../scripts/lib/harness.js');
const { comandoDoInstalar } = require('../scripts/instalar.js');
const config = require('../scripts/lib/config.js');
const { esforcoAcima } = require('../scripts/lib/esforco.js');

// R1 s294: a falha calada some uma sessao inteira (o EPERM da s283); dita, o usuario ve o portao que nao rodou.
// s296 (D763): diz o que fazer, e o erro sem message (texto lancado, objeto do SDK) sai inteiro, nunca "(undefined)".
const SEM_PORTAO = 'o gancho seguiu sem o portao. Para ver o que roda: ' +
  comandoDoInstalar(fileURLToPath(new URL('..', import.meta.url)), '--conferir opencode');
function motivo(e) {
  if (e && e.message) return e.message;
  try { return (e && typeof e === 'object' && JSON.stringify(e)) || String(e); } catch (x) { return 'erro sem texto'; }
}
const dizer = (onde, e, efeito = SEM_PORTAO) => process.stderr.write('sworn: ' + onde + ' falhou (' + motivo(e) +
  '); ' + efeito + '\n');
// Revisao 0.100.1: o fim de turno que nao se conferiu diz o efeito no turno, nao so que algo falhou.
const TURNO_SEM_FECHO = 'este turno fechou sem a conferencia do fecho. ' + SEM_PORTAO.replace(/^o gancho seguiu sem o portao\. /, '');
const SEM_ESCUTA = 'o portao de fecho nao confere mais o fim dos turnos deste processo. Reinicie o OpenCode para religa-lo.';
// `criar` junta o contexto ao fim da saida da ferramenta com esta juntura; o adaptador da 2.x a corta de volta.
const JUNTURA = '\n\n';

const SEM_ESFORCO = 'a revisao cega roda no nivel da sessao.';

/** As `opcoes` numa camada so: { t: { teto: 1 } } vira { 't.teto': 1 }. */
function folhas(opcoes, antes = '') {
  return Object.assign({}, ...Object.entries(opcoes).map(([k, v]) => (
    v && typeof v === 'object' && !Array.isArray(v) ? folhas(v, antes + k + '.') : { [antes + k]: v })));
}

/**
 * O nivel que as `opcoes` da chamada ja trazem, entre os `niveis` do modelo: '' sem nenhum, e 'outro' (que nao sobe) com
 * um fora da lista. So conta a opcao que muda de um nivel para outro: a que e igual em todos nao diz o nivel.
 */
function nivelNasOpcoes(niveis, opcoes) {
  const nomes = Object.keys(niveis);
  const planos = nomes.map((n) => folhas(niveis[n]));
  const tem = folhas(opcoes);
  const chaves = planos.flatMap(Object.keys).filter((k) => planos.some((p) => !isDeepStrictEqual(p[k], planos[0][k])));
  if (!chaves.some((k) => k in tem)) return '';
  return nomes.find((n, i) => chaves.every((k) => isDeepStrictEqual(tem[k], planos[i][k]))) || 'outro';
}

/**
 * D1023: poe nas `opcoes` da chamada do inspetor as do nivel acima do `atual`, entre os `niveis` do modelo ({nome:
 * opcoes do provedor}). Sem nivel escolhido o provedor usa o padrao dele, que aqui conta como medium.
 */
function subirEsforco(diretorio, atual, niveis, opcoes) {
  const projeto = config.carregarProjeto(config.raizDoProjeto(diretorio));
  if (projeto && projeto.juizAcima === false) return;
  Object.assign(opcoes, niveis[esforcoAcima(atual || 'medium', Object.keys(niveis))]);
}

/**
 * O plugin com a ponte dada (`rodar(harness, script, entrada)` -> stdout da ponte); o teste troca a ponte e a leitura
 * do hooks.json.
 */
export function criar(rodar, lerGanchos = ponte.lerGanchos) {
  return async function ({ client, directory }) {
    let ganchos = {};
    try { ganchos = lerGanchos(); } catch (e) { dizer('o hooks/hooks.json do sworn', e); }
    const scripts = {};
    for (const [gancho, eventos] of Object.entries(harnessLib.EVENTOS.opencode)) {
      scripts[gancho] = [];
      for (const ev of eventos) {
        for (const s of ponte.scriptsDe(ganchos, ev)) if (!scripts[gancho].includes(s)) scripts[gancho].push(s);
      }
    }
    // A decisao junta; `falhou` diz se algum script falhou (a abertura nao guarda o resultado da falha).
    const decidir = (gancho, bruta) => {
      const decisoes = [];
      let falhou = false;
      for (const script of scripts[gancho] || []) {
        try {
          const saida = rodar('opencode', script, Object.assign({ hook_event_name: gancho, cwd: directory }, bruta));
          if (saida) decisoes.push(JSON.parse(saida));
        } catch (e) { falhou = true; dizer('a ponte no ' + script, e); }
      }
      return Object.assign(decisoes.length ? harnessLib.juntar(decisoes) : {}, falhou ? { falhou } : {});
    };
    const abertura = new Map();
    const turno = new Map();
    // D1022 (#52): o motivo do fecho reenviado volta pelo chat.message; aqui ele se reconhece, por sessao.
    const reenviado = new Map();
    const filhas = new Map(); // sessao -> e filha (subagente)?
    // Sessoes cujo ultimo passo o fim do passo ja conferiu: o session.idle dele nao repete. A mensagem seguinte da
    // sessao (o reenvio do fecho ou o pedido novo) encerra a marca: o que vem depois dela ainda nao foi conferido.
    const conferido = new Set();
    const reenviar = async (id, texto, enviar) => {
      reenviado.set(id, texto);
      try {
        const r = await enviar.call(client.session, { path: { id }, body: { parts: [{ type: 'text', text: texto }] } });
        if (r && r.error) throw r.error; // o erro HTTP, como no `consultar`
      } catch (e) {
        reenviado.delete(id);
        dizer('o reenvio do motivo do fecho', e, 'o portao de fecho barrou, mas o motivo nao chegou ao modelo. ' +
          'Mande-o na conversa: ' + texto);
      }
    };
    const consultar = async (id) => {
      const s = await client.session.get({ path: { id } });
      // O SDK devolve o erro HTTP em `error`, sem lancar.
      if (!s || !s.data) throw new Error(s && s.error ? JSON.stringify(s.error) : 'sem resposta');
      return s.data;
    };
    const ehFilha = async (id) => {
      if (!id) return false;
      if (!filhas.has(id)) {
        try { filhas.set(id, Boolean((await consultar(id)).parentID)); } catch (e) {
          dizer('a consulta da sessao (session.get)', e, 'se esta mensagem e de um subagente, ela entra na lista de pedidos do dono.');
          return false;
        }
      }
      return filhas.get(id);
    };

    return {
      'experimental.chat.system.transform': async (input, output) => {
        const id = input && input.sessionID;
        // s296 (D763): sem sessao (o Agent.generate do OpenCode 1.18.15, fora da conversa) nada roda nem se guarda.
        if (!id) return;
        let inicio = abertura.get(id);
        if (!abertura.has(id)) {
          const d = decidir('experimental.chat.system.transform', { input });
          inicio = d.contexto;
          // s296 (D763): a abertura que falhou nao se guarda: a chamada seguinte ao modelo tenta de novo.
          if (!d.falhou) abertura.set(id, inicio);
        }
        if (!output || !Array.isArray(output.system)) return;
        for (const t of [inicio, turno.get(id)]) if (t) output.system.push(t);
      },
      // D786 passo 4: antes de compactar, a abertura do compact (que manda reler o handoff gravado na sessao) entra no
      // resumo e passa a ser a abertura do sistema, como o SessionStart `compact` do Claude Code.
      'experimental.session.compacting': async (input, output) => {
        const id = input && input.sessionID;
        if (!id) return;
        const d = decidir('experimental.session.compacting', { input });
        if (!d.contexto) return;
        if (!d.falhou) abertura.set(id, d.contexto);
        if (output && Array.isArray(output.context)) output.context.push(d.contexto);
      },
      'chat.message': async (input, output) => {
        const id = input && input.sessionID;
        conferido.delete(id);
        // O reenvio continua o turno que o fecho segurou: abrir outro apagaria a marca de que ele ja barrou.
        const partes = (output && Array.isArray(output.parts) && output.parts) || [];
        if (reenviado.has(id) && partes.some((p) => p && p.text === reenviado.get(id))) { reenviado.delete(id); return; }
        const d = decidir('chat.message', Object.assign({ input, output }, (await ehFilha(id)) ? { subagente: true } : {}));
        turno.set(id, d.contexto);
        if (d.segurar !== undefined) throw new Error(d.segurar);
      },
      // A sonda na 1.19.5 nao viu a variant do pai na entrada do gancho: o nivel de agora e o que ja vem nas opcoes.
      'chat.params': async (input, output) => {
        try {
          if (input.agent !== 'sworn-inspector') return;
          const niveis = (input.model && input.model.variants) || {};
          subirEsforco(directory, nivelNasOpcoes(niveis, output.options), niveis, output.options);
        } catch (e) { dizer('o nivel de esforco do inspetor', e, SEM_ESFORCO); }
      },
      'tool.execute.before': async (input, output) => {
        const d = decidir('tool.execute.before', { tool_name: input && input.tool, input, output });
        if (d.negar !== undefined) throw new Error(d.negar);
      },
      'tool.execute.after': async (input, output) => {
        const d = decidir('tool.execute.after', { tool_name: input && input.tool, input, output });
        if (!d.contexto || !output) return;
        // R1 s294: ferramenta sem saida recebe so o contexto (o String() punha "undefined" na frente).
        output.output = output.output == null ? d.contexto : String(output.output) + JUNTURA + d.contexto;
      },
      event: async ({ event }) => {
        if (event && event.type === 'session.deleted') {
          const apagada = event.properties && event.properties.info && event.properties.info.id;
          abertura.delete(apagada);
          turno.delete(apagada);
          reenviado.delete(apagada);
          filhas.delete(apagada);
          conferido.delete(apagada);
          return;
        }
        // #55: so a sessao que este processo viu abrir como de topo (o chat.message ja a consultou), e nenhuma espera
        // antes do reenvio: depois de uma, o `opencode run` ja saiu do laco e o motivo nao chega.
        const parte = event && event.type === 'message.part.updated' && event.properties && event.properties.part;
        if (parte && parte.type === 'step-finish' && parte.reason === 'stop' && filhas.get(parte.sessionID) === false &&
            typeof client.session.promptAsync === 'function') {
          conferido.add(parte.sessionID);
          const d = decidir('session.idle', { properties: { sessionID: parte.sessionID } });
          if (d.bloquear !== undefined) await reenviar(parte.sessionID, d.bloquear, client.session.promptAsync);
          return;
        }
        if (!event || event.type !== 'session.idle') return;
        const id = event.properties && event.properties.sessionID;
        if (conferido.delete(id)) return;
        let s;
        try {
          s = await consultar(id);
        } catch (e) { dizer('a consulta da sessao (session.get)', e, TURNO_SEM_FECHO); return; }
        if (s.parentID) return;
        const d = decidir('session.idle', { properties: event.properties });
        if (d.bloquear !== undefined) await reenviar(id, d.bloquear, client.session.prompt);
      }
    };
  };
}

export const SwornPlugin = criar(ponte.rodar);

// Pendencia #27 (2026-12-16): o OpenCode 2.x (2.5.1) so carrega `export default { id, setup(ctx) }` (o log dizia
// "Plugin must export a default definition"). Os ganchos chegam pelo ctx, um evento so e mutavel por gancho, e o ctx nao
// tem `client`. O adaptador abaixo leva cada evento a forma da 1.x e chama os mesmos ganchos de `criar`, para a ponte e
// o lib/harness.js seguirem iguais. Formatos das sondas na 2.5.1 (RELATORIO-OC2.md):
// - ferramenta: {tool, sessionID, id, input}; o after traz {status, result: {output, content[]}}; o OpenCode renomeou
//   bash->shell, task->subagent, apply_patch->patch, e le `path ?? filePath` (a mesma tabela do binario dele);
// - system do `context` e do `compaction`: lista de {type:'text', text}; prompt: {sessionID, prompt: {text}};
// - fim de turno: o evento session.execution.succeeded (nao ha session.idle); session.get({sessionID}) traz o parentID
//   da sessao filha; session.prompt({sessionID, text}) reenvia.
/** O chamado da 2.x -> {tool, args} da 1.x (a tabela fica no lib/harness.js, que a transcricao tambem usa). */
const ferramentaDa1x = (e) => harnessLib.daOpencode2(e.tool, e.input);

/** A saida da ferramenta na 2.x (texto, {output} do shell, {content} do read ou so o content[]) -> texto, ou nada. */
function textoDaSaida(r) {
  if (!r || typeof r !== 'object') return undefined;
  const o = r.output;
  if (typeof o === 'string') return o;
  if (o && typeof o === 'object') {
    if (typeof o.output === 'string') return o.output;
    if (typeof o.content === 'string') return o.content;
  }
  if (Array.isArray(r.content)) return r.content.filter((c) => c && c.type === 'text').map((c) => c.text).join('\n');
  return undefined;
}

const comoTexto = (t) => ({ type: 'text', text: t });

// Sonda 5 (2.5.1): o `subagent` volta na hora ({sessionID, status: 'running'}) e o texto do filho chega depois, numa
// mensagem de usuario <background-result kind="subagent" sessionID="..." state="...">texto</background-result>, que so
// o gancho `context` ve. Ela vira o resultado do `task` da 1.x, que o lib/harness.js ja leva a SubagentHandback.
const RESULTADO_DE_FUNDO = /<background-result\b(?=[^>]*\bkind="subagent")(?=[^>]*\bsessionID="([^"]*)")[^>]*>\r?\n?([\s\S]*?)\r?\n?<\/background-result>/g;

/** A sessao do filho na saida do `subagent` (output.sessionID ou metadata.sessionID), ou nada. */
function filhoDaSaida(r) {
  if (!r || typeof r !== 'object') return undefined;
  for (const o of [r.output, r.metadata]) if (o && typeof o === 'object' && typeof o.sessionID === 'string') return o.sessionID;
  return undefined;
}

/**
 * Os resultados de subagente nas mensagens de usuario depois da ultima do assistente: os que o modelo ainda nao leu.
 * Os de antes ja viraram handback (ou sao de um processo anterior, num `--continue`), e nao se repetem.
 */
function resultadosDeFundo(mensagens) {
  if (!Array.isArray(mensagens)) return [];
  let i = mensagens.length;
  while (i > 0 && !(mensagens[i - 1] && mensagens[i - 1].role === 'assistant')) i -= 1;
  const achados = [];
  for (const m of mensagens.slice(i)) {
    if (!m || m.role !== 'user' || !Array.isArray(m.content)) continue;
    for (const c of m.content) {
      if (!c || c.type !== 'text' || typeof c.text !== 'string') continue;
      // Revisao 0.100.1: uma parte de texto pode trazer mais de um resultado (dois filhos que acabam juntos).
      for (const r of c.text.matchAll(RESULTADO_DE_FUNDO)) achados.push({ chave: (m.id || '') + '|' + r[1] + '|' + r[2].length, filho: r[1], texto: r[2] });
    }
  }
  return achados;
}

/** O plugin da 2.x com a ponte dada; o teste troca a ponte e a leitura do hooks.json, como no `criar`. */
export function criarV2(rodar, lerGanchos = ponte.lerGanchos) {
  return {
    id: 'sworn',
    // O 1.19.5 le o default antes dos nomeados e recusa o arquivo inteiro se o default nao tiver `server()` ("must
    // default export an object with server()"): o mesmo objeto serve as duas versoes, e o stub so exporta o default.
    server: criar(rodar, lerGanchos),
    async setup(ctx) {
      // O `client` da 1.x, por cima do ctx.session: so o que o gancho `event` de `criar` usa.
      const client = { session: {
        get: async ({ path: { id } }) => ({ data: await ctx.session.get({ sessionID: id }) }),
        prompt: async ({ path: { id }, body }) => ctx.session.prompt({ sessionID: id,
          text: body.parts.map((p) => p.text).join('\n') })
      } };
      const v1 = await criar(rodar, lerGanchos)({ client, directory: ctx.location && ctx.location.directory });

      const filhos = new Map(); // sessao do filho -> os args do task (subagent_type, description, prompt)
      const vistos = new Set();
      // Revisao 0.100.1: contexto sem onde entrar (chamada sem system, resultado que nao e objeto) espera aqui, por
      // sessao, e vai uma vez so no system da chamada seguinte ao modelo.
      const guardados = new Map();
      const guardar = (id, t) => guardados.set(id, (guardados.get(id) || []).concat(t));
      const subir = async (e) => {
        if (e.agent !== 'sworn-inspector' || !e.model) return;
        const { data } = await ctx.model.list();
        const m = data.find((x) => x.providerID === e.model.providerID && x.id === e.model.id);
        const niveis = Object.fromEntries(((m && m.variants) || []).filter((v) => v.settings).map((v) => [v.id, v.settings]));
        const variant = e.model.variant === 'default' ? '' : e.model.variant;
        subirEsforco(ctx.location && ctx.location.directory, variant || nivelNasOpcoes(niveis, e.options), niveis, e.options);
      };
      await ctx.session.hook('context', async (e) => {
        try { await subir(e); } catch (err) { dizer('o nivel de esforco do inspetor', err, SEM_ESFORCO); }
        const extras = [];
        for (const r of resultadosDeFundo(e.messages)) {
          if (vistos.has(r.chave)) continue;
          const antes = '<task id="' + r.filho + '">\n<task_result>\n' + r.texto + '\n</task_result>\n</task>';
          const fim = { output: antes };
          await v1['tool.execute.after']({ tool: 'task', sessionID: e.sessionID, callID: 'fundo-' + r.filho,
            args: filhos.get(r.filho) || {} }, fim);
          if (typeof fim.output === 'string' && fim.output !== antes) extras.push(fim.output.slice(antes.length + JUNTURA.length));
          vistos.add(r.chave);
        }
        const saida = { system: [] };
        await v1['experimental.chat.system.transform']({ sessionID: e.sessionID, agent: e.agent }, saida);
        if (!Array.isArray(e.system)) { if (extras.length) guardar(e.sessionID, extras); return; }
        const esperando = guardados.get(e.sessionID) || [];
        guardados.delete(e.sessionID);
        for (const t of saida.system.concat(esperando, extras)) e.system.push(comoTexto(t));
      });
      // A 2.x nao tem o `context` do resumo da 1.x: a abertura do compact vai ao system da chamada que resume, e
      // `criar` a guarda para as chamadas seguintes.
      await ctx.session.hook('compaction', async (e) => {
        const saida = { context: [] };
        await v1['experimental.session.compacting']({ sessionID: e.sessionID }, saida);
        if (Array.isArray(e.system)) for (const t of saida.context) e.system.push(comoTexto(t));
      });
      // O segurar vira throw, como na 1.x; a 2.5.1 recusa o prompt (a sonda viu "UnexpectedStatus: 500", sem o motivo).
      await ctx.session.hook('prompt', async (e) => {
        const texto = e.prompt && typeof e.prompt.text === 'string' ? e.prompt.text : '';
        try {
          await v1['chat.message']({ sessionID: e.sessionID, messageID: e.messageID }, { parts: [comoTexto(texto)] });
        } catch (err) {
          // Revisao 0.100.1: o motivo vai ao stderr, ja que a 2.5.1 so mostra o 500.
          process.stderr.write('sworn: o turno foi segurado: ' + motivo(err) + '\n');
          throw err;
        }
      });
      await ctx.tool.hook('execute.before', async (e) => {
        const { tool, args } = ferramentaDa1x(e);
        await v1['tool.execute.before']({ tool, sessionID: e.sessionID, callID: e.id }, { args });
      });
      await ctx.tool.hook('execute.after', async (e) => {
        const { tool, args } = ferramentaDa1x(e);
        if (tool === 'task' && filhoDaSaida(e.result)) filhos.set(filhoDaSaida(e.result), args);
        const antes = textoDaSaida(e.result);
        const saida = { output: antes };
        await v1['tool.execute.after']({ tool, sessionID: e.sessionID, callID: e.id, args }, saida);
        if (saida.output === antes || typeof saida.output !== 'string') return;
        // `criar` poe o contexto no fim da saida; aqui ele vai como mais um bloco do resultado, que o modelo le.
        const extra = antes == null ? saida.output : saida.output.slice(String(antes).length + JUNTURA.length);
        if (!e.result || typeof e.result !== 'object') { guardar(e.sessionID, [extra]); return; }
        if (Array.isArray(e.result.content)) e.result.content.push(comoTexto(extra));
        else e.result.content = [comoTexto(extra)];
      });

      const parar = new AbortController();
      (async () => {
        for await (const x of ctx.event.subscribe({ signal: parar.signal })) {
          // O evento do subscribe traz `data` direto nele (o teste 1 no 2.5.1 viu `properties` vazio); a 2.x
          // tambem tem a forma `properties.data`, aceita aqui.
          if (!x) continue; // Revisao 0.100.1: um evento nulo nao derruba a escuta (e o fecho com ela).
          const d = (x.properties && x.properties.data) || x.data || {};
          let ev;
          if (x.type === 'session.execution.succeeded') ev = { type: 'session.idle', properties: { sessionID: d.sessionID } };
          // atalho: o nome do evento de sessao apagada na 2.x nao foi visto na sonda. limite: so limpa a memoria do plugin.
          // trocar quando: uma sonda mostrar o nome certo.
          else if (x.type === 'session.deleted' || x.type === 'session.removed') {
            ev = { type: 'session.deleted', properties: { info: { id: d.sessionID || d.id } } };
          }
          // Sem await: o reenvio do fecho abre um turno novo, e a escuta segue enquanto ele roda.
          if (ev) v1.event({ event: ev }).catch((err) => dizer('a conferencia do fim do turno', err, TURNO_SEM_FECHO));
        }
        // Revisao 0.100.1: a escuta que acaba sem erro tambem desliga o fecho; calada, ninguem saberia.
        if (!parar.signal.aborted) process.stderr.write('sworn: a escuta de eventos do OpenCode acabou; ' + SEM_ESCUTA + '\n');
      })().catch((err) => { if (!parar.signal.aborted) dizer('a escuta de eventos do OpenCode', err, SEM_ESCUTA); });
      return () => parar.abort();
    }
  };
}

export default criarV2(ponte.rodar);
