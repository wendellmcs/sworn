'use strict';
// Bloco V (D426/D437): a tarefa agendada que traz `vigia/novidades.md` do ramo `claude/vigia` para o disco.
// SEM rede: o "remote backup" e um repositorio bare em pasta temporaria. Cada teste monta o seu.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const comum = require('./lib/comum.js');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'vigia-puxar.js');
const IDENT = ['-c', 'user.name=t', '-c', 'user.email=t@t'];

function git(cwd, args) {
  const r = spawnSync('git', args, { cwd: cwd, encoding: 'utf8', shell: false, windowsHide: true });
  assert.strictEqual(r.status, 0, 'git ' + args.join(' ') + ' falhou: ' + r.stderr);
  return r.stdout;
}

/** Caminho real normalizado (expande nome curto 8.3 do Windows; compara sem diferenca de caixa ou barra). */
function real(p) {
  return path.resolve(fs.realpathSync.native(p)).toLowerCase();
}

function paraBarra(p) {
  return p.replace(/\\/g, '/');
}

/** Confere que a pasta e a raiz dela mesma (um git em pasta errada ja commitou no repo pai uma vez). */
function ehRaizDeSi(dir) {
  const topo = git(dir, ['rev-parse', '--show-toplevel']).trim();
  assert.strictEqual(real(topo), real(dir), 'o repo temporario nao e ele mesmo: ' + topo);
}

/**
 * Monta bare + trabalho (publica o ramo claude/vigia com o conteudo, se houver) + repo do dono (remote
 * backup apontando para o bare). Devolve { base, bare, dono, dest }.
 */
function cenario(nome, conteudo) {
  // P4.2: um molde por conteudo; os 10 processos de git rodam uma vez para cada, nao uma vez por teste
  if (!montadores.has(conteudo)) montadores.set(conteudo, function (dir) { montarCenario(dir, conteudo); });
  const base = comum.doMolde('vigiapx-' + nome, montadores.get(conteudo));
  const bare = path.join(base, 'bare.git');
  const dono = path.join(base, 'dono');
  fs.appendFileSync(path.join(dono, '.git', 'config'), '[remote "backup"]\n\turl = ' + paraBarra(bare) +
    '\n\tfetch = +refs/heads/*:refs/remotes/backup/*\n');
  return { base: base, bare: bare, dono: dono, dest: path.join(base, 'destino') };
}

const montadores = new Map();

function montarCenario(base, conteudo) {
  const bare = path.join(base, 'bare.git');
  const trabalho = path.join(base, 'trabalho');
  const dono = path.join(base, 'dono');
  fs.mkdirSync(bare);
  git(bare, ['init', '--bare', '-q']);
  const gitDirBare = git(bare, ['rev-parse', '--absolute-git-dir']).trim();
  assert.strictEqual(real(gitDirBare), real(bare), 'o bare temporario nao e ele mesmo: ' + gitDirBare);
  fs.mkdirSync(trabalho);
  git(trabalho, ['init', '-q']);
  ehRaizDeSi(trabalho);
  if (conteudo !== null) {
    git(trabalho, ['checkout', '-q', '-b', 'claude/vigia']);
    fs.mkdirSync(path.join(trabalho, 'vigia'));
    fs.writeFileSync(path.join(trabalho, 'vigia', 'novidades.md'), conteudo, 'utf8');
    git(trabalho, ['add', '.']);
    git(trabalho, IDENT.concat(['commit', '-q', '-m', 'novidade']));
    git(trabalho, ['push', '-q', paraBarra(bare), 'claude/vigia']);
  }
  fs.mkdirSync(dono);
  git(dono, ['init', '-q']);
  ehRaizDeSi(dono);
}

// F1g (s372): no processo do teste, com o ambiente dele, como o spawnSync herdava
function puxar(args) {
  return comum.scriptComoProcesso(SCRIPT, args, { env: Object.assign({}, process.env) });
}

function lerBusca(dest) {
  return JSON.parse(fs.readFileSync(path.join(dest, 'ultima-busca.json'), 'utf8'));
}

