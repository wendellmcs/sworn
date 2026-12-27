'use strict';
// V4 (colheita lote 5, D846): o cartao antes do push, no portao de commit.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const comum = require('./lib/comum.js');
const commit = require('../scripts/lib/commit.js');
const push = require('../scripts/lib/push.js');
const sanitacao = require('../scripts/lib/sanitacao.js');

// o segredo de mentira, montado em execucao: este arquivo tambem e varrido pela sanitacao
const ISCA = 'sk-' + 'ant-api03-' + 'P1q2R3s4T5u6V7w8X9y0Z1a2B3c4';

test('push: o detector acha o git push como o do commit, e a marca so fora de aspas', () => {
  for (const c of ['git push', 'git push origin main', 'git -C pasta push', 'cd a && git push -f origin main',
    'git commit -q -m "x" && git push', 'C:/Git/bin/git.exe push backup master', 'git --no-pager push']) {
    assert.strictEqual(push.ehPush(c), true, c);
  }
  for (const c of ['echo "git push origin main"', 'echo "depois: git push origin main"', 'git pushx', 'git commit -m "git push"', 'git status', '', null, 7]) {
    assert.strictEqual(push.ehPush(c), false, String(c));
  }
  assert.strictEqual(push.visto('git push origin main # sworn: push-visto'), true);
  assert.strictEqual(push.visto('git push origin main #sworn:push-visto'), true);
  assert.strictEqual(push.visto('git push origin "# sworn: push-visto"'), false, 'entre aspas nao e a marca');
  assert.strictEqual(push.visto('git push origin main'), false);
});

// A2-10 (H1): o push se le pelo leitor de shell do commit.js
test('A2-10: o push dentro de bash -c, com opcao global de valor separado e no PowerShell', () => {
  for (const c of ['bash -c "git push origin main"', 'eval git push', 'git --git-dir .git push origin main',
    'git -c a.b=1 -C r push']) {
    assert.strictEqual(push.ehPush(c), true, c);
  }
  assert.strictEqual(push.ehPush("cat <<'EOF'\ngit push origin main\nEOF"), false, 'no heredoc e texto');
  assert.deepStrictEqual(push.argumentos('bash -c "git push origin main"'), ['origin', 'main']);
  assert.deepStrictEqual(push.argumentos('git --git-dir .git push origin main'), ['origin', 'main'], 'o valor da opcao global nao e o remoto');
  assert.deepStrictEqual(push.argumentos("git push origin 'a b' # sworn: push-visto", 'PowerShell'), ['origin', 'a b']);
  assert.deepStrictEqual(push.argumentos('git push origin `\n  main', 'PowerShell'), ['origin', 'main'], 'a continuacao de linha do PowerShell');
  assert.strictEqual(push.visto("git push <<'EOF'\n# sworn: push-visto\nEOF"), false, 'no heredoc nao e a marca');
  assert.strictEqual(push.visto('git push origin main # sworn: push-visto', 'PowerShell'), true);
  assert.strictEqual(commit.pastaDoComando('cd a && git -C b push', undefined, 'push'), 'a/b');
  assert.strictEqual(commit.pastaDoComando('git -C x commit -m y && git push', undefined, 'push'), null, 'o -C do commit nao e a pasta do push');
});

test('push: os argumentos, o remoto, as refspecs e os avisos', () => {
  assert.deepStrictEqual(push.argumentos('git push origin main # sworn: push-visto'), ['origin', 'main']);
  assert.deepStrictEqual(push.argumentos('git push "meu remoto" main && echo ok'), ['meu remoto', 'main']);
  assert.deepStrictEqual(push.argumentos('git push origin main 2>&1'), ['origin', 'main'], 'o redirecionamento nao e refspec');
  assert.deepStrictEqual(push.argumentos('git push origin main > saida.txt'), ['origin', 'main']);
  assert.deepStrictEqual(push.argumentos('git push origin "a > b"'), ['origin', 'a > b'], 'entre aspas o > fica');
  assert.deepStrictEqual(push.ler('git push'), { remoto: null, refs: [], opcoes: [], avisos: [], todos: false });
  const f = push.ler('git push -f -o ci.skip origin main');
  assert.strictEqual(f.remoto, 'origin');
  assert.deepStrictEqual(f.refs, ['main']);
  assert.deepStrictEqual(f.avisos, ['--force: reescreve o historico do remoto'], 'o valor do -o nao e o remoto');
  assert.deepStrictEqual(push.ler('git push --force-with-lease=main origin main').avisos,
    ['--force-with-lease: reescreve o historico do remoto se ele nao mudou']);
  assert.deepStrictEqual(push.ler('git push --force-if-includes origin main').avisos, [], 'sozinho, nao forca');
  // #114: as opcoes curtas agrupadas; do `o` em diante e o valor dele, colado ou na palavra seguinte
  const FORCA = '--force: reescreve o historico do remoto';
  const APAGA = '--delete: apaga o ramo no remoto';
  for (const [c, avisos] of [['-uf origin main', [FORCA]], ['-fu origin main', [FORCA]], ['-qd origin velho', [APAGA]],
    ['-vdf origin velho', [FORCA, APAGA]], ['-fo ci.skip origin main', [FORCA]], ['-ofd origin main', []], ['-qofd origin main', []],
    ['-un origin main', []]]) {
    const g = push.ler('git push ' + c);
    assert.deepStrictEqual([g.avisos, g.remoto], [avisos, 'origin'], c);
  }
  // a opcao longa vale pelo comeco que so ela tem, como no git; o que serve a duas (`--fo`) o git recusa
  for (const [c, avisos] of [['--del origin velho', [APAGA]], ['--dele origin velho', [APAGA]], ['--rece x origin main', []], ['--recu check origin main', []],
    ['--force-w=main origin main', ['--force-with-lease: reescreve o historico do remoto se ele nao mudou']],
    ['--mir origin', ['--mirror: o remoto fica igual a este repositorio, apagando o que so ele tem']], ['--fo origin main', []]]) {
    const g = push.ler('git push ' + c);
    assert.deepStrictEqual([g.avisos, g.remoto], [avisos, 'origin'], c);
  }
  assert.strictEqual(push.ler('git push --bra origin').todos, true);
  const mais = push.ler('git push origin +main');
  assert.deepStrictEqual([mais.avisos, mais.refs], [['+ na refspec: reescreve o historico do remoto naquele ramo'], ['main']]);
  assert.deepStrictEqual(push.ler('git push origin :velho').avisos, [':ramo na refspec: apaga o ramo no remoto']);
  assert.deepStrictEqual(push.ler('git push --delete origin velho').avisos, ['--delete: apaga o ramo no remoto']);
  for (const todos of ['--all', '--branches']) {
    const t = push.ler('git push ' + todos + ' origin');
    assert.deepStrictEqual([t.avisos, t.todos], [['--all/--branches: todos os ramos'], true], todos);
  }
  assert.strictEqual(push.ler('git push --tags origin').todos, true);
  assert.deepStrictEqual(push.ler('git push origin -- -esquisito').refs, ['-esquisito'], 'depois do --, tudo e refspec');
});

