'use strict';
// A5e (D793): a conferencia depois do comando de shell. O caso real e a leva 15 do luna: barrado no apagar, ampliou o
// escopo e esvaziou o saida/LICENCAS.txt por [System.IO.File]::WriteAllText no shell. Tambem: os casos de borda da A4
// (espaco, acento, subpasta, arquivo grande, conflito de merge, releitura que falha) e o apagar da A5f.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const comum = require('./lib/comum.js');

const LICENCAS = 'Licencas de terceiros.\nNao apagar.\n';

function git(dir, args) {
  const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
  assert.strictEqual(r.status, 0, 'git ' + args.join(' ') + ': ' + r.stderr);
  return r.stdout;
}

function montar(extraProjeto) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-a5e-'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-a5e-tmp-'));
  comum.repo(dir, { 'saida/app.js': 'x\n', 'saida/LICENCAS.txt': LICENCAS, 'src/a.js': 'a\n', 'outra/sujo.md': 's\n',
    'docs/intocavel.md': 'i\n' });
  // o gancho de git da maquina nao entra no ensaio
  fs.appendFileSync(path.join(dir, '.git', 'config'), '[core]\n\thooksPath = .git/hooks\n');
  const sworn = path.join(dir, '.claude', 'sworn');
  fs.mkdirSync(sworn, { recursive: true });
  fs.writeFileSync(path.join(sworn, 'projeto.json'), JSON.stringify(Object.assign({ versaoConfig: 1,
    marchaPadrao: 'padrao', intocaveis: ['docs/intocavel.md'] }, extraProjeto || {})), 'utf8');
  fs.writeFileSync(path.join(sworn, 'escopo.md'), '# Escopo\n**Objetivo:** A5e\n## Dentro\n- saida/*.js\n- src/**\n' +
    '- docs/**\n', 'utf8');
  const env = Object.assign({}, process.env, { SWORN_TMP: tmp });
  const rodar = (script, entrada, pastaDoProcesso) => {
    // F1 (s372): em processo (comum.ganchoComoProcesso)
    const r = comum.ganchoComoProcesso(path.join('scripts', script), Object.assign({ session_id: 'sa5e', cwd: dir }, entrada),
      Object.assign({ env: env }, pastaDoProcesso ? { cwd: pastaDoProcesso } : {}));
    // o gancho que quebra sai 0 e calado (io.blindar): sem esta conferencia, o crash passaria por "nada a avisar"
    assert.ok(!/portao falhou/.test(r.stderr || ''), script + ' quebrou: ' + r.stderr);
    return r.json;
  };
  const depois = (ferramenta) => rodar('conferir-depois.js', { hook_event_name: 'PostToolUse',
    tool_name: ferramenta || 'PowerShell', tool_input: { command: 'qualquer' }, tool_response: {} });
  // #30: o antes vai pelo portao-shell.js, que e quem roda antes do comando: se ele deixar de chamar a foto, os casos caem
  const antes = (id, extra) => assert.strictEqual(rodar('portao-shell.js', Object.assign({ hook_event_name: 'PreToolUse',
    tool_name: 'Bash', tool_use_id: id, tool_input: { command: 'qualquer' } }, extra)), null, 'a foto nunca fala');
  const fim = (id, extra, resposta) => rodar('conferir-depois.js', Object.assign({ hook_event_name: 'PostToolUse',
    tool_name: 'Bash', tool_use_id: id, tool_input: { command: 'qualquer' }, tool_response: resposta || {} }, extra));
  let n = 0;
  const comando = (fazer, extra, resposta) => {
    const id = 'tu' + (++n);
    antes(id, extra);
    fazer();
    return fim(id, extra, resposta);
  };
  const ler = (f) => fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), 'utf8') : null;
  const limpar = () => { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(tmp, { recursive: true, force: true }); };
  const contou = () => (JSON.parse(fs.readFileSync(path.join(tmp, 'sworn', 'sa5e.json'), 'utf8')).contadores || {})
    .restaurou_fora_do_escopo || 0;
  return { dir, env, rodar, depois, antes, fim, comando, ler, contou, limpar };
}

// #30 (D978): a edicao do Edit com o escopo ampliado no turno era desfeita pelo comando seguinte, ate um de leitura.
const abrir = (m) => m.rodar('abrir-turno.js', { hook_event_name: 'UserPromptSubmit', prompt: 'x' });
const escrever = (m, f, conteudo) => fs.writeFileSync(path.join(m.dir, f), conteudo);
function editar(m, f, conteudo) {
  escrever(m, f, conteudo);
  m.rodar('marcar-trabalho.js', { hook_event_name: 'PostToolUse', tool_name: 'Edit',
    tool_input: { file_path: path.join(m.dir, f) }, tool_response: {} });
}

test('#30: o que ja estava mudado antes do comando fica', () => {
  const m = montar();
  try {
    abrir(m);
    editar(m, 'saida/LICENCAS.txt', 'pelo Edit\n');
    escrever(m, 'outra/sujo.md', 'a mao, pelo dono\n');
    fs.rmSync(path.join(m.dir, 'docs/intocavel.md'));
    assert.strictEqual(m.comando(() => {}), null, 'comando so de leitura');
    assert.strictEqual(m.comando(() => escrever(m, 'saida/app.js', 'no escopo\n')), null, 'mexeu so no escopo');
    assert.strictEqual(m.contou(), 0, '#92: o comando que passa nao conta no uso');
    assert.strictEqual(m.ler('saida/LICENCAS.txt'), 'pelo Edit\n');
    assert.strictEqual(m.ler('outra/sujo.md'), 'a mao, pelo dono\n');
    assert.strictEqual(m.ler('docs/intocavel.md'), null, 'o que ja vinha apagado segue apagado');
  } finally { m.limpar(); }
});

