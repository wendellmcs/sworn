'use strict';
const fs = require('node:fs');
const path = require('node:path');
const git = require('./git.js');
const estado = require('./estado.js');
const { ascii } = require('./escopo.js');

/**
 * Item 7 do radar (D956): a area quente pelo git. O arquivo que mudou em muitos dos ultimos commits costuma concentrar
 * defeito; na 1a edicao dele na sessao, o portao do escopo (portao-escopo.js, comRota, so nas saidas que permitem)
 * junta uma linha ao additionalContext. So aviso: nunca nega, e qualquer falha tira o aviso. E um proxy (a contagem de
 * commits, nao o defeito medido), e o texto diz isso.
 *
 * O historico (`git log -n COMMITS_LIDOS`, sem os merges) se le uma vez por sessao e por repositorio (o da raiz e os que
 * moram dentro do projeto) e fica no estado (`areaQuente`, pela pasta do repositorio; '.' e a raiz); cada arquivo avisa
 * uma vez (`quentesAvisadas`, o molde do aviso-leitura.js). Fica calado: sem projeto.json, com "avisoDeAreaQuente": false,
 * em texto, dado ou configuracao (md, json, yaml...), em lockfile e gerado, no caminho absoluto ou fora da raiz, e
 * quando o git falha ou passa do prazo (a edicao seguinte tenta de novo com menos commits, ate TENTATIVAS por
 * repositorio). Com o estado que nao grava, tambem calado, sem a marca nao ha "uma vez por arquivo"; o `git log` roda
 * entao a cada edicao (o caso raro paga ate o PRAZO_DO_GIT_MS por edicao, nunca muda a decisao).
 */
const COMMITS_LIDOS = 500;
// Quente: o arquivo esta em pelo menos 5% dos commits lidos e em pelo menos 10 deles (o piso tira o repositorio novo,
// onde 3 commits de 20 ja dariam 15%).
const FRACAO_MINIMA = 0.05;
const COMMITS_MINIMOS = 10;
// Os mais mexidos guardados no estado; o resto nao avisa (o estado nao cresce sem fim num repositorio enorme).
const TETO_DE_QUENTES = 200;
// Teto da lista dos ja avisados na sessao, como o TETO_DA_LISTA do aviso-leitura.js.
const TETO_DE_AVISADOS = 200;
const PRAZO_DO_GIT_MS = 3000;
// A maquina ocupada passa do prazo numa leitura e nao na seguinte: uma falha so ja calou a sessao inteira em 4 das 5
// sessoes medidas em 2026-12-19. Cada nova tentativa le menos commits: o repositorio de 570 MB em objetos soltos nunca
// cabia no prazo com 500. O teto limita a espera a 9 s por repositorio na sessao.
const COMMITS_POR_TENTATIVA = [COMMITS_LIDOS, 200, 100];
const TENTATIVAS = COMMITS_POR_TENTATIVA.length;
const SAIDA_DO_GIT_BYTES = 32 * 1024 * 1024;

// Texto, dado e configuracao: mudam a cada versao (o manifesto, o changelog) sem dizer nada do risco do codigo.
const NAO_CONTA = /\.(?:md|markdown|txt|rst|adoc|json|jsonc|json5|ya?ml|toml|lock|xml|csv|tsv|svg|ini|cfg|conf|env|map)$/i;
// A configuracao do git e as listas de ignorados (.gitignore, .npmignore...).
const DO_REPOSITORIO = /(?:^|\/)\.(?:git[a-z]+|[a-z]+ignore|editorconfig)$/i;
// O lockfile que a 1a lista nao pega (os outros terminam em .json, .yaml ou .lock) e o arquivo gerado (minificado,
// pasta de saida do build).
const LOCKFILE = /(?:^|\/)(?:bun\.lockb|go\.sum)$/i;
const GERADO = /(?:\.min\.[a-z0-9]+$|(?:^|\/)(?:dist|build|out|coverage|node_modules|vendor)\/)/i;

/** O caminho conta para a area quente? `rel` em barra normal, relativo a raiz. */
function conta(rel) {
  return !NAO_CONTA.test(rel) && !DO_REPOSITORIO.test(rel) && !LOCKFILE.test(rel) && !GERADO.test(rel);
}

