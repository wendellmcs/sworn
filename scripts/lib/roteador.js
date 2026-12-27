'use strict';
/*
 * G4a (pedido 262, D928): o momento certo. O roteador diz o tipo da tarefa - pela mensagem do dono (abrir-turno.js) e
 * pela edicao (portao-escopo.js) - e da, uma vez por sessao e por tipo, a linha com a peca do sworn que serve a ele.
 * Cada linha dada e uma ordem do ordens.js (dada / cumprida pela skill da rota), e a auditoria mostra a contagem.
 * G4b: a skill do sworn que ja entrou na sessao cala a rota dela (jaEntrou); a skill local com "padrao" no nome cumpre
 * so a ordem do manual, e a rota de tela segue entrando junto. G4c: a rota de tela carrega a skill design (o roteiro de
 * construir a tela); o playbook e o manual e tambem nao a cala.
 * G4h (pedido 263): a rota de defeito. A frase que fala de erro, bug ou quebra, ou a pilha de erro colada, traz a ordem
 * de reproduzir o defeito com um teste vermelho antes do conserto, e a depuracao por causa raiz, reescrita em texto
 * proprio do obra/superpowers (MIT). Nenhuma skill a cumpre: so o teste visto vermelho (ordens.vermelhoVisto).
 * G4i: a rota de teste. A 1a edicao de um arquivo com nome de teste (vermelho-antes.ehNomeDeTeste) ou o pedido de
 * escrever testes traz a ordem do teste novo vermelho primeiro e da mutacao antes do pronto, e aponta a secao do
 * playbook que as ensina. O teste de componente (.test.tsx) e teste, nao tela. Como a de defeito, so o vermelho a cumpre.
 * D1013: a rota do pedido amplo. Revisar ou elevar o projeto inteiro ("o projeto inteiro", "tudo que ele se propoe",
 * "revisao completa", "10x" ou "padrao AAA" com o projeto na frase) traz o /sworn:elevate; em plan mode basta "revise o
 * projeto", porque o dono ja sinalizou trabalho grande. O estreito (um arquivo, a resposta) e o negado ficam fora.
 * D1029 (pedido 381): a rota do pedido largo. A mensagem com 3 a 20 itens de lista traz a ordem de rodar o
 * /sworn:parallel direto (pela ponte, de despachar os subagentes do harness). Nao e de uma vez por sessao: sai a cada
 * pedido largo (A_CADA_PEDIDO), vale um turno (o abrir-turno.js a revoga no pedido seguinte) e nao mexe no esforco baixo.
 * Cumpre-a o workflow chamado (marcar-trabalho.js) ou o despacho de um subagente de trabalho (portao-agente.js).
 * D1043: a rota do pedido de melhorar. "Melhore o projeto" traz uma linha: leia como "melhore 10x". Medida com juiz cego:
 * ganha no pedido de melhorar e perde no de criar do zero, que por isso nao a recebe. Uma vez por sessao; nada a cumpre,
 * so conta (ordens.SO_CONTA). Com o elevar ou o plano no mesmo pedido ela nao sai: os dois ja pedem isso.
 * Nada aqui lanca: entrada torta devolve lista vazia, e o gancho segue como antes.
 */
const ordens = require('./ordens.js');
const automatico = require('./automatico.js');
const escopo = require('./escopo.js');
const design = require('./design.js');
const marcha = require('./marcha.js');
const glob = require('./glob.js');
const { ehObjeto } = require('./texto.js');
const { ehNomeDeTeste } = require('./vermelho-antes.js');
const { PROJETO_PT, PROJETO_EN, parecePedidoDeMelhoria } = require('./radar-oferta.js');

const TIPOS = ['tela', 'plano', 'etapa', 'diagnosticar', 'aaa', 'bug', 'teste', 'elevar', 'fundo', 'paralelo', 'rapida'];
// As rotas que nao sao de uma vez por sessao: nao entram em `rotasDadas`, e a chave `automatico` de mesmo nome as cala.
const A_CADA_PEDIDO = ['paralelo'];
const TETO_DO_PEDIDO = 20000;
const TETO_DO_ALVO = 200;

// "por que" + quem (o Claude, a sessao, o sworn) + o que deu errado, na mesma frase. "por que o teste falhou?" nao
// entra: sem quem, e pergunta sobre o codigo, nao sobre a sessao. "porque" e "pq" tambem sao "because": so contam
// na frase que termina em "?" ("o teste falhou porque o hook travou" nao e pergunta). O "n" sozinho e o "nao" abreviado
// ("pq vc n seguiu?"), so antes dos mesmos verbos.
const POR_QUE = /\b(?:por\s+que|why)\b/;
const POR_QUE_SO_NA_PERGUNTA = /\b(?:porque|pq)\b/;
const SUJEITO = new RegExp('\\b(?:voce|vc|claude|modelo|agente|ia|sessao|chat|conversa|sworn|plugin|portao|gancho|' +
  'trava|you|model|agent|session|conversation|hook|gate)\\b');
const FALHA = new RegExp('\\b(?:deu errado|falh\\w*|demor\\w*|travou|travaram|travando|quebr\\w*|repet\\w*|ignor\\w*|' +
  'errou|esquec\\w*|dispar\\w*|n(?:ao)? (?:seguiu|fez|leu|rodou|funcion\\w*|obedec\\w*)|fail\\w*|went wrong|go wrong|' +
  'broke|break\\w*|slow|took so long|loop\\w*|stuck|forgot|kept firing)\\b');
