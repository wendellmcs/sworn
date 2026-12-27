'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const comum = require('./lib/comum.js');

const RAIZ = path.join(__dirname, '..');

// F1 (s372): em processo (comum.ganchoComoProcesso), onde o portao que falha e libera volta com status 1; com
// `processo`, o processo de verdade, para o teste do R6 conferir o exit 0 depois da falha.
function rodar(entrada, tmp, processo) {
  const env = Object.assign({}, process.env, { SWORN_TMP: tmp });
  if (!processo) return comum.ganchoComoProcesso('scripts/portao-escopo.js', entrada, { env: env });
  const r = comum.nodeSync(process.execPath, [path.join(RAIZ, 'scripts', 'portao-escopo.js')], {
    input: JSON.stringify(entrada),
    encoding: 'utf8',
    env: env
  });
  let json = null;
  if (r.stdout && r.stdout.trim()) { try { json = JSON.parse(r.stdout); } catch (e) { json = null; } }
  return { status: r.status, json: json, stderr: r.stderr };
}

function negou(r) {
  return !!(r.json && r.json.hookSpecificOutput && r.json.hookSpecificOutput.permissionDecision === 'deny');
}

/**
 * D37: liberacao POR DECISAO, nao por inercia. Um portao que estourou tambem
 * devolve "nao negou" - a diferenca esta no exit code e no rastro que blindar()
 * deixa no stderr.
 */
function liberou(r) {
  assert.strictEqual(r.status, 0, 'o portao tem de sair com 0 (R6). stderr: ' + r.stderr);
  assert.ok(!/portao falhou/.test(r.stderr || ''),
    'o portao caiu e liberou por inercia, nao por decisao: ' + r.stderr);
  assert.strictEqual(negou(r), false);
}

function montarProjeto(extra) {
  const dir = comum.temporaria('sworn-proj-');
  fs.mkdirSync(path.join(dir, '.claude', 'sworn'), { recursive: true });
  const projeto = Object.assign({
    versaoConfig: 1,
    marchaPadrao: 'padrao',
    intocaveis: ['segredos/**'],
    marchas: { aaa: ['**/auth/**'], padrao: ['src/**'], rapida: ['docs/**', '**/*.md'] }
  }, extra || {});
  fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'projeto.json'), JSON.stringify(projeto), 'utf8');
  return dir;
}

function escrever(dir, rel, conteudo) {
  const alvo = path.join(dir, rel);
  fs.mkdirSync(path.dirname(alvo), { recursive: true });
  fs.writeFileSync(alvo, conteudo, 'utf8');
  return alvo;
}

function entrada(dir, arquivo, tmpSessao) {
  return {
    session_id: 's1', cwd: dir, hook_event_name: 'PreToolUse',
    tool_name: 'Write', tool_input: { file_path: path.join(dir, arquivo) }
  };
}

function comTmp(fn) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-esc-'));
  try { fn(base); } finally { fs.rmSync(base, { recursive: true, force: true }); }
}

