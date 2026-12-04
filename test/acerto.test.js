'use strict';
// D958 P2 (D960): o acerto de cada aviso. O aviso que so avisa (area quente, handoff que cita o que nao existe, pacote
// fora do manifesto) fica em aberto no turno; o evento que faz o que ele pediu conta `aviso_<regra>_acerto`, e o que
// sobra em aberto no fecho do turno conta `aviso_<regra>_falso_alarme`. So mede: nada sobe a bloqueio.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const comum = require('./lib/comum.js');
const acerto = require('../scripts/lib/acerto.js');
const ordens = require('../scripts/lib/ordens.js');

function rodar(script, entrada, tmp) {
  const env = Object.assign({}, process.env, { SWORN_TMP: path.join(tmp, '_sessoes'), CLAUDE_CODE_DISABLE_ADVISOR_TOOL: '1' });
  const r = comum.ganchoComoProcesso(path.join('scripts', script), JSON.stringify(entrada), { cwd: entrada.cwd, env: env });
  assert.strictEqual(r.status, 0, script + ': ' + r.stderr);
  return r;
}

function contadoresDe(dir) {
  return JSON.parse(fs.readFileSync(path.join(dir, '.claude', 'sworn', 'contadores.json'), 'utf8'));
}

function fechar(dir, sessao) {
  rodar('marcar-trabalho.js', { session_id: sessao, cwd: dir, tool_name: 'Edit' }, dir);
  rodar('portao-fecho.js', { session_id: sessao, cwd: dir, hook_event_name: 'Stop', last_assistant_message: 'Anotado.' }, dir);
}

// ---- unidades ----

test('D960: o aviso dado fica em aberto e conta o dado uma vez por regra e alvo', () => {
  const s = {};
  s.avisosEmAberto = acerto.avisado(s, 'pacote_novo', ['npm view zodd', 'npm view chalkk']);
  s.avisosEmAberto = acerto.avisado(s, 'pacote_novo', ['npm view zodd']);
  assert.strictEqual(s.avisosEmAberto.length, 2, JSON.stringify(s.avisosEmAberto));
  assert.strictEqual(s.contadores.aviso_pacote_novo_dado, 2, 'o mesmo alvo em aberto nao conta de novo');
  s.avisosEmAberto = acerto.avisado(s, 'regra_que_nao_existe', ['x']);
  assert.strictEqual(s.avisosEmAberto.length, 2, 'regra fora da tabela nao entra');
});

test('D960: o comando de conferencia cumpre o aviso do pacote; nome parecido e a propria instalacao nao', () => {
  const s = {};
  s.avisosEmAberto = acerto.avisado(s, 'pacote_novo', ['npm view zodd']);
  s.avisosEmAberto = acerto.observar(s, { comando: 'npm i zodd' });
  s.avisosEmAberto = acerto.observar(s, { comando: 'npm view zoddx version' });
  assert.strictEqual(s.avisosEmAberto.length, 1, 'nem a instalacao nem o nome parecido cumprem');
  s.avisosEmAberto = acerto.observar(s, { comando: 'NPM  view ZODD name version' });
  assert.deepStrictEqual(s.avisosEmAberto, []);
  assert.strictEqual(s.contadores.aviso_pacote_novo_acerto, 1);
});

test('D960: o teste rodado cumpre a area quente; o handoff limpo do mesmo caminho cumpre o da citacao', () => {
  const s = {};
  const handoff = path.resolve('h', '2026-12-04-x.md');
  s.avisosEmAberto = acerto.avisado(s, 'area_quente', ['lib/quente.js']);
  s.avisosEmAberto = acerto.avisado(s, 'handoff_cita', [handoff]);
  s.avisosEmAberto = acerto.observar(s, { comando: 'git status', teste: false });
  s.avisosEmAberto = acerto.observar(s, { handoffLimpo: path.resolve('h', 'outro.md') });
  assert.strictEqual(s.avisosEmAberto.length, 2);
  s.avisosEmAberto = acerto.observar(s, { comando: 'node --test', teste: true });
  assert.strictEqual(s.contadores.aviso_area_quente_acerto, 1);
  const outraCaixa = process.platform === 'win32' ? handoff.toUpperCase() : handoff;
  s.avisosEmAberto = acerto.observar(s, { handoffLimpo: outraCaixa });
  assert.deepStrictEqual(s.avisosEmAberto, []);
  assert.strictEqual(s.contadores.aviso_handoff_cita_acerto, 1);
});

