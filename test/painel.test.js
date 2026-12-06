'use strict';
// Painel de sessoes, fase 2 (D927). Passo P1: o servidor do prototipo e os dados simulados. O servidor escuta so em
// 127.0.0.1, serve so a pasta do prototipo (nada com `..`) e manda os eventos simulados por SSE, na ordem do arquivo.
// Passo P2 (do meio do arquivo): a pagina do prototipo e a logica sem tela dela, em estado.js.
// Passo P3 (o bloco depois do P2): decidir e responder pelo painel lateral, a visao de equipe, o trecho do diff e as mensagens do
// servidor que dizem o que fazer. Fase 3, passo P2 (o bloco "ao vivo"): o servidor ao vivo, com o /gancho, o /decisao,
// as abas e a ponte, pelos ajudantes de test/lib/painel-rede.js. Fase 5 (D961, o bloco "fase 5" perto do fim, com os
// testes da fase 4 pela linha de comando no meio dele, porque usam o mesmo subirComRede): o codigo da
// maquina e a nota remota, o --tailscale (com o Tailscale de mentira), o --novo-codigo, o --ligar-a e o --desligar.
// Fase 4 (o bloco "Fase 4, passo P3", depois do ao vivo, e os testes "pela linha de comando, fase 4"): abrir, responder,
// decidir e fechar a sessao pelo painel, com o SDK de mentira de test/lib/sdk-falso.js.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const net = require('net');
const { spawn } = require('child_process');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'painel.js');
const SIMULADO = path.join(__dirname, '..', 'painel', 'prototipo', 'simulado.json');
const painel = require(SCRIPT);
// Prazo de toda espera de rede ou de processo: sem ele, um servidor que nao responde trava a suite em vez de reprovar.
const PRAZO_MS = 10000;

function pastaTemporaria(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-painel-'));
  t.after(function () { fs.rmSync(dir, { recursive: true, force: true }); });
  return dir;
}

function pastaDeTeste(t) {
  const dir = pastaTemporaria(t);
  const pasta = path.join(dir, 'prototipo');
  fs.mkdirSync(pasta);
  fs.writeFileSync(path.join(pasta, 'index.html'), '<!doctype html><h1>Prototipo</h1>');
  fs.writeFileSync(path.join(pasta, 'painel.css'), 'body { margin: 0 }');
  fs.writeFileSync(path.join(dir, 'segredo.txt'), 'fora da pasta');
  return pasta;
}

async function subir(t, opcoes) {
  const servidor = painel.criarServidor(opcoes);
  await new Promise(function (r) { servidor.listen(0, '127.0.0.1', r); });
  t.after(function () { servidor.closeAllConnections(); servidor.close(); });
  return servidor;
}

// Pedido cru, pelo socket: o http.get normaliza o caminho, e o teste precisa mandar o `..` como o atacante manda.
function pedidoCru(porta, linha, host) {
  return new Promise(function (resolver, rejeitar) {
    const s = net.connect(porta, '127.0.0.1', function () {
      s.write(linha + '\r\nHost: ' + (host === undefined ? '127.0.0.1:' + porta : host) +
        '\r\nConnection: close\r\n\r\n');
    });
    s.setTimeout(PRAZO_MS, function () { s.destroy(new Error(linha + ': sem resposta em ' + PRAZO_MS + ' ms')); });
    let texto = '';
    s.on('data', function (d) { texto += d; });
    s.on('end', function () {
      const m = /^HTTP\/1\.[01] (\d{3}) /.exec(texto);
      if (m) resolver({ status: Number(m[1]), texto });
      else rejeitar(new Error(linha + ': resposta sem a linha de status: ' + JSON.stringify(texto.slice(0, 80))));
    });
    s.on('error', rejeitar);
  });
}

// Le o /eventos ate juntar `quantos` blocos com `data:`. Reprova se a conexao fechar antes, se der erro ou se o
// prazo passar. Junta o bloco inteiro, ate a linha em branco, mesmo quando ele chega partido em dois pedacos.
function lerEventos(porta, quantos, cabecalhos) {
  return new Promise(function (resolver, rejeitar) {
    const blocos = [];
    let resto = '';
    let conteudo = '';
    let feito = false;
    function acabar(erro) {
      if (feito) return;
      feito = true;
      clearTimeout(relogio);
      req.destroy();
      if (erro) rejeitar(erro); else resolver({ conteudo, blocos });
    }
    const relogio = setTimeout(function () {
      acabar(new Error('/eventos: ' + blocos.length + ' de ' + quantos + ' eventos em ' + PRAZO_MS + ' ms'));
    }, PRAZO_MS);
    const req = http.get({ host: '127.0.0.1', port: porta, path: '/eventos', headers: cabecalhos || {} },
      function (res) {
        conteudo = res.headers['content-type'] || '';
        res.setEncoding('utf8');
        res.on('data', function (d) {
          resto += d;
          let fim;
          try {
            while ((fim = resto.indexOf('\n\n')) !== -1) {
              const bloco = resto.slice(0, fim);
              resto = resto.slice(fim + 2);
              const dado = bloco.split('\n').find(function (l) { return l.startsWith('data: '); });
              if (dado) blocos.push({ bloco, evento: JSON.parse(dado.slice(6)) });
            }
          } catch (e) { return acabar(e); }
          if (blocos.length >= quantos) acabar();
        });
        res.on('end', function () {
          acabar(new Error('/eventos fechou com ' + blocos.length + ' de ' + quantos + ' eventos'));
        });
        res.on('error', acabar);
      });
    req.on('error', acabar);
  });
}

test('o servidor serve a pasta do prototipo e o / e o index.html', async function (t) {
  const pasta = pastaDeTeste(t);
  const servidor = await subir(t, { pasta, eventos: [] });
  const porta = servidor.address().port;
  assert.strictEqual(servidor.address().address, '127.0.0.1');
  const raiz = await pedidoCru(porta, 'GET / HTTP/1.1');
  assert.strictEqual(raiz.status, 200);
  assert.match(raiz.texto, /content-type: text\/html/i);
  assert.match(raiz.texto, /<h1>Prototipo<\/h1>/);
  const css = await pedidoCru(porta, 'GET /painel.css HTTP/1.1');
  assert.strictEqual(css.status, 200);
  assert.match(css.texto, /content-type: text\/css/i);
});

test('fora da pasta: o que nao existe da 404, e o `..` e recusado sem ler o arquivo', async function (t) {
  const pasta = pastaDeTeste(t);
  const servidor = await subir(t, { pasta, eventos: [] });
  const porta = servidor.address().port;
  assert.strictEqual((await pedidoCru(porta, 'GET /nao-existe.html HTTP/1.1')).status, 404);
  for (const caminho of ['/../segredo.txt', '/%2e%2e/segredo.txt', '/..%5csegredo.txt', '/x/../../segredo.txt']) {
    const r = await pedidoCru(porta, 'GET ' + caminho + ' HTTP/1.1');
    assert.strictEqual(r.status, 400, caminho);
    assert.doesNotMatch(r.texto, /fora da pasta/, caminho);
  }
  assert.strictEqual((await pedidoCru(porta, 'GET /%E0%A4%A HTTP/1.1')).status, 400, 'escape quebrado');
  assert.strictEqual((await pedidoCru(porta, 'POST / HTTP/1.1')).status, 405);
});

test('o servidor recusa o pedido que chega com outro Host (outro endereco na frente do 127.0.0.1)', async function (t) {
  const pasta = pastaDeTeste(t);
  const servidor = await subir(t, { pasta, eventos: [] });
  const porta = servidor.address().port;
  const outraPorta = porta === 1 ? 2 : 1;
  for (const host of ['exemplo.com', '127.0.0.1.exemplo.com:' + porta, 'localhost.exemplo.com:' + porta,
    '127.0.0.1:' + outraPorta, '']) {
    assert.strictEqual((await pedidoCru(porta, 'GET / HTTP/1.1', host)).status, 403, JSON.stringify(host));
  }
  for (const host of ['localhost:' + porta, 'LOCALHOST:' + porta, '127.0.0.1']) {
    assert.strictEqual((await pedidoCru(porta, 'GET / HTTP/1.1', host)).status, 200, host);
  }
});

test('o /eventos manda os eventos do simulado.json, na ordem do arquivo, por SSE', async function (t) {
  const simulado = painel.lerSimulado(SIMULADO);
  const servidor = await subir(t, { pasta: path.dirname(SIMULADO), eventos: simulado.eventos, ritmo: 2 });
  const r = await lerEventos(servidor.address().port, simulado.eventos.length);
  assert.match(r.conteudo, /^text\/event-stream/);
  assert.deepStrictEqual(r.blocos.map(function (b) { return b.evento; }), simulado.eventos);
  r.blocos.forEach(function (b, i) {
    assert.match(b.bloco, new RegExp('^id: ' + (i + 1) + '\\nevent: ' + simulado.eventos[i].tipo + '\\n', 'm'));
  });
});

test('o /eventos retoma depois do Last-Event-ID que o navegador manda ao reconectar', async function (t) {
  const eventos = [{ tipo: 'custo', sessao: 's1' }, { tipo: 'estado', sessao: 's2' }, { tipo: 'custo', sessao: 's3' }];
  const servidor = await subir(t, { pasta: pastaDeTeste(t), eventos, ritmo: 2 });
  const r = await lerEventos(servidor.address().port, 1, { 'Last-Event-ID': '2' });
  assert.match(r.blocos[0].bloco, /^id: 3$/m);
  assert.deepStrictEqual(r.blocos[0].evento, eventos[2]);
});

test('o simulado.json tem o que o prototipo precisa mostrar', function () {
  const s = painel.lerSimulado(SIMULADO);
  assert.ok(s.projetos.length >= 3, 'pelo menos 3 projetos');
  assert.ok(s.maquinas.length >= 2, 'pelo menos 2 maquinas');
  assert.ok(s.sessoes.length >= 9, 'pelo menos 9 sessoes');
  const estados = new Set(s.sessoes.map(function (x) { return x.estado; }));
  assert.deepStrictEqual([...estados].sort(), ['concluida', 'parada', 'precisa', 'trabalhando']);
  const origens = new Set(s.sessoes.map(function (x) { return x.origem; }));
  assert.deepStrictEqual([...origens].sort(), ['painel', 'terminal']);
  const pedidos = s.sessoes.filter(function (x) { return x.pedido; }).map(function (x) { return x.pedido.tipo; });
  assert.ok(pedidos.includes('pergunta'), 'uma pergunta do tipo AskUserQuestion');
  assert.ok(pedidos.includes('permissao'), 'um pedido de permissao');
  const ids = new Set(s.sessoes.map(function (x) { return x.id; }));
  const projetos = new Set(s.projetos.map(function (x) { return x.id; }));
  const maquinas = new Set(s.maquinas.map(function (x) { return x.id; }));
  for (const x of s.sessoes) {
    assert.ok(projetos.has(x.projeto), x.id + ': projeto ' + x.projeto);
    assert.ok(maquinas.has(x.maquina), x.id + ': maquina ' + x.maquina);
  }
  // A sala vazia tambem precisa de desenho: um projeto sem sessao.
  const comSessao = new Set(s.sessoes.map(function (x) { return x.projeto; }));
  assert.ok(s.projetos.some(function (p) { return !comSessao.has(p.id); }), 'um projeto sem sessao');
  for (const m of s.maquinas) assert.ok(['online', 'offline'].includes(m.conexao), m.id + ': conexao ' + m.conexao);
  // O pedido de permissao diz o que vai rodar (comando) ou o que vai editar (arquivo), nunca os dois.
  const permissoes = s.sessoes.map(function (x) { return x.pedido; })
    .concat(s.eventos.map(function (e) { return e.pedido; }))
    .filter(function (p) { return p && p.tipo === 'permissao'; });
  for (const p of permissoes) assert.ok(('comando' in p) !== ('arquivo' in p), 'comando ou arquivo, so um: ' + p.texto);
  assert.ok(permissoes.some(function (p) { return 'arquivo' in p; }), 'uma permissao para editar um arquivo');
  for (const e of s.eventos) {
    if (e.tipo === 'maquina') assert.ok(maquinas.has(e.maquina), 'evento de maquina que nao existe: ' + e.maquina);
    else assert.ok(ids.has(e.sessao), 'evento de sessao que nao existe: ' + e.sessao);
  }
  assert.ok(s.eventos.some(function (e) { return e.tipo === 'maquina' && e.conexao === 'offline'; }),
    'uma maquina que perde a conexao');
});

test('lerSimulado recusa evento sem tipo valido (o tipo vai cru na linha `event:` do SSE)', function (t) {
  const arquivo = path.join(pastaTemporaria(t), 'simulado.json');
  for (const tipo of ['estado\ndata: x', '', 'Estado', 42]) {
    fs.writeFileSync(arquivo, JSON.stringify({ projetos: [], maquinas: [], sessoes: [], eventos: [{ tipo, sessao: 's1' }] }));
    assert.throws(function () { painel.lerSimulado(arquivo); }, /tipo/, JSON.stringify(tipo));
  }
  fs.writeFileSync(arquivo, '{"eventos": 3}');
  assert.throws(function () { painel.lerSimulado(arquivo); }, /eventos/);
});

test('lerSimulado aceita o arquivo com BOM e, no JSON quebrado, diz qual arquivo corrigir', function (t) {
  const dir = pastaTemporaria(t);
  const arquivo = path.join(dir, 'simulado.json');
  const valido = JSON.stringify({ projetos: [], maquinas: [], sessoes: [], eventos: [{ tipo: 'custo', sessao: 's1' }] });
  // O Bloco de Notas do Windows grava a marca de ordem de bytes (EF BB BF) no inicio do arquivo.
  fs.writeFileSync(arquivo, Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF]), Buffer.from(valido)]));
  assert.strictEqual(painel.lerSimulado(arquivo).eventos.length, 1);
  fs.writeFileSync(arquivo, '{"eventos": [],}');
  assert.throws(function () { painel.lerSimulado(arquivo); }, function (e) {
    return e.message.indexOf(arquivo) !== -1 && /JSON/.test(e.message);
  });
  assert.throws(function () { painel.lerSimulado(path.join(dir, 'nao-existe.json')); }, /nao-existe\.json/);
});

test('criarServidor recusa evento de tipo invalido e ritmo que nao e inteiro positivo, sem cair no padrao', function (t) {
  const pasta = pastaDeTeste(t);
  assert.throws(function () { painel.criarServidor({ pasta, eventos: [{ tipo: 'x\ndata: y' }] }); }, /tipo/);
  for (const ritmo of ['50', 0, -1, 2.5]) {
    assert.throws(function () { painel.criarServidor({ pasta, eventos: [], ritmo }); }, /ritmo/, String(ritmo));
  }
});

// Roda o painel.js. Resolve com a porta quando ele imprime o endereco, ou com o codigo de saida quando ele fecha;
// passado o prazo, mata o processo e reprova. `env` entra por cima do ambiente (a pasta de config da ponte).
function rodar(args, env) {
  return new Promise(function (resolver, rejeitar) {
    const filho = spawn(process.execPath, [SCRIPT].concat(args), { stdio: ['ignore', 'pipe', 'pipe'],
      env: Object.assign({}, process.env, env) });
    let saida = '';
    const relogio = setTimeout(function () {
      filho.kill();
      rejeitar(new Error('painel.js ' + args.join(' ') + ': nem endereco nem fim em ' + PRAZO_MS + ' ms: ' + saida));
    }, PRAZO_MS);
    filho.stdout.on('data', function (d) {
      saida += d;
      const m = /http:\/\/127\.0\.0\.1:(\d+)\//.exec(saida);
      if (m) { clearTimeout(relogio); resolver({ filho, porta: Number(m[1]), saida }); }
    });
    filho.stderr.on('data', function (d) { saida += d; });
    // `close`, nao `exit`: o `exit` pode chegar antes do resto da saida.
    filho.on('close', function (codigo) { clearTimeout(relogio); resolver({ codigo, saida }); });
    // O processo que nem sobe reprova este teste com o motivo, em vez de derrubar a suite.
    filho.on('error', function (erro) { clearTimeout(relogio); rejeitar(erro); });
  });
}

test('pela linha de comando: --prototipo sobe em 127.0.0.1 e imprime o endereco; outro endereco, porta invalida e opcao desconhecida sao recusados', async function (t) {
  const r = await rodar(['--prototipo']);
  t.after(function () { if (r.filho) r.filho.kill(); });
  assert.ok(r.filho, 'subiu: ' + r.saida);
  const json = await pedidoCru(r.porta, 'GET /simulado.json HTTP/1.1');
  assert.strictEqual(json.status, 200);
  assert.match(json.texto, /content-type: application\/json/i);
  const recusas = {};
  for (const args of [['--prototipo', '--endereco', '0.0.0.0'], ['--prototipo', '--porta', 'abc'],
    ['--prototipo', '--porta', '70000'], ['--desconhecida']]) {
    const e = await rodar(args);
    if (e.filho) e.filho.kill();
    assert.strictEqual(e.codigo, 2, args.join(' ') + ': ' + e.saida);
    assert.match(e.saida, /ERRO|uso:/, args.join(' '));
    recusas[args.join(' ')] = e.saida;
  }
  const fora = recusas['--prototipo --endereco 0.0.0.0'];
  assert.match(fora, /tire o --endereco/, 'diz o que fazer');
  assert.match(fora, /--endereco 127\.0\.0\.1/, 'o uso cita o --endereco');
});

test('pela linha de comando: a porta ocupada sai 1 e diz como escolher outra', async function (t) {
  const ocupante = http.createServer();
  await new Promise(function (r) { ocupante.listen(0, '127.0.0.1', r); });
  t.after(function () { ocupante.close(); });
  const r = await rodar(['--prototipo', '--porta', String(ocupante.address().port)]);
  t.after(function () { if (r.filho) r.filho.kill(); });
  assert.strictEqual(r.codigo, 1, r.saida);
  assert.match(r.saida, /ja esta em uso/);
  assert.match(r.saida, /--porta 0/);
});

// P2: a pagina do prototipo. A CSP do servidor (default-src 'self') barra script e estilo em linha e endereco de
// fora; o texto das sessoes e dado, entao o cliente so escreve por textContent. A logica sem tela (a fila, as
// contagens, os eventos, o tempo e o custo) mora em estado.js, que roda no navegador e aqui.
const PROTOTIPO = path.join(__dirname, '..', 'painel', 'prototipo');
const AGORA = Date.UTC(2026, 10, 26, 12, 0, 0);
// O evento i do simulado chega em AGORA + i * PASSO_MS.
const PASSO_MS = 4000;
function carregarEstado() { return require(path.join(PROTOTIPO, 'estado.js')); }
function idsDe(lista) { return lista.map(function (s) { return s.id; }); }

