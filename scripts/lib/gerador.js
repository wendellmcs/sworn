'use strict';
// O que os tres geradores do /sworn:init (gerar-agentes.js, gerar-agents-md.js e gerar-skill.js) tem em comum: a linha
// de comando, o projeto.json, o molde, as respostas e a gravacao que nunca passa por cima. Cada falta sai no stdout com
// codigo 1. A ordem das checagens e de cada gerador.
const fs = require('node:fs');
const path = require('node:path');
const molde = require('./molde.js');
const config = require('./config.js');
const texto = require('./texto.js');
const flags = require('./flags.js');
const { apagarArquivo } = require('./caminho.js');

const FLAGS_DO_USO = ['--respostas', '--gravar', '--fatias'];

/** Os nomes das fatias {{texto:...}} do molde, sem repetir. */
function nomesDasFatias(moldeTexto) {
  const deTexto = molde.slots(moldeTexto).filter(function (s) { return s.tipo === 'texto'; });
  return Array.from(new Set(deTexto.map(function (s) { return s.nome; })));
}

/** 'wx' fecha a janela entre o existsSync de quem chama e a gravacao: o arquivo que aparece nela sai EEXIST, sem ser
 *  sobrescrito (A4-gam-3, A4-gsk-3 e A4-gag-5). A escrita que falha no meio apaga o pedaco: so o que esta abertura
 *  criou, nunca o arquivo que ja estava la. O pedaco que nem assim sai vai marcado no erro (`sobrou`). */
function gravarNovo(alvo, conteudo) {
  fs.mkdirSync(path.dirname(alvo), { recursive: true });
  const aberto = fs.openSync(alvo, 'wx');
  let falha = null;
  try { fs.writeFileSync(aberto, conteudo, 'utf8'); } catch (e) { falha = e; }
  try { fs.closeSync(aberto); } catch (e) { falha = falha || e; }
  if (!falha) return;
  try { apagarArquivo(alvo); } catch (e) { falha.sobrou = true; }
  throw falha;
}

/** As funcoes dos geradores. `encerrar` e o process.exit de quem chama: lib nao encerra o processo. */
function criar(encerrar) {
  function sair(msg) {
    process.stdout.write('ERRO: ' + msg + '\n');
    encerrar(1);
  }

  /** O valor de --respostas, ou null sem a flag. Sem valor (fim da linha, vazio, outra flag) e erro de uso: caia calado
   *  no "sem respostas" (A4-gam-1, A4-gsk-1 e A4-gag-1). */
  function arquivoDeRespostas(script) {
    return flags.valor(process.argv, '--respostas', FLAGS_DO_USO, function (msg) {
      sair(msg + '\nuso: ' + script + ' [--fatias] [--respostas <arquivo.json>] [--gravar]');
    });
  }

  function projetoOuSai(cwd) {
    const projeto = config.carregarProjeto(cwd);
    if (projeto) return projeto;
    sair(fs.existsSync(config.caminhoEmSworn(cwd, 'projeto.json')) ? config.AVISO_PROJETO_ILEGIVEL
      : 'rode /sworn:init primeiro; nao achei .claude/sworn/projeto.json');
  }

  function lerMolde(nome) {
    const arquivo = path.join(__dirname, '..', '..', 'modelos', nome);
    try { return fs.readFileSync(arquivo, 'utf8'); } catch (e) {
      sair('nao consegui ler o molde ' + arquivo + ' (' + texto.causaDoErro(e) + ').\nEle vem com o sworn: reinstale o plugin.');
    }
  }

  function respostasOuSai(arquivo) {
    if (!arquivo) return {};
    const lidas = molde.lerRespostas(arquivo);
    if (!lidas.ok) sair(lidas.erro);
    return lidas.valores;
  }

  function gravarOuSai(alvo, conteudo) {
    try { gravarNovo(alvo, conteudo); } catch (e) {
      // A4-121: o passo diz qual pasta, e manda resolver a causa que a linha de cima traz
      sair('nao consegui gravar ' + alvo + ' (' + texto.causaDoErro(e) + ').\n' + (e.sobrou ? 'Ficou um pedaco nesse arquivo: apague-o, e'
        : 'Nada foi gravado:') + ' resolva a causa entre parenteses, na pasta ' + path.dirname(alvo) + ' ou numa acima dela, e rode de novo.');
    }
  }

  return { arquivoDeRespostas, projetoOuSai, lerMolde, nomesDasFatias, respostasOuSai, gravarNovo, gravarOuSai };
}

module.exports = { criar };
