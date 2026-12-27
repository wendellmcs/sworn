'use strict';
// Colheita lote 5, V1 (D846): o aviso da trava 5 lista o que o apagar barrado levaria (scripts/lib/alvo-apagar.js), com
// o alvo lido do comando por destrutivo.alvosDoApagar. A lista e acessoria: sem ela o aviso e o de sempre.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const destrutivo = require('../scripts/lib/destrutivo.js');
const alvoApagar = require('../scripts/lib/alvo-apagar.js');
const comum = require('./lib/comum.js');

function criar(dir, rel, conteudo) {
  const f = path.join(dir, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, conteudo === undefined ? 'x' : conteudo);
}

test('alvosDoApagar: le os caminhos do apagar simples, pela leitura do shell que roda', () => {
  const a = destrutivo.alvosDoApagar;
  // bash
  assert.deepStrictEqual(a('rm -rf build dist', 'Bash'), ['build', 'dist']);
  assert.deepStrictEqual(a('rm -r --force build', 'Bash'), ['build']);
  assert.deepStrictEqual(a('rm -rfv --recursive --dir --verbose -I build', 'Bash'), ['build']);
  assert.deepStrictEqual(a('rm.exe -R build', 'Bash'), ['build']);
  assert.deepStrictEqual(a("rm -rf 'a b' \"c d\"", 'Bash'), ['a b', 'c d']);
  assert.deepStrictEqual(a('rm -r -- -x', 'Bash'), ['-x'], 'depois do -- tudo e nome');
  assert.deepStrictEqual(a('rm -r /s', 'Bash'), ['/s'], 'no rm do bash /s e caminho');
  assert.deepStrictEqual(a('rmdir -v --ignore-fail-on-non-empty vazia', 'Bash'), ['vazia']);
  assert.deepStrictEqual(a('  rm -rf build  ', 'Bash'), ['build'], 'espaco nas pontas');
  // PowerShell: o comeco unico do nome do parametro vale, e o -Path/-LiteralPath leva o alvo
  assert.deepStrictEqual(a('Remove-Item -Recurse -Force build', 'PowerShell'), ['build']);
  assert.deepStrictEqual(a('ri -r -fo C:\\x\\y', 'PowerShell'), ['C:\\x\\y']);
  assert.deepStrictEqual(a('Remove-Item -LiteralPath build -Recurse', 'PowerShell'), ['build']);
  assert.deepStrictEqual(a('rd -Recu -pa build', 'PowerShell'), ['build']);
  assert.deepStrictEqual(a('del -lp build -Forc', 'PowerShell'), ['build']);
  assert.deepStrictEqual(a('rm -PSPath "a b" -r', 'PowerShell'), ['a b']);
  // cmd, so dentro do cmd /c (e //c, a grafia do bash do Git)
  assert.deepStrictEqual(a('cmd /c rd /s /q build', 'Bash'), ['build']);
  assert.deepStrictEqual(a('cmd //c rd /s /q build', 'Bash'), ['build']);
  assert.deepStrictEqual(a('cmd.exe /C rmdir /S /Q C:\\x\\y', 'PowerShell'), ['C:\\x\\y']);
  assert.deepStrictEqual(a('cmd /c del /q /f a.txt b.txt', 'Bash'), ['a.txt', 'b.txt']);
});

test('alvosDoApagar: o que nao e exatamente um apagar simples e literal devolve null', () => {
  const a = destrutivo.alvosDoApagar;
  for (const c of ['rm -rf build/*', 'rm -rf $ALVO', 'rm -rf a && ls', 'rm -rf a; ls', 'rm -rf ~/x', 'rm -rf $(pwd)',
    'rm -rf `pwd`', 'rm -rf a | cat', 'rm -rf {a,b}', 'rm -rf a > log', 'git reset --hard', 'git clean -fdx',
    'rm -rf', 'rm -rf -x', 'rm -rf ""', '"rm" -rf a', 'echo rm -rf a', 'rm -rf a\u00a0b', 'rm -rf \u201ca\u201d',
    // flag fora da lista: pode levar valor ou mudar o que sai
    'rm -r --one-file-system a', 'rm -rx a', 'rmdir -p a/b', 'rmdir -r a', 'rm -r "-f" a',
    // os verbos do cmd e do PowerShell nao existem no bash
    'rd /s /q build', 'del /q a.txt', 'Remove-Item -Recurse build', 'ri build',
    // cmd: o /s do del apaga o nome em toda subpasta; chave junta, desconhecida, entre aspas ou barra no nome
    'cmd /c del /s /q a.txt', 'cmd /c rd /s/q build', 'cmd /c rd /s /q a/b', 'cmd /c rd /s "/q" build',
    'cmd /c del /p a.txt', 'cmd /c rm -rf build', 'cmd /c rm build', 'cmd /c rd /s /f build', 'cmd /k rd /s /q build',
    'cmd /c rd /s /q -x']) {
    assert.strictEqual(a(c, 'Bash'), null, c);
  }
  for (const c of ['Remove-Item -Recurse -Include a b', 'Remove-Item -Recurse -Exclude a b',
    'Remove-Item -Recurse -Filter a b', 'Remove-Item -Recurse -Filt a b', 'Remove-Item -Recurse -Incl a b',
    'Remove-Item -Recurse -Exclu a b', 'Remove-Item -Recurse -Force -ErrorAction SilentlyContinue build',
    'Remove-Item -Recurse -ea 0 build', 'Remove-Item -Recurse a b', 'Remove-Item -Path a b', 'Remove-Item -Path',
    'Remove-Item build -Path',
    'Remove-Item -p build', 'Remove-Item -f build', 'Remove-Item -Recurse HKCU:/x', 'Remove-Item -Recurse a.txt:s',
    'rd /s /q build', 'rmdir.exe /S build', 'rm -rf build', 'Remove-Item -Recurse -- build',
    "Remove-Item '-Recurse' build", 'rm.exe build']) {
    assert.strictEqual(a(c, 'PowerShell'), null, c);
  }
  assert.strictEqual(a('rm -rf C:\\x', 'Bash'), null, 'no bash a barra invertida escapa');
  assert.strictEqual(a('', 'Bash'), null);
  assert.strictEqual(a(null, 'Bash'), null);
  assert.strictEqual(a(undefined, 'Bash'), null);
  const vinte = Array.from({ length: 20 }, function (_, i) { return 'a' + i; });
  assert.deepStrictEqual(a('rm -rf ' + vinte.join(' '), 'Bash'), vinte, '20 alvos ainda listam');
  assert.strictEqual(a('rm -rf ' + vinte.join(' ') + ' a20', 'Bash'), null, '21 alvos nao');
});

