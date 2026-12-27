'use strict';
// #96: a regra do dono, por expressao regular, sobre o texto que a IA vai gravar (conteudoBloqueado no projeto.json).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const comum = require('./lib/comum.js');
const conteudo = require('../scripts/lib/conteudo-bloqueado.js');

function montar(regras, arquivos) {
  const dir = comum.pasta('conteudo-bloqueado');
  const todos = Object.assign({ '.claude/sworn/projeto.json': JSON.stringify({ versaoConfig: 1, marchaPadrao: 'padrao',
    intocaveis: [], marchas: { aaa: [], padrao: ['src/**'], rapida: ['docs/**'] }, conteudoBloqueado: regras }),
  '.sworn/escopo.md': '# Escopo\n\n## Objetivo\nteste\n\n## Dentro\n- `src/**`\n' }, arquivos);
  for (const rel of Object.keys(todos)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), todos[rel], 'utf8');
  }
  return dir;
}

function editar(dir, rel, entrada, sessao, ferramenta) {
  const alvo = ferramenta === 'NotebookEdit' ? 'notebook_path' : 'file_path';
  const r = comum.ganchoComoProcesso('scripts/portao-escopo.js', { session_id: sessao || 'c1', cwd: dir,
    hook_event_name: 'PreToolUse', tool_name: ferramenta || (entrada.content === undefined ? 'Edit' : 'Write'),
    tool_input: Object.assign({ [alvo]: path.join(dir, rel) }, entrada) },
  { env: comum.ambiente({ SWORN_TMP: path.join(dir, '_sessoes') }) });
  assert.strictEqual(r.status, 0, r.stderr);
  const h = (r.json && r.json.hookSpecificOutput) || {};
  return { nega: h.permissionDecision === 'deny' ? h.permissionDecisionReason : null, aviso: h.additionalContext || '',
    usuario: (r.json && r.json.systemMessage) || '' };
}

const lerSessao = (dir, id) => JSON.parse(fs.readFileSync(path.join(dir, '_sessoes', 'sworn', id + '.json'), 'utf8'));

test('#96: o texto novo que casa a regra do dono barra, com arquivo:linha, em qualquer marcha', () => {
  const dir = montar(['console\\.log'], { 'src/a.js': 'um\ndois\n', 'docs/n.md': 'x\n' });
  const w = editar(dir, 'src/a.js', { content: 'um\ndois\nCONSOLE.log(1);\n' });
  assert.match(w.nega, /src\/a\.js:3\n/);
  assert.ok(w.nega.includes('"console\\.log"') && w.nega.includes('conteudoBloqueado'), w.nega);
  assert.match(editar(dir, 'src/a.js', { old_string: 'dois', new_string: 'console.log(2)' }).nega, /src\/a\.js:2\n/);
  assert.match(editar(dir, 'docs/n.md', { content: 'use console.log\n' }).nega, /docs\/n\.md:1\n/, 'a marcha rapida');
  assert.strictEqual(lerSessao(dir, 'c1').contadores.conteudo_bloqueado, 3);
  assert.deepStrictEqual(editar(dir, 'src/a.js', { content: 'um\ntres\n' }), { nega: null, aviso: '', usuario: '' });
});

test('#96: so o texto novo conta; o que ja estava no arquivo passa, e o que a edicao completa barra', () => {
  const dir = montar(['console\\.log'], { 'src/a.js': 'console.log(1);\nfim\nconsole.\n' });
  assert.strictEqual(editar(dir, 'src/a.js', { old_string: 'fim', new_string: 'meio\nfim' }).nega, null);
  assert.strictEqual(editar(dir, 'src/a.js', { content: 'novo\nconsole.log(1);\n' }).nega, null, 'mudou de linha');
  assert.match(editar(dir, 'src/a.js', { old_string: 'fim', new_string: 'console.log(1);' }).nega, /a\.js:2\n/, 'a 2a vez');
  assert.match(editar(dir, 'src/a.js', { old_string: '.\n', new_string: '.log(3)\n' }).nega, /a\.js:3\n/,
    'o trecho novo sozinho nao casa; o arquivo depois da edicao casa');
});