test('D960: o fecho do turno conta falso alarme por aviso em aberto e esvazia a lista', () => {
  const s = {};
  s.avisosEmAberto = acerto.avisado(s, 'area_quente', ['a.js', 'b.js']);
  s.avisosEmAberto = acerto.fecharTurno(s);
  assert.deepStrictEqual(s.avisosEmAberto, []);
  assert.strictEqual(s.contadores.aviso_area_quente_falso_alarme, 2);
  assert.strictEqual(s.contadores.aviso_area_quente_acerto, undefined);
  assert.deepStrictEqual(acerto.fecharTurno({ avisosEmAberto: 'torto' }), []);
});

test('D960: as linhas da auditoria trazem dados, acertos e falsos alarmes por regra, na janela', () => {
  assert.deepStrictEqual(acerto.linhasDosAvisos({}, {}, 7), [], 'nada dado na janela: a auditoria cala');
  const antes = { aviso_pacote_novo_dado: 2, aviso_pacote_novo_acerto: 1 };
  const agora = { aviso_pacote_novo_dado: 6, aviso_pacote_novo_acerto: 4, aviso_pacote_novo_falso_alarme: 1,
    aviso_area_quente_dado: 1 };
  const linhas = acerto.linhasDosAvisos(antes, agora, 7).join('\n');
  assert.match(linhas, /pacote novo 4\/3\/1 \(75% com a acao pedida\)/, linhas);
  assert.match(linhas, /area quente 1\/0\/0/, linhas);
  assert.match(linhas, /ultimos 7 dias/, linhas);
  assert.match(linhas, /\(avisos \/ com a acao pedida \/ turno fechado sem ela\)/, linhas);
  assert.match(linhas, /nenhum aviso vira bloqueio sem o seu sim, regra a regra, depois de ~2 semanas de dados/, linhas);
  assert.doesNotMatch(linhas, /D958|pacote_novo|area_quente/, 'sem chave crua nem numero de decisao no texto: ' + linhas);
});

test('D960: contador zerado entre as fotos (agora < antes) conta o total novo, nunca negativo', () => {
  const linhas = acerto.linhasDosAvisos({ aviso_pacote_novo_dado: 9, aviso_pacote_novo_acerto: 8 },
    { aviso_pacote_novo_dado: 2, aviso_pacote_novo_acerto: 1, aviso_pacote_novo_falso_alarme: 1 }, 7).join('\n');
  assert.match(linhas, /pacote novo 2\/1\/1 \(50% com a acao pedida\)/, linhas);
});

test('D960: alvo vazio ou so de espaco nao entra, e o prefixo vazio nao trava a conferencia', () => {
  const s = {};
  s.avisosEmAberto = acerto.avisado(s, 'pacote_novo', ['', ' ', '\t\n']);
  assert.deepStrictEqual(s.avisosEmAberto, []);
  assert.strictEqual(s.contadores, undefined, 'nada dado, nada contado');
  assert.deepStrictEqual(acerto.avisado({}, 'pacote_novo', []), []);
  assert.deepStrictEqual(acerto.observar({}, { comando: '' }), []);
  // o laco de indexOf com prefixo vazio nunca termina: roda num filho com teto de tempo
  const r = require('node:child_process').spawnSync(process.execPath, ['-e',
    'const a=require(' + JSON.stringify(path.resolve(__dirname, '../scripts/lib/acerto.js')) + ');' +
    'process.stdout.write(String(a.contemConferencia("npm view zod"," "))+String(a.contemConferencia("npm view zod","")))'],
    { encoding: 'utf8', timeout: 5000 });
  assert.strictEqual(r.stdout, 'falsefalse', 'travou ou casou o vazio: ' + JSON.stringify({ sinal: r.signal, err: r.stderr }));
});

