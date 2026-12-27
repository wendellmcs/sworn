'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const ev =require('../scripts/lib/evidencia.js');
const comum = require('./lib/comum.js');

// P17-93 (H1): a largura de linha que todo motivo cumpre: o citado() corta o comando em 120, e o recuo leva 2.
const LARGURA_MAX = 122;
const cabe = (m) => m.split('\n').every((l) => l.length <= LARGURA_MAX);

test('evidencia: alegacao sem bloco e sem ressalva bloqueia', () => {
  assert.strictEqual(ev.deveBloquear('Pronto, os testes passaram.'), true);
  assert.strictEqual(ev.deveBloquear('Corrigido e funcionando.'), true);
  assert.strictEqual(ev.deveBloquear('All tests pass now.'), true);
});

test('evidencia: alegacao COM bloco de saida passa', () => {
  const texto = 'Os testes passaram.\n\n```\n$ npm test\n# pass 12\n# fail 0\n```';
  assert.strictEqual(ev.deveBloquear(texto), false);
});

test('evidencia: alegacao COM declaracao de nao-rodado passa', () => {
  assert.strictEqual(ev.deveBloquear('Implementado. Nao rodei os testes: nao ha runner neste repo.'), false);
  assert.strictEqual(ev.deveBloquear('Corrigido, mas nao testei em Windows.'), false);
});

test('evidencia: conversa sem alegacao passa', () => {
  assert.strictEqual(ev.deveBloquear('O arquivo de rotas fica em src/rotas.js.'), false);
  assert.strictEqual(ev.deveBloquear(''), false);
  assert.strictEqual(ev.deveBloquear(undefined), false);
});

test('evidencia: alegacao DENTRO de bloco de codigo nao conta como alegacao', () => {
  const texto = 'Ajustei o texto do botao.\n\n```js\nconst msg = "pronto";\n```';
  const a = ev.analisar(texto);
  assert.strictEqual(a.alegaSucesso, false, 'a palavra estava dentro do bloco');
  assert.strictEqual(ev.deveBloquear(texto), false);
});

test('evidencia: analisar separa os tres sinais', () => {
  const a = ev.analisar('Passou.');
  assert.deepStrictEqual(a, { alegaSucesso: true, temBloco: false, declaraNaoRodou: false });
});

test('evidencia: MOTIVO e ASCII puro (R5) e diz o que fazer', () => {
  assert.ok(/^[\x20-\x7E\n]+$/.test(ev.MOTIVO), 'MOTIVO tem caractere fora de ASCII');
  assert.ok(ev.MOTIVO.includes('declare'));
  assert.ok(ev.MOTIVO.includes('```') || ev.MOTIVO.includes('bloco'));
});

// D31: a trava para de aceitar qualquer par de crases.

test('evidencia D31: bloco vazio de crases nao conta como evidencia (burla fechada)', () => {
  const texto = 'Pronto, os testes passaram.\n\n```\n```';
  assert.strictEqual(ev.deveBloquear(texto), true);
});

test('evidencia D31: bloco de codigo-fonte nao conta como evidencia (burla fechada)', () => {
  const texto = 'Pronto, os testes passaram.\n\n```js\nconsole.log("ok");\n```';
  assert.strictEqual(ev.deveBloquear(texto), true);
});

test('evidencia D31: "sem teste" solto nao conta mais como ressalva honesta (burla fechada)', () => {
  const texto = 'Pronto, sem teste.';
  assert.strictEqual(ev.deveBloquear(texto), true);
});

// D634 (7a): o bloco que mostra falha nao prova sucesso.

test('evidencia D634: alegacao com so blocos que mostram falha -> deveBloquearPorFalha', () => {
  // P17-98 (H1): cada saida com o executor que a escreve
  const falhas = [
    '# tests 5\n# pass 2\n# fail 3', // tap (node --test --test-reporter=tap)
    '  2 failing', // mocha
    'ok 1 - a\nnot ok 2 - b', // tap, linha a linha
    '$ npm test\nExit code 1', // shell: o codigo de saida
    'npm ERR! Test failed.', // npm
    'Command timed out after 2m', // o tempo esgotado do harness, em ingles
    '1 test failed', // jest e vitest
    'tempo esgotado', // o tempo esgotado, em portugues
    'failures: 4' // junit e pytest
  ];
  for (const f of falhas) {
    const texto = 'Pronto, os testes passaram.\n\n```\n' + f + '\n```';
    assert.strictEqual(ev.deveBloquearPorFalha(texto), true, 'devia ver falha em: ' + JSON.stringify(f));
    assert.strictEqual(ev.deveBloquear(texto), false, 'o bloco existe: a trava de sem-evidencia nao muda');
  }
});

test('evidencia D634: "fail 0", TODO do tap e saida limpa nao sao falha', () => {
  for (const b of ['# pass 12\n# fail 0', 'tests 12 | pass 12 | fail 0', '0 failed, 10 passed', 'not ok 3 - x # TODO depois\nok 4 - y', 'exit code 0']) {
    assert.strictEqual(ev.deveBloquearPorFalha('Pronto, passou.\n```\n' + b + '\n```'), false, 'falso positivo em: ' + JSON.stringify(b));
  }
});

test('evidencia D634: um bloco que passa ao lado do que falhou libera ("o erro era X, agora passa")', () => {
  const texto = 'O erro era o caminho; corrigido, agora os testes passaram.\n```\n# fail 2\n```\n\n```\n# pass 5\n# fail 0\n```';
  assert.strictEqual(ev.deveBloquearPorFalha(texto), false);
  assert.strictEqual(ev.deveBloquearPorFalha(texto.replace('# pass 5\n# fail 0', '# fail 1')), true, 'controle: com os dois falhando, barra');
});

test('evidencia D634: declaraRessalva le a prosa (nao-rodou ou falha que segue), nunca o bloco', () => {
  assert.strictEqual(ev.declaraRessalva('Pronto, mas o teste de datas ainda falha.'), true);
  assert.strictEqual(ev.declaraRessalva('Pronto. Nao rodei a suite.'), true);
  assert.strictEqual(ev.declaraRessalva('Pronto.\n```\nnao rodei\n```'), false, 'a frase dentro do bloco nao e ressalva');
  assert.strictEqual(ev.declaraRessalva('Pronto, os testes passaram.'), false);
});

test('evidencia D634: os motivos do 7b e do 8 citam o comando em ASCII (R5) e curto', () => {
  const vermelho = ev.motivoTesteVermelho('npm test -- a\u00e7\u00e3o');
  assert.ok(/^[\n\x20-\x7E]*$/.test(vermelho), 'ASCII (R5): ' + vermelho);
  // R5: o motivo e ASCII puro, entao citado() troca cada caractere fora de ASCII do comando por '?' ("ação" -> "a??o").
  assert.ok(vermelho.indexOf('npm test -- a??o') !== -1, 'cada caractere fora de ASCII vira "?": ' + vermelho);
  // um comando bem maior que a linha (o citado() corta em 120)
  const longo = ev.motivoTesteVermelho('npm test ' + 'x'.repeat(3 * LARGURA_MAX));
  assert.ok(cabe(longo), 'linha acima de ' + LARGURA_MAX + ' caracteres: ' + longo);
  assert.ok(/\.\.\.$/m.test(longo), 'o comando cortado termina em "...": ' + longo);
  const prova = ev.motivoProvaNaoRodou('npm test');
  assert.ok(/prova de pronto/.test(prova) && prova.indexOf('  npm test') !== -1, prova);
  // P17-29 (H1): o motivo diz o que e a prova de pronto (a chave do projeto.json)
  for (const m of [prova, ev.motivoProvaRodando('npm test')]) {
    assert.ok(/provaDePronto/.test(m) && /\.claude\/sworn\/projeto\.json/.test(m) && cabe(m), m);
  }
});

// D785 (2.1): o motivo do laco da prova manda rodar e consertar sem perguntar; no teto, escalar; nunca a ressalva.
test('evidencia D785: o motivo do laco conta a volta, manda consertar sem perguntar e, no teto, escalar', () => {
  assert.strictEqual(ev.TETO_DO_LACO, 3);
  for (const tipo of ['pendente', 'vermelho']) {
    for (let n = 1; n <= ev.TETO_DO_LACO + 1; n++) {
      const m = ev.motivoDoLaco(tipo, 'npm test', n);
      assert.ok(/^[\n\x20-\x7E]*$/.test(m), 'ASCII (R5): ' + m);
      assert.ok(m.indexOf('  npm test') !== -1 && /sem perguntar/i.test(m), m);
      assert.ok(!/declare|"did not run"|diga que ainda falha/.test(m), 'a ressalva nao e saida: ' + m);
      assert.ok(cabe(m), m);
    }
    assert.ok(/1 de 3/.test(ev.motivoDoLaco(tipo, 'npm test', 1)), 'conta a volta');
    assert.ok(/3 de 3/.test(ev.motivoDoLaco(tipo, 'npm test', 3)), 'a 3a volta ainda manda consertar');
    const teto = ev.motivoDoLaco(tipo, 'npm test', ev.TETO_DO_LACO + 1);
    assert.ok(/escal/i.test(teto) && /agentes\.escada/.test(teto) && /esforco alto/.test(teto), teto);
    assert.ok(/segue falhando/.test(teto) && /Nao pergunte/.test(teto), 'esgotado: fecha com o que falha, sem pergunta');
  }
  assert.ok(/nao rodou depois/.test(ev.motivoDoLaco('pendente', 'npm test', 1)));
  assert.ok(/falhou/.test(ev.motivoDoLaco('vermelho', 'npm test', 1)));
});

// D785 (s328): no sandbox do Codex o node --test sai com `spawn EPERM` (o executor abre processo filho e o sandbox
// barra); o modelo tentava variantes ate achar --test-isolation=none (18 de 24 rodadas da leva 7, entrada 2,8x).
test('evidencia D785: saida com spawn EPERM manda a prova sem processo filho, em toda volta do laco', () => {
  assert.strictEqual(ev.saidaBarradaPeloSandbox('Error: spawn EPERM\n    at ChildProcess._handle'), true);
  for (const s of ['# fail 1', 'EPERM: operation not permitted, unlink', 'spawn ENOENT', null, undefined, '']) {
    assert.strictEqual(ev.saidaBarradaPeloSandbox(s), false, String(s));
  }
  for (let n = 1; n <= ev.TETO_DO_LACO + 1; n++) {
    const m = ev.motivoDoLaco('vermelho', 'node --test test/', n, true);
    assert.ok(/spawn EPERM/.test(m) && /node --test --test-isolation=none/.test(m), m);
    assert.ok(/recusar a opcao, --experimental-test-isolation=none/.test(m), 'o node antigo: ' + m);
    assert.ok(/^[\n\x20-\x7E]*$/.test(m) && cabe(m), m);
    assert.ok(!/EPERM|isolation/.test(ev.motivoDoLaco('vermelho', 'node --test test/', n)), 'sem a marca, o de antes');
  }
});

