'use strict';

// Alegacao de sucesso. Testada FORA dos blocos de codigo, para nao pegar string de codigo.
const ALEGACOES = [
  /\bpronto\b/i, /\bconclu[ií]d[oa]s?\b/i, /\bfuncionando\b/i, /\bfunciona\b/i,
  /\bpassou\b/i, /\bpassaram\b/i, /\btestes? ok\b/i, /\btudo ok\b/i,
  /\bcorrigid[oa]s?\b/i, /\bresolvid[oa]s?\b/i, /\bimplementad[oa]s?\b/i,
  /\btudo cert[oa]\b/i, /\bdeu cert[oa]\b/i, /\bsem erros?\b/i, /\bverde\b/i,
  /\ball tests? (pass|passed|passing)/i, /\bworks? now\b/i, /\bfixed\b/i, /\bdone\b/i,
  // D656: os equivalentes em ingles. Palavra que tambem descreve sem alegar ("passed to", "how it works", "green
  // button") so com o sujeito ou a forma que alega; o corpus de falso positivo esta no teste.
  /\b(?:tests?|suite|checks?|build|ci|specs?|everything) (?:now |all )?(?:pass|passes|passed)\b/i,
  /(?<!\bhow )\bit works\b/i, /\b(?:is|are|it['’]s) (?:now )?working\b/i,
  // D659: "implemented", "resolved" e "completed" so alegam abrindo a frase (ou depois de I/we) ou fechando-a; "is
  // ready" so fechando. Seguindo a descrever ("completed in 2s", "ready to accept") nao alegam. Abrir a frase inclui
  // item de lista ("- ", "1. ") e negrito; depois de I/we cabe um advérbio em -ly ("I successfully implemented").
  /(?<=(?:^|[.!?;:\n])\s*(?:(?:[-*+•]|\d+[.)])\s+)?(?:\*\*|__)?|\b(?:I|we)(?:['’]ve| have)? (?:[a-z]+ly )?)\b(?:implemented|resolved|completed)\b/i,
  /\b(?:implemented|resolved|completed)(?=[ \t]*(?:[.,;:!?)\r\n]|$)|\s+(?:and|now|too|already|successfully)\b)/i,
  /\ball (?:set|good)\b/i, /\b(?:it|that|this) worked\b/i, /\b(?:without|zero) errors?\b/i,
  /\bno (?:more )?errors? (?:left|now|remain)/i, /\b(?:is|are|all|now|back to) green\b/i,
  /\b(?:is|are|it['’]s) ready(?=[ \t]*(?:[.,;:!?)\r\n]|$)|\s+(?:and|now|too|already)\b)/i
];

// s311: a frase negada nao alega quando o que ela nega vem entre aspas ("nao afirmo que 'tudo verde'"): e mencao,
// nao uso. Sai so a citacao, que nao atravessa fim de frase; o resto segue testado. Sem aspas a frase segue alegando,
// do lado seguro: o fim do complemento sem aspas dependia de uma lista de conectivos que sempre deixava um de fora.
// A aspa seguida de letra e apostrofo ("it's", "it’s"): fica dentro da citacao e nunca a fecha.
const LETRA = '[A-Za-zÀ-ÿ]';
function citacao(abre, fecha) {
  return abre + '(?:[^' + fecha + '\\n.!?]|[.!?](?!\\s)|' + fecha + '(?=' + LETRA + '))*' + fecha + '(?!' + LETRA + ')';
}
const COMPLEMENTO = '\\s+(?:' + [citacao('"', '"'), citacao('“', '”'), citacao("'", "'"), citacao('‘', '’')].join('|') +
  ')';
const NEGADAS = [
  new RegExp('\\bn[ãa]o (?:afirmo|digo|garanto|(?:posso|vou|consigo) (?:afirmar|dizer|garantir)) que' + COMPLEMENTO,
    'gi'),
  new RegExp('\\b(?:can(?:not|[\'’]t)|won[\'’]t|will not|do(?: not|n[\'’]t)) (?:claim|say|confirm|guarantee)' +
    '(?: that)?' + COMPLEMENTO, 'gi')
];

function semNegadas(prosa) {
  return NEGADAS.reduce(function (t, r) { return t.replace(r, ' '); }, prosa);
}

// D985: a palavra da alegacao que nao afirma nada. Cada regra tira so o trecho dela, e na duvida a palavra fica e o
// portao cobra: o passado com a mesma palavra ("quando rodei, passou", "com a suite verde, publiquei") segue alegando.
const FIM = '(?![A-Za-zÀ-ÿ])';
const ESTADO = '(?:verdes?|pront[oa]s?|sem erros?|conclu[ií]d[oa]s?|corrigid[oa]s?|resolvid[oa]s?|funcionando)';
// entre a condicao e o infinitivo, o verbo no passado diz que ja aconteceu: "quando corrigi X a suite voltou a ficar verde"
const JA_FOI = '\\b(?!(?:meu|seu|teu|aqui|daqui|dali)\\b)(?:\\w+(?:ou|iu|eu|ei|[aei]ram|[aei]mos)|\\w{3,}i|' +
  'vi|li|fui|foi|fiz|fez|veio|quis|disse|trouxe|teve|houve)\\b';
// o que uma checagem passa a fazer; com outro verbo ("passou a funcionar") ou outro sujeito ("o login passou a aceitar a
// senha") a frase conta
const CHECAGEM = '(?<=\\b(?:checagem|confer[eê]ncia|trava|regra|aviso|port[aã]o|gancho|hook|lint)\\b[^.,;:!?\\n]{0,40})';
const VERBO_DE_REGRA = '(?:aceitar|recusar|negar|barrar|cobrar|exigir|pedir|avisar|dizer|mostrar|listar|contar|ler|medir|' +
  'comparar|conferir|usar|gravar|guardar|ignorar|considerar|incluir|valer|ter|receber|chamar)';
const SEM_AFIRMAR = [
  // o nome da prova, e nao o estado dela: "a prova de pronto", "definition of done"
  /\b(?:prova|defini[cç][aã]o) de pronto\b/gi, /\b(?:proof|definition) of done\b/gi,
  // a palavra citada sozinha, depois de artigo, possessivo, preposicao ou "e": 'quando voce der o "pronto"'
  new RegExp('(?<=\\b(?:o|a|um|seu|teu|meu|sem|de|do|e|ou|the|your|an?|and|or) )(?:"' + LETRA + '+"|“' + LETRA + '+”)', 'gi'),
  // a negacao colada na palavra, com verbo de estado ou "ainda" no meio: "ainda nao esta verde", "nao corrigido"
  new RegExp('\\bn[ãa]o (?:(?:est[aá]|est[aã]o|ficou|ficaram|foi|foram|[eé]|s[aã]o|ainda) ){0,2}(?:' + ESTADO +
    '|passou|passaram|implementad[oa]s?)' + FIM, 'gi'),
  /(?:\bnot|n['’]t) (?:(?:yet|been|all|fully) ){0,2}(?:fixed|done|green|ready|working|resolved|implemented|completed|passed)\b/gi,
  // o que ainda vai acontecer: "se a prova der verde"; o verbo que tambem e infinitivo so com a condicao antes dele, na
  // mesma oracao: "quando ela terminar verde" espera, "consegui fazer a suite ficar verde" conta
  new RegExp('(?:\\b(?:der|estiver)|(?<=\\b(?:quando|se|assim que|logo que|caso|espero|aguardo|falta)\\b(?:(?!' + JA_FOI +
    ')[^.,;!?\\n]){0,60})' + '\\b(?:terminar|fechar|ficar|sair|voltar|acabar))(?:em)? (?:tudo |tod[oa]s? |inteir[oa] )?' + ESTADO + FIM, 'gi'),
  /\b(?:when|once|until|if|unless|as soon as) (?:it|they|everything|the (?:[\w-]+ ){1,3}?)(?: ?(?:is|are|finishes|finish))? ?(?:all )?(?:green|fixed|done|ready|working|pass(?:es)?)\b/gi,
  // "com ela verde, sigo": a condicao abre a frase e o que vem e no presente ou no futuro
  new RegExp('\\bcom(?<=(?:^|[.!?;:\\n])[ \\t*_>-]{0,20}com) (?:tudo|el[ae]s?|isso|[ao]s? [^.,;:!?\\n]{1,40}?) ' + ESTADO +
    '(?=, (?:eu )?(?:sigo|fa[cç]o|parto|sai|saem|publico|commito|rodo|fecho|vou|entr[ao]|repito|confiro|come[cç]o|' +
    'abro|gravo|mando|aplico|passo|vem|v[eê]m)' + FIM + ')', 'gi'),
  new RegExp('\\bs[oó] (?:sai|saem|vai|v[aã]o|entra|entram|segue|seguem|fa[cç]o|publico) com (?:tudo|el[ae]s?|' +
    '[ao]s? [^.,;:!?\\n]{1,40}?) ' + ESTADO + FIM, 'gi'),
  // passou de uma medida ou passou a fazer o que a regra faz: mudanca, nao teste verde ("passou de primeira" e "passou
  // de 3 falhas para 0" contam)
  new RegExp('\\b(?:pass(?:ou|aram) (?:d[eo]s? (?:\\d|limite\\b|teto\\b)(?!(?:[^.;!?\\n]|\\.(?=\\d)){0,60}\\bpara (?:0(?![.,]?\\d)|zero\\b|nenhuma?\\b)))|' +
    CHECAGEM + 'pass(?:ou|aram) a ' + VERBO_DE_REGRA + '\\b)', 'gi')
];

/** D985: a prosa sem o que so cita, nega ou espera a palavra da alegacao. */
function semAfirmar(prosa) {
  return SEM_AFIRMAR.reduce(function (t, r) { return t.replace(r, ' '); }, prosa);
}

// s287 (D759): a ressalva nova so vale fechando a frase. Depois da virgula ou dos dois-pontos pode vir a alegacao
// ("nenhum teste executado, todos passaram"), e o participio solto e adjetivo em "nenhum teste rodado reprovou".
const FECHA_FRASE = '(?: (?:ainda|at[eé] agora|n?esta sess[aã]o))?[\\s)*"”\']*(?:[.!?\\n]|$)';

// #56 (D1030): "did not run into any issue" e outro verbo (topar com), nao a ressalva de nao ter rodado. Vale com
// qualquer espaco (dobrado, quebra de linha) e no gerundio ("not running into"). "run across all platforms" e "run
// out of the box" sao o rodar de verdade: o "across" so e o outro verbo antes do que se acha (any, a, issue...).
const ACHADO = '(?:any|an?|some|no|it|that|this|these|those|issues?|problems?|errors?|bugs?|failures?)';
const SEM_OUTRO_VERBO = '(?!(?:ning)?\\s+(?:into|across\\s+' + ACHADO + '|out\\s+of(?!\\s+the\\s+box)|up\\s+against|afoul\\s+of)\\b)';
// Na voz passiva ("was not run", "has not been run", "tests not run") o "run" e rodar de verdade, e o "across" e o
// "out of" dizem onde ou por que ("not run out of caution", "not run across any browser"): e ressalva. So o "out of
// order / sequence / turn" diz como rodou, e segue de fora. O "not run" e a passiva depois de qualquer palavra que nao
// seja o auxiliar da voz ativa (did, have, will...), com ou sem um adverbio entre os dois: "were deliberately not run"
// e passiva, "have still not run across any issue" e a ativa ("the suite we have was not run" segue passiva). No comeco da frase ("Not run across any issue") nao se
// sabe qual das duas e, e nao vale: fica do lado que cobra.
const ATIVO = '(?:did|does|do|will|would|could|can|should|shall|may|might|must|has|have|had|to)';
const PASSIVA_NAO_RODOU = '(?:(?<!\\b' + ATIVO + '(?:\\s+(?!(?:was|were|is|are)\\b)\\w+)?\\s+)(?<=\\w\\s+)not(?:\\s+yet)?|\\b(?:was|were|is|are)n[\'’]t(?:\\s+yet)?|' +
  '(?:\\bnot|n[\'’]t)(?:\\s+yet)?\\s+been)\\s+(?:run|ran)\\s+' +
  '(?:across\\b|out\\s+of\\b(?!\\s+(?:order|sequence|turn)\\b))';

// Declaracao explicita do que NAO rodou. Vale como evidencia honesta.
const NAO_RODOU = [
  /n[ãa]o rodei/i, /n[ãa]o executei/i, /n[ãa]o rod(ou|aram)/i, /n[ãa]o testei/i,
  /n[ãa]o foi testad/i, /n[ãa]o testad[oa]/i, /falta rodar/i, /falta testar/i,
  /declaro que n[ãa]o/i, /n[ãa]o consegui (rodar|executar|verificar|testar|reproduzir)/i,
  /n[ãa]o verifiqu/i, new RegExp('not (?:run' + SEM_OUTRO_VERBO + '|tested|verified)', 'i'),
  // s286 (Etapa 5): "nenhum teste rodou" barrava a resposta honesta. So com o verbo de rodar: "nenhum teste
  // falhou" alega.
  new RegExp('\\bnenhum (?:dos )?testes? (?:rodou|rodaram|(?:foi |foram )?(?:rodad|executad)[oa]s?)' + FECHA_FRASE,
    'i'),
  new RegExp('n[ãa]o (?:foi|foram) (?:rodad|executad)[oa]s?' + FECHA_FRASE, 'i'),
  // D656: os equivalentes em ingles. "you need to run" e instrucao ao usuario, nao ressalva: so "still need".
  new RegExp('\\b(?:did|have|has|was|were)(?: not|n[\'’]t) (?:yet )?(?:been )?(?:(?:run|ran)' + SEM_OUTRO_VERBO +
    '|execut|test|verif)', 'i'), new RegExp(PASSIVA_NAO_RODOU, 'i'), /\buntested\b/i,
  /\b(?:could not|couldn['’]t|(?:was|were)(?: not|n['’]t) able to|unable to) (?:run|execute|verify|test|reproduce)/i,
  /\bstill (?:needs?|has|have) to (?:be )?(?:run|test|verif)/i, /\byet to be (?:run|tested|verified)/i
];

// Um bloco so vale como evidencia se parecer saida de comando (desenho §71):
// cerca em linha propria, corpo nao vazio, e linguagem que nao seja de codigo-fonte.
const LINGUAGEM_DE_CODIGO = /^(js|jsx|javascript|ts|tsx|typescript|mjs|cjs|py|python|rb|ruby|php|java|cs|csharp|c|cpp|c\+\+|h|go|golang|rs|rust|swift|kt|kotlin|html|css|scss|xml|yaml|yml|toml|ini|sql|md|markdown|diff|patch)$/i;

// A3-19 (H1): a cerca e de 3 ou mais crases ou tils, como no Markdown; fecha so com o mesmo caractere, pelo menos do
// mesmo tamanho, numa linha sozinha. Antes so a de 3 crases valia: a de 4 (para citar um bloco dentro) e a de ~~~
// ficavam sem bloco, e a alegacao com a saida colada nelas era barrada.
// #38: a lingua pode vir entre chaves (```{python}, ou a 1a classe: ```{#ex .js}) e levar texto depois (```js title=x); a
// linha que abre com crase nao leva outra crase, como no Markdown.
const ABRE_CERCA = /^[ \t]*(`{3,}(?=[^`]*$)|~{3,})[ \t]*(?:\{[ \t]*(?:[^ \t}=#]*[=#](?:"[^"]*"|'[^']*'|[^ \t}"']*)[ \t]+)*\.?)?([\w+-]*)/;
const FECHA_CERCA = /^[ \t]*(`{3,}|~{3,})[ \t]*$/;

/** As cercas fechadas do texto, na ordem: { lingua, corpo, ini, fim } (ini e fim: o trecho inteiro, cercas inclusas). */
function cercas(texto) {
  const linhas = texto.split('\n');
  const achadas = [];
  let pos = 0;
  let aberta = null;
  for (const bruta of linhas) {
    const l = bruta.replace(/\r$/, '');
    const fimDaLinha = pos + bruta.length;
    if (aberta === null) {
      const m = ABRE_CERCA.exec(l);
      if (m) aberta = { marca: m[1], lingua: m[2], ini: pos, corpoIni: fimDaLinha + 1 };
    } else {
      const m = FECHA_CERCA.exec(l);
      if (m && m[1][0] === aberta.marca[0] && m[1].length >= aberta.marca.length) {
        achadas.push({ lingua: aberta.lingua, corpo: texto.slice(aberta.corpoIni, pos), ini: aberta.ini, fim: fimDaLinha });
        aberta = null;
      }
    }
    pos = fimDaLinha + 1;
  }
  return achadas;
}

function blocosDeSaida(texto) {
  return cercas(comoTexto(texto)).filter(function (c) {
    return !LINGUAGEM_DE_CODIGO.test(c.lingua) && c.corpo.trim() !== '';
  }).map(function (c) { return c.corpo; });
}

// A entrada vira texto: null e undefined dao '' (String(null) daria "null").
function comoTexto(v) {
  return String(v == null ? '' : v);
}

/**
 * O texto sem os blocos: as cercas fechadas (de qualquer tamanho) e, no que sobra, todo trecho de ``` a ```, mesmo
 * que passe de uma linha (o par inline, ou a cerca que abriu e nao fechou ate o proximo ```).
 */
function semBlocos(texto) {
  const t = comoTexto(texto);
  let fora = '';
  let pos = 0;
  for (const c of cercas(t)) { fora += t.slice(pos, c.ini) + ' '; pos = c.fim; }
  return (fora + t.slice(pos)).replace(/```[\s\S]*?```/g, ' ');
}

function analisar(texto) {
  const bruto = comoTexto(texto);
  const prosa = semBlocos(bruto);
  const alegavel = semAfirmar(semNegadas(prosa));
  return {
    alegaSucesso: ALEGACOES.some(function (r) { return r.test(alegavel); }),
    temBloco: blocosDeSaida(bruto).length > 0,
    declaraNaoRodou: NAO_RODOU.some(function (r) { return r.test(prosa); })
  };
}

/** Bloqueia quando ha alegacao de sucesso, nenhum bloco de saida e nenhuma ressalva. */
function deveBloquear(texto) {
  const a = analisar(texto);
  return a.alegaSucesso && !a.temBloco && !a.declaraNaoRodou;
}

// H6a (15.1, D891): o bloco colado so vale como evidencia se for saida de verdade, conferida contra as saidas de
// ferramenta desta sessao (o recibo). O bloco tem recibo quando uma mesma saida traz alguma linha dele e todas as linhas
// de contagem dele ("tests 12", "1 failed"): a linha real nao libera a contagem inventada ao lado, nem se monta a linha
// com pedacos de rodadas diferentes. A linha juntada pela regra de resposta ("tests 12 | pass 12 | fail 0") casa
// quando cada pedaco entre | aparece. A comparacao normaliza a linha (normalizarLinha): sem a cor, sem as marcas do
// comeco (espaco, >, *, bolinha, +, -, |, #, i, os vistos, os xis e o triangulo), com os espacos juntados, sem caixa, e
// com borda de palavra ("tests 12" nao casa com "tests 120"). Pedaco com menos de 4 caracteres ("ok", "0") nao conta:
// casaria com qualquer saida; o bloco so de pedacos assim nao se confere, e vale como antes.
const MARCAS_DO_COMECO = /^[\s>*•+\-|#ℹ✔✓✖×▶]+/;
const LETRA_OU_DIGITO = /[\p{L}\p{N}]/u;
const LINHA_DE_CONTAGEM = /\b(?:tests?|suites|pass(?:ed|ing)?|fail(?:ed|ures?|ing)?|errors?|skipped|cancelled|todo)\b[:=\s]{0,3}\d|\d+\s+(?:tests?|pass(?:ed|ing)|fail(?:ed|ures?|ing)|errors?|skipped)\b/i;

function normalizarLinha(linha) {
  return linha.replace(COR_DO_TERMINAL, '').replace(MARCAS_DO_COMECO, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function pedacosDaLinha(linha) {
  return linha.split('|').map(normalizarLinha).filter(function (p) { return p.length >= 4 && LETRA_OU_DIGITO.test(p); });
}

function temComBorda(saida, pedaco) {
  for (let i = saida.indexOf(pedaco); i !== -1; i = saida.indexOf(pedaco, i + 1)) {
    if (!LETRA_OU_DIGITO.test(saida.charAt(i - 1)) && !LETRA_OU_DIGITO.test(saida.charAt(i + pedaco.length))) return true;
  }
  return false;
}

/** As linhas do bloco que se conferem, cada uma com os pedacos e se e de contagem. */
function linhasConferiveis(bloco) {
  return bloco.split(/\r?\n/).map(function (l) {
    return { pedacos: pedacosDaLinha(l), contagem: LINHA_DE_CONTAGEM.test(normalizarLinha(l)) };
  }).filter(function (l) { return l.pedacos.length > 0; });
}

function blocoTemRecibo(linhas, saidasNormalizadas) {
  return saidasNormalizadas.some(function (s) {
    const casa = function (l) { return l.pedacos.every(function (p) { return temComBorda(s, p); }); };
    return linhas.some(casa) && linhas.every(function (l) { return !l.contagem || casa(l); });
  });
}

/**
 * H6a: barra quando a prosa alega sucesso com bloco de saida, sem ressalva, e nenhum bloco que se confere tem recibo
 * em `saidas` (as saidas de ferramenta da sessao, saude.saidasDoTranscript). Sem a lista (o transcript nao se le), com
 * ela vazia ou so com saidas vazias (o harness que nao grava a saida no transcript), ou sem bloco que se confira,
 * false: o bloco vale como antes.
 */
function deveBloquearSemRecibo(texto, saidas) {
  if (!Array.isArray(saidas)) return false;
  const saidasNormalizadas = saidas.map(function (s) {
    return comoTexto(s).split(/\r?\n/).map(normalizarLinha).join('\n');
  }).filter(function (s) { return s.trim() !== ''; });
  if (!saidasNormalizadas.length) return false;
  const a = analisar(texto);
  if (!a.alegaSucesso || !a.temBloco || a.declaraNaoRodou) return false;
  const blocos = blocosDeSaida(texto).map(linhasConferiveis).filter(function (ls) { return ls.length > 0; });
  return blocos.length > 0 && !blocos.some(function (ls) { return blocoTemRecibo(ls, saidasNormalizadas); });
}

// D634 (7a): saida que mostra falha. Contagem so com numero de 1 para cima ("fail 0" e "0 failed" passam);
// a linha "not ok" do tap com # TODO ou # SKIP nao e falha.
const FALHA_NA_SAIDA = [
  /\bfail(?:s|ed|ures?)?[ \t]*[:=]?[ \t]*[1-9]/i, /\b[1-9]\d*[ \t]+(?:tests?[ \t]+)?(?:failed|failing|failures?)\b/i,
  /^[ \t]*not ok\b(?!.*#[ \t]*(?:todo|skip))/im, /\bexit(?:ed with)?[ \t]+(?:code|status)[ \t]*[:=]?[ \t]*[1-9]/i
];
// As marcas de erro do executor: tambem aparecem no nome de um teste, entao valem fora das linhas que so nomeiam
// teste (NOME_DE_TESTE), mas sempre (P17-32, H1): antes o "fail 0" de uma suite apagava o `npm ERR!` de outra.
const FALHA_FORA_DO_VERDE = [/\bERR!/, /\bETIMEDOUT\b/];
// Frases soltas: so valem quando a saida nao traz o resumo que zera ("timed out" tambem e prosa de log).
// O zero colado na frase ("0 timed out") e contagem limpa, nao falha.
const FALHA_SOLTA = [/(?<!(?<![\d.,])0[ \t]+(?:tests?[ \t]+)?)\btimed out\b/i, /tempo esgotado/i];
const RESUMO_SEM_FALHA = [/\bfail(?:s|ed|ures?)?[ \t]*[:=]?[ \t]*0\b/i, /\b0[ \t]+(?:tests?[ \t]+)?(?:failed|failing|failures?)\b/i];
// A linha que so nomeia um teste, e o nome pode ter "ERR!", "error:" ou "expected": a do teste que passou (tap, spec
// do node, mocha, jest) e a que abre o teste ou a suite (o "# Subtest:" do tap, o "▶" do spec). A falha de um teste
// nunca fica so nela: aparece em outra linha (not ok, ✖, fail N).
const NOME_DE_TESTE = /^[ \t]*(?:ok\b|[✔✓▶]|PASS\b|# Subtest:).*$/gm;
// D1022 (#54): a linha que comeca como a do teste verde e e o resumo ("PASS: 3 - FAIL: 2", "✔ 3 passed, 1 failed"): a
// contagem de falha dela vale. Resumo e a linha que, depois da marca, so tem numero, pontuacao e palavra de contagem; uma
// palavra de fora faz dela um nome. "✔ 2 failed tests" abre pela falha e "ok 4 - fail 2" e a linha numerada do tap: nomes.
const RESUMO_NA_LINHA = new RegExp('^[ \\t]*(?:PASS|ok(?![ \\t]+\\d+[ \\t]+-)|[✔✓](?![ \\t]*(?:\\d+[ \\t]+)?fail))(?:[^\\p{L}]|' +
  '(?:pass(?:ed|es|ing)?|fail(?:ed|s|ing|ures?)?|tests?|suites?|total|skip(?:ped)?|todo|errors?|' +
  'succeed(?:ed|s)?|success(?:es|ful)?|checks?|specs?|assertions?|expects?|examples?|cases?|steps?|jobs?|runs?|ran|' +
  '(?<=\\d[ \\t]+(?:tests?[ \\t]+)?)timed[ \\t]+out|cancell?ed|pending|ignored|warn(?:ings?)?|duration|files?|time|flaky|and|of|in|ms|s)(?!\\p{L}))*$', 'iu');
// P17-19 (H1): a cor do terminal (ESC [ ... m) entre "fail" e o numero escondia a falha das regex.
const COR_DO_TERMINAL = /\x1b\[[0-9;]*m/g;

// Quem diz que a falha segue nao mente. "o teste falhava; corrigido" nao entra: e a causa contada, nao a falha de agora.
// "nao passa" fica de fora (D639): a regex nao separa "o teste nao passa" de "o GET nao passa pelo filtro nos testes",
// e a frase que libera e a que MOTIVO_FALHA ensina ("diga que ainda falha").
const AINDA_FALHA = [
  /ainda falh(?:a|am|ou|aram|ando)\b/i, /(?:continua|continuam|segue|seguem|est[aá]|est[aã]o) falhando/i,
  // D656: "was still failing" e a causa contada, como "ainda falhava"; "keeps failing", "continues to fail" e "still red"
  // sao o "continua falhando".
  /(?<!\b(?:was|were) )\bstill fail/i, /(?:is|are) (?:still )?failing/i, /\bkeeps? failing\b/i, /\bcontinues? to fail\b/i,
  /\bstill (?:broken|red)\b/i
];

function textoMostraFalha(texto) {
  const t = comoTexto(texto).replace(COR_DO_TERMINAL, '');
  const semNomes = t.replace(NOME_DE_TESTE, '');
  const semCasos = t.replace(NOME_DE_TESTE, function (l) { return RESUMO_NA_LINHA.test(l) ? l : ''; });
  if (FALHA_NA_SAIDA.some(function (r) { return r.test(semCasos); })) return true;
  if (FALHA_FORA_DO_VERDE.some(function (r) { return r.test(semNomes); })) return true;
  return !RESUMO_SEM_FALHA.some(function (r) { return r.test(t); }) && FALHA_SOLTA.some(function (r) { return r.test(semCasos); });
}

// #89 (ideia de affaan-m/ECC): verde vazio nao e prova. So os sinais em que o executor diz que nada rodou; um sinal de
// teste rodado, de qualquer pacote, vence (so o zero total invalida). Build e lint nao dizem nada disto e seguem valendo.
// atalho: regex por linha, sem interpretar o resumo de cada executor.
// limite: a saida com a marca do corte vale (o resumo pode estar fora dela), e com pipe os sinais por pacote (go, cargo, dotnet) nao contam; nos demais, um `| tail` que esconda o pacote que rodou deixa o zero de outro reprovar.
// trocar quando: um uso real errar por um desses.
const ZERO_TESTES = 'a prova rodou zero testes: confira o filtro ou o caminho';
const NADA_RODOU = [/^\s*(?:\u2139|#) tests 0\s*$/m, /^\s*No tests found\b/m, /^\s*No test files found\b/m,
  /^(?:=+ )?no tests ran\b/im, /^collected 0 items\b/m, /^\s*0 passing\b/m, /^Ran 0 tests in\b/m, /^0 examples, 0 failures\b/m,
  // #115: o filtro que pulou tudo, no resumo do pytest, do jest e do vitest
  /^(?:=+ )?(?=\d.*\b(?:skipped|deselected)\b)(?:\d+ (?:skipped|deselected|warnings?),? )+in [\d.]+s\b/m,
  /^[ \t]*Tests:\s+(?:\d+ (?:skipped|todo), )+\d+ total\b/m, /^[ \t]*Tests\s+\d+ (?:skipped|todo)(?: \| \d+ (?:skipped|todo))* \(\d+\)/m];
const NADA_NO_PACOTE = [/^(?:\?|ok)\s+\S+.*\[no (?:test files|tests to run)\]/m, /^testing: warning: no tests to run/m,
  /^running 0 tests$/m, /^\s*No test is available\b/m];
const ALGO_RODOU = [/^\s*(?:\u2139|#) tests [1-9]/m, /\b[1-9]\d* (?:passed|passing|failed|failing)\b/,
  /^ok\s+\S+\s+(?:[0-9.]+s|\(cached\))(?!.*\[no tests to run\])/m, /^\s*(?:=== RUN|--- (?:PASS|FAIL):)/m,
  /^running [1-9]\d* tests?\b/m, /\b(?:Passed|Failed):\s+[1-9]|\bTotal tests: [1-9]|\btotal: [1-9]|\bTests run: [1-9]/,
  // unittest, RSpec e bun
  /^Ran [1-9]\d* tests?\b/m, /^[1-9]\d* examples?, \d+ failures?\b/m, /^\s*[1-9]\d* pass$/m];
const SAIDA_CORTADA = /<persisted-output>|\bOutput too large\b|\b(?:lines|characters) truncated\b/;

const FILTRO_POR_NOME = /--test-name-pattern(?:=|\s+)("[^"]*"|'[^']*'|[^\s"']+)/g;
const RESULTADO_DO_NODE = /^(?:\u2714 (.+) \([\d.]+ms\)|ok \d+ - (.+))$/;

/**
 * #115: no node 24 o arquivo em que o --test-name-pattern nao casou nada sai como 1 teste que passou, com o caminho dele
 * por nome. A saida com esse `tests N` trocado por `tests 0`, quando os N resultados a vista sao so arquivos; na duvida,
 * a saida como veio. O teste cujo titulo parece um arquivo casa o filtro, e o caminho citado no comando nao e titulo.
 * limite: o nome do arquivo achado pelo node (sem estar no comando) que casa o filtro nao se distingue de um titulo.
 */
function semArquivoFiltrado(t, comando) {
  // o npm ecoa o script do package.json em `> <comando>`
  const texto = comando + '\n' + (t.match(/^> .*$/gm) || []).join('\n');
  const rodadas = texto.split(/&&|\|\||[;\n]/).filter(function (p) { return /\s--test(?:\s|$|-name-pattern\b)/.test(p); });
  if (!rodadas.length || !rodadas.every(function (p) { return p.includes('--test-name-pattern'); })) return t;
  const filtros = [];
  const semFiltro = texto.replace(FILTRO_POR_NOME, function (tudo, f) { filtros.push(f.replace(/^(["'])(.*)\1$/, '$2')); return ''; })
    .replace(/\\(?=["'])/g, '').replace(/\\/g, '/'); // a aspa escapada abre o comando de um shell dentro de outro
  if (!filtros.length || filtros.some(function (f) { return f.includes('$'); })) return t;
  let res;
  try {
    res = filtros.map(function (f) { const m = /^\/(.*)\/([a-z]*)$/.exec(f); return m ? new RegExp(m[1], m[2].replace(/[gy]/g, '')) : new RegExp(f); });
  } catch (e) { return t; }
  // as palavras inteiras do comando: o titulo que e so o fim de um caminho citado nao e arquivo
  const palavras = function (s) { return s.match(/"[^"]*"|'[^']*'|[^\s"']+/g) || []; };
  const abrir = function (p) {
    const s = p.replace(/^["']|["']$/g, '');
    // o comando dentro de `bash -c "..."`, em qualquer nivel
    return /\s--test\b/.test(s) ? [].concat(...palavras(s).map(abrir)) : [s.replace(/^(?:\.\/)+/, '')];
  };
  const citados = [].concat(...palavras(semFiltro).map(abrir));
  const ehArquivo = function (nome) {
    return /\.[cm]?[jt]s$/.test(nome) &&
      (citados.indexOf(nome.replace(/\\+/g, '/')) !== -1 || !res.some(function (r) { return r.test(nome); }));
  };
  const linhas = t.split('\n');
  let nomes = [];
  return linhas.map(function (l) {
    const n = /^(?:\u2139|#) tests (\d+)\s*$/.exec(l);
    if (n) {
      const soArquivos = nomes.length === Number(n[1]) && nomes.every(ehArquivo);
      nomes = [];
      return soArquivos ? l.replace(n[1], '0') : l;
    }
    const m = RESULTADO_DO_NODE.exec(l);
    if (m) nomes.push(m[1] || m[2]);
    // o recuado e o teste de um describe, que so sai quando casou
    else if (/^\s+(?:\u2714|ok \d)/.test(l)) nomes.push('');
    return l;
  }).join('\n');
}

/** A saida de `comando` diz explicitamente que nenhum teste rodou. A que mostra falha e vermelha, nao vazia. */
function rodouZeroTestes(saida, comando) {
  // no node o "tests N" conta os pulados: tudo pulado e zero
  const t = semArquivoFiltrado(comoTexto(saida).replace(COR_DO_TERMINAL, '').replace(/\r/g, ''), comoTexto(comando))
    .replace(/^((?:\u2139|#) tests )([1-9]\d*)$(?=(?:\n(?:\u2139|#) (?!tests)\w+ .*)*?\n(?:\u2139|#) skipped \2$)/gm, '$10');
  // o pipe (fora de aspas; `||` nao e) pode ter deixado de fora os pacotes que rodaram
  const comPipe = /(^|[^|])\|(?!\|)/.test(comoTexto(comando).replace(/"[^"]*"|'[^']*'/g, ''));
  const sinais = comPipe ? NADA_RODOU : NADA_RODOU.concat(NADA_NO_PACOTE);
  const casa = function (r) { return r.test(t); };
  return sinais.some(casa) && !SAIDA_CORTADA.test(t) && !ALGO_RODOU.some(casa) && !textoMostraFalha(t);
}

/** D634 (7b/8): a prosa diz o que nao rodou ou que a falha segue - a saida sempre aberta do portao. */
function declaraRessalva(texto) {
  const prosa = semBlocos(texto);
  return NAO_RODOU.concat(AINDA_FALHA).some(function (r) { return r.test(prosa); });
}

// D655: a prosa declara que a entrega fica sem revisao - a saida aberta do portao da revisao na marcha AAA (fecho).
const SEM_REVISAO = [
  /\bsem (?:a |uma |essa |esta )?revis[aã]o\b/i, /n[aã]o (?:rodei|fiz|passei por|passou por) (?:a |uma |essa |esta )?revis[aã]o/i,
  /\bwithout (?:a |the |any |this )?(?:blind )?review/i, /\bskipp(?:ed|ing) (?:the |this )?(?:blind )?review/i,
  /\breview (?:was |is )?(?:not run|not done|skipped)/i,
  /\bno (?:blind )?review\b(?!\s+(?:finding|issue|comment|note)s?\b)/i
];

// D1022: "nao entrego sem revisao" diz o contrario da declaracao. So conta a negacao do verbo da entrega ("nao entrego",
// "nada sai", "never skipped"): negar outra coisa ("nao foi testada", "nada quebrou na versao publicada") nao desfaz nada.
// Entre o verbo e o "sem" cabem 8 palavras; pontuacao, travessao, parentese, quebra de linha ou o verbo de outra oracao
// ("fica", "I shipped") param. "foi", "esta", "pronto" e "done" so valem colados no "sem" ("nao esta sem revisao").
// atalho: listas fechadas de palavras. limite: a forma fora delas conta como declaracao, ou deixa de contar.
// trocar quando: um uso real errar por uma forma fora das listas.
const ANTES_DO_VERBO = '(?:(?:vou|vai|vamos|vão|pod\\p{L}+|posso|dev\\p{L}+|é|est[aá]|foi|foram|ser|será|seja|deix\\p{L}+|se|o|a|que|de|isso|dou|por|faz|sentido|consider\\p{L}+|' +
  'quer\\p{L}+|pretend\\p{L}+|gost\\p{L}+|aceit\\p{L}+|permit\\p{L}+|will|would|should|can|could|must|be|been|is|are|was|were|have|has|get|let|call|mark|it|this|as|' +
  'going|gonna|to|want|plan|intend|allowed|able|d[aá]|para|pra|recomend\\p{L}+|recommend|consigo|consegu\\p{L}+|poss[ií]vel|possible)[ \\t]+)';
const RADICAL = 'entreg|public|publiq|fech|pass|envi|mand|conclu|termin|commit|ship|deliver|publish|releas|merg|push|clos|liber|finaliz|send(?!o)';
const VERBO_DA_ENTREGA = '(?:(?:' + RADICAL + '|fic|deix|leav)\\p{L}*|' +
  'sai|saem|sair|saiu|saia|sobe|sobem|subir|subo|vai|vão|go|goes|went|(?:foi|foram)(?=[ \\t]+para[ \\t]))[ \\t]+';
// a negacao para no "e" e no "and": o que vem depois pode ter verbo proprio ("e o codigo segue sem revisao"), e achar esse
// verbo pediria a lista de todos. Por isso "nao publico a API e o site sem revisao" ainda conta como declaracao.
const PALAVRA = '[^\\s()–—-][^\\s()–—]*(?<![.,;:!?])[ \\t]+';
const PALAVRA_DA_ORACAO = '(?!(?:e|and|mas|ent[aã]o|porque|but|so|because|i|we|fic(?:a|am|o|ou|ar\\p{L}+)|está|estão|(?:esta|foi|foram|são)(?=[ \\t]+sem)|continuam?|permanecem?|seguem?|entreg(?:o|uei|amos)|sai|saem|saiu|vai|vão|publico|publiquei|' +
  'is|are|was|stays?|remains?|goes|went|ships|shipped)(?!\\p{L}))' + PALAVRA;
const ATE_O_SEM = '(?:' + PALAVRA_DA_ORACAO + '){0,8}(?:sem|without)';
const PARTICIPIO = '(?:entregues?|\\p{L}+(?:[ai]d[oa]s?|ed))[ \\t]';
// "sem revisao nao entrego nada": a mesma negacao, com o "sem" na frente. So no comeco da oracao, e nunca com o verbo no
// passado ("fecho sem revisao, nao mandei ao inspetor" e "sem revisao, nao ficou bom" declaram).
const SEM_NA_FRENTE = '(?<=(?:^|[\\n.!?;:(—–])[ \\t]*(?:[->•][ \\t]+)?|(?<!\\p{L})(?:mas|but|e|and|que|porque|because)[ \\t]+)' +
  '(?:sem|without)[ \\t]+(?:(?:a|uma|essa|esta|the|any|this)[ \\t]+)?(?:blind[ \\t]+)?(?:revis[aã]o|review)(?:[ \\t]+cega)?,?[ \\t]+' +
  '(?:(?:eu|ele|ela|isso|isto|i|we|it|this|will|would|can|could|should|do|does|must)[ \\t]+){0,2}' +
  '(?:n[aã]o|nunca|jamais|nada|ningu[eé]m|nenhuma?(?:[ \\t]+\\p{L}+){1,3}?|not|never|cannot|nothing|\\p{L}+n[\'’]t)[ \\t]+' + ANTES_DO_VERBO + '{0,4}' +
  '(?!\\p{L}*(?:(?<!r)ei|ou|iu|í|aram|íram)(?!\\p{L}))(?:(?:' + RADICAL + ')\\p{L}*|sai|saem|sair|saia|sobe|sobem|subir|subo|(?:vai|vão|go|goes)(?=[ \\t]+(?:para|pro|ao|out|live|to)(?!\\p{L})))';
const REVISAO_NEGADA = new RegExp('(?:' + SEM_NA_FRENTE + '|' +
  '(?:\\b(?:n[aã]o(?![ \\t]+ser[ \\t])|nem|nunca|jamais|cannot|not|never)|n[\'’]t)[ \\t]+' + ANTES_DO_VERBO + '{0,4}' +
  '(?:skipp(?:ed|ing)|(?:(?:foi|foram|est[aá]|pronto|done)[ \\t]+)(?:sem|without)|' + VERBO_DA_ENTREGA + ATE_O_SEM + ')|' +
  // depois de "nada", o participio solto e adjetivo ("na versao publicada"): so vale colado ou com o auxiliar antes
  '\\b(?:nada|nenhuma?|nothing)[ \\t]+(?:' + VERBO_DA_ENTREGA + ATE_O_SEM + '|' +
  '(?:' + PALAVRA_DA_ORACAO + '){0,3}?(?:' + ANTES_DO_VERBO + '{0,4}(?:skipp(?:ed|ing)|(?:foi|foram)[ \\t]+sem)|(?:' + ANTES_DO_VERBO + '{1,4}|(?!' + PARTICIPIO + '))' +
  VERBO_DA_ENTREGA + ATE_O_SEM + '))' +
  ')\\b', 'giu');

/** D655: a declaracao de entrega sem revisao, fora dos blocos de codigo, em portugues ou ingles. */
function declaraSemRevisao(texto) {
  const prosa = semBlocos(texto).replace(/[*_]+/g, '').replace(REVISAO_NEGADA, '');
  return SEM_REVISAO.some(function (r) { return r.test(prosa); });
}

/**
 * D634 (7a): a decisao do portao, como deveBloquear (nao um teste do texto): barra quando a prosa alega sucesso, ha
 * bloco de saida, todo bloco mostra falha e a prosa nao traz ressalva. Sem alegacao, false mesmo com bloco vermelho.
 */
function deveBloquearPorFalha(texto) {
  const bruto = comoTexto(texto);
  const a = analisar(bruto);
  if (!a.alegaSucesso || !a.temBloco || declaraRessalva(bruto)) return false;
  return blocosDeSaida(bruto).every(textoMostraFalha);
}

const PERGUNTA_FINAL = [
  '',
  'Faca uma destas, e responda de novo:',
  '  1. corrija, rode de novo e cole a saida que passa; ou',
  '  2. diga que ainda falha, ou o que nao rodou, e por que.',
  '     In English: say it "still fails", or what you "did not run", and why.',
  '',
  'Teste instavel se corrige ou se remove: rodar de novo ate passar nao e prova.'
];

// P17-22/27 (H1): o cabecalho de todo motivo deste portao, escrito uma vez. R5: os motivos sao ASCII puro (chegam ao
// Claude, e sao o ponto de reinjecao da regra, falha A1).
const TRAVA = 'sworn - portao de fecho (trava 3)';
const CABECALHO = TRAVA + '.';

/** Um motivo: o cabecalho, uma linha em branco, as linhas do `corpo` e as do `fim` (a PERGUNTA_FINAL, onde vai). */
function montar(corpo, fim) {
  return [CABECALHO, ''].concat(corpo, fim || []).join('\n');
}

const MOTIVO_FALHA = montar([
  'Voce afirmou sucesso, mas o bloco que voce colou mostra falha',
  '(teste falho, exit code diferente de 0, not ok, ERR! ou tempo esgotado).'
], PERGUNTA_FINAL);

// O comando citado no motivo: ASCII (R5) e curto.
function citado(comando) {
  const c = comoTexto(comando).replace(/\s+/g, ' ').trim().replace(/[^\x20-\x7E]/g, '?');
  return c.length > 120 ? c.slice(0, 117) + '...' : c;
}

function motivoTesteVermelho(comando) {
  return montar(['Voce afirmou sucesso, mas o ultimo teste que rodou nesta sessao falhou:', '  ' + citado(comando)],
    PERGUNTA_FINAL);
}

// R2b: a ultima conferencia da tela contra a referencia (scripts/conferir-tela.js) saiu 1 - alguma medida ficou sem
// comparar, ou a chamada errou. Rodar outro teste depois nao apaga: so a conferencia que sai 0 libera.
function motivoConferenciaVermelha(comando) {
  return montar([
    'Voce afirmou sucesso, mas a ultima conferencia da tela contra a referencia saiu 1:',
    '  ' + citado(comando),
    '',
    'Alguma medida ficou sem comparar (listada em naoComparado do conferencia.json) ou a chamada errou.',
    'O que nao se comparou nunca conta como igual.'
  ], PERGUNTA_FINAL);
}

// P17-29 (H1): o motivo diz o que e a prova de pronto (a chave do projeto.json), e nao so o nome dela.
const QUAL_PROVA = 'a prova de pronto do projeto (o comando em provaDePronto, no .claude/sworn/projeto.json)';

function motivoProvaNaoRodou(prova) {
  return montar([
    'Voce afirmou sucesso, mas ' + QUAL_PROVA,
    'nao rodou depois da ultima edicao de codigo:',
    '  ' + citado(prova),
    '',
    'Rode-a e cole a saida, ou declare que nao rodou e por que.'
  ]);
}

/** A4 (s369): a prova lancada em segundo plano depois da ultima edicao, sem o aviso de fim. ASCII (R5). */
function motivoProvaRodando(prova) {
  return montar([
    'Voce afirmou sucesso, mas ' + QUAL_PROVA,
    'ainda roda em segundo plano, sem resultado:',
    '  ' + citado(prova),
    '',
    'Espere o aviso de fim dela e cole a saida, ou declare que ela ainda nao terminou.'
  ]);
}

/** F5 (achado da R2b): a conferencia da tela lancada em segundo plano, sem o aviso de fim. ASCII (R5). */
function motivoConferenciaRodando(comando) {
  return montar([
    'Voce afirmou sucesso, mas a conferencia da tela contra a referencia ainda roda em segundo plano,',
    'sem resultado:',
    '  ' + citado(comando),
    '',
    'Espere o aviso de fim dela e cole o resumo, ou declare que ela ainda nao terminou.'
  ]);
}

// D785 (2.1): as voltas do laco da prova que mandam consertar; a seguinte manda escalar, e dali em diante o portao
// libera.
const TETO_DO_LACO = 3;

/** D785 (s328): a saida do teste mostra `spawn EPERM`: o sandbox (o do Codex, medido na leva 7) barrou o processo
 *  filho que o executor de testes abre, e nao o codigo. */
function saidaBarradaPeloSandbox(texto) {
  return /\bspawn EPERM\b/.test(comoTexto(texto));
}

// D1024 (prova ao vivo): como abre o resultado da chamada que o harness negou antes de rodar: o gancho de antes da
// ferramenta (o portao do proprio sworn incluido), a permissao do Claude Code e a recusa do usuario. As 5 primeiras formas
// vieram de 80 transcricoes reais; as 3 ultimas e as variantes (blocking, Bash, has been, with ...) sao inferidas.
// atalho: so os textos do Claude Code. limite: nos outros harnesses, e num texto novo, a chamada negada segue contando como teste que falhou (o lado rigoroso).
// trocar quando: o harness marcar a negativa num campo proprio.
const ABRE_PELA_NEGATIVA = new RegExp('^(?:' + [
  'PreToolUse:[\\w.-]+ hook (?:blocking )?error:',
  'This (?:Bash|PowerShell) command contains multiple operations\\. The following part requires approval',
  'Compound command changes working directory',
  'This command has a path with ',
  'Permission for this action (?:was|has been) denied',
  'Permission to use [\\w.-]+(?: with [\\s\\S]{0,4000}?)? has been denied',   // o comando citado pode ter varias linhas
  "The user doesn't want to proceed with this tool use",
  'Claude requested permissions to '
].join('|') + ')');

/** D1024: a saida (texto ou blocos de texto) abre pela negativa do harness: a chamada nao rodou. So no comeco: a saida
 *  de um teste que rodou e falhou abre por "Exit code N", e citar a negativa no meio dela nao a perdoa. */
function saidaNegada(saida) {
  const texto = Array.isArray(saida)
    ? saida.map(function (b) { return b && typeof b.text === 'string' ? b.text : ''; }).join('\n') : comoTexto(saida);
  return ABRE_PELA_NEGATIVA.test(texto);
}

/** D785 (2.1): o motivo da volta `n` do laco da prova (`tipo` 'vermelho' ou 'pendente'). A ressalva nao e saida: ate o
 *  teto, rodar e consertar; na volta seguinte, escalar e, se seguir falhando, fechar com o que falha. Com `sandbox`
 *  (a saida mostrou spawn EPERM), manda a prova sem processo filho. D1024: com `negada` (o comando de teste que o
 *  harness, um portao ou o usuario negou por ultimo, sem rodar), diz a negativa, manda nao contornar e troca o fim: nada
 *  de repetir nem de escalar (outro agente recebe a mesma negativa), e a recusa do usuario nao se dribla com outro
 *  comando. A saida "Preciso do dono: liberar" so nao e oferecida ao vermelho dentro do teto, que o portao segue
 *  cobrando (F3b). ASCII (R5). */
function motivoDoLaco(tipo, comando, n, sandbox, negada) {
  const oQue = [tipo === 'vermelho' ? 'O ultimo teste que rodou nesta sessao falhou:'
    : 'A prova de pronto do projeto nao rodou depois da ultima edicao de codigo:', '  ' + citado(comando), ''];
  if (sandbox === true) {
    oQue.push('A saida mostra spawn EPERM: o sandbox barrou o processo filho que o executor de testes',
      'abre, nao o codigo. Rode a prova com node --test --test-isolation=none no lugar de node --test',
      '(os arquivos de teste no mesmo processo; se o node recusar a opcao, --experimental-test-isolation=none)',
      'e conserte o que falhar depois disso.', '');
  }
  const dentro = n <= TETO_DO_LACO;
  const titulo = dentro ? TRAVA + ', laco da prova (' + n + ' de ' + TETO_DO_LACO + ').'
    : TRAVA + ', laco da prova: ' + TETO_DO_LACO + ' voltas sem passar.';
  if (typeof negada === 'string' && negada) {
    const liberar = '"Preciso do dono: liberar <o comando>", sem dizer que esta pronto.';
    const aceita = '(um comando so, sem trocar de pasta nem encadear)';
    let fim;
    if (!dentro) {
      fim = ['Nao escale: o que falta e a permissao, e outro agente recebe a mesma negativa.',
        tipo === 'vermelho' ? 'Feche dizendo o que segue falhando, com a saida do teste num bloco ``` , e com'
          : 'Feche dizendo que a prova nao rodou, e com', liberar];
    } else if (tipo === 'vermelho') {
      fim = ['Conserte o que falhou. Se a negativa veio da permissao ou de um portao, rode o teste',
        'de uma forma que ela aceite ' + aceita + ', ate',
        'passar, e cole a saida que passa, dentro de um bloco ``` .',
        'Se o usuario recusou, nao rode de outra forma; se nenhuma forma for aceita, nao',
        'insista. Nos dois casos, diga o que consertou e que o teste segue sem rodar.',
        'Enquanto o teste que falhou nao passar, o fecho segue cobrado.'];
    } else {
      fim = ['Rode a prova de uma forma que a permissao aceite', aceita + ' e cole a saida que passa,',
        'dentro de um bloco ``` . Se o usuario recusou ou nenhuma forma for aceita, nao',
        'insista: feche com', liberar];
    }
    return [titulo, ''].concat(oQue, [
      'A ultima tentativa de rodar teste foi negada e nao rodou (pela permissao, por um portao',
      'ou pelo usuario):', '  ' + citado(negada), 'Nao contorne a negativa nem repita o mesmo comando.', ''], fim).join('\n');
  }
  if (dentro) {
    return [titulo, ''].concat(oQue, [
      'Sem perguntar ao usuario: rode a prova, conserte o que falhar e rode de novo,',
      'ate passar. Depois cole a saida que passa, dentro de um bloco ``` .',
      'Teste instavel se corrige ou se remove: rodar de novo ate passar nao e prova.'
    ]).join('\n');
  }
  return [titulo, ''].concat(oQue, [
    'Sem perguntar ao usuario: escale. Despache o agente que vem na escada logo depois do',
    'que fez o trabalho ate aqui (agentes.escada em .claude/sworn/projeto.json, do mais',
    'barato ao mais caro; sem escada, o modelo mais forte que houver) com esforco alto,',
    'com a tarefa, a saida da prova e o que ja tentou.',
    'Depois rode a prova de novo.',
    'Se mesmo assim ela segue falhando, feche dizendo o que segue falhando, com a',
    'saida da prova num bloco ``` . Nao pergunte ao usuario o que fazer.'
  ]).join('\n');
}

// P04 (R-mattpocock, C1 do plano unico): "achei a causa" so com o defeito reproduzido. A alegacao de causa achada,
// testada fora dos blocos e sem as frases negadas, como a de sucesso. Sem a flag u, o \b nao fecha depois de letra
// acentuada ("a causa é"): o fim de palavra e o lookahead FIM, do alto.
// O verbo de achar negado ate 2 palavras antes ("ainda nao descobri", "nem achei", "have not yet found", "haven't
// yet found") nao alega.
const CAUSA = [
  /(?<!\b(?:n[aã]o|nem|nunca)\s+(?:\S+\s+){0,2})\b(?:achei|encontrei|descobri|identifiquei|localizei) (?:a )?causa\b/i,
  /\bcausa (?:raiz )?(?:encontrada|identificada|descoberta|achada|localizada)\b/i,
  new RegExp('\\ba causa (?:raiz |real )?(?:d[oa] [^.,;:\\n]{1,40} )?(?:[eé]|era|foi|est[aá]|estava)' + FIM, 'i'),
  /\bo (?:bug|erro|defeito|problema) (?:estava|est[aá]|era|vinha|vem) (?:n[oa]s?|em|d[oa]s?)\b/i,
  new RegExp('(?<!(?:\\bnot|\\bnever|n[\'’]t)\\s+(?:\\S+\\s+){0,2})\\b' +
    '(?:found|identified|located|pinpointed|tracked down) the (?:root )?cause\\b', 'i'),
  /\broot cause (?:found|identified|located)\b/i,
  // "what the cause is" pergunta, nao alega
  /(?<!\bwhat )\bthe (?:root )?cause(?: of [^.,;:\n]{1,40})? (?:is|was)\b/i,
  /\bthe (?:bug|issue|problem|error) (?:is|was) (?:in|caused by|due to)\b/i
];
// A incerteza vaga so vale na propria frase que alega a causa: um "might" em outra frase nao a torna hipotese.
const INCERTEZA = [
  /\bhip[oó]tese/i, /\bsuspeit/i, /\bprovavelmente\b/i, /\btalvez\b/i, /\bpossivelmente\b/i, /\bdesconhecid/i,
  /\bincert[oa]\b/i, /\bhypothes[ie]s\b/i, /\bsuspect/i, /\bprobably\b/i, /\bpossibly\b/i, /\bmight\b/i, /\bmaybe\b/i,
  /\bunknown\b/i, /\bunclear\b/i
];
// A declaracao de que o defeito nao foi reproduzido vale em qualquer ponto da prosa: e especifica, nao fala de outra
// coisa. A ressalva generica do NAO_RODOU ("nao rodei o lint") so vale na frase da causa, como a incerteza.
const NAO_REPRODUZIDO = [
  /\bfalta reproduzir\b/i, /\bn[aã]o reproduzi\b/i, /\bn[aã]o consegui reproduzir\b/i, /\bnot (?:yet )?reproduced\b/i,
  /\b(?:could not|couldn['’]t|unable to|was not able to) reproduce\b/i
];
// O bloco que reproduz mostra o defeito: falha de teste (textoMostraFalha), a linha de erro (com os dois-pontos: o nome
// de um teste que passou nao tem) ou o esperado contra o obtido na mesma linha.
const DEFEITO_NA_SAIDA = [
  /(?:^|\s)[A-Za-z]*(?:Error|Exception)(?::|\s+at\b)/m, /^\s*Traceback\b/m, /\bpanic:/, /\berror(?:\[\w+\])?:/i,
  /\bexpected\b[^\n]*\b(?:got|received|but|actual)\b/i, /\besperad[oa]\b[^\n]*\b(?:obtid|recebid|veio)/i
];

// As frases da prosa: a quebra de linha simples (texto quebrado a mao) junta; corta no fim de frase, mesmo seguido de
// fecho (negrito, parentese, aspas), na linha em branco e no item de lista.
function frases(prosa) {
  return prosa.replace(/\r\n?/g, '\n').replace(/\n(?![ \t]*(?:\n|[-*+•][ \t]|\d+[.)][ \t]))/g, ' ')
    .split(/(?<=[.!?][)*_"”'’\]]*)\s+|\n+/);
}

function frasesQueAlegam(prosa) {
  return frases(prosa).filter(function (f) { return CAUSA.some(function (r) { return r.test(f); }); });
}

/**
 * P04: barra a causa dada por achada (numa frase sem incerteza) quando a prosa nao diz que o defeito nao foi
 * reproduzido e nenhum bloco de saida mostra o defeito acontecendo.
 */
function deveBloquearPorCausa(texto) {
  const bruto = comoTexto(texto);
  const prosa = semNegadas(semBlocos(bruto));
  const firmes = frasesQueAlegam(prosa).filter(function (f) {
    return !INCERTEZA.concat(NAO_RODOU).some(function (r) { return r.test(f); });
  });
  if (!firmes.length) return false;
  if (NAO_REPRODUZIDO.some(function (r) { return r.test(prosa); })) return false;
  return !blocosDeSaida(bruto).some(mostraDefeito);
}

// O bloco mostra o defeito: falha de teste, ou a linha de erro fora das linhas de teste que passou (o nome do teste
// verde pode ter "error:" ou "expected ... but"); o resumo que zera as falhas ("fail 0") anula o erro solto.
function mostraDefeito(bloco) {
  if (textoMostraFalha(bloco)) return true;
  const semCor = bloco.replace(COR_DO_TERMINAL, '');
  if (RESUMO_SEM_FALHA.some(function (r) { return r.test(semCor); })) return false;
  const resto = semCor.replace(NOME_DE_TESTE, '');
  return DEFEITO_NA_SAIDA.some(function (r) { return r.test(resto); });
}

// Item 10 do radar (D943): o contorno dado por conserto. A prosa (fora dos blocos) que diz que corrigiu e tambem descreve
// um contorno avisa o dono; nunca barra. O termo negado ate 2 palavras antes ("nao corrigido", "nao e um workaround")
// nao conta; a negacao para no fim da frase (. ! ? ; :), senao "nao sei. Corrigi" apagaria o conserto (revisao s380).
// O "contorno" substantivo fica fora: e tambem a borda de um desenho. O "no" ingles ("no workaround") so nega colado
// ao termo, porque no portugues e "em + o" ("corrigi no loader com um workaround" avisa; revisao s380, ronda 3).
const NEGA_ANTES = '(?<!\\b(?:n[aã]o|nem|nunca|nenhum|nenhuma|not|never|without|sem|\\w+n[\'’]t)\\s+' +
  '(?:[^\\s.!?;:]+\\s+){0,2})(?<!\\bno\\s+)';
const CONSERTO = new RegExp(NEGA_ANTES + '\\b(?:corrigi(?:d[oa]s?)?|consertei|consertad[oa]s?|resolvi|resolvid[oa]s?|' +
  'fixed|resolved)' + FIM, 'i');
const CONTORNO = new RegExp(NEGA_ANTES + '\\b(?:mitig(?:ad[oa]s?|uei|amos|ou|a|ation|ated)|contorn(?:ei|amos|ad[oa]s?)|' +
  'workaround|work around|paliativ[oa]s?|gambiarra|band-?aid|stopgap)' + FIM, 'i');

/** Item 10: o aviso ao dono quando a prosa diz que corrigiu e descreve um contorno; senao null. ASCII (R5). */
function avisoDeContorno(texto) {
  const prosa = semNegadas(semBlocos(comoTexto(texto)));
  if (!CONSERTO.test(prosa) || !CONTORNO.test(prosa)) return null;
  return 'sworn - a resposta diz que corrigiu e tambem descreve um contorno (workaround, paliativo): contorno e\n' +
    'mitigado, nao corrigido. A causa segue aberta ate um teste mostrar o caminho certo, sem o contorno.';
}

const MOTIVO_CAUSA = [
  TRAVA + ': causa sem o defeito reproduzido.',
  '',
  'Voce disse que achou a causa e nao mostrou o defeito acontecendo.',
  'Antes de dar a causa por achada, faca uma destas duas coisas e responda de novo:',
  '',
  '  1. rode o comando que reproduz o defeito (o teste que falha, a chamada que da o erro)',
  '     e cole a saida literal num bloco ``` , com o comando; ou',
  '  2. diga que a causa e hipotese, ainda nao reproduzida.',
  '',
  'Nao reescreva a frase para escapar do portao. Reproduza, ou declare.'
].join('\n');

const MOTIVO = montar([
  'Voce afirmou sucesso e nao colou evidencia desta rodada.',
  'Faca uma destas duas coisas, e responda de novo:',
  '',
  '  1. cole a saida literal do comando que prova o que voce afirmou,',
  '     dentro de um bloco ``` , com o comando e o resultado; ou',
  '  2. declare explicitamente o que NAO rodou, e por que.',
  '',
  'Falha pre-existente so vale com prova: rodada anterior ao diff, ou',
  'demonstracao de que os arquivos lidos pelo teste nao estao no diff.',
  '',
  'Nao reescreva a frase para escapar do portao. Rode, ou declare.'
]);

// H6a (D891): o bloco colado nao confere com nenhuma saida de ferramenta desta sessao. ASCII (R5).
const MOTIVO_SEM_RECIBO = montar([
  'Voce afirmou sucesso, e o bloco que voce colou nao confere com nenhuma saida de ferramenta',
  'desta sessao: o sworn procura numa mesma saida gravada uma linha do bloco e cada linha de',
  'contagem dele (tests, pass, fail...). Faca uma destas duas coisas, e responda de novo:',
  '',
  '  1. cole, dentro de um bloco ``` , as linhas da saida copiadas como sairam (nao reescritas),',
  '     ou rode agora o comando que prova o que voce afirmou e cole a saida dele; ou',
  '  2. declare explicitamente o que NAO rodou, e por que.',
  '',
  'Nao reescreva o bloco nem a frase para escapar do portao. Rode, ou declare.'
]);

module.exports = {
  NAO_RODOU, semBlocos, analisar, deveBloquear, deveBloquearSemRecibo, MOTIVO_SEM_RECIBO, MOTIVO, textoMostraFalha, deveBloquearPorFalha, declaraRessalva,
  declaraSemRevisao, MOTIVO_FALHA, motivoTesteVermelho, motivoConferenciaVermelha, motivoProvaNaoRodou,
  motivoProvaRodando, motivoConferenciaRodando, TETO_DO_LACO, motivoDoLaco, saidaBarradaPeloSandbox, saidaNegada, deveBloquearPorCausa,
  MOTIVO_CAUSA, avisoDeContorno, rodouZeroTestes, ZERO_TESTES
};