test('D960: o teto da lista em aberto conta o que cai como falso alarme (dado = acerto + falso alarme)', () => {
  const s = {};
  const alvos = [];
  for (let i = 0; i < 32; i++) alvos.push('a' + i + '.js');
  s.avisosEmAberto = acerto.avisado(s, 'area_quente', alvos);
  assert.strictEqual(s.avisosEmAberto.length, 30);
  assert.strictEqual(s.avisosEmAberto[0].alvo, 'a2.js', 'cai o mais velho');
  assert.strictEqual(s.contadores.aviso_area_quente_falso_alarme, 2);
  s.avisosEmAberto = acerto.fecharTurno(s);
  assert.strictEqual(s.contadores.aviso_area_quente_dado, 32);
  assert.strictEqual(s.contadores.aviso_area_quente_falso_alarme, 32);
});

test('D960: o mesmo handoff por outra grafia do caminho nao conta o dado de novo', () => {
  const s = {};
  const h = path.resolve('h', 'x.md');
  s.avisosEmAberto = acerto.avisado(s, 'handoff_cita', [h]);
  const outra = process.platform === 'win32' ? h.toUpperCase().split('\\').join('/') : h;
  s.avisosEmAberto = acerto.avisado(s, 'handoff_cita', [outra]);
  assert.strictEqual(s.avisosEmAberto.length, 1, JSON.stringify(s.avisosEmAberto));
  assert.strictEqual(s.contadores.aviso_handoff_cita_dado, 1);
  if (process.platform === 'win32') {
    s.avisosEmAberto = acerto.observar(s, { handoffLimpo: h.split('\\').join('/') });
    assert.deepStrictEqual(s.avisosEmAberto, [], 'barra normal cumpre o aviso gravado com barra invertida');
  }
});

test('D960: a conferencia com a versao colada (npm view zod@latest) cumpre o aviso do pacote', () => {
  assert.strictEqual(acerto.contemConferencia('npm view zodd@latest version', 'npm view zodd'), true);
  assert.strictEqual(acerto.contemConferencia('pip index versions requestz==1.0', 'pip index versions requestz'), true);
  assert.strictEqual(acerto.contemConferencia('npm view zoddx', 'npm view zodd'), false);
});

test('D960: totaisDasOrdens leva as chaves de aviso para a foto da auditoria', () => {
  const dir = comum.pasta('acerto-totais');
  fs.mkdirSync(path.join(dir, '.claude', 'sworn'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'contadores.json'),
    JSON.stringify({ aviso_pacote_novo_dado: 3, aviso_handoff_cita_falso_alarme: 1, outra_coisa: 9 }));
  const t = ordens.totaisDasOrdens(dir);
  assert.strictEqual(t.aviso_pacote_novo_dado, 3);
  assert.strictEqual(t.aviso_handoff_cita_falso_alarme, 1);
  assert.strictEqual(t.outra_coisa, undefined);
});

// ---- a volta inteira, pelos ganchos ----

function projetoComPacote(nome) {
  const dir = comum.pasta('acerto-' + nome);
  fs.mkdirSync(path.join(dir, '.claude', 'sworn'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), '{"dependencies":{"lodash":"1"}}', 'utf8');
  return dir;
}

test('D960: aviso do pacote, depois o npm view que falha, depois o fecho = um acerto no contadores.json', () => {
  const dir = projetoComPacote('pacote-acerto');
  const pre = rodar('portao-pacote.js', { session_id: 'ac1', cwd: dir, hook_event_name: 'PreToolUse', tool_name: 'Bash',
    tool_input: { command: 'npm i zoddd' } }, dir);
  assert.match(String(pre.stdout), /npm view zoddd/, 'controle: o aviso tinha de sair');
  // o PostToolUse da propria instalacao nao cumpre o aviso
  rodar('recibo-da-prova.js', { session_id: 'ac1', cwd: dir, hook_event_name: 'PostToolUseFailure', tool_name: 'Bash',
    tool_input: { command: 'npm i zoddd' }, error: 'Exit code 1' }, dir);
  rodar('recibo-da-prova.js', { session_id: 'ac1', cwd: dir, hook_event_name: 'PostToolUseFailure', tool_name: 'Bash',
    tool_input: { command: 'npm view zoddd name version' }, error: 'Exit code 1' }, dir);
  fechar(dir, 'ac1');
  const c = contadoresDe(dir);
  assert.strictEqual(c.aviso_pacote_novo_dado, 1, JSON.stringify(c));
  assert.strictEqual(c.aviso_pacote_novo_acerto, 1, JSON.stringify(c));
  assert.strictEqual(c.aviso_pacote_novo_falso_alarme, undefined, JSON.stringify(c));
});

