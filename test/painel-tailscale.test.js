'use strict';
// A ponte do painel com o Tailscale (scripts/lib/painel-tailscale.js, fase 5, D961): cada causa de R2 e cada caso de R9
// com um `executar` de mentira. O teste nunca chama o Tailscale de verdade.
const test = require('node:test');
const assert = require('node:assert');
const ts = require('../scripts/lib/painel-tailscale.js');

// Um executar de mentira: `respostas` diz, pelo primeiro e segundo argumento, o que cada chamada devolve; `chamadas`
// guarda o que foi chamado, na ordem.
function falso(respostas) {
  const chamadas = [];
  function exec(args) {
    chamadas.push(args.join(' '));
    const r = respostas[args.slice(0, 2).join(' ')];
    if (typeof r === 'function') return r(args);
    return Object.assign({ erro: null, codigo: 0, saida: '', erroTexto: '' }, r || {});
  }
  exec.chamadas = chamadas;
  return exec;
}

function status(j) { return { 'status --json': { saida: JSON.stringify(j) } }; }

const BOM = { BackendState: 'Running', Self: { DNSName: 'Estacao.tail1234.ts.net.' }, CertDomains: ['estacao.tail1234.ts.net'] };

test('nomeNaRede: de pe, com HTTPS: nome minusculo e sem o ponto final', function () {
  assert.deepStrictEqual(ts.nomeNaRede(falso(status(BOM))), { ok: true, nome: 'estacao.tail1234.ts.net', https: true });
});

test('nomeNaRede: cada causa de R2 tem o seu texto', function () {
  const casos = [
    [{ 'status --json': { erro: 'ausente' } }, 'ausente'],
    [{ 'status --json': { erro: 'prazo' } }, 'prazo'],
    [status(Object.assign({}, BOM, { BackendState: 'NeedsLogin' })), 'desligado'],
    [status(Object.assign({}, BOM, { BackendState: 'Stopped' })), 'desligado'],
    [status(Object.assign({}, BOM, { BackendState: 'Starting' })), 'desligado'],
    [status(Object.assign({}, BOM, { BackendState: 'NeedsMachineAuth' })), 'aprovacao'],
    [status(Object.assign({}, BOM, { Self: {} })), 'semNome'],
    [status(Object.assign({}, BOM, { Self: { DNSName: '' } })), 'semNome'],
    [status(Object.assign({}, BOM, { Self: { DNSName: 'a b.ts.net' } })), 'semNome'],
    [status(Object.assign({}, BOM, { CertDomains: [] })), 'semHttps'],
    [status(Object.assign({}, BOM, { CertDomains: ['outra.tail1234.ts.net'] })), 'semHttps']
  ];
  for (const [resp, causa] of casos) {
    assert.deepStrictEqual(ts.nomeNaRede(falso(resp)), ts.CAUSAS[causa], JSON.stringify(resp));
  }
});

test('nomeNaRede: falha fora das causas conhecidas mostra a linha do Tailscale, nunca "desligado" por palpite', function () {
  const PASSO = 'confira o estado com `tailscale status`; se estiver desligado, rode `tailscale up`';
  const casos = [
    [{ codigo: 1, erroTexto: 'failed to connect to local tailscaled' }, 'failed to connect to local tailscaled'],
    [{ erro: 'falha', erroTexto: 'ENOBUFS\n' }, 'ENOBUFS'],
    [{ saida: 'isto nao e json' }, 'isto nao e json'],
    [{ saida: '' }, 'sem mensagem'],
    [{ saida: 'null' }, 'null'],
    [{ codigo: 1 }, 'sem mensagem'],
    [{ codigo: 1, erroTexto: '\u001b[31m\n\u001b[1mtailscaled parado\u001b[0m' }, 'tailscaled parado']
  ];
  for (const [r, linha] of casos) {
    assert.deepStrictEqual(ts.nomeNaRede(falso({ 'status --json': r })),
      { causa: 'o Tailscale falhou (' + linha + ')', passo: PASSO }, JSON.stringify(r));
  }
});

test('nomeNaRede: sem o campo CertDomains, "nao sei" e segue (https null)', function () {
  const j = Object.assign({}, BOM);
  delete j.CertDomains;
  assert.deepStrictEqual(ts.nomeNaRede(falso(status(j))), { ok: true, nome: 'estacao.tail1234.ts.net', https: null });
});

test('textos: o terminal imprime causa e passo, como R2 pede', function () {
  assert.strictEqual(ts.texto(ts.CAUSAS.ausente),
    'o Tailscale nao esta instalado nesta maquina: instale em tailscale.com/download e entre na conta');
  assert.match(ts.texto(ts.CAUSAS.prazo), /nao respondeu em 15 s: .*tailscale status.*HTTPS/);
  assert.strictEqual(ts.PRAZO, 15000);
});

