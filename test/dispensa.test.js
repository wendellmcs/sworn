'use strict';
// D958 P1: a dispensa de portao com validade. `comandosLiberados` aceita, alem do texto, { padrao, ate, motivo }; a
// chave `dispensas` traz { portao, padrao, motivo, ate } para o portao destrutivo e o do commit. Vale ate o fim do dia
// do `ate` (a regra do desvio do design.json); vencida, o portao volta e a abertura avisa numa linha. Na chave `dispensas`
// o `ate` e obrigatorio (D958); no `comandosLiberados`, opcional: sem ele, como antes.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const projeto = require('../scripts/lib/projeto.js');
const comum = require('./lib/comum.js');

const VALIDO = {
  versaoConfig: 1,
  geradoEm: '2026-08-08',
  plataforma: { so: 'linux', shell: 'bash' },
  modeloDeAmeaca: 'interno',
  provaDePronto: 'npm test',
  quemDecide: 'Ana',
  fontesCanonicas: ['CLAUDE.md'],
  intocaveis: [],
  marchaPadrao: 'padrao',
  marchas: { aaa: [], padrao: ['src/**'], rapida: ['**/*.md'] },
  comandosBloqueados: [],
  comandosLiberados: [],
  travas: { fecho: true, escopo: true, destrutivo: true, outraFrente: true },
  limiares: {},
  agentes: { escada: [] }
};
function copia(mudancas) { return Object.assign(JSON.parse(JSON.stringify(VALIDO)), mudancas || {}); }

const HOJE = '2026-12-04';

test('D958 P1: padroesEmVigor - o texto vale sempre, o objeto ate o fim do dia do `ate`, cada dispensa no seu portao', () => {
  const p = {
    comandosLiberados: ['^a$', { padrao: '^b$', ate: HOJE }, { padrao: '^c$', ate: '2026-12-03' }, { padrao: '^d$' },
      { ate: HOJE }, 7, { padrao: '(', ate: HOJE }, { padrao: '^e$', ate: '2026-13-01' },
      // o padrao vazio ou so de espacos casaria qualquer comando: nunca entra
      '', '  ', { padrao: '', ate: HOJE }, { padrao: ' ', ate: HOJE }],
    dispensas: [
      { portao: 'destrutivo', padrao: '^f$', motivo: 'migracao', ate: HOJE },
      { portao: 'destrutivo', padrao: '^g$', motivo: 'migracao', ate: '2026-12-01' },
      { portao: 'commit', padrao: 'git commit', motivo: 'docs da semana', ate: HOJE },
      { portao: 'commit', padrao: '^h$', motivo: 'velha', ate: '2026-11-30' },
      { portao: 'fecho', padrao: '^i$', motivo: 'portao que nao se dispensa' },
      { portao: 'destrutivo', padrao: '^j$' },
      // sem `ate` na chave dispensas, ou com a chave do prazo escrita torta: nao vale (nunca vira dispensa sem prazo)
      { portao: 'destrutivo', padrao: '^k$', motivo: 'sem prazo' },
      { portao: 'destrutivo', padrao: '^l$', motivo: 'grafia torta', ata: '2999-12-31' },
      { portao: 'destrutivo', padrao: '', motivo: 'vazio', ate: HOJE }, { portao: 'commit', padrao: '  ', motivo: 'vazio', ate: HOJE }
    ]
  };
  // o padrao que nem compila fica de fora aqui tambem: o portao nunca libera com ele
  assert.deepStrictEqual(projeto.padroesEmVigor(p, 'destrutivo', HOJE), ['^a$', '^b$', '^d$', '^f$']);
  assert.deepStrictEqual(projeto.padroesEmVigor(p, 'commit', HOJE), ['git commit']);
  // no dia seguinte, os de hoje venceram
  assert.deepStrictEqual(projeto.padroesEmVigor(p, 'destrutivo', '2026-12-05'), ['^a$', '^d$']);
  assert.deepStrictEqual(projeto.padroesEmVigor(p, 'commit', '2026-12-05'), []);
  // o dia que nao e data vence toda dispensa com prazo: o portao falha fechado, nunca dispensa sem prazo
  for (const dia of [undefined, null, '', 'ontem']) {
    assert.deepStrictEqual(projeto.padroesEmVigor(p, 'destrutivo', dia), ['^a$', '^d$'], 'dia ' + JSON.stringify(dia));
    assert.deepStrictEqual(projeto.padroesEmVigor(p, 'commit', dia), [], 'dia ' + JSON.stringify(dia));
  }
  // sem projeto, sem listas ou com lista torta: nada em vigor, sem estourar
  assert.deepStrictEqual(projeto.padroesEmVigor(null, 'destrutivo', HOJE), []);
  assert.deepStrictEqual(projeto.padroesEmVigor({ comandosLiberados: {}, dispensas: 'x' }, 'destrutivo', HOJE), []);
});

