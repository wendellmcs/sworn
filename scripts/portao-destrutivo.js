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

/**
 * D785 item 4 (s369, 2.4): o `rm`/`Remove-Item` de arquivos nomeados (destrutivo.arquivosNomeados) passa quando CADA
 * arquivo existe como arquivo comum dentro do projeto, fora de `.claude/` e de `.git` (apagar o projeto.json desligaria
 * as travas), fora dos intocaveis e do "Fora", na lista "Dentro" do escopo em vigor (exigido em qualquer marcha), e
 * nao estava modificado quando a sessao abriu (`gitAbertura`: trabalho nao commitado de outra frente). E o
 * portao-escopo.js (:153-226) para gravar, mais estrito em dois pontos de proposito, porque apagar nao tem desfazer: o
 * escopo vale na marcha rapida, e o arquivo de outra frente barra mesmo dentro do escopo. Sem projeto.json, sem escopo
 * ou com padrao do dono em `comandosBloqueados` casando: barra. Qualquer erro aqui = barra.
 * `recusados` (opcional) recebe os nomes que barraram o comando, para o motivo (D1011).
 */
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

const TETO_DO_ROTEIRO = 256 * 1024;
const TETO_DE_LEITURAS = 30;
const TETO_DO_DISCO_MS = 10000;
const INSTALADO = /^(?:\/(?:usr|bin|sbin|opt|etc|lib)\/|[a-z]:[\\/](?:windows|program files(?: \(x86\))?)[\\/])/i;
// ELF, MZ e Mach-O: o programa compilado, que o shell nao le como texto
const PROGRAMA = /^(?:7f454c46|4d5a|cffaedfe|cefaedfe|cafebabe)/;

/**
 * #121e e #122i: o que o texto do comando nao mostra e so o disco sabe. O apelido gravado do git (lido com `git config
 * --get`, com os argumentos da chamada no fim) e o script de shell se classificam como se estivessem escritos na linha; o
 * que eles chamam tambem. O que o script tem escrito so conta quando nao esta no ultimo commit (o arquivo inteiro, ou as
 * linhas que mudaram desde ele): o que esta la ja foi revisado. Devolve { destrutivo: true, motivo } ou null.
 * Postura: o que nao existe ou nao e arquivo passa (fail-open: o shell tambem nao o roda). O script fora do ultimo commit
 * que nao se le (mais de 256 KB, byte nulo sem ser programa compilado, ou arquivo que nao abre), o git que nao responde a
 * tempo, a leitura que quebra e a linha com roteiros demais barram (fail-closed).
 * Limite: passam o script commitado nesta sessao, a linha nova que so apaga junto de uma antiga que ja barrava (o alvo
 * trocado depois de uma `\`), o instalado (pastas do sistema e pasta com ponto na casa: ~/.nvm, ~/.bashrc), o grande chamado
 * direto com a 1a linha de outro interpretador (node, python), o que muda entre esta leitura e a execucao, e o caminho com
 * variavel que nao seja a casa ou a pasta atual.
 */
