'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const comum = require('./lib/comum.js');

const RAIZ = path.join(__dirname, '..');

const APURADOR = path.join(RAIZ, 'scripts', 'apurar-ronda.js');

/** O ambiente do apurador no teste: o do processo, com SWORN_TMP; a sessao so a que o teste der em `extraEnv`. */
function ambienteDoApurador(tmp, extraEnv) {
  const env = Object.assign({}, process.env, { SWORN_TMP: tmp }, extraEnv || {});
  if (!(extraEnv && extraEnv.CLAUDE_CODE_SESSION_ID)) delete env.CLAUDE_CODE_SESSION_ID;
  return env;
}

/** O apurador num processo de verdade. */
function apuradorPorProcesso(args, cwd, env) {
  return comum.nodeSync(process.execPath, [APURADOR].concat(args || []), { cwd: cwd, encoding: 'utf8', env: env });
}

/**
 * D120: o apurador e CLI, nao hook. Ele descobre a sessao por --sessao ou pelo ambiente. F1g: roda no proprio processo
 * de teste (comum.scriptComoProcesso, o mesmo status e stdout do processo); o teste "F1g: o apurador em processo sai
 * igual ao processo de verdade" confere os dois caminhos. A excecao: com NODE_OPTIONS em `extraEnv` (o --require que
 * simula o disco ou o fs), o apurador vai por processo, onde o --require carrega; o teste que precisa de processo novo
 * por outro motivo chama o `apuradorPorProcesso`.
 */
function rodar(args, cwd, tmp, extraEnv) {
  const env = ambienteDoApurador(tmp, extraEnv);
  const r = extraEnv && extraEnv.NODE_OPTIONS
    ? apuradorPorProcesso(args, cwd, env)
    : comum.scriptComoProcesso(APURADOR, args || [], { cwd: cwd, env: env });
  let json = null;
  if (r.stdout && r.stdout.trim()) { try { json = JSON.parse(r.stdout); } catch (e) { json = null; } }
  return { status: r.status, stdout: r.stdout, json: json };
}

function comTmp(fn) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-apurar-'));
  try { fn(base); } finally { fs.rmSync(base, { recursive: true, force: true }); }
}

/** Escreve <cwd>/.claude/sworn/revisao/<n>/vereditos/<lente>.json */
function gravarRonda(cwd, n, vereditos) {
  const dir = path.join(cwd, '.claude', 'sworn', 'revisao', String(n), 'vereditos');
  fs.mkdirSync(dir, { recursive: true });
  for (const v of vereditos) {
    fs.writeFileSync(path.join(dir, v.lente + '.json'), JSON.stringify(v), 'utf8');
  }
}

function gravarMapa(cwd, n, mapa) {
  const dir = path.join(cwd, '.claude', 'sworn', 'revisao', String(n));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'mapa.json'), JSON.stringify({ arquivo: 'src/a.js', mapa: mapa }), 'utf8');
}

// D244/defeito 3: a forma da onda 7 - todo P1 do lado antigo, nenhum do novo - fecha por
// duas secas, e nao pelo teto. Fixture sintetica: os vereditos reais citam o produto.
test('D244/defeito 3: pelo CLI, P1 so do lado antigo fecha por duas rondas secas', () => {
  comTmp((tmp) => {
    const cwd = comum.temporaria('sworn-apurar-lado-');
    const vd = (arq, linha) => ({ lente: 'design', melhor: 'A',
      achados: [{ estado: 'confirmado', trecho: 'x', severidade: 'P1', arquivo: arq, linha: linha, descricao: 'valor cru' }] });
    gravarMapa(cwd, 1, { A: 'trabalho', B: 'HEAD' });
    gravarRonda(cwd, 1, [vd('B.txt', 379)]);
    gravarMapa(cwd, 2, { A: 'HEAD', B: 'trabalho' });
    gravarRonda(cwd, 2, [vd('A.txt', 471)]);
    const r = rodar(['--sessao', 'lado'], cwd, tmp);
    assert.strictEqual(r.status, 0, r.stdout);
    assert.strictEqual(r.json.encerrar, true, r.stdout);
    assert.strictEqual(r.json.motivo, 'duas rondas secas seguidas: aprovado');
    assert.strictEqual(r.json.achadosDoLadoAntigo.length, 1);
  });
});

// D475 (s99): o par R2/R3 da skills/playbook/SKILL.md reduzido. O lado novo e B na ronda 1 e A na ronda 2; a linha 3
// do lado novo foi reescrita entre as rondas, e a mesma lente cita P1 nela de novo: evidencia nova, molha.
test('D475: pelo CLI, P1 na mesma linha do lado novo com texto reescrito entre rondas molha a ronda', () => {
  comTmp((tmp) => {
    const cwd = comum.temporaria('sworn-apurar-reescrita-');
    const vd = (arq) => ({ lente: 'microcopy', melhor: 'A',
      achados: [{ estado: 'confirmado', trecho: 'dois', severidade: 'P1', arquivo: arq, linha: 3, descricao: 'frase ambigua' }] });
    const texto = (n, rotulo, linha3) => fs.writeFileSync(path.join(cwd, '.claude', 'sworn', 'revisao', String(n),
      rotulo + '.txt'), 'um\ndois\n' + linha3 + '\nquatro\n', 'utf8');
    gravarMapa(cwd, 1, { A: 'HEAD', B: 'trabalho' });
    gravarRonda(cwd, 1, [vd('B.txt')]);
    texto(1, 'A', 'frase antiga');
    texto(1, 'B', 'nem os contadores, turnos e arquivos');
    gravarMapa(cwd, 2, { A: 'trabalho', B: 'HEAD' });
    gravarRonda(cwd, 2, [vd('A.txt')]);
    texto(2, 'A', 'os bloqueios de portao, que o plugin conta');
    texto(2, 'B', 'frase antiga');
    const r = rodar(['--sessao', 'reescrita'], cwd, tmp);
    assert.strictEqual(r.status, 0, r.stdout);
    assert.strictEqual(r.json.rondasSecas, 0, r.stdout);
    assert.strictEqual(r.json.achadosNovosP0P1.length, 1, r.stdout);
  });
});

// s104 (R1 da D469 de apurar-ronda.js, estados+manutencao): A.txt/B.txt que EXISTE e nao se le nao e "arquivo que
// falta". O resto do script so trata ENOENT como ausencia; os outros erros param com a causa (0.3.3, item 1).
test('D475: pelo CLI, A.txt da ronda que existe e nao se le para com a causa; o que falta segue a conta de antes', () => {
  comTmp((tmp) => {
    const cwd = comum.temporaria('sworn-apurar-ilegivel-');
    gravarMapa(cwd, 1, { A: 'trabalho', B: 'HEAD' });
    gravarRonda(cwd, 1, [{ lente: 'microcopy', melhor: 'B',
      achados: [{ estado: 'confirmado', trecho: 'x', severidade: 'P2', tipo: 'erro', arquivo: 'A.txt', linha: 1, descricao: 'x' }] }]);
    const r0 = rodar(['--sessao', 'falta'], cwd, tmp);
    assert.strictEqual(r0.status, 0, 'A.txt que falta tem de seguir a conta de antes: ' + r0.stdout);
    fs.mkdirSync(path.join(cwd, '.claude', 'sworn', 'revisao', '1', 'A.txt'));
    const r = rodar(['--sessao', 'ilegivel'], cwd, tmp);
    assert.strictEqual(r.status, 1, r.stdout);
    assert.match(r.stdout, /ERRO: nao consegui ler .*1\/A\.txt/, r.stdout);
    assert.doesNotMatch(r.stdout, /refutados\.json/, 'a causa nao e o refutados.json: ' + r.stdout);
  });
});

test('D244/defeito 3: pelo CLI, refutados.json sem prova para com erro', () => {
  comTmp((tmp) => {
    const cwd = comum.temporaria('sworn-apurar-ref-');
    gravarMapa(cwd, 1, { A: 'trabalho', B: 'HEAD' });
    gravarRonda(cwd, 1, [{ lente: 'design', melhor: 'A',
      achados: [{ estado: 'confirmado', trecho: 'x', severidade: 'P1', arquivo: 'A.txt', linha: 3, descricao: 'x' }] }]);
    fs.writeFileSync(path.join(cwd, '.claude', 'sworn', 'revisao', 'refutados.json'),
      JSON.stringify([{ ronda: 1, lente: 'design', arquivo: 'A.txt', linha: 3 }]), 'utf8');
    const r = rodar(['--sessao', 'ref'], cwd, tmp);
    assert.strictEqual(r.status, 1, r.stdout);
    assert.match(r.stdout, /prova/);
  });
});

function contadorDe(tmp, sessionId) {
  const arquivo = path.join(tmp, 'sworn', sessionId + '.json');
  try {
    const s = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
    return (s.contadores && s.contadores.revisao_fechada) || 0;
  } catch (e) {
    return 0;
  }
}

test('apurar-ronda: revisao que encerra soma +1 em revisao_fechada (D21)', () => {
  comTmp((tmp) => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-repo-'));
    try {
      gravarRonda(cwd, 1, [{ lente: 'correcao', melhor: 'B', achados: [] }]);
      gravarRonda(cwd, 2, [{ lente: 'correcao', melhor: 'B', achados: [] }]);
      const r = rodar(['--sessao', 's1'], cwd, tmp);
      assert.strictEqual(r.status, 0);
      assert.strictEqual(r.json.encerrar, true, 'duas rondas secas tinham de encerrar');
      assert.strictEqual(contadorDe(tmp, 's1'), 1, 'revisao fechada conta exatamente 1');
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true });
    }
  });
});

// Plano 091 (#1, D559): o "aprovado" grava o arquivo revisado em revisadosAprovados, que o portao do commit le; o
// teto (encerra sem aprovar) e a ronda que nao encerra nao gravam.
function aprovadosDe(tmp, sessionId) {
  try { return JSON.parse(fs.readFileSync(path.join(tmp, 'sworn', sessionId + '.json'), 'utf8')).revisadosAprovados; }
  catch (e) { return undefined; }
}

// B2 (s369, R-impeccable): a revisao degradada (o preparar-revisao.js grava `degradado` no mapa.json) aprova com o
// motivo abrindo com "DEGRADADO:" e grava o arquivo em revisoesDegradadas; a aprovacao seguinte, sem degradar, o tira.
test('B2: revisao degradada aprova com DEGRADADO no motivo e fica gravada na sessao; a nao degradada a tira', () => {
  comTmp((tmp) => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-repo-'));
    const degradadasDe = () => {
      try { return JSON.parse(fs.readFileSync(path.join(tmp, 'sworn', 'dg1.json'), 'utf8')).revisoesDegradadas; }
      catch (e) { return undefined; }
    };
    try {
      for (const n of [1, 2]) {
        const dir = path.join(cwd, '.claude', 'sworn', 'revisao', String(n));
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, 'mapa.json'), JSON.stringify({ arquivo: 'src/a.js',
          mapa: { A: 'trabalho', B: 'HEAD' }, degradado: 'sem navegador' }), 'utf8');
        gravarRonda(cwd, n, [{ lente: 'correcao', melhor: 'A', achados: [] }]);
      }
      const r = rodar(['--sessao', 'dg1'], cwd, tmp);
      assert.strictEqual(r.status, 0, r.stdout);
      assert.match(String(r.json.motivo), /^DEGRADADO: sem navegador\. .*aprovado/, r.stdout);
      assert.strictEqual(r.json.degradado, 'sem navegador');
      assert.deepStrictEqual(aprovadosDe(tmp, 'dg1'), [path.resolve(cwd, 'src/a.js')], 'aprova como sempre');
      assert.deepStrictEqual(degradadasDe(), { [path.resolve(cwd, 'src/a.js')]: 'sem navegador' });
      // revisao nova do mesmo arquivo, sem degradar: sai da lista
      fs.rmSync(path.join(cwd, '.claude', 'sworn', 'revisao'), { recursive: true, force: true });
      gravarMapa(cwd, 1, { A: 'trabalho', B: 'HEAD' });
      gravarRonda(cwd, 1, [{ lente: 'correcao', melhor: 'A', achados: [] }]);
      gravarMapa(cwd, 2, { A: 'trabalho', B: 'HEAD' });
      gravarRonda(cwd, 2, [{ lente: 'correcao', melhor: 'A', achados: [] }]);
      const r2 = rodar(['--sessao', 'dg1'], cwd, tmp);
      assert.ok(!/DEGRADADO/.test(String(r2.json.motivo)) && r2.json.degradado === null, r2.stdout);
      assert.deepStrictEqual(degradadasDe(), {}, 'a aprovacao sem degradar tira o arquivo');
      // o motivo e texto livre: com a palavra "aprovado", o teto segue sem aprovar
      fs.rmSync(path.join(cwd, '.claude', 'sworn', 'revisao'), { recursive: true, force: true });
      for (const n of [1, 2, 3]) {
        const dir = path.join(cwd, '.claude', 'sworn', 'revisao', String(n));
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, 'mapa.json'), JSON.stringify({ arquivo: 'src/b.js',
          mapa: { A: 'trabalho', B: 'HEAD' }, degradado: 'nao aprovado pelo navegador' }), 'utf8');
        gravarRonda(cwd, n, [{ lente: 'correcao', melhor: 'B',
          achados: [{ estado: 'confirmado', trecho: 'x', severidade: 'P1', arquivo: 'A.txt', linha: n * 10, descricao: 'q' + n }] }]);
      }
      const r3 = rodar(['--sessao', 'dg1'], cwd, tmp);
      assert.strictEqual(r3.json.encerrar, true, r3.stdout);
      assert.ok(!aprovadosDe(tmp, 'dg1').some(function (a) { return /b\.js$/.test(a); }), 'o teto nao aprova: ' + r3.stdout);
    } finally { fs.rmSync(cwd, { recursive: true, force: true }); }
  });
});

// H6e1 (15.0): a aprovacao grava em revisadosHash o hashDoTrabalho da ULTIMA ronda (o conteudo que ela julgou); a ronda
// sem a marca (preparada antes da 0.87.0) tira a marca antiga, e o arquivo segue aprovado pelo caminho.
test('H6e1: a aprovacao grava o hash da ultima ronda em revisadosHash; sem ele, a marca antiga sai', () => {
  comTmp((tmp) => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-repo-'));
    const hashesDe = () => JSON.parse(fs.readFileSync(path.join(tmp, 'sworn', 'h1.json'), 'utf8')).revisadosHash;
    const comHash = function (n, hash) {
      const arq = path.join(cwd, '.claude', 'sworn', 'revisao', String(n), 'mapa.json');
      const m = JSON.parse(fs.readFileSync(arq, 'utf8'));
      if (hash !== undefined) m.hashDoTrabalho = hash;
      fs.writeFileSync(arq, JSON.stringify(m), 'utf8');
    };
    try {
      for (const [n, hash] of [[1, 'h-da-ronda-1'], [2, 'h-da-ronda-2']]) {
        gravarMapa(cwd, n, { A: 'trabalho', B: 'HEAD' });
        comHash(n, hash);
        gravarRonda(cwd, n, [{ lente: 'correcao', melhor: 'A', achados: [] }]);
      }
      const r = rodar(['--sessao', 'h1'], cwd, tmp);
      assert.strictEqual(r.status, 0, r.stdout);
      assert.match(String(r.json.motivo), /aprovado/);
      assert.deepStrictEqual(hashesDe(), { [path.resolve(cwd, 'src/a.js')]: 'h-da-ronda-2' }, 'o hash e o da ultima ronda');
      // revisao nova do mesmo arquivo: a ronda 1 tem a marca e a ultima nao; vale a ultima, entao nenhuma marca fica
      // (nem a antiga, nem a da ronda 1) e o arquivo segue aprovado pelo caminho
      fs.rmSync(path.join(cwd, '.claude', 'sworn', 'revisao'), { recursive: true, force: true });
      for (const n of [1, 2]) {
        gravarMapa(cwd, n, { A: 'trabalho', B: 'HEAD' });
        if (n === 1) comHash(n, 'h-da-ronda-1-nova');
        gravarRonda(cwd, n, [{ lente: 'correcao', melhor: 'A', achados: [] }]);
      }
      const r2 = rodar(['--sessao', 'h1'], cwd, tmp);
      assert.match(String(r2.json.motivo), /aprovado/, r2.stdout);
      assert.deepStrictEqual(hashesDe(), {}, 'sem a marca na ultima ronda, nenhuma marca fica (nem a antiga, nem a da ronda 1)');
      assert.deepStrictEqual(aprovadosDe(tmp, 'h1'), [path.resolve(cwd, 'src/a.js')], 'sem a marca, segue aprovado pelo caminho');
    } finally { fs.rmSync(cwd, { recursive: true, force: true }); }
  });
});

test('D1024: a revisao fechada, aprovada ou no teto, cumpre a ordem do commit quando era o ultimo arquivo pedido', () => {
  const caso = (voto, rondas, pedidos, cumpre) => comTmp((tmp) => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-repo-'));
    try {
      const abs = path.resolve(cwd, 'src/a.js');
      fs.mkdirSync(path.join(tmp, 'sworn'), { recursive: true });
      fs.writeFileSync(path.join(tmp, 'sworn', 'or1.json'), JSON.stringify({ ordensPendentes: ['revisar'],
        revisaoPedida: pedidos.map((p) => path.resolve(cwd, p)) }));
      for (let n = 1; n <= rondas; n++) {
        gravarMapa(cwd, n, { A: 'trabalho', B: 'HEAD' });
        gravarRonda(cwd, n, [voto(n)]);
      }
      const r = rodar(['--sessao', 'or1'], cwd, tmp);
      assert.strictEqual(r.json.encerrar, true, r.stdout);
      const s = JSON.parse(fs.readFileSync(path.join(tmp, 'sworn', 'or1.json'), 'utf8'));
      assert.deepStrictEqual(s.revisoesFechadas, [abs]);
      assert.strictEqual(s.contadores.ordem_revisar_cumprida, cumpre ? 1 : undefined);
      assert.deepStrictEqual(s.ordensPendentes, cumpre ? [] : ['revisar']);
    } finally { fs.rmSync(cwd, { recursive: true, force: true }); }
  });
  const aFavor = () => ({ lente: 'correcao', melhor: 'A', achados: [] });
  const contra = (n) => ({ lente: 'correcao', melhor: 'B',
    achados: [{ estado: 'confirmado', trecho: 'x', severidade: 'P1', arquivo: 'A.txt', linha: n * 10, descricao: 'quebra ' + n }] });
  caso(aFavor, 2, ['src/a.js'], true);
  caso(contra, 3, ['src/a.js'], true);
  caso(aFavor, 2, ['src/a.js', 'src/b.js'], false);
});

test('091 #1: revisao aprovada grava o arquivo em revisadosAprovados; o teto nao grava', () => {
  comTmp((tmp) => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-repo-'));
    try {
      gravarMapa(cwd, 1, { A: 'trabalho', B: 'HEAD' });
      gravarRonda(cwd, 1, [{ lente: 'correcao', melhor: 'A', achados: [] }]);
      gravarMapa(cwd, 2, { A: 'trabalho', B: 'HEAD' });
      gravarRonda(cwd, 2, [{ lente: 'correcao', melhor: 'A', achados: [] }]);
      const r = rodar(['--sessao', 'ap1'], cwd, tmp);
      assert.strictEqual(r.status, 0, r.stdout);
      assert.match(String(r.json.motivo), /aprovado/);
      assert.deepStrictEqual(aprovadosDe(tmp, 'ap1'), [path.resolve(cwd, 'src/a.js')]);
    } finally { fs.rmSync(cwd, { recursive: true, force: true }); }
  });
  comTmp((tmp) => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-repo-'));
    try {
      for (const n of [1, 2, 3]) {
        gravarMapa(cwd, n, { A: 'trabalho', B: 'HEAD' });
        // H6e1: com a marca de hash em cada ronda, o teto tambem nao pode grava-la
        const arqMapa = path.join(cwd, '.claude', 'sworn', 'revisao', String(n), 'mapa.json');
        fs.writeFileSync(arqMapa, JSON.stringify(Object.assign(JSON.parse(fs.readFileSync(arqMapa, 'utf8')),
          { hashDoTrabalho: 'h-teto-' + n })), 'utf8');
        gravarRonda(cwd, n, [{ lente: 'correcao', melhor: 'B',
          achados: [{ estado: 'confirmado', trecho: 'x', severidade: 'P1', arquivo: 'A.txt', linha: n * 10, descricao: 'quebra ' + n }] }]);
      }
      const r = rodar(['--sessao', 'ap2'], cwd, tmp);
      assert.strictEqual(r.status, 0, r.stdout);
      assert.strictEqual(r.json.encerrar, true, 'o teto tinha de encerrar: ' + r.stdout);
      assert.doesNotMatch(String(r.json.motivo), /aprovado/);
      assert.strictEqual(aprovadosDe(tmp, 'ap2'), undefined, 'o teto gravou aprovado');
      let hashDoTeto;
      try { hashDoTeto = JSON.parse(fs.readFileSync(path.join(tmp, 'sworn', 'ap2.json'), 'utf8')).revisadosHash; }
      catch (e) { hashDoTeto = undefined; }
      assert.strictEqual(hashDoTeto, undefined, 'o teto gravou a marca de hash');
    } finally { fs.rmSync(cwd, { recursive: true, force: true }); }
  });
});

test('apurar-ronda: revisao que NAO encerra nao conta (contador inflado e D14 sem base)', () => {
  comTmp((tmp) => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-repo-'));
    try {
      gravarRonda(cwd, 1, [{
        lente: 'correcao', melhor: 'A',
        achados: [{ estado: 'confirmado', trecho: 'x', severidade: 'P1', arquivo: 'x.js', linha: 10, o_que: 'quebra' }]
      }]);
      const r = rodar(['--sessao', 's1'], cwd, tmp);
      assert.strictEqual(r.status, 0);
      assert.strictEqual(r.json.encerrar, false, 'ronda 1 com P1 novo nao encerra');
      assert.strictEqual(contadorDe(tmp, 's1'), 0, 'nao fechou, nao conta');
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true });
    }
  });
});

test('apurar-ronda: sem --sessao, a sessao vem de CLAUDE_CODE_SESSION_ID', () => {
  comTmp((tmp) => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-repo-'));
    try {
      gravarRonda(cwd, 1, [{ lente: 'correcao', melhor: 'B', achados: [] }]);
      gravarRonda(cwd, 2, [{ lente: 'correcao', melhor: 'B', achados: [] }]);
      const r = rodar([], cwd, tmp, { CLAUDE_CODE_SESSION_ID: 'da-env' });
      assert.strictEqual(r.status, 0);
      assert.strictEqual(r.json.encerrar, true);
      assert.strictEqual(contadorDe(tmp, 'da-env'), 1, 'contou na sessao que veio do ambiente');
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true });
    }
  });
});

// Ronda 1 do 8c.5: o veredito que nao se le virava empate sem achados, passava na
// validacao e contava a ronda como seca. Um voto que falta nao e voto a favor.
test('apurar-ronda: veredito ilegivel para a apuracao, nomeia o arquivo e nao conta a revisao', () => {
  comTmp((tmp) => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-repo-'));
    try {
      gravarRonda(cwd, 1, [{ lente: 'correcao', melhor: 'B', achados: [] }]);
      gravarRonda(cwd, 2, [{ lente: 'correcao', melhor: 'B', achados: [] }]);
      fs.writeFileSync(path.join(cwd, '.claude', 'sworn', 'revisao', '2', 'vereditos', 'seguranca.json'),
        '{ "lente": "seguranca", "melhor": ', 'utf8');
      const r = rodar(['--sessao', 's1'], cwd, tmp);
      assert.strictEqual(r.status, 1, 'ronda com voto ilegivel nao pode sair 0: ' + r.stdout);
      assert.strictEqual(r.json, null, 'nao pode sair apuracao com um voto faltando: ' + r.stdout);
      assert.ok(r.stdout.includes('.claude/sworn/revisao/2/vereditos/seguranca.json'),
        'a mensagem tem de nomear o arquivo ilegivel: ' + r.stdout);
      assert.ok(/regrave/i.test(r.stdout), 'a mensagem tem de dizer o que fazer: ' + r.stdout);
      assert.strictEqual(contadorDe(tmp, 's1'), 0, 'revisao que nao se apurou nao fecha');
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true });
    }
  });
});

