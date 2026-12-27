'use strict';
// Criterio 1 da secao 10: instalacao limpa em maquina sem nada. Nao da para
// ensaiar isso sem montar antes a pasta que vai ao publico - e montar a mao ja
// falhou: em 2026-09-02 o export saiu com 92 arquivos de 95, e os 3 que
// faltavam eram o detector de sanitacao e o teste dele. Quem pegou foi o
// contador de testes, nao a leitura da lista.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const comum = require('./lib/comum.js');
const { spawnSync } = require('node:child_process');
const sanit = require('../scripts/lib/sanitacao.js');
// R3f: os repositorios temporarios assinam com um autor de ensaio, nao com a identidade global da maquina
require('./lib/comum.js').identidadeDeEnsaio();

const RAIZ = path.join(__dirname, '..');
const SCRIPT = path.join(RAIZ, 'scripts', 'exportar.js');

function pasta(nome) { return comum.temporaria('sworn ' + nome + '-'); }

function escrever(dir, rel, conteudo) {
  const alvo = path.join(dir, rel);
  fs.mkdirSync(path.dirname(alvo), { recursive: true });
  fs.writeFileSync(alvo, conteudo, 'utf8');
}

/** Origem de mentira: pequena, com um docs/, um ignorado e um nao rastreado. */
let moldeDaOrigem = null;
function origem() {
  // P4.2: montada uma vez; cada teste leva a sua copia
  if (moldeDaOrigem === null) moldeDaOrigem = montarOrigem();
  const dir = pasta('origem');
  fs.cpSync(moldeDaOrigem, dir, { recursive: true });
  return dir;
}

function montarOrigem() {
  const dir = pasta('origem-molde');
  escrever(dir, 'README.md', '# um\n');
  escrever(dir, path.join('scripts', 'a.js'), 'module.exports = 1;\n');
  escrever(dir, path.join('docs', 'diario.md'), 'segredo de trabalho\n');
  escrever(dir, '.gitignore', 'local.json\n');
  escrever(dir, 'local.json', '{"privado":true}\n');
  spawnSync('git', ['init', '-q'], { cwd: dir, encoding: 'utf8', shell: false });
  spawnSync('git', ['add', '-A'], { cwd: dir, encoding: 'utf8', shell: false });
  spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t' + '@exemplo.com',
    'commit', '-qm', 'inicial'], { cwd: dir, encoding: 'utf8', shell: false });
  // nao rastreado, escrito DEPOIS do commit: e o caso de 2026-09-02
  escrever(dir, path.join('scripts', 'recem-escrito.js'), 'module.exports = 2;\n');
  return dir;
}

function exportar(raiz, destino, extra) {
  return comum.nodeSync(process.execPath,
    [SCRIPT, '--raiz', raiz, '--destino', destino].concat(extra || []),
    // R1: o registro das pastas do sworn fica na pasta de config isolada, nunca na da maquina
    { encoding: 'utf8', timeout: 60000, env: require('./lib/comum.js').ambiente() });
}

function arquivosDe(dir, base, acc) {
  base = base || dir; acc = acc || [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === '.git') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) arquivosDe(p, base, acc);
    else acc.push(path.relative(base, p).replace(/\\/g, '/'));
  }
  return acc.sort();
}

test('exportar: sem --gravar nao escreve nada - so propoe', () => {
  const de = origem();
  const para = path.join(pasta('destino'), 'novo');
  const r = exportar(de, para);
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.ok(/PROPOSTA - nada foi escrito/.test(r.stdout), r.stdout);
  assert.strictEqual(fs.existsSync(para), false, 'a proposta criou pasta: nao pode');
  // A proposta e o que se le antes de gravar: a conta e a lista sao as do auditor.
  const previsto = sanit.superficiePublicavel(de);
  assert.ok(r.stdout.indexOf('\n' + previsto.length + ' arquivos entram no export.') !== -1, r.stdout);
  previsto.forEach((a) => assert.ok(r.stdout.indexOf('\n  ' + a + '\n') !== -1,
    'a proposta nao lista ' + a));
});

