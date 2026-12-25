'use strict';
// D1024 (etapa 4): a configuracao sozinha, na primeira edicao do agente principal (marcar-trabalho.js). O repositorio sem
// projeto.json ganha um, com o lado rigoroso em cada duvida e `inferido` dizendo o que ninguem respondeu; o ja configurado
// com a marcha aaa vazia ganha os padroes que existem no disco. So na edicao: repositorio apenas lido nao ganha arquivo.
// A provaDePronto inferida nao roda por causa disto: quem a roda e o agente, pela permissao de sempre.
const { execFileSync } = require('node:child_process');
require('./busca-do-programa.js').protegerBusca(); // #25 (D964): o programa vem do PATH, nunca da pasta atual
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const automatico = require('./automatico.js');
const caminho = require('./caminho.js');
const config = require('./config.js');
const escopoLib = require('./escopo.js');
const glob = require('./glob.js');
const ordens = require('./ordens.js');
const projetoLib = require('./projeto.js');
const varredura = require('./varredura.js');
const { ehObjeto, semBom } = require('./texto.js');

const PROJETO = '.claude/sworn/projeto.json';
const REGRAS = '.claude/sworn/regras.md';
const EDICOES = ['write', 'edit', 'notebookedit'];
// os padroes que o /sworn:init recomenda para cada marcha
const AAA = ['**/auth/**', '**/auth.*', '**/security/**', '**/security.*', '**/*.gs', '**/manifest.json'];
const RAPIDA = ['**/*.md', 'docs/**', 'LICENSE', '.gitignore'];
// So as instrucoes para agentes, que o harness ja segue: o README de um clone nao passa a mandar.
const FONTE_QUE_MANDA = /^(CLAUDE|AGENTS|GEMINI)\.md$/;
const INFERIDO = ['provaDePronto', 'fontesCanonicas', 'modeloDeAmeaca', 'quemDecide', 'marchas'];
// a varredura vem depois da marca de tentativa, e o agir() gasta a segunda
const TETO = 2;

/** A pasta com o .git de verdade, a partir de `cwd` para cima; null sem ela ou na arvore de trabalho (.git arquivo). */
function raizDoGit(cwd) {
  for (let atual = path.resolve(cwd); ; atual = path.dirname(atual)) {
    const s = fs.statSync(path.join(atual, '.git'), { throwIfNoEntry: false });
    if (s) return s.isDirectory() ? atual : null;
    if (path.dirname(atual) === atual) return null;
  }
}

/** `raiz` e a pasta pessoal ou uma acima dela? */
function contemACasa(raiz, casa) {
  const rel = path.relative(raiz, casa);
  return !caminho.saiDoProjeto(rel) && !path.isAbsolute(rel);
}

/** Os padroes aaa que casam com algum arquivo; com a lista cortada, todos: o que nao se viu conta como sensivel. */
function padroesAaa(lista) {
  if (lista.incompleta) return AAA;
  return AAA.filter(function (p) { return lista.arquivos.some(function (f) { return glob.casa(p, f); }); });
}

function novo(raiz, sessao) {
  if (!automatico.ligada({}, 'init')) return '';
  if (!automatico.tentar(sessao, 'init', 1)) return '';
  const lista = varredura.listar(raiz);
  const visto = varredura.inferir(lista.arquivos, raiz, lista);
  const p = Object.assign(projetoLib.montar(visto, {
    modeloDeAmeaca: 'publico', quemDecide: 'o dono do projeto', marchaPadrao: 'padrao',
    fontesCanonicas: visto.candidatosCanonicos.filter(function (f) { return FONTE_QUE_MANDA.test(f); }),
    marchas: { aaa: padroesAaa(lista), padrao: [], rapida: RAPIDA }
  }), { inferido: INFERIDO });
  const v = projetoLib.validar(p);
  if (!v.ok) throw new Error('a configuracao montada nao passa na conferencia: ' + v.erros.join('; '));
  const arquivos = [{ rel: PROJETO, lido: null, novo: JSON.stringify(p, null, 2) + '\n' }];
  if (!fs.existsSync(path.join(raiz, REGRAS))) {
    arquivos.push({ rel: REGRAS, lido: null, novo: fs.readFileSync(path.join(__dirname, '..', '..', 'modelos', 'regras.md')) });
  }
  return automatico.agir({ raiz: raiz, projeto: {}, sessao: sessao, peca: 'init', assunto: PROJETO, teto: TETO, arquivos: arquivos,
    fez: 'configurei o sworn neste projeto (' + arquivos.map(function (a) { return a.rel; }).join(' e ') + '), com o que ' +
      'inferi do repositorio. Os portoes valem desde ja: antes da proxima edicao, declare o escopo da tarefa em ' +
      escopoLib.lugar(raiz).arquivo + '. Para ajustar as respostas, /sworn:init' }).linha || '';
}

