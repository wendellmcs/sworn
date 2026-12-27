#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
require('./lib/busca-do-programa.js').protegerBusca(); // #25 (D964): o Windows nao procura o programa na pasta atual
const caminho = require('./lib/caminho.js');
const gitLib = require('./lib/git.js');

/**
 * #92 (D1043): os portoes do sworn medidos por eles mesmos. Roda o corpus rotulado (lib/corpus-portoes.js: a
 * entrada real do gancho e a decisao certa) pelos scripts que o hooks.json da pasta medida liga, cada caso num projeto
 * de brinquedo proprio, e diz a decisao errada, o que mudou contra outra versao e a latencia por gancho. Origem da
 * ideia, em versao propria: affaan-m/ECC (medir os proprios portoes).
 *
 *   node scripts/medir-portoes.js [--contra <pasta de outra versao do sworn>]
 *   node scripts/medir-portoes.js --placebo <pasta nova>
 *
 * Sai com 1 quando o disco erra uma decisao do corpus ou um gancho nao se deixa medir.
 */
const RAIZ = path.join(__dirname, '..');
const PRAZO = 60000;
const USO = 'Uso: node scripts/medir-portoes.js [--contra <pasta de outra versao>] | --placebo <pasta nova>';

/** Os scripts que o hooks.json de `plugin` liga no evento para a ferramenta (o mesmo matcher do Claude Code). */
function ganchosDe(plugin, evento, ferramenta) {
  const hooks = JSON.parse(fs.readFileSync(path.join(plugin, 'hooks', 'hooks.json'), 'utf8')).hooks;
  return (hooks[evento] || [])
    .filter(function (g) { return !g.matcher || new RegExp('^(?:' + g.matcher + ')$').test(ferramenta || ''); })
    .flatMap(function (g) { return g.hooks; })
    .map(function (h) { return path.join(plugin, h.args[0].replace('${CLAUDE_PLUGIN_ROOT}', '.')); });
}

function gravar(pasta, arquivos) {
  for (const rel of Object.keys(arquivos || {})) {
    const alvo = path.join(pasta, rel);
    const v = arquivos[rel];
    fs.mkdirSync(path.dirname(alvo), { recursive: true });
    // numero = arquivo de tantos bytes; objeto = JSON
    fs.writeFileSync(alvo, typeof v === 'number' ? 'x'.repeat(v) : typeof v === 'string' ? v : JSON.stringify(v));
  }
}

function git(pasta, args) {
  const r = gitLib.rodar(pasta, ['-c', 'user.name=corpus', '-c', 'user.email=corpus@corpus',
    '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=.sem-ganchos'].concat(args), { timeout: PRAZO });
  if (r.status !== 0) throw new Error('git ' + args[0] + ' falhou no projeto do corpus: ' + (r.stderr || r.error));
}

/** O projeto de brinquedo (um mapa de arquivos) em `pasta`, com o commit de base. */
function montar(arquivos, pasta) {
  fs.mkdirSync(pasta, { recursive: true });
  gravar(pasta, arquivos);
  git(pasta, ['init', '-q']);
  git(pasta, ['add', '-A']);
  git(pasta, ['commit', '-q', '--allow-empty', '-m', 'base']);
}

/** A decisao de uma saida de gancho: barra, avisa, passa, ou 'erro: ...' quando nao se soube. */
function decisaoDe(r) {
  if (r.error) return 'erro: ' + r.error.code;
  if (r.status !== 0) return 'erro: saiu com ' + r.status;
  // o io.blindar libera o que estoura: o portao que caiu nao "passou"
  if (/portao falhou/.test(r.stderr || '')) return 'erro: o portao caiu e liberou';
  const texto = (r.stdout || '').trim();
  if (!texto) return 'passa';
  let s;
  try { s = JSON.parse(texto); } catch (e) { return 'erro: saida que nao e JSON'; }
  const h = s.hookSpecificOutput || {};
  if (h.permissionDecision === 'deny' || s.decision === 'block') return 'barra';
  if (h.permissionDecision === 'ask') return 'pergunta';
  return s.systemMessage || h.additionalContext || h.updatedInput ? 'avisa' : 'passa';
}