test('D958 P1: dispensasVencidas e o aviso numa linha', () => {
  const p = {
    comandosLiberados: ['^a$', { padrao: '^c$', ate: '2026-12-03' }, { padrao: '^b$', ate: HOJE }],
    dispensas: [{ portao: 'commit', padrao: '^h$', motivo: 'velha', ate: '2026-11-30' },
      { portao: 'destrutivo', padrao: '^f$', motivo: 'migracao', ate: HOJE }]
  };
  const vencidas = projeto.dispensasVencidas(p, HOJE);
  assert.deepStrictEqual(vencidas, [
    { chave: 'comandosLiberados', posicao: 2, portao: 'destrutivo', padrao: '^c$', ate: '2026-12-03' },
    { chave: 'dispensas', posicao: 1, portao: 'commit', padrao: '^h$', ate: '2026-11-30' }
  ]);
  const aviso = projeto.avisoDeVencidas(vencidas);
  assert.strictEqual(aviso.indexOf('\n'), -1, 'o aviso e uma linha so: ' + aviso);
  assert.match(aviso, /^sworn: 2 dispensas de portao venceram em \.claude\/sworn\/projeto\.json/);
  // a chave e a posicao dizem onde mexer; o padrao do arquivo nao entra no texto do gancho (D64/R5)
  assert.ok(aviso.indexOf('comandosLiberados item 2 (destrutivo, ate 2026-12-03)') !== -1, aviso);
  assert.ok(aviso.indexOf('dispensas item 1 (commit, ate 2026-11-30)') !== -1, aviso);
  assert.strictEqual(aviso.indexOf('^c$'), -1, 'o padrao do arquivo foi copiado para o aviso: ' + aviso);
  assert.match(aviso, /\. O portao voltou; so o dono renova o "ate" ou tira os itens\.$/);
  assert.match(projeto.avisoDeVencidas(vencidas.slice(0, 1)), /^sworn: 1 dispensa de portao venceu /);
  assert.strictEqual(projeto.avisoDeVencidas([]), '');
  assert.deepStrictEqual(projeto.dispensasVencidas(null, HOJE), []);
});

