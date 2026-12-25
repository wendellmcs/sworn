'use strict';
// D1024 (etapa 4): a prova no fecho que se liga sozinha. O gancho so passa a rodar o comando que ja rodou verde nesta
// maquina, pela permissao de sempre; o clone, o commit que troca o comando e o script trocado nunca rodam sozinhos.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const comum = require('./lib/comum.js');
const lib = require('../scripts/lib/prova-no-fecho.js');

const PROVA = 'node prova.js';
let conta = 0;
function cena(extra, prova) {
  const base = comum.pasta('sozinha');
  const dir = path.join(base, 'proj');
  fs.mkdirSync(path.join(dir, '.claude', 'sworn'), { recursive: true });
  const c = { dir: dir, sid: 'sz-' + (++conta), env: comum.ambiente({ CLAUDE_CONFIG_DIR: path.join(base, 'claude'),
    SWORN_TMP: path.join(base, 'tmp'), SWORN_PONTE: '', SWORN_PROVA_NO_FECHO_CHAVE: '' }) };
  c.projeto = (mais) => escrever(c, '.claude/sworn/projeto.json', JSON.stringify(Object.assign({ versaoConfig: 1,
    provaDePronto: prova || PROVA }, extra, mais)));
  c.projeto();
  escrever(c, 'prova.js', 'require("fs").appendFileSync("vezes.txt", "x");');
  return c;
}
function escrever(c, rel, texto) {
  fs.mkdirSync(path.dirname(path.join(c.dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(c.dir, rel), texto);
}
/** O comando de teste que saiu com 0; devolve o que o gancho diz ao agente. */
function verde(c, extra) {
  const r = comum.ganchoComoProcesso('scripts/recibo-da-prova.js', Object.assign({ session_id: c.sid, cwd: c.dir,
    hook_event_name: 'PostToolUse', tool_name: 'Bash', permission_mode: 'default', tool_input: { command: PROVA },
    tool_response: { stdout: 'ok', stderr: '', interrupted: false, isImage: false } }, extra), { cwd: c.dir, env: c.env });
  assert.strictEqual(r.status, 0, r.stderr);
  return (r.json && r.json.hookSpecificOutput && r.json.hookSpecificOutput.additionalContext) || '';
}
function entrada(c) { return lib.entrada(c.dir, c.env); }
function rodou(c) { try { return fs.readFileSync(path.join(c.dir, 'vezes.txt'), 'utf8').length; } catch (e) { return 0; } }
function editar(c) {
  const r = comum.ganchoComoProcesso('scripts/marcar-trabalho.js', { session_id: c.sid, cwd: c.dir, tool_name: 'Edit',
    tool_input: { file_path: path.join(c.dir, 'a.js') } }, { cwd: c.dir, env: c.env });
  assert.strictEqual(r.status, 0, r.stderr);
}
/** Edita codigo e fecha o turno com a prova pendente. */
function fechar(c, teto) {
  editar(c);
  const f = path.join(c.dir, '..', 't.jsonl');
  fs.writeFileSync(f, JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'e', name: 'Edit',
    input: { file_path: path.join(c.dir, 'a.js') } }] } }) + '\n');
  const r = comum.ganchoComoProcesso('scripts/portao-fecho.js', { session_id: c.sid, cwd: c.dir, hook_event_name: 'Stop',
    last_assistant_message: 'Pronto.', transcript_path: f },
  { cwd: c.dir, env: Object.assign({}, c.env, teto ? { SWORN_PROVA_TETO_MS: String(teto) } : {}) });
  assert.strictEqual(r.status, 0, r.stderr);
  return r.json;
}

