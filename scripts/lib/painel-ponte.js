'use strict';
// Painel de sessoes, fase 3: a ponte entre o painel ao vivo e o gancho das sessoes. O painel grava, ao subir, a porta,
// o token e o pid dele em <pasta de config do Claude Code>/sworn/painel/ponte.json, e apaga ao sair; o gancho so le.
// Sem o arquivo, com ele fora da forma ou com o pid morto, o painel esta desligado e o gancho sai na hora.
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

// A mesma pasta de config que o Claude Code usa: CLAUDE_CONFIG_DIR, ou .claude na pasta pessoal.
function pasta(env) {
  const e = env || process.env;
  const config = typeof e.CLAUDE_CONFIG_DIR === 'string' && e.CLAUDE_CONFIG_DIR.trim() !== ''
    ? e.CLAUDE_CONFIG_DIR
    : path.join(os.homedir(), '.claude');
  return path.join(config, 'sworn', 'painel');
}

function caminho(env) { return path.join(pasta(env), 'ponte.json'); }

function novoToken() { return crypto.randomBytes(32).toString('hex'); }

// O sinal 0 so pergunta se o processo existe. EPERM: existe, mas e de outro usuario.
function pidVivo(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}

function valida(d) {
  return d !== null && typeof d === 'object' &&
    Number.isInteger(d.porta) && d.porta >= 1 && d.porta <= 65535 &&
    typeof d.token === 'string' && /^[0-9a-f]{64}$/.test(d.token) &&
    Number.isInteger(d.pid) && d.pid > 0;
}

// Grava por um arquivo temporario e troca de nome: quem le nunca pega o arquivo pela metade. O temporario tem nome
// aleatorio e nasce novo (`wx`: nao segue um link nem reusa o arquivo que ja esta la), com 0600; no Windows o modo nao
// vale, e o arquivo herda a permissao da pasta de config. A gravacao que falha tira o temporario e repassa o erro.
function gravarSeguro(arq, dados) {
  fs.mkdirSync(path.dirname(arq), { recursive: true, mode: 0o700 });
  const tmp = arq + '.' + process.pid + '.' + crypto.randomBytes(8).toString('hex') + '.tmp';
  try {
    fs.writeFileSync(tmp, JSON.stringify(dados), { mode: 0o600, flag: 'wx' });
    fs.renameSync(tmp, arq);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch (x) { /* o temporario nem chegou a existir */ }
    throw e;
  }
  return arq;
}

function gravar(dados, env) {
  if (!valida(dados)) throw new Error('ponte do painel fora da forma');
  return gravarSeguro(caminho(env), { porta: dados.porta, token: dados.token, pid: dados.pid });
}

// A ponte do painel que esta de pe, ou null. `vivo` troca a pergunta do pid, para o teste.
function ler(env, vivo) {
  let d;
  try {
    d = JSON.parse(fs.readFileSync(caminho(env), 'utf8'));
  } catch (e) {
    return null;
  }
  if (!valida(d)) return null;
  if (!(vivo || pidVivo)(d.pid)) return null;
  return { porta: d.porta, token: d.token, pid: d.pid };
}

// So apaga a ponte do proprio painel: a de outro painel que subiu depois fica.
function apagar(pid, env) {
  const arq = caminho(env);
  let d;
  try {
    d = JSON.parse(fs.readFileSync(arq, 'utf8'));
  } catch (e) {
    return false;
  }
  if (!d || d.pid !== pid) return false;
  try {
    fs.unlinkSync(arq);
    return true;
  } catch (e) {
    return false;
  }
}

// O JSON de um arquivo da pasta do painel: `undefined` quando o arquivo nao existe, `null` quando nao se le.
function lerArquivo(arq) {
  let texto;
  try {
    texto = fs.readFileSync(arq, 'utf8');
  } catch (e) {
    return e.code === 'ENOENT' ? undefined : null;
  }
  try {
    return JSON.parse(texto);
  } catch (e) {
    return null;
  }
}

function apagarArquivo(arq) {
  try {
    fs.unlinkSync(arq);
    return true;
  } catch (e) {
    return false;
  }
}

const HEX64 = /^[0-9a-f]{64}$/;