const RELATORIO = 'semana: 2026-10-05\n\n# Novidades\n\n- Cartão novo\n';

test('sucesso: grava novidades.md (com acento intacto) e ultima-busca ok:true, exit 0', () => {
  const c = cenario('ok', RELATORIO);
  try {
    const r = puxar(['--repo', c.dono, '--destino', c.dest]);
    assert.strictEqual(r.status, 0, r.stderr + r.stdout);
    assert.ok(/^vigia: novidade de 2026-10-05 gravada em .*novidades\.md\r?\n$/.test(r.stdout), r.stdout);
    assert.ok(/^[\x20-\x7E\r\n]*$/.test(r.stdout), 'stdout nao e ASCII: ' + JSON.stringify(r.stdout));
    assert.strictEqual(fs.readFileSync(path.join(c.dest, 'novidades.md'), 'utf8'), RELATORIO);
    assert.ok(!fs.existsSync(path.join(c.dest, 'novidades.md.tmp')), 'sobrou o temporario');
    const b = lerBusca(c.dest);
    assert.deepStrictEqual(Object.keys(b).sort(), ['motivo', 'ok', 'quando', 'semana']);
    assert.strictEqual(b.ok, true);
    assert.strictEqual(b.motivo, null);
    assert.strictEqual(b.semana, '2026-10-05');
    assert.ok(Math.abs(Date.now() - Date.parse(b.quando)) < 120000, b.quando);
  } finally { fs.rmSync(c.base, { recursive: true, force: true }); }
});

test('sucesso troca a novidade antiga pela nova (atomico) quando o ramo avanca', () => {
  const c = cenario('troca', RELATORIO);
  try {
    assert.strictEqual(puxar(['--repo', c.dono, '--destino', c.dest]).status, 0);
    const trabalho = path.join(c.base, 'trabalho');
    fs.writeFileSync(path.join(trabalho, 'vigia', 'novidades.md'), 'semana: 2026-10-12\n\nOutra\n', 'utf8');
    git(trabalho, ['add', '.']);
    git(trabalho, IDENT.concat(['commit', '-q', '-m', 'outra']));
    git(trabalho, ['push', '-q', paraBarra(c.bare), 'claude/vigia']);
    const r = puxar(['--repo', c.dono, '--destino', c.dest]);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.strictEqual(fs.readFileSync(path.join(c.dest, 'novidades.md'), 'utf8'), 'semana: 2026-10-12\n\nOutra\n');
    assert.strictEqual(lerBusca(c.dest).semana, '2026-10-12');
  } finally { fs.rmSync(c.base, { recursive: true, force: true }); }
});

test('opcoes --remote, --ramo e --arquivo mudam de onde se puxa', () => {
  const c = cenario('opcoes', RELATORIO);
  try {
    git(c.dono, ['remote', 'rename', 'backup', 'outro']);
    // com os padroes falha (nao ha remote backup); com as opcoes funciona
    assert.strictEqual(puxar(['--repo', c.dono, '--destino', c.dest, '--espera', '0']).status, 1);
    const r = puxar(['--repo', c.dono, '--destino', c.dest, '--remote', 'outro', '--ramo', 'claude/vigia', '--arquivo', 'vigia/novidades.md']);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.strictEqual(fs.readFileSync(path.join(c.dest, 'novidades.md'), 'utf8'), RELATORIO);
  } finally { fs.rmSync(c.base, { recursive: true, force: true }); }
});