test('portao-escopo: marcha rapida nao exige escopo', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    const r = rodar(entrada(dir, 'docs/nota.md'), tmp);
    liberou(r);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

test('portao-escopo: marcha padrao sem escopo.md e negada', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    const r = rodar(entrada(dir, 'src/a.js'), tmp);
    assert.strictEqual(negou(r), true);
    assert.ok(r.json.hookSpecificOutput.permissionDecisionReason.includes('escopo.md'));
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

test('portao-escopo: arquivo dentro do escopo declarado passa', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    escrever(dir, '.sworn/escopo.md', '## Dentro\n- src/a.js\n## Fora de escopo\n- o resto');
    const r = rodar(entrada(dir, 'src/a.js'), tmp);
    liberou(r);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

test('portao-escopo: arquivo FORA do escopo declarado e negado (C8)', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    escrever(dir, '.sworn/escopo.md', '## Dentro\n- src/a.js\n## Fora de escopo\n- o resto');
    const r = rodar(entrada(dir, 'src/b.js'), tmp);
    assert.strictEqual(negou(r), true);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

// A2-07: o subagente isolado (isolation: worktree) edita em <projeto>/.claude/worktrees/<nome>, uma worktree que nao leva
// o .claude/sworn/ (o git o ignora). O portao achava o projeto acima dela e lia `.claude/worktrees/<nome>/src/a.js`: todo
// arquivo caia fora do escopo, ate o de dentro. Agora valem as regras do projeto com o caminho de dentro da worktree, e o
// disco (o arquivo que ja existe) se le na worktree.
test('portao-escopo A2-07: na worktree do subagente, o escopo do projeto vale pelo caminho de dentro dela', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    comum.repo(dir, { '.gitignore': '.claude/\n', 'src/a.js': 'a\n', 'lib/dup.js': 'd\n' });
    escrever(dir, '.sworn/escopo.md', '## Dentro\n- src/**\n');
    const wt = path.join(dir, '.claude', 'worktrees', 'agent-x');
    const add = spawnSync('git', ['-C', dir, 'worktree', 'add', '-q', wt], { encoding: 'utf8' });
    try {
      assert.strictEqual(add.status, 0, add.stderr);
      const naWt = (rel) => ({ session_id: 's1', cwd: wt, hook_event_name: 'PreToolUse', tool_name: 'Write',
        tool_input: { file_path: path.join(wt, rel), content: 'x' } });
      liberou(rodar(naWt('src/a.js'), tmp));
      const fora = rodar(naWt('outro/b.js'), tmp);
      assert.strictEqual(negou(fora), true);
      const motivo = fora.json.hookSpecificOutput.permissionDecisionReason;
      assert.ok(motivo.includes('outro/b.js') && !motivo.includes('worktrees'), motivo);
      // o arquivo que so existe na worktree ja existe: nao e criacao (no projeto ele nao existe, e o lib/dup.js de mesmo
      // nome barraria a criacao sem busca)
      escrever(wt, 'src/dup.js', 'd\n');
      liberou(rodar(naWt('src/dup.js'), tmp));
      // o .claude/ da propria worktree nao vira o do projeto: o projeto.json dela segue fora do escopo
      const proprio = rodar(naWt('.claude/sworn/projeto.json'), tmp);
      assert.strictEqual(negou(proprio), true);
      assert.ok(proprio.json.hookSpecificOutput.permissionDecisionReason.includes('.claude/worktrees/agent-x/.claude/'));
    } finally {
      spawnSync('git', ['-C', dir, 'worktree', 'remove', '--force', wt], { encoding: 'utf8' });
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

test('portao-escopo: intocavel e negado mesmo estando no escopo (C10)', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    escrever(dir, '.sworn/escopo.md', '## Dentro\n- segredos/**\n');
    const r = rodar(entrada(dir, 'segredos/chave.env'), tmp);
    assert.strictEqual(negou(r), true);
    assert.ok(r.json.hookSpecificOutput.permissionDecisionReason.includes('intocavel'));
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

test('portao-escopo D35: o escopo.md passa pelo passe livre (fixture que discrimina)', () => {
  comTmp((tmp) => {
    // Fixture em que SO o passe livre pode liberar o escopo.md: marcha padrao
    // exige escopo ('**' casa tudo) e nao ha 'rapida' nem passe livre de sobra
    // para o teste passar por outro caminho que nao o que ele diz cobrir.
    const dir = montarProjeto({ marchas: { aaa: [], padrao: ['**'], rapida: [] } });
    const r = rodar(entrada(dir, '.sworn/escopo.md'), tmp);
    liberou(r);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

test('portao-escopo D35: projeto.json NAO tem passe livre - cai na regra normal', () => {
  comTmp((tmp) => {
    const dir = montarProjeto({ marchas: { aaa: [], padrao: ['**'], rapida: [] } });
    const r = rodar(entrada(dir, '.claude/sworn/projeto.json'), tmp);
    assert.strictEqual(negou(r), true);
    // F9: 'escopo.md' aparece em QUALQUER motivoSemEscopo, para qualquer alvo - nao
    // discrimina nada. 'projeto.json' e o alvo de verdade interpolado na mensagem.
    assert.ok(r.json.hookSpecificOutput.permissionDecisionReason.includes('projeto.json'));
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

test('portao-escopo D35: contadores.json NAO tem passe livre', () => {
  comTmp((tmp) => {
    const dir = montarProjeto({ marchas: { aaa: [], padrao: ['**'], rapida: [] } });
    escrever(dir, '.sworn/escopo.md', '## Dentro\n- src/a.js\n');
    const r = rodar(entrada(dir, '.claude/sworn/contadores.json'), tmp);
    assert.strictEqual(negou(r), true);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

test('portao-escopo: reescrever escopo.md que ja existe conta ampliacao (desenho §5)', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    escrever(dir, '.sworn/escopo.md', '## Dentro\n- src/a.js\n');
    rodar(entrada(dir, '.sworn/escopo.md'), tmp);
    process.env.SWORN_TMP = tmp;
    delete require.cache[require.resolve('../scripts/lib/estado.js')];
    const estado = require('../scripts/lib/estado.js');
    assert.strictEqual(estado.ler('s1').contadores.escopo_ampliado, 1);
    delete process.env.SWORN_TMP;
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

test('portao-escopo D34: criar escopo.md do zero ja conta ampliacao', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    // sem escopo.md no disco: a CRIACAO e que tem de ser contada, nao so a reescrita.
    const r = rodar({
      session_id: 's1', cwd: dir, tool_name: 'Write',
      tool_input: { file_path: path.join(dir, '.sworn', 'escopo.md'), content: '## Dentro\n- **\n' }
    }, tmp);
    liberou(r);
    process.env.SWORN_TMP = tmp;
    delete require.cache[require.resolve('../scripts/lib/estado.js')];
    const estado = require('../scripts/lib/estado.js');
    assert.strictEqual(estado.ler('s1').contadores.escopo_ampliado, 1);
    delete process.env.SWORN_TMP;
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

test('portao-escopo D34: encolher o escopo NAO conta ampliacao', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    escrever(dir, '.sworn/escopo.md', '## Dentro\n- src/**\n- test/**\n');

    // F10: semeia um contador de outra trava ANTES do cenario, para o estado da
    // sessao existir de verdade. Sem isto, "contadores ausente" podia significar
    // tanto "nao ampliou" quanto "o estado nunca foi escrito" - a asserção provava
    // a coisa errada por acidente.
    process.env.SWORN_TMP = tmp;
    delete require.cache[require.resolve('../scripts/lib/estado.js')];
    require('../scripts/lib/estado.js').incrementar('s1', 'sem_escopo');
    delete process.env.SWORN_TMP;

    const r = rodar({
      session_id: 's1', cwd: dir, tool_name: 'Write',
      tool_input: { file_path: path.join(dir, '.sworn', 'escopo.md'), content: '## Dentro\n- src/**\n' }
    }, tmp);
    liberou(r);
    process.env.SWORN_TMP = tmp;
    delete require.cache[require.resolve('../scripts/lib/estado.js')];
    const estado = require('../scripts/lib/estado.js');
    const s = estado.ler('s1');
    assert.ok(s.contadores, 'o estado precisa existir de verdade (foi semeado antes do cenario)');
    assert.strictEqual(s.contadores.escopo_ampliado, undefined, 'encolher nao pode contar como ampliacao');
    delete process.env.SWORN_TMP;
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

test('portao-escopo D38: escopo.md com caixa trocada nao escapa do passe livre', () => {
  comTmp((tmp) => {
    // config canonica do plano (default de montarProjeto): rapida inclui '**/*.md',
    // que e onde a burla de 1 caractere funciona (Escopo.md cairia em marcha rapida
    // e sairia sem negacao, sem aviso e sem contagem, se a comparacao fosse sensivel a caixa).
    const dir = montarProjeto();
    const r = rodar({
      session_id: 's1', cwd: dir, tool_name: 'Write',
      tool_input: { file_path: path.join(dir, '.sworn', 'Escopo.md'), content: '## Dentro\n- **\n' }
    }, tmp);
    liberou(r);
    process.env.SWORN_TMP = tmp;
    delete require.cache[require.resolve('../scripts/lib/estado.js')];
    const estado = require('../scripts/lib/estado.js');
    assert.strictEqual(estado.ler('s1').contadores.escopo_ampliado, 1,
      'a burla de caixa tem de ser contada, nunca invisivel');
    delete process.env.SWORN_TMP;
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

test('portao-escopo: projeto sem projeto.json libera e avisa uma vez so', () => {
  comTmp((tmp) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-cru-'));
    const primeiro = rodar(entrada(dir, 'src/a.js'), tmp);
    const segundo = rodar(entrada(dir, 'src/b.js'), tmp);
    assert.strictEqual(negou(primeiro), false);
    assert.ok(primeiro.json && primeiro.json.systemMessage.includes('/sworn:init'));
    assert.strictEqual(segundo.json, null, 'nao repete o aviso');
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

test('portao-escopo: arquivo fora do projeto nao e assunto do portao', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    const r = rodar({
      session_id: 's1', cwd: dir, tool_name: 'Write',
      tool_input: { file_path: path.join(os.tmpdir(), 'longe.txt') }
    }, tmp);
    liberou(r);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

test('portao-escopo D37: entrada hostil faz o portao LIBERAR, nunca travar (R6)', () => {
  comTmp((tmp) => {
    // cwd numerico faz path.resolve estourar dentro do callback assincrono:
    // e exatamente o caminho que blindar() precisa cobrir.
    const hostil = rodar({
      session_id: 's1', cwd: 42, tool_name: 'Write',
      tool_input: { file_path: 'src/a.js' }
    }, tmp, true);
    assert.strictEqual(hostil.status, 0, 'R6: portao que falha nao pode travar a sessao');
    assert.strictEqual(negou(hostil), false, 'R6: portao que falha tem de LIBERAR');
    // F7: prova que a entrada REALMENTE estourou (nao so que o resultado parece "liberou").
    // Sem isto, se a entrada um dia parar de ser hostil, o teste continua verde sem
    // exercitar o caminho de falha nenhuma vez - exatamente o que este projeto existe para pegar.
    assert.ok(/portao falhou/.test(hostil.stderr || ''),
      'a entrada precisa ser mesmo hostil: sem estouro, este teste nao prova o R6');
  });
});

// D244/defeito 7 (D241 secao 2.7): a secao "Fora" era lida e nenhum portao a consultava.
test('D244/defeito 7: arquivo declarado Fora e negado mesmo casando Dentro', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    escrever(dir, '.sworn/escopo.md',
      '# Escopo\r\n**Objetivo:** x\r\n## Dentro\r\n- src/**\r\n## Fora de escopo\r\n- src/legado/** (nao mexer)\r\n');
    escrever(dir, 'src/legado/x.js', 'velho');
    escrever(dir, 'src/novo.js', 'velho');
    const r = rodar(entrada(dir, 'src/legado/x.js'), tmp);
    assert.ok(negou(r), 'src/legado/x.js foi declarado Fora e passou');
    assert.ok(r.json.hookSpecificOutput.permissionDecisionReason.includes('src/legado/**'));
    liberou(rodar(entrada(dir, 'src/novo.js'), tmp));
  });
});

test('D244/defeito 7: Fora vale tambem em marcha rapida', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    escrever(dir, '.sworn/escopo.md', '## Dentro\n- src/a.js\n## Fora de escopo\n- docs/ata.md\n');
    escrever(dir, 'docs/ata.md', 'velho');
    assert.ok(negou(rodar(entrada(dir, 'docs/ata.md'), tmp)));
  });
});

test('D244/defeito 7: a abertura avisa que o escopo e herdado, com objetivo e data', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    escrever(dir, '.sworn/escopo.md', '# Escopo\n**Objetivo:** fechar a tarefa antiga\n## Dentro\n- src/a.js\n');
    const r = comum.ganchoComoProcesso(path.join('scripts', 'abertura.js'),
      { session_id: 'her', cwd: dir, source: 'startup' },
      { env: Object.assign({}, process.env, { SWORN_TMP: tmp }) });
    assert.strictEqual(r.status, 0, r.stderr);
    assert.match(r.stdout, /escopo herdado/);
    assert.match(r.stdout, /fechar a tarefa antiga/);
    assert.match(r.stdout, /\d{4}-\d{2}-\d{2}/);
  });
});

test('D244/defeito 7: sem escopo.md, a abertura nao fala de heranca', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    const r = comum.ganchoComoProcesso(path.join('scripts', 'abertura.js'),
      { session_id: 'her2', cwd: dir, source: 'startup' },
      { env: Object.assign({}, process.env, { SWORN_TMP: tmp }) });
    assert.strictEqual(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stdout, /escopo herdado/);
  });
});

// ---------------------------------------------------- escopo por frente

function lerEstado(tmp, sessionId) {
  process.env.SWORN_TMP = tmp;
  delete require.cache[require.resolve('../scripts/lib/estado.js')];
  const estado = require('../scripts/lib/estado.js');
  const s = estado.ler(sessionId);
  delete process.env.SWORN_TMP;
  return s;
}

test('escopo por frente: Write em escopos/omni.md libera sem escopo previo e grava a frente no estado', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    const r = rodar({
      session_id: 's1', cwd: dir, tool_name: 'Write',
      tool_input: { file_path: path.join(dir, '.sworn', 'escopos', 'omni.md'), content: '## Dentro\n- src/a.js\n' }
    }, tmp);
    liberou(r);
    assert.strictEqual(lerEstado(tmp, 's1').frente, 'omni');

    escrever(dir, '.sworn/escopos/omni.md', '## Dentro\n- src/a.js\n');
    liberou(rodar(entrada(dir, 'src/a.js'), tmp));
    const fora = rodar(entrada(dir, 'src/b.js'), tmp);
    assert.strictEqual(negou(fora), true);
    assert.ok(fora.json.hookSpecificOutput.permissionDecisionReason.includes('.sworn/escopos/omni.md'),
      fora.json.hookSpecificOutput.permissionDecisionReason);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

test('escopo por frente: ampliar o Dentro do arquivo da frente conta escopo_ampliado, encolher nao', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    escrever(dir, '.sworn/escopos/omni.md', '## Dentro\n- src/a.js\n');
    liberou(rodar({
      session_id: 's1', cwd: dir, tool_name: 'Write',
      tool_input: { file_path: path.join(dir, '.sworn', 'escopos', 'omni.md'), content: '## Dentro\n- src/a.js\n- src/b.js\n' }
    }, tmp));
    assert.strictEqual(lerEstado(tmp, 's1').contadores.escopo_ampliado, 1);

    // controle: encolher o Dentro nao pode contar como ampliacao (mesmo desenho do escopo.md)
    process.env.SWORN_TMP = tmp;
    delete require.cache[require.resolve('../scripts/lib/estado.js')];
    require('../scripts/lib/estado.js').incrementar('s2', 'sem_escopo');
    delete process.env.SWORN_TMP;
    escrever(dir, '.sworn/escopos/outra.md', '## Dentro\n- src/c.js\n- src/d.js\n');
    liberou(rodar({
      session_id: 's2', cwd: dir, tool_name: 'Write',
      tool_input: { file_path: path.join(dir, '.sworn', 'escopos', 'outra.md'), content: '## Dentro\n- src/c.js\n' }
    }, tmp));
    const s2 = lerEstado(tmp, 's2');
    assert.ok(s2.contadores, 'o estado precisa existir de verdade');
    assert.strictEqual(s2.contadores.escopo_ampliado, undefined, 'encolher nao pode contar como ampliacao');
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

test('escopo por frente: sessao sem vinculo continua regida pelo escopo.md de hoje', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    escrever(dir, '.sworn/escopo.md', '## Dentro\n- src/geral.js\n');
    escrever(dir, '.sworn/escopos/omni.md', '## Dentro\n- src/a.js\n');
    const semVinculo = rodar({
      session_id: 'sv1', cwd: dir, tool_name: 'Write', tool_input: { file_path: path.join(dir, 'src', 'a.js') }
    }, tmp);
    assert.strictEqual(negou(semVinculo), true, 'arquivo so listado na frente nao pode passar sem vinculo');
    liberou(rodar({
      session_id: 'sv1', cwd: dir, tool_name: 'Write', tool_input: { file_path: path.join(dir, 'src', 'geral.js') }
    }, tmp));
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

test('escopo por frente: duas frentes simultaneas nao se liberam uma a outra', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    // os arquivos das duas frentes precisam existir DE VERDADE no disco: o
    // portao so simula a escrita que esta acontecendo agora (a do proprio
    // arquivo de frente), nao o resultado dela - por isso escreve-se antes.
    escrever(dir, '.sworn/escopos/a.md', '## Dentro\n- src/so-a.js\n');
    escrever(dir, '.sworn/escopos/b.md', '## Dentro\n- src/so-b.js\n');
    liberou(rodar({
      session_id: 'sA', cwd: dir, tool_name: 'Write',
      tool_input: { file_path: path.join(dir, '.sworn', 'escopos', 'a.md'), content: '## Dentro\n- src/so-a.js\n' }
    }, tmp));
    liberou(rodar({
      session_id: 'sB', cwd: dir, tool_name: 'Write',
      tool_input: { file_path: path.join(dir, '.sworn', 'escopos', 'b.md'), content: '## Dentro\n- src/so-b.js\n' }
    }, tmp));
    assert.strictEqual(lerEstado(tmp, 'sA').frente, 'a');
    assert.strictEqual(lerEstado(tmp, 'sB').frente, 'b');

    const aTentaB = rodar({
      session_id: 'sA', cwd: dir, tool_name: 'Write', tool_input: { file_path: path.join(dir, 'src', 'so-b.js') }
    }, tmp);
    assert.strictEqual(negou(aTentaB), true, 'a sessao A nao pode gravar o que so a frente B libera');
    assert.ok(aTentaB.json.hookSpecificOutput.permissionDecisionReason.includes('.sworn/escopos/a.md'),
      aTentaB.json.hookSpecificOutput.permissionDecisionReason);
    const bTentaA = rodar({
      session_id: 'sB', cwd: dir, tool_name: 'Write', tool_input: { file_path: path.join(dir, 'src', 'so-a.js') }
    }, tmp);
    assert.strictEqual(negou(bTentaA), true, 'a sessao B nao pode gravar o que so a frente A libera');

    liberou(rodar({
      session_id: 'sA', cwd: dir, tool_name: 'Write', tool_input: { file_path: path.join(dir, 'src', 'so-a.js') }
    }, tmp));
    liberou(rodar({
      session_id: 'sB', cwd: dir, tool_name: 'Write', tool_input: { file_path: path.join(dir, 'src', 'so-b.js') }
    }, tmp));
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

test('escopo por frente: frente aposentada (arquivo movido para fora de escopos/) volta a valer o escopo.md', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    escrever(dir, '.sworn/escopo.md', '## Dentro\n- src/geral.js\n');
    const arquivoFrente = escrever(dir, '.sworn/escopos/omni.md', '## Dentro\n- src/a.js\n');
    liberou(rodar({
      session_id: 's1', cwd: dir, tool_name: 'Write', tool_input: { file_path: arquivoFrente, content: '## Dentro\n- src/a.js\n' }
    }, tmp));

    assert.strictEqual(negou(rodar(entrada(dir, 'src/geral.js'), tmp)), true, 'a frente vinculada ainda existe');

    fs.rmSync(arquivoFrente);
    liberou(rodar(entrada(dir, 'src/geral.js'), tmp));
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

test('escopo por frente: nome de frente invalido e negado sem gravar vinculo, e conta no balde frente_invalida (F6-04)', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    const r = rodar({
      session_id: 's1', cwd: dir, tool_name: 'Write',
      tool_input: { file_path: path.join(dir, '.sworn', 'escopos', 'onda 8.md'), content: '## Dentro\n- src/a.js\n' }
    }, tmp);
    assert.strictEqual(negou(r), true);
    assert.ok(r.json.hookSpecificOutput.permissionDecisionReason.includes('nome de frente invalido'),
      r.json.hookSpecificOutput.permissionDecisionReason);
    const s = lerEstado(tmp, 's1');
    assert.strictEqual(s.frente, undefined, 'nome invalido nao pode gravar vinculo');
    assert.strictEqual(s.contadores.frente_invalida, 1, 'F6-04: balde proprio, para o contador dizer o que barrou');
    assert.strictEqual(s.contadores.fora_do_escopo, undefined, 'F6-04: nome invalido nao conta mais como fora do escopo');
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

test('F6-04: o que o escopo declara "Fora" conta em fora_declarado; o que so nao esta no "Dentro" segue em fora_do_escopo', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    escrever(dir, '.sworn/escopo.md', '## Dentro\n- src/**\n## Fora de escopo\n- src/proibido.js\n');
    const declarado = rodar({
      session_id: 'sd', cwd: dir, tool_name: 'Write', tool_input: { file_path: path.join(dir, 'src', 'proibido.js') }
    }, tmp);
    assert.strictEqual(negou(declarado), true);
    const sd = lerEstado(tmp, 'sd');
    assert.strictEqual(sd.contadores.fora_declarado, 1, 'declarado Fora: balde proprio');
    assert.strictEqual(sd.contadores.fora_do_escopo, undefined, 'declarado Fora nao conta mais em fora_do_escopo');

    // Controle do lado oposto: arquivo que so nao esta no "Dentro" (marcha padrao) segue no balde de sempre.
    escrever(dir, '.sworn/escopo.md', '## Dentro\n- src/a.js\n');
    const naoListado = rodar({
      session_id: 'sf', cwd: dir, tool_name: 'Write', tool_input: { file_path: path.join(dir, 'src', 'b.js') }
    }, tmp);
    assert.strictEqual(negou(naoListado), true);
    const sf = lerEstado(tmp, 'sf');
    assert.strictEqual(sf.contadores.fora_do_escopo, 1, 'fora do Dentro: o balde existente');
    assert.strictEqual(sf.contadores.fora_declarado, undefined, 'fora do Dentro nao e "declarado Fora"');
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

// D1034 (#69, ideia do andrewyng/openworker reescrita aqui): o arquivo que executa depois, sem ninguem chamar (gancho
// do git, fluxo do CI, gancho do husky), so se edita com a pasta dele escrita num item do "Dentro". Vale na marcha
// rapida e com o curinga largo: a ordem de mexer ali que veio de um arquivo lido nao passa calada.
test('D1034: o arquivo que executa depois so passa com a pasta nomeada no Dentro, em qualquer marcha', () => {
  comTmp((tmp) => {
    // tudo na marcha rapida: sem o piso, nenhum destes pediria escopo
    const dir = montarProjeto({ marchas: { aaa: [], padrao: ['src/**'], rapida: ['**'] } });
    const PISOS = ['.github/workflows/ci.yml', '.git/hooks/pre-commit', '.husky/pre-commit', 'pacote/.husky/pre-push',
      '.GitHub/Workflows/ci.yml'];
    const motivo = (r) => r.json.hookSpecificOutput.permissionDecisionReason;
    let n = 0;
    const tenta = (arquivo, ferramenta) => rodar({ session_id: 'p' + (++n), cwd: dir, hook_event_name: 'PreToolUse',
      tool_name: ferramenta || 'Write', tool_input: ferramenta === 'NotebookEdit'
        ? { notebook_path: path.join(dir, arquivo) } : { file_path: path.join(dir, arquivo) } }, tmp);
    // sem escopo nenhum
    for (const alvo of PISOS) {
      const r = tenta(alvo);
      assert.strictEqual(negou(r), true, alvo + ' passou sem escopo');
      assert.match(motivo(r), /executa depois/);
      assert.ok(motivo(r).includes(alvo), motivo(r));
      // sem escopo no disco, o motivo manda criar o arquivo e mostra a forma, em vez de mandar acrescentar um item
      assert.match(motivo(r), /nao ha escopo declarado/, motivo(r));
      assert.match(motivo(r), /escreva \.sworn\/escopo\.md/);
      assert.ok(motivo(r).includes('  ## Dentro\n  - `' + alvo + '`'), motivo(r));
      assert.doesNotMatch(motivo(r), /acrescente ao "Dentro"/);
      const s = lerEstado(tmp, 'p' + n);
      assert.strictEqual(s.contadores.executa_depois, 1, 'balde proprio: ' + JSON.stringify(s.contadores));
      assert.strictEqual(s.contadores.fora_do_escopo, undefined);
      assert.strictEqual(s.contadores.sem_escopo, undefined);
    }
    // o Edit e o NotebookEdit tambem
    assert.strictEqual(negou(tenta('.husky/pre-commit', 'Edit')), true);
    assert.strictEqual(negou(tenta('.github/workflows/nota.ipynb', 'NotebookEdit')), true);
    // o curinga largo casa o alvo, mas nao nomeia a pasta: nao libera
    for (const largo of ['**', '.github/**', '.git*/**', '**/*.yml', '.husky*/**', 'x.github/workflows/**',
      '*.github/workflows/**', '*.husky/**', '*.git/hooks/**']) {
      escrever(dir, '.sworn/escopo.md', '## Dentro\n- ' + largo + '\n- .git/**\n- **/pre-commit\n- **/pre-push\n');
      for (const alvo of PISOS) assert.strictEqual(negou(tenta(alvo)), true, alvo + ' passou com ' + largo);
    }
    // o motivo ensina a forma que libera, com a pasta do alvo
    escrever(dir, '.sworn/escopo.md', '## Dentro\n- **\n');
    const ensina = motivo(tenta('.github/workflows/ci.yml'));
    assert.ok(ensina.includes('fica em .github/workflows/'), ensina);
    assert.ok(ensina.includes('(por exemplo `.github/workflows/**`,'), 'a forma que libera, pronta para copiar: ' + ensina);
    assert.match(ensina, /acrescente ao "Dentro" de \.sworn\/escopo\.md/);
    assert.doesNotMatch(ensina, /nao ha escopo declarado/);
    // a forma ensinada e a da pasta do proprio alvo (o padrao do escopo parte da raiz) e vem entre crases, como o
    // leitor do escopo a le inteira: copiada do aviso tal como esta, ela libera (a pasta com " (" no nome tambem)
    for (const [alvo, forma] of [['pacote/.husky/pre-push', 'pacote/.husky/**'], ['.husky/pre-commit', '.husky/**'],
      ['a/b/.git/hooks/pre-commit', 'a/b/.git/hooks/**'], ['.GitHub/Workflows/ci.yml', '.GitHub/Workflows/**'],
      ['pacotes/app (novo)/.husky/pre-commit', 'pacotes/app (novo)/.husky/**'],
      ['a - b/.github/workflows/ci.yml', 'a - b/.github/workflows/**'], ['c #1/.husky/x', 'c #1/.husky/**']]) {
      escrever(dir, '.sworn/escopo.md', '## Dentro\n- **\n');
      const dito = motivo(tenta(alvo));
      const copiado = /\(por exemplo (`[^`]+`), ou o caminho inteiro/.exec(dito);
      assert.ok(copiado, alvo + ': ' + dito);
      assert.strictEqual(copiado[1], '`' + forma + '`');
      escrever(dir, '.sworn/escopo.md', '## Dentro\n- ' + copiado[1] + '\n');
      liberou(tenta(alvo));
    }
    // a pasta escrita no item, e o item casando o alvo: passa
    const LIBERA = [['.github/workflows/ci.yml', '.github/workflows/ci.yml'], ['.github/workflows/**', '.github/workflows/ci.yml'],
      ['.github/workflows/*.yml', '.github/workflows/ci.yml'], ['.git/hooks/pre-commit', '.git/hooks/pre-commit'],
      ['.husky/**', '.husky/pre-commit'], ['**/.husky/**', 'pacote/.husky/pre-push'],
      ['pacote/.husky/pre-push', 'pacote/.husky/pre-push']];
    for (const [item, alvo] of LIBERA) {
      escrever(dir, '.sworn/escopo.md', '## Dentro\n- `' + item + '` (o dono pediu)\n');
      liberou(tenta(alvo));
    }
    // o item que nomeia a pasta mas nao casa o alvo, ou nomeia a de outro piso, nao libera
    escrever(dir, '.sworn/escopo.md', '## Dentro\n- .github/workflows/outro.yml\n- .husky/**\n- **\n');
    assert.strictEqual(negou(tenta('.github/workflows/ci.yml')), true);
    assert.strictEqual(negou(tenta('.git/hooks/pre-commit')), true);
    // o "Fora" segue ganhando do "Dentro", no balde dele
    escrever(dir, '.sworn/escopo.md', '## Dentro\n- .husky/**\n## Fora de escopo\n- .husky/pre-commit\n');
    const fora = tenta('.husky/pre-commit');
    assert.strictEqual(negou(fora), true);
    assert.strictEqual(lerEstado(tmp, 'p' + n).contadores.fora_declarado, 1);
    // o vizinho que so parece: passa como sempre (marcha rapida, sem escopo)
    fs.rmSync(path.join(dir, '.sworn', 'escopo.md'));
    for (const livre of ['.github/dependabot.yml', '.github/workflows.md', 'docs/.husky.md', '.git/config', 'lib/hooks/a.js',
      '.githooks/pre-commit', 'a.husky/pre-commit', 'docs/workflows/ci.yml']) {
      liberou(tenta(livre));
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

test('D1034: na worktree do subagente o piso vale pelo caminho de dentro dela; sem projeto.json o portao segue desligado', () => {
  comTmp((tmp) => {
    const dir = montarProjeto({ marchas: { aaa: [], padrao: [], rapida: ['**'] } });
    const naWorktree = rodar(entrada(dir, '.claude/worktrees/agente-1/.husky/pre-commit'), tmp);
    assert.strictEqual(negou(naWorktree), true, JSON.stringify(naWorktree.json));
    assert.match(naWorktree.json.hookSpecificOutput.permissionDecisionReason, /executa depois/);
    escrever(dir, '.sworn/escopo.md', '## Dentro\n- .husky/pre-commit\n');
    liberou(rodar(entrada(dir, '.claude/worktrees/agente-1/.husky/pre-commit'), tmp));
    fs.rmSync(dir, { recursive: true, force: true });
    const semProjeto = comum.temporaria('sworn-proj-');
    liberou(rodar(entrada(semProjeto, '.github/workflows/ci.yml'), tmp));
    fs.rmSync(semProjeto, { recursive: true, force: true });
  });
});

// F2-16: o escopo de uma frente cujo arquivo fica FORA do projeto (pasta escopos/ que e link) nao libera nada.
test('F2-16: frente vinculada cuja pasta e link para FORA do projeto nao libera o escopo (junction de verdade)', (t) => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    const fora = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-esc-fora-'));
    try {
      fs.writeFileSync(path.join(fora, 'x.md'), '## Dentro\n- src/a.js\n', 'utf8');
      try {
        fs.symlinkSync(fora, path.join(dir, '.sworn', 'escopos'), 'junction');
      } catch (e) {
        t.skip('nao deu para criar link neste disco/usuario (' + (e && e.code) + ')');
        return;
      }
      // Vincula a sessao a frente x (escrever o arquivo da frente tem o passe livre).
      liberou(rodar({
        session_id: 'sl', cwd: dir, tool_name: 'Write',
        tool_input: { file_path: path.join(dir, '.sworn', 'escopos', 'x.md'), content: '## Dentro\n- src/a.js\n' }
      }, tmp));
      assert.strictEqual(lerEstado(tmp, 'sl').frente, 'x');
      // O escopo "de fora" lista src/a.js, mas nao pode ser lido: sem escopo valido, a marcha padrao nega.
      const r = rodar({
        session_id: 'sl', cwd: dir, tool_name: 'Write', tool_input: { file_path: path.join(dir, 'src', 'a.js') }
      }, tmp);
      assert.strictEqual(negou(r), true, 'o escopo lido de fora do projeto liberou a escrita');
      assert.strictEqual(lerEstado(tmp, 'sl').contadores.sem_escopo, 1, 'conta como sem escopo (mais estrito)');
    } finally { fs.rmSync(fora, { recursive: true, force: true }); fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

test('escopo por frente: a mesma pasta em caixa alta continua liberando e vinculando (D38)', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    liberou(rodar({
      session_id: 's1', cwd: dir, tool_name: 'Write',
      tool_input: { file_path: path.join(dir, '.Sworn', 'Escopos', 'omni.md'), content: '## Dentro\n- src/a.js\n' }
    }, tmp));
    assert.strictEqual(lerEstado(tmp, 's1').frente, 'omni');
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

// ---------------------------------------------------- D420/PT-03: o contador nunca decide

// O diretorio de estado vira um ARQUIVO: mkdir/rename do estado lancam ENOTDIR. O contador
// e secundario - a negacao nao pode depender dele (antes, o incrementar lancava, o blindar
// liberava e o Write em arquivo intocavel passava).
function comEstadoIngravavel(fn) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-inop-'));
  const arquivo = path.join(base, 'e-um-arquivo');
  fs.writeFileSync(arquivo, 'x', 'utf8');
  try { fn(arquivo); } finally { fs.rmSync(base, { recursive: true, force: true }); }
}

test('D420/PT-03: estado inalteravel nao libera Write em intocavel', () => {
  comEstadoIngravavel((tmp) => {
    const dir = montarProjeto();
    try {
      const r = rodar(entrada(dir, 'segredos/k.txt'), tmp);
      assert.ok(negou(r), 'intocavel passou com o estado inalteravel. stderr: ' + r.stderr);
      assert.ok(r.json.hookSpecificOutput.permissionDecisionReason.includes('segredos/k.txt'));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

test('D420/PT-03: estado inalteravel nao libera sem_escopo, fora_do_escopo, fora_declarado nem criou_sem_buscar', () => {
  comEstadoIngravavel((tmp) => {
    const dir = montarProjeto();
    try {
      // padrao sem escopo.md
      assert.ok(negou(rodar(entrada(dir, 'src/a.js'), tmp)), 'sem_escopo passou');
      escrever(dir, '.sworn/escopo.md',
        '## Dentro\n- src/a.js\n- src/novo/**\n## Fora de escopo\n- docs/ata.md\n');
      escrever(dir, 'src/b.js', 'velho');
      assert.ok(negou(rodar(entrada(dir, 'src/b.js'), tmp)), 'fora_do_escopo passou');
      escrever(dir, 'docs/ata.md', 'velho');
      assert.ok(negou(rodar(entrada(dir, 'docs/ata.md'), tmp)), 'fora_declarado passou');
      assert.ok(negou(rodar(entrada(dir, 'src/novo/x.js'), tmp)), 'criou_sem_buscar passou');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

test('D420/PT-03: estado inalteravel nao libera Edit que afrouxa catraca', () => {
  comEstadoIngravavel((tmp) => {
    const dir = montarProjeto();
    try {
      escrever(dir, '.sworn/escopo.md', '## Dentro\n- src/a.js\n');
      escrever(dir, 'src/a.js', 'velho');
      const base = rodar({
        session_id: 's1', cwd: dir, tool_name: 'Edit',
        tool_input: { file_path: path.join(dir, 'src/a.js'), old_string: 'x', new_string: 'y' }
      }, tmp);
      liberou(base);
      const r = rodar({
        session_id: 's1', cwd: dir, tool_name: 'Edit',
        tool_input: { file_path: path.join(dir, 'src/a.js'), old_string: 'max: 10', new_string: 'max: 20' }
      }, tmp);
      assert.ok(negou(r), 'catraca afrouxada passou com o estado inalteravel. stderr: ' + r.stderr);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

// ---------------------------------------------------- S2/L1-7 e L1-8: falha de estado nao fica calada

const ARQ_FRENTE = '.sworn/escopos/omni.md';

function escreverFrente(dir, tmp) {
  return rodar({
    session_id: 's1', cwd: dir, tool_name: 'Write',
    tool_input: { file_path: path.join(dir, ARQ_FRENTE), content: '## Dentro\n- src/a.js\n' }
  }, tmp);
}

test('S2/L1-7: estado ingravavel - Write do arquivo da frente LIBERA, mas avisa que o vinculo nao foi gravado', () => {
  comEstadoIngravavel((tmp) => {
    const dir = montarProjeto();
    try {
      const r = escreverFrente(dir, tmp);
      liberou(r);
      assert.ok(r.json && typeof r.json.systemMessage === 'string',
        'o vinculo nao gravou e nada avisou. stdout json: ' + JSON.stringify(r.json));
      assert.ok(r.json.systemMessage.includes('vinculo') && r.json.systemMessage.includes('omni'),
        r.json.systemMessage);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

test('S2/L1-7: estado gravavel - o vinculo grava e nenhum aviso sai (controle)', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    try {
      const r = escreverFrente(dir, tmp);
      liberou(r);
      assert.strictEqual(r.json, null, 'saiu aviso sem falha: ' + JSON.stringify(r.json));
      assert.strictEqual(lerEstado(tmp, 's1').frente, 'omni');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

test('S2/L1-8: contador que nao grava deixa rastro - na negacao (motivo) e na liberacao (systemMessage), sem mudar a decisao', () => {
  comEstadoIngravavel((tmp) => {
    const dir = montarProjeto();
    try {
      // negacao: o intocavel segue negado, e o motivo diz que o contador nao gravou
      const n = rodar(entrada(dir, 'segredos/k.txt'), tmp);
      assert.ok(negou(n), 'a falha do contador nao pode soltar o intocavel');
      const motivo = n.json.hookSpecificOutput.permissionDecisionReason;
      assert.ok(motivo.includes('segredos/k.txt') && motivo.includes('contador'), motivo);
      // liberacao: ampliar o escopo.md conta escopo_ampliado; segue liberado, com aviso
      const l = rodar({
        session_id: 's1', cwd: dir, tool_name: 'Write',
        tool_input: { file_path: path.join(dir, '.sworn/escopo.md'), content: '## Dentro\n- src/a.js\n' }
      }, tmp);
      liberou(l);
      assert.ok(l.json && typeof l.json.systemMessage === 'string' && l.json.systemMessage.includes('contador'),
        'o balde escopo_ampliado nao gravou e nada avisou: ' + JSON.stringify(l.json));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

test('S2/L1-8: contador gravavel - negacao e liberacao saem sem rastro de falha (controle)', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    try {
      const n = rodar(entrada(dir, 'segredos/k.txt'), tmp);
      assert.ok(negou(n));
      assert.ok(!n.json.hookSpecificOutput.permissionDecisionReason.includes('contador'),
        n.json.hookSpecificOutput.permissionDecisionReason);
      const l = rodar({
        session_id: 's1', cwd: dir, tool_name: 'Write',
        tool_input: { file_path: path.join(dir, '.sworn/escopo.md'), content: '## Dentro\n- src/a.js\n' }
      }, tmp);
      liberou(l);
      assert.strictEqual(l.json, null, JSON.stringify(l.json));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

test('A2-04/05 (D721): o aviso de estado que nao grava diz a pasta e o passo, sem jargao', () => {
  comEstadoIngravavel((tmp) => {
    const dir = montarProjeto();
    try {
      const pasta = path.join(tmp, 'sworn');
      const vinculo = escreverFrente(dir, tmp).json.systemMessage;
      assert.ok(vinculo.includes(pasta) && /edite de novo o arquivo da frente/.test(vinculo), vinculo);
      const motivo = rodar(entrada(dir, 'segredos/k.txt'), tmp).json.hookSpecificOutput.permissionDecisionReason;
      const rastro = motivo.slice(motivo.indexOf('\n\n'));
      assert.ok(rastro.includes(pasta) && /libere a escrita/.test(rastro), motivo);
      for (const t of [vinculo, rastro]) assert.doesNotMatch(t.split(pasta).join(''), /estado da sessao|ocorrencia|portao/, t);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

// ---------------------------------------------------- D420/PT-04: projeto.json ilegivel

const JSON_COM_VIRGULA_SOBRANDO = '{"marchaPadrao":"padrao","intocaveis":["segredos/**"],}';

test('D420/PT-04: projeto.json invalido nao e "sem projeto": a mensagem diz a causa real', () => {
  comTmp((tmp) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-ileg-'));
    try {
      escrever(dir, '.claude/sworn/projeto.json', JSON_COM_VIRGULA_SOBRANDO);
      const primeiro = rodar(entrada(dir, 'src/a.js'), tmp);
      liberou(primeiro);
      assert.ok(primeiro.json && primeiro.json.systemMessage, 'sem aviso algum');
      assert.match(primeiro.json.systemMessage, /projeto\.json existe mas nao se le/);
      assert.match(primeiro.json.systemMessage, /DESLIGADOS/);
      assert.doesNotMatch(primeiro.json.systemMessage, /nao tem \.claude/);
      const segundo = rodar(entrada(dir, 'src/b.js'), tmp);
      assert.strictEqual(segundo.json, null, 'repetiu o aviso na mesma sessao');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

test('D420/PT-04: projeto.json que nao e objeto tambem e ilegivel, e ausente continua "nao tem"', () => {
  comTmp((tmp) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-ileg2-'));
    try {
      escrever(dir, '.claude/sworn/projeto.json', '5');
      const r = rodar(entrada(dir, 'src/a.js'), tmp);
      assert.match(r.json.systemMessage, /existe mas nao se le/);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  // H1 (mutacao do A2-21): o ausente, que o titulo promete, nao era conferido
  comTmp((tmp) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-ileg2b-'));
    try {
      escrever(dir, 'src/a.js', 'x\n');
      const r = rodar(entrada(dir, 'src/a.js'), tmp);
      assert.match(r.json.systemMessage, /nao tem \.claude\/sworn\/projeto\.json\. Rode \/sworn:init/);
      assert.ok(!/nao se le/.test(r.json.systemMessage), r.json.systemMessage);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

test('A2-03 (D721): o aviso de projeto.json ilegivel traz o passo antes do init, com o caminho do validar.js', () => {
  comTmp((tmp) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-ileg6-'));
    try {
      escrever(dir, '.claude/sworn/projeto.json', JSON_COM_VIRGULA_SOBRANDO);
      const m = rodar(entrada(dir, 'src/a.js'), tmp).json.systemMessage;
      const validar = path.join(RAIZ, 'scripts', 'validar.js');
      assert.ok(m.includes('node "' + validar + '"'), m);
      assert.ok(m.indexOf(validar) < m.indexOf('/sworn:init'), 'o passo vem antes do init: ' + m);
      assert.ok(m.replace(validar, '').length <= 300, m.length + ' caracteres: ' + m);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

// A2-77 (D721): o init preserva so o que le do projeto.json atual (skills/init/references/reinit.md:9-19); com o arquivo
// ilegivel, o risco e perder o ajuste a mao, nao refazer tudo.
test('A2-77 (D721): o aviso diz o que o init pode perder, sem prometer refazer do zero', () => {
  comTmp((tmp) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-ileg7-'));
    try {
      escrever(dir, '.claude/sworn/projeto.json', JSON_COM_VIRGULA_SOBRANDO);
      const m = rodar(entrada(dir, 'src/a.js'), tmp).json.systemMessage;
      assert.ok(!/do zero/.test(m), m);
      assert.match(m, /\/sworn:init de novo tambem resolve, mas pode perder o que voce ajustou a mao nesse arquivo\./);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

test('D420/PT-04: a abertura avisa projeto.json ilegivel mesmo sem regras.md', () => {
  comTmp((tmp) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-ileg3-'));
    try {
      escrever(dir, '.claude/sworn/projeto.json', JSON_COM_VIRGULA_SOBRANDO);
      const r = comum.ganchoComoProcesso(path.join('scripts', 'abertura.js'),
        { session_id: 'ab-ileg', cwd: dir, source: 'startup' },
        { env: Object.assign({}, process.env, { SWORN_TMP: tmp }) });
      assert.strictEqual(r.status, 0, r.stderr);
      assert.match(r.stdout, /projeto\.json existe mas nao se le/);
      assert.match(r.stdout, /DESLIGADOS/);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

test('D420/PT-04: a abertura sem projeto.json NAO fala de ilegivel; com regras.md o aviso nao dobra', () => {
  comTmp((tmp) => {
    const vazio = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-ileg4-'));
    const comRegras = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-ileg5-'));
    try {
      const abrir = (d, id) => comum.ganchoComoProcesso(path.join('scripts', 'abertura.js'),
        { session_id: id, cwd: d, source: 'startup' },
        { env: Object.assign({}, process.env, { SWORN_TMP: tmp }) });
      assert.doesNotMatch(abrir(vazio, 'ab-aus').stdout, /existe mas nao se le/);
      escrever(comRegras, '.claude/sworn/projeto.json', JSON_COM_VIRGULA_SOBRANDO);
      escrever(comRegras, '.claude/sworn/regras.md', '- ao editar -> rodar git status\n');
      const r = abrir(comRegras, 'ab-dup');
      assert.strictEqual((r.stdout.match(/existe mas nao se le/g) || []).length, 1, r.stdout);
    } finally {
      fs.rmSync(vazio, { recursive: true, force: true });
      fs.rmSync(comRegras, { recursive: true, force: true });
    }
  });
});

// ---------------------------------------------------- TS-01..03 (lote 3, D423): ramos de negacao do GANCHO

function motivoDeNegacao(r) {
  return (r.json && r.json.hookSpecificOutput && r.json.hookSpecificOutput.permissionDecisionReason) || '';
}

function comSessao(ent, id) { return Object.assign({}, ent, { session_id: id }); }

function editar(dir, arquivo, antes, depois, id) {
  return {
    session_id: id || 's1', cwd: dir, hook_event_name: 'PreToolUse', tool_name: 'Edit',
    tool_input: { file_path: path.join(dir, arquivo), old_string: antes, new_string: depois }
  };
}

// O PostToolUse real (marcar-trabalho.js) e quem liga `buscouNesteTurno`: o teste usa o gancho de verdade.
function registrarBusca(dir, tmp, id, ferramenta) {
  const r = comum.ganchoComoProcesso(path.join('scripts', 'marcar-trabalho.js'),
    { session_id: id, cwd: dir, tool_name: ferramenta, tool_input: { file_path: path.join(dir, 'src/novo/x.js') } },
    { env: Object.assign({}, process.env, { SWORN_TMP: tmp }) });
  assert.strictEqual(r.status, 0, r.stderr);
}

test('TS-01 (lote 3, D423): trava 7 - arquivo NOVO no escopo sem busca nega; Grep/Glob/Read no turno libera; nomeado no escopo libera', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    try {
      escrever(dir, '.sworn/escopo.md', '## Dentro\n- src/**\n- src/nomeado.js\n');
      escrever(dir, 'src/velho.js', 'velho');
      // sem busca: nega, e pelo motivo da trava 7 (nao por outra via)
      const sem = rodar(comSessao(entrada(dir, 'src/novo/x.js'), 'ts01-sem'), tmp);
      assert.ok(negou(sem), 'arquivo novo sem busca tinha de negar');
      assert.match(motivoDeNegacao(sem), /sem ter procurado/);
      // a busca do turno alivia - cada ferramenta de busca, na sua sessao (a negacao acima nao vaza)
      for (const f of ['Grep', 'Glob', 'Read']) {
        const id = 'ts01-' + f;
        assert.ok(negou(rodar(comSessao(entrada(dir, 'src/novo/x.js'), id), tmp)), 'controle: ' + f + ' antes da busca ainda nega');
        registrarBusca(dir, tmp, id, f);
        liberou(rodar(comSessao(entrada(dir, 'src/novo/x.js'), id), tmp));
      }
      // nomeado (sem coringa) no escopo: a deliberacao ja foi feita, sem busca
      liberou(rodar(comSessao(entrada(dir, 'src/nomeado.js'), 'ts01-nome'), tmp));
      // editar o que ja existe nunca exige busca
      liberou(rodar(comSessao(entrada(dir, 'src/velho.js'), 'ts01-edit'), tmp));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

test('TS-02 (lote 3, D423): trava 8 - Edit que SOBE teto ou DESCE piso nega; mesmo numero e apertar passam; Write nao tem "antes"', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    try {
      escrever(dir, '.sworn/escopo.md', '## Dentro\n- src/a.js\n');
      escrever(dir, 'src/a.js', 'velho');
      const sobe = rodar(editar(dir, 'src/a.js', '"teto": 3', '"teto": 8'), tmp);
      assert.ok(negou(sobe), 'subir teto de 3 para 8 tinha de negar');
      assert.match(motivoDeNegacao(sobe), /afrouxa um limite de qualidade/);
      assert.match(motivoDeNegacao(sobe), /3 -> 8/);
      const desce = rodar(editar(dir, 'src/a.js', '"minimo": 80', '"minimo": 40'), tmp);
      assert.ok(negou(desce), 'descer piso de 80 para 40 tinha de negar');
      assert.match(motivoDeNegacao(desce), /80 -> 40/);
      // controles: o mesmo numero (K01/K02 trocariam > por >=), apertar o teto e apertar o piso nao negam
      liberou(rodar(editar(dir, 'src/a.js', '"teto": 3', '"teto": 3'), tmp));
      liberou(rodar(editar(dir, 'src/a.js', '"minimo": 80', '"minimo": 80'), tmp));
      liberou(rodar(editar(dir, 'src/a.js', '"teto": 8', '"teto": 3'), tmp));
      liberou(rodar(editar(dir, 'src/a.js', '"minimo": 40', '"minimo": 80'), tmp));
      // Write nao tem "antes": criar/gravar uma catraca nao e afrouxar
      const w = entrada(dir, 'src/a.js');
      w.tool_input.content = '{ "teto": 8 }';
      liberou(rodar(w, tmp));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

// A2-02 / A9-04 (revisao completa, L2): a trava 8 so comparava os fragmentos do Edit. Write por cima de arquivo que
// JA tem a catraca, Edit so do numero (sem a palavra no fragmento) e o numero escrito como 2_000 ou 1e3 passavam.
test('A2-02: trava 8 compara o arquivo inteiro - Write por cima, Edit so do numero, 2_000 e 1e3 negam', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    try {
      escrever(dir, '.sworn/escopo.md', '## Dentro\n- src/a.js\n');
      escrever(dir, 'src/a.js', '{ "teto": 200, "nome": "a" }\n');
      const w = entrada(dir, 'src/a.js');
      w.tool_input.content = '{ "teto": 800, "nome": "a" }\n';
      const porCima = rodar(w, tmp);
      assert.ok(negou(porCima), 'Write por cima subindo o teto de 200 para 800 tinha de negar');
      assert.match(motivoDeNegacao(porCima), /200 -> 800/);
      assert.ok(negou(rodar(editar(dir, 'src/a.js', '200', '300'), tmp)), 'Edit so do numero tinha de negar');
      assert.ok(negou(rodar(editar(dir, 'src/a.js', '"teto": 200', '"teto": 2_000'), tmp)), '2_000 tinha de negar');
      assert.ok(negou(rodar(editar(dir, 'src/a.js', '"teto": 200', '"teto": 1e3'), tmp)), '1e3 tinha de negar');
      // controles: mexer em outra coisa do arquivo, regravar igual e apertar passam
      liberou(rodar(editar(dir, 'src/a.js', '"a"', '"b"'), tmp));
      liberou(rodar(editar(dir, 'src/a.js', '200', '100'), tmp));
      const igual = entrada(dir, 'src/a.js');
      igual.tool_input.content = '{ "teto": 200, "nome": "b" }\n';
      liberou(rodar(igual, tmp));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

// A12-02 (revisao completa, L2): o NotebookEdit escreve arquivo (.ipynb), mas o matcher era Write|Edit e o portao so
// lia `file_path`; o do NotebookEdit e `notebook_path` (esquema da ferramenta, conferido na s103).
test('A12-02: NotebookEdit passa pelo portao de escopo - fora do escopo e intocavel negam, dentro libera', () => {
  const hooks = JSON.parse(fs.readFileSync(path.join(RAIZ, 'hooks', 'hooks.json'), 'utf8')).hooks;
  const g = hooks.PreToolUse.filter(function (x) { return x.hooks.some(function (h) { return /portao-escopo\.js$/.test(h.args[0]); }); })[0];
  assert.ok(g && g.matcher.split('|').indexOf('NotebookEdit') !== -1, 'o NotebookEdit nao esta no matcher do portao de escopo');
  comTmp((tmp) => {
    const dir = montarProjeto();
    try {
      escrever(dir, '.sworn/escopo.md', '## Dentro\n- src/a.ipynb\n');
      escrever(dir, 'src/a.ipynb', '{}');
      escrever(dir, 'src/b.ipynb', '{}');
      const nb = (rel) => ({ session_id: 'a1202', cwd: dir, hook_event_name: 'PreToolUse', tool_name: 'NotebookEdit',
        tool_input: { notebook_path: path.join(dir, rel), new_source: 'x' } });
      assert.ok(negou(rodar(nb('src/b.ipynb'), tmp)), 'notebook fora do escopo tinha de negar');
      assert.ok(negou(rodar(nb('segredos/c.ipynb'), tmp)), 'notebook intocavel tinha de negar');
      liberou(rodar(nb('src/a.ipynb'), tmp));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

const DESIGN_BRANCO = JSON.stringify({ cores: ['#ffffff'], raios: ['4px'], espacos: ['8px'], sombras: [], antiReferencias: [] });

/** O Write (tool_input.content) de `conteudo` em `rel`, na sessao `id`. */
function escritaInteira(dir, rel, conteudo, id) {
  const w = comSessao(entrada(dir, rel), id);
  w.tool_input.content = conteudo;
  return w;
}

// A2-03 (revisao completa, L2): o portao de design conferia o new_string inteiro; o valor legado que o Edit so leva de
// contexto (o mesmo no old_string) barrava a edicao e mandava trocar o que o pedido nao tocava.
test('A2-03: valor fora do sistema que ja estava no old_string nao barra o Edit; o acrescentado barra', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    try {
      escrever(dir, '.sworn/escopo.md', '## Dentro\n- src/a.css\n');
      escrever(dir, '.claude/sworn/design.json', DESIGN_BRANCO);
      escrever(dir, 'src/a.css', '.a { padding: 13px; color: red }\n');
      liberou(rodar(editar(dir, 'src/a.css', '.a { padding: 13px; color: red }', '.a { padding: 13px; color: #ffffff }', 'a203-ctx'), tmp));
      const novo = rodar(editar(dir, 'src/a.css', '.a { padding: 13px; color: red }', '.a { padding: 13px; margin: 13px; color: #ffffff }', 'a203-mais'), tmp);
      assert.ok(negou(novo), 'o segundo 13px e acrescentado e tinha de negar');
      assert.match(motivoDeNegacao(novo), /13px/);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

test('TS-03 (lote 3, D423): token_fora_do_sistema - Write (content) e Edit (new_string) em .css com cor fora do design.json negam; token dentro libera', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    try {
      escrever(dir, '.sworn/escopo.md', '## Dentro\n- src/app.css\n');
      escrever(dir, '.claude/sworn/design.json',
        JSON.stringify({ cores: ['#ff6600', '#ffffff'], raios: ['4px'], espacos: ['4px', '8px'], sombras: [], antiReferencias: [] }));
      escrever(dir, 'src/app.css', '.a { color: #ff6600; }\n');
      const escrita = (conteudo, id) => escritaInteira(dir, 'src/app.css', conteudo, id);
      const wFora = rodar(escrita('.a { color: #ff0000; }\n', 'ts03-w'), tmp);
      assert.ok(negou(wFora), 'Write com cor fora do sistema tinha de negar');
      assert.match(motivoDeNegacao(wFora), /fora do sistema de design/);
      assert.match(motivoDeNegacao(wFora), /#ff0000/);
      liberou(rodar(escrita('.a { color: #ff6600; }\n', 'ts03-w2'), tmp));
      // Edit: o conteudo novo vem em new_string (nao ha `content`) - E26 so lia `content`
      const eFora = rodar(editar(dir, 'src/app.css', 'color: #ff6600;', 'color: #ff0000;', 'ts03-e'), tmp);
      assert.ok(negou(eFora), 'Edit com new_string fora do sistema tinha de negar');
      assert.match(motivoDeNegacao(eFora), /fora do sistema de design/);
      assert.match(motivoDeNegacao(eFora), /#ff0000/);
      liberou(rodar(editar(dir, 'src/app.css', 'color: #ff6600;', 'color: #ffffff;', 'ts03-e2'), tmp));
      // o modulo e opcional: a mesma cor, sem design.json, nao nega
      fs.rmSync(path.join(dir, '.claude', 'sworn', 'design.json'));
      liberou(rodar(editar(dir, 'src/app.css', 'color: #ff6600;', 'color: #ff0000;', 'ts03-sem'), tmp));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

test('E2 (D827): o desvio declarado no design.json libera o valor so na tela dele', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    try {
      escrever(dir, '.sworn/escopo.md', '## Dentro\n- src/**\n');
      escrever(dir, '.claude/sworn/design.json', JSON.stringify({ cores: ['#ff6600'], raios: [], espacos: [], sombras: [],
        antiReferencias: [], desvios: [{ arquivos: ['src/checkout/**'], motivo: 'marca do banco', cores: ['#0050aa'] }] }));
      // Os dois arquivos ja existem: a escrita e edicao (arquivo novo e outra trava, a 7).
      escrever(dir, 'src/checkout/pagar.css', '.pagar { color: #ff6600; }\n');
      escrever(dir, 'src/home.css', '.home { color: #ff6600; }\n');
      const escrita = (alvo, id) => escritaInteira(dir, alvo, '.pagar { color: #0050aa; }\n', id);
      const dentro = rodar(escrita('src/checkout/pagar.css', 'e2-dentro'), tmp);
      assert.ok(!negou(dentro), 'na tela do desvio a cor tinha de passar: ' + motivoDeNegacao(dentro));
      liberou(dentro);
      const fora = rodar(escrita('src/home.css', 'e2-fora'), tmp);
      assert.ok(negou(fora), 'a cor do desvio fora da tela dele tinha de negar');
      assert.match(motivoDeNegacao(fora), /#0050aa/);
      assert.match(motivoDeNegacao(fora), /desvios desta tela: nenhum/);
      // O Edit passa pelo mesmo caminho do Write (o E26 so lia `content`): new_string na tela do desvio passa, fora nega.
      const edicao = (alvo, id, antigo) => {
        const e = comSessao(entrada(dir, alvo), id);
        e.tool_name = 'Edit';
        delete e.tool_input.content;
        e.tool_input.old_string = antigo;
        e.tool_input.new_string = antigo.replace('#ff6600', '#0050aa');
        return e;
      };
      const editaDentro = rodar(edicao('src/checkout/pagar.css', 'e2-edit-dentro', '.pagar { color: #ff6600; }'), tmp);
      assert.ok(!negou(editaDentro), 'o Edit na tela do desvio tinha de passar: ' + motivoDeNegacao(editaDentro));
      liberou(editaDentro);
      const editaFora = rodar(edicao('src/home.css', 'e2-edit-fora', '.home { color: #ff6600; }'), tmp);
      assert.ok(negou(editaFora), 'o Edit com a cor do desvio fora da tela dele tinha de negar');
      assert.match(motivoDeNegacao(editaFora), /#0050aa/);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

// ------------------------------- Plano 091 (#6, D559): o manual antes de arquivo AAA
// O motivo e o texto do mock aprovado (prints-091); o manual conta pelo PostToolUse da ferramenta Skill
// (marcar-trabalho.js), com a mesma regra do mod: skill do agente principal com "padrao" no nome.
function carregarSkill(dir, tmp, skill, extra) {
  return comum.ganchoComoProcesso(path.join('scripts', 'marcar-trabalho.js'),
    Object.assign({ session_id: 's1', cwd: dir, hook_event_name: 'PostToolUse',
      tool_name: 'Skill', tool_input: { skill: skill } }, extra || {}),
    { env: Object.assign({}, process.env, { SWORN_TMP: tmp }) });
}

function projetoAaa(extra) {
  const dir = montarProjeto(extra);
  escrever(dir, '.sworn/escopo.md', '## Dentro\n- src/**\n');
  escrever(dir, 'src/auth/login.js', 'x');
  escrever(dir, 'src/app.js', 'x');
  return dir;
}

test('091 #6: arquivo AAA sem o manual carregado e negado com o motivo do mock; carregar o manual libera', () => {
  comTmp(function (tmp) {
    const dir = projetoAaa();
    try {
      const r = rodar(entrada(dir, 'src/auth/login.js'), tmp);
      assert.ok(negou(r), 'AAA sem manual passou');
      assert.strictEqual(r.json.hookSpecificOutput.permissionDecisionReason, [
        'sworn - falta carregar o manual de execucao antes de editar este arquivo.',
        '',
        '"src/auth/login.js" pede neste projeto o nivel de rigor mais alto que o projeto.json da a um caminho,',
        'e nenhum manual de execucao foi carregado nesta sessao.',
        'Faca agora: carregue pela ferramenta Skill o sworn:playbook (ou a skill do projeto com "padrao" no nome) ' +
          'e tente',
        'a edicao de novo.',
        'So o dono desliga neste projeto: "portaoManual": false em .claude/sworn/projeto.json.'
      ].join('\n'));
      assert.strictEqual(carregarSkill(dir, tmp, 'sworn:review').status, 0);
      assert.ok(negou(rodar(entrada(dir, 'src/auth/login.js'), tmp)), 'skill que nao e manual liberou');
      const sessao = function () { return JSON.parse(fs.readFileSync(path.join(tmp, 'sworn', 's1.json'), 'utf8')); };
      // 091 T6: duas negacoes = uma ordem dada (a mesma pendencia)
      assert.strictEqual(sessao().contadores.ordem_manual_dada, 1);
      assert.strictEqual(carregarSkill(dir, tmp, 'padrao-aaa', { agent_id: 'sub-1' }).status, 0);
      assert.ok(negou(rodar(entrada(dir, 'src/auth/login.js'), tmp)), 'o manual carregado por subagente liberou');
      assert.strictEqual(carregarSkill(dir, tmp, 'padrao-aaa').status, 0);
      liberou(rodar(entrada(dir, 'src/auth/login.js'), tmp));
      assert.strictEqual(sessao().contadores.ordem_manual_cumprida, 1);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

test('091 #6: controles - arquivo de marcha padrao passa sem manual; "portaoManual": false desliga; sworn:playbook libera', () => {
  comTmp(function (tmp) {
    const dir = projetoAaa();
    try {
      liberou(rodar(entrada(dir, 'src/app.js'), tmp));
      fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'projeto.json'), JSON.stringify({ versaoConfig: 1,
        marchaPadrao: 'padrao', marchas: { aaa: ['**/auth/**'], padrao: ['src/**'], rapida: [] }, portaoManual: false }));
      liberou(rodar(entrada(dir, 'src/auth/login.js'), tmp));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  comTmp(function (tmp) {
    const dir = projetoAaa();
    try {
      assert.strictEqual(carregarSkill(dir, tmp, 'sworn:playbook').status, 0);
      liberou(rodar(entrada(dir, 'src/auth/login.js'), tmp));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

// A2-13: a marcha rapida saia antes da catraca e do design; o arquivo de config afrouxava a regua sem barrar.
test('A2-13: em marcha rapida, sem escopo declarado, a catraca e o design barram', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    try {
      escrever(dir, '.claude/sworn/design.json', DESIGN_BRANCO);
      escrever(dir, 'docs/regua.md', '"minimo": 80\n');
      const desce = rodar(editar(dir, 'docs/regua.md', '"minimo": 80', '"minimo": 40', 'a213-c'), tmp);
      assert.ok(negou(desce), 'a catraca afrouxada em marcha rapida tinha de negar');
      assert.match(motivoDeNegacao(desce), /minimo: 80 -> 40/);
      liberou(rodar(editar(dir, 'docs/regua.md', '"minimo": 80', '"minimo": 90', 'a213-c2'), tmp));
      escrever(dir, 'docs/a.css', '.a { color: #ffffff }\n');
      const fora = rodar(editar(dir, 'docs/a.css', 'color: #ffffff', 'color: #ff0000', 'a213-d'), tmp);
      assert.ok(negou(fora), 'a cor fora do sistema em marcha rapida tinha de negar');
      assert.match(motivoDeNegacao(fora), /#ff0000/);
      liberou(rodar(editar(dir, 'docs/a.css', 'color: #ffffff', 'color: #ffffff; ', 'a213-d2'), tmp));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

// R-T20-07: sem projeto.json, o design.json nunca barrava.
test('R-T20-07: sem projeto.json, o design.json que existe barra a cor fora do sistema', () => {
  comTmp((tmp) => {
    const dir = comum.temporaria('sworn-sem-proj-');
    try {
      escrever(dir, '.claude/sworn/design.json', DESIGN_BRANCO);
      escrever(dir, 'a.css', '.a { color: #ffffff }\n');
      const fora = rodar(editar(dir, 'a.css', 'color: #ffffff', 'color: #ff0000', 'rt07'), tmp);
      assert.ok(negou(fora), 'sem projeto.json, o design.json tinha de barrar');
      assert.match(motivoDeNegacao(fora), /fora do sistema de design/);
      const dentro = rodar(editar(dir, 'a.css', 'color: #ffffff', 'color: #ffffff; ', 'rt07-ok'), tmp);
      liberou(dentro);
      assert.match((dentro.json && dentro.json.systemMessage) || '', /nao tem \.claude\/sworn\/projeto\.json/,
        'o aviso de sem projeto.json segue saindo');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

// L2-s103-04: o Write por cima nao passava o arquivo atual como "antes", e o valor legado barrava a regravacao.
test('L2-s103-04: Write por cima desconta o valor fora que ja estava no arquivo; o acrescentado barra', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    try {
      escrever(dir, '.sworn/escopo.md', '## Dentro\n- src/a.css\n');
      escrever(dir, '.claude/sworn/design.json', DESIGN_BRANCO);
      escrever(dir, 'src/a.css', '.a { padding: 13px; color: red }\n');
      liberou(rodar(escritaInteira(dir, 'src/a.css', '.a { padding: 13px; color: #ffffff }\n', 'l04-ok'), tmp));
      const mais = rodar(escritaInteira(dir, 'src/a.css', '.a { padding: 13px; margin: 13px; color: #ffffff }\n', 'l04-mais'), tmp);
      assert.ok(negou(mais), 'o segundo 13px e acrescentado e tinha de negar');
      assert.match(motivoDeNegacao(mais), /13px/);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

function editarCelula(dir, rel, celula, fonte, id, modo) {
  const t = { notebook_path: path.join(dir, rel), cell_id: celula, new_source: fonte };
  if (modo) t.edit_mode = modo;
  return { session_id: id, cwd: dir, hook_event_name: 'PreToolUse', tool_name: 'NotebookEdit', tool_input: t };
}

// L2-s103-05: o new_source do NotebookEdit nao era lido pela catraca nem pelo design.
test('L2-s103-05: NotebookEdit tem a celula conferida pela catraca e pelo design', () => {
  comTmp((tmp) => {
    const dir = montarProjeto({ design: { caminhosDeEstilo: ['docs/estilo.ipynb'] } });
    try {
      const nb = (fonte, outra) => JSON.stringify({ cells: [{ id: 'c1', cell_type: 'code', source: [fonte] },
        { id: 'c2', cell_type: 'code', source: [outra] }], nbformat: 4, nbformat_minor: 5 });
      // a c2 tem um minimo mais baixo: comparar com o notebook inteiro (e nao com a c1) esconderia a descida da c1
      escrever(dir, 'docs/regua.ipynb', nb('minimo = 80\n', 'minimo = 50\n'));
      const desce = rodar(editarCelula(dir, 'docs/regua.ipynb', 'c1', 'minimo = 60\n', 'l05-c'), tmp);
      assert.ok(negou(desce), 'a celula que desce o minimo tinha de negar');
      assert.match(motivoDeNegacao(desce), /minimo: 80 -> 60/);
      liberou(rodar(editarCelula(dir, 'docs/regua.ipynb', 'c1', 'minimo = 90\n', 'l05-c2'), tmp));
      // a celula inserida compara com o notebook inteiro: ela pode redefinir o que outra dizia
      const ins = rodar(editarCelula(dir, 'docs/regua.ipynb', 'c2', 'minimo = 45\n', 'l05-ins', 'insert'), tmp);
      assert.ok(negou(ins), 'a celula inserida abaixo do menor minimo do notebook tinha de negar');
      // inserida depois da c1 (minimo 80): o que conta e o menor do notebook (50), nao o da celula vizinha
      liberou(rodar(editarCelula(dir, 'docs/regua.ipynb', 'c1', 'minimo = 55\n', 'l05-ins2', 'insert'), tmp));
      escrever(dir, '.claude/sworn/design.json', DESIGN_BRANCO);
      // a c2 ja tem a cor fora: so ela, nao a c1, desconta o valor legado
      escrever(dir, 'docs/estilo.ipynb', nb('cor = "#ffffff"\n', 'velha = "#ff0000"\n'));
      const fora = rodar(editarCelula(dir, 'docs/estilo.ipynb', 'c1', 'cor = "#ff0000"\n', 'l05-d'), tmp);
      assert.ok(negou(fora), 'a cor fora do sistema na celula tinha de negar, mesmo ja estando em outra celula');
      assert.match(motivoDeNegacao(fora), /#ff0000/);
      liberou(rodar(editarCelula(dir, 'docs/estilo.ipynb', 'c1', 'cor = "#ffffff"\n', 'l05-d2'), tmp));
      liberou(rodar(editarCelula(dir, 'docs/estilo.ipynb', 'c2', 'velha = "#ff0000"\nnova = 1\n', 'l05-d3'), tmp));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

// L2-s103-07: o portao lia o arquivo inteiro sem medida. Ate 32 MB a catraca compara o arquivo inteiro; um byte acima,
// nega qualquer edicao (o trecho sozinho deixava o arquivo inchado afrouxar a regua por um Edit so do numero).
test('L2-s103-07: ate 32 MB a catraca compara o arquivo inteiro; acima, nega', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    try {
      const MB32 = 32 * 1024 * 1024;
      const fim = '\n"minimo": 80\n';
      escrever(dir, 'docs/medida.md', 'x'.repeat(MB32 - fim.length) + fim);
      assert.strictEqual(fs.statSync(path.join(dir, 'docs/medida.md')).size, MB32);
      assert.ok(negou(rodar(editar(dir, 'docs/medida.md', '80', '40', 'l07-m'), tmp)),
        'com 32 MB o arquivo inteiro e comparado e o Edit so do numero nega');
      liberou(rodar(editar(dir, 'docs/medida.md', '80', '90', 'l07-m2'), tmp));
      escrever(dir, 'docs/grande.md', 'x'.repeat(MB32 + 1 - fim.length) + fim);
      const grande = rodar(editar(dir, 'docs/grande.md', '80', '90', 'l07-g'), tmp);
      assert.ok(negou(grande), 'um byte acima de 32 MB o arquivo nao se compara inteiro e a edicao nega');
      assert.match(motivoDeNegacao(grande), /passa de 32 MB/);
      // o Write inofensivo (sobe o minimo): so a medida pode negar
      const w = rodar(escritaInteira(dir, 'docs/grande.md', '"minimo": 90\n', 'l07-w'), tmp);
      assert.ok(negou(w), 'o Write por cima do arquivo grande tambem nega');
      assert.match(motivoDeNegacao(w), /passa de 32 MB/);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

// L2-s103-07: o arquivo de escopo vai ate 1 MB; acima, conta vazio, e regrava-lo igual conta como ampliacao.
test('L2-s103-07: escopo.md acima de 1 MB conta vazio; regrava-lo igual conta ampliacao, abaixo nao', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    try {
      const cheio = (bytes) => '## Dentro\n- src/**\n\n<!-- ' + 'x'.repeat(bytes) + ' -->\n';
      const pequeno = cheio(1000);
      escrever(dir, '.sworn/escopo.md', pequeno);
      liberou(rodar(escritaInteira(dir, '.sworn/escopo.md', pequeno, 'l07-e1'), tmp));
      assert.strictEqual((lerEstado(tmp, 'l07-e1').contadores || {}).escopo_ampliado, undefined,
        'regravar o mesmo escopo pequeno nao amplia');
      const grande = cheio(1024 * 1024);
      escrever(dir, '.sworn/escopo.md', grande);
      liberou(rodar(escritaInteira(dir, '.sworn/escopo.md', grande, 'l07-e2'), tmp));
      assert.strictEqual(lerEstado(tmp, 'l07-e2').contadores.escopo_ampliado, 1,
        'o escopo acima de 1 MB nao se le e o Dentro inteiro conta como novo');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

// H12b (D913): o handoff vai para o proximo chat e, com o push, para o repositorio; o segredo que entra nele nega no
// Write ou no Edit, com o padrao e a linha, sem o valor no motivo (o motivo vai para a conversa). Os segredos de teste
// sao montados por concatenacao para o proprio arquivo nao disparar a varredura de segredos do repositorio.
test('H12b: handoff com token do GitHub nega com o padrao e a linha, sem ecoar o valor; limpo passa', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    try {
      const token = 'gh' + 'p_' + 'a1B2c3D4e5'.repeat(3) + 'f6G7h8';
      const rel = '.sworn/handoff/2026-11-24-x.md';
      const sujo = rodar(escritaInteira(dir, rel, '# Handoff\n\nlinha limpa\ntoken: ' + token + '\n', 'h12b-1'), tmp);
      assert.ok(negou(sujo), 'o handoff com token tinha de ser negado');
      assert.strictEqual(JSON.parse(fs.readFileSync(path.join(tmp, 'sworn', 'h12b-1.json'), 'utf8')).contadores.segredo_no_handoff, 1, 'a barrada conta no uso (#92)');
      assert.match(motivoDeNegacao(sujo), /linha 4\b/);
      assert.match(motivoDeNegacao(sujo), /segredo, chave ou token/);
      assert.ok(!/a1B2c3D4e5|gh[p]_/.test(motivoDeNegacao(sujo)), 'o motivo nao pode ecoar o valor, nem um pedaco dele');
      liberou(rodar(escritaInteira(dir, rel, '# Handoff\n\nlinha limpa\n', 'h12b-2'), tmp));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

test('H12b: o Edit do handoff que acrescenta chave privada nega; o mesmo texto fora do handoff nao e desta trava', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    try {
      const chave = '-----BEGIN ' + 'RSA PRIVATE KEY-----';
      // a caixa trocada de proposito: o Windows nao diferencia, e .Sworn/Handoff/ e o mesmo handoff
      escrever(dir, '.Sworn/Handoff/2026-11-24-y.md', '# Handoff\nfim\n');
      const r = rodar(editar(dir, '.Sworn/Handoff/2026-11-24-y.md', 'fim', 'fim\n' + chave, 'h12b-3'), tmp);
      assert.ok(negou(r), 'o Edit com chave privada no handoff tinha de ser negado');
      // linha 2 do trecho novo ('fim' + chave), nao do arquivo (onde a chave cai na linha 3): o portao so ve o new_string
      assert.match(motivoDeNegacao(r), /linha 2\b.*no trecho novo/);
      assert.match(motivoDeNegacao(r), /segredo, chave ou token/);
      assert.ok(!/PRIVATE KEY|BEGIN RSA|-----/.test(motivoDeNegacao(r)), 'o motivo do Edit nao pode ecoar o valor');
      const celula = rodar(editarCelula(dir, '.sworn/handoff/x.ipynb', 'c1', 'x = 1\n' + chave, 'h12b-3b'), tmp);
      assert.ok(negou(celula), 'o NotebookEdit com chave privada no handoff tinha de ser negado');
      // o motivo prova que foi esta trava (o new_source lido), e nao outra que negasse o caminho
      assert.match(motivoDeNegacao(celula), /segredo, chave ou token/);
      assert.ok(!/PRIVATE KEY|BEGIN RSA|-----/.test(motivoDeNegacao(celula)), 'o motivo do NotebookEdit nao pode ecoar o valor');
      escrever(dir, 'docs/nota.md', 'fim\n');
      liberou(rodar(editar(dir, 'docs/nota.md', 'fim', 'fim\n' + chave, 'h12b-4'), tmp));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

test('H12b: sem projeto.json o segredo no handoff nega do mesmo jeito', () => {
  comTmp((tmp) => {
    const dir = comum.temporaria('sworn-sem-proj-');
    try {
      const chave = 'AK' + 'IA' + 'ABCDEFGHIJ012345';
      const r = rodar(escritaInteira(dir, '.sworn/handoff/2026-11-24-z.md', 'aws ' + chave + '\n', 'h12b-5'), tmp);
      assert.ok(negou(r), 'sem projeto.json o handoff com chave da AWS tinha de ser negado');
      assert.match(motivoDeNegacao(r), /linha 1\b/);
      assert.ok(!/AKIA|ABCDEFGHIJ/.test(motivoDeNegacao(r)), 'sem projeto.json o motivo tambem nao ecoa o valor');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

// Item 9 do radar (s380): duas regras de acessibilidade no estilo, com ou sem design.json, so aviso (nunca nega). O
// foco tirado (`outline: none/0`) sem `:focus`/`:focus-visible` no arquivo, e a animacao ou transicao sem
// `prefers-reduced-motion` no arquivo. Vale so o que a edicao acrescenta: o que ja estava no old_string nao avisa.
/** Os paragrafos do additionalContext da saida `r` que comecam pelo `prefixo` (regex), juntos; '' sem nenhum. */
function avisosDo(r, prefixo) {
  const ctx = (r.json && r.json.hookSpecificOutput && r.json.hookSpecificOutput.additionalContext) || '';
  return ctx.split('\n\n').filter((t) => prefixo.test(t)).join('\n\n');
}
const avisoA11y = (r) => avisosDo(r, /^sworn \(acessibilidade[,)]/);

test('item 9: outline none e animacao sem o par de acessibilidade avisam no additionalContext, sem negar', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    try {
      escrever(dir, '.sworn/escopo.md', '## Dentro\n- src/**\n');
      escrever(dir, 'src/a.css', '.a { color: red; }\n');
      const foco = rodar(editar(dir, 'src/a.css', '.a { color: red; }', '.a { color: red; outline: none; }', 'i9-1'), tmp);
      liberou(foco);
      assert.match(avisoA11y(foco), /outline/);
      assert.match(avisoA11y(foco), /:focus-visible/);
      assert.ok(!/reduced-motion/.test(avisoA11y(foco)), 'sem animacao, o aviso de movimento nao entra');
      const zero = rodar(editar(dir, 'src/a.css', '.a { color: red; }', '.a { color: red; outline: 0 }', 'i9-1b'), tmp);
      liberou(zero);
      assert.match(avisoA11y(zero), /outline/);
      const mov = rodar(editar(dir, 'src/a.css', '.a { color: red; }', '.a { color: red; transition: opacity .2s; }', 'i9-2'), tmp);
      liberou(mov);
      assert.match(avisoA11y(mov), /prefers-reduced-motion/);
      assert.ok(!/outline/.test(avisoA11y(mov)), 'sem outline, o aviso de foco nao entra');
      const quadro = rodar(editar(dir, 'src/a.css', '.a { color: red; }', '.a { color: red; animation: gira 1s; }', 'i9-2b'), tmp);
      liberou(quadro);
      assert.match(avisoA11y(quadro), /prefers-reduced-motion/);
      const desliga = rodar(editar(dir, 'src/a.css', '.a { color: red; }', '.a { color: red; transition: none; }', 'i9-2c'), tmp);
      liberou(desliga);
      assert.strictEqual(avisoA11y(desliga), '', 'transition: none nao anima');
      const misto = rodar(editar(dir, 'src/a.css', '.a { color: red; }', '.a { color: red; transition: opacity 0s, color .2s; }', 'i9-2e'), tmp);
      liberou(misto);
      assert.match(avisoA11y(misto), /prefers-reduced-motion/, 'uma duracao acima de zero ja anima');
      const soNome = rodar(editar(dir, 'src/a.css', '.a { color: red; }', '.a { color: red; animation-name: gira; }', 'i9-2f'), tmp);
      liberou(soNome);
      assert.match(avisoA11y(soNome), /prefers-reduced-motion/, 'o nome sem duracao conta: a duracao pode vir de outra regra');
      for (const valor of ['transition: 0s', 'transition-duration: 0ms', 'animation-name: initial', 'animation: unset',
        'transition: all 0s', 'transition: opacity 0ms ease !important', 'animation: none !important']) {
        const parado = rodar(editar(dir, 'src/a.css', '.a { color: red; }', '.a { color: red; ' + valor + '; }', 'i9-2d'), tmp);
        liberou(parado);
        assert.strictEqual(avisoA11y(parado), '', valor + ' nao anima');
      }
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

test('item 9: o par no arquivo, o valor que ja estava e o Write com o par calam o aviso', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    try {
      escrever(dir, '.sworn/escopo.md', '## Dentro\n- src/**\n');
      escrever(dir, 'src/b.css', '.b { color: red; }\n.b:focus-visible { outline: 2px solid; }\n' +
        '@media (prefers-reduced-motion: reduce) { * { animation: none; } }\n');
      const comPar = rodar(editar(dir, 'src/b.css', '.b { color: red; }', '.b { color: red; outline: none; transition: color .2s; }', 'i9-3'), tmp);
      liberou(comPar);
      assert.strictEqual(avisoA11y(comPar), '', 'o arquivo ja tem o foco visivel e o movimento reduzido');
      escrever(dir, 'src/c.css', '.c { outline: none; transition: color .2s; }\n');
      const jaEstava = rodar(editar(dir, 'src/c.css', '.c { outline: none; transition: color .2s; }',
        '.c { outline: none; transition: color .2s; color: red; }', 'i9-4'), tmp);
      liberou(jaEstava);
      assert.strictEqual(avisoA11y(jaEstava), '', 'o outline e a transicao ja estavam no old_string');
      escrever(dir, 'src/d.css', '');
      const inteiro = rodar(escritaInteira(dir, 'src/d.css', '.d { outline: none; animation: x 1s; }\n' +
        '.d:focus { box-shadow: 0 0 0 2px; }\n@media (prefers-reduced-motion: reduce) { .d { animation: none; } }\n', 'i9-5'), tmp);
      liberou(inteiro);
      assert.strictEqual(avisoA11y(inteiro), '', 'o Write traz o par no proprio conteudo');
      escrever(dir, 'src/e.md', 'x\n');
      const md = rodar(editar(dir, 'src/e.md', 'x', 'outline: none; transition: a 1s', 'i9-6'), tmp);
      liberou(md);
      assert.strictEqual(avisoA11y(md), '', 'so arquivo de estilo');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

test('item 9: sem projeto.json e com design.json o aviso sai igual', () => {
  comTmp((tmp) => {
    const sem = comum.temporaria('sworn-sem-proj-');
    const com = montarProjeto();
    try {
      const r = rodar(escritaInteira(sem, 'src/a.css', '.a { outline: none; }\n', 'i9-7'), tmp);
      liberou(r);
      assert.match(avisoA11y(r), /outline/);
      escrever(com, '.sworn/escopo.md', '## Dentro\n- src/**\n');
      escrever(com, '.claude/sworn/design.json', DESIGN_BRANCO);
      escrever(com, 'src/a.css', '');
      const d = rodar(escritaInteira(com, 'src/a.css', '.a { outline: none; transition: color .2s; }\n', 'i9-8'), tmp);
      liberou(d);
      assert.match(avisoA11y(d), /outline/);
      assert.match(avisoA11y(d), /prefers-reduced-motion/);
    } finally {
      fs.rmSync(sem, { recursive: true, force: true });
      fs.rmSync(com, { recursive: true, force: true });
    }
  });
});

// Ronda 1 do item 9 (s380): o Edit se mede no arquivo DEPOIS da edicao (o par que ele apaga nao cala o aviso), o
// arquivo acima da medida nao da aviso falso, e a mensagem diz a declaracao escrita, o conserto e que a edicao passou.
test('item 9: o Edit que apaga o unico :focus avisa, e a mensagem diz a declaracao, o conserto e que so avisa', () => {
  comTmp((tmp) => {
    const dir = montarProjeto();
    try {
      escrever(dir, '.sworn/escopo.md', '## Dentro\n- src/**\n');
      escrever(dir, 'src/f.css', '.f { color: red; }\n.f:focus-visible { outline: 2px solid; }\n' +
        '@media (prefers-reduced-motion: reduce) { .f { transition: none; } }\n');
      const apaga = rodar(editar(dir, 'src/f.css', '.f:focus-visible { outline: 2px solid; }', '.f { outline: none; }', 'i9-9'), tmp);
      liberou(apaga);
      assert.match(avisoA11y(apaga), /outline: none/, 'o Edit apagou o unico :focus-visible do arquivo');
      const reduz = rodar(editar(dir, 'src/f.css', '@media (prefers-reduced-motion: reduce) { .f { transition: none; } }',
        '.f { transition: color .2s; }', 'i9-10'), tmp);
      liberou(reduz);
      assert.match(avisoA11y(reduz), /prefers-reduced-motion/, 'o Edit apagou o unico prefers-reduced-motion');
      escrever(dir, 'src/g.css', '.g { color: red; }\n');
      const largura = rodar(editar(dir, 'src/g.css', '.g { color: red; }', '.g { color: red; outline-width: 0px; }', 'i9-11'), tmp);
      liberou(largura);
      const texto = avisoA11y(largura);
      assert.match(texto, /`outline-width: 0px`/, 'a mensagem cita a declaracao que a edicao escreveu');
      assert.match(texto, /:focus-visible \{/, 'a mensagem mostra o conserto');
      assert.match(texto, /so aviso/i, 'a mensagem diz que a edicao passou');
      assert.ok(!/\bo par\b/.test(texto), 'sem o jargao "o par"');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

test('item 9: o arquivo acima de 32 MB nao da aviso falso de foco', () => {
  comTmp((tmp) => {
    const sem = comum.temporaria('sworn-sem-proj-');
    try {
      escrever(sem, 'src/h.css', '/* ' + 'x'.repeat(33 * 1024 * 1024) + ' */\n.h:focus-visible { outline: 2px solid; }\n' +
        '.i { outline: none; }\n.h { color: red; }\n');
      const r = rodar(editar(sem, 'src/h.css', '.h { color: red; }', '.h { color: red; outline: none; }', 'i9-12'), tmp);
      liberou(r);
      assert.strictEqual(avisoA11y(r), '', 'acima da medida o arquivo nao se le inteiro: sem aviso, nunca aviso falso');
      // o Write por cima: o `outline: none` ja estava no arquivo que nao se leu; sem o antes, nada conta como novo
      const w = rodar(escritaInteira(sem, 'src/h.css', '.i { outline: none; }\n', 'i9-13'), tmp);
      liberou(w);
      assert.strictEqual(avisoA11y(w), '', 'o Write sobre o arquivo grande nao conta como novo o que nao se pode comparar');
    } finally { fs.rmSync(sem, { recursive: true, force: true }); }
  });
});

// Item 7 do radar (D956): a area quente pelo git. A 1a edicao, na sessao, de um arquivo de codigo que mudou em muitos
// dos ultimos commits leva uma linha no additionalContext da saida que permite; a negacao nao leva, e a chave
// "avisoDeAreaQuente": false desliga. O detalhe (piso, filtros, estado) esta em test/area-quente.test.js.
const avisoQuente = (r) => avisosDo(r, /^sworn \(area quente,/);

/** O projeto com historico: src/q.js e src/r.js em 10 commits (o piso), quentes; src/a.js em 1, frio. */
function projetoComHistorico(extra) {
  const dir = montarProjeto(extra);
  // a configuracao global de quem roda (assinatura, gancho, autocrlf) nao entra no commit do teste
  const git = (args) => {
    const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false',
      '-c', 'core.hooksPath=', '-c', 'core.autocrlf=false'].concat(args),
      { cwd: dir, encoding: 'utf8', shell: false, timeout: 20000 });
    assert.strictEqual(r.status, 0, 'git ' + args.join(' ') + ': ' + r.stderr);
  };
  git(['init', '-q', dir]);
  for (let i = 0; i < 10; i++) {
    escrever(dir, 'src/q.js', '// q ' + i + '\n');
    escrever(dir, 'src/r.js', '// r ' + i + '\n');
    if (i === 0) escrever(dir, 'src/a.js', '// a\n');
    git(['add', '-A']);
    git(['commit', '-q', '-m', 'c' + i]);
  }
  escrever(dir, '.sworn/escopo.md', '## Dentro\n- src/q.js\n- src/a.js\n## Fora de escopo\n- o resto');
  return dir;
}

test('item 7: a 1a edicao do arquivo quente avisa no additionalContext, uma vez; o frio e a negacao, nao', () => {
  comTmp((tmp) => {
    const dir = projetoComHistorico();
    try {
      const primeira = rodar(editar(dir, 'src/q.js', '// q 9', '// q 10', 'i7-1'), tmp);
      liberou(primeira);
      assert.match(avisoQuente(primeira), /src\/q\.js mudou em 10 dos 10 ultimos commits \(100%\)/);
      assert.match(avisoQuente(primeira), /indicio \(proxy\) de risco/);
      // o PreToolUse nao aplica a edicao: o arquivo ainda tem '// q 9'
      const segunda = rodar(editar(dir, 'src/q.js', '// q 9', '// q 11', 'i7-1'), tmp);
      liberou(segunda);
      assert.strictEqual(avisoQuente(segunda), '', 'o mesmo arquivo avisa uma vez por sessao');
      const frio = rodar(editar(dir, 'src/a.js', '// a', '// b', 'i7-1'), tmp);
      liberou(frio);
      assert.strictEqual(avisoQuente(frio), '', 'src/a.js mudou em 1 commit');
      const fora = rodar(editar(dir, 'src/r.js', '// r 9', '// r 10', 'i7-1'), tmp);
      assert.strictEqual(negou(fora), true, 'src/r.js esta fora do escopo');
      assert.strictEqual(avisoQuente(fora), '', 'a negacao nao leva o aviso');
      // o Delete do apply_patch chega como Write com apagar: true (scripts/lib/harness.js): apagar nao e editar
      const apaga = rodar({ session_id: 'i7-3', cwd: dir, hook_event_name: 'PreToolUse', tool_name: 'Write',
        tool_input: { file_path: path.join(dir, 'src/q.js'), content: '', apagar: true } }, tmp);
      liberou(apaga);
      assert.strictEqual(avisoQuente(apaga), '', 'o apagar nao leva o aviso');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

test('item 7: com "avisoDeAreaQuente": false o arquivo quente passa calado', () => {
  comTmp((tmp) => {
    const dir = projetoComHistorico({ avisoDeAreaQuente: false });
    try {
      const r = rodar(editar(dir, 'src/q.js', '// q 9', '// q 10', 'i7-2'), tmp);
      liberou(r);
      assert.strictEqual(avisoQuente(r), '');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

// ---------------------------------------------------- #57 (D1031): o escopo sai de .claude/sworn/ e vai para .sworn/

test('portao-escopo (#57): no projeto sem escopo, o passe livre e do .sworn/escopo.md e da frente em .sworn/escopos/; o lugar antigo nao tem mais', () => {
  comTmp((tmp) => {
    const dir = montarProjeto({ marchas: { aaa: [], padrao: ['**'], rapida: [] } });
    liberou(rodar(entrada(dir, '.sworn/escopo.md'), tmp));
    assert.strictEqual(negou(rodar(entrada(dir, '.claude/sworn/escopo.md'), tmp)), true, 'o arquivo antigo ja nao e o escopo');
    assert.strictEqual(negou(rodar(entrada(dir, '.claude/sworn/escopos/velha.md'), tmp)), true, 'nem a pasta antiga e de frentes');
    assert.strictEqual(lerEstado(tmp, 's1').frente || null, null, 'a edicao negada nao vincula a sessao');
    liberou(rodar(entrada(dir, '.sworn/escopos/nova.md'), tmp));
    assert.strictEqual(lerEstado(tmp, 's1').frente, 'nova', 'a frente do lugar novo vincula');
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

test('portao-escopo (#57): o projeto que so tem o escopo antigo segue com o passe livre nele, e o lugar novo ainda nao vale', () => {
  comTmp((tmp) => {
    const dir = montarProjeto({ marchas: { aaa: [], padrao: ['**'], rapida: [] } });
    escrever(dir, '.claude/sworn/escopo.md', '## Dentro\n- src/a.js\n');
    liberou(rodar(entrada(dir, '.claude/sworn/escopo.md'), tmp));
    liberou(rodar(entrada(dir, '.claude/sworn/escopos/velha.md'), tmp));
    assert.strictEqual(lerEstado(tmp, 's1').frente, 'velha');
    const novo = rodar(entrada(dir, '.sworn/escopos/nova.md'), tmp);
    assert.strictEqual(negou(novo), true, 'a pasta nova nao e a de frentes enquanto o projeto nao mudou');
    assert.strictEqual(lerEstado(tmp, 's1').frente, 'velha', 'o vinculo nao mudou');
    liberou(rodar(entrada(dir, 'src/a.js'), tmp));
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

test('design: a celula inserida nao desconta o valor que outra celula ja tem', () => {
  comTmp((tmp) => {
    const dir = montarProjeto({ design: { caminhosDeEstilo: ['docs/estilo.ipynb'] } });
    try {
      escrever(dir, '.claude/sworn/design.json', DESIGN_BRANCO);
      escrever(dir, 'docs/estilo.ipynb', JSON.stringify({ cells: [{ id: 'c1', cell_type: 'code', source: ['velha = "#ff0000"\n'] }],
        nbformat: 4, nbformat_minor: 5 }));
      const r = rodar(editarCelula(dir, 'docs/estilo.ipynb', 'c1', 'cor = "#ff0000"\n', 'ins-d', 'insert'), tmp);
      assert.ok(negou(r), 'a cor fora do sistema na celula nova tinha de negar');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});
