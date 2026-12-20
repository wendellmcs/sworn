'use strict';
// Pendencia #10 (s372, 0.40.0): caminho.apagarPasta, o apagar de pasta do produto. No Windows (Node 24) o fs.rmSync
// recursivo volta sem erro e deixa a pasta com acento no caminho; o resto sai item por item.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const comum = require('./lib/comum.js');
const caminho = require('../scripts/lib/caminho.js');

/** Arvore com acento no nome, subpasta, arquivo comum e arquivo somente-leitura (como o objeto do .git). */
function arvore(base) {
  const dir = path.join(base, 'histórico ação');
  fs.mkdirSync(path.join(dir, 'sub pasta', 'mais funda'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'nota.md'), 'a\n');
  fs.writeFileSync(path.join(dir, 'sub pasta', 'mais funda', 'ç.txt'), 'b\n');
  const so = path.join(dir, 'sub pasta', 'objeto');
  fs.writeFileSync(so, 'c\n');
  fs.chmodSync(so, 0o444);
  return dir;
}

/** O rmSync do Windows com acento: volta sem erro e sem apagar nada. */
function rmSyncQueNaoApaga(t) { t.mock.method(fs, 'rmSync', function () {}); }

test('#10 apagarPasta: a pasta com acento sai inteira, com subpasta e arquivo somente-leitura', () => {
  const dir = arvore(comum.temporaria('sworn caminho ação-'));
  caminho.apagarPasta(dir);
  assert.strictEqual(fs.existsSync(dir), false, 'a pasta com acento ficou no disco');
});

test('#10 apagarPasta: a pasta que nao existe volta sem erro, como o force do rmSync', () => {
  const dir = path.join(comum.temporaria('sworn caminho vazio-'), 'nunca criada');
  caminho.apagarPasta(dir);
  assert.strictEqual(fs.existsSync(dir), false);
});

test('#10 apagarPasta: caminho vazio ou que nao e texto e recusado antes de tocar o disco', (t) => {
  const rm = t.mock.method(fs, 'rmSync', function () {});
  ['', '   ', undefined, null, 42].forEach(function (ruim) {
    assert.throws(function () { caminho.apagarPasta(ruim); }, TypeError, JSON.stringify(ruim) + ' passou');
  });
  assert.strictEqual(rm.mock.callCount(), 0, 'chamou o rmSync com caminho vazio (o \'\' viraria a pasta atual)');
});

test('#10 apagarPasta: o rmSync que volta sem apagar nada cai no item por item, sem seguir a juncao', (t) => {
  const base = comum.temporaria('sworn caminho juncao-');
  const fora = path.join(base, 'fora');
  fs.mkdirSync(fora);
  const guardado = path.join(fora, 'guardado.txt');
  fs.writeFileSync(guardado, 'nao apague\n');
  const dir = arvore(base);
  fs.symlinkSync(fora, path.join(dir, 'atalho'), 'junction');
  rmSyncQueNaoApaga(t);
  caminho.apagarPasta(dir);
  assert.strictEqual(fs.existsSync(dir), false, 'o item por item deixou a pasta');
  assert.strictEqual(fs.existsSync(guardado), true, 'seguiu a juncao e apagou fora');
  assert.strictEqual(fs.readFileSync(guardado, 'utf8'), 'nao apague\n');
});

test('#10 apagarPasta: o item que some no meio do item por item conta como apagado', (t) => {
  const dir = arvore(comum.temporaria('sworn caminho sumiu-'));
  rmSyncQueNaoApaga(t);
  const ler = fs.readdirSync;
  t.mock.method(fs, 'readdirSync', function (alvo) {
    const nomes = ler.apply(fs, arguments);
    return alvo === dir ? nomes.concat('apagado por outro processo.txt') : nomes;
  });
  caminho.apagarPasta(dir);
  assert.strictEqual(fs.existsSync(dir), false, 'o ENOENT do item que sumiu parou o item por item');
});

test('#10 apagarPasta: o erro do rmSync sobe igual e a pasta fica (quem chama trata o EBUSY)', (t) => {
  const dir = arvore(comum.temporaria('sworn caminho preso-'));
  const preso = Object.assign(new Error('arquivo preso de mentira'), { code: 'EBUSY' });
  t.mock.method(fs, 'rmSync', function () { throw preso; });
  assert.throws(function () { caminho.apagarPasta(dir); }, function (e) { return e === preso; });
  assert.strictEqual(fs.existsSync(path.join(dir, 'nota.md')), true, 'apagou item por item depois do erro do rmSync');
});

