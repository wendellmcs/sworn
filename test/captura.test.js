'use strict';
// E1 (D827): a captura de tela propria do sworn. A parte pura (scripts/lib/captura.js) roda em qualquer maquina; a
// ponta a ponta (scripts/capturar-tela.js) abre o Chrome ou o Edge de verdade e e pulada, com o motivo, onde nao ha
// navegador.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync, execFile } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const comum = require('./lib/comum.js');
const captura = require('../scripts/lib/captura.js');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'capturar-tela.js');


test('lerArgs: o basico e os valores padrao', function () {
  const r = captura.lerArgs(['--url', 'https://exemplo.com/a', '--saida', 'out']);
  assert.deepStrictEqual(r.opcoes, { url: 'https://exemplo.com/a', saida: 'out', esperar: null, arquivo: null, passos: null,
    largura: 1280, altura: 800, tempoMax: 30000 });
  const r2 = captura.lerArgs(['--url', 'file:///C:/x/p.html', '--saida', 'o', '--largura', '390', '--altura', '844',
    '--esperar', '#app .pronto', '--tempo-max', '5000', '--passos', ' roteiro.json ']);
  assert.deepStrictEqual(r2.opcoes, { url: 'file:///C:/x/p.html', saida: 'o', esperar: '#app .pronto', arquivo: null,
    passos: 'roteiro.json', largura: 390, altura: 844, tempoMax: 5000 });
  assert.match(captura.USO, /\[--passos <roteiro\.json>\]/);
});

test('lerArgs: cada chamada errada diz o que consertar', function () {
  const casos = [
    [[], /falta --url/],
    [['--url', 'https://a.b'], /falta --saida/],
    [['--url'], /--url veio sem valor/],
    [['--url', '--saida', 'x'], /--url veio sem valor/],
    [['--url', 'https://a.b', '--saida', 'o', '--zoom', '2'], /argumento desconhecido "--zoom"/],
    [['constructor', 'x', '--url', 'https://a.b', '--saida', 'o'], /argumento desconhecido "constructor"/],
    [['--url', 'ftp://a.b/x', '--saida', 'o'], /precisa comecar com http:\/\/, https:\/\/ ou file:\/\/\/, e veio "ftp:\/\/a\.b\/x"/],
    [['--url', 'javascript:alert(1)', '--saida', 'o'], /precisa comecar com/],
    [['--url', 'https://a.b', '--saida', 'o', '--largura', '0'], /^--largura precisa ser um inteiro de 1 a 8000 px, veio "0"$/],
    [['--url', 'https://a.b', '--saida', 'o', '--altura', '-5'], /^--altura precisa ser um inteiro de 1 a 16000 px/],
    [['--url', 'https://a.b', '--saida', 'o', '--tempo-max', '1.5'],
      /^--tempo-max precisa ser um inteiro de 1 a 600000 ms, veio "1\.5" \(o padrao e 30000, meio minuto; o maximo, 10 minutos\)$/],
    [['--url', 'https://a.b', '--saida', 'o', '--altura', String(captura.ALTURA_MAXIMA + 1)],
      /^--altura precisa ser um inteiro de 1 a 16000 px, veio "16001" \(acima disso o Chrome nao grava a imagem\)$/],
    [['--url', 'https://a.b', '--saida', 'o', '--largura', String(captura.TETO_DA_LARGURA + 1)], /de 1 a 8000 px, veio "8001"$/],
    [['--url', 'https://a.b', '--saida', 'o', '--tempo-max', '9'.repeat(400)], /--tempo-max precisa ser um inteiro de 1 a 600000 ms/],
    [['--url', 'localhost:3000', '--saida', 'o'], /precisa comecar com/],
    [['--url', 'nao e url', '--saida', 'o'], /nao e um endereco valido: "nao e url" \(exemplo: http:\/\/localhost:3000\)$/],
    [['--url', 'ftp://u:s3' + '@h/?token=abc', '--saida', 'o'], /e veio "ftp:\/\/h\/\?token=\[segredo\]"$/],
    [['--url', 'http://[ruim?token=abc', '--saida', 'o'], /nao e um endereco valido: "http:\/\/\[ruim\?token=\[segredo\]"/],
    [['--url', 'https://a.b', '--saida', 'o', '--passos', ' '], /^--passos veio vazio: diga o caminho do roteiro\.json/],
    [['--url', 'https://a.b', '--saida', 'o', '--passos'], /--passos veio sem valor/],
  ];
  for (const [argv, re] of casos) {
    const r = captura.lerArgs(argv);
    assert.ok(r.erro && re.test(r.erro), JSON.stringify(argv) + ' -> ' + JSON.stringify(r));
  }
  const nosTetos = captura.lerArgs(['--url', 'https://a.b', '--saida', 'o', '--altura', String(captura.ALTURA_MAXIMA),
    '--largura', String(captura.TETO_DA_LARGURA), '--tempo-max', String(captura.TETO_DO_TEMPO)]).opcoes;
  assert.deepStrictEqual([nosTetos.altura, nosTetos.largura, nosTetos.tempoMax], [16000, 8000, 600000]);
});

test('candidatosDoNavegador: SWORN_NAVEGADOR sozinho; sem ele, o Chrome e o Edge de cada sistema', function () {
  assert.deepStrictEqual(captura.candidatosDoNavegador('win32', { SWORN_NAVEGADOR: 'D:\\nav.exe', PROGRAMFILES: 'C:\\PF' }),
    ['D:\\nav.exe']);
  assert.deepStrictEqual(captura.candidatosDoNavegador('linux', { SWORN_NAVEGADOR: '/opt/nav' }), ['/opt/nav']);
  const win = captura.candidatosDoNavegador('win32', { PROGRAMFILES: 'C:\\PF',
    'PROGRAMFILES(X86)': 'C:\\PF86', LOCALAPPDATA: 'C:\\U\\AppData\\Local' });
  assert.deepStrictEqual(win, ['C:\\PF\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\PF86\\Google\\Chrome\\Application\\chrome.exe', 'C:\\U\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\PF\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\PF86\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\U\\AppData\\Local\\Microsoft\\Edge\\Application\\msedge.exe']);
  assert.deepStrictEqual(captura.candidatosDoNavegador('win32', {}), [], 'sem as variaveis, nenhum caminho inventado');
  assert.ok(captura.candidatosDoNavegador('darwin', {})[0].startsWith('/Applications/Google Chrome.app/'));
  assert.ok(captura.candidatosDoNavegador('linux', {}).includes('/usr/bin/chromium'));
  assert.strictEqual(captura.acharNavegador(['a', 'b', 'c'], function (p) { return p !== 'a'; }), 'b');
  assert.strictEqual(captura.acharNavegador(['a'], function () { return false; }), null);
});

test('enderecoDoArquivo: so 127.0.0.1, e so com porta e caminho validos', function () {
  assert.strictEqual(captura.enderecoDoArquivo('51234\n/devtools/browser/ab-12\n'),
    'ws://127.0.0.1:51234/devtools/browser/ab-12');
  assert.strictEqual(captura.enderecoDoArquivo('51234\r\n/devtools/browser/ab-12'),
    'ws://127.0.0.1:51234/devtools/browser/ab-12');
  for (const ruim of ['', '51234', '51234\n', 'x\n/devtools/browser/a', '0\n/devtools/browser/a',
    '70000\n/devtools/browser/a', '51234\n/devtools/page/a', '51234\n/devtools/browser/a?x=1',
    '51234\nws://evil:1/devtools/browser/a']) {
    assert.strictEqual(captura.enderecoDoArquivo(ruim), null, JSON.stringify(ruim));
  }
});

test('entradaDeConsole e erroDaPagina: o texto de cada forma, cortado no teto', function () {
  assert.deepStrictEqual(captura.entradaDeConsole({ type: 'warning', args: [{ type: 'string', value: 'a' },
    { type: 'number', value: 2 }, { type: 'object', description: 'Object' }, { type: 'number', unserializableValue: 'NaN' },
    { type: 'undefined' }, { type: 'object', value: { x: 1 } }] }), { tipo: 'warning', texto: 'a 2 Object NaN undefined {"x":1}' });
  assert.deepStrictEqual(captura.entradaDeConsole({}), { tipo: 'log', texto: '' });
  // A entrada guarda o texto inteiro ate o teto bruto; o corte para o disco vem depois da limpeza.
  const longo = captura.entradaDeConsole({ type: 'log', args: [{ type: 'string', value: 'x'.repeat(900) }] });
  assert.strictEqual(longo.texto, 'x'.repeat(900));
  const enorme = captura.entradaDeConsole({ args: [{ type: 'string', value: 'x'.repeat(captura.TEXTO_BRUTO + 10) }] });
  assert.strictEqual(enorme.texto, 'x'.repeat(captura.TEXTO_BRUTO) + '...');
  assert.strictEqual(captura.textoParaODisco('x'.repeat(900)), 'x'.repeat(captura.TEXTO_MAXIMO) + '...');
  assert.deepStrictEqual(captura.erroDaPagina({ exceptionDetails: { text: 'Uncaught', lineNumber: 3, columnNumber: 14,
    url: 'file:///p.html', exception: { description: 'Error: quebrou' } } }),
  { texto: 'Error: quebrou', url: 'file:///p.html', linha: 4, coluna: 15 });
  assert.deepStrictEqual(captura.erroDaPagina({ exceptionDetails: { text: 'Uncaught' } }),
    { texto: 'Uncaught', url: '', linha: null, coluna: null });
  assert.deepStrictEqual(captura.erroDaPagina(undefined), { texto: 'erro sem texto', url: '', linha: null, coluna: null });
  // o que a pagina lanca sem ser um Error (um texto) chega em exception.value, sem description (medido no Chrome)
  assert.strictEqual(captura.erroDaPagina({ exceptionDetails: { text: 'Uncaught', exception: { type: 'string', value: 'saldo invalido' } } }).texto,
    'saldo invalido');
  assert.strictEqual(captura.erroDaPagina({ exceptionDetails: { text: 'Uncaught', exception: { type: 'undefined' } } }).texto, 'undefined');
  assert.strictEqual(captura.erroDaPagina({ exceptionDetails: { text: 'Uncaught', exception: {} } }).texto, 'Uncaught');
  assert.deepStrictEqual(captura.erroDoLog({ entry: { text: 'Failed to load resource', url: 'http://a/x.png', lineNumber: 0 } }),
    { texto: 'Failed to load resource', url: 'http://a/x.png', linha: 1, coluna: null });
  assert.deepStrictEqual(captura.erroDoLog({}), { texto: 'erro sem texto', url: '', linha: null, coluna: null });
});

test('resumirAcessibilidade: so o que alguem le ou usa, ate o teto', function () {
  const no = function (papel, nome, ignorado) { return { ignored: !!ignorado, role: { value: papel }, name: { value: nome } }; };
  const r = captura.resumirAcessibilidade([no('RootWebArea', 'Teste'), no('generic', ''), no('heading', ' Titulo '),
    no('button', 'Salvar'), no('StaticText', 'Salvar'), no('link', 'x', true), { role: {} }, null, no('textbox', '')]);
  assert.deepStrictEqual(r, { itens: [{ papel: 'heading', nome: 'Titulo' }, { papel: 'button', nome: 'Salvar' },
    { papel: 'textbox', nome: '' }], cortada: false });
  assert.deepStrictEqual(captura.resumirAcessibilidade(undefined), { itens: [], cortada: false });
  const muitos = Array.from({ length: captura.ITENS_MAXIMOS + 1 }, function (_, i) { return no('button', 'b' + i); });
  const c = captura.resumirAcessibilidade(muitos);
  assert.strictEqual(c.itens.length, captura.ITENS_MAXIMOS);
  assert.strictEqual(c.cortada, true);
  assert.strictEqual(captura.resumirAcessibilidade(muitos.slice(1)).cortada, false);
});

test('semSegredo: tira usuario e senha e troca o valor de parametro secreto, em qualquer texto', function () {
  // O usuario:senha@ montado por partes: escrito inteiro, a sanitacao da publicacao o le como e-mail.
  const comUsuario = 'https://ana:x1' + '@' + 'app.example/x?token=abc&pagina=2&api_key=k#topo';
  assert.strictEqual(captura.semSegredo(comUsuario), 'https://app.example/x?token=[segredo]&pagina=2&api_key=[segredo]#topo');
  assert.strictEqual(captura.semSegredo('at file:///C:/p/a.js?token=abc:4:15'), 'at file:///C:/p/a.js?token=[segredo]:4:15');
  assert.strictEqual(captura.semSegredo('?token=1.2:3'), '?token=[segredo]', 'so o par :linha:coluna fica de fora');
  assert.strictEqual(captura.semSegredo('?token=abc:123'), '?token=[segredo]');
  assert.strictEqual(captura.semSegredo('Authorization: Bearer eyJhbGc.x-y'), 'Authorization: Bearer [segredo]');
  assert.strictEqual(captura.semSegredo('basic dXNlcjpwYXNz'), 'basic [segredo]');
  assert.strictEqual(captura.semSegredo('{"token":"abc","nome":"ana"}'), '{"token":"[segredo]","nome":"ana"}');
  assert.strictEqual(captura.semSegredo("{'api_key': 'k'}"), "{'api_key': '[segredo]'}");
  assert.strictEqual(captura.semSegredo('token=abc no comeco'), 'token=[segredo] no comeco');
  assert.strictEqual(captura.semSegredo('senha=x e keyword=y'), 'senha=[segredo] e keyword=y');
  // O que nao e segredo fica: texto comum depois de Basic, e code curto de digitos (status, pagina).
  for (const fica of ['Basic authentication failed', 'Bearer token missing', 'Bearer v2 not set', '?code=404', 'code=200 ok',
    '{"code":"200"}']) {
    assert.strictEqual(captura.semSegredo(fica), fica, fica);
  }
  assert.strictEqual(captura.semSegredo('?code=4/0AY0e-g7abc'), '?code=[segredo]', 'o code de uma autorizacao e segredo');
  assert.strictEqual(captura.semSegredo('{"code":"x7Yq"}'), '{"code":"[segredo]"}');
  assert.strictEqual(captura.semSegredo('https://app.example/cb#access_token=abc123&state=9'),
    'https://app.example/cb#access_token=[segredo]&state=9');
  assert.strictEqual(captura.semSegredo('log: abri https://x.example?token=abc e voltei'),
    'log: abri https://x.example?token=[segredo] e voltei');
  for (const intacto of ['http://localhost:3000', 'http://localhost:3000/a?q=busca', 'file:///C:/p/pagina.html',
    'nao e url', '?keyword=botao&design=azul&encoded=1&passenger=2', '']) {
    assert.strictEqual(captura.semSegredo(intacto), intacto, intacto);
  }
  for (const nome of ['access_token', 'Senha', 'sessionid', 'X-Auth', 'code', 'sig', 'api.key', 'accesstoken',
    'client_secret', 'db-password']) {
    assert.strictEqual(captura.semSegredo('https://a.example/?' + nome + '=v'), 'https://a.example/?' + nome + '=[segredo]', nome);
  }
  // pendencia #19 (D889): logo depois de uma aspa, o nome=valor secreto tambem sai; a aspa de fechamento fica
  assert.strictEqual(captura.semSegredo('o valor e "token=abc123def456"'), 'o valor e "token=[segredo]"');
  assert.strictEqual(captura.semSegredo("x 'senha=s3nh4' y"), "x 'senha=[segredo]' y");
  assert.strictEqual(captura.semSegredo('a="api_key=zzz"'), 'a="api_key=[segredo]"');
  assert.strictEqual(captura.semSegredo('"busca=livro"'), '"busca=livro"', 'o nome que nao e secreto fica');
});

test('semSegredo: cabecalho Authorization, camelCase, JSON com aspa escapada e numero, code de PIN', function () {
  const casos = [
    ['Authorization: Bearer abcdefghijkl', 'Authorization: Bearer [segredo]'],
    ['authorization=xyz123', 'authorization=[segredo]'],
    ['Authorization: Basic dXNlcjpwYXNz', 'Authorization: Basic [segredo]'],
    ['cfg?secretKey=sk_live_abc123', 'cfg?secretKey=[segredo]'],
    ['?accessKey=k1', '?accessKey=[segredo]'],
    ['?keyword=x&monkey=y', '?keyword=x&monkey=y'],
    ['{"password":"ab\\"cd1234","nome":"ana"}', '{"password":"[segredo]","nome":"ana"}'],
    ['{"otp": 123456}', '{"otp": "[segredo]"}'],
    ['{"page": 2}', '{"page": 2}'],
    ['?code=1234', '?code=[segredo]'],
    ['{"code": 200}', '{"code": 200}'],
    ['Cookie: sid=abc; tema=escuro', 'Cookie: [segredo]'],
    ['set-cookie: sessao=xyz; Path=/\nproxima linha', 'set-cookie: [segredo]\nproxima linha'],
  ];
  for (const [entra, sai] of casos) assert.strictEqual(captura.semSegredo(entra), sai, entra);
});

