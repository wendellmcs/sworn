'use strict';
// Acha e carrega o Agent SDK do Claude para as sessoes do painel, sem dependencia declarada e sem rodar processo.
// O SDK e opcional: sem ele o painel segue como antes e diz por que nao abre sessao.
//
// Ordem da busca: (1) a variavel SWORN_PAINEL_SDK, a pasta do pacote ou o arquivo de entrada, que manda quando
// definida e nao vazia (aspas em volta saem); (2) node_modules/@anthropic-ai/claude-agent-sdk exato na raiz do plugin
// e na pasta pessoal, nunca nas pastas acima; (3) a raiz global do npm: %APPDATA%/npm/node_modules no Windows (pulada
// sem APPDATA), <prefixo do node>/lib/node_modules no resto. Uma pasta quebrada nao para a busca: o motivo dela so
// volta quando nenhuma outra serve. A variavel nunca cai nos passos seguintes. O require.resolve ficou de fora: ele
// sobe as pastas acima da pessoal e nao acha pacote so ESM. O carregamento e import() da URL do arquivo.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const PACOTE = path.join('node_modules', '@anthropic-ai', 'claude-agent-sdk');
const COMO_ATUALIZAR = 'npm install -g @anthropic-ai/claude-agent-sdk';
const COMO_INSTALAR = `${COMO_ATUALIZAR}, ou SWORN_PAINEL_SDK=<pasta do SDK>`;
const NIVEIS_DA_VERSAO = 4;

// { tipo: 'pasta' | 'arquivo' }, { tipo: null } quando nao existe, ou { tipo: null, erro } quando nao da para ler.
function tipoDoCaminho(p) {
  try {
    return { tipo: fs.statSync(p).isDirectory() ? 'pasta' : 'arquivo' };
  } catch (e) {
    const codigo = (e && e.code) || 'erro';
    return codigo === 'ENOENT' || codigo === 'ENOTDIR' ? { tipo: null } : { tipo: null, erro: codigo };
  }
}

function lerPacote(pasta) {
  try { return JSON.parse(fs.readFileSync(path.join(pasta, 'package.json'), 'utf8')); } catch { return null; }
}

// O caminho de uma condicao do exports: a string, ou default/import dentro do objeto.
function caminhoDaCondicao(v) {
  if (typeof v === 'string') return v;
  if (v && typeof v === 'object') return caminhoDaCondicao(v.default !== undefined ? v.default : v.import);
  return undefined;
}

// O arquivo de entrada que o package.json da pasta diz: exports["."] (default, depois import), depois main.
function entradaDoPacote(pasta) {
  const reinstale = `; reinstale com ${COMO_INSTALAR}`;
  const pj = lerPacote(pasta);
  if (!pj || typeof pj !== 'object') return { motivo: `o SDK em ${pasta} não tem package.json legível${reinstale}` };
  const exp = pj.exports;
  const ponto = exp && typeof exp === 'object' && !Array.isArray(exp) && '.' in exp ? exp['.'] : exp;
  const rel = caminhoDaCondicao(ponto) || pj.main;
  if (typeof rel !== 'string' || !rel) {
    return { motivo: `o package.json de ${pasta} não diz qual arquivo carregar${reinstale}` };
  }
  const arq = path.resolve(pasta, rel);
  const dentro = path.relative(pasta, arq);
  if (!dentro || dentro === '..' || dentro.startsWith('..' + path.sep) || path.isAbsolute(dentro)) {
    return { motivo: `a entrada ${rel} do package.json de ${pasta} fica fora da pasta do pacote${reinstale}` };
  }
  const t = tipoDoCaminho(arq);
  if (t.tipo !== 'arquivo') {
    const falha = t.erro ? `não dá para ler (${t.erro})` : 'não existe';
    return { motivo: `o arquivo de entrada ${arq} do SDK ${falha}${reinstale}` };
  }
  return { caminho: arq };
}

