'use strict';
// R4 (D939): o README.md e o CLAUDE.md do projeto contra o disco. A citacao ausente que existia no commit da linha
// (git blame) saiu do disco depois; a que nunca esteve no repositorio fica calada; sem commit para comparar, NAO
// CONFERIDO. Repositorios de brinquedo do comum: o README do sworn muda e nao serve de fixture.
const test = require('node:test');
const assert = require('node:assert');
const cp = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const comum = require('./lib/comum.js');
const docs = require('../scripts/lib/docs-atuais.js');

// relogio parado: o prazo interno do avisoDosNomes tem teste proprio, e a carga da maquina nao muda os outros
test.beforeEach(function (t) {
  t.mock.method(Date, 'now', function () { return 0; });
  // o prazo de 3 s do git tambem mede a maquina: aqui ele ganha 60 s; o git que nao responde a tempo tem teste proprio
  const spawnReal = cp.spawnSync;
  t.mock.method(cp, 'spawnSync', function (programa, args, op) {
    const curto = programa === 'git' && op && op.timeout === 3000;
    return spawnReal.call(cp, programa, args, curto ? Object.assign({}, op, { timeout: 60000 }) : op);
  });
});

function temp(nome) { return comum.pasta('docs-atuais-' + nome); }

function sha(dir) { return comum.git(dir, ['rev-parse', 'HEAD']).slice(0, 7); }

test('R4: o arquivo citado que estava no commit da linha e saiu do disco e acusado, com a linha e o commit', () => {
  const dir = temp('saiu');
  comum.repo(dir, {
    'README.md': '# X\n\nLeia `docs/guia.md`.\nRode `node scripts/sumiu.js` antes.\n',
    'docs/guia.md': 'guia\n',
    'scripts/sumiu.js': '// x\n'
  });
  const base = sha(dir);
  // as duas formas de sair: apagado do disco sem commit, e tirado num commit (como o git mv que levou o SUPERPLANO.md do
  // KB). As duas acusam, porque a base e o commit que escreveu a linha, nao o HEAD
  fs.unlinkSync(path.join(dir, 'docs', 'guia.md'));
  comum.git(dir, ['rm', '-q', 'scripts/sumiu.js']);
  comum.git(dir, ['commit', '-q', '-m', 'tira']);
  const r = docs.conferirDoc(dir, 'README.md');
  assert.deepStrictEqual(r, {
    saiu: [{ linha: 3, caminho: 'docs/guia.md', commit: base }, { linha: 4, caminho: 'scripts/sumiu.js', commit: base }],
    semBase: []
  });
  const a = docs.aviso(dir);
  assert.strictEqual(a, 'sworn: o README.md cita 2 caminhos fora do disco. Estes sairam do disco depois do commit que ' +
    'escreveu a linha: README.md:3 `docs/guia.md` (existia no commit ' + base + '), README.md:4 `scripts/sumiu.js` (existia ' +
    'no commit ' + base + '). Atualize o documento, ou devolva o arquivo do commit citado.');
});

test('R4: o caminho que nunca esteve no repositorio fica calado, e o que esta no disco tambem', () => {
  const dir = temp('nunca');
  comum.repo(dir, {
    'README.md': '# X\n\nNo seu projeto, `src/app.js` e `lib/a.js`.\nAqui, `docs/guia.md`.\n',
    'docs/guia.md': 'guia\n'
  });
  assert.deepStrictEqual(docs.conferirDoc(dir, 'README.md'), { saiu: [], semBase: [] });
  assert.strictEqual(docs.aviso(dir), null);
});

test('R4: a citacao que o commit da linha nao tinha e que entrou e saiu depois fica calada (a base e o commit da linha)', () => {
  const dir = temp('depois');
  comum.repo(dir, { 'README.md': '# X\n\nUse `scripts/novo.js`.\n' });
  fs.mkdirSync(path.join(dir, 'scripts'));
  fs.writeFileSync(path.join(dir, 'scripts', 'novo.js'), '// x\n');
  comum.git(dir, ['add', '-A']);
  comum.git(dir, ['commit', '-q', '-m', 'entra']);
  comum.git(dir, ['rm', '-q', 'scripts/novo.js']);
  comum.git(dir, ['commit', '-q', '-m', 'sai']);
  assert.deepStrictEqual(docs.conferirDoc(dir, 'README.md'), { saiu: [], semBase: [] });
});

