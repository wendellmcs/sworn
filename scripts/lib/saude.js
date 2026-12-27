'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { CALADOS, TOKENS_CONTEXTO } = require('./continuo.js');
const { veioDeSubagente } = require('./texto.js');
const { RODAR_SCRIPT_TEST, STASH, STASH_QUE_DEVOLVE, STASH_QUE_NAO_GUARDA, semIsolamento, semCitacao, semOGuardado,
  provasEquivalentes, pedacosDaProva, casaComAProva } = require('./prova-comando.js');
const transcricoes = require('./transcricoes.js');
const { caudaDoTranscript } = transcricoes;

// Gatilhos CONTAVEIS, do arquivo de regras do projeto. Basta UM; nao e preciso somar.
// O que nao da para contar nao vira gatilho fingido: fica de fora. O tamanho do contexto conta desde a
// D445: o Stop nao o recebe, mas recebe o transcript_path, e o ultimo `usage` dele da o numero.
const LIMIARES_PADRAO = {
  turnosComTrabalho: 15,   // conversa longa com edicao a cada turno
  revisoesFechadas: 2,     // 2+ tarefas com revisao independente fechadas
  bloqueios: 6,            // soma dos disparos de portao: sinal de desgaste
  arquivosTocados: 25,     // diff largo demais para caber na cabeca
  decisoesDoDono: 3,       // T10-2: respostas do dono a AskUserQuestion
  commits: 3,              // T10-3: git commit que passou (3, nao 1: o aviso sai uma vez por sessao)
  // D475 (revoga o 250000 da D464): a D464 contou o Read da abertura como gravacao do handoff. Medido corrigido
  // (so a escrita), a troca custa US$ 1,56 e 175K e o menor limiar em que trocar no fim de turno do dono nao
  // encarece (-1,6%; 250K -3,2%). Quem gravou o proprio limiar no projeto.json fica com ele (medirTodos).
  tokensDeContexto: 175000,
  // D464: re-aviso firme, uma vez, mesmo depois do aviso de saude: acima de 500K a chamada custa 4x a de 200-300K.
  tokensAlarme: 450000
};

/**
 * D445: tamanho do contexto da linha principal = input + cache_read + cache_creation do ULTIMO `usage`
 * do transcript (a mesma conta da medicao da s73). Pula linha de subagente (isSidechain), a sintetica
 * (tudo zero) e linha torta. Sem leitura (sem caminho, arquivo ausente, nenhum usage na cauda): null.
 * O transcript e escrito de forma assincrona: a leitura pode vir um turno atrasada.
 * Pedido 6: a transcricao de outro harness entra pelo leitor dela (lib/transcricoes.js).
 */
function contextoDoTranscript(caminho) {
  const c = ultimaChamadaDoTranscript(caminho);
  return c ? c.contexto : null;
}

/**
 * Plano 084 (D549): a mesma leitura do contextoDoTranscript, com o horario (ms, do `timestamp` da linha) e o
 * `model` da ultima chamada. Horario ilegivel ou modelo ausente vem null; o contexto vem igual.
 */
function ultimaChamadaDoTranscript(caminho) {
  const t = transcricoes.ler(caminho);
  return t ? t.ultimaChamada : null;
}

// D634 (7b/8): o que conta como rodar teste (alem da provaDePronto do projeto), o que edita e o que nao e codigo.
const COMANDOS_DE_TESTE = RODAR_SCRIPT_TEST.concat(['node --test', 'pytest', 'go test', 'cargo test', 'dotnet test',
  'mvn test', 'gradle test', 'jest', 'vitest', 'mocha']);
const FERRAMENTAS_DE_COMANDO = ['Bash', 'PowerShell'];
const FERRAMENTAS_DE_EDICAO = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'];
const NAO_E_CODIGO = /\.(?:md|markdown|txt|rst|adoc)$/i;

/** D785 (2.1): editar este arquivo deixa a prova pendente (texto nao). A mesma regua do transcript e do turno. */
function ehArquivoDeCodigo(arquivo) {
  return typeof arquivo === 'string' && !NAO_E_CODIGO.test(arquivo);
}

const NADA_GUARDADO = /^No local changes to save/m; // o `git stash` que nao tinha o que guardar: o teste viu o codigo de agora
/** A regex que acha cada chamada de teste no comando: os pedacos da prova declarada e os comandos conhecidos. */
function chamadaDeTeste(pedacos) {
  const formas = pedacos.map(semCitacao).sort(function (a, b) { return b.length - a.length; }).concat(COMANDOS_DE_TESTE);
  return new RegExp(formas.map(function (c) {
    return c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  }).join('|'), 'g');
}

/**
 * D991: o teste rodado depois do `git stash` e antes do `git stash pop` (ou do fim do comando, sem ele) ve o codigo de
 * antes: o vermelho dele e a prova de que o teste pega o defeito, nao o estado do codigo. `pedacos` sao os da prova
 * declarada. Devolve `{ fora, rodadas }`: o comando sem os trechos guardados e, de cada chamada de teste em ordem, se ela
 * rodou guardada. Null sem stash ou sem teste no trecho: o comando vale inteiro. atalho: le por regex, com o texto entre
 * aspas apagado. limite: `git -C x stash` e o stash escondido numa funcao ou variavel nao se leem, nem o teste de um
 * comando seguinte, com o trabalho ainda guardado.
 */
function testesNoStash(comando, pedacos) {
  const s = semOGuardado(comando);
  if (!s) return null;
  pedacos = pedacos.map(semIsolamento); // o comando lido tambem esta sem a opcao
  const guardado = function (i) { return s.trechos.some(function (t) { return i >= t[0] && i < t[1]; }); };
  const achadas = Array.from(s.visto.matchAll(chamadaDeTeste(pedacos))).map(function (m, i, todas) {
    const ate = s.visto.slice(m.index + m[0].length, (todas[i + 1] || {}).index);
    return { texto: m[0], guardada: guardado(m.index), ate: ate.replace(/\d*[<>]&[\d-]*|&>>?/g, ' ') };
  });
  if (!achadas.some(function (a) { return a.guardada; })) return null;
  // o lint e o build da prova nao trazem resumo: nao contam na ordem deles. O de fora que pode ter falhado calado (sem
  // so `&&` ate a chamada seguinte, ou ate o fim do comando) deixa a conta como esta, e na duvida a rodada e vermelha
  const deTeste = chamadaDeTeste([]);
  const outras = achadas.filter(function (a) { return a.texto.search(deTeste) === -1; });
  const somem = outras.length < achadas.length &&
    outras.every(function (a) { return a.guardada || /^(?:[^;&|\n]|&&)*$/.test(a.ate.trimEnd()); });
  return { fora: s.fora, rodadas: achadas.filter(function (a) { return !somem || !outras.includes(a); })
    .map(function (a) { return a.guardada; }) };
}

/** D991: a saida diz que o `git stash` nao tinha o que guardar? Com mais de um no comando, nao se sabe qual. */
function nadaGuardado(comando, saida) {
  const guardam = Array.from(semCitacao(String(comando)).matchAll(STASH), function (m) { return m[1]; })
    .filter(function (v) { return !STASH_QUE_DEVOLVE.includes(v) && !STASH_QUE_NAO_GUARDA.includes(v); });
  return guardam.length < 2 && NADA_GUARDADO.test(saida || '');
}

/** D991: com rodadas dentro e fora do stash, se alguma de FORA falhou. Sem um resumo do node para cada rodada, true. */
function falhouForaDoStash(rodadas, saida) {
  const falhas = Array.from(String(saida || '').matchAll(/^(?:\u2139|#) fail (\d+)/gm), function (m) { return Number(m[1]); });
  return falhas.length !== rodadas.length || falhas.some(function (n, i) { return !rodadas[i] && n > 0; });
}

// R2b: o comando que roda a conferencia da tela contra a referencia: o node como programa (no comeco do comando ou
// depois de ; & | ( ou de uma quebra de linha, com variaveis de ambiente antes; o & do PowerShell e o mesmo &), chamando o
// conferir-tela.js, com ou sem pasta e aspas, na mesma linha. Ler o arquivo (cat, grep) ou rodar o teste dele nao e
// rodar a conferencia.
const CONFERENCIA_DA_TELA = new RegExp('(?:^|[;&|(\\n])[ \\t]*(?:[A-Za-z_]\\w*=[^\\s;&|]*[ \\t]+)*' +
  '["\']?(?:[^\\s"\';&|]*[\\\\/])?node(?:\\.exe)?["\']?[ \\t]+(?:[^;&|\\s]+[ \\t]+)*?["\']?[^;&|"\'\\s]*conferir-tela\\.js\\b', 'i');
// A saida da conferencia que diz que ela nao passou: o resumo com o nao comparado, ou a linha do erro da chamada. Com
// um pipe depois (| tail), o codigo de saida e o do ultimo programa, nao o dela, e e o texto que diz.
const CONFERENCIA_VERMELHA = /"tudoComparado":\s*false|^ERRO: /m;
const CONFERENCIA_VERDE = /"tudoComparado":\s*true/;

// Se o codigo de saida do comando nao e o da conferencia: depois dela vem um pipe, um ; , um || , um & ou outra linha.
// Nao contam o que esta entre aspas (o & de uma URL) nem os redirecionamentos (2>&1, >&2, &> e &>>). Ai o texto pode
// ter sumido (| grep -c, ; echo ok), e so o resumo verde na saida diz que passou.
function codigoNaoEDaConferencia(comando) {
  const m = CONFERENCIA_DA_TELA.exec(comando);
  return !!m && /[|;&\n]/.test(comando.slice(m.index + m[0].length).replace(/"[^"]*"|'[^']*'/g, '')
    .replace(/\d*>&\d*|&>>?/g, ''));
}

// A conferencia falhou: pelo codigo (quando ele e dela), pelo texto vermelho, ou, com o codigo de outro programa, por
// nao mostrar o resumo verde.
function conferenciaFalhou(comando, codigoFalhou, saida) {
  const texto = saida || '';
  return codigoFalhou || CONFERENCIA_VERMELHA.test(texto) ||
    (codigoNaoEDaConferencia(comando) && !CONFERENCIA_VERDE.test(texto));
}

// A4 (s369): o resultado do Bash/PowerShell lancado em segundo plano no Claude Code (medido no transcript da s369).
const LANCADO = /^Command running in background with ID: /;

// F1d (D828.4): o caminho comparavel (absoluto; sem caixa no Windows, onde o disco nao a distingue). O caminho do Git
// Bash (a letra do disco depois da barra, /c/...) vira o do Windows (c:/...).
function caminhoComparavel(p, raiz) {
  let c = String(p);
  if (process.platform === 'win32' && /^\/[a-zA-Z]\//.test(c)) c = c.charAt(1) + ':' + c.slice(2);
  const abs = path.resolve(raiz, c);
  return process.platform === 'win32' ? abs.toLowerCase() : abs;
}

// F1d: o pedaco do comando lido a procura dos testes (a regex do token solto e quadratica num token enorme) e o maior
// arquivo de teste lido (o gancho tem prazo).
const COMANDO_LIDO = 8000;
const TESTE_LIDO = 2 * 1024 * 1024;

// F1d: os arquivos de teste que o comando nomeia, entre aspas (com espaco no caminho) ou soltos. O relativo e o da raiz
// do projeto: um `cd` dentro do comando nao e seguido, e o teste que nao se acha so deixa de cobrir. O glob
// (test/*.test.js) nao e arquivo: nao cobre nada (a suite inteira ja conta como a prova declarada).
function testesDoComando(comando, raiz) {
  const r = [];
  const re = /"([^"]*\.test\.js)"|'([^']*\.test\.js)'|([^\s"'`;&|()]+\.test\.js)/g;
  const texto = String(comando).slice(0, COMANDO_LIDO);
  let m;
  while ((m = re.exec(texto)) !== null) r.push(caminhoComparavel(m[1] || m[2] || m[3], raiz));
  return r;
}

// F1d: o teste cobre o arquivo de codigo quando e o proprio arquivo ou quando cita o nome dele inteiro, como o require
// ou o script que ele roda o citam: depois de barra, aspas ou espaco, e antes de aspas, espaco ou parentese (o a.js nao
// casa dentro de data.js). Citado com pasta, o caminho tem de ser o dele: o relativo a pasta do teste (`./x.js`,
// `../scripts/lib/x.js`) e o absoluto levam ao arquivo, e o sem ponto (`scripts/lib/x.js`, `lib/x.js`) e o fim do
// caminho dele; o `../outra/lib/index.js` nao cobre o `scripts/lib/index.js`. O nome solto, sem pasta
// (`'portao-commit.js'`), cobre: o teste que monta o caminho com path.join cita assim. O nome vai com a caixa de quem editou (o caminho comparavel e minusculo no
// Windows). O teste que nao e arquivo comum, que passa de TESTE_LIDO ou que nao abre nao cobre nada.
// `arquivo`: { caminho, nome }; `leitura` guarda o texto de cada teste lido.
function testeCobre(teste, arquivo, leitura) {
  if (teste === arquivo.caminho) return true;
  if (!(teste in leitura)) {
    let texto = '';
    try {
      const st = fs.statSync(teste);
      if (st.isFile() && st.size <= TESTE_LIDO) texto = fs.readFileSync(teste, 'utf8');
    } catch (e) { /* o teste que nao abre nao cobre */ }
    leitura[teste] = texto;
  }
  const lido = leitura[teste];
  const nome = arquivo.nome.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp('(^|[\\\\/"\'`\\s])' + nome + '(?=["\'`\\s)]|$)', 'gm');
  const partesDoArquivo = arquivo.caminho.split(/[\\/]/);
  let m;
  while ((m = re.exec(lido)) !== null) {
    if (m[1] !== '/' && m[1] !== '\\') return true;
    // a pasta com espaco no nome: entre aspas, o caminho relativo ou absoluto vale inteiro
    const aspas = /["'`]((?:\.\.?[\\/]|[a-zA-Z]:|\/)[^"'`\n]*)$/.exec(lido.slice(0, m.index));
    if (aspas && caminhoComparavel(aspas[1] + '/' + arquivo.nome, path.dirname(teste)) === arquivo.caminho) return true;
    // sem ponto, o trecho entre aspas com espaco (`'minha pasta/x.js'`) vale tambem inteiro
    const entre = /["'`]([^"'`\n]*\s[^"'`\n]*)$/.exec(lido.slice(0, m.index));
    for (const pasta of [/([^"'`\s]*)$/.exec(lido.slice(0, m.index))[1]].concat(entre ? [entre[1]] : [])) {
      const citado = pasta + '/' + arquivo.nome;
      if (/^\.\.?[\\/]/.test(citado) || path.isAbsolute(citado) || /^\/[a-zA-Z]\//.test(citado)) {
        if (caminhoComparavel(citado, path.dirname(teste)) === arquivo.caminho) return true;
        continue;
      }
      const partes = (process.platform === 'win32' ? citado.toLowerCase() : citado).split(/[\\/]/).filter(Boolean);
      const fim = partesDoArquivo.slice(-partes.length);
      if (partes.length <= partesDoArquivo.length && partes.every(function (p, i) { return fim[i] === p; })) return true;
    }
  }
  return false;
}

