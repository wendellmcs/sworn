'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const aud = require('../scripts/lib/auditoria.js');
const frases = require('../scripts/lib/frases-sem-ganho.js');
const comum = require('./lib/comum.js');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'auditar.js');

// F1a (D828): sem --transcricao, o auditar.js procura a conversa da sessao do ambiente (CLAUDE_CODE_SESSION_ID) na
// pasta de config. Rodando dentro de uma sessao real, ele le a conversa inteira e as dos subagentes (centenas de MB),
// e um teste levava de 144 a 288 s. O teste roda isolado: sem a sessao e com uma pasta de config vazia, pelo
// `comum.rodar` (F1e), que tambem poe prazo no processo.

// ---------------------------------------------------------------- memoria (item 3 da 0.3.4, D288)
// Fixture em pasta temporaria criada pelo teste. Nunca o MEMORY.md real.

function pasta(nome) {
  return comum.pasta('auditoria-' + nome);
}

/** Grava um MEMORY.md de brinquedo e devolve o caminho (Buffer ou texto, sem tocar em mais nada). */
function memoria(dir, conteudo) {
  const alvo = path.join(dir, 'MEMORY.md');
  fs.writeFileSync(alvo, conteudo);
  return alvo;
}

/** n linhas, cada uma com `largura` caracteres ASCII, todas terminadas em \n. */
function linhas(n, largura) {
  const out = [];
  for (let i = 0; i < n; i++) out.push('x'.repeat(largura));
  return out.join('\n') + '\n';
}

test('auditoria: duas skills com o mesmo gatilho sao apontadas', () => {
  const r = aud.sobreposicoes([
    { nome: 'revisar', descricao: 'Use quando for revisar codigo antes de fechar' },
    { nome: 'code-review', descricao: 'Use quando precisar revisar codigo do diff' },
    { nome: 'deploy', descricao: 'Use quando for publicar em producao' }
  ]);
  assert.strictEqual(r.length, 1);
  assert.ok(r[0].termos.includes('revisar'));
});

// A6-07: a description em YAML de bloco (`>-`, `|`) virava o proprio `>-`, e a skill sumia do cruzamento
test('A6-07: a descricao em YAML de bloco e lida inteira, e a skill entra na sobreposicao', () => {
  assert.strictEqual(aud.descricaoDe('---\nname: a\ndescription: >-\n  Use quando for revisar\n  codigo antes de fechar\n' +
    'outro: 1\n---\n'), 'Use quando for revisar codigo antes de fechar');
  assert.strictEqual(aud.descricaoDe('description: |\r\n  linha um\r\n\r\n  linha dois\r\n---'), 'linha um linha dois');
  assert.strictEqual(aud.descricaoDe('description: "entre aspas"'), 'entre aspas');
  assert.strictEqual(aud.descricaoDe('description: simples'), 'simples');
  assert.strictEqual(aud.descricaoDe('name: sem descricao'), '');
  // o escalar simples em varias linhas, o indicador com digito ou comentario, o bloco vazio e as aspas simples
  assert.strictEqual(aud.descricaoDe('description:\n  revisa o diff\n  antes do commit\nname: x'),
    'revisa o diff antes do commit');
  assert.strictEqual(aud.descricaoDe('description: revisa o diff\n  antes do commit\n---'), 'revisa o diff antes do commit');
  assert.strictEqual(aud.descricaoDe('description: >2\n  texto\n'), 'texto');
  assert.strictEqual(aud.descricaoDe('description: >- # nota\n  texto\n'), 'texto');
  assert.strictEqual(aud.descricaoDe('description: >\n  a\n  b\n'), 'a b');
  assert.strictEqual(aud.descricaoDe('description: >-\n---\n'), '');
  assert.strictEqual(aud.descricaoDe("description: 'it''s x'"), "it's x");
  // o comentario depois do fecho da aspa e a aspa que segue na linha de baixo
  assert.strictEqual(aud.descricaoDe('description: "revisa o diff" # gerado\n'), 'revisa o diff');
  assert.strictEqual(aud.descricaoDe("description: 'a b' # c\n"), 'a b');
  assert.strictEqual(aud.descricaoDe('description: "revisa\n  o diff"\nname: x\n'), 'revisa o diff');
  assert.strictEqual(aud.descricaoDe('description: "a # b"\n'), 'a # b');
  assert.strictEqual(aud.descricaoDe('description: "a" # diz "b"\n'), 'a');
  // o comentario depois do escalar simples sai; o `#` colado no texto fica; o escape da dupla vira o caractere
  assert.strictEqual(aud.descricaoDe('description: revisa o diff # gerado\n'), 'revisa o diff');
  assert.strictEqual(aud.descricaoDe('description: C#x\n'), 'C#x');
  assert.strictEqual(aud.descricaoDe('description: # nada\n  revisa\n'), 'revisa');
  assert.strictEqual(aud.descricaoDe('description: "revisa\\to \\"diff\\" \\u00e9 \\\\"\n'), 'revisa\to "diff" é \\');
  const dir = pasta('bloco');
  try {
    const skill = (nome, cabeca) => {
      fs.mkdirSync(path.join(dir, '.claude', 'skills', nome), { recursive: true });
      fs.writeFileSync(path.join(dir, '.claude', 'skills', nome, 'SKILL.md'), '---\nname: ' + nome + '\n' + cabeca + '---\n\nx\n');
    };
    skill('revisar', 'description: >-\n  Use quando for revisar codigo\n  antes de fechar\n');
    skill('code-review', 'description: Use quando precisar revisar codigo do diff\n');
    const r = aud.auditar(dir, {});
    assert.strictEqual(r.sobreposicoes.length, 1, JSON.stringify(r.sobreposicoes));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('auditoria: skills sem termo em comum nao sao apontadas', () => {
  assert.strictEqual(aud.sobreposicoes([
    { nome: 'a', descricao: 'Use quando for publicar em producao' },
    { nome: 'b', descricao: 'Use quando precisar desenhar um grafico' }
  ]).length, 0);
});

test('auditoria: palavra vazia nao conta como sobreposicao', () => {
  assert.strictEqual(aud.sobreposicoes([
    { nome: 'a', descricao: 'Use quando o usuario pedir para fazer uma coisa no projeto' },
    { nome: 'b', descricao: 'Use quando o usuario pedir para ver outra coisa no projeto' }
  ]).length, 0);
});

// D396/D398 (#10a): o unico "sim" da bateria da 2b-1 (descricoes de la; o nome do workspace trocado).
test('auditoria: #10a - padrao x padrao-aaa (o "sim" da bateria) segue apontado, mesmo so com as duas skills', () => {
  const r = aud.sobreposicoes([
    { nome: 'padrao', descricao: 'Manual de execucao portatil para qualquer projeto. Use no inicio de toda tarefa que nao seja conversa pura - implementar, corrigir bug, planejar, revisar, auditar, mexer em UI, escrever doc, versionar, publicar, executar plano longo. Define a marcha de rigor (Rapida/Padrao/AAA), as lentes de inspecao (nove de codigo e oito de tela), o loop de julgamento cego com teto de rondas, os gatilhos contaveis de troca de chat, o formato obrigatorio de decisao do dono e o que um "pronto" precisa provar.' },
    { nome: 'padrao-aaa', descricao: 'Manual de execucao obrigatorio deste workspace. Use no inicio de toda tarefa que nao seja conversa pura - implementar, corrigir bug, planejar, revisar, auditar, mexer em UI/CSS, escrever doc, versionar, publicar, executar plano longo. Define a marcha de rigor (Rapida/Padrao/AAA), o roteamento de agentes por custo, os oito portoes de qualidade visual e de codigo, o loop de inspecao cega com teto de rondas, os gatilhos contaveis de troca de chat e o formato obrigatorio de decisao do dono.' }
  ]);
  assert.strictEqual(r.length, 1);
  assert.ok(r[0].termos.length >= 20, 'termos em comum: ' + r[0].termos.length);
});

test('auditoria: #10a - 2 termos em comum com Jaccard baixo (< 0,20) nao sao sobreposicao', () => {
  // a = {revisar, codigo, fechar, sprint, tarefa, prazo}; b = os mesmos 2 + {gerar, grafico, barras, legenda, eixos}
  // comuns 2, todos 11: Jaccard 0,18, abaixo do corte de 0,20 (hoje 1 termo bastava para apontar).
  assert.strictEqual(aud.sobreposicoes([
    { nome: 'a', descricao: 'revisar codigo fechar sprint tarefa prazo' },
    { nome: 'b', descricao: 'revisar codigo gerar grafico barras legenda eixos' }
  ]).length, 0);
  // o mesmo par sem o termo a mais: 2/10 = 0,20, no corte, e apontado
  assert.strictEqual(aud.sobreposicoes([
    { nome: 'a', descricao: 'revisar codigo fechar sprint tarefa prazo' },
    { nome: 'b', descricao: 'revisar codigo gerar grafico barras legenda' }
  ]).length, 1);
});

test('auditoria: #10a - 1 termo em comum nao e sobreposicao, nem com Jaccard alto', () => {
  assert.strictEqual(aud.sobreposicoes([
    { nome: 'a', descricao: 'revisar' },
    { nome: 'b', descricao: 'revisar' }
  ]).length, 0);
});

test('auditoria: mesmo gatilho com acoes diferentes e contradicao', () => {
  const r = aud.contradicoes([
    { gatilho: 'ao fechar tarefa', acao: 'colar a saida do comando' },
    { gatilho: 'ao fechar tarefa', acao: 'resumir sem colar saida' },
    { gatilho: 'ao editar', acao: 'rodar git status' }
  ]);
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].acoes.length, 2);
});

test('auditoria: mesmo gatilho com a MESMA acao e duplicata, nao contradicao', () => {
  const r = aud.contradicoes([
    { gatilho: 'ao editar', acao: 'rodar git status' },
    { gatilho: 'ao editar', acao: 'rodar git status' }
  ]);
  assert.strictEqual(r.length, 0);
});

test('auditoria: gatilho comparado sem caixa e sem acento sobrando', () => {
  const r = aud.contradicoes([
    { gatilho: 'Ao Fechar Tarefa', acao: 'x' },
    { gatilho: 'ao fechar tarefa', acao: 'y' }
  ]);
  assert.strictEqual(r.length, 1);
});

// D1043: "voce e um especialista" e "revise a cada passo" custam contexto em toda sessao; a auditoria os aponta, com a linha
test('auditoria D1043: aponta a persona e o ritual a cada passo, e deixa em paz a citacao, a negacao e a regra com gatilho', () => {
  const achar = (l) => frases.achar([{ arquivo: 'CLAUDE.md', texto: l }]).map((x) => x.tipo);
  for (const l of ['Você é um especialista em React.', 'Voce e uma engenheira senior de software com 20 anos de experiencia', 'Aja como um arquiteto experiente.',
    'You are a world-class senior engineer.', "You're an expert in TypeScript", 'Act as an expert reviewer.', '- You are the best programmer in the world']) {
    assert.deepStrictEqual(achar(l), ['persona'], l);
  }
  for (const l of ['Revise tudo a cada passo.', 'Verifique seu trabalho depois de cada etapa', 'Double-check your work after every step.', 'review the code after each change',
    'Seja extremamente cuidadoso.', 'Be extra careful.', 'Pense passo a passo.', 'Think step by step.']) {
    assert.deepStrictEqual(achar(l), ['ritual'], l);
  }
  for (const l of ['nunca escreva "você é um especialista" no prompt', 'Nao use persona do tipo voce e um especialista', "Don't add 'you are an expert' lines", 'voce e um subagente: devolva JSON',
    'You are an inspector. You receive two artifacts', 'ao fechar tarefa -> rodar os testes', 'The user is an expert in SQL', 'antes do commit, revise o diff', 'cada passo do plano leva um comando', '']) {
    assert.deepStrictEqual(achar(l), [], l);
  }
  // a linha certa, o trecho curto, e o bloco de codigo fora
  const r = frases.achar([{ arquivo: 'a.md', texto: '# A\r\n\n```\nyou are an expert\n```\nYou are an expert ' + 'x'.repeat(400) }, null, { arquivo: 'b.md' }]);
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].arquivo, 'a.md');
  assert.strictEqual(r[0].linha, 6);
  assert.ok(r[0].trecho.length <= 120, r[0].trecho);
  assert.deepStrictEqual(frases.achar(null), []);
});

