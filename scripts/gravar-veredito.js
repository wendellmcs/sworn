#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const util = require('node:util');
const io = require('./lib/io.js');
const caminho = require('./lib/caminho.js');
const estado = require('./lib/estado.js');
const config = require('./lib/config.js');
const glob = require('./lib/glob.js');
const texto = require('./lib/texto.js');
const veredito = require('./lib/veredito.js');
const refutador = require('./lib/refutador.js');
const divisao = require('./lib/dividir-veredito.js');

// 0.3.4, item 1 (D264, D287): o veredito do inspetor e gravado por hook, em vez de a mao.
// Dois pontos de entrada, porque o Claude Code entrega o relatorio do subagente por dois caminhos:
//   - SubagentStop: o relatorio e `last_assistant_message` (payload real medido no claude 2.1.258);
//   - PostToolUse de SubagentHandback: o relatorio e `tool_input.message` (formato da documentacao;
//     a partir da 2.1.271, no modo auto, o `last_assistant_message` traz so o texto de encerramento).
// NUNCA barra: sai sempre com 0 e nunca emite `decision` (no SubagentStop, `block` faria o inspetor
// continuar). NUNCA cala: o que nao foi gravado vira `systemMessage` com a causa. NUNCA sobrescreve.

const AGENTE = 'sworn:inspector';
// revisao/<id>/<n>/vereditos (formato novo) ou revisao/<n>/vereditos (formato da 0.3.0); D503 (E9): ou a 2a passada
// do pacote com referencia, <ronda>/invertida/vereditos.
const PASTA_DE_RONDA = /(?:^|\/)\.claude\/sworn\/revisao\/[^/]+(?:\/[^/]+)?(?:\/invertida)?\/vereditos$/i;

/** O nome do arquivo: a chave da lente. O titulo so vale quando as duas familias nao o dividem. */
// RV-02 (D422): a regra mora no veredito.js, que o apurar tambem usa para a chave de repeticao.
const chaveDaLente = veredito.chaveDaLente;

/** Tira o objeto JSON da mensagem: bloco de codigo, a mensagem inteira, ou do primeiro { ao ultimo }. */
function extrairJson(mensagem) {
  const candidatos = [];
  const cerca = /```[a-z]*\s*([\s\S]*?)```/gi;
  let m;
  while ((m = cerca.exec(mensagem)) !== null) candidatos.push(m[1]);
  candidatos.push(mensagem);
  const i = mensagem.indexOf('{');
  const f = mensagem.lastIndexOf('}');
  if (i !== -1 && f > i) candidatos.push(mensagem.slice(i, f + 1));
  for (const c of candidatos) {
    try {
      const obj = JSON.parse(c.trim());
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) return obj;
    } catch (e) { /* proximo candidato */ }
  }
  return null;
}

function ehArquivo(p) { try { return fs.statSync(p).isFile(); } catch (e) { return false; } }
function ehPasta(p) { try { return fs.statSync(p).isDirectory(); } catch (e) { return false; } }

/**
 * D287: a pasta vem do JSON do inspetor; so vale se for a `vereditos` de uma ronda de verdade.
 * F3-21: e de uma ronda DESTE projeto - dentro da raiz, e nao so com o nome certo e A.txt/B.txt ao lado.
 */
