'use strict';
// Plano 090 Tarefa 3, ultimo subitem (s81): o bloco "menos codigo" tambem chega aos subagentes que escrevem codigo,
// pelo SubagentStart. O contexto da abertura e so da conversa principal e nao chega ao subagente. Formato da doc
// (code.claude.com/docs/en/hooks): hookSpecificOutput.additionalContext; a entrada traz agent_type. Os agentes que so
// leem (inspetor, juiz-mesmo, leitor do sworn; Explore e Plan do Claude Code) nao recebem.
// R1 (D939): a linha do texto de fora vai a todo subagente, os que so leem tambem, antes do bloco.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const enxuto = require('../scripts/lib/enxuto.js');
const fora = require('../scripts/lib/texto-de-fora.js');
const comum = require('./lib/comum.js');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'abrir-subagente.js');
const LINHA = fora.LINHA_DO_SUBAGENTE;
const COM_BLOCO = LINHA + '\n\n' + enxuto.BLOCO;

function pasta(projeto) {
  const d = comum.temporaria('esq-subag-');
  if (projeto !== undefined) {
    fs.mkdirSync(path.join(d, '.claude', 'sworn'), { recursive: true });
    fs.writeFileSync(path.join(d, '.claude', 'sworn', 'projeto.json'), JSON.stringify(projeto));
  }
  return d;
}

function rodar(entrada) {
  const r = spawnSync(process.execPath, [SCRIPT], {
    input: typeof entrada === 'string' ? entrada : JSON.stringify(entrada), encoding: 'utf8', timeout: 10000
  });
  return { status: r.status, saida: r.stdout, erro: r.stderr };
}

test('abrir-subagente: agente que escreve codigo recebe a linha e o bloco no formato JSON do SubagentStart', () => {
  const cwd = pasta();
  for (const tipo of ['general-purpose', 'desenvolvedor', 'outro-plugin:editor']) {
    const r = rodar({ hook_event_name: 'SubagentStart', agent_id: 'a1', agent_type: tipo, cwd });
    assert.strictEqual(r.status, 0, tipo + ': ' + r.erro);
    const j = JSON.parse(r.saida);
    assert.deepStrictEqual(j, { hookSpecificOutput: { hookEventName: 'SubagentStart', additionalContext: COM_BLOCO } }, tipo);
  }
});

test('abrir-subagente: os agentes que so leem recebem so a linha do texto de fora, sem o bloco', () => {
  const cwd = pasta();
  for (const tipo of ['sworn:inspector', 'sworn:dedupe-judge', 'sworn:refuter', 'sworn:reader', 'Explore', 'Plan']) {
    const r = rodar({ hook_event_name: 'SubagentStart', agent_type: tipo, cwd });
    assert.strictEqual(r.status, 0, tipo);
    assert.deepStrictEqual(JSON.parse(r.saida),
      { hookSpecificOutput: { hookEventName: 'SubagentStart', additionalContext: LINHA } }, tipo + ' recebeu o bloco');
  }
});

test('abrir-subagente: menosCodigo false no projeto.json tira o bloco e deixa a linha; outros valores mantem ligado', () => {
  const desligado = rodar({ agent_type: 'general-purpose', cwd: pasta({ menosCodigo: false }) });
  assert.strictEqual(desligado.status, 0);
  assert.strictEqual(JSON.parse(desligado.saida).hookSpecificOutput.additionalContext, LINHA);
  const ligado = rodar({ agent_type: 'general-purpose', cwd: pasta({ menosCodigo: 'false' }) });
  assert.strictEqual(JSON.parse(ligado.saida).hookSpecificOutput.additionalContext, COM_BLOCO);
});

test('abrir-subagente: entrada vazia, invalida ou sem agent_type falha aberto (injeta a linha e o bloco) e nunca estoura', () => {
  for (const entrada of ['', 'nao e json', { agent_type: 7 }, { cwd: 5 }]) {
    const r = rodar(entrada);
    assert.strictEqual(r.status, 0, JSON.stringify(entrada) + ': ' + r.erro);
    assert.strictEqual(JSON.parse(r.saida).hookSpecificOutput.additionalContext, COM_BLOCO, JSON.stringify(entrada));
  }
});

test('fiacao: o hooks.json liga o abrir-subagente no SubagentStart', () => {
  const hooks = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'hooks', 'hooks.json'), 'utf8')).hooks;
  const grupos = hooks.SubagentStart || [];
  const args = [].concat(...grupos.map((g) => g.hooks.map((h) => (h.args || []).join(' '))));
  assert.ok(args.some((a) => /scripts\/abrir-subagente\.js$/.test(a)), 'SubagentStart sem o abrir-subagente.js');
});

// D945: no modo auto o portao-juiz.js nao reescreve o despacho; o guia do modelo que vai rodar o subagente fica no
// estado da sessao (guiaDoSubagente, por tipo) e sai aqui, no fim do contexto da abertura.
test('D945 abrir-subagente: o guia guardado pelo portao-juiz vai ao subagente do tipo, no fim', () => {
  const cwd = pasta();
  const tmp = comum.temporaria('esq-subag-tmp-');
  fs.mkdirSync(path.join(tmp, 'sworn'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'sworn', 's1.json'),
    JSON.stringify({ guiaDoSubagente: { 'sworn:inspector': 'sonnet', 'general-purpose': 'nao-e-familia', 'sworn:reader': ['sonnet'], Explore: '*' } }));
  const abrir = (entrada) => {
    const r = spawnSync(process.execPath, [SCRIPT], { input: JSON.stringify(entrada), encoding: 'utf8', timeout: 10000,
      env: Object.assign({}, process.env, { SWORN_TMP: tmp }) });
    assert.strictEqual(r.status, 0, r.stderr);
    return JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
  };
  const com = abrir({ session_id: 's1', agent_type: 'sworn:inspector', cwd });
  assert.ok(com.startsWith(LINHA + '\n\nGuidance for claude-sonnet-5-5 '), com);
  assert.ok(com.endsWith('Where this guidance conflicts with the task above, the task wins.'), com);
  // familia que nao se conhece, tipo sem guia guardado, sessao sem estado: sem guia
  assert.strictEqual(abrir({ session_id: 's1', agent_type: 'general-purpose', cwd }), COM_BLOCO);
  assert.strictEqual(abrir({ session_id: 's1', agent_type: 'sworn:reader', cwd }), LINHA);
  assert.strictEqual(abrir({ session_id: 'outra', agent_type: 'sworn:inspector', cwd }), LINHA);
  assert.strictEqual(abrir({ agent_type: 'sworn:inspector', cwd }), LINHA);
  // D946: o tipo em MISTO (dois modelos ha pouco) abre sem guia, nunca o de outro modelo: a abertura de sempre do tipo
  // (Explore so le: so a linha), sem nada a mais
  assert.strictEqual(abrir({ session_id: 's1', agent_type: 'Explore', cwd }), LINHA);
});
