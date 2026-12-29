'use strict';
// Pendencia #98: o desfeito sem palavras (scripts/lib/desfeito.js). A fiacao com os ganchos esta no fim do
// test/fiacao.test.js; aqui, o que conta e o que nao conta como desfeito pelo dono.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const comum = require('./lib/comum.js');
const estado = require('../scripts/lib/estado.js');
const desfeito = require('../scripts/lib/desfeito.js');
const git = require('../scripts/lib/git.js');

const SESSAO = 'd';

/** Um repositorio com um.js e dois.js no commit, a IA editou um.js. `fn` recebe a pasta e os atalhos. */
function comEdicao(nome, fn) {
  const antes = process.env.SWORN_TMP;
  const escreverErro = process.stderr.write;
  const dir = comum.pasta('desfeito-' + nome);
  let erro = '';
  process.env.SWORN_TMP = comum.pasta('desfeito-tmp-' + nome);
  process.stderr.write = function (t) { erro += String(t); return true; };
  try {
    comum.repo(dir, { 'um.js': 'um\n', 'dois.js': 'dois\n', '.gitignore': 'fora.js\n' });
    const gravar = function (rel, texto) { fs.writeFileSync(path.join(dir, rel), texto); };
    const p = {
      dir: dir, gravar: gravar, git: function () { return comum.git(dir, Array.from(arguments)); },
      editar: function (rel, texto) {
        gravar(rel, texto);
        desfeito.anotar({ session_id: SESSAO, cwd: dir, tool_name: 'Edit', tool_input: { file_path: path.join(dir, rel) } });
      },
      shell: function (comando) {
        desfeito.anotar({ session_id: SESSAO, cwd: dir, tool_name: 'Bash', tool_input: { command: comando } });
      },
      avisar: function () { return desfeito.avisar({ session_id: SESSAO, cwd: dir }); }
    };
    p.editar('um.js', 'mudado\n');
    fn(p);
  } finally {
    process.stderr.write = escreverErro;
    if (antes === undefined) delete process.env.SWORN_TMP; else process.env.SWORN_TMP = antes;
  }
  return erro;
}

test('#98: o arquivo que voltou ao commit avisa uma vez, com o nome; a edicao de pe e a mexida do dono nao', () => {
  comEdicao('volta', (p) => {
    p.editar('dois.js', 'mudado 2\n');
    p.gravar('dois.js', 'o dono mexeu por cima\n');
    assert.strictEqual(p.avisar(), null);
    p.gravar('um.js', 'um\n');
    const aviso = p.avisar();
    assert.match(aviso, /"um\.js"/);
    assert.ok(aviso.indexOf('dois.js') === -1 && /^[\x20-\x7e\n]*$/.test(aviso), aviso);
    assert.strictEqual(p.avisar(), null, 'uma vez so');
    p.gravar('dois.js', 'dois\n');
    assert.match(p.avisar(), /"dois\.js"/, 'o que ficou de pe segue anotado');
  });
});

test('#98: a propria IA desfaz por edicao ou por comando: nao conta', () => {
  comEdicao('ia-edita', (p) => { p.editar('um.js', 'um\n'); assert.strictEqual(p.avisar(), null); });
  comEdicao('ia-comando', (p) => { p.git('checkout', '--', 'um.js'); p.shell('git checkout -- um.js'); assert.strictEqual(p.avisar(), null); });
  // a IA ja deixou o texto do commit; o git so regravou o arquivo com CRLF
  comEdicao('ia-crlf', (p) => {
    p.editar('um.js', 'um\n');
    p.git('config', '--replace-all', 'core.autocrlf', 'true');
    fs.unlinkSync(path.join(p.dir, 'um.js'));
    p.git('checkout', '--', 'um.js');
    assert.strictEqual(fs.readFileSync(path.join(p.dir, 'um.js'), 'utf8'), 'um\r\n');
    assert.strictEqual(p.avisar(), null);
  });
});