test('arquivosNomeados: o leitor dividido com alvosDoApagar le como antes', () => {
  const n = destrutivo.arquivosNomeados;
  assert.deepStrictEqual(n('rm a.txt b.txt', 'Bash'), ['a.txt', 'b.txt']);
  assert.deepStrictEqual(n('cmd //c del /q a.txt', 'Bash'), ['a.txt']);
  assert.deepStrictEqual(n('Remove-Item -LiteralPath a.txt', 'PowerShell'), ['a.txt']);
  for (const c of ['rm -rf a', 'cmd /k del a.txt', '"rm" a.txt', 'del /q a.txt', 'rm $X']) assert.strictEqual(n(c, 'Bash'), null, c);
});

test('descrever: pasta com contagem, os primeiros nomes em ordem e o resto contado', () => {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-v1-'));
  try {
    for (let i = 0; i < 9; i++) criar(raiz, 'build/f' + i + '.txt', 'abc');
    criar(raiz, 'build/sub/a.txt', 'abc');
    criar(raiz, 'build/sub/fundo/b.txt', 'abc');
    criar(raiz, 'build/z.txt', 'abc');
    assert.deepStrictEqual(alvoApagar.descrever(['build'], raiz, raiz), [
      'pasta "build": 12 arquivo(s) em 3 pasta(s), 36 bytes',
      '  build/f0.txt', '  build/f1.txt', '  build/f2.txt', '  build/f3.txt', '  build/f4.txt', '  build/f5.txt',
      '  build/f6.txt', '  build/f7.txt', '  build/f8.txt', '  build/z.txt',
      '  ... e mais 2 arquivo(s)'
    ]);
    // os arquivos de cada pasta saem antes das subpastas dela (z.txt antes de sub/a.txt)
    const so = alvoApagar.descrever(['build/sub'], raiz, raiz);
    assert.deepStrictEqual(so, ['pasta "build/sub": 2 arquivo(s) em 2 pasta(s), 6 bytes', '  build/sub/a.txt',
      '  build/sub/fundo/b.txt']);
    // a ordem e a do nome em codigo (maiuscula antes), igual em todo sistema, e as subpastas descem na mesma ordem
    criar(raiz, 'ord/a.txt'); criar(raiz, 'ord/B.txt'); criar(raiz, 'ord/s1/x.txt'); criar(raiz, 'ord/s2/y.txt');
    assert.deepStrictEqual(alvoApagar.descrever(['ord'], raiz, raiz).slice(1),
      ['  ord/B.txt', '  ord/a.txt', '  ord/s1/x.txt', '  ord/s2/y.txt']);
    // os 10 nomes sao somados entre os alvos: o de baixo diz que os seus nao saem, em vez de calar
    criar(raiz, 'depois/d1.txt'); criar(raiz, 'depois/d2.txt');
    const dois = alvoApagar.descrever(['build', 'depois'], raiz, raiz);
    assert.deepStrictEqual(dois.slice(-2), ['pasta "depois": 2 arquivo(s) em 1 pasta(s), 2 bytes',
      '  (sem nomes: os ' + alvoApagar.ARQUIVOS_LISTADOS + ' da lista ja sairam nos alvos acima)']);
    // nome com espaco e com acento, como o rm -rf 'a b' devolve
    criar(raiz, 'a b/\u00e7.txt', 'ab');
    assert.deepStrictEqual(alvoApagar.descrever(['a b'], raiz, raiz),
      ['pasta "a b": 1 arquivo(s) em 1 pasta(s), 2 bytes', '  a b/\u00e7.txt']);
  } finally { fs.rmSync(raiz, { recursive: true, force: true }); }
});