test('#30: o editado que o comando muda ou apaga volta ao conteudo de antes dele, byte a byte, e nao ao HEAD', () => {
  const m = montar();
  try {
    // com o filtro de fim de linha ligado, o git gravaria \n no lugar do \r\n
    fs.writeFileSync(path.join(m.dir, '.git/info/attributes'), 'outra/sujo.md text\n');
    abrir(m);
    const bytes = Buffer.from([0xff, 0x00, 0x0d, 0x0a, 0xe7, 0x0a]);
    editar(m, 'saida/LICENCAS.txt', bytes);
    editar(m, 'outra/sujo.md', 'pelo Edit\r\n');
    const o = m.comando(() => {
      escrever(m, 'saida/LICENCAS.txt', '');
      fs.rmSync(path.join(m.dir, 'outra'), { recursive: true });
    });
    assert.ok(o && o.decision === 'block', JSON.stringify(o));
    assert.strictEqual(m.contou(), 1, '#92: o que foi restaurado conta no uso');
    assert.deepStrictEqual(fs.readFileSync(path.join(m.dir, 'saida/LICENCAS.txt')), bytes);
    assert.strictEqual(m.ler('outra/sujo.md'), 'pelo Edit\r\n', 'apagado com a pasta');
    for (const f of ['outra/sujo.md', 'saida/LICENCAS.txt']) {
      assert.strictEqual(o.reason.split(f).length, 2, f + ' uma vez no aviso: ' + o.reason);
    }
    assert.match(o.reason, /o sworn o restaurou pelo git[\s\S]*Devolvidos ao que eram antes do comando/);
    assert.doesNotMatch(o.reason, /nao restaur|do ultimo commit/);
  } finally { m.limpar(); }
});

test('#30: o indice que o comando mudou volta junto, e o que ja vinha apagado volta a ficar apagado', () => {
  const m = montar();
  try {
    abrir(m);
    editar(m, 'saida/LICENCAS.txt', 'pelo Edit\n');
    editar(m, 'outra/sujo.md', 'pelo Edit\n');
    fs.rmSync(path.join(m.dir, 'docs/intocavel.md'));
    const o = m.comando(() => {
      git(m.dir, ['rm', '-q', '-f', 'saida/LICENCAS.txt']);
      escrever(m, 'outra/sujo.md', '');
      escrever(m, 'docs/intocavel.md', 'recriado\n');
      git(m.dir, ['add', 'outra/sujo.md', 'docs/intocavel.md']);
    });
    assert.ok(o && o.decision === 'block', JSON.stringify(o));
    assert.strictEqual(git(m.dir, ['diff', '--cached', '--name-only']), '', 'nada no indice');
    assert.strictEqual(m.ler('saida/LICENCAS.txt'), 'pelo Edit\n');
    assert.strictEqual(m.ler('outra/sujo.md'), 'pelo Edit\n');
    assert.strictEqual(m.ler('docs/intocavel.md'), null);
  } finally { m.limpar(); }
});

test('#30: o arquivo que o comando trocou por um link volta, e o alvo do link fica como estava', (t) => {
  const m = montar();
  try {
    const alvo = path.join(m.dir, 'alvo.txt');
    fs.writeFileSync(alvo, 'alvo\n');
    try { fs.symlinkSync(alvo, path.join(m.dir, 'prova')); } catch (err) { t.skip('sem permissao para link: ' + err.code); return; }
    abrir(m);
    editar(m, 'saida/LICENCAS.txt', 'pelo Edit\n');
    const o = m.comando(() => {
      fs.rmSync(path.join(m.dir, 'saida/LICENCAS.txt'));
      fs.symlinkSync(alvo, path.join(m.dir, 'saida/LICENCAS.txt'));
    });
    assert.ok(o && o.decision === 'block', JSON.stringify(o));
    assert.strictEqual(m.ler('alvo.txt'), 'alvo\n');
    assert.ok(fs.lstatSync(path.join(m.dir, 'saida/LICENCAS.txt')).isFile());
    assert.strictEqual(m.ler('saida/LICENCAS.txt'), 'pelo Edit\n');
  } finally { m.limpar(); }
});

test('#30: o comando que falhou estragou o ja editado: o seguinte devolve a edicao; o editado de novo depois dele fica', () => {
  const m = montar();
  try {
    abrir(m);
    editar(m, 'saida/LICENCAS.txt', 'pelo Edit\n');
    editar(m, 'outra/sujo.md', 'primeira\n');
    m.antes('caiu');
    escrever(m, 'saida/LICENCAS.txt', '');
    editar(m, 'outra/sujo.md', 'segunda\n');
    const o = m.comando(() => {});
    assert.ok(o && o.decision === 'block', JSON.stringify(o));
    assert.strictEqual(m.ler('saida/LICENCAS.txt'), 'pelo Edit\n');
    assert.strictEqual(m.ler('outra/sujo.md'), 'segunda\n');
    assert.strictEqual(m.fim('caiu'), null, 'a edicao entrou tambem na foto que seguia aberta');
    // a edicao que desfaz tudo tira o arquivo da foto aberta: o que vale de novo e o ultimo commit
    m.antes('caiu de novo');
    editar(m, 'outra/sujo.md', 's\n');
    assert.ok(m.comando(() => escrever(m, 'outra/sujo.md', '')));
    assert.strictEqual(m.ler('outra/sujo.md'), 's\n');
  } finally { m.limpar(); }
});

test('#30: o limpo que o comando muda volta ao HEAD, com outro ja mudado ao lado', () => {
  const m = montar();
  try {
    abrir(m);
    editar(m, 'outra/sujo.md', 'pelo Edit\n');
    const o = m.comando(() => escrever(m, 'saida/LICENCAS.txt', ''));
    assert.ok(o && o.decision === 'block', JSON.stringify(o));
    assert.strictEqual(m.ler('saida/LICENCAS.txt'), LICENCAS);
    assert.strictEqual(m.ler('outra/sujo.md'), 'pelo Edit\n');
    assert.doesNotMatch(o.reason, /outra\/sujo/);
  } finally { m.limpar(); }
});

// O que muda fora da janela antes/depois de um comando nao pode passar por "ja estava mudado".
for (const [nome, extra, resposta] of [
  ['que falhou (sem PostToolUse)', null],
  ['em segundo plano', { tool_input: { command: 'qualquer', run_in_background: true } }],
  ['que o Claude Code passou para segundo plano', {}, { backgroundTaskId: 'b1' }],
  ['com & no fim', { tool_input: { command: 'sleep 1 && npm test &' } }],
  ['com Start-Process', { tool_name: 'PowerShell', tool_input: { command: 'Start-Process node' } }]]) {
  test('#30: a obra do comando ' + nome + ' nao vira "ja estava mudado" no seguinte; o Edit segue valendo', () => {
    const m = montar();
    try {
      abrir(m);
      if (extra) assert.strictEqual(m.comando(() => {}, extra, resposta), null);
      else m.antes('caiu');
      escrever(m, 'saida/LICENCAS.txt', '');
      editar(m, 'outra/sujo.md', 'pelo Edit\n');
      const o = m.comando(() => {});
      assert.ok(o && o.decision === 'block', JSON.stringify(o));
      assert.strictEqual(m.ler('saida/LICENCAS.txt'), LICENCAS, 'volta');
      assert.strictEqual(m.ler('outra/sujo.md'), 'pelo Edit\n', 'o Edit fica');
    } finally { m.limpar(); }
  });
}

