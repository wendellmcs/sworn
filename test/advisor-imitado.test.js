'use strict';
// D1028 (#53, passo 3): o advisor imitado fora do Claude Code. A chave `advisor` do projeto.json escolhe um modelo
// mais forte por harness; o instalar.js grava o agente sworn-advisor so com ela; pela ponte, o portao de fecho cobra
// uma consulta por sessao na entrega AAA. Sem a chave, nada muda.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const comum = require('./lib/comum.js');

const RAIZ = path.join(__dirname, '..');
const PASTA = path.join(__dirname, 'fixtures', 'harness');
const fixture = (nome) => JSON.parse(fs.readFileSync(path.join(PASTA, nome + '.json'), 'utf8'));

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-conselho-'));
process.env.SWORN_TMP = path.join(TMP, 'estado');
test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));

const advisor = require('../scripts/lib/advisor.js');
const projetoLib = require('../scripts/lib/projeto.js');
const instalar = require('../scripts/instalar.js');
const ponte = require('../scripts/ponte.js');

const MODELOS = { codex: 'gpt-6-sol', opencode: 'falso/forte' };
const SO_AAA = { marchas: { aaa: ['src/**'] } };
const ENTREGA = 'Pronto, os testes passaram.\n```\n# pass 3\n# fail 0\n```';

let n = 0;
/** Pasta de projeto nova, com o projeto.json dado (sem `conteudo`, sem o arquivo). */
function projeto(conteudo) {
  n += 1;
  const dir = path.join(TMP, 'proj' + n);
  fs.mkdirSync(path.join(dir, '.claude', 'sworn'), { recursive: true });
  if (conteudo) {
    fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'projeto.json'),
      JSON.stringify(Object.assign({ versaoConfig: 1, marchaPadrao: 'padrao' }, conteudo)), 'utf8');
  }
  return dir;
}
function pastas(conteudo) {
  const dir = projeto(conteudo);
  const home = path.join(TMP, 'conta' + n);
  fs.mkdirSync(home, { recursive: true });
  return { projeto: dir, home, raiz: RAIZ };
}
const ARQ = {
  codex: (p) => path.join(p, '.codex', 'agents', 'sworn-advisor.toml'),
  opencode: (p) => path.join(p, '.opencode', 'agent', 'sworn-advisor.md')
};

// ------------------------------------------------------------------ a chave: modeloDe, erros e a validacao do projeto

test('advisor imitado: modeloDe so devolve nome de modelo do harness pedido', () => {
  assert.strictEqual(advisor.modeloDe({ advisor: MODELOS }, 'codex'), 'gpt-6-sol');
  assert.strictEqual(advisor.modeloDe({ advisor: MODELOS }, 'opencode'), 'falso/forte');
  assert.strictEqual(advisor.modeloDe({ advisor: { codex: 'a'.repeat(120) } }, 'codex'), 'a'.repeat(120));
  // o OpenCode nomeia o modelo como provedor/modelo; o Codex, so pelo nome
  assert.strictEqual(advisor.modeloDe({ advisor: { opencode: 'rota/falso/forte' } }, 'opencode'), 'rota/falso/forte');
  assert.strictEqual(advisor.modeloDe({ advisor: { codex: 'falso/forte' } }, 'codex'), 'falso/forte');
  const vazios = [
    [undefined, 'codex'], [null, 'codex'], [{}, 'codex'], [{ advisor: null }, 'codex'], [{ advisor: 'gpt-6-sol' }, 'codex'],
    [{ advisor: ['gpt-6-sol'] }, 'codex'], [{ advisor: { codex: 'gpt-6-sol' } }, 'opencode'],
    [{ advisor: { claude: 'opus' } }, 'claude'], [{ advisor: { toString: 'x' } }, 'toString'],
    [{ advisor: { codex: '' } }, 'codex'], [{ advisor: { codex: 'gpt 6' } }, 'codex'],
    [{ advisor: { codex: 'a"\nmodel = "b' } }, 'codex'], [{ advisor: { codex: 'a\nb' } }, 'codex'],
    [{ advisor: { codex: '-x' } }, 'codex'], [{ advisor: { codex: 5 } }, 'codex'],
    [{ advisor: { codex: 'a'.repeat(121) } }, 'codex'], [{ advisor: { codex: 'gpt-6-sol\n' } }, 'codex'],
    [{ advisor: { opencode: 'forte' } }, 'opencode'], [{ advisor: { opencode: 'falso/' } }, 'opencode']
  ];
  for (const [p, h] of vazios) assert.strictEqual(advisor.modeloDe(p, h), '', JSON.stringify([p, h]));
});

