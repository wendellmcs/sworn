'use strict';

/**
 * Plano 090 Tarefa 5: /sworn:shortcuts, a lista do que foi simplificado de proposito. Logica pura: quem le o disco e
 * pergunta ao git e o scripts/atalhos.js. Formato do comentario (D554), em rotulos para que uma virgula na frase nao
 * quebre a leitura:
 *   <prefixo de comentario> <marca>: <o que>. limite: <ate onde vale>. trocar quando: <gatilho>.
 */
const MARCA_PADRAO = 'atalho';
// Quem ja usa o ponytail (ou a grafia inglesa dele) nao precisa reescrever os comentarios.
const MARCAS_ACEITAS = ['ponytail', 'shortcut'];
const PALAVRA = /^[A-Za-z][A-Za-z0-9_-]*$/;
// A6-14: o /** antes do /*, para o '*' do JSDoc nao ficar na frente da marca
const PREFIXOS = ['<!--', '//', '/**', '/*', '--', '#'];
const ASPAS = ['"', "'", '`'];
// Os dois rotulos da nota depois do "o que"; a fonte unica do nome deles.
const ROTULO = { limite: 'limite', gatilho: 'trocar quando' };
const ROTULO_NO_INICIO = new RegExp('^(' + ROTULO.limite + '|' + ROTULO.gatilho + '):', 'i');
const FRASE_FECHADA = /[.!?]$/;
const FIM_DE_BLOCO = /(\*\/|-->)\s*$/;

function ehMarca(v) { return typeof v === 'string' && PALAVRA.test(v); }

/** As marcas que contam: a do projeto (`marcaDeAtalho`, ou `atalho`) e as duas aceitas, sem repetir. */
function marcas(projeto) {
  const propria = projeto && ehMarca(projeto.marcaDeAtalho) ? projeto.marcaDeAtalho : MARCA_PADRAO;
  return [propria].concat(MARCAS_ACEITAS.filter(function (m) { return m !== propria; }));
}

const LETRA = /\p{L}/u;

// A6-54: o apostrofo de "it's", "don't" e "users'" (duas letras logo antes) nao abre string; o f'x' do Python abre,
// porque antes do f nao vem letra.
// atalho: apostrofo pela vizinhanca de letras. limite: o rb'x' do Python (duas letras antes) passa por apostrofo. trocar quando: um atalho de dentro de string assim aparecer no painel.
function apostrofo(linha, i) {
  return linha[i] === "'" && LETRA.test(linha[i - 2] || '') && LETRA.test(linha[i - 1] || '');
}

// Onde fecha a string que abre na aspa da posicao `i`, ou -1: so a mesma aspa fecha, e a barra invertida pula o
// caractere seguinte. O apostrofo entre letras (don't, it's) nao fecha: e palavra, dentro ou fora da string.
function fechoDaString(linha, i) {
  for (let j = i + 1; j < linha.length; j++) {
    if (linha[j] === '\\') j++;
    else if (linha[j] === linha[i] && !entreLetras(linha, j)) return j;
  }
  return -1;
}

function entreLetras(linha, j) {
  return linha[j] === "'" && LETRA.test(linha[j - 1] || '') && LETRA.test(linha[j + 1] || '');
}

/**
 * O comentario que comeca na linha (no inicio ou depois de espaco), ou null. Devolve o texto depois do prefixo.
 * A6-54: le a linha uma vez, da esquerda. A string (fixture de teste, texto de ajuda) se pula inteira, com o prefixo
 * que tiver dentro, e a busca segue depois dela. A aspa que nao fecha mais na linha (o "I'm" de um texto) e texto
 * comum; o tipo dela fica marcado, porque nenhuma aspa igual depois dela fecha.
 */
function comentario(linha) {
  const c = comecos(linha);
  return c.length ? linha.slice(c[0]) : null;
}