/**
 * A chave do caminho: barra normal, o acento numa forma so (NFC: o macOS pode dar o nome decomposto) e, no Windows e
 * no macOS (disco sem caixa), em minusculas.
 */
function chave(rel) {
  const barra = String(rel).replace(/\\/g, '/').normalize('NFC');
  return process.platform === 'win32' || process.platform === 'darwin' ? barra.toLowerCase() : barra;
}

/**
 * Le o historico de `cwd` e devolve `{ total, quentes: [[chave, commits], ...] }` (os quentes, do mais mexido ao
 * menos, ate o TETO_DE_QUENTES), ou null quando o git falha, passa do prazo ou nao ha commit. `--relative`: o caminho
 * vem relativo a `cwd` (a raiz do projeto pode ser subpasta do repositorio), e o de fora dela nao vem. `-- .`: so os
 * commits que tocam `cwd` entram no total; sem isso, num repositorio com varios projetos, o denominador seria o
 * repositorio inteiro e nenhum arquivo do projeto chegaria aos 5%. `--no-merges`: o merge nao lista arquivo com
 * --name-only, e contado no total so baixaria a fracao de todos.
 */
function lerHistorico(cwd, opcoes) {
  const o = opcoes || {};
  const bruto = git.correr(cwd, ['log', '-n', String(o.commits || COMMITS_LIDOS), '-z', '--relative', '--name-only', '--no-renames',
    '--no-merges', '--format=%x01', '--', '.'], { timeout: o.timeout || PRAZO_DO_GIT_MS, maxBuffer: SAIDA_DO_GIT_BYTES });
  if (bruto === null) return null;
  const contagem = new Map();
  let total = 0;
  let doCommit = null;
  for (const peca of bruto.split('\0')) {
    const p = peca.replace(/^\n+/, '');
    if (!p) continue;
    if (p === '\x01') { total++; doCommit = new Set(); continue; }
    if (!doCommit || !conta(p)) continue;
    const k = chave(p);
    if (doCommit.has(k)) continue;
    doCommit.add(k);
    contagem.set(k, (contagem.get(k) || 0) + 1);
  }
  if (!total) return null;
  return { total: total, quentes: escolher(contagem, total) };
}

/**
 * Os quentes de uma contagem (Map chave -> commits) sobre `total` commits: no piso ou acima dele, do mais mexido ao
 * menos (o empate pela chave), ate o TETO_DE_QUENTES.
 */
function escolher(contagem, total) {
  const piso = Math.max(COMMITS_MINIMOS, Math.ceil(total * FRACAO_MINIMA));
  return Array.from(contagem).filter(function (par) { return par[1] >= piso; })
    .sort(function (a, b) { return b[1] - a[1] || (a[0] < b[0] ? -1 : 1); })
    .slice(0, TETO_DE_QUENTES);
}

/**
 * O historico de um repositorio guardado no estado: `{ total, quentes }` se tem a forma certa; `{ falhas: n }` quando o
 * git so falhou ate aqui nesta sessao (0: nunca se leu, ou o estado veio torto).
 */
function historicoDoEstado(v) {
  if (!v) return { falhas: 0 };
  if (!Number.isInteger(v.total) || v.total < 1 || !Array.isArray(v.quentes)) return { falhas: v.falhas > 0 ? v.falhas : 0 };
  const quentes = v.quentes.filter(function (par) {
    return Array.isArray(par) && typeof par[0] === 'string' && Number.isInteger(par[1]) && par[1] > 0;
  });
  return { total: v.total, quentes: quentes };
}

/**
 * A pasta, relativa a `cwd`, do repositorio mais perto do arquivo `rel`, ou '' quando nao ha outro dentro do projeto. O
 * historico da raiz nao lista o arquivo de um repositorio de dentro, e sem isto ele nunca avisaria.
 */
function repositorioDe(cwd, rel) {
  for (let d = path.posix.dirname(rel); d !== '.'; d = path.posix.dirname(d)) {
    if (fs.existsSync(path.join(cwd, d, '.git'))) return d;
  }
  return '';
}

