'use strict';
// R4 (D939): a atualidade do README.md e do CLAUDE.md do projeto contra o disco. O caminho citado entre crases que nao
// esta no disco so vira aviso quando existia no commit que escreveu a linha (git blame): saiu do disco depois, e o
// documento ficou para tras. O que nunca esteve no repositorio (um arquivo do usuario, da pasta pessoal, de outro
// projeto) fica calado: medido na s380, a conferencia so de existencia acusava 6 de 6 falsos no README do sworn.
// Sem commit para comparar (fora do git, documento ou linha nao commitados, git sem resposta ou resposta que nao se
// le), a citacao ausente sai como NAO CONFERIDO: nem desatualizada, nem em dia. O documento que existe e nao se le
// (sem permissao, pasta no lugar do arquivo) tambem: NAO CONFERIDO, com o codigo do erro. As citacoes sao as do plano-conferir, com as regras dele: a linha
// que diz "novo" ou "criar" fica de fora.
const fs = require('node:fs');
const path = require('node:path');
const gitLib = require('./git.js');
const planoConferir = require('./plano-conferir.js');

const DOCS = ['README.md', 'CLAUDE.md'];
// a abertura tem 15 s no hooks.json: sao dois git por documento com citacao ausente (blame e cat-file), 3 s cada
const PRAZO_GIT_MS = 3000;
// o commit zerado do blame (linha ainda nao commitada), em SHA-1 (40) ou SHA-256 (64)
const SEM_COMMIT = /^0+$/;
// a resposta do cat-file --batch-check: "<sha> <tipo> <tamanho>" quando o caminho existia no commit, "<pedido> missing"
// quando nao existia; qualquer outra (vazia, "ambiguous", erro) nao diz nem uma coisa nem outra
const EXISTIA = /^[0-9a-f]{40,64} [a-z]+ \d+$/;
const NAO_EXISTIA = / missing$/;