/**
 * F1d (D828.4): a prova focada do turno - todo arquivo de codigo editado depois da ultima prova declarada tem, depois
 * da propria ultima edicao, um teste que o cobre (testeCobre), e a ultima rodada desses testes passou (o verde seguido
 * de um vermelho, sem edicao no meio, nao vale). Todo teste conta pela posicao em que foi pedido. Sem
 * arquivo editado depois da prova, false: so quem tem a prova pendente pergunta pela focada.
 * `editados`: caminho comparavel -> { pos, caminho, nome }; `corridas`: [{ pos, comando, falhou }], na ordem de `pos`.
 */
function provaFocada(editados, corridas, desde, raiz) {
  const arquivos = Object.values(editados).filter(function (ed) { return ed.pos > desde; });
  if (!arquivos.length) return false;
  const leitura = Object.create(null);
  return arquivos.every(function (ed) {
    let ultima = null;
    corridas.forEach(function (c) {
      if (c.pos > ed.pos && testesDoComando(c.comando, raiz).some(function (t) { return testeCobre(t, ed, leitura); })) {
        ultima = c;
      }
    });
    return ultima !== null && !ultima.falhou;
  });
}

/** D875: `arquivo` fica fora de `raiz` (o script auxiliar do scratchpad), pela regua do caminhoComparavel. */
function foraDoProjeto(arquivo, raiz) {
  const rel = path.relative(caminhoComparavel(raiz, raiz), caminhoComparavel(arquivo, raiz));
  return rel.split(/[\\/]/)[0] === '..' || path.isAbsolute(rel);
}

/**
 * D634 (7b/8): na cauda do transcript, o ultimo teste que rodou (`{ comando, falhou }` ou null) e se a provaDePronto
 * nao rodou depois da ultima edicao de codigo (`provaPendente`; sem prova declarada, false). Falhou = saida diferente
 * de 0 (is_error, medido na s129) ou saida que mostra falha (o pipe zera o codigo). Teste sem resultado na cauda nao
 * conta. Pula linha de subagente. Sem leitura, null. Limite: edicao feita por comando de shell nao se ve aqui.
 * D785 (2.1b): `prova` tambem pode ser a lista de formas de `provasEquivalentes`; rodar qualquer uma e rodar a prova.
 * D785 (s328): saida com spawn EPERM poe `barradoPeloSandbox: true` no ultimo teste.
 * F1d (D828.4): com `opcoes.raiz` (a raiz do projeto), o resultado traz tambem `provaFocada` (provaFocada, acima) e
 * `provaVermelha` (a ultima prova declarada que terminou falhou), para o portao de fecho aceitar a prova por arquivo
 * tocado e o de commit cobrar a suite inteira; sem ela, os dois campos nao aparecem.
 * F1c (D828): com `opcoes.raiz` e `opcoes.coerencia` (o comando do grupo de coerencia do disco, ou as formas dele), o
 * resultado traz `coerenciaVerde`: a ultima rodada do grupo depois da ultima edicao de codigo passou.
 * D875: com `opcoes.raiz` e `opcoes.mesmoCodigoDaProva(id, comando)`, a edicao de codigo fora da raiz depois da ultima
 * prova so deixa a prova pendente quando a funcao nao responde true (lib/impressao-codigo.js).
 * D988: a edicao negada ou que falhou nao mexeu em nada e nao conta. Com `opcoes.provaLancada(id)` (o comando da prova
 * que a sessao lancou com esse id, ou null), o aviso de fim cujo lancamento ficou antes da cauda lida conta como prova.
 * D991: o teste rodado com o trabalho guardado pelo `git stash` nao conta (testesNoStash), salvo quando a saida diz que
 * nada havia a guardar.
 * D1024: a chamada que o harness negou antes de rodar (evidencia.saidaNegada) nao e teste que falhou, prova rodada nem
 * conferencia reprovada. Quando a ultima tentativa de rodar teste foi negada, o comando dela vai em `testeNegado` (o
 * campo so aparece quando existe); a tentativa aceita depois, mesmo ainda rodando, o apaga.
 * #89: o teste que saiu sem falha e rodou zero testes (evidencia.rodouZeroTestes) nao conta como prova nem como ultimo
 * teste; `provaVazia: true` diz que a prova pendente foi tentada assim depois da ultima edicao (so aparece entao).
 */