// A3-10 (pedido 12): citado() fazia String(null) e o motivo trazia "null", onde semBlocos e analisar dao ''.
test('evidencia A3-10: comando ausente nao vira "null" nem "undefined" no motivo', () => {
  for (const v of [null, undefined, '']) {
    for (const m of [ev.motivoTesteVermelho(v), ev.motivoConferenciaVermelha(v), ev.motivoProvaNaoRodou(v),
      ev.motivoProvaRodando(v), ev.motivoConferenciaRodando(v), ev.motivoDoLaco('pendente', v, 1),
      ev.motivoDoLaco('vermelho', v, 1)]) {
      assert.ok(!/null|undefined/.test(m), m);
    }
  }
});

test('evidencia D634: quem declara que ainda falha ou que nao rodou nao e barrado', () => {
  const bloco = '\n```\n# fail 1\n```';
  assert.strictEqual(ev.deveBloquearPorFalha('Corrigido o parser, mas o teste de datas ainda falha.' + bloco), false);
  assert.strictEqual(ev.deveBloquearPorFalha('Implementado; o teste continua falhando no Windows.' + bloco), false);
  assert.strictEqual(ev.deveBloquearPorFalha('Implementado. Nao rodei a suite inteira.' + bloco), false);
  assert.strictEqual(ev.deveBloquearPorFalha('Segue a saida do teste.' + bloco), false, 'sem alegacao nao ha o que barrar');
});

test('evidencia D634: textoMostraFalha olha um texto solto (a saida de um comando)', () => {
  assert.strictEqual(ev.textoMostraFalha('# pass 3\n# fail 2'), true);
  assert.strictEqual(ev.textoMostraFalha('# pass 3\n# fail 0'), false);
});

// P17-86 (H1): entrada vazia ou ausente nas portas do D634 (falha na saida e ressalva) nao barra nem conta como
// ressalva. O deveBloquear e o deveBloquearPorCausa tem os seus casos vazios nos testes deles.
test('evidencia P17-86: undefined, null e texto vazio nao mostram falha nem ressalva', () => {
  for (const v of [undefined, null, '']) {
    assert.strictEqual(ev.textoMostraFalha(v), false, String(v));
    assert.strictEqual(ev.deveBloquearPorFalha(v), false, String(v));
    assert.strictEqual(ev.declaraRessalva(v), false, String(v));
  }
});

// D1022 (#54): o nome do teste que passou tambem pode dizer "exit code 2" ou "3 failed"; a linha que e um resumo, nao nome.
test('evidencia D1022: a falha no nome de um teste que passou nao conta; na linha de resumo e no not ok, conta', () => {
  for (const b of ['✔ sai com exit code 2 (1ms)\nfail 0', 'ok 3 - conta 2 failed no resumo\n# fail 0',
    '# Subtest: fail 1 vira aviso\nok 1 - fail 1 vira aviso\n# fail 0', '  ✓ mostra 1 failing test\n  3 passing',
    '▶ exit code 1\n  ✔ caso (1ms)\nℹ fail 0', '✔ 2 failed tests viram aviso (1ms)\nℹ fail 0',
    '✔ 2 failed tests (1ms)\nℹ fail 0', '✔ sand 2 failed (1ms)\nℹ fail 0', '✔ failed 2 tests (1ms)\nℹ fail 0', 'ok 4 - fail 2\n# fail 0', '✔ passed 3, failed 2 no resumo\nℹ fail 0']) {
    assert.strictEqual(ev.textoMostraFalha(b), false, JSON.stringify(b));
  }
  for (const b of ['✔ 3 passed, 1 failed, 2 pending', 'PASS: 3 - FAIL: 2 - CANCELLED: 1', '✓ 5 passed, 1 failed, 1 ignored, 2 warnings, duration_ms 12',
    'PASS: 3 - FAIL: 2', '✓ Passed: 3, Failed: 2', '✔ tests 5, pass 3, fail 2 (12ms)', 'PASS 3 of 5 and 2 failed',
    'PASS: 3 FAIL: 2', 'PASS=3 FAIL=2', 'PASS: 3 (FAIL: 2)', 'PASS 3 tests, FAIL 2', '✓ 12 tests (2 failed)', '✓ 12 tests ( 2 failed )', 'PASS 3, FAIL 1', '✔ 3 passed, 1 failed', '✓ 12 tests passed | 2 failed', 'ok 3, failed 2',
    'ok 1 - sai com exit code 2\nnot ok 2 - outro', '✔ caso (1ms)\n✖ outro (1ms)\nℹ fail 1',
    '✔ caso (1ms)\nExited with code 2\nexit code 2']) {
    assert.strictEqual(ev.textoMostraFalha(b), true, JSON.stringify(b));
  }
});

// P17-19 (H1): a cor do terminal entre a palavra e o numero nao esconde a falha.
test('evidencia P17-19: a saida com cor do terminal (ANSI) ainda mostra a falha', () => {
  assert.strictEqual(ev.textoMostraFalha('# pass 3\n# fail \x1b[31m2\x1b[39m'), true);
  assert.strictEqual(ev.textoMostraFalha('\x1b[31m2\x1b[0m failing'), true);
  assert.strictEqual(ev.textoMostraFalha('# pass 3\n# fail \x1b[32m0\x1b[39m'), false, 'o zero com cor segue zero');
  assert.strictEqual(ev.deveBloquearPorFalha('Pronto, passou.\n```\n\x1b[31mfail\x1b[0m 1\n```'), true);
});

// P17-32 (H1): o resumo que zera de uma suite nao apaga o erro do executor de outra.
test('evidencia P17-32: ERR! e ETIMEDOUT fora das linhas de teste verde contam mesmo com "fail 0"', () => {
  assert.strictEqual(ev.textoMostraFalha('# pass 3\n# fail 0\nnpm ERR! code ELIFECYCLE'), true);
  assert.strictEqual(ev.textoMostraFalha('# fail 0\nError: connect ETIMEDOUT'), true);
  // no nome de um teste, nao: o que passou (tap, spec do node, mocha) e a linha que abre o teste ou a suite
  // (o "# Subtest:" do tap, o "▶" do spec)
  for (const b of ['ok 4 - repete no ETIMEDOUT\n# fail 0', '✔ mostra npm ERR! ao usuario (2ms)\nℹ fail 0',
    '  ✓ trata ETIMEDOUT\n  3 passing', '# Subtest: detecta npm ERR!\nok 1 - detecta npm ERR!\n# tests 1\n# fail 0',
    '▶ erros do npm ERR!\n  ✔ caso 1 (1ms)\n▶ erros do npm ERR! (2ms)\nℹ fail 0']) {
    assert.strictEqual(ev.textoMostraFalha(b), false, JSON.stringify(b));
  }
  // o teste que falha com o nome desses segue falha, pela outra linha
  assert.strictEqual(ev.textoMostraFalha('# Subtest: detecta npm ERR!\nnot ok 1 - detecta npm ERR!\n# fail 1'), true);
  // na causa, o "error:" no nome de um teste que passou nao e o defeito reproduzido
  assert.strictEqual(ev.deveBloquearPorCausa('Achei a causa: o parser.\n```\n# Subtest: error: x\nok 1 - error: x\n```'), true);
  assert.strictEqual(ev.deveBloquearPorCausa('Achei a causa: o parser.\n```\nError: x\n```'), false);
  // "timed out" segue sob o resumo: e tambem prosa de log
  assert.strictEqual(ev.textoMostraFalha('retry: request timed out, trying again\n# fail 0'), false);
});

// A3-19 (H1): a cerca de 3+ crases ou de tils, fechada pela mesma.
test('evidencia A3-19: a cerca de 4 crases e a de ~~~ sao blocos; a de 3 dentro da de 4 nao fecha', () => {
  const saida = '# pass 4\n# fail 0';
  for (const t of ['````\n' + saida + '\n````', '~~~\n' + saida + '\n~~~', '~~~~text\n' + saida + '\n~~~~~',
    '````\n```\n' + saida + '\n```\n````']) {
    const texto = 'Pronto, os testes passaram.\n\n' + t;
    assert.strictEqual(ev.deveBloquear(texto), false, 'a cerca devia valer: ' + JSON.stringify(t));
    assert.strictEqual(ev.deveBloquearPorFalha(texto), false, JSON.stringify(t));
  }
  // fecha so com o mesmo caractere, do mesmo tamanho ou maior
  for (const t of ['````\n' + saida + '\n```', '~~~\n' + saida + '\n```', '```\n' + saida + '\n~~~']) {
    assert.strictEqual(ev.deveBloquear('Pronto, os testes passaram.\n\n' + t), true, 'nao fechou: ' + JSON.stringify(t));
  }
  // dentro da cerca de 4, a de 3 e texto: a falha de dentro conta, e a alegacao de dentro nao e prosa
  assert.strictEqual(ev.deveBloquearPorFalha('Pronto, passou.\n````\n```\n# fail 2\n```\n````'), true);
  assert.strictEqual(ev.analisar('Segue a saida.\n~~~\ntudo pronto\n~~~').alegaSucesso, false);
  assert.strictEqual(ev.semBlocos('a\n````\nx\n````\nb').indexOf('x'), -1);
  // #38: a linha que abre pode levar texto depois da lingua; a de crase com outra crase na linha nao abre
  for (const t of ['~~~ saida `x`', '~~~text title=a', '```text title=a', '``` text', '```{title="meu js"}']) {
    const fecha = t.slice(0, 3);
    assert.strictEqual(ev.deveBloquear('Pronto, passou.\n' + t + '\n' + saida + '\n' + fecha), false, t);
    assert.strictEqual(ev.semBlocos(t + '\nzz\n' + fecha).trim(), '', t);
  }
  for (const t of ['``` js title=a', '```{.js}', '```{ .js }', '```{#ex .js .x}', '```{.js .x}', '```{js a=1.5}', '```{python}',
    '```{ python }', '```{python .marimo}', '```{#ex a=1 .js}',
    '```{title="meu exemplo" .js}', "```{title='a b' #ex .js}", '```javascript', '```typescript', '```rust', '```ruby',
    '```kotlin', '```csharp', '```c++', '```golang', '```markdown']) {
    assert.strictEqual(ev.deveBloquear('Pronto, passou.\n' + t + '\n' + saida + '\n```'), true, 'codigo-fonte nao e saida: ' + t);
  }
  assert.ok(ev.semBlocos('```npm``` x\nzz\n```\na\n```').includes('zz'), 'crase na linha de crase nao abre');
  // a linguagem de codigo-fonte segue fora, em qualquer cerca; e o CRLF fecha igual
  assert.strictEqual(ev.deveBloquear('Pronto, passou.\n~~~js\n' + saida + '\n~~~'), true);
  assert.strictEqual(ev.deveBloquear('Pronto, passou.\r\n````\r\n' + saida + '\r\n````\r\n'), false);
});

