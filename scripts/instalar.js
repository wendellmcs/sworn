#!/usr/bin/env node
'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const harnessLib = require('./lib/harness.js');
const compactacao = require('./lib/compactacao.js');
const config = require('./lib/config.js');
const advisorLib = require('./lib/advisor.js');
const ponte = require('./ponte.js');
const { semBom } = require('./lib/texto.js');

/**
 * Pedido 6, Etapa 3 (D752: "os hooks precisam ir ligados ou pedir pra ligar no init"). `node instalar.js <harness>`
 * grava os ganchos do sworn onde o harness le, a partir do hooks/hooks.json (fonte unica), cada um chamando a
 * ponte.js; `node instalar.js --conferir <harness>` diz o que ja rodou (a marca que a ponte deixa em
 * `.claude/sworn/ligado/<harness>/`) e o passo que falta. Grava no projeto da pasta atual:
 * - codex: `.codex/hooks.json`. O usuario aprova no /hooks (desenho do Codex, D751); o --conferir conta a aprovacao no
 *   `~/.codex/config.toml`. O ponto da compactacao vai no `.codex/config.toml` do projeto (D786, lib/compactacao.js).
 * - opencode: `.opencode/plugins/sworn.js`, que reexporta o `opencode/sworn.mjs`, e o painel do plano na lateral da TUI
 *   da 1.x (`.opencode/sworn-painel.js`, posto no `plugin` do `.opencode/tui.json`).
 * No arquivo de instrucoes que o harness carrega sem aprovacao vai um bloco: sem nenhum texto "# sworn - " na abertura,
 * os ganchos estao desligados e o modelo roda o --conferir. As skills ganham a raiz no lugar de ${CLAUDE_PLUGIN_ROOT}
 * (skillsComRaiz), e os agentes de agents/*.md, a forma de cada harness que nomeia agente (gravarAgentes).
 */
const RAIZ = path.join(__dirname, '..');
const NOMES = { codex: 'Codex', opencode: 'OpenCode' };
const INSTRUCOES = 'AGENTS.md'; // os dois harnesses leem este, pela documentacao deles
// Segundos a mais no timeout do harness: o node da ponte vem antes do portao, que roda com o timeout do hooks.json.
const FOLGA = 5;
// O Codex corta o SessionEnd em 3 s e mostra um erro em toda sessao quando o arquivo pede mais (D1011).
const TETO_DO_FIM_NO_CODEX = 3;

const VARIAVEL = '${CLAUDE_PLUGIN_ROOT}';
const barra = (p) => String(p).replace(/\\/g, '/');

function comando(harness, raiz, script) {
  return 'node "' + barra(path.join(raiz, 'scripts', 'ponte.js')) + '" ' + harness + ' ' + script;
}

function comandoDoInstalar(raiz, resto) {
  return 'node "' + barra(path.join(raiz, 'scripts', 'instalar.js')) + '" ' + resto;
}

/** Os grupos de um evento do hooks.json na forma do harness; `teto`, em segundos, quando o harness corta o gancho antes. */
function gruposDe(harness, raiz, grupos, teto) {
  return (grupos || []).map((g) => {
    const novo = {};
    const m = harnessLib.matcherDoHarness(harness, g.matcher);
    if (m !== undefined) novo.matcher = m;
    novo.hooks = (g.hooks || []).map((h) => ({ type: 'command',
      command: comando(harness, raiz, ponte.scriptDoGancho(h)),
      timeout: Math.min((Number(h.timeout) || 10) + FOLGA, teto || Infinity) }));
    return novo;
  });
}

/** Os ganchos do sworn na forma do harness: { evento: grupos }. */
function ganchosDoHarness(harness, raiz, ganchos) {
  const r = {};
  for (const ev of harnessLib.eventosQueDispara(harness)) {
    // destes, so o Codex dispara o SessionEnd
    const teto = ev === 'SessionEnd' ? TETO_DO_FIM_NO_CODEX : 0;
    if (ganchos[ev]) r[ev] = gruposDe(harness, raiz, ganchos[ev], teto);
  }
  return r;
}

const ehNosso = (h, harness) => !!h && typeof h.command === 'string' &&
  h.command.includes('/scripts/ponte.js" ' + harness + ' ');

/**
 * Troca cada grupo antigo do sworn por um de agora, no mesmo lugar; os que sobram vao para o fim. O grupo do usuario nao
 * anda: o Codex guarda a aprovacao do /hooks pelo indice do grupo. So anda se o sworn passar a ter menos grupos no evento.
 */