test('advisor imitado: erros da chave, sem o valor no texto; o projeto.js os repassa no validar e no aviso', () => {
  const OBJ = 'advisor tem de ser objeto com o modelo de cada harness: codex, opencode';
  const CHAVES = 'advisor so aceita as chaves codex e opencode';
  const nome = (k) => 'advisor.' + k + ' tem de ser o nome de um modelo (letras, numeros e . _ / : @ # -, ate 120 caracteres)';
  assert.deepStrictEqual(advisor.erros(undefined), []);
  assert.deepStrictEqual(advisor.erros({}), []);
  assert.deepStrictEqual(advisor.erros(MODELOS), []);
  for (const ruim of [null, 'opus', 5, ['a'], false]) assert.deepStrictEqual(advisor.erros(ruim), [OBJ], JSON.stringify(ruim));
  assert.deepStrictEqual(advisor.erros({ claude: 'opus', qwen: 'x' }), [CHAVES]);
  assert.deepStrictEqual(advisor.erros({ codex: 'SEGREDO 1', opencode: 7 }), [nome('codex'), nome('opencode')]);
  assert.ok(!advisor.erros({ codex: 'SEGREDO 1' }).join('\n').includes('SEGREDO'), 'o valor nao entra no texto');
  const PROVEDOR = 'advisor.opencode tem de ser provedor/modelo (o provedor, uma barra e o nome do modelo)';
  assert.deepStrictEqual(advisor.erros({ opencode: 'SEGREDO' }), [PROVEDOR]);
  assert.deepStrictEqual(advisor.erros({ opencode: 'falso/' }), [PROVEDOR]);
  assert.deepStrictEqual(advisor.erros({ codex: 'SEGREDO', opencode: 'a/b' }), [], 'o Codex nao pede provedor');

  const VALIDO = { versaoConfig: 1, geradoEm: '2026-08-08', plataforma: { so: 'win32', shell: 'powershell' },
    modeloDeAmeaca: 'interno', provaDePronto: 'npm test', quemDecide: 'Ana', fontesCanonicas: ['CLAUDE.md'],
    intocaveis: [], marchaPadrao: 'padrao', marchas: { aaa: [], padrao: ['src/**'], rapida: ['**/*.md'] },
    comandosBloqueados: [], comandosLiberados: [],
    travas: { fecho: true, escopo: true, destrutivo: true, outraFrente: true }, limiares: {}, agentes: { escada: [] } };
  const com = (v) => Object.assign({}, VALIDO, { advisor: v });
  assert.strictEqual(projetoLib.validar(VALIDO).ok, true, 'sem a chave');
  assert.strictEqual(projetoLib.validar(com(MODELOS)).ok, true);
  assert.ok(projetoLib.validar(com('opus')).erros.includes(OBJ));
  assert.ok(projetoLib.validar(com({ codex: 'a b' })).erros.includes(nome('codex')));
  assert.ok(projetoLib.validar(com({ opencode: 'forte' })).erros.includes(PROVEDOR));
  assert.ok(projetoLib.avisosDeTipo({ advisor: { claude: 'x' } }).includes(CHAVES));
  assert.ok(!projetoLib.avisosDeTipo({ advisor: MODELOS }).some((a) => a.startsWith('advisor')));
  assert.ok(projetoLib.CHAVES_OPCIONAIS.includes('advisor'), 'o re-init ignoraria a chave');
});

// ------------------------------------------------------------------------------------- o instalador grava o agente

test('advisor imitado: com a chave, cada harness ganha o sworn-advisor com o modelo dele; no OpenCode, sem escrita', () => {
  const fonte = fs.readFileSync(path.join(RAIZ, 'modelos', 'advisor.md'), 'utf8').replace(/\r\n/g, '\n');
  const m = /^---\n([\s\S]*?)\n---\n/.exec(fonte);
  const descricao = /^description:[ \t]*(.*)$/m.exec(m[1])[1].trim();
  const p = pastas({ advisor: MODELOS });
  const cx = instalar.instalar('codex', p);
  const toml = fs.readFileSync(ARQ.codex(p.projeto), 'utf8');
  assert.ok(cx.gravados.includes(ARQ.codex(p.projeto)));
  assert.match(toml, /^name = "sworn-advisor"$/m);
  assert.match(toml, /^model = "gpt-6-sol"$/m);
  assert.strictEqual(JSON.parse(/^description = (.*)$/m.exec(toml)[1]), descricao);
  assert.strictEqual(JSON.parse(/^developer_instructions = (.*)$/m.exec(toml)[1]).replace(/\r\n/g, '\n'),
    fonte.slice(m[0].length));
  const oc = instalar.instalar('opencode', p);
  const md = fs.readFileSync(ARQ.opencode(p.projeto), 'utf8');
  assert.ok(oc.gravados.includes(ARQ.opencode(p.projeto)));
  assert.ok(md.startsWith('---\ndescription: ' + JSON.stringify(descricao) + '\nmode: subagent\nmodel: "falso/forte"\n' +
    'tools:\n  write: false\n  edit: false\n  bash: false\n---\n'), md.slice(0, 400));
  // os outros agentes seguem no modelo da sessao
  assert.doesNotMatch(fs.readFileSync(path.join(p.projeto, '.codex', 'agents', 'sworn-inspector.toml'), 'utf8'), /^model = /m);
  assert.doesNotMatch(fs.readFileSync(path.join(p.projeto, '.opencode', 'agent', 'sworn-inspector.md'), 'utf8'), /^model:/m);
});