test('descrever: arquivo, ausente, vazia, rede, fora da raiz, tamanhos, nome vazio e o cwd', () => {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-v1-'));
  const fora = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-v1-fora-'));
  try {
    criar(raiz, 'x.txt', 'abcde');
    criar(raiz, 'um.txt', 'a');
    criar(raiz, 'kb.bin', Buffer.alloc(2048));
    criar(raiz, 'mb.bin', Buffer.alloc(1536 * 1024));
    criar(raiz, 'src/dentro.txt', 'ab');
    fs.mkdirSync(path.join(raiz, 'vazia'));
    criar(fora, 'longe.txt', 'ab');
    const d = alvoApagar.descrever;
    assert.deepStrictEqual(d(['x.txt'], raiz, raiz), ['arquivo "x.txt": 5 bytes']);
    assert.deepStrictEqual(d(['um.txt'], raiz, raiz), ['arquivo "um.txt": 1 byte']);
    assert.deepStrictEqual(d(['kb.bin'], raiz, raiz), ['arquivo "kb.bin": 2 KB']);
    criar(raiz, 'k1.bin', Buffer.alloc(1024));
    criar(raiz, 'k0.bin', Buffer.alloc(1023));
    assert.deepStrictEqual(d(['k1.bin', 'k0.bin'], raiz, raiz), ['arquivo "k1.bin": 1 KB', 'arquivo "k0.bin": 1023 bytes']);
    assert.deepStrictEqual(d(['mb.bin'], raiz, raiz), ['arquivo "mb.bin": 1,5 MB'], 'virgula decimal');
    assert.deepStrictEqual(d(['nada', 'x.txt/y'], raiz, raiz), ['"nada": nao existe', '"x.txt/y": nao existe']);
    assert.deepStrictEqual(d(['vazia'], raiz, raiz), ['pasta "vazia": vazia']);
    assert.deepStrictEqual(d([''], raiz, raiz), ['"": nome vazio, nao conferido']);
    // o que o shell expande nao e o caminho escrito: nem "nao existe" nem contado
    assert.deepStrictEqual(d(['*', 'x.tx?', '~/x', '$X', 'a{b,c}', '`pwd`', '[ab]', 'a~b'], raiz, raiz),
      ['"*": o shell expande o nome, nao conferido', '"x.tx?": o shell expande o nome, nao conferido',
        '"~/x": o shell expande o nome, nao conferido', '"$X": o shell expande o nome, nao conferido',
        '"a{b,c}": o shell expande o nome, nao conferido', '"`pwd`": o shell expande o nome, nao conferido',
        '"[ab]": o shell expande o nome, nao conferido', '"a~b": nao existe']);
    assert.deepStrictEqual(d(['//srv/share/x', '\\\\srv\\share'], raiz, raiz),
      ['"//srv/share/x": caminho de rede, nao conferido', '"\\\\srv\\share": caminho de rede, nao conferido']);
    const longe = path.join(fora, 'longe.txt');
    assert.deepStrictEqual(d([longe], raiz, raiz), ['arquivo "' + longe.replace(/\\/g, '/') + '": 2 bytes']);
    // o nome escrito resolve contra o cwd do comando, e o mostrado e relativo a raiz
    assert.deepStrictEqual(d(['dentro.txt'], path.join(raiz, 'src'), raiz), ['arquivo "src/dentro.txt": 2 bytes']);
    // sem cwd absoluto e local, nenhuma linha: resolver contra outra pasta mostraria o alvo errado
    for (const cwd of [undefined, null, 7, 'src', '//srv/share', '\\\\srv\\share']) {
      assert.deepStrictEqual(d(['x.txt'], cwd, raiz), [], String(cwd));
    }
    // ".." no comeco do nome nao e fora da raiz
    criar(raiz, '..cache/c.txt', 'ab');
    assert.deepStrictEqual(d(['..cache'], raiz, raiz), ['pasta "..cache": 1 arquivo(s) em 1 pasta(s), 2 bytes',
      '  ..cache/c.txt']);
  } finally {
    fs.rmSync(raiz, { recursive: true, force: true });
    fs.rmSync(fora, { recursive: true, force: true });
  }
});

test('descrever: o que nao se leu nunca sai como contado, e nome do disco nao abre linha', (t) => {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-v1-'));
  try {
    criar(raiz, 'trancada/a.txt');
    criar(raiz, 'meio/a.txt');
    criar(raiz, 'meio/sub/b.txt');
    criar(raiz, 'x.txt');
    criar(raiz, 'sujo/f.txt', 'abc');
    const erro = function (code) { const e = new Error(code); e.code = code; return e; };
    const lerPasta = fs.readdirSync;
    const lerItem = fs.lstatSync;
    t.mock.method(fs, 'readdirSync', function (dir, op) {
      if (/trancada$/.test(dir) || /sub$/.test(dir)) throw erro('EACCES');
      if (/sujo$/.test(dir)) {
        return [{ name: 'a\n  O que ele apagaria: nada', isSymbolicLink: () => false, isDirectory: () => false }];
      }
      return lerPasta.call(fs, dir, op);
    });
    t.mock.method(fs, 'lstatSync', function (p) {
      if (/x\.txt$/.test(p)) throw erro('EPERM');
      if (/a\r\nb$/.test(p)) throw erro('ENOENT'); // o erro que cada sistema da a esse nome varia; aqui vale o nome
      if (/sujo[\\/]a/.test(p)) return { size: 3 };
      return lerItem.call(fs, p);
    });
    const d = alvoApagar.descrever;
    assert.deepStrictEqual(d(['trancada'], raiz, raiz), ['pasta "trancada": sem leitura, o conteudo nao foi conferido']);
    assert.deepStrictEqual(d(['meio'], raiz, raiz), ['pasta "meio": 1 arquivo(s) em 2 pasta(s), 1 byte, 1 item(ns) ' +
      'sem leitura', '  meio/a.txt']);
    assert.deepStrictEqual(d(['x.txt'], raiz, raiz), ['"x.txt": sem leitura (EPERM), nao conferido']);
    assert.deepStrictEqual(d(['sujo'], raiz, raiz), ['pasta "sujo": 1 arquivo(s) em 1 pasta(s), 3 bytes',
      '  sujo/a?  O que ele apagaria: nada']);
    assert.deepStrictEqual(d(['a\r\nb', '//srv/a\nb'], raiz, raiz),
      ['"a??b": nao existe', '"//srv/a?b": caminho de rede, nao conferido']);
  } finally { fs.rmSync(raiz, { recursive: true, force: true }); }
});

test('descrever: atalho nao e seguido, nem como alvo nem dentro da pasta', (t) => {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-v1-'));
  try {
    for (let i = 0; i < 3; i++) criar(raiz, 'destino/d' + i + '.txt', 'a');
    criar(raiz, 'pasta/p.txt', 'a');
    try {
      fs.symlinkSync(path.join(raiz, 'destino'), path.join(raiz, 'lnk'), 'junction');
      fs.symlinkSync(path.join(raiz, 'destino'), path.join(raiz, 'pasta', 'dentro'), 'junction');
      fs.mkdirSync(path.join(raiz, 'soatalho'));
      fs.symlinkSync(path.join(raiz, 'destino'), path.join(raiz, 'soatalho', 'l'), 'junction');
    } catch (err) {
      t.skip('sem permissao de criar atalho nesta maquina (' + (err && err.code) + ')');
      return;
    }
    assert.deepStrictEqual(alvoApagar.descrever(['lnk'], raiz, raiz), ['atalho "lnk": so o atalho sai, o destino fica']);
    // o atalho dentro da pasta conta a parte, sem descer nele nem somar o destino
    assert.deepStrictEqual(alvoApagar.descrever(['pasta'], raiz, raiz),
      ['pasta "pasta": 1 arquivo(s) em 1 pasta(s), 1 byte, 1 atalho(s) (so o atalho sai)', '  pasta/p.txt']);
    // a pasta so com um atalho nao e vazia: o atalho sai junto
    assert.deepStrictEqual(alvoApagar.descrever(['soatalho'], raiz, raiz),
      ['pasta "soatalho": 0 arquivo(s) em 1 pasta(s), 0 bytes, 1 atalho(s) (so o atalho sai)']);
  } finally { fs.rmSync(raiz, { recursive: true, force: true }); }
});