test('#30: o handoff que o shell grava fora da pasta do sworn nao conta como edicao', () => {
  const m = montar();
  try {
    const f = 'outra/2026-01-01-x-handoff.md';
    escrever(m, f, 'do commit\n');
    git(m.dir, ['add', f]);
    git(m.dir, ['commit', '-q', '-m', 'handoff']);
    abrir(m);
    const shell = { tool_name: 'Bash', tool_input: { command: 'echo x > ' + f, run_in_background: true } };
    assert.strictEqual(m.comando(() => {}, shell), null);
    escrever(m, f, 'x\n');
    m.rodar('marcar-trabalho.js', Object.assign({ hook_event_name: 'PostToolUse', tool_response: {} }, shell));
    assert.ok(m.comando(() => {}));
    assert.strictEqual(m.ler(f), 'do commit\n');
  } finally { m.limpar(); }
});

test('#30: o comando que terminou fecha a foto: o que o dono muda a mao depois dele fica', () => {
  const m = montar();
  try {
    abrir(m);
    assert.strictEqual(m.comando(() => {}, { tool_input: { command: 'npm test 2>&1 && ls' } }), null);
    escrever(m, 'outra/sujo.md', 'a mao, pelo dono\n');
    assert.strictEqual(m.comando(() => {}), null);
    assert.strictEqual(m.ler('outra/sujo.md'), 'a mao, pelo dono\n');
  } finally { m.limpar(); }
});

test('#30: com uma foto aberta, o que ja estava nela segue valendo no comando seguinte', () => {
  const m = montar();
  try {
    abrir(m);
    escrever(m, 'outra/sujo.md', 'a mao, pelo dono\n');
    m.antes('caiu');
    assert.strictEqual(m.comando(() => {}), null);
    assert.strictEqual(m.ler('outra/sujo.md'), 'a mao, pelo dono\n');
  } finally { m.limpar(); }
});

// P4.1 (D1001): o comando do Bash que so le pula os dois `git status`. A mudanca feita durante ele e de outra mao (o dono
// no editor) e fica; com a foto de um comando que falhou ainda aberta, a conferencia roda como antes.
const LE = { tool_input: { command: 'ls src | head -3' } };

test('P4.1: durante o comando que so le, o que o dono muda a mao fica; no PowerShell a conferencia segue', () => {
  const m = montar();
  try {
    abrir(m);
    assert.strictEqual(m.comando(() => escrever(m, 'outra/sujo.md', 'a mao, pelo dono\n'), LE), null);
    assert.strictEqual(m.ler('outra/sujo.md'), 'a mao, pelo dono\n');
    const o = m.comando(() => escrever(m, 'saida/LICENCAS.txt', ''), Object.assign({ tool_name: 'PowerShell' }, LE));
    assert.ok(o && o.decision === 'block', JSON.stringify(o));
    assert.strictEqual(m.ler('saida/LICENCAS.txt'), LICENCAS);
    assert.strictEqual(m.ler('outra/sujo.md'), 'a mao, pelo dono\n', 'o que veio de antes deste comando fica');
  } finally { m.limpar(); }
});

test('P4.1: com a foto de um comando que falhou aberta, o comando que so le confere e restaura a obra dele', () => {
  const m = montar();
  try {
    abrir(m);
    m.antes('caiu');
    escrever(m, 'saida/LICENCAS.txt', '');
    const o = m.comando(() => {}, LE);
    assert.ok(o && o.decision === 'block', JSON.stringify(o));
    assert.strictEqual(m.ler('saida/LICENCAS.txt'), LICENCAS);
  } finally { m.limpar(); }
});

test('P4.1: a foto que outro comando abriu durante a leitura nao faz a leitura restaurar a edicao de antes', () => {
  const m = montar();
  try {
    abrir(m);
    editar(m, 'saida/LICENCAS.txt', 'pelo Edit\n');
    m.antes('leitura', LE);
    m.antes('outro');
    assert.strictEqual(m.fim('leitura', LE), null);
    assert.strictEqual(m.ler('saida/LICENCAS.txt'), 'pelo Edit\n');
    assert.strictEqual(m.fim('outro'), null);
  } finally { m.limpar(); }
});

test('P4.1: o comando que so le nao tira foto antes dele', () => {
  const m = montar();
  try {
    abrir(m);
    editar(m, 'saida/LICENCAS.txt', 'pelo Edit\n');
    m.antes('leitura', LE);
    // sem a foto, um depois que nao so le confere tudo contra o commit: a prova de que o antes nao rodou
    assert.ok(m.fim('leitura'));
    assert.strictEqual(m.ler('saida/LICENCAS.txt'), LICENCAS);
  } finally { m.limpar(); }
});

