'use strict';
// Pendencia #105: a prova de quem usa o modulo mudado (scripts/lib/consumidores.js). A fiacao com o fecho esta no fim do
// test/fiacao.test.js; aqui, quem conta como consumidor e o que conta como teste rodado.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const comum = require('./lib/comum.js');
const { cobranca } = require('../scripts/lib/consumidores.js');

const ARQUIVOS = {
  'src/preco.ts': 'export const p = 1;\n',
  'src/carrinho.ts': 'import {\n  p\n} from "./preco.js";\n',
  'src/moeda/index.js': 'module.exports = 1;\n',
  'src/solto.js': 'module.exports = 1;\n',
  'src/usa-solto.js': "require('./solto');\n",
  'test/preco.test.ts': "import { p } from '../src/preco';\n",
  'test/carrinho.test.ts': "import '../src/carrinho';\n",
  'test/moeda.test.js': "const m = require('../src/moeda');\n"
};
let repo = null;

function montar() {
  if (repo) return repo;
  repo = comum.pasta('consumidores');
  comum.repo(repo, ARQUIVOS);
  return repo;
}

/** O motivo do fecho com `rel` editado e os comandos de teste ja rodados; `mais` troca o projeto, o estado ou o evento. */
function motivo(rel, comandos, mais) {
  const dir = montar();
  const o = mais || {};
  const s = Object.assign({ editouCodigo: true, arquivosTocados: [path.join(dir, rel)],
    recibos: (comandos || []).map(function (c) { return { comando: c, hora: new Date(Date.now() + 60000).toISOString() }; }) }, o.estado);
  const e = Object.assign({ cwd: dir, last_assistant_message: 'Pronto, a suite passou.' }, o.evento);
  return (cobranca(s, e, o.projeto || {}) || { texto: '' }).texto;
}

test('#105: cobra o teste do arquivo e o de quem o usa, cada grupo por si', () => {
  const nenhum = motivo('src/preco.ts');
  assert.match(nenhum, /"src\/preco\.ts" -> /);
  assert.ok(nenhum.indexOf('test/preco.test.ts') !== -1 && nenhum.indexOf('test/carrinho.test.ts') !== -1, nenhum);
  assert.ok(/^[\x20-\x7e\n]*$/.test(nenhum), nenhum);
  const soODele = motivo('src/preco.ts', ['npx vitest test/preco.test.ts']);
  assert.ok(soODele.indexOf('test/carrinho.test.ts') !== -1 && soODele.indexOf('test/preco.test.ts') === -1, soODele);
  assert.strictEqual(motivo('src/preco.ts', ['npx vitest test/preco.test.ts', 'cd test && npx vitest carrinho.test.ts']), '');
  assert.match(motivo('src/moeda/index.js'), /test\/moeda\.test\.js/, 'o import da pasta e o index dela');
});

test('#105: a suite inteira, a prova declarada, o teste em segundo plano e o arquivo sem teste nao cobram', () => {
  assert.strictEqual(motivo('src/preco.ts', ['npm test']), '');
  assert.strictEqual(motivo('src/solto.js'), '', 'quem o usa nao tem teste');
  assert.strictEqual(motivo('src/preco.ts', [], { projeto: { provaDePronto: 'npm test' } }), '');
  assert.notStrictEqual(motivo('src/preco.ts', [], { projeto: { provaDePronto: 'npm test', provaPorArquivoTocado: true } }), '');
  assert.strictEqual(motivo('src/preco.ts', [], { estado: { editouCodigo: false } }), '');
  assert.strictEqual(motivo('src/preco.ts', [], { evento: { last_assistant_message: 'Pronto, esta funcionando. Nao rodei os testes.' } }), '');
  const conversa = path.join(comum.temporaria('sworn-consumidores-'), 't.jsonl');
  fs.writeFileSync(conversa, JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use',
    id: 'x', name: 'Bash', input: { command: 'npm test', run_in_background: true } }] } }) + '\n');
  assert.strictEqual(motivo('src/preco.ts', [], { evento: { transcript_path: conversa } }), '');
});

test('#105: o teste que rodou antes da ultima edicao nao prova nada', () => {
  const velho = { recibos: [{ comando: 'npm test', hora: '2020-01-01T00:00:00.000Z' }] };
  assert.match(motivo('src/preco.ts', [], { estado: velho }), /preco\.test\.ts/);
});

test('#105: fora do git, a falta de resposta sai no stderr e o fecho segue', () => {
  const solta = comum.temporaria('sworn-consumidores-sem-git-');
  fs.writeFileSync(path.join(solta, 'a.js'), '');
  const escrever = process.stderr.write;
  let erro = '';
  process.stderr.write = function (t) { erro += String(t); return true; };
  let r;
  try {
    r = cobranca({ editouCodigo: true, arquivosTocados: ['a.js'] }, { cwd: solta, last_assistant_message: 'Pronto, a suite passou.' }, {});
  } finally { process.stderr.write = escrever; }
  assert.strictEqual(r, null);
  assert.match(erro, /o git grep saiu com 128: .*confira voce/);
});

