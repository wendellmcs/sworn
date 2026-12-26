'use strict';
// D1024 (etapa 6): os ganchos do sworn nos outros harnesses se gravam sozinhos. Chamada pela abertura (abertura.js), num
// projeto configurado: o harness que esta na maquina e de que o projeto guarda rastro ganha os ganchos; os que apontam
// para uma versao anterior do sworn, ou para uma copia que sumiu, sao regravados. Quem calcula os arquivos e o
// instalar.js (modo calcular); quem grava e o automatico.agir, com a linha do que fez, o desfazer e a chave "harness".
// Nada sai do projeto: a copia do plugin e a pasta pessoal ficam como estao, e o que so a pessoa faz (aprovar no /hooks
// do Codex) vai na linha como passo. O texto do instalado.json nunca entra na linha: um clone o traz.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const automatico = require('./automatico.js');
const { HARNESSES } = require('./harness.js');
const versao = require('./versao-carregada.js');
const { caminhoParaShell } = require('./texto.js');

// O que, no projeto, diz que ele ja usa o harness. Sem rastro, nada se grava: quem tem o Codex na maquina nao ganha
// AGENTS.md e uma pasta .codex em todo repositorio que abrir. O AGENTS.md nao e rastro de ninguem: varias ferramentas o
// leem, e o instalar do OpenCode o cria. O Codex, que quase nunca deixa pasta no projeto, tem um
// segundo rastro, fora daqui: a lista de projetos confiados dele (confiadoNoCodex).
const RASTRO = { codex: ['.codex'],
  opencode: ['.opencode', 'opencode.json', 'opencode.jsonc'] };
// A pasta pessoal do harness, a partir da pasta da pessoa: o app do Codex, por exemplo, nao poe o programa no PATH.
// A do Codex muda com o CODEX_HOME (pastaDoCodex).
const PESSOAL = { opencode: ['.config/opencode'] };

/** #61 (D1030): a pasta pessoal do Codex. O CODEX_HOME vale quando e caminho inteiro de um disco desta maquina (o
 *  relativo cairia no projeto, e o de rede nao se sonda); senao, ~/.codex. O lib/esforco.js le a mesma variavel.
 *  No Windows a barra normal vale como a invertida (D:/codex e D:\codex). */