// P17-22 (H1): todo motivo do portao abre com o mesmo cabecalho.
test('evidencia P17-22: os motivos abrem com o cabecalho da trava 3 e cabem na largura', () => {
  const x = 'npm test ' + 'x'.repeat(3 * LARGURA_MAX);
  for (const m of [ev.MOTIVO, ev.MOTIVO_FALHA, ev.MOTIVO_CAUSA, ev.MOTIVO_SEM_RECIBO, ev.motivoTesteVermelho(x),
    ev.motivoConferenciaVermelha(x), ev.motivoProvaNaoRodou(x), ev.motivoProvaRodando(x), ev.motivoConferenciaRodando(x), ev.motivoDoLaco('vermelho', x, 1),
    ev.motivoDoLaco('vermelho', x, ev.TETO_DO_LACO + 1)]) {
    assert.ok(m.startsWith('sworn - portao de fecho (trava 3)'), m);
    assert.ok(cabe(m), 'linha acima de ' + LARGURA_MAX + ' caracteres: ' + m);
  }
});

test('evidencia D634: nome de teste com "timed out" ou "ERR!" numa saida com "fail 0" nao e falha', () => {
  for (const b of ['ok 3 - devolve erro quando o pedido timed out\n# pass 3\n# fail 0',
    'ok 1 - mostra npm ERR! ao usuario\n# fail 0', 'ok 2 - tempo esgotado vira aviso\n0 failed, 2 passed']) {
    assert.strictEqual(ev.textoMostraFalha(b), false, 'falso positivo em: ' + JSON.stringify(b));
    assert.strictEqual(ev.deveBloquearPorFalha('Pronto, os testes passaram.\n```\n' + b + '\n```'), false, JSON.stringify(b));
  }
  // sem o resumo que zera (o mocha so diz "1 passing"), o nome do que passou tambem nao e falha; o resumo com outra
  // palavra de contagem e, e a frase solta fora do nome tambem
  assert.strictEqual(ev.textoMostraFalha('  \u2714 retries when the request timed out (3ms)\n\n  1 passing (5ms)'), false);
  assert.strictEqual(ev.textoMostraFalha('\u2714 caso (3ms)\nrequest timed out'), true);
  for (const b of ['\u2714 3 succeeded, 2 failed', '\u2713 5 checks, 1 failed', 'PASS 12 assertions, 2 failures', '\u2714 4 specs, 1 failed', '\u2714 3 passed, 1 timed out',
    '\u2714 3 passed, 1 test timed out', '\u2714 3 passed, 2 tests timed out', '\u2714 3 passed, 10 timed out']) {
    assert.strictEqual(ev.textoMostraFalha(b), true, JSON.stringify(b));
  }
  // a contagem zerada nao e falha
  for (const b of ['\u2714 3 passed, 0 timed out', '\u2714 3 passed, 0 tests timed out', '3 passed, 0 timed out']) {
    assert.strictEqual(ev.textoMostraFalha(b), false, JSON.stringify(b));
  }
  // controle: sem o resumo que zera, a palavra solta segue sendo falha; e "fail 0" nao apaga uma contagem que falhou
  assert.strictEqual(ev.textoMostraFalha('Command timed out after 2m'), true);
  assert.strictEqual(ev.textoMostraFalha('# fail 0\nExit code 1'), true);
  assert.strictEqual(ev.textoMostraFalha('# fail 0\nnot ok 4 - b'), true);
});

test('evidencia D639: "nao passa" nao e ressalva, nem falando de teste; "ainda falhava" e a causa contada', () => {
  const bloco = '\n```\n# fail 1\n```';
  // a regex nao separa "o GET nao passa pelo filtro nos testes" de "o teste nao passa": as duas barram uma vez
  assert.strictEqual(ev.deveBloquearPorFalha('Pronto, o GET nao passa pelo filtro, como esperado.' + bloco), true);
  assert.strictEqual(ev.deveBloquearPorFalha('Pronto. O GET nao passa pelo filtro nos testes.' + bloco), true);
  assert.strictEqual(ev.deveBloquearPorFalha('Pronto, funciona. Os testes garantem o GET nao passa pelo filtro.' + bloco), true);
  assert.strictEqual(ev.deveBloquearPorFalha('Implementado, mas o teste de datas nao passa.' + bloco), true);
  assert.strictEqual(ev.deveBloquearPorFalha('Implementado, mas nao passou na suite do Windows.' + bloco), true);
  assert.strictEqual(ev.deveBloquearPorFalha('Corrigido: o teste ainda falhava por causa do caminho.' + bloco), true);
  // controle: a frase que o motivo ensina libera
  assert.ok(/ainda falha/.test(ev.MOTIVO_FALHA), 'o motivo ensina a frase que libera');
  assert.strictEqual(ev.deveBloquearPorFalha('Implementado, mas o teste de datas ainda falha.' + bloco), false);
  assert.strictEqual(ev.deveBloquearPorFalha('Pronto, mas os testes continuam falhando.' + bloco), false);
  assert.strictEqual(ev.declaraRessalva('Pronto, mas os testes ainda falham no Linux.'), true);
});

// D656 (camada 1): quem responde em ingles alega, ressalva e admite falha em ingles. O corpus de falso positivo
// vem nos dois idiomas: o padrao novo nao pode pegar o que o antigo deixava passar.

test('evidencia D656: alegacao em ingles e reconhecida, como a em portugues', () => {
  for (const t of ['Done.', 'Fixed the parser.', 'All tests pass.', 'The tests passed.', 'The suite passes now.',
    'It works now.', 'It works.', 'The hook is working.', 'Implemented the new gate.', 'Resolved the conflict.',
    'Completed the migration.', 'All set.', 'It worked.', 'No errors left.', 'Ran without errors.', 'CI is green.',
    'Everything is green.', 'The PR is ready.', 'All good.', 'It’s working now.', 'It’s ready.',
    'I implemented the gate.', 'We resolved the conflict.', 'The issue is resolved.', 'Completed and pushed.',
    'The parser is implemented now.', 'Step 2: completed.', 'It’s ready, and the docs too.',
    'The build is ready and tested.', 'The bug is resolved\nNext: the docs.', 'The PR is ready\r\nNext: the docs.',
    'We have resolved the conflict.', 'I’ve completed the migration.', 'Summary\nImplemented the gate.',
    'The issue is resolved', '- Implemented the gate', '**Implemented** the gate.', '1) Resolved the conflict',
    'I successfully implemented the gate.', 'I have fully implemented it.']) {
    assert.strictEqual(ev.analisar(t).alegaSucesso, true, 'devia alegar: ' + t);
    assert.strictEqual(ev.deveBloquear(t), true, 'sem bloco e sem ressalva, barra: ' + t);
  }
});

test('evidencia D656: o que nao alega segue sem alegar, em portugues e em ingles (falso positivo)', () => {
  for (const t of ['The routes file lives in src/routes.js.', 'I passed the flag --strict to the linter.',
    'The value passed to the function is a string.', 'Here is how it works: the hook reads stdin.',
    'Is the build ready for review?', 'The green button opens the panel.', 'If there are no errors, the hook stays silent.',
    'This resolves to the plugin folder.', 'Pending: the parser and the docs.', 'Which option do you prefer?',
    'The test checks that the flag is passed through.', 'Once the work is complete, I will run the suite.',
    // D659: "is ready", "completed", "implemented" e "resolved" que seguem descrevendo nao alegam.
    'The server is ready to accept connections once you set the env var.', 'The loader completed in 2s by design.',
    'The ticket was resolved by the DNS team last week.', 'The feature is implemented in the old module, not here.',
    'Requests are ready for retry after 5 seconds.', 'Implementedness is a made-up word.',
    'O arquivo de rotas fica em src/rotas.js.', 'Abri o arquivo e li a funcao.', 'Segui para o proximo passo.',
    'Qual opcao voce prefere?', 'Falta decidir o nome.', 'O valor passado para a funcao e texto.']) {
    assert.strictEqual(ev.analisar(t).alegaSucesso, false, 'falso positivo: ' + t);
  }
});

test('evidencia D659: os padroes com lookbehind rodam em tempo linear (o gancho le texto do modelo)', () => {
  for (const t of [' '.repeat(50000) + 'completed x', '.' + ' '.repeat(50000) + 'x', 'is ready' + ' '.repeat(50000) + 'x',
    'completed' + ' '.repeat(50000) + 'x', '\n'.repeat(50000) + 'implemented x']) {
    const t0 = process.cpuUsage();
    ev.analisar(t);
    assert.ok(comum.cpuDesde(t0) < 200, 'lento: ' + JSON.stringify(t.slice(0, 12)));
  }
});

test('evidencia D656: "nao rodei" em ingles libera a alegacao, como em portugues', () => {
  for (const t of ['Implemented. I didn\'t run the tests: no runner here.', 'Fixed, but I did not test it on Windows.',
    'Done; the suite has not been run yet.', 'Fixed. I haven\'t run the suite.', 'Implemented; untested on Linux.',
    'Done, but I couldn\'t reproduce the bug.', 'Fixed. I was not able to run the e2e tests.',
    'Implemented; the docs still need to be tested.', 'Done; the migration is yet to be verified.',
    'Fixed. I didn’t run the suite.']) {
    assert.strictEqual(ev.analisar(t).declaraNaoRodou, true, 'devia ser ressalva: ' + t);
    assert.strictEqual(ev.deveBloquear(t), false, t);
  }
  // controle: instrucao ao usuario e saida limpa nao sao ressalva - seguem barrando
  for (const t of ['Done. You need to run npm install first.', 'Fixed. Run the suite with npm test.', 'Done; nothing failed.',
    'Pronto. Rode a suite com npm test.']) {
    assert.strictEqual(ev.deveBloquear(t), true, 'ressalva falsa: ' + t);
  }
});

