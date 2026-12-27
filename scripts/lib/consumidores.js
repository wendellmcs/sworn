'use strict';
// Pendencia #105: a prova de quem usa o modulo mudado. Origem da ideia: affaan-m/ECC (mapa de modulos e consumidores para
// cobrar a regressao deles); so a ideia, o codigo e daqui.
// No fecho que diz "pronto", cada arquivo JS ou TS editado e procurado nos imports relativos do repositorio (um `git grep`,
// sem mapa gravado para envelhecer). Se ha teste que importa o arquivo, ou teste que importa quem o usa, e nenhum daquele
// grupo rodou depois da ultima edicao, cobra uma vez por arquivo na sessao. Com a provaDePronto declarada e sem a prova
// por arquivo tocado, cala: o fecho ja exige a prova inteira. Quem chama: portao-fecho.js. Quem ajuda: os recibos do
// recibo-da-prova.js, lib/vermelho-antes.js (o que o comando cobre) e lib/saida-enxuta.js (o que e comando de teste).
// atalho: so o import, o require e o from de caminho relativo, com um nivel de consumidor.
// limite: o atalho de caminho ("@/x"), o path.join e as outras linguagens nao entram.
// trocar quando: um projeto com a cobranca ligada usar um deles.
const fs = require('node:fs');
const path = require('node:path');
const { asciiEmUmaLinha } = require('./escopo.js');
const { causaDoErro } = require('./texto.js');
const { ehNomeDeTeste, semOsCobertos } = require('./vermelho-antes.js');

const JS = /\.[cm]?[jt]sx?$/i;
const MAX_ARQUIVOS = 5;
const MAX_TESTES = 3;
const RECIBO_CHEIO = 300; // o recibo guarda so o comeco do comando: o cortado pode citar o teste no resto

/** O caminho sem a extensao, em minusculas no Windows, para o `./x` casar com x.js e x.ts (o x/index.js e do importadores). */
function chave(abs) {
  const r = abs.replace(/\\/g, '/').replace(JS, '');
  return process.platform === 'win32' ? r.toLowerCase() : r;
}