/**
 * A6-14: cada comeco de comentario da linha, da esquerda, como { resto, antes }: a marca que nao vem logo depois do
 * primeiro prefixo (o `--` de `x -- y  # atalho:`) ainda e achada no seguinte. Devolve o indice onde o texto de cada
 * comentario comeca (logo depois do prefixo): a linha longa com muito prefixo nao e fatiada a cada um.
 */
function comecos(linha) {
  const achados = [];
  const semFecho = {};
  for (let i = 0; i < linha.length; i++) {
    const c = linha[i];
    if (ASPAS.includes(c) && !semFecho[c] && !apostrofo(linha, i)) {
      const fim = fechoDaString(linha, i);
      if (fim === -1) semFecho[c] = true;
      else i = fim;
      continue;
    }
    const colado = i > 0 && linha[i - 1] !== ' ' && linha[i - 1] !== '\t';
    // D1040: o bloco aberto logo depois de chave (JSX) ou de parentese (chamada) e comentario; qualquer outro prefixo
    // colado segue fora: e o do glob (`pasta/*`, `x=/*`) e o do endereco (`http://`)
    if (colado && !((linha[i - 1] === '{' || linha[i - 1] === '(') && linha.startsWith('/*', i))) continue;
    const prefixo = PREFIXOS.find(function (p) { return linha.startsWith(p, i); });
    if (prefixo) {
      achados.push(i + prefixo.length);
      i += prefixo.length - 1;
    }
  }
  return achados;
}

/**
 * Se um `//` antes do comeco `k` engole o resto da linha. O `//` dentro de um `/* x *\/` ou `<!-- x -->` que fecha
 * depois dele nao conta; num `/*` ou `<!--` que nao fecha na linha, o resto ja e bloco e nenhum `//` depois conta.
 */
function barrasAbertas(crua, todos, k) {
  let fechadoAte = -1;
  for (let j = 0; j < k; j++) {
    const p = todos[j];
    if (p < fechadoAte) continue;
    if (crua.slice(p - 2, p) === '//') return true;
    const fecho = /\/\*\*?$/.test(crua.slice(0, p)) ? '*/' : (crua.slice(p - 4, p) === '<!--' ? '-->' : null);
    if (!fecho) continue;
    const f = crua.indexOf(fecho, p);
    if (f === -1) return false;
    fechadoAte = f + fecho.length;
  }
  return false;
}

function limpo(t) {
  const s = t.trim();
  return s === '' ? null : s;
}

function semFecho(t) { return t.replace(/\s*(\*\/|-->)\s*$/, ''); }

// A marca diferencia caixa: "Atalho:" com maiuscula e palavra comum num comentario, nao a convencao.
function reMarca(listaDeMarcas) { return new RegExp('^\\s*(?:' + listaDeMarcas.join('|') + '):(.*)$'); }

/** Onde o rotulo `nome` aparece em `texto` (palavra inteira, sem diferenciar caixa), ou null. */
function rotuloEm(texto, nome) { return new RegExp('\\b' + nome + ':', 'i').exec(texto); }

/**
 * A linha com a marca num comentario, lida uma vez so, ou null. `corpo`: o texto depois da marca. `nota`: o comentario
 * inteiro, aparado e sem fecho. `emBloco`: o comentario abriu `/*` ou `<!--`. `fecho`: o fecho do bloco que abriu
 * (`*\/` ou `-->`), ou null fora de bloco. `fechou`: o bloco fechou na linha (D1040: no primeiro `fecho` depois da
 * marca, no meio dela ou no fim), ou a linha termina em `*\/` ou `-->`. `depois`: onde a linha segue depois desse
 * fecho, ou -1 se o comentario vai ate o fim dela. Com `desde`, so olha os comentarios que comecam dali em diante.
 */
