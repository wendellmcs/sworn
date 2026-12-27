'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const comum = require('./lib/comum.js');

const BOM = String.fromCharCode(65279);

function comTmp(fn) {
  const base = comum.temporaria('sworn-teste-');
  const antes = process.env.SWORN_TMP;
  process.env.SWORN_TMP = base;
  delete require.cache[require.resolve('../scripts/lib/estado.js')];
  const estado = require('../scripts/lib/estado.js');
  try {
    fn(estado, base);
  } finally {
    if (antes === undefined) delete process.env.SWORN_TMP;
    else process.env.SWORN_TMP = antes;
    fs.rmSync(base, { recursive: true, force: true });
  }
}

test('estado: sessao desconhecida le objeto vazio', () => {
  comTmp((estado) => {
    assert.deepStrictEqual(estado.ler('nao-existe'), {});
  });
});

test('estado: grava e le de volta', () => {
  comTmp((estado) => {
    estado.gravar('s1', { trabalhoReal: true });
    assert.strictEqual(estado.ler('s1').trabalhoReal, true);
  });
});

test('estado: alterar aplica a funcao e persiste', () => {
  comTmp((estado) => {
    estado.alterar('s1', (s) => { s.n = (s.n || 0) + 1; return s; });
    estado.alterar('s1', (s) => { s.n = (s.n || 0) + 1; return s; });
    assert.strictEqual(estado.ler('s1').n, 2);
  });
});

test('estado: limpar zera a sessao', () => {
  comTmp((estado) => {
    estado.gravar('s1', { trabalhoReal: true });
    estado.limpar('s1');
    assert.deepStrictEqual(estado.ler('s1'), {});
  });
});

test('estado: session_id sujo nao escapa da pasta', () => {
  comTmp((estado, base) => {
    const alvo = estado.caminhoSessao('../../fora');
    assert.ok(alvo.startsWith(path.join(base, 'sworn')), alvo);
    assert.ok(!alvo.includes('..'));
  });
});

test('estado: arquivo corrompido nao derruba a leitura', () => {
  comTmp((estado) => {
    estado.gravar('s1', { a: 1 });
    fs.writeFileSync(estado.caminhoSessao('s1'), '{ isso nao e json', 'utf8');
    assert.deepStrictEqual(estado.ler('s1'), {});
  });
});

test('estado: incrementar conta por chave', () => {
  comTmp((estado) => {
    assert.strictEqual(estado.incrementar('s1', 'fora_do_escopo'), 1);
    assert.strictEqual(estado.incrementar('s1', 'fora_do_escopo'), 2);
    assert.strictEqual(estado.incrementar('s1', 'outra'), 1);
    assert.strictEqual(estado.ler('s1').contadores.fora_do_escopo, 2);
  });
});

test('estado: descarregar so grava se .claude/sworn existir (D14)', () => {
  comTmp((estado) => {
    const proj = comum.temporaria('sworn-proj-');
    try {
      assert.strictEqual(estado.descarregar(proj, { a: 1 }), false);
      fs.mkdirSync(path.join(proj, '.claude', 'sworn'), { recursive: true });
      assert.strictEqual(estado.descarregar(proj, { a: 1 }), true);
      assert.strictEqual(estado.descarregar(proj, { a: 2 }), true);
      const dados = JSON.parse(fs.readFileSync(path.join(proj, '.claude', 'sworn', 'contadores.json'), 'utf8'));
      assert.strictEqual(dados.a, 3, 'contador durável acumula entre turnos');
    } finally {
      fs.rmSync(proj, { recursive: true, force: true });
    }
  });
});

test('estado: contador corrompido nao apaga historico em silencio (D30)', () => {
  comTmp((estado) => {
    const proj = comum.temporaria('sworn-proj-');
    try {
      const pasta = path.join(proj, '.claude', 'sworn');
      fs.mkdirSync(pasta, { recursive: true });
      const arquivo = path.join(pasta, 'contadores.json');
      const conteudoOriginal = '{ esse json esta corrompido e nao fecha';
      fs.writeFileSync(arquivo, conteudoOriginal, 'utf8');
      assert.strictEqual(estado.descarregar(proj, { novo: 1 }), true);
      const arquivoCorrempido = path.join(pasta, 'contadores.json.corrompido');
      assert.ok(fs.existsSync(arquivoCorrempido), 'arquivo .corrompido foi criado');
      const conteudoPreservado = fs.readFileSync(arquivoCorrempido, 'utf8');
      assert.strictEqual(conteudoPreservado, conteudoOriginal, 'conteudo ilegivel foi preservado');
      const contadoresNovo = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
      assert.strictEqual(contadoresNovo.novo, 1, 'novo contador foi gravado');
    } finally {
      fs.rmSync(proj, { recursive: true, force: true });
    }
  });
});