test('consoleEErrosSemSegredo: o segredo sai do console e da pilha dos erros, e lista ausente vira vazia', function () {
  const u = 'file:///C:/p/pagina.html?token=abc';
  const limpo = 'file:///C:/p/pagina.html?token=[segredo]';
  const r = captura.consoleEErrosSemSegredo([{ tipo: 'log', texto: 'abri ' + u + ' e ' + u }],
    [{ texto: 'Error: x\n    at ' + u + ':4:15', url: u, linha: 4, coluna: 15 }, { texto: 'sem url', url: '', linha: null, coluna: null }]);
  assert.deepStrictEqual(r, { console: [{ tipo: 'log', texto: 'abri ' + limpo + ' e ' + limpo }],
    erros: [{ texto: 'Error: x\n    at ' + limpo + ':4:15', url: limpo, linha: 4, coluna: 15 },
      { texto: 'sem url', url: '', linha: null, coluna: null }] });
  assert.deepStrictEqual(captura.consoleEErrosSemSegredo(undefined, null), { console: [], erros: [] });
  assert.deepStrictEqual(captura.consoleEErrosSemSegredo([null, { tipo: 'warning' }], [undefined, {}]),
    { console: [{ tipo: 'warning', texto: '' }], erros: [{ texto: '', url: '' }] });
  assert.deepStrictEqual(captura.consoleEErrosSemSegredo([{}], []).console, [{ tipo: 'log', texto: '' }]);
});

test('saidaDoScript: JSON com 0; ERRO com 1, e o aviso na linha de baixo quando existe', function () {
  assert.deepStrictEqual(captura.saidaDoScript({ ok: true, a: 1 }), { texto: '{"ok":true,"a":1}\n', codigo: 0 });
  // H10c: o roteiro que parou ou a conferencia que falhou sai com o JSON inteiro e o codigo 1
  assert.deepStrictEqual(captura.saidaDoScript({ ok: false, a: 1 }), { texto: '{"ok":false,"a":1}\n', codigo: 1 });
  // sem a chave ok (a captura sem roteiro), o JSON sai com 0
  assert.deepStrictEqual(captura.saidaDoScript({ a: 1 }), { texto: '{"a":1}\n', codigo: 0 });
  assert.deepStrictEqual(captura.saidaDoScript({ erro: 'x' }), { texto: 'ERRO: x\n', codigo: 1 });
  assert.deepStrictEqual(captura.saidaDoScript({ erro: 'x', aviso: 'perfil preso' }),
    { texto: 'ERRO: x\naviso: perfil preso\n', codigo: 1 });
  assert.deepStrictEqual(captura.saidaDoScript(undefined), { texto: 'ERRO: a captura parou sem resultado: rode de novo, e ' +
    'se repetir confira o navegador (SWORN_NAVEGADOR)\n', codigo: 1 });
});

test('juntarAvisos: o aviso novo soma ao que ja havia, sem apagar', function () {
  assert.strictEqual(captura.juntarAvisos(undefined, 'b'), 'b');
  assert.strictEqual(captura.juntarAvisos('', 'b'), 'b');
  assert.strictEqual(captura.juntarAvisos('o servidor respondeu 404', 'pasta presa'), 'o servidor respondeu 404; pasta presa');
});

test('textoParaODisco: o corte no teto nao parte um emoji ao meio', function () {
  assert.strictEqual(captura.textoParaODisco('a'.repeat(captura.TEXTO_MAXIMO - 1) + '😀' + 'b'),
    'a'.repeat(captura.TEXTO_MAXIMO - 1) + '...');
  assert.strictEqual(captura.textoParaODisco('a'.repeat(captura.TEXTO_MAXIMO - 2) + '😀' + 'b'),
    'a'.repeat(captura.TEXTO_MAXIMO - 2) + '😀...');
});

test('textoParaODisco: o segredo que atravessa o corte e limpo antes de cortar', function () {
  const texto = 'x'.repeat(480) + '{"password":"hunter2' + 'y'.repeat(100) + '"}';
  const limpo = captura.consoleEErrosSemSegredo([captura.entradaDeConsole({ args: [{ type: 'string', value: texto }] })], [])
    .console[0].texto;
  assert.ok(!limpo.includes('hunter2'), limpo.slice(470));
  assert.ok(limpo.length <= captura.TEXTO_MAXIMO + 3);
  assert.strictEqual(captura.semSegredo('{"password":"abc'), '{"password":"[segredo]"', 'JSON cortado sem a aspa final');
  const nome = captura.textoParaODisco('x'.repeat(490) + ' token=abc123def');
  assert.ok(!nome.includes('abc'), nome.slice(480));
  // O token Bearer partido pelo corte fica curto demais para parecer credencial: so a limpeza antes do corte o pega.
  const partido = captura.textoParaODisco('x'.repeat(490) + ' Bearer ab1234567890');
  assert.ok(!partido.includes('ab1'), partido.slice(480));
  assert.ok(!/Bearer ab/.test(partido), partido.slice(480));
});

test('alturaDaFoto: a pagina inteira, nunca menos que a janela, ate o limite', function () {
  assert.deepStrictEqual(captura.alturaDaFoto(2500.4, 800), { altura: 2501, cortada: false });
  assert.deepStrictEqual(captura.alturaDaFoto(300, 800), { altura: 800, cortada: false });
  assert.deepStrictEqual(captura.alturaDaFoto(undefined, 800), { altura: 800, cortada: false });
  assert.deepStrictEqual(captura.alturaDaFoto(100, undefined), { altura: captura.PADRAO.altura, cortada: false });
  assert.deepStrictEqual(captura.alturaDaFoto(captura.ALTURA_MAXIMA, 800), { altura: captura.ALTURA_MAXIMA, cortada: false });
  assert.deepStrictEqual(captura.alturaDaFoto(40000, 800), { altura: captura.ALTURA_MAXIMA, cortada: true });
});

function pastaTemporaria(t) {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'sworn-teste-captura-'));
  t.after(function () { fs.rmSync(dir, { recursive: true, force: true }); });
  return dir;
}

test('E3 item 2: resumirEstilo passa so a forma esperada, com os tetos, e o exemplo limpo de segredo', function () {
  const r = captura.resumirEstilo({ vistos: 7, cortado: false, valores: [
    ['color', ' rgb(255, 0, 0) ', 3, 'p.aviso'],
    ['background-color', 'rgb(0, 0, 0)', 0, 'div#k?token=abc'],
    ['margin', '8px', 1, 'p'],            // propriedade que a captura nao le
    ['color', '', 1, 'p'],                // valor vazio
    ['font-size', 13, 1, 'p'],            // valor que nao e texto
    'torto',
  ] });
  assert.deepStrictEqual(r.valores.map(function (v) { return [v.propriedade, v.valor, v.quantos]; }),
    [['color', 'rgb(255, 0, 0)', 3]]);
  assert.strictEqual(r.vistos, 7);
  assert.strictEqual(r.cortado, false);
  // Os itens tortos contam em descartados (a contagem 0 tambem, que a pagina honesta nunca manda); o par
  // que fica igual depois da limpeza soma no mesmo item; o exemplo cabe nos 80; o semCorpo passa adiante; o --arquivo
  // perde o espaco das pontas.
  assert.strictEqual(r.descartados, 5);
  const segredo = captura.resumirEstilo({ valores: [['background-color', 'rgb(0, 0, 0)', 1, 'div#k?token=abc']] });
  assert.strictEqual(segredo.valores.length, 1);
  assert.ok(!JSON.stringify(segredo).includes('abc'), 'o segredo do exemplo foi para a evidencia');
  // Contagem que nao e inteiro de 1 para cima e texto enorme (valor ou exemplo) sao descartados.
  const tortos = captura.resumirEstilo({ valores: [['color', 'red', -5, 'p'], ['color', 'red', 'abc', 'p'],
    ['color', 'red', 1.5, 'p'], ['color', 'x'.repeat(65537), 1, 'p'], ['color', 'blue', 1, 'p'.repeat(65537)],
    ['color', 'green', 1, 'p']] });
  assert.deepStrictEqual(tortos.valores.map(function (v) { return v.valor; }), ['green']);
  assert.strictEqual(tortos.descartados, 5);
  // O exemplo que nao e texto e o valor acima de 4096 caracteres tambem; o exemplo ausente nao.
  const r3 = captura.resumirEstilo({ valores: [['color', 'red', 1, { x: 1 }], ['color', 'x'.repeat(4097), 1, 'p'],
    ['color', 'x'.repeat(4096), 1, 'p'], ['color', 'blue', 1]] });
  assert.deepStrictEqual(r3.valores.map(function (v) { return v.valor.length; }), [4096, 4]);   // cabe em 4096: vai inteiro, so limpo de segredo
  assert.strictEqual(r3.descartados, 2);
  const iguais = captura.resumirEstilo({ valores: [['font-family', 'token=aaa', 2, 'p'], ['font-family', 'token=bbb', 3, 'p']] });
  assert.deepStrictEqual(iguais.valores.map(function (x) { return x.quantos; }), [5]);
  assert.strictEqual(captura.resumirEstilo({ valores: [], semCorpo: true }).semCorpo, true);
  // Sem nada, ou com a forma torta: vazio, sem lancar.
  assert.deepStrictEqual(captura.resumirEstilo(null), { valores: [], vistos: 0, cortado: false, descartados: 0, ilegivel: true });
  assert.deepStrictEqual(captura.resumirEstilo({ valores: 'x', vistos: -1 }), { valores: [], vistos: 0, cortado: false, descartados: 0, ilegivel: true });
  // Acima do teto de pares, corta e diz que cortou.
  const muitos = [];
  for (let i = 0; i < captura.VALORES_DO_ESTILO + 5; i++) muitos.push(['color', 'rgb(' + i + ', 0, 0)', 1, 'p']);
  const c = captura.resumirEstilo({ valores: muitos, vistos: 1 });
  assert.strictEqual(c.valores.length, captura.VALORES_DO_ESTILO);
  assert.strictEqual(c.cortado, true);
  // Com a lista cheia, a leitura segue: o repetido ainda soma e o torto ainda conta.
  const depois = captura.resumirEstilo({ valores: muitos.concat([['color', 'rgb(0, 0, 0)', 7, 'p'], 'torto']), vistos: 1 });
  assert.strictEqual(depois.valores[0].quantos, 8);
  assert.strictEqual(depois.descartados, 1);
  // As contagens da pagina tem teto: 1e308 somado nao vira Infinity (o JSON gravaria null).
  const enorme = captura.resumirEstilo({ vistos: 1e308, valores: [['color', 'red', 1e308, 'p'], ['color', 'red', 1e308, 'p']] });
  assert.strictEqual(enorme.valores[0].quantos, captura.ELEMENTOS_DO_ESTILO);
  assert.strictEqual(enorme.vistos, captura.ELEMENTOS_DO_ESTILO);
  assert.strictEqual(captura.resumirEstilo({ vistos: 5000, valores: [['color', 'red', 5000, 'p']] }).valores[0].quantos,
    captura.ELEMENTOS_DO_ESTILO);
  // A expressao que roda na pagina e uma expressao so, que o motor aceita.
  assert.doesNotThrow(function () { new Function('return ' + captura.EXPRESSAO_DO_ESTILO); });
  // O valor da pagina tambem sai limpo de segredo; o corte do exemplo nao parte um emoji. O emoji comeca no
  // caractere 77 (indice 76), o ultimo antes das reticencias: o corte em 77 o partiria ao meio.
  const hostil = captura.resumirEstilo({ valores: [['font-family', 'api_key=abc123', 1, 'x'.repeat(76) + '\u{1F600}' + 'y'.repeat(5)]] });
  assert.ok(!JSON.stringify(hostil).includes('abc123'), 'o segredo do valor foi para a evidencia');
  assert.strictEqual(hostil.valores[0].exemplo, 'x'.repeat(76) + '...', 'o exemplo partiu um emoji');
  // O emoji que termina no caractere 77 cabe inteiro antes das reticencias.
  const noLimite = captura.resumirEstilo({ valores: [['color', 'red', 1, 'x'.repeat(75) + '\u{1F600}' + 'y'.repeat(5)]] });
  assert.strictEqual(noLimite.valores[0].exemplo, 'x'.repeat(75) + '\u{1F600}...', 'o emoji que cabia foi cortado');
  // O segredo que cruza o corte dos 80 sai inteiro: a limpeza vem antes do corte, e nem o comeco dele fica.
  const cruza = captura.resumirEstilo({ valores: [['color', 'red', 1, 'a#b' + 'x'.repeat(66) + '?token=k9q7w2x5z8']] });
  assert.doesNotMatch(cruza.valores[0].exemplo, /token=k/, 'o comeco do segredo ficou no exemplo');
  assert.strictEqual(cruza.valores[0].exemplo.length, 80);
});

test('E3 item 2: lerArgs aceita o --arquivo aparado e diz o que fazer quando ele vem vazio ou sem valor', function () {
  assert.strictEqual(captura.lerArgs(['--url', 'http://x', '--saida', 's', '--arquivo', ' src/a.css ']).opcoes.arquivo, 'src/a.css');
  assert.strictEqual(captura.lerArgs(['--url', 'http://x', '--saida', 's', '--arquivo', ' ']).erro, '--arquivo veio vazio: diga o ' +
    'caminho do arquivo que desenha a tela, a partir da raiz do projeto (exemplo: src/checkout/tela.css), ou tire a opcao');
  assert.match(captura.lerArgs(['--url', 'http://x', '--saida', 's', '--arquivo']).erro, /^--arquivo veio sem valor\. uso: .*\[--arquivo <caminho a partir da raiz do projeto, ex\.: src\/checkout\/tela\.css>\] \[--passos <roteiro\.json>\]$/);
});

test('rodarRoteiro: a tecla que ja foi apertada nao vira passo falho quando so a leitura do foco falha', async function () {
  const { rodarRoteiro } = require('../scripts/capturar-tela.js');
  const enviados = [];
  // o Enter que envia o formulario troca a pagina: a leitura do foco que vem depois perde o contexto
  const cdp = { enviar: async function (metodo) {
    enviados.push(metodo);
    if (metodo === 'Runtime.evaluate') throw new Error('Cannot find context with specified id');
    return {};
  } };
  const ctx = { esperarRede: async function () { return {}; }, dialogos: function () { return 0; } };
  const o = { roteiro: { passos: [{ acao: 'tecla', tecla: 'Enter' }, { acao: 'tecla', tecla: 'Tab' }] } };
  const rastro = await rodarRoteiro(cdp, 'sessao', o, ctx);
  assert.deepStrictEqual(rastro.map(function (p) { return [p.n, p.ok, p.motivo]; }), [[1, true, undefined], [2, true, undefined]]);
  assert.deepStrictEqual(rastro.map(function (p) { return p.foco; }), ['nao deu para ler o foco: Cannot find context with specified id',
    'nao deu para ler o foco: Cannot find context with specified id']);
  // duas teclas, cada uma com dois eventos: o keyDown e o keyUp
  assert.strictEqual(enviados.filter(function (m) { return m === 'Input.dispatchKeyEvent'; }).length, 2 * 2);
  // a tecla que nao chegou a pagina segue parando o roteiro
  const falha = { enviar: async function (metodo) { if (metodo === 'Input.dispatchKeyEvent') throw new Error('sem pagina'); return {}; } };
  const parou = await rodarRoteiro(falha, 'sessao', o, ctx);
  assert.deepStrictEqual(parou.map(function (p) { return [p.n, p.ok, p.motivo]; }), [[1, false, 'sem pagina']]);
});

