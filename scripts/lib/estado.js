'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const texto = require('./texto.js');
const caminho = require('./caminho.js');

function raiz() {
  return path.join(process.env.SWORN_TMP || os.tmpdir(), 'sworn');
}

/** session_id vira nome de arquivo seguro: nada de '..' nem de barra. */
function idSaneado(sessionId) {
  return String(sessionId || 'sem-sessao').replace(/[^a-zA-Z0-9_-]/g, '-');
}

function caminhoSessao(sessionId) {
  return path.join(raiz(), idSaneado(sessionId) + '.json');
}

// A2 (s193): o arquivo vem do disco e pode estar torto (editado a mao, versao velha). Array nao e sessao: o
// JSON.stringify perde o que se pendura nele, e o contador nunca persistia. Balde de contador que nao e objeto
// fazia todo `s.contadores[x] = ...` lancar em modo estrito; valor que nao e numero somava como texto ("2" + 1 =
// "21"). O torto sai; o resto da sessao fica, como o descarregarTravado faz com o contadores.json.
const BALDES = ['contadores', 'contadoresSessao'];

function objetoSimples(x) {
  return x !== null && typeof x === 'object' && !Array.isArray(x);
}

function sessaoLida(obj) {
  if (!objetoSimples(obj)) return {};
  for (const balde of BALDES) {
    if (!objetoSimples(obj[balde])) { delete obj[balde]; continue; }
    for (const chave of Object.keys(obj[balde])) {
      if (!Number.isFinite(obj[balde][chave])) delete obj[balde][chave];
    }
  }
  return obj;
}

/**
 * #80: ha, na pasta do arquivo, um temporario novo do gravarAtomico: alguem esta no meio da troca. O velho e resto de
 * processo morto; o que some entre a lista e a conferida acabou de ser renomeado.
 */
function trocaEmCurso(arquivo) {
  const pasta = path.dirname(arquivo);
  const inicio = path.basename(arquivo) + '.';
  try {
    return fs.readdirSync(pasta).some(function (n) {
      if (!n.startsWith(inicio) || !n.endsWith('.tmp')) return false;
      const s = fs.statSync(path.join(pasta, n), { throwIfNoEntry: false });
      return !s || Date.now() - s.mtimeMs <= TRAVA_VELHA_MS;
    });
  } catch (e) { return false; } // sem a pasta nao ha troca
}

// as sessoes que existem e a ultima leitura nao conseguiu ler: o `gravar` nao poe nada por cima delas
const naoLidas = new Map(); // o arquivo e o codigo do erro, que o aviso mostra
const TETO_DA_LEITURA_MS = 2000;

function ler(sessionId) {
  // D244/defeito 11: no Windows, ler no instante do rename de outro processo da EPERM/EBUSY, e
  // o caminho de reserva do gravar (escrita direta) deixa o arquivo vazio por um instante - medido:
  // 1 leitura de 0 bytes a cada ~8000 contra um escritor. Nada disso e "sem estado": tenta de
  // novo. JSON que segue quebrado depois das tentativas vira {} como antes.
  // #80: a AUSENCIA do arquivo (ENOENT) so e "nunca existiu", resposta sem espera, quando duas leituras seguidas nao o
  // acham e nao ha troca em curso: a 2a cobre a troca que acabou entre a leitura e a conferida.
  const arquivo = caminhoSessao(sessionId);
  // o teto em tempo: com milhares de arquivos na pasta, listar a cada volta levava as 200 perto do prazo do gancho (10 s)
  const fim = Date.now() + TETO_DA_LEITURA_MS;
  let ausente = false;
  for (let i = 0; ; i++) {
    try {
      const lida = sessaoLida(JSON.parse(texto.semBom(fs.readFileSync(arquivo, 'utf8'))));
      naoLidas.delete(arquivo);
      return lida;
    } catch (e) {
      if (i >= 200 || Date.now() > fim) {
        // o erro do disco (preso, falha de leitura) nao e "sem sessao"; o JSON quebrado nao tem `code`, e com uma pasta no
        // lugar do arquivo nao ha o que guardar: o `gravar` lanca, e quem chama sabe que nao gravou
        if (e.code && !/^(?:ENOENT|EISDIR)$/.test(e.code)) naoLidas.set(arquivo, e.code); else naoLidas.delete(arquivo);
        return {};
      }
      if (e.code === 'ENOENT' && !trocaEmCurso(arquivo)) {
        if (ausente) { naoLidas.delete(arquivo); return {}; }
        ausente = true;
        continue;
      }
      dormir(5);
    }
  }
}