// Ronda 2 do 8c.10: o que se le mas nao e veredito - nao e objeto, nao tem lente, o melhor nao
// e A, B nem empate, ou os achados faltam ou nao sao lista - contava como voto sem achado e
// deixava a ronda seca. Para como o ilegivel. O achado invalido dentro de um veredito bom
// segue so descartado: um achado mal citado nao trava a ronda.
test('apurar-ronda: o que se le mas nao e veredito para a apuracao, e diz por que', () => {
  comTmp((tmp) => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-repo-'));
    try {
      gravarRonda(cwd, 1, [{ lente: 'correcao', melhor: 'B', achados: [] }]);
      gravarRonda(cwd, 2, [{ lente: 'correcao', melhor: 'B', achados: [] }]);
      const dir = path.join(cwd, '.claude', 'sworn', 'revisao', '2', 'vereditos');
      const falsos = {
        'estados.json': ['{}', ['sem lente', 'melhor', 'achados']],
        'seguranca.json': ['null', ['nao e objeto']],
        'borda.json': ['{ "lente": "borda", "melhor": "talvez", "achados": [] }', ['melhor']],
        'medidor.json': ['{ "melhor": "empate", "achados": [] }', ['sem lente']],
        'escopo.json': ['{ "lente": "escopo", "melhor": "empate" }', ['achados']],
        'design.json': ['{ "lente": "design", "melhor": "empate", "achados": 5 }', ['achados']]
      };
      for (const [f, [txt]] of Object.entries(falsos)) fs.writeFileSync(path.join(dir, f), txt, 'utf8');
      let r = rodar(['--sessao', 's1'], cwd, tmp);
      assert.strictEqual(r.status, 1, 'ronda com voto que nao e veredito nao pode sair 0: ' + r.stdout);
      assert.strictEqual(r.json, null, 'nao pode sair apuracao com um voto faltando: ' + r.stdout);
      const linhas = r.stdout.split('\n');
      for (const [f, [, motivos]] of Object.entries(falsos)) {
        const l = linhas.find((x) => x.includes('.claude/sworn/revisao/2/vereditos/' + f));
        assert.ok(l && l.startsWith('ERRO:'), 'a mensagem tem de nomear ' + f + ': ' + r.stdout);
        const ditos = l.slice(l.indexOf(f) + f.length + 2).split('; ');
        assert.strictEqual(ditos.length, motivos.length, f + ' diz os seus motivos, e so eles: ' + l);
        for (const m of motivos) assert.ok(ditos.some((d) => d.includes(m)), f + ' tem de dizer "' + m + '": ' + l);
      }
      assert.ok(/regrave/i.test(r.stdout), 'a mensagem tem de dizer o que fazer: ' + r.stdout);
      assert.strictEqual(contadorDe(tmp, 's1'), 0, 'revisao que nao se apurou nao fecha');

      for (const f of Object.keys(falsos)) fs.rmSync(path.join(dir, f));
      fs.writeFileSync(path.join(dir, 'borda.json'), JSON.stringify({ lente: 'borda', melhor: 'empate',
        achados: [{ estado: 'confirmado', trecho: 'x', severidade: 'P1', descricao: 'sem lugar' }] }), 'utf8');
      r = rodar(['--sessao', 's2'], cwd, tmp);
      assert.strictEqual(r.status, 0, 'achado invalido em veredito bom nao para a apuracao: ' + r.stdout);
      assert.ok(r.json && r.json.vereditosDescartados.some((e) => e.includes('sem lugar')),
        'o achado sem arquivo:linha segue descartado: ' + r.stdout);
      // L3 (s104), A3-05: a aprovacao com achado descartado diz isso no motivo; o descarte segue sem travar (D422).
      assert.strictEqual(r.json.encerrar, true, r.stdout);
      assert.match(r.json.motivo, /^duas rondas secas seguidas: aprovado/);
      assert.strictEqual(r.json.aprovado, true, r.stdout);
      assert.match(r.json.motivo, /1 achado\(s\) descartado\(s\)/);
      assert.match(r.json.motivo, /vereditosDescartados/);
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true });
    }
  });
});

// L3 (s104), A3-03: o mapa.json da ronda 1 traz a faixa (o preparar-revisao.js grava); a ronda 1 sem as lentes dela
// para a apuracao, como o voto que falta, e nao conta o fecho.
test('L3 A3-03: pelo CLI, ronda 1 sem as lentes da faixa para com erro e nao fecha', () => {
  comTmp((tmp) => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-repo-'));
    try {
      for (const n of [1, 2]) {
        const dir = path.join(cwd, '.claude', 'sworn', 'revisao', String(n));
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, 'mapa.json'), JSON.stringify({ arquivo: 'src/a.js',
          mapa: { A: 'trabalho', B: 'HEAD' }, faixa: 'duas' }), 'utf8');
        gravarRonda(cwd, n, [{ lente: 'correcao', melhor: 'A', achados: [] }]);
      }
      let r = rodar(['--sessao', 'cob1'], cwd, tmp);
      assert.strictEqual(r.status, 1, r.stdout);
      assert.strictEqual(r.json, null, r.stdout);
      assert.match(r.stdout, /^ERRO: .*ronda 1.*borda/m);
      assert.doesNotMatch(r.stdout, /refutados\.json/, 'o voto que falta nao manda corrigir a refutacao');
      assert.strictEqual(contadorDe(tmp, 'cob1'), 0, 'revisao que nao se apurou nao fecha');
      gravarRonda(cwd, 1, [{ lente: 'borda', melhor: 'A', achados: [] }]);
      r = rodar(['--sessao', 'cob2'], cwd, tmp);
      assert.strictEqual(r.status, 0, r.stdout);
      assert.strictEqual(r.json.motivo, 'duas rondas secas seguidas: aprovado');
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true });
    }
  });
});

// ---------------------------------------------------------------------------------------------
// T2 / itens 11 e 12 da D257 (secao 11). Os testes de cima sao do FORMATO ANTIGO (0.3.0): pasta
// numerada solta em revisao/. Daqui para baixo, a base e uma por arquivo: revisao/<id>/<n>/.
// ---------------------------------------------------------------------------------------------

const SECO = { lente: 'correcao', melhor: 'B', achados: [] };
const P1_NOVO = { lente: 'correcao', melhor: 'A',
  achados: [{ estado: 'confirmado', trecho: 'x', severidade: 'P1', arquivo: 'A.txt', linha: 3, descricao: 'quebra' }] };

/** Grava revisao/<id>/<n>/ com vereditos e mapa.json (A = trabalho, B = HEAD). */
function gravarNaBase(cwd, id, arquivo, n, vereditos) {
  const dir = path.join(cwd, '.claude', 'sworn', 'revisao', id, String(n));
  fs.mkdirSync(path.join(dir, 'vereditos'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'mapa.json'),
    JSON.stringify({ arquivo: arquivo, mapa: { A: 'trabalho', B: 'HEAD' } }), 'utf8');
  for (const v of vereditos) fs.writeFileSync(path.join(dir, 'vereditos', v.lente + '.json'), JSON.stringify(v), 'utf8');
}

function comRepo(fn) {
  comTmp((tmp) => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-bases-'));
    try { fn(cwd, tmp); } finally { fs.rmSync(cwd, { recursive: true, force: true }); }
  });
}

test('T2/item 11: --arquivo apura so a base dele, e a saida diz de qual arquivo e', () => {
  comRepo((cwd, tmp) => {
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 1, [SECO]);
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 2, [SECO]);
    gravarNaBase(cwd, 'src__b.js', 'src/b.js', 1, [P1_NOVO]);
    const a = rodar(['--sessao', 'ba', '--arquivo', 'src/a.js'], cwd, tmp);
    assert.strictEqual(a.status, 0, a.stdout);
    assert.strictEqual(a.json.encerrar, true, 'a base de a.js tem duas secas');
    assert.strictEqual(a.json.arquivo, 'src/a.js');
    assert.strictEqual(a.json.ronda, 2);
    const b = rodar(['--sessao', 'bb', '--arquivo', 'src/b.js'], cwd, tmp);
    assert.strictEqual(b.status, 0, b.stdout);
    assert.strictEqual(b.json.encerrar, false, 'a base de b.js tem P1 novo e uma ronda so');
    assert.strictEqual(b.json.arquivo, 'src/b.js');
    assert.strictEqual(b.json.ronda, 1, 'a ronda de b.js nao soma as de a.js');
    assert.strictEqual(contadorDe(tmp, 'bb'), 0);
  });
});

test('T2/item 11: --arquivo com barra invertida e normalizado como no preparar-revisao', () => {
  comRepo((cwd, tmp) => {
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 1, [SECO]);
    gravarNaBase(cwd, 'src__b.js', 'src/b.js', 1, [P1_NOVO]);
    const r = rodar(['--sessao', 'bs', '--arquivo', 'src\\a.js'], cwd, tmp);
    assert.strictEqual(r.status, 0, r.stdout);
    assert.strictEqual(r.json.arquivo, 'src/a.js');
    assert.strictEqual(r.json.rondasSecas, 1);
  });
});

test('T2/item 11: sem --arquivo e com duas bases, para com erro que lista os dois arquivos', () => {
  comRepo((cwd, tmp) => {
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 1, [SECO]);
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 2, [SECO]);
    gravarNaBase(cwd, 'src__b.js', 'src/b.js', 1, [SECO]);
    const r = rodar(['--sessao', 'dois'], cwd, tmp);
    assert.strictEqual(r.status, 1, r.stdout);
    assert.strictEqual(r.json, null, 'sem apuracao: ' + r.stdout);
    assert.ok(r.stdout.startsWith('ERRO:'), r.stdout);
    assert.ok(r.stdout.includes('src/a.js') && r.stdout.includes('src/b.js'), 'lista os dois arquivos: ' + r.stdout);
    assert.ok(r.stdout.includes('--arquivo'), 'diz o que passar: ' + r.stdout);
    assert.strictEqual(contadorDe(tmp, 'dois'), 0, 'nao apurou, nao conta');
  });
});

test('T2/item 11: sem --arquivo e com uma base so, a base e achada sozinha', () => {
  comRepo((cwd, tmp) => {
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 1, [SECO]);
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 2, [SECO]);
    const r = rodar(['--sessao', 'uma'], cwd, tmp);
    assert.strictEqual(r.status, 0, r.stdout);
    assert.strictEqual(r.json.encerrar, true);
    assert.strictEqual(r.json.arquivo, 'src/a.js');
  });
});

test('T2/item 11: revisao/ sem nenhuma ronda da o erro de "nao ha revisao"', () => {
  comRepo((cwd, tmp) => {
    fs.mkdirSync(path.join(cwd, '.claude', 'sworn', 'revisao', 'src__a.js'), { recursive: true });
    const r = rodar(['--sessao', 'zero'], cwd, tmp);
    assert.strictEqual(r.status, 1, r.stdout);
    assert.match(r.stdout, /nao ha revisao/);
  });
});

test('T2/item 11: veredito ilegivel ou invalido numa base nomeia o caminho da base, nao o da pasta plana', () => {
  comRepo((cwd, tmp) => {
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 1, [SECO]);
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 2, [SECO]);
    const dir = path.join(cwd, '.claude', 'sworn', 'revisao', 'src__a.js', '2', 'vereditos');
    fs.writeFileSync(path.join(dir, 'borda.json'), '{ "lente": ', 'utf8');
    const r = rodar(['--sessao', 'ile'], cwd, tmp);
    assert.strictEqual(r.status, 1, r.stdout);
    assert.ok(r.stdout.includes('.claude/sworn/revisao/src__a.js/2/vereditos/borda.json'), r.stdout);
    fs.rmSync(path.join(dir, 'borda.json'));
    fs.writeFileSync(path.join(dir, 'escopo.json'), JSON.stringify({ lente: 'escopo', melhor: 'talvez', achados: [] }), 'utf8');
    const r2 = rodar(['--sessao', 'inv'], cwd, tmp);
    assert.strictEqual(r2.status, 1, r2.stdout);
    assert.ok(r2.stdout.includes('.claude/sworn/revisao/src__a.js/2/vereditos/escopo.json'), r2.stdout);
  });
});

test('T2/item 11: o refutados.json e lido da base escolhida', () => {
  comRepo((cwd, tmp) => {
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 1, [P1_NOVO]);
    gravarNaBase(cwd, 'src__b.js', 'src/b.js', 1, [SECO]);
    fs.writeFileSync(path.join(cwd, '.claude', 'sworn', 'revisao', 'src__a.js', 'refutados.json'),
      JSON.stringify([{ ronda: 1, lente: 'correcao', arquivo: 'A.txt', linha: 3, severidade: 'P1', prova: 'a suite passa',
        comando: 'node --test' }]), 'utf8');
    const r = rodar(['--sessao', 'rf', '--arquivo', 'src/a.js'], cwd, tmp);
    assert.strictEqual(r.status, 0, r.stdout);
    assert.strictEqual(r.json.refutados.length, 1, 'refutacao da base dele: ' + r.stdout);
    assert.deepStrictEqual(r.json.achadosNovosP0P1, [], 'o P1 refutado nao molha a ronda');
    const r2 = rodar(['--sessao', 'rf', '--arquivo', 'src/b.js'], cwd, tmp);
    assert.deepStrictEqual(r2.json.refutados, [], 'a refutacao de a.js nao vaza para b.js');
  });
});

// D821 (D2): pelo CLI, a prova da refutacao e conferida no repositorio, a partir da pasta onde o comando roda
test('D821: pelo CLI, a refutacao vale com o simbolo na linha citada do repositorio; fora dele ou sem o simbolo, para', () => {
  comRepo((cwd, tmp) => {
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 1, [P1_NOVO]);
    fs.mkdirSync(path.join(cwd, 'lib'), { recursive: true });
    fs.writeFileSync(path.join(cwd, 'lib', 'guarda.js'), 'um\ndois\nif (!nome) return null;\nquatro\n', 'utf8');
    const refutar = (extra) => fs.writeFileSync(path.join(cwd, '.claude', 'sworn', 'revisao', 'src__a.js', 'refutados.json'),
      JSON.stringify([Object.assign({ ronda: 1, lente: 'correcao', arquivo: 'A.txt', linha: 3, severidade: 'P1' }, extra)]),
      'utf8');
    // o arquivo dentro da raiz cujo nome comeca com ".." nao e "fora dela"
    fs.writeFileSync(path.join(cwd, '..notas.md'), 'a guarda e if (!nome)\n', 'utf8');
    // oito linhas, o simbolo na 8: a citacao vale ate 2 linhas longe dele, nao 3
    fs.writeFileSync(path.join(cwd, 'lib', 'longo.js'), '1\n2\n3\n4\n5\n6\n7\nalvo();\n', 'utf8');
    // fora da raiz do teste: uma pasta de nome unico ao lado dela (nao colide com outro teste) e um link para ela
    const fora = cwd + '-fora';
    fs.mkdirSync(fora, { recursive: true });
    fs.writeFileSync(path.join(fora, 'x.js'), 'segredo\n', 'utf8');
    fs.symlinkSync(fora, path.join(cwd, 'lib', 'link'), 'junction');
    const foraRel = '../' + path.basename(fora) + '/x.js:1';
    try {
      // o simbolo na linha 3, citada como a 2 e como a 1 (ate 2 vizinhas valem), o caminho com a barra do Windows
      for (const [prova, simbolo] of [['ja tem guarda: lib/guarda.js:2', 'if (!nome)'], ['lib/guarda.js:1', 'if (!nome)'],
        ['lib\\guarda.js:3', 'if (!nome)'], ['..notas.md:1', 'if (!nome)'], ['lib/longo.js:6', 'alvo();']]) {
        refutar({ prova: prova, simbolo: simbolo });
        const ok = rodar(['--sessao', 'pr', '--arquivo', 'src/a.js'], cwd, tmp);
        assert.strictEqual(ok.status, 0, prova + ': ' + ok.stdout);
        assert.deepStrictEqual(ok.json.achadosNovosP0P1, [], prova + ': ' + ok.stdout);
      }
      for (const extra of [{ prova: 'lib/guarda.js:3', simbolo: 'return true' }, { prova: 'lib/guarda.js:40', simbolo: 'if (!nome)' },
        { prova: 'lib/nao-existe.js:3', simbolo: 'if (!nome)' }, { prova: 'lib/guarda.js:3' },
        { prova: foraRel, simbolo: 'segredo' }, { prova: 'lib/link/x.js:1', simbolo: 'segredo' },
        { prova: 'lib:3', simbolo: 'if (!nome)' }, { prova: 'lib/longo.js:5', simbolo: 'alvo();' },
        // o arquivo termina em quebra de linha: ele tem 4 linhas, e a 5 nao existe (nem com o simbolo na 4)
        { prova: 'lib/guarda.js:5', simbolo: 'quatro' }]) {
        refutar(extra);
        const r = rodar(['--sessao', 'pr', '--arquivo', 'src/a.js'], cwd, tmp);
        assert.strictEqual(r.status, 1, JSON.stringify(extra) + ': ' + r.stdout);
        assert.match(r.stdout, /ERRO: refutacao com prova que nao confere/, r.stdout);
        assert.match(r.stdout, /refutados\.json/, 'diz onde corrigir: ' + r.stdout);
      }
    } finally {
      // a pasta fora da raiz do teste sai mesmo quando um assert falha
      fs.rmSync(fora, { recursive: true, force: true });
    }
  });
});

test('T2/item 11: --arquivo sem base cai na pasta plana quando ha formato antigo', () => {
  comRepo((cwd, tmp) => {
    gravarMapa(cwd, 1, { A: 'trabalho', B: 'HEAD' });
    gravarRonda(cwd, 1, [SECO]);
    gravarMapa(cwd, 2, { A: 'trabalho', B: 'HEAD' });
    gravarRonda(cwd, 2, [SECO]);
    const r = rodar(['--sessao', 'ant', '--arquivo', 'src/a.js'], cwd, tmp);
    assert.strictEqual(r.status, 0, r.stdout);
    assert.strictEqual(r.json.encerrar, true);
    assert.strictEqual(r.json.arquivo, 'src/a.js', 'o arquivo vem do mapa.json da ultima ronda');
  });
});

test('T2/item 11: com pasta plana E bases, sem --arquivo vale a plana; com --arquivo, a base', () => {
  comRepo((cwd, tmp) => {
    gravarRonda(cwd, 1, [SECO]);
    gravarRonda(cwd, 2, [SECO]);
    gravarNaBase(cwd, 'src__b.js', 'src/b.js', 1, [P1_NOVO]);
    const plana = rodar(['--sessao', 'pl'], cwd, tmp);
    assert.strictEqual(plana.status, 0, plana.stdout);
    assert.strictEqual(plana.json.encerrar, true, 'a plana tem duas secas');
    assert.strictEqual(plana.json.arquivo, null, 'a plana desta fixture nao tem mapa.json');
    const base = rodar(['--sessao', 'pl2', '--arquivo', 'src/b.js'], cwd, tmp);
    assert.strictEqual(base.json.encerrar, false);
    assert.strictEqual(base.json.arquivo, 'src/b.js');
  });
});

// Item 12: rodar o apurador de novo numa revisao ja fechada somava revisao_fechada outra vez.
test('T2/item 12: apurar duas vezes uma revisao fechada conta revisao_fechada uma vez so', () => {
  comRepo((cwd, tmp) => {
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 1, [SECO]);
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 2, [SECO]);
    const r1 = rodar(['--sessao', 'idem'], cwd, tmp);
    assert.strictEqual(r1.json.encerrar, true);
    assert.strictEqual(r1.json.revisaoFechadaContada.revisao_fechada, 1);
    assert.strictEqual(contadorDe(tmp, 'idem'), 1);
    const fechada = JSON.parse(fs.readFileSync(
      path.join(cwd, '.claude', 'sworn', 'revisao', 'src__a.js', 'fechada.json'), 'utf8'));
    assert.strictEqual(fechada.ronda, 2);
    assert.strictEqual(fechada.sessao, 'idem');
    assert.match(fechada.motivo, /duas rondas secas/);
    const r2 = rodar(['--sessao', 'outra'], cwd, tmp);
    assert.strictEqual(r2.status, 0, r2.stdout);
    assert.strictEqual(contadorDe(tmp, 'idem'), 1, 'a segunda apuracao nao soma');
    assert.strictEqual(contadorDe(tmp, 'outra'), 0, 'nem na sessao que a rodou de novo');
    assert.strictEqual(r2.json.revisaoFechadaContada.jaContada, true);
    assert.strictEqual(r2.json.revisaoFechadaContada.sessao, 'idem', 'diz onde foi contada: a do arquivo');
    assert.strictEqual(r2.json.encerrar, true, 'o resto da saida nao muda');
    // o registro de versao antiga, sem `aprovado`, nao diz se o resultado mudou: fica como esta
    const arq = path.join(cwd, '.claude', 'sworn', 'revisao', 'src__a.js', 'fechada.json');
    const velho = JSON.stringify({ ronda: 2, sessao: 'idem' });
    fs.writeFileSync(arq, velho, 'utf8');
    const r3 = rodar(['--sessao', 'outra'], cwd, tmp);
    assert.deepStrictEqual(r3.json.revisaoFechadaContada, { jaContada: true, sessao: 'idem' }, r3.stdout);
    assert.strictEqual(fs.readFileSync(arq, 'utf8'), velho);
  });
});

test('T2/item 12: uma ronda nova numa revisao fechada e outro fecho, e conta de novo', () => {
  comRepo((cwd, tmp) => {
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 1, [SECO]);
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 2, [SECO]);
    rodar(['--sessao', 'nova'], cwd, tmp);
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 3, [SECO]);
    const r = rodar(['--sessao', 'nova'], cwd, tmp);
    assert.strictEqual(r.json.revisaoFechadaContada.revisao_fechada, 2, 'ronda 3 e fecho novo: ' + r.stdout);
    assert.strictEqual(contadorDe(tmp, 'nova'), 2);
  });
});

// A5-57 (D735): `contadores` e do turno (zera no Stop, portao-fecho.js:25-29); o numero da saida, ao lado da `sessao`,
// e o total da sessao (o do turno somado ao contadoresSessao, como o gatilho de saude le), nao so o deste turno.
test('A5-57: o revisao_fechada da saida e o total da sessao, nao so o do turno', () => {
  comRepo((cwd, tmp) => {
    fs.mkdirSync(path.join(tmp, 'sworn'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'sworn', 'turnos.json'),
      JSON.stringify({ contadoresSessao: { revisao_fechada: 3 } }), 'utf8');
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 1, [SECO]);
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 2, [SECO]);
    const r = rodar(['--sessao', 'turnos'], cwd, tmp);
    assert.strictEqual(r.json.revisaoFechadaContada.revisao_fechada, 4, r.stdout);
    assert.strictEqual(contadorDe(tmp, 'turnos'), 1, 'o balde do turno segue +1: o portao de fecho descarrega so ele');
  });
});

test('T2/item 12: revisao que nao fecha nao grava fechada.json e a saida segue como antes', () => {
  comRepo((cwd, tmp) => {
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 1, [P1_NOVO]);
    const r = rodar(['--sessao', 'aberta'], cwd, tmp);
    assert.strictEqual(r.json.encerrar, false);
    assert.strictEqual(r.json.revisaoFechadaContada, null);
    assert.strictEqual(fs.existsSync(path.join(cwd, '.claude', 'sworn', 'revisao', 'src__a.js', 'fechada.json')), false);
  });
});

test('T2/item 12: no formato antigo o fechada.json fica na pasta plana e tambem conta uma vez', () => {
  comRepo((cwd, tmp) => {
    gravarRonda(cwd, 1, [SECO]);
    gravarRonda(cwd, 2, [SECO]);
    rodar(['--sessao', 'ant1'], cwd, tmp);
    assert.ok(fs.existsSync(path.join(cwd, '.claude', 'sworn', 'revisao', 'fechada.json')));
    const r = rodar(['--sessao', 'ant1'], cwd, tmp);
    assert.strictEqual(contadorDe(tmp, 'ant1'), 1);
    assert.strictEqual(r.json.revisaoFechadaContada.jaContada, true);
  });
});

