#!/usr/bin/env node
'use strict';
// Painel de sessoes, fase 3: o gancho que leva cada evento da sessao do Claude Code ao painel ao vivo desta maquina
// (scripts/painel.js sem --prototipo). O hooks/hooks.json o chama no SessionStart, UserPromptSubmit, PreToolUse da
// AskUserQuestion, PermissionRequest, PostToolUse, Stop e SessionEnd; so no Claude Code: a ponte dos outros harnesses
// o tira (SO_NO_CLAUDE_CODE, em scripts/ponte.js).
//
// Sem painel de pe (sem a ponte de scripts/lib/painel-ponte.js, pid morto, porta fechada) e sem a ligacao da fase 5
// (abaixo), sai na hora, sem escrever nada. Antes de mandar a nota, o gancho confere que quem responde na porta e o painel: manda um numero aleatorio, sem
// o token, e so segue se a resposta for a prova do token com ele (GET /ola); a ponte velha de um painel que caiu pode
// apontar para uma porta que outro programa ocupou, e a nota leva a fala da sessao. No PermissionRequest com uma aba
// do painel visivel, o painel segura o pedido: o gancho espera a decisao do dono e a devolve ao Claude Code; sem
// decisao (o prazo, a aba que some, o painel que cai), sai sem nada e o pedido segue no terminal. Sempre sai 0: o
// painel e opcional e nunca atrapalha a sessao.
//
// Fase 5 (D961, R5): sem ponte local viva e com a ligacao gravada pelo `painel.js --ligar-a` (remoto.json), a nota vai
// ao painel central por HTTPS, com o codigo dele no lugar do token; o /ola confere a prova do codigo antes, e a prova
// que falta ou nao confere faz o gancho sair sem mandar o codigo.
const quando = Date.now();
const http = require('http');
const https = require('https');
const os = require('os');
const path = require('path');
const { lerEntrada } = require('./lib/io.js');
const ponte = require('./lib/painel-ponte.js');
const vivo = require('./lib/painel-vivo.js');

const ENDERECO = '127.0.0.1';
const PRAZO_DA_NOTA_MS = 3000;
// O painel segura o pedido por ate 120 s (PRAZO_PADRAO_MS, scripts/lib/painel-rotas.js); o gancho espera um pouco mais
// que ele, e o timeout do hooks.json (130 s) um pouco mais que o gancho.
const PRAZO_DA_DECISAO_MS = 125000;
// A maior resposta que o painel da: a prova, o pedido segurado ou a decisao, cada um com menos de 1 KB.
const TETO_DA_RESPOSTA = 64 * 1024;
// O teto do campo `maquina` que o painel aceita (R6).
const TETO_DO_NOME = 200;

function sair(saida) {
  if (!saida) return process.exit(0);
  return process.stdout.write(JSON.stringify(saida), function () { process.exit(0); });
}

// Um pedido ao painel; `fim` recebe o JSON do 200, ou null em qualquer falha (recusado, cortado, prazo, outro status,
// resposta acima do teto): o painel que nao responde e o mesmo que o painel desligado. `o.semToken`: o pedido nao leva
// o token (o /ola). `o.prazo` vale para o pedido inteiro, do envio ao fim da resposta: o timeout do http.request so
// conta o socket parado, e a resposta que pinga um byte por vez o zeraria para sempre. `dados.base` (fase 5): a origem
// do painel central, e o pedido vai a ela (https, ou http so no teste); sem ela, a 127.0.0.1 na porta da ponte.
function pedir(dados, o, corpo, fim) {
  let feito = false;
  let req = null;
  const relogio = setTimeout(function () {
    if (req) req.destroy();
    acabar(null);
  }, o.prazo);
  function acabar(r) {
    if (feito) return;
    feito = true;
    clearTimeout(relogio);
    fim(r);
  }
  const cabecalhos = { Connection: 'close' };
  if (!o.semToken) cabecalhos['X-Painel-Token'] = dados.token;
  if (corpo !== undefined) {
    cabecalhos['Content-Type'] = 'application/json; charset=utf-8';
    cabecalhos['Content-Length'] = Buffer.byteLength(corpo);
  }
  let alvo = { host: ENDERECO, port: dados.porta };
  let modulo = http;
  if (dados.base) {
    const u = new URL(o.caminho, dados.base);
    alvo = { protocol: u.protocol, hostname: u.hostname, port: u.port || undefined };
    modulo = u.protocol === 'https:' ? https : http;
  }
  req = modulo.request(Object.assign(alvo, { method: o.metodo, path: o.caminho, headers: cabecalhos,
    agent: false, timeout: o.prazo }), function (res) {
    const partes = [];
    let tamanho = 0;
    res.on('data', function (d) {
      tamanho += d.length;
      if (tamanho > TETO_DA_RESPOSTA) {
        req.destroy();
        return acabar(null);
      }
      return partes.push(d);
    });
    res.on('error', function () { acabar(null); });
    res.on('end', function () {
      if (res.statusCode !== 200) return acabar(null);
      try { return acabar(JSON.parse(Buffer.concat(partes).toString('utf8'))); } catch (e) { return acabar(null); }
    });
  });
  req.on('timeout', function () {
    req.destroy();
    acabar(null);
  });
  req.on('error', function () { acabar(null); });
  req.end(corpo);
}