function pastaDaRonda(campo, raiz) {
  if (typeof campo !== 'string' || campo.trim() === '') {
    return { erro: 'o veredito nao traz o campo "vereditos" (a pasta da ronda que o briefing passou)' };
  }
  const abs = path.resolve(raiz, campo.trim());
  if (!PASTA_DE_RONDA.test(glob.normalizar(abs))) {
    return { erro: '"' + campo.trim() + '" nao e a pasta vereditos de uma ronda em .claude/sworn/revisao/' };
  }
  const dentro = glob.normalizar(path.relative(raiz, abs));
  if (dentro === '..' || dentro.startsWith('../') || path.isAbsolute(dentro)) {
    return { erro: '"' + campo.trim() + '" fica fora da pasta do projeto (' + raiz + '), entao nao e uma ronda deste projeto' };
  }
  // Pedido 12 (A3-05): a guarda acima e lexica; um link (ou junction) no caminho levaria o veredito para fora.
  if (!caminho.dentroPeloCaminhoReal(abs, raiz)) {
    return { erro: '"' + campo.trim() + '" passa por um link que leva para fora da pasta do projeto (' + raiz +
      '), entao nao gravo la' };
  }
  const ronda = path.dirname(abs);
  if (!ehArquivo(path.join(ronda, 'A.txt')) || !ehArquivo(path.join(ronda, 'B.txt'))) {
    return { erro: 'a pasta da ronda de "' + campo.trim() + '" nao tem A.txt e B.txt ao lado, entao nao parece uma ronda' };
  }
  if (!ehPasta(abs)) return { erro: 'a pasta vereditos da ronda "' + campo.trim() + '" nao existe' };
  // D503 (E9): a invertida/ so existe dentro de uma ronda com referencia; o R.txt diz que o pacote tem referencia, e
  // ai o veredito das duas passadas traz vsReferencia e lacunas.
  const naInvertida = path.basename(ronda).toLowerCase() === 'invertida';
  const daRonda = naInvertida ? path.dirname(ronda) : ronda;
  const comReferencia = ehArquivo(path.join(daRonda, 'R.txt'));
  // Plano 082 (p1-1): a 2a passada mora numa ronda numerada (revisao/<id>/<n>/invertida); "invertida" como ronda do
  // <id> (revisao/<id>/invertida) passava com R.txt no <id>, e o apurar so le rondas numeradas.
  const rondaNumerada = /^\d+$/.test(path.basename(daRonda));
  if (naInvertida && (!rondaNumerada || !comReferencia || !ehArquivo(path.join(daRonda, 'A.txt')) ||
      !ehArquivo(path.join(daRonda, 'B.txt')))) {
    return { erro: 'a pasta invertida de "' + campo.trim() + '" nao fica numa ronda com referencia (a pasta numerada ' +
      'da ronda, com A.txt, B.txt e R.txt), entao nao parece a 2a passada de uma ronda' };
  }
  // L3-s105-6: a ronda de conferencia depois do teto (o mapa.json dela traz `conferencia`) recebe a resposta da
  // conferencia, nao o veredito de lentes. fail-closed: mapa ilegivel = ronda comum, e a resposta de conferencia e recusada
  let mapa = null;
  try { mapa = JSON.parse(texto.semBom(fs.readFileSync(path.join(daRonda, 'mapa.json'), 'utf8'))); } catch (e) { mapa = null; }
  if (!mapa || typeof mapa !== 'object') mapa = {};
  const conferencia = !naInvertida && !!mapa.conferencia && typeof mapa.conferencia === 'object';
  return { pasta: abs, comReferencia: comReferencia, conferencia: conferencia, ronda: daRonda, mapa: mapa };
}

/**
 * D972: as lentes por que a resposta unica responde. Na ronda 1, as da faixa (ou as da completa, no mapa.json). Da
 * ronda 2 em diante, as que votaram na anterior: toda lente que achou erro confere o proprio conserto.
 */
function lentesDaRonda(onde) {
  const n = Number(path.basename(onde.ronda));
  if (n > 1) {
    try {
      const antes = fs.readdirSync(path.join(path.dirname(onde.ronda), String(n - 1), 'vereditos'))
        .filter(function (a) { return /\.json$/i.test(a); })
        .map(function (a) { return chaveDaLente(a.slice(0, -5)); }).filter(Boolean);
      if (antes.length) return antes;
    } catch (e) {
      // sem a ronda anterior, vale a lista da propria faixa; a que existe e nao se le nao passa calada (vira o aviso)
      if (!e || (e.code !== 'ENOENT' && e.code !== 'ENOTDIR')) throw e;
    }
  }
  return veredito.lentesDaFaixa(onde.mapa.faixa) ||
    (Array.isArray(onde.mapa.lentes) ? onde.mapa.lentes.map(chaveDaLente).filter(Boolean) : []);
}