test('#98: stash, commit e troca de ramo fora da IA esvaziam a lista; os da IA so atualizam a foto', () => {
  comEdicao('stash', (p) => { p.git('stash', 'push', '-q'); assert.strictEqual(p.avisar(), null); });
  comEdicao('ramo', (p) => {
    p.git('checkout', '-q', '-b', 'outro');
    p.git('checkout', '-q', '--', 'um.js');
    assert.strictEqual(p.avisar(), null);
  });
  comEdicao('commit', (p) => {
    p.git('commit', '-q', '--allow-empty', '-m', 'x');
    p.gravar('um.js', 'um\n');
    assert.strictEqual(p.avisar(), null);
  });
  comEdicao('commit-da-ia', (p) => {
    p.git('commit', '-q', '--allow-empty', '-m', 'x');
    p.shell('git commit --allow-empty -m x');
    p.gravar('um.js', 'um\n');
    assert.match(p.avisar(), /"um\.js"/, 'depois do commit da IA, o desfeito do dono segue contando');
  });
});

test('#98: arquivo ignorado, fora do git, projeto sem git e a chave desligada nao avisam', () => {
  comEdicao('ignorado', (p) => {
    p.gravar('um.js', 'um\n');
    p.avisar();
    p.editar('fora.js', 'a\n');
    p.gravar('fora.js', 'b\n');
    p.editar('novo.js', 'a\n');
    p.gravar('novo.js', 'b\n');
    assert.strictEqual(p.avisar(), null);
  });
  comEdicao('desligada', (p) => {
    fs.mkdirSync(path.join(p.dir, '.claude', 'sworn'), { recursive: true });
    p.gravar('.claude/sworn/projeto.json', '{"sugerirAprender": false}');
    p.gravar('um.js', 'um\n');
    assert.strictEqual(p.avisar(), null);
  });
  const solta = comum.temporaria('sworn-desfeito-sem-git-');
  fs.writeFileSync(path.join(solta, 'a.js'), 'a\n');
  comEdicao('sem-git', () => {
    desfeito.anotar({ session_id: 'solta', cwd: solta, tool_name: 'Write', tool_input: { file_path: path.join(solta, 'a.js') } });
    assert.strictEqual(estado.ler('solta').desfeito, undefined);
  });
});

test('#98: o git que nao responde sai no stderr e nao derruba o gancho', () => {
  const erro = comEdicao('sem-resposta', (p) => {
    fs.renameSync(path.join(p.dir, '.git'), path.join(p.dir, 'git-guardado'));
    assert.strictEqual(p.avisar(), null);
  });
  assert.match(erro, /nao foi conferido se o dono desfez a mudanca da IA em "um\.js" \(Error: o git nao respondeu\).*git status/);
});

// ── revisao cega ──────────────────────────────────────────────────────────

const editarEm = (cwd, caminho) => desfeito.anotar({ session_id: SESSAO, cwd: cwd, tool_name: 'Edit', tool_input: { file_path: caminho } });

test('o comando de fundo com git esvazia a lista: o que ele restaurar depois nao e do dono', () => {
  comEdicao('fundo', (p) => {
    desfeito.anotar({ session_id: SESSAO, cwd: p.dir, tool_name: 'Bash',
      tool_input: { command: 'sleep 5; git checkout -- um.js', run_in_background: true } });
    p.git('checkout', '--', 'um.js');
    assert.strictEqual(p.avisar(), null);
  });
});

test('a edicao em outro projeto da mesma sessao tambem e anotada', () => {
  comEdicao('dois-repos', (p) => {
    const outro = comum.pasta('desfeito-outro-repo');
    comum.repo(outro, { 'b.js': 'b\n' });
    fs.writeFileSync(path.join(outro, 'b.js'), 'mudado\n');
    editarEm(outro, path.join(outro, 'b.js'));
    fs.writeFileSync(path.join(outro, 'b.js'), 'b\n');
    assert.match(p.avisar(), /"b\.js"/);
  });
});