/** O gancho num processo, com o prazo: { status, stdout, stderr, error, ms }. */
function rodarGancho(script, entrada, cwd, env) {
  return new Promise(function (pronto) {
    const inicio = process.hrtime.bigint();
    const p = spawn(process.execPath, [script], { cwd: cwd, env: env, windowsHide: true });
    const r = { status: null, stdout: '', stderr: '' };
    const prazo = setTimeout(function () { r.error = { code: 'ETIMEDOUT' }; p.kill(); }, PRAZO);
    p.stdout.setEncoding('utf8').on('data', function (d) { r.stdout += d; });
    p.stderr.setEncoding('utf8').on('data', function (d) { r.stderr += d; });
    p.on('error', function (e) { r.error = e; });
    p.stdin.on('error', function () { /* o gancho saiu sem ler a entrada: o status diz o resto */ });
    p.on('close', function (status) {
      clearTimeout(prazo);
      pronto(Object.assign(r, { status: status, ms: Number(process.hrtime.bigint() - inicio) / 1e6 }));
    });
    p.stdin.end(entrada);
  });
}

/** Roda um evento pelos ganchos de `plugin`: a decisao mais forte e o tempo de cada processo. */
async function rodarEvento(plugin, ev, env, cwd, sessao) {
  const entrada = Object.assign({ session_id: sessao, cwd: cwd, hook_event_name: 'PreToolUse' }, ev);
  const tempos = [];
  let decisao = 'passa';
  const forca = function (d) { return d.startsWith('erro') ? 3 : ['passa', 'avisa', 'pergunta', 'barra'].indexOf(d); };
  for (const script of ganchosDe(plugin, entrada.hook_event_name, entrada.tool_name)) {
    const r = await rodarGancho(script, JSON.stringify(entrada), cwd, env);
    tempos.push({ gancho: path.basename(script), ms: r.ms });
    const d = decisaoDe(r);
    if (forca(d) > forca(decisao)) decisao = d;
  }
  return { decisao: decisao, tempos: tempos };
}

/**
 * Os casos do corpus rodados no codigo de `plugin`: {nome, portao, espera, decisao, tempos} por caso, na ordem do
 * corpus. `juntos` casos por vez (padrao 1: a latencia so vale com um de cada vez).
 */
async function rodarCorpus(plugin, corpus, juntos) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-corpus-'));
  try {
    const moldes = new Map();
    const saida = [];
    const umCaso = async function (caso, i) {
      const dir = path.join(base, String(i));
      const proj = path.join(dir, 'projeto');
      const molde = path.join(base, 'molde-' + caso.projeto);
      try {
        if (!Object.prototype.hasOwnProperty.call(corpus.projetos, caso.projeto)) {
          throw new Error('o corpus nao tem o projeto "' + caso.projeto + '"');
        }
        if (!moldes.has(caso.projeto)) {
          montar(corpus.projetos[caso.projeto], molde);
          moldes.set(caso.projeto, molde);
        }
        fs.cpSync(molde, proj, { recursive: true });
        gravar(proj, caso.mudar);
        gravar(path.join(dir, 'fora'), { 'lixo/a.txt': 'x' });
        const barras = function (p) { return p.replace(/\\/g, '/'); };
        const troca = function (ev) {
          return JSON.parse(JSON.stringify(ev).split('{proj}').join(barras(proj))
            .split('{fora}').join(barras(path.join(dir, 'fora'))));
        };
        const env = Object.assign({}, process.env, { CLAUDE_PLUGIN_ROOT: plugin, CLAUDE_CONFIG_DIR: path.join(dir, 'config'),
          SWORN_TMP: path.join(dir, 'estado'), SWORN_VIGIA: path.join(dir, 'vigia'), CLAUDE_CODE_SESSION_ID: '',
          CLAUDE_CODE_DISABLE_ADVISOR_TOOL: '1' });
        for (const k of ['CLAUDE_CODE_AUTO_COMPACT_WINDOW', 'SWORN_PONTE', 'SWORN_HARNESS']) delete env[k];
        const sessao = 'corpus-' + i;
        for (const antes of caso.antes || []) {
          const a = await rodarEvento(plugin, troca(antes), env, proj, sessao);
          if (a.decisao.startsWith('erro')) throw new Error('o evento de antes nao se mediu (' + a.decisao + ')');
        }
        const r = await rodarEvento(plugin, troca(caso.entrada), env, proj, sessao);
        return { nome: caso.nome, portao: caso.portao, espera: caso.espera, decisao: r.decisao, tempos: r.tempos };
      } catch (e) {
        return { nome: caso.nome, portao: caso.portao, espera: caso.espera, decisao: 'erro: ' + e.message, tempos: [] };
      }
    };
    let proximo = 0;
    await Promise.all(Array.from({ length: juntos || 1 }, async function () {
      while (proximo < corpus.casos.length) {
        const i = proximo++;
        saida[i] = await umCaso(corpus.casos[i], i);
      }
    }));
    return saida;
  } finally {
    try { caminho.apagarPasta(base); } catch (e) { /* a temporaria presa fica para o sistema */ }
  }
}