test('estado: escrita de contadores nao deixa arquivo temporario (D30)', () => {
  comTmp((estado) => {
    const proj = comum.temporaria('sworn-proj-');
    try {
      const pasta = path.join(proj, '.claude', 'sworn');
      fs.mkdirSync(pasta, { recursive: true });
      estado.descarregar(proj, { a: 1 });
      estado.descarregar(proj, { b: 2 });
      estado.descarregar(proj, { c: 3 });
      assert.deepStrictEqual(fs.readdirSync(pasta), ['contadores.json'], 'so o contador, sem temporario');
    } finally {
      fs.rmSync(proj, { recursive: true, force: true });
    }
  });
});

test('estado: descarregar escreve em arquivo temporario antes de renomear (D30)', () => {
  comTmp((estado) => {
    const proj = comum.temporaria('sworn-proj-');
    try {
      fs.mkdirSync(path.join(proj, '.claude', 'sworn'), { recursive: true });
      const arquivo = path.join(proj, '.claude', 'sworn', 'contadores.json');

      // Interceptar writeFileSync e renameSync para registrar chamadas
      const originalWriteFileSync = fs.writeFileSync;
      const originalRenameSync = fs.renameSync;
      const chamadas = { writeSync: [], renameSync: [] };

      fs.writeFileSync = function(...args) {
        chamadas.writeSync.push(args[0]); // path
        return originalWriteFileSync.apply(fs, args);
      };

      fs.renameSync = function(...args) {
        chamadas.renameSync.push([args[0], args[1]]); // [from, to]
        return originalRenameSync.apply(fs, args);
      };

      try {
        estado.descarregar(proj, { test: 1 });

        // Prova da atomicidade: deve ter escrito num caminho temporário (A2-28: com pid e sufixo proprios)
        const tmpPath = chamadas.writeSync.find((p) => p.startsWith(arquivo + '.') && p.endsWith('.tmp'));
        assert.ok(tmpPath, 'writeFileSync foi chamado num caminho .tmp');

        // E depois renomeado do temporário para o final
        assert.ok(
          chamadas.renameSync.some(([from, to]) => from === tmpPath && to === arquivo),
          'renameSync foi chamado para mover .tmp para contadores.json'
        );
      } finally {
        fs.writeFileSync = originalWriteFileSync;
        fs.renameSync = originalRenameSync;
      }
    } finally {
      fs.rmSync(proj, { recursive: true, force: true });
    }
  });
});

test('estado: sessao com BOM preserva gitAbertura (D-A)', () => {
  comTmp((estado) => {
    const conteudo = BOM + JSON.stringify({ gitAbertura: ['docs/x.md'] });
    fs.mkdirSync(path.dirname(estado.caminhoSessao('s1')), { recursive: true });
    fs.writeFileSync(estado.caminhoSessao('s1'), conteudo, 'utf8');
    const bytes = fs.readFileSync(estado.caminhoSessao('s1'));
    assert.strictEqual(bytes.slice(0, 3).toString('hex'), 'efbbbf', 'arquivo de teste realmente tem BOM');
    assert.deepStrictEqual(estado.ler('s1').gitAbertura, ['docs/x.md']);
  });
});

test('estado: sessao sem BOM continua funcionando (controle)', () => {
  comTmp((estado) => {
    const conteudo = JSON.stringify({ gitAbertura: ['docs/x.md'] });
    fs.mkdirSync(path.dirname(estado.caminhoSessao('s1')), { recursive: true });
    fs.writeFileSync(estado.caminhoSessao('s1'), conteudo, 'utf8');
    const bytes = fs.readFileSync(estado.caminhoSessao('s1'));
    assert.notStrictEqual(bytes.slice(0, 3).toString('hex'), 'efbbbf', 'controle: este arquivo NAO tem BOM');
    assert.deepStrictEqual(estado.ler('s1').gitAbertura, ['docs/x.md']);
  });
});

