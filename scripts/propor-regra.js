#!/usr/bin/env node
'use strict';
// Uma correcao do dono vira regra em .claude/sworn/regras.md (D1024). Sem --gravar, so mostra. Com --gravar, duas portas:
//   --pedido '<trecho>'  o agente grava sozinho: o trecho tem de estar, ao pe da letra, no que o dono escreveu (a lista de
//                        pedidos, que o gancho grava). Colagem, arquivo, pagina e subagente nao passam.
//                        A porta prova que ele escreveu o trecho, e so: se o trecho diz mesmo esta regra e julgamento do
//                        agente. Por isso a saida mostra a prova e o desfazer, e o teto segura a conversa que erra.
//   --confirmada         o dono disse sim a esta regra: passa pela chave desligada, pela desfeita e pela contradicao.
const fs = require('node:fs');
const regraLib = require('./lib/regra.js');
const config = require('./lib/config.js');
const textoLib = require('./lib/texto.js');
const pedidos = require('./lib/pedidos.js');
const automatico = require('./lib/automatico.js');
const auditoria = require('./lib/auditoria.js');
const pendencias = require('./lib/pendencias.js');

const flags = require('./lib/flags.js');

const USO = "uso: propor-regra.js --gatilho '<quando>' --acao '<o que fazer>' " +
  "[--gravar --pedido '<trecho literal do dono>' | --gravar --confirmada] [--sessao <id>]\n";
const FLAGS = ['--gatilho', '--acao', '--gravar', '--pedido', '--confirmada', '--sessao'];
// uma conversa que rende mais regras que isto esta gravando pedido de tarefa como regra
const TETO = 5;
// A4-43 (0.66.0): a regra da flag sem valor e a da lib/flags.js; antes `--gatilho --acao x` propunha a regra
// "--acao -> ..." e nao avisava. As duas flags sao lidas antes de recusar, e a falta do valor vem antes da repetida:
// em `--gatilho a --acao --gatilho` o erro e o do --acao, nao o "--gatilho aparece mais de uma vez".
const recusas = [];
function valorDe(nome) {
  return flags.valor(process.argv, nome, FLAGS, function (msg) { recusas.push(msg); });
}
const gatilhoBruto = valorDe('--gatilho');
const acaoBruta = valorDe('--acao');
const trecho = valorDe('--pedido');
const sessaoPedida = valorDe('--sessao');
if (recusas.length) {
  const falta = recusas.filter(function (m) { return / pede um valor\.$/.test(m); });
  process.stdout.write('ERRO: ' + (falta.length ? falta[0] : recusas[0]) + '\n' + USO);
  process.exit(1);
}

const gatilho = (gatilhoBruto || '').trim();
const acao = (acaoBruta || '').trim();
const gravar = process.argv.indexOf('--gravar') !== -1;
const confirmada = process.argv.indexOf('--confirmada') !== -1;
// A4-04: a raiz do projeto, nao a pasta atual - a regra gravada numa subpasta nunca era lida pela abertura.
const raiz = config.raizDoProjeto(process.cwd());
const alvo = config.caminhoEmSworn(raiz, 'regras.md');

if (!gatilho || !acao) {
  process.stdout.write(USO);
  process.exit(1);
}

// D434: regra e UMA linha so. Quebra de linha dentro do gatilho ou da acao gravaria a regra
// partida (a segunda metade vira texto solto, e o arquivo diz "0 regras"). Recusa antes de tudo.
if (/[\r\n]/.test(gatilho) || /[\r\n]/.test(acao)) {
  process.stdout.write('RECUSADA: o gatilho ou a acao tem quebra de linha. Nada foi gravado.\n');
  process.stdout.write('  - escreva gatilho e acao numa linha so (a regra e uma linha so) e rode de novo\n');
  process.exit(1);
}

const bruta = gatilho + ' -> ' + acao;
const v = regraLib.validarRegra(bruta);

if (!v.ok) {
  process.stdout.write('RECUSADA: ' + bruta + '\n');
  for (const e of v.erros) process.stdout.write('  - ' + e + '\n');
  process.exit(1);
}