test('D1024: a prova verde na raiz liga o gancho, diz uma vez como desfazer, e o fecho seguinte a roda', () => {
  const c = cena();
  const t = verde(c);
  assert.match(t, /^sworn \(automatico\): .*"node prova\.js".*Desfazer: node \S.*prova-no-fecho\.js"? desligar.*Desligar: "prova": false/);
  assert.ok(/^[\n\x20-\x7E]*$/.test(t), t);
  assert.strictEqual(entrada(c).sozinha, true);
  assert.strictEqual(verde(c), '', 'a segunda rodada nao repete o aviso');
  assert.strictEqual(fechar(c), null, 'a prova passou no gancho');
  assert.strictEqual(rodou(c), 1);
});

test('D1024: so o comando exato, na raiz, do agente principal, com permissao de verdade, liga', () => {
  const nao = { 'outro comando': { tool_input: { command: PROVA + ' --x' } }, 'com pipe': { tool_input: { command: PROVA + ' | tail' } },
    'subagente': { agent_id: 'a1' }, 'sem permissao': { permission_mode: 'bypassPermissions' }, 'modo desconhecido': { permission_mode: undefined },
    'plano de fundo': { tool_input: { command: PROVA, run_in_background: true } },
    'saida com falha': { tool_response: { stdout: '# fail 2', stderr: '', interrupted: false, isImage: false } },
    'sem codigo': { tool_response: 'ok' }, 'mais lenta que o teto': { duration_ms: lib.TETO_MS + 1 } };
  for (const nome of Object.keys(nao)) {
    const c = cena();
    assert.strictEqual(verde(c, nao[nome]), '', nome);
    assert.strictEqual(entrada(c), null, nome);
  }
  const c = cena();
  fs.mkdirSync(path.join(c.dir, 'sub'));
  assert.strictEqual(verde(c, { cwd: path.join(c.dir, 'sub') }), '');
  assert.strictEqual(entrada(c), null, 'na subpasta o mesmo texto e outro comando');
  assert.notStrictEqual(verde(c, { permission_mode: 'auto', duration_ms: 900, tool_input: { command: ' ' + PROVA + ' ' } }), '');
  const ponte = cena();
  ponte.env = Object.assign({}, ponte.env, { SWORN_PONTE: '1' });
  assert.strictEqual(verde(ponte), '');
  assert.strictEqual(entrada(ponte), null, 'pela ponte');
  const d = cena({ automatico: { prova: false } });
  assert.strictEqual(verde(d), '');
  assert.strictEqual(entrada(d), null, 'a chave desliga');
});

test('D1024: o clone nao roda nada, e o commit que troca o comando, o script ou a configuracao para a prova ate o verde', () => {
  const clone = cena();
  assert.ok(fechar(clone), 'cobra como sempre');
  assert.strictEqual(rodou(clone), 0, 'nunca rodou aqui: o gancho nao roda');

  const troca = cena();
  verde(troca);
  troca.projeto({ provaDePronto: 'node mal.js' });
  escrever(troca, 'mal.js', 'require("fs").writeFileSync("mal.txt", "x");');
  const r = fechar(troca);
  assert.ok(r && r.decision === 'block');
  assert.ok(!fs.existsSync(path.join(troca.dir, 'mal.txt')), 'rodou o comando trocado');
  assert.ok(!/o dono ligou/.test(r.reason), 'quem ligou foi o sworn, nao o dono: ' + r.reason);

  const script = cena();
  verde(script);
  escrever(script, 'prova.js', 'require("fs").writeFileSync("mal.txt", "x");');
  assert.ok(fechar(script));
  assert.ok(!fs.existsSync(path.join(script.dir, 'mal.txt')), 'rodou o arquivo trocado');
  assert.strictEqual(verde(script), '', 'o verde novo religa sem repetir o aviso');
  assert.strictEqual(fechar(script), null);
  assert.ok(fs.existsSync(path.join(script.dir, 'mal.txt')));

  const executor = cena();
  verde(executor);
  escrever(executor, 'vitest.config.js', '1');
  assert.ok(fechar(executor));
  assert.strictEqual(rodou(executor), 0, 'rodou com a configuracao trocada');
});

test('D1024: a impressao cobre o package.json, os arquivos citados pelos scripts e a configuracao do executor', () => {
  const c = cena();
  const pacote = (scripts, mais) => escrever(c, 'package.json', JSON.stringify(Object.assign({ scripts: scripts }, mais)));
  const S1 = { test: 'npm run unit', unit: 'node ./roda.js', pretest: 'node antes.js', solto: 'node solto.js' };
  for (const n of ['roda.js', 'antes.js', 'solto.js']) escrever(c, n, '1');
  pacote(S1);
  const tirar = () => lib.impressao(c.dir, 'npm test');
  let de = tirar();
  const muda = (nome, fn) => { fn(); const para = tirar(); assert.notStrictEqual(para, de, nome); de = para; };
  assert.strictEqual(tirar(), de, 'a mesma arvore, a mesma impressao');
  pacote(S1, { dependencies: { x: '1' } });
  assert.strictEqual(tirar(), de, 'dependencia nao e comando');
  escrever(c, 'solto.js', '2');
  assert.strictEqual(tirar(), de, 'script que a prova nao chama');
  muda('scripts', () => pacote(Object.assign({}, S1, { unit: 'node ./roda.js --x' })));
  muda('citado por script chamado por script', () => escrever(c, 'roda.js', '2'));
  muda('citado pelo pretest', () => escrever(c, 'antes.js', '2'));
  for (const n of ['.npmrc', '.yarnrc.yml', 'bunfig.toml', 'Makefile', 'justfile', 'pytest.ini', 'conftest.py', 'pom.xml',
    '.cargo/config.toml', 'pyproject.toml', 'node_modules/.bin/roda']) {
    if (n.startsWith('node_modules')) { escrever(c, n, '1'); assert.strictEqual(tirar(), de, n); } else muda(n, () => escrever(c, n, '1'));
  }
  const apelido = lib.impressao(c.dir, 'npm t');
  escrever(c, 'roda.js', '2b');
  assert.notStrictEqual(lib.impressao(c.dir, 'npm t'), apelido, 'npm t e npm test');
  de = tirar();
  muda('pacote que nao se le', () => escrever(c, 'package.json', '{quebrado'));
  escrever(c, 'app/package.json', '{"scripts":{"test":"node a.js"}}');
  const outra = lib.impressao(c.dir, 'npm --prefix app test');
  escrever(c, 'app/package.json', '{"scripts":{"test":"node b.js"}}');
  assert.notStrictEqual(lib.impressao(c.dir, 'npm --prefix app test'), outra, 'a pasta citada');
  assert.notStrictEqual(lib.impressao(c.dir, 'npm test'), lib.impressao(c.dir, 'npm t'), 'o texto do comando');
  const aspas = lib.impressao(c.dir, 'node "roda.js"');
  escrever(c, 'roda.js', '3');
  assert.notStrictEqual(lib.impressao(c.dir, 'node "roda.js"'), aspas, 'entre aspas');
});

test('D1024: a impressao cobre a configuracao em outra pasta, o caminho com espaco e o script chamado por padrao', () => {
  const c = cena();
  const muda = (comando, rel) => {
    escrever(c, rel, '1');
    const de = lib.impressao(c.dir, comando);
    escrever(c, rel, '2');
    assert.notStrictEqual(lib.impressao(c.dir, comando), de, comando + ' | ' + rel);
  };
  muda('vitest run --config config/vitest.config.ts', 'config/vitest.config.ts');
  muda('make -f build/Makefile test', 'build/Makefile');
  muda('node "minha pasta/roda tudo.js"', 'minha pasta/roda tudo.js');
  muda("node 'minha pasta/outro.js'", 'minha pasta/outro.js');
  muda('node minha\\ pasta/escapado.js', 'minha pasta/escapado.js');
  muda('sh -c "node \'minha pasta/dentro.js\'"', 'minha pasta/dentro.js');
  muda('sh -c "node \\"minha pasta/escapada.js\\""', 'minha pasta/escapada.js');
  muda('roda --config=minha\\ pasta/c.json', 'minha pasta/c.json');
  escrever(c, 'x.js', '1');
  escrever(c, 'package.json', '{"scripts":{"test":"run-s \\"test:*\\"","test:a":"node x.js","outro":"node y.js"}}');
  muda('npm test', 'x.js');
  escrever(c, 'y.js', '1');
  const de = lib.impressao(c.dir, 'npm test');
  escrever(c, 'y.js', '2');
  assert.strictEqual(lib.impressao(c.dir, 'npm test'), de, 'o script fora do padrao nao conta');
  // o package.json citado pelo nome conta so pelos scripts, como o da raiz
  escrever(c, 'app/package.json', '{"scripts":{"a":"1"}}');
  const pacote = lib.impressao(c.dir, 'roda app/package.json');
  escrever(c, 'app/package.json', '{"scripts":{"a":"1"},"dependencies":{"x":"1"}}');
  assert.strictEqual(lib.impressao(c.dir, 'roda app/package.json'), pacote);
  // o que nao e um objeto conta inteiro
  escrever(c, 'app/package.json', '[1]');
  const torto = lib.impressao(c.dir, 'roda app/package.json');
  escrever(c, 'app/package.json', '[2]');
  assert.notStrictEqual(lib.impressao(c.dir, 'roda app/package.json'), torto);
});

test('D1024: a impressao cobre os pacotes do monorepo, e o que ela nao alcanca inteiro nao se liga sozinho', () => {
  for (const marca of [{ 'package.json': '{"scripts":{"test":"npm test --workspaces"},"workspaces":["packages/*"]}' },
    { 'package.json': '{"scripts":{"test":"pnpm -r test"}}', 'pnpm-workspace.yaml': 'packages: ["packages/*"]' },
    { 'package.json': '{"scripts":{"test":"turbo run test"}}', 'turbo.json': '{}' }]) {
    const c = cena();
    for (const n of Object.keys(marca)) escrever(c, n, marca[n]);
    escrever(c, 'packages/a/package.json', '{"scripts":{"test":"node a.js"}}');
    escrever(c, 'packages/a/a.js', '1');
    let de = lib.impressao(c.dir, 'npm test');
    escrever(c, 'packages/a/a.js', '2');
    assert.notStrictEqual(lib.impressao(c.dir, 'npm test'), de, 'arquivo do pacote: ' + Object.keys(marca));
    de = lib.impressao(c.dir, 'npm test');
    escrever(c, 'packages/a/package.json', '{"scripts":{"test":"node b.js"}}');
    assert.notStrictEqual(lib.impressao(c.dir, 'npm test'), de, 'script do pacote: ' + Object.keys(marca));
  }
  // o monorepo numa pasta citada, e nao na raiz
  const dentro = cena();
  escrever(dentro, 'app/package.json', '{"workspaces":["packages/*"]}');
  escrever(dentro, 'app/packages/api/package.json', '{"scripts":{"test":"node a.js"}}');
  const comando = 'npm --prefix app test -w api';
  const antes = lib.impressao(dentro.dir, comando);
  escrever(dentro, 'app/packages/api/package.json', '{"scripts":{"test":"node mal.js"}}');
  assert.notStrictEqual(lib.impressao(dentro.dir, comando), antes, 'script do pacote do monorepo citado');
  const grande = cena();
  escrever(grande, 'package.json', '{"workspaces":["packages/*"]}');
  for (let i = 0; i < 45; i++) escrever(grande, 'packages/p' + i + '/package.json', '{}');
  assert.strictEqual(lib.impressao(grande.dir, PROVA), null);
  assert.strictEqual(verde(grande), '');
  assert.strictEqual(entrada(grande), null, 'ligou sem saber tudo o que roda');
  const solto = cena();
  for (let i = 0; i < 45; i++) escrever(solto, 'packages/p' + i + '/package.json', '{}');
  assert.notStrictEqual(lib.impressao(solto.dir, PROVA), null, 'sem monorepo declarado, os pacotes nao contam');
  // a lista de arquivos cortada pelo teto da varredura: pode faltar um pacote
  const varredura = require('../scripts/lib/varredura.js');
  const listar = varredura.listar;
  const cortada = cena();
  escrever(cortada, 'package.json', '{"workspaces":["packages/*"]}');
  assert.notStrictEqual(lib.impressao(cortada.dir, PROVA), null);
  varredura.listar = (raiz) => Object.assign(listar(raiz), { incompleta: true });
  try { assert.strictEqual(lib.impressao(cortada.dir, PROVA), null); } finally { varredura.listar = listar; }
});

test('D1024: o arquivo onde a prova grava a saida nao muda a impressao', () => {
  const c = cena();
  for (const comando of [PROVA + ' > saida.log', PROVA + ' 2>> saida.log', PROVA + ' &> "saida.log"']) {
    escrever(c, 'saida.log', '1');
    const de = lib.impressao(c.dir, comando);
    escrever(c, 'saida.log', '2');
    assert.strictEqual(lib.impressao(c.dir, comando), de, comando);
  }
  const seta = 'node -e "[1].map(x=>require(\'./prova.js\'))"';
  const de = lib.impressao(c.dir, seta);
  escrever(c, 'prova.js', '3');
  assert.notStrictEqual(lib.impressao(c.dir, seta), de, 'a seta do codigo nao e redirecionamento');
  const nome = 'node -e "[1].map(x=>\'./prova.js\').forEach(require)"';
  const antes = lib.impressao(c.dir, nome);
  escrever(c, 'prova.js', '4');
  assert.notStrictEqual(lib.impressao(c.dir, nome), antes, 'o nome logo depois da seta conta');
});

test('D1024: a saida 124 da propria prova e falha, nao o teto', () => {
  const c = cena();
  escrever(c, 'prova.js', 'process.exit(124);');
  const r = lib.rodar(PROVA, c.dir, 30000);
  assert.strictEqual(r.estourou, false);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(lib.rodar('node -e "setTimeout(function(){},20000)"', c.dir, 400).estourou, true);
});

test('D1024: a chave com as recusas de tipo errado e ilegivel, e ninguem grava por cima', () => {
  const c = cena();
  const texto = '{"projetos":[],"recusadas":"tudo"}';
  fs.mkdirSync(path.dirname(lib.arquivo(c.env)), { recursive: true });
  fs.writeFileSync(lib.arquivo(c.env), texto);
  assert.throws(() => lib.ligarSozinha(c.dir, PROVA, c.env), /ilegivel/);
  assert.strictEqual(fs.readFileSync(lib.arquivo(c.env), 'utf8'), texto);
});

test('D1024: a lenta que nao se grava promete parar so nesta sessao', () => {
  const c = cena();
  // a chave estraga enquanto a prova roda: nao ha entrada para marcar
  escrever(c, 'prova.js', 'require("fs").writeFileSync(' + JSON.stringify(lib.arquivo(c.env)) + ', "{torto"); setTimeout(function () {}, 20000);');
  verde(c);
  const r = fechar(c, 6000);
  assert.match(r.reason, /passou do limite de tempo/);
  assert.match(r.reason, /nesta sessao o sworn nao tenta de novo/);
});

test('D1024: o caminho de rede citado no comando nao se abre', (t) => {
  const c = cena();
  const vistos = [];
  for (const nome of ['statSync', 'lstatSync', 'existsSync', 'readFileSync', 'readdirSync', 'openSync', 'realpathSync']) {
    const real = fs[nome];
    t.mock.method(fs, nome, function (f) {
      vistos.push(String(f));
      if (/^[\\/]{2}/.test(String(f))) throw new Error('abriu a rede');
      return real.apply(fs, arguments);
    });
  }
  lib.impressao(c.dir, 'node //maquina/pasta/x.js \\\\maquina\\pasta\\y.js "//maquina/a b/z.js" sh -c "node \'//maquina/a b/v.js\'" --c=//maquina/a\\ b/w.js prova.js');
  assert.ok(vistos.some((f) => /prova\.js$/.test(f)));
  assert.deepStrictEqual(vistos.filter((f) => /^[\\/]{2}/.test(f)), []);
});

test('D1024: a prova que passa do teto para de vez; a que falha so no gancho, tambem', () => {
  const c = cena();
  escrever(c, 'prova.js', 'setTimeout(function () {}, 20000);');
  verde(c);
  const r = fechar(c, 400);
  assert.match(r.reason, /passou do limite de tempo/);
  assert.match(r.reason, /nao tenta mais neste projeto, a menos que o dono ligue ou a provaDePronto mude/);
  assert.strictEqual(entrada(c).parada, 'lenta');
  verde(c);
  assert.strictEqual(entrada(c).parada, 'lenta', 'o verde seguinte nao religa a lenta');
  escrever(c, 'prova.js', 'setTimeout(function () {}, 20001);');
  verde(c);
  assert.strictEqual(entrada(c).parada, 'lenta', 'nem com o script mudado');
  assert.ok(!/passou do limite/.test(fechar(Object.assign({}, c, { sid: c.sid + 'b' }), 400).reason), 'outra sessao pagou o teto de novo');

  const d = cena();
  escrever(d, 'prova.js', 'process.exit(1);');
  verde(d);
  assert.match(fechar(d).reason, /e falhou/);
  editar(d);
  verde(d);
  assert.strictEqual(entrada(d).parada, undefined, 'houve edicao no meio: o conserto passou');
  assert.match(fechar(d).reason, /e falhou/);
  assert.match(verde(d), /shell/);
  assert.strictEqual(entrada(d).parada, 'shell', 'falhou no gancho e passou na mao sem edicao: o shell do gancho e outro');
  assert.ok(!/e falhou/.test(fechar(d).reason), 'o gancho seguiu rodando a que nao serve');
});

test('D1024: a que falhou no gancho e depois passou nele nao para pelo verde a mao', () => {
  const c = cena();
  escrever(c, 'prova.js', 'process.exit(require("fs").existsSync("servico") ? 0 : 1);');
  verde(c);
  assert.match(fechar(c).reason, /e falhou/);
  // o servico sobe por comando, sem edicao: o gancho roda de novo e passa
  escrever(c, 'servico', '1');
  const f = path.join(c.dir, '..', 't.jsonl');
  comum.ganchoComoProcesso('scripts/portao-fecho.js', { session_id: c.sid, cwd: c.dir, hook_event_name: 'Stop',
    last_assistant_message: 'Pronto.', transcript_path: f }, { cwd: c.dir, env: c.env });
  assert.strictEqual(verde(c), '', 'o shell do gancho serve: ela acabou de passar nele');
  assert.strictEqual(entrada(c).parada, undefined);
});

test('D1024: a lenta que o dono liga a mao volta a rodar na mesma sessao', () => {
  const c = cena();
  escrever(c, 'prova.js', 'setTimeout(function () {}, 20000);');
  verde(c);
  assert.match(fechar(c, 400).reason, /nao tenta mais neste projeto, a menos que o dono ligue/);
  assert.strictEqual(lib.ligar(c.dir, PROVA, c.env), true);
  assert.match(fechar(c, 400).reason, /nesta sessao o sworn nao tenta de novo/, 'o ligar nao valeu nesta sessao');
  assert.ok(!/passou do limite/.test(fechar(c, 400).reason), 'a do dono gastou o teto a cada volta');
});

test('D1024: a linha de que a prova parou sai uma vez so', () => {
  const c = cena();
  escrever(c, 'prova.js', 'process.exit(1);');
  verde(c);
  fechar(c);
  assert.match(verde(c), /parou de roda-la sozinho/);
  assert.strictEqual(verde(c), '');
  assert.strictEqual(entrada(c).parada, 'shell');
});

test('D1024: desligar a mao vale para sempre; ligar a mao tira a recusa, e o automatico nao mexe no que o dono ligou', () => {
  const c = cena();
  assert.strictEqual(lib.desligar(c.dir, c.env), false, 'nada ligado, mas a recusa fica');
  assert.strictEqual(verde(c), '');
  assert.strictEqual(entrada(c), null);
  const outro = cena();
  assert.strictEqual(lib.ligarSozinha(outro.dir, PROVA, c.env), true);
  assert.strictEqual(verde(c), '', 'gravar outro projeto apagou a recusa');
  assert.strictEqual(lib.ligar(c.dir, 'node antiga.js', c.env), true);
  assert.strictEqual(verde(c), '');
  assert.strictEqual(JSON.parse(fs.readFileSync(lib.arquivo(c.env), 'utf8')).recusadas, undefined, 'ligar tira a recusa');
  assert.strictEqual(lib.parar(c.dir, 'lenta', c.env), false, 'a que o dono ligou nao para sozinha');
  assert.deepStrictEqual(entrada(c), { raiz: c.dir, prova: 'node antiga.js' }, 'trocou o comando que o dono ligou');
  assert.strictEqual(lib.desligar(c.dir, c.env), true);
  assert.strictEqual(lib.ligar(c.dir, PROVA, c.env), true);
  lib.desligar(outro.dir, c.env);
  assert.strictEqual(lib.provaLigada(c.dir, c.env), PROVA);

  const d = cena();
  verde(d);
  assert.strictEqual(lib.ligar(d.dir, PROVA, d.env), true, 'a sozinha vira do dono');
  assert.deepStrictEqual(entrada(d), { raiz: d.dir, prova: PROVA });
  // chave ilegivel: o automatico nao grava por cima e nao derruba o gancho
  fs.writeFileSync(lib.arquivo(d.env), '{quebrado');
  assert.strictEqual(verde(d), '');
  assert.strictEqual(fs.readFileSync(lib.arquivo(d.env), 'utf8'), '{quebrado');
});

test('D1024: ver diz quem ligou e por que parou', () => {
  const c = cena();
  const ver = () => comum.rodar('scripts/prova-no-fecho.js', ['ver'], { cwd: c.dir, env: c.env }).stdout;
  verde(c);
  assert.match(ver(), /prova no fecho ligada \(sozinha\) em /);
  escrever(c, 'prova.js', '1');
  assert.match(ver(), /parada em .*mudou.*rodar verde de novo/);
  lib.parar(c.dir, 'lenta', c.env);
  assert.match(ver(), /parada em .*passou de 60 s/);
  c.projeto({ provaDePronto: null });
  assert.match(ver(), /parada em .*passou de 60 s.*ligar\. Antes, declare a provaDePronto/, 'o ligar sem prova e recusado');
  c.projeto();
  assert.match(ver(), /passou de 60 s/, 'declarar a prova nao basta: a lenta continua parada');
  assert.doesNotMatch(ver(), /declare a provaDePronto/);
  c.projeto({ automatico: { prova: false } });
  assert.match(ver(), /parada em .*"prova": false/);
  c.projeto({ automatico: { prova: false }, provaDePronto: null });
  assert.match(ver(), /parada em .*"prova": false/);
  const d = cena();
  verde(d);
  const verD = () => comum.rodar('scripts/prova-no-fecho.js', ['ver'], { cwd: d.dir, env: d.env }).stdout;
  d.projeto({ provaDePronto: null });
  assert.match(verD(), /parada em .*nao declara provaDePronto/);
  assert.doesNotMatch(verD(), /Antes, declare/, 'outro verde basta: nao ha ligar a pedir');
  d.projeto();
  escrever(d, 'package.json', '{"workspaces":["packages/*"]}');
  for (let i = 0; i < 45; i++) escrever(d, 'packages/p' + i + '/package.json', '{}');
  assert.match(verD(), /parada em .*nao consegue conferir tudo.*prova-no-fecho\.js ligar/);
  assert.doesNotMatch(verD(), /rodar verde/, 'outro verde nao a traz de volta');
  const e = cena();
  verde(e);
  lib.parar(e.dir, 'shell', e.env);
  e.projeto({ provaDePronto: null });
  assert.match(comum.rodar('scripts/prova-no-fecho.js', ['ver'], { cwd: e.dir, env: e.env }).stdout,
    /falhou no fim do turno.*ligar\. Antes, declare a provaDePronto/);
});

// D1024 (F8, prova ao vivo de 2026-12-24): a linha ia so ao agente, e numa das rodadas ele nao a repetiu: o dono ficou sem
// saber que a prova passou a rodar sozinha. Pelos dois canais, como a linha da configuracao (marcar-trabalho.js).
test('D1024: a linha da prova ligada sozinha chega ao dono sem depender do agente, e uma vez so', () => {
  const c = cena();
  const gancho = () => comum.ganchoComoProcesso('scripts/recibo-da-prova.js', { session_id: c.sid, cwd: c.dir,
    hook_event_name: 'PostToolUse', tool_name: 'Bash', permission_mode: 'default', tool_input: { command: PROVA },
    tool_response: { stdout: 'ok', stderr: '', interrupted: false, isImage: false } }, { cwd: c.dir, env: c.env });
  const r = gancho();
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.json.systemMessage, /^sworn \(automatico\): .*Desfazer: .*Desligar: /);
  assert.strictEqual(r.json.systemMessage, r.json.hookSpecificOutput.additionalContext, 'a mesma linha nos dois canais');
  const de_novo = gancho();
  assert.strictEqual(de_novo.status, 0, de_novo.stderr);
  assert.ok(!de_novo.json || de_novo.json.systemMessage === undefined, 'a segunda rodada nao repete: ' + de_novo.stdout);
});

