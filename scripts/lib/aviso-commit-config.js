'use strict';
// A configuracao que o commit muda, no aviso do commit (aviso-commit.js): so avisa, nunca cita o conteudo da linha.
// #91. Origem da ideia, em versao propria: affaan-m/ECC - proteger a config do analisador que ja existe, para o agente
// consertar o codigo em vez de afrouxar a regra.
// #102. Origem da ideia, em versao propria: affaan-m/ECC - conferir a seguranca do workflow do GitHub.
// #116: o .claude/sworn/projeto.json que passa a afrouxar o proprio sworn (o mesmo levantamento da abertura, #88).
const path = require('node:path');
const git = require('./git.js');
const texto = require('./texto.js');
const projeto = require('./projeto.js');
const afrouxamento = require('./afrouxamento.js');

// as que dao nivel a cada regra: off/warn/error
const COM_NIVEL = /^(?:\.eslintrc(?:\.\w+)?|eslint\.config\.\w+|biome\.jsonc?|\.oxlintrc\.json|\.stylelintrc(?:\.\w+)?|stylelint\.config\.\w+|pyrightconfig\.json|\.markdownlint(?:-cli2)?\.\w+)$/i;
const TSCONFIG = /^(?:ts|js)config(?:\.[\w.-]+)?\.json$/i;
const IGNORADOS = /^\.(?:eslint|prettier|stylelint|markdownlint)ignore$/i;
// limite: a secao de analisador dentro de pyproject.toml, setup.cfg ou package.json, e a config apagada, nao se olham.
const OUTRAS = /^(?:\.prettierrc(?:\.\w+)?|prettier\.config\.\w+|\.jshintrc|\.?ruff\.toml|\.flake8|\.?pylintrc|\.?mypy\.ini|\.golangci\.\w+|\.rubocop\.yml|\.?clippy\.toml|\.?rustfmt\.toml|\.shellcheckrc|phpstan\.neon(?:\.dist)?|\.clang-(?:format|tidy)|\.swiftlint\.yml)$/i;

// a chave que confere mais quando ligada, e a que confere menos
const APERTA_LIGADA = /^(?:enabled|recommended|strict\w*|alwaysStrict|check_?[jJ]s|check_untyped_defs|no(?:Implicit|Unused|Unchecked|Fallthrough|PropertyAccess)\w*|useUnknownInCatchVariables|exactOptionalPropertyTypes|forceConsistentCasingInFileNames|disallow_\w+|warn_\w+|report[A-Z]\w*|MD\d+)$/i;
const AFROUXA_LIGADA = /^(?:skip(?:Default)?LibCheck|allowUnreachableCode|allowUnusedLabels|noCheck|suppressImplicitAnyIndexErrors|ignore_errors|ignore_missing_imports)$/;
const NEUTRA_NO_TS = /^(?:target|module|moduleResolution|moduleDetection|lib|jsx\w*|types|typeRoots|paths|baseUrl|outDir|outFile|rootDirs?|declaration\w*|emit\w*|sourceMap|inline\w*|incremental|tsBuildInfoFile|composite|references|path|esModuleInterop|allowSyntheticDefaultImports|resolveJsonModule|allowImportingTsExtensions|noEmit\w*|importHelpers|removeComments|compilerOptions|\$schema|name|plugins)$/;

const PAR = /(?<![\w@/.-])["']?([@\w][\w@/.-]{0,79})["']?\s{0,4}[:=]\s{0,4}(?:\[\s{0,4})?["']?([\w.-]{1,20})?/g;
const NIVEL = { off: 0, none: 0, null: 0, 0: 0, warn: 1, warning: 1, 1: 1, error: 2, 2: 2 };
const LIGADO = { true: true, yes: true, on: true, false: false, no: false, off: false, none: false };

function ehConfig(rel) {
  const nome = path.posix.basename(rel);
  return [COM_NIVEL, TSCONFIG, IGNORADOS, OUTRAS].some(function (re) { return re.test(nome); });
}