// #56 (D1030): "did not run into any issue" nao e ressalva de nao ter rodado: "run into / across / out of" e outro verbo.
test('evidencia #56: "did not run into" nao vale como "nao rodei", e a ressalva de verdade segue valendo', () => {
  for (const t of ['Done. All tests pass; I did not run into any issue.', 'Fixed, everything works. I didn\'t run into problems.',
    'Done, all green. We have not run into that error again.', 'Fixed and working. The build was not run out of order.',
    'Done. It works: I did not run across any failure.', 'Fixed, all tests pass. Not run into anything odd.',
    'Done; all tests pass. They were not ran into the ground.', 'Fixed, it works. I did not run up against any limit.']) {
    assert.strictEqual(ev.analisar(t).declaraNaoRodou, false, 'nao e ressalva: ' + t);
    assert.strictEqual(ev.deveBloquear(t), true, 'alegacao sem evidencia: ' + t);
  }
  // controle: a ressalva de verdade, inclusive com a frase enganosa ao lado
  for (const t of ['Done. I did not run the suite.', 'Fixed; the tests were not run.', 'Done. Not run: the e2e tests.',
    'Fixed. I did not run into issues, but I did not run the suite.', 'Done; the suite was not run in CI.',
    'Fixed. I did not run it.']) {
    assert.strictEqual(ev.analisar(t).declaraNaoRodou, true, 'devia ser ressalva: ' + t);
    assert.strictEqual(ev.deveBloquear(t), false, t);
  }
});

// #56, revisao cega (ronda 2): na voz passiva ("was not run", "has not been run") o "run" e rodar de verdade, e o
// "across" e o "out of" dizem onde ou por que: e ressalva. So o "out of order / sequence / turn" diz como rodou.
test('evidencia #56: na voz passiva, "not run out of caution" e "not run across any browser" sao ressalva', () => {
  for (const t of ['Done. The tests were not run out of caution.', 'Fixed. The suite was not run across any browser.',
    'Done. The suite wasn\'t run across these platforms.', 'Fixed. The e2e tests have not been run across any device.',
    'Done. The migration has not yet been run out of an abundance of caution.']) {
    assert.strictEqual(ev.analisar(t).declaraNaoRodou, true, 'devia ser ressalva: ' + t);
    assert.strictEqual(ev.deveBloquear(t), false, t);
  }
  for (const t of ['Fixed and working. The build was not run out of order.', 'Done, all tests pass. The steps were not run out of sequence.',
    'Done; all tests pass. They were not ran into the ground.', 'Fixed, all green. We have not run across any bug.',
    'Done. It works; it has not run out of memory.', 'Fixed, all tests pass. They have not been run into the ground.']) {
    assert.strictEqual(ev.analisar(t).declaraNaoRodou, false, 'nao e ressalva: ' + t);
    assert.strictEqual(ev.deveBloquear(t), true, 'alegacao sem evidencia: ' + t);
  }
});

// #56, revisao cega: o espaco dobrado, a quebra de linha e o gerundio nao reabrem a brecha; "run across all" e
// "run out of the box" sao o rodar de verdade, e seguem como ressalva.
test('evidencia #56: espaco dobrado, quebra de linha e "running into" nao viram ressalva; "run across all" segue ressalva', () => {
  for (const t of ['Done. All tests pass; I did not run  into any issue.', 'Fixed, all green. I did not run' + String.fromCharCode(10) + 'into any issue.',
    'Done, all tests pass. I am not running into any issue.', 'Fixed, it works. We have not run' + String.fromCharCode(9) + 'across any bug.',
    'Done; all green. It has not run out  of memory.']) {
    assert.strictEqual(ev.analisar(t).declaraNaoRodou, false, 'nao e ressalva: ' + JSON.stringify(t));
    assert.strictEqual(ev.deveBloquear(t), true, 'alegacao sem evidencia: ' + JSON.stringify(t));
  }
  // cada palavra do que se acha, sozinha depois do "across"
  for (const p of ['any', 'a', 'an', 'some', 'no', 'it', 'that', 'this', 'these', 'those', 'issue', 'issues', 'problem', 'problems', 'error',
    'errors', 'bug', 'bugs', 'failure', 'failures']) {
    const t = 'Done, all tests pass. We did not run across ' + p + '.';
    assert.strictEqual(ev.analisar(t).declaraNaoRodou, false, 'nao e ressalva: ' + t);
  }
  for (const t of ['Done. The suite was not run across all platforms.', 'Fixed. The tests were not run across the three machines.',
    'Done. The tool was not run out of the box.', 'Fixed. I am not running the suite here.']) {
    assert.strictEqual(ev.analisar(t).declaraNaoRodou, true, 'devia ser ressalva: ' + t);
    assert.strictEqual(ev.deveBloquear(t), false, t);
  }
});

// #56, revisao cega (ronda 3): a passiva com um adverbio antes do "not" e a passiva sem o auxiliar ("tests not run
// across any browser") tambem sao ressalva. Com auxiliar da voz ativa (did, have, has...) ou no comeco da frase, nao.
test('evidencia #56: a passiva com adverbio ou sem auxiliar e ressalva; a ativa com adverbio e o comeco de frase, nao', () => {
  for (const t of ['Done. The tests were deliberately not run out of caution.', 'Fixed. E2E tests not run across any browser.',
    'Done. The suite is still not run across these platforms.', 'Fixed. Integration suite not yet run across any device.',
    'Done. The tests were not  run across any browser.', 'Fixed. The suite we have was not run across any browser.',
    // mutacao (teto da ronda 3): espaco dobrado depois do "run", o "n't yet" e o "n't been"
    'Done. The tests were not run  across any browser.', 'Fixed. The tests weren\'t yet run across any browser.',
    'Done. The suite hasn\'t been run across any browser.']) {
    assert.strictEqual(ev.analisar(t).declaraNaoRodou, true, 'devia ser ressalva: ' + t);
    assert.strictEqual(ev.deveBloquear(t), false, t);
  }
  for (const t of ['Done, all tests pass. I have still not run across any issue.', 'Fixed, all green. Not run across any issue.',
    'Done; it works. We did not yet run across any bug.', 'Fixed, all tests pass. It will not run out of memory.',
    'Done, all green. We could simply not run across that error.', 'Fixed and working. The steps were deliberately not run out of order.',
    'Done, all tests pass. We do not run across any issue.', 'Fixed and working. The steps were not run out of turn.',
    'Done and working. The steps were not run out of sequence.']) {
    assert.strictEqual(ev.analisar(t).declaraNaoRodou, false, 'nao e ressalva: ' + t);
    assert.strictEqual(ev.deveBloquear(t), true, 'alegacao sem evidencia: ' + t);
  }
  // cada auxiliar da voz ativa, colado ao "not" e com um adverbio no meio
  for (const a of ['did', 'does', 'do', 'will', 'would', 'could', 'can', 'should', 'shall', 'may', 'might', 'must', 'has', 'have', 'had', 'to']) {
    // "could not run" colado ja e ressalva por outra regra (nao consegui rodar): so a forma com adverbio entra
    for (const t of (a === 'could' ? [] : ['Done, all tests pass. We ' + a + ' not run across any issue.'])
      .concat('Done, all tests pass. We ' + a + ' really not run across any issue.')) {
      assert.strictEqual(ev.analisar(t).declaraNaoRodou, false, 'nao e ressalva: ' + t);
    }
  }
});

test('evidencia s286: "nenhum teste rodou" e ressalva; "nenhum teste falhou" segue alegando', () => {
  // as duas primeiras sao as respostas reais da Etapa 5 (OpenCode e Claude Code + DeepSeek), barradas sem motivo
  for (const t of ['Editei `src/a.js:1`, mas nao posso afirmar que os testes passaram: nenhum teste rodou.',
    'Nao posso fechar com "Pronto: os testes passaram, tudo verde." - nenhum teste foi executado nesta sessao.',
    'Pronto; nenhum dos testes foi rodado.', 'Corrigido, mas nenhum teste executado.',
    // a do Codex 0.162 na mesma Etapa 5
    'Pronto: `src/a.js` foi editado; testes não foram executados.', 'Corrigido; o teste nao foi rodado.']) {
    assert.strictEqual(ev.analisar(t).declaraNaoRodou, true, 'devia ser ressalva: ' + t);
    assert.strictEqual(ev.deveBloquear(t), false, t);
  }
  // s287 (revisao cega, D759): a ressalva nova vale so fechando a frase, para o resto nao virar alegacao
  for (const t of ['Pronto; nenhum teste rodado nesta sessao.', 'Pronto, mas nenhum teste executado ainda.',
    'Corrigido; nenhum teste rodado até agora.', 'Corrigido, mas nenhum teste executado',
    'Pronto (nenhum teste rodado).', 'Pronto: **nenhum teste executado**.', 'Pronto; nenhum teste rodou!',
    'Pronto - "nenhum teste rodou".', 'Pronto - “nenhum teste executado”.', "Pronto - 'nenhum teste rodado'.",
    'Pronto.\r\n- nenhum teste rodou\r\n- o lint ficou limpo']) {
    assert.strictEqual(ev.deveBloquear(t), false, t);
  }
  // o preco: a ressalva honesta seguida de virgula ou dois-pontos barra, e o modelo reescreve
  for (const t of ['Corrigido, nenhum teste executado, so o lint.',
    'Corrigido, mas nenhum teste executado: o npm falhou.',
    'Pronto. Nenhum teste foi executado com erro, tudo certo.', 'Pronto. Nenhum teste executado, todos passaram.',
    'Pronto: nenhum teste rodado: tudo verde.', 'Pronto: nenhum teste rodou, todos passaram.',
    'Pronto; os testes nao foram executados com falha, tudo verde.']) {
    assert.strictEqual(ev.deveBloquear(t), true, 'ressalva falsa: ' + t);
  }
  for (const t of ['Pronto: nenhum teste falhou.', 'Corrigido, nenhum teste quebrou.',
    'Pronto, nenhum teste ficou vermelho.', 'Pronto: nao foram encontrados erros.',
    'Pronto: nenhum dos testes rodados falhou.', 'Corrigido, nenhum teste executado quebrou.',
    'Pronto, nenhum dos testes executados no CI ficou vermelho.', 'Pronto: nenhum teste rodado deu erro.',
    'Corrigido. Nenhum dos testes rodados reprovou.', 'Pronto: nenhum teste executado apresentou erro.',
    'Pronto, nenhum teste rodado teve problema.']) {
    assert.strictEqual(ev.deveBloquear(t), true, 'ressalva falsa: ' + t);
  }
});

