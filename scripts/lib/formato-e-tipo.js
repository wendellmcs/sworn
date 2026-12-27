'use strict';
// #97 (ideia de affaan-m/ECC): no fecho, uma vez por turno, confere formato e tipo so dos arquivos que o agente editou,
// com a ferramenta que o projeto ja tem instalada (node_modules, .venv) E configurada. Quem chama: portao-fecho.js.
// Nunca instala, baixa nem reescreve. Rodar a ferramenta e executar codigo do projeto: so com o projeto.json, com a
// automacao `prova` ligada, fora da copia de estudo, e nunca a ferramenta que veio versionada no proprio repositorio.
// atalho: uma ferramenta de cada vez, e o prazo mata so o processo que o gancho abriu. limite: a soma cabe em TETO_MS. trocar quando: um projeto real passar do prazo por causa da fila.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
require('./busca-do-programa.js').protegerBusca(); // #25 (D964): o Windows nao procura o programa na pasta atual
const automatico = require('./automatico.js');
const { asciiEmUmaLinha } = require('./escopo.js');
const git = require('./git.js');
const { normal } = require('./prova-no-fecho.js');

// Cabe nos 90 s do gancho do Stop junto do teto da prova (60 s, mais 10 de folga).
const TETO_MS = 15000;
const MAXIMO_DE_ARQUIVOS = 50;
const MAXIMO_DE_PROJETOS_TS = 4;
const MAXIMO_DE_LINHAS = 15;
const MAXIMO_DE_DITOS = 300;
const FONTE_JS = /\.[cm]?[jt]sx?$|\.(?:vue|svelte|astro)$/i;