function serve(j) { return { 'serve status': { saida: typeof j === 'string' ? j : JSON.stringify(j) } }; }
const NOSSA = { TCP: { 443: { HTTPS: true } }, Web: { 'estacao.tail1234.ts.net:443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:4321' } } } } };

test('estadoDaPorta: livre (saida vazia, {} ou outra porta), nossa forma e de outro', function () {
  assert.deepStrictEqual(ts.estadoDaPorta(falso(serve(''))), { ok: true, livre: true });
  assert.deepStrictEqual(ts.estadoDaPorta(falso(serve({}))), { ok: true, livre: true });
  assert.deepStrictEqual(ts.estadoDaPorta(falso(serve({ TCP: { 8443: { HTTPS: true } } }))), { ok: true, livre: true });
  const nossa = ts.estadoDaPorta(falso(serve(NOSSA)));
  assert.strictEqual(nossa.livre, false);
  assert.strictEqual(nossa.portaLocal, 4321);
  const outra = JSON.parse(JSON.stringify(NOSSA));
  outra.Web['estacao.tail1234.ts.net:443'].Handlers['/'] = { Path: 'C:/site' };
  const de = ts.estadoDaPorta(falso(serve(outra)));
  assert.strictEqual(de.livre, false);
  assert.strictEqual(de.portaLocal, null);
  assert.strictEqual(de.oQue, '/ -> C:/site', 'o que esta na porta vai em palavras, nunca o JSON do Tailscale');
  const dois = JSON.parse(JSON.stringify(NOSSA));
  dois.Web['estacao.tail1234.ts.net:443'].Handlers['/api'] = { Proxy: 'http://127.0.0.1:9' };
  assert.strictEqual(ts.estadoDaPorta(falso(serve(dois))).portaLocal, null, 'outro caminho na 443 nao e nosso');
  const funil = Object.assign({ AllowFunnel: { 'estacao.tail1234.ts.net:443': true } }, NOSSA);
  assert.strictEqual(ts.estadoDaPorta(falso(serve(funil))).portaLocal, null, 'a 443 aberta na internet nao e nossa');
  const soFunil = ts.estadoDaPorta(falso(serve({ AllowFunnel: { 'estacao.tail1234.ts.net:443': true } })));
  assert.strictEqual(soFunil.livre, false, 'o Funnel na 443, mesmo sem TCP nem Web, ocupa a porta');
  assert.strictEqual(soFunil.oQue, 'aberta na internet pelo Funnel');
  assert.strictEqual(ts.estadoDaPorta(falso(serve({ TCP: { 443: { TCPForward: '127.0.0.1:22' } } }))).oQue, 'TCP para 127.0.0.1:22');
  assert.strictEqual(ts.estadoDaPorta(falso(serve({ TCP: { 443: { HTTPS: true } } }))).oQue, 'HTTPS ligado, sem destino');
});

test('estadoDaPorta: saida ilegivel conta como ocupada por outro, nunca livre (R9)', function () {
  for (const s of ['nao e json', '[]', '{"TCP": 5}', '{"Web": null}']) {
    const e = ts.estadoDaPorta(falso(serve(s)));
    assert.deepStrictEqual(e, { ok: true, livre: false, portaLocal: null, oQue: 'a resposta do tailscale serve status nao foi entendida' }, s);
  }
  assert.deepStrictEqual(ts.estadoDaPorta(falso({ 'serve status': { erro: 'prazo' } })), ts.CAUSAS.prazo);
  assert.strictEqual(ts.estadoDaPorta(falso({ 'serve status': { codigo: 1, erroTexto: 'x' } })).causa, 'o Tailscale falhou (x)');
});