function juntarGanchos(atual, nossos, harness) {
  const r = {};
  for (const [ev, grupos] of Object.entries(atual && typeof atual === 'object' ? atual : {})) {
    if (!Array.isArray(grupos)) { r[ev] = grupos; continue; }
    const fica = [];
    const novos = Array.isArray(nossos[ev]) ? nossos[ev].slice() : [];
    for (const g of grupos) {
      if (!(g && Array.isArray(g.hooks) && g.hooks.some((h) => ehNosso(h, harness)))) { fica.push(g); continue; }
      const hooks = g.hooks.filter((h) => !ehNosso(h, harness));
      if (hooks.length) fica.push(Object.assign({}, g, { hooks }));
      else if (novos.length) fica.push(novos.shift());
    }
    if (fica.length || novos.length) r[ev] = fica.concat(novos);
  }
  for (const [ev, grupos] of Object.entries(nossos)) if (!Array.isArray(r[ev])) r[ev] = grupos;
  return r;
}

/**
 * O arquivo que tambem e do usuario: '' quando nao existe; null quando existe e nao se leu (nao se sobrescreve).
 * Fora de UTF-8 (Windows-1252, UTF-16) tambem e null: regravar trocaria os acentos do usuario por U+FFFD.
 */
function lerDoUsuario(arq) {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(fs.readFileSync(arq));
  } catch (e) {
    return e.code === 'ENOENT' ? '' : null;
  }
}

const naoLido = (arq) => 'o ' + arq + ' existe e não deu para ler (aberto em outro programa, sem permissão ou ' +
  'fora de UTF-8): ficou como estava; libere o arquivo ou salve-o em UTF-8 e rode o instalador de novo';