function testesDoTranscript(caminho, prova, comPosicoes, opcoes) {
  const t = transcricoes.ler(caminho);
  if (t === null) return null;
  // Tardios de proposito: saude.js carrega em quase todo gancho, e estes dois (com o que puxam) so servem ao fecho.
  const rodouTeste = require('./medicao-travas.js').rodouTeste;
  const { textoMostraFalha, saidaBarradaPeloSandbox, saidaNegada, rodouZeroTestes } = require('./evidencia.js');
  const casa = casaComAProva(prova);
  const ehProva = function (comando, inteiro) { return casa !== null && casa(comando, inteiro); };
  const provasEmPedacos = [].concat(prova).filter(function (p) { return typeof p === 'string'; }).flatMap(pedacosDaProva);
  // F1c (D828): o grupo de coerencia do disco (`opcoes.coerencia`, o comando ou a lista de formas dele), casado como a
  // prova; sem grupo, null.
  const ehCoerencia = casaComAProva(opcoes && opcoes.coerencia);
  const posDe = Object.create(null); // a posicao da chamada de cada teste, por id
  const pendentes = Object.create(null);
  // A4 (s369): teste lancado em segundo plano, por id: { pos, daProva }. O resultado da chamada so diz que o comando
  // roda; quem conta e o aviso de fim (lib/transcricoes.js), e a prova vale pela posicao do lancamento.
  const emFundo = Object.create(null);
  let ultimoTeste = null;
  let ultimaEdicao = -1;
  let ultimaProva = -1;
  let ultimaVazia = -1;                   // #89: a ultima prova que rodou zero testes
  const comandoDe = Object.create(null);  // #89: o comando de cada chamada, por id
  const vazias = new Set();               // #89: as chamadas sem falha que rodaram zero testes
  // D875: o id e o comando do lancamento da ultima prova (o que o impressao-codigo.js gravou nele)
  let idDaProva = null;
  let comandoDaProva = null;
  let ultimaEdicaoFora = -1;
  const editadosFora = Object.create(null);
  const raiz = opcoes && typeof opcoes.raiz === 'string' ? opcoes.raiz : null;
  // D988: as chamadas que nao rodaram (negadas) ou falharam, e as que a cauda mostra
  const falhas = new Set();
  const vistas = new Set();
  // D1024: das que falharam, as que o harness negou antes de rodar (permissao ou portao): nao sao teste nem prova
  const negadas = new Set();
  let testeNegado = null;                 // o comando de teste negado, se a ultima tentativa de teste foi a negada
  t.eventos.forEach(function (ev) {
    if (!ev.id) return;
    if (ev.tipo === 'chamada') {
      vistas.add(ev.id);
      if (FERRAMENTAS_DE_COMANDO.indexOf(ev.nome) !== -1 && ev.entrada) comandoDe[ev.id] = ev.entrada.command;
    } else if (ev.tipo === 'resultado') {
      if (ev.falhou !== true && ev.id in comandoDe && rodouZeroTestes(ev.saida, comandoDe[ev.id])) vazias.add(ev.id);
      // D1024 (F4): o que o harness marcou como rejeitado (ev.negada, lib/transcricoes.js) nao rodou, com qualquer texto
      // e com ou sem a marca de erro. O texto da saida (saidaNegada) e a reserva para a transcricao sem o campo: a
      // versao antiga e os outros harnesses.
      if (ev.negada === true) { negadas.add(ev.id); falhas.add(ev.id); } // em `falhas` tambem: a edicao rejeitada nao e edicao
      if (ev.falhou === true) {
        falhas.add(ev.id);
        if (saidaNegada(ev.saida)) negadas.add(ev.id);
      }
    }
  });
  const lancadaAntes = function (id) {
    if (vistas.has(id) || !opcoes || typeof opcoes.provaLancada !== 'function') return null;
    let comando = null;
    try { comando = opcoes.provaLancada(id); } catch (e) { return null; } // fail-closed: sem resposta, a prova nao conta
    return typeof comando === 'string' && ehProva(comando) ? comando : null;
  };
  let provaDeAntes = false;               // D988: a ultima prova foi lancada antes da cauda e terminou nela
  const editados = Object.create(null);   // F1d: caminho comparavel -> { pos da ultima edicao, caminho, nome }
  const corridas = [];                    // F1d: cada teste com resultado, na ordem
  let provaVermelha = false;              // F1d: a ultima prova declarada que terminou falhou
  // R2b: a conferencia da tela, por id da chamada ({ comando, lido, fundo }), e a ultima que terminou ({ comando,
  // falhou }). Decide o codigo de saida (0 = tudo comparado) e, da saida, so o resumo (conferenciaFalhou): a lista das
  // diferencas pode citar qualquer palavra.
  const conferencias = Object.create(null);
  let ultimaConferencia = null;
  // F5 (achado da R2b): a posicao da chamada da ultima conferencia que terminou; a lancada depois dela, sem fim, roda.
  let posDaUltimaConferencia = -1;
  // `pedido`: a posicao da chamada do teste, ou a do lancamento do que roda em segundo plano. E ela que data a rodada:
  // a edicao pedida entre a chamada e o resultado (`pos`) nao foi provada por ela (#115).
  const anotar = function (comando, falhou, saida, pos, pedido) {
    const nada = nadaGuardado(comando, saida);
    const guardados = nada ? null : testesNoStash(comando, provasEmPedacos);
    if (guardados && !guardados.rodadas.includes(false)) return;   // D991: nenhum teste viu o codigo de agora
    // #89: zero testes nao e verde nem apaga o vermelho de antes
    if (!falhou && rodouZeroTestes(saida, comando)) {
      // a mais nova vale, mesmo que uma de antes termine depois dela
      if (ehProva(comando, nada)) ultimaVazia = Math.max(ultimaVazia, pedido);
      return 'vazia';
    }
    ultimoTeste = { comando: comando, falhou: falhou ||
      (textoMostraFalha(saida) && (!guardados || falhouForaDoStash(guardados.rodadas, saida))) };
    if (comPosicoes) ultimoTeste.pos = pos;
    if (saidaBarradaPeloSandbox(saida)) ultimoTeste.barradoPeloSandbox = true;
    corridas.push({ pos: pedido, comando: guardados ? guardados.fora : comando, inteiro: nada,
      falhou: ultimoTeste.falhou });
    if (ehProva(comando, nada)) provaVermelha = ultimoTeste.falhou;
  };
  // D991: a prova que o lancamento leu como guardada, e a saida diz que nada havia a guardar
  const valeInteira = function (comando, saida) { return nadaGuardado(comando, saida) && ehProva(comando, true); };
  const provou = function (id, pos) { ultimaProva = pos; idDaProva = id; comandoDaProva = pendentes[id]; };
  t.eventos.forEach(function (ev) {
    const entrada = ev.entrada || {};
    if (ev.id && ev.id in conferencias) {
      const c = conferencias[ev.id];
      if (ev.tipo === 'resultado' && !(c.fundo && LANCADO.test(ev.saida || ''))) {
        delete conferencias[ev.id];
        posDaUltimaConferencia = Math.max(posDaUltimaConferencia, c.pos);
        ultimaConferencia = { comando: c.comando, falhou: conferenciaFalhou(c.lido, ev.falhou === true, ev.saida) };
      } else if (ev.tipo === 'fim_em_segundo_plano') {
        delete conferencias[ev.id];
        posDaUltimaConferencia = Math.max(posDaUltimaConferencia, c.pos);
        const cauda = typeof ev.arquivo === 'string' && ev.arquivo ? transcricoes.caudaDoTranscript(ev.arquivo) : null;
        ultimaConferencia = { comando: c.comando, falhou: conferenciaFalhou(c.lido,
          ev.status !== 'completed' || (ev.codigo !== null && ev.codigo !== 0), cauda) };
      }
    }
    if (ev.tipo === 'chamada' && FERRAMENTAS_DE_COMANDO.indexOf(ev.nome) !== -1 && typeof entrada.command === 'string') {
      const daProva = ehProva(entrada.command);
      const fundo = entrada.run_in_background === true;
      const lido = String(entrada.command).slice(0, COMANDO_LIDO);
      const ehTeste = daProva || rodouTeste([entrada.command], COMANDOS_DE_TESTE) ||
        (/git stash/.test(entrada.command) && ehProva(entrada.command, true));
      // D1024: a chamada negada nunca rodou: nao e conferencia da tela, nao data a prova, nao vira o ultimo teste nem
      // fica "rodando"
      if (ev.id && negadas.has(ev.id)) {
        if (ehTeste) testeNegado = entrada.command;
        return;
      }
      if (ev.id && CONFERENCIA_DA_TELA.test(lido)) {
        conferencias[ev.id] = { comando: entrada.command, lido: lido, fundo: fundo, pos: ev.pos };
      }
      if (daProva && !fundo && !vazias.has(ev.id)) { ultimaProva = ev.pos; idDaProva = ev.id || null; comandoDaProva = entrada.command; }
      if (ev.id && ehTeste) {
        testeNegado = null;   // D1024: a tentativa aceita apaga a negativa ja na partida; o fim de um teste de antes, nao
        pendentes[ev.id] = entrada.command;
        posDe[ev.id] = ev.pos;
        if (fundo) emFundo[ev.id] = { pos: ev.pos, daProva: daProva };
      }
    } else if (ev.tipo === 'chamada' && FERRAMENTAS_DE_EDICAO.indexOf(ev.nome) !== -1 && !falhas.has(ev.id)) {
      const arquivo = entrada.file_path || entrada.notebook_path;
      if (ehArquivoDeCodigo(arquivo)) {
        const c = raiz ? caminhoComparavel(arquivo, raiz) : null;
        const ed = { pos: ev.pos, caminho: c, nome: path.basename(String(arquivo)) };
        // D875: com a raiz, o arquivo de fora do projeto conta a parte (veja o perdao depois do laco)
        if (raiz && foraDoProjeto(arquivo, raiz)) { ultimaEdicaoFora = ev.pos; editadosFora[c] = ed; }
        else {
          ultimaEdicao = ev.pos;
          if (raiz) editados[c] = ed;
        }
      }
    } else if (ev.tipo === 'resultado' && ev.id in pendentes && !(ev.id in emFundo && LANCADO.test(ev.saida || ''))) {
      // O lancamento que nao chegou a rodar (erro na hora) nao tera aviso de fim: vale como o de primeiro plano. O
      // negado pelo harness nem chega aqui (D1024: nao entra em `pendentes`).
      delete emFundo[ev.id];
      const vazia = anotar(pendentes[ev.id], ev.falhou === true, ev.saida, ev.pos, posDe[ev.id]) === 'vazia';
      if (!vazia && posDe[ev.id] > ultimaProva && valeInteira(pendentes[ev.id], ev.saida)) provou(ev.id, posDe[ev.id]);
    } else if (ev.tipo === 'fim_em_segundo_plano') {
      // D988: a lancada antes da cauda fica na posicao -1: toda edicao que a cauda mostra veio depois dela
      const deAntes = ev.id in emFundo ? null : lancadaAntes(ev.id);
      if (!(ev.id in emFundo) && !deAntes) return;
      const f = deAntes ? { pos: -1, daProva: true } : emFundo[ev.id];
      if (deAntes) pendentes[ev.id] = deAntes;
      delete emFundo[ev.id];
      // Sem saida legivel, so o status e o codigo decidem; parado (killed) ou falho nao passou.
      const saida = typeof ev.arquivo === 'string' && ev.arquivo ? transcricoes.caudaDoTranscript(ev.arquivo) : null;
      const vazia = anotar(pendentes[ev.id], ev.status !== 'completed' || (ev.codigo !== null && ev.codigo !== 0), saida,
        ev.pos, f.pos) === 'vazia';
      if (!vazia && (f.daProva || valeInteira(pendentes[ev.id], saida)) && (f.pos > ultimaProva || (deAntes && ultimaProva === -1))) {
        provou(ev.id, f.pos);
        provaDeAntes = Boolean(deAntes);
      }
    }
  });
  // D875: a edicao de codigo fora do projeto, depois da ultima prova, so a deixa pendente se o codigo do repositorio
  // mudou desde o lancamento dela: `opcoes.mesmoCodigoDaProva(id, comando)` (impressao-codigo.js) diz true so com a
  // impressao gravada nele igual a de agora. Sem a funcao, sem prova ou com erro, a edicao conta como antes.
  let perdoada = false;
  if (ultimaEdicaoFora > ultimaProva && (ultimaProva >= 0 || provaDeAntes) && opcoes &&
    typeof opcoes.mesmoCodigoDaProva === 'function') {
    try { perdoada = opcoes.mesmoCodigoDaProva(idDaProva, comandoDaProva) === true; } catch (e) { perdoada = false; } // fail-closed: sem resposta, a edicao conta
  }
  if (!perdoada) {
    ultimaEdicao = Math.max(ultimaEdicao, ultimaEdicaoFora);
    Object.keys(editadosFora).forEach(function (c) { editados[c] = editadosFora[c]; });
  }
  // Roda: prova lancada em segundo plano, sem aviso de fim, depois da ultima edicao e da ultima prova que terminou.
  const provaRodando = Object.keys(emFundo).some(function (id) {
    return emFundo[id].daProva && emFundo[id].pos >= ultimaEdicao && emFundo[id].pos > ultimaProva;
  });
  // F5 (achado da R2b): a conferencia lancada em segundo plano, sem fim, depois da ultima que terminou; com mais de
  // uma, a mais recente (e o comando dela que o motivo cita).
  let rodandoId;
  Object.keys(conferencias).forEach(function (id) {
    const c = conferencias[id];
    if (c.fundo && c.pos > posDaUltimaConferencia && (rodandoId === undefined || c.pos > conferencias[rodandoId].pos)) rodandoId = id;
  });
  const r = { ultimoTeste: ultimoTeste, provaPendente: casa !== null && ultimaEdicao > ultimaProva,
    provaRodando: casa !== null && provaRodando };
  if (r.provaPendente && ultimaVazia > Math.max(ultimaEdicao, ultimaProva)) r.provaVazia = true;
  // D1024: so aparece quando a ultima tentativa de teste foi negada (o laco da prova diz isso no motivo)
  if (testeNegado !== null) r.testeNegado = testeNegado;
  // so aparece quando ha uma rodando, como a ultimaConferencia
  if (rodandoId !== undefined) { r.conferenciaRodando = true; r.comandoDaConferenciaRodando = conferencias[rodandoId].comando; }
  // R2b: so aparece quando alguma conferencia da tela terminou na cauda lida.
  if (ultimaConferencia) r.ultimaConferencia = ultimaConferencia;
  if (raiz) {
    // a ultima rodada e a pedida por ultimo, nao a que terminou por ultimo (o segundo plano que termina tarde)
    corridas.sort(function (a, b) { return a.pos - b.pos; });
    r.provaFocada = provaFocada(editados, corridas, ultimaProva, raiz);
    r.provaVermelha = provaVermelha;
    // F1c: a ultima rodada do grupo de coerencia depois da ultima edicao de codigo passou (sem rodada, false).
    if (ehCoerencia) {
      let ultima = null;
      corridas.forEach(function (c) { if (c.pos > ultimaEdicao && ehCoerencia(c.comando, c.inteiro)) ultima = c; });
      r.coerenciaVerde = ultima !== null && !ultima.falhou;
    }
  }
  // D794: com `comPosicoes`, a posicao da ultima edicao, do ultimo teste e o fim do transcript deixam o fecho comparar
  // com a prova rodada pelo gancho (que nao entra no transcript).
  if (comPosicoes) {
    r.ultimaEdicao = ultimaEdicao;
    r.fim = t.eventos.reduce(function (m, ev) { return typeof ev.pos === 'number' && ev.pos >= m ? ev.pos + 1 : m; }, 0);
  }
  return r;
}

/**
 * Todo balde de trava que NEGA. Balde novo que fique de fora daqui some do
 * gatilho de saude em silencio: o portao continua negando, e o sinal de "esta
 * sessao ja bateu demais na trave" para de contar aquela trave.
 *
 * Aconteceu de verdade quando as travas 7 e 8 entraram - por isso a lista virou
 * constante exportada, e ha um teste que a confere contra o que os portoes
 * realmente incrementam (test/baldes.test.js). Lista escrita a mao envelhece calada.
 */