test('D958 P1: validar - o objeto do comandosLiberados e a chave dispensas, bem formados; vencida nao e erro', () => {
  const ok = copia({
    comandosLiberados: ['^a$', { padrao: '^b$', ate: '2026-01-01', motivo: 'velha mas bem formada' }, { padrao: '^d$' }],
    dispensas: [{ portao: 'commit', padrao: 'git commit', motivo: 'docs', ate: '2026-12-31' },
      { portao: 'destrutivo', padrao: '^rm -rf build$', motivo: 'limpeza', ate: '2026-01-01' }]
  });
  assert.deepStrictEqual(projeto.validar(ok).erros, []);
  const erros = (m) => projeto.validar(copia(m)).erros;
  assert.ok(erros({ comandosLiberados: 'x' }).some((e) => /^comandosLiberados tem de ser lista de texto ou \{ padrao, ate, motivo \}$/.test(e)));
  assert.ok(erros({ comandosLiberados: [' '] }).some((e) => /comandosLiberados: item 1 tem de ser texto nao vazio/.test(e)));
  // a chave que nao existe e erro: a grafia torta do `ate` nao vira dispensa sem prazo
  assert.ok(erros({ comandosLiberados: [{ padrao: '^a$', ata: '2026-12-31' }] })
    .some((e) => /comandosLiberados: item 1 tem chave que nao existe: ata/.test(e)));
  assert.ok(erros({ dispensas: [{ portao: 'commit', padrao: '^a$', motivo: 'x', ate: '2026-12-31', ata: 'y' }] })
    .some((e) => /dispensas: item 1 tem chave que nao existe: ata/.test(e)));
  // na chave dispensas, o `ate` e obrigatorio
  assert.ok(erros({ dispensas: [{ portao: 'commit', padrao: '^a$', motivo: 'x' }] })
    .some((e) => /dispensas: item 1 "ate" tem de ser uma data AAAA-MM-DD que existe/.test(e)));
  // o item que nao e objeto diz a forma inteira, nao so o "padrao"
  assert.ok(erros({ dispensas: ['git push'] }).some((e) => e === 'dispensas: item 1 tem de ser { portao, padrao, motivo, ate }'));
  assert.ok(erros({ comandosLiberados: [{ ate: '2026-12-31' }] }).some((e) => /comandosLiberados: item 1 .*padrao/.test(e)));
  assert.ok(erros({ comandosLiberados: [{ padrao: '^a$', ate: '31/12/2026' }] }).some((e) => /comandosLiberados: item 1 .*ate/.test(e)));
  assert.ok(erros({ comandosLiberados: [{ padrao: '(' }] }).some((e) => /comandosLiberados: regex invalida "\("/.test(e)));
  assert.ok(erros({ comandosLiberados: [7] }).some((e) => /comandosLiberados: item 1/.test(e)));
  assert.ok(erros({ dispensas: {} }).some((e) => /^dispensas tem de ser lista/.test(e)));
  assert.ok(erros({ dispensas: [{ portao: 'fecho', padrao: '^a$', motivo: 'x' }] }).some((e) => /dispensas: item 1 .*portao/.test(e)));
  assert.ok(erros({ dispensas: [{ portao: 'commit', padrao: '^a$' }] }).some((e) => /dispensas: item 1 .*motivo/.test(e)));
  assert.ok(erros({ dispensas: [{ portao: 'commit', padrao: '', motivo: 'x' }] }).some((e) => /dispensas: item 1 .*padrao/.test(e)));
  assert.ok(erros({ dispensas: [{ portao: 'commit', padrao: '[', motivo: 'x' }] }).some((e) => /dispensas: item 1 .*regex/.test(e)));
  assert.ok(erros({ dispensas: [{ portao: 'commit', padrao: '^a$', motivo: 'x', ate: '2026-02-30' }] })
    .some((e) => /dispensas: item 1 .*ate/.test(e)));
  // as conferencias do bloqueado contra o liberado leem o padrao do objeto tambem
  assert.ok(erros({ comandosBloqueados: ['npm publish'], comandosLiberados: [{ padrao: 'npm publish' }] })
    .some((e) => /esta em comandosBloqueados E em comandosLiberados/.test(e)));
  assert.ok(erros({ comandosBloqueados: ['npm publish'], comandosLiberados: [{ padrao: 'npm publis' }] })
    .some((e) => /neutraliza o comandosBloqueados/.test(e)));
  // a dispensa do destrutivo tambem escapa antes do bloqueio: o conflito sai com o nome dela; a do commit, nao
  const disp = (portao, padrao) => ({ comandosBloqueados: ['npm publish'],
    dispensas: [{ portao: portao, padrao: padrao, motivo: 'x', ate: '2026-12-31' }] });
  assert.ok(erros(disp('destrutivo', 'npm publish')).some((e) => /esta em comandosBloqueados E em dispensas$/.test(e)));
  assert.ok(erros(disp('destrutivo', 'npm publis')).some((e) => /^dispensas: "npm publis" neutraliza o comandosBloqueados/.test(e)));
  assert.deepStrictEqual(erros(disp('commit', 'npm publish')), []);
});

