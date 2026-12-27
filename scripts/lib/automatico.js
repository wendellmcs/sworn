'use strict';
// D1024: a base das automacoes, que concluem sem perguntar. Toda acao que grava no projeto passa por agir(): respeita a
// chave que desliga e o teto por sessao, guarda o antes, grava, e devolve a linha que diz o que fez, como desfazer
// (scripts/desfazer.js) e como desligar. O que a pessoa desfez nao volta, e o que falhou nao repete na mesma sessao.
// Cada acao mora em .claude/sworn/automatico/<n>/: o acao.json e, de cada arquivo, a copia do antes (0, 1, ...), a do que
// a acao gravou (0.novo) e, se alguem o desfez, a do que havia na hora (0.atual).
// atalho: as pastas das acoes nao se podam. limite: poucas por projeto, cada uma do tamanho do que mudou. trocar quando: uma automacao passar a gravar mais de uma vez por dia no mesmo projeto.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const caminho = require('./caminho.js');
const estado = require('./estado.js');
const jsonio = require('./jsonio.js');
const { caminhoParaShell, causaDoErro, ehObjeto } = require('./texto.js');

const PASTA = '.claude/sworn/automatico';
// A peca que ja tinha a propria chave de desligar: ela segue valendo.
// D1029: a do paralelo e a chave do bloco da abertura (lib/paralelismo.js): quem calou o bloco calou a ordem.
const CHAVE_ANTIGA = { aprender: 'sugerirAprender', radar: 'oferecerRadar', auditar: 'auditarNaAbertura',
  atalhos: 'atalhosNaAbertura', paralelo: 'paralelismo' };
// As pecas que a chave `automatico` aceita. O nome vai na linha que ensina a desligar.
const PECAS = ['aprender', 'calibrar', 'auditar', 'init', 'marcha', 'prova', 'atualizacao', 'referencia', 'radar', 'elevar',
  'design', 'atalhos', 'esforco', 'harness', 'modelos', 'vigia', 'paralelo', 'fundo'];

/**
 * A automacao esta ligada? `automatico: false` desliga todas; `automatico: { peca: false }`, uma. O valor que nao e
 * booleano tambem desliga: quem o escreveu queria mudar algo, e o aviso de tipo diz o que. Sem o objeto do projeto, nao: o projeto.json que nao se leu pode ter desligado a peca. Quem nao tem projeto passa {}.
 */
function ligada(projeto, peca) {
  if (!ehObjeto(projeto)) return false;
  const a = ehObjeto(projeto.automatico) ? projeto.automatico[peca] : projeto.automatico;
  if (a !== undefined && a !== true) return false;
  return !(CHAVE_ANTIGA[peca] && projeto[CHAVE_ANTIGA[peca]] === false);
}

/** O `valor` da chave por cima de todas as pecas em `geral` (true ou false): mexer numa nao muda as outras. */
function sobreTodas(geral, valor) {
  return Object.assign({}, ...PECAS.map(function (p) { return { [p]: geral }; }), valor);
}

/** O que ha de errado na chave `automatico`, em frases; [] quando ela falta ou esta certa. O nome que veio do arquivo nao
 *  entra na frase: ela vai para o texto do gancho. */
function erros(valor) {
  if (valor === undefined || typeof valor === 'boolean') return [];
  if (!ehObjeto(valor)) return ['automatico tem de ser true, false ou objeto com true ou false por peca'];
  const estranha = Object.keys(valor).some(function (p) { return PECAS.indexOf(p) === -1; });
  return (estranha ? ['automatico tem peca desconhecida (vale: ' + PECAS.join(', ') + ')'] : []).concat(
    PECAS.filter(function (p) { return p in valor && typeof valor[p] !== 'boolean'; })
      .map(function (p) { return 'automatico.' + p + ' tem de ser true ou false'; }));
}

/** Gasta uma das `teto` tentativas da peca nesta sessao. A marca sai ANTES de agir: a falha nao vira laco. */
function tentar(sessao, peca, teto) {
  let pode = false;
  estado.alterar(sessao, function (s) {
    const t = ehObjeto(s.automaticoTentativas) ? s.automaticoTentativas : {};
    const n = Number.isFinite(t[peca]) ? t[peca] : 0;
    pode = n < teto;
    if (pode) t[peca] = n + 1;
    s.automaticoTentativas = t;
    return s;
  });
  return pode;
}

function impressao(bytes) { return bytes === null ? null : crypto.createHash('sha256').update(bytes).digest('hex'); }