test('advisor imitado: sem a chave ou so com o outro harness, o agente nao e gravado e nenhum passo sai', () => {
  const casos = [
    [null, ['codex', 'opencode']],
    [{}, ['codex', 'opencode']],
    [{ advisor: { codex: 'gpt-6-sol' } }, ['opencode']],
    [{ advisor: { opencode: 'falso/forte' } }, ['codex']]
  ];
  for (const [conteudo, harnesses] of casos) {
    for (const h of harnesses) {
      const p = pastas(conteudo);
      const r = instalar.instalar(h, p);
      assert.ok(!fs.existsSync(ARQ[h](p.projeto)), h + ' ' + JSON.stringify(conteudo));
      assert.ok(!r.gravados.includes(ARQ[h](p.projeto)));
      assert.ok(!r.passos.some((t) => /advisor/.test(t)), 'sem a chave, nenhum passo: ' + r.passos.join(' | '));
    }
  }
  // o agente do advisor nao mora em agents/: o Claude Code nao o carrega (D919)
  assert.ok(!fs.existsSync(path.join(RAIZ, 'agents', 'advisor.md')));
});

test('advisor imitado: valor que nao e modelo nao grava o agente e o instalador diz o erro, sem o valor', () => {
  const ruins = { codex: 'SEGREDO 6', opencode: 'SEGREDO"\nmodel: "b' };
  for (const h of ['codex', 'opencode']) {
    const p = pastas({ advisor: ruins });
    const r = instalar.instalar(h, p);
    assert.ok(!fs.existsSync(ARQ[h](p.projeto)), h);
    const dito = r.passos.filter((t) => t.includes('advisor.' + h + ' tem de ser'));
    assert.strictEqual(dito.length, 1, r.passos.join(' | '));
    assert.ok(dito[0].startsWith('.claude/sworn/projeto.json: '), dito[0]);
    assert.ok(dito[0].endsWith('(o agente do advisor não foi gravado)'), dito[0]);
    assert.ok(!r.passos.join('\n').includes('SEGREDO'), 'o valor nao entra no passo');
  }
  // o erro e do outro harness: este grava o agente e o passo nao diz que faltou
  const p = pastas({ advisor: { codex: 'gpt-6-sol', opencode: 'sem-provedor' } });
  const r = instalar.instalar('codex', p);
  assert.ok(fs.existsSync(ARQ.codex(p.projeto)));
  const dito = r.passos.filter((t) => t.includes('advisor.opencode tem de ser provedor/modelo'));
  assert.strictEqual(dito.length, 1, r.passos.join(' | '));
  assert.ok(!dito[0].includes('não foi gravado'), dito[0]);
});

/** Copia do plugin so com hooks/ e agents/, e o modelos/ que o teste quiser. */
function raizCom(modelos) {
  const raiz = fs.mkdtempSync(path.join(TMP, 'raiz-'));
  fs.cpSync(path.join(RAIZ, 'hooks'), path.join(raiz, 'hooks'), { recursive: true });
  fs.cpSync(path.join(RAIZ, 'agents'), path.join(raiz, 'agents'), { recursive: true });
  if (typeof modelos === 'string') {
    fs.mkdirSync(path.join(raiz, 'modelos'));
    fs.writeFileSync(path.join(raiz, 'modelos', 'advisor.md'), modelos, 'utf8');
  }
  return raiz;
}

test('advisor imitado: o passo diz o que houve com o modelos/advisor.md, um so e com o caminho certo', () => {
  const FALTA = 'falta modelos/advisor.md';
  // o arquivo existe e foi recusado: o passo e o da recusa, nao o de que falta
  const semCabecalho = instalar.instalar('codex', Object.assign(pastas({ advisor: MODELOS }), { raiz: raizCom('sem cabecalho\n') }));
  assert.ok(semCabecalho.passos.some((t) => t.startsWith('modelos/advisor.md não tem o cabeçalho')), semCabecalho.passos.join(' | '));
  assert.ok(!semCabecalho.passos.some((t) => t.includes(FALTA)), semCabecalho.passos.join(' | '));
  // modelos que nao e pasta: o passo fala da pasta, sem dizer que nenhum agente foi gravado (os de agents/ foram)
  const raiz = raizCom();
  fs.writeFileSync(path.join(raiz, 'modelos'), 'nao e pasta', 'utf8');
  const p = Object.assign(pastas({ advisor: MODELOS }), { raiz });
  const naoPasta = instalar.instalar('codex', p);
  assert.ok(fs.existsSync(path.join(p.projeto, '.codex', 'agents', 'sworn-inspector.toml')));
  const daPasta = naoPasta.passos.filter((t) => t.startsWith('a pasta modelos/ não pôde ser lida'));
  assert.strictEqual(daPasta.length, 1, naoPasta.passos.join(' | '));
  assert.ok(!/nenhum agente foi gravado/.test(daPasta[0]), daPasta[0]);
  assert.ok(!naoPasta.passos.some((t) => t.includes(FALTA)), naoPasta.passos.join(' | '));
  // o esforco que o Codex nao tem: o passo aponta o arquivo de onde o agente veio
  const comEsforco = instalar.instalar('codex', Object.assign(pastas({ advisor: MODELOS }),
    { raiz: raizCom('---\nname: advisor\ndescription: d\ntools: Read\neffort: gigante\n---\ncorpo\n') }));
  assert.ok(comEsforco.passos.some((t) => t.startsWith('modelos/advisor.md tem effort: gigante')), comEsforco.passos.join(' | '));
  assert.ok(!comEsforco.passos.some((t) => t.startsWith('agents/advisor.md')), comEsforco.passos.join(' | '));
});