test('exportar: sem --destino devolve 2 e explica o uso', () => {
  const r = comum.nodeSync(process.execPath, [SCRIPT], { encoding: 'utf8', timeout: 60000 });
  assert.strictEqual(r.status, 2);
  assert.ok(/uso: node scripts\/exportar\.js/.test(r.stderr), r.stderr);
});

test('exportar: origem que nao e repositorio devolve 2, nunca monta pela metade', () => {
  const r = exportar(pasta('sem git'), path.join(pasta('destino'), 'novo'), ['--gravar']);
  assert.strictEqual(r.status, 2, r.stdout + r.stderr);
  assert.ok(/NAO DEU PARA MEDIR/.test(r.stderr), r.stderr);
});

test('exportar: destino nao vazio e recusado - sobra nao aparece em lista nenhuma', () => {
  const de = origem();
  const para = pasta('destino');
  escrever(para, 'sobra.txt', 'de um export anterior\n');
  const r = exportar(de, para, ['--gravar']);
  assert.strictEqual(r.status, 2);
  assert.ok(/nao esta vazio/.test(r.stderr), r.stderr);
});

/** O caso de 2026-09-02, virado teste: o arquivo escrito e nao adicionado. */
test('exportar: o arquivo NOVO, ainda nao adicionado, entra no export', () => {
  const de = origem();
  const para = path.join(pasta('destino'), 'novo');
  const r = exportar(de, para, ['--gravar']);
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  const dentro = arquivosDe(para);
  assert.ok(dentro.indexOf('scripts/recem-escrito.js') !== -1,
    'o arquivo recem-escrito ficou de fora: e o erro de 92 de 95, outra vez');
});

test('exportar: docs/ e o ignorado NAO vao junto', () => {
  const de = origem();
  const para = path.join(pasta('destino'), 'novo');
  exportar(de, para, ['--gravar']);
  const dentro = arquivosDe(para);
  assert.strictEqual(dentro.filter((a) => a.indexOf('docs/') === 0).length, 0,
    'o diario de trabalho foi para o repositorio publico (D132)');
  assert.strictEqual(dentro.indexOf('local.json'), -1,
    'o arquivo ignorado foi junto - e e assim que o vocabulario privado vazaria');
});

/**
 * A propriedade que sustenta o resto: o montador e o auditor leem a MESMA
 * funcao. Se cada um tivesse a lista dele, poderiam discordar em silencio - o
 * auditor dando limpo sobre um conjunto e o montador copiando outro.
 */
test('exportar: o que foi copiado e EXATAMENTE a superficie que o auditor mede', () => {
  const de = origem();
  const para = path.join(pasta('destino'), 'novo');
  exportar(de, para, ['--gravar']);
  const previsto = sanit.superficiePublicavel(de).slice().sort();
  assert.deepStrictEqual(arquivosDe(para), previsto);
  // A lista bater nao basta: um montador que criasse os arquivos vazios passaria.
  previsto.forEach((rel) => assert.ok(
    fs.readFileSync(path.join(para, rel)).equals(fs.readFileSync(path.join(de, rel))),
    'o arquivo chegou com outro conteudo: ' + rel));
  assert.deepStrictEqual(sanit.superficiePublicavel(para).slice().sort(), previsto,
    'a superficie medida DENTRO do export tem de ser a mesma: senao a auditoria ' +
    'do export mede outra coisa');
});

/**
 * O que `git add` muda aqui e PRECISO, e o ensaio corrigiu a primeira redacao
 * deste teste: ele afirmava que sem o add a superficie sairia vazia, e isso e
 * FALSO - `--others` ja lista o nao rastreado. A mutacao que removeu o add
 * sobreviveu, e quem estava errado era a assercao, nao o codigo.
 *
 * O efeito de verdade e outro: o export sai COM INDICE, pronto para o commit
 * que vem depois - e sem o commit, que e o ato irreversivel e tem dono proprio.
 */