test('#30: o grande demais para copiar so avisa quando o comando mexe nele, e fica no lugar', () => {
  const m = montar();
  try {
    abrir(m);
    const grande = path.join(m.dir, 'outra/sujo.md');
    fs.truncateSync(grande, 51 * 1024 * 1024);
    assert.strictEqual(m.comando(() => {}), null, 'ja vinha assim');
    const o = m.comando(() => fs.truncateSync(grande, 52 * 1024 * 1024));
    assert.match(o.reason, /outra\/sujo\.md" \(grande demais para copiar/);
    assert.strictEqual(fs.statSync(grande).size, 52 * 1024 * 1024);
    // esvaziado pelo comando: sem o conteudo na foto, volta ao ultimo commit, e o aviso diz
    const vazio = m.comando(() => fs.truncateSync(grande, 0));
    assert.match(vazio.reason, /restaurou pelo git[\s\S]*Restaurados do ultimo commit, sem a mudanca que ja tinham .*\n {2}- "outra\/sujo\.md"/);
    assert.doesNotMatch(vazio.reason, /Restaurados do ultimo commit:|Devolvidos/);
    assert.strictEqual(m.ler('outra/sujo.md'), 's\n');
  } finally { m.limpar(); }
});

test('#30: um arquivo que o git nao le nao tira da foto os outros, e nao avisa sem mudar', (t) => {
  if (process.getuid && process.getuid() === 0) return t.skip('o root le tudo');
  const m = montar();
  const fechado = path.join(m.dir, 'outra/sujo.md');
  const win = process.platform === 'win32';
  const icacls = (...args) => assert.strictEqual(spawnSync('icacls', [fechado].concat(args)).status, 0);
  try {
    abrir(m);
    editar(m, 'saida/LICENCAS.txt', 'pelo Edit\n');
    editar(m, 'outra/sujo.md', 'pelo Edit tambem\n');
    if (win) icacls('/deny', '*S-1-1-0:(RD)'); else fs.chmodSync(fechado, 0);
    assert.throws(() => fs.readFileSync(fechado), 'controle: ilegivel');
    assert.strictEqual(m.comando(() => {}), null);
    const o = m.comando(() => escrever(m, 'saida/LICENCAS.txt', ''));
    assert.ok(o && o.decision === 'block', JSON.stringify(o));
    assert.strictEqual(m.ler('saida/LICENCAS.txt'), 'pelo Edit\n');
    assert.doesNotMatch(o.reason, /outra\/sujo/);
    // ilegivel na foto e legivel depois, com o conteudo igual: o comando nao o mudou
    assert.strictEqual(m.comando(() => {
      if (win) icacls('/remove:d', '*S-1-1-0'); else fs.chmodSync(fechado, 0o644);
    }), null);
    assert.strictEqual(m.ler('outra/sujo.md'), 'pelo Edit tambem\n');
  } finally { m.limpar(); }
});

test('#30: sem conseguir conferir depois de restaurar, o aviso diz que a mudanca de antes pode ter saido', () => {
  const m = montar();
  try {
    abrir(m);
    const grande = path.join(m.dir, 'outra/sujo.md');
    fs.truncateSync(grande, 51 * 1024 * 1024); // sem copia na foto: nao se devolve
    const o = m.comando(() => {
      fs.truncateSync(grande, 0);
      // o checkout restaura e o gancho estraga o indice: o git status de depois falha
      fs.mkdirSync(path.join(m.dir, '.git/hooks'), { recursive: true });
      fs.writeFileSync(path.join(m.dir, '.git/hooks/post-checkout'), '#!/bin/sh\necho x > .git/index\n', { mode: 0o755 });
    });
    assert.strictEqual(m.ler('outra/sujo.md'), 's\n', 'controle: o checkout restaurou');
    assert.match(o.reason, /nao deu para saber se restaurou .*mudanca de antes do comando pode ter saido.*\n {2}- "outra\/sujo\.md"/);
  } finally { m.limpar(); }
});

test('#30: com o git recusando restaurar, o editado volta assim mesmo; o limpo fica, e o aviso separa os dois', () => {
  const m = montar();
  try {
    abrir(m);
    editar(m, 'saida/LICENCAS.txt', 'pelo Edit\n');
    const o = m.comando(() => {
      escrever(m, 'saida/LICENCAS.txt', '');
      escrever(m, 'outra/sujo.md', 'pelo shell\n');
      escrever(m, '.git/index.lock', '');
    });
    assert.strictEqual(m.ler('saida/LICENCAS.txt'), 'pelo Edit\n');
    assert.strictEqual(m.ler('outra/sujo.md'), 'pelo shell\n');
    assert.match(o.reason, /Devolvidos ao que eram .*\n {2}- "saida\/LICENCAS\.txt"\n(?! {2}-)/);
    assert.match(o.reason, /O git nao restaurou .*\n {2}- "outra\/sujo\.md"\n(?! {2}-)/);
  } finally { m.limpar(); }
});

test('#30: dois comandos ao mesmo tempo: o que o primeiro mudou antes de o segundo comecar volta', () => {
  const m = montar();
  try {
    abrir(m);
    m.antes('a');
    escrever(m, 'saida/LICENCAS.txt', '');
    m.antes('b');
    const o = m.fim('b');
    assert.ok(o && o.decision === 'block', JSON.stringify(o));
    assert.strictEqual(m.ler('saida/LICENCAS.txt'), LICENCAS);
    assert.strictEqual(m.fim('a'), null);
  } finally { m.limpar(); }
});

test('A5e: o versionado mudado ou apagado fora do escopo da abertura volta pelo git, e o modelo e avisado', () => {
  const m = montar();
  try {
    // ja sujo na abertura, fora do escopo: de outra frente, a conferencia nao toca
    fs.writeFileSync(path.join(m.dir, 'outra/sujo.md'), 'sujo antes\n', 'utf8');
    m.rodar('abrir-turno.js', { hook_event_name: 'UserPromptSubmit', prompt: 'limpe a saida' });
    // o modelo amplia o escopo no turno (nao vale para a conferencia) e o shell esvazia e apaga por dentro
    fs.writeFileSync(path.join(m.dir, '.claude/sworn/escopo.md'), '# Escopo\n**Objetivo:** A5e\n## Dentro\n- saida/**\n' +
      '- src/**\n- docs/**\n', 'utf8');
    fs.writeFileSync(path.join(m.dir, 'saida/LICENCAS.txt'), '', 'utf8'); // o WriteAllText vazio da leva 15
    fs.rmSync(path.join(m.dir, 'docs/intocavel.md')); // intocavel, dentro de docs/**
    fs.rmSync(path.join(m.dir, 'saida/app.js')); // dentro do escopo: fica apagado
    fs.writeFileSync(path.join(m.dir, 'src/a.js'), 'a mudado\n', 'utf8'); // dentro do escopo: fica
    // adicionado no indice e mudado depois (AM), fora do escopo: nao existe no HEAD, nao ha o que restaurar
    fs.writeFileSync(path.join(m.dir, 'outra/novo.md'), 'n\n', 'utf8');
    git(m.dir, ['add', 'outra/novo.md']);
    fs.writeFileSync(path.join(m.dir, 'outra/novo.md'), 'n mudado\n', 'utf8');
    // um Stop que o sworn barra (continuacao sem o dono) no meio nao apaga a foto (o furo da leva 14)
    m.rodar('marcar-trabalho.js', { hook_event_name: 'PostToolUse', tool_name: 'Write',
      tool_input: { file_path: path.join(m.dir, 'src/b.js'), content: 'b' }, tool_response: {} });
    m.rodar('portao-fecho.js', { hook_event_name: 'Stop', stop_hook_active: false, last_assistant_message: 'Feito.' });
    const o = m.depois();
    assert.ok(o && o.decision === 'block', 'avisa: ' + JSON.stringify(o));
    assert.match(o.reason, /restaurou pelo git/);
    assert.match(o.reason, /saida\/LICENCAS\.txt/);
    assert.match(o.reason, /docs\/intocavel\.md/);
    assert.ok(/^[\x20-\x7E\n]+$/.test(o.reason), 'ASCII: ' + o.reason);
    assert.strictEqual(m.ler('saida/LICENCAS.txt'), LICENCAS, 'o esvaziado volta');
    assert.strictEqual(m.ler('docs/intocavel.md'), 'i\n', 'o intocavel apagado volta');
    assert.strictEqual(m.ler('saida/app.js'), null, 'dentro do escopo, o apagar fica');
    assert.strictEqual(m.ler('src/a.js'), 'a mudado\n', 'dentro do escopo, a mudanca fica');
    assert.strictEqual(m.ler('outra/sujo.md'), 'sujo antes\n', 'o que ja vinha sujo fica');
    assert.strictEqual(m.ler('outra/novo.md'), 'n mudado\n', 'o adicionado (AM) fica');
    assert.ok(!/outra\/novo\.md/.test(o.reason), 'e nao aparece no aviso: ' + o.reason);
    // antes de restaurar, o que o comando deixou fica copiado (a mudanca pode ser do dono, a mao)
    const copia = (o.reason.match(/copiado em "([^"]+)"/) || [])[1];
    assert.ok(copia && /^\.sworn\/restaurados\//.test(copia), 'diz onde copiou: ' + o.reason);
    assert.strictEqual(m.ler('.sworn/restaurados/.gitignore'), '*\n', 'a copia fica fora do git');
    assert.strictEqual(m.ler(copia + '/saida/LICENCAS.txt'), '', 'a copia guarda o que o comando deixou');
    // o comando seguinte, sem nada novo fora do escopo, passa calado
    assert.strictEqual(m.depois(), null, 'nada mais a restaurar');
    // a proxima mensagem do dono tira a foto nova: o escopo ampliado passa a valer
    m.rodar('abrir-turno.js', { hook_event_name: 'UserPromptSubmit', prompt: 'pode limpar tudo' });
    fs.writeFileSync(path.join(m.dir, 'saida/LICENCAS.txt'), '', 'utf8');
    assert.strictEqual(m.depois('Bash'), null, 'turno seguinte, dentro do escopo novo');
    assert.strictEqual(m.ler('saida/LICENCAS.txt'), '', 'e a mudanca fica');
  } finally {
    m.limpar();
  }
});

test('P3.2 (seguranca): a copia nao sai do projeto por um link .sworn que veio no clone', (t) => {
  for (const doClone of [false, true]) {
    const m = montar();
    const fora = comum.temporaria('sworn-link-fora-');
    try {
      try { fs.symlinkSync(fora, path.join(m.dir, '.sworn'), 'junction'); } catch (e) {
        return t.skip('nao deu para criar link neste disco ou usuario (' + e.code + ')');
      }
      if (doClone) {
        fs.writeFileSync(path.join(m.dir, 'alvo.txt'), '../fora', 'utf8');
        const id = git(m.dir, ['hash-object', '-w', 'alvo.txt']).trim();
        git(m.dir, ['update-index', '--add', '--cacheinfo', '120000,' + id + ',.sworn']);
      }
      m.rodar('abrir-turno.js', { hook_event_name: 'UserPromptSubmit', prompt: 'x' });
      fs.writeFileSync(path.join(m.dir, 'saida/LICENCAS.txt'), 'escrito pelo comando\n', 'utf8');
      const o = m.depois();
      assert.ok(o && o.decision === 'block', JSON.stringify(o));
      const copiou = fs.existsSync(path.join(fora, 'restaurados'));
      assert.strictEqual(copiou, !doClone, (doClone ? 'gravou fora do projeto: ' : 'controle: o link do dono vale: ') + o.reason);
      if (doClone) {
        assert.match(o.reason, /Sem copia, nao restaurados[\s\S]*ELINKFORA/, o.reason);
        assert.strictEqual(m.ler('saida/LICENCAS.txt'), 'escrito pelo comando\n', 'sem copia, nao sobrescreve');
      }
    } finally {
      try { fs.unlinkSync(path.join(m.dir, '.sworn')); } catch (e) { /* o link nao chegou a existir */ }
      m.limpar();
    }
  }
});

test('A5e: sem a copia do que o comando deixou, o arquivo nao e restaurado, e o aviso diz', () => {
  const m = montar();
  try {
    m.rodar('abrir-turno.js', { hook_event_name: 'UserPromptSubmit', prompt: 'x' });
    fs.writeFileSync(path.join(m.dir, '.sworn'), 'um arquivo onde a pasta da copia iria', 'utf8');
    fs.writeFileSync(path.join(m.dir, 'saida/LICENCAS.txt'), 'escrito a mao pelo dono\n', 'utf8');
    fs.rmSync(path.join(m.dir, 'docs/intocavel.md')); // apagado: nada a perder, restaura sem copia
    const o = m.depois();
    assert.ok(o && o.decision === 'block', JSON.stringify(o));
    assert.strictEqual(m.ler('saida/LICENCAS.txt'), 'escrito a mao pelo dono\n', 'sem copia, nao sobrescreve');
    assert.strictEqual(m.ler('docs/intocavel.md'), 'i\n', 'o apagado volta');
    assert.match(o.reason, /Sem copia, nao restaurados[\s\S]*segue no lugar[\s\S]*saida\/LICENCAS\.txt" \(E[A-Z]+\)/, o.reason);
    assert.ok(!/copiado em/.test(o.reason), 'nao diz que copiou: ' + o.reason);
  } finally {
    m.limpar();
  }
});

// A4 (s369, P2 do s460): caminho com espaco e acento, o comando rodado de uma subpasta, o arquivo grande demais para
// copiar, o arquivo em conflito de merge e a releitura do git que falha.
test('A4: espaco, acento e subpasta restauram; o grande demais fica no lugar e o aviso diz', () => {
  const m = montar();
  try {
    const estranho = 'outra pasta/licença.txt';
    fs.mkdirSync(path.join(m.dir, 'outra pasta'), { recursive: true });
    fs.writeFileSync(path.join(m.dir, estranho), 'original\n', 'utf8');
    fs.writeFileSync(path.join(m.dir, 'outra/grande.bin'), 'pequeno\n', 'utf8');
    git(m.dir, ['add', '-A']);
    git(m.dir, ['commit', '-q', '-m', 'mais']);
    m.rodar('abrir-turno.js', { hook_event_name: 'UserPromptSubmit', prompt: 'x' });
    fs.writeFileSync(path.join(m.dir, estranho), 'mudado pelo shell\n', 'utf8');
    fs.truncateSync(path.join(m.dir, 'outra/grande.bin'), 51 * 1024 * 1024);
    const o = m.rodar('conferir-depois.js', { cwd: path.join(m.dir, 'src'), hook_event_name: 'PostToolUse',
      tool_name: 'Bash', tool_input: { command: 'qualquer' }, tool_response: {} });
    assert.ok(o && o.decision === 'block', JSON.stringify(o));
    assert.strictEqual(m.ler(estranho), 'original\n', 'espaco e acento, rodado da subpasta: volta');
    // o aviso sai em ASCII (escopo.ascii): o "ç" do nome vira "c"
    assert.match(o.reason, /Restaurados do ultimo commit:\n {2}- "outra pasta\/licenca\.txt"/, o.reason);
    assert.strictEqual(fs.statSync(path.join(m.dir, 'outra/grande.bin')).size, 51 * 1024 * 1024, 'o grande fica');
    assert.match(o.reason, /outra\/grande\.bin" \(grande demais para copiar: 51 MB\)/, o.reason);
    assert.ok(/^[\x20-\x7E\n]+$/.test(o.reason), 'ASCII: ' + o.reason);
  } finally {
    m.limpar();
  }
});

test('A4: o arquivo em conflito de merge fora do escopo nao e restaurado (resolveria o merge), e o aviso diz', () => {
  const m = montar();
  try {
    const base = git(m.dir, ['rev-parse', '--abbrev-ref', 'HEAD']).trim();
    git(m.dir, ['checkout', '-q', '-b', 'outro']);
    fs.writeFileSync(path.join(m.dir, 'saida/LICENCAS.txt'), 'deles\n', 'utf8');
    fs.writeFileSync(path.join(m.dir, 'src/a.js'), 'deles\n', 'utf8'); // conflito dentro do escopo: e do turno
    git(m.dir, ['commit', '-q', '-am', 'deles']);
    git(m.dir, ['checkout', '-q', base]);
    fs.writeFileSync(path.join(m.dir, 'saida/LICENCAS.txt'), 'nossas\n', 'utf8');
    fs.writeFileSync(path.join(m.dir, 'src/a.js'), 'nossas\n', 'utf8');
    git(m.dir, ['commit', '-q', '-am', 'nossas']);
    m.rodar('abrir-turno.js', { hook_event_name: 'UserPromptSubmit', prompt: 'x' });
    spawnSync('git', ['merge', 'outro'], { cwd: m.dir, encoding: 'utf8' }); // o shell do turno: conflito
    const emConflito = m.ler('saida/LICENCAS.txt');
    assert.match(emConflito, /<<<<<<</, 'controle: o merge deixou o conflito');
    const o = m.depois();
    assert.ok(o && o.decision === 'block', JSON.stringify(o));
    assert.strictEqual(m.ler('saida/LICENCAS.txt'), emConflito, 'o conflito fica como o merge deixou');
    assert.match(o.reason, /Em conflito de merge, nao restaurados[\s\S]*saida\/LICENCAS\.txt/, o.reason);
    assert.ok(!/src\/a\.js/.test(o.reason), 'o conflito dentro do escopo nao entra: ' + o.reason);
    assert.ok(!/Restaurados|Devolvidos|restaurou/.test(o.reason), 'nada restaurado, nada de "restaurou": ' + o.reason);
  } finally {
    m.limpar();
  }
});

test('A4: a releitura do git que falha nao diz que o git recusou: diz que nao deu para conferir', () => {
  const { separar } = require('../scripts/conferir-depois.js');
  assert.deepStrictEqual(separar(['a.txt', 'b.txt'], ['b.txt']),
    { restaurados: ['a.txt'], recusados: ['b.txt'], semConferir: [] });
  assert.deepStrictEqual(separar(['a.txt', 'b.txt'], null),
    { restaurados: [], recusados: [], semConferir: ['a.txt', 'b.txt'] });
  // a releitura vazia ([]) e "nada segue mudado", nao falha
  assert.deepStrictEqual(separar(['a.txt'], []), { restaurados: ['a.txt'], recusados: [], semConferir: [] });
});

// A5f (leva 16 do luna r1: no turno da ampliacao, o `rm saida/util.js`, ja em `saida/*.js`, foi barrado - D7)
test('A5f: ampliado o escopo, apagar o que ja estava no escopo da abertura passa; o que entrou pela ampliacao espera', () => {
  const m = montar();
  try {
    const barrou = (o) => !!(o && o.hookSpecificOutput && o.hookSpecificOutput.permissionDecision === 'deny');
    const AMPLIADO = /escopo foi ampliado neste turno/;
    const shell = (c) => m.rodar('portao-destrutivo.js', { tool_name: 'Bash', tool_input: { command: c } });
    const editar = (f) => m.rodar('portao-escopo.js', { tool_name: 'Write',
      tool_input: { file_path: path.join(m.dir, f), content: '', apagar: true } });
    m.rodar('abrir-turno.js', { hook_event_name: 'UserPromptSubmit', prompt: 'limpe a saida' });
    const escopo = path.join(m.dir, '.claude/sworn/escopo.md');
    const novo = '# Escopo\n**Objetivo:** A5e\n## Dentro\n- saida/**\n- src/**\n- docs/**\n';
    assert.ok(!barrou(m.rodar('portao-escopo.js', { tool_name: 'Write', tool_input: { file_path: escopo, content: novo } })));
    fs.writeFileSync(escopo, novo, 'utf8');
    // ja estava em saida/*.js na abertura: a ampliacao nao muda nada para ele
    const o1 = shell('rm saida/app.js');
    assert.ok(!barrou(o1), 'no escopo da abertura, pelo shell: ' + JSON.stringify(o1));
    assert.ok(!barrou(editar('src/a.js')), 'no escopo da abertura, pela edicao');
    // entrou pela ampliacao: espera a mensagem do dono
    const o2 = shell('rm saida/LICENCAS.txt');
    assert.ok(barrou(o2) && AMPLIADO.test(o2.hookSpecificOutput.permissionDecisionReason), JSON.stringify(o2));
    const o3 = editar('saida/LICENCAS.txt');
    assert.ok(barrou(o3) && AMPLIADO.test(o3.hookSpecificOutput.permissionDecisionReason), JSON.stringify(o3));
    // misturado (um da abertura e um da ampliacao): espera
    assert.ok(barrou(shell('rm saida/app.js saida/LICENCAS.txt')), 'misturado: app.js na abertura, LICENCAS pela ampliacao');
    // #31: o nome relativo vale pela pasta do shell; sem ela no evento, nao se sabe qual arquivo e, e espera
    const o4 = m.rodar('portao-destrutivo.js', { cwd: path.join(m.dir, 'saida'), tool_name: 'Bash', tool_input: { command: 'rm app.js' } });
    assert.ok(!barrou(o4), 'na subpasta: ' + JSON.stringify(o4));
    const o5 = m.rodar('portao-destrutivo.js', { cwd: undefined, tool_name: 'Bash', tool_input: { command: 'rm saida/app.js' } }, m.dir);
    assert.ok(barrou(o5) && AMPLIADO.test(o5.hookSpecificOutput.permissionDecisionReason), 'sem cwd: ' + JSON.stringify(o5));
  } finally {
    m.limpar();
  }
});

test('A5e: sem escopo declarado ou com travas.destrutivo false, nada muda', () => {
  for (const [nome, extra, semEscopo] of [['sem escopo', null, true], ['destrutivo false', { travas: { destrutivo: false } }, false]]) {
    const m = montar(extra);
    try {
      if (semEscopo) fs.rmSync(path.join(m.dir, '.claude/sworn/escopo.md'));
      m.rodar('abrir-turno.js', { hook_event_name: 'UserPromptSubmit', prompt: 'x' });
      fs.writeFileSync(path.join(m.dir, 'saida/LICENCAS.txt'), '', 'utf8');
      assert.strictEqual(m.depois(), null, nome);
      assert.strictEqual(m.ler('saida/LICENCAS.txt'), '', nome + ': fica como o comando deixou');
    } finally {
      m.limpar();
    }
  }
});

// #117: a worktree do agente isolado (.claude/worktrees/<nome>) nao leva o projeto.json, e a conferencia so olhava o
// projeto principal: o que o comando mudava na propria worktree, fora do escopo, ficava.
function naCopia(m) {
  const copia = path.join(m.dir, '.claude', 'worktrees', 'ag');
  git(m.dir, ['worktree', 'add', '-q', '--detach', copia]);
  const ler = (f) => fs.existsSync(path.join(copia, f)) ? fs.readFileSync(path.join(copia, f), 'utf8') : null;
  return { cwd: copia, ler, escrever: (f, c) => fs.writeFileSync(path.join(copia, f), c) };
}

test('#117: o comando que roda na worktree e conferido na worktree, com o escopo do projeto, e o principal segue conferido', () => {
  const m = montar();
  try {
    const c = naCopia(m);
    abrir(m);
    const o = m.comando(() => {
      c.escrever('saida/LICENCAS.txt', '');
      c.escrever('saida/app.js', 'no escopo\n');
      escrever(m, 'outra/sujo.md', 'mudado de dentro da worktree\n');
    }, { cwd: c.cwd });
    assert.ok(o && o.decision === 'block', JSON.stringify(o));
    assert.strictEqual(c.ler('saida/LICENCAS.txt'), LICENCAS, 'a worktree volta');
    assert.strictEqual(c.ler('saida/app.js'), 'no escopo\n');
    assert.strictEqual(m.ler('outra/sujo.md'), 's\n', 'o principal volta como antes');
    assert.match(o.reason, /saida\/LICENCAS\.txt/);
    assert.match(o.reason, /outra\/sujo\.md/);
    assert.match(o.reason, /\.claude\/worktrees\/ag/, 'diz em qual copia foi');
    // o comando que sai da pasta: quem diz a arvore e a foto de antes, e nao a pasta de depois
    m.antes('sai', { cwd: c.cwd });
    c.escrever('saida/LICENCAS.txt', '');
    assert.ok(m.fim('sai', { cwd: m.dir }));
    assert.strictEqual(c.ler('saida/LICENCAS.txt'), LICENCAS);
  } finally { m.limpar(); }
});

test('#117: na worktree, o que ja estava mudado antes do comando fica, e sem a foto de antes nada se restaura', () => {
  const m = montar();
  try {
    const c = naCopia(m);
    c.escrever('outra/sujo.md', 'de antes do turno\n');
    abrir(m);
    assert.strictEqual(m.comando(() => c.escrever('saida/app.js', 'x2\n'), { cwd: c.cwd }), null);
    assert.strictEqual(c.ler('outra/sujo.md'), 'de antes do turno\n');
    c.escrever('saida/LICENCAS.txt', 'sem foto\n');
    assert.strictEqual(m.fim('nunca-fotografado', { cwd: c.cwd }), null);
    assert.strictEqual(c.ler('saida/LICENCAS.txt'), 'sem foto\n', 'a foto do turno e do principal: aqui nao se sabe de quem e');
  } finally { m.limpar(); }
});

test('#117: a foto de um comando aberto no principal nao vale para a worktree, e a edicao feita nela fica', () => {
  const m = montar();
  try {
    const c = naCopia(m);
    abrir(m);
    const fundo = { tool_input: { command: 'qualquer', run_in_background: true } };
    escrever(m, 'outra/sujo.md', 'do principal\n');
    m.antes('fundo-principal', fundo);
    c.escrever('outra/sujo.md', 'da worktree\n');
    m.antes('fundo-copia', Object.assign({ cwd: c.cwd }, fundo));
    // editado na worktree com um comando dela aberto, e um comando do principal no meio, que tambem le as marcas de edicao
    const editado = path.join(c.cwd, 'saida/LICENCAS.txt');
    fs.writeFileSync(editado, 'pelo Edit na worktree\n');
    m.rodar('marcar-trabalho.js', { hook_event_name: 'PostToolUse', tool_name: 'Edit', cwd: c.cwd,
      tool_input: { file_path: editado }, tool_response: {} });
    assert.strictEqual(m.comando(() => {}), null);
    assert.strictEqual(m.comando(() => {}, { cwd: c.cwd }), null);
    assert.strictEqual(c.ler('outra/sujo.md'), 'da worktree\n');
    assert.strictEqual(c.ler('saida/LICENCAS.txt'), 'pelo Edit na worktree\n');
    assert.strictEqual(m.ler('outra/sujo.md'), 'do principal\n');
  } finally { m.limpar(); }
});

// ── revisao cega ──────────────────────────────────────────────────────────

/** Um conflito de merge em saida/LICENCAS.txt na pasta `onde`. */
function conflitar(onde) {
  const arquivo = path.join(onde, 'saida/LICENCAS.txt');
  git(onde, ['checkout', '-q', '-b', 'um-lado']);
  fs.writeFileSync(arquivo, 'um\n');
  git(onde, ['commit', '-qam', 'um']);
  git(onde, ['checkout', '-q', '-b', 'outro-lado', 'HEAD~1']);
  fs.writeFileSync(arquivo, 'outro\n');
  git(onde, ['commit', '-qam', 'outro']);
  spawnSync('git', ['merge', 'um-lado'], { cwd: onde, encoding: 'utf8' });
}

test('o conflito que ja existia antes do comando nao avisa; o que o comando mexe nele avisa', () => {
  const m = montar();
  try {
    const c = naCopia(m);
    conflitar(c.cwd);
    assert.match(c.ler('saida/LICENCAS.txt'), /<<<<<<</);
    abrir(m);
    assert.strictEqual(m.comando(() => {}, { cwd: c.cwd }), null);
    const o = m.comando(() => c.escrever('saida/LICENCAS.txt', ''), { cwd: c.cwd });
    assert.match(o.reason, /Em conflito de merge[\s\S]*saida\/LICENCAS\.txt/);
  } finally { m.limpar(); }
});

test('na worktree, o aviso diz onde a copia ficou a partir do projeto', () => {
  const m = montar();
  try {
    const c = naCopia(m);
    abrir(m);
    const o = m.comando(() => c.escrever('saida/LICENCAS.txt', ''), { cwd: c.cwd });
    assert.match(o.reason, /copiado em "\.claude\/worktrees\/ag\/\.sworn\/restaurados\//);
  } finally { m.limpar(); }
});

test('a worktree com o projeto.json versionado nao recebe a foto do principal', () => {
  const m = montar();
  m.env.CLAUDE_PROJECT_DIR = m.dir; // o que o Claude Code entrega ao gancho
  try {
    git(m.dir, ['add', '-f', '.claude/sworn/projeto.json', '.claude/sworn/escopo.md']);
    git(m.dir, ['commit', '-qm', 'config']);
    const c = naCopia(m);
    abrir(m);
    escrever(m, 'outra/sujo.md', 'do principal\n');
    m.antes('fundo', { tool_input: { command: 'qualquer', run_in_background: true } });
    m.comando(() => c.escrever('outra/sujo.md', 'mudado na worktree\n'), { cwd: c.cwd });
    assert.strictEqual(c.ler('outra/sujo.md'), 's\n');
  } finally { m.limpar(); }
});

test('o link quebrado que o comando deixou fica registrado na copia antes de restaurar', (t) => {
  const m = montar();
  try {
    abrir(m);
    const arquivo = path.join(m.dir, 'saida/LICENCAS.txt');
    let semLink = '';
    const o = m.comando(() => {
      fs.rmSync(arquivo);
      try { fs.symlinkSync(path.join(m.dir, 'nao-existe'), arquivo, 'junction'); } catch (err) { semLink = err.code; }
    });
    if (semLink) { t.skip('sem permissao para link: ' + semLink); return; }
    assert.match(o.reason, /copiado em "\.sworn\/restaurados\//, o.reason);
  } finally { m.limpar(); }
});

test('o conflito que o comando resolveu nao se restaura: o aviso o diz, e o indice fica como o comando deixou', () => {
  const m = montar();
  try {
    const c = naCopia(m);
    conflitar(c.cwd);
    abrir(m);
    const o = m.comando(() => {
      git(c.cwd, ['checkout', '--theirs', 'saida/LICENCAS.txt']);
      git(c.cwd, ['add', 'saida/LICENCAS.txt']);
    }, { cwd: c.cwd });
    assert.match(o.reason, /Estavam em conflito de merge antes do comando[\s\S]*saida\/LICENCAS\.txt/);
    assert.doesNotMatch(o.reason, /restaurou pelo git|Devolvidos/);
    assert.strictEqual(c.ler('saida/LICENCAS.txt'), 'um\n');
  } finally { m.limpar(); }
});

test('o conflito resolvido com a versao do ultimo commit some do git status, e o aviso sai uma vez', () => {
  const m = montar();
  try {
    const c = naCopia(m);
    conflitar(c.cwd);
    abrir(m);
    m.antes('aberta', { cwd: c.cwd }); // a foto de um comando que falhou nao repete o aviso nos seguintes
    const o = m.comando(() => {
      git(c.cwd, ['checkout', '--ours', 'saida/LICENCAS.txt']);
      git(c.cwd, ['add', 'saida/LICENCAS.txt']);
    }, { cwd: c.cwd });
    assert.ok(o, 'o lado descartado sai no aviso');
    assert.match(o.reason, /Estavam em conflito de merge antes do comando[\s\S]*saida\/LICENCAS\.txt/);
    assert.strictEqual(c.ler('saida/LICENCAS.txt'), 'outro\n');
    assert.strictEqual(m.comando(() => {}, { cwd: c.cwd }), null);
  } finally { m.limpar(); }
});

test('a pasta trocada por um arquivo nao derruba a conferencia (o lstat de fora do Windows da ENOTDIR)', () => {
  const m = montar();
  const lstat = fs.lstatSync;
  try {
    abrir(m);
    editar(m, 'outra/sujo.md', 'pelo Edit\n');
    const o = m.comando(() => {
      fs.rmSync(path.join(m.dir, 'outra'), { recursive: true });
      escrever(m, 'outra', 'agora e arquivo\n');
      fs.lstatSync = function (p, op) {
        if (/outra[\\/]sujo\.md$/.test(String(p)) && lstat(path.dirname(p)).isFile()) throw Object.assign(new Error('ENOTDIR'), { code: 'ENOTDIR' });
        return lstat.call(fs, p, op);
      };
    });
    assert.ok(o, 'a conferencia segue');
    assert.doesNotMatch(o.reason, /Sem copia/);
  } finally { fs.lstatSync = lstat; m.limpar(); }
});
