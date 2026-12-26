'use strict';
const fs = require('node:fs');
const path = require('node:path');
const glob = require('./glob.js');

/**
 * Caminho absoluto (ou relativo) do tool_input -> caminho relativo ao projeto, com barra normal.
 * Devolve null quando o arquivo esta fora do projeto ou quando nao ha caminho.
 */
function relativoAoProjeto(arquivo, cwd) {
  if (!arquivo || !cwd) return null;
  const abs = path.resolve(cwd, String(arquivo));
  const rel = path.relative(cwd, abs);
  if (rel === '' || saiDoProjeto(rel) || path.isAbsolute(rel)) return null;
  return glob.normalizar(rel);
}

/**
 * A2-09: o caminho relativo sobe para fora do projeto so quando comeca pelo segmento `..` inteiro. O arquivo
 * `..env` (ou a pasta `..cache/`) dentro do projeto tambem comeca por dois pontos e nao sai: com o
 * `startsWith('..')` ele virava "fora", e o portao de escopo o deixava passar sem conferir. O segmento termina na
 * barra `/` ou no separador do sistema (`sep`, o `path.sep` quando nao vem): no Linux e no macOS a barra invertida e
 * letra do nome, e `..\notas` e um arquivo de dentro. O `sep` so vem no teste, para conferir os dois sistemas.
 */
function saiDoProjeto(rel, sep) {
  const s = sep || path.sep;
  return rel === '..' || rel.startsWith('../') || rel.startsWith('..' + s);
}

// A2-07: a worktree do subagente isolado (isolation: worktree) que o Claude Code cria dentro do projeto. Sem /i: o
// Claude Code a cria em minusculas, e a pasta `.Claude/Worktrees/` do usuario (Linux) nao vira o caminho de dentro dela
const WORKTREE_DO_CLAUDE = /^(\.claude\/worktrees\/[^/]+)\/(.+)$/;

/**
 * A2-07: o caminho relativo `rel` (barra normal) de um arquivo dentro de uma worktree do Claude Code
 * (`.claude/worktrees/<nome>/...`) -> `{ pasta, rel }`: a pasta da worktree e o caminho dentro dela, que e o mesmo
 * do arquivo no projeto. A worktree nao leva o `.claude/sworn/` (o git o ignora), e o portao acha o projeto acima dela:
 * sem isto, todo arquivo da worktree caia fora do escopo. O que fica no `.claude/` da propria worktree nao se troca
 * (o escopo dela nao e o que vale), e o resto devolve null.
 */
function naWorktreeDoClaude(rel) {
  const m = WORKTREE_DO_CLAUDE.exec(typeof rel === 'string' ? rel : '');
  if (!m || /^\.claude(\/|$)/i.test(m[2])) return null;
  return { pasta: m[1], rel: m[2] };
}

/**
 * F2-21 (D334): o arquivo esta dentro do projeto pelo caminho REAL? Resolve o link dos dois lados
 * (`realpath` do arquivo e do cwd) quando o arquivo existe: um link dentro do projeto que aponta para
 * fora da falso, e o projeto aberto por link com o arquivo pelo caminho real da verdadeiro. Arquivo que
 * ainda nao existe nao tem caminho real, e vale o caminho escrito. Vazio, nao-texto e o proprio projeto
 * dao falso.
 *
 * E uma funcao a parte de proposito: o portao de escopo depende do `relativoAoProjeto`, que fica lexico
 * (resolver link ali deixaria passar sem portao o arquivo que ja existe atras de um link). Esta serve so
 * a quem LE o arquivo e precisa saber se o conteudo e de dentro: a reinjecao do plano ativo.
 */
function dentroPeloCaminhoReal(arquivo, cwd) {
  if (typeof arquivo !== 'string' || arquivo === '' || !cwd) return false;
  const abs = path.resolve(cwd, arquivo);
  let rel;
  try {
    rel = path.relative(fs.realpathSync(cwd), fs.realpathSync(abs));
  } catch (e) {
    return relativoAoProjeto(arquivo, cwd) !== null;
  }
  return !(rel === '' || saiDoProjeto(rel) || path.isAbsolute(rel));
}

/**
 * P3.2 (seguranca): um repositorio clonado pode trazer um link simbolico no lugar de `.sworn/`, de `.claude/sworn/` ou
 * de um arquivo deles, e os ganchos, que gravam sozinhos, escreveriam no alvo, fora do projeto. Percorre cada pedaco de
 * `rel` sob a `raiz` e devolve true quando a gravacao sairia do projeto (ou entraria no `.git` dele) por um link que
 * veio no repositorio. O link que o git nao conhece e do dono (a pasta de configuracao que ele liga de proposito) e
 * passa; sem resposta do git (pasta de um .zip, git ausente) nao da para saber de quem ele e, e nao grava. O .zip aberto
 * dentro de um repositorio do dono, ou com um `git init` sem `git add`, responde como o link do dono, e passa. Sem link
 * no caminho, que e o caso comum, nenhum processo roda.
 * atalho: confere antes da escrita, nao no instante dela.
 * limite: guarda contra o link que veio no clone, nao contra quem troca o arquivo entre as duas chamadas.
 * trocar quando: o Node tiver O_NOFOLLOW no Windows.
 */
function linkLevaParaFora(raiz, rel) {
  let p = raiz;
  for (const parte of glob.normalizar(rel).split('/')) {
    p = path.join(p, parte);
    let st;
    try { st = fs.lstatSync(p); } catch (e) { return false; } // nao existe (nada a seguir) ou a propria escrita falha
    if (st.isSymbolicLink() && saiPeloAlvo(raiz, p) && !ligadoPeloDono(p)) return true;
  }
  return false;
}