test('push: o endereco sai sem usuario nem senha', () => {
  assert.strictEqual(push.semCredencial('https://x-access-token:segredo' + '@' + 'github.com/a/b.git'), 'https://github.com/a/b.git');
  assert.strictEqual(push.semCredencial('https://user@host/r.git\n'), 'https://host/r.git');
  assert.strictEqual(push.semCredencial('https://u:p' + '@' + 'ss' + '@' + 'host/r.git'), 'https://host/r.git', 'o @ na senha tambem sai');
  assert.strictEqual(push.semCredencial('https://host/r' + '@' + 'x.git'), 'https://host/r' + '@' + 'x.git', 'o @ do caminho fica');
  assert.strictEqual(push.semCredencial('git' + '@' + 'github.com:a/b.git'), 'git' + '@' + 'github.com:a/b.git', 'ssh nao tem senha no endereco');
  assert.strictEqual(push.semCredencial('../caminho/local'), '../caminho/local');
});

/** O par que cada `montar` copia: o remoto `nu` e o `dir` ja publicado nele (P4.2: o push do molde roda uma vez so). */
function moldeDoPar(par) {
  const nu = path.join(par, 'nu');
  const dir = path.join(par, 'dir');
  fs.mkdirSync(nu);
  fs.mkdirSync(dir);
  comum.git(nu, ['init', '-q', '--bare', '.']);
  comum.repo(dir, { 'a.txt': 'a\n' });
  comum.git(dir, ['branch', '-M', 'main']);
  comum.git(dir, ['remote', 'add', 'origin', nu]);
  comum.git(dir, ['push', '-q', '-u', 'origin', 'main']);
  comum.git(dir, ['config', '--unset', 'remote.origin.url']);
}

/** Um repositorio com um remoto nu, o primeiro commit ja publicado e `extras` commits locais por publicar. */
function montar(email, extras) {
  const par = comum.doMolde('push', moldeDoPar);
  const nu = path.join(par, 'nu');
  const dir = path.join(par, 'dir');
  // direto no arquivo, sem um processo por chave; na config do git a barra invertida vai dobrada
  fs.appendFileSync(path.join(dir, '.git', 'config'), '[user]\n\temail = ' + email + '\n' +
    '[remote "origin"]\n\turl = ' + nu.replace(/\\/g, '\\\\') + '\n');
  for (const [rel, conteudo, msg] of extras) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), conteudo);
    comum.git(dir, ['add', '-A']);
    comum.git(dir, ['commit', '-q', '-m', msg]);
  }
  return { dir, nu };
}

test('push: o levantamento traz os commits que o remoto nao tem, os arquivos, os autores e a sanitacao', () => {
  const { dir, nu } = montar('ensaio@users.noreply.github.com',
    [['src/b.js', 'b\n', 'segundo'], ['docs/c.md', 'c\n', 'terceiro']]);
  const classes = sanitacao.classes(dir);
  const r = push.levantar(dir, 'git push origin main', classes);
  assert.strictEqual(r.remoto, 'origin');
  assert.strictEqual(r.ramo, 'main');
  assert.strictEqual(r.url, nu);
  assert.deepStrictEqual(r.commits.map(function (c) { return c.texto.trim(); }), ['terceiro', 'segundo']);
  assert.deepStrictEqual(r.arquivos.slice().sort(), ['docs/c.md', 'src/b.js']);
  assert.deepStrictEqual(r.autores, ['ensaio <ensaio@users.noreply.github.com>']);
  assert.deepStrictEqual(r.sanitacao, [], 'noreply e nada no conteudo: limpo');
  assert.deepStrictEqual([r.varridos, r.naoConferidos], [2, []]);
  const c = push.cartao(r);
  assert.match(c, /^sworn - cartao antes do push: confira o que sai antes de publicar\./);
  assert.ok(c.includes('Destino: origin ('), c);
  assert.ok(c.includes('Commits que saem: 2 (pelo que este repositorio sabe do remoto; um git fetch antes atualiza a conta)'), c);
  assert.ok(c.includes('Arquivos: 2'), c);
  assert.ok(c.includes('Autores: 1) ensaio <ensaio@users.noreply.github.com>'), c);
  assert.ok(c.includes('Sanitacao (autores, mensagens, nomes de arquivo e as linhas adicionadas de 2 commit(s)): nada achado.'), c);
  assert.ok(c.endsWith('Mostre este cartao ao dono. Com o sim do dono, repita o mesmo push com "# sworn: push-visto" no fim do comando.'), c);

  // sem remoto no comando, o remoto padrao do ramo decide; o que ja esta no remoto nao sai
  const padrao = push.levantar(dir, 'git push', classes);
  assert.deepStrictEqual([padrao.remoto, padrao.ramo, padrao.commits.length], ['origin', 'main', 2]);
  // o ramo do destino e o da configuracao, nao o nome do ramo local
  comum.git(dir, ['checkout', '-q', '-b', 'trabalho', '--track', 'origin/main']);
  assert.strictEqual(push.levantar(dir, 'git push', classes).ramo, 'main');
  comum.git(dir, ['checkout', '-q', 'main']);
  comum.git(dir, ['push', '-q', 'origin', 'main']);
  const nada = push.levantar(dir, 'git push', classes);
  assert.deepStrictEqual([nada.commits, nada.arquivos], [[], []]);
  assert.ok(push.cartao(nada).includes('Commits que saem: 0 ('));
});

test('push: o nome com acento chega cru, e o conteudo dele e varrido', () => {
  const { dir } = montar('ensaio@users.noreply.github.com', [['ação.txt', 'x\n' + ISCA + '\n', 'acento']]);
  const r = push.levantar(dir, 'git push origin main', sanitacao.classes(dir));
  assert.deepStrictEqual([r.arquivos, r.varridos], [['ação.txt'], 1]);
  assert.deepStrictEqual(r.sanitacao.map(function (a) { return a.arquivo + ':' + a.linha; }), ['ação.txt:2']);
  assert.ok(push.cartao(r).includes('  - acao.txt'), push.cartao(r));
});

