'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const destrutivo = require('./destrutivo.js');
const { foraDaRaiz } = require('./alvo-apagar.js');

/**
 * D997 (decisao do dono, 2026-12-19): apagar, mesmo pasta inteira, passa quando TODO alvo do comando esta na pasta
 * temporaria do sistema. So o comando simples, com o caminho escrito por extenso (destrutivo.alvosDoApagar: um comando,
 * sem variavel, curinga nem til). Na duvida a resposta e false, e o comando segue pelas regras de sempre.
 * Ficam de fora, mesmo dentro da temporaria: o projeto da sessao (a raiz, o que ela contem e o que a contem), a pasta
 * de estado do sworn, que guarda as marcas das travas, e a arvore com atalho, com outro disco montado ou sem leitura.
 */
const TETO = 20000; // entradas lidas no total: a arvore maior nao se confere no tempo do gancho
const REDE = /^[\\/]{2}/;
const WINDOWS = process.platform === 'win32';

/** O caminho de verdade de `abs`; o que nao existe vale pelo pai, que tem de existir. O proprio alvo atalho: null. */
function caminhoReal(abs) {
  try {
    if (fs.lstatSync(abs).isSymbolicLink()) return null;
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
    return path.join(fs.realpathSync.native(path.dirname(abs)), path.basename(abs));
  }
  return fs.realpathSync.native(abs);
}

/** O alvo como o shell o le, absoluto, ou null no que nao da para resolver com certeza. */
function resolver(nome, ferramenta, cwd) {
  const partes = nome.split(/[\\/]+/);
  if (!nome || REDE.test(nome) || partes.includes('..')) return null;
  // o Windows tira o ponto e o espaco do fim de cada nome: `pasta.` apagaria `pasta`
  if (WINDOWS && partes.some(function (p) { return p !== '.' && /[. ]$/.test(p); })) return null;
  const doCwd = typeof cwd === 'string' && path.isAbsolute(cwd) && !REDE.test(cwd);
  const comDisco = !WINDOWS || /^[A-Za-z]:[\\/]/.test(nome) || (ferramenta === 'Bash' && nome[0] === '/');
  if (!doCwd && !(comDisco && (WINDOWS || path.isAbsolute(nome)))) return null;
  const pasta = doCwd ? cwd : os.tmpdir();
  return WINDOWS && ferramenta === 'Bash' ? require('./armadilhas-shell.js').noWindows(nome, pasta)
    : path.resolve(pasta, nome);
}

/** A arvore de `abs` foi lida inteira e nao tem atalho nem outro disco? `conta.itens` soma entre os alvos. */
function arvoreSimples(abs, disco, conta) {
  const pilha = [abs];
  while (pilha.length) {
    const dir = pilha.pop();
    if (fs.lstatSync(dir).dev !== disco) return false;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (++conta.itens > TETO || ent.isSymbolicLink()) return false;
      if (ent.isDirectory()) pilha.push(path.join(dir, ent.name));
    }
  }
  return true;
}

/** No Linux, uma pasta montada dentro da temporaria `tmp` e por cima do alvo, dentro dele ou que o contem? A do mesmo
 *  disco (bind) nao muda o `dev`. Lista que nao se le lanca, e quem chama recusa. */
function temMontagem(real, tmp) {
  if (process.platform !== 'linux') return false;
  return fs.readFileSync('/proc/self/mountinfo', 'utf8').split('\n').filter(Boolean).some(function (linha) {
    // o 5o campo e o ponto de montagem, com espaco e barra invertida em octal
    const ponto = linha.split(' ')[4].replace(/\\([0-7]{3})/g, function (_, o) { return String.fromCharCode(parseInt(o, 8)); });
    return !foraDaRaiz(tmp, ponto) && seTocam(real, ponto); // a propria temporaria conta como fora dela
  });
}

/** `a` e `b` sao a mesma pasta, ou uma esta dentro da outra. */
function seTocam(a, b) {
  return path.relative(a, b) === '' || !foraDaRaiz(a, b) || !foraDaRaiz(b, a);
}

/** O comando so apaga dentro da temporaria do sistema? `raizes`: as do projeto (config.raizesDaSessao). */
function apagaSoNoTemp(comando, ferramenta, cwd, raizes, projeto) {
  try {
    const alvos = destrutivo.alvosDoApagar(comando, ferramenta);
    if (!alvos || destrutivo.bloqueadoPeloProjeto(comando, projeto)) return false;
    const tmp = fs.realpathSync.native(os.tmpdir());
    const casa = fs.realpathSync.native(os.homedir());
    // a temporaria apontada para o disco inteiro, ou para a pasta do usuario, nao e temporaria
    if (path.dirname(tmp) === tmp || path.relative(tmp, casa) === '' || !foraDaRaiz(tmp, casa)) return false;
    const disco = fs.lstatSync(tmp).dev;
    // o nome escrito e o caminho de verdade: o atalho do projeto que leva para a temporaria conta como projeto
    const guardadas = raizes.concat(path.join(process.env.SWORN_TMP || tmp, 'sworn')).flatMap(function (p) {
      return fs.existsSync(p) ? [path.resolve(p), fs.realpathSync.native(p)] : [path.resolve(p)];
    });
    const conta = { itens: 0 };
    return alvos.every(function (nome) {
      const abs = resolver(nome, ferramenta, cwd);
      const real = abs && caminhoReal(abs);
      if (!real || foraDaRaiz(tmp, real) || guardadas.some(function (g) { return seTocam(g, real) || seTocam(g, abs); })) return false;
      if (temMontagem(real, tmp)) return false;
      return !fs.existsSync(real) || !fs.lstatSync(real).isDirectory() || arvoreSimples(real, disco, conta);
    });
  } catch (err) {
    return false; // fail-closed: o que nao se conferiu segue pelas regras de sempre
  }
}

module.exports = { apagaSoNoTemp, TETO };