test('R4: a resposta do cat-file que nao diz "existia" nem "missing" e NAO CONFERIDO, nunca "saiu"', () => {
  const dir = temp('resposta-estranha');
  comum.repo(dir, { 'README.md': '# X\n\nLeia `docs/a.md` e `docs/b.md`.\nE `docs/c.md`.\n' });
  // o git de verdade so responde "<sha> <tipo> <tamanho>" ou "<pedido> missing": a resposta ambigua, a vazia e a que
  // falta (git que morreu no meio) vem do rodar trocado so para o cat-file
  const gitLib = require('../scripts/lib/git.js');
  const original = gitLib.rodar;
  gitLib.rodar = function (raiz, args) {
    if (args[0] !== 'cat-file') return original.apply(this, arguments);
    return { status: 0, stdout: 'HEAD:./docs/a.md ambiguous\n\n', stderr: '' };
  };
  try {
    assert.deepStrictEqual(docs.conferirDoc(dir, 'README.md'), { saiu: [], semBase: [
      { linha: 3, caminho: 'docs/a.md' }, { linha: 3, caminho: 'docs/b.md' }, { linha: 4, caminho: 'docs/c.md' }
    ] });
  } finally { gitLib.rodar = original; }
});

test('R4: o blame de repositorio SHA-256 (64 caracteres) tambem vale, e o commit zerado dele e NAO CONFERIDO', () => {
  const dir = temp('sha256');
  comum.repo(dir, { 'README.md': '# X\n\nLeia `docs/a.md`.\nE `docs/b.md`.\n' });
  // o blame e o cat-file de um repositorio SHA-256, pelo rodar trocado: a linha 3 tem commit, a 4 nao
  const gitLib = require('../scripts/lib/git.js');
  const original = gitLib.rodar;
  gitLib.rodar = function (raiz, args) {
    if (args[0] === 'blame') return { status: 0, stdout: 'a'.repeat(64) + ' 3 3 1\n' + '0'.repeat(64) + ' 4 4 1\n', stderr: '' };
    // duas respostas "existia": se o commit zerado entrasse no cat-file, a linha 4 sairia como "saiu"
    if (args[0] === 'cat-file') return { status: 0, stdout: ('b'.repeat(64) + ' blob 10\n').repeat(2), stderr: '' };
    return original.apply(this, arguments);
  };
  try {
    assert.deepStrictEqual(docs.conferirDoc(dir, 'README.md'), {
      saiu: [{ linha: 3, caminho: 'docs/a.md', commit: 'aaaaaaa' }], semBase: [{ linha: 4, caminho: 'docs/b.md' }]
    });
  } finally { gitLib.rodar = original; }
});

test('R4: fora do git, a citacao ausente sai como NAO CONFERIDO', () => {
  const dir = temp('fora');
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), '# Regras\n\nConfira `docs/regra.md`.\n');
  assert.deepStrictEqual(docs.conferirDoc(dir, 'CLAUDE.md'), { saiu: [], semBase: [{ linha: 3, caminho: 'docs/regra.md' }] });
  // so NAO CONFERIDO: o aviso nao manda atualizar nem devolver (nada mostrou que o arquivo existiu), diz como conferir
  assert.strictEqual(docs.aviso(dir), 'sworn: o CLAUDE.md cita 1 caminho fora do disco. NAO CONFERIDO, porque falta o commit para comparar (a linha ainda sem commit, o projeto fora do git ' +
    'ou o git sem resposta a tempo), e sem ele nao da para saber se o arquivo ja existiu: CLAUDE.md:3 `docs/regra.md`. ' +
    'Para o NAO CONFERIDO: commite o documento, se ainda nao estiver, e confira se a pasta esta no git e se o git ' +
    'responde; a proxima abertura confere de novo.');
});