test('o commit no repositorio aninhado nao passa por desfeito', () => {
  comEdicao('aninhado', (p) => {
    const dentro = path.join(p.dir, 'dentro');
    fs.mkdirSync(dentro);
    comum.repo(dentro, { 'c.js': 'c\n' });
    fs.writeFileSync(path.join(dentro, 'c.js'), 'mudado\n');
    editarEm(p.dir, path.join(dentro, 'c.js'));
    fs.writeFileSync(path.join(dentro, 'c.js'), 'ajustado pelo dono\n');
    comum.git(dentro, ['commit', '-qam', 'do dono']);
    assert.strictEqual(p.avisar(), null);
  });
});

test('duas anotacoes juntas nao se apagam', () => {
  comEdicao('juntas', (p) => {
    estado.alterar(SESSAO, (s) => { delete s.desfeito; return s; });
    const original = estado.alterar;
    let dentro = false;
    estado.alterar = function (id, fn) {
      if (!dentro) { dentro = true; p.editar('um.js', 'mudado de novo\n'); }
      return original(id, fn);
    };
    try { p.editar('dois.js', 'mudado 2\n'); } finally { estado.alterar = original; }
    p.gravar('um.js', 'um\n');
    p.gravar('dois.js', 'dois\n');
    const aviso = p.avisar();
    assert.match(aviso, /"um\.js"/);
    assert.match(aviso, /"dois\.js"/);
  });
});

test('o comando que so le nao leva a culpa pelo que o dono desfez no meio do turno', () => {
  comEdicao('so-le', (p) => {
    p.gravar('um.js', 'um\n');
    p.shell('ls');
    assert.match(p.avisar(), /"um\.js"/);
  });
});

test('o git que falha no comando nao apaga a lista; no aviso, a falha sai uma vez so', () => {
  const guardar = (p, fn) => {
    fs.renameSync(path.join(p.dir, '.git'), path.join(p.dir, 'git-guardado'));
    try { fn(); } finally { fs.renameSync(path.join(p.dir, 'git-guardado'), path.join(p.dir, '.git')); }
  };
  const calada = comEdicao('falha-no-comando', (p) => {
    guardar(p, () => p.shell('git add -A'));
    p.gravar('um.js', 'um\n');
    assert.match(p.avisar(), /"um\.js"/);
  });
  assert.match(calada, /nao foi conferido.*"um\.js"/, 'a foto que nao se tirou sai no stderr');
  const erro = comEdicao('falha-no-aviso', (p) => {
    guardar(p, () => { p.avisar(); p.avisar(); });
  });
  assert.strictEqual((erro.match(/nao foi conferido/g) || []).length, 1, erro);
});

test('com a correcao desligada, a edicao nem e anotada', () => {
  comEdicao('desligada-antes', (p) => {
    estado.alterar(SESSAO, (s) => { delete s.desfeito; return s; });
    fs.mkdirSync(path.join(p.dir, '.claude', 'sworn'), { recursive: true });
    p.gravar('.claude/sworn/projeto.json', '{"sugerirAprender": false}');
    p.editar('dois.js', 'mudado 2\n');
    assert.strictEqual(estado.ler(SESSAO).desfeito, undefined);
  });
});

test('o comando de fundo sem a palavra git tambem esvazia a lista, marcado pela ferramenta ou solto com &', () => {
  const formas = [{ command: 'sleep 5; bash scripts/restaurar.sh', run_in_background: true }, { command: 'bash scripts/restaurar.sh &' }];
  for (const entrada of formas) {
    comEdicao('fundo-sem-git', (p) => {
      desfeito.anotar({ session_id: SESSAO, cwd: p.dir, tool_name: 'Bash', tool_input: entrada });
      p.git('checkout', '--', 'um.js');
      assert.strictEqual(p.avisar(), null, entrada.command);
    });
  }
});

