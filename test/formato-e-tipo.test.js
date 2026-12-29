'use strict';
// #97: as ferramentas aqui sao falsas (um pacote de mentira em node_modules que imprime a saida da de verdade).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const comum = require('./lib/comum.js');
const lib = require('../scripts/lib/formato-e-tipo.js');
const pastas = require('../scripts/lib/pastas.js');

const PROJETO = { versaoConfig: 1 };
const PACOTES = { prettier: ['prettier', 'prettier'], tsc: ['typescript', 'tsc'], eslint: ['eslint', 'eslint'],
  biome: ['@biomejs/biome', 'biome'] };

function escrever(dir, rel, texto) {
  const f = path.join(dir, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, texto);
  return f;
}
/** Instala a ferramenta falsa: anota os argumentos em _args.txt e roda `corpo`. */
function instalar(dir, nome, corpo) {
  const base = 'node_modules/' + PACOTES[nome][0];
  escrever(dir, base + '/package.json', JSON.stringify({ name: PACOTES[nome][0], bin: { [PACOTES[nome][1]]: './b.js' } }));
  escrever(dir, base + '/b.js', 'const args = process.argv.slice(2);\n' +
    'require("fs").appendFileSync(' + JSON.stringify(path.join(dir, '_args.txt')) + ', ' + JSON.stringify(nome) +
    ' + " " + args.join(" ") + "\\n");\n' + corpo);
}
const chamadas = (dir) => {
  try { return fs.readFileSync(path.join(dir, '_args.txt'), 'utf8').trim().split('\n'); } catch (e) { return []; }
};
function comPasta(fn) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'formato-e-tipo-')));
  try { return fn(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
const env = (dir) => Object.assign({}, process.env, { CLAUDE_CONFIG_DIR: path.join(dir, '_claude') });
/** Confere e guarda a memoria na sessao, como o portao-fecho.js. */
function conferir(dir, s, projeto, tetoMs) {
  const r = lib.conferir(s, projeto === undefined ? PROJETO : projeto, dir, env(dir), tetoMs);
  if (r.memoria) s.formatoETipo = r.memoria;
  return { motivo: r.motivo, aviso: r.aviso };
}
const PRETTIER = 'console.error("Checking formatting...\\n[warn] a.js\\n[warn] outro.js\\n[warn] Code style issues"); process.exit(1);';

test('formato-e-tipo: o prettier do projeto acha o arquivo editado; o mesmo arquivo nao se confere de novo', () => comPasta((dir) => {
  instalar(dir, 'prettier', PRETTIER);
  escrever(dir, '.prettierrc', '{}');
  escrever(dir, 'outro.js', 'x');
  const s = { arquivosTocados: [escrever(dir, 'a.js', 'x')] };
  const r = conferir(dir, s);
  assert.match(r.motivo, /a\.js \(prettier\)/);
  assert.ok(!r.motivo.includes('outro.js') && r.aviso === null, JSON.stringify(r));
  assert.deepStrictEqual(chamadas(dir), ['prettier --check --ignore-unknown ./a.js']);
  assert.deepStrictEqual(conferir(dir, s), { motivo: null, aviso: null });
  assert.strictEqual(chamadas(dir).length, 1, 'sem edicao nova nao roda');
  // editado de novo, com o mesmo achado: ja foi dito nesta sessao
  fs.utimesSync(s.arquivosTocados[0], new Date(), new Date(Date.now() + 5000));
  assert.deepStrictEqual(conferir(dir, s), { motivo: null, aviso: null });
  assert.strictEqual(chamadas(dir).length, 2);
}));

test('formato-e-tipo: so roda com o projeto configurado, a ferramenta instalada e a configuracao dela', () => comPasta((dir) => {
  const novo = () => ({ arquivosTocados: [path.join(dir, 'a.js')] });
  const nada = { motivo: null, aviso: null };
  escrever(dir, 'a.js', 'x');
  escrever(dir, '.prettierrc', '{}');
  assert.deepStrictEqual(conferir(dir, novo()), nada, 'configurada e nao instalada');
  instalar(dir, 'prettier', PRETTIER);
  assert.deepStrictEqual(conferir(dir, novo(), null), nada, 'sem projeto.json');
  assert.deepStrictEqual(conferir(dir, novo(), { versaoConfig: 1, automatico: { prova: false } }), nada, 'desligada');
  fs.unlinkSync(path.join(dir, '.prettierrc'));
  assert.deepStrictEqual(conferir(dir, novo()), nada, 'instalada e nao configurada');
  escrever(dir, 'package.json', '{"prettier":{}}');
  assert.deepStrictEqual(chamadas(dir), []);
  assert.ok(conferir(dir, novo()).motivo, 'a chave no package.json tambem configura');
}));

test('formato-e-tipo: nunca roda na copia de estudo, nem a ferramenta que veio versionada no repositorio', () => comPasta((dir) => {
  const clone = path.join(dir, 'clone');
  instalar(clone, 'prettier', PRETTIER);
  escrever(clone, '.prettierrc', '{}');
  const a = escrever(clone, 'a.js', 'x');
  const reg = pastas.registrar(clone, 'estudo', { sessao: 's' }, env(dir));
  assert.ok(reg.ok, reg.erro);
  assert.deepStrictEqual(conferir(dir, { arquivosTocados: [a] }), { motivo: null, aviso: null });
  assert.deepStrictEqual(chamadas(clone), []);

  const repo = path.join(dir, 'repo');
  instalar(repo, 'prettier', PRETTIER);
  escrever(repo, '.prettierrc', '{}');
  const b = escrever(repo, 'a.js', 'x');
  comum.git(repo, ['init', '-q']);
  comum.git(repo, ['add', '-f', 'node_modules']);
  const r = lib.conferir({ arquivosTocados: [b] }, PROJETO, repo, env(dir));
  assert.strictEqual(r.motivo, null);
  assert.match(r.aviso, /prettier.*versionad/);
  assert.deepStrictEqual(chamadas(repo), []);
}));

test('formato-e-tipo: o tsc confere o projeto inteiro e so conta o arquivo editado', () => comPasta((dir) => {
  instalar(dir, 'tsc', 'console.log("src/a.ts(3,7): error TS2322: Type X.\\nsrc/b.ts(1,1): error TS2304: outro."); process.exit(2);');
  escrever(dir, 'tsconfig.json', '{}');
  escrever(dir, 'src/b.ts', 'x');
  const r = conferir(dir, { arquivosTocados: [escrever(dir, 'src/a.ts', 'x'), escrever(dir, 'c.md', 'x')] });
  assert.match(r.motivo, /src\/a\.ts:3 \(tsc\) TS2322: Type X\./);
  assert.ok(!r.motivo.includes('b.ts'), r.motivo);
  assert.deepStrictEqual(chamadas(dir),
    ['tsc --noEmit --pretty false --incremental false --composite false -p tsconfig.json']);
}));

test('formato-e-tipo: o tsconfig que so aponta outros roda cada um; o projeto que pede build antes nao acusa', () => comPasta((dir) => {
  instalar(dir, 'tsc', 'if (args.includes("./tsconfig.app.json")) { console.log("a.ts(1,1): error TS1: do app"); process.exit(2); }');
  escrever(dir, 'tsconfig.json', '{ "files": [], "references": [{ "path": "./tsconfig.app.json" }, { "path": "./tsconfig.node.json" }] }');
  const a = escrever(dir, 'a.ts', 'x');
  assert.match(conferir(dir, { arquivosTocados: [a] }).motivo, /a\.ts:1 \(tsc\) TS1: do app/);
  assert.strictEqual(chamadas(dir).length, 2);
  instalar(dir, 'tsc', 'console.log("a.ts(1,1): error TS6305: Output file not built\\na.ts(2,1): error TS7006: any"); process.exit(2);');
  const r = conferir(dir, { arquivosTocados: [a] });
  assert.strictEqual(r.motivo, null);
  assert.match(r.aviso, /tsc/);
}));

test('formato-e-tipo: eslint (so erro, nao aviso) e biome', () => comPasta((dir) => {
  const a = escrever(dir, 'a.js', 'x');
  instalar(dir, 'eslint', 'console.log(JSON.stringify([{ filePath: require("path").resolve("a.js"), messages: [' +
    '{ severity: 1, line: 1, ruleId: "leve", message: "x" }, { severity: 2, line: 4, ruleId: "no-undef", message: "y sumiu" }] }]));' +
    'process.exit(1);');
  escrever(dir, 'eslint.config.js', '');
  instalar(dir, 'biome', 'console.error("a.js:2:5 lint/style/useConst  FIXABLE\\na.js format"); process.exit(1);');
  escrever(dir, 'biome.json', '{}');
  const r = conferir(dir, { arquivosTocados: [a] });
  assert.match(r.motivo, /a\.js:4 \(eslint\) no-undef: y sumiu/);
  assert.match(r.motivo, /a\.js:2 \(biome\) lint\/style\/useConst/);
  assert.match(r.motivo, /a\.js \(biome\) format/);
  assert.ok(!r.motivo.includes('leve'), r.motivo);
  assert.ok(chamadas(dir).every((c) => !/--(?:write|fix)/.test(c)), 'so confere');
}));

test('formato-e-tipo: a que quebra ou passa do prazo e dita uma vez, e nao roda de novo na sessao', () => comPasta((dir) => {
  const a = escrever(dir, 'a.js', 'x');
  instalar(dir, 'prettier', 'console.log("Checking formatting..."); console.error("[error] Cannot find package plugin"); process.exit(2);');
  escrever(dir, '.prettierrc', '{}');
  instalar(dir, 'eslint', 'setTimeout(function () {}, 60000);');
  escrever(dir, 'eslint.config.js', '');
  const s = { arquivosTocados: [a] };
  const t = Date.now();
  const r = conferir(dir, s, PROJETO, 9000);
  assert.ok(Date.now() - t < 30000, 'o prazo tem de cortar');
  assert.strictEqual(r.motivo, null);
  assert.match(r.aviso, /prettier \(.*Cannot find package plugin/);
  assert.match(r.aviso, /eslint \(passou do prazo/);
  fs.utimesSync(a, new Date(), new Date(Date.now() + 5000));
  assert.deepStrictEqual(conferir(dir, s, PROJETO, 9000), { motivo: null, aviso: null });
  assert.strictEqual(chamadas(dir).length, 2);
}));

test('formato-e-tipo: a saida tem teto e sai em ASCII', () => comPasta((dir) => {
  instalar(dir, 'tsc', 'for (let i = 1; i < 500; i++) console.log("a.ts(" + i + ",1): error TS1: \\u00e7\\u202e" + "z".repeat(900)); process.exitCode = 2;');
  escrever(dir, 'tsconfig.json', '{}');
  const r = conferir(dir, { arquivosTocados: [escrever(dir, 'a.ts', 'x')] });
  assert.ok(r.motivo.length < 5000, String(r.motivo.length));
  assert.ok(/^[\x20-\x7E\n]*$/.test(r.motivo), 'so ASCII');
  assert.match(r.motivo, /e mais 48\d/);
}));

test('formato-e-tipo: a saida colorida se le, e a linha repetida sai uma vez', () => comPasta((dir) => {
  // o prettier de verdade, com FORCE_COLOR no ambiente, colore mesmo sem terminal
  instalar(dir, 'prettier', 'const l = "[\\x1b[33mwarn\\x1b[39m] a.js"; console.error(l + "\\n" + l); process.exit(1);');
  escrever(dir, '.prettierrc', '{}');
  const r = conferir(dir, { arquivosTocados: [escrever(dir, 'a.js', 'x')] });
  assert.strictEqual(String(r.motivo).split('a.js (prettier)').length, 2, JSON.stringify(r));
}));

test('formato-e-tipo: o ruff do ambiente do projeto, com a saida dele', () => {
  const l = lib.lerRuff({ status: 1, stdout: 'pacote/a.py:3:1: F401 `os` imported but unused\nWould reformat: pacote/a.py\nFound 1 error.\n' });
  assert.deepStrictEqual(l, [{ arquivo: 'pacote/a.py', linha: '3', texto: 'F401 `os` imported but unused' },
    { arquivo: 'pacote/a.py', texto: 'fora do formato' }]);
  assert.strictEqual(lib.lerRuff({ status: 2, stdout: '', stderr: 'ruff failed' }), null);
});

test('revisao g8: o aviso de configuracao com saida 0 nao e falha, e o achado consertado que volta e dito de novo', () => comPasta((dir) => {
  instalar(dir, 'prettier', 'const fs = require("node:fs"); if (fs.readFileSync("a.js", "utf8") === "ruim") { console.error("[warn] a.js"); process.exit(1); }' +
    ' console.error("[warn] jsxBracketSameLine is deprecated."); process.exit(0);');
  escrever(dir, '.prettierrc', '{}');
  const a = escrever(dir, 'a.js', 'bom');
  const s = { arquivosTocados: [a] };
  let quando = Date.now();
  const trocar = (texto) => { fs.writeFileSync(a, texto); quando += 5000; fs.utimesSync(a, new Date(), new Date(quando)); };
  assert.deepStrictEqual(conferir(dir, s), { motivo: null, aviso: null });
  trocar('ruim');
  assert.match(conferir(dir, s).motivo, /a\.js \(prettier\)/);
  trocar('bom');
  assert.deepStrictEqual(conferir(dir, s), { motivo: null, aviso: null });
  trocar('ruim');
  assert.match(conferir(dir, s).motivo || '', /a\.js \(prettier\)/);
}));

test('revisao g8: o que nao coube nas 15 linhas sai depois; o teto de 50 arquivos e dito', () => comPasta((dir) => {
  instalar(dir, 'eslint', 'const p = require("node:path"); console.log(JSON.stringify([{ filePath: p.resolve("a.js"), messages: ' +
    'Array.from({ length: 20 }, (_, i) => ({ severity: 2, line: 1, message: "erro " + i + " fim" })) }])); process.exit(1);');
  escrever(dir, 'eslint.config.js', '');
  const a = escrever(dir, 'a.js', 'x');
  const s = { arquivosTocados: [a] };
  assert.match(conferir(dir, s).motivo, /e mais 5/);
  fs.utimesSync(a, new Date(), new Date(Date.now() + 5000));
  const depois = conferir(dir, s).motivo;
  assert.match(depois, /erro 15 fim/);
  assert.ok(!depois.includes('erro 14 fim'), depois);
  const muitos = Array.from({ length: 60 }, (_, i) => escrever(dir, 'n' + i + '.js', 'x'));
  assert.match(conferir(dir, { arquivosTocados: muitos }).aviso || '', /10 arquivo/);
  // o que passou do teto e nenhuma ferramenta confere nao e conferencia pendente
  const textos = Array.from({ length: 60 }, (_, i) => escrever(dir, 't' + i + '.md', 'x'));
  assert.strictEqual(conferir(dir, { arquivosTocados: textos }).aviso, null);
}));

test('o achado cortado em outro arquivo sai no fecho seguinte, sem esse arquivo mudar', () => comPasta((dir) => {
  instalar(dir, 'eslint', 'const p = require("node:path"); console.log(JSON.stringify(args.filter((x) => x.endsWith(".js"))' +
    '.map((x) => ({ filePath: p.resolve(x), messages: [{ severity: 2, line: 1, message: "quebrado" }] })))); process.exit(1);');
  escrever(dir, 'eslint.config.js', '');
  const s = { arquivosTocados: Array.from({ length: 20 }, (_, i) => escrever(dir, 'n' + i + '.js', 'x')) };
  assert.match(conferir(dir, s).motivo, /e mais 5/);
  const depois = conferir(dir, s).motivo || '';
  assert.strictEqual((depois.match(/quebrado/g) || []).length, 5, depois);
  assert.deepStrictEqual(conferir(dir, s), { motivo: null, aviso: null });
}));

test('a segunda ocorrencia nova do mesmo achado no mesmo arquivo e dita', () => comPasta((dir) => {
  instalar(dir, 'eslint', 'const fs = require("node:fs"); console.log(JSON.stringify([{ filePath: require("node:path").resolve("a.js"),' +
    ' messages: fs.readFileSync("a.js", "utf8").split(",").map((n) => ({ severity: 2, line: Number(n), message: "foo sumiu" })) }]));' +
    ' process.exit(1);');
  escrever(dir, 'eslint.config.js', '');
  const a = escrever(dir, 'a.js', '3');
  const s = { arquivosTocados: [a] };
  assert.match(conferir(dir, s).motivo, /a\.js:3 /);
  const trocar = (texto, mais) => { fs.writeFileSync(a, texto); fs.utimesSync(a, new Date(), new Date(Date.now() + mais)); };
  trocar('3,80', 5000);
  assert.match(conferir(dir, s).motivo || '', /a\.js:80 /);
  trocar('3', 10000);
  assert.strictEqual(conferir(dir, s).motivo, null, 'o que sobrou ja foi dito');
}));

test('revisao g8: erro no tsconfig e conferencia que nao houve; git que falha nao libera a ferramenta', () => comPasta((dir) => {
  instalar(dir, 'tsc', 'console.log("tsconfig.json(5,5): error TS5069: Option x."); process.exit(2);');
  escrever(dir, 'tsconfig.json', '{}');
  const r = conferir(dir, { arquivosTocados: [escrever(dir, 'a.ts', 'x')] });
  assert.match(r.aviso || '', /tsc.*TS5069/);
  const repo = path.join(dir, 'repo');
  instalar(repo, 'prettier', PRETTIER);
  escrever(repo, '.prettierrc', '{}');
  const b = escrever(repo, 'a.js', 'x');
  const gitLib = require('../scripts/lib/git.js');
  const antes = [gitLib.rodar, gitLib.correr];
  let q;
  try {
    gitLib.rodar = () => ({ status: null, stdout: '', stderr: '', error: { code: 'ETIMEDOUT' } });
    gitLib.correr = () => null;
    q = lib.conferir({ arquivosTocados: [b] }, PROJETO, repo, env(dir));
  } finally { [gitLib.rodar, gitLib.correr] = antes; }
  assert.match(q.aviso || '', /prettier.*git/);
  assert.deepStrictEqual(chamadas(repo), []);
}));

test('a ocorrencia nova acima da antiga e a que se diz, e a antiga nao volta', () => comPasta((dir) => {
  // acusa cada linha com foo, como o no-undef
  instalar(dir, 'eslint', 'const m = []; require("node:fs").readFileSync("a.js", "utf8").split("\\n").forEach((l, i) => {' +
    ' if (l.includes("foo")) m.push({ severity: 2, line: i + 1, message: "foo sumiu" }); });' +
    ' console.log(JSON.stringify([{ filePath: require("node:path").resolve("a.js"), messages: m }])); process.exit(1);');
  escrever(dir, 'eslint.config.js', '');
  const a = escrever(dir, 'a.js', '\n\n\n\nfoo(1);\n');
  const s = { arquivosTocados: [a] };
  assert.match(conferir(dir, s).motivo, /a\.js:5 /);
  fs.writeFileSync(a, '\nfoo(2);\n\n\n\n  foo(1);\n');
  fs.utimesSync(a, new Date(), new Date(Date.now() + 5000));
  const m = conferir(dir, s).motivo || '';
  assert.match(m, /a\.js:2 /);
  assert.ok(!m.includes('a.js:6 '), m);
  assert.ok(!JSON.stringify(s.formatoETipo).includes('foo('), 'a linha do codigo nao vai para a memoria');
}));

test('o aviso do teto nao conta o que o prettier nao le nem a copia de estudo', () => comPasta((dir) => {
  const muitos = (pasta, fim) => Array.from({ length: 60 }, (_, i) => escrever(dir, pasta + '/n' + i + fim, 'x'));
  instalar(dir, 'prettier', '');
  escrever(dir, '.prettierrc', '{}');
  assert.strictEqual(conferir(dir, { arquivosTocados: muitos('p', '.py') }).aviso, null);
  assert.match(conferir(dir, { arquivosTocados: muitos('m', '.md') }).aviso || '', /10 arquivo/);
  const clone = path.join(dir, 'clone');
  instalar(clone, 'prettier', '');
  escrever(clone, '.prettierrc', '{}');
  const reg = pastas.registrar(clone, 'estudo', { sessao: 's' }, env(dir));
  assert.ok(reg.ok, reg.erro);
  assert.strictEqual(conferir(dir, { arquivosTocados: muitos('clone', '.md') }).aviso, null);
}));