test('a pagina do prototipo cabe na CSP: script e estilo so de arquivo da pasta, nada de fora, texto nunca vira HTML', function () {
  const html = fs.readFileSync(path.join(PROTOTIPO, 'index.html'), 'utf8');
  assert.match(html, /^<!doctype html>/i);
  assert.match(html, /<html lang="pt-BR">/);
  assert.doesNotMatch(html, /<style/i, 'estilo em linha');
  assert.doesNotMatch(html, /\sstyle=/i, 'atributo style');
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i, 'manipulador em linha (onclick=...)');
  // Todo src e href, com aspas duplas, simples ou sem aspas, aponta para um arquivo desta pasta: sem esquema, sem
  // caminho absoluto e sem `..` (o servidor responde 400 a ele). A ancora do "pular para" fica na mesma pagina.
  const enderecos = [...html.matchAll(/\s(?:src|href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)]
    .map(function (m) { return m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3]; });
  for (const e of enderecos) {
    if (e.startsWith('#')) continue;
    assert.doesNotMatch(e, /^(?:[a-z][a-z0-9+.-]*:|\/|\\)|(?:^|[/\\])\.\.(?:[/\\]|$)/i, 'endereco de fora da pasta: ' + e);
    // Um endereco vazio, ou so com `?` ou `#`, vira a propria pasta, que existe: o que se quer e um arquivo.
    const arquivo = path.join(PROTOTIPO, e.split(/[?#]/)[0]);
    assert.ok(fs.existsSync(arquivo) && fs.statSync(arquivo).isFile(), 'endereco sem arquivo da pasta: "' + e + '"');
  }
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  assert.ok(scripts.length >= 2, 'estado.js e painel.js');
  for (const s of scripts) {
    assert.strictEqual(s[2].trim(), '', 'script em linha');
    assert.match(s[1], /\ssrc\s*=/, 'script sem src');
  }
  assert.ok(enderecos.includes('painel.css'), 'a folha de estilo');
  // Sem o icone, o navegador pede /favicon.ico, leva 404 e o console da captura sai com erro.
  assert.ok(enderecos.includes('icone.svg'), 'o icone da aba');
  for (const nome of ['painel.js', 'estado.js']) {
    const js = fs.readFileSync(path.join(PROTOTIPO, nome), 'utf8');
    assert.doesNotMatch(js, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/, nome);
    assert.doesNotMatch(js, /\.style\b|setAttribute\(\s*['"]style/, nome + ': estilo em linha pelo JS');
  }
  const css = fs.readFileSync(path.join(PROTOTIPO, 'painel.css'), 'utf8');
  assert.doesNotMatch(css, /@import|url\(\s*['"]?(?:[a-z]+:)?\/\//i, 'fonte ou imagem de fora');
});

// As regras do painel.css, sem os comentarios: o seletor (cada um da lista separada por virgula) e o corpo.
function regrasDoCss() {
  const css = fs.readFileSync(path.join(PROTOTIPO, 'painel.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(function (m) {
    return { seletores: m[1].split(',').map(function (s) { return s.trim(); }), corpo: m[2] };
  });
}

test('painel.css: o enfeite do content gerado nao e lido pelo leitor de tela', function () {
  // Um content com texto ("›", "▍", com aspas duplas ou simples) entra na arvore de acessibilidade e o leitor de tela
  // le o simbolo. A forma `content: "x" / ""` da o texto alternativo vazio; a declaracao simples antes dela fica para
  // o navegador que nao a entende, que descarta a segunda.
  const TEXTO = /^(?:"[^"]+"|'[^']+')/;
  const ALTERNATIVO_VAZIO = /\/\s*(?:""|'')\s*(?:!important)?$/;
  let comTexto = 0;
  for (const r of regrasDoCss()) {
    const valores = [...r.corpo.matchAll(/(?:^|;)\s*content\s*:\s*([^;]+)/g)].map(function (m) { return m[1].trim(); });
    if (!valores.some(function (v) { return TEXTO.test(v); })) continue;
    comTexto += 1;
    assert.ok(valores.some(function (v) { return TEXTO.test(v) && ALTERNATIVO_VAZIO.test(v); }),
      r.seletores.join(', ') + ': content com texto sem o alternativo vazio');
  }
  assert.ok(comTexto >= 2, 'a seta da tarefa e o cursor da fala');
});

test('painel.css: o nome do projeto no painel lateral encolhe e quebra', function () {
  // O nome do projeto no topo do painel lateral e um item de flex: sem min-width: 0, o nome comprido de uma palavra so
  // nao encolhe e vaza do painel. As declaracoes podem estar em mais de uma regra, ou numa lista de seletores.
  const corpos = regrasDoCss().filter(function (r) {
    return r.seletores.some(function (s) { return /^\.lateral__projeto\s*>/.test(s); });
  }).map(function (r) { return r.corpo; }).join(';');
  assert.ok(corpos, 'regra para o nome dentro de .lateral__projeto');
  assert.match(corpos, /min-width\s*:\s*0\b/);
  assert.match(corpos, /overflow-wrap\s*:\s*anywhere/);
});

test('estado.js: a fila tem o que espera pelo dono, por urgencia e depois pela espera mais longa', function () {
  const E = carregarEstado();
  const dados = painel.lerSimulado(SIMULADO);
  const st = E.criar(dados, AGORA);
  assert.deepStrictEqual(idsDe(E.fila(st)), ['s2', 's4']);
  assert.deepStrictEqual(E.contar(st), { precisa: 2, trabalhando: 3, parada: 2, concluida: 2 });
  assert.deepStrictEqual(E.contar(st, 'loja-online'), { precisa: 1, trabalhando: 1, parada: 0, concluida: 1 });
  assert.deepStrictEqual(E.contar(st, 'site-institucional'), { precisa: 0, trabalhando: 0, parada: 0, concluida: 0 });
  const s2 = E.sessao(st, 's2');
  assert.strictEqual(E.minutos(s2, AGORA), 14);
  assert.strictEqual(E.minutos(s2, AGORA + 60000), 15);
  // s5 entra com urgencia alta e espera mais curta que a s2; s9, media e mais curta que a s4.
  E.aplicar(st, { tipo: 'estado', sessao: 's9', estado: 'precisa',
    pedido: { tipo: 'permissao', urgencia: 'media', texto: 'Rodar um comando', comando: 'make ics' } }, AGORA);
  E.aplicar(st, { tipo: 'estado', sessao: 's5', estado: 'precisa',
    pedido: { tipo: 'pergunta', urgencia: 'alta', texto: 'Qual chave?', opcoes: [] } }, AGORA);
  assert.deepStrictEqual(idsDe(E.fila(st)), ['s2', 's5', 's4', 's9']);
  assert.strictEqual(E.custoTotal(E.criar(dados, AGORA)), 14.46);
});

test('estado.js: os eventos do simulado mudam a sessao, a fila e a maquina, sem mexer nos dados de entrada', function () {
  const E = carregarEstado();
  const dados = painel.lerSimulado(SIMULADO);
  const st = E.criar(dados, AGORA);
  const avisos = [];
  dados.eventos.forEach(function (ev, i) {
    const r = E.aplicar(st, ev, AGORA + i * PASSO_MS);
    if (r.aviso) avisos.push(r.aviso);
  });
  assert.deepStrictEqual(idsDe(E.fila(st)), ['s2', 's4', 's7']);
  const s1 = E.sessao(st, 's1');
  assert.strictEqual(s1.estado, 'concluida');
  assert.strictEqual(s1.custoUsd, 1.97);
  const falasDaS1 = dados.eventos.filter(function (e) { return e.tipo === 'mensagem' && e.sessao === 's1'; });
  assert.ok(falasDaS1.length, 'o simulado tem fala da s1');
  assert.strictEqual(s1.conversa[s1.conversa.length - 1].texto, falasDaS1[falasDaS1.length - 1].texto);
  const s7 = E.sessao(st, 's7');
  assert.strictEqual(s7.arquivos.length, 3, 'o arquivo que ja estava na lista nao duplica');
  const agendador = s7.arquivos.find(function (a) { return a.caminho === 'app/lembretes/agendador.py'; });
  assert.ok(agendador, 'o arquivo do evento esta na lista da s7');
  assert.strictEqual(agendador.mais, 81);
  assert.strictEqual(s7.pedido.arquivo, 'app/config/fuso.py');
  const mudancaDaS7 = dados.eventos.findLastIndex(function (e) { return e.tipo === 'estado' && e.sessao === 's7'; });
  assert.ok(mudancaDaS7 >= 0, 'o simulado muda o estado da s7');
  assert.strictEqual(E.minutos(s7, AGORA + mudancaDaS7 * PASSO_MS), 0, 'o tempo no estado zera quando o estado muda');
  assert.strictEqual(E.maquina(st, 'desktop-casa').conexao, 'offline');
  assert.deepStrictEqual(idsDe(st.sessoes.filter(function (s) { return E.semSinal(st, s); })), ['s3', 's4', 's6', 's8']);
  assert.strictEqual(avisos.length, 2, avisos.join(' | '));
  assert.match(avisos[0], /lembrete por e-mail/);
  assert.match(avisos[1], /desktop-casa/);
  E.aplicar(st, { tipo: 'arquivo', sessao: 's9', caminho: 'src/ics.js', mais: 3, menos: 0 }, AGORA);
  assert.deepStrictEqual(E.sessao(st, 's9').arquivos, [{ caminho: 'src/ics.js', mais: 3, menos: 0 }]);
  function daEntrada(id) { return dados.sessoes.find(function (s) { return s.id === id; }); }
  assert.strictEqual(daEntrada('s1').custoUsd, 1.84, 'criar copia os dados');
  assert.strictEqual(daEntrada('s7').pedido, undefined, 'aplicar nao escreve nos dados de entrada');
});

test('estado.js: o pedido sai da fila quando a sessao deixa de precisar; evento desconhecido nao muda nada', function () {
  const E = carregarEstado();
  const st = E.criar(painel.lerSimulado(SIMULADO), AGORA);
  assert.deepStrictEqual(E.aplicar(st, { tipo: 'estado', sessao: 's2', estado: 'trabalhando' }, AGORA).mudou, ['s2']);
  assert.strictEqual(E.sessao(st, 's2').pedido, undefined);
  assert.deepStrictEqual(idsDe(E.fila(st)), ['s4']);
  const antes = JSON.stringify(st);
  for (const ev of [
    { tipo: 'estado', sessao: 'x9', estado: 'parada' },
    { tipo: 'estado', sessao: 's1', estado: 'dormindo' },
    { tipo: 'cometa', sessao: 's1' },
    { tipo: 'maquina', maquina: 'nenhuma', conexao: 'offline' },
    { tipo: 'maquina', maquina: 'desktop-casa', conexao: 'talvez' },
    { tipo: 'custo', sessao: 's1', custoUsd: 'muito' },
    null,
  ]) {
    const r = E.aplicar(st, ev, AGORA);
    assert.deepStrictEqual(r.mudou, [], JSON.stringify(ev));
    assert.strictEqual(r.aviso, undefined, JSON.stringify(ev));
  }
  assert.strictEqual(JSON.stringify(st), antes);
});

test('estado.js: tempo e custo no formato pt-BR; responder so na sessao aberta pelo painel', function () {
  const E = carregarEstado();
  assert.strictEqual(E.formatarTempo(0), 'agora');
  assert.strictEqual(E.formatarTempo(-3), 'agora', 'relogio adiantado nao vira tempo negativo');
  assert.strictEqual(E.formatarTempo(6), '6 min');
  assert.strictEqual(E.formatarTempo(60), '1 h');
  assert.strictEqual(E.formatarTempo(95), '1 h 35 min');
  assert.strictEqual(E.formatarTempo(240), '4 h');
  assert.match(E.formatarCusto(1.84), /^US\$\s1,84$/);
  assert.match(E.formatarCusto(14.46), /^US\$\s14,46$/);
  assert.strictEqual(E.podeResponder({ origem: 'painel' }), true);
  assert.strictEqual(E.podeResponder({ origem: 'terminal' }), false);
});

test('estado.js: os rotulos da mesa e da fila: estado, urgencia, modelo, arquivos e o limite de cada origem', function () {
  const E = carregarEstado();
  assert.deepStrictEqual(E.ESTADOS.map(E.rotuloDoEstado), ['Precisa de você', 'Trabalhando', 'Parada', 'Concluída']);
  assert.strictEqual(E.rotuloDoEstado('dormindo'), 'Estado desconhecido');
  assert.strictEqual(E.rotuloDaUrgencia({ urgencia: 'alta' }), 'Urgência alta');
  assert.strictEqual(E.rotuloDaUrgencia({ urgencia: 'baixa' }), 'Urgência baixa');
  assert.strictEqual(E.rotuloDaUrgencia({ urgencia: 'qualquer' }), 'Urgência média', 'a mesma regra da fila');
  assert.strictEqual(E.rotuloDaUrgencia(undefined), 'Urgência média');
  assert.deepStrictEqual([{ urgencia: 'alta' }, { urgencia: 'baixa' }, { urgencia: 'qualquer' }, null].map(E.urgencia),
    ['alta', 'baixa', 'media', 'media']);
  assert.strictEqual(E.resumoDaContagem({ precisa: 2, trabalhando: 3, parada: 2, concluida: 2 }),
    '2 precisam de você, 3 trabalhando, 2 paradas, 2 concluídas');
  assert.strictEqual(E.resumoDaContagem({ precisa: 1, trabalhando: 0, parada: 1, concluida: 1 }),
    '1 precisa de você, 1 parada, 1 concluída');
  assert.strictEqual(E.resumoDaContagem({ precisa: 0, trabalhando: 0, parada: 0, concluida: 0 }), 'Nenhuma sessão');
  assert.strictEqual(E.nomeDoModelo('claude-opus-5-5'), 'Opus 5.5');
  assert.strictEqual(E.nomeDoModelo('claude-haiku-5-5'), 'Haiku 5.5');
  assert.strictEqual(E.nomeDoModelo('gpt-x'), 'gpt-x', 'nome de outro formato fica como veio');
  assert.strictEqual(E.nomeDoModelo(undefined), 'Modelo não informado');
  assert.strictEqual(E.resumoDosArquivos([]), 'Nenhum arquivo mudado');
  assert.strictEqual(E.resumoDosArquivos(undefined), 'Nenhum arquivo mudado');
  assert.strictEqual(E.resumoDosArquivos([{ caminho: 'a', mais: 81, menos: 9 }]), '1 arquivo, +81 −9');
  assert.strictEqual(E.resumoDosArquivos([{ caminho: 'a', mais: 1, menos: 0 }, { caminho: 'b', mais: 2, menos: 3 }]),
    '2 arquivos, +3 −3');
  // A contagem que nao e contagem (negativa, quebrada) fica fora da soma, como o evento ja barra.
  assert.strictEqual(E.resumoDosArquivos([{ caminho: 'a', mais: -3, menos: 1.5 }, { caminho: 'b', mais: 4, menos: 2 }]),
    '2 arquivos, +4 −2');
  assert.match(E.limiteDaMesa({ origem: 'painel' }), /^Aberta pelo painel: .*responder/);
  assert.match(E.limiteDaMesa({ origem: 'terminal' }), /^Aberta no terminal: .*aprovar ou negar.*responder, use o terminal/);
});

test('estado.js: entrada torta nao quebra nem suja a tela (dados nulos, item nulo, pedido sem texto, valor negativo)', function () {
  const E = carregarEstado();
  for (const torto of [null, undefined, 'texto', 7, []]) {
    const st = E.criar(torto, AGORA);
    assert.deepStrictEqual([st.maquinas, st.projetos, st.sessoes], [[], [], []], 'dados: ' + JSON.stringify(torto));
  }
  const st = E.criar({
    maquinas: [null, { id: 'm1', conexao: 'online' }],
    projetos: ['solto', { id: 'p1', nome: 'Um' }],
    sessoes: [null, { id: 'a', estado: 'parada', maquina: 'm1', projeto: 'p1', minutosNoEstado: -5,
      conversa: [null, { quem: 'agente', texto: 'oi' }, { quem: 'dono' }] }],
  }, AGORA);
  assert.deepStrictEqual([st.maquinas.length, st.projetos.length, st.sessoes.length], [1, 1, 1], 'item que nao e objeto sai');
  const a = E.sessao(st, 'a');
  // O grampo e no inicio do estado: sem ele, a sessao ficaria "no futuro" e furaria a ordem da fila.
  assert.strictEqual(a.desde, AGORA, 'minutos negativos no estado viram zero');
  assert.deepStrictEqual(a.conversa, [{ quem: 'agente', texto: 'oi' }], 'fala sem texto sai');
  assert.strictEqual(a.nome, 'a', 'sessao sem nome mostra o id');
  assert.strictEqual(st.maquinas[0].nome, 'm1', 'maquina sem nome mostra o id');
  assert.strictEqual(E.rotuloDoProjeto(st, a), 'Um');
  assert.strictEqual(E.rotuloDoProjeto(st, { projeto: 'p9' }), 'p9');
  assert.strictEqual(E.rotuloDoProjeto(st, {}), 'Sem projeto');
  // Sessao sem projeto vira projeto '' na borda: contar(st, undefined) conta todas, e a sala "Sem projeto" mentiria.
  const semProjeto = E.criar({ sessoes: [{ id: 'c', estado: 'parada' }, { id: 'd', estado: 'parada', projeto: 'p1' }] }, AGORA);
  assert.strictEqual(semProjeto.sessoes[0].projeto, '');
  assert.strictEqual(E.rotuloDoProjeto(semProjeto, semProjeto.sessoes[0]), 'Sem projeto');
  assert.strictEqual(E.contar(semProjeto, '').parada, 1);
  // Maquina que o painel nao conhece: nao ha sinal dela, entao a mesa nao pode dizer que tem.
  assert.strictEqual(E.semSinal(semProjeto, semProjeto.sessoes[0]), true);
  // O relogio que nao e numero nao vira NaN no tempo de estado.
  assert.strictEqual(E.criar({ sessoes: [{ id: 'b', estado: 'parada' }] }, 'ontem').sessoes[0].desde > 0, true);

  const nada = [
    { tipo: 'estado', sessao: 'a', estado: 'precisa', pedido: 'faca isto' },
    { tipo: 'estado', sessao: 'a', estado: 'precisa', pedido: ['x'] },
    { tipo: 'custo', sessao: 'a', custoUsd: -1 },
    { tipo: 'arquivo', sessao: 'a', caminho: '', mais: 1, menos: 0 },
    { tipo: 'arquivo', sessao: 'a', caminho: 'x.js', mais: -1, menos: 0 },
    { tipo: 'arquivo', sessao: 'a', caminho: 'x.js', mais: 1.5, menos: 0 },
    { tipo: 'mensagem', sessao: 'a', quem: 'x', texto: 'oi' },
    { tipo: 'mensagem', sessao: 'a', quem: 'agente' },
  ];
  const antes = JSON.stringify(st);
  for (const ev of nada) assert.deepStrictEqual(E.aplicar(st, ev, AGORA).mudou, [], JSON.stringify(ev));
  assert.strictEqual(JSON.stringify(st), antes, 'evento recusado nao muda o estado');
  const r0 = E.aplicar(st, null, AGORA);
  assert.ok(Object.isFrozen(r0) && Object.isFrozen(r0.mudou), 'a resposta vazia e compartilhada e nao pode ser mudada');

  const semTexto = E.aplicar(st, { tipo: 'estado', sessao: 'a', estado: 'precisa', pedido: { tipo: 'pergunta' } }, AGORA);
  assert.deepStrictEqual(semTexto.mudou, ['a']);
  assert.doesNotMatch(semTexto.aviso, /undefined/, semTexto.aviso);
  const pergunta = E.aplicar(st, { tipo: 'estado', sessao: 'a', estado: 'precisa', pedido: { tipo: 'pergunta', texto: 'Sigo?' } }, AGORA);
  assert.doesNotMatch(pergunta.aviso, /\?\.$/, 'texto que ja termina em pontuacao nao ganha ponto: ' + pergunta.aviso);

  assert.deepStrictEqual(E.alvoDoPedido({ tipo: 'permissao', comando: 'make' }), { rotulo: 'Comando: ', valor: 'make' });
  assert.deepStrictEqual(E.alvoDoPedido({ tipo: 'permissao', arquivo: 'a.py' }), { rotulo: 'Arquivo: ', valor: 'a.py' });
  assert.strictEqual(E.alvoDoPedido({ tipo: 'pergunta' }), null);
  assert.strictEqual(E.alvoDoPedido(undefined), null);
  assert.strictEqual(E.rotuloDaOpcao('Sim'), 'Sim');
  assert.strictEqual(E.rotuloDaOpcao({ rotulo: 'Nao' }), 'Nao');
  assert.strictEqual(E.rotuloDaOpcao({ id: 1 }), 'Opção sem rótulo');
  assert.strictEqual(E.rotuloDaOpcao(null), 'Opção sem rótulo');
  assert.deepStrictEqual([E.resumoDasOpcoes(['a']), E.resumoDasOpcoes(['a', 'b']), E.resumoDasOpcoes(undefined)],
    ['1 opção', '2 opções', '0 opções']);
  assert.deepStrictEqual(E.contar(st, 'p1'), { precisa: 1, trabalhando: 0, parada: 0, concluida: 0 });

  for (let i = 0; i < E.LIMITE_DA_CONVERSA + 5; i++) E.aplicar(st, { tipo: 'mensagem', sessao: 'a', quem: 'agente', texto: 'fala ' + i }, AGORA);
  assert.strictEqual(a.conversa.length, E.LIMITE_DA_CONVERSA, 'a conversa guarda so as ultimas falas');
  assert.strictEqual(a.conversa[a.conversa.length - 1].texto, 'fala ' + (E.LIMITE_DA_CONVERSA + 4));
});

// P3: o painel lateral decide pela sessao. Aprovar, negar e escolher a opcao valem nas duas origens; a resposta
// escrita, so na sessao aberta pelo painel. Sessao sem sinal nao recebe decisao: ela nao chegaria.
function ultimaFala(s) { return s.conversa[s.conversa.length - 1]; }

test('estado.js: decidir aprova, nega ou escolhe a opcao, tira o pedido da fila e devolve a sessao ao trabalho', function () {
  const E = carregarEstado();
  const dados = painel.lerSimulado(SIMULADO);
  const st = E.criar(dados, AGORA);
  const DEPOIS = AGORA + 30000;
  const r = E.decidir(st, 's4', 'aprovar', DEPOIS);
  assert.deepStrictEqual(r.mudou, ['s4']);
  assert.match(r.aviso, /^estorno parcial \(.+\) voltou a trabalhar\. Aprovado: npm run migrar -- --banco teste$/, r.aviso);
  const s4 = E.sessao(st, 's4');
  assert.deepStrictEqual(ultimaFala(s4), { quem: 'dono', texto: 'Aprovado: npm run migrar -- --banco teste' });
  assert.strictEqual(s4.estado, 'trabalhando');
  assert.strictEqual(s4.pedido, undefined);
  assert.strictEqual(s4.desde, DEPOIS, 'o tempo no estado zera');
  assert.deepStrictEqual(idsDe(E.fila(st)), ['s2']);

  const escolha = E.decidir(st, 's2', 0, DEPOIS);
  assert.deepStrictEqual(escolha.mudou, ['s2']);
  assert.deepStrictEqual(ultimaFala(E.sessao(st, 's2')), { quem: 'dono', texto: 'Escolhido: Capital (Recomendada)' });
  assert.deepStrictEqual(E.fila(st), []);

  const outro = E.criar(dados, AGORA);
  E.decidir(outro, 's4', 'negar', DEPOIS);
  assert.deepStrictEqual(ultimaFala(E.sessao(outro, 's4')), { quem: 'dono', texto: 'Negado: npm run migrar -- --banco teste' });
  assert.strictEqual(E.sessao(outro, 's4').estado, 'trabalhando', 'negada a permissao, o agente segue sem ela');
  // Permissao sem comando nem arquivo: a fala nao inventa o alvo.
  E.aplicar(outro, { tipo: 'estado', sessao: 's9', estado: 'precisa', pedido: { tipo: 'permissao', texto: 'Seguir?' } }, AGORA);
  E.decidir(outro, 's9', 'aprovar', DEPOIS);
  assert.deepStrictEqual(ultimaFala(E.sessao(outro, 's9')), { quem: 'dono', texto: 'Aprovado.' });
  // A escolha da opcao vale tambem na sessao do terminal: e decisao, nao conversa.
  E.aplicar(outro, { tipo: 'estado', sessao: 's7', estado: 'precisa',
    pedido: { tipo: 'pergunta', texto: 'Qual fuso?', opcoes: ['UTC', { rotulo: 'America/Sao_Paulo' }] } }, AGORA);
  assert.deepStrictEqual(E.decidir(outro, 's7', 1, DEPOIS).mudou, ['s7']);
  assert.deepStrictEqual(ultimaFala(E.sessao(outro, 's7')), { quem: 'dono', texto: 'Escolhido: America/Sao_Paulo' });
});

test('estado.js: decidir recusa o que nao cabe no pedido, a sessao que nao espera e a maquina sem sinal', function () {
  const E = carregarEstado();
  const st = E.criar(painel.lerSimulado(SIMULADO), AGORA);
  const antes = JSON.stringify(st);
  for (const [id, escolha] of [
    ['s2', 3], ['s2', -1], ['s2', 1.5], ['s2', '0'], ['s2', 'aprovar'], ['s2', null],
    ['s4', 0], ['s4', 'talvez'], ['s4', undefined],
    ['s1', 'aprovar'], ['x9', 'aprovar'],
  ]) {
    const r = E.decidir(st, id, escolha, AGORA);
    assert.deepStrictEqual(r.mudou, [], id + ' ' + JSON.stringify(escolha));
    assert.strictEqual(r.aviso, undefined, id + ' ' + JSON.stringify(escolha));
  }
  assert.strictEqual(JSON.stringify(st), antes, 'decisao recusada nao muda o estado');
  E.aplicar(st, { tipo: 'maquina', maquina: 'desktop-casa', conexao: 'offline' }, AGORA);
  const semSinal = JSON.stringify(st);
  assert.deepStrictEqual(E.decidir(st, 's4', 'aprovar', AGORA).mudou, [], 'a decisao nao chegaria a sessao');
  assert.strictEqual(JSON.stringify(st), semSinal);
  // Pergunta sem lista de opcoes nao tem o que escolher.
  E.aplicar(st, { tipo: 'estado', sessao: 's5', estado: 'precisa', pedido: { tipo: 'pergunta', texto: 'Qual?' } }, AGORA);
  assert.deepStrictEqual(E.decidir(st, 's5', 0, AGORA).mudou, []);
});

test('estado.js: responder so na sessao do painel, com texto de 1 a LIMITE_DA_RESPOSTA caracteres', function () {
  const E = carregarEstado();
  const dados = painel.lerSimulado(SIMULADO);
  const st = E.criar(dados, AGORA);
  const DEPOIS = AGORA + 30000;
  const antes = JSON.stringify(st);
  // a recusa diz o porque, para a tela nao dar ao dono a causa errada
  for (const [id, texto, recusa] of [
    ['s4', 'Pode rodar', 'terminal'], ['s2', '', 'vazia'], ['s2', '   ', 'vazia'], ['s2', 42, 'vazia'],
    ['s2', undefined, 'vazia'], ['s2', 'x'.repeat(E.LIMITE_DA_RESPOSTA + 1), 'longa'], ['x9', 'oi', 'sem-sessao'],
  ]) {
    const r = E.responder(st, id, texto, DEPOIS);
    assert.deepStrictEqual([r.mudou, r.recusa], [[], recusa], id + ' ' + String(texto).slice(0, 20));
  }
  assert.strictEqual(JSON.stringify(st), antes, 'resposta recusada nao muda o estado');

  const r = E.responder(st, 's2', '  Vale a capital.  ', DEPOIS);
  assert.deepStrictEqual(r.mudou, ['s2']);
  assert.strictEqual(r.recusa, undefined);
  assert.match(r.aviso, /^frete por CEP \(.+\) recebeu a resposta/, r.aviso);
  assert.match(r.aviso, /fila/, 'diz que o pedido saiu da fila');
  const s2 = E.sessao(st, 's2');
  assert.deepStrictEqual(ultimaFala(s2), { quem: 'dono', texto: 'Vale a capital.' });
  assert.strictEqual(s2.pedido, undefined);
  assert.strictEqual(s2.estado, 'trabalhando');
  assert.strictEqual(s2.desde, DEPOIS);
  assert.deepStrictEqual(idsDe(E.fila(st)), ['s4']);

  // Sessao que ja trabalha recebe a fala sem zerar o tempo no estado; a parada volta a trabalhar.
  const s1 = E.sessao(st, 's1');
  const desdeDaS1 = s1.desde;
  const r1 = E.responder(st, 's1', 'Use o cupom de teste', DEPOIS);
  assert.deepStrictEqual(r1.mudou, ['s1']);
  assert.doesNotMatch(r1.aviso, /fila/, 'sem pedido, nada saiu da fila: ' + r1.aviso);
  assert.strictEqual(s1.desde, desdeDaS1);
  E.responder(st, 's5', 'Pus a chave nova', DEPOIS);
  assert.strictEqual(E.sessao(st, 's5').estado, 'trabalhando');
  assert.deepStrictEqual(E.responder(st, 's2', 'x'.repeat(E.LIMITE_DA_RESPOSTA), DEPOIS).mudou, ['s2'], 'o limite cabe');

  E.aplicar(st, { tipo: 'maquina', maquina: 'desktop-casa', conexao: 'offline' }, AGORA);
  const semSinal = E.responder(st, 's6', 'oi', DEPOIS);
  assert.deepStrictEqual([semSinal.mudou, semSinal.recusa], [[], 'sem-sinal'], 'a s6 e do painel, mas a maquina dela esta sem sinal');
});

// Duas sessoes com pedido de id conhecido, na mesma maquina: a do painel (pergunta) e a do terminal (permissao).
function comPedidos(E) {
  return E.criar({ maquinas: [{ id: 'm1', nome: 'Notebook', conexao: 'online' }], projetos: [], sessoes: [
    { id: 'p', origem: 'painel', maquina: 'm1', estado: 'precisa', pedido: { id: 'p1', tipo: 'pergunta', texto: 'Qual?' } },
    { id: 't', origem: 'terminal', maquina: 'm1', estado: 'precisa',
      pedido: { id: 'p2', tipo: 'permissao', texto: 'Rodar?', comando: 'ls' } },
  ] }, AGORA);
}

// A resposta ao pedido que voltou para o terminal nao chegaria a ninguem, e a mesa diria que ele saiu da fila.
test('estado.js: responder recusa o pedido que ja voltou para o terminal, sem mexer na sessao', function () {
  const E = carregarEstado();
  const st = comPedidos(E);
  E.aplicar(st, { tipo: 'voltou', sessao: 'p', pedido: 'p1' }, AGORA);
  const antes = JSON.stringify(st);
  const r = E.responder(st, 'p', 'Vale a capital.', AGORA + 1000);
  assert.deepStrictEqual([r.mudou, r.recusa], [[], 'voltou']);
  assert.strictEqual(JSON.stringify(st), antes);
});

// Quem decidiu foi o servidor: a aba que ve a maquina sem sinal aplica a decisao igual, so o clique dela segue recusado.
test('estado.js: o evento decisao do servidor vale com a maquina sem sinal nesta aba', function () {
  const E = carregarEstado();
  const st = comPedidos(E);
  E.aplicar(st, { tipo: 'maquina', maquina: 'm1', conexao: 'offline' }, AGORA);
  assert.deepStrictEqual(E.decidir(st, 't', 'aprovar', AGORA).mudou, [], 'o clique desta aba segue recusado');
  const r = E.aplicar(st, { tipo: 'decisao', sessao: 't', pedido: 'p2', escolha: 'aprovar' }, AGORA + 1000);
  assert.deepStrictEqual(r.mudou, ['t']);
  const t = E.sessao(st, 't');
  assert.deepStrictEqual([t.estado, t.pedido, t.desde], ['trabalhando', undefined, AGORA + 1000]);
  assert.deepStrictEqual(ultimaFala(t), { quem: 'dono', texto: 'Aprovado: ls' });
  assert.deepStrictEqual(E.aplicar(st, { tipo: 'decisao', sessao: 't', pedido: 'p2', escolha: 'aprovar' }, AGORA).mudou, [],
    'a mesma decisao de novo');
  assert.deepStrictEqual(E.aplicar(st, { tipo: 'decisao', sessao: 'p', pedido: 'p1', escolha: 'talvez' }, AGORA).mudou, [],
    'a escolha que nao cabe no pedido');
  const semFila = E.criar({ maquinas: [{ id: 'm1', nome: 'Notebook', conexao: 'online' }], projetos: [], sessoes: [
    { id: 'w', origem: 'terminal', maquina: 'm1', estado: 'trabalhando', pedido: { id: 'p3', tipo: 'permissao', comando: 'ls' } },
  ] }, AGORA);
  assert.deepStrictEqual(E.aplicar(semFila, { tipo: 'decisao', sessao: 'w', pedido: 'p3', escolha: 'aprovar' }, AGORA).mudou, [],
    'a sessao que trabalha nao esta na fila, mesmo com um pedido velho nos dados');
  assert.deepStrictEqual(E.decidir(semFila, 'w', 'aprovar', AGORA).mudou, [], 'o clique tambem');
});

// A sessao sem origem valida nos dados e do terminal, como a mesa nova do painel ao vivo: a origem fica escrita na
// sessao, e o custo, o limite da mesa e o responder leem a mesma.
test('estado.js: a sessao sem origem valida nos dados nasce do terminal', function () {
  const E = carregarEstado();
  const st = E.criar({ sessoes: [{ id: 'x' }, { id: 'y', origem: 'outra' }, { id: 'z', origem: 'painel' }] }, AGORA);
  assert.deepStrictEqual(st.sessoes.map(function (s) { return s.origem; }), ['terminal', 'terminal', 'painel']);
  assert.strictEqual(E.custoDaSessao(E.sessao(st, 'x')), 'custo não informado pelo terminal');
  assert.match(E.limiteDaMesa(E.sessao(st, 'x')), /^Aberta no terminal: /);
});

test('estado.js: a visao de equipe soma sessoes, estados, custo, arquivos e a ultima atividade por projeto e por maquina', function () {
  const E = carregarEstado();
  const dados = painel.lerSimulado(SIMULADO);
  const st = E.criar(dados, AGORA);
  const MIN = 60000;
  const eq = E.equipe(st);
  function linha(lista, id) {
    const l = lista.find(function (x) { return x.id === id; });
    assert.ok(l, 'a linha ' + id);
    return [l.sessoes, l.estados, l.custoUsd, l.arquivos, l.atividade];
  }
  function est(precisa, trabalhando, parada, concluida) { return { precisa, trabalhando, parada, concluida }; }
  assert.deepStrictEqual(eq.projetos.map(function (p) { return p.id; }),
    ['loja-online', 'api-pagamentos', 'app-agenda', 'site-institucional'], 'na ordem do simulado, com o projeto vazio');
  assert.deepStrictEqual(linha(eq.projetos, 'loja-online'), [3, est(1, 1, 0, 1), 4.56, 5, AGORA - 6 * MIN]);
  assert.deepStrictEqual(linha(eq.projetos, 'api-pagamentos'), [3, est(1, 1, 1, 0), 4.56, 4, AGORA - 2 * MIN]);
  assert.deepStrictEqual(linha(eq.projetos, 'app-agenda'), [3, est(0, 1, 1, 1), 5.34, 4, AGORA - 11 * MIN]);
  assert.deepStrictEqual(linha(eq.projetos, 'site-institucional'), [0, est(0, 0, 0, 0), 0, 0, null]);
  assert.deepStrictEqual([eq.projetos[0].nome, eq.projetos[0].cor], ['loja-online', 'amber']);
  assert.deepStrictEqual(linha(eq.maquinas, 'notebook-trabalho'), [5, est(1, 2, 2, 0), 8.44, 7, AGORA - 6 * MIN]);
  assert.deepStrictEqual(linha(eq.maquinas, 'desktop-casa'), [4, est(1, 1, 0, 2), 6.02, 6, AGORA - 2 * MIN]);
  assert.strictEqual(eq.maquinas[0].conexao, 'online');
  assert.deepStrictEqual([eq.total.sessoes, eq.total.estados, eq.total.custoUsd, eq.total.arquivos, eq.total.atividade],
    [9, est(2, 3, 2, 2), 14.46, 13, AGORA - 2 * MIN]);

  // Todo evento aceito da sessao conta como atividade, o custo tambem.
  const custo = dados.eventos.find(function (e) { return e.tipo === 'custo' && e.sessao === 's1'; });
  E.aplicar(st, custo, AGORA + 4000);
  const loja = E.equipe(st).projetos[0];
  assert.deepStrictEqual([loja.custoUsd, loja.atividade], [Math.round((4.56 - 1.84 + custo.custoUsd) * 100) / 100, AGORA + 4000]);

  // Projeto e maquina que as listas nao trazem ganham linha propria, com o id como nome.
  const solto = E.criar({ maquinas: [], projetos: [], sessoes: [
    { id: 'a', estado: 'parada', projeto: 'p9', maquina: 'm9', custoUsd: 1 },
    { id: 'b', estado: 'parada' },
  ] }, AGORA);
  const eqs = E.equipe(solto);
  assert.deepStrictEqual(eqs.projetos.map(function (p) { return [p.id, p.nome, p.sessoes]; }), [['p9', 'p9', 1], ['', 'Sem projeto', 1]]);
  assert.deepStrictEqual(eqs.maquinas.map(function (m) { return [m.id, m.nome, m.conexao, m.sessoes]; }),
    [['m9', 'm9', 'offline', 1], ['', 'Sem máquina', 'offline', 1]]);
  assert.deepStrictEqual(idsDe(E.todosOsProjetos(solto)), ['p9', '']);
});

test('estado.js: o trecho do diff vira linhas tipadas, com teto, e o evento arquivo guarda ou tira o trecho', function () {
  const E = carregarEstado();
  assert.deepStrictEqual(E.linhasDoTrecho({ trecho: ['@@ -10,3 +10,4 @@', ' a', '-b', '+c', 'd', '', 7, null] }), {
    linhas: [
      { tipo: 'lugar', texto: '@@ -10,3 +10,4 @@' },
      { tipo: 'igual', texto: 'a' },
      { tipo: 'menos', texto: 'b' },
      { tipo: 'mais', texto: 'c' },
      { tipo: 'igual', texto: 'd' },
      { tipo: 'igual', texto: '' },
    ],
    cortadas: 0,
  });
  const longo = E.linhasDoTrecho({ trecho: Array.from({ length: E.LIMITE_DO_TRECHO + 5 }, function (_, i) { return '+l' + i; }) });
  assert.strictEqual(longo.linhas.length, E.LIMITE_DO_TRECHO);
  assert.strictEqual(longo.cortadas, 5);
  for (const torto of [undefined, null, {}, { trecho: 'x' }, { trecho: {} }]) {
    assert.deepStrictEqual(E.linhasDoTrecho(torto), { linhas: [], cortadas: 0 }, JSON.stringify(torto));
  }

  const st = E.criar(painel.lerSimulado(SIMULADO), AGORA);
  const trecho = ['@@ -1 +1,2 @@', '+export default x;'];
  const ev = { tipo: 'arquivo', sessao: 's9', caminho: 'src/ics.js', mais: 1, menos: 0, trecho };
  assert.deepStrictEqual(E.aplicar(st, ev, AGORA).mudou, ['s9']);
  trecho.push('+depois');
  assert.deepStrictEqual(E.sessao(st, 's9').arquivos, [{ caminho: 'src/ics.js', mais: 1, menos: 0,
    trecho: ['@@ -1 +1,2 @@', '+export default x;'] }], 'o trecho e copiado do evento');
  E.aplicar(st, { tipo: 'arquivo', sessao: 's9', caminho: 'src/ics.js', mais: 4, menos: 0 }, AGORA);
  assert.deepStrictEqual(E.sessao(st, 's9').arquivos, [{ caminho: 'src/ics.js', mais: 4, menos: 0 }],
    'o arquivo atualizado sem trecho perde o trecho velho, que ja nao bate com as contagens');
  const antes = JSON.stringify(st);
  for (const torto of ['x', {}, 3]) {
    assert.deepStrictEqual(E.aplicar(st, { tipo: 'arquivo', sessao: 's9', caminho: 'src/ics.js', mais: 1, menos: 0, trecho: torto }, AGORA).mudou,
      [], JSON.stringify(torto));
  }
  assert.strictEqual(JSON.stringify(st), antes);
  // O trecho guardado para no teto, numa aba aberta o dia inteiro; a conta do que foi cortado chega a tela igual.
  const grande = ['@@ -1,0 +1,100 @@'].concat(Array.from({ length: 100 }, function (_, i) { return '+linha ' + i; }));
  E.aplicar(st, { tipo: 'arquivo', sessao: 's9', caminho: 'src/grande.js', mais: 100, menos: 0, trecho: grande }, AGORA);
  const guardado = E.sessao(st, 's9').arquivos.find(function (a) { return a.caminho === 'src/grande.js'; });
  assert.strictEqual(guardado.trecho.length, E.LIMITE_DO_TRECHO);
  assert.deepStrictEqual(E.linhasDoTrecho(guardado).cortadas, grande.length - E.LIMITE_DO_TRECHO);
  // o arquivo que volta com trecho curto perde a conta velha do que foi cortado
  E.aplicar(st, { tipo: 'arquivo', sessao: 's9', caminho: 'src/grande.js', mais: 1, menos: 0, trecho: ['@@ -1 +1 @@', '+x'] }, AGORA);
  assert.deepStrictEqual(E.linhasDoTrecho(guardado).cortadas, 0);
  // O simulado traz trecho: o painel lateral tem diff para mostrar.
  const comTrecho = painel.lerSimulado(SIMULADO).sessoes.filter(function (s) {
    return s.arquivos.some(function (a) { return E.linhasDoTrecho(a).linhas.length > 0; });
  });
  assert.ok(comTrecho.length >= 3, 'sessoes com trecho no simulado: ' + idsDe(comTrecho).join(', '));
});

test('estado.js: o pedido novo devolve `chamado`, para a notificacao do navegador; o resto nao', function () {
  const E = carregarEstado();
  const dados = painel.lerSimulado(SIMULADO);
  const st = E.criar(dados, AGORA);
  const chamados = [];
  dados.eventos.forEach(function (ev, i) {
    const r = E.aplicar(st, ev, AGORA + i * PASSO_MS);
    if (r.chamado !== undefined) chamados.push(r.chamado);
  });
  assert.deepStrictEqual(chamados, ['s7'], 'so a s7 passa a precisar do dono; a maquina sem sinal so avisa');
  // a decisao aceita (a recusada tambem nao tem `chamado`, e nao provaria nada)
  const decidida = E.decidir(st, 's7', 'aprovar', AGORA);
  assert.deepStrictEqual(decidida.mudou, ['s7']);
  assert.strictEqual(decidida.chamado, undefined);
});

test('o servidor diz o que fazer: 403 e 405 com o endereco certo, JSON quebrado com linha e coluna, falha de subida em portugues', async function (t) {
  const servidor = await subir(t, { pasta: pastaDeTeste(t), eventos: [] });
  const porta = servidor.address().port;
  const endereco = 'http://127.0.0.1:' + porta + '/';
  const post = await pedidoCru(porta, 'POST / HTTP/1.1');
  assert.strictEqual(post.status, 405);
  assert.ok(post.texto.includes(endereco), post.texto);
  const host = await pedidoCru(porta, 'GET / HTTP/1.1', 'exemplo.invalid');
  assert.strictEqual(host.status, 403);
  assert.ok(host.texto.includes(endereco), host.texto);

  const arquivo = path.join(pastaTemporaria(t), 'simulado.json');
  fs.writeFileSync(arquivo, '{"eventos": [],}');
  assert.throws(function () { painel.lerSimulado(arquivo); }, function (e) {
    return e.message.indexOf(arquivo) !== -1 && /linha 1, coluna 16/.test(e.message) &&
      !/position|Unexpected|Expected/.test(e.message);
  });

  assert.match(painel.motivoDaFalha({ code: 'EADDRINUSE' }, 4817), /^a porta 4817 ja esta em uso; .*--porta 0/);
  const acesso = painel.motivoDaFalha({ code: 'EACCES', message: 'listen EACCES: permission denied' }, 80);
  assert.match(acesso, /permissao/);
  assert.match(acesso, /--porta/);
  assert.doesNotMatch(acesso, /permission denied/, 'sem a mensagem do Node em ingles');
  // o erro que o painel nao conhece vai com o texto do sistema, o unico que diz a causa; a porta so como hipotese
  const outra = painel.motivoDaFalha({ code: 'EXYZ', message: 'listen EXYZ: boom' }, 1);
  assert.strictEqual(outra, 'nao deu para escutar na porta 1 (listen EXYZ: boom); se a causa for a porta, escolha outra com ' +
    '--porta N, ou --porta 0 para uma livre');
  assert.match(painel.motivoDaFalha({ code: 'EXYZ' }, 1), /\(EXYZ\)/);
  assert.match(painel.motivoDaFalha({}, 1), /\(erro sem codigo nem mensagem\)/);
});

// Fase 3, passo P2: o modo ao vivo. O gancho das sessoes manda cada nota ao /gancho, com o token da ponte, e espera a
// decisao no /decisao; a aba entra pela chave que o terminal imprime, que vira o cookie, e so com ele le o retrato
// (/dados.json), os eventos (/eventos) e decide (/decidir). O pedido de permissao so fica no painel enquanto uma aba
// visivel pode decidir; senao volta para o terminal.
const rede = require('./lib/painel-rede.js');
const ponteDoPainel = require(path.join(__dirname, '..', 'scripts', 'lib', 'painel-ponte.js'));
const ID_VIVO = 'b7e3c1d2-4f5a-4b6c-9d8e-0a1b2c3d4e5f';
function nota(evento, extra) { return Object.assign({ sessao: ID_VIVO, evento, cwd: 'C:\\dev\\loja' }, extra); }
const PEDE = nota('PermissionRequest', { ferramenta: 'PowerShell', comando: 'echo sonda > feito.txt',
  descricao: 'Cria o arquivo da sonda' });
function mesa(d) { return d.sessoes.find(function (s) { return s.id === ID_VIVO; }); }
function precisa(e) { return e.tipo === 'estado' && e.dado.estado === 'precisa'; }

test('ao vivo: /gancho e /decisao pedem o token, e o corpo do /gancho tem teto e forma', async function (t) {
  const { porta } = await rede.subirVivo(t);
  for (const token of [null, 'c3'.repeat(32), rede.TOKEN.slice(1)]) {
    const r = await rede.pedir(porta, { metodo: 'POST', caminho: '/gancho', corpo: nota('SessionStart'),
      cabecalhos: token === null ? {} : { 'X-Painel-Token': token } });
    assert.strictEqual(r.status, 401, 'token ' + token);
  }
  assert.strictEqual((await rede.decisao(porta, 'x', 'c3'.repeat(32))).status, 401);
  assert.strictEqual((await rede.pedir(porta, { caminho: '/decisao?pedido=x' })).status, 401);
  const grande = JSON.stringify(nota('UserPromptSubmit', { texto: 'x'.repeat(300 * 1024) }));
  assert.strictEqual((await rede.gancho(porta, grande)).status, 413, 'com Content-Length');
  const emPedacos = await rede.pedir(porta, { metodo: 'POST', caminho: '/gancho', corpo: grande, semTamanho: true,
    cabecalhos: { 'Content-Type': 'application/json', 'X-Painel-Token': rede.TOKEN } });
  assert.strictEqual(emPedacos.status, 413, 'em pedacos');
  assert.strictEqual((await rede.gancho(porta, '{ quebrado')).status, 400);
  assert.strictEqual((await rede.gancho(porta, '[1]')).status, 400);
  const ok = await rede.gancho(porta, nota('SessionStart'));
  assert.deepStrictEqual([ok.status, ok.json], [200, { segurar: false }], ok.texto);
  assert.deepStrictEqual((await rede.gancho(porta, nota('Nada'))).json, { segurar: false }, 'a nota que nao se entende');
  const desconhecido = await rede.decisao(porta, 'f'.repeat(32));
  assert.deepStrictEqual([desconhecido.status, desconhecido.json], [200, { decisao: null }]);
  assert.strictEqual((await rede.pedir(porta, { metodo: 'GET', caminho: '/gancho' })).status, 405);
});

// O gancho pergunta antes de mandar a nota: so o painel que tem o token sabe responder o HMAC do numero. A ponte velha de
// um painel que caiu pode apontar para uma porta que outro processo ocupou.
test('ao vivo: /ola responde a prova do token para o numero do gancho, sem pedir o token', async function (t) {
  const { porta } = await rede.subirVivo(t);
  const numero = 'd4'.repeat(32);
  const r = await rede.pedir(porta, { caminho: '/ola?numero=' + numero });
  assert.deepStrictEqual([r.status, r.json], [200, { prova: ponteDoPainel.prova(rede.TOKEN, numero) }], r.texto);
  assert.notStrictEqual(r.json.prova, ponteDoPainel.prova('c3'.repeat(32), numero), 'a prova depende do token');
  for (const ruim of ['', 'curto', 'G'.repeat(64), 'd4'.repeat(33)]) {
    assert.strictEqual((await rede.pedir(porta, { caminho: '/ola?numero=' + ruim })).status, 400, 'numero ' + ruim);
  }
  assert.strictEqual((await rede.pedir(porta, { caminho: '/ola' })).status, 400, 'sem numero');
  assert.strictEqual((await rede.pedir(porta, { metodo: 'POST', caminho: '/ola?numero=' + numero, corpo: '{}' })).status, 405);
  const outroHost = await rede.pedir(porta, { caminho: '/ola?numero=' + numero, cabecalhos: { Host: 'example.test:' + porta } });
  assert.strictEqual(outroHost.status, 403, 'o Host conferido vale tambem aqui');
});

test('ao vivo: a chave do terminal vira o cookie da aba, e sem ele o retrato e os eventos recusam', async function (t) {
  const { porta } = await rede.subirVivo(t);
  const entrar = await rede.pedir(porta, { caminho: '/?chave=' + rede.CHAVE });
  assert.strictEqual(entrar.status, 302);
  assert.strictEqual(entrar.cabecalhos.location, '/');
  const cookie = String(entrar.cabecalhos['set-cookie']);
  assert.ok(cookie.startsWith('painel_' + porta + '=' + rede.CHAVE + ';'), cookie);
  for (const parte of ['HttpOnly', 'SameSite=Strict', 'Path=/']) assert.ok(cookie.includes(parte), parte + ': ' + cookie);
  const errada = await rede.pedir(porta, { caminho: '/?chave=' + 'c3'.repeat(32) });
  assert.strictEqual(errada.status, 401);
  assert.match(errada.texto, /terminal/, 'diz onde esta o endereco certo');
  for (const c of [undefined, rede.cookie(porta, 'c3'.repeat(32)), 'painel_1=' + rede.CHAVE]) {
    const r = await rede.pedir(porta, { caminho: '/dados.json', cabecalhos: c === undefined ? {} : { Cookie: c } });
    assert.strictEqual(r.status, 401, 'cookie ' + c);
    assert.match(r.texto, /terminal/);
  }
  assert.strictEqual((await rede.pedir(porta, { caminho: '/eventos' })).status, 401);
  const d = await rede.dados(porta);
  assert.strictEqual(d.status, 200);
  assert.match(d.cabecalhos['content-type'], /application\/json/);
  assert.deepStrictEqual([d.json.modo, d.json.seq, d.json.sessoes, d.json.maquinas.map(function (m) { return m.id; })],
    ['ao-vivo', 0, [], ['local']]);
  assert.strictEqual((await rede.pedir(porta, { caminho: '/' })).status, 200, 'a pagina abre sem a chave');
  assert.strictEqual((await rede.pedir(porta, { caminho: '/painel.css' })).status, 200);
  for (const r of [entrar, errada, d]) assert.ok(!r.texto.includes(rede.TOKEN), 'o token nunca sai');
});

test('ao vivo: os eventos saem com id crescente, o retrato diz ate onde ja tem, e a batida mantem a conexao', async function (t) {
  const { porta } = await rede.subirVivo(t, { batidaMs: 50 });
  const aba = await rede.abrirAba(t, porta);
  assert.strictEqual(aba.status, 200);
  await rede.gancho(porta, nota('SessionStart', { fonte: 'startup' }));
  await rede.gancho(porta, nota('UserPromptSubmit', { texto: 'Arrume o carrinho' }));
  await aba.esperar(function (e) { return e.tipo === 'mensagem'; }, 'a fala do dono');
  const ids = aba.eventos.map(function (e) { return e.id; });
  assert.deepStrictEqual(ids, ids.map(function (x, i) { return i + 1; }), 'ids 1, 2, 3...');
  assert.deepStrictEqual(aba.eventos.map(function (e) { return e.tipo; }), ['sessao', 'sessao', 'estado', 'mensagem']);
  assert.ok(aba.eventos.every(function (e) { return e.tipo === e.dado.tipo; }), 'event: e o tipo do evento');
  const d = (await rede.dados(porta)).json;
  assert.strictEqual(d.seq, ids[ids.length - 1]);
  assert.deepStrictEqual([mesa(d).nome, mesa(d).estado], ['Arrume o carrinho', 'trabalhando']);
  await aba.esperarBatida();
});

// A batida que vence entre o fechar e o 'close' da resposta nao escreve depois do fim: no Node, isso e um
// ERR_STREAM_WRITE_AFTER_END sem quem ouca. A resposta falsa so emite 'close' no fim do teste, o pior caso da janela.
test('ao vivo: depois do fechar, a batida nao escreve na aba ja encerrada', async function (t) {
  const { criarVivo } = require(path.join(__dirname, '..', 'scripts', 'lib', 'painel-rotas.js'));
  const { EventEmitter } = require('events');
  const rotas = criarVivo({ token: rede.TOKEN, chave: rede.CHAVE, batidaMs: 5, cabecalhos: function (x) { return x; } });
  const escritas = [];
  const res = Object.assign(new EventEmitter(), {
    writableEnded: false, writableLength: 0, depoisDoFim: 0,
    writeHead: function () {},
    write: function (bloco) {
      if (this.writableEnded) this.depoisDoFim += 1;
      escritas.push(bloco);
      return true;
    },
    end: function () { this.writableEnded = true; },
  });
  t.after(function () { res.emit('close'); });
  const porta = 47999;
  const req = { method: 'GET', headers: { cookie: rede.cookie(porta) } };
  const query = new URLSearchParams('cliente=' + rede.CLIENTE + '&visivel=1');
  assert.strictEqual(rotas.atender(req, res, '/eventos', query, porta), true);
  const ate = Date.now() + 5000;
  while (!escritas.includes(': batida\n\n') && Date.now() < ate) {
    await new Promise(function (ok) { setTimeout(ok, 5); });
  }
  assert.ok(escritas.includes(': batida\n\n'), 'a batida escreve enquanto a aba esta aberta');
  rotas.fechar();
  assert.strictEqual(res.writableEnded, true, 'o fechar encerra a aba');
  await new Promise(function (ok) { setTimeout(ok, 60); });
  assert.strictEqual(res.depoisDoFim, 0, 'nenhuma escrita depois do fim');
});

test('ao vivo: /decidir pede o cabecalho do painel, o cookie e a mesma origem, e so decide o pedido que o painel segura', async function (t) {
  const { porta } = await rede.subirVivo(t);
  const aba = await rede.abrirAba(t, porta);
  const r = await rede.gancho(porta, PEDE);
  assert.strictEqual(r.json.segurar, true, r.texto);
  const pedido = r.json.pedido;
  assert.match(pedido, /^[0-9a-f]{32}$/);
  assert.strictEqual((await aba.esperar(precisa)).dado.pedido.id, pedido, 'a aba recebe o pedido com o id');
  const certo = { sessao: ID_VIVO, pedido, escolha: 'aprovar' };
  const recusas = [
    [{ 'X-Painel': undefined }, certo, 403], [{ Cookie: undefined }, certo, 401],
    [{ Origin: 'http://exemplo.invalid' }, certo, 403], [{ Origin: 'http://127.0.0.1:1' }, certo, 403],
    [{ 'Sec-Fetch-Site': 'cross-site' }, certo, 403],
    [{}, Object.assign({}, certo, { escolha: 'talvez' }), 400], [{}, '{ quebrado', 400],
    [{}, Object.assign({}, certo, { pedido: 'f'.repeat(32) }), 409],
    [{}, Object.assign({}, certo, { sessao: 'outra' }), 409],
  ];
  for (const [cab, corpo, status] of recusas) {
    const x = await rede.decidir(porta, corpo, cab);
    assert.strictEqual(x.status, status, JSON.stringify(cab) + ' ' + JSON.stringify(corpo) + ': ' + x.texto);
  }
  assert.strictEqual((await rede.decidir(porta, Object.assign({}, certo, { pedido: 'f'.repeat(32) }))).json.motivo, 'voltou');
  const sim = await rede.decidir(porta, certo, { Origin: undefined, 'Sec-Fetch-Site': undefined });
  assert.deepStrictEqual([sim.status, sim.json], [200, { ok: true }], 'sem Origin nem Sec-Fetch-Site tambem vale');
  const de2 = await rede.decidir(porta, Object.assign({}, certo, { escolha: 'negar' }));
  assert.deepStrictEqual([de2.status, de2.json], [409, { ok: false, motivo: 'decidido' }]);
  await aba.esperar(function (e) { return e.tipo === 'decisao' && e.dado.pedido === pedido; }, 'a decisao');
  assert.deepStrictEqual((await rede.decisao(porta, pedido)).json, { decisao: 'aprovar' }, 'a decisao espera o gancho');
  assert.deepStrictEqual((await rede.decisao(porta, pedido)).json, { decisao: null }, 'e sai depois de entregue');
});

test('ao vivo: o pedido que ninguem ve volta para o terminal: sem aba, aba escondida, aba que fecha ou some, prazo e pedido novo', async function (t) {
  const { porta } = await rede.subirVivo(t, { folgaMs: 50 });
  assert.deepStrictEqual((await rede.gancho(porta, PEDE)).json, { segurar: false }, 'sem aba');
  assert.strictEqual(mesa((await rede.dados(porta)).json).pedido.voltou, true, 'a mesa diz que voltou');
  const escondida = await rede.abrirAba(t, porta, { visivel: false, cliente: 'aba-escondida' });
  assert.deepStrictEqual((await rede.gancho(porta, PEDE)).json, { segurar: false }, 'so aba escondida');
  await escondida.esperar(function (e) { return e.tipo === 'voltou'; }, 'o voltou');

  const aba = await rede.abrirAba(t, porta);
  const r1 = (await rede.gancho(porta, PEDE)).json;
  assert.strictEqual(r1.segurar, true);
  assert.deepStrictEqual((await rede.presenca(porta, { cliente: rede.CLIENTE, visivel: false })).json, { ok: true });
  assert.deepStrictEqual((await rede.decisao(porta, r1.pedido)).json, { decisao: null }, 'a aba que some');
  await escondida.esperar(function (e) { return e.tipo === 'voltou' && e.dado.pedido === r1.pedido; });
  assert.strictEqual((await rede.presenca(porta, { cliente: 'nunca-abriu', visivel: true })).status, 404);
  assert.strictEqual((await rede.presenca(porta, { cliente: rede.CLIENTE, visivel: true })).status, 200);

  const r2 = (await rede.gancho(porta, PEDE)).json;
  const r3 = (await rede.gancho(porta, PEDE)).json;
  assert.ok(r2.segurar && r3.segurar && r2.pedido !== r3.pedido);
  assert.deepStrictEqual((await rede.decisao(porta, r2.pedido)).json, { decisao: null }, 'o pedido novo solta o velho');
  aba.fechar();
  assert.deepStrictEqual((await rede.decisao(porta, r3.pedido)).json, { decisao: null }, 'a ultima aba visivel fecha');
});

test('ao vivo: o prazo vence, o SessionEnd solta o pedido, e fechar o servidor responde quem espera', async function (t) {
  const curto = await rede.subirVivo(t, { prazoMs: 100 });
  await rede.abrirAba(t, curto.porta);
  const r1 = (await rede.gancho(curto.porta, PEDE)).json;
  assert.strictEqual(r1.segurar, true);
  assert.deepStrictEqual((await rede.decisao(curto.porta, r1.pedido)).json, { decisao: null }, 'o prazo');

  const p = await rede.subirVivo(t);
  const aba = await rede.abrirAba(t, p.porta);
  const r2 = (await rede.gancho(p.porta, PEDE)).json;
  const espera2 = rede.decisao(p.porta, r2.pedido);
  await rede.gancho(p.porta, nota('SessionEnd', { motivo: 'prompt_input_exit' }));
  assert.deepStrictEqual((await espera2).json, { decisao: null }, 'o SessionEnd');
  assert.strictEqual(mesa((await rede.dados(p.porta)).json).estado, 'concluida');
  const tarde = await rede.decidir(p.porta, { sessao: ID_VIVO, pedido: r2.pedido, escolha: 'aprovar' });
  assert.deepStrictEqual(tarde.json, { ok: false, motivo: 'voltou' }, 'o pedido que voltou nao vira decidido');

  const r3 = (await rede.gancho(p.porta, nota('PermissionRequest', { sessao: 'outra-sessao', ferramenta: 'Edit',
    arquivo: 'C:\\dev\\loja\\a.js' }))).json;
  assert.strictEqual(r3.segurar, true);
  // a espera precisa estar no servidor antes do fechar: a resposta do /decisao em curso vem do fechar, nao do prazo
  const chegada3 = rede.chegou(p.servidor, '/decisao?pedido=' + r3.pedido);
  const espera3 = rede.decisao(p.porta, r3.pedido);
  await chegada3;
  p.servidor.close();
  assert.deepStrictEqual((await espera3).json, { decisao: null }, 'o fechar');
  assert.strictEqual(await aba.esperarFim(), null, 'o fechar termina a aba com o fim limpo, nao com a conexao caida');
});

test('ao vivo: o estado mais velho que o ultimo da sessao nao volta o relogio, e o resto do evento entra', async function (t) {
  const { porta } = await rede.subirVivo(t);
  await rede.abrirAba(t, porta);
  await rede.gancho(porta, Object.assign({}, PEDE, { quando: 2000 }));
  await rede.gancho(porta, nota('PostToolUse', { quando: 1000, ferramenta: 'Edit', arquivo: 'C:\\dev\\loja\\a.js',
    mudanca: { mais: 2, menos: 1, trecho: ['@@ -1,1 +1,2 @@', '-a', '+b', '+c'] } }));
  let s = mesa((await rede.dados(porta)).json);
  assert.strictEqual(s.estado, 'precisa', 'o PostToolUse velho chegou depois e nao tira o pedido');
  assert.deepStrictEqual(s.arquivos.map(function (a) { return [a.caminho, a.mais, a.menos]; }), [['a.js', 2, 1]]);
  await rede.gancho(porta, nota('Stop', { quando: 3000, texto: 'Pronto.' }));
  s = mesa((await rede.dados(porta)).json);
  assert.deepStrictEqual([s.estado, s.conversa[s.conversa.length - 1].texto], ['parada', 'Pronto.']);
  // o instante do futuro (relogio errado, valor quebrado) vale como agora: senao a sessao congelava ate ele chegar
  await rede.gancho(porta, nota('UserPromptSubmit', { quando: Date.now() + 1e12, texto: 'Mais uma coisa' }));
  assert.strictEqual(mesa((await rede.dados(porta)).json).estado, 'trabalhando');
  await rede.gancho(porta, nota('Stop', { quando: Date.now(), texto: 'Feito.' }));
  assert.strictEqual(mesa((await rede.dados(porta)).json).estado, 'parada', 'a sessao nao congela');
});

// Recusas que dizem o que fazer: o numero do /ola so em minusculas, e o 403 da aba aponta o endereco do terminal.
test('ao vivo: as recusas do /ola e da aba dizem o que fazer', async function (t) {
  const { porta } = await rede.subirVivo(t);
  const maiusculo = await rede.pedir(porta, { caminho: '/ola?numero=' + 'D4'.repeat(32) });
  assert.strictEqual(maiusculo.status, 400);
  assert.match(maiusculo.texto, /minusculos/, maiusculo.texto);
  const origem = await rede.decidir(porta, { sessao: ID_VIVO, pedido: 'f'.repeat(32), escolha: 'aprovar' },
    { Origin: 'http://[::1]:' + porta });
  assert.strictEqual(origem.status, 403);
  assert.match(origem.texto, /endereco que o terminal imprimiu/, origem.texto);
});

// Duas abas: a 1a aprova com o gancho ja esperando, e a decisao sai na hora. A 2a, que clica depois, ouve que o
// pedido ja foi decidido, nao que voltou para o terminal. A lembranca dura o prazo do pedido e depois se apaga.
test('ao vivo: decidir de novo o pedido ja entregue ao gancho responde decidido', async function (t) {
  const { servidor, porta } = await rede.subirVivo(t, { prazoMs: 1500 });
  await rede.abrirAba(t, porta);
  const r = (await rede.gancho(porta, PEDE)).json;
  assert.strictEqual(r.segurar, true, JSON.stringify(r));
  // o gancho ja espera quando a aba decide: a decisao vai direto para a espera, sem ficar guardada
  const chegada = rede.chegou(servidor, '/decisao?pedido=' + r.pedido);
  const espera = rede.decisao(porta, r.pedido);
  await chegada;
  const sim = await rede.decidir(porta, { sessao: ID_VIVO, pedido: r.pedido, escolha: 'aprovar' });
  assert.deepStrictEqual([sim.status, sim.json], [200, { ok: true }], sim.texto);
  assert.deepStrictEqual((await espera).json, { decisao: 'aprovar' });
  const tarde = await rede.decidir(porta, { sessao: ID_VIVO, pedido: r.pedido, escolha: 'negar' });
  assert.deepStrictEqual([tarde.status, tarde.json], [409, { ok: false, motivo: 'decidido' }]);
  const outra = await rede.decidir(porta, { sessao: 'outra-sessao', pedido: r.pedido, escolha: 'negar' });
  assert.deepStrictEqual([outra.status, outra.json], [409, { ok: false, motivo: 'voltou' }], 'so a mesma sessao');
  // passa do prazo do pedido (o prazoMs de 1500 ms la em cima), com 200 ms de folga
  await new Promise(function (ok) { setTimeout(ok, 1700); });
  const depois = await rede.decidir(porta, { sessao: ID_VIVO, pedido: r.pedido, escolha: 'negar' });
  assert.deepStrictEqual(depois.json, { ok: false, motivo: 'voltou' }, 'passado o prazo, o painel esquece o pedido');
});

// A aba que para de ler (suspensa, com a conexao aberta) nao junta eventos sem fim na memoria do painel: passou do
// teto, a conexao dela cai, e a aba que voltar reconecta e le o retrato. A outra aba segue recebendo. Com o teto
// acima da rajada, a mesma aba parada nao cai e, ao voltar a ler, recebe tudo: quem corta e o teto.
async function rajadaComAbaParada(t, teto) {
  const { porta } = await rede.subirVivo(t, { tetoDoAtraso: teto });
  const viva = await rede.abrirAba(t, porta);
  const parada = net.connect(porta, '127.0.0.1');
  t.after(function () { parada.destroy(); });
  // `erro` fica a parte do `fechou`: o corte do teto chega como fim ou como ECONNRESET, e outro erro nao e o corte
  const r = { lido: '', fechou: false, erro: null };
  parada.setEncoding('utf8');
  parada.on('error', function (e) { r.erro = e.code || e.message; });
  parada.on('close', function () { r.fechou = true; });
  await rede.comPrazo(new Promise(function (ok, falha) { parada.once('connect', ok); parada.once('error', falha); }),
    'a aba parada conectar');
  const abriu = rede.comPrazo(new Promise(function (ok, falha) {
    parada.once('data', ok);
    parada.once('close', function () { falha(new Error('a aba parada fechou antes de abrir: ' + r.lido)); });
  }), 'a aba parada abrir');
  parada.on('data', function (d) { r.lido += d; });
  parada.write('GET /eventos?cliente=aba-parada-1&visivel=1 HTTP/1.1\r\nHost: 127.0.0.1:' + porta + '\r\nCookie: ' +
    rede.cookie(porta) + '\r\n\r\n');
  await abriu;
  parada.pause();
  const fala = 'x'.repeat(64 * 1024);
  for (let i = 0; i < 80; i += 1) await rede.gancho(porta, nota('UserPromptSubmit', { texto: fala + ' ' + i }));
  await rede.gancho(porta, nota('Stop', { texto: 'fim-da-rajada' }));
  await viva.esperar(function (e) { return e.tipo === 'mensagem' && e.dado.texto === 'fim-da-rajada'; }, 'o fim');
  parada.resume();
  const ate = Date.now() + 5000;
  while (!r.fechou && !r.lido.includes('fim-da-rajada') && Date.now() < ate) {
    await new Promise(function (ok) { setTimeout(ok, 50); });
  }
  return r;
}

test('ao vivo: a aba que para de ler cai no teto do atraso, e a outra segue recebendo', async function (t) {
  const cortada = await rajadaComAbaParada(t, 32 * 1024);
  assert.ok(cortada.fechou, 'o painel cortou a aba parada (lidos ' + cortada.lido.length + ' caracteres)');
  assert.ok(cortada.erro === null || cortada.erro === 'ECONNRESET', 'o fim veio do corte, nao de outro erro: ' +
    cortada.erro);
  assert.ok(!cortada.lido.includes('fim-da-rajada'), 'o que passou do teto nao foi guardado para ela');
  const folgada = await rajadaComAbaParada(t, 64 * 1024 * 1024);
  assert.ok(folgada.lido.includes('fim-da-rajada') && !folgada.fechou && folgada.erro === null,
    'abaixo do teto, a aba parada recebe tudo: ' + folgada.erro);
});

// O fechar do servidor solta a espera do gancho; o /eventos que vinha na fila do mesmo socket nao chega as rotas, que
// ja fecharam: o close do Node corta a conexao depois da resposta em curso. (Guarda da refutacao da ronda 1 do
// painel-rotas.js: o rotaEventos nao precisa conferir o `fechado`.)
test('ao vivo: o /eventos na fila de um socket aberto nao entra depois do fechar', async function (t) {
  const { servidor, porta } = await rede.subirVivo(t);
  await rede.abrirAba(t, porta);
  const r = (await rede.gancho(porta, PEDE)).json;
  assert.strictEqual(r.segurar, true, JSON.stringify(r));
  const s = net.connect(porta, '127.0.0.1');
  t.after(function () { s.destroy(); });
  let lido = '';
  s.setEncoding('utf8');
  s.on('data', function (d) { lido += d; });
  const fechou = new Promise(function (ok) { s.on('close', ok); });
  const host = 'Host: 127.0.0.1:' + porta + '\r\n';
  // os dois pedidos vao no mesmo pacote: quando o /decisao chega, o /eventos ja esta lido na fila do socket
  const chegada = rede.chegou(servidor, '/decisao?pedido=' + r.pedido);
  s.write('GET /decisao?pedido=' + r.pedido + ' HTTP/1.1\r\n' + host + 'X-Painel-Token: ' + rede.TOKEN + '\r\n\r\n' +
    'GET /eventos?cliente=aba-tardia-1&visivel=1 HTTP/1.1\r\n' + host + 'Cookie: ' + rede.cookie(porta) + '\r\n\r\n');
  await chegada;
  const parou = new Promise(function (ok) { servidor.close(ok); });
  await rede.comPrazo(Promise.all([fechou, parou]), 'o socket e o servidor fecharem');
  assert.strictEqual(lido.split('HTTP/1.1 ').length - 1, 1, 'so a resposta do /decisao: ' + lido);
  assert.ok(lido.includes('{"decisao":null}'), lido);
  assert.ok(!lido.includes('text/event-stream'), 'o /eventos tardio nao abriu');
});

test('no prototipo: /dados.json e o simulado, e as rotas ao vivo nao existem', async function (t) {
  const servidor = await subir(t, { pasta: PROTOTIPO, eventos: [] });
  const porta = servidor.address().port;
  const d = await rede.pedir(porta, { caminho: '/dados.json' });
  assert.strictEqual(d.status, 200);
  assert.deepStrictEqual(d.json, JSON.parse(fs.readFileSync(SIMULADO, 'utf8')));
  assert.strictEqual((await rede.gancho(porta, nota('SessionStart'))).status, 405);
  assert.strictEqual((await rede.decisao(porta, 'x')).status, 404);
});

test('pela linha de comando: o ao vivo grava a ponte, imprime a chave sem o token e recusa um segundo painel', async function (t) {
  const config = pastaTemporaria(t);
  const env = { CLAUDE_CONFIG_DIR: config };
  // a ponte velha de um pid vivo cuja porta nao responde e sobrescrita
  ponteDoPainel.gravar({ porta: 1, token: 'c3'.repeat(32), pid: process.pid }, env);
  const r = await rodar([], env);
  t.after(function () { if (r.filho) r.filho.kill(); });
  assert.ok(r.filho, 'subiu: ' + r.saida);
  const chave = (/\?chave=([0-9a-f]{64}) /.exec(r.saida) || [])[1];
  assert.ok(chave, 'imprime o endereco com a chave: ' + r.saida);
  assert.match(r.saida, /ao vivo nesta maquina/);
  const lida = ponteDoPainel.ler(env);
  assert.deepStrictEqual([lida && lida.porta, lida && lida.pid], [r.porta, r.filho.pid]);
  assert.match(lida.token, /^[0-9a-f]{64}$/);
  assert.notStrictEqual(lida.token, chave);
  assert.ok(!r.saida.includes(lida.token), 'o token nunca vai para a saida');
  assert.strictEqual((await rede.pedir(r.porta, { caminho: '/?chave=' + chave })).status, 302);
  const segundo = await rodar([], env);
  if (segundo.filho) segundo.filho.kill();
  assert.strictEqual(segundo.codigo, 1, segundo.saida);
  assert.match(segundo.saida, /ja ha um painel ao vivo nesta maquina/);
  assert.match(segundo.saida, new RegExp('porta ' + r.porta));
});

test('pela linha de comando: o painel ao vivo que para apaga a ponte', { skip: process.platform === 'win32' &&
  'no Windows o kill encerra sem sinal, e o painel nao roda o que faz ao sair' }, async function (t) {
  const env = { CLAUDE_CONFIG_DIR: pastaTemporaria(t) };
  const r = await rodar([], env);
  assert.ok(r.filho, r.saida);
  assert.ok(ponteDoPainel.ler(env), 'gravou a ponte');
  await new Promise(function (resolver) { r.filho.on('close', resolver); r.filho.kill('SIGTERM'); });
  assert.strictEqual(fs.existsSync(ponteDoPainel.caminho(env)), false);
});

// Fase 5 (D961), passo P3: com --tailscale, o painel aceita tambem o codigo desta maquina (o gancho de outra maquina),
// relido do disco a cada pedido. Aqui o `lerCodigo` e de mentira: devolve o que o teste poe em `disco`.
const CODIGO = 'e5'.repeat(32);
const ID_REMOTO = 'c8d9e0f1-2a3b-4c5d-8e6f-7a8b9c0d1e2f';
function comCodigo(disco, extra) {
  return Object.assign({ lerCodigo: function () { return disco.atual; }, nomeNaRede: 'central.exemplo.ts.net',
    avisar: function () {} }, extra);
}
function deFora(evento, extra) { return Object.assign({ sessao: ID_REMOTO, evento, cwd: 'D:\\obra', maquina: 'Notebook São' }, extra); }

test('ao vivo, fase 5: sem --tailscale o codigo nao vale e o /ola nao muda (R1)', async function (t) {
  const { porta } = await rede.subirVivo(t, { nomeNaRede: 'central.exemplo.ts.net' });
  assert.strictEqual((await rede.gancho(porta, deFora('SessionStart'), CODIGO)).status, 401);
  assert.strictEqual((await rede.decisao(porta, 'f'.repeat(32), CODIGO)).status, 401);
  const numero = 'd4'.repeat(32);
  assert.deepStrictEqual(Object.keys((await rede.pedir(porta, { caminho: '/ola?numero=' + numero })).json), ['prova']);
});

test('ao vivo, fase 5: a nota pelo codigo e da maquina que ela diz, e o /ola prova o codigo (R4, R5, R6)', async function (t) {
  const disco = { atual: { codigo: CODIGO } };
  const { porta } = await rede.subirVivo(t, comCodigo(disco));
  const numero = 'd4'.repeat(32);
  const ola = (await rede.pedir(porta, { caminho: '/ola?numero=' + numero })).json;
  assert.deepStrictEqual(ola, { prova: ponteDoPainel.prova(rede.TOKEN, numero), provaDoCodigo: ponteDoPainel.prova(CODIGO, numero) });
  assert.ok(!JSON.stringify(ola).includes(CODIGO), 'o codigo nunca sai');
  const r = await rede.gancho(porta, deFora('SessionStart'), CODIGO);
  assert.deepStrictEqual([r.status, r.json], [200, { segurar: false }], r.texto);
  // a nota local leva o campo maquina e segue local
  await rede.gancho(porta, nota('SessionStart', { maquina: 'Notebook São' }));
  const d = (await rede.dados(porta)).json;
  const remota = d.sessoes.find(function (s) { return s.id === ID_REMOTO; });
  assert.deepStrictEqual([remota.maquina, mesa(d).maquina], ['r:NotebookSao', 'local']);
  assert.deepStrictEqual(d.maquinas.map(function (m) { return [m.id, m.nome]; }),
    [['local', 'Esta máquina'], ['r:NotebookSao', 'NotebookSao']]);
  // o campo maquina da nota remota: ausente, que nao e texto ou longo e 400
  for (const m of [undefined, 7, null, ['pc'], 'x'.repeat(201)]) {
    const corpo = deFora('UserPromptSubmit', { texto: 'oi' });
    if (m === undefined) delete corpo.maquina; else corpo.maquina = m;
    assert.strictEqual((await rede.gancho(porta, corpo, CODIGO)).status, 400, JSON.stringify(m));
  }
  // uma maquina nao escreve na mesa da outra, pelos dois lados (409)
  assert.strictEqual((await rede.gancho(porta, deFora('UserPromptSubmit', { texto: 'oi', maquina: 'Outro' }), CODIGO)).status, 409);
  assert.strictEqual((await rede.gancho(porta, deFora('UserPromptSubmit', { texto: 'oi' }))).status, 409, 'local na remota');
  assert.strictEqual((await rede.gancho(porta, nota('UserPromptSubmit', { texto: 'oi', maquina: 'Notebook São' }), CODIGO)).status,
    409, 'remota na local');
});

test('ao vivo, fase 5: o codigo trocado no disco vale no pedido seguinte; o ilegivel da 401 e avisa uma vez (R4)', async function (t) {
  const disco = { atual: { codigo: CODIGO } };
  const avisos = [];
  const { porta } = await rede.subirVivo(t, comCodigo(disco, { avisar: function (x) { avisos.push(x); } }));
  assert.strictEqual((await rede.gancho(porta, deFora('SessionStart'), CODIGO)).status, 200);
  const novo = 'f6'.repeat(32);
  disco.atual = { codigo: novo };
  assert.strictEqual((await rede.gancho(porta, deFora('SessionStart'), CODIGO)).status, 401, 'o velho');
  assert.strictEqual((await rede.gancho(porta, deFora('SessionStart'), novo)).status, 200, 'o novo');
  disco.atual = { ilegivel: true };
  assert.strictEqual((await rede.gancho(porta, deFora('SessionStart'), novo)).status, 401);
  assert.strictEqual((await rede.decisao(porta, 'f'.repeat(32), novo)).status, 401);
  assert.deepStrictEqual(Object.keys((await rede.pedir(porta, { caminho: '/ola?numero=' + 'd4'.repeat(32) })).json), ['prova']);
  assert.strictEqual(avisos.length, 1, avisos.join(''));
  assert.match(avisos[0], /--novo-codigo/);
  assert.strictEqual((await rede.gancho(porta, nota('SessionStart'))).status, 200, 'o token local segue valendo');
  disco.atual = { ausente: true };
  assert.strictEqual((await rede.gancho(porta, deFora('SessionStart'), novo)).status, 401, 'ausente');
});

test('ao vivo, fase 5: o /decisao so entrega o pedido a mesma credencial que o fez (R4)', async function (t) {
  const disco = { atual: { codigo: CODIGO } };
  const { porta } = await rede.subirVivo(t, comCodigo(disco));
  const aba = await rede.abrirAba(t, porta);
  const deLa = await rede.gancho(porta, deFora('PermissionRequest', { ferramenta: 'PowerShell', comando: 'echo x' }), CODIGO);
  assert.strictEqual(deLa.json.segurar, true, deLa.texto);
  const daqui = await rede.gancho(porta, PEDE);
  assert.strictEqual(daqui.json.segurar, true, daqui.texto);
  assert.strictEqual((await rede.decisao(porta, deLa.json.pedido)).status, 404, 'o token local nao pega o pedido remoto');
  assert.strictEqual((await rede.decisao(porta, daqui.json.pedido, CODIGO)).status, 404, 'o codigo nao pega o pedido local');
  await aba.esperar(function (e) { return precisa(e) && e.dado.sessao === ID_REMOTO; }, 'o pedido remoto');
  const sim = await rede.decidir(porta, { sessao: ID_REMOTO, pedido: deLa.json.pedido, escolha: 'aprovar' },
    { Origin: 'https://central.exemplo.ts.net' });
  assert.deepStrictEqual([sim.status, sim.json], [200, { ok: true }], 'a origem da rede vale: ' + sim.texto);
  assert.deepStrictEqual((await rede.decisao(porta, deLa.json.pedido, CODIGO)).json, { decisao: 'aprovar' });
  for (const origem of ['http://central.exemplo.ts.net', 'https://outra.exemplo.ts.net', 'https://central.exemplo.ts.net:8443']) {
    const x = await rede.decidir(porta, { sessao: ID_VIVO, pedido: daqui.json.pedido, escolha: 'negar' }, { Origin: origem });
    assert.strictEqual(x.status, 403, origem);
  }
});

test('ao vivo, fase 5: o cookie so leva Secure no pedido que chegou pela rede, em https (R3)', function () {
  const { criarVivo } = require(path.join(__dirname, '..', 'scripts', 'lib', 'painel-rotas.js'));
  const rotas = criarVivo({ token: rede.TOKEN, chave: rede.CHAVE, nomeNaRede: 'central.exemplo.ts.net',
    cabecalhos: function (x) { return x; } });
  function cookieDe(headers) {
    let dado = null;
    const res = { writeHead: function (_s, c) { dado = c['Set-Cookie']; }, end: function () {} };
    rotas.atender({ method: 'GET', headers }, res, '/', new URLSearchParams('chave=' + rede.CHAVE), 4817);
    return dado;
  }
  const casos = [
    [{ host: 'central.exemplo.ts.net', 'x-forwarded-proto': 'https' }, true],
    [{ host: 'Central.Exemplo.TS.net:443', 'x-forwarded-proto': 'HTTPS, http' }, true],
    [{ host: 'central.exemplo.ts.net', 'x-forwarded-proto': 'http, https' }, false],
    [{ host: 'central.exemplo.ts.net:8443', 'x-forwarded-proto': 'https' }, false],
    [{ host: 'central.exemplo.ts.net' }, false],
    [{ host: '127.0.0.1:4817', 'x-forwarded-proto': 'https' }, false],
  ];
  for (const [headers, seguro] of casos) {
    const c = cookieDe(headers);
    assert.ok(c.startsWith('painel_4817=' + rede.CHAVE + '; HttpOnly; SameSite=Strict; Path=/'), c);
    assert.strictEqual(c.endsWith('; Secure'), seguro, JSON.stringify(headers));
  }
  rotas.fechar();
});

// Fase 4, passo P3: abrir a sessao pelo painel. O SDK e o falso de test/lib/sdk-falso.js; a pasta e uma temporaria que o
// `confiada` de teste aceita (a `naoConfiada` do vivoComSdk, nao).
const { sdkFalso } = require('./lib/sdk-falso.js');
const { LIMITE_DO_TEXTO_INICIAL } = require('../scripts/lib/painel-sessoes.js');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SEM_SDK = 'SDK do Claude não instalado; instale com npm install -g @anthropic-ai/claude-agent-sdk';
async function vivoComSdk(t, extra) {
  const sdk = sdkFalso();
  const pasta = pastaTemporaria(t);
  const naoConfiada = pastaTemporaria(t);
  const p = await rede.subirVivo(t, Object.assign({ sdk: { modulo: sdk }, env: { SWORN_TESTE: '1' },
    confiada: function (x) { return path.resolve(x) !== path.resolve(naoConfiada); } }, extra));
  return Object.assign(p, { sdk, pasta, naoConfiada });
}
function abrir(porta, corpo, cab) { return rede.daAba(porta, '/abrir', corpo, cab); }
function mesaDe(d, id) { return d.sessoes.find(function (s) { return s.id === id; }); }
async function esperarAte(cond, rotulo) {
  const fim = Date.now() + PRAZO_MS;
  while (!(await cond())) {
    if (Date.now() > fim) throw new Error('nao chegou: ' + rotulo);
    await new Promise(function (ok) { setTimeout(ok, 10); });
  }
}

test('ao vivo, fase 4: /abrir abre a sessao pelo SDK; /responder, /decidir por indice e /fechar chegam a ela', async function (t) {
  const p = await vivoComSdk(t);
  assert.deepStrictEqual((await rede.dados(p.porta)).json.sdk, { ok: true });
  const a = await abrir(p.porta, { pasta: p.pasta, texto: '  Arrume o carrinho  ' });
  assert.strictEqual(a.status, 200, a.texto);
  assert.strictEqual(a.json.ok, true);
  assert.match(a.json.id, UUID);
  const id = a.json.id;
  assert.strictEqual(p.sdk.consultas.length, 1);
  const c = p.sdk.consultas[0];
  assert.deepStrictEqual([c.options.cwd, c.options.env.SWORN_PAINEL_SESSAO, c.options.env.SWORN_TESTE],
    [path.resolve(p.pasta), id, '1'], 'a pasta e o ambiente do painel, com a marca da sessao');
  const m = mesaDe((await rede.dados(p.porta)).json, id);
  assert.deepStrictEqual([m.origem, m.maquina], ['painel', 'local']);
  await esperarAte(function () { return c.recebidas.length === 1; }, 'a 1a mensagem');
  assert.deepStrictEqual(c.recebidas, ['Arrume o carrinho']);

  // a pergunta do agente: o indice da opcao vira a resposta
  const pergunta = { questions: [{ question: 'Qual banco?', options: [{ label: 'Postgres' }, { label: 'SQLite' }] }] };
  const promessa = c.options.canUseTool('AskUserQuestion', pergunta, { signal: new AbortController().signal });
  let pedido = null;
  await esperarAte(async function () {
    const x = mesaDe((await rede.dados(p.porta)).json, id);
    pedido = x.pedido && x.pedido.id;
    return Boolean(pedido);
  }, 'a pergunta na mesa');
  const fora = await rede.decidir(p.porta, { sessao: id, pedido, escolha: 2 });
  assert.deepStrictEqual([fora.status, fora.json], [400, { ok: false, recusa: 'opcao-invalida' }]);
  const sim = await rede.decidir(p.porta, { sessao: id, pedido, escolha: 1 });
  assert.deepStrictEqual([sim.status, sim.json], [200, { ok: true }], sim.texto);
  assert.deepStrictEqual(await rede.comPrazo(promessa, 'a resposta do canUseTool'), { behavior: 'allow',
    updatedInput: Object.assign({}, pergunta, { answers: { 'Qual banco?': 'SQLite' } }) });
  const de2 = await rede.decidir(p.porta, { sessao: id, pedido, escolha: 0 });
  assert.deepStrictEqual([de2.status, de2.json], [409, { ok: false, recusa: 'ja-decidido' }]);
  const semPedido = await rede.decidir(p.porta, { sessao: id, escolha: 0 });
  assert.strictEqual(semPedido.status, 400, 'o pedido precisa ser texto');

  // a mensagem seguinte
  const r = await rede.daAba(p.porta, '/responder', { sessao: id, texto: 'agora o checkout' });
  assert.deepStrictEqual([r.status, r.json], [200, { ok: true, como: 'mensagem' }], r.texto);
  await esperarAte(function () { return c.recebidas.length === 2; }, 'a 2a mensagem');
  assert.strictEqual(c.recebidas[1], 'agora o checkout');
  const vazia = await rede.daAba(p.porta, '/responder', { sessao: id, texto: '   ' });
  assert.deepStrictEqual([vazia.status, vazia.json], [400, { ok: false, recusa: 'vazia' }]);
  const outra = await rede.daAba(p.porta, '/responder', { sessao: 'nao-ha', texto: 'oi' });
  assert.deepStrictEqual([outra.status, outra.json], [404, { ok: false, recusa: 'sem-sessao' }]);
  for (const rota of ['/responder', '/fechar']) {
    assert.strictEqual((await rede.daAba(p.porta, rota, { sessao: 7, texto: 'oi' })).status, 400, rota + ': a sessao e texto');
  }

  // fechar
  const f = await rede.daAba(p.porta, '/fechar', { sessao: id });
  assert.deepStrictEqual([f.status, f.json], [200, { ok: true }], f.texto);
  assert.strictEqual(c.abortado, true, 'o processo da sessao para');
  assert.strictEqual(mesaDe((await rede.dados(p.porta)).json, id).estado, 'concluida');
  const f2 = await rede.daAba(p.porta, '/fechar', { sessao: id });
  assert.deepStrictEqual([f2.status, f2.json], [404, { ok: false, recusa: 'sem-sessao' }]);
});

test('ao vivo, fase 4: /abrir recusa com o codigo e o status de cada caso, e a recusa nao abre nada', async function (t) {
  const p = await vivoComSdk(t);
  const arquivo = path.join(p.pasta, 'nota.txt');
  fs.writeFileSync(arquivo, 'x');
  const casos = [
    [{ pasta: 'relativa/app', texto: 'oi' }, 400, 'pasta-relativa'],
    [{ pasta: path.join(p.pasta, 'nao-existe'), texto: 'oi' }, 400, 'pasta-inexistente'],
    [{ pasta: arquivo, texto: 'oi' }, 400, 'pasta-arquivo'],
    [{ pasta: p.pasta, texto: '  ' }, 400, 'texto-vazio'],
    [{ pasta: p.pasta, texto: 'x'.repeat(LIMITE_DO_TEXTO_INICIAL + 1) }, 400, 'texto-longo'],
    [{ pasta: p.naoConfiada, texto: 'oi' }, 403, 'pasta-nao-confiada'],
  ];
  for (const [corpo, status, recusa] of casos) {
    const r = await abrir(p.porta, corpo);
    assert.deepStrictEqual([r.status, r.json.ok, r.json.recusa], [status, false, recusa], recusa + ': ' + r.texto);
    assert.ok(typeof r.json.motivo === 'string' && r.json.motivo.length > 0, recusa + ': a frase para o dono');
  }
  assert.strictEqual(p.sdk.consultas.length, 0, 'nenhuma recusa abre sessao');
  assert.strictEqual((await abrir(p.porta, '{ quebrado')).status, 400);
  // o teto: 4 abertas, a 5a recusa com 409
  for (let i = 0; i < 4; i += 1) assert.strictEqual((await abrir(p.porta, { pasta: p.pasta, texto: 'n' + i })).status, 200);
  const teto = await abrir(p.porta, { pasta: p.pasta, texto: 'a quinta' });
  assert.deepStrictEqual([teto.status, teto.json.recusa], [409, 'teto'], teto.texto);
  assert.strictEqual(p.sdk.consultas.length, 4);
});

test('ao vivo, fase 4: sem o SDK, /abrir recusa com o motivo, que o /dados.json tambem da', async function (t) {
  const p = await vivoComSdk(t, { sdk: { motivo: SEM_SDK } });
  assert.deepStrictEqual((await rede.dados(p.porta)).json.sdk, { ok: false, motivo: SEM_SDK });
  const r = await abrir(p.porta, { pasta: p.pasta, texto: 'oi' });
  assert.deepStrictEqual([r.status, r.json], [503, { ok: false, recusa: 'sem-sdk', motivo: SEM_SDK }]);
  for (const rota of ['/responder', '/fechar']) {
    const x = await rede.daAba(p.porta, rota, { sessao: 'nao-ha', texto: 'oi' });
    assert.deepStrictEqual([x.status, x.json], [404, { ok: false, recusa: 'sem-sessao' }], rota);
  }
  // o painel montado sem nada sobre o SDK tambem diz que esta desligado, com um motivo
  const semNada = await rede.subirVivo(t);
  const sdk = (await rede.dados(semNada.porta)).json.sdk;
  assert.strictEqual(sdk.ok, false);
  assert.ok(typeof sdk.motivo === 'string' && sdk.motivo.length > 0, JSON.stringify(sdk));
  assert.strictEqual((await abrir(semNada.porta, { pasta: p.pasta, texto: 'oi' })).status, 503);
});

test('ao vivo, fase 4: /abrir, /responder e /fechar pedem o cookie, o cabecalho do painel, a mesma origem e o Host do painel', async function (t) {
  const p = await vivoComSdk(t);
  const id = (await abrir(p.porta, { pasta: p.pasta, texto: 'oi' })).json.id;
  const rotas = [['/abrir', { pasta: p.pasta, texto: 'outra' }], ['/responder', { sessao: id, texto: 'oi' }],
    ['/fechar', { sessao: id }]];
  const partes = [[{ Cookie: undefined }, 401], [{ 'X-Painel': undefined }, 403], [{ Origin: 'http://exemplo.invalid' }, 403],
    [{ 'Sec-Fetch-Site': 'cross-site' }, 403], [{ Host: 'exemplo.invalid:' + p.porta }, 403]];
  for (const [rota, corpo] of rotas) {
    for (const [cab, status] of partes) {
      const r = await rede.daAba(p.porta, rota, corpo, cab);
      assert.strictEqual(r.status, status, rota + ' ' + JSON.stringify(cab) + ': ' + r.texto);
    }
    assert.strictEqual((await rede.pedir(p.porta, { caminho: rota, cabecalhos: { Cookie: rede.cookie(p.porta) } })).status,
      405, rota + ' so aceita POST');
  }
  assert.strictEqual(p.sdk.consultas.length, 1, 'nenhum pedido recusado abriu sessao');
  assert.deepStrictEqual(p.sdk.consultas[0].recebidas, ['oi'], 'nem mandou mensagem');
  assert.strictEqual(p.sdk.consultas[0].abortado, false, 'nem fechou');
});

test('ao vivo, fase 4: o /gancho ignora a nota da sessao aberta pelo painel, que ja manda os eventos dela', async function (t) {
  const p = await vivoComSdk(t);
  await rede.abrirAba(t, p.porta);
  const id = (await abrir(p.porta, { pasta: p.pasta, texto: 'oi' })).json.id;
  const antes = (await rede.dados(p.porta)).json;
  for (const evento of ['PermissionRequest', 'UserPromptSubmit', 'Stop']) {
    const r = await rede.gancho(p.porta, Object.assign({}, PEDE, { sessao: id, evento, prompt: 'duplicada' }));
    assert.deepStrictEqual([r.status, r.json], [200, { segurar: false }], evento);
  }
  const depois = (await rede.dados(p.porta)).json;
  assert.strictEqual(depois.seq, antes.seq, 'nenhum evento novo');
  // o tempo no estado anda com o relogio; o resto da mesa fica igual
  const semRelogio = function (m) { return Object.assign({}, m, { minutosNoEstado: 0 }); };
  assert.deepStrictEqual(semRelogio(mesaDe(depois, id)), semRelogio(mesaDe(antes, id)));
});

test('ao vivo, fase 4: o servidor que fecha encerra as sessoes do painel', async function (t) {
  const p = await vivoComSdk(t);
  const aba = await rede.abrirAba(t, p.porta);
  const id = (await abrir(p.porta, { pasta: p.pasta, texto: 'oi' })).json.id;
  // so o close: a aba ainda le o que o fechar manda antes do fim do fluxo
  p.servidor.close();
  assert.strictEqual(p.sdk.consultas[0].abortado, true, 'o processo da sessao para');
  await aba.esperar(function (e) { return e.tipo === 'estado' && e.dado.sessao === id && e.dado.estado === 'concluida'; },
    'a mesa encerrada');
});

test('ao vivo, fase 4: o /abrir que chega depois do fechar recusa e nao abre sessao', async function (t) {
  const { criarVivo } = require(path.join(__dirname, '..', 'scripts', 'lib', 'painel-rotas.js'));
  const { EventEmitter } = require('events');
  const sdk = sdkFalso();
  const pasta = pastaTemporaria(t);
  const rotas = criarVivo({ token: rede.TOKEN, chave: rede.CHAVE, sdk: { modulo: sdk }, confiada: function () { return true; },
    cabecalhos: function (x) { return x; } });
  const porta = 47998;
  const req = Object.assign(new EventEmitter(), { method: 'POST', resume: function () {},
    headers: { cookie: rede.cookie(porta), 'x-painel': '1' } });
  const resposta = {};
  const res = { writeHead: function (s) { resposta.status = s; }, end: function (x) { resposta.corpo = x; } };
  assert.strictEqual(rotas.atender(req, res, '/abrir', new URLSearchParams(''), porta), true);
  rotas.fechar();
  req.emit('data', Buffer.from(JSON.stringify({ pasta, texto: 'oi' })));
  req.emit('end');
  assert.strictEqual(resposta.status, 503, resposta.corpo);
  assert.strictEqual(JSON.parse(resposta.corpo).recusa, 'fechando');
  assert.strictEqual(sdk.consultas.length, 0);
});

// Fase 5 (D961), passo P4: a subida com --tailscale, no mesmo processo, com um `tailscale` de mentira que anota cada
// chamada, a pasta de config num diretorio temporario (nunca a do usuario) e o que roda ao sair guardado para o teste.
const STATUS_TS = { BackendState: 'Running', Self: { DNSName: 'Central.Exemplo.ts.net.' }, CertDomains: ['central.exemplo.ts.net'] };
const PUBLICAR = 'serve --bg --https=443 http://127.0.0.1:';
const TIRAR = 'serve --https=443 off';
function tailscaleFalso(respostas) {
  const chamadas = [];
  function executar(args) {
    const linha = args.join(' ');
    chamadas.push(linha);
    const chave = linha.startsWith(PUBLICAR) ? 'publicar' : linha;
    const r = respostas && respostas[chave];
    const padrao = { erro: null, codigo: 0, saida: chave === 'status --json' ? JSON.stringify(STATUS_TS) : '', erroTexto: '' };
    return Object.assign(padrao, typeof r === 'function' ? r() : r);
  }
  return { executar, chamadas };
}
// O `buscarSdk` padrao daqui devolve o SDK faltando (SEM_SDK), e os testes da fase 5 nao abrem sessao; os da fase 4
// passam o seu em `opcoes`, que sobrescreve este.
function subirComRede(t, extra) {
  const x = extra || {};
  const env = x.env || { CLAUDE_CONFIG_DIR: pastaTemporaria(t) };
  const ts = x.ts || tailscaleFalso();
  const r = { env, ts, saida: '', erros: '', codigo: 0, aoSair: [] };
  return rede.comPrazo(new Promise(function (resolver) {
    painel.subirAoVivo(0, Object.assign({ tailscale: true, env, executar: ts.executar, pidVivo: function () { return false; },
      escrever: function (s) { r.saida += s; }, errar: function (s) { r.erros += s; }, sair: function (c) { r.codigo = c; },
      aoSair: function (f) { r.aoSair.push(f); }, buscarSdk: function () { return { motivo: SEM_SDK }; },
      pronto: function (info) {
        r.info = info;
        if (info.servidor) t.after(function () { info.servidor.closeAllConnections(); info.servidor.close(); });
        resolver(r);
      } }, x.opcoes));
  }), 'subirAoVivo');
}
function sairDoTeste(r) { for (const f of r.aoSair) f(); }
function arquivos(env) {
  return ['ponte.json', 'codigo.json', 'publicacao.json'].filter(function (n) {
    return fs.existsSync(path.join(ponteDoPainel.pasta(env), n));
  });
}

test('pela linha de comando, fase 5: --tailscale publica na 443 depois do listen e antes da ponte, e imprime o endereco da rede (R2)', async function (t) {
  const r = await subirComRede(t);
  assert.strictEqual(r.erros, '');
  assert.strictEqual(r.codigo, 0);
  const p = r.info.porta;
  assert.deepStrictEqual(r.ts.chamadas, ['status --json', 'serve status --json', PUBLICAR + p]);
  const codigo = ponteDoPainel.lerCodigo(r.env).codigo;
  assert.match(codigo, /^[0-9a-f]{64}$/);
  assert.deepStrictEqual(ponteDoPainel.lerPublicacao(r.env), { porta: p, pid: process.pid });
  assert.strictEqual(ponteDoPainel.ler(r.env).porta, p);
  const chave = (/\?chave=([0-9a-f]{64}) /.exec(r.saida) || [])[1];
  assert.ok(chave, r.saida);
  assert.strictEqual(r.saida, 'painel: http://127.0.0.1:' + p + '/?chave=' + chave + ' (ao vivo nesta maquina; Ctrl+C para parar)\n' +
    'Abrir sessao pelo painel: desligado (' + SEM_SDK + ')\n' +
    'painel na rede Tailscale: https://central.exemplo.ts.net/?chave=' + chave + ' (o celular e as maquinas da sua rede)\n' +
    'codigo desta maquina, para o --ligar-a das outras: ' + codigo + '\n');
  assert.ok(!r.saida.includes(ponteDoPainel.ler(r.env).token), 'o token nunca vai para a saida');
  // o nome da rede vale como Host (sem porta ou na 443); outra porta nao
  assert.strictEqual((await pedidoCru(p, 'GET /?chave=' + chave + ' HTTP/1.1', 'central.exemplo.ts.net')).status, 302);
  assert.strictEqual((await pedidoCru(p, 'GET /?chave=' + chave + ' HTTP/1.1', 'central.exemplo.ts.net:443')).status, 302);
  assert.strictEqual((await pedidoCru(p, 'GET / HTTP/1.1', 'central.exemplo.ts.net:8443')).status, 403);
  assert.strictEqual((await pedidoCru(p, 'GET / HTTP/1.1', 'outra.exemplo.ts.net')).status, 403);
  // ao sair: tira a publicacao uma vez so, apaga os registros e fecha o servidor
  assert.strictEqual(r.aoSair.length, 3);
  sairDoTeste(r);
  sairDoTeste(r);
  assert.deepStrictEqual(r.ts.chamadas.slice(3), [TIRAR]);
  assert.deepStrictEqual(arquivos(r.env), ['codigo.json']);
});

test('pela linha de comando, fase 5: o codigo que ja existe e reusado, e o ilegivel para a subida antes do Tailscale (R4)', async function (t) {
  const env = { CLAUDE_CONFIG_DIR: pastaTemporaria(t) };
  ponteDoPainel.gravarCodigo(CODIGO, env);
  const r = await subirComRede(t, { env });
  assert.match(r.saida, new RegExp('para o --ligar-a das outras: ' + CODIGO + '\\n$'));
  sairDoTeste(r);
  fs.writeFileSync(ponteDoPainel.caminhoDoCodigo(env), 'nao e json');
  const ruim = await subirComRede(t, { env });
  assert.deepStrictEqual([ruim.codigo, ruim.info.ok, ruim.ts.chamadas], [1, false, []]);
  assert.strictEqual(ruim.erros, 'ERRO: o codigo desta maquina esta ilegivel: rode `node scripts/painel.js --novo-codigo`\n');
  assert.deepStrictEqual(arquivos(env), ['codigo.json']);
});

test('pela linha de comando, fase 5: cada falha do Tailscale antes do listen sai 1, diz o que fazer e nao grava nada (R2, R9)', async function (t) {
  const ocupada = JSON.stringify({ TCP: { 443: { HTTPS: true } }, Web: { 'central.exemplo.ts.net:443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:3000' } } } } });
  const casos = [
    [{ 'status --json': { erro: 'ausente' } }, /^ERRO: o Tailscale nao esta instalado nesta maquina: instale/, 1],
    [{ 'status --json': { codigo: 1, saida: '', erroTexto: 'failed to connect to local tailscaled' } },
      /^ERRO: o Tailscale falhou \(failed to connect to local tailscaled\): confira o estado com `tailscale status`/, 1],
    [{ 'status --json': { saida: JSON.stringify(Object.assign({}, STATUS_TS, { BackendState: 'Stopped' })) } },
      /^ERRO: o Tailscale esta desligado: rode `tailscale up`/, 1],
    [{ 'status --json': { saida: JSON.stringify(Object.assign({}, STATUS_TS, { CertDomains: [] })) } }, /a rede Tailscale esta sem HTTPS/, 1],
    [{ 'serve status --json': { erro: 'prazo' } }, /nao respondeu em 15 s/, 2],
    [{ 'serve status --json': { saida: ocupada } }, /^ERRO: a porta 443 do Tailscale ja publica outra coisa nesta maquina \(.*127\.0\.0\.1:3000.*\): tire com/, 2],
  ];
  for (const [respostas, mensagem, quantas] of casos) {
    const r = await subirComRede(t, { ts: tailscaleFalso(respostas) });
    assert.deepStrictEqual([r.codigo, r.info.ok, r.saida], [1, false, ''], JSON.stringify(respostas));
    assert.match(r.erros, mensagem);
    assert.strictEqual(r.ts.chamadas.length, quantas, r.ts.chamadas.join(' | '));
    assert.deepStrictEqual([arquivos(r.env), r.aoSair.length], [[], 0], 'nada gravado: ' + r.erros);
  }
});

test('pela linha de comando, fase 5: a publicacao velha deste painel sai antes; a de um painel vivo nao (R9)', async function (t) {
  const env = { CLAUDE_CONFIG_DIR: pastaTemporaria(t) };
  ponteDoPainel.gravarPublicacao({ porta: 5555, pid: 424242 }, env);
  const velha = JSON.stringify({ TCP: { 443: { HTTPS: true } }, Web: { 'central.exemplo.ts.net:443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:5555' } } } } });
  const vivo = await subirComRede(t, { env, ts: tailscaleFalso({ 'serve status --json': { saida: velha } }),
    opcoes: { pidVivo: function (pid) { return pid === 424242; } } });
  assert.deepStrictEqual([vivo.codigo, vivo.ts.chamadas.length], [1, 2]);
  assert.match(vivo.erros, /a porta 443 do Tailscale ja publica outra coisa/);
  assert.deepStrictEqual(ponteDoPainel.lerPublicacao(env), { porta: 5555, pid: 424242 });
  const r = await subirComRede(t, { env, ts: tailscaleFalso({ 'serve status --json': { saida: velha } }) });
  assert.strictEqual(r.erros, '');
  assert.deepStrictEqual(r.ts.chamadas, ['status --json', 'serve status --json', TIRAR, PUBLICAR + r.info.porta]);
  assert.deepStrictEqual(ponteDoPainel.lerPublicacao(env), { porta: r.info.porta, pid: process.pid });
  sairDoTeste(r);
  // o `off` da velha que falha para a subida, sem publicar
  ponteDoPainel.gravarPublicacao({ porta: 5555, pid: 424242 }, env);
  const preso = await subirComRede(t, { env, ts: tailscaleFalso({ 'serve status --json': { saida: velha },
    [TIRAR]: { codigo: 1, erroTexto: 'acesso negado' } }) });
  assert.deepStrictEqual([preso.codigo, preso.ts.chamadas.length], [1, 3]);
  assert.match(preso.erros, /o Tailscale nao tirou a publicacao \(acesso negado\)/);
});

test('pela linha de comando, fase 5: a falha depois do listen desfaz o que fez e nao grava a ponte (R2)', async function (t) {
  // o `serve` recusado: nada publicado, nada a tirar
  const recusa = await subirComRede(t, { ts: tailscaleFalso({ publicar: { codigo: 1, erroTexto: 'Access denied: serve config denied' } }) });
  assert.strictEqual(recusa.codigo, 1);
  assert.match(recusa.erros, /^ERRO: o Tailscale recusou a publicacao \(Access denied: serve config denied\): confira se o HTTPS/);
  assert.deepStrictEqual([arquivos(recusa.env), recusa.aoSair.length], [['codigo.json'], 0]);
  assert.strictEqual(recusa.ts.chamadas.filter(function (c) { return c === TIRAR; }).length, 0);
  // o registro da publicacao que nao grava: tira a publicacao
  const env = { CLAUDE_CONFIG_DIR: pastaTemporaria(t) };
  fs.mkdirSync(ponteDoPainel.caminhoDaPublicacao(env), { recursive: true });
  const semRegistro = await subirComRede(t, { env });
  assert.strictEqual(semRegistro.codigo, 1);
  const REGISTRO = 'ERRO: nao consegui gravar o registro da publicacao em ' + ponteDoPainel.caminhoDaPublicacao(env) + ' (';
  assert.ok(semRegistro.erros.startsWith(REGISTRO), semRegistro.erros);
  assert.match(semRegistro.erros, /\([A-Z]+\): confira a permissao da pasta\n$/, 'o codigo do erro vai na mensagem');
  assert.deepStrictEqual(semRegistro.ts.chamadas.slice(-1), [TIRAR]);
  assert.strictEqual(fs.existsSync(ponteDoPainel.caminho(env)), false);
  // e o `off` que tambem falha: a mensagem diz que a publicacao ficou, porque sem o registro a subida seguinte nao a tira
  const env2 = { CLAUDE_CONFIG_DIR: pastaTemporaria(t) };
  fs.mkdirSync(ponteDoPainel.caminhoDaPublicacao(env2), { recursive: true });
  const ficou = await subirComRede(t, { env: env2, ts: tailscaleFalso({ [TIRAR]: { codigo: 1, erroTexto: 'acesso negado' } }) });
  assert.strictEqual(ficou.codigo, 1);
  assert.match(ficou.erros, /: confira a permissao da pasta; e a publicacao na porta 443 ficou \(o Tailscale nao tirou a publicacao \(acesso negado\): tire com `tailscale serve --https=443 off`\)\n$/);
  // a ponte que nao grava: tira a publicacao e o registro, e o `exit` depois nao tira de novo
  const env3 = { CLAUDE_CONFIG_DIR: pastaTemporaria(t) };
  fs.mkdirSync(ponteDoPainel.caminho(env3), { recursive: true });
  const semPonte = await subirComRede(t, { env: env3 });
  assert.strictEqual(semPonte.codigo, 1);
  assert.match(semPonte.erros, /^ERRO: o painel subiu, mas nao gravou o arquivo que as sessoes leem/);
  assert.strictEqual(semPonte.ts.chamadas.slice(-1)[0], TIRAR);
  assert.strictEqual(ponteDoPainel.lerPublicacao(env3), null);
  sairDoTeste(semPonte);
  assert.strictEqual(semPonte.ts.chamadas.filter(function (c) { return c === TIRAR; }).length, 1);
  assert.strictEqual(semPonte.saida, '');
});

test('pela linha de comando, fase 5: o `off` que falha ao sair deixa o registro para a subida seguinte (R9)', async function (t) {
  let tirar = { codigo: 0 };
  const r = await subirComRede(t, { ts: tailscaleFalso({ [TIRAR]: function () { return tirar; } }) });
  tirar = { codigo: 1, erroTexto: 'falhou' };
  sairDoTeste(r);
  assert.deepStrictEqual(arquivos(r.env), ['codigo.json', 'publicacao.json']);
  assert.deepStrictEqual(ponteDoPainel.lerPublicacao(r.env), { porta: r.info.porta, pid: process.pid });
});

test('pela linha de comando, fase 5: sem --tailscale nada chama o Tailscale nem grava o codigo (R1)', async function (t) {
  const r = await subirComRede(t, { opcoes: { tailscale: false } });
  assert.deepStrictEqual([r.erros, r.codigo, r.ts.chamadas, r.aoSair.length], ['', 0, [], 2]);
  assert.match(r.saida, /^painel: http:\/\/127\.0\.0\.1:\d+\/\?chave=[0-9a-f]{64} \(ao vivo nesta maquina; Ctrl\+C para parar\)\nAbrir sessao pelo painel: desligado \(SDK do Claude/);
  assert.strictEqual(r.saida.split('\n').length, 3, 'so as duas linhas: ' + r.saida);
  assert.deepStrictEqual(arquivos(r.env), ['ponte.json']);
  assert.strictEqual((await pedidoCru(r.info.porta, 'GET / HTTP/1.1', 'central.exemplo.ts.net')).status, 403);
  sairDoTeste(r);
  assert.deepStrictEqual(arquivos(r.env), []);
});

test('pela linha de comando, fase 4: o ao vivo com o SDK diz que abre sessao, passa o ambiente e fecha a sessao ao sair (R1, R7)', async function (t) {
  const sdk = sdkFalso();
  const config = pastaTemporaria(t);
  const pasta = pastaTemporaria(t);
  // a pasta aceita no terminal, no .claude.json da pasta de config que o painel recebeu
  fs.writeFileSync(path.join(config, '.claude.json'), JSON.stringify({ projects: { [pasta]: { hasTrustDialogAccepted: true } } }));
  const env = { CLAUDE_CONFIG_DIR: config, CLAUDE_CODE_EXECPATH: path.join(config, 'claude.exe') };
  let buscadoCom = null;
  const r = await subirComRede(t, { env, opcoes: { tailscale: false,
    buscarSdk: function (e) { buscadoCom = e; return Promise.resolve({ modulo: sdk }); } } });
  assert.strictEqual(buscadoCom, env, 'procura o SDK com o ambiente do painel');
  assert.deepStrictEqual([r.erros, r.codigo], ['', 0]);
  const chave = (/\?chave=([0-9a-f]{64}) /.exec(r.saida) || [])[1];
  assert.strictEqual(r.saida, 'painel: http://127.0.0.1:' + r.info.porta + '/?chave=' + chave +
    ' (ao vivo nesta maquina; Ctrl+C para parar)\nAbrir sessao pelo painel: ligado\n');
  const cab = { Cookie: rede.cookie(r.info.porta, chave) };
  const dados = await rede.pedir(r.info.porta, { caminho: '/dados.json', cabecalhos: cab });
  assert.deepStrictEqual(JSON.parse(dados.texto).sdk, { ok: true });
  const a = await rede.daAba(r.info.porta, '/abrir', { pasta, texto: 'oi' }, cab);
  assert.strictEqual(a.status, 200, a.texto);
  const c = sdk.consultas[0];
  assert.deepStrictEqual([c.options.pathToClaudeCodeExecutable, c.options.env.CLAUDE_CONFIG_DIR, c.options.env.SWORN_PAINEL_SESSAO],
    [env.CLAUDE_CODE_EXECPATH, config, a.json.id], 'o claude do terminal e o ambiente do painel');
  sairDoTeste(r);
  assert.strictEqual(c.abortado, true, 'o Ctrl+C fecha a sessao aberta');
});

test('pela linha de comando, fase 4: sem o SDK o ao vivo sobe e diz por que nao abre sessao, e como ligar (R1)', async function (t) {
  const casos = [
    [{ motivo: SEM_SDK }, 'desligado (' + SEM_SDK + ')'],
    [{ motivo: 'o SDK do Claude em /x nao carregou (quebrado)' },
      'desligado (o SDK do Claude em /x nao carregou (quebrado)). Para ligar: npm install -g @anthropic-ai/claude-agent-sdk, ou SWORN_PAINEL_SDK=<pasta do SDK>'],
    [{ rejeita: new Error('explodiu') }, 'desligado (nao deu para carregar o SDK do Claude (explodiu)). Para ligar: npm install -g @anthropic-ai/claude-agent-sdk, ou SWORN_PAINEL_SDK=<pasta do SDK>'],
    // o que rejeita sem um Error: o texto lancado vale; sem texto nenhum, a reserva
    [{ rejeita: 'quebrou' }, 'desligado (nao deu para carregar o SDK do Claude (quebrou)). Para ligar: npm install -g @anthropic-ai/claude-agent-sdk, ou SWORN_PAINEL_SDK=<pasta do SDK>'],
    [{ rejeita: undefined }, 'desligado (nao deu para carregar o SDK do Claude (sem detalhe)). Para ligar: npm install -g @anthropic-ai/claude-agent-sdk, ou SWORN_PAINEL_SDK=<pasta do SDK>'],
  ];
  for (const [resposta, linha] of casos) {
    const r = await subirComRede(t, { opcoes: { tailscale: false, buscarSdk: function () {
      return 'rejeita' in resposta ? Promise.reject(resposta.rejeita) : resposta;
    } } });
    assert.deepStrictEqual([r.erros, r.codigo, r.info.ok], ['', 0, true], linha);
    assert.strictEqual(r.saida.split('\n')[1], 'Abrir sessao pelo painel: ' + linha);
    const chave = (/\?chave=([0-9a-f]{64}) /.exec(r.saida) || [])[1];
    const d = await rede.pedir(r.info.porta, { caminho: '/dados.json', cabecalhos: { Cookie: rede.cookie(r.info.porta, chave) } });
    assert.strictEqual(JSON.parse(d.texto).sdk.ok, false);
    sairDoTeste(r);
  }
});

test('pela linha de comando, fase 4: o erro que a subida lanca depois de procurar o SDK vira a falha dita, sem ponte', async function (t) {
  const config = pastaTemporaria(t);
  // o ambiente que explode quando a subida le o caminho do claude, ja depois do SDK procurado
  const env = new Proxy({ CLAUDE_CONFIG_DIR: config }, { get: function (alvo, k) {
    if (k === 'CLAUDE_CODE_EXECPATH') throw new Error('ambiente ilegivel');
    return alvo[k];
  } });
  const r = await subirComRede(t, { env, opcoes: { tailscale: false } });
  assert.deepStrictEqual([r.erros, r.codigo, r.info.ok, r.saida], ['ERRO: o painel nao subiu (ambiente ilegivel)\n', 1, false, '']);
  assert.deepStrictEqual(arquivos({ CLAUDE_CONFIG_DIR: config }), []);
});

test('pela linha de comando, fase 5: --novo-codigo troca o codigo e diz o que muda; vai sozinho (R4)', async function (t) {
  const env = { CLAUDE_CONFIG_DIR: pastaTemporaria(t) };
  ponteDoPainel.gravarCodigo(CODIGO, env);
  const r = await rodar(['--novo-codigo'], env);
  assert.strictEqual(r.codigo, 0, r.saida);
  const novo = ponteDoPainel.lerCodigo(env).codigo;
  assert.match(novo, /^[0-9a-f]{64}$/);
  assert.notStrictEqual(novo, CODIGO);
  assert.strictEqual(r.saida, 'codigo novo desta maquina, para o --ligar-a das outras: ' + novo + '\n' +
    'as maquinas ligadas param de mandar notas ate voce rodar o --ligar-a de novo em cada uma\n');
  for (const args of [['--novo-codigo', '--tailscale'], ['--novo-codigo', '--porta', '4818'], ['--prototipo', '--tailscale']]) {
    const x = await rodar(args, env);
    assert.strictEqual(x.codigo, 2, args.join(' ') + ': ' + x.saida);
  }
  assert.strictEqual(ponteDoPainel.lerCodigo(env).codigo, novo, 'o uso errado nao troca o codigo');
  // a pasta que nao aceita o arquivo: sai 1 e diz onde
  const ruim = { CLAUDE_CONFIG_DIR: pastaTemporaria(t) };
  fs.mkdirSync(ponteDoPainel.caminhoDoCodigo(ruim), { recursive: true });
  const erros = [];
  assert.strictEqual(painel.trocarCodigo({ env: ruim, errar: function (s) { erros.push(s); }, escrever: function () {} }), 1);
  assert.match(erros.join(''), /^ERRO: nao consegui gravar o codigo desta maquina em .*codigo\.json \(\w+\): confira a permissao da pasta\n$/);
});

test('pela linha de comando, fase 5: --tailscale chega a subida com a rede (sem o Tailscale no PATH, sai 1 e diz como instalar)', async function (t) {
  const config = pastaTemporaria(t);
  const vazia = pastaTemporaria(t);
  // o PATH so com uma pasta vazia: o teste nunca chama o Tailscale de verdade desta maquina
  const env = {};
  for (const k of Object.keys(process.env)) if (k.toLowerCase() !== 'path') env[k] = process.env[k];
  env.PATH = vazia;
  env.CLAUDE_CONFIG_DIR = config;
  const r = await new Promise(function (resolver, rejeitar) {
    const filho = spawn(process.execPath, [SCRIPT, '--tailscale', '--porta', '0'], { stdio: ['ignore', 'pipe', 'pipe'], env });
    let saida = '';
    const relogio = setTimeout(function () { filho.kill(); rejeitar(new Error('sem fim em ' + PRAZO_MS + ' ms: ' + saida)); }, PRAZO_MS);
    filho.stdout.on('data', function (d) { saida += d; });
    filho.stderr.on('data', function (d) { saida += d; });
    filho.on('close', function (codigo) { clearTimeout(relogio); resolver({ codigo, saida }); });
    filho.on('error', function (e) { clearTimeout(relogio); rejeitar(e); });
  });
  assert.strictEqual(r.codigo, 1, r.saida);
  assert.strictEqual(r.saida, 'ERRO: o Tailscale nao esta instalado nesta maquina: instale em tailscale.com/download e entre na conta\n');
  assert.deepStrictEqual(arquivos({ CLAUDE_CONFIG_DIR: config }), []);
});

test('pela linha de comando, fase 5: a publicacao velha tirada some do registro, mesmo quando a nova falha (R9)', async function (t) {
  const env = { CLAUDE_CONFIG_DIR: pastaTemporaria(t) };
  ponteDoPainel.gravarPublicacao({ porta: 5555, pid: 424242 }, env);
  const velha = JSON.stringify({ Web: { 'central.exemplo.ts.net:443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:5555' } } } } });
  const r = await subirComRede(t, { env, ts: tailscaleFalso({ 'serve status --json': { saida: velha }, publicar: { codigo: 1 } }) });
  assert.strictEqual(r.codigo, 1);
  assert.deepStrictEqual(r.ts.chamadas.slice(0, 3), ['status --json', 'serve status --json', TIRAR]);
  assert.strictEqual(fs.existsSync(ponteDoPainel.caminhoDaPublicacao(env)), false);
});

