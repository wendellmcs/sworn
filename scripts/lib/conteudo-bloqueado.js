'use strict';
// #96 (ideia de affaan-m/ECC): a regra do dono sobre o texto que a IA vai gravar. `conteudoBloqueado`, no projeto.json,
// e a irma de `comandosBloqueados` (destrutivo.js): uma lista de expressoes regulares, sem distincao de caixa. Quem
// chama: scripts/portao-escopo.js (PreToolUse de Write|Edit|NotebookEdit).
// atalho: so a edicao pela ferramenta. limite: o texto gravado por comando de shell (echo > a.js) nao passa por aqui.
// trocar quando: um uso real furar a regra pelo shell.
const vm = require('node:vm');
const escopo = require('./escopo.js');

// O prazo de todas as regras juntas; o gancho tem 10 s. A expressao que explode so para por fora: dentro do vm, o
// `timeout` a interrompe.
const PRAZO_MS = 1000;
// o minimo de cada regra: a que gastou o prazo de todas nao deixa a seguinte sem conferir. Medido: a regra trivial
// depois de uma parada leva ate ~140 ms. atalho: piso por regra. limite: ~45 regras que explodem passam os 10 s do gancho.
// trocar quando: uma lista real chegar perto disso.
const PISO_MS = 200;

// A linha do trecho que aparece mais vezes no texto novo que no de antes (o mesmo texto casado): o que ja estava ali nao
// e do pedido. Entre iguais, aponta o que esta no miolo que mudou. A regra que casa o vazio ('a|') nao conta o vazio.
const PROCURAR = `(function () {
  const re = new RegExp(padrao, flags);
  // a regra de posicao (ancora, \\\\b, olhar em volta) casa o vazio de proposito: essa segue contando; o $ escapado ou
  // dentro de [] nao e ancora. A alternativa vazia ('^a|') casa o vazio por si, com ou sem ancora do lado
  const limpo = padrao.replace(/\\\\[^bB]/g, '').replace(/\\[[^\\]]*\\]/g, '');
  const semVazio = new RegExp(padrao, flags.replace('g', '')).test('') &&
    (/^\\||\\|$|\\|\\||\\((?:\\?(?::|<\\w+>))?\\||\\|\\)/.test(limpo) || !/[$^]|\\\\[bB]|\\(\\?<?[=!]/.test(limpo));
  const achar = function (texto) { return Array.from(texto.matchAll(re)).filter(function (m) { return m[0] || !semVazio; }); };
  const antes = new Map();
  for (const m of achar(velho)) antes.set(m[0], (antes.get(m[0]) || 0) + 1);
  const depois = achar(novo);
  const saldo = new Map(antes);
  const sobra = depois.filter(function (m) {
    const n = saldo.get(m[0]) || 0;
    saldo.set(m[0], n - 1);
    return n <= 0;
  });
  if (!sobra.length) return 0;
  // o miolo, por linhas: por caracteres, a linha nova que comeca como a vizinha apontaria a vizinha
  const lv = velho.split('\\n');
  const ln = novo.split('\\n');
  let a = 0;
  while (a < lv.length && a < ln.length && lv[a] === ln[a]) a++;
  let z = 0;
  while (z < lv.length - a && z < ln.length - a && lv[lv.length - 1 - z] === ln[ln.length - 1 - z]) z++;
  const ini = a ? ln.slice(0, a).join('\\n').length + 1 : 0;
  const fim = novo.length - (z ? ln.slice(-z).join('\\n').length + 1 : 0);
  const demais = new Set(sobra.map(function (m) { return m[0]; }));
  const miolo = function (m) { return m[0] ? m.index + m[0].length > ini && m.index < fim : m.index >= ini && m.index <= fim; };
  // primeiro o casamento a mais; o igual dele no miolo so quando o a mais caiu fora
  const noMiolo = sobra.find(miolo) || depois.find(function (m) { return demais.has(m[0]) && miolo(m); });
  return novo.slice(0, (noMiolo || sobra[0]).index).split('\\n').length;
})()`;