test('#10 apagarPasta: o erro do item por item sobe e a pasta fica, para quem chama avisar', (t) => {
  const dir = arvore(comum.temporaria('sworn caminho falha-'));
  rmSyncQueNaoApaga(t);
  t.mock.method(fs, 'rmdirSync', function () { throw Object.assign(new Error('pasta presa de mentira'), { code: 'EBUSY' }); });
  assert.throws(function () { caminho.apagarPasta(dir); }, /pasta presa de mentira/);
  assert.strictEqual(fs.existsSync(dir), true, 'disse que falhou e a pasta sumiu');
});

test('#10 apagarPasta: o rmSync recebe as opcoes de quem chama, sempre com recursive e force', (t) => {
  const rm = t.mock.method(fs, 'rmSync', function () {});
  const base = comum.temporaria('sworn caminho opcoes-');
  caminho.apagarPasta(path.join(base, 'nao existe'), { maxRetries: 5, retryDelay: 200, recursive: false });
  caminho.apagarPasta(path.join(base, 'nao existe'));
  assert.deepStrictEqual(rm.mock.calls.map(function (c) { return c.arguments[1]; }), [
    { maxRetries: 5, retryDelay: 200, recursive: true, force: true },
    { recursive: true, force: true }
  ]);
});

/** Os argumentos de cada chamada `rmSync(` do texto, ate o parentese que fecha (a chamada pode ter varias linhas). O
 *  parentese de dentro de um texto entre aspas nao conta. */
function chamadasDoRmSync(texto) {
  const achadas = [];
  const re = /\brmSync\s*\(/g;
  let m;
  while ((m = re.exec(texto))) {
    let fundo = 1;
    let aspa = null;
    let i = re.lastIndex;
    while (i < texto.length && fundo > 0) {
      const c = texto[i];
      if (aspa) {
        if (c === '\\') i++;
        else if (c === aspa) aspa = null;
      } else if (c === '\'' || c === '"' || c === '`') aspa = c;
      else if (c === '(') fundo++;
      else if (c === ')') fundo--;
      i++;
    }
    achadas.push({ linha: texto.slice(0, m.index).split('\n').length, args: texto.slice(re.lastIndex, i - 1) });
  }
  return achadas;
}

/** A posicao da primeira virgula de cima dos argumentos (a de dentro do path.join(a, b) ou de um texto nao conta). */
function virgulaDeCima(args) {
  let fundo = 0;
  let aspa = null;
  for (let i = 0; i < args.length; i++) {
    const c = args[i];
    if (aspa) {
      if (c === '\\') i++;
      else if (c === aspa) aspa = null;
    } else if (c === '\'' || c === '"' || c === '`') aspa = c;
    else if ('([{'.includes(c)) fundo++;
    else if (')]}'.includes(c)) fundo--;
    else if (c === ',' && fundo === 0) return i;
  }
  return -1;
}

/** O rmSync de pasta: o que tem `recursive` nos argumentos, ou opcoes que nao sao um objeto escrito inteiro ali. */
function apagaPasta(args) {
  const virgula = virgulaDeCima(args);
  if (virgula < 0) return false;
  const opcoes = args.slice(virgula + 1).trim();
  return /\brecursive\b|\.\.\./.test(opcoes) || !/^\{[^}]*\}$/.test(opcoes);
}

test('#10 apagarPasta: a guarda acha o rmSync de pasta em varias linhas e com as opcoes numa variavel', () => {
  const casos = chamadasDoRmSync([
    'fs.rmSync(a, { force: true });',
    'fs.rmSync(trava);',
    'fs.rmSync(b, {\n  recursive: true, force: true });',
    'const o = { recursive: true }; fs.rmSync(c, o);',
    'fs.rmSync(path.join(d, e));',
    'fs.rmSync(path.join(f, \'g,h\'), { force: true });',
    'fs.rmSync(path.join(i, j), o);',
    'fs.rmSync(\'nome, com virgula.tmp\');',
    'fs.rmSync(\'a)b\', { recursive: true });',
    'fs.rmSync(\'a\\\')b\', { recursive: true });',
    'fs.rmSync(c, { ...o });'
  ].join('\n'));
  assert.deepStrictEqual(casos.map(function (c) { return apagaPasta(c.args); }),
    [false, false, true, true, false, false, true, false, true, true, true]);
  assert.deepStrictEqual(casos.map(function (c) { return c.linha; }), [1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12]);
});