function barraPeloDisco(cwd, comando, projeto, contaDada) {
  const conta = contaDada || { fim: Date.now() + TETO_DO_DISCO_MS, leituras: 0, vistos: new Set(), cwd: cwd, raiz: undefined };
  const nega = function (motivo) { return { destrutivo: true, motivo: motivo }; };
  const cheia = function () { return ++conta.leituras > TETO_DE_LEITURAS || Date.now() > conta.fim; };
  const classificar = function (texto) { return destrutivo.classificar(texto, projeto, { prazo: Math.max(0, conta.fim - Date.now()) }); };
  const demais = 'a linha chama scripts ou apelidos do git demais para a trava ler; rode um de cada vez';
  let achado = '';
  try {
    const externas = destrutivo.chamadasExternas(comando);
    for (const a of externas.apelidos) {
      achado = 'git ' + a.nome;
      for (const pasta of pastasDe(cwd, a.pastas)) {
        const chave = ['git', pasta, a.nome, a.resto].concat(a.globais).join('\n');
        if (conta.vistos.has(chave)) continue;
        conta.vistos.add(chave);
        if (cheia()) return nega(demais);
        const falha = {};
        const valor = require('./lib/git.js').correr(pasta, a.globais.concat('config', '--get', 'alias.' + a.nome), { falha: falha });
        if (falha.timeout) return nega('o git nao respondeu a tempo se "' + a.nome + '" e um apelido; escreva o comando do git por extenso');
        if (valor === null || !valor.trim()) continue; // sem apelido com esse nome: o git recusa, ou e um git-<nome> do PATH
        const linha = destrutivo.linhaDoApelido(valor, a.resto);
        const direto = classificar(linha);
        const r = direto.destrutivo ? direto : barraPeloDisco(pasta, linha, projeto, conta);
        if (r) {
          return nega('o apelido do git "' + a.nome + '" roda "' + linha.slice(0, 80) + '", que a trava barraria (' + r.motivo +
            '); veja com git config --get alias.' + a.nome + ' e escreva o comando por extenso, sem essa parte');
        }
      }
    }
    for (const x of externas.roteiros) {
      achado = x.arquivo;
      for (const pasta of pastasDe(cwd, x.pastas)) {
        const abs = caminhoDoShell(x.arquivo, pasta);
        const chave = [x.direto, pasta, abs].join('\n'); // com a pasta: o que o script chama se resolve nela
        if (conta.vistos.has(chave)) continue;
        conta.vistos.add(chave);
        if (cheia()) return nega(demais);
        if (conta.raiz === undefined) conta.raiz = raizDosScripts(conta.cwd);
        const lido = textoDoRoteiro(abs, conta.raiz, x.direto);
        if (lido === null) continue;
        const quem = 'o script ' + x.arquivo.slice(-80);
        const direto = lido.ilegivel ? null : classificar(lido.texto);
        const commit = lido.ilegivel || direto.destrutivo ? foraDoCommit(abs) : null;
        if (commit && lido.ilegivel) return nega(quem + ' ' + commit.razao + ' e ' + lido.ilegivel + ', e a trava nao o le; ' + lido.conselho);
        const barrado = commit ? oQueOCommitNaoTem(lido.texto, direto, commit.antes, classificar) : null;
        if (barrado) {
          return nega(quem + ' ' + commit.razao + ' e tem o que a trava barra' + (barrado.linha ? ', na linha ' + barrado.linha : '') +
            ': ' + barrado.motivo + '; tire essa parte do script e rode de novo');
        }
        if (lido.ilegivel) continue;
        const r = barraPeloDisco(pasta, lido.texto, projeto, conta);
        if (r) return nega(quem + ' roda o que a trava barra: ' + r.motivo);
      }
    }
    return null;
  } catch (err) { // fail-closed: o que nao se conseguiu ler barra
    return nega(achado ? 'a trava nao conseguiu ler o que "' + achado.slice(0, 80) + '" roda; escreva o comando por extenso'
      : 'a trava nao conseguiu separar os comandos da linha; rode cada comando numa chamada propria');
  }
}
/** A 1a linha do script que sozinha a trava barra: { linha, motivo }; null se nenhuma (o que barra e o conjunto). */
function linhaQueBarra(texto, classificar) {
  const linhas = texto.split('\n');
  for (let k = 0; k < linhas.length; k++) {
    const r = classificar(linhas[k]);
    if (r.motivo === destrutivo.MOTIVO_SEM_TEMPO) return null;
    if (r.destrutivo) return { linha: k + 1, motivo: r.motivo };
  }
  return null;
}
/**
 * O que barra no script e que o commit nao tem: { linha, motivo } (`linha` 0 quando so o conjunto barra), ou null quando
 * tudo o que barra ja estava la. `antes` e o texto do commit, null quando ele nao tem o arquivo. As linhas que o commit ja
 * tem ficam em branco, para o numero das outras valer.
 */
