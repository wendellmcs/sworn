'use strict';
// D244/defeito 11 (D242 secao 3.11): a onda 7 despachou 28 inspetores e o contador disse 11. Os
// hooks de um disparo paralelo rodam ao mesmo tempo, e o estado da sessao era ler-mudar-gravar sem
// trava: um gravava por cima do outro, e uma leitura no meio de uma gravacao lia JSON pela metade
// e zerava o estado INTEIRO (medido antes da correcao: 20 disparos -> 3, 2, 15, 15, 17).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'portao-agente.js');

function disparo(tmp, cwd) {
  return new Promise((ok) => {
    const p = spawn(process.execPath, [SCRIPT], { env: Object.assign({}, process.env, { SWORN_TMP: tmp }) });
    p.on('close', ok);
    p.stdin.end(JSON.stringify({ session_id: 'corr', cwd: cwd, hook_event_name: 'PreToolUse', tool_name: 'Agent',
      tool_input: { subagent_type: 'x', prompt: 'p' } }));
  });
}

test('D244/defeito 11: 20 disparos paralelos contam 20, e o resto do estado sobrevive', async () => {
  for (let rodada = 0; rodada < 3; rodada++) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-corrida-'));
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-corrida-proj-'));
    try {
      fs.mkdirSync(path.join(tmp, 'sworn'), { recursive: true });
      fs.writeFileSync(path.join(tmp, 'sworn', 'corr.json'), JSON.stringify({ gitAbertura: ['a.js'] }), 'utf8');
      await Promise.all(Array.from({ length: 20 }, () => disparo(tmp, cwd)));
      const s = JSON.parse(fs.readFileSync(path.join(tmp, 'sworn', 'corr.json'), 'utf8'));
      assert.strictEqual(s.contadores.agentes_despachados, 20, 'rodada ' + (rodada + 1) + ': ' + JSON.stringify(s));
      assert.deepStrictEqual(s.gitAbertura, ['a.js'], 'a foto da abertura se perdeu no meio da corrida');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
      fs.rmSync(cwd, { recursive: true, force: true });
    }
  }
});