test('o comando do PowerShell que so le tambem nao leva a culpa; o que grava ou encadeia, sim', () => {
  for (const [comando, avisa] of [['Get-ChildItem', true], ['Get-Content "dois.js" -Tail 5', true],
    ['Get-Content x.txt | Set-Content um.js', false], ['Get-ChildItem; ./restaurar.ps1', false], ['./restaurar.ps1', false]]) {
    comEdicao('ps-le', (p) => {
      p.gravar('um.js', 'um\n');
      desfeito.anotar({ session_id: SESSAO, cwd: p.dir, tool_name: 'PowerShell', tool_input: { command: comando } });
      assert.strictEqual(p.avisar() !== null, avisa, comando);
    });
  }
});

test('a edicao depois do commit do dono leva a foto de agora, nao a do arquivo vizinho', () => {
  comEdicao('foto-nova', (p) => {
    p.git('commit', '-q', '--allow-empty', '-m', 'do dono');
    p.editar('dois.js', 'mudado 2\n');
    p.gravar('dois.js', 'dois\n');
    assert.match(p.avisar(), /"dois\.js"/);
  });
});

test('o & entre aspas, no comentario e o de chamada do PowerShell nao sao comando de fundo; os outros sao', () => {
  const casos = [
    ['Bash', 'git commit -m "ajusta b & c" dois.js', false], ['Bash', "grep 'a & b' dois.js", false],
    ['Bash', 'touch x # a & b', false], ['Bash', 'curl http://x/?a=1\\&b=2', false], ['Bash', 'npm test 2>&1 && git status', false],
    ['PowerShell', '& .\\testar.ps1', false], ['PowerShell', 'cd x; & "C:\\y\\testar.ps1"\n& a.ps1', false],
    ['Bash', 'npm start &', true], ['Bash', '(sleep 5; make) & git status', true], ['Bash', 'node "a b.js"& ls', true],
    ['Bash', "bash -c 'npm start &'", true], ['Bash', "cat <<EOF\ndon't\nEOF\nnpm start & echo 'x'", true],
    ['PowerShell', 'npm start &', true], ['PowerShell', 'Start-Process npm', true]
  ];
  for (const [ferramenta, comando, fica] of casos) {
    assert.strictEqual(desfeito.ficaRodando({ tool_name: ferramenta, tool_input: { command: comando } }), fica, comando);
  }
  comEdicao('e-comercial', (p) => {
    p.shell('git commit -m "ajusta b & c" dois.js');
    p.gravar('um.js', 'um\n');
    assert.match(p.avisar(), /"um\.js"/);
  });
});

test('o PowerShell de duas linhas nao passa por so de leitura', () => {
  comEdicao('ps-duas-linhas', (p) => {
    p.gravar('um.js', 'um\n');
    desfeito.anotar({ session_id: SESSAO, cwd: p.dir, tool_name: 'PowerShell', tool_input: { command: 'Get-Location\n./restaurar.ps1' } });
    assert.strictEqual(p.avisar(), null);
  });
  comEdicao('ps-quebra-no-fim', (p) => {
    p.gravar('um.js', 'um\n');
    desfeito.anotar({ session_id: SESSAO, cwd: p.dir, tool_name: 'PowerShell', tool_input: { command: 'Get-Location\n' } });
    assert.match(p.avisar(), /"um\.js"/);
  });
});

test('a edicao com o git falhando num arquivo ja anotado diz no stderr que ele saiu da conta', () => {
  const erro = comEdicao('edita-falha-diz', (p) => {
    fs.renameSync(path.join(p.dir, '.git'), path.join(p.dir, 'git-guardado'));
    p.editar('um.js', 'mudado de novo\n');
    p.editar('dois.js', 'mudado 2\n'); // sem anotacao de antes: pode ser um projeto sem git, e nada se diz
  });
  assert.strictEqual((erro.match(/nao foi conferido/g) || []).length, 1, erro);
  assert.match(erro, /"um\.js"/);
});