test('estado: contadores.json com BOM soma em vez de zerar (D-A)', () => {
  comTmp((estado) => {
    const proj = comum.temporaria('sworn-proj-');
    try {
      const pasta = path.join(proj, '.claude', 'sworn');
      fs.mkdirSync(pasta, { recursive: true });
      const arquivo = path.join(pasta, 'contadores.json');
      fs.writeFileSync(arquivo, BOM + JSON.stringify({ a: 7 }), 'utf8');
      const bytes = fs.readFileSync(arquivo);
      assert.strictEqual(bytes.slice(0, 3).toString('hex'), 'efbbbf', 'arquivo de teste realmente tem BOM');
      assert.strictEqual(estado.descarregar(proj, { a: 1 }), true);
      const dados = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
      assert.strictEqual(dados.a, 8, 'somou em cima do valor existente, nao zerou');
      assert.ok(!fs.existsSync(arquivo + '.corrompido'), 'nao criou .corrompido para um arquivo valido com BOM');
    } finally {
      fs.rmSync(proj, { recursive: true, force: true });
    }
  });
});

test('estado: contadores.json sem BOM soma normalmente (controle)', () => {
  comTmp((estado) => {
    const proj = comum.temporaria('sworn-proj-');
    try {
      const pasta = path.join(proj, '.claude', 'sworn');
      fs.mkdirSync(pasta, { recursive: true });
      const arquivo = path.join(pasta, 'contadores.json');
      fs.writeFileSync(arquivo, JSON.stringify({ a: 7 }), 'utf8');
      const bytes = fs.readFileSync(arquivo);
      assert.notStrictEqual(bytes.slice(0, 3).toString('hex'), 'efbbbf', 'controle: este arquivo NAO tem BOM');
      assert.strictEqual(estado.descarregar(proj, { a: 1 }), true);
      const dados = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
      assert.strictEqual(dados.a, 8, 'somou em cima do valor existente');
    } finally {
      fs.rmSync(proj, { recursive: true, force: true });
    }
  });
});

// Rodada de correcao 1 / achado 2: JSON valido mas nao-objeto nao pode passar como acumulador.

test('estado: contadores.json = numero (42) vira .corrompido, nao estoura (D-A2)', () => {
  comTmp((estado) => {
    const proj = comum.temporaria('sworn-proj-');
    try {
      const pasta = path.join(proj, '.claude', 'sworn');
      fs.mkdirSync(pasta, { recursive: true });
      const arquivo = path.join(pasta, 'contadores.json');
      const original = '42';
      fs.writeFileSync(arquivo, original, 'utf8');
      assert.strictEqual(estado.descarregar(proj, { a: 1 }), true, 'nao pode estourar');
      const corrompido = arquivo + '.corrompido';
      assert.ok(fs.existsSync(corrompido), 'preservou o 42 como .corrompido');
      assert.strictEqual(fs.readFileSync(corrompido, 'utf8'), original, 'conteudo original intacto');
      const dados = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
      assert.deepStrictEqual(dados, { a: 1 }, 'contadores.json novo tem so o incremento deste turno');
    } finally {
      fs.rmSync(proj, { recursive: true, force: true });
    }
  });
});

test('estado: contadores.json = string ("oi") vira .corrompido, nao estoura (D-A2)', () => {
  comTmp((estado) => {
    const proj = comum.temporaria('sworn-proj-');
    try {
      const pasta = path.join(proj, '.claude', 'sworn');
      fs.mkdirSync(pasta, { recursive: true });
      const arquivo = path.join(pasta, 'contadores.json');
      const original = '"oi"';
      fs.writeFileSync(arquivo, original, 'utf8');
      assert.strictEqual(estado.descarregar(proj, { a: 1 }), true, 'nao pode estourar');
      const corrompido = arquivo + '.corrompido';
      assert.ok(fs.existsSync(corrompido), 'preservou a string como .corrompido');
      assert.strictEqual(fs.readFileSync(corrompido, 'utf8'), original, 'conteudo original intacto');
      const dados = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
      assert.deepStrictEqual(dados, { a: 1 }, 'contadores.json novo tem so o incremento deste turno');
    } finally {
      fs.rmSync(proj, { recursive: true, force: true });
    }
  });
});

test('estado: contadores.json = booleano (true) vira .corrompido, nao estoura (D-A2)', () => {
  comTmp((estado) => {
    const proj = comum.temporaria('sworn-proj-');
    try {
      const pasta = path.join(proj, '.claude', 'sworn');
      fs.mkdirSync(pasta, { recursive: true });
      const arquivo = path.join(pasta, 'contadores.json');
      const original = 'true';
      fs.writeFileSync(arquivo, original, 'utf8');
      assert.strictEqual(estado.descarregar(proj, { a: 1 }), true, 'nao pode estourar');
      const corrompido = arquivo + '.corrompido';
      assert.ok(fs.existsSync(corrompido), 'preservou o booleano como .corrompido');
      assert.strictEqual(fs.readFileSync(corrompido, 'utf8'), original, 'conteudo original intacto');
      const dados = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
      assert.deepStrictEqual(dados, { a: 1 }, 'contadores.json novo tem so o incremento deste turno');
    } finally {
      fs.rmSync(proj, { recursive: true, force: true });
    }
  });
});

