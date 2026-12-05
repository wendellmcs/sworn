'use strict';
// Painel de sessoes, fase 5 (D961): o painel publicado so na rede Tailscale do dono, pelo `tailscale serve`. O painel
// segue escutando em 127.0.0.1; o Tailscale e um programa da maquina, chamado pela linha de comando (D827: nada no
// package.json). Cada funcao recebe o `executar` (o teste passa um de mentira) e devolve `{ ok: true, ... }` ou
// `{ causa, passo }`, com o texto que o terminal imprime como "causa: passo".
const { spawnSync } = require('child_process');
require('./busca-do-programa.js').protegerBusca(); // #25 (D964): o Windows nao procura o programa na pasta atual
const fs = require('fs');

const PRAZO = 15000;

const CAUSAS = {
  ausente: { causa: 'o Tailscale nao esta instalado nesta maquina', passo: 'instale em tailscale.com/download e entre na conta' },
  desligado: { causa: 'o Tailscale esta desligado', passo: 'rode `tailscale up` e entre na conta' },
  aprovacao: { causa: 'esta maquina espera aprovacao', passo: 'aprove-a no painel de administracao do Tailscale (Machines)' },
  semNome: { causa: 'esta maquina nao tem nome na rede Tailscale', passo: 'confira o MagicDNS no painel de administracao do Tailscale' },
  semHttps: { causa: 'a rede Tailscale esta sem HTTPS', passo: 'ligue os certificados HTTPS no painel de administracao do Tailscale (DNS, HTTPS Certificates)' },
  prazo: { causa: 'o Tailscale nao respondeu em 15 s', passo: 'confira se ele esta de pe (`tailscale status`) e se o HTTPS esta ligado no painel de administracao do Tailscale' }
};

function falha(nome) { return { causa: CAUSAS[nome].causa, passo: CAUSAS[nome].passo }; }

// O app do Tailscale para macOS nao poe o `tailscale` no PATH: a linha de comando e o proprio binario do app (achado
// da prova ao vivo, D963).
const APP_MAC = '/Applications/Tailscale.app/Contents/MacOS/Tailscale';

