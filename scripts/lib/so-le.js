'use strict';
// P4.1 (D1001): o comando do Bash que comprovadamente so le. O conferir-depois.js roda um `git status` antes e outro
// depois de cada comando (55 a 110 ms cada), so para achar o versionado que o comando mudou; no que so le nao ha o que
// achar. Lista fechada: programa, opcao ou forma que nao esta aqui conta como quem grava, e a conferencia roda. O
// PowerShell fica de fora (outras regras de aspas).
const { comandosDoBash, gravaPorOpcao } = require('./armadilhas-shell.js');

const LIVRES = new Set(['ls', 'cat', 'head', 'tail', 'wc', 'grep', 'egrep', 'fgrep', 'echo', 'pwd', 'cut', 'tr',
  'basename', 'dirname', 'stat', 'cmp', 'diff', 'true', 'false', ':', 'cd', 'pushd', 'popd', 'sleep',
  'which', 'type', 'du', 'done', 'fi']);
// As palavras do bash que abrem a lista de comandos, e os prefixos que deixam o programa ser o mesmo.
const ANTES = /^(?:do|then|else|elif|if|while|until|!|time|command)$/;
const GIT_LE = new Set(['status', 'log', 'diff', 'show', 'rev-parse', 'ls-files', 'ls-tree', 'blame', 'grep', 'cat-file',
  'rev-list', 'merge-base', 'describe', 'shortlog', 'count-objects']);