/** O que fazer quando o hook nao gravou: o arquivo (ou o molde dele), como manda a skill revisar, Passo 2. */
function comoGravar(lente, destino) {
  const chave = lente ? chaveDaLente(lente) : null;
  const arquivo = (chave || '<lente>') + '.json';
  return 'Grave esta lente a mao: salve o JSON do inspetor como ' +
    (destino ? path.join(destino, arquivo) : '<pasta vereditos da ronda>/' + arquivo) + ' (skill revisar, Passo 2).';
}

function aviso(causa, lente, destino) {
  return 'sworn: nao gravei o veredito' + (lente ? ' da lente ' + lente : '') + ': ' + causa + '. ' + comoGravar(lente, destino);
}

/** F3-08: ja existe um veredito diferente na pasta: nao e caso de "gravar a mao", e de conferir qual dos dois vale. */
function avisoOutroConteudo(lente, arquivo) {
  return 'sworn: nao gravei o veredito da lente ' + lente + ': ja existe ' + lente + '.json com outro conteudo; nao sobrescrevi. ' +
    'Compare os dois (o arquivo e o JSON do inspetor) e apague o errado antes de gravar de novo: ' + arquivo + '.';
}

/** A resposta sem o campo da pasta (`vereditos` do inspetor, `refutacoes` do refutador), para comparar o conteudo. */
function semPasta(vd, campo) {
  const copia = Object.assign({}, vd);
  delete copia[campo || 'vereditos'];
  return copia;
}

/**
 * Grava o veredito e devolve o aviso (texto), ou null quando gravou ou quando ja estava gravado igual.
 * F3-07: com `gravado` (objeto), o null vem com { lente, arquivo } preenchidos: o veredito esta no disco.
 */