test('a foto lida do disco e, letra por letra, a que o git da; o que ela nao entende fica para o git', () => {
  const dir = comum.pasta('desfeito-foto');
  const casa = path.join(dir, 'casa');
  fs.mkdirSync(casa);
  comum.repo(casa, { 'a.js': 'a\n', 'sub/b.js': 'b\n' });
  const doGit = (p) => git.correr(p, ['rev-parse', 'HEAD', '--glob=refs/stas[h]', '--symbolic-full-name', 'HEAD']);
  const igual = (p, caso) => assert.strictEqual(desfeito.fotoDoDisco(p), doGit(p), caso);
  igual(casa, 'ramo solto');
  igual(path.join(casa, 'sub'), 'subpasta');
  comum.git(casa, ['checkout', '-q', '-b', 'fix/com-barra']);
  igual(casa, 'ramo com barra');
  fs.writeFileSync(path.join(casa, 'a.js'), 'mudado\n');
  comum.git(casa, ['stash']);
  igual(casa, 'com stash');
  comum.git(casa, ['pack-refs', '--all']);
  igual(casa, 'refs empacotadas');
  comum.git(casa, ['worktree', 'add', '-q', '-b', 'outro', path.join(dir, 'copia')]);
  assert.strictEqual(desfeito.fotoDoDisco(path.join(dir, 'copia')), undefined, 'worktree');
  comum.git(casa, ['commit', '-q', '--allow-empty', '-m', 'depois']);
  igual(casa, 'o solto vale mais que o empacotado');
  comum.git(casa, ['checkout', '-q', '--detach']);
  igual(casa, 'HEAD solto');
  assert.strictEqual(desfeito.fotoDoDisco(dir), undefined, 'fora de repositorio');
  // o que ela nao resolve volta undefined, e a `foto` pergunta ao git
  const semCommit = path.join(dir, 'novo');
  fs.mkdirSync(semCommit);
  comum.git(semCommit, ['init', '-q']);
  assert.strictEqual(desfeito.fotoDoDisco(semCommit), undefined, 'ramo sem commit');
  const doRamo = path.join(casa, '.git', 'refs', 'heads', 'torto');
  fs.writeFileSync(path.join(casa, '.git', 'HEAD'), 'ref: refs/heads/torto\n');
  fs.writeFileSync(doRamo, 'ref: refs/heads/outro\n');
  assert.strictEqual(desfeito.fotoDoDisco(casa), undefined, 'ramo que aponta para outro');
  fs.unlinkSync(doRamo);
  fs.writeFileSync(path.join(casa, '.git', 'HEAD'), 'lixo\n');
  assert.strictEqual(desfeito.fotoDoDisco(casa), undefined, 'HEAD torto');
  const antes = process.env.GIT_DIR;
  process.env.GIT_DIR = path.join(casa, '.git');
  fs.writeFileSync(path.join(casa, '.git', 'HEAD'), 'ref: refs/heads/outro\n');
  try { assert.strictEqual(desfeito.fotoDoDisco(casa), undefined, 'GIT_DIR no ambiente'); } finally {
    if (antes === undefined) delete process.env.GIT_DIR; else process.env.GIT_DIR = antes;
  }
});

test('a edicao com o git falhando tira a anotacao velha do arquivo: o que a IA desfez nao passa por do dono', () => {
  comEdicao('edita-sem-git', (p) => {
    fs.renameSync(path.join(p.dir, '.git'), path.join(p.dir, 'git-guardado'));
    try { p.editar('um.js', 'um\n'); } finally { fs.renameSync(path.join(p.dir, 'git-guardado'), path.join(p.dir, '.git')); }
    assert.strictEqual(p.avisar(), null);
  });
});
