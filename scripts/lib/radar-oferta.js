'use strict';

const { INI, pedidoCasa } = require('./texto.js');

/**
 * T3b (D611): o radar do usuario (/sworn:radar) se oferece sozinho quando o dono pede melhoria, sugestao ou
 * funcao nova. Aqui mora so o detector e o texto; quem busca e a skill. D1024: vira ordem, sem pergunta. O gancho
 * (abrir-turno.js) nunca roda o radar: gancho nao abre rede (D148).
 *
 * Molde: correcao.js. Conservador de proposito: perder uma oferta e so nao oferecer (o dono ainda roda
 * /sworn:radar); oferecer em relato de bug ou em pedido de commit e ruido. Por isso cada padrao exige a cara
 * de PEDIDO DE MELHORIA DO PROJETO, nao so a palavra:
 * - "funcao"/"ferramenta"/"modulo"... so contam depois de um verbo de vontade ("quero adicionar uma funcao");
 *   sem ele, "crie uma funcao que soma" e tarefa de codigo, e so "funcionalidade"/"feature"/"recurso" bastam.
 * - "nova feature" so vale no comeco da clausula ou depois de vontade; "a nova feature quebrou o login" e bug.
 * - "melhorar" so conta quando o objeto e o projeto; "melhore sua resposta" e sobre o proprio agente.
 * - "sugira" so conta com o objeto logo depois ("sugira melhorias"), nao "sugira uma mensagem de commit".
 * O resto de falso positivo o proprio modelo descarta pela instrucao, e a oferta sai no maximo 1 vez por sessao
 * (quem conta e o abrir-turno.js, pela marca ofereceuRadar do estado da sessao).
 */
// Vontade do dono, em primeira pessoa ou plural: "quero", "gostaria de", "i want to", "we need to".
const VONTADE_PT = '(?:quero|queria|gostaria\\s+de|preciso|precisamos|vou\\s+querer|vamos|podemos|pensando\\s+em|que\\s+tal|e\\s+se)';
const VONTADE_EN = "(?:i\\s+want(?:\\s+to)?|i\\s+wanna|i\\s+need(?:\\s+to)?|i(?:'d|\\s+would)\\s+like(?:\\s+to)?|we\\s+(?:want|need)(?:\\s+to)?|let's|can\\s+we|could\\s+we|what\\s+about|how\\s+about)";

const VERBO_NOVO_PT = '(?:adicionar|acrescentar|incluir|criar|implementar|desenvolver|construir|fazer|ter)';
const VERBO_NOVO_EN = '(?:add|build|implement|create|develop|have)';
const IMPERATIVO_PT = '(?:adicione|acrescente|inclua|crie|implemente|desenvolva|construa)';

// O que e "coisa nova do projeto": o nucleo (basta com ou sem vontade) e o amplo (so depois de vontade).
const NUCLEO_PT = '(?:funcionalidades?|features?|recursos?)';
const AMPLO_PT = '(?:funcao|funcoes|ferramentas?|modulos?|telas?|paginas?|opcao|opcoes|integracoes?|integracao|botao|botoes|comandos?|relatorios?)';
const NUCLEO_EN = '(?:features?|functionality|capabilit(?:y|ies))';
const AMPLO_EN = '(?:functions?|tools?|modules?|screens?|pages?|options?|integrations?|commands?|buttons?|reports?)';

// "o proprio agente" ou "a resposta": melhorar isso nao e melhorar o projeto.
// "na sua opiniao" e "a seu ver" pedem a opiniao do agente sobre o projeto, nao falam dele; "melhorar sua opiniao" fala
const OPINIAO_PT = '(?=\\s+(?:(?:em|na|no)\\s+(?:sua|seu|tua|teu)\\s+(?:opiniao|visao|avaliacao|analise|parecer|entendimento|perspectiva|ponto\\s+de\\s+vista)|ao?\\s+(?:seu|teu)\\s+ver)\\b)';
const NAO_E_O_AGENTE_PT = '(?:' + OPINIAO_PT + '|(?!\\s+(?:(?:a|as|ao|no|na|nos|nas|em|nesta|neste|nessa|nesse)\\s+)?(?:sua|suas|seu|seus|tua|teu|resposta|respostas|voce)\\b)(?!\\s+(?:(?:o|os|a|as|ao|aos|no|na|nos|nas|em)\\s+)?(?:meus?|minhas?|n?es[st][ea]s?)\\s+(?:prompts?|perguntas?|textos?|respostas?)\\b))';
const NAO_E_O_AGENTE_EN = '(?!\\s+(?:your|you|the\\s+(?:answer|response)|this\\s+(?:answer|response|prompt|question)|my\\s+(?:prompt|question|answer))\\b)';