function avisoDaGravacao(mensagem, raiz, gravado) {
  if (typeof mensagem !== 'string' || mensagem.trim() === '') return aviso('a resposta do inspetor veio vazia');
  const vd = extrairJson(mensagem);
  if (!vd) return aviso('nao achei o JSON do veredito na resposta do inspetor');
  // L3-s105-6: a resposta da conferencia ({ lente, conferencia: [...] }) nao tem melhor nem achados; quem confere cada
  // resposta e o apurar-ronda.js, que recusa a conferencia incompleta
  const daConferencia = Array.isArray(vd.conferencia);
  // a lista vazia nao confere nada: recusa aqui, com o motivo, em vez de gravar e o apurar-ronda.js recusar depois
  // (fail-closed)
  const grupo = divisao.grupoDe(vd.lente);
  if (daConferencia && !vd.conferencia.length) {
    if (grupo) return avisoDoGrupo('a lista "conferencia" veio vazia');
    return aviso('a lista "conferencia" veio vazia: responda cada id da conferencia', typeof vd.lente === 'string' ? vd.lente : null);
  }
  // D972: na resposta de um grupo, aqui so o topo (melhor, achados em lista); cada achado se confere na lente dele
  const aConferir = grupo && Array.isArray(vd.achados) ? Object.assign({}, vd, { achados: [] }) : vd;
  const erros = daConferencia ? [] : veredito.errosDoVeredito(aConferir);
  if (erros.length && grupo) return avisoDoGrupo('veredito invalido (' + erros.join('; ') + ')');
  if (erros.length) return aviso('veredito invalido (' + erros.join('; ') + ')', typeof vd.lente === 'string' ? vd.lente : null);
  const lente = grupo || chaveDaLente(vd.lente);
  if (!lente) return aviso('lente desconhecida: "' + String(vd.lente).slice(0, 60) + '"');
  const onde = pastaDaRonda(vd.vereditos, raiz);
  if (onde.erro) return grupo ? avisoDoGrupo(onde.erro) : aviso(onde.erro, lente);
  if (daConferencia !== onde.conferencia) {
    const ronda = String(vd.vereditos).slice(0, 120);
    // a resposta e do tipo errado para a ronda: gravar a mao a mesma resposta contornaria a recusa, entao o passo e
    // chamar a lente de novo com o briefing desta ronda
    return 'sworn: nao gravei o veredito da lente ' + lente + ': ' + (daConferencia
      ? 'a resposta traz a lista "conferencia", e a ronda de "' + ronda + '" nao e de conferencia'
      : 'a ronda de "' + ronda + '" e de conferencia, e a resposta nao traz a lista "conferencia"') +
      '. Chame a lente de novo com o briefing desta ronda; nao grave esta resposta a mao.';
  }
  let partes = [{ lente: lente, vd: vd }];
  if (grupo && daConferencia) {
    const dividida = divisao.dividirConferencia(vd, onde.mapa.conferencia.abertos);
    if (dividida.erro) return avisoDoGrupo(dividida.erro);
    partes = dividida.partes;
  } else if (grupo) {
    const lentes = divisao.lentesDoGrupo(grupo, lentesDaRonda(onde));
    if (!lentes.length) {
      return avisoDoGrupo('o mapa.json da ronda nao diz por quais lentes "' + grupo + '" responde (ronda preparada por ' +
        'uma versao antiga?); prepare a ronda de novo (Passo 1 do /sworn:review)');
    }
    partes = divisao.dividir(vd, lentes);
  }
  // cada lente grava por si: a invalida avisa, e as outras ficam no disco
  const avisar = grupo ? avisoDaParte : aviso;
  const avisos = [];
  const gravadas = [];
  for (const parte of partes) {
    const daParte = {};
    const problemas = daConferencia ? [] : veredito.errosDoVeredito(parte.vd, { comReferencia: onde.comReferencia });
    const recado = problemas.length
      ? avisar('veredito invalido (' + problemas.join('; ') + ')', parte.lente, onde.pasta)
      : gravarUma(parte.vd, parte.lente, onde, daParte, avisar);
    if (recado) avisos.push(recado); else gravadas.push(daParte);
  }
  if (avisos.length) {
    return avisos.join('\n') + (gravadas.length ? '\nsworn: as outras lentes desta resposta ja estao gravadas (' +
      gravadas.map(function (g) { return g.lente; }).join(', ') + ').' : '');
  }
  if (gravado) { gravado.lente = lente; gravado.arquivo = grupo ? onde.pasta : gravadas[0].arquivo; }
  return null;
}

/** D972: uma lente da resposta de um grupo que nao se gravou. O arquivo dela leva so a parte dela, e nao a resposta inteira. */
function avisoDaParte(causa, lente, destino) {
  return 'sworn: nao gravei o veredito da lente ' + lente + ': ' + causa + '. Grave so a parte desta lente a mao: em ' +
    path.join(destino, lente + '.json') + ', o topo da resposta com "lente": "' + lente + '" e, em "achados", "lacunas" ou ' +
    '"conferencia", so os itens dela, com o item recusado, se houver, corrigido (skill revisar, Passo 2).';
}

/** D972: a resposta de um grupo que nao se divide. Gravar a mao nao resolve: falta saber de qual lente e o que. */
function avisoDoGrupo(causa) {
  return 'sworn: nao gravei o veredito: ' + causa + '. Chame o inspetor de novo com o briefing da ronda.';
}

/** Grava o veredito de uma lente. O aviso, ou null quando gravou (ou ja estava igual), com `gravado` preenchido.
 *  `avisar` = aviso, ou avisoDaParte quando a lente veio na resposta de um grupo. */
