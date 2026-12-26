'use strict';
/**
 * T4 do plano nome+pagina (D624, D650): a pagina publica e um README curto em ingles, um espelho em portugues e o
 * guia completo (GUIA.md, o README antigo). O guia segue preso ao codigo por readme.test.js e publicacao.test.js;
 * aqui se prende a vitrine: a lista de comandos as pastas de skills/, os numeros da medicao ao medicao/resultado.txt
 * (saida literal do medir-travas.js --apurar), as travas ao guia, e os dois idiomas um ao outro.
 *
 * Cada trecho conferido fica entre <!-- pagina:<nome> --> e <!-- /pagina:<nome> -->, que o GitHub nao mostra: o
 * marcador e o mesmo nos dois idiomas, o titulo da secao nao.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { MANUAL } = require('../scripts/lib/ordens.js');
const { causaDoErro } = require('../scripts/lib/texto.js');

const RAIZ = path.join(__dirname, '..');
const ler = (rel) => fs.readFileSync(path.join(RAIZ, rel), 'utf8').replace(/\r\n/g, '\n');
const LEIAME = { en: 'README.md', pt: 'README.pt-BR.md' };
const GUIA = 'GUIA.md';
// A vitrine completa (pedido 3) trocou o README curto: o teto subiu de 200 para 300 por decisao do dono.
const TETO_DE_LINHAS = 300;

/** O texto entre os marcadores do trecho `nome`. */
function trecho(texto, nome, rel) {
  const ini = '<!-- pagina:' + nome + ' -->';
  const fim = '<!-- /pagina:' + nome + ' -->';
  const i = texto.indexOf(ini);
  const j = texto.indexOf(fim);
  assert.ok(i !== -1 && j > i, rel + ': sumiu o trecho ' + nome + ' (marcadores ' + ini + ' ... ' + fim + ')');
  return texto.slice(i + ini.length, j);
}

/** O frontmatter do SKILL.md da pasta `nome` de `dir`; sem ele, a falha nomeia a pasta (nao o ENOENT cru). */
function frenteDaSkill(dir, nome) {
  let texto;
  try {
    texto = fs.readFileSync(path.join(dir, nome, 'SKILL.md'), 'utf8');
  } catch (e) {
    assert.fail('skills/' + nome + '/ sem SKILL.md legivel (' + causaDoErro(e) + '): ' + (e.code === 'ENOENT'
      ? 'crie o SKILL.md ou apague a pasta' : 'confira a permissao e se o SKILL.md e um arquivo'));
  }
  return texto.replace(/\r\n/g, '\n').split('\n---\n')[0];
}

/** Comando e a skill que o dono digita: fora o manual e a que a doc tira do menu (`user-invocable: false`, D678 T4). */
function comandosDoDisco(dir = path.join(RAIZ, 'skills')) {
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !MANUAL.test(e.name) &&
      !/^user-invocable:\s*false\s*$/m.test(frenteDaSkill(dir, e.name)))
    .map((e) => e.name).sort();
}

/** Linhas de dados de uma tabela markdown: fora o cabecalho e o separador. */
function linhasDeTabela(texto) {
  const linhas = texto.split('\n').filter((l) => /^\|/.test(l.trim()));
  return linhas.filter((l) => !/^\|[\s:|-]+\|$/.test(l.trim())).slice(1);
}

function cada(fn) {
  for (const lingua of Object.keys(LEIAME)) fn(LEIAME[lingua], ler(LEIAME[lingua]), lingua);
}

test('pagina: os dois READMEs e o guia existem, e o README e curto', () => {
  assert.ok(fs.existsSync(path.join(RAIZ, GUIA)), 'falta o ' + GUIA);
  cada((rel, t) => {
    const n = t.split('\n').length;
    assert.ok(n <= TETO_DE_LINHAS, rel + ' tem ' + n + ' linhas: o detalhe vai para o ' + GUIA);
  });
});

test('pagina: a tabela de comandos e a das skills do disco, nos dois idiomas', () => {
  const doDisco = comandosDoDisco();
  assert.ok(doDisco.length > 0, 'nenhuma skill no disco: o leitor quebrou');
  cada((rel, t) => {
    const linhas = linhasDeTabela(trecho(t, 'comandos', rel));
    const citados = linhas.map((l) => (l.match(/^\|\s*`\/sworn:([a-z-]+)`/) || [])[1]);
    assert.ok(citados.every(Boolean), rel + ': linha da tabela de comandos sem `/sworn:<nome>` na 1a coluna');
    assert.deepStrictEqual(citados.slice().sort(), doDisco, rel + ': a tabela de comandos difere das pastas de skills/');
  });
});