// Fase 5 (D961, R4): o codigo desta maquina central, fixo entre subidas. Devolve `{ codigo }`, `{ ausente: true }` (nasce
// na primeira subida com --tailscale) ou `{ ilegivel: true }` (o painel nao sobe e manda rodar o --novo-codigo; nunca
// gera outro calado). Nunca lanca.
function caminhoDoCodigo(env) { return path.join(pasta(env), 'codigo.json'); }

function lerCodigo(env) {
  const d = lerArquivo(caminhoDoCodigo(env));
  if (d === undefined) return { ausente: true };
  if (!d || typeof d !== 'object' || typeof d.codigo !== 'string' || !HEX64.test(d.codigo)) return { ilegivel: true };
  return { codigo: d.codigo };
}

function gravarCodigo(codigo, env) {
  if (typeof codigo !== 'string' || !HEX64.test(codigo)) throw new Error('codigo do painel fora da forma');
  return gravarSeguro(caminhoDoCodigo(env), { codigo });
}

// Fase 5 (R5): a ligacao desta maquina a um painel central, gravada pelo --ligar-a: a origem https do painel central
// e o codigo dele. Ilegivel ou fora da forma conta como sem ligacao (null).
function caminhoDoRemoto(env) { return path.join(pasta(env), 'remoto.json'); }

const ORIGEM_TS = /^https:\/\/[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*\.ts\.net$/;

// A origem de um painel central: `https://<nome>.ts.net`, em minusculas, sem porta nem caminho.
function origemValida(base) { return typeof base === 'string' && base.length <= 300 && ORIGEM_TS.test(base); }

function remotoValido(d) {
  return d !== null && typeof d === 'object' && origemValida(d.base) && typeof d.codigo === 'string' &&
    HEX64.test(d.codigo);
}

function lerRemoto(env) {
  const d = lerArquivo(caminhoDoRemoto(env));
  if (!remotoValido(d)) return null;
  return { base: d.base, codigo: d.codigo };
}

function gravarRemoto(dados, env) {
  if (!remotoValido(dados)) throw new Error('ligacao do painel fora da forma');
  return gravarSeguro(caminhoDoRemoto(env), { base: dados.base, codigo: dados.codigo });
}

function apagarRemoto(env) { return apagarArquivo(caminhoDoRemoto(env)); }

// Fase 5 (R9): o registro da publicacao na 443 (a porta de 127.0.0.1 e o pid do painel que publicou), para a subida
// seguinte tirar a publicacao que um painel morto deixou. Ilegivel conta como ausente (null).
function caminhoDaPublicacao(env) { return path.join(pasta(env), 'publicacao.json'); }

function publicacaoValida(d) {
  return d !== null && typeof d === 'object' && Number.isInteger(d.porta) && d.porta >= 1 && d.porta <= 65535 &&
    Number.isInteger(d.pid) && d.pid > 0;
}

function lerPublicacao(env) {
  const d = lerArquivo(caminhoDaPublicacao(env));
  if (!publicacaoValida(d)) return null;
  return { porta: d.porta, pid: d.pid };
}

function gravarPublicacao(dados, env) {
  if (!publicacaoValida(dados)) throw new Error('registro da publicacao fora da forma');
  return gravarSeguro(caminhoDaPublicacao(env), { porta: dados.porta, pid: dados.pid });
}

// So apaga o registro do proprio painel (o pid dado), como o apagar da ponte.
function apagarPublicacao(pid, env) {
  const d = lerArquivo(caminhoDaPublicacao(env));
  if (!d || d.pid !== pid) return false;
  return apagarArquivo(caminhoDaPublicacao(env));
}

// Compara o token em tempo constante: o resumo de cada lado tem sempre 32 bytes.
function mesmoToken(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const x = crypto.createHash('sha256').update(a).digest();
  const y = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(x, y);
}

// A prova de que o painel da porta tem o token: o HMAC do numero que o gancho sorteou. A ponte velha de um painel que
// caiu pode apontar para uma porta que outro processo ocupou, e esse processo nao sabe calcular a prova.
function prova(token, numero) { return crypto.createHmac('sha256', token).update(numero).digest('hex'); }

module.exports = {
  pasta, caminho, novoToken, pidVivo, valida, gravarSeguro, gravar, ler, apagar, mesmoToken, prova,
  caminhoDoCodigo, lerCodigo, gravarCodigo, caminhoDoRemoto, origemValida, lerRemoto, gravarRemoto, apagarRemoto,
  caminhoDaPublicacao, lerPublicacao, gravarPublicacao, apagarPublicacao
};