/** chave do modulo -> os arquivos que o importam. */
function quemImporta(raiz) {
  const r = require('./git.js').rodar(raiz, ['grep', '--untracked', '-I', '-z', '-o', '-E',
    '(from|import|require) *\\(? *[\'"]\\.[^\'"]*[\'"]', '--', '*.js', '*.ts', '*.jsx', '*.tsx', '*.mjs', '*.cjs', '*.mts', '*.cts'],
    { timeout: 5000, maxBuffer: 16 * 1024 * 1024 });
  // o git grep sai com 1 quando nao acha nada
  if (r.error || (r.status !== 0 && r.status !== 1)) {
    throw new Error('o git grep ' + (r.error ? 'nao respondeu: ' + causaDoErro(r.error)
      : 'saiu com ' + r.status + ': ' + String(r.stderr).trim().split('\n')[0]));
  }
  const mapa = new Map();
  for (const l of r.stdout.split('\n')) {
    const zero = l.indexOf('\0');
    if (zero === -1) continue;
    const arquivo = path.join(raiz, l.slice(0, zero));
    const citado = chave(path.resolve(path.dirname(arquivo), l.slice(l.search(/['"]/) + 1, -1)));
    if (!mapa.has(citado)) mapa.set(citado, new Set());
    mapa.get(citado).add(arquivo);
  }
  return mapa;
}

function importadores(mapa, arquivo) {
  const k = chave(arquivo);
  const daPasta = k.endsWith('/index') ? mapa.get(k.slice(0, -'/index'.length)) : null;
  return Array.from(new Set([].concat(Array.from(mapa.get(k) || []), Array.from(daPasta || []))));
}

/** Os comandos de teste que valem depois da ultima edicao de `arquivo`: os recibos pela hora (`desde`, ms), e os lancados
 *  em segundo plano, que nao deixam recibo, pela ordem na conversa. `cortado`: o recibo que pode ter perdido o fim. */
function rodadas(s, e, provas) {
  const dosRecibos = (Array.isArray(s.recibos) ? s.recibos : []).filter(function (x) { return x && typeof x.comando === 'string'; });
  const t = require('./transcricoes.js').ler(e.transcript_path);
  const eventos = t ? t.eventos : [];
  const ehTeste = require('./saida-enxuta.js').ehComandoDeTeste;
  return function (desde, arquivo) {
    let editado = -1; // edicao por shell ou de subagente nao esta na conversa: ai o segundo plano conta todo
    eventos.forEach(function (ev, i) {
      const alvo = ev.tipo === 'chamada' && ev.entrada && /^(?:Edit|Write|MultiEdit)$/.test(ev.nome) && ev.entrada.file_path;
      if (typeof alvo === 'string' && chave(path.resolve(e.cwd || process.cwd(), alvo)) === chave(arquivo)) editado = i;
    });
    const emFundo = eventos.slice(editado + 1).filter(function (ev) {
      return ev.tipo === 'chamada' && ev.entrada && ev.entrada.run_in_background === true &&
        typeof ev.entrada.command === 'string' && ehTeste(ev.entrada.command, provas);
    });
    return dosRecibos.filter(function (x) { return !(Date.parse(x.hora) < desde); })
      .map(function (x) { return { texto: x.comando, cortado: x.comando.length >= RECIBO_CHEIO }; })
      .concat(emFundo.map(function (ev) { return { texto: ev.entrada.command, cortado: false }; }));
  };
}

/** A palavra do comando cita o teste: o nome solto, ou o fim do caminho dele em pasta inteira. O cd nao e seguido. */
function cita(comando, teste, raiz, foraDaRaiz) {
  const caixa = function (x) { return process.platform === 'win32' ? x.toLowerCase() : x; };
  const barras = function (x) { return caixa(x.replace(/\\/g, '/')); };
  const fim = '/' + barras(teste);
  const nome = caixa(path.basename(teste));
  const linha = barras(comando);
  // o node, o tsx e o mocha leem o caminho a partir da pasta (o jest e o vitest o usam como filtro). Na duvida sobre a
  // pasta (shell fora da raiz, troca de pasta ou de pacote) a prova vale; o -c do mocha e do bash nao troca de pasta
  const trocas = linha.replace(/\b(mocha|(?:ba|z)?sh) -c(?=\s)/gi, '$1');
  const daRaiz = !foraDaRaiz && /\b(?:node|mocha|tsx|ts-node)\b/.test(linha) &&
    !/\b(?:jest|vitest)\b|(?:^|[\s;&|(])(?:cd|pushd|set-location|--prefix|-c|--cwd|-w|--workspace|--filter|--dir)(?=[\s=])/i.test(trocas);
  // o que esta entre aspas vale tambem inteiro: "app/(auth)/a.test.js"
  const palavras = Array.from(linha.matchAll(/(["'])((?:(?!\1).)+)\1/g), function (m) { return m[2]; })
    .concat(linha.replace(/["'`]/g, '').split(/[\s;&|()<>=]+/));
  return palavras.some(function (w) {
    // sem o ::teste e o :linha, sem o ./ e o $RAIZ/ da frente, e com o /c/ do Git Bash como disco
    const inteira = w.replace(/::.*$|:\d+(?::\d+)?$/g, '');
    const curta = inteira.replace(/^(?:(?:\.\.?|\$\{?[\w:]+\}?|%\w+%)\/)+/, '');
    // o ../, o $VAR/ e o %VAR%/ tirados da frente podem apontar para outra pasta
    const outra = /\.\.\/|[$%]/.test(inteira.slice(0, inteira.length - curta.length));
    const v = curta.replace(/^\/([a-z])\//i, '$1:/');
    if (!v.endsWith(nome) || !fim.endsWith('/' + v)) return false;
    const naPasta = path.resolve(raiz, v);
    return !daRaiz || outra || barras(naPasta) === fim.slice(1) || !fs.existsSync(naPasta); // o de mesmo nome na raiz foi o que rodou
  });
}

/** Algum destes testes rodou num dos comandos. */
function algumRodou(testes, comandos, raiz, foraDaRaiz) {
  return comandos.some(function (c) {
    return c.cortado || semOsCobertos(testes, c.texto, raiz).length < testes.length ||
      testes.some(function (t) { return cita(c.texto, t, raiz, foraDaRaiz); });
  });
}

/** {texto, cobrados} do fecho, ou null; `cobrados` e a lista nova de s.quemUsaCobrado. Nunca lanca. */
function cobranca(s, e, projeto) {
  try {
    const prova = projeto && typeof projeto.provaDePronto === 'string' ? projeto.provaDePronto.trim() : '';
    if (!projeto || !s.editouCodigo || (prova && projeto.provaPorArquivoTocado !== true)) return null;
    // a prova inteira que o proprio gancho rodou nao deixa recibo
    if (prova && s.provaDoGancho && s.provaDoGancho.prova === prova) return null;
    const alegado = require('./evidencia.js').analisar(e.last_assistant_message);
    if (!alegado.alegaSucesso || alegado.declaraNaoRodou) return null;
    const raiz = require('./config.js').raizDoProjeto(e.cwd);
    const cobrados = Array.isArray(s.quemUsaCobrado) ? s.quemUsaCobrado : [];
    const editados = (s.arquivosTocados || []).filter(function (a) { return typeof a === 'string' && JS.test(a) && !ehNomeDeTeste(a); })
      .map(function (a) { return path.resolve(e.cwd || process.cwd(), a); })
      .filter(function (a) { return cobrados.indexOf(a) === -1 && fs.existsSync(a); });
    if (!editados.length) return null;
    const mapa = quemImporta(raiz);
    const depoisDe = rodadas(s, e, require('./prova-comando.js').provasEquivalentes(prova, raiz));
    const rel = function (a) { return '"' + asciiEmUmaLinha(path.relative(raiz, a).replace(/\\/g, '/')).slice(-200) + '"'; };
    // o cwd do fecho fora da raiz: um cd anterior pode ter levado o shell, e o recibo nao guarda a pasta
    const foraDaRaiz = path.resolve(e.cwd || raiz) !== path.resolve(raiz);
    const faltam = editados.map(function (arquivo) {
      const usam = importadores(mapa, arquivo);
      const comandos = depoisDe(fs.statSync(arquivo).mtimeMs, arquivo);
      const doArquivo = usam.filter(ehNomeDeTeste);
      const deQuemUsa = [].concat(...usam.filter(function (a) { return !ehNomeDeTeste(a); })
        .map(function (a) { return importadores(mapa, a).filter(ehNomeDeTeste); }));
      const semRodar = [doArquivo, deQuemUsa].filter(function (g) { return g.length && !algumRodou(g, comandos, raiz, foraDaRaiz); });
      return { arquivo: arquivo, testes: Array.from(new Set([].concat(...semRodar))) };
    }).filter(function (x) { return x.testes.length; });
    if (!faltam.length) return null;
    const fora = faltam.splice(MAX_ARQUIVOS).length; // os nao ditos nao entram nos cobrados
    return { cobrados: cobrados.concat(faltam.map(function (x) { return x.arquivo; })),
      texto: ['sworn: falta a prova de quem usa o que voce mudou. Depois da ultima edicao, nenhum destes testes rodou:'].concat(
      faltam.map(function (x) {
        const resto = x.testes.length - MAX_TESTES;
        return '  - ' + rel(x.arquivo) + ' -> ' + x.testes.slice(0, MAX_TESTES).map(rel).join(', ') + (resto > 0 ? ' e mais ' + resto : '');
      }),
      fora ? ['  - e mais ' + fora + ' arquivo(s) sem prova'] : [],
      ['Rode-os, ou a suite inteira, e diga o resultado; se nao se aplicam, diga por que em uma linha. Cada arquivo e cobrado ' +
        'uma vez nesta sessao.']).join('\n') };
  } catch (err) {
    process.stderr.write('sworn: a prova de quem usa o arquivo mudado nao foi conferida (' + asciiEmUmaLinha(causaDoErro(err)) + '); confira voce se os testes dele rodaram.\n');
    return null;
  }
}

module.exports = { cobranca };