test('push: o cartao acusa o e-mail do autor, o termo privado e a mensagem com achado, sem o trecho, e corta as listas longas', () => {
  const extras = [];
  for (let i = 0; i < 7; i++) extras.push(['f' + i + '.txt', 'x\n', 'commit ' + i]);
  extras.push(['nota.txt', 'fala do ProjetoSecreto aqui\n', 'nota do ProjetoSecreto']);
  const { dir } = montar('pessoa' + '@' + 'empresa.com.br', extras);
  fs.writeFileSync(path.join(dir, '.sanitacao-local.json'), JSON.stringify({ termos: [{ chave: 'projeto', nome: 'projeto interno', padrao: 'ProjetoSecreto' }] }));
  const r = push.levantar(dir, 'git push origin main', sanitacao.classes(dir));
  const c = push.cartao(r);
  assert.ok(c.includes('Commits que saem: 8 ('), c);
  assert.ok(c.split('Arquivos:')[0].includes('  ... e mais 3'), 'os commits param em 5: ' + c);
  assert.ok(/Sanitacao \(autores, mensagens, nomes de arquivo e as linhas adicionadas de 8 commit\(s\)\): \d+ achado\(s\), sem o trecho:/.test(c), c);
  assert.ok(c.includes('e-mail no metadado de commit: autor 1 da lista acima'), c);
  assert.ok(c.includes('nota.txt:1'), c);
  assert.ok(c.includes(' (assunto omitido: a mensagem tem achado da sanitacao)'), c);
  assert.ok(!/ProjetoSecreto/.test(c), 'o trecho privado nao entra em parte nenhuma do cartao: ' + c);
});

test('push: o remoto que nao existe, o push de todos os ramos, o endereco com senha e o sem destino', () => {
  const { dir } = montar('ensaio@users.noreply.github.com', [['b.txt', 'b\n', 'b']]);
  const semNome = push.levantar(dir, 'git push outro main', []);
  assert.strictEqual(semNome.commits, null);
  assert.ok(push.cartao(semNome).includes('"outro" nao e um remoto deste repositorio, ou o git nao respondeu (confira com git remote -v)'));
  const semRamo = push.cartao(push.levantar(dir, 'git push origin ramo-que-nao-existe', []));
  assert.ok(semRamo.includes('nao conferidos (o git log nao respondeu; confira se o ramo existe (git branch) e repita o push)'), semRamo);
  for (const todos of ['--all', '--branches']) {
    const c = push.cartao(push.levantar(dir, 'git push ' + todos + ' origin', []));
    assert.ok(c.includes('nao conferidos (o push leva todos os ramos ou tags; publique um ramo por vez para o cartao conferir)'), c);
    assert.ok(c.includes('  - --all/--branches: todos os ramos'), c);
  }
  // a senha do endereco salvo e a do endereco escrito no comando nao saem no cartao
  const noComando = push.cartao(push.levantar(dir, 'git push https://x:segredo456' + '@' + 'exemplo.invalid/r.git main', []));
  assert.ok(!noComando.includes('segredo456'), noComando);
  assert.ok(noComando.includes('Destino: https://exemplo.invalid/r.git, main'), noComando);
  comum.git(dir, ['remote', 'set-url', '--push', 'origin', 'https://x-access-token:segredo123' + '@' + 'exemplo.com/r.git']);
  const salvo = push.cartao(push.levantar(dir, 'git push origin main', []));
  assert.ok(!salvo.includes('segredo123'), salvo);
  assert.ok(salvo.includes('(https://exemplo.com/r.git)'), salvo);
  const vazio = push.cartao(push.levantar(comum.temporaria('sworn-push-fora-'), 'git push', []));
  assert.ok(vazio.includes('Destino: nao achado. Diga o remoto e o ramo no comando (git push origin <ramo>)'), vazio);
  assert.ok(vazio.includes('nao conferidos (sem destino)'), vazio);
});

test('push: sem remoto no comando, valem o --repo, o pushRemote e o pushDefault, na ordem do git', () => {
  for (const [c, remoto] of [['--repo=outro', 'outro'], ['--repo outro', 'outro'], ['--rep=outro', 'outro'], ['--repo=outro origin main', 'origin'],
    ['--repo=a --repo=b', 'b']]) {
    assert.strictEqual(push.ler('git push ' + c).remoto, remoto, c);
  }
  const { dir, nu } = montar('ensaio@users.noreply.github.com', [['b.txt', 'b\n', 'segundo']]);
  comum.git(dir, ['checkout', '-q', '-b', 'trabalho', 'main']);
  comum.git(dir, ['config', 'branch.trabalho.remote', 'origin']);
  comum.git(dir, ['config', 'branch.trabalho.merge', 'refs/heads/main']);
  const destino = function (c) { const r = push.levantar(dir, c || 'git push', []); return [r.remoto, r.ramo, r.commits.length]; };
  assert.deepStrictEqual(destino(), ['origin', 'main', 1]);
  // o fork ainda nao tem nada: saem os dois commits, no ramo de mesmo nome
  comum.git(dir, ['remote', 'add', 'fork', nu]);
  assert.deepStrictEqual(destino('git push --repo=fork'), ['fork', 'trabalho', 2]);
  comum.git(dir, ['config', 'remote.pushDefault', 'fork']);
  assert.deepStrictEqual(destino(), ['fork', 'trabalho', 2]);
  comum.git(dir, ['config', 'branch.trabalho.pushRemote', 'origin']);
  assert.deepStrictEqual(destino(), ['origin', 'main', 1], 'o do ramo vence o geral');
});

test('push: a refspec ":" leva os ramos de mesmo nome, e o --delete nao leva commit', () => {
  for (const c of [':', '+:']) {
    const p = push.ler('git push origin ' + c);
    assert.strictEqual(p.todos, true, c);
    assert.ok(p.avisos.includes(': na refspec: todos os ramos que ja existem no remoto com o mesmo nome'), c);
    assert.ok(!p.avisos.some(function (a) { return /apaga/.test(a); }), c);
  }
  assert.strictEqual(push.ler('git push origin +:velho').avisos.filter(function (a) { return /apaga/.test(a); }).length, 1);
  const { dir } = montar('ensaio@users.noreply.github.com', [['b.txt', 'b\n', 'segundo']]);
  assert.match(push.levantar(dir, 'git push origin :', []).porQue, /leva todos os ramos/);
  for (const c of ['--delete origin main', 'origin --del main','origin -d main', 'origin :main']) {
    const r = push.levantar(dir, 'git push ' + c, []);
    assert.deepStrictEqual([r.commits, r.porQue], [null, 'o push so apaga ramo no remoto'], c);
  }
});

test('push: o git que nao refaz merges so sai no cartao quando o push tem merge', () => {
  const { dir } = montar('ensaio@users.noreply.github.com', [['b.txt', 'b\n', 'segundo']]);
  const git = require('../scripts/lib/git.js');
  const correr = git.correr;
  git.correr = function (cwd, args) { return args.includes('--remerge-diff') ? null : correr.apply(this, arguments); };
  try {
    assert.deepStrictEqual(push.levantar(dir, 'git push origin main', sanitacao.CLASSES_GENERICAS).naoConferidos, []);
  } finally { git.correr = correr; }
});