// Ronda 1 da T4: --arquivo de um arquivo sem base, com pasta plana de OUTRO arquivo, apurava a
// plana calado e podia contar o fecho dela como o do arquivo pedido.
test('T4/r1: --arquivo sem base e com pasta plana de outro arquivo para com erro que nomeia os dois', () => {
  comRepo((cwd, tmp) => {
    gravarMapa(cwd, 1, { A: 'trabalho', B: 'HEAD' });
    gravarRonda(cwd, 1, [SECO]);
    gravarMapa(cwd, 2, { A: 'trabalho', B: 'HEAD' });
    gravarRonda(cwd, 2, [SECO]);
    const r = rodar(['--sessao', 'outro', '--arquivo', 'src/b.js'], cwd, tmp);
    assert.strictEqual(r.status, 1, r.stdout);
    assert.strictEqual(r.json, null, 'sem apuracao: ' + r.stdout);
    assert.ok(r.stdout.includes('src/a.js') && r.stdout.includes('src/b.js'), r.stdout);
    assert.strictEqual(contadorDe(tmp, 'outro'), 0, 'nao apurou, nao conta');
  });
});

test('T4/r1: --arquivo sem revisao nenhuma diz como prepara-la', () => {
  comRepo((cwd, tmp) => {
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 1, [SECO]);
    const r = rodar(['--sessao', 'sem', '--arquivo', 'src/x.js'], cwd, tmp);
    assert.strictEqual(r.status, 1, r.stdout);
    assert.ok(r.stdout.includes('preparar-revisao.js --arquivo src/x.js'), r.stdout);
  });
});

// Ronda 1 da T4: o fechada.json era gravado ANTES de contar. Se a contagem falhava, a reapuracao
// dizia "ja contada" sem nunca ter contado. Agora fechada.json existir quer dizer que contou.
test('T4/r1: se a contagem do fecho falha, fechada.json nao e gravado e a saida diz o que fazer', () => {
  comRepo((cwd, tmp) => {
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 1, [SECO]);
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 2, [SECO]);
    const arquivoNoLugarDaPasta = path.join(tmp, 'nao-e-pasta');
    fs.writeFileSync(arquivoNoLugarDaPasta, 'x', 'utf8');
    const r = rodar(['--sessao', 'falha'], cwd, arquivoNoLugarDaPasta);
    assert.strictEqual(r.status, 1, r.stdout);
    assert.ok(r.stdout.startsWith('ERRO:'), r.stdout);
    assert.match(r.stdout, /de novo/);
    assert.strictEqual(fs.existsSync(path.join(cwd, '.claude', 'sworn', 'revisao', 'src__a.js', 'fechada.json')), false);
  });
});

test('T4/r1: fechada.json ilegivel para com erro em vez de contar o fecho outra vez', () => {
  comRepo((cwd, tmp) => {
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 1, [SECO]);
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 2, [SECO]);
    fs.writeFileSync(path.join(cwd, '.claude', 'sworn', 'revisao', 'src__a.js', 'fechada.json'), '{ "ronda": ', 'utf8');
    const r = rodar(['--sessao', 'trunc'], cwd, tmp);
    assert.strictEqual(r.status, 1, r.stdout);
    assert.ok(r.stdout.includes('fechada.json'), r.stdout);
    assert.strictEqual(contadorDe(tmp, 'trunc'), 0, 'nao conta de novo');
  });
});

// Ronda 2 da T4.
test('T4/r2: pasta plana sem mapa.json nao aceita --arquivo calada', () => {
  comRepo((cwd, tmp) => {
    gravarRonda(cwd, 1, [SECO]);
    gravarRonda(cwd, 2, [SECO]);
    const r = rodar(['--sessao', 'semmapa', '--arquivo', 'src/b.js'], cwd, tmp);
    assert.strictEqual(r.status, 1, r.stdout);
    assert.ok(r.stdout.includes('nao diz de qual arquivo') && r.stdout.includes('sem --arquivo'), r.stdout);
    assert.strictEqual(contadorDe(tmp, 'semmapa'), 0, 'nao apurou, nao conta');
  });
});

test('T4/r2: se fechada.json nao se grava depois de contar, a saida diz que o fecho ja foi contado', () => {
  comRepo((cwd, tmp) => {
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 1, [SECO]);
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 2, [SECO]);
    const preload = path.join(tmp, 'falha-fechada.js');
    fs.writeFileSync(preload, "const fs = require('fs'); const w = fs.writeFileSync;\n" +
      "fs.writeFileSync = function (p) { if (String(p).endsWith('fechada.json')) throw new Error('EACCES simulado'); " +
      'return w.apply(this, arguments); };\n', 'utf8');
    // No NODE_OPTIONS entre aspas a barra invertida vira escape: o caminho vai com barra normal.
    const r = rodar(['--sessao', 'grava'], cwd, tmp, { NODE_OPTIONS: '--require "' + preload.split(path.sep).join('/') + '"' });
    assert.strictEqual(r.status, 1, r.stdout);
    assert.ok(r.stdout.startsWith('ERRO:'), r.stdout);
    assert.match(r.stdout, /fecho foi contado/);
    assert.strictEqual(contadorDe(tmp, 'grava'), 1, 'contou uma vez, e a saida diz isso');
  });
});

test('T4/r2: --arquivo sem caminho para com erro em vez de apurar sem filtro', () => {
  comRepo((cwd, tmp) => {
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 1, [SECO]);
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 2, [SECO]);
    const r = rodar(['--sessao', 'vazio', '--arquivo'], cwd, tmp);
    assert.strictEqual(r.status, 1, r.stdout);
    assert.match(r.stdout, /--arquivo sem caminho/);
    assert.strictEqual(contadorDe(tmp, 'vazio'), 0, 'nao apurou, nao conta');
    const r2 = rodar(['--arquivo', '--sessao', 'vazio'], cwd, tmp);
    assert.strictEqual(r2.status, 1, r2.stdout);
    assert.match(r2.stdout, /--arquivo sem caminho/);
  });
});

test('T4/r2: erro de leitura que nao e pasta ausente sai com a causa, e nao como "nao ha revisao"', () => {
  comRepo((cwd, tmp) => {
    fs.mkdirSync(path.join(cwd, '.claude', 'sworn', 'revisao'), { recursive: true });
    fs.writeFileSync(path.join(cwd, '.claude', 'sworn', 'revisao', 'src__x.js'), 'nao e pasta', 'utf8');
    const r = rodar(['--sessao', 'enotdir', '--arquivo', 'src/x.js'], cwd, tmp);
    assert.strictEqual(r.status, 1, r.stdout);
    assert.ok(!r.stdout.includes('nao ha revisao'), r.stdout);
    assert.match(r.stdout, /ENOTDIR/);
  });
});

test('T4/r2: sem revisao nenhuma, o erro diz como preparar uma', () => {
  comRepo((cwd, tmp) => {
    fs.mkdirSync(path.join(cwd, '.claude', 'sworn', 'revisao'), { recursive: true });
    const r = rodar(['--sessao', 'nada'], cwd, tmp);
    assert.strictEqual(r.status, 1, r.stdout);
    assert.match(r.stdout, /nao ha revisao/);
    assert.ok(r.stdout.includes('preparar-revisao.js --arquivo'), r.stdout);
  });
});

// ---------------------------------------------------------------------------------------------
// 0.3.2 (frente sworn-p2-d258), T1: itens 2, 3, 4, 6 e 7 do apurar-ronda.js. O item 1 e o 5 sao
// a remocao de um catch que nada alcancava: nao ha comportamento novo para prender.
// ---------------------------------------------------------------------------------------------

function baseFechada(cwd) {
  gravarNaBase(cwd, 'src__a.js', 'src/a.js', 1, [SECO]);
  gravarNaBase(cwd, 'src__a.js', 'src/a.js', 2, [SECO]);
  return path.join(cwd, '.claude', 'sworn', 'revisao', 'src__a.js');
}

/** O estado da sessao que --sessao/ambiente aponta: nada pode ter sido escrito em SWORN_TMP. */
function nadaGravadoEm(tmp) {
  return !fs.existsSync(path.join(tmp, 'sworn')) || fs.readdirSync(path.join(tmp, 'sworn')).length === 0;
}

test('0.3.2/item 2: sessao fora de [a-zA-Z0-9_-] para com erro, sem contar e sem gravar fechada.json', () => {
  comRepo((cwd, tmp) => {
    const base = baseFechada(cwd);
    for (const ruim of ['a/b', '..\\x', 'com espaco', 'a.b']) {
      const r = rodar(['--sessao', ruim], cwd, tmp);
      assert.strictEqual(r.status, 1, '"' + ruim + '" nao pode sair 0: ' + r.stdout);
      assert.ok(r.stdout.startsWith('ERRO:'), r.stdout);
      assert.ok(r.stdout.includes('--sessao') && r.stdout.includes(ruim), 'diz de onde veio e o valor: ' + r.stdout);
      assert.ok(/letras/.test(r.stdout), 'diz a forma aceita: ' + r.stdout);
      assert.strictEqual(r.json, null, 'sem apuracao: ' + r.stdout);
      assert.strictEqual(fs.existsSync(path.join(base, 'fechada.json')), false, 'nao grava o fecho');
      assert.ok(nadaGravadoEm(tmp), 'nao conta em sessao nenhuma');
    }
    const env = rodar([], cwd, tmp, { CLAUDE_CODE_SESSION_ID: 'da env' });
    assert.strictEqual(env.status, 1, env.stdout);
    assert.ok(env.stdout.includes('CLAUDE_CODE_SESSION_ID'), 'o valor do ambiente diz que veio do ambiente: ' + env.stdout);
    assert.strictEqual(fs.existsSync(path.join(base, 'fechada.json')), false);
    assert.ok(nadaGravadoEm(tmp));
  });
});

test('P3.2 (seguranca): o fechada.json nao sai do projeto por um link que veio no clone; pelo do dono, sai', (t) => {
  for (const doClone of [false, true]) {
    comRepo((cwd, tmp) => {
      const fora = comum.temporaria('sworn-link-fora-');
      const base = baseFechada(cwd);
      const git = function (args, entrada) {
        return spawnSync('git', args, { cwd: cwd, encoding: 'utf8', input: entrada || '', windowsHide: true }).stdout.trim();
      };
      git(['init', '-q']);
      fs.cpSync(path.dirname(base), path.join(fora, 'revisao'), { recursive: true });
      fs.rmSync(path.dirname(base), { recursive: true, force: true });
      try { fs.symlinkSync(path.join(fora, 'revisao'), path.dirname(base), 'junction'); } catch (e) {
        t.skip('nao deu para criar link neste disco ou usuario (' + e.code + ')');
        return;
      }
      if (doClone) {
        git(['update-index', '--add', '--cacheinfo', '120000,' + git(['hash-object', '-w', '--stdin'], '../fora') + ',.claude/sworn/revisao']);
      }
      const r = rodar(['--sessao', 'link', '--arquivo', 'src/a.js'], cwd, tmp);
      assert.strictEqual(fs.existsSync(path.join(fora, 'revisao', 'src__a.js', 'fechada.json')), !doClone, r.stdout);
      assert.strictEqual(r.status, doClone ? 1 : 0, r.stdout);
      fs.unlinkSync(path.dirname(base));
    });
  }
});

test('0.3.2/item 3: --sessao sem valor para com erro, mesmo com o ambiente e mesmo sem revisao fechada', () => {
  comRepo((cwd, tmp) => {
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 1, [P1_NOVO]);
    const casos = [['--sessao'], ['--sessao', '--arquivo', 'src/a.js'], ['--arquivo', 'src/a.js', '--sessao']];
    for (const args of casos) {
      const r = rodar(args, cwd, tmp, { CLAUDE_CODE_SESSION_ID: 'da-env' });
      assert.strictEqual(r.status, 1, args.join(' ') + ' nao pode sair 0: ' + r.stdout);
      assert.match(r.stdout, /--sessao sem valor/);
      assert.strictEqual(r.json, null, 'sem apuracao: ' + r.stdout);
    }
  });
  comRepo((cwd, tmp) => {
    const vazio = rodar(['--sessao'], cwd, tmp);
    assert.strictEqual(vazio.status, 1, vazio.stdout);
    assert.match(vazio.stdout, /--sessao sem valor/, 'o erro nao espera a base: ' + vazio.stdout);
  });
});

test('0.3.2/item 4: refutados.json ilegivel cita o caminho da base e diz o que fazer', () => {
  comRepo((cwd, tmp) => {
    baseFechada(cwd);
    fs.writeFileSync(path.join(cwd, '.claude', 'sworn', 'revisao', 'src__a.js', 'refutados.json'), '[ { "ronda": ', 'utf8');
    const r = rodar(['--sessao', 'refile'], cwd, tmp);
    assert.strictEqual(r.status, 1, r.stdout);
    assert.strictEqual(r.json, null, r.stdout);
    assert.ok(r.stdout.includes('.claude/sworn/revisao/src__a.js/refutados.json'), 'cita o caminho: ' + r.stdout);
    assert.ok(/corrija/i.test(r.stdout) && /apague/i.test(r.stdout), 'diz o que fazer: ' + r.stdout);
    assert.match(r.stdout, /de novo/);
    assert.strictEqual(contadorDe(tmp, 'refile'), 0, 'nao apurou, nao conta');
  });
});

test('0.3.2/item 6: fechada.json que se le mas nao tem "ronda" inteira para com erro, sem recontar', () => {
  comRepo((cwd, tmp) => {
    const base = baseFechada(cwd);
    const arq = path.join(base, 'fechada.json');
    for (const conteudo of ['{}', '5', '[]', 'null', '{"ronda":"2"}', '{"ronda":2.5}']) {
      fs.writeFileSync(arq, conteudo, 'utf8');
      const r = rodar(['--sessao', 'forma'], cwd, tmp);
      assert.strictEqual(r.status, 1, conteudo + ' nao pode sair 0: ' + r.stdout);
      assert.ok(r.stdout.startsWith('ERRO:') && r.stdout.includes('fechada.json'), r.stdout);
      assert.ok(/apague/i.test(r.stdout) && /de novo/.test(r.stdout), 'diz o que fazer: ' + r.stdout);
      assert.strictEqual(r.json, null, r.stdout);
      assert.strictEqual(contadorDe(tmp, 'forma'), 0, conteudo + ' nao conta de novo');
      assert.strictEqual(fs.readFileSync(arq, 'utf8'), conteudo, 'o arquivo fica como estava');
    }
  });
});

test('0.3.2/item 7: o arquivo do mapa.json da pasta plana com barra invertida ou "./" ainda e o pedido', () => {
  comRepo((cwd, tmp) => {
    gravarRonda(cwd, 1, [SECO]);
    gravarRonda(cwd, 2, [SECO]);
    const mapa2 = path.join(cwd, '.claude', 'sworn', 'revisao', '2', 'mapa.json');
    gravarMapa(cwd, 1, { A: 'trabalho', B: 'HEAD' });
    for (const grafia of ['src\\a.js', './src/a.js', '.\\src\\a.js']) {
      fs.writeFileSync(mapa2, JSON.stringify({ arquivo: grafia, mapa: { A: 'trabalho', B: 'HEAD' } }), 'utf8');
      const r = rodar(['--sessao', 'grafia-' + grafia.length, '--arquivo', 'src/a.js'], cwd, tmp);
      assert.strictEqual(r.status, 0, '"' + grafia + '" e o mesmo arquivo: ' + r.stdout);
      assert.strictEqual(r.json.encerrar, true);
      const outro = rodar(['--sessao', 'outro-' + grafia.length, '--arquivo', 'src/b.js'], cwd, tmp);
      assert.strictEqual(outro.status, 1, 'outro arquivo segue recusado: ' + outro.stdout);
      assert.ok(outro.stdout.includes('nao de src/b.js'), outro.stdout);
    }
  });
});

// ---------------------------------------------------------------------------------------------
// 0.3.3 (frente sworn-033), T1: defeito 1 e itens 3 a 8 do apurar-ronda.js.
// ---------------------------------------------------------------------------------------------

const REL_BASE = '.claude/sworn/revisao/src__a.js';

// Defeito 1: o readdir dos vereditos zerava em qualquer erro, e a ronda sem voto contava como seca:
// duas pastas sem veredito nenhum fechavam aprovado, placar 0/0/0.
test('0.3.3/item 1: ronda sem veredito (pasta ausente, vazia ou sem .json) para com erro que cita a pasta', () => {
  comRepo((cwd, tmp) => {
    const base = baseFechada(cwd);
    const dir2 = path.join(base, '2', 'vereditos');
    const guardado = fs.readFileSync(path.join(dir2, 'correcao.json'), 'utf8');
    const casos = {
      ausente: () => {},
      vazia: () => fs.mkdirSync(dir2),
      'so com outro tipo de arquivo': () => { fs.mkdirSync(dir2); fs.writeFileSync(path.join(dir2, 'nota.txt'), 'x', 'utf8'); }
    };
    for (const [nome, monta] of Object.entries(casos)) {
      fs.rmSync(dir2, { recursive: true, force: true });
      monta();
      const r = rodar(['--sessao', 'sem-voto'], cwd, tmp);
      assert.strictEqual(r.status, 1, nome + ' nao pode sair 0: ' + r.stdout);
      assert.ok(r.stdout.startsWith('ERRO:'), r.stdout);
      assert.ok(r.stdout.includes(REL_BASE + '/2/vereditos/'), nome + ': cita a pasta da ronda: ' + r.stdout);
      assert.ok(!r.stdout.includes(REL_BASE + '/1/vereditos/'), nome + ': so a ronda que falta: ' + r.stdout);
      assert.ok(/Passo 2 do \/sworn:review/.test(r.stdout) && /apague/i.test(r.stdout) && /de novo/.test(r.stdout),
        nome + ': diz o que fazer: ' + r.stdout);
      assert.strictEqual(r.json, null, 'sem apuracao: ' + r.stdout);
      assert.strictEqual(fs.existsSync(path.join(base, 'fechada.json')), false, 'nao grava o fecho');
      assert.ok(nadaGravadoEm(tmp), 'nao conta em sessao nenhuma');
    }
    // as duas rondas sem voto: o caso que fechava aprovado. Cada ronda sai citada.
    fs.rmSync(path.join(base, '1', 'vereditos'), { recursive: true, force: true });
    const duas = rodar(['--sessao', 'sem-voto'], cwd, tmp);
    assert.strictEqual(duas.status, 1, duas.stdout);
    assert.ok(duas.stdout.includes(REL_BASE + '/1/vereditos/') && duas.stdout.includes(REL_BASE + '/2/vereditos/'), duas.stdout);
    assert.ok(nadaGravadoEm(tmp));
    // controle: com os vereditos de volta, a mesma base fecha
    fs.mkdirSync(dir2, { recursive: true });
    fs.writeFileSync(path.join(dir2, 'correcao.json'), guardado, 'utf8');
    fs.mkdirSync(path.join(base, '1', 'vereditos'), { recursive: true });
    fs.writeFileSync(path.join(base, '1', 'vereditos', 'correcao.json'), guardado, 'utf8');
    const ok = rodar(['--sessao', 'sem-voto'], cwd, tmp);
    assert.strictEqual(ok.status, 0, ok.stdout);
    assert.strictEqual(ok.json.encerrar, true);
  });
});

test('0.3.3/item 1: no formato antigo a ronda sem veredito tambem para, e pasta que nao se le sai com a causa', () => {
  comRepo((cwd, tmp) => {
    gravarRonda(cwd, 1, [SECO]);
    gravarRonda(cwd, 2, [SECO]);
    const dir2 = path.join(cwd, '.claude', 'sworn', 'revisao', '2', 'vereditos');
    fs.rmSync(dir2, { recursive: true, force: true });
    const r = rodar(['--sessao', 'ant-vazio'], cwd, tmp);
    assert.strictEqual(r.status, 1, r.stdout);
    assert.ok(r.stdout.includes('.claude/sworn/revisao/2/vereditos/'), r.stdout);
    assert.ok(nadaGravadoEm(tmp));
    // vereditos que e arquivo, e nao pasta: nao e "ausente", e a causa do erro de leitura vai na mensagem
    fs.writeFileSync(dir2, 'nao e pasta', 'utf8');
    const e = rodar(['--sessao', 'ant-vazio'], cwd, tmp);
    assert.strictEqual(e.status, 1, e.stdout);
    assert.ok(e.stdout.includes('.claude/sworn/revisao/2/vereditos/') && /ENOTDIR/.test(e.stdout), e.stdout);
    assert.ok(!/Passo 2/.test(e.stdout), 'nao e o caso da pasta ausente: ' + e.stdout);
    assert.ok(nadaGravadoEm(tmp));
  });
});

// Item 3: o refutados.json que se le mas nao e lista virava [] calado, e a refutacao que faltava sumia.
test('0.3.3/item 3: refutados.json que se le mas nao e lista para com erro que cita o arquivo e a forma', () => {
  comRepo((cwd, tmp) => {
    const base = baseFechada(cwd);
    for (const conteudo of ['{}', '5', 'null', '"x"', '{"ronda":1,"prova":"x"}', 'true']) {
      fs.writeFileSync(path.join(base, 'refutados.json'), conteudo, 'utf8');
      const r = rodar(['--sessao', 'ref-forma'], cwd, tmp);
      assert.strictEqual(r.status, 1, conteudo + ' nao pode sair 0: ' + r.stdout);
      assert.ok(r.stdout.startsWith('ERRO:'), r.stdout);
      assert.ok(r.stdout.includes(REL_BASE + '/refutados.json'), 'cita o arquivo: ' + r.stdout);
      assert.ok(r.stdout.includes('[]') && /lista/.test(r.stdout), 'diz a forma: ' + r.stdout);
      assert.strictEqual(r.json, null, r.stdout);
      assert.strictEqual(fs.existsSync(path.join(base, 'fechada.json')), false);
      assert.ok(nadaGravadoEm(tmp), conteudo + ' nao conta');
    }
    // controle: [] e a forma de "sem refutacao" e segue valendo
    fs.writeFileSync(path.join(base, 'refutados.json'), '[]', 'utf8');
    const ok = rodar(['--sessao', 'ref-forma'], cwd, tmp);
    assert.strictEqual(ok.status, 0, ok.stdout);
    assert.deepStrictEqual(ok.json.refutados, []);
  });
});

// Item 4: o valor do AMBIENTE so se valida quando vai ser usado (a revisao fecha e o fecho nao foi contado).
test('0.3.3/item 4: CLAUDE_CODE_SESSION_ID invalido nao para a ronda que nao fecha nem o fecho ja contado', () => {
  comRepo((cwd, tmp) => {
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 1, [P1_NOVO]);
    const r = rodar([], cwd, tmp, { CLAUDE_CODE_SESSION_ID: 'com espaco' });
    assert.strictEqual(r.status, 0, 'ronda que nao fecha nao usa a sessao: ' + r.stdout);
    assert.strictEqual(r.json.encerrar, false);
    assert.strictEqual(r.json.revisaoFechadaContada, null);
    // o --sessao e entrada de quem roda: segue validado no topo, fechando ou nao
    const s = rodar(['--sessao', 'a/b'], cwd, tmp, { CLAUDE_CODE_SESSION_ID: 'da-env' });
    assert.strictEqual(s.status, 1, s.stdout);
    assert.match(s.stdout, /--sessao/);
    assert.strictEqual(s.json, null, s.stdout);
  });
  comRepo((cwd, tmp) => {
    baseFechada(cwd);
    assert.strictEqual(rodar(['--sessao', 'boa'], cwd, tmp).status, 0);
    const j = rodar([], cwd, tmp, { CLAUDE_CODE_SESSION_ID: 'com espaco' });
    assert.strictEqual(j.status, 0, 'fecho ja contado nao usa a sessao: ' + j.stdout);
    assert.strictEqual(j.json.revisaoFechadaContada.jaContada, true);
  });
});

// Item 5: a mesma grafia de arquivo. `a/../b` se normaliza; grafia que so difere na caixa e o mesmo
// arquivo SE o disco disser (mesmo dev+ino), sem olhar a plataforma.
function trocaMapaDaRonda2(cwd, arquivo) {
  fs.writeFileSync(path.join(cwd, '.claude', 'sworn', 'revisao', '2', 'mapa.json'),
    JSON.stringify({ arquivo: arquivo, mapa: { A: 'trabalho', B: 'HEAD' } }), 'utf8');
}

