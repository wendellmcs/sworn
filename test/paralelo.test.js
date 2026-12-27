'use strict';
// D449/D451 (0.6.2): o workflow pronto /sworn:parallel. O runtime do Claude Code roda o script com
// agent/parallel/phase/log/args globais; aqui o corpo roda com dubles deles, para provar o freio de custo
// (teto, modelo barato, isolamento de quem edita) sem gastar um agente.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ARQ = path.join(__dirname, '..', 'workflows', 'parallel.js');
const texto = () => fs.readFileSync(ARQ, 'utf8');

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

// Roda o corpo do script como o runtime: `export const meta` vira `const meta`, `return` no topo vale.
async function rodar(args, responde) {
  const chamadas = [];
  const logs = [];
  const fases = [];
  const corpo = texto().replace(/^export const meta =/m, 'const meta =');
  const fn = new AsyncFunction('agent', 'parallel', 'pipeline', 'phase', 'log', 'args', 'budget', corpo);
  const agent = async (prompt, opts) => {
    chamadas.push({ prompt, opts });
    return responde ? responde(prompt, opts, chamadas.length) : { feito: true, resumo: 'ok', evidencia: 'x' };
  };
  const parallel = async (thunks) => Promise.all(thunks.map((t) => t().catch(() => null)));
  const r = await fn(agent, parallel, null, (f) => fases.push(f), (m) => logs.push(m), args,
    { total: null, spent: () => 0, remaining: () => Infinity });
  return { r, chamadas, logs, fases };
}

