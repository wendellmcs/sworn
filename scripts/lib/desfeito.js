'use strict';
// Pendencia #98: o desfeito sem palavras. Origem da ideia: affaan-m/ECC (aprender com o que o dono desfaz calado); so a
// ideia, o codigo e daqui.
// O arquivo que a IA editou e que, no prompt seguinte do dono, esta igual ao ultimo commit sem comando da IA no meio foi
// desfeito por ele: vira candidato a regra, como a correcao por palavras (lib/correcao.js). No estado da sessao fica o
// sha-256 do que a IA deixou, nunca o texto. O comando de shell da IA que muda o arquivo tira-o da lista; o commit, o
// stash ou a troca de ramo que nao foi da IA tira da lista os daquele repositorio. Quem chama: marcar-trabalho.js (a edicao e o comando que
// passou), recibo-da-prova.js (o comando que falhou) e abrir-turno.js (o aviso). Quem ajuda: lib/git.js, lib/correcao.js.
// atalho: so conta o arquivo que existe e e igual ao commit.
// limite: o arquivo novo que o dono apagou nao conta, outra sessao que desfaz na mesma pasta passa por dono, e o comando
// da IA que nao e so de leitura (ou que ficou rodando) leva a culpa pelo que mudou ate ele voltar.
// trocar quando: um desses casos aparecer de verdade.
const fs = require('node:fs');
const path = require('node:path');
const git = require('./git.js');
const { asciiEmUmaLinha } = require('./escopo.js');
const { causaDoErro } = require('./texto.js');

const TETO_DE_ARQUIVOS = 20;
const TETO_DO_ARQUIVO = 1024 * 1024;
const MAX_CITADOS = 5;

/** O sha-256 do arquivo, sem contar a troca de CRLF que o git faz; null se nao existe, nao se le ou e grande. */
function impressao(arquivo) {
  try {
    const st = fs.statSync(arquivo);
    if (!st.isFile() || st.size > TETO_DO_ARQUIVO) return null;
    return require('node:crypto').createHash('sha256').update(fs.readFileSync(arquivo, 'latin1').replace(/\r\n/g, '\n')).digest('hex');
  } catch (e) { return null; }
}

/** O texto que o git da na `foto`, lido do disco (o git custa 8 ms por edicao no macOS); undefined quando so ele sabe:
 *  worktree, submodulo, ramo sem commit, pasta de outra conta (que ele recusa) ou formato que nao seja o de arquivos. */
function fotoDoDisco(pasta) {
  const raiz = git.raizSemGit(pasta);
  if (raiz === null) return undefined;
  const casa = path.join(raiz, '.git');
  let empacotadas;
  // o sha da referencia; null se ela nao existe. O arquivo solto vale mais que o packed-refs, como no git
  const sha = function (nome) {
    try {
      const solto = fs.readFileSync(path.join(casa, nome), 'utf8');
      if (!/^[0-9a-f]{40}\n$/.test(solto)) throw new Error('referencia torta: ' + nome);
      return solto.trim();
    } catch (e) { if (!/^(?:ENOENT|ENOTDIR|EISDIR)$/.test(e.code)) throw e; }
    if (empacotadas === undefined) {
      try { empacotadas = fs.readFileSync(path.join(casa, 'packed-refs'), 'utf8').split('\n'); } catch (e) {
        if (e.code !== 'ENOENT') throw e;
        empacotadas = [];
      }
    }
    const linha = empacotadas.find(function (l) { return l.slice(41) === nome && /^[0-9a-f]{40} /.test(l); });
    return linha ? linha.slice(0, 40) : null;
  };
  try {
    const conta = process.geteuid ? process.geteuid() : null;
    if (conta !== null && [raiz, casa].some(function (p) { return fs.statSync(p).uid !== conta; })) return undefined;
    if (!fs.lstatSync(path.join(casa, 'HEAD')).isFile()) return undefined;
    const m = /^(?:ref: (refs\/heads\/[^\s\\]+)|([0-9a-f]{40}))\n$/.exec(fs.readFileSync(path.join(casa, 'HEAD'), 'utf8'));
    if (!m || (m[1] && m[1].includes('..'))) return undefined;
    const commit = m[2] || sha(m[1]);
    if (!commit) return undefined;
    const stash = sha('refs/stash');
    return [commit].concat(stash || [], m[1] || 'HEAD', '').join('\n');
  } catch (e) { return undefined; }
}

/** O commit, o ramo e o stash de agora, num texto so; null fora de um repositorio com commit. O `[h]` deixa o git calar
 *  quando nao ha stash. */
function foto(raiz) {
  const lida = fotoDoDisco(raiz);
  if (lida !== undefined) return lida;
  return git.correr(raiz, ['rev-parse', 'HEAD', '--glob=refs/stas[h]', '--symbolic-full-name', 'HEAD']);
}

