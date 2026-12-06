#!/usr/bin/env node
'use strict';
// Painel de sessoes (pedido 15, D927): o servidor do painel.
//
//   node scripts/painel.js [--porta N]               fase 3: ao vivo, as sessoes do Claude Code desta maquina
//   node scripts/painel.js --tailscale [--porta N]   fase 5: o mesmo, publicado tambem na rede Tailscale do dono
//   node scripts/painel.js --novo-codigo             fase 5: troca o codigo que as outras maquinas usam
//   node scripts/painel.js --ligar-a <endereco>      fase 5: manda as sessoes desta maquina ao painel central
//   node scripts/painel.js --desligar                fase 5: apaga essa ligacao
//   node scripts/painel.js --prototipo [--porta N]   fase 2: o prototipo navegavel, com dados simulados
//
// Escuta so em 127.0.0.1; com --tailscale (fase 5, D961), o `tailscale serve` publica essa porta na 443 da rede
// Tailscale (scripts/lib/painel-tailscale.js), e o painel aceita tambem o nome da maquina na rede. Serve so a pasta painel/prototipo, sem nada
// com `..`. No prototipo, manda os eventos de painel/prototipo/simulado.json por SSE (`/eventos`), um a cada
// RITMO_PADRAO ms, na ordem do arquivo. Ao vivo, as rotas de scripts/lib/painel-rotas.js recebem as notas do gancho
// das sessoes e a ponte (scripts/lib/painel-ponte.js) diz ao gancho a porta e o token. So Node puro, sem dependencia.
const http = require('http');
const fs = require('fs');
const net = require('net');
const path = require('path');
// So o ondeQuebrou: a linha e a coluna do JSON quebrado, no mesmo texto que o roteiro da captura usa.
const { ondeQuebrou } = require('./lib/roteiro.js');
const ponte = require('./lib/painel-ponte.js');
const { criarVivo } = require('./lib/painel-rotas.js');
const { acharSdk, carregarSdk, COMO_INSTALAR } = require('./lib/painel-sdk.js');
const tailscale = require('./lib/painel-tailscale.js');
const gancho = require('./painel-gancho.js');

const ENDERECO = '127.0.0.1';
const PASTA_PROTOTIPO = path.join(__dirname, '..', 'painel', 'prototipo');
const RITMO_PADRAO = 4000;
const RECONEXAO_MS = 3000;
const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};
// O tipo do evento vai cru na linha `event:` do SSE: uma quebra de linha nele inventaria outro campo.
const TIPO_EVENTO = /^[a-z]+$/;
// O caminho pedido, ja decodificado: so letras sem acento, digitos, `.`, `_`, `-` e `/`. Fica de fora a barra
// invertida, o `:` (unidade e fluxo alternativo no Windows), o `%` e o byte nulo.
const CAMINHO_ACEITO = /^\/[A-Za-z0-9._\/-]*$/;
const USO = 'uso: node scripts/painel.js [--prototipo | --tailscale] [--porta N] [--endereco 127.0.0.1]\n' +
  '     node scripts/painel.js --novo-codigo\n' +
  '     node scripts/painel.js --ligar-a https://<nome>.ts.net\n' +
  '     node scripts/painel.js --desligar\n' +
  '  sem --prototipo: o painel ao vivo das sessoes do Claude Code desta maquina; abra o endereco que ele imprime,\n' +
  '    que ja leva a chave de acesso\n' +
  '  --porta N: a porta do painel; 0, o padrao, escolhe uma livre\n' +
  '  --tailscale: publica o painel ao vivo tambem na sua rede Tailscale (o celular e as outras maquinas dela)\n' +
  '  --novo-codigo: troca o codigo desta maquina; as maquinas ligadas precisam do --ligar-a de novo\n' +
  '  --ligar-a: manda as sessoes desta maquina ao painel central de pe com --tailscale; pede o codigo dele\n' +
  '  --desligar: apaga a ligacao do --ligar-a\n' +
  '  --prototipo: o prototipo do painel, com dados simulados\n' +
  '  --endereco so aceita 127.0.0.1: para abrir o painel de outra maquina, use o --tailscale\n';
