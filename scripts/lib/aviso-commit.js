'use strict';
// R2 (D942, radar top 5): o aviso do commit. No que o commit vai levar, o que enfraquece a prova sem quebrar nada:
// o teste pulado ou isolado (.skip, .only), a supressao nova do analisador (eslint-disable, @ts-ignore, noqa...) e a
// assercao a menos nos arquivos de teste. So avisa, nunca nega: cada um tem uso legitimo, e quem decide e o modelo,
// que ve o aviso antes de fechar o turno. Le os diffs pelo mesmo caminho do segredo no commit (segredo-commit.js).
// #90: e o caractere invisivel nas linhas acrescentadas. Origem da ideia, em versao propria: affaan-m/ECC - procurar
// Unicode escondido (largura zero, direcao, Tags) no que entra no repositorio, antes que alguem o leia como ordem.
// #91, #95, #102, #110, #116: e as conferencias que olham alem do diff (aviso-commit-config.js, aviso-commit-falta.js).
const segredo = require('./segredo-commit.js');
const veredito = require('./veredito.js');
const commit = require('./commit.js');
const escopo = require('./escopo.js');
const entra = require('./aviso-commit-entra.js');
const config = require('./aviso-commit-config.js');
const falta = require('./aviso-commit-falta.js');
const { ESCONDIDOS, BANDEIRA } = require('./texto-de-fora.js');

const MAX_CITADOS = 6;
// os codigos citados de cada classe numa linha; o resto sai so contado
const MAX_CODIGOS = 3;

