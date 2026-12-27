'use strict';
// C2 (R-EGM): a conferência mecânica do plano antes de codar. Cada defeito semeado tem o seu achado exato;
// o plano limpo não tem nenhum, e o relatório conta o que conferiu.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const comum = require('./lib/comum.js');

const RAIZ = path.join(__dirname, '..');
const lib = require('../scripts/lib/plano-conferir.js');

function projeto(fn) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-plano-'));
  try {
    fs.mkdirSync(path.join(raiz, 'src'));
    fs.writeFileSync(path.join(raiz, 'src', 'vendas.js'), 'function totalComDesconto(itens) {}\nmodule.exports = {};\n');
    fs.writeFileSync(path.join(raiz, 'package.json'), JSON.stringify({ scripts: { test: 'node --test' } }));
    fs.mkdirSync(path.join(raiz, 'scripts'));
    fs.writeFileSync(path.join(raiz, 'scripts', 'gerar.js'), '');
    fn(raiz);
  } finally {
    fs.rmSync(raiz, { recursive: true, force: true });
  }
}

// o git do teste, com autor fixo e prazo: a falha do git aparece aqui, com o comando, e nao depois como achado do plano
function gitEm(raiz) {
  return function (args) {
    const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t'].concat(args), { cwd: raiz, encoding: 'utf8', timeout: 60000 });
    assert.strictEqual(r.status, 0, 'git ' + args.join(' ') + ': ' + r.stderr);
    return r;
  };
}

const tipos = function (r) { return r.achados.map(function (a) { return a.tipo + ':' + a.valor; }).sort(); };

test('C2: o plano limpo nao tem achado, e o relatorio conta o que conferiu', () => {
  projeto((raiz) => {
    const plano = [
      '# Plano',
      '',
      '- [ ] Mudar `src/vendas.js` -> `totalComDesconto`: o desconto em porcentagem. Prova: `npm test` (R1)',
      '- [ ] Criar `src/recibo.js` (novo), com o formato em reais. Prova: `node --test` (R2)',
      '- [x] Rodar `node scripts/gerar.js` antes (feito)',
      '',
      '- **R1:** o desconto sai em porcentagem.',
      'R2. O recibo sai em reais.',
      ''
    ].join('\n');
    const r = lib.conferir(plano, raiz);
    assert.deepStrictEqual(r.achados, [], JSON.stringify(r.achados));
    // citados: src/vendas.js, totalComDesconto, src/recibo.js, node scripts/gerar.js, npm test, node --test
    assert.ok(r.citados >= 4 && r.conferidos === r.citados, JSON.stringify(r));
  });
});

test('C2: cada defeito semeado vira o seu achado, com a linha', () => {
  projeto((raiz) => {
    const plano = [
      '# Plano',
      '- [ ] Mudar `src/vemdas.js` para somar o frete. Prova: `npm test` (R1)',
      '- [ ] Em `src/vendas.js` -> `totalSemDesconto`, tirar o desconto. Prova: `npm test` (R1)',
      '- [ ] Rodar `node scripts/apagar.js`. Prova: `npm run verificar` (R1)',
      '- [ ] Ajustar o README sem dizer como provar',
      '',
      'R1: o frete entra no total.',
      ''
    ].join('\n');
    const r = lib.conferir(plano, raiz);
    assert.deepStrictEqual(tipos(r), [
      'caixa-sem-prova:- [ ] Ajustar o README sem dizer como provar',
      'caminho-inexistente:src/vemdas.js',
      'comando-sem-script:node scripts/apagar.js',
      'comando-sem-script:npm run verificar',
      'passo-sem-requisito:- [ ] Ajustar o README sem dizer como provar',
      'simbolo-ausente:totalSemDesconto'
    ].sort(), JSON.stringify(r.achados));
    const linha = function (tipo) { return r.achados.filter(function (a) { return a.tipo === tipo; })[0].linha; };
    assert.strictEqual(linha('caminho-inexistente'), 2);
    assert.strictEqual(linha('simbolo-ausente'), 3);
    assert.strictEqual(linha('caixa-sem-prova'), 5);
    assert.ok(r.conferidos < r.citados, 'o que faltou nao conta como conferido');
  });
});

test('C2: o caminho marcado criar nao e achado; o que nao e caminho fica fora; o bloco de codigo tambem', () => {
  projeto((raiz) => {
    const plano = [
      '- [ ] Novo arquivo `src/frete.js`, criado do zero. Prova: `npm test` (R1)',
      'R1 - o frete tem arquivo proprio.',
      'A palavra `pronto` e a flag `--seco` nao sao caminhos; nem `https://exemplo.com/a.js`, nem `scripts/**`.',
      '```js',
      'require(\'./src/nao-existe.js\'); // `src/nao-existe.js` dentro do bloco',
      '```',
      'Caminho absoluto `C:/x/y.js` e de variavel `<pasta>/x.js` ficam de fora.',
      ''
    ].join('\n');
    const r = lib.conferir(plano, raiz);
    assert.deepStrictEqual(r.achados, [], JSON.stringify(r.achados));
  });
});

