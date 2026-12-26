#!/usr/bin/env node
'use strict';
const io = require('./lib/io.js');
const estado = require('./lib/estado.js');
const config = require('./lib/config.js');
const destrutivo = require('./lib/destrutivo.js');
const projetoLib = require('./lib/projeto.js');

// Os avisos de uma vez por sessao, pelo campo da marca. Marca e balde vao por extenso: o fecho so le
// `s.<campo> =` (test/portao-fecho.test.js:362) e a lista de baldes so `incrementar(..., '<balde>')`
// (test/auxiliar-baldes.js:20). `contar` null nao conta.
const UMA_VEZ = {
  avisouTabelaShell: {
    marcar: function (s) { s.avisouTabelaShell = true; },
    contar: function (sessao) { estado.incrementar(sessao, 'shell_tabela_quebrada'); }
  },
  avisouBloqueadoInvalido: {
    marcar: function (s) { s.avisouBloqueadoInvalido = true; },
    contar: null
  }
};

// O aviso de uma vez por sessao (0.3.5/D294; D721 A1-06 o reusa): na 1a vez permite com o texto, e o io.permitir
// encerra o processo; a sessao ja avisada volta sem fazer nada.
function avisarUmaVez(sessao, marca, texto) {
  if (estado.ler(sessao)[marca]) return;
  // a marca e lida de novo DENTRO do alterar (com a trava): dois comandos ao mesmo tempo nao avisam duas vezes
  // F3-20: `jaAvisou` nasce false. Se o estado estiver fora do ar o alterar nem chega a rodar, e
  // nascendo true o aviso sumia calado: duplicar o aviso e melhor que calar.
  let jaAvisou = false;
  try {
    estado.alterar(sessao, function (s) {
      jaAvisou = !!s[marca];
      UMA_VEZ[marca].marcar(s);
      return s;
    });
  } catch (err) { /* fail-open (so a marca): estado fora do ar, avisa mesmo sem poder gravar a marca */ }
  if (jaAvisou) return;
  if (UMA_VEZ[marca].contar) {
    try { UMA_VEZ[marca].contar(sessao); } catch (err) { /* idem: o balde vale menos que o aviso */ }
  }
  const t = texto();
  io.permitir({ systemMessage: t, hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: t } });
}

// Item 8 do radar (D955): o apagar de arquivo nomeado que passa leva ao agente quem cita o nome do arquivo de codigo
// apagado (scripts/lib/alvo-apagar.js, quemCita). Sem permissionDecision: a pergunta de permissao normal segue. O cwd
// vem do evento, sem cair no do processo. Qualquer falha sai no permitir de sempre: o aviso e acessorio.
function permitirComQuemCita(e, comando, raiz) {
  let texto = null;
  try {
    const nomes = destrutivo.arquivosNomeados(comando, e.tool_name) || destrutivo.arquivosDoGitRm(comando, e.tool_name);
    if (nomes) texto = require('./lib/alvo-apagar.js').quemCita(nomes, e.cwd, raiz);
  } catch (err) { texto = null; } // fail-open: o apagar ja passou pelas travas; so o aviso some
  if (texto) return io.permitir({ hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: texto } });
  return io.permitir();
}

/**
 * D785 item 4 (s369, 2.4): o `rm`/`Remove-Item` de arquivos nomeados (destrutivo.arquivosNomeados) passa quando CADA
 * arquivo existe como arquivo comum dentro do projeto, fora de `.claude/` e de `.git` (apagar o projeto.json desligaria
 * as travas), fora dos intocaveis e do "Fora", na lista "Dentro" do escopo em vigor (exigido em qualquer marcha), e
 * nao estava modificado quando a sessao abriu (`gitAbertura`: trabalho nao commitado de outra frente). E o
 * portao-escopo.js (:153-226) para gravar, mais estrito em dois pontos de proposito, porque apagar nao tem desfazer: o
 * escopo vale na marcha rapida, e o arquivo de outra frente barra mesmo dentro do escopo. Sem projeto.json, sem escopo
 * ou com padrao do dono em `comandosBloqueados` casando: barra. Qualquer erro aqui = barra.
 */