test('#10 apagarPasta: nenhum script apaga pasta pelo rmSync direto, so pelo caminho.apagarPasta', () => {
  const scripts = path.join(comum.RAIZ, 'scripts');
  const dele = path.join('lib', 'caminho.js');
  const achados = [];
  fs.readdirSync(scripts, { recursive: true }).forEach(function (rel) {
    if (!/\.js$/.test(rel) || rel === dele) return;
    chamadasDoRmSync(fs.readFileSync(path.join(scripts, rel), 'utf8')).forEach(function (c) {
      if (apagaPasta(c.args)) achados.push(path.join('scripts', rel) + ':' + c.linha);
    });
  });
  assert.deepStrictEqual(achados, [], 'rmSync de pasta fora do caminho.apagarPasta (deixa a pasta com acento no Windows)');
});

// A2-07: o caminho da worktree do subagente isolado vira o caminho de dentro dela; o .claude/ dela, a pasta sozinha, a
// caixa trocada (a pasta do usuario no Linux) e o que nao e worktree nao se trocam
test('caminho A2-07: naWorktreeDoClaude separa a pasta da worktree do caminho de dentro', () => {
  assert.deepStrictEqual(caminho.naWorktreeDoClaude('.claude/worktrees/agent-x/src/a.js'),
    { pasta: '.claude/worktrees/agent-x', rel: 'src/a.js' });
  assert.strictEqual(caminho.naWorktreeDoClaude('.claude/worktrees/agent-x/.claude/sworn/escopo.md'), null);
  assert.strictEqual(caminho.naWorktreeDoClaude('.claude/worktrees/agent-x/.CLAUDE/x'), null);
  assert.strictEqual(caminho.naWorktreeDoClaude('.claude/worktrees/agent-x'), null);
  assert.strictEqual(caminho.naWorktreeDoClaude('.claude/worktrees/agent-x/'), null);
  assert.strictEqual(caminho.naWorktreeDoClaude('.Claude/Worktrees/agent-x/src/a.js'), null);
  assert.strictEqual(caminho.naWorktreeDoClaude('src/.claude/worktrees/x/a.js'), null);
  assert.strictEqual(caminho.naWorktreeDoClaude(undefined), null);
});

// P3.2 (seguranca): o repositorio clonado que traz um link no lugar de .sworn/ ou .claude/sworn/
const { execFileSync } = require('node:child_process');

/** Um repositorio e uma pasta de fora; `ligar(rel, alvo)` cria o link (juncao no Windows, que nao pede privilegio). */
function comLink(t) {
  const raiz = comum.temporaria('sworn-link-');
  const fora = comum.temporaria('sworn-link-fora-');
  const git = function (args, entrada) {
    return execFileSync('git', args, { cwd: raiz, windowsHide: true, encoding: 'utf8', input: entrada || '' }).trim();
  };
  git(['init', '-q']);
  return { raiz, fora, git,
    ligar(rel, alvo) {
      fs.mkdirSync(path.dirname(path.join(raiz, rel)), { recursive: true });
      try { fs.symlinkSync(alvo, path.join(raiz, rel), 'junction'); return true; } catch (e) {
        t.skip('nao deu para criar link neste disco ou usuario (' + e.code + ')');
        return false;
      }
    },
    /** Poe no indice o link em `rel`, como o que vem num clone (o `git add` do Windows nao guarda a juncao). */
    versionar(rel) {
      git(['update-index', '--add', '--cacheinfo', '120000,' + git(['hash-object', '-w', '--stdin'], '../fora') + ',' + rel]);
    }
  };
}

