#!/usr/bin/env node
'use strict';
// H6a (15.1, D891): o recibo de cada rodada de teste e a saida enxuta. No PostToolUse do shell (dentro do
// depois-do-shell.js), o comando de teste que saiu com 0 vira um recibo no estado da sessao; o verde de um executor da
// tabela (lib/saida-enxuta.js), grande e sem pipe, chega ao modelo so com o resumo e o caminho do log inteiro, que fica
// em .sworn/provas/ (o transcript guarda so a saida trocada: medido no Claude Code 2.1.328). No PostToolUseFailure, que
// e o unico que o codigo diferente de 0 dispara, o recibo da falha, sem tocar no erro. Sem projeto.json do sworn, nada
// disso; com ou sem ele, a falha repetida igual leva o aviso do lib/laco.js (#87);
// com `"saidaEnxuta": false`, o recibo sem o corte. Pela ponte (Codex, OpenCode) so o recibo: a troca
// da saida e do Claude Code.
const fs = require('node:fs');
const path = require('node:path');
const io = require('./lib/io.js');
const config = require('./lib/config.js');
const estado = require('./lib/estado.js');
const { provasEquivalentes } = require('./lib/prova-comando.js');
const enxuta = require('./lib/saida-enxuta.js');
const noProjeto = require('./lib/caminho.js');

const PASTA = path.join('.sworn', 'provas');
const TETO_DE_LOGS = 20;
const TETO_DE_RECIBOS = 50;
// O nome que o sworn da ao log (a hora ISO com - no lugar de : e ., e o pid): so este a poda apaga.
const LOG_DO_SWORN = /^\d{4}-\d{2}-\d{2}T[\d-]+Z?(?:-\d+)?\.log$/;

/** A saida do shell na forma do Claude Code, a unica que se troca. */
function formaDoShell(r) {
  return Boolean(r) && typeof r === 'object' && typeof r.stdout === 'string' && typeof r.stderr === 'string';
}

function codigoDoErro(erro) {
  const m = /^Exit code (\d+)/.exec(String(erro || ''));
  return m ? Number(m[1]) : null;
}

/** Grava o recibo. H6f (15.9): o vermelho de verdade (`vermelho` true) tira de `testesSemVermelho` o que o comando
 *  cobre, resolvido no `cwd` (lib/vermelho-antes.js). H6g (15.6): a saida cortada (`poupado`, os bytes que o modelo
 *  deixou de ler) soma em `saidaCortada`, que o custo da sessao grava no fim (lib/custo-da-sessao.js). */
function registrar(sessao, recibo, vermelho, comando, cwd, poupado) {
  estado.alterar(sessao, function (s) {
    s.recibos = (Array.isArray(s.recibos) ? s.recibos : []).concat([recibo]).slice(-TETO_DE_RECIBOS);
    if (poupado !== undefined) s.saidaCortada = require('./lib/custo-da-sessao.js').comCorte(s.saidaCortada, poupado);
    if (vermelho && s.testesSemVermelho !== undefined) {
      s.testesSemVermelho = require('./lib/vermelho-antes.js').semOsCobertos(s.testesSemVermelho, comando, cwd);
    }
    // G4h: o vermelho de qualquer teste (de qualquer agente, como acima) cumpre a ordem de reproduzir o defeito
    if (vermelho && Array.isArray(s.ordensPendentes)) s.ordensPendentes = require('./lib/ordens.js').vermelhoVisto(s);
    return s;
  });
}

/** Os logs do sworn alem dos TETO_DE_LOGS mais novos saem; o que tem outro nome na pasta fica. */
function podar(pasta) {
  try {
    const logs = fs.readdirSync(pasta).filter(function (n) { return LOG_DO_SWORN.test(n); }).sort();
    noProjeto.apagarOsQueDer(logs.slice(0, Math.max(0, logs.length - TETO_DE_LOGS)).map(function (n) { return path.join(pasta, n); }));
  } catch (e) { /* a poda falha sozinha: a proxima gravacao tenta de novo */ }
}

