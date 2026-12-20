'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const comum = require('./lib/comum.js');
const molde = require('../scripts/lib/molde.js');

const RAIZ = path.join(__dirname, '..');
const MOLDE = path.join(RAIZ, 'modelos', 'agents-md.md');
const GERADOR = path.join(RAIZ, 'scripts', 'gerar-agents-md.js');

const PROJETO = {
  versaoConfig: 1, geradoEm: '2026-09-23',
  plataforma: { so: 'linux', shell: 'bash' },
  modeloDeAmeaca: 'interno', provaDePronto: 'comando de ensaio', quemDecide: 'dono',
  fontesCanonicas: [], intocaveis: [], marchaPadrao: 'padrao',
  marchas: { aaa: [], padrao: [], rapida: [] },
  comandosBloqueados: [], comandosLiberados: [],
  travas: { fecho: true, escopo: true, destrutivo: true, outraFrente: true },
  limiares: {}, agentes: { escada: [] }
};

function preenchido() {
  const texto = fs.readFileSync(MOLDE, 'utf8');
  const valores = {};
  for (const s of molde.slots(texto)) {
    if (s.tipo === 'texto') valores[s.nome] = 'conteudo de ensaio para ' + s.nome;
  }
  return molde.preencher(texto, valores, PROJETO);
}

test('agents-md: o molde preenche e valida', () => {
  const r = molde.validar(preenchido());
  assert.strictEqual(r.ok, true, r.erros.join(' | '));
});

// Spec §3: guarde o metodo, nunca o resultado. O AGENTS.md que CRAVA o comando
// de teste mente no dia em que o projeto trocar de comando - e ninguem percebe.
test('agents-md: aponta para o campo, nao copia o valor', () => {
  const cheio = preenchido();
  assert.ok(cheio.includes('projeto.json'), 'tem de mandar ler do projeto.json');
  assert.ok(!cheio.includes('comando de ensaio'), 'o valor nao pode estar cravado no texto');
});

test('agents-md: nenhum fato volatil no molde', () => {
  const regra = require('../scripts/lib/regra.js');
  const texto = fs.readFileSync(MOLDE, 'utf8');
  const sujos = [];
  for (const linha of texto.split('\n')) {
    for (const vol of regra.VOLATEIS) {
      if (vol.re.test(linha)) sujos.push(vol.tipo + ': ' + linha.trim().slice(0, 60));
    }
  }
  assert.deepStrictEqual(sujos, []);
});

function pastaComProjeto(t) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn agents-'));
  t.after(() => fs.rmSync(raiz, { recursive: true, force: true }));
  const dir = path.join(raiz, '.claude', 'sworn');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'projeto.json'), JSON.stringify(PROJETO, null, 2), 'utf8');
  return raiz;
}

function respostasEmArquivo(raiz) {
  const texto = fs.readFileSync(MOLDE, 'utf8');
  const valores = {};
  for (const s of molde.slots(texto)) {
    if (s.tipo === 'texto') valores[s.nome] = 'conteudo de ensaio para ' + s.nome;
  }
  const alvo = path.join(raiz, 'respostas.json');
  fs.writeFileSync(alvo, JSON.stringify(valores), 'utf8');
  return alvo;
}

function rodar(raiz, args) {
  return comum.nodeSync(process.execPath, [GERADOR].concat(args || []), { cwd: raiz, encoding: 'utf8' });
}

test('agents-md: sem --gravar propoe e nao escreve', (t) => {
  const raiz = pastaComProjeto(t);
  const r = rodar(raiz, ['--respostas', respostasEmArquivo(raiz)]);
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.ok(r.stdout.includes('PROPOSTA'), r.stdout);
  assert.strictEqual(fs.existsSync(path.join(raiz, 'AGENTS.md')), false);
});

test('agents-md: com --gravar escreve na raiz do projeto', (t) => {
  const raiz = pastaComProjeto(t);
  const r = rodar(raiz, ['--respostas', respostasEmArquivo(raiz), '--gravar']);
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.ok(fs.existsSync(path.join(raiz, 'AGENTS.md')), r.stdout);
});