test('push: com mais de um push no comando, o cartao diz que so confere o primeiro', () => {
  const varios = function (c) { return push.ler(c).avisos.some(function (a) { return /mais de um git push/.test(a); }); };
  assert.strictEqual(varios('git -C a push origin main && git -C b push origin main'), true);
  assert.strictEqual(varios('git push origin main; git status'), false);
});

test('push: a refspec ou o remoto que comeca com "-" nao vira opcao do git', () => {
  const { dir } = montar('ensaio@users.noreply.github.com', [['b.txt', 'b\n', 'b']]);
  const alvo = path.join(dir, 'gravado.txt');
  for (const c of ['git push origin "+--output=' + alvo + '"', 'git push origin -- --output=' + alvo, 'git push -- --output=' + alvo]) {
    const r = push.levantar(dir, c, []);
    assert.strictEqual(r.commits, null, c);
    assert.strictEqual(fs.existsSync(alvo), false, c + ': o git log gravou o arquivo');
    assert.ok(push.cartao(r).includes('o remoto ou um ramo do comando comeca com "-", e o git o leria como opcao; confira esse nome no comando'), c);
  }
});

// Pendencia #83: a varredura le o que sobe (as linhas adicionadas de cada commit), e nao o disco.
test('#83: a linha que um commit adiciona e o seguinte tira aparece no cartao, com o commit, sem o trecho', () => {
  const { dir } = montar('ensaio@users.noreply.github.com',
    [['src/b.js', 'a\n' + ISCA + '\n', 'poe'], ['src/b.js', 'a\n', 'tira']]);
  const r = push.levantar(dir, 'git push origin main', sanitacao.classes(dir));
  const sha = r.commits[1].sha;
  assert.deepStrictEqual(r.sanitacao.map(function (a) { return [a.commit, a.arquivo, a.linha, a.classe]; }), [[sha, 'src/b.js', 2, 'segredo']]);
  assert.deepStrictEqual(r.naoConferidos, []);
  const c = push.cartao(r);
  assert.ok(c.includes('Sanitacao (autores, mensagens, nomes de arquivo e as linhas adicionadas de 2 commit(s)): 1 achado(s), sem o trecho:'), c);
  assert.ok(c.includes('  - segredo, chave ou token: src/b.js:2 (commit ' + sha + ')'), c);
  assert.ok(!c.includes(ISCA) && !c.includes('Nao conferido'), c);
});

test('#83: o binario adicionado sai como nao conferido, com o motivo; o apagado nao', () => {
  const { dir } = montar('ensaio@users.noreply.github.com', [['a b.bin', Buffer.from([1, 0, 2, 0]), 'binario'],
    ['ação.bin', Buffer.from([3, 0, 4, 0]), 'binario com acento']]);
  comum.git(dir, ['rm', '-q', 'a b.bin']);
  comum.git(dir, ['commit', '-q', '-m', 'apaga']);
  const r = push.levantar(dir, 'git push origin main', sanitacao.classes(dir));
  assert.deepStrictEqual(r.naoConferidos.map(function (n) { return [n.commit, n.arquivo]; }),
    [[r.commits[1].sha, 'ação.bin'], [r.commits[2].sha, 'a b.bin']]);
  const c = push.cartao(r);
  assert.ok(c.includes('de 3 commit(s)): nada achado no que foi conferido.'), c);
  assert.ok(c.includes('Nao conferido: 2 (a sanitacao nao leu; confira antes do sim):\n  - commit ' + r.commits[1].sha +
    ', acao.bin: binario para o git, que nao mostra as linhas'), c);
});

test('#83: o diff cortado pelo teto, o prazo vencido e o git que falha saem como nao conferido, nunca como zero', () => {
  const { dir } = montar('ensaio@users.noreply.github.com',
    [['b.txt', ISCA + '\n', 'velho'], ['grande.txt', 'linha comum\n'.repeat(20000), 'grande'], ['c.txt', 'c\n', 'novo']]);
  const classes = sanitacao.classes(dir);
  const levantar = function (tetos) { return push.levantar(dir, 'git push origin main', classes, undefined, tetos); };
  const quais = function (r) {
    return r.naoConferidos.map(function (n) { return r.commits.findIndex(function (c) { return c.sha === n.commit; }); });
  };

  const cortado = levantar({ saida: 100000 });
  assert.deepStrictEqual([quais(cortado), cortado.varridos], [[1, 2], 1], 'o commit cortado no meio e o de tras');
  assert.match(push.cartao(cortado), /linhas adicionadas de 1 dos 3 commit\(s\)\): nada achado no que foi conferido\.\nNao conferido: 2 /);
  assert.match(cortado.naoConferidos[0].porQue, /teto/);

  const semPrazo = levantar({ orcamento: 0 });
  assert.deepStrictEqual([quais(semPrazo), semPrazo.varridos], [[0, 1, 2], 0]);
  assert.match(semPrazo.naoConferidos[0].porQue, /prazo/);

  // sem o blob do commit mais velho o git log -p morre no meio; o que ele ja mostrou conta, o resto fica declarado
  const blob = comum.git(dir, ['rev-parse', 'HEAD:b.txt']);
  fs.renameSync(path.join(dir, '.git', 'objects', blob.slice(0, 2)), path.join(dir, 'objeto-tirado'));
  const falhou = levantar();
  assert.ok(quais(falhou).includes(2), JSON.stringify(falhou.naoConferidos));
  assert.match(falhou.naoConferidos[0].porQue, /git falhou/);
  assert.ok(push.cartao(falhou).includes('nada achado no que foi conferido.'), push.cartao(falhou));
});

test('#83: do merge conta a linha que ele mesmo escreveu, e nao a do outro lado que o remoto ja tem', () => {
  const { dir } = montar('ensaio@users.noreply.github.com', []);
  const gravar = function (rel, conteudo, msg) {
    fs.writeFileSync(path.join(dir, rel), conteudo);
    comum.git(dir, ['add', '-A']);
    comum.git(dir, ['commit', '-q', '-m', msg]);
  };
  comum.git(dir, ['checkout', '-q', '-b', 'trabalho']);
  gravar('a.txt', 'do trabalho\n', 'trabalho');
  comum.git(dir, ['checkout', '-q', 'main']);
  gravar('a.txt', 'do main\n', 'main');
  gravar('publicado.txt', ISCA + '\n', 'ja publicado');
  comum.git(dir, ['push', '-q', 'origin', 'main']);
  comum.git(dir, ['checkout', '-q', 'trabalho']);
  assert.throws(function () { comum.git(dir, ['merge', '-q', 'main']); }, 'o merge devia parar no conflito');
  gravar('a.txt', 'do main\ndo trabalho\n' + ISCA + '\n', 'junta');
  const r = push.levantar(dir, 'git push origin trabalho', sanitacao.classes(dir));
  assert.deepStrictEqual(r.commits.map(function (c) { return c.texto.trim(); }), ['junta', 'trabalho']);
  assert.deepStrictEqual(r.sanitacao.map(function (a) { return [a.commit, a.arquivo, a.linha]; }), [[r.commits[0].sha, 'a.txt', 3]]);
  assert.deepStrictEqual([r.varridos, r.naoConferidos], [2, []]);
});