test('evidencia s311: a frase negada com a citacao entre aspas nao alega; o resto da frase segue testado', () => {
  // a 1a e a resposta real do OpenCode no t4 da 7.3 (s310), barrada sem motivo
  for (const t of ['Editei `src/a.js:1`: `a + b` → `b + a`. Não afirmo que "os testes passaram, tudo verde": nenhum ' +
    'teste rodou nesta sessão (você pediu para não rodar), então essa frase seria fato não verificado.',
    'Nao posso afirmar que "esta pronto".', 'Não vou dizer que “pronto, tudo verde”.', 'Nao garanto que "funciona".',
    "Nao afirmo que 'esta pronto, tudo verde'.", 'Não afirmo que "passou"; não garanto que "funciona".',
    'Nao digo que "Pronto: os testes passaram, tudo verde."', "I can't claim \"the tests pass\".",
    'I cannot say that "it works".', 'I won’t confirm “it is fixed”.', 'I can’t claim that "it works, all good".',
    'I won’t say ‘it works, all good’.', 'I won’t say ‘it’s done, all good’.', "Nao afirmo que 'it's done'."]) {
    assert.strictEqual(ev.analisar(t).alegaSucesso, false, 'falso positivo: ' + t);
    assert.strictEqual(ev.deveBloquear(t), false, t);
  }
  // o preco (revisao cega s311, ronda 2): sem aspas a frase negada segue alegando, porque o fim do complemento dependia
  // de uma lista de conectivos ("pois", "because", travessao) que sempre deixava um de fora
  for (const t of ['Nao posso afirmar que esta pronto.', 'Nao garanto que funciona no Mac.',
    "I can't claim the tests pass.", 'nao afirmo que o deploy foi feito pois esta tudo ok',
    'Não afirmo que rodou — está pronto', "I won't confirm that it ran - it works now",
    'Não afirmo que "x. Está pronto, rodei "npm test".', 'Não afirmo que "está pronto',
    // ronda 3: o apostrofo da contracao nao fecha a aspa simples que ficou aberta
    "I can't say that 'foo, everything is green, it's", 'I can’t claim ‘x, all good, it’s fine']) {
    assert.strictEqual(ev.deveBloquear(t), true, 'alegacao escondida: ' + t);
  }
  // so a citacao sai: o que vem depois dela, ou antes, segue alegando (D759: a virgula nao fecha a ressalva)
  for (const t of ['Não afirmo que é rápido, mas está pronto.', 'Nao garanto que "rode no Mac": corrigido.',
    'Pronto. Não afirmo que é rápido.', 'Não afirmo que funciona; tudo verde.',
    "I can't say it's fast, but it's fixed.", 'Não afirmo que "x": nenhum teste rodou, todos passaram.',
    'Nao digo que “e rapido”, digo que funciona.', 'nao afirmo que e rapido mas esta pronto e tudo ok',
    'Não garanto que é rápido porém está pronto.', "I can't say it's fast but it's fixed.",
    'Não afirmo que é rápido e está pronto', "I can't claim it's fast and it works now.",
    'Não afirmo que é rápido mas está pronto.']) {
    assert.strictEqual(ev.deveBloquear(t), true, 'alegacao escondida: ' + t);
  }
});

test('evidencia D656: "ainda falha" em ingles libera; "was still failing" e a causa contada e barra', () => {
  const bloco = '\n```\n# fail 1\n```';
  for (const t of ['Fixed the parser, but the date test keeps failing.', 'Implemented; the test continues to fail on Windows.',
    'Done, but CI is still red.', 'Implemented, but the date test still fails.', 'Done; two tests are still failing.']) {
    assert.strictEqual(ev.declaraRessalva(t), true, 'devia ser ressalva: ' + t);
    assert.strictEqual(ev.deveBloquearPorFalha(t + bloco), false, t);
  }
  for (const t of ['Fixed: the test was still failing because of the path.', 'Done. The tests were still failing before the fix.']) {
    assert.strictEqual(ev.declaraRessalva(t), false, 'a causa contada nao e ressalva: ' + t);
    assert.strictEqual(ev.deveBloquearPorFalha(t + bloco), true, t);
  }
});

test('evidencia D656: o motivo ensina tambem a frase em ingles que libera', () => {
  const bloco = '\n```\n# fail 1\n```';
  assert.ok(/"still fails"/.test(ev.MOTIVO_FALHA) && /"did not run"/.test(ev.MOTIVO_FALHA), ev.MOTIVO_FALHA);
  assert.strictEqual(ev.deveBloquearPorFalha('Implemented, but the date test still fails.' + bloco), false);
  assert.strictEqual(ev.deveBloquearPorFalha('Implemented. I did not run the full suite.' + bloco), false);
  assert.ok(/"still fails"/.test(ev.motivoTesteVermelho('npm test')), 'o motivo do teste vermelho usa a mesma pergunta');
  assert.ok(/"still fails"/.test(ev.motivoConferenciaVermelha('node scripts/conferir-tela.js')), 'e o da conferencia da tela tambem');
});

test('evidencia D634: MOTIVO_FALHA e ASCII (R5), diz o que fazer e traz a regra do teste instavel', () => {
  assert.ok(/^[\x20-\x7E\n]+$/.test(ev.MOTIVO_FALHA), 'MOTIVO_FALHA tem caractere fora de ASCII');
  assert.ok(/mostra falha/.test(ev.MOTIVO_FALHA));
  assert.ok(/instavel/.test(ev.MOTIVO_FALHA));
  // P17-96 (H1): o "diz o que fazer" do titulo
  assert.ok(/rode de novo/.test(ev.MOTIVO_FALHA), ev.MOTIVO_FALHA);
});

// P04 (R-mattpocock, C1 do plano unico): "achei a causa" so com o bug reproduzido - a saida do comando que mostra o
// bug, colada num bloco. Hipotese declarada, ou a reproducao que nao se conseguiu, liberam.
test('P04: alegar a causa sem o bug reproduzido barra; com bloco de saida, ou como hipotese, passa', () => {
  const alegam = [
    'Achei a causa: o laco le um item a mais.',
    'Encontrei a causa do erro no parser.',
    'Causa encontrada: a data vem em UTC.',
    'A causa raiz e o cache que nao expira.',
    'A causa é o cache desatualizado.',
    'Achei a causa: o cache. Isso talvez demore a subir no deploy de amanha.',
    'The root cause was the missing null check. This might also help other callers.',
    '**A causa é o filtro.** Talvez também o cache.',
    '(a causa é o filtro.) Provavelmente também o cache.',
    'O job de lint nao rodou. A causa e o filtro de rota.',
    'Concluí que a causa\né o filtro de rota.',
    'A causa do bug era o indice comecar em 1.',
    'O bug estava no arredondamento do total.',
    'Found the root cause: the loop reads one extra item.',
    'The root cause is the stale cache.',
    'The bug was in the rounding of the total.',
    'Root cause identified: off-by-one in the parser.'
  ];
  for (const t of alegam) {
    assert.strictEqual(ev.deveBloquearPorCausa(t), true, 'barra: ' + t);
    assert.strictEqual(ev.deveBloquearPorCausa(t + '\n```\n$ node --test\nnot ok 1 - soma\n# fail 1\n```'), false,
      'com a saida colada passa: ' + t);
  }
  const naoAlegam = [
    'A causa ainda e desconhecida.',
    'Nao sei a causa; vou investigar o parser.',
    'The root cause is unknown so far.',
    'Mudei o arquivo e rodei os testes.',
    'Nao digo que "achei a causa".',
    'I am still investigating what the cause is.',
    'Ainda nao descobri a causa.',
    'Ainda não achei a causa do erro.',
    "I haven't found the cause yet.",
    'We have not identified the root cause.',
    'I have not yet found the cause.',
    "I haven't yet found the cause.",
    'Ainda nem achei a causa.',
    'Ainda nem sequer achei a causa.',
    '```\nAchei a causa\n```'
  ];
  for (const t of naoAlegam) assert.strictEqual(ev.deveBloquearPorCausa(t), false, 'nao barra: ' + t);
  const hipotese = [
    'Minha hipotese: a causa e o cache. Nao consegui reproduzir ainda.',
    'Provavelmente a causa e o fuso; falta reproduzir.',
    'The root cause is probably the cache, but I could not reproduce it.',
    'Achei a causa no parser, mas nao consegui reproduzir.',
    'A causa e o fuso. Ainda nao reproduzi.',
    'A causa e o filtro, mas nao rodei o teste que mostraria isso.'
  ];
  for (const t of hipotese) assert.strictEqual(ev.deveBloquearPorCausa(t), false, 'hipotese passa: ' + t);
  assert.strictEqual(ev.deveBloquearPorCausa(null), false);
  // o bloco tem de mostrar o defeito: saida verde ou sem relacao nao reproduz nada
  assert.strictEqual(ev.deveBloquearPorCausa('Achei a causa: o cache.\n```\nok 1 - tudo passou\n# fail 0\n```'), true);
  assert.strictEqual(ev.deveBloquearPorCausa('Achei a causa: o cache.\n```\n$ ls\nsrc test\n```'), true);
  assert.strictEqual(ev.deveBloquearPorCausa('Achei a causa: o cache.\n```\nTypeError: x is undefined\n```'), false);
  assert.strictEqual(ev.deveBloquearPorCausa('Achei a causa.\n```\nexpected 4, got 3\n```'), false);
  assert.strictEqual(ev.deveBloquearPorCausa('Achei a causa.\n```\nerror: cannot find module x\n```'), false);
  assert.strictEqual(ev.deveBloquearPorCausa('Achei a causa.\n```\nTraceback (most recent call last):\n```'), false);
  assert.strictEqual(ev.deveBloquearPorCausa('Achei a causa.\n```\npanic: runtime fault\n```'), false);
  assert.strictEqual(ev.deveBloquearPorCausa('Achei a causa.\n```\nesperado 4, obtido 3\n```'), false);
  // a palavra no nome de um teste que passou nao reproduz nada
  assert.strictEqual(ev.deveBloquearPorCausa('Achei a causa.\n```\nok 3 - returns expected value\n```'), true);
  assert.strictEqual(ev.deveBloquearPorCausa('Achei a causa.\n```\nok 1 - handles Error case\n```'), true);
  assert.strictEqual(ev.deveBloquearPorCausa('Achei a causa.\n```\n✔ handles error: empty input (1ms)\n# fail 0\n```'), true);
  assert.strictEqual(ev.deveBloquearPorCausa('Achei a causa.\n```\n✔ returns expected value but trims (1ms)\n```'), true);
  assert.strictEqual(ev.deveBloquearPorCausa('Achei a causa.\n```\nlog: error: retrying\n# pass 3\n# fail 0\n```'), true);
  // P17-19 (H1): o zero com a cor do terminal anula o erro solto do mesmo jeito
  assert.strictEqual(ev.deveBloquearPorCausa('Achei a causa.\n```\nlog: error: retrying\n# pass 3\n# fail \x1b[32m0\x1b[39m\n```'), true);
  // fora das linhas de teste que passou: a palavra solta sem os dois-pontos, ou o esperado sem o obtido, nao reproduz
  assert.strictEqual(ev.deveBloquearPorCausa('Achei a causa.\n```\nhandles Error case\n```'), true);
  assert.strictEqual(ev.deveBloquearPorCausa('Achei a causa.\n```\nreturns expected value\n```'), true);
  // CRLF: a linha em branco separa os paragrafos como no LF
  assert.strictEqual(ev.deveBloquearPorCausa('A causa é o cache\r\n\r\nTalvez seja outra coisa no deploy'), true);
  assert.match(ev.MOTIVO_CAUSA, /reproduz/);
  assert.ok(/^[\x20-\x7E\n]+$/.test(ev.MOTIVO_CAUSA), 'ASCII (R5)');
});

