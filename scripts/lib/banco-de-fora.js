'use strict';
// #100 (ideia de affaan-m/ECC): o comando de teste com o banco apontado para fora da maquina avisa: teste costuma apagar
// e recriar dado. Quem chama: scripts/portao-shell.js (PreToolUse de Bash|PowerShell|Monitor). Nunca nega, e do valor da
// variavel so sai o host: a senha mora no mesmo texto.
// atalho: a lista de executores e o .env da pasta do comando. limite: o teste chamado por um script de outro nome, ou
// que le o endereco de outro arquivo, nao avisa. trocar quando: um uso real mostrar um desses.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const estado = require('./estado.js');
const estiloShell = require('./estilo-shell.js');
const { asciiEmUmaLinha } = require('./escopo.js');

const TESTE = new RegExp('^(?:(?:npm|pnpm|yarn|bun|deno|go|cargo|dotnet|make|rails|playwright|manage\\.py) ' +
  '(?:-\\S+ (?:[^-\\s]\\S* )?|run ){0,6}test(?![\\w./\\\\-])|(?:mvnw?|gradlew?) (?:\\S+ )*(?:test|verify|check)(?= |$)|' +
  'node (?:-\\S+ )*--test(?= |$)|(?:pytest|py\\.test|jest|vitest|mocha|rspec|phpunit)(?= |$))', 'i');
const LANCADOR = /^(?:-.*|env|cross-env(?:-shell)?|dotenv|npx|pnpx|bunx|npm|pnpm|yarn|bun|poetry|uv|pipenv|bundle|exec|run|python[\d.]*|py|\S*\.env\S*)$/i;
const NOME = '(?:[A-Z0-9_]*_)?(?:DATABASE|DATASOURCE|DB|POSTGRES(?:QL)?|PG|MYSQL|MARIADB|MONGO(?:DB)?|REDIS|MSSQL)_?(?:URL|URI|DSN|HOST)';
const DE_BANCO = new RegExp('^' + NOME + '$', 'i');
const SEPARADO = /(^|_)TEST(?:ING)?_/i;
const DO_DOCKER = /^(?:(?:host|gateway)\.(?:docker|containers)|kubernetes\.docker)\.internal$/;
const ATRIBUICAO = /^(?:\$env:)?([A-Za-z_]\w*)=([\s\S]*)$/i;
const FICA = /^(?:export|set|declare)$/i;
const MAXIMO_DO_ENV = 256 * 1024;
const MAXIMO_NO_AVISO = 5;

/** O comando simples roda teste? So palavra sem aspas: a mensagem de um commit nao roda nada. */
function ehTeste(cmd) {
  let t = cmd.palavras.filter(function (w) { return !w.q && !ATRIBUICAO.test(w.t); }).map(function (w) { return w.t; }).slice(0, 60);
  while (t.length) {
    if (TESTE.test([estiloShell.programa({ palavras: [{ t: t[0] }] }) ? path.basename(t[0].replace(/\\/g, '/'))
      .replace(/\.(?:exe|cmd|bat)$/i, '') : t[0]].concat(t.slice(1)).join(' '))) return true;
    if (!LANCADOR.test(t[0])) return false;
    t = t.slice(1);
  }
  return false;
}

