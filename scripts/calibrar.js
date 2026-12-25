#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const calibracao = require('./lib/calibracao.js');
const config = require('./lib/config.js');
const texto = require('./lib/texto.js');
const compactacao = require('./lib/compactacao.js');
const continuo = require('./lib/continuo.js');
const { LIMIARES_PADRAO, limiaresValidos } = require('./lib/saude.js');

/**
 * Item 2 da 0.7 (D466/D467): o calibrador por projeto (skill /sworn:calibrate).
 *   node calibrar.js [--pasta <transcricoes>]  le e imprime o relatorio (so numeros), nao grava nada
 *   node calibrar.js --gravar <tokens>          poe limiares.tokensDeContexto no projeto.json (so com o sim do dono)
 *   node calibrar.js --manter                   grava o limiar em vigor, o "manter" do dono (D539; so com o sim dele)
 *   node calibrar.js --ponto                    grava o ponto da compactacao do limiar em vigor (D786; o /sworn:init)
 * --gravar e --manter gravam o ponto junto (lib/compactacao.js), na lista `compactacao` da saida.
 *   node calibrar.js --sozinho --sessao <id> --raiz <projeto>  o da abertura (D1024): mede e, com amostra que baste e
 *                                               sem limiar gravado, grava como automacao, que se desfaz
 * Sem --pasta, procura as transcricoes do projeto em <CLAUDE_CONFIG_DIR ou ~/.claude>/projects/.
 * Saida: JSON; na falha, `erro` (ou `erro` num item de `compactacao`) e exit 1.
 */
const RELATIVO = '.claude/sworn/projeto.json';
const MINIMO = 50000;

function valor(nome) {
  const i = process.argv.indexOf(nome);
  const v = i !== -1 ? process.argv[i + 1] : null;
  return v && !v.startsWith('--') ? v : null;
}

function sair(codigo, dados) {
  process.stdout.write(JSON.stringify(dados, null, 2) + '\n');
  process.exit(codigo);
}

const raiz = valor('--raiz') ? path.resolve(valor('--raiz')) : config.raizDoProjeto(process.cwd());
const projeto = config.carregarProjeto(raiz);
const limiares = (projeto && projeto.limiares) || {};
// D495: o alarme gravado so vale se for numero positivo, como no medidor (saude.limiaresValidos).
const alarme = Object.assign({}, LIMIARES_PADRAO, limiaresValidos(limiares)).tokensAlarme;
// Sobra 5 da 0.8.3 (D538): o limiar que vale hoje, como o medidor (antes dizia 175 mil com o aviso a 250 mil).
const emVigor = compactacao.limiarEmVigor(projeto);

// D786: o item de `compactacao` que falhou leva o exit 1, mesmo com o projeto.json gravado.
const comPontos = (n, dados) => {
  const pontos = compactacao.gravarPontos(raiz, n);
  sair(pontos.some((p) => p.erro) ? 1 : 0, Object.assign(dados, { compactacao: pontos }));
};

/** O que ha de errado na forma do projeto.json, com um exemplo que leva o limiar pedido; '' quando esta certa. */
function defeito(obj, n) {
  // A6-21 (D735): a forma com exemplo e o passo, sem "objeto JSON".
  if (!texto.ehObjeto(obj)) return RELATIVO + ' tem de ter os campos do projeto entre { e }, como { "shell": "bash" }';
  // A6-86 (D735): a forma com exemplo, no molde do A6-21; o exemplo leva o numero pedido.
  if ('limiares' in obj && !texto.ehObjeto(obj.limiares)) {
    return 'limiares em ' + RELATIVO + ' tem de ter os limites entre { e }, como "limiares": { "tokensDeContexto": ' + n + ' }';
  }
  return '';
}

/** O projeto.json lido para gravar nele: { obj, bytes } (os do disco), ou { erro, init }, com `init` quando o que falta e o arquivo. */
function lerProjeto(n) {
  const arquivo = config.caminhoEmSworn(raiz, 'projeto.json');
  if (!fs.existsSync(arquivo)) return { erro: 'sem ' + RELATIVO + ' neste projeto', init: true };
  let bytes;
  try { bytes = fs.readFileSync(arquivo); } catch (e) {
    return { erro: RELATIVO + ' nao se le (' + texto.causaDoErro(e) + ')' };
  }
  let obj;
  // sem a mensagem do JSON.parse: ela cita o texto do arquivo, e o erro vai para dentro da conversa
  try { obj = JSON.parse(texto.semBom(bytes.toString('utf8'))); } catch (e) { return { erro: RELATIVO + ' nao e JSON valido' }; }
  const torto = defeito(obj, n);
  return torto ? { erro: torto } : { obj: obj, bytes: bytes };
}