test('descrever: a contagem para no teto, somando os alvos, e os nomes listados tambem', () => {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-v1-'));
  try {
    const teto = alvoApagar.TETO_DE_ITENS;
    for (let i = 0; i < teto + 5; i++) criar(raiz, 'grande/f' + String(i).padStart(5, '0') + '.txt', 'a');
    criar(raiz, 'outra/o.txt', 'a');
    criar(raiz, 'solto.txt', 'abc');
    const l = alvoApagar.descrever(['grande', 'outra', 'solto.txt'], raiz, raiz);
    assert.strictEqual(l[0], 'pasta "grande": a contagem parou em ' + teto + ' itens; ate ali, ' + teto +
      ' arquivo(s) em 1 pasta(s), ' + Math.round(teto / 1024) + ' KB');
    assert.strictEqual(l.length, 1 + alvoApagar.ARQUIVOS_LISTADOS + 3, l.join('\n'));
    assert.strictEqual(l[alvoApagar.ARQUIVOS_LISTADOS + 1], '  ... e mais pelo menos ' +
      (teto - alvoApagar.ARQUIVOS_LISTADOS) + ' arquivo(s)');
    // o teto ja gasto pela primeira: a segunda pasta nem e lida, e diz isso; o arquivo solto ainda sai (so um lstat)
    assert.strictEqual(l[l.length - 2], 'pasta "outra": nao contada (a contagem ja parou em ' + teto + ' itens)');
    assert.strictEqual(l[l.length - 1], 'arquivo "solto.txt": 3 bytes');
    // com um alvo antes, a linha diz que o teto e somado: a pasta nao tem sozinha os 2000
    criar(raiz, 'antes/a.txt', 'a');
    assert.strictEqual(alvoApagar.descrever(['antes', 'grande'], raiz, raiz)[2], 'pasta "grande": a contagem, somada ' +
      'com os alvos acima, parou em ' + teto + ' itens; ate ali, ' + (teto - 1) + ' arquivo(s) em 1 pasta(s), 2 KB');
  } finally { fs.rmSync(raiz, { recursive: true, force: true }); }
});

test('motivo: sem alvo o aviso e o de sempre; com alvo, a secao entra depois do porque, em ASCII', () => {
  const r = { destrutivo: true, motivo: 'rm recursivo ou forcado' };
  const sem = destrutivo.motivo('rm -rf build', r);
  assert.strictEqual(destrutivo.motivo('rm -rf build', r, []), sem);
  assert.strictEqual(destrutivo.motivo('rm -rf build', r, null), sem);
  assert.strictEqual(sem.indexOf('O que ele apagaria'), -1);
  // o nome fora do ASCII sai pelo codigo, nunca dobrado ("acao" seria outra pasta)
  const com = destrutivo.motivo('rm -rf build', r, ['pasta "a\u00e7\u00e3o": 1 arquivo(s)', '  a\u00e7\u00e3o/\u{1f600}.txt']);
  const linhas = com.split('\n');
  const i = linhas.indexOf('Por que barrou: rm recursivo ou forcado.');
  assert.deepStrictEqual(linhas.slice(i + 1, i + 5), ['', 'O que ele apagaria:',
    '  pasta "a\\u00e7\\u00e3o": 1 arquivo(s)', '    a\\u00e7\\u00e3o/\\u{1f600}.txt']);
  assert.ok(/^[\x00-\x7f]*$/.test(com), 'so ASCII');
  // o resto do aviso nao muda: o que vem depois da secao e o que vinha depois do porque
  const semLinhas = sem.split('\n');
  assert.deepStrictEqual(linhas.slice(0, i + 1), semLinhas.slice(0, i + 1));
  assert.deepStrictEqual(linhas.slice(i + 5), semLinhas.slice(i + 1));
  // a linha longa e cortada com marca, para nao parecer um caminho inteiro; a de 300 cabe inteira
  const longa = destrutivo.motivo('rm -rf build', r, ['x'.repeat(301), 'y'.repeat(300)]).split('\n');
  assert.strictEqual(longa[i + 3], '  ' + 'x'.repeat(297) + '...');
  assert.strictEqual(longa[i + 4], '  ' + 'y'.repeat(300));
  // a linha que chegar com tab ou quebra nao abre outra linha no aviso
  const torta = destrutivo.motivo('rm -rf build', r, ['a\tb\nc']).split('\n');
  assert.strictEqual(torta[i + 3], '  a b c');
});