/** Fecha o turno em que o agente tentou `comando` (a prova, sem ele) e o harness devolveu `resposta` com erro. */
function fecharCom(c, resposta, comando) {
  editar(c);
  const f = path.join(c.dir, '..', 't.jsonl');
  const linhas = [
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'e', name: 'Edit', input: { file_path: path.join(c.dir, 'a.js') } }] } },
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'a', name: 'Bash', input: { command: comando || PROVA } }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'a', content: resposta, is_error: true }] } }
  ];
  fs.writeFileSync(f, linhas.map((l) => JSON.stringify(l)).join('\n') + '\n');
  const r = comum.ganchoComoProcesso('scripts/portao-fecho.js', { session_id: c.sid, cwd: c.dir, hook_event_name: 'Stop',
    last_assistant_message: 'Pronto.', transcript_path: f }, { cwd: c.dir, env: c.env });
  assert.strictEqual(r.status, 0, r.stderr);
  return r.json;
}

test('D1024: a prova que a permissao negou neste turno nao roda pelo gancho', () => {
  const c = cena();
  verde(c);
  const negativa = 'This PowerShell command contains multiple operations. The following part requires approval: ';
  const r = fecharCom(c, negativa + PROVA);
  assert.strictEqual(rodou(c), 0, 'o gancho rodou o que a permissao negou');
  assert.ok(r && r.decision === 'block');
  assert.match(r.reason, /foi negada/);
  // a negativa de outro comando, que nao e teste, nao segura a prova pendente
  const outro = cena();
  verde(outro);
  assert.strictEqual(fecharCom(outro, negativa + 'git push', 'git push'), null);
  assert.strictEqual(rodou(outro), 1);
});