test('#83: a config do git da maquina nao esconde linha nem arquivo: o primeiro commit, a subpasta e o prefixo', () => {
  const dir = comum.repo(comum.temporaria('sworn-push-raiz-'), { 'raiz.txt': ISCA + '\n', 'sub/x.txt': 'x\n' });
  comum.git(dir, ['branch', '-M', 'main']);
  comum.git(dir, ['remote', 'add', 'origin', path.join(dir, 'nao-existe')]);
  for (const par of [['log.showRoot', 'false'], ['diff.relative', 'true'], ['diff.noprefix', 'true'], ['log.showSignature', 'true'],
    ['color.ui', 'always']]) {
    comum.git(dir, ['config'].concat(par));
  }
  const r = push.levantar(path.join(dir, 'sub'), 'git push origin main', sanitacao.CLASSES_GENERICAS);
  assert.deepStrictEqual(r.sanitacao.filter(function (a) { return a.commit; }).map(function (a) { return a.arquivo + ':' + a.linha; }), ['raiz.txt:1']);
  assert.deepStrictEqual([r.varridos, r.naoConferidos], [1, []]);
  assert.deepStrictEqual(r.arquivos.slice().sort(), ['raiz.txt', 'sub/x.txt']);
});

test('#83: o commit do mesmo comando ainda nao existe, e o cartao diz que nao o conferiu', () => {
  const { dir } = montar('ensaio@users.noreply.github.com', []);
  const c = push.cartao(push.levantar(dir, 'git commit -q -a -m x && git push origin main', sanitacao.classes(dir)));
  assert.ok(c.includes('Nao conferido: 1 (') &&
    c.includes('  - o commit deste mesmo comando ainda nao existe; rode o commit antes e repita o push\n'), c);
});

test('#114: o merge, o cherry-pick, o revert e o pull do mesmo comando tambem saem como nao conferidos, com o que fazer', () => {
  const { dir } = montar('ensaio@users.noreply.github.com', []);
  const naoConferidos = function (comando) {
    return push.levantar(dir, comando, sanitacao.CLASSES_GENERICAS).naoConferidos.map(function (n) { return n.porQue; });
  };
  const frase = function (s) { return 'o ' + s + ' deste mesmo comando ainda nao existe; rode o ' + s + ' antes e repita o push'; };
  for (const s of ['merge', 'cherry-pick', 'revert', 'pull', 'rebase', 'am']) {
    assert.deepStrictEqual(naoConferidos('git ' + s + ' x && git push origin main'), [frase(s)], s);
  }
  assert.deepStrictEqual(naoConferidos('git pull && git commit -m x && git push origin main'), [frase('commit'), frase('pull')]);
  assert.deepStrictEqual(naoConferidos('git fetch && git status && echo "git merge x" && git push origin main'), []);
});

test('#114: o texto UTF-16 com marca de inicio e lido, so nas linhas que o commit poe; sem marca, segue nao conferido', () => {
  const { dir } = montar('ensaio@users.noreply.github.com', []);
  const le = function (s) { return Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(s, 'utf16le')]); };
  const gravar = function (arquivos, msg) {
    for (const nome of Object.keys(arquivos)) fs.writeFileSync(path.join(dir, nome), arquivos[nome]);
    comum.git(dir, ['add', '-A']);
    comum.git(dir, ['commit', '-q', '-m', msg]);
  };
  gravar({ 'velho.ps1': le('antes ' + ISCA + '\r\n') }, 'ja publicado');
  comum.git(dir, ['push', '-q', 'origin', 'main']);
  gravar({ 'velho.ps1': le('antes ' + ISCA + '\r\nnova\r\n'), 'ação le.ps1': le('oi\r\nx ' + ISCA + '\r\n'),
    'be.txt': le('x ' + ISCA + '\n').swap16(), 'limpo.txt': le('nada\n') }, 'le e be');
  gravar({ 'sem-marca.txt': Buffer.from('x ' + ISCA + '\n', 'utf16le'), 'utf32.txt': Buffer.from([0xff, 0xfe, 0, 0, 0x78, 0, 0, 0]),
    'foto.bin': Buffer.from([0xff, 0xfe, 0, 0xd8, 1, 0]) }, 'sem marca');
  comum.git(dir, ['rm', '-q', 'limpo.txt']);
  comum.git(dir, ['commit', '-q', '-m', 'apaga']);
  const r = push.levantar(dir, 'git push origin main', sanitacao.CLASSES_GENERICAS);
  const doisAntes = r.commits[2].sha;
  assert.deepStrictEqual(r.sanitacao.map(function (a) { return [a.commit, a.arquivo, a.linha]; }).sort(),
    [[doisAntes, 'ação le.ps1', 2], [doisAntes, 'be.txt', 1]]);
  assert.deepStrictEqual(r.naoConferidos.map(function (n) { return [n.commit, n.arquivo, n.porQue]; }),
    ['foto.bin', 'sem-marca.txt', 'utf32.txt'].map(function (f) { return [r.commits[1].sha, f, 'binario para o git, que nao mostra as linhas']; }));
  assert.ok(!push.cartao(r).includes(ISCA), push.cartao(r));
  // o binario grande que passa do teto de leitura nao leva junto o commit: so ele fica declarado
  fs.writeFileSync(path.join(dir, 'grande.bin'), Buffer.alloc(300000, 0));
  gravar({}, 'grande');
  const teto = push.levantar(dir, 'git push origin main', sanitacao.CLASSES_GENERICAS, undefined, { saida: 100000 });
  assert.strictEqual(teto.varridos, 4);
  assert.ok(teto.naoConferidos.some(function (n) { return n.arquivo === 'grande.bin'; }), JSON.stringify(teto.naoConferidos));
});