function gravarUma(vd, lente, onde, gravado, avisar) {
  const arquivo = path.join(onde.pasta, lente + '.json');
  try {
    // wx: nunca por cima de arquivo que ja esta la, nem se dois inspetores chegarem juntos.
    fs.writeFileSync(arquivo, JSON.stringify(vd, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
    gravado.lente = lente;
    gravado.arquivo = arquivo;
    return null;
  } catch (e) {
    if (!e || e.code !== 'EEXIST') return avisar('erro ao escrever ' + arquivo + ' (' + texto.causaDoErro(e) + ')', lente, onde.pasta);
  }
  let atual;
  try { atual = JSON.parse(texto.semBom(fs.readFileSync(arquivo, 'utf8'))); } catch (e) {
    return avisar('ja existe ' + lente + '.json e nao consegui le-lo (' + texto.causaDoErro(e) + '); nao sobrescrevi', lente, onde.pasta);
  }
  if (util.isDeepStrictEqual(semPasta(atual), semPasta(vd))) {
    gravado.lente = lente;
    gravado.arquivo = arquivo;
    return null;
  }
  return avisoOutroConteudo(lente, arquivo);
}

/**
 * H6e2 (D898): a pasta refutacoes/ vem do JSON do refutador; so vale a da base de um arquivo deste projeto (dentro da
 * raiz, sem link para fora) cuja ronda do achado existe (a pasta numerada com A.txt e B.txt). Cria a pasta na 1a resposta.
 */
function pastaDasRefutacoes(r, raiz) {
  const campo = r.refutacoes.trim();
  const abs = path.resolve(raiz, campo);
  if (!refutador.PASTA.test(glob.normalizar(abs))) {
    return { erro: '"' + campo + '" nao e a pasta refutacoes de uma base em .claude/sworn/revisao/' };
  }
  const dentro = glob.normalizar(path.relative(raiz, abs));
  if (dentro === '..' || dentro.startsWith('../') || path.isAbsolute(dentro)) {
    return { erro: '"' + campo + '" fica fora da pasta do projeto (' + raiz + '), entao nao e uma revisao deste projeto' };
  }
  const base = path.dirname(abs);
  if (!caminho.dentroPeloCaminhoReal(base, raiz)) {
    return { erro: '"' + campo + '" passa por um link que leva para fora da pasta do projeto (' + raiz + '), entao nao gravo la' };
  }
  const ronda = path.join(base, String(r.ronda));
  if (!ehArquivo(path.join(ronda, 'A.txt')) || !ehArquivo(path.join(ronda, 'B.txt'))) {
    return { erro: 'a base de "' + campo + '" nao tem a ronda ' + r.ronda + ' (a pasta com A.txt e B.txt) do achado' };
  }
  try { fs.mkdirSync(abs); } catch (e) {
    if (!e || e.code !== 'EEXIST') return { erro: 'nao consegui criar ' + abs + ' (' + texto.causaDoErro(e) + ')' };
  }
  if (!ehPasta(abs) || !caminho.dentroPeloCaminhoReal(abs, raiz)) {
    return { erro: '"' + campo + '" nao e uma pasta dentro do projeto (' + raiz + '), entao nao gravo la' };
  }
  return { pasta: abs };
}

function avisoDoRefutador(causa) {
  return 'sworn: nao gravei a resposta do refutador: ' + causa + '. Sem ela, o apurar-ronda.js nao aceita a ' +
    'refutacao desse P0/P1: despache o sworn:refuter de novo com o achado (skill review, Passo 3).';
}

/** Grava a resposta do refutador e devolve o aviso (texto), ou null quando gravou ou ja estava gravada igual. */
function avisoDaRefutacao(mensagem, raiz, gravado) {
  if (typeof mensagem !== 'string' || mensagem.trim() === '') return avisoDoRefutador('a resposta veio vazia');
  const r = extrairJson(mensagem);
  if (!r) return avisoDoRefutador('nao achei o JSON na resposta');
  const erros = refutador.errosDaResposta(r);
  if (erros.length) return avisoDoRefutador('resposta fora da forma (' + erros.join('; ') + ')');
  const onde = pastaDasRefutacoes(r, raiz);
  if (onde.erro) return avisoDoRefutador(onde.erro);
  const nome = refutador.nomeDoArquivo(r);
  const arquivo = path.join(onde.pasta, nome);
  try {
    fs.writeFileSync(arquivo, JSON.stringify(r, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
    if (gravado) { gravado.refutador = true; gravado.arquivo = arquivo; }
    return null;
  } catch (e) {
    if (!e || e.code !== 'EEXIST') return avisoDoRefutador('erro ao escrever ' + arquivo + ' (' + texto.causaDoErro(e) + ')');
  }
  let atual;
  try { atual = JSON.parse(texto.semBom(fs.readFileSync(arquivo, 'utf8'))); } catch (e) {
    return 'sworn: nao gravei a resposta do refutador: ja existe ' + arquivo + ' e nao consegui le-lo (' +
      texto.causaDoErro(e) + '); nao sobrescrevi. Mova esse arquivo para fora da base e despache o sworn:refuter de ' +
      'novo com o achado.';
  }
  // a pasta pode vir escrita de outro jeito (relativa, absoluta, com \) na 2a entrega: o que conta e a resposta
  if (util.isDeepStrictEqual(semPasta(atual, 'refutacoes'), semPasta(r, 'refutacoes'))) {
    if (gravado) { gravado.refutador = true; gravado.arquivo = arquivo; }
    return null;
  }
  return 'sworn: nao gravei a resposta do refutador: ja existe ' + arquivo + ' com outro conteudo; nao sobrescrevi. ' +
    'Compare as duas e mova a errada para fora da base antes de despachar o sworn:refuter de novo.';
}

/** Marca por inspetor, fora do estado da sessao (que tem lista fechada de campos) e fora de vereditos/. */
function marcaDoInspetor(e) {
  if (typeof e.agent_id !== 'string' || e.agent_id === '') return null;
  const limpo = function (s) { return String(s).replace(/[^a-zA-Z0-9_-]/g, '-'); };
  const base = estado.caminhoSessao(e.session_id);
  return path.join(path.dirname(base), path.basename(base, '.json') + '.veredito-' + limpo(e.agent_id) + '.marca');
}

// Aviso de quando a marca do handback nao se grava: sem ela o SubagentStop nao sabe que o handback ja avisou.
// Pedido 12 (A3-04): quem le e o usuario, sem "marca" nem "subagente", e com o que fazer com a repeticao.
function marcaFalhou(quem) {
  return 'Este aviso pode se repetir quando o ' + quem + ' terminar (nao consegui guardar que ja avisei): ' +
    'a repeticao e o mesmo aviso, ignore-a.';
}

/** A lente do JSON da resposta, para o aviso de excecao; null quando a resposta nao se le. Nunca lanca. */
function lenteDaResposta(e) {
  try {
    const mensagem = texto.mensagemDoSubagente(e);
    const vd = typeof mensagem === 'string' ? extrairJson(mensagem) : null;
    return vd && typeof vd.lente === 'string' && vd.lente.trim() ? vd.lente.trim().slice(0, 60) : null;
  } catch (x) { return null; }
}

function tratar(e) {
  const doRefutador = e.agent_type === refutador.AGENTE;
  if (e.agent_type !== AGENTE && !doRefutador) return null;
  if (e.hook_event_name !== 'SubagentStop' && e.hook_event_name !== 'PostToolUse') return null;
  // A2-16: a mesma forma estrita do texto.mensagemDoSubagente (o matcher do hooks.json ja garante o nome).
  if (e.hook_event_name === 'PostToolUse' && e.tool_name !== 'SubagentHandback') return null;
  const mensagem = texto.mensagemDoSubagente(e);

  const marca = marcaDoInspetor(e);
  // O handback vem antes do SubagentStop e ja tratou este inspetor (gravou, ou avisou): o
  // `last_assistant_message` desse caminho e so texto de encerramento, e avisar de novo seria ruido.
  if (e.hook_event_name === 'SubagentStop' && marca && fs.existsSync(marca)) return null;

  const raiz = config.raizDoProjeto(typeof e.cwd === 'string' && e.cwd ? e.cwd : process.cwd());
  const gravado = {};
  const resultado = (doRefutador ? avisoDaRefutacao : avisoDaGravacao)(mensagem, raiz, gravado);

  if (e.hook_event_name === 'PostToolUse' && marca) {
    try { fs.mkdirSync(path.dirname(marca), { recursive: true }); fs.writeFileSync(marca, '1', 'utf8'); } catch (x) {
      // so perde o silencio: o SubagentStop vai ler de novo. Se ha aviso, diz que ele pode vir duas vezes.
      if (resultado) return resultado + ' ' + marcaFalhou(doRefutador ? 'refutador' : 'inspetor');
      // F3-07 (D335): o handback GRAVOU e a marca nao se gravou: o SubagentStop vai ler o texto de
      // encerramento, nao achar JSON e avisar "nao achei o JSON". Diz agora, sem ler transcricao, que esse
      // aviso pode ser ignorado.
      if (gravado.refutador) {
        return 'sworn: gravei a resposta do refutador em ' + glob.normalizar(path.relative(raiz, gravado.arquivo)) +
          '. Se, quando o refutador terminar, vier o aviso de que nao achou o JSON na resposta, ignore esse aviso: a ' +
          'resposta ja esta gravada (nao consegui guardar que este refutador ja foi tratado).';
      }
      if (gravado.lente) {
        return 'sworn: gravei o veredito da lente ' + gravado.lente + ' em ' +
          glob.normalizar(path.relative(raiz, gravado.arquivo)) + '. Se, quando o inspetor terminar, vier o ' +
          'aviso de que nao achou o JSON do veredito, ignore esse aviso: o veredito ja esta gravado (nao consegui ' +
          'guardar que este inspetor ja foi tratado).';
      }
    }
  }
  return resultado;
}

io.blindar(function () {
  io.lerEntrada(function (e) {
    let resultado;
    try { resultado = tratar(e); } catch (erro) {
      // o refutador nao tem lente nem "grave a mao": o passo e despachar o sworn:refuter de novo
      if (e && e.agent_type === refutador.AGENTE) {
        resultado = avisoDoRefutador('erro inesperado (' + texto.causaDoErro(erro) + ')');
      } else {
        const lente = lenteDaResposta(e);
        resultado = divisao.grupoDe(lente) ? avisoDoGrupo('erro inesperado (' + texto.causaDoErro(erro) + ')') : 'sworn: nao consegui gravar o veredito ' +
          (lente ? 'da lente ' + lente : '(nao soube qual lente: a resposta do inspetor nao trazia um JSON legivel)') +
          ' - erro inesperado (' + (erro && erro.message) + '). ' + comoGravar(lente, null);
      }
    }
    if (resultado) process.stderr.write(resultado + '\n');
    // A4 (s369): no handback (PostToolUse) o aviso vai tambem ao modelo, que orquestra a revisao - so na tela do dono,
    // o veredito recusado so aparecia quando alguem contava os arquivos. O SubagentStop nao leva contexto ao modelo.
    const aoModelo = resultado && e && e.hook_event_name === 'PostToolUse'
      ? { hookEventName: 'PostToolUse', additionalContext: resultado } : undefined;
    io.permitir(resultado ? Object.assign({ systemMessage: resultado }, aoModelo ? { hookSpecificOutput: aoModelo } : {})
      : undefined);
  });
});