/** Grava a saida inteira e devolve o caminho; o disco que nao grava (erro com `code`, do fs), null, e a saida nao se
 *  corta. O erro de programa (sem `code`) sobe ao io.blindar, que o escreve no stderr: nao some como falha de disco. */
function gravarLog(raiz, comando, r, hora) {
  // tardios, e fora do try: o modulo que nao carrega traz `code`, e passaria por falha de disco
  const retomar = require('./lib/retomar.js');
  const { semSegredo } = require('./lib/captura.js');
  try {
    const pasta = noProjeto.paraGravar(raiz, PASTA);
    fs.mkdirSync(pasta, { recursive: true });
    retomar.protegerPasta(pasta);
    const arquivo = path.join(pasta, hora.replace(/[:.]/g, '-') + '-' + process.pid + '.log');
    fs.writeFileSync(arquivo, ['sworn - a saida inteira de um comando de teste (saida enxuta)', 'comando: ' + semSegredo(comando),
      'hora: ' + hora, '--- stdout ---', semSegredo(r.stdout), '--- stderr ---', semSegredo(r.stderr), ''].join('\n'),
      { flag: 'wx' });
    podar(pasta);
    return arquivo;
  } catch (e) {
    if (!e || typeof e.code !== 'string') throw e;
    return null;
  }
}

/** D1024 (etapa 4): a provaDePronto que acabou de sair com 0, exata e na raiz, pela permissao de sempre, passa a rodar no
 *  fim do turno pelo gancho (lib/prova-no-fecho.js). A que falhou la e passou aqui com o codigo igual ao da foto (ou
 *  sem as duas fotos para comparar) para: o shell do gancho e outro. Mudou, pelo shell por exemplo: foi conserto. Devolve a linha que conta,
 *  ou ''. So no Claude Code e so do agente principal. */
function provaSozinha(e, comando, raiz, projeto) {
  const prova = typeof projeto.provaDePronto === 'string' ? projeto.provaDePronto.trim() : '';
  if (!prova || comando.trim() !== prova || e.agent_id || process.env.SWORN_PONTE) return '';
  if (typeof e.permission_mode !== 'string' || !e.permission_mode || e.permission_mode === 'bypassPermissions') return '';
  const lib = require('./lib/prova-no-fecho.js');
  if (e.duration_ms > lib.TETO_MS || lib.normal(e.cwd || process.cwd()) !== lib.normal(raiz)) return '';
  if (!require('./lib/automatico.js').ligada(projeto, 'prova')) return '';
  const { ascii } = require('./lib/escopo.js');
  const comandoDe = function (acao) {
    return 'node ' + require('./lib/texto.js').caminhoParaShell(path.join(__dirname, 'prova-no-fecho.js')) + ' ' + acao +
      ' (na pasta do projeto)';
  };
  try {
    const s = estado.ler(e.session_id);
    const falhou = s.provaDoGanchoFalhou === prova;
    const agora = falhou && s.provaDoGanchoFoto ? lib.foto(raiz) : null;
    if (agora && agora !== s.provaDoGanchoFoto) {
      estado.alterar(e.session_id, function (x) {
        delete x.provaDoGanchoFalhou;
        delete x.provaDoGanchoFoto;
        return x;
      });
    } else if (falhou) {
      if (!lib.parar(raiz, 'shell')) return '';
      return 'sworn (automatico): a prova "' + ascii(prova) + '" falhou no fim do turno e passou agora, ' +
        (agora ? 'sem mudanca no codigo que eu visse' : 'e nao deu para conferir se o codigo mudou no meio') +
        ': o shell de la e outro, ou ela oscila. O sworn parou de roda-la sozinho neste projeto. Ligar de novo: ' + comandoDe('ligar') + '.';
    }
    if (!lib.ligarSozinha(raiz, prova)) return '';
  } catch (err) {
    process.stderr.write('sworn: a prova no fim do turno nao se ligou: ' + ascii(err.message) + '\n');
    return '';
  }
  return 'sworn (automatico): a prova "' + ascii(prova) + '" passou, e o sworn passa a roda-la sozinho no fim do turno que ' +
    'editou codigo e nao a rodou. Desfazer: ' + comandoDe('desligar') + '. Desligar: "prova": false no objeto "automatico" ' +
    'de .claude/sworn/projeto.json.';
}