test('advisor imitado: plugin sem o modelos/advisor.md diz o passo e nao grava', () => {
  const raiz = raizCom();
  for (const h of ['codex', 'opencode']) {
    const p = Object.assign(pastas({ advisor: MODELOS }), { raiz });
    const r = instalar.instalar(h, p);
    assert.ok(!fs.existsSync(ARQ[h](p.projeto)), h);
    assert.ok(r.passos.some((t) => t.includes('falta modelos/advisor.md')), r.passos.join(' | '));
  }
});

// ------------------------------------------------------------------------------------------------------- a ponte

test('advisor imitado: a ponte nega edicao e shell ao sworn-advisor e diz o harness ao portao', () => {
  const chamadas = [];
  const o = { plataforma: 'win32', executar: function () { chamadas.push(Array.from(arguments)); return ''; } };
  const sub = (base) => Object.assign(fixture(base), { session_id: 'codex-adv', agent_id: 'id-7',
    agent_type: 'sworn-advisor' });
  for (const [script, base] of [['portao-escopo', 'codex-PreToolUse-apply_patch'], ['portao-shell', 'codex-PreToolUse-Bash']]) {
    const s = JSON.parse(ponte.rodar('codex', script, sub(base), o)).hookSpecificOutput;
    assert.strictEqual(s.permissionDecision, 'deny', script);
    for (const pedaco of ['sworn:advisor', 'Read, Grep, Glob', 'modelos/advisor.md']) {
      assert.ok(s.permissionDecisionReason.includes(pedaco), s.permissionDecisionReason);
    }
  }
  assert.strictEqual(chamadas.length, 0, 'negado antes do portao');
  ponte.rodar('codex', 'portao-shell', fixture('codex-PreToolUse-Bash'), o);
  assert.strictEqual(chamadas.length, 1);
  assert.strictEqual(chamadas[0][4], 'codex', 'o harness vai ao executar');
  // o executar de verdade poe o harness no ambiente do portao, ao lado do SWORN_PONTE
  const visto = [];
  const gerar = (bin, args, opcoes) => { visto.push(opcoes.env); return { status: 0, stdout: '', stderr: '' }; };
  ponte.executar(path.join(RAIZ, 'scripts', 'portao-fecho.js'), {}, 1, gerar, 'opencode');
  ponte.executar(path.join(RAIZ, 'scripts', 'portao-fecho.js'), {}, 1, gerar);
  assert.deepStrictEqual(visto.map((e) => [e.SWORN_PONTE, e.SWORN_HARNESS]), [['1', 'opencode'], ['1', '']]);
});

// ------------------------------------------------------------------------------------------- o portao de fecho

const MOTIVO = 'sworn - this project asks for one advisor consult, and this session has none.';

function rodar(script, entrada, tmp, envExtra) {
  const env = Object.assign({}, process.env, { SWORN_TMP: tmp, CLAUDE_CODE_DISABLE_ADVISOR_TOOL: '1' }, envExtra || {});
  return comum.ganchoComoProcesso(path.join('scripts', script), entrada, { env: env });
}
const sessaoDe = (tmp, id) => JSON.parse(fs.readFileSync(path.join(tmp, 'sworn', id + '.json'), 'utf8'));

