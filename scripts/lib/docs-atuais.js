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
// a abertura tem 15 s no hooks.json, e cada git tem 3 s: o aviso() faz dois por documento com citacao ausente (blame e
// cat-file); o avisoDosNomes, dois grep e um blame por documento, e nenhum comeca depois de 3 s dentro dele
const PRAZO_GIT_MS = 3000;
// o commit zerado do blame (linha ainda nao commitada), em SHA-1 (40) ou SHA-256 (64)
const SEM_COMMIT = /^0+$/;
// a resposta do cat-file --batch-check: "<sha> <tipo> <tamanho>" quando o caminho existia no commit, "<pedido> missing"
// quando nao existia; qualquer outra (vazia, "ambiguous", erro) nao diz nem uma coisa nem outra
const EXISTIA = /^[0-9a-f]{40,64} [a-z]+ \d+$/;
const NAO_EXISTIA = / missing$/;

/** O commit que escreveu cada linha pedida ({ linha: sha }, sem as linhas ainda sem commit) e a resposta crua do git. */
function commitsDasLinhas(raiz, doc, linhas) {
  const args = ['blame', '--porcelain'];
  Array.from(new Set(linhas)).forEach(function (n) { args.push('-L', n + ',' + n); });
  const git = gitLib.rodar(raiz, args.concat('--', doc), { timeout: PRAZO_GIT_MS, env: { LC_ALL: 'C' } });
  const commitDaLinha = {};
  if (gitLib.ok(git)) {
    git.stdout.split('\n').forEach(function (l) {
      const m = /^([0-9a-f]{40,64}) \d+ (\d+)/.exec(l);
      if (m && !SEM_COMMIT.test(m[1])) commitDaLinha[m[2]] = m[1];
    });
  }
  return { commitDaLinha: commitDaLinha, git: git };
}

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

  const commitDaLinha = commitsDasLinhas(raiz, doc, ausentes.map(function (a) { return a.linha; })).commitDaLinha;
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

// #109 (Origem: mvanhorn/last30days-skill - ideia: a variavel citada no README tem de existir no codigo) e #104 (Origem:
// affaan-m/ECC - ideia: o documento que ficou atras do codigo). "O arquivo citado mudou depois" nao serve de sinal: no
// GUIA.md do sworn acusava 118 de 150 citacoes; o nome que estava no codigo e sumiu acusa 0 de 119.
// So nome com cara de codigo: com _ ou maiuscula no meio, ou com (); no bloco de codigo, so o NOME= do comeco da linha.
const NOME = /^([A-Za-z_$][\w$]{2,59})(\(\))?(?:=\S*)?$/;
const NOME_NO_BLOCO = /^\s*(?:export\s+)?([A-Z][A-Z0-9]*_[A-Z0-9_]{1,40})=/;
const TETO_PARA_OUTRO_GIT_MS = 3000;
const TETO_DE_NOMES = 200;
// tudo do repositorio menos os documentos: o nome que so sobrou no changelog nao esta no codigo
const SO_CODIGO = ['--', ':/', ':(top,exclude,glob)**/*.md', ':(top,exclude,glob)**/*.mdx', ':(top,exclude,glob)**/*.rst'];

