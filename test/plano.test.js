'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const plano = require('../scripts/lib/plano.js');
const comum = require('./lib/comum.js');

const PLANO = [
  '# Plano',
  '',
  '### Tarefa 1: esqueleto',
  '',
  '- [x] **Passo 1: escrever o teste**',
  '- [x] **Passo 2: rodar**',
  '',
  '### Tarefa 2: marcha',
  '',
  '- [x] **Passo 1: escrever o teste**',
  '- [ ] **Passo 2: implementar**',
  '- [ ] **Passo 3: commit**'
].join('\n');

function tmp(arquivos) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-plan-'));
  for (const [rel, txt] of Object.entries(arquivos || {})) {
    const alvo = path.join(dir, rel);
    fs.mkdirSync(path.dirname(alvo), { recursive: true });
    fs.writeFileSync(alvo, txt, 'utf8');
  }
  return dir;
}

test('plano: conta subitem aberto e fechado por tarefa', () => {
  const t = plano.parseTarefas(PLANO);
  assert.strictEqual(t.length, 2);
  assert.deepStrictEqual([t[0].n, t[0].abertos, t[0].total], [1, 0, 2]);
  assert.deepStrictEqual([t[1].n, t[1].abertos, t[1].total], [2, 2, 3]);
});

// A7-01/A9-07: caixa sob cabecalho que nao e tarefa, de nivel ACIMA dela, nao e passo da tarefa de cima (D604).
const PLANO_COM_SECAO = [
  '# Plano',
  '### Tarefa 1: a',
  '- [x] a',
  '- [X] b',
  '#### Notas da tarefa',
  '- [ ] passo sob subcabecalho',
  '```bash',
  '# comentario no bloco de codigo nao e cabecalho',
  '```',
  '- [ ] passo depois do bloco',
  '## Criterios de aceite',
  '- [ ] testes passam',
  '- [ ] doc'
].join('\n');

test('plano: cabecalho que nao e tarefa fecha a tarefa; subcabecalho e bloco de codigo nao (A7-01)', () => {
  const t = plano.parseTarefas(PLANO_COM_SECAO);
  assert.deepStrictEqual(t.map(function (x) { return [x.n, x.abertos, x.total]; }), [[1, 2, 4]]);
  const i = plano.parseItens(PLANO_COM_SECAO);
  assert.deepStrictEqual(i.map(function (x) { return [x.id, x.abertos, x.total, x.estado]; }), [['1', 2, 4, 'aberta']]);
  const fechada = PLANO_COM_SECAO.replace(/- \[ \] passo/g, '- [x] passo');
  assert.deepStrictEqual(plano.parseTarefas(fechada).map(function (x) { return [x.abertos, x.total]; }), [[0, 4]]);
  assert.deepStrictEqual(plano.parseItens(fechada).map(function (x) { return x.estado; }), ['feita']);
});

// D604 (R2 da s107): cabecalho no MESMO nivel da tarefa segue dentro dela - "### Passo 1" sob "### Tarefa 2" nao
// esconde do portao o passo aberto; "## Criterios" no nivel da "## Tarefa" conta nela (erro do lado seguro).
test('plano: cabecalho no mesmo nivel da tarefa nao fecha - o passo aberto segue cobrado (D604)', () => {
  const texto = '### Tarefa 2: a\n- [x] y\n### Passo 1\n- [ ] x\n### Tarefa 3: b\n- [x] z\n';
  assert.deepStrictEqual(plano.parseTarefas(texto).map(function (x) { return [x.n, x.abertos, x.total]; }), [[2, 1, 2], [3, 0, 1]]);
  assert.deepStrictEqual(plano.parseItens(texto).map(function (x) { return [x.id, x.abertos, x.total]; }), [['2', 1, 2], ['3', 0, 1]]);
  const semCaixaPropria = '### Tarefa 2: a\n### Passo 1\n- [ ] x\n';
  assert.deepStrictEqual(plano.parseTarefas(semCaixaPropria).map(function (x) { return [x.abertos, x.total]; }), [[1, 1]]);
  const mesmoNivel = '## Tarefa 1: a\n- [x] a\n## Criterios de aceite\n- [ ] testes passam\n';
  assert.deepStrictEqual(plano.parseTarefas(mesmoNivel).map(function (x) { return [x.abertos, x.total]; }), [[1, 2]]);
});

// R2 da s107: a cerca so fecha com o marcador que a abriu (mesmo caractere, comprimento igual ou maior); senao a
// linha ~~~ dentro de um bloco ``` "fechava" a cerca e o "# comentario" depois escondia do portao o passo aberto.
test('plano: cerca so fecha com o marcador que abriu - "# " dentro do bloco nao fecha a tarefa (A7-01, R2 s107)', () => {
  ['```md\n~~~\n# comentario\n```', '````\n```\n# comentario\n````', '~~~\n```\n# comentario\n~~~'].forEach(function (bloco) {
    const texto = '## Tarefa 1: a\n- [x] a\n' + bloco + '\n- [ ] passo depois do bloco\n';
    assert.deepStrictEqual(plano.parseTarefas(texto).map(function (x) { return [x.abertos, x.total]; }), [[1, 2]], bloco);
    assert.deepStrictEqual(plano.parseItens(texto).map(function (x) { return [x.abertos, x.total]; }), [[1, 2]], bloco);
  });
});

test('plano: "Tarefa 2b" nao fecha a Tarefa 2 no portao - as caixas dela seguem cobradas (A7-01)', () => {
  const t = plano.parseTarefas('### Tarefa 2: a\n- [x] a\n### Tarefa 2b: b\n- [ ] b\n### Tarefa 3: c\n- [x] c\n');
  assert.deepStrictEqual(t.map(function (x) { return [x.n, x.abertos, x.total]; }), [[2, 1, 2], [3, 0, 1]]);
});

test('plano: [X] maiusculo conta como feito (A9-07)', () => {
  const t = plano.parseTarefas('## Tarefa 1: a\n- [X] a\n- [x] b\n');
  assert.deepStrictEqual([t[0].abertos, t[0].total], [0, 2]);
});

test('plano: le o titulo da tarefa junto com o numero', () => {
  assert.strictEqual(plano.parseTarefas(PLANO)[1].titulo, 'marcha');
});

test('plano: texto sem tarefa nao estoura', () => {
  assert.deepStrictEqual(plano.parseTarefas('# nada aqui'), []);
});