// Fase 5 (D961), passo P5: a ligacao desta maquina a um painel central (R5). O endereco vira so a origem pelo
// `new URL`; o teste troca o `pedir` para levar o /ola a um painel de teste em 127.0.0.1, sem que o remoto.json aceite
// esse endereco.
const CENTRAL = 'https://central.exemplo.ts.net';
const COLE = ': cole o endereco que o painel central imprimiu';

test('fase 5: o endereco do --ligar-a vira so a origem; cada recusa diz a causa (R5)', function () {
  const aceitos = {
    'https://central.exemplo.ts.net/?chave=abc': CENTRAL,
    '  HTTPS://Central.Exemplo.TS.NET/painel  ': CENTRAL,
    'https://central.exemplo.ts.net:443/': CENTRAL,
    'https://central.exemplo.ts.net#@outro.com': CENTRAL,
    'https://central.exemplo.ts.net?x=@outro.com': CENTRAL,
  };
  for (const [texto, origem] of Object.entries(aceitos)) {
    assert.deepStrictEqual(painel.origemDoEndereco(texto), { origem }, texto);
  }
  const recusados = {
    'central.exemplo.ts.net': 'o endereco nao e um link',
    '': 'o endereco nao e um link',
    'http://central.exemplo.ts.net': 'o endereco precisa comecar com https://',
    'ftp://central.exemplo.ts.net': 'o endereco precisa comecar com https://',
    'https://central.exemplo.ts.net:8443': 'o endereco nao pode ter porta nem usuario (@)',
    ['https://dono' + '@central.exemplo.ts.net']: 'o endereco nao pode ter porta nem usuario (@)',
    ['https://dono:senha' + '@central.exemplo.ts.net']: 'o endereco nao pode ter porta nem usuario (@)',
    'https://outro.com\\@central.exemplo.ts.net': 'o endereco precisa terminar em .ts.net',
    'https://outro.com?.ts.net': 'o endereco precisa terminar em .ts.net',
    'https://outro.com#.ts.net': 'o endereco precisa terminar em .ts.net',
    'https://central.exemplo.ts.net.outro.com': 'o endereco precisa terminar em .ts.net',
    'https://ts.net': 'o endereco precisa terminar em .ts.net',
    'https://127.0.0.1': 'o endereco precisa terminar em .ts.net',
  };
  for (const [texto, causa] of Object.entries(recusados)) {
    assert.deepStrictEqual(painel.origemDoEndereco(texto), { erro: causa + COLE }, texto);
  }
});