/**
 * A4 (s369, P2 da s454): os arquivos de outra frente para o `rm`. Sem a foto da abertura (o estado nao gravou, a
 * abertura nao rodou), a trava ficava aberta: vale o git de agora, que inclui o trabalho desta sessao (mais estrito, e
 * o arquivo limpo volta pelo git). Fora de repositorio nao ha outra frente: lista vazia. Repositorio cujo git falha:
 * lanca, e o chamador barra.
 */
function fotoDaAbertura(s, raiz) {
  if (Array.isArray(s.gitAbertura)) return s.gitAbertura;
  const git = require('./lib/git.js');
  const agora = git.modificados(raiz);
  if (agora !== null) return agora;
  if (git.correr(raiz, ['rev-parse', '--is-inside-work-tree']) === null) return [];
  throw new Error('git status falhou e a foto da abertura falta');
}

/**
 * #31: o evento sem `cwd` nao diz em que pasta o shell esta. O nome relativo, resolvido contra a pasta do gancho,
 * aprovava um arquivo do escopo enquanto o shell apagava outro: sem `cwd`, so o caminho absoluto se confere.
 */
function pastaConhecida(e, nomes) {
  return !!e.cwd || nomes.every(function (nome) { return require('node:path').isAbsolute(nome); });
}

/** `recusados` (opcional) recebe os nomes que barraram o comando, para o motivo (D1011). */
function apagaSoNoEscopo(e, comando, raiz, projeto, recusados) {
  try {
    if (!projeto) return false;
    const nomes = destrutivo.arquivosNomeados(comando, e.tool_name);
    if (!nomes || destrutivo.bloqueadoPeloProjeto(comando, projeto)) return false;
    const fs = require('node:fs');
    const path = require('node:path');
    const caminho = require('./lib/caminho.js');
    const escopoLib = require('./lib/escopo.js');
    const glob = require('./lib/glob.js');
    const s = estado.ler(e.session_id);
    const esc = escopoLib.carregar(raiz, s.frente);
    if (!esc) return false;
    const deOutraFrente = projetoLib.travasDe(projeto).outraFrente !== false
      ? fotoDaAbertura(s, raiz).map(function (p) { return String(p).toLowerCase(); }) : [];
    if (!pastaConhecida(e, nomes)) return false;
    const base = e.cwd || raiz;
    const raizReal = fs.realpathSync.native(raiz);
    const pastaVazia = destrutivo.apagaPastaVazia(comando, e.tool_name); // #29: rmdir e rm -d
    const passa = function (bruto) {
      // A2-07: o arquivo da worktree do subagente isolado vale pelo caminho de dentro dela (lib/caminho.js)
      const naWorktree = caminho.naWorktreeDoClaude(bruto);
      const alvo = naWorktree ? naWorktree.rel : bruto;
      if (!alvo || /^\.claude(\/|$)|(^|\/)\.git(\/|$)/i.test(alvo)) return false;
      // #57: o escopo saiu de .claude/ e levou a guarda junto: ele nao autoriza apagar a si mesmo nem as frentes
      if (escopoLib.ehDoEscopo(alvo)) return false;
      if (glob.casaAlgum(projeto.intocaveis, alvo) || escopoLib.declaradoFora(alvo, esc)) return false;
      if (!escopoLib.dentro(alvo, esc)) return false;
      // a foto da abertura e o git do projeto principal; a worktree e outra copia, que ela nao descreve
      return !!naWorktree || deOutraFrente.indexOf(alvo.toLowerCase()) === -1;
    };
    const apagavel = function (nome) {
      const abs = path.resolve(base, nome);
      let st = null;
      // fail-closed: o erro que nao e ENOENT sobe e o catch de fora nao libera
      try { st = fs.lstatSync(abs); } catch (err) { if (!err || err.code !== 'ENOENT') throw err; }
      /* o que nao existe (ja apagado) nao tem caminho real e o rm nao leva nada: vale o nome escrito, no mesmo escopo
         (o curinga ja foi recusado no arquivosNomeados). Menos o pedaco com ponto ou espaco no fim: o Node nao o
         acha, e o Windows o apara e apaga o outro (`segredo.txt.` leva `segredo.txt`) */
      if (!st) {
        if (String(nome).split(/[\\/]/).some(function (p) { return p !== '.' && p !== '..' && /[. ]$/.test(p); })) {
          return false;
        }
        return passa(caminho.relativoAoProjeto(abs, raiz));
      }
      /* #29: a pasta so no rmdir/rm -d e so vazia (o lstat da juncao e do link nao e pasta: barra) */
      if (!st.isFile() && !(pastaVazia && st.isDirectory() && fs.readdirSync(abs).length === 0)) return false;
      /* confere o nome REAL, que e o que o shell apaga: o nome curto 8.3 (`SEGRED~1.TXT`) e a juncao numa pasta-mae
         (para fora do projeto, ou para .claude/) dao um texto escrito que nao e o do arquivo */
      return passa(caminho.relativoAoProjeto(fs.realpathSync.native(abs), raizReal));
    };
    const fora = nomes.filter(function (nome) { return !apagavel(nome); });
    if (recusados) recusados.push.apply(recusados, fora);
    return fora.length === 0;
  } catch (err) { return false; } // fail-closed: o que nao se conferiu nao se libera
}