function nomesCitados(texto) {
  const nomes = [];
  let cerca = null;
  texto.split(/\r?\n/).forEach(function (l, i) {
    const virada = planoConferir.virarCerca(cerca, l);
    if (virada !== undefined) { cerca = virada; return; }
    const noBloco = cerca !== null && NOME_NO_BLOCO.exec(l);
    if (noBloco) nomes.push({ linha: i + 1, nome: noBloco[1] });
    if (cerca !== null) return;
    (l.match(/`[^`\s]{1,120}`/g) || []).forEach(function (t) {
      const m = NOME.exec(t.slice(1, -1));
      if (m && (m[2] || /_|[a-z][A-Z]/.test(m[1]))) nomes.push({ linha: i + 1, nome: m[1] });
    });
  });
  return nomes;
}

/**
 * A linha da abertura para o nome citado que estava no codigo no commit que escreveu a linha e nao esta mais em lugar
 * nenhum dele, ou null. O nome que nunca esteve (o do projeto do leitor) e a linha ainda sem commit ficam calados. Sem
 * nome citado, nenhum git. `semTempo`: a abertura ja passou do prazo, e a conferencia que falta e dita.
 */
function avisoDosNomes(raiz, semTempo) {
  let citados = [];
  DOCS.forEach(function (doc) {
    let texto = '';
    try { texto = fs.readFileSync(path.join(raiz, doc), 'utf8'); } catch (e) { /* o aviso() ja diz o que nao se le */ }
    citados = citados.concat(nomesCitados(texto).map(function (x) { return Object.assign({ doc: doc }, x); }));
  });
  // o teto e de nomes distintos, e o que passa dele e dito
  const fora = new Set(Array.from(new Set(citados.map(function (x) { return x.nome; }))).slice(TETO_DE_NOMES));
  citados = citados.filter(function (x) { return !fora.has(x.nome); });
  if (!citados.length) return null;
  const resto = fora.size ? 'sworn: NAO CONFERIDO: o README.md e o CLAUDE.md citam mais de ' + TETO_DE_NOMES +
    ' nomes, e ' + fora.size + ' ficaram sem conferir.' : null;
  const naoConferido = function (stderr) {
    const causa = String(stderr || '').trim().split('\n')[0].slice(0, 160);
    return 'sworn: NAO CONFERIDO se o README.md e o CLAUDE.md citam nome que o codigo nao tem mais: ' +
      (causa ? 'o git respondeu com erro (' + causa + ').' :
        (semTempo ? 'a abertura passou do prazo' : 'o git nao respondeu') + '. A proxima abertura confere de novo.');
  };
  if (semTempo) return naoConferido();
  // o chamador so ve se o prazo de 8 s ja acabou: dos 15 s do gancho sobram 7, e um git leva ate 3. Passados 3 s aqui
  // dentro, nenhum outro comeca, e sobra 1 s
  const inicio = Date.now();
  const lento = function () { if (Date.now() - inicio > TETO_PARA_OUTRO_GIT_MS) semTempo = true; return semTempo; };

  const procurar = function (opcoes, itens, commits) {
    // as negacoes: a configuracao do usuario (grep.lineNumber, grep.column, color.ui) mudava a saida, e com a
    // submodule.recurse o git recusa o --untracked
    const args = ['grep', '--no-line-number', '--no-column', '--no-color', '--no-recurse-submodules']
      .concat(opcoes, ['-o', '-w', '-F']);
    new Set(itens.map(function (x) { return x.nome; })).forEach(function (n) { args.push('-e', n); });
    const r = gitLib.rodar(raiz, args.concat(commits, SO_CODIGO), { timeout: PRAZO_GIT_MS, env: { LC_ALL: 'C' } });
    // status 1 e "nao achou nada"
    return { achou: !r.error && (r.status === 0 || r.status === 1) ? r.stdout.split('\n') : null, erro: r.stderr || '' };
  };
  const hoje = procurar(['--untracked', '-h'], citados, []);
  if (!hoje.achou) return /not a git repository/.test(hoje.erro) ? null : naoConferido(hoje.erro);
  // o -o imprime so o casamento mais a esquerda: o `$$user_id` achado vale tambem para o `$user_id` e o `user_id`, todo
  // pedaco dele sem letra, numero ou _ colado dos lados (a regra do -w)
  const nomesDe = function (achado) {
    const nomes = [];
    for (let i = 0; i < achado.length; i++) {
      if (/\w/.test(achado.charAt(i - 1))) continue;
      for (let j = i + 1; j <= achado.length; j++) if (!/\w/.test(achado.charAt(j))) nomes.push(achado.slice(i, j));
    }
    return nomes;
  };
  const noCodigo = new Set([].concat.apply([], Array.from(new Set(hoje.achou), nomesDe)));
  const faltam = citados.filter(function (x) { return !noCodigo.has(x.nome); });
  if (!faltam.length) return resto;

  for (const doc of DOCS) {
    const doDoc = faltam.filter(function (x) { return x.doc === doc; });
    if (!doDoc.length) continue;
    if (lento()) return naoConferido();
    const b = commitsDasLinhas(raiz, doc, doDoc.map(function (x) { return x.linha; }));
    // documento fora do git ou repositorio sem commit: nao ha linha antiga para ter ficado para tras
    if (!gitLib.ok(b.git) && !/no such (path|ref)/.test(b.git.stderr || '')) return naoConferido(b.git.stderr);
    doDoc.forEach(function (x) { x.commit = b.commitDaLinha[x.linha]; });
  }
  const comBase = faltam.filter(function (x) { return x.commit; });
  if (!comBase.length) return resto;
  if (lento()) return naoConferido();
  // com os nomes de `$` de hoje: o que comeca dentro de outro e termina depois dele o -o nao imprime, nem hoje nem antes
  const deCifrao = citados.filter(function (x) { return x.nome.indexOf('$') !== -1; });
  const antes = procurar([], comBase.concat(deCifrao), Array.from(new Set(comBase.map(function (x) { return x.commit; }))));
  if (!antes.achou) return naoConferido(antes.erro);
  // cada linha e `<commit>:<caminho>:<nome>`, e o caminho pode ter dois-pontos
  const existia = new Set([].concat.apply([], antes.achou.map(function (l) {
    return nomesDe(l.slice(l.lastIndexOf(':') + 1)).map(function (n) { return l.split(':')[0] + ':' + n; });
  })));
  const vistos = new Set();
  const sumiram = comBase.filter(function (x) {
    const novo = existia.has(x.commit + ':' + x.nome) && !vistos.has(x.doc + x.nome);
    if (novo) vistos.add(x.doc + x.nome);
    return novo;
  });
  if (!sumiram.length) return resto;
  return 'sworn: o documento cita nome que o codigo nao tem mais: ' + sumiram.slice(0, 3).map(function (x) {
    return x.doc + ':' + x.linha + ' `' + x.nome + '` (estava no commit ' + x.commit.slice(0, 7) + ')';
  }).join(', ') + (sumiram.length > 3 ? ' (e mais ' + (sumiram.length - 3) + ')' : '') +
    '. Atualize o nome no documento para o de hoje, ou tire a citacao; se o nome tinha de continuar no codigo, devolva-o.' +
    (resto ? ' ' + resto.slice('sworn: '.length) : '');
}

module.exports = { DOCS, conferirDoc, aviso, avisoDosNomes };