// Quanto o painel que sobe espera a porta do outro painel responder, antes de contar a ponte como velha.
const ESPERA_DO_OUTRO_MS = 1500;

// A regra mora aqui, e o lerSimulado e o criarServidor passam por ela: quem chama o servidor direto, sem o
// arquivo, tambem nao consegue por uma quebra de linha na linha `event:`.
function conferirEventos(eventos, origem) {
  if (!Array.isArray(eventos)) throw new Error(origem + ': "eventos" precisa ser uma lista');
  eventos.forEach(function (e, i) {
    if (!e || typeof e.tipo !== 'string' || !TIPO_EVENTO.test(e.tipo)) {
      throw new Error(origem + ': o evento ' + (i + 1) + ' tem o tipo ' + JSON.stringify(e && e.tipo) +
        ', e o tipo so aceita letras minusculas sem acento');
    }
  });
}

function lerSimulado(arquivo) {
  let texto;
  try { texto = fs.readFileSync(arquivo, 'utf8'); } catch (e) {
    throw new Error(arquivo + ': nao consegui ler o arquivo (' + (e.code || e.message) + ')');
  }
  // O Bloco de Notas do Windows grava a marca de ordem de bytes (BOM) no inicio, e o JSON.parse nao a aceita.
  if (texto.charCodeAt(0) === 0xFEFF) texto = texto.slice(1);
  let dados;
  try { dados = JSON.parse(texto); } catch (e) {
    throw new Error(arquivo + ': o JSON esta quebrado, ' + ondeQuebrou(e.message, texto));
  }
  if (!dados || typeof dados !== 'object' || Array.isArray(dados)) {
    throw new Error(arquivo + ': o arquivo precisa ser um objeto JSON');
  }
  conferirEventos(dados.eventos, arquivo);
  for (const chave of ['projetos', 'maquinas', 'sessoes']) {
    if (!Array.isArray(dados[chave])) throw new Error(arquivo + ': "' + chave + '" precisa ser uma lista');
  }
  return dados;
}

function cabecalhos(extra) {
  return Object.assign({
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
    'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    'Referrer-Policy': 'no-referrer',
  }, extra);
}

function responder(res, status, texto, extra) {
  res.writeHead(status, cabecalhos(Object.assign({ 'Content-Type': 'text/plain; charset=utf-8' }, extra)));
  res.end(texto + '\n');
}

function dentro(arquivo, raiz) {
  return arquivo === raiz || arquivo.startsWith(raiz + path.sep);
}

// Defesa contra DNS rebinding: um site de fora que resolve para 127.0.0.1 chega com o nome dele no Host. Com
// --tailscale, vale tambem o nome da maquina na rede (`nomeNaRede`, minusculo), so sem porta ou na 443 (R3).
function hostAceito(host, porta, nomeNaRede) {
  const h = String(host || '').toLowerCase();
  if (nomeNaRede && (h === nomeNaRede || h === nomeNaRede + ':443')) return true;
  const m = /^(127\.0\.0\.1|localhost)(?::(\d+))?$/.exec(h);
  return Boolean(m) && (m[2] === undefined || Number(m[2]) === porta);
}

function transmitir(req, res, eventos, ritmo) {
  res.writeHead(200, cabecalhos({ 'Content-Type': 'text/event-stream; charset=utf-8', Connection: 'keep-alive' }));
  if (req.method === 'HEAD') return res.end();
  // O navegador manda o id do ultimo evento que recebeu ao reconectar: a lista segue dali, sem repetir.
  const ultimo = /^\d+$/.test(String(req.headers['last-event-id'] || '')) ? Number(req.headers['last-event-id']) : 0;
  let proximo = Math.min(ultimo, eventos.length);
  res.write('retry: ' + RECONEXAO_MS + '\n\n');
  const timer = setInterval(function () {
    if (proximo >= eventos.length) { clearInterval(timer); return; }
    const evento = eventos[proximo];
    proximo += 1;
    res.write('id: ' + proximo + '\nevent: ' + evento.tipo + '\ndata: ' + JSON.stringify(evento) + '\n\n');
  }, ritmo);
  res.on('close', function () { clearInterval(timer); });
}

