'use strict';
// Plano do radar, T3b (D611): o radar do usuario se oferece sozinho quando o pedido e de melhoria, sugestao ou
// funcao nova. Molde: correcao.test.js. O detector e conservador de proposito: perder uma oferta e so nao oferecer
// (o dono ainda roda /sworn:radar); oferecer em relato de bug ou em pedido de commit e ruido. A fiacao no gancho
// (1 vez por sessao, chave, repo do plugin, subagente) esta em fiacao.test.js.
const test = require('node:test');
const assert = require('node:assert');
const oferta = require('../scripts/lib/radar-oferta.js');

const POSITIVOS = [
  // PT
  'quero adicionar uma função de exportar relatório em CSV', 'Quero adicionar uma funcao de busca', 'gostaria de criar uma nova funcionalidade de login',
  'preciso implementar um recurso de notificações', 'queria incluir uma ferramenta de backup no app',
  'como posso melhorar este projeto?', 'como posso melhorar o app', 'como podemos aprimorar a interface?',
  'sugere melhorias', 'Sugira melhorias para o projeto', 'me sugira algumas funcionalidades', 'sugere umas ideias',
  'nova feature: exportar para PDF', 'quero uma nova feature de filtros', 'tenho ideias de novas funcionalidades',
  'adicione uma funcionalidade de modo escuro', 'crie uma feature de favoritos',
  'o que mais posso adicionar ao projeto?', 'quero melhorar o projeto', 'melhore o projeto', 'quero aprimorar a extensão',
  // EN
  'I want to add a function that exports reports', 'add a feature to export CSV', 'Add a new feature for dark mode',
  'how can I improve this project?', 'how could we improve the app', 'how can I improve the codebase',
  'suggest improvements', 'Suggest some features for this tool', 'can you recommend improvements',
  'new feature: favorites', 'I need a new feature for search', 'ideas for new features', 'improve the project',
  "i'd like to build a new integration with slack",
  // dois nomes do projeto unidos por barra
  'improve the ui/ux', 'melhore o site/app', 'quero melhorar o frontend/backend',
  // o masculino e o adjetivo depois do nome
  'preciso de uma funcionalidade nova', 'adicione um novo recurso de exportação', 'quero criar um novo relatório',
  'quero um novo recurso', 'quero adicionar alguns novos botões', 'ideias de novos recursos', 'sugira novos recursos'
];

const NEGATIVOS = [
  // relato de bug
  'o botão parou de funcionar', 'o botao para de funcionar quando clico duas vezes', 'o login nunca mais funcionou',
  'a nova feature quebrou o login', 'a função nova retorna undefined', 'corrija o bug na função de login',
  // pergunta de codigo
  'onde está a função calcularTotal?', 'onde esta a funcao X', 'explique a função de login', 'what does this function do?',
  'where is the add function defined?',
  // "melhorar" sobre o proprio agente ou a resposta
  'melhore o plugin.json', 'improve the app.js', 'melhore sua resposta', 'melhore a resposta', 'como posso melhorar sua resposta?', 'como posso melhorar o meu prompt',
  'o que posso melhorar no meu prompt?', 'o que posso melhorar na sua resposta?', 'melhore o app/main.js', 'improve the site/index.html',
  'improve your answer', 'how can I improve your answer?','how can i improve my prompt', 'faça uma resposta melhor',
  // pedido de commit e rotina
  'faça o commit', 'commit as mudanças', 'faça o commit das melhorias', 'sugira uma mensagem de commit com as melhorias',
  'commit the changes', 'rode os testes', 'adicione um teste', 'adicione o next.js ao projeto', 'crie uma função que soma dois números',
  'add a unit test', 'push the branch',
  '', '   ', 'segue'
];

test('radar-oferta: detecta pedido de melhoria, sugestao ou funcao nova (PT e EN)', () => {
  const erros = POSITIVOS.filter((p) => !oferta.parecePedidoDeMelhoria(p));
  assert.deepStrictEqual(erros, [], 'nao reconheceu: ' + erros.join(' | '));
});

test('radar-oferta: relato de bug, pergunta de codigo, melhorar o proprio agente e commit nao sao pedido de melhoria', () => {
  const erros = NEGATIVOS.filter((p) => oferta.parecePedidoDeMelhoria(p));
  assert.deepStrictEqual(erros, [], 'reconheceu a mais: ' + erros.join(' | '));
});

