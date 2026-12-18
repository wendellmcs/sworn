'use strict';

// R2 (D942, radar top 5): o aviso do commit. As iscas (.skip, .only, a diretiva de supressao, a assercao) vem
// concatenadas, para este arquivo nao disparar o proprio aviso quando entrar num commit.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const comum = require('./lib/comum.js');
const aviso = require('../scripts/lib/aviso-commit.js');

const SO = 'it.' + 'only(';
const PULA = 'describe.' + 'skip(';
const ESLINT = '// eslint-' + 'disable-next-line no-unused-vars';
const TSIG = '// @ts-' + 'ignore';
const AFIRMA = 'assert.' + 'strictEqual(a, 1);';

/** Um diff unificado de um arquivo, -U0: `velhas` saem a partir da linha `ini`, `novas` entram no mesmo lugar. */
function diffDe(arquivo, ini, velhas, novas) {
  const cab = ['diff --git a/' + arquivo + ' b/' + arquivo, '--- a/' + arquivo, '+++ b/' + arquivo,
    '@@ -' + ini + ',' + velhas.length + ' +' + ini + ',' + novas.length + ' @@'];
  return cab.concat(velhas.map((l) => '-' + l), novas.map((l) => '+' + l)).join('\n') + '\n';
}

test('aviso do commit: o teste isolado e o pulado no arquivo de teste, com arquivo e linha', () => {
  const a = aviso.achar({ diffs: [diffDe('test/x.test.js', 10, [], ['  ' + SO + "'a', () => {});", 'ok();', PULA + "'b', () => {});"])], novos: [] });
  assert.deepStrictEqual(a.pulados, [{ arquivo: 'test/x.test.js', linha: 10 }, { arquivo: 'test/x.test.js', linha: 12 }]);
  assert.deepStrictEqual(a.supressoes, []);
  assert.deepStrictEqual(a.assercoes, []);
});

test('aviso do commit: tirar o .only ou a supressao nao avisa (so a linha acrescentada conta)', () => {
  const a = aviso.achar({ diffs: [diffDe('test/x.test.js', 4, [SO + "'a', f);", ESLINT], ["it('a', f);"])], novos: [] });
  assert.deepStrictEqual(a.pulados, []);
  assert.deepStrictEqual(a.supressoes, []);
});

test('segredo do commit (linhasDoDiff, que o aviso le): a linha removida sai com o numero do arquivo velho', () => {
  const d = ['diff --git a/test/x.test.js b/test/x.test.js', '--- a/test/x.test.js', '+++ b/test/x.test.js',
    '@@ -5,2 +7,1 @@', '-um', '-dois', '+tres'].join('\n') + '\n';
  const l = require('../scripts/lib/segredo-commit.js').linhasDoDiff(d, { removidas: true });
  assert.deepStrictEqual(l, [
    { arquivo: 'test/x.test.js', linha: 5, texto: 'um', removida: true },
    { arquivo: 'test/x.test.js', linha: 6, texto: 'dois', removida: true },
    { arquivo: 'test/x.test.js', linha: 7, texto: 'tres' }
  ]);
});

test('aviso do commit: o .skip fora de arquivo de teste nao e teste pulado', () => {
  const a = aviso.achar({ diffs: [diffDe('src/lista.js', 3, [], ['x.' + 'skip(1);', SO])], novos: [] });
  assert.deepStrictEqual(a.pulados, []);
});

test('aviso do commit: as formas de pular por linguagem, e o que se parece e nao pula', () => {
  const pula = ["test('a', { sk" + 'ip: true }, () => {});', "test('a', { to" + "do: 'depois' });", 'xi' + "t('a', f);",
    'fi' + "t('a', f);", 't.sk' + 'ip();', '@pytest.mark.sk' + 'ip(reason="x")', '@unittest.sk' + 'ip("x")',
    't.Sk' + 'ip("x")', '#[ig' + 'nore]', '@Dis' + 'abled', "test.on" + "ly('a', f);", "test('a', { on" + 'ly: true }, f);'];
  for (const l of pula) assert.ok(aviso.ehPulado(l), 'nao viu: ' + l);
  // a opcao sem a chamada do teste na linha e dado de fixture, nao pulo
  const nao = ['const skipped = 1;', "test('a', { sk" + 'ip: false }, f);', 'items.only = 2;', 'suite.skipped();',
    "it('skips the empty one', f);", "const item = { to" + "do: 'comprar pao' };", '{ sk' + 'ip: true, nome: 1 }'];
  for (const l of nao) assert.ok(!aviso.ehPulado(l), 'falso positivo: ' + l);
});

