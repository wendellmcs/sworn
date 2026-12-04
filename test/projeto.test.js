'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const projeto = require('../scripts/lib/projeto.js');

const VALIDO = {
  versaoConfig: 1,
  geradoEm: '2026-08-08',
  plataforma: { so: 'win32', shell: 'powershell' },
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

function copia(mudancas) {
  return Object.assign(JSON.parse(JSON.stringify(VALIDO)), mudancas || {});
}

// F1c (D828): `provaDeCoerencia` e opcional; quando vem, e texto nao vazio (o comando do grupo de coerencia), no
// validar (erro) e na leitura do portao (aviso).
test('F1c: provaDeCoerencia opcional, texto nao vazio', () => {
  const MSG = 'provaDeCoerencia tem de ser texto nao vazio (o comando do grupo de coerencia)';
  assert.strictEqual(projeto.validar(copia({ provaDeCoerencia: 'node --test test/plataforma.test.js' })).ok, true);
  assert.strictEqual(projeto.validar(copia()).ok, true, 'sem a chave');
  assert.strictEqual(projeto.avisosDeTipo({}).indexOf(MSG), -1, 'sem a chave, sem aviso');
  for (const ruim of ['', '   ', '\t\n', 0, false, 1, null, ['node --test'], {}]) {
    assert.ok(projeto.validar(copia({ provaDeCoerencia: ruim })).erros.indexOf(MSG) !== -1, JSON.stringify(ruim));
    assert.ok(projeto.avisosDeTipo({ provaDeCoerencia: ruim }).indexOf(MSG) !== -1, 'aviso: ' + JSON.stringify(ruim));
  }
  assert.strictEqual(projeto.avisosDeTipo({ provaDeCoerencia: 'node --test x' }).indexOf(MSG), -1);
});

// D732 (fila D687): `fontesDeConsulta` e opcional; quando vem, e lista de texto, e cada item e uma das fontesCanonicas
// (o que nao e canonico nao sai do peso por ela: item fora ficaria inerte calado, como o intocavel da D104).
test('D732: fontesDeConsulta opcional, lista de texto, so com fonte canonica', () => {
  assert.strictEqual(projeto.validar(copia({ fontesDeConsulta: ['CLAUDE.md'] })).ok, true);
  assert.strictEqual(projeto.validar(copia({ fontesDeConsulta: ['./CLAUDE.md'] })).ok, true);
  for (const ruim of [{}, 'CLAUDE.md', [1], ['']]) {
    const r = projeto.validar(copia({ fontesDeConsulta: ruim }));
    assert.ok(r.erros.indexOf('fontesDeConsulta tem de ser lista de texto') !== -1, JSON.stringify(ruim) + ': ' + r.erros);
  }
  const fora = projeto.validar(copia({ fontesDeConsulta: ['docs/decisoes.md'] }));
  // A6-95 (D735): o efeito em palavras, sem "sai do peso".
  assert.deepStrictEqual(fora.erros, ['fontesDeConsulta: "docs/decisoes.md" nao esta em fontesCanonicas, e so fonte ' +
    'canonica pode ficar fora da conta do limite de instrucoes do /sworn:audit; corrija o caminho ou declare-a ' +
    'canonica']);
  assert.ok(projeto.CHAVES_OPCIONAIS.indexOf('fontesDeConsulta') !== -1, 'o re-init ignoraria a chave');
  // A6-83 (pedido 12): com a fontesCanonicas reprovada, o erro dela basta; sem um erro a mais por item de consulta,
  // com um item e com dois.
  for (const canonicas of ['README.md', ['README.md', 5]]) {
    for (const consulta of [['docs/a.md'], ['docs/a.md', 'docs/b.md']]) {
      const r = projeto.validar(copia({ fontesCanonicas: canonicas, fontesDeConsulta: consulta }));
      assert.deepStrictEqual(r.erros, ['fontesCanonicas tem de ser lista de texto'],
        JSON.stringify([canonicas, consulta]));
    }
  }
});

test('projeto: config valida passa', () => {
  const r = projeto.validar(VALIDO);
  assert.strictEqual(r.ok, true, r.erros.join(' | '));
});

test('projeto: falta de chave obrigatoria e erro nomeado', () => {
  const semAmeaca = Object.assign({}, VALIDO);
  delete semAmeaca.modeloDeAmeaca;
  const r = projeto.validar(semAmeaca);
  assert.strictEqual(r.ok, false);
  assert.ok(r.erros.some((e) => e.includes('modeloDeAmeaca')));
});

test('projeto: modeloDeAmeaca so aceita interno ou publico (C10)', () => {
  const ruim = Object.assign({}, VALIDO, { modeloDeAmeaca: 'talvez' });
  assert.strictEqual(projeto.validar(ruim).ok, false);
});

test('projeto: marchaPadrao so aceita rapida, padrao ou aaa', () => {
  const ruim = Object.assign({}, VALIDO, { marchaPadrao: 'turbo' });
  assert.strictEqual(projeto.validar(ruim).ok, false);
});

test('projeto: padrao de caminho invalido e recusado antes de virar portao', () => {
  const ruim = JSON.parse(JSON.stringify(VALIDO));
  ruim.marchas.padrao = [123];
  const r = projeto.validar(ruim);
  assert.strictEqual(r.ok, false);
  assert.ok(r.erros.some((e) => e.includes('marchas.padrao')));
});

test('projeto: comandosBloqueados com regex quebrada e recusado', () => {
  const ruim = Object.assign({}, VALIDO, { comandosBloqueados: ['[nao fecha'] });
  const r = projeto.validar(ruim);
  assert.strictEqual(r.ok, false);
  assert.ok(r.erros.some((e) => e.includes('comandosBloqueados')));
});

test('projeto: montar preenche a partir da varredura e das respostas', () => {
  const inferido = {
    linguagem: 'node', gerenciador: 'npm', provaDePronto: 'npm test',
    plataforma: { so: 'win32', shell: 'powershell' },
    candidatosCanonicos: ['CLAUDE.md'], temGit: true, modificados: [], temDesignSystem: false
  };
  const respostas = {
    modeloDeAmeaca: 'interno',
    fontesCanonicas: ['CLAUDE.md'],
    provaDePronto: 'npm test',
    intocaveis: ['segredos/**'],
    quemDecide: 'Ana',
    marchas: { aaa: ['**/auth/**'], padrao: ['src/**'], rapida: ['**/*.md'] }
  };
  const p = projeto.montar(inferido, respostas);
  assert.strictEqual(projeto.validar(p).ok, true, projeto.validar(p).erros.join(' | '));
  assert.strictEqual(p.plataforma.shell, 'powershell');
  assert.deepStrictEqual(p.intocaveis, ['segredos/**']);
});

test('projeto: montar liga as quatro travas por padrao', () => {
  const p = projeto.montar({ plataforma: { so: 'linux', shell: 'bash' } }, {
    modeloDeAmeaca: 'publico', fontesCanonicas: [], provaDePronto: 'make test',
    intocaveis: [], quemDecide: 'time', marchas: { aaa: [], padrao: [], rapida: [] }
  });
  assert.deepStrictEqual(p.travas, { fecho: true, escopo: true, destrutivo: true, outraFrente: true });
});

// ---------------------------------------------------------------------------
// Daqui para baixo: o que fecha os dez achados e os oito buracos de teste (D99).
// ---------------------------------------------------------------------------

// A linha que rejeita entrada nao-objeto nunca foi exercitada por teste nenhum.
test('projeto: entrada que nao e objeto e recusada com o erro certo', () => {
  for (const ruim of [null, undefined, 42, 'texto', '', true, false, NaN]) {
    const r = projeto.validar(ruim);
    assert.strictEqual(r.ok, false, JSON.stringify(ruim) + ' devia ser recusado');
    assert.deepStrictEqual(r.erros, ['projeto.json nao e um objeto'],
      'erro errado para ' + JSON.stringify(ruim) + ': ' + r.erros.join(' | '));
  }
  // array NAO cai nessa linha: cai no laco de chaves, e isso e proposital
  const arr = projeto.validar([]);
  assert.strictEqual(arr.ok, false);
  assert.ok(arr.erros.some((e) => e === 'falta a chave versaoConfig'), arr.erros.join(' | '));
});

// A checagem de versaoConfig podia ser apagada INTEIRA sem matar teste nenhum.
test('projeto: versaoConfig diferente de 1 e recusado com erro nomeado', () => {
  for (const ruim of ['1', 0, 2, null, undefined]) {
    const r = projeto.validar(copia({ versaoConfig: ruim }));
    assert.strictEqual(r.ok, false, 'versaoConfig=' + JSON.stringify(ruim) + ' devia ser recusado');
    assert.ok(r.erros.some((e) => e === 'versaoConfig tem de ser 1'),
      'faltou o erro de versaoConfig para ' + JSON.stringify(ruim) + ': ' + r.erros.join(' | '));
  }
});

// O laco de chave-faltando podia ser apagado INTEIRO: o teste que parecia cobri-lo
// passava por acidente, porque a mensagem de AMEACAS contem a palavra "modeloDeAmeaca".
// A conferencia de CHAVES e por SUPERCONJUNTO: tarefas seguintes acrescentam chaves.
test('projeto: cada chave obrigatoria ausente vira o erro "falta a chave X"', () => {
  for (const chave of projeto.CHAVES) {
    const semEla = copia();
    delete semEla[chave];
    const r = projeto.validar(semEla);
    assert.strictEqual(r.ok, false, 'sem ' + chave + ' devia ser recusado');
    assert.ok(r.erros.some((e) => e === 'falta a chave ' + chave),
      'faltou "falta a chave ' + chave + '" em: ' + r.erros.join(' | '));
  }
  for (const obrigatoria of ['versaoConfig', 'geradoEm', 'plataforma', 'modeloDeAmeaca',
    'provaDePronto', 'quemDecide', 'fontesCanonicas', 'intocaveis', 'marchaPadrao',
    'marchas', 'comandosBloqueados', 'comandosLiberados', 'travas']) {
    assert.ok(projeto.CHAVES.indexOf(obrigatoria) !== -1, 'CHAVES perdeu ' + obrigatoria);
  }
});

test('projeto: plataforma quebrada e recusada, com a mensagem nomeada', () => {
  for (const p of [undefined, null, 'win32', 42, {}, { so: 'win32' }, { shell: 'powershell' },
                   { so: '', shell: 'powershell' }, { so: 'win32', shell: '   ' },
                   { so: 42, shell: 'powershell' }, { so: 'win32', shell: false }]) {
    const r = projeto.validar(copia({ plataforma: p }));
    assert.strictEqual(r.ok, false, 'plataforma=' + JSON.stringify(p) + ' devia ser recusada');
    assert.ok(r.erros.some((e) => e === 'plataforma precisa de so e shell, os dois texto nao vazio'),
      'mensagem errada para ' + JSON.stringify(p) + ': ' + r.erros.join(' | '));
  }
  assert.strictEqual(projeto.validar(copia({ plataforma: { so: 'linux', shell: 'bash' } })).ok, true);
});

// validar() ESTOURAVA em vez de reprovar: `for..of` sobre {} ou numero.
test('projeto: campo-lista com tipo errado e RECUSADO, nunca estoura', () => {
  for (const lista of ['comandosBloqueados', 'comandosLiberados', 'intocaveis', 'fontesCanonicas']) {
    for (const ruim of [{}, { a: 1 }, 123, true, 'texto', [1], [''], ['   '], [null]]) {
      let r;
      assert.doesNotThrow(() => { r = projeto.validar(copia({ [lista]: ruim })); },
        lista + ' = ' + JSON.stringify(ruim) + ' fez validar() estourar');
      assert.strictEqual(r.ok, false, lista + ' = ' + JSON.stringify(ruim) + ' devia ser recusado');
      assert.ok(r.erros.some((e) => e.includes(lista)), 'o erro nao nomeia ' + lista);
    }
  }
});

// O conserto acima nao pode recriar estouro em outro lugar: RegExp.test COAGE, e
// Object.create(null) nao tem toString. So valores que sobrevivem a JSON.parse.
test('projeto: validar nao estoura com valor hostil que sobrevive a JSON.parse', () => {
  for (const chave of projeto.CHAVES) {
    for (const h of [Object.create(null), { toString: null }, { valueOf: null }, []]) {
      const alvo = copia();
      alvo[chave] = h;
      assert.doesNotThrow(() => { projeto.validar(alvo); },
        chave + ' com valor hostil fez validar() estourar');
    }
  }
});

test('projeto: travas so passa com as quatro chaves booleanas (sem perfil; com ele, ver H3)', () => {
  for (const ruim of [null, undefined, {}, [], 'sim', 1, true,
                      { fecho: true, escopo: true, destrutivo: true },
                      { fecho: true, escopo: true, destrutivo: true, outraFrente: 'sim' }]) {
    const r = projeto.validar(copia({ travas: ruim }));
    assert.strictEqual(r.ok, false, 'travas=' + JSON.stringify(ruim) + ' devia ser recusado');
  }
  const arr = projeto.validar(copia({ travas: [] }));
  assert.ok(arr.erros.some((e) => e === 'travas tem de ser objeto com as quatro chaves'),
    arr.erros.join(' | '));
  // desligar uma trava DE PROPOSITO e valido: e escolha declarada, nao acidente
  assert.strictEqual(projeto.validar(copia({
    travas: { fecho: true, escopo: false, destrutivo: true, outraFrente: true } })).ok, true);
});

test('projeto: marchas nao-objeto cai na mensagem de tipo', () => {
  for (const ruim of [null, 'src/**', 42, false]) {
    const r = projeto.validar(copia({ marchas: ruim }));
    assert.strictEqual(r.ok, false, 'marchas=' + JSON.stringify(ruim) + ' devia ser recusado');
    assert.ok(r.erros.some((e) => e === 'marchas tem de ser objeto'),
      'mensagem errada para ' + JSON.stringify(ruim) + ': ' + r.erros.join(' | '));
  }
});

// Tres campos declarados obrigatorios que validar() nunca olhava.
test('projeto: quemDecide, geradoEm e provaDePronto sao conferidos de verdade', () => {
  for (const ruim of ['', '   ', null, 42, {}, []]) {
    assert.strictEqual(projeto.validar(copia({ quemDecide: ruim })).ok, false,
      'quemDecide=' + JSON.stringify(ruim) + ' devia ser recusado');
  }
  // formato errado, data que nao existe, e lixo com sufixo
  for (const ruim of [99999, '2026-8-8', '08-08-2026', '', null, 'ontem',
                      '2026-13-45', '0000-00-00', '9999-99-99', '2026-02-30', '2026-08-08x']) {
    assert.strictEqual(projeto.validar(copia({ geradoEm: ruim })).ok, false,
      'geradoEm=' + JSON.stringify(ruim) + ' devia ser recusado');
  }
  assert.strictEqual(projeto.validar(copia({ geradoEm: '2024-02-29' })).ok, true, 'bissexto e valido');
  for (const ruim of [12345, '', '   ', {}, []]) {
    assert.strictEqual(projeto.validar(copia({ provaDePronto: ruim })).ok, false,
      'provaDePronto=' + JSON.stringify(ruim) + ' devia ser recusado');
  }
  // null e resposta legitima: a varredura pode nao ter achado prova de pronto
  assert.strictEqual(projeto.validar(copia({ provaDePronto: null })).ok, true);
});

// O objeto tem de sobreviver a GRAVACAO, nao so a chamada direta: `undefined` some
// no JSON.stringify e a chave desaparece do disco.
test('projeto: o que montar() devolve continua valido depois de gravar e reler', () => {
  const semResposta = projeto.montar({ plataforma: { so: 'win32', shell: 'powershell' } }, {});
  const antes = projeto.validar(semResposta);
  const depois = projeto.validar(JSON.parse(JSON.stringify(semResposta)));
  assert.strictEqual(antes.ok, depois.ok,
    'validar mudou de resposta depois da gravacao: antes=' + antes.ok + ' depois=' + depois.ok);
  assert.deepStrictEqual(antes.erros, depois.erros, 'os erros mudaram depois da gravacao');
  const cheio = projeto.montar(
    { plataforma: { so: 'win32', shell: 'powershell' }, provaDePronto: 'npm test' },
    { modeloDeAmeaca: 'interno', quemDecide: 'Ana', fontesCanonicas: ['CLAUDE.md'],
      intocaveis: ['segredos/**'], marchas: { aaa: [], padrao: ['src/**'], rapida: ['**/*.md'] } });
  assert.strictEqual(projeto.validar(cheio).ok, true, projeto.validar(cheio).erros.join(' | '));
  const relido = JSON.parse(JSON.stringify(cheio));
  assert.strictEqual(projeto.validar(relido).ok, true);
  for (const chave of projeto.CHAVES) {
    assert.ok(chave in relido, 'a chave ' + chave + ' nao sobreviveu ao JSON.stringify');
  }
});

// montar() descartava a resposta do dono sobre travas, calado.
test('projeto: montar respeita a trava que o dono desligou, e ignora resposta nao-booleana', () => {
  const desligou = projeto.montar({}, { travas: { destrutivo: false } });
  assert.strictEqual(desligou.travas.destrutivo, false, 'religou calado a trava que o dono desligou');
  assert.strictEqual(desligou.travas.fecho, true, 'trava nao respondida tem de ficar ligada');
  const lixo = projeto.montar({}, { travas: { destrutivo: 'nao', escopo: 0, fecho: null } });
  assert.deepStrictEqual(lixo.travas, { fecho: true, escopo: true, destrutivo: true, outraFrente: true },
    'resposta que nao e booleana tem de cair no default ligado');
});

// montar() jogava fora candidatosCanonicos - e o primeiro conserto disso recriava o
// mesmo defeito espelhado, descartando a resposta "nenhuma" do dono.
test('projeto: montar aproveita o inferido so quando a entrevista nao respondeu', () => {
  assert.deepStrictEqual(
    projeto.montar({ candidatosCanonicos: ['AGENTS.md', 'CLAUDE.md'] }, {}).fontesCanonicas,
    ['AGENTS.md', 'CLAUDE.md'], 'ignorou o que a varredura achou');
  assert.deepStrictEqual(
    projeto.montar({ candidatosCanonicos: ['AGENTS.md'] }, { fontesCanonicas: ['LEIAME.md'] }).fontesCanonicas,
    ['LEIAME.md'], 'a resposta da entrevista tem de vencer a varredura');
  assert.deepStrictEqual(
    projeto.montar({ candidatosCanonicos: ['AGENTS.md'] }, { fontesCanonicas: null }).fontesCanonicas,
    [], 'o dono respondeu "nenhuma" e recebeu o palpite da varredura');
  assert.deepStrictEqual(projeto.montar({}, {}).fontesCanonicas, []);
  // a mesma regra vale para provaDePronto, que tem a forma identica
  assert.strictEqual(projeto.montar({ provaDePronto: 'npm test' }, {}).provaDePronto, 'npm test');
  assert.strictEqual(projeto.montar({ provaDePronto: 'npm test' }, { provaDePronto: null }).provaDePronto,
    null, 'o dono respondeu "nao tenho" e recebeu o palpite da varredura');
  // Enter num prompt devolve "": isso e "nao respondi", nao "nenhuma"
  assert.strictEqual(projeto.montar({ provaDePronto: 'npm test' }, { provaDePronto: '' }).provaDePronto,
    'npm test', 'texto vazio foi tratado como resposta em vez de silencio');
  assert.strictEqual(projeto.montar({ provaDePronto: 'npm test' }, { provaDePronto: '   ' }).provaDePronto,
    'npm test');
});

test('projeto: montar preenche os defaults e a data no formato certo', () => {
  const p = projeto.montar({}, {});
  assert.match(p.geradoEm, /^\d{4}-\d{2}-\d{2}$/, 'geradoEm fora do formato AAAA-MM-DD');
  assert.strictEqual(p.versaoConfig, 1);
  assert.strictEqual(p.marchaPadrao, 'padrao');
  assert.strictEqual(p.provaDePronto, null);
  assert.strictEqual(p.modeloDeAmeaca, null);
  assert.strictEqual(p.quemDecide, null);
  assert.deepStrictEqual(p.intocaveis, []);
  assert.deepStrictEqual(p.comandosBloqueados, []);
  assert.deepStrictEqual(p.comandosLiberados, []);
  assert.deepStrictEqual(p.marchas, { aaa: [], padrao: [], rapida: [] });
  assert.strictEqual(p.plataforma.so, process.platform);
  assert.strictEqual(p.plataforma.shell, process.platform === 'win32' ? 'powershell' : 'bash');
  assert.deepStrictEqual(projeto.montar({ plataforma: { so: 'linux', shell: 'bash' } }, {}).plataforma,
    { so: 'linux', shell: 'bash' });
});

// O portao testa o escape ANTES de classificar: o liberado venceria sempre.
test('projeto: o mesmo padrao nos dois lados e recusado, porque o liberado venceria', () => {
  const r = projeto.validar(copia({ comandosBloqueados: ['npm publish'], comandosLiberados: ['npm publish'] }));
  assert.strictEqual(r.ok, false);
  assert.ok(r.erros.some((e) => e.includes('npm publish') && e.includes('comandosLiberados')),
    'o erro nao nomeia o padrao e as duas listas: ' + r.erros.join(' | '));
  assert.strictEqual(projeto.validar(copia({
    comandosBloqueados: ['npm publish'], comandosLiberados: ['npm test'] })).ok, true);
});

// marcha.js:12 usa glob contra o MESMO alvo relativo que portao-escopo.js:42:
// padrao com letra de unidade rebaixa o rigor calado, em vez de proteger.
test('projeto: padrao que nao e caminho relativo e recusado em intocaveis e em marchas', () => {
  for (const abs of ['C:/segredos/**', 'C:\\segredos\\**', 'c:/segredos/**', 'C:segredos/**',
                     'file:///C:/segredos/**']) {
    const r = projeto.validar(copia({ intocaveis: [abs] }));
    assert.strictEqual(r.ok, false, 'intocaveis ' + abs + ' devia ser recusado');
    assert.ok(r.erros.some((e) => e.includes('intocaveis') && e.includes(abs)), r.erros.join(' | '));
    const q = projeto.validar(copia({ marchas: { aaa: [abs], padrao: ['src/**'], rapida: ['**/*.md'] } }));
    assert.strictEqual(q.ok, false, 'marchas.aaa ' + abs + ' devia ser recusado');
    assert.ok(q.erros.some((e) => e.includes('marchas.aaa')), q.erros.join(' | '));
  }
  // glob.normalizar tira TODAS as barras da frente e troca "\" por "/": estas casam
  // o alvo relativo de verdade, e recusa-las seria afirmar o contrario do medido.
  for (const rel of ['segredos/**', '/segredos/**', '//segredos/**', './segredos/**',
                     '\\\\segredos\\**', '**/*.pem', 'src/auth/**']) {
    assert.strictEqual(projeto.validar(copia({ intocaveis: [rel] })).ok, true, rel + ' devia passar');
  }
});

// A CLI e o config.js liam o MESMO arquivo e discordavam sobre o BOM existir.
test('projeto: a CLI le o mesmo arquivo que os portoes leem, BOM inclusive', () => {
  const cli = path.join(__dirname, '..', 'scripts', 'validar.js');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-cli-'));
  fs.mkdirSync(path.join(base, '.claude', 'sworn'), { recursive: true });
  const arq = path.join(base, '.claude', 'sworn', 'projeto.json');
  const roda = () => spawnSync(process.execPath, [cli, base], { encoding: 'utf8', shell: false, timeout: 60000 });

  fs.writeFileSync(arq, '\uFEFF' + JSON.stringify(VALIDO), 'utf8');
  let r = roda();
  assert.strictEqual(r.status, 0, 'BOM derrubou a CLI: ' + r.stdout + r.stderr);
  assert.ok(r.stdout.includes('OK:'), r.stdout);

  fs.writeFileSync(arq, '{ isto nao e json', 'utf8');
  r = roda();
  assert.strictEqual(r.status, 1);
  assert.ok(r.stdout.includes('nao e JSON valido'), 'a CLI culpou a leitura: ' + r.stdout);
  assert.ok(!r.stdout.includes('nao consegui ler'), 'a CLI ainda diz que nao conseguiu ler: ' + r.stdout);

  fs.rmSync(arq);
  r = roda();
  assert.strictEqual(r.status, 1);
  assert.ok(r.stdout.includes('nao consegui ler'), r.stdout);

  fs.writeFileSync(arq, JSON.stringify(copia({ modeloDeAmeaca: 'talvez' })), 'utf8');
  r = roda();
  assert.strictEqual(r.status, 1);
  assert.ok(r.stdout.includes('invalido'), r.stdout);
  // O defeito medido era stdout VAZIO com stack no stderr - entao e o stdout que
  // prova. Nao asserte stderr vazio: NODE_DEBUG=module o enche e acusa o inocente.
  assert.ok(r.stdout.includes('  - modeloDeAmeaca'), 'a CLI nao listou o erro no stdout: ' + r.stdout);

  fs.rmSync(base, { recursive: true, force: true });
});

test('projeto: config anterior - agentes.escada sem degraus - continua valida', () => {
  const r = projeto.validar(copia({ agentes: { escada: ['a', 'b'] } }));
  assert.strictEqual(r.ok, true, r.erros.join(' | '));
});

test('projeto: degraus gravados casados com a escada passam', () => {
  const degraus = require('../scripts/lib/degraus.js');
  const agentes = degraus.paraProjeto([{ agente: 'a', apelido: 'x' }, { agente: 'b', apelido: 'y' }]);
  const r = projeto.validar(copia({ agentes: agentes }));
  assert.strictEqual(r.ok, true, r.erros.join(' | '));
});

test('projeto: degraus fora de ordem da escada sao erro nomeado', () => {
  const r = projeto.validar(copia({
    agentes: { escada: ['a', 'b'], degraus: [{ agente: 'b', apelido: 'y' }, { agente: 'a', apelido: 'x' }] }
  }));
  assert.strictEqual(r.ok, false);
  assert.ok(r.erros.some((e) => e.includes('posicao 1')), r.erros.join(' | '));
});

test('projeto: apelido que e id de modelo reprova a configuracao', () => {
  const r = projeto.validar(copia({
    agentes: { escada: ['a', 'b'], degraus: [{ agente: 'a', apelido: 'claude-sonnet-5' }, { agente: 'b', apelido: 'y' }] }
  }));
  assert.strictEqual(r.ok, false);
  assert.ok(r.erros.some((e) => e.includes('id de modelo')), r.erros.join(' | '));
});

test('projeto: montar grava os DOIS lados quando a entrevista respondeu degraus', () => {
  const c = projeto.montar({}, { degraus: [{ agente: 'a', apelido: 'x' }, { agente: 'b', apelido: 'y' }] });
  assert.deepStrictEqual(c.agentes.escada, ['a', 'b']);
  assert.deepStrictEqual(c.agentes.degraus.map((d) => d.agente), ['a', 'b']);
});

test('projeto: montar sem resposta de degraus continua devolvendo escada vazia', () => {
  assert.deepStrictEqual(projeto.montar({}, {}).agentes, { escada: [] });
});

test('projeto: re-init preserva o que a entrevista nao perguntou de novo', () => {
  const antes = copia({
    intocaveis: ['segredos/**', '.env'],
    travas: { fecho: true, escopo: true, destrutivo: false, outraFrente: true }
  });
  const r = projeto.atualizar(antes, { quemDecide: 'Bruno' }, '2026-09-30');
  assert.deepStrictEqual(r.config.intocaveis, ['segredos/**', '.env']);
  assert.strictEqual(r.config.travas.destrutivo, false, 'trava que o dono desligou nao se religa calada');
  assert.strictEqual(r.config.quemDecide, 'Bruno');
});

// F1-C01: resposta parcial de travas/marchas/limiares trocava o objeto inteiro e apagava as chaves irmas.
test('projeto: re-init com travas/marchas/limiares PARCIAIS funde por chave', () => {
  const antes = copia({
    travas: { fecho: true, escopo: true, destrutivo: false, outraFrente: true },
    marchas: { rapida: ['a/**'], padrao: ['b/**'], aaa: ['c/**'] },
    limiares: { x: 1, y: 2 }
  });
  const r = projeto.atualizar(antes, {
    travas: { fecho: false }, marchas: { aaa: ['novo/**'] }, limiares: { y: 3, z: 4 }
  }, '2026-09-30');
  assert.deepStrictEqual(r.config.travas,
    { fecho: false, escopo: true, destrutivo: false, outraFrente: true });
  assert.deepStrictEqual(r.config.marchas,
    { rapida: ['a/**'], padrao: ['b/**'], aaa: ['novo/**'] });
  assert.deepStrictEqual(r.config.limiares, { x: 1, y: 3, z: 4 });
  assert.deepStrictEqual(r.mudou.sort(), ['geradoEm', 'limiares', 'marchas', 'travas']);
  const v = projeto.validar(r.config);
  assert.strictEqual(v.ok, true, v.erros.join(' | '));
});

test('projeto: a fusao por chave deixa entrar chave nova e nao inventa mudanca', () => {
  const antes = copia({ limiares: { x: 1 } });
  const nova = projeto.atualizar(antes, { limiares: { x: 1, novo: 9 } }, '2026-08-08');
  assert.deepStrictEqual(nova.config.limiares, { x: 1, novo: 9 }, 'chave nova tem de entrar');
  assert.deepStrictEqual(nova.mudou, ['limiares']);
  const igual = projeto.atualizar(copia({ limiares: { x: 1 } }), { limiares: { x: 1 } }, '2026-08-08');
  assert.deepStrictEqual(igual.mudou, [], 'valor igual nao e mudanca');
  // objeto sobre valor que nao e objeto: nao ha o que fundir, a resposta vale inteira
  const sobre = projeto.atualizar(copia({ limiares: null }), { limiares: { x: 1 } }, '2026-08-08');
  assert.deepStrictEqual(sobre.config.limiares, { x: 1 });
});

test('projeto: re-init move o geradoEm, que era o buraco do H3', () => {
  const antes = copia({});
  assert.strictEqual(antes.geradoEm, '2026-08-08');
  const r = projeto.atualizar(antes, {}, '2026-09-30');
  assert.strictEqual(r.config.geradoEm, '2026-09-30');
  assert.ok(r.mudou.includes('geradoEm'), JSON.stringify(r.mudou));
});

test('projeto: re-init lista o que mudou, e so o que mudou', () => {
  const r = projeto.atualizar(copia({}), { quemDecide: 'Ana' }, '2026-08-08');
  // quemDecide ja era 'Ana' no VALIDO, e a data e a mesma: nada mudou.
  assert.deepStrictEqual(r.mudou, []);
});

test('projeto: chave desconhecida nao entra calada - volta em ignoradas', () => {
  const r = projeto.atualizar(copia({}), { quemDecidem: 'Ana' }, '2026-09-30');
  assert.deepStrictEqual(r.ignoradas, ['quemDecidem']);
  assert.strictEqual('quemDecidem' in r.config, false);
});

test('projeto: re-init com degraus grava os dois lados, como o montar', () => {
  const r = projeto.atualizar(copia({}), {
    degraus: [{ agente: 'a', apelido: 'x' }, { agente: 'b', apelido: 'y' }]
  }, '2026-09-30');
  assert.deepStrictEqual(r.config.agentes.escada, ['a', 'b']);
  assert.deepStrictEqual(r.config.agentes.degraus.map((d) => d.agente), ['a', 'b']);
  assert.ok(r.mudou.includes('agentes'));
});

// A4-11: o reinit.md promete que a subchave de `agentes` posta a mao sobrevive ao re-init.
test('A4-11: re-init funde agentes por chave - escada e degraus novos, a subchave a mao fica', () => {
  const antes = copia({ agentes: { escada: ['velho'], degraus: [{ agente: 'velho', apelido: 'z' }], nota: 'a mao' } });
  const r = projeto.atualizar(antes, {
    degraus: [{ agente: 'a', apelido: 'x' }, { agente: 'b', apelido: 'y' }]
  }, '2026-09-30');
  assert.deepStrictEqual(r.config.agentes.escada, ['a', 'b']);
  assert.deepStrictEqual(r.config.agentes.degraus.map((d) => d.agente), ['a', 'b']);
  assert.strictEqual(r.config.agentes.nota, 'a mao');
});

// A4-12: texto ou lista em `agentes` passava o validador, que so olhava agentes.escada.
test('A4-12: agentes que nao e objeto reprova no validador', () => {
  for (const v of ['texto', ['a'], null, 0, false]) {
    const r = projeto.validar(copia({ agentes: v }));
    assert.ok(r.erros.some((e) => /agentes tem de ser objeto/.test(e)), JSON.stringify(v) + ': ' + JSON.stringify(r.erros));
  }
  assert.deepStrictEqual(projeto.validar(copia({ agentes: { escada: ['a'] } })).erros, []);
  assert.deepStrictEqual(projeto.validar(copia({ agentes: {} })).erros, [], 'objeto sem escada segue valido');
});

test('projeto: o que sai do re-init continua passando no validador', () => {
  const r = projeto.atualizar(copia({}), { quemDecide: 'Bruno' }, '2026-09-30');
  const v = projeto.validar(r.config);
  assert.strictEqual(v.ok, true, v.erros.join(' | '));
});

test('projeto: re-init de config invalida nao inventa config valida', () => {
  const r = projeto.atualizar(null, { quemDecide: 'Ana' }, '2026-09-30');
  assert.strictEqual(projeto.validar(r.config).ok, false, 'meia config nao pode virar config inteira');
});

test('qualidadeDeResposta: validar aceita, atualizar preserva, avisosDeTipo avisa tipo errado', () => {
  const base = projeto.montar({ plataforma: { so: 'linux', shell: 'bash' } }, {
    modeloDeAmeaca: 'publico', fontesCanonicas: [], provaDePronto: 'make test',
    intocaveis: [], quemDecide: 'time', marchas: { aaa: [], padrao: [], rapida: [] }
  });
  const com = Object.assign({}, base, { qualidadeDeResposta: false });
  assert.strictEqual(projeto.validar(com).ok, true, 'a chave invalidou o projeto.json');
  const novo = projeto.atualizar(com, { quemDecide: 'Bruno' }, '2026-10-01');
  assert.strictEqual(novo.config.qualidadeDeResposta, false, 'o init apagou a chave');
  assert.ok(projeto.avisosDeTipo(Object.assign({}, base, { qualidadeDeResposta: 'nao' }))
    .includes('qualidadeDeResposta tem de ser true ou false'));
  assert.ok(!projeto.avisosDeTipo(com).some((a) => /qualidadeDeResposta/.test(a)));
});

test('PA1-7/A2-2: sugerirAprender e auditarNaAbertura de tipo errado ganham aviso; booleano e ausente, nao', () => {
  for (const chave of ['sugerirAprender', 'auditarNaAbertura']) {
    for (const errado of ['nao', 0, null, 'false', [], {}]) {
      assert.ok(projeto.avisosDeTipo({ [chave]: errado }).includes(chave + ' tem de ser true ou false'),
        chave + '=' + JSON.stringify(errado) + ' sem aviso');
    }
    assert.deepStrictEqual(projeto.avisosDeTipo({ [chave]: false }), [], chave + '=false nao e erro');
    assert.deepStrictEqual(projeto.avisosDeTipo({ [chave]: true }), [], chave + '=true nao e erro');
    assert.deepStrictEqual(projeto.avisosDeTipo({}), [], 'ausente nao e erro');
  }
});

// D442/5 (S-35, S-68): as seis chaves de liga/desliga. `"false"` (texto) nao desliga - so o booleano decide
// (D388, D415) -, mas `validar()` aceitava o valor torto calado e o re-init jogava a resposta em `ignoradas`.
// O aviso na abertura esta em fiacao.test.js.
// Plano 092 (D574): atalhosNaAbertura entra no mesmo molde.
const LIGA_DESLIGA = ['sugerirAprender', 'oferecerRadar', 'auditarNaAbertura', 'qualidadeDeResposta', 'portaoDecisao', 'portaoHandoff', 'vigia',
  'atalhosNaAbertura'];

test('D442/5: validar reprova chave de liga/desliga que nao e booleano; avisosDeTipo avisa as seis', () => {
  const base = projeto.montar({ plataforma: { so: 'linux', shell: 'bash' } }, {
    modeloDeAmeaca: 'publico', fontesCanonicas: [], provaDePronto: 'make test',
    intocaveis: [], quemDecide: 'time', marchas: { aaa: [], padrao: [], rapida: [] }
  });
  for (const chave of LIGA_DESLIGA) {
    const v = projeto.validar(Object.assign({}, base, { [chave]: 'false' }));
    assert.ok(v.erros.includes(chave + ' tem de ser true ou false'), chave + ': ' + v.erros.join(' | '));
    assert.strictEqual(projeto.validar(Object.assign({}, base, { [chave]: false })).ok, true, chave + '=false');
    const avisos = projeto.avisosDeTipo({ [chave]: 'nao' });
    assert.strictEqual(avisos.filter((a) => a === chave + ' tem de ser true ou false').length, 1, chave + ': ' + avisos.join(' | '));
  }
});

test('D442/5: re-init aceita as chaves de liga/desliga em vez de ignorar', () => {
  for (const chave of LIGA_DESLIGA) {
    const r = projeto.atualizar(copia({}), { [chave]: false }, '2026-10-11');
    assert.deepStrictEqual(r.ignoradas, [], chave);
    assert.strictEqual(r.config[chave], false, chave);
    assert.ok(r.mudou.includes(chave), chave);
  }
});

// D503 (plano d503, Tarefa 1): `referencias` e a peca de topo contra a qual a revisao compara. Opcional: sem ela,
// nada muda. Por tipo (tela, codigo, texto), cada um uma lista de caminho ou URL - por isso fora de conferirCaminhos.
test('D503: referencias e opcional e aceita listas de caminho ou URL por tipo', () => {
  assert.deepStrictEqual(projeto.CHAVES_OPCIONAIS, ['referencias', 'marcaDeAtalho', 'fontesDeConsulta', 'admissao',
    'provaDeCoerencia', 'perfil', 'gravidade', 'dispensas']);
  assert.deepStrictEqual(projeto.TIPOS_REFERENCIA, ['tela', 'codigo', 'texto']);
  assert.strictEqual(projeto.CHAVES.indexOf('referencias'), -1, 'opcional nao entra nas obrigatorias');
  const com = copia({ referencias: { tela: ['docs/ref.png', 'https://exemplo.com/painel'], codigo: [], texto: ['README.md'] } });
  const v = projeto.validar(com);
  assert.strictEqual(v.ok, true, v.erros.join(' | '));
  assert.strictEqual(projeto.validar(copia({ referencias: {} })).ok, true, 'objeto vazio e config valida');
});

// Plano 090 Tarefa 5: a marca do /sworn:shortcuts. Opcional; quando vem, e uma palavra (a varredura monta a regex com ela).
test('plano 090: marcaDeAtalho e opcional e palavra; torta vira erro e aviso', () => {
  assert.strictEqual(projeto.validar(copia({ marcaDeAtalho: 'divida' })).ok, true);
  for (const torta of ['duas palavras', '', 7, 'a:b', null]) {
    const v = projeto.validar(copia({ marcaDeAtalho: torta }));
    assert.ok(v.erros.some((e) => e.startsWith('marcaDeAtalho')), JSON.stringify(torta) + ': ' + v.erros.join(' | '));
    assert.ok(projeto.avisosDeTipo({ marcaDeAtalho: torta }).some((a) => a.startsWith('marcaDeAtalho')), JSON.stringify(torta));
  }
  assert.deepStrictEqual(projeto.avisosDeTipo({ marcaDeAtalho: 'divida' }), []);
});

test('D503: referencias de tipo errado e recusada com erro nomeado, nunca estoura', () => {
  const casos = [
    [[], 'referencias tem de ser objeto'],
    ['docs/ref.png', 'referencias tem de ser objeto'],
    [null, 'referencias tem de ser objeto'],
    [{ telas: ['a'] }, 'referencias.telas nao e tipo conhecido (tela, codigo, texto)'],
    [{ tela: 'a' }, 'referencias.tela tem de ser lista de texto'],
    [{ codigo: [1] }, 'referencias.codigo tem de ser lista de texto'],
    [{ texto: ['  '] }, 'referencias.texto tem de ser lista de texto']
  ];
  for (const [valor, erro] of casos) {
    const v = projeto.validar(copia({ referencias: valor }));
    assert.strictEqual(v.ok, false, JSON.stringify(valor));
    assert.deepStrictEqual(v.erros, [erro], JSON.stringify(valor));
  }
});

test('D503: re-init aceita referencias, funde por tipo e nao a ignora', () => {
  const nova = projeto.atualizar(copia({}), { referencias: { tela: ['ref.png'] } }, '2026-10-14');
  assert.deepStrictEqual(nova.ignoradas, []);
  assert.deepStrictEqual(nova.config.referencias, { tela: ['ref.png'] });
  assert.ok(nova.mudou.includes('referencias'), JSON.stringify(nova.mudou));
  const fundida = projeto.atualizar(copia({ referencias: { tela: ['a.png'] } }), { referencias: { codigo: ['b.js'] } }, '2026-10-14');
  assert.deepStrictEqual(fundida.config.referencias, { tela: ['a.png'], codigo: ['b.js'] }, 'o tipo nao perguntado se preserva');
  const v = projeto.validar(fundida.config);
  assert.strictEqual(v.ok, true, v.erros.join(' | '));
});

// Plano 082, Tarefa 6 (p1-33): o Object.assign tratava a chave propria "__proto__" (do JSON.parse) como o setter: o
// prototipo trocava e a chave sumia da fusao.
test('082 T6 (p1-33): a fusao por chave guarda a chave "__proto__" do JSON como chave, sem trocar o prototipo', () => {
  const resp = JSON.parse('{"marchas": {"__proto__": ["x/**"], "padrao": ["b/**"]}}');
  const r = projeto.atualizar(copia({ marchas: { aaa: ['c/**'] } }), resp, '2026-10-16');
  const m = r.config.marchas;
  assert.strictEqual(Object.getPrototypeOf(m), Object.prototype, 'o prototipo trocou');
  assert.deepStrictEqual(Object.keys(m).sort(), ['__proto__', 'aaa', 'padrao']);
  assert.deepStrictEqual(m.padrao, ['b/**']);
});

// Plano 083 (p4-3, SEGURANCA): no topo das respostas, o Object.assign({}, r) tratava a chave propria "__proto__" como o
// setter. O prototipo das respostas virava o objeto do atacante, e `degraus` (que a pessoa nao mandou) era lido dele e
// gerava `agentes`. O ataque: a resposta so com "__proto__" nao pode mudar nada alem do geradoEm.
test('083 T6 (p4-3): "__proto__" no topo das respostas nao injeta degraus herdados nem troca agentes (ataque)', () => {
  const antes = copia({ agentes: { escada: ['barato', 'caro'] } });
  const resp = JSON.parse('{"__proto__": {"degraus": [{"nome": "atacante"}], "quemDecide": "atacante"}}');
  const r = projeto.atualizar(antes, resp, '2026-10-16');
  assert.deepStrictEqual(r.config.agentes, { escada: ['barato', 'caro'] }, 'agentes veio do prototipo: ' + JSON.stringify(r.config.agentes));
  assert.notStrictEqual(r.config.quemDecide, 'atacante');
  assert.deepStrictEqual(r.mudou, ['geradoEm']);
  assert.deepStrictEqual(r.ignoradas, ['__proto__'], 'a chave estranha e dita, como as outras fora de CHAVES');
  assert.strictEqual(Object.getPrototypeOf(r.config), Object.prototype);
});

// Plano 083 (p4-4): fundir se defende de lado nulo (hoje o unico chamador ja confere; a funcao nao dependia disso).
test('083 T6 (p4-4): fundir com um lado nulo ou ausente devolve a copia do outro, sem TypeError', () => {
  assert.deepStrictEqual(projeto.fundir(null, { a: 1 }), { a: 1 });
  assert.deepStrictEqual(projeto.fundir({ a: 1 }, undefined), { a: 1 });
  assert.deepStrictEqual(projeto.fundir(null, null), {});
});

// Plano 083 (sobra 2): no re-init, a resposta "nunca" (`referencias: {}`) troca a chave inteira por {} - antes a fusao
// por tipo guardava os tipos gravados e o "nunca" nao mudava nada. O `{}` dos outros objetos (travas, marchas,
// limiares) segue sem apagar nada.
test('083 T6 (sobra 2): re-init com referencias {} vira "nunca" e apaga os tipos; nos outros objetos {} nao apaga', () => {
  const antes = copia({ referencias: { tela: ['a.png'], codigo: ['b.js'] }, limiares: { x: 1 }, marchas: { aaa: ['c/**'] } });
  const r = projeto.atualizar(antes, { referencias: {}, limiares: {}, marchas: {} }, '2026-10-16');
  assert.deepStrictEqual(r.config.referencias, {});
  assert.ok(r.mudou.includes('referencias'), JSON.stringify(r.mudou));
  assert.deepStrictEqual(r.config.limiares, { x: 1 }, 'limiares {} nao apaga');
  assert.deepStrictEqual(r.config.marchas, { aaa: ['c/**'] }, 'marchas {} nao apaga');
  assert.ok(!r.mudou.includes('limiares') && !r.mudou.includes('marchas'), JSON.stringify(r.mudou));
  // a resposta com algum tipo segue fundindo
  const f = projeto.atualizar(copia({ referencias: { tela: ['a.png'] } }), { referencias: { texto: ['R.md'] } }, '2026-10-16');
  assert.deepStrictEqual(f.config.referencias, { tela: ['a.png'], texto: ['R.md'] });
});

// A4-des-2 (pedido 12, fila §5; D721): o validar.js passa a conferir o design.json quando ele existe - ler e
// interpretar separados, como no projeto.json; ausente segue valido (o modulo e opcional).
test('A4-des-2: a CLI valida o design.json quando ele existe', () => {
  const cli = path.join(__dirname, '..', 'scripts', 'validar.js');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-cli-design-'));
  fs.mkdirSync(path.join(base, '.claude', 'sworn'), { recursive: true });
  fs.writeFileSync(path.join(base, '.claude', 'sworn', 'projeto.json'), JSON.stringify(VALIDO), 'utf8');
  const arq = path.join(base, '.claude', 'sworn', 'design.json');
  const roda = () => spawnSync(process.execPath, [cli, base], { encoding: 'utf8', shell: false, timeout: 60000 });

  let r = roda();
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.strictEqual(r.stdout.indexOf('design.json'), -1, 'sem design.json nao se fala dele: ' + r.stdout);

  fs.writeFileSync(arq, '\uFEFF' + JSON.stringify({ cores: ['#fff'], antiReferencias: ['gradiente'] }), 'utf8');
  r = roda();
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.ok(r.stdout.includes('OK: design.json valido'), r.stdout);
  assert.strictEqual(r.stdout.indexOf('AVISO'), -1, r.stdout);

  // A4-50: a chave que o sworn nao le avisa, e a validacao segue OK
  fs.writeFileSync(arq, JSON.stringify({ cores: ['#fff'], corres: ['#000'] }), 'utf8');
  r = roda();
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.ok(/OK: design\.json valido\nAVISO: design\.json: a chave "corres" nao e lida pelo sworn/.test(r.stdout), r.stdout);

  fs.writeFileSync(arq, JSON.stringify({ cores: ['#fff', 5], antiReferencias: [''] }), 'utf8');
  r = roda();
  assert.strictEqual(r.status, 1, r.stdout);
  assert.ok(/ERRO: design\.json invalido \(.*design\.json\)\n  - cores: item 2 sem efeito.*\n  - antiReferencias: item 1/.test(r.stdout), r.stdout);

  fs.writeFileSync(arq, '{ nao e json', 'utf8');
  r = roda();
  assert.strictEqual(r.status, 1);
  assert.ok(/ERRO: .*design\.json nao e JSON valido/.test(r.stdout) && !r.stdout.includes('nao consegui ler'), r.stdout);
  fs.rmSync(base, { recursive: true, force: true });
});

// A4-23 (pedido 12, microcopy): os ERRO do validar.js diziam o que houve, nao o que fazer a seguir.
test('A4-23: todo ERRO do validar.js termina com o passo seguinte', () => {
  const cli = path.join(__dirname, '..', 'scripts', 'validar.js');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-cli-'));
  const dir = path.join(base, '.claude', 'sworn');
  const passo = '\nCorrija o que esta acima e rode a validacao de novo.\n';
  const roda = () => spawnSync(process.execPath, [cli, base], { encoding: 'utf8', shell: false, timeout: 60000 });
  try {
    let r = roda();
    assert.ok(r.status === 1 && r.stdout.endsWith(passo) &&
      /^ERRO: nao consegui ler .*projeto\.json \(o \/sworn:init cria esse arquivo\): /.test(r.stdout), r.stdout);
    fs.mkdirSync(dir, { recursive: true });
    const casos = [
      [{ 'projeto.json': '{ quebrado' }, /^ERRO: .*projeto\.json nao e JSON valido: /],
      [{ 'projeto.json': JSON.stringify(copia({ modeloDeAmeaca: 'talvez' })) }, /^ERRO: projeto\.json invalido \(/],
      [{ 'projeto.json': JSON.stringify(VALIDO), 'regras.md': '- ao subir -> usar node 24.12.0\n' },
        /^OK: projeto\.json valido .*\nERRO: regras\.md invalido \(/],
      [{ 'regras.md': '', 'design.json': '{ nao e json' }, /\nERRO: .*design\.json nao e JSON valido: /],
      [{ 'design.json': JSON.stringify({ cores: ['#fff', 5] }) }, /\nERRO: design\.json invalido \(/]
    ];
    for (const [arquivos, inicio] of casos) {
      for (const nome of Object.keys(arquivos)) fs.writeFileSync(path.join(dir, nome), arquivos[nome], 'utf8');
      r = roda();
      assert.ok(r.status === 1 && inicio.test(r.stdout) && r.stdout.endsWith(passo), r.stdout);
    }
    // R1: regras.md que existe e nao se le (aqui, uma pasta) saia em excecao crua, sem ERRO.
    fs.rmSync(path.join(dir, 'design.json'));
    fs.rmSync(path.join(dir, 'regras.md'));
    fs.mkdirSync(path.join(dir, 'regras.md'));
    r = roda();
    assert.ok(r.status === 1 && /\nERRO: nao consegui ler .*regras\.md: /.test(r.stdout) && r.stdout.endsWith(passo),
      r.stdout + r.stderr);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

// A4-76: o primeiro ERRO saia e o resto ficava sem conferir, calado (o design.json depois de um regras.md invalido, os
// dois depois de um projeto.json invalido); agora os tres sao conferidos e o passo sai uma vez, no fim
test('A4-76: validar.js confere regras.md e design.json mesmo com o projeto.json invalido ou quebrado, e o passo sai uma vez', () => {
  const cli = path.join(__dirname, '..', 'scripts', 'validar.js');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-cli-'));
  const dir = path.join(base, '.claude', 'sworn');
  const passoCorrigir = 'Corrija o que esta acima e rode a validacao de novo.\n';
  const roda = () => spawnSync(process.execPath, [cli, base], { encoding: 'utf8', shell: false, timeout: 60000 });
  const saida = (r) => r.stdout + r.stderr + (r.error ? ' ' + r.error.message : '');
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'regras.md'), '- ao subir -> usar node 24.12.0\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'design.json'), JSON.stringify({ cores: ['#fff', 5] }), 'utf8');
    for (const [nome, conteudo] of [['projeto invalido', JSON.stringify(copia({ modeloDeAmeaca: 'talvez' }))],
      ['projeto quebrado', '{ quebrado'], ['projeto valido', JSON.stringify(VALIDO)]]) {
      fs.writeFileSync(path.join(dir, 'projeto.json'), conteudo, 'utf8');
      const r = roda();
      assert.strictEqual(r.status, 1, nome + ': ' + saida(r));
      assert.ok(/ERRO: regras\.md invalido \(/.test(r.stdout), nome + ': o regras.md ficou sem conferir: ' + r.stdout);
      assert.ok(/ERRO: design\.json invalido \(/.test(r.stdout), nome + ': o design.json ficou sem conferir: ' + r.stdout);
      assert.ok(r.stdout.endsWith(passoCorrigir) && r.stdout.split(passoCorrigir).length === 2,
        nome + ': o passo uma vez no fim: ' + r.stdout);
    }
    fs.writeFileSync(path.join(dir, 'regras.md'), '', 'utf8');
    fs.writeFileSync(path.join(dir, 'design.json'), JSON.stringify({ cores: ['#fff'] }), 'utf8');
    const r = roda();
    assert.strictEqual(r.status, 0, saida(r));
    assert.ok(/^OK: projeto\.json valido .*\nOK: regras\.md valido \(0 regras\)\nOK: design\.json valido\n$/.test(r.stdout),
      r.stdout);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

// F5a no validar.js: a leitura e a do jsonio; o projeto.json que existe e nao se le (uma pasta no lugar) diz a causa
// do sistema, e nao "nao existe" nem "nao e JSON valido"
test('A4-76 (F5a): projeto.json que nao se le diz a causa, e os outros arquivos seguem conferidos', () => {
  const cli = path.join(__dirname, '..', 'scripts', 'validar.js');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-cli-'));
  const dir = path.join(base, '.claude', 'sworn');
  try {
    fs.mkdirSync(path.join(dir, 'projeto.json'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'regras.md'), '', 'utf8');
    const r = spawnSync(process.execPath, [cli, base], { encoding: 'utf8', shell: false, timeout: 60000 });
    const saida = r.stdout + r.stderr + (r.error ? ' ' + r.error.message : '');
    assert.strictEqual(r.status, 1, saida);
    assert.ok(r.stdout.startsWith('ERRO: nao consegui ler ' + path.join(dir, 'projeto.json') + ': EISDIR'), saida);
    assert.ok(!/nao existe|nao e JSON valido/.test(r.stdout), saida);
    assert.ok(r.stdout.includes('OK: regras.md valido (0 regras)\n'), saida);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

// A4-76, rodada 1: o validador que lanca e defeito do sworn; "corrija o que esta acima" mandava mexer num arquivo que
// pode estar certo. Nenhuma entrada faz os validadores lancarem hoje, entao o --require troca as tres funcoes.
test('A4-76: o validador que lanca sai como defeito do sworn, e o passo manda avisar, nao corrigir o arquivo', () => {
  const cli = path.join(__dirname, '..', 'scripts', 'validar.js');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-cli-'));
  const dir = path.join(base, '.claude', 'sworn');
  const lib = (n) => JSON.stringify(path.join(__dirname, '..', 'scripts', 'lib', n));
  const injeta = path.join(base, 'injeta.js');
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'projeto.json'), JSON.stringify(VALIDO), 'utf8');
    fs.writeFileSync(path.join(dir, 'regras.md'), '', 'utf8');
    fs.writeFileSync(path.join(dir, 'design.json'), JSON.stringify({ cores: ['#fff'] }), 'utf8');
    // um Error, um null e um texto: o que nao e Error tambem sai dito, e o null nao derruba o catch
    fs.writeFileSync(injeta,
      'require(' + lib('projeto.js') + ').validar = function () { throw new Error("quebra de proposito"); };\n' +
      'require(' + lib('regra.js') + ').validarArquivo = function () { throw null; };\n' +
      'require(' + lib('design.js') + ').validar = function () { throw "texto lancado"; };\n', 'utf8');
    const roda = () => spawnSync(process.execPath, ['--require', injeta, cli, base],
      { encoding: 'utf8', shell: false, timeout: 60000 });
    const saida = (x) => x.stdout + x.stderr + (x.error ? ' ' + x.error.message : '');
    const avisar = 'Registre as linhas "defeito do sworn" acima em https://github.com/wendellmcs/sworn/issues; ' +
      'os arquivos delas nao precisam mudar.\n';
    const r = roda();
    assert.strictEqual(r.status, 1, saida(r));
    for (const [nome, causa] of [['projeto.json', 'quebra de proposito'], ['regras.md', 'null'], ['design.json', 'texto lancado']]) {
      assert.ok(r.stdout.includes('ERRO: o validador do sworn falhou por dentro ao conferir ' + path.join(dir, nome) +
        ' (defeito do sworn, nao do arquivo): ' + causa + '\n'), nome + ': ' + r.stdout);
    }
    assert.ok(r.stdout.endsWith(avisar), r.stdout);
    assert.ok(!r.stdout.includes('Corrija'), r.stdout);
    // com um arquivo errado junto, saem os dois passos, uma vez cada: o de corrigir deixa de fora as linhas de defeito
    fs.writeFileSync(path.join(dir, 'design.json'), '{ quebrado', 'utf8');
    const m = roda();
    assert.strictEqual(m.status, 1, saida(m));
    assert.ok(m.stdout.endsWith('Corrija os arquivos dos ERRO que nao sao "defeito do sworn" e rode a validacao de novo.\n' +
      avisar), m.stdout);
    assert.strictEqual(m.stdout.split('Corrija').length, 2, m.stdout);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

// H3 (D877, R-ECC): o perfil de instalacao da o padrao das chaves que o arquivo nao escreve; a chave escrita vence.
test('H3: comPerfil aplica leve e estrito, a chave escrita vence, e entrada torta ou sem perfil sai como entrou', () => {
  assert.deepStrictEqual(Object.keys(projeto.PERFIS), ['leve', 'padrao', 'estrito']);
  const leve = projeto.comPerfil({ perfil: 'leve' });
  assert.strictEqual(leve.travas.fecho, false);
  assert.strictEqual(leve.travas.outraFrente, false);
  assert.notStrictEqual(projeto.travasDe(leve).destrutivo, false, 'o leve nao desliga o apagar');
  assert.notStrictEqual(projeto.travasDe(leve).escopo, false, 'o leve nao mexe em travas.escopo');
  for (const k of ['portaoRevisao', 'portaoReferencia', 'portaoManual', 'portaoCommit', 'portaoAdvisor', 'sugerirAprender',
    'oferecerRadar', 'auditarNaAbertura', 'atalhosNaAbertura']) assert.strictEqual(leve[k], false, k);
  const escrito = projeto.comPerfil({ perfil: 'leve', travas: { fecho: true }, portaoCommit: true });
  assert.strictEqual(escrito.travas.fecho, true, 'a trava escrita vence o perfil');
  assert.strictEqual(escrito.travas.outraFrente, false, 'a trava nao escrita vem do perfil');
  assert.strictEqual(escrito.portaoCommit, true, 'a chave escrita vence o perfil');
  assert.strictEqual(projeto.comPerfil({ perfil: 'estrito' }).revisaoTodoCodigo, true);
  assert.strictEqual(projeto.comPerfil({ perfil: 'estrito', revisaoTodoCodigo: false }).revisaoTodoCodigo, false);
  // sem perfil, perfil padrao ou perfil que nao existe: o objeto sai como entrou (o mesmo objeto)
  for (const p of [{}, { perfil: 'padrao' }, { perfil: 'turbo' }, { perfil: 'LEVE' }, { perfil: 'toString' },
    { perfil: '__proto__' }, { perfil: 3 }]) {
    const antes = JSON.stringify(p);
    assert.strictEqual(projeto.comPerfil(p), p, JSON.stringify(p));
    assert.strictEqual(JSON.stringify(p), antes, JSON.stringify(p));
  }
  assert.strictEqual(projeto.comPerfil(null), null);
  // a entrada nao muda
  const entrada = { perfil: 'leve', travas: { destrutivo: true } };
  projeto.comPerfil(entrada);
  assert.deepStrictEqual(entrada, { perfil: 'leve', travas: { destrutivo: true } });
  // travas que nao e objeto fica como veio (o aviso de tipo a mostra; as travas seguem ligadas); o resto do perfil vale
  const torta = projeto.comPerfil({ perfil: 'leve', travas: 'sim' });
  assert.strictEqual(torta.travas, 'sim');
  assert.strictEqual(torta.portaoCommit, false);
  assert.strictEqual(projeto.comPerfil({ perfil: 'leve', travas: null }).travas, null);
  const lista = [];
  assert.strictEqual(projeto.comPerfil({ perfil: 'leve', travas: lista }).travas, lista);
  assert.strictEqual(projeto.comPerfil(undefined), undefined);
});

test('H3: validar aceita o perfil, recusa o que nao existe, e com perfil as travas podem vir em parte', () => {
  assert.strictEqual(projeto.validar(copia({ perfil: 'leve' })).ok, true);
  assert.strictEqual(projeto.validar(copia({ perfil: 'leve', travas: {} })).ok, true);
  assert.strictEqual(projeto.validar(copia({ perfil: 'estrito', travas: { destrutivo: false } })).ok, true);
  const torto = projeto.validar(copia({ perfil: 'turbo' }));
  assert.strictEqual(torto.ok, false);
  assert.ok(torto.erros.indexOf('perfil tem de ser um de: leve, padrao, estrito') !== -1, JSON.stringify(torto.erros));
  // o nome torto reprova e nao solta as travas: com `travas: {}`, sai tambem o erro de cada trava
  for (const p of ['toString', '__proto__', 'LEVE', '', 3, null]) {
    const v = projeto.validar(copia({ perfil: p, travas: {} }));
    assert.ok(v.erros.indexOf('perfil tem de ser um de: leve, padrao, estrito') !== -1, JSON.stringify(p));
    assert.ok(v.erros.indexOf('travas.fecho tem de ser true ou false') !== -1, JSON.stringify(p));
    assert.ok(projeto.avisosDeTipo({ perfil: p }).indexOf('perfil tem de ser um de: leve, padrao, estrito') !== -1,
      JSON.stringify(p));
  }
  assert.strictEqual(projeto.validar(copia({ travas: {} })).ok, false, 'sem perfil, as quatro travas seguem obrigatorias');
  assert.deepStrictEqual(projeto.validar(copia({ perfil: 'leve', travas: null })).erros,
    ['travas tem de ser objeto: {} ou so as travas que mudam o perfil']);
  assert.deepStrictEqual(projeto.validar(copia({ travas: null })).erros, ['travas tem de ser objeto com as quatro chaves']);
  assert.strictEqual(projeto.validar(copia({ perfil: 'leve', travas: { fecho: 'nao' } })).ok, false);
  assert.ok(projeto.avisosDeTipo({ perfil: 'turbo' }).indexOf('perfil tem de ser um de: leve, padrao, estrito') !== -1);
  assert.deepStrictEqual(projeto.avisosDeTipo({ perfil: 'leve' }), []);
});

test('H3: montar grava o perfil escolhido e, com ele, so as travas respondidas', () => {
  const p = projeto.montar({}, { perfil: 'leve', modeloDeAmeaca: 'interno', quemDecide: 'Ana' });
  assert.strictEqual(p.perfil, 'leve');
  assert.deepStrictEqual(p.travas, {});
  assert.strictEqual(projeto.validar(p).ok, true, JSON.stringify(projeto.validar(p).erros));
  assert.deepStrictEqual(projeto.montar({}, { perfil: 'leve', travas: { destrutivo: false } }).travas, { destrutivo: false });
  // o perfil torto vai como veio, e o validar o recusa: o dono ve o erro em vez de cair no padrao calado
  const torto = projeto.montar({}, { perfil: 'strict', modeloDeAmeaca: 'interno', quemDecide: 'Ana' });
  assert.strictEqual(torto.perfil, 'strict');
  assert.deepStrictEqual(torto.travas, { fecho: true, escopo: true, destrutivo: true, outraFrente: true });
  assert.ok(projeto.validar(torto).erros.indexOf('perfil tem de ser um de: leve, padrao, estrito') !== -1);
  assert.strictEqual('perfil' in projeto.montar({}, {}), false);
});

test('H3: o re-init que troca de perfil troca as travas pelas respondidas agora; sem troca, funde como antes', () => {
  const antigo = copia();
  assert.deepStrictEqual(projeto.atualizar(antigo, { perfil: 'leve' }, '2026-11-19').config.travas, {});
  const r = projeto.atualizar(antigo, { perfil: 'leve', travas: { destrutivo: false } }, '2026-11-19');
  assert.deepStrictEqual(r.config.travas, { destrutivo: false });
  assert.ok(r.mudou.indexOf('travas') !== -1 && r.mudou.indexOf('perfil') !== -1, JSON.stringify(r.mudou));
  // o mesmo perfil de novo: as travas escritas a mao ficam, e a resposta parcial funde
  const comLeve = copia({ perfil: 'leve', travas: { fecho: true } });
  assert.deepStrictEqual(projeto.atualizar(comLeve, { perfil: 'leve' }, '2026-11-19').config.travas, { fecho: true });
  assert.deepStrictEqual(projeto.atualizar(comLeve, { travas: { destrutivo: false } }, '2026-11-19').config.travas,
    { fecho: true, destrutivo: false });
  // perfil torto nao troca nada
  assert.deepStrictEqual(projeto.atualizar(antigo, { perfil: 'turbo' }, '2026-11-19').config.travas, antigo.travas);
  // o arquivo sem perfil vale o padrao: responder padrao nao apaga a trava que o dono desligou
  const desligou = copia({ travas: { fecho: false, escopo: true, destrutivo: true, outraFrente: true } });
  const padrao = projeto.atualizar(desligou, { perfil: 'padrao' }, '2026-11-19').config;
  assert.deepStrictEqual(padrao.travas, desligou.travas);
  assert.strictEqual(padrao.perfil, 'padrao');
  // do leve de volta ao padrao e troca: as travas viram as respondidas agora
  assert.deepStrictEqual(projeto.atualizar(comLeve, { perfil: 'padrao' }, '2026-11-19').config.travas, {});
  // o Enter vazio nao e resposta: nada muda, e o perfil nao se grava
  for (const vazio of ['', '  ']) {
    const r2 = projeto.atualizar(comLeve, { perfil: vazio }, '2026-11-19').config;
    assert.strictEqual(r2.perfil, 'leve', JSON.stringify(vazio));
    assert.deepStrictEqual(r2.travas, { fecho: true });
    assert.strictEqual('perfil' in projeto.montar({}, { perfil: vazio }), false, JSON.stringify(vazio));
  }
  // o antigo nao muda
  assert.deepStrictEqual(antigo.travas, { fecho: true, escopo: true, destrutivo: true, outraFrente: true });
});

// H9-14 (D851, D881): a chave gravidade e opcional, desligada por padrao, e a forma torta e erro na validacao
test('H9-14: a chave gravidade valida a forma e so liga com ligada: true', () => {
  assert.ok(projeto.CHAVES_OPCIONAIS.indexOf('gravidade') !== -1, 'o re-init ignoraria a chave');
  assert.deepStrictEqual(projeto.gravidade({ gravidade: { ligada: true } }), { bagatelasPorRonda: projeto.BAGATELAS_POR_RONDA });
  assert.deepStrictEqual(projeto.gravidade({ gravidade: { ligada: true, bagatelasPorRonda: 5 } }), { bagatelasPorRonda: 5 });
  assert.strictEqual(projeto.gravidade({ gravidade: { ligada: false, bagatelasPorRonda: 5 } }), null);
  assert.strictEqual(projeto.gravidade({}), null);
  assert.strictEqual(projeto.gravidade(null), null);
  assert.strictEqual(projeto.gravidade({ gravidade: { ligada: true, bagatelasPorRonda: 0 } }), null, 'torta vale como hoje');
  const tortas = [
    [[], /gravidade tem de ser objeto/],
    [{ bagatelasPorRonda: 2 }, /gravidade\.ligada tem de ser true ou false/],
    [{ ligada: true, bagatelasPorRonda: 1.5 }, /bagatelasPorRonda tem de ser inteiro de 1 para cima/],
    [{ ligada: true, bagatelasPorRonda: 0 }, /bagatelasPorRonda tem de ser inteiro de 1 para cima/],
    [{ ligada: true, bagatelasPorRonda: -1 }, /bagatelasPorRonda tem de ser inteiro de 1 para cima/],
    [{ ligada: true, bagatelasPorRonda: '5' }, /bagatelasPorRonda tem de ser inteiro de 1 para cima/],
    [{ ligada: true, gerados: ['dist/**'] }, /gravidade tem 1 chave\(s\) que nao conhece: as que valem sao ligada, bagatelasPorRonda/]
  ];
  for (const [g, re] of tortas) {
    assert.ok(projeto.avisosDeTipo({ gravidade: g }).some(function (a) { return re.test(a); }), JSON.stringify(g));
    // e erro na validacao, nao so aviso
    const v = projeto.validar(copia({ gravidade: g }));
    assert.strictEqual(v.ok, false, JSON.stringify(g));
    assert.ok(v.erros.some(function (e) { return re.test(e); }), JSON.stringify(g) + ' ' + JSON.stringify(v.erros));
  }
  // o nome da chave desconhecida vem do arquivo e nao vai ao texto do gancho (acento e controle, D64/R5)
  const forjada = projeto.avisosDeTipo({ gravidade: { ligada: false, 'ligadá\n[forjado]': 1 } });
  assert.ok(forjada.every(function (a) { return a.indexOf('forjado') === -1 && a.indexOf('á') === -1; }), JSON.stringify(forjada));
  assert.ok(projeto.avisosDeTipo({ gravidade: [] }).some(function (a) { return a.indexOf('"bagatelasPorRonda": ' + projeto.BAGATELAS_POR_RONDA) !== -1; }));
});