// Muitos projetos ja tem um. Sobrescrever apaga trabalho de meses.
test('agents-md: AGENTS.md que ja existe nao e tocado', (t) => {
  const raiz = pastaComProjeto(t);
  const alvo = path.join(raiz, 'AGENTS.md');
  fs.writeFileSync(alvo, '# o AGENTS.md de alguem\n', 'utf8');
  const r = rodar(raiz, ['--respostas', respostasEmArquivo(raiz), '--gravar']);
  assert.strictEqual(r.status, 1, r.stdout);
  assert.strictEqual(fs.readFileSync(alvo, 'utf8'), '# o AGENTS.md de alguem\n');
  // A4-119: o passo para substituir, e nao "decisao do dono, que renomeia"
  assert.ok(r.stdout.endsWith(' ja existe. Nao sobrescrevo o AGENTS.md deste projeto.\n' +
    'Ele pode ser trabalho de meses. Para substituir, renomeie o atual e rode de novo.\n'), r.stdout);
  assert.strictEqual(r.stdout.indexOf('decisao do dono'), -1, r.stdout);
});

test('agents-md: sem projeto.json para com erro legivel', (t) => {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn vazio-'));
  t.after(() => fs.rmSync(raiz, { recursive: true, force: true }));
  const r = rodar(raiz, ['--respostas', respostasEmArquivo(raiz), '--gravar']);
  assert.strictEqual(r.status, 1);
  assert.ok(r.stdout.includes('init'), r.stdout);
});

test('agents-md: sem respostas o gerador recusa e nomeia a fatia que falta', (t) => {
  const raiz = pastaComProjeto(t);
  const r = rodar(raiz, []);
  assert.strictEqual(r.status, 1, r.stdout);
  assert.ok(r.stdout.includes('RECUSADO'), r.stdout);
  assert.ok(r.stdout.includes('comoSeTrabalha'), r.stdout);
  assert.strictEqual(fs.existsSync(path.join(raiz, 'AGENTS.md')), false);
});

// A4-10 (pedido 12, microcopy): o RECUSADO dizia "nao passou no validador" e nao dizia onde corrigir.
test('A4-10: o RECUSADO diz o que houve, sem "validador", e onde corrigir', (t) => {
  const raiz = pastaComProjeto(t);
  const sem = rodar(raiz, []);
  assert.strictEqual(sem.status, 1, sem.stdout);
  assert.ok(sem.stdout.startsWith('RECUSADO: o AGENTS.md gerado tem pendencias, e nada foi gravado:\n'), sem.stdout);
  assert.ok(!sem.stdout.includes('validador'), sem.stdout);
  assert.ok(sem.stdout.endsWith('Passe as respostas com --respostas <arquivo.json>, uma chave por fatia' +
    ' (os nomes saem com --fatias).\n'), sem.stdout);
  const arq = respostasEmArquivo(raiz);
  const valores = JSON.parse(fs.readFileSync(arq, 'utf8'));
  valores.comoSeTrabalha = '';
  fs.writeFileSync(arq, JSON.stringify(valores), 'utf8');
  const com = rodar(raiz, ['--respostas', arq]);
  assert.strictEqual(com.status, 1, com.stdout);
  assert.ok(com.stdout.endsWith('Corrija ' + arq + ' e rode de novo.\n'), com.stdout);
});

// A4-gam-1 (pedido 12, borda+microcopy): `--respostas` sem valor caia calado no "sem respostas", e JSON quebrado
// saia como "nao consegui ler". Agora erro de uso que nomeia a flag, e a frase do lerRespostas do molde.js.
test('A4-gam-1: --respostas sem valor e erro de uso; JSON quebrado nao e "nao consegui ler"', (t) => {
  const raiz = pastaComProjeto(t);
  [['--respostas'], ['--respostas', ''], ['--respostas', '--gravar']].forEach((args) => {
    const r = comum.nodeSync(process.execPath, [GERADOR].concat(args), { cwd: raiz, encoding: 'utf8', timeout: 60000 });
    assert.strictEqual(r.status, 1, args.join(' ') + ': ' + r.stdout + r.stderr);
    assert.ok(/--respostas pede um valor/.test(r.stdout) && /uso: gerar-agents-md\.js/.test(r.stdout), r.stdout);
    assert.strictEqual(fs.existsSync(path.join(raiz, 'AGENTS.md')), false, args.join(' ') + ': gravou');
  });
  fs.writeFileSync(path.join(raiz, 'quebrado.json'), '{"x": ', 'utf8');
  const r = comum.nodeSync(process.execPath, [GERADOR, '--respostas', 'quebrado.json'], { cwd: raiz, encoding: 'utf8', timeout: 60000 });
  assert.strictEqual(r.status, 1, r.stdout + r.stderr);
  assert.ok(/ERRO: quebrado\.json nao e JSON valido/.test(r.stdout), r.stdout);
});