test('R4: a linha ainda sem commit e NAO CONFERIDO, e a commitada ao lado segue pelo blame', () => {
  const dir = temp('sem-commit');
  comum.repo(dir, { 'README.md': '# X\n\nLeia `docs/velho.md`.\n', 'docs/velho.md': 'v\n' });
  const base = sha(dir);
  fs.unlinkSync(path.join(dir, 'docs', 'velho.md'));
  fs.appendFileSync(path.join(dir, 'README.md'), 'E `docs/outro.md`.\n');
  assert.deepStrictEqual(docs.conferirDoc(dir, 'README.md'), {
    saiu: [{ linha: 3, caminho: 'docs/velho.md', commit: base }],
    semBase: [{ linha: 4, caminho: 'docs/outro.md' }]
  });
  // um conselho para cada parte: atualizar ou devolver o que saiu, e o que falta ao git para o NAO CONFERIDO
  assert.strictEqual(docs.aviso(dir), 'sworn: o README.md cita 2 caminhos fora do disco. Este saiu do disco depois do ' +
    'commit que escreveu a linha: README.md:3 `docs/velho.md` (existia no commit ' + base + '). NAO CONFERIDO, porque falta o commit para comparar (a linha ainda sem commit, o projeto fora do git ' +
    'ou o git sem resposta a tempo), e sem ele nao da para saber se o arquivo ja existiu: README.md:4 ' +
    '`docs/outro.md`. Atualize o documento, ou devolva o arquivo do commit citado. Para o NAO CONFERIDO: commite o ' +
    'documento, se ainda nao estiver, e confira se a pasta esta no git e se o git responde; a proxima abertura confere ' +
    'de novo.');
});

test('R4: o documento que o git nao rastreia e NAO CONFERIDO', () => {
  const dir = temp('nao-rastreado');
  comum.repo(dir, { 'outro.txt': 'x\n' });
  fs.writeFileSync(path.join(dir, 'README.md'), '# X\n\nLeia `docs/guia.md`.\n');
  assert.deepStrictEqual(docs.conferirDoc(dir, 'README.md'), { saiu: [], semBase: [{ linha: 3, caminho: 'docs/guia.md' }] });
});

test('R4: sem o documento, conferirDoc devolve null; sem nenhum dos dois, o aviso e null', () => {
  const dir = temp('sem-doc');
  assert.strictEqual(docs.conferirDoc(dir, 'README.md'), null);
  assert.strictEqual(docs.aviso(dir), null);
});

test('R4: os documentos conferidos sao o README.md e o CLAUDE.md da raiz', () => {
  assert.deepStrictEqual(docs.DOCS, ['README.md', 'CLAUDE.md']);
});

test('R4: o documento que existe e nao se le (uma pasta no lugar dele) e NAO CONFERIDO com o erro, nao some calado', () => {
  const dir = temp('ilegivel');
  fs.mkdirSync(path.join(dir, 'README.md'));
  const r = docs.conferirDoc(dir, 'README.md');
  assert.deepStrictEqual(r.saiu, []);
  assert.deepStrictEqual(r.semBase, []);
  assert.ok(typeof r.ilegivel === 'string' && r.ilegivel.length > 0, JSON.stringify(r));
  assert.strictEqual(docs.aviso(dir), 'sworn: NAO CONFERIDO, porque nao deu para ler: README.md (' + r.ilegivel + '). Confira se e um arquivo e se ha ' +
    'permissao de leitura.');
});

test('R4: o documento vazio nao cita nada', () => {
  const dir = temp('vazio');
  fs.writeFileSync(path.join(dir, 'README.md'), '');
  assert.deepStrictEqual(docs.conferirDoc(dir, 'README.md'), { saiu: [], semBase: [] });
});

test('R4: o documento com CRLF e o caminho com acento seguem pelo blame, com a linha certa', () => {
  const dir = temp('crlf');
  comum.repo(dir, { 'README.md': '# X\r\n\r\nLeia `docs/integração.md`.\r\n', 'docs/integração.md': 'x\n' });
  const base = sha(dir);
  fs.unlinkSync(path.join(dir, 'docs', 'integração.md'));
  assert.deepStrictEqual(docs.conferirDoc(dir, 'README.md'),
    { saiu: [{ linha: 3, caminho: 'docs/integração.md', commit: base }], semBase: [] });
});