function dormir(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * D244/defeito 11: gravacao ATOMICA. Escrever direto no arquivo deixava um leitor paralelo ver
 * JSON pela metade - e `ler` devolve {} no JSON invalido, zerando o estado da sessao inteiro.
 * Escreve num temporario e renomeia; no Windows o rename pode dar EPERM/EBUSY enquanto outro
 * processo le, entao tenta de novo algumas vezes antes de cair na escrita direta de antes.
 * A2-28: o temporario leva pid e sufixo aleatorio; com nome fixo, dois processos juntos disputavam o
 * mesmo .tmp e o rename do segundo lancava ENOENT. Serve ao gravar e ao descarregar.
 * A2-87: a escrita que falha no meio (disco cheio) apaga o temporario e lanca: com nome unico, ele se acumularia.
 */
function gravarAtomico(destino, dados) {
  const temp = destino + '.' + process.pid + '.' + Math.random().toString(36).slice(2) + '.tmp';
  try { fs.writeFileSync(temp, dados, 'utf8'); } catch (e) {
    try { caminho.apagarArquivo(temp); } catch (e2) { /* ja foi */ }
    throw e;
  }
  // s369: sob carga (a suite em paralelo) 100 tentativas (500 ms) acabavam, a escrita direta abaixo - que nao e atomica -
  // entrava, e o leitor via o estado vazio (389 de 3000 leituras). Ela e o ultimo recurso: 2 s de tentativas antes.
  const fim = Date.now() + 2000;
  for (let i = 0; i < 400 && Date.now() < fim; i++) {
    try { fs.renameSync(temp, destino); return; } catch (e) {
      if (e.code !== 'EPERM' && e.code !== 'EBUSY' && e.code !== 'EACCES') break;
      dormir(5);
    }
  }
  try { caminho.apagarArquivo(temp); } catch (e) { /* ja foi */ }
  fs.writeFileSync(destino, dados, 'utf8');
}

function gravar(sessionId, estado) {
  fs.mkdirSync(raiz(), { recursive: true });
  const arquivo = caminhoSessao(sessionId);
  // a sessao que nao se leu fica como esta: perde-se esta mudanca, nao o estado inteiro. Quem chama nao recebe sinal de
  // proposito: sem ler nao ha conta certa a devolver, e a trava que conta segue barrando em vez de abrir
  if (naoLidas.has(arquivo)) {
    process.stderr.write('sworn: nao li o estado desta sessao em ' + arquivo + ' (erro ' + naoLidas.get(arquivo) + '), e a ' +
      'mudanca deste gancho nao foi gravada. O proximo gancho tenta de novo; se repetir, veja se ' +
      'outro programa segura o arquivo e se a sua conta pode ler e gravar nele.\n');
    return;
  }
  gravarAtomico(arquivo, JSON.stringify(estado || {}));
}

// D244/defeito 11: trava por sessao para o ler-mudar-gravar. Hooks de um disparo paralelo
// (varios Agent no mesmo turno) rodam ao mesmo tempo, e sem trava um gravava por cima do outro.
const PRAZO_TRAVA_MS = 2000;
// D1043: a trava que muda de mao diz que a fila anda, e o prazo recomeca; o teto, mais os 2 s da leitura e os 2 s do
// renomear, cabe no menor prazo de gancho que a usa (10 s)
const TETO_DA_FILA_MS = 5000;
const TRAVA_VELHA_MS = 10000;

function caminhoTrava(sessionId) {
  return caminhoSessao(sessionId) + '.trava';
}

/** true = travou. false = nao conseguiu no prazo: quem chama grava mesmo assim. */
function travar(sessionId) { return travarEm(caminhoTrava(sessionId)); }

function travarEm(trava) {
  fs.mkdirSync(raiz(), { recursive: true });
  const teto = Date.now() + TETO_DA_FILA_MS;
  let limite = Date.now() + PRAZO_TRAVA_MS;
  let mao = null;
  for (;;) {
    try { fs.closeSync(fs.openSync(trava, 'wx')); return true; } catch (e) {
      if (e.code !== 'EEXIST' && e.code !== 'EPERM' && e.code !== 'EBUSY') return false;
      // Trava de processo que morreu sem soltar: velha demais, e tomada. A que nao se apaga (outro processo a segura) cai
      // no prazo como a nova: o laco nunca gira sem fim (D1006, como no pedidos.js).
      // atalho: olhar a idade e apagar sao dois passos.
      // limite: dois processos que acham a mesma trava velha no mesmo instante podem, o segundo, apagar a trava nova do primeiro, e um disparo da contagem se perde.
      // trocar quando: houver trava velha de verdade (so depois de um processo morto no meio) com mais de um processo esperando.
      let velha = false;
      try {
        const hora = fs.statSync(trava).mtimeMs;
        velha = Date.now() - hora > TRAVA_VELHA_MS;
        if (mao !== null && hora !== mao) limite = Math.min(teto, Date.now() + PRAZO_TRAVA_MS);
        mao = hora;
      } catch (x) { velha = false; }
      if (velha) {
        try { caminho.apagarArquivo(trava); continue; } catch (x) { /* nao se apaga: espera o prazo */ }
      }
      if (Date.now() > limite) return false;
      dormir(3 + Math.floor(Math.random() * 7));
    }
  }
}

function soltar(sessionId) { soltarEm(caminhoTrava(sessionId)); }

function soltarEm(trava) {
  try { caminho.apagarArquivo(trava); } catch (e) { /* ja foi */ }
}

/**
 * #65 (D1030): a trava da descarga e por projeto, e mora na pasta dos portoes (nada novo no projeto). O nome vem
 * do caminho real da pasta .claude/sworn do projeto, onde o contadores.json mora (o link de pasta e o nome curto do
 * Windows caem na mesma trava; sem o real, o caminho escrito); no Windows a caixa nao distingue pasta, entao nao
 * distingue trava.
 */
function caminhoTravaDoProjeto(cwd) {
  const escrito = path.resolve(String(cwd));
  let inteiro = escrito;
  // a trava guarda o contadores.json: vale o caminho real da pasta onde ele mora (dois projetos com a .claude ligada
  // a mesma pasta dividem a trava); sem ela, o do projeto; a pasta que nao se resolve fica pelo caminho escrito
  for (const p of [path.join(escrito, '.claude', 'sworn'), escrito]) {
    try { inteiro = fs.realpathSync.native(p); break; } catch (e) { /* tenta o proximo */ }
  }
  const chave = require('node:crypto').createHash('sha256')
    .update(process.platform === 'win32' ? inteiro.toLowerCase() : inteiro).digest('hex').slice(0, 24);
  return path.join(raiz(), 'projeto-' + chave + '.contadores.trava');
}

function alterar(sessionId, fn) {
  const travou = travar(sessionId);
  try {
    const atual = ler(sessionId);
    const novo = fn(atual) || atual;
    // Sem a trava (prazo estourado), grava mesmo assim, como antes da D244: parar o
    // portao por causa do contador seria pior. Neste caso raro, um disparo pode se perder.
    gravar(sessionId, novo);
    return novo;
  } finally {
    if (travou) soltar(sessionId);
  }
}

function limpar(sessionId) {
  try { caminho.apagarArquivo(caminhoSessao(sessionId)); } catch (e) { /* ja nao existe */ }
}

// T11-2 (D366): o arquivo de uma sessao parada ha mais de 7 dias nao serve a ninguem. O da sessao que
// FECHA nunca sai: o --resume mantem o session_id, e apagar o vinculo da frente e a foto do git status
// refaria o defeito da D46. O SessionEnd tem 1,5 s de orcamento (o timeout de gancho de plugin nao o
// aumenta), entao a limpeza para sozinha antes disso: o que sobrar sai na proxima.
const IDADE_LIMPEZA_MS = 7 * 24 * 60 * 60 * 1000;
const LIMITE_LIMPEZA_MS = 800;
// Os nomes que `gravar` e `travar` criam: <id>.json, <id>.json.trava e <id>.json.<pid>.<rand>.tmp; e
// (D396 n. 1) a marca que o gravar-veredito.js cria por inspetor: <id>.veredito-<agente>.marca.
const NOME_DE_SESSAO = /^([a-zA-Z0-9_-]+)\.(?:json(?:\.trava|\.\d+\.[a-z0-9]+\.tmp)?|veredito-[a-zA-Z0-9_-]+\.marca)$/;

/**
 * Apaga, na pasta de estado, so os arquivos de sessao (e as marcas de veredito dela) com `mtime` mais
 * velho que 7 dias, nunca os da sessao atual (comparada pelo id saneado, sem diferenciar caixa: ABC e abc
 * sao o mesmo arquivo no Windows). Nao apaga mais nada: nome desconhecido, pasta e a propria raiz ficam.
 * Nao usa `alterar` nem `travar` (nao pode esperar a trava, que vai de 2 s ao teto da fila), nunca lanca e devolve quantos apagou.
 * `opcoes.limiteMs` e `opcoes.idadeMs` existem para o teste; numero que nao e finito (NaN, Infinity) cai
 * no padrao (D396 n. 9). A pasta se le entrada a entrada, com o prazo conferido antes de cada uma: lida
 * inteira de uma vez, uma pasta grande gastava o orcamento antes do primeiro olhar no prazo (D396 n. 8).
 */
function limparVelhos(sessionIdAtual, agoraMs, opcoes) {
  const o = opcoes || {};
  const limite = Date.now() + (Number.isFinite(o.limiteMs) ? o.limiteMs : LIMITE_LIMPEZA_MS);
  const idade = Number.isFinite(o.idadeMs) ? o.idadeMs : IDADE_LIMPEZA_MS;
  const agora = Number.isFinite(agoraMs) ? agoraMs : Date.now();
  const atual = idSaneado(sessionIdAtual).toLowerCase();
  let apagados = 0;
  try {
    const pasta = raiz();
    const dir = fs.opendirSync(pasta);
    try {
      for (;;) {
        if (Date.now() > limite) break;
        const entrada = dir.readSync();
        if (!entrada) break;
        if (!entrada.isFile()) continue;
        const m = NOME_DE_SESSAO.exec(entrada.name);
        if (!m || m[1].toLowerCase() === atual) continue;
        try {
          const arquivo = path.join(pasta, entrada.name);
          if (agora - fs.statSync(arquivo).mtimeMs <= idade) continue;
          fs.unlinkSync(arquivo);
          apagados++;
        } catch (e) { /* sumiu no meio, EPERM, EBUSY: segue com o proximo */ }
      }
    } finally {
      dir.closeSync();
    }
  } catch (e) { /* pasta inexistente ou ilegivel: nada a limpar */ }
  return apagados;
}

/**
 * O estado tem dois tempos de vida, e todo campo que um script grava nele esta numa
 * destas duas listas - um teste le os scripts e reprova o campo que nao estiver. O
 * fecho do turno regrava o estado so com o que e da SESSAO, e campo fora da lista
 * morria calado a cada turno (rondas 1 e 2 do Passo 8b).
 *
 * CAMPOS_DA_SESSAO: o fecho os carrega como estao - os avisos de "uma vez por sessao"
 * e os registros. Os que o proprio fecho recalcula (turnosComTrabalho, gitAbertura,
 * arquivosTocados, contadoresSessao, avisouSaude, avisouAlarme, tokensDeContexto, handoffDaSessao) nao entram: sao
 * dele.
 * CAMPOS_DO_TURNO: morrem no fecho, de proposito.
 */
const CAMPOS_DA_SESSAO = ['avisouSemConfig', 'avisouTipoErrado', 'avisouApelido', 'gatilho3', 'abertoEm',
  'frente', 'avisouTabelaShell', 'decisoesDoDono', 'commitsFeitos', 'esperaAprender', 'auditoriaAvisou', 'avisouVolta',
  // Colheita lote 5, item 12 (D846): os arquivos grandes ja avisados no Read (aviso-leitura.js), uma vez por sessao.
  'leiturasAvisadas',
  // Item 7 do radar (D956): o historico do git lido uma vez por sessao e os arquivos quentes ja avisados (area-quente.js).
  'areaQuente', 'quentesAvisadas',
  // V3 (D846): a hora da abertura (abertura.js); a trava 5b compara com ela o toque de outra sessao (lib/toques.js).
  'inicioMs',
  // D875: a impressao do codigo em cada lancamento da prova (impressao-codigo.js); a prova e o commit vem em turnos
  // diferentes, entao vale a sessao inteira.
  'impressoesDaProva',
  // #98: o que a IA deixou em cada arquivo editado (lib/desfeito.js); o dono desfaz entre um turno e outro.
  'desfeito',
  // #105: os arquivos cujos testes de quem os usa o fecho ja cobrou (lib/consumidores.js).
  'quemUsaCobrado',
  // Plano 091 (#7): a ordem do init sai uma vez por sessao; sem isto, o fecho do turno a apagava e o compact repetia.
  'avisoDoInit',
  // Plano 091 (#6): o manual carregado vale a sessao inteira; sem isto, o portao do manual negava de novo a cada turno.
  'manualCarregado',
  // D1024: quantas vezes cada automacao ja tentou nesta sessao (lib/automatico.js), o teto que impede o laco.
  'automaticoTentativas',
  // D1024: as linhas que um processo solto deixou para o turno seguinte dizer (deixarDito); o estado e do projeto, nao de
  // uma sessao, e o fecho nao passa por ele.
  'linhas',
  // Plano 091 (#1): os arquivos com revisao aprovada (apurar-ronda.js); o portao do commit os deixa passar.
  'revisadosAprovados',
  // H6e1 (15.0): o sha-256 do conteudo que a revisao aprovada julgou, { caminho: hash }; o portao do commit cobra de
  // novo o arquivo que mudou depois.
  'revisadosHash',
  // D1018: a revisao do conjunto (conjunto.js), { caminho: hash julgado }; o fecho a cobra com 2+ aprovados.
  'conjuntoAprovado',
  // D1022 (#50): o conteudo cuja revisao do conjunto o fecho ja cobrou, { caminho: hash }; nao cobra de novo sem edicao.
  'conjuntoCobrado',
  // B2 (s369): os aprovados com revisao degradada, { caminho: motivo }; o fecho cobra a linha DEGRADADO.
  'revisoesDegradadas',
  // F2a (D828.3): os arquivos com a revisao fechada no teto, { caminho: blob no HEAD daquela hora } (apurar-ronda.js); o
  // portao do commit manda commita-los com a marca, sem perguntar.
  'revisadosNoTeto',
  // D1024: os arquivos que o commit negado mandou revisar (portao-commit.js) e os que ja tiveram a revisao fechada,
  // aprovada ou no teto (apurar-ronda.js); juntos dizem se a ordem de revisar foi cumprida (ordens.js).
  'revisaoPedida', 'revisoesFechadas',
  // #33 (0.100.2): a ordem do handoff no meio do turno (marcar-trabalho.js) ja saiu; a compactacao a rearma (abertura.js).
  'avisouMeioDoTurno',
  // Plano 091 T6: as ordens dadas e ainda nao cumpridas (lib/ordens.js); a skill que roda depois as cumpre.
  'ordensPendentes',
  // D569 (0.9.1): o aviso inteiro do cd corrigido ja saiu nesta sessao; os seguintes vao curtos.
  'avisouCdCorrigido',
  // T3b (D611): a oferta do radar sai 1 vez por sessao; sem isto, o fecho do turno apagava a marca e a oferta repetia.
  'ofereceuRadar',
  // Item 14 (D674): a marca da nota viva (mtime do plano e turnos); sem isto, o fecho a apagava e o aviso nunca saia.
  'notaViva',
  // D694 (T3 da escada): o pedido de escalada chega no fim do subagente e e cobrado num turno seguinte (lib/escalada.js).
  'escalada',
  // D914 (H12c): o arquivo que o subagente nao gravou chega no fim dele e e cobrado no fecho (lib/entrega-pedida.js).
  'entregaFaltando',
  // D794: a prova que o gancho do fecho rodou vale nos turnos seguintes ate a proxima edicao (portao-fecho.js); a que
  // passou do teto nao roda de novo na sessao. D1024: a que falhou no gancho e passou na mao, sem edicao no meio, para.
  'provaDoGancho', 'provaDoGanchoEstourou', 'provaDoGanchoFalhou', 'provaDoGanchoFoto',
  // D721 (A1-06): o aviso do padrao invalido em comandosBloqueados sai 1 vez por sessao (portao-destrutivo.js).
  'avisouBloqueadoInvalido',
  // #96: o mesmo aviso, do padrao invalido em conteudoBloqueado (portao-escopo.js).
  'avisouConteudoInvalido',
  // #100: o aviso do teste com o banco fora da maquina sai 1 vez por sessao, e o de que nao deu para ler, outra
  // (true ou 'fraco', lib/banco-de-fora.js).
  'avisouBancoDeFora',
  // #97: o que o fecho ja conferiu de formato e tipo, o que ja disse e a ferramenta que falhou (lib/formato-e-tipo.js).
  'formatoETipo',
  // D786 passo 3: a compactacao depois de um aviso de saude rearma so o gatilho de tamanho (abertura.js,
  // saude.avaliar).
  'saudeRearmada',
  // D786 passo 5: a ordem do compact cobrada no portao do Write/Edit ate ser cumprida, mesmo atravessando o turno.
  'ordemDoCompact',
  // A5b/leva 14 (luna r2): a marca do escopo ampliado vale ate a proxima mensagem do dono (o abrir-turno a zera), nao
  // ate o Stop. O Stop que o proprio sworn barra (gatilho do handoff, laco da prova) abre uma continuacao sem o dono, e
  // o fecho, que regrava o estado so com estes campos, a perdia ali - o apagar seguinte passou.
  'escopoAmpliadoNoTurno',
  // A5e (D793): a foto da abertura do turno (escopo e arquivos ja sujos), que o conferir-depois.js compara depois de
  // cada comando de shell; vale ate a proxima mensagem do dono, como a marca acima.
  'aberturaDoTurno',
  // H6a (D891): os recibos das rodadas de teste (recibo-da-prova.js), os 50 mais novos; o fecho confere neles o bloco
  // colado, e valem a sessao inteira.
  'recibos',
  // H6f (15.9): os arquivos de teste editados sem um vermelho que os cobre depois (lib/vermelho-antes.js); o teste e
  // o vermelho podem vir em turnos diferentes do pronto.
  'testesSemVermelho',
  // H6g (15.6): a saida verde que o H6a cortou, { vezes, bytes poupados } (recibo-da-prova.js); o custo da sessao a
  // grava no fim (lib/custo-da-sessao.js).
  'saidaCortada',
  // H15(b) (D923): o portao do advisor ja cobrou, ou achou a consulta, nesta sessao (portao-fecho.js); vale a sessao.
  'advisorVisto',
  // G4a (D928): as rotas do roteador.js ja dadas (ou cumpridas pela skill delas) nesta sessao; uma vez por sessao e tipo.
  'rotasDadas',
  // D945: o guia do modelo por tipo de subagente no modo auto (portao-juiz.js grava, abrir-subagente.js le); vale a
  // sessao, porque o despacho e a abertura do subagente podem cair em turnos diferentes. D946: em todo modo, com a
  // hora de cada guia (guiaQuando), que marca o tipo despachado em dois modelos ao mesmo tempo.
  'guiaDoSubagente', 'guiaQuando',
  // D1024: o portao de escopo calou o "rode o /sworn:init" na edicao que ia configurar o projeto (portao-escopo.js);
  // uma vez por sessao: se a marca morresse no fecho, a sessao de uma edicao por turno nunca ouviria o aviso.
  'esperouConfig'];
const CAMPOS_DO_TURNO = ['trabalhoReal', 'bloqueouNesteTurno', 'buscouNesteTurno', 'contadores', 'gravouHandoff',
  // D785 (2.1): a edicao de codigo do turno e a volta do laco da prova (portao-fecho.js).
  'arquivoDoHandoff', 'editouCodigo', 'lacoDaProva',
  // s369 (P1 do dono): o trabalho feito depois do handoff, e a ordem do handoff que o turno recebeu: do fecho, no estado
  // da continuacao que ela abre (portao-fecho.js, ramo `entrega`), ou no meio do turno (#33, marcar-trabalho.js).
  'trabalhoDepoisDoHandoff', 'handoffDoGatilho',
  // s369 (A6): quantas vezes o fecho barrou a parada com trabalho por fazer neste turno (teto TETO_DA_PARADA).
  'paradaSemDono',
  // D960: os avisos dados neste turno que ainda esperam a acao pedida (lib/acerto.js); o fecho conta os que sobram.
  'avisosEmAberto',
  // #87: a ultima chamada de ferramenta de cada agente e quantas vezes seguidas ela veio (lib/laco.js).
  'chamadasSeguidas'];

/** Os campos da sessao que este estado tem, para o fecho carregar adiante. */
function camposDaSessao(s) {
  const dados = {};
  for (const chave of CAMPOS_DA_SESSAO) if (s && s[chave] !== undefined) dados[chave] = s[chave];
  return dados;
}

/** D14: cada trava conta quantas vezes disparou. Contagem do turno vive na sessao. */
function incrementar(sessionId, chave) {
  const novo = alterar(sessionId, function (s) {
    s.contadores = s.contadores || {};
    s.contadores[chave] = (s.contadores[chave] || 0) + 1;
    return s;
  });
  return novo.contadores[chave];
}

/** O texto do arquivo: '' quando ele nao existe, null quando o disco nao deixa ler (tenta de novo por 100 ms). */
function lerTexto(arquivo) {
  for (let i = 0; ; i++) {
    try { return fs.readFileSync(arquivo, 'utf8'); } catch (e) {
      if (e.code === 'ENOENT') return '';
      if (i === 20) return null;
      dormir(5);
    }
  }
}

/**
 * Descarrega os contadores do turno no arquivo duravel do projeto.
 * So grava se .claude/sworn/ ja existir: projeto sem sworn nao e poluido.
 * Escrita atomica (D30): pelo gravarAtomico, como a da sessao. Preserva arquivo corrompido; o que o disco nao deixa
 * ler nao esta corrompido: fica como esta, e a conta deste turno se perde (P3.2).
 */
function descarregar(cwd, contadores) {
  if (!cwd || !contadores) return false;
  const pasta = path.join(cwd, '.claude', 'sworn');
  if (!fs.existsSync(pasta)) return false;
  // P3.2: devolve false, e nao lanca: quem chama e o fecho, e o resto dele nao pode cair por isto
  if (caminho.linkLevaParaFora(cwd, '.claude/sworn/contadores.json')) return false;
  // #65: ler, somar e gravar e uma descarga por vez por projeto. Sem a trava no prazo grava mesmo assim, como o alterar.
  // So solta a trava que este processo pos: a que nao veio no prazo e de outro, e fica.
  let trava = null;
  try { const t = caminhoTravaDoProjeto(cwd); if (travarEm(t)) trava = t; } catch (e) { trava = null; } // fail-open: a conta vale menos que o fecho
  try { return descarregarTravado(pasta, contadores); } finally { if (trava) soltarEm(trava); }
}

function descarregarTravado(pasta, contadores) {
  const arquivo = path.join(pasta, 'contadores.json');
  const bruto = lerTexto(arquivo);
  if (bruto === null) return false;
  let dados = {};
  try {
    const parsed = JSON.parse(texto.semBom(bruto));
    // JSON valido mas nao-objeto (numero, string, booleano, array, null) nao serve de
    // acumulador de contadores: cai no mesmo caminho de recuperacao do JSON invalido.
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('contadores.json nao e um objeto');
    }
    dados = parsed;
  } catch (e) {
    // Preservar arquivo corrompido com sufixo .corrompido antes de recomecar
    try { fs.renameSync(arquivo, arquivo + '.corrompido'); } catch (renameError) { /* nao conseguiu preservar, segue mesmo assim */ }
    dados = {};
  }
  for (const chave of Object.keys(contadores)) {
    dados[chave] = (Number.isFinite(dados[chave]) ? dados[chave] : 0) + contadores[chave];
  }
  gravarAtomico(arquivo, JSON.stringify(dados, null, 2) + '\n');
  return true;
}

module.exports = { caminhoSessao, caminhoTrava, caminhoTravaDoProjeto, travar, soltar, ler, gravar, gravarAtomico, alterar, limpar,
  limparVelhos,
  IDADE_LIMPEZA_MS, LIMITE_LIMPEZA_MS, CAMPOS_DA_SESSAO, CAMPOS_DO_TURNO, camposDaSessao, incrementar, descarregar };