test('auditoria D1043: le o CLAUDE.md, o AGENTS.md, as regras, as skills e os agentes do projeto', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aud-frase-'));
  try {
    for (const rel of ['CLAUDE.md', 'AGENTS.md', '.claude/sworn/regras.md', '.claude/skills/z/SKILL.md', '.claude/agents/rev.md']) {
      fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
      fs.writeFileSync(path.join(dir, rel), 'titulo\nYou are an expert.\n');
    }
    const r = aud.auditar(dir, { fontesCanonicas: ['CLAUDE.md'] });
    assert.deepStrictEqual(r.frasesSemGanho.map((x) => x.arquivo + ':' + x.linha).sort(),
      ['.claude/agents/rev.md:2', '.claude/skills/z/SKILL.md:2', '.claude/sworn/regras.md:2', 'AGENTS.md:2', 'CLAUDE.md:2']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('memoria: arquivo abaixo dos dois limites cabe inteiro e nada fica de fora', () => {
  const dir = pasta('abaixo');
  try {
    // 71 linhas terminadas em \n = 71 linhas, nao 72 (a linha vazia depois do ultimo \n nao e linha).
    const texto = linhas(71, 9);
    const m = aud.medirMemoria(memoria(dir, texto));
    assert.strictEqual(m.medida, true);
    assert.strictEqual(m.linhas, 71);
    assert.strictEqual(m.bytes, 71 * 10);
    assert.strictEqual(m.cabe, true);
    assert.strictEqual(m.primeiro, null);
    assert.deepStrictEqual(m.foraDaCarga, { linhas: 0, bytes: 0 });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('memoria: fronteira exata (200 linhas, 25.000 bytes) ainda cabe; uma a mais nao', () => {
  const dir = pasta('fronteira');
  try {
    // 200 linhas de 124 chars + \n = 25.000 bytes exatos.
    const no = aud.medirMemoria(memoria(dir, linhas(200, 124)));
    assert.strictEqual(no.bytes, 25000);
    assert.strictEqual(no.linhas, 200);
    assert.strictEqual(no.cabe, true);
    assert.deepStrictEqual(no.foraDaCarga, { linhas: 0, bytes: 0 });
    const alem = aud.medirMemoria(memoria(dir, linhas(201, 1)));
    assert.strictEqual(alem.cabe, false);
    assert.strictEqual(alem.foraDaCarga.linhas, 1);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('memoria: acima de 200 linhas diz quantas ficam de fora, e que foram as linhas que vieram primeiro', () => {
  const dir = pasta('linhas');
  try {
    const m = aud.medirMemoria(memoria(dir, linhas(250, 1)));
    assert.strictEqual(m.linhas, 250);
    assert.strictEqual(m.bytes, 500);
    assert.strictEqual(m.cabe, false);
    assert.strictEqual(m.primeiro, 'linhas');
    // 0.3.5 (H): as duas medidas saem do mesmo corte; cortou por linhas, os bytes de fora sao os da linha 201 em diante (500 - 400).
    assert.deepStrictEqual(m.foraDaCarga, { linhas: 50, bytes: 100 });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('memoria: acima de 25.000 bytes com menos de 200 linhas diz quantos bytes ficam de fora', () => {
  const dir = pasta('bytes');
  try {
    const m = aud.medirMemoria(memoria(dir, linhas(50, 600)));
    assert.strictEqual(m.linhas, 50);
    assert.strictEqual(m.bytes, 50 * 601);
    assert.strictEqual(m.cabe, false);
    assert.strictEqual(m.primeiro, 'bytes');
    // 0.3.5 (H): cortou por bytes, as linhas de fora sao as que nao cabem inteiras: 41 cabem, a 42a e cortada no meio (50 - 41).
    assert.deepStrictEqual(m.foraDaCarga, { linhas: 9, bytes: 50 * 601 - 25000 });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('memoria: estourando os dois, "primeiro" e o limite que corta antes', () => {
  const dir = pasta('ambos');
  try {
    // 300 linhas de 100 bytes: a linha 201 comeca no byte 20.200 (antes de 25.000) -> linhas primeiro.
    const a = aud.medirMemoria(memoria(dir, linhas(300, 100)));
    assert.strictEqual(a.primeiro, 'linhas');
    // 0.3.5 (H): cortou por linhas -> bytes de fora = os da linha 201 (byte 20.200) em diante.
    assert.deepStrictEqual(a.foraDaCarga, { linhas: 100, bytes: 300 * 101 - 20200 });
    // 300 linhas de 200 bytes: a linha 201 comeca no byte 40.200 (depois de 25.000) -> bytes primeiro.
    const b = aud.medirMemoria(memoria(dir, linhas(300, 200)));
    assert.strictEqual(b.primeiro, 'bytes');
    // 0.3.5 (H): cortou por bytes -> cabem 124 linhas inteiras nos 25.000 bytes; as outras 176 ficam de fora.
    assert.deepStrictEqual(b.foraDaCarga, { linhas: 300 - 124, bytes: 300 * 201 - 25000 });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('memoria: maior linha traz o numero (base 1) e os bytes UTF-8, nao os caracteres', () => {
  const dir = pasta('maior');
  try {
    // linha 3 = a, c-cedilha, a-til, o (4 caracteres, 6 bytes em UTF-8); as outras tem 3, 2 e 1 byte.
    const m = aud.medirMemoria(memoria(dir, Buffer.from('abc\nde\na\u00e7\u00e3o\nf\n', 'utf8')));
    assert.strictEqual(m.linhas, 4);
    assert.deepStrictEqual(m.maiorLinha, { numero: 3, bytes: 6 });
    assert.strictEqual(m.bytes, 4 + 3 + 7 + 2);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('memoria: CRLF, sem \\n final e arquivo vazio contam certo', () => {
  const dir = pasta('bordas');
  try {
    const crlf = aud.medirMemoria(memoria(dir, 'a\r\nbb\r\nccc\r\n'));
    assert.strictEqual(crlf.linhas, 3);
    assert.strictEqual(crlf.bytes, 12, 'o \\r conta nos bytes do arquivo');
    assert.deepStrictEqual(crlf.maiorLinha, { numero: 3, bytes: 3 }, 'o \\r nao conta na linha');
    const semFinal = aud.medirMemoria(memoria(dir, 'a\nb'));
    assert.strictEqual(semFinal.linhas, 2);
    const vazio = aud.medirMemoria(memoria(dir, ''));
    assert.strictEqual(vazio.medida, true);
    assert.strictEqual(vazio.linhas, 0);
    assert.strictEqual(vazio.cabe, true);
    assert.deepStrictEqual(vazio.maiorLinha, { numero: 0, bytes: 0 });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('memoria: os limites e a leitura de "25 KB" vao declarados na propria saida', () => {
  const dir = pasta('declara');
  try {
    const m = aud.medirMemoria(memoria(dir, linhas(3, 3)));
    assert.strictEqual(m.limite.linhas, 200);
    assert.strictEqual(m.limite.bytes, 25000);
    assert.ok(/25\.000/.test(m.limite.nota) && /25\.600/.test(m.limite.nota),
      'a nota tem de dizer que 25 KB foi lido como 25.000 e que podia ser 25.600: ' + m.limite.nota);
    assert.ok(/memory\.md/.test(m.limite.fonte), 'a fonte (doc oficial) vai ao lado do numero');
    assert.ok(m.metodo.length > 0, 'numero sem metodo e opiniao');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('memoria: sem caminho diz "nao medida" e a causa, nunca some calada', () => {
  for (const vazio of [undefined, null, '']) {
    const m = aud.medirMemoria(vazio);
    assert.strictEqual(m.medida, false);
    assert.strictEqual(m.causa, 'sem-caminho');
    assert.ok(/nao medida/.test(m.motivo) && /--memoria/.test(m.motivo), m.motivo);
    assert.strictEqual(m.linhas, undefined, 'nao medida nao inventa numero');
  }
});

test('memoria: caminho que nao se le diz "nao medida" com o codigo do erro', () => {
  const dir = pasta('ilegivel');
  try {
    const falta = path.join(dir, 'nao-existe', 'MEMORY.md');
    const m = aud.medirMemoria(falta);
    assert.strictEqual(m.medida, false);
    assert.strictEqual(m.causa, 'ENOENT');
    assert.strictEqual(m.caminho, falta);
    assert.ok(/nao medida/.test(m.motivo) && /ENOENT/.test(m.motivo), m.motivo);
    // T4: o aviso diz o proximo passo, na mesma frase
    assert.ok(/confira o caminho passado em --memoria/.test(m.motivo), m.motivo);
    // pasta no lugar do arquivo: outro codigo, mesma regra.
    const pastaNoLugar = aud.medirMemoria(dir);
    assert.strictEqual(pastaNoLugar.medida, false);
    assert.ok(/^E[A-Z]+$/.test(pastaNoLugar.causa), pastaNoLugar.causa);
    assert.notStrictEqual(pastaNoLugar.causa, 'ENOENT');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('memoria: o teto de 200 e o mesmo com e sem memoria (ela nao soma)', () => {
  const dir = pasta('teto');
  try {
    fs.mkdirSync(path.join(dir, '.claude', 'skills', 'zelador'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.claude', 'skills', 'zelador', 'SKILL.md'),
      '---\nname: zelador\ndescription: varre a casa\n---\n\n- um item\n- outro item\n');
    // memoria cheia de itens de lista: se somasse no teto, o total mudaria.
    const arq = memoria(dir, '- item\n'.repeat(300));
    const sem = aud.auditar(dir, {});
    const com = aud.auditar(dir, {}, { memoria: arq });
    assert.deepStrictEqual(com.peso, sem.peso);
    assert.strictEqual(com.peso.total, 2);
    assert.strictEqual(com.peso.estourou, false);
    assert.strictEqual(com.memoria.medida, true);
    assert.strictEqual(com.memoria.linhas, 300);
    assert.strictEqual(sem.memoria.medida, false, 'sem o argumento a chave existe e diz nao medida');
    assert.ok(!com.peso.porArquivo.some(function (p) { return /MEMORY/.test(p.arquivo); }));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('memoria: auditar.js --memoria mede; sem o argumento, ou com ele vazio, diz nao medida', () => {
  const dir = pasta('cli');
  try {
    const arq = memoria(dir, linhas(10, 4));
    const rodar = function (args) {
      const r = comum.rodar(SCRIPT, args, { cwd: dir });
      assert.strictEqual(r.status, 0, r.stderr);
      return JSON.parse(r.stdout);
    };
    const com = rodar(['--memoria', arq]);
    assert.strictEqual(com.memoria.medida, true);
    assert.strictEqual(com.memoria.linhas, 10);
    // caminho relativo e resolvido contra a pasta do processo
    assert.strictEqual(rodar(['--memoria', 'MEMORY.md']).memoria.linhas, 10);
    const sem = rodar([]);
    assert.strictEqual(sem.memoria.medida, false);
    assert.strictEqual(sem.memoria.causa, 'sem-caminho');
    const semValor = rodar(['--memoria']);
    assert.strictEqual(semValor.memoria.medida, false);
    assert.strictEqual(semValor.memoria.causa, 'sem-caminho');
    const falta = rodar(['--memoria', path.join(dir, 'nada.md')]);
    assert.strictEqual(falta.memoria.causa, 'ENOENT');
    assert.deepStrictEqual(com.peso, sem.peso, 'o peso nao muda com a memoria');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------------------------------------------------------------- 0.3.5 T3: a auditoria que nao cala
// Cada teste abaixo foi escrito antes da mudanca e visto falhar contra o codigo da 0.3.4.

function regrasMd(dir, conteudo) {
  const alvo = path.join(dir, '.claude', 'sworn', 'regras.md');
  fs.mkdirSync(path.dirname(alvo), { recursive: true });
  fs.writeFileSync(alvo, conteudo);
  return alvo;
}

/** Roda `fn` com fs.readFileSync trocado por uma versao que falha com `codigo` so para o MEMORY.md. */
function comLeituraQueFalha(codigo, fn) {
  const original = fs.readFileSync;
  fs.readFileSync = function (p) {
    if (/MEMORY\.md$/.test(String(p))) { const e = new Error(codigo); e.code = codigo; throw e; }
    return original.apply(fs, arguments);
  };
  try { return fn(); } finally { fs.readFileSync = original; }
}

test('regras (A): regras.md lido diz lidas e o total; contradicoes segue existindo', () => {
  const dir = pasta('regras-lidas');
  try {
    regrasMd(dir, '- ao fechar tarefa -> colar a saida\n- ao fechar tarefa -> resumir\n- ao editar -> rodar git status\nprosa solta -> sem item de lista\n');
    const r = aud.auditar(dir, {});
    assert.deepStrictEqual(r.regras, { lidas: true, total: 3 });
    assert.strictEqual(r.contradicoes.length, 1);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('regras (A): sem regras.md diz "nao lidas" com ENOENT e o motivo, sem ser erro', () => {
  const dir = pasta('regras-ausente');
  try {
    const r = aud.auditar(dir, {});
    assert.strictEqual(r.regras.lidas, false);
    assert.strictEqual(r.regras.causa, 'ENOENT');
    assert.ok(/regras\.md/.test(r.regras.motivo), r.regras.motivo);
    assert.ok(!/erro/i.test(r.regras.motivo), 'ausencia nao e erro: ' + r.regras.motivo);
    // T4 (ronda 1, microcopy): o motivo diz o que fazer, nao so o que nao rodou.
    assert.ok(/\/sworn:init/.test(r.regras.motivo), 'faltou dizer o que fazer: ' + r.regras.motivo);
    assert.deepStrictEqual(r.contradicoes, []);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('regras (A): regras.md que existe e nao se le diz "nao lidas" com o codigo, e nao vira "nenhuma contradicao" calada', () => {
  const dir = pasta('regras-ilegivel');
  try {
    // uma pasta no lugar do arquivo: existe, e nao se le (EISDIR, nao ENOENT)
    fs.mkdirSync(path.join(dir, '.claude', 'sworn', 'regras.md'), { recursive: true });
    const r = aud.auditar(dir, {});
    assert.strictEqual(r.regras.lidas, false);
    assert.strictEqual(r.regras.causa, 'EISDIR');
    assert.ok(/EISDIR/.test(r.regras.motivo) && /regras\.md/.test(r.regras.motivo), r.regras.motivo);
    assert.ok(/rode \/sworn:audit de novo/.test(r.regras.motivo), 'faltou dizer o que fazer: ' + r.regras.motivo);
    assert.deepStrictEqual(r.contradicoes, []);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('regras (A): auditar.js tambem traz a chave regras', () => {
  const dir = pasta('regras-cli');
  try {
    regrasMd(dir, '- ao editar -> rodar git status\n');
    const r = comum.rodar(SCRIPT, [], { cwd: dir });
    assert.strictEqual(r.status, 0, r.stderr);
    assert.deepStrictEqual(JSON.parse(r.stdout).regras, { lidas: true, total: 1 });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// H6e4 (15.0, §5.6): o /sworn:audit mede o aproveitamento por lente; a rodada automatica, nao
test('aproveitamento (H6e4): auditar.js soma o porLente dos fechada.json do projeto', () => {
  const dir = pasta('aproveitamento-cli');
  try {
    const base = path.join(dir, '.claude', 'sworn', 'revisao', 'src__a.js');
    fs.mkdirSync(base, { recursive: true });
    fs.writeFileSync(path.join(base, 'fechada.json'), JSON.stringify({ ronda: 2, aprovado: true,
      porLente: { correcao: { corrigidos: 1, refutados: 1, descartados: 0, abertos: 0 } } }), 'utf8');
    const r = comum.rodar(SCRIPT, [], { cwd: dir });
    assert.strictEqual(r.status, 0, r.stderr);
    assert.deepStrictEqual(JSON.parse(r.stdout).aproveitamento, { revisoes: 1, semMedida: 0, ilegiveis: 0,
      porLente: { correcao: { corrigidos: 1, refutados: 1, descartados: 0, abertos: 0, aproveitamento: 0.5 } } });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('aproveitamento (H6e4): se a soma lancar, so essa chave sai como nao medida e o relatorio segue', () => {
  const apr = require('../scripts/lib/aproveitamento.js');
  const original = apr.somar;
  const dir = pasta('aproveitamento-quebra');
  apr.somar = function () { throw new Error('soma quebrada simulada'); };
  try {
    const rel = aud.auditar(dir, {}, { aproveitamento: true });
    assert.strictEqual(rel.aproveitamento.medido, false, JSON.stringify(rel.aproveitamento));
    assert.match(rel.aproveitamento.motivo, /^nao medido: .*soma quebrada simulada/, rel.aproveitamento.motivo);
    assert.ok(rel.memorias && rel.injetado !== undefined, 'o resto do relatorio saiu');
  } finally {
    apr.somar = original;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('memoria (F): a dica do erro depende do codigo (caminho, pasta, permissao)', () => {
  const dir = pasta('dica');
  try {
    const enoent = aud.medirMemoria(path.join(dir, 'nada', 'MEMORY.md'));
    assert.ok(/confira o caminho/.test(enoent.motivo), enoent.motivo);
    const pastaNoLugar = aud.medirMemoria(dir);
    assert.strictEqual(pastaNoLugar.causa, 'EISDIR');
    assert.ok(/e uma pasta/.test(pastaNoLugar.motivo) && /passe o arquivo/.test(pastaNoLugar.motivo), pastaNoLugar.motivo);
    assert.ok(!/confira o caminho/.test(pastaNoLugar.motivo), 'pasta nao e "caminho errado": ' + pastaNoLugar.motivo);
    for (const codigo of ['EACCES', 'EPERM']) {
      const m = comLeituraQueFalha(codigo, function () { return aud.medirMemoria(path.join(dir, 'MEMORY.md')); });
      assert.strictEqual(m.causa, codigo);
      assert.ok(/permissao/.test(m.motivo), codigo + ': ' + m.motivo);
      assert.ok(!/confira o caminho/.test(m.motivo), codigo + ' nao e caminho errado: ' + m.motivo);
    }
    const enotdir = comLeituraQueFalha('ENOTDIR', function () { return aud.medirMemoria(path.join(dir, 'MEMORY.md')); });
    assert.ok(/confira o caminho/.test(enotdir.motivo), enotdir.motivo);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('memoria (G): opcoes.memoria que nao e texto vira "nao medida" com caminho-invalido, nunca o caminho "true"', () => {
  const dir = pasta('naotexto');
  try {
    // um arquivo chamado "true" na pasta: se true virasse o caminho, ele seria lido e medido
    fs.writeFileSync(path.join(dir, 'true'), 'x\n');
    for (const invalido of [true, 5, {}, ['MEMORY.md']]) {
      const m = aud.auditar(dir, {}, { memoria: invalido }).memoria;
      assert.strictEqual(m.medida, false, JSON.stringify(invalido));
      assert.strictEqual(m.causa, 'caminho-invalido', JSON.stringify(invalido));
      assert.ok(/nao medida/.test(m.motivo) && /--memoria/.test(m.motivo), m.motivo);
    }
    // o que ja valia segue valendo: vazio = sem-caminho, texto = mede
    assert.strictEqual(aud.auditar(dir, {}, { memoria: '' }).memoria.causa, 'sem-caminho');
    assert.strictEqual(aud.auditar(dir, {}, { memoria: 'true' }).memoria.medida, true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('memoria (H): linhas cortam primeiro -> os bytes de fora contam a partir do byte onde a linha 201 comeca', () => {
  const dir = pasta('corte-linhas');
  try {
    // 300 linhas de 101 bytes: a linha 201 comeca no byte 20.200 (antes de 25.000) -> linhas cortam.
    const a = aud.medirMemoria(memoria(dir, linhas(300, 100)));
    assert.strictEqual(a.primeiro, 'linhas');
    assert.deepStrictEqual(a.foraDaCarga, { linhas: 100, bytes: 300 * 101 - 200 * 101 });
    // so as linhas estouram: 250 linhas de 2 bytes = 500; a linha 201 comeca no byte 400.
    const b = aud.medirMemoria(memoria(dir, linhas(250, 1)));
    assert.strictEqual(b.primeiro, 'linhas');
    assert.deepStrictEqual(b.foraDaCarga, { linhas: 50, bytes: 100 });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('memoria (H): bytes cortam primeiro -> as linhas de fora sao as que nao cabem inteiras nos 25.000 bytes', () => {
  const dir = pasta('corte-bytes');
  try {
    // 50 linhas de 601 bytes: cabem 41 inteiras (24.641); a 42a comeca no byte 24.641 e e cortada no meio -> conta como fora.
    const a = aud.medirMemoria(memoria(dir, linhas(50, 600)));
    assert.strictEqual(a.primeiro, 'bytes');
    assert.deepStrictEqual(a.foraDaCarga, { linhas: 9, bytes: 50 * 601 - 25000 });
    // 300 linhas de 201 bytes: a linha 201 comeca no byte 40.200 -> bytes cortam; cabem 124 inteiras.
    const b = aud.medirMemoria(memoria(dir, linhas(300, 200)));
    assert.strictEqual(b.primeiro, 'bytes');
    assert.deepStrictEqual(b.foraDaCarga, { linhas: 300 - 124, bytes: 300 * 201 - 25000 });
    // 25 linhas de 1.000 bytes = 25.000 exatos, mais "y\n": a linha 26 comeca no byte 25.000 e e a unica de fora.
    const c = aud.medirMemoria(memoria(dir, linhas(25, 999) + 'y\n'));
    assert.strictEqual(c.primeiro, 'bytes');
    assert.deepStrictEqual(c.foraDaCarga, { linhas: 1, bytes: 2 });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('memoria (H): o metodo diz que a linha cortada no meio conta como de fora', () => {
  const dir = pasta('metodo-corte');
  try {
    const m = aud.medirMemoria(memoria(dir, linhas(3, 3)));
    assert.ok(/cortada no meio/.test(m.metodo) && /fora/.test(m.metodo), m.metodo);
    assert.ok(/mesmo corte/.test(m.metodo), 'as duas medidas saem do mesmo corte: ' + m.metodo);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------------------------------------------------------------- sworn-pendencias T5 (F3-09, F3-19, F3-18, F3-22)

// F3-09: a linha cujo TEXTO termina exatamente no byte 25.000, com o \n no byte seguinte, esta dentro.
test('memoria (F3-09): linha que termina no byte 25.000 com LF logo depois conta como dentro', () => {
  const dir = pasta('byte-25000-lf');
  try {
    const m = aud.medirMemoria(memoria(dir, 'a'.repeat(25000) + '\n' + 'b\n'));
    assert.strictEqual(m.primeiro, 'bytes');
    assert.strictEqual(m.linhas, 2);
    assert.deepStrictEqual(m.foraDaCarga, { linhas: 1, bytes: 3 }, 'so a 2a linha esta fora');
    // controle do lado oposto: um byte a mais na 1a linha e ela passa a ser a cortada
    const alem = aud.medirMemoria(memoria(dir, 'a'.repeat(25001) + '\n' + 'b\n'));
    assert.deepStrictEqual(alem.foraDaCarga, { linhas: 2, bytes: 25001 + 1 + 2 - 25000 });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// F3-19: no CRLF o \r ficava no texto da linha e empurrava para fora a que terminava no byte 25.000.
test('memoria (F3-19): em CRLF o CR tambem sai da conta da linha que termina no byte 25.000', () => {
  const dir = pasta('byte-25000-crlf');
  try {
    const m = aud.medirMemoria(memoria(dir, 'a'.repeat(25000) + '\r\n' + 'b\r\n'));
    assert.strictEqual(m.primeiro, 'bytes');
    assert.strictEqual(m.linhas, 2);
    assert.deepStrictEqual(m.foraDaCarga, { linhas: 1, bytes: 5 }, 'so a 2a linha esta fora');
    // o \r de uma linha cortada no meio nao a salva: 25001 caracteres continuam fora
    const alem = aud.medirMemoria(memoria(dir, 'a'.repeat(25001) + '\r\n' + 'b\r\n'));
    assert.strictEqual(alem.foraDaCarga.linhas, 2);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// F3-18: erro do parseRegras nao tem `code`; saia "(ERRO)" e "nao consegui ler", como se o arquivo
// nao tivesse sido aberto. O arquivo abriu - e ilegivel o que ele diz.
test('regras (F3-18): erro sem code vira "regras.md ilegivel: <motivo>", nao "(ERRO)"', () => {
  const regraLib = require('../scripts/lib/regra.js');
  const dir = pasta('regras-parse');
  const original = regraLib.parseRegras;
  try {
    regrasMd(dir, '- ao editar -> rodar git status\n');
    regraLib.parseRegras = function () { throw new Error('linha 3 quebrada'); };
    const r = aud.auditar(dir, {});
    assert.strictEqual(r.regras.lidas, false);
    assert.ok(r.regras.motivo.includes('regras.md ilegivel: Error: linha 3 quebrada'), r.regras.motivo);
    assert.ok(!/\(ERRO\)/.test(r.regras.motivo) && !/nao consegui ler/.test(r.regras.motivo), r.regras.motivo);
    assert.ok(/rode \/sworn:audit de novo/.test(r.regras.motivo), 'faltou dizer o que fazer: ' + r.regras.motivo);
    assert.deepStrictEqual(r.contradicoes, []);
  } finally {
    regraLib.parseRegras = original;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// F3-22: o codigo cru do Node some atras da causa em portugues; `causa` no estado segue o codigo.
test('auditoria (F3-22): as mensagens de leitura traduzem o codigo, e o campo causa guarda o codigo cru', () => {
  const dir = pasta('causa-pt');
  try {
    const mem = aud.medirMemoria(path.join(dir, 'nada', 'MEMORY.md'));
    assert.strictEqual(mem.causa, 'ENOENT');
    assert.ok(mem.motivo.includes('(nao existe (ENOENT))'), mem.motivo);
    assert.ok(/confira o caminho/.test(mem.motivo), 'a dica por codigo continua: ' + mem.motivo);
    fs.mkdirSync(path.join(dir, '.claude', 'sworn', 'regras.md'), { recursive: true });
    const r = aud.auditar(dir, {});
    assert.strictEqual(r.regras.causa, 'EISDIR');
    assert.ok(r.regras.motivo.includes('(e uma pasta (EISDIR))'), r.regras.motivo);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------------------------------------------------------------- T11-3/D370: o peso do auditar sem projeto.json
// Mesmo defeito que a T11-3 corrigiu no init: sem projeto.json, as fontes canonicas ficavam fora do peso.

function claudeMd(dir) {
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), '# Regras\n\n- primeira regra\n- segunda regra\n- terceira regra\n');
}

test('peso (D370): sem projeto (null), o CLAUDE.md entra no peso como fonte candidata', () => {
  const dir = pasta('sem-projeto');
  try {
    claudeMd(dir);
    const peso = aud.auditar(dir, null).peso;
    assert.strictEqual(peso.fontes, 'candidatas');
    assert.ok(peso.porArquivo.some(function (p) { return p.arquivo === 'CLAUDE.md' && p.n === 3; }), JSON.stringify(peso.porArquivo));
    assert.strictEqual(peso.total, 3);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('peso (D370): projeto declarado manda - fontesCanonicas vazio e "declaradas" e o CLAUDE.md nao conta', () => {
  const dir = pasta('declarado-vazio');
  try {
    claudeMd(dir);
    const peso = aud.auditar(dir, { fontesCanonicas: [] }).peso;
    assert.strictEqual(peso.fontes, 'declaradas');
    assert.strictEqual(peso.total, 0);
    assert.ok(!peso.porArquivo.some(function (p) { return p.arquivo === 'CLAUDE.md'; }));
    // projeto sem a chave: nao e "sem projeto"; nada e varrido e a origem e "nenhuma"
    const semChave = aud.auditar(dir, {}).peso;
    assert.strictEqual(semChave.fontes, 'nenhuma');
    assert.strictEqual(semChave.total, 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('peso (D370): auditar.js sem projeto.json pesa o CLAUDE.md como candidata; com projeto.json vazio nao', () => {
  const dir = pasta('cli-sem-projeto');
  try {
    claudeMd(dir);
    const rodar = function () {
      const r = comum.rodar(SCRIPT, [], { cwd: dir });
      assert.strictEqual(r.status, 0, r.stderr);
      return JSON.parse(r.stdout);
    };
    const sem = rodar().peso;
    assert.strictEqual(sem.fontes, 'candidatas');
    assert.ok(sem.porArquivo.some(function (p) { return p.arquivo === 'CLAUDE.md'; }));
    fs.mkdirSync(path.join(dir, '.claude', 'sworn'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'projeto.json'), JSON.stringify({ fontesCanonicas: [] }));
    const com = rodar().peso;
    assert.strictEqual(com.fontes, 'declaradas');
    assert.strictEqual(com.total, 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// D615 (L10 do censo da D612): as skills do PLUGIN entram na auditoria so no cruzamento com as do projeto - o corpo
// delas carrega so quando chamadas, entao o peso nao muda. Caso real do workspace do dono: padrao-aaa x sworn:playbook.
test('auditoria (D615): skill do projeto que disputa o gatilho de uma skill do plugin e apontada em doPlugin', () => {
  const dir = pasta('plugin-cruzado');
  try {
    const plugin = fs.readFileSync(path.join(__dirname, '..', 'skills', 'review', 'SKILL.md'), 'utf8');
    const desc = plugin.match(/^description:\s*(.+)$/m)[1];
    fs.mkdirSync(path.join(dir, '.claude', 'skills', 'minha-revisao'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.claude', 'skills', 'minha-revisao', 'SKILL.md'),
      '---\nname: minha-revisao\ndescription: ' + desc + '\n---\n\n# minha revisao\n');
    const r = aud.auditar(dir, { fontesCanonicas: [] });
    assert.ok(r.doPlugin, 'a saida traz as skills do plugin');
    assert.ok(r.doPlugin.skills.includes('sworn:review') && r.doPlugin.skills.includes('sworn:radar'));
    const par = r.doPlugin.sobreposicoes.filter(function (s) { return s.a === 'minha-revisao' && s.b === 'sworn:review'; });
    assert.strictEqual(par.length, 1, JSON.stringify(r.doPlugin.sobreposicoes));
    // so o cruzamento: par entre duas skills do plugin nao e assunto do projeto
    assert.ok(r.doPlugin.sobreposicoes.every(function (s) { return s.b.indexOf('sworn:') === 0 && s.a.indexOf('sworn:') !== 0; }));
    // o peso nao soma o plugin
    assert.ok(!r.peso.porArquivo.some(function (p) { return /revisar/.test(p.arquivo) && !/minha-revisao/.test(p.arquivo); }));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// Colheita 10-20, item 15 (D674): a auditoria mostra a idade de cada memoria e de cada regra e aponta a fria (mais de 90
// dias sem mudar) e a duplicada, sem IA. Aposentar e proposta: nada se move sozinho.
const DIA = 86400000;

test('item 15: memorias - idade pelo mtime, fria acima de 90 dias, duplicada pela description', () => {
  const dir = pasta('idade');
  try {
    const agora = Date.parse('2026-10-25T12:00:00Z');
    const caminho = memoria(dir, '- [A](a.md)\n');
    const nota = function (nome, desc, dias) {
      const f = path.join(dir, nome);
      fs.writeFileSync(f, '---\nname: ' + nome + '\ndescription: ' + desc + '\n---\ncorpo\n');
      fs.utimesSync(f, new Date(agora - dias * DIA), new Date(agora - dias * DIA));
    };
    nota('a.md', 'deploy do backend publicado junto com a extensao sempre', 120);
    nota('b.md', 'perfil do dono e preferencias de idioma', 3);
    nota('c.md', 'deploy do backend sempre publicado com a extensao junto', 10);
    fs.mkdirSync(path.join(dir, 'sub'));
    const m = aud.idadeDasMemorias(caminho, agora);
    assert.strictEqual(m.medida, true);
    assert.deepStrictEqual(m.lista.map(function (x) { return [x.arquivo, x.dias, x.fria]; }),
      [['a.md', 120, true], ['b.md', 3, false], ['c.md', 10, false]]);
    assert.deepStrictEqual(m.frias, ['a.md']);
    assert.strictEqual(m.duplicadas.length, 1);
    assert.deepStrictEqual([m.duplicadas[0].a, m.duplicadas[0].b], ['a.md', 'c.md']);
    assert.strictEqual(aud.idadeDasMemorias(null, agora).medida, false, 'sem caminho: nao medida, com o motivo');
    assert.ok(aud.idadeDasMemorias(null, agora).motivo);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

/** A idade das regras com 60 s para o git blame: o prazo de 3 s mede a maquina, e com ela ocupada a idade virava null. */
function idadeSemPrazo(dir, regras, agora) {
  const git = require('../scripts/lib/git.js');
  const real = git.correr;
  const prazos = [];
  git.correr = function (cwd, args, op) {
    prazos.push(op.timeout);
    return real(cwd, args, Object.assign({}, op, { timeout: 60000 }));
  };
  let idades;
  try { idades = aud.idadeDasRegras(dir, regras, agora); } finally { git.correr = real; }
  assert.deepStrictEqual(prazos, [3000], 'o git blame tem de receber o prazo de 3 s');
  return idades;
}

test('item 15: regras - idade pelo git blame do regras.md; sem git, dias null (nao sei)', () => {
  const dir = pasta('regras-idade');
  try {
    const agora = Date.parse('2026-10-25T12:00:00Z');
    fs.mkdirSync(path.join(dir, '.claude', 'sworn'), { recursive: true });
    const arq = path.join(dir, '.claude', 'sworn', 'regras.md');
    fs.writeFileSync(arq, '# Regras\n\n- ao commitar -> rodar a suite\n');
    const regras = idadeSemPrazo(dir, require('../scripts/lib/regra.js').parseRegras(fs.readFileSync(arq, 'utf8')), agora);
    assert.deepStrictEqual(regras, [{ linha: 3, gatilho: 'ao commitar', dias: null, fria: false }], 'fora do git: nao sei');
    const git = function (args, env) { comum.git(dir, args, env); };
    git(['init', '-q']);
    git(['add', '.']);
    const velho = new Date(agora - 200 * DIA).toISOString();
    git(['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'r'], { GIT_AUTHOR_DATE: velho, GIT_COMMITTER_DATE: velho });
    fs.appendFileSync(arq, '- ao publicar -> mostrar o cartao\n');
    const lidas = require('../scripts/lib/regra.js').parseRegras(fs.readFileSync(arq, 'utf8'));
    const idades = idadeSemPrazo(dir, lidas, agora);
    assert.deepStrictEqual(idades.map(function (r) { return [r.gatilho, r.dias, r.fria]; }),
      [['ao commitar', 200, true], ['ao publicar', 0, false]]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('item 15: auditar devolve memorias e idadeDasRegras', () => {
  const dir = pasta('auditar-idade');
  try {
    const caminho = memoria(dir, '- x\n');
    const r = aud.auditar(dir, {}, { memoria: caminho });
    assert.strictEqual(r.memorias.medida, true);
    assert.ok(Array.isArray(r.idadeDasRegras));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// Revisao cega do lote 2 (s157): os P1 conferidos na fonte, com teste vermelho antes.
test('item 15: pasta no lugar do MEMORY.md nao mede a pasta de cima', () => {
  const dir = pasta('memoria-pasta');
  try {
    fs.mkdirSync(path.join(dir, 'mem'));
    fs.writeFileSync(path.join(dir, 'vizinha.md'), 'x\n');
    const m = aud.idadeDasMemorias(path.join(dir, 'mem'), Date.now());
    assert.strictEqual(m.medida, false);
    assert.strictEqual(m.causa, 'EISDIR');
    assert.match(m.motivo, /passe o arquivo MEMORY\.md/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('item 15: memoria e memorias dao a mesma causa quando o MEMORY.md nao se mede', () => {
  const dir = pasta('memoria-causa');
  try {
    const r = aud.auditar(dir, {}, { memoria: ['x'] });
    assert.strictEqual(r.memoria.causa, 'caminho-invalido');
    assert.strictEqual(r.memorias.causa, 'caminho-invalido');
    fs.mkdirSync(path.join(dir, 'mem'));
    const p = aud.auditar(dir, {}, { memoria: 'mem' });
    assert.strictEqual(p.memoria.causa, 'EISDIR');
    assert.strictEqual(p.memorias.causa, 'EISDIR');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('item 15: memoria que nao se le entra em ilegiveis, com a causa; nao some calada', () => {
  const dir = pasta('memoria-ilegivel');
  const ler = fs.readFileSync;
  try {
    const caminho = memoria(dir, '- x\n');
    const f = path.join(dir, 'trancada.md');
    fs.writeFileSync(f, '---\ndescription: x\n---\n');
    fs.readFileSync = function (p) {
      if (path.resolve(String(p)) === path.resolve(f)) { const e = new Error('negado'); e.code = 'EACCES'; throw e; }
      return ler.apply(fs, arguments);
    };
    const m = aud.idadeDasMemorias(caminho, Date.now());
    fs.readFileSync = ler;
    assert.strictEqual(m.medida, true);
    assert.deepStrictEqual(m.lista.map(function (x) { return x.arquivo; }), ['trancada.md']);
    assert.deepStrictEqual(m.ilegiveis, [{ arquivo: 'trancada.md', causa: 'EACCES' }]);
    assert.deepStrictEqual(aud.idadeDasMemorias(path.join(dir, 'MEMORY.md'), Date.now()).ilegiveis, [], 'sem erro, lista vazia');
  } finally { fs.readFileSync = ler; fs.rmSync(dir, { recursive: true, force: true }); }
});

test('item 15: pasta das memorias que nao se lista diz o que conferir', () => {
  const m = aud.idadeDasMemorias(path.join(os.tmpdir(), 'sworn-nao-existe-' + process.pid, 'MEMORY.md'), Date.now());
  assert.strictEqual(m.medida, false);
  assert.match(m.motivo, /confira/);
});

// ---------------------------------------------------------------- F4b: o peso em tokens, com as skills e o injetado
// Estimativa por caracteres (o tokenizador do modelo nao roda aqui): tokens = caracteres / 4, para cima.
// A soma esperada le a descricao numa linha so; o teste "descricao de uma linha" garante que e assim que as skills
// do plugin a escrevem (sem bloco YAML '>' ou '|', sem aspas), senao as duas contas errariam juntas.
function tokensDasSkillsDoPlugin() {
  const raiz = path.join(__dirname, '..', 'skills');
  let soma = 0;
  for (const nome of fs.readdirSync(raiz)) {
    let t;
    try { t = fs.readFileSync(path.join(raiz, nome, 'SKILL.md'), 'utf8'); } catch (e) { if (e.code === 'ENOENT') continue; throw e; }
    const m = t.match(/^description:[ \t]*(.+?)\r?$/im);
    soma += Math.ceil(('sworn:' + nome + ': ' + (m ? m[1] : '')).length / 4);
  }
  return soma;
}

test('F4b: a descricao de cada skill do plugin esta numa linha so, sem bloco YAML e sem aspas', () => {
  const raiz = path.join(__dirname, '..', 'skills');
  for (const nome of fs.readdirSync(raiz)) {
    const f = path.join(raiz, nome, 'SKILL.md');
    if (!fs.existsSync(f)) continue;
    const linhas = fs.readFileSync(f, 'utf8').split(/\r?\n/);
    const i = linhas.findIndex(function (l) { return /^description:/i.test(l); });
    assert.ok(i >= 0, nome + ': sem description');
    const valor = linhas[i].replace(/^description:[ \t]*/i, '');
    assert.ok(valor, nome + ': description vazia na linha');
    assert.doesNotMatch(valor, /^[>|'"]/, nome + ': description em bloco ou entre aspas');
    assert.doesNotMatch(linhas[i + 1] || '', /^[ \t]+\S/, nome + ': description continua na linha de baixo');
  }
});

test('F4b: o peso em tokens soma o projeto (todo arquivo lido, com ou sem lista), as skills do plugin e o injetado', () => {
  const dir = pasta('tokens');
  try {
    const claude = '# Regras\n\n- primeira regra\n- segunda regra\n';
    const prosa = 'Texto corrido, sem lista nenhuma, mas que entra na conversa do mesmo jeito.\n';
    fs.writeFileSync(path.join(dir, 'CLAUDE.md'), claude);
    fs.writeFileSync(path.join(dir, 'AGENTS.md'), prosa);
    const transcricao = path.join(dir, 'conversa.jsonl');
    // 400 no content e 401 no stdout: 100 tokens so se a conta le o content (o stdout daria 101).
    const injetado = 'x'.repeat(400);
    fs.writeFileSync(transcricao, JSON.stringify({ type: 'attachment', attachment: { type: 'hook_success',
      hookEvent: 'SessionStart', hookName: 'SessionStart:startup', toolUseID: 'a', command: 'node x.js',
      stdout: injetado + '\n', content: injetado } }) + '\n');
    const r = aud.auditar(dir, { fontesCanonicas: ['CLAUDE.md', 'AGENTS.md'] }, { transcricao: { caminho: transcricao, plugins: [] } });
    // AGENTS.md tem 76 caracteres (19 tokens) e CLAUDE.md 43 (11): o mais pesado vem primeiro.
    assert.deepStrictEqual(r.peso.tokensPorArquivo, [
      { arquivo: 'AGENTS.md', tokens: 19 },
      { arquivo: 'CLAUDE.md', tokens: 11 }
    ], 'o arquivo so de prosa pesa em tokens, mesmo sem item de lista');
    assert.strictEqual(r.peso.total, 2, 'a conta de itens nao muda');
    const t = r.pesoEmTokens;
    assert.strictEqual(t.projeto, 30);
    assert.strictEqual(t.skillsDoPlugin, tokensDasSkillsDoPlugin());
    assert.ok(t.skillsDoPlugin > 0);
    assert.strictEqual(t.injetado, 100, '400 caracteres injetados: 100 tokens');
    assert.strictEqual(t.total, t.projeto + t.skillsDoPlugin + t.injetado);
    assert.strictEqual(t.completo, true);
    assert.ok(!('falta' in t), 'total completo nao diz que falta nada');
    assert.match(t.metodo, /caracteres \/ 4/);
    assert.match(t.metodo, /estimativa/, 'o metodo diz que e estimativa, nao o tokenizador');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('F4b: transcricao lida sem nada injetado da zero medido, nao "nao medido"', () => {
  const dir = pasta('tokens-zero');
  try {
    fs.writeFileSync(path.join(dir, 'CLAUDE.md'), '- uma regra\n');
    const transcricao = path.join(dir, 'conversa.jsonl');
    fs.writeFileSync(transcricao, JSON.stringify({ type: 'user', message: { content: 'oi' } }) + '\n');
    const t = aud.auditar(dir, { fontesCanonicas: ['CLAUDE.md'] }, { transcricao: { caminho: transcricao, plugins: [] } }).pesoEmTokens;
    assert.strictEqual(t.injetado, 0);
    assert.strictEqual(t.completo, true);
    assert.ok(!('falta' in t));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('F4b: arquivo vazio e arquivo repetido nao entram nos tokens', () => {
  const dir = pasta('tokens-vazio');
  try {
    fs.writeFileSync(path.join(dir, 'CLAUDE.md'), '- uma regra\n');
    fs.writeFileSync(path.join(dir, 'VAZIO.md'), '');
    const r = aud.auditar(dir, { fontesCanonicas: ['CLAUDE.md', './CLAUDE.md', 'VAZIO.md'] });
    assert.deepStrictEqual(r.peso.tokensPorArquivo, [{ arquivo: 'CLAUDE.md', tokens: 3 }]);
    assert.strictEqual(r.pesoEmTokens.projeto, 3, '12 caracteres, lidos uma vez so');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('F4b: a fonte que nao se le vai a naoLidos e fica fora dos tokens', () => {
  const dir = pasta('tokens-ilegivel');
  try {
    fs.writeFileSync(path.join(dir, 'CLAUDE.md'), '- uma regra\n');
    fs.mkdirSync(path.join(dir, 'PASTA.md'));
    const r = aud.auditar(dir, { fontesCanonicas: ['CLAUDE.md', 'PASTA.md'] });
    assert.strictEqual(r.peso.naoLidos.length, 1, 'a pasta no lugar do arquivo nao se le');
    assert.match(r.peso.naoLidos[0], /^PASTA\.md /);
    assert.deepStrictEqual(r.peso.tokensPorArquivo, [{ arquivo: 'CLAUDE.md', tokens: 3 }]);
    assert.strictEqual(r.pesoEmTokens.projeto, 3);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('F4b: sem a transcricao, o injetado fica fora do total e o total diz que esta incompleto', () => {
  const dir = pasta('tokens-sem');
  try {
    fs.writeFileSync(path.join(dir, 'CLAUDE.md'), '- uma regra\n');
    const t = aud.auditar(dir, { fontesCanonicas: ['CLAUDE.md'] }).pesoEmTokens;
    assert.strictEqual(t.injetado, null, 'nao medido nunca vira zero');
    assert.strictEqual(t.completo, false);
    assert.strictEqual(t.total, t.projeto + t.skillsDoPlugin);
    assert.match(t.falta, /injetado/);
    assert.match(t.falta, /nenhuma transcricao foi passada/, 'a falta traz o motivo do injetado nao medido');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('F4b: a fonte de consulta fica fora dos tokens do peso, como fica fora dos itens', () => {
  const dir = pasta('tokens-consulta');
  try {
    fs.writeFileSync(path.join(dir, 'CLAUDE.md'), '- uma regra.\n');
    fs.writeFileSync(path.join(dir, 'decisoes.md'), '- '.repeat(500) + '\n');
    const r = aud.auditar(dir, { fontesCanonicas: ['CLAUDE.md', 'decisoes.md'], fontesDeConsulta: ['decisoes.md'] });
    assert.deepStrictEqual(r.peso.tokensPorArquivo.map(function (p) { return p.arquivo; }), ['CLAUDE.md']);
    // 13 caracteres: a quebra de linha final conta (4 tokens; 3 sem ela).
    assert.strictEqual(r.pesoEmTokens.projeto, 4);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// #108 (D1043): a SKILL.md entra inteira no contexto quando a skill carrega, e so cresce se ninguem barrar. Teto de
// linhas e de bytes, a partir do tamanho de 2026-12-27 (a maior comum, playbook: 353 linhas e 23253 bytes). Subir um
// teto e decisao do dono. O init tem teto proprio porque e uma entrevista guiada, em passos, que grava o projeto.json
// e as regras, e so carrega quando o dono a chama (790 linhas e 52320 bytes no mesmo dia). Origem da ideia, em versao
// propria: mvanhorn/last30days-skill (o teto da skill travado por teste).
const TETO_DA_SKILL = { linhas: 400, bytes: 26000 };
const TETOS_PROPRIOS = { init: { linhas: 810, bytes: 54000 } };

/** A frase do estouro (nome, tamanho, teto e o que fazer), ou null quando a skill cabe. */
function acimaDoTeto(nome, texto) {
  const lf = texto.replace(/\r\n/g, '\n');
  const linhas = lf.split('\n').length - (lf.endsWith('\n') ? 1 : 0);
  const bytes = Buffer.byteLength(lf, 'utf8');
  const teto = TETOS_PROPRIOS[nome] || TETO_DA_SKILL;
  if (linhas <= teto.linhas && bytes <= teto.bytes) return null;
  return 'skills/' + nome + '/SKILL.md tem ' + linhas + ' linhas e ' + bytes + ' bytes (teto ' + teto.linhas +
    ' e ' + teto.bytes + '): mova detalhe para skills/' + nome + '/references/ ou corte; so o dono sobe o teto';
}

test('#108: cada SKILL.md cabe no teto de linhas e de bytes', () => {
  const skills = path.join(__dirname, '..', 'skills');
  const nomes = fs.readdirSync(skills).filter(function (n) { return fs.existsSync(path.join(skills, n, 'SKILL.md')); });
  assert.ok(nomes.length >= 10, 'as skills do plugin nao foram achadas');
  assert.deepStrictEqual(nomes.map(function (n) {
    return acimaDoTeto(n, fs.readFileSync(path.join(skills, n, 'SKILL.md'), 'utf8'));
  }).filter(Boolean), []);
  // o proprio teto: barra por linhas e por bytes, e diz o nome, o tamanho e o que fazer
  assert.match(acimaDoTeto('nova', 'a\n'.repeat(401)), /skills\/nova\/SKILL\.md tem 401 linhas e 802 bytes .*references/);
  assert.match(acimaDoTeto('nova', 'a'.repeat(26001)), /26001 bytes/);
  assert.match(acimaDoTeto('init', 'a\n'.repeat(811)), /teto 810 e 54000/);
  assert.strictEqual(acimaDoTeto('nova', 'a\n'.repeat(400)), null);
});

test('auditoria: C++ e C# nao sao o mesmo gatilho; o gatilho em outro alfabeto entra na conta', () => {
  assert.deepStrictEqual(aud.contradicoes([
    { gatilho: 'ao editar C++', acao: 'a' }, { gatilho: 'ao editar C#', acao: 'b' }]), []);
  for (const gatilho of ['\u7de8\u96c6\u3059\u308b\u3068\u304d', '\u043f\u0440\u0438 \u043a\u043e\u043c\u043c\u0438\u0442\u0435']) {
    assert.strictEqual(aud.contradicoes([{ gatilho: gatilho, acao: 'a' }, { gatilho: gatilho, acao: 'b' }]).length, 1, gatilho);
  }
});

test('auditoria: o + e o # soltos sao pontuacao no gatilho; so o colado no fim da palavra conta', () => {
  for (const [a, b] of [['issue #12', 'issue 12'], ['commit + push', 'commit push'], ['commit+push', 'commit push'],
    ['issue#12', 'issue 12'], ['ctrl+1', 'ctrl 1'], ['C#8', 'C# 8'], ['C++20', 'C++ 20'], ['editar F#7', 'editar F# 7']]) {
    assert.strictEqual(aud.contradicoes([{ gatilho: a, acao: 'a' }, { gatilho: b, acao: 'b' }]).length, 1, a);
  }
  assert.deepStrictEqual(aud.contradicoes([{ gatilho: 'C++20', acao: 'a' }, { gatilho: 'C#20', acao: 'b' }]), []);
  assert.deepStrictEqual(aud.contradicoes([{ gatilho: 'C#8', acao: 'a' }, { gatilho: 'C 8', acao: 'b' }]), []);
});

test('item 15: idade das regras em repositorio SHA-256', () => {
  const dir = pasta('regras-sha256');
  try {
    const agora = Date.parse('2026-10-25T12:00:00Z');
    fs.mkdirSync(path.join(dir, '.claude', 'sworn'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'regras.md'), '# Regras\n\n- ao commitar -> rodar a suite\n');
    const velho = new Date(agora - 200 * DIA).toISOString();
    comum.git(dir, ['init', '-q', '--object-format=sha256']);
    comum.git(dir, ['add', '.']);
    comum.git(dir, ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'r'],
      { GIT_AUTHOR_DATE: velho, GIT_COMMITTER_DATE: velho });
    const idades = idadeSemPrazo(dir, [{ linha: 3, gatilho: 'ao commitar' }], agora);
    assert.deepStrictEqual(idades.map(function (r) { return [r.dias, r.fria]; }), [[200, true]]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('D1043: o agente que nao se le vai a naoLidos, nao some calado', () => {
  const dir = pasta('agente-ilegivel');
  const original = fs.readFileSync;
  try {
    fs.mkdirSync(path.join(dir, '.claude', 'agents'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.claude', 'agents', 'revisor.md'), 'You are an expert reviewer.\n');
    fs.readFileSync = function (p) {
      if (/revisor\.md$/.test(String(p))) { const e = new Error('EACCES'); e.code = 'EACCES'; throw e; }
      return original.apply(fs, arguments);
    };
    const r = aud.auditar(dir, {});
    assert.deepStrictEqual(r.peso.naoLidos, ['.claude/agents/revisor.md (EACCES)']);
  } finally { fs.readFileSync = original; fs.rmSync(dir, { recursive: true, force: true }); }
});

test('auditoria D1043, revisao g8: cerca, negacao de outra frase, virgula, sem artigo, ritual com gatilho e trecho', () => {
  const achar = (l) => frases.achar([{ arquivo: 'CLAUDE.md', texto: l }]);
  const tipos = (l) => achar(l).map((x) => x.tipo);
  assert.deepStrictEqual(tipos('```npm test```\nVoce e um especialista em X.'), ['persona'], 'codigo em linha nao abre cerca');
  assert.deepStrictEqual(tipos('````\n```\nYou are an expert.\n```\n````'), [], 'a cerca de 4 crases contem a de 3');
  for (const l of ['Nunca pule testes. Tenha muito cuidado.', 'Do not skip tests. Think step by step.']) assert.deepStrictEqual(tipos(l), ['ritual'], l);
  for (const l of ['You are a thoughtful, senior engineer.', 'Você é especialista em segurança.', 'Atue como especialista em React.']) {
    assert.deepStrictEqual(tipos(l), ['persona'], l);
  }
  for (const l of ['Voce e quem escolhe o melhor caminho.', 'Tenha muito cuidado ao rodar migração em produção', 'Be very careful when deleting files']) {
    assert.deepStrictEqual(tipos(l), [], l);
  }
  const longa = 'palavra '.repeat(25) + 'fim. Pense passo a passo. ' + 'Fim '.repeat(20);
  assert.strictEqual(achar(longa)[0].trecho, 'Pense passo a passo.');
});

test('auditoria: persona e ritual, frases que casam e que nao casam', () => {
  const achar = (l) => frases.achar([{ arquivo: 'CLAUDE.md', texto: l }]);
  const tipos = (l) => achar(l).map((x) => x.tipo);
  for (const l of ['Atue como engenheiro sênior.', 'Você é desenvolvedor experiente.', 'Aja como engenheiro de software sênior.',
    'Do not act as an expert. You are a senior engineer.', 'Act as my own expert.']) {
    assert.deepStrictEqual(tipos(l), ['persona'], l);
  }
  for (const l of ['Do not review after every step. Verify after each edit.', 'Nunca revise a cada passo. Verifique a cada mudança.',
    "Let's think step by step.", '- **Think step by step before answering.**', '1. be very careful!']) {
    assert.deepStrictEqual(tipos(l), ['ritual'], l);
  }
  for (const l of ['If you are asked for the best option, compare both.', 'Be very careful during production migrations.',
    'Be very careful in production.', 'Be very careful not to drop tables.', 'Be extra careful on the billing module.',
    'Be very careful about secrets.', 'Ao rodar migração em produção, tenha muito cuidado.', '- Quando apagar dados, seja muito cuidadoso.',
    'Tenha muito cuidado durante a migração.', 'Tenha muito cuidado para não apagar.', 'Before a release, be very careful.',
    'Do not, under any circumstances, think step by step.', 'Você é livre para chamar um especialista quando travar.']) {
    assert.deepStrictEqual(tipos(l), [], l);
  }
  const longa = 'x '.repeat(25) + 'x. Review ' + 'word '.repeat(11) + 'after each step. ' + 'End '.repeat(40);
  assert.match(achar(longa)[0].trecho, /^Review .*after each step\.$/);
});

test('auditoria: a persona e o ritual so contam no comeco da frase, e na duvida nao se acusa', () => {
  const achar = (l) => frases.achar([{ arquivo: 'CLAUDE.md', texto: l }]);
  for (const l of ['Você é desenvolvedor backend sênior.', 'Atue como engenheiro de software muito experiente.', 'Você é um desenvolvedor backend sênior.',
    'Act as senior software engineer.', 'Act as expert reviewer.', 'I want you to act as an expert.', 'Você é um agente especialista em React.']) {
    assert.deepStrictEqual(achar(l).map((x) => x.tipo), ['persona'], l);
  }
  for (const l of [
    // a ordem depois de outra oracao: pode ser gatilho ou negacao (limite escrito no topo do modulo)
    "Don't rush, take your time, think step by step.", "Don't rush: think step by step.", 'Não tenha pressa, pense passo a passo.', 'Bad: be very careful.',
    'Em produção, tenha muito cuidado.', 'Antes do deploy, tenha muito cuidado.', 'After a failed migration, be extra careful.', 'Em produção: tenha muito cuidado.',
    'Avoid filler, e.g. be very careful.', '`deploy.sh`: be very careful.', '"Be very careful." is noise.',
    // a frase que segue
    'Be very careful with `x`.', 'Be very careful\nwhen deleting files.', 'You should not\nthink step by step.', 'Verify if the build passes after each change.',
    // a conjuncao e o papel sem elogio
    'Se você e o especialista discordarem, pergunte ao dono.', 'Você e um engenheiro sênior devem aprovar.', 'You are a reviewer, not an expert.',
    'You are an assistant helping expert users.', 'Act as best you can.', "You are the expert's helper.", 'Você é quem chama especialista quando trava.']) {
    assert.deepStrictEqual(achar(l), [], l);
  }
  const longa = 'Ao rodar a migração do banco de produção, tenha muito cuidado. ' + 'neutro '.repeat(13) + 'fim. Tenha muito cuidado.';
  assert.strictEqual(achar(longa)[0].trecho, 'Tenha muito cuidado.', 'o trecho e a frase acusada, nao a que tem gatilho');
});

test('auditoria: a memoria com description em bloco YAML e a descricao fora do latim entram no cruzamento', () => {
  const dir = pasta('memoria-bloco');
  try {
    const texto = '---\ndescription: >-\n  publicar planilha remota\n  conferir formula quebrada\n---\n';
    fs.writeFileSync(path.join(dir, 'a.md'), texto);
    fs.writeFileSync(path.join(dir, 'b.md'), texto);
    const r = aud.idadeDasMemorias(path.join(dir, 'MEMORY.md'), Date.now());
    assert.strictEqual(r.duplicadas.length, 1);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  const descricao = 'проверка безопасности перед публикацией';
  assert.strictEqual(aud.sobreposicoes([{ nome: 'a', descricao: descricao }, { nome: 'b', descricao: descricao }]).length, 1);
});