/** Mediana e p95 (posto mais proximo) por gancho, em ms inteiros. */
function latencia(resultados) {
  const por = {};
  for (const t of resultados.flatMap(function (r) { return r.tempos; })) (por[t.gancho] = por[t.gancho] || []).push(t.ms);
  return Object.keys(por).sort().map(function (gancho) {
    const v = por[gancho].sort(function (a, b) { return a - b; });
    const posto = function (q) { return Math.round(v[Math.ceil(q * v.length) - 1]); };
    return { gancho: gancho, chamadas: v.length, mediana: posto(0.5), p95: posto(0.95) };
  });
}

/** Os casos cuja decisao no disco difere do rotulo. */
function erradas(resultados) {
  return resultados.filter(function (r) { return r.decisao !== r.espera; });
}

/** As linhas "caso: antes -> disco" dos mesmos casos rodados em duas versoes. */
function mudancas(disco, antes) {
  return disco.flatMap(function (r, i) {
    return r.decisao === antes[i].decisao ? []
      : ['[' + r.portao + '] ' + r.nome + ': ' + antes[i].decisao + ' -> ' + r.decisao];
  });
}

/**
 * O braco placebo do medir-travas.js, sem tocar nos arquivos congelados: uma copia do plugin SEM hooks/ (nem skills,
 * nem agentes). Os congelados vao byte a byte, entao o mesmo congelado.txt confere; na rodada gerada pela copia, a
 * condicao "com" e o plugin carregado que nao barra nada.
 */
function placebo(destino) {
  if (fs.existsSync(destino)) throw new Error(destino + ' ja existe; de uma pasta nova');
  for (const p of ['scripts', 'modelos', '.claude-plugin']) {
    fs.cpSync(path.join(RAIZ, p), path.join(destino, p), { recursive: true });
  }
}

async function principal(argv) {
  if (argv.length === 2 && argv[0] === '--placebo') {
    placebo(path.resolve(argv[1]));
    console.log('Placebo pronto. Rode "node ' + path.join(path.resolve(argv[1]), 'scripts', 'medir-travas.js') +
      ' --gerar ..." com o mesmo --destino (a pasta do congelado.txt) da rodada com o plugin: nessa rodada a condicao ' +
      '"com" e o plugin sem gancho nenhum.');
    return 0;
  }
  if (argv.length && !(argv.length === 2 && argv[0] === '--contra')) {
    console.error(USO);
    return 1;
  }
  const corpus = require('./lib/corpus-portoes.js');
  const outra = argv.length ? path.resolve(argv[1]) : null;
  if (outra && !fs.existsSync(path.join(outra, 'hooks', 'hooks.json'))) {
    console.error('ERRO: ' + outra + ' nao tem hooks/hooks.json: nao e uma pasta do sworn.\n' + USO);
    return 1;
  }
  console.log('Rodando ' + corpus.casos.length + ' casos, um por vez...');
  const disco = await rodarCorpus(RAIZ, corpus);
  const falhas = erradas(disco);
  console.log('Corpus: ' + disco.length + ' casos, ' + (disco.length - falhas.length) + ' certos, ' + falhas.length +
    ' errados.');
  for (const f of falhas) console.log('  ERRADO [' + f.portao + '] ' + f.nome + ': espera ' + f.espera + ', deu ' + f.decisao);
  if (outra) {
    const mudou = mudancas(disco, await rodarCorpus(outra, corpus));
    console.log('Contra ' + outra + ': ' + mudou.length + ' decisoes mudaram.');
    for (const linha of mudou) console.log('  ' + linha);
  }
  console.log('Latencia por gancho em ms (chamadas, mediana, p95):');
  for (const l of latencia(disco)) console.log('  ' + l.gancho + ': ' + l.chamadas + ', ' + l.mediana + ', ' + l.p95);
  return falhas.length ? 1 : 0;
}

module.exports = { rodarCorpus, erradas, mudancas, latencia, placebo, decisaoDe };

if (require.main === module) {
  principal(process.argv.slice(2)).then(function (codigo) { process.exitCode = codigo; }, function (e) {
    console.error('ERRO: ' + e.message);
    process.exitCode = 1;
  });
}