/** Os pares chave/valor da linha, sem o objeto de opcoes da regra (`['error', { max: 0 }]`: o max nao e nivel). */
function pares(t) {
  const curta = t.slice(0, 2000).replace(/(["'\d])\s{0,4},\s{0,4}\{[^{}]{0,400}\}/g, '$1');
  return Array.from(curta.matchAll(PAR), function (m) { return { chave: m[1], valor: String(m[2] || '').toLowerCase() }; });
}

/** 'afrouxa', 'duvida' ou null (aperta, nao muda ou nao interessa) da chave que valia `antes` e passa a valer `depois`. */
function daChave(chave, antes, depois, nome) {
  if (antes === depois && depois !== undefined && depois !== '') return null;
  const ligada = LIGADO[depois];
  if (AFROUXA_LIGADA.test(chave)) return ligada === true ? 'afrouxa' : null;
  if (COM_NIVEL.test(nome)) {
    // o 0 solto (`max: 0`) pode ser a opcao de uma regra: so a regra de nome composto conta pelo numero
    const nivel = function (v) { return v !== undefined && (!/^\d$/.test(v) || /[/-]/.test(chave)) ? NIVEL[v] : undefined; };
    const a = nivel(antes);
    const d = nivel(depois);
    if (d === 0 || (d !== undefined && a !== undefined && d < a)) return 'afrouxa';
    if (d === 2 || (d !== undefined && a !== undefined && d > a)) return null;
    if (depois === undefined && a === 0) return null;
  }
  if (APERTA_LIGADA.test(chave)) {
    if (ligada === false) return 'afrouxa';
    if (ligada === true) return null;
    // a chave estrita que some do tsconfig volta ao padrao, que e desligada
    if (depois === undefined && TSCONFIG.test(nome)) return LIGADO[antes] ? 'afrouxa' : null;
  }
  return TSCONFIG.test(nome) && NEUTRA_NO_TS.test(chave) ? null : 'duvida';
}

function semEnfeite(t) { return t.replace(/[\s,]+/g, ''); }

/**
 * O que a mudanca faz com a config que ja existia: { linha, tipo: 'afrouxa' | 'mudou' }, ou null (outro arquivo, so
 * comentario, so recuo, ou so aperto). `velhas` e `novas`: [{ linha, texto }].
 * atalho: le linha a linha, sem interpretar o formato. limite: a mudanca que nao cabe numa linha `chave: valor` sai como
 * "mudou". trocar quando: o "mudou" de uma ferramenta comum virar ruido.
 */
function mudanca(rel, velhas, novas) {
  const nome = path.posix.basename(rel);
  if (!ehConfig(rel)) return null;
  const vale = function (l) {
    // no arquivo de ignorados, `*.js` e `/*` sao padroes: so o # e comentario
    if (IGNORADOS.test(nome)) return !/^\s*(?:#|$)/.test(l.texto);
    const t = l.texto.replace(/^(?:\s*\/\*.*?\*\/)+/, ''); // o codigo depois do /* */ conta
    return !/^\s*(?:\/\/|\/\*|\*|#|;|<!--)/.test(t) && !/^[\s[\]{}(),;]*$/.test(t);
  };
  const lados = [velhas, novas].map(function (l) { return l.filter(vale); });
  const iguais = lados.map(function (l) { return new Set(l.map(function (x) { return semEnfeite(x.texto); })); });
  const sai = lados[0].filter(function (l) { return !iguais[1].has(semEnfeite(l.texto)); });
  const entra = lados[1].filter(function (l) { return !iguais[0].has(semEnfeite(l.texto)); });
  if (IGNORADOS.test(nome)) {
    // a negacao (!) que sai volta a ignorar o arquivo
    const mais = entra.find(function (l) { return l.texto.trim()[0] !== '!'; }) ||
      sai.find(function (l) { return l.texto.trim()[0] === '!'; });
    return mais ? { linha: mais.linha, tipo: 'afrouxa' } : null;
  }
  // chave -> os valores dela, na ordem: a mesma regra pode sair em dois lugares (o bloco geral e o overrides)
  const [antes, depois] = [sai, entra].map(function (ls) {
    const m = new Map();
    ls.forEach(function (l) { pares(l.texto).forEach(function (p) { m.set(p.chave, (m.get(p.chave) || []).concat(p.valor)); }); });
    return m;
  });
  let duvida = null;
  const postas = new Set(entra);
  const vistas = new Map(); // quantas vezes a chave ja passou neste lado
  for (const l of entra.concat(sai)) {
    const ps = pares(l.texto);
    const nova = postas.has(l);
    // o apelido de pasta do tsconfig ("@/*": [...]) nao e regra
    if (!ps.length && !(TSCONFIG.test(nome) && /^\s*["'][^"']*\*["']\s*:/.test(l.texto.slice(0, 500)))) duvida = duvida || l;
    for (const p of ps) {
      // cada linha vale pelo proprio valor, contra a de mesma ordem do outro lado; sem par certo, contra todas
      const vez = (nova ? '+' : '-') + p.chave;
      const i = vistas.get(vez) || 0;
      vistas.set(vez, i + 1);
      const outros = (nova ? antes : depois).get(p.chave) || [undefined];
      const pareados = outros.length === (nova ? depois : antes).get(p.chave).length ? [outros[i]] : outros;
      for (const outro of pareados) {
        const r = nova ? daChave(p.chave, outro, p.valor, nome) : daChave(p.chave, p.valor, outro, nome);
        if (r === 'afrouxa') return { linha: l.linha, tipo: r };
        if (r) duvida = duvida || l;
      }
    }
  }
  return duvida ? { linha: duvida.linha, tipo: 'mudou' } : null;
}

/** As linhas do commit por arquivo: Map rel -> { velhas, novas }. */
function porArquivo(ctx) {
  const mapa = new Map();
  ctx.linhas.forEach(function (l) {
    if (!mapa.has(l.arquivo)) mapa.set(l.arquivo, { velhas: [], novas: [] });
    mapa.get(l.arquivo)[l.removida ? 'velhas' : 'novas'].push(l);
  });
  return mapa;
}

/** #91: so a config que ja existia. */
function doAnalisador(ctx) {
  const lista = [];
  porArquivo(ctx).forEach(function (l, rel) {
    if (!ehConfig(rel) || ctx.novos.has(rel)) return;
    const m = mudanca(rel, l.velhas, l.novas);
    if (m) lista.push({ arquivo: rel, linha: m.linha, tipo: m.tipo });
  });
  return { config: lista };
}

const WORKFLOW = /^\.github\/workflows\/[^/]+\.ya?ml$/i;
const GATILHO = [/^["']?on["']?\s*:.*\b(?:pull_request_target|workflow_run)\b/, /^\s+["']?(?:pull_request_target|workflow_run)["']?\s*:/,
  /^\s*-\s*["']?(?:pull_request_target|workflow_run)["']?$/];
const DE_FORA = /github\.event\.pull_request\.head\b|github\.head_ref\b|github\.event\.workflow_run\.head_|refs\/pull\//;
const NO_SHELL = /\bgh\s+pr\s+checkout\b|\bgit\s+(?:fetch|checkout|pull|switch)\b/;

/** A linha do YAML sem o comentario e sem o branco do fim. */
function semComentario(t) { return t.slice(0, 1000).replace(/(?:^|\s)#.*$/, '').trimEnd(); }

/** #102: o workflow que roda com os segredos do repositorio e baixa o codigo de quem abriu o PR, e o write-all. So quando
 *  o commit pos uma das duas pontas (o gatilho ou o checkout): o que ja estava la nao e deste commit. */
function doWorkflow(ctx) {
  const lista = [];
  porArquivo(ctx).forEach(function (l, rel) {
    if (!WORKFLOW.test(rel) || !l.novas.length) return;
    const velhas = new Set(l.velhas.map(function (x) { return semComentario(x.texto).trim(); }));
    const postas = new Set(l.novas.map(function (x) { return semComentario(x.texto).trim(); }).filter(function (t) { return !velhas.has(t); }));
    const todas = l.novas.find(function (x) {
      const t = semComentario(x.texto).trim();
      return postas.has(t) && /^permissions\s*:\s*["']?write-all["']?$/.test(t);
    });
    if (todas) lista.push({ arquivo: rel, linha: todas.linha, oque: 'permissions: write-all, o token pode escrever em tudo; de so a permissao usada' });
    const atual = ctx.depois(rel);
    if (atual === null) return;
    let gatilho = null;
    let baixa = null;
    let checkout = false;
    let ref = null; // o ref de fora do passo, venha antes ou depois do uses
    atual.split(/\r?\n/).forEach(function (crua, i) {
      const t = semComentario(crua);
      if (!gatilho && GATILHO.some(function (re) { return re.test(t); })) gatilho = t.trim();
      if (/^\s*-\s/.test(t)) { checkout = false; ref = null; }
      if (/\buses\s*:\s*\S*checkout\b/.test(t)) checkout = true;
      if (/(?:^\s*|\bwith\s*:\s*\{.*)(?:ref|repository)\s*:/.test(t) && DE_FORA.test(t)) ref = { linha: i + 1, texto: t.trim() };
      const peloShell = NO_SHELL.test(t) && (/\bgh\s+pr\s+checkout\b/.test(t) || DE_FORA.test(t) || /\bpull\/\S*\/(?:head|merge)\b/.test(t));
      // entre varios, vale o que este commit pos
      [checkout && ref, peloShell && { linha: i + 1, texto: t.trim() }].forEach(function (c) {
        if (c && (!baixa || (!postas.has(baixa.texto) && postas.has(c.texto)))) baixa = c;
      });
    });
    if (gatilho && baixa && (postas.has(gatilho) || postas.has(baixa.texto))) {
      lista.push({ arquivo: rel, linha: baixa.linha, oque: 'baixa o codigo de fora num gatilho que roda com os segredos do repositorio ' +
        '(pull_request_target ou workflow_run); use pull_request, ou nao rode esse codigo' });
    }
  });
  return { workflows: lista };
}

/** O projeto.json de um texto, com o perfil aplicado, ou null quando nao e um objeto JSON. */
function lerProjeto(t) {
  try {
    const v = JSON.parse(texto.semBom(t));
    return texto.ehObjeto(v) ? projeto.comPerfil(v) : null;
  } catch (e) { return null; } // fail-closed: quem chama diz que nao conferiu
}

/** #116: os nomes (lista fixa) do que o projeto.json passa a afrouxar neste commit. */
function doProjeto(ctx) {
  const lista = [];
  const naoConferidos = [];
  const dia = texto.diaLocal(new Date());
  porArquivo(ctx).forEach(function (l, rel) {
    if (!/(?:^|\/)\.claude\/sworn\/projeto\.json$/i.test(rel)) return;
    const atual = ctx.depois(rel);
    if (atual === null) return;
    const depois = lerProjeto(atual);
    if (!depois) { naoConferidos.push({ arquivo: rel, motivo: 'nao e JSON valido, e o que ele afrouxa nao foi conferido', parte: true }); return; }
    const r = ctx.git(['show', 'HEAD:' + rel]);
    const antes = git.ok(r) ? lerProjeto(r.stdout) : null;
    const jaHavia = new Set((antes ? afrouxamento.levantar(antes, dia).itens : []).map(function (i) { return i.marca; }));
    const nomes = afrouxamento.levantar(depois, dia).itens.filter(function (i) { return !jaHavia.has(i.marca); }).map(function (i) { return i.nome; });
    if (nomes.length) lista.push({ arquivo: rel, nomes: Array.from(new Set(nomes)).join(', ') });
  });
  return { projeto: lista, naoConferidos: naoConferidos };
}

module.exports = { mudanca, doAnalisador, doWorkflow, doProjeto, ehConfig };