const O_QUE_HOUVE = /\bo que (?:aconteceu|houve|deu errado)\b.*\b(?:sessao|chat|conversa)\b|\bwhat (?:happened|went wrong)\b.*\b(?:session|chat|conversation)\b/;
// "nao execute o plano ainda" nao pede o plano; so a negacao colada ao verbo conta ("sem perguntar siga o plano" pede)
const NAO_SIGA = new RegExp('\\b(?:nao|n|nunca|jamais|nem|sem|never|don[^\\w\\s]?t|dont|do not|no need to)' +
  '(?: +(?:precisa|deve|pode|vamos|va|e para|quero que (?:voce|vc)|quero que|quero|queria|need to|want you to|want to))?' +
  // "nao abra ou leia o plan.md": a negacao vale para os dois verbos
  '(?: +\\w+ +(?:ou|or))? +$');
// todo casamento, tambem o que comeca dentro de outro: "nao rode os testes, leia o plan.md" tem o "leia" livre
function casamentos(re, t) {
  const g = new RegExp(re.source, 'g');
  const achados = [];
  for (let m = g.exec(t); m; m = g.exec(t)) { achados.push(m); g.lastIndex = m.index + 1; }
  return achados;
}
const SIGA_O_PLANO = [
  /\b(?:siga|sigam|seguir|segue|execute|executar|executa|implemente|implementar|implementa|cumpra|cumprir|rode|rodar)\s+(?:(?:o|este|esse|nosso|meu)\s+)?plano\b/,
  /\b(?:follow|execute|implement|carry out|run)\s+(?:(?:the|this|my|our)\s+)?plan\b/,
  // o arquivo do plano conta com um verbo de ler ou seguir na mesma frase ("crie um plano.md", "nao mexa no plan.md": nao)
  /\b(?:siga|seguir|segue|execute|executar|implemente|implementar|cumpra|rode|leia|ler|abra|use|follow|implement|run|read|open)\b[^.?!\n]*\bplano?\.md\b/
];
// G4h: o defeito, por frase. O "sem erro", o "nenhum erro", o "nunca deu erro" e o "erro nenhum" dizem que deu certo;
// o "no" so nega o "errors" e o "bugs" do ingles: o "no erro", o "no bug" e o "no crash" do portugues sao "em o". O
// "no crash" do ingles fica com o falso positivo de uma linha. A "quebra" sozinha fica fora
// ("quebra de linha"), e o "debug" nao e "bug" (o \b). A "mensagem de erro" e o campo "error" em prosa entram: o falso
// positivo custa uma linha, uma vez por sessao.
const DEFEITO = new RegExp(
  '(?<!\\b(?:sem|nenhum|nenhuma|zero|0|without|nao deu|nao houve|nao tem|nao teve|nao ha|n deu|nunca deu|nunca teve|' +
  'nunca houve|nao vi|nunca vi) +)' +
  '\\b(?:erros?(?! +(?:nenhum|algum)\\b)|(?<!\\bno +)(?:errors?|bugs)|bug(?:ou|ad[oa]s?)?|quebr(?:ou|aram|ad[oa]s?|ando)|' +
  'crash\\w*|broken?)\\b' +
  '|\\bn(?:ao)? (?:esta |estao )?funcion(?:a|am|ando|ou|aram|ava|avam)\\b|\\bpar(?:ou|aram) de funcionar\\b' +
  // o apostrofo reto ou o curvo (qualquer sinal que nao e letra nem espaco)
  '|\\b(?:not|isn[^\\w\\s]?t|aren[^\\w\\s]?t|doesn[^\\w\\s]?t|don[^\\w\\s]?t|does not|do not) work(?:s|ing)?\\b');
// A pilha de erro colada, no texto inteiro: a linha "at f (arquivo:linha)" do Node e do Java, o traceback e o File do
// Python, o panic e a goroutine do Go, o "TypeError: " (o nome do erro seguido de dois pontos) e o "Error: " no comeco
// da linha. O "error: " no meio da frase e prosa ("o campo error: string"). O branco do comeco da linha e [ \t], nunca
// \s: com o \s, cada linha em branco reveria todas as seguintes (o quadrado do tamanho). Na linha "at", o ponto ou a barra
// do caminho se confere a frente, num lookahead: duas repeticoes gulosas em volta dele reveriam o token longo a cada corte.
const PILHA = [
  /^[ \t]*at[ \t]+(?:[^\n]*\()?(?=[^\s()]*[./\\])[^\s()]*:\d+(?::\d+)?\)?[ \t]*$/m,
  /traceback \(most recent call last\)/,
  /^[ \t]*file "[^"]+", line \d+/m,
  /^panic: /m,
  /^goroutine \d+ \[/m,
  /\b[a-z]+(?:error|exception):\s/,
  /^(?:error|exception):\s/m
];
// G4i: o pedido de escrever testes: o verbo de escrever, criar, adicionar ou gerar, ate artigos e adjetivos, e o
// "teste" ("escreva os testes", "add unit tests"). Rodar ("rode os testes"), corrigir e o passado ("escrevi") ficam
// fora, e a negacao antes do verbo cala ("nao escreva testes", "don't add tests"), tambem com ate 3 palavras de
// ligacao no meio ("nao quero que voce escreva", "don't ever add"). O \b da frente faz a negacao so se conferir no
// comeco de palavra, nao a cada posicao (num texto so de espacos, o quadrado); o teto de 3 faz cada comeco rever so
// as 3 palavras de tras, nao o texto inteiro. A negacao logo depois do "why" ou do "por que", com o "voce" no meio ou
// nao, e sugestao ("why don't you add tests", "por que voce nao cria os testes"): nao cala.
const ESCREVER_TESTES = new RegExp(
  '\\b' +
  '(?<!(?<!\\b(?:why|por que)(?: +(?:voce|vc))? +)' +
  '\\b(?:nao|n|sem|nunca|nem|never|without|don[^\\w\\s]?t|do not|no need to)' +
  '(?: +(?:quero|queremos|que|voce|vc|precisa|precisamos|de|ever|want|you|to|need)){0,3} +)' +
  '(?:escrev(?:a|am|e|er)|cri(?:e|em|ar|a)|adicion(?:e|em|ar|a)|acrescent(?:e|em|ar|a)|ger(?:e|em|ar|a)|write|add|' +
  'create|generate)' +
  '(?: +(?:o|os|um|uma|uns|umas|mais|novos?|alguns|the|a|an|some|more|new|unit|integration|e2e))*' +
  ' +(?:testes?|tests?)\\b');