/** As variaveis de um .env, { nome: { valor, onde } }; o arquivo que existe e nao se le vai para `naoLidos`. */
function lerEnv(pasta, arquivo, naoLidos) {
  const rel = arquivo.rel;
  const vars = {};
  let texto;
  try {
    const abs = path.resolve(pasta, arquivo.abs);
    if (fs.statSync(abs).size > MAXIMO_DO_ENV) throw new Error('grande');
    texto = fs.readFileSync(abs, 'utf8');
  } catch (e) {
    // a pasta .env (o venv do Python) nao e arquivo de variaveis
    if (e.code !== 'ENOENT' && e.code !== 'EISDIR') naoLidos.push(rel);
    return vars;
  }
  texto.split(/\r?\n/).forEach(function (linha, i) {
    const m = /^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*)$/.exec(linha);
    if (!m) return;
    const aspas = /^(["'`])(.*?)\1/.exec(m[2]);
    vars[m[1]] = { valor: aspas ? aspas[2] : m[2].replace(/\s#.*$/, '').trim(), onde: rel + ':' + (i + 1) };
  });
  return vars;
}

/** O host ja separado da URL ou do DSN: '' = nesta maquina. */
function deFora(bruto) {
  const host = bruto.toLowerCase();
  // sem ponto: localhost, ou o nome de um servico do docker. O .internal e o .local de fora do docker sao outra maquina
  if (host.indexOf('.') === -1 && host.charAt(0) !== '[') return '';
  if (/^(?:127\.|0\.0\.0\.0$|\[(?:::1|::)\]$|\.$)|\.(?:localhost|test)$/.test(host) || DO_DOCKER.test(host)) return '';
  return host;
}

/** Os hosts de "a:5432,tcp:b\INSTANCIA,1433", sem o socket local; null quando um deles nao se le. */
function daLista(lista) {
  const hosts = lista.split(',').map(function (h) {
    // a porta so sai de nome ou de [ipv6]: no IPv6 solto (::1) o ultimo grupo e do endereco
    return h.trim().replace(/^tcp:/i, '').replace(/^([^:]*|\[.*\]):\d+$/, '$1').replace(/\\[\w$]*$/, '')
      .replace(/^[0-9a-f]*(?::[0-9a-f.]*){2,}$/i, '[$&]');
  }).filter(function (h) { return h && !/^(?:\/|%2f)|^\((?:local|localdb)\)$/i.test(h); });
  return hosts.every(function (h) { return /^(?:\[[0-9a-f:.]+\]|[\w.-]+)$/i.test(h); }) ? hosts : null;
}

/** O host do valor: '' = nesta maquina ou nao e endereco; null = nao deu para ler (e o texto pode ter a senha). */
function hostDe(nome, valor) {
  let v = String(valor).trim().replace(/^jdbc:/i, '');
  // o H2 e o HSQLDB moram no processo ou num arquivo, a nao ser com o endereco de um servidor
  const semEmbutido = v.replace(/^(?:h2|hsqldb):/i, '');
  if (semEmbutido !== v && !/^[a-z]+:\/\//i.test(semEmbutido)) return '';
  v = semEmbutido;
  if (/^derby:(?!\/\/)/i.test(v)) return ''; // o Derby so tem servidor na forma derby://
  if (!v || /^(?:sqlite|file)[\w+]*:/i.test(v)) return '';
  let hosts;
  if (/:\/\//.test(v)) {
    // o do SQL Server leva as opcoes, e a senha, depois do ;
    // o ; sem chave= depois e da senha que vem antes do @ (sqlserver://usuario:se;nha@host)
    let corte = /^(?:jtds:)?sqlserver:/i.test(v) ? v.indexOf(';') : -1;
    if (corte !== -1 && !/^;(?:[\w ]+=|\s*(?:;|$))/.test(v.slice(corte))) corte = -1;
    const opcoes = corte === -1 ? '' : v.slice(corte);
    // um @ depois do host quer dizer que a senha tem caractere solto, e o que se leu e pedaco dela
    const m = /^[a-z][\w+.:-]*:\/\/(?:[^@\/?#\s]*@)?(\[[0-9a-f:.]+\]|[\w.-]*)((?:\\[\w$]+)?(?::\d+)?(?:,[^\/?#@\s]*)?)([\/?#][^@]*)?$/i
      .exec(corte === -1 ? v : v.slice(0, corte));
    if (!m) return null;
    // o driver tenta todos: os depois da virgula, o ?host= do Postgres e o serverName (ou server) do SQL Server
    hosts = daLista([m[1] + m[2]].concat((String(m[3]).match(/[?&]host(?:addr)?=[^&#]*/gi) || [])
      .concat(opcoes.match(/;\s*server(?:name)?\s*=[^;]*/gi) || [])
      .map(function (q) { return q.slice(q.indexOf('=') + 1); })).join(','));
  } else if (/HOST$/i.test(nome)) hosts = daLista(v);
  else {
    // o : e o do PDO (mysql:host=x)
    const m = /(?:^|[;:\s])(host(?:addr)?|server|data ?source)\s*=\s*['"]?([^;\s'"]+)/i.exec(v);
    if (!m) return /[=@$]/.test(v) ? null : '';
    let lista = m[2];
    if (/^data/i.test(m[1])) { // o arquivo do SQLite, ou o //host:porta/servico do Oracle
      if (/^(?::memory:|file:|[a-z]:[\\/]|\/(?!\/)|~|\|)|^\.\.?\/|\.(?:db3?|sqlite3?|mdf)$/i.test(lista)) return '';
      lista = lista.replace(/^\/\//, '').replace(/\/.*$/, '');
    }
    hosts = daLista(lista);
  }
  return hosts && (hosts.map(deFora).filter(Boolean)[0] || '');
}

/** Cada comando de teste da linha, com a pasta, os .env e as variaveis do comando que valem para ele. */
function testesDaLinha(comando, ps, cwd, casa) {
  const doShell = {};
  const testes = [];
  let pasta = cwd;
  const noDisco = function (p) {
    return estiloShell.caminhoDoShell(p.replace(/^~(?=$|[\\/])/, function () { return casa || os.homedir(); }), pasta);
  };
  estiloShell.comandosSimples(comando, ps).forEach(function (cmd) {
    const p = estiloShell.programa(cmd);
    const dele = {};
    const w = cmd.palavras;
    if (cmd.ps && w.length === 3 && w[1].t === '=' && /^\$env:\w+$/i.test(w[0].t)) dele[w[0].t.slice(5)] = w[2].t;
    w.forEach(function (x) { const m = ATRIBUICAO.exec(x.t); if (m) dele[m[1]] = m[2]; });
    Object.keys(dele).forEach(function (n) { dele[n] = { valor: dele[n], onde: 'no comando' }; });
    if (cmd.ps || (p && FICA.test(p.nome))) Object.assign(doShell, dele);
    if (p && /^(?:cd|pushd|set-location)$/i.test(p.nome) && p.args.length) {
      pasta = path.resolve(pasta, noDisco(p.args[p.args.length - 1].t));
    }
    if (!ehTeste(cmd)) return;
    const citados = w.map(function (x) { return x.t.replace(/^-[\w-]*=/, ''); })
      .filter(function (t) { return /(?:^|[\\/])\.env[\w.-]*$/i.test(t); })
      .map(function (t) { return { rel: t, abs: noDisco(t) }; });
    // o dotenv fica com o primeiro arquivo que define; o --env-file do node, com o ultimo
    if (!w.some(function (x) { return /^--env-file(?:-if-exists)?(?:=|$)/.test(x.t); })) citados.reverse();
    testes.push({ pasta: pasta, noComando: Object.assign({}, doShell, dele), arquivos: citados.length ? citados
      : ['.env', '.env.test', '.env.test.local'].map(function (f) { return { rel: f, abs: f }; }) });
  });
  return testes;
}

/** As variaveis de banco de um teste que apontam para fora, e os .env que nao se leram. */
function julgar(teste, env) {
  const naoLidos = [];
  const vars = {};
  teste.arquivos.forEach(function (a) { Object.assign(vars, lerEnv(teste.pasta, a, naoLidos)); });
  Object.keys(env).forEach(function (n) { vars[n] = { valor: env[n], onde: 'no ambiente' }; });
  Object.assign(vars, teste.noComando);
  const achados = [];
  // a variavel com TEST no nome e o banco que o projeto separou para o teste; cobre so a de mesmo nome sem o TEST
  const nomes = Object.keys(vars).filter(function (n) { return DE_BANCO.test(n); });
  const cobertos = nomes.filter(function (n) { return SEPARADO.test(n); })
    .map(function (n) { return n.replace(SEPARADO, '$1').toUpperCase(); });
  for (const n of nomes) {
    if (SEPARADO.test(n) || cobertos.indexOf(n.toUpperCase()) !== -1) continue;
    const valor = vars[n].valor.replace(/\$\{?(\w+)\}?/g, function (m, v) { return vars[v] ? vars[v].valor : m; });
    const host = hostDe(n, valor);
    if (host !== '') achados.push({ nome: n, onde: vars[n].onde, host: host });
  }
  return { achados: achados, naoLidos: naoLidos };
}

/** O que os comandos de teste usariam: { achados: [{ nome, onde, host }], naoLidos: [arquivo] }, ou null se nao ha teste. */
function conferir(comando, ps, cwd, env) {
  const testes = testesDaLinha(comando, ps, cwd, env.HOME);
  if (!testes.length) return null;
  const achados = new Map();
  const naoLidos = new Set();
  testes.forEach(function (t) {
    const r = julgar(t, env);
    r.achados.forEach(function (a) { achados.set(a.nome + '|' + a.onde + '|' + a.host, a); });
    r.naoLidos.forEach(function (f) { naoLidos.add(f); });
  });
  return { achados: Array.from(achados.values()), naoLidos: Array.from(naoLidos) };
}

function aviso(r) {
  if (!r || !(r.achados.length || r.naoLidos.length)) return null;
  const fora = r.achados.some(function (a) { return a.host; });
  const linhas = r.achados.slice(0, MAXIMO_NO_AVISO).map(function (a) {
    return '  - ' + a.nome + ' (' + a.onde + '): ' + (a.host ? 'host ' + a.host.slice(0, 120) : 'nao consegui ler o host');
  }).concat(r.naoLidos.slice(0, MAXIMO_NO_AVISO).map(function (f) { return '  - ' + f + ': nao consegui ler o arquivo'; }));
  const resto = Math.max(0, r.achados.length - MAXIMO_NO_AVISO) + Math.max(0, r.naoLidos.length - MAXIMO_NO_AVISO);
  if (resto) linhas.push('  - e mais ' + resto);
  return [fora ? 'sworn - este comando roda teste com o banco apontado para fora desta maquina:'
    : 'sworn - este comando roda teste, e nao deu para conferir se o banco e desta maquina:']
    .concat(linhas, 'Teste costuma apagar e recriar dado, e o que esta em .env vale se o teste o ler. Faca assim: ' +
      'confirme que esse banco e so de teste; se nao for, pare o comando e aponte a variavel para um banco local. ' +
      'Este aviso sai uma vez por sessao.').map(asciiEmUmaLinha).join('\n');
}

/** A saida do PreToolUse para esta entrada; null = nada a dizer. Uma vez por sessao o aviso de banco de fora; o de "nao
 *  consegui ler" tambem sai uma vez, e nao gasta o outro. Nunca lanca. */
function doGancho(e) {
  let texto;
  let forte = false;
  let dito;
  try {
    const comando = (e.tool_input || {}).command;
    if (typeof comando !== 'string' || !comando) return null;
    dito = estado.ler(e.session_id).avisouBancoDeFora;
    if (dito === true) return null;
    const r = conferir(comando, e.tool_name === 'PowerShell', e.cwd || process.cwd(), process.env);
    texto = aviso(r);
    forte = !!texto && r.achados.some(function (a) { return a.host; });
  } catch (err) { // fail-open, mas dito: quem roda o teste precisa saber que ninguem olhou
    texto = 'sworn - nao consegui conferir se este comando usa banco de fora da maquina (' +
      asciiEmUmaLinha(err && (err.code || err.name)) + '). Se ele roda teste, confira a variavel do banco.';
  }
  if (!texto || (dito && !forte)) return null;
  try {
    estado.alterar(e.session_id, function (s) { s.avisouBancoDeFora = forte || 'fraco'; return s; });
  } catch (err) { /* fail-open (so a marca): estado fora do ar, o aviso repete */ }
  return { systemMessage: texto, hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: texto } };
}

module.exports = { conferir, hostDe, aviso, doGancho };