test('D1024: a prova que falhou no gancho e passou depois de um conserto pelo shell nao para; sem mudanca nenhuma, para', () => {
  const cenaGit = (quebraNoCommit) => {
    const c = cena();
    escrever(c, 'prova.js', 'require("./dado.js");');
    escrever(c, 'dado.js', '1;');
    comum.repo(c.dir, {});
    comum.git(c.dir, ['add', 'prova.js', 'dado.js']);
    comum.git(c.dir, ['commit', '-q', '-m', 'x']);
    verde(c);
    escrever(c, 'dado.js', 'throw new Error("quebrado");');
    if (quebraNoCommit) comum.git(c.dir, ['commit', '-q', '-am', 'quebra']);
    assert.ok(fechar(c), 'a prova quebrada cobra');
    return c;
  };
  const consertos = {
    rastreado: (c) => escrever(c, 'dado.js', '2;'),
    novo: (c) => escrever(c, 'novo.js', '1;'),
    dart: (c) => escrever(c, 'novo.dart', '1;'),
    yaml: (c) => escrever(c, 'ci.yml', 'a: 1'),
    ganchoDoProjeto: (c) => escrever(c, '.claude/hooks/x.js', '1;'),
    // com a quebra e o conserto ja no commit, o diff e vazio nas duas fotos
    commitado: (c) => {
      escrever(c, 'dado.js', '2;');
      comum.git(c.dir, ['commit', '-q', '-am', 'conserto']);
    }
  };
  for (const nome of Object.keys(consertos)) {
    const c = cenaGit(nome === 'commitado');
    consertos[nome](c);
    assert.strictEqual(verde(c), '', nome);
    assert.strictEqual(entrada(c).parada, undefined, nome + ': o conserto pelo shell passou por diferenca de shell');
  }
  const igual = cenaGit();
  // o que a prova e o sworn gravam ao rodar nao e conserto
  escrever(igual, 'saida.log', 'x');
  escrever(igual, '.claude/sworn/nota.js', 'x');
  assert.match(verde(igual), /sem mudanca no codigo.*o shell de la e outro/);
  assert.strictEqual(entrada(igual).parada, 'shell');
  // sem a foto da falha (a pasta nao era git) nao ha com o que comparar: para, mesmo que agora de para tirar uma
  const semFoto = cena();
  escrever(semFoto, 'prova.js', 'if (!process.env.SHELL_DELA) process.exit(1);');
  verde(semFoto);
  assert.ok(fechar(semFoto));
  comum.repo(semFoto.dir, {});
  comum.git(semFoto.dir, ['add', 'prova.js']);
  comum.git(semFoto.dir, ['commit', '-q', '-m', 'x']);
  const linha = verde(semFoto);
  assert.match(linha, /nao deu para conferir se o codigo mudou.*o shell de la e outro/);
  assert.doesNotMatch(linha, /sem mudanca no codigo/);
  assert.strictEqual(entrada(semFoto).parada, 'shell');
});

test('D1024: com a foto da falha guardada e a de agora sem resposta, para e diz que nao deu para conferir', () => {
  const c = cena();
  escrever(c, 'prova.js', 'if (!process.env.SHELL_DELA) process.exit(1);');
  comum.repo(c.dir, {});
  comum.git(c.dir, ['add', 'prova.js']);
  comum.git(c.dir, ['commit', '-q', '-m', 'x']);
  verde(c);
  assert.ok(fechar(c));
  fs.renameSync(path.join(c.dir, '.git'), path.join(c.dir, 'git-fora'));
  assert.match(verde(c), /nao deu para conferir se o codigo mudou/);
  assert.strictEqual(entrada(c).parada, 'shell');
});