// Roda o ligarA com a entrada padrao de mentira e o /ola levado a `porta` (127.0.0.1). Resolve com o codigo, a saida,
// os erros e os pedidos feitos.
function ligar(endereco, o) {
  const { Readable } = require('node:stream');
  // com prazo, como toda espera de rede deste arquivo: o ligarA que sai sem chamar o `pronto` reprova em vez de travar
  return rede.comPrazo(new Promise(function (resolver) {
    const r = { saida: '', erros: '', pedidos: [] };
    painel.ligarA(endereco, Object.assign({
      entrada: Readable.from(o.linhas === undefined ? [] : o.linhas),
      escrever: function (s) { r.saida += s; }, errar: function (s) { r.erros += s; },
      sair: function (c) { r.codigo = c; },
      pedir: function (dados, op, corpo, fim) {
        r.pedidos.push({ base: dados.base, caminho: op.caminho, semToken: op.semToken === true, prazo: op.prazo });
        const gancho = require(path.join(__dirname, '..', 'scripts', 'painel-gancho.js'));
        return gancho.pedir(Object.assign({}, dados, { base: 'http://127.0.0.1:' + o.porta }), op, corpo, fim);
      },
      pronto: function (c) { r.pronto = c; resolver(r); }
    }, o.opcoes));
  }), 'ligarA');
}