/**
 * A5a (s369, leva 12 do Codex: `cmd /c del /q saida\LICENCAS.txt` passou e levou o arquivo a preservar): o apagar que a
 * classificacao nao acha destrutivo (sem -f, sem -r, um arquivo so) tambem confere o escopo, quando o projeto declara
 * um (D785 item 4: "fora do escopo seguem barrados"). Sem projeto.json ou sem escopo, segue como antes (passa): o rm
 * simples nunca foi barrado sem escopo, e barrar todo rm seria mais duro que o portao de gravar. Devolve o motivo
 * (texto do REGRAS, comecando por "rm " para o aviso dar a forma que passa) ou null.
 */
function apagarForaDoEscopo(e, comando, raiz, projeto) {
  let comEscopo = false;
  try {
    if (!projeto) return null;
    const s = estado.ler(e.session_id);
    if (!require('./lib/escopo.js').carregar(raiz, s.frente)) return null;
    comEscopo = true;
    // A5d (s369): o apagar por API do sistema nao tem nome que se confira; o motivo diz como apagar pelo nome
    if (destrutivo.apagaPorApi(comando, e.tool_name)) return destrutivo.MOTIVO_APAGA_POR_API;
    const nomes = destrutivo.arquivosNomeados(comando, e.tool_name);
    if (nomes) {
      const fora = [];
      if (apagaSoNoEscopo(e, comando, raiz, projeto, fora)) return null;
      // D1011: sem dizer qual, o Codex desistia tambem dos que passam
      const quais = fora.length && fora.length < nomes.length
        ? ': ' + fora.slice(0, 5).join(', ') + (fora.length > 5 ? ' e mais ' + (fora.length - 5) : '') +
          (fora.length > 1 ? ' (sem eles, o resto passa)' : ' (sem ele, o resto passa)') : '';
      return 'rm de arquivo fora do escopo ou dos permitidos' + quais;
    }
    return destrutivo.temApagar(comando) ? 'rm dentro de comando composto (apague arquivo por arquivo, num comando so)'
      : null;
  } catch (err) {
    // fail-open antes de o escopo ser lido: sem escopo, o apagar simples sempre passou (A5a).
    // fail-closed depois (F5b): com escopo declarado, o apagar que nao se conferiu e negado; o que nao apaga segue.
    if (!comEscopo) return null;
    let apaga = true;
    try { apaga = destrutivo.temApagar(comando); } catch (err2) { apaga = true; } // fail-closed: na duvida, apaga
    return apaga ? 'rm que nao se conferiu contra o escopo (a conferencia quebrou; apague arquivo por arquivo, ' +
      'pelo nome, num comando so)' : null;
  }
}