test('exportar: o destino fica com indice pronto, e SEM commit', () => {
  const de = origem();
  const para = path.join(pasta('destino'), 'novo');
  exportar(de, para, ['--gravar']);
  assert.strictEqual(fs.existsSync(path.join(para, '.git')), true, 'faltou o git init');
  assert.strictEqual(sanit.semCommits(para), true,
    'o commit e o ato irreversivel, e ele tem dono proprio - nao e este script');

  const indexado = spawnSync('git', ['diff', '--cached', '--name-only'],
    { cwd: para, encoding: 'utf8', shell: false }).stdout.split(/\r?\n/).filter(Boolean);
  assert.deepStrictEqual(indexado.sort(), arquivosDe(para),
    'o export tem de chegar ao commit com TUDO no indice: se o add faltar, o commit ' +
    'seguinte sai incompleto e ninguem olha a lista de novo');
});

test('exportar: o export recem-montado e auditavel ANTES do primeiro commit', () => {
  const de = origem();
  const para = path.join(pasta('destino'), 'novo');
  const saida = exportar(de, para, ['--gravar']).stdout;
  // A dica e o comando que se copia, e esta pasta tem espaco no nome: sem as aspas ele quebra.
  const dica = 'node "' + path.join(para, 'scripts', 'sanitar.js') + '" --raiz "' + para + '"';
  assert.ok(saida.indexOf(dica) !== -1, saida);
  const r = sanit.auditar(para);
  assert.ok(r !== null, 'auditar devolveu "nao sei" num export que existe e esta pronto');
  assert.strictEqual(r.commits, 0);
  assert.strictEqual(r.limpo, true, JSON.stringify(r.porClasse));
});

test('exportar: a contagem impressa e a de verdade, nao a prevista', () => {
  const de = origem();
  const para = path.join(pasta('destino'), 'novo');
  const r = exportar(de, para, ['--gravar']);
  const m = r.stdout.match(/Copiados: (\d+) de (\d+)/);
  assert.ok(m, r.stdout);
  assert.strictEqual(Number(m[1]), arquivosDe(para).length,
    'o numero impresso tem de ser o que chegou ao disco - foi o contador que pegou o erro de 2026-09-02');
  assert.strictEqual(m[1], m[2]);

  // Onde a prevista e a de verdade coincidem, o teste nao distingue uma da outra.
  // O arquivo que esta no indice e sumiu do disco faz as duas divergirem - e o
  // export incompleto tem de sair 1, nomeando o que faltou.
  const de2 = origem();
  fs.unlinkSync(path.join(de2, 'scripts', 'a.js'));
  const para2 = path.join(pasta('destino'), 'novo');
  const r2 = exportar(de2, para2, ['--gravar']);
  assert.strictEqual(r2.status, 1, r2.stdout + r2.stderr);
  const m2 = r2.stdout.match(/Copiados: (\d+) de (\d+)/);
  assert.ok(m2, r2.stdout);
  assert.strictEqual(Number(m2[1]), arquivosDe(para2).length);
  assert.strictEqual(Number(m2[2]), Number(m2[1]) + 1, 'a prevista conta o que faltou; a copiada, nao');
  assert.ok(/NAO COPIADOS \(1\):\r?\n\s+scripts\/a\.js /.test(r2.stderr), r2.stderr);
});

// F1-C05: superficie vazia dava "Copiados: 0 de 0" e saida 0 - export "bem-sucedido" de nada.
test('exportar: superficie vazia e ERRO (saida 1), nao "0 de 0"; nada e criado', () => {
  const de = pasta('origem-vazia');
  escrever(de, path.join('docs', 'so-isto.md'), 'fora do publico\n');
  spawnSync('git', ['init', '-q'], { cwd: de, encoding: 'utf8', shell: false });
  spawnSync('git', ['add', '-A'], { cwd: de, encoding: 'utf8', shell: false });
  assert.deepStrictEqual(sanit.superficiePublicavel(de), [], 'a fixture precisa ter superficie vazia');
  const para = path.join(pasta('destino'), 'novo');
  const r = exportar(de, para, ['--gravar']);
  assert.strictEqual(r.status, 1, r.stdout + r.stderr);
  assert.ok(/superficie vazia: nada a exportar/.test(r.stderr), r.stderr);
  assert.strictEqual(r.stdout.indexOf('Copiados'), -1, r.stdout);
  assert.strictEqual(fs.existsSync(para), false, 'montou destino para nada');
});