// D1013: o pedido amplo. O alvo e o projeto (os nomes do radar-oferta.js), nunca o nome de arquivo ("app.js": o ponto,
// a barra ou o hifen seguido de letra). Conta o verbo de revisar, melhorar ou comecar que nenhuma negacao precede
// (ate 3 palavras antes, sem cruzar virgula: "nao revise o arquivo, revise o projeto inteiro" entra). O substantivo
// ("revisao", "analise") conta como verbo: "faca uma revisao geral" e pedido. Depois de artigo ou pronome, ele so
// conta com quem pede antes dele na oracao, ou com "por favor" na frase: "a revisao completa do projeto demorou demais"
// e queixa, nao pedido.
const ALVO = '\\b(?:' + PROJETO_PT + '|' + PROJETO_EN + '|aplicacao|codigo|repositorio|repo)\\b(?![./\\\\-]\\w)';
const ALVO_NA_FRASE = new RegExp(ALVO);
const VERBO_AMPLO = new RegExp('\\b(?:revis\\w*|melhor(?:e|em|ar|ando|a|amos|emos)|aprimor\\w*|evolu\\w*|analis\\w*|' +
  'audit\\w*|otimiz\\w*|refator\\w*|elev(?:e|em|ar|ando|a)|refa(?:ca|cam|zer|z)|comec\\w*|inici\\w*|' +
  'cri(?:e|em|ar|ando)|constru(?:a|am|ir|indo)|review\\w*|improv\\w*|optimi[sz]\\w*|refactor\\w*|elevat\\w*|' +
  'overhaul\\w*|rethink\\w*|redesign\\w*|rebuild\\w*|start(?:ing)?|build(?:ing)?|creat(?:e|ing))\\b', 'g');
// start, build e create tambem sao nomes: depois de artigo ou preposicao nao sao pedido ("slow on startup",
// "the build of the project").
const VERBO_QUE_E_NOME = /^(?:start|build|creat)/;
const NOME_ANTES_EN = /\b(?:the|an|on|of|in|at|its|this|that|my|our|your|every|each)\s+$/;
const DETERMINANTE_ANTES = /\b(?:a|o|as|os|um|uma|the|an|this|that|its|our|my|your|est[ea]|ess[ea]|nosso|nossa|seu|sua|meu|minha)(?: +[^ ,;:]+)? +$/;
const INFINITIVO = /(?:ar|er|ir)$/;
const PEDE_ANTES = new RegExp('\\b(?:quero|queria|preciso|precisamos|gostaria|fac(?:a|am)|fazer|faz +(?:uma|um|a|o)|' +
  'rod(?:e|ar)|vamos|bora|comece|inicie|me +(?:de|da|faz|faca)|pode|poderia|please|do +(?:a|an|the)|run|want|need|let\'?s|lets|' +
  'give +me|can +you|could +you|would +you)\\b');
const POR_FAVOR = /\b(?:por +favor|please)\b/;
// O relato do que ja foi feito nao e pedido ("a revisao completa ja foi feita", "we already reviewed").
const JA_FEITO = /\b(?:ja +(?:foi|foram|fiz|fizemos|fez|fizeram|\w+(?:ei|amos|emos|imos|ou|eu|iu))|foi +(?:feit|conclui|terminad|realizad)[oa]|(?:was|were|has +been|have +been) +(?:done|completed|finished|made|run)|already +\w+ed|already +(?:did|done|ran|made))\b/;
// Em plan mode: o verbo no imperativo ou no infinitivo, ate 2 palavras de ligacao, e o projeto ("revise o projeto",
// "analise nosso sistema", "review the project").
const PEDIDO_CURTO = new RegExp('\\b(?:revis(?:e|em|ar|a)|melhor(?:e|em|ar|a)|aprimor(?:e|em|ar|a)|evolu(?:a|am|ir)|' +
  'analis(?:e|em|ar|a)|audit(?:e|em|ar|a)?|refator(?:e|em|ar|a)|otimiz(?:e|em|ar|a)|review|improve|analy[sz]e|refactor|' +
  'optimi[sz]e|rethink|overhaul)(?: +(?:o|a|os|as|este|esta|esse|essa|nosso|nossa|meu|minha|todo|toda|the|this|our|my|' +
  'whole|entire)){0,2} +' + ALVO, 'g');