test('aviso do commit: o pulo ou a supressao que so mudou de lugar ou de recuo nao e novo', () => {
  const recuo = diffDe('src/a.js', 3, [ESLINT], ['    ' + ESLINT]) + diffDe('test/x.test.js', 8, [PULA + "'b', f);"], ['  ' + PULA + "'b', f);"]);
  const a = aviso.achar({ diffs: [recuo], novos: [] });
  assert.deepStrictEqual(a.supressoes, []);
  assert.deepStrictEqual(a.pulados, []);
  // a que sai de um arquivo e entra noutro e nova no outro; duas entram, uma saiu: so uma e nova
  const outro = diffDe('src/a.js', 3, [ESLINT], []) + diffDe('src/b.js', 1, [], [ESLINT]) + diffDe('src/c.js', 2, [ESLINT], [ESLINT, ESLINT]);
  assert.deepStrictEqual(aviso.achar({ diffs: [outro], novos: [] }).supressoes, [{ arquivo: 'src/b.js', linha: 1 }, { arquivo: 'src/c.js', linha: 3 }]);
});

test('aviso do commit: a entrada torta nao lanca nem apaga os outros achados', () => {
  const d = diffDe('test/x.test.js', 3, [], [SO + "'a', f);"]);
  const a = aviso.achar({ diffs: [d], novos: [null, { arquivo: 'test/y.test.js' }, { arquivo: 'test/z.test.js', texto: 5 }] });
  assert.deepStrictEqual(a.pulados, [{ arquivo: 'test/x.test.js', linha: 3 }]);
  // o levantamento torto inteiro tambem nao lanca
  for (const torto of [undefined, null, {}, { diffs: 'x', novos: 'y' }, { diffs: [42, {}, null], novos: [5, { texto: 'a' }] }]) {
    assert.deepStrictEqual(aviso.achar(torto), { pulados: [], supressoes: [], assercoes: [], assercoesAMenos: 0 });
  }
  assert.strictEqual(aviso.texto(null), null);
  // o item torto da lista sai do texto sem apagar o bom
  assert.strictEqual(aviso.texto({ pulados: [null, 5, { arquivo: 3, linha: 1 }, { arquivo: 'a.js' }],
    assercoes: [{ arquivo: 'test/c.test.js' }] }), null);
  const t = aviso.texto({ pulados: [null, { arquivo: 'test/b.test.js' }, { arquivo: 'test/a.test.js', linha: 2 }],
    assercoes: [{}, 'x', { arquivo: 'test/c.test.js', menos: '2' }] });
  assert.match(t, /test\/a\.test\.js:2/);
  assert.ok(!/undefined/.test(t), 'citou o item torto: ' + t);
  assert.strictEqual(aviso.texto({ pulados: [] }), null);
  assert.match(aviso.texto({ supressoes: [{ arquivo: 'src/a.js', linha: 2 }] }), /src\/a\.js:2/);
});

test('aviso do commit: a linha patologica nao trava o gancho (sem volta atras quadratica)', () => {
  const longas = ['#'.repeat(100000), '/'.repeat(100000), ' '.repeat(100000), '-'.repeat(100000), '*'.repeat(100000),
    '/*'.repeat(50000), 'assert '.repeat(20000), 't '.repeat(50000), 'a'.repeat(100000), '# '.repeat(50000), 'skip: '.repeat(20000)];
  const d = diffDe('test/x.test.js', 1, longas, longas.map((l) => l + 'x'));
  // o teto e largo de proposito (a maquina carregada nao reprova): a volta atras quadratica nessas linhas leva minutos
  const ini = process.cpuUsage();
  aviso.achar({ diffs: [d], novos: [{ arquivo: 'src/n.py', texto: longas.join('\n') }] });
  const ms = comum.cpuDesde(ini);
  assert.ok(ms < 5000, 'levou ' + ms + ' ms');
});