function linhaDaMarca(linha, listaDeMarcas, desde) {
  const crua = String(linha);
  const naFrente = new RegExp('\\s*(?:' + listaDeMarcas.join('|') + '):', 'y');
  const todos = comecos(crua);
  // o comeco que vem depois de um `//` esta dentro dele; os outros (`#` de titulo, `--` de variavel CSS, `/* x */`
  // ja fechado) nao engolem o resto da linha
  const depoisDeBarras = function (k) { return barrasAbertas(crua, todos, k); };
  for (let k = 0; k < todos.length; k++) {
    const c = todos[k];
    if (c < (desde || 0)) continue;
    naFrente.lastIndex = c;
    if (!naFrente.test(crua)) continue;
    // D690: o que vem antes do texto do comentario termina no prefixo que abre bloco (o /** tambem); o /* de
    // `// ver /* atalho:` esta dentro do //, e a linha de baixo e codigo
    const emBloco = !depoisDeBarras(k) && /(\/\*\*?|<!--)$/.test(crua.slice(0, c));
    const fecho = !emBloco ? null : (crua.startsWith('<!--', c - 4) ? '-->' : '*/');
    // D1040: o primeiro fecho do tipo que abriu fecha o comentario; o que vem depois dele e codigo, nao texto do atalho
    const f = emBloco ? crua.indexOf(fecho, c) : -1;
    const texto = f === -1 ? semFecho(crua.slice(c)) : crua.slice(c, f);
    const m = reMarca(listaDeMarcas).exec(texto);
    if (!m) continue;
    return {
      corpo: m[1],
      nota: texto.trim(),
      emBloco: emBloco,
      fecho: fecho,
      fechou: f !== -1 || FIM_DE_BLOCO.test(crua),
      depois: f === -1 ? -1 : f + fecho.length
    };
  }
  return null;
}

// D1039: a linha de dentro de um comentario de bloco, a que abre com o asterisco (` * texto`). O grupo e o texto dela.
const ASTERISCO = /^\s*\*(.*)$/;

/**
 * D1039: se a linha termina com um `/*` (ou `/**`) aberto, que nao fecha nela. O `//` antes dele engole o resto da
 * linha, e o que esta dentro de um `/* x *\/` ja fechado nao conta. Le a linha uma vez.
 */
function deixaBlocoAberto(crua) {
  if (crua.indexOf('/*') === -1) return false;
  let fechadoAte = -1;
  for (const c of comecos(crua)) {
    if (c < fechadoAte) continue;
    if (crua.startsWith('//', c - 2)) return false;
    const abre = crua.startsWith('/**', c - 3) ? c - 3 : (crua.startsWith('/*', c - 2) ? c - 2 : -1);
    if (abre === -1) continue; // #, -- e <!-- nao abrem este bloco
    const f = crua.indexOf('*/', abre + 2); // de abre + 2: o `/**\/` vazio fecha nele mesmo
    if (f === -1) return true;
    fechadoAte = f + 2;
  }
  return false;
}

/**
 * D1039: se a linha de baixo ainda esta dentro do bloco: esta linha abriu um, ou segue a cadeia dele (abre com
 * asterisco e nao traz o fecho).
 * atalho: dentro do bloco, so conta a cadeia de linhas que abrem com asterisco, e so o bloco que abre no inicio da linha, depois de espaco ou colado numa chave ou num parentese que abre (D1040: o JSX e a chamada). limite: bloco escrito sem asterisco em cada linha, linha vazia no meio dele, bloco aberto colado em qualquer outro caractere (o parentese que fecha, o sinal de igual, uma letra: sao os do glob) e comentario HTML de varias linhas com a marca numa linha do meio ficam fora da lista. trocar quando: um atalho escrito assim faltar no painel.
 */
function segueNoBloco(crua, noBloco) {
  return deixaBlocoAberto(crua) || (noBloco && ASTERISCO.test(crua) && crua.indexOf('*/') === -1);
}

/**
 * D1039: a marca numa linha de dentro de um bloco aberto (` * atalho: ...`), no formato do `linhaDaMarca`, ou null.
 * A linha inteira e comentario: a marca vem logo depois do asterisco.
 */