if (!gravar) {
  // O default e NAO escrever.
  process.stdout.write('PROPOSTA (nao gravei nada):\n\n  - ' + bruta + '\n\n');
  process.stdout.write('Destino: ' + alvo + '\n');
  process.stdout.write("Para gravar: --gravar --pedido '<trecho literal da correcao que o dono escreveu>'; ou --gravar --confirmada, " +
    'se ele ja disse sim a esta regra.\n');
  process.exit(0);
}

function recusar(porQue) {
  process.stdout.write('RECUSADA: ' + porQue + '. A regra nao foi gravada.\n');
  process.exit(1);
}
const SO_COM_SIM = '; so grave com --confirmada, depois de o dono dizer sim a esta regra';
if (!confirmada) {
  // sem o projeto.json nada foi desligado; o que existe e nao se le pode ter desligado (carregarProjeto devolve null)
  const temProjeto = fs.existsSync(config.caminhoEmSworn(raiz, 'projeto.json'));
  const projeto = temProjeto ? config.carregarProjeto(raiz) : {};
  if (projeto === null) recusar('o projeto.json nao se le, e ele pode ter desligado a gravacao sozinha de regra' + SO_COM_SIM);
  if (!automatico.ligada(projeto, 'aprender')) {
    recusar('a gravacao sozinha de regra esta desligada neste projeto ("automatico" ou "sugerirAprender")' + SO_COM_SIM);
  }
  let disse = false;
  try { disse = trecho !== null && pedidos.disse(raiz, trecho); } catch (e) {
    recusar('nao deu para ler a lista de pedidos (' + textoLib.causaDoErro(e) + ')' + SO_COM_SIM);
  }
  if (!disse && !pedidos.guarda(raiz, projeto)) {
    recusar('este projeto nao guarda a lista de pedidos (falta .claude/sworn/, ou "pedidos": false), e sem ela nao ha como conferir o --pedido' + SO_COM_SIM);
  }
  if (!disse) {
    recusar((trecho === null ? 'falta o --pedido com um trecho literal do que o dono escreveu'
      : 'o trecho do --pedido nao esta no que o dono escreveu neste projeto nas ultimas 24 horas (copie ao pe da letra, com duas palavras ou ' +
        'mais; texto colado, arquivo, pagina e subagente nao valem)') + SO_COM_SIM);
  }
  // a que ele aprovou e depois desfez leva a hora no assunto, e o agir() so compara o assunto igual
  if (automatico.acoes(raiz).some(function (a) {
    return a.desfeita && a.peca === 'aprender' && String(a.assunto).replace(/^com o sim \([^)]*\): /, '') === bruta;
  })) recusar('o dono ja desfez esta mesma regra' + SO_COM_SIM);
}

// A4-05: so o regras.md AUSENTE vira o cabecalho padrao. O que existe e nao abre, ou nao e texto utf8 (UTF-16 do `>`
// do PowerShell 5.1, latin1), e recusado: ler como utf8 e regravar destruia as regras que ja estavam la.
function recusarLeitura(porQue) {
  process.stdout.write('ERRO: o ' + alvo + ' ' + porQue + '. Nao gravei.\n');
  process.stdout.write('  - converta o arquivo para texto utf8 (ou corrija a causa) e rode de novo\n');
  process.exit(1);
}
let bytes = null;
try { bytes = fs.readFileSync(alvo); } catch (e) {
  if (!e || e.code !== 'ENOENT') recusarLeitura('nao abriu: ' + textoLib.causaDoErro(e));
}
let texto = '# Regras deste projeto\n';
if (bytes) {
  // ignoreBOM: o BOM utf8 fica no texto e volta ao arquivo como estava.
  try { texto = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); } catch (e) { texto = null; }
  if (texto === null || texto.indexOf('\0') !== -1) {
    recusarLeitura('nao e texto utf8 (UTF-16, como o `>` do PowerShell 5.1 grava, ou outra codificacao)');
  }
}