test('R4: o caminho com ./ e a pasta com / no fim contam como relativos; o absoluto, o da home e o que sobe de pasta ficam de fora', () => {
  const dir = temp('normaliza');
  fs.writeFileSync(path.join(dir, 'README.md'), [
    '# X', '', 'Um `./docs/a.md`.', 'Dois `node ./scripts/b.js`.', 'Tres `/etc/c.conf` e `C:/x/d.md`.',
    'Quatro `~/.claude/e.json`.', 'Cinco `../outro/f.md` e `docs/../g.md`.', 'Seis `$HOME/h.md`.',
    // o plano-conferir acusa o `node` cujo script nao existe mesmo quando o caminho sai da raiz: quem o tira e o
    // caminhoDaCitacao do docs-atuais
    'Sete `node ../x/y.js`, `node /abs/z.js`, `node ~/w.js` e `node $HOME/v.js`.',
    // a opcao antes do script nao e o caminho; o npm acusado (sem package.json) nao cita caminho; o C:x e de outro disco
    // (so o comando chega com a letra do disco: o plano-conferir nao acusa o caminho solto C:x/d.md)
    'Oito `node --test scripts/c.test.js` e `npm run build`.', 'Nove `node C:x/d.js`.', ''
  ].join('\n'));
  // fora do git tudo e NAO CONFERIDO: a lista diz quais citacoes viraram caminho da raiz
  assert.deepStrictEqual(docs.conferirDoc(dir, 'README.md'), { saiu: [], semBase: [
    { linha: 3, caminho: 'docs/a.md' }, { linha: 4, caminho: 'scripts/b.js' }, { linha: 10, caminho: 'scripts/c.test.js' }
  ] });
});

test('R4: a linha que diz que o arquivo e novo ou sera criado fica calada, como no plano (o CRIAR do plano-conferir)', () => {
  const dir = temp('novo');
  fs.writeFileSync(path.join(dir, 'README.md'), '# X\n\nO novo `docs/a.md`.\nVamos criar `docs/b.md`.\n');
  assert.strictEqual(docs.aviso(dir), null);
});

test('R4: o README e o CLAUDE.md juntos citam; a lista para em 3 e conta o resto', () => {
  const dir = temp('dois');
  fs.writeFileSync(path.join(dir, 'README.md'), '# X\n\n`a/1.md`\n`a/2.md`\n`a/3.md`\n`a/4.md`\n');
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), '# Y\n\n`b/5.md`\n');
  assert.strictEqual(docs.aviso(dir), 'sworn: o README.md e o CLAUDE.md citam 5 caminhos fora do disco. NAO CONFERIDO, porque falta o commit para comparar (a linha ainda sem commit, o projeto fora do git ' +
    'ou o git sem resposta a tempo), e sem ele nao da para saber se o arquivo ja existiu: README.md:3 ' +
    '`a/1.md`, README.md:4 `a/2.md`, README.md:5 `a/3.md` (e mais 2). Para o NAO CONFERIDO: commite o ' +
    'documento, se ainda nao estiver, e confira se a pasta esta no git e se o git responde; a proxima abertura confere ' +
    'de novo.');
});

