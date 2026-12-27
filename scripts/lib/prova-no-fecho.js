'use strict';
// D794 (C1 do plano unico): a prova de pronto rodada pelo proprio gancho do fecho, so no projeto que o dono ligou na
// maquina dele. A chave fica fora do repositorio (<pasta do Claude>/sworn/prova-no-fecho.json, a lista das raizes
// ligadas, cada uma com o comando que o dono ligou): um repositorio clonado nunca roda nada sozinho, e um commit que
// troque a provaDePronto nao troca o que o gancho roda. Sem a chave, segue o laco de hoje (o modelo roda a prova).
// D1024: o recibo verde do comando exato (recibo-da-prova.js) tambem liga, com `sozinha` e a impressao do que ele roda:
// mudou o comando, o script ou a configuracao, o gancho espera outro verde. O que a pessoa desligou a mao nao volta.
// atalho: a impressao nao cobre os arquivos de teste que o executor acha por padrao nem o que os arquivos citados importam. limite: um commit que so troque um deles roda no fecho, como rodaria no comando do agente; e o arquivo citado que a propria prova regrava (relatorio, tee, --outputFile, compilado) a para ate outro verde. trocar quando: houver isolamento para rodar a prova.
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
require('./busca-do-programa.js').protegerBusca(); // #25 (D964): o Windows nao procura o programa na pasta atual
const { ascii } = require('./escopo.js');
const { textoMostraFalha, rodouZeroTestes } = require('./evidencia.js');
const automatico = require('./automatico.js');
const git = require('./git.js');
const { ehObjeto } = require('./texto.js');
const varredura = require('./varredura.js');

// O teto da prova cabe no teto do gancho do fecho (hooks/hooks.json, Stop); estourou, volta o laco de hoje.
const TETO_MS = 60000;
const CAUDA_LINHAS = 40;
const LINHA_MAX = 200;

function arquivo(env) {
  const e = env || process.env;
  // D799: a bateria aponta a chave para um arquivo da leva e liga so as pastas das rodadas, sem tocar a do dono (quem
  // lanca o Claude ja controla o ambiente dele: a variavel nao abre nada que ele nao tivesse)
  const daLeva = e.SWORN_PROVA_NO_FECHO_CHAVE;
  if (typeof daLeva === 'string' && daLeva.trim()) return path.resolve(daLeva);
  return path.join(e.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'sworn', 'prova-no-fecho.json');
}

// O mesmo projeto escrito de outro jeito (barra final, ".", nome curto do Windows, maiusculas no Windows) e o mesmo.
function normal(raiz) {
  let r = path.resolve(String(raiz));
  try { r = fs.realpathSync.native(r); } catch (e) { /* pasta que ja nao existe: vale o caminho como veio */ }
  return process.platform === 'win32' ? r.toLowerCase() : r;
}

/** A chave lida: { projetos: [{ raiz, prova }], recusadas: [raiz], ilegivel }. Sem a chave, lista vazia; ilegivel (JSON quebrado, tipo
 *  errado), tambem vazia, com a marca: quem le desliga, quem grava recusa (sobrescrever apagaria os outros projetos). */
function lerChave(env) {
  let bruto;
  // so a chave que nao existe e lista vazia; a que existe e nao abre (permissao, trava, pasta) e ilegivel
  try {
    bruto = fs.readFileSync(arquivo(env), 'utf8');
  } catch (e) {
    return { projetos: [], recusadas: [], ilegivel: e.code !== 'ENOENT' };
  }
  try {
    // o BOM que editor e PowerShell gravam no Windows nao torna a chave ilegivel; a chave vazia e lista vazia
    const limpo = bruto.replace(/^\uFEFF/, '');
    if (!limpo.trim()) return { projetos: [], recusadas: [], ilegivel: false };
    const j = JSON.parse(limpo);
    if (!j || !Array.isArray(j.projetos)) return { projetos: [], recusadas: [], ilegivel: true };
    if (j.recusadas !== undefined && !Array.isArray(j.recusadas)) return { projetos: [], recusadas: [], ilegivel: true };
    const recusadas = (j.recusadas || []).filter(function (r) { return typeof r === 'string' && r; });
    return { projetos: j.projetos.filter(function (p) {
      return p && typeof p.raiz === 'string' && p.raiz && typeof p.prova === 'string' && p.prova.trim();
    }), recusadas: recusadas, ilegivel: false };
  } catch (e) {
    return { projetos: [], recusadas: [], ilegivel: true };
  }
}