/** JSON de configuracao: ausente = {}; ilegivel ou que nao e objeto = null (nao se sobrescreve). */
function lerConfig(arq) {
  if (!fs.existsSync(arq)) return {};
  const texto = lerDoUsuario(arq);
  try {
    const v = JSON.parse(semBom(texto)); // o PowerShell 5.1 grava o BOM, e o JSON.parse o recusa
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch (e) {
    return null;
  }
}

// D1024: no modo calcular (`gravados.calculados`) nada vai ao disco: quem grava e o automatico.agir, que desfaz.
// O que nao se grava (somente leitura, sem permissao) vira um passo em `gravados.passos`, e a resposta e false.
function gravar(arq, texto, gravados) {
  if (gravados.calculados) { gravados.calculados.push({ arq, novo: texto }); return true; }
  try {
    fs.mkdirSync(path.dirname(arq), { recursive: true });
    fs.writeFileSync(arq, texto, 'utf8');
  } catch (e) {
    gravados.passos.push('não deu para gravar o ' + arq + ' (' + (e.code || e.message) +
      '): libere o arquivo (somente leitura, sem permissão ou aberto em outro programa) e rode o instalador de novo');
    return false;
  }
  gravados.push(arq);
  return true;
}

function bloco(harness, raiz) {
  return '<!-- sworn:ligar ' + harness + ' (gravado pelo instalar.js do sworn, que refaz este bloco) -->\n' +
    '## sworn no ' + NOMES[harness] + '\n\n' +
    'Se nenhum bloco que começa com "# sworn - " apareceu no começo da sessão, rode uma vez `' +
    comandoDoInstalar(raiz, '--conferir ' + harness) + '`.\n' +
    'Se ele disser "ligados", siga o pedido sem pedir nada ao usuário. Se mostrar passos que faltam, siga o pedido\n' +
    'mesmo assim e diga no fecho os passos que o usuário faz para ligar os portões do sworn.\n' +
    'Se ele falhar ou não imprimir nada, siga o pedido do mesmo jeito e diga no fecho o que o comando mostrou.\n' +
    '<!-- /sworn:ligar ' + harness + ' -->\n';
}

// O arquivo pode ter \r\n (o git do Windows o entrega assim), e o bloco ja pode estar la mais de uma vez: fica um so.
// A abertura sem fechamento nao e bloco: ela nao casa por cima de outra, para nao levar o texto do usuario entre as duas.
function comBloco(texto, harness, novo) {
  const quebra = texto.includes('\r\n') ? '\r\n' : '\n';
  const nosso = novo.replace(/\n/g, quebra);
  const velho = new RegExp('<!-- sworn:ligar ' + harness + ' (?:(?!<!-- sworn:ligar )[\\s\\S])*?' +
    '<!-- /sworn:ligar ' + harness + ' -->(?:\\r?\\n)?', 'g');
  let posto = false;
  const trocado = texto.replace(velho, () => {
    if (posto) return '';
    posto = true;
    return nosso;
  });
  if (posto) return trocado;
  if (!texto) return nosso;
  return texto + (texto.endsWith('\n') ? quebra : quebra + quebra) + nosso;
}

/** Os arquivos de skills/<nome>/ da raiz: [{ nome, rel, arq }]. #61 (D1030): a pasta que existe e nao se le fica dita em
 *  `passos`, como a dos agentes (agentesDaRaiz); a que nao existe e so um plugin sem skills. */
function arquivosDasSkills(raiz, passos) {
  const base = path.join(raiz, 'skills');
  let pastas = [];
  try {
    pastas = fs.readdirSync(base, { withFileTypes: true }).filter((d) => d.isDirectory());
  } catch (e) {
    if (e.code !== 'ENOENT') {
      passos.push('a pasta skills/ não pôde ser lida (' + e.code + '), e as skills do sworn ficaram fora: confira a ' +
        'permissão dela e rode o instalador de novo');
    }
    return [];
  }
  const r = [];
  for (const d of pastas) {
    for (const rel of fs.readdirSync(path.join(base, d.name), { recursive: true })) {
      const arq = path.join(base, d.name, rel);
      if (fs.statSync(arq).isFile()) r.push({ nome: d.name, rel, arq });
    }
  }
  return r;
}

// Etapa 4b (D756): as skills de esforco mudam o `effort:` do Claude Code, que os outros nao tem: ficam fora da copia.
const SO_NO_CLAUDE = ['effort-high', 'effort-low'];

/**
 * Fora do Claude Code ninguem troca ${CLAUDE_PLUGIN_ROOT} nas skills (sondas s270 e s271): o instalador troca pela
 * raiz. No Codex, na copia que ele instalou (pelo .codex-plugin); num repositorio git (a fonte), nada muda e o passo
 * diz a raiz. No OpenCode, numa copia em .agents/skills/sworn-<nome>/ do projeto, com o nome da skill igual ao da pasta.
 */
function skillsComRaiz(harness, projeto, raiz, gravados, passos) {
  const real = barra(path.resolve(raiz));
  const trocar = (t) => t.split(VARIAVEL).join(real);
  const arquivos = arquivosDasSkills(raiz, passos);
  if (harness === 'codex') {
    // a copia do plugin fica fora do projeto: a automacao nao a toca, e quem a ajusta e o instalador rodado a mao
    const fonte = fs.existsSync(path.join(raiz, '.git'));
    if (gravados.calculados) {
      if (!fonte && arquivos.some((x) => x.rel.endsWith('.md') && fs.readFileSync(x.arq, 'utf8').includes(VARIAVEL))) {
        passos.push('para trocar ' + VARIAVEL + ' pelo caminho real nas skills do plugin, fora deste projeto, rode ' +
          comandoDoInstalar(raiz, 'codex'));
      }
      return;
    }
    if (fonte) {
      passos.push('esta cópia do sworn é um repositório git, a fonte: as skills ficam com ' + VARIAVEL + ', que é ' +
        real + '; instale o plugin pelo ' + NOMES[harness] + ' e rode o instalador da cópia que ele instalar');
      return;
    }
    for (const a of arquivos) {
      if (!a.rel.endsWith('.md')) continue;
      const t = fs.readFileSync(a.arq, 'utf8');
      if (t.includes(VARIAVEL)) gravar(a.arq, trocar(t), gravados);
    }
    return;
  }
  for (const a of arquivos) {
    if (SO_NO_CLAUDE.includes(a.nome)) continue;
    const destino = path.join(projeto, '.agents', 'skills', 'sworn-' + a.nome, a.rel);
    if (!a.rel.endsWith('.md')) { gravar(destino, fs.readFileSync(a.arq), gravados); continue; }
    let t = trocar(fs.readFileSync(a.arq, 'utf8'));
    if (a.rel === 'SKILL.md') t = t.replace(/^(---\r?\nname:[ \t]*)/, '$1sworn-');
    gravar(destino, t, gravados);
  }
}

// O OpenCode nega por ferramenta: o agente sem Write, Edit ou shell ganha o false de cada uma.
const NEGADAS_NO_OPENCODE = [['write', ['Write']], ['edit', ['Edit']], ['bash', ['Bash', 'PowerShell']]];
// D760 (sonda s290): o model_reasoning_effort do .toml muda o esforco do fio do subagente no Codex 0.162 (o rollout
// do fio disse low). Os niveis do effort: do Claude Code tem o mesmo nome la (lidos no binario); outro fica fora.
const ESFORCOS_DO_CODEX = ['low', 'medium', 'high', 'xhigh', 'max'];
// D1023: o nivel do .toml ganha do que o despacho pede. O do inspetor fica fora: a ponte o poe um acima do da sessao.
const ESFORCO_NO_DESPACHO = 'inspector';

/**
 * Os agentes de agents/*.md da raiz: [{ nome, origem, descricao, ferramentas, esforco, corpo }]. Sem a pasta: nenhum. Ficam
 * fora, com um passo cada: a pasta ou o .md que nao se le; o .md sem o cabecalho (---); e o .md cujo tools: traz a lista nas
 * linhas de baixo, porque o campo so le a mesma linha e a lista vazia liberaria todas as ferramentas.
 */
function agentesDaRaiz(raiz, passos, pasta, so) {
  pasta = pasta || 'agents';
  let nomes = [];
  try {
    nomes = fs.readdirSync(path.join(raiz, pasta)).filter((n) => (so ? so === n : n.endsWith('.md')));
  } catch (e) {
    if (e.code !== 'ENOENT') {
      passos.push('a pasta ' + pasta + '/ não pôde ser lida (' + e.code + '), e os agentes dela ficaram fora: confira a ' +
        'permissão dela e rode o instalador de novo');
    }
    return [];
  }
  const r = [];
  for (const n of nomes) {
    let t;
    try {
      t = fs.readFileSync(path.join(raiz, pasta, n), 'utf8');
    } catch (e) {
      passos.push(pasta + '/' + n + ' não pôde ser lido (' + e.code + ') e ficou fora: confira o arquivo e rode o ' +
        'instalador de novo');
      continue;
    }
    const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(t);
    if (!m) {
      passos.push(pasta + '/' + n + ' não tem o cabeçalho entre --- e ficou fora: conserte e rode o instalador de novo');
      continue;
    }
    const campo = (k) => {
      const c = new RegExp('^' + k + ':[ \\t]*(.*)$', 'm').exec(m[1]);
      return c ? c[1].trim() : '';
    };
    const ferramentas = campo('tools').split(',').map((f) => f.trim()).filter(Boolean);
    if (!ferramentas.length && /^tools:/m.test(m[1])) {
      passos.push(pasta + '/' + n + ' tem tools: sem a lista na mesma linha e ficou fora: escreva tools: Read, Grep');
      continue;
    }
    r.push({ nome: path.basename(n, '.md'), origem: pasta + '/' + n, descricao: campo('description'), ferramentas,
      esforco: campo('effort'), corpo: t.slice(m[0].length) });
  }
  return r;
}

/**
 * Etapa 4b (D756, sondas s278-s279): os agentes de agents/*.md (fonte unica) na forma de cada harness que nomeia
 * agente, como sworn-<papel> (o lib/harness.js devolve sworn:<papel> aos portoes). Codex: .codex/agents/<nome>.toml
 * (name, description, developer_instructions e, com o effort:, model_reasoning_effort, menos no inspetor); OpenCode:
 * .opencode/agent/<nome>.md, subagente, com as ferramentas de escrita negadas. Modelo e voltas sao do Claude Code e
 * ficam fora (o subagente usa o modelo da sessao); o esforco, fora do Codex.
 * D1028 (#53, passo 3): com o modelo do advisor imitado (a chave `advisor` do projeto.json, lib/advisor.js), o
 * modelos/advisor.md vira o sworn-advisor, o unico agente com `model`; sem ele, o arquivo nao e gravado.
 * atalho: a string do TOML pelo JSON.stringify.
 * limite: texto sem caractere de controle alem de tab e quebra de linha (o JSON deixa o DEL cru, e o TOML o recusa).
 * trocar quando: um agents/*.md trouxer um.
 */
function gravarAgentes(harness, projeto, raiz, gravados, passos, modeloDoAdvisor) {
  const lista = agentesDaRaiz(raiz, passos);
  if (modeloDoAdvisor) {
    const ditos = passos.length;
    const achados = agentesDaRaiz(raiz, passos, advisorLib.ARQUIVO[0], advisorLib.ARQUIVO[1]);
    for (const a of achados) lista.push(Object.assign(a, { modelo: modeloDoAdvisor }));
    // o arquivo recusado ja disse o passo dele: "falta" so quando ele nao esta la
    if (!achados.length && passos.length === ditos) passos.push('o agente do advisor não foi gravado: falta ' + advisorLib.ARQUIVO.join('/') + ' no plugin');
  }
  for (const a of lista) {
    const nome = 'sworn-' + a.nome;
    // o nome do modelo passou pela regra do lib/advisor.js (sem espaco, aspas ou quebra de linha)
    const modelo = a.modelo ? JSON.stringify(a.modelo) : '';
    const desc = JSON.stringify(a.descricao);
    if (harness === 'codex') {
      const nivel = a.nome === ESFORCO_NO_DESPACHO ? '' : a.esforco;
      const tem = ESFORCOS_DO_CODEX.includes(nivel);
      const esforco = tem ? 'model_reasoning_effort = "' + nivel + '"\n' : '';
      if (nivel && !tem) {
        passos.push(a.origem + ' tem effort: ' + nivel + ', que o Codex não tem: o agente ficou no ' +
          'esforço padrão dele (escreva um destes, sem aspas: ' + ESFORCOS_DO_CODEX.join(', ') + ')');
      }
      gravar(path.join(projeto, '.codex', 'agents', nome + '.toml'), 'name = ' + JSON.stringify(nome) +
        '\ndescription = ' + desc + (modelo ? '\nmodel = ' + modelo : '') + '\ndeveloper_instructions = ' +
        JSON.stringify(a.corpo) + '\n' + esforco,
      gravados);
    }
    if (harness === 'opencode') {
      const negadas = a.ferramentas.length
        ? NEGADAS_NO_OPENCODE.filter((par) => !par[1].some((f) => a.ferramentas.includes(f))) : [];
      const tools = negadas.length ? 'tools:\n' + negadas.map((par) => '  ' + par[0] + ': false\n').join('') : '';
      gravar(path.join(projeto, '.opencode', 'agent', nome + '.md'), '---\ndescription: ' + desc +
        '\nmode: subagent\n' + (modelo ? 'model: ' + modelo + '\n' : '') + tools + '---\n' + a.corpo, gravados);
    }
  }
  return lista.map((a) => a.nome);
}

/**
 * D1038 (#44): os agentes que o sworn ja gravou em projeto e nao traz mais. Sem isto o arquivo ficava para sempre na
 * pasta de agentes do harness, que seguia oferecendo um agente que ninguem mantem (medido: o sworn-dedupe-judge, que
 * saiu na 0.102.0, num projeto instalado antes dela). So sai o arquivo de nome sworn-<nome da lista>, da pasta do
 * harness que esta sendo instalado: o agente da pessoa e o da pasta do outro harness ficam. O nome que voltou a existir
 * entre os agentes do plugin (`atuais`) nao e retirado. O que nao da para apagar vira um passo, e a instalacao segue.
 * No modo calcular nada sai do disco: o arquivo entra em `calculados` com `novo: null`, e quem apaga e o
 * automatico.agir, que guarda a copia e desfaz; ali so entra arquivo comum (pasta ou atalho com esse nome vira passo).
 * atalho: lista fixa de nomes, e nao o registro do que cada instalacao gravou.
 * limite: so o agente desta lista sai; o de quem desligou a chave `advisor` (o sworn-advisor) fica no projeto.
 * trocar quando: o sworn deixar de trazer outro agente (o nome entra na lista) ou uma skill (a lista vira o registro).
 */
const AGENTES_RETIRADOS = ['dedupe-judge'];
function retirarAgentes(harness, projeto, atuais, gravados, passos) {
  let onde = null;
  if (harness === 'codex') onde = [path.join('.codex', 'agents'), '.toml'];
  if (harness === 'opencode') onde = [path.join('.opencode', 'agent'), '.md'];
  if (!onde) return;
  for (const nome of AGENTES_RETIRADOS) {
    if (atuais.includes(nome)) continue;
    const arq = path.join(projeto, onde[0], 'sworn-' + nome + onde[1]);
    try {
      if (gravados.calculados) {
        if (!fs.lstatSync(arq).isFile()) throw Object.assign(new Error('não é um arquivo'), { code: 'EISDIR' });
        gravados.calculados.push({ arq, novo: null });
      } else {
        fs.unlinkSync(arq);
        gravados.retirados.push(arq);
      }
    } catch (e) {
      if (e.code === 'ENOENT') continue;
      passos.push('não deu para retirar o ' + arq + ' (' + (e.code || e.message) +
        '): apague o arquivo, que é de um agente que o sworn não traz mais');
    }
  }
}

function pastaDoLigado(projeto, harness) {
  return path.join(projeto, '.claude', 'sworn', 'ligado', harness);
}

function contarGanchos(nossos) {
  let n = 0;
  for (const grupos of Object.values(nossos)) for (const g of grupos) n += g.hooks.length;
  return n;
}

function opcoesDe(opcoes) {
  const o = opcoes || {};
  return { projeto: o.projeto || process.cwd(), home: o.home || os.homedir(), raiz: o.raiz || RAIZ,
    ganchos: o.ganchos, calcular: o.calcular === true };
}

/** O arquivo do projeto que so repassa um modulo da pasta opencode/ do plugin. */
const reexporta = (raiz, modulo) => "export { default } from '" +
  pathToFileURL(path.join(raiz, 'opencode', modulo)).href.replace(/'/g, '%27') + "'\n";

const PAINEL = './sworn-painel.js';

/** #53: o painel do plano na TUI do OpenCode. O tui.json e da pessoa: so ganha a linha que falta; o que nao se le fica. */
function ligarPainel(projeto, raiz, gravados, passos) {
  const pasta = path.join(projeto, '.opencode');
  const arq = path.join(pasta, 'tui.json');
  const v = lerConfig(arq);
  const lista = v && (v.plugin === undefined ? [] : v.plugin);
  if (!Array.isArray(lista)) {
    passos.push('não consegui ler a lista "plugin" do ' + arq + ': confira se "' + PAINEL + '" está nela e, se faltar, junte. ' +
      'Sem ele, a lateral do OpenCode fica sem o painel do plano');
  }
  const gravou = gravar(path.join(pasta, 'sworn-painel.js'),
    '// Gravado pelo instalar.js do sworn: o painel do plano na lateral do OpenCode. Para atualizar, rode o instalador.\n' +
    reexporta(raiz, 'painel.mjs'), gravados);
  if (!gravou || !Array.isArray(lista) || lista.some((x) => (Array.isArray(x) ? x[0] : x) === PAINEL)) return;
  gravar(arq, JSON.stringify(Object.assign(v, { plugin: lista.concat(PAINEL) }), null, 2) + '\n', gravados);
}

/**
 * Grava os ganchos do harness, o bloco de instrucoes e a pasta de ligado. Devolve { gravados, passos, retirados };
 * `parou` quando o arquivo do harness nao se leu ou nao se gravou, e nada mais foi feito. `retirados` (D1038): os
 * arquivos de agente que o sworn nao traz mais e que sairam do projeto.
 * D1024: com `calcular`, nada se grava e `calculados` traz [{ arq, novo }] (`novo: null` = apagar, D1038), so de dentro do projeto: a copia do plugin
 * fica como esta, o ponto da compactacao do Codex so entra onde a pessoa nao tem valor, e o passo do
 * /hooks fica para o conferir(), depois da gravacao (aqui o hooks.json do disco ainda e o de antes).
 */
function instalar(harness, opcoes) {
  const o = opcoesDe(opcoes);
  const { projeto, home, raiz } = o;
  const ganchos = o.ganchos || ponte.lerGanchos();
  const gravados = [];
  if (o.calcular) gravados.calculados = [];
  const passos = [];
  gravados.passos = passos;
  const retirados = [];
  gravados.retirados = retirados;
  const nossos = ganchosDoHarness(harness, raiz, ganchos);
  const emJson = (arq, mudar) => {
    const atual = lerConfig(arq);
    if (atual === null) {
      passos.push(lerDoUsuario(arq) === null ? naoLido(arq)
        : 'o ' + arq + ' não é um JSON que dê para ler: conserte e rode o instalador de novo');
      return false;
    }
    return gravar(arq, JSON.stringify(mudar(atual), null, 2) + '\n', gravados);
  };
  const comHooks = (v) => Object.assign(v, { hooks: juntarGanchos(v.hooks, nossos, harness) });
  let ok = true;
  if (harness === 'codex') ok = emJson(path.join(projeto, '.codex', 'hooks.json'), comHooks);
  if (harness === 'opencode') {
    ok = gravar(path.join(projeto, '.opencode', 'plugins', 'sworn.js'),
      '// Gravado pelo instalar.js do sworn: o plugin do sworn no OpenCode. Para atualizar, rode o instalador.\n' +
      reexporta(raiz, 'sworn.mjs'), gravados);
  }
  if (!ok) return { gravados, passos, retirados, parou: true };
  skillsComRaiz(harness, projeto, raiz, gravados, passos);
  const doProjeto = config.carregarProjeto(projeto);
  const modeloDoAdvisor = advisorLib.modeloDe(doProjeto, harness);
  // D1028: a chave torta nao grava o agente calada; o texto do erro nunca traz o valor
  for (const erro of advisorLib.erros(doProjeto ? doProjeto.advisor : undefined)) {
    passos.push('.claude/sworn/projeto.json: ' + erro + (modeloDoAdvisor ? '' : ' (o agente do advisor não foi gravado)'));
  }
  retirarAgentes(harness, projeto, gravarAgentes(harness, projeto, raiz, gravados, passos, modeloDoAdvisor), gravados, passos);
  if (harness === 'opencode') ligarPainel(projeto, raiz, gravados, passos);

  const instrucoes = path.join(projeto, INSTRUCOES);
  const texto = lerDoUsuario(instrucoes);
  if (texto === null) passos.push(naoLido(instrucoes));
  else gravar(instrucoes, comBloco(texto, harness, bloco(harness, raiz)), gravados);

  const ligado = pastaDoLigado(projeto, harness);
  gravar(path.join(ligado, '.gitignore'), '*\n', gravados);
  const eventos = harnessLib.eventosQueDispara(harness).filter((ev) => ponte.scriptsDe(ganchos, ev).length);
  const instalado = { raiz: path.resolve(raiz), quando: new Date().toISOString(), eventos,
    ganchos: contarGanchos(nossos) };
  gravar(path.join(ligado, 'instalado.json'), JSON.stringify(instalado) + '\n', gravados);
  if (harness === 'codex') {
    const codex = o.calcular ? null : aprovacaoNoCodex(projeto, home);
    if (codex && codex.aprovados < contarGanchos(nossos)) passos.push(passoDoCodex(codex, contarGanchos(nossos)));
    // D786: a compactacao do Codex logo depois do gatilho de contexto do sworn.
    const toml = path.join(projeto, '.codex', 'config.toml');
    const c = compactacao.gravarNoCodex(projeto, compactacao.limiarEmVigor(config.carregarProjeto(projeto)).n,
      o.calcular ? { calcular: true } : undefined);
    if (c.erro) passos.push(c.erro);
    else if (c.gravou) gravados.push(toml);
    else if (o.calcular && c.antes === undefined) gravar(toml, c.novo, gravados);
  }
  return o.calcular ? { gravados, passos, retirados, calculados: gravados.calculados } : { gravados, passos, retirados };
}

const snake = (evento) => evento.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase();
const ordenado = (v) => Array.isArray(v) ? v.map(ordenado) : v && typeof v === 'object'
  ? Object.keys(v).sort().reduce((o, k) => { o[k] = ordenado(v[k]); return o; }, {}) : v;

/**
 * O hash com que o /hooks do Codex aprova um gancho (codex-rs: hook_hash em hooks/src/engine/discovery.rs e
 * version_for_toml em config/src/fingerprint.rs): evento, matcher e o gancho normalizado, chaves em ordem, JSON
 * compacto. O Codex nao roda o gancho cujo hash mudou desde a aprovacao.
 */
function hashDoCodex(evento, grupo, gancho) {
  const ev = snake(evento);
  const fim = ev === 'session_end';
  const t = Number.isInteger(gancho.timeout) ? gancho.timeout : (fim ? 1 : 600);
  // Sem o commandWindows, que o Codex no Windows poria no lugar do command: o sworn nao grava esse campo.
  const h = { type: 'command', command: gancho.command,
    timeout: fim ? Math.min(Math.max(t, 1), TETO_DO_FIM_NO_CODEX) : Math.max(t, 1), async: gancho.async === true };
  if (typeof gancho.statusMessage === 'string') h.statusMessage = gancho.statusMessage;
  const id = { event_name: ev, hooks: [h] };
  if (ev !== 'user_prompt_submit' && ev !== 'stop' && typeof grupo.matcher === 'string') id.matcher = grupo.matcher;
  return 'sha256:' + crypto.createHash('sha256').update(JSON.stringify(ordenado(id))).digest('hex');
}

/**
 * Os ganchos do sworn no .codex/hooks.json do projeto: { nossos, aprovados, preso }. Aprovado = o /hooks aprovou como
 * esta hoje: o trusted_hash do [hooks.state."<arquivo>:<evento>:i:j"] igual ao hashDoCodex e sem enabled = false.
 * hooks.json ausente ou ilegivel = nenhum nosso. `preso`: o config.toml que existe e nao se leu (nada se sabe).
 */
function aprovacaoNoCodex(projeto, home) {
  const arq = path.join(projeto, '.codex', 'hooks.json');
  const atual = lerConfig(arq);
  const hooks = atual && atual.hooks && typeof atual.hooks === 'object' ? atual.hooks : {};
  const daConta = path.join(home, '.codex', 'config.toml');
  const toml = lerDoUsuario(daConta);
  const estado = {};
  let chave = null;
  for (const linha of (toml || '').split(/\r?\n/)) {
    const m = /^\s*\[hooks\.state\.(?:'([^']*)'|"((?:[^"\\]|\\.)*)")\]/.exec(linha);
    if (m) {
      chave = barra(m[1] !== undefined ? m[1] : m[2].replace(/\\\\/g, '\\')).toLowerCase();
      estado[chave] = estado[chave] || {};
      continue;
    }
    if (/^\s*\[/.test(linha)) chave = null;
    if (!chave) continue;
    const t = /^\s*trusted_hash\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(linha);
    if (t) estado[chave].hash = t[1] !== undefined ? t[1] : t[2];
    if (/^\s*enabled\s*=\s*false\b/.test(linha)) estado[chave].desligado = true;
  }
  const alvo = barra(arq).toLowerCase();
  const r = { nossos: 0, aprovados: 0, preso: toml === null ? daConta : null };
  for (const [evento, grupos] of Object.entries(hooks)) {
    if (!Array.isArray(grupos)) continue;
    grupos.forEach((grupo, i) => (grupo && Array.isArray(grupo.hooks) ? grupo.hooks : []).forEach((g, j) => {
      if (!ehNosso(g, 'codex')) return;
      r.nossos += 1;
      const e = estado[alvo + ':' + snake(evento) + ':' + i + ':' + j];
      if (e && !e.desligado && e.hash === hashDoCodex(evento, grupo, g)) r.aprovados += 1;
    }));
  }
  return r;
}

function passoDoCodex({ aprovados, preso }, total) {
  if (preso) return naoLido(preso);
  return 'abra o Codex nesta pasta, rode /hooks e aprove os ganchos do sworn (aprovados: ' + aprovados + ' de ' +
    total + '); o Codex pede essa aprovação por segurança e não roda o gancho que mudou desde a última aprovação';
}

/** Le a marca de ligado: { verde, ligados, naoVistos, passos }. Verde = algum gancho rodou depois de instalar
 * e, no Codex, todos estao aprovados. */
function conferir(harness, opcoes) {
  const { projeto, home, raiz } = opcoesDe(opcoes);
  const pasta = pastaDoLigado(projeto, harness);
  const nada = (passo) => ({ verde: false, ligados: [], naoVistos: [], passos: [passo] });
  let inst = null;
  try {
    inst = JSON.parse(fs.readFileSync(path.join(pasta, 'instalado.json'), 'utf8'));
  } catch (e) { /* sem instalar */ }
  if (!inst || typeof inst !== 'object') {
    return nada('os ganchos do sworn não estão no ' + NOMES[harness] + ' deste projeto: rode ' +
      comandoDoInstalar(raiz, harness));
  }
  if (path.resolve(String(inst.raiz)) !== path.resolve(raiz)) {
    return nada('os ganchos apontam para outra pasta do sworn (' + inst.raiz + '): rode ' +
      comandoDoInstalar(raiz, harness) + ' de novo');
  }
  const desde = Date.parse(inst.quando);
  const vistos = {};
  let nomes = [];
  try { nomes = fs.readdirSync(pasta); } catch (e) { /* pasta sumiu */ }
  for (const nome of nomes) {
    const m = /^(\w+)--[\w-]+$/.exec(nome);
    if (!m) continue;
    let quando = NaN;
    try { quando = Date.parse(fs.readFileSync(path.join(pasta, nome), 'utf8').trim()); } catch (e) { /* sumiu */ }
    if (quando >= desde) vistos[m[1]] = true;
  }
  const esperados = Array.isArray(inst.eventos) ? inst.eventos : [];
  const ligados = esperados.filter((e) => vistos[e]);
  const naoVistos = esperados.filter((e) => !vistos[e]);
  // No Codex, o gancho que rodou nao prova os outros: o mudado desde a aprovacao do /hooks nao roda.
  const total = Number(inst.ganchos) || 0;
  const codex = harness === 'codex' ? aprovacaoNoCodex(projeto, home) : null;
  const semAprovar = codex !== null && codex.aprovados < total;
  if (ligados.length && !semAprovar) return { verde: true, ligados, naoVistos, passos: [] };
  const passos = [];
  if (codex && codex.nossos < total) {
    passos.push('o .codex/hooks.json deste projeto não tem os ganchos do sworn ou não dá para ler: rode ' +
      comandoDoInstalar(raiz, harness) + ' de novo');
  } else if (semAprovar) {
    passos.push(passoDoCodex(codex, total));
  }
  if (!ligados.length) passos.push('abra o ' + NOMES[harness] + ' nesta pasta e mande qualquer pedido');
  passos.push('depois rode ' + comandoDoInstalar(raiz, '--conferir ' + harness));
  return { verde: false, ligados, naoVistos, passos };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const conf = args[0] === '--conferir';
  const harness = conf ? args[1] : args[0];
  if (!harnessLib.HARNESSES.includes(harness)) {
    process.stderr.write('uso: node instalar.js <' + harnessLib.HARNESSES.join('|') + '>\n' +
      '     node instalar.js --conferir <harness>\n');
    process.exit(2);
  }
  const linhas = [];
  if (conf) {
    const r = conferir(harness);
    if (r.verde) {
      linhas.push('sworn no ' + NOMES[harness] + ': ligados (' + r.ligados.join(', ') + ').');
      if (r.naoVistos.length) {
        linhas.push('ainda não vistos (rodam quando o evento acontecer): ' + r.naoVistos.join(', '));
      }
    } else {
      linhas.push('sworn no ' + NOMES[harness] + ': faltam os ganchos. Faça:');
      for (const p of r.passos) linhas.push('- ' + p);
    }
    process.stdout.write(linhas.join('\n') + '\n');
    process.exit(r.verde ? 0 : 1);
  }
  const r = instalar(harness);
  linhas.push('sworn no ' + NOMES[harness] + (r.parou ? ': nada foi gravado' : ': gravados'));
  for (const g of r.gravados) linhas.push('- ' + g);
  if (r.retirados.length) linhas.push('retirados (agentes que o sworn não traz mais):');
  for (const g of r.retirados) linhas.push('- ' + g);
  if (r.passos.length) linhas.push('falta:');
  for (const p of r.passos) linhas.push('- ' + p);
  if (!r.parou) linhas.push('confira com: ' + comandoDoInstalar(RAIZ, '--conferir ' + harness));
  process.stdout.write(linhas.join('\n') + '\n');
  if (r.parou) process.exit(1);
}

module.exports = { NOMES, juntarGanchos, instalar, conferir, comando, comandoDoInstalar, hashDoCodex };
