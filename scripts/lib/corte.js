'use strict';
// D1024 (etapa 3): o que a auditoria da abertura corta sozinha. So o que se prova sem julgar: a regra repetida letra por
// letra na mesma lista, a skill igual a outra e a skill que so manda para arquivo apagado no git. A skill vai para
// .claude/sworn/arquivo/, nada se perde, e tudo se desfaz (automatico.js). O resto continua no relatorio.
const fs = require('node:fs');
const path = require('node:path');
const automatico = require('./automatico.js');
const caminho = require('./caminho.js');
const git = require('./git.js');
const glob = require('./glob.js');
const regraLib = require('./regra.js');

const REGRAS = '.claude/sworn/regras.md';
const ARQUIVO = '.claude/sworn/arquivo/skills/';
const TETO = 5;

function intocavel(projeto, rel) {
  return glob.casaAlgum(projeto.intocaveis, rel) || glob.casaAlgum(projeto.fontesCanonicas, rel);
}

/** Ha texto preso ao item da linha i? O recuado (mesmo depois de linha vazia) e o que segue sem linha vazia no meio. */
function temTextoPreso(linhas, i) {
  let j = i + 1;
  while (j < linhas.length && !linhas[j].trim()) j++;
  if (j === linhas.length) return false;
  return /^\s/.test(linhas[j]) || (j === i + 1 && !/^([-*+]|#{1,6})\s/.test(linhas[j]));
}

/** O bloco aberto depois da linha: a marca que o abriu, ou null. So fecha a do mesmo tipo, do mesmo tamanho ou maior;
 *  a linha com crase depois da marca (```texto```) e codigo no meio do texto, e nao abre. */
function cercaApos(cerca, linha) {
  const marca = (/^\s*(`{3,}(?!.*`)|~{3,})/.exec(linha) || [])[1];
  if (!cerca) return marca || null;
  return marca && marca[0] === cerca[0] && marca.length >= cerca.length && linha.trim() === marca ? null : cerca;
}

/**
 * O regras.md sem as repeticoes: { texto, tiradas }. A primeira de cada lista fica, e tambem a que tem texto preso a ela e
 * a que `fica(linha)` manda deixar. Qualquer linha entre as duas que nao seja item (titulo, rotulo, bloco) muda o contexto.
 */
function semRepetidas(texto, fica) {
  const linhas = texto.split(/(?<=\n)/);
  let vistas = new Set();
  let cerca = null;
  let comentario = false;
  const tiradas = [];
  const ficam = linhas.filter(function (bruta, i) {
    const linha = bruta.replace(/\r?\n$/, '');
    const dentro = cerca;
    cerca = cercaApos(cerca, linha);
    if (dentro) return true;
    if (linha.indexOf('<!--') !== -1) comentario = true;
    const emComentario = comentario;
    if (linha.indexOf('-->') !== -1) comentario = false;
    if (!linha.trim()) return true;
    if (emComentario || !/^[-*+]\s/.test(linha)) { vistas = new Set(); return true; }
    if (!regraLib.parseRegras(linha).length) return true;
    if (!vistas.has(linha)) { vistas.add(linha); return true; }
    if (fica(linha) || temTextoPreso(linhas, i)) return true;
    tiradas.push(linha);
    return false;
  });
  return { texto: ficam.join(''), tiradas: tiradas };
}

function lerOuNada(arquivo) {
  try { return fs.readFileSync(arquivo, 'utf8'); } catch (e) {
    if (e && e.code === 'ENOENT') return null;
    throw e;
  }
}

/** As skills do projeto cuja pasta (de verdade, nao link) so tem o SKILL.md: { nome, rel, bytes, texto, igual }.
 *  A que nao se le vai para `falhas`. */
function skillsSimples(cwd, falhas) {
  const base = path.join(cwd, '.claude', 'skills');
  if (!fs.existsSync(base)) return [];
  const ler = function (p) {
    const dentro = fs.readdirSync(path.join(base, p.name), { withFileTypes: true });
    if (dentro.length !== 1 || dentro[0].name !== 'SKILL.md' || !dentro[0].isFile()) return null;
    const bytes = fs.readFileSync(path.join(base, p.name, 'SKILL.md'));
    const semCR = function (codificacao) { return bytes.toString(codificacao).replace(/\r\n/g, '\n'); };
    // latin1 leva um byte a uma letra: dois arquivos fora do UTF-8 so sao iguais se os bytes forem
    return { nome: p.name, rel: '.claude/skills/' + p.name + '/SKILL.md', bytes: bytes, texto: semCR('utf8'), igual: semCR('latin1') };
  };
  return fs.readdirSync(base, { withFileTypes: true }).filter(function (p) { return p.isDirectory(); }).map(function (p) {
    try { return ler(p); } catch (e) { falhas.push(e); return null; }
  }).filter(Boolean);
}

/** A skill de que `s` e copia: mesmo texto, e so a outra mora na pasta com o nome que o texto declara. */
function originalDe(s, todas) {
  const m = /^name:[ \t]*["']?([^"'\s#]+)/m.exec(s.texto);
  if (!m || m[1] === s.nome) return null;
  return todas.find(function (o) { return o.nome === m[1] && o.igual === s.igual; }) || null;
}

/** Foi apagado no git, e nao so mudou de nome nem passou a ser ignorado (sai do git e segue no disco dos outros)? */
function apagadoNoGit(cwd, rel) {
  const commit = (git.correr(cwd, ['log', '-1', '--diff-filter=D', '--format=%H', '--', ':(literal)' + rel]) || '').trim();
  if (!commit || git.correr(cwd, ['check-ignore', '-q', '--', rel]) !== null) return false;
  const mudou = git.correr(cwd, ['show', '-z', '-M', '--relative', '--name-status', '--format=', commit]) || '';
  return mudou.split('\0').some(function (x, i, l) { return x.trim() === 'D' && l[i + 1] === rel; });
}

/** Tudo no texto que parece caminho: tem barra ou termina em .extensao. O que so parece nunca foi apagado, e a skill fica. */
function caminhosDe(texto) {
  return Array.from(new Set(texto.split(/[\s`"'()<>,]+/)
    .map(function (p) { return p.replace(/[.:;!?*]+$/, '').replace(/^\.\//, ''); })
    .filter(function (p) { return /[\\/]|[^.]\.[^.]+$/.test(p); })));
}

const PALAVRAS_SOLTAS = 2; // atalho: conta palavras, nao entende a frase. limite: "Rode o `x`:". trocar quando: skill morta de verdade ficar

// escrita sem espaco entre palavras: nao da para contar, e a skill fica
const SEM_ESPACO = /[\p{scx=Han}\p{scx=Hira}\p{scx=Kana}\p{scx=Thai}\p{scx=Laoo}\p{scx=Khmr}\p{scx=Mymr}]/u;

/** Sobra pouco texto na linha, sem contar caminho nem opcao de comando (--x)? */
function quaseSemTexto(linha) {
  const palavras = linha.split(/\s+/).filter(function (p) { return !/^-/.test(p) && !caminhosDe(p).length; }).join(' ');
  return !SEM_ESPACO.test(palavras) && (palavras.match(/[\p{L}\p{N}]+/gu) || []).length <= PALAVRAS_SOLTAS;
}

/** A linha so manda para arquivo? Cada comando cita um caminho, e dentro e fora dele quase nao sobra texto. */
function soManda(linha, emBloco) {
  const comandos = emBloco ? [linha] : linha.match(/`[^`]+`/g) || [];
  return comandos.length > 0 && (emBloco || quaseSemTexto(linha.replace(/`[^`]+`/g, ' '))) && comandos.every(function (c) {
    return c.split(/&&|[;|]+/).every(function (parte) { return caminhosDe(parte).length && quaseSemTexto(parte); });
  });
}

/** Os arquivos apagados a que a skill manda, ou null. Uma linha do corpo (fora titulo) que diga outra coisa a mantem viva. */
function apagadosDe(cwd, s) {
  const citados = caminhosDe(s.texto);
  if (!citados.length || citados.some(function (c) { return fs.existsSync(path.join(cwd, c)); })) return null;
  let cerca = null;
  let ordens = 0;
  const viva = s.texto.replace(/^---\n[\s\S]*?\n---\n/, '').split('\n').some(function (l) {
    const dentro = cerca;
    cerca = cercaApos(cerca, l);
    if (dentro !== cerca) return false;
    if (!l.trim() || (!dentro && /^#{1,6}\s/.test(l))) return false;
    ordens++;
    return !soManda(l, Boolean(dentro));
  });
  return !viva && ordens && citados.every(function (c) { return apagadoNoGit(cwd, c); }) ? citados : null;
}

/** Um lugar livre em .claude/sworn/arquivo para a skill: a que ja esta la nao se perde. */
function destino(cwd, nome) {
  let rel = ARQUIVO + nome + '/SKILL.md';
  for (let n = 2; fs.existsSync(path.join(cwd, rel)); n++) rel = ARQUIVO + nome + '-' + n + '/SKILL.md';
  return rel;
}

/** Corta o que se prova e devolve as linhas do que fez. Quando nao consegue ler ou gravar, lanca, com o ja feito em `feito`. */
function cortar(cwd, projeto, sessao) {
  if (!automatico.ligada(projeto, 'auditar')) return [];
  const feito = [];
  try { cortarEm(cwd, projeto, sessao, feito); } catch (e) { e.feito = feito; throw e; }
  return feito;
}

function cortarEm(cwd, projeto, sessao, feito) {
  const agir = function (assunto, fez, arquivos) {
    const r = automatico.agir({ raiz: cwd, projeto: projeto, sessao: sessao, peca: 'auditar', assunto: assunto, fez: fez,
      arquivos: arquivos, teto: TETO });
    if (r.linha) feito.push(r.linha);
    return Boolean(r.linha);
  };

  const regras = intocavel(projeto, REGRAS) ? null : lerOuNada(path.join(cwd, REGRAS));
  if (regras !== null) {
    // a acao junta as regras num assunto so: a que a pessoa devolveu fica, mesmo quando aparece outra repetida ao lado
    const devolvidas = automatico.acoes(cwd).filter(function (a) { return a.desfeita && a.peca === 'auditar'; })
      .map(function (a) { return a.assunto + ' | '; });
    const r = semRepetidas(regras, function (linha) {
      return devolvidas.some(function (d) { return d.indexOf(' ' + linha + ' | ') !== -1; });
    });
    const n = r.tiradas.length;
    if (n) {
      agir('regras repetidas: ' + r.tiradas.join(' | '), 'tirei ' + n + (n === 1 ? ' regra repetida' : ' regras repetidas') + ' de ' + REGRAS +
        ' (a primeira de cada uma ficou)', [{ rel: REGRAS, novo: r.texto }]);
    }
  }

  const falhas = [];
  const todas = skillsSimples(cwd, falhas);
  for (const s of todas) {
    if (intocavel(projeto, s.rel)) continue;
    const original = originalDe(s, todas);
    const mortos = original ? null : apagadosDe(cwd, s);
    if (!original && !mortos) continue;
    const para = destino(cwd, s.nome);
    const porque = original ? 'ela e igual a skill ' + original.nome
      : 'ela so manda para arquivo que foi apagado (' + mortos.slice(0, 3).join(', ') + ')';
    // o destino vem antes: se o processo morre no meio, a skill esta nos dois lugares, e nao em nenhum
    if (agir('skill ' + s.nome, 'movi a skill ' + s.nome + ' para ' + para + ': ' + porque,
      [{ rel: para, novo: s.bytes }, { rel: s.rel, novo: null }])) {
      try { fs.rmdirSync(path.dirname(caminho.paraGravar(cwd, s.rel))); } catch (e) { /* a pasta vazia nao atrapalha */ }
    }
  }
  if (falhas.length) throw falhas[0];
}

module.exports = { TETO, cortar };