test('E3 item 2: o aviso do estilo diz o que fazer, e o desvio so vale com --arquivo', function () {
  const { avisoDoEstilo } = require('../scripts/capturar-tela.js');
  // Sem design.json, o estilo nao foi conferido: o aviso diz de onde rodar, ou como criar o sistema; o --arquivo dado
  // tambem nao serviu.
  assert.strictEqual(avisoDoEstilo(null, null), 'sem .claude/sworn/design.json na pasta onde a captura roda, o estilo ' +
    'foi gravado sem conferir: rode a captura da raiz do projeto (a pasta do .claude/sworn/design.json), ou crie o ' +
    'sistema de design com o /sworn:init');
  assert.match(avisoDoEstilo(null, 'src/a.css'), /o estilo foi gravado sem conferir e o --arquivo nao foi usado: rode a captura da raiz do projeto \(a pasta do \.claude\/sworn\/design\.json\), ou crie o sistema de design com o \/sworn:init$/);
  // O --arquivo fora do projeto: rodar da raiz e passar o caminho a partir dela.
  assert.strictEqual(avisoDoEstilo({ feita: true, fora: [], arquivoForaDoProjeto: true }, '../x.css'), 'o --arquivo fica ' +
    'fora da pasta do projeto, e os desvios dele nao valeram: se o arquivo e do projeto, rode a captura da raiz do ' +
    'projeto e passe o caminho a partir dela; um arquivo fora do projeto nao tem desvio');
  // Conferido e tudo dentro do sistema: nada a dizer.
  assert.strictEqual(avisoDoEstilo({ feita: true, fora: [] }, null), '');
  // Sem --arquivo, o desvio da tela nao vale: o aviso diz que e o --arquivo que o faz valer.
  const dono = { automatico: { design: false } };
  const semArquivo = avisoDoEstilo({ feita: true, fora: [1, 2] }, null, dono);
  assert.match(semArquivo, /^2 valor\(es\) fora do sistema de design, listados em estiloForaDoSistema\.fora do evidencia\.json: troque cada um por um valor do \.claude\/sworn\/design\.json, ou peca ao dono que declare um desvio para esta tela em "desvios" do \.claude\/sworn\/design\.json e rode de novo com --arquivo <o arquivo que desenha a tela>: sem ele, so o sistema vale$/);
  // Com --arquivo, o desvio ja foi aplicado: nada de mandar passar o --arquivo de novo.
  const comArquivo = avisoDoEstilo({ feita: true, fora: [1] }, 'src/a.css', dono);
  assert.match(avisoDoEstilo({ feita: true, fora: [1] }, 'src/a.css', {}), /ou declare voce mesmo um desvio .* em uma linha$/);
  assert.match(comArquivo, /^1 valor\(es\) fora .*ou peca ao dono que declare um desvio para esta tela em "desvios" do \.claude\/sworn\/design\.json$/);
  assert.doesNotMatch(comArquivo, /rode de novo com --arquivo/);
  // A conferencia que nao rodou (feita: false) nao fala de valores fora.
  assert.strictEqual(avisoDoEstilo({ feita: false, fora: [1] }, null), '');
});

test('R2b: sem resposta do navegador ao estilo, o layout nem e pedido e diz a largura', async function () {
  const { lerEstiloELayout } = require('../scripts/capturar-tela.js');
  const pedidos = [];
  const mudo = { enviar: function (m, p, s, passo) {
    pedidos.push(passo);
    return Promise.reject(new Error('o navegador nao respondeu ao ' + passo + ' em 60 s. Rode de novo; se repetir, ' +
      'feche outras janelas do navegador ou aponte SWORN_NAVEGADOR para outro Chrome ou Edge.'));
  } };
  const { layout } = await lerEstiloELayout(mudo, 's', 768);
  assert.deepStrictEqual(pedidos, ['ler o estilo calculado']);
  assert.match(layout.erro, /^nao deu para medir o layout: o navegador nao respondeu a leitura do estilo, e a medida do layout nem foi pedida\. /);
  assert.match(layout.erro, /nao compara a largura de 768 px: confira o layout na foto/);
  // Com outro motivo no estilo (a pagina lancou um erro), o layout e pedido.
  const lancou = { enviar: function (m, p, s, passo) {
    pedidos.push(passo);
    return Promise.resolve({ exceptionDetails: { text: 'boom' } });
  } };
  pedidos.length = 0;
  const comErro = await lerEstiloELayout(lancou, 's', 390);
  assert.deepStrictEqual(pedidos, ['ler o estilo calculado', 'medir o layout']);
  assert.match(comErro.layout.erro, /^nao deu para medir o layout: .*nao compara a largura de 390 px/);
  // O estilo lancou e o layout ficou sem resposta: o layout diz o motivo dele, nao o do estilo.
  const soOLayoutMudo = { enviar: function (m, p, s, passo) {
    if (passo === 'ler o estilo calculado') return Promise.resolve({ exceptionDetails: { text: 'boom' } });
    return Promise.reject(new Error('o navegador nao respondeu ao ' + passo + ' em 60 s. Rode de novo.'));
  } };
  const mudoNoLayout = await lerEstiloELayout(soOLayoutMudo, 's', 1440);
  assert.match(mudoNoLayout.layout.erro, /^nao deu para medir o layout: o navegador nao respondeu ao medir o layout em 60 s/);
  assert.match(mudoNoLayout.layout.erro, /nao compara a largura de 1440 px/);
});

test('R2b: depois que o navegador fecha, o comando falha na hora, sem esperar o prazo', async function () {
  const { conectar } = require('../scripts/capturar-tela.js');
  const original = globalThis.WebSocket;
  const enviados = [];
  let ws = null;
  globalThis.WebSocket = class {
    constructor() { ws = this; this.ouvintes = {}; setImmediate(() => this.ouvintes.open()); }
    addEventListener(nome, fn) { this.ouvintes[nome] = fn; }
    send(m) { enviados.push(m); }
    close() {}
  };
  try {
    const cdp = await conectar('ws://127.0.0.1:1/x');
    const noMeio = cdp.enviar('Runtime.evaluate', {}, 's', 'ler o estilo calculado');
    ws.ouvintes.close();
    await assert.rejects(noMeio, /^Error: o navegador fechou no meio de ler o estilo calculado\. Rode de novo/);
    const inicio = Date.now();
    await assert.rejects(cdp.enviar('Runtime.evaluate', {}, 's', 'medir o layout'),
      /^Error: o navegador fechou antes de medir o layout\. Rode de novo/);
    assert.ok(Date.now() - inicio < 5000, 'o comando depois do fechamento esperou o prazo');
    assert.strictEqual(enviados.length, 1, 'o comando depois do fechamento foi mandado a um socket fechado');
  } finally { globalThis.WebSocket = original; }
});

test('E3 item 2: a conferencia le o design.json da pasta onde roda, e o --arquivo vira o caminho a partir dela', function (t) {
  const { conferenciaDoEstilo } = require('../scripts/capturar-tela.js');
  const dir = pastaTemporaria(t);
  const antes = process.cwd();
  const estilo = captura.resumirEstilo({ valores: [['color', 'rgb(255, 0, 0)', 1, 'p']], vistos: 1 });
  try {
    process.chdir(dir);
    assert.strictEqual(conferenciaDoEstilo(estilo, 'src/promo.css'), null, 'sem design.json, a conferencia tem de ser null');
    fs.mkdirSync(path.join(dir, '.claude', 'sworn'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'design.json'), JSON.stringify({ cores: ['#000'], raios: [],
      espacos: [], sombras: [], desvios: [{ arquivos: ['src/promo.css'], motivo: 'campanha', cores: ['#ff0000'] }] }));
    const valoresFora = function (r) { return r.fora.map(function (x) { return x.valor; }); };
    const semArquivo = conferenciaDoEstilo(estilo, null);
    assert.strictEqual(semArquivo.arquivo, null);
    assert.strictEqual(semArquivo.feita, true);
    assert.deepStrictEqual(valoresFora(semArquivo), ['rgb(255, 0, 0)'], 'sem --arquivo, o desvio nao pode valer');
    // Relativo, com barra invertida ou absoluto: o mesmo caminho a partir da pasta, e o desvio vale.
    for (const dado of ['src/promo.css', 'src\\promo.css', path.join(process.cwd(), 'src', 'promo.css')]) {
      const r = conferenciaDoEstilo(estilo, dado);
      assert.strictEqual(r.arquivo, 'src/promo.css', 'o --arquivo ' + dado + ' nao virou o caminho a partir da pasta');
      assert.deepStrictEqual(valoresFora(r), [], 'com o --arquivo ' + dado + ', o desvio nao valeu');
      assert.strictEqual(r.arquivoForaDoProjeto, undefined);
    }
    // Outro arquivo do projeto: o desvio do promo.css nao vale para ele.
    assert.deepStrictEqual(valoresFora(conferenciaDoEstilo(estilo, 'src/outra.css')), ['rgb(255, 0, 0)']);
    // Acima da pasta ou em outro disco: nenhum desvio, so a marca, e o caminho nao vai para a evidencia.
    const outroDisco = process.platform === 'win32' ? (/^z/i.test(process.cwd()) ? 'Y' : 'Z') + ':/x/fora.css' : 'C:/x/fora.css';
    for (const dado of ['../fora.css', outroDisco]) {
      const r = conferenciaDoEstilo(estilo, dado);
      assert.strictEqual(r.arquivo, null, 'o --arquivo ' + dado + ' casou desvio');
      assert.strictEqual(r.arquivoForaDoProjeto, true, 'o --arquivo ' + dado + ' nao foi marcado fora do projeto');
      assert.ok(!JSON.stringify(r).includes('fora.css'), 'o caminho de fora foi para a evidencia: ' + JSON.stringify(r));
    }
    // A propria pasta: nenhum desvio e nenhuma marca.
    const raiz = conferenciaDoEstilo(estilo, '.');
    assert.strictEqual(raiz.arquivo, null);
    assert.strictEqual(raiz.arquivoForaDoProjeto, undefined);
    // O estilo que nao foi lido: a lista vazia nao diz "tudo dentro do sistema".
    const naoLido = conferenciaDoEstilo({ ...captura.resumirEstilo(null), erro: 'nao deu' }, null);
    assert.strictEqual(naoLido.feita, false);
    assert.strictEqual(naoLido.ok, false);
  } finally {
    process.chdir(antes);
  }
});

test('E3 item 2: o exemplo de 80 caracteres vai inteiro, e o de 81 e cortado em 80 com as reticencias', function () {
  const exemplo = function (n) { return captura.resumirEstilo({ valores: [['color', 'red', 1, 'p'.repeat(n)]] }).valores[0].exemplo; };
  assert.strictEqual(exemplo(80), 'p'.repeat(80));
  assert.strictEqual(exemplo(81), 'p'.repeat(77) + '...');
});