test('portao-destrutivo: o rm -rf barrado mostra o que apagaria; o que nao se le sai sem a lista', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-v1-gate-'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-v1-tmp-'));
  try {
    criar(dir, 'build/a.js', 'abc');
    criar(dir, 'build/b/c.js', 'abcd');
    criar(dir, '.claude/sworn/projeto.json', '{}'); // a raiz do projeto e o dir, tambem com o cwd em build/
    // D899: o registro das pastas de estudo e o do teste, nunca o do ~/.claude de quem roda (com um estudo la, o cwd
    // torto estourava no pastas.executaNoEstudo e o portao liberava); com um estudo registrado aqui, o caminho roda sempre
    const env = Object.assign({}, process.env, { SWORN_TMP: tmp, CLAUDE_CONFIG_DIR: path.join(tmp, 'config') });
    const estudo = path.join(tmp, 'estudo');
    fs.mkdirSync(estudo);
    assert.ok(require('../scripts/lib/pastas.js').registrar(estudo, 'estudo', { sessao: 's-v1' }, env).ok);
    const evento = (comando, ferramenta, cwd) => comum.ganchoEmProcesso('scripts/portao-destrutivo.js', {
      session_id: 's-v1', cwd: cwd, tool_name: ferramenta || 'Bash', tool_input: { command: comando } },
    { env: env, cwd: dir });
    const chamar = (comando, ferramenta, cwd) => {
      const o = evento(comando, ferramenta, cwd === undefined ? dir : cwd);
      const h = o?.hookSpecificOutput;
      assert.ok(h && h.permissionDecision === 'deny', comando + ': devia negar: ' + JSON.stringify(o));
      assert.ok(h.permissionDecisionReason.indexOf('sworn - comando destrutivo barrado (trava 5)') === 0,
        h.permissionDecisionReason);
      return h.permissionDecisionReason;
    };
    const motivo = chamar('rm -rf build');
    assert.ok(motivo.indexOf('O que ele apagaria:\n  pasta "build": 2 arquivo(s) em 2 pasta(s), 7 bytes\n' +
      '    build/a.js\n    build/b/c.js\n') !== -1, motivo);
    const ps = chamar('Remove-Item -Recurse -Force build', 'PowerShell');
    assert.ok(ps.indexOf('pasta "build": 2 arquivo(s)') !== -1, ps);
    // o cwd do comando numa subpasta: o nome resolve contra ele e sai relativo a raiz
    const sub = chamar('rm -rf b', 'Bash', path.join(dir, 'build'));
    assert.ok(sub.indexOf('pasta "build/b": 1 arquivo(s) em 1 pasta(s), 4 bytes') !== -1, sub);
    // o que nao se le sem rodar, e o cwd torto ou ausente (que resolveria a pasta errada): nega igual, sem a lista
    for (const [c, cwd] of [['rm -rf build/*'], ['git reset --hard'], ['rm -rf build && ls'], ['rm -rf build', 7],
      ['rm -rf build', null]]) {
      const m = chamar(c, 'Bash', cwd);
      assert.strictEqual(m.indexOf('O que ele apagaria'), -1, c + ' / ' + cwd + ': ' + m);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// Item 8 do radar (D955): no apagar que passa, quem cita o nome do arquivo de codigo apagado. Busca fixa pelo git, com
// teto, so aviso (additionalContext); qualquer falha sai sem ele e o apagar passa igual.
function gitNoDir(dir, args) {
  const r = require('node:child_process').spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t'].concat(args),
    { cwd: dir, encoding: 'utf8', shell: false, timeout: 20000 });
  assert.strictEqual(r.status, 0, 'git ' + args.join(' ') + ': ' + r.stderr + (r.error ? ' / ' + r.error.message : ''));
}

function repoQueCita() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-i8-'));
  try {
    montarRepoQueCita(dir);
  } catch (err) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw err;
  }
  return dir;
}