test('#96: a celula do notebook tambem', () => {
  const nb = JSON.stringify({ cells: [{ id: 'c', cell_type: 'code', source: ['x = 1'] }] });
  const dir = montar(['pdb'], { 'src/n.ipynb': nb });
  assert.match(editar(dir, 'src/n.ipynb', { cell_id: 'c', new_source: 'x = 1\nimport pdb' }, 'c1', 'NotebookEdit').nega,
    /n\.ipynb:2\n/);
  assert.strictEqual(editar(dir, 'src/n.ipynb', { cell_id: 'c', new_source: 'x = 2' }, 'c1', 'NotebookEdit').nega, null);
});

test('#96: o projeto.json, onde a regra esta escrita, nao se barra', () => {
  const dir = montar(['segredo'], {});
  const escopo = path.join(dir, '.sworn/escopo.md');
  fs.writeFileSync(escopo, fs.readFileSync(escopo, 'utf8') + '- `.claude/sworn/projeto.json`\n');
  const r = editar(dir, '.claude/sworn/projeto.json', { old_string: '["segredo"]', new_string: '["segredo","segredo2"]' });
  assert.strictEqual(r.nega, null);
});

test('#96: a expressao que explode para no prazo, a edicao passa e o aviso diz que nao conferiu', () => {
  const cara = '(a+)+$';
  const texto = 'a'.repeat(60) + '!';
  const t0 = Date.now();
  const r = conteudo.conferir({ conteudoBloqueado: [cara, 'proibido'] }, '', texto + 'proibido', 200);
  assert.ok(Date.now() - t0 < 5000, 'o prazo nao parou a expressao');
  assert.deepStrictEqual(r.semConferir[0], cara);
  const dir = montar([cara], {});
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src/a.js'), '');
  for (let i = 0; i < 2; i++) { // sai toda vez: cada edicao e uma que ninguem conferiu
    const e = editar(dir, 'src/a.js', { content: texto });
    assert.strictEqual(e.nega, null);
    assert.match(e.aviso, /NAO conferida em src\/a\.js/);
    assert.ok(e.aviso.includes('"' + cara + '"') && e.usuario === e.aviso, e.usuario);
  }
});

test('#96: validar reprova a expressao invalida e o tipo errado; a chave e opcional', () => {
  const projeto = require('../scripts/lib/projeto.js');
  const erros = (v) => projeto.validar({ conteudoBloqueado: v }).erros.filter((e) => e.includes('conteudoBloqueado'));
  assert.deepStrictEqual(erros(['a+', 'b']), []);
  assert.deepStrictEqual(erros(['(']), ['conteudoBloqueado: regex invalida "("']);
  assert.deepStrictEqual(erros('x'), ['conteudoBloqueado tem de ser lista de texto']);
  assert.ok(projeto.CHAVES_OPCIONAIS.includes('conteudoBloqueado'), 'o re-init ignoraria a chave');
  assert.deepStrictEqual(projeto.avisosDeTipo({ conteudoBloqueado: 'x' }), ['conteudoBloqueado tem de ser lista']);
});

const achadoDe = (regra, velho, novo) => conteudo.conferir({ conteudoBloqueado: [regra] }, velho, novo).achado;

test('#96: a alternativa vazia nao conta trecho, e a classe Unicode vale', () => {
  assert.strictEqual(achadoDe('foo|', 'a', 'ab'), null);
  assert.strictEqual(achadoDe('foo|', 'a', 'a foo').linha, 1);
  assert.strictEqual(achadoDe('\\b(?=eval)', 'a', 'eval').linha, 1, 'a regra so de posicao segue valendo');
  assert.strictEqual(achadoDe('\\p{Extended_Pictographic}', '', 'oi \u{1F600}').linha, 1);
  assert.strictEqual(achadoDe('a\\-b', '', 'a-b').linha, 1, 'sem \\p a regra segue sem a flag u');
});

test('#96: a linha apontada e a do trecho que entrou, nao a do que ja estava', () => {
  assert.strictEqual(achadoDe('eval', 'x\neval', 'eval\nx\neval').linha, 1);
  assert.strictEqual(achadoDe('eval', 'eval\nx', 'eval\nx\neval').linha, 3);
});