/** Os bytes do arquivo; null quando ele nao existe. Outro erro sobe: "nao se le" nao e "nao existe". */
function bytesDe(arquivo) {
  try { return fs.readFileSync(arquivo); } catch (e) {
    if (e && e.code === 'ENOENT') return null;
    throw e;
  }
}

// O Windows abre o .git por outros nomes: com ponto ou espaco no fim, com `:` e pelo nome curto (GIT~1). O `rel` do
// desfazer vem do acao.json, que um repositorio clonado pode trazer: nenhum segmento assim se grava, em sistema nenhum.
const NOME_QUE_ENGANA = /(^|\/)(\.git|[^/]*[. ]|[^/]*:[^/]*|[^/]*~\d[^/]*)(\/|$)/i;

/** O caminho absoluto de `rel` para gravar. Recusa o que sai do projeto, o .git e a propria pasta das acoes. */
function alvo(raiz, rel) {
  const limpo = typeof rel === 'string' ? caminho.relativoAoProjeto(rel, raiz) : null;
  if (!limpo || NOME_QUE_ENGANA.test(limpo) || (limpo + '/').toLowerCase().startsWith(PASTA + '/')) {
    throw new Error('caminho que a automacao nao grava: ' + String(rel));
  }
  return caminho.paraGravar(raiz, limpo);
}

function por(arquivo, bytes) {
  if (bytes === null) { caminho.apagarArquivo(arquivo); return; }
  fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  fs.writeFileSync(arquivo, bytes);
}

/** Devolve cada `{ abs, rel }` ao que `campo` guarda. Devolve os que nao voltaram: a volta pode falhar pelo mesmo motivo.
 *  O que falhou ao voltar mas ja esta como `campo` (a ida nem chegou a muda-lo) conta como voltado. */
function voltar(lista, campo) {
  return lista.filter(function (m) {
    try { por(m.abs, m[campo]); return false; } catch (e) {
      try { return impressao(bytesDe(m.abs)) !== impressao(m[campo]); } catch (e2) { return true; }
    }
  });
}

/** Outra sessao mudou este arquivo depois de a acao o gravar? O que ela devolveu ao de antes nao conta: nada ficou da
 *  acao. O que nao se le fica com a volta, que diz a falha. */
function deOutra(m) {
  try { return [m.novo, m.antes].map(impressao).indexOf(impressao(bytesDe(m.abs))) === -1; } catch (e) { return false; }
}

function pastaDa(raiz, n) { return caminho.paraGravar(raiz, PASTA + '/' + n); }

/** As acoes gravadas, da mais velha a mais nova. A pasta sem acao.json que se leia (processo morto no meio) nao entra. */
function acoes(raiz) {
  let nomes;
  try { nomes = fs.readdirSync(path.join(raiz, PASTA)); } catch (e) {
    if (e && (e.code === 'ENOENT' || e.code === 'ENOTDIR')) return [];
    throw e;
  }
  return nomes.filter(function (n) { return /^[1-9]\d{0,8}$/.test(n); }).map(Number).sort(function (a, b) { return a - b; })
    .map(function (n) {
      const a = jsonio.ler(path.join(raiz, PASTA, String(n), 'acao.json'), { objeto: true }).valor;
      return a && Array.isArray(a.arquivos) ? Object.assign(a, { n: n }) : null;
    }).filter(Boolean);
}

/** A pessoa ja desfez esta mesma acao? `assunto` diz qual (a regra, o arquivo); a desfeita nao se refaz sozinha. */
function foiDesfeita(raiz, peca, assunto) {
  return acoes(raiz).some(function (a) { return a.desfeita && a.peca === peca && a.assunto === assunto; });
}