/**
 * As regras do projeto contra o texto: { achado: { padrao, linha } | null, invalidos: [{ padrao, causa }],
 * semConferir: [padrao] }. O que nao e lista ou texto fica de fora: a abertura ja avisa do tipo errado (projeto.js).
 */
function conferir(projeto, velho, novo, prazoMs) {
  const r = { achado: null, invalidos: [], semConferir: [] };
  r.semConferir.causas = Object.create(null); // padrao -> a falha que nao e o prazo; sem herdado: 'constructor' e regra
  const lista = projeto && Array.isArray(projeto.conteudoBloqueado) ? projeto.conteudoBloqueado : [];
  const fim = Date.now() + (prazoMs || PRAZO_MS);
  for (const padrao of lista) {
    if (typeof padrao !== 'string' || padrao === '') continue;
    // \p{...} e \u{...} so valem com a flag u; nas outras ela recusaria escapes que hoje valem
    const flags = /(?<!\\)(?:\\\\)*\\(?:[pP]|u)\{/.test(padrao) ? 'gimu' : 'gim';
    try { new RegExp(padrao, flags); } catch (e) { r.invalidos.push({ padrao: padrao, causa: e.message }); continue; }
    try {
      const linha = vm.runInNewContext(PROCURAR, { padrao: padrao, flags: flags, velho: velho, novo: novo },
        { timeout: Math.max(PISO_MS, fim - Date.now()) });
      if (linha) { r.achado = { padrao: padrao, linha: linha }; return r; }
    } catch (e) { // fail-open: a edicao passa, e o aviso diz qual regra nao foi conferida, e a causa que nao e o prazo
      r.semConferir.push(padrao);
      if (e.code !== 'ERR_SCRIPT_EXECUTION_TIMEOUT') r.semConferir.causas[padrao] = String(e.message);
    }
  }
  return r;
}

const ONDE = 'em "conteudoBloqueado" de .claude/sworn/projeto.json';
const itens = function (textos) {
  return textos.slice(0, 5).concat(textos.length > 5 ? ['e mais ' + (textos.length - 5)] : []).map(function (t) { return '  - ' + t; });
};
const citar = function (padrao) { return '"' + padrao.slice(0, 200) + '"'; };

function motivo(alvo, achado) {
  return [
    'sworn: NEGADO - o texto novo casa uma regra que o dono deste projeto escreveu para nao entrar em arquivo.',
    '',
    'Onde: ' + alvo + ':' + achado.linha,
    'Regra do projeto: ' + citar(achado.padrao) + ' (' + ONDE + ')',
    '',
    'Faca assim: grave de novo sem esse trecho. Mudar a regra e decisao do dono.'
  ].map(escopo.ascii).join('\n');
}

/** O aviso da expressao que nao compila, na forma do aviso de comandosBloqueados. */
function avisoInvalidos(invalidos) {
  return ['sworn - padrao invalido em "conteudoBloqueado": ele nao barra nada; a edicao passou.']
    .concat(itens(invalidos.map(function (i) { return citar(i.padrao) + ': ' + i.causa.slice(0, 300); })),
      'As outras regras seguem valendo. Este aviso sai uma vez por sessao. Conserte a expressao regular ' + ONDE + '.')
    .map(escopo.ascii).join('\n');
}

/** `padroes` e o semConferir de conferir(): as causas de quem falhou por outra razao vao junto. */
function avisoSemConferir(alvo, padroes) {
  const causas = padroes.causas || Object.create(null);
  const demorou = padroes.some(function (p) { return !causas[p]; });
  return ['sworn - regra do dono NAO conferida em ' + alvo + '; a edicao passou.']
    .concat(itens(padroes.map(function (p) {
      return citar(p) + (causas[p] ? ': a conferencia falhou (' + causas[p].slice(0, 200) + ')' : ': demorou demais e foi parada');
    })),
      'Confira a mao se o texto novo a respeita' + (demorou ? ', e diga ao dono para simplificar a que demorou, ' + ONDE + '.' : '.'))
    .map(escopo.ascii).join('\n');
}

module.exports = { PRAZO_MS, conferir, motivo, avisoInvalidos, avisoSemConferir };
