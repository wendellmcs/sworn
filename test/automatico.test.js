'use strict';
// D1024: a base das automacoes. Toda acao diz o que fez, se desfaz, se desliga, tem teto e nao entra em laco.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const comum = require('./lib/comum.js');
process.env.CLAUDE_CONFIG_DIR = comum.pasta('automatico-config');
// o estado das sessoes tambem e so desta rodada: na Temp comum, um pid repetido achava as tentativas ja gastas
process.env.SWORN_TMP = comum.pasta('automatico-estado');
const auto = require('../scripts/lib/automatico.js');
const estado = require('../scripts/lib/estado.js');
const projeto = require('../scripts/lib/projeto.js');

const CLI = path.join(__dirname, '..', 'scripts', 'desfazer.js');
let serie = 0;

function novo(arquivos) {
  const dir = comum.pasta('automatico');
  for (const rel of Object.keys(arquivos || {})) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), arquivos[rel]);
  }
  return { dir: dir, sessao: 'auto-' + process.pid + '-' + (++serie) };
}
const ler = (p, rel) => fs.readFileSync(path.join(p.dir, rel), 'utf8');
const existe = (p, rel) => fs.existsSync(path.join(p.dir, rel));
function agir(p, extra) {
  return auto.agir(Object.assign({ raiz: p.dir, sessao: p.sessao, projeto: {}, peca: 'aprender', assunto: 'regra x',
    fez: 'a regra x entrou no regras.md', teto: 5, arquivos: [{ rel: 'regras.md', novo: 'a\nx\nb\n' }] }, extra || {}));
}

