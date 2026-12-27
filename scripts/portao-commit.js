#!/usr/bin/env node
'use strict';
const path = require('node:path');
const io = require('./lib/io.js');
const estado = require('./lib/estado.js');
const config = require('./lib/config.js');
const commit = require('./lib/commit.js');
const ordens = require('./lib/ordens.js');
const push = require('./lib/push.js');

/**
 * F1d (D828.4): com `"provaPorArquivoTocado": true`, o turno se prova pelos testes dos arquivos mexidos, e a suite
 * inteira (a provaDePronto) e cobrada aqui, antes do commit: rodou depois da ultima edicao de codigo da sessao, terminou
 * e passou. Vale tambem com a marca de commit sem revisao (ela dispensa a revisao, nao a suite). Devolve o motivo da
 * negacao (ASCII) ou null. Sem prova declarada ou sem transcript legivel, null: o portao nao inventa pendencia.
 */
function suiteAntesDoCommit(e, projeto, raiz) {
  const prova = typeof projeto.provaDePronto === 'string' ? projeto.provaDePronto.trim() : '';
  if (!prova || !e.transcript_path) return null;
  const saude = require('./lib/saude.js');
  // D875: o .js gravado fora do projeto depois da suite so a pede de novo se o codigo do repositorio mudou desde ela
  const impressao = require('./lib/impressao-codigo.js');
  const t = saude.testesDoTranscript(e.transcript_path, saude.provasEquivalentes(prova, raiz), false,
    { raiz: raiz, mesmoCodigoDaProva: impressao.mesmoCodigoDesde(e.session_id, raiz),
      provaLancada: impressao.provaLancadaEm(e.session_id) });
  if (!t) return null;
  let estadoDaSuite = null;
  if (t.provaRodando) estadoDaSuite = 'A suite inteira ainda roda (foi lancada em segundo plano e nao terminou).';
  else if (t.provaPendente) {
    estadoDaSuite = 'A suite inteira nao rodou depois da ultima edicao de codigo.' +
      (t.provaVazia ? ' Na ultima tentativa, ' + require('./lib/evidencia.js').ZERO_TESTES + '.' : ''); // #115
  }
  else if (t.provaVermelha) estadoDaSuite = 'A ultima rodada da suite inteira falhou.';
  if (!estadoDaSuite) return null;
  return [
    'sworn - portao de commit (a suite inteira antes do commit).',
    '',
    'Com "provaPorArquivoTocado": true, cada turno se prova com os testes dos arquivos mexidos, e a suite',
    'inteira roda antes do commit:',
    '  ' + require('./lib/escopo.js').ascii(prova),
    estadoDaSuite,
    '',
    'Rode-a (pode ser em segundo plano), espere o fim verde e repita o commit.'
  ].join('\n');
}

/**
 * D875: o comando que roda a prova de pronto do projeto grava, antes de rodar, a impressao do codigo do repositorio
 * (lib/impressao-codigo.js), que o portao de commit e o de fecho comparam depois. So com projeto.json e prova declarada.
 */
function gravarLancamentoDaProva(e) {
  try {
    const raiz = config.raizDoProjeto(e.cwd || process.cwd());
    const projeto = config.carregarProjeto(raiz);
    const prova = projeto && typeof projeto.provaDePronto === 'string' ? projeto.provaDePronto.trim() : '';
    if (!prova) return;
    const formas = require('./lib/prova-comando.js').provasEquivalentes(prova, raiz);
    require('./lib/impressao-codigo.js').gravarSeForAProva(e, formas, raiz);
  } catch (err) { /* sem gravar */ } // fail-closed: sem a impressao gravada, a edicao fora do projeto pede a prova como antes
}

/**
 * V4 (D846): o cartao antes do push, ou null. So com projeto.json lido e sem `"portaoCommit": false` (a chave desliga
 * o portao de commit e o cartao do push juntos); o push com a marca "# sworn: push-visto" passa. O que o git nao
 * responde sai no cartao como nao conferido.
 */
function cartaoDoPush(comando, cwd, raiz, projeto, ferramenta) {
  if (!projeto || projeto.portaoCommit === false) return null;
  if (push.visto(comando, ferramenta)) return null;
  let r;
  let doVocabulario = [];
  try {
    let classes = null;
    try {
      const san = require('./lib/sanitacao.js');
      // #126: o vocabulario fica fora do git; da subpasta ou da copia ligada, ele esta na copia principal
      const v = san.acharVocabulario(raiz);
      const arquivo = v.arquivo || undefined;
      classes = san.classes(raiz, arquivo);
      const problema = san.problemaDoVocabulario(raiz, arquivo); // #111
      if (problema) doVocabulario.push(problema.problema + ': ' + problema.rodou);
      if (v.outro) doVocabulario = doVocabulario.concat(san.linhasDoVocabulario(v).slice(1));
      if (v.semGit && !v.arquivo) doVocabulario.push('o git nao respondeu, e o vocabulario local da copia principal nao foi procurado: a busca rodou so com os padroes gerais');
    } catch (err) { /* segue sem */ } // fail-open: sem as classes, o cartao diz que a sanitacao nao foi conferida
    r = push.levantarDoComando(cwd, comando, classes, ferramenta);
  } catch (err) { // fail-closed: o levantamento que lanca ainda nega, com o cartao que diz o erro
    let avisos = [];
    try { avisos = push.ler(comando, ferramenta).avisos; } catch (e2) { /* sem avisos */ } // fail-closed: o cartao sai igual, sem a lista de avisos
    r = { remoto: null, url: null, ramo: null, avisos: avisos, commits: null,
      porQue: 'o levantamento falhou: ' + String(err && err.message || err).slice(0, 200) };
  }
  r.avisos = r.avisos.concat(doVocabulario);
  return push.cartao(r);
}

