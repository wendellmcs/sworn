'use strict';
// D1018 (pedido 283, item 1): a revisao do conjunto. Depois das revisoes por arquivo, um inspetor a mais le os trechos
// mudados de todos os arquivos juntos, com uma lente so (contrato entre arquivos), e o fecho cobra quando 2 ou mais
// arquivos de codigo aprovados nao passaram por ela.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const comum = require('./lib/comum.js');
const briefing = require('../scripts/lib/briefing.js');
const commit = require('../scripts/lib/commit.js');

const SCRIPT = path.join(comum.RAIZ, 'scripts', 'conjunto.js');

function conjunto(cwd, tmp, args, sessao) {
  const env = Object.assign({}, process.env, { SWORN_TMP: tmp });
  delete env.CLAUDE_CODE_SESSION_ID;
  const r = spawnSync(process.execPath, [SCRIPT].concat(args, sessao ? ['--sessao', sessao] : []),
    { cwd: cwd, encoding: 'utf8', env: env, timeout: 60000 });
  let json = null;
  try { json = JSON.parse(r.stdout); } catch (e) { json = null; }
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, json: json };
}

function lerEstado(tmp, id) {
  try { return JSON.parse(fs.readFileSync(path.join(tmp, 'sworn', id + '.json'), 'utf8')); } catch (e) { return {}; }
}

/** Um repositorio com a.js e b.js no HEAD, e a mudanca dos dois no disco: b passa a chamar a funcao nova de a. */
function cena() {
  const tmp = comum.pasta('conjunto');
  const dir = path.join(tmp, 'proj');
  fs.mkdirSync(dir);
  comum.repo(dir, {
    'src/a.js': 'function soma(x, y) {\n  return x + y;\n}\nmodule.exports = { soma };\n',
    'src/b.js': "const a = require('./a.js');\nconsole.log(a.soma(1, 2));\n",
    'src/c.js': 'module.exports = 1;\n'
  });
  fs.writeFileSync(path.join(dir, 'src', 'a.js'),
    'function soma(lista) {\n  return lista.reduce((t, n) => t + n, 0);\n}\nmodule.exports = { soma };\n');
  fs.writeFileSync(path.join(dir, 'src', 'b.js'), "const a = require('./a.js');\nconsole.log(a.soma(1, 2, 3));\n");
  return { tmp: tmp, dir: dir };
}

function veredito(achados) {
  return JSON.stringify({ lente: 'contrato', melhor: 'empate', achados: achados || [] });
}