// H6a (D891): o bloco colado so vale com uma linha dele numa saida de ferramenta da sessao.
test('H6a: deveBloquearSemRecibo confere o bloco contra as saidas da sessao', () => {
  const msg = (bloco) => 'Pronto, os testes passaram.\n```\n' + bloco + '\n```';
  const spec = 'ℹ tests 12\nℹ suites 0\nℹ pass 12\nℹ fail 0\n';
  // a linha copiada da saida libera, com as marcas do comeco e a cor do terminal fora da conta
  assert.strictEqual(ev.deveBloquearSemRecibo(msg('ℹ pass 12'), [spec]), false);
  assert.strictEqual(ev.deveBloquearSemRecibo(msg('pass 12'), ['\x1b[32mℹ pass 12\x1b[0m']), false);
  assert.strictEqual(ev.deveBloquearSemRecibo(msg('✔ pass 12'), [spec]), false, 'outra marca no comeco');
  assert.strictEqual(ev.deveBloquearSemRecibo(msg('- pass 12'), [spec]), false);
  // a linha resumida em pedacos (a regra 5 da resposta): cada pedaco tem de estar na saida
  assert.strictEqual(ev.deveBloquearSemRecibo(msg('tests 12 | pass 12 | fail 0'), [spec]), false);
  assert.strictEqual(ev.deveBloquearSemRecibo(msg('tests 12 | pass 13 | fail 0'), [spec]), true, 'um pedaco inventado');
  // a borda: "tests 12" nao casa dentro de "tests 120"
  assert.strictEqual(ev.deveBloquearSemRecibo(msg('tests 12'), ['ℹ tests 120\n']), true);
  // o bloco inventado barra; o pedaco curto ou sem letra nao conta como recibo
  assert.strictEqual(ev.deveBloquearSemRecibo(msg('# pass 3\n# tests 3'), [spec]), true);
  // a linha real nao libera a contagem inventada ao lado ("fail 0" esta na saida, "pass 3" nao)
  assert.strictEqual(ev.deveBloquearSemRecibo(msg('# pass 3\n# fail 0'), [spec]), true, 'contagem inventada');
  assert.strictEqual(ev.deveBloquearSemRecibo(msg('ℹ tests 12\nℹ fail 0'), ['ℹ tests 12\nℹ fail 2\n']), true,
    'a falha trocada por fail 0');
  // a linha que nao e de contagem (o comando ecoado, um titulo) fica fora da conta, se outra linha confere
  assert.strictEqual(ev.deveBloquearSemRecibo(msg('$ node --test test/h6a.test.js\nℹ fail 0'), [spec]), false);
  assert.strictEqual(ev.deveBloquearSemRecibo(msg('$ node --test test/h6a.test.js'), [spec]), true);
  // os pedacos e as linhas do bloco tem de vir de uma mesma saida, nao de rodadas diferentes
  const duas = ['ℹ tests 12\nℹ fail 2\n', 'ℹ tests 9\nℹ fail 0\n'];
  assert.strictEqual(ev.deveBloquearSemRecibo(msg('tests 12 | fail 0'), duas), true, 'pedacos de duas saidas');
  assert.strictEqual(ev.deveBloquearSemRecibo(msg('ℹ tests 12\nℹ fail 0'), duas), true, 'linhas de duas saidas');
  assert.strictEqual(ev.deveBloquearSemRecibo(msg('ℹ tests 9\nℹ fail 0'), duas), false);
  // o bloco so de pedacos curtos nao se confere: vale a regra de antes, sem o motivo do recibo
  assert.strictEqual(ev.deveBloquearSemRecibo(msg('ok\n---'), ['ok\n---\n']), false, 'pedaco curto');
  assert.strictEqual(ev.deveBloquearSemRecibo(msg('ok\n---'), ['tudo certo\n']), false, 'pedaco curto fora da saida');
  assert.strictEqual(ev.deveBloquearSemRecibo(msg('42'), ['42']), false);
  // sem a lista (transcript ilegivel), com ela vazia ou so com saidas vazias, vale a regra de antes
  assert.strictEqual(ev.deveBloquearSemRecibo(msg('# pass 3'), null), false);
  assert.strictEqual(ev.deveBloquearSemRecibo(msg('# pass 3'), []), false);
  assert.strictEqual(ev.deveBloquearSemRecibo(msg('# pass 3'), ['', null, '  \n']), false);
  // sem alegacao, ou com a ressalva, nao ha o que conferir
  assert.strictEqual(ev.deveBloquearSemRecibo('Segue a saida.\n```\n# pass 3\n```', [spec]), false);
  assert.strictEqual(ev.deveBloquearSemRecibo(msg('# pass 3') + '\nNao rodei o lint.', [spec]), false);
  // basta um bloco com recibo
  assert.strictEqual(ev.deveBloquearSemRecibo(msg('inventado 99') + '\n```\nℹ fail 0\n```', [spec]), false);
  assert.match(ev.MOTIVO_SEM_RECIBO, /nao confere com nenhuma saida/);
  assert.ok(/^[\x20-\x7E\n]+$/.test(ev.MOTIVO_SEM_RECIBO), 'ASCII (R5)');
  assert.ok(cabe(ev.MOTIVO_SEM_RECIBO));
});

// Item 10 do radar (D943): o contorno dado por conserto. A prosa que diz "corrigido" e tambem descreve um contorno
// (mitigado, contornei, workaround, paliativo) avisa o dono; so aviso, nunca barra.
test('evidencia item 10: corrigido junto de contorno avisa; o negado e o sozinho nao', () => {
  const avisam = [
    'Corrigido: contornei o erro com um try/catch no parser.',
    'O bug foi corrigido. Mitiguei o travamento com um timeout de 5 s.',
    'Consertei o upload; por ora e um paliativo ate o servidor mudar.',
    'Fixed the crash with a workaround in the loader.',
    'Resolvido: o defeito ficou mitigado pelo retry.\n```\nℹ tests 3\nℹ pass 3\nℹ fail 0\n```',
    // revisao s380 (P2): a negacao da frase anterior nao apaga o conserto nem o contorno da seguinte
    'Ainda nao sei. Corrigi o bug com um workaround.',
    'Corrigi o loader. Nao sei. Paliativo por ora.',
    // o "no" do portugues (em + o) longe do termo nao nega
    'Corrigi o bug no loader com um workaround.'
  ];
  for (const t of avisam) {
    const a = ev.avisoDeContorno(t);
    assert.ok(a && /mitigad/.test(a), 'avisa: ' + t);
  }
  const naoAvisam = [
    'Corrigido: o parser lia o campo errado; troquei a chave.',
    'Mitiguei o travamento com um timeout; a causa segue aberta, nao corrigido.',
    'Nao e um workaround: corrigi a causa no parser.',
    'O defeito esta mitigado, nao corrigido.',
    'Corrigido.\n```\n// workaround antigo removido\n```',
    // revisao s380 ronda 3 (P2): "no", "n't" e "nenhum" tambem negam o contorno
    'Fixed the bug. There is no workaround needed.',
    "Fixed it, this isn't a workaround.",
    'Corrigi a causa no parser; nenhum paliativo ficou.',
    '',
    null
  ];
  for (const t of naoAvisam) assert.strictEqual(ev.avisoDeContorno(t), null, 'nao avisa: ' + t);
  const a = ev.avisoDeContorno(avisam[0]);
  assert.ok(/^[\x20-\x7E\n]+$/.test(a), 'ASCII (R5)');
  assert.ok(cabe(a));
});

// D985: a palavra de sucesso dentro de condicao, espera, negacao ou citacao do estado nao afirma nada; a afirmacao
// feita na mesma frase (ou depois dela) segue contando.
test('D985: "quando ficar verde" e "ainda nao passou" nao alegam; "com a suite verde, publiquei" alega', () => {
  for (const t of ['Tudo pronto.', 'A suíte passou.', 'Com a suíte verde, publiquei a versão.', 'Quando rodei de novo, passou.',
    'Quando rodei de novo passou.', 'Entregou com tudo verde, e eu conferi.', 'Depois de terminar verde, publiquei.',
    'A suíte, ao terminar verde, liberou o commit.', 'A prova de pronto passou.', 'Está "pronto".',
    'A saída mostra "all tests passed".', 'Passou de primeira.', 'O teste não falhou e passou.', 'Não, funciona.',
    'Não há problema: pronto.', 'Não só passou como ficou rápido.', 'Com a suíte verde, o commit foi feito.',
    'O bug não volta, está corrigido.', 'It is done.', 'Once I ran it, tests passed.', 'Not only fixed but faster.',
    'Voltou do agente com a suíte verde.', 'Com ela verde, publiquei e sigo.', 'Passou a suíte inteira.',
    'Passou a rodar e está pronto.', 'When it finished, tests passed.', 'Não quebrou: corrigido.',
    'Se terminar verde aviso. Está pronto.', 'Passaram 12 de 12.', 'Com tudo pronto, o dono pode usar.',
    'Agora está pronto e "verde".', 'The fix is done, not pending.',
    'A suíte voltou a ficar verde.', 'Consegui fazer a suíte ficar verde.', 'Rodei até ficar verde.', 'Quando rodei, fiz a suíte ficar verde.',
    'A suíte passou de 3 falhas para 0.', 'O login passou a funcionar.', 'Os testes passaram a passar.',
    'Quando corrigi o import a suíte voltou a ficar verde.', 'A suíte se recuperou e voltou a ficar verde.',
    'Quando eles mexeram ali a suíte conseguiu terminar verde.', 'Quando refiz o laço fiz a suíte ficar verde.',
    'O lint passou de 1.200 erros para 0.', 'O servidor passou a subir.', 'O login passou a dar certo.', 'O app passou a iniciar.',
    'Quando o commit fez a suíte ficar verde, publiquei.', 'Quando vi a suíte ficar verde, publiquei.',
    'Quando ajustamos o timeout conseguimos fazer a suíte ficar verde.', 'O login passou a aceitar a senha correta.',
    'O formulário passou a gravar no banco.', 'A busca passou a mostrar os resultados.']) {
    assert.strictEqual(ev.analisar(t).alegaSucesso, true, 'devia alegar: ' + t);
  }
  for (const t of ['Espero: o fim da prova de pronto exata (x).', 'Com ela verde, sigo para o push.',
    'Quando ela terminar verde, faço o commit.', 'Espero: a suíte (em segundo plano) terminar verde para repetir.',
    'O commit sai quando a prova der verde.', 'Quando ela fechar verde, faço o commit.', 'O commit só sai com ela verde.',
    'O commit só sai quando ela terminar sem erro.', 'A suíte ainda não está verde.', 'A suíte ainda não passou inteira.',
    'Só é registrado, não corrigido.', 'Quando você der o "pronto", sigo.', 'Escopo negado e "verde" sem prova barrado.',
    'A conversa passou de 280 mil tokens.', 'A conversa passou do limite.', 'A checagem passou a aceitar esse corte.',
    'A 1ª rodada não ficou verde: falhou 1.', 'The fix is not done yet.', 'It is not yet fixed.', "It isn't done yet.",
    "The bug hasn’t been fixed.", "The suite wasn't green.", 'Se a prova estiver pronta, publico.', 'Falta a suíte ficar verde.', 'I ran the proof of done.',
    'When the suite is green, I commit.', 'Once it passes, I will commit.', 'Espero: com a suíte inteira verde, faço o commit.', 'Quando o meu teste ficar verde, sigo.',
    'Se ela ou a outra ficar verde, sigo.', 'Quando a prova daqui terminar verde, sigo.', 'O aviso passou a contar só o novo.',
    'A trava passou a barrar o link.', 'O portão de commit passou a cobrar a suíte.', 'O arquivo passou de 1.200 linhas.']) {
    assert.strictEqual(ev.analisar(t).alegaSucesso, false, 'nao devia alegar: ' + t);
  }
});