test('P3.2 linkLevaParaFora: o link do clone que sai do projeto sim; sem link, o do dono e o de dentro, nao', (t) => {
  const p = comLink(t);
  const R = '.claude/sworn/contadores.json';
  assert.strictEqual(caminho.linkLevaParaFora(p.raiz, R), false, 'nada no caminho');
  if (!p.ligar('.claude/sworn', p.fora)) return;
  assert.strictEqual(caminho.linkLevaParaFora(p.raiz, R), false, 'o git nao conhece o link: e do dono');
  assert.strictEqual(caminho.paraGravar(p.raiz, R), path.join(p.raiz, R));
  p.versionar('.claude/sworn');
  assert.strictEqual(caminho.linkLevaParaFora(p.raiz, R), true, 'o link versionado');
  assert.throws(function () { caminho.paraGravar(p.raiz, R); }, { code: 'ELINKFORA' });
  fs.mkdirSync(path.join(p.raiz, 'cfg'));
  p.ligar('.sworn', path.join(p.raiz, 'cfg'));
  p.versionar('.sworn');
  assert.strictEqual(caminho.linkLevaParaFora(p.raiz, '.sworn/handoff/a.md'), false, 'o alvo fica no projeto');
  p.ligar('no-git', path.join(p.raiz, '.git', 'hooks'));
  p.versionar('no-git');
  assert.strictEqual(caminho.linkLevaParaFora(p.raiz, 'no-git/pre-commit'), true, 'entra no .git');
  p.ligar('solto', path.join(p.fora, 'nao-existe'));
  p.versionar('solto');
  assert.strictEqual(caminho.linkLevaParaFora(p.raiz, 'solto/a'), true, 'o alvo que nao existe seria criado la fora');
});

test('P3.2 linkLevaParaFora: o alvo que ainda nao existe conta pelo lugar onde a gravacao o criaria', (t) => {
  const p = comLink(t);
  if (!p.ligar('dentro', path.join(p.raiz, 'cfg', 'nova'))) return;
  p.ligar('no-git', path.join(p.raiz, '.git', 'nova', 'sub'));
  p.ligar('ponte', p.fora);
  p.ligar('por-outro', path.join(p.raiz, 'ponte', 'nova'));
  p.ligar('solto', path.join(p.fora, 'nova'));
  p.ligar('dois', path.join(p.raiz, 'solto', 'sub'));
  p.ligar('roda-a', path.join(p.raiz, 'roda-b'));
  p.ligar('roda-b', path.join(p.raiz, 'roda-a'));
  ['dentro', 'no-git', 'por-outro', 'dois', 'roda-a'].forEach(p.versionar);
  const sai = function (rel) { return caminho.linkLevaParaFora(p.raiz, rel + '/a'); };
  assert.strictEqual(sai('dentro'), false, 'seria criado dentro do projeto');
  assert.strictEqual(sai('no-git'), true, 'seria criado no .git');
  assert.strictEqual(sai('por-outro'), true, 'o alvo passa por outro link que sai');
  assert.strictEqual(sai('dois'), true, 'o alvo passa por um link solto que sai');
  assert.strictEqual(sai('roda-a'), true, 'os links em roda nao levam a lugar nenhum');
});

test('P3.2 linkLevaParaFora: o alvo que volta com .. depois de um nome nao se sabe onde cai, e nao grava', (t) => {
  const p = comLink(t);
  if (!p.ligar('nota', path.join(p.raiz, 'nova'))) return;
  p.versionar('nota');
  // o link com `..` pede privilegio no Windows: o alvo dele e trocado na leitura
  const ler = fs.readlinkSync;
  let alvo = null;
  t.mock.method(fs, 'readlinkSync', function (f) { return path.basename(f) === 'nota' ? alvo : ler.apply(fs, arguments); });
  for (const [destino, sai] of [['d/../nova', true], ['../d/../nova', true], ['./d/../nova', true], ['.../../nova', true], ['nova', false],
    ['./nova', false], ['./../' + path.basename(p.raiz) + '/nova', false], ['../' + path.basename(p.raiz) + '/nova', false], ['../nova', true]]) {
    alvo = destino;
    assert.strictEqual(caminho.linkLevaParaFora(p.raiz, 'nota'), sai, destino);
  }
});