const BALDES_DE_BLOQUEIO = [
  'fora_do_escopo', 'sem_escopo', 'comando_destrutivo', 'shell_idioma_errado',
  'fecho_sem_evidencia', 'subitem_pendente', 'outra_frente', 'intocavel',
  'token_fora_do_sistema', 'agente_caro_em_marcha_rapida',
  'criou_sem_buscar', 'catraca_afrouxada', 'cd_solto', 'sem_manual', 'commit_sem_revisao',
  // A5e (D793): o shell mudou versionado fora do escopo da abertura do turno e o conferir-depois.js o restaurou.
  'restaurou_fora_do_escopo',
  // T11-1: estilo escrito por comando de shell (modulo de design, como o token_fora_do_sistema).
  'estilo_por_shell',
  // F3d (D828): comando com armadilha do shell (heredoc que come a barra, grep -c antes de &&, grep -P no Git Bash).
  'armadilha_shell',
  // R1: comando que rodaria codigo do clone de estudo de uma referencia (scripts/lib/pastas.js).
  'codigo_do_estudo',
  // F6-04: nome de frente invalido e "Fora" declarado tinham o balde fora_do_escopo; agora cada um tem o seu.
  'frente_invalida', 'fora_declarado',
  // D1034 (#69): edicao em arquivo que executa depois (gancho do git, fluxo do CI, husky) sem a pasta no "Dentro".
  'executa_depois',
  // #96: o texto novo casa a regra do dono (conteudoBloqueado).
  'conteudo_bloqueado',
  // #97: formato ou tipo errado no arquivo que o turno editou.
  'fecho_formato',
  // D412: handoff gravado no turno sem o prompt no chat.
  'handoff_sem_prompt',
  // s369 (P1 do dono): parada logo depois do handoff que o gatilho pediu.
  'parada_no_handoff',
  // s369 (A6): o turno que para com trabalho por fazer, sem precisar do dono.
  'parada_sem_dono',
  // D786 passo 5: edicao antes de cumprir a ordem do compact (reler ou gravar o handoff).
  'ordem_do_compact',
  // D503 (0.8.1): entrega AAA sem revisao contra a referencia de topo na sessao.
  'fecho_sem_referencia',
  // D655: entrega com arquivo AAA mudado sem revisao aprovada na sessao.
  'fecho_sem_revisao',
  // H15(b) (D923): entrega AAA com o advisor ligado e sem consulta a ele na sessao.
  'fecho_sem_advisor',
  // D1018: entrega com 2+ arquivos de codigo aprovados sem a revisao do conjunto (conjunto.js).
  'fecho_sem_conjunto',
  // D678 T2: agente dos degraus chamado com model ou effort fora da tabela.
  'chamada_fora_da_tabela',
  // D694 (T3 da escada): fim do turno com pedido de escalada sem despacho.
  'escalada_sem_despacho',
  // H6f (15.9): pronto com arquivo de teste editado sem um vermelho que o cobre depois.
  'teste_sem_vermelho',
  // #92: as barradas que negavam sem contar - a pergunta ao dono fora das 3 opcoes, o segredo no commit e no handoff,
  // o commit sem a suite inteira e o push antes do cartao visto.
  'pergunta_fora_do_padrao', 'segredo_no_commit', 'segredo_no_handoff', 'commit_sem_suite', 'push_sem_cartao'
];

/**
 * D495: so o limiar gravado que e numero positivo vale; o resto (null, 0, negativo, texto) cai no padrao.
 * Sem isso, `>= null` cruzava com zero: `tokensAlarme: null` dava o alarme no comeco da conversa.
 */
function limiaresValidos(limiares) {
  const L = {};
  for (const k of Object.keys(LIMIARES_PADRAO)) {
    const v = limiares && limiares[k];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) L[k] = v;
  }
  return L;
}

// #58 (D1030; F3 da prova ao vivo de 2026-12-24): o gatilho de bloqueios mede o desgaste da sessao, e 6 negacoes da
// mesma trave numa tarefa minuscula pediam o handoff. Cada portao conta ate este teto: a negacao e uma repeticao.
const TETO_POR_PORTAO = 2;

function somaDeBloqueios(contadores) {
  // H1 (revisao do A5-80, s372): so numero finito entra; o texto "5" concatenava e o bloqueio virava "0500". E so o
  // positivo: o negativo do estado corrompido nao desconta dos outros portoes
  return BALDES_DE_BLOQUEIO.reduce(function (t, k) {
    const v = contadores && contadores[k];
    return t + (typeof v === 'number' && isFinite(v) && v > 0 ? Math.min(v, TETO_POR_PORTAO) : 0);
  }, 0);
}

/**
 * #33 (0.100.2): o limiar do tamanho nunca fica colado no ponto em que o Claude Code compacta sozinho. Com a janela do
 * dono em CLAUDE_CODE_AUTO_COMPACT_WINDOW (D892: 200 mil), a compactacao vem ~33 mil abaixo dela, e um limiar de 160 mil
 * deixava ~7 mil para gravar o handoff: 254 de 490 compactacoes medidas sairam sem ele. A folga guarda o handoff e o
 * que sobra da chamada em curso. Sem a variavel, ou com valor que nao e numero, o limiar fica como veio.
 */
const FOLGA_ANTES_DO_COMPACT = 25000;
function limiarAntesDoCompact(limiar, ambiente) {
  const lib = require('./compactacao.js');
  const janela = Number((ambiente || process.env)[lib.VARIAVEL]);
  if (!Number.isFinite(janela) || janela <= 0) return limiar;
  const real = Math.min(lib.JANELA.max, Math.max(lib.JANELA.min, janela));
  return Math.min(limiar, real - lib.RESERVA - FOLGA_ANTES_DO_COMPACT);
}

/** #33: o gatilho do tamanho sozinho, com a regua do fecho (limiares do projeto e modo continuo). */
function gatilhoDoTamanho(contexto, projeto) {
  return medir({ tokensDeContexto: contexto }, projeto && projeto.limiares, require('./continuo.js').ativo(projeto))
    .find((g) => g.chave === 'tokensDeContexto');
}

/**
 * Bloco M / M1 (D435): os gatilhos contaveis (7 desde a D445), cruzados ou nao, com valor e limiar - o que o
 * medidor da sessao mostra. Fonte unica da regra: `avaliar` monta os gatilhos daqui.
 * Diferente do `avaliar`, nao se cala com `avisouSaude`: o aviso ja dado nao zera o painel.
 */
function medir(estado, limiares, continuo) {
  // D493: com o modo continuo, o padrao do tamanho e o do continuo.js; o numero gravado pelo projeto manda.
  const validos = limiaresValidos(limiares);
  const proprio = 'tokensDeContexto' in validos;
  const L = continuo === true && !proprio
    ? Object.assign({}, validos, { tokensDeContexto: TOKENS_CONTEXTO }) : validos;
  return medirTodos(estado, L).map(function (g) {
    // D468: com o modo continuo (so o booleano true), os gatilhos da lista do continuo.js nao cruzam.
    return continuo === true && CALADOS.indexOf(g.chave) !== -1 ? Object.assign(g, { cruzou: false, calado: true }) : g;
  });
}

function medirTodos(estado, limiares) {
  const e = estado || {};
  const L = Object.assign({}, LIMIARES_PADRAO, limiares || {});
  L.tokensDeContexto = limiarAntesDoCompact(L.tokensDeContexto);
  const c = e.contadores || {};
  const item = function (chave, nome, valor, cruzou, texto) {
    return { chave: chave, nome: nome, valor: valor, limiar: L[chave], cruzou: cruzou, texto: texto };
  };
  // H1 (A5-80, s372): typeof tambem nos dois primeiros: o texto "999" no estado passava do limiar.
  const turnos = typeof e.turnosComTrabalho === 'number' ? e.turnosComTrabalho : 0;
  const revisoes = typeof c.revisao_fechada === 'number' ? c.revisao_fechada : 0;
  const bloqueios = somaDeBloqueios(c);
  // Array.isArray, como o typeof abaixo: texto ou objeto no estado corrompido nunca vira aviso.
  const arquivos = Array.isArray(e.arquivosTocados) ? e.arquivosTocados.length : 0;
  // typeof: estado corrompido (objeto, texto) nunca vira aviso.
  const decisoes = typeof e.decisoesDoDono === 'number' ? e.decisoesDoDono : 0;
  const commits = typeof e.commitsFeitos === 'number' ? e.commitsFeitos : 0;
  const contexto = typeof e.tokensDeContexto === 'number' ? e.tokensDeContexto : 0;
  return [
    // A5-70: cada item diz o que conta, no molde do de bloqueios (A5-14); arquivos e commits ja se explicam.
    item('turnosComTrabalho', 'turnos com trabalho real', turnos, turnos >= L.turnosComTrabalho,
      turnos + ' turnos com trabalho real (respostas em que o Claude leu, buscou, editou ou rodou algo) nesta sessao' +
      ' (limiar ' + L.turnosComTrabalho + ')'),
    item('revisoesFechadas', 'revisoes independentes fechadas', revisoes, revisoes >= L.revisoesFechadas,
      revisoes + ' revisoes independentes fechadas (revisoes as cegas do /sworn:review concluidas) nesta sessao' +
      ' (limiar ' + L.revisoesFechadas + ')'),
    item('bloqueios', 'bloqueios de portao', bloqueios, bloqueios >= L.bloqueios,
      // A5-14 (D735): o que e o bloqueio, para o usuario que le o aviso.
      bloqueios + ' bloqueios de portao (acoes que o sworn negou, ate ' + TETO_POR_PORTAO + ' por portao) nesta sessao (limiar ' + L.bloqueios + ')'),
    item('arquivosTocados', 'arquivos tocados', arquivos, arquivos >= L.arquivosTocados,
      arquivos + ' arquivos tocados (limiar ' + L.arquivosTocados + ')'),
    item('decisoesDoDono', 'decisoes do dono respondidas', decisoes,
      typeof e.decisoesDoDono === 'number' && decisoes >= L.decisoesDoDono,
      decisoes + ' decisoes do dono respondidas (respostas as perguntas de escolha do Claude) nesta sessao' +
      ' (limiar ' + L.decisoesDoDono + ')'),
    item('commits', 'commits nesta sessao', commits,
      typeof e.commitsFeitos === 'number' && commits >= L.commits,
      commits + ' commits nesta sessao (limiar ' + L.commits + ')'),
    item('tokensDeContexto', 'tokens de contexto', contexto,
      typeof e.tokensDeContexto === 'number' && contexto >= L.tokensDeContexto,
      contexto + ' tokens de contexto, o tamanho desta conversa (limiar ' + L.tokensDeContexto + ')')
  ];
}

/** D123: o balde do TURNO somado ao da SESSAO - a conta que o gatilho de saude le. Nao muda a entrada. */
function acumular(estado) {
  const s = estado || {};
  const acumulados = Object.assign({}, s.contadoresSessao || {});
  const turno = s.contadores || {};
  for (const chave of Object.keys(turno)) {
    acumulados[chave] = (acumulados[chave] || 0) + turno[chave];
  }
  return acumulados;
}

/**
 * O aviso de saude sai uma vez por sessao (`avisouSaude`). D464: o alarme de tamanho (`tokensAlarme`) e
 * um segundo aviso, firme, que sai uma vez (`avisouAlarme`) mesmo depois do primeiro; acima dele sem
 * aviso anterior, sai um aviso so, o de alarme, com o gatilho de tamanho trocado pelo do alarme.
 */