test('D958 P1: o aviso de tipo aceita o objeto bem formado e avisa o item torto das duas listas', () => {
  const avisos = (m) => projeto.avisosDeTipo(m);
  assert.deepStrictEqual(avisos({ comandosLiberados: ['^a$', { padrao: '^b$', ate: '2026-12-31', motivo: 'x' }],
    dispensas: [{ portao: 'commit', padrao: '^c$', motivo: 'x', ate: '2026-12-31' }] }), []);
  assert.deepStrictEqual(avisos({ comandosLiberados: [{ padrao: '^b$', ata: '2026-12-31' }] }),
    ['comandosLiberados tem item fora da forma, que o portao ignora (rode scripts/validar.js para ver qual e o que falta)']);
  assert.deepStrictEqual(avisos({ comandosLiberados: [42] }), ['comandosLiberados tem item que nao e texto nem { padrao, ate, motivo } (rode scripts/validar.js para ver qual)']);
  assert.deepStrictEqual(avisos({ dispensas: [{ portao: 'commit', padrao: '^c$', motivo: 'x' }] }),
    ['dispensas tem item fora da forma, que o portao ignora (rode scripts/validar.js para ver qual e o que falta)']);
  assert.deepStrictEqual(avisos({ dispensas: 'x' }), ['dispensas tem de ser lista']);
});