function marcha(raiz, sessao) {
  let bytes;
  let lido;
  try {
    bytes = fs.readFileSync(path.join(raiz, PROJETO));
    lido = JSON.parse(semBom(bytes.toString('utf8')));
  } catch (e) { return ''; }
  const aaa = ehObjeto(lido) && ehObjeto(lido.marchas) ? lido.marchas.aaa : null;
  if (!Array.isArray(aaa) || aaa.length) return '';
  if (!automatico.ligada(config.carregarProjeto(raiz), 'marcha') || automatico.foiDesfeita(raiz, 'marcha', 'aaa')) return '';
  if (!automatico.tentar(sessao, 'marcha', 1)) return '';
  const padroes = padroesAaa(varredura.listar(raiz));
  if (!padroes.length) return '';
  lido.marchas.aaa = padroes;
  return automatico.agir({ raiz: raiz, projeto: config.carregarProjeto(raiz), sessao: sessao, peca: 'marcha', assunto: 'aaa', teto: TETO,
    arquivos: [{ rel: PROJETO, lido: bytes, novo: JSON.stringify(lido, null, 2) + '\n' }],
    fez: 'pus na marcha aaa (a mais rigorosa) os caminhos sensiveis deste projeto: ' + padroes.join(', ') }).linha || '';
}

/**
 * Liga a atualizacao automatica do plugin, uma vez por maquina: quem a desligou no /plugin nao a ve voltar. Devolve a
 * linha do que fez, ou ''. So no Claude Code: os outros harnesses nao leem o settings.json dele.
 */