// F3-22: o codigo cru do Node ("ENOENT") nao diz nada a quem le o relatorio.
test('exportar: arquivo que sumiu e nomeado com a causa em portugues', () => {
  const de = origem();
  fs.unlinkSync(path.join(de, 'scripts', 'a.js'));
  const r = exportar(de, path.join(pasta('destino'), 'novo'), ['--gravar']);
  assert.ok(/scripts\/a\.js \(nao existe \(ENOENT\)\)/.test(r.stderr), r.stderr);
});

// Ronda 1 do Passo 8b: o git do destino nao tinha teto de tempo nem retorno
// conferido, e a saida dizia "feitos" com saida 0 mesmo quando o add falhava.
test('exportar: git que falha no destino sai 1 e nao anuncia indice pronto', () => {
  const de = origem();
  const base = pasta('destino');
  const para = path.join(base, 'novo');
  // O indice apontado para uma pasta que nao existe: o ls-files da origem ainda
  // responde, e o `git add` do destino nao tem onde gravar.
  const env = Object.assign({}, process.env,
    { GIT_INDEX_FILE: path.join(base, 'nao-existe', 'index') });
  const r = comum.nodeSync(process.execPath, [SCRIPT, '--raiz', de, '--destino', para, '--gravar'],
    { encoding: 'utf8', timeout: 60000, env: env });
  assert.strictEqual(r.status, 1, r.stdout + r.stderr);
  assert.ok(/Copiados: \d+ de \d+/.test(r.stdout), 'a contagem tem de sair mesmo assim: ' + r.stdout);
  assert.strictEqual(r.stdout.indexOf('feitos'), -1,
    'anunciou o indice pronto sem ele estar: ' + r.stdout);
  // a linha que NOMEIA a falha - a explicacao logo abaixo tambem cita o `git add`
  assert.ok(/O GIT NAO PREPAROU O EXPORT: o `git add` saiu \d+; o git disse: "\S[^\n]*"\n/.test(r.stderr),
    'nao disse qual passo do git falhou: ' + r.stderr);
  // A4-05 (pedido 12, microcopy): sem "INDICE", e o passo seguinte vem depois da causa
  assert.strictEqual(r.stderr.indexOf('INDICE'), -1, r.stderr);
  assert.ok(r.stderr.indexOf('Corrija a causa (a linha acima), apague o destino e rode de novo.') !== -1, r.stderr);
});

test('exportar: todo spawnSync dos scripts tem teto de tempo, como os irmaos do git.js', () => {
  const sem = [];
  const com = [];
  const visitar = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { visitar(p); continue; }
      if (!e.name.endsWith('.js')) continue;
      const rel = path.relative(RAIZ, p).replace(/\\/g, '/');
      const re = /spawnSync\([\s\S]*?\}\s*\)/g;
      let m;
      while ((m = re.exec(fs.readFileSync(p, 'utf8'))) !== null) {
        (/\btimeout\s*:/.test(m[0]) ? com : sem).push(rel);
      }
    }
  };
  visitar(path.join(RAIZ, 'scripts'));
  // F5a: o git do exportar.js passa pelo rodar do lib/git.js, que e o spawn com teto (prazo padrao de 20 s)
  const libGit = fs.readFileSync(path.join(RAIZ, 'scripts', 'lib', 'git.js'), 'utf8');
  assert.ok(libGit.includes('timeout: o.timeout || PRAZO_PADRAO_MS'), 'o spawn do git ficou sem teto');
  assert.ok(fs.readFileSync(path.join(RAIZ, 'scripts', 'exportar.js'), 'utf8').includes('gitLib.rodar(dir, args)'),
    'o git do exportar.js saiu do rodar');
  assert.ok(com.length >= 4, 'o leitor achou so ' + com.length + ' chamadas com teto: ' + com.join(', '));
  assert.deepStrictEqual(sem, [], 'git sem teto de tempo pendura o script sem aviso');
});