// A negacao ate 3 palavras antes do verbo, lida no fim do trecho que o precede (o trecho tem teto: sem o quadrado).
const NEGA_ANTES = /\b(?:nao|n|nunca|sem|nem|jamais|never|without|don[^\w\s]?t|dont|do not|no need to)(?: +[^ ,;:]+){0,3} +$/;
// O verbo de circunstancia nao e pedido ("o app inteiro trava ao iniciar", "when building the whole app").
const CIRCUNSTANCIA_ANTES = /\b(?:ao|antes de|depois de|apos|quando|enquanto|when|after|before|while)\s+$/;
const TRECHO_DA_NEGACAO = 80;
const TODO_O_PROJETO = new RegExp([
  ALVO + ' +(?:inteir[oa]|tod[oa]|complet[oa])\\b',
  '\\btod[oa] +(?:[oa] +)?(?:(?:nosso|nossa|meu|minha|este|esta|esse|essa) +)?' + ALVO,
  '\\btodas? +(?:[oa]s +)?(?:funcoes|funcionalidades|partes|telas|areas|pecas|features|modulos)\\b',
  '\\btudo +(?:o +)?que +(?:ele|ela|[oa] +\\w+|est[ea] +\\w+|ess[ea] +\\w+) +(?:se +propoe|promete|faz|oferece)\\b',
  '\\b(?:whole|entire) +' + ALVO,
  '\\b(?:all|every) +(?:of +)?(?:the +|its +|our +)?(?:features|functions|parts|screens|modules)\\b',
  '\\beverything +(?:that +)?(?:it|the +\\w+|this +\\w+|our +\\w+) +(?:does|offers|promises|sets +out +to +do|is +meant +to +do)\\b'
].join('|'));
// "revisao completa" sim; "revisao completa deste arquivo" ou "do plano", nao.
const ESTREITO_PT = '(?:arquivo|funcao|pr|commit|diff|tela|pagina|teste|resposta|texto|componente|metodo|classe|modulo|' +
  'trecho|linha|plano|documento|script|prompt)';
const ESTREITO_EN = '(?:file|function|pr|commit|diff|screen|page|test|answer|response|text|component|method|class|module|' +
  'snippet|line|plan|document|script|prompt)';
const REVISAO_COMPLETA = new RegExp(
  '\\b(?:revisao|analise|auditoria|reformulacao) +(?:complet[oa]|geral|total|profunda|ampla)\\b' +
  '(?! +(?:d[oa]s?|dest[ea]s?|dess[ea]s?|de|nest[ea]|ness[ea]|n[oa]s?|em) +(?:(?:meu|minha|seu|sua|nosso|nossa) +)?' +
  ESTREITO_PT + '\\b)' +
  '|\\b(?:full|complete|thorough|comprehensive|deep) +(?:review|audit|overhaul|analysis)\\b' +
  '(?! +(?:of|on|for) +(?:(?:this|that|the|my|your|a) +)?' + ESTREITO_EN + '\\b)');
// "10x", "100x" e o "padrao AAA" so contam com o projeto na frase ("melhore sua resposta 10x", nao)
const MULT = new RegExp('\\b(?:100? *x|100? +vezes|(?:dez|cem) +vezes|ten *x|(?:ten|hundred) +times|padrao +(?:aaa|premium|maximo)|' +
  'nivel +(?:aaa|maximo)|(?:aaa|premium|top[- ]tier) +(?:standard|level|quality)|world[- ]class|' +
  'melhor +(?:possivel|que +existe)|best +(?:possible|in +class))\\b');
// A frase do pedido amplo; o ponto seguido de letra ou barra ("app.js", "docs/a.md") nao corta a frase.
const FRASE_SEM_ARQUIVO = /(?:[^.?!\n]|\.(?=[\w/\\]))+[.?!\n]*/g;

// Tela: a marcacao que o projeto desenha, e o estilo (design.ehArquivoDeEstilo, com os caminhosDeEstilo do projeto).
const MARCACAO = /\.(?:html?|jsx|tsx|vue|svelte|astro)$/i;
// Plano: um .md numa pasta plans/planos, ou com plan/plano no nome inteiro ou entre separadores (PLAN.md,
// plano-migracao.md, feature-plan.md; planning.md e explanation.md, nao).
const PLANO_NA_PASTA = /(?:^|\/)(?:plans?|planos?)\/(?:[^/]+\/)*[^/]+\.md$/i;
const PLANO_NO_NOME = /(?:^|[/_.-])(?:plan|plano)(?:[-_.][^/]*)?\.md$/i;
// Etapa: a caixa marcada (- [x], 1. [X]) e a linha de tabela com [FEITO], a forma que o painel do plano le.
const CAIXA_MARCADA = /^[ \t]*(?:[-*+]|\d+[.)])[ \t]+\[[xX]\]/gm;
const FEITO = /\[FEITO\]/g;

