'use strict';
// Pendencia #87: o aviso de laco de ferramenta (scripts/lib/laco.js). A fiacao com os ganchos esta no fim do
// test/fiacao.test.js; aqui, a conta, o teto do aviso, o que fica no estado e a falha que nao derruba o gancho.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const comum = require('./lib/comum.js');
const estado = require('../scripts/lib/estado.js');
const laco = require('../scripts/lib/laco.js');

/** Roda `fn` com o estado de sessao numa pasta so do teste; devolve o que foi ao stderr. */
function isolado(nome, fn) {
  const antes = process.env.SWORN_TMP;
  const escrever = process.stderr.write;
  let erro = '';
  process.env.SWORN_TMP = comum.pasta('laco-' + nome);
  process.stderr.write = function (t) { erro += String(t); return true; };
  try { fn(); } finally {
    process.stderr.write = escrever;
    if (antes === undefined) delete process.env.SWORN_TMP; else process.env.SWORN_TMP = antes;
  }
  return erro;
}

function chamada(mais) {
  return Object.assign({ session_id: 'l', tool_name: 'Bash', tool_input: { command: 'npm test' } }, mais);
}

/** As posicoes (de 1) das chamadas que avisaram, em `n` chamadas iguais. */
function avisaram(n, e) {
  const saem = [];
  for (let i = 1; i <= n; i++) if (laco.avisar(e)) saem.push(i);
  return saem;
}

test('#87: a chamada igual avisa na 5a vez e depois so a cada 5, e cada aviso conta no balde', () => {
  const erro = isolado('teto', () => {
    assert.deepStrictEqual(avisaram(16, chamada()), [5, 10, 15]);
    assert.strictEqual(estado.ler('l').contadores.laco_de_ferramenta, 3);
  });
  assert.strictEqual(erro, '');
});

test('#87: a chamada diferente no meio zera a conta, e outra ferramenta com a mesma entrada e outra chamada', () => {
  isolado('zera', () => {
    assert.deepStrictEqual(avisaram(4, chamada()), []);
    assert.strictEqual(laco.avisar(chamada({ tool_input: { command: 'npm run lint' } })), null);
    assert.deepStrictEqual(avisaram(4, chamada()), []);
    assert.strictEqual(laco.avisar(chamada({ tool_name: 'PowerShell' })), null);
    assert.deepStrictEqual(avisaram(5, chamada()), [5]);
  });
});

test('#87: a ordem das chaves, em qualquer nivel, e a descricao do comando nao fazem outra chamada; o valor faz', () => {
  const de = laco.impressao;
  assert.strictEqual(de('Edit', { a: 1, b: { c: [1, { d: 2, e: 3 }], f: null } }),
    de('Edit', { b: { f: null, c: [1, { e: 3, d: 2 }] }, a: 1 }));
  assert.notStrictEqual(de('Edit', { a: [1, 2] }), de('Edit', { a: [2, 1] }), 'a ordem da lista conta');
  assert.strictEqual(de('Bash', { command: 'x', description: 'Roda' }), de('Bash', { command: 'x', description: 'Tenta de novo' }));
  assert.notStrictEqual(de('Bash', { command: 'x' }), de('Bash', { command: 'x', timeout: 9 }));
  assert.notStrictEqual(de('Grep', { description: 'a' }), de('Grep', { description: 'b' }), 'so no shell e no Agent a descricao sai');
});

test('#118: MCP, Agent e WebFetch contam como as outras, e a descricao do despacho reescrita nao faz outra chamada', () => {
  isolado('mcp', () => {
    assert.deepStrictEqual(avisaram(6, chamada({ tool_name: 'mcp__banco__consultar', tool_input: { sql: 'select 1' } })), [5]);
    assert.deepStrictEqual(avisaram(6, chamada({ tool_name: 'WebFetch', tool_input: { url: 'https://x.invalid', prompt: 'p' } })), [5]);
  });
  const de = laco.impressao;
  for (const nome of ['Agent', 'Task']) {
    assert.strictEqual(de(nome, { prompt: 'p', description: 'Procura' }), de(nome, { prompt: 'p', description: 'Procura de novo' }), nome);
    assert.notStrictEqual(de(nome, { prompt: 'p' }), de(nome, { prompt: 'q' }), nome);
  }
});