test('estado: contadores.json = array ([1,2,3]) vira .corrompido, nao perde o incremento (D-A2)', () => {
  comTmp((estado) => {
    const proj = comum.temporaria('sworn-proj-');
    try {
      const pasta = path.join(proj, '.claude', 'sworn');
      fs.mkdirSync(pasta, { recursive: true });
      const arquivo = path.join(pasta, 'contadores.json');
      const original = '[1,2,3]';
      fs.writeFileSync(arquivo, original, 'utf8');
      assert.strictEqual(estado.descarregar(proj, { a: 1 }), true, 'nao pode estourar');
      const corrompido = arquivo + '.corrompido';
      assert.ok(fs.existsSync(corrompido), 'preservou o array como .corrompido');
      assert.strictEqual(fs.readFileSync(corrompido, 'utf8'), original, 'conteudo original intacto');
      const dados = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
      assert.deepStrictEqual(dados, { a: 1 }, 'contador nao pode se perder dentro de um array');
    } finally {
      fs.rmSync(proj, { recursive: true, force: true });
    }
  });
});

test('estado: contadores.json = objeto valido soma e NAO cria .corrompido (controle D-A2)', () => {
  comTmp((estado) => {
    const proj = comum.temporaria('sworn-proj-');
    try {
      const pasta = path.join(proj, '.claude', 'sworn');
      fs.mkdirSync(pasta, { recursive: true });
      const arquivo = path.join(pasta, 'contadores.json');
      fs.writeFileSync(arquivo, JSON.stringify({ a: 7 }), 'utf8');
      assert.strictEqual(estado.descarregar(proj, { a: 1 }), true);
      const dados = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
      assert.strictEqual(dados.a, 8, 'somou em cima do valor existente');
      assert.ok(!fs.existsSync(arquivo + '.corrompido'), 'objeto valido nao pode virar .corrompido');
    } finally {
      fs.rmSync(proj, { recursive: true, force: true });
    }
  });
});

// F1-H09: a unica linha nao-ASCII de estado.js era um comentario ("recomecar"); o arquivo e ASCII.
test('estado: o arquivo do modulo e ASCII puro', () => {
  const fonte = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'lib', 'estado.js'), 'utf8');
  const fora = fonte.split('\n').map((l, i) => [i + 1, l]).filter((p) => /[^\x00-\x7f]/.test(p[1]));
  assert.deepStrictEqual(fora, [], 'linha com caractere fora de ASCII: ' + JSON.stringify(fora));
});

// F1-C06: `ultimaFerramenta` era gravado e nunca lido. Sai da lista; estado antigo que ainda
// o tem segue legivel e nao quebra o resto.
test('estado: ultimaFerramenta saiu das listas, e estado antigo com o campo segue lido sem erro', () => {
  comTmp((estado) => {
    assert.strictEqual(estado.CAMPOS_DO_TURNO.indexOf('ultimaFerramenta'), -1);
    assert.strictEqual(estado.CAMPOS_DA_SESSAO.indexOf('ultimaFerramenta'), -1);
    estado.gravar('velho', { trabalhoReal: true, ultimaFerramenta: 'Bash', frente: 'x' });
    assert.strictEqual(estado.ler('velho').ultimaFerramenta, 'Bash', 'o campo antigo continua legivel');
    assert.deepStrictEqual(estado.camposDaSessao(estado.ler('velho')), { frente: 'x' },
      'o fecho nao carrega o campo que saiu das listas');
    const depois = estado.alterar('velho', (s) => { s.buscouNesteTurno = true; return s; });
    assert.strictEqual(depois.buscouNesteTurno, true);
  });
});

