'use strict';
// D1043, de harnessing-claudes-intelligence (ORIGENS.md) - frases que as instrucoes de um projeto costumam carregar e que
// os modelos de hoje dispensam: a persona ("voce e um especialista em X") e o ritual sem gatilho ("revise a cada passo", "tenha muito cuidado"). As duas pesam
// em toda sessao; a segunda ainda gasta chamada. A lista e de candidatos a corte: quem decide le a linha.
// Papel sem elogio ("You are an inspector") nao conta: ele diz o que a peca faz.
// Regra unica: so conta a frase que COMECA na ordem; e o ritual tem de ser a frase inteira. O que vem antes ("ao migrar,",
// "nunca", "em producao:") ou depois ("quando apagar") pode ser gatilho ou negacao, e na duvida nao se acusa.
// limite: passam caladas a ordem depois de virgula, dois-pontos, travessao ou ponto e virgula ("sem pressa: pense passo a
// passo"), a que segue com outro texto ("pense passo a passo e explique"), "voce e o especialista", o elogio longe do papel
// e a frase quebrada em duas linhas. A linha debaixo de um titulo como "Evite" e acusada: a lista nao le o titulo.

const { virarCerca } = require('./plano-conferir.js');

const MAX_TRECHO = 120;
const INICIO = '^[^\\p{L}"\'`\\u201c]*(?:(?:please|always|now|let\'s|i want you to|take a deep breath and|por favor|sempre|agora),? )*';
const FIM = '[\\s.!?)]*$';
const re = function (miolo, fim) { return new RegExp(INICIO + '(?:' + miolo + ')' + (fim || "\\b(?!')"), 'u'); };

const PERSONA = [
  re('(?:voce e|h?aja como|atue como|comporte-se como) (?:[oa] melhor|(?:uma? (?:[\\w\\-]+ )?)?(?:especialista|expert|genio|guru)|' +
    '(?:uma? )?[\\w\\-]+ (?:de [\\w\\-]+ )?(?:[\\w\\-]{4,} )?(?:senior|experiente|renomad[oa]|de classe mundial))'),
  re("(?:(?:you are|you're) (?=an? |the |my |our )|(?:act|behave) (?:as|like) )(?:the (?:world's )?best|(?:(?:an?|the|(?:my|our)(?: own)?) )?" +
    '(?:\\w+ly )?(?:[\\w\\-]+,? )?(?:expert|specialist|senior|world[\\- ]class|10x|genius|guru|ninja|veteran|seasoned|experienced|renowned))')
];
const RITUAL = [
  re('(?:revise|reveja|confira|verifique|cheque|valide) (?:[^,:]{0,60} )?(?:a|depois de|apos|em) cada (?:passo|etapa|mudanca|edicao|alteracao|resposta|acao)', FIM),
  re('(?:review|verify|check|double-check|re-?check|validate) (?:[^,:]{0,60} )?(?:after|at|on) (?:each|every)(?: single)? (?:step|change|edit|response|action)', FIM),
  re('(?:seja|tenha) (?:muito|extremamente|super|extremo|bastante|todo o|o maximo de) cuidado(?:so|sa)?', FIM),
  re('be (?:extra|very|extremely|super|really) careful', FIM),
  re('(?:pense|raciocine) passo a passo(?: antes de responder)?', FIM),
  re('think step[ \\-]by[ \\-]step(?: before (?:answering|responding))?', FIM)
];
const RESSALVA = /\b(?:nao|nunca|jamais|evite|sem|se|quando|never|not|don't|avoid|without|if|when)\b/;

/** Minuscula, sem acento e sem enfase; o "e" sem acento depois do pronome acentuado e a conjuncao, nao o verbo. */
function limpar(frase) {
  return frase.toLowerCase().normalize('NFC').replace(/voc\u00ea e(?= )/g, 'x').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[*_]/g, '').replace(/\s+/g, ' ');
}

/** A linha segue na de baixo: a frase quebrada nao se julga pela metade. */
function continua(a, b) {
  return /[^\s.!?:]\s*$/.test(a || '') && /^\s*\p{Ll}/u.test(b || '');
}

/** A primeira frase da linha que e persona ou ritual, ou null. O que esta entre aspas ou crases vira "x": e citacao. */
function acharNaLinha(linha, antes, depois) {
  const l = ((continua(antes, linha) ? 'x ' : '') + linha + (continua(linha, depois) ? ' x' : '')).replace(/[\u2018\u2019]/g, "'").replace(/`[^`]*`|"[^"]*"|\u201c[^\u201d]*\u201d|(?<![^\s(])'[^']*'(?![^\s.,;:)])/g, ' x ');
  for (const frase of l.split(/(?<=[.!?])\s+(?=\P{Ll})/u)) {
    const f = limpar(frase), casa = function (p) { return p.test(f); };
    const tipo = PERSONA.some(casa) ? 'persona' : (RITUAL.some(casa) && !RESSALVA.test(f) ? 'ritual' : null);
    if (tipo) return { tipo: tipo, trecho: (linha.trim().length > MAX_TRECHO ? frase : linha).trim().slice(0, MAX_TRECHO) };
  }
  return null;
}

/** textos: [{ arquivo, texto }]. Devolve [{ arquivo, linha, tipo, trecho }], uma entrada por linha; bloco de codigo fica fora. */
function achar(textos) {
  const saida = [];
  for (const t of Array.isArray(textos) ? textos : []) {
    if (!t || typeof t.texto !== 'string') continue;
    let cerca = null;
    t.texto.split(/\r?\n/).forEach(function (linha, i, linhas) {
      const nova = virarCerca(cerca, linha);
      if (nova !== undefined) { cerca = nova; return; }
      if (cerca !== null) return;
      const achado = acharNaLinha(linha, linhas[i - 1], linhas[i + 1]);
      if (achado) saida.push(Object.assign({ arquivo: t.arquivo, linha: i + 1 }, achado));
    });
  }
  return saida;
}

module.exports = { achar };