function portaoDestrutivo(comando, projetoJson) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-dispensa-cwd-'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-dispensa-tmp-'));
  try {
    fs.mkdirSync(path.join(cwd, '.claude', 'sworn'), { recursive: true });
    fs.writeFileSync(path.join(cwd, '.claude', 'sworn', 'projeto.json'), JSON.stringify(projetoJson));
    const r = comum.ganchoCapturado('scripts/portao-destrutivo.js',
      { session_id: 's-d958', cwd: cwd, tool_name: 'Bash', tool_input: { command: comando } },
      { env: Object.assign({}, process.env, { SWORN_TMP: tmp }) });
    // o portao que cai tambem libera (fail-open do io.js): o null so prova a dispensa com o stderr limpo
    assert.doesNotMatch(r.stderr, comum.FALHOU_E_LIBEROU);
    return r.saida;
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
const negado = (r) => !!(r && r.hookSpecificOutput && r.hookSpecificOutput.permissionDecision === 'deny');

test('D958 P1: no portao destrutivo, a dispensa vencida volta a barrar; a do prazo e a sem data liberam', () => {
  const rm = 'rm -rf ./build';
  const padrao = '^rm -rf \\./build$';
  assert.ok(negado(portaoDestrutivo(rm, {})), 'sem dispensa, o rm -rf tinha de ser barrado');
  assert.ok(negado(portaoDestrutivo(rm, { comandosLiberados: [{ padrao: padrao, ate: '2000-01-01' }] })),
    'o comandosLiberados vencido ainda liberou');
  assert.ok(negado(portaoDestrutivo(rm, { dispensas: [{ portao: 'destrutivo', padrao: padrao, motivo: 'x', ate: '2000-01-01' }] })),
    'a dispensa vencida ainda liberou');
  assert.ok(negado(portaoDestrutivo(rm, { dispensas: [{ portao: 'commit', padrao: padrao, motivo: 'x', ate: '2999-12-31' }] })),
    'a dispensa de outro portao liberou o destrutivo');
  assert.strictEqual(portaoDestrutivo(rm, { comandosLiberados: [{ padrao: padrao, ate: '2999-12-31' }] }), null);
  assert.strictEqual(portaoDestrutivo(rm, { comandosLiberados: [{ padrao: padrao }] }), null);
  assert.strictEqual(portaoDestrutivo(rm, { comandosLiberados: [padrao] }), null, 'o texto de hoje segue liberando');
  assert.strictEqual(portaoDestrutivo(rm, { dispensas: [{ portao: 'destrutivo', padrao: padrao, motivo: 'x', ate: '2999-12-31' }] }), null);
});

// O repo com trabalho pendente: src/grande.js muda e o marcar-trabalho o registra; e esse trabalho sem revisao que faz
// o portao do commit barrar, e a dispensa se mede contra ele.
function comRepo(projetoJson, fn) {
  const dir = comum.repo(fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-dispensa-repo-')), {
    '.claude/sworn/projeto.json': JSON.stringify(projetoJson),
    'src/grande.js': Array.from({ length: 60 }, (_, i) => 'a' + i).join('\n') + '\n'
  });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-dispensa-ctmp-'));
  const gancho = (script, entrada) => comum.ganchoComoProcesso(path.join('scripts', script),
    Object.assign({ session_id: 'd958', cwd: dir }, entrada), { cwd: dir, env: comum.ambiente({ SWORN_TMP: tmp }) });
  try {
    fs.writeFileSync(path.join(dir, 'src', 'grande.js'), 'mudou\n');
    gancho('marcar-trabalho.js', { hook_event_name: 'PostToolUse', tool_name: 'Write',
      tool_input: { file_path: path.join(dir, 'src', 'grande.js') } });
    fn(function (comando) {
      const r = gancho('portao-commit.js', { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: comando } });
      // o portao que cai libera sem stdout: o "nao negou" so vale com a saida 0 e o stderr limpo
      assert.strictEqual(r.status, 0, r.stderr);
      assert.doesNotMatch(r.stderr || '', comum.FALHOU_E_LIBEROU);
      return r.stdout.trim() ? JSON.parse(r.stdout) : null;
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

test('D958 P1: no portao do commit, a dispensa no prazo deixa passar sem revisao; vencida, volta a barrar', () => {
  comRepo({}, (commitar) => assert.ok(negado(commitar('git commit -m x')), 'sem dispensa, o commit sem revisao tinha de parar'));
  comRepo({ dispensas: [{ portao: 'commit', padrao: '^git commit', motivo: 'x', ate: '2999-12-31' }] },
    (commitar) => assert.ok(!negado(commitar('git commit -m x')), 'a dispensa no prazo nao liberou'));
  comRepo({ dispensas: [{ portao: 'commit', padrao: '^git commit', motivo: 'x', ate: '2000-01-01' }] },
    (commitar) => assert.ok(negado(commitar('git commit -m x')), 'a dispensa vencida ainda liberou'));
  comRepo({ dispensas: [{ portao: 'destrutivo', padrao: '^git commit', motivo: 'x', ate: '2999-12-31' }] },
    (commitar) => assert.ok(negado(commitar('git commit -m x')), 'a dispensa do destrutivo liberou o commit'));
  comRepo({ comandosLiberados: ['^git commit'] },
    (commitar) => assert.ok(negado(commitar('git commit -m x')), 'o comandosLiberados nao dispensa a revisao do commit'));
});

test('D958 P1: a abertura avisa numa linha a dispensa vencida, e cala sem ela', () => {
  const abrir = (projetoJson) => {
    const dir = comum.repo(comum.temporaria('sworn-dispensa-abre-'), { '.claude/sworn/projeto.json': JSON.stringify(projetoJson) });
    const fora = comum.temporaria('sworn-dispensa-abre-fora-');
    try {
      const r = comum.rodar('scripts/abertura.js', [], { cwd: dir,
        entrada: { session_id: 'd958-abre', cwd: dir, source: 'startup' }, env: { SWORN_TMP: path.join(fora, 'sessoes') } });
      assert.strictEqual(r.status, 0, r.stderr);
      return r.stdout;
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
      fs.rmSync(fora, { recursive: true, force: true });
    }
  };
  const com = abrir({ versaoConfig: 1, comandosLiberados: [{ padrao: '^rm -rf build$', ate: '2000-01-01' }] });
  assert.match(com, /\nsworn: 1 dispensa de portao venceu em \.claude\/sworn\/projeto\.json: comandosLiberados item 1 \(destrutivo, ate 2000-01-01\)/, com);
  const sem = abrir({ versaoConfig: 1, comandosLiberados: [{ padrao: '^rm -rf build$', ate: '2999-12-31' }] });
  assert.strictEqual(sem.indexOf('dispensa de portao'), -1, sem);
});