// A2 (s193): estado.js:30 aceitava array como sessao (o JSON.stringify perde o que se pendura nele: o contador
// voltava 1 e nunca persistia); `contadores` 5, "x" ou true fazia o incrementar lancar (:206, modo estrito), e
// [] perdia a conta; valor que nao e numero somava como texto ("2" + 1 = "21").
test('A2-28 (s205): o temporario do descarregar tem nome proprio, e o .tmp de outro processo nao o derruba', () => {
  comTmp((estado) => {
    const proj = comum.temporaria('sworn-proj-');
    try {
      const pasta = path.join(proj, '.claude', 'sworn');
      const arquivo = path.join(pasta, 'contadores.json');
      // O nome fixo de antes ocupado (o temporario de outro Stop no mesmo instante)
      fs.mkdirSync(arquivo + '.tmp', { recursive: true });
      const original = fs.writeFileSync;
      const temporarios = [];
      fs.writeFileSync = function (...args) {
        if (String(args[0]).endsWith('.tmp')) temporarios.push(String(args[0]));
        return original.apply(fs, args);
      };
      try {
        assert.strictEqual(estado.descarregar(proj, { a: 1 }), true, 'o .tmp alheio nao pode derrubar');
        assert.strictEqual(estado.descarregar(proj, { a: 2 }), true);
      } finally {
        fs.writeFileSync = original;
      }
      assert.deepStrictEqual(JSON.parse(fs.readFileSync(arquivo, 'utf8')), { a: 3 });
      assert.strictEqual(temporarios.length, 2, 'um temporario por descarga');
      assert.notStrictEqual(temporarios[0], temporarios[1], 'cada descarga com o seu nome');
      assert.deepStrictEqual(fs.readdirSync(pasta).sort(), ['contadores.json', 'contadores.json.tmp'],
        'nenhum temporario proprio sobra');
    } finally {
      fs.rmSync(proj, { recursive: true, force: true });
    }
  });
});

test('A2-87 (s205): a escrita do temporario que falha no meio nao deixa o .tmp para tras', () => {
  comTmp((estado) => {
    const proj = comum.temporaria('sworn-proj-');
    try {
      const pasta = path.join(proj, '.claude', 'sworn');
      fs.mkdirSync(pasta, { recursive: true });
      const original = fs.writeFileSync;
      fs.writeFileSync = function (...args) {
        if (!String(args[0]).endsWith('.tmp')) return original.apply(fs, args);
        original.call(fs, args[0], '{"a":', 'utf8');
        throw Object.assign(new Error('disco cheio'), { code: 'ENOSPC' });
      };
      try {
        assert.throws(() => estado.descarregar(proj, { a: 1 }), /disco cheio/);
      } finally {
        fs.writeFileSync = original;
      }
      assert.deepStrictEqual(fs.readdirSync(pasta), [], 'o temporario pela metade sai');
    } finally {
      fs.rmSync(proj, { recursive: true, force: true });
    }
  });
});

test('A2 (s193): sessao ou balde de contador torto no disco nao lanca e a conta persiste', () => {
  comTmp((estado) => {
    const escrever = (id, valor) => fs.writeFileSync(estado.caminhoSessao(id), JSON.stringify(valor), 'utf8');
    fs.mkdirSync(path.dirname(estado.caminhoSessao('x')), { recursive: true });
    for (const torta of [[], [1], 5, 'x', null, true]) {
      escrever('s', torta);
      assert.deepStrictEqual(estado.ler('s'), {}, 'sessao ' + JSON.stringify(torta));
      assert.strictEqual(estado.incrementar('s', 'k'), 1, 'sessao ' + JSON.stringify(torta));
      assert.strictEqual(estado.incrementar('s', 'k'), 2, 'sessao ' + JSON.stringify(torta) + ': a conta persiste');
    }
    for (const torto of [5, 'x', true, [], [3], null]) {
      escrever('s', { contadores: torto, frente: 'f' });
      assert.strictEqual(estado.incrementar('s', 'k'), 1, 'contadores ' + JSON.stringify(torto));
      assert.strictEqual(estado.incrementar('s', 'k'), 2, 'contadores ' + JSON.stringify(torto) + ': a conta persiste');
      assert.strictEqual(estado.ler('s').frente, 'f', 'o resto da sessao fica');
    }
    for (const valor of ['2', {}, true, null, [1]]) {
      escrever('s', { contadores: { k: valor, j: 4 } });
      assert.strictEqual(estado.incrementar('s', 'k'), 1, 'valor ' + JSON.stringify(valor));
      assert.strictEqual(estado.ler('s').contadores.j, 4, 'o numero vizinho fica');
    }
    escrever('s', { contadoresSessao: 'xy' });
    assert.strictEqual(estado.ler('s').contadoresSessao, undefined, 'o balde da sessao torto sai');
    escrever('s', { contadoresSessao: { a: 2, b: '3' } });
    assert.deepStrictEqual(estado.ler('s').contadoresSessao, { a: 2 }, 'so o numero fica no balde da sessao');
  });
});