/** Projeto com o arquivo AAA mudado e aprovado na revisao: so o advisor fica por cobrar. */
function cena(tmp, id, conteudo) {
  const dir = fs.mkdtempSync(path.join(tmp, id + '-'));
  fs.mkdirSync(path.join(dir, '.claude', 'sworn'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'projeto.json'),
    JSON.stringify(Object.assign({ versaoConfig: 1, marchaPadrao: 'padrao' }, conteudo)), 'utf8');
  mudar(tmp, id, dir);
  return dir;
}
function mudar(tmp, id, dir) {
  const abs = path.join(dir, 'src', 'a.js');
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, 'x\n', 'utf8');
  rodar('marcar-trabalho.js', { session_id: id, cwd: dir, tool_name: 'Edit', tool_input: { file_path: abs } }, tmp);
  const arq = path.join(tmp, 'sworn', id + '.json');
  const s = JSON.parse(fs.readFileSync(arq, 'utf8'));
  s.revisadosAprovados = require('../scripts/lib/commit.js').comAprovado(s.revisadosAprovados, abs);
  fs.writeFileSync(arq, JSON.stringify(s), 'utf8');
}
function fecho(tmp, id, dir, harness, extra, mensagem) {
  return rodar('portao-fecho.js', Object.assign({ session_id: id, cwd: dir, hook_event_name: 'Stop',
    last_assistant_message: mensagem || ENTREGA }, extra || {}), tmp, { SWORN_PONTE: '1', SWORN_HARNESS: harness });
}
/** O arquivo de estado que a ponte do Codex guarda para a sessao (o nome e o do scripts/ponte.js) e o que ha nele. */
const arqDaPonte = (sessao, tmp) => path.join(tmp || process.env.SWORN_TMP, 'sworn', 'ponte-codex-' + sessao + '.json');
const estadoDaPonte = (sessao) => JSON.parse(fs.readFileSync(arqDaPonte(sessao), 'utf8'));
/** O estado que a ponte do Codex guarda: o tipo de cada subagente que abriu e quais responderam. */
function agentesDoCodex(tmp, id, agentes, responderam) {
  fs.mkdirSync(path.join(tmp, 'sworn'), { recursive: true });
  fs.writeFileSync(arqDaPonte(id, tmp),
    JSON.stringify(Object.assign({ agentes: agentes }, responderam ? { responderam: responderam } : {})), 'utf8');
}
/** Banco do OpenCode 1.x com uma mensagem de assistente e as partes dadas; devolve o transcript_path. */
function banco(tmp, sessao, partes) {
  const { DatabaseSync } = require('node:sqlite');
  const arquivo = path.join(fs.mkdtempSync(path.join(tmp, 'oc-')), 'opencode.db');
  const db = new DatabaseSync(arquivo);
  db.exec('create table message (id text primary key, session_id text, time_created integer, time_updated integer, ' +
    'data text); create table part (id text primary key, message_id text, session_id text, time_created integer, ' +
    'time_updated integer, data text)');
  db.prepare('insert into message values (?, ?, ?, ?, ?)').run('msg_1', sessao, 1000, 1000,
    JSON.stringify({ id: 'msg_1', role: 'assistant' }));
  const ins = db.prepare('insert into part values (?, ?, ?, ?, ?, ?)');
  [PROVA].concat(partes).forEach((p, i) => ins.run('prt_' + i, 'msg_1', sessao, 1001 + i, 1001 + i, JSON.stringify(p)));
  db.close();
  return arquivo + '#' + sessao;
}
const tarefa = (agente, estado) => ({ id: 'prt_t', type: 'tool', tool: 'task', callID: 'call_t', state: Object.assign({
  input: { subagent_type: agente, description: 'consulta', prompt: 'veja a entrega' } }, estado) });
// a saida do teste que a entrega cola: sem ela, a trava 3 cobraria o bloco e o motivo viria somado
const PROVA = { id: 'prt_p', type: 'tool', tool: 'bash', callID: 'call_p', state: { status: 'completed',
  input: { command: 'node --test' }, output: '# pass 3\n# fail 0', metadata: { exit: 0 } } };
const FEITA = { status: 'completed', output: 'Verdict: deliver' };
const FALHOU = { status: 'error', error: 'Model not found: falso/sumiu' };
const comTmp = (fn) => { const t = fs.mkdtempSync(path.join(TMP, 'fecho-')); fn(t); };

test('advisor imitado: pela ponte, com a chave e sem consulta, o fecho da entrega AAA barra uma vez por sessao', () => {
  comTmp((tmp) => {
    for (const h of ['codex', 'opencode']) {
      const id = 'adv-' + h;
      const dir = cena(tmp, id, Object.assign({ advisor: MODELOS }, SO_AAA));
      const extra = h === 'opencode' ? { transcript_path: banco(tmp, id, [tarefa('general', FEITA)]) } : {};
      if (h === 'codex') agentesDoCodex(tmp, id, { a1: 'sworn:inspector' }, { a1: true });
      const r = fecho(tmp, id, dir, h, extra);
      assert.strictEqual(r.status, 0, r.stderr);
      assert.ok(r.json && r.json.decision === 'block', h + ': tinha de barrar: ' + r.stdout);
      const motivo = r.json.reason;
      assert.ok(motivo.startsWith(MOTIVO + '\n'), motivo);
      for (const pedaco of ['"src/a.js"', 'sworn-advisor', 'spawn_agent', 'subagent_type', 'once per session',
        '"portaoAdvisor": false']) assert.ok(motivo.includes(pedaco), pedaco + ' em: ' + motivo);
      assert.ok(!/advisorModel|US\$/.test(motivo), 'e o motivo da ponte, nao o do Claude Code');
      assert.ok(/^[\n\x20-\x7E]*$/.test(motivo), 'ASCII (R5)');
      assert.ok(motivo.split('\n').every((l) => l.length <= 80), 'linhas de ate 80 colunas');
      assert.strictEqual(sessaoDe(tmp, id).contadores.fecho_sem_advisor, 1);
      assert.strictEqual(fecho(tmp, id, dir, h, extra).json, null, 'a segunda passada libera');
      mudar(tmp, id, dir);
      assert.strictEqual(fecho(tmp, id, dir, h, extra).json, null, 'uma vez por sessao');
    }
  });
});