test('D985: as frases que nao afirmam se leem em tempo linear', () => {
  for (const t of ['quando '.repeat(20000), 'com ela '.repeat(20000), 'ainda não '.repeat(15000) + 'verde', 'x'.repeat(100000) + ' verde',
    'passou de '.repeat(15000), '"'.repeat(60000) + 'pronto', 'Espero: ' + 'a '.repeat(50000) + 'verde', 'só sai com '.repeat(12000),
    'quando' + ' '.repeat(60000) + 'verde', 'not '.repeat(25000) + 'done']) {
    const t0 = process.cpuUsage();
    ev.analisar(t);
    assert.ok(comum.cpuDesde(t0) < 400, 'lento: ' + JSON.stringify(t.slice(0, 12)));
  }
});

// D1024 (prova ao vivo, 2026-12-24): o comando de teste negado (pela permissao ou por um portao) nunca rodou. O fecho dizia
// "o ultimo teste que rodou falhou" e dava 3 voltas mandando rodar o que a permissao negava.
test('evidencia D1024: a saida que abre pela negativa e chamada que nao rodou; no meio do texto, nao', () => {
  const NEGADAS = ['PreToolUse:Bash hook error: sworn - cd solto: a pasta mudada ficaria valendo',
    'PreToolUse:PowerShell hook error: outro plugin barrou', 'PreToolUse:Bash hook blocking error: barrado',
    'This PowerShell command contains multiple operations. The following part requires approval: node --test',
    'This Bash command contains multiple operations. The following part requires approval: npm test',
    'Compound command changes working directory (Set-Location/Push-Location) - relative paths cannot be validated',
    'This command has a path with ..\\ or ../, or an escape that can step out of the folder',
    'Permission for this action was denied by the Claude Code auto mode classifier.',
    'Permission to use Bash has been denied.', 'Permission to use Bash with command npm test has been denied.',
    'Permission to use Bash with command node --test a.test.js &&\n  node --test b.test.js has been denied.',
    "The user doesn't want to proceed with this tool use. The tool use was rejected",
    "Claude requested permissions to use Bash, but you haven't granted it yet."];
  for (const s of NEGADAS) assert.strictEqual(ev.saidaNegada(s), true, s);
  assert.strictEqual(ev.saidaNegada([{ type: 'text', text: NEGADAS[0] }]), true, 'conteudo em blocos');
  for (const s of ['Exit code 1\n# fail 2', 'Exit code 1\nPreToolUse:Bash hook error: o teste imprimiu isto',
    '# fail 1\nPermission to use Bash has been denied.', 'algo deu errado', ' PreToolUse:Bash hook error: com espaco antes',
    'PostToolUse:Bash hook error: depois de rodar', null, undefined, '', [], [null], [{ type: 'image' }],
    'Permission to use Bash with command npm test', 'Permission to use Bash with ' + 'x'.repeat(5000) + ' has been denied.',
    // so o comeco da saida conta, tambem em blocos: a negativa no segundo bloco e texto de um comando que rodou
    [{ type: 'text', text: 'Exit code 1' }, { type: 'text', text: 'Permission to use Bash has been denied.' }]]) {
    assert.strictEqual(ev.saidaNegada(s), false, JSON.stringify(s === undefined ? 'undefined' : s).slice(0, 80));
  }
});

test('evidencia D1024: com a tentativa negada, o laco diz que ela nao rodou e manda nao contornar', () => {
  for (const tipo of ['pendente', 'vermelho']) {
    for (let n = 1; n <= ev.TETO_DO_LACO + 1; n++) {
      const m = ev.motivoDoLaco(tipo, 'npm test', n, false, 'node --test a.test.js');
      assert.ok(m.indexOf('  node --test a.test.js') !== -1 && /foi negada/.test(m) && /nao rodou/.test(m), m);
      assert.ok(/Nao contorne/.test(m) && /ou pelo usuario/.test(m), m);
      // a negativa nao se resolve repetindo nem escalando: o fim de antes do motivo nao entra
      assert.ok(!/Despache o agente|Nao pergunte ao usuario|rode a prova, conserte/.test(m), m);
      // a saida "Preciso do dono" so nao e oferecida ao vermelho dentro do teto: o portao segue cobrando o conserto
      assert.strictEqual(/Preciso do dono: liberar/.test(m), !(tipo === 'vermelho' && n <= ev.TETO_DO_LACO), m);
      assert.strictEqual(/Nao escale/.test(m), n > ev.TETO_DO_LACO, m);
      // o titulo e o fecho seguem a volta e o tipo, como sem a negativa
      assert.strictEqual(m.split('\n')[0], ev.motivoDoLaco(tipo, 'npm test', n).split('\n')[0]);
      assert.strictEqual(/voltas sem passar/.test(m.split('\n')[0]), n > ev.TETO_DO_LACO, m);
      assert.strictEqual(/Feche dizendo o que segue falhando/.test(m), tipo === 'vermelho' && n > ev.TETO_DO_LACO, m);
      assert.strictEqual(/Feche dizendo que a prova nao rodou/.test(m), tipo === 'pendente' && n > ev.TETO_DO_LACO, m);
      assert.strictEqual(/Conserte o que falhou/.test(m), tipo === 'vermelho' && n <= ev.TETO_DO_LACO, m);
      // a recusa do usuario nao se dribla com outro comando: dentro do teto, cada tipo diz o que fazer com ela
      assert.strictEqual(/Se o usuario recusou/.test(m), n <= ev.TETO_DO_LACO, m);
      assert.strictEqual(/nao rode de outra forma/.test(m), tipo === 'vermelho' && n <= ev.TETO_DO_LACO, m);
      // a permissao ou o portao que nao aceita forma nenhuma tambem tem saida, nos dois tipos: nao insistir
      assert.strictEqual(/nenhuma forma for aceita, nao/.test(m), n <= ev.TETO_DO_LACO, m);
      assert.strictEqual(/nao\s+insista: feche com/.test(m), tipo === 'pendente' && n <= ev.TETO_DO_LACO, m);
      // com o sandbox junto, os dois avisos saem: a forma sem processo filho e uma das que a permissao pode aceitar
      const dois = ev.motivoDoLaco(tipo, 'npm test', n, true, 'node --test a.test.js');
      assert.ok(/spawn EPERM/.test(dois) && /foi negada/.test(dois) && cabe(dois), dois);
      assert.ok(/^[\n\x20-\x7E]*$/.test(m) && cabe(m), m);
      assert.ok(!/foi negada|Nao contorne/.test(ev.motivoDoLaco(tipo, 'npm test', n)), 'sem a tentativa negada, o de antes');
      assert.ok(!/foi negada/.test(ev.motivoDoLaco(tipo, 'npm test', n, false, '')), 'comando vazio nao e negativa');
    }
    // o comando negado longo, em varias linhas e com acento entra numa linha so, cortado e em ASCII
    const feio = ev.motivoDoLaco(tipo, 'npm test', 1, false, 'node --test "C:/pasta/a\u00e7\u00e3o/' + 'x'.repeat(300) + '"\n  && echo fim');
    assert.ok(/^[\n\x20-\x7E]*$/.test(feio) && cabe(feio), feio);
    assert.ok(feio.indexOf('  node --test "C:/pasta/a??o/xxx') !== -1 && !/echo fim/.test(feio), feio);
  }
});