test('estado: o valor que nao e numero no contadores.json recomeca a conta, nao emenda texto', () => {
  comTmp((estado) => {
    const proj = comum.temporaria('sworn-proj-');
    try {
      const pasta = path.join(proj, '.claude', 'sworn');
      fs.mkdirSync(pasta, { recursive: true });
      fs.writeFileSync(path.join(pasta, 'contadores.json'), '{"a":"2","b":{"x":1},"c":5,"d":"fica"}', 'utf8');
      assert.strictEqual(estado.descarregar(proj, { a: 1, b: 1, c: 1 }), true);
      assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(pasta, 'contadores.json'), 'utf8')), { a: 1, b: 1, c: 6, d: 'fica' });
    } finally {
      fs.rmSync(proj, { recursive: true, force: true });
    }
  });
});

test('estado: o contadores.json que o disco nao deixa ler fica como esta, sem virar .corrompido', (t) => {
  comTmp((estado) => {
    const proj = comum.temporaria('sworn-proj-');
    const lerDeVerdade = fs.readFileSync;
    try {
      const pasta = path.join(proj, '.claude', 'sworn');
      fs.mkdirSync(pasta, { recursive: true });
      const arquivo = path.join(pasta, 'contadores.json');
      fs.writeFileSync(arquivo, '{"a":7}', 'utf8');
      let recusas = Infinity;
      t.mock.method(fs, 'readFileSync', function (p) {
        if (p === arquivo && recusas-- > 0) throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' });
        return lerDeVerdade.apply(fs, arguments);
      });
      assert.strictEqual(estado.descarregar(proj, { a: 1 }), false, 'sem ler, nao grava');
      assert.strictEqual(lerDeVerdade(arquivo, 'utf8'), '{"a":7}');
      assert.deepStrictEqual(fs.readdirSync(pasta), ['contadores.json']);
      recusas = 2;
      assert.strictEqual(estado.descarregar(proj, { a: 1 }), true, 'a recusa passageira: tenta de novo');
      assert.strictEqual(JSON.parse(lerDeVerdade(arquivo, 'utf8')).a, 8);
    } finally {
      t.mock.restoreAll();
      fs.rmSync(proj, { recursive: true, force: true });
    }
  });
});

// D1006: no Windows (Node 24) o fs.rmSync nao apagava a trava com acento no caminho: cada gravacao esperava 2 s, e com a
// trava velha o laco girava sem fim. Por processo, com teto de tempo: o laco sem fim prenderia o teste.
function alterarEmProcesso(base) {
  return require('node:child_process').spawnSync(process.execPath, ['-e',
    "const e = require(process.argv[1]); e.alterar('s1', function (x) { x.n = (x.n || 0) + 1; return x; }); process.stdout.write(String(e.ler('s1').n));",
    path.join(__dirname, '..', 'scripts', 'lib', 'estado.js')],
  { encoding: 'utf8', timeout: 15000, env: Object.assign({}, process.env, { SWORN_TMP: base }) });
}

test('D1006 estado: com acento no caminho a trava se solta, e a velha de um processo morto e tomada', () => {
  const base = comum.temporaria('sworn estado ação-');
  const trava = path.join(base, 'sworn', 's1.json.trava');
  let r = alterarEmProcesso(base);
  assert.strictEqual(r.stdout, '1', r.stderr);
  assert.strictEqual(fs.existsSync(trava), false, 'a trava ficou presa');
  fs.writeFileSync(trava, '');
  const velho = new Date(Date.now() - 60000);
  fs.utimesSync(trava, velho, velho);
  r = alterarEmProcesso(base);
  assert.strictEqual(r.signal, null, 'o laco da trava velha girou sem fim');
  assert.strictEqual(r.stdout, '2', r.stderr);
  assert.strictEqual(fs.existsSync(trava), false, 'a trava velha ficou');
});

test('D1006 estado: a trava velha que nao se apaga cai no prazo, sem girar, e a conta grava assim mesmo', () => {
  const base = comum.temporaria('sworn estado preso-');
  const trava = path.join(base, 'sworn', 's1.json.trava');
  // uma pasta no lugar da trava: apagar arquivo falha sempre, como a trava que outro processo segura
  fs.mkdirSync(trava, { recursive: true });
  const velho = new Date(Date.now() - 60000);
  fs.utimesSync(trava, velho, velho);
  const r = alterarEmProcesso(base);
  assert.strictEqual(r.signal, null, 'o laco girou sem fim');
  assert.strictEqual(r.stdout, '1', r.stderr);
  assert.strictEqual(fs.existsSync(trava), true, 'a trava de outro nao e deste processo para soltar');
});

