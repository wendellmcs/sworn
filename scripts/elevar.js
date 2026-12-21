#!/usr/bin/env node
'use strict';
// O instrumento do /sworn:elevate (D1013): mede cada eixo do projeto do mesmo jeito na partida, em cada etapa e na
// chegada, e escreve o placar. Generico: os eixos sao comandos do projeto, num arquivo JSON.
//   node elevar.js --gravar partida|etapa|chegada [--pasta <dir>] [--eixos <arquivo>] [--refazer]
//   node elevar.js --placar [--pasta <dir>]
// A pasta padrao e a revisao mais recente em .sworn/elevar/ (o nome e a data, AAAA-MM-DD); os eixos padrao,
// <pasta>/eixos.json, uma lista de { nome, comando, sentido: "maior"|"menor", guarda?: true, piora?: <% aceito>,
// repeticoes?: N, prazo?: <segundos> }. O valor de um eixo e o ultimo numero que o comando imprime (mediana das
// repeticoes); o comando roda no shell do sistema, na raiz do projeto (a pasta atual).
// Grava <pasta>/medidas.json e, no --placar, <pasta>/placar.md. A partida nao se regrava sem --refazer (a refeita
// zera etapas e chegada e guarda a conta velha em "refeitas"), nem a chegada (a velha fica em "chegadasRefeitas");
// a etapa e a chegada medem os eixos que a partida mediu, com o mesmo comando, e a guarda e julgada pelo limite
// gravado na partida.
// Saida 0: gravado. Saida 3: gravado, mas um eixo de guarda piorou alem do limite. Saida 2: uso errado, comando
// destrutivo, eixo que falhou, estourou o prazo ou nao imprimiu numero (nada se grava).
const fs = require('node:fs');
const path = require('node:path');
const destrutivo = require('./lib/destrutivo.js');
const config = require('./lib/config.js');
const git = require('./lib/git.js');
const jsonio = require('./lib/jsonio.js');
const { ehObjeto } = require('./lib/texto.js');
const { rodar } = require('./lib/prova-no-fecho.js');

const PRAZO_PADRAO_S = 600;
const MAX_REPETICOES = 50;
const MOMENTOS = ['partida', 'etapa', 'chegada'];
const DIA = /^\d{4}-\d{2}-\d{2}$/;

class ErroDeUso extends Error {}

const AMBIGUO = /^-?[1-9]\d{0,2}[.,]\d{3}$/;

