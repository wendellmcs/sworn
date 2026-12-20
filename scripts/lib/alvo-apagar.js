'use strict';
const fs = require('node:fs');
const path = require('node:path');

/**
 * Duas leituras do alvo de um apagar, so para aviso; quem chama poe cada uma num try e nunca depende dela.
 * - descrever (colheita lote 5, V1, D846): o que um apagar barrado pela trava 5 apagaria. O dono decide vendo o alvo,
 *   nao so o padrao do comando.
 * - quemCita (item 8 do radar, D955): no apagar que passa, quem cita o nome do arquivo de codigo apagado.
 * As duas so leem (lstat, readdir, `git grep`), nunca seguem atalho, param num teto fixo e nunca tocam caminho de
 * rede. O que nao se leu nunca sai como conferido: "nao existe" so no ENOENT, a pasta sem leitura diz que nao foi
 * conferida, a contagem que parou diz "ate ali", e o nome que ficou sem busca diz por que.
 */
const TETO_DE_ITENS = 2000;   // entradas lidas no total, somando todos os alvos
const ARQUIVOS_LISTADOS = 10; // nomes de arquivo mostrados, somando todos os alvos
// \\host\share ou //host/share: o lstat num caminho UNC ja abre a conexao SMB no Windows (o mesmo do aviso-leitura.js)
const REDE = /^[\\/]{2}/;
// nome vindo do disco e dado de fora: controle e quebra (ASCII e Unicode) viram `?`, para nao abrir linha no aviso
const CONTROLE = /[\x00-\x1f\x7f-\x9f\u2028\u2029]/g;
// o que o shell expande (curinga, til, variavel, chave): o nome escrito nao e o caminho que sai. O alvosDoApagar ja
// recusa esses comandos; a guarda aqui deixa o descrever certo para quem o chamar sem ele.
const EXPANDE = /[*?[\]{}$`]|^~/;

/** O tamanho legivel, com a virgula decimal do portugues: bytes, KB ou MB. */
function tamanho(bytes) {
  if (bytes === 1) return '1 byte';
  if (bytes < 1024) return bytes + ' bytes';
  if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + ' KB';
  return String(Math.round(bytes / (1024 * 1024) * 10) / 10).replace('.', ',') + ' MB';
}

/** O caminho fora de `raiz` (ou a propria raiz): path.relative sobe com `..` ou, noutro disco, devolve absoluto. */
function foraDaRaiz(raiz, abs) {
  const rel = path.relative(raiz, abs);
  return !rel || rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel);
}

/** O nome mostrado: relativo a raiz quando esta dentro dela, senao o absoluto; sempre com `/` e sem controle. */
function nomeDe(raiz, abs) {
  return (foraDaRaiz(raiz, abs) ? abs : path.relative(raiz, abs)).replace(/\\/g, '/').replace(CONTROLE, '?');
}

/**
 * Percorre a pasta sem seguir atalho, em ordem de nome. `conta` e compartilhado entre os alvos: { itens, listados }.
 * Devolve { arquivos, pastas, atalhos, bytes, nomes, parou, ilegiveis, semLeitura } - `semLeitura` quando a propria
 * pasta do alvo nao abriu (o que tem dentro nao foi visto).
 */
function percorrer(raiz, abs, conta) {
  const r = { arquivos: 0, pastas: 0, atalhos: 0, bytes: 0, nomes: [], parou: false, ilegiveis: 0, semLeitura: false };
  const pilha = [abs];
  while (pilha.length) {
    const dir = pilha.pop();
    let entradas;
    try { entradas = fs.readdirSync(dir, { withFileTypes: true }); } catch {
      if (dir === abs) r.semLeitura = true; else r.ilegiveis++;
      continue;
    }
    entradas.sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; });
    const subpastas = [];
    for (const ent of entradas) {
      if (conta.itens >= TETO_DE_ITENS) { r.parou = true; return r; }
      conta.itens++;
      const filho = path.join(dir, ent.name);
      if (ent.isSymbolicLink()) { r.atalhos++; continue; } // so o atalho sai: nao desce nem soma o destino
      if (ent.isDirectory()) { r.pastas++; subpastas.push(filho); continue; }
      r.arquivos++;
      try { r.bytes += fs.lstatSync(filho).size; } catch { r.ilegiveis++; }
      if (conta.listados < ARQUIVOS_LISTADOS) { conta.listados++; r.nomes.push(nomeDe(raiz, filho)); }
    }
    // a pilha tira do fim: as subpastas entram ao contrario para a primeira em ordem de nome sair primeiro
    for (let i = subpastas.length - 1; i >= 0; i--) pilha.push(subpastas[i]);
  }
  return r;
}

/** A linha da pasta percorrida. `antes`: os itens que os alvos de cima ja gastaram do teto somado. */
function linhaDaPasta(nome, r, antes) {
  if (r.semLeitura) return 'pasta "' + nome + '": sem leitura, o conteudo nao foi conferido';
  if (!r.arquivos && !r.pastas && !r.atalhos && !r.parou && !r.ilegiveis) return 'pasta "' + nome + '": vazia';
  const corpo = r.arquivos + ' arquivo(s) em ' + (r.pastas + 1) + ' pasta(s), ' + tamanho(r.bytes) +
    (r.atalhos ? ', ' + r.atalhos + ' atalho(s) (so o atalho sai)' : '') +
    (r.ilegiveis ? ', ' + r.ilegiveis + ' item(ns) sem leitura' : '');
  const parou = 'a contagem' + (antes ? ', somada com os alvos acima,' : '') + ' parou em ' + TETO_DE_ITENS +
    ' itens; ate ali, ';
  return 'pasta "' + nome + '": ' + (r.parou ? parou : '') + corpo;
}

/**
 * As linhas do que `alvos` (os nomes do comando, como escritos) apagariam, resolvidos contra `cwd` (o do comando,
 * absoluto; sem ele, nenhuma linha: resolver contra outra pasta mostraria o alvo errado).
 */
function descrever(alvos, cwd, raiz) {
  if (typeof cwd !== 'string' || !path.isAbsolute(cwd) || REDE.test(cwd)) return [];
  const linhas = [];
  const conta = { itens: 0, listados: 0 };
  for (const alvo of alvos) {
    const escrito = String(alvo).replace(CONTROLE, '?');
    if (!escrito) { linhas.push('"": nome vazio, nao conferido'); continue; }
    // o nome cru: o `?` do escrito pode ser um controle trocado
    if (EXPANDE.test(String(alvo))) { linhas.push('"' + escrito + '": o shell expande o nome, nao conferido'); continue; }
    // o cwd ja e local (conferido acima): so o nome escrito leva a rede
    if (REDE.test(escrito)) { linhas.push('"' + escrito + '": caminho de rede, nao conferido'); continue; }
    const abs = path.resolve(cwd, String(alvo));
    const nome = nomeDe(raiz, abs);
    let st;
    try { st = fs.lstatSync(abs); } catch (err) {
      const codigo = err && err.code;
      linhas.push('"' + nome + '": ' + (codigo === 'ENOENT' || codigo === 'ENOTDIR' ? 'nao existe'
        : 'sem leitura' + (codigo ? ' (' + codigo + ')' : '') + ', nao conferido'));
      continue;
    }
    if (st.isSymbolicLink()) { linhas.push('atalho "' + nome + '": so o atalho sai, o destino fica'); continue; }
    if (!st.isDirectory()) { linhas.push('arquivo "' + nome + '": ' + tamanho(st.size)); continue; }
    if (conta.itens >= TETO_DE_ITENS) {
      linhas.push('pasta "' + nome + '": nao contada (a contagem ja parou em ' + TETO_DE_ITENS + ' itens)');
      continue;
    }
    const antes = conta.itens;
    const r = percorrer(raiz, abs, conta);
    linhas.push(linhaDaPasta(nome, r, antes));
    for (const n of r.nomes) linhas.push('  ' + n);
    const faltam = r.arquivos - r.nomes.length;
    if (faltam > 0 && r.nomes.length) linhas.push('  ... e mais ' + (r.parou ? 'pelo menos ' : '') + faltam + ' arquivo(s)');
    else if (faltam > 0) linhas.push('  (sem nomes: os ' + ARQUIVOS_LISTADOS + ' da lista ja sairam nos alvos acima)');
  }
  return linhas;
}

/*
 * Item 8 do radar (D955): no apagar que PASSA (o `rm`/`Remove-Item` de arquivo nomeado e o `git rm` simples), quem cita
 * o nome do arquivo de codigo apagado - o require/import que vai quebrar depois. Busca fixa pelo `git grep` (texto, nao
 * analise de codigo), so dentro da raiz do projeto, com teto de nomes e de tempo; so aviso. O nome conta inteiro
 * (`util.js` nao casa `myutil.js`, `util.json` nem `util.js.map`; o ponto final da frase conta) e, sem a extensao, so
 * logo depois de `/` e antes de aspas ou crase (o `import x from "../lib/util"`). Fica de fora o `import util` do
 * Python e a citacao montada em tempo de execucao.
 */
const CITANTES_LISTADOS = 8; // quem cita, mostrado por nome apagado; e os nomes de cada linha "sem busca"
const NOMES_BUSCADOS = 5;    // nomes de codigo buscados num comando; o resto sai numa linha "sem busca"
const PRAZO_DA_BUSCA_MS = 3000; // todas as buscas juntas; o que nao coube sai numa linha "sem busca"
const FOLGA_MINIMA_MS = 100; // com menos que isto de prazo o git nem sobe: o processo nao cabe
// o disco padrao do Windows e do macOS nao separa caixa: `LIB/Util.js` e o mesmo arquivo, e a citacao nele conta
const SEM_CAIXA = process.platform === 'win32' || process.platform === 'darwin';
const CABECALHO = 'sworn: o apagar segue. Estes arquivos citam o nome do arquivo apagado e podem quebrar sem ele ' +
  '(busca de texto no git, so aviso: confira cada citacao antes de seguir):';
// D989: so linhas "sem busca": nada foi achado, e o aviso nao pode dizer que ha quem cite
const CABECALHO_SEM_BUSCA = 'sworn: o apagar segue. Nao deu para ver quem cita o nome do arquivo apagado (so aviso):';
// por que um nome de codigo ficou sem busca, na ordem das linhas do aviso
const MOTIVOS = [
  ['leitura', 'o arquivo nao abriu para leitura'],
  ['teto', 'a busca vai so ate ' + NOMES_BUSCADOS + ' nomes por comando'],
  ['prazo', 'a busca passou de ' + PRAZO_DA_BUSCA_MS / 1000 + ' s'],
  ['git', 'o git nao respondeu']
];

function escaparEre(s) { return s.replace(/[.[\]()*+?{}|^$\\]/g, '\\$&'); }

// o git do Windows le a classe do padrao byte a byte, e o fim destes sinais cai na faixa das letras: vao por extenso, do
// BOM a pontuacao larga. limite: outro sinal nao ASCII colado ao nome, ou texto em ideogramas, esconde a citacao
const SINAIS_ANTES = Array.from('\ufeff\u00a0\u201c\u201d\u201e\u2018\u2019\u201a\u00ab\u00bb\u2039\u203a\u2013\u2014\u2026\u2022\u00b7\u2192' +
  '\uff08\uff1a\uff0c\u3001\u3002\u300c\u300e\u300a\u3010').join('|');

/** O ERE do `git grep` que acha a citacao de `base` (o nome com a extensao). */
function padraoDaCitacao(base) {
  const tronco = base.replace(/\.[^.]+$/, '');
  // antes do nome tambem nao conta a letra com acento (`ação.js` nao cita `o.js`)
  // depois do nome: o que nao e letra, digito, `_`, `.` ou `-`; ou o ponto que nao segue em nome (`util.js.` sim,
  // `util.js.map` nao); ou o fim da linha
  let re = '(^|[^A-Za-z0-9_.À-ÿ-]|' + SINAIS_ANTES + ')' + escaparEre(base) + '([^A-Za-z0-9_.-]|\\.([^A-Za-z0-9_]|$)|$)';
  if (tronco && tronco !== base) re += '|/' + escaparEre(tronco) + '[\'"`]';
  return re;
}