test('P3.2 linkLevaParaFora: o alvo pelo nome curto do Windows (GIT~1) tambem e o .git', (t) => {
  const p = comLink(t);
  if (!fs.existsSync(path.join(p.raiz, 'GIT~1'))) { t.skip('disco sem nome curto'); return; }
  if (!p.ligar('curto', path.join(p.raiz, 'GIT~1', 'nova')) || !p.ligar('pronto', path.join(p.raiz, 'GIT~1'))) return;
  ['curto', 'pronto'].forEach(p.versionar);
  assert.strictEqual(caminho.linkLevaParaFora(p.raiz, 'curto/a'), true, 'o alvo que ainda nao existe');
  assert.strictEqual(caminho.linkLevaParaFora(p.raiz, 'pronto/a'), true, 'o alvo que existe');
});

test('P3.2 linkLevaParaFora: o nome versionado em outra caixa (.SWORN) atende pelo link .sworn', (t) => {
  if (process.platform !== 'win32') { t.skip('so no Windows, onde o disco nunca distingue a caixa'); return; }
  const p = comLink(t);
  if (!p.ligar('.sworn', p.fora)) return;
  p.versionar('.SWORN');
  assert.strictEqual(caminho.linkLevaParaFora(p.raiz, '.sworn/a.md'), true);
});

test('P3.2 linkLevaParaFora: o nome com colchete e lido como nome, nao como curinga do git', (t) => {
  const p = comLink(t);
  if (!p.ligar('[a]', p.fora)) return;
  p.versionar('a');
  assert.strictEqual(caminho.linkLevaParaFora(p.raiz, '[a]/x'), false, 'o versionado e o a, e nao o [a]');
  p.versionar('[a]');
  assert.strictEqual(caminho.linkLevaParaFora(p.raiz, '[a]/x'), true);
});

test('P3.2 linkLevaParaFora: sem resposta do git nao da para saber de quem e o link, e nao grava', (t) => {
  const p = comLink(t);
  if (!p.ligar('.sworn', p.fora)) return;
  caminho.apagarPasta(path.join(p.raiz, '.git'));
  assert.strictEqual(caminho.linkLevaParaFora(p.raiz, '.sworn/a.md'), true);
});

/** Cada gravacao que os ganchos fazem sozinhos no projeto, pela funcao do produto. */
function gravacoes(raiz) {
  const L = function (nome) { return require('../scripts/lib/' + nome + '.js'); };
  const transcript = path.join(comum.temporaria('sworn-link-transcript-'), 't.jsonl');
  fs.writeFileSync(transcript, '');
  const agora = Date.UTC(2026, 11, 19);
  return {
    contadores: function () { L('estado').descarregar(raiz, { a: 1 }); },
    pedido: function () { L('pedidos').registrar(raiz, null, 'um pedido curto', agora); },
    'pedido longo': function () { L('pedidos').registrar(raiz, null, 'texto longo '.repeat(400), agora); },
    'marca do pedido': function () { L('pedidos').marcar(raiz, null, '1', 'feito', 'abc1234'); },
    'plano ativo': function () { L('plano').abrir(raiz, 'plano.md', 'sessao-1'); },
    'resumo do chat parado': function () { L('retomar').gravar(raiz, 'abcdef12', agora, 'texto\n'); },
    'dono do handoff': function () { L('retomar').reclamar(raiz, path.join(raiz, 'h.md'), 'abcdef12', agora); },
    'handoff solto': function () { L('retomar').soltar(raiz, 'abcdef12'); },
    'custo da sessao': function () { L('custo-da-sessao').gravar(raiz, 'sessao-1', transcript, agora); },
    'ordem do calibrar': function () {
      L('ordens').ordemDoCalibrar(raiz, {}, { agora, contarConversas: function () { return 1e6; } });
    },
    'marca da auditoria': function () { L('auditoria-periodica').avisoDaAuditoria(raiz, {}, { agora }); }
  };
}

const PASTAS = ['.sworn', '.claude/sworn'];