test('paralelo: meta e literal puro com name, description e a fase que o corpo usa', () => {
  const t = texto();
  assert.ok(t.startsWith('export const meta = {'), 'o script tem de comecar pelo meta');
  const meta = t.slice(0, t.indexOf('\n}\n') + 2);
  assert.ok(!/\$\{|\.\.\.|\b[a-z]+\(/i.test(meta.replace(/'[^']*'/g, "''")), 'meta tem de ser literal puro: ' + meta);
  assert.ok(/^  name: 'parallel',$/m.test(meta), 'name parallel -> /sworn:parallel');
  assert.ok(/^  description: '[^']+',$/m.test(meta));
  const titulos = Array.from(meta.matchAll(/title: '([^']+)'/g)).map((m) => m[1]);
  const usados = Array.from(t.matchAll(/\bphase\('([^']+)'\)/g)).map((m) => m[1]);
  assert.deepStrictEqual(usados.filter((u) => titulos.indexOf(u) === -1), [], 'phase() sem entrada no meta');
});

test('paralelo: o quando usar manda rodar direto, sem aceite de custo (D1029)', () => {
  const t = texto();
  const meta = t.slice(0, t.indexOf('\n}\n') + 2);
  const quando = /^  whenToUse: '([^']+)',$/m.exec(meta);
  assert.ok(quando, 'whenToUse numa linha, entre aspas simples');
  assert.ok(!/accept|approv|consent|permission|after the user/i.test(quando[1]), 'nao espera o dono aceitar o custo: ' + quando[1]);
  assert.match(quando[1], /^Three or more tasks that do not depend on each other/);
  assert.match(quando[1], /run it directly/);
  assert.match(quando[1], /how many agents/);
  assert.match(quando[1], /model/);
  assert.match(quando[1], /cost/);
});

test('paralelo: o script nao usa o que o runtime proibe (relogio, acaso, modulo, disco)', () => {
  const t = texto();
  for (const re of [/Date\.now\(/, /Math\.random\(/, /new Date\(\)/, /\bimport\s*\(/, /\brequire\(/, /\bprocess\./, /\bfs\./]) {
    assert.ok(!re.test(t), 'o script usa ' + re);
  }
});

test('paralelo: sem tarefas, para antes de gastar agente e diz como chamar', async () => {
  for (const a of [undefined, [], {}, { tarefas: [] }, 'texto solto']) {
    await assert.rejects(rodar(a), /pass args as a list of tasks/, JSON.stringify(a));
  }
  await assert.rejects(rodar([{ tarefa: '  ' }]), /task 1 has no text/);
  await assert.rejects(rodar([{ tarefa: 'a', modelo: 'fable' }]), /modelo "fable" not in haiku\/sonnet\/opus/);
  await assert.rejects(rodar([{ tarefa: 'a', esforco: 'max' }]), /esforco "max" not in/);
  await assert.rejects(rodar({ tarefas: ['a'], teto: 0 }), /teto must be an integer/);
  // revisao cega da 0.6.2: "true" em texto rodava como leitura, em haiku e sem copia isolada, calado
  for (const v of ['true', 1, 'sim', null]) {
    await assert.rejects(rodar([{ tarefa: 'a', edita: v }]), /task 1: edita .* must be true or false/, JSON.stringify(v));
  }
  // ronda 2: chave com nome errado era ignorada calada ("edit": true rodava sem copia isolada)
  await assert.rejects(rodar([{ tarefa: 'a', edit: true }]), /task 1: unknown key "edit"/);
  await assert.rejects(rodar([{ tarefa: 'a', model: 'opus' }]), /unknown key "model"; the keys are tarefa, edita, modelo, esforco, papel, donoDe/);
  const ok = await rodar([{ tarefa: 'a', edita: false }]);
  assert.strictEqual(ok.chamadas[0].opts.model, 'haiku');
});

test('paralelo: modelo barato por padrao (haiku le, sonnet edita) e worktree so para quem edita', async () => {
  const { chamadas } = await rodar([
    'ler o modulo A',
    { tarefa: 'corrigir B', edita: true },
    { tarefa: 'ler C com mais fundo', modelo: 'opus', esforco: 'high' },
  ]);
  assert.strictEqual(chamadas.length, 3);
  assert.deepStrictEqual(chamadas.map((c) => c.opts.model), ['haiku', 'sonnet', 'opus']);
  assert.deepStrictEqual(chamadas.map((c) => c.opts.effort), ['medium', 'medium', 'high']);
  assert.deepStrictEqual(chamadas.map((c) => c.opts.isolation), [undefined, 'worktree', undefined]);
  assert.ok(chamadas.every((c) => c.opts.schema && c.opts.schema.required.indexOf('evidencia') !== -1), 'todo agente devolve evidencia');
  assert.ok(/ondeFicou/.test(chamadas[1].prompt) && !/ondeFicou/.test(chamadas[0].prompt), 'so quem edita diz onde ficou a copia');
  assert.ok(chamadas.every((c) => /Do not commit/.test(c.prompt)), 'nenhum agente commita');
  // D452: tarefa de leitura (texto solto ou edita false) nao pode editar a arvore viva, que nao tem copia isolada
  const leitura = /This task is read-only: do not create, edit or delete files/;
  assert.ok(leitura.test(chamadas[0].prompt) && leitura.test(chamadas[2].prompt), 'quem le e proibido de editar');
  assert.ok(!leitura.test(chamadas[1].prompt), 'quem edita nao recebe a proibicao');
  assert.ok(/"edita": true/.test(chamadas[0].prompt), 'diz como pedir a edicao: ' + chamadas[0].prompt);
});

// D455 (0.6.4): tres leituras triviais custaram 169.098 tokens (~56 mil por agente), porque o agente padrao do
// workflow abre com CLAUDE.md, MEMORY.md e lista de skills. Quem so le abre leve, no agente do plugin; quem edita
// segue no agente padrao, com as regras do projeto.
test('paralelo: leitura abre no agente leve do plugin; quem edita segue no agente padrao (D455)', async () => {
  const { chamadas } = await rodar([
    'ler o modulo A',
    { tarefa: 'corrigir B', edita: true },
    { tarefa: 'ler C', edita: false, modelo: 'sonnet' },
  ]);
  assert.deepStrictEqual(chamadas.map((c) => c.opts.agentType), ['sworn:reader', undefined, 'sworn:reader']);
  assert.ok(!('agentType' in chamadas[1].opts), 'quem edita nao recebe agentType nenhum');
  assert.strictEqual(chamadas[2].opts.model, 'sonnet', 'o modelo pedido continua valendo no agente leve');
});

test('paralelo: o agente leve existe, abre sem CLAUDE.md, nao edita e nao fixa modelo (D455)', () => {
  const t = fs.readFileSync(path.join(__dirname, '..', 'agents', 'reader.md'), 'utf8');
  const cab = t.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  assert.ok(cab, 'o agente nao tem frontmatter');
  assert.ok(/^name: reader$/m.test(cab[1]), 'name reader -> sworn:reader');
  assert.ok(/^omitClaudeMd: true$/m.test(cab[1]), 'falta omitClaudeMd: true');
  // lista fechada: sem Skill a lista de skills e as ferramentas adiadas saem da abertura (D447, medido na s78).
  // Os dois shells: no Windows o `claude -p` so tem PowerShell (medido na s81); o que faltar e ignorado.
  assert.ok(/^tools: Read, Grep, Glob, Bash, PowerShell$/m.test(cab[1]), 'tools tem de ser Read, Grep, Glob, Bash, PowerShell');
  assert.ok(!/^disallowedTools:/m.test(cab[1]), 'disallowedTools herda a lista inteira; use tools');
  // o modelo e o esforco vem de cada tarefa (haiku por padrao); fixar aqui desmentiria o README
  assert.ok(!/^(model|effort):/m.test(cab[1]), 'o leitor nao declara model nem effort');
});

// D457 (0.6.5): na medicao da s84 o leitor contou 110 linhas num arquivo de 121 com
// `(Get-Content | Measure-Object -Line).Lines`, que pula linha vazia, e disse que era o mesmo que `wc -l`.
test('paralelo: o agente leve avisa que Measure-Object -Line pula linha vazia (D457)', () => {
  const t = fs.readFileSync(path.join(__dirname, '..', 'agents', 'reader.md'), 'utf8');
  const corpo = t.replace(/^---\r?\n[\s\S]*?\r?\n---/, '');
  const linha = corpo.split(/\r?\n/).find((l) => /Measure-Object -Line/.test(l)) || '';
  assert.ok(linha, 'o corpo do leitor nao cita Measure-Object -Line');
  assert.ok(/skips empty lines/.test(linha), 'a linha nao diz que pula linha vazia: ' + linha);
  assert.ok(/wc -l/.test(corpo) && /\(Get-Content -LiteralPath [^)]*\)\.Count/.test(corpo),
    'o leitor nao diz como contar certo nos dois shells');
  // revisao cega da 0.6.5, ronda 2: sem quebra de linha no fim, `wc -l` da 1 e `.Count` da 2 (medido em 'a\nb')
  const fim = corpo.split(/\r?\n/).find((l) => /line break/.test(l)) || '';
  assert.ok(/wc -l/.test(fim) && /one less/.test(fim) && /which command you used/.test(fim),
    'o leitor nao avisa que wc -l e .Count divergem sem quebra de linha no fim: ' + fim);
});

// Colheita 10-20, item 19: o agente devolvia `arquivos` (o que mudou) so depois; nada declarava o dono antes nem barrava dois
// agentes no mesmo arquivo.
test('paralelo: papel e donoDe declarados vao ao agente; o mesmo arquivo em duas tarefas para antes de gastar agente', async () => {
  const { chamadas, r } = await rodar([
    { tarefa: 'corrigir A', edita: true, papel: 'corrige o parser', donoDe: ['src/a.js', 'test\\a.test.js'] },
    { tarefa: 'corrigir B', edita: true, donoDe: ['./src/b.js'] },
    'ler C',
  ], (p, o, n) => ({ feito: true, resumo: 'ok', evidencia: 'x',
    arquivos: n === 1 ? ['C:/copia/src/A.js', 'test/a.test.js', 'src/z.js'] : n === 2 ? ['src/b.js'] : [] }));
  assert.ok(/^Your role: corrige o parser\.$/m.test(chamadas[0].prompt), chamadas[0].prompt);
  const dono = /You own only these files: (.+)\. Do not edit any other file/;
  assert.strictEqual((chamadas[0].prompt.match(dono) || [])[1], 'src/a.js, test/a.test.js');
  assert.strictEqual((chamadas[1].prompt.match(dono) || [])[1], 'src/b.js');
  assert.ok(!dono.test(chamadas[2].prompt) && !/Your role/.test(chamadas[1].prompt + chamadas[2].prompt));
  assert.strictEqual(chamadas[0].opts.label, 'task 1 (edita) - corrige o parser');
  assert.strictEqual(chamadas[1].opts.label, 'task 2 (edita)');
  assert.strictEqual(r.resultados[0].papel, 'corrige o parser');
  assert.deepStrictEqual(r.resultados[0].foraDoDono, ['src/z.js'], 'editou fora do que declarou');
  assert.strictEqual(r.resultados[1].foraDoDono, undefined);
  assert.strictEqual(r.resultados[2].foraDoDono, undefined);

  await assert.rejects(rodar([
    { tarefa: 'a', edita: true, donoDe: ['src/a.js'] },
    { tarefa: 'b', edita: true, donoDe: ['src/x.js'] },
    { tarefa: 'c', edita: true, donoDe: ['.\\SRC\\a.js'] },
  ]), /tasks 1 and 3 both own SRC\/a\.js; two agents must not edit the same file/);
  // A7-38: a barra dobrada e o `..` que volta nao escondem o dono repetido
  await assert.rejects(rodar([
    { tarefa: 'a', edita: true, donoDe: ['src//a.js'] },
    { tarefa: 'b', edita: true, donoDe: ['src/../src/a.js'] },
  ]), /tasks 1 and 2 both own src\/a\.js; two agents must not edit the same file/);
  // R3 do H1v: no absoluto, o `..` acima da raiz cai (como no path.resolve)
  await assert.rejects(rodar([
    { tarefa: 'a', edita: true, donoDe: ['/a.js'] },
    { tarefa: 'b', edita: true, donoDe: ['/../a.js'] },
  ]), /tasks 1 and 2 both own \/a\.js; two agents must not edit the same file/);
  // ... e a letra da unidade do Windows nao cai com o `..`, escrito com qualquer barra
  await assert.rejects(rodar([
    { tarefa: 'a', edita: true, donoDe: ['C:\\proj\\a.js'] },
    { tarefa: 'b', edita: true, donoDe: ['C:/../proj/x/../a.js'] },
  ]), /tasks 1 and 2 both own C:\/proj\/a\.js; two agents must not edit the same file/);
  // A7-38 (borda): o `..` que sobra no comeco e a barra do caminho absoluto ficam; sao outros arquivos, sem colisao
  for (const [x, y] of [['../../a.js', 'a.js'], ['/a.js', 'a.js']]) {
    const duas = await rodar([
      { tarefa: 'a', edita: true, donoDe: [x] },
      { tarefa: 'b', edita: true, donoDe: [y] },
    ]);
    assert.strictEqual(duas.chamadas.length, 2, x + ' e ' + y + ' sao arquivos diferentes');
  }
  // R1 do H1v: `.` e `a/..` nao nomeiam arquivo; o caminho de rede nao vira o absoluto de uma barra so
  for (const v of ['.', 'src/..', './', '/', '/.', '//', '/..', '/a/../..', 'C:\\', 'C:/..', 'c:\\a\\..']) {
    await assert.rejects(rodar([{ tarefa: 'a', edita: true, donoDe: [v] }]), /task 1: donoDe ".*" names no file/, v);
  }
  const rede = await rodar([
    { tarefa: 'a', edita: true, donoDe: ['\\\\srv\\pasta\\a.js'] },
    { tarefa: 'b', edita: true, donoDe: ['/srv/pasta/a.js'] },
  ]);
  assert.strictEqual(rede.chamadas.length, 2, 'o caminho de rede e outro arquivo');
  // A7-37: a tarefa que e uma lista diz isso, nao "unknown key"
  await assert.rejects(rodar([['a', 'b']]), /task 1 is a list; a task is text or an object such as \{"tarefa": "\.\.\."\}/);
  await assert.rejects(rodar([['a', 'b']]), (e) => !/unknown key/.test(e.message));
  await assert.rejects(rodar([{ tarefa: 'a', donoDe: ['src/a.js'] }]), /task 1: donoDe is only for a task that edits/);
  for (const v of ['src/a.js', [], [''], [1]]) {
    await assert.rejects(rodar([{ tarefa: 'a', edita: true, donoDe: v }]), /task 1: donoDe must be a list of file paths/, JSON.stringify(v));
  }
  for (const v of ['', '  ', 3]) {
    await assert.rejects(rodar([{ tarefa: 'a', papel: v }]), /task 1: papel must be non-empty text/, JSON.stringify(v));
  }
  const mesma = await rodar([{ tarefa: 'a', edita: true, donoDe: ['src/a.js', 'src/a.js'] }]);
  assert.strictEqual(mesma.chamadas.length, 1, 'o mesmo arquivo repetido na mesma tarefa nao e colisao');
});

test('paralelo: teto de 8 por padrao, 16 no maximo, e o que ficou de fora e dito (nada cortado calado)', async () => {
  const dez = Array.from({ length: 10 }, (_, i) => 'tarefa ' + (i + 1));
  const a = await rodar(dez);
  assert.strictEqual(a.chamadas.length, 8);
  assert.deepStrictEqual(a.r.naoRodaram.map((t) => t.n), [9, 10]);
  assert.ok(a.logs.some((l) => /did NOT run: 9, 10/.test(l)), JSON.stringify(a.logs));
  const vinte = Array.from({ length: 20 }, (_, i) => 'tarefa ' + (i + 1));
  const b = await rodar({ tarefas: vinte, teto: 50 });
  assert.strictEqual(b.chamadas.length, 16, 'teto acima de 16 vira 16');
  const c = await rodar({ tarefas: dez, teto: 2 });
  assert.strictEqual(c.chamadas.length, 2);
  const d = await rodar(['so uma']);
  assert.deepStrictEqual(d.logs, [], 'sem corte, sem aviso');
});

test('paralelo: agente que morre vira respondeu false, e o resultado volta como alegacao', async () => {
  const { r } = await rodar(['a', 'b'], (p, o, n) => (n === 2 ? null : { feito: true, resumo: 'feito a', evidencia: 'tests 1 | pass 1' }));
  assert.strictEqual(r.rodaram, 2);
  assert.strictEqual(r.resultados[0].respondeu, true);
  assert.strictEqual(r.resultados[0].resumo, 'feito a');
  assert.strictEqual(r.resultados[1].respondeu, false);
  // A7-27 (D735): o motivo diz o porque e o passo; A7-57: sem o jargao "API error"
  assert.strictEqual(r.resultados[1].motivo, 'the agent was skipped, or the model service failed on every retry, ' +
    'so there is no answer; run this task again if you still need it');
  assert.strictEqual(r.resultados[0].motivo, undefined, 'quem respondeu nao ganha motivo');
  assert.ok(/claim/.test(r.aviso) && /check/.test(r.aviso), r.aviso);
});

// A7-76: o passo quando a mensagem nao aponta nada (rodar de novo; se repetir, o /workflows mostra onde parou)
const SEM_AJUDA = ' fix the cause if the message names one, then run this task again; if it stops the same way, ' +
  'open /workflows, which lists each agent run, to see where it stopped';

test('paralelo: agente que lanca erro vira respondeu false COM a mensagem do erro (revisao cega da 0.6.2)', async () => {
  const { r } = await rodar(['a', 'b'], (p, o, n) => {
    if (n === 1) throw new Error('orcamento esgotado');
    return undefined;
  });
  assert.strictEqual(r.resultados[0].respondeu, false);
  // A7-57: o passo diz onde esta a causa (a mensagem entre parenteses)
  assert.strictEqual(r.resultados[0].motivo, 'the agent stopped on an error ("orcamento esgotado");' + SEM_AJUDA);
  assert.strictEqual(r.resultados[1].respondeu, false, 'undefined tambem e nao respondeu');
});

// A7-27 (R1, borda): erro sem mensagem nao deixa "error: ;" no motivo. A7-71: throw null, throw undefined e
// new Error('') tambem sao "sem mensagem" (antes viravam ("null"), ("undefined") e ("Error"))
test('paralelo: agente que lanca erro sem mensagem diz que veio sem mensagem, e o passo', async () => {
  const semMensagem = 'the agent stopped on an error with no message; open /workflows, which lists each agent run, ' +
    'to see where it stopped, then run this task again';
  for (const lancado of ['  ', null, undefined, new Error(''), new Error('  ')]) {
    const { r } = await rodar(['a'], () => { throw lancado; });
    assert.strictEqual(r.resultados[0].motivo, semMensagem, String(lancado));
  }
  const { r } = await rodar(['a'], () => { throw 'texto cru'; });
  assert.ok(/\("texto cru"\)/.test(r.resultados[0].motivo), r.resultados[0].motivo);
});

// A7-55: a mensagem enorme (um stack trace) entra cortada num teto, por caractere, com a marca do corte
test('paralelo: mensagem de erro enorme entra cortada em 300 caracteres', async () => {
  const { r } = await rodar(['a'], () => { throw new Error('😀' + 'x'.repeat(5000)); });
  assert.strictEqual(r.resultados[0].motivo, 'the agent stopped on an error ("😀' + 'x'.repeat(299) +
    '...");' + SEM_AJUDA);
});

// H9-5 (D881, curso Introduction to subagents): o contrato do leitor e o que travou cada agente.
test('H9-5: o briefing pede os obstaculos, o resultado os junta e o aviso manda passa-los adiante', async () => {
  const { r, chamadas } = await rodar([{ tarefa: 'a' }, { tarefa: 'b' }, { tarefa: 'c' }], (prompt, opts, n) => (
    n === 1 ? { feito: true, resumo: 'ok', evidencia: 'x', obstaculos: '  o heredoc comeu a barra; usei o Write  ' }
      : n === 2 ? { feito: true, resumo: 'ok', evidencia: 'x', obstaculos: '   ' }
        : { feito: true, resumo: 'ok', evidencia: 'x' }));
  for (const c of chamadas) {
    assert.match(c.prompt, /In `obstaculos`, say what got in the way and how you got around it/);
    assert.strictEqual(c.opts.schema.properties.obstaculos.type, 'string');
    assert.ok(!c.opts.schema.required.includes('obstaculos'), 'obstaculos e opcional');
  }
  assert.deepStrictEqual(r.obstaculos, [{ n: 1, obstaculos: 'o heredoc comeu a barra; usei o Write' }]);
  assert.match(r.aviso, /pass each of `obstaculos` on in the briefing of the next agent/);
  const sem = await rodar([{ tarefa: 'a' }]);
  assert.deepStrictEqual(sem.r.obstaculos, []);
  assert.strictEqual(sem.r.aviso, 'an agent result is a claim: check the critical part at the source before calling it done');
});

test('H9-5: "None", "nenhum", "n/a" e "-" nao viram obstaculo, e o obstaculo enorme entra cortado em 300', async () => {
  const vazios = ['None', 'none.', 'Nenhum', 'nenhuma', 'nada', 'N/A', 'na', '-', '---'];
  const { r } = await rodar(vazios.map((v) => ({ tarefa: v })), (prompt, opts, n) => (
    { feito: true, resumo: 'ok', evidencia: 'x', obstaculos: ' ' + vazios[n - 1] + ' ' }));
  assert.deepStrictEqual(r.obstaculos, []);
  assert.strictEqual(r.aviso, 'an agent result is a claim: check the critical part at the source before calling it done');
  const longo = await rodar([{ tarefa: 'a' }], () => ({ feito: true, resumo: 'ok', evidencia: 'x', obstaculos: 'y'.repeat(500) }));
  assert.deepStrictEqual(longo.r.obstaculos, [{ n: 1, obstaculos: 'y'.repeat(300) + '...' }]);
  const frase = await rodar([{ tarefa: 'a' }], () => ({ feito: true, resumo: 'ok', evidencia: 'x', obstaculos: 'nenhum arquivo abria; usei o Read' }));
  assert.deepStrictEqual(frase.r.obstaculos, [{ n: 1, obstaculos: 'nenhum arquivo abria; usei o Read' }]);
});

test('H9-5: o leitor tem teto de turnos e a descricao diz o que a tarefa traz', () => {
  const t = fs.readFileSync(path.join(__dirname, '..', 'agents', 'reader.md'), 'utf8');
  const fm = t.match(/^﻿?---\r?\n([\s\S]*?)\r?\n---/);
  assert.ok(fm, 'agents/reader.md sem frontmatter');
  // o checkout com CRLF deixa o \r no fim de cada linha do cabecalho
  const cab = fm[1];
  assert.ok(/^maxTurns: 15\r?$/m.test(cab), 'falta maxTurns: 15');
  assert.ok(/^description: .*exact paths and the command whose output proves the result/m.test(cab));
});

// #81: o leitor sabe o teto e entrega o parcial antes dele; o script nomeia o teto e conta quem ficou sem resultado
const LEITOR_MD = () => fs.readFileSync(path.join(__dirname, '..', 'agents', 'reader.md'), 'utf8').replace(/\r\n/g, '\n');
const TETO_DE_TURNOS = () => Number(/^maxTurns: (\d+)$/m.exec(LEITOR_MD())[1]);

test('#81: o leitor diz o proprio teto de turnos e entrega o parcial com folga antes dele', () => {
  const corpo = LEITOR_MD().split('\n---\n').slice(1).join('\n---\n').replace(/\s+/g, ' ');
  const n = TETO_DE_TURNOS();
  assert.ok(corpo.includes('**' + n + ' turns**'), 'o corpo nao diz o teto de ' + n);
  assert.ok(corpo.includes('After ' + (n - 3) + ' replies with tool calls'), 'o corpo nao diz a hora de entregar');
  assert.match(corpo, /`feito`: false/);
  assert.match(corpo, /`pendente`[^.]*not read/);
});

test('#81: o leitor que morre sem resposta leva o teto no motivo; quem edita nao tem teto', async () => {
  const morte = 'subagent completed without calling StructuredOutput (after 2 in-conversation nudges)';
  const { r } = await rodar([{ tarefa: 'a' }, { tarefa: 'b', edita: true }], () => { throw new Error(morte); });
  const teto = TETO_DE_TURNOS() + ' turns';
  assert.ok(r.resultados[0].motivo.includes(morte), r.resultados[0].motivo);
  assert.ok(r.resultados[0].motivo.includes(teto), r.resultados[0].motivo);
  assert.match(r.resultados[0].motivo, /split/);
  assert.strictEqual(r.resultados[1].motivo, 'the agent stopped on an error (' + JSON.stringify(morte) + ');' + SEM_AJUDA);
});

test('#81: o retorno separa quem rodou de quem respondeu, e avisa quantas ficaram sem resultado', async () => {
  const { r, logs } = await rodar(['a', 'b', 'c'], (p, o, n) => {
    if (n === 1) throw new Error('x');
    return n === 2 ? null : { feito: false, resumo: 'parcial', evidencia: 'x' };
  });
  assert.strictEqual(r.rodaram, 3);
  assert.strictEqual(r.responderam, 1, 'o parcial conta como resposta');
  assert.strictEqual(r.semResultado, 2);
  assert.ok(logs.some((l) => /2 of 3 task\(s\) came back with NO result: 1, 2\./.test(l)), JSON.stringify(logs));
  const todas = await rodar(['a']);
  assert.strictEqual(todas.r.semResultado, 0);
  assert.deepStrictEqual(todas.logs, []);
});

test('donoDe: o caminho relativo vale inteiro; o sufixo so no absoluto da copia', async () => {
  const { r } = await rodar([{ tarefa: 'a', edita: true, donoDe: ['readme.md'] }], () => ({ feito: true, resumo: 'ok', evidencia: 'x',
    arquivos: ['docs/README.md', '/r/.claude/worktrees/w1/readme.md', 'C:\\r\\.claude\\worktrees\\w1\\docs\\readme.md', 'C:/copia/readme.md'] }));
  assert.deepStrictEqual(r.resultados[0].foraDoDono, ['docs/README.md', 'C:\\r\\.claude\\worktrees\\w1\\docs\\readme.md']);
});

test('H9-5: o corte do obstaculo e por caractere, sem partir o par', async () => {
  const { r } = await rodar([{ tarefa: 'a' }], () => ({ feito: true, resumo: 'ok', evidencia: 'x',
    obstaculos: 'y'.repeat(299) + '\u{1F600}zz' }));
  assert.strictEqual(r.obstaculos[0].obstaculos, 'y'.repeat(299) + '\u{1F600}...');
});

test('#81: o motivo nao afirma que o teto foi a causa, diz que e a provavel', async () => {
  const { r } = await rodar([{ tarefa: 'a' }], () => { throw new Error('completed without calling StructuredOutput'); });
  assert.match(r.resultados[0].motivo, /most likely/);
});