/** O texto do ultimo numero da saida, como veio, ou null. Cores do terminal fora; o hifen so e sinal fora de palavra. */
function ultimoToken(texto) {
  // eslint-disable-next-line no-control-regex
  const limpo = String(texto == null ? '' : texto).replace(/\u001b\[[0-9;]*m/g, '');
  const achados = limpo.match(/(?:(?<![\w.,])-)?\d+(?:[.,]\d+)*(?:[eE][+-]?\d+)?/g);
  return achados ? achados[achados.length - 1] : null;
}

/** O ultimo numero da saida quando ele e ambiguo (milhar ou decimal?), como veio; senao null. */
function numeroAmbiguo(texto) {
  const s = ultimoToken(texto);
  return s !== null && AMBIGUO.test(s) ? s : null;
}

function falhar(msg) { throw new ErroDeUso(msg); }

/**
 * O ultimo numero do texto, ou null. Cores do terminal fora; o hifen so e sinal fora de palavra ("lote-3" e 3);
 * expoente vale ("1e5"); com ponto e virgula juntos, o ultimo separador e o decimal e o outro, o de milhar
 * ("1.234,56" e "1,234.56"); com um separador so, ele e o decimal ("12,5"). Menos quando o separador so, ponto ou
 * virgula, tem exatamente 3 algarismos depois de 1 a 3 que nao comecam em 0 ("1,500", "1.234"): mil e quinhentos em
 * ingles, um e meio em portugues. Ai nao ha palpite certo: devolve null, e numeroAmbiguo diz qual foi.
 */
function ultimoNumero(texto) {
  let s = ultimoToken(texto);
  if (s === null || AMBIGUO.test(s)) return null;
  const ultimoSep = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
  if (ultimoSep !== -1) {
    const dec = s[ultimoSep];
    const milhar = dec === '.' ? ',' : '.';
    const antes = s.slice(0, ultimoSep).split(milhar).join('');
    // o separador do decimal repetido antes dele ("1.234.567") e de milhar
    s = antes.indexOf(dec) !== -1 ? (antes + s.slice(ultimoSep)).split(dec).join('') : antes + '.' + s.slice(ultimoSep + 1);
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function mediana(lista) {
  const v = lista.slice().sort(function (a, b) { return a - b; });
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/** Quantas vezes melhor, conforme o sentido, cortado para baixo em 2 casas; null quando a conta nao existe. */
function ganho(partida, atual, sentido) {
  const num = sentido === 'menor' ? partida : atual;
  const den = sentido === 'menor' ? atual : partida;
  if (den === 0 || !Number.isFinite(num / den)) return null;
  // o epsilon segura o 28,999... do ponto flutuante sem arredondar para cima um ganho de verdade
  return Math.floor(num / den * 100 + 1e-9) / 100;
}

/** Quanto piorou, em %, conforme o sentido (melhora sai negativa); null com a partida em zero. */
function piora(partida, atual, sentido) {
  if (partida === 0) return null;
  const delta = sentido === 'menor' ? atual - partida : partida - atual;
  return Math.round(delta / Math.abs(partida) * 10000) / 100;
}

function ehNumero(v) { return typeof v === 'number' && Number.isFinite(v); }

/** Os defeitos do arquivo de eixos, um texto por defeito; [] quando serve. */
function validarEixos(lista) {
  if (!Array.isArray(lista) || lista.length === 0) return ['os eixos tem de ser uma lista com pelo menos um eixo'];
  const erros = [];
  const vistos = new Set();
  lista.forEach(function (e, i) {
    const qual = e && typeof e.nome === 'string' && e.nome.trim() ? '"' + e.nome + '"' : 'o ' + (i + 1) + 'o';
    if (!e || typeof e !== 'object') { erros.push('o eixo ' + (i + 1) + ' nao e um objeto'); return; }
    if (typeof e.nome !== 'string' || !e.nome.trim()) erros.push('o eixo ' + (i + 1) + ' nao tem nome');
    else if (/[|\r\n]/.test(e.nome)) erros.push('eixo ' + qual + ': o nome nao leva | nem quebra de linha');
    else if (vistos.has(e.nome)) erros.push('eixo ' + qual + ' repetido');
    else vistos.add(e.nome);
    if (typeof e.comando !== 'string' || !e.comando.trim()) erros.push('eixo ' + qual + ': falta o comando');
    if (e.sentido !== 'maior' && e.sentido !== 'menor') erros.push('eixo ' + qual + ': o sentido e "maior" ou "menor"');
    if (e.guarda !== undefined && typeof e.guarda !== 'boolean') erros.push('eixo ' + qual + ': guarda e true ou false');
    if (e.guarda === true && !(ehNumero(e.piora) && e.piora >= 0)) {
      erros.push('eixo ' + qual + ': a guarda diz quanto pode piorar (piora, em %, 0 ou mais)');
    }
    if (e.repeticoes !== undefined && !(Number.isInteger(e.repeticoes) && e.repeticoes >= 1 && e.repeticoes <= MAX_REPETICOES)) {
      erros.push('eixo ' + qual + ': repeticoes e um inteiro de 1 a ' + MAX_REPETICOES);
    }
    if (e.prazo !== undefined && !(ehNumero(e.prazo) && e.prazo > 0)) erros.push('eixo ' + qual + ': prazo e em segundos, mais que 0');
  });
  if (erros.length) return erros;
  // a licao da revisao 10x do sworn (D1012): sem guarda, o custo subiu sem ninguem barrar; so guarda, nada a ganhar
  if (!lista.some(function (e) { return e.guarda === true; })) erros.push('falta um eixo de guarda (guarda: true), como custo ou tempo');
  if (!lista.some(function (e) { return e.guarda !== true; })) erros.push('falta um eixo de valor (sem guarda), o que a revisao quer melhorar');
  return erros;
}

function argumentos(args) {
  const o = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--refazer' || a === '--placar') { o[a.slice(2)] = true; continue; }
    if (!/^--(gravar|pasta|eixos)$/.test(a) || args[i + 1] === undefined) falhar('argumento desconhecido ou sem valor: ' + a);
    o[a.slice(2)] = args[++i];
  }
  if (o.gravar !== undefined && !MOMENTOS.includes(o.gravar)) falhar('--gravar e partida, etapa ou chegada');
  if (Boolean(o.gravar) === Boolean(o.placar)) falhar('diga uma acao: --gravar partida|etapa|chegada ou --placar');
  if (o.refazer && o.gravar === 'etapa') falhar('--refazer so vale com --gravar partida ou chegada');
  return o;
}

function hoje() { return new Date().toISOString().slice(0, 10); }

/** A pasta da revisao: a pedida, ou a mais recente de .sworn/elevar/, ou a de hoje (que ainda nao existe). */
function pastaDaRevisao(raiz, pedida) {
  if (pedida) return path.resolve(raiz, pedida);
  const base = path.join(raiz, '.sworn', 'elevar');
  const dias = fs.existsSync(base)
    ? fs.readdirSync(base).filter(function (n) { return DIA.test(n) && fs.statSync(path.join(base, n)).isDirectory(); }).sort()
    : [];
  return path.join(base, dias.length ? dias[dias.length - 1] : hoje());
}

/** O JSON do arquivo; undefined quando ele nao existe; ilegivel ou quebrado, falha dizendo qual e por que. */
function lerDados(arquivo, oQue) {
  const r = jsonio.ler(arquivo);
  if (r.ausente) return undefined;
  if (r.erro) return falhar(oQue + ' nao se leu como JSON (' + arquivo + '): ' + r.erro.message);
  return r.valor;
}

function ehMedida(m) { return ehObjeto(m) && ehObjeto(m.valores); }

/** O medidas.json da pasta, com a forma conferida; undefined quando ele ainda nao existe. */
function lerMedidas(arquivo) {
  const m = lerDados(arquivo, 'medidas.json');
  if (m === undefined) return undefined;
  const forma = ehObjeto(m) && Array.isArray(m.etapas) && m.etapas.every(ehMedida) &&
    (m.partida === undefined || (ehMedida(m.partida) && Array.isArray(m.partida.eixos) && validarEixos(m.partida.eixos).length === 0 &&
      m.partida.eixos.every(function (e) { return ehObjeto(m.partida.valores[e.nome]); }))) &&
    (m.chegada === undefined || ehMedida(m.chegada));
  if (!forma) falhar('medidas.json fora da forma que o elevar grava (' + arquivo + '); grave a partida de novo numa pasta limpa');
  return m;
}

function gravarJson(arquivo, dados) {
  const tmp = arquivo + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(dados, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, arquivo);
}

function commitAtual(raiz) {
  const r = git.rodar(raiz, ['rev-parse', 'HEAD']);
  return git.ok(r) ? r.stdout.trim() : null;
}

/** Roda um eixo (com as repeticoes) e devolve { valor, amostras }; falha com o motivo e o nome do eixo. */
function medirEixo(e, raiz) {
  const amostras = [];
  const vezes = e.repeticoes || 1;
  const prazoMs = Math.round((e.prazo || PRAZO_PADRAO_S) * 1000);
  for (let i = 0; i < vezes; i++) {
    const r = rodar(e.comando, raiz, prazoMs);
    if (r.estourou) falhar('eixo "' + e.nome + '": o prazo de ' + (prazoMs / 1000) + ' s estourou');
    // o codigo de saida decide, nao o texto: um eixo que imprime "3 failed" e uma medida, nao uma falha
    if (r.codigo !== 0) falhar('eixo "' + e.nome + '": o comando saiu com ' + r.codigo + '\n' + r.cauda);
    const duvida = numeroAmbiguo(r.cauda);
    if (duvida !== null) {
      falhar('eixo "' + e.nome + '": numero ambiguo "' + duvida + '" (milhar ou decimal?): imprima sem separador de milhar, ou com outra quantidade de casas decimais');
    }
    const n = ultimoNumero(r.cauda);
    if (n === null) falhar('eixo "' + e.nome + '": o comando nao imprimiu numero\n' + r.cauda);
    amostras.push(n);
  }
  return { valor: mediana(amostras), amostras: amostras };
}

function guardasEstouradas(eixos, partida, valores) {
  return eixos.filter(function (e) {
    if (e.guarda !== true) return false;
    const p = piora(partida.valores[e.nome].valor, valores[e.nome].valor, e.sentido);
    return p !== null && p > e.piora;
  });
}

function gravar(o, raiz, pasta) {
  const arquivoMedidas = path.join(pasta, 'medidas.json');
  const medidas = lerMedidas(arquivoMedidas) || { versao: 1, etapas: [] };
  if (o.gravar === 'partida' && medidas.partida && !o.refazer) {
    falhar('a partida ja esta gravada em ' + arquivoMedidas + '; para medir de novo, --refazer');
  }
  if (o.gravar !== 'partida' && !medidas.partida) falhar('grave a partida antes: --gravar partida');
  if (o.gravar === 'chegada' && medidas.chegada && !o.refazer) {
    falhar('a chegada ja esta gravada em ' + arquivoMedidas + '; para medir de novo, --refazer');
  }
  const eixos = lerDados(o.eixos ? path.resolve(raiz, o.eixos) : path.join(pasta, 'eixos.json'), 'o arquivo de eixos');
  if (eixos === undefined) falhar('sem arquivo de eixos: ' + (o.eixos || path.join(pasta, 'eixos.json')));
  const erros = validarEixos(eixos);
  if (erros.length) falhar('eixos com defeito:\n  ' + erros.join('\n  '));
  if (o.gravar !== 'partida') {
    // a chegada mede o que a partida mediu: eixo novo ou comando trocado nao compara com nada
    medidas.partida.eixos.forEach(function (p) {
      const agora = eixos.find(function (e) { return e.nome === p.nome; });
      if (!agora) falhar('eixo "' + p.nome + '" da partida sumiu do arquivo de eixos');
      if (agora.comando !== p.comando || agora.sentido !== p.sentido) {
        falhar('eixo "' + p.nome + '" mudou de comando ou de sentido desde a partida; regrave a partida com --refazer');
      }
    });
    eixos.forEach(function (e) {
      if (!medidas.partida.valores[e.nome]) falhar('eixo "' + e.nome + '" nao esta na partida; regrave a partida com --refazer');
    });
  }
  // o comando do eixo roda fora do portao do shell do sworn: a mesma conferencia vem antes de rodar qualquer um
  const projeto = config.carregarProjeto(raiz);
  eixos.forEach(function (e) {
    const c = destrutivo.classificar(e.comando, projeto);
    if (c.destrutivo) falhar('eixo "' + e.nome + '": comando destrutivo recusado (' + c.motivo + ')');
  });
  const valores = {};
  eixos.forEach(function (e) {
    process.stderr.write('elevar: medindo ' + e.nome + '...\n');
    valores[e.nome] = medirEixo(e, raiz);
  });
  const registro = { hora: new Date().toISOString(), commit: commitAtual(raiz), valores: valores };
  if (o.gravar === 'partida') {
    // a partida refeita zera a conta: etapa e chegada da velha nao se comparam com a nova, e ficam guardadas
    if (medidas.partida) {
      medidas.refeitas = (Array.isArray(medidas.refeitas) ? medidas.refeitas : [])
        .concat([{ partida: medidas.partida, etapas: medidas.etapas, chegada: medidas.chegada }]);
      medidas.etapas = [];
      delete medidas.chegada;
    }
    medidas.partida = Object.assign({ eixos: eixos }, registro);
  } else if (o.gravar === 'etapa') medidas.etapas.push(Object.assign({ n: medidas.etapas.length + 1 }, registro));
  else {
    // a chegada refeita guarda a velha: a conta que ela fechou nao some sem rastro
    if (medidas.chegada) {
      medidas.chegadasRefeitas = (Array.isArray(medidas.chegadasRefeitas) ? medidas.chegadasRefeitas : []).concat([medidas.chegada]);
    }
    medidas.chegada = registro;
  }
  fs.mkdirSync(pasta, { recursive: true });
  gravarJson(arquivoMedidas, medidas);
  const linhas = eixos.map(function (e) { return e.nome + ': ' + valores[e.nome].valor; });
  // a guarda e julgada pelo limite gravado na partida, como no placar: afrouxar o eixos.json depois nao a cala
  const estouradas = o.gravar === 'partida' ? [] : guardasEstouradas(medidas.partida.eixos, medidas.partida, valores);
  estouradas.forEach(function (e) {
    linhas.push('guarda ' + e.nome + ' estourou: piorou ' + piora(medidas.partida.valores[e.nome].valor, valores[e.nome].valor, e.sentido) +
      '%, o limite e ' + e.piora + '%');
  });
  console.log('elevar: ' + o.gravar + ' gravada em ' + arquivoMedidas + '\n' + linhas.join('\n'));
  return estouradas.length ? 3 : 0;
}

function numero(v) {
  if (!ehNumero(v)) return '-';
  return v.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
}

function textoDoPlacar(medidas) {
  const fim = medidas.chegada || medidas.etapas[medidas.etapas.length - 1];
  const rotulo = medidas.chegada ? 'Chegada' : 'Etapa ' + fim.n;
  const linhas = ['# Placar da revisao', '',
    'Partida: ' + medidas.partida.hora + (medidas.partida.commit ? ' (' + medidas.partida.commit.slice(0, 7) + ')' : '') + '. ' +
    rotulo + ': ' + fim.hora + (fim.commit ? ' (' + fim.commit.slice(0, 7) + ')' : '') + '.',
    'Ganho cortado para baixo em 2 casas; guarda: quanto piorou contra o limite da partida.', '',
    '| Eixo | Melhor | Partida | ' + rotulo + ' | Ganho | Guarda |', '|---|---|---|---|---|---|'];
  medidas.partida.eixos.forEach(function (e) {
    const a = medidas.partida.valores[e.nome].valor;
    const b = fim.valores[e.nome] ? fim.valores[e.nome].valor : null;
    const g = b === null ? null : ganho(a, b, e.sentido);
    let guarda = '-';
    if (e.guarda === true && b !== null) {
      const p = piora(a, b, e.sentido);
      guarda = p === null ? 'sem conta (partida 0)' : (p > e.piora ? 'estourou' : 'ok') + ' (' + (p > 0 ? 'piorou ' + numero(p) + '%' : 'nao piorou') +
        ', limite ' + numero(e.piora) + '%)';
    }
    linhas.push('| ' + e.nome + ' | ' + e.sentido + ' | ' + numero(a) + ' | ' + numero(b) + ' | ' +
      (g === null ? '-' : g.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + 'x') + ' | ' + guarda + ' |');
  });
  return linhas.join('\n') + '\n';
}

function placar(raiz, pasta) {
  const medidas = lerMedidas(path.join(pasta, 'medidas.json'));
  if (!medidas || !medidas.partida) falhar('sem partida gravada em ' + pasta);
  if (!medidas.chegada && !medidas.etapas.length) falhar('sem etapa nem chegada gravada: nada a comparar com a partida');
  const texto = textoDoPlacar(medidas);
  fs.writeFileSync(path.join(pasta, 'placar.md'), texto, 'utf8');
  console.log(texto);
  return 0;
}

function principal(args) {
  try {
    const o = argumentos(args);
    const raiz = process.cwd();
    const pasta = pastaDaRevisao(raiz, o.pasta);
    return o.placar ? placar(raiz, pasta) : gravar(o, raiz, pasta);
  } catch (e) {
    if (!(e instanceof ErroDeUso)) throw e;
    process.stderr.write('elevar: ' + e.message + '\n' +
      'uso: node elevar.js --gravar partida|etapa|chegada [--pasta <dir>] [--eixos <arquivo>] [--refazer] | --placar [--pasta <dir>]\n');
    return 2;
  }
}

if (require.main === module) process.exitCode = principal(process.argv.slice(2));

module.exports = { ultimoNumero, numeroAmbiguo, mediana, ganho, piora, validarEixos, textoDoPlacar };