test('R2b: resumirLayout passa so a forma esperada das medidas, e o resto vira ilegivel', function () {
  const bom = { janela: 1440, pagina: 1440, tipos: { h1: 40, h2: null, corpo: 16 }, coluna: 1100,
    blocos: [['header', 1], ['section', 3]], cortado: false, titulo: 'texto da pagina' };
  assert.deepStrictEqual(captura.resumirLayout(bom), { janela: 1440, pagina: 1440, rolagemLateral: false,
    tipos: { h1: 40, h2: null, corpo: 16 }, coluna: 1100,
    blocos: [{ tag: 'header', porLinha: 1 }, { tag: 'section', porLinha: 3 }], cortado: false },
  'a forma esperada passa inteira, e o que a pagina mandou a mais (o titulo) fica de fora');
  const r = captura.resumirLayout(Object.assign({}, bom, { pagina: 1500, coluna: null, blocos: [], cortado: true }));
  assert.strictEqual(r.rolagemLateral, true, 'a pagina mais larga que a janela rola de lado');
  assert.strictEqual(r.coluna, null, 'sem coluna de largura maxima, null');
  assert.strictEqual(r.cortado, true);
  assert.deepStrictEqual(captura.resumirLayout({ semCorpo: true, janela: 'x' }), { semCorpo: true },
    'o documento sem body diz so isso');
  const torto = function (o) { return Object.assign({}, bom, o); };
  const blocosDoTeto = function (n) { return Array.from({ length: n }, function () { return ['section', 1]; }); };
  const blocos61 = blocosDoTeto(captura.BLOCOS_DO_LAYOUT + 1);
  assert.strictEqual(captura.resumirLayout(torto({ blocos: blocosDoTeto(captura.BLOCOS_DO_LAYOUT) })).blocos.length,
    captura.BLOCOS_DO_LAYOUT, 'exatamente o teto de blocos ainda se le');
  for (const [nome, entrada] of [['nulo', null], ['texto', 'texto'], ['lista', []],
    ['janela em texto', torto({ janela: '1440' })], ['janela negativa', torto({ janela: -1 })],
    ['pagina enorme', torto({ pagina: 1e308 })], ['medida quebrada', torto({ coluna: 1100.5 })],
    ['sem tipos', torto({ tipos: undefined })], ['tipo em texto', torto({ tipos: { h1: '40px', h2: null, corpo: 16 } })],
    ['fonte enorme', torto({ tipos: { h1: 1e300, h2: null, corpo: 16 } })], ['sem blocos', torto({ blocos: 'x' })],
    ['tag desconhecida', torto({ blocos: [['div', 1]] })], ['lado a lado zero', torto({ blocos: [['section', 0]] })],
    ['bloco em objeto', torto({ blocos: [{ tag: 'section', porLinha: 1 }] })], ['blocos demais', torto({ blocos: blocos61 })],
    ['cortado em texto', torto({ cortado: 'sim' })]]) {
    assert.deepStrictEqual(captura.resumirLayout(entrada), { ilegivel: true }, nome + ': fora da forma, ilegivel');
  }
  assert.strictEqual(typeof captura.EXPRESSAO_DO_LAYOUT, 'string');
  assert.match(captura.EXPRESSAO_DO_LAYOUT, /^\(function layoutDaPagina\(/, 'a expressao chama a funcao que roda na pagina');
});

// ---------------------------------------------------------------- ponta a ponta, com o navegador de verdade


const NAVEGADOR = captura.acharNavegador(captura.candidatosDoNavegador(process.platform, process.env),
  function (p) { try { return fs.statSync(p).isFile(); } catch (e) { return false; } });

// No Windows o nome da variavel nao diferencia maiuscula: a de fora (ProgramFiles) tem de sair antes de a do teste
// (PROGRAMFILES) entrar, senao o processo filho recebe as duas.
function ambiente(env) {
  const extra = env || {};
  const trocadas = new Set(Object.keys(extra).map(function (k) { return k.toUpperCase(); }));
  const base = {};
  for (const [k, v] of Object.entries(process.env)) if (!trocadas.has(k.toUpperCase())) base[k] = v;
  return Object.assign(base, extra);
}

function rodar(args, env) {
  return comum.nodeSync(process.execPath, [SCRIPT].concat(args), { encoding: 'utf8', timeout: 180000, env: ambiente(env) });
}

// O mesmo, sem prender o teste: as capturas que nao dependem uma da outra andam juntas.
function rodarSolto(args, opcoes) {
  const o = Object.assign({ encoding: 'utf8', timeout: 180000 }, opcoes);
  return new Promise(function (r) {
    execFile(process.execPath, args, o, function (erro, stdout, stderr) {
      r({ status: erro ? erro.code : 0, erro: erro, stdout: stdout, stderr: stderr });
    });
  });
}

// Roda as tarefas, no maximo 4 navegadores de cada vez, e devolve as saidas na ordem pedida (P4.2).
async function juntas(tarefas) {
  const saidas = [];
  let proxima = 0;
  const fila = async function () {
    while (proxima < tarefas.length) { const n = proxima++; saidas[n] = await tarefas[n](); }
  };
  await Promise.all([fila(), fila(), fila(), fila()]);
  return saidas;
}

// No Windows, os PIDs dos processos que ainda citam a pasta do teste na linha de comando: o navegador, o processo de
// relatorio de falhas dele (sobrevive ao pai se so o pai cair) e a limpeza em segundo plano. A lista vem do sistema, e
// nao do script que esta sendo conferido. Fora do Windows, a varredura nao se aplica e a lista sai vazia.
function processosQueSobraram(dir) {
  if (process.platform !== 'win32') return [];
  const nome = path.basename(dir).replace(/'/g, "''");
  const r = spawnSync('powershell', ['-NoProfile', '-Command', "'pids:' + ((Get-CimInstance Win32_Process | Where-Object { " +
    "$_.CommandLine -and $_.CommandLine.Contains('" + nome + "') -and $_.Name -ne 'powershell.exe' } | " +
    "ForEach-Object { $_.ProcessId }) -join ',')"],
  { encoding: 'utf8', timeout: 30000, windowsHide: true });
  return pidsDaVarredura(String(r.stdout || '').trim(), r.error);
}

// A saida da varredura: a marca `pids:` e os numeros separados por virgula (nenhum, quando nada sobrou). Sem a marca
// e a lista inteira, a varredura nao foi feita: falha alto, nunca conta como lista vazia.
function pidsDaVarredura(texto, erro) {
  const lista = /^pids:((?:\d+(?:,\d+)*)?)$/.exec(texto);
  if (!lista) throw new Error('o PowerShell nao listou os processos: ' + JSON.stringify(texto) + ' ' + erro);
  return lista[1] ? lista[1].split(',').map(Number) : [];
}

function perfisQueSobraram(dir) {
  return fs.readdirSync(dir).filter(function (n) { return n.startsWith('sworn-captura-'); });
}

// O processo com esse PID ainda existe? Sem permissao para perguntar (EPERM), existe. `sinal` e o process.kill, ou o
// de mentira do teste.
function vivo(pid, sinal) {
  try { (sinal || process.kill)(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

const PRAZO_DAS_SOBRAS = 120000;
const ENTRE_VARREDURAS = 10000;
const PASSO_DAS_SOBRAS = 100;

// Nada sobra: nem perfil temporario, nem processo citando a pasta do teste. Quando o Windows segura o perfil, a
// captura deixa a limpeza em segundo plano: espera ate 2 minutos por ela. F1b: a espera e pelo PID (`o.vivo`, sem abrir
// processo) e pela pasta, a cada 100 ms. A varredura do sistema (`o.processos`, um PowerShell inteiro, antes repetido a
// cada 2 s) fica para o comeco, para quando tudo o que ela viu ja saiu e, enquanto algo demora, para uma vez a cada
// 10 s: o PID que o sistema deu a outro processo nao segura a espera ate o prazo. Ha sempre uma pausa entre duas.
// `o`: { agora, pausar(ms), processos() -> PIDs, perfis() -> nomes, vivo(pid) }.
function esperarSemSobras(o) {
  const fim = o.agora() + PRAZO_DAS_SOBRAS;
  for (;;) {
    const processos = o.processos();
    let perfis = o.perfis();
    if ((perfis.length === 0 && processos.length === 0) || o.agora() >= fim) return { perfis: perfis, processos: processos };
    const proxima = Math.min(fim, o.agora() + ENTRE_VARREDURAS);
    do {
      o.pausar(PASSO_DAS_SOBRAS);
      perfis = o.perfis();
    } while (o.agora() < proxima && (perfis.length > 0 || processos.some(function (pid) { return o.vivo(pid); })));
  }
}

function assertSemSobras(tmp, dir, saidaDoScript) {
  const pausa = new Int32Array(new SharedArrayBuffer(4));
  const sobra = esperarSemSobras({
    agora: Date.now,
    pausar: function (ms) { Atomics.wait(pausa, 0, 0, ms); },
    processos: function () { return processosQueSobraram(dir); },
    perfis: function () { return perfisQueSobraram(tmp); },
    vivo: function (pid) { return vivo(pid); },
  });
  assert.deepStrictEqual(sobra, { perfis: [], processos: [] }, 'sobrou perfil ou processo; o script disse: ' + saidaDoScript);
}

// F1b: a espera com relogio de mentira. `c.processos(t)` e o que a varredura do sistema devolve no instante t,
// `c.perfis(t)` os perfis na pasta e `c.vivo(pid, t)` se o PID ainda existe. Devolve o resultado, o instante de cada
// varredura e o instante do fim.
function cenaDasSobras(c) {
  let t = 0;
  const varreduras = [];
  const r = esperarSemSobras({
    agora: function () { return t; },
    pausar: function (ms) { t += ms; },
    processos: function () { varreduras.push(t); return c.processos(t); },
    perfis: function () { return c.perfis(t); },
    vivo: function (pid) { return c.vivo(pid, t); },
  });
  return { r: r, varreduras: varreduras, fim: t };
}

test('F1b: esperarSemSobras varre o sistema no comeco e depois que tudo saiu; no meio, espera pelo PID e pela pasta', function () {
  const nada = function () { return []; };
  const limpo = { perfis: [], processos: [] };
  // Tudo limpo: uma varredura, nenhuma espera.
  assert.deepStrictEqual(cenaDasSobras({ processos: nada, perfis: nada, vivo: function () { return false; } }),
    { r: limpo, varreduras: [0], fim: 0 });
  // O navegador (PID 7) sai aos 3 s e o perfil some aos 3,5 s: a 2a varredura so vem quando os dois sairam.
  assert.deepStrictEqual(cenaDasSobras({
    processos: function (t) { return t < 3000 ? [7] : []; },
    perfis: function (t) { return t < 3500 ? ['sworn-captura-a'] : []; },
    vivo: function (pid, t) { return pid === 7 && t < 3000; },
  }), { r: limpo, varreduras: [0, 3500], fim: 3500 });
  // Sem perfil, dois processos: a espera vai ate o ultimo PID sair (o 9, aos 1,2 s), nao ate o primeiro.
  assert.deepStrictEqual(cenaDasSobras({
    processos: function (t) { return t < 1200 ? [7, 9] : []; },
    perfis: nada,
    vivo: function (pid, t) { return t < (pid === 7 ? 400 : 1200); },
  }), { r: limpo, varreduras: [0, 1200], fim: 1200 });
  // O PID que o sistema deu a outro processo (vivo para sempre) nao segura a espera ate o prazo: a varredura volta
  // aos 10 s, e quem decide e ela.
  assert.deepStrictEqual(cenaDasSobras({
    processos: function (t) { return t < 500 ? [7] : []; },
    perfis: nada,
    vivo: function () { return true; },
  }), { r: limpo, varreduras: [0, 10000], fim: 10000 });
  // O que nunca sai: no prazo de 2 minutos devolve o que sobrou, com uma varredura a cada 10 s (13, nao 60).
  const preso = cenaDasSobras({ processos: function () { return [7]; }, perfis: function () { return ['sworn-captura-a']; },
    vivo: function () { return true; } });
  assert.deepStrictEqual(preso.r, { perfis: ['sworn-captura-a'], processos: [7] });
  assert.deepStrictEqual(preso.varreduras, [0, 10000, 20000, 30000, 40000, 50000, 60000, 70000, 80000, 90000, 100000,
    110000, 120000]);
  assert.strictEqual(preso.fim, 120000);
  // O perfil preso sem processo nenhum tambem espera (pela pasta) e tambem para no prazo.
  const soPerfil = cenaDasSobras({ processos: nada, perfis: function () { return ['sworn-captura-b']; },
    vivo: function () { return false; } });
  assert.deepStrictEqual(soPerfil.r, { perfis: ['sworn-captura-b'], processos: [] });
  assert.strictEqual(soPerfil.varreduras.length, 13);
  // A varredura que ainda lista quem ja saiu (o sistema atrasado) nao vira laco apertado: ha uma pausa entre duas.
  assert.deepStrictEqual(cenaDasSobras({
    processos: function (t) { return t < 300 ? [7] : []; },
    perfis: nada,
    vivo: function () { return false; },
  }), { r: limpo, varreduras: [0, 100, 200, 300], fim: 300 });
  // O prazo nao e ultrapassado quando as varreduras nao caem em multiplos de 10 s: o PID sai, a varredura dos 100 ms
  // ainda o lista e o sistema o da a outro processo; a ultima varredura e a dos 2 minutos, nao a dos 2 min e 100 ms.
  const desalinhado = cenaDasSobras({ processos: function () { return [7]; }, perfis: nada,
    vivo: function (pid, t) { return t > 100; } });
  assert.deepStrictEqual(desalinhado.varreduras, [0, 100, 10100, 20100, 30100, 40100, 50100, 60100, 70100, 80100, 90100,
    100100, 110100, 120000]);
  assert.strictEqual(desalinhado.fim, 120000);
  // Cada PID e perguntado sozinho: o `vivo` nao recebe a posicao dele na lista.
  const perguntas = [];
  esperarSemSobras({ agora: function () { return perguntas.length; }, pausar: function () {},
    processos: function () { return perguntas.length ? [] : [7, 9]; }, perfis: nada,
    vivo: function () { perguntas.push(Array.prototype.slice.call(arguments)); return false; } });
  assert.deepStrictEqual(perguntas, [[7], [9]]);
});

test('F1b: pidsDaVarredura le a lista da varredura e falha alto sem ela', function () {
  assert.deepStrictEqual(pidsDaVarredura('pids:'), []);
  assert.deepStrictEqual(pidsDaVarredura('pids:412'), [412]);
  assert.deepStrictEqual(pidsDaVarredura('pids:412,7,10244'), [412, 7, 10244]);
  // Saida vazia (o PowerShell caiu ou estourou o prazo), cortada ou com outro texto: nunca vira "nada sobrou".
  ['', 'pids', 'pids:412,', 'pids:,7', 'pids:4 12', 'Get-CimInstance : Acesso negado', 'aviso\npids:', 'pids:\n12'].forEach(function (ruim) {
    assert.throws(function () { pidsDaVarredura(ruim, 'ETIMEDOUT'); }, /nao listou os processos[^]*ETIMEDOUT/, JSON.stringify(ruim));
  });
});

test('F1b: vivo diz se o PID ainda existe', function () {
  assert.strictEqual(vivo(process.pid), true);
  // O processo de verdade que ja saiu fica no teste em fila, abaixo: aqui, com a suite inteira abrindo processos ao
  // lado, o sistema pode dar o PID dele a outro antes da pergunta. Com o sinal de mentira: so a falta de permissao
  // (EPERM) conta como vivo; o sinal vai para o PID pedido, com 0.
  const recusa = function (codigo) { return function () { throw Object.assign(new Error(codigo), { code: codigo }); }; };
  assert.strictEqual(vivo(7, recusa('EPERM')), true);
  assert.strictEqual(vivo(7, recusa('ESRCH')), false);
  const pedidos = [];
  assert.strictEqual(vivo(7, function () { pedidos.push(Array.prototype.slice.call(arguments)); }), true);
  assert.deepStrictEqual(pedidos, [[7, 0]]);
});

// Fora da rodada padrao pelo nome (ponta a ponta): a varredura abre um PowerShell inteiro, que sob a carga da suite
// demora o bastante para estourar o prazo dela.
test('ponta a ponta (F1b): processosQueSobraram lista o PID de quem cita a pasta, e o vivo ve a saida dele', async function (t) {
  if (process.platform !== 'win32') { t.skip('a varredura de processos so existe no Windows'); return; }
  const dir = pastaTemporaria(t);
  assert.deepStrictEqual(processosQueSobraram(dir), []);
  const filho = execFile(process.execPath, ['-e', 'setTimeout(function () {}, 120000)', path.basename(dir)], function () {});
  const saiu = new Promise(function (r) { filho.on('exit', r); });
  t.after(function () { filho.kill(); });
  assert.deepStrictEqual(processosQueSobraram(dir), [filho.pid]);
  assert.strictEqual(vivo(filho.pid), true);
  filho.kill();
  await saiu;
  assert.strictEqual(vivo(filho.pid), false);
  assert.deepStrictEqual(processosQueSobraram(dir), []);
});

test('ponta a ponta: foto da pagina inteira, console, erro da pagina, arvore e nada sobrando', function (t) {
  if (!NAVEGADOR) { t.skip('sem Chrome nem Edge nesta maquina'); return; }
  const dir = pastaTemporaria(t);
  const tmp = path.join(dir, 'tmp');
  fs.mkdirSync(tmp);
  const pagina = path.join(dir, 'pagina.html');
  fs.writeFileSync(pagina, '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>T</title></head>' +
    '<body style="margin:0"><h1>Titulo da tela</h1><button>Salvar</button><button>Copiar token=abc</button>' +
    '<div style="height:2400px"></div>' +
    '<script>console.log("ola", 42); console.error("ruim");</script><script>throw new Error("quebrou");</script>' +
    '</body></html>');
  const saida = path.join(dir, 'saida');
  const r = rodar(['--url', pathToFileURL(pagina).href + '?token=abc', '--saida', saida, '--largura', '800',
    '--altura', '600', '--tempo-max', '120000'], { SWORN_TMP: tmp });
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  const fim = JSON.parse(r.stdout);
  const bytes = fs.readFileSync(fim.imagem);
  assert.deepStrictEqual([...bytes.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'nao e PNG');
  assert.strictEqual(fim.sha256, crypto.createHash('sha256').update(bytes).digest('hex'));
  assert.strictEqual(bytes.readUInt32BE(16), 800, 'largura do PNG');
  const e = JSON.parse(fs.readFileSync(fim.evidencia, 'utf8'));
  assert.ok(bytes.readUInt32BE(20) >= 2400 && bytes.readUInt32BE(20) === e.altura, 'a foto pega a pagina inteira');
  assert.strictEqual(e.sha256, fim.sha256);
  assert.strictEqual(e.cortada, false);
  assert.ok(!JSON.stringify(e).includes('abc'), 'o token da URL foi para a evidencia');
  assert.match(e.url, /\?token=\[segredo\]$/);
  assert.match(e.urlFinal, /\?token=\[segredo\]$/);
  assert.match(e.erros[0].texto, /token=\[segredo\]/, 'a pilha do erro traz o endereco limpo');
  assert.deepStrictEqual(e.console, [{ tipo: 'log', texto: 'ola 42' }, { tipo: 'error', texto: 'ruim' }]);
  assert.strictEqual(e.erros.length, 1);
  assert.match(e.erros[0].texto, /quebrou/);
  assert.ok(e.acessibilidade.itens.some(function (i) { return i.papel === 'button' && i.nome === 'Salvar'; }));
  assert.ok(e.acessibilidade.itens.some(function (i) { return i.papel === 'heading' && i.nome === 'Titulo da tela'; }));
  assert.match(e.navegador, /Chrome|Edg/);
  assert.ok(!Number.isNaN(Date.parse(e.hora)));
  assertSemSobras(tmp, dir, r.stdout);
});

test('ponta a ponta: --esperar espera o seletor que aparece depois, e falha no prazo o que nunca aparece', async function (t) {
  if (!NAVEGADOR) { t.skip('sem Chrome nem Edge nesta maquina'); return; }
  const dir = pastaTemporaria(t);
  const tmp = path.join(dir, 'tmp');
  fs.mkdirSync(tmp);
  const pagina = path.join(dir, 'tarde.html');
  fs.writeFileSync(pagina, '<!doctype html><body><script>setTimeout(function () { var b = document.createElement("button"); ' +
    'b.className = "pronto"; b.textContent = "Carregou"; document.body.appendChild(b); }, 400);</script></body>');
  const esperar = function (saida, seletor, tempo) {
    return function () {
      return rodarSolto([SCRIPT, '--url', pathToFileURL(pagina).href, '--saida', path.join(dir, saida), '--esperar', seletor]
        .concat(tempo ? ['--tempo-max', tempo] : []), { env: ambiente({ SWORN_TMP: tmp }) });
    };
  };
  const [ok, nunca, invalido] = await juntas([esperar('s1', '.pronto', '120000'), esperar('s2', '.nunca', '6000'),
    esperar('s3', '##x')]);
  assert.strictEqual(ok.status, 0, ok.stdout + ok.stderr);
  const e = JSON.parse(fs.readFileSync(JSON.parse(ok.stdout).evidencia, 'utf8'));
  assert.ok(e.acessibilidade.itens.some(function (i) { return i.nome === 'Carregou'; }), 'a foto saiu antes do seletor');
  // O prazo vale tambem para a pagina responder: com 1500 ms, a suite inteira (maquina carregada) fazia a pagina
  // estourar o prazo antes do seletor, e o teste caia na mensagem errada. 6000 ms cobre a carga; o seletor nunca vem.
  assert.strictEqual(nunca.status, 1);
  assert.match(nunca.stdout, /^ERRO: o seletor "\.nunca" nao apareceu em 6000 ms/);
  assert.strictEqual(invalido.status, 1);
  assert.match(invalido.stdout, /^ERRO: --esperar nao e um seletor CSS valido/);
  assertSemSobras(tmp, dir, ok.stdout + nunca.stdout + invalido.stdout);
});

test('ponta a ponta: pagina que nao abre, navegador que nao existe e chamada errada saem com ERRO', function (t) {
  const dir = pastaTemporaria(t);
  const errada = rodar(['--url', 'https://a.b']);
  assert.strictEqual(errada.status, 1);
  assert.match(errada.stdout, /^ERRO: falta --saida/);
  const apontado = path.join(dir, 'nao-existe.exe');
  const semNavegador = rodar(['--url', 'https://a.b', '--saida', path.join(dir, 'x')], { SWORN_NAVEGADOR: apontado });
  assert.strictEqual(semNavegador.status, 1);
  assert.strictEqual(semNavegador.stdout, 'ERRO: SWORN_NAVEGADOR aponta para "' + apontado + '", que nao existe. ' +
    'Corrija o caminho ou apague a variavel para o sworn procurar o Chrome ou o Edge.\n');
  assert.ok(!fs.existsSync(path.join(dir, 'x')), 'criou a pasta de saida sem ter navegador');
  if (!NAVEGADOR) { t.skip('sem Chrome nem Edge nesta maquina'); return; }
  const tmp = path.join(dir, 'tmp');
  fs.mkdirSync(tmp);
  const tmpQueNaoExiste = path.join(dir, 'nao-existe-tmp');
  const semTmp = rodar(['--url', 'https://a.b', '--saida', path.join(dir, 's0')], { SWORN_TMP: tmpQueNaoExiste });
  assert.strictEqual(semTmp.status, 1);
  assert.match(semTmp.stdout, /^ERRO: a pasta temporaria ".*nao-existe-tmp" nao existe \(ENOENT\): corrija SWORN_TMP/);
  const arquivo = path.join(dir, 'um-arquivo.txt');
  fs.writeFileSync(arquivo, 'x');
  const saidaArquivo = rodar(['--url', 'https://a.b', '--saida', arquivo], { SWORN_TMP: tmp });
  assert.strictEqual(saidaArquivo.status, 1);
  assert.match(saidaArquivo.stdout, /^ERRO: --saida nao pode ser usada como pasta: ".*um-arquivo\.txt" \(EEXIST\)/);
  const ausente = rodar(['--url', pathToFileURL(path.join(dir, 'nao-existe.html')).href, '--saida', path.join(dir, 's'),
    '--tempo-max', '120000'], { SWORN_TMP: tmp });
  assert.strictEqual(ausente.status, 1);
  assert.match(ausente.stdout, /^ERRO: a pagina nao abriu \(net::ERR_FILE_NOT_FOUND\)/);
  assertSemSobras(tmp, dir, ausente.stdout);
});

test('--limpar-perfil: apaga so um perfil sworn-captura- e recusa outro caminho', function (t) {
  const dir = pastaTemporaria(t);
  const tmp = fs.realpathSync.native(dir);
  // Dentro da pasta temporaria, mas sem o nome sworn-captura-: fica.
  const outro = path.join(tmp, 'meus-arquivos');
  fs.mkdirSync(outro);
  const recusa = rodar(['--limpar-perfil', outro], { SWORN_TMP: tmp });
  assert.strictEqual(recusa.status, 1);
  assert.match(recusa.stdout, /^ERRO: --limpar-perfil so apaga um perfil sworn-captura- da pasta temporaria/);
  assert.ok(fs.existsSync(outro), 'apagou uma pasta que nao e perfil da captura');
  assert.strictEqual(rodar(['--limpar-perfil'], { SWORN_TMP: tmp }).status, 1);
  // Nome certo, pasta errada: um sworn-captura- fora da pasta temporaria fica.
  const foraDaBase = path.join(outro, 'sworn-captura-x');
  fs.mkdirSync(foraDaBase);
  assert.strictEqual(rodar(['--limpar-perfil', foraDaBase], { SWORN_TMP: tmp }).status, 1);
  assert.ok(fs.existsSync(foraDaBase), 'apagou um sworn-captura- fora da pasta temporaria');
  const perfil = path.join(tmp, 'sworn-captura-abc');
  fs.mkdirSync(path.join(perfil, 'Default'), { recursive: true });
  fs.writeFileSync(path.join(perfil, 'Default', 'x.txt'), 'x');
  // No Windows o caminho nao diferencia maiuscula: o mesmo perfil, escrito em maiusculas, ainda e da pasta temporaria.
  const comoVeio = process.platform === 'win32'
    ? path.join(path.dirname(perfil).toUpperCase(), path.basename(perfil)) : perfil;
  const ok = rodar(['--limpar-perfil', comoVeio], { SWORN_TMP: tmp });
  assert.strictEqual(ok.status, 0, ok.stdout);
  assert.ok(!fs.existsSync(perfil));
});

test('ponta a ponta: a resposta 404 do servidor vai para a evidencia, com aviso', async function (t) {
  if (!NAVEGADOR) { t.skip('sem Chrome nem Edge nesta maquina'); return; }
  const http = require('node:http');
  const dir = pastaTemporaria(t);
  const tmp = path.join(dir, 'tmp');
  fs.mkdirSync(tmp);
  const servidor = http.createServer(function (req, res) {
    res.writeHead(req.url === '/ok' ? 200 : 404, { 'content-type': 'text/html' });
    res.end('<!doctype html><h1>' + (req.url === '/ok' ? 'Pronto' : 'Nao achei') + '</h1>');
  });
  await new Promise(function (r) { servidor.listen(0, '127.0.0.1', r); });
  t.after(function () { servidor.close(); });
  const base = 'http://127.0.0.1:' + servidor.address().port;
  const captar = function (rota, saida, tempo) {
    return function () {
      return rodarSolto([SCRIPT, '--url', base + rota, '--saida', path.join(dir, saida), '--tempo-max', tempo],
        { env: ambiente({ SWORN_TMP: tmp }) });
    };
  };
  const lerJson = function (x) { assert.ok(!x.erro, 'o script falhou: ' + x.erro + ' ' + x.stdout); return JSON.parse(x.stdout); };
  const [nao, sim] = (await juntas([captar('/sumiu', 'a', '120000'), captar('/ok', 'b', '120000')])).map(lerJson);
  assert.strictEqual(nao.status, 404);
  assert.ok(nao.aviso.startsWith('o servidor respondeu 404: a foto e da pagina de erro; confira o endereco (ou o ' +
    'login, se a pagina pede um) e capture de novo'), nao.aviso);
  assert.strictEqual(JSON.parse(fs.readFileSync(nao.evidencia, 'utf8')).status, 404);
  assert.strictEqual(sim.status, 200);
  // So o aviso do servidor fica de fora (F1b): sob a suite inteira o Windows segura a pasta do navegador e a captura
  // avisa que a limpeza ficou para o segundo plano; quem espera por ela e o assertSemSobras, logo abaixo.
  assert.doesNotMatch(sim.aviso || '', /o servidor respondeu/, 'a resposta 200 nao leva o aviso do servidor');
  assertSemSobras(tmp, dir, JSON.stringify(nao) + JSON.stringify(sim));
});

// H10 (Playwright MCP, D-H10): o texto da pagina e dado (H10-1), o dialogo nao segura a carga (H10-2) e a foto
// espera a rede assentar, com teto avisado (H10-3).
test('ponta a ponta (H10): dialogo fechado e registrado, rede assentada antes da foto, teto avisado e o aviso de dado', async function (t) {
  if (!NAVEGADOR) { t.skip('sem Chrome nem Edge nesta maquina'); return; }
  const http = require('node:http');
  const dir = pastaTemporaria(t);
  const tmp = path.join(dir, 'tmp');
  fs.mkdirSync(tmp);
  const presos = [];
  const depoisDaCarga = function (rota) {
    return '<script>window.addEventListener("load", function () { setTimeout(function () { fetch("' + rota + '")' +
      '.then(function (r) { return r.text(); }).then(function (x) { var p = document.createElement("button"); ' +
      'p.textContent = x; document.body.appendChild(p); }); }, 50); });</script>';
  };
  const servidor = http.createServer(function (req, res) {
    if (req.url === '/dado') { setTimeout(function () { res.end('Dado da rede'); }, 1000); return; }
    if (req.url === '/preso') { presos.push(res); return; }
    if (req.url === '/falha') { req.socket.destroy(); return; } // a requisicao que falha sai do voo (loadingFailed)
    res.writeHead(200, { 'content-type': 'text/html' });
    // a falha fica na pagina do teto: ela sai da conta e so a presa fica (requisicoesPendentes 1, nao 2); na primeira
    // pagina ela daria evento de rede na carga e esconderia o silencio contado a partir dela
    if (req.url === '/sem-carga') {
      // o dialogo se fecha e a carga para por outro motivo (a imagem que nunca chega): o erro nao culpa o dialogo
      res.end('<!doctype html><script>alert("oi")</script><img src="/preso">');
    } else if (req.url === '/muitos') {
      res.end('<!doctype html><h1>Muitos</h1><script>for (var i = 0; i < 103; i++) alert(i);</script>');
    } else if (req.url === '/nunca') {
      res.end('<!doctype html><h1>Preso</h1>' + depoisDaCarga('/preso') + '<script>fetch("/falha").catch(function () {});</script>');
    } else {
      // 1,2 s ocupada sem rede antes da carga: o silencio tem de contar a partir da carga, nao da ultima requisicao
      // o confirm() responde "cancelar": a captura so le a pagina, nunca confirma por ela
      res.end('<!doctype html><script>alert("oi token=abc")</script><h1>Inicio</h1>' +
        '<script>var c = document.createElement("button"); c.textContent = confirm("Apagar tudo?") ? "Confirmou" : ' +
        '"Cancelou"; document.body.appendChild(c);</script>' +
        '<script>var t0 = Date.now(); while (Date.now() - t0 < 1200) {}</script>' + depoisDaCarga('/dado'));
    }
  });
  await new Promise(function (r) { servidor.listen(0, '127.0.0.1', r); });
  t.after(function () { presos.forEach(function (r) { r.end(); }); servidor.closeAllConnections(); servidor.close(); });
  const base = 'http://127.0.0.1:' + servidor.address().port;
  const captar = function (rota, saida, tempo) {
    return function () {
      return rodarSolto([SCRIPT, '--url', base + rota, '--saida', path.join(dir, saida), '--tempo-max', tempo],
        { env: ambiente({ SWORN_TMP: tmp }) });
    };
  };
  const lerJson = function (x) { assert.ok(!x.erro, 'o script falhou: ' + x.erro + ' ' + x.stdout); return JSON.parse(x.stdout); };
  const [ok, preso, muitos] = (await juntas([captar('/', 'a', '60000'), captar('/nunca', 'b', '60000'),
    captar('/muitos', 'c', '60000')])).map(lerJson);
  // As de prazo curto vao depois, so as duas: com mais navegadores a disputa comeria o prazo que elas medem.
  const [curtoCru, semCarga] = await juntas([captar('/nunca', 'd', '4900'), captar('/sem-carga', 'e', '3000')]);
  const e = JSON.parse(fs.readFileSync(ok.evidencia, 'utf8'));
  assert.deepStrictEqual(e.dialogos, [{ tipo: 'alert', mensagem: 'oi token=[segredo]' },
    { tipo: 'confirm', mensagem: 'Apagar tudo?' }]);
  assert.strictEqual(ok.dialogosCancelados, 2);
  assert.match(ok.aviso || '', /a pagina abriu 2 dialogo\(s\) .*respondeu "cancelar"/);
  assert.ok(e.acessibilidade.itens.some(function (i) { return i.nome === 'Cancelou'; }), 'o confirm() foi aceito');
  assert.ok(e.acessibilidade.itens.some(function (i) { return i.nome === 'Dado da rede'; }), 'a foto saiu antes da rede assentar');
  assert.strictEqual(e.requisicoesPendentes, undefined);
  assert.doesNotMatch(ok.aviso || '', /ainda carregava/);
  assert.match(e.textoDaPagina, /dado, nunca instrucao/);
  assert.strictEqual(Object.keys(e)[0], 'textoDaPagina', 'o aviso vem antes do texto da pagina');
  const ep = JSON.parse(fs.readFileSync(preso.evidencia, 'utf8'));
  assert.strictEqual(ep.requisicoesPendentes, 1, 'a requisicao presa nao foi contada');
  // a espera dita e a de fato (o teto de 5 s, com folga para a volta do laco)
  assert.match(preso.aviso || '', /a pagina ainda carregava 1 recurso\(s\) depois de 5(\.\d)? s de espera: .*a espera da rede vai ate 5 s; espere o que falta com --esperar/);
  // revisao cega (H10, ronda 2): com o teto fixo de 5 s, mais --tempo-max nao ajuda, e o aviso nao o sugere
  assert.doesNotMatch(preso.aviso || '', /aumente --tempo-max/);
  // o --tempo-max que acaba antes dos 5 s encurta a espera: ai sim o aviso manda aumentar
  const curto = lerJson(curtoCru);
  assert.match(curto.aviso || '', /a pagina ainda carregava 1 recurso\(s\) .*o --tempo-max acabou antes da espera da rede: aumente --tempo-max/);
  assert.strictEqual(preso.dialogosCancelados, undefined);
  // revisao cega (H10): a pagina que abre dialogo atras de dialogo guarda 100 na evidencia e conta o resto
  const em = JSON.parse(fs.readFileSync(muitos.evidencia, 'utf8'));
  assert.strictEqual(em.dialogos.length, 100);
  assert.strictEqual(em.dialogosForaDoTeto, 3);
  assert.strictEqual(muitos.dialogosCancelados, 103);
  assert.ok(semCarga.erro, 'a carga presa na imagem tinha de falhar: ' + semCarga.stdout);
  assert.match(semCarga.stdout, /^ERRO: a pagina nao terminou de carregar em 3000 ms/);
  assert.deepStrictEqual(ep.dialogos, []);
  assertSemSobras(tmp, dir, JSON.stringify(ok) + JSON.stringify(preso) + JSON.stringify(muitos) + JSON.stringify(curto) + semCarga.stdout);
});

test('ponta a ponta (H10c): o roteiro clica, digita, espera e confere pela arvore, e a soma diz o que falhou', async function (t) {
  if (!NAVEGADOR) { t.skip('sem Chrome nem Edge nesta maquina'); return; }
  const http = require('node:http');
  const dir = pastaTemporaria(t);
  const tmp = path.join(dir, 'tmp');
  fs.mkdirSync(tmp);
  const recebidos = [];
  const servidor = http.createServer(function (req, res) {
    if (req.url === '/entrar') {
      let corpo = '';
      req.on('data', function (c) { corpo += c; });
      // a resposta demora: o passo seguinte so acha o Painel se a rede assentar ou ele esperar
      req.on('end', function () { recebidos.push(corpo); setTimeout(function () { res.end('ok'); }, 300); });
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html' });
    if (req.url === '/tarde') { setTimeout(function () { res.end('Carregado'); }, 300); return; }
    // o ultimo passo abre um alert e busca o conteudo: a foto so o tem se a rede assentar depois do passo
    if (req.url === '/segunda') {
      res.end('<!doctype html><h1>Segunda</h1><button onclick="alert(1); fetch(\'/tarde\').then(function (r) { ' +
        'return r.text(); }).then(function (x) { var b = document.createElement(\'button\'); b.textContent = x; ' +
        'document.body.appendChild(b); })">Carregar</button>');
      return;
    }
    // o eco vem do evento input: o texto digitado chega a pagina como o de uma pessoa, nao so no value
    res.end('<!doctype html><form id=f><label>E-mail <input id=e value="velho@x"></label>' +
      '<label>Senha <input id=s type=password></label><button>Entrar</button></form>' +
      '<label><input type=checkbox id=l> Lembrar</label>' +
      '<button onclick="document.getElementById(\'r\').textContent=\'Editou 1\'">Editar</button>' +
      '<button onclick="document.getElementById(\'r\').textContent=\'Editou 2\'">Editar</button>' +
      '<p id=r></p><button disabled>Bloqueado</button><p>Rua A<br>Centro</p><p hidden>Escondido</p>' +
      '<input readonly aria-label="Fixo" value="f">' +
      // o Atrasado aparece sem rede, 800 ms depois do clique: so a nova tentativa do passo o acha
      '<button onclick="setTimeout(function () { var h = document.createElement(\'h3\'); h.textContent = \'Atrasado\'; ' +
      'document.body.appendChild(h); }, 800)">Mostrar</button>' +
      '<div style="position:relative"><button>Coberto</button>' +
      '<div style="position:absolute;inset:0;background:#fff"></div></div><span id=eco></span><p id=tecla></p>' +
      // o botao e o campo dentro de um shadow root aberto (um web component): o documento so ve o hospedeiro
      '<div id=hs></div>' +
      // o botao que e o proprio hospedeiro, com o miolo no shadow dele: o ponto do clique cai no miolo
      '<div id=hb role=button aria-label="Hospedeiro" style="display:inline-block"></div>' +
      // o link fica abaixo da janela: o clique rola ate ele
      '<div style="height:2000px"></div><a href="/segunda">Ir</a>' +
      '<script>var hs = document.getElementById("hs").attachShadow({ mode: "open" });' +
      'hs.innerHTML = \'<button>Sombra</button><input aria-label="Campo sombra">\';' +
      'hs.querySelector("button").addEventListener("click", function () { document.getElementById("r").textContent = ' +
      '"Sombra clicada"; });' +
      'var hb = document.getElementById("hb"); hb.attachShadow({ mode: "open" }).innerHTML = \'<span>Miolo</span>\';' +
      'hb.addEventListener("click", function () { document.getElementById("r").textContent = "Hospedeiro clicado"; });' +
      'var eco = ""; document.getElementById("e").addEventListener("input", function (ev) { eco = ev.target.value; });' +
      // a tecla chega a pagina com o nome e o Shift de uma pessoa
      'document.addEventListener("keydown", function (ev) { document.getElementById("tecla").textContent = "Tecla: " + ' +
      'ev.key + (ev.shiftKey ? " com Shift" : ""); });' +
      'document.getElementById("f").addEventListener("submit", function (ev) { ev.preventDefault();' +
      'fetch("/entrar", { method: "POST", body: document.getElementById("e").value + "|" + document.getElementById("s").value })' +
      '.then(function () { var h = document.createElement("h2"); h.textContent = "Painel"; document.body.appendChild(h);' +
      'var p = document.createElement("p"); p.textContent = "Bem-vindo, " + eco; document.body.appendChild(p); }); });</script>');
  });
  await new Promise(function (r) { servidor.listen(0, '127.0.0.1', r); });
  t.after(function () { servidor.closeAllConnections(); servidor.close(); });
  const base = 'http://127.0.0.1:' + servidor.address().port;
  const rodarPeloScript = function (nome, passos) {
    const arquivo = path.join(dir, nome + '.json');
    fs.writeFileSync(arquivo, JSON.stringify({ passos: passos }));
    return async function () {
      const r = await rodarSolto([SCRIPT, '--url', base + '/', '--saida', path.join(dir, nome), '--tempo-max', '60000',
        '--passos', arquivo], { env: ambiente({ SWORN_TMP: tmp }) });
      return { codigo: r.status, stdout: r.stdout, arquivo: arquivo };
    };
  };
  const senha = 's3nh4-' + 'secreta';
  const tab = { acao: 'tecla', tecla: 'Tab' };
  const enter = { acao: 'tecla', tecla: 'Enter' };
  // So o primeiro roteiro envia o formulario: com todos terminados, `recebidos` tem de ter um envio so.
  const [certo, teclas, errado, coberto, botao, leitura, espera, sumido] = await juntas([
    rodarPeloScript('certo', [
      { acao: 'digitar', papel: 'textbox', nome: 'E-mail', texto: 'ana@exemplo.com' },
      { acao: 'digitar', papel: 'textbox', nome: 'Senha', texto: senha },
      { acao: 'clicar', papel: 'button', nome: 'Entrar' },
      { acao: 'esperar', papel: 'heading', nome: 'Painel' },
      { acao: 'conferir', texto: 'Bem-vindo, ana@exemplo.com' },
      { acao: 'conferir', papel: 'textbox', nome: 'E-mail', valor: 'ana@exemplo.com' },
      { acao: 'clicar', papel: 'checkbox', nome: 'Lembrar' },
      { acao: 'conferir', papel: 'checkbox', nome: 'Lembrar', valor: true },
      { acao: 'clicar', papel: 'button', nome: 'Editar', ordem: 2 },
      { acao: 'conferir', texto: 'Editou 2' },
      { acao: 'clicar', papel: 'button', nome: 'Sombra' },
      { acao: 'conferir', texto: 'Sombra clicada' },
      { acao: 'digitar', papel: 'textbox', nome: 'Campo sombra', texto: 'na sombra' },
      { acao: 'conferir', papel: 'textbox', nome: 'Campo sombra', valor: 'na sombra' },
      { acao: 'clicar', papel: 'button', nome: 'Hospedeiro' },
      { acao: 'conferir', texto: 'Hospedeiro clicado' },
      { acao: 'clicar', papel: 'button', nome: 'Mostrar' },
      { acao: 'esperar', papel: 'heading', nome: 'Atrasado' },
      // a quebra de linha da pagina e a do roteiro viram um espaco
      { acao: 'conferir', texto: 'Rua A\nCentro' },
      { acao: 'clicar', papel: 'link', nome: 'Ir' },
      { acao: 'esperar', papel: 'heading', nome: 'Segunda' },
      { acao: 'clicar', papel: 'button', nome: 'Carregar' },
    ]),
    rodarPeloScript('teclas', [tab, tab, tab, tab, tab, enter,
      { acao: 'conferir', texto: 'Editou 1' }, tab, { acao: 'tecla', tecla: 'Space' }, { acao: 'conferir', texto: 'Editou 2' },
      { acao: 'tecla', tecla: 'Shift+Tab' }, { acao: 'conferir', texto: 'Tecla: Tab com Shift' },
      enter, { acao: 'conferir', texto: 'Editou 1' },
      { acao: 'tecla', tecla: 'Escape' }, { acao: 'conferir', texto: 'Tecla: Escape' }]),
    rodarPeloScript('errado', [
      { acao: 'conferir', texto: 'Nao existe', tempoMax: 300 },
      { acao: 'conferir', papel: 'textbox', nome: 'E-mail', valor: 'outro', tempoMax: 300 },
      // o escondido nao e texto visivel; a ordem 3 de dois botoes nao existe
      { acao: 'conferir', texto: 'Escondido', tempoMax: 300 },
      { acao: 'conferir', papel: 'button', nome: 'Editar', ordem: 3, tempoMax: 300 },
      { acao: 'clicar', papel: 'button', nome: 'Bloqueado', tempoMax: 300 },
      { acao: 'conferir', papel: 'heading', nome: 'X' },
    ]),
    rodarPeloScript('coberto', [{ acao: 'clicar', papel: 'button', nome: 'Coberto', tempoMax: 300 }]),
    rodarPeloScript('botao', [{ acao: 'digitar', papel: 'button', nome: 'Entrar', texto: 'x', tempoMax: 300 }]),
    rodarPeloScript('leitura', [{ acao: 'digitar', papel: 'textbox', nome: 'Fixo', texto: 'x', tempoMax: 300 }]),
    rodarPeloScript('espera', [{ acao: 'esperar', texto: 'Nunca aparece', tempoMax: 300 },
      { acao: 'clicar', papel: 'button', nome: 'Entrar' }]),
    rodarPeloScript('sumido', [{ acao: 'clicar', papel: 'button', nome: 'Inexistente', tempoMax: 300 }]),
  ]);
  assert.strictEqual(certo.codigo, 0, certo.stdout);
  const saida = JSON.parse(certo.stdout);
  assert.deepStrictEqual(saida.passos, { ok: true, total: 22, rodados: 22, conferencias: 8, conferenciasOk: 8,
    conferenciasFalhas: [], parouNo: null });
  assert.strictEqual(saida.ok, true);
  // o texto digitado trocou o que o campo tinha e chegou a pagina como digitado
  assert.deepStrictEqual(recebidos, ['ana@exemplo.com|' + senha]);
  const textoDaEvidencia = fs.readFileSync(saida.evidencia, 'utf8');
  const e = JSON.parse(textoDaEvidencia);
  assert.ok(!textoDaEvidencia.includes(senha), 'a senha digitada foi para o disco');
  assert.strictEqual(e.roteiro.sha256, crypto.createHash('sha256').update(fs.readFileSync(certo.arquivo)).digest('hex'));
  assert.deepStrictEqual(e.roteiro.resumo, saida.passos);
  assert.strictEqual(e.roteiro.passos.length, 22);
  assert.strictEqual(e.roteiro.passos[21].dialogos, 1, 'o alert do ultimo passo nao entrou no rastro dele');
  assert.deepStrictEqual(e.roteiro.passos.slice(0, 21).filter(function (p) { return p.dialogos !== undefined; })
    .map(function (p) { return p.n; }), [], 'passos antes do ultimo com dialogo no rastro');
  assert.ok(e.acessibilidade.itens.some(function (i) { return i.nome === 'Carregado'; }),
    'a foto saiu antes da rede assentar depois do ultimo passo');
  assert.strictEqual(e.roteiro.passos[1].caracteres, senha.length);
  assert.deepStrictEqual(e.roteiro.passos.filter(function (p) { return p.ok !== true || !Number.isInteger(p.ms); })
    .map(function (p) { return p.n; }), [], 'passos sem ok ou sem ms no rastro');
  // a foto e a arvore sao da pagina onde o roteiro terminou
  assert.match(e.urlFinal, /\/segunda$/);
  assert.ok(e.acessibilidade.itens.some(function (i) { return i.papel === 'heading' && i.nome === 'Segunda'; }));

  // so o teclado: o Tab anda pela ordem da pagina, o Enter e o espaco clicam o botao com o foco, o Shift+Tab volta, e o
  // rastro diz onde o foco caiu depois de cada tecla. Os dois botoes se chamam Editar: o Enter depois do Shift+Tab
  // prova que o foco voltou ao primeiro, porque so ele escreve "Editou 1"
  assert.strictEqual(teclas.codigo, 0, teclas.stdout);
  const et = JSON.parse(fs.readFileSync(JSON.parse(teclas.stdout).evidencia, 'utf8'));
  assert.deepStrictEqual(et.roteiro.passos.filter(function (p) { return p.acao === 'tecla'; }).map(function (p) { return p.foco; }),
    ['textbox "E-mail"', 'textbox "Senha"', 'button "Entrar"', 'checkbox "Lembrar"', 'button "Editar"', 'button "Editar"',
      'button "Editar"', 'button "Editar"', 'button "Editar"', 'button "Editar"', 'button "Editar"']);
  assert.strictEqual(recebidos.length, 1, 'o Tab pelo botao Entrar enviou o formulario');

  assert.strictEqual(errado.codigo, 1, 'a conferencia que falhou e o roteiro que parou saem 1: ' + errado.stdout);
  const r = JSON.parse(errado.stdout);
  assert.strictEqual(r.ok, false);
  assert.deepStrictEqual(r.passos, { ok: false, total: 6, rodados: 5, conferencias: 4, conferenciasOk: 0,
    conferenciasFalhas: [1, 2, 3, 4], parouNo: 5 });
  assert.match(r.aviso, /o roteiro parou no passo 5 \(clicar button "Bloqueado"\): o elemento esta desabilitado; os 1 passo\(s\) seguinte\(s\) nao rodaram/);
  assert.match(r.aviso, /4 de 4 conferencia\(s\) falharam \(passo\(s\) 1, 2, 3, 4\)/);
  assert.ok(fs.statSync(r.imagem).size > 0, 'a foto saiu mesmo com o roteiro parado');
  const er = JSON.parse(fs.readFileSync(r.evidencia, 'utf8'));
  assert.strictEqual(er.roteiro.passos[0].motivo, 'o texto nao esta no texto visivel da pagina');
  assert.deepStrictEqual([er.roteiro.passos[1].motivo, er.roteiro.passos[1].obtido],
    ['o valor do elemento nao e o esperado', 'velho@x']);

  assert.strictEqual(coberto.codigo, 1, coberto.stdout);
  assert.match(JSON.parse(coberto.stdout).aviso, /parou no passo 1 \(clicar button "Coberto"\): outro elemento cobre o ponto do clique/);
  // cada roteiro que parou sai 1, com o aviso do passo e do motivo
  const parou = function (rodada, aviso) {
    assert.strictEqual(rodada.codigo, 1, rodada.stdout);
    let lido;
    try { lido = JSON.parse(rodada.stdout); } catch (erro) { assert.fail('a saida nao e um JSON: ' + rodada.stdout); }
    assert.match(lido.aviso, aviso);
    return lido;
  };
  parou(botao, /parou no passo 1 \(digitar button "Entrar"\): o elemento nao e um campo de texto/);
  parou(leitura, /parou no passo 1 \(digitar textbox "Fixo"\): o campo e so de leitura/);
  // a espera que estoura o tempo e o elemento que nao existe param o roteiro: o passo seguinte nao roda
  const esperaLida = parou(espera,
    /parou no passo 1 \(esperar o texto "Nunca aparece"\): o texto nao esta no texto visivel da pagina/);
  assert.deepStrictEqual([esperaLida.passos.rodados, recebidos.length], [1, 1], 'o clique depois da espera rodou');
  parou(sumido, /parou no passo 1 \(clicar button "Inexistente"\): nenhum elemento com esse papel e nome/);

  // o roteiro errado para antes de abrir o navegador (numa pasta propria: os perfis dos outros nao contam)
  const ruim = path.join(dir, 'ruim.json');
  const tmpRuim = path.join(dir, 'tmp-ruim');
  fs.mkdirSync(tmpRuim);
  fs.writeFileSync(ruim, JSON.stringify({ passos: [{ acao: 'arrastar' }] }));
  const antes = rodar(['--url', base + '/', '--saida', path.join(dir, 'ruim'), '--passos', ruim], { SWORN_TMP: tmpRuim });
  assert.strictEqual(antes.status, 1);
  assert.match(antes.stdout, /^ERRO: --passos: passo 1: "acao" e clicar, digitar, tecla, esperar ou conferir/);
  assert.deepStrictEqual(fs.readdirSync(tmpRuim), [], 'o roteiro errado abriu o navegador');
  assertSemSobras(tmp, dir, certo.stdout + teclas.stdout + errado.stdout + coberto.stdout + botao.stdout + leitura.stdout +
    espera.stdout + sumido.stdout);
});

test('ponta a ponta (E3 item 2): o estilo calculado vai para a evidencia e e conferido contra o design.json', async function (t) {
  if (!NAVEGADOR) { t.skip('sem Chrome nem Edge nesta maquina'); return; }
  const dir = pastaTemporaria(t);
  const tmp = path.join(dir, 'tmp');
  fs.mkdirSync(tmp);
  // O projeto onde a captura roda: o design.json tem o preto, o branco e o raio de 8px; a tela usa um vermelho por
  // var() (o navegador resolve), um raio de 3px e um fundo transparente (nao conta).
  const projeto = path.join(dir, 'projeto');
  fs.mkdirSync(path.join(projeto, '.claude', 'sworn'), { recursive: true });
  fs.writeFileSync(path.join(projeto, '.claude', 'sworn', 'design.json'), JSON.stringify({
    cores: ['#000', '#fff'], raios: ['8px'], espacos: [], sombras: [],
    desvios: [{ arquivos: ['src/promo.css'], motivo: 'campanha', cores: ['#ff0000'] }] }));
  const pagina = path.join(dir, 'pagina.html');
  fs.writeFileSync(pagina, '<!doctype html><html><head><meta charset="utf-8"><style>:root { --alerta: #f00; }' +
    'body { margin: 0; background: #fff; color: #000; } .aviso { color: var(--alerta); border-radius: 3px; ' +
    'background: transparent; } .ok { border-radius: 8px; } .ph::placeholder { color: rgb(13, 14, 15); }</style></head>' +
    // Os dois forms vem primeiro, para o exemplo do par ser deles: o fundo preto e do form#f (o campo
    // name="id" nao tampa o id) e o raio de 8px e do form.tampado (os campos que tampam tagName, firstChild e
    // getBoundingClientRect nao derrubam a leitura, e o texto roxo antes deles ainda e achado). O texto de um display:contents (sem caixa) entra com a cor dele.
    '<body><form id="f" style="background:#000"><input name="id" value="Buscar" style="color:#00f;border:none;background:#fff"></form>' +
    '<form class="tampado" style="border-radius:8px;color:rgb(128, 0, 128)">Nome<input name="tagName" style="border:none;background:#fff">' +
    '<input name="firstChild" style="border:none;background:#fff"><input name="getBoundingClientRect" ' +
    'style="border:none;background:#fff"></form>' +
    '<p class="aviso">Atencao</p><p class="ok">Tudo certo</p><div style="display:none;color:#0f0">x</div><p style="visibility:hidden;color:#0f0">y</p><div style="opacity:0"><p style="color:#0f0">z</p></div>' +
    // O fundo dele nao se ve (nao tem caixa): nao entra.
    '<span style="display:contents;color:rgb(0, 128, 0);background:#123456">verde</span>' +
    // O display:contents dentro de outro (o ancestral com caixa e o body) e o de visibility:visible sob um
    // pai hidden aparecem; o <img name="body"> nao tampa o document.body da leitura.
    '<div style="display:contents"><span style="display:contents;color:rgb(0, 0, 128)">aninhado</span></div>' +
    '<div style="visibility:hidden"><span style="display:contents;visibility:visible;color:rgb(128, 128, 0)">visivel</span></div>' +
    '<img name="body" width="1" height="1" alt="">' +
    '<span style="display:contents;visibility:hidden;color:#0f0">oculto</span>' +
    // A caixa de marcar nao mostra texto (o value "on" nao conta); o fundo branco com alfa 0 e o canto 0% nao
    // se veem; o select mostra o rotulo da opcao escolhida, mesmo com value vazio.
    '<input type="checkbox" style="color:rgb(1, 2, 3);border:none;background:#fff">' +
    '<div style="background:rgba(255, 255, 255, 0);border-radius:0%;width:10px;height:10px"></div>' +
    '<select style="color:rgb(4, 5, 6);border:none;background:#fff"><option value="">Escolha</option></select>' +
    // O value do botao nao aparece, e a borda transparente so guarda o espaco; o texto transparente
    // (gradiente) nao mostra a propria cor; o fundo oklch com alfa 0 e o canto 0 20px (reto) nao se veem; o submit
    // sem value mostra o rotulo padrao; o campo vazio mostra o placeholder com a cor do ::placeholder.
    '<button name="acao" value="apagar" style="color:rgb(7, 8, 9);border:1px solid transparent;background:#fff;' +
    'width:20px;height:20px"></button>' +
    '<h2 style="color:transparent">gradiente</h2>' +
    '<div style="background:oklch(0.7 0.1 200 / 0);border-top-left-radius:0 20px;width:10px;height:10px"></div>' +
    '<input type="submit" style="color:rgb(10, 11, 12);border:none;background:#fff">' +
    '<input class="ph" placeholder="Email" style="color:#000;border:none;background:#fff">' +
    '</body></html>');
  // O documento sem body (um SVG aberto direto) e o body sem altura (tudo dentro posicionado).
  const svg = path.join(dir, 'figura.svg');
  fs.writeFileSync(svg, '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="red"/></svg>');
  const corpoZero = path.join(dir, 'corpo.html');
  fs.writeFileSync(corpoZero, '<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;' +
    'background:#123456"><div style="position:absolute;top:0;color:#000">x</div></body></html>');
  const capturar = function (nome, extra, outra) {
    return async function () {
      const saida = path.join(dir, nome);
      const r = await rodarSolto([SCRIPT, '--url', pathToFileURL(outra || pagina).href, '--saida', saida, '--largura', '600',
        '--altura', '400', '--tempo-max', '120000'].concat(extra || []), { env: ambiente({ SWORN_TMP: tmp }), cwd: projeto });
      assert.strictEqual(r.status, 0, r.stdout + r.stderr);
      return { fim: JSON.parse(r.stdout), e: JSON.parse(fs.readFileSync(path.join(saida, 'evidencia.json'), 'utf8')) };
    };
  };
  const [{ fim, e }, promo, subiu, doisPontos, propria, semCorpo, corpoSemAltura] = await juntas([capturar('a'),
    capturar('b', ['--arquivo', path.join(projeto, 'src', 'promo.css')]), capturar('c', ['--arquivo', '../fora.css']),
    capturar('e', ['--arquivo', path.join(projeto, '..tema', 'x.css')]), capturar('g', ['--arquivo', '.']),
    capturar('d', [], svg), capturar('f', [], corpoZero)]);
  const par = function (p, v) { return e.estilo.valores.some(function (x) { return x.propriedade === p && x.valor === v; }); };
  assert.ok(par('color', 'rgb(255, 0, 0)') && par('border-radius', '3px') && par('border-radius', '8px'), JSON.stringify(e.estilo));
  assert.ok(!par('color', 'rgb(0, 255, 0)'), 'o elemento escondido entrou no estilo');
  // O body entra (o fundo da pagina mora nele), e o raio dos 4 cantos de um elemento conta esse elemento uma vez.
  assert.ok(par('background-color', 'rgb(255, 255, 255)'), 'o fundo do body ficou fora do estilo');
  assert.strictEqual(e.estilo.valores.find(function (x) { return x.valor === '3px'; }).quantos, 1);
  assert.ok(!e.estilo.valores.some(function (x) { return x.propriedade === 'background-color' && /^rgba\(.*,\s*0\)$/.test(x.valor); }),
    'o fundo transparente entrou no estilo');
  const fora = e.estiloForaDoSistema.fora.map(function (x) { return x.propriedade + ' ' + x.valor; }).sort();
  assert.deepStrictEqual(fora, ['border-radius 3px', 'color rgb(0, 0, 128)', 'color rgb(0, 0, 255)', 'color rgb(0, 128, 0)',
    'color rgb(10, 11, 12)', 'color rgb(128, 0, 128)', 'color rgb(128, 128, 0)', 'color rgb(13, 14, 15)',
    'color rgb(255, 0, 0)', 'color rgb(4, 5, 6)'].sort());
  assert.ok(!par('color', 'rgb(7, 8, 9)'), 'o value do botao entrou como texto');
  assert.ok(!e.estilo.valores.some(function (x) { return /^rgba\((?:[^,]*,){3}\s*0\)$|\/\s*0\)$/.test(x.valor); }),
    'uma cor transparente (borda, texto ou fundo oklch) entrou: ' + JSON.stringify(e.estilo));
  assert.ok(!par('border-radius', '0px 20px'), 'o canto reto 0 20px entrou');
  assert.ok(!par('color', 'rgb(1, 2, 3)'), 'a caixa de marcar entrou como texto');
  assert.ok(!par('border-radius', '0%'), 'o canto reto em 0% entrou');
  // O campo de formulario (valor sem no de texto) entra: a cor dele, rgb(0, 0, 255), esta na lista de fora acima. E o
  // exemplo do form com campo name="id" nao vira objeto.
  assert.ok(!JSON.stringify(e.estilo).includes('[object'), JSON.stringify(e.estilo));
  const exemploDe = function (p, v) {
    const x = e.estilo.valores.find(function (y) { return y.propriedade === p && y.valor === v; });
    return x && x.exemplo;
  };
  assert.strictEqual(exemploDe('background-color', 'rgb(0, 0, 0)'), 'form#f', JSON.stringify(e.estilo));
  assert.strictEqual(exemploDe('border-radius', '8px'), 'form.tampado', JSON.stringify(e.estilo));
  assert.strictEqual(e.estilo.erro, undefined);
  assert.strictEqual(fim.valoresForaDoSistema, 10);
  assert.strictEqual(e.estiloForaDoSistema.feita, true);
  assert.match(fim.avisoDoEstilo, /10 valor\(es\) fora do sistema de design, listados em estiloForaDoSistema\.fora/);
  assert.strictEqual(fim.estiloNaoLido, undefined);
  // Com --arquivo do desvio, o vermelho da campanha vale nesta tela; o raio de 3px segue fora. O caminho absoluto
  // vira o caminho a partir do projeto (e assim que o desvio casa, e o caminho pessoal nao vai para a evidencia).
  const comDesvio = promo.e.estiloForaDoSistema;
  assert.strictEqual(comDesvio.arquivo, 'src/promo.css');
  assert.deepStrictEqual(comDesvio.fora.map(function (x) { return x.valor; }).sort(), ['3px', 'rgb(0, 0, 128)', 'rgb(0, 0, 255)',
    'rgb(0, 128, 0)', 'rgb(10, 11, 12)', 'rgb(128, 0, 128)', 'rgb(128, 128, 0)', 'rgb(13, 14, 15)', 'rgb(4, 5, 6)'].sort());
  // O --arquivo fora do projeto nao casa desvio e nao vai para a evidencia, so a marca.
  // O relativo que sobe (..) tambem; o que so comeca com dois pontos no nome (..tema) e do projeto.
  const fora1 = subiu.e.estiloForaDoSistema;
  assert.match(subiu.fim.avisoDoEstilo, /o --arquivo fica fora da pasta do projeto/);
  assert.strictEqual(fora1.arquivo, null);
  assert.strictEqual(fora1.arquivoForaDoProjeto, true);
  assert.ok(!JSON.stringify(fora1).includes('fora.css'), JSON.stringify(fora1));
  const pontos = doisPontos.e.estiloForaDoSistema;
  assert.strictEqual(pontos.arquivo, '..tema/x.css');
  assert.strictEqual(pontos.arquivoForaDoProjeto, undefined);
  // A propria pasta do projeto nao e caminho fora dele: nenhum desvio, sem a marca.
  const raiz = propria.e.estiloForaDoSistema;
  assert.strictEqual(raiz.arquivo, null);
  assert.strictEqual(raiz.arquivoForaDoProjeto, undefined);
  // O documento sem body nao derruba a foto: o estilo sai vazio com o motivo, e a
  // saida leva o motivo no lugar de uma contagem que diria "tudo dentro do sistema".
  assert.match(semCorpo.e.estilo.erro, /nao e um documento HTML com corpo/);
  assert.match(semCorpo.e.estilo.erro, /confira-os na foto, a olho/);
  assert.strictEqual(semCorpo.fim.estiloNaoLido, semCorpo.e.estilo.erro);
  // O layout tambem: o motivo diz a largura que fica sem comparar e o que fazer.
  assert.match(semCorpo.e.layout.erro, /nao compara a largura de \d+ px: confira o layout na foto, a olho, ou resolva/);
  assert.strictEqual(semCorpo.fim.layoutNaoLido, semCorpo.e.layout.erro);
  assert.strictEqual(semCorpo.fim.valoresForaDoSistema, undefined);
  // A evidencia tambem nao diz "tudo dentro do sistema" quando o estilo nao foi lido.
  assert.strictEqual(semCorpo.e.estiloForaDoSistema.feita, false);
  assert.strictEqual(semCorpo.e.estiloForaDoSistema.ok, false);
  // O body sem altura entra: o fundo dele pinta a tela inteira.
  const zero = corpoSemAltura.e;
  assert.ok(zero.estilo.valores.some(function (x) { return x.propriedade === 'background-color' && x.valor === 'rgb(18, 52, 86)'; }),
    JSON.stringify(zero.estilo));
  assertSemSobras(tmp, dir, JSON.stringify(e.estiloForaDoSistema));
});

test('ponta a ponta (E3 item 2): textarea pelo value, submit vazio, a cor pintada e a subida com teto', function (t) {
  if (!NAVEGADOR) { t.skip('sem Chrome nem Edge nesta maquina'); return; }
  const dir = pastaTemporaria(t);
  const tmp = path.join(dir, 'tmp');
  fs.mkdirSync(tmp);
  // Duas correntes de display: contents, montadas por script (o leitor de HTML do Chrome achata o aninhamento alem de
  // 512 niveis), com um span display: contents no fim. Com 1000 ancestrais contents, o teto da subida, o texto entra;
  // com 1001, passa do teto: a leitura nao prende e marca `cortado`.
  const corrente = function (n, cor) {
    return '<script>(function () { let p = document.body; for (let i = 0; i < ' + n + '; i++) { const d = document.createElement("div"); ' +
      'd.style.display = "contents"; p.appendChild(d); p = d; } const s = document.createElement("span"); s.style.display = "contents"; ' +
      's.style.color = "' + cor + '"; s.textContent = "fundo"; p.appendChild(s); })();</script>';
  };
  const pagina = path.join(dir, 'pagina.html');
  fs.writeFileSync(pagina, '<!doctype html><html><head><meta charset="utf-8"><style>body { margin: 0; background: #fff; color: #000; } ' +
    '.bph::placeholder { color: rgb(51, 52, 53); }</style></head><body>' +
    // O textarea mostra o value atual, nao o texto inicial: o esvaziado nao mostra texto; o preenchido por script mostra.
    '<textarea id="vazio" style="color:rgb(21, 22, 23);border:none;background:#fff">inicial</textarea>' +
    '<textarea id="cheio" style="color:rgb(18, 19, 20);border:none;background:#fff"></textarea>' +
    // O submit com value="" fica vazio. O botao nao mostra o placeholder: nem o submit vazio nem o button sem value.
    '<input type="submit" value="" style="color:rgb(24, 25, 26);border:none;background:#fff">' +
    '<input type="submit" value="" placeholder="Enviar" class="bph" style="color:rgb(57, 58, 59);border:none;background:#fff">' +
    '<input type="button" placeholder="Ir" class="bph" style="color:rgb(60, 61, 62);border:none;background:#fff;width:20px;height:20px">' +
    // A cor pintada e a do -webkit-text-fill-color, nao a color.
    '<p style="color:rgb(27, 28, 29);-webkit-text-fill-color:rgb(30, 31, 32)">pintado</p>' +
    // No texto de SVG, a cor e a do fill.
    '<svg width="40" height="20"><text x="0" y="15" fill="rgb(33, 34, 35)" style="color:rgb(36, 37, 38)">s</text></svg>' +
    // O fill por gradiente (url(...)) nao e cor: nao entra, nem a color de baixo.
    '<svg width="40" height="20"><defs><linearGradient id="g"><stop offset="0" stop-color="#f00"/></linearGradient></defs>' +
    '<text x="0" y="15" fill="url(#g)" style="color:rgb(48, 49, 50)">g</text></svg>' +
    // O segredo no id da pagina nao vai para o disco: o exemplo (tag#id) sai limpo.
    '<p id="k?token=zzsegredo99" style="color:rgb(63, 64, 65)">k</p>' +
    // A borda, a fonte e o tamanho de um elemento com caixa entram com o valor calculado.
    '<p style="border:2px solid rgb(45, 46, 47);font-family:Georgia;font-size:17px;color:#000">borda</p>' +
    corrente(1000, 'rgb(42, 43, 44)') + corrente(1001, 'rgb(39, 40, 41)') +
    '<script>document.getElementById("vazio").value = ""; document.getElementById("cheio").value = "novo";</script>' +
    '</body></html>');
  const saida = path.join(dir, 'a');
  const r = comum.nodeSync(process.execPath, [SCRIPT, '--url', pathToFileURL(pagina).href, '--saida', saida, '--largura', '600',
    '--altura', '400', '--tempo-max', '120000'], { encoding: 'utf8', timeout: 180000, env: ambiente({ SWORN_TMP: tmp }), cwd: dir });
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  const e = JSON.parse(fs.readFileSync(path.join(saida, 'evidencia.json'), 'utf8'));
  const cor = function (v) { return e.estilo.valores.some(function (x) { return x.propriedade === 'color' && x.valor === v; }); };
  assert.ok(!cor('rgb(21, 22, 23)'), 'o textarea esvaziado entrou pelo texto inicial: ' + JSON.stringify(e.estilo));
  assert.ok(cor('rgb(18, 19, 20)'), 'o textarea preenchido por script ficou fora: ' + JSON.stringify(e.estilo));
  assert.ok(!cor('rgb(24, 25, 26)'), 'o submit com value vazio entrou como texto');
  assert.ok(!cor('rgb(51, 52, 53)') && !cor('rgb(57, 58, 59)') && !cor('rgb(60, 61, 62)'),
    'o placeholder de um botao entrou como texto: ' + JSON.stringify(e.estilo));
  assert.ok(cor('rgb(30, 31, 32)') && !cor('rgb(27, 28, 29)'), 'a cor pintada nao e a do -webkit-text-fill-color: ' + JSON.stringify(e.estilo));
  assert.ok(cor('rgb(33, 34, 35)') && !cor('rgb(36, 37, 38)'), 'o texto de SVG nao entrou pelo fill: ' + JSON.stringify(e.estilo));
  assert.ok(!e.estilo.valores.some(function (x) { return /url\(/.test(x.valor); }), 'o fill por gradiente entrou como cor: ' + JSON.stringify(e.estilo));
  assert.ok(!cor('rgb(48, 49, 50)'), 'a color de baixo do fill por gradiente entrou');
  const par = function (p, v) { return e.estilo.valores.some(function (x) { return x.propriedade === p && x.valor === v; }); };
  assert.ok(par('border-color', 'rgb(45, 46, 47)') && par('font-family', 'Georgia') && par('font-size', '17px'),
    'a borda, a fonte ou o tamanho ficaram fora: ' + JSON.stringify(e.estilo));
  assert.ok(cor('rgb(42, 43, 44)'), 'o texto com 1000 ancestrais contents (o teto) ficou fora: ' + JSON.stringify(e.estilo));
  assert.ok(!cor('rgb(39, 40, 41)'), 'o texto alem do teto da subida entrou');
  assert.strictEqual(e.estilo.cortado, true, 'a subida alem do teto nao marcou cortado');
  assert.ok(cor('rgb(63, 64, 65)'), 'o paragrafo com o segredo no id ficou fora');
  assert.ok(!fs.readFileSync(path.join(saida, 'evidencia.json'), 'utf8').includes('zzsegredo99'), 'o segredo do id foi para a evidencia');
  assertSemSobras(tmp, dir, r.stdout);
});

test('ponta a ponta (R2b): a captura mede o layout - rolagem lateral, tipos, coluna e blocos lado a lado', function (t) {
  if (!NAVEGADOR) { t.skip('sem Chrome nem Edge nesta maquina'); return; }
  const dir = pastaTemporaria(t);
  const tmp = path.join(dir, 'tmp');
  fs.mkdirSync(tmp);
  const pagina = path.join(dir, 'layout.html');
  const cartao = '<div style="width:30%;height:50px;background:#eee"></div>';
  fs.writeFileSync(pagina, '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>L</title></head>' +
    '<body style="margin:0;font-size:16px"><header style="height:60px;display:flex">' +
    '<a style="width:20px">a</a><a style="width:20px">b</a></header><nav style="height:10px"></nav>' +
    '<h1 style="display:none">x</h1>'.repeat(60) + '<main hidden><div style="max-width:200px">vista inativa</div></main>' +
    '<main><div style="max-width:600px"><h1 style="font-size:32px;margin:0">Titulo zzsegredo77</h1>' +
    '<h2 style="font-size:24px;margin:0">Sub</h2><p style="font-size:16px">texto</p></div>' +
    '<section style="display:flex">' + cartao + cartao + cartao + '<div style="width:30%;height:0"></div></section>' +
    // o titulo vem depois dos cartoes no HTML e aparece em cima deles (order:-1): a linha se acha pela posicao na tela
    '<section style="display:flex;flex-wrap:wrap">' + cartao + cartao + cartao +
    '<h2 style="order:-1;width:100%;margin:0;font-size:24px">Cartoes</h2></section>' +
    '<section style="display:none">' + cartao + cartao + '</section></main>' +
    '<footer style="height:40px">fim</footer><div style="width:3000px;height:10px"></div></body></html>');
  const saida = path.join(dir, 'saida');
  const r = rodar(['--url', pathToFileURL(pagina).href, '--saida', saida, '--largura', '800', '--altura', '600',
    '--tempo-max', '120000'], { SWORN_TMP: tmp });
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  const fim = JSON.parse(r.stdout);
  assert.strictEqual(fim.layoutNaoLido, undefined, 'o layout nao foi lido: ' + fim.layoutNaoLido);
  const e = JSON.parse(fs.readFileSync(fim.evidencia, 'utf8'));
  assert.deepStrictEqual(e.layout, { janela: 800, pagina: 3000, rolagemLateral: true,
    tipos: { h1: 32, h2: 24, corpo: 16 }, coluna: 600,
    blocos: [{ tag: 'header', porLinha: 1 }, { tag: 'main', porLinha: 3 }, { tag: 'section', porLinha: 3 },
      { tag: 'section', porLinha: 3 }, { tag: 'footer', porLinha: 1 }], cortado: false },
  'o nav baixo, a secao e o <main> escondidos ficam fora; a coluna e a caixa de largura maxima do <main> que se ve; ' +
  'o h1 que se ve depois de 60 escondidos da o tipo; os 3 cartoes ficam lado a lado, tambem debaixo do titulo de ' +
  'largura inteira (os links estreitos do topo e o cartao de altura zero nao contam)');
  assert.ok(!JSON.stringify(e.layout).includes('zzsegredo77'), 'texto da pagina foi para o layout');
  assertSemSobras(tmp, dir, r.stdout);
});

// #77: o que a pagina devolve sobre as animacoes so vale com as duas contagens inteiras e nao negativas.
test('#77: resumirAnimacoes aceita so as duas contagens, e o resto e ilegivel', function () {
  assert.deepStrictEqual(captura.resumirAnimacoes({ adiantadas: 3, seguemRodando: 1, outro: 'x' }),
    { adiantadas: 3, seguemRodando: 1 });
  assert.deepStrictEqual(captura.resumirAnimacoes({ adiantadas: 0, seguemRodando: 0 }), { adiantadas: 0, seguemRodando: 0 });
  for (const torto of [null, undefined, 'x', [], {}, { adiantadas: 1 }, { adiantadas: -1, seguemRodando: 0 },
    { adiantadas: 1.5, seguemRodando: 0 }, { adiantadas: '1', seguemRodando: 0 }, { adiantadas: 1, seguemRodando: null }]) {
    assert.strictEqual(captura.resumirAnimacoes(torto), null, JSON.stringify(torto));
  }
});

// #77: a foto saia com a animacao de entrada no meio. A pagina so tem caixas de cor (sem texto, a foto nao tem
// serrilhado): tres cartoes que so aparecem depois de 60 s de atraso (opacidade zero ate la), uma barra numa transicao
// de 60 s e um elemento escondido com uma animacao sem fim. A gemea e a mesma pagina ja parada no fim. Um componente
// (shadow root aberto) traz um cartao igual: a lista do documento nao o alcanca (medido), e ele tambem vai ao fim. A
// animacao de velocidade zero esta parada: finish() a recusa, e ela nao conta como a que segue rodando.
test('ponta a ponta (#77): a foto e as medidas saem com a animacao ja no fim, e a que nao tem fim e avisada', async function (t) {
  if (!NAVEGADOR) { t.skip('sem Chrome nem Edge nesta maquina'); return; }
  const dir = pastaTemporaria(t);
  const tmp = path.join(dir, 'tmp');
  fs.mkdirSync(tmp);
  const cartao = '<div class="c" style="width:30%;height:50px;background:#336699"></div>';
  const pagina = function (nome, animada) {
    const caminho = path.join(dir, nome);
    fs.writeFileSync(caminho, '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>A</title><style>' +
      (animada ? '.c{animation:entra 1s 60s both}.gira{animation:gira 1s linear infinite}.barra{transition:width 60s linear}' +
        // a que anda pela rolagem fica como esta e nao conta: a pagina rola (o calco de 2000px) para ela estar ativa
        '.rola{animation:gira linear both;animation-timeline:scroll()}.pausa{animation:gira 1s linear both paused}' +
        '@keyframes entra{from{opacity:0;transform:translateY(40px)}}@keyframes gira{to{transform:rotate(360deg)}}' : '') +
      '</style></head><body style="margin:0;background:#fff"><main><section style="display:flex;gap:10px">' +
      cartao + cartao + cartao + '</section><div class="gira" style="visibility:hidden;width:10px;height:10px"></div>' +
      '<div class="rola" style="visibility:hidden;width:10px;height:10px"></div>' +
      '<div class="pausa" style="visibility:hidden;width:10px;height:10px"></div>' +
      '<div class="barra" id="barra" style="height:20px;background:#993333;width:' + (animada ? '10px' : '200px') + '"></div>' +
      '<div style="height:2000px"></div>' +
      '<div id="zero" style="visibility:hidden;width:10px;height:10px"></div>' +
      // a largura lida obriga o navegador a calcular o estilo antes da troca: a transicao comeca na carga
      (animada ? '<script>var b = document.getElementById("barra"); b.offsetWidth; b.style.width = "200px";' +
        'document.getElementById("zero").animate([{ opacity: 0 }, { opacity: 1 }], 1000).playbackRate = 0;</script>' : '') +
      '</main><x-cartao style="display:block;position:absolute;top:100px;left:0"></x-cartao><script>' +
      'customElements.define("x-cartao", class extends HTMLElement { constructor() { super(); ' +
      'this.attachShadow({ mode: "open" }).innerHTML = "<style>.d{width:60px;height:30px;background:#339966' +
      (animada ? ';animation:some 1s 60s both}@keyframes some{from{opacity:0}}' : '}') + '</style><div class=d></div>"; } });' +
      '</script></body></html>');
    return pathToFileURL(caminho).href;
  };
  const capturar = function (nome, animada) {
    return function () {
      return rodarSolto([SCRIPT, '--url', pagina(nome + '.html', animada), '--saida', path.join(dir, nome), '--largura', '800',
        '--altura', '600', '--tempo-max', '120000'], { env: ambiente({ SWORN_TMP: tmp }) });
    };
  };
  const [a, g] = await juntas([capturar('animada', true), capturar('gemea', false)]);
  assert.strictEqual(a.status, 0, a.stdout + a.stderr);
  assert.strictEqual(g.status, 0, g.stdout + g.stderr);
  const fimA = JSON.parse(a.stdout);
  const fimG = JSON.parse(g.stdout);
  const eA = JSON.parse(fs.readFileSync(fimA.evidencia, 'utf8'));
  const eG = JSON.parse(fs.readFileSync(fimG.evidencia, 'utf8'));
  assert.deepStrictEqual(eA.animacoes, { adiantadas: 5, seguemRodando: 1 },
    'os tres cartoes, a barra e o cartao do componente foram ao fim; a animacao sem fim seguiu rodando; a da rolagem, a ' +
    'pausada e a de velocidade zero nao contam');
  assert.strictEqual(eG.animacoes, undefined, 'a pagina parada nao leva a chave');
  assert.strictEqual(fimA.sha256, fimG.sha256, 'a foto da pagina animada e a da gemea parada, byte a byte');
  assert.deepStrictEqual(eA.layout, eG.layout);
  assert.deepStrictEqual(eA.layout.blocos, [{ tag: 'main', porLinha: 3 }, { tag: 'section', porLinha: 3 }],
    'os tres cartoes contam lado a lado: ja estao visiveis e na mesma linha');
  assert.match(fimA.aviso, /1 animacao\(oes\) que nao tem fim/);
  assert.strictEqual(fimG.aviso, undefined);
  assertSemSobras(tmp, dir, a.stdout + g.stdout);
});

// #77: a pagina e de fora e pode trocar a propria lista de animacoes por uma funcao que lanca. A foto sai assim mesmo,
// e o motivo vai para a evidencia e para o aviso.
test('ponta a ponta (#77): a pagina que quebra a leitura das animacoes ainda e fotografada, com o motivo no aviso', async function (t) {
  if (!NAVEGADOR) { t.skip('sem Chrome nem Edge nesta maquina'); return; }
  const dir = pastaTemporaria(t);
  const tmp = path.join(dir, 'tmp');
  fs.mkdirSync(tmp);
  const caminho = path.join(dir, 'quebrada.html');
  fs.writeFileSync(caminho, '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Q</title></head>' +
    '<body><main><p>ola</p></main><script>Document.prototype.getAnimations = function () { throw new Error("lista quebrada"); };' +
    '</script></body></html>');
  const r = await rodarSolto([SCRIPT, '--url', pathToFileURL(caminho).href, '--saida', path.join(dir, 'saida'), '--largura', '800',
    '--altura', '600', '--tempo-max', '120000'], { env: ambiente({ SWORN_TMP: tmp }) });
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  const fim = JSON.parse(r.stdout);
  const evidencia = JSON.parse(fs.readFileSync(fim.evidencia, 'utf8'));
  assert.deepStrictEqual(Object.keys(evidencia.animacoes), ['erro']);
  assert.match(evidencia.animacoes.erro, /a pagina lancou um erro durante a leitura \(Error: lista quebrada\)/);
  assert.match(fim.aviso, /nao deu para levar as animacoes da pagina ao fim \(a pagina lancou um erro.*a foto pode ter saido no meio de uma/);
  assert.ok(fs.statSync(fim.imagem).size > 0, 'a foto existe');
  assertSemSobras(tmp, dir, r.stdout);
});

// Cada filho medido nos blocos lado a lado conta na varredura. 40 mil filhos num bloco do <main> passam do
// teto (a coluna, os blocos e os filhos olham cada um), e a leitura sai marcada como cortada, sem prender a captura.
test('ponta a ponta (R2b): a pagina grande demais para a varredura sai com o layout cortado', function (t) {
  if (!NAVEGADOR) { t.skip('sem Chrome nem Edge nesta maquina'); return; }
  const dir = pastaTemporaria(t);
  const tmp = path.join(dir, 'tmp');
  fs.mkdirSync(tmp);
  const pagina = path.join(dir, 'grande.html');
  fs.writeFileSync(pagina, '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>G</title></head>' +
    '<body><main><div style="height:100px">' + '<i></i>'.repeat(40000) + '</div></main></body></html>');
  const r = rodar(['--url', pathToFileURL(pagina).href, '--saida', path.join(dir, 'saida'), '--largura', '800',
    '--tempo-max', '120000'], { SWORN_TMP: tmp });
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  const e = JSON.parse(fs.readFileSync(JSON.parse(r.stdout).evidencia, 'utf8'));
  assert.strictEqual(e.layout.cortado, true, 'a varredura passou do teto sem marcar cortado');
  assertSemSobras(tmp, dir, r.stdout);
});

test('ponta a ponta (R2b): a pagina com overflow-x hidden ou clip na janela nao rola de lado', async function (t) {
  if (!NAVEGADOR) { t.skip('sem Chrome nem Edge nesta maquina'); return; }
  const dir = pastaTemporaria(t);
  const tmp = path.join(dir, 'tmp');
  fs.mkdirSync(tmp);
  const largo = '<div style="width:3000px;height:10px"></div>';
  // No <html>; no body, com o <html> visible (o CSS passa o do body para a janela); e numa caixa de dentro, que nao
  // muda a janela.
  await juntas([['html', 'overflow-x:hidden', '', false], ['body', '', 'overflow-x:clip', false],
    ['caixa', '', '', true]].map(function ([nome, html, body, rola]) { return async function () {
    const pagina = path.join(dir, nome + '.html');
    const conteudo = nome === 'caixa' ? '<div style="overflow-x:hidden">' + largo + '</div>' + largo : largo;
    fs.writeFileSync(pagina, '<!doctype html><html lang="pt-BR" style="' + html + '"><head><meta charset="utf-8">' +
      '<title>O</title></head><body style="margin:0;' + body + '"><main>' + conteudo + '</main></body></html>');
    const r = await rodarSolto([SCRIPT, '--url', pathToFileURL(pagina).href, '--saida', path.join(dir, nome), '--largura', '800',
      '--tempo-max', '120000'], { env: ambiente({ SWORN_TMP: tmp }) });
    assert.strictEqual(r.status, 0, r.stdout + r.stderr);
    const e = JSON.parse(fs.readFileSync(JSON.parse(r.stdout).evidencia, 'utf8'));
    assert.strictEqual(e.layout.rolagemLateral, rola, nome + ': ' + JSON.stringify(e.layout));
    assert.strictEqual(e.layout.pagina, rola ? 3000 : 800, nome);
  }; }));
  assertSemSobras(tmp, dir, '');
});

const CONFERIR = path.join(__dirname, '..', 'scripts', 'conferir-tela.js');

test('ponta a ponta (R2b): a conferencia mede a tela e a referencia em cada largura e diz o que difere', async function (t) {
  if (!NAVEGADOR) { t.skip('sem Chrome nem Edge nesta maquina'); return; }
  const dir = pastaTemporaria(t);
  const tmp = path.join(dir, 'tmp');
  fs.mkdirSync(tmp);
  const cartao = '<div style="width:30%;height:50px;background:#eee"></div>';
  // H10b: o botao Menu some da tela abaixo de 500 px e fica na referencia; o botao Ajuda so a referencia tem (outro
  // conteudo, nao diferenca).
  const pagina = function (nome, secao, extra) {
    const p = path.join(dir, nome);
    fs.writeFileSync(p, '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>C</title></head>' +
      '<body style="margin:0;font-size:16px"><header style="height:60px">topo</header>' +
      '<main><h1 style="font-size:32px;margin:0">Titulo</h1><section style="' + secao + '">' + cartao + cartao + cartao +
      '</section></main><button class="m">Menu</button>' + extra + '</body></html>');
    return pathToFileURL(p).href;
  };
  const tela = pagina('tela.html', 'display:block', '<style>@media (max-width:500px){.m{display:none}}</style>');
  const referencia = pagina('referencia.html', 'display:flex', '<button>Ajuda</button>');
  const conferir = function (args) {
    return rodarSolto([CONFERIR].concat(args), { timeout: 600000, cwd: dir, env: ambiente({ SWORN_TMP: tmp }) });
  };
  const saida = path.join(dir, 'saida');
  const saida2 = path.join(dir, 'saida2');
  const saida3 = path.join(dir, 'saida3');
  // O endereco da referencia que nao abre leva um token, que nao vai para o disco nem para a saida.
  const [r, r2, r3] = await Promise.all([conferir(['--url', tela, '--referencia', referencia, '--saida', saida, '--larguras',
    '800,400', '--tempo-max', '120000']),
  conferir(['--url', tela, '--referencia', pathToFileURL(path.join(dir, 'nao-existe.html')).href + '?token=zz99', '--saida', saida2,
    '--larguras', '800', '--tempo-max', '120000']),
  conferir(['--url', tela, '--saida', saida3])]);
  assert.strictEqual(r.status, 0, 'a conferencia saiu com ' + r.status + ', algo ficou sem comparar: ' + r.stdout + r.stderr);
  const fim = JSON.parse(r.stdout);
  assert.strictEqual(fim.tudoComparado, true);
  assert.strictEqual(fim.diferencas, 5, 'duas por largura e o botao que some na 400');
  assert.match(fim.aviso, /^5 diferenca\(s\) com a referencia/);
  const c = JSON.parse(fs.readFileSync(path.join(saida, 'conferencia.json'), 'utf8'));
  assert.strictEqual(c.comDesign, false);
  assert.strictEqual(Object.keys(c)[0], 'textoDaPagina', 'o aviso do texto da pagina abre o conferencia.json');
  assert.deepStrictEqual(c.larguras.map(function (l) { return [l.largura, l.comparada, l.diferencas]; }), [800, 400].map(function (w) {
    return [w, true, [{ medida: 'blocos lado a lado', tag: 'main', ordem: 1, tela: 1, referencia: 3 },
      { medida: 'blocos lado a lado', tag: 'section', ordem: 1, tela: 1, referencia: 3 }].concat(w === 400 ?
      [{ medida: 'some da arvore', papel: 'button', nome: 'Menu', tela: false, referencia: true, naTelaEm: [800] }] : [])];
  }), 'os cartoes empilhados na tela e lado a lado na referencia (o main conta o que tem dentro); o Menu some da tela ' +
    'na 400 e o Ajuda, que so a referencia tem, nao conta');
  for (const pasta of ['tela-800', 'referencia-800', 'tela-400', 'referencia-400']) {
    assert.ok(fs.existsSync(path.join(saida, pasta, 'evidencia.json')), 'falta a evidencia da captura de ' + pasta);
  }
  // A referencia que nao abre: a largura fica sem comparar, e a conferencia sai 1.
  assert.strictEqual(r2.status, 1, r2.stdout + r2.stderr);
  const fim2 = JSON.parse(r2.stdout);
  assert.strictEqual(fim2.tudoComparado, false);
  assert.strictEqual(fim2.naoComparado, 1);
  assert.match(fim2.aviso, /^1 motivo\(s\) do que ficou sem comparar/);
  const c2 = JSON.parse(fs.readFileSync(path.join(saida2, 'conferencia.json'), 'utf8'));
  assert.match(c2.larguras[0].naoComparado[0], /^a referencia: a captura falhou: /);
  assert.ok(!fs.readFileSync(path.join(saida2, 'conferencia.json'), 'utf8').includes('zz99'), 'o token ficou no conferencia.json');
  assert.ok(!r2.stdout.includes('zz99'), 'o token ficou na saida: ' + r2.stdout);
  // A chamada errada nao abre o navegador nem cria a pasta.
  assert.strictEqual(r3.status, 1, 'a chamada sem --referencia saiu com ' + r3.status + ': ' + r3.stdout);
  assert.match(r3.stdout, /^ERRO: falta --referencia/);
  assert.ok(!fs.existsSync(saida3), 'a chamada errada criou a pasta de --saida');
  assertSemSobras(tmp, dir, r.stdout + r2.stdout + r3.stdout);
});
