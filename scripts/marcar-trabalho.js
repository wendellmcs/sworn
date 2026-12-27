#!/usr/bin/env node
'use strict';
const io = require('./lib/io.js');
const estado = require('./lib/estado.js');
const busca = require('./lib/busca.js');
const saude = require('./lib/saude.js');

/**
 * T10-2: quantas respostas nao vazias o AskUserQuestion devolveu. Fica fora do `alterar` porque
 * o teste do fecho le o corpo dele procurando gravacao no estado, e um `return` de filtro la dentro
 * parece o `alterar` devolvendo outra coisa que nao o proprio estado.
 */
function contarRespostas(resp) {
  if (!resp || typeof resp !== 'object') return 0;
  const respostas = resp.answers;
  if (!respostas || typeof respostas !== 'object' || Array.isArray(respostas)) return 0;
  return Object.keys(respostas).filter(function (k) {
    const v = respostas[k];
    return v !== null && v !== undefined && String(v).trim() !== '';
  }).length;
}

// T11-7 (D365 secao 3): o resumo que o `git commit` imprime, `[<branch> <sha>] <mensagem>`. A branch
// pode ter espaco e parenteses (`master (root-commit)`, `detached HEAD`); o sha tem de 7 a 40 digitos
// hexadecimais. Tem de ser a linha inteira de saida: texto citado no meio de outra linha nao conta.
// Aceito pela D365 secao 3 (D396 n. 15): um `cat`/`echo` que imprime uma linha nesse formato tambem
// conta como commit; e o preco de nao adivinhar pelo texto do comando.
const LINHA_DO_COMMIT = /^\[[^\]\r\n]+ [0-9a-f]{7,40}\] \S/;

/**
 * T11-7: o Claude Code so preenche `gitOperation` quando a saida do git traz essa linha E o `git -C`
 * aponta para caminho sem espaco (medido na 2.1.292). Sem o campo, a propria linha do `stdout` prova o
 * commit. `git commit -q` nao imprime a linha e continua sem contar: o texto do comando nunca decide.
 * Fica fora do `alterar` pelo mesmo motivo do `contarRespostas`.
 */
function commitNaSaida(resp) {
  if (!resp || typeof resp !== 'object' || typeof resp.stdout !== 'string') return false;
  return resp.stdout.split(/\r?\n/).some(function (linha) { return LINHA_DO_COMMIT.test(linha); });
}

/**
 * D786 passo 5: caminho resolvido para comparar o Read com o handoff da ordem; no Windows sem a caixa (o sistema
 * de arquivos ignora). Fica fora do `alterar` pelo mesmo motivo do `contarRespostas`.
 */
function caminhoComparavel(p) {
  const r = require('node:path').resolve(p);
  return process.platform === 'win32' ? r.toLowerCase() : r;
}

/** A5-09: o arquivo ja esta na lista por outro caminho (relativo depois do absoluto, outra barra, outra caixa no Windows)?
 *  O caminho novo se resolve pelo cwd desta chamada, nao pelo do processo do gancho. O item relativo ja guardado so
 *  casa pelo texto igual: o cwd em que ele entrou pode nao ser o de agora. Caminho que nao e texto compara como veio:
 *  o path.resolve lancaria e a gravacao inteira desta chamada se perderia. */
function jaTocado(lista, base, arquivo) {
  if (typeof arquivo !== 'string') return lista.indexOf(arquivo) !== -1;
  const path = require('node:path');
  const chave = caminhoComparavel(path.resolve(base, arquivo));
  return lista.some(function (a) {
    if (typeof a !== 'string') return false;
    if (!path.isAbsolute(a)) return a === arquivo;
    return caminhoComparavel(a) === chave;
  });
}

/**
 * #33 (0.100.2): o fecho so mede o tamanho no fim do turno, e a compactacao do Claude Code roda no meio dele: o turno
 * longo era compactado sem handoff. Aqui, a cada ferramenta do agente principal, a conversa que passou do gatilho recebe
 * a ordem uma vez por compactacao. O handoff gravado ja acima do gatilho cumpre a ordem antes de ela sair. Com agente de
 * fundo rodando, espera, como no fecho (D704). Devolve o texto da ordem, ou null.
 */