test('D960: aviso do pacote sem a conferencia ate o fecho = um falso alarme, e o turno seguinte comeca limpo', () => {
  const dir = projetoComPacote('pacote-falso');
  rodar('portao-pacote.js', { session_id: 'ac2', cwd: dir, hook_event_name: 'PreToolUse', tool_name: 'Bash',
    tool_input: { command: 'npm i zoddd' } }, dir);
  fechar(dir, 'ac2');
  fechar(dir, 'ac2');
  const c = contadoresDe(dir);
  assert.strictEqual(c.aviso_pacote_novo_dado, 1, JSON.stringify(c));
  assert.strictEqual(c.aviso_pacote_novo_falso_alarme, 1, 'o segundo fecho nao conta de novo: ' + JSON.stringify(c));
});

test('D960: aviso da area quente, depois um comando que nao e teste e um que e = um acerto so no do teste', () => {
  const dir = comum.pasta('acerto-quente');
  fs.mkdirSync(path.join(dir, '.claude', 'sworn'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'projeto.json'), JSON.stringify({ provaDePronto: 'node --test' }));
  const antes = process.env.SWORN_TMP;
  process.env.SWORN_TMP = path.join(dir, '_sessoes');
  const estado = require('../scripts/lib/estado.js');
  try {
    acerto.avisar('ac4', 'area_quente', ['lib/quente.js']);
    const shell = (comando) => rodar('recibo-da-prova.js', { session_id: 'ac4', cwd: dir, hook_event_name: 'PostToolUse',
      tool_name: 'Bash', tool_input: { command: comando }, tool_response: { stdout: '', stderr: '' } }, dir);
    shell('git status --short');
    assert.deepStrictEqual(estado.ler('ac4').avisosEmAberto, [{ regra: 'area_quente', alvo: 'lib/quente.js' }],
      'o comando que nao e de teste nao cumpre o aviso');
    shell('node --test');
    const s = estado.ler('ac4');
    assert.deepStrictEqual(s.avisosEmAberto, []);
    assert.strictEqual(s.contadores.aviso_area_quente_acerto, 1, JSON.stringify(s.contadores));
  } finally {
    if (antes === undefined) delete process.env.SWORN_TMP; else process.env.SWORN_TMP = antes;
  }
});

test('D960: handoff que cita o que nao existe, depois regravado limpo = um acerto', () => {
  const dir = comum.pasta('acerto-handoff');
  fs.mkdirSync(path.join(dir, '.claude', 'sworn'), { recursive: true });
  fs.mkdirSync(path.join(dir, '.sworn', 'handoff'), { recursive: true });
  const rel = path.join('.sworn', 'handoff', '2026-12-04-teste.md');
  const arq = path.join(dir, rel);
  const gravar = (texto) => {
    fs.writeFileSync(arq, texto, 'utf8');
    return rodar('marcar-trabalho.js', { session_id: 'ac3', cwd: dir, tool_name: 'Write',
      tool_input: { file_path: arq, content: texto } }, dir);
  };
  const r = gravar('# Handoff\n\nLeia `scripts/nao-existe-de-jeito-nenhum.js` antes.\n');
  assert.match(String(r.stdout), /nao-existe-de-jeito-nenhum/, 'controle: o aviso da citacao tinha de sair');
  gravar('# Handoff\n\nNada citado.\n');
  // o fecho barra o turno que grava handoff sem o prompt no chat: a conta se le no estado da sessao, antes dele
  const antes = process.env.SWORN_TMP;
  process.env.SWORN_TMP = path.join(dir, '_sessoes');
  let s;
  try { s = require('../scripts/lib/estado.js').ler('ac3'); } finally {
    if (antes === undefined) delete process.env.SWORN_TMP; else process.env.SWORN_TMP = antes;
  }
  const c = s.contadores || {};
  assert.strictEqual(c.aviso_handoff_cita_dado, 1, JSON.stringify(s));
  assert.strictEqual(c.aviso_handoff_cita_acerto, 1, JSON.stringify(s));
  assert.deepStrictEqual(s.avisosEmAberto, []);
});