// #109 e #104: o nome de codigo (variavel de ambiente, chave, funcao) que o documento cita e que o codigo nao tem mais
test('#109 e #104: o nome citado que estava no codigo no commit da linha e sumiu e acusado; o resto fica calado', () => {
  const dir = temp('nomes');
  comum.repo(dir, {
    'README.md': '# X\n\nPonha `API_VELHA=1` ou `API_NOVA`.\nChame `montarTudo()` e `lerAgora()`.\n\n```sh\nexport PORTA_VELHA=80\n' +
      '# API_VELHA de novo: `API_VELHA`\nFOO_DO_USUARIO=1\n```\nNo seu projeto, `MINHA_CHAVE`, `UM`, `palavra`, `a/b_c.js` e `x y_z`.\n',
    'CLAUDE.md': 'Use `chaveVelha`.\n',
    'app.js': 'process.env.API_VELHA; process.env.API_NOVA; process.env.PORTA_VELHA; montarTudo(); lerAgora(); cfg.chaveVelha\n',
    'docs/historia.md': 'antes: API_VELHA e montarTudo\n'
  });
  const base = sha(dir);
  assert.strictEqual(docs.avisoDosNomes(dir), null, 'com tudo no codigo, nada');
  // o nome dentro de outro nome nao conta; o arquivo ainda sem git add conta
  fs.writeFileSync(path.join(dir, 'app.js'), 'process.env.NOVA_API_VELHA; process.env.API_NOVA\n');
  fs.writeFileSync(path.join(dir, 'novo.js'), 'lerAgora()\n');
  const c = function (n, linha, doc) { return (doc || 'README.md') + ':' + linha + ' `' + n + '` (estava no commit ' + base + ')'; };
  assert.strictEqual(docs.avisoDosNomes(dir), 'sworn: o documento cita nome que o codigo nao tem mais: ' +
    [c('API_VELHA', 3), c('montarTudo', 4), c('PORTA_VELHA', 7)].join(', ') +
    ' (e mais 1). Atualize o nome no documento para o de hoje, ou tire a citacao; se o nome tinha de continuar no codigo, devolva-o.');
  // a linha escrita depois que o nome saiu (o "foi removida") nao ficou para tras; a ainda sem commit tambem nao
  comum.git(dir, ['add', '-A']);
  comum.git(dir, ['commit', '-q', '-m', 'tira']);
  fs.writeFileSync(path.join(dir, 'README.md'), '# X\n\nA `API_VELHA` foi removida.\n');
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), 'ok\n');
  assert.strictEqual(docs.avisoDosNomes(dir), null, 'a linha sem commit');
  comum.git(dir, ['commit', '-q', '-am', 'avisa']);
  assert.strictEqual(docs.avisoDosNomes(dir), null, 'a linha de depois');
});

test('#109: sem git, sem commit ou sem nome citado nao ha com o que comparar, e nada sai; o git sem resposta e dito', () => {
  const fora = temp('nomes-fora');
  fs.writeFileSync(path.join(fora, 'README.md'), 'Ponha `API_VELHA`.\n');
  assert.strictEqual(docs.avisoDosNomes(fora), null, 'fora do git');
  comum.git(fora, ['init', '-q']);
  assert.strictEqual(docs.avisoDosNomes(fora), null, 'sem commit');
  const dir = temp('nomes-mudo');
  comum.repo(dir, { 'README.md': 'Ponha `API_VELHA`.\n', 'app.js': 'API_VELHA\n' });
  fs.writeFileSync(path.join(dir, 'app.js'), '//\n');
  const real = cp.spawnSync;
  // o git que passa do prazo em cada uma das tres perguntas
  ['--untracked', 'blame', '-o'].forEach(function (qual) {
    cp.spawnSync = function (p, args) {
      const passa = args.indexOf(qual) !== -1 && (qual !== '-o' || args.indexOf('--untracked') === -1);
      return passa ? { status: null, error: Object.assign(new Error('x'), { code: 'ETIMEDOUT' }) } : real.apply(cp, arguments);
    };
    try {
      assert.match(docs.avisoDosNomes(dir) || '', /^sworn: NAO CONFERIDO se o README\.md e o CLAUDE\.md citam nome que o codigo nao tem mais/, qual);
    } finally { cp.spawnSync = real; }
  });
  assert.match(docs.avisoDosNomes(dir, true), /NAO CONFERIDO/, 'depois do prazo da abertura, dito sem chamar o git');
  fs.writeFileSync(path.join(dir, 'README.md'), 'Nada de nome aqui.\n');
  assert.strictEqual(docs.avisoDosNomes(dir, true), null);
});

test('#109: o nome citado com e sem `$` e achado quando o codigo so tem o com `$`', () => {
  const dir = temp('nomes-cifrao');
  comum.repo(dir, { 'README.md': 'Use `$user_id` e `user_id`.\n', 'app.php': '$user_id = 1;\n' });
  assert.strictEqual(docs.avisoDosNomes(dir), null);
});

