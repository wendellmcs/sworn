'use strict';
// Plano 091, Tarefa 3 (D556, D559) e D1024: o que a abertura faz acontecer sozinho (a medicao do limiar) e as ordens que
// ela da ao modelo. O texto do aviso do init e o da D1024 (textoDoAviso).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const comum = require('./lib/comum.js');
const ordens = require('../scripts/lib/ordens.js');

const AGORA = Date.parse('2026-10-18T12:00:00Z');
const DIA = 24 * 60 * 60 * 1000;

function temp(nome) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-ordens-' + nome + '-'));
  fs.mkdirSync(path.join(dir, '.claude', 'sworn'), { recursive: true });
  return dir;
}
const conversas = function (n) { return function () { return n; }; };
const MARCA = path.join('.claude', 'sworn', 'calibrar-ordem.json');

/** Roda a calibrarSozinho com o disparo trocado por um que so anota. */
function calibrar(dir, projeto, extra) {
  const disparos = [];
  const o = Object.assign({ agora: AGORA, contarConversas: conversas(41), rodar: function (args) { disparos.push(args); return true; } }, extra);
  const r = ordens.calibrarSozinho(dir, projeto, 'sessao-1', o);
  assert.strictEqual(r, disparos.length === 1, 'a resposta nao bate com o disparo');
  return disparos;
}