// Quem cita lib/util.js: a.js, b.ts, c.md, k.md, lib/outro.js e novo.js (6). Os outros sao o falso parecido.
function montarRepoQueCita(dir) {
  gitNoDir(dir, ['init', '-q', dir]);
  criar(dir, 'lib/util.js', '// util.js junta os ajudantes\nmodule.exports = 1;\n');
  criar(dir, 'lib/outro.js', "require('./util.js');\n");
  criar(dir, 'a.js', "const u = require('./lib/util.js');\n");
  criar(dir, 'b.ts', 'import u from "../lib/util";\n');
  criar(dir, 'c.md', 'O `lib/util.js` junta os ajudantes.\n');
  criar(dir, 'd.js', "require('./myutil.js');\n");
  criar(dir, 'e.js', "require('./util.json');\n");
  criar(dir, 'f.js', "require('./util-extra.js');\n");
  criar(dir, 'g.js', "import m from './myutil';\n");
  criar(dir, 'i.js', "require('./utilxjs');\n"); // o ponto do nome e ponto, nao qualquer letra
  criar(dir, 'j.js', "load('./util.js.map');\n"); // outro arquivo: o nome segue depois do ponto
  criar(dir, 'k.md', 'Veja lib/util.js.\n'); // o ponto final da frase nao tira a citacao
  criar(dir, 'notas.md', 'sem citar nada\n');
  criar(dir, 'leia.md', '# leia\n');
  criar(dir, 'h.js', '// o leia.md explica\n');
  for (let i = 0; i < 6; i++) criar(dir, 'n/p' + i + '.js', '1\n');
  criar(dir, 'n/q.js', [0, 1, 2, 3, 4, 5].map(function (i) { return "require('./p" + i + ".js');\n"; }).join(''));
  gitNoDir(dir, ['add', '-A']);
  gitNoDir(dir, ['-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'base']);
  criar(dir, 'novo.js', "require('./lib/util.js'); // ainda fora do indice\n");
}

const CITAM_UTIL = ['a.js', 'b.ts', 'c.md', 'k.md', 'lib/outro.js', 'novo.js'];

/** A lista de quem cita um nome, lida da linha dele no aviso (sem o "... e mais N arquivo(s)"), ou null sem a linha. */
function citantes(texto, nome) {
  const linha = String(texto).split('\n').find(function (l) { return l.indexOf('  "' + nome + '" e citado em: ') === 0; });
  return linha ? linha.replace(/^.*? e citado em: /, '').replace(/ \.\.\. e mais \d+ arquivo\(s\)$/, '').split(', ')
    .map(function (f) { assert.ok(/^".+"$/.test(f), 'o nome de quem cita sai entre aspas: ' + f); return f.slice(1, -1); })
    : null;
}

test('arquivosDoGitRm: le os nomes do git rm simples; o resto devolve null', () => {
  const g = destrutivo.arquivosDoGitRm;
  assert.deepStrictEqual(g('git rm a.js', 'Bash'), ['a.js']);
  assert.deepStrictEqual(g('git rm -f -- a.js b.py', 'Bash'), ['a.js', 'b.py']);
  assert.deepStrictEqual(g('git rm -rf --quiet lib', 'Bash'), ['lib']);
  assert.deepStrictEqual(g('git rm --ignore-unmatch -q a.js', 'Bash'), ['a.js']);
  assert.deepStrictEqual(g('git.exe rm "a b.js"', 'PowerShell'), ['a b.js']);
  assert.deepStrictEqual(g('git rm -- -x.js', 'Bash'), ['-x.js'], 'depois do -- tudo e nome');
  for (const c of ['git rm -n a.js', 'git rm --dry-run a.js', 'git status', 'git rm', 'git rm a.js && ls',
    'git -C x rm a.js', 'git rm lib/*.js', 'git rm :/a.js', 'echo git rm a.js', '"git" rm a.js', 'git "rm" a.js',
    'rm a.js', 'git rm --pathspec-from-file=x', 'git rm -x a.js', 'cmd /c git rm a.js', 'git add a.js',
    // o --cached tira so do indice: o arquivo fica no disco e quem o cita nao quebra
    'git rm --cached a.js', 'git rm -r --cached lib',
    'git rm ' + Array(22).join('a.js ')]) { // 21 nomes: um a mais que o ALVO_TETO (20) do destrutivo.js
    assert.strictEqual(g(c, 'Bash'), null, c);
  }
});

/**
 * Roda `fn` com a busca do quemCita sem o prazo de 3 s, que mede a maquina: com ela ocupada, o git passava dele e o
 * teste do texto do aviso caia. O relogio para e o git ganha 60 s; o prazo pedido segue conferido. O que acontece
 * quando o prazo acaba tem teste proprio, abaixo.
 */
function semPrazo(fn) {
  const git = require('../scripts/lib/git.js');
  const real = alvoApagar.quemCita;
  const rodarReal = git.rodar;
  const agoraReal = Date.now;
  const prazos = [];
  alvoApagar.quemCita = function (nomes, cwd, raiz) {
    const agora = agoraReal();
    Date.now = function () { return agora; };
    git.rodar = function (dir, args, op) {
      prazos.push(op.timeout);
      return rodarReal(dir, args, Object.assign({}, op, { timeout: 60000 }));
    };
    try { return real(nomes, cwd, raiz); } finally { Date.now = agoraReal; git.rodar = rodarReal; }
  };
  try { fn(); } finally { alvoApagar.quemCita = real; }
  assert.ok(prazos.length > 0, 'nenhuma busca passou por aqui');
  assert.deepStrictEqual(prazos.filter(function (p) { return p !== 3000; }), [], 'o git tem de receber o prazo de 3 s');
}

test('quemCita: lista quem cita o nome do arquivo de codigo apagado, sem ele e sem o falso parecido', () => semPrazo(() => {
  const dir = repoQueCita();
  try {
    const t = alvoApagar.quemCita(['lib/util.js'], dir, dir);
    assert.ok(typeof t === 'string' && /so aviso/.test(t), String(t));
    assert.deepStrictEqual(citantes(t, 'lib/util.js').sort(), CITAM_UTIL);
    // o cwd numa subpasta: o nome resolve contra ele e a lista sai relativa a raiz
    const sub = alvoApagar.quemCita(['util.js'], path.join(dir, 'lib'), dir);
    assert.ok(citantes(sub, 'lib/util.js') && citantes(sub, 'lib/util.js').indexOf('a.js') !== -1, String(sub));
    // dois apagados juntos: o que cita o outro e apagado tambem, entao nao entra
    const par = alvoApagar.quemCita(['lib/util.js', 'lib/outro.js'], dir, dir);
    assert.deepStrictEqual(citantes(par, 'lib/util.js').sort(), CITAM_UTIL.filter(f => f !== 'lib/outro.js'), String(par));
    assert.strictEqual(citantes(par, 'lib/outro.js'), null, String(par));
    // no Windows e no macOS o nome com outra caixa e o mesmo arquivo: ele nao se cita, e a citacao em outra caixa conta
    if (process.platform === 'win32' || process.platform === 'darwin') {
      criar(dir, 'l.js', "require('./LIB/UTIL.JS');\n");
      const caixa = alvoApagar.quemCita(['LIB/util.js'], dir, dir);
      assert.deepStrictEqual(citantes(caixa, 'LIB/util.js').sort(), CITAM_UTIL.concat('l.js').sort(), String(caixa));
      fs.unlinkSync(path.join(dir, 'l.js'));
    }
    // teto de nomes buscados num comando: 6 apagados citados, 5 linhas e a linha do que ficou sem busca
    const NB = alvoApagar.NOMES_BUSCADOS;
    const seis = alvoApagar.quemCita([0, 1, 2, 3, 4, 5].map(function (i) { return 'n/p' + i + '.js'; }), dir, dir);
    assert.strictEqual(seis.split('\n').filter(function (l) { return / e citado em: /.test(l); }).length, NB, seis);
    assert.ok(seis.indexOf('\n  sem busca, porque a busca vai so ate ' + NB + ' nomes por comando (confira com `git grep`): ' +
      '"n/p5.js"') !== -1, seis);
    // o teto conta so o arquivo de codigo que existe: o texto, a pasta e o ausente da frente nao gastam a vez
    const frente = alvoApagar.quemCita(['c.md', 'leia.md', 'notas.md', 'lib', 'sumiu.js', 'lib/util.js'], dir, dir);
    // (o c.md e apagado no mesmo comando: nao entra como quem cita)
    assert.deepStrictEqual(citantes(frente, 'lib/util.js').sort(), CITAM_UTIL.filter(f => f !== 'c.md'), String(frente));
    assert.strictEqual(String(frente).indexOf('sem busca'), -1, String(frente));
    // o que nao e codigo (mesmo citado), a pasta, o ausente, o cwd torto, a lista vazia e quem ninguem cita: sem aviso
    // o cwd relativo resolveria contra a pasta do processo, que pode ser outra: fica sem aviso mesmo achando o arquivo
    // (o processo vai para a pasta-mae do repo: assim o relativo aponta mesmo para ele, no mesmo disco)
    const antes = process.cwd();
    process.chdir(path.dirname(dir));
    try {
      for (const [nomes, cwd] of [[['c.md'], dir], [['leia.md'], dir], [['lib'], dir], [['sumiu.js'], dir],
        [['lib/util.js'], path.basename(dir)], [['lib/util.js'], null], [[], dir], [null, dir], [['d.js'], dir]]) {
        assert.strictEqual(alvoApagar.quemCita(nomes, cwd, dir), null, JSON.stringify([nomes, cwd]));
      }
    } finally {
      process.chdir(antes);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}));

test('quemCita: o nome de rede, que o shell expande ou fora da raiz nem e buscado; o que falha diz que ficou sem busca', () => {
  const dir = repoQueCita();
  const fora = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-i8-fora-'));
  const lstatReal = fs.lstatSync;
  const agoraReal = Date.now;
  const git = require('../scripts/lib/git.js');
  const rodarReal = git.rodar;
  try {
    // o arquivo de mesmo nome fora do projeto: quem cita lib/util.js nao cita ele
    criar(fora, 'util.js', '1\n');
    assert.strictEqual(alvoApagar.quemCita([path.join(fora, 'util.js')], dir, dir), null);
    // o lstat que falha sem ser ENOENT: o nome sai como sem leitura, nunca como "ninguem cita"
    fs.lstatSync = function (p) {
      if (/util\.js$/.test(String(p))) { const e = new Error('negado'); e.code = 'EACCES'; throw e; }
      return lstatReal.apply(fs, arguments);
    };
    const negado = alvoApagar.quemCita(['lib/util.js'], dir, dir);
    fs.lstatSync = lstatReal;
    assert.ok(negado && negado.indexOf('\n  sem busca, porque o arquivo nao abriu para leitura (confira com `git grep`): ' +
      '"lib/util.js"') !== -1, String(negado));
    // o lstat num caminho UNC ja abre a conexao SMB no Windows: o nome de rede nao chega nele
    const lidos = [];
    fs.lstatSync = function (p) { lidos.push(String(p)); return lstatReal.apply(fs, arguments); };
    const rede = alvoApagar.quemCita(['//host/share/x.js', '\\\\host\\share\\y.js', 'lib/*.js', '~/z.js', 'a$b.js'],
      dir, dir);
    fs.lstatSync = lstatReal;
    assert.strictEqual(rede, null);
    assert.deepStrictEqual(lidos, []);
    // o prazo acaba antes da primeira busca: nenhuma linha de citacao, e o aviso diz quantos ficaram sem busca
    let chamadas = 0;
    Date.now = function () { return agoraReal() + (chamadas++ ? 60000 : 0); };
    const tarde = alvoApagar.quemCita(['lib/util.js', 'lib/outro.js'], dir, dir);
    Date.now = agoraReal;
    assert.ok(tarde && tarde.indexOf('\n  sem busca, porque a busca passou de 3 s (confira com `git grep`): ' +
      '"lib/util.js", "lib/outro.js"') !== -1, String(tarde));
    assert.strictEqual(citantes(tarde, 'lib/util.js'), null, tarde);
    // o git que estoura o prazo no meio, ou que falha de outro jeito (a saida acima do teto): sem busca, nunca
    // "ninguem cita"; o git que diz "fora de repositorio" (128): nada a buscar, sem aviso
    const comGit = function (r) {
      git.rodar = function () { return Object.assign({ status: null, stdout: '', stderr: '' }, r); };
      try { return alvoApagar.quemCita(['lib/util.js'], dir, dir); } finally { git.rodar = rodarReal; }
    };
    const lento = comGit({ error: Object.assign(new Error('t'), { code: 'ETIMEDOUT' }) });
    assert.ok(lento && lento.indexOf('\n  sem busca, porque a busca passou de 3 s') !== -1, String(lento));
    const cheio = comGit({ error: Object.assign(new Error('b'), { code: 'ENOBUFS' }) });
    assert.ok(cheio && cheio.indexOf('\n  sem busca, porque o git nao respondeu (confira com `git grep`): "lib/util.js"') !== -1,
      String(cheio));
    assert.ok(String(comGit({ status: 2 })).indexOf('porque o git nao respondeu') !== -1);
    assert.strictEqual(comGit({ status: 128, stderr: 'fatal: not a git repository (or any of the parent directories): .git' }), null);
    // D989: o 128 e todo erro fatal do git; so o "fora de repositorio" e nada a buscar
    // o `.git` que aponta para uma pasta que nao ha tambem diz "not a git repository", e ali havia o que buscar
    const quebrado = comGit({ status: 128, stderr: 'fatal: not a git repository: C:/x/.git/worktrees/y' });
    assert.ok(String(quebrado).indexOf('porque o git nao respondeu') !== -1, String(quebrado));
    const deOutro = comGit({ status: 128, stderr: "fatal: detected dubious ownership in repository at 'x'" });
    assert.ok(String(deOutro).indexOf('porque o git nao respondeu') !== -1, String(deOutro));
    // D989: so com linhas "sem busca", o aviso nao diz que ha quem cite
    for (const so of [negado, tarde, lento, cheio, deOutro]) {
      assert.ok(so.startsWith('sworn: o apagar segue. Nao deu para ver quem cita') && !/citam/.test(so), so);
    }
    // D989: o mesmo arquivo escrito de dois jeitos e uma busca so; o texto do git vem em ingles
    const buscas = [];
    git.rodar = function (cwd, args, opcoes) {
      buscas.push([opcoes.env, opcoes.timeout]);
      return rodarReal(cwd, args, Object.assign({}, opcoes, { timeout: 60000 })); // como no semPrazo: 3 s mede a maquina
    };
    const parado = agoraReal();
    Date.now = function () { return parado; };
    const repetido = alvoApagar.quemCita(['lib/util.js', './lib/util.js', 'lib/../lib/util.js'], dir, dir);
    Date.now = agoraReal;
    git.rodar = rodarReal;
    assert.deepStrictEqual(buscas, [[{ LC_ALL: 'C' }, 3000]]);
    assert.ok(repetido.startsWith('sworn: o apagar segue. Estes arquivos citam'), repetido);
    assert.strictEqual(repetido.split('\n').filter(function (l) { return / e citado em: /.test(l); }).length, 1, repetido);
    assert.strictEqual(comGit({ status: 1 }), null, 'o git grep sai 1 quando ninguem cita');
  } finally {
    fs.lstatSync = lstatReal;
    Date.now = agoraReal;
    git.rodar = rodarReal;
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(fora, { recursive: true, force: true });
  }
});

test('D989: o nome que e so o fim de um nome com acento nao e citacao dele', () => semPrazo(() => {
  const dir = repoQueCita();
  try {
    criar(dir, 'lib/o.js', '1');
    criar(dir, 'lib/a\u00e7\u00e3o.js', '1');
    criar(dir, 'm/acento.js', "require('../lib/a\u00e7\u00e3o.js');\n");
    criar(dir, 'm/certo.js', "require('../lib/o.js');\n");
    criar(dir, 'm/curva.md', 'veja \u201co.js\u201d\n');
    criar(dir, 'm/traco.md', 'o nome\u2014o.js\n');
    criar(dir, 'm/bom.txt', '\ufeffo.js\n');
    criar(dir, 'm/baixa.md', 'veja \u201eo.js\u201c\n');
    criar(dir, 'm/larga.md', '\uff08o.js\uff09\n');
    assert.deepStrictEqual(citantes(alvoApagar.quemCita(['lib/o.js'], dir, dir), 'lib/o.js'),
      ['m/baixa.md', 'm/bom.txt', 'm/certo.js', 'm/curva.md', 'm/larga.md', 'm/traco.md']);
    assert.deepStrictEqual(citantes(alvoApagar.quemCita(['lib/a\u00e7\u00e3o.js'], dir, dir), 'lib/a\u00e7\u00e3o.js'), ['m/acento.js']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}));

test('quemCita: teto de nomes listados, e fora de repositorio git nada', () => semPrazo(() => {
  const dir = repoQueCita();
  const fora = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-i8-fora-'));
  try {
    for (let i = 0; i < 12; i++) criar(dir, 'm/c' + i + '.js', "require('../lib/util.js');\n");
    const t = alvoApagar.quemCita(['lib/util.js'], dir, dir);
    assert.strictEqual(citantes(t, 'lib/util.js').length, alvoApagar.CITANTES_LISTADOS, t);
    const total = CITAM_UTIL.length + 12; // os do repoQueCita e os 12 de m/
    assert.ok(t.endsWith(' ... e mais ' + (total - alvoApagar.CITANTES_LISTADOS) + ' arquivo(s)'), t);
    criar(fora, 'x.js', '1');
    criar(fora, 'y.js', "require('./x.js');\n");
    assert.strictEqual(alvoApagar.quemCita(['x.js'], fora, fora), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(fora, { recursive: true, force: true });
  }
}));

test('portao-destrutivo: o rm e o git rm que passam levam quem cita no additionalContext, sem decidir nada', () => semPrazo(() => {
  const dir = repoQueCita();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-i8-tmp-'));
  try {
    criar(dir, '.claude/sworn/projeto.json', '{}');
    // o apagar de arquivo nomeado so passa dentro do escopo declarado (D785 item 4), com o arquivo limpo no git
    criar(dir, '.claude/sworn/escopo.md', '# Escopo\n**Objetivo:** item 8\n## Dentro\n- lib/**\n- *.js\n- *.md\n');
    const env = Object.assign({}, process.env, { SWORN_TMP: tmp, CLAUDE_CONFIG_DIR: path.join(tmp, 'config') });
    const estudo = path.join(tmp, 'estudo');
    fs.mkdirSync(estudo);
    assert.ok(require('../scripts/lib/pastas.js').registrar(estudo, 'estudo', { sessao: 's-i8' }, env).ok);
    const evento = (comando, ferramenta) => comum.ganchoEmProcesso('scripts/portao-destrutivo.js', {
      session_id: 's-i8', cwd: dir, tool_name: ferramenta || 'Bash', tool_input: { command: comando } },
    { env: env, cwd: dir });
    for (const [c, f] of [['rm lib/util.js'], ['rm -f lib/util.js'], ['git rm lib/util.js'],
      ['Remove-Item lib/util.js', 'PowerShell']]) {
      const o = evento(c, f);
      const h = o && o.hookSpecificOutput;
      assert.ok(h && citantes(h.additionalContext, 'lib/util.js') &&
        citantes(h.additionalContext, 'lib/util.js').indexOf('a.js') !== -1, c + ': ' + JSON.stringify(o));
      assert.strictEqual(h.permissionDecision, undefined, c + ': so aviso, a pergunta normal segue');
    }
    // ninguem cita, ou nao e codigo: o permitir de sempre, sem texto
    for (const c of ['rm d.js', 'rm notas.md', 'git rm notas.md']) {
      const o = evento(c);
      assert.ok(!(o && o.hookSpecificOutput && o.hookSpecificOutput.additionalContext), c + ': ' + JSON.stringify(o));
      assert.ok(!(o && o.hookSpecificOutput && o.hookSpecificOutput.permissionDecision), c + ': ' + JSON.stringify(o));
    }
    // o barrado segue barrado como antes
    const negado = evento('rm -rf lib');
    assert.strictEqual(negado && negado.hookSpecificOutput && negado.hookSpecificOutput.permissionDecision, 'deny',
      JSON.stringify(negado));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}));
