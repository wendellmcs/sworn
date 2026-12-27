'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const texto = require('./texto.js');
const glob = require('./glob.js');
const jsonio = require('./jsonio.js');

const LIMITES = (function () {
  try { return JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'modelos', 'limites.json'), 'utf8')); }
  catch (e) { return { delegaveisConhecidos: [] }; }
})();

// pendencia #17 (dono, 2026-11-19): o JSON quebrado sai sem a mensagem do V8, que copia um trecho do texto (credencial
// inclusive); o erro de leitura segue com a causa. Decide pela etapa: um erro de leitura sem code nao vira "JSON".
function causaDaLeitura(r) {
  return r.etapa === 'json' ? 'nao e JSON valido' : texto.causaDoErro(r.erro);
}

// A4-01: sem o semBom, o settings.json gravado com BOM (PowerShell 5.1) voltava null e o ambiente saia vazio, calado.
// A4-amb-2 (pedido 12), estados: so ENOENT e ausente; quebrado, ilegivel ou que nao e objeto entra em `naoLidos`
// (`rel (causa)`) - antes era ausente, calado, e o init dizia "nada" de um projeto que configura.
function lerObjeto(cwd, rel, naoLidos) {
  const r = jsonio.ler(path.join(cwd, rel), { objeto: true });
  if (r.erro) naoLidos.push(rel + ' (' + causaDaLeitura(r) + ')');
  else if (r.etapa === 'forma') naoLidos.push(rel + ' (nao e um objeto JSON)');
  return r.valor;
}

// A4-75: o campo que tem de ser um mapa de nomes; lista ou texto virava nomes de indice ("0") ou letras e, calado,
// plugins e servidores que nao existem. Fora da forma: {} e o motivo em `naoLidos`.
function mapa(obj, campo, rel, naoLidos) {
  const v = obj[campo];
  if (v === undefined || v === null) return {};
  if (typeof v === 'object' && !Array.isArray(v)) return v;
  naoLidos.push(rel + ' (' + campo + ' nao e um objeto de nomes)');
  return {};
}

// A4-36: o .mcp.json vale nas duas formas, { "mcpServers": { nome: {...} } } (a do Claude Code) ou os servidores
// direto na raiz, { nome: {...} }; com a chave mcpServers presente, so ela conta
function servidoresDoProjeto(cwd, naoLidos) {
  const m = lerObjeto(cwd, '.mcp.json', naoLidos) || {};
  return Object.prototype.hasOwnProperty.call(m, 'mcpServers') ? mapa(m, 'mcpServers', '.mcp.json', naoLidos) : m;
}

// o que ha em `rel`, com o link seguido ate o alvo: [{ nome, st }]. So o ausente e vazio; o ilegivel entra em `naoLidos`
function entradas(cwd, rel, naoLidos) {
  try {
    return fs.readdirSync(path.join(cwd, rel)).map(function (nome) {
      // a entrada que nao se le (ELOOP, EACCES) sai sozinha: as outras seguem
      try { return { nome: nome, st: fs.statSync(path.join(cwd, rel, nome), { throwIfNoEntry: false }) }; }
      catch (e) { naoLidos.push(rel + '/' + nome + ' (' + texto.causaDoErro(e) + ')'); return {}; }
    }).filter(function (e) { return e.st; });
  } catch (e) {
    if (e.code !== 'ENOENT') naoLidos.push(rel + ' (' + texto.causaDoErro(e) + ')');
    return [];
  }
}

function subpastas(cwd, rel, naoLidos) {
  return entradas(cwd, rel, naoLidos).filter(function (e) { return e.st.isDirectory(); })
    .map(function (e) { return e.nome; });
}

function arquivosMd(cwd, rel, naoLidos) {
  return entradas(cwd, rel, naoLidos).filter(function (e) { return e.st.isFile() && e.nome.endsWith('.md'); })
    .map(function (e) { return e.nome.replace(/\.md$/, ''); });
}