// #65, revisao cega: sem a trava no prazo a descarga grava mesmo assim, mas a trava e de quem a pos, e fica.
test('#65: a descarga que nao trava no prazo grava e nao apaga a trava de outro processo', () => {
  comTmp(function (estado) {
    const proj = comum.temporaria('sworn-proj-');
    try {
      fs.mkdirSync(path.join(proj, '.claude', 'sworn'), { recursive: true });
      const trava = estado.caminhoTravaDoProjeto(proj);
      fs.mkdirSync(path.dirname(trava), { recursive: true });
      fs.writeFileSync(trava, '');
      assert.strictEqual(estado.descarregar(proj, { a: 1 }), true);
      assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(proj, '.claude', 'sworn', 'contadores.json'), 'utf8')), { a: 1 });
      assert.strictEqual(fs.existsSync(trava), true, 'a trava de outro processo foi apagada');
    } finally {
      fs.rmSync(proj, { recursive: true, force: true });
    }
  });
});

// #65, revisao cega (ronda 2): a trava guarda o contadores.json. Dois projetos com a .claude ligada pelo dono a mesma
// pasta gravam no mesmo arquivo, e dividem a trava.
test('#65: dois projetos com a .claude ligada a mesma pasta dividem a trava da descarga', (t) => {
  comTmp(function (estado) {
    const a = comum.temporaria('sworn-proj-');
    const b = comum.temporaria('sworn-proj-');
    const c = comum.temporaria('sworn-proj-');
    const dividida = comum.temporaria('sworn-claude-');
    const links = [path.join(a, '.claude'), path.join(b, '.claude')];
    try {
      fs.mkdirSync(path.join(dividida, 'sworn'));
      fs.mkdirSync(path.join(c, '.claude', 'sworn'), { recursive: true });
      try { links.forEach(function (l) { fs.symlinkSync(dividida, l, 'junction'); }); } catch (e) {
        t.skip('nao deu para criar link neste disco/usuario (' + (e && e.code) + ')');
        return;
      }
      assert.strictEqual(estado.caminhoTravaDoProjeto(a), estado.caminhoTravaDoProjeto(b));
      // controle: o projeto com a sua propria .claude/sworn tem a sua trava
      assert.notStrictEqual(estado.caminhoTravaDoProjeto(c), estado.caminhoTravaDoProjeto(a));
    } finally {
      links.forEach(function (l) { try { fs.unlinkSync(l); } catch (e) { try { fs.rmdirSync(l); } catch (x) { /* nao foi criado */ } } });
      [a, b, c, dividida].forEach(function (p) { fs.rmSync(p, { recursive: true, force: true }); });
    }
  });
});

// #65, revisao cega: o mesmo projeto aberto por dois caminhos (um link de pasta) tem uma trava so.
test('#65: a trava do projeto sai do caminho real, e o link de pasta cai na mesma trava', () => {
  comTmp(function (estado) {
    const proj = comum.temporaria('sworn-proj-');
    const link = proj + '-link';
    try {
      fs.symlinkSync(proj, link, 'junction');
      assert.strictEqual(estado.caminhoTravaDoProjeto(link), estado.caminhoTravaDoProjeto(proj));
      // a pasta que nao existe segue com trava propria, pelo caminho escrito
      assert.notStrictEqual(estado.caminhoTravaDoProjeto(proj), estado.caminhoTravaDoProjeto(proj + '-outro'));
    } finally {
      try { fs.unlinkSync(link); } catch (e) { try { fs.rmdirSync(link); } catch (x) { /* nao foi criado */ } }
      fs.rmSync(proj, { recursive: true, force: true });
    }
  });
});