/**
 * R2 (D942): o aviso do commit que passou (lib/aviso-commit.js): teste pulado ou isolado, supressao nova, assercao a
 * menos. So avisa. So com projeto.json lido, sem `"portaoCommit": false` e sem `"avisoNoCommit": false`.
 */
function avisoDoCommit(comando, cwd, projeto, ferramenta, levar) {
  if (!projeto || projeto.portaoCommit === false || projeto.avisoNoCommit === false) return null;
  return require('./lib/aviso-commit.js').aviso(comando, ferramenta, cwd, levar);
}

// Plano 091 (#1, D558, D559): PreToolUse em Bash|PowerShell. So o comando que roda `git commit` ou `git push` paga o
// git; o resto passa direto, menos a prova de pronto, que grava a impressao do codigo (D875). So com projeto.json lido e sem `"portaoCommit": false`; a marca de commit sem revisao passa
// o commit, e a do push visto, o push.
io.blindar(function () {
  io.lerEntrada(function (e) {
    const comando = (e.tool_input || {}).command;
    // A2-10 (H1): a ferramenta (Bash ou PowerShell) da o idioma em que o comando se le
    const ferramenta = e.tool_name;
    const ehCommit = commit.ehCommit(comando, ferramenta);
    const ehPush = push.ehPush(comando, ferramenta);
    // tambem no `npm test && git push`: a prova lancada junto do commit ou do push grava a impressao
    gravarLancamentoDaProva(e);
    if (!ehCommit && !ehPush) return io.permitir();
    const cwd = e.cwd || process.cwd();
    const raiz = config.raizDoProjeto(cwd);
    const projeto = config.carregarProjeto(raiz);
    let aviso = null;
    if (ehCommit) {
      // o segredo e o aviso leem o mesmo levantamento: um orcamento de git por gancho, nao dois
      const levar = require('./lib/segredo-commit.js').levantamentoUnico(comando, ferramenta, cwd);
      const motivo = portaoDoCommit(e, comando, cwd, raiz, projeto, levar);
      if (motivo) return io.negarFerramenta(motivo);
      aviso = avisoDoCommit(comando, cwd, projeto, ferramenta, levar);
    }
    const cartao = ehPush ? cartaoDoPush(comando, cwd, raiz, projeto, ferramenta) : null;
    if (cartao) {
      try { estado.incrementar(e.session_id, 'push_sem_cartao'); } catch (err) { /* nega do mesmo jeito */ }
      return io.negarFerramenta(cartao);
    }
    io.permitir(aviso ? { hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: aviso } } : undefined);
  });
});

/**
 * D870 (A2-11): o arquivo editado pelo shell (sed -i, redirecao, git apply) nao entra em arquivosTocados, que so ve o
 * file_path das ferramentas. Os tocados do commit somam o que o git diz mudado agora, menos o que ja estava mudado na
 * foto da abertura (trabalho de outra frente). A foto e o agora vem do mesmo git status, relativos a raiz (-z, sem
 * aspas), e se comparam com a caixa: no disco que distingue caixa, `Readme.md` da foto nao esconde o `README.md` mexido
 * agora. Contra os tocados (o file_path, que no Windows pode vir noutra caixa) vale a chave do commit.js: sem caixa
 * so no Windows. Sem a foto
 * ou sem resposta do git, so a lista, como antes (fail-open: sem a foto nao se separa o trabalho desta sessao do de
 * outra frente).
 */
function tocadosDoCommit(s, raiz) {
  const lista = Array.isArray(s.arquivosTocados) ? s.arquivosTocados.slice() : [];
  if (!Array.isArray(s.gitAbertura)) return lista;
  let agora = null;
  try { agora = require('./lib/git.js').modificados(raiz); } catch (err) { agora = null; } // fail-open: so a lista
  if (!Array.isArray(agora)) return lista;
  function exata(p) { return path.resolve(raiz, String(p)); }
  // a regra de caixa do commit.js: sem caixa so no Windows, onde o disco nao distingue; no Linux, `Readme.md` tocado
  // nao esconde o `README.md` mexido pelo shell, que e outro arquivo
  function chave(p) { return commit.chave(exata(p)); }
  const vistos = new Set(lista.map(chave));
  const daAbertura = new Set(s.gitAbertura.map(exata));
  for (const rel of agora) {
    const k = chave(rel);
    if (vistos.has(k) || daAbertura.has(exata(rel))) continue;
    vistos.add(k);
    lista.push(rel);
  }
  return lista;
}