// A4-gam-2 (pedido 12, estados): o write do AGENTS.md sem try saia em excecao crua, sem GRAVADO nem ERRO. O --require
// faz a gravacao falhar com EACCES no processo filho (a raiz do projeto nao tem pasta-mae que se possa trocar).
test('A4-gam-2: AGENTS.md que nao se grava sai com a causa e saida 1, sem excecao crua', (t) => {
  const raiz = pastaComProjeto(t);
  const falha = path.join(raiz, 'falha.js');
  fs.writeFileSync(falha, "const fs = require('fs'); const w = fs.openSync;\n" +
    "fs.openSync = function (p) { if (/AGENTS\.md$/.test(String(p))) { const e = new Error('negado'); " +
    "e.code = 'EACCES'; throw e; } return w.apply(fs, arguments); };\n", 'utf8');
  const r = comum.nodeSync(process.execPath, ['--require', falha, GERADOR, '--respostas', respostasEmArquivo(raiz), '--gravar'],
    { cwd: raiz, encoding: 'utf8', timeout: 60000 });
  assert.strictEqual(r.status, 1, r.stdout + r.stderr);
  assert.ok(/ERRO: nao consegui gravar .*AGENTS\.md \(sem permissao \(EACCES\)\)/.test(r.stdout), r.stdout);
  // A4-121: o passo nomeia a pasta, e nao so "conserte a pasta". A pasta vem do caminho que a linha ERRO imprimiu
  // (o process.cwd() do filho), e nao do raiz do teste: no macOS o cwd e /private/var e o mkdtemp da /var.
  const pasta = path.dirname(/ERRO: nao consegui gravar (.*AGENTS\.md) \(/.exec(r.stdout)[1]);
  assert.ok(r.stdout.endsWith('\nNada foi gravado: resolva a causa entre parenteses, na pasta ' + pasta +
    ' ou numa acima dela, e rode de novo.\n'), r.stdout);
  assert.strictEqual(/\n\s+at /.test(r.stderr), false, 'excecao crua: ' + r.stderr);
  assert.strictEqual(r.stdout.indexOf('GRAVADO'), -1, r.stdout);
});

// P6.1: o disco que enche no meio deixava o AGENTS.md pela metade com a frase "Nada foi gravado", e a rodada seguinte
// parava em "ja existe". A gravacao do gerador escreve num descritor (numero); o --require grava um pedaco e falha.
test('P6.1 gerador: a escrita que falha no meio nao deixa arquivo pela metade', (t) => {
  const raiz = pastaComProjeto(t);
  const falha = path.join(raiz, 'falha.js');
  fs.writeFileSync(falha, "const fs = require('fs'); const w = fs.writeFileSync;\n" +
    "fs.writeFileSync = function (p, c) { if (typeof p === 'number' && /^# /.test(c)) { fs.writeSync(p, c.slice(0, 20)); " +
    "const e = new Error('cheio'); e.code = 'ENOSPC'; throw e; } return w.apply(fs, arguments); };\n", 'utf8');
  const r = comum.nodeSync(process.execPath, ['--require', falha, GERADOR, '--respostas', respostasEmArquivo(raiz), '--gravar'],
    { cwd: raiz, encoding: 'utf8', timeout: 60000 });
  assert.strictEqual(r.status, 1, r.stdout + r.stderr);
  assert.ok(/ERRO: nao consegui gravar .*ENOSPC.*\nNada foi gravado: /.test(r.stdout), r.stdout + r.stderr);
  assert.strictEqual(fs.existsSync(path.join(raiz, 'AGENTS.md')), false, 'ficou um pedaco');
});

/** Troca funcoes do fs, pede a gravacao ao gerador neste processo, confere que ele sai com 1 e devolve o que disse. O fs volta antes de
 *  qualquer assercao: a limpeza da pasta do teste usa o rmSync de verdade. */
function gravarComFalha(alvo, trocas) {
  const originais = {};
  const escrever = process.stdout.write;
  const saidas = [];
  let dito = '';
  for (const nome of Object.keys(trocas)) { originais[nome] = fs[nome]; fs[nome] = trocas[nome](fs[nome]); }
  process.stdout.write = function (m) { dito += m; return true; };
  try { require('../scripts/lib/gerador.js').criar(function (c) { saidas.push(c); }).gravarOuSai(alvo, 'texto'); } finally {
    process.stdout.write = escrever;
    Object.assign(fs, originais);
  }
  assert.deepStrictEqual(saidas, [1], 'a falha tem de sair com 1, uma vez');
  return dito;
}
function falhar(codigo) { throw Object.assign(new Error('falha de ensaio'), { code: codigo }); }

// A limpeza tambem pode falhar (no Windows, outro programa segura o arquivo): a frase nao pode dizer "Nada foi gravado".
test('P6.1 gerador: o pedaco que nem a limpeza apaga e dito, com o que fazer', (t) => {
  const alvo = path.join(pastaComProjeto(t), 'AGENTS.md');
  const dito = gravarComFalha(alvo, {
    writeFileSync: function (escrita) {
      return function (p) { return typeof p === 'number' ? falhar('ENOSPC') : escrita.apply(fs, arguments); };
    },
    unlinkSync: function () { return function () { falhar('EBUSY'); }; }
  });
  assert.match(dito, /ENOSPC[^]*\nFicou um pedaco nesse arquivo: apague-o, e resolva a causa/);
  assert.doesNotMatch(dito, /Nada foi gravado/);
  assert.strictEqual(fs.existsSync(alvo), true, 'a frase fala de um arquivo que nao esta la');
});

test('P6.1 gerador: o fechamento que falha tambem apaga o arquivo', (t) => {
  const alvo = path.join(pastaComProjeto(t), 'AGENTS.md');
  const dito = gravarComFalha(alvo, { closeSync: function (fechar) { return function (n) { fechar(n); falhar('EIO'); }; } });
  assert.match(dito, /EIO[^]*\nNada foi gravado: /);
  assert.strictEqual(fs.existsSync(alvo), false, 'ficou o arquivo');
});

test('P6.1 gerador: projeto.json que nao se le sai com o aviso dele, nao com "nao achei"', (t) => {
  const raiz = pastaComProjeto(t);
  fs.writeFileSync(path.join(raiz, '.claude', 'sworn', 'projeto.json'), '{"x": ', 'utf8');
  const r = comum.nodeSync(process.execPath, [GERADOR], { cwd: raiz, encoding: 'utf8', timeout: 60000 });
  assert.strictEqual(r.status, 1, r.stdout + r.stderr);
  assert.ok(/^ERRO: sworn: \.claude\/sworn\/projeto\.json existe mas nao se le/.test(r.stdout), r.stdout);
});

test('P6.1 gerador: molde que nao se le sai com a causa, sem excecao crua', () => {
  const saidas = [];
  const g = require('../scripts/lib/gerador.js').criar(function (c) { saidas.push(c); });
  const escrever = process.stdout.write;
  let dito = '';
  process.stdout.write = function (m) { dito += m; return true; };
  try { g.lerMolde('nao-existe.md'); } finally { process.stdout.write = escrever; }
  assert.deepStrictEqual(saidas, [1]);
  assert.match(dito, /^ERRO: nao consegui ler o molde .*nao-existe\.md \(.*ENOENT.*\)\.\n.*reinstale o plugin\.\n$/);
});

// A4-gam-3 (pedido 12, R2 da A4, estados - a classe do A4-gsk-3): o AGENTS.md que aparece entre o existsSync e o write
// era sobrescrito (flag 'w'). O --require faz o existsSync nao ver o AGENTS.md que ja esta la.
test('A4-gam-3: AGENTS.md que aparece entre a conferencia e a escrita nao e sobrescrito', (t) => {
  const raiz = pastaComProjeto(t);
  const alvo = path.join(raiz, 'AGENTS.md');
  fs.writeFileSync(alvo, 'trabalho de meses\n', 'utf8');
  const cego = path.join(raiz, 'cego.js');
  fs.writeFileSync(cego, "const fs = require('fs'); const e = fs.existsSync;\n" +
    "fs.existsSync = function (p) {\n  return /AGENTS\.md$/.test(String(p)) ? false : e.apply(fs, arguments);\n};\n",
    'utf8');
  const r = comum.nodeSync(process.execPath, ['--require', cego, GERADOR, '--respostas', respostasEmArquivo(raiz), '--gravar'],
    { cwd: raiz, encoding: 'utf8', timeout: 60000 });
  assert.strictEqual(r.status, 1, r.stdout + r.stderr);
  assert.ok(/\(ja existe \(EEXIST\)\)/.test(r.stdout), r.stdout);
  assert.strictEqual(fs.readFileSync(alvo, 'utf8'), 'trabalho de meses\n', 'sobrescreveu');
});