// #65 (D1030): duas sessoes do mesmo projeto que fecham o turno juntas liam o mesmo contadores.json, somavam cada
// uma a sua parte e a que gravava por ultimo apagava a soma da outra. A descarga agora e uma por vez por projeto.
// #76 (D1036): sem a trava no prazo a descarga grava assim mesmo (fail-open declarado), e com a maquina carregada o
// prazo estoura: em 88 rodadas medidas com a suite inteira rodando junto, 19 perderam soma, e todas as 19 tinham
// chamada que passou do prazo. O teste mede cada chamada: sem nenhuma fora do prazo cobra a soma exata; com alguma,
// aceita so a perda que o fail-open declara.
test('#65: descargas de varios processos no mesmo projeto somam todas, sem perder nenhuma', async (t) => {
  const base = comum.temporaria('sworn-teste-');
  const proj = comum.temporaria('sworn-proj-');
  const PROCESSOS = 4;
  const VEZES = 40;
  const fonte = path.join(__dirname, '..', 'scripts', 'lib', 'estado.js');
  // o prazo sai do proprio estado.js: se ele mudar, a medida do teste acompanha
  const PRAZO = Number((/const PRAZO_TRAVA_MS = (\d+);/.exec(fs.readFileSync(fonte, 'utf8')) || [])[1]);
  assert.ok(PRAZO > 0, 'o prazo da trava se le do estado.js');
  try {
    fs.mkdirSync(path.join(proj, '.claude', 'sworn'), { recursive: true });
    const { spawn } = require('node:child_process');
    const um = () => new Promise((resolve, reject) => {
      const p = spawn(process.execPath, ['-e',
        'const e = require(process.argv[1]); let ok = 0; let lentas = 0; for (let i = 0; i < ' + VEZES + '; i++) { const t0 = Date.now(); if (e.descarregar(process.argv[2], { a: 1, b: 2 })) ok++; if (Date.now() - t0 >= ' + PRAZO + ') lentas++; } process.stdout.write(ok + " " + lentas);',
        fonte, proj],
      { env: Object.assign({}, process.env, { SWORN_TMP: base }), windowsHide: true });
      let saida = '';
      p.stdout.on('data', (d) => { saida += d; });
      p.on('error', reject);
      p.on('close', (codigo) => resolve({ codigo, saida }));
    });
    const feitos = await Promise.all(Array.from({ length: PROCESSOS }, um));
    let lentas = 0;
    for (const f of feitos) {
      const m = /^(\d+) (\d+)$/.exec(f.saida);
      assert.ok(f.codigo === 0 && m && Number(m[1]) === VEZES, 'cada processo devolve ok nas ' + VEZES + ': ' + JSON.stringify(f));
      lentas += Number(m[2]);
    }
    const dados = JSON.parse(fs.readFileSync(path.join(proj, '.claude', 'sworn', 'contadores.json'), 'utf8'));
    if (lentas === 0) {
      assert.deepStrictEqual(dados, { a: PROCESSOS * VEZES, b: 2 * PROCESSOS * VEZES });
    } else {
      // chamada que esperou o prazo inteiro pode ter gravado sem a trava: a soma nunca passa do total, e b segue o dobro de a
      t.diagnostic(lentas + ' descarga(s) passaram do prazo de ' + PRAZO + ' ms (maquina carregada): soma ' + dados.a + ' de ' + (PROCESSOS * VEZES));
      assert.ok(Number.isInteger(dados.a) && dados.a > 0 && dados.a <= PROCESSOS * VEZES, 'a soma fica entre 1 e o total: ' + JSON.stringify(dados));
      assert.deepStrictEqual(Object.keys(dados).sort(), ['a', 'b']);
      assert.strictEqual(dados.b, 2 * dados.a);
    }
    // a trava nao fica no projeto nem sobra na pasta dos portoes
    assert.deepStrictEqual(fs.readdirSync(path.join(proj, '.claude', 'sworn')).sort(), ['contadores.json']);
    const sobras = fs.existsSync(path.join(base, 'sworn')) ? fs.readdirSync(path.join(base, 'sworn')).filter((n) => /trava/.test(n)) : [];
    assert.deepStrictEqual(sobras, []);
  } finally {
    fs.rmSync(proj, { recursive: true, force: true });
    fs.rmSync(base, { recursive: true, force: true });
  }
});

// o arquivo que existe e outro programa segura nao e sessao vazia: gravar por cima apagaria o estado inteiro
test('estado: alterar nao grava por cima da sessao que o disco nao deixa ler', () => {
  comTmp((estado) => {
    estado.gravar('presa', { a: 1 });
    const alvo = estado.caminhoSessao('presa');
    const real = fs.readFileSync;
    // o fecho le e grava por conta propria, sem o alterar
    const lerEGravar = () => estado.gravar('presa', Object.assign(estado.ler('presa'), { b: 2 }));
    const alterar = () => estado.alterar('presa', (s) => { s.b = 2; return s; });
    for (const [codigo, mexer] of [['EBUSY', alterar], ['EIO', alterar], ['UNKNOWN', alterar], ['EBUSY', lerEGravar]]) {
      fs.readFileSync = function (p) {
        if (p === alvo) throw Object.assign(new Error('preso'), { code: codigo });
        return real.apply(fs, arguments);
      };
      try { mexer(); } finally { fs.readFileSync = real; }
      assert.deepStrictEqual(estado.ler('presa'), { a: 1 }, codigo);
    }
    lerEGravar();
    assert.deepStrictEqual(estado.ler('presa'), { a: 1, b: 2 }, 'lida de novo, volta a gravar');
  });
});