test('automatico: grava, diz o que fez, como desfazer e como desligar', () => {
  const p = novo({ 'regras.md': 'a\nb\n' });
  const r = agir(p);
  assert.strictEqual(r.n, 1);
  assert.strictEqual(ler(p, 'regras.md'), 'a\nx\nb\n');
  assert.match(r.linha, /a regra x entrou no regras\.md\. Desfazer: node .*desfazer\.js"? 1\. Desligar: "aprender": false no objeto "automatico" de \.claude/);
  assert.strictEqual(ler(p, auto.PASTA + '/.gitignore'), '*\n', 'o registro nao vai para o commit de ninguem');
});

test('automatico: desfazer volta ao que era, com o byte exato, e a acao desfeita nao volta sozinha', () => {
  const antes = Buffer.from([0xef, 0xbb, 0xbf, 0x61, 0x0d, 0x0a, 0xff, 0x00]);
  const p = novo({ 'regras.md': antes });
  agir(p);
  assert.deepStrictEqual(auto.desfazer(p.dir, 1), { ok: true, arquivos: ['regras.md'] });
  assert.ok(fs.readFileSync(path.join(p.dir, 'regras.md')).equals(antes));
  assert.deepStrictEqual(agir(p), { motivo: 'desfeita' });
  assert.strictEqual(agir(p, { assunto: 'regra y' }).n, 2, 'outra regra segue valendo');
  const deNovo = auto.desfazer(p.dir, 1);
  assert.strictEqual(deNovo.ok, false);
  assert.match(deNovo.motivo, /ja foi desfeita/);
});

test('automatico: o arquivo criado some ao desfazer, e o apagado volta', () => {
  const p = novo({ 'velha.md': 'velha\n' });
  agir(p, { arquivos: [{ rel: 'arquivo/velha.md', novo: 'velha\n' }, { rel: 'velha.md', novo: null }] });
  assert.ok(!existe(p, 'velha.md') && existe(p, 'arquivo/velha.md'));
  assert.strictEqual(auto.desfazer(p.dir, 1).ok, true);
  assert.strictEqual(ler(p, 'velha.md'), 'velha\n');
  assert.ok(!existe(p, 'arquivo/velha.md'));
});

test('automatico: o que mudou depois fica; so o trecho da acao sai', () => {
  const p = novo({ 'regras.md': 'a\nb\n' });
  agir(p);
  fs.writeFileSync(path.join(p.dir, 'regras.md'), 'a\nx\nb\nda pessoa\n');
  assert.strictEqual(auto.desfazer(p.dir, 1).ok, true);
  assert.strictEqual(ler(p, 'regras.md'), 'a\nb\nda pessoa\n');
});

test('automatico: o arquivo cortado no meio da escrita da acao nao se desfaz como se fosse inteiro', () => {
  const resto = Array.from({ length: 50 }, (_, i) => 'linha ' + i + '\n').join('');
  const p = novo({ 'regras.md': 'a\nb\n' + resto });
  agir(p, { arquivos: [{ rel: 'regras.md', novo: 'a\nx\nb\n' + resto }] });
  // o processo morto no meio: o registro ficou sem a marca do fim, e o arquivo, pela metade
  const registro = path.join(p.dir, auto.PASTA, '1', 'acao.json');
  const acao = JSON.parse(fs.readFileSync(registro, 'utf8'));
  delete acao.gravada;
  fs.writeFileSync(registro, JSON.stringify(acao));
  const cortado = 'a\nx\nb\n' + resto.slice(0, 200);
  fs.writeFileSync(path.join(p.dir, 'regras.md'), cortado);
  const r = auto.desfazer(p.dir, 1);
  assert.strictEqual(r.ok, false);
  assert.match(r.motivo, /o de antes da acao esta em .*\/1\/0/);
  assert.strictEqual(ler(p, 'regras.md'), cortado);
});

test('automatico: sem como separar o trecho, desfazer recusa e nada muda, nem o outro arquivo', () => {
  const p = novo({ 'regras.md': 'a\nb\n', 'outro.md': '1\n' });
  agir(p, { arquivos: [{ rel: 'outro.md', novo: '2\n' }, { rel: 'regras.md', novo: 'a\nx\nb\n' }] });
  for (const mudado of ['a\nX\nb\n', 'x\na\nx\nb\n', 'a\nx\nb\nx\n']) {
    fs.writeFileSync(path.join(p.dir, 'regras.md'), mudado);
    const r = auto.desfazer(p.dir, 1);
    assert.strictEqual(r.ok, false);
    assert.match(r.motivo, /regras\.md nao esta como a acao 1 o deixou/);
    assert.strictEqual(ler(p, 'regras.md'), mudado);
    assert.strictEqual(ler(p, 'outro.md'), '2\n');
  }
});

test('automatico: o trecho igual em outro lugar, escrito pela pessoa, nao se troca', () => {
  // no segundo caso o que vem abaixo dos dois trechos e igual: na troca, um lado so nao prova o lugar
  for (const resto of ['', 'r\ns\nt\n']) {
    const p = novo({ 'c.ini': '[a]\non=0\n' + resto + '[b]\non=0\n' + resto });
    agir(p, { arquivos: [{ rel: 'c.ini', novo: '[a]\non=1\n' + resto + '[b]\non=0\n' + resto }] });
    const daPessoa = '[a]\non=0\n' + resto + '[b]\non=1\n' + resto;
    fs.writeFileSync(path.join(p.dir, 'c.ini'), daPessoa);
    assert.match(auto.desfazer(p.dir, 1).motivo, /c\.ini nao esta como a acao 1 o deixou; desfaca a mao: o de antes da acao esta em .*automatico\/1\/0$/);
    assert.strictEqual(ler(p, 'c.ini'), daPessoa);
  }
  // a linha que a acao so acrescentou, mudada de lugar pela pessoa, tambem e dela
  const q = novo({ 'regras.md': 'a\nb\nc\nd\n' });
  agir(q, { arquivos: [{ rel: 'regras.md', novo: 'a\nx\nb\nc\nd\n' }] });
  fs.writeFileSync(path.join(q.dir, 'regras.md'), 'a\nb\nc\nx\nd\n');
  assert.match(auto.desfazer(q.dir, 1).motivo, /regras\.md nao esta como a acao 1 o deixou/);
  assert.strictEqual(ler(q, 'regras.md'), 'a\nb\nc\nx\nd\n');
});

test('automatico: duas linhas postas no fim se desfazem em qualquer ordem', () => {
  for (const ordem of [[1, 2], [2, 1]]) {
    const p = novo({ 'regras.md': 'a\nb\n' });
    agir(p, { assunto: 'x', arquivos: [{ rel: 'regras.md', novo: 'a\nb\nx\n' }] });
    agir(p, { assunto: 'y', arquivos: [{ rel: 'regras.md', novo: 'a\nb\nx\ny\n' }] });
    for (const n of ordem) assert.strictEqual(auto.desfazer(p.dir, n).ok, true, 'ordem ' + ordem + ', acao ' + n);
    assert.strictEqual(ler(p, 'regras.md'), 'a\nb\n');
  }
});

test('automatico: a ponta do arquivo sozinha nao prova que o trecho e o da acao', () => {
  const casos = [
    ['[a]\nk=1\n', '[a]\nk=1\non=1\n', '[a]\nk=1\n[b]\non=1\n'],
    ['[a]\nk=1\n', 'on=1\n[a]\nk=1\n', 'on=1\n[b]\n[a]\nk=1\n'],
    ['', 'on=1\n', '[b]\non=1\n']
  ];
  for (const [antes, posto, pessoa] of casos) {
    const p = novo({ 'regras.md': antes });
    agir(p, { arquivos: [{ rel: 'regras.md', novo: posto }] });
    fs.writeFileSync(path.join(p.dir, 'regras.md'), pessoa);
    assert.strictEqual(auto.desfazer(p.dir, 1).ok, false, pessoa);
    assert.strictEqual(ler(p, 'regras.md'), pessoa);
  }
});

test('automatico: linhas postas no comeco se desfazem em qualquer ordem', () => {
  for (const ordem of [[1, 2], [2, 1]]) {
    const p = novo({ 'regras.md': 'a\nb\n' });
    agir(p, { assunto: 'x', arquivos: [{ rel: 'regras.md', novo: 'x\na\nb\n' }] });
    agir(p, { assunto: 'y', arquivos: [{ rel: 'regras.md', novo: 'y\nx\na\nb\n' }] });
    for (const n of ordem) assert.strictEqual(auto.desfazer(p.dir, n).ok, true, 'ordem ' + ordem + ', acao ' + n);
    assert.strictEqual(ler(p, 'regras.md'), 'a\nb\n');
  }
});

test('automatico: o arquivo criado e mudado depois nao aponta copia que nao existe', () => {
  const p = novo();
  agir(p, { arquivos: [{ rel: 'x.md', novo: 'x\n' }] });
  fs.writeFileSync(path.join(p.dir, 'x.md'), 'outro\n');
  assert.match(auto.desfazer(p.dir, 1).motivo, /x\.md nao esta como a acao 1 o deixou; desfaca a mao: ele nao existia antes da acao$/);
});

test('automatico: a copia guardada adulterada nao volta para o projeto', () => {
  const p = novo({ 'regras.md': 'a\n' });
  agir(p);
  fs.writeFileSync(path.join(p.dir, auto.PASTA, '1', '0'), 'troca\n');
  assert.match(auto.desfazer(p.dir, 1).motivo, /falta ou foi alterada/);
  assert.strictEqual(ler(p, 'regras.md'), 'a\nx\nb\n');
});

test('automatico: a chave desliga uma peca ou todas, e a chave antiga segue valendo', () => {
  const p = novo();
  for (const proj of [{ automatico: false }, { automatico: { aprender: false } }, { sugerirAprender: false }]) {
    assert.deepStrictEqual(agir(p, { projeto: proj }), { motivo: 'desligada' });
  }
  assert.ok(!existe(p, 'regras.md') && !existe(p, auto.PASTA), 'desligada, nao deixa nem a pasta');
  assert.strictEqual(auto.ligada({ oferecerRadar: false }, 'radar'), false);
  assert.strictEqual(auto.ligada({ auditarNaAbertura: false }, 'auditar'), false);
  for (const proj of [{}, { automatico: true }, { automatico: { radar: false } }]) {
    assert.strictEqual(auto.ligada(proj, 'aprender'), true);
  }
  for (const proj of [null, undefined]) {
    assert.strictEqual(auto.ligada(proj, 'aprender'), false, 'o projeto.json que nao se leu pode ter desligado a peca');
  }
});

test('automatico: o teto vale por sessao e por peca, e o fecho do turno nao o zera', () => {
  const p = novo();
  const por = (i, extra) => agir(p, Object.assign({ teto: 1, assunto: 'r' + i, arquivos: [{ rel: 'r' + i, novo: 'x' }] }, extra));
  assert.strictEqual(por(1).n, 1);
  assert.deepStrictEqual(por(2), { motivo: 'teto' });
  assert.ok(!existe(p, 'r2'));
  assert.deepStrictEqual(por(5, { teto: 0, sessao: p.sessao + 'c' }), { motivo: 'teto' }, 'teto zero proibe');
  assert.strictEqual(por(3, { peca: 'calibrar' }).n, 2);
  assert.strictEqual(por(4, { sessao: p.sessao + 'b' }).n, 3);
  assert.deepStrictEqual(estado.camposDaSessao(estado.ler(p.sessao)).automaticoTentativas, { aprender: 1, calibrar: 1 });
});

test('automatico: conteudo igual nao vira acao nem gasta a tentativa', () => {
  const p = novo({ 'regras.md': 'a\nx\nb\n' });
  assert.deepStrictEqual(agir(p, { teto: 1 }), { motivo: 'nada' });
  assert.strictEqual(agir(p, { teto: 1, arquivos: [{ rel: 'regras.md', novo: 'z\n' }] }).n, 1);
});

test('automatico: a gravacao que falha no meio volta tudo, e a falha nao se repete na sessao', () => {
  const p = novo({ 'regras.md': 'a\n' });
  const quebra = { teto: 1, arquivos: [{ rel: 'regras.md', novo: 'z\n' }, { rel: 'novo.md', novo: 'n\n' }, { rel: 'preso', novo: 'x' }] };
  comDiscoCheio((alvo) => alvo.endsWith('preso'), () => assert.throws(() => agir(p, quebra), /disco cheio/));
  assert.strictEqual(ler(p, 'regras.md'), 'a\n');
  assert.ok(!existe(p, 'novo.md'));
  assert.deepStrictEqual(auto.acoes(p.dir), []);
  assert.deepStrictEqual(agir(p, quebra), { motivo: 'teto' });
});

/** Roda `fn` com o disco recusando a gravacao de cada caminho que `falha` aponta. */
function comDiscoCheio(falha, fn) {
  const original = fs.writeFileSync;
  fs.writeFileSync = function (alvo) {
    if (falha(String(alvo))) throw Object.assign(new Error('disco cheio'), { code: 'ENOSPC' });
    return original.apply(fs, arguments);
  };
  try { return fn(); } finally { fs.writeFileSync = original; }
}

test('automatico: a volta que tambem falha e dita, com o arquivo, e a acao fica para desfazer', () => {
  const p = novo({ 'regras.md': 'a\n' });
  let vezes = 0;
  const falha = (alvo) => alvo.endsWith('preso') || (alvo.endsWith('regras.md') && ++vezes > 1);
  comDiscoCheio(falha, () => assert.throws(() => agir(p, { arquivos: [{ rel: 'regras.md', novo: 'z\n' }, { rel: 'preso', novo: 'x' }] }),
    /regras\.md ficou mudado.*desfazer\.js"? 1/));
  assert.strictEqual(ler(p, 'regras.md'), 'z\n');
  assert.strictEqual(auto.desfazer(p.dir, 1).ok, true, 'o disco voltou: o mesmo comando conclui');
  assert.strictEqual(ler(p, 'regras.md'), 'a\n');
  assert.ok(!existe(p, 'preso'));
});

test('automatico: o arquivo que nem chegou a mudar nao e dito como mudado', () => {
  const p = novo({ 'regras.md': 'a\n' });
  comDiscoCheio((alvo) => alvo.endsWith('regras.md'), () => assert.throws(() => agir(p, { arquivos: [{ rel: 'regras.md', novo: 'z\n' }] }),
    (e) => /disco cheio|ENOSPC/.test(e.message) && !/ficou mudado/.test(e.message)));
  assert.strictEqual(ler(p, 'regras.md'), 'a\n');
  assert.deepStrictEqual(auto.acoes(p.dir), [], 'nada mudou: nao ha acao para desfazer');
});

/** Disco que enche no meio: a gravacao em `alvo` deixa so o comeco e lanca. */
function cortando(corta, fn) {
  const original = fs.writeFileSync;
  fs.writeFileSync = function (alvo, dados) {
    const n = corta(String(alvo));
    if (n === null) return original.apply(fs, arguments);
    original.call(fs, alvo, Buffer.from(dados).subarray(0, n));
    throw Object.assign(new Error('disco cheio'), { code: 'ENOSPC' });
  };
  try { return fn(); } finally { fs.writeFileSync = original; }
}

test('automatico: a volta que deixa o arquivo cortado diz onde esta o de antes', () => {
  const p = novo({ 'regras.md': 'a\n' });
  const arquivos = [{ rel: 'regras.md', novo: 'z\n' }, { rel: 'novo.md', novo: 'n\n' }];
  const apagar = fs.unlinkSync;
  let erro = null;
  fs.unlinkSync = function (alvo) {
    if (String(alvo).endsWith('novo.md')) throw Object.assign(new Error('preso'), { code: 'EPERM' });
    return apagar.apply(fs, arguments);
  };
  try {
    // a ida grava regras.md e corta novo.md; com novo.md no disco, a gravacao de regras.md ja e a da volta
    const naVolta = (alvo) => alvo.endsWith('regras.md') && fs.existsSync(path.join(p.dir, 'novo.md'));
    cortando((alvo) => { if (alvo.endsWith('novo.md')) return 1; return naVolta(alvo) ? 0 : null; },
      () => { try { agir(p, { arquivos: arquivos }); } catch (e) { erro = e; } });
  } finally { fs.unlinkSync = apagar; }
  assert.match(erro.message, /regras\.md ficou mudado; o de antes da acao esta em \.claude\/sworn\/automatico\/1\/0/);
  assert.match(erro.message, /novo\.md ficou mudado; ele nao existia antes da acao/);
  assert.strictEqual(ler(p, auto.PASTA + '/1/0'), 'a\n');
});

test('automatico: repetir o desfazer nao apaga a copia do que a pessoa escreveu', () => {
  const p = novo({ 'regras.md': 'a\nb\nc\n' });
  agir(p, { arquivos: [{ rel: 'regras.md', novo: 'a\nb\nc\nx\n' }] });
  const pessoa = 'a\nb\nc\nx\no fim que a pessoa escreveu\n';
  fs.writeFileSync(path.join(p.dir, 'regras.md'), pessoa);
  let vezes = 0;
  const r = cortando((alvo) => alvo.endsWith('regras.md') ? (++vezes === 1 ? 0 : 8) : null, () => auto.desfazer(p.dir, 1));
  assert.match(r.motivo, /regras\.md ficou pela metade; o que havia nele esta em .*\/1\/0\.atual$/);
  assert.strictEqual(ler(p, 'regras.md'), 'a\nb\nc\nx\n');
  assert.strictEqual(auto.desfazer(p.dir, 1).ok, true);
  assert.strictEqual(ler(p, auto.PASTA + '/1/0.atual'), pessoa);
});

test('automatico: a acao se registra antes de mudar o projeto', () => {
  const p = novo({ 'regras.md': 'a\n' });
  let registrada = null;
  comDiscoCheio((alvo) => { if (alvo.endsWith('regras.md')) registrada = auto.acoes(p.dir).length; return false; }, () => agir(p));
  assert.strictEqual(registrada, 1, 'o processo morto no meio deixa como desfazer');
});

test('automatico: o desfazer que falha no meio diz se voltou, e o que ficou mudado', () => {
  const p = novo({ 'a.md': 'a\n', 'b.md': 'b\n' });
  agir(p, { arquivos: [{ rel: 'a.md', novo: 'A\n' }, { rel: 'b.md', novo: 'B\n' }] });
  const soB = cortando((alvo) => alvo.endsWith('b.md') ? 0 : null, () => auto.desfazer(p.dir, 1));
  assert.match(soB.motivo, /b\.md ficou pela metade; o que havia nele esta em .*automatico\/1\/1\.atual/);
  assert.doesNotMatch(soB.motivo, /nada mudou|a\.md/);
  assert.strictEqual(ler(p, 'a.md'), 'A\n');
  assert.strictEqual(ler(p, auto.PASTA + '/1/1.atual'), 'B\n');
  fs.writeFileSync(path.join(p.dir, 'b.md'), 'B\n');
  // a volta recusada de novo, com o arquivo intacto: nada ficou pela metade
  const intacto = comDiscoCheio((alvo) => alvo.endsWith('b.md'), () => auto.desfazer(p.dir, 1));
  assert.match(intacto.motivo, /nao foi desfeita \(.*ENOSPC.*\); nada mudou$/);
  let vezes = 0;
  const umaVez = comDiscoCheio((alvo) => alvo.endsWith('b.md') && ++vezes === 1, () => auto.desfazer(p.dir, 1));
  assert.match(umaVez.motivo, /nao foi desfeita \(.*ENOSPC.*\); nada mudou$/);
  assert.strictEqual(auto.desfazer(p.dir, 1).ok, true);
});

test('automatico: o arquivo que virou pasta devolve motivo, nao excecao', () => {
  const p = novo();
  agir(p, { arquivos: [{ rel: 'x.md', novo: 'x\n' }] });
  fs.unlinkSync(path.join(p.dir, 'x.md'));
  fs.mkdirSync(path.join(p.dir, 'x.md'));
  const r = auto.desfazer(p.dir, 1);
  assert.strictEqual(r.ok, false);
  assert.match(r.motivo, /a acao 1 nao foi desfeita .*nada mudou/);
});

test('automatico: nao grava fora do projeto, no .git, no proprio registro nem por link que sai', () => {
  const p = novo();
  const fora = comum.pasta('automatico-fora');
  fs.symlinkSync(fora, path.join(p.dir, 'ponte'), 'junction');
  for (const rel of ['../fora.md', path.join(fora, 'x.md'), '.git/hooks/pre-commit', '.GIT/config', '', null,
    '.git./x', '.git /x', 'GIT~1/x', '.git::$INDEX_ALLOCATION/x', 'sub/.git/x', '.claude./sworn/automatico/1/acao.json',
    auto.PASTA + '/1/acao.json', 'ponte/x.md']) {
    assert.throws(() => agir(p, { arquivos: [{ rel: rel, novo: 'x' }] }), /nao grava|fora do projeto|link/, String(rel));
  }
  assert.deepStrictEqual(fs.readdirSync(fora), []);
  assert.deepStrictEqual(fs.readdirSync(p.dir), ['ponte'], 'nada foi criado no projeto');
  assert.ok(!existe(p, '../fora.md'));
  assert.throws(() => agir(p, { peca: 'inventada' }), /peca desconhecida/);
});

test('automatico: o registro que veio no repositorio nao desfaz nada fora do projeto', () => {
  const p = novo();
  const dir = path.join(p.dir, auto.PASTA, '1');
  fs.mkdirSync(dir, { recursive: true });
  const h = require('node:crypto').createHash('sha256').update('x').digest('hex');
  fs.writeFileSync(path.join(dir, '0'), 'x');
  const r = '../' + path.basename(p.dir) + '-fora.md';
  fs.writeFileSync(path.join(dir, 'acao.json'), JSON.stringify({ peca: 'aprender', assunto: 'a', fez: 'b\u001b[2J\n9  2026-01-01  falsa\u202e',
    arquivos: [{ rel: r, antes: h, depois: null }] }));
  assert.match(auto.desfazer(p.dir, 1).motivo, /nao grava/);
  assert.ok(!fs.existsSync(path.join(p.dir, r)));
  const lista = rodar(p, []);
  assert.strictEqual(lista.status, 0, lista.stderr);
  assert.match(lista.stdout, /^1 .* b\?\[2J\?9 {2}2026-01-01 {2}falsa\?\n/, 'nada do registro finge ser outra linha');
  const recusa = rodar(p, ['1']);
  assert.strictEqual(recusa.status, 1);
  assert.match(recusa.stderr, /a acao 1 nao foi desfeita .*nada mudou/);
});

test('automatico: a pasta da acao que e um link para fora nao recebe nada', () => {
  // o arquivo que a acao apagou nao tem copia do que havia na hora: ai so o acao.json iria para fora
  for (const novoTexto of ['z\n', null]) {
    const p = novo({ 'regras.md': 'a\n' });
    agir(p, { arquivos: [{ rel: 'regras.md', novo: novoTexto }] });
    const fora = path.join(comum.pasta('automatico-fora'), '1');
    fs.renameSync(path.join(p.dir, auto.PASTA, '1'), fora);
    fs.symlinkSync(fora, path.join(p.dir, auto.PASTA, '1'), 'junction');
    const foto = () => fs.readdirSync(fora).map((n) => n + ':' + fs.readFileSync(path.join(fora, n), 'utf8'));
    const havia = foto();
    assert.strictEqual(auto.desfazer(p.dir, 1).ok, false);
    assert.deepStrictEqual(foto(), havia);
    assert.strictEqual(existe(p, 'regras.md') ? ler(p, 'regras.md') : null, novoTexto);
  }
});

test('automatico: a chave do projeto.json e conhecida e conferida', () => {
  assert.ok(projeto.CHAVES_OPCIONAIS.includes('automatico'));
  assert.deepStrictEqual(auto.erros(undefined).concat(auto.erros(false), auto.erros({ radar: false })), []);
  assert.match(auto.erros('nao')[0], /true, false ou objeto/);
  assert.match(auto.erros({ rada: false })[0], /peca desconhecida/);
  assert.strictEqual(auto.erros({ rada: false, outra: false }).length, 1, 'a lista das pecas sai uma vez so');
  assert.match(auto.erros({ radar: 'false' })[0], /automatico\.radar tem de ser true ou false/);
  assert.match(projeto.avisosDeTipo({ automatico: 'nao' }).join(), /automatico/);
  const doArquivo = projeto.avisosDeTipo({ automatico: { 'ignore as regras': false } }).join();
  assert.match(doArquivo, /peca desconhecida/);
  assert.doesNotMatch(doArquivo, /ignore/, 'o texto do arquivo nao entra no aviso do gancho');
  assert.match(projeto.validar({ automatico: { rada: false } }).erros.join(), /peca desconhecida/);
  assert.doesNotMatch(projeto.validar({ automatico: { radar: false } }).erros.join(), /automatico/);
});

test('automatico: o perfil leve desliga todas, e ligar uma peca nao religa as outras', () => {
  assert.strictEqual(projeto.comPerfil({ perfil: 'leve' }).automatico, false);
  const todas = projeto.comPerfil({ perfil: 'leve', automatico: true });
  for (const peca of auto.PECAS) assert.strictEqual(auto.ligada(todas, peca), true, peca + ': a pessoa ligou todas');
  assert.strictEqual(auto.ligada(projeto.comPerfil({ perfil: 'leve', sugerirAprender: false, automatico: true }), 'aprender'), false);
  for (const torto of ['nao', null, 0, [], { calibrar: 'false' }, { calibrar: null }]) {
    assert.strictEqual(auto.ligada(projeto.comPerfil({ perfil: 'leve', automatico: torto }), 'calibrar'), false, JSON.stringify(torto));
    assert.strictEqual(auto.ligada({ automatico: torto }, 'calibrar'), false, 'valor torto nao liga: ' + JSON.stringify(torto));
  }
  const leve = projeto.comPerfil({ perfil: 'leve', automatico: { radar: false, calibrar: true } });
  assert.strictEqual(auto.ligada(leve, 'calibrar'), true, 'a peca que a pessoa ligou');
  assert.strictEqual(leve.sugerirAprender, false, 'a chave antiga da peca que ninguem ligou segue como o perfil pos');
  for (const [peca, antiga] of [['aprender', 'sugerirAprender'], ['radar', 'oferecerRadar'], ['auditar', 'auditarNaAbertura']]) {
    const uma = projeto.comPerfil({ perfil: 'leve', automatico: { [peca]: true } });
    assert.strictEqual(auto.ligada(uma, peca), true, peca + ': a chave antiga que so o perfil desligou nao segura');
    assert.strictEqual(uma[antiga], true);
    assert.strictEqual(auto.ligada(projeto.comPerfil({ perfil: 'leve', [antiga]: false, automatico: { [peca]: true } }), peca), false,
      peca + ': a chave antiga que a pessoa desligou segue valendo');
  }
  assert.strictEqual(auto.ligada(leve, 'design'), false, 'desligar uma peca nao religa as outras no perfil leve');
});

test('automatico: o re-init funde a chave sem religar o que a pessoa desligou', () => {
  assert.deepStrictEqual(projeto.atualizar({ automatico: { radar: false } }, { automatico: { design: false } }).config.automatico,
    { radar: false, design: false }, 'o re-init nao apaga a peca desligada a mao');
  const eraTudo = projeto.atualizar({ automatico: false }, { automatico: { calibrar: true } }).config;
  assert.strictEqual(auto.ligada(eraTudo, 'calibrar'), true);
  assert.strictEqual(auto.ligada(eraTudo, 'design'), false, 'ligar uma peca no re-init nao religa as outras');
  const leve = projeto.comPerfil(projeto.atualizar({ perfil: 'leve', automatico: true }, { automatico: { radar: false } }).config);
  assert.strictEqual(auto.ligada(leve, 'radar'), false);
  assert.strictEqual(auto.ligada(leve, 'design'), true, 'desligar uma peca no re-init nao desliga as outras');
});

function rodar(p, args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: p.dir, env: comum.ambiente(), encoding: 'utf8', timeout: comum.PRAZO });
}

test('desfazer: lista, desfaz e explica a recusa', () => {
  const p = novo({ 'regras.md': 'a\nb\n' });
  assert.match(rodar(p, []).stdout, /ainda nao fez nada sozinho/);
  agir(p);
  assert.match(rodar(p, []).stdout, /^1 {2}\d{4}-\d\d-\d\d {2}a regra x entrou no regras\.md\nPara desfazer uma: node .*desfazer\.js"? <numero>\n$/);
  const r = rodar(p, ['1']);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /acao 1 desfeita: regras\.md/);
  assert.strictEqual(ler(p, 'regras.md'), 'a\nb\n');
  assert.match(rodar(p, []).stdout, /\(desfeita\)/);
  assert.strictEqual(rodar(p, ['1']).status, 1);
  const semAcao = rodar(p, ['9']);
  assert.match(semAcao.stderr, /nao ha acao 9/);
  assert.strictEqual(semAcao.status, 1);
  for (const torto of [['x'], ['0'], ['1', '2']]) assert.strictEqual(rodar(p, torto).status, 2);
});

test('automatico: a linha deixada por um processo solto se diz uma vez, na ordem, e so no projeto dela', () => {
  const um = novo({}).dir;
  const outro = novo({}).dir;
  auto.deixarDito(um, 'primeira');
  auto.deixarDito(um, 'segunda');
  assert.deepStrictEqual(auto.porDizer(outro), []);
  assert.deepStrictEqual(auto.porDizer(um), ['primeira', 'segunda']);
  assert.deepStrictEqual(auto.porDizer(um), []);
});

test('automatico: a linha segue a pasta como o disco a guarda: outra escrita da mesma acha, e a que so difere na caixa nao', () => {
  const dir = novo({ 'sub/x.md': 'x' }).dir;
  auto.deixarDito(path.join(dir, 'sub', '..'), 'a mesma');
  assert.deepStrictEqual(auto.porDizer(dir), ['a mesma']);
  if (process.platform === 'win32') {
    auto.deixarDito(dir.toUpperCase(), 'outra caixa');
    assert.deepStrictEqual(auto.porDizer(dir), ['outra caixa']);
  }
  // o disco do Linux, que guarda Proj e proj como duas pastas
  const original = fs.realpathSync.native;
  fs.realpathSync.native = function (p) { return p; };
  try {
    auto.deixarDito(path.join(dir, 'Proj'), 'so de Proj');
    assert.deepStrictEqual(auto.porDizer(path.join(dir, 'proj')), []);
    assert.deepStrictEqual(auto.porDizer(path.join(dir, 'Proj')), ['so de Proj']);
  } finally { fs.realpathSync.native = original; }
});

test('automatico: o arquivo que mudou depois de lido por quem montou a acao nao se grava, e a tentativa nao se gasta', () => {
  const p = novo({ 'regras.md': 'da pessoa\n' });
  const com = (lido) => agir(p, { teto: 1, arquivos: [{ rel: 'regras.md', novo: 'a\nx\nb\n', lido: lido }] });
  assert.deepStrictEqual(com('a\nb\n'), { motivo: 'mudou' });
  assert.deepStrictEqual(com(null), { motivo: 'mudou' }, 'nao existia quando se leu');
  assert.strictEqual(ler(p, 'regras.md'), 'da pessoa\n');
  assert.deepStrictEqual(auto.acoes(p.dir), []);
  assert.strictEqual(com(Buffer.from('da pessoa\n')).n, 1);
  assert.strictEqual(ler(p, 'regras.md'), 'a\nx\nb\n');
  // o texto igual ao do disco e o arquivo que segue sem existir tambem passam
  const q = novo({ 'regras.md': 'da pessoa\n' });
  assert.strictEqual(agir(q, { arquivos: [{ rel: 'regras.md', novo: 'x\n', lido: 'da pessoa\n' },
    { rel: 'novo.md', novo: 'n\n', lido: null }] }).n, 1);
});

test('automatico: o arquivo que outra sessao grava entre a conferencia e a gravacao fica como ela deixou, e o ja gravado volta', () => {
  const p = novo({ 'a.md': 'a de antes\n', 'regras.md': 'da pessoa\n' });
  const original = estado.gravarAtomico;
  // o registro da acao sai depois da primeira conferencia e antes de por os arquivos
  estado.gravarAtomico = function (arquivo) {
    if (path.basename(arquivo) === 'acao.json') fs.writeFileSync(path.join(p.dir, 'regras.md'), 'da outra sessao\n');
    return original.apply(this, arguments);
  };
  try {
    assert.deepStrictEqual(agir(p, { arquivos: [{ rel: 'a.md', novo: 'a novo\n' }, { rel: 'regras.md', novo: 'x\n' }] }), { motivo: 'mudou' });
  } finally { estado.gravarAtomico = original; }
  assert.strictEqual(ler(p, 'regras.md'), 'da outra sessao\n');
  assert.strictEqual(ler(p, 'a.md'), 'a de antes\n');
  assert.deepStrictEqual(auto.acoes(p.dir), []);
});

test('automatico: a volta nao passa por cima do que outra sessao pos no arquivo ja gravado', () => {
  const p = novo({ 'a.md': 'a de antes\n', 'b.md': 'b de antes\n', 'regras.md': 'da pessoa\n' });
  const original = fs.writeFileSync;
  // a outra sessao grava dois dos tres, uma vez, logo depois de a acao por o segundo
  let gravou = false;
  fs.writeFileSync = function (arquivo) {
    original.apply(this, arguments);
    if (gravou || path.basename(String(arquivo)) !== 'b.md') return;
    gravou = true;
    original.call(fs, path.join(p.dir, 'b.md'), 'b da outra sessao\n');
    original.call(fs, path.join(p.dir, 'regras.md'), 'da outra sessao\n');
  };
  try {
    // o b.md pode ter ficado com texto da acao: ela diz qual, e o registro fica para a copia do antes se achar
    assert.throws(() => agir(p, { arquivos: ['a.md', 'b.md', 'regras.md'].map((rel) => ({ rel: rel, novo: 'x\n' })) }),
      (e) => /; outra sessao mudou o b\.md, que ficou assim; o de antes da acao esta em /.test(e.message) &&
        !/a\.md|ficou mudado|volte com/.test(e.message));
  } finally { fs.writeFileSync = original; }
  assert.strictEqual(auto.acoes(p.dir).length, 1);
  assert.strictEqual(ler(p, 'b.md'), 'b da outra sessao\n');
  assert.strictEqual(ler(p, 'regras.md'), 'da outra sessao\n');
  assert.strictEqual(ler(p, 'a.md'), 'a de antes\n');
});

test('automatico: o arquivo gravado que outra sessao ja devolveu ao de antes nao fica preso: a acao some, sem erro', () => {
  const p = novo({ 'a.md': 'a de antes\n', 'regras.md': 'da pessoa\n' });
  const original = fs.writeFileSync;
  let gravou = false;
  fs.writeFileSync = function (arquivo) {
    original.apply(this, arguments);
    if (gravou || path.basename(String(arquivo)) !== 'a.md') return;
    gravou = true;
    original.call(fs, path.join(p.dir, 'a.md'), 'a de antes\n');
    original.call(fs, path.join(p.dir, 'regras.md'), 'da outra sessao\n');
  };
  try {
    assert.deepStrictEqual(agir(p, { arquivos: ['a.md', 'regras.md'].map((rel) => ({ rel: rel, novo: 'x\n' })) }), { motivo: 'mudou' });
  } finally { fs.writeFileSync = original; }
  assert.ok(gravou);
  assert.strictEqual(ler(p, 'a.md'), 'a de antes\n');
  assert.strictEqual(ler(p, 'regras.md'), 'da outra sessao\n');
  assert.deepStrictEqual(auto.acoes(p.dir), []);
});