// A4-exp-1 (pedido 12, borda): flag sem valor caia calada - `--destino --gravar` montava o export na pasta "--gravar"
// de onde se chamou, e `--raiz --destino x` media a pasta "--destino". Agora e erro de uso, saida 2, nada criado.
test('A4-exp-1: flag sem valor e erro de uso, nunca pasta com nome de flag', () => {
  const de = origem();
  const cwd = pasta('chamada');
  const para = path.join(pasta('destino'), 'novo');
  const casos = [
    [['--raiz', de, '--destino'], /--destino pede um valor/],
    [['--raiz', de, '--destino', ''], /--destino pede um valor/],
    [['--raiz', de, '--destino', '--gravar'], /--destino pede um valor/],
    [['--raiz', '--destino', para, '--gravar'], /--raiz pede um valor/]
  ];
  casos.forEach(([args, re]) => {
    const r = comum.nodeSync(process.execPath, [SCRIPT].concat(args), { cwd: cwd, encoding: 'utf8', timeout: 60000 });
    assert.strictEqual(r.status, 2, args.join(' ') + ': ' + r.stdout + r.stderr);
    assert.ok(re.test(r.stderr) && /uso: node scripts\/exportar\.js/.test(r.stderr), args.join(' ') + ': ' + r.stderr);
    assert.deepStrictEqual(fs.readdirSync(cwd), [], 'criou pasta com nome de flag: ' + fs.readdirSync(cwd));
    assert.strictEqual(fs.existsSync(para), false, args.join(' ') + ': montou mesmo assim');
  });
});

// A4-exp-2 (pedido 12, estados): `vazia()` dava "vazio" a todo erro de leitura e o `mkdirSync` do destino ficava fora
// de try - destino que e arquivo, ou que passa por um, saia com a excecao crua do Node. So ENOENT e destino vazio.
test('A4-exp-2: destino que e arquivo, ou que passa por um, sai 2 com a causa, sem excecao crua', () => {
  const de = origem();
  const base = pasta('destino');
  escrever(base, 'arquivo', 'nao sou pasta\n');
  [path.join(base, 'arquivo'), path.join(base, 'arquivo', 'novo')].forEach((para) => {
    const r = exportar(de, para, ['--gravar']);
    assert.strictEqual(r.status, 2, para + ': ' + r.stdout + r.stderr);
    assert.ok(/NAO DEU PARA MONTAR: .*\(ENOTDIR\)/.test(r.stderr), para + ': ' + r.stderr);
    assert.ok(/Escolha outro --destino/.test(r.stderr), 'sem o passo: ' + r.stderr);
    assert.strictEqual(/\n\s+at /.test(r.stderr), false, 'excecao crua: ' + r.stderr);
    assert.strictEqual(r.stdout.indexOf('Copiados'), -1, r.stdout);
  });
});

// R1 (pedido do dono, 2026-11-12): o export entra no registro das pastas do sworn e sai sozinho depois do push; a
// origem que e um worktree ligado entra junto, ligada a ele.
test('R1: o export e o worktree de origem entram na limpeza do sworn, ligados', () => {
  const pastas = require('../scripts/lib/pastas.js');
  const env = require('./lib/comum.js').ambiente();
  const repo = origem();
  const wt = path.join(pasta('wt'), 'wt');
  spawnSync('git', ['worktree', 'add', '-q', '--detach', wt], { cwd: repo, encoding: 'utf8' });
  const para = path.join(pasta('destino'), 'novo');
  const r = exportar(wt, para, ['--gravar']);
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /entrou na limpeza do sworn: sai sozinho depois do push publicado, e o worktree de origem com ele/);
  const lista = pastas.listar(env);
  const exp = lista.find((x) => x.caminho === fs.realpathSync.native(para));
  const doWt = lista.find((x) => x.caminho === fs.realpathSync.native(wt));
  assert.ok(exp && exp.tipo === 'export', JSON.stringify(lista));
  assert.ok(doWt && doWt.tipo === 'worktree' && doWt.repo === fs.realpathSync.native(repo), JSON.stringify(lista));
  assert.strictEqual(exp.origem, doWt.caminho);
  // controle: a origem que e o proprio repositorio nao entra como worktree
  const para2 = path.join(pasta('destino'), 'novo');
  const r2 = exportar(repo, para2, ['--gravar']);
  assert.match(r2.stdout, /sai sozinho depois do push publicado\./);
  assert.ok(!pastas.listar(env).some((x) => x.caminho === fs.realpathSync.native(repo)));
});