function daRaiz(projetos, raiz) {
  const r = normal(raiz);
  return projetos.filter(function (p) { return normal(p.raiz) === r; })[0] || null;
}

/** A entrada da raiz: { raiz, prova }, e na que se ligou sozinha tambem { sozinha, impressao, parada }; ou null. */
function entrada(raiz, env) {
  if (typeof raiz !== 'string' || !raiz) return null;
  return daRaiz(lerChave(env).projetos, raiz);
}

/** O comando ligado para a raiz, ou null (desligada, caminho vazio, chave ilegivel). */
function provaLigada(raiz, env) {
  const p = entrada(raiz, env);
  return p ? p.prova.trim() : null;
}

/** Ligada para ESTA prova: a que o projeto declara agora tem de ser a que esta na chave. */
function ligado(raiz, prova, env) {
  return typeof prova === 'string' && Boolean(prova.trim()) && provaLigada(raiz, env) === prova.trim();
}

/** A chave que se vai regravar; recusa caminho vazio e chave ilegivel, com o que fazer. */
function listaParaGravar(raiz, env) {
  if (typeof raiz !== 'string' || !raiz.trim()) throw new Error('falta o caminho do projeto');
  const c = lerChave(env);
  if (c.ilegivel) {
    throw new Error('a chave ' + arquivo(env) + ' esta ilegivel; corrija ou apague o arquivo e rode o comando de novo');
  }
  return c;
}

/** Os itens de `lista` (raizes, ou entradas com `raiz`) que nao sao da `raiz`; a chave editada a mao pode repeti-la: todos saem. */
function semRaiz(lista, raiz) {
  const r = normal(raiz);
  return lista.filter(function (x) { return normal(typeof x === 'string' ? x : x.raiz) !== r; });
}

// Grava inteira ou nao grava: escreve ao lado e renomeia, para uma queda no meio nao deixar a chave pela metade.
function gravarLista(projetos, recusadas, env) {
  const f = arquivo(env);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = f + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(Object.assign({ projetos: projetos }, recusadas.length ? { recusadas: recusadas } : {}),
    null, 2) + '\n', 'utf8');
  try {
    fs.renameSync(tmp, f);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch (x) { /* ja nao existe */ }
    throw e;
  }
}

/** O dono liga o projeto para a prova (ou troca a ligada), e a recusa dele sai; false quando ele ja a tinha ligado. Lanca com caminho ou
 *  prova vazios, ou com a chave ilegivel. */
function ligar(raiz, prova, env) {
  if (typeof prova !== 'string' || !prova.trim()) throw new Error('falta o comando da prova');
  const c = listaParaGravar(raiz, env);
  const atual = daRaiz(c.projetos, raiz);
  const recusadas = semRaiz(c.recusadas, raiz);
  if (atual && !atual.sozinha && atual.prova.trim() === prova.trim() && recusadas.length === c.recusadas.length) return false;
  gravarLista(semRaiz(c.projetos, raiz).concat([{ raiz: path.resolve(raiz), prova: prova.trim() }]), recusadas, env);
  return true;
}

/** O dono desliga o projeto, e o automatico nao o religa; false quando nao estava ligado. Lanca com caminho vazio ou chave ilegivel. */
function desligar(raiz, env) {
  const c = listaParaGravar(raiz, env);
  const depois = semRaiz(c.projetos, raiz);
  gravarLista(depois, semRaiz(c.recusadas, raiz).concat(path.resolve(raiz)), env);
  return depois.length !== c.projetos.length;
}

