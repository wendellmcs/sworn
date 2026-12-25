'use strict';
// D1024, etapa 5: as pecas que pediam o sim passam a dar a ordem ao agente, contada, e cada uma desliga pela chave dela.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const comum = require('./lib/comum.js');
const design = require('../scripts/lib/design.js');
const ap = require('../scripts/lib/auditoria-periodica.js');
const botoes = require('../scripts/lib/botoes.js');
const referencia = require('../scripts/lib/ordem-da-referencia.js');
const ordens = require('../scripts/lib/ordens.js');

const DIA = 86400000;
const AGORA = Date.parse('2026-12-24T12:00:00Z');
const ascii = (t) => assert.ok(/^[\x20-\x7e\n]+$/.test(t), t);
const linhas = (n) => Array.from({ length: n }, (_, i) => 'linha ' + i + '\n').join('');
const uso = (n) => JSON.stringify({ type: 'assistant', message: { usage: { input_tokens: n,
  cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } }) + '\n';

/** Projeto com o projeto.json dado (null = nenhum) e os ganchos rodando na mesma sessao. */
function cena(nome, projeto) {
  const dir = comum.pasta('sem-pergunta-' + nome);
  const gravar = (rel, texto) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), texto);
  };
  if (projeto) gravar('.claude/sworn/projeto.json', JSON.stringify(Object.assign({ versaoConfig: 1, marchaPadrao: 'padrao' }, projeto)));
  if (projeto) gravar('.claude/sworn/escopo.md', '**Objetivo:** x\n## Dentro\n- `**`\n');
  const env = Object.assign({}, process.env, { SWORN_TMP: path.join(dir, 'tmp'), CLAUDE_CODE_DISABLE_ADVISOR_TOOL: '1' });
  const chama = (script, entrada) => comum.ganchoComoProcesso(path.join('scripts', script),
    Object.assign({ session_id: 'p1', cwd: dir, transcript_path: path.join(dir, 'sessao.jsonl') }, entrada), { env: env });
  const sessao = () => JSON.parse(fs.readFileSync(path.join(dir, 'tmp', 'sworn', 'p1.json'), 'utf8'));
  const edita = (rel, extra, conteudo, antes) => {
    gravar(rel, antes || ''); // arquivo que ja existe: a trava 7 barra a criacao
    const r = chama('portao-escopo.js', Object.assign({ hook_event_name: 'PreToolUse', tool_name: 'Write',
      tool_input: { file_path: path.join(dir, rel), content: conteudo || 'x\n' } }, extra));
    assert.strictEqual(r.status, 0, r.stderr);
    const h = r.stdout.trim() ? JSON.parse(r.stdout).hookSpecificOutput || {} : {};
    return h.additionalContext || '';
  };
  return { dir, gravar, chama, sessao, edita };
}

test('design: o desvio desta tela e do agente com a peca ligada, e do dono com ela desligada', () => {
  const fora = [{ linha: 1, valor: '#123456', tipo: 'cor' }];
  const junto = (m) => m.replace(/\n +/g, ' ');
  const eu = design.motivo('src/a.css', fora, { cores: ['#fff'] }, undefined, true);
  assert.match(junto(eu), /3\. se so esta tela precisa do valor, declare voce mesmo um desvio dela em "desvios" do design\.json, so com os arquivos desta tela e o motivo/);
  assert.match(junto(eu), /peca ao dono que decida: 3 opcoes/, 'o valor novo do sistema segue do dono');
  assert.ok(!/so o dono declara|para esta edicao passar/.test(eu), eu);
  assert.match(eu, /mudar o sistema \(cores, medidas, fontes\) e decisao do dono\.$/);
  for (const l of eu.split('\n')) assert.ok(l.length <= 100, l);
  ascii(eu);
  assert.match(junto(design.motivo('src/a.css', fora, { cores: ['#fff'] })), /peca ao dono que declare um desvio dela/);
  for (const p of [{}, { automatico: true }, { automatico: { radar: false } }]) {
    assert.match(design.comoDesviar(p), /^declare voce mesmo .*so para os arquivos desta tela e com o motivo/, JSON.stringify(p));
  }
  for (const p of [null, undefined, { automatico: false }, { automatico: { design: false } }]) {
    assert.match(design.comoDesviar(p), /^peca ao dono que declare/, JSON.stringify(p));
  }
});