test('#109: o teto conta nomes distintos, e o que passa dele e dito', () => {
  const dir = temp('nomes-teto');
  comum.repo(dir, { 'README.md': '`nome_repetido` '.repeat(200) + '\n', 'CLAUDE.md': '`lerConfig()`\n',
    'app.js': 'nome_repetido; lerConfig()\n' });
  fs.writeFileSync(path.join(dir, 'app.js'), 'nome_repetido\n');
  assert.match(docs.avisoDosNomes(dir) || '', /CLAUDE\.md:1 `lerConfig`/);
  const muitos = Array.from({ length: 202 }, function (_, i) { return '`nome_' + i + '`'; }).join(' ');
  fs.writeFileSync(path.join(dir, 'README.md'), muitos + '\n');
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), 'ok\n');
  assert.match(docs.avisoDosNomes(dir) || '', /NAO CONFERIDO.*mais de 200 nomes.*2 ficaram/);
});

test('#109: o git que responde com erro tem a causa dita', () => {
  const dir = temp('nomes-erro');
  comum.repo(dir, { 'README.md': 'Ponha `API_VELHA`.\n', 'app.js': 'API_VELHA\n' });
  const real = cp.spawnSync;
  cp.spawnSync = function () { return { status: 128, stdout: '', stderr: 'fatal: detected dubious ownership in repository\nx\n' }; };
  try {
    const m = docs.avisoDosNomes(dir);
    assert.match(m, /o git respondeu com erro \(fatal: detected dubious ownership in repository\)/);
    assert.doesNotMatch(m, /nao respondeu|proxima abertura/);
  } finally { cp.spawnSync = real; }
});

test('#109: a configuracao do usuario no git grep nao muda o resultado', () => {
  const dir = temp('nomes-config');
  comum.repo(dir, { 'README.md': 'Ponha `API_VELHA`.\n', 'app.js': 'API_VELHA\n' });
  comum.git(dir, ['config', 'grep.lineNumber', 'true']);
  comum.git(dir, ['config', 'grep.column', 'true']);
  assert.strictEqual(docs.avisoDosNomes(dir), null);
  comum.git(dir, ['config', 'submodule.recurse', 'true']);
  assert.strictEqual(docs.avisoDosNomes(dir), null, 'o git recusa --untracked com a busca nos submodulos');
  comum.git(dir, ['config', 'color.ui', 'always']);
  fs.writeFileSync(path.join(dir, 'app.js'), '//\n');
  assert.match(docs.avisoDosNomes(dir) || '', /README\.md:1 `API_VELHA`/, 'com cor, o que sumiu ainda e dito');
});

test('#109: o git lento no primeiro grep nao puxa os outros, que passariam do prazo do gancho', () => {
  const dir = temp('nomes-lento');
  comum.repo(dir, { 'README.md': 'Ponha `API_VELHA`.\n', 'app.js': 'API_VELHA\n' });
  fs.writeFileSync(path.join(dir, 'app.js'), '//\n');
  const real = cp.spawnSync;
  const agora = Date.now;
  let chamadas = 0;
  let adiante = 0;
  Date.now = function () { return agora() + adiante; };
  cp.spawnSync = function () { chamadas++; adiante += 3100; return real.apply(cp, arguments); };
  try {
    assert.match(docs.avisoDosNomes(dir), /NAO CONFERIDO.*passou do prazo/);
    assert.strictEqual(chamadas, 1);
  } finally { cp.spawnSync = real; Date.now = agora; }
});

test('#109: o nome menor com `$` dentro de um maior e achado', () => {
  const dir = temp('nomes-cifrao-duplo');
  comum.repo(dir, { 'README.md': 'Use `$$user_id`, `$user_id`, `$foo_a$bar_b` e `$foo_a`.\n', 'app.php': '$$user_id = $foo_a$bar_b;\n' });
  assert.strictEqual(docs.avisoDosNomes(dir), null);
});

test('#109: o nome com `$` que comeca dentro de outro citado e termina depois dele nao e dado como sumido', () => {
  const dir = temp('nomes-cifrao-cruzado');
  comum.repo(dir, { 'README.md': 'Use `foo_a$bar_b` e `bar_b$baz_c`.\n', 'app.js': 'foo_a$bar_b$baz_c\n' });
  assert.strictEqual(docs.avisoDosNomes(dir), null);
  fs.writeFileSync(path.join(dir, 'app.js'), '//\n');
  assert.match(docs.avisoDosNomes(dir) || '', /README\.md:1 `foo_a\$bar_b`/, 'o que sumiu mesmo e dito');
});