function rodar(programa, args) {
  return spawnSync(programa, args, { encoding: 'utf8', timeout: PRAZO, windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
}

// O executar de verdade: o programa `tailscale` do PATH, sem shell, com prazo; no macOS sem ele no PATH, o binario do
// app, se existir. `erro` diz por que nao rodou: 'ausente' (nao instalado), 'prazo' (passou dos 15 s; o spawnSync mata
// o processo) ou 'falha' (outro motivo, cujo codigo abre o `erroTexto`). O teto de 16 MiB cabe o `status --json` de uma
// rede grande (o padrao do Node e 1 MiB). `opcoes` (`plataforma`, `existe`, `app`, `rodar`) existe para o teste.
function executar(args, opcoes) {
  const o = opcoes || {};
  const app = o.app || APP_MAC;
  const roda = o.rodar || rodar;
  let r = roda('tailscale', args);
  if (r.error && r.error.code === 'ENOENT' && (o.plataforma || process.platform) === 'darwin' && (o.existe || fs.existsSync)(app)) {
    r = roda(app, args);
  }
  let erro = null;
  if (r.error) erro = r.error.code === 'ENOENT' ? 'ausente' : r.error.code === 'ETIMEDOUT' ? 'prazo' : 'falha';
  const antes = erro === 'falha' ? String(r.error.code || r.error.message) + '\n' : '';
  return { erro, codigo: r.status, saida: r.stdout || '', erroTexto: antes + (r.stderr || '') };
}

function jsonDoTexto(texto) {
  try {
    return JSON.parse(texto);
  } catch (e) {
    return null;
  }
}

// A primeira linha nao vazia do que o Tailscale disse, sem caractere de controle e com teto: entra na mensagem.
function primeiraLinha(r) {
  // a sequencia de cor do terminal (ESC [ ... letra) sai inteira, nao so o ESC: senao sobra um "[0m" na mensagem
  const texto = (String(r.erroTexto || '') + '\n' + String(r.saida || '')).replace(/\u001b\[[0-9;?]*[ -\/]*[@-~]/g, '');
  const linha = texto.split(/\r?\n/).map(function (l) { return l.trim(); }).find(function (l) { return l !== ''; });
  if (!linha) return 'sem mensagem';
  return linha.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').slice(0, 200);
}

// Uma falha que nao e causa conhecida: a linha que o Tailscale disse, e o comando para ver o estado dele.
function falhaCrua(r) {
  return {
    causa: 'o Tailscale falhou (' + primeiraLinha(r) + ')',
    passo: 'confira o estado com `tailscale status`; se estiver desligado, rode `tailscale up`'
  };
}

const NOME = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

// O nome desta maquina na rede (`Self.DNSName`, sem o ponto final, minusculo) e se o HTTPS da rede vale para ele.
// `https`: true quando o `CertDomains` traz o nome; null quando o campo nao existe nesta versao (nao sei: o `serve`
// decide, com o prazo).
function nomeNaRede(exec) {
  const r = (exec || executar)(['status', '--json']);
  if (r.erro === 'ausente') return falha('ausente');
  if (r.erro === 'prazo') return falha('prazo');
  if (r.erro || r.codigo !== 0) return falhaCrua(r);
  const j = jsonDoTexto(r.saida);
  if (!j || typeof j !== 'object') return falhaCrua(r);
  if (j.BackendState === 'NeedsMachineAuth') return falha('aprovacao');
  if (j.BackendState !== 'Running') return falha('desligado');
  const cru = j.Self && typeof j.Self.DNSName === 'string' ? j.Self.DNSName : '';
  const nome = cru.replace(/\.$/, '').toLowerCase();
  if (!NOME.test(nome) || nome.length > 253) return falha('semNome');
  if (!Array.isArray(j.CertDomains)) return { ok: true, nome, https: null };
  const comHttps = j.CertDomains.some(function (d) { return typeof d === 'string' && d.toLowerCase() === nome; });
  if (!comHttps) return falha('semHttps');
  return { ok: true, nome, https: true };
}

const NAO_ENTENDI = 'a resposta do tailscale serve status nao foi entendida';

// O que a porta 443 do `serve` publica. `livre: true`; ou `livre: false` com `portaLocal` (a porta de 127.0.0.1 quando a
// 443 so repassa a raiz a ela, como este painel publica; null em qualquer outra forma) e `oQue` (o que esta la, para a
// mensagem). A saida que nao e JSON ou tem forma desconhecida conta como ocupada: nunca publica por cima (R9).
function estadoDaPorta(exec) {
  const r = (exec || executar)(['serve', 'status', '--json']);
  if (r.erro === 'ausente') return falha('ausente');
  if (r.erro === 'prazo') return falha('prazo');
  if (r.erro || r.codigo !== 0) return falhaCrua(r);
  if (r.saida.trim() === '') return { ok: true, livre: true };
  const j = jsonDoTexto(r.saida);
  if (!j || typeof j !== 'object' || Array.isArray(j)) return { ok: true, livre: false, portaLocal: null, oQue: NAO_ENTENDI };
  const tcp = j.TCP === undefined ? {} : j.TCP;
  const web = j.Web === undefined ? {} : j.Web;
  if (!tcp || typeof tcp !== 'object' || !web || typeof web !== 'object') {
    return { ok: true, livre: false, portaLocal: null, oQue: NAO_ENTENDI };
  }
  const chavesWeb = Object.keys(web).filter(function (k) { return /:443$/.test(k); });
  const funil = j.AllowFunnel && typeof j.AllowFunnel === 'object' &&
    Object.keys(j.AllowFunnel).some(function (k) { return /:443$/.test(k) && j.AllowFunnel[k]; });
  if (tcp['443'] === undefined && chavesWeb.length === 0 && !funil) return { ok: true, livre: true };
  const oQue = descrever(tcp['443'], web, chavesWeb, funil);
  let portaLocal = null;
  const so = chavesWeb.length === 1 && web[chavesWeb[0]] && web[chavesWeb[0]].Handlers;
  if (!funil && so && typeof so === 'object' && Object.keys(so).length === 1 && so['/'] &&
      typeof so['/'].Proxy === 'string') {
    const m = /^http:\/\/127\.0\.0\.1:(\d{1,5})\/?$/.exec(so['/'].Proxy);
    if (m && Number(m[1]) >= 1 && Number(m[1]) <= 65535) portaLocal = Number(m[1]);
  }
  return { ok: true, livre: false, portaLocal, oQue };
}

// O que a 443 publica, em palavras, para a mensagem: cada caminho e o destino dele, o TCP repassado e o Funnel.
function descrever(tcp443, web, chavesWeb, funil) {
  const partes = [];
  for (const k of chavesWeb) {
    const h = web[k] && web[k].Handlers;
    if (!h || typeof h !== 'object') continue;
    for (const c of Object.keys(h)) {
      const d = h[c] && typeof h[c] === 'object' ? h[c] : {};
      const para = typeof d.Proxy === 'string' ? d.Proxy : typeof d.Path === 'string' ? d.Path : 'outro conteudo';
      partes.push(c + ' -> ' + para);
    }
  }
  if (tcp443 && typeof tcp443 === 'object' && typeof tcp443.TCPForward === 'string') partes.push('TCP para ' + tcp443.TCPForward);
  if (funil) partes.push('aberta na internet pelo Funnel');
  if (partes.length === 0) partes.push('HTTPS ligado, sem destino');
  return partes.join('; ').replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').slice(0, 200);
}

// R9: a 443 so e usada livre ou com a publicacao deixada por este painel (o registro de publicacao.json com o pid morto
// e a mesma porta). Devolve 'livre', 'velha' (tirar antes de publicar) ou a recusa.
function podeUsar(estado, registro, vivo) {
  if (estado.livre) return { ok: true, caso: 'livre' };
  if (registro && Number.isInteger(registro.porta) && Number.isInteger(registro.pid) &&
      estado.portaLocal === registro.porta && !vivo(registro.pid)) {
    return { ok: true, caso: 'velha' };
  }
  if (estado.oQue === NAO_ENTENDI) {
    return {
      causa: 'nao entendi o que a porta 443 do Tailscale publica nesta maquina (' + NAO_ENTENDI + ')',
      passo: 'veja com `tailscale serve status`; se nada ali for usado, tire com `tailscale serve --https=443 off`'
    };
  }
  return {
    causa: 'a porta 443 do Tailscale ja publica outra coisa nesta maquina (' + estado.oQue + ')',
    passo: 'tire com `tailscale serve --https=443 off` se nao for usada'
  };
}

function despublicar(exec) {
  const r = (exec || executar)(['serve', '--https=443', 'off']);
  if (r.erro === 'ausente') return falha('ausente');
  if (r.erro === 'prazo') return falha('prazo');
  if (r.erro || r.codigo !== 0) {
    return { causa: 'o Tailscale nao tirou a publicacao (' + primeiraLinha(r) + ')', passo: 'tire com `tailscale serve --https=443 off`' };
  }
  return { ok: true };
}

// Publica a porta de 127.0.0.1 na 443 da rede. No prazo estourado (o `serve` sem HTTPS mostra um link e espera), le a
// 443 de novo e tira a publicacao se ela ja aponta para esta porta; quando nao da para ler a 443 ou tirar dela, a
// mensagem diz que a publicacao pode ter ficado.
function publicar(porta, exec) {
  if (!Number.isInteger(porta) || porta < 1 || porta > 65535) {
    return { causa: 'a porta local ' + String(porta).slice(0, 20) + ' nao e um numero de 1 a 65535', passo: 'e erro do painel: avise quem mantem o sworn' };
  }
  const ex = exec || executar;
  const r = ex(['serve', '--bg', '--https=443', 'http://127.0.0.1:' + porta]);
  if (r.erro === 'ausente') return falha('ausente');
  if (r.erro === 'prazo') {
    const e = estadoDaPorta(ex);
    const nossa = e.ok && !e.livre && e.portaLocal === porta;
    if ((e.ok && !nossa) || (nossa && despublicar(ex).ok)) return falha('prazo');
    return {
      causa: CAUSAS.prazo.causa + ', e a publicacao na porta 443 pode ter ficado',
      passo: 'tire com `tailscale serve --https=443 off`; depois ' + CAUSAS.prazo.passo
    };
  }
  if (r.erro || r.codigo !== 0) {
    return {
      causa: 'o Tailscale recusou a publicacao (' + primeiraLinha(r) + ')',
      passo: 'confira se o HTTPS esta ligado no painel de administracao do Tailscale (DNS, HTTPS Certificates) e rode de novo'
    };
  }
  return { ok: true };
}

function texto(f) { return f.causa + ': ' + f.passo; }

module.exports = { PRAZO, CAUSAS, APP_MAC, executar, nomeNaRede, estadoDaPorta, podeUsar, publicar, despublicar, texto };