// #116: o conjunto e o das propriedades Unicode, como a leitura normalizada do texto-de-fora.js, e nao uma lista a mao;
// aqui, onde um so ja avisa, cada familia leva a condicao que cala o uso legitimo. Os numeros e a marca de fim de verso
// arabes (Cf) se veem na tela e ficam fora.
const IGNORAVEL = '\\p{Default_Ignorable_Code_Point}\\uFFF9-\\uFFFB';
const MARCA_RTL = '\\u200E\\u200F\\u061C';
const HANGUL_VAZIO = '\\u3164\\u115F\\u1160\\uFFA0';
const LETRA_RTL = /(?=\p{L})[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;
const LETRA_HANGUL = /[\uAC00-\uD7A3\u1100-\u115E\u1161-\u11FF\u3131-\u3163\uFFA1-\uFFDC]/;
const HIFEN_SUAVE = 0xAD;

// [classe, regex, a linha em que ela cala]
const INVISIVEIS = [
  ['largura zero', new RegExp('[' + ESCONDIDOS.larguraZero + ']', 'gu')],
  // ZWNJ e ZWJ sao parte do emoji composto e de escritas como a persa e as da India: so contam colados em letra, digito
  // ou _ ASCII dos dois lados (ad<ZWJ>min), onde nenhum uso legitimo os poe.
  // atalho: regra por vizinho ASCII.
  // limite: o juntor entre letras acentuadas, cirilicas ou ao lado de sinal passa calado.
  // trocar quando: um caso real esconder texto assim.
  ['largura zero', new RegExp('(?<=[A-Za-z0-9_])[' + ESCONDIDOS.juntores + ']+(?=[A-Za-z0-9_])', 'gu')],
  ['direcao', new RegExp('[' + ESCONDIDOS.direcao + ']', 'gu')],
  ['bloco Tag', new RegExp('[' + ESCONDIDOS.tags + ']', 'gu')],
  ['direcao', new RegExp('[' + MARCA_RTL + ']', 'gu'), LETRA_RTL],
  ['invisivel', new RegExp('[' + HANGUL_VAZIO + ']', 'gu'), LETRA_HANGUL],
  // o seletor de variacao so tem sentido depois do emoji ou do ideograma
  ['invisivel', /(?<=[A-Za-z_])[\uFE00-\uFE0F\u{E0100}-\u{E01EF}]+/gu],
  // os outros: colados entre letras ASCII, ou tres seguidos (o emoji composto nao passa de dois)
  ['invisivel', new RegExp('(?<=[A-Za-z0-9_])(?:(?![' + MARCA_RTL + HANGUL_VAZIO + '])[' + IGNORAVEL + '])+(?=[A-Za-z0-9_])', 'gu')],
  ['invisivel', new RegExp('(?:(?![' + MARCA_RTL + HANGUL_VAZIO + '])[' + IGNORAVEL + ']){3,}', 'gu')]
];
// quase nenhuma linha tem um destes: um teste so antes das leituras (o diff pode ter centenas de milhares)
const ALGUM = new RegExp('[' + IGNORAVEL + ']', 'u');
// A imagem, o pacote e a fonte nao tem texto a conferir: o binario com um destes nomes nao sai no aviso.
const BINARIO_ESPERADO = /\.(png|jpe?g|gif|webp|avif|bmp|ico|icns|tiff?|psd|pdf|zip|gz|tgz|7z|rar|jar|woff2?|ttf|otf|eot|mp3|mp4|m4a|mov|avi|webm|wav|ogg|exe|dll|so|dylib|class|wasm|xlsx?|docx?|pptx?)$/i;

/**
 * Os invisiveis da linha, por classe: "largura zero U+200B; direcao U+202E", ou null. O BOM no comeco da linha 1 e do
 * arquivo, nao esconde nada. O hifen suave da prosa separa silabas: so conta em `arquivo` de codigo. O caractere cru
 * nunca sai daqui. Linear no tamanho da linha.
 */
function invisiveis(t, num, arquivo) {
  if (!ALGUM.test(t)) return null;
  const linha = (num === 1 && t.charCodeAt(0) === 0xFEFF ? t.slice(1) : t).replace(BANDEIRA, '');
  const porClasse = new Map();
  const ditos = new Set(arquivo === undefined || entra.ehCodigo(arquivo) ? [] : [HIFEN_SUAVE]);
  for (const [classe, re, cala] of INVISIVEIS) {
    if (cala && cala.test(linha)) continue;
    for (const m of linha.matchAll(re)) {
      for (const ch of new Set(m[0])) {
        const n = ch.codePointAt(0);
        if (ditos.has(n)) continue;
        ditos.add(n);
        if (!porClasse.has(classe)) porClasse.set(classe, []);
        porClasse.get(classe).push('U+' + n.toString(16).toUpperCase().padStart(4, '0'));
      }
    }
  }
  if (!porClasse.size) return null;
  return Array.from(porClasse, function (par) {
    const codigos = par[1];
    return par[0] + ' ' + codigos.slice(0, MAX_CODIGOS).join(' ') +
      (codigos.length > MAX_CODIGOS ? ' e mais ' + (codigos.length - MAX_CODIGOS) : '');
  }).join('; ');
}

/** O que ficou sem conferir no levantamento, { arquivo, motivo }: o diff que o git nao deu (com semDiff: nenhuma busca
 *  passou por ele), o binario sem cara de binario (o git nao mostra as linhas dele) e o arquivo novo que nao se leu. */
function naoConferidos(leva) {
  const saida = [];
  const vistos = new Set();
  function por(arquivo, motivo, semDiff) {
    if (typeof arquivo !== 'string' || BINARIO_ESPERADO.test(arquivo) || vistos.has(arquivo)) return;
    vistos.add(arquivo);
    saida.push({ arquivo: arquivo, motivo: motivo, semDiff: semDiff === true });
  }
  (leva && Array.isArray(leva.diffs) ? leva.diffs : []).forEach(function (d) {
    if (typeof d !== 'string') return por('(diff do commit)', 'o git nao entregou o diff (prazo, tamanho ou erro)', true);
    for (const m of d.matchAll(/^Binary files [^\n]* and ("?b\/[^\n]*) differ\r?$/gm)) {
      por(segredo.caminhoDoCabecalho(m[1]), 'o git o trata como binario');
    }
  });
  (leva && Array.isArray(leva.naoLidos) ? leva.naoLidos : []).forEach(function (n) { if (n) por(n.arquivo, n.motivo); });
  return saida;
}

// O teste pulado ou isolado: so nas linhas de arquivo de teste (veredito.ehArquivoDeTeste). JS (node:test, mocha,
// jest, vitest), Python (pytest, unittest), Go, Rust, Java (JUnit).
const PULADO = [
  /\b(?:it|test|describe|context|suite|bench)\s*\.\s*(?:skip|only|todo)\b/,
  /(?<![.\w$])(?:xit|xdescribe|xtest|xcontext|fit|fdescribe)\s*\(/, // o .fit( do objeto nao e teste
  /\bt\s*\.\s*(?:skip|todo)\s*\(/,
  /@pytest\.mark\.(?:skip|skipif|xfail)\b|\bpytest\.skip\s*\(|@unittest\.skip/,
  /\bt\.Skip(?:Now|f)?\s*\(/,
  /#\[ignore\s*(?:\]|=)/,
  /@(?:Disabled|Ignore)\b/
];
// A opcao do node:test ({ skip: true }, { todo: 'motivo' }, { only: true }) so conta na mesma linha da chamada do
// teste: o dado de fixture ({ todo: 'comprar pao' }) nao pula nada. limite: a opcao escrita noutra linha nao avisa.
const OPCAO = /\b(?:skip|todo)\s*:\s*(?:true|['"`])|\bonly\s*:\s*true\b/;
// o `.test(` da RegExp e o `x.it(` do objeto nao sao a chamada do teste
const CHAMADA = /(?<![.\w$])(?:it|test|describe|context|suite)\s*\(/;

// A linha so de comentario (// /* * e o # que nao abre o atributo do Rust, `#[` ou `#![`) nao pula nem afirma: o
// comentario que cita o .skip ou o assert de antes nao muda a prova. limite: o comentario ou a string no meio da
// linha de codigo ainda conta (o texto nao e analisado como codigo).
function ehComentario(t) {
  return /^\s*(?:\/\/|\/\*|\*|#(?![[!]))/.test(t);
}

function ehPulado(t) {
  if (ehComentario(t)) return false;
  return bate(PULADO, t) || (OPCAO.test(t) && CHAMADA.test(t));
}

function ehAssercao(t) {
  return !ehComentario(t) && ASSERCAO.test(t);
}

// A supressao: a diretiva dentro de comentario (// /* # --), mais o atributo do Rust e a anotacao do Java. So fora
// dos arquivos de texto (commit.ehTexto): o .md que fala da diretiva nao a usa. O prefixo nao repete (`#`, nao `#+`):
// com a repeticao, a linha de 100 mil `#` ou `/` voltava atras em cada posicao (custo quadratico); sem ela, o `##` e
// o `///` ainda batem, a partir do ultimo caractere.
const SUPRESSAO = [
  /(?:\/\/|\/\*+|#|--)\s*(?:eslint-disable|@ts-(?:ignore|expect-error|nocheck)|noqa\b|type:\s*ignore|pylint:\s*disable|nolint\b|NOSONAR|istanbul\s+ignore|c8\s+ignore|rubocop:\s*disable|nosec\b|biome-ignore|deno-lint-ignore|shellcheck\s+disable)/,
  /#!?\[allow\(/,
  /@SuppressWarnings\b/
];

// A assercao, nos arquivos de teste: assert e kin (node, chai), o `assert x` do Python (so no comeco da linha: o
// `import assert from` e o comentario que diz "assert" nao contam), expect, os metodos do self (unittest), o t. do
// ava/tap, o require/assert do testify (Go), as macros do Rust e o .should do chai.
const ASSERCAO = /\bassert(?:\s*\.\s*\w+)?\s*\(|^\s*assert\s+[^\s=(:]|\bexpect\s*\(|\bself\s*\.\s*assert\w*\s*\(|\bt\s*\.\s*(?:is|not|deepEqual|equal|ok|true|false|throws|assert)\w*\s*\(|\b(?:require|assert)\s*\.\s*[A-Z]\w*\s*\(|\bassert(?:_eq|_ne)?!\s*\(|\.should\b/;

function bate(lista, t) {
  return lista.some(function (re) { return re.test(t); });
}

/**
 * Os achados no que o commit vai levar: { pulados, supressoes, assercoes, assercoesAMenos } (as duas primeiras,
 * [{ arquivo, linha }]; a terceira, [{ arquivo, menos }], e a quarta, o saldo do commit, so quando a soma dos
 * arquivos de teste da menos assercoes que antes). Le `leva` = segredo.oQueOCommitLeva(...): os diffs (as linhas
 * acrescentadas e as removidas) e os arquivos novos. O pulo ou a supressao que so mudou de lugar ou de recuo no mesmo
 * arquivo (a mesma linha, aparada, sai e entra) nao e novo. Com invisivel na linha acrescentada, tambem `invisiveis`
 * ([{ arquivo, linha, codigos }]); ali a linha que so mudou de lugar conta: o aparar tiraria o U+FEFF da comparacao.
 * limite: o arquivo de teste apagado inteiro fica fora (o diff le com --diff-filter=d), e a assercao que muda de
 * arquivo conta como movida so quando os dois lados entram no mesmo commit.
 */
function achar(leva) {
  const vistas = new Set();
  const acrescentadas = [];
  const removidas = new Map();
  const saldo = new Map();
  const escondidos = [];
  function linha(arquivo, num, t, removida) {
    if (typeof arquivo !== 'string' || typeof t !== 'string') return;
    // o mesmo diff lido duas vezes conta uma vez
    const k = (removida ? '-' : '+') + arquivo + ':' + num + ':' + t;
    if (vistas.has(k)) return;
    vistas.add(k);
    const codigos = removida ? null : invisiveis(t, num, arquivo);
    if (codigos) escondidos.push({ arquivo: arquivo, linha: num, codigos: codigos });
    const teste = veredito.ehArquivoDeTeste(arquivo);
    if (teste && ehAssercao(t)) saldo.set(arquivo, (saldo.get(arquivo) || 0) + (removida ? 1 : -1));
    const chave = arquivo + '\n' + t.trim();
    if (removida) removidas.set(chave, (removidas.get(chave) || 0) + 1);
    else acrescentadas.push({ arquivo: arquivo, linha: num, chave: chave, pulou: teste && ehPulado(t),
      suprimiu: !commit.ehTexto(arquivo) && bate(SUPRESSAO, t) });
  }
  (leva && Array.isArray(leva.diffs) ? leva.diffs : []).forEach(function (d) {
    segredo.linhasDoDiff(d, { removidas: true, combinado: true }).forEach(function (l) { linha(l.arquivo, l.linha, l.texto, l.removida === true); });
  });
  (leva && Array.isArray(leva.novos) ? leva.novos : []).forEach(function (novo) {
    if (!novo || typeof novo.texto !== 'string') return;
    novo.texto.split('\n').forEach(function (t, i) { linha(novo.arquivo, i + 1, t, false); });
  });
  const pulados = [];
  const supressoes = [];
  acrescentadas.forEach(function (l) {
    if (!l.pulou && !l.suprimiu) return;
    const sobra = removidas.get(l.chave) || 0;
    if (sobra > 0) { removidas.set(l.chave, sobra - 1); return; } // so mudou de lugar ou de recuo
    if (l.pulou) pulados.push({ arquivo: l.arquivo, linha: l.linha });
    if (l.suprimiu) supressoes.push({ arquivo: l.arquivo, linha: l.linha });
  });
  let total = 0;
  saldo.forEach(function (v) { total += v; });
  const assercoes = [];
  if (total > 0) saldo.forEach(function (v, arquivo) { if (v > 0) assercoes.push({ arquivo: arquivo, menos: v }); });
  const achados = { pulados: pulados, supressoes: supressoes, assercoes: assercoes, assercoesAMenos: total > 0 ? total : 0 };
  if (escondidos.length) achados.invisiveis = escondidos;
  return achados;
}

/** O texto do aviso (ASCII, D532), ou null sem achado. */
function texto(a) {
  const achados = a || {};
  const linhas = [];
  // o item torto (sem arquivo em texto, sem linha ou sem a conta) sai da lista sem apagar os bons
  function citar(lista, rotulo, fmt, campo, tipo) {
    const bons = (Array.isArray(lista) ? lista : []).filter(function (x) {
      return x && typeof x.arquivo === 'string' && typeof x[campo] === (tipo || 'number');
    });
    if (!bons.length) return;
    linhas.push(rotulo + ':');
    bons.slice(0, MAX_CITADOS).forEach(function (x) { linhas.push('  ' + fmt(x)); });
    if (bons.length > MAX_CITADOS) linhas.push('  (e mais ' + (bons.length - MAX_CITADOS) + ')');
  }
  function onde(x) { return escopo.asciiEmUmaLinha(x.arquivo) + ':' + x.linha; }
  citar(achados.pulados, 'Teste pulado ou isolado (.skip, .only, xit, skip: true)', onde, 'linha');
  citar(achados.supressoes, 'Supressao nova do analisador (eslint-disable, @ts-ignore, noqa...)', onde, 'linha');
  const saldoDoCommit = typeof achados.assercoesAMenos === 'number' && achados.assercoesAMenos > 0 ?
    '; ' + achados.assercoesAMenos + ' a menos no saldo do commit' : '';
  citar(achados.assercoes, 'Assercoes a menos nos testes (por arquivo, removidas menos acrescentadas' + saldoDoCommit + ')',
    function (x) { return escopo.asciiEmUmaLinha(x.arquivo) + ': ' + x.menos + ' a menos'; }, 'menos');
  citar(achados.config, 'Config do analisador que ja existia (conserte o codigo em vez de afrouxar a regra)', function (x) {
    return onde(x) + ': ' + (x.tipo === 'afrouxa' ? 'afrouxa ou desliga regra' : 'mudou; confira se nao afrouxa regra');
  }, 'linha');
  citar(achados.projeto, 'O projeto.json passa a afrouxar o sworn (so vale se o dono pediu)',
    function (x) { return escopo.asciiEmUmaLinha(x.arquivo) + ': ' + escopo.asciiEmUmaLinha(x.nomes); }, 'nomes', 'string');
  const daProva = linhas.length > 0;
  citar(achados.invisiveis, 'Caractere invisivel ou de direcao em linha acrescentada (esconde texto, ou faz o codigo parecer outro)',
    function (x) { return onde(x) + ' (' + escopo.ascii(x.codigos) + ')'; }, 'linha');
  citar(achados.workflows, 'Workflow do GitHub com risco', function (x) { return onde(x) + ': ' + escopo.ascii(x.oque); }, 'linha');
  citar(achados.aninhados, 'Repositorio aninhado sem .gitmodules: o clone recebe a pasta vazia (declare o submodulo ou tire a ' +
    'pasta do commit)', function (x) { return escopo.asciiEmUmaLinha(x.arquivo) + ': repositorio aninhado, o commit leva so o ponteiro dele'; },
    'arquivo', 'string');
  citar(achados.semGit, 'Import de arquivo que existe no disco e esta fora do git (quebra no clone; ponha o arquivo no git)',
    function (x) { return onde(x) + ': ' + escopo.asciiEmUmaLinha(x.alvo); }, 'linha');
  citar(achados.changelog, 'Codigo mudado sem entrada no registro de mudancas (acrescente a linha)', function (x) {
    return escopo.asciiEmUmaLinha(x.arquivo) + ': sem linha nova no ' + escopo.asciiEmUmaLinha(x.registro) + ' (' + x.juntos +
      ' dos ultimos ' + x.total + ' commits de codigo a trouxeram)' + (x.mais > 0 ? '; e mais ' + x.mais + ' de codigo' : '');
  }, 'registro', 'string');
  // o fecho que pede justificar ou desfazer so vale com achado
  const achou = linhas.length > 0;
  const fora = Array.isArray(achados.naoConferidos) ? achados.naoConferidos : [];
  function semDiff(x) { return !!x && x.semDiff === true; }
  function porque(x) { return escopo.asciiEmUmaLinha(x.arquivo) + ': ' + escopo.ascii(x.motivo); }
  citar(fora.filter(semDiff), 'Diff do commit que o git nao entregou: nada dele foi conferido (teste pulado, supressao, ' +
    'assercao, invisiveis; nao e zero achado, confira a mao)', porque, 'motivo', 'string');
  // o binario e o arquivo novo que nao se leu: nenhuma das buscas passou pelas linhas deles
  citar(fora.filter(function (x) { return !semDiff(x) && !(x && x.parte); }), 'Arquivo que nao deu para ler: nada dele foi conferido (teste ' +
    'pulado, supressao, assercao, invisiveis; nao e zero achado, confira a mao)', porque, 'motivo', 'string');
  citar(fora.filter(function (x) { return !!x && x.parte === true; }), 'Conferencia que nao terminou (nao e zero achado, confira a mao)',
    porque, 'motivo', 'string');
  if (!linhas.length) return null;
  return [
    'sworn - aviso do commit (o commit segue): ' + (daProva ? 'o que ele leva pode enfraquecer a prova.' : 'confira o que ele leva.'),
    ''
  ].concat(linhas, [
    '',
    achou ? 'Se foi de proposito, diga na resposta final por que cada achado fica; se nao, desfaca a mudanca num commit ' +
      'novo (sem reescrever este) antes do push.' : 'Nao ha achado a justificar: confira a mao o que ficou sem conferir, antes do push.',
    'So o dono desliga este aviso neste projeto: "avisoNoCommit": false em .claude/sworn/projeto.json.'
  ]).join('\n');
}

/** #116: o repositorio aninhado que entra como ponteiro sem o .gitmodules que diz de onde ele vem. */
function aninhados(ctx) {
  // o ponteiro ja no indice, e a pasta (com / no fim) que o git add do comando leva
  const todos = ctx.ponteiros.concat(Array.from(ctx.novos).filter(function (n) { return /\/$/.test(n); }));
  if (!todos.length) return {};
  const declarados = new Set(Array.from((ctx.depois('.gitmodules') || '').matchAll(/^\s*path\s*=\s*(\S[^\r\n]*)$/gm),
    function (m) { return m[1].trim(); }));
  return { aninhados: todos.filter(function (p) { return !declarados.has(p.replace(/\/$/, '')); })
    .map(function (p) { return { arquivo: p }; }) };
}

const CONFERENCIAS = [
  ['config do analisador', config.doAnalisador],
  ['projeto.json do sworn', config.doProjeto],
  ['workflow do GitHub', config.doWorkflow],
  ['import de arquivo fora do git', falta.doImport],
  ['registro de mudancas (CHANGELOG)', falta.doChangelog],
  ['repositorio aninhado', aninhados]
];

/** As conferencias que olham alem do diff, dentro dos `achados`. A que falha diz que falhou, e as outras seguem. */
function alemDoDiff(achados, comando, ferramenta, cwd, leva) {
  let ctx = null;
  function falhou(nome) { achados.naoConferidos.push({ arquivo: nome, motivo: 'a conferencia falhou ou passou do prazo', parte: true }); }
  try { ctx = entra.contexto(comando, ferramenta, cwd, leva); } catch (e) { return falhou(CONFERENCIAS.map(function (c) { return c[0]; }).join(', ')); } // fail-open: diz que nao conferiu
  if (!ctx) return;
  // o segredo-commit.js le todo arquivo novo do disco: a pasta que o add nao leva nao entra neste commit
  achados.naoConferidos = achados.naoConferidos.filter(function (x) { return !/\/$/.test(x.arquivo) || ctx.pega(x.arquivo, true); });
  CONFERENCIAS.forEach(function (c) {
    try {
      const r = c[1](ctx);
      const mais = r.naoConferidos || [];
      delete r.naoConferidos;
      Object.assign(achados, r);
      achados.naoConferidos = achados.naoConferidos.concat(mais);
    } catch (e) { falhou(c[0]); } // fail-open: diz que nao conferiu
  });
  // a pasta que a conferencia dos aninhados ja olhou nao sai tambem como arquivo nao lido
  if (achados.aninhados) achados.naoConferidos = achados.naoConferidos.filter(function (x) { return !/\/$/.test(x.arquivo); });
}

/** O aviso do commit do `comando`, ou null (sem achado ou fora de repositorio). O levantamento que lanca nao para o
 *  commit: o aviso diz que nada foi conferido. `levar`, se vier, e o segredo.levantamentoUnico do gancho, dividido com
 *  o segredo. */
function aviso(comando, ferramenta, cwd, levar) {
  let leva;
  try {
    leva = levar ? levar() : segredo.oQueOCommitLeva(comando, ferramenta, cwd);
    if (!leva) return null;
    const achados = achar(leva);
    achados.naoConferidos = naoConferidos(leva);
    alemDoDiff(achados, comando, ferramenta, cwd, leva);
    return texto(achados);
  } catch (e) { // fail-open: o aviso que nao se levanta nao para o commit, mas diz que nao olhou
    return texto({ naoConferidos: [{ arquivo: '(commit)', motivo: 'o levantamento falhou', semDiff: true }] });
  }
}

module.exports = { aviso, achar, texto, ehPulado, ehAssercao, PULADO, SUPRESSAO, ASSERCAO };