test('0.3.3/item 5: o arquivo do mapa.json com "../" no meio do caminho ainda e o pedido', () => {
  comRepo((cwd, tmp) => {
    gravarRonda(cwd, 1, [SECO]);
    gravarRonda(cwd, 2, [SECO]);
    gravarMapa(cwd, 1, { A: 'trabalho', B: 'HEAD' });
    for (const grafia of ['src/../src/a.js', 'src\\..\\src\\a.js', './src/x/../a.js']) {
      trocaMapaDaRonda2(cwd, grafia);
      const r = rodar(['--sessao', 'norm', '--arquivo', 'src/a.js'], cwd, tmp);
      assert.strictEqual(r.status, 0, '"' + grafia + '" e o mesmo arquivo: ' + r.stdout);
      assert.strictEqual(r.json.encerrar, true);
    }
    // controle: normalizar nao junta arquivos diferentes
    trocaMapaDaRonda2(cwd, 'src/../src/b.js');
    const outro = rodar(['--sessao', 'norm2', '--arquivo', 'src/a.js'], cwd, tmp);
    assert.strictEqual(outro.status, 1, outro.stdout);
    assert.ok(outro.stdout.includes('nao de src/a.js'), outro.stdout);
  });
});

/**
 * Preload que faz o disco "dizer" o dev+ino dos dois nomes: mesmo arquivo, ou (INO_DIFERENTE) arquivos
 * distintos. F2-13: ZERO=ino ou ZERO=dev faz o disco dizer 0 nesse campo (sistema de arquivos que nao o preenche).
 */
function preloadDoDisco() {
  const fs = require('fs');
  const original = fs.statSync;
  fs.statSync = function (p) {
    const q = String(p).split('\\').join('/');
    if (/\/(src\/a\.js|SRC\/A\.JS)$/.test(q)) {
      return { dev: process.env.ZERO === 'dev' ? 0n : 1n,
        ino: process.env.ZERO === 'ino' ? 0n : ((process.env.INO_DIFERENTE && /SRC/.test(q)) ? 9n : 5n) };
    }
    return original.apply(this, arguments);
  };
}

test('0.3.3/item 5: grafia que so difere na caixa e o mesmo arquivo se o disco disser (mesmo dev e ino)', () => {
  comRepo((cwd, tmp) => {
    gravarRonda(cwd, 1, [SECO]);
    gravarRonda(cwd, 2, [SECO]);
    gravarMapa(cwd, 1, { A: 'trabalho', B: 'HEAD' });
    const preload = path.join(tmp, 'disco.js');
    fs.writeFileSync(preload, '(' + preloadDoDisco.toString() + ')();\n', 'utf8');
    const opcoes = '--require "' + preload.split(path.sep).join('/') + '"';
    trocaMapaDaRonda2(cwd, 'SRC/A.JS');
    const igual = rodar(['--sessao', 'caixa', '--arquivo', 'src/a.js'], cwd, tmp, { NODE_OPTIONS: opcoes });
    assert.strictEqual(igual.status, 0, 'o disco diz que e o mesmo: ' + igual.stdout);
    assert.strictEqual(igual.json.encerrar, true);
    // o disco diz que sao dois arquivos: a caixa sozinha nao junta
    const distintos = rodar(['--sessao', 'caixa2', '--arquivo', 'src/a.js'], cwd, tmp,
      { NODE_OPTIONS: opcoes, INO_DIFERENTE: '1' });
    assert.strictEqual(distintos.status, 1, distintos.stdout);
    assert.ok(distintos.stdout.includes('nao de src/a.js'), distintos.stdout);
    // sem o disco confirmar (nenhum dos dois existe), a caixa sozinha tambem nao junta
    trocaMapaDaRonda2(cwd, 'SRC/X.JS');
    const inexistente = rodar(['--sessao', 'caixa3', '--arquivo', 'src/x.js'], cwd, tmp, { NODE_OPTIONS: opcoes });
    assert.strictEqual(inexistente.status, 1, inexistente.stdout);
  });
});

test('0.3.3/item 5: no disco real, a caixa diferente so junta se o sistema de arquivos a trata como a mesma', () => {
  comRepo((cwd, tmp) => {
    gravarRonda(cwd, 1, [SECO]);
    gravarRonda(cwd, 2, [SECO]);
    gravarMapa(cwd, 1, { A: 'trabalho', B: 'HEAD' });
    fs.mkdirSync(path.join(cwd, 'src'), { recursive: true });
    fs.writeFileSync(path.join(cwd, 'src', 'a.js'), 'x', 'utf8');
    trocaMapaDaRonda2(cwd, 'SRC/A.JS');
    const insensivel = fs.existsSync(path.join(cwd, 'SRC', 'A.JS'));
    const r = rodar(['--sessao', 'real', '--arquivo', 'src/a.js'], cwd, tmp);
    assert.strictEqual(r.status, insensivel ? 0 : 1,
      (insensivel ? 'disco insensivel a caixa: mesmo arquivo. ' : 'disco sensivel a caixa: outro nome. ') + r.stdout);
  });
});

// Item 6: mapa.json ausente (pacote antigo) segue sem mapa; presente e corrompido virava "sem mapa" calado
// e a ronda contava pelos dois lados.
test('0.3.3/item 6: mapa.json presente e corrompido para com erro que cita o arquivo; ausente segue = pacote antigo', () => {
  comRepo((cwd, tmp) => {
    const base = baseFechada(cwd);
    const mapa2 = path.join(base, '2', 'mapa.json');
    const ruins = ['{ "arquivo": ', '[]', '5', 'null', '"x"', '{"arquivo":"src/a.js"}',
      '{"arquivo":"src/a.js","mapa":5}', '{"arquivo":"src/a.js","mapa":[]}', '{"arquivo":"src/a.js","mapa":null}'];
    for (const conteudo of ruins) {
      fs.writeFileSync(mapa2, conteudo, 'utf8');
      const r = rodar(['--sessao', 'mapa'], cwd, tmp);
      assert.strictEqual(r.status, 1, conteudo + ' nao pode sair 0: ' + r.stdout);
      assert.ok(r.stdout.startsWith('ERRO:'), r.stdout);
      assert.ok(r.stdout.includes(REL_BASE + '/2/mapa.json'), 'cita o arquivo: ' + r.stdout);
      assert.ok(/prepare a ronda de novo/i.test(r.stdout), 'diz o que fazer: ' + r.stdout);
      assert.strictEqual(r.json, null, r.stdout);
      assert.strictEqual(fs.existsSync(path.join(base, 'fechada.json')), false);
      assert.ok(nadaGravadoEm(tmp), conteudo + ' nao conta');
    }
    // ausente (ENOENT) segue como pacote antigo: conta pelos dois lados e a saida diz a ronda
    fs.rmSync(mapa2);
    const ok = rodar(['--sessao', 'mapa'], cwd, tmp);
    assert.strictEqual(ok.status, 0, ok.stdout);
    assert.deepStrictEqual(ok.json.rondasSemMapa, [2]);
    assert.strictEqual(ok.json.encerrar, true);
  });
  // o arquivoDaBase tambem le o mapa.json: pasta plana com --arquivo
  comRepo((cwd, tmp) => {
    gravarRonda(cwd, 1, [SECO]);
    gravarRonda(cwd, 2, [SECO]);
    fs.writeFileSync(path.join(cwd, '.claude', 'sworn', 'revisao', '2', 'mapa.json'), '{ "arquivo": ', 'utf8');
    const r = rodar(['--sessao', 'mapa-plana', '--arquivo', 'src/a.js'], cwd, tmp);
    assert.strictEqual(r.status, 1, r.stdout);
    assert.ok(r.stdout.includes('.claude/sworn/revisao/2/mapa.json'), r.stdout);
    assert.ok(nadaGravadoEm(tmp));
  });
});

// Item 7: o erro do apurar dizia o defeito da refutacao e parava ali.
test('0.3.3/item 7: refutacao invalida cita o arquivo da base e diz o que corrigir', () => {
  comRepo((cwd, tmp) => {
    const base = baseFechada(cwd);
    const refs = [
      [{ ronda: 1, lente: 'correcao', arquivo: 'A.txt', linha: 3, severidade: 'P1' }, /prova/],
      [{ ronda: 1, lente: 'correcao', arquivo: 'mapa.json', linha: 3, severidade: 'P1', prova: 'x.js:1' }, /A\.txt ou B\.txt/]
    ];
    for (const [ref, defeito] of refs) {
      fs.writeFileSync(path.join(base, 'refutados.json'), JSON.stringify([ref]), 'utf8');
      const r = rodar(['--sessao', 'ref-prox'], cwd, tmp);
      assert.strictEqual(r.status, 1, r.stdout);
      assert.ok(r.stdout.startsWith('ERRO:') && defeito.test(r.stdout), 'segue dizendo o defeito: ' + r.stdout);
      assert.ok(r.stdout.includes(REL_BASE + '/refutados.json'), 'cita o arquivo a corrigir: ' + r.stdout);
      assert.ok(/corrija a refutacao/i.test(r.stdout) && /de novo/.test(r.stdout), 'diz o proximo passo: ' + r.stdout);
      assert.strictEqual(r.json, null, r.stdout);
      assert.ok(nadaGravadoEm(tmp));
    }
  });
});

// Item 8: sem --sessao e sem ambiente o fecho conta em "sem-sessao", e ninguem le esse contador.
test('0.3.3/item 8: fecho sem sessao avisa que nao entrou no contador de nenhuma sessao, sem mandar rodar de novo', () => {
  comRepo((cwd, tmp) => {
    const base = baseFechada(cwd);
    const r = rodar([], cwd, tmp);
    assert.strictEqual(r.status, 0, r.stdout);
    assert.strictEqual(r.json.revisaoFechadaContada.sessao, 'sem-sessao');
    const aviso = r.json.revisaoFechadaContada.aviso;
    assert.strictEqual(typeof aviso, 'string', 'o fecho traz o aviso: ' + r.stdout);
    assert.ok(/nenhuma sessao/.test(aviso) && aviso.includes('--sessao <id>'), 'diz o que passar da proxima vez: ' + aviso);
    assert.ok(aviso.includes(REL_BASE + '/fechada.json'), 'diz que o fecho ja esta registrado: ' + aviso);
    assert.ok(!/de novo|outra vez|repita|rode/i.test(aviso), 'rodar de novo nao recontaria: nao pode mandar: ' + aviso);
    assert.ok(fs.existsSync(path.join(base, 'fechada.json')), 'o fecho foi registrado');
    // rodar de novo nao recontou e nao traz o aviso (o fecho ja foi contado)
    const de2 = rodar([], cwd, tmp);
    assert.strictEqual(de2.json.revisaoFechadaContada.jaContada, true);
    assert.strictEqual(de2.json.revisaoFechadaContada.aviso, undefined);
  });
  // com --sessao (ou ambiente) nao ha aviso
  comRepo((cwd, tmp) => {
    baseFechada(cwd);
    const r = rodar(['--sessao', 'certa'], cwd, tmp);
    assert.strictEqual(r.json.revisaoFechadaContada.aviso, undefined, JSON.stringify(r.json.revisaoFechadaContada));
  });
  comRepo((cwd, tmp) => {
    baseFechada(cwd);
    const r = rodar([], cwd, tmp, { CLAUDE_CODE_SESSION_ID: 'do-ambiente' });
    assert.strictEqual(r.json.revisaoFechadaContada.aviso, undefined, JSON.stringify(r.json.revisaoFechadaContada));
  });
});

// ---------------------------------------------------------------------------------------------
// Frente sworn-pendencias, T2 do plano dos 82: F2-01, F2-06, F2-13 e F3-22 do apurar-ronda.js.
// ---------------------------------------------------------------------------------------------

test('T2/F2-01: valor que comeca com "--" so e "sem valor" quando e flag do uso (--sessao, --arquivo)', () => {
  comRepo((cwd, tmp) => {
    // um arquivo chamado --x.js e um caminho valido para --arquivo
    gravarNaBase(cwd, '--x.js', '--x.js', 1, [SECO]);
    gravarNaBase(cwd, '--x.js', '--x.js', 2, [SECO]);
    const r = rodar(['--sessao', 'f201', '--arquivo', '--x.js'], cwd, tmp);
    assert.strictEqual(r.status, 0, '--arquivo --x.js e o caminho --x.js: ' + r.stdout);
    assert.strictEqual(r.json.arquivo, '--x.js');
    // --sessao seguido de algo que nao e flag do uso: esse e o valor (a classe do id decide o resto)
    const s = rodar(['--sessao', '--x', '--arquivo', '--x.js'], cwd, tmp);
    assert.doesNotMatch(s.stdout, /sem valor|sem caminho/, '--sessao --x nao e flag sem valor: ' + s.stdout);
    // controle: flag do USO no lugar do valor, e valor vazio, seguem "sem valor"
    const a = rodar(['--arquivo', '--sessao', 'f201'], cwd, tmp);
    assert.strictEqual(a.status, 1, a.stdout);
    assert.match(a.stdout, /--arquivo sem caminho/);
    const b = rodar(['--sessao', '--arquivo', '--x.js'], cwd, tmp);
    assert.strictEqual(b.status, 1, b.stdout);
    assert.match(b.stdout, /--sessao sem valor/);
    const c = rodar(['--arquivo', ''], cwd, tmp);
    assert.strictEqual(c.status, 1, c.stdout);
    assert.match(c.stdout, /--arquivo sem caminho/);
    const d = rodar(['--sessao', ''], cwd, tmp);
    assert.strictEqual(d.status, 1, d.stdout);
    assert.match(d.stdout, /--sessao sem valor/);
  });
});

test('T2/F2-06: na lista de "ha N revisoes", base com mapa.json ruim sai como "(mapa ilegivel)" na linha dela', () => {
  comRepo((cwd, tmp) => {
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 1, [SECO]);
    gravarNaBase(cwd, 'src__b.js', 'src/b.js', 1, [SECO]);
    const mapaB = path.join(cwd, '.claude', 'sworn', 'revisao', 'src__b.js', '1', 'mapa.json');
    fs.writeFileSync(mapaB, '{ "arquivo": ', 'utf8');
    const r = rodar(['--sessao', 'f206'], cwd, tmp);
    assert.strictEqual(r.status, 1, r.stdout);
    assert.ok(r.stdout.startsWith('ERRO: ha 2 revisoes'), 'a lista sai inteira, sem o ERRO do mapa: ' + r.stdout);
    assert.ok(r.stdout.includes('\n  src/a.js\n'), 'a base boa segue pelo arquivo do mapa: ' + r.stdout);
    assert.ok(r.stdout.includes('\n  src__b.js (mapa ilegivel)\n'), 'a base ruim diz o nome da pasta e o motivo: ' + r.stdout);
    assert.ok(!/esta corrompido/.test(r.stdout), r.stdout);
    assert.strictEqual(r.json, null, r.stdout);
    assert.ok(nadaGravadoEm(tmp));
    // controle: fora da listagem o mapa ruim segue parando, citando o arquivo
    const c = rodar(['--sessao', 'f206', '--arquivo', 'src/b.js'], cwd, tmp);
    assert.strictEqual(c.status, 1, c.stdout);
    assert.ok(c.stdout.startsWith('ERRO: ') && c.stdout.includes('src__b.js/1/mapa.json esta corrompido'), c.stdout);
  });
});

test('T2/F2-13: dev ou ino 0 no disco nao confirma que dois nomes de caixa diferente sejam o mesmo arquivo', () => {
  comRepo((cwd, tmp) => {
    gravarRonda(cwd, 1, [SECO]);
    gravarRonda(cwd, 2, [SECO]);
    gravarMapa(cwd, 1, { A: 'trabalho', B: 'HEAD' });
    const preload = path.join(tmp, 'disco.js');
    fs.writeFileSync(preload, '(' + preloadDoDisco.toString() + ')();\n', 'utf8');
    const opcoes = '--require "' + preload.split(path.sep).join('/') + '"';
    trocaMapaDaRonda2(cwd, 'SRC/A.JS');
    // controle: dev e ino iguais e diferentes de 0 seguem juntando
    const igual = rodar(['--sessao', 'f213', '--arquivo', 'src/a.js'], cwd, tmp, { NODE_OPTIONS: opcoes });
    assert.strictEqual(igual.status, 0, 'ino 5 igual junta: ' + igual.stdout);
    for (const zero of ['ino', 'dev']) {
      const r = rodar(['--sessao', 'f213-' + zero, '--arquivo', 'src/a.js'], cwd, tmp, { NODE_OPTIONS: opcoes, ZERO: zero });
      assert.strictEqual(r.status, 1, zero + ' 0 nao confirma nada: ' + r.stdout);
      assert.ok(r.stdout.includes('nao de src/a.js'), r.stdout);
    }
  });
});

// F3-22: a causa dos erros de leitura vem traduzida (texto.causaDoErro), nao o err.message cru do Node.
test('T2/F3-22: mapa.json que nao se le (e uma pasta) diz a causa traduzida', () => {
  comRepo((cwd, tmp) => {
    const base = baseFechada(cwd);
    const mapa2 = path.join(base, '2', 'mapa.json');
    fs.rmSync(mapa2);
    fs.mkdirSync(mapa2);
    const r = rodar(['--sessao', 'f322a'], cwd, tmp);
    assert.strictEqual(r.status, 1, r.stdout);
    assert.ok(r.stdout.includes(REL_BASE + '/2/mapa.json esta corrompido (e uma pasta (EISDIR))'), r.stdout);
  });
});

test('T2/F3-22: pasta de revisao que nao se le (ENOTDIR) diz a causa traduzida', () => {
  comRepo((cwd, tmp) => {
    fs.mkdirSync(path.join(cwd, '.claude', 'sworn', 'revisao'), { recursive: true });
    fs.writeFileSync(path.join(cwd, '.claude', 'sworn', 'revisao', 'src__x.js'), 'nao e pasta', 'utf8');
    const r = rodar(['--sessao', 'f322b', '--arquivo', 'src/x.js'], cwd, tmp);
    assert.strictEqual(r.status, 1, r.stdout);
    assert.ok(r.stdout.includes('(parte do caminho nao e uma pasta (ENOTDIR))'), r.stdout);
  });
});

test('T2/F3-22: pasta vereditos que nao se le (ENOTDIR) diz a causa traduzida', () => {
  comRepo((cwd, tmp) => {
    const base = baseFechada(cwd);
    const dir2 = path.join(base, '2', 'vereditos');
    fs.rmSync(dir2, { recursive: true, force: true });
    fs.writeFileSync(dir2, 'nao e pasta', 'utf8');
    const r = rodar(['--sessao', 'f322c'], cwd, tmp);
    assert.strictEqual(r.status, 1, r.stdout);
    assert.ok(r.stdout.includes(REL_BASE + '/2/vereditos/ (parte do caminho nao e uma pasta (ENOTDIR))'), r.stdout);
  });
});

/** Ronda 1: um P2 em A.txt:3. Ronda 2: um P1 novo em A.txt:5. */
function baseDeDuasRondas(cwd) {
  gravarNaBase(cwd, 'src__a.js', 'src/a.js', 1, [{ lente: 'correcao', melhor: 'A',
    achados: [{ estado: 'confirmado', trecho: 'x', severidade: 'P2', tipo: 'erro', arquivo: 'A.txt', linha: 3, descricao: 'raiz' }] }]);
  gravarNaBase(cwd, 'src__a.js', 'src/a.js', 2, [{ lente: 'borda', melhor: 'A',
    achados: [{ estado: 'confirmado', trecho: 'x', severidade: 'P1', arquivo: 'A.txt', linha: 5, descricao: 'repete a raiz' }] }]);
  return path.join(cwd, '.claude', 'sworn', 'revisao', 'src__a.js');
}

// ---------------------------------------------------------------------------------------------
// Lote 2 da D422: RV-04 (BOM do PowerShell 5.1), RV-03 (linha em texto) e RV-01 (arquivo igual ao HEAD).
// ---------------------------------------------------------------------------------------------

const BOM = '﻿';
function comBom(arquivo) {
  fs.writeFileSync(arquivo, BOM + fs.readFileSync(arquivo, 'utf8'), 'utf8');
  assert.strictEqual(fs.readFileSync(arquivo, 'utf8').charCodeAt(0), 0xFEFF, 'o fixture tem de comecar com BOM');
}

for (const alvo of ['2/vereditos/correcao.json', '2/mapa.json']) {
  test('RV-04: ' + alvo + ' gravado com BOM le normalmente (nao vira "ilegivel")', () => {
    comRepo((cwd, tmp) => {
      const base = baseFechada(cwd);
      comBom(path.join(base, ...alvo.split('/')));
      const r = rodar(['--sessao', 'rv04'], cwd, tmp);
      assert.strictEqual(r.status, 0, r.stdout);
      assert.strictEqual(r.json.encerrar, true, r.stdout);
    });
  });
}

test('RV-04: refutados.json com BOM le normalmente e a refutacao vale', () => {
  comRepo((cwd, tmp) => {
    const base = baseDeDuasRondas(cwd);
    fs.writeFileSync(path.join(base, 'refutados.json'), JSON.stringify([{ ronda: 2, lente: 'borda', arquivo: 'A.txt',
      linha: 5, severidade: 'P1', prova: 'src/a.js:5 ja trata', simbolo: 'trata' }]), 'utf8');
    // D821: a prova citada existe no repositorio, com o simbolo na linha
    fs.mkdirSync(path.join(cwd, 'src'), { recursive: true });
    fs.writeFileSync(path.join(cwd, 'src', 'a.js'), '1\n2\n3\n4\nif (x) trata(x);\n', 'utf8');
    comBom(path.join(base, 'refutados.json'));
    const r = rodar(['--sessao', 'rv04-ref'], cwd, tmp);
    assert.strictEqual(r.status, 0, r.stdout);
    assert.strictEqual(r.json.achadosNovosP0P1.length, 0, 'a refutacao tem de valer: ' + r.stdout);
  });
});

test('RV-04: fechada.json com BOM le normalmente e o fecho nao e contado outra vez', () => {
  comRepo((cwd, tmp) => {
    const base = baseFechada(cwd);
    const um = rodar(['--sessao', 'rv04-fe'], cwd, tmp);
    assert.strictEqual(um.status, 0, um.stdout);
    comBom(path.join(base, 'fechada.json'));
    const dois = rodar(['--sessao', 'rv04-fe'], cwd, tmp);
    assert.strictEqual(dois.status, 0, dois.stdout);
    assert.strictEqual(dois.json.revisaoFechadaContada.jaContada, true, dois.stdout);
    assert.strictEqual(contadorDe(tmp, 'rv04-fe'), 1);
  });
});

// RV-03: linha "42" (texto) ou "40-45" (intervalo) era descartada calada, e a ronda fechava "aprovado" com o P0 de pe.
test('RV-03: pelo CLI, P0 com linha em texto ("42") ou intervalo ("40-45") molha a ronda, e nao fecha aprovado', () => {
  comRepo((cwd, tmp) => {
    const vd = (linha) => ({ lente: 'correcao', melhor: 'A',
      achados: [{ estado: 'confirmado', trecho: 'x', severidade: 'P0', arquivo: 'A.txt', linha: linha, descricao: 'quebra' }] });
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 1, [vd('42')]);
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 2, [vd('40-45')]);
    const r = rodar(['--sessao', 'rv03'], cwd, tmp);
    assert.strictEqual(r.status, 0, r.stdout);
    assert.notStrictEqual(r.json.motivo, 'duas rondas secas seguidas: aprovado', r.stdout);
    assert.strictEqual(r.json.rondasSecas, 0, r.stdout);
    assert.strictEqual(r.json.achadosNovosP0P1.length, 1, r.stdout);
    assert.strictEqual(r.json.achadosNovosP0P1[0].linha, 40, 'o intervalo vale pela 1a linha: ' + r.stdout);
    assert.deepStrictEqual(r.json.vereditosDescartados, [], r.stdout);
  });
});

// RV-01: revisar depois de commitar deixa os dois lados iguais; o inspetor cita A ou B ao acaso, e o que cai no
// rotulo "HEAD" ia para achadosDoLadoAntigo e nao molhava a ronda. Com identico:true, os dois rotulos sao o trabalho.
test('RV-01: mapa com identico:true conta os achados dos dois rotulos como do lado atual', () => {
  comRepo((cwd, tmp) => {
    const vd = (arq, linha) => ({ lente: 'correcao', melhor: 'empate',
      achados: [{ estado: 'confirmado', trecho: 'x', severidade: 'P0', arquivo: arq, linha: linha, descricao: 'quebra' }] });
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 1, [vd('B.txt', 10)]);
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 2, [vd('B.txt', 20)]);
    const base = path.join(cwd, '.claude', 'sworn', 'revisao', 'src__a.js');
    for (const n of ['1', '2']) {
      fs.writeFileSync(path.join(base, n, 'mapa.json'),
        JSON.stringify({ arquivo: 'src/a.js', mapa: { A: 'trabalho', B: 'HEAD' }, identico: true }), 'utf8');
    }
    const r = rodar(['--sessao', 'rv01'], cwd, tmp);
    assert.strictEqual(r.status, 0, r.stdout);
    assert.strictEqual(r.json.encerrar, false, 'dois P0 reais nao fecham aprovado: ' + r.stdout);
    assert.strictEqual(r.json.achadosNovosP0P1.length, 1, r.stdout);
    assert.deepStrictEqual(r.json.achadosDoLadoAntigo, [], r.stdout);
  });
});