// D442/6 (T-20): duplicata e a LINHA inteira ("- " + regra), nao trecho: a regra que e so o comeco de outra
// ("ao editar -> rodar git status" x "... status antes") era dada como JA EXISTE e nao era gravada.
const jaTem = texto.split(/\r?\n/).some(function (l) { return l.trim().replace(/^-\s*/, '') === bruta; });
if (jaTem) {
  process.stdout.write('JA EXISTE, nao dupliquei: ' + bruta + '\n');
  process.exit(0);
}

const novo = texto.replace(/\s*$/, '') + '\n- ' + bruta + '\n';
// a contradicao e com a regra nova: as que ja estavam no arquivo sao do /sworn:audit
const outras = confirmada ? [] : regraLib.parseRegras(texto).filter(function (r) {
  return auditoria.contradicoes([r, { gatilho: gatilho, acao: acao }]).length > 0;
}).map(function (r) { return r.acao; });
if (outras.length) {
  const conflito = ('Regra nova que contradiz a que existe; o dono escolhe qual vale: ' + bruta + ' x ' +
    outras.join(' / ')).replace(/[|\u2028\u2029]/g, ' ');
  let onde = '';
  try {
    const lidas = pendencias.ler(raiz);
    if (!lidas.abertas.some(function (p) { return p.texto === conflito; })) pendencias.adicionar(raiz, { dono: 'dono', texto: conflito });
    onde = '; ficou em ' + pendencias.ARQUIVO;
  } catch (e) { onde = '; a pendencia nao gravou (' + textoLib.causaDoErro(e) + ')'; }
  recusar('contradiz a regra que ja existe para o mesmo gatilho (' + outras.join(' / ') + ')' + onde + SO_COM_SIM);
}
const conferencia = regraLib.validarArquivo(novo);
if (!conferencia.ok) {
  // A8-26: a regra nova passou na validarRegra acima, entao os erros sao de linhas que ja estavam no arquivo; o
  // texto diz onde e o passo seguinte.
  process.stdout.write('ERRO: o arquivo ficaria invalido. Nao gravei. As linhas citadas abaixo sao regras que ja ' +
    'estavam no ' + alvo + ':\n');
  for (const e of conferencia.erros) process.stdout.write('  - ' + e + '\n');
  process.stdout.write('Corrija ou apague essas linhas no ' + alvo + ' (cada item diz o conserto) e rode de novo.\n');
  process.exit(1);
}

let feito;
try {
  feito = automatico.agir({
    raiz: raiz, projeto: {}, peca: 'aprender', teto: confirmada ? Infinity : TETO,
    sessao: sessaoPedida || process.env.CLAUDE_CODE_SESSION_ID, assunto: (confirmada ? 'com o sim (' + new Date().toISOString() + '): ' : '') + bruta,
    fez: 'gravei a regra "' + bruta + '" em .claude/sworn/regras.md', arquivos: [{ rel: '.claude/sworn/regras.md', novo: novo }]
  });
} catch (e) {
  // sem dizer que nada mudou: a volta tambem pode ter falhado, e a causa diz isso
  process.stdout.write('ERRO: a gravacao do ' + alvo + ' falhou: ' + textoLib.causaDoErro(e) + '\n');
  process.exit(1);
}
// so o teto chega aqui: a desligada, a desfeita e a repetida ja sairam acima
if (feito.motivo) recusar('esta conversa ja gravou ' + TETO + ' regras sozinha' + SO_COM_SIM);
process.stdout.write('GRAVADA em ' + alvo + ':\n  - ' + bruta + '\n');
// A8-19: o total de antes ao lado, para conferir o +1 sem ter contado o arquivo antes de gravar.
const antes = regraLib.validarArquivo(texto).total;
process.stdout.write('Total de regras agora: ' + conferencia.total + ' (antes: ' + antes + ')\n' +
  (confirmada ? '' : 'Prova, nas palavras do dono: "' + trecho + '"\n') + feito.linha + '\n');
process.exit(0);