/** D1024 (etapa 6): o comando que rodou o script de uma ordem de manutencao pendente (lib/ordens.js, SCRIPT_DA_ORDEM) a
 *  cumpre. A ordem e da sessao: vale sem projeto.json. O que foi para o segundo plano e o interrompido nao cumprem.
 *  Limite: a saida em texto da ponte do OpenCode nao traz o codigo, e la a ordem segue pendente (ela nao barra nada). */
function cumprirManutencao(e, ti, comando) {
  if (ti.run_in_background === true || comando.indexOf('.js') === -1) return;
  let codigo = null;
  if (e.hook_event_name === 'PostToolUseFailure') codigo = e.is_interrupt === true ? null : codigoDoErro(e.error);
  else if (formaDoShell(e.tool_response) && e.tool_response.interrupted !== true && e.tool_response.backgroundTaskId === undefined) codigo = 0;
  const ordens = require('./lib/ordens.js');
  const tipos = ordens.ordensDoComando(comando, codigo);
  if (!tipos.length) return;
  // le antes de gravar: o comando sem ordem pendente (o dono rodando o modelos.js a mao) nao escreve estado
  const dadas = estado.ler(e.session_id).ordensPendentes;
  if (!Array.isArray(dadas) || !tipos.some(function (tipo) { return dadas.indexOf(tipo) !== -1; })) return;
  estado.alterar(e.session_id, function (s) {
    if (Array.isArray(s.ordensPendentes)) s.ordensPendentes = ordens.comandoRodou(s, comando, codigo);
    return s;
  });
}