/**
 * H9-3 (D881, curso Introduction to MCP): os servidores MCP de fora do .mcp.json, do `~/.claude.json` que o Claude
 * Code grava: os do usuario (`mcpServers` no topo, valem em todo projeto) e os locais (`projects[<raiz>].mcpServers`,
 * so neste). So os NOMES: o arquivo guarda configuracao e credencial de servidor, e nenhum valor sai daqui. A chave do
 * projeto vem com barra normal e, no Windows, sem caixa fixa ("c:/..."): compara pela barra normal, sem caixa no
 * Windows. Ausente = nada; ilegivel ou fora da forma entra em `naoLidos` pelo nome do arquivo (fail-open: e inventario,
 * nao trava).
 */
function mcpForaDoProjeto(cwd, claudeJson, rotulo, naoLidos) {
  const vazio = { usuario: [], local: [] };
  const r = jsonio.ler(claudeJson, { objeto: true });
  // o jsonio.ler ja devolve o ausente (ENOENT) sem erro e sem valor, como no lerObjeto. O erro de JSON do V8 copia um
  // trecho do texto ("Unexpected token ..., "<texto>" is not valid JSON"): no arquivo de credencial, so o codigo do
  // erro de leitura sai, nunca a mensagem do parser.
  if (r.erro) {
    naoLidos.push(rotulo + ' (' + causaDaLeitura(r) + ')');
    return vazio;
  }
  if (r.etapa === 'forma') { naoLidos.push(rotulo + ' (nao e um objeto JSON)'); return vazio; }
  if (!r.valor) return vazio;
  const usuario = Object.keys(mapa(r.valor, 'mcpServers', rotulo, naoLidos));
  const projetos = mapa(r.valor, 'projects', rotulo, naoLidos);
  const semCaixa = process.platform === 'win32';
  const chave = function (p) { const n = String(p).replace(/\\/g, '/').replace(/\/+$/, ''); return semCaixa ? n.toLowerCase() : n; };
  const alvo = chave(path.resolve(cwd));
  // a mesma pasta pode estar em mais de uma chave (caixa ou barra diferentes): os servidores de todas contam
  const local = [];
  Object.keys(projetos).filter(function (p) { return chave(p) === alvo; }).forEach(function (p) {
    const doProjeto = projetos[p];
    if (!doProjeto || typeof doProjeto !== 'object' || Array.isArray(doProjeto)) {
      naoLidos.push(rotulo + ' (projects deste projeto nao e um objeto)');
      return;
    }
    for (const n of Object.keys(mapa(doProjeto, 'mcpServers', rotulo + ', projects deste projeto', naoLidos))) {
      if (local.indexOf(n) === -1) local.push(n);
    }
  });
  return { usuario: usuario, local: local };
}

/** O `.claude.json` mora na pasta de config quando CLAUDE_CONFIG_DIR a muda; senao, na pasta pessoal. */
function caminhoDoClaudeJson(env) {
  return env && env.CLAUDE_CONFIG_DIR ? path.join(env.CLAUDE_CONFIG_DIR, '.claude.json') : path.join(os.homedir(), '.claude.json');
}

/** O nome do arquivo nos avisos, o mesmo que o caminhoDoClaudeJson escolhe (sem a pasta pessoal por extenso). */
function rotuloDoClaudeJson(env) {
  return env && env.CLAUDE_CONFIG_DIR ? '$CLAUDE_CONFIG_DIR/.claude.json' : '~/.claude.json';
}

/** O rotulo que o chamador passou em `opcoes.rotuloClaudeJson`; sem ele, o da pasta pessoal. */
function rotuloDe(opcoes) {
  return opcoes && typeof opcoes.rotuloClaudeJson === 'string' && opcoes.rotuloClaudeJson ? opcoes.rotuloClaudeJson : '~/.claude.json';
}

/**
 * Decisao 3 de pre-sessao: nucleo proprio + DETECCAO.
 * O que ja existe no projeto nao se duplica: delega-se, ou deixa-se em paz.
 * `opcoes.claudeJson`: o caminho do `~/.claude.json`, que so quem roda pela linha de comando passa (o teste de
 * biblioteca nao le o arquivo da maquina); sem ele, `mcpForaDoProjeto` sai vazio. `opcoes.rotuloClaudeJson`: o
 * nome dele nos avisos (o `rotuloDoClaudeJson`); sem ele, `~/.claude.json`.
 */
