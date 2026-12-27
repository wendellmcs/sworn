'use strict';
const fs = require('node:fs');
const path = require('node:path');
const ambiente = require('./ambiente.js');
const efetivoLib = require('./efetivo.js');
const frases = require('./frases-sem-ganho.js');
const injetado = require('./injetado.js');
const instrucoes = require('./instrucoes.js');
const regraLib = require('./regra.js');
const rubrica = require('./rubrica.js');
const textoLib = require('./texto.js');
const varredura = require('./varredura.js');

const VAZIAS = new Set([
  'use', 'quando', 'para', 'com', 'sem', 'que', 'uma', 'um', 'o', 'a', 'os', 'as', 'de', 'do', 'da',
  'em', 'no', 'na', 'ao', 'e', 'ou', 'se', 'por', 'the', 'when', 'for', 'and', 'usuario', 'projeto',
  'coisa', 'precisar', 'pedir', 'fazer', 'ver', 'outra', 'no', 'antes', 'depois'
]);

function normalizar(t) {
  return String(t == null ? '' : t).toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .split(/\s+/).filter(Boolean);
}

function termos(descricao) {
  return new Set(normalizar(descricao).filter(function (p) { return p.length > 3 && !VAZIAS.has(p); }));
}

// D396/D398 (#10a): 1 termo em comum acusava 40 de 80 pares, 39 deles sem sobreposicao. Agora so com
// 2 termos em comum ou mais E a fracao de termos comuns (Jaccard: comuns / todos os termos do par) de
// 0,20 ou mais - medido 80/80 na bateria da 2b-1 (plano da 0.5.2, secao 7). O "nao" mais perto teve 0,111.
const MIN_TERMOS_COMUNS = 2;
const MIN_JACCARD = 0.20;

function sobreposicoes(skills) {
  const achados = [];
  const lista = (skills || []).map(function (s) { return { nome: s.nome, t: termos(s.descricao) }; });
  for (let i = 0; i < lista.length; i++) {
    for (let j = i + 1; j < lista.length; j++) {
      const comuns = Array.from(lista[i].t).filter(function (x) { return lista[j].t.has(x); });
      const todos = lista[i].t.size + lista[j].t.size - comuns.length;
      if (comuns.length >= MIN_TERMOS_COMUNS && comuns.length / todos >= MIN_JACCARD) {
        achados.push({ a: lista[i].nome, b: lista[j].nome, termos: comuns });
      }
    }
  }
  return achados;
}