function ordemNoMeioDoTurno(e, gravouAgora) {
  if (e.agent_id) return null;
  const s = estado.ler(e.session_id);
  if (s.avisouSaude === true || s.avisouMeioDoTurno === true) return null;
  const config = require('./lib/config.js');
  const projeto = config.carregarProjeto(config.raizDoProjeto(e.cwd || process.cwd()));
  const gatilho = saude.gatilhoDoTamanho(saude.contextoDoTranscript(e.transcript_path), projeto);
  if (!gatilho.cruzou) return null;
  if (!gravouAgora && saude.agentesRodando(e.transcript_path, Date.now()).length) return null;
  let primeira = false;
  estado.alterar(e.session_id, function (atual) {
    primeira = atual.avisouMeioDoTurno !== true;
    atual.avisouMeioDoTurno = true;
    // como a ordem do fecho: o handoff de antes fica velho, e o que ela pede abre a continuacao do trabalho
    if (primeira && !gravouAgora) {
      atual.handoffDaSessao = null;
      atual.handoffDoGatilho = true;
      atual.ordensPendentes = require('./lib/ordens.js').marcarDada(atual, 'handoff');
      delete atual.gravouHandoff;
      delete atual.trabalhoDepoisDoHandoff;
    }
    return atual;
  });
  return primeira && !gravouAgora ? saude.instrucaoNoMeioDoTurno(gatilho.texto) : null;
}