test('radar-oferta: entrada que nao e texto nunca dispara, e o relatorio de subagente tambem nao', () => {
  for (const v of [undefined, null, 42, {}, [], true]) assert.strictEqual(oferta.parecePedidoDeMelhoria(v), false);
  // D477/D484: o prompt que veio de subagente (relatorio citando um pedido) nao e o dono pedindo.
  const texto = require('../scripts/lib/texto.js');
  const relatorio = '<task-notification>\n<result>o dono disse: quero adicionar uma funcao de exportar</result>\n</task-notification>';
  assert.strictEqual(texto.veioDeSubagente(relatorio), true, 'controle: o filtro de texto.js reconhece o relatorio');
  assert.strictEqual(oferta.parecePedidoDeMelhoria(relatorio), false);
});

test('radar-oferta: quem diz se o radar esta ligado e o automatico.js, e a chave antiga segue valendo (D1024)', () => {
  const auto = require('../scripts/lib/automatico.js');
  // a funcao propria so lia oferecerRadar e ignorava a chave automatico: saiu, para ninguem voltar a chama-la
  assert.strictEqual(oferta.ligada, undefined);
  assert.strictEqual(auto.ligada({}, 'radar'), true);
  assert.strictEqual(auto.ligada({ oferecerRadar: true }, 'radar'), true);
  assert.strictEqual(auto.ligada({ oferecerRadar: 'false' }, 'radar'), true, '"false" entre aspas nao desliga (D388, D415)');
  assert.strictEqual(auto.ligada({ oferecerRadar: 0 }, 'radar'), true);
  assert.strictEqual(auto.ligada({ oferecerRadar: false }, 'radar'), false);
  assert.strictEqual(auto.ligada({ automatico: { radar: false } }, 'radar'), false);
});

test('radar-oferta: a instrucao e ASCII puro (sai por hook) e traz o combinado', () => {
  const t = oferta.INSTRUCAO_DA_OFERTA;
  assert.match(t, /^[\x00-\x7f]*$/, 'additionalContext tem de ser ASCII: ' + JSON.stringify(t));
  // D1024: ordem, sem pergunta
  assert.ok(!/AskUserQuestion|opcoes|sem o sim/.test(t), t);
  assert.match(t, /sem perguntar/);
  assert.match(t, /ate 5/, 'o teto do que se le a fundo');
  assert.match(t, /licenca/);
  assert.match(t, /teste/);
  assert.match(t, /revisao cega/);
  assert.match(t, /pendencias/);
  assert.match(t, /nunca rode codigo/i);
  assert.ok(t.indexOf('"oferecerRadar": false') !== -1, 'como desligar, com a chave');
  assert.ok(t.indexOf('/sworn:radar') !== -1, 'qual comando roda com o sim');
  assert.match(t, /busca por tema|tema deste pedido/, 'projetos parecidos com o tema do pedido');
  assert.ok(t.indexOf('/sworn:radar') < t.indexOf('Atenda o pedido'), 'o radar vem antes do trabalho em que ele entra');
  assert.match(t, /o radar rodou \(custo estimado: US\$ 1,20 e 6 minutos\)/, 'o custo, dito como estimativa');
  assert.match(t, /uma linha, que o radar rodou.*\n?.*como desligar/, 'o dono fica sabendo do gasto');
  assert.ok(t.indexOf('scripts/') === -1, 'caminho relativo nao existe no projeto do usuario; a skill traz o comando');
  assert.match(t, /ignore/, 'quando nao e pedido de melhoria, ignora');
});

test('radar-oferta: tres nomes com barra, "na sua opiniao" e o prompt do dono', () => {
  for (const p of ['melhore o site/app/api', 'improve the frontend/backend/api', 'o que podemos melhorar na sua opinião?',
    'como posso melhorar na sua opinião', 'o que podemos melhorar na sua avaliação?',
    'o que podemos melhorar a seu ver?', 'o que posso melhorar no seu ponto de vista?', 'o que posso adicionar ao meu projeto?']) {
    assert.ok(oferta.parecePedidoDeMelhoria(p), p);
  }
  for (const p of ['melhore o site/app/main.js', 'o que posso adicionar ao meu prompt?', 'o que posso melhorar nesta resposta?',
    'o que posso acrescentar à minha pergunta?', 'como posso melhorar meus prompts?', 'o que posso incluir nas suas respostas?',
    'como posso melhorar na sua resposta?', 'o que posso melhorar neste prompt?', 'o que posso melhorar nesta pergunta?',
    'o que posso adicionar no seu prompt?', 'como posso melhorar sua avaliação?', 'how can I improve this prompt?']) {
    assert.ok(!oferta.parecePedidoDeMelhoria(p), p);
  }
});