// #130: o arquivo vazio (o disco cheio no meio da gravacao) e o `null` sao JSON quebrado e JSON sem lista, nao "ausente"
test('#111: exportar reprova (saida 2, nada montado) com o vocabulario local ilegivel, vazio, null ou com termo descartado', () => {
  const marca = 'Zq' + 'xwv';
  const ruins = ['{ "termos": [ ' + marca, JSON.stringify({ termos: 'x' }), JSON.stringify({ termos: [{ chave: 'p', padrao: '' }] }),
    '', 'null'];
  for (const conteudo of ruins) {
    const de = origem();
    escrever(de, '.gitignore', 'local.json\n.sanitacao-local.json\n');
    escrever(de, '.sanitacao-local.json', conteudo);
    for (const extra of [[], ['--gravar']]) {
      const para = path.join(pasta('destino'), 'novo');
      const r = exportar(de, para, extra);
      assert.strictEqual(r.status, 2, conteudo + ': ' + r.stdout + r.stderr);
      assert.ok(r.stderr.includes('NAO DEU PARA MONTAR: .sanitacao-local.json'), r.stderr);
      assert.ok(!(r.stdout + r.stderr).includes(marca), r.stderr);
      assert.strictEqual(fs.existsSync(para), false, conteudo);
    }
  }
});

// #126: o vocabulario privado mora fora do git, entao a subpasta e o worktree ligado nao o tem na propria pasta
const MARCA = 'Zq' + 'xwv';
const VOCABULARIO = JSON.stringify({ termos: [{ chave: 'interna', padrao: MARCA, isca: 'x ' + MARCA, controle: 'outra coisa' }] });

/** Origem com o vocabulario ignorado no topo, uma subpasta e um worktree ligado; `onde` diz de onde se exporta. */
function origemComVocabulario(conteudo) {
  const repo = origem();
  escrever(repo, '.gitignore', 'local.json\n.sanitacao-local.json\n');
  escrever(repo, path.join('pacote', 'a.md'), 'fala de ' + MARCA + '\n');
  comum.nodeSync('git', ['add', '-A'], { cwd: repo, encoding: 'utf8' });
  comum.nodeSync('git', ['commit', '-qm', 'pacote'], { cwd: repo, encoding: 'utf8' });
  escrever(repo, '.sanitacao-local.json', conteudo);
  const wt = path.join(pasta('wt'), 'wt');
  comum.nodeSync('git', ['worktree', 'add', '-q', '--detach', wt], { cwd: repo, encoding: 'utf8' });
  assert.ok(fs.existsSync(path.join(wt, 'pacote', 'a.md')), 'a fixture precisa do worktree');
  return { repo: repo, sub: path.join(repo, 'pacote'), wt: wt, subDoWt: path.join(wt, 'pacote') };
}