const linhasDe = function (r) {
  const texto = String(r.stdout || '') + '\n' + String(r.stderr || '');
  // com FORCE_COLOR no ambiente o prettier colore mesmo sem terminal
  return texto.replace(/\x1b\[[0-9;]*m/g, '').split(/\r?\n/).map(function (l) { return l.slice(0, 1000); });
};
/** Os achados das linhas que casam `re` (grupos: arquivo, linha, texto); null = saiu com erro e nada casou: nao conferiu. */
function porLinha(r, re, montar) {
  const achados = linhasDe(r).map(function (l) { return re.exec(l); }).filter(Boolean).map(montar);
  return r.status === 0 || achados.length ? achados : null;
}

function lerPrettier(r) {
  return porLinha(r, /^\[(warn|error)\] ([^:]+)(?:: (.*))?$/, function (m) {
    return { arquivo: m[2], texto: m[1] === 'error' ? m[3] || 'erro' : 'fora do formato' };
  });
}
function lerBiome(r) {
  return porLinha(r, /^(\S[^:]*?)(?::(\d+):\d+)? ((?:lint|assist|format|parse|organizeImports|suppressions)\b\S*)/, function (m) {
    return { arquivo: m[1], linha: m[2], texto: m[3] };
  });
}
function lerRuff(r) {
  if (r.status > 1) return null;
  return porLinha(r, /^(?:(.+?):(\d+):\d+: (.*)|Would reformat: (.*))$/, function (m) {
    return m[4] ? { arquivo: m[4], texto: 'fora do formato' } : { arquivo: m[1], linha: m[2], texto: m[3] };
  });
}
function lerTsc(r) {
  // TS6305: depende da saida de outro projeto que ainda nao foi compilado, e os erros seguintes sao reflexo disso
  if (linhasDe(r).some(function (l) { return /error TS6305\b/.test(l); })) return null;
  // o erro no proprio tsconfig para o tsc antes dos tipos: nao conferiu
  if (linhasDe(r).some(function (l) { return /^[^(]*[tj]sconfig[^(\\/]*\.json\(\d+,\d+\): error /.test(l); })) return null;
  return porLinha(r, /^([^(]+(?:\([^)]*\)[^(]+)*)\((\d+),\d+\): error (TS\d+: .*)$/, function (m) {
    return { arquivo: m[1], linha: m[2], texto: m[3] };
  });
}
function lerEslint(r) {
  let lista;
  try { lista = JSON.parse(r.stdout); } catch (e) { return null; }
  if (!Array.isArray(lista)) return null;
  return [].concat(...lista.map(function (f) {
    return f.messages.filter(function (m) {
      // o .ts ou .vue que a configuracao nao sabe ler da erro de sintaxe falso
      return m.severity === 2 && !(m.fatal && !/\.[cm]?jsx?$/i.test(f.filePath));
    }).map(function (m) { return { arquivo: f.filePath, linha: m.line, texto: (m.ruleId ? m.ruleId + ': ' : '') + m.message }; });
  }));
}

/** Os tsconfig que conferem o projeto: o da pasta, ou os que ele so aponta ("files": [] com references). */
function projetosTs(dir) {
  const texto = fs.readFileSync(path.join(dir, 'tsconfig.json'), 'utf8');
  if (!/"files"\s*:\s*\[\s*\]/.test(texto) || !/"references"/.test(texto)) return ['tsconfig.json'];
  return Array.from(texto.matchAll(/"path"\s*:\s*"([^"]+)"/g), function (m) { return m[1]; });
}

const FERRAMENTAS = [
  { nome: 'prettier', pacote: 'prettier', config: /^(?:\.prettierrc(?:\..+)?|prettier\.config\..+)$/, chave: 'prettier',
    // atalho: as linguagens que ele nao le, so para a conta do teto. limite: a de fora da lista ainda conta. trocar quando: uma delas sair no aviso.
    naoLe: /\.(?:pyi?|go|c|cc|cpp|h|hpp|cs|swift|dart|lua)$/i,
    rodadas: function (arqs) { return [['--check', '--ignore-unknown'].concat(arqs)]; }, ler: lerPrettier },
  { nome: 'biome', pacote: '@biomejs/biome', config: /^biome\.jsonc?$/, arquivos: /\.(?:[cm]?[jt]sx?|jsonc?|css|vue|svelte|astro)$/i,
    rodadas: function (arqs) {
      return [['check', '--colors=off', '--diagnostic-level=error', '--max-diagnostics=50', '--no-errors-on-unmatched'].concat(arqs)];
    }, ler: lerBiome },
  { nome: 'ruff', config: /^\.?ruff\.toml$|^pyproject\.toml$/, arquivos: /\.pyi?$/i, ler: lerRuff,
    rodadas: function (arqs, dir, config) {
      const formata = /^\s*\[(?:tool\.ruff\.)?format\]/m.test(config);
      return [['check', '--no-fix', '--no-cache', '--force-exclude', '--output-format', 'concise'].concat(arqs)]
        .concat(formata ? [['format', '--check', '--no-cache', '--force-exclude'].concat(arqs)] : []);
    } },
  { nome: 'eslint', pacote: 'eslint', config: /^(?:eslint\.config\..+|\.eslintrc(?:\..+)?)$/, chave: 'eslintConfig',
    arquivos: FONTE_JS, rodadas: function (arqs) { return [['--format', 'json'].concat(arqs)]; }, ler: lerEslint },
  { nome: 'tsc', pacote: 'typescript', config: /^tsconfig\.json$/, arquivos: /\.[cm]?tsx?$/i, ler: lerTsc,
    // arquivo solto na linha faz o tsc ignorar o tsconfig: roda o projeto, e o filtro fica na saida
    rodadas: function (arqs, dir) {
      const ps = projetosTs(dir);
      if (ps.length > MAXIMO_DE_PROJETOS_TS) throw new Error('o tsconfig aponta ' + ps.length + ' projetos');
      return ps.map(function (p) {
        return ['--noEmit', '--pretty', 'false', '--incremental', 'false', '--composite', 'false', '-p', p];
      });
    } }
];

/** O texto da configuracao da ferramenta na pasta, ou null. */
function configDe(f, dir) {
  let nomes;
  try { nomes = fs.readdirSync(dir); } catch (e) { return null; }
  const ler = function (n) { try { return fs.readFileSync(path.join(dir, n), 'utf8'); } catch (e) { return ''; } };
  for (const n of nomes) {
    if (!f.config.test(n)) continue;
    const texto = ler(n);
    if (n !== 'pyproject.toml' || /^\s*\[tool\.ruff\b/m.test(texto)) return texto;
  }
  if (!f.chave || nomes.indexOf('package.json') === -1) return null;
  try { return f.chave in JSON.parse(ler('package.json')) ? '' : null; } catch (e) { return null; }
}

/** O comando da ferramenta instalada em `dir`: [programa, argumentos fixos], ou null. */
function instalada(f, dir) {
  if (!f.pacote) {
    return [['Scripts', 'ruff.exe'], ['bin', 'ruff']].reduce(function (achado, fim) {
      return achado || ['.venv', 'venv'].map(function (v) { return path.join(dir, v, fim[0], fim[1]); })
        .filter(fs.existsSync).map(function (p) { return [p]; })[0];
    }, null) || null;
  }
  const base = path.join(dir, 'node_modules', f.pacote);
  let bin;
  try { bin = JSON.parse(fs.readFileSync(path.join(base, 'package.json'), 'utf8')).bin; } catch (e) { return null; }
  const rel = typeof bin === 'string' ? bin : bin && bin[f.nome];
  return typeof rel === 'string' && fs.existsSync(path.join(base, rel)) ? [process.execPath, path.join(base, rel)] : null;
}

/** De `dir` para cima, ate a raiz: a primeira resposta que nao e null, com a pasta. */
function subindo(dir, raiz, olhar) {
  for (let d = dir; ; d = path.dirname(d)) {
    const v = olhar(d);
    if (v !== null) return { dir: d, valor: v };
    if (normal(d) === normal(raiz) || path.dirname(d) === d) return null;
  }
}

const dentro = function (filho, pai) {
  const rel = path.relative(normal(pai), normal(filho));
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
};

/** Os arquivos da sessao que mudaram desde a ultima conferencia, { caminho: mtime }. */
function mudados(s, raiz, vistos) {
  const r = {};
  for (const a of Array.isArray(s.arquivosTocados) ? s.arquivosTocados : []) {
    if (typeof a !== 'string') continue;
    const abs = path.resolve(raiz, a);
    let st;
    try { st = fs.statSync(abs); } catch (e) { continue; } // apagado depois da edicao
    if (st.isFile() && vistos[abs] !== st.mtimeMs && dentro(abs, raiz) && !/[\\/](?:node_modules|\.claude|\.sworn)[\\/]/.test(abs.slice(raiz.length))) {
      r[abs] = st.mtimeMs;
    }
  }
  return r;
}

/** Roda uma ferramenta numa pasta: os achados, ou lanca com o porque de nao ter conferido. */
function rodarEm(f, grupo, arqs, prazo) {
  const cmd = grupo.cmd;
  const real = fs.realpathSync(cmd[cmd.length - 1]);
  // a que veio no clone nao foi instalada por ninguem desta maquina
  const g = git.rodar(path.dirname(real), ['ls-files', '--', real], { env: { LC_ALL: 'C' } });
  // o git que nao respondeu nao libera; fora de repositorio nao ha o que ter vindo no clone
  if (g.error || (g.status !== 0 && !/not a git repository/.test(g.stderr || ''))) {
    throw new Error('o git nao disse se ela veio versionada no repositorio');
  }
  if (g.status === 0 && g.stdout) throw new Error('esta versionada no repositorio, nao instalada');
  const rels = arqs.map(function (a) { return './' + path.relative(grupo.dir, a).replace(/\\/g, '/'); });
  return [].concat(...f.rodadas(rels, grupo.dir, grupo.config).map(function (args) {
    const resta = prazo - Date.now();
    if (resta < 200) throw new Error('passou do prazo');
    const r = spawnSync(cmd[0], cmd.slice(1).concat(args), { cwd: grupo.dir, encoding: 'utf8', timeout: resta,
      killSignal: 'SIGKILL', maxBuffer: 16 * 1024 * 1024, windowsHide: true });
    if (r.error) throw new Error(r.error.code === 'ETIMEDOUT' ? 'passou do prazo' : r.error.code || r.error.message);
    const lidos = f.ler(r);
    const achados = lidos && lidos.map(function (a) { return Object.assign(a, { arquivo: path.resolve(grupo.dir, a.arquivo) }); })
      .filter(function (a) { return fs.existsSync(a.arquivo); });
    // so linhas sem arquivo ("[error] Cannot find package"): a ferramenta quebrou, nao conferiu
    if (!achados || (r.status !== 0 && lidos.length && !achados.length)) {
      throw new Error('saiu com ' + r.status + ': ' + (linhasDe({ stdout: r.stderr, stderr: r.stdout }).filter(function (l) { return l.trim(); })[0] || 'sem texto'));
    }
    return achados;
  }));
}

/** O texto da linha do achado, em resumo: a memoria da sessao nao guarda codigo. '' sem linha ou sem leitura. */
function resumoDaLinha(a, lidos) {
  if (!a.linha) return '';
  if (!lidos.has(a.arquivo)) {
    let linhas = [];
    try { linhas = fs.readFileSync(a.arquivo, 'utf8').split('\n'); } catch (e) { /* sumiu: sem a linha */ }
    lidos.set(a.arquivo, linhas);
  }
  const texto = (lidos.get(a.arquivo)[a.linha - 1] || '').trim();
  return texto && crypto.createHash('sha256').update(texto).digest('hex').slice(0, 12);
}

/**
 * Confere os arquivos do turno. { motivo: texto ao agente ou null, aviso: o que nao deu para conferir, ao dono, ou null }.
 * `memoria`, que quem chama guarda em `s.formatoETipo`: o que ja viu, o que ja disse e a ferramenta que falhou (essa nao
 * roda de novo na sessao).
 */
function conferir(s, projeto, raiz, env, tetoMs) {
  const nada = { motivo: null, aviso: null };
  if (!automatico.ligada(projeto, 'prova')) return nada;
  const antes = s.formatoETipo || {};
  const memoria = { vistos: antes.vistos || {}, ditos: antes.ditos || [], fora: antes.fora || [] };
  const novos = mudados(s, raiz, memoria.vistos);
  const arqs = Object.keys(novos).slice(0, MAXIMO_DE_ARQUIVOS);
  if (!arqs.length) return nada;
  const prazo = Date.now() + (tetoMs || TETO_MS);
  const jaDitos = new Set(memoria.ditos);
  const linhas = [];
  const chaves = []; // a chave de cada linha: so a mostrada conta como dita
  const donos = []; // o arquivo de cada linha
  const vezes = new Map(); // a mesma chave em outra linha e outra ocorrencia
  const lidos = new Map(); // arquivo -> as linhas dele
  const falhas = [];
  let estudos = null;
  const emEstudo = function (d) {
    // o registro que nao se le lanca: sem saber se e copia de estudo, nao roda
    estudos = estudos || require('./pastas.js').listar(env).filter(function (r) { return r.tipo === 'estudo'; });
    return estudos.some(function (r) { return dentro(d, r.caminho); });
  };
  const achadas = new Map(); // ferramenta e pasta -> { c, i }, ou null sem config ou sem instalacao
  const aplica = function (f, a) {
    if (memoria.fora.indexOf(f.nome) !== -1 || (f.arquivos && !f.arquivos.test(a))) return null;
    const k = f.nome + '\n' + path.dirname(a);
    if (!achadas.has(k)) {
      const c = subindo(path.dirname(a), raiz, function (d) { return configDe(f, d); });
      const i = c && subindo(c.dir, raiz, function (d) { return instalada(f, d); });
      achadas.set(k, i ? { c: c, i: i } : null);
    }
    return achadas.get(k);
  };
  for (const f of FERRAMENTAS) {
    if (memoria.fora.indexOf(f.nome) !== -1) continue;
    const grupos = {};
    for (const a of arqs) {
      const ap = aplica(f, a);
      if (!ap) continue;
      const c = ap.c;
      grupos[c.dir] = grupos[c.dir] || { dir: c.dir, config: c.valor, cmd: ap.i.valor, arqs: [] };
      grupos[c.dir].arqs.push(a);
    }
    for (const g of Object.values(grupos)) {
      try {
        if (emEstudo(g.dir)) continue;
        const doTurno = new Set(g.arqs.map(normal));
        const achados = rodarEm(f, g, g.arqs, prazo);
        const presentes = new Set();
        for (const a of achados) {
          if (!doTurno.has(normal(a.arquivo))) continue;
          const rel = path.relative(raiz, a.arquivo).replace(/\\/g, '/');
          const texto = asciiEmUmaLinha('(' + f.nome + ') ' + a.texto).slice(0, 220);
          // com o resumo do texto da linha, e nao o numero dela, que muda a cada edicao: o achado que o agente deixou
          // nao volta a cada turno, e o novo acima dele nao se passa por ele
          const base = asciiEmUmaLinha(rel) + ' ' + texto + ' ' + resumoDaLinha(a, lidos);
          const linha = '  - ' + asciiEmUmaLinha(rel) + (a.linha ? ':' + a.linha : '') + ' ' + texto;
          if (vezes.has(linha)) continue;
          const n = (vezes.get(base) || 0) + 1;
          vezes.set(base, n).set(linha, n);
          const chave = n > 1 ? base + ' #' + n : base;
          presentes.add(chave);
          if (jaDitos.has(chave)) continue;
          linhas.push(linha);
          chaves.push(chave);
          donos.push(normal(a.arquivo));
        }
        // o consertado sai da memoria: se voltar, e dito de novo
        const conferidos = g.arqs.map(function (x) {
          return asciiEmUmaLinha(path.relative(raiz, x).replace(/\\/g, '/')) + ' (' + f.nome + ') ';
        });
        memoria.ditos = memoria.ditos.filter(function (c) {
          return presentes.has(c) || !conferidos.some(function (p) { return c.startsWith(p); });
        });
      } catch (e) {
        memoria.fora.push(f.nome);
        falhas.push(f.nome + ' (' + asciiEmUmaLinha(e.message).slice(0, 200) + ')');
        break;
      }
    }
  }
  // o arquivo com achado que nao coube volta no proximo fecho
  const cortados = new Set(donos.slice(MAXIMO_DE_LINHAS));
  arqs.forEach(function (a) { if (!cortados.has(normal(a))) memoria.vistos[a] = novos[a]; });
  // o que passou do teto so conta quando alguma ferramenta o conferiria
  const sobraram = Object.keys(novos).slice(MAXIMO_DE_ARQUIVOS)
    .filter(function (a) {
      return FERRAMENTAS.some(function (f) {
        const ap = !(f.naoLe && f.naoLe.test(a)) && aplica(f, a);
        try { return ap && !emEstudo(ap.c.dir); } catch (e) { return true; }
      });
    }).length;
  memoria.ditos = Array.from(new Set(memoria.ditos.concat(chaves.slice(0, MAXIMO_DE_LINHAS)))).slice(-MAXIMO_DE_DITOS);
  const avisos = [];
  if (falhas.length) {
    avisos.push('sworn: nao consegui conferir formato e tipo neste fecho com ' + falhas.join(', ') +
      '. Nesta sessao nao tento de novo; rode a ferramenta a mao se precisar.');
  }
  if (sobraram) {
    avisos.push('sworn: ' + sobraram + ' arquivo(s) passaram do teto de ' + MAXIMO_DE_ARQUIVOS +
      ' por fecho e ainda nao tiveram formato e tipo conferidos.');
  }
  return {
    memoria: memoria,
    motivo: !linhas.length ? null : ['sworn - formato e tipo dos arquivos que voce editou (conferidos agora, com a ' +
      'ferramenta do projeto, sem gravar nada):'].concat(linhas.slice(0, MAXIMO_DE_LINHAS),
      linhas.length > MAXIMO_DE_LINHAS ? ['  e mais ' + (linhas.length - MAXIMO_DE_LINHAS)] : [],
      'Faca assim: conserte o que veio da sua mudanca e rode a mesma ferramenta de novo; o que ja estava assim antes ' +
      'dela pode ficar, dito em uma linha. Cada achado sai uma vez por sessao.').join('\n'),
    aviso: avisos.join('\n') || null
  };
}

module.exports = { conferir, lerRuff, TETO_MS };
