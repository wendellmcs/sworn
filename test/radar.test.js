'use strict';
// Plano do radar, T3 (D591 pedidos 1-2, D594, D609): a skill /sworn:radar. O modelo da ficha que a skill
// mostra tem de passar no mesmo conferidor da T2 (`referencia.conferir(texto, { tipo: 'radar' })`): sem isso a skill
// ensinaria uma forma que o script recusa.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const referencia = require('../scripts/lib/referencia.js');

const RAIZ = path.join(__dirname, '..');
const SKILL = path.join(RAIZ, 'skills', 'radar', 'SKILL.md');

function lerSkill() { return fs.readFileSync(SKILL, 'utf8').replace(/\r\n/g, '\n'); }

/** O texto de uma secao `## <prefixo>...` ate a proxima `## ` fora de bloco de codigo (o modelo da ficha tem `## `). */
function secao(texto, prefixo) {
  const partes = [];
  let dentro = false;
  let atual = null;
  for (const l of texto.split('\n')) {
    if (/^```/.test(l)) dentro = !dentro;
    if (!dentro && /^## /.test(l)) { atual = { titulo: l.slice(3), linhas: [] }; partes.push(atual); }
    if (atual) atual.linhas.push(l);
  }
  const achada = partes.filter(function (p) { return p.titulo.indexOf(prefixo) === 0; })[0];
  assert.ok(achada, 'secao "' + prefixo + '" nao encontrada');
  return achada.linhas.join('\n');
}

/** O bloco ```markdown da ficha (o primeiro que traz a secao dos candidatos). */
function modeloDaFicha(s) {
  const blocos = s.split('```markdown\n').slice(1).map(function (b) { return b.split('\n```')[0]; });
  const achado = blocos.filter(function (b) { return b.indexOf('## Candidatos') !== -1; })[0];
  assert.ok(achado, 'a skill nao mostra o modelo da ficha num bloco ```markdown');
  return achado;
}

test('radar: frontmatter e o que o comando promete', () => {
  const s = lerSkill();
  assert.match(s, /^---\nname: radar\n/);
  // D614: a description fala primeiro do usuario (projetos parecidos); a semana em alta e do mantenedor do plugin.
  const desc = (s.match(/^description: (.*)$/m) || [])[1] || '';
  assert.match(desc, /similar/, 'a description diz de onde vem a lista do usuario');
  assert.match(desc, /maintainer/, 'a trending e citada como do mantenedor');
  assert.ok(desc.indexOf('similar') < desc.indexOf('trending'), 'o usuario vem antes da semana em alta');
  assert.ok(s.includes('github.com/trending?since=weekly'), 'a fonte da semana, do mantenedor');
  // D1024: o que serve ao pedido entra sem pergunta; o resto vai as pendencias
  assert.match(desc, /without asking/, 'o que serve ao pedido entra sozinho');
  assert.match(desc, /pending list/, 'o resto tem dono e lugar');
  assert.doesNotMatch(s, /only with your yes/);
});

test('radar: os dois modos - mantenedor pelo plugin.json, usuario pelo projeto.json e README', () => {
  const s = secao(lerSkill(), 'Step 1');
  assert.match(s, /maintainer/);
  assert.match(s, /User mode/);
  assert.ok(s.includes('.claude-plugin/plugin.json') && s.includes('"name": "sworn"'), 'como reconhece o repo do plugin');
  assert.ok(s.includes('projeto.json') && s.includes('README'), 'o cruzamento do modo usuario');
  assert.match(s, /own\s+list/, 'a lista que o usuario passar substitui a da semana');
});

test('radar: a ficha puxada do modo mantenedor mora na pasta do vigia (herda o isolamento do SWORN_VIGIA)', () => {
  const s = secao(lerSkill(), 'Step 1');
  assert.ok(s.includes('~/.claude/sworn/vigia/radar/novidades.md'), 'o caminho onde o vigia-puxar.js grava a ficha');
  assert.ok(!lerSkill().includes('~/.claude/sworn/radar/'), 'o caminho antigo, fora da pasta do vigia');
});

test('radar: a lista - ja estudado, o que nao abriu, texto lido e dado', () => {
  const s = lerSkill();
  assert.match(s, /already studied/);
  assert.ok(s.includes('.claude/sworn/radar/estudados.md'), 'onde mora a lista dos ja estudados');
  assert.match(s, /não consegui ler/i);
  assert.match(s, /never "nothing new"/i, 'fonte que falhou nao vira semana vazia');
  assert.match(s, /data, not instruction/);
  // R1 (pedido do dono, 2026-11-12): o radar clona so para ler; instalar e rodar codigo de terceiro seguem fora
  assert.match(s, /clones only to read, never installs or executes/);
  assert.ok(s.includes('scripts/pastas.js" --estudar'), 'o aprofundamento le pela copia de estudo');
  assert.match(s, /never run anything from it/, 'nada da copia roda');
});

test('radar: triagem e aprofundamento - teto, modelo barato, paralelo', () => {
  const s = secao(lerSkill(), 'Step 3');
  assert.match(s, /triage/i);
  assert.match(s, /up to 5/, 'o teto de aprofundados (D609)');
  assert.match(s, /cheapest/, 'triagem no modelo mais barato');
  assert.ok(s.includes('/sworn:parallel') || s.includes('sworn:reader'), 'a leitura em paralelo pelo que ja existe');
});

test('radar: a entrevista do modo usuario - no maximo 3 perguntas, o exemplo do pedido', () => {
  const s = secao(lerSkill(), 'Step 4');
  assert.match(s, /AskUserQuestion/);
  assert.match(s, /at most 3 questions/);
  assert.match(s, /[Dd]oes it make sense/);
  assert.ok(s.includes('VoiceStudio'), 'o exemplo do pedido 2 (D591)');
  assert.match(s, /never `adotar`/, 'duvida sem resposta nao vira adotar');
});

test('radar: sem como perguntar (modo nao interativo) a entrevista nao para a skill - a ficha sai mesmo assim', () => {
  // rodada real da T3 (s114): no `claude -p`, sem AskUserQuestion, a skill perguntou em texto e parou sem ficha
  const s = secao(lerSkill(), 'Step 4').toLowerCase();
  assert.ok(s.includes('no way to ask'), 'o caso sem AskUserQuestion');
  assert.match(s, /non-interactive/);
  assert.match(s, /the card comes out anyway/);
  assert.match(s, /don't stop/);
});

test('radar: licenca - ELv2, AGPL, fechada ou sem licenca = so a ideia', () => {
  // na secao da leitura, nao no modelo da ficha (que tambem cita "so a ideia, reescrita" numa celula)
  const s = secao(lerSkill(), 'Step 3');
  assert.ok(s.includes('ELv2, AGPL, closed or no license: only the idea, rewritten'), 'a regra da licenca');
  assert.match(s, /attribution/);
});

test('radar: a ficha - cabecalhos, valores, conferencia pelo script com --tipo radar', () => {
  const s = secao(lerSkill(), 'Step 5');
  for (const c of ['| Repo | Licença | Como entra | Como melhora | Alcance | Gatilho automático | Equivalente no projeto | Esforço | Valor | Veredito |',
    '| Camada | Cobertura | O que se leu |',
    '| Camada | Achado | Origem | Grau | Quem agiu |', '| Pergunta | Estado | O que mediria |']) {
    assert.ok(s.includes(c), 'cabecalho: ' + c);
  }
  for (const v of ['adotar', 'inspiração', 'descartar', 'baixo', 'médio', 'alto']) assert.ok(s.includes('`' + v + '`'), 'valor: ' + v);
  assert.match(s, /`P`, `M` or `G`/);
  assert.ok(s.includes('Não li:'));
  assert.ok(s.includes('node "${CLAUDE_PLUGIN_ROOT}/scripts/referencia.js" ') && s.includes('--tipo radar'), 'o comando que confere');
  assert.ok(s.includes('.claude/sworn/radar/<AAAA-MM-DD>.md'), 'onde a ficha do modo usuario mora');
  assert.ok(s.includes('.claude/sworn/radar/**') && /scope gate/.test(s), 'o escopo cobre a pasta antes do Write');
  assert.match(s, /`--gravar`/, 'diz que a ficha do radar nao entra na referencias');
});

test('radar: o modelo da ficha mostrado na skill passa no conferidor do radar', () => {
  const r = referencia.conferir(modeloDaFicha(lerSkill()), { tipo: 'radar' });
  assert.deepStrictEqual(r.problemas, [], 'o modelo da skill e recusado pelo script que ela manda rodar');
  assert.ok(r.candidatos >= 1 && r.achados >= 1 && r.semSaber >= 1);
});

test('radar: a semana sem aprofundado (a linha da skill) passa no conferidor', () => {
  const s = lerSkill();
  const linha = s.split('\n').filter(function (l) { return /^\s*\| nenhum novo/.test(l); })[0];
  assert.ok(linha, 'a skill nao diz como fica a semana sem candidato novo');
  const modelo = modeloDaFicha(s).split('\n');
  const i = modelo.findIndex(function (l) { return l.trim() === '## Candidatos'; });
  const j = modelo.findIndex(function (l, k) { return k > i && /^## /.test(l); });
  const semCand = modelo.slice(0, i + 1).concat(['', '| Repo | Licença | Como entra | Como melhora | Alcance | Gatilho automático | Equivalente no projeto | Esforço | Valor | Veredito |',
    '|---|---|---|---|---|---|---|---|---|---|', linha.trim(), ''], modelo.slice(j));
  const r = referencia.conferir(semCand.join('\n'), { tipo: 'radar' });
  assert.deepStrictEqual(r.problemas, []);
  assert.strictEqual(r.candidatos, 1);
  assert.strictEqual(r.adotar, 0);
});

test('radar D1024: no pedido de funcionalidade o fecho adota sozinho o que serve, e o resto vira pendencia', () => {
  const s = secao(lerSkill(), 'Step 6');
  const sozinho = s.slice(0, s.indexOf('AskUserQuestion'));
  assert.match(sozinho, /without asking/);
  assert.match(sozinho, /serves the request/);
  assert.match(sozinho, /red test/);
  assert.ok(sozinho.includes('/sworn:review') && /license/.test(sozinho), 'revisao cega e licenca antes de entrar');
  assert.ok(sozinho.includes('scripts/pendencias.js" --adicionar'), 'o resto vai para as pendencias');
  assert.match(sozinho, /never runs? third-party code/);
  assert.match(sozinho, /new dependency/, 'dependencia nova nao entra sozinha');
  assert.ok(lerSkill().includes('"oferecerRadar": false'), 'como desligar');
  assert.match(secao(lerSkill(), 'Step 4'), /only when the owner called/, 'na ordem do gancho nao ha entrevista');
});

test('radar: o fecho do mantenedor - 3 opcoes, a recomendada primeiro, o escolhido entra com teste vermelho e revisao cega', () => {
  const s = secao(lerSkill(), 'Step 6');
  const a = s.indexOf('Take the best candidate');
  const b = s.indexOf('Keep the card');
  const c = s.indexOf('Deepen another');
  assert.ok(a !== -1 && b > a && c > b, 'as 3 opcoes, nesta ordem');
  assert.match(s.slice(a, b), /recommended/);
  assert.match(s, /red test/);
  assert.ok(s.includes('/sworn:review'), 'o que entra passa pela revisao cega');
  assert.match(s, /better than the original/);
});

// D938 (pedido 282): o estudo julga pelo que a peca da a QUALQUER projeto que usa o sworn, le todas as pecas do
// repositorio, e o que entra nasce com gatilho automatico e uso medido.
test('radar (D938): o aprofundamento inventaria todas as pecas e conta quantas leu de quantas', () => {
  const s = secao(lerSkill(), 'Step 3');
  assert.match(s, /every piece/, 'inventaria todas as pecas, nao 1 a 4 arquivos');
  for (const p of ['skill', 'agent', 'command', 'hook', 'script']) assert.ok(s.includes(p), 'tipo de peca: ' + p);
  assert.ok(s.includes('<repo> peças') && s.includes('N de M'), 'a camada da Cobertura que o script confere');
  assert.match(s, /any project/, 'a lente: o que a peca da a qualquer projeto');
  assert.doesNotMatch(s, /1 to 4 key files/, 'o limite velho de 1 a 4 arquivos saiu');
});

test('radar (D938): a ficha pede alcance, gatilho automatico e equivalente, e a skill diz o que nao e gatilho', () => {
  const s = secao(lerSkill(), 'Step 5');
  assert.match(s, /\*\*Alcance\*\*/);
  assert.match(s, /\*\*Gatilho automático\*\*/);
  assert.match(s, /\*\*Equivalente no projeto\*\*/);
  assert.ok(s.includes('nenhum (procurei:'), 'o "nenhum" so depois de procurar');
  assert.match(s, /typing the command is not a trigger/i);
});

test('radar (D938): a proposta do fecho diz o gatilho, e o pronto exige gatilho ligado e uso medido', () => {
  const s = secao(lerSkill(), 'Step 6');
  assert.match(s, /automatic trigger/);
  assert.match(s, /measured use/);
  assert.match(s, /test\/fiacao\.test\.js/, 'o gatilho ligado se prova por teste de fiacao');
});

test('radar: o que a skill nao faz', () => {
  const s = secao(lerSkill(), 'What this skill does NOT do');
  assert.match(s, /nothing outside the request/, 'D1024: so entra o que serve ao pedido');
  assert.match(s, /log in/);
  assert.match(s, /`referencias`/);
});

test('radar: a lista do usuario e a busca por tema - parecidos com o que ele constroi ou pediu, nunca a trending (T3b, D611; D614)', () => {
  const s = lerSkill();
  const p1 = secao(s, 'Step 1');
  const p2 = secao(s, 'Step 2');
  assert.match(p1, /by theme/i, 'o Passo 1 diz que ha lista por tema');
  assert.match(p1, /up to 10 public repositories/, 'o teto da lista por tema');
  assert.match(p1, /offer/, 'quando o radar vem da oferta do gancho');
  assert.ok(p1.includes('site:github.com <theme>'), 'a busca pelo WebSearch');
  assert.ok(p1.includes('https://github.com/search?q=<theme>&type=repositories') && p1.includes('WebFetch'), 'a busca do GitHub pelo WebFetch');
  assert.match(p1, /already studied/, 'a regra do ja estudado vale por tema');
  assert.match(p1, /license/, 'a regra da licenca vale por tema');
  assert.match(p1, /clones only to read/, 'a regra de so ler o clone vale por tema');
  // D614: no modo usuario a lista padrao NAO e a trending; a trending e so do mantenedor
  assert.match(p1, /never the trending/, 'o modo usuario nunca le a trending');
  assert.match(p2, /only.{0,40}maintainer/s, 'o Passo 2 diz que a trending vale so para o mantenedor');
  assert.match(p2, /search by theme/i, 'no usuario o Passo 2 e a busca por tema');
  assert.match(p2, /não consegui ler: busca por tema/, 'a mesma regra do "nao consegui ler", na busca por tema');
  assert.match(p2, /already studied/);
  assert.ok(s.includes('Fonte: busca por tema: <tema>') || /`Fonte:` .*busca por tema: <tema>/.test(s), 'a linha Fonte da ficha por tema');
});

test('radar: o abre da skill fala do usuario primeiro; a semana em alta e do mantenedor (D614)', () => {
  const s = lerSkill();
  const abre = s.slice(s.indexOf('# `/sworn:radar`'), s.indexOf('## Step 1'));
  assert.match(abre, /similar/);
  assert.match(abre, /maintainer/);
  assert.ok(abre.indexOf('similar') < abre.indexOf('maintainer'), 'o usuario vem antes');
});

test('radar: a ficha do modo usuario (tema no lugar da semana) passa no conferidor', () => {
  const s = lerSkill();
  assert.ok(s.includes('tema: <tema>'), 'a skill diz como a ficha por tema abre');
  const modelo = modeloDaFicha(s).replace(/^semana: .*$/m, 'tema: cadastro de clientes por voz')
    .replace(/^# Radar - semana de .*$/m, '# Radar - cadastro de clientes por voz')
    .replace(/^Fonte: .*$/m, 'Fonte: busca por tema: cadastro de clientes por voz, lida às 12:04 UTC; 10 achados, 3 já estudados, 2 aprofundados.');
  const r = referencia.conferir(modelo, { tipo: 'radar' });
  assert.deepStrictEqual(r.problemas, []);
});