function marcaNoBloco(crua, listaDeMarcas) {
  const a = ASTERISCO.exec(crua);
  if (!a) return null;
  // o primeiro fecho da linha fecha o bloco: o que vem depois dele e codigo, nao texto do atalho
  const f = a[1].indexOf('*/');
  const texto = f === -1 ? a[1] : a[1].slice(0, f);
  const m = reMarca(listaDeMarcas).exec(texto);
  if (!m) return null;
  const depois = f === -1 ? -1 : crua.length - a[1].length + f + 2;
  return { corpo: m[1], nota: texto.trim(), emBloco: true, fecho: '*/', fechou: f !== -1, depois: depois };
}

/** { oque, limite, gatilho } do texto depois da marca. Rotulo que falta vem null. */
function rotulos(corpo) {
  const lidos = { limite: null, gatilho: null };
  // D690: o rotulo que aparece por ultimo sai primeiro, para que nenhum leve o texto do outro, em qualquer ordem
  const presentes = Object.keys(ROTULO)
    .map(function (campo) { return { campo: campo, achado: rotuloEm(corpo, ROTULO[campo]) }; })
    .filter(function (r) { return r.achado; })
    .sort(function (a, b) { return b.achado.index - a.achado.index; });
  for (const r of presentes) {
    lidos[r.campo] = limpo(corpo.slice(r.achado.index + r.achado[0].length));
    corpo = corpo.slice(0, r.achado.index);
  }
  return { oque: limpo(corpo) || '', limite: lidos.limite, gatilho: lidos.gatilho };
}

/**
 * O texto da linha que e so comentario (aparado, sem `*\/` ou `-->` no fim), ou null se ela comeca com codigo. Com
 * `emBloco` (o comentario de cima abriu `/*` ou `<!--` sem fechar), a linha inteira e comentario, com ou sem ` * ` na
 * frente, e so a que abre com o fecho volta null.
 */
function soComentario(crua, emBloco) {
  const inicio = crua.trimStart();
  if (emBloco) return /^(\*\/|-->)/.test(inicio) ? null : semFecho(inicio.replace(/^\*\s?/, '')).trim();
  if (!PREFIXOS.some(function (p) { return inicio.startsWith(p); })) return null;
  return semFecho(comentario(crua) || '').trim();
}

/**
 * D687/D689: as linhas logo abaixo da `marca` (a de `linhaDaMarca`, na linha `i`) que abrem com rotulo ainda nao usado
 * (`limite:`, `trocar quando:`), em `aceitas`, e a `nota` com elas no fim. So conta a linha que e so comentario (a que
 * e codigo com comentario no fim nao conta; dentro de bloco `/*` ou `<!--` aberto, toda linha ate o fecho), nao vazia
 * e sem marca, depois de linha em que o comentario nao fechou (D1040: dentro de bloco, o primeiro fecho do tipo que
 * abriu, em qualquer ponto da linha; fora dele, o `*\/` ou `-->` no fim dela); rotulo repetido abre outra nota.
 * A linha sem rotulo nao entra: nenhuma regra de texto separa a quebra da frase de cima de um comentario alheio
 * (D689). `paraEmSemRotulo` diz que a leitura parou numa linha dessas.
 */
function continuacao(linhas, i, marca, listaDeMarcas) {
  const outraMarca = reMarca(listaDeMarcas);
  const aceitas = [];
  let nota = marca.nota;
  let fechou = marca.fechou;
  let paraEmSemRotulo = false;
  for (let j = i + 1; j < linhas.length && !fechou; j++) {
    const crua = linhas[j];
    // D1040: dentro do bloco, o primeiro fecho do tipo que abriu fecha o comentario; o que vem depois dele e codigo
    const f = marca.emBloco ? crua.indexOf(marca.fecho) : -1;
    const texto = soComentario(f === -1 ? crua : crua.slice(0, f), marca.emBloco);
    if (!texto || outraMarca.test(texto)) break; // codigo, comentario vazio ou outra marca
    const rotulo = ROTULO_NO_INICIO.exec(texto);
    if (!rotulo) { paraEmSemRotulo = true; break; }
    if (rotuloEm(nota, rotulo[1])) break; // rotulo repetido abre outra nota
    aceitas.push(texto);
    nota += ' ' + texto;
    fechou = f !== -1 || FIM_DE_BLOCO.test(crua);
  }
  return { aceitas: aceitas, nota: nota, paraEmSemRotulo: paraEmSemRotulo };
}