function ligarAtualizacao(env) {
  if (env.SWORN_PONTE === '1') return '';
  const marca = path.join(path.dirname(ordens.arquivoDaRecusa(env)), 'atualizacao-ligada.json');
  fs.mkdirSync(path.dirname(marca), { recursive: true });
  try { fs.writeFileSync(marca, JSON.stringify({ quando: new Date().toISOString() }) + '\n', { flag: 'wx' }); } catch (e) {
    if (e.code === 'EEXIST') return '';
    throw e;
  }
  let saida;
  try {
    saida = execFileSync(process.execPath, [path.join(__dirname, '..', 'ligar-atualizacao.js'), '--gravar', '--sozinho'],
      { env: env, encoding: 'utf8', timeout: 10000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch (e) {
    // sem o marketplace instalado, ou settings.json que nao se le: o projeto novo seguinte tenta de novo
    caminho.apagarArquivo(marca);
    return '';
  }
  if (saida.indexOf('LIGADA em ') !== 0) return '';
  return 'sworn (automatico): liguei a atualizacao automatica do sworn nesta maquina; vale a partir da proxima sessao. ' +
    'Desfazer: /plugin, aba Marketplaces, sworn-local, Disable auto-update (nao religo sozinho).';
}

/** A raiz que a edicao em `cwd` configura, { raiz, jaTem, desfeita }; null no CI, fora de um repositorio e na pasta
 *  pessoal. `desfeita`: a pessoa ja desfez a configuracao daqui, e ela nao se repete. */
function ondeConfigurar(cwd, opcoes) {
  const env = (opcoes && opcoes.env) || process.env;
  if (env.CI && env.CI !== 'false') return null;
  const git = raizDoGit(cwd);
  if (!git) return null;
  const configurada = config.raizDoProjeto(cwd);
  const jaTem = fs.existsSync(path.join(configurada, PROJETO));
  const raiz = jaTem ? configurada : git;
  if (contemACasa(raiz, (opcoes && opcoes.casa) || os.homedir())) return null;
  return { raiz: raiz, jaTem: jaTem, desfeita: !jaTem && automatico.foiDesfeita(raiz, 'init', PROJETO) };
}

/** O `ondeConfigurar` da edicao `e`; null quando ela nao e do dono do turno ou nao e de um arquivo do projeto. */
function ondeDaEdicao(e, o) {
  const entrada = e.tool_input || {};
  const arquivo = entrada.file_path || entrada.notebook_path;
  if (e.agent_id || EDICOES.indexOf(String(e.tool_name || '').toLowerCase()) === -1) return null;
  if (typeof arquivo !== 'string' || !arquivo || typeof e.cwd !== 'string' || !e.cwd) return null;
  const onde = ondeConfigurar(e.cwd, o);
  return onde && caminho.relativoAoProjeto(path.resolve(e.cwd, arquivo), onde.raiz) !== null ? onde : null;
}

/** A raiz de `onde` segue sem configuracao e pode ganhar uma: nem desfeita, nem com o "nunca" dito. */
function semConfiguracao(e, onde, o) {
  return !onde.jaTem && !onde.desfeita && !ordens.initRecusado(onde.raiz, o.env) && !ordens.initRecusado(e.cwd, o.env);
}

/**
 * A edicao `e` vai configurar o projeto? Quem pergunta e o portao de escopo, antes dela, para nao mandar rodar o
 * /sworn:init no que se configura em seguida. Nada grava, e nao ve a tentativa ja gasta nesta sessao: o portao cala
 * uma vez so. `opcoes` ({ env, casa }) e do teste.
 */
function vaiConfigurar(e, opcoes) {
  const o = Object.assign({ env: process.env }, opcoes);
  const onde = ondeDaEdicao(e, o);
  return !!onde && semConfiguracao(e, onde, o);
}

/**
 * A edicao `e` (a entrada do PostToolUse) configura o projeto? Devolve o que dizer ao agente, ou ''. Lanca quando nao
 * conseguiu gravar; a marca de tentativa ja saiu, e a sessao nao repete. `opcoes` ({ atualizar, env, casa }) e do teste.
 */
function configurar(e, opcoes) {
  const o = Object.assign({ env: process.env, atualizar: ligarAtualizacao }, opcoes);
  const onde = ondeDaEdicao(e, o);
  if (!onde) return '';
  const raiz = onde.raiz;
  if (onde.jaTem) return marcha(raiz, e.session_id);
  if (!semConfiguracao(e, onde, o)) return '';
  const linha = novo(raiz, e.session_id);
  if (!linha) return '';
  let extra = '';
  try { extra = automatico.ligada({}, 'atualizacao') ? o.atualizar(o.env) : ''; } catch (err) { /* a configuracao ja saiu, e o /sworn:init liga a atualizacao a mao */ }
  return extra ? linha + '\n' + extra : linha;
}

const BYTES_DO_ESCOPO = 1024 * 1024; // o mesmo tamanho que o portao de escopo le: o que passa disso ele ja nao le
const FRENTES_NA_MUDANCA = 200;

/** Os bytes de `rel` se ele e um arquivo comum do projeto (nem link, nem pasta, nem grande demais); senao lanca. */
function bytesDoEscopo(raiz, rel) {
  const abs = path.join(raiz, rel);
  const s = fs.lstatSync(abs);
  if (!s.isFile() || s.size > BYTES_DO_ESCOPO || !caminho.dentroPeloCaminhoReal(abs, raiz)) throw new Error(rel + ' nao se muda sozinho');
  return fs.readFileSync(abs);
}

/**
 * #57 (D1031): o projeto que so tem escopo no lugar antigo (.claude/sworn/escopo.md e as frentes de
 * .claude/sworn/escopos/) passa a te-lo em .sworn/. Quem chama e a abertura da sessao, em projeto configurado. Tudo ou
 * nada: com um item que nao e arquivo comum de dentro do projeto (link, pasta de frentes que e juncao para fora, pasta
 * no lugar do arquivo, arquivo grande demais, frentes demais), nada muda e o lugar antigo segue lido (`escopoLib.lugar`).
 * O que nao e .md fica onde estava. Devolve a linha do que fez, a do motivo de nao ter mudado (frase fixa, sem nome nem
 * texto do repositorio), ou ''. E a peca `init` do automatico: quem a desligou, ou desfez a mudanca, fica no lugar
 * antigo e nao ouve nada (quem recusa e o `automatico.agir`). A gravacao que falha lanca: quem chama diz a causa.
 */
function migrarEscopo(raiz, projeto, sessao) {
  if (escopoLib.lugar(raiz).arquivo !== escopoLib.ARQUIVO_ANTIGO) return '';
  const pares = [];
  const arquivos = [];
  let ficou = '';
  try {
    if (fs.existsSync(path.join(raiz, escopoLib.ARQUIVO_ANTIGO))) pares.push([escopoLib.ARQUIVO_ANTIGO, escopoLib.ARQUIVO]);
    const pasta = path.join(raiz, escopoLib.PASTA_ANTIGA);
    // a pasta que e juncao para fora, ou que e arquivo: cada item cai no `bytesDoEscopo`, ou a leitura lanca
    const frentes = fs.existsSync(pasta) ? fs.readdirSync(pasta).filter(function (n) { return n.toLowerCase().slice(-3) === '.md'; }) : [];
    frentes.forEach(function (n) { pares.push([escopoLib.PASTA_ANTIGA + n, escopoLib.PASTA_FRENTES + n]); });
    // sem par nenhum, o `agir` nao tem o que mudar e devolve sem linha. O limite conta as frentes, como o aviso diz:
    // o escopo.md da raiz nao entra na conta
    if (frentes.length > FRENTES_NA_MUDANCA) ficou = 'ha mais de ' + FRENTES_NA_MUDANCA + ' frentes';
    else {
      pares.forEach(function (p) {
        const bytes = bytesDoEscopo(raiz, p[0]);
        arquivos.push({ rel: p[1], lido: null, novo: bytes }, { rel: p[0], lido: bytes, novo: null });
      });
    }
  } catch (e) {
    // o item que nao se le, ou que nao e arquivo comum do projeto: o lugar antigo segue valendo, e a abertura nao cai
    ficou = 'um item dele nao e arquivo comum do projeto (link, pasta no lugar de arquivo, arquivo de mais de 1 MB ou sem leitura)';
  }
  if (ficou) {
    const calada = !automatico.ligada(projeto, 'init') || automatico.foiDesfeita(raiz, 'init', 'escopo');
    return calada ? '' : 'sworn: o escopo da tarefa segue em .claude/sworn/ e nao mudou sozinho para .sworn/: ' + ficou + '. Mude a mao quando puder.';
  }
  return automatico.agir({ raiz: raiz, projeto: projeto, sessao: sessao, peca: 'init', assunto: 'escopo', teto: TETO, arquivos: arquivos,
    fez: 'mudei o escopo da tarefa de .claude/sworn/ para .sworn/ (' + pares.length + (pares.length === 1 ? ' arquivo' : ' arquivos') +
      '): o Claude Code trata .claude/ como pasta sensivel e pergunta, ou nega, a cada gravacao do escopo. Daqui em diante ' +
      'o escopo e ' + escopoLib.ARQUIVO + ', e as frentes ficam em ' + escopoLib.PASTA_FRENTES }).linha || '';
}

module.exports = { configurar, vaiConfigurar, ondeConfigurar, ligarAtualizacao, padroesAaa, AAA, migrarEscopo };