test('#126: exportar acha o vocabulario da subpasta e do worktree ligado, nao o copia, e imprime o comando que o usa', () => {
  const o = origemComVocabulario(VOCABULARIO);
  for (const [de, onde] of [[o.repo, 'na pasta pedida'], [o.sub, 'no topo do repositorio'],
    [o.wt, 'na copia principal do repositorio'], [o.subDoWt, 'na copia principal do repositorio']]) {
    const para = path.join(pasta('destino'), 'novo');
    const r = exportar(de, para, ['--gravar']);
    assert.strictEqual(r.status, 0, r.stdout + r.stderr);
    assert.ok(r.stdout.includes('Vocabulario local: ' + onde + '.'), r.stdout);
    assert.ok(!(r.stdout + r.stderr).includes(MARCA), 'o termo do dono saiu na tela: ' + r.stdout);
    assert.deepStrictEqual(arquivosDe(para).filter((a) => a.includes('sanitacao-local')), [], 'o vocabulario foi para o export');
    // o comando impresso, como sai: duas vezes (antes do commit e antes do push), e rodado acha o termo no export
    const comandos = r.stdout.match(/node "[^"\n]*sanitar\.js" --raiz "[^"\n]*" --vocabulario "[^"\n]*"/g) || [];
    assert.strictEqual(comandos.length, 2, r.stdout);
    assert.strictEqual(comandos[0], comandos[1]);
    const args = comandos[0].match(/"[^"]*"|--\S+/g).slice(1).map((a) => a.replace(/"/g, ''));
    assert.ok(path.isAbsolute(args[3]), 'o comando tem de valer de qualquer pasta: ' + args[3]);
    assert.strictEqual(fs.realpathSync.native(args[3]), fs.realpathSync.native(path.join(o.repo, '.sanitacao-local.json')));
    const s = comum.nodeSync(process.execPath, [path.join(RAIZ, 'scripts', 'sanitar.js')].concat(args),
      { encoding: 'utf8', timeout: 60000, env: comum.ambiente() });
    assert.strictEqual(s.status, 1, onde + ': ' + s.stdout + s.stderr);
    assert.match(s.stdout, /S1 {2}interna {2}/);
  }
});

test('#126: o vocabulario quebrado reprova o export tambem na subpasta e no worktree ligado', () => {
  const o = origemComVocabulario('{ "termos": [ ' + MARCA);
  for (const de of [o.sub, o.wt]) {
    const para = path.join(pasta('destino'), 'novo');
    const r = exportar(de, para, ['--gravar']);
    assert.strictEqual(r.status, 2, r.stdout + r.stderr);
    assert.ok(r.stderr.includes('NAO DEU PARA MONTAR: .sanitacao-local.json'), r.stderr);
    assert.ok(!(r.stdout + r.stderr).includes(MARCA), r.stderr);
    assert.strictEqual(fs.existsSync(para), false);
  }
});

test('#126: o vocabulario que entraria na superficie (fora do .gitignore) reprova o export, em qualquer pasta e caixa', () => {
  for (const rel of ['.sanitacao-local.json', path.join('pacote', '.sanitacao-local.json'), '.Sanitacao-Local.JSON']) {
    const de = origem();
    escrever(de, rel, VOCABULARIO);
    const para = path.join(pasta('destino'), 'novo');
    const r = exportar(de, para, ['--gravar']);
    assert.strictEqual(r.status, 2, rel + ': ' + r.stdout + r.stderr);
    assert.match(r.stderr, /NAO DEU PARA MONTAR: o vocabulario privado iria junto/);
    assert.ok(r.stderr.includes(rel.replace(/\\/g, '/')) && r.stderr.includes('.gitignore'), r.stderr);
    assert.ok(!(r.stdout + r.stderr).includes(MARCA), r.stderr);
    assert.strictEqual(fs.existsSync(para), false, rel);
  }
});

test('#126: outro vocabulario perto, diferente do usado, e dito; a copia igual nao', () => {
  const o = origemComVocabulario(VOCABULARIO);
  const rodar = () => exportar(o.wt, path.join(pasta('destino'), 'novo'));
  escrever(o.wt, '.sanitacao-local.json', JSON.stringify({ termos: [] }));
  assert.match(rodar().stdout, /AVISO - ha outro \.sanitacao-local\.json, diferente, na copia principal do repositorio, e ele NAO foi usado/);
  escrever(o.wt, '.sanitacao-local.json', VOCABULARIO);
  assert.ok(!/AVISO/.test(rodar().stdout), 'a copia igual nao muda a busca');
});

test('exportar: o destino com separador no fim nao escapa a aspa dos comandos impressos', () => {
  const de = origem();
  const para = path.join(pasta('destino'), 'novo');
  const saida = exportar(de, para + path.sep, ['--gravar']).stdout;
  assert.ok(saida.indexOf('--raiz "' + para + '"') !== -1, saida);
  assert.ok(saida.indexOf(para + path.sep + '"') === -1, saida);
});