/**
 * { achados, lidos }: os atalhos dos `arquivos`, na ordem em que vieram, e quantos arquivos de texto se leram.
 * `ler(arquivo)` devolve o texto ou null (nao leu, grande demais); texto com byte 0 e binario e fica fora, sem contar.
 */
function varrerContando(arquivos, ler, listaDeMarcas) {
  const achados = [];
  let lidos = 0;
  for (const arquivo of arquivos) {
    const texto = ler(arquivo);
    if (typeof texto !== 'string' || texto.indexOf('\u0000') !== -1) continue;
    lidos++;
    // A6 (s220, R1 :148): CR puro tambem quebra linha (antes o arquivo inteiro virava uma).
    const linhas = texto.split(/\r\n|\r|\n/);
    // D1039: a linha de cima deixou um `/*` aberto; a marca numa linha do meio do bloco nao traz prefixo na frente
    let noBloco = false;
    for (let i = 0; i < linhas.length; i++) {
      let marca = (noBloco && marcaNoBloco(linhas[i], listaDeMarcas)) || linhaDaMarca(linhas[i], listaDeMarcas);
      noBloco = segueNoBloco(linhas[i], noBloco);
      // D1040: o bloco fechou no meio da linha e outro comentario com marca vem depois dele: cada um e um atalho, e so
      // o ultimo le as linhas de baixo
      while (marca && marca.depois !== -1) {
        const outra = linhaDaMarca(linhas[i], listaDeMarcas, marca.depois);
        if (!outra) break;
        const so = rotulos(marca.corpo);
        achados.push({ arquivo: arquivo, linha: i + 1, oque: so.oque, limite: so.limite, gatilho: so.gatilho });
        marca = outra;
      }
      if (!marca) continue;
      const c = continuacao(linhas, i, marca, listaDeMarcas);
      const a = rotulos([marca.corpo].concat(c.aceitas).join(' '));
      const achado = { arquivo: arquivo, linha: i + 1, oque: a.oque, limite: a.limite, gatilho: a.gatilho };
      // D689: a nota acabou sem . ! ? e logo abaixo vem comentario sem rotulo, que pode ser o resto da frase
      if (c.paraEmSemRotulo && !FRASE_FECHADA.test(c.nota)) achado.talvezCortado = true;
      achados.push(achado);
    }
  }
  return { achados: achados, lidos: lidos };
}

/** So os achados do `varrerContando` (o portao de commit le um arquivo por vez e nao precisa da conta). */
function varrer(arquivos, ler, listaDeMarcas) { return varrerContando(arquivos, ler, listaDeMarcas).achados; }

function plural(n, um, varios) { return n + ' ' + (n === 1 ? um : varios); }

function listaFalada(lista) {
  return lista.length === 1 ? lista[0] : lista.slice(0, -1).join(', ') + ' ou ' + lista[lista.length - 1];
}