test('#105: o comando longo em segundo plano e o nome que so termina igual nao provam', () => {
  const conversa = (eventos) => {
    const t = path.join(comum.temporaria('sworn-consumidores-'), 't.jsonl');
    fs.writeFileSync(t, eventos.map((c, i) => JSON.stringify({ type: 'assistant', message: { role: 'assistant',
      content: [{ type: 'tool_use', id: 'x' + i, name: c[0], input: c[1] }] } })).join('\n') + '\n');
    return { evento: { transcript_path: t } };
  };
  const fundo = (command) => ['Bash', { command: command, run_in_background: true }];
  assert.match(motivo('src/preco.ts', [], conversa([fundo('npx vitest test/outro.test.ts ' + '-u '.repeat(120))])),
    /preco\.test\.ts/, 'o segundo plano vem inteiro: o tamanho nao e prova');
  assert.match(motivo('src/preco.ts', ['npx vitest test/meu-preco.test.ts test/meu-carrinho.test.ts']), /test\/preco\.test\.ts/);
  assert.match(motivo('src/preco.ts', ['npx vitest outra/preco.test.ts outra/carrinho.test.ts']), /test\/preco\.test\.ts/);
  const editar = ['Edit', { file_path: path.join(montar(), 'src/preco.ts'), old_string: 'a', new_string: 'b' }];
  assert.match(motivo('src/preco.ts', [], conversa([fundo('npm test'), editar])), /preco\.test\.ts/,
    'o teste lancado antes da edicao nao prova');
  assert.strictEqual(motivo('src/preco.ts', [], conversa([editar, fundo('npm test')])), '');
});

test('#105: passou de 5 arquivos sem prova, a mensagem diz quantos ficaram de fora', () => {
  const dir = comum.pasta('consumidores-muitos');
  const arquivos = {};
  for (let i = 0; i < 8; i++) {
    arquivos['src/m' + i + '.js'] = 'module.exports = 1;\n';
    arquivos['test/m' + i + '.test.js'] = "require('../src/m" + i + "');\n";
  }
  comum.repo(dir, arquivos);
  const r = cobranca({ editouCodigo: true, arquivosTocados: Object.keys(arquivos).filter((a) => a.startsWith('src/')) },
    { cwd: dir, last_assistant_message: 'Pronto, a suite passou.' }, {});
  assert.match(r.texto, /e mais 3 arquivo/);
  assert.strictEqual(r.cobrados.length, 5, 'os que nao foram ditos sao cobrados depois');
});

test('#105: o caminho do Git Bash e o que vem de variavel tambem citam o teste', () => {
  const raiz = montar().replace(/\\/g, '/').replace(/^([A-Za-z]):/, '/$1');
  const nos = (pre) => ['npx vitest ' + pre + '/test/preco.test.ts ' + pre + '/test/carrinho.test.ts'];
  assert.strictEqual(motivo('src/preco.ts', nos(raiz)), '');
  assert.strictEqual(motivo('src/preco.ts', nos('"$PWD"')), '');
});

test('#105: o teste de mesmo nome na raiz nao prova o da pasta, e o caminho com parenteses entre aspas prova', () => {
  const dir = comum.pasta('consumidores-nomes');
  comum.repo(dir, { 'src/a.js': 'module.exports = 1;\n', 'test/a.test.js': "require('../src/a');\n", 'a.test.js': '1;\n',
    'app/(auth)/b.js': 'module.exports = 1;\n', 'app/(auth)/b.test.js': "require('./b');\n" });
  const cobra = (rel, comando) => (cobranca({ editouCodigo: true, arquivosTocados: [path.join(dir, rel)],
    recibos: [{ comando: comando, hora: new Date(Date.now() + 60000).toISOString() }] },
  { cwd: dir, last_assistant_message: 'Pronto, a suite passou.' }, {}) || { texto: '' }).texto;
  assert.match(cobra('src/a.js', 'node --test a.test.js'), /test\/a\.test\.js/);
  assert.strictEqual(cobra('src/a.js', 'cd test && node --test a.test.js'), '');
  assert.strictEqual(cobra('src/a.js', 'node --test test/a.test.js'), '');
  assert.strictEqual(cobra('app/(auth)/b.js', 'npx vitest "app/(auth)/b.test.js"'), '');
});

test('#105: na duvida sobre a pasta a prova vale; o -c de cor ou de comando nao e troca de pasta', () => {
  const dir = comum.pasta('consumidores-pasta');
  comum.repo(dir, { 'packages/a/index.js': 'module.exports = 1;\n', 'packages/a/test/index.test.js': "require('../index');\n",
    'test/index.test.js': '1;\n' });
  const cobra = (comando, cwd) => (cobranca({ editouCodigo: true, arquivosTocados: [path.join(dir, 'packages/a/index.js')],
    recibos: [{ comando: comando, hora: new Date(Date.now() + 60000).toISOString() }] },
  { cwd: cwd || dir, last_assistant_message: 'Pronto, a suite passou.' }, {}) || { texto: '' }).texto;
  for (const c of ['mocha -c test/index.test.js', 'bash -c "node --test test/index.test.js"', 'npx tsx --test test/index.test.js']) {
    assert.match(cobra(c), /packages\/a\/test/, c);
  }
  for (const c of ['node --test $PKG/test/index.test.js', 'pnpm --filter a exec node --test test/index.test.js',
    'npm exec -w a -- node --test test/index.test.js', 'pnpm --dir packages/a exec node --test test/index.test.js']) {
    assert.strictEqual(cobra(c), '', c);
  }
  fs.mkdirSync(path.join(dir, '.claude/sworn'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude/sworn/projeto.json'), '{}');
  assert.strictEqual(cobra('node --test test/index.test.js', path.join(dir, 'packages/a')), '', 'o shell ja estava na pasta');
});