/** O caminho relativo ao repositorio que a citacao aponta, ou null (comando que nao e `node <arquivo>`, fora da raiz). */
function caminhoDaCitacao(a) {
  // o script do `node` e o 1o argumento que nao e opcao, a mesma regra do conferirComando do plano-conferir; o
  // npm acusado (o package.json sem o script) nao cita caminho
  const partes = String(a.valor).split(/\s+/);
  let v = a.tipo !== 'comando-sem-script' ? a.valor
    : partes[0] === 'node' ? partes.slice(1).filter(function (p) { return !p.startsWith('-'); })[0] : null;
  if (!v) return null;
  // o plano-conferir ja tira a barra invertida da citacao: aqui so o ./ do comeco e a / do fim
  v = v.replace(/^\.\//, '').replace(/\/+$/, '');
  // fora da raiz: o absoluto (tambem o C:x do Windows, que o path.isAbsolute nao ve), o da home, o de variavel, o que sobe
  if (!v || path.isAbsolute(v) || /^[A-Za-z]:|^~|^\$|(^|\/)\.\.(\/|$)/.test(v)) return null;
  return v;
}

/**
 * As citacoes ausentes de um documento da raiz: { saiu: [{ linha, caminho, commit }], semBase: [{ linha, caminho }] };
 * { saiu: [], semBase: [], ilegivel: <codigo do erro> } quando o documento existe e nao se le; null sem o documento.
 * O git so roda quando ha citacao ausente.
 */
function conferirDoc(raiz, doc) {
  let texto;
  try {
    texto = fs.readFileSync(path.join(raiz, doc), 'utf8');
  } catch (e) {
    if (e && e.code === 'ENOENT') return null;
    return { saiu: [], semBase: [], ilegivel: (e && e.code) || 'erro de leitura' };
  }
  const ausentes = planoConferir.conferir(texto, raiz, {}).achados
    .filter(function (a) { return a.tipo === 'caminho-inexistente' || a.tipo === 'comando-sem-script'; })
    .map(function (a) { return { linha: a.linha, caminho: caminhoDaCitacao(a) }; })
    .filter(function (a) { return a.caminho && !fs.existsSync(path.join(raiz, a.caminho)); });
  const r = { saiu: [], semBase: [] };
  if (!ausentes.length) return r;

  const args = ['blame', '--porcelain'];
  Array.from(new Set(ausentes.map(function (a) { return a.linha; }))).forEach(function (n) { args.push('-L', n + ',' + n); });
  args.push('--', doc);
  const b = gitLib.rodar(raiz, args, { timeout: PRAZO_GIT_MS });
  const commitDaLinha = {};
  if (gitLib.ok(b)) {
    b.stdout.split('\n').forEach(function (l) {
      const m = /^([0-9a-f]{40,64}) \d+ (\d+)/.exec(l);
      if (m && !SEM_COMMIT.test(m[1])) commitDaLinha[m[2]] = m[1];
    });
  }
  const comBase = [];
  ausentes.forEach(function (a) {
    const c = commitDaLinha[a.linha];
    if (c) comBase.push(Object.assign({ commit: c }, a));
    else r.semBase.push(a);
  });
  if (comBase.length) {
    // `<commit>:./<caminho>`: o caminho relativo a pasta do comando, que e a raiz; uma resposta por linha, na ordem
    const t = gitLib.rodar(raiz, ['cat-file', '--batch-check'], { timeout: PRAZO_GIT_MS,
      input: comBase.map(function (a) { return a.commit + ':./' + a.caminho; }).join('\n') + '\n' });
    const respostas = gitLib.ok(t) ? t.stdout.split('\n') : [];
    comBase.forEach(function (a, i) {
      const resp = (respostas[i] || '').trim();
      // existia no commit da linha: saiu depois; nao existia: calado; resposta que nao se le: NAO CONFERIDO
      if (EXISTIA.test(resp)) r.saiu.push({ linha: a.linha, caminho: a.caminho, commit: a.commit.slice(0, 7) });
      else if (!NAO_EXISTIA.test(resp)) r.semBase.push({ linha: a.linha, caminho: a.caminho });
    });
  }
  const pelaLinha = function (x, y) { return x.linha - y.linha; };
  r.saiu.sort(pelaLinha);
  r.semBase.sort(pelaLinha);
  return r;
}

function listar(itens) {
  return itens.slice(0, 3).map(function (x) {
    return x.doc + ':' + x.linha + ' `' + x.caminho + '`' + (x.commit ? ' (existia no commit ' + x.commit + ')' : '');
  }).join(', ') + (itens.length > 3 ? ' (e mais ' + (itens.length - 3) + ')' : '');
}

/** A linha da abertura, ou null quando nada saiu do disco, tudo teve base e os documentos se leram. */
function aviso(raiz) {
  const saiu = [];
  const semBase = [];
  const ilegiveis = [];
  DOCS.forEach(function (doc) {
    const r = conferirDoc(raiz, doc);
    if (!r) return;
    if (r.ilegivel) ilegiveis.push(doc + ' (' + r.ilegivel + ')');
    r.saiu.forEach(function (x) { saiu.push(Object.assign({ doc: doc }, x)); });
    r.semBase.forEach(function (x) { semBase.push(Object.assign({ doc: doc }, x)); });
  });
  const partes = [];
  const n = saiu.length + semBase.length;
  if (n) {
    const docs = Array.from(new Set(saiu.concat(semBase).map(function (x) { return x.doc; })));
    partes.push(docs.map(function (d) { return 'o ' + d; }).join(' e ') + (docs.length > 1 ? ' citam ' : ' cita ') + n +
      (n > 1 ? ' caminhos' : ' caminho') + ' fora do disco.');
  }
  if (saiu.length) {
    partes.push((saiu.length > 1 ? 'Estes sairam' : 'Este saiu') + ' do disco depois do commit que escreveu a linha: ' +
      listar(saiu) + '.');
  }
  if (semBase.length) {
    // o semBase junta a linha sem commit, o projeto fora do git e o git que falhou ou nao respondeu a tempo
    partes.push('NAO CONFERIDO, porque falta o commit para comparar (a linha ainda sem commit, o projeto fora do git ' +
      'ou o git sem resposta a tempo), e sem ele nao da para saber se o arquivo ja existiu: ' + listar(semBase) + '.');
  }
  if (ilegiveis.length) {
    partes.push('NAO CONFERIDO, porque nao deu para ler: ' + ilegiveis.join(', ') + '. Confira se e um arquivo e se ha ' +
      'permissao de leitura.');
  }
  if (!partes.length) return null;
  // o que fazer, um conselho para cada parte: o que saiu pede o documento ou o arquivo; o NAO CONFERIDO de citacao, o
  // que falta ao git para comparar (o commit do documento, o projeto no git, o git que responde)
  if (saiu.length) partes.push('Atualize o documento, ou devolva o arquivo do commit citado.');
  if (semBase.length) {
    partes.push('Para o NAO CONFERIDO: commite o documento, se ainda nao estiver, e confira se a pasta esta no git e se ' +
      'o git responde; a proxima abertura confere de novo.');
  }
  return 'sworn: ' + partes.join(' ');
}

module.exports = { DOCS, conferirDoc, aviso };