/** Os nomes entre aspas, sem controle, ate CITANTES_LISTADOS; o resto vira "... e mais N arquivo(s)". */
function listaDeNomes(nomes) {
  const mostrados = nomes.slice(0, CITANTES_LISTADOS).map(function (f) { return '"' + f.replace(CONTROLE, '?') + '"'; });
  return mostrados.join(', ') + (nomes.length > CITANTES_LISTADOS ?
    ' ... e mais ' + (nomes.length - CITANTES_LISTADOS) + ' arquivo(s)' : '');
}

/**
 * Uma busca: a lista de quem cita `abs` (caminhos relativos a `raiz`, vazia quando ninguem cita), 'prazo' ou 'git'
 * quando a busca nao chegou ao fim, ou null quando `raiz` nao esta num repositorio git (nada a buscar). O 128 e todo
 * erro fatal do git (D989: o repositorio de outro dono, o indice quebrado): so o texto dele, em ingles pelo LC_ALL,
 * separa o "fora de repositorio" do que ficou sem busca (o `.git` que aponta para pasta que falta diz so "not a git
 * repository: <pasta>").
 */
function buscarQuemCita(git, raiz, abs, resta) {
  const args = ['grep', '-l', '-z', '-I', '-E'].concat(SEM_CAIXA ? ['-i'] : [],
    ['--untracked', '-e', padraoDaCitacao(path.basename(abs)), '--', '.']);
  const r = git.rodar(raiz, args, { timeout: resta, maxBuffer: 1024 * 1024, env: { LC_ALL: 'C' } });
  if (r.error && r.error.code === 'ETIMEDOUT') return 'prazo';
  if (git.ok(r)) return r.stdout.split('\0').filter(Boolean);
  if (!r.error && r.status === 1) return []; // o git grep sai 1 quando ninguem cita
  if (!r.error && r.status === 128 && /not a git repository \(or any/i.test(String(r.stderr))) return null;
  return 'git';
}

/**
 * O aviso de quem cita os `nomes` (resolvidos contra `cwd`), ou null quando ninguem cita e nada ficou sem busca. So
 * entra o nome escrito como caminho local (sem curinga, til, variavel nem rede: esse nem e lido), dentro de `raiz`, que
 * e arquivo comum de codigo; o teto de nomes conta so esses. A busca corre so dentro de `raiz`; os apagados no mesmo
 * comando nao entram como quem cita. O nome que ficou sem busca sai numa linha com o motivo, nunca como "ninguem cita".
 */
function quemCita(nomes, cwd, raiz) {
  if (!Array.isArray(nomes) || !nomes.length || typeof cwd !== 'string' || !path.isAbsolute(cwd) || REDE.test(cwd) ||
    typeof raiz !== 'string' || !path.isAbsolute(raiz) || REDE.test(raiz)) return null;
  // carregados so aqui: o descrever, que roda na negacao, nao paga estes dois require
  const ehArquivoDeCodigo = require('./saude.js').ehArquivoDeCodigo;
  const git = require('./git.js');
  const chave = function (abs) {
    const rel = path.relative(raiz, abs).replace(/\\/g, '/');
    return SEM_CAIXA ? rel.toLowerCase() : rel;
  };
  const apagados = [];
  const excluidos = new Set(); // a chave de cada apagado: o mesmo arquivo escrito de dois jeitos conta uma vez
  for (const n of nomes) {
    const escrito = String(n);
    // o nome cru: o que o shell expande nao e o caminho que sai, e o lstat no UNC ja abre a conexao SMB
    if (!escrito || EXPANDE.test(escrito) || REDE.test(escrito)) continue;
    const abs = path.resolve(cwd, escrito);
    // fora do projeto a busca nao chega: o arquivo de mesmo nome dentro dele nao e o apagado
    if (foraDaRaiz(raiz, abs) || excluidos.has(chave(abs))) continue;
    excluidos.add(chave(abs));
    apagados.push(abs);
  }
  const semBusca = { leitura: [], teto: [], prazo: [], git: [] };
  const deCodigo = apagados.filter(function (abs) {
    if (!ehArquivoDeCodigo(abs)) return false;
    try { return fs.lstatSync(abs).isFile(); } catch (err) {
      // so o que nao existe sai calado; o que nao abriu pode ser codigo, e diz que ficou sem busca
      if (!err || (err.code !== 'ENOENT' && err.code !== 'ENOTDIR')) semBusca.leitura.push(abs);
      return false;
    }
  });
  semBusca.teto = deCodigo.slice(NOMES_BUSCADOS);
  const fim = Date.now() + PRAZO_DA_BUSCA_MS;
  const linhas = [];
  for (const abs of deCodigo.slice(0, NOMES_BUSCADOS)) {
    const resta = fim - Date.now();
    if (resta < FOLGA_MINIMA_MS) { semBusca.prazo.push(abs); continue; }
    const achados = buscarQuemCita(git, raiz, abs, resta);
    if (achados === null) return null;
    if (typeof achados === 'string') { semBusca[achados].push(abs); continue; }
    const quem = achados.filter(function (f) { return !excluidos.has(chave(path.resolve(raiz, f))); });
    if (quem.length) linhas.push('  "' + nomeDe(raiz, abs) + '" e citado em: ' + listaDeNomes(quem));
  }
  const cabecalho = linhas.length ? CABECALHO : CABECALHO_SEM_BUSCA;
  for (const [motivo, texto] of MOTIVOS) {
    if (!semBusca[motivo].length) continue;
    linhas.push('  sem busca, porque ' + texto + ' (confira com `git grep`): ' +
      listaDeNomes(semBusca[motivo].map(function (abs) { return nomeDe(raiz, abs); })));
  }
  return linhas.length ? cabecalho + '\n' + linhas.join('\n') : null;
}

module.exports = { descrever, quemCita, foraDaRaiz, TETO_DE_ITENS, ARQUIVOS_LISTADOS, CITANTES_LISTADOS, NOMES_BUSCADOS };