test('RV-01: CONTROLE - mapa antigo, sem o campo, segue contando o rotulo HEAD como lado antigo', () => {
  comRepo((cwd, tmp) => {
    const vd = (arq, linha) => ({ lente: 'correcao', melhor: 'empate',
      achados: [{ estado: 'confirmado', trecho: 'x', severidade: 'P0', arquivo: arq, linha: linha, descricao: 'quebra' }] });
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 1, [vd('B.txt', 10)]);
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 2, [vd('B.txt', 20)]);
    const r = rodar(['--sessao', 'rv01c'], cwd, tmp);
    assert.strictEqual(r.status, 0, r.stdout);
    assert.strictEqual(r.json.motivo, 'duas rondas secas seguidas: aprovado', r.stdout);
    assert.strictEqual(r.json.achadosDoLadoAntigo.length, 1, r.stdout);
  });
});

// D503/D508 (plano d503, Tarefa 3, E6-E8): ronda com referencia = mapa.json com `invertida`; a 2a passada mora em
// <ronda>/invertida/vereditos e os textos dela em invertida/A.txt e invertida/B.txt (os lados trocados).
function gravarRondaRef(cwd, n, mapa, pass1, pass2, textos) {
  const dir = path.join(cwd, '.claude', 'sworn', 'revisao', String(n));
  fs.mkdirSync(path.join(dir, 'invertida', 'vereditos'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'mapa.json'), JSON.stringify({ arquivo: 'src/a.js', mapa: mapa,
    referencia: { tipo: 'codigo', entradas: ['ref/topo.js'] }, invertida: { A: mapa.B, B: mapa.A } }), 'utf8');
  gravarRonda(cwd, n, pass1);
  for (const v of pass2) {
    fs.writeFileSync(path.join(dir, 'invertida', 'vereditos', v.lente + '.json'), JSON.stringify(v), 'utf8');
  }
  const t = textos || { A: 'um\n', B: 'um\n' };
  fs.writeFileSync(path.join(dir, 'A.txt'), t.A, 'utf8');
  fs.writeFileSync(path.join(dir, 'B.txt'), t.B, 'utf8');
  fs.writeFileSync(path.join(dir, 'invertida', 'A.txt'), t.B, 'utf8');
  fs.writeFileSync(path.join(dir, 'invertida', 'B.txt'), t.A, 'utf8');
  fs.writeFileSync(path.join(dir, 'R.txt'), '=== referencia 1 de 1: ref/topo.js ===\ntopo\n', 'utf8');
}
function vdRef(lente, vsA, vsB, achados, lacunas) {
  return { lente: lente, melhor: 'A', porQue: 'A.txt:1', achados: achados || [], vsReferencia: { A: vsA, B: vsB },
    lacunas: lacunas || [] };
}

test('D503: pelo CLI, empata ou vence a referencia nas duas ordens, com duas secas, aprova; a saida traz referencia', () => {
  comTmp((tmp) => comTmp((cwd) => {
    const m = { A: 'trabalho', B: 'HEAD' };
    gravarRondaRef(cwd, 1, m, [vdRef('correcao', 'vence', 'perde')], [vdRef('correcao', 'perde', 'empata')]);
    gravarRondaRef(cwd, 2, m, [vdRef('correcao', 'vence', 'perde')], [vdRef('correcao', 'perde', 'vence')]);
    const r = rodar(['--sessao', 'ref1'], cwd, tmp);
    assert.strictEqual(r.status, 0, r.stdout);
    assert.strictEqual(r.json.motivo, 'duas rondas secas seguidas: aprovado', r.stdout);
    assert.strictEqual(r.json.referencia.pronta, true, r.stdout);
    assert.deepStrictEqual(r.json.referencia.lentes.map((l) => [l.lente, l.resultado]), [['correcao', 'vence']]);
  }));
});

test('D503: pelo CLI, perder a referencia numa ordem segura a revisao aberta', () => {
  comTmp((tmp) => comTmp((cwd) => {
    const m = { A: 'trabalho', B: 'HEAD' };
    gravarRondaRef(cwd, 1, m, [vdRef('correcao', 'empata', 'perde')], [vdRef('correcao', 'perde', 'perde')]);
    gravarRondaRef(cwd, 2, m, [vdRef('correcao', 'empata', 'perde')], [vdRef('correcao', 'perde', 'perde')]);
    const r = rodar(['--sessao', 'ref2'], cwd, tmp);
    assert.strictEqual(r.status, 0, r.stdout);
    assert.strictEqual(r.json.encerrar, false, r.stdout);
    assert.match(r.json.motivo, /referencia/);
    assert.deepStrictEqual(r.json.referencia.lentesAtras, ['correcao']);
  }));
});

test('D503: sem referencia no mapa.json, a saida traz referencia null', () => {
  comTmp((tmp) => comTmp((cwd) => {
    gravarMapa(cwd, 1, { A: 'trabalho', B: 'HEAD' });
    gravarRonda(cwd, 1, [{ lente: 'correcao', melhor: 'A', achados: [] }]);
    const r = rodar(['--sessao', 'ref3'], cwd, tmp);
    assert.strictEqual(r.status, 0, r.stdout);
    assert.strictEqual(r.json.referencia, null, r.stdout);
  }));
});

test('D503: pelo CLI, ronda com referencia sem a 2a passada para com o caminho da pasta', () => {
  comTmp((tmp) => comTmp((cwd) => {
    gravarRondaRef(cwd, 1, { A: 'trabalho', B: 'HEAD' }, [vdRef('correcao', 'vence', 'perde')], []);
    const r = rodar(['--sessao', 'ref4'], cwd, tmp);
    assert.strictEqual(r.status, 1, r.stdout);
    assert.match(r.stdout, /invertida\/vereditos/);
    // Plano 082, Tarefa 5 (p2-32): sem a giria "2a passada" nem "metade do voto"; diz a lente e o pacote.
    assert.doesNotMatch(r.stdout, /2a passada|metade do voto/, r.stdout);
    assert.match(r.stdout, /com A e B trocados/, r.stdout);
    assert.match(r.stdout, /Lentes que faltam com os lados trocados: correcao\./, r.stdout);
    assert.match(r.stdout, /invertida\/A\.txt e invertida\/B\.txt/, r.stdout);
  }));
});

// Plano 082, Tarefa 5 (p2-2, p2-33): sem sessao, o aviso diz o efeito pratico e, com referencia, que ela tambem ficou de fora.
test('082 T5: fecho sem sessao diz o efeito pratico; com referencia, diz que a comparacao tambem nao entrou', () => {
  comTmp((tmp) => comTmp((cwd) => {
    const m = { A: 'trabalho', B: 'HEAD' };
    gravarRondaRef(cwd, 1, m, [vdRef('correcao', 'vence', 'perde')], [vdRef('correcao', 'perde', 'empata')]);
    gravarRondaRef(cwd, 2, m, [vdRef('correcao', 'vence', 'perde')], [vdRef('correcao', 'perde', 'vence')]);
    const r = rodar([], cwd, tmp);
    assert.strictEqual(r.status, 0, r.stdout);
    const aviso = r.json.revisaoFechadaContada.aviso;
    assert.match(aviso, /nenhuma sessao le/, aviso);
    assert.match(aviso, /comparacao com a referencia tambem nao entrou/, aviso);
    assert.match(aviso, /portao de fecho/, aviso);
    assert.ok(!/de novo|outra vez|repita|rode/i.test(aviso), aviso);
  }));
  comRepo((cwd, tmp) => {
    baseFechada(cwd);
    const aviso = rodar([], cwd, tmp).json.revisaoFechadaContada.aviso;
    assert.match(aviso, /nenhuma sessao le/, aviso);
    assert.doesNotMatch(aviso, /referencia/, 'sem referencia, nao fala dela: ' + aviso);
  });
});

test('D503 (revisao s49): mapa.json com `invertida` que nao e objeto esta corrompido, nao vira ronda sem referencia', () => {
  for (const torta of [[], 'x', null, 5]) {
    comTmp((tmp) => comTmp((cwd) => {
      gravarRondaRef(cwd, 1, { A: 'trabalho', B: 'HEAD' }, [vdRef('correcao', 'vence', 'perde')],
        [vdRef('correcao', 'perde', 'vence')]);
      const arq = path.join(cwd, '.claude', 'sworn', 'revisao', '1', 'mapa.json');
      const mj = JSON.parse(fs.readFileSync(arq, 'utf8'));
      mj.invertida = torta;
      fs.writeFileSync(arq, JSON.stringify(mj), 'utf8');
      const r = rodar(['--sessao', 'ref4b'], cwd, tmp);
      assert.strictEqual(r.status, 1, JSON.stringify(torta) + ': ' + r.stdout);
      assert.ok(r.stdout.includes('1/mapa.json esta corrompido ("invertida" nao e um objeto)'), r.stdout);
    }));
  }
});

// Plano 082, Tarefa 6 (p2-34): `invertida {}` passava no lerMapaJson e virava excecao do apurar, sem o arquivo nem o que fazer.
test('082 T6 (p2-34): `invertida` sem o lado de A e de B esta corrompido, com o arquivo e o que fazer', () => {
  for (const torta of [{}, { A: 'trabalho' }, { A: 'HEAD', B: 'HEAD' }, { A: 'x', B: 'trabalho' }]) {
    comTmp((tmp) => comTmp((cwd) => {
      gravarRondaRef(cwd, 1, { A: 'trabalho', B: 'HEAD' }, [vdRef('correcao', 'vence', 'perde')],
        [vdRef('correcao', 'perde', 'vence')]);
      const arq = path.join(cwd, '.claude', 'sworn', 'revisao', '1', 'mapa.json');
      const mj = JSON.parse(fs.readFileSync(arq, 'utf8'));
      mj.invertida = torta;
      fs.writeFileSync(arq, JSON.stringify(mj), 'utf8');
      const r = rodar(['--sessao', 'ref4c'], cwd, tmp);
      assert.strictEqual(r.status, 1, JSON.stringify(torta) + ': ' + r.stdout);
      assert.ok(r.stdout.includes('1/mapa.json esta corrompido ("invertida" nao diz o lado de A e de B'), r.stdout);
      assert.ok(r.stdout.includes('prepare a ronda de novo'), r.stdout);
      assert.ok(r.stdout.indexOf('sem o mapa que diz') === -1, 'virou a excecao do apurar: ' + r.stdout);
    }));
  }
});

// p2-28: sem `invertida` no mapa.json, a pasta invertida/vereditos/ nunca se lia e o voto dela sumia calado.
test('082 T6 (p2-28): vereditos com A e B trocados numa ronda sem `invertida` no mapa.json param com o que fazer', () => {
  comTmp((tmp) => comTmp((cwd) => {
    gravarMapa(cwd, 1, { A: 'trabalho', B: 'HEAD' });
    gravarRonda(cwd, 1, [{ lente: 'correcao', melhor: 'A', achados: [] }]);
    const inv = path.join(cwd, '.claude', 'sworn', 'revisao', '1', 'invertida', 'vereditos');
    fs.mkdirSync(inv, { recursive: true });
    const r0 = rodar(['--sessao', 'ref9'], cwd, tmp);
    assert.strictEqual(r0.status, 0, 'pasta vazia nao perde voto: ' + r0.stdout);
    fs.writeFileSync(path.join(inv, 'correcao.json'), JSON.stringify(vdRef('correcao', 'vence', 'perde')), 'utf8');
    const r = rodar(['--sessao', 'ref9'], cwd, tmp);
    assert.strictEqual(r.status, 1, r.stdout);
    assert.ok(r.stdout.includes('ERRO: a ronda 1 tem vereditos com A e B trocados em .claude/sworn/revisao/1/invertida/vereditos/, ' +
      'mas o mapa.json dela nao tem "invertida"'), r.stdout);
    assert.match(r.stdout, /prepare a ronda de novo/, r.stdout);
    assert.match(r.stdout, /apague a pasta \.claude\/sworn\/revisao\/1\/invertida\//, r.stdout);
  }));
});

// Plano 083 (p5-5): so a pasta que nao existe (ENOENT) e "sem veredito"; a que nao se le por outra causa para, com a causa.
test('083 T5 (p5-5): invertida/vereditos que nao se le (e um arquivo) numa ronda sem `invertida` para com a causa', () => {
  comTmp((tmp) => comTmp((cwd) => {
    gravarMapa(cwd, 1, { A: 'trabalho', B: 'HEAD' });
    gravarRonda(cwd, 1, [{ lente: 'correcao', melhor: 'A', achados: [] }]);
    const inv = path.join(cwd, '.claude', 'sworn', 'revisao', '1', 'invertida');
    fs.mkdirSync(inv, { recursive: true });
    const r0 = rodar(['--sessao', 'ref10'], cwd, tmp);
    assert.strictEqual(r0.status, 0, 'invertida/ sem vereditos/ (ENOENT) nao perde voto: ' + r0.stdout);
    fs.writeFileSync(path.join(inv, 'vereditos'), 'nao e pasta', 'utf8');
    const r = rodar(['--sessao', 'ref10'], cwd, tmp);
    assert.strictEqual(r.status, 1, r.stdout);
    assert.ok(r.stdout.includes('ERRO: nao consegui ler .claude/sworn/revisao/1/invertida/vereditos/ ('), r.stdout);
    assert.match(r.stdout, /ENOTDIR/, r.stdout);
  }));
});

// Plano 083 (p5-2): as lentes que faltam com os lados trocados saem sem repeticao, e o veredito da ordem normal que
// nao se leu (ilegivel) e dito, em vez de sumir da lista.
test('083 T5 (p5-2): lente repetida sai uma vez e o veredito ilegivel da ordem normal e contado na mensagem', () => {
  comTmp((tmp) => comTmp((cwd) => {
    gravarRondaRef(cwd, 1, { A: 'trabalho', B: 'HEAD' }, [vdRef('borda', 'vence', 'perde')], []);
    const vds = path.join(cwd, '.claude', 'sworn', 'revisao', '1', 'vereditos');
    fs.writeFileSync(path.join(vds, 'borda-2.json'), JSON.stringify(vdRef('borda', 'vence', 'perde')), 'utf8');
    fs.writeFileSync(path.join(vds, 'quebrado.json'), '{ nao e json', 'utf8');
    const r = rodar(['--sessao', 'ref11'], cwd, tmp);
    assert.strictEqual(r.status, 1, r.stdout);
    assert.ok(r.stdout.includes('Lentes que faltam com os lados trocados: borda. Falta tambem a lente de 1 veredito da ' +
      'ordem normal que nao se leu (o ERRO de veredito ilegivel ou invalido, abaixo, diz qual).'), r.stdout);
    assert.doesNotMatch(r.stdout, /borda, borda/, r.stdout);
  }));
});

test('D503: pelo CLI, veredito sem vsReferencia na ronda com referencia e veredito invalido, nas duas passadas', () => {
  comTmp((tmp) => comTmp((cwd) => {
    gravarRondaRef(cwd, 1, { A: 'trabalho', B: 'HEAD' }, [{ lente: 'correcao', melhor: 'A', achados: [] }],
      [vdRef('borda', 'vence', 'perde'), { lente: 'correcao', melhor: 'A', achados: [] }]);
    const r = rodar(['--sessao', 'ref5'], cwd, tmp);
    assert.strictEqual(r.status, 1, r.stdout);
    assert.match(r.stdout, /veredito invalido em \.claude\/sworn\/revisao\/1\/vereditos\/correcao\.json: .*vsReferencia/);
    assert.match(r.stdout, /veredito invalido em \.claude\/sworn\/revisao\/1\/invertida\/vereditos\/correcao\.json: .*vsReferencia/);
  }));
});

test('D503 E7: pelo CLI, o texto da linha da 2a passada vem de invertida/ (o mesmo defeito nao dobra)', () => {
  comTmp((tmp) => comTmp((cwd) => {
    // trabalho = A na 1a passada e B na 2a; a linha 2 do trabalho e "novo"; a do HEAD e "velho"
    const p1 = [vdRef('correcao', 'empata', 'empata', [{ estado: 'confirmado', trecho: 'um', severidade: 'P1', arquivo: 'A.txt', linha: 2, descricao: 'quebra' }])];
    const p2 = [vdRef('correcao', 'empata', 'empata', [{ estado: 'confirmado', trecho: 'um', severidade: 'P1', arquivo: 'B.txt', linha: 2, descricao: 'quebra' }])];
    gravarRondaRef(cwd, 1, { A: 'trabalho', B: 'HEAD' }, p1, p2, { A: 'um\nnovo\n', B: 'um\nvelho\n' });
    const r = rodar(['--sessao', 'ref6'], cwd, tmp);
    assert.strictEqual(r.status, 0, r.stdout);
    assert.strictEqual(r.json.achadosNovosP0P1.length, 1, r.stdout);
  }));
});

test('D503: pelo CLI, arquivo identico ao HEAD conta os dois lados como trabalho tambem na 2a passada', () => {
  comTmp((tmp) => comTmp((cwd) => {
    // a invertida gravada diz { A: HEAD, B: trabalho }; com identico, os dois sao trabalho e vale o pior (o A perde)
    gravarRondaRef(cwd, 1, { A: 'trabalho', B: 'HEAD' }, [vdRef('correcao', 'vence', 'vence')], [vdRef('correcao', 'perde', 'vence')]);
    const arq = path.join(cwd, '.claude', 'sworn', 'revisao', '1', 'mapa.json');
    const mj = JSON.parse(fs.readFileSync(arq, 'utf8'));
    mj.identico = true;
    fs.writeFileSync(arq, JSON.stringify(mj), 'utf8');
    const r = rodar(['--sessao', 'ref8'], cwd, tmp);
    assert.strictEqual(r.status, 0, r.stdout);
    assert.strictEqual(r.json.referencia.lentes[0].ordem2, 'perde', r.stdout);
  }));
});

test('D503 E5: pelo CLI, lacuna sem arquivo:linha sai em vereditosDescartados', () => {
  comTmp((tmp) => comTmp((cwd) => {
    const p1 = [vdRef('correcao', 'empata', 'empata', [], [{ severidade: 'P1', arquivo: 'R.txt', linha: 1, descricao: 'R tem' }])];
    gravarRondaRef(cwd, 1, { A: 'trabalho', B: 'HEAD' }, p1, [vdRef('correcao', 'empata', 'empata')]);
    const r = rodar(['--sessao', 'ref7'], cwd, tmp);
    assert.strictEqual(r.status, 0, r.stdout);
    assert.ok(r.json.vereditosDescartados.some((e) => /lacuna sem arquivo:linha/.test(e)), r.stdout);
  }));
});

// D503 (plano d503, Tarefa 5): o portao de fecho le se uma revisao CONTRA A REFERENCIA fechou na sessao. O apurar
// conta esse fecho num balde proprio, alem do revisao_fechada; a revisao sem referencia nao entra nele.
function contadoresDe(tmp, sessionId) {
  return JSON.parse(fs.readFileSync(path.join(tmp, 'sworn', sessionId + '.json'), 'utf8')).contadores || {};
}

test('D503 T5: revisao com referencia que fecha conta revisao_referencia_fechada (e revisao_fechada), uma vez so', () => {
  comTmp((tmp) => comTmp((cwd) => {
    const m = { A: 'trabalho', B: 'HEAD' };
    gravarRondaRef(cwd, 1, m, [vdRef('correcao', 'vence', 'perde')], [vdRef('correcao', 'perde', 'empata')]);
    gravarRondaRef(cwd, 2, m, [vdRef('correcao', 'vence', 'perde')], [vdRef('correcao', 'perde', 'vence')]);
    const r = rodar(['--sessao', 'rf1'], cwd, tmp);
    assert.strictEqual(r.json.encerrar, true, r.stdout);
    assert.strictEqual(contadoresDe(tmp, 'rf1').revisao_referencia_fechada, 1, r.stdout);
    assert.strictEqual(contadoresDe(tmp, 'rf1').revisao_fechada, 1);
    rodar(['--sessao', 'rf1'], cwd, tmp);
    assert.strictEqual(contadoresDe(tmp, 'rf1').revisao_referencia_fechada, 1, 'apurar de novo nao reconta');
  }));
});

test('D503 T5: revisao sem referencia que fecha nao conta revisao_referencia_fechada; com referencia aberta, nada conta', () => {
  comTmp((tmp) => comTmp((cwd) => {
    gravarRonda(cwd, 1, [{ lente: 'correcao', melhor: 'B', achados: [] }]);
    gravarRonda(cwd, 2, [{ lente: 'correcao', melhor: 'B', achados: [] }]);
    const r = rodar(['--sessao', 'rf2'], cwd, tmp);
    assert.strictEqual(r.json.encerrar, true, r.stdout);
    assert.strictEqual(contadoresDe(tmp, 'rf2').revisao_fechada, 1, 'controle: a revisao fechou');
    assert.strictEqual(contadoresDe(tmp, 'rf2').revisao_referencia_fechada, undefined);
  }));
  comTmp((tmp) => comTmp((cwd) => {
    const m = { A: 'trabalho', B: 'HEAD' };
    gravarRondaRef(cwd, 1, m, [vdRef('correcao', 'empata', 'perde')], [vdRef('correcao', 'perde', 'perde')]);
    gravarRondaRef(cwd, 2, m, [vdRef('correcao', 'empata', 'perde')], [vdRef('correcao', 'perde', 'perde')]);
    const r = rodar(['--sessao', 'rf3'], cwd, tmp);
    assert.strictEqual(r.json.encerrar, false, r.stdout);
    let c = {};
    try { c = contadoresDe(tmp, 'rf3'); } catch (e) { c = {}; }
    assert.strictEqual(c.revisao_referencia_fechada, undefined, 'aberta nao conta');
  }));
});

// Colheita 10-20, lote 3/4a: pelo CLI, o trecho do confirmado e conferido no A.txt/B.txt da ronda (linha citada e ate 2
// acima ou abaixo, espacos normalizados); o que nao confere nao conta e entra nos descartados. O pendente sai a parte.
test('lote 3/4a: pelo CLI, o trecho e conferido no A.txt da ronda e o pendente sai em pendentes', () => {
  comTmp((tmp) => {
    const cwd = comum.temporaria('sworn-apurar-trecho-');
    gravarMapa(cwd, 1, { A: 'trabalho', B: 'HEAD' });
    const linhas = ['a', 'b', 'c', 'd', '  const   x = ler(arq);', 'f', 'g', 'h', 'i', 'j'];
    fs.writeFileSync(path.join(cwd, '.claude', 'sworn', 'revisao', '1', 'A.txt'), linhas.join('\r\n'), 'utf8');
    gravarRonda(cwd, 1, [{ lente: 'correcao', melhor: 'B', achados: [
      { estado: 'confirmado', severidade: 'P1', arquivo: 'A.txt', linha: 3, trecho: 'const x = ler(arq)', descricao: 'perto' },
      { estado: 'confirmado', severidade: 'P1', arquivo: 'A.txt', linha: 9, trecho: 'const x = ler(arq)', descricao: 'longe' },
      { estado: 'confirmado', severidade: 'P0', arquivo: 'A.txt', linha: 2, trecho: 'apaga()', descricao: 'inventado' },
      { estado: 'pendente', arquivo: 'A.txt', linha: 5, falta: 'o que ler() devolve com arquivo vazio', descricao: 'talvez' }
    ] }]);
    const r = rodar(['--sessao', 'trecho'], cwd, tmp);
    assert.strictEqual(r.status, 0, r.stdout);
    assert.deepStrictEqual(r.json.achadosNovosP0P1.map((a) => a.descricao), ['perto']);
    assert.deepStrictEqual(r.json.trechoNaoConfere.map((a) => a.descricao), ['longe', 'inventado']);
    assert.strictEqual(r.json.pendentes.length, 1);
    assert.strictEqual(r.json.pendentes[0].falta, 'o que ler() devolve com arquivo vazio');
    assert.ok(r.json.vereditosDescartados.some((e) => /trecho/.test(e) && /A\.txt:9/.test(e)), JSON.stringify(r.json.vereditosDescartados));
  });
});

// ---------------------------------------------------------------- F2a (D828.2/.3/.5): registros, a mudanca e o teto

/** Grava o texto de um lado da ronda n (revisao/<n>/<rotulo>.txt), uma linha por item. */
function gravarLado(cwd, n, rotulo, linhas) {
  const dir = path.join(cwd, '.claude', 'sworn', 'revisao', String(n));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, rotulo + '.txt'), linhas.join('\n') + '\n', 'utf8');
}
const QUARENTA = Array.from({ length: 40 }, (_, i) => 'linha ' + (i + 1));
const p1Em = (lente, arquivo, linha, trecho) => ({ lente: lente, melhor: 'B', achados: [{ estado: 'confirmado',
  severidade: 'P1', arquivo: arquivo, linha: linha, trecho: trecho, descricao: 'quebra na linha ' + linha }] });