// A chave do gatilho guarda a letra de qualquer alfabeto e o `+` e o `#` colados no fim da palavra: so o acento latino sai (C++ nao e C#).
// Colado a um numero, o sinal do nome de uma letra (C#8) e o dobrado (C++20) ficam no nome, e o numero vai a parte; o resto e pontuacao (issue#12).
function chaveDoGatilho(t) {
  return String(t == null ? '' : t).toLowerCase()
    .normalize('NFD').replace(/(\p{Script=Latin})[\u0300-\u036f]+/gu, '$1')
    .replace(/((?<![\p{L}\p{M}\p{N}+#])\p{L}[+#]|[+#]{2,})(?=\p{N})/gu, '$1 ')
    .replace(/(?<![\p{L}\p{M}\p{N}+#])[+#]+|[+#]+(?=\p{L})|(?<![+#])[+#](?=\p{N})|[^\p{L}\p{M}\p{N}\s+#]/gu, ' ')
    .split(/\s+/).filter(Boolean).join(' ');
}

function contradicoes(regras) {
  const porGatilho = new Map();
  for (const r of (regras || [])) {
    const chave = chaveDoGatilho(r.gatilho);
    if (!chave) continue;
    if (!porGatilho.has(chave)) porGatilho.set(chave, new Set());
    porGatilho.get(chave).add(String(r.acao).trim());
  }
  const achados = [];
  for (const [gatilho, acoes] of porGatilho) {
    if (acoes.size > 1) achados.push({ gatilho: gatilho, acoes: Array.from(acoes) });
  }
  return achados;
}

// A6-07: `description: >-` (ou `|`, `>`) e o YAML de bloco: o texto vem nas linhas recuadas de baixo. O match de uma
// linha devolvia o `>-`, e a skill sumia do cruzamento de sobreposicao. A dobrada e a literal viram uma linha so;
// a entre aspas sai sem elas, mesmo com `# comentario` depois do fecho ou seguindo nas linhas de baixo.
function entreAspas(v) {
  const dupla = /^"((?:[^"\\]|\\.)*)"(?:[ \t]+#.*)?$/.exec(v);
  // o escape da dupla vira o caractere que ele diz (`\n`, `\t`, `\"`, `é`), como o YAML le
  if (dupla) {
    return dupla[1].replace(/\\(u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|.)/g, function (_, e) {
      if (e.length > 1) return String.fromCharCode(parseInt(e.slice(1), 16));
      return { n: '\n', t: '\t', r: '\r', '0': '\0' }[e] || e;
    });
  }
  const simples = /^'((?:[^']|'')*)'(?:[ \t]+#.*)?$/.exec(v);
  return simples ? simples[1].replace(/''/g, "'") : null;
}

function descricaoDe(texto) {
  const linhas = String(texto || '').split(/\r?\n/);
  for (let i = 0; i < linhas.length; i++) {
    const m = /^description:[ \t]*(.*)$/i.exec(linhas[i]);
    if (!m) continue;
    const valor = m[1].trim();
    const abaixo = [];
    for (let j = i + 1; j < linhas.length && (/^[ \t]/.test(linhas[j]) || linhas[j].trim() === ''); j++) {
      if (linhas[j].trim()) abaixo.push(linhas[j].trim());
    }
    const aspas = entreAspas(valor);
    if (aspas !== null) return aspas;
    // a entre aspas que nao fecha na linha segue nas de baixo, dobrada com espaco como o YAML faz
    const juntas = /^["']/.test(valor) ? entreAspas([valor].concat(abaixo).join(' ')) : null;
    if (juntas !== null) return juntas;
    // o bloco (`>-`, `|`, `>2`, `|+ # nota`) comeca na linha de baixo; o escalar simples pode seguir nela tambem
    const bloco = /^[>|][1-9]?[+-]?[1-9]?(?:[ \t]+#.*)?$/.test(valor);
    // o ` # nota` depois do escalar simples e comentario, como depois das aspas
    const simples = valor.replace(/(?:^|[ \t]+)#.*$/, '');
    return (bloco || !simples ? [] : [simples]).concat(abaixo).join(' ');
  }
  return '';
}

function lerSkills(cwd) {
  const nomes = ambiente.detectar(cwd).skills;
  return nomes.map(function (nome) {
    let descricao = '';
    let texto = '';
    try {
      texto = fs.readFileSync(path.join(cwd, '.claude', 'skills', nome, 'SKILL.md'), 'utf8');
      descricao = descricaoDe(texto);
    } catch (e) { /* skill sem SKILL.md legivel */ }
    return { nome: nome, descricao: descricao, texto: texto };
  });
}

// D615 (L10 do censo da D612): as skills do proprio plugin, com o nome como o ambiente as lista (sworn:<nome>).
// Entram so no cruzamento com as do projeto: o corpo delas carrega so quando chamadas, entao o peso nao as soma.
const PASTA_DO_PLUGIN = path.join(__dirname, '..', '..', 'skills');

function lerSkillsDoPlugin() {
  let nomes = [];
  try { nomes = fs.readdirSync(PASTA_DO_PLUGIN); } catch (e) { return []; }
  const saida = [];
  for (const nome of nomes) {
    try {
      const texto = fs.readFileSync(path.join(PASTA_DO_PLUGIN, nome, 'SKILL.md'), 'utf8');
      saida.push({ nome: 'sworn:' + nome, descricao: descricaoDe(texto) });
    } catch (e) { /* pasta sem SKILL.md */ }
  }
  return saida;
}

// F4b: o que pesa na conversa, em tokens: os arquivos de instrucao do projeto, a linha de cada skill do plugin que a
// sessao lista desde o comeco (nome e descricao; o corpo so carrega quando a skill e chamada) e o texto que os ganchos
// injetaram. Injetado nao medido nunca vira zero: fica null e o total diz que esta incompleto.
function pesoEmTokens(peso, plugin, inj) {
  const skillsDoPlugin = plugin.reduce(function (s, p) {
    return s + instrucoes.tokensEstimados((p.nome + ': ' + p.descricao).length);
  }, 0);
  const injetadoTokens = inj && inj.medido ? instrucoes.tokensEstimados(inj.total.caracteres) : null;
  const r = {
    projeto: peso.tokens,
    skillsDoPlugin: skillsDoPlugin,
    injetado: injetadoTokens,
    total: peso.tokens + skillsDoPlugin + (injetadoTokens || 0),
    completo: injetadoTokens !== null,
    metodo: instrucoes.METODO_TOKENS
  };
  if (!r.completo) r.falta = 'o injetado pelos ganchos (' + (inj && inj.motivo ? inj.motivo : 'nao medido') + ')';
  return r;
}

/** Os pares projeto x plugin (a = do projeto, b = do plugin); par entre duas do mesmo lado fica de fora. */
function cruzarComPlugin(doProjeto, doPlugin) {
  const doLado = new Set(doPlugin.map(function (s) { return s.nome; }));
  return sobreposicoes(doProjeto.concat(doPlugin)).filter(function (p) {
    return !doLado.has(p.a) && doLado.has(p.b);
  });
}

// Limite de CARGA do MEMORY.md, da documentacao oficial do Claude Code (memory.md): so as
// primeiras 200 linhas ou 25 KB entram na sessao, o que vier primeiro. NAO e o teto de
// instrucao do limites.json (esse e medido por nos, e nao soma o MEMORY.md): e o da doc.
// "25 KB": a doc nao diz se sao 25.000 ou 25.600 bytes. Usamos 25.000, o menor, que avisa antes.
const CARGA_LINHAS = 200;
const CARGA_BYTES = 25000;
const CARGA_FONTE = 'documentacao oficial do Claude Code, memory.md: carrega as primeiras 200 linhas ou 25 KB do MEMORY.md, o que vier primeiro';
const CARGA_NOTA = '"25 KB" lido como 25.000 bytes; a doc nao diz se sao 25.000 ou 25.600 (o menor avisa antes)';
const METODO_MEMORIA = 'linha = trecho terminado em \\n (o \\n final nao abre linha nova; \\r do fim nao conta no tamanho da linha); bytes em UTF-8, do arquivo inteiro; ' +
  'fora da carga: linhas e bytes saem do mesmo corte, o que vier primeiro. ' +
  'Cortou por linhas: linhas de fora = as depois da 200a, bytes de fora = os do inicio da linha 201 em diante. ' +
  'Cortou por bytes: bytes de fora = os depois dos 25.000, linhas de fora = as que nao cabem inteiras nos 25.000 (a linha cortada no meio conta como de fora)';

function naoMedida(causa, motivo, caminho) {
  const m = { medida: false, causa: causa, motivo: motivo };
  if (caminho) m.caminho = caminho;
  return m;
}

// H6e4: o aproveitamento e uma chave do relatorio, nao o relatorio; se a soma falhar, so ela sai como nao medida.
function somarAproveitamento(cwd) {
  try {
    return require('./aproveitamento.js').somar(cwd);
  } catch (e) {
    return { medido: false, motivo: 'nao medido: a soma dos fechada.json falhou (' + textoLib.causaDoErro(e) + ')' };
  }
}

// A dica do erro de leitura depende do codigo: "confira o caminho" so serve a quem errou o caminho.
function dicaDeLeitura(codigo) {
  if (codigo === 'ENOENT' || codigo === 'ENOTDIR') return 'confira o caminho passado em --memoria';
  if (codigo === 'EISDIR') return 'o caminho passado em --memoria e uma pasta, passe o arquivo MEMORY.md';
  if (codigo === 'EACCES' || codigo === 'EPERM') return 'confira a permissao de leitura do arquivo passado em --memoria';
  return 'confira o arquivo passado em --memoria';
}

// Mede o MEMORY.md contra o limite de carga. Nunca some calada: sem caminho ou sem leitura
// devolve "nao medida" com a causa. O caminho vem de quem chama (a skill), nunca adivinhado.
function medirMemoria(caminho) {
  if (!caminho) {
    return naoMedida('sem-caminho', 'nao medida: nenhum caminho do MEMORY.md foi passado (argumento --memoria <caminho>)');
  }
  let buf;
  try {
    buf = fs.readFileSync(caminho);
  } catch (e) {
    const codigo = (e && e.code) || 'ERRO';
    return naoMedida(codigo, 'nao medida: nao consegui ler ' + caminho + ' (' + textoLib.causaDoErro(e) + '); ' + dicaDeLeitura(codigo), caminho);
  }

  const bytes = buf.length;
  // inicios[i] = posicao do primeiro byte da linha i+1. O \n final nao abre linha nova.
  const inicios = bytes > 0 ? [0] : [];
  for (let i = 0; i < bytes - 1; i++) {
    if (buf[i] === 10) inicios.push(i + 1);
  }
  const linhas = inicios.length;

  let maior = { numero: 0, bytes: 0 };
  for (let i = 0; i < linhas; i++) {
    let fim = i + 1 < linhas ? inicios[i + 1] : bytes;
    if (fim > inicios[i] && buf[fim - 1] === 10) fim--;
    if (fim > inicios[i] && buf[fim - 1] === 13) fim--;
    const tam = fim - inicios[i];
    if (tam > maior.bytes) maior = { numero: i + 1, bytes: tam };
  }

  const estouraLinhas = linhas > CARGA_LINHAS;
  const estouraBytes = bytes > CARGA_BYTES;
  let primeiro = null;
  if (estouraLinhas && estouraBytes) primeiro = inicios[CARGA_LINHAS] < CARGA_BYTES ? 'linhas' : 'bytes';
  else if (estouraLinhas) primeiro = 'linhas';
  else if (estouraBytes) primeiro = 'bytes';

  // As duas medidas de "fora" saem do MESMO corte, o que vier primeiro (`primeiro`).
  let fora = { linhas: 0, bytes: 0 };
  if (primeiro === 'linhas') {
    fora = { linhas: linhas - CARGA_LINHAS, bytes: bytes - inicios[CARGA_LINHAS] };
  } else if (primeiro === 'bytes') {
    // Linha dentro = comeca antes do byte 25.000 e o texto dela (sem o \n) termina ate ele. A cortada no meio conta como fora.
    let dentro = 0;
    while (dentro < linhas) {
      const fim = dentro + 1 < linhas ? inicios[dentro + 1] : bytes;
      let texto = fim > inicios[dentro] && buf[fim - 1] === 10 ? fim - 1 : fim;
      if (texto > inicios[dentro] && buf[texto - 1] === 13) texto--; // F3-19: o CR do CRLF tambem nao e texto
      if (inicios[dentro] >= CARGA_BYTES || texto > CARGA_BYTES) break;
      dentro++;
    }
    fora = { linhas: linhas - dentro, bytes: bytes - CARGA_BYTES };
  }

  return {
    medida: true,
    caminho: caminho,
    linhas: linhas,
    bytes: bytes,
    maiorLinha: maior,
    limite: { linhas: CARGA_LINHAS, bytes: CARGA_BYTES, fonte: CARGA_FONTE, nota: CARGA_NOTA },
    cabe: !estouraLinhas && !estouraBytes,
    primeiro: primeiro,
    foraDaCarga: fora,
    metodo: METODO_MEMORIA
  };
}

// Le o regras.md do projeto. Nunca cala: devolve a lista e o estado da leitura (chave `regras`, no
// molde da `memoria`). Sem o arquivo (ENOENT) e "nao lidas", mas nao e erro: o projeto pode nao ter regras.
function lerRegras(cwd) {
  const relativo = '.claude/sworn/regras.md';
  try {
    const lista = regraLib.parseRegras(fs.readFileSync(path.join(cwd, '.claude', 'sworn', 'regras.md'), 'utf8'));
    return { lista: lista, estado: { lidas: true, total: lista.length } };
  } catch (e) {
    const codigo = (e && e.code) || 'ERRO';
    const motivo = codigo === 'ENOENT'
      ? 'regras nao lidas: o projeto nao tem ' + relativo + '; as contradicoes entre regras nao foram conferidas (o /sworn:init cria esse arquivo)'
      : (e && e.code
        ? 'regras nao lidas: nao consegui ler ' + relativo + ' (' + textoLib.causaDoErro(e) + ')'
        // F3-18: sem `code` o arquivo abriu; o que falhou foi o parseRegras, e "(ERRO)" escondia isso
        : 'regras nao lidas: regras.md ilegivel: ' + textoLib.causaDoErro(e)) +
        '; as contradicoes entre regras nao foram conferidas. Confira o arquivo e rode /sworn:audit de novo';
    return { lista: [], estado: { lidas: false, causa: codigo, motivo: motivo } };
  }
}

// Colheita 10-20, item 15 (D674): a instrucao engorda sem ninguem ver. Cada memoria (os .md ao lado do MEMORY.md) e
// cada regra ganham idade; fria = mais de 90 dias sem mudar. Sem IA: mtime, git blame e o mesmo cruzamento de termos das
// skills. Aposentar e proposta da skill (mv, com o sim do dono); aqui nada se move.
const DIAS_FRIA = 90;
const DIA_MS = 86400000;

function dias(agora, ms) { return Math.max(0, Math.floor((agora - ms) / DIA_MS)); }

function idadeDasMemorias(caminho, agora) {
  if (typeof caminho !== 'string' || !caminho) {
    return naoMedida('sem-caminho', 'nao medidas: nenhum caminho do MEMORY.md foi passado (argumento --memoria <caminho>)');
  }
  // Pasta no lugar do MEMORY.md: o dirname mediria a pasta de cima, que nao e a das memorias.
  let ehPasta = false;
  try { ehPasta = fs.statSync(caminho).isDirectory(); } catch (e) { /* nao existe: a pasta de cima ainda se mede */ }
  if (ehPasta) return naoMedida('EISDIR', 'nao medidas: ' + dicaDeLeitura('EISDIR'), caminho);
  const pasta = path.dirname(caminho);
  let nomes;
  try { nomes = fs.readdirSync(pasta, { withFileTypes: true }); } catch (e) {
    return naoMedida((e && e.code) || 'ERRO', 'nao medidas: nao consegui ler a pasta ' + pasta + ' (' + textoLib.causaDoErro(e) +
      '); confira o caminho passado em --memoria e a permissao de leitura da pasta', pasta);
  }
  const lista = [];
  const descricoes = [];
  const ilegiveis = [];
  for (const ent of nomes) {
    if (!ent.isFile() || !/\.md$/i.test(ent.name) || ent.name.toLowerCase() === path.basename(caminho).toLowerCase()) continue;
    const f = path.join(pasta, ent.name);
    let d;
    try { d = dias(agora, fs.statSync(f).mtimeMs); } catch (e) {
      if (!e || e.code !== 'ENOENT') ilegiveis.push({ arquivo: ent.name, causa: (e && e.code) || 'ERRO' });
      continue; // ENOENT: sumiu no meio, fica de fora
    }
    lista.push({ arquivo: ent.name, dias: d, fria: d > DIAS_FRIA });
    try {
      descricoes.push({ nome: ent.name, descricao: descricaoDe(fs.readFileSync(f, 'utf8')) });
    } catch (e) { ilegiveis.push({ arquivo: ent.name, causa: (e && e.code) || 'ERRO' }); }
  }
  lista.sort(function (a, b) { return a.arquivo < b.arquivo ? -1 : 1; });
  descricoes.sort(function (a, b) { return a.nome < b.nome ? -1 : 1; });
  return {
    medida: true, pasta: pasta, total: lista.length, limiteDias: DIAS_FRIA, lista: lista,
    frias: lista.filter(function (x) { return x.fria; }).map(function (x) { return x.arquivo; }),
    duplicadas: sobreposicoes(descricoes), ilegiveis: ilegiveis
  };
}

/** Dias desde a ultima mudanca de cada regra, pelo git blame do regras.md; fora do git (ou sem resposta), null = nao sei. */
function idadeDasRegras(cwd, regras, agora) {
  const saida = require('./git.js').correr(cwd, ['blame', '--line-porcelain', '--', '.claude/sworn/regras.md'], { timeout: 3000 });
  const quando = {};
  if (saida !== null) {
    let atual = 0;
    for (const l of saida.split('\n')) {
      const h = /^[0-9a-f]{40}(?:[0-9a-f]{24})? \d+ (\d+)/.exec(l);
      if (h) { atual = Number(h[1]); continue; }
      const t = /^author-time (\d+)$/.exec(l);
      if (t && atual) quando[atual] = Number(t[1]) * 1000;
    }
  }
  return (regras || []).map(function (r) {
    const ms = quando[r.linha];
    const d = ms === undefined ? null : dias(agora, ms);
    return { linha: r.linha, gatilho: r.gatilho, dias: d, fria: d !== null && d > DIAS_FRIA };
  });
}

/**
 * D1043: a persona e o ritual nas instrucoes do projeto. Le o CLAUDE.md e o AGENTS.md, as fontes que pesam (as de
 * consulta nao), as regras, as skills e os agentes; o mesmo arquivo citado duas vezes conta uma. `naoLidos` traz o que
 * existe, nao se le e nao esta em `peso.naoLidos` (o contar nao le os agentes).
 */
function frasesDoProjeto(cwd, peso, agentes) {
  const vistos = new Set();
  const textos = [];
  const naoLidos = [];
  const alvos = ['CLAUDE.md', 'AGENTS.md', '.claude/CLAUDE.md'].concat(peso.tokensPorArquivo.map(function (t) { return t.arquivo; }),
    agentes.map(function (a) { return '.claude/agents/' + a.replace(/\.md$/i, '') + '.md'; }));
  for (const rel of alvos) {
    try {
      const real = fs.realpathSync.native(path.resolve(cwd, rel));
      if (vistos.has(real)) continue;
      vistos.add(real);
      textos.push({ arquivo: rel, texto: fs.readFileSync(real, 'utf8') });
    } catch (e) {
      if (e.code !== 'ENOENT' && !peso.naoLidos.some(function (n) { return n.indexOf(rel + ' (') === 0; })) {
        naoLidos.push(rel + ' (' + (e.code || 'ERRO') + ')');
      }
    }
  }
  return { achadas: frases.achar(textos), naoLidos: naoLidos };
}

// `opcoes.memoria`: caminho do MEMORY.md, passado pela skill. A medida sai a parte, na chave
// `memoria`; o teto de instrucao (`peso`) nao a soma (D288). Valor que nao e texto (so pela API: o
// auditar.js ja filtra) nao vira caminho: vira "nao medida" com a causa `caminho-invalido`.
function auditar(cwd, projeto, opcoes) {
  const skills = lerSkills(cwd);
  const pedida = opcoes ? opcoes.memoria : null;
  const memoria = pedida && typeof pedida !== 'string'
    ? naoMedida('caminho-invalido', 'nao medida: --memoria precisa de um caminho em texto (recebi ' + (Array.isArray(pedida) ? 'lista' : typeof pedida) + ')')
    : medirMemoria(pedida ? path.resolve(cwd, pedida) : null);
  const lidas = lerRegras(cwd);
  const regras = lidas.lista;
  const agora = opcoes && Number.isFinite(opcoes.agora) ? opcoes.agora : Date.now();

  const foraDaRubrica = [];
  for (const s of skills) {
    if (!s.texto) continue;
    const r = rubrica.conferir(s.texto);
    if (!r.ok) foraDaRubrica.push({ skill: s.nome, erros: r.erros });
  }

  // T11-3/D370: sem projeto.json (projeto falsy) o peso usa os candidatos a fonte canonica da
  // varredura, como o init; com projeto, o que ele declara manda (D368) e nao se varre nada.
  let candidatos;
  if (!projeto) {
    const r = varredura.listar(cwd);
    candidatos = varredura.inferir(r.arquivos, cwd, r).candidatosCanonicos;
  }

  const peso = instrucoes.contar(cwd, projeto || {}, candidatos);
  const plugin = lerSkillsDoPlugin();
  // plano 0.9.1 (D568): o injetado pelos ganchos, a parte do peso como a memoria; quem acha a transcricao e o auditar.js
  const inj = injetado.medir(opcoes ? opcoes.transcricao : null);
  const amb = ambiente.detectar(cwd, opcoes && typeof opcoes.claudeJson === 'string'
    ? { claudeJson: opcoes.claudeJson, rotuloClaudeJson: opcoes.rotuloClaudeJson } : undefined);
  const rotuloClaudeJson = ambiente.rotuloDe(opcoes);
  const semGanho = frasesDoProjeto(cwd, peso, amb.agentes);
  peso.naoLidos = peso.naoLidos.concat(semGanho.naoLidos);
  return {
    peso: peso,
    pesoEmTokens: pesoEmTokens(peso, plugin, inj),
    skills: skills.map(function (s) { return s.nome; }),
    sobreposicoes: sobreposicoes(skills),
    doPlugin: { skills: plugin.map(function (s) { return s.nome; }), sobreposicoes: cruzarComPlugin(skills, plugin) },
    contradicoes: contradicoes(regras),
    regras: lidas.estado,
    idadeDasRegras: idadeDasRegras(cwd, regras, agora),
    foraDaRubrica: foraDaRubrica,
    frasesSemGanho: semGanho.achadas,
    delegaveis: amb.delegaveis,
    // H9-3: os servidores MCP de fora do .mcp.json (usuario e local), so com `opcoes.claudeJson` (o auditar.js)
    // e o que nao se leu dele, para a lista vazia nao passar por "nenhum configurado"
    mcpForaDoProjeto: Object.assign({}, amb.mcpForaDoProjeto, {
      naoLidos: amb.naoLidos.filter(function (l) { return l.indexOf(rotuloClaudeJson) === 0; })
    }),
    memoria: memoria,
    // MEMORY.md que nao se mede: as memorias saem com a mesma causa, nunca com outra historia para a mesma entrada.
    memorias: memoria.medida === false
      ? naoMedida(memoria.causa, memoria.motivo.replace(/^nao medida:/, 'nao medidas:'), memoria.caminho)
      : idadeDasMemorias(path.resolve(cwd, pedida), agora),
    injetado: inj,
    // H6e4 (15.0, §5.6): o aproveitamento de cada lente da revisao cega, somado nos fechada.json deste projeto. So com
    // `opcoes.aproveitamento` (o auditar.js): 1,2 s em 2.137 fechos neste repositorio, e a rodada automatica roda no
    // SessionStart, que tem 15 s (D706)
    aproveitamento: opcoes && opcoes.aproveitamento === true
      ? somarAproveitamento(cwd)
      : { medido: false, motivo: 'nao medido: so o /sworn:audit mede (le o fechada.json de cada revisao)' },
    // D678 T5: o modelo e o esforco que responderam, da pasta da mesma transcricao, contra agentes.degraus. So com
    // `opcoes.efetivo` (o auditar.js): le todas as transcricoes de subagente da janela (23,4 s em 4.732 arquivos num
    // projeto real), e a rodada automatica roda no SessionStart, que tem 15 s (D706).
    efetivo: opcoes && opcoes.efetivo === true
      ? efetivoLib.daAuditoria(opcoes.transcricao, projeto, agora)
      : { medido: false, motivo: 'nao medido: so o /sworn:audit mede (le as transcricoes de subagente da janela)' }
  };
}

module.exports = {
  descricaoDe,
  VAZIAS, normalizar, termos, sobreposicoes, contradicoes, medirMemoria, auditar, idadeDasMemorias, idadeDasRegras
};
