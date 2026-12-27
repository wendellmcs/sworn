'use strict';
// O que entra de fato no commit do comando, para as conferencias do aviso que olham alem do diff (aviso-commit-config.js,
// aviso-commit-falta.js). O levantamento do segredo le TODOS os mudados quando ha um `git add` (la, sobrar e seguro);
// aqui a sobra seria falso alarme, entao o que o add nao pega sai.
const fs = require('node:fs');
const path = require('node:path');
const git = require('./git.js');
const commit = require('./commit.js');
const segredo = require('./segredo-commit.js');
const shell = require('./estilo-shell.js');

const ARQUIVO_MAX = 1024 * 1024;
const SAIDA_MAX = 32 * 1024 * 1024;
const CODIGO = /\.(?:[cm]?[jt]sx?|py|go|rb|java|kts?|rs|cs|php|swift|c|cc|cpp|h|hpp|vue|svelte|dart|scala|sh|ps1)$/i;

function ehCodigo(rel) { return CODIGO.test(rel); }

function real(p) {
  try { return fs.realpathSync.native(p); } catch (e) { return path.resolve(p); } // fail-open: o caminho como veio
}

/** Como o real, mas o fim que nao existe (o nome apagado, o curinga) fica como veio. */
function realAcima(p) {
  const acima = path.dirname(p);
  return acima === p || fs.existsSync(p) ? real(p) : path.join(realAcima(acima), path.basename(p));
}

const COLCHETE = '\uE000'; // o "[" do nome da pasta atual, que e literal: so o que se digita e curinga
const CURINGAS_MAX = 3; // cada um multiplica o tempo da expressao no caminho comprido

/** So o disco do Windows e do Mac junta `A.js` e `a.js`. */
function semCaixa(t) { return /^(?:win32|darwin)$/.test(process.platform) ? t.toLowerCase() : t; }

/** As palavras que o bash faz das chaves (`a{b,{c,d}}`); `{1..3}` vira `*`. null quando sao demais. */
function chaves(palavra) {
  if (palavra.split('{').length > 7) return null;
  const t = palavra.replace(/\{[^{}]*\.\.[^{}]*\}/g, '*');
  const m = /\{([^{}]*,[^{}]*)\}/.exec(t);
  if (!m) return [t];
  const partes = m[1].split(',').map(function (x) { return chaves(t.slice(0, m.index) + x + t.slice(m.index + m[0].length)); });
  return [].concat.apply([], partes);
}

/** O teste do caminho com curinga (`*`, `?`, `[ab]`), que pega tambem o que esta dentro da pasta; ou null (curingas
 *  demais). `cru` e o glob sem aspas, que o bash expande: nao atravessa a barra nem casa o ponto inicial. */
function doCuringa(rel, cru) {
  let largos = 0;
  const re = rel.replace(/\*+|\?|\[[^\]]+\]|[^\w/]/g, function (p, i) {
    if (!/^(?:\*|\?|\[.)/.test(p)) return '\\' + (p === COLCHETE ? '[' : p);
    const oculto = cru && (i === 0 || rel[i - 1] === '/') ? '(?!\\.)' : '';
    if (p[0] !== '*') return oculto + (cru ? '[^/]' : '.');
    largos++;
    return oculto + (cru ? '[^/]*' : '.*');
  });
  return largos > CURINGAS_MAX ? null : new RegExp('^' + re + '(?:/.*)?$');
}

/** O curinga sem aspas casa algo no disco? O que nao casa chega cru ao git, que atravessa a barra. */
function bashAcha(pasta, partes) {
  if (!partes.length) return true;
  const re = doCuringa(partes[0], true);
  try {
    return !re || fs.readdirSync(pasta).some(function (n) { return re.test(semCaixa(n)) && bashAcha(path.join(pasta, n), partes.slice(1)); });
  } catch (e) { return false; } // fail-open: o que nao se lista vale como o git le, que pega mais
}

/**
 * A funcao pega(rel, novo): algum dos `adds` (as chamadas do `git add`) leva `rel`? O add com caminho que so o shell sabe ($X, ~, :(...))
 * ou de uma pasta que nao se resolveu conta como pegando tudo: na duvida, o arquivo esta no commit, e as linhas dele se
 * conferem.
 */