const SUFIXO_DO_REGISTRO = (n) => '; ha ' + n + ' achado(s) em "registros" (melhoria, linha nova, fora da mudanca ou ' +
  'descartado antes): copie-os para o registro do plano';
const estadoDe = (tmp, sessao) => JSON.parse(fs.readFileSync(path.join(tmp, 'sworn', sessao + '.json'), 'utf8'));

test('F2a (D828.2): pelo CLI, o P2 de melhoria sai em registros, nao molha, e o motivo do fecho diz quantos sao', () => {
  comRepo((cwd, tmp) => {
    const melhoria = { lente: 'correcao', melhor: 'B', achados: [{ estado: 'confirmado', severidade: 'P2', tipo: 'melhoria',
      arquivo: 'A.txt', linha: 3, trecho: 'linha 3', descricao: 'nome melhor' }] };
    gravarMapa(cwd, 1, { A: 'trabalho', B: 'HEAD' });
    gravarLado(cwd, 1, 'A', QUARENTA);
    gravarRonda(cwd, 1, [melhoria]);
    const r1 = rodar(['--sessao', 'reg'], cwd, tmp);
    assert.strictEqual(r1.status, 0, r1.stdout);
    assert.deepStrictEqual([r1.json.encerrar, r1.json.rondasSecas, r1.json.achadosNovosP0P1.length], [false, 1, 0], r1.stdout);
    assert.deepStrictEqual(r1.json.registros.map((a) => [a.ronda, a.lente, a.arquivo, a.linha, a.registro]),
      [[1, 'correcao', 'A.txt', 3, 'melhoria']]);
    assert.ok(r1.json.motivo.indexOf('"registros"') === -1, 'antes do fecho o motivo nao manda copiar: ' + r1.json.motivo);
    gravarMapa(cwd, 2, { A: 'trabalho', B: 'HEAD' });
    gravarLado(cwd, 2, 'A', QUARENTA);
    gravarRonda(cwd, 2, [SECO]);
    const r2 = rodar(['--sessao', 'reg'], cwd, tmp);
    assert.strictEqual(r2.status, 0, r2.stdout);
    assert.strictEqual(r2.json.motivo, 'duas rondas secas seguidas: aprovado' + SUFIXO_DO_REGISTRO(1));
    assert.strictEqual(r2.json.registros.length, 1);
    assert.deepStrictEqual(estadoDe(tmp, 'reg').revisadosAprovados, [path.resolve(cwd, 'src/a.js')]);
  });
  // sem registro nenhum, a lista sai vazia e o motivo e o de sempre
  comRepo((cwd, tmp) => {
    for (const n of [1, 2]) { gravarMapa(cwd, n, { A: 'trabalho', B: 'HEAD' }); gravarRonda(cwd, n, [SECO]); }
    const r = rodar(['--sessao', 'reg0'], cwd, tmp);
    assert.deepStrictEqual([r.json.motivo, r.json.registros], ['duas rondas secas seguidas: aprovado', []], r.stdout);
  });
});

test('F2a (D828.5): pelo CLI, a mudanca se mede no lado novo de cada ronda: longe dela e registro, perto segura', () => {
  // na ronda 2 o lado novo e o B: a linha 10 foi consertada e 2 linhas entraram depois dela (tocadas: 10, 11 e 12)
  const depois = QUARENTA.slice(0, 9).concat(['linha 10 consertada', 'nova a', 'nova b'], QUARENTA.slice(10));
  const montar = function (cwd, linha, semOLadoDaRonda1) {
    gravarMapa(cwd, 1, { A: 'trabalho', B: 'HEAD' });
    if (!semOLadoDaRonda1) gravarLado(cwd, 1, 'A', QUARENTA);
    gravarRonda(cwd, 1, [p1Em('correcao', 'A.txt', 10, semOLadoDaRonda1 ? 'x' : 'linha 10')]);
    gravarMapa(cwd, 2, { A: 'HEAD', B: 'trabalho' });
    // o A da ronda 2 e o lado antigo, igual ao lado novo da ronda 1: quem medisse por ele nao veria mudanca
    gravarLado(cwd, 2, 'A', QUARENTA);
    gravarLado(cwd, 2, 'B', depois);
    gravarRonda(cwd, 2, [p1Em('borda', 'B.txt', linha, depois[linha - 1])]);
  };
  const resultado = function (linha, semOLadoDaRonda1) {
    let saida = null;
    comRepo((cwd, tmp) => {
      montar(cwd, linha, semOLadoDaRonda1);
      const r = rodar(['--sessao', 'mud'], cwd, tmp);
      assert.strictEqual(r.status, 0, r.stdout);
      assert.deepStrictEqual(r.json.trechoNaoConfere, [], r.stdout);
      const registros = r.json.registros.filter((a) => a.ronda === 2).map((a) => a.registro);
      assert.strictEqual(r.json.achadosNovosP0P1.length + registros.length, 1, 'linha ' + linha + ': ' + r.stdout);
      saida = r.json.achadosNovosP0P1.length ? 'segura' : registros[0];
    });
    return saida;
  };
  assert.deepStrictEqual([7, 8, 14, 15, 32].map((l) => resultado(l)),
    ['linha nova', 'segura', 'segura', 'linha nova', 'linha nova']);
  // sem o texto do lado novo da ronda 1 nao ha como medir: tudo molha, como antes
  assert.strictEqual(resultado(32, true), 'segura');
});

test('F2a (D828.5): pelo CLI, a mudanca da ronda 3 se mede contra a ronda 2, nao contra a 1', () => {
  // ronda 2: a linha 10 consertada e 2 linhas novas depois dela; ronda 3: so a linha 30 muda (a que era a 28 na
  // ronda 1, e por isso o texto dela e 'linha 28 consertada'). As linhas que a ronda 3
  // verifica sao a 30 e as que ja se verificavam (10, 11 e 12), com 2 de vizinhanca. Quem medisse a ronda 3 contra a
  // ronda 1 levaria a 11 e a 12 duas linhas para baixo, e a 15 e a 16 passariam a segurar.
  const segunda = QUARENTA.slice(0, 9).concat(['linha 10 consertada', 'nova a', 'nova b'], QUARENTA.slice(10));
  const terceira = segunda.slice(0, 29).concat(['linha 28 consertada'], segunda.slice(30));
  const resultado = function (linha) {
    let saida = null;
    comRepo((cwd, tmp) => {
      gravarMapa(cwd, 1, { A: 'trabalho', B: 'HEAD' });
      gravarLado(cwd, 1, 'A', QUARENTA);
      gravarRonda(cwd, 1, [p1Em('correcao', 'A.txt', 10, 'linha 10')]);
      gravarMapa(cwd, 2, { A: 'HEAD', B: 'trabalho' });
      gravarLado(cwd, 2, 'B', segunda);
      gravarRonda(cwd, 2, [p1Em('correcao', 'B.txt', 11, 'nova a')]);
      gravarMapa(cwd, 3, { A: 'trabalho', B: 'HEAD' });
      gravarLado(cwd, 3, 'A', terceira);
      gravarRonda(cwd, 3, [p1Em('correcao', 'A.txt', linha, terceira[linha - 1])]);
      const r = rodar(['--sessao', 'mud3'], cwd, tmp);
      assert.strictEqual(r.status, 0, r.stdout);
      assert.deepStrictEqual(r.json.trechoNaoConfere, [], r.stdout);
      const registros = r.json.registros.filter((a) => a.ronda === 3).map((a) => a.registro);
      assert.strictEqual(r.json.achadosNovosP0P1.length + registros.length, 1, 'linha ' + linha + ': ' + r.stdout);
      saida = r.json.achadosNovosP0P1.length ? 'segura' : registros[0];
    });
    return saida;
  };
  assert.deepStrictEqual([14, 15, 16, 30, 33].map((l) => resultado(l)),
    ['segura', 'linha nova', 'linha nova', 'segura', 'linha nova']);
});

test('F2a (D828.5): pelo CLI, com referencia a mudanca e a da 1a passada, e o achado da 2a em linha nova e registro', () => {
  comRepo((cwd, tmp) => {
    const depois = QUARENTA.slice(0, 9).concat(['linha 10 consertada'], QUARENTA.slice(10));
    const ok = (achados) => vdRef('correcao', 'empata', 'empata', achados);
    const p1 = (arquivo, linha, trecho) => ({ estado: 'confirmado', severidade: 'P1', arquivo: arquivo, linha: linha,
      trecho: trecho, descricao: 'quebra na linha ' + linha });
    gravarRondaRef(cwd, 1, { A: 'trabalho', B: 'HEAD' }, [ok([p1('A.txt', 10, 'linha 10')])], [ok([])],
      { A: QUARENTA.join('\n'), B: 'velho\n' });
    // na 2a passada o lado novo e o B.txt de invertida/
    gravarRondaRef(cwd, 2, { A: 'trabalho', B: 'HEAD' }, [ok([])],
      [ok([p1('B.txt', 30, 'linha 30'), p1('B.txt', 11, 'linha 11')])],
      { A: depois.join('\n'), B: 'velho\n' });
    const r = rodar(['--sessao', 'mudref'], cwd, tmp);
    assert.strictEqual(r.status, 0, r.stdout);
    assert.deepStrictEqual(r.json.registros.map((a) => [a.ronda, a.passada, a.linha, a.registro]), [[2, 2, 30, 'linha nova']]);
    assert.deepStrictEqual(r.json.achadosNovosP0P1.map((a) => [a.passada, a.linha]), [[2, 11]]);
  });
});

test('F2a (D828.3): pelo CLI, o fecho no teto marca o arquivo com o blob do HEAD e manda o commit com a marca; a aprovacao tira a marca', () => {
  comTmp((tmp) => {
    const cwd = comum.repo(comum.pasta('apurar-teto'), { 'src/a.js': 'um\n', 'LEIA.md': 'texto\n' });
    fs.writeFileSync(path.join(cwd, 'src', 'novo.js'), 'x\n');
    const noTeto = function (id, arquivo) {
      for (const n of [1, 2, 3]) {
        const achados = [{ estado: 'confirmado', trecho: 'x', severidade: 'P1', arquivo: 'A.txt', linha: n * 10,
          descricao: 'quebra ' + n }];
        // A3-17: um achado sem arquivo:linha na ultima ronda e descartado; o teto nao ganha o aviso "antes de dar por
        // aprovado", que e so da aprovacao
        if (n === 3) achados.push({ estado: 'confirmado', trecho: 'x', severidade: 'P1', descricao: 'sem lugar' });
        gravarNaBase(cwd, id, arquivo, n, [{ lente: 'correcao', melhor: 'B', achados: achados }]);
      }
      return rodar(['--sessao', 'teto', '--arquivo', arquivo], cwd, tmp);
    };
    const a = path.resolve(cwd, 'src/a.js');
    const novo = path.resolve(cwd, 'src/novo.js');
    const blob = comum.git(cwd, ['rev-parse', 'HEAD:src/a.js']);
    assert.match(blob, /^[0-9a-f]{40,64}$/);
    // o a.js de trabalho ja nao e o do HEAD: a marca tem de ser o blob do HEAD, nao o do arquivo no disco
    fs.writeFileSync(a, 'um\nmudado sem commit\n');
    assert.notStrictEqual(comum.git(cwd, ['hash-object', 'src/a.js']), blob);
    const r = noTeto('src__a.js', 'src/a.js');
    assert.strictEqual(r.status, 0, r.stdout);
    assert.strictEqual(r.json.encerrar, true, r.stdout);
    assert.match(r.json.motivo, /^teto de 3 rondas com 3 achado\(s\) \(P0, P1 ou P2 de erro\) somados nas rondas: 1 novo\(s\) na ultima ronda e 2 de rondas anteriores: conserte o que e erro/);
    assert.match(r.json.motivo, /o commit sai com "# sworn: sem-revisao" no fim do comando, sem perguntar/);
    assert.doesNotMatch(r.json.motivo, /aprovado|"registros"/);
    assert.strictEqual(r.json.aprovado, false, r.stdout);
    assert.ok(r.json.vereditosDescartados.some((e) => e.includes('sem lugar')), r.stdout);
    assert.deepStrictEqual(estadoDe(tmp, 'teto').revisadosNoTeto, { [a]: blob });
    assert.strictEqual(estadoDe(tmp, 'teto').revisadosAprovados, undefined, 'o teto nao aprova');
    // o arquivo novo, que o HEAD nao tem, fica marcado com o blob vazio
    assert.strictEqual(noTeto('src__novo.js', 'src/novo.js').json.encerrar, true);
    assert.deepStrictEqual(estadoDe(tmp, 'teto').revisadosNoTeto, { [a]: blob, [novo]: '' });
    // apurar de novo o fecho ja contado nao mexe na marca
    const denovo = rodar(['--sessao', 'teto', '--arquivo', 'src/a.js'], cwd, tmp);
    assert.strictEqual(denovo.status, 0, denovo.stdout);
    assert.strictEqual(denovo.json.revisaoFechadaContada.jaContada, true, denovo.stdout);
    assert.deepStrictEqual(estadoDe(tmp, 'teto').revisadosNoTeto, { [a]: blob, [novo]: '' });
    // o veredito que perde os achados depois do fecho no teto muda o resultado: aprova, a marca sai e o fecho nao
    // conta outra vez
    const baseNovo = path.join(cwd, '.claude', 'sworn', 'revisao', 'src__novo.js');
    assert.ok(JSON.parse(fs.readFileSync(path.join(baseNovo, 'fechada.json'), 'utf8')).seguraram.length > 0);
    const antes = contadorDe(tmp, 'teto');
    for (const pasta of fs.readdirSync(baseNovo).filter((n) => /^\d+$/.test(n))) {
      const dirV = path.join(baseNovo, pasta, 'vereditos');
      for (const f of fs.readdirSync(dirV)) {
        const ver = JSON.parse(fs.readFileSync(path.join(dirV, f), 'utf8'));
        fs.writeFileSync(path.join(dirV, f), JSON.stringify(Object.assign(ver, { achados: [] })));
      }
    }
    const limpo = rodar(['--sessao', 'teto', '--arquivo', 'src/novo.js'], cwd, tmp);
    assert.strictEqual(limpo.json.aprovado, true, limpo.stdout);
    assert.strictEqual(limpo.json.revisaoFechadaContada.jaContada, true, limpo.stdout);
    assert.strictEqual(contadorDe(tmp, 'teto'), antes, 'o fecho e o mesmo');
    assert.deepStrictEqual(estadoDe(tmp, 'teto').revisadosNoTeto, { [a]: blob });
    assert.deepStrictEqual(estadoDe(tmp, 'teto').revisadosAprovados, [novo]);
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(baseNovo, 'fechada.json'), 'utf8')).aprovado, true);
    // a revisao nova do a.js (a base antiga sai, como o preparar-revisao.js faz ao arquivar) aprova: a marca dele sai
    fs.renameSync(path.join(cwd, '.claude', 'sworn', 'revisao', 'src__a.js'), path.join(cwd, '.claude', 'sworn', 'arquivada'));
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 1, [SECO]);
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 2, [SECO]);
    const ap = rodar(['--sessao', 'teto', '--arquivo', 'src/a.js'], cwd, tmp);
    assert.strictEqual(ap.json.motivo, 'duas rondas secas seguidas: aprovado', ap.stdout);
    assert.deepStrictEqual(estadoDe(tmp, 'teto').revisadosNoTeto, {});
    assert.deepStrictEqual(estadoDe(tmp, 'teto').revisadosAprovados.slice().sort(), [a, novo].sort());
  });
});

// P3.4: a refutacao que chega depois do fecho refaz o registro e o estado na sessao certa, sem contar outro fecho.
test('apurar de novo a ronda fechada: o que segura muda no fechada.json, e a aprovacao que caiu sai do estado', () => {
  comTmp((tmp) => {
    const cwd = comum.repo(comum.pasta('apurar-refeito'), { 'src/a.js': 'um\n' });
    const abs = path.resolve(cwd, 'src/a.js');
    const base = path.join(cwd, '.claude', 'sworn', 'revisao', 'src__a.js');
    const p1 = (linha) => ({ estado: 'confirmado', trecho: 'x', severidade: 'P1', arquivo: 'A.txt', linha: linha, descricao: 'quebra' });
    const grava = (n, achados) => {
      gravarNaBase(cwd, 'src__a.js', 'src/a.js', n, [{ lente: 'correcao', melhor: 'B', achados: achados }]);
      const m = path.join(base, String(n), 'mapa.json');
      fs.writeFileSync(m, JSON.stringify(Object.assign(JSON.parse(fs.readFileSync(m, 'utf8')), { hashDoTrabalho: 'h' + n })), 'utf8');
    };
    // refuta os achados das linhas dadas (a linha e a ronda vezes 10), com a resposta do refutador; sem nenhuma, a
    // refutacao some
    const refuta = (...quais) => {
      const pasta = path.join(base, 'refutacoes');
      const itens = quais.map((l) => ({ ronda: l / 10, lente: 'correcao', arquivo: 'A.txt', linha: l, severidade: 'P1',
        prova: 'a suite passa: src/a.js:1' }));
      fs.mkdirSync(pasta, { recursive: true });
      itens.forEach((i) => fs.writeFileSync(path.join(pasta, 'r' + i.ronda + '-correcao-A-' + i.linha + '-P1.json'),
        JSON.stringify(Object.assign({ refutacoes: pasta, veredito: 'refutado' }, i)), 'utf8'));
      fs.writeFileSync(path.join(base, 'refutados.json'), JSON.stringify(itens.map((i) => (
        Object.assign({ comando: 'node --test' }, i)))), 'utf8');
    };
    const fechada = () => JSON.parse(fs.readFileSync(path.join(base, 'fechada.json'), 'utf8'));
    const linhas = () => fechada().seguraram.map((a) => a.linha).sort();
    [1, 2, 3].forEach((n) => grava(n, [p1(n * 10)]));
    const r1 = rodar(['--sessao', 'dona', '--arquivo', 'src/a.js'], cwd, tmp);
    assert.deepStrictEqual([r1.json.encerrar, r1.json.aprovado], [true, false], r1.stdout);
    assert.deepStrictEqual(linhas(), [10, 20, 30]);
    const contado = contadorDe(tmp, 'dona');
    // um dos tres cai, e o teto segue sem aprovar: a conferencia le a lista nova. Sem --sessao, vale a do fecho
    refuta(10);
    const r2 = rodar(['--arquivo', 'src/a.js'], cwd, tmp);
    assert.strictEqual(r2.json.aprovado, false, r2.stdout);
    assert.deepStrictEqual(linhas(), [20, 30]);
    assert.deepStrictEqual([r2.json.revisaoFechadaContada.jaContada, r2.json.revisaoFechadaContada.sessao,
      r2.json.revisaoFechadaContada.aviso], [true, 'dona', undefined], r2.stdout);
    // sem mudanca, o registro nao se regrava
    const gravado = fs.statSync(path.join(base, 'fechada.json')).mtimeMs;
    fs.utimesSync(path.join(base, 'fechada.json'), new Date(gravado - 5000), new Date(gravado - 5000));
    const antes = fs.statSync(path.join(base, 'fechada.json')).mtimeMs;
    rodar(['--arquivo', 'src/a.js'], cwd, tmp);
    assert.strictEqual(fs.statSync(path.join(base, 'fechada.json')).mtimeMs, antes, 'nada mudou, nada se grava');
    // todos caem: aprova, na sessao do fecho
    refuta(10, 20, 30);
    const r3 = rodar(['--arquivo', 'src/a.js'], cwd, tmp);
    assert.strictEqual(r3.json.aprovado, true, r3.stdout);
    assert.deepStrictEqual(estadoDe(tmp, 'dona').revisadosAprovados, [abs]);
    assert.deepStrictEqual(estadoDe(tmp, 'dona').revisadosHash, { [abs]: 'h3' });
    assert.ok(!fs.existsSync(path.join(tmp, 'sworn', 'sem-sessao.json')), 'nada vai para a sessao que ninguem le');
    // a refutacao retirada: o achado volta, e a aprovacao sai
    refuta();
    const r4 = rodar(['--sessao', 'dona', '--arquivo', 'src/a.js'], cwd, tmp);
    assert.strictEqual(r4.json.aprovado, false, r4.stdout);
    assert.deepStrictEqual(estadoDe(tmp, 'dona').revisadosAprovados, []);
    assert.deepStrictEqual(estadoDe(tmp, 'dona').revisadosHash, {});
    assert.deepStrictEqual(Object.keys(estadoDe(tmp, 'dona').revisadosNoTeto), [abs]);
    assert.strictEqual(contadorDe(tmp, 'dona'), contado, 'o fecho e um so');
    // o registro que nao se grava: a ordem de rodar de novo nao ameaca com outra contagem (o root grava assim mesmo)
    const arq = path.join(base, 'fechada.json');
    if (!process.getuid || process.getuid() !== 0) {
      refuta(10);
      fs.chmodSync(arq, 0o444);
      const r5 = rodar(['--sessao', 'dona', '--arquivo', 'src/a.js'], cwd, tmp);
      fs.chmodSync(arq, 0o644);
      assert.notStrictEqual(r5.status, 0, r5.stdout);
      assert.match(r5.stdout, /rodar de novo nao conta outro fecho/);
      assert.strictEqual(contadorDe(tmp, 'dona'), contado);
    }
    // a sessao que vem do registro passa pela mesma conferencia da linha de comando, antes de virar nome de arquivo
    fs.writeFileSync(arq, JSON.stringify(Object.assign(fechada(), { sessao: '../fora', seguraram: [] })), 'utf8');
    const r6 = rodar(['--arquivo', 'src/a.js'], cwd, tmp);
    assert.notStrictEqual(r6.status, 0, r6.stdout);
    assert.match(r6.stdout, /o valor de fechada\.json \(\.\.\/fora\) nao serve de id de sessao/);
  });
});

test('F2a (D828.3): pelo CLI, no teto com achado em registros o motivo tambem manda copia-los, sem a palavra aprovado', () => {
  comRepo((cwd, tmp) => {
    for (const n of [1, 2, 3]) {
      gravarMapa(cwd, n, { A: 'trabalho', B: 'HEAD' });
      gravarRonda(cwd, n, [{ lente: 'correcao', melhor: 'B', achados: [
        { estado: 'confirmado', trecho: 'x', severidade: 'P1', arquivo: 'A.txt', linha: n * 10, descricao: 'quebra ' + n },
        { estado: 'confirmado', trecho: 'x', severidade: 'P2', tipo: 'melhoria', arquivo: 'A.txt', linha: n * 10 + 5,
          descricao: 'nome melhor ' + n }] }]);
    }
    const r = rodar(['--sessao', 'tetoreg'], cwd, tmp);
    assert.strictEqual(r.status, 0, r.stdout);
    assert.strictEqual(r.json.registros.length, 3, r.stdout);
    assert.ok(r.json.motivo.endsWith('o que sobrar vira registro no plano' + SUFIXO_DO_REGISTRO(3)), r.json.motivo);
    assert.doesNotMatch(r.json.motivo, /aprovado/);
    assert.strictEqual(estadoDe(tmp, 'tetoreg').revisadosAprovados, undefined);
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(cwd, '.claude', 'sworn', 'revisao', 'fechada.json'), 'utf8')).motivo,
      r.json.motivo, 'o fechada.json guarda o motivo inteiro');
  });
});

// F2b (D828, programa da Fase O): pelo CLI, a ronda 1 com todas as lentes da faixa e sem achado nenhum fecha a revisao
// em 1 ronda; o `tipo` do P2 e obrigatorio, e o veredito sem ele para a apuracao.
const UMA_RONDA = 'ronda 1 completa sem achado nenhum: aprovado';
function gravarNaBaseComFaixa(cwd, n, faixa, vereditos) {
  gravarNaBase(cwd, 'src__a.js', 'src/a.js', n, vereditos);
  fs.writeFileSync(path.join(cwd, '.claude', 'sworn', 'revisao', 'src__a.js', String(n), 'mapa.json'),
    JSON.stringify({ arquivo: 'src/a.js', mapa: { A: 'trabalho', B: 'HEAD' }, faixa: faixa }), 'utf8');
}
const SECO_DA_BORDA = { lente: 'borda', melhor: 'empate', achados: [] };