test('fase 5: --ligar-a confere o codigo pelo /ola e so entao grava a ligacao; repetido, diz que trocou (R5)', async function (t) {
  const env = { CLAUDE_CONFIG_DIR: pastaTemporaria(t) };
  const { porta } = await rede.subirVivo(t, comCodigo({ atual: { codigo: CODIGO } }));
  const r = await ligar('https://Central.Exemplo.ts.net/?chave=' + rede.CHAVE, { porta, linhas: ['  ' + CODIGO.toUpperCase() + '\r\n'], opcoes: { env } });
  assert.deepStrictEqual([r.codigo, r.pronto, r.erros], [0, 0, '']);
  assert.strictEqual(r.saida, 'cole o codigo que o painel central imprimiu:\n' +
    'ligado a ' + CENTRAL + ': as sessoes novas desta maquina aparecem no painel central\n');
  assert.deepStrictEqual(r.pedidos.map(function (p) { return [p.base, p.caminho.split('?')[0], p.semToken, p.prazo]; }),
    [[CENTRAL, '/ola', true, 5000]]);
  assert.deepStrictEqual(ponteDoPainel.lerRemoto(env), { base: CENTRAL, codigo: CODIGO });

  // de novo, a outro endereco e com um painel de pe nesta maquina: troca a ligacao, diz qual era e avisa da ponte
  ponteDoPainel.gravar({ porta: 4818, token: rede.TOKEN, pid: process.pid }, env);
  const r2 = await ligar('https://outra.exemplo.ts.net', { porta, linhas: [CODIGO + '\n'], opcoes: { env } });
  assert.strictEqual(r2.codigo, 0, r2.erros);
  assert.strictEqual(r2.saida, 'cole o codigo que o painel central imprimiu:\n' +
    'ligado a https://outra.exemplo.ts.net: as sessoes novas desta maquina aparecem no painel central' +
    ' (a ligacao anterior a ' + CENTRAL + ' foi trocada)\n' +
    'ha um painel de pe nesta maquina: enquanto ele estiver de pe, as sessoes desta maquina aparecem nele; pare-o (Ctrl+C no terminal dele) para elas irem ao painel central\n');
  assert.deepStrictEqual(ponteDoPainel.lerRemoto(env), { base: 'https://outra.exemplo.ts.net', codigo: CODIGO });
  // a ponte de pid morto nao conta como painel de pe
  // o pid deste processo esta vivo de verdade: so o pidVivo das opcoes diz que nao, e e ele que vale
  ponteDoPainel.gravar({ porta: 4818, token: rede.TOKEN, pid: process.pid }, env);
  const r3 = await ligar(CENTRAL, { porta, linhas: [CODIGO], opcoes: { env, pidVivo: function () { return false; } } });
  assert.strictEqual(r3.codigo, 0, r3.erros);
  assert.doesNotMatch(r3.saida, /ha um painel de pe/);
});