function saiPeloAlvo(raiz, link) {
  try {
    const rel = path.relative(fs.realpathSync.native(raiz), alvoReal(link, 64));
    return saiDoProjeto(rel) || path.isAbsolute(rel) || /^\.git(?:[\\/]|$)/i.test(rel);
  } catch (e) {
    return true; // links em roda, `..` depois de um nome ou pasta que nao se le: nao da para ver onde a escrita cairia
  }
}

/**
 * O caminho real de `p`, tambem quando o fim dele ainda nao existe: e ali que a escrita o criaria. O `.native` devolve o
 * nome inteiro (`GIT~1` e o `.git` pelo nome curto do Windows) e segue o link como o sistema segue.
 */
function alvoReal(p, passos) {
  try { return fs.realpathSync.native(p); } catch (e) {
    const pai = path.dirname(p);
    if (pai === p || passos === 0) throw e;
    const aqui = path.join(alvoReal(pai, passos - 1), path.basename(p));
    let destino;
    try { destino = fs.readlinkSync(aqui); } catch (semLink) {
      if (semLink.code === 'ENOENT') return aqui;
      throw semLink;
    }
    // `d/../x` com `d` sendo link: cada sistema sobe de um lugar (da pasta do link ou da do alvo)
    const partes = destino.split(/[\\/]+/).filter(function (x) { return x !== '' && x !== '.'; });
    const nome = partes.findIndex(function (x) { return x !== '..'; });
    if (nome !== -1 && partes.includes('..', nome)) throw new Error('.. depois de um nome em ' + destino);
    return alvoReal(path.resolve(path.dirname(aqui), destino), passos - 1);
  }
}

/** O git responde que nao conhece o link. `icase`: no Windows e no macOS o `.SWORN` versionado atende por `.sworn`. */
function ligadoPeloDono(link) {
  return require('./git.js').correr(path.dirname(link), ['ls-files', '--', ':(icase,literal)' + path.basename(link)]) === '';
}

/** O caminho absoluto de `rel` para gravar; lanca (code ELINKFORA, traduzido no texto.js) quando o link leva para fora. */
function paraGravar(raiz, rel) {
  if (linkLevaParaFora(raiz, rel)) {
    throw Object.assign(new Error(rel + ' passa por um link que leva para fora do projeto e pode ter vindo no repositorio'),
      { code: 'ELINKFORA' });
  }
  return path.join(raiz, rel);
}

/**
 * Pendencia #10 (s372, 0.40.0): apaga a pasta `dir` inteira. No Windows (Node 24) o `fs.rmSync` recursivo volta SEM
 * erro e deixa a pasta quando o caminho tem acento ("sworn cicatriz ação-" ficava a cada rodada da suite). O
 * `rmSync` roda como antes, com `recursive` e `force` e o que vier em `opcoes` (maxRetries, retryDelay), e o erro
 * dele sobe igual (quem chama ja trata o EBUSY). Se ele voltou e a pasta ficou, o resto sai item por item: o link e a
 * juncao saem sem seguir o alvo, e o item que sumiu no meio (outro processo o apagou) conta como apagado, como no
 * `force`. O outro erro desse passo tambem sobe. Caminho vazio ou que nao e texto e recusado antes de tocar o disco:
 * o '' viraria a pasta atual. `fs.rmSync` e lido na hora da chamada: o teste o troca.
 */
function apagarPasta(dir, opcoes) {
  if (typeof dir !== 'string' || dir.trim() === '') throw new TypeError('apagarPasta: caminho vazio ou invalido');
  fs.rmSync(dir, Object.assign({}, opcoes, { recursive: true, force: true }));
  apagarItemPorItem(dir); // sem existsSync: ele segue o link, e o de alvo sumido ficava
}

/**
 * D1006: apaga UM arquivo; o que ja nao existe conta como apagado. No Windows (Node 24) o `fs.rmSync` de arquivo tambem
 * volta SEM erro e sem apagar nada quando o caminho tem acento: a trava do estado nunca se soltava. O unlink apaga, e o
 * erro dele (arquivo preso) sobe.
 */
function apagarArquivo(arquivo) {
  try { fs.unlinkSync(arquivo); } catch (e) { if (!e || e.code !== 'ENOENT') throw e; }
}

/** A poda: apaga cada arquivo da lista. O que nao se apaga (preso por outro programa) fica, sem segurar os outros. */
function apagarOsQueDer(arquivos) {
  for (const a of arquivos) { try { apagarArquivo(a); } catch (e) { /* a poda seguinte tenta de novo */ } }
}

function apagarItemPorItem(alvo) {
  try {
    // lstat: o link e a juncao nao contam como pasta, e o unlink tira so o link (no Windows o do node tambem tira a
    // juncao e o arquivo somente-leitura, medido)
    if (fs.lstatSync(alvo).isDirectory()) {
      fs.readdirSync(alvo).forEach(function (nome) { apagarItemPorItem(path.join(alvo, nome)); });
      fs.rmdirSync(alvo);
    } else {
      fs.unlinkSync(alvo);
    }
  } catch (e) {
    if (!e || e.code !== 'ENOENT') throw e;
  }
}

module.exports = { relativoAoProjeto, naWorktreeDoClaude, dentroPeloCaminhoReal, saiDoProjeto, linkLevaParaFora, alvoReal, paraGravar,
  apagarPasta, apagarArquivo, apagarOsQueDer };