test('F2b: pelo CLI, a ronda 1 da faixa sem achado nenhum aprova em 1 ronda, marca o arquivo e conta o fecho uma vez', () => {
  comRepo((cwd, tmp) => {
    gravarNaBaseComFaixa(cwd, 1, 'duas', [SECO, SECO_DA_BORDA]);
    const r = rodar(['--sessao', 'uma', '--arquivo', 'src/a.js'], cwd, tmp);
    assert.strictEqual(r.status, 0, r.stdout);
    assert.deepStrictEqual([r.json.encerrar, r.json.motivo, r.json.rondasSecas], [true, UMA_RONDA, 1], r.stdout);
    // A3-17: a aprovacao sai no booleano, nao so na palavra do motivo
    assert.strictEqual(r.json.aprovado, true, r.stdout);
    assert.deepStrictEqual(estadoDe(tmp, 'uma').revisadosAprovados, [path.resolve(cwd, 'src/a.js')]);
    assert.strictEqual(contadorDe(tmp, 'uma'), 1);
    const fechada = JSON.parse(fs.readFileSync(path.join(cwd, '.claude', 'sworn', 'revisao', 'src__a.js', 'fechada.json'), 'utf8'));
    assert.deepStrictEqual([fechada.ronda, fechada.motivo], [1, UMA_RONDA]);
    const denovo = rodar(['--sessao', 'uma', '--arquivo', 'src/a.js'], cwd, tmp);
    assert.strictEqual(denovo.json.revisaoFechadaContada.jaContada, true, denovo.stdout);
    assert.strictEqual(contadorDe(tmp, 'uma'), 1, 'apurar de novo nao conta outra vez');
  });
});

test('H1-custo: pelo CLI, a ronda 1 so com melhoria aprova sozinha e manda a melhoria ao registro', () => {
  comRepo((cwd, tmp) => {
    const melhoria = { lente: 'correcao', melhor: 'B', achados: [{ estado: 'confirmado', trecho: 'x', severidade: 'P2',
      tipo: 'melhoria', arquivo: 'A.txt', linha: 3, descricao: 'nome melhor' }] };
    gravarNaBaseComFaixa(cwd, 1, 'uma', [melhoria]);
    const r = rodar(['--sessao', 'mel', '--arquivo', 'src/a.js'], cwd, tmp);
    assert.strictEqual(r.status, 0, r.stdout);
    assert.deepStrictEqual([r.json.encerrar, r.json.aprovado, r.json.rondasSecas], [true, true, 1], r.stdout);
    assert.match(r.json.motivo, /^ronda 1 completa so com melhoria \(vai ao registro\): aprovado/, r.stdout);
    assert.strictEqual(r.json.registros.length, 1, r.stdout);
    assert.deepStrictEqual(aprovadosDe(tmp, 'mel'), [path.resolve(cwd, 'src/a.js')]);
  });
});

test('D972: pelo CLI, sem a faixa no mapa ou com achado fora do formato a ronda 1 nao aprova; a melhoria do lado velho e o pendente aprovam', () => {
  const naoFecha = function (montar, motivo) {
    comRepo((cwd, tmp) => {
      montar(cwd);
      const r = rodar(['--sessao', 'nao', '--arquivo', 'src/a.js'], cwd, tmp);
      assert.strictEqual(r.status, 0, r.stdout);
      assert.deepStrictEqual([r.json.encerrar, r.json.rondasSecas], [false, 1], r.stdout);
      assert.match(r.json.motivo, motivo, r.stdout);
      assert.strictEqual(aprovadosDe(tmp, 'nao'), undefined);
      assert.strictEqual(contadorDe(tmp, 'nao'), 0);
    });
  };
  // a base de antes, sem a faixa: ninguem conferiu quais lentes votaram
  naoFecha((cwd) => gravarNaBase(cwd, 'src__a.js', 'src/a.js', 1, [SECO]),
    /^ronda seca, mas o mapa\.json da ronda 1 nao diz a faixa.*: a ronda 2 repete as mesmas lentes/);
  const melhoria = { lente: 'correcao', melhor: 'B', achados: [{ estado: 'confirmado', trecho: 'x', severidade: 'P2',
    tipo: 'melhoria', arquivo: 'B.txt', linha: 3, descricao: 'nome melhor' }] };
  const foraDoFormato = { lente: 'correcao', melhor: 'B', achados: [{ estado: 'confirmado', trecho: 'x', severidade: 'alta',
    arquivo: 'A.txt', linha: 3, descricao: 'quebra' }] };
  naoFecha((cwd) => gravarNaBaseComFaixa(cwd, 1, 'uma', [foraDoFormato]),
    /^ronda 2 chama.*1 achado\(s\) ou lacuna\(s\) que o script nao conferiu/);
  const fecha = function (vd, conferir) {
    comRepo((cwd, tmp) => {
      gravarNaBaseComFaixa(cwd, 1, 'uma', [vd]);
      const r = rodar(['--sessao', 'sim', '--arquivo', 'src/a.js'], cwd, tmp);
      assert.deepStrictEqual([r.json.encerrar, r.json.aprovado, r.json.rondasSecas], [true, true, 1], r.stdout);
      conferir(r.json);
    });
  };
  // B e o HEAD no mapa da faixa: o achado do lado velho nao e erro do trabalho
  fecha(melhoria, (json) => assert.match(json.motivo, /^ronda 1 completa sem erro a consertar no trabalho: aprovado/));
  const pendente = { lente: 'correcao', melhor: 'B', achados: [{ estado: 'pendente', arquivo: 'A.txt', linha: 3,
    descricao: 'pode devolver null', falta: 'o que a funcao chamada devolve' }] };
  // o pendente aprova, mas o motivo manda conferir o fato que falta
  fecha(pendente, (json) => {
    assert.strictEqual(json.pendentes.length, 1);
    assert.match(json.motivo, /; ha 1 achado\(s\) em "pendentes": confira na fonte/);
  });
});

test('F2b: pelo CLI, o veredito com P2 sem tipo para a apuracao e diz como regravar', () => {
  comRepo((cwd, tmp) => {
    gravarNaBaseComFaixa(cwd, 1, 'uma', [{ lente: 'correcao', melhor: 'B', achados: [{ estado: 'confirmado', trecho: 'x',
      severidade: 'P2', arquivo: 'A.txt', linha: 3, descricao: 'nome que confunde' }] }]);
    const r = rodar(['--sessao', 'semtipo', '--arquivo', 'src/a.js'], cwd, tmp);
    assert.strictEqual(r.status, 1, r.stdout);
    assert.strictEqual(r.json, null, r.stdout);
    assert.match(r.stdout, /^ERRO: veredito invalido em .*1\/vereditos\/correcao\.json: 1 achado\(s\) P2 sem "tipo"/, r.stdout);
    assert.match(r.stdout, /complete com "erro"; "melhoria" so o inspetor marca; regrave o veredito/, r.stdout);
    assert.strictEqual(contadorDe(tmp, 'semtipo'), 0);
    assert.strictEqual(aprovadosDe(tmp, 'semtipo'), undefined, 'o veredito invalido nao aprova o arquivo');
    assert.strictEqual(fs.existsSync(path.join(cwd, '.claude', 'sworn', 'revisao', 'src__a.js', 'fechada.json')), false);
  });
});

// F2d parte c: pelo CLI, a lista de lentes que o preparar gravou no mapa.json da faixa completa chega ao apurar
test('F2d: pelo CLI, na faixa completa a ronda 1 confere as lentes do mapa.json, e so elas', () => {
  const seis = ['correcao', 'escopo', 'estados', 'borda', 'manutencao', 'microcopy'];
  const secos = (lentes) => lentes.map((l) => ({ lente: l, melhor: 'empate', achados: [] }));
  const comLista = (cwd, lentes, votos) => {
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 1, secos(votos));
    fs.writeFileSync(path.join(cwd, '.claude', 'sworn', 'revisao', 'src__a.js', '1', 'mapa.json'),
      JSON.stringify({ arquivo: 'src/a.js', mapa: { A: 'trabalho', B: 'HEAD' }, faixa: 'completa', lentes: lentes }), 'utf8');
  };
  comRepo((cwd, tmp) => {
    // as seis da lista votaram: aprova na ronda 1, abaixo do minimo de oito de quando nao havia lista
    comLista(cwd, seis, seis);
    const r = rodar(['--sessao', 'lst', '--arquivo', 'src/a.js'], cwd, tmp);
    assert.strictEqual(r.status, 0, r.stdout);
    assert.deepStrictEqual([r.json.encerrar, r.json.motivo], [true, UMA_RONDA], r.stdout);
  });
  comRepo((cwd, tmp) => {
    // falta a borda da lista: para com o nome dela, sem aprovar
    comLista(cwd, seis, seis.filter((l) => l !== 'borda'));
    const r = rodar(['--sessao', 'lst2', '--arquivo', 'src/a.js'], cwd, tmp);
    assert.strictEqual(r.status, 1, r.stdout);
    // a mensagem e a da lista (so a borda falta), nao a do minimo de oito de quando nao havia lista
    assert.match(r.stdout, /sem o voto da\(s\) lente\(s\) borda:/);
    assert.doesNotMatch(r.stdout, /o minimo e 8/);
    assert.strictEqual(aprovadosDe(tmp, 'lst2'), undefined);
  });
});

// F1g: o rodar acima chama o apurador no proprio processo de teste. Aqui o processo de verdade, no cenario aprovado
// (duas secas) e no que para com erro (veredito ilegivel), sai com o mesmo status e o mesmo stdout. A excecao que
// escapa do script (status 1, pilha no stderr) o test/comum.test.js confere no scriptComoProcesso.
test('F1g: o apurador em processo sai igual ao processo de verdade, no aprovado e no erro', () => {
  comTmp((tmp) => {
    const cenarios = [
      ['aprovado por duas secas', 0, function (cwd) {
        const vd = { lente: 'design', melhor: 'A', achados: [] };
        gravarMapa(cwd, 1, { A: 'trabalho', B: 'HEAD' }); gravarRonda(cwd, 1, [vd]);
        gravarMapa(cwd, 2, { A: 'HEAD', B: 'trabalho' }); gravarRonda(cwd, 2, [vd]);
      }],
      ['veredito ilegivel', 1, function (cwd) {
        gravarMapa(cwd, 1, { A: 'trabalho', B: 'HEAD' });
        const dir = path.join(cwd, '.claude', 'sworn', 'revisao', '1', 'vereditos');
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, 'design.json'), '{ quebrado', 'utf8');
      }],
    ];
    // cada caminho no seu disco, montado igual (a apuracao grava o fecho e o estado da sessao), dentro do tmp que o
    // comTmp apaga; o stdout sai com as pastas trocadas por marcas, na forma crua e na de dentro de um JSON
    const disco = function (montar, lado) {
      const base = path.join(tmp, lado);
      const cwd = path.join(base, 'projeto');
      const t = path.join(base, 'tmp');
      fs.mkdirSync(cwd, { recursive: true });
      fs.mkdirSync(t);
      montar(cwd);
      const trocar = function (s, de, marca) { return s.split(de).join(marca).split(JSON.stringify(de).slice(1, -1)).join(marca); };
      return { cwd: cwd, tmp: t, limpo: function (s) { return trocar(trocar(s, cwd, '<cwd>'), t, '<tmp>'); } };
    };
    cenarios.forEach(function (c, i) {
      const a = disco(c[2], 'em-processo-' + i);
      const emProcesso = rodar(['--sessao', 'paridade'], a.cwd, a.tmp);
      const b = disco(c[2], 'processo-' + i);
      const p = apuradorPorProcesso(['--sessao', 'paridade'], b.cwd, ambienteDoApurador(b.tmp));
      const lados = '\nem processo (status ' + emProcesso.status + '):\n' + emProcesso.stdout +
        '\nprocesso de verdade (status ' + p.status + '):\n' + p.stdout;
      assert.strictEqual(p.status, c[1], c[0] + ': o processo de verdade sai com ' + c[1] + lados);
      assert.strictEqual(emProcesso.status, p.status, c[0] + ': o mesmo status nos dois caminhos' + lados);
      assert.strictEqual(a.limpo(emProcesso.stdout), b.limpo(p.stdout), c[0] + ': o mesmo stdout nos dois caminhos' + lados);
    });
  });
});

// ---------------------------------------------------------------- H1 (s372): os achados antigos do veredito.js no CLI

test('A3-16: pelo CLI, a ronda 1 mede o diff entre o lado HEAD e o do trabalho: longe da mudanca e registro', () => {
  // a linha 10 do trabalho mudou contra o HEAD; o inspetor cita o lado novo (A.txt)
  const trabalho = QUARENTA.slice(0, 9).concat(['linha 10 nova'], QUARENTA.slice(10));
  const resultado = function (linha, semOHead) {
    let saida = null;
    comRepo((cwd, tmp) => {
      gravarMapa(cwd, 1, { A: 'trabalho', B: 'HEAD' });
      gravarLado(cwd, 1, 'A', trabalho);
      if (!semOHead) gravarLado(cwd, 1, 'B', QUARENTA);
      gravarRonda(cwd, 1, [p1Em('borda', 'A.txt', linha, trabalho[linha - 1])]);
      const r = rodar(['--sessao', 'head'], cwd, tmp);
      assert.strictEqual(r.status, 0, r.stdout);
      assert.deepStrictEqual(r.json.trechoNaoConfere, [], r.stdout);
      if (r.json.achadosNovosP0P1.length) { saida = 'segura'; return; }
      assert.strictEqual(r.json.registros.length, 1, r.stdout);
      saida = r.json.registros[0].registro;
    });
    return saida;
  };
  assert.deepStrictEqual([7, 8, 12, 13, 30].map((l) => resultado(l)),
    ['fora da mudanca', 'segura', 'segura', 'fora da mudanca', 'fora da mudanca']);
  // sem o texto do lado HEAD nao ha como medir: segura, como antes
  assert.strictEqual(resultado(30, true), 'segura');
});

test('L3-s104-3: pelo CLI, a faixa desconhecida no mapa.json para com erro que manda preparar de novo', () => {
  comRepo((cwd, tmp) => {
    const dir = path.join(cwd, '.claude', 'sworn', 'revisao', '1');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'mapa.json'), JSON.stringify({ arquivo: 'src/a.js', mapa: { A: 'trabalho', B: 'HEAD' },
      faixa: 'grande' }), 'utf8');
    gravarRonda(cwd, 1, [SECO]);
    const r = rodar(['--sessao', 'faixa'], cwd, tmp);
    assert.strictEqual(r.status, 1, r.stdout);
    assert.match(r.stdout, /^ERRO: a ronda 1 tem a faixa "grande" no mapa\.json, que nao e uma faixa conhecida/);
    assert.match(r.stdout, /prepare a revisao de novo/);
    assert.doesNotMatch(r.stdout, /refutados\.json/, 'a faixa desconhecida nao manda corrigir a refutacao');
    // e nada fica para tras: nem saida, nem fecho contado, nem arquivo aprovado
    assert.strictEqual(r.json, null, r.stdout);
    assert.strictEqual(contadorDe(tmp, 'faixa'), 0);
    assert.strictEqual(aprovadosDe(tmp, 'faixa'), undefined);
  });
});

test('A3-06: pelo CLI, a saida traz achadosAindaAbertos, e o motivo diz quantos voltaram iguais', () => {
  comRepo((cwd, tmp) => {
    for (const n of [1, 2, 3]) { gravarMapa(cwd, n, { A: 'trabalho', B: 'HEAD' }); gravarRonda(cwd, n, [P1_NOVO]); }
    const r = rodar(['--sessao', 'aberto'], cwd, tmp);
    assert.strictEqual(r.status, 0, r.stdout);
    assert.deepStrictEqual(r.json.achadosAindaAbertos.map((a) => [a.ronda, a.lente, a.linha]), [[3, 'correcao', 3]]);
    assert.match(r.json.motivo, /^teto de 3 rondas .*; 1 achado\(s\) ainda aberto\(s\), .*: entram no conserto acima/);
    assert.doesNotMatch(r.json.motivo, /aprovado/);
  });
  comRepo((cwd, tmp) => {
    for (const n of [1, 2]) { gravarMapa(cwd, n, { A: 'trabalho', B: 'HEAD' }); gravarRonda(cwd, n, [SECO]); }
    assert.deepStrictEqual(rodar(['--sessao', 'aberto0'], cwd, tmp).json.achadosAindaAbertos, []);
  });
});

// L3-s105-6: a conferencia depois do teto. Tres rondas com P1 novo cada uma fecham no teto com a lista do que segurou
// ronda no fechada.json; a ronda 4, com `conferencia` no mapa.json, se apura pelas respostas das lentes.
function tetoComSeguraram(cwd, tmp) {
  for (const n of [1, 2, 3]) {
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', n, [{ lente: 'correcao', melhor: 'B', achados: [{ estado: 'confirmado',
      trecho: 'x', severidade: 'P1', arquivo: 'A.txt', linha: n * 10, descricao: 'quebra ' + n }] }]);
  }
  const r = rodar(['--sessao', 'conf', '--arquivo', 'src/a.js'], cwd, tmp);
  assert.strictEqual(r.status, 0, r.stdout);
  const fechada = JSON.parse(fs.readFileSync(path.join(cwd, '.claude', 'sworn', 'revisao', 'src__a.js', 'fechada.json'), 'utf8'));
  return { r: r, fechada: fechada };
}
function gravarConferencia(cwd, abertos, respostas, ladoA, hash) {
  const dir = path.join(cwd, '.claude', 'sworn', 'revisao', 'src__a.js', '4');
  fs.mkdirSync(path.join(dir, 'vereditos'), { recursive: true });
  const m = { arquivo: 'src/a.js', mapa: { A: 'trabalho', B: 'HEAD' }, conferencia: { abertos: abertos, lentes: ['correcao'] } };
  if (hash !== undefined) m.hashDoTrabalho = hash;
  fs.writeFileSync(path.join(dir, 'mapa.json'), JSON.stringify(m), 'utf8');
  fs.writeFileSync(path.join(dir, 'A.txt'), ladoA || 'x\n', 'utf8');
  if (respostas) {
    fs.writeFileSync(path.join(dir, 'vereditos', 'correcao.json'),
      JSON.stringify({ lente: 'correcao', conferencia: respostas }), 'utf8');
  }
}

test('L3-s105-6: o teto guarda o que segurou ronda, e a conferencia com tudo corrigido aprova sem contar outro fecho', () => {
  comTmp((tmp) => {
    const cwd = comum.repo(comum.pasta('apurar-conf'), { 'src/a.js': 'um\n' });
    const t = tetoComSeguraram(cwd, tmp);
    assert.strictEqual(t.r.json.aprovado, false, t.r.stdout);
    assert.strictEqual(t.fechada.aprovado, false);
    assert.deepStrictEqual(t.fechada.seguraram.map((a) => [a.ronda, a.linha, a.lente]), [[1, 10, "correcao"], [2, 20, "correcao"], [3, 30, "correcao"]], JSON.stringify(t.fechada));
    assert.ok(t.fechada.seguraram.every((a) => a.lente === 'correcao' && a.severidade === 'P1' && Number.isInteger(a.ronda)),
      JSON.stringify(t.fechada.seguraram));
    assert.strictEqual(t.fechada.conferencia, undefined);
    const contadas = t.r.json.revisaoFechadaContada.revisao_fechada;
    const abertos = t.fechada.seguraram.map((a, i) => Object.assign({ id: i + 1 }, a));
    gravarConferencia(cwd, abertos, abertos.map((a) => ({ id: a.id, corrigido: true })));
    const c = rodar(['--sessao', 'conf', '--arquivo', 'src/a.js'], cwd, tmp);
    assert.strictEqual(c.status, 0, c.stdout);
    assert.strictEqual(c.json.aprovado, true, c.stdout);
    assert.strictEqual(c.json.ronda, 4, c.stdout);
    assert.match(c.json.motivo, /^conferencia depois do teto: os \d+ achado\(s\) que seguraram ronda estao corrigidos: aprovado$/);
    assert.strictEqual(c.json.conferencia.corrigidos, abertos.length, c.stdout);
    assert.deepStrictEqual(c.json.conferencia.seguem, []);
    const abs = path.resolve(cwd, 'src/a.js');
    assert.deepStrictEqual(estadoDe(tmp, 'conf').revisadosAprovados, [abs]);
    assert.deepStrictEqual(estadoDe(tmp, 'conf').revisadosNoTeto || {}, {}, 'a aprovacao tira a marca do teto');
    assert.strictEqual(c.json.revisaoFechadaContada.revisao_fechada, contadas, 'a conferencia nao conta outro fecho');
    const fecho = JSON.parse(fs.readFileSync(path.join(cwd, '.claude', 'sworn', 'revisao', 'src__a.js', 'fechada.json'), 'utf8'));
    assert.strictEqual(fecho.conferencia, true);
    assert.strictEqual(fecho.aprovado, true);
    assert.strictEqual(fecho.seguraram, undefined);
  });
});

// H6e4 (15.0, §5.6): o fecho grava o que cada lente achou e virou conserto, refutacao, descarte ou aberto
test('H6e4: o fechada.json leva porLente no teto, na conferencia e na aprovacao', () => {
  comTmp((tmp) => {
    const cwd = comum.repo(comum.pasta('apurar-porlente'), { 'src/a.js': 'um\n' });
    const t = tetoComSeguraram(cwd, tmp);
    assert.deepStrictEqual(t.fechada.porLente, { correcao: { corrigidos: 2, refutados: 0, descartados: 0, abertos: 1 } },
      'no teto, o P1 novo da ronda 3 segue aberto e os das rondas 1 e 2 foram corrigidos: ' + JSON.stringify(t.fechada));
    const abertos = t.fechada.seguraram.map((a, i) => Object.assign({ id: i + 1 }, a));
    const respostas = abertos.map((a) => ({ id: a.id, corrigido: true }));
    respostas[2] = { id: 3, corrigido: false, linha: 2, trecho: 'ainda quebra' };
    gravarConferencia(cwd, abertos, respostas, 'linha um\nainda quebra aqui\nlinha tres\n');
    const conf = rodar(['--sessao', 'pl', '--arquivo', 'src/a.js'], cwd, tmp);
    assert.strictEqual(conf.json.aprovado, false, conf.stdout);
    const fecho = JSON.parse(fs.readFileSync(path.join(cwd, '.claude', 'sworn', 'revisao', 'src__a.js', 'fechada.json'), 'utf8'));
    assert.deepStrictEqual(fecho.porLente, { correcao: { corrigidos: 2, refutados: 0, descartados: 0, abertos: 1 } },
      'na conferencia, o que segue fica aberto: ' + JSON.stringify(fecho));
  });
  comRepo((cwd, tmp) => {
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 1, [P1_NOVO]);
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 2, [SECO]);
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 3, [SECO]);
    const r = rodar(['--sessao', 'pla'], cwd, tmp);
    assert.strictEqual(r.json.aprovado, true, r.stdout);
    const fecho = JSON.parse(fs.readFileSync(path.join(cwd, '.claude', 'sworn', 'revisao', 'src__a.js', 'fechada.json'), 'utf8'));
    assert.deepStrictEqual(fecho.porLente, { correcao: { corrigidos: 1, refutados: 0, descartados: 0, abertos: 0 } }, r.stdout);
  });
  // o refutado na fonte conta como refutado, nunca como corrigido
  comRepo((cwd, tmp) => {
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 1, [P1_NOVO]);
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 2, [SECO]);
    fs.writeFileSync(path.join(cwd, '.claude', 'sworn', 'revisao', 'src__a.js', 'refutados.json'),
      JSON.stringify([{ ronda: 1, lente: 'correcao', arquivo: 'A.txt', linha: 3, severidade: 'P1', prova: 'a suite passa',
        comando: 'node --test' }]), 'utf8');
    const r = rodar(['--sessao', 'plr'], cwd, tmp);
    assert.strictEqual(r.json.aprovado, true, r.stdout);
    const fecho = JSON.parse(fs.readFileSync(path.join(cwd, '.claude', 'sworn', 'revisao', 'src__a.js', 'fechada.json'), 'utf8'));
    assert.deepStrictEqual(fecho.porLente, { correcao: { corrigidos: 0, refutados: 1, descartados: 0, abertos: 0 } }, r.stdout);
  });
  // sem achado nenhum, a medida existe e e vazia: o fecho conta como revisao medida, nao como semMedida
  comRepo((cwd, tmp) => {
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 1, [SECO]);
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 2, [SECO]);
    const r = rodar(['--sessao', 'plv'], cwd, tmp);
    assert.strictEqual(r.json.aprovado, true, r.stdout);
    const fecho = JSON.parse(fs.readFileSync(path.join(cwd, '.claude', 'sworn', 'revisao', 'src__a.js', 'fechada.json'), 'utf8'));
    assert.deepStrictEqual(fecho.porLente, {}, r.stdout);
  });
});