function detectar(cwd, opcoes) {
  const naoLidos = [];
  const settings = lerObjeto(cwd, '.claude/settings.json', naoLidos) || {};
  const local = lerObjeto(cwd, '.claude/settings.local.json', naoLidos) || {};

  // A4-amb-1 (pedido 12), borda: `false` e plugin desligado - e o local, que vale por cima do settings, desliga.
  const ligados = Object.assign({}, mapa(settings, 'enabledPlugins', '.claude/settings.json', naoLidos),
    mapa(local, 'enabledPlugins', '.claude/settings.local.json', naoLidos));
  const plugins = Object.keys(ligados).filter(function (p) { return ligados[p] !== false; });

  const hooks = Object.keys(Object.assign({}, mapa(settings, 'hooks', '.claude/settings.json', naoLidos),
    mapa(local, 'hooks', '.claude/settings.local.json', naoLidos)));

  const mcp = Object.keys(servidoresDoProjeto(cwd, naoLidos));

  const fora = opcoes && typeof opcoes.claudeJson === 'string' && opcoes.claudeJson
    ? mcpForaDoProjeto(cwd, opcoes.claudeJson, rotuloDe(opcoes), naoLidos) : { usuario: [], local: [] };
  const todosMcp = mcp.concat(fora.usuario, fora.local);

  const delegaveis = [];
  for (const d of (LIMITES.delegaveisConhecidos || [])) {
    const achou = plugins.some(function (p) { return p.indexOf(d.nome) === 0; }) ||
                  todosMcp.some(function (m) { return m.indexOf(d.nome) !== -1; });
    if (achou) delegaveis.push(d.nome + ': ' + d.delega);
  }

  return {
    plugins: plugins,
    skills: subpastas(cwd, '.claude/skills', naoLidos),
    agentes: arquivosMd(cwd, '.claude/agents', naoLidos),
    hooks: hooks,
    mcp: mcp,
    mcpForaDoProjeto: fora,
    delegaveis: delegaveis,
    naoLidos: naoLidos
  };
}

// Origem: affaan-m/ECC - ideia: apontar o servidor MCP sem versao fixa (#93) e o gancho morto (#94). Os dois erram
// calados: um baixa outro codigo amanha, o outro nunca roda. Opcao que nao esta nas listas: calado, sem adivinhar.
const FORMA_NPM = {
  semValor: /^(-y|--yes|-q|--quiet|--prefer-online|--prefer-offline|--bun|--)$/,
  nuncaBaixa: /^--(no|no-install|offline)$/,
  comValor: /^$/, pacote: /^(-p|--package)$/, solto: /^(@[\w.~-]+\/)?\w[\w.~-]*(@latest)?$/
};
const FORMAS = {
  npx: FORMA_NPM,
  bunx: FORMA_NPM,
  uvx: {
    semValor: /^(-q|--quiet|--isolated|--no-cache|--refresh|--)$/, nuncaBaixa: /^--offline$/, comValor: /^(-p|--python|--with|--index-url|--index)$/,
    pacote: /^--from$/, solto: /^\w[\w.-]*(\[[\w,.-]*\])?(@latest)?$/
  },
  docker: {
    semValor: /^(-[ditqP]+|--rm|--init|--interactive|--tty|--detach|--privileged|--read-only)$/, nuncaBaixa: /^$/,
    comValor: /^(-[evpuwhlm]|--(env|env-file|volume|mount|name|network|net|publish|user|workdir|entrypoint|pull|platform|memory|cpus|add-host|label|hostname|gpus|cap-add|cap-drop|security-opt))$/,
    // so a imagem com pasta: o nome solto pode ser a imagem feita nesta maquina, que nao tem versao para fixar
    pacote: /^$/, solto: /^(?!localhost)[\w.-]+(:\d+)?(\/[\w.-]+)+(:latest)?$/
  }
};