/** Cria a pasta da proxima acao. O mkdir sem `recursive` e a trava: dois processos nunca ficam com o mesmo numero. */
function reservar(raiz) {
  const base = caminho.paraGravar(raiz, PASTA);
  fs.mkdirSync(base, { recursive: true });
  try { fs.writeFileSync(path.join(base, '.gitignore'), '*\n', { flag: 'wx' }); } catch (e) { if (e.code !== 'EEXIST') throw e; }
  let n = fs.readdirSync(base).reduce(function (m, x) { return /^\d{1,9}$/.test(x) ? Math.max(m, Number(x)) : m; }, 0) + 1;
  for (; ; n++) {
    try { fs.mkdirSync(path.join(base, String(n))); return n; } catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
}

/** Onde a pessoa acha, para voltar a mao, o que o arquivo `i` da acao `n` era. */
function oDeAntes(n, i, antes) {
  return antes === null ? 'ele nao existia antes da acao' : 'o de antes da acao esta em ' + PASTA + '/' + n + '/' + i;
}

function comandoDeDesfazer(n) { return 'node ' + caminhoParaShell(path.join(__dirname, '..', 'desfazer.js')) + ' ' + n; }

function linha(a) {
  return 'sworn (automatico): ' + a.fez + '. Desfazer: ' + comandoDeDesfazer(a.n) + '. Desligar: "' + a.peca +
    '": false no objeto "automatico" de .claude/sworn/projeto.json.';
}

/**
 * Grava `arquivos` ([{ rel, novo }]; `novo` texto ou Buffer, null apaga) como uma acao de `peca` sobre `assunto`.
 * Devolve { n, linha }, ou { motivo } sem ter mudado nada: 'desligada', 'desfeita', 'nada', 'mudou' ou 'teto'.
 * `lido`, no item, e o que quem chama leu para montar o `novo` (null: nao existia): com o arquivo outro agora, 'mudou',
 * sem gastar tentativa, para nao gravar por cima do que outra sessao pos. Cada arquivo se confere de novo logo antes da
 * sua gravacao: o que mudou ali tambem da 'mudou', com a tentativa ja gasta. Se uma gravacao falha no meio, o que ja mudou
 * volta e o erro sobe, dizendo o que ficou porque outra sessao mudou depois: quem chama e o gancho, que nunca
 * cai por causa disto. O registro sai antes da mudanca, e a marca `gravada` depois: o processo morto no meio ainda se
 * desfaz. So o arquivo cortado no meio da propria escrita nao: sem a marca, o desfazer recusa e diz onde esta a copia do
 * antes, como a volta que falha.
 * atalho: a ultima conferencia e a gravacao nao sao uma operacao so. limite: o que outra sessao gravar entre as duas chamadas se perde, e a copia do antes nao o tem. trocar quando: duas sessoes no mesmo arquivo perderem mudanca.
 */
function agir(o) {
  if (PECAS.indexOf(o.peca) === -1) throw new Error('peca desconhecida: ' + o.peca);
  if (!ligada(o.projeto, o.peca)) return { motivo: 'desligada' };
  if (foiDesfeita(o.raiz, o.peca, o.assunto)) return { motivo: 'desfeita' };
  const mudancas = o.arquivos.map(function (f) {
    const abs = alvo(o.raiz, f.rel);
    const novo = f.novo === null ? null : Buffer.from(f.novo);
    return { rel: f.rel, abs: abs, antes: bytesDe(abs), novo: novo, lido: f.lido };
  }).filter(function (m) { return impressao(m.antes) !== impressao(m.novo); });
  if (!mudancas.length) return { motivo: 'nada' };
  const mudou = function (m) {
    return m.lido !== undefined && impressao(m.lido === null ? null : Buffer.from(m.lido)) !== impressao(m.antes);
  };
  if (mudancas.some(mudou)) return { motivo: 'mudou' };
  if (!tentar(o.sessao, o.peca, o.teto === undefined ? 1 : o.teto)) return { motivo: 'teto' };

  const n = reservar(o.raiz);
  const pasta = pastaDa(o.raiz, n);
  mudancas.forEach(function (m, i) {
    if (m.antes !== null) fs.writeFileSync(path.join(pasta, String(i)), m.antes);
    if (m.novo !== null) fs.writeFileSync(path.join(pasta, i + '.novo'), m.novo);
  });
  const acao = { quando: new Date().toISOString(), sessao: String(o.sessao || ''), peca: o.peca, assunto: o.assunto, fez: o.fez,
    arquivos: mudancas.map(function (m) { return { rel: m.rel, antes: impressao(m.antes), depois: impressao(m.novo) }; }) };
  const feitas = [];
  let outraGravou = false;
  const registro = path.join(pasta, 'acao.json');
  estado.gravarAtomico(registro, JSON.stringify(acao, null, 2) + '\n');
  try {
    for (const m of mudancas) {
      if (impressao(bytesDe(m.abs)) !== impressao(m.antes)) { outraGravou = true; throw new Error(m.rel + ' mudou antes da gravacao'); }
      feitas.push(m);
      por(m.abs, m.novo);
      m.inteira = true;
    }
    estado.gravarAtomico(registro, JSON.stringify(Object.assign(acao, { gravada: true }), null, 2) + '\n');
  } catch (e) {
    // a gravacao cortada no meio volta sempre; a inteira que outra sessao mudou depois fica como esta, e se diz qual
    const alheias = feitas.filter(function (m) { return m.inteira && deOutra(m); });
    const presos = voltar(feitas.filter(function (m) { return alheias.indexOf(m) === -1; }), 'antes');
    if (alheias.length || presos.length) {
      const partes = alheias.map(function (m) {
        return 'outra sessao mudou o ' + m.rel + ', que ficou assim; ' + oDeAntes(n, mudancas.indexOf(m), m.antes);
      }).concat(presos.map(function (m) { return m.rel + ' ficou mudado; ' + oDeAntes(n, mudancas.indexOf(m), m.antes); }));
      // com arquivo de outra sessao o desfazer recusa a acao inteira: nao se manda rodar
      throw new Error([causaDoErro(e)].concat(partes, alheias.length ? [] : 'ou volte com ' + comandoDeDesfazer(n)).join('; '));
    }
    caminho.apagarArquivo(registro);
    if (outraGravou) return { motivo: 'mudou' };
    throw e;
  }
  return { n: n, linha: linha(Object.assign({ n: n }, acao)) };
}

// O que uma automacao fez num processo solto, que nao tem a quem falar: a linha espera o turno seguinte do projeto.
// Mora com o estado das sessoes, fora do repositorio: um clone nao traz texto para dentro da conversa.
// atalho: a linha some com a limpeza dos estados velhos. limite: o projeto parado por 7 dias nao a ouve, e a acao segue em .claude/sworn/automatico. trocar quando: alguem perder um aviso assim.
function idDoDito(raiz) {
  // o nome que o disco guarda: no Windows a caixa nao separa pastas, no Linux separa
  let real = path.resolve(raiz);
  try { real = fs.realpathSync.native(real); } catch (e) { /* a pasta que nao se le fica pelo nome */ }
  return 'dito-' + impressao(Buffer.from(real)).slice(0, 16);
}

function ditas(s) { return Array.isArray(s.linhas) ? s.linhas.filter(function (l) { return typeof l === 'string'; }) : []; }

function deixarDito(raiz, texto) {
  estado.alterar(idDoDito(raiz), function (s) { s.linhas = ditas(s).concat(texto); return s; });
}

/** As linhas que esperam, e as esquece: cada uma se diz uma vez. */
function porDizer(raiz) {
  const id = idDoDito(raiz);
  let linhas = ditas(estado.ler(id));
  if (linhas.length) estado.alterar(id, function (s) { linhas = ditas(s); s.linhas = []; return s; });
  return linhas;
}

// quantas linhas de cada lado do trecho provam que ele e o da acao
const VIZINHAS = 3;

/** Todas as `linhas` aparecem em `origem`, na mesma ordem? */
function emOrdem(linhas, origem) {
  let j = 0;
  for (const l of origem) if (j < linhas.length && linhas[j] === l) j++;
  return j === linhas.length;
}

/**
 * O `atual` sem o trecho que a acao pos: o pedaco de linhas que difere entre `antes` e `novo` tem de aparecer inteiro,
 * uma vez so e no mesmo lugar, dito pelas linhas vizinhas. O trecho so acrescentado pede um dos lados, para a regra do
 * lado poder ter saido; o que trocou texto da pessoa pede os dois. A ponta do arquivo sozinha nao prova o lugar: o posto
 * nela pede ainda que as vizinhas de agora ja estivessem la (vizinha que saiu passa, a que a pessoa pos nao). null
 * quando nao da: dai desfazer apagaria o trabalho de outro.
 */
function semOTrecho(atual, antes, novo) {
  if (atual === null || antes === null || novo === null) return null;
  const linhas = function (b) { return b.toString('latin1').split(/(?<=\n)/); };
  const a = linhas(antes);
  const d = linhas(novo);
  let i = 0;
  while (i < a.length && i < d.length && a[i] === d[i]) i++;
  let f = 0;
  while (f < a.length - i && f < d.length - i && a[a.length - 1 - f] === d[d.length - 1 - f]) f++;
  const posto = d.slice(i, d.length - f);
  const tirado = a.slice(i, a.length - f);
  const agora = linhas(atual);
  const onde = [];
  for (let k = 0; posto.length && k + posto.length <= agora.length; k++) {
    if (posto.every(function (l, j) { return agora[k + j] === l; })) onde.push(k);
  }
  if (onde.length !== 1) return null;
  const igual = function (x, y) { return x.length === y.length && x.every(function (l, j) { return l === y[j]; }); };
  const k = onde[0];
  const fim = k + posto.length;
  const acima = i ? igual(d.slice(Math.max(0, i - VIZINHAS), i), agora.slice(Math.max(0, k - Math.min(i, VIZINHAS)), k)) : k === 0;
  const abaixo = f ? igual(d.slice(d.length - f).slice(0, VIZINHAS), agora.slice(fim, fim + Math.min(f, VIZINHAS))) : fim === agora.length;
  const naPonta = (!f && abaixo && emOrdem(agora.slice(Math.max(0, k - VIZINHAS), k), d.slice(0, i))) ||
    (!i && acima && emOrdem(agora.slice(fim, fim + VIZINHAS), d.slice(d.length - f)));
  const provado = tirado.length ? acima && abaixo : (i && acima) || (f && abaixo) || naPonta;
  if (!provado) return null;
  agora.splice.apply(agora, [k, posto.length].concat(tirado));
  return Buffer.from(agora.join(''), 'latin1');
}

/** O nome da copia do que ha agora. A de uma tentativa anterior fica: pode ser a unica inteira do trabalho da pessoa. */
function copiaLivre(pasta, i) {
  let nome = i + '.atual';
  for (let t = 2; fs.existsSync(path.join(pasta, nome)); t++) nome = i + '.atual' + t;
  return nome;
}

/**
 * Desfaz a acao `n`: { ok: true, arquivos } ou { ok: false, motivo }, sem lancar. Tudo ou nada: o arquivo que mudou
 * depois, e de que nao da para tirar so o trecho da acao, segura todos. O que ja esta como antes conta como desfeito.
 */
function desfazer(raiz, n) {
  const feitas = [];
  let presos = [];
  try {
    const a = acoes(raiz).find(function (x) { return x.n === n; });
    if (!a) return { ok: false, motivo: 'nao ha acao ' + n + ' neste projeto' };
    if (a.desfeita) return { ok: false, motivo: 'a acao ' + n + ' ja foi desfeita em ' + a.desfeita };
    const pasta = pastaDa(raiz, n);
    const voltas = [];
    for (let i = 0; i < a.arquivos.length; i++) {
      const f = a.arquivos[i];
      const abs = alvo(raiz, f.rel);
      const antes = bytesDe(path.join(pasta, String(i)));
      const novo = bytesDe(path.join(pasta, i + '.novo'));
      if (impressao(antes) !== f.antes || impressao(novo) !== f.depois) {
        return { ok: false, motivo: 'a copia guardada de ' + f.rel + ' falta ou foi alterada' };
      }
      const atual = bytesDe(abs);
      const inteiro = impressao(atual) === f.depois || impressao(atual) === f.antes;
      const volta = inteiro ? antes : a.gravada ? semOTrecho(atual, antes, novo) : null;
      if (volta === null && !inteiro) {
        return { ok: false, motivo: f.rel + ' nao esta como a acao ' + n + ' o deixou; desfaca a mao: ' + oDeAntes(n, i, antes) };
      }
      voltas.push({ rel: f.rel, abs: abs, volta: volta, atual: atual, copia: copiaLivre(pasta, i) });
    }
    for (const v of voltas) if (v.atual !== null) fs.writeFileSync(caminho.paraGravar(raiz, PASTA + '/' + n + '/' + v.copia), v.atual);
    try {
      for (const v of voltas) { feitas.push(v); por(v.abs, v.volta); }
      const marcada = Object.assign({}, a, { desfeita: new Date().toISOString() });
      delete marcada.n;
      estado.gravarAtomico(path.join(pasta, 'acao.json'), JSON.stringify(marcada, null, 2) + '\n');
    } catch (e) {
      presos = voltar(feitas, 'atual');
      throw e;
    }
    return { ok: true, arquivos: a.arquivos.map(function (f) { return f.rel; }) };
  } catch (e) {
    return { ok: false, motivo: 'a acao ' + n + ' nao foi desfeita (' + causaDoErro(e) + '); ' + (presos.map(function (v) {
      return v.rel + ' ficou pela metade; ' + (v.atual === null ? 'antes ele nao existia'
        : 'o que havia nele esta em ' + PASTA + '/' + n + '/' + v.copia);
    }).join('; ') || 'nada mudou') };
  }
}

module.exports = { PASTA, PECAS, CHAVE_ANTIGA, ligada, sobreTodas, erros, tentar, foiDesfeita, acoes, agir, desfazer, deixarDito, porDizer };