test('P3.2: nenhuma gravacao automatica segue o link do clone', (t) => {
  const p = comLink(t);
  fs.writeFileSync(path.join(p.raiz, 'plano.md'), '# Plano\n\n- [ ] um\n');
  for (const rel of PASTAS) { if (!p.ligar(rel, p.fora)) return; p.versionar(rel); }
  // a lista que ja esta la fora: sem ela, a marca do pedido para por falta do arquivo, e nao pelo link
  fs.mkdirSync(path.join(p.fora, 'pedidos'));
  fs.writeFileSync(path.join(p.fora, 'pedidos', 'sem-frente.md'), '# Pedidos do dono\n\n1. 2026-12-19 10:00 - um pedido\n');
  // o mesmo para a posse do handoff: sem ela, nao ha o que soltar
  fs.writeFileSync(path.join(p.fora, 'handoff-donos.json'), '{"h.md":{"sessao":"abcdef12","em":1}}\n');
  const antes = foto(p.fora);
  const todas = gravacoes(p.raiz);
  for (const nome of Object.keys(todas)) {
    // recusar lancando tambem vale: quem chama e um gancho blindado, e o que se confere e a pasta de fora
    try { todas[nome](); } catch (e) {
      assert.strictEqual(e.code === 'ELINKFORA' || /passa por um link|caminho passa por/.test(e.message), true, nome + ': ' + e.message);
    }
    assert.deepStrictEqual(foto(p.fora), antes, nome + ' gravou fora do projeto');
  }
});

test('P3.2: o pedido longo nao segue o link do clone posto so na pasta dos textos inteiros', (t) => {
  const p = comLink(t);
  const rel = '.claude/sworn/pedidos/sem-frente';
  if (!p.ligar(rel, p.fora)) return;
  p.versionar(rel);
  assert.throws(gravacoes(p.raiz)['pedido longo'], { code: 'ELINKFORA' });
  assert.deepStrictEqual(fs.readdirSync(p.fora), []);
});

test('P3.2: o link que o dono criou segue valendo, e cada gravacao acontece', (t) => {
  for (const nome of Object.keys(gravacoes(comum.temporaria('sworn-link-nomes-')))) {
    const p = comLink(t);
    fs.writeFileSync(path.join(p.raiz, 'plano.md'), '# Plano\n\n- [ ] um\n');
    for (const rel of PASTAS) if (!p.ligar(rel, p.fora)) return;
    const todas = gravacoes(p.raiz);
    if (nome === 'marca do pedido') todas.pedido();
    if (nome === 'handoff solto') todas['dono do handoff']();
    const antes = JSON.stringify(foto(p.fora));
    todas[nome]();
    assert.notStrictEqual(JSON.stringify(foto(p.fora)), antes, nome + ' nao gravou no link do dono');
  }
});

/** Nome e conteudo de cada arquivo da pasta. */
function foto(pasta) {
  return fs.readdirSync(pasta, { recursive: true }).map(function (n) {
    const a = path.join(pasta, String(n));
    return [String(n), fs.statSync(a).isFile() ? fs.readFileSync(a, 'utf8') : ''];
  });
}

const SAIDA_VERDE = Array.from({ length: 120 }, function (_, i) { return '✔ o caso ' + i + ' da regra confere o valor (1.2ms)'; })
  .concat(['ℹ tests 120', 'ℹ suites 0', 'ℹ pass 120', 'ℹ fail 0', 'ℹ cancelled 0', 'ℹ skipped 0', 'ℹ todo 0', 'ℹ duration_ms 812.5'])
  .join('\n');
const gancho = function (script, args, entrada) {
  return function (raiz, env) {
    return comum.rodar('scripts/' + script, args, { cwd: raiz, env, entrada: Object.assign({ session_id: 's-link', cwd: raiz }, entrada) });
  };
};
/**
 * P3.2 (ganchos): os scripts que gravam no projeto, cada um rodado como o harness o roda. `preparar(p)` poe na pasta o
 * que faz o script gravar; `rodar(raiz, env)` o chama.
 */