test('D1018: --preparar com 2 arquivos mudados monta A, B, mapa, briefing e o despacho do inspetor', () => {
  const c = cena();
  const r = conjunto(c.dir, c.tmp, ['--preparar', 'src/a.js', 'src/b.js']);
  assert.strictEqual(r.status, 0, r.stderr + r.stdout);
  assert.ok(r.json && !r.json.pular, r.stdout);
  assert.strictEqual(r.json.ronda, 1);
  const base = path.join(c.dir, r.json.base);
  const pasta1 = path.join(base, '1');
  const A = fs.readFileSync(path.join(pasta1, 'A.txt'), 'utf8');
  const B = fs.readFileSync(path.join(pasta1, 'B.txt'), 'utf8');
  for (const lado of [A, B]) {
    assert.match(lado, /##### src\/a\.js #####/);
    assert.match(lado, /##### src\/b\.js #####/);
  }
  assert.ok((A + B).includes('lista.reduce') && (A + B).includes('return x + y'), 'os dois lados de a.js');
  const mapa = JSON.parse(fs.readFileSync(path.join(pasta1, 'mapa.json'), 'utf8'));
  assert.deepStrictEqual(mapa.conjunto, ['src/a.js', 'src/b.js']);
  assert.deepStrictEqual([mapa.mapa.A, mapa.mapa.B].sort(), ['HEAD', 'trabalho']);
  const brief = fs.readFileSync(path.join(pasta1, 'briefing.txt'), 'utf8');
  assert.match(brief, /^Top-level lente: contrato$/m);
  assert.match(brief, /Lens \*\*Contract between files\*\* \(`contrato`\)/);
  assert.match(brief, /Verdicts folder: `[^`]+\/1\/vereditos`/);
  assert.strictEqual(r.json.despachos.length, 1);
  assert.strictEqual(r.json.despachos[0].prompt, briefing.pedidoDoInspetor(path.join(pasta1, 'briefing.txt')));
  // o pedido sai no formato que o portao do inspetor aceita (D1017)
  assert.strictEqual(briefing.pedidoTocado(r.json.despachos[0].prompt), null);
  // a pasta de vereditos casa com a que o gravar-veredito.js aceita
  assert.match(mapa.vereditos.replace(/\\/g, '/'), /revisao\/[^/]+\/[^/]+\/vereditos$/);
});

// D1018 (dogfood da 0.105.0): o gancho que grava o veredito recusava a lente `contrato` ("lente desconhecida"), e o
// teste acima so conferia a forma da pasta. Aqui o gancho de verdade recebe a resposta do inspetor do conjunto.
test('D1018: o gancho gravar-veredito.js grava a resposta do inspetor do conjunto em vereditos/contrato.json', () => {
  const c = cena();
  const p = conjunto(c.dir, c.tmp, ['--preparar', 'src/a.js', 'src/b.js']);
  const pasta = path.join(c.dir, p.json.base, '1');
  const resposta = JSON.stringify({ lente: 'contrato', melhor: 'empate', porQue: 'nao sei', achados: [],
    vereditos: path.join(pasta, 'vereditos') });
  const r = comum.ganchoComoProcesso(path.join(comum.RAIZ, 'scripts', 'gravar-veredito.js'), {
    session_id: 'cj-gancho', cwd: c.dir, agent_type: 'sworn:inspector', hook_event_name: 'SubagentStop',
    stop_hook_active: false, last_assistant_message: '```json\n' + resposta + '\n```'
  }, { cwd: c.dir, env: Object.assign({}, process.env, { SWORN_TMP: c.tmp }) });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stderr + r.stdout, /lente desconhecida/);
  const gravado = JSON.parse(fs.readFileSync(path.join(pasta, 'vereditos', 'contrato.json'), 'utf8'));
  assert.strictEqual(gravado.lente, 'contrato');
});

test('D1018: com menos de 2 arquivos mudados nao ha conjunto, e a sessao fica coberta', () => {
  const c = cena();
  const um = conjunto(c.dir, c.tmp, ['--preparar', 'src/a.js'], 'cj1');
  assert.strictEqual(um.status, 0, um.stderr);
  assert.strictEqual(um.json.pular, true);
  // c.js nao mudou: sobra so a.js, e o conjunto nao tem o que cruzar
  const semMudanca = conjunto(c.dir, c.tmp, ['--preparar', 'src/a.js', 'src/c.js'], 'cj2');
  assert.strictEqual(semMudanca.json.pular, true, semMudanca.stdout);
  const s = lerEstado(c.tmp, 'cj2');
  const abs = path.resolve(c.dir, 'src', 'a.js');
  assert.strictEqual(s.conjuntoAprovado[abs], commit.hashDoArquivo(abs), 'o pulado conta como coberto');
});

test('D1018: --apurar com ronda seca aprova e grava o conjunto na sessao; com erro do lado novo segura', () => {
  const c = cena();
  const p = conjunto(c.dir, c.tmp, ['--preparar', 'src/a.js', 'src/b.js']);
  const pasta = path.join(c.dir, p.json.base, '1');
  const mapa = JSON.parse(fs.readFileSync(path.join(pasta, 'mapa.json'), 'utf8'));
  const novo = mapa.mapa.A === 'trabalho' ? 'A' : 'B';
  const velho = novo === 'A' ? 'B' : 'A';
  fs.mkdirSync(path.join(pasta, 'vereditos'), { recursive: true });
  // erro so do lado antigo nao segura; P2 de melhoria tambem nao
  fs.writeFileSync(path.join(pasta, 'vereditos', 'contrato.json'), veredito([
    { estado: 'confirmado', severidade: 'P1', arquivo: velho + '.txt', linha: 2, trecho: 'return x + y;', descricao: 'antigo' },
    { estado: 'confirmado', severidade: 'P2', tipo: 'melhoria', arquivo: novo + '.txt', linha: 2, trecho: 'reduce', descricao: 'nome' }
  ]));
  const seco = conjunto(c.dir, c.tmp, ['--apurar', 'src/b.js', 'src/a.js'], 'cj3');
  assert.strictEqual(seco.status, 0, seco.stderr + seco.stdout);
  assert.strictEqual(seco.json.aprovado, true, seco.stdout);
  const s = lerEstado(c.tmp, 'cj3');
  for (const f of ['a.js', 'b.js']) {
    const abs = path.resolve(c.dir, 'src', f);
    assert.strictEqual(s.conjuntoAprovado[abs], commit.hashDoArquivo(abs), f);
  }
  // nova preparacao depois de aprovado recomeca na ronda 1
  const de_novo = conjunto(c.dir, c.tmp, ['--preparar', 'src/a.js', 'src/b.js']);
  assert.strictEqual(de_novo.json.ronda, 1, de_novo.stdout);
  const pasta2 = path.join(c.dir, de_novo.json.base, '1');
  const mapa2 = JSON.parse(fs.readFileSync(path.join(pasta2, 'mapa.json'), 'utf8'));
  const novo2 = mapa2.mapa.A === 'trabalho' ? 'A' : 'B';
  fs.mkdirSync(path.join(pasta2, 'vereditos'), { recursive: true });
  fs.writeFileSync(path.join(pasta2, 'vereditos', 'contrato.json'), veredito([
    { estado: 'confirmado', severidade: 'P1', arquivo: novo2 + '.txt', linha: 9, trecho: 'a.soma(1, 2, 3)',
      descricao: 'b.js chama soma com 3 numeros, a.js agora espera uma lista' }
  ]));
  const molhado = conjunto(c.dir, c.tmp, ['--apurar', 'src/a.js', 'src/b.js'], 'cj4');
  assert.strictEqual(molhado.status, 0, molhado.stderr);
  assert.strictEqual(molhado.json.aprovado, false);
  assert.strictEqual(molhado.json.encerrar, false);
  assert.strictEqual(molhado.json.achados.length, 1);
  assert.ok(!lerEstado(c.tmp, 'cj4').conjuntoAprovado, 'o que segura nao grava');
  // sem veredito na ronda: para com a causa
  const p2 = conjunto(c.dir, c.tmp, ['--preparar', 'src/a.js', 'src/b.js']);
  assert.strictEqual(p2.json.ronda, 2);
  const semVd = conjunto(c.dir, c.tmp, ['--apurar', 'src/a.js', 'src/b.js'], 'cj4');
  assert.notStrictEqual(semVd.status, 0);
  assert.match(semVd.stderr, /veredito/);
});

// D1018 (revisao cega do conjunto.js): o arquivo da lista mudado so no fim de linha (LF -> CRLF) nao entra no pacote,
// mas foi aprovado na revisao por arquivo; sem o hash dele no conjunto aprovado, o fecho seguia cobrando.
test('D1018: --apurar aprovado cobre tambem o arquivo da lista mudado so em CRLF', () => {
  const c = cena();
  fs.writeFileSync(path.join(c.dir, 'src', 'c.js'), 'module.exports = 1;\r\n');
  const p = conjunto(c.dir, c.tmp, ['--preparar', 'src/a.js', 'src/b.js', 'src/c.js']);
  assert.ok(p.json && !p.json.pular, p.stdout);
  const pasta = path.join(c.dir, p.json.base, '1');
  fs.mkdirSync(path.join(pasta, 'vereditos'), { recursive: true });
  fs.writeFileSync(path.join(pasta, 'vereditos', 'contrato.json'), veredito([]));
  const r = conjunto(c.dir, c.tmp, ['--apurar', 'src/a.js', 'src/b.js', 'src/c.js'], 'cj-espaco');
  assert.strictEqual(r.json && r.json.aprovado, true, r.stderr + r.stdout);
  const abs = path.resolve(c.dir, 'src', 'c.js');
  assert.strictEqual(lerEstado(c.tmp, 'cj-espaco').conjuntoAprovado[abs], commit.hashDoArquivo(abs));
});

test('D1018: a ronda 3 que segura encerra no teto, e a 4a nao se prepara', () => {
  const c = cena();
  for (let n = 1; n <= 3; n++) {
    const p = conjunto(c.dir, c.tmp, ['--preparar', 'src/a.js', 'src/b.js']);
    assert.strictEqual(p.json.ronda, n);
    const pasta = path.join(c.dir, p.json.base, String(n));
    const m = JSON.parse(fs.readFileSync(path.join(pasta, 'mapa.json'), 'utf8'));
    fs.mkdirSync(path.join(pasta, 'vereditos'), { recursive: true });
    fs.writeFileSync(path.join(pasta, 'vereditos', 'contrato.json'), veredito([
      { estado: 'confirmado', severidade: 'P2', tipo: 'erro', arquivo: (m.mapa.A === 'trabalho' ? 'A' : 'B') + '.txt',
        linha: 3, trecho: 'soma', descricao: 'x' }
    ]));
    const a = conjunto(c.dir, c.tmp, ['--apurar', 'src/a.js', 'src/b.js']);
    assert.strictEqual(a.json.aprovado, false);
    assert.strictEqual(a.json.encerrar, n === 3, 'ronda ' + n);
  }
  const quarta = conjunto(c.dir, c.tmp, ['--preparar', 'src/a.js', 'src/b.js']);
  assert.notStrictEqual(quarta.status, 0);
  assert.match(quarta.stderr, /teto/);
});

// O fecho: 2+ arquivos de codigo aprovados (com o hash de agora) e sem o conjunto -> cobra; com ele, cala.
const ENTREGA = 'Pronto, os testes passaram.\n```\n# pass 3\n# fail 0\n```';

function fecho(tmp, id, cwd, msg) {
  const env = Object.assign({}, process.env, { SWORN_TMP: tmp, CLAUDE_CODE_DISABLE_ADVISOR_TOOL: '1' });
  return comum.ganchoComoProcesso(path.join('scripts', 'portao-fecho.js'),
    { session_id: id, cwd: cwd, hook_event_name: 'Stop', last_assistant_message: msg }, { env: env });
}

// silencio de verdade: o gancho saiu 0, sem erro no stderr e sem decisao; um crash tambem sai sem JSON e nao pode passar
function calado(r, msg) {
  assert.strictEqual(r.status, 0, msg + ' (status): ' + r.stderr);
  assert.strictEqual(r.json, null, msg + ': ' + r.stdout);
}

function preparado(tmp, id, conteudoDoProjeto, arquivos) {
  const dir = fs.mkdtempSync(path.join(tmp, id + '-'));
  fs.mkdirSync(path.join(dir, '.claude', 'sworn'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'projeto.json'),
    JSON.stringify(Object.assign({ versaoConfig: 1, marchaPadrao: 'padrao', marchas: { aaa: ['src/**'] } }, conteudoDoProjeto)));
  const env = Object.assign({}, process.env, { SWORN_TMP: tmp });
  const abs = (arquivos || ['a.js', 'b.js']).map(function (f) {
    const p = path.join(dir, 'src', f);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, f + '\n');
    comum.ganchoComoProcesso(path.join('scripts', 'marcar-trabalho.js'),
      { session_id: id, cwd: dir, tool_name: 'Edit', tool_input: { file_path: p } }, { env: env });
    return path.resolve(p);
  });
  const arq = path.join(tmp, 'sworn', id + '.json');
  const s = JSON.parse(fs.readFileSync(arq, 'utf8'));
  abs.forEach(function (p) {
    s.revisadosAprovados = commit.comAprovado(s.revisadosAprovados, p);
    s.revisadosHash = commit.comHash(s.revisadosHash, p, commit.hashDoArquivo(p));
  });
  fs.writeFileSync(arq, JSON.stringify(s));
  return { dir: dir, abs: abs, arq: arq };
}

function comSessao(p, muda) {
  const s = JSON.parse(fs.readFileSync(p.arq, 'utf8'));
  muda(s);
  fs.writeFileSync(p.arq, JSON.stringify(s));
}

function conjuntoDe(abs) {
  const c = {};
  abs.forEach(function (a) { c[a] = commit.hashDoArquivo(a); });
  return c;
}

// cada cenario numa sessao propria: o fecho que ja barrou antes pode liberar pelo teto de repeticao
test('D1018 pelo fecho: 2 aprovados sem o conjunto barram; "without review" libera', () => {
  const tmp = comum.pasta('conjunto-fecho');
  const p = preparado(tmp, 'cf1', {});
  const r = fecho(tmp, 'cf1', p.dir, ENTREGA);
  assert.ok(r.json && r.json.decision === 'block', 'sem conjunto: ' + r.stdout);
  assert.match(r.json.reason, /review of the change as a whole is missing/);
  assert.match(r.json.reason, /src\/a\.js/);
  assert.match(r.json.reason, /conjunto\.js" --preparar/);
  assert.ok(/^[\n\x20-\x7E]*$/.test(r.json.reason), 'ASCII (R5)');
  const q = preparado(tmp, 'cf1b', {});
  const sem = fecho(tmp, 'cf1b', q.dir, ENTREGA + '\nEntregue without review do conjunto.');
  assert.strictEqual(sem.status, 0, 'without review (status): ' + sem.stderr);
  assert.ok(!sem.json || !/as a whole/.test(sem.json.reason), 'without review: ' + sem.stdout);
});

test('D1018 pelo fecho: o comando a rodar leva o caminho real, com acento', () => {
  const tmp = comum.pasta('conjunto-fecho-acento');
  const p = preparado(tmp, 'cf7', {}, ['configura\u00e7\u00e3o.js', 'b.js']);
  const r = fecho(tmp, 'cf7', p.dir, ENTREGA);
  assert.ok(r.json && r.json.decision === 'block', 'sem conjunto: ' + r.stdout);
  const linha = r.json.reason.split('\n').filter(function (l) { return /--preparar/.test(l); })[0];
  assert.ok(linha && linha.includes('src/configura\u00e7\u00e3o.js'), 'o comando com o caminho que existe: ' + linha);
});

test('D1018 pelo fecho: o caminho com & vai entre aspas simples; o simples vai cru', () => {
  const tmp = comum.pasta('conjunto-fecho-shell');
  const p = preparado(tmp, 'cf8', {}, ['a&b.js', 'b.js']);
  const r = fecho(tmp, 'cf8', p.dir, ENTREGA);
  assert.ok(r.json && r.json.decision === 'block', 'sem conjunto: ' + r.stdout);
  const linha = r.json.reason.split('\n').filter(function (l) { return /--preparar/.test(l); })[0];
  assert.ok(linha && linha.includes(" 'src/a&b.js'"), 'o & entre aspas simples: ' + linha);
  assert.ok(/ src\/b\.js(\s|$)/.test(linha), 'o simples cru: ' + linha);
});

test('D1018 pelo fecho: o conjunto aprovado sobre o mesmo conteudo cala; o aprovado de hash velho nao conta; o conjunto de outro conteudo cobra', () => {
  const tmp = comum.pasta('conjunto-fecho3');
  const p = preparado(tmp, 'cf4', {});
  comSessao(p, function (s) { s.conjuntoAprovado = conjuntoDe(p.abs); });
  const ok = fecho(tmp, 'cf4', p.dir, ENTREGA);
  calado(ok, 'com conjunto');
  // um aprovado de antes cujo arquivo mudou depois (hash velho) nao entra na conta (sessao propria: a cf4 ja fechou limpo)
  const v = preparado(tmp, 'cf6', {});
  const c = path.join(v.dir, 'src', 'c.js');
  fs.writeFileSync(c, 'agora\n');
  comSessao(v, function (s) {
    s.conjuntoAprovado = conjuntoDe(v.abs);
    s.revisadosAprovados = commit.comAprovado(s.revisadosAprovados, c);
    s.revisadosHash = commit.comHash(s.revisadosHash, c, 'hash-velho');
  });
  const velho = fecho(tmp, 'cf6', v.dir, ENTREGA);
  calado(velho, 'aprovado de hash velho');
  const q = preparado(tmp, 'cf5', {});
  comSessao(q, function (s) { s.conjuntoAprovado = conjuntoDe(q.abs); s.conjuntoAprovado[q.abs[0]] = 'outro'; });
  const r = fecho(tmp, 'cf5', q.dir, ENTREGA);
  assert.ok(r.json && /as a whole/.test(r.json.reason), 'conjunto de outro conteudo: ' + r.stdout);
});

test('D1018 pelo fecho: "revisaoConjunto": false desliga; 1 aprovado so nao cobra', () => {
  const tmp = comum.pasta('conjunto-fecho2');
  const p = preparado(tmp, 'cf2', { revisaoConjunto: false });
  const r = fecho(tmp, 'cf2', p.dir, ENTREGA);
  calado(r, 'desligado');
  const q = preparado(tmp, 'cf3', {}, ['a.js']);
  const r2 = fecho(tmp, 'cf3', q.dir, ENTREGA);
  calado(r2, 'um so');
});

// D1022 (#50): cobrado uma vez por conteudo; o turno seguinte sem edicao de codigo nao cobra de novo.
function turnoNovo(p, editou) {
  comSessao(p, function (s) {
    delete s.bloqueouNesteTurno;
    delete s.editouCodigo;
    s.trabalhoReal = true;
    if (editou) s.editouCodigo = true;
  });
}

// o gancho quebrado tambem sai sem JSON: o status 0 e conferido antes, para o crash nao passar por "nao cobrou"
const cobraConjunto = function (r) {
  assert.strictEqual(r.status, 0, 'o gancho quebrou: ' + r.stderr);
  return Boolean(r.json && r.json.decision === 'block' && /as a whole/.test(r.json.reason));
};

test('D1022 pelo fecho: o conjunto ja cobrado sobre o mesmo conteudo nao volta no turno sem edicao de codigo', () => {
  const tmp = comum.pasta('conjunto-uma-vez');
  const p = preparado(tmp, 'cu1', {});
  assert.ok(cobraConjunto(fecho(tmp, 'cu1', p.dir, ENTREGA)), 'o 1o cobra');
  turnoNovo(p, false);
  calado(fecho(tmp, 'cu1', p.dir, ENTREGA), 'sem edicao, mesmo conteudo');
  // a marca vale a sessao inteira: o fecho limpo de antes nao a apagou
  turnoNovo(p, false);
  calado(fecho(tmp, 'cu1', p.dir, ENTREGA), 'o turno depois do fecho limpo');
  turnoNovo(p, true);
  assert.ok(cobraConjunto(fecho(tmp, 'cu1', p.dir, ENTREGA)), 'o turno que editou codigo cobra');
});

test('D1022 pelo fecho: conteudo novo aprovado, ou arquivo novo aprovado, cobra mesmo sem edicao no turno', () => {
  const tmp = comum.pasta('conjunto-uma-vez2');
  const p = preparado(tmp, 'cu2', {});
  assert.ok(cobraConjunto(fecho(tmp, 'cu2', p.dir, ENTREGA)), 'o 1o cobra');
  fs.writeFileSync(p.abs[0], 'outro conteudo');
  turnoNovo(p, false);
  comSessao(p, function (s) { s.revisadosHash = commit.comHash(s.revisadosHash, p.abs[0], commit.hashDoArquivo(p.abs[0])); });
  assert.ok(cobraConjunto(fecho(tmp, 'cu2', p.dir, ENTREGA)), 'conteudo novo');
  const c = path.join(p.dir, 'src', 'c.js');
  fs.writeFileSync(c, 'c');
  turnoNovo(p, false);
  comSessao(p, function (s) {
    s.revisadosAprovados = commit.comAprovado(s.revisadosAprovados, c);
    s.revisadosHash = commit.comHash(s.revisadosHash, c, commit.hashDoArquivo(c));
  });
  assert.ok(cobraConjunto(fecho(tmp, 'cu2', p.dir, ENTREGA)), 'arquivo novo');
});

// D1022 (#54): a pasta de dentro do projeto cujo nome comeca com ".." nao e "fora"; a irma do projeto e.
test('D1022 pelo fecho: arquivo em pasta interna de nome "..x" conta no conjunto; o de fora do projeto, nao', () => {
  const tmp = comum.pasta('conjunto-pontos');
  const p = preparado(tmp, 'cp1', {}, ['a.js', '../..gerado/b.js']);
  assert.ok(cobraConjunto(fecho(tmp, 'cp1', p.dir, ENTREGA)), 'os dois sao de dentro');
  const q = preparado(tmp, 'cp2', {}, ['a.js', '../../fora-do-projeto/b.js']);
  assert.ok(!cobraConjunto(fecho(tmp, 'cp2', q.dir, ENTREGA)), 'um so de dentro');
});

test('D1022 pelo fecho: "sem essa revisao" libera; a da entrega vale para o turno seguinte, a do meio do trabalho nao', () => {
  const tmp = comum.pasta('conjunto-uma-vez3');
  const p = preparado(tmp, 'cu3', {});
  const r = fecho(tmp, 'cu3', p.dir, 'Pronto, os testes passaram. Entrego sem essa revisao: so mudou texto.');
  assert.ok(!cobraConjunto(r), 'a declaracao libera: ' + r.stdout);
  turnoNovo(p, false);
  calado(fecho(tmp, 'cu3', p.dir, ENTREGA), 'o turno depois da declaracao');
  // sem alegacao de sucesso nada foi entregue: a declaracao nao gasta a cobranca da entrega de verdade
  const q = preparado(tmp, 'cu4', {});
  const m = fecho(tmp, 'cu4', q.dir, 'Ainda sem revisao do conjunto; vou rodar agora.');
  assert.ok(!cobraConjunto(m), 'sem alegacao, libera: ' + m.stdout);
  turnoNovo(q, false);
  assert.ok(cobraConjunto(fecho(tmp, 'cu4', q.dir, ENTREGA)), 'a entrega de verdade cobra');
});

// #66 (D1030): depois do commit, o fecho cobrava o conjunto dos arquivos ja commitados, e o conjunto.js, que compara
// contra o HEAD, respondia "pular": a cobranca nao tinha como ser cumprida. As duas pecas juntas: o comando que o
// fecho imprime, rodado como ele manda, tem de calar o fecho seguinte.
test('#66 pelo fecho: o comando que o fecho imprime, depois do commit, pula e cala a cobranca seguinte', () => {
  const tmp = comum.pasta('conjunto-fecho66');
  const p = preparado(tmp, 'cf66', {});
  comum.repo(p.dir, {});
  comum.git(p.dir, ['add', '-A']);
  comum.git(p.dir, ['commit', '-q', '-m', 'tudo commitado']);
  const r = fecho(tmp, 'cf66', p.dir, ENTREGA);
  assert.ok(r.json && r.json.decision === 'block', 'o fecho cobra o conjunto: ' + r.stdout);
  const linha = r.json.reason.split('\n').filter(function (l) { return /--preparar/.test(l); })[0];
  const args = linha.slice(linha.indexOf('--preparar')).trim().split(' ');
  assert.deepStrictEqual(args, ['--preparar', 'src/a.js', 'src/b.js']);
  // o comando do fecho, com a sessao que o harness poe no ambiente
  const pulou = conjunto(p.dir, tmp, args, 'cf66');
  assert.strictEqual(pulou.status, 0, pulou.stderr);
  assert.strictEqual(pulou.json.pular, true, pulou.stdout);
  assert.strictEqual(pulou.json.aviso, undefined, 'a sessao foi marcada: ' + pulou.stdout);
  // sessao nova do fecho para o teto de repeticao nao liberar no lugar do conjunto
  const s = lerEstado(tmp, 'cf66');
  for (const abs of p.abs) assert.strictEqual(s.conjuntoAprovado[abs], commit.hashDoArquivo(abs), abs);
  comSessao(p, function (x) { x.conjuntoCobrado = {}; x.editouCodigo = true; });
  calado(fecho(tmp, 'cf66', p.dir, ENTREGA), 'depois do pular');
  // sem a sessao, o conjunto avisa que o fecho segue cobrando
  const q = preparado(tmp, 'cf66b', {});
  comum.repo(q.dir, {});
  comum.git(q.dir, ['add', '-A']);
  comum.git(q.dir, ['commit', '-q', '-m', 'tudo commitado']);
  const semSessao = conjunto(q.dir, tmp, ['--preparar', 'src/a.js', 'src/b.js']);
  assert.strictEqual(semSessao.json.pular, true, semSessao.stdout);
  assert.match(String(semSessao.json.aviso), /--sessao/);
});