test('advisor imitado: a consulta respondida cala o portao; a que so abriu (Codex) ou falhou (OpenCode) nao conta', () => {
  comTmp((tmp) => {
    const chave = Object.assign({ advisor: MODELOS }, SO_AAA);
    const cx = cena(tmp, 'cx-ok', chave);
    agentesDoCodex(tmp, 'cx-ok', { a1: 'sworn:inspector', a2: 'sworn:advisor' }, { a2: true });
    assert.strictEqual(fecho(tmp, 'cx-ok', cx, 'codex').json, null, 'codex consultou');
    assert.strictEqual(sessaoDe(tmp, 'cx-ok').advisorVisto, true);
    // o advisor que abriu e nao respondeu (falhou, ou ninguem o esperou) nao e consulta; a resposta de outro agente nao vale por ele
    const semResposta = [['cx-abriu', undefined], ['cx-outro-respondeu', { a1: true }], ['cx-resposta-torta', { a2: 'true' }],
      ['cx-lista', ['a2']]];
    for (const [id, responderam] of semResposta) {
      const dir = cena(tmp, id, chave);
      agentesDoCodex(tmp, id, { a1: 'sworn:inspector', a2: 'sworn:advisor' }, responderam);
      const r = fecho(tmp, id, dir, 'codex');
      assert.ok(r.json && r.json.decision === 'block', id + ': tinha de barrar: ' + r.stdout);
    }
    // o estado de outra sessao nao vale
    const outra = cena(tmp, 'cx-outra', chave);
    assert.ok(fecho(tmp, 'cx-outra', outra, 'codex').json, 'a consulta de outra sessao nao conta');
    // cada nome na sessao dele: a cobranca e uma por sessao, e a segunda volta nao pode herdar a marca da primeira
    for (const [i, nome] of ['sworn-advisor', 'sworn:advisor'].entries()) {
      const id = 'oc-ok-' + i;
      const oc = cena(tmp, id, chave);
      const r = fecho(tmp, id, oc, 'opencode', { transcript_path: banco(tmp, id, [tarefa(nome, FEITA)]) });
      assert.strictEqual(r.status, 0, nome + ': ' + r.stderr);
      assert.strictEqual(r.json, null, nome + ': ' + r.stdout);
      assert.strictEqual(sessaoDe(tmp, id).advisorVisto, true, nome + ': a consulta foi vista, nao so calada');
    }
    const f = cena(tmp, 'oc-falhou', chave);
    const rf = fecho(tmp, 'oc-falhou', f, 'opencode', { transcript_path: banco(tmp, 'oc-falhou', [tarefa('sworn-advisor', FALHOU)]) });
    assert.ok(rf.json && rf.json.decision === 'block', 'o despacho que falhou nao e consulta: ' + rf.stdout);
    const rd = cena(tmp, 'oc-rodando', chave);
    const rr = fecho(tmp, 'oc-rodando', rd, 'opencode', { transcript_path: banco(tmp, 'oc-rodando',
      [tarefa('sworn-advisor', { status: 'running' })]) });
    assert.ok(rr.json && rr.json.decision === 'block', 'a consulta ainda rodando nao e consulta: ' + rr.stdout);
  });
});

test('advisor imitado: controles - calado sem a chave, sem o modelo do harness, chave desligada, fora do AAA', () => {
  comTmp((tmp) => {
    const casos = [
      ['sem-chave', SO_AAA, 'codex'],
      ['outro-harness', Object.assign({ advisor: { opencode: 'falso/forte' } }, SO_AAA), 'codex'],
      ['modelo-invalido', Object.assign({ advisor: { codex: 'gpt 6' } }, SO_AAA), 'codex'],
      ['desligada', Object.assign({ advisor: MODELOS, portaoAdvisor: false }, SO_AAA), 'codex'],
      ['fora-do-aaa', { advisor: MODELOS, marchas: { aaa: ['lib/**'] } }, 'codex'],
      ['sem-alegacao', Object.assign({ advisor: MODELOS }, SO_AAA), 'codex', null, 'Anotado; sigo na proxima tarefa.'],
      ['harness-fora', Object.assign({ advisor: MODELOS }, SO_AAA), 'qwen'],
      ['sem-harness', Object.assign({ advisor: MODELOS }, SO_AAA), ''],
      ['oc-sem-transcricao', Object.assign({ advisor: MODELOS }, SO_AAA), 'opencode'],
      ['oc-transcricao-sumiu', Object.assign({ advisor: MODELOS }, SO_AAA), 'opencode',
        { transcript_path: path.join(tmp, 'nao-existe', 'opencode.db#ses_x') }]
    ];
    for (const [nome, conteudo, harness, extra, mensagem] of casos) {
      const id = 'ctl-' + nome;
      const dir = cena(tmp, id, conteudo);
      const r = fecho(tmp, id, dir, harness, extra, mensagem);
      assert.strictEqual(r.status, 0, nome + ': ' + r.stderr);
      assert.strictEqual(r.json, null, nome + ': nao devia barrar: ' + r.stdout);
    }
  });
});