test('H6e4: se a medida por lente lancar, o fechada.json ainda e gravado, sem porLente, e o stderr avisa', () => {
  comRepo((cwd, tmp) => {
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 1, [SECO]);
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 2, [SECO]);
    const lib = path.join(__dirname, '..', 'scripts', 'lib', 'aproveitamento.js').split(path.sep).join('/');
    const preload = path.join(tmp, 'medida-quebra.js');
    fs.writeFileSync(preload, 'require(' + JSON.stringify(lib) + ').daApuracao = function () { ' +
      "throw new Error('medida quebrada simulada'); };\n", 'utf8');
    const env = ambienteDoApurador(tmp, { NODE_OPTIONS: '--require "' + preload.split(path.sep).join('/') + '"' });
    const r = apuradorPorProcesso(['--sessao', 'medida'], cwd, env);
    assert.strictEqual(r.status, 0, r.stdout + r.stderr);
    assert.strictEqual(JSON.parse(r.stdout).aprovado, true, r.stdout);
    assert.match(r.stderr, /aproveitamento por lente nao foi medido.*medida quebrada simulada/, r.stderr);
    const fecho = JSON.parse(fs.readFileSync(path.join(cwd, '.claude', 'sworn', 'revisao', 'src__a.js', 'fechada.json'), 'utf8'));
    assert.strictEqual(fecho.aprovado, true, JSON.stringify(fecho));
    assert.strictEqual(fecho.porLente, undefined, 'sem a medida, o fecho entra no semMedida do somar');
    assert.strictEqual(contadorDe(tmp, 'medida'), 1, 'o fecho foi contado uma vez');
  });
});

// H6e1 (15.0): a conferencia julga o arquivo ja consertado depois do teto; a aprovacao dela fica presa ao hash DELA,
// nao ao da ronda 3 (que julgou o arquivo de antes do conserto e o devolveria a pendente na hora)
test('H6e1: a aprovacao pela conferencia grava o hash da conferencia, e sem ele a marca da ronda do teto nao entra', () => {
  for (const [hashConf, esperado] of [['h-conf', 'h-conf'], [undefined, undefined]]) {
    comTmp((tmp) => {
      const cwd = comum.repo(comum.pasta('apurar-conf-hash'), { 'src/a.js': 'um\n' });
      const t = tetoComSeguraram(cwd, tmp);
      const m3 = path.join(cwd, '.claude', 'sworn', 'revisao', 'src__a.js', '3', 'mapa.json');
      fs.writeFileSync(m3, JSON.stringify(Object.assign(JSON.parse(fs.readFileSync(m3, 'utf8')), { hashDoTrabalho: 'h-teto' })), 'utf8');
      const abertos = t.fechada.seguraram.map((a, i) => Object.assign({ id: i + 1 }, a));
      gravarConferencia(cwd, abertos, abertos.map((a) => ({ id: a.id, corrigido: true })), undefined, hashConf);
      const c = rodar(['--sessao', 'confh', '--arquivo', 'src/a.js'], cwd, tmp);
      assert.strictEqual(c.json.aprovado, true, c.stdout);
      // sem hash na conferencia, vale o caminho (a transicao), nunca o hash da ronda do teto
      const abs = path.resolve(cwd, 'src/a.js');
      const caso = hashConf === undefined ? 'conferencia sem hash' : 'conferencia com hash ' + hashConf;
      assert.strictEqual((estadoDe(tmp, 'confh').revisadosHash || {})[abs], esperado,
        caso + ': a marca devia ser ' + String(esperado) + ' (nunca a h-teto da ronda 3)');
      assert.deepStrictEqual(estadoDe(tmp, 'confh').revisadosAprovados, [abs], caso + ': o caminho tinha de ficar aprovado');
    });
  }
});

test('L3-s105-6: na conferencia, o achado que segue aberto (com o trecho no lado novo) nao aprova e fica no fechada.json', () => {
  comTmp((tmp) => {
    const cwd = comum.repo(comum.pasta('apurar-conf-segue'), { 'src/a.js': 'um\n' });
    const t = tetoComSeguraram(cwd, tmp);
    const abertos = t.fechada.seguraram.map((a, i) => Object.assign({ id: i + 1 }, a));
    const respostas = abertos.map((a) => ({ id: a.id, corrigido: true }));
    respostas[0] = { id: 1, corrigido: false, linha: 2, trecho: 'ainda quebra' };
    gravarConferencia(cwd, abertos, respostas, 'linha um\nainda quebra aqui\nlinha tres\n');
    const c = rodar(['--sessao', 'conf', '--arquivo', 'src/a.js'], cwd, tmp);
    assert.strictEqual(c.status, 0, c.stdout);
    assert.strictEqual(c.json.aprovado, false, c.stdout);
    assert.strictEqual(c.json.encerrar, true, c.stdout);
    assert.strictEqual(c.json.conferencia.seguem.length, 1, c.stdout);
    assert.match(c.json.motivo, /^conferencia depois do teto: 1 de \d+ achado\(s\) seguem abertos/);
    assert.match(c.json.motivo, /"# sworn: sem-revisao"/);
    assert.strictEqual(estadoDe(tmp, 'conf').revisadosAprovados, undefined, 'segue aberto nao aprova');
    const fecho = JSON.parse(fs.readFileSync(path.join(cwd, '.claude', 'sworn', 'revisao', 'src__a.js', 'fechada.json'), 'utf8'));
    assert.strictEqual(fecho.conferencia, true);
    assert.strictEqual(fecho.seguraram.length, 1);
    // o trecho que nao esta perto da linha citada no lado novo e resposta torta: ERRO, nada se apura
    respostas[0] = { id: 1, corrigido: false, linha: 2, trecho: 'texto que nao existe' };
    gravarConferencia(cwd, abertos, respostas, 'linha um\nainda quebra aqui\nlinha tres\n');
    const torta = rodar(['--sessao', 'conf', '--arquivo', 'src/a.js'], cwd, tmp);
    assert.strictEqual(torta.status, 1, torta.stdout);
    assert.match(torta.stdout, /conferencia incompleta/);
  });
});

test('L3-s105-6: a conferencia sem veredito, ou com um id sem resposta, e ERRO e nao mexe no fecho', () => {
  comTmp((tmp) => {
    const cwd = comum.repo(comum.pasta('apurar-conf-falta'), { 'src/a.js': 'um\n' });
    const t = tetoComSeguraram(cwd, tmp);
    const abertos = t.fechada.seguraram.map((a, i) => Object.assign({ id: i + 1 }, a));
    gravarConferencia(cwd, abertos, null);
    const semVeredito = rodar(['--sessao', 'conf', '--arquivo', 'src/a.js'], cwd, tmp);
    assert.strictEqual(semVeredito.status, 1, semVeredito.stdout);
    assert.match(semVeredito.stdout, /ainda nao tem veredito/);
    gravarConferencia(cwd, abertos, []);
    const falta = rodar(['--sessao', 'conf', '--arquivo', 'src/a.js'], cwd, tmp);
    assert.strictEqual(falta.status, 1, falta.stdout);
    assert.match(falta.stdout, /conferencia incompleta/);
    const fecho = JSON.parse(fs.readFileSync(path.join(cwd, '.claude', 'sworn', 'revisao', 'src__a.js', 'fechada.json'), 'utf8'));
    assert.deepStrictEqual(fecho, t.fechada, 'o ERRO nao regrava o fechada.json');
  });
});

test('L3-s105-6: a conferencia sem o fecho no teto, ou sem achado a conferir, e ERRO; a degradada diz DEGRADADO', () => {
  comTmp((tmp) => {
    const cwd = comum.repo(comum.pasta('apurar-conf-guarda'), { 'src/a.js': 'um\n' });
    // so a ronda 1 de lentes, sem fecho: a chave conferencia no mapa.json nao aprova nada
    gravarNaBase(cwd, 'src__a.js', 'src/a.js', 1, [SECO]);
    const dir = path.join(cwd, '.claude', 'sworn', 'revisao', 'src__a.js', '2');
    fs.mkdirSync(path.join(dir, 'vereditos'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'mapa.json'), JSON.stringify({ arquivo: 'src/a.js', mapa: { A: 'trabalho', B: 'HEAD' },
      conferencia: { abertos: [{ id: 1, lente: 'correcao' }], lentes: ['correcao'] } }), 'utf8');
    fs.writeFileSync(path.join(dir, 'vereditos', 'correcao.json'),
      JSON.stringify({ lente: 'correcao', conferencia: [{ id: 1, corrigido: true }] }), 'utf8');
    const semFecho = rodar(['--sessao', 'conf', '--arquivo', 'src/a.js'], cwd, tmp);
    assert.strictEqual(semFecho.status, 1, semFecho.stdout);
    assert.match(semFecho.stdout, /e de conferencia, mas .+fechada\.json nao registra o fecho no teto/);
    // o fechada.json presente e quebrado para com a causa, nao com "nao registra o fecho"
    const arqFechada = path.join(cwd, '.claude', 'sworn', 'revisao', 'src__a.js', 'fechada.json');
    fs.writeFileSync(arqFechada, '{ "ronda": 3, ', 'utf8');
    const quebrada = rodar(['--sessao', 'conf', '--arquivo', 'src/a.js'], cwd, tmp);
    assert.strictEqual(quebrada.status, 1, quebrada.stdout);
    assert.match(quebrada.stdout, /fechada\.json ilegivel \(.+\)\. A conferencia .+ apague o fechada\.json/);
    assert.doesNotMatch(quebrada.stdout, /nao registra o fecho/);
    assert.strictEqual(fs.readFileSync(arqFechada, 'utf8'), '{ "ronda": 3, ', 'o ERRO nao regrava o fechada.json');
  });
  comTmp((tmp) => {
    const cwd = comum.repo(comum.pasta('apurar-conf-vazia'), { 'src/a.js': 'um\n' });
    const t = tetoComSeguraram(cwd, tmp);
    gravarConferencia(cwd, [], [{ id: 1, corrigido: true }], 'x\n');
    const vazia = rodar(['--sessao', 'conf', '--arquivo', 'src/a.js'], cwd, tmp);
    assert.strictEqual(vazia.status, 1, vazia.stdout);
    assert.match(vazia.stdout, /nao traz a lista "conferencia\.abertos"/);
    const abertos = t.fechada.seguraram.map((a, i) => Object.assign({ id: i + 1 }, a));
    gravarConferencia(cwd, abertos, abertos.map((a) => ({ id: a.id, corrigido: true })), 'x\n');
    const arq = path.join(cwd, '.claude', 'sworn', 'revisao', 'src__a.js', '4', 'mapa.json');
    fs.writeFileSync(arq, JSON.stringify(Object.assign(JSON.parse(fs.readFileSync(arq, 'utf8')), { degradado: 'sem isolamento' })), 'utf8');
    const deg = rodar(['--sessao', 'conf', '--arquivo', 'src/a.js'], cwd, tmp);
    assert.strictEqual(deg.status, 0, deg.stdout);
    assert.strictEqual(deg.json.aprovado, true, deg.stdout);
    assert.match(deg.json.motivo, /^DEGRADADO: sem isolamento\. conferencia depois do teto/);
  });
});

// H6e2 (D898): na ronda preparada na 0.87.0 (mapa.json com hashDoTrabalho), refutar um P0/P1 do lado do trabalho exige
// a resposta "refutado" do sworn:refuter em <base>/refutacoes/; inconclusivo e confirmado deixam o achado (RA7)
test('H6e2: pelo CLI, a refutacao de P1 do trabalho so vale com a resposta "refutado" do refutador; ronda antiga e lado HEAD nao exigem', () => {
  comRepo((cwd, tmp) => {
    const base = path.join(cwd, '.claude', 'sworn', 'revisao', 'src__a.js');
    const comMarca = (marca, achado) => {
      gravarNaBase(cwd, 'src__a.js', 'src/a.js', 1, [achado || P1_NOVO]);
      if (marca) {
        const m = path.join(base, '1', 'mapa.json');
        fs.writeFileSync(m, JSON.stringify(Object.assign(JSON.parse(fs.readFileSync(m, 'utf8')), { hashDoTrabalho: 'h1' })), 'utf8');
      }
    };
    fs.mkdirSync(path.join(cwd, 'lib'), { recursive: true });
    fs.writeFileSync(path.join(cwd, 'lib', 'guarda.js'), 'um\ndois\nif (!nome) return null;\nquatro\n', 'utf8');
    const refutar = (arquivo) => fs.writeFileSync(path.join(base, 'refutados.json'), JSON.stringify([{ ronda: 1, lente: 'correcao',
      arquivo: arquivo || 'A.txt', linha: 3, severidade: 'P1', prova: 'lib/guarda.js:3', simbolo: 'if (!nome)' }]), 'utf8');
    const resposta = (conteudo) => {
      fs.mkdirSync(path.join(base, 'refutacoes'), { recursive: true });
      fs.writeFileSync(path.join(base, 'refutacoes', 'r1-correcao-A-3-P1.json'),
        typeof conteudo === 'string' ? conteudo : JSON.stringify(conteudo), 'utf8');
    };
    const doRefutador = (extra) => Object.assign({ refutacoes: path.join(base, 'refutacoes'), ronda: 1, lente: 'correcao',
      arquivo: 'A.txt', linha: 3, severidade: 'P1', veredito: 'refutado', prova: 'lib/guarda.js:3 guarda o null' }, extra || {});
    const apurar = () => rodar(['--sessao', 'rf', '--arquivo', 'src/a.js'], cwd, tmp);

    comMarca(true);
    refutar();
    let r = apurar();
    assert.strictEqual(r.status, 1, r.stdout);
    assert.match(r.stdout, /ERRO: a refutacao do P1 da ronda 1, lente correcao, A\.txt:3 nao tem a resposta do refutador \(refutacoes\/r1-correcao-A-3-P1\.json\)/);
    assert.match(r.stdout, /despache-o com esse achado/);
    assert.match(r.stdout, /a resposta do refutador, em .+\/refutacoes\/ \(o gancho a grava\)/);
    for (const [conteudo, erro] of [
      [doRefutador({ veredito: 'inconclusivo' }), /o refutador respondeu "inconclusivo" .+: o achado fica \(RA7\)/],
      [doRefutador({ veredito: 'confirmado' }), /o refutador respondeu "confirmado" .+: o achado fica \(RA7\)/],
      [doRefutador({ prova: '' }), /esta fora da forma \(falta "prova"/],
      [doRefutador({ linha: 4 }), /e de outro achado \(ela diz r1-correcao-A-4-P1\.json\)/],
      ['{ nao e json', /nao se le/]]) {
      resposta(conteudo);
      r = apurar();
      assert.strictEqual(r.status, 1, r.stdout);
      assert.match(r.stdout, erro, r.stdout);
    }
    resposta(doRefutador());
    r = apurar();
    assert.strictEqual(r.status, 0, r.stdout);
    assert.deepStrictEqual(r.json.achadosNovosP0P1, [], r.stdout);
    // a ronda antiga (sem hashDoTrabalho) e a refutacao do lado HEAD seguem sem o refutador
    fs.renameSync(path.join(base, 'refutacoes'), path.join(cwd, 'refutacoes-fora'));
    comMarca(false);
    r = apurar();
    assert.strictEqual(r.status, 0, r.stdout);
    assert.doesNotMatch(r.stdout, /refutador/);
    comMarca(true, { lente: 'correcao', melhor: 'A',
      achados: [{ estado: 'confirmado', trecho: 'x', severidade: 'P1', arquivo: 'B.txt', linha: 3, descricao: 'quebra' }] });
    refutar('B.txt');
    r = apurar();
    assert.strictEqual(r.status, 0, r.stdout);
    assert.deepStrictEqual(r.json.achadosNovosP0P1, [], r.stdout);
    assert.doesNotMatch(r.stdout, /refutador/, r.stdout);
  });
});

// H6e3 (D900): o P2 refutado numa revisao fechada vem em <base>/1/herdados.json (o preparar o grava ao arquivar); a
// mesma lente sobre a mesma janela do lado do trabalho vai a registros como "descartado antes" e nao molha a ronda
test('H6e3: pelo CLI, o P2 herdado vira "descartado antes"; P1, outra janela, outra lente e prova que nao confere seguram; herdados.json torto para', () => {
  comRepo((cwd, tmp) => {
    const base = path.join(cwd, '.claude', 'sworn', 'revisao', 'src__a.js');
    const SEIS = ['l1', 'l2', 'l3', 'l4', 'l5', 'l6'];
    // a lente e do veredito, nao do achado: o extra.lente escolhe o veredito e sai do achado
    const achado = (extra) => ({ lente: (extra && extra.lente) || 'correcao', melhor: 'A', achados: [Object.assign({
      estado: 'confirmado', trecho: 'l3', severidade: 'P2', tipo: 'erro', arquivo: 'A.txt', linha: 3, descricao: 'defeito' },
    extra || {}, { lente: undefined })] });
    const ronda = (v, linhasA) => {
      fs.rmSync(path.join(base, '1', 'vereditos'), { recursive: true, force: true }); // so o veredito desta volta
      gravarNaBase(cwd, 'src__a.js', 'src/a.js', 1, [v]);
      fs.writeFileSync(path.join(base, '1', 'A.txt'), (linhasA || SEIS).join('\n') + '\n', 'utf8');
    };
    const grava = (texto) => fs.writeFileSync(path.join(base, '1', 'herdados.json'), texto, 'utf8');
    const herda = (extra) => grava(JSON.stringify([Object.assign({ lente: 'correcao', severidade: 'P2',
      janela: 'l1\nl2\nl3\nl4\nl5', prova: 'fica assim', foraDoPedido: 'fora do pedido',
      origem: '.claude/sworn/revisao-fechada/src__a.js/x, ronda 1' }, extra || {})]));
    const apurar = () => rodar(['--sessao', 'hd', '--arquivo', 'src/a.js'], cwd, tmp);
    // o arquivo que a prova por simbolo cita existe desde o comeco: o caso "prova que nao confere" e o do simbolo
    // que nao esta nele, nao o do arquivo que falta
    fs.mkdirSync(path.join(cwd, 'lib'), { recursive: true });
    fs.writeFileSync(path.join(cwd, 'lib', 'guarda.js'), 'if (!nome) return null;\n', 'utf8');

    ronda(achado());
    herda();
    let r = apurar();
    assert.strictEqual(r.status, 0, r.stdout);
    assert.deepStrictEqual(r.json.achadosNovosP0P1, [], r.stdout);
    assert.strictEqual(r.json.rondasSecas, 1, r.stdout);
    assert.deepStrictEqual(r.json.registros.map((x) => [x.registro, x.linha, x.descartadoAntes]), [['descartado antes', 3,
      { prova: 'fica assim', origem: '.claude/sworn/revisao-fechada/src__a.js/x, ronda 1' }]], r.stdout);
    for (const [v, linhasA, extra, porque] of [
      // o herdado e P2 (so o P2 herda) e o achar casa so lente e janela: quem barra o P1 e o portao do veredito
      [achado({ severidade: 'P1', tipo: undefined }), null, null, 'o P1 nao herda'],
      [achado(), ['l1', 'l2', 'l3', 'l4', 'MUDOU', 'l6'], null, 'a janela mudou'],
      [achado({ lente: 'borda' }), null, null, 'outra lente'],
      // sem foraDoPedido nem comando, a prova precisa conferir no repositorio: lib/guarda.js nao tem o simbolo
      [achado(), null, { foraDoPedido: undefined, prova: 'lib/guarda.js:1', simbolo: 'nao esta la' }, 'prova que nao confere'],
      // a lista vazia e forma certa: nao herda nada, e o P2 segura
      [achado(), null, [], 'herdados.json vazio']]) {
      ronda(v, linhasA);
      if (Array.isArray(extra)) grava(JSON.stringify(extra)); else herda(extra);
      r = apurar();
      assert.strictEqual(r.status, 0, porque + ': ' + r.stdout);
      assert.strictEqual(r.json.achadosNovosP0P1.length, 1, porque + ': ' + r.stdout);
      assert.strictEqual(r.json.rondasSecas, 0, porque);
    }
    // a mesma prova por simbolo, com o simbolo no arquivo citado, herda
    ronda(achado());
    herda({ foraDoPedido: undefined, prova: 'lib/guarda.js:1', simbolo: 'if (!nome)' });
    r = apurar();
    assert.strictEqual(r.status, 0, r.stdout);
    assert.deepStrictEqual(r.json.achadosNovosP0P1, [], r.stdout);
    // o JSON que nao se le; a entrada completa com a lente do pedido (escopo e lente conhecida, mas o pedido muda a cada
    // tarefa e nao herda: o preparar nunca a grava); o objeto no lugar da lista
    for (const [conteudo, erro] of [['{ torto', /herdados\.json \(/],
      [JSON.stringify([{ lente: 'escopo', severidade: 'P2', janela: 'l1\nl2\nl3\nl4\nl5', prova: 'fica assim',
        foraDoPedido: 'fora do pedido', origem: 'x, ronda 1' }]), /posicao 1/], ['{}', /nao e uma lista/]]) {
      grava(conteudo);
      r = apurar();
      assert.strictEqual(r.status, 1, r.stdout);
      assert.match(r.stdout, /ERRO: \.claude\/sworn\/revisao\/src__a\.js\/1\/herdados\.json \(/, r.stdout);
      assert.match(r.stdout, erro, r.stdout);
      assert.match(r.stdout, /apague o arquivo para revisar sem os descartes herdados/, r.stdout);
    }
  });
});

test('#106: o lembrete do fim so sai quando muda o proximo passo, e diz qual e', () => {
  comTmp((tmp) => {
    const cwd = comum.temporaria('sworn-apurar-lembrete-');
    const vd = (achados) => ({ lente: 'design', melhor: 'A', achados: achados });
    const p1 = (linha) => ({ estado: 'confirmado', trecho: 'x' + linha, severidade: 'P1', arquivo: 'B.txt', linha: linha, descricao: 'valor cru ' + linha });
    const ronda = (n, achados) => {
      gravarMapa(cwd, n, { A: 'HEAD', B: 'trabalho' });
      gravarRonda(cwd, n, [vd(achados)]);
      const r = rodar(['--sessao', 'lembrete'], cwd, tmp);
      assert.strictEqual(r.status, 0, r.stdout);
      return r.json;
    };
    const um = ronda(1, [p1(10)]);
    assert.strictEqual(um.encerrar, false, um.motivo);
    assert.match(um.lembrete, /teste que falhe antes[\s\S]*refutados\.json/);
    ronda(2, [p1(200)]);
    const teto = ronda(3, [p1(400)]);
    assert.strictEqual(teto.encerrar && !teto.aprovado, true, teto.motivo);
    assert.match(teto.lembrete, /sem aprovar[\s\S]*segue aberto/);

    const limpo = comum.temporaria('sworn-apurar-lembrete-limpo-');
    gravarMapa(limpo, 1, { A: 'HEAD', B: 'trabalho' });
    gravarRonda(limpo, 1, [vd([])]);
    const primeira = rodar(['--sessao', 'lembrete-limpo'], limpo, tmp).json;
    assert.strictEqual(primeira.encerrar, false, primeira.motivo);
    assert.ok(!('lembrete' in primeira), 'ronda seca que segue: o motivo ja diz o que falta');
    gravarMapa(limpo, 2, { A: 'HEAD', B: 'trabalho' });
    gravarRonda(limpo, 2, [vd([])]);
    const seco = rodar(['--sessao', 'lembrete-limpo'], limpo, tmp).json;
    assert.strictEqual(seco.aprovado, true, seco.motivo);
    assert.ok(!('lembrete' in seco), 'aprovado sem achado: nenhum caractere a mais');
  });
});