test('P6 item 3 (s378): o comando node de um teste que a linha diz que sera criado nao e achado; sem criar, e o npm, seguem', () => {
  projeto((raiz) => {
    const plano = [
      '- [ ] Teste vermelho antes, a criar. Prova: `node --test test/frete.test.js` (R1)',
      '- [ ] Rodar o gerador. Prova: `node scripts/gerar.js` (R1)',
      '- [ ] Rodar o teste do recibo. Prova: `node --test test/recibo.test.js` (R1)',
      '- [ ] Script do npm, a criar. Prova: `npm run verificar` (R1)',
      // o "new" dentro das crases nao diz que o script sera criado: so o texto fora delas diz
      '- [ ] Rodar o executor. Prova: `node scripts/new-runner.js` (R1)',
      'R1: o frete tem teste.',
      ''
    ].join('\n');
    const r = lib.conferir(plano, raiz);
    assert.deepStrictEqual(tipos(r), [
      'comando-sem-script:node --test test/recibo.test.js',
      'comando-sem-script:node scripts/new-runner.js',
      'comando-sem-script:npm run verificar'
    ], JSON.stringify(r.achados));
    // o comando do teste a criar conta como conferido, como o caminho a criar
    assert.strictEqual(r.conferidos, r.citados - 3, JSON.stringify(r));
  });
});

test('C2: o que os planos reais citam sem ser caminho do repositorio nao vira achado', () => {
  projeto((raiz) => {
    fs.mkdirSync(path.join(raiz, 'docs', 'tarefas', 'T3', 'saida'), { recursive: true });
    fs.writeFileSync(path.join(raiz, 'docs', 'tarefas', 'T3', 'saida', 'util.js'), '');
    // o plano irmao mora na pasta do plano, nao na raiz: so a pasta do plano o acha
    fs.mkdirSync(path.join(raiz, 'planos'));
    fs.writeFileSync(path.join(raiz, 'planos', 'plano-antigo.md'), '');
    const arquivos = ['src/vendas.js', 'docs/tarefas/T3/saida/util.js', 'scripts/gerar.js'];
    const plano = [
      'O modelo `x-ai/grok-4.7` e o `openai/gpt-6-luna` sao ids, nao caminhos.',
      'As APIs `os.remove` e `fs.unlink` nao sao arquivos.',
      'O nome curto `vendas.js` e o caminho da fixture `saida/util.js` estao no repositorio.',
      'O plano irmao `plano-antigo.md` mora na pasta do plano.',
      'Os comandos `npm run <x>` e `node --test test/*.test.js` levam marcador e curinga.',
      ''
    ].join('\n');
    const r = lib.conferir(plano, raiz, { arquivos: arquivos, pasta: path.join(raiz, 'planos') });
    assert.deepStrictEqual(r.achados, [], JSON.stringify(r.achados));
    // a palavra entre crases depois do caminho, sem separador, nao e simbolo dele
    const solta = lib.conferir('Mudar `src/vendas.js` e depois dizer `pronto`.\n', raiz, { arquivos: arquivos });
    assert.deepStrictEqual(solta.achados, [], JSON.stringify(solta.achados));
    // o erro de digitacao na pasta de cima segue achado, porque a extensao diz que e arquivo
    const typo = lib.conferir('Mudar `scirpts/gerar.js`.\n', raiz, { arquivos: arquivos, pasta: raiz });
    assert.deepStrictEqual(tipos(typo), ['caminho-inexistente:scirpts/gerar.js']);
    // e o nome curto que nao existe em lugar nenhum tambem
    const curto = lib.conferir('Ver `sumiu.js`.\n', raiz, { arquivos: arquivos, pasta: raiz });
    assert.deepStrictEqual(tipos(curto), ['caminho-inexistente:sumiu.js']);
    // o simbolo do nome curto se confere no arquivo que o nome curto achou
    const sim = lib.conferir('Em `vendas.js` -> `totalComDesconto` e `vendas.js` -> `naoTem`.\n', raiz,
      { arquivos: arquivos, pasta: raiz });
    assert.deepStrictEqual(tipos(sim), ['simbolo-ausente:naoTem'], JSON.stringify(sim.achados));
  });
});