/** O portao do commit: o motivo da negacao, ou null quando o commit passa. Grava no estado da sessao: o fim da
 *  ordem de revisar (marca sem-revisao: cumprida com a revisao fechada, senao recusada), o contador commit_sem_revisao,
 *  a ordem dada e os arquivos que ela pede (revisaoPedida); chamar duas vezes conta duas. */
function portaoDoCommit(e, comando, cwd, raiz, projeto, levar) {
  // H6c (D895): o segredo no que o commit leva, antes de tudo; a marca sem-revisao dispensa a revisao, nao isto.
  if (projeto && projeto.portaoCommit !== false && projeto.segredoNoCommit !== false) {
    const segredo = require('./lib/segredo-commit.js').motivo(comando, e.tool_name, cwd, levar);
    if (segredo) {
      try { estado.incrementar(e.session_id, 'segredo_no_commit'); } catch (err) { /* nega do mesmo jeito */ }
      return segredo;
    }
  }
  // `"portaoCommit": false` desliga o portao inteiro (a cobranca da suite e o cartao do push tambem).
  if (projeto && projeto.portaoCommit !== false && projeto.provaPorArquivoTocado === true) {
    const falta = suiteAntesDoCommit(e, projeto, raiz);
    if (falta) {
      try { estado.incrementar(e.session_id, 'commit_sem_suite'); } catch (err) { /* nega do mesmo jeito */ }
      return falta;
    }
  }
  if (commit.semRevisao(comando, e.tool_name)) {
    // Plano 091 T6: a marca depois de um commit negado encerra a ordem pendente. D1024: cumprida, se cada arquivo pedido
    // ja teve a revisao fechada nesta sessao; senao, recusada.
    try { estado.alterar(e.session_id, function (s) { s.ordensPendentes = ordens.encerrarRevisar(s); return s; }); } catch (err) { /* passa igual */ }
    return null;
  }
  // D958 P1: a dispensa do commit em vigor (`dispensas`, portao "commit") vale como a marca, sem a recusa da ordem;
  // como a marca, dispensa a revisao, nao o segredo nem a suite acima. Vencida, o portao volta.
  const dispensas = require('./lib/projeto.js').padroesEmVigor(projeto, 'commit',
    require('./lib/texto.js').diaLocal(new Date()));
  // fail-closed: o padrao que nao compila nao dispensa
  if (dispensas.some(function (p) { try { return new RegExp(p, 'i').test(comando); } catch (err) { return false; } })) return null;
  if (!projeto || projeto.portaoCommit === false) return null;
  const s = estado.ler(e.session_id);
  // s379: a temporaria que o proprio comando cria (`T=$(mktemp -d) && git -C "$T" commit`) nao tem arquivo tocado
  if (commit.commitNaTemporariaNova(comando, e.tool_name)) return null;
  const design = require('./lib/design.js');
  // #125: cada commit do comando mede o repositorio dele; o que nao se sabe (topo null) cobra os arquivos de todos.
  // #59 (D1030): o repositorio de ensaio da pasta temporaria, que nao e o do projeto, nao pede revisao
  const alvos = commit.commitsDoComando(comando, e.tool_name).map(function (g) { return commit.repositorio(g, cwd); })
    .filter(function (r) { return r.env || !commit.ensaioNaTemporaria(r.topo, raiz); });
  if (!alvos.length) return null;
  const lista = commit.pendentesNos(alvos, tocadosDoCommit(s, raiz), raiz, function (arquivos, topoDoCommit) {
    return commit.pendentes(arquivos, s.revisadosAprovados, raiz, topoDoCommit,
      function (rel) { return design.ehArquivoDeEstilo(rel, projeto); },
      require('./lib/atalhos.js').marcas(projeto), s.revisadosNoTeto, s.revisadosHash);
  });
  if (!lista.length) return null;
  // D844: o git que nao respondeu no prazo nega com o motivo dele; nao e commit sem revisao nem ordem de revisar.
  if (lista.some(function (p) { return p.semResposta === true; })) return commit.motivoSemResposta(lista);
  try { estado.incrementar(e.session_id, 'commit_sem_revisao'); } catch (err) { /* nega do mesmo jeito */ }
  // F2a (D828.3): com todos os pendentes fechados no teto, o motivo manda o commit com a marca, e nao ha ordem de
  // revisar a cumprir; com um sem revisao que seja, a ordem conta como sempre.
  if (lista.some(function (p) { return p.teto !== true; })) {
    const pedidos = lista.map(function (p) { return path.resolve(raiz, p.rel); });
    try {
      estado.alterar(e.session_id, function (s) {
        s.revisaoPedida = ordens.pedidosDaRevisao(s, pedidos);
        s.ordensPendentes = ordens.marcarDada(s, 'revisar');
        return s;
      });
    } catch (err) { /* nega do mesmo jeito */ } // fail-closed: sem a ordem contada, a negacao abaixo sai igual
  }
  return commit.motivo(lista);
}