// `--output` grava; `-O`/`--open-files-in-pager`, `--ext-diff`, `--textconv` e `--filters` rodam um programa. O git
// aceita a opcao comprida cortada (`--outp`) e a curta junto de outras (`-lOrm`).
const GIT_GRAVA = /^(?:-[^-\s]*O|--(?:ou|op|ext|textc|filt))/;
// A variavel que troca o programa achado, ou o que ele roda por dentro.
const NOME_PERIGOSO = /^(?:PATH|IFS|ENV|PAGER|BASH\w*|GIT_\w+|LD_\w+|\w*CONFIG\w*|LESS\w*)$/;
const ATRIBUICAO = /^([A-Za-z_]\w*)=([^]*)$/;
// No sed, so imprimir ou apagar linha por numero e o `s` sem as letras `w` (grava) e `e` (roda).
const SED_SO_LE = /^(?:[\d,$;\s!pdq=]+|s([\/|#,])(?:\\.|(?!\1)[^\\\n])*\1(?:\\.|(?!\1)[^\\\n])*\1[gpiI\d]*)$/;

const textoDe = function (palavra) { return palavra.map(function (p) { return p.texto; }).join(''); };

/** A palavra tem algo que roda, grava ou se le diferente daqui e do bash? Redirecionamento, crase, `$(` nas aspas
 *  duplas (o solto vira outro comando, conferido como os demais), `$'...'`, `$[...]` e `${x...}` alem de `${nome}`. */
function escapaDaLeitura(palavra) {
  return palavra.some(function (p, i) {
    if (p.aspa === "'") return false;
    if (/`|\$\[|\$\{(?!\w+\})/.test(p.texto)) return true;
    if (p.aspa === '"') return p.texto.includes('$(');
    return /[<>]/.test(p.texto) || (p.texto.endsWith('$') && i + 1 < palavra.length);
  });
}

/** Os argumentos do `sed` so imprimem? Sem opcao alem de -n, -E, -r e -e, e cada script na forma do SED_SO_LE. */
function sedLe(palavras) {
  const scripts = [];
  let solta = null;
  for (let k = 0; k < palavras.length; k++) {
    const t = textoDe(palavras[k]);
    if (t === '-e') scripts.push(palavras[++k]);
    else if (!/^-/.test(t) && !solta) solta = palavras[k];
  }
  if (!scripts.length) scripts.push(solta);
  return scripts.every(function (s) {
    return Boolean(s) && !s.some(function (p) { return p.aspa !== "'" && /\$[\w{]/.test(p.texto); }) && SED_SO_LE.test(textoDe(s));
  });
}

function gitLe(t) {
  let k = 0;
  while (t[k] === '-C' || t[k] === '--no-pager') k += t[k] === '-C' ? 2 : 1;
  const args = t.slice(k + 1);
  if (t[k] === 'branch') return args.every(function (a) { return /^(?:--show-current|--list|-[avr]+)$/.test(a); });
  return GIT_LE.has(t[k]) && !args.some(function (a) { return GIT_GRAVA.test(a); });
}

// A variavel, de nome ou especial (`$@`), logo antes de um "-": vazia, o que vem depois dela vira opcao.
const VARIAVEL_E_TRACO = /\$(?:\w+|\{\w+\}|[@*!#?$-])-/;

/** O valor de uma variavel que viraria opcao do programa que a recebe ("X=--output=a; git diff $X")? */
function viraOpcao(valor) {
  const v = valor.replace(/\\/g, '');
  return /(?:^|\s)-/.test(v) || VARIAVEL_E_TRACO.test(v);
}

/** A chave que o bash expande em varias palavras (`{a,b}`, `{1..3}`), mesmo com outra dentro (`{${Y},b}`). */
const CHAVE = /\{.*(?:,|\.\.)/s;

/** O argumento de um programa com opcao que grava chega inteiro aqui? A variavel numa opcao ou antes de um "-", a chave
 *  que o bash expande e, com um "$(" no comando, qualquer variavel podem trazer uma opcao que nao se ve. */
function argumentoVisivel(a, temSubstituicao) {
  return !/^-.*\$/.test(a) && !VARIAVEL_E_TRACO.test(a) && !CHAVE.test(a) && !(temSubstituicao && a.includes('$'));
}

/** Um comando (a lista de palavras do comandosDoBash) so le? */
function comandoLe(palavras, temSubstituicao) {
  if (palavras.some(escapaDaLeitura)) return false;
  const t = palavras.map(textoDe);
  let n = 0;
  while (ANTES.test(t[n])) n++;
  if (n === t.length) return true;
  if (t[n] === 'for') {
    return !NOME_PERIGOSO.test(t[n + 1]) && t[n + 2] === 'in' &&
      !t.slice(n + 3).some(function (x) { return viraOpcao(x) || (CHAVE.test(x) && x.includes('-')); });
  }
  const atribuicoes = t.slice(n).map(function (x) { return ATRIBUICAO.exec(x); });
  if (atribuicoes[0]) {
    return atribuicoes.every(function (m) { return m && !NOME_PERIGOSO.test(m[1]) && !viraOpcao(m[2]); });
  }
  const args = t.slice(n + 1).map(function (a) { return a.replace(/\\/g, ''); });
  // "-v" grava numa variavel ou le um indice, e "-eq" do "[[" faz a conta do texto: os dois rodam o "$(" de dentro dele
  if (/^(?:printf|test|\[\[?)$/.test(t[n])) return !args.some(function (a) { return /^-(?:v|eq|ne|lt|le|gt|ge)/.test(a); });
  if (LIVRES.has(t[n])) return true;
  if (!args.every(function (a) { return argumentoVisivel(a, temSubstituicao); })) return false;
  if (t[n] === 'uniq') return args.every(function (a) { return /^-\w+$/.test(a); }); // o segundo arquivo dele e a saida
  if (t[n] === 'sort') return !gravaPorOpcao(['sort'].concat(args)) && !args.some(function (a) { return /^--c/.test(a); });
  if (t[n] === 'rg') return !args.some(function (a) { return /^--(?:pre|hostname)/.test(a); });
  if (t[n] === 'find') return !args.some(function (a) { return /^-(?:exec|ok|delete|fprint|fls)/.test(a); });
  if (t[n] === 'sed') return !args.some(function (a) { return /^-(?!e$|[nEr]+$)/.test(a); }) && sedLe(palavras.slice(n + 1));
  return t[n] === 'git' && gitLe(args);
}

/** O "comando" do Bash so le? Na duvida, false. */
function soLe(comando) {
  // a saida de erro junta na outra, ou jogada fora, nao grava; tira-las daqui nao muda as aspas do resto
  const texto = String(comando || '').replace(/(\s)(?:2>&1|(?:[12]|&)?>\s?\/dev\/null)(?=[\s;|&)]|$)/g, '$1');
  const comandos = comandosDoBash(texto);
  const temSubstituicao = texto.includes('$(');
  return comandos.length > 0 && comandos.every(function (c) { return comandoLe(c, temSubstituicao); });
}

module.exports = { soLe };