// Quem le sem trava (`estado.ler` direto, como o portao-escopo) nao pode ver arquivo pela metade.
test('D244/defeito 11: leitor sem trava nunca ve o estado vazio enquanto outro grava', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-leitor-'));
  const lib = JSON.stringify(path.join(__dirname, '..', 'scripts', 'lib', 'estado.js'));
  const env = Object.assign({}, process.env, { SWORN_TMP: tmp });
  const escritor = 'const e=require(' + lib + ');const g="x".repeat(200000);' +
    'for(let i=0;i<150;i++)e.gravar("leit",{gitAbertura:["a.js"],p:g+i});';
  // #80: a leitura vazia diz o que havia no disco logo depois dela (o erro da leitura crua e os nomes da pasta), para a
  // falha rara trazer a causa: a pasta apagada por outro programa e a troca no meio sao casos diferentes
  const leitor = 'const e=require(' + lib + ');const fs=require("node:fs");const path=require("node:path");' +
    'const arq=e.caminhoSessao("leit");const tenta=(fn)=>{try{return fn()}catch(x){return x.code||x.message}};' +
    'let v=0;const vistas=[];for(let i=0;i<3000;i++){if(e.ler("leit").gitAbertura)continue;v++;' +
    'if(vistas.length<5)vistas.push({leitura:i,crua:tenta(()=>fs.readFileSync(arq,"utf8").length+" caracteres"),' +
    'pasta:tenta(()=>fs.readdirSync(path.dirname(arq)))});}process.stdout.write(JSON.stringify({v:v,vistas:vistas}));';
  try {
    const estado = require('../scripts/lib/estado.js');
    const antes = process.env.SWORN_TMP;
    process.env.SWORN_TMP = tmp;
    try { estado.gravar('leit', { gitAbertura: ['a.js'] }); } finally {
      if (antes === undefined) delete process.env.SWORN_TMP; else process.env.SWORN_TMP = antes;
    }
    const rodar = (codigo) => new Promise((ok) => {
      let saida = '';
      let erro = '';
      const p = spawn(process.execPath, ['-e', codigo], { env: env });
      p.stdout.on('data', (d) => { saida += d; });
      p.stderr.on('data', (d) => { erro += d; });
      p.on('close', (codigo, sinal) => ok({ codigo, sinal, saida, erro }));
    });
    const [escreveu, leu] = await Promise.all([rodar(escritor), rodar(leitor)]);
    const tudo = 'escritor: ' + JSON.stringify(escreveu) + '\nleitor: ' + JSON.stringify(leu);
    assert.deepStrictEqual([escreveu.codigo, leu.codigo], [0, 0], tudo);
    assert.strictEqual(JSON.parse(leu.saida).v, 0, 'o leitor viu o estado vazio\n' + tudo);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

/**
 * #80: le a sessao `id` com o fs trocado em volta: `preparar(arquivo)` monta a pasta, e `naLeitura(n, arquivo)` roda
 * antes da n-esima leitura crua do arquivo (o ENOENT que ela lancar chega ao `ler`). Devolve o estado e as leituras.
 */
function lerCom(preparar, naLeitura) {
  const estado = require('../scripts/lib/estado.js');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-troca-'));
  const antes = process.env.SWORN_TMP;
  const crua = fs.readFileSync;
  let leituras = 0;
  process.env.SWORN_TMP = tmp;
  try {
    const arquivo = estado.caminhoSessao('troca');
    fs.mkdirSync(path.dirname(arquivo), { recursive: true });
    preparar(arquivo);
    fs.readFileSync = function (alvo) {
      if (alvo === arquivo) naLeitura(++leituras, arquivo);
      return crua.apply(fs, arguments);
    };
    return { lido: estado.ler('troca'), leituras: leituras };
  } finally {
    fs.readFileSync = crua;
    if (antes === undefined) delete process.env.SWORN_TMP; else process.env.SWORN_TMP = antes;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
const semArquivo = () => { throw Object.assign(new Error('nao existe'), { code: 'ENOENT' }); };

test('#80: o arquivo ausente no meio da troca nao e sessao vazia: o leitor espera a troca acabar', () => {
  const temp = (arquivo) => arquivo + '.123.abc.tmp';
  const r = lerCom((arquivo) => fs.writeFileSync(temp(arquivo), '{"frente":"x"}'),
    (n, arquivo) => { if (n === 4) fs.renameSync(temp(arquivo), arquivo); });
  assert.deepStrictEqual(r, { lido: { frente: 'x' }, leituras: 4 });
});

test('#80: a troca que acaba entre a leitura e a conferida na pasta tambem nao vira sessao vazia', () => {
  const r = lerCom((arquivo) => fs.writeFileSync(arquivo, '{"frente":"x"}'), (n) => { if (n === 1) semArquivo(); });
  assert.deepStrictEqual(r, { lido: { frente: 'x' }, leituras: 2 });
});

test('#80: a sessao que nunca existiu responde vazio sem esperar, com a trava, outra sessao ou resto velho na pasta', () => {
  const r = lerCom((arquivo) => {
    fs.writeFileSync(arquivo + '.trava', ''); // a do proprio alterar, que le com a trava na mao
    fs.writeFileSync(path.join(path.dirname(arquivo), 'outra-troca.json.1.a.tmp'), '{}');
    const resto = arquivo + '.123.abc.tmp'; // de um processo morto antes de renomear
    fs.writeFileSync(resto, '{}');
    const velho = new Date(Date.now() - 60 * 1000);
    fs.utimesSync(resto, velho, velho);
  }, () => {});
  assert.deepStrictEqual(r, { lido: {}, leituras: 2 });
});

test('#80: com a pasta lenta de listar, o temporario novo de um processo morto nao prende a leitura alem do teto', () => {
  const r = lerCom((arquivo) => {
    fs.writeFileSync(arquivo + '.123.abc.tmp', '{');
    const novo = new Date(Date.now() + 3600 * 1000); // segue novo a leitura inteira
    fs.utimesSync(arquivo + '.123.abc.tmp', novo, novo);
  }, () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60));
  assert.deepStrictEqual(r.lido, {});
  assert.ok(r.leituras > 2 && r.leituras <= 60, 'leituras: ' + r.leituras);
});

// D1043: a fila (5 s), a leitura (2 s) e o renomear (2 s) somados cabem no prazo de 10 s do gancho.
test('D244/defeito 11: o renomear preso para em 2 s, e a leitura presa tambem', () => {
  const estado = require('../scripts/lib/estado.js');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-preso-'));
  const agora = Date.now;
  const { renameSync, readFileSync } = fs;
  const zero = agora();
  let relogio = zero;
  const preso = function () { relogio += 100; throw Object.assign(new Error('preso'), { code: 'EBUSY' }); };
  const alvo = path.join(tmp, 'x.json');
  const escrever = process.stderr.write;
  try {
    Date.now = function () { return relogio; };
    fs.renameSync = preso;
    estado.gravarAtomico(alvo, '{}');
    const renomear = relogio - zero;
    fs.renameSync = renameSync;
    assert.strictEqual(readFileSync(alvo, 'utf8'), '{}', 'o ultimo recurso grava direto');
    relogio = zero;
    fs.readFileSync = preso;
    assert.deepStrictEqual(estado.ler('preso'), {});
    const ler = relogio - zero;
    let aviso = '';
    process.stderr.write = function (t) { aviso += t; return true; };
    estado.gravar('preso', {});
    process.stderr.write = escrever;
    assert.match(aviso, /preso\.json \(erro EBUSY\).*O proximo gancho tenta de novo.*outro programa.*sua conta pode ler/, 'o aviso diz o arquivo, o erro e o que fazer');
    assert.ok(renomear >= 1500 && renomear <= 2300 && ler >= 1500 && ler <= 2300, 'renomear ' + renomear + ', ler ' + ler);
  } finally {
    Date.now = agora;
    process.stderr.write = escrever;
    fs.renameSync = renameSync;
    fs.readFileSync = readFileSync;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// D1043: com a maquina cheia, 20 disparos levam mais de 2 s para passar pela trava, e quem desistia gravava por cima.
// Enquanto a trava muda de mao, a fila anda, e quem espera espera mais; a trava parada segue valendo os 2 s.
test('D244/defeito 11: quem espera a trava espera enquanto a fila anda, e desiste em 2 s da trava parada', async () => {
  const estado = require('../scripts/lib/estado.js');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-fila-'));
  const antes = process.env.SWORN_TMP;
  process.env.SWORN_TMP = tmp;
  try {
    fs.mkdirSync(path.join(tmp, 'sworn'), { recursive: true });
    const trava = estado.caminhoTrava('fila');
    fs.writeFileSync(trava, 'outro', 'utf8');
    // o outro processo faz a trava trocar de mao a cada 100 ms, por 3 s contados do primeiro toque, e a solta
    const outro = spawn(process.execPath, ['-e', 'const fs=require("fs"),t=process.argv[1],fim=Date.now()+3000;' +
      'console.log("pronto");const i=setInterval(function(){if(Date.now()>fim){clearInterval(i);fs.rmSync(t);return;}' +
      'const d=new Date();fs.utimesSync(t,d,d);},100);', trava], { stdio: ['ignore', 'pipe', 'inherit'] });
    const saiu = new Promise((ok) => outro.on('close', ok));
    await new Promise((ok) => outro.stdout.once('data', ok));
    const pegou = estado.travar('fila');
    await saiu;
    assert.strictEqual(pegou, true, 'desistiu com a fila andando');
    const t0 = Date.now();
    assert.strictEqual(estado.travar('fila'), false, 'a trava parada nao se toma');
    const levou = Date.now() - t0;
    assert.ok(levou >= 1900 && levou < 6000, 'a trava parada espera os 2 s, nao o teto da fila: ' + levou);
  } finally {
    if (antes === undefined) delete process.env.SWORN_TMP; else process.env.SWORN_TMP = antes;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// D1043: a fila que nunca acaba tem teto, menor que o prazo do gancho. O relogio e a hora da trava sao daqui (meio
// segundo e outra mao a cada olhada): com os de verdade, a maquina cheia parava a fila e o teste caia sem defeito.
test('D244/defeito 11: a fila que nao acaba para no teto', () => {
  const estado = require('../scripts/lib/estado.js');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-teto-'));
  const antes = process.env.SWORN_TMP;
  const agora = Date.now;
  const statSync = fs.statSync;
  process.env.SWORN_TMP = tmp;
  try {
    fs.mkdirSync(path.join(tmp, 'sworn'), { recursive: true });
    const trava = estado.caminhoTrava('teto');
    fs.writeFileSync(trava, 'outro', 'utf8');
    const zero = agora();
    let relogio = zero;
    Date.now = function () { return relogio; };
    fs.statSync = function (p) {
      if (p !== trava) return statSync.apply(fs, arguments);
      relogio += 500;
      if (relogio - zero > 60000) throw new Error('a espera nao tem teto');
      return { mtimeMs: relogio };
    };
    const pegou = estado.travar('teto');
    const levou = relogio - zero;
    assert.strictEqual(pegou, false, 'esperou a fila inteira');
    assert.ok(levou >= 4500 && levou <= 6000, 'o teto e de 5 s: ' + levou);
  } finally {
    Date.now = agora;
    fs.statSync = statSync;
    if (antes === undefined) delete process.env.SWORN_TMP; else process.env.SWORN_TMP = antes;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('D244/defeito 11: trava abandonada por processo morto nao prende a sessao', () => {
  const estado = require('../scripts/lib/estado.js');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-trava-'));
  const antes = process.env.SWORN_TMP;
  process.env.SWORN_TMP = tmp;
  try {
    fs.mkdirSync(path.join(tmp, 'sworn'), { recursive: true });
    const trava = estado.caminhoTrava('velha');
    fs.writeFileSync(trava, 'morto', 'utf8');
    const velho = new Date(Date.now() - 60 * 1000);
    fs.utimesSync(trava, velho, velho);
    const t0 = Date.now();
    assert.strictEqual(estado.incrementar('velha', 'x'), 1);
    assert.ok(Date.now() - t0 < 1500, 'esperou a trava velha em vez de a tomar');
    assert.strictEqual(fs.existsSync(trava), false, 'a trava tem de ser solta no fim');
  } finally {
    if (antes === undefined) delete process.env.SWORN_TMP; else process.env.SWORN_TMP = antes;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