function tratar(e) {
  if (e.tool_name !== 'Bash' && e.tool_name !== 'PowerShell') return io.permitir();
  const ti = e.tool_input && typeof e.tool_input === 'object' ? e.tool_input : {};
  const comando = typeof ti.command === 'string' ? ti.command : '';
  if (!comando) return io.permitir();
  // #87: so a falha, porque a chamada que passou o marcar-trabalho.js ja conta
  const laco = e.hook_event_name === 'PostToolUseFailure' ? require('./lib/laco.js').avisar(e) : null;
  // #98: o comando da IA que falhou tambem pode ter desfeito um arquivo; o que passou, o marcar-trabalho.js ja anota
  if (e.hook_event_name === 'PostToolUseFailure') require('./lib/desfeito.js').anotar(e);
  const seguir = function () {
    return io.permitir(laco ? { hookSpecificOutput: { hookEventName: 'PostToolUseFailure', additionalContext: laco } } : undefined);
  };
  const raiz = config.raizDoProjeto(e.cwd || process.cwd());
  const projeto = config.carregarProjeto(raiz);
  const provas = projeto ? provasEquivalentes(projeto.provaDePronto, raiz) : [];
  // D960: o comando que passou, o que falhou e o que foi para o segundo plano cumprem o aviso em aberto que pedia ele
  // (a conferencia do pacote, mesmo sem projeto.json; o teste depois da area quente). Antes de toda saida abaixo.
  require('./lib/acerto.js').verNoEstado(e.session_id, { comando: comando,
    teste: projeto ? enxuta.ehComandoDeTeste(comando, provas) : false });
  cumprirManutencao(e, ti, comando);
  if (!projeto || ti.run_in_background === true) return seguir();
  const hora = new Date().toISOString();
  // so o comando de teste chega a montar o recibo: o captura.js (a limpeza de segredo) nao carrega nos outros
  const novoRecibo = function (campos) {
    return Object.assign({ hora: hora, comando: require('./lib/captura.js').semSegredo(comando).slice(0, 300) }, campos);
  };
  if (e.hook_event_name === 'PostToolUseFailure') {
    if (!enxuta.ehComandoDeTeste(comando, provas)) return seguir();
    // codigo null com interrompido false: o erro nao trouxe o codigo (o tempo do shell que acabou, por exemplo).
    const recibo = novoRecibo({ verde: false, interrompido: e.is_interrupt === true,
      codigo: e.is_interrupt === true ? null : codigoDoErro(e.error), cortado: false, log: null });
    // H6f: so a falha com o codigo do executor e vermelho; a interrompida e a sem codigo (o tempo que acabou) nao, nem
    // a de 124 a 192: o `timeout` (124), o shell que nao rodou o programa (126 e 127) e o sinal que o matou (128 + n).
    // atalho: o mocha sai com a conta das falhas. limite: 124 a 192 falhas nao contam como vermelho. trocar quando: alguem o usar assim.
    const codigo = recibo.codigo;
    registrar(e.session_id, recibo, codigo !== null && (codigo < 124 || codigo > 192), comando, e.cwd || process.cwd());
    return seguir();
  }
  const r = e.tool_response;
  // A saida em texto (a ponte do OpenCode, harness.js) nao diz o codigo, e nao se troca: so o recibo, com codigo null.
  const emTexto = typeof r === 'string';
  if (!emTexto && (!formaDoShell(r) || r.interrupted === true || r.backgroundTaskId !== undefined)) return io.permitir();
  const saida = emTexto ? r : r.stdout + (r.stdout && r.stderr ? '\n' : '') + r.stderr;
  const a = enxuta.resumir(comando, saida, provas);
  if (!a.teste) return io.permitir();
  const tamanho = { linhas: saida.split('\n').length, bytes: Buffer.byteLength(saida) };
  // #89 (ideia de affaan-m/ECC): verde vazio nao e prova - o recibo nao sai verde, nada se corta (o corte tiraria o
  // sinal que o fecho le no transcript) e a prova no fim do turno nao se liga por ela
  const vazia = a.verde && require('./lib/evidencia.js').rodouZeroTestes(saida, comando);
  const recibo = novoRecibo(Object.assign({ verde: a.verde && !vazia, codigo: emTexto ? null : 0, cortado: false, log: null },
    tamanho, vazia ? { vazia: true } : {}));
  let trocada = null;
  let poupado;
  if (!emTexto && !vazia && a.resumo && projeto.saidaEnxuta !== false && !process.env.SWORN_PONTE) {
    const log = gravarLog(raiz, comando, r, hora);
    if (log) {
      const caminho = log.replace(/\\/g, '/');
      Object.assign(recibo, { cortado: true, log: caminho, resumo: a.resumo });
      trocada = Object.assign({}, r, { stdout: enxuta.textoAoModelo(a.resumo, tamanho, caminho), stderr: '' });
      poupado = Math.max(0, tamanho.bytes - Buffer.byteLength(trocada.stdout));
    }
  }
  // H6f: a saida que mostra falha (o pipe que zerou o codigo, por exemplo) tambem e vermelho.
  registrar(e.session_id, recibo, a.verde === false, comando, e.cwd || process.cwd(), poupado);
  const contou = !emTexto && !vazia && a.verde !== false ? provaSozinha(e, comando, raiz, projeto) : '';
  // D1024 (F8): a linha vai pelos dois canais (molde do marcar-trabalho.js): o systemMessage chega ao dono sem depender
  // do modelo, que na prova ao vivo nem sempre a repetiu.
  return io.permitir(trocada || contou ? Object.assign(contou ? { systemMessage: contou } : {},
    { hookSpecificOutput: Object.assign({ hookEventName: 'PostToolUse' },
      trocada ? { updatedToolOutput: trocada } : {}, contou ? { additionalContext: contou } : {}) }) : undefined);
}

// Roda sozinho no PostToolUseFailure e carregado pelo depois-do-shell.js (io.rodarJuntos) no PostToolUse.
if (require.main === module || io.embutidoAtivo()) {
  io.blindar(function () { io.lerEntrada(tratar); });
}

module.exports = { gravarLog, LOG_DO_SWORN, TETO_DE_LOGS, TETO_DE_RECIBOS };