test('aviso do commit: a supressao nova so fora dos arquivos de texto', () => {
  const d = diffDe('src/a.js', 1, [], [ESLINT, 'const x = 1;']) + diffDe('src/b.ts', 4, [], [TSIG]) +
    diffDe('README.md', 2, [], [ESLINT]) + diffDe('notas.txt', 2, [], [TSIG]);
  const a = aviso.achar({ diffs: [d], novos: [] });
  assert.deepStrictEqual(a.supressoes, [{ arquivo: 'src/a.js', linha: 1 }, { arquivo: 'src/b.ts', linha: 4 }]);
});

test('aviso do commit: as diretivas de supressao por linguagem, e a mencao sem comentario que nao conta', () => {
  const sim = ['x = 1  # no' + 'qa: E501', 'y = f()  # type: ' + 'ignore', '# pylint: ' + 'disable=C0103',
    'x := f() //no' + 'lint', 'int a; // NO' + 'SONAR', '/* istanbul ' + 'ignore next */', '/* c8 ' + 'ignore next */',
    'a = 1 # rubocop:' + 'disable Style/X', 'eval(x)  # no' + 'sec', '// biome-' + 'ignore lint: x', '// deno-lint-' + 'ignore',
    '# shellcheck ' + 'disable=SC2086', '#[al' + 'low(dead_code)]', '@Suppress' + 'Warnings("unchecked")',
    '/** @ts-' + 'expect-error */', '// @ts-' + 'nocheck', '-- no' + 'qa'];
  for (const l of sim) assert.ok(aviso.SUPRESSAO.some((re) => re.test(l)), 'nao viu: ' + l);
  const nao = ["const msg = 'use eslint-" + "disable com cuidado';", 'regra(/noqa/);', 'const sonar = 1;'];
  for (const l of nao) assert.ok(!aviso.SUPRESSAO.some((re) => re.test(l)), 'falso positivo: ' + l);
});

test('aviso do commit: assercoes a menos no teste, e a que so muda de arquivo nao conta', () => {
  const tirou = diffDe('test/a.test.js', 5, [AFIRMA, AFIRMA, 'f();'], ['f();']);
  const a = aviso.achar({ diffs: [tirou], novos: [] });
  assert.deepStrictEqual(a.assercoes, [{ arquivo: 'test/a.test.js', menos: 2 }]);
  assert.strictEqual(a.assercoesAMenos, 2);
  // a mesma assercao sai de um teste e entra noutro, no mesmo commit: saldo zero, sem aviso
  const moveu = tirou + diffDe('test/b.test.js', 1, [], [AFIRMA, AFIRMA]);
  assert.deepStrictEqual(aviso.achar({ diffs: [moveu], novos: [] }).assercoes, []);
  // moveu so uma das duas: a soma da 1 a menos, e so o arquivo que perdeu sai no aviso
  const meio = tirou + diffDe('test/b.test.js', 1, [], [AFIRMA]);
  const m = aviso.achar({ diffs: [meio], novos: [] });
  assert.deepStrictEqual(m.assercoes, [{ arquivo: 'test/a.test.js', menos: 2 }]);
  // o aviso diz o saldo do commit (1), alem da perda do arquivo (2)
  assert.strictEqual(m.assercoesAMenos, 1);
  assert.match(aviso.texto(m), /1 a menos no saldo do commit/);
  // trocar a assercao por outra (uma sai, uma entra) tambem nao
  const trocou = diffDe('test/a.test.js', 5, [AFIRMA], ['expe' + 'ct(a).toBe(1);']);
  assert.deepStrictEqual(aviso.achar({ diffs: [trocou], novos: [] }).assercoes, []);
  // fora de arquivo de teste a assercao nao entra na conta
  assert.deepStrictEqual(aviso.achar({ diffs: [diffDe('src/a.js', 5, [AFIRMA], [])], novos: [] }).assercoes, []);
});