test('C2: o simbolo de um caminho que existe e nao se le (pasta) e achado; ".." e a cerca de til ficam de fora', () => {
  projeto((raiz) => {
    // a pasta existe, mas o simbolo nao se confere nela: nao passa calado como conferido
    const pasta = lib.conferir('Em `src/` -> `totalComDesconto`.\n', raiz);
    assert.deepStrictEqual(tipos(pasta), ['simbolo-ausente:totalComDesconto'], JSON.stringify(pasta.achados));
    assert.match(pasta.achados[0].motivo, /nao consegui ler src\//);
    // o caminho que sobe para fora da raiz nao e lido, e a cerca de til e bloco de codigo como a de crase
    fs.writeFileSync(path.join(path.dirname(raiz), 'fora-' + path.basename(raiz) + '.json'), 'CHAVE');
    try {
      const plano = ['Ver `../fora-' + path.basename(raiz) + '.json` -> `CHAVE`.', '~~~', '`src/nao-existe.js`', '~~~', ''];
      const r = lib.conferir(plano.join('\n'), raiz);
      assert.deepStrictEqual(r.achados, [], JSON.stringify(r.achados));
      assert.strictEqual(r.citados, 0, 'nada fora da raiz nem dentro da cerca e citado');
    } finally {
      fs.rmSync(path.join(path.dirname(raiz), 'fora-' + path.basename(raiz) + '.json'), { force: true });
    }
  });
});

test('C2: o package.json que falta ou nao se le diz isso, nao "nao tem o script"; a cerca fecha so com a sua', () => {
  projeto((raiz) => {
    const motivo = function (r) { return r.achados.map(function (a) { return a.motivo; }).join(' | '); };
    fs.rmSync(path.join(raiz, 'package.json'));
    assert.match(motivo(lib.conferir('Rodar `npm test`.\n', raiz)), /nao ha package\.json na pasta/);
    fs.writeFileSync(path.join(raiz, 'package.json'), '{ quebrado');
    assert.match(motivo(lib.conferir('Rodar `npm test`.\n', raiz)), /o package\.json nao e JSON valido/);
    fs.rmSync(path.join(raiz, 'package.json'));
    fs.mkdirSync(path.join(raiz, 'package.json'));
    assert.match(motivo(lib.conferir('Rodar `npm test`.\n', raiz)), /nao consegui ler o package\.json/);
    // a caixa de exemplo dentro do bloco de codigo nao e passo; o ~~~ dentro de um bloco de crase nao o fecha
    const plano = ['```md', '- [ ] passo de exemplo, sem prova', '~~~', '`src/nao-existe.js`', '```', ''].join('\n');
    const r = lib.conferir(plano, raiz);
    assert.deepStrictEqual(r.achados, [], JSON.stringify(r.achados));
    // a cerca de 4 crases mostra um bloco de 3 dentro dela; o ``` com texto depois tambem nao a fecha
    const quatro = ['````md', '```', '`docs/nao-existe.md`', '```js', '````', 'Fora: `src/fora.js`.', ''].join('\n');
    assert.deepStrictEqual(lib.conferir(quatro, raiz).achados.map(function (a) { return a.valor + '@' + a.linha; }),
      ['src/fora.js@6'], 'so a citacao depois do bloco conta');
    const comTexto = ['```', '```js', '`docs/nao-existe.md`', '```', 'Fora: `src/fora.js`.', ''].join('\n');
    assert.deepStrictEqual(lib.conferir(comTexto, raiz).achados.map(function (a) { return a.valor + '@' + a.linha; }),
      ['src/fora.js@5'], 'o ```js no meio do bloco nao o fecha');
    // ```a` b e codigo em linha, nao abre bloco: a citacao da linha seguinte conta
    const emLinha = lib.conferir(['```a` b', 'Fora: `src/fora.js`.', ''].join('\n'), raiz);
    assert.deepStrictEqual(emLinha.achados.map(function (a) { return a.valor; }), ['src/fora.js']);
  });
});

test('C2: a prova da caixa pode vir na linha de continuacao; a caixa feita nao cobra prova', () => {
  projeto((raiz) => {
    const plano = [
      '- [ ] Mudar `src/vendas.js` para o desconto novo,',
      '  com prova pelo `npm test` depois da edicao, para o R1',
      '- [x] Caixa ja feita, sem prova escrita',
      '- [ ] Outra sem prova',
      '  e sem comando na continuacao (R1)',
      '',
      '## R1: o desconto novo vale',
      ''
    ].join('\n');
    const r = lib.conferir(plano, raiz);
    assert.deepStrictEqual(tipos(r), ['caixa-sem-prova:- [ ] Outra sem prova'], JSON.stringify(r.achados));
  });
});

test('C2: o comando revisar-plano.js imprime o relatorio e sai com 1 quando ha achado', () => {
  projeto((raiz) => {
    const plano = path.join(raiz, 'plano.md');
    const cli = (args) => comum.nodeSync(process.execPath, [path.join(RAIZ, 'scripts', 'revisar-plano.js')].concat(args),
      { cwd: raiz, encoding: 'utf8', timeout: 60000 });
    fs.writeFileSync(plano, '- [ ] Mudar `src/vendas.js`. Prova: `npm test` (R1)\nR1: o desconto vale.\n');
    const limpo = cli([plano]);
    assert.strictEqual(limpo.status, 0, limpo.stdout + limpo.stderr);
    assert.match(limpo.stdout, /nenhum achado/);
    fs.writeFileSync(plano, '- [ ] Mudar `src/nao.js`. Prova: `npm test` (R1)\nR1: o desconto vale.\n');
    const sujo = cli([plano]);
    assert.strictEqual(sujo.status, 1, sujo.stdout);
    assert.match(sujo.stdout, /caminho-inexistente/);
    assert.match(sujo.stdout, /linha 1/);
    const json = cli([plano, '--json']);
    assert.strictEqual(JSON.parse(json.stdout).achados[0].valor, 'src/nao.js');
    const semArg = cli([]);
    assert.strictEqual(semArg.status, 2);
    assert.match(semArg.stderr, /^uso: node revisar-plano\.js <plano\.md> \[--json\]/);
    const naoExiste = cli([path.join(raiz, 'nao.md')]);
    assert.strictEqual(naoExiste.status, 2);
    assert.match(naoExiste.stderr, /nao consegui ler o plano .*: o arquivo nao existe/);
    // fora de um repositorio git, a lista do git falta: o comando avisa, em vez de seguir calado
    assert.match(sujo.stderr, /sem a lista do git/);
    assert.match(sujo.stdout, /corrija o plano e rode de novo/);
  });
});

test('C2: num repositorio git, o nome curto com acento se acha pela lista do git', () => {
  projeto((raiz) => {
    const git = gitEm(raiz);
    git(['init', '-q']);
    fs.mkdirSync(path.join(raiz, 'docs', 'fluxo'), { recursive: true });
    fs.writeFileSync(path.join(raiz, 'docs', 'fluxo', 'ação.md'), '');
    git(['add', '.']);
    // o plano irmao fica fora da lista do git (sem add): so a pasta do plano o acha
    fs.writeFileSync(path.join(raiz, 'docs', 'irmao.md'), '');
    fs.writeFileSync(path.join(raiz, 'docs', 'plano.md'),
      '- [ ] Revisar `ação.md` e o `irmao.md`. Prova: `npm test` (R1)\nR1: a acao esta revisada.\n');
    const r = comum.nodeSync(process.execPath, [path.join(RAIZ, 'scripts', 'revisar-plano.js'), 'docs/plano.md', '--json'],
      { cwd: raiz, encoding: 'utf8', timeout: 60000 });
    assert.strictEqual(r.status, 0, r.stdout + r.stderr);
    const j = JSON.parse(r.stdout);
    assert.deepStrictEqual([j.citados, j.conferidos, j.achados.length], [3, 3, 0], r.stdout);
    assert.doesNotMatch(r.stderr, /sem a lista do git/);
  });
});

// H9-13 (D881): os requisitos numerados sao obrigatorios no plano com passos
test('H9-13: R sem passo, passo sem R, R inexistente e plano sem R viram achado, com a linha', () => {
  projeto((raiz) => {
    const plano = [
      '# Plano',
      '- **R1:** o desconto sai em porcentagem.',
      '- R2: o recibo sai em reais.',
      '### R3. O frete entra no total.',
      '',
      '- [ ] Mudar `src/vendas.js`. Prova: `npm test` (R1)',
      '- [ ] Ajustar o recibo. Prova: `npm test`',
      '- [x] Passo feito que cita o R2',
      '- [ ] Passo que cita o R9. Prova: `npm test`',
      '```md',
      '- [ ] exemplo no bloco, sem R. Prova: `npm test`',
      'R4: definicao no bloco nao vale',
      '```',
      ''
    ].join('\n');
    const r = lib.conferir(plano, raiz);
    const req = r.achados.filter(function (a) { return /requisit/.test(a.tipo); })
      .map(function (a) { return a.tipo + ':' + a.valor + '@' + a.linha; });
    assert.deepStrictEqual(req, ['requisito-sem-passo:R3@4', 'passo-sem-requisito:- [ ] Ajustar o recibo. Prova: `npm test`@7', 'requisito-inexistente:R9@9'],
      JSON.stringify(r.achados));
    // o R2, citado so pela caixa feita, tem passo e nao sai como sem passo (fora da lista acima); e o bloco de codigo
    // nao gera achado de outro tipo
    assert.deepStrictEqual(r.achados.filter(function (a) { return !/requisit/.test(a.tipo); }), [], JSON.stringify(r.achados));
    // o plano com caixas e sem R nenhum
    const sem = lib.conferir('# Plano\n\n- [ ] Mudar `src/vendas.js`. Prova: `npm test`\n- [x] Outro\n', raiz);
    assert.deepStrictEqual(tipos(sem), ['plano-sem-requisitos:R<n>'], JSON.stringify(sem.achados));
    assert.strictEqual(sem.achados[0].linha, 3, 'o achado aponta a primeira caixa');
    // texto sem caixa e sem R nao e plano de passos: nada a cobrar
    assert.deepStrictEqual(lib.conferir('Notas soltas sobre `src/vendas.js`.\n', raiz).achados, []);
    // "R2D2" e "PR12" nao citam requisito
    const falso = lib.requisitos('R1: vale\n- [ ] o R2D2 e o PR12 (R1)\n');
    assert.deepStrictEqual(falso.caixas[0].refs, ['1']);
    assert.deepStrictEqual(Object.keys(falso.definidos), ['1']);
    // o R<n> dentro de crase e caminho ou comando, nao citacao
    assert.deepStrictEqual(lib.requisitos('R1: vale\n- [ ] R1: edite `docs/R2.md` `npm test`\n').caixas[0].refs, ['1']);
    // "R2.0 ..." e "R2-D2 ..." nao definem o R2; "R3 - ..." e "R4. ..." (com espaco) definem
    assert.deepStrictEqual(Object.keys(lib.requisitos('R2.0 do modulo sai em maio\nR2-D2 e um robo\nR3 - vale\nR4. vale\n').definidos), ['3', '4']);
    // a citacao segue a mesma regra: "R2.0" e "R2-D2" nao citam o R2; "R1." e "R3," no fim da frase citam
    assert.deepStrictEqual(lib.requisitos('R1: vale\n- [ ] subir para R2.0 e o R2-D2, cumpre R1. e R3, `npm test`\n').caixas[0].refs, ['1', '3']);
    // a faixa "R4-R6" cita as duas pontas (o intervalo nao se expande)
    assert.deepStrictEqual(lib.requisitos('R1: vale\n- [ ] cobre R4-R6 `npm test`\n').caixas[0].refs, ['4', '6']);
    // a definicao em lista numerada ou em citacao tambem vale
    assert.deepStrictEqual(lib.requisitos('1. R1: o login expira\n2) **R2:** o recibo\n> R3: citado\n').definidos, { 1: 1, 2: 2, 3: 3 });
    // R01 e R1 sao o mesmo requisito, na definicao e na citacao
    const zero = lib.requisitos('R01: o login expira\n- [ ] cumpre R1 `npm test`\n- [ ] cumpre R001 `npm test`\n');
    assert.deepStrictEqual(zero.definidos, { 1: 1 });
    assert.deepStrictEqual(zero.caixas.map((c) => c.refs), [['1'], ['1']]);
    // a segunda definicao do mesmo numero vira achado, com a linha da primeira no motivo
    const dup = lib.conferir('# Plano\nR1: o login expira\nR1: exportar CSV\n\n- [ ] Mudar `src/vendas.js`. Prova: `npm test` (R1)\n', raiz);
    const achDup = dup.achados.filter((a) => a.tipo === 'requisito-duplicado');
    assert.deepStrictEqual(achDup.map((a) => a.valor + '@' + a.linha), ['R1@3'], JSON.stringify(dup.achados));
    assert.match(achDup[0].motivo, /definido na linha 2/);
  });
});

// R3 (D939, do reversa e do superpowers): as conferencias entre passos e requisitos
test('R3: requisitos que dependem um do outro em ciclo, e a dependencia de requisito que nao existe, viram achado', () => {
  projeto((raiz) => {
    const plano = [
      '# Plano',
      'R1: o desconto sai em porcentagem, depois de R3.',
      'R2: o recibo sai em reais (depende de R1 e R9).',
      'R3: o frete entra no total; depende de r2.',
      'R4: o cupom vale uma vez, após R4.',
      'R5: o login expira em 30 min.',
      '',
      '- [ ] Mudar `src/vendas.js`. Prova: `npm test` (R1, R2, R3, R4, R5)',
      ''
    ].join('\n');
    const r = lib.conferir(plano, raiz);
    assert.deepStrictEqual(r.achados.map((a) => a.tipo + ':' + a.valor + '@' + a.linha),
      ['dependencia-em-ciclo:R1 -> R3 -> R2 -> R1@2', 'dependencia-inexistente:R9@3', 'dependencia-em-ciclo:R4 -> R4@5'],
      JSON.stringify(r.achados));
    assert.deepStrictEqual(lib.requisitos(plano).dependencias, { 1: ['3'], 2: ['1', '9'], 3: ['2'], 4: ['4'] });
    // o ciclo achado no meio da busca comeca pelo menor numero dele, na linha dele
    const meio = lib.conferir('R1: vale, depende de R5\nR3: vale, depende de R5\nR5: vale, depende de R3\n- [ ] `npm test` (R1, R3, R5)\n', raiz);
    assert.deepStrictEqual(meio.achados.map((a) => a.tipo + ':' + a.valor + '@' + a.linha), ['dependencia-em-ciclo:R3 -> R5 -> R3@2'],
      JSON.stringify(meio.achados));
    // o ramo que ja terminou (R2, sem dependencia) nao entra no caminho do ciclo
    const ramo = lib.conferir('R1: vale, depende de R2 e R3\nR2: vale\nR3: vale, depende de R1\n- [ ] `npm test` (R1, R2, R3)\n', raiz);
    assert.deepStrictEqual(ramo.achados.map((a) => a.tipo + ':' + a.valor), ['dependencia-em-ciclo:R1 -> R3 -> R1'],
      JSON.stringify(ramo.achados));
    // a preposicao no plural ("dos", "das") tambem diz a dependencia
    assert.deepStrictEqual(lib.requisitos('R1: x depende dos R2 e R3\nR2: y depende do R1\nR3: z, depois das R1\n').dependencias,
      { 1: ['2', '3'], 2: ['1'], 3: ['1'] });
    // sem ciclo: a cadeia R1 <- R2 <- R3 passa calada
    const ok = lib.conferir('R1: vale\nR2: vale, depende de R1\nR3: vale, depois de R2\n- [ ] `npm test` (R1, R2, R3)\n', raiz);
    assert.deepStrictEqual(ok.achados, [], JSON.stringify(ok.achados));
    // a dependencia dentro de crase, e a do bloco de codigo, nao contam
    const crase = lib.requisitos('R1: vale, ver `depende de R2`\n```\nR2: depende de R1\n```\n');
    assert.deepStrictEqual(crase.dependencias, {});
    // a cadeia longa (5000 requisitos, o ultimo de volta ao primeiro) da o ciclo, sem estourar a pilha
    const N = 5000;
    const longa = Array.from({ length: N }, (_, i) => 'R' + (i + 1) + ': x, depende de R' + (i + 2 > N ? 1 : i + 2));
    longa.push('- [ ] `npm test` (' + Array.from({ length: N }, (_, i) => 'R' + (i + 1)).join(', ') + ')');
    const achLonga = lib.conferir(longa.join('\n'), raiz).achados;
    assert.deepStrictEqual(achLonga.map((a) => a.tipo + '@' + a.linha), ['dependencia-em-ciclo@1']);
    assert.ok(achLonga[0].valor.startsWith('R1 -> R2 -> R3 ') && achLonga[0].valor.endsWith(' -> R5000 -> R1'), achLonga[0].valor.slice(0, 80));
  });
});

test('R3: o numero de requisito novo abaixo do maior da versao anterior e reciclado', () => {
  projeto((raiz) => {
    const anterior = 'R1: vale\nR2: vale\nR4: vale\n- [ ] `npm test` (R1, R2, R4)\n';
    const atual = 'R1: vale\nR3: o recibo novo\nR4: vale\nR5: o frete\n- [ ] `npm test` (R1, R3, R4, R5)\n';
    const r = lib.conferir(atual, raiz, { anterior: anterior });
    assert.deepStrictEqual(r.achados.map((a) => a.tipo + ':' + a.valor + '@' + a.linha), ['requisito-reciclado:R3@2'],
      JSON.stringify(r.achados));
    assert.match(r.achados[0].motivo, /R6/);
    // dois reciclados ganham dois numeros livres diferentes: seguir a dica nao cria um duplicado
    const dois = lib.conferir('R1: vale\nR2: a\nR3: b\nR5: vale\n- [ ] `npm test` (R1, R2, R3, R5)\n', raiz,
      { anterior: 'R1: vale\nR4: vale\nR5: vale\n- [ ] `npm test` (R1, R4, R5)\n' });
    assert.deepStrictEqual(dois.achados.map((a) => a.valor + ':' + (a.motivo.match(/numero livre (R\d+)/) || [])[1]), ['R2:R6', 'R3:R7'],
      JSON.stringify(dois.achados));
    // sem a versao anterior, nada a comparar
    assert.deepStrictEqual(lib.conferir(atual, raiz).achados, []);
  });
});

test('R3: passos em paralelo que citam o mesmo arquivo, e o passo que cita arquivos demais, viram achado', () => {
  projeto((raiz) => {
    const plano = [
      'R1: vale',
      '- [ ] [//] Mudar `src/vendas.js`. Prova: `npm test` (R1)',
      '- [ ] (paralelo) Mudar o recibo. Prova: `npm test` (R1)',
      '  em `src/vendas.js` tambem',
      '- [ ] Passo em sequencia que cita `src/vendas.js`. Prova: `npm test` (R1)',
      '- [ ] [//] Depois da sequencia, outro grupo com `src/vendas.js`. Prova: `npm test` (R1)',
      '- [x] [//] Feito, com `src/vendas.js`. Prova: `npm test` (R1)',
      '- [ ] Grande, novos: `src/a.js` `src/b.js` `src/c.js` `src/d.js` `src/e.js` (R1)',
      '  `src/f.js` `src/g.js` `src/h.js` `src/i.js`, novos. Prova: `npm test`',
      ''
    ].join('\n');
    const r = lib.conferir(plano, raiz);
    assert.deepStrictEqual(r.achados.map((a) => a.tipo + ':' + a.valor + '@' + a.linha),
      ['paralelo-arquivo-comum:src/vendas.js@3', 'passo-grande:9 arquivos@8'], JSON.stringify(r.achados));
    assert.match(r.achados[0].motivo, /linha 2/);
    assert.match(r.achados[1].motivo, /de ate 8 arquivos/);
    // o subpasso em paralelo entre dois irmaos em paralelo nao apaga o grupo de fora
    const meio = lib.conferir('R1: vale\n- [ ] [//] a `src/vendas.js` `npm test` (R1)\n  - [ ] [//] sub `npm test` (R1)\n' +
      '- [ ] [//] b `src/vendas.js` `npm test` (R1)\n', raiz);
    assert.deepStrictEqual(meio.achados.map((a) => a.tipo + '@' + a.linha), ['paralelo-arquivo-comum@4'], JSON.stringify(meio.achados));
    // o titulo entre dois passos em paralelo fecha o grupo; o passo grande ja feito nao e cobrado
    const fases = lib.conferir('R1: vale\n- [ ] [//] `src/vendas.js` `npm test` (R1)\n## Fase 2\n- [ ] [//] `src/vendas.js` `npm test` (R1)\n' +
      '- [x] feito: `src/a.js` `src/b.js` `src/c.js` `src/d.js` `src/e.js` `src/f.js` `src/g.js` `src/h.js` `src/i.js`, novos (R1)\n', raiz);
    assert.deepStrictEqual(fases.achados, [], JSON.stringify(fases.achados));
    // o subpasso em paralelo e de dentro do pai, nao vizinho dele: so os irmaos de recuo igual se comparam
    const aninhado = lib.conferir('R1: vale\n- [ ] [//] `src/vendas.js` `npm test` (R1)\n' +
      '  - [ ] (em paralelo) `src/vendas.js` `npm test` (R1)\n  - [ ] (parallel) `src/vendas.js` `npm test` (R1)\n', raiz);
    assert.deepStrictEqual(aninhado.achados.map((a) => a.tipo + '@' + a.linha), ['paralelo-arquivo-comum@4'],
      JSON.stringify(aninhado.achados));
    // oito arquivos ainda cabem
    const oito = lib.conferir('R1: vale\n- [ ] `src/a.js` `src/b.js` `src/c.js` `src/d.js` `src/e.js` `src/f.js` `src/g.js` `src/h.js`, novos `npm test` (R1)\n', raiz);
    assert.deepStrictEqual(oito.achados, [], JSON.stringify(oito.achados));
  });
});

test('R3: o revisar-plano.js compara os requisitos com os do plano no HEAD', () => {
  projeto((raiz) => {
    const git = gitEm(raiz);
    git(['init', '-q']);
    fs.mkdirSync(path.join(raiz, 'docs'));
    const plano = path.join(raiz, 'docs', 'plano.md');
    fs.writeFileSync(plano, 'R1: vale\nR2: vale\nR4: vale\n- [ ] `npm test` (R1, R2, R4)\n');
    git(['add', '.']);
    git(['commit', '-q', '-m', 'plano']);
    fs.writeFileSync(plano, 'R1: vale\nR3: o recibo novo\nR4: vale\n- [ ] `npm test` (R1, R3, R4)\n');
    const cli = (cwd, arq) => comum.nodeSync(process.execPath, [path.join(RAIZ, 'scripts', 'revisar-plano.js'), arq, '--json'],
      { cwd: cwd, encoding: 'utf8', timeout: 60000 });
    const r = cli(raiz, 'docs/plano.md');
    assert.strictEqual(r.status, 1, r.stdout + r.stderr);
    assert.deepStrictEqual(JSON.parse(r.stdout).achados.map((a) => a.tipo + ':' + a.valor), ['requisito-reciclado:R3'], r.stdout);
    // rodando de dentro da pasta do plano, o caminho relativo e o mesmo arquivo no HEAD
    const dentro = cli(path.join(raiz, 'docs'), 'plano.md');
    assert.strictEqual(dentro.status, 1, dentro.stdout + dentro.stderr);
    assert.deepStrictEqual(JSON.parse(dentro.stdout).achados.map((a) => a.tipo).filter((t) => /requisito/.test(t)),
      ['requisito-reciclado'], dentro.stdout);
    // o plano acima da pasta atual, ainda no repositorio: o "../" acha a versao do HEAD
    fs.writeFileSync(path.join(raiz, 'topo.md'), 'R1: vale\nR2: vale\nR4: vale\n- [ ] `npm test` (R1, R2, R4)\n');
    git(['add', 'topo.md']);
    git(['commit', '-q', '-m', 'topo']);
    fs.writeFileSync(path.join(raiz, 'topo.md'), 'R1: vale\nR3: o recibo novo\nR4: vale\n- [ ] `npm test` (R1, R3, R4)\n');
    const acima = cli(path.join(raiz, 'docs'), '../topo.md');
    assert.strictEqual(acima.status, 1, acima.stdout + acima.stderr);
    assert.deepStrictEqual(JSON.parse(acima.stdout).achados.map((a) => a.tipo).filter((t) => /requisito/.test(t)),
      ['requisito-reciclado'], acima.stdout + acima.stderr);
    // o plano novo, fora do HEAD, nao tem versao anterior: nada a comparar
    fs.writeFileSync(path.join(raiz, 'docs', 'novo.md'), 'R1: vale\nR3: vale\n- [ ] `npm test` (R1, R3)\n');
    const novo = cli(raiz, 'docs/novo.md');
    assert.strictEqual(novo.status, 0, novo.stdout + novo.stderr);
  });
});

test('#99: a prova trocada ou tirada de uma caixa aberta aparece; acrescentar, marcar e reescrever o passo nao', () => {
  const trocas = (antes, depois) => lib.provasTrocadas(antes, depois).map((t) => [t.linha, t.antes.join(), t.agora.join()]);
  const plano = '# P\n\n- [ ] Um: `npm test`\n- [ ] Dois\n  prova: `node --test a.test.js`\n- [x] Tres: `npm run x`\n';
  assert.deepStrictEqual(trocas(plano, plano.replace('a.test.js', 'b.test.js')), [[4, 'node --test a.test.js', 'node --test b.test.js']]);
  assert.deepStrictEqual(trocas(plano, plano.replace('- [ ] Um: `npm test`', '- [x] Um: feito')), [], 'o passo mudou de texto: nao casa');
  assert.deepStrictEqual(trocas(plano, plano.replace(': `npm test`', ':')), [[3, 'npm test', '']]);
  assert.deepStrictEqual(trocas(plano, plano.replace('- [ ] Um: `npm test`', '- [x] Um: `git status`')), [[3, 'npm test', 'git status']],
    'fechar a caixa na mesma edicao nao esconde a troca');
  assert.deepStrictEqual(trocas(plano, plano.replace('`npm test`', '`npm test` e `npm run lint`').replace('npm run x', 'npm run y')), []);
  assert.deepStrictEqual(trocas(plano + '- [ ] Um: `npm test`\n', plano.replace('npm test', 'git status')), [], 'passo repetido: ambiguo');
  const cerca = '```\n- [ ] Um: `npm test`\n```\n';
  assert.deepStrictEqual(trocas(cerca, cerca.replace('npm test', 'git status')), [], 'exemplo dentro de cerca');
});

test('#99: o plano de antes vem do harness, do desfazer do Edit ou do ultimo commit; sem nenhum, diz no stderr', () => {
  const dir = comum.pasta('prova-trocada-antes');
  const antes = '- [ ] Um: `npm test`\n';
  const depois = '- [ ] Um: `git status`\n';
  comum.repo(dir, { 'docs/plano.md': antes });
  const alvo = path.join(dir, 'docs', 'plano.md');
  const aviso = (entrada, resposta, arquivo) => lib.avisoDaProvaTrocada({ cwd: dir, tool_input: Object.assign({ file_path: arquivo || alvo }, entrada),
    tool_response: resposta });
  fs.writeFileSync(alvo, depois);
  assert.match(aviso({}, { originalFile: '- [ ] Um: `npm run x`\n' }), /antes `npm run x`/, 'o do harness vale antes do commit');
  assert.match(aviso({}, { originalFile: antes }), /docs\/plano\.md:1 antes `npm test`; agora `git status`/);
  assert.match(aviso({ old_string: 'npm test', new_string: 'git status' }, undefined), /antes `npm test`/);
  assert.match(aviso({ content: depois }, undefined), /antes `npm test`/, 'o Write inteiro compara com o commit');
  assert.strictEqual(aviso({ content: depois }, { type: 'create' }), null);
  const novo = path.join(dir, 'plano-novo.md');
  fs.writeFileSync(novo, depois);
  const escrever = process.stderr.write;
  let erro = '';
  process.stderr.write = function (t) { erro += String(t); return true; };
  try { assert.strictEqual(aviso({ content: depois }, undefined, novo), null); } finally { process.stderr.write = escrever; }
  assert.match(erro, /nao achei o plano de antes/);
});

test('revisao g8: agora traz o que a caixa tem, o corte mostra o fim, o excedente se le e o script absoluto vale', () => {
  const dois = '- [ ] Um: `npm test` e `node test/a.js`\n';
  assert.deepStrictEqual(lib.provasTrocadas(dois, '- [ ] Um: `npm test` e\n').map((t) => t.agora), [['npm test']]);
  const dir = comum.pasta('prova-g8');
  const alvo = path.join(dir, 'docs', 'plano.md');
  const base = 'node test/' + 'x'.repeat(250) + '.js --so=';
  const caixa = (i, v) => '- [ ] Passo ' + i + ': `' + base + v + '`\n';
  const plano = (v) => [1, 2, 3, 4].map((i) => caixa(i, v)).join('');
  fs.mkdirSync(path.dirname(alvo), { recursive: true });
  fs.writeFileSync(alvo, plano('depois'));
  const texto = lib.avisoDaProvaTrocada({ cwd: dir, tool_input: { file_path: alvo }, tool_response: { originalFile: plano('antes') } });
  assert.match(texto, /--so=antes/);
  assert.match(texto, /--so=depois/);
  assert.match(texto, /e mais 1 caixa\(s\) com a prova mudada/);
  // a mudanca no meio de um comando longo aparece nos dois lados
  const meio = (v) => '- [ ] Meio: `node test/' + 'a'.repeat(100) + ' --so=' + v + ' ' + 'b'.repeat(120) + '`\n';
  fs.writeFileSync(alvo, meio('dois'));
  const doMeio = lib.avisoDaProvaTrocada({ cwd: dir, tool_input: { file_path: alvo }, tool_response: { originalFile: meio('tres') } });
  assert.match(doMeio, /antes .*--so=tres.*; agora .*--so=dois/);
  const script = path.join(comum.pasta('prova-g8-fora'), 'x.js').replace(/\\/g, '/');
  fs.writeFileSync(script, '');
  const r = lib.conferir('- [ ] rodar `node ' + script + '`\n', dir, {});
  assert.deepStrictEqual(r.achados.filter((a) => /nao existe/.test(a.motivo)), []);
});

test('#99: a troca no meio do comando longo aparece mesmo com um comando mantido ou novo antes dele', () => {
  const dir = comum.pasta('prova-mantida-antes');
  const alvo = path.join(dir, 'docs', 'plano.md');
  fs.mkdirSync(path.dirname(alvo), { recursive: true });
  const longo = (v) => '`node test/' + 'a'.repeat(100) + ' --so=' + v + ' ' + 'b'.repeat(120) + '`';
  const aviso = (antes, depois) => {
    fs.writeFileSync(alvo, depois);
    return lib.avisoDaProvaTrocada({ cwd: dir, tool_input: { file_path: alvo }, tool_response: { originalFile: antes } });
  };
  const linha = (extra, v) => '- [ ] Um: ' + extra + longo(v) + '\n';
  assert.match(aviso(linha('`npm test` ', 'tres'), linha('`npm test` ', 'dois')), /antes .*--so=tres.*; agora .*--so=dois/);
  assert.match(aviso(linha('', 'tres'), linha('`npm test`', 'dois')), /antes .*--so=tres.*; agora .*--so=dois/);
});