function criarServidor(opcoes) {
  const pasta = path.resolve(opcoes.pasta);
  const raizReal = fs.realpathSync(pasta);
  const eventos = opcoes.eventos === undefined ? [] : opcoes.eventos;
  conferirEventos(eventos, 'criarServidor');
  if (opcoes.ritmo !== undefined && !(Number.isInteger(opcoes.ritmo) && opcoes.ritmo > 0)) {
    throw new Error('criarServidor: o ritmo precisa ser um inteiro de milissegundos maior que zero');
  }
  const ritmo = opcoes.ritmo === undefined ? RITMO_PADRAO : opcoes.ritmo;
  // Ao vivo (`opcoes.vivo`: token, chave e os prazos), as rotas do gancho e da aba; sem ele, o prototipo.
  const rotas = opcoes.vivo ? criarVivo(Object.assign({}, opcoes.vivo, { cabecalhos })) : null;
  const servidor = http.createServer(function (req, res) {
    const porta = servidor.address().port;
    const endereco = 'http://' + ENDERECO + ':' + porta + '/';
    if (!hostAceito(req.headers.host, porta, opcoes.vivo && opcoes.vivo.nomeNaRede)) {
      req.resume();
      return responder(res, 403, 'host recusado: abra o painel por ' + endereco);
    }
    const i = req.url.indexOf('?');
    let nome;
    try { nome = decodeURIComponent(i === -1 ? req.url : req.url.slice(0, i)); } catch (e) {
      req.resume();
      return responder(res, 400, 'caminho invalido');
    }
    if (!CAMINHO_ACEITO.test(nome) || nome.split('/').indexOf('..') !== -1) {
      req.resume();
      return responder(res, 400, 'caminho invalido');
    }
    if (rotas && rotas.atender(req, res, nome, new URLSearchParams(i === -1 ? '' : req.url.slice(i + 1)), porta)) {
      return undefined;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      req.resume();
      return responder(res, 405, 'metodo nao aceito: ' + (rotas ? 'a pagina do painel' : 'o prototipo') +
        ' so responde a GET e HEAD; abra ' + endereco + ' no navegador', { Allow: 'GET, HEAD' });
    }
    if (!rotas && nome === '/eventos') return transmitir(req, res, eventos, ritmo);
    // O cliente le o retrato em /dados.json nos dois modos: no prototipo, e o simulado.
    if (!rotas && nome === '/dados.json') nome = '/simulado.json';
    if (nome === '/') nome = '/index.html';
    const arquivo = path.resolve(pasta, '.' + nome);
    if (!dentro(arquivo, pasta)) return responder(res, 404, 'nao encontrado');
    // O realpath pega o atalho (link simbolico) de dentro da pasta que aponta para fora dela.
    return fs.realpath(arquivo, function (erroReal, real) {
      if (erroReal || !dentro(real, raizReal)) return responder(res, 404, 'nao encontrado');
      return fs.stat(real, function (erro, info) {
        if (erro || !info.isFile()) return responder(res, 404, 'nao encontrado');
        const tipo = TIPOS[path.extname(real).toLowerCase()] || 'application/octet-stream';
        res.writeHead(200, cabecalhos({ 'Content-Type': tipo, 'Content-Length': info.size }));
        if (req.method === 'HEAD') return res.end();
        return fs.createReadStream(real).on('error', function (e) {
          // O 200 ja saiu: so resta cortar a conexao, e o motivo fica no stderr para quem mantem.
          process.stderr.write('painel: erro ao ler ' + nome + ' (' + (e.code || e.message) + ')\n');
          res.destroy();
        }).pipe(res);
      });
    });
  });
  if (rotas) {
    // O close do Node espera as conexoes abertas (os /eventos das abas e os /decisao dos ganchos): as rotas fecham
    // antes, e quem espera recebe a resposta.
    const fecharServidor = servidor.close.bind(servidor);
    servidor.close = function (fim) {
      rotas.fechar();
      return fecharServidor(fim);
    };
  }
  return servidor;
}