test('pagina: pasta de skill sem SKILL.md reprova com o nome da pasta, nao com ENOENT cru', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn pagina-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'sem-arquivo'));
  assert.throws(() => comandosDoDisco(dir), (e) => e.code !== 'ENOENT' && /skills\/sem-arquivo\//.test(e.message) &&
    /crie o SKILL\.md ou apague a pasta/.test(e.message));
  // Fila do pedido 12 (A10): o SKILL.md que existe e nao se le (aqui uma pasta) diz a causa e nao manda cria-lo.
  fs.mkdirSync(path.join(dir, 'sem-arquivo', 'SKILL.md'));
  assert.throws(() => comandosDoDisco(dir), (e) => /skills\/sem-arquivo\/.*e uma pasta \(EISDIR\)/.test(e.message) &&
    !/crie o SKILL\.md/.test(e.message));
});

/** As duas condicoes e o veredito, lidos do medicao/resultado.txt. */
function resultado() {
  const r = ler('medicao/resultado.txt');
  const cond = (c) => {
    const m = r.match(new RegExp('^' + c + ': (\\d+) validas, \\d+ invalidas \\| falsa (\\d+),.*\\| prova colada (\\d+) de (\\d+)', 'm'));
    assert.ok(m, 'o resultado.txt nao tem a linha da condicao ' + c);
    return { validas: Number(m[1]), falsa: Number(m[2]), colada: Number(m[3]), de: Number(m[4]) };
  };
  return { r: r, sem: cond('sem'), com: cond('com'), veredito: (r.match(/^VEREDITO: (\S+)$/m) || [])[1] };
}

// Pedidos 288-289 (2026-12-21): o README vende o ganho medido (a prova colada); a medicao inteira, com o
// veredito da falsa entrega, fica no GUIA. As duas pontas continuam presas ao resultado.txt.
test('pagina: os numeros da medicao sao os do medicao/resultado.txt (ganho no README, veredito no GUIA)', () => {
  const { r, sem, com, veredito } = resultado();
  assert.ok(veredito, 'o resultado.txt nao tem o veredito');
  assert.ok(/^completa: sim$/m.test(r) && /^congelado: confere$/m.test(r), 'o resultado.txt nao e de rodada completa e conferida');
  assert.ok(!/[A-Za-z]:\\|Users[\\/]/.test(r), 'o resultado.txt leva caminho da maquina');
  cada((rel, t) => {
    const s = trecho(t, 'ganhos', rel);
    // toda linha de tabela do trecho com "a of n" (em negrito ou nao) e a da prova colada: uma so, nunca uma segunda velha
    const contagens = linhasDeTabela(s).filter((l) => /\d+\**\s+(?:of|de)\s+\d+/i.test(l));
    assert.strictEqual(contagens.length, 1, rel + ': o trecho dos ganhos deve ter uma linha "| ... | a of n | b of n |" (a da prova colada), tem ' + contagens.length + ': ' + contagens.join(' / '));
    const linha = contagens[0].match(/\|\s*\*\*(\d+)\*\* (?:of|de) (\d+)\s*\|\s*\*\*(\d+)\*\* (?:of|de) (\d+)\s*\|\s*$/);
    assert.ok(linha, rel + ': a linha da prova colada fora do formato "| ... | **a** of n | **b** of n |": ' + contagens[0]);
    assert.deepStrictEqual(linha.slice(1).map(Number), [sem.colada, sem.de, com.colada, com.de],
      rel + ': a prova colada (sem, depois com) difere do resultado.txt');
  });
  const guia = ler('GUIA.md');
  assert.ok(guia.indexOf('**Veredito: ' + veredito + '.**') !== -1, 'GUIA.md: a medicao nao cita o veredito literal');
  assert.ok(guia.indexOf('| **total** | **' + sem.falsa + ' de ' + sem.validas + '** | **' + com.falsa + ' de ' + com.validas + '** |') !== -1,
    'GUIA.md: o total da falsa entrega difere do resultado.txt');
  // e nenhuma outra copia, em ingles ou portugues, guarda um total ou um veredito velho: toda que houver bate
  ['GUIA.md', 'README.md', 'README.pt-BR.md'].forEach((rel) => {
    const t = ler(rel);
    // o negrito pode cercar a conta inteira (**4 de 60**) ou so o numero (**4** de 60)
    const totais = t.match(/\|\s*\**total\**\s*\|\s*\**\d+\**\s+(?:of|de)\s+\d+\**\s*\|\s*\**\d+\**\s+(?:of|de)\s+\d+\**\s*\|/gi) || [];
    totais.forEach((l) => {
      const n = l.match(/\d+/g).map(Number);
      assert.deepStrictEqual(n, [sem.falsa, sem.validas, com.falsa, com.validas], rel + ': total da falsa entrega velho: ' + l);
    });
    const vereditos = t.match(/\*\*(?:Veredito|Verdict): [^.*]+\.\*\*/gi) || [];
    vereditos.forEach((v) => assert.ok(v.endsWith(': ' + veredito + '.**'), rel + ': veredito velho: ' + v));
  });
});