// A configuracao que o executor de testes ou o gerenciador de pacotes le sozinho e que pode trocar o que roda.
const CONFIGURACAO = new RegExp('^(package\\.json|\\.npmrc|\\.yarnrc(\\.yml)?|\\.pnpmfile\\.cjs|pnpm-workspace\\.yaml|bunfig\\.toml|' +
  'deno\\.jsonc?|(gnu)?makefile|\\.?justfile|taskfile\\.ya?ml|\\.mocharc\\.\\w+|[\\w-]+\\.config\\.[cm]?[jt]s|pytest\\.ini|tox\\.ini|' +
  'setup\\.cfg|pyproject\\.toml|noxfile\\.py|conftest\\.py|pom\\.xml|(build|settings)\\.gradle(\\.kts)?|gradle\\.properties|build\\.rs|' +
  'rakefile|\\.rspec|phpunit\\.xml(\\.dist)?|composer\\.json)$', 'i');
// O nome sem extensao: o node acha o .js, e o shell do Windows, o .cmd ou .exe posto na pasta do projeto.
const EXTENSOES = ['', '.js', '.cjs', '.mjs', '.ts', '.cmd', '.bat', '.exe', '.com', '.ps1', '.sh'];
const APELIDO = { t: 'test', tst: 'test' };
const TETO_DE_PASTAS = 40;
const TETO_DO_ARQUIVO = 5 * 1024 * 1024;
// O repositorio de varios pacotes: o comando da raiz chama os scripts dos outros package.json sem citar a pasta deles.
const VARIOS_PACOTES = ['pnpm-workspace.yaml', 'lerna.json', 'nx.json', 'turbo.json', 'rush.json'];
// O alvo de "> x" e "2>> x" e saida da prova, nao o que ela roda; a seta "=>" do codigo fica.
const REDIRECIONAMENTO = /(^|[^=>-])>{1,2}\s*("[^"]*"|'[^']*'|[^\s"'`;&|()<>]+)/g;

function lerOuNull(ler) { try { return ler(); } catch (e) { return null; } }

/** Os nomes que o texto do comando cita: cada pedaco e, inteiros, o que esta entre aspas (uma dentro da outra tambem) e o
 *  que tem espaco escapado.
 *  O caminho de rede (//maquina) fica de fora: abrir ja seria falar com ela. */