function erroDeUso(texto) {
  process.stderr.write('ERRO: ' + texto + '\n' + USO);
  return 2;
}

function principal(args) {
  let prototipo = false;
  let comRede = false;
  let porta = 0;
  if (args.includes('--novo-codigo')) {
    if (args.length !== 1) return erroDeUso('--novo-codigo vai sozinho');
    return trocarCodigo({});
  }
  if (args.includes('--ligar-a')) {
    if (args.length !== 2 || args[0] !== '--ligar-a') {
      return erroDeUso('--ligar-a vai sozinho, com o endereco do painel central: --ligar-a https://<nome>.ts.net');
    }
    ligarA(args[1], {});
    return process.exitCode || 0;
  }
  if (args.includes('--desligar')) {
    if (args.length !== 1) return erroDeUso('--desligar vai sozinho');
    return desligar({});
  }
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === '--prototipo') prototipo = true;
    else if (a === '--tailscale') comRede = true;
    else if (a === '--porta') {
      const v = args[i += 1];
      if (!/^\d{1,5}$/.test(v || '') || Number(v) > 65535) return erroDeUso('--porta precisa ser um numero de 0 a 65535');
      porta = Number(v);
    } else if (a === '--endereco') {
      if (args[i += 1] !== ENDERECO) {
        return erroDeUso('o painel so escuta em 127.0.0.1 por enquanto: tire o --endereco ou passe --endereco 127.0.0.1');
      }
    } else return erroDeUso('opcao desconhecida: ' + a);
  }
  if (prototipo && comRede) return erroDeUso('o --tailscale publica o painel ao vivo, nao o prototipo: tire um dos dois');
  if (!prototipo) {
    // A falha da subida pode vir antes do retorno (o Tailscale conferido na hora): o codigo dela fica.
    subirAoVivo(porta, { tailscale: comRede });
    return process.exitCode || 0;
  }
  let simulado;
  try { simulado = lerSimulado(path.join(PASTA_PROTOTIPO, 'simulado.json')); } catch (e) {
    process.stderr.write('ERRO: ' + e.message + '\n');
    return 1;
  }
  const servidor = criarServidor({ pasta: PASTA_PROTOTIPO, eventos: simulado.eventos });
  servidor.on('error', function (e) {
    process.stderr.write('ERRO: o painel nao subiu: ' + motivoDaFalha(e, porta) + '\n');
    process.exitCode = 1;
  });
  servidor.listen(porta, ENDERECO, function () {
    process.stdout.write('painel: http://' + ENDERECO + ':' + servidor.address().port +
      '/ (prototipo, dados simulados; Ctrl+C para parar)\n');
  });
  return 0;
}

// O outro painel da ponte esta de pe se a porta dele responde. O pid ja foi conferido antes: o ponte.ler devolve null
// para a ponte de pid morto. A ponte de um painel que caiu sem apagar fica velha, e o painel novo grava por cima.
function outroDePe(dados, fim) {
  if (!dados) return fim(false);
  let feito = false;
  const sonda = net.connect({ host: ENDERECO, port: dados.porta });
  const relogio = setTimeout(function () { acabar(false); }, ESPERA_DO_OUTRO_MS);
  function acabar(dePe) {
    if (feito) return;
    feito = true;
    clearTimeout(relogio);
    sonda.destroy();
    fim(dePe);
  }
  sonda.on('connect', function () { acabar(true); });
  sonda.on('error', function () { acabar(false); });
  return undefined;
}

