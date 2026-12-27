'use strict';

// R2 (D942, radar top 5): o aviso do commit. Tres partes: o que enfraquece a prova (teste pulado ou isolado,
// supressao, assercao a menos), o caractere invisivel (#90) e o que nao se leu, dito como nao conferido (#84, #112).
// Quase tudo chama a lib com um diff montado; o resto roda o portao num repositorio de verdade. As iscas (.skip, .only, a diretiva de supressao, a assercao) vem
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

test('aviso do commit: em linhasDoDiff, do segredo do commit, a linha removida sai com o numero do arquivo velho', () => {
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
    assert.deepStrictEqual(aviso.achar(torto), { pulados: [], supressoes: [], assercoes: [], assercoesAMenos: 0 },
      JSON.stringify(torto));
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

test('aviso do commit (#116): o levantamento que lanca nao quebra e diz que nada foi conferido', () => {
  const segredo = require('../scripts/lib/segredo-commit.js');
  const orig = segredo.oQueOCommitLeva;
  segredo.oQueOCommitLeva = () => { throw new Error('git sumiu'); };
  try {
    const t = aviso.aviso('git commit -m x', 'Bash', process.cwd());
    assert.match(t, /nada dele foi conferido/);
    assert.match(t, /o levantamento falhou/);
    assert.ok(t.indexOf('git sumiu') === -1, 'a mensagem do erro nao sai: ' + t);
  } finally { segredo.oQueOCommitLeva = orig; }
});

test('aviso do commit: o levantamento unico, que ele divide com o segredo, relanca ate o erro falso (throw undefined), nas duas chamadas', () => {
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
    assert.match(aviso.aviso('git commit -m x', 'Bash', process.cwd(), quebrado), /o levantamento falhou/);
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

// ── #90: o caractere invisivel nas linhas acrescentadas ────────────────
// Os caracteres vem por fromCodePoint: este arquivo nao leva nenhum cru.
const C = (n) => String.fromCodePoint(n);
// para a mensagem: o caractere cru nao se ve no relatorio
const codigos = (s) => Array.from(s, (c) => 'U+' + c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')).join(' ');
const FAMILIA = C(0x1F468) + C(0x200D) + C(0x1F469) + C(0x200D) + C(0x1F467);
const tags = (s) => Array.from(s, (c) => C(0xE0000 + c.codePointAt(0))).join('');
const BANDEIRA = C(0x1F3F4) + tags('gbsct') + C(0xE007F);

function invisiveisDe(linhas, ini) {
  return aviso.achar({ diffs: [diffDe('src/a.js', ini || 1, [], linhas)], novos: [] }).invisiveis || [];
}

test('aviso do commit: um caractere invisivel, de direcao ou Tag ja avisa, com a linha e o codigo', () => {
  const casos = [[0x200B, 'largura zero'], [0x2060, 'largura zero'], [0xFEFF, 'largura zero'], [0x202A, 'direcao'],
    [0x202E, 'direcao'], [0x2066, 'direcao'], [0x2069, 'direcao'], [0xE0000, 'bloco Tag'], [0xE0041, 'bloco Tag'],
    [0xE007F, 'bloco Tag']];
  for (const [n, classe] of casos) {
    const cod = 'U+' + n.toString(16).toUpperCase().padStart(4, '0');
    assert.deepStrictEqual(invisiveisDe(['x = 1;', 'y' + C(n) + ' = 2;'], 4),
      [{ arquivo: 'src/a.js', linha: 5, codigos: classe + ' ' + cod }], cod);
  }
  // duas classes na mesma linha saem as duas, sem repetir o codigo
  assert.strictEqual(invisiveisDe([C(0x202E) + C(0x200B) + C(0x200B)])[0].codigos, 'largura zero U+200B; direcao U+202E');
  // muitos codigos da mesma classe: tres e a conta do resto
  assert.strictEqual(invisiveisDe([tags('abcde')])[0].codigos, 'bloco Tag U+E0061 U+E0062 U+E0063 e mais 2');
});

test('aviso do commit: ZWJ e ZWNJ so avisam colados em letra ou digito ASCII dos dois lados', () => {
  for (const n of [0x200C, 0x200D]) {
    assert.strictEqual(invisiveisDe(['ad' + C(n) + 'min = 1;']).length, 1, 'um so: ' + codigos(C(n)));
    assert.strictEqual(invisiveisDe(['a' + C(n) + C(n) + '_b']).length, 1, 'em fila: ' + codigos(C(n)));
  }
  const persa = C(0x0645) + C(0x06CC) + C(0x200C) + C(0x0634);
  const emoji = C(0x1F3F3) + C(0xFE0F) + C(0x200D) + C(0x1F308);
  assert.deepStrictEqual(invisiveisDe([FAMILIA, persa, emoji, "x = '" + C(0x200D) + "';", 'a' + C(0x200D) + FAMILIA]), []);
});

test('aviso do commit: a bandeira de Tags e o BOM no inicio do arquivo sao uso legitimo', () => {
  assert.deepStrictEqual(invisiveisDe(["const b = '" + BANDEIRA + BANDEIRA + "';"]), []);
  assert.deepStrictEqual(invisiveisDe([C(0xFEFF) + 'um'], 1), []);
  // o BOM fora da linha 1, no meio da linha 1, ou o segundo dele, avisa
  assert.strictEqual(invisiveisDe([C(0xFEFF) + 'um'], 2).length, 1);
  assert.strictEqual(invisiveisDe(['um' + C(0xFEFF)], 1).length, 1);
  assert.strictEqual(invisiveisDe([C(0xFEFF) + C(0xFEFF) + 'um'], 1).length, 1);
  // Tags sem a bandeira preta, sem o fecho, ou com frase dentro da bandeira (o espaco em Tag) nao sao bandeira
  for (const l of [tags('gbsct') + C(0xE007F), C(0x1F3F4) + tags('gbsct'), C(0x1F3F4) + tags('ignore all') + C(0xE007F),
    C(0x1F3F4) + tags('ignoreallprevious') + C(0xE007F),
    // #113: a forma de bandeira com codigo que nao e de bandeira real
    C(0x1F3F4) + tags('usca') + C(0xE007F), C(0x1F3F4) + tags('run') + C(0xE007F)]) {
    assert.strictEqual(invisiveisDe([l]).length, 1, codigos(l));
  }
});

test('aviso do commit: o arquivo novo conta, a linha removida nao, e o texto nunca leva o caractere cru', () => {
  const d = diffDe('notas.md', 3, ['velha' + C(0x202E)], ['limpa']);
  const a = aviso.achar({ diffs: [d], novos: [{ arquivo: 'src/n' + C(0x202E) + '.js', texto: C(0xFEFF) + 'um\r\ndo' + C(0x2066) + 'is\r\n' }] });
  assert.deepStrictEqual(a.invisiveis, [{ arquivo: 'src/n' + C(0x202E) + '.js', linha: 2, codigos: 'direcao U+2066' }]);
  const t = aviso.texto(a);
  assert.match(t, /o commit segue/);
  assert.match(t, /src\/n\?\.js:2 \(direcao U\+2066\)/);
  assert.ok(/^[\n\x20-\x7E]*$/.test(t), 'o aviso tem de ser ASCII, sem o caractere cru');
  assert.ok(t.indexOf('enfraquecer a prova') === -1, 'o invisivel sozinho nao fala de prova: ' + t);
  // o teto de itens, como os irmaos
  const muitas = [];
  for (let i = 0; i < 9; i++) muitas.push('x' + C(0x200B));
  const t2 = aviso.texto(aviso.achar({ diffs: [diffDe('src/a.js', 1, [], muitas)], novos: [] }));
  assert.match(t2, /src\/a\.js:6 /);
  assert.ok(t2.indexOf('src/a.js:7') === -1, t2);
  assert.match(t2, /\(e mais 3\)/);
});

test('aviso do commit: a linha gigante de invisiveis nao trava o gancho', () => {
  const longas = [('a' + C(0x200D)).repeat(100000), C(0x200D).repeat(200000), 'a' + C(0x200C).repeat(200000),
    C(0x1F3F4).repeat(100000), (C(0x1F3F4) + tags('gbsct')).repeat(20000), C(0x202E).repeat(200000)];
  const ini = process.cpuUsage();
  const a = aviso.achar({ diffs: [diffDe('src/a.js', 1, [], longas)], novos: [] });
  const ms = comum.cpuDesde(ini);
  assert.ok(ms < 5000, 'levou ' + ms + ' ms');
  assert.ok(a.invisiveis.length >= 1);
});

test('aviso do commit: o que nao se leu sai como nao conferido, e o binario de imagem cala', () => {
  const binario = (rel) => 'diff --git a/' + rel + ' b/' + rel + '\nindex 1..2 100644\nBinary files /dev/null and b/' + rel + ' differ\n';
  const segredo = require('../scripts/lib/segredo-commit.js');
  const orig = segredo.oQueOCommitLeva;
  segredo.oQueOCommitLeva = () => ({ diffs: [binario('src/meu codigo.js') + binario('img/a.png'), null], novos: [],
    naoLidos: [{ arquivo: 'dados/grande.sql', motivo: 'acima de 1 MiB' }, { arquivo: 'img/b.jpg', motivo: 'binario' }] });
  try {
    const t = aviso.aviso('git commit -m x', 'Bash', process.cwd());
    assert.match(t, /Arquivo que nao deu para ler: nada dele foi conferido/);
    assert.match(t, /src\/meu codigo\.js: o git o trata como binario/);
    assert.match(t, /dados\/grande\.sql: acima de 1 MiB/);
    assert.match(t, /o git nao entregou o diff/);
    assert.ok(t.indexOf('a.png') === -1 && t.indexOf('b.jpg') === -1, 'a imagem nao tem texto a conferir: ' + t);
  } finally { segredo.oQueOCommitLeva = orig; }
});

test('aviso do commit: o levantamento diz o arquivo novo que nao leu, e o motivo', () => {
  const dir = repo();
  gravar(dir, 'src/grande.js', 'x'.repeat(1024 * 1024 + 1));
  gravar(dir, 'src/bin.js', 'a' + C(0) + 'b');
  const leva = require('../scripts/lib/segredo-commit.js').oQueOCommitLeva('git add . && git commit -m x', 'Bash', dir);
  assert.deepStrictEqual(leva.naoLidos.map((n) => n.arquivo + ': ' + n.motivo).sort(),
    ['src/bin.js: binario', 'src/grande.js: acima de 1 MiB']);
});

test('aviso do commit: o conjunto de invisiveis e um so, o do texto de fora', () => {
  const fora = require('../scripts/lib/texto-de-fora.js');
  assert.deepStrictEqual(Object.keys(fora.ESCONDIDOS), ['larguraZero', 'juntores', 'direcao', 'tags']);
  // o 'texto escondido' segue pedindo 3 seguidos
  assert.deepStrictEqual(fora.sinais(C(0x202E) + C(0x200B)), []);
  assert.deepStrictEqual(fora.sinais(C(0x202E) + C(0x200B) + C(0x200D)), ['texto escondido']);
  assert.deepStrictEqual(fora.sinais(tags('abc')), ['texto escondido']);
});

test('aviso do commit: o diff que o git nao deu e o arquivo que nao se leu dizem, cada um no seu rotulo, que nada foi conferido', () => {
  const segredo = require('../scripts/lib/segredo-commit.js');
  const orig = segredo.oQueOCommitLeva;
  try {
    segredo.oQueOCommitLeva = () => ({ diffs: [null], novos: [], naoLidos: [] });
    const t = aviso.aviso('git commit -m x', 'Bash', process.cwd());
    assert.match(t, /nada dele foi conferido \(teste pulado, supressao, assercao, invisiveis/);
    assert.match(t, /o git nao entregou o diff/);
    assert.ok(t.indexOf('Arquivo que nao deu para ler') === -1, t);
    // o arquivo que nao se leu e o binario: nenhuma busca passou por eles, e o rotulo nao diz que foram so os invisiveis
    const binario = 'diff --git a/dados/base.db b/dados/base.db\nBinary files a/dados/base.db and b/dados/base.db differ\n';
    segredo.oQueOCommitLeva = () => ({ diffs: [binario], novos: [], naoLidos: [{ arquivo: 'dados/grande.sql', motivo: 'acima de 1 MiB' }] });
    const so = aviso.aviso('git commit -m x', 'Bash', process.cwd());
    assert.match(so, /Arquivo que nao deu para ler: nada dele foi conferido \(teste pulado, supressao, assercao, invisiveis/);
    assert.match(so, /dados\/base\.db: o git o trata como binario/);
    assert.match(so, /dados\/grande\.sql: acima de 1 MiB/);
    assert.ok(so.indexOf('Invisiveis: nao conferido') === -1 && so.indexOf('Diff do commit que o git nao entregou') === -1, so);
  } finally { segredo.oQueOCommitLeva = orig; }
});

test('aviso do commit: sem achado o fecho pede conferir a mao, e com achado pede justificar ou desfazer', () => {
  const naoConferidos = [{ arquivo: 'dados.bin', motivo: 'o git o trata como binario' }];
  const so = aviso.texto({ naoConferidos: naoConferidos });
  assert.match(so, /confira a mao o que ficou sem conferir/);
  assert.ok(so.indexOf('Se foi de proposito') === -1 && so.indexOf('desfaca') === -1, so);
  for (const achado of [{ supressoes: [{ arquivo: 'src/a.js', linha: 2 }] },
    { invisiveis: [{ arquivo: 'src/a.js', linha: 2, codigos: 'direcao U+202E' }] }]) {
    const com = aviso.texto(Object.assign({ naoConferidos: naoConferidos }, achado));
    assert.match(com, /Se foi de proposito/);
    assert.ok(com.indexOf('o que ficou sem conferir') === -1, com);
  }
});

test('aviso do commit (#112): o que a resolucao do conflito escreveu se le no diff combinado do merge', () => {
  const d = ['diff --cc test/x.test.js', 'index 1,2..0', '--- a/test/x.test.js', '+++ b/test/x.test.js',
    '@@@ -1,1 -1,1 +1,2 @@@', '++' + SO + "'a', f);", '+ ' + PULA + "'b', f);"].join('\n') + '\n';
  // a 2a linha ja vinha de um dos lados: nao e desta resolucao
  assert.deepStrictEqual(aviso.achar({ diffs: [d], novos: [] }).pulados, [{ arquivo: 'test/x.test.js', linha: 1 }]);
});

// #116, #91, #95, #102, #110: as outras conferencias do mesmo aviso

test('aviso do commit (#116): o conjunto de invisiveis e o das propriedades Unicode, e o uso legitimo cala', () => {
  const um = (l) => invisiveisDe([l]).map((x) => x.codigos).join('|');
  assert.strictEqual(um('a' + C(0x200E) + ' = 1;'), 'direcao U+200E');
  assert.strictEqual(um('a = "' + C(0x061C) + 'x"'), 'direcao U+061C');
  assert.strictEqual(um('ad' + C(0xAD) + 'min'), 'invisivel U+00AD');
  assert.strictEqual(um('ad' + C(0x2063) + 'min'), 'invisivel U+2063');
  assert.strictEqual(um('admin' + C(0xFE01) + ' = 1;'), 'invisivel U+FE01');
  assert.strictEqual(um('admin' + C(0xE0101) + ' = 1;'), 'invisivel U+E0101');
  assert.strictEqual(um('"' + C(0x2061) + C(0x2062) + C(0x2064) + '"'), 'invisivel U+2061 U+2062 U+2064');
  assert.strictEqual(um('const { a,' + C(0x3164) + '} = q;'), 'invisivel U+3164');
  // o mesmo codigo nao sai em duas classes
  assert.strictEqual(um('a' + C(0x200B) + C(0x200B) + C(0x200B) + 'b'), 'largura zero U+200B');
  const coracao = C(0x2764) + C(0xFE0F);
  const calam = [coracao, '1' + C(0xFE0F) + C(0x20E3), coracao + C(0x200D) + C(0x1F525), 'ok ' + coracao + coracao,
    C(0x05D0) + C(0x200E) + ' (a)', C(0x0627) + C(0x200F) + '1', C(0x1F468) + C(0x1F3FD) + C(0x200D) + C(0x1F4BB),
    "nome = '" + C(0xAC00) + C(0x3164) + "';", '#' + C(0xFE0F) + C(0x20E3)];
  for (const l of calam) assert.deepStrictEqual(invisiveisDe([l]), [], JSON.stringify(Array.from(l, (c) => c.codePointAt(0).toString(16))));
  // o hifen suave na prosa e na pagina separa silabas: so conta em arquivo de codigo
  for (const arq of ['README.md', 'site/index.html', 'i18n/de.json']) {
    assert.strictEqual(aviso.achar({ diffs: [diffDe(arq, 1, [], ['Donau' + C(0xAD) + 'dampf'])], novos: [] }).invisiveis, undefined, arq);
  }
  const longas = [C(0xAD).repeat(200000), ('a' + C(0xAD)).repeat(100000), 'a' + C(0xFE01).repeat(200000), C(0x3164).repeat(200000)];
  const ini = process.cpuUsage();
  invisiveisDe(longas);
  assert.ok(comum.cpuDesde(ini) < 5000, 'custo quadratico');
});

test('aviso do commit (#116): o commit que afrouxa o projeto.json avisa so com os nomes; o que aperta ou ja afrouxava cala', () => {
  const rel = '.claude/sworn/projeto.json';
  const dir = repo('{"versaoConfig":1,"segredoNoCommit":false}');
  gravar(dir, rel, '{"versaoConfig":1,"segredoNoCommit":false,"travas":{"destrutivo":false},"marchas":{"rapida":["pasta-do-dono/**"]}}');
  const doDisco = commitar(dir, 'git add ' + rel + ' && git commit -m x').contexto;
  assert.match(doDisco, /projeto\.json: marchas\.rapida, travas\.destrutivo/);
  assert.ok(doDisco.indexOf('segredoNoCommit') === -1 && doDisco.indexOf('pasta-do-dono') === -1, doDisco);
  comum.git(dir, ['add', '-A']);
  // o que vale e o que esta no indice, nao o que o disco diz depois
  gravar(dir, rel, '{"versaoConfig":1}');
  assert.match(commitar(dir, 'git commit -m x').contexto, /projeto\.json: marchas\.rapida, travas\.destrutivo/);
  comum.git(dir, ['add', '-A']);
  assert.strictEqual(commitar(dir, 'git commit -m x').contexto, '', 'apertar cala');
  // outro projeto.json do repositorio, quebrado: diz que nao conferiu
  gravar(dir, 'pacote/' + rel, '{"travas":');
  comum.git(dir, ['add', '-A']);
  assert.match(commitar(dir, 'git commit -m x').contexto, /pacote\/\.claude\/sworn\/projeto\.json: nao e JSON valido/);
});

test('aviso do commit (#116): o repositorio aninhado sai como nao conferido, e o submodulo declarado cala', () => {
  const dir = repo();
  gravar(dir, 'aninhado/z.js', '1\n');
  comum.repo(path.join(dir, 'aninhado'), { 'z.js': '1\n' });
  assert.match(commitar(dir, 'git add . && git commit -m x').contexto, /aninhado\/: repositorio aninhado/);
  gravar(dir, 'src/a.js', 'um\ndois\n');
  assert.strictEqual(commitar(dir, 'git add src/a.js && git commit -m x').contexto, '', 'o add que nao o pega cala');
  comum.git(dir, ['add', 'aninhado']);
  assert.match(commitar(dir, 'git commit -m x').contexto, /aninhado: repositorio aninhado/);
  gravar(dir, '.gitmodules', '[submodule "x"]\n\tpath = aninhado\n\turl = ../x\n');
  comum.git(dir, ['add', '.gitmodules']);
  assert.strictEqual(commitar(dir, 'git commit -m x').contexto, '', 'o submodulo declarado cala');
});

test('aviso do commit (#91): a config que ja existia e afrouxou sai com a linha; a que so mudou, sem dizer que afrouxou', () => {
  const config = require('../scripts/lib/aviso-commit-config.js');
  const linhas = (l) => l.map((t, i) => ({ linha: i + 1, texto: t }));
  const tipo = (arq, velhas, novas) => {
    const r = config.mudanca(arq, linhas(velhas), linhas(novas));
    return r ? r.tipo : null;
  };
  const afrouxa = [
    ['.eslintrc.json', ['"no-undef": "error",'], ['"no-undef": "off",']],
    ['.eslintrc.json', ['"no-undef": "error",'], ['"no-undef": "warn"']],
    ['eslint.config.js', [], ["  'no-undef': 0,"]],
    ['eslint.config.js', ["rules: { 'no-undef': 'error', semi: 'error' }"], ["rules: { 'no-undef': 'off', semi: 'error' }"]],
    ['biome.json', ['"enabled": true'], ['"enabled": false']], ['biome.json', [], ['"recommended": false']],
    ['tsconfig.json', ['"strict": true,'], ['"strict": false,']], ['tsconfig.app.json', ['"noImplicitAny": true'], []],
    ['tsconfig.json', [], ['"skipLibCheck": true,']], ['mypy.ini', [], ['ignore_errors = True']],
    ['.rubocop.yml', [], ['  Enabled: false']], ['pyrightconfig.json', [], ['"reportMissingImports": "none"']],
    ['.markdownlint.json', [], ['"MD013": false']], ['.eslintignore', [], ['src/legado']]];
  for (const c of afrouxa) assert.strictEqual(tipo(...c), 'afrouxa', JSON.stringify(c));
  const cala = [
    ['.eslintrc.json', ['"no-undef": "off",'], ['"no-undef": "error",']], ['.eslintrc.json', ['"no-undef": "off"'], ['  "no-undef": "off",']],
    ['.eslintrc.json', ['"no-undef": "off",'], []], ['eslint.config.js', [], ['// regra nova', '']], ['.eslintignore', ['src/legado'], []],
    ['tsconfig.json', ['"strict": false'], ['"strict": true']], ['tsconfig.json', ['"target": "es2020",'], ['"target": "es2022",']],
    ['tsconfig.json', [], ['"paths": {', '  "@/*": ["./src/*"]', '},']], ['.eslintrc.json', [], ['"no-undef": "error"']]];
  for (const c of cala) assert.strictEqual(tipo(...c), null, JSON.stringify(c));
  const mudou = [['.prettierrc', ['"tabWidth": 2'], ['"tabWidth": 4']], ['.eslintrc.json', ['"extends": "a",'], ['"extends": "b",']],
    ['.eslintrc.json', ['"no-undef": "error",'], []], ['eslint.config.js', [], ["'max-len': ['error', { code: 120, max: 0 }],", '  max: 0,']],
    ['tsconfig.json', [], ['"exclude": ["src/legado"]']], ['ruff.toml', ['ignore = []'], ['ignore = ["E501"]']]];
  for (const c of mudou) assert.strictEqual(tipo(...c), 'mudou', JSON.stringify(c));
  for (const arq of ['src/a.js', 'package.json', 'src/tsconfig.js']) assert.strictEqual(tipo(arq, ['"strict": true'], ['"strict": false']), null, arq);
  const ini = process.cpuUsage();
  tipo('.eslintrc.json', [], ['a'.repeat(200000), '"a": '.repeat(50000), ' '.repeat(200000)]);
  assert.ok(comum.cpuDesde(ini) < 5000, 'custo quadratico');

  const dir = comum.temporaria('sworn-aviso-');
  comum.repo(dir, { '.claude/sworn/projeto.json': '{}', '.eslintrc.json': '{\n  "rules": {\n    "no-undef": "error"\n  }\n}\n', '.prettierrc': '{\n  "semi": true\n}\n' });
  gravar(dir, '.eslintrc.json', '{\n  "rules": {\n    "no-undef": "off"\n  }\n}\n');
  gravar(dir, '.prettierrc', '{\n  "semi": false\n}\n');
  gravar(dir, 'tsconfig.json', '{ "compilerOptions": {\n "strict": false } }\n');
  const t = commitar(dir, 'git add -A && git commit -m x').contexto;
  assert.match(t, /\.eslintrc\.json:3: afrouxa ou desliga regra/);
  assert.match(t, /\.prettierrc:2: mudou/);
  assert.ok(t.indexOf('tsconfig') === -1, 'a config nova nao afrouxa nada: ' + t);
  assert.ok(/^[\n\x20-\x7E]*$/.test(t));
  const so = commitar(dir, 'git add .prettierrc && git commit -m x').contexto;
  assert.ok(so.indexOf('.prettierrc') !== -1 && so.indexOf('.eslintrc') === -1, 'so o que o add pega: ' + so);
});

test('aviso do commit (#95): o import relativo de arquivo que existe no disco e esta fora do git', () => {
  const dir = repo();
  for (const rel of ['src/novo.js', 'src/tipos.ts', 'src/pasta/index.js', 'pkg/util.py', 'pkg/sub/x.py', 'dist/feito.js']) gravar(dir, rel, '1\n');
  gravar(dir, 'src/a.js', ["const n = require('./novo');", "import t from './tipos.js';", "export * from './pasta';", "import './nao-existe';",
    "import('../dist/feito.js');", "// require('./novo')", "require('../test/x.test.js');", "require('node:fs');", "require('./a');"].join('\n') + '\n');
  gravar(dir, 'pkg/m.py', 'from .util import f\nfrom .sub import x, y\nfrom . import util as u\nfrom .nada import z\n');
  comum.git(dir, ['add', 'src/a.js', 'pkg/m.py']);
  const t = commitar(dir, 'git commit -m x').contexto;
  for (const l of ['src/a.js:1: src/novo.js', 'src/a.js:2: src/tipos.ts', 'src/a.js:3: src/pasta/index.js', 'pkg/m.py:1: pkg/util.py',
    'pkg/m.py:2: pkg/sub/x.py', 'pkg/m.py:3: pkg/util.py']) assert.ok(t.indexOf('  ' + l + '\n') !== -1, l + ' em: ' + t);
  for (const l of ['(e mais', 'nao-existe', 'feito','a.js:6', 'a.js:7', 'a.js:9', 'nada']) assert.ok(t.indexOf(l) === -1, l + ' em: ' + t);
  // o add do mesmo comando que leva o arquivo cala; o que esquece um segue avisando so dele
  assert.strictEqual(commitar(dir, 'git add -A && git commit -m x').contexto, '');
  const falta = commitar(dir, 'git add src/novo.js src/tipos.ts pkg && git commit -m x').contexto;
  assert.ok(falta.indexOf('src/pasta/index.js') !== -1 && falta.indexOf('src/novo.js') === -1 && falta.indexOf('pkg/') === -1, falta);
  assert.strictEqual(commitar(dir, 'git add "$TUDO" && git commit -m x').contexto, '', 'o add que so o shell sabe nao acusa');
  comum.git(dir, ['add', '-A']);
  assert.strictEqual(commitar(dir, 'git commit -m x').contexto, '');
});

test('aviso do commit (#102): o workflow que baixa codigo de fora com segredos, e o write-all', () => {
  const REF = 'github.event.pull_' + 'request.head.sha';
  const w = (gatilho, ref) => ['on:', '  ' + gatilho + ':', '    types: [opened]', 'jobs:', '  a:', '    steps:', '      - uses: actions/checkout@v4',
    '        with:', '          ref: ${{ ' + ref + ' }}', '      - run: npm test', ''].join('\n');
  const dir = repo();
  const rel = '.github/workflows/';
  const preparar = () => { comum.git(dir, ['add', '-A']); return commitar(dir, 'git commit -m x').contexto; };
  gravar(dir, rel + 'pr.yml', w('pull_request_target', REF));
  gravar(dir, rel + 'run.yaml', w('workflow_run', 'github.event.workflow_' + 'run.head_branch').replace('\n  workflow_run:\n    types: [opened]', ' [push, workflow_run]'));
  gravar(dir, rel + 'cli.yml', 'on: pull_request_target\njobs:\n  a:\n    steps:\n      - run: gh pr checkout 1\n');
  gravar(dir, rel + 'todos.yml', 'on: push\npermissions: write-all\n');
  gravar(dir, rel + 'bom.yml', w('pull_request', REF));
  gravar(dir, rel + 'base.yml', w('pull_request_target', 'github.sha') + '# permissions: write-all\n# ref: ' + REF + '\n');
  gravar(dir, rel + 'cond.yml', w('pull_request', REF) + '      - if: github.event_name != \'pull_request_target\'\n');
  gravar(dir, 'docs/x.yml', w('pull_request_target', REF));
  const t = preparar();
  assert.match(t, /workflows\/pr\.yml:9: baixa o codigo de fora/);
  assert.match(t, /workflows\/run\.yaml:7: baixa o codigo de fora/);
  assert.match(t, /workflows\/cli\.yml:5: baixa o codigo de fora/);
  assert.match(t, /workflows\/todos\.yml:2: permissions: write-all/);
  for (const n of ['bom.yml', 'base.yml', 'cond.yml', 'docs/']) assert.ok(t.indexOf(n) === -1, n + ' em: ' + t);
  // ja estava la: mexer em outra linha do mesmo workflow nao avisa
  comum.git(dir, ['commit', '-q', '-m', 'w']);
  gravar(dir, rel + 'pr.yml', w('pull_request_target', REF).replace('npm test', 'npm ci'));
  assert.strictEqual(preparar(), '');
  // o gatilho perigoso posto num workflow que ja baixava o codigo do PR
  gravar(dir, rel + 'bom.yml', w('pull_request_target', REF));
  assert.match(preparar(), /workflows\/bom\.yml:9: baixa o codigo de fora/);
});

test('aviso do commit (#110): o codigo sem o CHANGELOG so avisa onde o historico o acompanha', () => {
  const comHistorico = (acompanha) => {
    const dir = repo();
    for (let i = 0; i < 6; i++) {
      gravar(dir, 'src/a.js', 'v' + i + '\n');
      if (acompanha || i === 0) gravar(dir, 'CHANGELOG.md', '- v' + i + '\n');
      comum.git(dir, ['add', '-A']);
      comum.git(dir, ['commit', '-q', '-m', 'v' + i]);
    }
    gravar(dir, 'src/a.js', 'nova\n');
    return dir;
  };
  const dir = comHistorico(true);
  const t = commitar(dir, 'git add -A && git commit -m x').contexto;
  assert.match(t, /src\/a\.js: sem linha nova no CHANGELOG\.md \(6 dos ultimos 7 commits de codigo/);
  assert.strictEqual(commitar(dir, 'git add -A && git commit --amend --no-edit').contexto, '', 'o amend refaz o commit de antes');
  gravar(dir, 'CHANGELOG.md', '- nova\n');
  assert.strictEqual(commitar(dir, 'git add -A && git commit -m x').contexto, '', 'com a linha nova cala');
  assert.match(commitar(dir, 'git add src && git commit -m x').contexto, /CHANGELOG\.md/, 'mudou no disco e o add nao leva');
  comum.git(dir, ['add', '-A']);
  comum.git(dir, ['commit', '-q', '-m', 'v']);
  gravar(dir, 'test/x.test.js', "test('b', () => {\n  " + AFIRMA + '\n  ' + AFIRMA + '\n});\n');
  gravar(dir, 'README.md', 'um\n');
  assert.strictEqual(commitar(dir, 'git add -A && git commit -m x').contexto, '', 'so teste e texto cala');
  assert.strictEqual(commitar(comHistorico(false), 'git add -A && git commit -m x').contexto, '', 'o projeto que nao acompanha cala');
});

test('aviso do commit: a conferencia que nao terminou diz que nao terminou, e as outras seguem', () => {
  const git = require('../scripts/lib/git.js');
  const segredo = require('../scripts/lib/segredo-commit.js');
  const dir = repo();
  gravar(dir, 'src/novo.js', '1\n');
  gravar(dir, 'src/a.js', "require('./novo');\n" + ESLINT + '\n');
  comum.git(dir, ['add', 'src/a.js']);
  const leva = segredo.oQueOCommitLeva('git commit -m x', 'Bash', dir);
  const orig = git.rodar;
  git.rodar = () => ({ status: null, stdout: '', stderr: '', error: Object.assign(new Error('x'), { code: 'ETIMEDOUT' }) });
  try {
    const t = aviso.aviso('git commit -m x', 'Bash', dir, () => leva);
    assert.match(t, /src\/a\.js:2/);
    assert.match(t, /import de arquivo fora do git: a conferencia falhou ou passou do prazo/);
  } finally { git.rodar = orig; }
});

// ── revisao cega do aviso do commit ────────────────────────────────────

test('aviso do commit: o .fit( de um objeto nao e teste isolado, e o ignore do Rust com motivo pula', () => {
  assert.ok(!aviso.ehPulado('model.' + 'fit(X, y)'));
  assert.ok(aviso.ehPulado('  fi' + "t('a', f);"));
  assert.ok(aviso.ehPulado('#[ig' + 'nore = "lento"]'));
});

test('aviso do commit: o contexto que lanca cita todas as conferencias que ficaram sem rodar', () => {
  const entra = require('../scripts/lib/aviso-commit-entra.js');
  const orig = entra.contexto;
  entra.contexto = () => { throw new Error('x'); };
  try {
    const t = aviso.aviso('git commit -m x', 'Bash', '.', () => ({ diffs: [], novos: [], naoLidos: [] }));
    assert.match(t, /projeto\.json do sworn/);
    assert.match(t, /repositorio aninhado/);
  } finally { entra.contexto = orig; }
});

test('aviso do commit: o repositorio aninhado sai com o que fazer, nao como arquivo que nao se leu', () => {
  for (const comando of ['git add . && git commit -m x', 'git commit -m x']) {
    const dir = repo();
    gravar(dir, 'aninhado/z.js', '1\n');
    comum.repo(path.join(dir, 'aninhado'), { 'z.js': '1\n' });
    if (comando === 'git commit -m x') comum.git(dir, ['add', 'aninhado']);
    const t = commitar(dir, comando).contexto;
    assert.match(t, /Repositorio aninhado sem \.gitmodules[^\n]*pasta vazia/, comando);
    assert.ok(!/nao deu para ler|Nao ha achado a justificar/.test(t), t);
  }
});

test('aviso do commit: a config afrouxada pelo ignore com curinga, pela negacao tirada, atras de /* */ e na chave repetida', () => {
  const config = require('../scripts/lib/aviso-commit-config.js');
  const linhas = (l) => l.map((t, i) => ({ linha: i + 1, texto: t }));
  const casos = [
    ['.eslintignore', [], ['*.js']], ['.eslintignore', [], ['/*']], ['.prettierignore', [], ['**/legado/**']],
    ['.eslintignore', ['!src/importante.js'], []],
    ['.eslintrc.json', [], ['/* motivo */ "no-undef": "off",']],
    ['biome.json', [], ['"enabled": false,', '"enabled": true,']],
    // a mesma regra em dois lugares: o valor antigo do segundo nao esconde o do primeiro
    ['.eslintrc.json', ['"no-eval": "error",', '"no-eval": "off",'], ['"no-eval": "warn",', '"no-eval": "error", // aqui nao']],
    ['.eslintrc.json', ['"no-eval": "error",', '"no-eval": "off",'], ['"no-eval": "warn",']]];
  for (const c of casos) {
    const r = config.mudanca(c[0], linhas(c[1]), linhas(c[2]));
    assert.strictEqual(r && r.tipo, 'afrouxa', JSON.stringify(c));
  }
  assert.strictEqual(config.mudanca('.eslintignore', [], linhas(['# comentario', '', '!a.js'])), null);
  // os dois lugares apertam: cala
  assert.strictEqual(config.mudanca('.eslintrc.json', linhas(['"no-eval": "warn",', '"no-eval": "off",']),
    linhas(['"no-eval": "error",', '"no-eval": "warn", // aqui nao'])), null);
});

test('aviso do commit: o workflow com o ref antes do uses, o with em linha e o segundo checkout perigoso', () => {
  const config = require('../scripts/lib/aviso-commit-config.js');
  const REF = '${{ github.event.pull_' + 'request.head.sha }}';
  const rel = '.github/workflows/a.yml';
  const achados = (atual, novas) => config.doWorkflow({ depois: () => atual,
    linhas: novas.map((t) => ({ arquivo: rel, linha: 1, texto: t })) }).workflows;
  const cab = 'on: pull_request_target\njobs:\n  a:\n    steps:\n';
  const antes = '      - name: x\n        with:\n          ref: ' + REF + '\n        uses: actions/checkout@v4\n';
  assert.strictEqual(achados(cab + antes, ['          ref: ' + REF]).length, 1, 'ref antes do uses');
  const emLinha = '      - uses: actions/checkout@v4\n        with: { ref: "' + REF + '" }\n';
  assert.strictEqual(achados(cab + emLinha, ['        with: { ref: "' + REF + '" }']).length, 1, 'with em linha');
  const segundo = '      - run: gh pr checkout 1\n      - run: gh pr checkout 2\n';
  assert.strictEqual(achados(cab + segundo, ['      - run: gh pr checkout 2']).length, 1, 'o segundo');
  const separados = '      - uses: actions/checkout@v4\n      - uses: outra/acao@v1\n        with:\n          ref: ' + REF + '\n';
  assert.strictEqual(achados(cab + separados, ['          ref: ' + REF]).length, 0, 'ref de outro passo');
});

test('aviso do commit: o contexto ve o arquivo novo vazio, deixa fora o que o commit nao leva e nao inventa linha', () => {
  const entra = require('../scripts/lib/aviso-commit-entra.js');
  const segredo = require('../scripts/lib/segredo-commit.js');
  const ler = (dir, comando) => entra.contexto(comando, 'Bash', dir, segredo.oQueOCommitLeva(comando, 'Bash', dir));
  const dir = repo();
  gravar(dir, 'pkg/__init__.py', '');
  comum.git(dir, ['add', 'pkg']);
  gravar(dir, 'fora.js', 'x\n');
  comum.git(dir, ['add', '-N', 'fora.js']);
  gravar(dir, 'src/a.js', 'dois\n');
  const c = ler(dir, 'git add src/a.js && git commit -m x');
  assert.ok(c.novos.has('pkg/__init__.py'), 'vazio');
  assert.ok(!c.novos.has('fora.js'), 'o que o commit nao leva');
  gravar(dir, 'n.js', 'a\n');
  const d = ler(dir, 'git add n.js && git commit -m x');
  assert.deepStrictEqual(d.linhas.filter((l) => l.arquivo === 'n.js').map((l) => l.texto), ['a']);
});

test('aviso do commit: o link simbolico vale o caminho do alvo, como o git o grava', () => {
  const entra = require('../scripts/lib/aviso-commit-entra.js');
  const segredo = require('../scripts/lib/segredo-commit.js');
  const dir = repo();
  gravar(dir, 'src/a.js', 'dois\n');
  const c = entra.contexto('git commit -am x', 'Bash', dir, segredo.oQueOCommitLeva('git commit -am x', 'Bash', dir));
  const orig = { lstatSync: fs.lstatSync, readlinkSync: fs.readlinkSync };
  fs.lstatSync = () => ({ isSymbolicLink: () => true, size: 9 });
  fs.readlinkSync = () => '../outro/a.js';
  try { assert.strictEqual(c.depois('src/a.js'), '../outro/a.js'); } finally { Object.assign(fs, orig); }
});

test('aviso do commit: o import relativo casa com o nome que o git devolve, em varias linhas e na ordem do Node', () => {
  const dir = repo();
  gravar(dir, 'index.js', '1\n');
  gravar(dir, 'foo/index.js', '1\n');
  gravar(dir, 'a/utils.py', '1\n');
  gravar(dir, 'a/b/c.py', '1\n');
  gravar(dir, 'cfg/config.json', '{}\n');
  comum.git(dir, ['add', '-A']);
  comum.git(dir, ['commit', '-q', '-m', 'base']);
  gravar(dir, 'test/y.js', "require('..');\nrequire('../foo/');\n");
  gravar(dir, 'a/b/c.py', 'from .. import utils\n');
  comum.git(dir, ['add', 'test', 'a']);
  assert.strictEqual(commitar(dir, 'git commit -m x').contexto, '', 'ja versionado cala');
  gravar(dir, 'p/novo.py', '1\n');
  gravar(dir, 'p/m.py', 'from . import (\n    # um\n    novo,\n)\n');
  gravar(dir, 'cfg/config.js', '1\n');
  gravar(dir, 'cfg/usa.js', "require('./config');\n");
  comum.git(dir, ['add', 'p/m.py', 'cfg/usa.js']);
  const t = commitar(dir, 'git commit -m x').contexto;
  assert.match(t, /p\/m\.py:3: p\/novo\.py/);
  assert.match(t, /cfg\/usa\.js:1: cfg\/config\.js/);
});

test('aviso do commit: o import em varias linhas do Python com o parentese colado ou ja aberto, e o arquivo que cada linguagem carrega', () => {
  const dir = repo();
  gravar(dir, 'p/m.py', 'from . import (\n    um,\n    # nota\n    dois,\n)\n\n\ndef f(\n    um,\n):\n    pass\n');
  for (const rel of ['p/um.py', 'p/dois.py', 'p/k.py', 'web/foo.js', 'web/sai.ts', 'web/a.ts']) gravar(dir, rel, '1\n');
  comum.git(dir, ['add', '-A']);
  comum.git(dir, ['commit', '-q', '-m', 'base']);
  // so a linha do nome novo entra: a abertura ja estava no arquivo
  gravar(dir, 'p/m.py', 'from . import (\n    um,\n    # nota\n    dois,\n    novo,\n)\n\n\ndef f(\n    um,\n    parametro,\n):\n    pass\n');
  gravar(dir, 'p/n.py', 'from . import(\n    novo,\n)\nfrom . import(outro)\nfrom . import k\n');
  // o TypeScript carrega o foo.ts, que o foo.js do git nao substitui; o sai.js gerado ao lado do sai.ts cala
  gravar(dir, 'web/a.ts', "import './foo';\nimport './sai';\nimport './foo.js';\n");
  gravar(dir, 'web/b.vue', "import './sai';\n");
  comum.git(dir, ['add', '-A']);
  for (const rel of ['p/novo.py', 'p/outro.py', 'p/parametro.py', 'p/k/__init__.py', 'web/foo.ts', 'web/sai.js']) gravar(dir, rel, '1\n');
  assert.deepStrictEqual(semGit(dir, 'git commit -m x').achados, ['p/m.py:5 p/novo.py', 'p/n.py:2 p/novo.py',
    'p/n.py:4 p/outro.py', 'p/n.py:5 p/k/__init__.py', 'web/a.ts:1 web/foo.ts', 'web/a.ts:3 web/foo.ts', 'web/b.vue:1 web/sai.js']);
});

test('aviso do commit: o parentese no comentario de um .py com CRLF nao fecha o import do Python', () => {
  const dir = repo();
  comum.git(dir, ['config', 'core.autocrlf', 'false']);
  const nl = String.fromCharCode(13, 10);
  gravar(dir, 'p/m.py', ['from . import (  # nota (a)', '    um,  # ver (b)', ')', ''].join(nl));
  gravar(dir, 'p/um.py', '1');
  comum.git(dir, ['add', '-A']);
  comum.git(dir, ['commit', '-q', '-m', 'base']);
  gravar(dir, 'p/m.py', ['from . import (  # nota (a)', '    um,  # ver (b)', '    novo,', ')', ''].join(nl));
  comum.git(dir, ['add', '-A']);
  gravar(dir, 'p/novo.py', '1');
  assert.deepStrictEqual(semGit(dir, 'git commit -m x').achados, ['p/m.py:3 p/novo.py']);
});

test('aviso do commit: o arquivo mudado e apagado do disco no commit -a nao faz a conferencia falhar', () => {
  const entra = require('../scripts/lib/aviso-commit-entra.js');
  const segredo = require('../scripts/lib/segredo-commit.js');
  const dir = repo();
  fs.unlinkSync(path.join(dir, 'src/a.js'));
  const c = entra.contexto('git commit -am x', 'Bash', dir, segredo.oQueOCommitLeva('git commit -am x', 'Bash', dir));
  assert.strictEqual(c.depois('src/a.js'), null);
});

test('aviso do commit: o git log que falha num repositorio com commit diz que nao conferiu', () => {
  const falta = require('../scripts/lib/aviso-commit-falta.js');
  const dir = repo();
  gravar(dir, 'CHANGELOG.md', '- v\n');
  const ctx = (comHead) => ({ topo: dir, args: [], linhas: [{ arquivo: 'src/a.js', linha: 1, texto: 'x' }],
    git: (args) => ({ status: args[0] === 'rev-parse' && comHead ? 0 : 128, stdout: '' }) });
  assert.throws(() => falta.doChangelog(ctx(true)));
  assert.deepStrictEqual(falta.doChangelog(ctx(false)), {});
});

/** O que o import de `comando` traz e falta no git: { achados: ['arquivo:linha alvo'], naoConferidos: [arquivo] }. */
function semGit(dir, comando) {
  const r = require('../scripts/lib/aviso-commit-falta.js').doImport(contextoDe(dir, comando));
  return { achados: r.semGit.map((x) => x.arquivo + ':' + x.linha + ' ' + x.alvo).sort(), naoConferidos: r.naoConferidos.map((x) => x.arquivo) };
}

function contextoDe(dir, comando) {
  const leva = require('../scripts/lib/segredo-commit.js').oQueOCommitLeva(comando, 'Bash', dir);
  return require('../scripts/lib/aviso-commit-entra.js').contexto(comando, 'Bash', dir, leva);
}

test('aviso do commit: o ultimo nome sem virgula, o .d.ts ao lado do .js e o teto dos arquivos com nome solto', () => {
  const dir = repo();
  gravar(dir, 'p/m.py', 'from . import (\n    um,\n)\n\nfoo(\n    a\n)\n');
  gravar(dir, 'p/um.py', '1\n');
  gravar(dir, 'web/a.ts', '1\n');
  comum.git(dir, ['add', '-A']);
  comum.git(dir, ['commit', '-q', '-m', 'base']);
  gravar(dir, 'p/m.py', 'from . import (\n    um,\n    novo\n)\n\nfoo(\n    a,\n    solto\n)\n');
  gravar(dir, 'web/a.ts', "1\nimport './lib';\nimport './so';\n");
  comum.git(dir, ['add', '-A']);
  for (const rel of ['p/novo.py', 'p/solto.py', 'web/lib.d.ts', 'web/lib.js', 'web/so.d.ts']) gravar(dir, rel, '1\n');
  assert.deepStrictEqual(semGit(dir, 'git commit -m x').achados, ['p/m.py:3 p/novo.py', 'web/a.ts:2 web/lib.d.ts', 'web/a.ts:2 web/lib.js', 'web/a.ts:3 web/so.d.ts']);
  // o arquivo que nao deu para ler e o que passa do teto se dizem
  const falta = require('../scripts/lib/aviso-commit-falta.js');
  const linhas = Array.from({ length: 21 }, (_, i) => ({ arquivo: 'p/f' + i + '.py', linha: 1, texto: 'x,' }));
  const rodar = (n, depois) => falta.doImport({ topo: dir, novos: new Set(), linhas: linhas.slice(0, n), depois: depois, git: () => ({ status: 0, stdout: '' }) })
    .naoConferidos.map((x) => x.arquivo);
  assert.deepStrictEqual(rodar(21, () => 'x,\n'), ['p/f20.py']);
  assert.deepStrictEqual(rodar(20, () => 'x,\n'), []);
  assert.deepStrictEqual(rodar(1, () => null), ['p/f0.py']);
});

test('aviso do commit: o git add que nao grava, o de outro repositorio e o de curinga nao contam o que nao levam', () => {
  const dir = repo();
  gravar(dir, 'src/a.js', 'dois\n');
  gravar(dir, 'test/x.test.js', 'mudou\n');
  gravar(dir, 'src/n.js', 'a\n');
  gravar(dir, 'fora/n.js', 'a\n');
  gravar(dir, 'src/vazio.js', '');
  const outro = repo().split(path.sep).join('/');
  const leva = (add) => { const c = contextoDe(dir, add + ' && git commit -m x'); return ['src/a.js', 'test/x.test.js'].filter((a) => c.pega(a, false)); };
  for (const add of ['git add -n .', 'git add --dry-run src/a.js', 'git add -vn .', 'git add --refresh .', 'git add -N .', 'git add --intent-to-add .',
    'git -C "' + outro + '" add -A', 'git -C "' + outro + '" add a.js']) assert.deepStrictEqual(leva(add), [], add);
  for (const add of ['git add "src/*.js"', 'git add src/?.js', 'git add src/[ab].js', 'git add {src,lib}/a.js', 'git add s*']) assert.deepStrictEqual(leva(add), ['src/a.js'], add);
  for (const add of ['git add .', 'git add -A', 'git add "$X"', 'git add "*"', 'git -C src add -A', 'git -C "$Y" add a']) assert.strictEqual(leva(add).length, 2, add);
  assert.ok(contextoDe(dir, 'git add -N src/n.js && git commit -am x').pega('src/n.js', true), 'o -a leva o que o -N marcou');
  const c = contextoDe(dir, 'git add src && git commit -m x');
  assert.deepStrictEqual([c.novos.has('src/n.js'), c.novos.has('fora/n.js')], [true, false]);
  assert.ok(!c.linhas.some((l) => l.arquivo === 'src/vazio.js'), 'o arquivo vazio nao tem linha');
  // so o disco do Windows e do Mac junta A.js e a.js
  const semCaixa = process.platform === 'win32' || process.platform === 'darwin';
  assert.strictEqual(contextoDe(dir, 'git add SRC/a.js && git commit -m x').pega('src/a.js', false), semCaixa);
});

test('aviso do commit: o arquivo novo que nao se leu faz a conferencia dizer que nao leu', () => {
  const entra = require('../scripts/lib/aviso-commit-entra.js');
  const dir = repo();
  const c = entra.contexto('git add g.py && git commit -m x', 'Bash', dir, { diffs: [''], novos: [], naoLidos: [{ arquivo: 'g.py', motivo: 'grande' }] });
  assert.throws(() => c.depois('g.py'));
});

test('aviso do commit: a chave repetida se compara por ordem quando os dois lados tem o mesmo numero, e com todas quando nao tem', () => {
  const config = require('../scripts/lib/aviso-commit-config.js');
  const linhas = (t) => t.map((x, i) => ({ linha: i + 1, texto: x }));
  const tipo = (velhas, novas) => { const r = config.mudanca('.eslintrc.json', linhas(velhas), linhas(novas)); return r && r.tipo; };
  assert.strictEqual(tipo(['"no-eval": "off", // a', '"no-eval": "error", // b'], ['"no-eval": "warn", // a', '"no-eval": "error", // c']), null, 'por ordem');
  assert.strictEqual(tipo(['"no-eval": "warn", // a', '"no-eval": "error", // b'], ['"no-eval": "warn", // c']), 'afrouxa', 'contra todas');
});

test('aviso do commit: o glob sem aspas segue o bash, o nome literal com colchete e as chaves aninhadas contam', () => {
  const dir = repo();
  for (const rel of ['src/a.js', 'src/b.js', 'src/c.js', 'src/fundo/t.js', 'app/[id]/page.tsx', 'lib/x/n.py', '.env']) gravar(dir, rel, 'x\n');
  const leva = (add, ...alvos) => { const c = contextoDe(dir, add + ' && git commit -m x'); return alvos.filter((a) => c.pega(a, false)); };
  assert.deepStrictEqual(leva('git add src/{a,{b,c}}.js', 'src/a.js', 'src/b.js', 'src/c.js'), ['src/a.js', 'src/b.js', 'src/c.js']);
  assert.deepStrictEqual(leva("git add 'app/[id]/page.tsx'", 'app/[id]/page.tsx'), ['app/[id]/page.tsx']);
  assert.deepStrictEqual(leva('git add src/*.js', 'src/a.js', 'src/fundo/t.js'), ['src/a.js']);
  assert.deepStrictEqual(leva('git add *', '.env', 'src/a.js'), ['src/a.js']);
  assert.deepStrictEqual(leva('git add "src/*.js"', 'src/fundo/t.js'), ['src/fundo/t.js'], 'com aspas quem expande e o git');
  assert.deepStrictEqual(leva('git add *.py', 'lib/x/n.py'), ['lib/x/n.py'], 'o bash que nao acha manda o glob cru');
  assert.deepStrictEqual(leva('git add "src"/{a,b}.js', 'src/a.js', 'src/b.js', 'src/c.js'), ['src/a.js', 'src/b.js'], 'so um pedaco entre aspas');
  // o colchete da pasta atual e literal; so o que se digita e curinga
  gravar(dir, 'app/[id]/fundo/m.tsx', 'x\n');
  gravar(dir, 'app/i/page.tsx', 'x\n');
  const deDentro = (add, ...alvos) => { const c = contextoDe(path.join(dir, 'app', '[id]'), add + ' && git commit -m x'); return alvos.filter((a) => c.pega(a, false)); };
  const paginas = ['app/[id]/page.tsx', 'app/[id]/fundo/m.tsx', 'app/i/page.tsx'];
  assert.deepStrictEqual(deDentro('git add *.tsx', ...paginas), ['app/[id]/page.tsx']);
  assert.deepStrictEqual(deDentro('git add "*.tsx"', ...paginas), paginas.slice(0, 2));
  assert.deepStrictEqual(deDentro('git add page.tsx', ...paginas), ['app/[id]/page.tsx']);
});

test('aviso do commit: o add com caminho absoluto por um link para o repositorio conta', () => {
  const dir = repo();
  gravar(dir, 'src/n.js', 'x\n');
  const link = path.join(comum.temporaria('sworn-aviso-link-'), 'elo');
  fs.symlinkSync(dir, link, 'junction');
  const l = link.split(path.sep).join('/');
  const leva = (add) => { const c = contextoDe(link, add + ' && git commit -m x'); return ['src/a.js', 'src/n.js'].filter((a) => c.pega(a, true)); };
  assert.deepStrictEqual(leva('git add "' + l + '/src/n.js" src/a.js'), ['src/a.js', 'src/n.js']);
  assert.deepStrictEqual(leva('git add ' + l + '/src/*.js'), ['src/a.js', 'src/n.js']);
  assert.deepStrictEqual(leva('git add "' + l + '"'), ['src/a.js', 'src/n.js']);
});

test('aviso do commit: o add do cwd nao vale no repositorio do git -C, e o add com caminho de fora nao grava nada', () => {
  const dir = repo();
  gravar(dir, 'src/a.js', 'dois\n');
  const outro = repo();
  gravar(outro, 'src/a.js', 'tres\n');
  const o = outro.split(path.sep).join('/');
  assert.strictEqual(contextoDe(dir, 'git add -A && git -C "' + o + '" commit -m x').pega('src/a.js', false), false);
  assert.strictEqual(contextoDe(dir, 'git add -A "' + o + '/src/a.js"; git commit -m x').pega('src/a.js', false), false);
});

test('aviso do commit: a linha posta no indice e desfeita pelo add do comando nao conta', () => {
  const dir = repo();
  gravar(dir, 'src/a.js', 'um\nruim\n');
  comum.git(dir, ['add', 'src/a.js']);
  gravar(dir, 'src/a.js', 'um\nbom\n');
  assert.deepStrictEqual(contextoDe(dir, 'git add src/a.js && git commit -m x').linhas.map((l) => l.texto), ['bom']);
  assert.deepStrictEqual(contextoDe(dir, 'git commit -m x').linhas.map((l) => l.texto), ['ruim']);
});

test('aviso do commit: o objeto que falta no indice diz que nao conferiu', () => {
  const dir = repo();
  gravar(dir, 'n.js', 'objeto que vai sumir\n');
  comum.git(dir, ['add', 'n.js']);
  const c = contextoDe(dir, 'git commit -m x');
  assert.strictEqual(c.depois('nao-ha.js'), null);
  const sha = require('node:crypto').createHash('sha1').update('blob 21\0objeto que vai sumir\n').digest('hex');
  fs.unlinkSync(path.join(dir, '.git', 'objects', sha.slice(0, 2), sha.slice(2)));
  assert.throws(() => c.depois('n.js'));
});

test('aviso do commit: o add depois do ultimo commit e o mudado fora dos caminhos do commit nao entram', () => {
  const dir = comum.repo(comum.temporaria('sworn-aviso-'), { 'a.js': '1\n', 'b.js': '1\n', 'p/c.js': '1\n' });
  for (const rel of ['a.js', 'b.js', 'p/c.js']) gravar(dir, rel, '2\n');
  gravar(dir, 'n.js', 'n\n');
  const leva = (comando) => { const c = contextoDe(dir, comando); return Array.from(new Set(c.linhas.map((l) => l.arquivo).concat(Array.from(c.novos)))).sort().join(' '); };
  assert.strictEqual(leva('git commit -am x && git add n.js'), 'a.js b.js p/c.js');
  assert.strictEqual(leva('git add n.js && git commit -am x'), 'a.js b.js n.js p/c.js');
  assert.strictEqual(leva('git commit -am x && git add n.js && git commit -m y'), 'a.js b.js n.js p/c.js', 'o add entre dois commits entra no segundo');
  comum.git(dir, ['add', 'b.js']);
  for (const c of ['git commit a.js -m x', 'git commit -m x -- a.js', 'git commit -m "b.js" a.js 2>&1 | tail -1']) assert.strictEqual(leva(c), 'a.js', c);
  assert.strictEqual(leva('git add n.js && git commit -m x p n.js'), 'n.js p/c.js');
  assert.strictEqual(leva('git -C p commit c.js -m x'), 'p/c.js');
  // na duvida, tudo: o caminho que so o shell sabe, o -i, que leva tambem o indice, e o segundo commit sem caminho
  for (const c of ['git commit "$X" -m x', 'git commit -i a.js -m x', 'git commit a.js -m x && git commit -am y']) assert.strictEqual(leva(c), 'a.js b.js p/c.js', c);
  assert.strictEqual(leva('git commit a.js -m x; git commit b.js -m y'), 'a.js b.js');
  assert.strictEqual(leva('git commit -m x 2>&1'), 'b.js', 'sem caminho, o indice');
});