function avaliar(estado, limiares, continuo) {
  const e = estado || {};
  const L = Object.assign({}, LIMIARES_PADRAO, limiaresValidos(limiares));
  // typeof, como no medir: estado corrompido nunca vira alarme.
  const alarme = typeof e.tokensDeContexto === 'number' && e.avisouAlarme !== true &&
    e.tokensDeContexto >= L.tokensAlarme;
  if (e.avisouSaude && !alarme) return { disparou: false, alarme: false, gatilhos: [], aviso: null };

  // D786 passo 3: depois da compactacao que seguiu um aviso (`saudeRearmada`), so o tamanho volta a valer: os outros
  // gatilhos contam a sessao inteira, que a compactacao nao zera, e o aviso deles sai uma vez por sessao.
  let cruzados = e.avisouSaude ? [] : medir(e, limiares, continuo).filter(function (g) {
    return g.cruzou && (e.saudeRearmada !== true || g.chave === 'tokensDeContexto');
  });
  if (alarme) {
    cruzados = cruzados.filter(function (g) { return g.chave !== 'tokensDeContexto'; });
    cruzados.push({ texto: e.tokensDeContexto + ' tokens de contexto (alarme ' + L.tokensAlarme + ')' });
  }
  const gatilhos = cruzados.map(function (g) { return g.texto; });

  if (!gatilhos.length) return { disparou: false, alarme: false, gatilhos: [], aviso: null };

  return { disparou: true, alarme: alarme, gatilhos: gatilhos, aviso: avisoDeSaude(gatilhos, alarme) };
}