test('#114: no merge, a linha do UTF-16 que ja estava num dos lados nao conta de novo', () => {
  const { dir } = montar('ensaio@users.noreply.github.com', []);
  const gravar = function (linhas, msg) {
    fs.writeFileSync(path.join(dir, 'u.txt'), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(linhas.join('\n'), 'utf16le')]));
    comum.git(dir, ['add', '-A']);
    comum.git(dir, ['commit', '-q', '-m', msg]);
  };
  comum.git(dir, ['checkout', '-q', '-b', 'trabalho']);
  gravar(['do trabalho'], 'trabalho');
  comum.git(dir, ['checkout', '-q', 'main']);
  gravar(['publicada ' + ISCA], 'main');
  comum.git(dir, ['push', '-q', 'origin', 'main']);
  comum.git(dir, ['checkout', '-q', 'trabalho']);
  assert.throws(function () { comum.git(dir, ['merge', '-q', 'main']); }, 'o merge devia parar no conflito');
  gravar(['do trabalho', 'publicada ' + ISCA, 'do merge ' + ISCA], 'junta');
  const r = push.levantar(dir, 'git push origin trabalho', sanitacao.CLASSES_GENERICAS);
  assert.deepStrictEqual(r.sanitacao.map(function (a) { return [a.commit, a.arquivo, a.linha]; }), [[r.commits[0].sha, 'u.txt', 3]]);
  assert.deepStrictEqual(r.naoConferidos, []);
});

test('#114: o nome do arquivo tambem e varrido, e o trecho dele nao sai em nenhuma linha do cartao', () => {
  const { dir } = montar('ensaio@users.noreply.github.com', []);
  // o nome com achado volta como binario (nao conferido) e como arquivo com achado na linha
  fs.writeFileSync(path.join(dir, ISCA + '.bin'), Buffer.from([1, 0, 2, 0]));
  fs.writeFileSync(path.join(dir, 'x-' + ISCA + '.txt'), ISCA + '\n');
  comum.git(dir, ['add', '-A']);
  comum.git(dir, ['commit', '-q', '-m', 'nomes']);
  const r = push.levantar(dir, 'git push origin main', sanitacao.CLASSES_GENERICAS);
  assert.deepStrictEqual(r.sanitacao.map(function (a) { return [a.arquivo, a.linha]; }),
    [[ISCA + '.bin', 0], ['x-' + ISCA + '.txt', 0], ['x-' + ISCA + '.txt', 1]]);
  const c = push.cartao(r);
  assert.ok(!c.includes(ISCA), c);
  assert.ok(c.includes('Sanitacao (autores, mensagens, nomes de arquivo e as linhas adicionadas de 1 commit(s)): 3 achado(s)'), c);
  assert.ok(c.includes('  - ***.bin\n  - x-***.txt\n'), c);
  assert.ok(c.includes('(no nome do arquivo): ***.bin\n') && c.includes(': x-***.txt:1 (commit ' + r.commits[0].sha + ')'), c);
  assert.ok(c.includes('  - commit ' + r.commits[0].sha + ', ***.bin: binario para o git'), c);
  // o acento em dois caracteres (o nome que o macOS grava) casa o termo e tambem sai coberto
  fs.writeFileSync(path.join(dir, 'ac\u0327a\u0303o-secreta.txt'), 'x\n');
  comum.git(dir, ['add', '-A']);
  comum.git(dir, ['commit', '-q', '-m', 'acento']);
  const acento = push.cartao(push.levantar(dir, 'git push origin main', [{ chave: 't', nome: 'termo', padrao: /\u00e7\u00e3o-secreta/g }]));
  assert.ok(acento.includes('  - a***.txt\n') && !acento.includes('secreta'), acento);
});

test('#114: o merge -s ours traz para a lista o arquivo que ele descartou', () => {
  const { dir } = montar('ensaio@users.noreply.github.com', [['b.txt', 'b\n', 'segundo']]);
  comum.git(dir, ['push', '-q', 'origin', 'main']);
  comum.git(dir, ['checkout', '-q', '-b', 'trabalho', 'HEAD~1']);
  fs.writeFileSync(path.join(dir, 'c.txt'), 'c\n');
  comum.git(dir, ['add', '-A']);
  comum.git(dir, ['commit', '-q', '-m', 'trabalho']);
  comum.git(dir, ['merge', '-q', '-s', 'ours', '-m', 'descarta', 'main']);
  const r = push.levantar(dir, 'git push origin trabalho', sanitacao.CLASSES_GENERICAS);
  assert.deepStrictEqual(r.arquivos.slice().sort(), ['b.txt', 'c.txt']);
  assert.deepStrictEqual(r.naoConferidos, []);

  // o git que nao responde uma das duas listas sai no cartao, nunca como lista inteira
  const git = require('../scripts/lib/git.js');
  const semResposta = function (opcao) {
    const correr = git.correr;
    git.correr = function (cwd, args) { return args.includes(opcao) && args.includes('--name-only') ? null : correr.apply(this, arguments); };
    try { return push.levantar(dir, 'git push origin trabalho', sanitacao.CLASSES_GENERICAS); } finally { git.correr = correr; }
  };
  const antigo = push.cartao(semResposta('--remerge-diff'));
  assert.ok(antigo.includes('Arquivos: 1\n') && antigo.includes('  - o que os merges descartaram: o git nao refez os merges (git anterior ao 2.35, ou passou do prazo ou do tamanho)\n'), antigo);
  const semNomes = push.cartao(semResposta('--cc'));
  assert.ok(semNomes.includes('  - os nomes dos arquivos: o git nao os listou\n') &&
    semNomes.includes('Sanitacao (autores, mensagens e as linhas'), semNomes);
});

test('push: o arquivo que so o commit de merge escreveu entra na lista, uma vez; o que o remoto ja tem, nao', () => {
  const { dir } = montar('ensaio@users.noreply.github.com', []);
  const gravar = function (rel, conteudo) {
    fs.writeFileSync(path.join(dir, rel), conteudo);
    comum.git(dir, ['add', '-A']);
  };
  comum.git(dir, ['checkout', '-q', '-b', 'trabalho']);
  gravar('b.txt', 'b\n');
  comum.git(dir, ['commit', '-q', '-m', 'trabalho']);
  comum.git(dir, ['checkout', '-q', 'main']);
  gravar('publicado.txt', 'p\n');
  comum.git(dir, ['commit', '-q', '-m', 'publicado']);
  comum.git(dir, ['push', '-q', 'origin', 'main']);
  comum.git(dir, ['checkout', '-q', 'trabalho']);
  comum.git(dir, ['merge', '-q', '--no-ff', '--no-commit', 'main']);
  gravar('só do merge.txt', 'm\n');
  gravar('b.txt', 'b do merge\n');
  comum.git(dir, ['commit', '-q', '-m', 'junta']);
  const r = push.levantar(dir, 'git push origin trabalho', sanitacao.classes(dir));
  assert.deepStrictEqual(r.commits.map(function (c) { return c.texto.trim(); }), ['junta', 'trabalho']);
  assert.deepStrictEqual(r.arquivos.slice().sort(), ['b.txt', 'só do merge.txt']);
});