/**
 * A5f (leva 16 do luna: no turno da ampliacao, o `rm saida/util.js`, que ja estava em `saida/*.js`, foi barrado e a
 * tarefa ficou pela metade - D7). Todos os arquivos nomeados estao no escopo da ABERTURA do turno (a foto da A5e)?
 * Entao a ampliacao nao muda nada para eles, e o apagar segue para as conferencias de sempre. Sem a foto (sem git, sem
 * escopo na abertura), false: a A5b barra como antes.
 */
function nomeadosNaAbertura(e, comando, raiz, ab) {
  if (!ab || !Array.isArray(ab.dentro)) return false;
  const nomes = destrutivo.arquivosNomeados(comando, e.tool_name);
  if (!nomes || !nomes.length) return false;
  if (!pastaConhecida(e, nomes)) return false;
  const path = require('node:path');
  const escopoLib = require('./lib/escopo.js');
  const caminho = require('./lib/caminho.js');
  const esc = { dentro: ab.dentro, fora: Array.isArray(ab.fora) ? ab.fora : [] };
  return nomes.every(function (nome) {
    const bruto = caminho.relativoAoProjeto(path.resolve(e.cwd || raiz, nome), raiz);
    const naWorktree = caminho.naWorktreeDoClaude(bruto);
    const rel = naWorktree ? naWorktree.rel : bruto;
    return !!rel && escopoLib.dentro(rel, esc) && !escopoLib.declaradoFora(rel, esc);
  });
}