/** Os pacotes (ou a imagem) que o comando do servidor baixa; [] quando nao da para dizer com certeza. */
function pacotesDoServidor(args, forma) {
  const pacotes = []; // os do -p/--from: as opcoes entre eles e o comando ainda podem proibir baixar
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (typeof a !== 'string') return [];
    if (a[0] !== '-') return pacotes.length ? pacotes : [a];
    const corte = a.startsWith('--') ? a.indexOf('=') : -1;
    const nome = corte === -1 ? a : a.slice(0, corte);
    // o que proibe baixar roda o que ja esta na maquina: nada muda sozinho
    if (forma.nuncaBaixa.test(a) || (nome === '--pull' && (corte === -1 ? args[i + 1] : a.slice(corte + 1)) === 'never')) return [];
    if (forma.pacote.test(nome)) { pacotes.push(corte === -1 ? args[++i] : a.slice(corte + 1)); continue; }
    if (forma.semValor.test(a)) continue;
    if (forma.comValor.test(nome)) { if (corte === -1) i++; continue; }
    if (!a.startsWith('--') && forma.comValor.test(a.slice(0, 2))) continue; // o valor colado: -v/a:/b
    // opcao fora das listas: nao se sabe onde o comando comeca, e a que proibe baixar pode vir depois
    return args.slice(i).some(function (x) { return forma.nuncaBaixa.test(x); }) ? [] : pacotes;
  }
  return pacotes;
}

/** O nome do pacote (ou imagem) sem versao fixa que o servidor baixa, ou null. */
function semVersaoFixa(cwd, servidor, naoLidos) {
  let args = Array.isArray(servidor.args) ? servidor.args : [];
  const nomeDe = function (c) { return path.win32.basename(String(c)).replace(/\.(cmd|exe)$/i, '').toLowerCase(); };
  let nome = nomeDe(servidor.command);
  if (nome === 'cmd' && /^\/c$/i.test(args[0])) { nome = nomeDe(args[1]); args = args.slice(2); }
  if (nome === 'docker') { if (args[0] !== 'run') return null; args = args.slice(1); }
  const forma = Object.prototype.hasOwnProperty.call(FORMAS, nome) ? FORMAS[nome] : null;
  if (!forma) return null;
  return pacotesDoServidor(args, forma).find(function (p) {
    if (typeof p !== 'string' || p.length > 120 || !forma.solto.test(p)) return false;
    // o npx usa antes o pacote que o projeto instala, na versao do projeto
    if (forma !== FORMA_NPM || p.endsWith('@latest')) return true;
    const antes = naoLidos.length;
    const pkg = lerObjeto(cwd, 'package.json', naoLidos) || {};
    if (naoLidos.length > antes) return false; // sem ler o package.json nao da para acusar: sai como NAO CONFERIDO
    return !['dependencies', 'devDependencies', 'optionalDependencies'].some(function (c) {
      return pkg[c] && Object.prototype.hasOwnProperty.call(pkg[c], p);
    }) && !['', '.bin/'].some(function (d) { return fs.existsSync(path.join(cwd, 'node_modules', d + p)); });
  }) || null;
}

/**
 * O script do projeto que o comando do gancho roda, relativo a raiz; null quando o caminho nao e certo (variavel,
 * encadeamento, glob, opcao do interpretador, caminho fora do projeto).
 */
