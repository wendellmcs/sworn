#!/usr/bin/env node
'use strict';
const io = require('./lib/io.js');
const estado = require('./lib/estado.js');
const saude = require('./lib/saude.js');
const correcao = require('./lib/correcao.js');
const radarOferta = require('./lib/radar-oferta.js');
const config = require('./lib/config.js');
const volta = require('./lib/volta.js');

/** O projeto.json (o `lido`, se ja o leram); sem ele, {} (tudo ligado); com um que nao se le, null (nada sozinho). */
function projetoOuVazio(cwd, lido) {
  const raiz = config.raizDoProjeto(cwd || process.cwd());
  return lido || config.carregarProjeto(raiz) ||
    (require('node:fs').existsSync(config.caminhoEmSworn(raiz, 'projeto.json')) ? null : {});
}

/** As rotas cujo texto depende das chaves do projeto.json. */
function leOProjetoDaRota(tipo) { return ['elevar', 'fundo', 'paralelo'].indexOf(tipo) !== -1; }

// UserPromptSubmit: zera as marcas do turno anterior (trabalhoReal, bloqueouNesteTurno,
// buscouNesteTurno, gravouHandoff) e preserva todo o resto do estado da sessao (contadores, e as chaves
// que a T18 usa). Os contadores nao sao zerados aqui porque sao o balde do turno: o Stop os descarrega no ledger e
// os zera (D123, portao-fecho.js). A busca e marca do TURNO: um turno que so leu nao chega ao fecho que a
// apagaria, e sem ela aqui o turno seguinte criava arquivo sem procurar (ronda 1 do 8b).
io.blindar(function () {
  io.lerEntrada(function (e) {
    // D1022 (#52): o prompt de um subagente nao e do dono: abre o turno, mas nao vira pedido nem recebe rota, aviso ou
    // a pausa da volta, e nao gasta os que esperam a mensagem do dono.
    const deSubagente = Boolean(e.agent_id) || e.subagente === true;
    // Plano 084 (D549): volta a chat de 200 mil ou mais depois de mais de 1 h parado segura a 1a mensagem da
    // pausa com a conta (volta.js). A marca da pausa fica no estado; a mensagem seguinte passa. Falha de leitura
    // nunca segura: o turno segue como antes.
    // 0.11.0 (D586): antes de parar, grava o resumo do chat (retomar.js), fora da trava do estado; resumo que falha
    // nao impede o aviso, que diz isso.
    let aviso = null;
    try {
      const raiz = config.raizDoProjeto(e.cwd || process.cwd());
      if (!deSubagente && volta.ligada(config.carregarProjeto(raiz))) {
        const chamada = saude.ultimaChamadaDoTranscript(e.transcript_path);
        if (chamada) {
          const agora = Date.now();
          let r = null;
          let frente = null;
          estado.alterar(e.session_id, function (s) {
            r = volta.avaliar(chamada, agora, s.avisouVolta);
            if (r) { s.avisouVolta = r.marca; frente = s.frente || null; }
            return s;
          });
          if (r) {
            // try proprio: a marca da pausa ja esta gravada; se o require lancasse no try de fora, a pausa passava
            // calada e o aviso nao voltava (ronda 1 da 0.11.0). Sem resumo, o aviso sai e diz isso. O motivo com o
            // resumo fica no mesmo try: resumo torto que o faca lancar tambem sai sem resumo (0.11.1).
            try {
              const resumo = require('./lib/retomar.js').resumir({ raiz: raiz, sessao: e.session_id,
                transcript: e.transcript_path, frente: frente, agora: agora, volta: r });
              aviso = volta.motivo(r, resumo);
            } catch (err) { aviso = volta.motivo(r, null); }
          }
        }
      }
    } catch (err) { aviso = null; }
    if (aviso) return io.segurarMensagem(aviso);
    // A1 (D426): a chave sugerirAprender (padrao ligado) vem do projeto.json; ausente = ligado. Ilegivel: a ordem
    // sai, mas pede o sim (correcao.instrucao).
    // O projeto.json e lido aqui so quando algum detector bateu; a lista dos pedidos (abaixo) o le nos outros.
    const candidataCorrecao = !deSubagente && correcao.pareceCorrecao(e.prompt);
    const candidataOferta = !deSubagente && radarOferta.parecePedidoDeMelhoria(e.prompt);
    const projetoDoTurno = candidataCorrecao || candidataOferta
      ? config.carregarProjeto(config.raizDoProjeto(e.cwd || process.cwd())) : null;
    const parece = candidataCorrecao && correcao.ligada(projetoDoTurno);
    // T3b (D611) e D1024: pedido de melhoria/funcao nova manda rodar o radar do usuario, 1 vez por sessao. Nunca no
    // repositorio do proprio plugin (la o radar e do mantenedor), no modo plano (nada se grava) nem com o projeto.json
    // que nao se leu (pode te-lo desligado, e o radar gasta). Qualquer falha ao decidir = sem ordem.
    let ofertar = false;
    try {
      ofertar = candidataOferta && e.permission_mode !== 'plan' &&
        require('./lib/automatico.js').ligada(projetoOuVazio(e.cwd, projetoDoTurno), 'radar') &&
        !require('./lib/vigia-local.js').ehRepoDoPlugin(e.cwd || process.cwd());
    } catch (err) { ofertar = false; }
    let oferecer = false;
    let sugerir = false;
    let textosDaRota = [];
    let frenteDoTurno = null;
    // A5e (D793): os arquivos ja sujos na abertura do turno (o git roda fora da trava do estado). Falhou: sem foto, a
    // conferencia depois do comando fica desligada neste turno, como sem escopo.
    let raizDoTurno = null;
    let sujosDoTurno = null;
    try {
      raizDoTurno = config.raizDoProjeto(e.cwd || process.cwd());
      sujosDoTurno = require('./lib/git.js').modificados(raizDoTurno);
    } catch (err) { sujosDoTurno = null; }
    // A5-05: o estado que nao grava nao cala a resposta a pergunta sobre o contexto; sem a espera gravada, nada de
    // sugestao (sairia a cada prompt).
    try {
      estado.alterar(e.session_id, function (s) {
        frenteDoTurno = s.frente || null;
        // A5e (D793): a foto da abertura - o escopo em vigor agora (o que o agente ampliar depois nao vale para a
        // conferencia) e os sujos. Sem escopo declarado ou sem a lista do git: sem foto.
        try {
          const esc = sujosDoTurno ? require('./lib/escopo.js').carregar(raizDoTurno, s.frente) : null;
          s.aberturaDoTurno = esc ? { dentro: esc.dentro, fora: esc.fora, sujos: sujosDoTurno } : null;
        } catch (err) { s.aberturaDoTurno = null; }
        delete s.trabalhoReal;
        delete s.bloqueouNesteTurno;
        delete s.buscouNesteTurno;
        // D412 (o prompt do handoff vai ao chat): o marcar-trabalho.js liga gravouHandoff quando o turno
        // grava um arquivo de handoff, e o portao-fecho.js cobra o bloco na resposta final. O turno
        // interrompido antes do Stop nao deixa a marca para o seguinte.
        delete s.gravouHandoff;
        delete s.arquivoDoHandoff;
        // s369 (P1 do dono): a parada depois do handoff do gatilho vale so na continuacao que o Stop pediu.
        delete s.handoffDoGatilho;
        delete s.trabalhoDepoisDoHandoff;
        // s369 (A6): o teto das barradas da parada sem dono e por turno.
        delete s.paradaSemDono;
        delete s.escopoAmpliadoNoTurno;
        // A1: no maximo 1 sugestao a cada 5 turnos. Todo prompt do dono gasta 1 da espera; ao sugerir, ela volta a 4.
        // Campo da SESSAO (estado.CAMPOS_DA_SESSAO): o fecho o carrega, senao a janela morria a cada turno.
        // PA1-5: ausente = 0 (primeira vez, libera). Valor que nao e numero finito (texto, null, objeto, lista)
        // e estado corrompido: vale a espera cheia, nunca 0 - senao a sugestao sairia a cada prompt. Numero fica
        // entre 0 e a espera cheia (negativo = 0; gigante nao prende a sessao para sempre).
        const bruto = s.esperaAprender;
        const espera = bruto === undefined ? 0
          : (typeof bruto === 'number' && isFinite(bruto) ? Math.min(Math.max(bruto, 0), correcao.ESPERA_ENTRE_SUGESTOES)
            : correcao.ESPERA_ENTRE_SUGESTOES);
        // T3b: campo da SESSAO (estado.CAMPOS_DA_SESSAO). Ofereceu uma vez, nao oferece mais nesta sessao.
        if (ofertar && s.ofereceuRadar !== true) {
          oferecer = true;
          s.ofereceuRadar = true;
          s.ordensPendentes = require('./lib/ordens.js').marcarDada(s, 'radar');
        }
        if (parece && espera === 0) {
          sugerir = true;
          s.esperaAprender = correcao.ESPERA_ENTRE_SUGESTOES;
          // Plano 091 T6: a ordem de rodar o /sworn:learn foi dada (lib/ordens.js).
          s.ordensPendentes = require('./lib/ordens.js').marcarDada(s, 'aprender');
        } else if (espera > 0 && !deSubagente) {
          s.esperaAprender = espera - 1;
        }
        // G4a (D928): o "por que deu errado" e o "siga o plano" do dono dao a rota da skill, uma vez por sessao e tipo
        // (lib/roteador.js). O subagente nao recebe rota: quem fala com o dono e o principal. Try proprio: a rota que
        // falha nao desfaz o resto do turno (a espera do aprender, as marcas zeradas).
        if (!deSubagente) {
          try {
            const roteador = require('./lib/roteador.js');
            const tipos = roteador.doPedido(e.prompt, { modo: e.permission_mode });
            // D1029: a ordem do paralelo vale um turno. Chegou outro pedido do dono sem ela cumprida: sai revogada, e
            // nao segue cobrando. Limite: quem roda o paralelo so no turno seguinte nao conta como cumprida.
            s.ordensPendentes = require('./lib/ordens.js').revogar(s, 'paralelo');
            const precisa = tipos.some(leOProjetoDaRota);
            const rota = roteador.dar(s, tipos, { modo: e.permission_mode, projeto: precisa
              ? projetoOuVazio(e.cwd, projetoDoTurno) : null });
            s.rotasDadas = rota.dadas;
            s.ordensPendentes = rota.pendentes;
            textosDaRota = rota.textos;
          } catch (err) { textosDaRota = []; }
        }
        return s;
      });
    } catch (err) { sugerir = false; oferecer = false; textosDaRota = []; }
    // Item 10 (D674): o pedido que passou entra na lista numerada da frente (pedidos.js); o segurado pela volta, nao (ele
    // volta a ser mandado). Le o projeto.json a cada prompt, por causa da chave. Falha de disco cala: o turno segue.
    try {
      const pedidos = require('./lib/pedidos.js');
      const raizDoTurno = config.raizDoProjeto(e.cwd || process.cwd());
      if (!deSubagente && pedidos.ligada(projetoDoTurno || config.carregarProjeto(raizDoTurno))) {
        pedidos.registrar(raizDoTurno, frenteDoTurno, e.prompt, Date.now());
      }
    } catch (err) { /* sem a linha da lista; o turno segue */ }
    // Item 14 (D674): com plano na sessao (o da frente vinculada ou o do escopo.md; o de outra frente, nao), 5 turnos com
    // trabalho sem o plano mudar pedem a nota viva (plano.notaViva). Falha cala: sem o aviso.
    let notaAviso = null;
    try {
      const planoLib = require('./lib/plano.js');
      const raizDoTurno = config.raizDoProjeto(e.cwd || process.cwd());
      const achado = deSubagente ? null : planoLib.acharPlanoDaFrente(raizDoTurno, frenteDoTurno);
      if (achado && achado.arquivo && !achado.semVinculo) {
        const mtime = require('node:fs').statSync(planoLib.caminhoDoPlano(raizDoTurno, achado.arquivo)).mtimeMs;
        let r = null;
        let semNota = 0;
        estado.alterar(e.session_id, function (s) {
          const antes = s.notaViva;
          r = planoLib.notaViva(antes, mtime, s.turnosComTrabalho);
          if (r.avisar) semNota = r.marca.turnos - antes.turnos;
          s.notaViva = r.marca;
          return s;
        });
        if (r && r.avisar) notaAviso = planoLib.motivoNotaViva(achado.arquivo, semNota);
      }
    } catch (err) { notaAviso = null; }
    // T10-4 (D357): quem pergunta se o contexto/memoria esta bom ja tem a resposta - dispara toda
    // vez que a pergunta vier (nao e "uma vez por sessao"). Sem projeto.json tambem.
    // A1: as duas podem valer no mesmo prompt ("o contexto esta bom? eu ja te disse isso"): um so
    // additionalContext, com a saude primeiro (e a que manda agir ja).
    const avisos = [];
    // D704: com agente de fundo rodando na sessao, a resposta manda esperar antes do handoff.
    if (!deSubagente && saude.perguntaSobreSaude(e.prompt)) avisos.push(saude.instrucaoDaPergunta(saude.agentesRodando(e.transcript_path, Date.now())));
    // #98: o arquivo da IA que o dono desfez sem dizer nada (lib/desfeito.js); a lib nunca lanca
    const desfeito = deSubagente ? null : require('./lib/desfeito.js').avisar(e);
    if (desfeito) avisos.push(desfeito);
    if (sugerir) avisos.push(correcao.instrucao(require('./lib/pedidos.js').guarda(raizDoTurno, projetoDoTurno),
      projetoOuVazio(e.cwd, projetoDoTurno) === null));
    if (oferecer) {
      avisos.push(radarOferta.INSTRUCAO_DA_OFERTA);
      // Item 6 do radar (D957): junto da oferta, o estagio do plano da sessao, lido do disco (plano.estagio). Falha
      // cala: sai so a oferta.
      try {
        const planoLib = require('./lib/plano.js');
        const linha = planoLib.linhaDoEstagio(planoLib.estagio(config.raizDoProjeto(e.cwd || process.cwd()), frenteDoTurno, e.session_id));
        if (linha) avisos.push(linha);
      } catch (err) { /* sem a linha do estagio */ }
    }
    if (notaAviso) avisos.push(notaAviso);
    for (const texto of textosDaRota) avisos.push(texto);
    // D1024: o que uma automacao fez num processo solto. Falha cala: o turno segue, e a acao segue registrada.
    try {
      const feito = deSubagente ? [] : require('./lib/automatico.js').porDizer(config.raizDoProjeto(e.cwd || process.cwd()));
      if (feito.length) avisos.push(['Diga ao dono, no fim desta resposta, o que o sworn fez sozinho neste projeto:'].concat(feito).join('\n'));
    } catch (err) { /* sem a linha */ }
    // R3d (D833): o dono escreve num idioma e a ultima resposta saiu em outro (idioma.js). Falha cala: sem a linha.
    try {
      const idioma = deSubagente ? null : require('./lib/idioma.js').aviso(e.prompt, e.transcript_path);
      if (idioma) avisos.push(idioma);
    } catch (err) { /* sem a linha do idioma; o turno segue */ }
    if (avisos.length) {
      return io.permitir({ hookSpecificOutput: {
        hookEventName: 'UserPromptSubmit', additionalContext: avisos.join('\n\n') } });
    }
    io.permitir();
  });
});