test('advisor imitado: no Codex a ponte marca quem respondeu no wait_agent, e so ai a consulta conta', () => {
  const o = { executar: () => '' };
  const id = 'codex-resp';
  const espera = (sessao, status, opcoes) => ponte.rodar('codex', 'ganchos-do-agente', { hook_event_name: 'PostToolUse',
    session_id: sessao, tool_name: 'multi_agent_v1wait_agent', tool_response: JSON.stringify({ status: status }) },
  opcoes || o);
  const abre = (sessao, agente, tipo) => ponte.rodar('codex', 'abrir-turno', { hook_event_name: 'UserPromptSubmit',
    session_id: sessao, agent_id: agente, agent_type: tipo, prompt: 'briefing' }, o);
  abre(id, 'id-9', 'sworn-advisor');
  abre(id, 'id-8', 'sworn-inspector');
  assert.strictEqual(advisor.consultouNaPonte('codex', { session_id: id }), false, 'abriu, ainda nao respondeu');
  espera(id, { 'id-9': { errored: 'model not found' }, 'id-8': { completed: 'v' } });
  assert.strictEqual(advisor.consultouNaPonte('codex', { session_id: id }), false, 'o advisor falhou; quem respondeu foi outro');
  espera(id + '-outra', { 'id-9': { completed: 'Verdict: deliver' } });
  assert.strictEqual(advisor.consultouNaPonte('codex', { session_id: id }), false, 'a resposta de outra sessao nao conta');
  espera(id, { 'id-9': { completed: '' } });
  espera(id, { 'id-9': { completed: ' \n' } });
  assert.strictEqual(advisor.consultouNaPonte('codex', { session_id: id }), false, 'o advisor que terminou sem texto nao e consulta');
  espera(id, { 'id-9': { completed: 'Verdict: deliver' } });
  assert.strictEqual(advisor.consultouNaPonte('codex', { session_id: id }), true);
  // o tipo de quem abriu depois nao se perde com a marca de quem respondeu
  abre(id, 'id-7', 'sworn-reader');
  const s = estadoDaPonte(id);
  assert.deepStrictEqual(s.agentes, { 'id-9': 'sworn:advisor', 'id-8': 'sworn:inspector', 'id-7': 'sworn:reader' });
  assert.deepStrictEqual(s.responderam, { 'id-8': true, 'id-9': true });
  // o subagente que abre enquanto o portao do handback roda nao perde o tipo: a marca foi gravada antes do portao
  const corrida = id + '-corrida';
  abre(corrida, 'id-9', 'sworn-advisor');
  espera(corrida, { 'id-9': { completed: 'v' } }, { executar: () => { abre(corrida, 'id-6', 'sworn-reader'); return ''; } });
  assert.deepStrictEqual(estadoDaPonte(corrida), { agentes: { 'id-9': 'sworn:advisor', 'id-6': 'sworn:reader' },
    responderam: { 'id-9': true } });
});

test('advisor imitado: no Codex a resposta que chega pelo SubagentStop tambem conta, na sessao do pai', () => {
  const o = { executar: () => '' };
  const id = 'codex-fim';
  // o evento que o Codex manda com os modelos novos (sonda de 2026-12-24): sessao do pai, id e tipo do subagente
  const fim = (sessao, agente, tipo, mensagem, opcoes) => ponte.rodar('codex', 'ganchos-do-agente', Object.assign({
    hook_event_name: 'SubagentStop', session_id: sessao, agent_id: agente, agent_type: tipo, stop_hook_active: false },
  mensagem === undefined ? {} : { last_assistant_message: mensagem }), opcoes || o);
  const consultou = () => advisor.consultouNaPonte('codex', { session_id: id });
  fim(id, 'id-1', 'sworn-inspector', 'v');
  assert.strictEqual(consultou(), false, 'quem respondeu foi outro agente');
  fim(id, 'id-2', 'sworn-advisor');
  fim(id, 'id-2', 'sworn-advisor', ' \n');
  fim(id, 'id-2', 'sworn-advisor', { texto: 'Verdict: deliver' });
  assert.strictEqual(consultou(), false, 'o advisor que terminou sem texto nao e consulta');
  fim(id + '-outra', 'id-2', 'sworn-advisor', 'Verdict: deliver');
  assert.strictEqual(consultou(), false, 'a resposta de outra sessao nao conta');
  fim(id, 'id-2', 'sworn-advisor', 'Verdict: deliver');
  assert.strictEqual(consultou(), true);
  assert.deepStrictEqual(estadoDaPonte(id), { agentes: { 'id-1': 'sworn:inspector', 'id-2': 'sworn:advisor' },
    responderam: { 'id-1': true, 'id-2': true } });
  // evento sem o id ou sem o tipo do subagente nao marca ninguem
  const torto = id + '-torto';
  fim(torto, undefined, 'sworn-advisor', 'Verdict: deliver');
  fim(torto, 'id-2', undefined, 'Verdict: deliver');
  // nem outro evento que traga os mesmos campos (so o SubagentStop e o fim do subagente)
  ponte.rodar('codex', 'ganchos-do-agente', { hook_event_name: 'SubagentStart', session_id: torto, agent_id: 'id-2',
    agent_type: 'sworn-advisor', last_assistant_message: 'Verdict: deliver' }, o);
  assert.strictEqual(advisor.consultouNaPonte('codex', { session_id: torto }), false);
  assert.strictEqual(fs.existsSync(arqDaPonte(torto)), false,
    'o evento torto nao grava estado');
  // a marca e gravada antes de o portao rodar: o subagente que abre nesse meio tempo nao perde o tipo
  const corrida = id + '-corrida';
  fim(corrida, 'id-2', 'sworn-advisor', 'Verdict: deliver', { executar: () => {
    ponte.rodar('codex', 'abrir-turno', { hook_event_name: 'UserPromptSubmit', session_id: corrida, agent_id: 'id-3',
      agent_type: 'sworn-reader', prompt: 'briefing' }, o);
    return '';
  } });
  assert.deepStrictEqual(estadoDaPonte(corrida), { agentes: { 'id-2': 'sworn:advisor', 'id-3': 'sworn:reader' },
    responderam: { 'id-2': true } });
});