test('aviso do commit: as formas de assercao por linguagem', () => {
  const sim = ['assert.ok(x);', 'assert(x);', 'assert x == 1', 'expe' + 'ct(x).toBe(1);', 'self.assertEqual(a, b)',
    't.is(a, b);', 't.deepEqual(a, b);', 'require.NoError(t, err)', 'assert.Equal(t, a, b)', 'assert_eq!(a, b);',
    'x.should.equal(1);'];
  for (const l of sim) assert.ok(aviso.ASSERCAO.test(l), 'nao viu: ' + l);
  for (const l of ['const asserted = 1;', 'assertion = f()', 'expected = 2', 'reassert(x)', "import assert from 'node:assert';",
    '// assert the cache is warm']) {
    assert.ok(!aviso.ASSERCAO.test(l), 'falso positivo: ' + l);
  }
});

test('aviso do commit: o mesmo trecho no staged e no disco conta uma vez, e o arquivo novo conta linha a linha', () => {
  const d = diffDe('test/x.test.js', 3, [], [SO + "'a', f);"]);
  const a = aviso.achar({ diffs: [d, d, null], novos: [{ arquivo: 'test/novo.test.js', texto: 'um\r\n' + PULA + "'b', f);\r\n" }] });
  assert.deepStrictEqual(a.pulados, [{ arquivo: 'test/x.test.js', linha: 3 }, { arquivo: 'test/novo.test.js', linha: 2 }]);
});

test('aviso do commit: o texto cita arquivo e linha, corta em 6, e sem achado nao ha aviso', () => {
  assert.strictEqual(aviso.texto({ pulados: [], supressoes: [], assercoes: [] }), null);
  const muitos = [];
  for (let i = 1; i <= 8; i++) muitos.push({ arquivo: 'test/x.test.js', linha: i });
  const t = aviso.texto({ pulados: muitos, supressoes: [{ arquivo: 'src/a.js', linha: 9 }], assercoes: [{ arquivo: 'test/a.test.js', menos: 2 }] });
  assert.match(t, /o commit segue/);
  assert.match(t, /test\/x\.test\.js:6/);
  for (const alem of ['test/x.test.js:7', 'test/x.test.js:8']) assert.ok(t.indexOf(alem) === -1, 'citou alem do teto: ' + alem);
  assert.match(t, /resposta final/);
  assert.match(t, /\(e mais 2\)/);
  assert.match(t, /src\/a\.js:9/);
  assert.match(t, /test\/a\.test\.js: 2 a menos/);
  assert.match(t, /"avisoNoCommit": false/);
  assert.ok(/^[\x00-\x7F]*$/.test(t), 'o aviso tem de ser ASCII (D532)');
});

test('aviso do commit: a linha so de comentario nao pula nem afirma', () => {
  const coment = ['// antes: ' + SO + "'a', f);", '  /* ' + PULA + "'b', f); */", ' * @Dis' + 'abled', '# @pytest.mark.sk' + 'ip',
    "  // nao use { sk" + "ip: true } em test('a')"];
  for (const l of coment) assert.ok(!aviso.ehPulado(l), 'falso positivo: ' + l);
  // o atributo do Rust comeca com # e nao e comentario
  assert.ok(aviso.ehPulado('#[ig' + 'nore]'));
  // apagar o comentario que cita uma assercao nao e assercao a menos
  const d = diffDe('test/a.test.js', 5, ['// antes: expe' + 'ct(x).toBe(1);', '  * assert.' + 'ok(y)', '# assert.' + 'ok(z)'], []);
  assert.deepStrictEqual(aviso.achar({ diffs: [d], novos: [] }).assercoes, []);
  assert.ok(aviso.ehAssercao(AFIRMA));
  assert.ok(!aviso.ehAssercao('// ' + AFIRMA));
});

test('aviso do commit: o .test( da RegExp nao e chamada de teste', () => {
  assert.ok(!aviso.ehPulado("rows.push(/a/.te" + "st(s) ? { to" + "do: 'comprar pao' } : null);"));
  assert.ok(!aviso.ehPulado("if (re.te" + "st(x)) cfg = { sk" + "ip: true };"));
  assert.ok(aviso.ehPulado("te" + "st('a', { sk" + "ip: true }, f);"));
});