test('ramo inexistente: exit 1, ultima-busca ok:false, novidades.md anterior intacto', () => {
  const c = cenario('sem-ramo', null);
  try {
    fs.mkdirSync(c.dest, { recursive: true });
    fs.writeFileSync(path.join(c.dest, 'novidades.md'), 'semana: 2026-09-28\n\nantiga\n', 'utf8');
    const r = puxar(['--repo', c.dono, '--destino', c.dest, '--espera', '0']);
    assert.strictEqual(r.status, 1, r.stdout + r.stderr);
    // A7 (pedido 12, R1 :78 microcopy): a falha diz o que ficou como estava e o passo, nao so o motivo do git
    assert.ok(/^vigia: busca falhou \(.+\)\. A novidade que ja estava no disco nao mudou; corrija a causa e rode de novo\.\r?\n$/
      .test(r.stderr), r.stderr);
    assert.ok(/^[\x20-\x7E\r\n]*$/.test(r.stderr), 'stderr nao e ASCII: ' + JSON.stringify(r.stderr));
    assert.strictEqual(fs.readFileSync(path.join(c.dest, 'novidades.md'), 'utf8'), 'semana: 2026-09-28\n\nantiga\n');
    const b = lerBusca(c.dest);
    assert.strictEqual(b.ok, false);
    assert.ok(typeof b.motivo === 'string' && b.motivo.length > 0, JSON.stringify(b));
    // H11a (D909): o fetch que falha tentou 3 vezes antes de desistir, e o motivo diz
    assert.ok(/ \(3 tentativas\)$/.test(b.motivo), b.motivo);
    assert.strictEqual(b.semana, null);
  } finally { fs.rmSync(c.base, { recursive: true, force: true }); }
});

test('arquivo do ramo sem a linha semana: exit 1 e nao sobrescreve o que ja estava', () => {
  const c = cenario('sem-semana', '# relatorio sem a linha de semana\n\ntexto\n');
  try {
    fs.mkdirSync(c.dest, { recursive: true });
    fs.writeFileSync(path.join(c.dest, 'novidades.md'), 'semana: 2026-09-28\n\nantiga\n', 'utf8');
    const r = puxar(['--repo', c.dono, '--destino', c.dest]);
    assert.strictEqual(r.status, 1, r.stdout + r.stderr);
    assert.ok(/semana/.test(r.stderr), r.stderr);
    assert.strictEqual(fs.readFileSync(path.join(c.dest, 'novidades.md'), 'utf8'), 'semana: 2026-09-28\n\nantiga\n');
    assert.ok(!fs.existsSync(path.join(c.dest, 'novidades.md.tmp')));
    assert.strictEqual(lerBusca(c.dest).ok, false);
  } finally { fs.rmSync(c.base, { recursive: true, force: true }); }
});

test('arquivo inexistente no ramo: exit 1 sem criar novidades.md', () => {
  const c = cenario('sem-arquivo', RELATORIO);
  try {
    const r = puxar(['--repo', c.dono, '--destino', c.dest, '--arquivo', 'vigia/nao-existe.md']);
    assert.strictEqual(r.status, 1, r.stdout + r.stderr);
    assert.ok(!fs.existsSync(path.join(c.dest, 'novidades.md')));
    assert.strictEqual(lerBusca(c.dest).ok, false);
  } finally { fs.rmSync(c.base, { recursive: true, force: true }); }
});