test('podeUsar: livre; a publicacao velha deste painel (pid morto, mesma porta); o resto recusa com o comando', function () {
  const morto = function () { return false; };
  const vivo = function () { return true; };
  const ocupada = { livre: false, portaLocal: 4321, oQue: 'x' };
  assert.deepStrictEqual(ts.podeUsar({ livre: true }, null, morto), { ok: true, caso: 'livre' });
  assert.deepStrictEqual(ts.podeUsar(ocupada, { porta: 4321, pid: 7 }, morto), { ok: true, caso: 'velha' });
  for (const [reg, pidVivo] of [[null, morto], [{ porta: 4321, pid: 7 }, vivo], [{ porta: 1111, pid: 7 }, morto]]) {
    const r = ts.podeUsar(ocupada, reg, pidVivo);
    assert.strictEqual(ts.texto(r),
      'a porta 443 do Tailscale ja publica outra coisa nesta maquina (x): tire com `tailscale serve --https=443 off` se nao for usada');
  }
  assert.strictEqual(ts.texto(ts.podeUsar({ livre: false, portaLocal: null, oQue: 'y' }, { porta: 4321, pid: 7 }, morto)),
    'a porta 443 do Tailscale ja publica outra coisa nesta maquina (y): tire com `tailscale serve --https=443 off` se nao for usada',
    'a 443 de outro programa (sem porta local) nao vira a publicacao velha deste painel');
  const ilegivel = ts.estadoDaPorta(falso(serve('nao e json')));
  assert.strictEqual(ts.texto(ts.podeUsar(ilegivel, null, morto)),
    'nao entendi o que a porta 443 do Tailscale publica nesta maquina (a resposta do tailscale serve status nao foi entendida): ' +
    'veja com `tailscale serve status`; se nada ali for usado, tire com `tailscale serve --https=443 off`',
    'a saida ilegivel recusa sem afirmar que a porta publica outra coisa');
});

test('publicar: o comando certo; recusado diz a primeira linha do Tailscale', function () {
  const ok = falso({});
  assert.deepStrictEqual(ts.publicar(4321, ok), { ok: true });
  assert.deepStrictEqual(ok.chamadas, ['serve --bg --https=443 http://127.0.0.1:4321']);
  const nao = falso({ 'serve --bg': { codigo: 1, erroTexto: '\n  Serve is not enabled on your tailnet.\u001b[0m\nmais' } });
  assert.strictEqual(ts.texto(ts.publicar(4321, nao)),
    'o Tailscale recusou a publicacao (Serve is not enabled on your tailnet.): confira se o HTTPS esta ligado no ' +
    'painel de administracao do Tailscale (DNS, HTTPS Certificates) e rode de novo');
  assert.deepStrictEqual(ts.publicar(4321, falso({ 'serve --bg': { erro: 'ausente' } })), ts.CAUSAS.ausente);
});

test('publicar: porta fora de 1 a 65535 ou que nao e inteiro recusa sem chamar o Tailscale', function () {
  for (const p of ['4321', 0, 65536, 1.5, null, -1, NaN, undefined]) {
    const ex = falso({});
    const r = ts.publicar(p, ex);
    assert.ok(!r.ok && /nao e um numero de 1 a 65535/.test(r.causa), String(p));
    assert.deepStrictEqual(ex.chamadas, [], String(p));
  }
  for (const p of [1, 65535]) {
    const ex = falso({});
    assert.deepStrictEqual(ts.publicar(p, ex), { ok: true }, 'a porta ' + p + ' vale');
    assert.deepStrictEqual(ex.chamadas, ['serve --bg --https=443 http://127.0.0.1:' + p]);
  }
});

test('publicar: prazo estourado e a 443 que nao se le ou nao se tira avisa que a publicacao pode ter ficado', function () {
  const FICOU = {
    causa: ts.CAUSAS.prazo.causa + ', e a publicacao na porta 443 pode ter ficado',
    passo: 'tire com `tailscale serve --https=443 off`; depois ' + ts.CAUSAS.prazo.passo
  };
  const naoTira = falso(Object.assign({ 'serve --bg': { erro: 'prazo' }, 'serve --https=443': { codigo: 1 } }, serve(NOSSA)));
  assert.deepStrictEqual(ts.publicar(4321, naoTira), FICOU);
  const naoLe = falso({ 'serve --bg': { erro: 'prazo' }, 'serve status': { erro: 'prazo' } });
  assert.deepStrictEqual(ts.publicar(4321, naoLe), FICOU);
  assert.deepStrictEqual(naoLe.chamadas, ['serve --bg --https=443 http://127.0.0.1:4321', 'serve status --json']);
  const livre = falso(Object.assign({ 'serve --bg': { erro: 'prazo' } }, serve('')));
  assert.deepStrictEqual(ts.publicar(4321, livre), ts.CAUSAS.prazo, 'a 443 livre: nada ficou');
});

test('publicar: prazo estourado tira a publicacao so se a 443 ja aponta para esta porta', function () {
  const nossa = falso(Object.assign({ 'serve --bg': { erro: 'prazo' } }, serve(NOSSA)));
  assert.deepStrictEqual(ts.publicar(4321, nossa), ts.CAUSAS.prazo);
  assert.deepStrictEqual(nossa.chamadas, ['serve --bg --https=443 http://127.0.0.1:4321', 'serve status --json', 'serve --https=443 off']);
  const deOutra = falso(Object.assign({ 'serve --bg': { erro: 'prazo' } }, serve(NOSSA)));
  assert.deepStrictEqual(ts.publicar(9999, deOutra), ts.CAUSAS.prazo);
  assert.deepStrictEqual(deOutra.chamadas, ['serve --bg --https=443 http://127.0.0.1:9999', 'serve status --json']);
});