/** D1024: grava o limiar medido sem perguntar, e deixa a linha do que fez para o turno seguinte dizer. */
function sozinho(relatorio, conversas) {
  const n = relatorio.sugestao.tokensDeContexto;
  // com amostra que baste, o limiar e um dos simulados: de 150 mil ate abaixo do alarme (calibracao.candidatosAbaixoDe)
  if (!relatorio.sugestao.suficiente) sair(0, { gravou: false, motivo: relatorio.sugestao.motivo });
  const automatico = require('./lib/automatico.js');
  // a linha que nao grava nao muda o que ja aconteceu com o limiar: a saida diz isso, nunca a falha do aviso
  const dizer = (linha) => { try { automatico.deixarDito(raiz, linha); } catch (e) { /* a acao segue no registro dela */ } };
  const falhou = (erro, passo) => {
    dizer('sworn (automatico): nao consegui gravar o limiar medido (' + erro + '). ' + passo);
    sair(1, { gravou: false, erro: erro });
  };
  let r;
  try {
    // lido de novo: a medida demora, e a pessoa pode ter gravado o limiar dela enquanto isso
    const { obj, bytes, erro, init } = lerProjeto(n);
    if (erro) falhou(erro, init ? 'Rode /sworn:init antes.' : 'Corrija esse arquivo e rode /sworn:calibrate.');
    if (obj.limiares && 'tokensDeContexto' in obj.limiares) {
      sair(0, { gravou: false, motivo: limiaresValidos(obj.limiares).tokensDeContexto ? 'o limiar ja esta gravado'
        : 'o limiar gravado nao e numero positivo, e o que a pessoa escreveu nao se troca sozinho: rode /sworn:calibrate' });
    }
    obj.limiares = Object.assign({}, obj.limiares, { tokensDeContexto: n });
    const pontos = compactacao.pontosPara(raiz, [emVigor.n, continuo.TOKENS_CONTEXTO, LIMIARES_PADRAO.tokensDeContexto], n);
    const mil = (x) => Math.round(x / 1000) + ' mil';
    r = automatico.agir({ raiz: raiz, projeto: config.carregarProjeto(raiz), sessao: valor('--sessao') || '', peca: 'calibrar', assunto: 'limiar',
      fez: 'medi as ' + conversas + ' conversas deste projeto e gravei o tamanho em que vale trocar de chat, ' + mil(n) +
        ' tokens (valiam ' + mil(emVigor.n) + ')' + pontos.erros.map((erro) => '; ficou como estava: ' + erro).join(''),
      arquivos: [{ rel: RELATIVO, lido: bytes, novo: JSON.stringify(obj, null, 2) + '\n' }].concat(pontos.arquivos) });
  } catch (e) {
    falhou(texto.causaDoErro(e), 'Para gravar agora, rode /sworn:calibrate.');
  }
  if (!r.linha) sair(0, { gravou: false, motivo: r.motivo });
  dizer(r.linha);
  sair(0, { gravou: true, tokensDeContexto: n });
}

const manter = process.argv.indexOf('--manter') !== -1;
if (process.argv.indexOf('--gravar') !== -1 || manter) {
  const bruto = manter ? String(emVigor.n) : valor('--gravar');
  const n = Number(bruto);
  if (!bruto || !/^\d+$/.test(bruto) || n < MINIMO || n >= alarme) {
    // A6 (s220, R1 :51): no --manter ninguem digitou o valor; a recusa diz o limiar em vigor, de onde veio e o passo.
    sair(1, { gravou: false, erro: manter
      ? '--manter: o limiar em vigor (' + bruto + ', do ' + emVigor.de + ') esta fora da faixa que se grava ' +
        '(inteiro de ' + MINIMO + ' ate abaixo do alarme, ' + alarme + '); grave um valor nessa faixa com --gravar <tokens>'
      : '--gravar pede um numero inteiro de tokens, de ' + MINIMO + ' ate abaixo do alarme (' + alarme + '); ' +
        (bruto ? 'veio "' + bruto + '"' : 'faltou o numero') });
  }
  const { obj, erro, init } = lerProjeto(n);
  if (erro) sair(1, { gravou: false, erro: erro + (init ? ': rode /sworn:init antes' : '; corrija e rode de novo') });
  obj.limiares = Object.assign({}, obj.limiares, { tokensDeContexto: n });
  try { fs.writeFileSync(config.caminhoEmSworn(raiz, 'projeto.json'), JSON.stringify(obj, null, 2) + '\n'); } catch (e) {
    sair(1, { gravou: false, erro: 'nao consegui gravar ' + RELATIVO + ' (' + e.message + ')' });
  }
  comPontos(n, manter ? { gravou: true, manteve: true, tokensDeContexto: n, arquivo: RELATIVO }
    : { gravou: true, tokensDeContexto: n, arquivo: RELATIVO });
}
// Depois do --gravar e do --manter, que ja levam o ponto: junto com eles, o --ponto nao descarta o pedido.
if (process.argv.indexOf('--ponto') !== -1) comPontos(emVigor.n, {});

const pasta = valor('--pasta') ? path.resolve(valor('--pasta')) : calibracao.pastaDasTranscricoes(raiz);
if (!pasta || !fs.existsSync(pasta)) {
  sair(1, { erro: 'nao achei as transcricoes deste projeto (' + calibracao.nomeDaPasta(raiz) + ' em projects/ da pasta de config do Claude Code); passe --pasta <pasta das transcricoes>' });
}
// A6 (s220, pendente :76 medido): pasta que existe e nao se le (arquivo, sem permissao) saia com o stack trace.
let lidas;
try { lidas = calibracao.lerPasta(pasta); } catch (e) {
  // A6-22 e A6-23 (D735): a causa traduzida e a forma da flag.
  sair(1, { erro: '--pasta nao se le como pasta (' + texto.causaDoErro(e) + '); passe --pasta <pasta das ' +
    'transcricoes deste projeto>' });
}
const relatorio = calibracao.calibrar(lidas.sessoes, { limiarAtual: emVigor.n, alarme: alarme });
if (process.argv.indexOf('--sozinho') !== -1) sozinho(relatorio, lidas.sessoes.length);
relatorio.limiarAtualDe = emVigor.de;
relatorio.amostra.chamadasSemPreco = lidas.semPreco;
relatorio.amostra.transcricoesIlegiveis = lidas.ilegiveis;
sair(0, Object.assign({ pasta: pasta }, relatorio));