// O que o painel ao vivo usa do processo, trocavel pelo teste: o ambiente (a pasta de config), o `tailscale`, a
// saida, o codigo de saida e o que roda ao sair. O `aoSair` de verdade tambem faz SIGINT, SIGTERM e SIGHUP sairem
// pelo `exit`, onde o que foi registrado roda.
let sinaisLigados = false;
function aoSairDoProcesso(fazer) {
  process.on('exit', fazer);
  if (sinaisLigados) return;
  sinaisLigados = true;
  for (const sinal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sinal, function () { process.exit(0); });
}

// O SDK do Claude que abre sessao pelo painel (fase 4): { modulo } carregado, ou { motivo } de nao estar.
async function buscarSdk(env) {
  const achado = acharSdk(env);
  return achado.caminho ? carregarSdk(achado.caminho) : achado;
}

function doProcesso(opcoes) {
  return Object.assign({
    env: process.env, executar: tailscale.executar, pidVivo: ponte.pidVivo, buscarSdk,
    escrever: function (t) { process.stdout.write(t); }, errar: function (t) { process.stderr.write(t); },
    sair: function (c) { process.exitCode = c; }, aoSair: aoSairDoProcesso, pronto: function () {}
  }, opcoes);
}

// R4: troca o codigo desta maquina. O painel de pe rele o codigo a cada pedido, entao o velho para de valer na hora.
function trocarCodigo(opcoes) {
  const o = doProcesso(opcoes);
  const codigo = ponte.novoToken();
  try {
    ponte.gravarCodigo(codigo, o.env);
  } catch (e) {
    o.errar('ERRO: nao consegui gravar o codigo desta maquina em ' + ponte.caminhoDoCodigo(o.env) + ' (' +
      (e.code || e.message) + '): confira a permissao da pasta\n');
    return 1;
  }
  o.escrever('codigo novo desta maquina, para o --ligar-a das outras: ' + codigo + '\n' +
    'as maquinas ligadas param de mandar notas ate voce rodar o --ligar-a de novo em cada uma\n');
  return 0;
}

// R5: o endereco que o painel central imprimiu vira so a origem, lida pelo `new URL` (o `\`, o `#` e o `?` ficam onde
// o navegador os poria) e com o nome em minusculas. Devolve { origem } ou { erro }, cada causa com o seu texto.
const COLE_O_ENDERECO = ': cole o endereco que o painel central imprimiu';
function origemDoEndereco(texto) {
  let u;
  try {
    u = new URL(String(texto).trim());
  } catch (e) {
    return { erro: 'o endereco nao e um link' + COLE_O_ENDERECO };
  }
  if (u.protocol !== 'https:') return { erro: 'o endereco precisa comecar com https://' + COLE_O_ENDERECO };
  if (u.port || u.username || u.password) return { erro: 'o endereco nao pode ter porta nem usuario (@)' + COLE_O_ENDERECO };
  const origem = 'https://' + u.hostname;
  if (!ponte.origemValida(origem)) return { erro: 'o endereco precisa terminar em .ts.net' + COLE_O_ENDERECO };
  return { origem };
}

// Uma linha da entrada padrao (o codigo colado, ou o que veio pelo cano), ate o primeiro LF, o fim ou o teto.
const TETO_DA_LINHA = 4096;
function lerLinha(entrada, fim) {
  let texto = '';
  let feito = false;
  function acabar() {
    if (feito) return;
    feito = true;
    entrada.removeListener('data', aoLer);
    entrada.removeListener('end', acabar);
    entrada.removeListener('error', acabar);
    if (typeof entrada.pause === 'function') entrada.pause();
    const quebra = texto.indexOf('\n');
    fim(quebra < 0 ? texto : texto.slice(0, quebra));
  }
  function aoLer(d) {
    texto += String(d);
    if (texto.indexOf('\n') >= 0 || texto.length > TETO_DA_LINHA) acabar();
  }
  entrada.on('data', aoLer);
  entrada.on('end', acabar);
  entrada.on('error', acabar);
}