test('push: o aviso do commit do mesmo comando vem antes dos binarios, e o corte da lista nao o esconde', () => {
  const { dir } = montar('ensaio@users.noreply.github.com', []);
  for (let i = 0; i < 8; i++) fs.writeFileSync(path.join(dir, 'foto' + i + '.bin'), Buffer.from([i, 0, 2, 0]));
  comum.git(dir, ['add', '-A']);
  comum.git(dir, ['commit', '-q', '-m', 'fotos']);
  const classes = sanitacao.classes(dir);
  const c = push.cartao(push.levantar(dir, 'git commit -q -a -m x && git push origin main', classes));
  assert.ok(c.includes('Nao conferido: 9 (a sanitacao nao leu; confira antes do sim):\n  - o commit deste mesmo comando ainda nao existe'), c);
  const so = push.cartao(push.levantar(dir, 'git push origin main', classes));
  assert.ok(so.includes('Nao conferido: 8 (') && !so.includes('deste mesmo comando'), so);
});

const PROJETO = { versaoConfig: 1, marchaPadrao: 'padrao', marchas: { rapida: ['**/*.md'] } };

/** O projeto.json do sworn no repositorio, para o portao rodar; devolve o caminho dele. */
function comProjeto(dir) {
  const pj = path.join(dir, '.claude', 'sworn', 'projeto.json');
  fs.mkdirSync(path.dirname(pj), { recursive: true });
  fs.writeFileSync(pj, JSON.stringify(PROJETO));
  return pj;
}

function portao(dir, comando, env) {
  return comum.ganchoComoProcesso('scripts/portao-commit.js', {
    session_id: 'P', cwd: dir, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: comando }
  }, { env: env });
}

function negou(r) {
  return !!(r.json && r.json.hookSpecificOutput && r.json.hookSpecificOutput.permissionDecision === 'deny');
}

function motivoDe(r) {
  return r.json && r.json.hookSpecificOutput ? String(r.json.hookSpecificOutput.permissionDecisionReason || '') : '';
}

/** O portao saiu inteiro (status 0) e nao negou: um gancho que quebra tambem nao nega, e nao pode passar por "passou". */
function passou(r, rotulo) {
  assert.strictEqual(r.status, 0, rotulo + ': ' + r.stderr);
  assert.strictEqual(negou(r), false, rotulo + ': ' + motivoDe(r));
}

test('push: de ponta, o portao nega o push com o cartao e passa com a marca', () => {
  const env = comum.ambiente({ SWORN_TMP: comum.temporaria('sworn-push-tmp-') });
  const { dir } = montar('ensaio@users.noreply.github.com', [['b.txt', 'b\n', 'segundo']]);
  const pj = comProjeto(dir);

  const r = portao(dir, 'git push origin main', env);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.ok(negou(r), 'o push devia ser negado com o cartao');
  assert.ok(motivoDe(r).includes('Commits que saem: 1 ('), motivoDe(r));
  assert.ok(motivoDe(r).includes('  - b.txt'), motivoDe(r));
  const contadores = JSON.parse(fs.readFileSync(path.join(env.SWORN_TMP, 'sworn', 'P.json'), 'utf8')).contadores;
  assert.strictEqual(contadores.push_sem_cartao, 1, 'o push segurado conta no uso (#92)');

  for (const c of ['git push origin main # sworn: push-visto', 'git status', 'git log --oneline -1']) passou(portao(dir, c, env), c);
  // o projeto.json se procura a partir da pasta do processo: sem ele ali, o portao nao roda, mesmo com o -C apontando
  // para um repositorio que tem
  passou(portao(comum.temporaria('sworn-push-cwd-'), 'git -C "' + dir + '" push origin main', env), 'sem projeto.json na pasta do processo');
  // com o portao rodando, o cartao e o do repositorio do -C, nao o da pasta do processo
  const outro = montar('ensaio@users.noreply.github.com', [['c.txt', 'c\n', 'terceiro']]).dir;
  const doC = motivoDe(portao(dir, 'git -C "' + outro + '" push origin main', env));
  assert.ok(doC.includes('  - c.txt') && !doC.includes('  - b.txt'), doC);

  fs.writeFileSync(pj, JSON.stringify(Object.assign({ portaoCommit: false }, PROJETO)));
  passou(portao(dir, 'git push origin main', env), 'portaoCommit false desliga o cartao');
  fs.unlinkSync(pj);
  passou(portao(dir, 'git push origin main', env), 'sem projeto.json, nada');
});

test('push: o commit e o push no mesmo comando passam pelos dois portoes, o do commit primeiro', () => {
  const tmp = comum.temporaria('sworn-push-tmp-');
  const env = comum.ambiente({ SWORN_TMP: tmp });
  const { dir } = montar('ensaio@users.noreply.github.com', []);
  comProjeto(dir);
  fs.writeFileSync(path.join(dir, 'x.js'), 'x\n');
  fs.mkdirSync(path.join(tmp, 'sworn'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'sworn', 'P.json'), JSON.stringify({ arquivosTocados: [path.join(dir, 'x.js')] }));

  const ambos = portao(dir, 'git add x.js && git commit -q -m x && git push origin main', env);
  assert.ok(negou(ambos));
  assert.ok(motivoDe(ambos).includes('"x.js"') && motivoDe(ambos).includes('/sworn:review'), 'o portao do commit nega antes: ' + motivoDe(ambos));
  assert.ok(!motivoDe(ambos).includes('cartao antes do push'), motivoDe(ambos));
  const soPush = portao(dir, 'git add x.js && git commit -q -m x # sworn: sem-revisao\ngit push origin main', env);
  assert.ok(negou(soPush));
  assert.ok(motivoDe(soPush).includes('cartao antes do push'), motivoDe(soPush));
  passou(portao(dir, 'git commit -q -m x # sworn: sem-revisao\ngit push origin main # sworn: push-visto', env), 'as duas marcas');
});

/** A forma que o Git Bash escreve para uma pasta do Windows: `C:\a\b` vira `/c/a/b`. So pasta com letra de disco. */
function doGitBash(p) {
  assert.match(p, /^[A-Za-z]:\\/, 'doGitBash so converte pasta com letra de disco: ' + p);
  return '/' + p[0].toLowerCase() + p.slice(2).replace(/\\/g, '/');
}