function oQueOCommitNaoTem(texto, direto, antes, classificar) {
  let novo = texto;
  let r = direto;
  if (antes !== null) {
    const velhas = new Set(antes.split('\n'));
    novo = texto.split('\n').map(function (l) { return velhas.has(l) ? '' : l; }).join('\n');
    const soNovas = classificar(novo);
    if (soNovas.destrutivo) r = soNovas;
    else {
      const la = classificar(antes);
      if (la.destrutivo && la.motivo !== destrutivo.MOTIVO_SEM_TEMPO) return null;
    }
  }
  return linhaQueBarra(novo, classificar) || { linha: 0, motivo: r.motivo };
}
/** As pastas em que o comando pode estar: a do evento e a que os `cd` escritos antes dele dao. */
function pastasDe(cwd, trocas) {
  const fim = trocas.reduce(function (pasta, p) { return caminhoDoShell(p, pasta); }, cwd);
  return fim === cwd ? [cwd] : [fim, cwd];
}
/**
 * O caminho como o shell o abre: a casa, a pasta atual e, no Windows, o `/c/x` e o `/tmp` do Git Bash. Fora do Windows, a
 * barra invertida separa pastas so para o PowerShell: vale assim quando o nome escrito nao existe e o com a barra normal sim.
 */
function caminhoDoShell(palavra, pasta) {
  const casa = require('node:os').homedir();
  let p = String(palavra).replace(/^(?:~|\$HOME|\$\{HOME\}|\$env:USERPROFILE)(?=[\\/]|$)/i, function () { return casa; })
    .replace(/^(?:\$PWD|\$\{PWD\}|\$\(pwd\))(?=[\\/]|$)/i, function () { return pasta; });
  if (process.platform === 'win32' && /^\/(?:tmp|[a-z])(?=\/|$)/i.test(p)) {
    p = require('./lib/armadilhas-shell.js').noWindows(p, pasta) || p;
  }
  const { resolve } = require('node:path');
  const { existsSync } = require('node:fs');
  const abs = resolve(pasta, p);
  if (process.platform === 'win32' || !p.includes('\\') || existsSync(abs)) return abs;
  const comBarra = resolve(pasta, p.replace(/\\/g, '/'));
  return existsSync(comBarra) ? comBarra : abs;
}
/** A raiz do projeto da `cwd` para dizer se um script e dele: a do projeto.json; sem ele, a do repositorio (`.git`); sem os dois, a `cwd`. */
function raizDosScripts(cwd) {
  const fs = require('node:fs');
  const path = require('node:path');
  const doSworn = config.raizDoProjeto(cwd);
  if (fs.existsSync(path.join(doSworn, '.claude', 'sworn', 'projeto.json'))) return doSworn;
  const casa = path.resolve(require('node:os').homedir());
  // a casa versionada (dotfiles) nao e projeto: o que esta em ~/.x segue instalado
  for (let d = path.resolve(cwd); d !== casa && d !== path.dirname(d); d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, '.git'))) return d;
  }
  return cwd;
}
/**
 * O script lido: { texto } (como textoDoShell o da), { ilegivel: a razao, conselho } ou null (o que nao se le aqui: o que
 * nao existe, o instalado fora do projeto e o programa compilado).
 */