function cobertura(adds, ferramenta, cwd, topo, tudoDoDisco) {
  const regras = [];
  adds.forEach(function (add) {
    const daqui = commit.topo(commit.pastaNoDisco(add.pasta, cwd));
    const regra = { tudo: daqui === null, soRastreados: false, caminhos: [] };
    if (daqui !== null && daqui !== topo) return; // o add de outro repositorio
    const pasta = real(commit.pastaNoDisco(add.pasta, cwd));
    const raiz = real(topo);
    const daRaiz = path.relative(raiz, pasta).replace(/\[/g, COLCHETE);
    let grava = true;
    let fim = false;
    let semCaminho = false;
    add.args.forEach(function (a) {
      const t = a.t;
      if (!fim && t === '--') { fim = true; return; }
      if (!fim && /^-/.test(t)) {
        if (/^(?:--(?:d|ref)|-[a-zA-Z]*n)/.test(t)) grava = false; // --dry-run e --refresh nao poem nada no indice
        else if (/^(?:--inten|-[a-zA-Z]*N)/.test(t)) grava = tudoDoDisco; // o -N so marca o nome: o conteudo entra no commit -a
        else if (/^--pathspec-fr/.test(t)) regra.tudo = true;
        else if (/^(?:--update|-[a-zA-Z]*u[a-zA-Z]*)$/.test(t)) { regra.soRastreados = true; semCaminho = true; }
        else if (/^(?:--all?|--no-ignore-removal|-[a-zA-Z]*A[a-zA-Z]*)$/.test(t)) semCaminho = true;
        return;
      }
      if (/[$`]|^[~:]/.test(t)) { regra.tudo = true; return; }
      const cru = !a.q && !/powershell/i.test(ferramenta);
      // com aspas so num pedaco ("src"/{a,b}.js) o bash ainda abre as chaves: valem as duas leituras
      const abertas = /powershell/i.test(ferramenta) ? [] : chaves(t);
      if (!abertas) { regra.tudo = true; return; }
      (cru ? abertas : abertas.concat(t)).forEach(function (p) {
        const abs = path.resolve(raiz, daRaiz, shell.caminhoDoShell(p, cwd));
        const fora = function (r) { return r === '..' || r.startsWith('../') || path.isAbsolute(r); };
        const naRaiz = function (a) { return path.relative(raiz, a).split(path.sep).join('/'); };
        let rel = naRaiz(abs);
        // o absoluto que passa por um link (/tmp/repo no Mac): o git segue o link; o do proprio arquivo so por ultimo
        if (fora(rel)) rel = [path.join(realAcima(path.dirname(abs)), path.basename(abs)), realAcima(abs)].map(naRaiz).find(function (r) { return !fora(r); });
        // fora daqui: o git recusa o add inteiro
        if (rel === undefined) { if (daqui !== null) grava = false; return; }
        if (rel === '') { regra.tudo = true; return; }
        const marcado = semCaixa(rel);
        let re = null;
        if (/[*?[]/.test(rel)) {
          re = doCuringa(marcado, cru && bashAcha(topo, marcado.split('/')));
          if (!re) regra.tudo = true;
        }
        regra.caminhos.push({ lit: marcado.split(COLCHETE).join('['), re: re }); // o nome literal vale antes do curinga: `app/[id]` e uma pasta
      });
    });
    if (semCaminho && !regra.caminhos.length) regra.tudo = true;
    if (grava) regras.push(regra);
  });
  return function (rel, novo) {
    const r = semCaixa(rel).replace(/\/$/, '');
    return regras.some(function (g) {
      if (novo && g.soRastreados) return false;
      return g.tudo || g.caminhos.some(function (c) { return r === c.lit || r.startsWith(c.lit + '/') || (c.re !== null && c.re.test(r)); });
    });
  };
}

/** Os caminhos de um `git commit a.js`, que leva so eles, na forma de um add; ou null: leva o indice ou mais que eles. */
function caminhosDoCommit(g) {
  const fim = g.args.findIndex(function (a) { return a.t === '--'; });
  const antes = fim < 0 ? g.args : g.args.slice(0, fim);
  // -i, -a, -p e o --pathspec-from-file; o valor de outra opcao que se pareca com eles so desliga este corte
  if (g.escondido || antes.some(function (a) { return /^(?:--(?:inc|int|p|al)|-[a-zA-Z]*[iap])/.test(a.t); })) return null;
  const caminhos = antes.filter(function (a, i) {
    // a palavra depois de uma opcao pode ser o valor dela (-m x)
    return !/^-/.test(a.t) && segredo.levaONaoStaged(i && /^-/.test(antes[i - 1].t) ? [antes[i - 1], a] : [a]);
  }).concat(fim < 0 ? [] : g.args.slice(fim + 1));
  return caminhos.length ? { pasta: g.pasta, args: [{ t: '--', q: false }].concat(caminhos) } : null;
}

/**
 * { topo, args (os do git commit), linhas ([{ arquivo, linha, texto, removida }]), novos (Set dos que o HEAD nao tem),
 *   ponteiros (os repositorios aninhados que entram so como ponteiro), semDiff, pega, git(args), depois(rel) }, ou null.
 * O git roda com um prazo so para todas as conferencias, e lanca quando nao responde: quem chama diz que nao conferiu.
 */
function contexto(comando, ferramenta, cwd, leva) {
  const g = commit.chamadaGit(comando, ferramenta, 'commit');
  const topo = g && commit.topo(g.pasta ? commit.pastaNoDisco(g.pasta, cwd) : cwd);
  if (!g) return null;
  if (!topo) throw new Error('o git nao disse a raiz');
  const tudoDoDisco = segredo.levaONaoStaged(g.args);
  const commits = commit.commitsDoComando(comando, ferramenta);
  const ultimo = Math.max.apply(null, commits.map(function (c) { return c.ordem; }));
  const adds = commit.chamadasGit(comando, ferramenta, 'add').filter(function (a) { return a.ordem < ultimo; });
  const doAdd = cobertura(adds, ferramenta, cwd, topo, tudoDoDisco);
  const so = commits.map(caminhosDoCommit);
  const noCommit = so.every(Boolean) ? cobertura(so, ferramenta, cwd, topo, true) : function () { return true; };
  const pega = function (rel, novo) { return noCommit(rel, novo) && doAdd(rel, novo); };
  const diffs = Array.isArray(leva.diffs) ? leva.diffs : [];
  let linhas = [];
  const novos = new Set();
  const ponteiros = [];
  const doDisco = new Map();
  const noDisco = new Set();
  const naoLidos = new Set();
  diffs.forEach(function (d, i) {
    if (typeof d !== 'string') return;
    let lidas = segredo.linhasDoDiff(d, { removidas: true, combinado: true }).filter(function (l) {
      return noCommit(l.arquivo, false) && (i === 0 || tudoDoDisco || pega(l.arquivo, false));
    });
    if (i > 0) lidas.forEach(function (l) { noDisco.add(l.arquivo); });
    // o diff do disco parte do indice: a linha que o indice pos e ele tira nao fica no commit, nem como removida
    if (i === 1 && leva.donos && leva.donos[0] === leva.donos[1]) {
      const chave = function (l) { return l.arquivo + '\0' + l.linha; };
      const postas = new Set(linhas.filter(function (l) { return !l.removida; }).map(chave));
      const desfeitas = new Set(lidas.filter(function (l) { return l.removida && postas.has(chave(l)); }).map(chave));
      linhas = linhas.filter(function (l) { return l.removida || !desfeitas.has(chave(l)); });
      lidas = lidas.filter(function (l) { return !l.removida || !desfeitas.has(chave(l)); });
    }
    lidas.forEach(function (l) { linhas.push(l); });
    // pelo cabecalho: o arquivo vazio e o binario nao tem `---`/`+++`
    for (const m of d.matchAll(/^diff --git (.*?)\r?\nnew file mode (\d+)\r?$/gm)) {
      // `a/x b/x`: sem rename, os dois lados tem o mesmo tamanho
      const rel = segredo.caminhoDoCabecalho(m[1].slice((m[1].length + 1) / 2));
      if (!noCommit(rel, false) || i > 0 && !tudoDoDisco && !pega(rel, false)) continue;
      novos.add(rel);
      if (m[2] === '160000') ponteiros.push(rel);
    }
  });
  (Array.isArray(leva.novos) ? leva.novos : []).forEach(function (n) {
    if (!n || typeof n.texto !== 'string' || !pega(n.arquivo, true)) return;
    novos.add(n.arquivo);
    doDisco.set(n.arquivo, n.texto);
    const partes = n.texto.split('\n');
    if (partes[partes.length - 1] === '') partes.pop(); // a quebra do fim nao e linha, e o vazio nao tem nenhuma
    partes.forEach(function (t, i) { linhas.push({ arquivo: n.arquivo, linha: i + 1, texto: t.replace(/\r$/, '') }); });
  });
  (Array.isArray(leva.naoLidos) ? leva.naoLidos : []).forEach(function (n) {
    if (n && typeof n.arquivo === 'string' && pega(n.arquivo, true)) { novos.add(n.arquivo); naoLidos.add(n.arquivo); }
  });
  const fim = Date.now() + git.prazoDoCorrer();
  function rodar(args) {
    const resta = fim - Date.now();
    const r = resta > 0 ? git.rodar(topo, args, { timeout: resta, maxBuffer: SAIDA_MAX }) : null;
    if (!r || r.error || r.status === null) throw new Error('o git nao respondeu');
    return r;
  }
  return {
    topo: topo, args: g.args.map(function (a) { return a.t; }), linhas: linhas, novos: novos, ponteiros: ponteiros, pega: pega, git: rodar,
    semDiff: diffs.some(function (d) { return typeof d !== 'string'; }),
    /** O texto de `rel` como o commit o grava, ou null quando ele nao fica no commit. */
    depois: function (rel) {
      if (doDisco.has(rel)) return doDisco.get(rel);
      if (naoLidos.has(rel)) throw new Error('o arquivo novo nao foi lido');
      const abs = path.join(topo, rel);
      const st = noDisco.has(rel) || tudoDoDisco || pega(rel, false) ? fs.lstatSync(abs, { throwIfNoEntry: false }) : null;
      // apagado do disco: o commit leva a remocao, que o diff nao traz (--diff-filter=d) e o indice ainda nao sabe
      if (st === undefined) return null;
      if (noDisco.has(rel)) {
        if (st.isSymbolicLink()) return fs.readlinkSync(abs); // o git grava o caminho do alvo
        if (st.size > ARQUIVO_MAX) throw new Error('grande demais');
        return fs.readFileSync(abs, 'utf8');
      }
      const r = rodar(['show', ':' + rel]);
      if (git.ok(r)) return r.stdout;
      const s = rodar(['--literal-pathspecs', 'ls-files', '--', rel]);
      if (!git.ok(s) || s.stdout) throw new Error('o git nao leu o indice');
      return null;
    }
  };
}

module.exports = { contexto, ehCodigo };