function pastaDoCodex(env, casa) {
  const bruto = env && typeof env.CODEX_HOME === 'string' ? env.CODEX_HOME : '';
  const c = process.platform === 'win32' ? bruto.replace(/\//g, '\\') : bruto;
  return c && path.isAbsolute(c) && local(c) ? c : path.join(casa, '.codex');
}

/** As pastas do PATH. No Windows as aspas guardam o ponto e virgula de dentro da pasta, e o sistema as tira, onde
 *  estiverem na entrada, antes de procurar (#61, D1030). */
function entradasDoPath(texto, windows) {
  if (!windows) return texto.split(path.delimiter);
  return (texto.match(/(?:"[^"]*"|[^;"])+/g) || []).map(function (e) { return e.replace(/"/g, ''); });
}

/** O harness esta nesta maquina? So olha o disco, sem rodar nada; a pasta relativa do PATH nao conta (o projeto a planta). */
function naMaquina(h, env, casa) {
  const pessoais = (PESSOAL[h] || []).map(function (p) { return path.join(casa, p); });
  if (h === 'codex') pessoais.push(pastaDoCodex(env, casa));
  if (pessoais.some(function (p) { return fs.existsSync(p); })) return true;
  const windows = process.platform === 'win32';
  const fins = windows ? ['.exe', '.cmd', '.bat', '.ps1', ''] : [''];
  return entradasDoPath(String(env.PATH || env.Path || ''), windows).some(function (dir) {
    return path.isAbsolute(dir) && fins.some(function (f) { return fs.existsSync(path.join(dir, h + f)); });
  });
}

/** A forma de comparar duas pastas de projeto: sem a barra do fim e, no Windows, sem o prefixo de caminho longo, com
 *  a barra normal e sem caixa (o Codex grava a letra da unidade como a recebeu). #61 (D1030): a pasta de rede no
 *  prefixo longo (\\?\UNC\servidor\pasta) e a mesma \\servidor\pasta. */
function comparavel(p) {
  const t = String(p).replace(/[\\/]+$/, '');
  if (process.platform !== 'win32') return t;
  return t.replace(/^\\\\\?\\UNC\\/i, '\\\\').replace(/^\\\\\?\\/, '').replace(/\\/g, '/').toLowerCase();
}

/** A pessoa ja abriu o Codex neste projeto e confiou nele: a tabela [projects.'<pasta>'] do config.toml pessoal, com
 *  trust_level = "trusted". So leitura, e so a comparacao de texto: a pasta escrita la nunca e aberta.
 *  limite: a pasta de cima confiada, ou escrita por outro caminho (link, nome curto), nao vale; fica o instalar.js.
 *  #61 (D1030): a lista e a da pasta pessoal que o Codex usa (pastaDoCodex), nao sempre a de ~/.codex. */
function confiadoNoCodex(raiz, casa, env) {
  try {
    let nesta = false;
    for (const l of fs.readFileSync(path.join(pastaDoCodex(env, casa), 'config.toml'), 'utf8').split(/\r?\n/)) {
      if (/^\s*\[/.test(l)) {
        const m = /^\s*\[projects\.(?:'([^']*)'|("(?:[^"\\]|\\.)*"))\]\s*(?:#.*)?$/.exec(l);
        nesta = !!m && comparavel(m[2] ? JSON.parse(m[2]) : m[1]) === comparavel(raiz);
      } else if (nesta && /^\s*trust_level\s*=\s*"trusted"\s*(?:#.*)?$/.test(l)) return true;
    }
  } catch (e) {
    // fail-closed: sem ler a lista, o projeto nao vale como aberto no Codex e nada se grava
  }
  return false;
}

/** O rastro do harness neste projeto, em frase fixa para a linha (nunca texto do projeto), ou null. */
function rastroDe(h, o) {
  const r = RASTRO[h].find(function (x) { return fs.existsSync(path.join(o.raiz, x)); });
  if (r) return 'o projeto tem ' + r;
  return h === 'codex' && confiadoNoCodex(o.raiz, o.casa, o.env) ? 'este projeto esta na lista de projetos confiados dele' : null;
}

/** O caminho e de um disco desta maquina? O de rede (\\servidor\pasta) nao se sonda: o instalado.json de um clone o traria. */
function local(p) { return process.platform === 'win32' ? /^[a-z]:\\/i.test(p) : p.startsWith('/'); }

/** Por que regravar: 'anterior' (pasta irma de versao menor), 'sumiu' (a copia nao existe mais) ou null. A versao nunca
 *  volta, e a copia de outra pasta que existe (a de desenvolvimento) fica. */
function motivoDeRegravar(instalado, plugin) {
  const velha = path.resolve(String(instalado.raiz));
  const nova = path.resolve(plugin);
  if (velha === nova) return null;
  const irma = path.dirname(velha) === path.dirname(nova);
  if ((irma || local(velha)) && !fs.existsSync(path.join(velha, 'scripts', 'ponte.js'))) return 'sumiu';
  const a = versao.numeros(path.basename(velha));
  const b = versao.numeros(path.basename(nova));
  return irma && a && b && versao.maisNova(b, a) ? 'anterior' : null;
}

/** O passo do instalar.js sem acento (texto de gancho). As raizes ficam como sao: caminho sem o acento nao abre. */
function semAcento(texto, raizes) {
  const formas = [];
  raizes.forEach(function (r) { formas.push(r, r.replace(/\\/g, '/')); });
  formas.sort(function (x, y) { return y.length - x.length; });
  let t = texto;
  formas.forEach(function (f, i) { t = t.split(f).join('<<' + i + '>>'); });
  t = t.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  formas.forEach(function (f, i) { t = t.split('<<' + i + '>>').join(f); });
  return t;
}

// Para onde apontavam os ganchos que se regravam.
const PARA = { anterior: 'a versao anterior do sworn', sumiu: 'uma copia do sworn que nao existe mais' };

/**
 * O que a linha diz que foi feito. `rastro` e a frase fixa do rastroDe. `retirados` (D1038): os caminhos, a partir do
 * projeto, dos arquivos de agente que a acao apaga; apagar nunca vai calado, e `n` conta so o que foi gravado.
 */
function fez(motivo, nome, n, onde, rastro, retirados) {
  const tambem = retirados.length ? '; tambem retirei ' + retirados.join(', ') + ', de agente que o sworn nao traz mais' : '';
  if (motivo !== 'novo') return 'regravei os ganchos do sworn no ' + nome + ' deste projeto: apontavam para ' + PARA[motivo] + tambem;
  return 'liguei os portoes do sworn no ' + nome + ' deste projeto (' + n + ' arquivos em ' + onde + '), porque o ' +
    nome + ' esta nesta maquina e ' + rastro + tambem;
}

/** Um harness: a linha do que foi feito (ou do que impediu), ou null. */
function ligarUm(h, o) {
  const raizes = [o.plugin, o.casa, o.raiz];
  let instalado = null;
  try {
    instalado = JSON.parse(fs.readFileSync(path.join(o.raiz, '.claude', 'sworn', 'ligado', h, 'instalado.json'), 'utf8'));
  } catch (e) { /* sem instalar, ou ilegivel: vale como sem */ }
  const ja = !!instalado && typeof instalado === 'object' && typeof instalado.raiz === 'string';
  const motivo = ja ? motivoDeRegravar(instalado, o.plugin) : 'novo';
  if (!motivo) return null;
  const rastro = ja ? null : rastroDe(h, o);
  if (!ja && !rastro) return null;
  // a versao anterior e pasta irma da que roda: foi gravada nesta maquina. A copia que nao existe pode ser so a de outra
  // pessoa, vinda no clone: sem o harness aqui, nada se regrava
  if (motivo !== 'anterior' && !naMaquina(h, o.env, o.casa)) return null;
  // o que a pessoa desfez nao volta; a regravacao e outro assunto: quem instalou a mao depois de desfazer segue em dia
  const assunto = ja ? 'regravar ' + h : h;
  if (automatico.foiDesfeita(o.raiz, 'harness', assunto)) return null;
  // so aqui, com algo a gravar: a abertura comum nao paga a carga do instalador
  const instalar = require('../instalar.js');
  const nome = instalar.NOMES[h];
  const opcoes = { projeto: o.raiz, home: o.casa, raiz: o.plugin, ganchos: o.ganchos };
  const calc = instalar.instalar(h, Object.assign({ calcular: true }, opcoes));
  const umaVez = function (texto) {
    return automatico.tentar(o.sessao, 'harness-aviso-' + h, 1) ? texto + ' Desligar: "harness": false no objeto ' +
      '"automatico" de .claude/sworn/projeto.json.' : null;
  };
  if (calc.parou) {
    return umaVez('sworn: ' + (ja ? 'nao regravei os ganchos do sworn no ' + nome + ' deste projeto, que seguem apontando para ' +
      PARA[motivo] : 'nao liguei os portoes do sworn no ' + nome + ' deste projeto') + ': ' +
      semAcento(calc.passos.join('; '), raizes) + '.');
  }
  const arquivos = calc.calculados.map(function (a) {
    return { rel: path.relative(o.raiz, a.arq).replace(/\\/g, '/'), novo: a.novo };
  });
  const retirados = arquivos.filter(function (a) { return a.novo === null; }).map(function (a) { return a.rel; });
  const onde = Array.from(new Set(arquivos.map(function (a) { return a.rel.split('/')[0]; }))).join(', ');
  const r = automatico.agir({ raiz: o.raiz, projeto: o.projeto, sessao: o.sessao, peca: 'harness', assunto: assunto,
    teto: HARNESSES.length, arquivos: arquivos, fez: fez(motivo, nome, arquivos.length - retirados.length, onde, rastro, retirados) });
  if (!r.linha) return null;
  let passos = calc.passos;
  try {
    passos = passos.concat(instalar.conferir(h, opcoes).passos);
  } catch (e) {
    // fail-open: o que foi gravado ja esta na linha, com o desfazer; a conferencia fica para a pessoa
    passos = passos.concat('rode ' + instalar.comandoDoInstalar(o.plugin, '--conferir ' + h));
  }
  const falta = Array.from(new Set(passos));
  return r.linha + (falta.length ? ' Falta voce: ' + semAcento(falta.join('; '), raizes) + '.' : '');
}

/**
 * As linhas do que a abertura fez nos outros harnesses ([] quando nada). `o`: { raiz, projeto, sessao } e, para o teste,
 * env, casa (a pasta pessoal), plugin (a raiz do sworn que roda) e ganchos. No CI, pela ponte (quem abriu ja e outro
 * harness), com a chave "harness" desligada ou sem o projeto.json lido, nada. A falha de um harness vira uma linha, uma vez por sessao, e os outros seguem.
 */
function ligar(o) {
  const env = o.env || process.env;
  if ((env.CI && env.CI !== 'false') || env.SWORN_PONTE || !automatico.ligada(o.projeto, 'harness')) return [];
  const c = Object.assign({}, o, { env: env, casa: o.casa || os.homedir(), plugin: o.plugin || path.join(__dirname, '..', '..') });
  const linhas = [];
  for (const h of HARNESSES) {
    try {
      const linha = ligarUm(h, c);
      if (linha) linhas.push(linha);
    } catch (e) {
      // fail-open: a abertura segue, e a pessoa liga pelo instalar.js. So o codigo do erro entra na linha: a mensagem
      // pode trazer um trecho de arquivo do projeto (o JSON.parse cita o que leu).
      const cod = e && typeof e.code === 'string' && /^[A-Z0-9_]{1,40}$/.test(e.code) ? e.code : 'erro';
      if (automatico.tentar(o.sessao, 'harness-aviso-' + h, 1)) {
        linhas.push('sworn: os ganchos do sworn no ' + h + ' nao foram gravados sozinhos (' + cod + '). Rode a mao: node ' +
          caminhoParaShell(path.join(c.plugin, 'scripts', 'instalar.js'), ((o.projeto && o.projeto.plataforma) || {}).shell) +
          ' ' + h + '.');
      }
    }
  }
  return linhas;
}

module.exports = { ligar, RASTRO, naMaquina, comparavel, confiadoNoCodex, pastaDoCodex };