function soTextos(v) {
  return Array.isArray(v) ? v.filter(function (x) { return typeof x === 'string'; }) : [];
}

/** O texto do aviso (ASCII). */
function aviso(rel, commits, total) {
  return 'sworn (area quente, so aviso: a edicao passou): ' + ascii(rel) + ' mudou em ' + commits + ' dos ' + total +
    ' ultimos commits (' + Math.round(commits * 100 / total) + '%). E um indicio (proxy) de risco: arquivo que muda ' +
    'muito costuma concentrar defeito, mas nenhum defeito foi achado. Leia o teste que cobre o trecho antes de mexer e ' +
    'rode-o depois; se nenhum teste cobre, escreva um.';
}

/**
 * O aviso da area quente para a edicao de `alvo` (relativo a `cwd`, a raiz do projeto), ou null. Grava no estado da
 * `sessao` o historico (1a vez) e a marca do arquivo avisado. Nunca lanca.
 */
function avisoDaEdicao(sessao, cwd, alvo, projeto, opcoes) {
  try {
    if (!projeto || projeto.avisoDeAreaQuente === false) return null;
    if (typeof alvo !== 'string' || !alvo || path.win32.isAbsolute(alvo)) return null; // a regra do win32 cobre as duas barras e a letra do disco
    const rel = alvo.replace(/\\/g, '/');
    if (rel === '..' || rel.startsWith('../') || !conta(rel)) return null;
    const k = chave(rel);
    const s = estado.ler(sessao);
    if (soTextos(s.quentesAvisadas).indexOf(k) !== -1) return null;
    const repo = repositorioDe(cwd, rel);
    const kRepo = chave(repo) || '.';
    let historico = historicoDoEstado(s.areaQuente && s.areaQuente[kRepo]);
    const novo = !historico.quentes;
    if (novo && historico.falhas >= TENTATIVAS) return null;
    // atalho: o historico se le uma vez por sessao, sem conferir o HEAD. limite: os commits desta sessao nao entram na conta (poucos contra 500).
    // trocar quando: uma sessao longa passar a commitar o bastante para mudar quem e quente.
    if (novo) {
      const commits = ((opcoes && opcoes.commits) || COMMITS_POR_TENTATIVA)[historico.falhas];
      historico = lerHistorico(path.join(cwd, repo), Object.assign({}, opcoes, { commits: commits })) || { falhas: historico.falhas + 1 };
    }
    const kNoRepo = repo ? k.slice(kRepo.length + 1) : k;
    const par = historico.quentes && historico.quentes.find(function (q) { return q[0] === kNoRepo; });
    let avisar = false;
    estado.alterar(sessao, function (x) {
      if (novo) {
        // outra edicao pode ter gravado enquanto esta lia o git: a falha nao apaga o historico dela, e soma na conta dela
        const guardado = x.areaQuente && typeof x.areaQuente === 'object' ? x.areaQuente : {}, atual = historicoDoEstado(guardado[kRepo]);
        if (historico.quentes || !atual.quentes) x.areaQuente = Object.assign({}, guardado, { [kRepo]: historico.quentes ? historico : { falhas: atual.falhas + 1 } });
      }
      if (!par) return x;
      const lista = soTextos(x.quentesAvisadas);
      if (lista.indexOf(k) !== -1) return x; // outra edicao ao mesmo tempo ja avisou
      x.quentesAvisadas = lista.concat([k]).slice(-TETO_DE_AVISADOS);
      avisar = true;
      // D960: o aviso fica em aberto ate um teste rodar no turno (acerto) ou o turno fechar sem ele (falso alarme)
      x.avisosEmAberto = require('./acerto.js').avisado(x, 'area_quente', [k]);
      return x;
    });
    return avisar ? aviso(rel, par[1], historico.total) : null;
  } catch (err) { return null; } // fail-open: o aviso nunca muda a decisao
}

module.exports = { avisoDaEdicao, lerHistorico, escolher, conta, chave, COMMITS_LIDOS, FRACAO_MINIMA, COMMITS_MINIMOS, TENTATIVAS, TETO_DE_QUENTES, TETO_DE_AVISADOS };