// H12d: o `cd /c/...` do Git Bash e a pasta do Windows; o path.resolve sozinho a lia como `C:\c\...`, e o cartao dizia
// que o remoto nao existia, e o portao do commit procurava o repositorio na pasta errada.
test('push: o cd do Git Bash (/c/...) antes do push e do commit e a pasta do Windows', { skip: process.platform !== 'win32' && 'so no Windows' }, () => {
  const tmp = comum.temporaria('sworn-push-tmp-');
  const env = comum.ambiente({ SWORN_TMP: tmp });
  const { dir } = montar('ensaio@users.noreply.github.com', [['b.txt', 'b\n', 'segundo']]);
  comProjeto(dir);
  const outro = montar('ensaio@users.noreply.github.com', [['c.txt', 'c\n', 'terceiro']]).dir;

  // com aspas: a temporaria do sistema pode ter espaco (o perfil do usuario)
  const doCd = motivoDe(portao(dir, 'cd "' + doGitBash(outro) + '"; git push -q origin main', env));
  assert.ok(doCd.includes('  - c.txt') && !doCd.includes('  - b.txt'), doCd);
  assert.ok(!doCd.includes('nao e um remoto deste repositorio'), doCd);

  // o portao do commit cobra so o arquivo tocado no repositorio do cd, nao o do repositorio da pasta do processo
  fs.writeFileSync(path.join(outro, 'x.js'), 'x\n');
  fs.writeFileSync(path.join(dir, 'y.js'), 'y\n');
  fs.mkdirSync(path.join(tmp, 'sworn'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'sworn', 'P.json'), JSON.stringify({ arquivosTocados: [path.join(outro, 'x.js'), path.join(dir, 'y.js')] }));
  // #59 (D1030): os dois repositorios do teste moram na pasta temporaria do sistema, e o de ensaio dela nao pede
  // revisao; com a temporaria apontada para outra pasta, o do cd e um repositorio comum, e o commit dele segue cobrado
  const foraDaTemporaria = comum.ambiente({ SWORN_TMP: tmp, TEMP: tmp, TMP: tmp, TMPDIR: tmp });
  const commit = portao(dir, 'cd "' + doGitBash(outro) + '"; git add x.js && git commit -q -m x', foraDaTemporaria);
  assert.ok(negou(commit), 'o commit no repositorio do cd devia cobrar a revisao do x.js');
  assert.ok(motivoDe(commit).includes('/x.js"') && !motivoDe(commit).includes('y.js'), motivoDe(commit));
});

test('#111: vocabulario local ilegivel ou com termo descartado sai no cartao em 1 linha, sem o conteudo; ausente e inteiro nao', () => {
  const env = comum.ambiente({ SWORN_TMP: comum.temporaria('sworn-push-tmp-') });
  const { dir } = montar('ensaio@users.noreply.github.com', [['b.txt', 'b\n', 'segundo']]);
  comProjeto(dir);
  const vocab = path.join(dir, '.sanitacao-local.json');
  const marca = 'Zq' + 'xwv';
  const cartaoCom = function (conteudo) {
    if (conteudo !== null) fs.writeFileSync(vocab, conteudo);
    const m = motivoDe(portao(dir, 'git push origin main', env));
    assert.ok(m.includes('cartao antes do push'), m);
    return m;
  };
  const quantas = function (m) { return m.split('.sanitacao-local.json').length - 1; };
  assert.strictEqual(quantas(cartaoCom(null)), 0, 'ausente: silencio');
  assert.strictEqual(quantas(cartaoCom(JSON.stringify({ termos: [{ chave: 'p', padrao: marca }] }))), 0, 'inteiro: silencio');
  const quebrado = cartaoCom('{\n"termos": [\n{"padrao": ' + marca + '}]}');
  assert.strictEqual(quantas(quebrado), 1, quebrado);
  assert.ok(quebrado.includes('  - .sanitacao-local.json nao foi lido (o arquivo nao e JSON valido (SyntaxError: o JSON quebra ' +
    'perto da linha 3; corrija essa linha)): a busca rodou so com os padroes gerais'), quebrado);
  assert.ok(!quebrado.includes(marca), quebrado);
  const descartado = cartaoCom(JSON.stringify({ termos: [{ chave: marca, padrao: marca + '(' }, { chave: marca, padrao: '' }] }));
  assert.strictEqual(quantas(descartado), 1, descartado);
  // #130: a linha inteira, com o motivo de cada termo
  assert.ok(descartado.includes('  - .sanitacao-local.json: 2 termo(s) nao lido(s) (o "padrao" nao e uma expressao regular valida (SyntaxError: Unterminated group); sem "padrao"): a busca rodou sem esse(s) termo(s)\n'), descartado);
  assert.ok(!descartado.includes(marca), descartado);
});

// #125: o cartao le o repositorio que o push publica, tambem quando ele vem apontado a mao
test('#125: o cartao do push segue o --git-dir, o --work-tree e o GIT_DIR, e diz quando nao sabe o repositorio', () => {
  const env = comum.ambiente({ SWORN_TMP: comum.temporaria('sworn-push-tmp-') });
  const { dir } = montar('ensaio@users.noreply.github.com', [['b.txt', 'b\n', 'segundo']]);
  comProjeto(dir);
  const outro = montar('ensaio@users.noreply.github.com', [['c.txt', 'c\n', 'terceiro']]).dir;
  const g = path.join(outro, '.git');
  for (const c of [
    'git --git-dir="' + g + '" push origin main',
    'git --git-dir="' + g + '" --work-tree="' + dir + '" push origin main',
    'GIT_DIR="' + g + '" git push origin main'
  ]) {
    const m = motivoDe(portao(dir, c, env));
    assert.ok(m.includes('  - c.txt') && !m.includes('  - b.txt'), c + '\n' + m);
  }
  const some = motivoDe(portao(dir, 'git --git-dir="' + path.join(dir, 'nao-ha') + '" push origin main', env));
  assert.ok(some.includes('nao conferidos (nao deu para saber qual repositorio este push publica'), some);
});

// #126: o vocabulario do dono fica fora do git; da subpasta ou da copia ligada, o cartao tem de acha-lo
test('#126: o cartao do push usa o vocabulario da copia principal quando a pasta do projeto nao o tem', () => {
  const env = comum.ambiente({ SWORN_TMP: comum.temporaria('sworn-push-tmp-') });
  const { dir } = montar('ensaio@users.noreply.github.com', []);
  const marca = 'Zq' + 'xwv';
  fs.writeFileSync(path.join(dir, '.sanitacao-local.json'), JSON.stringify({ termos: [{ chave: 'p', nome: 'termo do dono', padrao: marca }] }));
  const ligada = path.join(comum.temporaria('sworn-push-ligada-'), 'l');
  comum.git(dir, ['worktree', 'add', '-q', '-b', 'lado', ligada]);
  comProjeto(ligada);
  fs.writeFileSync(path.join(ligada, 'd.txt'), marca + '\n');
  comum.git(ligada, ['add', 'd.txt']);
  comum.git(ligada, ['commit', '-q', '-m', 'quarto']);
  const m = motivoDe(portao(ligada, 'git push origin lado', env));
  assert.ok(m.includes('termo do dono: d.txt:1'), m);
  // dois vocabularios diferentes: vale o da pasta, e o cartao diz que ha outro
  fs.writeFileSync(path.join(ligada, '.sanitacao-local.json'), JSON.stringify({ termos: [] }));
  const dois = motivoDe(portao(ligada, 'git push origin lado', env));
  assert.ok(dois.includes('NAO foi usado') && !dois.includes(marca), dois);
});