test('calibrar sozinho: 30+ conversas e nunca calibrado -> dispara a medicao com a sessao e a raiz', () => {
  const dir = temp('cal');
  try {
    assert.deepStrictEqual(calibrar(dir, {}, { contarConversas: conversas(30) }),
      [['--sozinho', '--sessao', 'sessao-1', '--raiz', dir]]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('calibrar sozinho: calado com limiar gravado, menos de 30 conversas, sem projeto, sem cwd e desligado', () => {
  const dir = temp('cal-calada');
  try {
    assert.deepStrictEqual(calibrar(dir, { limiares: { tokensDeContexto: 250000 } }), []);
    assert.deepStrictEqual(calibrar(dir, {}, { contarConversas: conversas(29) }), []);
    assert.deepStrictEqual(calibrar(dir, null), []);
    assert.deepStrictEqual(calibrar('', {}), []);
    assert.deepStrictEqual(calibrar(dir, { automatico: false }), []);
    assert.deepStrictEqual(calibrar(dir, { automatico: { calibrar: false } }), []);
    assert.ok(!fs.existsSync(path.join(dir, MARCA)), 'calada nao grava marca');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('calibrar sozinho: uma vez a cada 30 dias (a marca); marca ilegivel ou no futuro conta como vencida', () => {
  const dir = temp('cal-marca');
  try {
    assert.strictEqual(calibrar(dir, {}).length, 1);
    assert.ok(fs.existsSync(path.join(dir, MARCA)), 'nao gravou a marca');
    assert.strictEqual(calibrar(dir, {}).length, 0, 'repetiu dentro do prazo');
    assert.strictEqual(calibrar(dir, {}, { agora: AGORA + 29 * DIA }).length, 0);
    assert.strictEqual(calibrar(dir, {}, { agora: AGORA + 30 * DIA }).length, 1);
    fs.writeFileSync(path.join(dir, MARCA), '{torto');
    assert.strictEqual(calibrar(dir, {}).length, 1, 'marca ilegivel calou');
    fs.writeFileSync(path.join(dir, MARCA), JSON.stringify({ ultima: new Date(AGORA + 5 * DIA).toISOString() }));
    assert.strictEqual(calibrar(dir, {}).length, 1, 'marca no futuro calou');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('calibrar sozinho: a marca sai antes do disparo, e sem ela nao dispara (mediria a cada abertura)', () => {
  const dir = temp('cal-antes');
  try {
    // o assert de dentro do rodar nao serve: a calibrarSozinho engole o que ele lanca
    let haviaMarca = null;
    const rodar = function () { haviaMarca = fs.existsSync(path.join(dir, MARCA)); return true; };
    assert.strictEqual(ordens.calibrarSozinho(dir, {}, 's', { agora: AGORA, contarConversas: conversas(41), rodar: rodar }), true);
    assert.strictEqual(haviaMarca, true, 'disparou sem a marca');
    fs.rmSync(path.join(dir, MARCA));
    fs.mkdirSync(path.join(dir, MARCA)); // a marca nao grava por cima de uma pasta
    assert.deepStrictEqual(calibrar(dir, {}), []);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('calibrar sozinho: a medicao que nem comecou nao gasta os 30 dias', () => {
  const dir = temp('cal-falha');
  try {
    for (const rodar of [function () { return false; }, function () { throw new Error('sem processo'); }]) {
      assert.strictEqual(ordens.calibrarSozinho(dir, {}, 's', { agora: AGORA, contarConversas: conversas(41), rodar: rodar }), false);
      assert.ok(!fs.existsSync(path.join(dir, MARCA)), 'a marca ficou, e a proxima abertura nao tentaria');
    }
    // o disparo de verdade, com um node que nao existe
    const node = process.execPath;
    process.execPath = path.join(dir, 'nao-existe');
    try { assert.strictEqual(ordens.calibrarSozinho(dir, {}, 's', { agora: AGORA, contarConversas: conversas(41) }), false); } finally { process.execPath = node; }
    assert.ok(!fs.existsSync(path.join(dir, MARCA)));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('calibrar sozinho: o limiar que a pessoa desfez nao se mede de novo', () => {
  const dir = temp('cal-desfeito');
  const antes = process.env.SWORN_TMP;
  process.env.SWORN_TMP = path.join(dir, '_tmp');
  try {
    const automatico = require('../scripts/lib/automatico.js');
    const r = automatico.agir({ raiz: dir, projeto: {}, sessao: 's', peca: 'calibrar', assunto: 'limiar', fez: 'x',
      arquivos: [{ rel: '.claude/sworn/projeto.json', novo: '{}' }] });
    assert.strictEqual(automatico.desfazer(dir, r.n).ok, true);
    assert.deepStrictEqual(calibrar(dir, {}), []);
    assert.ok(!fs.existsSync(path.join(dir, MARCA)), 'calou por outro motivo que nao o desfeito');
  } finally {
    if (antes === undefined) delete process.env.SWORN_TMP; else process.env.SWORN_TMP = antes;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// #7 e D1024: o aviso de que a primeira edicao configura; `sozinho` false, a pasta em que ela nao configura.
function textoDoAviso(comando, sozinho) {
  return [
    'sworn: este projeto ainda nao tem o sworn configurado',
    '(.claude/sworn/projeto.json). Sem ele, os portoes de escopo e de',
    'intocaveis ficam desligados.'
  ].concat(sozinho ? ['A sua primeira edicao o configura sozinha, e o sworn diz o que fez e', 'como desfazer. Nao pergunte isso ao dono.']
    : ['Aqui ele nao se configura sozinho (so num repositorio git, fora da', 'pasta pessoal e do CI). Se o dono pedir os portoes, rode /sworn:init.'])
    .concat('Se o dono disser que nao quer o sworn aqui, rode: ' + comando).join('\n');
}

function semProjeto(nome) {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-ordens-' + nome + '-'));
}

test('ordens #7: sem projeto.json -> o aviso do que a primeira edicao faz, com o comando do "nunca"', () => {
  const dir = semProjeto('init');
  const cfg = semProjeto('init-cfg');
  try {
    const aviso = (pasta, env) => ordens.avisoDoInit(pasta, null, { env: Object.assign({ CLAUDE_CONFIG_DIR: cfg }, env), comandoNunca: 'node x' });
    assert.strictEqual(aviso(dir), textoDoAviso('node x', false), 'sem git');
    fs.mkdirSync(path.join(dir, '.git'));
    assert.strictEqual(aviso(dir), textoDoAviso('node x', true));
    assert.strictEqual(aviso(dir, { CI: 'true' }), textoDoAviso('node x', false), 'no CI');
    // a pasta de dentro fala da raiz do repositorio, e o "nunca" da raiz a cala
    const sub = path.join(dir, 'sub');
    fs.mkdirSync(sub);
    assert.strictEqual(aviso(sub), textoDoAviso('node x', true));
    ordens.recusarInit(dir, { CLAUDE_CONFIG_DIR: cfg });
    assert.strictEqual(aviso(sub), '');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(cfg, { recursive: true, force: true }); }
});

test('ordens #7: sem comandoNunca, a ordem nao manda rodar "undefined" (revisao cega 0.9.0, ronda 1)', () => {
  const dir = semProjeto('init-sc');
  const cfg = semProjeto('init-sc-cfg');
  try {
    for (const o of [{ env: { CLAUDE_CONFIG_DIR: cfg } }, { env: { CLAUDE_CONFIG_DIR: cfg }, comandoNunca: '' }]) {
      const t = ordens.avisoDoInit(dir, null, o);
      assert.ok(t.includes('nao quer o sworn aqui, rode: node <plugin>/scripts/recusar-init.js'), t);
      assert.ok(!/undefined/.test(t), t);
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(cfg, { recursive: true, force: true }); }
});

test('ordens #7: calada com projeto carregado, com projeto.json presente e ilegivel, e com o "nunca" gravado', () => {
  const dir = semProjeto('init-c');
  const cfg = semProjeto('init-c-cfg');
  const o = { env: { CLAUDE_CONFIG_DIR: cfg }, comandoNunca: 'x' };
  try {
    assert.strictEqual(ordens.avisoDoInit(dir, {}, o), '');
    fs.mkdirSync(path.join(dir, '.claude', 'sworn'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'projeto.json'), '{torto');
    assert.strictEqual(ordens.avisoDoInit(dir, null, o), '', 'ilegivel tem aviso proprio');
    fs.rmSync(path.join(dir, '.claude'), { recursive: true, force: true });
    assert.notStrictEqual(ordens.avisoDoInit(dir, null, o), '', 'controle: sem nada, fala');
    assert.strictEqual(ordens.recusarInit(dir.toUpperCase(), { CLAUDE_CONFIG_DIR: cfg }), true);
    assert.strictEqual(ordens.avisoDoInit(dir, null, o), '', 'o "nunca" (sem diferenciar maiuscula) nao calou');
    assert.strictEqual(ordens.recusarInit(dir, { CLAUDE_CONFIG_DIR: cfg }), true, 'gravar de novo e inofensivo');
    const lista = JSON.parse(fs.readFileSync(path.join(cfg, 'sworn', ordens.ARQUIVO_INIT_RECUSADO), 'utf8')).raizes;
    assert.strictEqual(lista.length, 1, 'duplicou: ' + JSON.stringify(lista));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(cfg, { recursive: true, force: true }); }
});

test('ordens #7: lista de recusa que nao se le vale como recusa: configurar por engano grava no projeto (D1024)', () => {
  const dir = semProjeto('init-i');
  const cfg = semProjeto('init-i-cfg');
  try {
    fs.mkdirSync(path.join(cfg, 'sworn'));
    for (const torta of ['{torto', '{}', 'null']) {
      fs.writeFileSync(path.join(cfg, 'sworn', ordens.ARQUIVO_INIT_RECUSADO), torta);
      const t = ordens.avisoDoInit(dir, null, { env: { CLAUDE_CONFIG_DIR: cfg }, comandoNunca: 'x' });
      assert.match(t, /init-recusado\.json/, torta);
      assert.match(t, /nao se le[\s\S]*nenhum projeto novo se configura sozinho[\s\S]*desligados[\s\S]*permissao/, torta);
      assert.ok(/^[\n\x20-\x7E]*$/.test(t), t);
    }
    assert.strictEqual(ordens.avisoDoInit('', null, { env: { CLAUDE_CONFIG_DIR: cfg }, comandoNunca: 'x' }), '');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(cfg, { recursive: true, force: true }); }
});

test('calibrar sozinho: contar que lanca nao derruba, e nada dispara', () => {
  const dir = temp('cal-lanca');
  try {
    assert.deepStrictEqual(calibrar(dir, {}, { contarConversas: function () { throw new Error('x'); } }), []);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// Plano 091, Tarefa 6 (mock D559, secao 5): cada ordem conta "dada", "cumprida" (a skill pedida rodou depois, na
// mesma sessao) e "recusada" nos contadores do turno, que o fecho descarrega em contadores.json.
test('091 T6: os tipos de ordem e a chave do contador', () => {
  assert.deepStrictEqual(ordens.TIPOS_DE_ORDEM, ['aprender', 'auditar', 'revisar', 'manual',
    'tela', 'plano', 'etapa', 'diagnosticar', 'aaa', 'bug', 'teste', 'elevar', 'fundo', 'paralelo',
    'rapida', 'radar', 'referencia', 'atalhos', 'handoff', 'guias', 'triar', 'agendar']);
  for (const [tipo, skill] of [['rapida', 'effort-low'], ['radar', 'radar'], ['referencia', 'reference'],
    ['atalhos', 'shortcuts'], ['handoff', 'handoff']]) {
    assert.deepStrictEqual(ordens.marcarCumprida({ ordensPendentes: [tipo] }, 'sworn:' + skill), [], tipo);
    assert.ok(/^[\x20-\x7e]+$/.test(ordens.ROTULO[tipo]), tipo + ' sem rotulo');
  }
  assert.strictEqual(ordens.chaveDaOrdem('revisar', 'dada'), 'ordem_revisar_dada');
});

test('091 T6: dada conta uma vez por pendencia; cumprida so pela skill certa; recusada so com ordem pendente', () => {
  const s = { revisaoPedida: ['a.js'], revisoesFechadas: ['a.js'] };
  ordens.marcarDada(s, 'revisar');
  ordens.marcarDada(s, 'revisar'); // o commit negado de novo: a mesma ordem
  assert.deepStrictEqual(s.ordensPendentes, ['revisar']);
  assert.strictEqual(s.contadores.ordem_revisar_dada, 1);
  ordens.marcarCumprida(s, 'sworn:audit');
  assert.strictEqual(s.contadores.ordem_revisar_cumprida, undefined, 'outra skill cumpriu');
  // D1024: carregar a skill nao e revisar; quem cumpre e a ronda que fecha
  for (const nome of ['sworn:review', 'review', 'revisar']) ordens.marcarCumprida(s, nome);
  assert.strictEqual(s.contadores.ordem_revisar_cumprida, undefined, 'a skill carregada contou como revisao feita');
  ordens.cumprirRevisar(s);
  assert.strictEqual(s.contadores.ordem_revisar_cumprida, 1);
  assert.deepStrictEqual(s.ordensPendentes, []);
  ordens.cumprirRevisar(s);
  assert.strictEqual(s.contadores.ordem_revisar_cumprida, 1, 'cumpriu sem ordem pendente');
  ordens.marcarDada(s, 'revisar');
  assert.strictEqual(s.contadores.ordem_revisar_dada, 2, 'ordem nova depois de cumprida nao contou');
  ordens.marcarRecusada(s, 'revisar');
  assert.strictEqual(s.contadores.ordem_revisar_recusada, 1);
  assert.deepStrictEqual(s.ordensPendentes, []);
  ordens.marcarRecusada(s, 'revisar');
  assert.strictEqual(s.contadores.ordem_revisar_recusada, 1, 'recusou sem ordem pendente');
});

test('091 T6: o manual cumpre com skill de "padrao" no nome; as outras pelo nome, com ou sem o prefixo do plugin', () => {
  const s = { contadores: { fecho_sem_evidencia: 2 } };
  for (const t of ['manual', 'aprender', 'auditar', 'tela']) ordens.marcarDada(s, t);
  ordens.marcarCumprida(s, 'padrao-aaa');
  ordens.marcarCumprida(s, 'aprender');
  ordens.marcarCumprida(s, 'outro:design');
  ordens.marcarCumprida(s, 'sworn:auditar-x');
  ordens.marcarCumprida(s, 'audit-x');
  assert.deepStrictEqual(s.ordensPendentes.slice().sort(), ['auditar', 'tela']);
  assert.deepStrictEqual(s.contadores, { fecho_sem_evidencia: 2, ordem_manual_dada: 1, ordem_aprender_dada: 1,
    ordem_auditar_dada: 1, ordem_tela_dada: 1, ordem_manual_cumprida: 1,
    ordem_aprender_cumprida: 1 });
  ordens.marcarCumprida(s, 'sworn:audit');
  assert.deepStrictEqual(s.ordensPendentes, ['tela'], 'com o prefixo do plugin tambem cumpre');
});

test('091 T6: estado torto nao lanca; tipo desconhecido nao conta', () => {
  for (const s of [null, undefined, 'x', 3]) {
    assert.doesNotThrow(function () { ordens.marcarDada(s, 'revisar'); ordens.marcarCumprida(s, 'sworn:review'); });
  }
  const s = { contadores: 'x', ordensPendentes: 'y' };
  ordens.marcarDada(s, 'revisar');
  assert.deepStrictEqual(s.ordensPendentes, ['revisar']);
  assert.deepStrictEqual(s.contadores, { ordem_revisar_dada: 1 });
  ordens.marcarDada(s, 'inexistente');
  ordens.marcarCumprida(s, 42);
  assert.deepStrictEqual(s.contadores, { ordem_revisar_dada: 1 });
});

// A5-37 (D735): o "-" diz o que o sworn nao ve e o passo; o cabecalho diz de quem e a ordem.
const NOTA = [
  '  ("-": o sworn so ve a recusa no commit sem revisao; nas outras, a ordem que o Claude nao cumpriu foi ignorada ou',
  '  recusada na conversa. Ordem que se repete sem cumprir: o sworn segue cobrando; o dono decide se ela fica.)'
];

test('091 T6: as linhas da auditoria - diferenca contra a foto anterior, os nunca disparados e a nota do "-"', () => {
  const antes = { ordem_aprender_dada: 1, ordem_aprender_cumprida: 1 };
  const agora = { ordem_aprender_dada: 5, ordem_aprender_cumprida: 4, ordem_revisar_dada: 6, ordem_revisar_cumprida: 5,
    ordem_revisar_recusada: 1, ordem_manual_dada: 2, ordem_manual_cumprida: 2, fecho_sem_evidencia: 9 };
  assert.deepStrictEqual(ordens.linhasDasOrdens(antes, agora, 7), [
    '- ordens dos ultimos 7 dias que o sworn deu ao Claude (dadas / cumpridas / recusadas):',
    '  aprender 4/3/-; revisar antes do commit 6/5/1; manual 2/2/-',
    '  nunca disparadas: auditar, design da tela, revisar o plano, conferir a etapa com o plano, diagnosticar a sessao, esforco alto, reproduzir o defeito, teste vermelho primeiro, revisao completa, ' +
      'o pedido lido como 10x, ' +
      'rodar em paralelo, esforco baixo, projetos parecidos, referencia de topo, revisar os atalhos, handoff'
  ].concat(NOTA));
  // so o revisar mede a recusa: sem "-", sem a nota
  assert.deepStrictEqual(ordens.linhasDasOrdens({}, { ordem_revisar_dada: 1, ordem_revisar_recusada: 1 }, 1), [
    '- ordens do ultimo dia que o sworn deu ao Claude (dadas / cumpridas / recusadas):',
    '  revisar antes do commit 1/0/1',
    '  nunca disparadas: aprender, auditar, manual, design da tela, revisar o plano, conferir a etapa com o plano, diagnosticar a sessao, esforco alto, reproduzir o defeito, teste vermelho primeiro, revisao completa, ' +
      'o pedido lido como 10x, ' +
      'rodar em paralelo, esforco baixo, projetos parecidos, referencia de topo, revisar os atalhos, handoff'
  ]);
  // sem foto anterior (primeira auditoria): desde o comeco
  assert.strictEqual(ordens.linhasDasOrdens(null, agora, null)[0],
    '- ordens desde o comeco que o sworn deu ao Claude (dadas / cumpridas / recusadas):');
  // nada disparado na janela: silencio
  assert.deepStrictEqual(ordens.linhasDasOrdens(agora, agora, 7), []);
  assert.deepStrictEqual(ordens.linhasDasOrdens(null, {}, null), []);
  // contador menor que a foto (contadores.json recomecado): vale o atual inteiro
  assert.strictEqual(ordens.linhasDasOrdens({ ordem_aprender_dada: 9 }, { ordem_aprender_dada: 2 }, 7)[1], '  aprender 2/0/-');
  // a revogada vai ao lado das dadas; um a menos que a foto e arquivo recomecado, como qualquer total menor
  assert.strictEqual(ordens.linhasDasOrdens({ ordem_rapida_dada: 5 }, { ordem_rapida_dada: 7, ordem_rapida_revogada: 2 }, 7)[1],
    '  esforco baixo 2/0/- (2 revogadas)');
  assert.strictEqual(ordens.linhasDasOrdens({ ordem_rapida_dada: 5, ordem_rapida_revogada: 1 },
    { ordem_rapida_dada: 8, ordem_rapida_revogada: 2, ordem_rapida_cumprida: 1 }, 7)[1], '  esforco baixo 3/1/- (1 revogada)');
  // a ordem dada antes da foto e revogada depois dela aparece, mesmo sozinha na janela
  assert.strictEqual(ordens.linhasDasOrdens({ ordem_rapida_dada: 1 }, { ordem_rapida_dada: 1, ordem_rapida_revogada: 1 }, 7)[1],
    '  esforco baixo 0/0/- (1 revogada)');
  // o total lido do contadores.json traz a revogada
  const comRevogada = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-revogada-'));
  fs.mkdirSync(path.join(comRevogada, '.claude', 'sworn'), { recursive: true });
  fs.writeFileSync(path.join(comRevogada, '.claude', 'sworn', 'contadores.json'), JSON.stringify({ ordem_rapida_dada: 2, ordem_rapida_revogada: 1, ordem_rapida_outra: 9 }));
  assert.deepStrictEqual(ordens.totaisDasOrdens(comRevogada), { ordem_rapida_dada: 2, ordem_rapida_revogada: 1 });
  fs.rmSync(comRevogada, { recursive: true, force: true });
  assert.strictEqual(ordens.linhasDasOrdens({ ordem_aprender_dada: 5 }, { ordem_aprender_dada: 4 }, 7)[1], '  aprender 4/0/-');
  assert.strictEqual(ordens.deltaEntre({ uso_skill_review: 5 }, { uso_skill_review: 4 })('uso_skill_review'), 4);
  // valor torto conta zero
  assert.deepStrictEqual(ordens.linhasDasOrdens('x', { ordem_aprender_dada: 'muito' }, 7), []);
});

test('091 T6: totaisDasOrdens le so as chaves de ordem do contadores.json; ausente ou torto = {}', () => {
  const dir = temp('totais');
  try {
    assert.deepStrictEqual(ordens.totaisDasOrdens(dir), {});
    fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'contadores.json'),
      JSON.stringify({ ordem_aprender_dada: 3, ordem_x: 'a', fecho_sem_evidencia: 2, ordem_revisar_recusada: 1 }));
    assert.deepStrictEqual(ordens.totaisDasOrdens(dir), { ordem_aprender_dada: 3, ordem_revisar_recusada: 1 });
    fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'contadores.json'), '[1,2]');
    assert.deepStrictEqual(ordens.totaisDasOrdens(dir), {});
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

/** Roda `fn` com SWORN_PONTE no valor dado (undefined apaga), como o gancho que a ponte chama; devolve o ambiente. */
function comPonte(valor, fn) {
  const antes = process.env.SWORN_PONTE;
  try {
    if (valor === undefined) delete process.env.SWORN_PONTE; else process.env.SWORN_PONTE = valor;
    return fn();
  } finally {
    if (antes === undefined) delete process.env.SWORN_PONTE; else process.env.SWORN_PONTE = antes;
  }
}

// D1011: "a pasta do sworn" nao dizia onde ela fica, e o modelo varria o disco
test('ordens: o arquivo da pasta do sworn vai por extenso, e so o relativo quando o caminho nao e ASCII', () => {
  assert.strictEqual(ordens.naPastaDoSworn('skills/a/SKILL.md', path.join('C:', 'p', 'sworn')).replace(/^C:\/?/, ''),
    'p/sworn/skills/a/SKILL.md');
  assert.strictEqual(ordens.naPastaDoSworn('skills/a/SKILL.md', path.join('C:', 'Jos\u00e9', 'sworn')),
    'skills/a/SKILL.md na pasta do sworn');
});

test('ordens: pela ponte, o motivo do manual manda ler o SKILL.md inteiro, nao a ferramenta Skill', () => {
  // fora do Claude Code nao ha a ferramenta Skill: a ponte conta a leitura do SKILL.md como carregar (harness.js)
  const t = comPonte('1', () => ordens.motivoSemManual('src/auth/login.js'));
  assert.strictEqual(t.indexOf('ferramenta Skill'), -1, t);
  assert.ok(t.indexOf('leia inteiro o SKILL.md') !== -1, t);
  assert.ok(t.indexOf('.agents/skills/sworn-playbook/SKILL.md') !== -1, t);
  assert.ok(t.indexOf('ou ' + ordens.naPastaDoSworn('skills/playbook/SKILL.md')) !== -1, t);
  assert.ok(t.indexOf('"padrao" no nome') !== -1 && t.indexOf('"src/auth/login.js"') !== -1, t);
  assert.ok(/^[\x0a\x20-\x7e]*$/.test(t), t);
  assert.ok(t.endsWith('So o dono desliga neste projeto: "portaoManual": false em .claude/sworn/projeto.json.'), t);
  // so o "1" que a ponte poe vale; sem ele, o texto do Claude Code
  for (const v of ['0', '', undefined]) {
    const cc = comPonte(v, () => ordens.motivoSemManual('a.js'));
    assert.ok(cc.indexOf('carregue pela ferramenta Skill o sworn:playbook') !== -1, String(v));
  }
});

test('D1024: o "nunca neste projeto" vale pelo caminho real, com o nome por outro caminho', () => {
  const base = comum.pasta('recusa-real');
  const real = path.join(base, 'real');
  const atalho = path.join(base, 'atalho');
  fs.mkdirSync(real);
  fs.symlinkSync(real, atalho, 'junction');
  const env = { CLAUDE_CONFIG_DIR: path.join(base, 'cfg') };
  assert.strictEqual(ordens.recusarInit(atalho, env), true);
  assert.strictEqual(ordens.initRecusado(real, env), true, 'a recusa pelo atalho');
  // a lista gravada por versao antiga guarda o caminho como veio
  fs.writeFileSync(ordens.arquivoDaRecusa(env), JSON.stringify({ raizes: [atalho] }));
  assert.strictEqual(ordens.initRecusado(real, env), true, 'a lista antiga');
});

test('D1043: a ordem que so se conta nao leva a nota da recusa, e o "-" dela e explicado', () => {
  const linhas = ordens.linhasDasOrdens({}, { ordem_fundo_dada: 5 }, 7);
  assert.strictEqual(linhas[1], '  o pedido lido como 10x 5/-/-');
  const texto = linhas.join('\n');
  assert.doesNotMatch(texto, /segue cobrando/);
  assert.match(texto, /"-" nas cumpridas: .*so e contada/);
});