test('aviso do commit: o caminho com espaco e acento (o TAB do git no cabecalho) sai inteiro, e o texto em ASCII', () => {
  const arq = 'test/caf\u00e9 x.test.js';
  const d = ['diff --git a/' + arq + ' b/' + arq, '--- a/' + arq + '\t', '+++ b/' + arq + '\t', '@@ -1,0 +2 @@', '+' + SO + "'a', f);"].join('\n') + '\n';
  const a = aviso.achar({ diffs: [d], novos: [] });
  assert.deepStrictEqual(a.pulados, [{ arquivo: arq, linha: 2 }]);
  const t = aviso.texto(a);
  assert.ok(/^[\x00-\x7F]*$/.test(t), 'o aviso tem de ser ASCII (D532)');
  assert.match(t, /x\.test\.js:2/);
});

test('aviso do commit: o levantamento que lanca nao avisa nem quebra', () => {
  const segredo = require('../scripts/lib/segredo-commit.js');
  const orig = segredo.oQueOCommitLeva;
  segredo.oQueOCommitLeva = () => { throw new Error('git sumiu'); };
  try { assert.strictEqual(aviso.aviso('git commit -m x', 'Bash', process.cwd()), null); }
  finally { segredo.oQueOCommitLeva = orig; }
});

test('segredo do commit: o levantamento unico relanca ate o erro falso (throw undefined), nas duas chamadas', () => {
  const segredo = require('../scripts/lib/segredo-commit.js');
  const orig = segredo.oQueOCommitLeva;
  let vezes = 0;
  segredo.oQueOCommitLeva = () => { vezes++; throw undefined; };
  try {
    const levar = segredo.levantamentoUnico('git commit -m x', 'Bash', process.cwd());
    for (let i = 0; i < 2; i++) {
      let lancou = false;
      try { levar(); } catch (e) { lancou = true; }
      assert.ok(lancou, 'a chamada ' + (i + 1) + ' engoliu o erro');
    }
    assert.strictEqual(vezes, 1);
  } finally { segredo.oQueOCommitLeva = orig; }
});

test('aviso do commit: um levantamento so serve ao segredo e ao aviso (um orcamento de git, nao dois)', () => {
  const segredo = require('../scripts/lib/segredo-commit.js');
  const orig = segredo.oQueOCommitLeva;
  let vezes = 0;
  segredo.oQueOCommitLeva = () => { vezes++; return { diffs: [diffDe('test/x.test.js', 3, [], [SO + "'a', f);"])], novos: [] }; };
  try {
    const levar = segredo.levantamentoUnico('git commit -m x', 'Bash', process.cwd());
    assert.strictEqual(segredo.motivo('git commit -m x', 'Bash', process.cwd(), levar), null);
    assert.match(aviso.aviso('git commit -m x', 'Bash', process.cwd(), levar), /test\/x\.test\.js:3/);
    assert.strictEqual(vezes, 1, 'o segundo uso tem de reusar o primeiro levantamento');
    // o que lancou tambem se guarda: o aviso nao roda o git de novo depois da falha do segredo
    let falhas = 0;
    segredo.oQueOCommitLeva = () => { falhas++; throw new Error('git sumiu'); };
    const quebrado = segredo.levantamentoUnico('git commit -m x', 'Bash', process.cwd());
    assert.strictEqual(segredo.motivo('git commit -m x', 'Bash', process.cwd(), quebrado), null);
    assert.strictEqual(aviso.aviso('git commit -m x', 'Bash', process.cwd(), quebrado), null);
    assert.strictEqual(falhas, 1);
  } finally { segredo.oQueOCommitLeva = orig; }
  // o portao cria um levantamento so e o da aos dois
  const fonte = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'portao-commit.js'), 'utf8');
  assert.strictEqual(fonte.split('levantamentoUnico(').length - 1, 1, 'um levantamento por gancho');
  // a chamada (depois do `=`), nao a definicao da funcao, que tambem tem `levar` nos parametros
  for (const chamada of [/= portaoDoCommit\(e, comando, cwd, raiz, projeto, levar\)/, /\.motivo\(comando, e\.tool_name, cwd, levar\)/,
    /= avisoDoCommit\(comando, cwd, projeto, ferramenta, levar\)/, /\.aviso\(comando, ferramenta, cwd, levar\)/]) {
    assert.match(fonte, chamada);
  }
});