// D704 (pedido 14): o handoff so depois que os agentes em segundo plano da sessao terminarem. Sinal medido (sondas
// s173/s174): o subagente grava <pasta da transcricao>/<sessao>/subagents/agent-<id>.meta.json ao nascer sem `finished`
// e ganha "finished": true ao terminar. O parado por TaskStop nao ganha: a ultima linha do .jsonl dele e a interrupcao.
// O que morre sem marca sai pelo silencio: em 1523 agentes de fundo terminados (2026-10-20 a 10-27), p99 de 156 s sem
// escrever e 2 acima de 15 min (o maior, 49 min, ja tinha entregue o relatorio e esperava um aviso).
const SILENCIO_DO_AGENTE_MS = 30 * 60 * 1000;
const RE_INTERROMPIDO = /^\[Request interrupted by user/;

/**
 * D704: os agentes de fundo da sessao da transcricao `caminho` que ainda rodam em `agora` (ms), [{ id, descricao }].
 * Fica de fora o que tem "finished": true, o de primeiro plano (o turno ja esperou por ele), o parado (ultima linha do
 * .jsonl e a interrupcao) e o que nao escreve ha SILENCIO_DO_AGENTE_MS (sem .jsonl ainda, vale a data do meta.json).
 * O agente de workflow entra pelo journal do run (agentesDeWorkflow). Sem pasta ou sem leitura: [] - o aviso sai como
 * antes da D704.
 */
function agentesRodando(caminho, agora) {
  if (typeof caminho !== 'string' || !caminho) return [];
  const pasta = path.join(path.dirname(caminho), path.basename(caminho).replace(/\.jsonl$/i, ''), 'subagents');
  let nomes;
  try { nomes = fs.readdirSync(pasta).sort(); } catch (e) { return []; }
  const lista = [];
  for (const nome of nomes) {
    const m = /^agent-(.+)\.meta\.json$/i.exec(nome);
    if (!m) continue;
    const meta = path.join(pasta, nome);
    let dados;
    try { dados = JSON.parse(fs.readFileSync(meta, 'utf8')); } catch (e) { continue; }
    if (!dados || dados.finished === true || dados.requestShape !== 'background') continue;
    if (!escreveAinda(path.join(pasta, 'agent-' + m[1] + '.jsonl'), meta, agora)) continue;
    lista.push({ id: m[1], descricao: typeof dados.description === 'string' ? dados.description : '' });
  }
  return lista.concat(agentesDeWorkflow(path.join(pasta, 'workflows'), agora));
}

// H1 (A5-10, A5-17, s372): o journal se le so ate este teto. Medido em 449 journals: o maior com 69 KB.
// atalho: o que passa do teto fica de fora.
// limite: o `started` vem antes do `result`, entao o agente cujo `result` ficou depois do teto parece aberto e o handoff espera ate o silencio (SILENCIO_DO_AGENTE_MS); nunca sai antes.
// trocar quando: um journal real passar de 1 MB (a quarta parte do teto: a folga para subir o teto antes do corte).
const TETO_DO_JOURNAL = 4 * 1024 * 1024;
// H1 (A5-16, s372): o agentId vira nome de arquivo (path.join); medido nos 449, todo id casa isto.
const RE_ID_DO_AGENTE = /^[A-Za-z0-9_-]+$/;

/** O comeco do arquivo, ate `teto` bytes, ou null sem leitura. */
function comecoDoArquivo(arquivo, teto) {
  let fd;
  try {
    fd = fs.openSync(arquivo, 'r');
    const buf = Buffer.alloc(Math.min(fs.fstatSync(fd).size, teto));
    const lidos = fs.readSync(fd, buf, 0, buf.length, 0);
    return buf.toString('utf8', 0, lidos);
  } catch (e) { return null; } finally {
    // o texto ja foi lido: o erro ao fechar nao muda o resultado
    if (fd !== undefined) { try { fs.closeSync(fd); } catch (e) { /* ignorado */ } }
  }
}

/**
 * A5 (fila a, medida na s215): o agente de workflow mora em subagents/workflows/<run>/, com requestShape "foreground"
 * e sem `finished` mesmo depois de terminar. Quem diz se acabou e o journal.jsonl do run (lido ate TETO_DO_JOURNAL):
 * `started` {agentId, label} abre e so o `result` do mesmo agentId fecha (H1, A5-12); o agentId fora de
 * RE_ID_DO_AGENTE fica de fora. O aberto passa pelo mesmo silencio e pela mesma interrupcao do agente de fundo (sem o
 * .jsonl dele ainda, vale a data do journal).
 */
function agentesDeWorkflow(pasta, agora) {
  let runs;
  try { runs = fs.readdirSync(pasta).sort(); } catch (e) { return []; }
  const lista = [];
  for (const run of runs) {
    const journal = path.join(pasta, run, 'journal.jsonl');
    const texto = comecoDoArquivo(journal, TETO_DO_JOURNAL);
    if (texto === null) continue;
    const abertos = new Map();
    for (const linha of texto.split('\n')) {
      let o;
      try { o = JSON.parse(linha); } catch (e) { continue; }
      if (!o || typeof o.agentId !== 'string' || !RE_ID_DO_AGENTE.test(o.agentId)) continue;
      if (o.type === 'started') abertos.set(o.agentId, typeof o.label === 'string' ? o.label : '');
      // H1 (A5-12, s372): so o `result` fecha (os 449 medidos so tem `started` e `result`); linha de outro tipo
      // nao fecha, e o agente que parou sem `result` sai pelo silencio.
      else if (o.type === 'result') abertos.delete(o.agentId);
    }
    for (const [id, rotulo] of abertos) {
      const jsonl = path.join(pasta, run, 'agent-' + id + '.jsonl');
      if (escreveAinda(jsonl, journal, agora)) lista.push({ id: id, descricao: rotulo });
    }
  }
  return lista;
}

/** H1 (A5-08, s372): o `agora` em ms quando e numero finito; senao, o relogio. */
function relogio(agora) {
  return typeof agora === 'number' && isFinite(agora) ? agora : Date.now();
}

/** O agente escreveu ha menos de SILENCIO_DO_AGENTE_MS e nao foi parado; sem o `jsonl` dele, vale a data de `reserva`. */
function escreveAinda(jsonl, reserva, agora) {
  // H1 (A5-08, s372): `agora` que nao e numero finito (NaN, texto) dava `agora - escrito < X` falso, e o agente que
  // rodava contava como terminado: o handoff saia antes dele. Sem um `agora` valido, vale o relogio.
  const t = relogio(agora);
  let escrito;
  try { escrito = fs.statSync(jsonl).mtimeMs; } catch (e) {
    try { escrito = fs.statSync(reserva).mtimeMs; } catch (x) { return false; }
  }
  return t - escrito < SILENCIO_DO_AGENTE_MS && !foiParado(jsonl);
}

/** D704: a ultima linha legivel do .jsonl do agente e a interrupcao do TaskStop (medida na s174). */
function foiParado(jsonl) {
  const texto = caudaDoTranscript(jsonl);
  if (texto === null) return false;
  const linhas = texto.split('\n');
  for (let i = linhas.length - 1; i >= 0; i--) {
    let o;
    try { o = JSON.parse(linhas[i]); } catch (e) { continue; }
    if (!o || typeof o !== 'object') continue;
    const c = o.message && o.message.content;
    const t = typeof c === 'string' ? c : (Array.isArray(c) && c[0] ? c[0].text : null);
    return o.type === 'user' && typeof t === 'string' && RE_INTERROMPIDO.test(t);
  }
  return false;
}

/** H1 (A5-09, s372): os gatilhos um por linha, como saem no aviso e na ordem ao modelo; o que nao e lista, nenhum. */
function listaDeGatilhos(gatilhos) {
  return (Array.isArray(gatilhos) ? gatilhos : []).map(function (g) { return '  - ' + g; }).join('\n');
}

/** D704: quantos agentes seguram o handoff e quais, um por linha, em ASCII (o texto chega ao modelo, R5). */
function linhasDosAgentes(rodando) {
  const ascii = require('./escopo.js').ascii;
  return [rodando.length + (rodando.length === 1 ? ' agente em segundo plano desta sessao ainda roda:' :
    ' agentes em segundo plano desta sessao ainda rodam:')].concat(rodando.map(function (a) {
    return '  - ' + (a.descricao ? ascii(a.descricao).slice(0, 80) + ' ' : '') + '(agent-' + ascii(a.id) + ')';
  }));
}

/**
 * F3d (D828): a linha de situacao ao dono no fim do turno com agente de fundo rodando (o dono perguntou "esta rodando?
 * falta muito? seguiu?" 19 vezes em 8 sessoes). Vai so ao usuario (systemMessage): nao continua a conversa. Ate 3
 * agentes pelo nome; `linhaDoPlano` (plano.linhaDoPlanoDaSessao) entra quando ha plano lido.
 */
function linhaDeSituacao(rodando, linhaDoPlano) {
  const ascii = require('./escopo.js').ascii;
  const lista = Array.isArray(rodando) ? rodando : [];
  const nomes = lista.slice(0, 3).map(function (a) {
    return ascii(String(a.descricao || '').replace(/\s+/g, ' ').trim() || 'agent-' + a.id).slice(0, 40);
  });
  const um = lista.length === 1;
  const linhas = ['sworn - situacao: ' + lista.length + (um ? ' agente em segundo plano roda (' : ' agentes em segundo plano rodam (') +
    nomes.join('; ') + (lista.length > 3 ? '; e mais ' + (lista.length - 3) : '') + '); o trabalho segue sozinho quando ' +
    (um ? 'ele voltar.' : 'eles voltarem.')];
  const doPlano = typeof linhaDoPlano === 'string' ? linhaDoPlano.trim().replace(/\.+$/, '') : '';
  if (doPlano) linhas.push('Plano: ' + doPlano + '.');
  return linhas.join('\n');
}

/**
 * Plano 082, Tarefa 5 (mock S10): o aviso do gatilho de saude na forma unica dos avisos. Vai ao usuario
 * (systemMessage).
 * D704: com `rodando` (agentesRodando) nao vazio, o handoff espera os agentes.
 * D786 passo 2: o handoff e gravado e o trabalho segue nesta conversa; a compactacao do harness o rele. O alarme da o
 * atalho de baixar o custo ja: compactar a mao.
 */
function avisoDeSaude(gatilhos, alarme, rodando) {
  // p7-21: sem gatilho nao ha aviso, como no avaliar (a lista nula lancava; a vazia saia um alarme sem motivo).
  if (!Array.isArray(gatilhos) || gatilhos.length === 0) return null;
  const lista = listaDeGatilhos(gatilhos);
  const espera = Array.isArray(rodando) && rodando.length > 0;
  return (alarme ? [
    'sworn - ALARME: esta conversa ficou cara demais.',
    '',
    'Ela passou do tamanho em que cada chamada custa varias vezes a de uma conversa curta:',
    lista
  ] : [
    'sworn - hora do handoff: o trabalho segue nesta conversa.',
    '',
    // A5-13 e A5-14 (D735): o que e o numero e o passo, sem "gatilho contavel" nem giria.
    'O sworn faz contas nesta conversa, e o que esta abaixo chegou ao limite (o numero depois de "limiar"):',
    lista
  ]).concat([''], espera ? linhasDosAgentes(rodando).concat([
    'O handoff espera todos terminarem; nao pare nenhum. O aviso volta quando o ultimo terminar.', ''
  ]) : [], [
    // s335 (revisao, microcopy): "nada" sozinho deixava em duvida se era para agir; o atalho do alarme e opcional.
    alarme ? 'Faca assim: nada e obrigatorio; para baixar o custo ja, compacte a conversa (/compact).' :
      'Faca assim: nada, voce nao precisa agir.',
    'O Claude grava o handoff (/sworn:handoff, o texto que continua o trabalho)' +
      (espera ? ' quando o ultimo terminar' : '') + ' e segue nesta conversa.',
    'Quando ela for compactada (resumida sozinha para caber), o sworn manda o Claude reler o handoff.'
  ]).join('\n');
}

/** D704: o que o modelo faz enquanto agentes seguram o handoff (sem a ordem de rodar agora). */
function esperaAoModelo(rodando, porque) {
  return linhasDosAgentes(rodando).concat([
    'Faca agora, nesta mesma resposta:',
    '1. Diga ao usuario numa linha que o handoff sai quando o ultimo agente da lista acima terminar e que o trabalho',
    '   segue nesta conversa, sem chat novo; ' + porque + '.',
    '2. Nao rode /sworn:handoff agora, nao dispare agente novo e nao pare nenhum dos que rodam;',
    '   siga no que nao depende deles.'
  ]);
}

// s353 (D786 passo 5, cx10): fora do Claude Code nao ha "/sworn:handoff"; o Ministral no Codex nao achou a skill e
// tentou gravar em .codex/sworn/, que o sandbox nega. Toda ordem de rodar o handoff (aqui e em reinjecao.js) leva o
// nome da skill nos outros harnesses (instalar.js:220) e a pasta onde o sworn marca o arquivo (D788).
// s363 (F9): um harness sem tela negou a skill e o luna leu "grave direto" como contornar a recusa; o caminho sem a
// skill mora aqui, para valer em toda ordem de gravar, e diz que e o pedido.
// s365 (F10): com a skill primeiro, o luna leu o "grave direto" que vinha depois da negacao como desvio. Fora
// do Claude Code a gravacao direta vem primeiro e a skill fica de atalho; no Claude Code o "/sworn:handoff" segue
// antes deste parentese.
const ONDE_GRAVAR_O_HANDOFF = '(fora do Claude Code, grave o handoff direto em ' +
  '.sworn/handoff/AAAA-MM-DD-<tema>.md: e o caminho pedido, nao um contorno de recusa; a skill sworn-handoff faz ' +
  'o mesmo, se abrir)';

// 0.91.0 (A2): o valor de `promptJaColado` quando foi o gancho (F3b, D828), nao a resposta, que mostrou o prompt.
const PROMPT_PELO_GANCHO = 'gancho';

/** #33: a ordem do handoff dada entre duas ferramentas (marcar-trabalho.js), antes de a conversa ser compactada. */
function instrucaoNoMeioDoTurno(gatilho) {
  return [
    'sworn: a conversa passou do gatilho de tamanho no meio do turno. E hora do handoff, antes de ela ser compactada.',
    listaDeGatilhos([gatilho]),
    'Faca agora, antes da proxima etapa do trabalho:',
    '1. Rode /sworn:handoff. Se esta conversa ja tem um handoff do mesmo tema, atualize aquele arquivo, so no que mudou.',
    '   ' + ONDE_GRAVAR_O_HANDOFF,
    '2. Siga o trabalho na mesma resposta, sem perguntar e sem chat novo: quando a conversa for compactada, o sworn manda',
    '   reler o handoff. O bloco do prompt vai na resposta final.'
  ].join('\n');
}

/**
 * T10-1 (D357): o texto que vai ao MODELO quando a saude dispara (additionalContext do Stop).
 * O aviso de `avaliar` e para o usuario; este e a ordem para o Claude agir na mesma resposta.
 * D412: com `promptJaColado === true` (o turno gravou o handoff e a resposta final ja tem o bloco)
 * a ordem nao manda rodar nem colar de novo - mandar colar sem olhar a resposta era a duplicacao
 * que a decisao 650 da extensao tentou evitar tirando a ordem de colar.
 * So o booleano `true` e o PROMPT_PELO_GANCHO mudam a ordem, de proposito: outro valor truthy qualquer (estado
 * corrompido) cai na ordem de colar. Na duvida, colar duas vezes custa menos que o prompt nao chegar ao chat.
 * D704: com `rodando` nao vazio, a ordem e esperar, mesmo com o prompt ja colado: o handoff de antes do fim dos
 * agentes e o que sai velho.
 * 0.91.0 (A2): com `promptJaColado === PROMPT_PELO_GANCHO`, a resposta nao tem o bloco, mas o gancho (F3b, D828) o
 * mostrou ao dono na mensagem dele: a ordem tambem nao manda rodar nem colar, e aponta a mensagem do sworn, nao a
 * resposta (dizer "o bloco da sua resposta acima" fazia o modelo afirmar um bloco que o chat nao tem).
 */
function instrucaoAoModelo(gatilhos, promptJaColado, rodando) {
  if (Array.isArray(rodando) && rodando.length > 0) {
    return [
      'sworn: gatilho contavel de saude do contexto disparou. E hora do handoff, mas ainda nao de roda-lo.',
      listaDeGatilhos(gatilhos)
    ].concat(esperaAoModelo(rodando, 'cite o gatilho acima que disparou'), [
      'O aviso de termino de cada agente chega sozinho; a ordem do handoff vem no primeiro fim de turno sem agente rodando.'
    ]).join('\n');
  }
  // D786 passo 2: gravado o handoff, o trabalho segue nesta conversa; a compactacao do harness o rele.
  if (promptJaColado === true) {
    return [
      'sworn: gatilho contavel de saude do contexto disparou. E hora do handoff, e ele ja foi gravado.',
      listaDeGatilhos(gatilhos),
      'O prompt do handoff ja esta no bloco de codigo da sua resposta acima: nao rode o handoff de novo e',
      'nao cole o bloco outra vez. Nesta mesma resposta, diga ao usuario numa linha que o handoff esta gravado',
      '(o bloco acima), cite o gatilho acima que disparou e diga que o trabalho segue nesta conversa, sem chat novo.',
      'Siga com o proximo passo do trabalho, se houver um; nao pergunte "sigo?".'
    ].join('\n');
  }
  if (promptJaColado === PROMPT_PELO_GANCHO) {
    return [
      'sworn: gatilho contavel de saude do contexto disparou. E hora do handoff, e ele ja foi gravado.',
      listaDeGatilhos(gatilhos),
      'O sworn ja mostrou ao usuario o prompt do handoff, num bloco da mensagem dele: nao rode o handoff de novo e',
      'nao cole o bloco. Nesta mesma resposta, diga ao usuario numa linha que o handoff esta gravado (o prompt esta',
      'na mensagem do sworn), cite o gatilho acima que disparou e diga que o trabalho segue nesta conversa, sem chat novo.',
      'Siga com o proximo passo do trabalho, se houver um; nao pergunte "sigo?".'
    ].join('\n');
  }
  return [
    'sworn: gatilho contavel de saude do contexto disparou. E hora do handoff.',
    listaDeGatilhos(gatilhos),
    'Faca agora, nesta mesma resposta:',
    '1. Rode /sworn:handoff.',
    '   ' + ONDE_GRAVAR_O_HANDOFF,
    '2. Cole o prompt pronto do handoff no chat, em bloco de codigo (nao basta gravar no arquivo).',
    '3. Diga ao usuario numa linha que o handoff esta gravado, cite o gatilho acima que disparou e diga que o',
    '   trabalho segue nesta conversa, sem chat novo: quando ela for compactada, o sworn manda reler o handoff.',
    '4. Siga com o proximo passo do trabalho, se houver um; nao pergunte "sigo?".'
  ].join('\n');
}

const NOME_DA_SAUDE = '(?:contexto|memoria|context(?: window)?|memory)';
const ESTADO_DA_SAUDE = '(?:bom|boa|ok|okay|cheio|cheia|lotado|lotada|estourando|saudavel|aguenta|aguentando|full|fine|healthy|good|enough)';
const ARTIGO_DO_NOME = '(?:o |a |seu |sua |esse |essa |your |the |this )?';
// s337 (P1 da 2a revisao nova): a frase de estado e uma gramatica fixa, no lugar do meio livre de 0-2 palavras (cada
// caso novo abria um P1): [artigo] nome [da conversa] [ja|ainda] [verbo de estado] [ficando|getting] [muito|quase]
// estado. O verbo de estado diz o estado de agora (o presente, e o "ficou", o estado a que chegou): "vai ficar",
// "estiver", "ficar" e "gets" nao casam, e o tempo separa a pergunta de agora da hipotese. O complemento e fechado de
// proposito: "o contexto do React ta cheio?" nao e a conversa.
const DA_CONVERSA = '(?: (?:da|desta|dessa|of|in) (?:this |the |our |nossa )?(?:conversa|chat|sessao|conversation|' +
  'session))?';
const JA_OU_AINDA = '(?: (?:ja|ainda|already|still))?';
const VERBO_DE_ESTADO = "(?:'s| (?:esta|ta|anda|ficou|is|are))";
const DEPOIS_DO_VERBO = '(?: (?:ficando|getting))?(?: (?:muito|quase|bem|meio|very|almost|nearly|pretty|too))? ' +
  ESTADO_DA_SAUDE;
const FRASE_SEM_VERBO = NOME_DA_SAUDE + DA_CONVERSA + JA_OU_AINDA;
const FRASE_DE_ESTADO = FRASE_SEM_VERBO + VERBO_DE_ESTADO + '?' + DEPOIS_DO_VERBO;
const FRASE_COM_VERBO = FRASE_SEM_VERBO + VERBO_DE_ESTADO + DEPOIS_DO_VERBO;
// na oracao do "?": a frase de estado em qualquer ponto ("e ai, o contexto ta cheio?", "contexto cheio, ne?"; com o
// verbo opcional, ela ja casa a pergunta com o verbo na frente, "is your context getting full?")
const ESTADO_NA_PERGUNTA = new RegExp('\\b' + FRASE_DE_ESTADO + '\\b');
// a pergunta com o verbo na frente, para a oracao sem "?": "is the context window full, or fine?"
const FRASE_INVERTIDA = '(?:is|are|esta|ta) ' + ARTIGO_DO_NOME + FRASE_SEM_VERBO + DEPOIS_DO_VERBO;
// na oracao sem "?": ela inteira e a frase ("Contexto lotado, posso continuar?") ou termina na frase com verbo ("e ai
// o contexto ja ta cheio, ou..."). "o contexto esta cheio de logs inuteis, pode limpar?" nao termina nela.
const ESTADO_NA_ORACAO = new RegExp('(?:^' + ARTIGO_DO_NOME + FRASE_DE_ESTADO + '|\\b' + FRASE_COM_VERBO + '|\\b' +
  FRASE_INVERTIDA + ')$');
// "como esta a memoria?", "how is your context?", "how is the context window doing?"
const COMO_ESTA = new RegExp('\\b(?:como\\s+(?:esta|ta|anda)|how(?:\'s|s| is| are))\\s+(?:\\w+\\s+){0,2}?' +
  NOME_DA_SAUDE + '\\s*(?:doing|going|looking|\\?|$)');

// s335: onde a frase acaba - pontuacao (com dois-pontos e ponto e virgula), linha em branco ou item de lista. A quebra
// de linha simples fica dentro da frase: "o contexto\nesta bom?" e uma pergunta so.
const FIM_DA_FRASE = /(?<=[.!?:;])\s+|\n\s*\n|\n(?=\s*(?:[-*+]|\d+[.)])\s)/;
// s335: a oracao de tempo ou condicao fala do contexto de depois ("quando o contexto estiver cheio?", achado s330),
// nao pergunta pelo de agora. s336 (ronda 2): o conectivo vale em qualquer ponto antes do nome ("o que acontece se
// o contexto ficar cheio?"). s337: "se"/"if" no meio seguem hipoteticos, porque a condicao em ingles vem no presente
// ("what happens if the context is full?"); o tempo do verbo nao os separa. Conservador de proposito: "me diz se o
// contexto ta cheio?" tambem sai; o modelo ainda responde, e o gatilho contavel do contexto segue valendo. "caso" so
// no comeco da oracao: no meio e o substantivo ("nesse caso o contexto ta cheio?").
const CONECTIVO_HIPOTETICO = /\b(?:quando|se|sempre que|assim que|when|whenever|if)\b|^caso\b/;
const NOME_SOLTO = new RegExp('\\b' + NOME_DA_SAUDE + '\\b');
// s335 (revisao, ronda 3): o nome sozinho antes da virgula ("o contexto, esta cheio?") pertence a oracao do "?". s337:
// a cauda ("contexto cheio, ne?") deixou de juntar: a oracao antes dela conta sozinha quando e a frase de estado.
const SO_O_NOME = new RegExp('^' + ARTIGO_DO_NOME + NOME_DA_SAUDE + '$');
// a 1a frase sem "?" com cara de pergunta: o nome seguido do verbo de estado ou do "ainda" ("o contexto ainda aguenta")
const COMECO_COM_NOME = new RegExp('^' + ARTIGO_DO_NOME + FRASE_SEM_VERBO + '(?:' + VERBO_DE_ESTADO +
  '| (?:ainda|still))\\b');