function nomesDe(texto) {
  const t = texto.replace(REDIRECIONAMENTO, '$1 ');
  const nomes = t.split(/[\s"'`=;&|()<>,]+/);
  const dentro = [];
  for (const m of t.matchAll(/"([^"]+)"|'([^']+)'/g)) dentro.push(m[1] || m[2]);
  for (const m of t.matchAll(/\\(["'])(.+?)\\\1/g)) dentro.push(m[2]);
  dentro.forEach(function (d) { nomes.push(d, ...nomesDe(d)); });
  for (const m of t.matchAll(/(?:[^\s"'=\\]|\\.)*\\ (?:[^\s"'=\\]|\\.)*/g)) nomes.push(m[0].replace(/\\ /g, ' '));
  return Array.from(new Set(nomes)).filter(function (x) { return x && !/^[\\/]{2}/.test(x); });
}

/** Os scripts do package.json que `nome` chama, com o pre e o post; o padrao ("test:*") chama os que comecam igual. */
function chamadosPor(scripts, nome) {
  const estrela = nome.indexOf('*');
  if (estrela !== -1) return Object.keys(scripts).filter(function (s) { return s.startsWith(nome.slice(0, estrela)); });
  const chamado = Object.hasOwn(APELIDO, nome) ? APELIDO[nome] : nome;
  return ['pre' + chamado, chamado, 'post' + chamado].filter(function (s) { return Object.hasOwn(scripts, s); });
}

/**
 * A impressao do que o comando roda, na `raiz`: o texto dele, os `scripts` do package.json (os de cada pacote, no
 * repositorio de varios), os arquivos que ele e os scripts que ele chama citam, e a configuracao do executor, na raiz e nas
 * pastas citadas (`--prefix app`). null quando nao da para saber tudo (pastas demais): quem recebe nao roda.
 */
function impressao(raiz, prova) {
  const partes = {};
  const pastas = [];
  const textos = [];
  const scripts = {};
  const vistos = new Set();
  let cortou = false;
  const deVarios = [];
  const incluir = function (f, conteudo) {
    partes[path.relative(raiz, f)] = crypto.createHash('sha256').update(conteudo).digest('hex');
  };
  const verArquivo = function (f) {
    const s = lerOuNull(function () { return fs.statSync(f); });
    if (!s || !s.isFile()) return;
    // do package.json so os scripts contam (verPasta)
    if (path.basename(f).toLowerCase() === 'package.json') { verPasta(path.dirname(f)); return; }
    incluir(f, s.size > TETO_DO_ARQUIVO ? s.size + ':' + s.mtimeMs
      : lerOuNull(function () { return fs.readFileSync(f); }) || 'nao se le');
  };
  // listada: veio da lista de um repositorio de varios pacotes, que ja traz os pacotes de dentro dela
  const verPasta = function (p, listada) {
    if (pastas.indexOf(p) !== -1) return;
    if (pastas.length >= TETO_DE_PASTAS) { cortou = true; return; }
    pastas.push(p);
    let varios = false;
    for (const n of lerOuNull(function () { return fs.readdirSync(p); }) || []) {
      if (CONFIGURACAO.test(n)) verArquivo(path.join(p, n));
      if (VARIOS_PACOTES.indexOf(n) !== -1) { varios = true; verArquivo(path.join(p, n)); }
    }
    for (const n of ['config', 'config.toml']) verArquivo(path.join(p, '.cargo', n));
    // dependencia nova nao troca o comando; o package.json que nao se le conta inteiro
    const f = path.join(p, 'package.json');
    const texto = lerOuNull(function () { return fs.readFileSync(f, 'utf8'); });
    const j = texto === null ? null : lerOuNull(function () { return JSON.parse(texto.replace(/^\uFEFF/, '')); });
    if (ehObjeto(j)) {
      if (j.workspaces) varios = true;
      scripts[p] = ehObjeto(j.scripts) ? j.scripts : {};
      incluir(f, JSON.stringify(scripts[p]));
    } else if (texto !== null) incluir(f, texto);
    if (varios && !listada) deVarios.push(p);
  };
  const verPacotes = function (p) {
    const l = varredura.listar(p);
    if (l.incompleta) { cortou = true; return; }
    for (const rel of l.arquivos) if (/(^|\/)package\.json$/i.test(rel)) verPasta(path.dirname(path.resolve(p, rel)), true);
  };
  const verTexto = function (t) { if (typeof t === 'string' && textos.indexOf(t) === -1) textos.push(t); };
  verPasta(path.resolve(raiz));
  verTexto(prova.trim());
  // as listas crescem no caminho: a pasta citada depois ainda vale para o texto de antes, na volta seguinte
  for (let antes = -1; antes !== pastas.length + textos.length && !cortou;) {
    while (deVarios.length && !cortou) verPacotes(deVarios.pop());
    antes = pastas.length + textos.length;
    for (const t of textos.slice()) {
      for (const nome of nomesDe(t)) {
        for (const p of pastas.slice()) {
          const par = p + '\0' + nome;
          if (vistos.has(par)) continue;
          vistos.add(par);
          const alvo = path.resolve(p, nome);
          const s = lerOuNull(function () { return fs.statSync(alvo); });
          if (s && s.isDirectory()) verPasta(alvo);
          EXTENSOES.forEach(function (x) { verArquivo(alvo + x); });
          if (scripts[p]) chamadosPor(scripts[p], nome).forEach(function (s2) { verTexto(scripts[p][s2]); });
        }
      }
    }
  }
  if (cortou) return null;
  const linhas = Object.keys(partes).sort().map(function (k) { return [k, partes[k]]; });
  return crypto.createHash('sha256').update(JSON.stringify([prova.trim(), linhas])).digest('hex');
}

/**
 * D1024: o comando acabou de passar nesta maquina, pela permissao de sempre: o gancho passa a roda-lo. Nao mexe no que o
 * dono ligou ou desligou a mao, nem religa a que parou. true so quando a pessoa ainda nao sabe (raiz ou prova nova); a
 * impressao nova da mesma prova se grava calada, e a que nao se tira (null) nao liga. Lanca com a chave ilegivel.
 */
function ligarSozinha(raiz, prova, env) {
  // antes de ler a chave: entre le-la e grava-la, outra sessao pode gravar, e a conta demora
  const agora = impressao(raiz, prova);
  const c = listaParaGravar(raiz, env);
  const atual = daRaiz(c.projetos, raiz);
  if (atual && !atual.sozinha || semRaiz(c.recusadas, raiz).length !== c.recusadas.length) return false;
  const mesma = Boolean(atual) && atual.prova.trim() === prova.trim();
  if (mesma && atual.parada) return false;
  if (agora === null) return false;
  if (mesma && atual.impressao === agora) return false;
  gravarLista(semRaiz(c.projetos, raiz).concat([{ raiz: path.resolve(raiz), prova: prova.trim(), sozinha: true,
    impressao: agora }]), c.recusadas, env);
  return !mesma;
}

/** A que se ligou sozinha para ate o dono ligar ou a provaDePronto mudar: 'lenta' (passou do teto) ou 'shell' (so falha no gancho).
 *  true so quando parou agora. */
function parar(raiz, motivo, env) {
  const c = listaParaGravar(raiz, env);
  const atual = daRaiz(c.projetos, raiz);
  if (!atual || !atual.sozinha || atual.parada) return false;
  gravarLista(semRaiz(c.projetos, raiz).concat([Object.assign({}, atual, { parada: motivo })]), c.recusadas, env);
  return true;
}

/** Por que a entrada que se ligou sozinha nao roda agora: 'desligada' (a chave `automatico`), 'lenta', 'shell', 'comando',
 *  'grande' (a impressao nao se tira) ou 'mudou' (a impressao e outra); '' quando roda. */
function porQueNaoRoda(p, prova, projeto) {
  if (!automatico.ligada(projeto, 'prova')) return 'desligada';
  if (p.parada) return p.parada === 'shell' ? 'shell' : 'lenta';
  if (p.prova.trim() !== prova) return 'comando';
  const agora = impressao(p.raiz, prova);
  if (agora === null) return 'grande';
  return p.impressao === agora ? '' : 'mudou';
}

// O embrulho roda a prova no shell e, no teto, mata a arvore inteira: o timeout do spawnSync so mata o shell, e no
// Windows o filho (o node da suite) ficaria orfao, rodando e segurando a pasta. Sai com ESTOUROU no teto.
const ESTOUROU = 124;
const EMBRULHO = [
  'const cp = require("node:child_process");',
  'const win = process.platform === "win32";',
  'const c = cp.spawn(process.argv[1], { shell: true, stdio: "inherit", detached: !win, windowsHide: true });',
  'const t = setTimeout(function () {',
  '  try { if (win) cp.spawnSync("taskkill", ["/pid", String(c.pid), "/T", "/F"], { windowsHide: true, timeout: 10000 });',
  '    else process.kill(-c.pid, "SIGKILL"); } catch (e) {}',
  '  process.exit(' + ESTOUROU + ');',
  '}, Number(process.argv[2]));',
  'c.on("exit", function (codigo) { clearTimeout(t); process.exit(codigo === null ? 1 : codigo); });',
  'c.on("error", function (e) { clearTimeout(t); process.stderr.write("sworn: a prova nao rodou: " + e.message + "\\n");',
  '  process.exit(1); });'
].join('\n');

/**
 * Roda a prova na raiz do projeto, com teto. { ok, codigo, estourou, cauda }: passa so com saida 0, sem falha na
 * saida e sem rodar zero testes (`vazia: true`, so entao); a cauda sao as ultimas linhas da saida, em ASCII (vai ao
 * modelo no motivo do fecho).
 */
function rodar(prova, raiz, tetoMs) {
  if (typeof prova !== 'string' || !prova.trim()) {
    return { ok: false, codigo: null, estourou: false, cauda: 'sworn: a prova nao rodou: sem comando' };
  }
  // acima de 2^31-1 ms o setTimeout dispara na hora: o teto fica no padrao
  const teto = Number.isInteger(tetoMs) && tetoMs > 0 && tetoMs <= 2147483647 ? tetoMs : TETO_MS;
  // a folga de fora so pega o embrulho que travou; quem respeita o teto e o embrulho
  // o "--" impede que uma prova comecando com "-" vire opcao do node
  const inicio = Date.now();
  const r = spawnSync(process.execPath, ['-e', EMBRULHO, '--', prova, String(teto)], { cwd: raiz, encoding: 'utf8',
    timeout: teto + 10000, maxBuffer: 16 * 1024 * 1024, windowsHide: true });
  // a prova tambem pode sair com 124: so conta como teto quando o tempo passou
  const estourou = (r.status === ESTOUROU && Date.now() - inicio >= teto) || Boolean(r.error && r.error.code === 'ETIMEDOUT');
  // a prova que nao chegou ao fim por outro motivo (pasta que nao existe, saida acima do maxBuffer) diz a causa
  const causa = r.error && !estourou ? '\nsworn: a prova nao rodou ate o fim: ' + (r.error.code || r.error.message) : '';
  const saida = String(r.stdout || '') + String(r.stderr || '') + causa;
  // linha a linha: o ascii() junta as quebras de linha
  const cauda = saida.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n').slice(-CAUDA_LINHAS)
    .map(function (l) { return ascii(l).slice(0, LINHA_MAX); }).join('\n');
  // #89 (ideia de affaan-m/ECC): verde vazio nao e prova
  const vazia = !estourou && r.status === 0 && rodouZeroTestes(saida, prova);
  return Object.assign({ ok: !estourou && r.status === 0 && !vazia && !textoMostraFalha(saida), codigo: r.status,
    estourou: estourou, cauda: cauda }, vazia ? { vazia: true } : {});
}

// O conserto em arquivo novo e codigo-fonte; o log, o relatorio e a cobertura que a propria prova grava nao sao.
const FONTE = new RegExp('\\.(?:[cm]?[jt]sx?|vue|svelte|astro|css|s[ac]ss|less|py|go|rb|java|kts?|scala|groovy|gradle|dart|rs|cs|fs|vb|' +
  'c|cc|cpp|h|hpp|mm?|php|swift|exs?|erl|hs|clj|lua|pl|r|sh|bat|cmd|psm?1|sql|prisma|graphql|proto|tf|ya?ml|toml)$', 'i');
const FORA_DA_FOTO = [':/', ':(top,exclude,glob)**/.claude/sworn/**', ':(top,exclude,glob)**/.sworn/**'];

/**
 * D1024: a foto do codigo de `raiz`: o commit em que ele esta, o diff dos rastreados contra ele e o conteudo dos novos
 * que sao fonte, sem o que o sworn grava. Duas iguais dizem que o sworn nao viu conserto entre elas, nem pelo shell nem
 * ja no commit. null fora do git, sem commit ou sem resposta.
 * atalho: o rastreado que a propria prova regrava e o commit que nao muda codigo mudam a foto. limite: ai a diferenca de shell passa por conserto, e a prova volta a rodar no fecho seguinte. trocar quando: um projeto assim ficar no laco.
 * atalho: o novo fora da lista FONTE (json, html, xml, log) nao entra, porque pode ser relatorio da propria prova. limite: o conserto feito so nele passa por diferenca de shell, e a prova para ate ligarem de novo. trocar quando: alguem perder a prova por isso.
 */
function foto(raiz) {
  const teto = { maxBuffer: 32 * 1024 * 1024 };
  const commit = git.correr(raiz, ['rev-parse', 'HEAD']);
  const diff = commit === null ? null : git.correr(raiz, ['diff', 'HEAD', '--binary', '--no-ext-diff', '--no-textconv', '--'].concat(FORA_DA_FOTO), teto);
  const novos = diff === null ? null
    : git.correr(raiz, ['ls-files', '-z', '--others', '--exclude-standard', '--'].concat(FORA_DA_FOTO), teto);
  if (novos === null) return null;
  const h = crypto.createHash('sha256').update(commit + '\0' + diff);
  for (const rel of novos.split('\0').filter(function (n) { return FONTE.test(n); }).sort()) {
    const abs = path.resolve(raiz, rel);
    const s = lerOuNull(function () { return fs.lstatSync(abs); });
    h.update('\0' + rel + '\0');
    if (!s || !s.isFile()) continue;
    h.update(s.size > TETO_DO_ARQUIVO ? s.size + ':' + s.mtimeMs : lerOuNull(function () { return fs.readFileSync(abs); }) || 'nao se le');
  }
  return h.digest('hex');
}

module.exports = { TETO_MS, CAUDA_LINHAS, arquivo, normal, entrada, ligado, provaLigada, ligar, desligar, impressao, ligarSozinha, parar,
  porQueNaoRoda, rodar, foto };