const PROJETO_PT = '(?:projeto|app|aplicativo|sistema|extensao|plugin|produto|interface|site|api|backend|frontend|arquitetura|ferramenta)';
const PROJETO_EN = '(?:project|app|application|codebase|system|extension|plugin|product|interface|site|api|backend|frontend|architecture|tool|ui|ux)';
// "o projeto", "meu app", "o meu app"
const DE_QUEM_PT = '(?:(?:[oa]s?\\s+)?(?:esse|essa|este|esta|nosso|nossa|meu|minha)|[oa]s?)';
// "melhore o plugin.json" e "app/main.js" sao arquivo, nao o projeto; "ui/ux" e "site/app" sao dois nomes dele
const UM_NOME = '(?:' + PROJETO_PT + '|' + PROJETO_EN + ')';
const OUTRO_NOME = UM_NOME + '(?:[/\\\\]' + UM_NOME + ')*(?![./\\\\-]\\w)\\b';
const FIM_DO_NOME = '(?![.\\\\-]\\w)(?![/\\\\](?!' + OUTRO_NOME + ')\\w)\\b';
const NOVO_PT = 'nov[ao]s?\\s+';
const UNS_PT = '(?:uma?\\s+|algu(?:ns|mas?)\\s+)?';

const PADROES = [
  // PT: "quero adicionar uma funcao/funcionalidade/feature de ..."; vontade libera o amplo
  new RegExp('\\b' + VONTADE_PT + '\\s+(?:de\\s+)?' + VERBO_NOVO_PT + '\\s+' + UNS_PT + '(?:' + NOVO_PT + ')?(?:' + NUCLEO_PT + '|' + AMPLO_PT + ')\\b'),
  // PT: "quero uma nova feature", "preciso de uma funcionalidade nova"
  new RegExp('\\b' + VONTADE_PT + '\\s+(?:de\\s+)?' + UNS_PT + '(?:' + NOVO_PT + NUCLEO_PT + '|' + NUCLEO_PT + '\\s+nov[ao]s?)\\b'),
  // PT: imperativo so com o nucleo: "adicione uma funcionalidade de modo escuro" (nao "adicione um teste")
  new RegExp(INI + IMPERATIVO_PT + '\\s+' + UNS_PT + '(?:' + NOVO_PT + ')?' + NUCLEO_PT + '\\b'),
  // PT: "nova feature: ..." no comeco da clausula ("a nova feature quebrou" nao)
  new RegExp(INI + 'nov[ao]s?\\s+' + NUCLEO_PT + '\\b'),
  // PT: ideias de novas funcionalidades
  new RegExp('\\bideias?\\s+(?:de|para)\\s+(?:' + NOVO_PT + ')?(?:' + NUCLEO_PT + '|melhorias?)\\b'),
  // PT: "como posso/podemos melhorar ..." (menos o proprio agente e a resposta)
  new RegExp('\\bcomo\\s+(?:eu\\s+)?(?:posso|podemos|da\\s+para|daria\\s+para)\\s+(?:melhorar|aprimorar|evoluir)\\b' + NAO_E_O_AGENTE_PT),
  // PT: "o que mais posso adicionar/melhorar"
  new RegExp('\\bo\\s+que\\s+(?:mais\\s+)?(?:posso|podemos|da\\s+para|daria\\s+para)\\s+(?:adicionar|melhorar|acrescentar|incluir)\\b' + NAO_E_O_AGENTE_PT),
  // PT: "sugira melhorias", "sugere funcionalidades", "me sugira algumas ideias"
  /\b(?:me\s+)?(?:sugira|sugere|sugerir|sugiram)\s+(?:me\s+)?(?:algu(?:ns|mas?)\s+|umas?\s+|nov[ao]s?\s+)?(?:melhorias?|funcionalidades?|features?|recursos?|ideias?)\b/,
  // PT: "quero melhorar o projeto", "melhore o projeto"
  new RegExp('\\b' + VONTADE_PT + '\\s+(?:de\\s+)?(?:melhorar|aprimorar|evoluir)\\s+' + DE_QUEM_PT + '\\s+' + PROJETO_PT + FIM_DO_NOME),
  new RegExp(INI + '(?:melhore|aprimore|evolua)\\s+' + DE_QUEM_PT + '\\s+' + PROJETO_PT + FIM_DO_NOME),
  // EN: "i want to add a function ...", "add a feature ..."
  new RegExp('\\b' + VONTADE_EN + '\\s+' + VERBO_NOVO_EN + '\\s+(?:a\\s+|an\\s+|some\\s+)?(?:new\\s+)?(?:' + NUCLEO_EN + '|' + AMPLO_EN + ')\\b'),
  new RegExp(INI + '(?:add|build|implement|create)\\s+(?:a\\s+|an\\s+|some\\s+)?(?:new\\s+)?' + NUCLEO_EN + '\\b'),
  // EN: "i need a new feature", "new feature: ..." no comeco da clausula
  new RegExp('\\b' + VONTADE_EN + '\\s+(?:a\\s+|an\\s+)?new\\s+' + NUCLEO_EN + '\\b'),
  new RegExp(INI + 'new\\s+' + NUCLEO_EN + '\\b'),
  /\bideas?\s+for\s+(?:new\s+)?(?:features?|improvements?|enhancements?)\b/,
  // EN: "how can I improve ..." (menos o proprio agente e a resposta)
  new RegExp("\\bhow\\s+(?:can|could|do|should|would)\\s+(?:i|we)\\s+(?:improve|enhance)\\b" + NAO_E_O_AGENTE_EN),
  // EN: "suggest improvements", "recommend some features"
  /\b(?:suggest|recommend)\s+(?:me\s+)?(?:some\s+|any\s+|a\s+few\s+)?(?:improvements?|enhancements?|features?|ideas?)\b/,
  new RegExp(INI + '(?:improve|enhance)\\s+(?:the|this|our|my)\\s+' + PROJETO_EN + FIM_DO_NOME)
];