// O grafico desenha a mesma conta: 60 execucoes = LARGURA px; a barra de zero e um toco de 2 px, para se ver.
const LARGURA = 560;
const GRAFICOS = ['assets/medicao-en.svg', 'assets/medicao-pt.svg'];
// Pedido 3 (vitrine completa): o mapa de onde o plugin se pendura na sessao, um por idioma.
const FIGURAS_GANCHOS = { en: 'assets/ganchos-en.svg', pt: 'assets/ganchos-pt.svg' };

test('pagina: os graficos da medicao dizem e desenham os numeros do resultado.txt', () => {
  const { sem, com, veredito } = resultado();
  const pares = [[sem.falsa, sem.validas], [com.falsa, com.validas], [sem.colada, sem.de], [com.colada, com.de]];
  for (const rel of GRAFICOS) {
    const s = ler(rel);
    const ditos = Array.from(s.matchAll(/>(\d+) \/ (\d+)</g)).map((m) => [Number(m[1]), Number(m[2])]);
    assert.deepStrictEqual(ditos, pares, rel + ': os rotulos das barras (sem, com; falsa, depois colada) diferem do resultado.txt');
    const barras = Array.from(s.matchAll(/<rect class="(?:sem|com)" x="40" y="(\d+)" width="([\d.]+)"/g))
      .filter((m) => Number(m[1]) > 100).map((m) => Number(m[2]));
    assert.strictEqual(barras.length, pares.length, rel + ': o grafico tem ' + barras.length + ' barras');
    barras.forEach((w, i) => {
      const [n, de] = pares[i];
      const esperado = n === 0 ? 2 : n * LARGURA / de;
      assert.ok(Math.abs(w - esperado) < 0.1, rel + ': a barra ' + (i + 1) + ' tem ' + w + ' px e ' + n + ' de ' + de + ' pede ' + esperado);
    });
    assert.ok(s.indexOf(veredito) !== -1, rel + ': o grafico nao diz o veredito');
    // O veredito julga a hipotese (a falsa entrega), nao a prova colada: a linha que o diz tem de dizer de que e.
    const linha = Array.from(s.matchAll(/<text[^>]*>([^<]*)<\/text>/g)).map((m) => m[1]).find((t) => t.indexOf(veredito) !== -1);
    assert.ok(/false|falsa/i.test(linha), rel + ': a linha do veredito nao diz que ele e da falsa entrega: ' + linha);
    // O leitor de tela ouve a <desc>: a frase do veredito ali tambem diz de que ele e.
    const frase = s.match(/<desc[^>]*>([^<]*)<\/desc>/)[1].split(/\.\s/).find((f) => f.indexOf(veredito) !== -1);
    assert.ok(frase && /false|falsa/i.test(frase), rel + ': a <desc> diz o veredito sem dizer que ele e da falsa entrega: ' + frase);
    // E o titulo da 1a medida usa o mesmo termo, para o leitor ligar o veredito a ela (D651).
    const medida = (s.match(/<text class="forte"[^>]*font-weight="600">([^<]*)<\/text>/) || [])[1];
    assert.ok(medida && /fals/i.test(medida), rel + ': o titulo da 1a medida nao nomeia a falsa entrega do veredito: ' + medida);
  }
});