test('fase 5: --ligar-a recusa o endereco, o codigo fora da forma e o painel que nao reconhece, sem gravar nada (R5)', async function (t) {
  const env = { CLAUDE_CONFIG_DIR: pastaTemporaria(t) };
  const { porta } = await rede.subirVivo(t, comCodigo({ atual: { codigo: CODIGO } }));
  const naoReconheceu = 'ERRO: o painel central nao respondeu ou nao reconheceu o codigo: confira se ele esta de pe com --tailscale e copie o codigo de novo\n';
  // o endereco errado: nem pede o codigo
  const e1 = await ligar('http://central.exemplo.ts.net', { porta, linhas: [CODIGO], opcoes: { env } });
  assert.deepStrictEqual([e1.codigo, e1.pronto, e1.saida, e1.erros, e1.pedidos.length],
    [1, 1, '', 'ERRO: o endereco precisa comecar com https://' + COLE + '\n', 0]);
  // o codigo fora da forma (curto, vazio, nao hex, a entrada que acaba sem nada): nem pergunta ao painel
  for (const linhas of [['abc\n'], ['\n'], ['g'.repeat(64)], [], [CODIGO + 'a']]) {
    const e = await ligar(CENTRAL, { porta, linhas, opcoes: { env } });
    assert.strictEqual(e.codigo, 1, JSON.stringify(linhas));
    assert.strictEqual(e.erros, 'ERRO: o codigo tem 64 letras e numeros (0-9, a-f): copie o que o painel central imprimiu\n');
    assert.strictEqual(e.pedidos.length, 0);
  }
  // o codigo certo na forma e errado no painel; o painel sem --tailscale (sem codigo); a porta fechada
  const outro = await rede.subirVivo(t);
  const fechada = await new Promise(function (r) { const s = net.createServer().listen(0, '127.0.0.1', function () { const p = s.address().port; s.close(function () { r(p); }); }); });
  for (const [rotulo, p, codigo] of [['codigo errado', porta, 'f0'.repeat(32)], ['sem codigo', outro.porta, CODIGO], ['fechada', fechada, CODIGO]]) {
    const e = await ligar(CENTRAL, { porta: p, linhas: [codigo + '\n'], opcoes: { env } });
    assert.deepStrictEqual([e.codigo, e.erros, e.pedidos.length], [1, naoReconheceu, 1], rotulo);
  }
  assert.strictEqual(fs.existsSync(ponteDoPainel.caminhoDoRemoto(env)), false, 'nada gravado');
  // a pasta que nao aceita o arquivo: sai 1 e diz onde
  fs.mkdirSync(ponteDoPainel.caminhoDoRemoto(env), { recursive: true });
  const e3 = await ligar(CENTRAL, { porta, linhas: [CODIGO], opcoes: { env } });
  assert.strictEqual(e3.codigo, 1);
  assert.match(e3.erros, /^ERRO: nao consegui gravar a ligacao em .*remoto\.json \(\w+\): confira a permissao da pasta\n$/);
});