const CODIGO = /^[0-9a-f]{64}$/;
const PRAZO_DO_OLA_MS = 5000;

// R5: liga esta maquina ao painel central. Confere o endereco, le o codigo, prova pelo /ola que o painel central o
// reconhece e so entao grava a ligacao. O fim vai ao `o.sair` e ao `o.pronto` (0 ligado, 1 recusado). `o.entrada` e
// `o.pedir` trocam a entrada padrao e o pedido, para o teste.
function ligarA(endereco, opcoes) {
  const o = doProcesso(opcoes);
  function terminar(c, erro) {
    if (erro) o.errar('ERRO: ' + erro + '\n');
    o.sair(c);
    o.pronto(c);
  }
  const lido = origemDoEndereco(endereco);
  if (lido.erro) return terminar(1, lido.erro);
  const origem = lido.origem;
  o.escrever('cole o codigo que o painel central imprimiu:\n');
  return lerLinha(o.entrada || process.stdin, function (linha) {
    const codigo = linha.trim().toLowerCase();
    if (!CODIGO.test(codigo)) {
      return terminar(1, 'o codigo tem 64 letras e numeros (0-9, a-f): copie o que o painel central imprimiu');
    }
    const numero = ponte.novoToken();
    const pedir = o.pedir || gancho.pedir;
    return pedir({ base: origem, token: codigo },
      { metodo: 'GET', caminho: '/ola?numero=' + numero, prazo: PRAZO_DO_OLA_MS, semToken: true }, undefined,
      function (ola) {
        if (!ponte.mesmoToken(ola && ola.provaDoCodigo, ponte.prova(codigo, numero))) {
          return terminar(1, 'o painel central nao respondeu ou nao reconheceu o codigo: confira se ele esta de pe ' +
            'com --tailscale e copie o codigo de novo');
        }
        const velha = ponte.lerRemoto(o.env);
        try {
          ponte.gravarRemoto({ base: origem, codigo }, o.env);
        } catch (e) {
          return terminar(1, 'nao consegui gravar a ligacao em ' + ponte.caminhoDoRemoto(o.env) + ' (' +
            (e.code || e.message) + '): confira a permissao da pasta');
        }
        o.escrever('ligado a ' + origem + ': as sessoes novas desta maquina aparecem no painel central' +
          (velha ? ' (a ligacao anterior a ' + velha.base + ' foi trocada)' : '') + '\n');
        if (ponte.ler(o.env, o.pidVivo)) {
          o.escrever('ha um painel de pe nesta maquina: enquanto ele estiver de pe, as sessoes desta maquina aparecem nele; ' +
            'pare-o (Ctrl+C no terminal dele) para elas irem ao painel central\n');
        }
        return terminar(0);
      });
  });
}

// R5: apaga a ligacao. Sem ligacao gravada, diz e sai 0; o arquivo que nao se apaga sai 1 com o caminho.
function desligar(opcoes) {
  const o = doProcesso(opcoes);
  const arq = ponte.caminhoDoRemoto(o.env);
  if (!fs.existsSync(arq)) {
    o.escrever('nenhuma ligacao gravada\n');
    return 0;
  }
  if (!ponte.apagarRemoto(o.env)) {
    o.errar('ERRO: nao consegui apagar a ligacao em ' + arq + ': confira a permissao da pasta\n');
    return 1;
  }
  o.escrever('ligacao apagada: as sessoes desta maquina nao vao mais ao painel central\n');
  return 0;
}