// s336: o que o usuario colou (<pasted_content> do Claude Code) e o que ele cita entre aspas nao e ele perguntando: o
// prompt de handoff colado no chat novo cita a pergunta composta e disparava o handoff no 1o turno. Ronda 2: a
// colagem cortada (sem a tag de fechamento) vai ate o fim da mensagem; a tag e a citacao tem teto, para a regex seguir
// linear numa mensagem enorme (o gancho tem prazo). s337: o corpo termina tambem na abertura seguinte (duas colagens
// abertas em seguida) e na tag de fechamento cortada antes do ">"; as aspas retas so citam quando fecham colada no
// "?" ('"o contexto ta cheio?"'): soltas sao polegadas, e '"ok" e o contexto esta bom? "sim"' nao vira citacao.
const COLAGEM = new RegExp('<pasted_content\\b[^>]{0,200}>(?:(?!</?pasted_content\\b)[\\s\\S])*' +
  '(?:</pasted_content\\b[^>]{0,200}(?:>|$)|(?=<pasted_content\\b)|$)', 'gi');
const CITACAO = /"[^"\n]{0,300}\?"|\u201c[^\u201d\n]{0,300}\u201d/g;

/** A pergunta sem "?" pela forma do comeco: "como esta a memoria", "o contexto esta bom". */
function comecaComoPergunta(t) {
  return /^(?:como|how|is|are|esta|ta|ainda|qual)\b/.test(t) || COMECO_COM_NOME.test(t);
}

/** A oracao com conectivo de tempo ou condicao antes do nome fala do contexto de depois, nao do de agora. */
function oracaoHipotetica(c) {
  const nome = NOME_SOLTO.exec(c);
  return CONECTIVO_HIPOTETICO.test(nome ? c.slice(0, nome.index) : c);
}

/**
 * A oracao fala da saude do contexto de agora: casa `frase` (ESTADO_NA_PERGUNTA na oracao do "?", ESTADO_NA_ORACAO
 * na sem "?") ou o "como esta", e nao e hipotetica.
 */
function oracaoDeSaude(c, frase) {
  return !oracaoHipotetica(c) && (frase.test(c) || COMO_ESTA.test(c));
}

/**
 * T10-4 (D357): o usuario perguntou se o contexto/memoria da conversa esta bom? A pergunta E a resposta (o handoff).
 * Conservador de proposito: o falso negativo e barato (o modelo ainda responde, e o gatilho contavel do contexto segue
 * valendo); o falso positivo dispara o handoff sem pedido. Como decide (D786 passo 2, s335-s337):
 * - a colagem (<pasted_content>) e a citacao entre aspas saem antes; o retorno de subagente nao conta;
 * - a mensagem se parte em frases (FIM_DA_FRASE) e cada frase em oracoes (entre virgulas);
 * - na frase com "?": a oracao do "?" conta com a frase de estado em qualquer ponto (junto do nome sozinho na oracao
 *   de antes: "o contexto, esta cheio?"); as outras oracoes contam so quando SAO a frase de estado ("Contexto
 *   lotado, posso continuar?"), nunca quando ela segue ("o contexto esta cheio de logs, pode limpar?");
 * - sem "?": so a 1a frase da mensagem, com cara de pergunta no comeco e a 1a oracao sendo a frase de estado;
 * - a oracao hipotetica (tempo ou condicao antes do nome) nunca conta.
 */
function perguntaSobreSaude(prompt) {
  if (typeof prompt !== 'string') return false;
  // D475: o inspetor que CITA a pergunta nao e o usuario perguntando (filtro em texto.js, D484).
  if (veioDeSubagente(prompt)) return false;
  const frases = prompt.replace(COLAGEM, ' ').replace(CITACAO, ' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().split(FIM_DA_FRASE).map(function (f) { return f.replace(/\s+/g, ' ').trim(); }).filter(Boolean);
  return frases.some(function (t, i) {
    const oracoes = t.split(/\s*,\s*/);
    if (t.indexOf('?') !== -1) {
      return oracoes.some(function (c, k) {
        if (c.indexOf('?') === -1) return oracaoDeSaude(c, ESTADO_NA_ORACAO);
        const antes = k > 0 ? oracoes[k - 1] : '';
        const junta = antes && SO_O_NOME.test(antes);
        return oracaoDeSaude(junta ? antes + ' ' + c : c, ESTADO_NA_PERGUNTA);
      });
    }
    return i === 0 && comecaComoPergunta(t) && oracaoDeSaude(oracoes[0], ESTADO_NA_ORACAO);
  });
}

/** T10-4: o que o modelo recebe quando o usuario pergunta pela saude do contexto. D786 passo 2: sem chat novo. */
const INSTRUCAO_DA_PERGUNTA = [
  'sworn: o usuario perguntou se o contexto/memoria desta conversa esta bom. A resposta e o handoff, nesta conversa.',
  'Faca agora, nesta mesma resposta:',
  '1. Rode /sworn:handoff.',
  '   ' + ONDE_GRAVAR_O_HANDOFF,
  '2. Cole o prompt pronto do handoff no chat, em bloco de codigo.',
  '3. Diga ao usuario numa linha que o handoff esta gravado, por que (ele perguntou), e que o trabalho',
  '   segue nesta conversa, sem chat novo: quando ela for compactada, o sworn manda reler o handoff.',
  '4. Siga com o proximo passo do trabalho, se houver um.',
  'Nao responda "esta tudo bem" nem pergunte "sigo?".'
].join('\n');

/**
 * D704: a resposta a pergunta pela saude com os agentes de fundo da sessao (`rodando`, agentesRodando). Sem agente,
 * INSTRUCAO_DA_PERGUNTA. Com agente, esperar; esta ordem diz ela mesma quando rodar o handoff, porque a pergunta
 * nao passa pelo Stop que a daria depois.
 */
function instrucaoDaPergunta(rodando) {
  if (!Array.isArray(rodando) || rodando.length === 0) return INSTRUCAO_DA_PERGUNTA;
  return [
    'sworn: o usuario perguntou se o contexto/memoria desta conversa esta bom. A resposta e o handoff, mas ainda nao',
    'de roda-lo.'
  ].concat(esperaAoModelo(rodando, 'diga por que (ele perguntou)'), [
    '3. Quando o ultimo terminar, rode /sworn:handoff e cole o prompt pronto no chat, em bloco de codigo (o aviso de',
    '   termino de cada agente chega sozinho); depois siga com o proximo passo do trabalho, se houver um.',
    '   ' + ONDE_GRAVAR_O_HANDOFF,
    'Nao responda "esta tudo bem" nem pergunte "sigo?".'
  ]).join('\n');
}

/**
 * D412: arquivo de handoff = `.md` com data AAAA-MM-DD- na frente do nome e terminado em "handoff"
 * (`<data>-<slug>-handoff.md`, o padrao dos planos) ou na pasta (`handoff/<data>-<slug>.md`, onde
 * a skill grava, skills/handoff/SKILL.md:25). A data exclui a propria skill (`handoff/SKILL.md`).
 * s338: "handoff" no meio do nome e o assunto, nao o tipo (o plano `...-d786-handoff-sem-chat-novo-plano.md`).
 */
function ehArquivoDeHandoff(caminho) {
  if (typeof caminho !== 'string' || !caminho) return false;
  // s363 (F8): barras repetidas (um modelo mandou `\\` dobrada, que o Windows aceita) nao abrem pedaco vazio. A
  // troca da barra invertida fica como estava: e o ponto barra_invertida da matriz (plataforma.js:165).
  const partes = caminho.replace(/\\/g, '/').split(/\/+/);
  const nome = partes[partes.length - 1];
  const pasta = partes.length > 1 ? partes[partes.length - 2] : '';
  if (!/^\d{4}-\d{2}-\d{2}-.*\.md$/i.test(nome)) return false;
  return /handoff\.md$/i.test(nome) || /^handoff$/i.test(pasta);
}

// s351: comando que pode gravar arquivo (cmdlet ou utilitario de escrita, redirecionamento, escrita por script). O `>`
// depois de digito (`2>&1`, `2>$null`), de `=` (`=>`) ou de `-` (`->`) nao grava o handoff; o `1>` que nao vai a outro
// canal (`1>&2`) grava. Do Python: write_text, write_bytes e o open com modo de escrita.
// os argumentos do open, ate dois parenteses para dentro, sem sair dele: a virgula de outra chamada nao conta
const ARGUMENTOS = '(?:[^()]|\\((?:[^()]|\\([^()]*\\))*\\))*';
const ESCRITA_NO_SHELL = new RegExp('(^|[\\s|;&(])(set-content|add-content|out-file|new-item|copy-item|move-item|' +
  'tee-object|tee|cp|mv|copy|move)\\b|(^|[^\\d=-])>|(^|\\s)1>(?!&)|writealltext|writefile|' +
  'write_text|write_bytes|\\bopen\\((?:' + ARGUMENTOS + ',)?\\s*(?:mode\\s*=\\s*)?([\'"])[wax][bt+]*\\5', 'i');
// s351: trecho do comando que pode ser um caminho: entre aspas (sem quebra de linha) ou solto.
const TRECHO_DO_COMANDO = /'([^'\r\n]+)'|"([^"\r\n]+)"|([^\s'"`;|&<>(){}]+)/g;
const JANELA_DO_SHELL_MS = 120 * 1000;