// O impostor responde a prova do token local, mas nao a do codigo: o --ligar-a nunca manda o codigo, nem grava.
test('fase 5: --ligar-a com a prova do codigo divergente nao manda o codigo (R5)', async function (t) {
  const env = { CLAUDE_CONFIG_DIR: pastaTemporaria(t) };
  const recebidos = [];
  const impostor = http.createServer(function (req, res) {
    recebidos.push({ caminho: req.url, token: req.headers['x-painel-token'] });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    const numero = new URL(req.url, 'http://x').searchParams.get('numero') || '';
    res.end(JSON.stringify({ prova: ponteDoPainel.prova(CODIGO, numero), provaDoCodigo: 'f'.repeat(64) }));
  });
  await new Promise(function (r) { impostor.listen(0, '127.0.0.1', r); });
  t.after(function () { impostor.closeAllConnections(); impostor.close(); });
  const e = await ligar(CENTRAL, { porta: impostor.address().port, linhas: [CODIGO], opcoes: { env } });
  assert.strictEqual(e.codigo, 1);
  assert.deepStrictEqual(recebidos.map(function (r) { return [r.caminho.split('?')[0], r.token]; }), [['/ola', undefined]]);
  assert.ok(!recebidos[0].caminho.includes(CODIGO), 'o codigo nao vai no endereco');
  assert.strictEqual(fs.existsSync(ponteDoPainel.caminhoDoRemoto(env)), false);
});