function scriptDoGancho(gancho) {
  const bruto = [gancho.command].concat(Array.isArray(gancho.args) ? gancho.args : []);
  if (bruto.some(function (p) { return typeof p !== 'string' || p.length > 2000; })) return null;
  const naRaiz = bruto.map(function (p) {
    return p.replace(/\$\{CLAUDE_PROJECT_DIR\}|\$CLAUDE_PROJECT_DIR(?!\w)|%CLAUDE_PROJECT_DIR%/g, '.');
  });
  if (naRaiz.some(function (p) { return /[|&;<>()`\\*?[\]{}~$%!:\r\n]/.test(p); })) return null;
  let partes = naRaiz;
  if (!Array.isArray(gancho.args)) {
    const PALAVRA = /(?:"[^"]*"|'[^']*'|[^\s"'])+/g;
    if (naRaiz[0].replace(PALAVRA, '').trim()) return null; // aspa sem par
    partes = (naRaiz[0].match(PALAVRA) || []).map(function (p) { return p.replace(/["']/g, ''); });
  }
  const s = /^(node|python3?|bash|sh)$/.test(partes[0]) ? partes[1] : (partes[0] || '').indexOf('/') > 0 ? partes[0] : null;
  if (!s || s[0] === '-' || !/^[\w .@/-]{1,160}\.\w+$/.test(s)) return null;
  const rel = path.posix.normalize(s);
  return path.posix.isAbsolute(rel) || rel.startsWith('../') ? null : rel;
}

function naoExiste(alvo) {
  try { fs.statSync(alvo); return false; } catch (e) { return e.code === 'ENOENT' || e.code === 'ENOTDIR'; }
}

/** O que o projeto manda rodar e sai errado calado: { semVersao, semScript: [{ onde, alvo }], naoLidos }. */
function mandadoRodar(cwd) {
  const r = { semVersao: [], semScript: [], naoLidos: [] };
  const lista = function (v) { return Array.isArray(v) ? v : []; };
  // `arquivo:linha` do 1o `alvo` depois de `de` no texto; so o arquivo quando o texto o escreve de outro jeito
  const onde = function (rel, de, alvo) {
    let t = '';
    try { t = fs.readFileSync(path.join(cwd, rel), 'utf8'); } catch (e) { /* mudou desde a leitura: sem a linha */ }
    // o alvo depois da chave: o nome do servidor pode conter o do pacote, e pode ser argumento de outro servidor
    const chave = new RegExp(de.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*:').exec(t);
    const i = t.indexOf(alvo, chave ? chave.index + chave[0].length : 0);
    return rel + (i === -1 ? '' : ':' + t.slice(0, i).split('\n').length);
  };
  const servidores = servidoresDoProjeto(cwd, r.naoLidos);
  Object.keys(servidores).forEach(function (n) {
    const alvo = servidores[n] && servidores[n].command ? semVersaoFixa(cwd, servidores[n], r.naoLidos) : null;
    if (alvo) r.semVersao.push({ onde: onde('.mcp.json', JSON.stringify(n), alvo), alvo: alvo });
  });
  ['.claude/settings.json', '.claude/settings.local.json'].forEach(function (rel) {
    const ganchos = mapa(lerObjeto(cwd, rel, r.naoLidos) || {}, 'hooks', rel, r.naoLidos);
    Object.keys(ganchos).forEach(function (evento) {
      lista(ganchos[evento]).forEach(function (grupo) {
        lista(grupo && grupo.hooks).forEach(function (g) {
          const alvo = g && g.command ? scriptDoGancho(g) : null;
          if (!alvo || !naoExiste(path.join(cwd, alvo))) return;
          const escrito = g.args ? path.posix.basename(alvo) : JSON.stringify(g.command);
          r.semScript.push({ onde: onde(rel, JSON.stringify(evento), escrito), alvo: alvo });
        });
      });
    });
  });
  return r;
}

/** As linhas da abertura para o mandadoRodar, ou '' quando nao ha achado. Nada do env nem dos args vai no texto. */
function avisoDaAbertura(cwd) {
  const r = mandadoRodar(cwd);
  const listar = function (itens) {
    return itens.slice(0, 3).map(function (x) { return x.onde + ' `' + x.alvo + '`'; }).join(', ') +
      (itens.length > 3 ? ' (e mais ' + (itens.length - 3) + ')' : '') + '. ';
  };
  const linhas = [];
  if (r.semVersao.length) {
    linhas.push('sworn: o .mcp.json baixa servidor MCP sem versao fixa, e o codigo que roda muda sem ninguem ver: ' +
      listar(r.semVersao) + 'Fixe a versao que voces usam (pacote@1.2.3, imagem:1.2.3).');
  }
  if (r.semScript.length) {
    linhas.push('sworn: gancho do projeto que aponta para script que nao existe, e por isso nao roda: ' +
      listar(r.semScript) + 'Devolva o script, ou tire o gancho do settings.');
  }
  if (r.naoLidos.length) {
    linhas.push('sworn: NAO CONFERIDO se ha gancho sem script ou servidor MCP sem versao fixa, porque nao deu para ler: ' +
      Array.from(new Set(r.naoLidos)).slice(0, 3).join(', ') + '. Corrija o arquivo e abra a sessao de novo.');
  }
  return linhas.join('\n');
}

// Tudo o que os ganchos gravam, mudam ou tiram sozinhos no projeto alheio. Peca nova que grava entra aqui primeiro: o
// test/fiacao.test.js roda uma sessao inteira e reprova o que sair desta lista.
// Fora dela: o que so sai de comando que alguem roda (/sworn:init, instalar.js, catalogo.js) e o conferir-depois.js, que
// devolve ao arquivo do usuario o conteudo que ele ja tinha.
// Origem: mvanhorn/last30days-skill (MIT) - ideia: declarar num lugar so o que se grava no projeto dos outros.
const GRAVA_NO_PROJETO = [
  { oque: 'a configuracao e as regras, no primeiro Edit',
    onde: ['.claude/sworn/projeto.json', '.claude/sworn/regras.md'] },
  { oque: 'a conta das travas (e a que nao se leu, guardada), o dono do plano e o do handoff',
    onde: ['.claude/sworn/contadores.json', '.claude/sworn/contadores.json.corrompido', '.claude/sworn/plano-ativo.json',
      '.claude/sworn/handoff-donos.json'] },
  { oque: 'a marca do aviso que ja saiu',
    onde: ['.claude/sworn/auditoria.json', '.claude/sworn/atalhos-revisao.json', '.claude/sworn/calibrar-ordem.json',
      '.claude/sworn/migracao-avisada.json', '.claude/sworn/referencia-*.json'] },
  { oque: 'cada acao sozinha, com a copia de antes, para desfazer',
    onde: ['.claude/sworn/automatico/**'] },
  { oque: 'os pedidos do usuario, que o fecho cobra, e os vereditos da revisao cega',
    onde: ['.claude/sworn/pedidos/**', '.claude/sworn/revisao/**'] },
  { oque: 'a pasta e o escopo no lugar antigo, que saem de la quando mudam',
    onde: ['.claude/esquadro/**', '.claude/sworn/escopo.md', '.claude/sworn/escopos/**'] },
  { oque: 'o escopo da tarefa',
    onde: ['.sworn/escopo.md', '.sworn/escopos/**'] },
  { oque: 'o texto de continuacao e a abertura depois da compactacao',
    onde: ['.sworn/handoff/**', '.sworn/reabertura/**'] },
  { oque: 'o custo da sessao e a saida inteira dos testes',
    onde: ['.sworn/custo/**', '.sworn/provas/**'] },
  { oque: 'a copia do que um comando deixou, antes de restaurar',
    onde: ['.sworn/restaurados/**'] },
  { oque: 'o ponto da compactacao, no arquivo pessoal, e a linha que o tira do git',
    onde: ['.claude/settings.local.json', '.git/info/exclude'] },
  { oque: 'so com o Codex ou o OpenCode ja em uso no projeto (lib/harness-sozinho.js): os ganchos, os ' +
      'agentes e as skills do sworn neles, e o bloco marcado do AGENTS.md',
    onde: ['.claude/sworn/ligado/**', '.codex/hooks.json', '.codex/config.toml', '.codex/agents/sworn-*.toml',
      '.opencode/plugins/sworn.js', '.opencode/sworn-painel.js', '.opencode/tui.json', '.opencode/agent/sworn-*.md',
      '.agents/skills/sworn-*/**', 'AGENTS.md'] },
];

/** O caminho (a partir da raiz do projeto) esta no GRAVA_NO_PROJETO? */
function declarado(rel) {
  return GRAVA_NO_PROJETO.some(function (x) { return glob.casaAlgum(x.onde, rel); });
}

module.exports = { LIMITES, caminhoDoClaudeJson, rotuloDoClaudeJson, rotuloDe, detectar, mandadoRodar, avisoDaAbertura,
  GRAVA_NO_PROJETO, declarado };