io.blindar(function () {
  io.lerEntrada(function (e) {
    const comando = (e.tool_input || {}).command;
    if (!comando) return io.permitir();

    const raiz = config.raizDoProjeto(e.cwd || process.cwd());
    const raizes = config.raizesDaSessao(e.cwd || process.cwd());
    const projeto = config.carregarProjeto(raiz);

    // D786 passo 5 (s348, rodada ccds2: o DeepSeek recebeu "releia" e seguiu por Add-Content no PowerShell): o "releia"
    // do compact tambem e cobrado no shell do agente principal, antes de tudo (o escape e as travas sao do destrutivo).
    // Todo comando salvo o que cita o handoff: ele e a releitura onde nao ha Read (Codex), e o PostToolUse
    // (marcar-trabalho.js) o conta como cumprida. Uma contagem so com o portao do Write/Edit (reinjecao.cobrarOrdem),
    // mesmo balde e mesmo motivo.
    // atalho: o "grave primeiro" nao e cobrado aqui. limite: a skill do handoff roda comandos (a hora, os agentes
    // rodando), e o shell segue livre ate o handoff novo. trocar quando: uma rodada ao vivo mostrar o modelo seguindo
    // pelo shell sem gravar o handoff pedido.
    // Tudo no try: este bloco roda antes do portao destrutivo, e uma excecao aqui (que o io.blindar viraria permitir)
    // nunca pode deixar passar o comando destrutivo. Falhou: sem cobranca, e o comando segue para os portoes abaixo.
    let motivoDaOrdem = null;
    try {
      const ordem = estado.ler(e.session_id).ordemDoCompact;
      if (!e.agent_id && ordem && typeof ordem === 'object' && ordem.tipo === 'reler' &&
          typeof ordem.arquivo === 'string' && require('node:fs').existsSync(ordem.arquivo)) {
        // tardio: puxa a reabertura inteira (plano, saude, transcricoes), e so a ordem pendente precisa dela
        const reinjecao = require('./lib/reinjecao.js');
        if (!reinjecao.comandoCitaHandoff(comando, ordem.arquivo) && reinjecao.cobrarOrdem(e.session_id)) {
          try { estado.incrementar(e.session_id, 'ordem_do_compact'); } catch (err) { /* idem: o balde vale menos */ }
          motivoDaOrdem = reinjecao.motivoDaOrdem(ordem, raiz);
        }
      }
    } catch (err) { motivoDaOrdem = null; } // fail-open: sem a cobranca da ordem do compact, os portoes abaixo seguem
    if (motivoDaOrdem) return io.negarFerramenta(motivoDaOrdem);

    // X2b: o botao honesto de desligar. Substitui o comandosLiberados:[".*"],
    // que desligava o portao por efeito colateral e sem dizer que desligava.
    // So `=== false` literal desliga: "false", 0, null e ausente ficam LIGADOS.
    const travas = projetoLib.travasDe(projeto);
    if (travas.destrutivo === false) return io.permitir();

    // Escape declarado pelo dono, em projeto.json.
    // X1: texto itera letra a letra no for..of e libera quase tudo; objeto e
    // numero ESTOURAM, e io.blindar (io.js:69) vira exit 0 mudo - portao que
    // estoura PERMITE. No lado LIBERADO, "nao entendi o valor" tem de virar
    // NEGO: quem escreveu sem colchetes le o motivo e corrige, e permitir
    // "rm -rf /" calado nao tem desfazer. O lado bloqueado e o contrario, e
    // por isso nao muda nesta rodada (D105).
    // D958 P1: so os padroes em vigor hoje (o texto, e o objeto ou a dispensa do destrutivo ate o fim do dia do `ate`).
    const liberados = projetoLib.padroesEmVigor(projeto, 'destrutivo', require('./lib/texto.js').diaLocal(new Date()));
    for (const padrao of liberados) {
      // X1 um nivel abaixo: new RegExp faz ToString. [".*"] vira ".*", [] vira
      // "" (universal) e {} vira "[object Object]" - classe de caracteres COM
      // espaco, que casa quase todo comando. E o mesmo idioma que validar() ja
      // usa em projeto.js:143, e que este laco nunca herdou.
      if (typeof padrao !== 'string') continue;
      let casa = false;
      try { casa = new RegExp(padrao, 'i').test(comando); } catch (err) { /* fail-closed: padrao ruim nao libera */ }
      // pendencia #6 (0.38.0): a decisao fora do try. No portao-shell.js (io.rodarJuntos) o io.permitir lanca a PARADA,
      // que o catch acima engolia: o portao seguia e gravava a marca do aviso do cd e o balde do destrutivo.
      if (casa) return io.permitir();
    }

    const shell = require('./lib/shell.js');
    const problemas = shell.conferir(comando, projeto && projeto.plataforma, e.tool_name);
    if (problemas.length) {
      // D420/SH-02: o contador e acessorio. Estado fora do ar (diretorio nao gravavel) lancava aqui,
      // `io.blindar` liberava e o comando RODAVA: o incrementar nunca pode ficar entre o veredito e a negacao.
      let tentativa = 1;
      try { tentativa = estado.incrementar(e.session_id, 'shell_idioma_errado'); } catch (err) { /* o balde vale menos que a negacao */ }
      return io.negarFerramenta(shell.motivoIdioma(comando, problemas, tentativa));
    }

    // F3d (D828): o comando que faria outra coisa do que parece (heredoc que come a barra, grep -c antes de &&, grep -P
    // no Git Bash) nao roda; o aviso traz o conserto. Mesmo lugar e mesma liberacao do idioma errado, logo acima. O
    // sistema e o declarado no projeto.json, como o do idioma: sem plataforma declarada, o grep -P nao se confere.
    const armadilhas = require('./lib/armadilhas-shell.js');
    const plataforma = projeto && projeto.plataforma;
    const achadas = armadilhas.achar(comando, e.tool_name, plataforma && plataforma.so, e.cwd);
    if (achadas.length) {
      try { estado.incrementar(e.session_id, 'armadilha_shell'); } catch (err) { /* o balde vale menos que a negacao */ }
      return io.negarFerramenta(armadilhas.motivo(comando, achadas));
    }

    // R1 (pedido do dono, 2026-11-12): o clone de estudo de uma referencia e so para ler; o comando que rodaria codigo
    // dele (o script, o interprete com o script, o gerenciador de pacote na pasta dele) nao roda. Mesmo lugar e mesma
    // liberacao das armadilhas, acima. O registro que nao se le nao barra nada (pastas.executaNoEstudo).
    const pastas = require('./lib/pastas.js');
    const estudo = pastas.executaNoEstudo(comando, e.cwd || process.cwd());
    if (estudo) {
      try { estado.incrementar(e.session_id, 'codigo_do_estudo'); } catch (err) { /* o balde vale menos que a negacao */ }
      return io.negarFerramenta(pastas.motivoDoEstudo(comando, estudo));
    }

    const r = destrutivo.classificar(comando, projeto);
    // D997 (decisao do dono): apagar so dentro da temporaria do sistema passa, mesmo pasta inteira
    if ((r.destrutivo || destrutivo.alvosDoApagar(comando, e.tool_name)) &&
      require('./lib/apagar-no-temp.js').apagaSoNoTemp(comando, e.tool_name, e.cwd, raizes, projeto)) return io.permitir();
    // A5b (s369): o escopo ampliado neste turno nao vale para apagar (o da abertura do turno vale); o turno seguinte,
    // aberto pela mensagem do dono, libera.
    let ampliadoNoTurno = false;
    let naAbertura = false;
    /* o estado que nao se le nao derruba o portao (o io.blindar liberaria o comando inteiro): segue sem a marca */
    let s = {};
    try {
      s = estado.ler(e.session_id);
      ampliadoNoTurno = s.escopoAmpliadoNoTurno === true;
    } catch (err) {
      // fail-open: sem a marca do turno a A5b nao dispara; apagaSoNoEscopo / apagarForaDoEscopo abaixo leem o estado de
      // novo (estado.ler nao lanca: o ilegivel vira {}) e conferem o escopo, que fecha depois de lido (F5b)
      ampliadoNoTurno = false;
    }
    // revisao (P1): try proprio - a foto torta que fizesse lancar nao pode zerar a marca acima; falhou, a A5b barra
    try { naAbertura = ampliadoNoTurno && nomeadosNaAbertura(e, comando, raiz, s.aberturaDoTurno); } catch (err) {
      naAbertura = false; // fail-closed: a A5b barra
    }
    if (ampliadoNoTurno && !naAbertura && (destrutivo.arquivosNomeados(comando, e.tool_name) ||
      destrutivo.temApagar(comando) || destrutivo.apagaPorApi(comando, e.tool_name))) {
      try { estado.incrementar(e.session_id, 'comando_destrutivo'); } catch (err) { /* o balde vale menos */ }
      return io.negarFerramenta(destrutivo.motivo(comando, { motivo: destrutivo.MOTIVO_APAGAR_DEPOIS_DE_AMPLIAR }));
    }
    if (r.destrutivo && apagaSoNoEscopo(e, comando, raiz, projeto)) return permitirComQuemCita(e, comando, raiz);
    /* #29: o apagar nomeado com -f fora do escopo (ou num padrao de comandosBloqueados) leva o motivo do escopo, o
       mesmo do rm sem -f, nao o "forcado" */
    const fora = r.destrutivo && !destrutivo.arquivosNomeados(comando, e.tool_name) ? null
      : apagarForaDoEscopo(e, comando, raiz, projeto);
    if (fora) {
      try { estado.incrementar(e.session_id, 'comando_destrutivo'); } catch (err) { /* o balde vale menos */ }
      return io.negarFerramenta(destrutivo.motivo(comando, { motivo: fora }));
    }
    if (r.destrutivo) {
      // D420/SH-02: idem - o contador nunca impede a negacao.
      try { estado.incrementar(e.session_id, 'comando_destrutivo'); } catch (err) { /* idem */ }
      // V1 (D846): o aviso lista o que o apagar levaria; a lista e acessoria, qualquer falha sai sem ela e nega igual.
      // O cwd vem do evento, sem cair no do processo: com ele ausente ou torto, a lista resolveria a pasta errada.
      let comLista = null;
      try {
        const nomes = destrutivo.alvosDoApagar(comando, e.tool_name);
        if (nomes) comLista = destrutivo.motivo(comando, r, require('./lib/alvo-apagar.js').descrever(nomes, e.cwd, raiz));
      } catch (err) { comLista = null; } // fail-closed: sem a lista, o aviso de sempre, e a negacao abaixo e a mesma
      return io.negarFerramenta(comLista || destrutivo.motivo(comando, r));
    }

    // 0.3.4/item 2 (D286): por ULTIMO, depois do escape e dos dois portoes acima - o que ja era
    // negado segue negado pelo mesmo motivo e no mesmo balde. O `cd` solto deixa a pasta errada
    // para o comando seguinte; a mensagem mostra a forma certa.
    const solto = shell.cdSolto(comando, e.tool_name, projeto && projeto.plataforma, e.cwd, undefined, raizes);
    // D945 (estudo A): no modo auto do Claude Code o comando reescrito perdia o veredito do modo auto, e as outras
    // chamadas da mesma resposta tambem; ali o cd solto nega, com a forma certa, e so esta chamada volta.
    // D1033 (#72): o Claude Code 2.1.353 consertou isso; dele em diante a reescrita da D486 vale tambem no modo auto
    // (lib/modo-auto.js le a versao na transcricao; sem ela, a negacao de antes). So se le com um cd solto na mao.
    const modoAuto = !!solto && require('./lib/modo-auto.js').recusaMudanca(e);
    // D486 (s108): na ferramenta Bash, declarada, o comando vai em subshell pelo updatedInput (provado com
    // `claude -p` no 2.1.296) em vez de negado. Sem permissionDecision: a pergunta de permissao normal segue. Nao
    // enche o cd_solto, que e balde de bloqueio. O que nao da para envolver segue negado, abaixo.
    const envolto = solto && e.tool_name === 'Bash' && !modoAuto ? shell.envolverEmSubshell(comando, solto) : null;
    if (envolto) {
      // D569: o aviso inteiro sai uma vez por sessao; depois, a linha curta. Estado fora do ar: inteiro (avisar a mais
      // e melhor que calar, como o F3-20 abaixo).
      let jaAvisou = false;
      try {
        estado.alterar(e.session_id, function (s) {
          jaAvisou = !!s.avisouCdCorrigido;
          s.avisouCdCorrigido = true;
          return s;
        });
      } catch (err) { jaAvisou = false; } // fail-open (so o aviso): sai inteiro de novo
      // F3c (D828): depois do 1o aviso da sessao, a reescrita segue calada (a linha curta saiu 838 vezes numa sessao).
      const saida = { hookEventName: 'PreToolUse', updatedInput: Object.assign({}, e.tool_input, { command: envolto }) };
      if (!jaAvisou) saida.additionalContext = shell.avisoCdCorrigido(solto, false);
      return io.permitir({ hookSpecificOutput: saida });
    }
    if (solto) {
      // D420/SH-02: idem.
      try { estado.incrementar(e.session_id, 'cd_solto'); } catch (err) { /* idem */ }
      return io.negarFerramenta(shell.motivoCdSolto(comando, solto, { modoAuto: modoAuto }));
    }

    // 0.3.5/D294: tabela do PowerShell (ou regra dela) que nao se le -> o comando PASSA e sai aviso,
    // uma vez por SESSAO. Nada se nega por arquivo estragado. Molde do portao-apelido: `systemMessage`
    // chega ao USUARIO e `additionalContext` ao agente; sem `permissionDecision` (um "allow" pularia
    // a pergunta de permissao que o usuario veria normalmente).
    const quebra = shell.problemasDaTabela(projeto && projeto.plataforma, e.tool_name);
    if (quebra.length) avisarUmaVez(e.session_id, 'avisouTabelaShell', () => shell.avisoTabela(quebra));
    // D721 (A1-06): padrao de comandosBloqueados que nao compila nao barra nada; o mesmo aviso de uma vez por sessao.
    const recusadas = destrutivo.regrasRecusadas(projeto);
    if (recusadas.length) {
      avisarUmaVez(e.session_id, 'avisouBloqueadoInvalido', () => destrutivo.avisoRecusadas(recusadas));
    }

    permitirComQuemCita(e, comando, raiz);
  });
});