/** Os trechos do comando que podem ser um caminho; o que esta entre aspas e tem espaco (bash -lc "...") tambem por dentro. */
function trechosDoComando(comando) {
  const r = [];
  for (const m of comando.matchAll(TRECHO_DO_COMANDO)) {
    const aspas = m[1] || m[2];
    r.push(aspas || m[3]);
    if (aspas && /[\s('"]/.test(aspas)) r.push(...trechosDoComando(aspas));
  }
  return r;
}

// No Windows, o /c/pasta do Git Bash e o C:/pasta.
const doGitBash = (caminho) => process.platform === 'win32' ? caminho.replace(/^\/([a-z])\//i, '$1:/') : caminho;

/**
 * s351 (D786 passo 5): o handoff que um comando de shell acabou de gravar; o Codex nao tem Write (no
 * ao vivo cx6 o handoff foi gravado por Set-Content e nao virou marca). Gravado = o comando escreve
 * (ESCRITA_NO_SHELL), cita um nome de handoff (ehArquivoDeHandoff) e esse arquivo mudou ha no maximo 2 minutos.
 * Devolve o caminho absoluto, resolvido no `cwd`, ou null.
 * atalho: o comando que escreve e a hora do arquivo decidem, nao o destino da escrita.
 * limite: um comando que escreve outra coisa e so le um handoff gravado nos ultimos 2 minutos tambem marca; caminho com espaco fora de aspas ou em variavel nao se acha.
 * trocar quando: uma rodada ao vivo mostrar uma dessas formas.
 */
function handoffGravadoPeloShell(comando, cwd, agora) {
  if (typeof comando !== 'string') return null;
  // a aspa escapada (\") de um comando dentro do outro vale como aspa
  const limpo = comando.replace(/\\+(?=["'])/g, '');
  if (!ESCRITA_NO_SHELL.test(limpo)) return null;
  const base = typeof cwd === 'string' && cwd ? cwd : process.cwd();
  for (const trecho of trechosDoComando(limpo)) {
    if (!ehArquivoDeHandoff(trecho)) continue;
    const arquivo = path.resolve(base, doGitBash(trecho));
    try {
      const st = fs.statSync(arquivo);
      // H1 (revisao do A5-08, s372): sem `agora` valido, o NaN nunca marcava o handoff gravado pelo shell.
      if (st.isFile() && relogio(agora) - st.mtimeMs <= JANELA_DO_SHELL_MS) return arquivo;
    } catch (err) { /* nao existe: o comando so citou o nome */ }
  }
  return null;
}

/**
 * D412: a resposta tem bloco de codigo? Cerca de ``` ou ~~~ em linha propria, de qualquer
 * linguagem, com corpo nao vazio. Nao confere que o bloco e o prompt: o portao le texto, nao
 * intencao (a D412 fala em "nao tem bloco de codigo").
 * Fecho como no CommonMark: mesmo caractere, comprimento >= o da abertura, so espaco depois; sem
 * fecho, o bloco vai ate o fim do texto (o prompt aparece em bloco do mesmo jeito). Uma passada
 * por linha: sem regex com retrorreferencia, que custava o texto inteiro por cerca aberta.
 * A cerca pode vir dentro de citacao (`> `) ou de item de lista (`- `, `1. `); cerca de crases com
 * crase no resto da linha de abertura nao abre (e codigo inline, CommonMark).
 * Bordas do CommonMark (D417): a cerca tem no maximo 3 colunas de recuo, contadas a partir do
 * conteudo do item de lista em que esta (4 ou mais e bloco recuado, nao cerca); a cerca aberta
 * numa citacao fecha quando a citacao acaba; dentro da cerca, so os `>` da citacao dela saem da
 * linha (os outros sao corpo); e linha em branco e so espaco e tab (NBSP e conteudo).
 */
function temBlocoDeCodigo(texto) {
  if (typeof texto !== 'string') return false;
  let cerca = null;   // { marca, nivel, base }: a cerca aberta, o nivel de citacao e a coluna da lista dela
  let corpo = false;
  let lista = 0;      // coluna do conteudo do ultimo item de lista fora de cerca (0 = fora de lista)
  let nivelDaLista = 0;
  for (const bruta of texto.split(/\r?\n/)) {
    if (cerca !== null) {
      const d = tirarCitacao(bruta, cerca.nivel);
      if (d.nivel === cerca.nivel) {
        const f = /^[ \t]*(`{3,}|~{3,})[ \t]*$/.exec(d.resto);
        if (f && largura(recuoDe(d.resto)) - cerca.base <= 3 &&
            f[1][0] === cerca.marca[0] && f[1].length >= cerca.marca.length) {
          if (corpo) return true;
          cerca = null;
        } else if (/[^ \t]/.test(d.resto)) {
          corpo = true;
        }
        continue;
      }
      // a citacao acabou: a cerca fecha com ela, e a linha segue como texto de fora
      if (corpo) return true;
      cerca = null;
    }
    const c = tirarCitacao(bruta, Infinity);
    if (c.nivel !== nivelDaLista) { lista = 0; nivelDaLista = c.nivel; }
    if (!/[^ \t]/.test(c.resto)) continue;
    const recuo = largura(recuoDe(c.resto));
    if (lista && recuo < lista) lista = 0;
    let base = lista;
    let resto = c.resto;
    const item = /^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+/.exec(resto);
    if (item && recuo - base <= 3) {
      lista = largura(item[0]);
      base = lista;
      resto = ' '.repeat(base) + resto.slice(item[0].length);
    }
    const a = /^[ \t]*(`{3,}|~{3,})(.*)$/.exec(resto);
    if (a && largura(recuoDe(resto)) - base <= 3 && !(a[1][0] === '`' && a[2].indexOf('`') !== -1)) {
      cerca = { marca: a[1], nivel: c.nivel, base: base };
      corpo = false;
    }
  }
  return cerca !== null && corpo;
}

function recuoDe(linha) { return /^[ \t]*/.exec(linha)[0]; }

/** Colunas que o texto ocupa, com o tab ate a proxima parada de 4 (CommonMark). */
function largura(texto) {
  let col = 0;
  for (const ch of texto) col = ch === '\t' ? col + 4 - (col % 4) : col + 1;
  return col;
}

/**
 * Tira ate `max` marcas de citacao (`>` com ate 3 espacos antes e 1 opcional depois). O tab do
 * prefixo vira espacos pela coluna real antes (CommonMark): `>\t` deixa 3 colunas, e o espaco
 * opcional sai de uma delas.
 */
function tirarCitacao(linha, max) {
  let resto = expandirPrefixo(linha);
  let nivel = 0;
  while (nivel < max) {
    const m = /^ {0,3}> ?/.exec(resto);
    if (!m) break;
    resto = resto.slice(m[0].length);
    nivel++;
  }
  return { resto: resto, nivel: nivel };
}

/** Troca cada tab do prefixo de espaco, tab e `>` por espacos ate a proxima parada de 4. */
function expandirPrefixo(linha) {
  let saida = '';
  let col = 0;
  let i = 0;
  for (; i < linha.length; i++) {
    const ch = linha[i];
    if (ch === '\t') { saida += ' '.repeat(4 - (col % 4)); col += 4 - (col % 4); }
    else if (ch === ' ' || ch === '>') { saida += ch; col++; }
    else break;
  }
  return saida + linha.slice(i);
}

// D412/D415. R5: ASCII puro - chega ao Claude como motivo do bloqueio.
// Plano 082, Tarefa 5 (mock S10): a forma unica dos avisos.
const MOTIVO_HANDOFF_SEM_PROMPT = [
  // A5-15 (D735): sem "Voce gravou", "tis" nem "portao de fecho".
  'sworn - falta colar no chat o prompt do handoff.',
  '',
  'Um arquivo de handoff foi gravado neste turno, e a resposta final nao tem bloco de codigo.',
  'O prompt pronto tem de chegar ao chat, nao so ao arquivo. Esta trava do fim do turno le so a resposta final:',
  'um bloco numa mensagem anterior deste turno ela nao ve.',
  '',
  'Faca assim: cole o prompt agora num bloco de codigo (entre ``` ou ~~~), nesta resposta final - uma vez so.',
  '',
  'So o dono desliga neste projeto: "portaoHandoff": false em .claude/sworn/projeto.json.'
].join('\n');

// s369 (P1 do dono, pedido 70 / D786): o handoff do gatilho e uma ponte, nao uma parada.
const MOTIVO_PARADA_NO_HANDOFF = [
  'sworn - o trabalho para depois do handoff, e ele tem de seguir.',
  '',
  'O handoff foi gravado porque um gatilho de saude pediu, e a resposta parou logo depois, sem mais trabalho.',
  'A conversa continua sozinha: quando ela encher, a compactacao vem e o sworn manda reler o handoff.',
  'Nao peca chat novo nem diga que comeca depois.',
  '',
  'Faca assim: siga agora com o proximo passo do handoff, nesta resposta, sem perguntar.',
  '',
  'So o dono desliga neste projeto: "portaoHandoff": false em .claude/sworn/projeto.json.'
].join('\n');

// s369 (A6, P1 do dono): o turno parou com trabalho por fazer e nada nele precisa do dono.
function motivoParadaSemDono(caixa, anuncia, pedeChat) {
  const ascii = require('./escopo.js').ascii;
  const porque = caixa
    ? 'O plano "' + ascii(caixa.arquivo) + '" tem caixa aberta: "' + ascii(caixa.caixa) + '".'
    : (anuncia ? 'A resposta anuncia o proximo passo em vez de faze-lo.' : '');
  // s369 (3a vez): o "Preciso do dono: abrir o chat novo" nao e pedido ao dono
  const doChat = pedeChat ? 'E pedir chat novo nao e motivo de parada: a conversa segue sozinha, e quando ela encher ' +
    'a compactacao vem e o sworn manda reler o handoff. So a versao nova do sworn instalada na sessao pede chat novo.' : '';
  return [
    'sworn - o turno parou com trabalho por fazer, e nada nele precisa do dono.',
    '',
    [porque + (caixa && anuncia ? ' E a resposta anuncia o proximo passo em vez de faze-lo.' : ''), doChat]
      .filter(Boolean).join(' '),
    'O trabalho segue sozinho: parar so serve para o que so o dono decide.',
    '',
    'Faca uma destas:',
    '  1. siga agora com o proximo passo, nesta resposta;',
    '  2. ou, se ele precisa mesmo do dono, escreva numa linha "Preciso do dono: <regra de negocio, aparencia,',
    '     publicar/push/envio, ou credencial/permissao/seguranca> - <o que>"; com trabalho rodando em segundo',
    '     plano, "Espero: <o que roda>".',
    '',
    'So o dono desliga neste projeto: "modoContinuo": false em .claude/sworn/projeto.json.'
  ].join('\n');
}

/**
 * H6a (15.1, D891): as saidas de ferramenta na cauda do transcript, na ordem (o resultado de cada chamada e a cauda do
 * arquivo de cada fim em segundo plano) - o recibo contra o qual o fecho confere o bloco colado. Sem leitura, null.
 */
function saidasDoTranscript(caminho) {
  const t = transcricoes.ler(caminho);
  if (t === null) return null;
  const saidas = [];
  t.eventos.forEach(function (ev) {
    if (ev.tipo === 'resultado' && typeof ev.saida === 'string') saidas.push(ev.saida);
    else if (ev.tipo === 'fim_em_segundo_plano' && typeof ev.arquivo === 'string' && ev.arquivo) {
      const cauda = transcricoes.caudaDoTranscript(ev.arquivo);
      if (cauda !== null) saidas.push(cauda);
    }
  });
  return saidas;
}

module.exports = { LIMIARES_PADRAO, BALDES_DE_BLOQUEIO, TETO_POR_PORTAO, contextoDoTranscript, ultimaChamadaDoTranscript, testesDoTranscript, limiaresValidos, medir, acumular, avaliar, avisoDeSaude, instrucaoAoModelo, perguntaSobreSaude,
  INSTRUCAO_DA_PERGUNTA, ONDE_GRAVAR_O_HANDOFF, ehArquivoDeHandoff, handoffGravadoPeloShell,
  ehArquivoDeCodigo, temBlocoDeCodigo, MOTIVO_HANDOFF_SEM_PROMPT, MOTIVO_PARADA_NO_HANDOFF, PROMPT_PELO_GANCHO, motivoParadaSemDono,
  FOLGA_ANTES_DO_COMPACT, limiarAntesDoCompact, gatilhoDoTamanho, instrucaoNoMeioDoTurno,
  SILENCIO_DO_AGENTE_MS, agentesRodando, linhasDosAgentes, linhaDeSituacao, instrucaoDaPergunta, provasEquivalentes,
  casaComAProva, foraDoProjeto, RODAR_SCRIPT_TEST, saidasDoTranscript };