/** O painel do mock (D554): agrupado por arquivo em ordem alfabetica, `:linha` alinhado, resumo e conselho. */
function painel(achados, totalDeArquivos, listaDeMarcas) {
  if (achados.length === 0) {
    return ['Nenhum atalho registrado.', '',
      'Procurei comentários com ' + listaFalada(listaDeMarcas.map(function (m) { return m + ':'; })) + ' em ' +
      plural(totalDeArquivos, 'arquivo', 'arquivos') + ' de texto, dos rastreados pelo git e dos novos que ele não ' +
      'ignora (binário, link e arquivo acima de 1 MB ficam fora).'
    ].join('\n');
  }
  const ordem = achados.slice().sort(function (a, b) {
    return a.arquivo < b.arquivo ? -1 : a.arquivo > b.arquivo ? 1 : a.linha - b.linha;
  });
  const largura = Math.max(4, ...ordem.map(function (a) { return String(a.linha).length + 1; }));
  const recuo = ' '.repeat(2 + largura + 1);
  const linhas = ['Atalhos registrados (marca: ' + listaDeMarcas.join(', ') + ')', ''];
  let atual = null;
  let semGatilho = 0;
  let semPonto = 0;
  for (const a of ordem) {
    if (a.arquivo !== atual) { linhas.push(a.arquivo); atual = a.arquivo; }
    linhas.push('  ' + (':' + a.linha).padEnd(largura) + ' ' + a.oque);
    if (a.limite) linhas.push(recuo + ROTULO.limite + ': ' + a.limite);
    if (a.gatilho) linhas.push(recuo + ROTULO.gatilho + ': ' + a.gatilho);
    else { linhas.push(recuo + 'sem "' + ROTULO.gatilho + '"'); semGatilho++; }
    if (a.talvezCortado) { linhas.push(recuo + 'sem ponto final: a linha de baixo ficou de fora'); semPonto++; }
  }
  const arquivos = new Set(ordem.map(function (a) { return a.arquivo; })).size;
  linhas.push('', plural(ordem.length, 'atalho', 'atalhos') + ' em ' + plural(arquivos, 'arquivo', 'arquivos') + '; ' +
    (semGatilho === 0 ? 'todos com "' + ROTULO.gatilho + '".' : semGatilho + ' sem "' + ROTULO.gatilho + '".'));
  if (semGatilho > 0) {
    // A6-93 (pedido 12): o campo pelo nome que o dono escreve, como a auditoria da abertura. A6-115: o efeito em
    // palavras comuns, sem o jargao "divida".
    linhas.push('Sem "' + ROTULO.gatilho + '", ninguém lembra de trocar o atalho: escreva "' + ROTULO.gatilho +
      ': ..." no comentário.');
  }
  if (semPonto > 0) {
    linhas.push('Sem ponto final: só entra a linha de baixo que começa com "' + ROTULO.limite + ':" ou "' +
      ROTULO.gatilho + ':". Termine a frase na mesma linha ou comece a de baixo com o rótulo.');
  }
  return linhas.join('\n');
}

const MAIOR_ARQUIVO = 1024 * 1024; // texto acima disso nao e codigo escrito a mao: nao abre
// 60 s em todo git da varredura (o rev-parse inclusive): com a maquina carregada, 5 s e 15 s estouravam e o repositorio
// de dentro saia da contagem (medido na suite inteira da s129).
const OPCOES_GIT = { maxBuffer: 64 * 1024 * 1024, timeout: 60000 };

/**
 * O texto de `abs`, ou null (nao e arquivo, passa de 1 MB, apagado sem commit, submodulo, link simbolico). A6-56: o
 * link nao se segue: o git guarda so o caminho dele, o alvo dentro do repositorio ja entra pelo proprio nome, e o de
 * fora nao e do repositorio.
 */
function lerArquivo(abs) {
  const fs = require('node:fs');
  try {
    const st = fs.lstatSync(abs);
    if (!st.isFile() || st.size > MAIOR_ARQUIVO) return null;
    return fs.readFileSync(abs, 'utf8');
  } catch (e) {
    return null;
  }
}

/**
 * Os atalhos do repositorio git de `cwd`: os arquivos que o git rastreia e os novos que ele nao ignora (fora `.git`,
 * `node_modules` e o .gitignore), caminhos relativos a raiz do repositorio. Devolve { achados, total, marcas, raiz }, ou
 * { erro } fora de repositorio ou com o git mudo (`foraDeRepositorio: true` quando nem o rev-parse respondeu). So le.
 */