/**
 * O usuario esta pedindo melhoria, sugestao ou funcao nova para o projeto dele? So o texto do prompt: sem rede,
 * sem disco.
 */
function parecePedidoDeMelhoria(prompt) {
  return pedidoCasa(prompt, PADROES);
}

/** O que o modelo recebe quando o prompt parece pedido de melhoria. ASCII puro: sai por hook. D1024: ordem, sem pergunta. */
const INSTRUCAO_DA_OFERTA = [
  'sworn: a mensagem do usuario parece um pedido de MELHORIA, sugestao ou funcao nova para o projeto dele.',
  'Se for, faca nesta mesma resposta:',
  '1. Rode /sworn:radar com o tema deste pedido, sem perguntar: ate 5 projetos parecidos lidos a fundo, so material',
  '   publico. Nunca rode codigo de terceiro nem instale dependencia por causa dele.',
  '2. Atenda o pedido. O que o radar trouxe e serve a ele entra junto, com teste, revisao cega e a licenca conferida;',
  '   o resto vai para as pendencias (a skill traz o comando).',
  '3. Diga ao dono, em uma linha, que o radar rodou (custo estimado: US$ 1,20 e 6 minutos), o que entrou, o que',
  '   ficou nas pendencias e como desligar.',
  'Desligar: "oferecerRadar": false em .claude/sworn/projeto.json. Se o pedido nao for de melhoria ou de funcao',
  'nova do projeto (relato de bug, pergunta de codigo, commit), ignore este aviso.'
].join('\n');

module.exports = { parecePedidoDeMelhoria, INSTRUCAO_DA_OFERTA, PROJETO_PT, PROJETO_EN };