test('#87: cada subagente tem a sua conta na mesma sessao, e a lista do estado tem teto', () => {
  isolado('agentes', () => {
    for (let i = 0; i < 4; i++) {
      assert.strictEqual(laco.avisar(chamada()), null);
      assert.strictEqual(laco.avisar(chamada({ agent_id: 'a1' })), null);
    }
    assert.ok(laco.avisar(chamada({ agent_id: 'a1' })), 'a 5a do subagente');
    assert.ok(laco.avisar(chamada()), 'a 5a do agente principal');
    for (let i = 0; i < 60; i++) laco.avisar(chamada({ agent_id: 'x' + i }));
    assert.strictEqual(estado.ler('l').chamadasSeguidas.length, 50);
  });
});

test('#87: nem o estado nem o aviso levam o texto do comando; o aviso e curto, em ASCII e diz que nao barra', () => {
  const segredo = 'sk-' + 'x9'.repeat(12);
  isolado('segredo', () => {
    let aviso = null;
    for (let i = 0; i < 5; i++) aviso = laco.avisar(chamada({ tool_input: { command: 'curl -H "X: ' + segredo + '"' } }));
    assert.match(aviso, /Bash/);
    assert.match(aviso, /rodou 5 vezes com a mesma entrada, sem outra chamada diferente que o sworn veja entre elas\./);
    assert.ok(aviso.indexOf('seguidas') === -1, 'o sworn nao ve toda chamada: ' + aviso);
    assert.match(aviso, /de proposito/);
    assert.ok(aviso.indexOf(segredo) === -1 && aviso.indexOf('curl') === -1, aviso);
    assert.ok(fs.readFileSync(estado.caminhoSessao('l'), 'utf8').indexOf(segredo) === -1);
    // o arquivo sai citado, sem o caractere cru e com teto; do caminho longo fica o fim, com o nome do arquivo
    const alvo = 'src/' + 'z'.repeat(400) + '/a\u{202E}\u{E7}b.js';
    for (let i = 0; i < 5; i++) aviso = laco.avisar(chamada({ tool_name: 'Read', tool_input: { file_path: alvo } }));
    const citado = /Read em "(\.\.\.z+\/a\?cb\.js)" rodou/.exec(aviso);
    assert.ok(citado, aviso);
    assert.strictEqual(citado[1].length, 200);
    // o caminho que cabe sai inteiro, sem reticencias
    for (let i = 0; i < 5; i++) aviso = laco.avisar(chamada({ tool_name: 'Edit', tool_input: { file_path: 'src/a.js' } }));
    assert.match(aviso, /Edit em "src\/a\.js" rodou/);
    assert.match(aviso, /^[\n\x20-\x7E]*$/);
    assert.ok(aviso.length < 600, 'aviso longo: ' + aviso.length);
  });
});

test('#87: o estado torto recomeca a conta em vez de lancar', () => {
  for (const torto of ['x', 7, { a: 1 }, [null, 3, { agente: '', impressao: 1, vezes: 'dois' }]]) {
    const erro = isolado('torto', () => {
      estado.gravar('l', { chamadasSeguidas: torto });
      assert.deepStrictEqual(avisaram(5, chamada()), [5], JSON.stringify(torto));
    });
    assert.strictEqual(erro, '');
  }
});

test('#87: o contador que falha nao cala o aviso da 5a vez', () => {
  const incrementar = estado.incrementar;
  estado.incrementar = function () { throw new Error('contador fora do ar'); };
  try {
    const erro = isolado('contador', () => {
      assert.deepStrictEqual(avisaram(5, chamada()), [5]);
    });
    assert.strictEqual(erro, '');
  } finally { estado.incrementar = incrementar; }
});

test('#87: o estado fora do ar e a entrada sem o que comparar nao lancam nem avisam, e o stderr diz que nao conferiu', () => {
  const erro = isolado('fora', () => {
    const arquivo = path.join(process.env.SWORN_TMP, 'nao-e-pasta');
    fs.writeFileSync(arquivo, '');
    process.env.SWORN_TMP = arquivo;
    assert.strictEqual(laco.avisar(chamada()), null);
  });
  assert.match(erro, /^sworn: a chamada repetida nao foi conferida \(.+\)\.\n$/);
  const semEntrada = isolado('sem', () => {
    assert.strictEqual(laco.avisar({ session_id: 'l', tool_name: 'Bash' }), null);
  });
  assert.match(semEntrada, /nao foi conferida/);
});