// ── pelo portao do commit, num repositorio de verdade ───────────────────

function repo(projeto) {
  const dir = comum.temporaria('sworn-aviso-');
  const arquivos = { 'test/x.test.js': "test('a', () => {\n  " + AFIRMA + '\n  ' + AFIRMA + '\n});\n', 'src/a.js': 'um\n' };
  arquivos['.claude/sworn/projeto.json'] = projeto === undefined ? '{}' : projeto;
  return comum.repo(dir, arquivos);
}

function commitar(dir, comando, gancho) {
  const tmp = comum.temporaria('sworn-aviso-tmp-');
  const r = comum.ganchoComoProcesso(path.join('scripts', gancho || 'portao-commit.js'),
    { session_id: 'c1', cwd: dir, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: comando } },
    { cwd: dir, env: comum.ambiente({ SWORN_TMP: tmp }) });
  assert.strictEqual(r.status, 0, 'o portao quebrou: ' + r.stderr);
  const json = r.stdout.trim() ? JSON.parse(r.stdout) : null;
  const h = (json && json.hookSpecificOutput) || {};
  return { negou: h.permissionDecision === 'deny', contexto: h.additionalContext || '' };
}

function gravar(dir, rel, conteudo) {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), conteudo);
}

test('aviso do commit: o portao deixa o commit passar e avisa no contexto, pelo portao-shell tambem', () => {
  const dir = repo();
  gravar(dir, 'test/x.test.js', SO + "'a', () => {\n  ok();\n});\n");
  gravar(dir, 'src/a.js', 'um\n' + ESLINT + '\n');
  comum.git(dir, ['add', '-A']);
  for (const gancho of ['portao-commit.js', 'portao-shell.js']) {
    const r = commitar(dir, 'git commit -m x', gancho);
    assert.ok(!r.negou, gancho + ': o aviso nao pode negar o commit');
    assert.match(r.contexto, /test\/x\.test\.js:1/, gancho);
    assert.match(r.contexto, /src\/a\.js:2/, gancho);
    assert.match(r.contexto, /test\/x\.test\.js: 2 a menos/, gancho);
  }
});

test('aviso do commit: com git add no comando, le o disco e o arquivo novo', () => {
  const dir = repo();
  gravar(dir, 'test/novo.test.js', PULA + "'b', () => {});\n");
  const r = commitar(dir, 'git add . && git commit -m x');
  assert.ok(!r.negou);
  assert.match(r.contexto, /test\/novo\.test\.js:1/);
  // sem o add, o nao rastreado nao entra no commit e nao avisa
  assert.strictEqual(commitar(dir, 'git commit -m x').contexto, '');
});

test('aviso do commit: avisoNoCommit false e portaoCommit false desligam; o commit limpo nao avisa', () => {
  for (const p of ['{"avisoNoCommit": false}', '{"portaoCommit": false}']) {
    const dir = repo(p);
    gravar(dir, 'test/x.test.js', SO + "'a', f);\n");
    comum.git(dir, ['add', '-A']);
    assert.strictEqual(commitar(dir, 'git commit -m x').contexto, '', p);
  }
  const limpo = repo();
  gravar(limpo, 'src/a.js', 'um\ndois\n');
  comum.git(limpo, ['add', '-A']);
  assert.strictEqual(commitar(limpo, 'git commit -m x').contexto, '');
});

test('aviso do commit: a chave esta declarada e documentada', () => {
  const raiz = path.join(__dirname, '..');
  assert.ok(require('../scripts/lib/projeto.js').CHAVES_LIGA_DESLIGA.indexOf('avisoNoCommit') !== -1);
  assert.ok(fs.readFileSync(path.join(raiz, 'GUIA.md'), 'utf8').includes('| `avisoNoCommit` |'), 'o GUIA documenta a chave');
});