test('fase 5: --desligar apaga a ligacao; sem ligacao diz e sai 0; o arquivo que nao sai diz onde (R5)', function (t) {
  const env = { CLAUDE_CONFIG_DIR: pastaTemporaria(t) };
  function desligar(e) {
    const r = { saida: '', erros: '' };
    r.codigo = painel.desligar({ env: e, escrever: function (s) { r.saida += s; }, errar: function (s) { r.erros += s; } });
    return r;
  }
  assert.deepStrictEqual(desligar(env), { saida: 'nenhuma ligacao gravada\n', erros: '', codigo: 0 });
  ponteDoPainel.gravarRemoto({ base: CENTRAL, codigo: CODIGO }, env);
  assert.deepStrictEqual(desligar(env),
    { saida: 'ligacao apagada: as sessoes desta maquina nao vao mais ao painel central\n', erros: '', codigo: 0 });
  assert.strictEqual(fs.existsSync(ponteDoPainel.caminhoDoRemoto(env)), false);
  fs.mkdirSync(ponteDoPainel.caminhoDoRemoto(env), { recursive: true });
  const r = desligar(env);
  assert.strictEqual(r.codigo, 1);
  assert.match(r.erros, /^ERRO: nao consegui apagar a ligacao em .*remoto\.json: confira a permissao da pasta\n$/);
});

test('pela linha de comando, fase 5: --ligar-a e --desligar vao sozinhos; a entrada vazia recusa o codigo (R5)', async function (t) {
  const env = { CLAUDE_CONFIG_DIR: pastaTemporaria(t) };
  for (const args of [['--ligar-a'], ['--ligar-a', CENTRAL, '--tailscale'], ['--tailscale', '--ligar-a'], ['--desligar', '--tailscale'],
    ['--desligar', CENTRAL]]) {
    const x = await rodar(args, env);
    assert.strictEqual(x.codigo, 2, args.join(' ') + ': ' + x.saida);
    assert.match(x.saida, /^ERRO: --(ligar-a|desligar) vai sozinho/, args.join(' '));
  }
  const ruim = await rodar(['--ligar-a', 'http://central.exemplo.ts.net'], env);
  assert.deepStrictEqual([ruim.codigo, ruim.saida], [1, 'ERRO: o endereco precisa comecar com https://' + COLE + '\n']);
  // a entrada padrao que acaba sem nada (o rodar a liga ao nada)
  const vazio = await rodar(['--ligar-a', CENTRAL], env);
  assert.strictEqual(vazio.codigo, 1, vazio.saida);
  assert.match(vazio.saida, /cole o codigo que o painel central imprimiu:\n/);
  assert.match(vazio.saida, /ERRO: o codigo tem 64 letras e numeros/);
  const sem = await rodar(['--desligar'], env);
  assert.deepStrictEqual([sem.codigo, sem.saida], [0, 'nenhuma ligacao gravada\n']);
  assert.deepStrictEqual(arquivos(env), []);
});

test('fase 5: --ligar-a recusa a senha sem usuario no endereco (https://:senha@...) (R5)', function () {
  assert.deepStrictEqual(painel.origemDoEndereco('https://:senha' + '@central.exemplo.ts.net'),
    { erro: 'o endereco nao pode ter porta nem usuario (@)' + COLE });
});

test('fase 5: --ligar-a le so a 1a linha e segue sem esperar o fim da entrada (o terminal nao fecha o stdin) (R5)', { timeout: 10000 }, async function (t) {
  const { PassThrough } = require('node:stream');
  const env = { CLAUDE_CONFIG_DIR: pastaTemporaria(t) };
  const { porta } = await rede.subirVivo(t, comCodigo({ atual: { codigo: CODIGO } }));
  const entrada = new PassThrough();
  entrada.write(CODIGO + '\nlixo da linha seguinte');
  // sem entrada.end(): quem digita no terminal nao fecha a entrada depois do Enter
  const r = await ligar(CENTRAL, { porta, opcoes: { env, entrada } });
  assert.strictEqual(r.codigo, 0, r.erros);
  assert.deepStrictEqual(ponteDoPainel.lerRemoto(env), { base: CENTRAL, codigo: CODIGO });
});
