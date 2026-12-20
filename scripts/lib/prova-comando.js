'use strict';
// P4.1 (D1001): a leitura do comando que roda a prova de pronto, sem o resto do saude.js (que puxa o leitor de
// transcript). Todo comando de shell passa por aqui duas vezes: o portao do commit (a impressao do lancamento) e o recibo.
const fs = require('node:fs');
const path = require('node:path');
const { semBom, semCmd } = require('./texto.js');

// D785 (2.1b): os jeitos de rodar o script `test` do package.json.
const RODAR_SCRIPT_TEST = ['npm test', 'npm run test', 'pnpm test', 'pnpm run test', 'yarn test', 'yarn run test'];

function semEspacos(t) { return t.trim().replace(/\s+/g, ' '); }

// D785 (s328): sem a opcao que roda os testes sem processo filho (o laco a manda no sandbox que barra o spawn), dos
// dois lados: o comando com ela e a prova declarada com ela seguem casando. D1008: o `npm.cmd` tambem sai como `npm`.
function semIsolamento(t) { return semCmd(t).replace(/\s--(?:experimental-)?test-isolation(?:=|\s+)none(?=\s|$)/g, ''); }

/**
 * R1 da revisao s328 (borda): o rodouTeste casa por pedaco de texto, e `npm run test` caberia em `npm run test:unit`.
 * true quando o pedaco e uma forma de RODAR_SCRIPT_TEST e toda vez que aparece no comando o nome do script segue
 * (letra, digito, `:`, `.` ou `-` depois): rodou outro script. O chamador ja sabe pelo rodouTeste que o pedaco aparece.
 */
function soEmOutroScript(comando, pedaco) {
  if (RODAR_SCRIPT_TEST.indexOf(pedaco) === -1) return false;
  const c = semEspacos(String(comando));
  for (let i = c.indexOf(pedaco); i !== -1; i = c.indexOf(pedaco, i + 1)) {
    if (!/[\w:.-]/.test(c.charAt(i + pedaco.length))) return false;
  }
  return true;
}

// D991: o `git stash` que guarda o trabalho e o que o devolve, no comeco de um comando.
const STASH = /(?:^|[;&|\n(])[ \t]*git stash\b(?:[ \t]+(\w+))?/g;
const STASH_QUE_DEVOLVE = ['pop', 'apply'];
const STASH_QUE_NAO_GUARDA = ['list', 'show', 'drop', 'clear', 'branch', 'create', 'store'];
// o texto entre aspas apagado, no mesmo tamanho: o `git stash` e o teste citados nao sao comando
function semCitacao(t) { return t.replace(/"[^"]*"|'[^']*'/g, function (m) { return '_'.repeat(m.length); }); }

/** D991: os trechos do comando que rodam com o trabalho guardado, e o comando sem eles; null sem nenhum. */
function semOGuardado(comando) {
  const c = semIsolamento(String(comando));
  if (!/git stash/.test(c)) return null;
  const visto = semCitacao(c);
  const trechos = [];
  let desde = -1;
  for (const m of visto.matchAll(STASH)) {
    if (STASH_QUE_DEVOLVE.includes(m[1])) {
      if (desde !== -1) trechos.push([desde, m.index]);
      desde = -1;
    } else if (desde === -1 && !STASH_QUE_NAO_GUARDA.includes(m[1])) desde = m.index;
  }
  if (desde !== -1) trechos.push([desde, c.length]);
  if (!trechos.length) return null;
  let fora = '';
  let fim = 0;
  trechos.forEach(function (t) { fora += c.slice(fim, t[0]); fim = t[1]; });
  return { fora: fora + c.slice(fim), trechos: trechos, visto: visto };
}

/**
 * D785 (2.1b, bateria s327): a provaDePronto e as formas que rodam o mesmo, pelo script `test` do package.json da
 * `raiz`: prova igual ao script vale por `npm test` e afins, e a prova `npm test` vale pelo script direto. Sem prova,
 * null; sem package.json legivel, so a prova.
 */
function provasEquivalentes(prova, raiz) {
  if (typeof prova !== 'string' || !prova.trim()) return null;
  let script = null;
  try {
    script = JSON.parse(semBom(fs.readFileSync(path.join(raiz, 'package.json'), 'utf8'))).scripts.test;
  } catch (e) { /* sem package.json, ilegivel ou sem scripts: so a prova */ }
  if (typeof script !== 'string' || !script.trim()) return [prova];
  if (semEspacos(semIsolamento(script)) === semEspacos(semIsolamento(prova))) return [prova].concat(RODAR_SCRIPT_TEST);
  if (RODAR_SCRIPT_TEST.indexOf(semEspacos(semIsolamento(prova))) !== -1) return [prova, script];
  return [prova];
}

/** Os pedacos da provaDePronto que o comando tem de conter: sem o `cd` (o agente o escreve do seu jeito). */
function pedacosDaProva(prova) {
  const pedacos = String(prova).split(/;|&&|\|\|/).map(function (p) { return p.trim(); }).filter(Boolean);
  const sem = pedacos.filter(function (p) { return !/^(?:cd|pushd|Set-Location)\b/i.test(p); });
  return sem.length ? sem : pedacos;
}

/**
 * A funcao que diz se um comando roda a prova (`prova`: o comando ou a lista de formas de provasEquivalentes), ou null
 * sem prova. A regua do testesDoTranscript; o lancamento da prova (impressao-codigo.js) usa a mesma. A funcao aceita um
 * segundo argumento, `inteiro`: true quando o `git stash` do comando nao guardou nada, e a prova dentro dele conta.
 */
function casaComAProva(prova) {
  const rodouTeste = require('./medicao-travas.js').rodouTeste;
  const formas = [].concat(prova).filter(function (p) { return typeof p === 'string' && p.trim(); });
  // Forma sem pedaco (so separadores) sai: o every da lista vazia casaria com qualquer comando.
  const listas = formas.map(function (f) { return pedacosDaProva(semIsolamento(f)); })
    .filter(function (ps) { return ps.length > 0; });
  if (!listas.length) return null;
  return function (comando, inteiro) {
    // D991: a prova rodada com o trabalho guardado nao prova o codigo
    const guardados = inteiro ? null : semOGuardado(comando);
    const c = semIsolamento(guardados ? guardados.fora : String(comando));
    return listas.some(function (ps) {
      return ps.every(function (p) { return rodouTeste([c], p) && !soEmOutroScript(c, p); });
    });
  };
}

module.exports = { RODAR_SCRIPT_TEST, STASH, STASH_QUE_DEVOLVE, STASH_QUE_NAO_GUARDA, semIsolamento, semCitacao, semOGuardado,
  provasEquivalentes, pedacosDaProva, casaComAProva };