function pastasCandidatas(env, o) {
  const lista = [path.join(o.raizPlugin, PACOTE), path.join(o.pastaPessoal, PACOTE)];
  if (o.plataforma === 'win32') {
    if (env.APPDATA) lista.push(path.join(env.APPDATA, 'npm', PACOTE));
  } else {
    lista.push(path.join(o.prefixoNode, 'lib', PACOTE));
  }
  return lista;
}

function semAspas(texto) {
  const t = texto.trim();
  return t.length >= 2 && t.startsWith('"') && t.endsWith('"') ? t.slice(1, -1).trim() : t;
}

/**
 * Acha o arquivo de entrada do SDK. Devolve { caminho } ou { motivo }.
 * opcoes: raizPlugin, pastaPessoal, plataforma, prefixoNode (cada uma com o valor do sistema por padrao; undefined
 * tambem fica com o padrao).
 */
function acharSdk(env = process.env, opcoes = {}) {
  const o = {
    raizPlugin: path.resolve(__dirname, '..', '..'),
    pastaPessoal: os.homedir(),
    plataforma: process.platform,
    prefixoNode: path.dirname(path.dirname(process.execPath)),
  };
  for (const [chave, valor] of Object.entries(opcoes || {})) if (valor !== undefined) o[chave] = valor;

  const variavel = semAspas(String(env.SWORN_PAINEL_SDK || ''));
  if (variavel) {
    const alvo = path.resolve(variavel);
    const t = tipoDoCaminho(alvo);
    if (!t.tipo) {
      const falha = t.erro ? `que não dá para ler (${t.erro})` : 'que não existe';
      return { motivo: `SWORN_PAINEL_SDK aponta para ${alvo}, ${falha}. Corrija o caminho ou apague a variável para o painel procurar sozinho` };
    }
    return t.tipo === 'arquivo' ? { caminho: alvo } : entradaDoPacote(alvo);
  }

  let primeiroMotivo = null;
  for (const pasta of pastasCandidatas(env, o)) {
    const t = tipoDoCaminho(pasta);
    let r = null;
    if (t.tipo === 'pasta') r = entradaDoPacote(pasta);
    else if (t.erro) r = { motivo: `a pasta ${pasta} do SDK não dá para ler (${t.erro})` };
    if (!r) continue;
    if (r.caminho) return r;
    if (!primeiroMotivo) primeiroMotivo = r.motivo;
  }
  return { motivo: primeiroMotivo || `SDK do Claude não instalado; instale com ${COMO_INSTALAR}` };
}

// A versao do package.json mais perto da entrada, subindo poucas pastas (a entrada costuma ficar em dist/).
function versaoPerto(caminho) {
  let pasta = path.dirname(caminho);
  for (let i = 0; i < NIVEIS_DA_VERSAO; i++) {
    const pj = lerPacote(pasta);
    if (pj && typeof pj.version === 'string' && pj.version) return pj.version;
    const acima = path.dirname(pasta);
    if (acima === pasta) break;
    pasta = acima;
  }
  return 'desconhecida';
}

/** Carrega o SDK pelo arquivo de entrada. Devolve { modulo } ou { motivo }. */
async function carregarSdk(caminho) {
  let modulo;
  try {
    modulo = await import(pathToFileURL(caminho).href);
  } catch (e) {
    const doNode = String((e && e.message) || e).trim().replace(/\.+$/, '');
    // O texto do Node (em ingles) vai so no fim, depois do proximo passo: e o diagnostico, nao a frase.
    return { motivo: `o SDK do Claude em ${caminho} não carregou: o Node achou o arquivo, mas não conseguiu importá-lo. Reinstale com ${COMO_ATUALIZAR}. (detalhe do Node: ${doNode})` };
  }
  if (typeof modulo.query !== 'function') {
    // query e a funcao do SDK que abre a sessao; sem ela o SDK e de antes da API que o painel usa.
    return { motivo: `o SDK do Claude em ${caminho} é antigo demais para o painel (versão ${versaoPerto(caminho)}); atualize com ${COMO_ATUALIZAR}` };
  }
  return { modulo };
}

module.exports = { acharSdk, carregarSdk, COMO_INSTALAR };