// PostToolUse no matcher do hooks.json (Write, Edit, NotebookEdit, Grep, Glob, Read, Skill, Workflow, AskUserQuestion; Bash e
// PowerShell chegam pelo depois-do-shell.js): houve trabalho real
// neste turno (o AskUserQuestion so conta a decisao do dono; perguntar nao e trabalho).
io.blindar(function () {
  io.lerEntrada(function (e) {
    // s351 (D786 passo 5): o handoff que o shell acabou de gravar conta como o do Write (o Codex nao tem
    // Write).
    const ferramenta = String(e.tool_name || '').toLowerCase();
    const doShell = ferramenta === 'bash' || ferramenta === 'powershell' ?
      saude.handoffGravadoPeloShell((e.tool_input || {}).command, e.cwd, Date.now()) : null;
    estado.alterar(e.session_id, function (s) {
      // A caixa do nome nao decide (ronda 2 do Passo 8b): normalizado uma vez, vale para tudo abaixo.
      const nome = String(e.tool_name || '').toLowerCase();

      // T10-2 (D357): decisao do dono = resposta do AskUserQuestion. Cada chave de `answers` com
      // valor nao vazio e uma decisao. Perguntar NAO e trabalho a provar: sai antes de ligar
      // trabalhoReal, turnosComTrabalho e buscouNesteTurno. `tool_response` ausente ou sem
      // `answers` conta zero (o formato do gancho nao foi provado em sessao interativa).
      if (nome === 'askuserquestion') {
        const n = contarRespostas(e.tool_response);
        if (n) s.decisoesDoDono = (s.decisoesDoDono || 0) + n;
        return s;
      }

      // D1029: o workflow do plugin que o agente principal chamou cumpre a ordem pendente dele (o /sworn:parallel, a
      // do pedido largo: lib/ordens.js). Chamar o workflow nao e trabalho a provar: sai antes de ligar trabalhoReal.
      if (nome === 'workflow') {
        if (!e.agent_id) s.ordensPendentes = require('./lib/ordens.js').marcarCumprida(s, (e.tool_input || {}).name);
        return s;
      }

      // Plano 091 (#6, D559): o manual carregado libera o portao do manual (portao-escopo.js, passo 5b). Mesma regra
      // do mod (mods.tsx, botao do padrao): skill do agente principal que e o manual (ordens.MANUAL). Carregar skill nao e
      // trabalho a provar: sai antes de ligar trabalhoReal.
      if (nome === 'skill') {
        const skill = (e.tool_input || {}).skill;
        if (!e.agent_id && typeof skill === 'string' && require('./lib/ordens.js').MANUAL.test(skill)) s.manualCarregado = true;
        // Plano 091 T6: a skill do agente principal cumpre a ordem pendente dela (lib/ordens.js).
        if (!e.agent_id) s.ordensPendentes = require('./lib/ordens.js').marcarCumprida(s, skill);
        // G4b (D928): a skill do sworn que entrou cala a rota dela no resto da sessao (lib/roteador.js); a do projeto
        // com "padrao" no nome, nao. G4d: o uso conta nos contadores do turno. Try proprio: falha aqui nao desfaz o
        // manual carregado nem a ordem cumprida.
        if (!e.agent_id) {
          try {
            s.rotasDadas = require('./lib/roteador.js').jaEntrou(s, skill);
            require('./lib/ordens.js').marcarUso(s, skill);
          } catch (err) { /* sem a rota calada nem o uso; o resto da skill vale */ }
        }
        return s;
      }

      // D786 passo 5: o Read do handoff que a ordem do compact mandou reler a cumpre (portao-escopo.js, 1b). So o
      // agente principal. Mesmo arquivo pelo caminho resolvido; no Windows sem a caixa (o sistema de arquivos ignora).
      const ordem = s.ordemDoCompact;
      const lido = (e.tool_input || {}).file_path;
      if (!e.agent_id && nome === 'read' && ordem && ordem.tipo === 'reler' && typeof ordem.arquivo === 'string' &&
          typeof lido === 'string' && lido) {
        const base = typeof e.cwd === 'string' ? e.cwd : process.cwd();
        if (caminhoComparavel(require('node:path').resolve(base, lido)) === caminhoComparavel(ordem.arquivo)) {
          delete s.ordemDoCompact;
        }
      }
      // s348: onde nao ha Read (Codex), o comando de shell que cita o handoff e a releitura
      // (reinjecao.comandoCitaHandoff; portao-destrutivo.js o deixa passar).
      if (!e.agent_id && (nome === 'bash' || nome === 'powershell') && ordem && ordem.tipo === 'reler' &&
          require('./lib/reinjecao.js').comandoCitaHandoff((e.tool_input || {}).command, ordem.arquivo)) {
        delete s.ordemDoCompact;
      }

      // C9: quem procurou pode criar arquivo novo neste turno.
      if (busca.ehBusca(e.tool_name, e.tool_input)) s.buscouNesteTurno = true;

      // Grep, Glob e Read entraram no matcher POR CAUSA do C9, e sao somente-leitura:
      // nao podem ligar `trabalhoReal`, senao um turno que so procurou passaria a
      // dever a evidencia que o portao de fecho cobra. Bash segue contando como
      // antes, inclusive quando o comando e um grep - ele pode ter feito qualquer
      // outra coisa junto. O Read entrou depois (ronda 1 do Passo 8b): a busca ja o
      // contava, e sem ele no matcher quem leu o vizinho era negado ao criar.
      // A caixa do nome nao decide, como na busca: com `read`, a busca ligava e o
      // turno ainda virava trabalho a provar (ronda 2 do Passo 8b).
      const soLeitura = nome === 'grep' || nome === 'glob' || nome === 'read';
      if (!soLeitura) {
        if (!s.trabalhoReal) s.turnosComTrabalho = (s.turnosComTrabalho || 0) + 1;
        s.trabalhoReal = true;
        // T10-3 (D357): commit que PASSOU, pelo que o proprio Claude Code informa em
        // tool_response.gitOperation.commit.sha (medido na 2.1.258) - sem regex no comando, que
        // daria falso positivo com `echo "git commit"`. O commit que falha nem chega ao PostToolUse.
        // T11-7 (D365): sem o gitOperation, vale a linha `[branch sha]` do stdout. +1 por chamada,
        // nunca a soma das duas fontes.
        if (nome === 'bash' || nome === 'powershell') {
          const resp = e.tool_response;
          const op = resp && typeof resp === 'object' ? resp.gitOperation : null;
          if ((op && op.commit && op.commit.sha) || commitNaSaida(resp)) s.commitsFeitos = (s.commitsFeitos || 0) + 1;
        }
        // L2-s103-06: o NotebookEdit escreve pelo notebook_path, como o portao-escopo.js le.
        const arquivo = (e.tool_input || {}).file_path || (e.tool_input || {}).notebook_path || doShell;
        // s369 (P1 do dono): depois do handoff gravado, qualquer ferramenta do agente principal fora do proprio
        // arquivo do handoff conta como seguir o trabalho (o portao-fecho.js barra a parada logo depois do handoff).
        if (s.gravouHandoff === true && !e.agent_id && !(arquivo && saude.ehArquivoDeHandoff(arquivo))) {
          s.trabalhoDepoisDoHandoff = true;
        }
        if (arquivo) {
          s.arquivosTocados = s.arquivosTocados || [];
          // A5-09: o mesmo arquivo por outra barra, outra caixa (no Windows) ou relativo depois do absoluto entra uma
          // vez so; a lista guarda o caminho como veio, que os outros portoes leem.
          if (!jaTocado(s.arquivosTocados, typeof e.cwd === 'string' && e.cwd ? e.cwd : process.cwd(), arquivo)) {
            s.arquivosTocados.push(arquivo);
          }
          // #30 (D978): so a ferramenta de edicao, nao o shell (conferir-depois.js, `fotografar`)
          if (s.aberturaDoTurno && arquivo !== doShell) {
            s.aberturaDoTurno.editados = (s.aberturaDoTurno.editados || []).concat(arquivo);
          }
          // Plano 091 (#1): editado depois de aprovado volta para a lista do portao do commit (lib/commit.js).
          if (Array.isArray(s.revisadosAprovados)) s.revisadosAprovados = require('./lib/commit.js').semAprovado(s.revisadosAprovados, arquivo);
          // D1024: com edicao no meio, o verde depois da falha no gancho e conserto, nao diferenca de shell
          delete s.provaDoGanchoFalhou;
          delete s.provaDoGanchoFoto;
          // D785 (2.1): marca do TURNO; o laco da prova do portao do fecho so cobra o turno que editou codigo.
          if (saude.ehArquivoDeCodigo(arquivo)) s.editouCodigo = true;
          // H6f (15.9): o teste que o agente principal edita pede um vermelho antes do pronto (lib/vermelho-antes.js).
          if (!e.agent_id) {
            s.testesSemVermelho = require('./lib/vermelho-antes.js').comEdicao(s.testesSemVermelho,
              typeof e.cwd === 'string' && e.cwd ? e.cwd : process.cwd(), arquivo);
          }
          // D412: marca do TURNO (arquivosTocados e da sessao): o fecho cobra o prompt no chat.
          // Hoje so Write e Edit chegam aqui com file_path: e o matcher do hooks.json que garante
          // (o Read saiu acima, como so leitura). Ferramenta nova no matcher com file_path tambem marca.
          // s273: o caminho tambem, para o fecho exigir o bloco do prompt DESTE arquivo (outro bloco, como a prova da
          // suite, passava por prompt).
          if (saude.ehArquivoDeHandoff(arquivo)) {
            s.gravouHandoff = true;
            s.arquivoDoHandoff = require('node:path').resolve(typeof e.cwd === 'string' ? e.cwd : process.cwd(), arquivo);
            // D786 passo 3: marca da SESSAO (a do turno morre no fecho): depois da compactacao, a abertura manda
            // reler este arquivo. So o agente principal: o handoff que um subagente grava nao continua esta conversa.
            // D786 passo 5: o handoff novo do agente principal cumpre a ordem do compact (reler ou gravar).
            if (!e.agent_id) {
              s.handoffDaSessao = s.arquivoDoHandoff;
              delete s.ordemDoCompact;
              s.ordensPendentes = require('./lib/ordens.js').marcarCumprida(s, 'handoff');
            }
          }
        }
      }
      return s;
    });
    // V3 (D846): o arquivo escrito entra no registro do projeto (lib/toques.js), que a trava 5b das OUTRAS sessoes le.
    // Falha cala: sem o registro, a outra sessao so perde o aviso deste toque, e a escrita ja aconteceu.
    try {
      const escrito = (e.tool_input || {}).file_path || (e.tool_input || {}).notebook_path || doShell;
      if (typeof escrito === 'string' && escrito && ['grep', 'glob', 'read'].indexOf(ferramenta) === -1) {
        const base = typeof e.cwd === 'string' && e.cwd ? e.cwd : process.cwd();
        require('./lib/toques.js').registrar(require('./lib/config.js').raizDoProjeto(base),
          require('node:path').resolve(base, escrito), e.session_id, Date.now());
      }
    } catch (err) { /* fail-open: o toque nao registrado so tira o aviso da outra sessao */ }
    // Item 13 (D674): o agente principal que le um handoff vira o dono dele (retomar.reclamar); se outra sessao o pegou
    // ha menos de 24 h, o aviso entra no contexto. Falha cala: a leitura ja aconteceu e o turno segue.
    // s338: o agente principal que GRAVA um handoff solta as posses dele (retomar.soltar): o chat seguinte nao e
    // avisado.
    let aviso = null;
    try {
      const alvo = (e.tool_input || {}).file_path || doShell;
      if (!e.agent_id && saude.ehArquivoDeHandoff(alvo)) {
        const raiz = require('./lib/config.js').raizDoProjeto(e.cwd || process.cwd());
        const retomar = require('./lib/retomar.js');
        if (String(e.tool_name || '').toLowerCase() === 'read') {
          aviso = retomar.reclamar(raiz, require('node:path').resolve(raiz, alvo), e.session_id, Date.now());
        } else {
          // D869: o handoff gravado pelo agente (Write, Edit ou o shell) deixa a .sworn/handoff com o .gitignore '*'.
          // Antes do soltar, que pode lancar; o protegerPasta nao lanca e nao cria a pasta (o handoff fora dela nao a cria)
          retomar.protegerPasta(require('node:path').join(raiz, retomar.PASTA));
          retomar.soltar(raiz, e.session_id);
          // R5 (D939): o handoff que cita o que nao existe no disco avisa ja, sem esperar o --conferir da skill
          const gravado = require('node:path').resolve(raiz, alvo);
          aviso = require('./lib/handoff-curto.js').avisoDeCitacao(raiz, gravado);
          // D960: o aviso da citacao fica em aberto; o mesmo handoff regravado sem aviso o cumpre (lib/acerto.js)
          const acerto = require('./lib/acerto.js');
          if (aviso) acerto.avisar(e.session_id, 'handoff_cita', [gravado]);
          else acerto.verNoEstado(e.session_id, { handoffLimpo: gravado });
        }
      }
    } catch (err) { aviso = null; }
    try {
      const alvo = (e.tool_input || {}).file_path || doShell;
      const ordem = ordemNoMeioDoTurno(e, ferramenta !== 'read' && saude.ehArquivoDeHandoff(alvo));
      if (ordem) aviso = aviso ? aviso + '\n\n' + ordem : ordem;
    } catch (err) { /* fail-open: sem a ordem aqui, o fecho do turno e a compactacao ainda a dao */ }
    // D1016: o texto do Edit/Write tem de estar no arquivo (lib/edicao-entrou.js); so aviso, a lib nunca lanca
    const naoEntrou = require('./lib/edicao-entrou.js').conferir(e.tool_name, e.tool_input,
      typeof e.cwd === 'string' && e.cwd ? e.cwd : process.cwd());
    if (naoEntrou) aviso = aviso ? aviso + '\n\n' + naoEntrou : naoEntrou;
    // #87: a mesma chamada 5 vezes seguidas (lib/laco.js); so aviso, a lib nunca lanca
    const laco = require('./lib/laco.js').avisar(e);
    if (laco) aviso = aviso ? aviso + '\n\n' + laco : laco;
    // #98: anota o que a IA deixou em cada arquivo, para o prompt seguinte ver o que o dono desfez (lib/desfeito.js)
    if (ferramenta !== 'read' && ferramenta !== 'grep' && ferramenta !== 'glob') require('./lib/desfeito.js').anotar(e);
    // #99 e #105: a prova trocada na caixa aberta do plano e o arquivo novo fora da convencao da pasta; nunca lancam
    if (ferramenta === 'edit' || ferramenta === 'write') {
      for (const texto of [require('./lib/plano-conferir.js').avisoDaProvaTrocada(e), require('./lib/convencoes.js').avisar(e)]) {
        if (texto) aviso = aviso ? aviso + '\n\n' + texto : texto;
      }
    }
    // D1024: a primeira edicao configura o projeto sozinha (lib/configurar-sozinho.js), e a linha diz o que ela fez
    // Pelos dois canais (molde do portao-apelido): o `systemMessage` chega ao dono sem depender do modelo (na prova ao
    // vivo de 2026-12-24 o modelo nao repetiu a linha), e o contexto manda o agente contar, com a mesma frase do
    // abrir-turno.js, para o harness que nao tem canal ao usuario. A falha nao leva a ordem: nada foi feito.
    let configurou = '';
    let aoAgente = '';
    try {
      configurou = require('./lib/configurar-sozinho.js').configurar(e);
      if (configurou) aoAgente = 'Diga ao dono, no fim desta resposta, o que o sworn fez sozinho neste projeto:\n' + configurou;
    } catch (err) {
      configurou = aoAgente = 'sworn: a configuracao automatica nao rodou inteira (' + require('./lib/texto.js').causaDoErro(err) +
        '). Rode /sworn:init se quiser configurar este projeto. A sua edicao segue igual.';
    }
    if (aoAgente) aviso = aviso ? aviso + '\n\n' + aoAgente : aoAgente;
    if (aviso) {
      return io.permitir(Object.assign(configurou ? { systemMessage: configurou } : {},
        { hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: aviso } }));
    }
    io.permitir();
  });
});