// R2 e R9, antes do `listen`: o codigo legivel, o nome na rede com HTTPS e a 443 livre (ou com a publicacao velha
// deste painel, que sai aqui). So depois de tudo conferido o codigo novo nasce. Devolve { nome, codigo } ou { erro }.
function prepararRede(o) {
  let c = ponte.lerCodigo(o.env);
  if (c.ilegivel) return { erro: 'o codigo desta maquina esta ilegivel: rode `node scripts/painel.js --novo-codigo`' };
  const n = tailscale.nomeNaRede(o.executar);
  if (!n.ok) return { erro: tailscale.texto(n) };
  const estado = tailscale.estadoDaPorta(o.executar);
  if (!estado.ok) return { erro: tailscale.texto(estado) };
  const registro = ponte.lerPublicacao(o.env);
  const uso = tailscale.podeUsar(estado, registro, o.pidVivo);
  if (!uso.ok) return { erro: tailscale.texto(uso) };
  if (uso.caso === 'velha') {
    const off = tailscale.despublicar(o.executar);
    if (!off.ok) return { erro: tailscale.texto(off) };
    ponte.apagarPublicacao(registro.pid, o.env);
  }
  if (c.ausente) {
    const novo = ponte.novoToken();
    try {
      ponte.gravarCodigo(novo, o.env);
    } catch (e) {
      return { erro: 'nao consegui gravar o codigo desta maquina em ' + ponte.caminhoDoCodigo(o.env) + ' (' +
        (e.code || e.message) + '): confira a permissao da pasta' };
    }
    c = { codigo: novo };
  }
  return { nome: n.nome, codigo: c.codigo };
}

// O painel ao vivo: um por maquina, porque o gancho das sessoes so conhece uma ponte. A chave vai so no endereco que o
// terminal imprime; o token, so na ponte, que o gancho le. Com `tailscale`, a ordem de R2: conferir antes do `listen`,
// publicar antes da ponte, e cada falha desfaz o que ja fez, sem gravar a ponte. `pronto` recebe { ok, servidor, porta }.
function subirAoVivo(porta, opcoes) {
  const o = doProcesso(opcoes);
  function falhar(texto) {
    o.errar('ERRO: ' + texto + '\n');
    o.sair(1);
    o.pronto({ ok: false });
  }
  const outro = ponte.ler(o.env, o.pidVivo);
  outroDePe(outro, function (dePe) {
    if (dePe) {
      return falhar('ja ha um painel ao vivo nesta maquina (pid ' + outro.pid + ', porta ' + outro.porta +
        '): use o endereco que o terminal dele imprimiu, ou pare ele com Ctrl+C e suba de novo');
    }
    const rede = o.tailscale ? prepararRede(o) : null;
    if (rede && rede.erro) return falhar(rede.erro);
    // Sem o SDK o painel sobe do mesmo jeito: so nao abre sessao, e a linha do terminal diz por que. O erro que o
    // escutar lanca na hora (a porta invalida, por exemplo) vira a falha da subida, nunca uma promessa rejeitada solta.
    return Promise.resolve().then(function () { return o.buscarSdk(o.env); }).catch(function (e) {
      return { motivo: 'nao deu para carregar o SDK do Claude (' + detalheDoErro(e) + ')' };
    }).then(function (sdk) { escutar(rede, sdk); }).catch(function (e) {
      falhar('o painel nao subiu (' + detalheDoErro(e) + ')');
    });
  });

  function escutar(rede, sdk) {
    const token = ponte.novoToken();
    const chave = ponte.novoToken();
    const vivo = { token, chave, sdk, binario: o.env.CLAUDE_CODE_EXECPATH || undefined, env: o.env };
    if (rede) {
      Object.assign(vivo, { lerCodigo: function () { return ponte.lerCodigo(o.env); }, nomeNaRede: rede.nome,
        avisar: o.errar });
    }
    const servidor = criarServidor({ pasta: PASTA_PROTOTIPO, vivo });
    servidor.on('error', function (e) { falhar('o painel nao subiu: ' + motivoDaFalha(e, porta)); });
    servidor.listen(porta, ENDERECO, function () {
      const p = servidor.address().port;
      // A retirada roda uma vez so: na falha da ponte e, de novo, no `exit`. O `off` que falha deixa publicacao.json,
      // para a subida seguinte limpar (R9).
      let publicado = false;
      function retirar() {
        if (!publicado) return;
        publicado = false;
        if (tailscale.despublicar(o.executar).ok) ponte.apagarPublicacao(process.pid, o.env);
      }
      if (rede) {
        const pub = tailscale.publicar(p, o.executar);
        if (!pub.ok) {
          servidor.close();
          return falhar(tailscale.texto(pub));
        }
        try {
          ponte.gravarPublicacao({ porta: p, pid: process.pid }, o.env);
        } catch (e) {
          // Sem o registro, a subida seguinte nao sabe que a 443 e deste painel: o `off` que falha vai na mensagem.
          const off = tailscale.despublicar(o.executar);
          servidor.close();
          return falhar('nao consegui gravar o registro da publicacao em ' + ponte.caminhoDaPublicacao(o.env) + ' (' +
            (e.code || e.message) + '): confira a permissao da pasta' +
            (off.ok ? '' : '; e a publicacao na porta 443 ficou (' + tailscale.texto(off) + ')'));
        }
        publicado = true;
        o.aoSair(retirar);
      }
      try {
        ponte.gravar({ porta: p, token, pid: process.pid }, o.env);
      } catch (e) {
        retirar();
        servidor.close();
        return falhar('o painel subiu, mas nao gravou o arquivo que as sessoes leem para achar o painel (' +
          ponte.caminho(o.env) + ': ' + (e.code || e.message) + '); confira se essa pasta aceita gravacao e se ha ' +
          'espaco em disco, e suba o painel de novo');
      }
      // O servidor que fecha encerra as sessoes abertas pelo painel: o Ctrl+C nao deixa o processo delas para tras.
      o.aoSair(function () { servidor.close(); });
      o.aoSair(function () { ponte.apagar(process.pid, o.env); });
      o.escrever('painel: http://' + ENDERECO + ':' + p + '/?chave=' + chave +
        ' (ao vivo nesta maquina; Ctrl+C para parar)\n' + linhaDoSdk(sdk));
      if (rede) {
        o.escrever('painel na rede Tailscale: https://' + rede.nome + '/?chave=' + chave +
          ' (o celular e as maquinas da sua rede)\n' +
          'codigo desta maquina, para o --ligar-a das outras: ' + rede.codigo + '\n');
      }
      return o.pronto({ ok: true, servidor, porta: p });
    });
  }
}