function doRepositorio(cwd, projeto) {
  const git = require('./git.js');
  const path = require('node:path');
  const topo = git.correr(cwd, ['rev-parse', '--show-toplevel'], OPCOES_GIT);
  if (topo === null) {
    return { erro: 'Esta pasta não é repositório git, ou o git não respondeu: não sei quais arquivos varrer. Rode de ' +
      'dentro da pasta do repositório; se já estiver nela, confira se o git está instalado.', foraDeRepositorio: true };
  }
  const raiz = topo.trim();
  // -z: sem ele o git cita entre aspas o nome com acento.
  const rastreados = git.correr(raiz, ['ls-files', '-z'], OPCOES_GIT);
  const novos = git.correr(raiz, ['ls-files', '--others', '--exclude-standard', '-z'], OPCOES_GIT);
  if (rastreados === null || novos === null) {
    return { erro: 'O git não respondeu à lista de arquivos (falhou ou passou de 60 s): nada foi varrido. Rode de novo; se repetir, ' +
      'confira se `git ls-files` responde nesta pasta.' };
  }
  const arquivos = Array.from(new Set((rastreados + novos).split('\0').filter(function (a) { return a !== ''; })));
  const lista = marcas(projeto);
  // A6-53: o total e o de arquivos de texto que se leram, nao o da lista do git (binario, link e o que nao abriu ficam fora)
  const v = varrerContando(arquivos, function (rel) { return lerArquivo(path.join(raiz, rel)); }, lista);
  return {
    achados: v.achados,
    total: v.lidos,
    marcas: lista,
    raiz: raiz
  };
}

/**
 * Plano 092 (D576): os atalhos da pasta aberta e dos repositorios logo abaixo dela (um nivel), com o caminho a partir da
 * pasta. Num workspace cuja raiz guarda os projetos em repositorios proprios, so a raiz nao acharia nada. Devolve
 * { achados, total, marcas, falhas } (falhas = as pastas que o git nao leu; a propria pasta fora de git nao e falha), ou
 * o { erro } do primeiro quando nenhum repositorio respondeu e nada falhou. So le.
 */
function daPastaEDeDentro(cwd, projeto) {
  const fs = require('node:fs');
  const path = require('node:path');
  const glob = require('./glob.js');
  // o git devolve o caminho longo; o %TEMP% do Windows pode vir no nome curto (8.3): compara pelo caminho real
  const real = function (p) { try { return fs.realpathSync.native(p); } catch (e) { return path.resolve(p); } };
  const pastas = [cwd];
  try {
    for (const e of fs.readdirSync(cwd, { withFileTypes: true })) {
      if (e.isDirectory() && e.name !== '.git' && e.name !== 'node_modules' && fs.existsSync(path.join(cwd, e.name, '.git'))) {
        pastas.push(path.join(cwd, e.name));
      }
    }
  } catch (e) { /* pasta ilegivel: so a propria */ }
  const base = real(cwd);
  const vistos = new Set();
  const achados = [];
  let total = 0;
  let primeiroErro = null;
  const falhas = [];
  for (const p of pastas) {
    const r = doRepositorio(p, projeto);
    if (r.erro) {
      if (!primeiroErro) primeiroErro = r;
      // revisao 092: o erro de um repositorio nao some calado quando outro responde
      if (!(p === cwd && r.foraDeRepositorio)) falhas.push(p === cwd ? '.' : glob.normalizar(path.relative(cwd, p)));
      continue;
    }
    const raiz = real(r.raiz);
    if (vistos.has(raiz.toLowerCase())) continue;
    vistos.add(raiz.toLowerCase());
    const rel = glob.normalizar(path.relative(base, raiz));
    // repositorio de dentro: o caminho ganha a pasta dele; o da propria pasta (ou acima dela) fica como o git devolve
    const prefixo = rel && !rel.startsWith('..') ? rel + '/' : '';
    for (const a of r.achados) achados.push(Object.assign({}, a, { arquivo: prefixo + a.arquivo }));
    total += r.total;
  }
  if (!vistos.size && !falhas.length) return primeiroErro;
  return { achados: achados, total: total, marcas: marcas(projeto), falhas: falhas };
}

module.exports = {
  ehMarca, marcas, varrer, painel, lerArquivo, doRepositorio, daPastaEDeDentro
};