function semAcento(texto) {
  return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

// A frase do "por que voce falhou": a pergunta sobre a sessao, da rota diagnosticar.
function ehDiagnostico(f) {
  const porQue = POR_QUE.test(f) || (POR_QUE_SO_NA_PERGUNTA.test(f) && f.indexOf('?') !== -1);
  return (porQue && SUJEITO.test(f) && FALHA.test(f)) || O_QUE_HOUVE.test(f);
}

// Ha na frase um verbo de `re` (global) que nenhuma negacao nem circunstancia precede.
function verboLivre(f, re) {
  re.lastIndex = 0;
  let m;
  while ((m = re.exec(f)) !== null) {
    const antes = f.slice(Math.max(0, m.index - TRECHO_DA_NEGACAO), m.index);
    if (VERBO_QUE_E_NOME.test(m[0]) && NOME_ANTES_EN.test(antes)) continue;
    // o substantivo depois de artigo so e pedido com quem pede antes dele, na mesma oracao
    if (!INFINITIVO.test(m[0]) && DETERMINANTE_ANTES.test(antes) && !POR_FAVOR.test(f) &&
      !PEDE_ANTES.test(antes.split(/[,;:]/).pop())) continue;
    if (!NEGA_ANTES.test(antes) && !CIRCUNSTANCIA_ANTES.test(antes)) return true;
  }
  return false;
}

// D1013: a frase pede revisar ou elevar o projeto inteiro; em plan mode, basta o verbo com o projeto.
function ehAmplo(f, emPlano) {
  // sai so a oracao do relato: "revise o projeto inteiro, ja tentei de tudo" ainda e pedido. Sem pontuacao, o
  // relato que vem depois de uma conjuncao ("... inteiro que ja tentei arrumar") sai dali em diante; sem
  // conjuncao antes dele, a oracao toda e relato ("a revisao completa ja foi feita").
  f = f.split(/[,;:]/).map(function (o) {
    const m = JA_FEITO.exec(o);
    if (!m) return o;
    const antes = o.slice(0, m.index);
    const conj = /\b(?:que|mas|porque|pois|but|because|since|though|as)\b(?!.*\b(?:que|mas|porque|pois|but|because|since|though|as)\b)/.exec(antes);
    return conj ? antes.slice(0, conj.index) : '';
  }).join(',');
  if (TODO_O_PROJETO.test(f) || REVISAO_COMPLETA.test(f) || (MULT.test(f) && ALVO_NA_FRASE.test(f))) {
    if (verboLivre(f, VERBO_AMPLO)) return true;
  }
  return emPlano && verboLivre(f, PEDIDO_CURTO);
}

// D1029: o item de lista: o recuo, o marcador, UM espaco e o texto. O item mais recuado que o menos recuado da lista
// dele ate ali e detalhe do de cima, nao tarefa; a prosa entre duas listas recomeca o recuo. A linha de diff ("-const a",
// "-    const a") nao tem essa forma, e o "+" fica fora por ser so de diff.
const ITEM_DE_LISTA = /^[ \t]*(?:[-*\u2022]|\d{1,2}[.)]) (?! )(.*)$/;
// a cerca do bloco de codigo; a que abre e fecha na mesma linha (```npm test```) nao abre bloco
const CERCA = /^[ \t]*(```|~~~)/;
// "- sim" nao e tarefa: o item conta com pelo menos este tanto de texto
const MIN_DO_ITEM = 12;
const MIN_DE_ITENS = 3;
// acima disto a lista e um documento colado, nao um pedido
const MAX_DE_ITENS = 20;
// o tab do recuo vale 4 colunas, como no Markdown
const TAB = '    ';
const RECUO = /^[ \t]*/;
// O dono ja disse COMO rodar (pediu ou negou o paralelo, os subagentes ou a fila)? Manda a palavra dele, e a ordem nao
// sai. Le-se fora dos itens e do codigo: dentro do item, "na ordem de servico" e "rodar os lotes em sequencia" sao texto
// de tarefa. A negacao nao se le: "nao rode em paralelo" e "rode em paralelo" calam do mesmo jeito, e o erro so cai para
// o lado de nao dar a ordem (a regra do playbook segue valendo). "agentes" sozinho e assunto ("corrija os agentes do
// painel"); so com a negacao do proprio idioma ate 3 palavras antes e o modo de rodar ("sem usar os agentes", "don't
// spawn agents"). O "no" so nega "agents": em portugues e lugar ("no painel dos agentes").
const COMO_RODAR = new RegExp('\\b(?:em sequencia|sequencial(?:mente)?|uma? por vez|uma? de cada vez|uma? a uma?|' +
  '(?:nessa|nesta) ordem|na ordem(?! de\\b)|one at a time|one by one|sequentially|in sequence|in (?:this|that) order|' +
  'in the order(?! of\\b)|paralel\\w*|parallel\\w*|subagent\\w*|(?:sem|nao|n|nunca) (?:\\S+ ){0,3}agentes|' +
  '(?:without|not|never|don[\'\u2019]?t|no) (?:\\S+ ){0,3}agents)\\b');

// O pedido e largo: de MIN_DE_ITENS a MAX_DE_ITENS itens de lista fora de bloco de codigo, sem o dono ter dito como
// rodar. Uma passada pelas linhas (com ou sem o \r do Windows no fim); o bloco que abre e nao fecha esconde o resto.
function ehLargo(t) {
  let itens = 0;
  let tarefas = 0;
  let emCodigo = false;
  let recuo = -1;
  const prosa = [];
  for (const bruta of t.split('\n')) {
    const linha = bruta.charCodeAt(bruta.length - 1) === 13 ? bruta.slice(0, -1) : bruta;
    // a linha mais recuada que a base da lista aberta e do item de cima: o detalhe, a continuacao do texto, o codigo dele
    const largura = RECUO.exec(linha)[0].replace(/\t/g, TAB).length;
    const doItem = recuo !== -1 && largura > recuo;
    const cerca = CERCA.exec(linha);
    if (cerca) {
      if (linha.indexOf(cerca[1], cerca[0].length) === -1) emCodigo = !emCodigo;
      if (!doItem) recuo = -1;
      continue;
    }
    if (emCodigo || doItem) continue;
    const m = ITEM_DE_LISTA.exec(linha);
    if (!m) {
      if (linha.trim()) { prosa.push(linha); recuo = -1; }
      continue;
    }
    recuo = largura;
    itens++;
    if (itens > MAX_DE_ITENS) return false;
    if (m[1].trim().length >= MIN_DO_ITEM) tarefas++;
  }
  if (tarefas < MIN_DE_ITENS) return false;
  return !COMO_RODAR.test(prosa.join('\n'));
}

/**
 * Os tipos que a mensagem do dono pede: diagnosticar, bug, teste, plano, elevar, fundo, depois
 * paralelo (fora do modo plano).
 * `opcoes.modo` e o permission_mode do gancho: 'plan' baixa a barra do elevar. Nao texto = [].
 */
function doPedido(prompt, opcoes) {
  if (typeof prompt !== 'string') return [];
  const t = semAcento(prompt.slice(0, TETO_DO_PEDIDO));
  const tipos = [];
  // cada frase com a pontuacao do fim, para saber se ela e pergunta
  const frases = t.match(/[^.?!\n]+[.?!\n]*/g) || [];
  const diag = frases.map(ehDiagnostico);
  if (diag.indexOf(true) !== -1) tipos.push('diagnosticar');
  // o tipo 'bug' e a rota de defeito. O defeito na frase do "por que voce quebrou o teste?" e da diagnosticar; a pilha
  // colada vale em qualquer lugar
  if (PILHA.some(function (re) { return re.test(t); }) ||
    frases.some(function (f, i) { return !diag[i] && DEFEITO.test(f); })) tipos.push('bug');
  if (ESCREVER_TESTES.test(t)) tipos.push('teste');
  if (SIGA_O_PLANO.some(function (re) {
    return casamentos(re, t).some(function (m) {
      return !NAO_SIGA.test(t.slice(Math.max(0, m.index - TRECHO_DA_NEGACAO), m.index));
    });
  })) tipos.push('plano');
  const emPlano = ehObjeto(opcoes) && opcoes.modo === 'plan';
  if ((t.match(FRASE_SEM_ARQUIVO) || []).some(function (f) { return ehAmplo(f, emPlano); })) tipos.push('elevar');
  if (tipos.indexOf('elevar') === -1 && tipos.indexOf('plano') === -1 && parecePedidoDeMelhoria(prompt.slice(0, TETO_DO_PEDIDO))) tipos.push('fundo');
  // no modo plano o dono ainda desenha: nada roda
  if (!emPlano && ehLargo(t)) tipos.push('paralelo');
  return tipos;
}

function contar(re, texto) {
  if (typeof texto !== 'string') return 0;
  const achados = texto.match(re);
  return achados ? achados.length : 0;
}

function marcadas(texto) {
  return contar(CAIXA_MARCADA, texto) + contar(FEITO, texto);
}

// A edicao marca passo feito: o texto novo tem mais marcas que o velho (Edit, ou cada troca do MultiEdit).
function marcaPasso(entrada) {
  const trocas = Array.isArray(entrada.edits) ? entrada.edits.filter(ehObjeto) : [entrada];
  let antes = 0;
  let depois = 0;
  for (const troca of trocas) {
    antes += marcadas(troca.old_string);
    depois += marcadas(troca.new_string);
  }
  return depois > antes;
}

/** O arquivo desenha tela: marcacao ou estilo. caminhosDeEstilo torto = nao. */
function ehTela(caminho, projeto) {
  try { return MARCACAO.test(caminho) || design.ehArquivoDeEstilo(caminho, projeto); } catch (e) { return false; }
}

function ehPlano(caminho) { return PLANO_NA_PASTA.test(caminho) || PLANO_NO_NOME.test(caminho); }

/** Os tipos que a edicao de `alvo` (relativo ao projeto) traz, na ordem: teste ou tela, plano ou etapa, aaa; sem
 *  nenhum deles, rapida na marcha rapida. */
function daEdicao(alvo, entrada, projeto) {
  if (typeof alvo !== 'string' || !alvo) return [];
  const caminho = glob.normalizar(alvo);
  const ent = ehObjeto(entrada) ? entrada : {};
  const proj = ehObjeto(projeto) ? projeto : null;
  const tipos = [];
  // o arquivo com nome de teste e teste, mesmo o de componente (.test.tsx): o roteiro de tela nao serve a ele
  if (ehNomeDeTeste(caminho)) tipos.push('teste');
  else if (ehTela(caminho, proj)) tipos.push('tela');
  if (ehPlano(caminho)) {
    if (typeof ent.content === 'string') tipos.push('plano');
    else if (marcaPasso(ent)) tipos.push('etapa');
  }
  try {
    const daVez = proj && marcha.resolverMarcha(caminho, proj);
    if (daVez === 'aaa') tipos.push('aaa');
    // D1024: o esforco baixo so onde nenhuma outra rota entra: a tela, o teste, o plano criado e a etapa marcada pedem
    // mais. A edicao comum de um plano na marcha rapida recebe.
    else if (daVez === 'rapida' && !tipos.length && automatico.ligada(proj, 'esforco')) tipos.push('rapida');
  } catch (e) { /* marchas torto: sem a rota da marcha */ }
  return tipos;
}

function rotasValidas(s) {
  const lista = Array.isArray(s.rotasDadas) ? s.rotasDadas : [];
  const saida = [];
  for (const t of lista) if (TIPOS.indexOf(t) !== -1 && A_CADA_PEDIDO.indexOf(t) === -1 && saida.indexOf(t) === -1) saida.push(t);
  return saida;
}

function alvoEmTexto(contexto) {
  const alvo = ehObjeto(contexto) && typeof contexto.alvo === 'string' ? contexto.alvo : '';
  if (!alvo) return '';
  // a aspa do caminho vira apostrofo: so a do texto fecha o nome
  const a = escopo.ascii(alvo).replace(/"/g, "'");
  return '"' + (a.length > TETO_DO_ALVO ? a.slice(0, TETO_DO_ALVO) + '...' : a) + '"';
}

function textoDa(tipo, contexto) {
  const alvo = alvoEmTexto(contexto);
  const temDesign = ehObjeto(contexto) && contexto.temDesign === true;
  const carregue = ordens.comoCarregar;
  if (tipo === 'tela') {
    return 'sworn: ' + (alvo || 'este arquivo') + ' e tela. Agora, ' + carregue('design') + ' e siga o roteiro ' +
      'dela: os estados de cada controle (o pressionado incluido), o foco visivel, o contraste legivel, o movimento ' +
      'curto que respeita prefers-reduced-motion, o alvo de pelo menos 24 x 24 px e a tela testada com o dado do ' +
      'pior caso.' +
      (temDesign ? ' Use so os valores de .claude/sworn/design.json; valor que falta nele e desvio: troque pelo mais proximo que existe ou, ' +
        'se a tela precisa mesmo dele, ' + design.comoDesviar(contexto.projeto) + '.' : '') +
      ' Com a tela pronta, rode /sworn:review com --tela-depois <endereco da pagina>. A skill do projeto com "padrao" ' +
      'no nome, se houver, vale junto: as duas se somam.';
  }
  if (tipo === 'plano') {
    return 'sworn: ' + (alvo ? alvo + ' e um plano.' : 'o pedido e seguir um plano.') + ' Antes da 1a edicao de codigo, ' +
      carregue('review-plan') + ': um script confere cada caminho, simbolo e comando que o plano cita, e se cada passo ' +
      'aberto traz o comando que o prova.';
  }
  if (tipo === 'etapa') {
    return 'sworn: esta edicao marca passo feito ' + (alvo ? 'em ' + alvo : 'no plano') + '. Antes de fechar a etapa, ' +
      carregue('drift') + ': um script cruza os arquivos mudados com os caminhos e as caixas do plano.';
  }
  if (tipo === 'diagnosticar') {
    return 'sworn: o dono pergunta por que a sessao deu errado. Agora, ' + carregue('diagnose') +
      ': ele le as transcricoes no disco e relata so o que um script confirma.';
  }
  if (tipo === 'bug') {
    return 'sworn: o pedido fala de um defeito; antes do conserto, reproduza-o com um teste que falha pelo mesmo motivo: ' +
      'rode-o e veja-o falhar (o vermelho primeiro). Depois, a causa raiz: leia o erro inteiro (a mensagem, a pilha, o ' +
      'codigo de saida); veja o que mudou (git log, git diff, a versao de uma dependencia); instrumente cada fronteira ' +
      'que o dado atravessa; teste uma hipotese por vez, mudando uma coisa so. Se o conserto falhar, desfaca-o e teste ' +
      'outra hipotese: nao empilhe outro conserto em cima. Se o dono diz que ja funcionou, ache o commit que mudou com ' +
      'git log -S "<trecho>" antes de perguntar. Defeito de tela so fecha com a captura da tela depois do conserto. ' +
      'Contorno (try/catch, return null, retry) e mitigado, nao corrigido: diga assim.';
  }
  if (tipo === 'teste') {
    return 'sworn: ' + (alvo ? alvo + ' e um arquivo de teste.' : 'o pedido e escrever testes.') + ' O teste de codigo ' +
      'novo falha primeiro: rode-o antes do codigo e veja-o vermelho pelo motivo certo. Antes de dizer pronto, a mutacao, ' +
      'tambem no teste de codigo que ja existia: quebre de proposito a linha que o teste vigia, veja-o falhar e desfaca ' +
      'a quebra; quebre so a ocorrencia que carrega o sentido, nao todas, para provar que ele vigia o lugar certo. O ' +
      'roteiro inteiro esta na secao 2 de ' + (ordens.naPonte()
      // pela ponte nao ha a ferramenta Skill: o caminho da copia, como no comoCarregar (ordens.js)
      ? '.agents/skills/sworn-playbook/references/04-verificacao.md no projeto, ou ' +
        ordens.naPastaDoSworn('skills/playbook/references/04-verificacao.md') + '.'
      : 'references/04-verificacao.md, na skill playbook do sworn.');
  }
  if (tipo === 'elevar') {
    return 'sworn: o pedido e revisar ou elevar o projeto inteiro. Antes de editar, ' + carregue('elevate') + ': o ' +
      'mandato, as promessas do projeto, a referencia de topo, os eixos medidos com a guarda de custo, os caminhos ' +
      'divergentes e as ate 5 surpresas' + (!(ehObjeto(contexto) && contexto.modo === 'plan') && automatico.ligada(ehObjeto(contexto) && contexto.projeto, 'elevar')
      ? '. Siga sem perguntar: a surpresa reversivel e dentro do objetivo entra, com teste; as outras vao para as ' +
        'pendencias. Seguem do dono: publicar, tirar o que o usuario ve, a aparencia e gasto acima de US$ 10.'
      : ' que o dono aprova.');
  }
  if (tipo === 'fundo') {
    // D1043, de Felix Rieseberg (ORIGENS.md): pedir 10x. Medido com juiz cego: o roteiro longo perdeu ate para o pedido puro
    return 'sworn: leia o pedido acima como "melhore 10x". Se for ajuste pequeno, ignore. ' +
      'Desligar: "automatico": { "fundo": false } no projeto.json.';
  }
  if (tipo === 'paralelo') {
    const cabeca = 'sworn: o pedido lista 3 ou mais itens. Se sao tarefas e 3 ou mais nao dependem uma da outra, ';
    const pe = ' Se os itens dependem um do outro, ou a lista nao e de tarefas, siga em sequencia. ' +
      'Desligar: "automatico": { "paralelo": false } no projeto.json.';
    // pela ponte nao ha a ferramenta Workflow: o paralelo e o subagente do proprio harness
    if (ordens.naPonte()) {
      return cabeca + 'despache agora, sem perguntar, um subagente por tarefa na mesma resposta, ate 8 por vez: quem so ' +
        'le vai no sworn-reader (spawn_agent com agent_type "sworn-reader" no Codex; task com subagent_type ' +
        '"sworn-reader" no OpenCode); nunca dois editando o mesmo arquivo. Diga numa linha quantos agentes e qual ' +
        'modelo. O relatorio de cada um e alegacao: confira o critico na fonte.' + pe;
    }
    return cabeca + 'rode agora o /sworn:parallel, sem perguntar: a ferramenta Workflow com name "sworn:parallel" e ' +
      'args com a lista ([{"tarefa": "...", "edita": false}]; "edita": true em quem muda arquivo). Diga numa linha ' +
      'quantos agentes, qual modelo e o custo. Ele aplica o teto de 8 agentes, o modelo mais barato e a copia isolada ' +
      'de quem edita, e para sozinho quando as tarefas terminam; com mais de 8 tarefas ele diz quais ficaram de fora: ' +
      'rode de novo com elas. Sem a ferramenta Workflow, despache os subagentes ' +
      'na mesma resposta (sworn:reader para quem so le).' + pe;
  }
  if (tipo === 'rapida') {
    return 'sworn: ' + (alvo || 'este arquivo') + ' esta na marcha rapida do projeto. No inicio de cada turno desta ' +
      'tarefa, ' + carregue('effort-low') + ', mas so se a tarefa inteira for desse tamanho (texto, nome, ajuste): com ' +
      'codigo que muda comportamento ou revisao no mesmo turno, nao carregue. ' +
      'Desligar: "automatico": { "esforco": false } no projeto.json.';
  }
  return 'sworn: ' + (alvo || 'a tarefa') + ' esta na marcha AAA do projeto. No inicio de cada turno desta tarefa, ' +
    carregue('effort-high') + '.';
}

/**
 * Da as rotas de `tipos` que a sessao ainda nao recebeu. Recebe o estado de dentro de um estado.alterar; o script
 * grava `s.rotasDadas = r.dadas` e `s.ordensPendentes = r.pendentes` (o leitor de campos do portao-fecho.test ve quem
 * grava). Cada rota nova conta "dada" no ordens.js. `dadas` substitui a lista
 * da sessao, nao soma: a rota que pede mais tira dela a rapida e revoga a ordem dela. Estado que nao e objeto = tudo vazio.
 */
function dar(s, tipos, contexto) {
  if (!ehObjeto(s)) return { dadas: [], pendentes: [], textos: [] };
  const dadas = rotasValidas(s);
  let pendentes = Array.isArray(s.ordensPendentes) ? s.ordensPendentes : [];
  const textos = [];
  for (const tipo of Array.isArray(tipos) ? tipos : []) {
    if (TIPOS.indexOf(tipo) === -1 || dadas.indexOf(tipo) !== -1) continue;
    // o effort-* so existe no Claude Code (instalar.js, SO_NO_CLAUDE): pela ponte a rota da marcha nao tem o que pedir
    if ((tipo === 'aaa' || tipo === 'rapida') && ordens.naPonte()) continue;
    // o esforco baixo vale para o turno inteiro: a sessao que ja recebeu outra rota nao baixa
    if (tipo === 'rapida' && dadas.length) continue;
    if (tipo === 'fundo' && !automatico.ligada(ehObjeto(contexto) ? contexto.projeto : null, tipo)) continue;
    // D1029: a rota de cada pedido nao entra nas dadas nem tira o esforco baixo; a chave do projeto a cala, e o
    // projeto que nao se leu tambem (ele pode te-la desligado)
    if (A_CADA_PEDIDO.indexOf(tipo) !== -1) {
      if (!automatico.ligada(ehObjeto(contexto) ? contexto.projeto : null, tipo)) continue;
      pendentes = ordens.marcarDada(s, tipo);
      textos.push(textoDa(tipo, contexto));
      continue;
    }
    let texto = textoDa(tipo, contexto);
    // a rota que pede mais, chegando depois, revoga a ordem do esforco baixo, que valia para a tarefa inteira
    // a 'fundo' vale para o ajuste pequeno tambem ("se for, ignore"): nao revoga o esforco baixo
    const baixa = tipo === 'fundo' ? -1 : dadas.indexOf('rapida');
    if (baixa !== -1) {
      dadas.splice(baixa, 1);
      ordens.revogar(s, 'rapida');
      texto += ' A tarefa cresceu: nao carregue mais sworn:effort-low.';
    }
    dadas.push(tipo);
    pendentes = ordens.marcarDada(s, tipo);
    textos.push(texto);
  }
  return { dadas: dadas, pendentes: pendentes, textos: textos };
}

/** G4b: as rotas que ja valem na sessao, mais as que a skill `nome` cumpre (a do sworn; a local "padrao", nenhuma).
 *  Quando `nome` cumpre outra rota, tira tambem a 'rapida' pendente do estado `s`. */
function jaEntrou(s, nome) {
  if (!ehObjeto(s)) return [];
  const dadas = rotasValidas(s);
  if (typeof nome !== 'string') return dadas;
  for (const tipo of TIPOS) {
    if (A_CADA_PEDIDO.indexOf(tipo) !== -1 || dadas.indexOf(tipo) !== -1 || !ordens.skillCumpre(tipo, nome)) continue;
    // a tarefa cresceu: o esforco baixo nao conta como descumprido. Ele fica em `dadas`, e a proxima rota manda parar
    if (dadas.indexOf('rapida') !== -1) ordens.revogar(s, 'rapida');
    dadas.push(tipo);
  }
  return dadas;
}

module.exports = { TIPOS, doPedido, daEdicao, dar, jaEntrou, ehTela, ehPlano };