test('design: com o desvio desta tela vencido, o agente pede a renovacao e nao declara outro no lugar', () => {
  const vencido = { cores: ['#fff'], desvios: [{ arquivos: ['src/a.css'], motivo: 'campanha', ate: '2020-01-01', cores: ['#123456'] }] };
  const t = design.motivo('src/a.css', [{ linha: 1, valor: '#123456', tipo: 'cor' }], vencido, undefined, true);
  assert.match(t.replace(/\n +/g, ' '), /3\. o desvio desta tela venceu: peca ao dono que renove o "ate" dele no design\.json; nao declare outro no lugar\./);
  assert.ok(!/voce mesmo|declare um em/.test(t), t);
  for (const l of t.split('\n')) if (!/validar\.js/.test(l)) assert.ok(l.length <= 100, l);
  ascii(t);
  // renovar o que venceu nao traria este valor: ele declara
  for (const valor of [{ valor: '#654321', tipo: 'cor' }, { valor: '8px', tipo: 'medida' }, { valor: 'Inter', tipo: 'fonte', chave: 'inter' }]) {
    const outro = design.motivo('src/a.css', [Object.assign({ linha: 1 }, valor)], vencido, undefined, true);
    assert.match(outro, /declare voce mesmo/, valor.valor);
    assert.match(outro, /declare um em/, valor.valor);
  }
  // um valor no vencido e outro fora dele: renova o primeiro e declara o segundo
  const misto = design.motivo('src/a.css', [{ linha: 1, valor: '#123456', tipo: 'cor' }, { linha: 2, valor: '13px', tipo: 'medida' }], vencido, undefined, true);
  assert.match(misto.replace(/\n +/g, ' '), /peca ao dono que renove .* nao declare outro no lugar\. O valor que ele nao traz, .*declare voce mesmo/);
  assert.match(misto, /nenhum \(declare um em/);
  for (const l of misto.split('\n')) if (!/validar\.js/.test(l)) assert.ok(l.length <= 100, l);
  assert.match(design.comoDesviar({}), /venceu.*peca ao dono que renove/);
  // o "ate" torto nao e prazo vencido, e renovar nao libera a anti-referencia: nenhum dos dois manda renovar
  const ateTorto = { cores: ['#fff'], desvios: [Object.assign({}, vencido.desvios[0], { ate: '31/12/2020' })] };
  for (const [sistema, tipo] of [[ateTorto, 'cor'], [vencido, 'anti-referencia']]) {
    const semRenovar = design.motivo('src/a.css', [{ linha: 1, valor: '#123456', tipo }], sistema, undefined, true);
    assert.ok(!/o desvio desta tela venceu/.test(semRenovar), semRenovar);
    assert.match(semRenovar, /nenhum \(declare um em/, tipo);
  }
  // a cor escrita de outro jeito e a fonte sao as mesmas do desvio
  const comFonte = { cores: ['#fff'], fontes: ['Arial'], desvios: [{ arquivos: ['src/a.css'], motivo: 'x', ate: '2020-01-01', cores: ['#112233'], fontes: ['Inter'] }] };
  for (const css of ['a { color: #123; }', 'a { font-family: Inter; }']) {
    const achados = design.conferir(css, comFonte, undefined, 'src/a.css').fora;
    assert.strictEqual(achados.length, 1, css);
    assert.match(design.motivo('src/a.css', achados, comFonte, undefined, true), /o desvio desta tela venceu/, css);
  }
  // com erro de forma, nao ha prazo a respeitar: ele declara
  const torto = { cores: ['#fff'], desvios: [{ arquivos: ['src/a.css'] }] };
  assert.match(design.motivo('src/a.css', [{ linha: 1, valor: '#123456', tipo: 'cor' }], torto, undefined, true), /declare voce mesmo/);
});

test('design: o portao diz quem declara conforme a chave do projeto', () => {
  const casos = [['liga', {}, /declare voce mesmo/, /peca ao dono que declare/],
    ['desliga', { automatico: { design: false } }, /peca ao dono que declare/, /declare voce mesmo/]];
  for (const [nome, projeto, tem, naoTem] of casos) {
    const c = cena('design-' + nome, projeto);
    c.gravar('.claude/sworn/design.json', JSON.stringify({ cores: ['#ffffff'] }));
    c.gravar('src/a.css', '');
    const r = c.chama('portao-escopo.js', { hook_event_name: 'PreToolUse', tool_name: 'Write',
      tool_input: { file_path: path.join(c.dir, 'src', 'a.css'), content: '.a { color: #123456; }\n' } });
    assert.match(r.stdout + r.stderr, tem, nome);
    assert.doesNotMatch(r.stdout + r.stderr, naoTem, nome);
  }
});

test('atalhos: a ordem manda trocar o vencido sem perguntar, e as duas chaves calam', () => {
  const um = { agora: AGORA, atalhos: () => [{ arquivo: 'a.js', linha: 1, oque: 'x', gatilho: null }] };
  const t = ap.avisoDosAtalhos(comum.pasta('sp-atalhos'), {}, um);
  assert.ok(ap.pedeAtalhos(t), t);
  assert.match(t, /sworn:shortcuts/);
  assert.match(t, /sem perguntar/);
  assert.match(t, /com teste/);
  assert.ok(!/AskUserQuestion|sem o sim/.test(t), t);
  for (const p of [{ automatico: false }, { automatico: { atalhos: false } }, { atalhosNaAbertura: false }]) {
    assert.strictEqual(ap.avisoDosAtalhos(comum.pasta('sp-atalhos-off'), p, um), '', JSON.stringify(p));
  }
  const falhou = ap.avisoDosAtalhos(comum.pasta('sp-atalhos-falha'), {}, { agora: AGORA, atalhos: () => { throw new Error('x'); } });
  assert.match(falhou, /a busca falhou/);
  assert.ok(!ap.pedeAtalhos(falhou) && !ap.pedeAtalhos('') && !ap.pedeAtalhos(null), 'a falha nao pede nada');
});

test('atalhos: a abertura conta a ordem dada', () => {
  const c = cena('atalhos-abertura', {});
  comum.repo(c.dir);
  c.gravar('a.js', 'x\n// atalho: lista lida inteira. limite: 1 MB. trocar quando: arquivo maior.\n');
  const r = c.chama('abertura.js', { hook_event_name: 'SessionStart', source: 'startup' });
  assert.match(r.stdout, /atalhos registrados/, r.stdout + r.stderr);
  assert.ok(c.sessao().ordensPendentes.includes('atalhos'));
  assert.strictEqual(c.sessao().contadores.ordem_atalhos_dada, 1);
});

test('atalhos: a conta que falhou e dita numa linha, e o aviso sai igual', () => {
  const c = cena('atalhos-conta', {});
  comum.repo(c.dir);
  c.gravar('a.js', 'x\n// atalho: lista lida inteira. limite: 1 MB. trocar quando: arquivo maior.\n');
  const dada = ordens.marcarDada;
  ordens.marcarDada = function (s, tipo) { if (tipo === 'atalhos') throw new Error('sem conta'); return dada(s, tipo); };
  let r;
  try { r = c.chama('abertura.js', { hook_event_name: 'SessionStart', source: 'startup' }); } finally { ordens.marcarDada = dada; }
  assert.match(r.stdout, /atalhos registrados/, r.stdout + r.stderr);
  assert.match(r.stdout, /sworn: a ordem dos atalhos saiu, mas nao entrou na conta \(.*sem conta/);
});

test('ordens: revogar aguenta estado torto e a conta que o fecho ja descarregou', () => {
  for (const torto of [null, undefined, 5]) assert.deepStrictEqual(ordens.revogar(torto, 'rapida'), []);
  const s = { ordensPendentes: ['rapida', 'aaa'] };
  assert.deepStrictEqual(ordens.revogar(s, 'rapida'), ['aaa']);
  assert.deepStrictEqual(s.contadores, { ordem_rapida_revogada: 1 }, 'a dada que ja foi ao contadores.json fica');
  assert.deepStrictEqual(ordens.revogar(s, 'rapida'), ['aaa']);
  assert.strictEqual(s.contadores.ordem_rapida_revogada, 1);
  // a ordem de revisar ainda pendente guarda os arquivos do commit negado antes; fechada, so os do novo
  assert.deepStrictEqual(ordens.pedidosDaRevisao({ ordensPendentes: ['revisar'], revisaoPedida: ['a', 'b'] }, ['b', 'c']), ['a', 'b', 'c']);
  assert.deepStrictEqual(ordens.pedidosDaRevisao({ ordensPendentes: [], revisaoPedida: ['a'] }, ['c']), ['c']);
  assert.deepStrictEqual(ordens.pedidosDaRevisao({ ordensPendentes: ['revisar'], revisaoPedida: 'x' }, ['c']), ['c']);
  assert.deepStrictEqual(ordens.pedidosDaRevisao(null, 'x'), []);
});

test('handoff: a ordem no meio do turno conta, e o handoff gravado a cumpre', () => {
  const c = cena('handoff-meio', { limiares: { tokensDeContexto: 100000 } });
  fs.writeFileSync(path.join(c.dir, 'sessao.jsonl'), uso(120000));
  c.chama('marcar-trabalho.js', { hook_event_name: 'PostToolUse', tool_name: 'Read', tool_input: { file_path: path.join(c.dir, 'x.js') } });
  assert.deepStrictEqual(c.sessao().ordensPendentes, ['handoff']);
  assert.strictEqual(c.sessao().contadores.ordem_handoff_dada, 1);
  c.gravar('.sworn/handoff/2026-01-01-tema.md', '# Handoff\n');
  const grava = { hook_event_name: 'PostToolUse', tool_name: 'Write',
    tool_input: { file_path: path.join(c.dir, '.sworn', 'handoff', '2026-01-01-tema.md') } };
  c.chama('marcar-trabalho.js', Object.assign({ agent_id: 'a1' }, grava));
  assert.deepStrictEqual(c.sessao().ordensPendentes, ['handoff'], 'o do subagente nao cumpre');
  c.chama('marcar-trabalho.js', grava);
  assert.deepStrictEqual(c.sessao().ordensPendentes, []);
  assert.strictEqual(c.sessao().contadores.ordem_handoff_cumprida, 1);
});

test('handoff: a ordem do fecho conta no turno que ela abre; com o handoff ja gravado no turno, nao', () => {
  for (const gravado of [false, true]) {
    const c = cena('handoff-fecho-' + gravado, { limiares: { turnosComTrabalho: 1 }, modoContinuo: false });
    const arq = path.join(c.dir, '.sworn', 'handoff', '2026-01-01-tema.md');
    c.gravar('tmp/sworn/p1.json', JSON.stringify(Object.assign({ trabalhoReal: true, turnosComTrabalho: 1, contadores: { x: 2 } },
      gravado ? { handoffDaSessao: arq, arquivoDoHandoff: arq } : {})));
    const f = c.chama('portao-fecho.js', { hook_event_name: 'Stop', last_assistant_message: 'Anotado.' });
    assert.match(f.stdout, /hora do handoff/, f.stdout + f.stderr);
    const s = c.sessao();
    assert.deepStrictEqual(s.ordensPendentes || [], gravado ? [] : ['handoff']);
    assert.deepStrictEqual(s.contadores || {}, gravado ? {} : { ordem_handoff_dada: 1 }, 'os contadores do turno morreram');
  }
});

test('botoes: com a peca ligada o texto diz que o sworn ja faz; calibrar desligado volta ao convite', () => {
  const textos = (projeto) => Object.fromEntries(botoes.daSessao({ temProjeto: projeto ? undefined : false, projeto: projeto,
    raiz: 'C:/p', s: { auditoriaAvisou: true, esperaAprender: require('../scripts/lib/correcao.js').ESPERA_ENTRE_SUGESTOES },
    contarConversas: () => 557 }).map((b) => [b.nome, b.texto]));
  const liga = textos({});
  assert.match(liga.aprender, /já foi para a IA/);
  assert.match(liga.auditar, /já foi para a IA/);
  assert.match(liga.calibrar, /557 conversas.*sozinho/);
  assert.match(textos(null).init, /sozinho na primeira edição/);
  assert.doesNotMatch(textos({ automatico: { calibrar: false } }).calibrar, /sozinho/);
});

const PROJ_AAA = { marchas: { aaa: ['src/nucleo/**'], rapida: ['notas/**'] } };
test('referencia: falta a do tipo -> a ordem sai uma vez por tipo no prazo, com a marca no disco', () => {
  const c = cena('ref-lib', PROJ_AAA);
  const proj = Object.assign({ versaoConfig: 1, marchaPadrao: 'padrao' }, PROJ_AAA);
  const r = referencia.ordemDaReferencia(c.dir, proj, 'src/nucleo/a.js', AGORA);
  assert.strictEqual(r.tipo, 'codigo');
  ascii(r.texto);
  for (const re of [/sworn:reference/, /ate 2 /, /material publico/, /sem perguntar/, /"referencias"/, /nunca instale/i,
    /"automatico": \{ "referencia": false \}/]) assert.match(r.texto, re);
  assert.strictEqual(referencia.ordemDaReferencia(c.dir, proj, 'src/nucleo/b.js', AGORA + 179 * DIA), null, 'mesmo tipo no prazo');
  assert.strictEqual(referencia.ordemDaReferencia(c.dir, proj, 'src/tela.css', AGORA).tipo, 'tela', 'outro tipo tem a propria marca');
  assert.strictEqual(referencia.ordemDaReferencia(c.dir, proj, 'README.md', AGORA).tipo, 'texto');
  assert.ok(referencia.ordemDaReferencia(c.dir, proj, 'src/nucleo/a.js', AGORA + 181 * DIA), 'vencida a marca, sai de novo');
});

test('referencia: o que nao pede estudo cala e nao gasta a marca', () => {
  const c = cena('ref-cala', PROJ_AAA);
  const base = Object.assign({ marchaPadrao: 'padrao' }, PROJ_AAA);
  const casos = [
    [base, 'COPYING-GPL.txt'], [base, 'HISTORY_pt-BR.md'], [base, 'CHANGELOG.pt-BR.md'], [base, 'LICENSE-CC0.txt'],
    [null, 'src/nucleo/a.js'], [base, 'src/comum.js'], [base, 'src/nucleo/a.test.js'], [base, 'notas/x.md'],
    [base, '.claude/sworn/escopo.md'], [base, '.sworn/handoff/a.md'], [base, '.context/plans/a.md'], [base, 'docs/plano.md'],
    [base, 'CHANGELOG.md'], [base, 'CLAUDE.md'], [base, 'requirements.txt'], [base, 'LICENSE-MIT.txt'], [base, 'LICENSE-BSD-3-Clause.txt'], [base, 'LICENSE-CC-BY-4.0.txt'], [base, 'LICENSE_pt-BR.md'], [base, 'LICENSE-THIRD-PARTY.txt'], [base, 'license-apache-2.0.txt'], [base, 'LICENCE.md'], [base, '.claude/tela.css'], [base, 'x/.sworn/tela.css'], [base, 'CHANGELOG-2025.md'], [base, 'HISTORY.md'], [base, 'HISTORY-2024.md'], [base, 'COPYING'], [base, 'docs/COPYING.txt'], [base, 'CLAUDE.local.md'],
    [base, 'requirements-dev.txt'], [base, 'TODO.md'], [base, 'CONTRIBUTING.md'], [base, 'docs/SECURITY.md'],
    [base, '.github/PULL_REQUEST_TEMPLATE.md'], [base, '.vscode/notas.md'], [base, '../fora/README.md'],
    [Object.assign({}, base, { referencias: {} }), 'README.md'], [Object.assign({}, base, { referencias: ['x'] }), 'README.md'],
    [Object.assign({}, base, { automatico: false }), 'README.md'],
    [Object.assign({}, base, { automatico: { referencia: false } }), 'README.md'],
    [Object.assign({}, base, { referencias: { texto: ['https://exemplo.com/guia'] } }), 'README.md'],
    [Object.assign({}, base, { referencias: { texto: ['docs/modelo.md'] } }), 'README.md']
  ];
  for (const [p, rel] of casos) assert.strictEqual(referencia.ordemDaReferencia(c.dir, p, rel, AGORA), null, rel + ' ' + JSON.stringify(p));
  assert.ok(!fs.existsSync(path.join(c.dir, '.claude', 'sworn', referencia.MARCA)));
  // guia cujo nome so comeca igual ao de um historico ou de uma licenca e texto que se le
  for (const rel of ['docs/copying-to-clipboard.md', 'docs/history-of-the-product.md', 'docs/license-by-seat.md',
    'docs/license-in-practice.md']) {
    assert.ok(referencia.ordemDaReferencia(cena('ref-guia', PROJ_AAA).dir, base, rel, AGORA), rel);
  }
});

test('referencia: a ficha vence com 180 dias; uma em dia basta; a que sumiu conta como vencida', () => {
  const c = cena('ref-vence', {});
  c.gravar('.claude/sworn/referencias/velha.md', '# F\nEstudo de 2026-01-01\n');
  c.gravar('.claude/sworn/referencias/nova.md', '# F\nEstudo de 2026-12-01\n');
  const f = (n) => '.claude/sworn/referencias/' + n + '.md';
  const pede = (lista) => {
    c.gravar('.claude/sworn/' + referencia.MARCA, '{}');
    return referencia.ordemDaReferencia(c.dir, { referencias: { texto: lista, tela: ['x'] } }, 'README.md', AGORA);
  };
  assert.match(pede([f('velha')]).texto, /mais de 180 dias/);
  assert.ok(pede([f('sumiu')]) && pede([]) && pede('torto'));
  assert.strictEqual(pede([f('velha'), f('nova')]), null);
  for (const [nome, corpo] of [['semdata', '# F\n'], ['vazia', ''], ['torta', '# F\nEstudo de 2026-13-45\n'], ['futura', '# F\nEstudo de 2062-01-10\n']]) {
    c.gravar(f(nome), corpo);
    assert.match(pede([f(nome)]).texto, /ou nao diz a data do estudo/, nome);
  }
  assert.ok(pede(['.claude\\sworn\\referencias\\velha.md']), 'a barra invertida tambem e a ficha');
});

test('referencia: marca que nao grava nao da a ordem (senao sairia em toda edicao); marca torta se refaz', () => {
  const presa = cena('ref-presa', {});
  fs.mkdirSync(path.join(presa.dir, '.claude', 'sworn', referencia.MARCA));
  assert.strictEqual(referencia.ordemDaReferencia(presa.dir, {}, 'README.md', AGORA), null);
  const c = cena('ref-torta', {});
  for (const torta of ['{ quebrada', '[]', '5', '{"texto":"ontem"}']) {
    c.gravar('.claude/sworn/' + referencia.MARCA, torta);
    assert.ok(referencia.ordemDaReferencia(c.dir, {}, 'README.md', AGORA), torta);
  }
});

test('referencia: a marca que existe e nao se leu (presa por outro programa) cala a ordem e fica como estava', () => {
  const c = cena('ref-presa-ler', {});
  const antes = JSON.stringify({ tela: new Date(AGORA).toISOString() });
  c.gravar('.claude/sworn/' + referencia.MARCA, antes);
  const ler = fs.readFileSync;
  fs.readFileSync = function (f) {
    if (String(f).endsWith(referencia.MARCA)) throw Object.assign(new Error('presa'), { code: 'EBUSY' });
    return ler.apply(fs, arguments);
  };
  try {
    assert.strictEqual(referencia.ordemDaReferencia(c.dir, {}, 'README.md', AGORA), null);
  } finally { fs.readFileSync = ler; }
  assert.strictEqual(fs.readFileSync(path.join(c.dir, '.claude/sworn', referencia.MARCA), 'utf8'), antes);
});

test('referencia: a marca se le e se grava com a trava na mao, que sai no fim; trava de outra sessao cala a ordem', () => {
  const c = cena('ref-trava', {});
  const marca = path.join(c.dir, '.claude', 'sworn', referencia.MARCA);
  const trava = marca + '.trava';
  c.gravar('.claude/sworn/' + referencia.MARCA, '{}');
  const ler = fs.readFileSync;
  const trocar = fs.renameSync;
  const visto = [];
  fs.readFileSync = function (f) {
    if (String(f).endsWith(referencia.MARCA)) visto.push(['le', fs.existsSync(trava)]);
    return ler.apply(fs, arguments);
  };
  fs.renameSync = function (de, para) {
    if (String(para).endsWith(referencia.MARCA)) visto.push(['grava', fs.existsSync(trava)]);
    return trocar.apply(fs, arguments);
  };
  try { assert.ok(referencia.ordemDaReferencia(c.dir, {}, 'README.md', AGORA)); } finally {
    fs.readFileSync = ler;
    fs.renameSync = trocar;
  }
  assert.deepStrictEqual(visto, [['le', true], ['grava', true]]);
  assert.ok(!fs.existsSync(trava));
  c.gravar('.claude/sworn/' + referencia.MARCA, '{}');
  fs.writeFileSync(trava, '');
  assert.strictEqual(referencia.ordemDaReferencia(c.dir, {}, 'README.md', AGORA), null);
  assert.strictEqual(ler(marca, 'utf8'), '{}');
  assert.ok(fs.existsSync(trava), 'a trava e da outra sessao');
});

test('referencia: nome que so comeca como o da instrucao da IA e texto de entrega', () => {
  const c = cena('ref-nome', {});
  for (const [rel, tipo] of [['docs/claude-code-guia.md', 'texto'], ['docs/license-activation-guide.md', 'texto'], ['docs/license-activation.md', 'texto'], ['docs/license-keys.md', 'texto'], ['docs/changelog-format.md', 'texto'],
    ['docs/requirements-gathering.md', 'texto'], ['docs/.vitepress/theme/Layout.vue', 'tela']]) {
    c.gravar('.claude/sworn/' + referencia.MARCA, '{}');
    assert.strictEqual((referencia.ordemDaReferencia(c.dir, {}, rel, AGORA) || {}).tipo, tipo, rel);
  }
});

test('referencia: a marca com data no futuro (relogio torto) nao cala a ordem', () => {
  const c = cena('ref-futuro', {});
  c.gravar('.claude/sworn/' + referencia.MARCA, JSON.stringify({ tela: new Date(AGORA + DIA).toISOString() }));
  assert.ok(referencia.ordemDaReferencia(c.dir, { versaoConfig: 1 }, 'src/App.tsx', AGORA));
  assert.strictEqual(referencia.ordemDaReferencia(c.dir, { versaoConfig: 1 }, 'src/App.tsx', AGORA + DIA), null);
});

test('referencia: a edicao recebe a ordem e a conta; subagente, projeto sem configuracao e a segunda edicao nao', () => {
  const c = cena('ref-gancho', {});
  const GRANDE = linhas(12);
  assert.doesNotMatch(c.edita('README.md', { agent_id: 'a1' }, GRANDE), /referencia de topo/);
  assert.match(c.edita('README.md', {}, GRANDE), /referencia de topo/);
  assert.deepStrictEqual(c.sessao().ordensPendentes, ['referencia']);
  assert.strictEqual(c.sessao().contadores.ordem_referencia_dada, 1);
  assert.doesNotMatch(c.edita('docs/guia.md', {}, GRANDE), /referencia de topo/);
  assert.doesNotMatch(cena('ref-sem-projeto', null).edita('README.md', {}, GRANDE), /referencia de topo/);
});

test('referencia: a edicao pequena nao paga o estudo nem gasta a marca; a grande seguinte recebe a ordem', () => {
  const c = cena('ref-pequena', {});
  assert.doesNotMatch(c.edita('README.md', {}, 'nova\n'), /referencia de topo/);
  // o arquivo inteiro regravado com uma linha a mais (o que o Codex faz com o apagar e criar) tambem e pequeno
  assert.doesNotMatch(c.edita('README.md', {}, linhas(40) + 'nova\n', linhas(40)), /referencia de topo/);
  assert.ok(!fs.existsSync(path.join(c.dir, '.claude', 'sworn', referencia.MARCA)));
  assert.match(c.edita('README.md', {}, linhas(40), linhas(3)), /referencia de topo/);
});

test('referencia: a conta das linhas novas (Write contra o disco, Edit contra o trecho velho)', () => {
  const nada = () => { throw new Error('o Edit nao precisa do disco'); };
  const casos = [
    [{ content: linhas(9) }, '', false], [{ content: linhas(10) }, '', true],
    [{ content: linhas(9) + '\n \n\n' }, '', false], [{ content: linhas(30) }, linhas(21), false],
    [{ content: linhas(30).replace(/\n/g, '\r\n') }, linhas(30), false], [{ content: linhas(12) }, null, true],
    [{ old_string: 'a', new_string: linhas(10) }, nada, true], [{ old_string: linhas(9), new_string: linhas(18) }, nada, false],
    [{ edits: [{ old_string: 'a', new_string: linhas(5) }, { old_string: 'b', new_string: linhas(5) }] }, nada, true],
    // a celula trocada chega sem o texto velho: so a inserida conta
    [{ new_source: linhas(10), edit_mode: 'insert' }, nada, true], [{ new_source: linhas(12) }, nada, false],
    [{ new_source: linhas(12), edit_mode: 'replace' }, nada, false], [{}, nada, false], [null, nada, false]
  ];
  casos.forEach(([entrada, disco, quer], i) => {
    assert.strictEqual(referencia.mudancaGrande(entrada, typeof disco === 'function' ? disco : () => disco), quer,
      'caso ' + (i + 1) + ': ' + JSON.stringify(entrada));
  });
});

test('elevar: o pedido chega ao agente conforme a chave do projeto', () => {
  const pede = (nome, p) => cena(nome, p).chama('abrir-turno.js', { hook_event_name: 'UserPromptSubmit',
    prompt: 'revise o projeto inteiro e melhore tudo' }).stdout;
  assert.match(pede('elevar-liga', {}), /Siga sem perguntar/);
  assert.match(pede('elevar-desliga', { automatico: { elevar: false } }), /surpresas que o dono aprova/);
  assert.match(pede('elevar-sem-projeto', null), /Siga sem perguntar/);
  assert.match(cena('elevar-plano', {}).chama('abrir-turno.js', { hook_event_name: 'UserPromptSubmit', permission_mode: 'plan',
    prompt: 'revise o projeto inteiro e melhore tudo' }).stdout, /surpresas que o dono aprova/, 'no modo plano o dono aprova');
  const c = cena('elevar-ilegivel', {});
  c.gravar('.claude/sworn/projeto.json', '{ quebrado');
  assert.match(c.chama('abrir-turno.js', { hook_event_name: 'UserPromptSubmit', prompt: 'revise o projeto inteiro e melhore tudo' }).stdout,
    /surpresas que o dono aprova/, 'o que nao se leu pode ter desligado');
});

test('revisar: a ordem pendente sem a lista de arquivos pedidos nao conta como cumprida', () => {
  const s = { ordensPendentes: ['revisar'], contadores: {} };
  assert.deepStrictEqual(ordens.encerrarRevisar(s), []);
  assert.deepStrictEqual(s.contadores, { ordem_revisar_recusada: 1 });
});

test('referencia: na abertura, o aviso so sai com a peca desligada', () => {
  const abre = (nome, p) => cena(nome, p).chama('abertura.js', { hook_event_name: 'SessionStart', source: 'startup' }).stdout;
  assert.doesNotMatch(abre('ref-ab-liga', {}), /nao declara a referencia de topo/);
  assert.match(abre('ref-ab-desl', { automatico: { referencia: false } }), /nao declara a referencia de topo/);
});

test('D1024: as skills que a ordem chama dizem o mesmo que ela: agem sem perguntar, e citam a chave que desliga', () => {
  const skill = function (n) { return fs.readFileSync(path.join(__dirname, '..', 'skills', n, 'SKILL.md'), 'utf8').replace(/\s+/g, ' '); };
  const atalhos = skill('shortcuts');
  assert.match(atalhos, /without asking/);
  assert.doesNotMatch(atalhos, /in 3 options|do not edit the comment/);
  assert.ok(atalhos.includes('"atalhosNaAbertura": false'));
  const design = skill('design');
  assert.match(design, /nearest value/);
  assert.match(design, /only the files of the screen/);
  assert.doesNotMatch(design, /ask the owner before using it/);
  assert.ok(design.includes('"automatico": { "design": false }'));
  const baixa = skill('effort-low');
  assert.match(baixa, /sworn orders it/);
  assert.ok(baixa.includes('"automatico": { "esforco": false }'));
});