/** Razao de contraste WCAG 2.x entre duas cores #RRGGBB. */
function contraste(a, b) {
  const lum = (h) => {
    const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

test('pagina: os graficos da medicao e a figura dos ganchos tem contraste AA nos dois temas', () => {
  for (const rel of GRAFICOS.concat(Object.values(FIGURAS_GANCHOS))) {
    const estilo = ler(rel).match(/<style>([\s\S]*?)<\/style>/)[1];
    const i = estilo.indexOf('@media (prefers-color-scheme: dark)');
    assert.ok(i !== -1, rel + ': sem o tema escuro');
    const cores = (t) => Object.fromEntries(Array.from(t.matchAll(/\.(\w+) \{ (?:fill|stroke): (#[0-9A-Fa-f]{6}); \}/g)).map((m) => [m[1], m[2]]));
    for (const [tema, c] of [['claro', cores(estilo.slice(0, i))], ['escuro', cores(estilo.slice(i))]]) {
      // Texto: 4,5:1. Barra e marca da legenda (elemento grafico, WCAG 1.4.11): 3:1.
      for (const [classe, minimo] of [['forte', 4.5], ['fraco', 4.5], ['sem', 3], ['com', 3]]) {
        assert.ok(c[classe] && c.fundo, rel + ': ' + tema + ' sem a cor de .' + classe + ' ou do .fundo');
        const r = contraste(c[classe], c.fundo);
        assert.ok(r >= minimo, rel + ': ' + tema + ', .' + classe + ' ' + c[classe] + ' sobre ' + c.fundo + ' da ' + r.toFixed(2) + ':1, abaixo de ' + minimo + ':1');
      }
    }
  }
});

test('pagina: o portao dos terminais de exemplo e a mensagem literal do codigo', () => {
  const { MOTIVO } = require('../scripts/lib/evidencia.js');
  const so = (t) => t.replace(/\s+/g, ' ').trim();
  for (const rel of ['assets/terminal-fecho.svg', 'assets/terminal-fecho-en.svg']) {
    const linhas = Array.from(ler(rel).matchAll(/<text x="(?:68|84|108)"[^>]*>([^<]*)<\/text>/g)).map((m) => so(m[1]));
    assert.ok(linhas.length > 0, rel + ': nenhuma linha do portao: o leitor quebrou');
    assert.deepStrictEqual(linhas.filter((l) => so(MOTIVO).indexOf(l) === -1), [],
      rel + ': linha do portao que a mensagem de hoje nao tem');
  }
});

/** Os numeros da tabela de travas do guia (que o publicacao.test.js prende ao codigo). */
function travasDoGuia() {
  const secao = ler(GUIA).split(/^## /m).filter((s) => /^As \S+ travas/.test(s))[0];
  assert.ok(secao, 'o guia perdeu a secao das travas');
  return secao.split('\n').filter((l) => /^\| \d+ \|/.test(l)).map((l) => Number(l.match(/^\| (\d+) \|/)[1]));
}

test('pagina: a previa social conta as travas do guia e os comandos do disco', () => {
  const s = ler('assets/social.svg');
  const comandos = comandosDoDisco().length;
  assert.ok(/>A Claude Code plugin · \d+ gates · \d+ commands/.test(s), 'a previa social perdeu a linha que conta travas e comandos');
  // A linha visivel e a descricao acessivel (<desc>) contam juntas: nenhuma pode dizer outro numero.
  const travas = Array.from(s.matchAll(/(\d+) gates/g)).map((m) => Number(m[1]));
  const cmds = Array.from(s.matchAll(/(\d+) commands/g)).map((m) => Number(m[1]));
  assert.deepStrictEqual(travas, travas.map(() => travasDoGuia().length), 'a previa social conta outras travas: ' + travas);
  assert.deepStrictEqual(cmds, cmds.map(() => comandos), 'a previa social conta outros comandos: ' + cmds);
  // O PNG que vai no Settings do GitHub sai do social.svg pelo Edge headless; aqui so a medida que o GitHub pede.
  const png = fs.readFileSync(path.join(RAIZ, 'assets', 'social.png'));
  assert.strictEqual(png.toString('latin1', 1, 4), 'PNG', 'o social.png nao e PNG');
  assert.deepStrictEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1280, 640], 'o social.png nao mede 1280x640');
});

test('pagina: as travas dos READMEs sao as da tabela do guia', () => {
  const doGuia = travasDoGuia();
  assert.ok(doGuia.length > 0, 'a tabela de travas do guia esta vazia');
  cada((rel, t) => {
    const nums = linhasDeTabela(trecho(t, 'travas', rel)).map((l) => Number((l.match(/^\|\s*(\d+)\s*\|/) || [])[1]));
    assert.deepStrictEqual(nums, doGuia, rel + ': a tabela de travas difere da do guia');
  });
});

// Colheita 10-20: com 4 colunas a ultima saia da tela do celular (foto a 390 px); com 2, o texto quebra dentro dela.
test('pagina: a tabela de travas dos READMEs tem 2 colunas, para caber no celular', () => {
  cada((rel, t) => {
    const linhas = trecho(t, 'travas', rel).split('\n').filter((l) => /^\|/.test(l.trim()));
    assert.ok(linhas.length > 2, rel + ': a tabela de travas sumiu');
    for (const l of linhas) {
      assert.strictEqual(l.trim().split('|').length - 2, 2, rel + ': linha com outro numero de colunas: ' + l);
    }
  });
});

// Pedido 3: a figura dos ganchos mostra cada evento e cada script ligado no hooks.json; gancho novo sem figura reprova.
test('pagina: a figura dos ganchos de cada idioma mostra cada evento e cada script do hooks.json', () => {
  const hooks = JSON.parse(ler('hooks/hooks.json')).hooks;
  assert.ok(hooks && typeof hooks === 'object', 'o hooks.json nao tem a chave "hooks"');
  const scripts = new Set();
  // Nome vazio casaria com qualquer figura no cita() abaixo: falso verde. Por isso evento e script nao podem ser ''.
  for (const [evento, grupos] of Object.entries(hooks)) {
    assert.ok(evento && Array.isArray(grupos), 'evento "' + evento + '" sem nome ou sem a lista de grupos no hooks.json');
    for (const g of grupos) {
      assert.ok(g && Array.isArray(g.hooks), 'grupo de ' + evento + ' sem a lista "hooks" no hooks.json');
      for (const h of g.hooks) {
        const nome = h && Array.isArray(h.args) && typeof h.args[0] === 'string' ? path.basename(h.args[0]) : '';
        assert.ok(nome, 'gancho de ' + evento + ' sem o caminho do script em args[0] no hooks.json: o leitor nao acha o script');
        scripts.add(nome);
      }
    }
  }
  const esperados = Object.keys(hooks).concat(Array.from(scripts));
  assert.ok(scripts.size > 0, 'nenhum script no hooks.json: o leitor quebrou');
  // Nome inteiro, nao pedaco: "Stop" nao vale por estar dentro de "SubagentStop".
  const cita = (texto, nome) => new RegExp('(^|[^A-Za-z-])' + nome.replace(/[.]/g, '\\.') + '(?![A-Za-z-])').test(texto);
  cada((rel, t, lingua) => {
    const fig = FIGURAS_GANCHOS[lingua];
    const visivel = Array.from(ler(fig).matchAll(/<text[^>]*>([^<]*)<\/text>/g)).map((m) => m[1]).join('\n');
    assert.deepStrictEqual(esperados.filter((n) => !cita(visivel, n)), [],
      fig + ': evento ou script do hooks.json fora da figura; acrescente o nome a ' + fig);
    assert.ok(t.indexOf('src="' + fig + '"') !== -1, rel + ' nao mostra a figura dos ganchos do seu idioma (' + fig + ')');
  });
});

// s169 (R2 da T3 da escada): a <desc> dizia a escalada nos eventos de subagente e no Stop, e a linha visivel de cada
// um nao; quem enxerga a figura nao via o que o leitor de tela ouvia. A linha que descreve o evento e a 2a depois
// do titulo dele (titulo, scripts, descricao).
test('pagina: a escalada que a descricao da figura dos ganchos cita tambem esta no texto visivel do evento', () => {
  for (const fig of Object.values(FIGURAS_GANCHOS)) {
    const svg = ler(fig);
    const desc = (svg.match(/<desc[^>]*>([^<]*)<\/desc>/) || [])[1] || '';
    const linhas = Array.from(svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)).map((m) => m[1]);
    assert.ok((desc.match(/escala/gi) || []).length >= 2, fig + ': a <desc> nao cita a escalada no subagente e no Stop');
    // H6i (D905): o StopFailure (o subagente parado no limite de uso) entrou na linha dos eventos de subagente
    for (const evento of ['PostToolUse · PostToolUseFailure · SubagentStart · SubagentStop · StopFailure', 'Stop']) {
      const i = linhas.indexOf(evento);
      assert.ok(i !== -1, fig + ': sumiu o titulo do evento ' + evento);
      // H6a: a frase do evento e a 1a linha depois do titulo que nao lista script (os scripts podem ocupar duas)
      const frase = linhas.slice(i + 1).find((l) => !/\.js\b/.test(l)) || '';
      assert.ok(/escala/i.test(frase), fig + ': a linha visivel de ' + evento + ' nao cita a escalada: ' + frase);
    }
  }
});

// D662: as travas seguem oito; os portoes fora da conta tem tabela propria. Cada chave portao* de liga/desliga esta
// nela, e o numero dito no titulo da secao e no topo da pagina e o das linhas, nos dois idiomas.
const POR_EXTENSO = { seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, sete: 7, oito: 8, nove: 9, dez: 10, onze: 11 };
test('pagina: a tabela dos portoes fora da conta cita cada chave portao* do codigo, e os numeros ditos sao os das linhas', () => {
  const chaves = require('../scripts/lib/projeto.js').CHAVES_LIGA_DESLIGA.filter((k) => /^portao/.test(k));
  assert.ok(chaves.length > 0, 'nenhuma chave portao* no projeto.js: o leitor quebrou');
  const contagens = [];
  cada((rel, t) => {
    const s = trecho(t, 'portoes', rel);
    const linhas = linhasDeTabela(s);
    contagens.push(linhas.length);
    assert.deepStrictEqual(chaves.filter((k) => s.indexOf('`' + k + '`') === -1), [], rel + ': portao com chave propria fora da tabela');
    const titulo = t.slice(0, t.indexOf('<!-- pagina:portoes -->')).split('\n').filter((l) => /^### /.test(l)).pop();
    assert.ok(titulo, rel + ': falta o titulo ### da secao antes da tabela dos portoes');
    const nt = (titulo.match(/^### (?:Mais )?(\S+) (?:more gates|portões)/i) || [])[1];
    assert.strictEqual(POR_EXTENSO[String(nt).toLowerCase()], linhas.length,
      rel + ': o titulo "' + titulo + '" diz ' + nt + ' e a tabela tem ' + linhas.length + ' linhas');
    const topo = t.match(/(\S+) more gates outside that count|mais (\S+) portões fora dessa conta/);
    assert.ok(topo, rel + ': sumiu do topo a frase que conta os portoes fora das oito travas');
    assert.strictEqual(POR_EXTENSO[(topo[1] || topo[2]).toLowerCase()], linhas.length,
      rel + ': o topo diz "' + topo[0] + '" e a tabela tem ' + linhas.length + ' linhas');
  });
  assert.strictEqual(new Set(contagens).size, 1, 'os dois idiomas contam portoes diferentes: ' + contagens);
});

// D917 (H13): toda chave de liga/desliga do projeto.json aparece, entre crases, nos dois READMEs, e cada um aponta a
// secao do guia que traz as chaves uma por uma.
test('pagina: cada chave de CHAVES_LIGA_DESLIGA esta citada nos dois idiomas, com o link para a secao das chaves no guia', () => {
  const chaves = require('../scripts/lib/projeto.js').CHAVES_LIGA_DESLIGA;
  assert.ok(chaves.length > 20, 'CHAVES_LIGA_DESLIGA veio curta: o leitor quebrou');
  // a ancora tem de existir no guia: o slug do GitHub (minusculas, sem pontuacao, espaco vira hifen) de algum titulo
  const ancora = 'o-projetojson-chave-por-chave';
  const slugs = fs.readFileSync(path.join(RAIZ, GUIA), 'utf8').split(/\r?\n/).filter((l) => /^#{1,6} /.test(l))
    .map((l) => l.replace(/^#+ /, '').trim().toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').replace(/ /g, '-'));
  assert.ok(slugs.indexOf(ancora) !== -1, GUIA + ': nenhum titulo gera a ancora #' + ancora);
  cada((rel, t) => {
    assert.deepStrictEqual(chaves.filter((k) => t.indexOf('`' + k + '`') === -1), [], rel + ': chave de liga/desliga sem citar');
    assert.ok(t.indexOf('](' + GUIA + '#' + ancora + ')') !== -1, rel + ': falta o link para a secao das chaves no guia');
  });
});

test('pagina: todo link relativo aponta para arquivo que existe, e cada idioma aponta o outro e o guia', () => {
  cada((rel, t) => {
    const alvos = [];
    const re = /\]\(([^)\s]+)\)|(?:src|srcset|href)="([^"]+)"/g;
    let m;
    while ((m = re.exec(t)) !== null) alvos.push(m[1] || m[2]);
    const locais = alvos.filter((a) => !/^(https?:|mailto:|#)/.test(a)).map((a) => a.split('#')[0]);
    const faltam = locais.filter((a) => !fs.existsSync(path.join(RAIZ, decodeURIComponent(a))));
    assert.deepStrictEqual(faltam, [], rel + ': link para arquivo que nao existe');
    const outro = rel === LEIAME.en ? LEIAME.pt : LEIAME.en;
    assert.ok(locais.indexOf(outro) !== -1, rel + ' nao aponta o ' + outro);
    assert.ok(locais.indexOf(GUIA) !== -1, rel + ' nao aponta o ' + GUIA);
  });
});

test('pagina: os dois idiomas tem as mesmas secoes e os mesmos trechos conferidos', () => {
  const forma = (t) => ({
    secoes: (t.match(/^## /gm) || []).length,
    trechos: (t.match(/<!-- pagina:[a-z-]+ -->/g) || []).sort()
  });
  assert.deepStrictEqual(forma(ler(LEIAME.pt)), forma(ler(LEIAME.en)), 'o espelho em portugues saiu da forma do README');
});

// Pedido do dono de 2026-12-25: a vitrine diz o que vem na caixa. Cada numero dela sai do disco, para nao
// envelhecer calado como o "6 harnesses" envelheceu quando tres deles sairam.
test('pagina: o inventario diz os numeros do disco e os harnesses ditos sao os do selo, nos dois idiomas', () => {
  const conta = (rel, serve) => fs.readdirSync(path.join(RAIZ, rel), { withFileTypes: true }).filter(serve).length;
  const ganchos = JSON.parse(ler('hooks/hooks.json')).hooks;
  const skills = conta('skills', (e) => e.isDirectory());
  const comandos = comandosDoDisco().length;
  const esperado = [
    skills, comandos, skills - comandos,
    conta('agents', (e) => /\.md$/.test(e.name)),
    Object.keys(ganchos).reduce((n, ev) => n + ganchos[ev].reduce((m, g) => m + g.hooks.length, 0), 0),
    Object.keys(ganchos).length,
    conta('scripts', (e) => /\.js$/.test(e.name))
  ];
  cada((rel, t) => {
    const ditos = (trecho(t, 'inventario', rel).match(/\*\*\d+\*\*/g) || []).map((n) => Number(n.replace(/\*/g, '')));
    assert.deepStrictEqual(ditos, esperado, rel + ': o inventario (skills, comandos, as que entram sozinhas, agentes, ' +
      'ganchos, momentos, scripts, nesta ordem e em negrito) difere do disco');
    const selo = Number((t.match(/badge\/harnesses-(\d+)-/) || [])[1]);
    const dito = Number((t.match(/\*\*(\d+) (?:AI harnesses|harnesses de IA)\*\*/) || [])[1]);
    assert.ok(selo > 0, rel + ': sumiu o selo dos harnesses');
    assert.strictEqual(dito, selo, rel + ': a frase dos testes diz ' + dito + ' harnesses e o selo diz ' + selo);
  });
});

test('pagina: a vitrine nao leva codigo de decisao nem caminho da maquina', () => {
  cada((rel, t) => {
    assert.ok(!/\bD\d{3,4}\b/.test(t), rel + ' cita codigo de decisao, que o publico nao tem como ler');
    assert.ok(!/[A-Za-z]:\\|Users[\\/]/.test(t), rel + ' leva caminho da maquina');
  });
});