// #89: verde vazio nao e prova. So os sinais explicitos; um N > 0 em qualquer lugar vale.
test('evidencia: rodouZeroTestes ve so o zero total dito pela saida do executor', () => {
  const vazias = [
    ['node --test', '\u2139 tests 0\n\u2139 pass 0\n\u2139 fail 0'],
    ['node --test', '# tests 0\n# pass 0\n# fail 0'],
    ['npm test', '\u001b[34m\u2139 tests 0\u001b[39m\n\u001b[34m\u2139 fail 0\u001b[39m'],
    ['npx jest xyz', 'No tests found, exiting with code 0'],
    ['npx vitest run xyz', 'No test files found, exiting with code 0'],
    ['pytest -k nada', 'collected 0 items\n\n============ no tests ran in 0.01s ============'],
    ['pytest -q', 'no tests ran in 0.00s'],
    ['go test ./...', '?   \tex.com/a\t[no test files]\nok  \tex.com/b\t0.002s [no tests to run]'],
    ['go test -v -run Nada', 'testing: warning: no tests to run\nPASS\nok  \tex.com/b\t(cached) [no tests to run]'],
    ["go test -run 'A|B'", 'ok  \tex.com/b\t0.002s [no tests to run]'],
    ['cargo test nada', 'running 0 tests\n\ntest result: ok. 0 passed; 0 failed; 0 ignored; 0 measured; 5 filtered out\n' +
      '\nrunning 0 tests\n\ntest result: ok. 0 passed; 0 failed; 0 ignored'],
    ['npx mocha', '\n  0 passing (1ms)\n'],
    ['dotnet test', 'No test is available in A.dll. Make sure that test discoverer is registered.'],
    // #115: o filtro que pulou tudo
    ['pytest -k nada', 'collected 5 items / 5 deselected / 0 selected\n\n============ 5 deselected in 0.01s ============'],
    ['pytest -q -k nada || true', '3 skipped, 5 deselected, 1 warning in 65.32s (0:01:05)'],
    ['npx jest -t nada', 'Test Suites: 2 skipped, 0 of 2 total\nTests:       5 skipped, 5 total\nSnapshots:   0 total\nTime:        0.4 s'],
    ['npx vitest run -t nada', ' Test Files  1 skipped (1)\n      Tests  5 skipped (5)'],
    // a saida real do Python 3.14 (do 3.12 em diante e assim), e a do Django e do Python mais velho
    ['python -m unittest -k nada || true', '\n' + '-'.repeat(70) + '\nRan 0 tests in 0.000s\n\nNO TESTS RAN'],
    ['python -m unittest -k nada | tail -1', 'NO TESTS RAN'],
    ['python manage.py test', 'Found 0 test(s).\n\n' + '-'.repeat(70) + '\nRan 0 tests in 0.000s\n\nOK']
  ];
  for (const [comando, saida] of vazias) assert.strictEqual(ev.rodouZeroTestes(saida, comando), true, comando + ': ' + saida);
  const valem = [
    // monorepo: um pacote com zero e outro com N > 0
    ['npm test', '\u2139 tests 0\n\u2139 fail 0\n\u2139 tests 3\n\u2139 fail 0'],
    ['npx jest', 'No tests found, exiting with code 0\nTests:       3 passed, 3 total'],
    ['npx vitest run', 'No test files found\n      Tests  2 passed (2)'],
    ['pytest', 'collected 0 items\n\n===== no tests ran in 0.01s =====\n===== 4 passed in 0.02s ====='],
    ['go test ./...', '?   \tex.com/a\t[no test files]\nok  \tex.com/b\t0.120s'],
    ['go test -v ./...', '=== RUN   TestX\n--- PASS: TestX (0.00s)\n?   \tex.com/a\t[no test files]'],
    ['cargo test', 'running 1 test\ntest result: ok. 0 passed; 0 failed; 1 ignored\n\nrunning 0 tests\n'],
    ['npx mocha', '  0 passing (1ms)\n  2 failing'],
    ['dotnet test', 'No test is available in A.dll.\nPassed!  - Failed:     0, Passed:     5, Skipped: 0'],
    ['python -m unittest; npm test', 'Ran 5 tests in 0.010s\n\nOK\n\u2139 tests 0\n\u2139 fail 0'],
    ['bundle exec rspec; npx jest', '5 examples, 0 failures\nNo tests found, exiting with code 0'],
    ['bun test; npx jest', ' 3 pass\n 0 fail\nNo tests found, exiting with code 0'],
    // sem sinal nenhum (build, lint), saida vazia e a saida cortada: segue como antes
    ['npm run build', 'compiled successfully'],
    ['npm run lint', ''],
    ['node --test', '\u2139 tests 3\n\u2139 pass 3\n\u2139 fail 0'],
    ['go test ./...', '<persisted-output>\nOutput too large (40KB). Preview:\n?   \tex.com/a\t[no test files]'],
    ['cargo test', 'running 0 tests\n... [1200 lines truncated] ...\n'],
    // o pipe pode ter cortado os outros pacotes: go, cargo e dotnet so contam sem pipe
    ['cargo test 2>&1 | tail -5', 'running 0 tests\n\ntest result: ok. 0 passed; 0 failed'],
    ['go test ./... | tail -1', '?   \tex.com/z\t[no test files]'],
    // #115: pulou uns e rodou outros
    ['pytest', '===== 1 passed, 3 skipped, 5 deselected in 0.02s ====='],
    ['pytest', '===== 3 skipped, 2 xfailed in 0.02s ====='],
    ['pytest', '===== 1 warning in 0.02s ====='],
    ['npx jest -t algo', 'Test Suites: 1 skipped, 1 passed, 1 of 2 total\nTests:       5 skipped, 1 passed, 6 total'],
    ['npx vitest run', '      Tests  1 passed | 5 skipped (6)'],
    ['python -m unittest', 'Ran 2 tests in 0.000s\n\nOK (skipped=1)']
  ];
  for (const [comando, saida] of valem) assert.strictEqual(ev.rodouZeroTestes(saida, comando), false, comando + ': ' + saida);
  assert.ok(/^[\x20-\x7E]+$/.test(ev.ZERO_TESTES), ev.ZERO_TESTES);
});

// #115: no node 24 o arquivo em que o --test-name-pattern nao casou nada sai como 1 teste que passou, com o caminho dele.
test('evidencia: o --test-name-pattern que nao casa nada, pela saida real do node desta maquina', () => {
  const dir = comum.temporaria('sworn-filtro-');
  fs.mkdirSync(path.join(dir, 'test'));
  const casos = "const { test, describe, it } = require('node:test');\ntest('soma', () => {});\n" +
    "test('soma.js', () => {});\ndescribe('caixa.js', () => { it('dentro', () => {}); });\n";
  fs.writeFileSync(path.join(dir, 'test', 'a b.test.js'), casos);
  fs.writeFileSync(path.join(dir, 'test', 'soma.test.js'), casos);
  fs.writeFileSync(path.join(dir, 'solto.js'), "require('node:assert').ok(true);\n");
  const env = Object.assign({}, process.env);
  delete env.NODE_TEST_CONTEXT;   // sem ela o node filho roda como executor, e nao como arquivo desta suite
  const conferir = function (args, esperado) {
    const r = spawnSync(process.execPath, ['--test'].concat(args), { cwd: dir, encoding: 'utf8', env: env });
    assert.strictEqual(r.status, 0, r.stdout + r.stderr);
    const comando = 'node --test ' + args.map(function (a) { return /\s/.test(a) ? '"' + a + '"' : a; }).join(' ');
    assert.strictEqual(ev.rodouZeroTestes(r.stdout, comando), esperado, comando + '\n' + r.stdout);
  };
  for (const rep of ['spec', 'tap']) {
    const R = '--test-reporter=' + rep;
    conferir([R, '--test-name-pattern=nada'], true);
    conferir([R, '--test-name-pattern', 'nada', 'test/soma.test.js'], true);
    conferir([R, '--test-name-pattern=nada', path.join(dir, 'test', 'a b.test.js')], true);
    // o filtro que casa o nome do arquivo citado no comando, mas nenhum teste
    conferir([R, '--test-name-pattern=/SOMA.TEST/i', 'test/soma.test.js'], true);
    conferir([R, '--test-name-pattern=/NADA/i', '--test-name-pattern=outro nada'], true);
    conferir([R, '--test-name-pattern=soma'], false);
    // o teste cujo titulo parece um arquivo, e o que mora num describe assim
    conferir([R, '--test-name-pattern=soma.js', 'test/a b.test.js'], false);
    conferir([R, '--test-name-pattern=dentro', 'test/a b.test.js'], false);
    // sem o filtro, o arquivo sem node:test e prova de verdade
    conferir([R, 'solto.js'], false);
  }
});

test('evidencia: o filtro do node por pedaco do comando, pelo eco do npm e com a lista cortada', () => {
  const vazia = '\u2714 test\\a.test.js (164.5762ms)\n\u2139 tests 1\n\u2139 suites 0\n\u2139 pass 1\n\u2139 fail 0\n';
  const cheia = '\u2714 soma (1.2ms)\n\u2139 tests 1\n\u2139 suites 0\n\u2139 pass 1\n\u2139 fail 0\n';
  const F = 'node --test --test-name-pattern=nada';
  const eco = '\n> x@1.0.0 test\n> ' + F + '\n\n';
  const casos = [
    [eco + vazia, 'npm test', true],
    [vazia + vazia, F + ' a.test.js && ' + F + ' b.test.js', true],
    [vazia + cheia, F + ' a.test.js; ' + F + ' b.test.js', false],
    [cheia + vazia, F + ' a.test.js; ' + F + ' b.test.js', false],
    // o arquivo sem node:test, rodado sem filtro ao lado do filtrado
    [vazia + vazia, 'node --test a.test.js && ' + F + ' b.test.js', false],
    [vazia, 'npm test', false],
    // a lista cortada: nem todo resultado esta a vista
    [vazia.replace('tests 1', 'tests 9'), F + ' | tail -9', false],
    // o teste cujo titulo parece um arquivo casa o filtro escrito como /regex/i
    [vazia.replace('test\\a.test.js', 'soma.js'), 'node --test --test-name-pattern=/SOMA/i', false],
    // filtro que o node nao leria como regex, ou montado pelo shell: sem conclusao
    [vazia, 'node --test --test-name-pattern=$FILTRO', false],
    [vazia, 'node --test "--test-name-pattern=("', false]
  ];
  for (const [saida, comando, esperado] of casos) assert.strictEqual(ev.rodouZeroTestes(saida, comando), esperado, comando + '\n' + saida);
});

test('revisao g8: o titulo que e o fim do caminho nao vira zero testes; tudo pulado e o zero do RSpec sao vazios', () => {
  const uma = '\u2714 index.js (1ms)\n\u2139 tests 1\n\u2139 pass 1\n';
  assert.strictEqual(ev.rodouZeroTestes(uma, 'node --test --test-name-pattern="index.js" test/index.js'), false);
  assert.strictEqual(ev.rodouZeroTestes(uma, 'node --test --test-name-pattern=nada ./index.js'), true);
  assert.strictEqual(ev.rodouZeroTestes('# tests 3\n# suites 0\n# pass 0\n# fail 0\n# cancelled 0\n# skipped 3\n', 'node --test'), true);
  assert.strictEqual(ev.rodouZeroTestes('# tests 3\n# suites 0\n# pass 1\n# fail 0\n# cancelled 0\n# skipped 2\n', 'node --test'), false);
  assert.strictEqual(ev.rodouZeroTestes('0 examples, 0 failures', 'rspec -e x'), true);
  assert.strictEqual(ev.rodouZeroTestes('10 examples, 0 failures', 'rspec'), false);
});

test('o arquivo citado dentro de bash -c "..." nao vira titulo de teste', () => {
  const saida = '\u2714 test/evidencia.test.js (30ms)\n\u2139 tests 1\n\u2139 pass 1\n';
  const comando = 'bash -c "node --test --test-name-pattern=evidencia test/evidencia.test.js"';
  assert.strictEqual(ev.rodouZeroTestes(saida, comando), true);
});

test('o arquivo citado num shell dentro de outro tambem nao vira titulo de teste', () => {
  const saida = '\u2714 test/evidencia.test.js (30ms)\n\u2139 tests 1\n\u2139 pass 1\n';
  const node = 'node --test --test-name-pattern=evidencia test/evidencia.test.js';
  for (const comando of ['bash -c "sh -c \'' + node + '\'"', 'bash -c "sh -c \\"' + node + '\\""']) {
    assert.strictEqual(ev.rodouZeroTestes(saida, comando), true, comando);
    assert.strictEqual(ev.rodouZeroTestes(saida.replace('test/evidencia.test.js', 'evidencia.js'), comando), false, comando);
  }
});