const GANCHOS = {
  'abertura (falta a referencia)': {
    preparar(p) { p.gravar('.claude/sworn/projeto.json', '{"objetivo":"x"}\n'); },
    rodar: gancho('abertura.js', [], { hook_event_name: 'SessionStart', source: 'startup' }),
    gravou: 'claude/referencia-avisada.json'
  },
  'abertura (ficha parada)': {
    preparar(p) {
      p.gravar('.claude/sworn/projeto.json', '{"objetivo":"x","referencias":{"codigo":["a.md"]}}\n');
      p.gravar('.claude/sworn/referencias/solta.md', '# Ficha solta\n');
    },
    rodar: gancho('abertura.js', [], { hook_event_name: 'SessionStart', source: 'startup' }),
    gravou: 'claude/referencia-fichas-avisadas.json'
  },
  'reabertura inteira': {
    preparar(p) {
      p.gravar('.claude/sworn/projeto.json', '{"objetivo":"x"}\n');
      p.gravar('.claude/sworn/regras.md', '# Regras\n\n' + Array.from({ length: 120 }, function (_, i) {
        return '- ao fazer a coisa ' + i + ' -> ' + 'conferir o resultado '.repeat(6) + '(falha de origem: x)';
      }).join('\n') + '\n');
    },
    rodar: gancho('abertura.js', [], { hook_event_name: 'SessionStart', source: 'compact' }),
    gravou: 'sworn/reabertura'
  },
  'saida da prova': {
    preparar(p) { p.gravar('.claude/sworn/projeto.json', '{"objetivo":"x"}\n'); },
    rodar: gancho('depois-do-shell.js', [], { hook_event_name: 'PostToolUse', tool_name: 'Bash',
      tool_input: { command: 'node --test test/*.test.js' },
      tool_response: { stdout: SAIDA_VERDE, stderr: '', interrupted: false, isImage: false } }),
    gravou: 'sworn/provas'
  },
  'marca da ponte': {
    preparar(p) { fs.mkdirSync(path.join(p.raiz, '.claude', 'sworn', 'ligado', 'codex'), { recursive: true }); },
    rodar: gancho('ponte.js', ['codex', 'portao-shell'], { hook_event_name: 'PreToolUse', tool_name: 'Bash',
      tool_input: { command: 'git status' } }),
    gravou: 'claude/ligado/codex/PreToolUse--portao-shell',
    avisa: /^sworn: a marca de ligado nao gravou: passa por um link que leva para fora do projeto/m
  },
  'estado da ponte no dsh': {
    preparar(p) { fs.mkdirSync(path.join(p.raiz, '.claude', 'sworn', 'ligado', 'dsh'), { recursive: true }); },
    rodar(raiz, env) {
      const semPasta = Object.assign({}, env);
      delete semPasta.SWORN_TMP;
      return gancho('ponte.js', ['dsh', 'abrir-turno'], { hook_event_name: 'UserPromptSubmit', prompt: 'oi' })(raiz, semPasta);
    },
    gravou: 'claude/ligado/dsh/tmp',
    avisa: /^sworn: o estado do dsh ficou no temp: passa por um link que leva para fora do projeto/m
  },
  'pacote da revisao (base com o nome antigo)': {
    preparar(p) {
      p.gravar('a_b.js', 'const a = 1;\nmodule.exports = a;\n');
      p.git(['add', 'a_b.js']);
      p.git(['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'a']);
      p.gravar('a_b.js', 'const a = 2;\nmodule.exports = a;\n');
      p.gravar('.claude/sworn/revisao/a_b.js/1/mapa.json', '{"arquivo":"a_b.js"}\n');
    },
    rodar(raiz, env) { return comum.rodar('scripts/preparar-revisao.js', ['--arquivo', 'a_b.js', '--refazer'], { cwd: raiz, env }); },
    gravou: 'claude/revisao/a~005fb.js/1/A.txt'
  },
  'fecho da revisao': {
    preparar(p) {
      p.gravar('.claude/sworn/revisao/a.js/1/mapa.json', '{"arquivo":"a.js","mapa":{"A":"trabalho","B":"HEAD"},"faixa":"uma"}\n');
      p.gravar('.claude/sworn/revisao/a.js/1/vereditos/correcao.json', '{"lente":"correcao","melhor":"A","porQue":"x","achados":[]}\n');
    },
    rodar(raiz, env) { return comum.rodar('scripts/apurar-ronda.js', ['--arquivo', 'a.js'], { cwd: raiz, env }); },
    gravou: 'claude/revisao/a.js/fechada.json'
  },
  'pacote da revisao': {
    preparar(p) {
      p.gravar('a.js', 'const a = 1;\nmodule.exports = a;\n');
      p.git(['add', 'a.js']);
      p.git(['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'a']);
      p.gravar('a.js', 'const a = 2;\nmodule.exports = a;\n');
    },
    rodar(raiz, env) { return comum.rodar('scripts/preparar-revisao.js', ['--arquivo', 'a.js'], { cwd: raiz, env }); },
    gravou: 'claude/revisao'
  }
};

test('P3.2: o link do clone so na base de nome antigo da revisao tambem para a preparacao', (t) => {
  const p = comLink(t);
  const rel = '.claude/sworn/revisao/a_b.js';
  if (!p.ligar(rel, p.fora)) return;
  fs.mkdirSync(path.join(p.fora, '1'));
  fs.writeFileSync(path.join(p.fora, '1', 'mapa.json'), '{"arquivo":"a_b.js"}\n');
  fs.writeFileSync(path.join(p.raiz, 'a_b.js'), 'const a = 1;\nmodule.exports = a;\n');
  p.versionar(rel);
  const antes = foto(p.fora);
  const r = comum.rodar('scripts/preparar-revisao.js', ['--arquivo', 'a_b.js'], { cwd: p.raiz, env: comum.ambiente({}) });
  assert.deepStrictEqual(foto(p.fora), antes);
  assert.match(r.stdout, /revisao\/a_b\.js passa por um link/);
  assert.strictEqual(fs.lstatSync(path.join(p.raiz, rel)).isSymbolicLink(), true, 'o link nao muda de nome');
});

for (const [nome, rel, fechada] of [['pasta da ronda', '.claude/sworn/revisao/a.js/1', false],
  ['pasta das revisoes fechadas', '.claude/sworn/revisao-fechada', true]]) {
  test('P3.2: o link do clone na ' + nome + ' para a preparacao da revisao', (t) => {
    const p = comLink(t);
    if (!p.ligar(rel, p.fora)) return;
    fs.writeFileSync(path.join(p.raiz, 'a.js'), 'const a = 1;\nmodule.exports = a;\n');
    const base = path.join(p.raiz, '.claude', 'sworn', 'revisao', 'a.js');
    fs.mkdirSync(base, { recursive: true });
    if (fechada) fs.writeFileSync(path.join(base, 'fechada.json'), '{"ronda":1,"aprovado":true}\n');
    p.versionar(rel);
    const antes = foto(p.fora);
    const r = comum.rodar('scripts/preparar-revisao.js', ['--arquivo', 'a.js'], { cwd: p.raiz, env: comum.ambiente({}) });
    assert.deepStrictEqual(foto(p.fora), antes, r.stdout);
    assert.match(r.stdout, /^ERRO: [^\n]*passa por um link que leva para fora do projeto/);
    assert.match(r.stdout, /Tire o link/, 'o passo que resolve');
    assert.doesNotMatch(r.stdout, /Feche o que estiver usando/);
    assert.strictEqual(fs.existsSync(path.join(base, 'fechada.json')), fechada, 'a revisao fechada fica onde estava');
  });
}

for (const nome of Object.keys(GANCHOS)) {
  test('P3.2 (ganchos) ' + nome + ': grava no link do dono e nao grava no que veio no clone', (t) => {
    for (const doClone of [false, true]) {
      const p = comLink(t);
      const pastas = { '.sworn': path.join(p.fora, 'sworn'), '.claude/sworn': path.join(p.fora, 'claude') };
      p.gravar = function (rel, texto) {
        fs.mkdirSync(path.dirname(path.join(p.raiz, rel)), { recursive: true });
        fs.writeFileSync(path.join(p.raiz, rel), texto);
      };
      for (const rel of PASTAS) {
        fs.mkdirSync(pastas[rel]);
        if (!p.ligar(rel, pastas[rel])) return;
      }
      GANCHOS[nome].preparar(p);
      if (doClone) for (const rel of PASTAS) p.versionar(rel);
      const antes = foto(p.fora);
      const tmp = comum.temporaria('sworn-link-tmp-');
      const r = GANCHOS[nome].rodar(p.raiz, comum.ambiente({ SWORN_TMP: tmp, TMP: tmp, TEMP: tmp, TMPDIR: tmp }));
      if (doClone) {
        assert.deepStrictEqual(foto(p.fora), antes, 'gravou fora do projeto: ' + r.stdout + r.stderr);
        if (GANCHOS[nome].avisa) assert.match(r.stderr, GANCHOS[nome].avisa);
      }
      else assert.strictEqual(fs.existsSync(path.join(p.fora, GANCHOS[nome].gravou)), true, 'controle: ' + r.stdout + r.stderr);
    }
  });
}