test('H11a: --espera fora de 0 a 600 e erro de uso, exit 2, nada gravado', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-vigiapx-espera-'));
  try {
    const dest = path.join(base, 'destino');
    for (const v of ['601', '-1', '1.5', 'x', '1000', '1e2', '0x10', '']) {
      const r = puxar(['--repo', base, '--destino', dest, '--espera', v]);
      assert.strictEqual(r.status, 2, v + ': ' + r.stdout + r.stderr);
      assert.ok(/--espera/.test(r.stderr), r.stderr);
    }
    assert.ok(!fs.existsSync(dest), 'criou o destino com --espera invalido');
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('sem --repo: uso no stderr, exit 2, nada gravado', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-vigiapx-uso-'));
  try {
    const dest = path.join(base, 'destino');
    const r = puxar(['--destino', dest]);
    assert.strictEqual(r.status, 2, r.stdout + r.stderr);
    assert.ok(/--repo/.test(r.stderr) && /[Uu]so/.test(r.stderr), r.stderr);
    assert.ok(!fs.existsSync(dest), 'criou o destino sem --repo');
    // --repo sem valor (seguido de outra opcao) tambem e falta
    assert.strictEqual(puxar(['--repo', '--destino', dest]).status, 2);
    assert.ok(!fs.existsSync(dest));
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

// A7 (pedido 12, R1 :34 borda): flag presente com valor vazio, no fim da linha ou seguida de outra flag virava o padrao
// sem aviso: `--destino ''` gravava na pasta do vigia, e o radar chama com `--destino <pasta do vigia>/radar`.
test('A7: flag presente sem valor e erro de uso que diz qual, exit 2, nada gravado nem no padrao', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-vigiapx-flag-'));
  try {
    const padrao = path.join(base, 'padrao');
    const d = path.join(base, 'destino');
    const casos = [
      [['--repo', base, '--destino', ''], '--destino'], [['--repo', base, '--destino'], '--destino'],
      [['--repo', base, '--destino', '--ramo', 'claude/radar'], '--destino'], [['--repo', base, '--remote', ''], '--remote'],
      [['--repo', base, '--ramo'], '--ramo'], [['--repo', base, '--arquivo', '--destino', d], '--arquivo'],
      [['--repo', ''], '--repo'], [['--repo'], '--repo']
    ];
    for (const [args, flag] of casos) {
      // cwd na pasta temporaria: um conserto quebrado que leia a flag seguinte como pasta grava ali, nao no repositorio
      const r = comum.scriptComoProcesso(SCRIPT, args, {
        cwd: base, env: Object.assign({}, process.env, { SWORN_VIGIA: padrao })
      });
      assert.ok(!fs.existsSync(path.join(base, '--ramo')), JSON.stringify(args) + ' gravou na pasta "--ramo"');
      assert.strictEqual(r.status, 2, JSON.stringify(args) + ' -> ' + r.stdout + r.stderr);
      assert.ok(r.stderr.indexOf('vigia: ' + flag + ' pede um valor.\nuso: node vigia-puxar.js --repo ') === 0,
        JSON.stringify(args) + ' -> ' + r.stderr);
      assert.ok(!fs.existsSync(padrao) && !fs.existsSync(d), JSON.stringify(args) + ' gravou');
    }
    // A7-06: --remote e --ramo vao soltos ao git fetch; com "-" na frente o git leria opcao
    for (const flag of ['--remote', '--ramo']) {
      const r = comum.scriptComoProcesso(SCRIPT, ['--repo', base, flag, '-upload-pack=x', '--destino', d], {
        cwd: base, env: Object.assign({}, process.env, { SWORN_VIGIA: padrao })
      });
      assert.strictEqual(r.status, 2, flag + ' -> ' + r.stdout + r.stderr);
      assert.ok(r.stderr.indexOf('vigia: ' + flag + ' nao pode comecar com "-": o git o leria como opcao.\nuso: ') === 0, r.stderr);
      assert.ok(!fs.existsSync(padrao) && !fs.existsSync(d), flag + ' gravou');
    }
    // sem --repo nenhum, o erro diz que ele falta
    const sem = puxar(['--destino', d]);
    assert.ok(sem.stderr.indexOf('vigia: falta --repo (a pasta do clone).\nuso: ') === 0, sem.stderr);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('sem --destino usa SWORN_VIGIA (a mesma pasta que a abertura le)', () => {
  const c = cenario('env', RELATORIO);
  try {
    const r = comum.scriptComoProcesso(SCRIPT, ['--repo', c.dono], {
      env: Object.assign({}, process.env, { SWORN_VIGIA: c.dest })
    });
    assert.strictEqual(r.status, 0, r.stderr);
    assert.strictEqual(fs.readFileSync(path.join(c.dest, 'novidades.md'), 'utf8'), RELATORIO);
  } finally { fs.rmSync(c.base, { recursive: true, force: true }); }
});

test('D148: so a tarefa agendada fala com a rede (via git); a fonte nao tem cliente de rede proprio', () => {
  const fonte = fs.readFileSync(SCRIPT, 'utf8');
  for (const proibido of ['node:https', 'node:http', 'fetch(', 'XMLHttpRequest', 'node:net']) {
    assert.strictEqual(fonte.indexOf(proibido), -1, 'vigia-puxar.js contem ' + proibido);
  }
  assert.ok(/gancho/.test(fonte) && /agendada/.test(fonte), 'o cabecalho precisa dizer que roda pela tarefa agendada, nunca por gancho');
});