test('plano: abrir grava dono e tarefa; ler devolve o mesmo', () => {
  const dir = tmp({ 'docs/p.md': PLANO });
  try {
    const a = plano.abrir(dir, 'docs/p.md', 'sessao-A');
    assert.strictEqual(a.sessionId, 'sessao-A');
    assert.strictEqual(a.arquivo, 'docs/p.md');
    assert.strictEqual(plano.lerAtivo(dir).sessionId, 'sessao-A');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('plano: sessao diferente da dona e detectada (a colisao de hoje)', () => {
  const dir = tmp({ 'docs/p.md': PLANO });
  try {
    const a = plano.abrir(dir, 'docs/p.md', 'sessao-A');
    assert.strictEqual(plano.donoOutro(a, 'sessao-B'), true);
    assert.strictEqual(plano.donoOutro(a, 'sessao-A'), false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('plano: sem plano ativo, donoOutro e falso', () => {
  assert.strictEqual(plano.donoOutro(null, 'sessao-A'), false);
});

// H6a2 (D892, defeito 2; pendencia #18): o plano-ativo.json com "arquivo" em branco (" ", visto na s375) nao tem plano
// a proteger: a abertura avisava "outra sessao detem o plano ativo" com a linha "Plano:  " vazia.
test('plano: "arquivo" vazio, em branco ou que nao e texto - donoOutro e falso', () => {
  for (const arquivo of ['', ' ', '\t\n', undefined, null, 7, ['p.md']]) {
    assert.strictEqual(plano.donoOutro({ arquivo: arquivo, sessionId: 'sessao-A' }, 'sessao-B'), false,
      'arquivo ' + JSON.stringify(arquivo));
  }
  assert.strictEqual(plano.donoOutro({ arquivo: 'p.md', sessionId: 'sessao-A' }, 'sessao-B'), true, 'controle');
});

test('plano: proximaDecisao le o maior numero DO DISCO', () => {
  const dir = tmp({ 'd.md': '### D7 · a\n### D23 · b\n### D9 · c\n' });
  try {
    assert.strictEqual(plano.proximaDecisao(path.join(dir, 'd.md')), 24);
    // o BOM do Windows na frente do titulo escondia a decisao da 1a linha
    fs.writeFileSync(path.join(dir, 'd.md'), '\uFEFF### D41 · a\n### D7 · b\n');
    assert.strictEqual(plano.proximaDecisao(path.join(dir, 'd.md')), 42);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('plano: o que nao e arquivo comum nao abre, e a recusa diz o que ele e', () => {
  const dir = tmp({ 'docs/plano.md': '# Plano\n' });
  try {
    assert.throws(() => plano.abrir(dir, 'docs', 's1'), /: o caminho é uma pasta, não um arquivo\. Confira/);
    if (process.platform !== 'win32') {
      assert.throws(() => plano.abrir(dir, '/dev/null', 's1'), /: o caminho não é um arquivo comum\. Confira/);
    }
    assert.strictEqual(plano.lerAtivo(dir), null);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('plano: a pasta das frentes que nao se le e dita, e nao vale como "sem frente"', (t) => {
  if (process.platform === 'win32' || process.getuid() === 0) return t.skip('o Windows e o root leem a pasta sem a permissao');
  const dir = tmp({ '.sworn/escopos/a.md': '**Objetivo:** x. Plano: plano.md\n', 'plano.md': '# Plano\n' });
  const pasta = path.join(dir, '.sworn', 'escopos');
  try {
    fs.chmodSync(pasta, 0);
    const achado = plano.acharPlanoDaFrente(dir, null);
    assert.deepStrictEqual([achado.arquivo, achado.ilegivel], [null, '.sworn/escopos/']);
    const env = Object.assign({}, process.env, { SWORN_TMP: path.join(dir, '_tmp') });
    delete env.CLAUDE_CODE_SESSION_ID;
    delete env.CLAUDE_SESSION_ID;
    const r = comum.nodeSync(process.execPath, [path.join(RAIZ_PLUGIN, 'scripts', 'plano.js'), '--texto'],
      { cwd: dir, encoding: 'utf8', env });
    assert.strictEqual(r.status, 0, r.stderr);
    assert.match(r.stdout, /^Não consegui ler a pasta das frentes \.sworn\/escopos\/\. Confira a permissão dela/);
    fs.chmodSync(pasta, 0o700);
    fs.rmSync(pasta, { recursive: true });
    assert.strictEqual(plano.acharPlanoDaFrente(dir, null), null, 'a pasta que nao existe segue sem frente');
  } finally {
    try { fs.chmodSync(pasta, 0o700); } catch (e) { /* ja saiu */ }
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return undefined;
});

test('plano.js: dois modos no mesmo comando recusam, em vez de um sumir calado', () => {
  const dir = tmp({ 'd.md': '### D7 · a\n', 'plano.md': '# Plano\n\n- [ ] Tarefa 1\n' });
  try {
    const r = comum.nodeSync(process.execPath, [path.join(RAIZ_PLUGIN, 'scripts', 'plano.js'), '--proxima-decisao', 'd.md',
      '--abrir', 'plano.md'], { cwd: dir, encoding: 'utf8' });
    assert.deepStrictEqual([r.status, r.stdout], [1, '']);
    assert.match(r.stderr, /^sworn: --abrir nao se combina com --proxima-decisao; rode cada um num comando/);
    assert.strictEqual(plano.lerAtivo(dir), null);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('plano: arquivo de decisoes ausente comeca em 1', () => {
  assert.strictEqual(plano.proximaDecisao('/nao/existe.md'), 1);
});

test('plano: abrir com a barra invertida confere e grava o mesmo arquivo, em qualquer sistema', () => {
  const dir = tmp({ 'docs/plano.md': '# Plano\n\n- [ ] Tarefa 1\n' });
  try {
    assert.strictEqual(plano.abrir(dir, 'docs\\plano.md', 's1').arquivo, 'docs/plano.md');
    assert.strictEqual(plano.lerAtivo(dir).arquivo, 'docs/plano.md');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('plano: o arquivo de decisoes que nao se le nao vale como vazio (o 1 repetiria um numero)', (t) => {
  const dir = tmp({ 'd.md': '### D41 · a\n' });
  try {
    const alvo = path.join(dir, 'd.md');
    const cli = (qual) => comum.nodeSync(process.execPath, [path.join(RAIZ_PLUGIN, 'scripts', 'plano.js'), '--proxima-decisao', qual],
      { cwd: dir, encoding: 'utf8' });
    assert.throws(() => plano.proximaDecisao(dir), /^Error: não consegui ler .*: o caminho é uma pasta/);
    // o arquivo no lugar de uma pasta do caminho: o de decisoes nao existe
    assert.strictEqual(plano.proximaDecisao(path.join(alvo, 'x.md')), 1);
    if (process.platform === 'win32') {
      t.diagnostic('sem o nome longo (o Windows pode dizer ENOENT) nem a permissao (ele le o arquivo sem ela)');
      return;
    }
    // o nome longo demais falha no proprio stat, antes de abrir o arquivo
    const longo = cli('x'.repeat(400));
    assert.strictEqual(longo.status, 1, longo.stdout);
    assert.strictEqual(longo.stdout, '');
    assert.match(longo.stderr, /^sworn: não consegui ler .*ENAMETOOLONG/);
    if (process.getuid() === 0) {
      t.diagnostic('sem o caso da permissao: o root le o arquivo sem ela');
      return;
    }
    fs.chmodSync(alvo, 0);
    assert.throws(() => plano.proximaDecisao(alvo), /EACCES/);
    const r = cli('d.md');
    assert.strictEqual(r.status, 1, r.stdout);
    assert.strictEqual(r.stdout, '');
    assert.ok(r.stderr.includes(alvo) && /EACCES/.test(r.stderr) && !/\n\s+at /.test(r.stderr), r.stderr);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('plano: alegacao de etapa concluida e reconhecida', () => {
  assert.strictEqual(plano.alegaEtapaConcluida('Tarefa 2 concluida.'), true);
  assert.strictEqual(plano.alegaEtapaConcluida('Fechei a etapa 3.'), true);
  assert.strictEqual(plano.alegaEtapaConcluida('A etapa está concluída.'), true);
  assert.strictEqual(plano.alegaEtapaConcluida('Segui para o proximo passo.'), false);
});

// Bloco N1/N2 (fase P2, D426). N1: `alegaEtapaConcluida` roda no gancho Stop; com ~50 mil espacos o regex
// antigo levava segundos (backtracking de `\s+\d*\s*` e `\s+(a|o)?\s*`). Limite folgado de proposito.
test('N1: alegaEtapaConcluida e linear - 50 mil espacos/caracteres em todas as formas patologicas', () => {
  const sp = ' '.repeat(50000);
  const formas = {
    'tarefa+sp+x': 'tarefa' + sp + 'x',
    'tarefa+sp+1+sp+x': 'tarefa' + sp + '1' + sp + 'x',
    'tarefa 1+sp+x': 'tarefa 1' + sp + 'x',
    'conclui+sp+x': 'conclui' + sp + 'x',
    'conclui+sp+a+sp+x': 'conclui' + sp + 'a' + sp + 'x',
    'conclui a+sp+x': 'conclui a' + sp + 'x',
    'tarefas+sp+lista': 'tarefas' + sp + '3' + sp + 'e' + sp + '4' + sp + 'x',
    'tabs/quebras/nbsp': 'tarefa' + '\t\n  '.repeat(12500) + 'x',
    'palavra longa': 'fech' + 'a'.repeat(50000) + ' x',
    'digitos': 'tarefa ' + '1'.repeat(50000) + 'x',
    'lista longa': 'tarefa 1' + ' e 1'.repeat(12500) + 'x',
    'nomes repetidos': 'tarefa '.repeat(7000) + 'x',
    'verbo e artigo repetidos': 'conclui a '.repeat(5000) + 'x',
    // D656: as formas em ingles
    'task 1+sp+x': 'task 1' + sp + 'x',
    'finished the+sp+x': 'finished the' + sp + 'x',
    'lista longa em ingles': 'task 1' + ' and 1'.repeat(10000) + 'x',
    'nomes repetidos em ingles': 'task '.repeat(10000) + 'x',
    'nao repetido': 'not '.repeat(10000) + 'completed x'
  };
  Object.keys(formas).forEach((nome) => {
    const ini = process.cpuUsage();
    plano.alegaEtapaConcluida(formas[nome]);
    const ms = comum.cpuDesde(ini);
    assert.ok(ms < 200, 'backtracking em "' + nome + '": ' + ms.toFixed(0) + ' ms');
  });
});

// N2: plural e lista alegam. Nao-alegacao continua nao alegando.
test('N2: plural e lista de etapas ("Tarefas 1 e 2 concluidas") alegam conclusao', () => {
  [
    'Tarefas 1 e 2 concluidas', 'etapas 3, 4 e 5 fechadas', 'concluí as tarefas 1 e 2', 'fases concluídas',
    'As tarefas 1 e 2 estão concluídas', 'As tarefas 1 e 2 foram concluídas', 'Concluí as etapas 1, 2 e 3.',
    'Fechei as ondas.', 'Finalizamos as fases 1 e 2.', 'As etapas estao prontas', 'Tarefas  1\ne 2   completas'
  ].forEach((t) => assert.strictEqual(plano.alegaEtapaConcluida(t), true, t));
});

test('N2: o que nao alega conclusao continua sem alegar (singular e plural)', () => {
  [
    'a tarefa 2 ainda nao foi concluida', 'As tarefas 1 e 2 ainda não foram concluídas', 'A tarefa 2 não está concluída',
    'Tarefas 1 e 2 pendentes', 'Tarefa 2 em andamento', 'Fechei os chamados 1 e 2', 'Segui para o proximo passo.',
    'A tarefa 3 esta pendente.', 'Abri a tarefa 3.', 'O chamado 3 foi fechado.', 'Abri as tarefas 1 e 2.'
  ].forEach((t) => assert.strictEqual(plano.alegaEtapaConcluida(t), false, t));
});

test('plano: motivo cita quantos subitens ficaram abertos', () => {
  const t = plano.parseTarefas(PLANO)[1];
  const m = plano.motivoSubitemAberto(t);
  assert.ok(m.includes('2'));
  assert.ok(m.includes('Tarefa 2'));
  assert.ok(/^[\x20-\x7E\n]+$/.test(m), 'motivo tem de ser ASCII (R5)');
});

// ---- lote 2 (D422): DC-02 e DC-03 ------------------------------------------
const RAIZ_PLUGIN = path.join(__dirname, '..');

test('plano.js --abrir: sem --sessao grava o dono de CLAUDE_CODE_SESSION_ID (DC-03)', () => {
  const dir = tmp({ 'docs/p.md': PLANO });
  try {
    const env = Object.assign({}, process.env, { CLAUDE_CODE_SESSION_ID: 'sessao-real-x' });
    delete env.CLAUDE_SESSION_ID;
    const r = comum.nodeSync(process.execPath, [path.join(RAIZ_PLUGIN, 'scripts', 'plano.js'), '--abrir', 'docs/p.md'],
      { cwd: dir, encoding: 'utf8', env: env });
    assert.strictEqual(r.status, 0, r.stderr);
    const gravado = JSON.parse(fs.readFileSync(path.join(dir, '.claude', 'sworn', 'plano-ativo.json'), 'utf8'));
    assert.strictEqual(gravado.sessionId, 'sessao-real-x', 'gravou o dono errado: ' + JSON.stringify(gravado));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('abertura.js: o aviso de plano alheio cita um caminho REAL, nunca a variavel nao expandida (DC-02)', () => {
  const dir = tmp({ 'docs/p.md': PLANO });
  try {
    fs.mkdirSync(path.join(dir, '.claude', 'sworn'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'plano-ativo.json'),
      JSON.stringify({ arquivo: 'docs/p.md', sessionId: 'dono-outro', tarefa: null }), 'utf8');
    const r = comum.nodeSync(process.execPath, [path.join(RAIZ_PLUGIN, 'scripts', 'abertura.js')], {
      cwd: dir, encoding: 'utf8',
      input: JSON.stringify({ session_id: 'eu-mesmo', cwd: dir, source: 'startup' }),
      env: Object.assign({}, process.env, { SWORN_TMP: path.join(dir, '_sessoes') })
    });
    assert.strictEqual(r.status, 0, r.stderr);
    assert.ok(r.stdout.includes('proxima-decisao'), 'faltou o comando no aviso: ' + r.stdout);
    assert.ok(!r.stdout.includes('${CLAUDE_PLUGIN_ROOT}'), 'variavel nao expandida na saida do gancho: ' + r.stdout);
    const m = /node "([^"]+plano\.js)"/.exec(r.stdout);
    assert.ok(m, 'sem caminho entre aspas: ' + r.stdout);
    assert.ok(path.isAbsolute(m[1]) && fs.existsSync(m[1]), 'o caminho citado nao existe: ' + m[1]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('plano.js --proxima-decisao: arquivo ausente avisa no stderr; pasta sai 1 (D460)', () => {
  const dir = tmp({ 'docs/decisoes.md': '### D41 · a\n' });
  try {
    const cli = (alvo) => comum.nodeSync(process.execPath, [path.join(RAIZ_PLUGIN, 'scripts', 'plano.js'), '--proxima-decisao', alvo],
      { cwd: dir, encoding: 'utf8' });
    const certo = cli('docs/decisoes.md');
    assert.strictEqual(certo.status, 0, certo.stderr);
    assert.strictEqual(certo.stdout, '42\n');
    assert.strictEqual(certo.stderr, '', 'arquivo certo nao avisa');
    const errado = cli('doc/decisoes.md');
    assert.strictEqual(errado.status, 0, errado.stderr);
    assert.strictEqual(errado.stdout, '1\n', 'projeto novo segue comecando em 1');
    assert.match(errado.stderr, /nao existe/);
    assert.ok(errado.stderr.includes(path.join(dir, 'doc', 'decisoes.md')), 'o aviso cita o caminho absoluto: ' + errado.stderr);
    const pasta = cli('docs');
    assert.strictEqual(pasta.status, 1, 'pasta no lugar do arquivo: ' + pasta.stdout);
    assert.strictEqual(pasta.stdout, '');
    assert.match(pasta.stderr, /nao e um arquivo/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// Pedido 30 (plano dos pedidos 30-32, Tarefa 2): o plano em uma linha, para a faixa do mod (a sonda da s53 provou que
// o status do VS Code desenha uma linha so). Nome curto do arquivo, feitas de total, a proxima.
const D503 = { arquivo: '.context/plans/2026-10-13-sworn-pendencias-d503-plano.md', frente: 'sworn-pendencias' };

// Plano 082, Tarefa 2 (mock D532, S1): separador " · ", a unidade depois da conta (p7-9), "—" entre o id e o titulo, e
// acento (D532: a faixa e excecao a R5).
test('pedido 30: linhaDoPlano - nome curto, feitas de total com a unidade e a proxima, numa linha', () => {
  assert.strictEqual(plano.linhaDoPlano(D503, plano.parseItens(PLANO)), 'plano d503 · 1 de 2 tarefas · próxima: Tarefa 2 — marcha');
  // Sem frente (plano-ativo.json), o nome sai so sem a data e sem o "-plano".
  assert.strictEqual(plano.linhaDoPlano({ arquivo: 'p/2026-01-01-x-plano.md' }, plano.parseItens(PLANO)),
    'plano x · 1 de 2 tarefas · próxima: Tarefa 2 — marcha');
});

// P3.2 da revisao 10x: o plano pode vir num clone; um ESC no titulo chegava cru a faixa e ao terminal.
test('P3.2: linhaDoPlano - caractere de controle do plano vira "?", no titulo, no tipo, no id e no nome', () => {
  const c = String.fromCharCode(27) + '[31m';
  const item = { estado: 'aberta', tipo: 'Ta' + c + 'refa', id: '1' + c, titulo: 'ti' + c + 'tulo' };
  const l = plano.linhaDoPlano({ arquivo: 'p/2026-01-01-x' + c + '-plano.md' }, [item]);
  assert.ok(!/[\u0000-\u001F\u007F-\u009F]/.test(l), JSON.stringify(l));
  assert.strictEqual((l.match(/\?\[31m/g) || []).length, 4, l);
});

test('plano 082 (p7-9): a unidade segue o tipo das linhas que contam (singular no total 1); misturados viram "itens"', () => {
  const casos = [['### Etapa 1: a\n- [x] p\n### Etapa 2: b\n- [ ] p', '1 de 2 etapas'],
    ['### Fase 1: a\n- [ ] p\n### Fase 2: b\n- [ ] p', '0 de 2 fases'], ['### Onda 1: a\n- [ ] p', '0 de 1 onda'],
    ['### Item 1: a\n- [ ] p\n### Item 2: b\n- [ ] p', '0 de 2 itens'], ['### Tarefa 1: a\n- [ ] p', '0 de 1 tarefa'],
    ['### Tarefa 1: a\n- [x] p\n### Etapa 2: b\n- [ ] p', '1 de 2 itens']];
  for (const [texto, conta] of casos) {
    const l = plano.linhaDoPlano(D503, plano.parseItens(texto));
    assert.ok(l.indexOf('plano d503 · ' + conta + ' · ') === 0, l);
  }
});

test('plano 082 (p7-7): linha da tabela sem id fica fora da conta, e a faixa diz quantas', () => {
  const um = plano.parseItens('| Etapa | X |\n|---|---|\n| P0 | a |\n| Alfa | b |\n| P1 | c |');
  assert.strictEqual(um.semId.length, 1, 'controle: a tabela tem 1 linha sem id');
  assert.ok(/ · 1 linha da tabela fora da conta$/.test(plano.linhaDoPlano(D503, um)), plano.linhaDoPlano(D503, um));
  const dois = plano.parseItens('| Etapa | X |\n|---|---|\n| P0 | a |\n| Alfa | b |\n| Beta | c |');
  assert.ok(/ · 2 linhas da tabela fora da conta$/.test(plano.linhaDoPlano(D503, dois)), plano.linhaDoPlano(D503, dois));
  assert.ok(plano.linhaDoPlano(D503, plano.parseItens(PLANO)).indexOf('fora da conta') === -1);
});

test('pedido 30: linhaDoPlano - sem plano, ou plano sem tarefa contavel, e vazia (a faixa nao mostra nada)', () => {
  assert.strictEqual(plano.linhaDoPlano(null, plano.parseItens(PLANO)), '');
  assert.strictEqual(plano.linhaDoPlano({}, plano.parseItens(PLANO)), '');
  assert.strictEqual(plano.linhaDoPlano(D503, []), '');
  assert.strictEqual(plano.linhaDoPlano(D503, null), '');
});

test('pedido 30: linhaDoPlano - tudo feito diz "concluído" com a conta (plano 082, p7-9; mock S1)', () => {
  const feito = '### Tarefa 1: a\n- [x] p\n### Tarefa 2: b\n- [x] p';
  assert.strictEqual(plano.linhaDoPlano(D503, plano.parseItens(feito)), 'plano d503 · concluído (2 de 2 tarefas)');
});

test('pedido 30: linhaDoPlano - tarefa sem caixa sobrando nao e "concluído" (D436, como o painel)', () => {
  const semCaixa = '### Tarefa 1: a\n- [x] p\n### Tarefa 2: b\ntexto sem caixa\n### Tarefa 3: c\noutro texto';
  assert.strictEqual(plano.linhaDoPlano(D503, plano.parseItens(semCaixa)),
    'plano d503 · 1 de 3 tarefas · 2 sem caixas, confira à mão');
});

test('pedido 30: linhaDoPlano - acento e travessao inteiros (D532), uma linha, titulo longo cortado', () => {
  const longo = '### Tarefa 1: a\n- [x] p\n### Tarefa 2: pacote com referência (0.8.0) — depende da decisão ' +
    'acima e de mais coisa ainda\n- [ ] p';
  const l = plano.linhaDoPlano(D503, plano.parseItens(longo));
  assert.ok(l.indexOf('?') === -1 && l.indexOf('\n') === -1, l);
  assert.ok(l.indexOf('próxima: Tarefa 2 — pacote com referência (0.8.0) — depende') !== -1, l);
  assert.ok(/\.\.\.$/.test(l), 'cortado com reticencias: ' + l);
  assert.ok(l.length <= 110, l.length + ': ' + l);
});

// Plano 082 (D532, S5): o painel sai com acento, e o travessao do titulo fica (era trocado por hifen pela R5, s131).
test('s131 par.5: o travessao do titulo chega ao painel do plano inteiro, nem hifen nem "?"', () => {
  const t = plano.parseItens('### Tarefa 1: a — b\n- [ ] p');
  const painel = plano.painelTexto({ arquivo: 'p.md' }, t, 'plano.js');
  assert.ok(painel.indexOf('- [ ] Tarefa 1: a — b (1 de 1 passos abertos)') !== -1, painel);
});

test('pedido 30: linhaDoPlanoDaSessao - pelo plano-ativo.json, pela frente, e vazia sem plano', () => {
  const dir = tmp({
    'p/2026-01-01-x-plano.md': PLANO,
    '.claude/sworn/plano-ativo.json': JSON.stringify({ arquivo: 'p/2026-01-01-x-plano.md', sessionId: 's' })
  });
  const frente = tmp({
    'docs/2026-01-02-fr-y-plano.md': PLANO,
    '.claude/sworn/escopos/fr.md': '# Escopo\n**Objetivo:** algo. Plano: `docs/2026-01-02-fr-y-plano.md`\n## Dentro\n- x/**\n'
  });
  const vazio = tmp({});
  try {
    assert.strictEqual(plano.linhaDoPlanoDaSessao(dir, null), 'plano x · 1 de 2 tarefas · próxima: Tarefa 2 — marcha');
    assert.strictEqual(plano.linhaDoPlanoDaSessao(frente, 'fr'), 'plano y · 1 de 2 tarefas · próxima: Tarefa 2 — marcha');
    assert.strictEqual(plano.linhaDoPlanoDaSessao(vazio, null), '');
    assert.strictEqual(plano.linhaDoPlanoDaSessao(path.join(vazio, 'nao-existe'), 'fr'), '');
  } finally {
    for (const d of [dir, frente, vazio]) fs.rmSync(d, { recursive: true, force: true });
  }
});

test('pedido 30: linhaDoPlanoDaSessao - a frente vinculada escolhe entre varias; ilegivel e fora do projeto dao vazio', () => {
  const frente = (nome, plano) => '# Escopo\n**Objetivo:** ' + nome + '. Plano: `' + plano + '`\n## Dentro\n- x/**\n';
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-linha-'));
  const dir = path.join(base, 'proj');
  const escrever = (rel, txt) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), txt); };
  try {
    escrever('docs/2026-01-02-a-plano.md', PLANO);
    escrever('docs/2026-01-02-b-plano.md', '### Tarefa 1: so\n- [ ] p\n');
    escrever('.claude/sworn/escopos/a.md', frente('a', 'docs/2026-01-02-a-plano.md'));
    escrever('.claude/sworn/escopos/b.md', frente('b', 'docs/2026-01-02-b-plano.md'));
    assert.strictEqual(plano.linhaDoPlanoDaSessao(dir, 'b'), 'plano b · 0 de 1 tarefa · próxima: Tarefa 1 — so');
    assert.strictEqual(plano.linhaDoPlanoDaSessao(dir, null), '', 'duas frentes sem vinculo: o painel pede para escolher');
    // Plano fora do projeto: o painel diz que nao le; a linha fica vazia.
    fs.writeFileSync(path.join(base, '2026-01-02-fora-plano.md'), PLANO);
    escrever('.claude/sworn/escopos/b.md', frente('b', '../2026-01-02-fora-plano.md'));
    assert.strictEqual(plano.linhaDoPlanoDaSessao(dir, 'b'), '');
    // plano-ativo.json que nao se le nao cai na frente (D442/10, como no painel).
    escrever('.claude/sworn/plano-ativo.json', '{ quebrado');
    assert.strictEqual(plano.linhaDoPlanoDaSessao(dir, 'a'), '');
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

// Pedido 70 (D541): chat sem frente vinculada e sem plano no escopo.md nao mostra o plano da unica frente com plano.
test('pedido 70 (D541): a faixa fica vazia sem vinculo; o plano do escopo.md da raiz segue na faixa', () => {
  const dir = tmp({
    'docs/2026-01-02-fr-y-plano.md': PLANO,
    '.claude/sworn/escopos/fr.md': '# Escopo\n**Objetivo:** algo. Plano: `docs/2026-01-02-fr-y-plano.md`\n## Dentro\n- x/**\n'
  });
  try {
    assert.strictEqual(plano.acharPlanoDaFrente(dir, null).semVinculo, true, 'o painel segue achando a frente unica');
    assert.strictEqual(plano.linhaDoPlanoDaSessao(dir, null), '', 'chat sem plano nao mostra o plano de outra frente');
    assert.strictEqual(plano.linhaDoPlanoDaSessao(dir, 'fr'), 'plano y · 1 de 2 tarefas · próxima: Tarefa 2 — marcha');
    fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'escopo.md'),
      '# Escopo\n**Objetivo:** raiz. Plano: `docs/2026-01-02-fr-y-plano.md`\n## Dentro\n- x/**\n');
    // Sem frente nao ha prefixo a tirar do nome (nomeCurto): "fr-y".
    assert.strictEqual(plano.linhaDoPlanoDaSessao(dir, null), 'plano fr-y · 1 de 2 tarefas · próxima: Tarefa 2 — marcha');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// Plano 083 Tarefa 4: p3-2 (corte sem surrogate orfao), p3-4 (Markdown do plano escapado no painel), p3-13 (o
// motivo sem bronca, ASCII pela R5), p3-23 (o modo JSON separa leitura de contagem e diz a causa).
test('083 T4 (p3-2): titulo cortado na faixa nunca parte um emoji ao meio', () => {
  const titulo = 'a'.repeat(44) + '\u{1F600}' + 'b'.repeat(6);
  assert.strictEqual(titulo.charCodeAt(44) >= 0xD800 && titulo.charCodeAt(44) <= 0xDBFF, true, 'controle: o par comeca no corte');
  const l = plano.linhaDoPlano({ arquivo: 'p.md' }, plano.parseItens('### Tarefa 1: ' + titulo + '\n- [ ] p'));
  assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?:^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(l), 'surrogate orfao: ' + JSON.stringify(l));
  assert.ok(/a\.\.\.$/.test(l), 'cortado antes do emoji: ' + l);
});

test('083 T4 (p3-4): titulo e id do plano com Markdown chegam ao painel escapados', () => {
  const t = plano.parseItens('### Tarefa 1: ajustar <config> e *x* e `a_b <c>`_z\n- [ ] p');
  const painel = plano.painelTexto({ arquivo: 'p.md' }, t, 'plano.js');
  // o trecho entre crases fica como veio (codigo de proposito, mock S5); fora dele, escapado
  assert.ok(painel.indexOf('Tarefa 1: ajustar \\<config\\> e \\*x\\* e `a_b <c>`\\_z (1 de 1 passos abertos)') !== -1, painel);
});

test('083 T4 (p3-13): o motivo do subitem aberto diz o que falta sem bronca, em ASCII', () => {
  const m = plano.motivoSubitemAberto(plano.parseTarefas(PLANO)[1]);
  assert.ok(!/ressalva|Ou esta completa|Voce disse/.test(m), m);
  assert.ok(/^sworn - subitem pendente = etapa aberta\.\n\n/.test(m) && /\nFaca uma destas:\n {2}1\. /.test(m), m);
  assert.ok(/^[\x20-\x7E\n]+$/.test(m), 'ASCII (R5)');
});

test('083 T4 (p3-23): o modo JSON diz a causa de nao ler o plano', () => {
  const pasta = tmp({ 'p/uma-pasta/x.md': PLANO, '.claude/sworn/plano-ativo.json': JSON.stringify({ arquivo: 'p/uma-pasta' }) });
  const falta = tmp({ '.claude/sworn/plano-ativo.json': JSON.stringify({ arquivo: 'p/nao-existe.md' }) });
  try {
    const script = path.join(RAIZ_PLUGIN, 'scripts', 'plano.js');
    const a = comum.nodeSync(process.execPath, [script], { cwd: pasta, encoding: 'utf8' });
    assert.strictEqual(a.status, 1, a.stdout);
    assert.strictEqual(a.stdout, 'ERRO: não consegui ler p/uma-pasta: o caminho é uma pasta, não um arquivo (EISDIR).\n');
    const b = comum.nodeSync(process.execPath, [script], { cwd: falta, encoding: 'utf8' });
    assert.strictEqual(b.stdout, 'ERRO: não consegui ler p/nao-existe.md: o arquivo ou a pasta não existe (ENOENT).\n');
  } finally { for (const d of [pasta, falta]) fs.rmSync(d, { recursive: true, force: true }); }
});

// Plano 082, Tarefa 6 (p7-5): o --abrir aceita caminho absoluto, e o path.join o colava no cwd (ENOENT, faixa vazia).
test('082 T6 (p7-5): plano-ativo.json com caminho absoluto se le na faixa, no painel e no JSON', () => {
  const dir = tmp({ 'p/2026-01-01-x-plano.md': PLANO });
  try {
    const abs = path.join(dir, 'p', '2026-01-01-x-plano.md');
    plano.abrir(dir, abs, 's');
    assert.strictEqual(plano.linhaDoPlanoDaSessao(dir, null), 'plano x · 1 de 2 tarefas · próxima: Tarefa 2 — marcha');
    const script = path.join(RAIZ_PLUGIN, 'scripts', 'plano.js');
    const painel = comum.nodeSync(process.execPath, [script, '--texto'], { cwd: dir, encoding: 'utf8' });
    assert.ok(painel.stdout.indexOf('1 de 2 tarefas') !== -1 && painel.stdout.indexOf('Não consegui ler') === -1, painel.stdout);
    const json = comum.nodeSync(process.execPath, [script], { cwd: dir, encoding: 'utf8' });
    assert.strictEqual(json.status, 0, json.stdout);
    assert.strictEqual(JSON.parse(json.stdout).tarefas, 2);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// H1z (os "vale" de lib/plano.js na triagem dos antigos)
test('A7-02/s45-1: parseTarefas tira o BOM - o cabecalho da 1a linha segue tarefa e o passo aberto segue cobrado', () => {
  const t = plano.parseTarefas('\uFEFF### Tarefa 1: a\n- [ ] x\n- [x] y');
  assert.deepStrictEqual(t.map((x) => [x.n, x.abertos, x.total]), [[1, 1, 2]]);
});

test('L5-s107-1/2: dentro do bloco de codigo, caixa nao e passo e "## Tarefa N" nao e tarefa (portao, painel e caixaAberta)', () => {
  const texto = '### Tarefa 1: a\n- [x] feito\n```md\n## Tarefa 9: exemplo\n- [ ] exemplo\n```\n- [x] outro';
  const t = plano.parseTarefas(texto);
  assert.deepStrictEqual(t.map((x) => [x.n, x.abertos, x.total]), [[1, 0, 2]]);
  const itens = plano.parseItens(texto.replace(/### Tarefa 1/, '### Item 1').replace(/## Tarefa 9/, '## Item 9'));
  assert.deepStrictEqual(itens.map((x) => [x.id, x.abertos, x.total]), [['1', 0, 2]]);
  const dir = tmp({ 'p.md': texto });
  try {
    plano.abrir(dir, 'p.md', 's');
    assert.strictEqual(plano.caixaAberta(dir, null), null, 'a caixa de exemplo virou tarefa');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('L5-s107-3: a cerca que nunca fecha nao esconde do portao os passos abertos dali ate o fim', () => {
  const t = plano.parseTarefas('### Tarefa 1: a\n```\n- [ ] aberto depois da cerca sem par\n### Tarefa 2: b\n- [ ] outro');
  assert.deepStrictEqual(t.map((x) => [x.n, x.abertos]), [[1, 1], [2, 1]]);
  // e uma cerca fechada antes segue valendo: so a que nao fecha deixa de ser cerca
  const u = plano.parseTarefas('### Tarefa 1: a\n```\n- [ ] exemplo\n```\n- [ ] real\n~~~\n- [ ] sem par');
  assert.deepStrictEqual(u.map((x) => [x.n, x.abertos, x.total]), [[1, 2, 2]]);
  const dir = tmp({ 'p.md': '# Plano\n```\n- [ ] depois da cerca sem par' });
  try {
    plano.abrir(dir, 'p.md', 's');
    assert.deepStrictEqual(plano.caixaAberta(dir, null), { arquivo: 'p.md', caixa: 'depois da cerca sem par' });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('L5-s108-1: a cerca so fecha sem texto depois do marcador (com espaco no fim, fecha)', () => {
  // "``` js" dentro do bloco nao fecha: a caixa de baixo segue no exemplo
  const t = plano.parseTarefas('### Tarefa 1: a\n```\n``` js\n- [ ] exemplo\n```\n- [ ] real');
  assert.deepStrictEqual(t.map((x) => [x.abertos, x.total]), [[1, 1]]);
  const u = plano.parseTarefas('### Tarefa 1: a\n```\n- [ ] exemplo\n```  \n- [ ] real');
  assert.deepStrictEqual(u.map((x) => [x.abertos, x.total]), [[1, 1]]);
});

test('L5-s108-1 (b): a cerca recuada num item de lista (4 espacos ou tab) segue cerca - a caixa de exemplo nao e passo', () => {
  const t = plano.parseTarefas('### Tarefa 1: a\n- [x] passo\n    ```md\n    - [ ] exemplo\n    ```\n- [x] outro');
  assert.deepStrictEqual(t.map((x) => [x.abertos, x.total]), [[0, 2]]);
  const u = plano.parseTarefas('### Tarefa 1: a\n- [x] passo\n\t~~~\n\t- [ ] exemplo\n\t~~~');
  assert.deepStrictEqual(u.map((x) => [x.abertos, x.total]), [[0, 1]]);
});

test('L5-s107-3 (b): a cerca sem par nao custa releitura - 60 mil linhas que abrem e nao fecham leem em tempo linear', { timeout: 20000 }, () => {
  const texto = '### Tarefa 1: a\n' + '``` a\n'.repeat(60000) + '- [ ] real';
  const inicio = process.cpuUsage();
  const t = plano.parseTarefas(texto);
  assert.deepStrictEqual(t.map((x) => x.abertos), [1]);
  assert.ok(comum.cpuDesde(inicio) < 3000, 'levou ' + comum.cpuDesde(inicio) + ' ms');
});

test('L5-s107-3 (c): a cerca de 4 crases fecha na de 4 mais abaixo, mesmo com uma de 3 no meio', () => {
  const t = plano.parseTarefas('### Tarefa 1: a\n````\n- [ ] ex\n```\n- [ ] ex2\n````\n- [ ] real');
  assert.deepStrictEqual(t.map((x) => [x.abertos, x.total]), [[1, 1]]);
});

test('L5-s107-3 (d): depois da cerca sem par, a leitura segue - um bloco fechado abaixo dela segue sendo bloco', () => {
  const t = plano.parseTarefas('### Tarefa 1: a\n```\n- [ ] real\n~~~\n- [ ] exemplo\n~~~\n- [ ] outro');
  assert.deepStrictEqual(t.map((x) => [x.abertos, x.total]), [[2, 2]]);
});

test('CommonMark: "```x``` texto" e codigo na linha, nao abre cerca (a cerca de crases nao tem crase depois)', () => {
  const t = plano.parseTarefas('### Tarefa 1: a\n```x``` texto\n- [ ] real\n```\n- [ ] depois');
  assert.deepStrictEqual(t.map((x) => [x.abertos, x.total]), [[2, 2]]);
});

test('bloco de codigo fecha a tabela de etapas: a linha com divisas depois dele nao e etapa', () => {
  const itens = plano.parseItens('| Etapa | X |\n|---|---|\n| P0 | a |\n```\nx\n```\n| P1 | b |');
  assert.deepStrictEqual(itens.map((x) => x.id), ['P0']);
});

test('caixaAberta tira o BOM: a cerca da 1a linha segue cerca', () => {
  const dir = tmp({ 'p.md': '\uFEFF```\n- [ ] exemplo\n```\n- [ ] real' });
  try {
    plano.abrir(dir, 'p.md', 's');
    assert.deepStrictEqual(plano.caixaAberta(dir, null), { arquivo: 'p.md', caixa: 'real' });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// Pendencia #13 (R1 do H1z): a caixaAberta lia o plano do Objetivo sem a trava de dentro do projeto e sem o teto; o
// portao-fecho citava a 1a caixa de um arquivo fora. Agora a mesma regra da linhaDoPlanoDaSessao.
test('pendencia #13: caixaAberta nao le o plano da frente fora do projeto nem acima do teto', () => {
  const frente = (p) => '# Escopo\n**Objetivo:** b. Plano: `' + p + '`\n## Dentro\n- x/**\n';
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-caixa-'));
  const dir = path.join(base, 'proj');
  const escrever = (rel, txt) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), txt); };
  try {
    escrever('docs/2026-01-02-b-plano.md', '### Tarefa 1: so\n- [ ] dentro\n');
    escrever('.claude/sworn/escopos/b.md', frente('docs/2026-01-02-b-plano.md'));
    assert.deepStrictEqual(plano.caixaAberta(dir, 'b'), { arquivo: 'docs/2026-01-02-b-plano.md', caixa: 'dentro' });
    fs.writeFileSync(path.join(base, '2026-01-02-fora-plano.md'), '- [ ] segredo de fora\n');
    escrever('.claude/sworn/escopos/b.md', frente('../2026-01-02-fora-plano.md'));
    assert.strictEqual(plano.caixaAberta(dir, 'b'), null, 'citou a caixa de um arquivo fora do projeto');
    escrever('.claude/sworn/escopos/b.md', frente('docs/2026-01-02-b-plano.md'));
    escrever('docs/2026-01-02-b-plano.md', '- [ ] grande\n' + 'x'.repeat(plano.TETO_DO_PLANO));
    assert.strictEqual(plano.caixaAberta(dir, 'b'), null, 'leu o plano acima do teto');
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('s45-3: a barra no fim da linha da tabela sem a divisa final fica na celula', () => {
  const itens = plano.parseItens('| Etapa | X |\n|---|---|\n| P0 | barra \\|');
  assert.deepStrictEqual(itens.map((x) => [x.id, x.titulo]), [['P0', 'barra |']]);
});

test('s45-5: data na 1a celula de uma tabela "| Item |" nao vira etapa (vai para as linhas sem id)', () => {
  const itens = plano.parseItens('| Item | X |\n|---|---|\n| 2026-10-13 | x |\n| 1 | a |\n| 2b-0 | b |');
  assert.deepStrictEqual(itens.map((x) => x.id), ['1', '2b-0']);
  assert.deepStrictEqual(itens.semId, [{ linha: 3, texto: '2026-10-13' }]);
  // R2 do H1z: a data no formato daqui tambem; "1.2.10" e "13.10" seguem ids
  const br = plano.parseItens('| Item | X |\n|---|---|\n| 13/10/2026 | a |\n| 13.10.2026 | b |\n| 13-10-2026 | c |\n' +
    '| 13/10 | d |\n| 1.2.10 | e |\n| 13.10 | f |');
  assert.deepStrictEqual(br.map((x) => x.id), ['1.2.10', '13.10']);
  assert.deepStrictEqual(br.semId.map((x) => x.texto), ['13/10/2026', '13.10.2026', '13-10-2026', '13/10']);
});

test('A7-03: abrir recusa o plano que nao existe ou e pasta, sem gravar o plano-ativo.json', () => {
  const dir = tmp({ 'docs/p.md': PLANO });
  try {
    assert.throws(() => plano.abrir(dir, 'docs/nao.md', 's'),
      /^Error: Não abri .*nao\.md: o arquivo não existe\. Confira o caminho do plano e rode de novo; o plano não foi aberto\.$/);
    assert.throws(() => plano.abrir(dir, 'docs', 's'),
      /: o caminho é uma pasta, não um arquivo\. Confira o caminho do plano e rode de novo; o plano não foi aberto\.$/);
    // o erro que nao e "nao existe" (aqui, caminho com caractere nulo) diz a causa, em vez de "nao existe"
    assert.throws(() => plano.abrir(dir, 'docs/p\u0000.md', 's'),
      (e) => /: não consegui ler o caminho, .+\. Confira o caminho do plano e rode de novo; o plano não foi aberto\.$/.test(e.message) &&
        !/não existe/.test(e.message));
    assert.ok(!fs.existsSync(path.join(dir, plano.ATIVO)), 'gravou o plano-ativo.json de um plano que nao existe');
    const r = comum.nodeSync(process.execPath, [path.join(RAIZ_PLUGIN, 'scripts', 'plano.js'), '--abrir', 'docs/nao.md'],
      { cwd: dir, encoding: 'utf8' });
    assert.strictEqual(r.status, 1, r.stdout);
    assert.ok(r.stderr.indexOf('Não abri ') === 0 && !/\n\s+at /.test(r.stderr), r.stderr);
    // controle: o que existe abre
    assert.strictEqual(plano.abrir(dir, 'docs/p.md', 's').arquivo, 'docs/p.md');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('s45-25/s45-29: a tabela-resumo toda repetida dos cabecalhos nao toma o lugar da tabela de etapas', () => {
  const itens = plano.parseItens('### Item 1 — x\n### Item 2 — y\n\n| Item | Onde |\n|---|---|\n| 1 | a |\n| 2 | b |\n\n' +
    '| Etapa | X |\n|---|---|\n| P0 | a |\n| P1 | b |');
  assert.deepStrictEqual(itens.map((x) => x.id), ['1', '2', 'P0', 'P1']);
});

test('s45-26: o rodape sem id da tabela-resumo toda repetida nao vira aviso de linha sem id', () => {
  const itens = plano.parseItens('### Item 1 — x\n\n| Item | Onde |\n|---|---|\n| 1 | a |\n| Total | 1 |');
  assert.deepStrictEqual(itens.map((x) => x.id), ['1']);
  assert.strictEqual(itens.semId, undefined, JSON.stringify(itens.semId));
});

test('s45-28: o [FEITO] da linha repetida da tabela-resumo passa ao cabecalho sem caixa (e nao ao de tipo diferente)', () => {
  const itens = plano.parseItens('### Item 1 — x\n### Item 2 — y\n\n| Item | Onde |\n|---|---|\n| 1 [FEITO] | a |\n| 2 | b |');
  assert.deepStrictEqual(itens.map((x) => x.id + '=' + x.estado), ['1=feita', '2=sem marca']);
  // as caixas mandam: o cabecalho com caixa aberta segue aberto
  const c = plano.parseItens('### Item 1 — x\n- [ ] passo\n\n| Item | Onde |\n|---|---|\n| 1 [FEITO] | a |');
  assert.deepStrictEqual(c.map((x) => x.id + '=' + x.estado), ['1=aberta']);
});

// p7-2: a faixa le o plano a cada medida; acima do teto (bytes no disco) ela fica vazia em vez de ler o arquivo.
test('082 T6 (p7-2): plano no teto se le na faixa; um byte acima, a faixa fica vazia', () => {
  const dir = tmp({});
  try {
    const rel = 'p/2026-01-01-x-plano.md';
    const alvo = path.join(dir, rel);
    fs.mkdirSync(path.dirname(alvo), { recursive: true });
    const enche = (n) => PLANO + '\n' + 'x'.repeat(n - Buffer.byteLength(PLANO + '\n', 'utf8'));
    assert.strictEqual(plano.TETO_DO_PLANO, 1024 * 1024);
    fs.writeFileSync(alvo, enche(plano.TETO_DO_PLANO), 'utf8');
    plano.abrir(dir, rel, 's'); // A7-03: o abrir pede o arquivo no disco
    assert.strictEqual(fs.statSync(alvo).size, plano.TETO_DO_PLANO);
    assert.strictEqual(plano.linhaDoPlanoDaSessao(dir, null), 'plano x · 1 de 2 tarefas · próxima: Tarefa 2 — marcha');
    fs.writeFileSync(alvo, enche(plano.TETO_DO_PLANO + 1), 'utf8');
    assert.strictEqual(fs.statSync(alvo).size, plano.TETO_DO_PLANO + 1);
    assert.strictEqual(plano.linhaDoPlanoDaSessao(dir, null), '');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// p7-16: o abrir() gravava sem try e o erro do disco (EACCES, ENOSPC) subia cru, com stack trace.
test('082 T6 (p7-16): abrir que nao grava diz o arquivo, a causa e o que fazer, sem stack trace', () => {
  const dir = tmp({ 'docs/p.md': PLANO, '.claude': 'um arquivo onde devia haver pasta' });
  try {
    assert.throws(() => plano.abrir(dir, 'docs/p.md', 's'), (e) => {
      // Plano 083 (p3-14): com acento, sem "sworn:" e com a causa em palavras antes do codigo.
      assert.ok(/^Não consegui gravar .*plano-ativo\.json: um arquivo ocupa o lugar de uma pasta no caminho \(E[A-Z]+\)\./
        .test(e.message), e.message);
      assert.ok(e.message.indexOf('o plano não foi aberto.') !== -1, e.message);
      return true;
    });
    const r = comum.nodeSync(process.execPath, [path.join(RAIZ_PLUGIN, 'scripts', 'plano.js'), '--abrir', 'docs/p.md'],
      { cwd: dir, encoding: 'utf8' });
    assert.strictEqual(r.status, 1, r.stdout);
    assert.ok(r.stderr.indexOf('Não consegui gravar ') === 0, r.stderr);
    assert.ok(!/\n\s+at /.test(r.stderr), 'stack trace no stderr: ' + r.stderr);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// D660: plano em ingles ("## Task N") dava 0 tarefas e 0 itens - o painel ficava vazio e a alegacao em ingles nao
// cobrava o subitem aberto. Task/Step/Stage/Wave/Phase contam como Tarefa/Etapa/Etapa/Onda/Fase.
test('D660: parseTarefas le "Task N" como le "Tarefa N", e so ele (Step/Stage/Wave/Phase seguem fora, como Etapa)', () => {
  const pt = plano.parseTarefas('## Tarefa 1: A\n- [ ] a\n- [x] b\n## Tarefa 2. B\n- [x] c');
  const en = plano.parseTarefas('## Task 1: A\n- [ ] a\n- [x] b\n## task 2. B\n- [x] c');
  assert.deepStrictEqual(en.map(function (t) { return [t.n, t.titulo, t.abertos, t.total]; }),
    [[1, 'A', 1, 2], [2, 'B', 0, 1]]);
  assert.deepStrictEqual(en.map(function (t) { return [t.n, t.abertos, t.total]; }),
    pt.map(function (t) { return [t.n, t.abertos, t.total]; }));
  assert.deepStrictEqual(plano.parseTarefas('## Step 1: A\n- [ ] a\n## Phase 2: B\n- [ ] b'), []);
  assert.deepStrictEqual(plano.parseTarefas('## Etapa 1: A\n- [ ] a'), []);
  // A palavra inteira: "Tasks 1:" e "Taskforce 1:" nao sao cabecalho de tarefa.
  assert.deepStrictEqual(plano.parseTarefas('## Tasks 1: A\n- [ ] a\n## Taskforce 2: B\n- [ ] b\n## Task3: C\n- [ ] c'), []);
  const m = plano.motivoSubitemAberto(en[0]);
  assert.ok(m.indexOf('Tarefa 1 ("A")') !== -1 && m.indexOf('1 de 2 passos') !== -1, m);
});

test('D660: parseItens le Task/Step/Stage/Wave/Phase como Tarefa/Etapa/Onda/Fase, nos cabecalhos e na tabela', () => {
  const itens = plano.parseItens('## Phase 1: G\n### Task 1: A\n- [x] a\n### Step 2a - B\n- [ ] b\n' +
    '### Stage 3 — C [FEITO]\n### Wave 4. D\n- [x] d');
  assert.deepStrictEqual(itens.map(function (t) { return [t.tipo, t.id, t.titulo, t.estado]; }), [
    ['Task', '1', 'A', 'feita'], ['Step', '2a', 'B', 'aberta'], ['Stage', '3', 'C', 'feita'], ['Wave', '4', 'D', 'feita']]);
  const tabela = plano.parseItens('| Tasks | What |\n|---|---|\n| T1 [FEITO] | x |\n| T2 | y |');
  assert.deepStrictEqual(tabela.map(function (t) { return [t.tipo, t.id, t.estado]; }),
    [['Task', 'T1', 'feita'], ['Task', 'T2', 'sem marca']]);
  assert.deepStrictEqual(plano.parseItens('## Tasks overview\n- [ ] a\n## Taskforce 1: x\n- [ ] b'), []);
  assert.deepStrictEqual(plano.parseItens('| Taskforce | What |\n|---|---|\n| T1 | x |'), []);
});

test('D660: a faixa conta tarefas, etapas, ondas e fases em ingles com a unidade do tipo', () => {
  const ativo = { arquivo: 'docs/x-plano.md' };
  const linha = function (texto) { return plano.linhaDoPlano(ativo, plano.parseItens(texto)); };
  assert.ok(linha('### Task 1: A\n- [x] a\n### Task 2: B\n- [ ] b').indexOf(' 1 de 2 tarefas ') !== -1,
    linha('### Task 1: A\n- [x] a\n### Task 2: B\n- [ ] b'));
  assert.ok(linha('### Step 1: A\n- [x] a\n### Step 2: B\n- [ ] b').indexOf(' 1 de 2 etapas ') !== -1);
  assert.ok(linha('### Stage 1: A\n- [x] a\n### Stage 2: B\n- [ ] b').indexOf(' 1 de 2 etapas ') !== -1);
  assert.ok(linha('### Wave 1: A\n- [x] a\n### Wave 2: B\n- [ ] b').indexOf(' 1 de 2 ondas ') !== -1);
  assert.ok(linha('### Phase 1: A\n- [x] a\n### Phase 2: B\n- [ ] b').indexOf(' 1 de 2 fases ') !== -1);
});

// Colheita 10-20, item 14 (D674): nota viva. Com plano na sessao, 5 turnos com trabalho sem o arquivo do plano mudar
// pedem a nota de progresso nele; o plano mudou = a conta recomeca.
test('item 14: notaViva conta os turnos com trabalho desde a ultima mudanca do plano', () => {
  let r = plano.notaViva(undefined, 1000, 3);
  assert.deepStrictEqual(r, { marca: { mtime: 1000, turnos: 3 }, avisar: false }, '1a vez so marca');
  r = plano.notaViva(r.marca, 1000, 7);
  assert.strictEqual(r.avisar, false, '4 turnos ainda nao');
  r = plano.notaViva(r.marca, 1000, 8);
  assert.strictEqual(r.avisar, true, '5 turnos sem nota');
  assert.deepStrictEqual(r.marca, { mtime: 1000, turnos: 8 }, 'avisou: a conta recomeca');
  assert.strictEqual(plano.notaViva(r.marca, 1000, 12).avisar, false);
  assert.deepStrictEqual(plano.notaViva({ mtime: 1000, turnos: 3 }, 2000, 20), { marca: { mtime: 2000, turnos: 20 }, avisar: false },
    'o plano mudou: recomeca');
  assert.strictEqual(plano.notaViva({ mtime: 1000, turnos: 'x' }, 1000, 20).avisar, false, 'marca torta recomeca');
  assert.deepStrictEqual(plano.notaViva({ mtime: 1000, turnos: 30 }, 1000, 2), { marca: { mtime: 1000, turnos: 2 }, avisar: false },
    'conta que voltou recomeca do numero de agora');
  const m = plano.motivoNotaViva('planos/p.md', 5);
  assert.ok(m.includes('planos/p.md') && m.includes('5'), m);
  assert.ok(/^[\x20-\x7E\n]+$/.test(m), 'fora de ASCII: ' + m);
});

test('item 14: o abrir-turno pede a nota viva depois de 5 turnos com trabalho sem o plano mudar', () => {
  const estado = require('../scripts/lib/estado.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-nota-'));
  const sessoes = path.join(dir, 'sessoes');
  const antes = process.env.SWORN_TMP;
  function abrir(extra) {
    const r = comum.nodeSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'abrir-turno.js')], {
      cwd: dir, encoding: 'utf8',
      input: JSON.stringify(Object.assign({ session_id: 'n1', cwd: dir, hook_event_name: 'UserPromptSubmit', prompt: 'segue' }, extra)),
      env: Object.assign({}, process.env, { SWORN_TMP: sessoes })
    });
    assert.strictEqual(r.status, 0, r.stderr);
    const s = r.stdout.trim() ? JSON.parse(r.stdout) : null;
    return s && s.hookSpecificOutput ? s.hookSpecificOutput.additionalContext : '';
  }
  try {
    process.env.SWORN_TMP = sessoes;
    fs.mkdirSync(path.join(dir, '.claude', 'sworn', 'escopos'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'p.md'), '1. [ ] passo\n');
    fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'escopos', 'f.md'), '**Objetivo:** fazer. Plano: p.md\n## Dentro\n- p.md\n');
    estado.gravar('n1', { frente: 'f', turnosComTrabalho: 1 });
    assert.ok(!/nota viva/.test(abrir()), '1a vez so marca');
    estado.alterar('n1', function (s) { s.turnosComTrabalho = 6; return s; });
    // D1022 (#52): o subagente nao recebe a nota nem gasta o aviso, que segue para o turno do dono
    assert.strictEqual(abrir({ subagente: true }), '');
    const aviso = abrir();
    assert.ok(/nota viva/.test(aviso) && aviso.includes('p.md'), aviso);
    estado.alterar('n1', function (s) { s.turnosComTrabalho = 12; return s; });
    fs.writeFileSync(path.join(dir, 'p.md'), '1. [x] passo (s1: feito)\n');
    fs.utimesSync(path.join(dir, 'p.md'), new Date(), new Date(Date.now() + 5000));
    assert.ok(!/nota viva/.test(abrir()), 'o plano mudou: sem aviso');
    assert.ok(estado.CAMPOS_DA_SESSAO.indexOf('notaViva') !== -1, 'o fecho carrega a marca');
    // sem vinculo, o plano da unica frente com plano e de outra sessao: nao conta
    estado.gravar('n1', { turnosComTrabalho: 1 });
    abrir();
    estado.alterar('n1', function (s) { s.turnosComTrabalho = 20; return s; });
    assert.ok(!/nota viva/.test(abrir()), 'plano de frente sem vinculo nao pede nota');
  } finally {
    if (antes === undefined) delete process.env.SWORN_TMP; else process.env.SWORN_TMP = antes;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// Item 6 do radar (D957): o estagio do plano desta sessao, lido do disco, para a linha que sai junto da oferta do radar.
test('item 6: estagio - sem plano, plano com caixa aberta, plano fechado; sem caixa ou ilegivel, null', () => {
  const vazio = tmp({});
  const aberto = tmp({ 'p.md': '# P\n- [x] feito\n```md\n- [ ] exemplo\n```\n- [ ] **a próxima** caixa\n- [ ] outra' });
  const fechado = tmp({ 'p.md': '# P\n- [x] um\n- [X] dois\n```md\n- [ ] exemplo na cerca\n```' });
  const semCaixa = tmp({ 'p.md': '# P\n\nso texto, nenhuma caixa\n' });
  const falta = tmp({ '.claude/sworn/plano-ativo.json': JSON.stringify({ arquivo: 'p/nao-existe.md' }) });
  try {
    for (const d of [aberto, fechado, semCaixa]) plano.abrir(d, 'p.md', 's');
    assert.deepStrictEqual(plano.estagio(vazio, null), { estagio: 'sem plano' });
    assert.deepStrictEqual(plano.estagio(aberto, null), { estagio: 'aberto', arquivo: 'p.md', caixa: 'a próxima caixa' });
    assert.deepStrictEqual(plano.estagio(fechado, null), { estagio: 'fechado', arquivo: 'p.md' });
    assert.strictEqual(plano.estagio(semCaixa, null), null, 'plano sem caixa: nao se sabe o estagio');
    assert.strictEqual(plano.estagio(falta, null), null, 'plano que nao se le: nao se sabe o estagio');
    // a caixaAberta segue a mesma regra (o portao do fecho a usa)
    assert.deepStrictEqual(plano.caixaAberta(aberto, null), { arquivo: 'p.md', caixa: 'a próxima caixa' });
    assert.strictEqual(plano.caixaAberta(fechado, null), null);
    assert.strictEqual(plano.caixaAberta(vazio, null), null);
  } finally {
    for (const d of [vazio, aberto, fechado, semCaixa, falta]) fs.rmSync(d, { recursive: true, force: true });
  }
});

test('0.101.1: o estagio e a caixaAberta nao contam o plano ativo de outra sessao, nem o registro com arquivo so de espacos', () => {
  const escopo = '**Objetivo:** a onda. Plano: `q.md`\n## Dentro\n- src/**\n';
  const d = tmp({ 'p.md': '- [ ] da outra\n', 'q.md': '- [ ] a minha\n', '.claude/sworn/escopo.md': escopo, '.claude/sworn/escopos/omni.md': escopo });
  const daFrente = { estagio: 'aberto', arquivo: 'q.md', caixa: 'a minha' };
  try {
    plano.abrir(d, 'p.md', 'outra');
    assert.strictEqual(plano.estagio(d, null, 'esta'), null, 'plano de outra sessao, sem frente');
    assert.strictEqual(plano.caixaAberta(d, null, 'esta'), null);
    assert.deepStrictEqual(plano.estagio(d, 'omni', 'esta'), daFrente, 'a frente vinculada vale');
    assert.deepStrictEqual(plano.caixaAberta(d, 'omni', 'esta'), { arquivo: 'q.md', caixa: 'a minha' });
    assert.strictEqual(plano.estagio(d, null, 'outra').arquivo, 'p.md', 'a dona do plano');
    assert.strictEqual(plano.estagio(d, null).arquivo, 'p.md', 'sem a sessao, como antes');
    fs.writeFileSync(path.join(d, '.claude/sworn/plano-ativo.json'), JSON.stringify({ arquivo: '  ', sessionId: 'outra' }));
    assert.deepStrictEqual(plano.caixaAberta(d, null, 'esta'), { arquivo: 'q.md', caixa: 'a minha' }, 'arquivo so de espacos: a busca segue');
    assert.strictEqual(plano.estagio(d, null, 'esta'), null, 'no estagio, registro torto: nao se sabe');
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('item 6: estagio - o que nao se le, o plano de outra frente e o de fora do projeto dao null, nao "sem plano"', () => {
  const escopoCom = function (alvo) { return '**Objetivo:** a onda. Plano: `' + alvo + '`\n## Dentro\n- src/**\n'; };
  // o plano de fora existe de verdade, ao lado da pasta do projeto: so a guarda do projeto o deixa de fora
  const foraBase = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-estagio-fora-'));
  fs.writeFileSync(path.join(foraBase, 'fora.md'), '# F\n- [ ] segredo de fora\n');
  fs.mkdirSync(path.join(foraBase, 'proj', '.claude', 'sworn'), { recursive: true });
  const ESC = '.claude/sworn/escopo.md';
  const FR = '.claude/sworn/escopos/';
  const caixas = '# Q\n- [ ] a fazer\n';
  const dirs = {
    ativoTorto: tmp({ '.claude/sworn/plano-ativo.json': '{torto', [ESC]: escopoCom('q.md'), 'q.md': caixas }),
    ativoSemArquivo: tmp({ '.claude/sworn/plano-ativo.json': '{}' }),
    escopoIlegivel: tmp({ [ESC + '/dentro']: 'pasta no lugar do arquivo' }),
    frenteIlegivel: tmp({ [FR + 'omni.md/dentro']: 'pasta no lugar do arquivo' }),
    fora: path.join(foraBase, 'proj'),
    semVinculo: tmp({ [FR + 'outra.md']: escopoCom('q.md'), 'q.md': caixas }),
    varias: tmp({ [FR + 'a.md']: escopoCom('q.md'), [FR + 'b.md']: escopoCom('r.md'), 'q.md': caixas, 'r.md': caixas }),
    frenteSemPlano: tmp({ [FR + 'omni.md']: '**Objetivo:** a onda, sem plano.\n## Dentro\n- src/**\n' }),
    grande: tmp({ 'g.md': '- [ ] a fazer\n' + 'x'.repeat(plano.TETO_DO_PLANO) }),
    caixaVazia: tmp({ 'p.md': '# P\n- [x] feito\n- [ ]   \n- [ ] depois\n' })
  };
  fs.writeFileSync(path.join(dirs.fora, ESC), escopoCom('../fora.md'));
  try {
    plano.abrir(dirs.grande, 'g.md', 's');
    plano.abrir(dirs.caixaVazia, 'p.md', 's');
    for (const k of ['ativoTorto', 'ativoSemArquivo', 'escopoIlegivel', 'fora', 'semVinculo', 'varias', 'grande']) {
      assert.strictEqual(plano.estagio(dirs[k], null), null, k + ': nao se sabe o estagio');
    }
    assert.strictEqual(plano.estagio(dirs.frenteIlegivel, 'omni'), null, 'frente vinculada que nao se le');
    // o portao do fecho (caixaAberta) segue cobrando a caixa do escopo com o plano-ativo.json torto, como antes do item 6
    assert.deepStrictEqual(plano.caixaAberta(dirs.ativoTorto, null), { arquivo: 'q.md', caixa: 'a fazer' });
    assert.deepStrictEqual(plano.estagio(dirs.frenteSemPlano, 'omni'), { estagio: 'sem plano' },
      'a frente vinculada sem "Plano:" e sem plano de verdade');
    const vazia = plano.estagio(dirs.caixaVazia, null);
    assert.deepStrictEqual(vazia, { estagio: 'aberto', arquivo: 'p.md', caixa: '' });
    assert.match(plano.linhaDoEstagio(vazia), /p\.md, tem caixa aberta sem texto \(um "- \[ \]" vazio\)\. Se o pedido cabe/);
  } finally {
    for (const d of Object.values(dirs).concat(foraBase)) fs.rmSync(d, { recursive: true, force: true });
  }
});

test('item 6: linhaDoEstagio - uma linha ASCII por estagio, vazia sem estagio', () => {
  const sem = plano.linhaDoEstagio({ estagio: 'sem plano' });
  const ab = plano.linhaDoEstagio({ estagio: 'aberto', arquivo: 'docs/pláno.md', caixa: 'a próxima\ncaixa' });
  const fe = plano.linhaDoEstagio({ estagio: 'fechado', arquivo: 'p.md' });
  for (const l of [sem, ab, fe]) {
    assert.ok(/^sworn \(estagio do pedido\): /.test(l), l);
    assert.ok(/^[\x20-\x7E]+$/.test(l), 'uma linha ASCII: ' + JSON.stringify(l));
  }
  assert.match(sem, /nenhum plano nesta sessao/);
  assert.match(sem, /o problema, o que fica fora e o criterio de pronto/);
  assert.match(ab, /docs\/plano\.md, tem caixa aberta: "a proxima caixa"/);
  assert.match(fe, /p\.md, tem todas as caixas marcadas/);
  for (const v of [null, undefined, {}, { estagio: 'outro' }, 'aberto']) assert.strictEqual(plano.linhaDoEstagio(v), '', String(v));
});

// #62 (D1030): o plano-ativo.json pode chegar num clone. Caminho de rede escrito nele nunca se abre: so o
// stat ja manda a credencial do Windows ao servidor. O que vale e o valor do arquivo, nao a pasta do projeto.
test('#62: caminho de rede no plano-ativo.json nao vira plano ativo, e o --abrir nao o grava', () => {
  for (const hostil of ['//servidor-hostil/compart/plano.md', '\\\\servidor-hostil\\compart\\plano.md',
    '  //servidor-hostil/compart/plano.md', '\\\\?\\UNC\\servidor-hostil\\compart\\plano.md', '//./pipe/x']) {
    const dir = tmp({});
    try {
      fs.mkdirSync(path.dirname(path.join(dir, plano.ATIVO)), { recursive: true });
      fs.writeFileSync(path.join(dir, plano.ATIVO), JSON.stringify({ arquivo: hostil, sessionId: 's1', tarefa: null }));
      assert.strictEqual(plano.lerAtivo(dir), null, 'leu o caminho de rede: ' + hostil);
      assert.strictEqual(plano.caminhoDeRede(hostil), true, hostil);
      assert.throws(() => plano.abrir(dir, hostil, 's1'), /caminho de rede/, 'o --abrir gravou: ' + hostil);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
  // controle: o relativo e o absoluto local seguem valendo
  const dir = tmp({ 'docs/plano.md': PLANO });
  try {
    plano.abrir(dir, 'docs/plano.md', 's1');
    assert.strictEqual(plano.lerAtivo(dir).arquivo, 'docs/plano.md');
    const abs = path.join(dir, 'docs', 'plano.md');
    plano.abrir(dir, abs, 's1');
    assert.strictEqual(plano.lerAtivo(dir).arquivo, abs.replace(/\\/g, '/'));
    for (const local of ['docs/plano.md', abs, 'C:/x/plano.md', '/tmp/plano.md', './a//b.md']) {
      assert.strictEqual(plano.caminhoDeRede(local), false, local);
    }
    // o disco desta maquina pelo prefixo longo nao e rede
    for (const longo of ['\\\\?\\C:\\x\\plano.md', '//?/d:/x/plano.md']) assert.strictEqual(plano.caminhoDeRede(longo), false, longo);
    // o projeto que mora na rede abre o plano de dentro dele pelo caminho inteiro; o de fora dele segue rede
    const naRede = '//srv/compart/projeto';
    assert.strictEqual(plano.caminhoDeRede('//srv/compart/projeto/docs/plano.md', naRede), false, 'o plano de dentro do projeto de rede');
    for (const fora of ['//srv/compart/projeto2/plano.md', '//srv/compart/projeto/../outro/plano.md',
      '//outro/compart/projeto/plano.md', '//?/UNC/srv/compart/projeto/plano.md']) {
      assert.strictEqual(plano.caminhoDeRede(fora, naRede), true, fora);
    }
    assert.strictEqual(plano.caminhoDeRede('//srv/compart/projeto/plano.md', dir), true, 'o projeto local nao libera a rede');
    // o valor que nao e texto vira texto em quem le: a lista com o caminho de rede dentro tambem nao se abre
    fs.writeFileSync(path.join(dir, plano.ATIVO), JSON.stringify({ arquivo: ['//servidor-hostil/compart/plano.md'], sessionId: 's1' }));
    assert.strictEqual(plano.lerAtivo(dir), null, 'leu a lista com o caminho de rede');
    if (process.platform === 'win32') {
      assert.strictEqual(plano.caminhoDeRede('\\\\SRV\\compart\\Projeto\\plano.md', '\\\\srv\\compart\\projeto'), false, 'barra invertida e caixa');
      const longo = '\\\\?\\' + abs;
      plano.abrir(dir, longo, 's1');
      assert.strictEqual(plano.lerAtivo(dir).arquivo, longo.replace(/\\/g, '/'), 'o prefixo longo do disco local');
      // \\.\C:\... e esta maquina, e comeca com duas barras: faz as vezes do projeto que mora na rede, sem falar com rede nenhuma
      const disp = '\\\\.\\' + dir;
      plano.abrir(disp, disp + '\\docs\\plano.md', 's1');
      assert.strictEqual(plano.lerAtivo(disp).arquivo, (disp + '\\docs\\plano.md').replace(/\\/g, '/'), 'o plano de dentro do projeto');
      assert.throws(() => plano.abrir(dir, disp + '\\docs\\plano.md', 's1'), /caminho de rede/, 'de fora do projeto segue recusado');
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