function textoDoRoteiro(abs, raiz, direto) {
  const fs = require('node:fs');
  const path = require('node:path');
  const foraDe = function (pasta, p) { return /^(?:\.\.(?:[\\/]|$)|[a-z]:)/i.test(path.relative(pasta, p)); };
  const fora = foraDe(raiz, abs);
  const casa = require('node:os').homedir();
  if ((fora || !foraDe(raiz, casa)) && /^\.[^.\\/]/.test(path.relative(casa, abs))) return null; // ~/.x, mesmo com a casa (ou uma pasta acima dela) por projeto
  if (INSTALADO.test(abs) && (fora || !INSTALADO.test(raiz + '/'))) return null;
  let b;
  let grande;
  try {
    const st = fs.statSync(abs);
    if (!st.isFile()) return null;
    grande = st.size > TETO_DO_ROTEIRO;
    const fd = fs.openSync(abs, 'r');
    try {
      b = Buffer.alloc(Math.min(st.size, TETO_DO_ROTEIRO));
      b = b.subarray(0, fs.readSync(fd, b, 0, b.length, 0));
    } finally { fs.closeSync(fd); }
  } catch (err) {
    // fail-open: o que nao existe o shell tambem nao roda; o atalho de programa do Windows (WindowsApps) nao se abre
    if (/^(?:ENOENT|ENOTDIR|ELOOP|ENAMETOOLONG)$/.test(err.code) || /\.exe$/i.test(abs)) return null;
    return { ilegivel: 'nao abriu para leitura (' + (err.code || 'erro sem codigo') + ')',
      conselho: 'confira a permissao de leitura do arquivo, ou escreva o comando por extenso' };
  }
  const fim = b.indexOf(10);
  const cabeca = fim === -1 ? b : b.subarray(0, fim);
  if (cabeca.includes(0) && PROGRAMA.test(b.toString('hex', 0, 4))) return null;
  const nulo = !emUtf16(b) && b.includes(0);
  if (nulo || grande) {
    const chamada = cabeca.toString('latin1');
    if (direto && /^#!/.test(chamada) && !/sh(?:\.exe)?(?:\s|$)/i.test(chamada)) return null; // quem le e o node, o python...
    return nulo ? { ilegivel: 'tem byte nulo', conselho: 'escreva o comando por extenso' }
      : { ilegivel: 'tem mais de 256 KB', conselho: 'escreva o comando por extenso, ou divida o script' };
  }
  return { texto: textoDoShell(b, abs) };
}
function emUtf16(b) { return b.length > 1 && b[0] === 0xff && b[1] === 0xfe; }
/** Os bytes de um script como texto, uma linha por `\n`: o comentario do .bat sai em branco; o de `#` o classificar ja ignora. */
function textoDoShell(b, abs) {
  const lote = /\.(?:bat|cmd)$/i.test(abs);
  const linhas = b.toString(emUtf16(b) ? 'utf16le' : 'utf8').replace(/^\ufeff/, '').split(/\r\n|\n|\r/);
  return (!lote ? linhas : linhas.map(function (l) {
    return /^\s*(?:@?rem(?:\s|$)|::)/i.test(l) ? '' : l.replace(/^\s*@/, '');
  })).join('\n');
}
/**
 * O arquivo e o do ultimo commit do repositorio dele? null quando e; senao { razao, antes }, com o texto do commit ou null.
 * Sem repositorio, sem commit ou com o git fora do ar, nao e (fail-closed).
 */
function foraDoCommit(abs) {
  const path = require('node:path');
  const git = require('./lib/git.js');
  const real = require('node:fs').realpathSync.native(abs);
  const pasta = path.dirname(real);
  const nome = './' + path.basename(real);
  if (git.correr(pasta, ['cat-file', '-e', 'HEAD:' + nome]) === null) return { razao: 'nao esta versionado no git', antes: null };
  // o git compara com os filtros dele: so o fim de linha do Windows nao e mudanca. O arquivo que o indice manda
  // ignorar (assume-unchanged, skip-worktree: marca diferente de H) ele nao olha no disco: vale o hash do conteudo, com os
  // filtros ou sem eles (o CRLF gravado no commit so confere sem). Sem resposta do git, a razao nao afirma mudanca
  const status = git.rodar(pasta, ['--literal-pathspecs', 'diff', '--quiet', '--no-ext-diff', 'HEAD', '--', nome]).status;
  let mudou = status === 1;
  if (status === 0) {
    if (/^H /.test(git.correr(pasta, ['--literal-pathspecs', 'ls-files', '-v', '--', nome]) || '')) return null;
    const doCommit = String(git.correr(pasta, ['rev-parse', 'HEAD:' + nome])).trim();
    for (const filtros of [[], ['--no-filters']]) {
      const hash = git.correr(pasta, ['hash-object'].concat(filtros, '--', path.basename(real)));
      if (hash && hash.trim() === doCommit) return null;
      mudou = !!hash;
    }
  }
  const r = git.rodar(pasta, ['show', 'HEAD:' + nome], { encoding: 'buffer' });
  return { razao: mudou ? 'mudou desde o ultimo commit' : 'nao se comparou com o ultimo commit', antes: r.status === 0 && Buffer.isBuffer(r.stdout) ? textoDoShell(r.stdout, abs) : null };
}
/**
 * #103: quem le a mensagem da trava e a IA, e ela escreve o projeto.json quando o poe no escopo. A `liberacao` (so as chaves
 * que liberam) nao vale quando a IA foi a ultima a gravar o arquivo (lib/toques.js) e esta maquina ainda nao a mostrou ao dono
 * (lib/afrouxamento.js, o aviso da abertura). O dono que salva o arquivo depois a poe de volta em vigor.
 * Limite: a gravacao que o PostToolUse nao ve (um script de node) e a abertura que ja a mostrou; ai fica o aviso da abertura.
 */
function escritaPelaIA(raiz, liberacao, dia) {
  try {
    const fs = require('node:fs');
    const abs = require('node:path').join(raiz, '.claude', 'sworn', 'projeto.json');
    const toques = require('./lib/toques.js');
    const toque = (estado.ler(toques.idDoProjeto(raiz)).mapa || {})[toques.chave(abs)];
    // sem a fracao: o toque e em ms inteiros, e a escrita da IA no mesmo ms passava por uma mais nova, do dono
    if (!toque || Math.floor(fs.statSync(abs).mtimeMs) > toque.em) return false;
    const afrouxamento = require('./lib/afrouxamento.js');
    let vistos = [];
    try { vistos = fs.readFileSync(afrouxamento.arquivoDoVisto(raiz, process.env), 'utf8').split('\n'); } catch (err) { /* fail-closed: nada foi visto */ }
    return afrouxamento.levantar(liberacao, dia).itens.every(function (i) { return vistos.indexOf(i.marca) === -1; });
  } catch (err) { return true; } // fail-closed: sem saber quem escreveu, a trava segue ligada
}
/** So os itens de comandosLiberados e dispensas que dao este `padrao` ao portao destrutivo. */
function soDoPadrao(projeto, padrao, dia) {
  const so = {};
  for (const chave of ['comandosLiberados', 'dispensas']) {
    so[chave] = (Array.isArray(projeto[chave]) ? projeto[chave] : []).filter(function (item) {
      return projetoLib.padroesEmVigor({ [chave]: [item] }, 'destrutivo', dia).indexOf(padrao) !== -1;
    });
  }
  return so;
}
const LIBERACAO_DA_IA = '\n\nAtencao: a liberacao que esta em .claude/sworn/projeto.json foi escrita pela IA e nao vale ate o dono salvar ele mesmo o arquivo.';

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
    // atalho: o "grave primeiro" nao e cobrado aqui.
    // limite: a skill do handoff roda comandos (a hora, os agentes rodando), e o shell segue livre ate o handoff novo.
    // trocar quando: uma rodada ao vivo mostrar o modelo seguindo pelo shell sem gravar o handoff pedido.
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
    const dia = require('./lib/texto.js').diaLocal(new Date());
    let daIA = false; // #103: ha uma liberacao que cobriria o comando, e quem a escreveu foi a IA
    const negar = function (texto) { return io.negarFerramenta(texto + (daIA ? LIBERACAO_DA_IA : '')); };
    if (travas.destrutivo === false) {
      daIA = escritaPelaIA(raiz, { travas: { destrutivo: false } }, dia);
      if (!daIA) return io.permitir();
    }

    // Escape declarado pelo dono, em projeto.json.
    // X1: texto itera letra a letra no for..of e libera quase tudo; objeto e
    // numero ESTOURAM, e io.blindar (io.js:69) vira exit 0 mudo - portao que
    // estoura PERMITE. No lado LIBERADO, "nao entendi o valor" tem de virar
    // NEGO: quem escreveu sem colchetes le o motivo e corrige, e permitir
    // "rm -rf /" calado nao tem desfazer. O lado bloqueado e o contrario, e
    // por isso nao muda nesta rodada (D105).
    // D958 P1: so os padroes em vigor hoje (o texto, e o objeto ou a dispensa do destrutivo ate o fim do dia do `ate`).
    const liberados = projetoLib.padroesEmVigor(projeto, 'destrutivo', dia);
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
      if (!casa) continue;
      if (!escritaPelaIA(raiz, soDoPadrao(projeto, padrao, dia), dia)) return io.permitir();
      daIA = true;
    }

    const shell = require('./lib/shell.js');
    const problemas = shell.conferir(comando, projeto && projeto.plataforma, e.tool_name);
    if (problemas.length) {
      // D420/SH-02: o contador e acessorio. Estado fora do ar (diretorio nao gravavel) lancava aqui,
      // `io.blindar` liberava e o comando RODAVA: o incrementar nunca pode ficar entre o veredito e a negacao.
      let tentativa = 1;
      try { tentativa = estado.incrementar(e.session_id, 'shell_idioma_errado'); } catch (err) { /* o balde vale menos que a negacao */ }
      return negar(shell.motivoIdioma(comando, problemas, tentativa));
    }

    // F3d (D828): o comando que faria outra coisa do que parece (heredoc que come a barra, grep -c antes de &&, grep -P
    // no Git Bash) nao roda; o aviso traz o conserto. Mesmo lugar e mesma liberacao do idioma errado, logo acima. O
    // sistema e o declarado no projeto.json, como o do idioma: sem plataforma declarada, o grep -P nao se confere.
    const armadilhas = require('./lib/armadilhas-shell.js');
    const plataforma = projeto && projeto.plataforma;
    const achadas = armadilhas.achar(comando, e.tool_name, plataforma && plataforma.so, e.cwd);
    if (achadas.length) {
      try { estado.incrementar(e.session_id, 'armadilha_shell'); } catch (err) { /* o balde vale menos que a negacao */ }
      return negar(armadilhas.motivo(comando, achadas));
    }

    // R1 (pedido do dono, 2026-11-12): o clone de estudo de uma referencia e so para ler; o comando que rodaria codigo
    // dele (o script, o interprete com o script, o gerenciador de pacote na pasta dele) nao roda. Mesmo lugar e mesma
    // liberacao das armadilhas, acima. O registro que nao se le nao barra nada (pastas.executaNoEstudo).
    const pastas = require('./lib/pastas.js');
    const estudo = pastas.executaNoEstudo(comando, e.cwd || process.cwd());
    if (estudo) {
      try { estado.incrementar(e.session_id, 'codigo_do_estudo'); } catch (err) { /* o balde vale menos que a negacao */ }
      return negar(pastas.motivoDoEstudo(comando, estudo));
    }

    const escrito = destrutivo.classificar(comando, projeto);
    const r = escrito.destrutivo ? escrito : barraPeloDisco(e.cwd || process.cwd(), comando, projeto) || escrito;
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
      return negar(destrutivo.motivo(comando, { motivo: destrutivo.MOTIVO_APAGAR_DEPOIS_DE_AMPLIAR }));
    }
    if (r.destrutivo && apagaSoNoEscopo(e, comando, raiz, projeto)) return permitirComQuemCita(e, comando, raiz);
    /* #29: o apagar nomeado com -f fora do escopo (ou num padrao de comandosBloqueados) leva o motivo do escopo, o
       mesmo do rm sem -f, nao o "forcado" */
    const fora = r.destrutivo && !destrutivo.arquivosNomeados(comando, e.tool_name) ? null
      : apagarForaDoEscopo(e, comando, raiz, projeto);
    if (fora) {
      try { estado.incrementar(e.session_id, 'comando_destrutivo'); } catch (err) { /* o balde vale menos */ }
      return negar(destrutivo.motivo(comando, { motivo: fora }));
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
      return negar(comLista || destrutivo.motivo(comando, r));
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
      // D569 e F3c: o aviso inteiro sai uma vez por sessao; depois, nenhum. Estado fora do ar: inteiro (avisar a mais e
      // melhor que calar, como o F3-20 abaixo).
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
      return negar(shell.motivoCdSolto(comando, solto, { modoAuto: modoAuto }));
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
  }, { campos: ['command'], ilegivel: io.negarIlegivel(true) }); // #84: entrada que nao le nega
});