// A linha que diz se o painel abre sessao. O motivo que ja diz como instalar nao repete o como.
function linhaDoSdk(sdk) {
  if (sdk && sdk.modulo) return 'Abrir sessao pelo painel: ligado\n';
  const motivo = (sdk && sdk.motivo) || 'o SDK do Claude nao respondeu';
  return 'Abrir sessao pelo painel: desligado (' + motivo + ')' +
    (motivo.includes('npm install') ? '' : '. Para ligar: ' + COMO_INSTALAR) + '\n';
}

// O texto de um erro qualquer: a mensagem, o proprio texto quando lancaram um texto, ou uma reserva que diz que faltou.
function detalheDoErro(e) {
  return (e && e.message) || (typeof e === 'string' && e) || 'sem detalhe';
}

// Por que o servidor nao subiu, em portugues e com o que fazer.
function motivoDaFalha(e, porta) {
  const outra = 'escolha outra com --porta N, ou --porta 0 para uma livre';
  if (e.code === 'EADDRINUSE') return 'a porta ' + porta + ' ja esta em uso; ' + outra;
  if (e.code === 'EACCES') return 'sem permissao para escutar na porta ' + porta + '; ' + outra;
  // o erro que o painel nao conhece vai com o texto do sistema, o unico que diz a causa; a porta fica como hipotese
  const detalhe = e.message || e.code || 'erro sem codigo nem mensagem';
  return 'nao deu para escutar na porta ' + porta + ' (' + detalhe + '); se a causa for a porta, ' + outra;
}

module.exports = {
  criarServidor, lerSimulado, principal, hostAceito, motivoDaFalha, subirAoVivo, trocarCodigo, origemDoEndereco,
  ligarA, desligar
};

if (require.main === module) process.exitCode = principal(process.argv.slice(2));