// cada arquivo leva o seu projeto e a foto do seu repositorio: a sessao passa por mais de um, e ha repositorio aninhado
function lista(s) {
  const d = s.desfeito;
  return d && Array.isArray(d.arquivos) ? d.arquivos.filter(function (a) { return a.raiz && a.foto; }) : [];
}

function pendentes(sessao) {
  return lista(require('./estado.js').ler(sessao));
}

// a lista nova sai de dentro do alterar: duas anotacoes juntas nao se apagam
function mudar(sessao, fn) {
  require('./estado.js').alterar(sessao, function (s) {
    const novos = fn(lista(s));
    if (novos.length) s.desfeito = { arquivos: novos };
    else delete s.desfeito;
    return s;
  });
}

function mesma(a) { return JSON.stringify([a.caminho, a.hash]); }

function ligada(raiz) {
  return require('./correcao.js').ligada(require('./config.js').carregarProjeto(raiz));
}

/** A `foto` da pasta, tirada uma vez por pasta. */
function fotografo() {
  const fotos = new Map();
  return function (arquivo) {
    const pasta = path.dirname(arquivo);
    if (!fotos.has(pasta)) fotos.set(pasta, foto(pasta));
    return fotos.get(pasta);
  };
}

// O comando que deixa algo rodando depois que volta: o `&` depois de um comando. O de chamada do PowerShell vem no comeco.
const DEIXA_RODANDO = /[^\s&>;|({=][ \t]*&(?![&>])|\b(?:Start-(?:Process|Job|ThreadJob)|setsid)\b/i;
// o `&` escapado, entre aspas ou no comentario e texto; com heredoc ou outro shell no comando, na duvida, roda
const TEXTO = { bash: /\\[\s\S]|'[^']*'|"(?:\\[\s\S]|[^"\\])*"|(?<=^|\s)#.*/g, powershell: /`[\s\S]|'[^']*'|"(?:`[\s\S]|[^"`])*"|(?<=^|\s)#.*/g };
const OUTRO_SHELL = /<<|\b(?:(?:ba|z|da|k)?sh|eval|cmd|powershell|pwsh)\b/i;

/** O comando do evento segue rodando depois que a ferramenta volta? Tambem serve ao conferir-depois.js. */
function ficaRodando(e) {
  const ti = e.tool_input || {};
  const comando = String(ti.command || '');
  const texto = TEXTO[String(e.tool_name).toLowerCase()];
  return ti.run_in_background === true || (e.tool_response || {}).backgroundTaskId !== undefined ||
    DEIXA_RODANDO.test(texto && !OUTRO_SHELL.test(comando) ? comando.replace(texto, 'x') : comando);
}

// o so-le.js nao le PowerShell: aqui, so um comando de leitura sozinho, sem cano, bloco nem variavel
const PS_LE = /^\s*(?:Get-(?:ChildItem|Content|Item|Location|Date)|Select-String|Test-Path)(?:[ \t][^|;&$(){}<>`\r\n]*)?\s*$/i;

function anotarEdicao(e, arquivo) {
  const cwd = typeof e.cwd === 'string' && e.cwd ? e.cwd : process.cwd();
  const caminho = path.resolve(cwd, arquivo);
  const raiz = require('./config.js').raizDoProjeto(cwd);
  const rel = path.relative(raiz, caminho);
  const hash = impressao(caminho);
  if (hash === null || rel.split(/[\\/]/)[0] === '..' || path.isAbsolute(rel) || !ligada(raiz)) return;
  // a de agora, nunca a de um arquivo vizinho: o dono pode ter feito um commit entre as duas edicoes
  const agora = foto(path.dirname(caminho));
  // sem git nao ha "ultimo commit" para o arquivo voltar; a anotacao velha dele sai, que o texto ja e outro
  if (agora === null) {
    const velhas = pendentes(e.session_id).filter(function (a) { return a.caminho === caminho; });
    if (!velhas.length) return;
    naoConferido(new Error('o git nao respondeu'), velhas);
  }
  mudar(e.session_id, function (atual) {
    return atual.filter(function (a) { return a.caminho !== caminho; })
      .concat(agora === null ? [] : [{ caminho: caminho, hash: hash, raiz: raiz, foto: agora }]).slice(-TETO_DE_ARQUIVOS);
  });
}

function descontarComando(e, nome, comando) {
  const antes = pendentes(e.session_id);
  // o comando que so le nao mudou nada: o que difere agora foi o dono
  if (!antes.length || (nome === 'bash' ? require('./so-le.js').soLe(comando) : PS_LE.test(comando))) return;
  const comGit = /git/i.test(comando);
  const semFoto = [];
  const fotoDe = fotografo();
  // o que ficou rodando ainda vai mexer: nada da lista se confirma. O commit, o stash e a troca de ramo da propria IA: a
  // foto passa a ser a de depois dela (a antiga, com aviso, se o git falha)
  const depois = ficaRodando(e) ? [] : antes.filter(function (a) { return impressao(a.caminho) === a.hash; }).map(function (a) {
    if (!comGit) return a;
    const agora = fotoDe(a.caminho);
    if (agora === null) semFoto.push(a);
    return agora === null ? a : Object.assign({}, a, { foto: agora });
  });
  if (semFoto.length) naoConferido(new Error('o git nao respondeu'), semFoto);
  if (JSON.stringify(depois) === JSON.stringify(antes)) return;
  const vistas = new Set(antes.map(mesma));
  const ficam = new Map(depois.map(function (a) { return [mesma(a), a]; }));
  mudar(e.session_id, function (atual) {
    return atual.map(function (a) { return vistas.has(mesma(a)) ? ficam.get(mesma(a)) : a; }).filter(Boolean);
  });
}

/** Os nomes dos arquivos anotados, para o aviso. */
function citar(arquivos) {
  return arquivos.slice(0, MAX_CITADOS).map(function (a) {
    return '"' + asciiEmUmaLinha(path.relative(a.raiz, a.caminho).replace(/\\/g, '/')).slice(-200) + '"';
  }).join(', ') + (arquivos.length > MAX_CITADOS ? ' e mais ' + (arquivos.length - MAX_CITADOS) : '');
}

function naoConferido(err, arquivos) {
  process.stderr.write('sworn: nao foi conferido se o dono desfez a mudanca da IA' + (arquivos ? ' em ' + citar(arquivos) : '') +
    ' (' + asciiEmUmaLinha(causaDoErro(err)) + '): rode git status para ver se o arquivo segue mudado.\n');
  return null;
}

/** Depois de cada edicao ou comando de shell da IA. Nunca lanca. */
function anotar(e) {
  try {
    const entrada = e.tool_input || {};
    const nome = String(e.tool_name || '').toLowerCase();
    const arquivo = entrada.file_path || entrada.notebook_path;
    if (nome === 'bash' || nome === 'powershell') descontarComando(e, nome, String(entrada.command || ''));
    else if (/^(?:write|edit|notebookedit)$/.test(nome) && typeof arquivo === 'string' && arquivo) anotarEdicao(e, arquivo);
  } catch (err) { naoConferido(err); }
}

/** Rastreado e igual ao ultimo commit: o status vazio, com o nao rastreado e o ignorado pedidos, so sai assim. */
function voltouAoCommit(arquivo) {
  const r = git.correr(path.dirname(arquivo), ['status', '--porcelain', '--ignored', '--untracked-files=all', '--',
    ':(literal)' + path.basename(arquivo)]);
  if (r === null) throw new Error('o git nao respondeu');
  return r === '';
}

/** O aviso do que o dono desfez desde a ultima resposta, ou null. Cada arquivo sai uma vez. Nunca lanca. */
function avisar(e) {
  try {
    const fotoDe = fotografo();
    const saem = new Set();
    const desfeitos = [];
    let falha = null;
    const semConferir = [];
    for (const a of pendentes(e.session_id).filter(function (x) { return ligada(x.raiz); })) {
      const h = impressao(a.caminho);
      if (h === null) continue;
      try {
        const agora = fotoDe(a.caminho);
        if (agora === null) throw new Error('o git nao respondeu');
        if (agora !== a.foto) saem.add(mesma(a)); // o commit, o stash ou o ramo que nao foi da IA
        else if (h !== a.hash && voltouAoCommit(a.caminho)) { saem.add(mesma(a)); desfeitos.push(a); }
      } catch (err) { saem.add(mesma(a)); semConferir.push(a); falha = err; } // sai da conta: a falha nao se repete a cada mensagem
    }
    if (saem.size) mudar(e.session_id, function (atual) { return atual.filter(function (a) { return !saem.has(mesma(a)); }); });
    if (falha) naoConferido(falha, semConferir);
    if (!desfeitos.length) return null;
    return 'sworn: o usuario desfez sem dizer nada a sua mudanca em ' + citar(desfeitos) + ': voltou ao ultimo commit, e nao foi por ' +
      'comando seu.\nNao refaca essa mudanca sem ele pedir. Se a mensagem dele nao diz o motivo, pergunte em uma linha, no fim ' +
      'da resposta, o que nao serviu. Se o motivo valer para as proximas vezes, rode /sworn:learn com as palavras dele.';
  } catch (err) { return naoConferido(err); }
}

module.exports = { anotar, avisar, ficaRodando, fotoDoDisco };
