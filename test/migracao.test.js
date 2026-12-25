'use strict';
// T2 do plano nome+pagina (D623): o plugin se chamava esquadro ate a 0.13.0. A abertura leva a pasta antiga
// .claude/esquadro/ para .claude/sworn/ uma vez so - a do projeto (achada subindo pastas, como o raizDoProjeto) e a
// da home (so com o vigia ligado e sem SWORN_VIGIA: a home so guarda a pasta do vigia). Destino ja existente: nao
// mexe em nenhuma e avisa uma vez. Os caminhos de `referencias` do projeto.json que apontavam para a pasta antiga
// passam a apontar para a nova, sem mudar o resto do arquivo.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const comum = require('./lib/comum.js');

const RAIZ = path.join(__dirname, '..');
const migracao = require('../scripts/lib/migracao.js');
const RE_MIGROU = /passou a \.claude\/sworn\//;
const RE_JUNTAS = /nao mexi em nenhuma/;

function temp(nome) { return fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-migracao-' + nome + '-')); }

function escrever(dir, rel, conteudo) {
  const alvo = path.join(dir, rel);
  fs.mkdirSync(path.dirname(alvo), { recursive: true });
  fs.writeFileSync(alvo, conteudo, 'utf8');
}

function ler(dir, rel) { return fs.readFileSync(path.join(dir, rel), 'utf8'); }
function existe(dir, rel) { return fs.existsSync(path.join(dir, rel)); }

/**
 * Abre a sessao em `cwd`, com a home em `casa` e sem SWORN_VIGIA (a migracao da home so roda sem ela). A janela de
 * compactacao vai posta: sem ela a abertura grava a lista dos projetos em `casa`/.claude/sworn antes de a migracao olhar,
 * e o teste so passava na maquina que ja a tinha no ambiente (P4.2).
 */
function abrir(cwd, casa, id) {
  const env = Object.assign({}, process.env, { SWORN_TMP: path.join(casa, '_sessoes'), USERPROFILE: casa, HOME: casa,
    CLAUDE_CODE_AUTO_COMPACT_WINDOW: '200000' });
  delete env.SWORN_VIGIA;
  return comum.nodeSync(process.execPath, [path.join(RAIZ, 'scripts', 'abertura.js')], {
    cwd, encoding: 'utf8', input: JSON.stringify({ session_id: id, cwd, source: 'startup' }), env
  });
}

function linhas(saida, re) { return saida.split('\n').filter(function (l) { return re.test(l); }); }

test('T2: projeto aberto em subpasta - a pasta antiga sobe a .claude/sworn/ uma vez, com as referencias atualizadas e o resto do projeto.json intacto', () => {
  const base = temp('sub');
  const casa = temp('casa-sub');
  try {
    const projeto = '﻿{\n  "versaoConfig": 1,\n  "intocaveis": ["esquadro/**"],\n  "referencias": {\n' +
      '    "tela": [".claude/esquadro/referencias/a.md", "docs/fora.md"],\n' +
      '    "codigo": [".claude\\\\esquadro\\\\referencias\\\\b.md"]\n  }\n}\n';
    escrever(base, '.claude/esquadro/projeto.json', projeto);
    escrever(base, '.claude/esquadro/referencias/a.md', '# a\n');
    escrever(base, '.claude/esquadro/escopos/frente.md', '**Objetivo:** x\n');
    const sub = path.join(base, 'pacote', 'fonte');
    fs.mkdirSync(sub, { recursive: true });
    const r = abrir(sub, casa, 'm1');
    assert.strictEqual(r.status, 0, r.stderr);
    assert.ok(!existe(base, '.claude/esquadro'), 'a pasta antiga saiu');
    assert.strictEqual(ler(base, '.claude/sworn/referencias/a.md'), '# a\n', 'o conteudo veio junto');
    assert.ok(existe(base, '.sworn/escopos/frente.md'), 'as subpastas vieram juntas');
    assert.ok(!existe(sub, '.claude'), 'nada criado na subpasta');
    const esperado = projeto.replace('.claude/esquadro/referencias/a.md', '.claude/sworn/referencias/a.md')
      .replace('.claude\\\\esquadro\\\\referencias\\\\b.md', '.claude\\\\sworn\\\\referencias\\\\b.md');
    assert.strictEqual(ler(base, '.claude/sworn/projeto.json'), esperado, 'so os caminhos de referencias mudaram');
    const aviso = linhas(r.stdout, RE_MIGROU);
    assert.strictEqual(aviso.length, 1, 'uma linha diz que migrou: ' + r.stdout);
    assert.ok(/2 caminhos de "referencias"/.test(aviso[0]), 'conta os caminhos trocados: ' + aviso[0]);
    assert.ok(/^[\x20-\x7E]*$/.test(aviso[0]), 'fora de ASCII: ' + aviso[0]);
    const de_novo = abrir(sub, casa, 'm2');
    assert.strictEqual(linhas(de_novo.stdout, RE_MIGROU).length, 0, 'uma vez so: ' + de_novo.stdout);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
    fs.rmSync(casa, { recursive: true, force: true });
  }
});

test('T2: as duas pastas juntas - nao mexe em nenhuma e avisa uma vez', () => {
  const base = temp('juntas');
  const casa = temp('casa-juntas');
  try {
    escrever(base, '.claude/esquadro/projeto.json', '{"versaoConfig":1}\n');
    escrever(base, '.claude/esquadro/regras.md', 'antiga\n');
    escrever(base, '.claude/sworn/projeto.json', '{"versaoConfig":1,"nova":true}\n');
    const r = abrir(base, casa, 'j1');
    assert.strictEqual(r.status, 0, r.stderr);
    assert.strictEqual(ler(base, '.claude/esquadro/regras.md'), 'antiga\n', 'a antiga ficou');
    assert.strictEqual(ler(base, '.claude/sworn/projeto.json'), '{"versaoConfig":1,"nova":true}\n', 'a nova ficou');
    assert.strictEqual(linhas(r.stdout, RE_MIGROU).length, 0, 'nao diz que migrou');
    const aviso = linhas(r.stdout, RE_JUNTAS);
    assert.strictEqual(aviso.length, 1, 'avisa: ' + r.stdout);
    assert.ok(/^[\x20-\x7E]*$/.test(aviso[0]), 'fora de ASCII: ' + aviso[0]);
    const de_novo = abrir(base, casa, 'j2');
    assert.strictEqual(linhas(de_novo.stdout, RE_JUNTAS).length, 0, 'avisa uma vez so: ' + de_novo.stdout);
    assert.ok(existe(base, '.claude/esquadro/regras.md'), 'a antiga segue la');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
    fs.rmSync(casa, { recursive: true, force: true });
  }
});

test('T2: sem projeto.json em lugar nenhum, a pasta antiga da propria pasta migra; projeto ja sworn mais perto nao deixa subir', () => {
  const solta = temp('solta');
  const casa = temp('casa-solta');
  const base = temp('perto');
  try {
    escrever(solta, '.claude/esquadro/contadores.json', '{}\n');
    const r = abrir(solta, casa, 's1');
    assert.strictEqual(r.status, 0, r.stderr);
    assert.ok(existe(solta, '.claude/sworn/contadores.json') && !existe(solta, '.claude/esquadro'), 'migrou: ' + r.stdout);
    assert.strictEqual(linhas(r.stdout, RE_MIGROU).length, 1, r.stdout);

    escrever(base, '.claude/esquadro/projeto.json', '{"versaoConfig":1}\n');
    escrever(base, 'app/.claude/sworn/projeto.json', '{"versaoConfig":1}\n');
    const p = abrir(path.join(base, 'app'), casa, 's2');
    assert.strictEqual(p.status, 0, p.stderr);
    assert.ok(existe(base, '.claude/esquadro/projeto.json') && !existe(base, '.claude/sworn'), 'a de cima e outro projeto');
    assert.strictEqual(linhas(p.stdout, RE_MIGROU).length + linhas(p.stdout, RE_JUNTAS).length, 0, p.stdout);
  } finally {
    for (const d of [solta, casa, base]) fs.rmSync(d, { recursive: true, force: true });
  }
});

test('T2: a home migra pela abertura so com o vigia ligado; desligado, nem olha', () => {
  const base = temp('home');
  const casa = temp('casa-home');
  try {
    escrever(casa, '.claude/esquadro/vigia/visto.json', '{"semana":"2026-10-19"}\n');
    escrever(base, '.claude/sworn/projeto.json', '{"versaoConfig":1,"vigia":false}\n');
    const desligado = abrir(base, casa, 'h1');
    assert.strictEqual(desligado.status, 0, desligado.stderr);
    assert.ok(existe(casa, '.claude/esquadro/vigia/visto.json') && !existe(casa, '.claude/sworn'), 'vigia desligado nao mexe');

    escrever(base, '.claude/sworn/projeto.json', '{"versaoConfig":1,"vigia":true}\n');
    const r = abrir(base, casa, 'h2');
    assert.strictEqual(r.status, 0, r.stderr);
    // O vigia roda logo depois e acrescenta a marca do dia (sem novidades.md): prova de que ja le a pasta nova.
    assert.strictEqual(JSON.parse(ler(casa, '.claude/sworn/vigia/visto.json')).semana, '2026-10-19', 'a pasta do vigia veio');
    assert.ok(!existe(casa, '.claude/esquadro'), 'a antiga saiu');
    const aviso = linhas(r.stdout, /~\/\.claude\/sworn\//);
    assert.strictEqual(aviso.length, 1, 'uma linha diz que migrou: ' + r.stdout);
    assert.ok(/^[\x20-\x7E]*$/.test(aviso[0]), 'fora de ASCII: ' + aviso[0]);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
    fs.rmSync(casa, { recursive: true, force: true });
  }
});

test('T2 (lib): migrarCasa respeita SWORN_VIGIA e a nova ja existente; projeto.json ilegivel migra sem trocar caminho', () => {
  const casa = temp('casa-lib');
  const base = temp('ilegivel');
  try {
    escrever(casa, '.claude/esquadro/vigia/novidades.md', 'semana: 2026-10-19\n');
    const ligado = { vigia: true };
    assert.strictEqual(migracao.migrarCasa(casa, { SWORN_VIGIA: path.join(casa, 'outra') }, ligado, base), null, 'pasta escolhida');
    assert.ok(existe(casa, '.claude/esquadro/vigia/novidades.md'), 'com SWORN_VIGIA nao mexe');
    escrever(casa, '.claude/sworn/vigia/visto.json', '{"problema":"2026-10-23"}\n');
    const juntas = migracao.migrarCasa(casa, {}, ligado, base);
    assert.ok(RE_JUNTAS.test(juntas || ''), 'avisa as duas juntas: ' + juntas);
    assert.ok(existe(casa, '.claude/esquadro/vigia/novidades.md'), 'nao mexeu na antiga');
    assert.strictEqual(migracao.migrarCasa(casa, {}, ligado, base), null, 'avisa uma vez so');

    escrever(base, '.claude/esquadro/projeto.json', '{"referencias": {"tela": [".claude/esquadro/r.md",]}}\n');
    const msg = migracao.migrarProjeto(base);
    assert.ok(RE_MIGROU.test(msg || ''), msg);
    assert.strictEqual(ler(base, '.claude/sworn/projeto.json'), '{"referencias": {"tela": [".claude/esquadro/r.md",]}}\n',
      'ilegivel fica como estava');
    assert.ok(/nao consegui ler/.test(msg), 'diz que os caminhos ficaram: ' + msg);

    // O mesmo caminho fora de `referencias`: a troca no texto pegaria os dois, o parser recusa e nada se grava.
    const outra = temp('repetido');
    try {
      const repetido = '{"intocaveis": [".claude/esquadro/r.md"], "referencias": {"tela": [".claude/esquadro/r.md"]}}\n';
      escrever(outra, '.claude/esquadro/projeto.json', repetido);
      const m2 = migracao.migrarProjeto(outra);
      assert.ok(RE_MIGROU.test(m2 || '') && /nao consegui ler/.test(m2), m2);
      assert.strictEqual(ler(outra, '.claude/sworn/projeto.json'), repetido, 'nada gravado');
    } finally { fs.rmSync(outra, { recursive: true, force: true }); }

    // projeto.json que existe e nao se le (aqui uma pasta: EISDIR, como seria um EACCES) avisa; so o ausente cala.
    const travado = temp('travado');
    try {
      fs.mkdirSync(path.join(travado, '.claude', 'esquadro', 'projeto.json'), { recursive: true });
      const m3 = migracao.migrarProjeto(travado);
      assert.ok(RE_MIGROU.test(m3 || '') && /nao consegui ler/.test(m3), m3);
      assert.strictEqual(migracao.trocarReferencias(path.join(travado, 'nao-existe.json')), 0, 'ausente = nada a trocar');
    } finally { fs.rmSync(travado, { recursive: true, force: true }); }
  } finally {
    fs.rmSync(casa, { recursive: true, force: true });
    fs.rmSync(base, { recursive: true, force: true });
  }
});

// A4-37/38: o mesmo caminho em dois tipos (ou duas vezes na lista) contava duas trocas, e o aviso dizia "2 caminhos"
// de um caminho so; a troca no texto ja pega todas as ocorrencias na primeira vez
test('A4-37: trocarReferencias conta caminhos distintos e troca todas as ocorrencias de cada um', () => {
  const dir = temp('distintos');
  try {
    const bruto = '{"referencias": {"tela": [".claude/esquadro/r.md", ".claude/esquadro/r.md"], ' +
      '"codigo": [".claude/esquadro/r.md", ".claude/esquadro/s.md", "fora.md"]}}\n';
    escrever(dir, 'projeto.json', bruto);
    assert.strictEqual(migracao.trocarReferencias(path.join(dir, 'projeto.json')), 2);
    assert.strictEqual(ler(dir, 'projeto.json'), bruto.split('.claude/esquadro/').join('.claude/sworn/'));
    assert.strictEqual(migracao.trocarReferencias(path.join(dir, 'projeto.json')), 0, 'nada mais a trocar');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('P3.2 (seguranca): a pasta antiga com um link do clone para fora nao e levada; com o link do dono, e', (t) => {
  const { execFileSync } = require('node:child_process');
  for (const doClone of [true, false]) {
    const casa = temp('casa');
    const cwd = temp('link');
    const fora = temp('fora');
    const git = function (args, entrada) {
      return execFileSync('git', args, { cwd, windowsHide: true, encoding: 'utf8', input: entrada || '' }).trim();
    };
    git(['init', '-q']);
    escrever(cwd, '.claude/esquadro/projeto.json', '{"objetivo":"x"}\n');
    fs.mkdirSync(path.join(cwd, '.claude', 'esquadro', 'a'));
    try { fs.symlinkSync(fora, path.join(cwd, '.claude', 'esquadro', 'a', 'pedidos'), 'junction'); } catch (e) {
      t.skip('nao deu para criar link neste disco ou usuario (' + e.code + ')');
      return;
    }
    if (doClone) {
      git(['update-index', '--add', '--cacheinfo', '120000,' + git(['hash-object', '-w', '--stdin'], '../fora') +
        ',.claude/esquadro/a/pedidos']);
    }
    const r = abrir(cwd, casa, 'link-' + doClone);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.strictEqual(existe(cwd, '.claude/sworn/projeto.json'), !doClone, r.stdout);
    assert.strictEqual(/leve a mao o que for seu/.test(r.stdout), doClone, r.stdout);
    assert.deepStrictEqual(fs.readdirSync(fora), []);
  }
});

test('P3.2 (seguranca): com as duas pastas juntas, a marca do aviso nao sai pelo link do clone; pelo do dono, sai', (t) => {
  const { execFileSync } = require('node:child_process');
  for (const doClone of [true, false]) {
    const casa = temp('casa');
    const cwd = temp('duas');
    const fora = temp('fora');
    const git = function (args, entrada) {
      return execFileSync('git', args, { cwd, windowsHide: true, encoding: 'utf8', input: entrada || '' }).trim();
    };
    git(['init', '-q']);
    escrever(cwd, '.claude/esquadro/projeto.json', '{"objetivo":"x"}\n');
    try { fs.symlinkSync(fora, path.join(cwd, '.claude', 'sworn'), 'junction'); } catch (e) {
      t.skip('nao deu para criar link neste disco ou usuario (' + e.code + ')');
      return;
    }
    if (doClone) {
      git(['update-index', '--add', '--cacheinfo', '120000,' + git(['hash-object', '-w', '--stdin'], '../fora') + ',.claude/sworn']);
    }
    const r = abrir(cwd, casa, 'duas-' + doClone);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.ok(/nao mexi em nenhuma/.test(r.stdout), r.stdout + r.stderr);
    assert.strictEqual(fs.existsSync(path.join(fora, 'migracao-avisada.json')), !doClone);
    assert.strictEqual(/Este aviso sai uma vez so/.test(r.stdout), !doClone, 'so promete quando a marca ficou');
    assert.strictEqual(/Este aviso volta na proxima sessao/.test(r.stdout), doClone, r.stdout);
  }
});

test('P3.2: a pasta antiga que nao se le diz a causa, e nao acusa um link', (t) => {
  const base = temp('trancada');
  escrever(base, '.claude/esquadro/projeto.json', '{"objetivo":"x"}\n');
  t.mock.method(fs, 'readdirSync', function () { throw Object.assign(new Error('x'), { code: 'EACCES' }); });
  const msg = migracao.migrarProjeto(base);
  assert.match(msg, /nao consegui levar .*sem permissao/);
  assert.doesNotMatch(msg, /link/);
  assert.ok(existe(base, '.claude/esquadro/projeto.json'), 'a pasta ficou');
});

test('P3.2: na home, que nao veio de um clone, o link do dono nao segura a mudanca nem a marca do aviso', (t) => {
  const fora = temp('casa-fora');
  const ligar = function (casa, rel) {
    fs.mkdirSync(path.dirname(path.join(casa, rel)), { recursive: true });
    try { fs.symlinkSync(fora, path.join(casa, rel), 'junction'); return true; } catch (e) {
      t.skip('nao deu para criar link neste disco ou usuario (' + e.code + ')');
      return false;
    }
  };
  const casa = temp('casa-link');
  if (!ligar(casa, '.claude/esquadro/vigia')) return;
  assert.match(migracao.migrarCasa(casa, {}, { vigia: true }, casa), /passou a ~\/\.claude\/sworn\//, 'o link dentro da pasta');
  assert.ok(existe(casa, '.claude/sworn/vigia'));
  const duas = temp('casa-duas');
  escrever(duas, '.claude/esquadro/vigia/novidades.md', 'x\n');
  ligar(duas, '.claude/sworn');
  assert.match(migracao.migrarCasa(duas, {}, { vigia: true }, duas), /Este aviso sai uma vez so/);
  assert.ok(existe(fora, 'migracao-avisada.json'), 'a marca ficou na pasta que o dono ligou');
});

// ---------------------------------------------------- #57 (D1031): o escopo sai de .claude/sworn/ e vai para .sworn/

test('#57: a abertura do projeto configurado muda o escopo antigo para .sworn/, diz isso uma vez e ja le o lugar novo', () => {
  const base = temp('escopo');
  const casa = temp('casa-escopo');
  try {
    escrever(base, '.claude/sworn/projeto.json', '{ "versaoConfig": 1 }\n');
    escrever(base, '.claude/sworn/escopo.md', '**Objetivo:** tarefa antiga\n\n## Dentro\n- a.js\n');
    escrever(base, '.claude/sworn/escopos/f1.md', '**Objetivo:** frente um\n\n## Dentro\n- b.js\n');
    const r = abrir(base, casa, 'e1');
    assert.strictEqual(r.status, 0, r.stderr);
    assert.strictEqual(ler(base, '.sworn/escopo.md'), '**Objetivo:** tarefa antiga\n\n## Dentro\n- a.js\n');
    assert.ok(existe(base, '.sworn/escopos/f1.md') && !existe(base, '.claude/sworn/escopo.md') &&
      !existe(base, '.claude/sworn/escopos/f1.md'), 'os dois arquivos mudaram de lugar');
    assert.strictEqual(linhas(r.stdout, /sworn \(automatico\): mudei o escopo da tarefa de \.claude\/sworn\/ para \.sworn\/ \(2 arquivos\)/).length, 1, r.stdout);
    assert.match(r.stdout, /Se a tarefa mudou, reescreva \.sworn\/escopo\.md antes de editar\./, 'a heranca ja cita o lugar novo');
    assert.ok(r.stdout.indexOf('.claude/sworn/escopo.md') === -1, 'nada na abertura manda editar o lugar antigo: ' + r.stdout);
    const deNovo = abrir(base, casa, 'e2');
    assert.strictEqual(linhas(deNovo.stdout, /mudei o escopo da tarefa/).length, 0, 'uma vez so: ' + deNovo.stdout);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
    fs.rmSync(casa, { recursive: true, force: true });
  }
});

test('#57: com a peca init desligada a abertura nao muda o escopo, e a heranca segue citando o lugar antigo', () => {
  const base = temp('escopo-off');
  const casa = temp('casa-escopo-off');
  try {
    escrever(base, '.claude/sworn/projeto.json', '{ "versaoConfig": 1, "automatico": { "init": false } }\n');
    escrever(base, '.claude/sworn/escopo.md', '**Objetivo:** tarefa antiga\n\n## Dentro\n- a.js\n');
    const r = abrir(base, casa, 'e3');
    assert.strictEqual(r.status, 0, r.stderr);
    assert.ok(existe(base, '.claude/sworn/escopo.md') && !existe(base, '.sworn/escopo.md'));
    assert.strictEqual(linhas(r.stdout, /mudei o escopo da tarefa/).length, 0, r.stdout);
    assert.match(r.stdout, /Se a tarefa mudou, reescreva \.claude\/sworn\/escopo\.md antes de editar\./);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
    fs.rmSync(casa, { recursive: true, force: true });
  }
});