test('despublicar: o off; a falha diz a linha e o comando a mao', function () {
  const ok = falso({});
  assert.deepStrictEqual(ts.despublicar(ok), { ok: true });
  assert.deepStrictEqual(ok.chamadas, ['serve --https=443 off']);
  assert.strictEqual(ts.texto(ts.despublicar(falso({ 'serve --https=443': { codigo: 1, saida: 'erro x' } }))),
    'o Tailscale nao tirou a publicacao (erro x): tire com `tailscale serve --https=443 off`');
  assert.deepStrictEqual(ts.despublicar(falso({ 'serve --https=443': { erro: 'prazo' } })), ts.CAUSAS.prazo);
  assert.deepStrictEqual(ts.despublicar(falso({ 'serve --https=443': { erro: 'ausente' } })), ts.CAUSAS.ausente);
});

test('executar de verdade: sem o programa no PATH, a causa e "ausente", sem lancar', function () {
  const antes = process.env.PATH;
  process.env.PATH = '';
  try {
    // `existe` falso: num Mac com o app instalado, o executar nao chama o Tailscale de verdade
    assert.strictEqual(ts.executar(['version'], { existe: function () { return false; } }).erro, 'ausente');
  } finally {
    // sem PATH antes, apagar: atribuir undefined ao process.env grava o texto 'undefined'
    if (antes === undefined) delete process.env.PATH;
    else process.env.PATH = antes;
  }
});

// O app do Tailscale para macOS nao poe o `tailscale` no PATH (achado da P7, D963): no darwin, sem o programa no PATH,
// o executar tenta o binario do app. O teste troca o binario do app pelo node, que imprime "ok", e o PATH por vazio.
test('executar de verdade: no macOS sem o programa no PATH, tenta o binario do app; fora do macOS ou sem o app, "ausente"', function () {
  assert.strictEqual(ts.APP_MAC, '/Applications/Tailscale.app/Contents/MacOS/Tailscale');
  const antes = process.env.PATH;
  process.env.PATH = '';
  const vistos = [];
  const existe = function (p) { vistos.push(p); return true; };
  const args = ['-e', 'process.stdout.write("ok")'];
  try {
    const r = ts.executar(args, { plataforma: 'darwin', existe: existe, app: process.execPath });
    assert.strictEqual(r.erro, null);
    assert.strictEqual(r.codigo, 0);
    assert.strictEqual(r.saida, 'ok');
    assert.deepStrictEqual(vistos, [process.execPath]);
    assert.strictEqual(ts.executar(args, { plataforma: 'linux', existe: existe, app: process.execPath }).erro, 'ausente');
    assert.strictEqual(ts.executar(args, { plataforma: 'win32', existe: existe, app: process.execPath }).erro, 'ausente');
    assert.deepStrictEqual(vistos, [process.execPath], 'fora do macOS o executar nem procura o app');
    assert.strictEqual(ts.executar(args, { plataforma: 'darwin', existe: function () { return false; }, app: process.execPath }).erro, 'ausente');
  } finally {
    if (antes === undefined) delete process.env.PATH;
    else process.env.PATH = antes;
  }
});

test('executar no macOS: o `tailscale` do PATH que roda, ou que passa do prazo, nao e trocado pelo app', function () {
  const chamados = [];
  const rodarFalso = function (resposta) {
    return function (programa) { chamados.push(programa); return resposta; };
  };
  const opcoes = function (resposta) {
    return { plataforma: 'darwin', existe: function () { return true; }, app: '/app', rodar: rodarFalso(resposta) };
  };
  const ok = ts.executar(['version'], opcoes({ status: 0, stdout: '1.106.4', stderr: '' }));
  assert.deepStrictEqual([ok.erro, ok.saida, chamados], [null, '1.106.4', ['tailscale']]);
  chamados.length = 0;
  const prazo = ts.executar(['version'], opcoes({ error: { code: 'ETIMEDOUT' }, status: null, stdout: '', stderr: '' }));
  assert.deepStrictEqual([prazo.erro, chamados], ['prazo', ['tailscale']]);
  chamados.length = 0;
  const ausente = ts.executar(['version'], opcoes({ error: { code: 'ENOENT' }, status: null, stdout: '', stderr: '' }));
  assert.deepStrictEqual([ausente.erro, chamados], ['ausente', ['tailscale', '/app']]);
});