test('#96: a regra que explode nao tira o prazo da seguinte; a causa que nao e prazo e dita', () => {
  const r = conteudo.conferir({ conteudoBloqueado: ['(a+)+$', 'senha'] }, '', 'a'.repeat(60) + '! senha', 200);
  assert.deepStrictEqual(r.semConferir.slice(), ['(a+)+$']);
  assert.strictEqual(r.achado.padrao, 'senha');
  const q = conteudo.conferir({ conteudoBloqueado: ['senha'] }, undefined, 'texto');
  const texto = conteudo.avisoSemConferir('a.js', q.semConferir);
  assert.ok(texto.includes('matchAll') && !texto.includes('demorou'), texto);
});

test('#96: a lista cortada diz quantas ficaram de fora', () => {
  const sete = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
  assert.match(conteudo.avisoSemConferir('a.js', sete), /\n {2}- e mais 2\n/);
  assert.match(conteudo.avisoInvalidos(sete.map((p) => ({ padrao: p, causa: 'x' }))), /\n {2}- e mais 2\n/);
});

test('#96: a regra de posicao que casa o vazio nao se apaga', () => {
  assert.strictEqual(achadoDe('^$', 'a', 'a\n\nb').linha, 2);
});

test('#96: a celula inserida nao desconta o que outra celula ja tem', () => {
  const nb = JSON.stringify({ cells: [{ id: 'c', cell_type: 'code', source: ['import pdb'] }] });
  const dir = montar(['pdb'], { 'src/n.ipynb': nb });
  assert.match(editar(dir, 'src/n.ipynb', { cell_id: 'c', edit_mode: 'insert', new_source: 'import pdb' }, 'c1', 'NotebookEdit').nega,
    /n\.ipynb:1\n/);
});

test('#96: o cifrao escapado ou em classe nao e ancora: a alternativa vazia segue sem contar', () => {
  assert.strictEqual(achadoDe('R\\$|', 'a', 'ab'), null);
  assert.strictEqual(achadoDe('[$^]|', 'a', 'ab'), null);
  assert.strictEqual(achadoDe('R\\$|', 'a', 'a R$').linha, 1);
});

test('#96: a linha apontada e a que mudou, tambem quando o texto novo repete a vizinha', () => {
  assert.strictEqual(achadoDe('eval', 'eval(a)\nfim', 'eval(a)\neval(b)\nfim').linha, 2);
  assert.strictEqual(achadoDe('^$', 'a\n\nb\nc', 'a\n\nb\n\nc').linha, 4);
});

test('#96: o aviso diz qual regra demorou e qual falhou', () => {
  const lista = ['(a+)+$', 'senha'];
  lista.causas = { senha: 'sem memoria' };
  const linhas = conteudo.avisoSemConferir('a.js', lista).split('\n');
  assert.ok(linhas.some((l) => l.includes('(a+)+$') && l.includes('demorou') && !l.includes('memoria')), linhas.join('\n'));
  assert.ok(linhas.some((l) => l.includes('senha') && l.includes('sem memoria') && !l.includes('demorou')), linhas.join('\n'));
});

test('#96: a ancora de uma alternativa nao faz a vazia contar; o nome herdado vale como padrao', () => {
  assert.strictEqual(achadoDe('^foo|', 'a', 'ab'), null);
  assert.strictEqual(achadoDe('(?:|^foo)', 'a', 'ab'), null);
  assert.strictEqual(achadoDe('^foo|', 'a', 'foo').linha, 1);
  const lista = conteudo.conferir({ conteudoBloqueado: [] }, '', '').semConferir;
  lista.push('constructor', 'toString');
  assert.match(conteudo.avisoSemConferir('a.js', lista), /"constructor": demorou/);
});

test('#96: a linha apontada e a do casamento a mais, mesmo com a linha do antigo tambem mudada', () => {
  assert.strictEqual(achadoDe('eval', 'eval(a)\nfoo', 'eval(b)\nfoo eval').linha, 2);
});