// Para onde vai a nota: a ponte local viva ganha da ligacao; sem ela, a ligacao valida (remoto.json); sem as duas,
// null. O remoto (o que tem `base`) leva o codigo no lugar do token. `pidVivo` troca a pergunta do pid, para o teste.
function destino(env, pidVivo) {
  const local = ponte.ler(env, pidVivo);
  if (local) return { porta: local.porta, token: local.token };
  const remoto = ponte.lerRemoto(env);
  if (remoto) return { base: remoto.base, token: remoto.codigo };
  return null;
}

// Confere quem responde, manda a nota e, no pedido segurado, espera a decisao. `fim` recebe a saida para o Claude Code
// ou null. O /ola vai sem a credencial; ela so sai depois da prova certa (a do token local, ou a do codigo no remoto).
function levar(nota, dados, fim, prazos) {
  const p = Object.assign({ nota: PRAZO_DA_NOTA_MS, decisao: PRAZO_DA_DECISAO_MS }, prazos);
  const numero = ponte.novoToken();
  return pedir(dados, { metodo: 'GET', caminho: '/ola?numero=' + numero, prazo: p.nota, semToken: true },
    undefined, function (ola) {
      const prova = ola && (dados.base ? ola.provaDoCodigo : ola.prova);
      if (!ponte.mesmoToken(prova, ponte.prova(dados.token, numero))) return fim(null);
      return pedir(dados, { metodo: 'POST', caminho: '/gancho', prazo: p.nota }, JSON.stringify(nota),
        function (r) {
          if (!r || r.segurar !== true || typeof r.pedido !== 'string') return fim(null);
          return pedir(dados, { metodo: 'GET', caminho: '/decisao?pedido=' + encodeURIComponent(r.pedido),
            prazo: p.decisao }, undefined, function (d) {
            fim(d ? vivo.saidaDaDecisao(d.decisao) : null);
          });
        });
    });
}

// A nota leva o nome desta maquina (R6): o painel central cria a maquina por ele; o local o ignora.
function nomeDestaMaquina() { return String(os.hostname() || '').slice(0, TETO_DO_NOME); }

module.exports = { pedir, destino, levar, nomeDestaMaquina };

if (require.main === module) {
  // O erro que ninguem previu fica numa linha do stderr, e a sessao segue como se o painel nao existisse.
  process.on('uncaughtException', function (e) {
    let causa = 'erro sem texto';
    try { causa = (e && e.message) || String(e); } catch (x) { /* fica o texto de reserva */ }
    const painel = path.join(__dirname, 'painel.js');
    process.stderr.write('sworn: o gancho do painel falhou e a sessao seguiu sem ele (detalhe tecnico: ' + causa +
      '). Se repetir: com o painel nesta maquina, feche-o (Ctrl+C) e abra de novo com node "' + painel +
      '"; ligada a um painel central, rode de novo node "' + painel + '" --ligar-a <endereco do central>\n');
    process.exit(0);
  });
  lerEntrada(function (entrada) {
    // A sessao que o painel abriu (fase 4) ja manda os eventos pelo SDK: o painel poe o id dela nesta variavel, e o
    // gancho dela sai calado. So o id igual cala: um Claude Code aberto de dentro dela herda a variavel e segue avisando.
    const marca = process.env.SWORN_PAINEL_SESSAO;
    if (marca && entrada.session_id === marca) return sair(null);
    const nota = vivo.enxugar(entrada);
    if (!nota) return sair(null);
    const dados = destino();
    if (!dados) return sair(null);
    nota.quando = quando;
    nota.maquina = nomeDestaMaquina();
    return levar(nota, dados, sair);
  });
}