test('advisor imitado: no Codex a marca que outro gancho gravou enquanto o portao rodava nao se perde', () => {
  const o = { executar: () => '' };
  const id = 'codex-junta';
  const pedido = (sessao, opcoes) => ponte.rodar('codex', 'abrir-turno', { hook_event_name: 'UserPromptSubmit',
    session_id: sessao, prompt: 'pedido do dono' }, opcoes || o);
  // o primeiro pedido do dono muda o estado depois do portao (bloqueouStop); o advisor responde nesse meio tempo
  pedido(id, { executar: () => {
    ponte.rodar('codex', 'ganchos-do-agente', { hook_event_name: 'SubagentStop', session_id: id, agent_id: 'id-2',
      agent_type: 'sworn-advisor', stop_hook_active: false, last_assistant_message: 'Verdict: deliver' }, o);
    return '';
  } });
  assert.strictEqual(advisor.consultouNaPonte('codex', { session_id: id }), true);
  assert.deepStrictEqual(estadoDaPonte(id), { bloqueouStop: false, agentes: { 'id-2': 'sworn:advisor' },
    responderam: { 'id-2': true } });
  // a juncao roda sob a trava do estado: a trava velha (de um processo que morreu) e tomada, e solta no fim
  const trava = arqDaPonte(id) + '.trava';
  fs.writeFileSync(trava, '', 'utf8');
  const velha = new Date(Date.now() - 60000);
  fs.utimesSync(trava, velha, velha);
  ponte.rodar('codex', 'ganchos-do-agente', { hook_event_name: 'SubagentStop', session_id: id, agent_id: 'id-5',
    agent_type: 'sworn-reader', stop_hook_active: false, last_assistant_message: 'lido' }, o);
  assert.strictEqual(estadoDaPonte(id).responderam['id-5'], true);
  assert.strictEqual(fs.existsSync(trava), false, 'a ponte grava sob a trava e a solta');
  // estado torto no disco (listas no lugar dos mapas) nao vira consulta na juncao
  fs.writeFileSync(arqDaPonte(id + '-listas'), JSON.stringify({ agentes: ['sworn:advisor'], responderam: [true] }), 'utf8');
  pedido(id + '-listas');
  assert.strictEqual(estadoDaPonte(id + '-listas').bloqueouStop, false, 'a ponte gravou por cima do estado torto');
  assert.strictEqual(advisor.consultouNaPonte('codex', { session_id: id + '-listas' }), false);
});

test('advisor imitado: consultouNaPonte devolve null quando nao ha o que ler', () => {
  assert.strictEqual(advisor.consultouNaPonte('codex', null), null);
  assert.strictEqual(advisor.consultouNaPonte('codex', {}), null);
  assert.strictEqual(advisor.consultouNaPonte('codex', { session_id: '' }), null);
  assert.strictEqual(advisor.consultouNaPonte('qwen', { session_id: 's' }), null);
  assert.strictEqual(advisor.consultouNaPonte('opencode', { session_id: 's' }), null);
  assert.strictEqual(advisor.consultouNaPonte('codex', { session_id: 'nunca-existiu' }), false);
  // estado que nao tem a forma da ponte (listas no lugar dos objetos) nao e consulta
  fs.mkdirSync(path.join(process.env.SWORN_TMP, 'sworn'), { recursive: true });
  fs.writeFileSync(arqDaPonte('listas'),
    JSON.stringify({ agentes: ['sworn:advisor'], responderam: [true] }), 'utf8');
  assert.strictEqual(advisor.consultouNaPonte('codex', { session_id: 'listas' }), false);
  // harness fora da lista nao le transcricao nenhuma, nem a que traz a consulta
  const feita = banco(TMP, 'ses_q', [tarefa('sworn-advisor', FEITA)]);
  assert.strictEqual(advisor.consultouNaPonte('opencode', { session_id: 's', transcript_path: feita }), true);
  assert.strictEqual(advisor.consultouNaPonte('qwen', { session_id: 's', transcript_path: feita }), null);
});

// o estado.ler tenta de novo o JSON rasgado antes de desistir: cerca de 3 s, num teste so dele
test('advisor imitado: estado rasgado da ponte do Codex e false, sem lancar', () => {
  fs.mkdirSync(path.join(process.env.SWORN_TMP, 'sworn'), { recursive: true });
  fs.writeFileSync(arqDaPonte('rasgado'), '{"agentes": {', 'utf8');
  assert.strictEqual(advisor.consultouNaPonte('codex', { session_id: 'rasgado' }), false);
});
