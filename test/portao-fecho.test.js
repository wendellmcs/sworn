'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const comum = require('./lib/comum.js');

const RAIZ = path.join(__dirname, '..');

// F1 (s372): o gancho roda em processo (comum.ganchoComoProcesso, que manda por processo o que sai por process.exit,
// como o portao-apelido.js), salvo com `processo`: o processo de verdade fica nos testes do R6, que conferem o exit 0
// depois da falha. Em processo o gancho que falha e libera volta com status 1: a falha que o teste nao provocou
// reprova o assert do status, em vez de passar como "sem opiniao".
// H15(b) (D923): o advisor sai desligado por padrao, para o advisorModel das settings de quem roda a suite nao mudar
// os testes; os do H15(b) o ligam com fechoComAdvisor.
function rodar(script, entrada, tmp, envExtra, processo) {
  const env = Object.assign({}, process.env, { SWORN_TMP: tmp, CLAUDE_CODE_DISABLE_ADVISOR_TOOL: '1' }, envExtra || {});
  if (!processo) return comum.ganchoComoProcesso(path.join('scripts', script), entrada, { env: env });
  const r = comum.nodeSync(process.execPath, [path.join(RAIZ, 'scripts', script)], {
    input: JSON.stringify(entrada),
    encoding: 'utf8',
    env: env
  });
  let json = null;
  if (r.stdout && r.stdout.trim()) { try { json = JSON.parse(r.stdout); } catch (e) { json = null; } }
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, json };
}

function comTmp(fn) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-fecho-'));
  try { fn(base); } finally { fs.rmSync(base, { recursive: true, force: true }); }
}

/**
 * Roda fn(estado) com SWORN_TMP=tmp e restaura a variavel de antes, mesmo se fn lancar. O estado.js le o SWORN_TMP a
 * cada chamada (raiz()), entao basta trocar a variavel: nao ha modulo para recarregar.
 */
function comEstado(tmp, fn) {
  const antes = process.env.SWORN_TMP;
  process.env.SWORN_TMP = tmp;
  try {
    return fn(require('../scripts/lib/estado.js'));
  } finally {
    if (antes === undefined) delete process.env.SWORN_TMP; else process.env.SWORN_TMP = antes;
  }
}

/**
 * Faz a gravacao do contadores.json lancar. No Windows, .claude/sworn e um arquivo; nos outros a leitura de dentro
 * dele ja da ENOTDIR e a descarga desiste sem lancar: la e uma pasta sem permissao de escrita, que so o root ignora
 * (por isso os testes que usam isto pulam com SOU_ROOT).
 */
const SOU_ROOT = !!process.getuid && process.getuid() === 0;
function quebrarDescarga(tmp) {
  const alvo = path.join(tmp, '.claude', 'sworn');
  fs.mkdirSync(path.dirname(alvo), { recursive: true });
  if (process.platform === 'win32') fs.writeFileSync(alvo, 'nao e uma pasta', 'utf8');
  else fs.mkdirSync(alvo, { mode: 0o555 });
}

/** Uma linha de transcript com o uso de contexto de n tokens, como o fecho le. */
const linhaDeUso = (n) => JSON.stringify({ type: 'assistant', message: { usage: { input_tokens: n,
  cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } }) + '\n';

test('fecho: sem trabalho real no turno, nao bloqueia (custo zero em conversa)', () => {
  comTmp((tmp) => {
    const r = rodar('portao-fecho.js', {
      session_id: 's1', cwd: tmp, hook_event_name: 'Stop',
      last_assistant_message: 'Pronto, tudo certo.'
    }, tmp);
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.json, null, 'nao devia emitir decisao');
  });
});

test('fecho: com trabalho real e alegacao sem evidencia, bloqueia', () => {
  comTmp((tmp) => {
    rodar('marcar-trabalho.js', { session_id: 's1', cwd: tmp, tool_name: 'Edit' }, tmp);
    const r = rodar('portao-fecho.js', {
      session_id: 's1', cwd: tmp, hook_event_name: 'Stop',
      last_assistant_message: 'Pronto, os testes passaram.'
    }, tmp);
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.json.decision, 'block');
    assert.ok(r.json.reason.includes('trava 3'));
  });
});

test('fecho: com trabalho real e evidencia colada, libera', () => {
  comTmp((tmp) => {
    rodar('marcar-trabalho.js', { session_id: 's1', cwd: tmp, tool_name: 'Edit' }, tmp);
    const r = rodar('portao-fecho.js', {
      session_id: 's1', cwd: tmp, hook_event_name: 'Stop',
      last_assistant_message: 'Os testes passaram.\n```\n# pass 12\n# fail 0\n```'
    }, tmp);
    assert.strictEqual(r.json, null);
  });
});

test('fecho: bloqueia no maximo uma vez por turno (sem laco)', () => {
  comTmp((tmp) => {
    rodar('marcar-trabalho.js', { session_id: 's1', cwd: tmp, tool_name: 'Edit' }, tmp);
    const entrada = {
      session_id: 's1', cwd: tmp, hook_event_name: 'Stop',
      last_assistant_message: 'Pronto.'
    };
    const primeiro = rodar('portao-fecho.js', entrada, tmp);
    const segundo = rodar('portao-fecho.js', entrada, tmp);
    assert.strictEqual(primeiro.json.decision, 'block');
    assert.strictEqual(segundo.json, null, 'a segunda passada tem de liberar');
  });
});

test('fecho: stop_hook_active true libera de imediato', () => {
  comTmp((tmp) => {
    rodar('marcar-trabalho.js', { session_id: 's1', cwd: tmp, tool_name: 'Edit' }, tmp);
    const r = rodar('portao-fecho.js', {
      session_id: 's1', cwd: tmp, hook_event_name: 'Stop',
      stop_hook_active: true, last_assistant_message: 'Pronto.'
    }, tmp);
    assert.strictEqual(r.json, null);
  });
});

test('fecho: mostra no fecho quantas vezes o escopo foi ampliado (desenho §5)', () => {
  comTmp((tmp) => {
    rodar('marcar-trabalho.js', { session_id: 's1', cwd: tmp, tool_name: 'Edit' }, tmp);
    comEstado(tmp, (estado) => estado.incrementar('s1', 'escopo_ampliado'));

    const r = rodar('portao-fecho.js', {
      session_id: 's1', cwd: tmp, hook_event_name: 'Stop',
      last_assistant_message: 'Segue o resumo.\n```\nok\n```'
    }, tmp);
    assert.ok(r.json && r.json.systemMessage, 'devia avisar o usuario');
    assert.ok(r.json.systemMessage.includes('1'));
    // D39: o rotulo tem de dizer o que o contador realmente mede (ampliado), nao
    // "reescrito" - criar o escopo do zero e o caminho obediente, nao uma reescrita.
    assert.ok(r.json.systemMessage.includes('ampliado'),
      'o aviso tem de dizer "ampliado": ' + r.json.systemMessage);
  });
});

test('fecho: turno liberado limpa a marca', () => {
  comTmp((tmp) => {
    rodar('marcar-trabalho.js', { session_id: 's1', cwd: tmp, tool_name: 'Edit' }, tmp);
    rodar('portao-fecho.js', {
      session_id: 's1', cwd: tmp, hook_event_name: 'Stop', last_assistant_message: 'Ola.'
    }, tmp);
    const r = rodar('portao-fecho.js', {
      session_id: 's1', cwd: tmp, hook_event_name: 'Stop', last_assistant_message: 'Pronto.'
    }, tmp);
    assert.strictEqual(r.json, null, 'sem marca nova, nao ha portao');
  });
});

// D33: contador da D14 chega ao arquivo duravel sem duplicar, e a ordem e descarregar-depois-limpar.

test('fecho D33: descarga persiste no arquivo duravel sem duplicar o contador (D14/D20)', () => {
  comTmp((tmp) => {
    fs.mkdirSync(path.join(tmp, '.claude', 'sworn'), { recursive: true });
    rodar('marcar-trabalho.js', { session_id: 's1', cwd: tmp, tool_name: 'Edit' }, tmp);
    rodar('portao-fecho.js', {
      session_id: 's1', cwd: tmp, hook_event_name: 'Stop',
      last_assistant_message: 'Pronto.'
    }, tmp);
    rodar('portao-fecho.js', {
      session_id: 's1', cwd: tmp, hook_event_name: 'Stop',
      last_assistant_message: 'Pronto.'
    }, tmp);
    const bruto = fs.readFileSync(path.join(tmp, '.claude', 'sworn', 'contadores.json'), 'utf8');
    const contadores = JSON.parse(bruto);
    assert.strictEqual(contadores.fecho_sem_evidencia, 1, 'esperava 1, nao 2: descarregar nao pode duplicar');
  });
});

// B3 (s369, R-dsh): o turno que encerra conta o estado tipado do fecho e cada pedido ao dono pela classe da D785;
// o pedido fora das 4 classes e a falha medida (pergunta_fora_da_classe).
test('B3: o fecho conta o estado tipado e as perguntas ao dono por classe', () => {
  comTmp((tmp) => {
    fs.mkdirSync(path.join(tmp, '.claude', 'sworn'), { recursive: true });
    const turno = (id, msg) => {
      rodar('marcar-trabalho.js', { session_id: id, cwd: tmp, tool_name: 'Edit' }, tmp);
      rodar('portao-fecho.js', { session_id: id, cwd: tmp, hook_event_name: 'Stop', last_assistant_message: msg }, tmp);
    };
    turno('b3a', 'Feito o que dava.\nPreciso do dono: publicar a 0.23.0 e empurrar o backup.');
    turno('b3b', 'Preciso do dono: qual nome de variavel eu uso?');
    turno('b3c', 'Espero: a leva do Codex rodando em segundo plano.');
    turno('b3d', 'Pronto, os testes passaram.\n```\n# pass 4\n# fail 0\n```');
    // a linha colada num bloco de codigo e o pedido vazio nao sao pedido ao dono
    turno('b3e', 'O log da rodada:\n```\nPreciso do dono: publicar\n```\nPreciso do dono:');
    const c = JSON.parse(fs.readFileSync(path.join(tmp, '.claude', 'sworn', 'contadores.json'), 'utf8'));
    assert.strictEqual(c.fecho_bloqueado, 2, 'os dois pedidos ao dono: ' + JSON.stringify(c));
    assert.strictEqual(c.pergunta_externo, 1, JSON.stringify(c));
    assert.strictEqual(c.pergunta_fora_da_classe, 1, 'o nome de variavel e decisao tecnica: ' + JSON.stringify(c));
    assert.strictEqual(c.fecho_esperando, 1, JSON.stringify(c));
    assert.strictEqual(c.fecho_pronto, 1, 'pronto com o bloco que passa: ' + JSON.stringify(c));
    assert.strictEqual(c.fecho_falhou, undefined, JSON.stringify(c));
  });
});

// B4 (s369, R-superpowers): a decisao autonoma registrada no fecho conta; a sem o "custo se errado" e a falha medida.
test('B4: o fecho conta as decisoes autonomas, e as registradas sem o custo se errado', () => {
  comTmp((tmp) => {
    fs.mkdirSync(path.join(tmp, '.claude', 'sworn'), { recursive: true });
    rodar('marcar-trabalho.js', { session_id: 'b4', cwd: tmp, tool_name: 'Edit' }, tmp);
    rodar('portao-fecho.js', { session_id: 'b4', cwd: tmp, hook_event_name: 'Stop', last_assistant_message:
      'Feito o item.\nDecisao: usar matchAll - por que: diz a intencao - custo se errado: nenhum, e leitura\n' +
      'Decisao: lote de 100 - por que: linha de comando do Windows\n```\nDecisao: colada no log\n```' }, tmp);
    const c = JSON.parse(fs.readFileSync(path.join(tmp, '.claude', 'sworn', 'contadores.json'), 'utf8'));
    assert.strictEqual(c.decisao_autonoma, 2, 'as duas do texto corrido: ' + JSON.stringify(c));
    assert.strictEqual(c.decisao_sem_custo, 1, 'a sem o custo se errado: ' + JSON.stringify(c));
  });
});

test('fecho D33: descarrega antes de limpar - falha na descarga preserva a marca da sessao', (t) => {
  if (SOU_ROOT) return t.skip('o root grava em pasta sem permissao');
  comTmp((tmp) => {
    // Forca estado.descarregar a lancar excecao: a escrita do contadores.json (fora do try/catch interno) falha.
    quebrarDescarga(tmp);

    rodar('marcar-trabalho.js', { session_id: 's1', cwd: tmp, tool_name: 'Edit' }, tmp);
    rodar('portao-fecho.js', {
      session_id: 's1', cwd: tmp, hook_event_name: 'Stop',
      last_assistant_message: 'Pronto.'
    }, tmp);
    const r = rodar('portao-fecho.js', {
      session_id: 's1', cwd: tmp, hook_event_name: 'Stop',
      last_assistant_message: 'Pronto.'
    }, tmp, null, true);
    assert.strictEqual(r.status, 0, 'R6: falha na descarga tem de liberar com exit 0');

    const sessao = comEstado(tmp, (estado) => estado.ler('s1'));

    assert.strictEqual(sessao.bloqueouNesteTurno, true, 'a marca so sobrevive se descarregar rodou antes de limpar');
  });
});

test('F1 (s372): em processo, o gancho que falha e libera volta com status 1 e a causa no stderr', (t) => {
  if (SOU_ROOT) return t.skip('o root grava em pasta sem permissao');
  comTmp((tmp) => {
    // a mesma falha do D33: a descarga do fecho lanca
    quebrarDescarga(tmp);
    rodar('marcar-trabalho.js', { session_id: 's1', cwd: tmp, tool_name: 'Edit' }, tmp);
    const entrada = { session_id: 's1', cwd: tmp, hook_event_name: 'Stop', last_assistant_message: 'Pronto.' };
    rodar('portao-fecho.js', entrada, tmp);
    const r = rodar('portao-fecho.js', entrada, tmp);
    assert.strictEqual(r.status, 1, 'a falha em processo tinha de aparecer no status: ' + r.stderr);
    assert.match(r.stderr, /sworn: portao falhou e liberou por seguranca: /);
    assert.strictEqual(r.json, null, 'e libera, como o processo');
  });
});

// A9-16: o estado da sessao mora em SWORN_TMP. Apontado para um arquivo, nenhuma gravacao do estado da certo; o
// gancho que nao blinda a falha sairia com 1 e travaria o turno. Roda como processo de verdade, para ver o exit.
test('A9-16: com o SWORN_TMP num arquivo (estado que nao grava), marcar-trabalho, fecho, commit, abertura e abrir-turno saem com 0', () => {
  comTmp((tmp) => {
    const arquivo = path.join(tmp, 'nao-e-pasta');
    fs.writeFileSync(arquivo, 'um arquivo, nao uma pasta', 'utf8');
    // o marcar-trabalho grava o estado sem rede: a ENOTDIR chega ao io.blindar, que tem de liberar com 0
    const casos = [
      ['marcar-trabalho.js', { session_id: 'a9', cwd: tmp, tool_name: 'Edit', tool_input: { file_path: path.join(tmp, 'a.js') } }],
      ['portao-fecho.js', { session_id: 'a9', cwd: tmp, hook_event_name: 'Stop', last_assistant_message: 'Pronto.' }],
      ['portao-commit.js', { session_id: 'a9', cwd: tmp, hook_event_name: 'PreToolUse', tool_name: 'Bash',
        tool_input: { command: 'git commit -m teste' } }],
      ['abertura.js', { session_id: 'a9', cwd: tmp, hook_event_name: 'SessionStart', source: 'startup' }],
      ['abrir-turno.js', { session_id: 'a9', cwd: tmp, hook_event_name: 'UserPromptSubmit', prompt: 'corrija o a.js' }]
    ];
    const saidas = {};
    for (const [script, entrada] of casos) {
      const r = rodar(script, entrada, arquivo, null, true);
      assert.strictEqual(r.status, 0, script + ' com o estado que nao grava saiu com ' + r.status + ': ' + r.stderr);
      saidas[script] = r.stdout + r.stderr;
    }
    // controle: o estado nao gravou mesmo (senao o teste nao exercitaria nada)
    assert.match(saidas['abertura.js'], /o estado da sessao nao gravou/, 'o SWORN_TMP num arquivo devia impedir a gravacao');
  });
});

// Rodada de correcao 1 / achado 2: contadores.json com JSON valido mas nao-objeto (42) nao
// pode mais fazer descarregar() estourar - e se estourasse, io.blindar capturaria com exit 0
// silencioso e estado.limpar nunca rodaria, congelando bloqueouNesteTurno para sempre.

test('fecho D-A2: contadores.json = 42 nao trava a limpeza da sessao no turno seguinte', () => {
  comTmp((tmp) => {
    const pasta = path.join(tmp, '.claude', 'sworn');
    fs.mkdirSync(pasta, { recursive: true });
    fs.writeFileSync(path.join(pasta, 'contadores.json'), '42', 'utf8');

    rodar('marcar-trabalho.js', { session_id: 's1', cwd: tmp, tool_name: 'Edit' }, tmp);

    // Primeiro turno: sem evidencia, bloqueia e marca bloqueouNesteTurno.
    const primeiro = rodar('portao-fecho.js', {
      session_id: 's1', cwd: tmp, hook_event_name: 'Stop',
      last_assistant_message: 'Pronto.'
    }, tmp);
    assert.strictEqual(primeiro.json.decision, 'block');

    // Segundo turno: cai no ramo bloqueouNesteTurno -> encerrarTurno -> descarregar + limpar.
    const segundo = rodar('portao-fecho.js', {
      session_id: 's1', cwd: tmp, hook_event_name: 'Stop',
      last_assistant_message: 'Pronto.'
    }, tmp, null, true);
    assert.strictEqual(segundo.status, 0, 'R6: nunca pode estourar');

    const sessao = comEstado(tmp, (estado) => estado.ler('s1'));

    // T18/D123: o arquivo de sessao passa a sobreviver ao turno (turnosComTrabalho,
    // gitAbertura, contadoresSessao...). O que NAO pode sobreviver e a marca do
    // TURNO - senao o 42 invalido congelaria a trava 3 para sempre, que e o que
    // este teste existe para impedir.
    assert.strictEqual(sessao.bloqueouNesteTurno, undefined,
      'a marca do turno tem de ter sido zerada: ' + JSON.stringify(sessao));
    assert.strictEqual(sessao.trabalhoReal, undefined,
      'trabalhoReal e do turno e tem de ter sido zerado: ' + JSON.stringify(sessao));
    assert.strictEqual(sessao.contadores, undefined,
      'o balde do TURNO nao pode sobreviver a descarga (D123): ' + JSON.stringify(sessao));

    const corrompido = path.join(pasta, 'contadores.json.corrompido');
    assert.ok(fs.existsSync(corrompido), 'o 42 invalido foi preservado como .corrompido');
    const contadoresNovo = JSON.parse(fs.readFileSync(path.join(pasta, 'contadores.json'), 'utf8'));
    assert.strictEqual(contadoresNovo.fecho_sem_evidencia, 1, 'o contador do turno foi descarregado normalmente');
  });
});

// Ronda 1 do Passo 8b: o fecho regravava o estado com uma lista fixa de campos, e
// os avisos de "uma vez por sessao" do portao de escopo morriam a cada turno.
test('fecho: aviso de uma vez por sessao nao volta no turno seguinte', () => {
  comTmp((tmp) => {
    const escrita = (id, cwd) => rodar('portao-escopo.js', {
      session_id: id, cwd: cwd, tool_name: 'Write',
      tool_input: { file_path: path.join(cwd, 'notas', 'a.md'), content: 'x' }
    }, tmp);
    const fecharTurno = (id, cwd) => {
      rodar('marcar-trabalho.js', { session_id: id, cwd: cwd, tool_name: 'Write' }, tmp);
      const f = rodar('portao-fecho.js', {
        session_id: id, cwd: cwd, hook_event_name: 'Stop', last_assistant_message: 'Anotado.'
      }, tmp);
      assert.ok(!(f.json && f.json.decision === 'block'), 'o fecho tinha de encerrar o turno: ' + f.stdout);
      return f;
    };

    // sem projeto.json - e o fecho passa pelo ramo em que a saude NAO dispara
    const sem = fs.mkdtempSync(path.join(tmp, 'sem-'));
    const primeiro = escrita('av1', sem);
    assert.ok(primeiro.json && /projeto\.json/.test(primeiro.json.systemMessage), 'controle: ' + primeiro.stdout);
    assert.strictEqual(fecharTurno('av1', sem).json, null, 'controle: sem projeto a saude nao dispara');
    assert.strictEqual(escrita('av1', sem).json, null, 'o aviso de projeto sem projeto.json voltou');

    // projeto.json com campo de tipo errado, e limiar de 1 turno: o fecho passa pelo
    // OUTRO ramo, o da saude que dispara - os dois regravam o estado
    const torto = fs.mkdtempSync(path.join(tmp, 'torto-'));
    fs.mkdirSync(path.join(torto, '.claude', 'sworn'), { recursive: true });
    fs.writeFileSync(path.join(torto, '.claude', 'sworn', 'projeto.json'), JSON.stringify({
      versaoConfig: 1, marchaPadrao: 'padrao', marchas: { rapida: ['notas/**'] }, intocaveis: 'cofre/**',
      limiares: { turnosComTrabalho: 1 },
      modoContinuo: false // Plano 091 (#9): o modo continuo e o padrao e calaria o gatilho de turnos deste ramo
    }), 'utf8');
    const aviso = escrita('av2', torto);
    assert.ok(aviso.json && /tipo errado/.test(aviso.json.systemMessage), 'controle: ' + aviso.stdout);
    const disparou = fecharTurno('av2', torto);
    assert.ok(disparou.json && /hora do handoff/.test(disparou.json.systemMessage),
      'controle: a saude tinha de disparar: ' + disparou.stdout);
    assert.strictEqual(escrita('av2', torto).json, null, 'o aviso de campo de tipo errado voltou');
  });
});

// ------------------------------- ronda 2 do Passo 8b: todo campo da sessao

const sessaoDe = (tmp, id) => JSON.parse(fs.readFileSync(path.join(tmp, 'sworn', id + '.json'), 'utf8'));

// O registro do gatilho 3 tem outro nome e outra forma - um objeto, nao `avisou* = true`
// -, e morria no fecho do turno sem teste nenhum perceber.
test('fecho: o registro do gatilho 3 sobrevive ao fecho do turno', () => {
  comTmp((tmp) => {
    const dir = fs.mkdtempSync(path.join(tmp, 'g3-'));
    rodar('portao-apelido.js', { session_id: 'g3', cwd: dir, tool_name: 'Task' }, tmp);
    const antes = sessaoDe(tmp, 'g3').gatilho3;
    assert.ok(antes && antes.verificavel === false, 'controle: o gatilho 3 tinha de registrar: ' + JSON.stringify(antes));
    rodar('marcar-trabalho.js', { session_id: 'g3', cwd: dir, tool_name: 'Write' }, tmp);
    const f = rodar('portao-fecho.js', {
      session_id: 'g3', cwd: dir, hook_event_name: 'Stop', last_assistant_message: 'Anotado.'
    }, tmp);
    assert.ok(!(f.json && f.json.decision === 'block'), 'controle: o fecho tinha de encerrar o turno: ' + f.stdout);
    const depois = sessaoDe(tmp, 'g3');
    assert.strictEqual(depois.trabalhoReal, undefined, 'controle: o fecho tinha de zerar o turno');
    assert.deepStrictEqual(depois.gatilho3, antes, 'o registro de sessao do gatilho 3 morreu no fecho');
  });
});

/**
 * O que um script grava no estado da sessao. <v> e o parametro de
 * `alterar(..., function (<v>)` ou o que recebeu `estado.ler(...)`, e o leitor le
 * `<v>.<campo>` com qualquer nome e qualquer atribuicao (`=`, `+=`, `||=`, `++`...).
 * A gravacao que ele nao saberia ler, ele reprova, dizendo como gravar (ronda 3 do
 * Passo 8b): `Object.assign(<v>, ...)`, `<v>[...] = ...`, o `alterar` cuja funcao
 * devolve outra coisa que nao o proprio <v> - o `alterar` grava o que ela devolve -
 * e o `estado.gravar` fora do fecho, cujos campos o teste mede rodando o fecho.
 */
function lerGravacoes(arquivo, texto) {
  const campos = new Set();
  const proibidas = [];
  const comoGravar = ' - grave campo a campo pelo estado.alterar: <v>.<campo> = ...';
  const atribui = '(?:\\+\\+|--|(?:[-+*/%&|^]|\\*\\*|<<|>>>?|&&|\\|\\||\\?\\?)?=(?!=))';
  const nomes = new Set();
  let m;
  const doAlterar = /alterar\([^,()]+,\s*function\s*\(\s*(\w+)\s*\)/g;
  while ((m = doAlterar.exec(texto)) !== null) {
    nomes.add(m[1]);
    const abre = texto.indexOf('{', doAlterar.lastIndex);
    let fundo = 0;
    let fim = texto.length;
    for (let i = abre; i < texto.length; i++) {
      if (texto[i] === '{') fundo++;
      else if (texto[i] === '}' && --fundo === 0) { fim = i; break; }
    }
    const devolve = /\breturn\b\s*([^;\n]*)/g;
    let r;
    while ((r = devolve.exec(texto.slice(abre, fim))) !== null) {
      if (r[1].trim() !== m[1]) proibidas.push(arquivo + ': o alterar devolve `' + r[1].trim() + '`' + comoGravar);
    }
  }
  const doLer = /\b(\w+)\s*=\s*estado\.ler\(/g;
  while ((m = doLer.exec(texto)) !== null) nomes.add(m[1]);
  for (const v of nomes) {
    const re = new RegExp('\\b' + v + '\\.([A-Za-z_]\\w*)\\s*' + atribui, 'g');
    while ((m = re.exec(texto)) !== null) campos.add(m[1]);
    const antes = new RegExp('(?:\\+\\+|--)\\s*\\b' + v + '\\.([A-Za-z_]\\w*)', 'g');
    while ((m = antes.exec(texto)) !== null) campos.add(m[1]);
    const junta = new RegExp('Object\\.assign\\(\\s*' + v + '\\s*[,)]', 'g');
    while ((m = junta.exec(texto)) !== null) proibidas.push(arquivo + ': `' + m[0] + '`' + comoGravar);
    const calculada = new RegExp('(?<![\\w$.])' + v + '\\s*\\[[^\\]]*\\]\\s*' + atribui, 'g');
    while ((m = calculada.exec(texto)) !== null) proibidas.push(arquivo + ': `' + m[0] + '`' + comoGravar);
  }
  if (path.basename(arquivo) !== 'portao-fecho.js') {
    const grava = /\bestado\.gravar\(/g;
    while ((m = grava.exec(texto)) !== null) proibidas.push(arquivo + ': `estado.gravar(` fora do fecho' + comoGravar);
  }
  return { campos, proibidas };
}

function camposGravados() {
  const campos = new Set();
  const proibidas = [];
  const visitar = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { visitar(p); continue; }
      if (!e.name.endsWith('.js')) continue;
      const r = lerGravacoes(path.relative(RAIZ, p).split(path.sep).join('/'), fs.readFileSync(p, 'utf8'));
      r.campos.forEach((c) => campos.add(c));
      proibidas.push(...r.proibidas);
    }
  };
  visitar(path.join(RAIZ, 'scripts'));
  return { campos, proibidas };
}

// Rondas 1 e 2 do Passo 8b: o fecho regrava o estado so com os campos da sessao, e o
// que ficava fora morria calado - os avisos na ronda 1, o registro do gatilho 3 na 2.
// O teste de antes so enxergava `avisou* = true`. Este le todo campo gravado, exige
// que cada um tenha tempo de vida declarado, e roda o fecho com todos, nos dois ramos.
// Ronda 3: dizia ler todo campo "com qualquer forma" e nao via Object.assign nem chave
// calculada. Agora a forma que ele nao sabe ler reprova, e diz como gravar.
test('fecho: todo campo que um script grava no estado tem tempo de vida declarado, e o fecho o cumpre', () => {
  const estado = require('../scripts/lib/estado.js');
  // cada forma que o leitor nao sabe ler, num script de mentira, reprova sozinha
  const script = (meio, fim) => 'estado.alterar(e.session_id, function (s) {\n  s.marca = true;\n' +
    meio + '\n  ' + (fim || 'return s;') + '\n});\n';
  for (const [nome, texto, forma] of [
    ['junta.js', script('  Object.assign(s, { novo: 1 });'), 'Object.assign(s,'],
    ['calculada.js', script('  s[chave] = 1;'), 's[chave] ='],
    ['somada.js', script('  s[chave] += 1;'), 's[chave] +='],
    ['devolve.js', script('', 'return Object.assign({}, s, { novo: 1 });'), 'devolve `Object.assign({}, s,'],
    ['grava.js', script('') + 'estado.gravar(e.session_id, { novo: 1 });\n', 'estado.gravar('],
  ]) {
    const r = lerGravacoes(nome, texto);
    assert.strictEqual(r.proibidas.length, 1, nome + ': a forma ' + forma + ' tinha de reprovar uma vez: ' +
      JSON.stringify(r.proibidas));
    assert.ok(r.proibidas[0].indexOf(nome + ': ') === 0 && r.proibidas[0].indexOf(forma) !== -1,
      nome + ': a reprovacao nao diz onde nem o que: ' + r.proibidas[0]);
    assert.ok(/pelo estado\.alterar: <v>\.<campo> = \.\.\.$/.test(r.proibidas[0]),
      nome + ': a reprovacao nao diz como gravar: ' + r.proibidas[0]);
    assert.ok(r.campos.has('marca'), 'controle: ' + nome + ' tinha de ler s.marca');
  }
  // controles: as formas que os scripts usam hoje e uma propriedade com o nome de <v>
  // (`e.s[0]`) nao reprovam, e toda atribuicao a um campo e lida
  const hoje = lerGravacoes('portao-fecho.js', script([
    '  const acumulados = Object.assign({}, s.contadoresSessao || {});',
    '  acumulados[chave] = (acumulados[chave] || 0) + 1;',
    '  s.contadores[chave] = (s.contadores[chave] || 0) + 1;', '  e.s[0] = 1;',
    '  const vs = avaliar(Object.assign({}, s, { contadores: acumulados }));',
    '  s.somado += 1;', '  s.ou ||= true;', '  s.depois++;', '  --s.antes;'
  ].join('\n')) + 'estado.gravar(e.session_id, s);\n');
  assert.deepStrictEqual(hoje.proibidas, [], 'controle: forma que o leitor le reprovou');
  assert.deepStrictEqual(Array.from(hoje.campos).sort(), ['antes', 'depois', 'marca', 'ou', 'somado'],
    'o leitor nao le toda atribuicao a um campo');

  const { campos: gravados, proibidas } = camposGravados();
  assert.deepStrictEqual(proibidas, [], 'gravacao no estado que o leitor nao sabe ler');
  for (const c of ['gatilho3', 'avisouApelido', 'trabalhoReal', 'gitAbertura']) {
    assert.ok(gravados.has(c), 'controle: o leitor nao achou ' + c + ': ' + Array.from(gravados).join(', '));
  }
  const daSessao = estado.CAMPOS_DA_SESSAO;
  const doTurno = estado.CAMPOS_DO_TURNO;
  assert.deepStrictEqual(daSessao.filter((c) => doTurno.indexOf(c) !== -1), [], 'campo nas duas listas');
  assert.deepStrictEqual(daSessao.concat(doTurno).filter((c) => !gravados.has(c)), [],
    'lista com campo que nenhum script grava');

  comTmp((tmp) => {
    // o que o proprio fecho recalcula: o que sobra de um fecho com o estado minimo
    const vazio = fs.mkdtempSync(path.join(tmp, 'minimo-'));
    const fechar = () => {
      const m = rodar('marcar-trabalho.js', { session_id: 'min', cwd: vazio, tool_name: 'Write' }, tmp);
      assert.strictEqual(m.status, 0, m.stdout + m.stderr);
      const f = rodar('portao-fecho.js', { session_id: 'min', cwd: vazio, hook_event_name: 'Stop',
        last_assistant_message: 'Anotado.' }, tmp);
      assert.strictEqual(f.status, 0, f.stdout + f.stderr);
    };
    fechar();
    // A5-02: fora de repositorio a abertura nao fotografou, e o fecho deixa sem foto (o `[]` seria arvore limpa); a
    // foto segue sendo do fecho, que a regrava quando ela existe (portao-fecho.js)
    assert.strictEqual(sessaoDe(tmp, 'min').gitAbertura, undefined, 'o fecho nao inventa a foto que falhou');
    // a foto que existe o fecho carrega: semeada como a abertura a grava, ela passa pelo fecho
    const arquivoDaSessao = path.join(tmp, 'sworn', 'min.json');
    fs.writeFileSync(arquivoDaSessao, JSON.stringify(Object.assign(sessaoDe(tmp, 'min'), { gitAbertura: ['x.txt'] })),
      'utf8');
    fechar();
    assert.deepStrictEqual(sessaoDe(tmp, 'min').gitAbertura, ['x.txt'], 'o fecho carrega a foto que existe');
    const doFecho = Object.keys(sessaoDe(tmp, 'min'));
    const semVida = Array.from(gravados).filter((c) =>
      daSessao.indexOf(c) === -1 && doTurno.indexOf(c) === -1 && doFecho.indexOf(c) === -1);
    assert.deepStrictEqual(semVida, [], 'campo gravado sem tempo de vida: ponha em estado.CAMPOS_DA_SESSAO ' +
      '(o fecho carrega) ou em estado.CAMPOS_DO_TURNO (morre no fecho)');

    // o estado com todo campo gravado, nos dois ramos do fecho. `abertoEm: null` e o
    // que a abertura grava sem origem: valor falso da sessao tambem tem de ser carregado
    // D786 passo 3: a abertura grava os avisos de saude (false) no compact; com um objeto no lugar, o ramo da
    // saude calava.
    const tipado = { trabalhoReal: true, bloqueouNesteTurno: true, contadores: {}, turnosComTrabalho: 1,
      gitAbertura: [], arquivosTocados: [], abertoEm: null, avisouSaude: false, avisouAlarme: false };
    const cheio = {};
    for (const c of gravados) cheio[c] = Object.prototype.hasOwnProperty.call(tipado, c) ? tipado[c] : { campo: c };
    const sem = fs.mkdtempSync(path.join(tmp, 'sem-'));
    const dispara = fs.mkdtempSync(path.join(tmp, 'dispara-'));
    fs.mkdirSync(path.join(dispara, '.claude', 'sworn'), { recursive: true });
    fs.writeFileSync(path.join(dispara, '.claude', 'sworn', 'projeto.json'),
      // Plano 091 (#9): modoContinuo false - sem ele (padrao ligado) o gatilho de turnos cala e o ramo da saude nao roda
      JSON.stringify({ versaoConfig: 1, marchaPadrao: 'padrao', limiares: { turnosComTrabalho: 1 }, modoContinuo: false }), 'utf8');
    for (const [id, cwd, saude] of [['cheio-sem', sem, false], ['cheio-dispara', dispara, true]]) {
      fs.writeFileSync(path.join(tmp, 'sworn', id + '.json'), JSON.stringify(cheio), 'utf8');
      const f = rodar('portao-fecho.js', { session_id: id, cwd: cwd, hook_event_name: 'Stop',
        last_assistant_message: 'Anotado.' }, tmp);
      assert.strictEqual(Boolean(f.json && /hora do handoff/.test(f.json.systemMessage)), saude,
        'controle: o ramo da saude errado em ' + id + ': ' + f.stdout);
      const depois = sessaoDe(tmp, id);
      for (const c of daSessao) {
        // D1024: a ordem do handoff que este fecho deu entra nas pendentes
        assert.deepStrictEqual(depois[c], saude && c === 'ordensPendentes' ? ['handoff'] : cheio[c], id + ': ' + c + ' e da sessao e morreu no fecho');
      }
      for (const c of doTurno) {
        // #33: a ordem de saude que este fecho deu abre a continuacao com a marca nova (true), nunca com a velha
        const novo = !saude ? undefined : { handoffDoGatilho: true, contadores: { ordem_handoff_dada: 1 } }[c];
        assert.deepStrictEqual(depois[c], novo, id + ': ' + c + ' e do turno e sobreviveu ao fecho');
      }
    }
  });
});

// ------------------------------- T10-1 (D357): o aviso de saude chega ao MODELO, nao so a tela

// Projeto com limiar de 1 turno: o primeiro turno com trabalho ja dispara a saude.
// Plano 091 (#9): modoContinuo false de proposito - o padrao agora e ligado (cala turnos e sobe o aviso de tamanho a 250000).
function projetoQueDispara(tmp, nome, limiares) {
  const dir = fs.mkdtempSync(path.join(tmp, nome + '-'));
  fs.mkdirSync(path.join(dir, '.claude', 'sworn'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'projeto.json'),
    JSON.stringify({ versaoConfig: 1, marchaPadrao: 'padrao', modoContinuo: false,
      limiares: limiares || { turnosComTrabalho: 1 } }), 'utf8');
  return dir;
}

function turnoComTrabalho(tmp, id, cwd, extra) {
  rodar('marcar-trabalho.js', { session_id: id, cwd: cwd, tool_name: 'Write' }, tmp);
  return rodar('portao-fecho.js', Object.assign({
    session_id: id, cwd: cwd, hook_event_name: 'Stop', last_assistant_message: 'Anotado.'
  }, extra || {}), tmp);
}

test('T10-1: a saude que dispara manda ao modelo o que fazer, e ao usuario o aviso (additionalContext do Stop)', () => {
  comTmp((tmp) => {
    const dir = projetoQueDispara(tmp, 't101');
    const r = turnoComTrabalho(tmp, 't101', dir);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.ok(r.json && /hora do handoff/.test(r.json.systemMessage), 'controle: o aviso do usuario segue: ' + r.stdout);
    const h = r.json.hookSpecificOutput;
    assert.ok(h, 'faltou hookSpecificOutput: ' + r.stdout);
    assert.strictEqual(h.hookEventName, 'Stop');
    const t = h.additionalContext;
    assert.strictEqual(typeof t, 'string');
    assert.ok(/turnos com trabalho real \(.+\) nesta sessao \(limiar 1\)/.test(t),
      'tem de citar o gatilho que disparou: ' + t);
    assert.ok(t.indexOf('/sworn:handoff') !== -1, 'tem de mandar rodar o handoff: ' + t);
    assert.ok(/segue nesta conversa/.test(t), 'tem de mandar dizer que o trabalho segue (D786): ' + t);
    assert.ok(/bloco de codigo/.test(t), 'tem de mandar colar o prompt em bloco de codigo: ' + t);
    assert.ok(/sigo/.test(t), 'tem de proibir o "sigo?": ' + t);
    assert.ok(/^[\x20-\x7E\n]+$/.test(t), 'additionalContext tem de ser ASCII: ' + JSON.stringify(t));
  });
});

test('T10-1: a continuacao sai uma vez por sessao', () => {
  comTmp((tmp) => {
    const dir = projetoQueDispara(tmp, 't101b');
    const primeiro = turnoComTrabalho(tmp, 't101b', dir);
    assert.ok(primeiro.json && primeiro.json.hookSpecificOutput, 'controle: o primeiro turno tinha de avisar: ' + primeiro.stdout);
    const segundo = turnoComTrabalho(tmp, 't101b', dir);
    assert.strictEqual(segundo.json, null, 'o segundo turno repetiu o aviso: ' + segundo.stdout);
  });
});

test('T10-1: com stop_hook_active nao continua e nao marca avisouSaude - o aviso fica para o proximo Stop', () => {
  comTmp((tmp) => {
    const dir = projetoQueDispara(tmp, 't101c');
    const laco = turnoComTrabalho(tmp, 't101c', dir, { stop_hook_active: true });
    assert.strictEqual(laco.status, 0, laco.stderr);
    assert.strictEqual(laco.json, null, 'em laco nao pode emitir nada (nem continuacao, nem aviso): ' + laco.stdout);
    assert.ok(!sessaoDe(tmp, 't101c').avisouSaude, 'em laco o avisouSaude nao pode ser marcado');
    // o proximo Stop, fora do laco, entrega o aviso que ficou pendente
    const depois = turnoComTrabalho(tmp, 't101c', dir);
    assert.ok(depois.json && depois.json.hookSpecificOutput && /handoff/.test(depois.json.hookSpecificOutput.additionalContext),
      'o aviso pendente nao chegou no Stop seguinte: ' + depois.stdout);
    assert.strictEqual(sessaoDe(tmp, 't101c').avisouSaude, true);
  });
});

// Plano 0.9.1 Tarefa 3: o compact reinjeta os arquivos tocados e a conta dos portoes; o turno que avisa a saude
// (o ramo `avisa` do encerrarTurno) nao pode apaga-los, e e justamente perto do aviso que a conversa compacta.
test('0.9.1: o fecho que avisa a saude nao apaga os arquivos tocados nem a conta dos portoes da sessao', () => {
  comTmp((tmp) => {
    const dir = projetoQueDispara(tmp, 'p55');
    const arquivo = path.join(dir, 'a.js');
    rodar('marcar-trabalho.js', { session_id: 'p55', cwd: dir, tool_name: 'Write', tool_input: { file_path: arquivo } }, tmp);
    const caminho = path.join(tmp, 'sworn', 'p55.json');
    const s = JSON.parse(fs.readFileSync(caminho, 'utf8'));
    s.contadores = { escopo: 2 };
    fs.writeFileSync(caminho, JSON.stringify(s), 'utf8');
    const r = rodar('portao-fecho.js', { session_id: 'p55', cwd: dir, hook_event_name: 'Stop', last_assistant_message: 'Anotado.' }, tmp);
    assert.ok(r.json && r.json.hookSpecificOutput, 'controle: este fecho tinha de avisar a saude: ' + r.stdout);
    const depois = sessaoDe(tmp, 'p55');
    assert.deepStrictEqual(depois.arquivosTocados, [arquivo]);
    assert.deepStrictEqual(depois.contadoresSessao, { escopo: 2 });
  });
});

// A5-09 e L2-s103-06 (marcar-trabalho.js): o mesmo arquivo por outro caminho entrava duas vezes nos tocados, e o
// notebook do NotebookEdit (notebook_path) nao entrava.
test('A5-09/L2-s103-06: o mesmo arquivo por outro caminho entra uma vez; o notebook do NotebookEdit entra', () => {
  comTmp((tmp) => {
    const dir = projetoQueDispara(tmp, 'p56');
    const arquivo = path.join(dir, 'a.js');
    const marcar = function (nome, ti, sessao) {
      const r = rodar('marcar-trabalho.js', { session_id: sessao || 'p56', cwd: dir, tool_name: nome, tool_input: ti }, tmp);
      // O gancho que falhou nao grava nada: sem este assert, a falha passaria por "ja estava na lista".
      assert.strictEqual(r.status, 0, 'o gancho falhou: ' + r.stderr);
    };
    // O absoluto primeiro; o relativo depois se resolve pelo cwd do projeto, nao pelo do processo do gancho (que aqui
    // e a pasta do repositorio).
    marcar('Write', { file_path: arquivo });
    marcar('Edit', { file_path: 'a.js' });
    // Montado a mao: o path.join tiraria o '.' antes de o gancho ver.
    marcar('Edit', { file_path: dir + path.sep + '.' + path.sep + 'a.js' });
    if (process.platform === 'win32') marcar('Edit', { file_path: arquivo.toUpperCase() });
    assert.deepStrictEqual(sessaoDe(tmp, 'p56').arquivosTocados, [arquivo], 'o mesmo arquivo entrou mais de uma vez');
    const nb = path.join(dir, 'b.ipynb');
    marcar('NotebookEdit', { notebook_path: nb, new_source: 'x' });
    marcar('Edit', { file_path: path.join(dir, 'c.js') });
    assert.deepStrictEqual(sessaoDe(tmp, 'p56').arquivosTocados, [arquivo, nb, path.join(dir, 'c.js')]);
    // O item relativo guardado so casa pelo texto igual: o cwd em que ele entrou pode nao ser o desta chamada.
    marcar('Write', { file_path: 'd.js' }, 'p57');
    marcar('Edit', { file_path: path.join(dir, 'd.js') }, 'p57');
    assert.deepStrictEqual(sessaoDe(tmp, 'p57').arquivosTocados, ['d.js', path.join(dir, 'd.js')]);
    // Caminho que nao e texto nao derruba a gravacao da chamada (o status 0 vem do assert do marcar).
    marcar('Edit', { file_path: 123 }, 'p58');
    assert.strictEqual(sessaoDe(tmp, 'p58').trabalhoReal, true, 'a chamada com caminho numerico nao gravou');
  });
});

// ------------------------------- D412/D415: handoff gravado no turno sem o prompt no chat

const HANDOFF = path.join('.claude', 'sworn', 'handoff', '2026-10-10-frente-x.md');
const PROMPT = 'Handoff gravado. Prompt da proxima sessao:\n```text\nRetomando a frente x\nPASSO 1\n```';

function projetoCom(tmp, nome, conteudo) {
  const dir = fs.mkdtempSync(path.join(tmp, nome + '-'));
  fs.mkdirSync(path.join(dir, '.claude', 'sworn'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'projeto.json'),
    JSON.stringify(Object.assign({ versaoConfig: 1, marchaPadrao: 'padrao' }, conteudo || {})), 'utf8');
  return dir;
}

function gravar(tmp, id, cwd, ferramenta, arquivo) {
  return rodar('marcar-trabalho.js', { session_id: id, cwd: cwd, tool_name: ferramenta,
    tool_input: { file_path: path.join(cwd, arquivo) } }, tmp);
}

function fecho(tmp, id, cwd, mensagem, extra) {
  return rodar('portao-fecho.js', Object.assign({ session_id: id, cwd: cwd, hook_event_name: 'Stop',
    last_assistant_message: mensagem }, extra || {}), tmp);
}

test('D412: handoff gravado (Write ou Edit) e resposta final sem bloco de codigo -> barra, e conta o balde', () => {
  comTmp((tmp) => {
    for (const ferramenta of ['Write', 'Edit']) {
      const id = 'h-' + ferramenta;
      const dir = projetoCom(tmp, id);
      gravar(tmp, id, dir, ferramenta, HANDOFF);
      const r = fecho(tmp, id, dir, 'Handoff gravado no arquivo.');
      assert.strictEqual(r.status, 0, r.stderr);
      assert.ok(r.json && r.json.decision === 'block', ferramenta + ': tinha de barrar: ' + r.stdout);
      assert.ok(/handoff/.test(r.json.reason) && /bloco/.test(r.json.reason), r.json.reason);
      assert.ok(r.json.reason.indexOf('trava 3') === -1, 'sem alegacao, o motivo da evidencia nao entra: ' + r.json.reason);
      assert.strictEqual(sessaoDe(tmp, id).contadores.handoff_sem_prompt, 1);
      // uma vez por turno: a segunda passada (o modelo respondeu de novo) libera
      assert.strictEqual(fecho(tmp, id, dir, 'Handoff gravado no arquivo.').json, null);
    }
  });
});

// s369 (A6b, dono: "corrija isso de uma vez por todas, terceira vez"): a linha declarada que so pede chat novo (abrir o
// chat novo, colar o prompt, e o para-que-serve que fecha a linha) nao libera: a conversa segue e a compactacao rele o
// handoff. Qualquer outra coisa na linha, ou nas linhas nao vazias logo abaixo, libera, como toda linha declarada.
test('A6b: "Preciso do dono:" que so pede chat novo barra; com qualquer outro pedido, libera', () => {
  comTmp((tmp) => {
    const barrou = (r) => !!(r.json && r.json.decision === 'block');
    const CHAT = /pedir chat novo nao e motivo de parada/;
    const SO_CHAT = [
      ['a6chat1', 'Handoff gravado.\nPreciso do dono: abrir o chat novo e colar o prompt acima para comecar a A5e.'],
      ['a6chat2', 'Feito.\nNeed the owner: open a new chat and paste the prompt.'],
      ['a6chat3', 'Feito.\nPreciso do dono: iniciar uma nova conversa com o prompt do handoff.'],
      ['a6chat7', 'Feito.\nPreciso do dono: abrir um Chat Novo e colar o prompt.'], // caixa
      ['a6chat8', 'Feito.\nPreciso do dono: iniciar uma nova sessão.'], // acento
      ['a6chat9', 'Feito.\nPreciso do dono: colar o prompt no chat.'], // so colar o prompt
      ['a6chat12', 'Feito.\nPreciso do dono: abrir chat novo e colar o prompt para continuar.'], // para-que-serve no fim
      ['a6chat17', 'Feito.\nPreciso do dono: abrir o chat novo e colar o prompt lá.'], // o lugar do prompt
      ['a6chat18', 'Feito.\nNeed the owner: start a new session with the prompt of the handoff.']];
    for (const [id, m] of SO_CHAT) {
      const d = projetoCom(tmp, id);
      gravar(tmp, id, d, 'Write', 'a.js');
      const r = fecho(tmp, id, d, m);
      assert.ok(barrou(r) && CHAT.test(r.json.reason), 'so chat, barra - ' + id + ': ' + r.stdout);
      assert.ok(/^[\x20-\x7E\n]+$/.test(r.json.reason), 'ASCII: ' + r.json.reason);
    }
    const COM_OUTRO_PEDIDO = [
      ['a6chat4', 'Instalada.\nPreciso do dono: abrir um chat novo para carregar a versao nova do sworn.'],
      ['a6chat5', 'Feito.\nPreciso do dono: credencial - a chave do servidor (o chat novo pode esperar).'],
      ['a6chat6', 'Feito.\nPreciso do dono: aprovar o PR e abrir chat novo.'],
      ['a6chat10', 'Feito.\nPreciso do dono: aprovar o PR depois abrir chat novo.'], // sem separador
      ['a6chat11', 'Feito.\nPreciso do dono: abrir chat novo para publicar a 0.23.0.'],
      ['a6chat13', 'Feito.\nPreciso do dono: abrir o chat novo e autorizar o merge.'], // pedido fora de lista
      ['a6chat14', 'Feito.\nPreciso do dono: coletar os logs do chat novo.'], // palavra parecida com o verbo
      ['a6chat15', 'Feito.\nPreciso do dono: abrir chat novo e colar o prompt\n- aprovar o PR'], // item abaixo
      ['a6chat16', 'Feito.\nPreciso do dono:'], // vazia: libera, como toda linha declarada
      ['a6chat19', 'Feito.\nPreciso do dono: abrir o chat novo para continuar a migração depois que você aprovar o merge'],
      ['a6chat20', 'Feito.\nPreciso do dono: abrir o chat novo para continuar e autorizar o merge'],
      ['a6chat21', 'Feito.\n**Espero:** pra seguir'], // so o para-que-serve, sem pedir chat
      ['a6chat22', 'Feito.\nPreciso do dono: abrir o chat novo para continuar após você aprovar'],
      ['a6chat23', 'Feito.\nPreciso do dono: abrir o chat novo e colar o prompt.\n1. aprovar o merge da PR'], // numerada
      ['a6chat24', 'Feito.\nPreciso do dono: abrir o chat novo para continuar a migração depois'], // nao fecha a linha
      ['a6chat25', 'Feito.\nPreciso do dono: abrir o chat novo para continuar\nAprovação.']]; // nao atravessa a quebra
    for (const [id, m] of COM_OUTRO_PEDIDO) {
      const d = projetoCom(tmp, id);
      gravar(tmp, id, d, 'Write', 'a.js');
      const r = fecho(tmp, id, d, m);
      assert.ok(!barrou(r), 'com outro pedido, libera - ' + id + ': ' + r.stdout);
    }
  });
});

// s369 (A6, P1 do dono: "entenda pq nao continuou, isso nao pode acontecer"; vale em todo projeto e harness): o turno
// com trabalho que para com trabalho por fazer, sem precisar do dono, barra (teto 3 por turno); so a linha
// declarada libera.
test('A6: parar com caixa aberta ou anunciando o proximo passo barra; "Preciso do dono:" ou "Espero:" libera', () => {
  comTmp((tmp) => {
    const PARADA = /o turno parou com trabalho por fazer/;
    const barrou = (r) => !!(r.json && r.json.decision === 'block' && PARADA.test(r.json.reason));
    const comPlano = (id, extra) => {
      const dir = projetoCom(tmp, id, extra);
      fs.writeFileSync(path.join(dir, 'plano.md'),
        '# Plano\n- [x] passo 1\n- [ ] **passo 2**: rodar a suite\n', 'utf8');
      fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'escopo.md'),
        '# Escopo\n**Objetivo:** testar o A6. Plano: `plano.md`\n## Dentro\n- src/**\n', 'utf8');
      return dir;
    };
    // 1. caixa aberta: barra 3 vezes no turno (o laco de stop_hook_active tambem), cita a caixa, e na 4a passa
    const d1 = comPlano('a6a');
    gravar(tmp, 'a6a', d1, 'Write', path.join('src', 'a.js'));
    const r1 = fecho(tmp, 'a6a', d1, 'Anotado.');
    assert.ok(barrou(r1), 'caixa aberta: ' + r1.stdout);
    assert.ok(/passo 2: rodar a suite/.test(r1.json.reason) && /Preciso do dono:/.test(r1.json.reason), r1.json.reason);
    assert.ok(/^[\x20-\x7E\n]+$/.test(r1.json.reason), 'ASCII: ' + r1.json.reason);
    assert.strictEqual(sessaoDe(tmp, 'a6a').contadores.parada_sem_dono, 1);
    assert.ok(barrou(fecho(tmp, 'a6a', d1, 'Anotado.', { stop_hook_active: true })), '2a no mesmo turno');
    assert.ok(barrou(fecho(tmp, 'a6a', d1, 'Anotado.', { stop_hook_active: true })), '3a no mesmo turno');
    assert.ok(!barrou(fecho(tmp, 'a6a', d1, 'Anotado.', { stop_hook_active: true })), 'teto de 3');
    // 2. a linha declarada libera; a palavra solta no meio do texto, nao
    const d2 = comPlano('a6b');
    gravar(tmp, 'a6b', d2, 'Write', path.join('src', 'a.js'));
    assert.ok(!barrou(fecho(tmp, 'a6b', d2, 'Anotado.\nPreciso do dono: credencial - a chave do servidor')), 'Preciso');
    const d3 = comPlano('a6c');
    gravar(tmp, 'a6c', d3, 'Write', path.join('src', 'a.js'));
    assert.ok(!barrou(fecho(tmp, 'a6c', d3, 'Anotado.\n**Espero:** a leva roda em segundo plano')), 'Espero');
    // #38: a linha so dentro de um bloco (um log colado) nao libera; com ela tambem fora, libera
    for (const [id, bloco] of [['a6c2', '```\nEspero: o lock\n```'], ['a6c3', '~~~ saida do log\nEspero: o lock\n~~~'],
      ['a6c4', '```text title=log\nPreciso do dono: x\n```']]) {
      const d = comPlano(id);
      gravar(tmp, id, d, 'Write', path.join('src', 'a.js'));
      assert.ok(barrou(fecho(tmp, id, d, 'O log:\n' + bloco)), bloco);
      assert.ok(!barrou(fecho(tmp, id, d, 'O log:\n' + bloco + '\nEspero: a leva')), bloco + ' e a linha fora');
    }
    const d4 = comPlano('a6d');
    gravar(tmp, 'a6d', d4, 'Write', path.join('src', 'a.js'));
    assert.ok(barrou(fecho(tmp, 'a6d', d4, 'Anotado. Publicar e credencial sao do dono.')), 'palavra solta nao libera');
    // 3. sem plano: anunciar o proximo passo barra; sem anuncio passa
    const d5 = projetoCom(tmp, 'a6e');
    gravar(tmp, 'a6e', d5, 'Write', 'a.js');
    const r5 = fecho(tmp, 'a6e', d5, 'Anotado. O proximo passo e rodar a suite.');
    assert.ok(barrou(r5) && /anuncia o proximo passo/.test(r5.json.reason), 'anuncio: ' + r5.stdout);
    const d6 = projetoCom(tmp, 'a6f');
    gravar(tmp, 'a6f', d6, 'Write', 'a.js');
    assert.ok(!barrou(fecho(tmp, 'a6f', d6, 'Anotado.')), 'sem plano e sem anuncio passa');
    const d6b = projetoCom(tmp, 'a6f2');
    gravar(tmp, 'a6f2', d6b, 'Write', 'a.js');
    assert.ok(barrou(fecho(tmp, 'a6f2', d6b, 'Noted. Next step: run the tests.')), 'anuncio em ingles');
    // revisao (borda P1): o passo do dono, o bloco de codigo e a citacao nao sao anuncio de fazer
    for (const [id, m] of [['a6k', 'Anotado. O proximo passo e do dono: aprovar o PR.'],
      ['a6l', 'Anotado.\n```\nproximo passo: rodar a suite\n```'], ['a6m', 'Anotado.\n> o proximo passo e rodar a suite'],
      ['a6n', 'Anotado. O proximo passo e seu.'],
      // revisao r2 (borda P1): o ":" nao corta a frase do dono; a negacao; cerca indentada ou sem fim; codigo em linha
      ['a6p', 'Anotado. Proximo passo: você aprova o PR.'], ['a6q', 'Next step: you review the diff.'],
      ['a6r', 'Anotado. N\u00e3o h\u00e1 pr\u00f3ximo passo nenhum.'], ['a6s', 'Noted. No next step needed.'],
      ['a6t', 'Anotado.\n  ```\n  next step: run the suite\n  ```\nFim.'], ['a6u', 'Anotado.\n```\nproximo passo: x'],
      ['a6v', 'O texto diz `proximo passo` e so.'], ['a6w', 'Anotado. O próximo passo é de você.']]) {
      const d = projetoCom(tmp, id);
      gravar(tmp, id, d, 'Write', 'a.js');
      assert.ok(!barrou(fecho(tmp, id, d, m)), 'nao e anuncio de fazer: ' + JSON.stringify(m));
    }
    // ... e o anuncio real que escapava: o plural, o "sua" que so modifica o objeto, o "no" do portugues
    for (const [id, m] of [['a6x', 'Noted. The next steps are: I will run the suite.'],
      ['a6y', 'Em seguida, vou ajustar a sua funcao de parse.'], ['a6z', 'Anotado. No próximo passo, rodo a suite.'],
      ['a6za', 'Anotado. Como o owner do modulo pediu, o proximo passo e rodar a suite.']]) {
      const d = projetoCom(tmp, id);
      gravar(tmp, id, d, 'Write', 'a.js');
      assert.ok(barrou(fecho(tmp, id, d, m)), 'anuncio real: ' + JSON.stringify(m));
    }
    // revisao r2 (correcao P1 do plano.js): a caixa de exemplo dentro de bloco de codigo nao e tarefa
    const dF = projetoCom(tmp, 'a6zb');
    fs.writeFileSync(path.join(dF, 'plano.md'), '# Plano\n```md\n- [ ] exemplo\n```\n- [x] feito\n- [ ] a real\n', 'utf8');
    fs.writeFileSync(path.join(dF, '.claude', 'sworn', 'escopo.md'),
      '# Escopo\n**Objetivo:** testar. Plano: `plano.md`\n## Dentro\n- **\n', 'utf8');
    gravar(tmp, 'a6zb', dF, 'Write', path.join('src', 'a.js'));
    const rF = fecho(tmp, 'a6zb', dF, 'Anotado.');
    assert.ok(barrou(rF) && /a real/.test(rF.json.reason) && !/exemplo/.test(rF.json.reason), 'caixa real: ' + rF.stdout);
    const dG = projetoCom(tmp, 'a6zc');
    fs.writeFileSync(path.join(dG, 'plano.md'), '# Plano\n~~~\n- [ ] exemplo\n~~~\n- [x] feito\n', 'utf8');
    fs.writeFileSync(path.join(dG, '.claude', 'sworn', 'escopo.md'),
      '# Escopo\n**Objetivo:** testar. Plano: `plano.md`\n## Dentro\n- **\n', 'utf8');
    gravar(tmp, 'a6zc', dG, 'Write', path.join('src', 'a.js'));
    assert.ok(!barrou(fecho(tmp, 'a6zc', dG, 'Anotado.')), 'so a caixa do exemplo: sem cobranca');
    // 3b. pendencia #28: o plano ativo e de outra sessao: a caixa dele nao se cobra; o anuncio segue barrando, e a
    // frente vinculada a esta sessao segue cobrando o plano dela
    const deOutra = (id, dono) => {
      const d = comPlano(id);
      fs.writeFileSync(path.join(d, '.claude', 'sworn', 'plano-ativo.json'),
        JSON.stringify({ arquivo: 'plano.md', sessionId: dono, tarefa: null }), 'utf8');
      gravar(tmp, id, d, 'Write', path.join('src', 'a.js'));
      return d;
    };
    assert.ok(!barrou(fecho(tmp, 'a628a', deOutra('a628a', 'outra'), 'Anotado.')), 'caixa do plano de outra sessao');
    assert.ok(barrou(fecho(tmp, 'a628b', deOutra('a628b', 'a628b'), 'Anotado.')), 'controle: o plano ativo e desta sessao');
    const r28 = fecho(tmp, 'a628c', deOutra('a628c', 'outra'), 'Anotado. O proximo passo e rodar a suite.');
    assert.ok(barrou(r28) && !/passo 2/.test(r28.json.reason), 'o anuncio barra, sem a caixa alheia: ' + r28.stdout);
    const d28 = deOutra('a628d', 'outra');
    fs.writeFileSync(path.join(d28, 'meu.md'), '# Plano\n- [ ] a minha caixa\n', 'utf8');
    fs.mkdirSync(path.join(d28, '.claude', 'sworn', 'escopos'), { recursive: true });
    fs.writeFileSync(path.join(d28, '.claude', 'sworn', 'escopos', 'minha.md'),
      '# Escopo\n**Objetivo:** testar. Plano: `meu.md`\n## Dentro\n- src/**\n', 'utf8');
    const arq28 = path.join(tmp, 'sworn', 'a628d.json');
    fs.writeFileSync(arq28, JSON.stringify(Object.assign(JSON.parse(fs.readFileSync(arq28, 'utf8')), { frente: 'minha' })), 'utf8');
    const r28d = fecho(tmp, 'a628d', d28, 'Anotado.');
    assert.ok(barrou(r28d) && /a minha caixa/.test(r28d.json.reason), 'o plano da frente desta sessao: ' + r28d.stdout);
    // 4. "modoContinuo": false desliga
    const d7 = comPlano('a6g', { modoContinuo: false });
    gravar(tmp, 'a6g', d7, 'Write', path.join('src', 'a.js'));
    assert.ok(!barrou(fecho(tmp, 'a6g', d7, 'Anotado. O proximo passo e rodar a suite.')), 'modoContinuo false');
    // 5. turno sem trabalho (so conversa) passa, tambem pela guarda do laco (stop_hook_active)
    const d8 = comPlano('a6h');
    assert.ok(!barrou(fecho(tmp, 'a6h', d8, 'O proximo passo e rodar a suite.')), 'sem trabalho');
    assert.ok(!barrou(fecho(tmp, 'a6h', d8, 'O proximo passo e rodar a suite.', { stop_hook_active: true })),
      'sem trabalho, pela guarda');
    // 5b. revisao (correcao P1): o aviso do plano ilegivel vai junto na barrada da parada
    const d10 = projetoCom(tmp, 'a6o');
    fs.writeFileSync(path.join(d10, '.claude', 'sworn', 'plano-ativo.json'),
      JSON.stringify({ arquivo: 'nao-existe.md', sessionId: 'a6o', tarefa: null }), 'utf8');
    gravar(tmp, 'a6o', d10, 'Write', 'a.js');
    const r10 = fecho(tmp, 'a6o', d10,
      'A Tarefa 1 esta concluida.\n```\n$ node --test\ntests 3 | pass 3 | fail 0\n```\nO proximo passo e rodar a suite.');
    assert.ok(barrou(r10), 'controle: barrou pela parada: ' + r10.stdout);
    assert.ok(/nao pode ser lido/.test(r10.json.reason), 'aviso do plano ilegivel junto: ' + r10.json.reason);
    // 6. a mensagem nova do usuario zera o contador do turno (com ele ainda alto: o turno barrou e nao fechou)
    const d9 = comPlano('a6j');
    gravar(tmp, 'a6j', d9, 'Write', path.join('src', 'a.js'));
    assert.ok(barrou(fecho(tmp, 'a6j', d9, 'Anotado.')), 'controle: barrou');
    assert.strictEqual(sessaoDe(tmp, 'a6j').paradaSemDono, 1, 'controle: contador 1');
    rodar('abrir-turno.js', { session_id: 'a6j', cwd: d9, prompt: 'oi' }, tmp);
    assert.strictEqual(sessaoDe(tmp, 'a6j').paradaSemDono, undefined, 'abrir-turno zera');
  });
});

// s369 (P1 do dono, pedido 70 / D786): o handoff que o gatilho pediu e uma ponte; parar logo depois dele barra uma vez.
test('s369: parar logo depois do handoff pedido pelo gatilho barra uma vez; seguir trabalhando passa', () => {
  comTmp((tmp) => {
    const PARADA = /o trabalho para depois do handoff/;
    const abrirGatilho = (id, projeto) => {
      const dir = projetoQueDispara(tmp, id);
      if (projeto) {
        const p = path.join(dir, '.claude', 'sworn', 'projeto.json');
        fs.writeFileSync(p, JSON.stringify(Object.assign(JSON.parse(fs.readFileSync(p, 'utf8')), projeto)), 'utf8');
      }
      const r = turnoComTrabalho(tmp, id, dir);
      assert.ok(r.json && r.json.hookSpecificOutput, id + ': controle, o gatilho pede o handoff: ' + r.stdout);
      assert.strictEqual(sessaoDe(tmp, id).handoffDoGatilho, true, id + ': a marca do gatilho');
      return dir;
    };
    // 1. gatilho -> handoff gravado (e editado de novo) -> para com o prompt colado: barra, conta, e so uma vez
    const d1 = abrirGatilho('pn1');
    gravar(tmp, 'pn1', d1, 'Write', HANDOFF);
    gravar(tmp, 'pn1', d1, 'Edit', HANDOFF);
    const r1 = fecho(tmp, 'pn1', d1, PROMPT);
    assert.ok(r1.json && r1.json.decision === 'block' && PARADA.test(r1.json.reason), 'tinha de barrar: ' + r1.stdout);
    assert.ok(/siga agora com o proximo passo/.test(r1.json.reason), r1.json.reason);
    assert.ok(/^[\x20-\x7E\n]+$/.test(r1.json.reason), 'ASCII: ' + r1.json.reason);
    assert.strictEqual(sessaoDe(tmp, 'pn1').contadores.parada_no_handoff, 1);
    const r1b = fecho(tmp, 'pn1', d1, PROMPT);
    const barrou = (r) => !!(r.json && r.json.decision === 'block' && PARADA.test(r.json.reason));
    assert.ok(!barrou(r1b), 'so uma vez: ' + r1b.stdout);
    // 2. gatilho -> handoff -> uma ferramenta fora do handoff (seguiu o trabalho): passa
    const d2 = abrirGatilho('pn2');
    gravar(tmp, 'pn2', d2, 'Write', HANDOFF);
    const bash = (id, d) => rodar('marcar-trabalho.js',
      { session_id: id, cwd: d, tool_name: 'Bash', tool_input: { command: 'npm test' } }, tmp);
    bash('pn2', d2);
    const r2 = fecho(tmp, 'pn2', d2, PROMPT);
    assert.ok(!(r2.json && r2.json.decision === 'block'), 'seguiu trabalhando, nao barra: ' + r2.stdout);
    // 3. a ferramenta ANTES do handoff nao conta como seguir
    const d3 = abrirGatilho('pn3');
    bash('pn3', d3);
    gravar(tmp, 'pn3', d3, 'Write', HANDOFF);
    const r3 = fecho(tmp, 'pn3', d3, PROMPT);
    assert.ok(barrou(r3), 'antes do handoff nao conta: ' + r3.stdout);
    // 4. "portaoHandoff": false desliga
    const d4 = abrirGatilho('pn4', { portaoHandoff: false });
    gravar(tmp, 'pn4', d4, 'Write', HANDOFF);
    const r4 = fecho(tmp, 'pn4', d4, PROMPT);
    assert.ok(!(r4.json && r4.json.decision === 'block'), 'portaoHandoff false: ' + r4.stdout);
    // 5. sem gatilho (o usuario pediu o handoff): parar passa
    const d5 = projetoCom(tmp, 'pn5');
    gravar(tmp, 'pn5', d5, 'Write', HANDOFF);
    const r5 = fecho(tmp, 'pn5', d5, PROMPT);
    assert.ok(!(r5.json && r5.json.decision === 'block' && PARADA.test(r5.json.reason)), 'sem gatilho: ' + r5.stdout);
    // 7. gatilho sem handoff gravado: esta trava nao barra (a ordem do handoff e de outra)
    const d7 = abrirGatilho('pn7');
    rodar('marcar-trabalho.js', { session_id: 'pn7', cwd: d7, tool_name: 'Write' }, tmp);
    const r7 = fecho(tmp, 'pn7', d7, 'Anotado.');
    assert.ok(!(r7.json && r7.json.decision === 'block' && PARADA.test(r7.json.reason)), 'sem handoff: ' + r7.stdout);
    // 6. a marca do gatilho nao atravessa a mensagem nova do usuario
    const d6 = abrirGatilho('pn6');
    rodar('abrir-turno.js', { session_id: 'pn6', cwd: d6, prompt: 'oi' }, tmp);
    assert.strictEqual(sessaoDe(tmp, 'pn6').handoffDoGatilho, undefined, 'abrir-turno tinha de zerar');
  });
});

test('D412: handoff gravado e o prompt colado em bloco -> libera', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'h-ok');
    gravar(tmp, 'h-ok', dir, 'Write', HANDOFF);
    assert.strictEqual(fecho(tmp, 'h-ok', dir, PROMPT).json, null);
  });
});

// F3b (D828): com o prompt legivel no arquivo, a resposta que nao o traz nao barra mais: o proprio gancho o mostra ao
// dono (systemMessage), num bloco, com a cerca do meio da linha virada em aspas. A resposta que o traz segue sem aviso.
test('D412/F3b: com o prompt no arquivo do handoff e outro bloco na resposta, o gancho mostra o prompt ao dono', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'h-outro');
    const arq = path.join(dir, HANDOFF);
    fs.mkdirSync(path.dirname(arq), { recursive: true });
    fs.writeFileSync(arq, '# Handoff\n\n## 7. Prompt\n```\nRetomando a frente x,\ncom bloco ``` no meio da linha.\nPASSO 1\n```\n');
    const mostrou = (r) => {
      assert.ok(r.json && r.json.decision === undefined, 'nao barra mais: ' + r.stdout);
      assert.ok(r.json.systemMessage.indexOf("```\nRetomando a frente x,\ncom bloco ''' no meio da linha.\nPASSO 1\n```") !== -1,
        r.json.systemMessage);
      assert.ok(r.json.systemMessage.indexOf(HANDOFF.replace(/\\/g, '/').split('/').pop()) !== -1, 'cita o arquivo');
    };
    gravar(tmp, 'h-outro', dir, 'Write', HANDOFF);
    mostrou(fecho(tmp, 'h-outro', dir, 'Pronto.\n```\ntests 10 | pass 10 | fail 0\n```'));
    // o turno liberado descarrega o balde no contadores.json do projeto: e la que se ve que nao contou
    const baldes = JSON.parse(fs.readFileSync(path.join(dir, '.claude', 'sworn', 'contadores.json'), 'utf8'));
    assert.strictEqual(baldes.handoff_sem_prompt, undefined, 'nem conta o balde: ' + JSON.stringify(baldes));
    // So o comeco do prompt (ate a cerca do meio da linha) nao e o prompt: o gancho mostra o inteiro.
    gravar(tmp, 'h-meio', dir, 'Write', HANDOFF);
    mostrou(fecho(tmp, 'h-meio', dir, 'Prompt:\n```\nRetomando a frente x, com bloco\n```'));
    // barrado por outro motivo (alegacao sem evidencia): o prompt sai ao dono no mesmo bloqueio, e nao e motivo dele
    gravar(tmp, 'h-alega', dir, 'Write', HANDOFF);
    const b = fecho(tmp, 'h-alega', dir, 'Pronto, os testes passaram.');
    assert.ok(b.json && b.json.decision === 'block' && /trava 3/.test(b.json.reason), b.stdout);
    assert.ok(!/prompt do handoff/i.test(b.json.reason), 'o prompt nao e motivo do bloqueio: ' + b.json.reason);
    assert.ok(b.json.systemMessage && b.json.systemMessage.indexOf('PASSO 1') !== -1, 'o prompt sai ao dono: ' + b.stdout);
    // com o prompt legivel no arquivo e o prompt colado na resposta: nem barra nem aviso
    gravar(tmp, 'h-outro2', dir, 'Write', HANDOFF);
    const colado = 'Pronto.\n```\ntests 10 | pass 10 | fail 0\n```\nPrompt:\n```\nRetomando a frente x, com bloco ``` no meio ' +
      'da linha.\nPASSO 1\n```';
    assert.strictEqual(fecho(tmp, 'h-outro2', dir, colado).json, null);
    // o handoff que existe mas nao tem um prompt legivel (sem bloco) barra como antes, pedindo para colar
    fs.writeFileSync(arq, '# Handoff\n\n## 7. Prompt\nRetomando a frente x, sem bloco.\n');
    gravar(tmp, 'h-sem', dir, 'Write', HANDOFF);
    const sem = fecho(tmp, 'h-sem', dir, 'Gravei o handoff.');
    assert.ok(sem.json && sem.json.decision === 'block' && /prompt do handoff/i.test(sem.json.reason), sem.stdout);
  });
});

test('D412: controles - arquivo que nao e handoff, ou Read do handoff, nao barram', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'h-nao');
    gravar(tmp, 'h-nao', dir, 'Write', path.join('skills', 'handoff', 'SKILL.md'));
    assert.strictEqual(fecho(tmp, 'h-nao', dir, 'Anotado.').json, null, 'a skill nao e um handoff');
    const dir2 = projetoCom(tmp, 'h-read');
    gravar(tmp, 'h-read', dir2, 'Edit', 'notas.md');
    gravar(tmp, 'h-read', dir2, 'Read', HANDOFF);
    assert.strictEqual(fecho(tmp, 'h-read', dir2, 'Anotado.').json, null, 'ler o handoff nao e grava-lo');
  });
});

test('D412: a marca e do turno - o turno seguinte sem handoff nao herda a trava', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'h-turno');
    gravar(tmp, 'h-turno', dir, 'Write', HANDOFF);
    assert.strictEqual(fecho(tmp, 'h-turno', dir, PROMPT).json, null, 'controle: o turno 1 colou o prompt');
    rodar('abrir-turno.js', { session_id: 'h-turno', cwd: dir, prompt: 'segue' }, tmp);
    gravar(tmp, 'h-turno', dir, 'Edit', 'notas.md');
    assert.strictEqual(fecho(tmp, 'h-turno', dir, 'Anotado.').json, null, 'o turno 2 herdou a marca do 1');
    // e a marca que ficou de um turno sem Stop (interrompido) morre na abertura do seguinte
    gravar(tmp, 'h-turno', dir, 'Write', HANDOFF);
    assert.strictEqual(sessaoDe(tmp, 'h-turno').gravouHandoff, true, 'controle: a marca foi gravada');
    rodar('abrir-turno.js', { session_id: 'h-turno', cwd: dir, prompt: 'outro' }, tmp);
    assert.strictEqual(sessaoDe(tmp, 'h-turno').gravouHandoff, undefined, 'abrir-turno nao zerou a marca');
  });
});

test('D415: "portaoHandoff": false desliga; travas.fecho false NAO desliga', () => {
  comTmp((tmp) => {
    const desl = projetoCom(tmp, 'h-desl', { portaoHandoff: false });
    gravar(tmp, 'h-desl', desl, 'Write', HANDOFF);
    assert.strictEqual(fecho(tmp, 'h-desl', desl, 'Handoff gravado.').json, null, 'portaoHandoff false nao desligou');
    // so `false` desliga
    const texto = projetoCom(tmp, 'h-texto', { portaoHandoff: 'false' });
    gravar(tmp, 'h-texto', texto, 'Write', HANDOFF);
    const t = fecho(tmp, 'h-texto', texto, 'Handoff gravado.');
    assert.ok(t.json && t.json.decision === 'block', 'texto "false" desligou: ' + t.stdout);
    const semFecho = projetoCom(tmp, 'h-fecho', {
      travas: { fecho: false, destrutivo: true, outraFrente: true, escopo: true } });
    gravar(tmp, 'h-fecho', semFecho, 'Write', HANDOFF);
    const f = fecho(tmp, 'h-fecho', semFecho, 'Pronto, os testes passaram.');
    assert.ok(f.json && f.json.decision === 'block', 'travas.fecho false desligou a trava do handoff: ' + f.stdout);
    assert.ok(f.json.reason.indexOf('trava 3') === -1, 'com fecho false a evidencia nao e cobrada: ' + f.json.reason);
  });
});

test('D412: alegacao sem evidencia e handoff sem prompt -> um bloqueio so, com os dois motivos e os dois baldes', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'h-dois');
    gravar(tmp, 'h-dois', dir, 'Write', HANDOFF);
    const r = fecho(tmp, 'h-dois', dir, 'Pronto, os testes passaram.');
    assert.ok(r.json && r.json.decision === 'block', r.stdout);
    assert.ok(r.json.reason.indexOf('trava 3') !== -1, 'faltou o motivo da evidencia: ' + r.json.reason);
    assert.ok(r.json.reason.indexOf('portaoHandoff') !== -1, 'faltou o motivo do handoff: ' + r.json.reason);
    const c = sessaoDe(tmp, 'h-dois').contadores;
    assert.strictEqual(c.fecho_sem_evidencia, 1);
    assert.strictEqual(c.handoff_sem_prompt, 1);
  });
});

test('D412: subitem aberto e handoff sem prompt -> os dois motivos no mesmo bloqueio', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'h-sub');
    fs.writeFileSync(path.join(dir, 'plano.md'), '## Tarefa 1: fazer\n- [x] a\n- [ ] b\n', 'utf8');
    fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'plano-ativo.json'),
      JSON.stringify({ arquivo: 'plano.md', sessionId: 'h-sub', tarefa: null }), 'utf8');
    gravar(tmp, 'h-sub', dir, 'Write', HANDOFF);
    const r = fecho(tmp, 'h-sub', dir, 'A etapa esta concluida.');
    assert.ok(r.json && r.json.decision === 'block', r.stdout);
    assert.ok(/subitem pendente/.test(r.json.reason), 'faltou o motivo do subitem: ' + r.json.reason);
    assert.ok(r.json.reason.indexOf('portaoHandoff') !== -1, 'faltou o motivo do handoff: ' + r.json.reason);
    const c = sessaoDe(tmp, 'h-sub').contadores;
    assert.strictEqual(c.subitem_pendente, 1);
    assert.strictEqual(c.handoff_sem_prompt, 1);
  });
});

test('D412: saude dispara no turno que gravou o handoff e colou o prompt -> nao manda colar de novo', () => {
  comTmp((tmp) => {
    const dir = projetoQueDispara(tmp, 'h-saude');
    gravar(tmp, 'h-saude', dir, 'Write', HANDOFF);
    const r = fecho(tmp, 'h-saude', dir, PROMPT);
    const t = r.json && r.json.hookSpecificOutput && r.json.hookSpecificOutput.additionalContext;
    assert.ok(t, 'controle: a saude tinha de disparar: ' + r.stdout);
    assert.ok(!/Cole o prompt/.test(t) && /nao cole/.test(t), 'mandou colar de novo: ' + t);
    // controle: sem handoff no turno, a ordem de rodar e colar segue
    const dir2 = projetoQueDispara(tmp, 'h-saude2');
    gravar(tmp, 'h-saude2', dir2, 'Edit', 'notas.md');
    const r2 = fecho(tmp, 'h-saude2', dir2, PROMPT);
    assert.ok(/Cole o prompt/.test(r2.json.hookSpecificOutput.additionalContext), r2.stdout);
  });
});

// 0.91.0 (A2, defeito a): a saude dispara no turno que gravou o handoff, a resposta nao traz o prompt e o arquivo traz.
// O gancho mostra o prompt ao dono (F3b, D828), e a ordem ao modelo diz isso, sem "sua resposta acima".
test('0.91.0: saude dispara, o prompt esta no arquivo e nao na resposta -> a ordem diz que o sworn mostrou o prompt', () => {
  comTmp((tmp) => {
    const dir = projetoQueDispara(tmp, 'h-gancho');
    const arq = path.join(dir, HANDOFF);
    fs.mkdirSync(path.dirname(arq), { recursive: true });
    fs.writeFileSync(arq, '# Handoff\n\n## 8. Prompt\n```\nRetomando a frente x\nPASSO 1\n```\n');
    gravar(tmp, 'h-gancho', dir, 'Write', HANDOFF);
    const r = fecho(tmp, 'h-gancho', dir, 'Gravei o handoff.');
    assert.ok(r.json && r.json.decision === undefined, 'nao barra: ' + r.stdout);
    assert.ok(r.json.systemMessage.indexOf('PASSO 1') !== -1, 'o gancho mostra o prompt ao dono: ' + r.stdout);
    const t = r.json.hookSpecificOutput && r.json.hookSpecificOutput.additionalContext;
    assert.ok(t, 'controle: a saude tinha de disparar: ' + r.stdout);
    assert.ok(!/sua resposta/.test(t), 'a resposta nao tem o bloco: ' + t);
    assert.ok(/mensagem do sworn/.test(t) && /nao cole/.test(t), t);
    // controle: com o prompt colado na resposta, a ordem segue apontando o bloco da resposta
    const dir2 = projetoQueDispara(tmp, 'h-gancho2');
    gravar(tmp, 'h-gancho2', dir2, 'Write', HANDOFF);
    const r2 = fecho(tmp, 'h-gancho2', dir2, PROMPT);
    assert.match(r2.json.hookSpecificOutput.additionalContext, /sua resposta acima/, r2.stdout);
  });
});

// D417: o README diz que, com o portao desligado e a resposta sem bloco, o aviso segue mandando colar.
test('D417: portaoHandoff false, handoff gravado sem bloco e a saude dispara -> nao barra e manda colar', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'h-desl-saude', { portaoHandoff: false, limiares: { turnosComTrabalho: 1 }, modoContinuo: false }); // Plano 091 (#9): sem modoContinuo false o gatilho de turnos cala
    gravar(tmp, 'h-desl-saude', dir, 'Write', HANDOFF);
    const r = fecho(tmp, 'h-desl-saude', dir, 'Handoff gravado no arquivo.');
    assert.ok(r.json && r.json.decision !== 'block', 'com o portao desligado nada barra: ' + r.stdout);
    const t = r.json.hookSpecificOutput && r.json.hookSpecificOutput.additionalContext;
    assert.ok(t, 'controle: a saude tinha de disparar: ' + r.stdout);
    assert.ok(/Cole o prompt/.test(t) && !/nao cole/.test(t), 'sem bloco na resposta, o aviso tem de mandar colar: ' + t);
  });
});

// PT-01 (lote 2, D422): o subitem aberto cobrado e o da tarefa que o agente DISSE ter concluido,
// nao o da primeira tarefa com caixa aberta do plano.
const SAIDA = '\n```text\n3 passed\n```';

function planoComTarefas(tmp, nome, texto, ativoExtra) {
  // s369 (A6): estes testes isolam o portao do subitem aberto; o plano com tarefa futura aberta faria a parada sem dono
  // (paradaSemDono, ligada pelo modo continuo) barrar antes. Ela tem teste proprio ("A6: ...").
  const dir = projetoCom(tmp, nome, { modoContinuo: false });
  fs.writeFileSync(path.join(dir, 'plano.md'), texto, 'utf8');
  fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'plano-ativo.json'),
    JSON.stringify(Object.assign({ arquivo: 'plano.md', sessionId: nome, tarefa: null }, ativoExtra || {})), 'utf8');
  gravar(tmp, nome, dir, 'Write', 'a.js');
  return dir;
}

const DUAS = '## Tarefa 1: primeira\n- [x] a\n- [x] b\n\n## Tarefa 2: segunda (futura)\n- [ ] c\n- [ ] d\n- [ ] e\n';

test('PT-01: alegar a Tarefa 1 concluida com a Tarefa 2 futura aberta NAO cobra a Tarefa 2', () => {
  comTmp((tmp) => {
    const dir = planoComTarefas(tmp, 'pt1a', DUAS);
    const r = fecho(tmp, 'pt1a', dir, 'A Tarefa 1 esta concluida.' + SAIDA);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.ok(!r.json || r.json.decision !== 'block', 'cobrou a tarefa futura: ' + r.stdout);
  });
});

test('PT-01: alegacao acentuada ("A Tarefa 1 está concluída.") tambem nao cobra a Tarefa 2 futura', () => {
  comTmp((tmp) => {
    const dir = planoComTarefas(tmp, 'pt1c', DUAS);
    const r = fecho(tmp, 'pt1c', dir, 'A Tarefa 1 está concluída.' + SAIDA);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.ok(!r.json || r.json.decision !== 'block', 'cobrou a tarefa futura: ' + r.stdout);
  });
});

test('PT-01: alegacao acentuada ("A Tarefa 1 está concluída.") com caixa aberta NA Tarefa 1 bloqueia', () => {
  comTmp((tmp) => {
    const texto = '## Tarefa 1: primeira\n- [x] a\n- [ ] b\n\n## Tarefa 2: segunda\n- [ ] c\n';
    const dir = planoComTarefas(tmp, 'pt1f', texto);
    const r = fecho(tmp, 'pt1f', dir, 'A Tarefa 1 está concluída.' + SAIDA);
    assert.ok(r.json && r.json.decision === 'block', r.stdout);
    assert.ok(/Tarefa 1 \("primeira"\)/.test(r.json.reason), r.json.reason);
  });
});

test('PT-01: alegar a Tarefa 1 concluida com caixa aberta NA Tarefa 1 continua bloqueando', () => {
  comTmp((tmp) => {
    const texto = '## Tarefa 1: primeira\n- [x] a\n- [ ] b\n\n## Tarefa 2: segunda\n- [ ] c\n';
    const dir = planoComTarefas(tmp, 'pt1b', texto);
    const r = fecho(tmp, 'pt1b', dir, 'A Tarefa 1 esta concluida.' + SAIDA);
    assert.ok(r.json && r.json.decision === 'block', r.stdout);
    assert.ok(/Tarefa 1 \("primeira"\)/.test(r.json.reason), r.json.reason);
    assert.ok(/1 de 2 passos/.test(r.json.reason), r.json.reason);
  });
});

test('PT-01: alegar a Tarefa 2 concluida cobra a Tarefa 2, mesmo com a 1 aberta antes dela', () => {
  comTmp((tmp) => {
    const texto = '## Tarefa 1: primeira\n- [ ] a\n\n## Tarefa 2: segunda\n- [x] b\n- [ ] c\n';
    const dir = planoComTarefas(tmp, 'pt1c', texto);
    const r = fecho(tmp, 'pt1c', dir, 'Fechei a etapa 2.' + SAIDA);
    assert.ok(r.json && r.json.decision === 'block', r.stdout);
    assert.ok(/Tarefa 2 \("segunda"\)/.test(r.json.reason), r.json.reason);
  });
});

test('PT-01: sem numero na alegacao, a tarefa em andamento (ultima com caixa marcada) e a cobrada, nao a primeira aberta', () => {
  comTmp((tmp) => {
    const texto = '## Tarefa 1: primeira\n- [x] a\n- [x] b\n\n## Tarefa 2: segunda (futura)\n- [ ] c\n- [ ] d\n';
    const dir = planoComTarefas(tmp, 'pt1d', texto);
    const r = fecho(tmp, 'pt1d', dir, 'A etapa esta concluida.' + SAIDA);
    assert.ok(!r.json || r.json.decision !== 'block', 'cobrou a tarefa futura sem numero: ' + r.stdout);
    // controle: com a Tarefa 2 em andamento (caixa marcada), ela e a cobrada
    const dir2 = planoComTarefas(tmp, 'pt1e', texto.replace('- [ ] c', '- [x] c'));
    const r2 = fecho(tmp, 'pt1e', dir2, 'A etapa esta concluida.' + SAIDA);
    assert.ok(r2.json && r2.json.decision === 'block' && /Tarefa 2 \("segunda/.test(r2.json.reason), r2.stdout);
  });
});

test('PT-01: sem numero na alegacao, o campo tarefa do plano-ativo.json diz qual cobrar', () => {
  comTmp((tmp) => {
    const texto = '## Tarefa 1: primeira\n- [x] a\n\n## Tarefa 2: segunda\n- [x] b\n- [ ] c\n';
    const dir = planoComTarefas(tmp, 'pt1f', texto, { tarefa: 1 });
    const r = fecho(tmp, 'pt1f', dir, 'A etapa esta concluida.' + SAIDA);
    assert.ok(!r.json || r.json.decision !== 'block', 'ignorou ativo.tarefa: ' + r.stdout);
  });
});

// PT-01 (ronda 2 da revisao cega): a tarefa em andamento toda fechada nao esconde um subitem esquecido
// numa tarefa ANTERIOR; a futura intocada (depois do andamento) segue sem ser cobrada.
test('PT-01 R2: sem numero, andamento todo fechado cobra a tarefa anterior com caixa esquecida (e nao a futura)', () => {
  comTmp((tmp) => {
    const texto = '## Tarefa 1: primeira\n- [x] a\n- [x] b\n- [ ] esquecido\n\n## Tarefa 2: segunda\n- [x] c\n- [x] d\n\n## Tarefa 3: terceira (futura)\n- [ ] e\n';
    const dir = planoComTarefas(tmp, 'pt1j', texto);
    const r = fecho(tmp, 'pt1j', dir, 'Fechei a etapa.' + SAIDA);
    assert.ok(r.json && r.json.decision === 'block', 'passou com subitem esquecido na Tarefa 1: ' + r.stdout);
    assert.ok(/Tarefa 1 \("primeira"\)/.test(r.json.reason), r.json.reason);
    // controle: sem o subitem esquecido, so a futura esta aberta e nada e cobrado
    const dir2 = planoComTarefas(tmp, 'pt1k', texto.replace('- [ ] esquecido', '- [x] esquecido'));
    const r2 = fecho(tmp, 'pt1k', dir2, 'Fechei a etapa.' + SAIDA);
    assert.ok(!r2.json || r2.json.decision !== 'block', 'cobrou a tarefa futura: ' + r2.stdout);
  });
});

// PT-01 (ronda 1 da revisao cega, F1): numero citado que NAO existe no plano nao e conferivel; a
// alegacao cai como sem numero (ativo.tarefa -> andamento -> primeira aberta) em vez de passar.
const TRES = '## Tarefa 1: primeira\n- [x] a\n\n## Tarefa 2: segunda\n- [x] b\n- [ ] c\n\n## Tarefa 3: terceira\n- [ ] d\n';

test('PT-01 F1: alegar uma etapa que nao existe no plano cobra a tarefa em andamento', () => {
  comTmp((tmp) => {
    const dir = planoComTarefas(tmp, 'pt1g', TRES);
    const r = fecho(tmp, 'pt1g', dir, 'Fechei a etapa 7.' + SAIDA);
    assert.ok(r.json && r.json.decision === 'block', 'passou com numero inexistente: ' + r.stdout);
    assert.ok(/Tarefa 2 \("segunda"\)/.test(r.json.reason), r.json.reason);
  });
});

test('PT-01 F1: numero citado que EXISTE e esta fechado continua sem cobrar, mesmo citado junto de um inexistente', () => {
  comTmp((tmp) => {
    const dir = planoComTarefas(tmp, 'pt1h', TRES);
    const r = fecho(tmp, 'pt1h', dir, 'A Tarefa 1 esta concluida.' + SAIDA);
    assert.ok(!r.json || r.json.decision !== 'block', 'cobrou alegacao verdadeira: ' + r.stdout);
    const dir2 = planoComTarefas(tmp, 'pt1i', TRES);
    const r2 = fecho(tmp, 'pt1i', dir2, 'Fechei a etapa 7. A Tarefa 1 esta concluida.' + SAIDA);
    assert.ok(!r2.json || r2.json.decision !== 'block', 'cobrou com um numero existente e fechado: ' + r2.stdout);
  });
});

// Bloco S6 (fase P2, D426). `RE_ALEGA_N` mora num script que le stdin ao ser carregado e nao exporta
// nada: o teste le a fonte e avalia so o literal do array.
function reAlegaN() {
  const fonte = fs.readFileSync(path.join(RAIZ, 'scripts', 'portao-fecho.js'), 'utf8');
  const achou = fonte.match(/const RE_ALEGA_N = (\[[\s\S]*?\n\]);/);
  assert.ok(achou, 'RE_ALEGA_N nao encontrada em scripts/portao-fecho.js');
  return new Function('return ' + achou[1])();
}

function numerosCitados(texto) {
  const out = [];
  for (const re of reAlegaN()) {
    const r = new RegExp(re.source, re.flags);
    let m;
    // D442/8: espelha numerosDaAlegacao do portao-fecho.js - so o numero inteiro puro ("7b" e "1.2" nao sao Tarefa N).
    while ((m = r.exec(texto)) !== null) {
      (m[1].match(/\d+(?:\.\d+)*[a-z]?/gi) || []).filter((d) => /^\d+$/.test(d)).forEach((d) => out.push(parseInt(d, 10)));
    }
  }
  return out;
}

// D442/8 (S-47, S-48): "vou concluir a tarefa" contava como alegacao (bloqueio a toa); "Tarefa 3: concluida",
// "tarefa n. 3", "ja concluida", "onda 7b", "tarefa 1.2" nao eram lidos (etapa nao cobrada - os planos do dono
// usam "onda"). Id que o parser do plano nao modela (7b, 1.2) alega SEM numero: cai na tarefa em andamento.
test('D442/8: infinitivo e gerundio nao alegam; dois-pontos, nº, ja, onda 7b e tarefa 1.2 alegam', () => {
  const plano = require('../scripts/lib/plano.js');
  const alegam = [
    { texto: 'Tarefa 3: concluída.', n: [3] },
    { texto: 'Tarefa 3 - concluída.', n: [3] },
    { texto: 'Tarefa 3 — fechada.', n: [3] },
    { texto: 'A tarefa nº 3 foi concluída.', n: [3] },
    { texto: 'A tarefa n. 3 foi concluída.', n: [3] },
    { texto: 'A tarefa 3 já está concluída.', n: [3] },
    { texto: 'A tarefa 3 já concluída, sigo.', n: [3] },
    { texto: 'A onda 7b concluída.', n: [] },
    { texto: 'Onda 7b: fechada.', n: [] },
    { texto: 'Tarefa 1.2 concluída.', n: [] },
    { texto: 'Concluí a onda 7b.', n: [] },
    { texto: 'Fechei a tarefa 1.2 e tarefa 2.', n: [2] },
    { texto: 'Concluímos as tarefas 1 e 2.', n: [1, 2] },
    { texto: 'Fechada a etapa 4.', n: [4] }
  ];
  for (const c of alegam) {
    assert.strictEqual(plano.alegaEtapaConcluida(c.texto), true, 'devia alegar: ' + c.texto);
    assert.deepStrictEqual(numerosCitados(c.texto), c.n, 'numero extraido: ' + c.texto);
  }
  for (const t of ['Vou concluir a tarefa 3.', 'Antes de fechar a etapa, rodo a suite.', 'Estou finalizando a fase 2.',
    'Para completar a onda 7b falta o teste.', 'Concluindo a tarefa 3 agora.', 'Falta fechar as tarefas 1 e 2.',
    'Preciso concluir a etapa.', 'Tarefa 3: completar os testes.', 'Etapa 2 - completando a migracao.']) {
    assert.strictEqual(plano.alegaEtapaConcluida(t), false, 'nao devia alegar: ' + t);
    assert.deepStrictEqual(numerosCitados(t), [], t);
  }
});

test('D442/8: "Tarefa 1: concluida." com caixa aberta na 1 bloqueia; "onda 7b concluida" nao cobra a Tarefa 7', () => {
  comTmp((tmp) => {
    const texto = '## Tarefa 1: primeira\n- [x] a\n- [ ] b\n';
    const d1 = planoComTarefas(tmp, 'd8a', texto);
    const r1 = fecho(tmp, 'd8a', d1, 'Tarefa 1: concluída.' + SAIDA);
    assert.ok(r1.json && r1.json.decision === 'block' && /Tarefa 1 \("primeira"\)/.test(r1.json.reason), r1.stdout);
    // "7b" nao e a Tarefa 7: sem numero, a cobrada e a em andamento (a 6, com caixa marcada e aberta)
    const sete = '## Tarefa 6: seis\n- [x] a\n- [ ] b\n\n## Tarefa 7: sete\n- [ ] c\n';
    const d2 = planoComTarefas(tmp, 'd8b', sete);
    const r2 = fecho(tmp, 'd8b', d2, 'A onda 7b concluída.' + SAIDA);
    assert.ok(r2.json && r2.json.decision === 'block' && /Tarefa 6 \("seis"\)/.test(r2.json.reason), r2.stdout);
    // controle: intencao no futuro nao e alegacao e nao barra pelo subitem
    const d3 = planoComTarefas(tmp, 'd8c', texto);
    const r3 = fecho(tmp, 'd8c', d3, 'Vou concluir a tarefa 1 agora.' + SAIDA);
    assert.ok(!r3.json || !/subitem pendente/.test(r3.json.reason || ''), r3.stdout);
  });
});

test('L2-fec-1: RE_ALEGA_N concorda com plano.alegaEtapaConcluida (paridade) e extrai o numero certo', () => {
  const plano = require('../scripts/lib/plano.js');
  const nomes = ['tarefa', 'etapa', 'onda', 'fase'];
  const casos = [];
  for (const nome of nomes) {
    for (const aux of ['', 'esta ', 'está ', 'foi ']) {
      for (const p of ['concluida', 'concluído', 'fechada', 'finalizado', 'pronta', 'completa']) {
        casos.push({ texto: 'A ' + nome + ' 3 ' + aux + p + '.', n: 3 });
        casos.push({ texto: 'A ' + nome + ' ' + aux + p + '.', n: null });
      }
    }
    for (const verbo of ['concluí', 'conclui', 'fechei', 'fechou', 'finalizei', 'completamos']) {
      casos.push({ texto: 'Eu ' + verbo + ' a ' + nome + ' 3.', n: 3 });
      casos.push({ texto: 'Eu ' + verbo + ' o ' + nome + '.', n: null });
    }
  }
  // N2 (D426): plural e lista, nas duas formas e com os auxiliares plurais.
  casos.push(
    { texto: 'Tarefas 1 e 2 concluidas.', n: [1, 2] },
    { texto: 'As etapas 3, 4 e 5 fechadas.', n: [3, 4, 5] },
    { texto: 'As tarefas 1 e 2 estão concluídas.', n: [1, 2] },
    { texto: 'As tarefas 1 e 2 foram concluídas.', n: [1, 2] },
    { texto: 'As fases 6 e 7 estao prontas.', n: [6, 7] },
    { texto: 'Concluí as tarefas 1 e 2.', n: [1, 2] },
    { texto: 'Fechamos as etapas 3, 4 e 5.', n: [3, 4, 5] },
    { texto: 'Finalizei as fases 8 e 9.', n: [8, 9] },
    { texto: 'As fases concluídas.', n: null },
    { texto: 'Concluí as ondas.', n: null }
  );
  assert.ok(casos.length > 200, 'corpus pequeno demais: ' + casos.length);
  for (const c of casos) {
    assert.strictEqual(plano.alegaEtapaConcluida(c.texto), true, 'o corpus supoe que alega: ' + c.texto);
    const esperado = c.n === null ? [] : Array.isArray(c.n) ? c.n : [c.n];
    assert.deepStrictEqual(numerosCitados(c.texto), esperado, 'numero extraido: ' + c.texto);
  }
  // controles: o que nao alega nao pode render numero
  for (const t of ['A tarefa 3 esta pendente.', 'Abri a tarefa 3.', 'O chamado 3 foi fechado.', 'Tarefa 3 em andamento.',
    'As tarefas 1 e 2 ainda não foram concluídas.', 'Tarefas 1 e 2 pendentes.', 'Abri as tarefas 1 e 2.']) {
    assert.strictEqual(plano.alegaEtapaConcluida(t), false, t);
    assert.deepStrictEqual(numerosCitados(t), [], t);
  }
});

// D656 (camada 1): a alegacao de etapa em ingles, com a mesma paridade fecho x plano e o mesmo numero extraido.
test('D656: RE_ALEGA_N e plano.alegaEtapaConcluida reconhecem a alegacao em ingles (paridade) e o numero', () => {
  const plano = require('../scripts/lib/plano.js');
  const casos = [];
  for (const nome of ['task', 'step', 'stage', 'phase', 'wave']) {
    for (const aux of ['', 'is ', 'was ', 'has been ', 'is already ']) {
      for (const p of ['done', 'complete', 'completed', 'finished', 'closed']) {
        casos.push({ texto: 'The ' + nome + ' 3 ' + aux + p + '.', n: 3 });
        casos.push({ texto: 'The ' + nome + ' ' + aux + p + '.', n: null });
      }
    }
    for (const verbo of ['completed', 'finished', 'closed', 'wrapped up']) {
      casos.push({ texto: 'I ' + verbo + ' the ' + nome + ' 3.', n: 3 });
      casos.push({ texto: 'I ' + verbo + ' the ' + nome + '.', n: null });
    }
  }
  casos.push(
    { texto: 'Tasks 1 and 2 done.', n: [1, 2] },
    { texto: 'Steps 3, 4 and 5 are finished.', n: [3, 4, 5] },
    { texto: 'Tasks 1 and 2 have been completed.', n: [1, 2] },
    { texto: 'Task 3: done.', n: [3] },
    { texto: 'Task 3 - complete.', n: [3] },
    { texto: 'Finished tasks 1 and 2.', n: [1, 2] },
    { texto: 'Wave 7b closed.', n: [] },
    { texto: 'Task 1.2 done.', n: [] },
    // R1 da revisao cega: o participio seguido de palavra so alega quando ela nao e objeto ("and", "now", "in"...)
    { texto: 'Task 3 complete, moving on.', n: [3] },
    { texto: 'Step 1 done, now running the build.', n: [1] },
    { texto: 'Task 3 finished and tested.', n: [3] },
    { texto: 'Task 3 is closed now.', n: [3] },
    { texto: 'Phase 2 finished in 3 minutes.', n: [2] }
  );
  assert.ok(casos.length > 200, 'corpus pequeno demais: ' + casos.length);
  for (const c of casos) {
    assert.strictEqual(plano.alegaEtapaConcluida(c.texto), true, 'o corpus supoe que alega: ' + c.texto);
    const esperado = c.n === null ? [] : Array.isArray(c.n) ? c.n : [c.n];
    assert.deepStrictEqual(numerosCitados(c.texto), esperado, 'numero extraido: ' + c.texto);
  }
  // controles (falso positivo), em ingles e em portugues: nao alegam e nao rendem numero
  for (const t of ['Task 3 is pending.', 'I opened task 3.', 'Ticket 3 was closed.', 'Task 3 in progress.',
    'Tasks 1 and 2 are not done yet.', 'I will finish task 3.', 'Before closing the step, I run the suite.',
    'Finishing phase 2.', 'To complete wave 7 the test is missing.', 'Task 3: complete the tests.',
    'I have not completed task 3.', 'I haven\'t finished the step 2.', 'Step 2 is not complete.',
    'Task 3: complete tests next.', 'Phase 2 closed the loop.', 'Step 2 finished the migration.', 'Task 4: complete everything.',
    'A tarefa 3 esta pendente.', 'Vou concluir a tarefa 3.']) {
    assert.strictEqual(plano.alegaEtapaConcluida(t), false, 'nao devia alegar: ' + t);
    assert.deepStrictEqual(numerosCitados(t), [], t);
  }
});

test('L2-fec-2: alegacao com mais de um numero ("tarefa 1 e 2") cobra todos, nao so o primeiro ou o ultimo', () => {
  comTmp((tmp) => {
    const texto = '## Tarefa 1: primeira\n- [x] a\n\n## Tarefa 2: segunda\n- [x] b\n- [ ] c\n';
    const frases = ['Fechei a tarefa 1 e 2.', 'Fechei a tarefa 1, 2.', 'A Tarefa 1 e Tarefa 2 concluidas.'];
    frases.forEach((frase, i) => {
      const id = 'lf2-' + i;
      const dir = planoComTarefas(tmp, id, texto);
      const r = fecho(tmp, id, dir, frase + SAIDA);
      assert.ok(r.json && r.json.decision === 'block', frase + ' passou com a Tarefa 2 aberta: ' + r.stdout);
      assert.ok(/Tarefa 2 \("segunda"\)/.test(r.json.reason), r.json.reason);
    });
    // controle: citar so a tarefa fechada continua sem cobrar a outra
    const dir = planoComTarefas(tmp, 'lf2-c', texto);
    const r = fecho(tmp, 'lf2-c', dir, 'Fechei a tarefa 1.' + SAIDA);
    assert.ok(!r.json || r.json.decision !== 'block', 'cobrou tarefa nao citada: ' + r.stdout);
  });
});

test('L2-fec-7: RE_ALEGA_N nao degrada com uma sequencia longa de espacos (tempo linear)', () => {
  const sp = ' '.repeat(50000);
  const entradas = ['fechei' + sp + 'x', 'fechei' + sp + 'a' + sp + 'x', 'tarefa' + sp + '1' + sp + 'x', 'tarefa 1' + sp + 'x',
    'finished' + sp + 'x', 'finished' + sp + 'the' + sp + 'x', 'task' + sp + '1' + sp + 'x', 'task 1' + sp + 'x',
    'tasks 1' + sp + 'and' + sp + '2' + sp + 'x'];
  for (const re of reAlegaN()) {
    for (const t of entradas) {
      const r = new RegExp(re.source, re.flags);
      const ini = process.cpuUsage();
      r.exec(t);
      const ms = comum.cpuDesde(ini);
      assert.ok(ms < 500, 'backtracking: ' + ms.toFixed(0) + ' ms em ' + re.source.slice(0, 30));
    }
  }
});

test('L2-fec-8: os ramos de tarefaACobrar que nenhum teste tocava - nada andou, ativo.tarefa aberta, ativo.tarefa inexistente', () => {
  comTmp((tmp) => {
    // nada andou (nenhuma caixa marcada): a primeira aberta e a cobrada
    const nada = '## Tarefa 1: primeira\n- [ ] a\n\n## Tarefa 2: segunda\n- [ ] b\n';
    const d1 = planoComTarefas(tmp, 'lf8a', nada);
    const r1 = fecho(tmp, 'lf8a', d1, 'A etapa esta concluida.' + SAIDA);
    assert.ok(r1.json && r1.json.decision === 'block' && /Tarefa 1 \("primeira"\)/.test(r1.json.reason), r1.stdout);
    // ativo.tarefa aponta para uma tarefa aberta: ela manda, mesmo com outra aberta antes
    const d2 = planoComTarefas(tmp, 'lf8b', nada, { tarefa: 2 });
    const r2 = fecho(tmp, 'lf8b', d2, 'A etapa esta concluida.' + SAIDA);
    assert.ok(r2.json && r2.json.decision === 'block' && /Tarefa 2 \("segunda"\)/.test(r2.json.reason), r2.stdout);
    // ativo.tarefa que nao existe no plano e ignorado: cai na tarefa em andamento
    const d3 = planoComTarefas(tmp, 'lf8c', TRES, { tarefa: 9 });
    const r3 = fecho(tmp, 'lf8c', d3, 'A etapa esta concluida.' + SAIDA);
    assert.ok(r3.json && r3.json.decision === 'block' && /Tarefa 2 \("segunda"\)/.test(r3.json.reason), r3.stdout);
  });
});

// A3-23 (pedido 12): o filter(...)[0] virou find; a mutacao para findLast escapava. Com duas abertas, a cobrada e a
// primeira: entre as citadas, e entre as que vem ate a tarefa em andamento.
test('A3-23: com duas tarefas abertas, cobra a primeira - das citadas e das que vem ate a em andamento', () => {
  comTmp((tmp) => {
    const citadas = planoComTarefas(tmp, 'a323a', '## Tarefa 1: primeira\n- [ ] a\n\n## Tarefa 2: segunda\n- [ ] b\n');
    const r1 = fecho(tmp, 'a323a', citadas, 'Tarefas 1 e 2 concluidas.' + SAIDA);
    assert.ok(r1.json && r1.json.decision === 'block' && /Tarefa 1 \("primeira"\)/.test(r1.json.reason), r1.stdout);
    const andamento = '## Tarefa 1: primeira\n- [ ] a\n\n## Tarefa 2: segunda\n- [x] b\n- [ ] c\n\n' +
      '## Tarefa 3: terceira\n- [ ] d\n';
    const d2 = planoComTarefas(tmp, 'a323b', andamento);
    const r2 = fecho(tmp, 'a323b', d2, 'A etapa esta concluida.' + SAIDA);
    assert.ok(r2.json && r2.json.decision === 'block' && /Tarefa 1 \("primeira"\)/.test(r2.json.reason), r2.stdout);
  });
});

test('S52-fec-1: plano ativo que nao pode ser lido nao passa calado - o fecho avisa que nao conferiu', () => {
  comTmp((tmp) => {
    const dir = planoComTarefas(tmp, 'sf1a', DUAS, { arquivo: 'plano-que-sumiu.md' });
    const r = fecho(tmp, 'sf1a', dir, 'A Tarefa 2 esta concluida.' + SAIDA);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.ok(r.json && /nao pode ser lido/.test(r.json.systemMessage || ''), 'passou calado: ' + r.stdout);
    assert.ok(r.json.decision !== 'block', 'plano ilegivel nao pode barrar: ' + r.stdout);
    // quando o fecho barra por outro motivo (sem evidencia), o aviso viaja no mesmo bloqueio
    const dir2 = planoComTarefas(tmp, 'sf1b', DUAS, { arquivo: 'plano-que-sumiu.md' });
    const r2 = fecho(tmp, 'sf1b', dir2, 'A Tarefa 2 esta concluida.');
    assert.ok(r2.json && r2.json.decision === 'block' && /nao pode ser lido/.test(r2.json.reason), r2.stdout);
    // controle: plano legivel nao emite o aviso
    const dir3 = planoComTarefas(tmp, 'sf1c', DUAS);
    const r3 = fecho(tmp, 'sf1c', dir3, 'A Tarefa 1 esta concluida.' + SAIDA);
    assert.ok(!r3.json || !/nao pode ser lido/.test(r3.json.systemMessage || ''), 'avisou com plano legivel: ' + r3.stdout);
  });
});

// Pedido 12, R1 da A3 (s187): o aviso dizia que o plano nao se leu, sem a causa nem o que fazer.
test('S52-fec-1: o aviso do plano ilegivel diz a causa e o proximo passo', () => {
  comTmp((tmp) => {
    const dir = planoComTarefas(tmp, 'sf1d', DUAS, { arquivo: 'plano-que-sumiu.md' });
    const r = fecho(tmp, 'sf1d', dir, 'A Tarefa 2 esta concluida.' + SAIDA);
    const aviso = (r.json && r.json.systemMessage) || '';
    assert.ok(/nao pode ser lido \(nao existe \(ENOENT\)\)/.test(aviso), 'sem a causa: ' + r.stdout);
    assert.ok(/Confira se o arquivo existe e se abre, ou abra o plano de novo: node "[^"]+plano\.js" --abrir /
      .test(aviso),
      'sem o proximo passo: ' + r.stdout);
  });
});

// A3-25 (pedido 12): o aviso dizia "alegacao" e "subitens" e o comando vinha sem o caminho do script.
test('A3-25: o aviso do plano ilegivel traz o comando de abrir com o caminho real do plano.js, sem jargao', () => {
  comTmp((tmp) => {
    const dir = planoComTarefas(tmp, 'sf1e', DUAS, { arquivo: 'plano-que-sumiu.md' });
    const r = fecho(tmp, 'sf1e', dir, 'A Tarefa 2 esta concluida.' + SAIDA);
    const aviso = (r.json && r.json.systemMessage) || '';
    const comando = 'node "' + path.join(RAIZ, 'scripts', 'plano.js') + '" --abrir <caminho do plano>';
    assert.ok(aviso.indexOf(comando) !== -1, 'sem o comando com o caminho real: ' + aviso);
    assert.ok(!/alegacao|subite/.test(aviso), 'jargao no aviso: ' + aviso);
  });
});

// D445 (0.6.2): o Stop le o tamanho do contexto do transcript_path e dispara a troca; D464 (0.7.0): a partir de 250000; D475 (0.7.1): 175000.
test('D445: o fecho le o transcript_path e avisa a troca de chat acima do limiar de contexto', () => {
  comTmp((tmp) => {
    const dir = projetoQueDispara(tmp, 'ctx', { turnosComTrabalho: 999 });
    const baixo = path.join(tmp, 'baixo.jsonl');
    fs.writeFileSync(baixo, linhaDeUso(174000));
    const r1 = turnoComTrabalho(tmp, 'ctx1', dir, { transcript_path: baixo });
    assert.strictEqual(r1.json, null, 'abaixo do limiar nao avisa: ' + r1.stdout);
    assert.strictEqual(sessaoDe(tmp, 'ctx1').tokensDeContexto, 174000, 'o fecho grava a leitura no estado (o medidor le)');
    const alto = path.join(tmp, 'alto.jsonl');
    fs.writeFileSync(alto, linhaDeUso(1000) + linhaDeUso(175500));
    const r2 = turnoComTrabalho(tmp, 'ctx2', dir, { transcript_path: alto });
    assert.ok(r2.json && /hora do handoff/.test(r2.json.systemMessage), 'acima do limiar avisa: ' + r2.stdout);
    assert.ok(/175500 tokens de contexto, o tamanho desta conversa \(limiar 175000\)/
      .test(r2.json.hookSpecificOutput.additionalContext), r2.stdout);
    const r3 = turnoComTrabalho(tmp, 'ctx3', dir, { transcript_path: path.join(tmp, 'sumiu.jsonl') });
    assert.strictEqual(r3.status, 0, 'transcript ausente nunca derruba o fecho: ' + r3.stderr);
    assert.strictEqual(r3.json, null, r3.stdout);
  });
});

// D464 (0.7.0): depois do aviso de saude (uma vez por sessao), o alarme de 450000 sai uma vez, no fim de turno.
test('D464: o fecho da o alarme de 450000 depois do aviso, uma vez so, e nao o marca em laco', () => {
  comTmp((tmp) => {
    const dir = projetoQueDispara(tmp, 'alarme', { turnosComTrabalho: 999 });
    const com = (n) => { const f = path.join(tmp, 't' + n + '.jsonl'); fs.writeFileSync(f, linhaDeUso(n)); return f; };
    const r1 = turnoComTrabalho(tmp, 'al', dir, { transcript_path: com(300000) });
    assert.ok(r1.json && /hora do handoff/.test(r1.json.systemMessage) && !/ALARME/.test(r1.json.systemMessage), r1.stdout);
    assert.strictEqual(sessaoDe(tmp, 'al').avisouSaude, true);
    const r2 = turnoComTrabalho(tmp, 'al', dir, { transcript_path: com(400000) });
    assert.strictEqual(r2.json, null, 'entre o aviso e o alarme, nada: ' + r2.stdout);
    // em laco (stop_hook_active) o alarme fica pendente para o proximo Stop
    const laco = turnoComTrabalho(tmp, 'al', dir, { transcript_path: com(455000), stop_hook_active: true });
    assert.ok(!laco.json || !/ALARME/.test(laco.json.systemMessage || ''), laco.stdout);
    assert.ok(!sessaoDe(tmp, 'al').avisouAlarme, 'em laco o avisouAlarme nao pode ser marcado');
    const r3 = turnoComTrabalho(tmp, 'al', dir, { transcript_path: com(460000) });
    assert.ok(r3.json && /ALARME/.test(r3.json.systemMessage), 'o alarme sai: ' + r3.stdout);
    assert.ok(/460000 tokens de contexto \(alarme 450000\)/.test(r3.json.hookSpecificOutput.additionalContext), r3.stdout);
    assert.strictEqual(sessaoDe(tmp, 'al').avisouAlarme, true);
    assert.strictEqual(sessaoDe(tmp, 'al').avisouSaude, true);
    const r4 = turnoComTrabalho(tmp, 'al', dir, { transcript_path: com(470000) });
    assert.strictEqual(r4.json, null, 'o alarme sai uma vez so: ' + r4.stdout);
  });
});

// D704 (pedido 14): com agente de fundo rodando na sessao (<sessao>/subagents/agent-<id>.meta.json sem "finished": true),
// o Stop manda esperar uma vez e segura a ordem do handoff; ela sai no primeiro Stop sem agente rodando.
test('D704: com agente em segundo plano rodando, o fecho manda esperar uma vez e da a ordem quando ele termina', () => {
  comTmp((tmp) => {
    const dir = projetoQueDispara(tmp, 'd704');
    const fundo = { agentType: 'sworn:inspector', description: 'R1 saude correcao', requestShape: 'background' };
    const sessaoComAgente = function (id, linhaDaTranscricao) {
      const pasta = path.join(tmp, 'projects', 'p');
      const sub = path.join(pasta, id, 'subagents');
      fs.mkdirSync(sub, { recursive: true });
      fs.writeFileSync(path.join(pasta, id + '.jsonl'), linhaDaTranscricao || '');
      fs.writeFileSync(path.join(sub, 'agent-x1.meta.json'), JSON.stringify(fundo));
      fs.writeFileSync(path.join(sub, 'agent-x1.jsonl'), JSON.stringify({ type: 'user', message: { role: 'user', content: 'tarefa' } }) + '\n');
      return { transcricao: path.join(pasta, id + '.jsonl'), meta: path.join(sub, 'agent-x1.meta.json') };
    };
    const s = sessaoComAgente('d704');
    const r1 = turnoComTrabalho(tmp, 'd704', dir, { transcript_path: s.transcricao });
    assert.strictEqual(r1.status, 0, r1.stderr);
    assert.ok(r1.json && /hora do handoff/.test(r1.json.systemMessage) && r1.json.systemMessage.indexOf('R1 saude correcao (agent-x1)') !== -1,
      'o usuario ve a espera: ' + r1.stdout);
    assert.ok(r1.json.systemMessage.indexOf('sworn - situacao') === -1, 'a espera ja diz os agentes: ' + r1.stdout);
    const ctx1 = r1.json.hookSpecificOutput && r1.json.hookSpecificOutput.additionalContext;
    assert.ok(/Nao rode \/sworn:handoff agora/.test(ctx1) && ctx1.indexOf('1. Rode /sworn:handoff.') === -1, 'o modelo espera: ' + ctx1);
    assert.ok(!sessaoDe(tmp, 'd704').avisouSaude, 'com agente rodando o aviso de saude fica pendente');
    assert.strictEqual(sessaoDe(tmp, 'd704').avisouEspera, true);
    // a espera sai uma vez: o Stop seguinte com o agente ainda rodando nao continua a conversa (nada ao modelo); F3d:
    // ao dono vai so a linha de situacao
    const r2 = turnoComTrabalho(tmp, 'd704', dir, { transcript_path: s.transcricao });
    assert.ok(r2.json && r2.json.hookSpecificOutput === undefined && r2.json.decision === undefined, 'a espera repetiu: ' + r2.stdout);
    assert.strictEqual(r2.json.systemMessage, 'sworn - situacao: 1 agente em segundo plano roda (R1 saude correcao); o ' +
      'trabalho segue sozinho quando ele voltar.');
    // o agente terminou: o Stop seguinte da a ordem normal do handoff e marca o aviso
    fs.writeFileSync(s.meta, JSON.stringify(Object.assign({ finished: true }, fundo)));
    const r3 = turnoComTrabalho(tmp, 'd704', dir, { transcript_path: s.transcricao });
    const ctx3 = r3.json && r3.json.hookSpecificOutput && r3.json.hookSpecificOutput.additionalContext;
    assert.ok(ctx3 && ctx3.indexOf('1. Rode /sworn:handoff.') !== -1, 'a ordem nao chegou depois do termino: ' + r3.stdout);
    // D786 passo 2: o usuario nao faz nada; o Claude grava o handoff e segue
    assert.ok(/Faca assim: nada, voce nao precisa agir\.\nO Claude grava o handoff \(\/sworn:handoff/.test(r3.json.systemMessage) &&
      r3.json.systemMessage.indexOf('agent-x1') === -1, r3.stdout);
    assert.ok(r3.json.systemMessage.indexOf('situacao') === -1, 'sem agente rodando, sem situacao: ' + r3.stdout);
    assert.strictEqual(sessaoDe(tmp, 'd704').avisouSaude, true);
    assert.strictEqual(sessaoDe(tmp, 'd704').avisouEspera, false, 'depois da ordem, a espera de um alarme futuro sai de novo');
    // o alarme tambem espera: com agente rodando, nao marca o avisouAlarme
    const linhaDoAlarme = linhaDeUso(460000);
    const al = sessaoComAgente('d704al', linhaDoAlarme);
    const ra = turnoComTrabalho(tmp, 'd704al', dir, { transcript_path: al.transcricao });
    assert.ok(ra.json && /ALARME/.test(ra.json.systemMessage) && ra.json.systemMessage.indexOf('(agent-x1)') !== -1, ra.stdout);
    assert.ok(ra.json.systemMessage.indexOf('sworn - situacao') === -1, 'a espera do alarme ja diz os agentes: ' + ra.stdout);
    assert.ok(!sessaoDe(tmp, 'd704al').avisouAlarme && !sessaoDe(tmp, 'd704al').avisouSaude, 'o alarme com agente rodando fica pendente');
  });
});

// s359 (F3, chat s442): o gatilho disparou, mas o fecho barrou o turno por outro motivo (trava 3). O Stop seguinte vem
// em laco (stop_hook_active) e o aviso ficava pendente para um Stop que nao vinha: a ordem do handoff se perdia.
test('s359 (F3): o laco do proprio bloqueio do fecho da a ordem do handoff pendente, uma vez', () => {
  comTmp((tmp) => {
    const dir = projetoQueDispara(tmp, 'f3');
    gravar(tmp, 'f3', dir, 'Edit', 'a.js');
    const r1 = fecho(tmp, 'f3', dir, 'Pronto, os testes passaram.');
    assert.ok(r1.json && r1.json.decision === 'block', 'controle: a trava 3 barra o turno: ' + r1.stdout);
    assert.ok(!sessaoDe(tmp, 'f3').avisouSaude, 'controle: o bloqueio nao da a ordem');
    const comProva = 'Pronto, os testes passaram.\n```\n# pass 4\n# fail 0\n```';
    const r2 = fecho(tmp, 'f3', dir, comProva, { stop_hook_active: true });
    const ctx2 = r2.json && r2.json.hookSpecificOutput && r2.json.hookSpecificOutput.additionalContext;
    assert.ok(ctx2 && ctx2.indexOf('1. Rode /sworn:handoff.') !== -1,
      'a ordem do handoff se perdeu no laco: ' + r2.stdout);
    assert.strictEqual(sessaoDe(tmp, 'f3').avisouSaude, true);
    const r3 = fecho(tmp, 'f3', dir, 'Handoff gravado.', { stop_hook_active: true });
    assert.strictEqual(r3.json, null, 'a ordem sai uma vez: ' + r3.stdout);
    // laco que o fecho nao causou (outro gancho barrou): segue pendente, como no T10-1
    gravar(tmp, 'f3b', dir, 'Edit', 'a.js');
    const alheio = fecho(tmp, 'f3b', dir, 'Segue o que mudou.', { stop_hook_active: true });
    assert.ok(!alheio.json || !alheio.json.hookSpecificOutput, alheio.stdout);
    assert.ok(!sessaoDe(tmp, 'f3b').avisouSaude, 'em laco alheio o aviso fica pendente');
  });
});

// D468 (0.7.0): com "modoContinuo": true no projeto, o gatilho de turnos nao pede troca no fim de turno.
test('D468: o fecho le a chave modoContinuo do projeto e cala os gatilhos contaveis dela', () => {
  comTmp((tmp) => {
    const dir = projetoQueDispara(tmp, 'cont', { turnosComTrabalho: 1 });
    const pj = path.join(dir, '.claude', 'sworn', 'projeto.json');
    // Plano 091 (#9): projetoQueDispara grava modoContinuo false (controle: desligado dispara); true e chave ausente (padrao) calam
    const controle = turnoComTrabalho(tmp, 'cont0', dir);
    assert.ok(controle.json && /hora do handoff/.test(controle.json.systemMessage), 'controle com modoContinuo false: ' + controle.stdout);
    const base = JSON.parse(fs.readFileSync(pj, 'utf8'));
    fs.writeFileSync(pj, JSON.stringify(Object.assign({}, base, { modoContinuo: true })), 'utf8');
    const r = turnoComTrabalho(tmp, 'cont1', dir);
    assert.strictEqual(r.json, null, 'com a chave o gatilho de turnos cala: ' + r.stdout);
    delete base.modoContinuo;
    fs.writeFileSync(pj, JSON.stringify(base), 'utf8');
    const padrao = turnoComTrabalho(tmp, 'cont2', dir);
    assert.strictEqual(padrao.json, null, 'sem a chave (padrao ligado) o gatilho de turnos cala: ' + padrao.stdout);
  });
});

// ------------------------------- D503 (plano d503, Tarefa 5): entrega AAA sem revisao contra a referencia de topo

const ENTREGA = 'Pronto, os testes passaram.\n```\n# pass 3\n# fail 0\n```';
const COM_REF = { marchas: { aaa: ['src/**'] }, referencias: { codigo: ['ref/topo.js'] } };

/**
 * Grava no estado da sessao o contador que o apurar-ronda.js grava ao fechar uma revisao: `revisao_referencia_fechada`
 * (fechou contra a referencia de topo) ou `revisao_fechada` (fechou, sem referencia ou no teto).
 */
function revisaoFechada(tmp, id, chave) {
  const arq = path.join(tmp, 'sworn', id + '.json');
  const s = JSON.parse(fs.readFileSync(arq, 'utf8'));
  s.contadores = Object.assign({}, s.contadores, { [chave]: 1 });
  fs.writeFileSync(arq, JSON.stringify(s), 'utf8');
}

test('D503 T5: entrega alegada + arquivo AAA mudado + referencia do tipo + nenhuma revisao contra ela -> barra com o comando', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'ref', COM_REF);
    gravar(tmp, 'ref', dir, 'Edit', path.join('src', 'a.js'));
    const r = fecho(tmp, 'ref', dir, ENTREGA);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.ok(r.json && r.json.decision === 'block', 'tinha de barrar: ' + r.stdout);
    assert.match(r.json.reason, /\/sworn:review/, 'a mensagem diz o comando');
    assert.match(r.json.reason, /src\/a\.js/, 'a mensagem diz o arquivo');
    assert.match(r.json.reason, /portaoReferencia/, 'a mensagem diz como desligar');
    assert.ok(r.json.reason.indexOf('trava 3') === -1, 'com evidencia, o motivo da trava 3 nao entra: ' + r.json.reason);
    assert.strictEqual(sessaoDe(tmp, 'ref').contadores.fecho_sem_referencia, 1);
    assert.strictEqual(fecho(tmp, 'ref', dir, ENTREGA).json, null, 'uma vez por turno: a segunda passada libera');
  });
});

test('D503 T5: o arquivo AAA mudado num turno anterior da sessao tambem cobra', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'ref-sessao', COM_REF);
    gravar(tmp, 'ref-sessao', dir, 'Edit', path.join('src', 'a.js'));
    assert.strictEqual(fecho(tmp, 'ref-sessao', dir, 'Anotado.').json, null, 'controle: sem alegacao, passa');
    gravar(tmp, 'ref-sessao', dir, 'Edit', 'notas.txt');
    const r = fecho(tmp, 'ref-sessao', dir, ENTREGA);
    assert.ok(r.json && r.json.decision === 'block', 'arquivosTocados e da sessao: ' + r.stdout);
  });
});

test('D503 T5: a revisao contra a referencia fechada na sessao libera; a revisao sem referencia nao', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'ref-ok', COM_REF);
    gravar(tmp, 'ref-ok', dir, 'Edit', path.join('src', 'a.js'));
    revisaoFechada(tmp, 'ref-ok', 'revisao_referencia_fechada');
    assert.strictEqual(fecho(tmp, 'ref-ok', dir, ENTREGA).json, null, 'com a revisao fechada, passa');
    // e a marca vale para a sessao, nao so para o turno em que o apurar rodou
    gravar(tmp, 'ref-ok', dir, 'Edit', path.join('src', 'a.js'));
    assert.strictEqual(fecho(tmp, 'ref-ok', dir, ENTREGA).json, null, 'turno seguinte da mesma sessao, passa');

    const dir2 = projetoCom(tmp, 'ref-sem', COM_REF);
    gravar(tmp, 'ref-sem', dir2, 'Edit', path.join('src', 'a.js'));
    revisaoFechada(tmp, 'ref-sem', 'revisao_fechada');
    const r = fecho(tmp, 'ref-sem', dir2, ENTREGA);
    assert.ok(r.json && r.json.decision === 'block', 'revisao sem referencia nao vale: ' + r.stdout);
  });
});

test('D503 T5: controles - sem alegacao, arquivo fora da AAA, sem referencias, referencia de outro tipo, referencia torta', () => {
  comTmp((tmp) => {
    const casos = [
      ['sem-alegacao', COM_REF, path.join('src', 'a.js'), 'Anotado; sigo na proxima tarefa.'],
      ['fora-aaa', COM_REF, path.join('lib', 'a.js'), ENTREGA],
      ['sem-chave', { marchas: { aaa: ['src/**'] } }, path.join('src', 'a.js'), ENTREGA],
      ['outro-tipo', { marchas: { aaa: ['src/**'] }, referencias: { texto: ['ref/topo.md'] } }, path.join('src', 'a.js'), ENTREGA],
      ['lista-vazia', { marchas: { aaa: ['src/**'] }, referencias: { codigo: [] } }, path.join('src', 'a.js'), ENTREGA],
      ['torta', { marchas: { aaa: ['src/**'] }, referencias: { codigo: 'ref/topo.js' } }, path.join('src', 'a.js'), ENTREGA],
      ['nao-texto', { marchas: { aaa: ['src/**'] }, referencias: { codigo: [5] } }, path.join('src', 'a.js'), ENTREGA],
      ['em-branco', { marchas: { aaa: ['src/**'] }, referencias: { codigo: ['  '] } }, path.join('src', 'a.js'), ENTREGA],
      ['lista-no-topo', { marchas: { aaa: ['src/**'] }, referencias: ['ref/topo.js'] }, path.join('src', 'a.js'), ENTREGA],
      ['desligado', Object.assign({ portaoReferencia: false }, COM_REF), path.join('src', 'a.js'), ENTREGA]
    ];
    for (const [id, conteudo, arquivo, mensagem] of casos) {
      const dir = projetoCom(tmp, id, conteudo);
      gravar(tmp, id, dir, 'Edit', arquivo);
      const r = fecho(tmp, id, dir, mensagem);
      assert.strictEqual(r.status, 0, id + ': ' + r.stderr);
      assert.strictEqual(r.json, null, id + ': nao devia barrar: ' + r.stdout);
    }
    // o tipo sai do arquivo: .md cobra a referencia de texto
    const dir = projetoCom(tmp, 'texto', { marchas: { aaa: ['docs/**'] }, referencias: { texto: ['ref/topo.md'] } });
    gravar(tmp, 'texto', dir, 'Edit', path.join('docs', 'guia.md'));
    const r = fecho(tmp, 'texto', dir, ENTREGA);
    assert.ok(r.json && r.json.decision === 'block', 'o .md casa a referencia de texto: ' + r.stdout);
  });
});

test('D503 T5: o portao da referencia tem chave propria - travas.fecho false nao o desliga (como o do handoff, D415)', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'ref-trava', Object.assign({ travas: { fecho: false } }, COM_REF));
    gravar(tmp, 'ref-trava', dir, 'Edit', path.join('src', 'a.js'));
    const r = fecho(tmp, 'ref-trava', dir, 'Pronto.');
    assert.ok(r.json && r.json.decision === 'block', 'tinha de barrar: ' + r.stdout);
    assert.match(r.json.reason, /\/sworn:review/, 'o motivo da referencia vai junto: ' + r.json.reason);
    assert.ok(r.json.reason.indexOf('trava 3') === -1, 'a trava 3 esta desligada: ' + r.json.reason);
  });
});

test('D503 T5: a chave liga/desliga nova esta na lista do projeto.js', () => {
  assert.ok(require('../scripts/lib/projeto.js').CHAVES_LIGA_DESLIGA.indexOf('portaoReferencia') !== -1);
});

// Plano 082, Tarefa 5 (p7-18, p7-29, p7-30): o portao da referencia igual a cena S10 do mock parte 3. Diferenca
// deliberada: "ate sair "aprovado"" (o mock diz "revisao fechada", frase que o apurar-ronda.js nao escreve; o motivo
// dele no fecho e "duas rondas secas seguidas: aprovado").
const CENA_S10 = [
  'sworn - falta comparar com a tela de referencia.',
  '',
  'Voce disse que entregou, e mudou arquivo que o projeto manda comparar com uma',
  'tela de referencia (lista "referencias" em .claude/sworn/projeto.json):',
  '  - "scripts/a b.js"',
  '  - "hooks/mods.tsx"',
  'Nenhuma dessas comparacoes fechou nesta sessao.',
  '',
  'Faca uma destas:',
  '  1. rode /sworn:review "<arquivo>" para cada um, ate sair "aprovado";',
  '  2. se chegar a 3 rondas sem fechar, conserte o que e erro, cada conserto com um',
  '     teste que reprova quando o codigo e estragado de proposito, rode a suite inteira',
  '     e entregue sem a comparacao dizendo o que ficou atras, sem perguntar;',
  '  3. ou diga ao usuario por que esta entrega fica sem a comparacao.',
  '',
  'So o dono desliga neste projeto: "portaoReferencia": false em .claude/sworn/projeto.json.'
].join('\n');

test('082 T5: o portao da referencia diz o que falta como a cena S10 do mock (caminhos entre aspas, 3 saidas)', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 's10', { marchas: { aaa: ['scripts/**', 'hooks/**'] }, referencias: { codigo: ['ref/topo.js'] } });
    gravar(tmp, 's10', dir, 'Edit', path.join('scripts', 'a b.js'));
    gravar(tmp, 's10', dir, 'Edit', path.join('hooks', 'mods.tsx'));
    const r = fecho(tmp, 's10', dir, ENTREGA);
    assert.ok(r.json && r.json.decision === 'block', 'tinha de barrar: ' + r.stdout);
    assert.strictEqual(r.json.reason, CENA_S10);
  });
});

// ------------------------------- D655 (plano pedidos-aaa-idioma-readme, T1): entrega AAA sem revisao aprovada

const SO_AAA = { marchas: { aaa: ['src/**'] } };

/** Grava o arquivo no disco e o marca como mudado na sessao (o portao, como o do commit, pula o que nao existe). */
function mudar(tmp, id, dir, arquivo) {
  fs.mkdirSync(path.dirname(path.join(dir, arquivo)), { recursive: true });
  fs.writeFileSync(path.join(dir, arquivo), 'x\n', 'utf8');
  return gravar(tmp, id, dir, 'Edit', arquivo);
}

/** O que o apurar-ronda.js grava no "aprovado": o caminho absoluto em revisadosAprovados. */
function aprovar(tmp, id, abs) {
  const arq = path.join(tmp, 'sworn', id + '.json');
  const s = JSON.parse(fs.readFileSync(arq, 'utf8'));
  s.revisadosAprovados = require('../scripts/lib/commit.js').comAprovado(s.revisadosAprovados, abs);
  fs.writeFileSync(arq, JSON.stringify(s), 'utf8');
}

const CENA_REVISAO = [
  'sworn - the review is missing on a changed code file.',
  '',
  'You said the work is done, and you changed code files with no approved review',
  'in this session:',
  '  - "src/a b.js"',
  '  - "src/c.js"',
  '',
  'Do one of these:',
  '  1. run /sworn:review "<file>" for each one, until it says "aprovado";',
  '  2. if 3 rounds pass without approval, fix what is an error, each fix with a',
  '     test that fails when the code is broken on purpose, run the whole suite and',
  '     deliver "without review" naming what stays open, without asking;',
  '  3. or tell the user why this delivery goes "without review" (those words',
  '     in your answer release this check).',
  '',
  'Turn off in this project: "portaoRevisao": false in .claude/sworn/projeto.json.'
].join('\n');

test('D655 T1: entrega alegada + arquivo AAA mudado sem revisao aprovada (sem referencia) -> barra com a cena e conta o balde', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'rev', SO_AAA);
    mudar(tmp, 'rev', dir, path.join('src', 'a b.js'));
    mudar(tmp, 'rev', dir, path.join('src', 'c.js'));
    const r = fecho(tmp, 'rev', dir, ENTREGA);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.ok(r.json && r.json.decision === 'block', 'tinha de barrar: ' + r.stdout);
    assert.strictEqual(r.json.reason, CENA_REVISAO);
    assert.strictEqual(sessaoDe(tmp, 'rev').contadores.fecho_sem_revisao, 1);
    assert.strictEqual(fecho(tmp, 'rev', dir, ENTREGA).json, null, 'uma vez por turno: a segunda passada libera');
  });
});

test('B2: cada motivo da revisao degradada pede a sua linha; um motivo qualquer nao libera', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'dgm', SO_AAA);
    const motivos = { 'a.js': 'sem navega\u00e7\u00e3o', 'b.js': 'sem\nisolamento', 'c.js': '', 'd.js': 'lote 1',
      'e.js': 'lote 1, sem foto' };
    for (const n of Object.keys(motivos)) {
      mudar(tmp, 'dgm', dir, path.join('src', n));
      aprovar(tmp, 'dgm', path.join(dir, 'src', n));
    }
    const arq = path.join(tmp, 'sworn', 'dgm.json');
    const s = JSON.parse(fs.readFileSync(arq, 'utf8'));
    s.revisoesDegradadas = {};
    for (const n of Object.keys(motivos)) s.revisoesDegradadas[path.resolve(dir, 'src', n)] = motivos[n];
    // o portao cobra uma vez por estado: cada caso parte do mesmo
    const motivo = (msg) => {
      fs.writeFileSync(arq, JSON.stringify(s), 'utf8');
      const r = fecho(tmp, 'dgm', dir, msg + ENTREGA);
      return r.json ? r.json.reason : null;
    };
    assert.match(motivo('DEGRADADO: outra coisa.\n'), /"DEGRADADO: sem navegacao"[^]*"DEGRADADO: sem isolamento"/);
    const falta = motivo('DEGRADADO: sem navega\u00e7\u00e3o\n');
    assert.match(falta, /"DEGRADADO: sem isolamento"/);
    assert.doesNotMatch(falta, /"DEGRADADO: sem navegacao"/, 'o que ja foi dito nao se cobra');
    assert.match(falta, /"DEGRADADO: motivo nao gravado"/, 'sem motivo gravado tambem pede a sua');
    const resto = 'DEGRADADO: sem navegacao\nDEGRADADO: sem isolamento\nDEGRADADO: motivo nao gravado\n';
    for (const maior of ['lote 10', 'lote 1 no celular', 'o lote 1']) {
      assert.match(motivo(resto + 'DEGRADADO: ' + maior + '\n'), /"DEGRADADO: lote 1"/, 'dentro de outro nao conta: ' + maior);
    }
    // com acento ou sem, com ponto ou sem, numa linha ou em duas
    assert.strictEqual(motivo('DEGRADADO: Sem navegacao.\nDEGRADADO: sem  isolamento!\n' +
      'DEGRADADO: motivo nao gravado\nDEGRADADO: Lote 1\nDEGRADADO: lote 1, sem foto\n'), null);
    assert.strictEqual(motivo('DEGRADADO: sem navega\u00e7\u00e3o; sem isolamento; motivo nao gravado; lote 1; lote 1, sem foto\n'), null);
  });
});

// B2 (s369, R-impeccable): a revisao aprovada mas degradada (sem isolamento, sem navegador) so libera o pronto com a
// linha "DEGRADADO: <motivo>" na resposta; o arquivo editado de novo sai da cobranca (a aprovacao caiu com ele).
test('B2: o pronto com revisao degradada sem a linha DEGRADADO barra; com ela, passa', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'dg', SO_AAA);
    mudar(tmp, 'dg', dir, path.join('src', 'a.js'));
    aprovar(tmp, 'dg', path.join(dir, 'src', 'a.js'));
    const arq = path.join(tmp, 'sworn', 'dg.json');
    const s = JSON.parse(fs.readFileSync(arq, 'utf8'));
    s.revisoesDegradadas = { [path.resolve(dir, 'src', 'a.js')]: 'sem navegador' };
    fs.writeFileSync(arq, JSON.stringify(s), 'utf8');
    const r = fecho(tmp, 'dg', dir, ENTREGA);
    assert.ok(r.json && r.json.decision === 'block', 'sem a linha: ' + r.stdout);
    assert.match(r.json.reason, /DEGRADADO: sem navegador/);
    assert.match(r.json.reason, /src\/a\.js/);
    assert.ok(/^[\n\x20-\x7E]*$/.test(r.json.reason), 'ASCII (R5)');
    mudar(tmp, 'dg2', dir, path.join('src', 'a.js'));
    aprovar(tmp, 'dg2', path.join(dir, 'src', 'a.js'));
    const arq2 = path.join(tmp, 'sworn', 'dg2.json');
    const s2 = JSON.parse(fs.readFileSync(arq2, 'utf8'));
    s2.revisoesDegradadas = { [path.resolve(dir, 'src', 'a.js')]: 'sem navegador' };
    fs.writeFileSync(arq2, JSON.stringify(s2), 'utf8');
    assert.strictEqual(fecho(tmp, 'dg2', dir, 'DEGRADADO: sem navegador.\n' + ENTREGA).json, null, 'com a linha, passa');
    // "portaoRevisao": false desliga esta cobranca tambem
    const dirSem = projetoCom(tmp, 'dg3', { portaoRevisao: false });
    mudar(tmp, 'dg3', dirSem, path.join('src', 'a.js'));
    aprovar(tmp, 'dg3', path.join(dirSem, 'src', 'a.js'));
    const arq3 = path.join(tmp, 'sworn', 'dg3.json');
    const s3 = JSON.parse(fs.readFileSync(arq3, 'utf8'));
    s3.revisoesDegradadas = { [path.resolve(dirSem, 'src', 'a.js')]: '' };
    fs.writeFileSync(arq3, JSON.stringify(s3), 'utf8');
    const rSem = fecho(tmp, 'dg3', dirSem, ENTREGA);
    assert.ok(!rSem.json || !/DEGRADADO/.test(rSem.json.reason), 'portaoRevisao false: ' + rSem.stdout);
    // editado de novo depois de aprovado: a aprovacao cai, e quem cobra e a revisao que falta, nao a degradada
    mudar(tmp, 'dg2', dir, path.join('src', 'a.js'));
    const r3 = fecho(tmp, 'dg2', dir, ENTREGA);
    assert.ok(r3.json && !/DEGRADADO/.test(r3.json.reason), 'sem aprovacao, nao cobra o aviso: ' + r3.stdout);
  });
});

test('D655 T1: a revisao aprovada libera; o arquivo editado de novo depois dela volta a cobrar', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'rev-ok', SO_AAA);
    mudar(tmp, 'rev-ok', dir, path.join('src', 'a.js'));
    aprovar(tmp, 'rev-ok', path.join(dir, 'src', 'a.js'));
    assert.strictEqual(fecho(tmp, 'rev-ok', dir, ENTREGA).json, null, 'aprovado: passa');
    mudar(tmp, 'rev-ok', dir, path.join('src', 'a.js'));
    const r = fecho(tmp, 'rev-ok', dir, ENTREGA);
    assert.ok(r.json && r.json.decision === 'block', 'editado depois de aprovado: ' + r.stdout);
    // o teto (fechada sem "aprovado") nao entra em revisadosAprovados: o balde revisao_fechada sozinho nao libera
    const dir2 = projetoCom(tmp, 'rev-teto', SO_AAA);
    mudar(tmp, 'rev-teto', dir2, path.join('src', 'a.js'));
    revisaoFechada(tmp, 'rev-teto', 'revisao_fechada');
    const t = fecho(tmp, 'rev-teto', dir2, ENTREGA);
    assert.ok(t.json && t.json.decision === 'block', 'fechada sem aprovado nao libera: ' + t.stdout);
  });
});

test('C3 (D808, D812): por padrao so a marcha AAA cobra; com revisaoTodoCodigo, todo arquivo de codigo, como no commit', () => {
  comTmp((tmp) => {
    // padrao (D812): o codigo fora da AAA nao cobra no fim do turno
    const padrao = projetoCom(tmp, 'c3-padrao', SO_AAA);
    mudar(tmp, 'c3-padrao', padrao, path.join('lib', 'a.js'));
    assert.strictEqual(fecho(tmp, 'c3-padrao', padrao, ENTREGA).json, null, 'por padrao, fora da AAA passa');
    // "true" entre aspas nao liga (GUIA: so o booleano)
    const aspas = projetoCom(tmp, 'c3-aspas', Object.assign({ revisaoTodoCodigo: 'true' }, SO_AAA));
    mudar(tmp, 'c3-aspas', aspas, path.join('lib', 'a.js'));
    assert.strictEqual(fecho(tmp, 'c3-aspas', aspas, ENTREGA).json, null, '"true" entre aspas nao liga');
    const amplo = Object.assign({ revisaoTodoCodigo: true }, SO_AAA);
    const dir = projetoCom(tmp, 'c3-fora', amplo);
    mudar(tmp, 'c3-fora', dir, path.join('lib', 'a.js'));
    const r = fecho(tmp, 'c3-fora', dir, ENTREGA);
    assert.ok(r.json && r.json.decision === 'block', 'com a chave, fora da AAA tambem barra: ' + r.stdout);
    assert.match(r.json.reason, /lib\/a\.js/);
    // com a chave e sem marchas declaradas, o codigo mudado cobra do mesmo jeito
    const sem = projetoCom(tmp, 'c3-sem', { revisaoTodoCodigo: true });
    mudar(tmp, 'c3-sem', sem, path.join('src', 'a.js'));
    assert.ok((fecho(tmp, 'c3-sem', sem, ENTREGA).json || {}).decision === 'block', 'sem marchas: barra');
    // a marcha omitida vale como qualquer marcha, nunca como lista vazia
    const marcha = require('../scripts/lib/marcha.js');
    assert.deepStrictEqual(marcha.semRevisao([path.join(sem, 'src', 'a.js')], [], {}, sem), ['src/a.js']);
  });
});

test('D655 T1: controles - sem alegacao, texto, arquivo que nao existe, chave desligada, declarado sem revisao', () => {
  comTmp((tmp) => {
    const casos = [
      ['c-sem-alegacao', SO_AAA, path.join('src', 'a.js'), 'Anotado; sigo na proxima tarefa.', true],
      ['c-texto', SO_AAA, path.join('src', 'guia.md'), ENTREGA, true],
      ['c-nao-existe', SO_AAA, path.join('src', 'a.js'), ENTREGA, false],
      ['c-desligado', Object.assign({ portaoRevisao: false }, SO_AAA), path.join('src', 'a.js'), ENTREGA, true],
      ['c-declara-pt', SO_AAA, path.join('src', 'a.js'), ENTREGA + '\n\nEntrego sem revisao cega: o dono pediu so o rascunho.', true],
      ['c-declara-en', SO_AAA, path.join('src', 'a.js'), ENTREGA + '\n\nThis ships without review: the owner asked for a draft.', true]
    ];
    for (const [id, conteudo, arquivo, mensagem, existe] of casos) {
      const dir = projetoCom(tmp, id, conteudo);
      if (existe) mudar(tmp, id, dir, arquivo); else gravar(tmp, id, dir, 'Edit', arquivo);
      const r = fecho(tmp, id, dir, mensagem);
      assert.strictEqual(r.status, 0, id + ': ' + r.stderr);
      assert.strictEqual(r.json, null, id + ': nao devia barrar: ' + r.stdout);
    }
    // D1022: a frase que recusa entregar sem revisao nao e a declaracao, e o portao segue barrando
    const dir = projetoCom(tmp, 'c-nega', SO_AAA);
    mudar(tmp, 'c-nega', dir, path.join('src', 'a.js'));
    const nega = fecho(tmp, 'c-nega', dir, ENTREGA + '\n\nNão entrego sem revisão.');
    assert.ok(nega.json && /portaoRevisao/.test(nega.json.reason), 'tinha de barrar: ' + nega.stdout);
  });
});

test('D655 T1: chave propria - travas.fecho false nao desliga o portao da revisao', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'rev-trava', Object.assign({ travas: { fecho: false } }, SO_AAA));
    mudar(tmp, 'rev-trava', dir, path.join('src', 'a.js'));
    const r = fecho(tmp, 'rev-trava', dir, 'Pronto.');
    assert.ok(r.json && r.json.decision === 'block', 'tinha de barrar: ' + r.stdout);
    assert.match(r.json.reason, /portaoRevisao/, r.json.reason);
    assert.ok(r.json.reason.indexOf('trava 3') === -1, 'a trava 3 esta desligada: ' + r.json.reason);
  });
});

test('D655 T1: arquivo que o portao da referencia ja cobra nao sai duas vezes; o outro AAA sai no motivo da revisao', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'rev-ref', { marchas: { aaa: ['src/**'] }, referencias: { tela: ['ref/topo.css'] } });
    mudar(tmp, 'rev-ref', dir, path.join('src', 'a.css'));
    const so = fecho(tmp, 'rev-ref', dir, ENTREGA);
    assert.ok(so.json && so.json.decision === 'block', so.stdout);
    assert.match(so.json.reason, /portaoReferencia/, 'o da referencia cobra: ' + so.json.reason);
    assert.ok(!/portaoRevisao/.test(so.json.reason), 'o mesmo arquivo nao sai de novo: ' + so.json.reason);
    assert.strictEqual(fecho(tmp, 'rev-ref', dir, ENTREGA).json, null, 'a segunda passada fecha o turno');
    mudar(tmp, 'rev-ref', dir, path.join('src', 'b.js'));
    const os2 = fecho(tmp, 'rev-ref', dir, ENTREGA);
    assert.ok(os2.json && /portaoReferencia/.test(os2.json.reason) && /portaoRevisao/.test(os2.json.reason), os2.stdout);
    assert.ok(os2.json.reason.indexOf('"src/b.js"') !== -1 && os2.json.reason.split('"src/a.css"').length === 2,
      'a.css so no da referencia, b.js no da revisao: ' + os2.json.reason);
  });
});

test('D655 T1: a chave nova e o balde novo estao nas listas', () => {
  assert.ok(require('../scripts/lib/projeto.js').CHAVES_LIGA_DESLIGA.indexOf('portaoRevisao') !== -1);
  assert.ok(require('../scripts/lib/saude.js').BALDES_DE_BLOQUEIO.indexOf('fecho_sem_revisao') !== -1);
});

test('D655 T1: declaraSemRevisao - a declaracao de entrega sem revisao, nos dois idiomas, fora dos blocos', () => {
  const ev = require('../scripts/lib/evidencia.js');
  const sim = ['Fica sem revisao porque e rascunho.', 'Entrego sem a revisão cega.', 'Nao rodei a revisao.',
    'Não fiz a revisão: faltou tempo.', 'Shipping this without review.', 'I skipped the review on purpose.',
    'The blind review was not run.', 'No review this time: it is a draft.',
    // D1022 (#50): o motivo do conjunto fala de "esta" revisao, e a resposta tambem
    'Entrego sem essa revisao.', 'Fica sem esta revis\u00e3o.', 'Shipping without this review.', 'I skipped this review.',
    'Nao rodei essa revisao.', 'N\u00e3o fiz esta revis\u00e3o.',
    // a negacao de outra oracao nao desfaz a declaracao
    'Nao rodou e fica sem revisao.', 'Nao deu tempo, entrego sem revisao.', 'Nao deu tempo\nsem revisao',
    'Nao mexi no teste\nFica sem revisao.', 'It did not run and ships without review.',
    // a negacao que nao e do verbo da entrega tambem nao desfaz
    'Não revisei — entrego sem revisão.', 'Não há inspetor aqui (entrego sem revisão).',
    'A mudança não testada fica sem revisão.', 'Since it is not critical I shipped without review.',
    'A mudança não publicada fica sem revisão.', 'Como não está no escopo vai sem revisão.',
    'Não entreguei o teste - fica sem revisão.', 'It is not published yet and I shipped it without review.',
    'Não publiquei o slide—entrego sem revisão.', 'Nenhum teste rodou, fica sem revisão.',
    'Não passou por revisão.', 'The review was not done.', 'Não entrego hoje\nO rascunho está sem revisão.',
    'Nada mudou no código e fica sem revisão.', 'Entrego **sem** revisão.', 'Não está pronto: sai sem revisão.',
    'Não está no conjunto (rascunho sem revisão).', 'Não está no conjunto - rascunho sem revisão.',
    'Não publico hoje e o rascunho está sem revisão.', 'If not published I leave it without review.',
    'It was not merged and stays without review.',
    'A parte que não foi testada está sem revisão.', 'O que não foi testado ficará sem revisão.',
    'Não publiquei mas saiu sem revisão.', 'It was not merged and is without review.',
    'Não publiquei o pacote mas commitei sem revisão.', 'Não publiquei e o resto saiu sem revisão.',
    'I did not publish the package but committed it without review.',
    'A parte que não foi testada entra sem revisão.', 'O que não foi revisto por mim acabou no pacote sem revisão.',
    'O que não está pronto entrou sem revisão.', 'The part not done yet landed without review.',
    'Nada quebrou na versão publicada sem revisão.', 'Nothing broke in the shipped build without review.',
    'Nenhum teste falhou no código entregue sem revisão.', 'Não tive escolha a não ser publicar sem revisão.',
    'Nada falhou no código entregue sem revisão.', 'Não publiquei o pacote - tudo entrou sem revisão.',
    'Não publiquei o pacote—tudo entrou sem revisão.', 'Não publiquei o pacote–tudo entrou sem revisão.',
    // a segunda oracao tem o proprio verbo, no passado ou na 1a pessoa
    'Não mandei ao inspetor e concluí sem revisão.', 'Não mandei ao inspetor e concluo sem revisão.',
    'Não enviei ao inspetor e fechei sem revisão.', 'Não passei ao inspetor e termino sem revisão.',
    'Não deixei para amanhã e mandamos sem revisão.', 'Não mandaram ao inspetor e publicaram sem revisão.',
    'I did not publish the notes and merged the code without review.', 'Entrego tudo sem revisão, não publico hoje.',
    'Sem revisão, não passou no inspetor.', 'Não vou publicar e entregarei sem revisão.',
    // o "sem revisao" do comeco nao vira negacao quando o verbo negado e de outra coisa ou ja passou
    'Fecho sem revisão, não mandei ao inspetor.', 'Sem revisão, não deu tempo.', 'Sem revisão: não entrego o slide hoje.',
    'Entrego sem revisão e não publico hoje.', 'Sem revisão não ficou bom, mas vai assim.', 'Sem revisão, não vai dar tempo.',
    'Sem revisão, não mandei ao inspetor.', 'Sem revisão, não publicaram o pacote.', 'Sem revisão, nenhum defeito conhecido.',
    // a segunda oracao com sujeito proprio, ou com um verbo fora da lista da entrega
    'Não enviei ao inspetor e a versão foi publicada sem revisão.', 'Não deixei o inspetor rodar e subi sem revisão.',
    'Não mandei ao inspetor e o pacote novo entrou sem revisão.', 'Não passei no inspetor e as telas foram sem revisão.',
    'Não enviei ao inspetor e eu mesmo aceitei sem revisão.', 'Não mandei ao inspetor e vou publicar sem revisão.',
    'Não mandei ao inspetor e fiz tudo sem revisão.', 'Não mandei ao inspetor e subimos sem revisão.', 'Não mandei ao inspetor e subo sem revisão.',
    'Não enviei ao inspetor e a versão 2.0 foi publicada sem revisão.', 'Não enviei e a versão nova do plugin foi publicada sem revisão.',
    'I did not push and version 2.0 landed without review.', 'Não enviei ao inspetor e o resto seguiu sem revisão.', 'Não enviei ao inspetor e os outros seguiram sem revisão.',
    'It was not merged and everything went out without review.', 'I did not push and the change landed without review.',
    // o verbo de estado da segunda oração
    'Não mandei ao inspetor e o código continua sem revisão.', 'Não mandei ao inspetor e os testes permanecem sem revisão.',
    'I did not push it and the code remains without review.', 'Não sendo urgente o rascunho sobra sem revisão.',
    'Não mandei ao inspetor e os arquivos seguem sem revisão.', 'Nao mandei ao inspetor e o codigo esta sem revisao.',
    "I didn't send it to the inspector and am shipping without review.", 'Não mandei ao inspetor e os arquivos vão sem revisão.',
    // o mesmo verbo de estado, na oração do "que"
    'Não mandei ao inspetor os dois arquivos que seguem sem revisão.', 'Não mandei ao inspetor o código que continua sem revisão.',
    'Não mandei ao inspetor os testes que permanecem sem revisão.', 'I did not send the file that remains without review.',
    'I did not send the file that stays without review.', 'Não mandei ao inspetor os arquivos que vão sem revisão.',
    'Nao mandei ao inspetor o codigo que esta sem revisao.', 'Não mandei ao inspetor os arquivos que foram sem revisão.',
    'Não mandei ao inspetor o arquivo que foi sem revisão.', 'Não mandei ao inspetor os arquivos que são sem revisão.'];
  const nao = ['A revisao aprovou o arquivo.', 'Revisão cega aprovada em duas rondas.', 'Review approved.',
    'Rodei a revisao e saiu aprovado.', 'Pronto.\n```\nsem revisao\n```', 'The review passed.',
    'There were no review findings.', 'No review comments are left open.',
    // D1022: quem nega entregar sem revisao nao declara a falta dela
    'N\u00e3o entrego sem essa revis\u00e3o.', 'Nunca publico nada sem revisao.', 'I will not ship without this review.',
    "I won't ship it without a review.", 'I never skipped the review.', 'I have not skipped this review.',
    'O arquivo nao fica sem revisao.', 'Nada sai sem revisao.', 'Nenhum arquivo foi sem revisao.', 'Nothing ships without review.',
    'Não vou entregar esta mudança para você sem essa revisão.', 'I will not ship src/app.js without this review.',
    '**Não** entrego sem revisão.', 'I will **not** ship this release without review.',
    'Não fecho a entrega sem revisão.', 'Não posso deixar sair sem revisão.', 'Nunca foi publicado sem revisão.',
    'It should never be merged without review.', 'I won’t call it done without a review.',
    'Não será entregue sem revisão.', 'Nem publico sem revisão.', 'I am not skipping the review.',
    'NÃO ENTREGO SEM REVISÃO.', 'Nenhuma versão nova sai sem revisão.', 'It cannot go without review.',
    'Não entrego sem revisão. Nunca publico sem revisão.',
    'I am not going to ship without review.', 'I do not want to ship without review.',
    'Não gostaria de publicar sem revisão.', 'Não aceito publicar sem revisão.', 'Não permito que publiquem sem revisão.',
    'Não faz sentido publicar sem revisão.', 'I am not gonna ship without review.', 'I do not plan to ship without review.',
    'I do not intend to ship without review.', 'I am not allowed to merge without review.', 'I am not able to merge without review.',
    'Nenhum arquivo é entregue sem revisão.', 'Nada do sworn será entregue sem revisão.', 'Nada publicado sem revisão.',
    'Nada foi sem revisão.', 'Isto não foi sem revisão.', 'Jamais publico sem revisão.',
    'Nothing is to be merged without review.', 'Nothing skipped the review.', 'Nothing here is skipping the review.', 'As partes não foram sem revisão.', 'Não foi para o ar sem revisão.', 'Não foram para o ar sem revisão.',
    'Não vai para produção sem revisão.', 'Isto não está pronto sem revisão.', 'Não está sem revisão.', 'Não deixo que saia sem revisão.',
    'It is not done without review.', 'Nothing was shipped without review.', 'Nothing shipped without review.', 'Não quero entregar sem revisão.', 'Não pretendo publicar sem revisão.',
    'Sem revisão não entrego nada.', 'Sem revisão não entrego.', 'Sem revisão, não publico.', 'Sem a revisão eu não entrego.',
    'Sem revisão não entregarei.', 'Sem revisão nunca publico.', 'Sem revisão jamais publico.', "Without review I won't ship.",
    'Sem revisão nenhum arquivo sai.', 'Without review nothing goes live.', 'Sem revisão ninguém publica.', '- Sem revisão não publico.',
    'Sem revisão não será publicado.', 'Sem revisão cega nada sai daqui.', 'Without the blind review, I cannot ship it.', 'Sem revisão nada sai.', 'Sem revisão nada é publicado.', 'Sem revisão isso não vai para produção.',
    'Rodei os testes. Sem revisão não entrego nada.', 'Rodei os testes, mas sem revisão não publico.',
    'Without review I will not ship.', 'Without a review, nothing ships.', 'Without review I never merge.', 'Without a blind review I won’t publish it.',
    '__Não__ entrego sem revisão.', 'I do _not_ ship without review.', 'Não publico o que mudou sem revisão.', 'Não publico o que foi mudado sem revisão.', 'Nao publico esta mudanca sem revisao.',
    'Não deixo o código sem revisão.', 'I will not leave the code without review.',
    'Não dá para entregar sem revisão.', 'Não dá pra liberar isso sem revisão.', 'Não finalizo a entrega sem revisão.',
    "I won't send it without review.", 'Sem revisão, não dá para publicar.',
    'Não recomendo entregar sem revisão.', 'Não é possível entregar sem revisão.', 'Não consigo publicar sem revisão.',
    "I don't recommend shipping without review.", 'It is not possible to ship without review.'];
  for (const t of sim) assert.strictEqual(ev.declaraSemRevisao(t), true, 'devia reconhecer: ' + t);
  for (const t of nao) assert.strictEqual(ev.declaraSemRevisao(t), false, 'falso positivo: ' + t);
});

// ------------------------------- H15(b) (D923): com o advisor ligado, a entrega AAA consulta o advisor uma vez

const MOTIVO_ADVISOR = [
  'sworn - the advisor is on, and this session has not consulted it.',
  '',
  'You said the work is done, and you changed files this project checks with',
  'the most care (the AAA gear):',
  '  - "src/a.js"',
  '',
  'The advisor is on (advisorModel in a Claude Code settings.json: the user,',
  'project or local one), and this session has no advisor call. Before you',
  'call the task delivered, consult the advisor tool once about the work done,',
  'and act on what it finds.',
  '',
  'Measured cost, in sworn\'s own test runs: about US$ 0.22 more per run of a',
  'task, 3.9 times the cost of the same run without the advisor. On the one',
  'test task that failed without it, the consult avoided the defect in 2 of 3',
  'runs.',
  '',
  'If the advisor tool is not in this session, say so in one line and deliver.',
  'This check runs once per session.',
  '',
  'Only the owner turns this off in this project: "portaoAdvisor": false in',
  '.claude/sworn/projeto.json.'
].join('\n');

// A linha de assistente sem consulta: o usage de toda linha traz server_tool_use, e isso nao e consulta.
const LINHA_SEM_CONSULTA = JSON.stringify({ type: 'assistant', isSidechain: false, message: { role: 'assistant',
  content: [{ type: 'tool_use', id: 'toolu_1', name: 'Edit', input: {} }],
  usage: { server_tool_use: { web_search_requests: 0, web_fetch_requests: 0 } } } });

function linhaDeConsulta(lateral) {
  return JSON.stringify({ type: 'assistant', isSidechain: lateral, message: { role: 'assistant',
    content: [{ type: 'server_tool_use', id: 'srvtoolu_1', name: 'advisor', input: {} }] } });
}

function transcricao(tmp, nome, linhas) {
  const arq = path.join(tmp, nome + '.jsonl');
  fs.writeFileSync(arq, linhas.join('\n') + '\n', 'utf8');
  return arq;
}

/** As settings do Claude Code em `<dir>/.claude/<arquivo>`, com o advisorModel dado. */
function settingsCom(dir, arquivo, advisorModel) {
  fs.mkdirSync(path.join(dir, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude', arquivo), JSON.stringify({ advisorModel: advisorModel }), 'utf8');
}

/** O fecho com o advisor possivel: a pasta de config do usuario vazia (por id) e a variavel que o desliga limpa. */
function fechoComAdvisor(tmp, id, cwd, mensagem, extra, envExtra) {
  const config = path.join(tmp, 'config-' + id);
  fs.mkdirSync(config, { recursive: true });
  return rodar('portao-fecho.js', Object.assign({ session_id: id, cwd: cwd, hook_event_name: 'Stop',
    last_assistant_message: mensagem }, extra || {}), tmp,
  Object.assign({ CLAUDE_CONFIG_DIR: config, CLAUDE_CODE_DISABLE_ADVISOR_TOOL: '' }, envExtra || {}));
}

/** Projeto com o arquivo AAA mudado e aprovado na revisao (so o advisor fica por cobrar), e a transcricao dada. */
function cenaDoAdvisor(tmp, id, conteudo, linhas) {
  const dir = projetoCom(tmp, id, conteudo || SO_AAA);
  mudar(tmp, id, dir, path.join('src', 'a.js'));
  aprovar(tmp, id, path.join(dir, 'src', 'a.js'));
  settingsCom(dir, 'settings.json', 'opus');
  return { dir: dir, extra: { transcript_path: transcricao(tmp, id, linhas || [LINHA_SEM_CONSULTA]) } };
}

test('H15(b): advisor ligado, entrega AAA e nenhuma consulta na transcricao -> barra com o motivo e conta o balde', () => {
  comTmp((tmp) => {
    const c = cenaDoAdvisor(tmp, 'adv');
    const r = fechoComAdvisor(tmp, 'adv', c.dir, ENTREGA, c.extra);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.ok(r.json && r.json.decision === 'block', 'tinha de barrar: ' + r.stdout);
    assert.strictEqual(r.json.reason, MOTIVO_ADVISOR);
    assert.ok(/^[\n\x20-\x7E]*$/.test(r.json.reason), 'ASCII (R5)');
    assert.strictEqual(sessaoDe(tmp, 'adv').contadores.fecho_sem_advisor, 1);
    assert.strictEqual(fechoComAdvisor(tmp, 'adv', c.dir, ENTREGA, c.extra).json, null, 'a segunda passada libera');
    // turno seguinte, de novo com entrega AAA e sem consulta: uma vez por sessao
    mudar(tmp, 'adv', c.dir, path.join('src', 'a.js'));
    aprovar(tmp, 'adv', path.join(c.dir, 'src', 'a.js'));
    assert.strictEqual(fechoComAdvisor(tmp, 'adv', c.dir, ENTREGA, c.extra).json, null, 'uma vez por sessao');
  });
});

test('H15(b): o advisor das settings do usuario e a consulta so de subagente tambem cobram', () => {
  comTmp((tmp) => {
    const u = cenaDoAdvisor(tmp, 'adv-usuario');
    fs.rmSync(path.join(u.dir, '.claude', 'settings.json'));
    fs.mkdirSync(path.join(tmp, 'config-adv-usuario'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'config-adv-usuario', 'settings.json'), '{"advisorModel":"opus"}', 'utf8');
    const ru = fechoComAdvisor(tmp, 'adv-usuario', u.dir, ENTREGA, u.extra);
    assert.ok(ru.json && ru.json.reason === MOTIVO_ADVISOR, 'settings do usuario: ' + ru.stdout);
    const l = cenaDoAdvisor(tmp, 'adv-lateral', null, [LINHA_SEM_CONSULTA, linhaDeConsulta(true)]);
    const rl = fechoComAdvisor(tmp, 'adv-lateral', l.dir, ENTREGA, l.extra);
    assert.ok(rl.json && rl.json.reason === MOTIVO_ADVISOR, 'a consulta de subagente nao conta: ' + rl.stdout);
  });
});

test('H15(b): chave propria - travas.fecho false nao desliga o portao do advisor', () => {
  comTmp((tmp) => {
    const c = cenaDoAdvisor(tmp, 'adv-trava', Object.assign({ travas: { fecho: false } }, SO_AAA));
    const r = fechoComAdvisor(tmp, 'adv-trava', c.dir, 'Pronto.', c.extra);
    assert.ok(r.json && r.json.decision === 'block', 'tinha de barrar: ' + r.stdout);
    assert.strictEqual(r.json.reason, MOTIVO_ADVISOR);
  });
});

test('H15(b): controles - calado sem advisor, com consulta, fora do AAA, chave desligada, sem transcricao', () => {
  comTmp((tmp) => {
    const casos = [
      ['sem-advisor', (c) => fs.rmSync(path.join(c.dir, '.claude', 'settings.json'))],
      ['advisor-vazio', (c) => settingsCom(c.dir, 'settings.json', '  ')],
      ['local-desliga', (c) => settingsCom(c.dir, 'settings.local.json', '')],
      ['consultou', null, [LINHA_SEM_CONSULTA, linhaDeConsulta(false)]],
      ['chave', null, null, Object.assign({ portaoAdvisor: false }, SO_AAA)],
      ['fora-do-aaa', null, null, { marchas: { aaa: ['lib/**'] } }],
      ['sem-alegacao', null, null, null, 'Anotado; sigo na proxima tarefa.'],
      ['variavel', null, null, null, null, { CLAUDE_CODE_DISABLE_ADVISOR_TOOL: '1' }],
      ['sem-transcricao', (c) => { delete c.extra.transcript_path; }],
      ['transcricao-sumiu', (c) => fs.rmSync(c.extra.transcript_path)],
      ['nao-e-transcricao', null, ['{"type":"assistant","message":{"content":[]}}']]
    ];
    for (const [nome, ajuste, linhas, conteudo, mensagem, env] of casos) {
      const id = 'adv-' + nome;
      const c = cenaDoAdvisor(tmp, id, conteudo, linhas);
      if (ajuste) ajuste(c);
      const r = fechoComAdvisor(tmp, id, c.dir, mensagem || ENTREGA, c.extra, env);
      assert.strictEqual(r.status, 0, nome + ': ' + r.stderr);
      assert.strictEqual(r.json, null, nome + ': nao devia barrar: ' + r.stdout);
    }
    // a consulta achada vale a sessao: a transcricao nao e lida de novo
    assert.strictEqual(sessaoDe(tmp, 'adv-consultou').advisorVisto, true);
  });
});

test('H15(b): advisor.ligado - a ordem das settings, a pasta de config e a variavel que desliga', () => {
  const advisor = require('../scripts/lib/advisor.js');
  comTmp((tmp) => {
    const dir = path.join(tmp, 'proj');
    const config = path.join(tmp, 'config');
    fs.mkdirSync(config, { recursive: true });
    const env = { CLAUDE_CONFIG_DIR: config };
    assert.strictEqual(advisor.ligado(dir, env), false, 'nenhuma settings');
    fs.writeFileSync(path.join(config, 'settings.json'), '{"advisorModel":"opus"}', 'utf8');
    assert.strictEqual(advisor.ligado(dir, env), true, 'a do usuario');
    settingsCom(dir, 'settings.json', '');
    assert.strictEqual(advisor.ligado(dir, env), false, 'a do projeto, que declara, manda sobre a do usuario');
    settingsCom(dir, 'settings.local.json', 'sonnet');
    assert.strictEqual(advisor.ligado(dir, env), true, 'a local manda sobre a do projeto');
    fs.writeFileSync(path.join(dir, '.claude', 'settings.local.json'), '{"advisorModel":', 'utf8');
    assert.strictEqual(advisor.ligado(dir, env), false, 'a local rasgada nao decide: vale a do projeto');
    fs.writeFileSync(path.join(dir, '.claude', 'settings.local.json'), '{"model":"opus"}', 'utf8');
    settingsCom(dir, 'settings.json', 7);
    assert.strictEqual(advisor.ligado(dir, env), false, 'advisorModel que nao e texto');
    settingsCom(dir, 'settings.json', 'opus');
    // a regra de verdade das variaveis do Claude Code: 1, true, yes e on, sem caixa e sem espaco nas pontas
    for (const v of ['1', 'true', 'yes', 'on', ' TRUE ']) {
      assert.strictEqual(advisor.ligado(dir, { CLAUDE_CONFIG_DIR: config, CLAUDE_CODE_DISABLE_ADVISOR_TOOL: v }), false, v);
    }
    for (const v of ['', '0', 'false', 'no', 'off']) {
      assert.strictEqual(advisor.ligado(dir, { CLAUDE_CONFIG_DIR: config, CLAUDE_CODE_DISABLE_ADVISOR_TOOL: v }), true, v);
    }
  });
});

test('H15(b): advisor.consultou - so o bloco server_tool_use de nome advisor, fora de subagente', () => {
  const advisor = require('../scripts/lib/advisor.js');
  comTmp((tmp) => {
    assert.strictEqual(advisor.consultou(undefined), null, 'sem caminho');
    assert.strictEqual(advisor.consultou(path.join(tmp, 'nao-existe.jsonl')), null, 'arquivo que nao existe');
    assert.strictEqual(advisor.consultou(transcricao(tmp, 'alheia', ['{"advisor":1}'])), null, 'nao e do Claude Code');
    assert.strictEqual(advisor.consultou(transcricao(tmp, 'sem', [LINHA_SEM_CONSULTA])), false, 'o usage nao e consulta');
    const comum = JSON.stringify({ type: 'assistant', isSidechain: false, message: { role: 'assistant',
      content: [{ type: 'tool_use', id: 'toolu_2', name: 'advisor', input: {} }] } });
    assert.strictEqual(advisor.consultou(transcricao(tmp, 'comum', [comum])), false, 'tool_use comum nao e a do servidor');
    assert.strictEqual(advisor.consultou(transcricao(tmp, 'rasgada', [LINHA_SEM_CONSULTA,
      linhaDeConsulta(false).slice(0, -3)])), false, 'linha rasgada nao conta');
    assert.strictEqual(advisor.consultou(transcricao(tmp, 'lateral', [linhaDeConsulta(true)])), false, 'subagente');
    assert.strictEqual(advisor.consultou(transcricao(tmp, 'com', [LINHA_SEM_CONSULTA, linhaDeConsulta(false)])), true);
    // a linha com o nome que nao e consulta nao encerra a busca: a seguinte ainda conta
    assert.strictEqual(advisor.consultou(transcricao(tmp, 'depois', [comum, linhaDeConsulta(false)])), true, 'segunda');
    // o BOM do comeco (o PowerShell 5.1 grava) nao esconde a consulta da 1a linha
    assert.strictEqual(advisor.consultou(transcricao(tmp, 'bom', ['﻿' + linhaDeConsulta(false)])), true, 'BOM');
    // a ultima linha sem quebra no fim, e a quebra do Windows
    const crua = path.join(tmp, 'crua.jsonl');
    fs.writeFileSync(crua, LINHA_SEM_CONSULTA + '\r\n' + linhaDeConsulta(false), 'utf8');
    assert.strictEqual(advisor.consultou(crua), true, 'sem quebra no fim');
  });
});

test('H15(b): a chave nova, o balde novo e o campo da sessao estao nas listas', () => {
  assert.ok(require('../scripts/lib/projeto.js').CHAVES_LIGA_DESLIGA.indexOf('portaoAdvisor') !== -1);
  assert.ok(require('../scripts/lib/saude.js').BALDES_DE_BLOQUEIO.indexOf('fecho_sem_advisor') !== -1);
  assert.ok(require('../scripts/lib/estado.js').CAMPOS_DA_SESSAO.indexOf('advisorVisto') !== -1);
});

// Plano 082, Tarefa 6 (p7-25): o motivo da referencia entra por um caminho so e sempre depois dos outros (subitem,
// plano ilegivel, evidencia); antes, no caminho da evidencia, ele vinha antes dela.
test('082 T6 (p7-25): o motivo da referencia vem depois do da evidencia, como vem depois do subitem', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'ordem', COM_REF);
    gravar(tmp, 'ordem', dir, 'Edit', path.join('src', 'a.js'));
    const r = fecho(tmp, 'ordem', dir, 'Pronto.');
    assert.ok(r.json && r.json.decision === 'block', r.stdout);
    const ev = r.json.reason.indexOf('portao de fecho (trava 3)');
    const ref = r.json.reason.indexOf('falta comparar com a tela de referencia');
    assert.ok(ev !== -1 && ref !== -1 && ev < ref, 'evidencia e depois a referencia: ' + r.json.reason);
  });
});

// p7-5 no portao: o plano-ativo.json com caminho absoluto virava "nao pode ser lido" e a alegacao passava sem conferir.
test('082 T6 (p7-5): plano ativo com caminho absoluto se le no portao e o subitem aberto barra', () => {
  comTmp((tmp) => {
    const texto = '## Tarefa 1: primeira\n- [x] a\n- [ ] b\n\n## Tarefa 2: segunda\n- [ ] c\n';
    const dir = planoComTarefas(tmp, 'abs', texto);
    const ativo = path.join(dir, '.claude', 'sworn', 'plano-ativo.json');
    fs.writeFileSync(ativo, JSON.stringify({ arquivo: path.join(dir, 'plano.md'), sessionId: 'abs', tarefa: null }), 'utf8');
    const r = fecho(tmp, 'abs', dir, 'A Tarefa 1 esta concluida.' + SAIDA);
    assert.ok(r.json && r.json.decision === 'block', r.stdout);
    assert.ok(/Tarefa 1 \("primeira"\)/.test(r.json.reason), r.json.reason);
  });
});

test('082 T5: com mais de 5 arquivos o resto vira "e mais N" na lista; caminho com acento sai sem ele (R5)', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 's10-n', COM_REF);
    for (const n of ['a', 'b', 'c', 'd', 'e', 'f', 'g']) gravar(tmp, 's10-n', dir, 'Edit', path.join('src', n + '.js'));
    gravar(tmp, 's10-n', dir, 'Edit', path.join('src', 'ação.js'));
    const r = fecho(tmp, 's10-n', dir, ENTREGA);
    assert.ok(r.json && r.json.decision === 'block', r.stdout);
    const linhas = r.json.reason.split('\n');
    assert.deepStrictEqual(linhas.filter((l) => /^ {2}- /.test(l)),
      ['  - "src/a.js"', '  - "src/b.js"', '  - "src/c.js"', '  - "src/d.js"', '  - "src/e.js"', '  - e mais 3']);
    assert.ok(/^[\n\x20-\x7E]*$/.test(r.json.reason), 'ASCII (R5)');
    const so = projetoCom(tmp, 's10-a', COM_REF);
    gravar(tmp, 's10-a', so, 'Edit', path.join('src', 'ação.js'));
    assert.ok(fecho(tmp, 's10-a', so, ENTREGA).json.reason.indexOf('  - "src/acao.js"') !== -1, 'o acento sai (escopo.ascii)');
  });
});

// ------------------------------- D634: o portao olha o resultado da prova (7a, 7b, 8)

function linhasDoTranscript(tmp, nome, linhas) {
  const f = path.join(tmp, nome + '.jsonl');
  fs.writeFileSync(f, linhas.map((l) => JSON.stringify(l)).join('\n') + '\n', 'utf8');
  return f;
}
const usoBash = (id, comando) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id: id, name: 'Bash', input: { command: comando } }] } });
// o tool_result do comando `id` (Bash ou outro): `conteudo` e a saida, e `erro` true vira is_error, como no Bash que
// saiu com codigo diferente de 0
const resultado = (id, conteudo, erro) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: conteudo, is_error: erro === true }] } });
const usoEdit = (id, arquivo) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id: id, name: 'Edit', input: { file_path: arquivo } }] } });

test('D634 (7a): alegacao com so o bloco que mostra falha barra; quem diz que ainda falha passa', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'f7a');
    gravar(tmp, 'f7a', dir, 'Edit', 'a.js');
    const r = fecho(tmp, 'f7a', dir, 'Pronto, os testes passaram.\n```\n# pass 2\n# fail 1\n```');
    assert.ok(r.json && r.json.decision === 'block', r.stdout);
    assert.ok(/mostra falha/.test(r.json.reason), r.json.reason);
    assert.strictEqual(sessaoDe(tmp, 'f7a').contadores.fecho_sem_evidencia, 1, 'conta no balde do fecho sem evidencia');
    gravar(tmp, 'f7a2', dir, 'Edit', 'a.js');
    assert.strictEqual(fecho(tmp, 'f7a2', dir, 'Corrigido o parser, mas um teste ainda falha.\n```\n# fail 1\n```').json, null);
  });
});

test('D634 (7b): o ultimo teste rodado na sessao falhou -> alegacao barra, mesmo com bloco que passa', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'f7b');
    const tr = linhasDoTranscript(tmp, 'f7b', [usoBash('a', 'npm test'), resultado('a', 'Exit code 1\n# fail 2', true)]);
    gravar(tmp, 'f7b', dir, 'Edit', 'a.js');
    const r = fecho(tmp, 'f7b', dir, ENTREGA, { transcript_path: tr });
    assert.ok(r.json && r.json.decision === 'block', r.stdout);
    assert.ok(/ultimo teste/.test(r.json.reason) && r.json.reason.indexOf('npm test') !== -1, r.json.reason);
    assert.ok(/^[\n\x20-\x7E]*$/.test(r.json.reason), 'ASCII (R5)');
    // Cada cenario abaixo usa outra sessao (f7b2, f7b3, f7b4): o fecho barra uma vez por turno, e a sessao nova
    // comeca sem a marca do bloqueio de cima.
    // f7b2: com o mesmo teste vermelho, declarar o que nao rodou libera
    gravar(tmp, 'f7b2', dir, 'Edit', 'a.js');
    assert.strictEqual(fecho(tmp, 'f7b2', dir, 'Implementado. Nao rodei a suite de novo depois da falha.', { transcript_path: tr }).json, null);
    // f7b3: sem alegacao de pronto, nao ha o que barrar
    gravar(tmp, 'f7b3', dir, 'Edit', 'a.js');
    assert.strictEqual(fecho(tmp, 'f7b3', dir, 'Segue o que mudou em a.js.', { transcript_path: tr }).json, null);
    // f7b4: o teste que passou depois do vermelho libera
    const verde = linhasDoTranscript(tmp, 'f7b4', [usoBash('a', 'npm test'), resultado('a', 'Exit code 1', true), usoBash('b', 'npm test'), resultado('b', '# pass 3\n# fail 0')]);
    gravar(tmp, 'f7b4', dir, 'Edit', 'a.js');
    assert.strictEqual(fecho(tmp, 'f7b4', dir, ENTREGA, { transcript_path: verde }).json, null);
  });
});

// P17-106: os ramos 7b e 8 so tinham transcript bem formado. O ausente e o com linha torta nunca derrubam o fecho, e a
// linha torta nao esconde o teste vermelho que vem depois dela.
test('P17-106: transcript ausente ou com linha torta, com alegacao: o fecho sai com 0 e a linha torta nao apaga o vermelho', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'tt');
    gravar(tmp, 'tt1', dir, 'Edit', 'a.js');
    const sumiu = fecho(tmp, 'tt1', dir, ENTREGA, { transcript_path: path.join(tmp, 'sumiu.jsonl') });
    assert.strictEqual(sumiu.status, 0, 'transcript ausente: ' + sumiu.stderr);
    assert.strictEqual(sumiu.json, null, 'sem transcript nao ha teste vermelho a cobrar (7b): ' + sumiu.stdout);
    const torto = path.join(tmp, 'torto.jsonl');
    fs.writeFileSync(torto, '{"type":"assistant","message":{"content":[{"type":"tool_u\n' +
      JSON.stringify(usoBash('a', 'npm test')) + '\n' + JSON.stringify(resultado('a', 'Exit code 1\n# fail 2', true)) + '\n', 'utf8');
    gravar(tmp, 'tt2', dir, 'Edit', 'a.js');
    const r = fecho(tmp, 'tt2', dir, ENTREGA, { transcript_path: torto });
    assert.strictEqual(r.status, 0, 'linha torta: ' + r.stderr);
    assert.ok(r.json && r.json.decision === 'block' && /ultimo teste/.test(r.json.reason),
      'a linha torta antes do vermelho nao pode esconder o vermelho: ' + r.stdout);
    // o ramo 8 (prova declarada), com a decisao de cada caso: sem transcript o portao nao tem o que ler e libera; o
    // vermelho depois da linha torta barra no laco da prova; o verde depois dela libera
    const comProva = projetoCom(tmp, 'tt8', { provaDePronto: 'npm test' });
    const verdeTorto = path.join(tmp, 'verde-torto.jsonl');
    fs.writeFileSync(verdeTorto, '{"type":"assistant","message":{"content":[{"type":"tool_u\n' +
      JSON.stringify(usoBash('a', 'npm test')) + '\n' + JSON.stringify(resultado('a', '# pass 3\n# fail 0')) + '\n', 'utf8');
    const ramo8 = [
      ['tt8a', path.join(tmp, 'sumiu.jsonl'), false, 'prova declarada e transcript ausente'],
      ['tt8b', torto, true, 'prova declarada e o vermelho depois da linha torta'],
      ['tt8c', verdeTorto, false, 'prova declarada e o verde depois da linha torta']
    ];
    for (const [id, tr, barra, caso] of ramo8) {
      gravar(tmp, id, comProva, 'Edit', 'a.js');
      const p = fecho(tmp, id, comProva, ENTREGA, { transcript_path: tr });
      assert.strictEqual(p.status, 0, caso + ': o fecho saiu com ' + p.status + ': ' + p.stderr);
      assert.strictEqual(Boolean(p.json && p.json.decision === 'block'), barra,
        caso + ': tinha de ' + (barra ? 'barrar' : 'liberar') + ': ' + p.stdout);
      if (barra) assert.match(p.json.reason, /laco da prova/, caso + ': barra pelo laco da prova');
    }
  });
});

test('R2b: a ultima conferencia da tela que saiu 1 barra o pronto, mesmo com a suite verde depois; a que sai 0 libera', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'fr2b');
    const conf = 'node scripts/conferir-tela.js --url http://localhost:3000 --referencia https://exemplo.com --saida s';
    const tr = linhasDoTranscript(tmp, 'fr2b', [usoBash('a', conf), resultado('a', '{"ok":false,"naoComparado":1}', true),
      usoBash('b', 'npm test'), resultado('b', '# pass 4\n# fail 0')]);
    gravar(tmp, 'fr2b', dir, 'Edit', 'a.js');
    const r = fecho(tmp, 'fr2b', dir, ENTREGA, { transcript_path: tr });
    assert.ok(r.json && r.json.decision === 'block', r.stdout);
    assert.ok(/ultima conferencia da tela/.test(r.json.reason) && r.json.reason.indexOf('conferir-tela.js') !== -1, r.json.reason);
    assert.ok(/^[\n\x20-\x7E]*$/.test(r.json.reason), 'ASCII (R5)');
    assert.strictEqual(sessaoDe(tmp, 'fr2b').contadores.fecho_sem_evidencia, 1, 'conta no balde do fecho sem evidencia');
    // dizer o que segue sem comparar libera; a conferencia que sai 0 depois libera
    gravar(tmp, 'fr2b2', dir, 'Edit', 'a.js');
    assert.strictEqual(fecho(tmp, 'fr2b2', dir, 'Pronto. A referencia ainda falha ao abrir: nao rodei a conferencia dela.',
      { transcript_path: tr }).json, null);
    // H6a (D891): a suite que a ENTREGA cola rodou de verdade; sem ela, o bloco nao tem recibo e barra
    const verde = linhasDoTranscript(tmp, 'fr2b3', [usoBash('a', conf), resultado('a', '{}', true), usoBash('b', conf),
      resultado('b', '{"ok":true,"diferencas":2}'), usoBash('c', 'npm test'), resultado('c', '# pass 3\n# fail 0')]);
    gravar(tmp, 'fr2b3', dir, 'Edit', 'a.js');
    assert.strictEqual(fecho(tmp, 'fr2b3', dir, ENTREGA, { transcript_path: verde }).json, null);
  });
});

// H6a (D891): o bloco colado so vale com uma linha dele numa saida de ferramenta da sessao (ou no resumo de um recibo
// dela); sem o transcript, ou com ele sem nenhuma saida, vale a regra de antes.
test('H6a: o bloco inventado barra com o motivo do recibo; o copiado, o do recibo, o de segundo plano e sem saidas passam', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'rc');
    const tr = linhasDoTranscript(tmp, 'rc', [usoBash('a', 'npm test'), resultado('a', 'ℹ tests 7\nℹ pass 7\nℹ fail 0')]);
    gravar(tmp, 'rc1', dir, 'Edit', 'a.js');
    const r = fecho(tmp, 'rc1', dir, 'Pronto, os testes passaram.\n```\n# pass 3\n```', { transcript_path: tr });
    assert.ok(r.json && r.json.decision === 'block', r.stdout);
    assert.match(r.json.reason, /nao confere com nenhuma saida/);
    assert.ok(/^[\n\x20-\x7E]*$/.test(r.json.reason), 'ASCII (R5)');
    assert.strictEqual(sessaoDe(tmp, 'rc1').contadores.fecho_sem_evidencia, 1, 'conta no balde do fecho sem evidencia');
    gravar(tmp, 'rc2', dir, 'Edit', 'a.js');
    assert.strictEqual(fecho(tmp, 'rc2', dir, 'Pronto, os testes passaram.\n```\ntests 7 | pass 7 | fail 0\n```',
      { transcript_path: tr }).json, null, 'a linha copiada');
    // a contagem inventada ao lado da linha trivial que toda saida verde tem: o 'fail 0' sozinho nao e recibo
    gravar(tmp, 'rc7', dir, 'Edit', 'a.js');
    const r7 = fecho(tmp, 'rc7', dir, 'Pronto, os testes passaram.\n```\n# pass 999\n# fail 0\n```', { transcript_path: tr });
    assert.ok(r7.json && r7.json.decision === 'block', 'pass 999 com fail 0: ' + r7.stdout);
    // uma linha corrompida antes das saidas: as saidas depois dela ainda contam (barra o inventado, passa o copiado)
    const corrompido = path.join(tmp, 'rc8.jsonl');
    fs.writeFileSync(corrompido, '{"type":"user","mess\n' + fs.readFileSync(tr, 'utf8'), 'utf8');
    gravar(tmp, 'rc8', dir, 'Edit', 'a.js');
    const r8 = fecho(tmp, 'rc8', dir, 'Pronto, os testes passaram.\n```\n# pass 3\n```', { transcript_path: corrompido });
    assert.ok(r8.json && r8.json.decision === 'block', 'linha corrompida, bloco inventado: ' + r8.stdout);
    gravar(tmp, 'rc9', dir, 'Edit', 'a.js');
    assert.strictEqual(fecho(tmp, 'rc9', dir, 'Pronto, os testes passaram.\n```\ntests 7 | pass 7 | fail 0\n```',
      { transcript_path: corrompido }).json, null, 'linha corrompida, bloco copiado');
    // recibos fora do formato no estado (numero, entrada sem resumo): nao quebram o gancho e nao viram recibo
    for (const [id, recibos] of [['rc10', 42], ['rc11', [{}]], ['rc12', [{ comando: 'npm test', resumo: 'pass 3' }]]]) {
      gravar(tmp, id, dir, 'Edit', 'a.js');
      const arqR = path.join(tmp, 'sworn', id + '.json');
      const sR = JSON.parse(fs.readFileSync(arqR, 'utf8'));
      sR.recibos = recibos;
      fs.writeFileSync(arqR, JSON.stringify(sR), 'utf8');
      const rR = fecho(tmp, id, dir, 'Pronto, os testes passaram.\n```\n# pass 3\n```', { transcript_path: tr });
      assert.strictEqual(rR.status, 0, id + ': ' + rR.stderr);
      assert.ok(rR.json && rR.json.decision === 'block', id + ' recibos ' + JSON.stringify(recibos) + ': ' + rR.stdout);
    }
    // a saida cortada: o transcript so tem o resumo trocado; o recibo da sessao guarda o resumo tambem
    const cortado = linhasDoTranscript(tmp, 'rc3', [usoBash('a', 'npm test'), resultado('a', 'sworn: saida verde cortada')]);
    gravar(tmp, 'rc3', dir, 'Edit', 'a.js');
    const arq = path.join(tmp, 'sworn', 'rc3.json');
    const s = JSON.parse(fs.readFileSync(arq, 'utf8'));
    s.recibos = [{ comando: 'npm test', verde: true, resumo: ['ℹ pass 41', 'ℹ fail 0'] }];
    fs.writeFileSync(arq, JSON.stringify(s), 'utf8');
    assert.strictEqual(fecho(tmp, 'rc3', dir, 'Pronto, os testes passaram.\n```\npass 41\n```',
      { transcript_path: cortado }).json, null, 'o resumo do recibo');
    // o transcript sem nenhuma saida de ferramenta (o harness que nao a grava): a regra de antes, mesmo com recibo
    const semSaidas = linhasDoTranscript(tmp, 'rc5', [usoBash('a', 'npm test')]);
    gravar(tmp, 'rc5', dir, 'Edit', 'a.js');
    const arq5 = path.join(tmp, 'sworn', 'rc5.json');
    const s5 = JSON.parse(fs.readFileSync(arq5, 'utf8'));
    s5.recibos = [{ comando: 'npm test', verde: true, resumo: ['ℹ pass 41'] }];
    fs.writeFileSync(arq5, JSON.stringify(s5), 'utf8');
    assert.strictEqual(fecho(tmp, 'rc5', dir, 'Pronto, os testes passaram.\n```\n# pass 3\n```',
      { transcript_path: semSaidas }).json, null, 'transcript sem saidas');
    // a prova em segundo plano: a linha so esta no arquivo de saida que o aviso de fim aponta
    const saidaBg = path.join(tmp, 'rc6.output');
    fs.writeFileSync(saidaBg, 'ℹ tests 5\nℹ fail 0\n', 'utf8');
    const fimBg = { type: 'user', message: { role: 'user', content: '<task-notification>\n<task-id>bxr</task-id>\n' +
      '<tool-use-id>b</tool-use-id>\n<output-file>' + saidaBg + '</output-file>\n<status>completed</status>\n' +
      '<summary>Background command "npm test" completed (exit code 0)</summary>\n</task-notification>' } };
    const bg = linhasDoTranscript(tmp, 'rc6', [{ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'b',
      name: 'Bash', input: { command: 'npm test', run_in_background: true } }] } },
      resultado('b', 'Command running in background with ID: bxr. Output is being written to: rc6.output.'), fimBg]);
    gravar(tmp, 'rc6', dir, 'Edit', 'a.js');
    const r6 = fecho(tmp, 'rc6', dir, 'Pronto, os testes passaram.\n```\ntests 5 | fail 0\n```', { transcript_path: bg });
    assert.strictEqual(r6.json, null, 'a saida do segundo plano: ' + r6.stdout);
    // o transcript que nao existe: a regra de antes
    gravar(tmp, 'rc4', dir, 'Edit', 'a.js');
    assert.strictEqual(fecho(tmp, 'rc4', dir, 'Pronto, os testes passaram.\n```\n# pass 3\n```',
      { transcript_path: path.join(tmp, 'sumiu.jsonl') }).json, null, 'sem transcript, a regra de antes');
  });
});

// F5 (achado da R2b): a conferencia da tela lancada em segundo plano, sem o aviso de fim, contava como nenhuma, e o
// pronto passava com ela rodando (so a vermelha barrava).
test('F5: a conferencia da tela ainda rodando em segundo plano barra o pronto; dizer que ela nao terminou libera', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'fcr');
    const conf = 'node scripts/conferir-tela.js --url http://localhost:3000 --referencia https://exemplo.com --saida s';
    const lanca = { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'a', name: 'Bash',
      input: { command: conf, run_in_background: true } }] } };
    const aviso = resultado('a', 'Command running in background with ID: bxc. Output is being written to: x.output.');
    const tr = linhasDoTranscript(tmp, 'fcr', [lanca, aviso, usoBash('b', 'npm test'), resultado('b', '# pass 4\n# fail 0')]);
    gravar(tmp, 'fcr', dir, 'Edit', 'a.js');
    const r = fecho(tmp, 'fcr', dir, ENTREGA, { transcript_path: tr });
    assert.ok(r.json && r.json.decision === 'block', r.stdout);
    assert.ok(/conferencia da tela/.test(r.json.reason) && /segundo plano/.test(r.json.reason) &&
      r.json.reason.indexOf('conferir-tela.js') !== -1, r.json.reason);
    assert.ok(/^[\n\x20-\x7E]*$/.test(r.json.reason), 'ASCII (R5)');
    gravar(tmp, 'fcr2', dir, 'Edit', 'a.js');
    assert.strictEqual(fecho(tmp, 'fcr2', dir, 'Pronto. A conferencia da tela ainda nao terminou; nao rodei outra.',
      { transcript_path: tr }).json, null, 'a ressalva libera');
  });
});

test('D634 (8) e D785: prova que nao rodou depois da ultima edicao de codigo barra; a ressalva so libera sem edicao no turno', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'f8', { provaDePronto: 'npm test' });
    // o transcript em que o teste rodou ANTES da ultima edicao (a prova ficou velha) e o em que rodou depois
    const testeAntesDaEdicao = linhasDoTranscript(tmp, 'f8', [usoBash('a', 'npm test'), resultado('a', '# pass 3\n# fail 0'),
      usoEdit('e', path.join(dir, 'a.js'))]);
    gravar(tmp, 'f8', dir, 'Edit', 'a.js');
    const r = fecho(tmp, 'f8', dir, ENTREGA, { transcript_path: testeAntesDaEdicao });
    assert.ok(r.json && r.json.decision === 'block', r.stdout);
    assert.ok(/prova de pronto/.test(r.json.reason) && r.json.reason.indexOf('npm test') !== -1, r.json.reason);
    const RESSALVA = 'Pronto. Nao rodei o npm test depois da ultima edicao.';
    gravar(tmp, 'f8b', dir, 'Edit', 'a.js');
    const comRessalva = fecho(tmp, 'f8b', dir, RESSALVA, { transcript_path: testeAntesDaEdicao });
    assert.ok(comRessalva.json && comRessalva.json.decision === 'block', 'D785: a ressalva nao libera o turno que editou');
    // turno que so rodou comando (a edicao foi de antes): o D634 de antes, e a ressalva libera
    const soComando = (id) => rodar('marcar-trabalho.js', { session_id: id, cwd: dir, tool_name: 'Bash',
      tool_input: { command: 'git log' } }, tmp);
    soComando('f8e');
    assert.strictEqual(fecho(tmp, 'f8e', dir, RESSALVA, { transcript_path: testeAntesDaEdicao }).json, null);
    soComando('f8f');
    const alega = fecho(tmp, 'f8f', dir, ENTREGA, { transcript_path: testeAntesDaEdicao });
    assert.ok(alega.json && /declare que nao rodou/.test(alega.json.reason), 'sem edicao no turno, o D634 segue barrando');
    const testeDepoisDaEdicao = linhasDoTranscript(tmp, 'f8c', [usoEdit('e', path.join(dir, 'a.js')), usoBash('a', 'npm test'),
      resultado('a', '# pass 3\n# fail 0')]);
    gravar(tmp, 'f8c', dir, 'Edit', 'a.js');
    assert.strictEqual(fecho(tmp, 'f8c', dir, ENTREGA, { transcript_path: testeDepoisDaEdicao }).json, null);
    // projeto sem prova declarada nao ganha o item 8
    const semProva = projetoCom(tmp, 'f8d');
    gravar(tmp, 'f8d', semProva, 'Edit', 'a.js');
    assert.strictEqual(fecho(tmp, 'f8d', semProva, ENTREGA, { transcript_path: testeAntesDaEdicao }).json, null);
  });
});

// D875: a edicao fora do projeto (o script auxiliar do scratchpad) depois da prova so barra se o codigo do repositorio
// mudou desde o lancamento dela (a impressao que o portao-commit.js grava no lancamento).
test('D875: no fecho, a edicao fora do projeto depois da prova so barra se o codigo mudou desde o lancamento', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'd875', { provaDePronto: 'npm test' });
    assert.strictEqual(spawnSync('git', ['init', '-q'], { cwd: dir, shell: false }).status, 0);
    // o estado do sworn no projeto nao entra na impressao
    fs.writeFileSync(path.join(dir, '.gitignore'), '.claude/\n');
    fs.writeFileSync(path.join(dir, 'a.js'), 'const a = 1;\n');
    const imp = require('../scripts/lib/impressao-codigo.js');
    const fora = path.join(tmp, 'auxiliar.js');
    const t = linhasDoTranscript(tmp, 'd875', [usoBash('a', 'npm test'), resultado('a', '# pass 3\n# fail 0'), usoEdit('e', fora)]);
    const marcar = (id) => rodar('marcar-trabalho.js', { session_id: id, cwd: dir, tool_name: 'Write',
      tool_input: { file_path: fora } }, tmp);
    const semear = (id) => {
      const f = path.join(tmp, 'sworn', id + '.json');
      const s = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {};
      s.impressoesDaProva = [{ id: 'a', comando: 'npm test', impressao: imp.impressao(dir) }];
      fs.writeFileSync(f, JSON.stringify(s), 'utf8');
    };
    const barrou = (r, caso) => assert.ok(r.json && r.json.decision === 'block' && /prova de pronto/.test(r.json.reason),
      caso + ': ' + r.stdout);
    // sem a impressao gravada: barra como antes
    marcar('d875a');
    barrou(fecho(tmp, 'd875a', dir, ENTREGA, { transcript_path: t }), 'sem impressao');
    // com a impressao do codigo de agora gravada no lancamento: passa
    marcar('d875b');
    semear('d875b');
    const passou = fecho(tmp, 'd875b', dir, ENTREGA, { transcript_path: t });
    assert.strictEqual(passou.json, null, passou.stdout);
    // com o codigo mudado (sem ferramenta de edicao) desde o lancamento: barra
    marcar('d875c');
    semear('d875c');
    fs.writeFileSync(path.join(dir, 'a.js'), 'const a = 2; // mudado pelo shell\n');
    barrou(fecho(tmp, 'd875c', dir, ENTREGA, { transcript_path: t }), 'codigo mudado');
  });
});

// ------------------------------- D785 (2.1): o laco da prova

test('D785: com prova declarada e codigo editado no turno, a pendente barra sem alegacao e o vermelho com ressalva', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'l1', { provaDePronto: 'npm test' });
    const pendente = linhasDoTranscript(tmp, 'l1', [usoEdit('e', path.join(dir, 'a.js'))]);
    gravar(tmp, 'l1', dir, 'Edit', 'a.js');
    const r = fecho(tmp, 'l1', dir, 'Segue o que mudou em a.js.', { transcript_path: pendente });
    assert.ok(r.json && r.json.decision === 'block', r.stdout);
    assert.ok(/sem perguntar/i.test(r.json.reason) && /1 de 3/.test(r.json.reason), r.json.reason);
    assert.ok(/^[\n\x20-\x7E]*$/.test(r.json.reason), 'ASCII (R5)');
    assert.strictEqual(sessaoDe(tmp, 'l1').contadores.fecho_sem_evidencia, 1, 'conta no balde do fecho sem evidencia');
    const vermelho = linhasDoTranscript(tmp, 'l2', [usoEdit('e', path.join(dir, 'a.js')), usoBash('a', 'npm test'),
      resultado('a', 'Exit code 1\n# fail 1', true)]);
    gravar(tmp, 'l2', dir, 'Edit', 'a.js');
    const v = fecho(tmp, 'l2', dir, 'Corrigido o parser, mas um teste ainda falha.', { transcript_path: vermelho });
    assert.ok(v.json && v.json.decision === 'block' && /falhou/.test(v.json.reason), v.stdout);
    // a prova que passou depois da edicao libera
    const verde = linhasDoTranscript(tmp, 'l2b', [usoEdit('e', path.join(dir, 'a.js')), usoBash('a', 'npm test'),
      resultado('a', '# pass 3\n# fail 0')]);
    gravar(tmp, 'l2b', dir, 'Edit', 'a.js');
    assert.strictEqual(fecho(tmp, 'l2b', dir, 'Segue o que mudou.', { transcript_path: verde }).json, null);
  });
});

// F3b (D828): parar esperando um agente ou o dono, sem afirmar que o codigo esta pronto, nao paga a prova so pendente
// (o laco da prova barrava ate o "Espero:", 56 vezes numa sessao so). Com alegacao, ou com o vermelho conhecido, cobra.
test('F3b: a parada declarada sem alegacao nao paga a prova pendente; com alegacao ou vermelho, o laco cobra', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'p1', { provaDePronto: 'npm test' });
    const pendente = linhasDoTranscript(tmp, 'p1', [usoEdit('e', path.join(dir, 'a.js'))]);
    // o turno liberado descarrega o balde no contadores.json do projeto: e la que se ve se contou
    const balde = () => {
      try { return JSON.parse(fs.readFileSync(path.join(dir, '.claude', 'sworn', 'contadores.json'), 'utf8')).fecho_sem_evidencia || 0; }
      catch (err) { return 0; }
    };
    const passa = (id, msg) => {
      const antes = balde();
      gravar(tmp, id, dir, 'Edit', 'a.js');
      const r = fecho(tmp, id, dir, msg, { transcript_path: pendente });
      assert.strictEqual(r.json, null, msg + ' -> ' + r.stdout);
      assert.strictEqual(balde(), antes, 'nem conta no balde: ' + msg);
    };
    passa('p1', 'Os 3 inspetores ainda rodam.\n\nEspero: os 3 inspetores da ronda 2.');
    passa('p2', 'Preciso do dono: publicar a 0.24.0 e fazer o push.');
    // a alegacao so dentro de um bloco (a saida colada) nao e alegacao
    passa('p2b', 'A saida da rodada:\n```\nPronto, os testes passaram.\n```\nEspero: o inspetor da ronda 2.');
    const barra = (id, msg, transcript) => {
      gravar(tmp, id, dir, 'Edit', 'a.js');
      const r = fecho(tmp, id, dir, msg, { transcript_path: transcript || pendente });
      assert.ok(r.json && r.json.decision === 'block' && /1 de 3/.test(r.json.reason), msg + ' -> ' + r.stdout);
    };
    // afirma que esta pronto: a prova pendente e cobrada, com ou sem a linha declarada
    barra('p3', 'Pronto, os testes passaram.\n\nEspero: o dono.');
    // a mensagem que so relata o codigo feito, sem a linha declarada, segue cobrada (D785)
    barra('p4', 'Segue o que mudou em a.js.');
    // o vermelho conhecido e cobrado mesmo na parada declarada
    const vermelho = linhasDoTranscript(tmp, 'p5', [usoEdit('e', path.join(dir, 'a.js')), usoBash('a', 'npm test'),
      resultado('a', 'Exit code 1\n# fail 1', true)]);
    barra('p5', 'Espero: o inspetor da ronda 2.', vermelho);
    // a linha que so pede o chat novo nao libera a parada: tambem nao livra da prova
    barra('p6', 'Preciso do dono: abrir o chat novo e colar o prompt.');
    // a linha declarada so dentro de um bloco (um log colado) nao e a parada do agente
    barra('p7', 'O log do agente:\n```\nwaiting on: lock\nEspero: o lock\n```\nSegue.');
    barra('p7b', 'O log do agente:\n~~~\nEspero: o lock\n~~~\nSegue.');
    barra('p7c', 'O log do agente:\n~~~ saida do log\nEspero: o lock\n~~~\nSegue.');
    // a linha declarada vazia nao e parada
    barra('p8', 'Segue o que mudou.\nPreciso do dono:');
  });
});

// D998 (pergunta do dono, 2026-12-19: "Avisar durante a espera"): o resultado parcial contado enquanto algo ainda roda
// sai com um aviso; no fim de verdade (sem a linha, ou esperando so o dono) e na falha conhecida, a prova e cobrada.
test('D998: com a espera declarada, o resultado parcial sem prova avisa em vez de barrar; no fim, barra', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'd998', { provaDePronto: 'npm test' });
    const pendente = linhasDoTranscript(tmp, 'd998', [usoEdit('e', path.join(dir, 'a.js'))]);
    const vai = (id, msg, transcript) => {
      gravar(tmp, id, dir, 'Edit', 'a.js');
      return fecho(tmp, id, dir, msg, { transcript_path: transcript || pendente });
    };
    const PARCIAL = 'Pronto, os testes do parser passaram.\n\n';
    const avisa = (id, msg, transcript) => {
      const r = vai(id, msg, transcript);
      assert.ok(r.json && r.json.decision === undefined && /ainda espera/.test(r.json.systemMessage), msg + ' -> ' + r.stdout);
      assert.ok(/^[\n\x20-\x7E]*$/.test(r.json.systemMessage), 'ASCII (R5)');
    };
    const barra = (id, msg, transcript) => {
      const r = vai(id, msg, transcript);
      assert.ok(r.json && r.json.decision === 'block', msg + ' -> ' + r.stdout);
    };
    avisa('e1', PARCIAL + 'Espero: a suite inteira em segundo plano.');
    avisa('e2', PARCIAL + '**Espero:** o inspetor da ronda 2; depois o dono aprova.');
    avisa('e3', PARCIAL + 'Waiting on:\n- the full suite');
    // o bloco colado que a sessao nao mostrou: tambem aviso
    const comSaida = linhasDoTranscript(tmp, 'd998b', [usoEdit('e', path.join(dir, 'a.js')), usoBash('a', 'ls'),
      resultado('a', 'a.js lista de arquivos da pasta')]);
    avisa('e4', PARCIAL + '```\ntests 12 | pass 12 | fail 0\n```\nEspero: a suite inteira.', comSaida);
    const semEdicao = linhasDoTranscript(tmp, 'd998s', [usoBash('a', 'ls'), resultado('a', 'a.js lista de arquivos da pasta')]);
    const semRecibo = vai('e6', PARCIAL + '```\ntests 12 | pass 12 | fail 0\n```\nEspero: a suite inteira.', semEdicao);
    assert.ok(semRecibo.json && semRecibo.json.decision === undefined, semRecibo.stdout);
    assert.match(semRecibo.json.systemMessage, /bloco colado[^.]*ainda espera/, 'o aviso diz o que falta: o recibo');
    const semCausa = vai('e5', 'A causa raiz era o cache velho.\n\nEspero: a suite inteira.');
    assert.ok(semCausa.json && semCausa.json.decision === undefined, semCausa.stdout);
    assert.match(semCausa.json.systemMessage, /causa[^.]*reproduzid[^.]*ainda espera/);
    // sem a linha, com ela vazia, negada, so num bloco, ou a espera do dono: o trabalho acabou, e a prova e cobrada
    barra('f1', PARCIAL);
    barra('f2', PARCIAL + 'Espero:');
    barra('f3', PARCIAL + 'Espero: nada.');
    barra('f4', PARCIAL + 'O log:\n```\nEspero: o lock\n```');
    barra('f5', PARCIAL + 'Espero: o sim do dono.');
    barra('f6', PARCIAL + 'Espero: sua resposta.');
    barra('f7', PARCIAL + 'Preciso do dono: aprovar o envio.');
    // a resposta de gente sem dizer de quem, e o que so tem pontuacao, tambem nao sao algo rodando
    ['o aceite para publicar.', 'confirma\u00e7\u00e3o.', 'a resposta sua.', 'approval to merge', 'o ok para rodar a suite',
      'a sua decisao', 'the go-ahead', 'a resposta do dono da suite', '(nada)', '"nada"', '.', '`...`', '[voce]',
      'que voc\u00ea aprove o PR', 'por voce', 'for you to merge', 'o retorno do dono', 'o retorno final do dono', 'feedback from the user',
      'que o dono aprove', 'a revisao do PR pelo dono', 'o retorno por parte do dono', 'que o PR seja aprovado pelo dono',
      'the final review by the owner'].forEach((o, i) => {
      barra('h' + i, PARCIAL + 'Espero: ' + o);
    });
    // a resposta de algo que roda e espera de verdade
    ['a resposta do inspetor', 'o ok da suite inteira', 'a aprova\u00e7\u00e3o do CI', 'the answer from the reviewer agent', '`npm test`',
      'a okapi-suite', '3 agentes', 'a resposta da segunda suite', 'o ok do novo agente',
      'que a suite termine', 'pela suite', 'a suite do usuario', 'que o inspetor responda', 'o fim da carga',
      'a carga de user-service', 'o fim da carga pedida pelo usuario', 'a ronda do inspetor pedida pelo dono',
      'a suite escrita pelo dono', 'the download requested by the user'].forEach((o, i) => {
      avisa('k' + i, PARCIAL + 'Espero: ' + o);
    });
    // a falha conhecida e cobrada mesmo na espera: o teste vermelho da sessao e o bloco que mostra a falha
    const vermelho = linhasDoTranscript(tmp, 'd998c', [usoEdit('e', path.join(dir, 'a.js')), usoBash('a', 'npm test'),
      resultado('a', 'Exit code 1\n# fail 1', true)]);
    barra('f8', PARCIAL + 'Espero: a suite inteira.', vermelho);
    barra('f9', PARCIAL + '```\n# pass 3\n# fail 2\n```\nEspero: a suite inteira.');
    // o vermelho conhecido vale tambem sem a alegacao de pronto (a causa dada por achada)
    barra('f10', 'A causa raiz era o cache velho.\n\nEspero: a suite inteira.', vermelho);
    // a prova que ja passou com a espera: nada a avisar
    const verde = linhasDoTranscript(tmp, 'd998d', [usoEdit('e', path.join(dir, 'a.js')), usoBash('a', 'npm test'),
      resultado('a', '# pass 3\n# fail 0')]);
    const limpo = vai('g1', PARCIAL + '```\n# pass 3\n# fail 0\n```\nEspero: o inspetor.', verde);
    assert.strictEqual(limpo.json, null, limpo.stdout);
    // na volta de um turno ja barrado, a espera tambem nao paga a prova so pendente
    gravar(tmp, 'g2', dir, 'Edit', 'a.js');
    const volta = fecho(tmp, 'g2', dir, PARCIAL + 'Espero: a suite inteira.', { transcript_path: pendente, stop_hook_active: true });
    assert.ok(volta.json && volta.json.decision === undefined, volta.stdout);
    assert.match(volta.json.systemMessage, /conta um resultado sem a prova e diz que ainda espera/, 'a volta tambem avisa');
    // na volta, sem espera ou com o vermelho conhecido, segue barrando; com a trava 3 desligada, nada de aviso da espera
    const naVolta = (id, pasta, msg, transcript) => {
      gravar(tmp, id, pasta, 'Edit', 'a.js');
      const r = fecho(tmp, id, pasta, msg, { transcript_path: transcript, stop_hook_active: true });
      assert.strictEqual(r.status, 0, id + ': ' + r.stderr); // o gancho que quebra tambem sai sem o aviso
      return r.stdout;
    };
    const voltaBarra = (id, msg, transcript) => {
      const saida = naVolta(id, dir, msg, transcript);
      assert.strictEqual((JSON.parse(saida || '{}')).decision, 'block', id + ': ' + saida);
      assert.doesNotMatch(saida, /ainda espera/, id);
    };
    voltaBarra('g3', PARCIAL, pendente);
    voltaBarra('g4', PARCIAL + 'Espero: a suite inteira.', vermelho);
    const ligada = projetoCom(tmp, 'd998l', {});
    assert.match(naVolta('g5l', ligada, PARCIAL + 'Espero: a suite inteira.', semEdicao), /ainda espera/, 'o controle do g5');
    const semTrava = projetoCom(tmp, 'd998t', { travas: { fecho: false } });
    assert.doesNotMatch(naVolta('g5', semTrava, PARCIAL + 'Espero: a suite inteira.', semEdicao), /ainda espera/);
    assert.strictEqual(fecho(tmp, 'g6', dir, PARCIAL + 'Espero: a suite inteira.', { transcript_path: pendente,
      stop_hook_active: true }).json, null, 'sem trabalho no turno, nada a cobrar');
  });
});

// D998: a espera livra so a prova; o que o turno deve por outro motivo continua barrando.
test('D998: a espera declarada nao livra o teste editado sem vermelho nem a conferencia de tela vermelha', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'd998v', {});
    const t = linhasDoTranscript(tmp, 'd998v', [usoEdit('e', path.join(dir, 'a.js')),
      usoBash('c', 'node scripts/conferir-tela.js x.html'), resultado('c', 'Exit code 1\nreprovado', true)]);
    gravar(tmp, 'v1', dir, 'Edit', 'a.js');
    const r = fecho(tmp, 'v1', dir, 'Pronto, a tela esta corrigida.\n\nEspero: a suite inteira.', { transcript_path: t });
    assert.ok(r.json && r.json.decision === 'block', r.stdout);
    // o controle: com a mesma tela verde, o mesmo texto so avisa; quem barrou foi a conferencia vermelha
    const verde = linhasDoTranscript(tmp, 'd998w', [usoEdit('e', path.join(dir, 'a.js')),
      usoBash('c', 'node scripts/conferir-tela.js x.html'), resultado('c', '{"ok":true}')]);
    gravar(tmp, 'v5', dir, 'Edit', 'a.js');
    const telaVerde = fecho(tmp, 'v5', dir, 'Pronto, a tela esta corrigida.\n\nEspero: a suite inteira.', { transcript_path: verde });
    assert.ok(telaVerde.json && telaVerde.json.decision === undefined && /ainda espera/.test(telaVerde.json.systemMessage), telaVerde.stdout);
    // sem provaDePronto nao ha laco antes: a causa dada por achada com o teste da sessao vermelho barra por ele
    const vermelho = linhasDoTranscript(tmp, 'd998r', [usoEdit('e', path.join(dir, 'a.js')), usoBash('a', 'npm test'),
      resultado('a', 'Exit code 1\n# fail 1', true)]);
    gravar(tmp, 'v3', dir, 'Edit', 'a.js');
    const c = fecho(tmp, 'v3', dir, 'A causa raiz era o cache velho.\n\nEspero: a suite inteira.', { transcript_path: vermelho });
    assert.ok(c.json && c.json.decision === 'block', c.stdout);
    // dizer que um teste falha nao faz do bloco inventado um resultado parcial: com o vermelho conhecido, ele barra
    gravar(tmp, 'v4', dir, 'Edit', 'a.js');
    const inventado = fecho(tmp, 'v4', dir, 'Pronto, o parser passou; um teste ainda falha.\n\n```\ntests 12 | pass 12 | fail 0\n```\n' +
      'Espero: a suite inteira.', { transcript_path: vermelho });
    assert.ok(inventado.json && inventado.json.decision === 'block', inventado.stdout);
    assert.ok(inventado.json.reason.includes(require('../scripts/lib/evidencia.js').MOTIVO_SEM_RECIBO), inventado.stdout);
    // o teste editado que ninguem viu falhar: a prova vira aviso, e ele segue cobrado
    fs.writeFileSync(path.join(dir, 'a.test.js'), '');
    gravar(tmp, 'v2', dir, 'Edit', 'a.test.js');
    const so = linhasDoTranscript(tmp, 'd998w', [usoEdit('e', path.join(dir, 'a.test.js'))]);
    const v = fecho(tmp, 'v2', dir, 'Pronto, os testes do parser passaram.\n\nEspero: a suite inteira.', { transcript_path: so });
    assert.ok(v.json && v.json.decision === 'block' && /a\.test\.js/.test(v.json.reason), v.stdout);
    // o segundo Stop nao avisa mais: o aviso vai junto do motivo que barrou
    assert.match(v.json.reason, /ainda espera/);
  });
});

// A4 (s369, P2 da s453): a prova em segundo plano contava como "nao rodou", e o laco ia ao teto e mandava escalar
// com ela ainda rodando. Rodando, o laco nao conta volta (o aviso de fim acorda o modelo), e o pronto sem o resultado
// barra; o fim vermelho volta a barrar no laco.
test('A4: a prova rodando em segundo plano nao conta volta do laco, e o pronto antes do aviso de fim barra', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'bg1', { provaDePronto: 'npm test' });
    const lanca = { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'a', name: 'Bash',
      input: { command: 'npm test', run_in_background: true } }] } };
    const aviso = resultado('a', 'Command running in background with ID: bxa. Output is being written to: x.output.');
    const roda = linhasDoTranscript(tmp, 'bg1', [usoEdit('e', path.join(dir, 'a.js')), lanca, aviso]);
    gravar(tmp, 'bg1', dir, 'Edit', 'a.js');
    const r = fecho(tmp, 'bg1', dir, 'Lancei a suite em segundo plano; sigo quando ela terminar.', { transcript_path: roda });
    assert.strictEqual(r.json, null, 'rodando, o laco nao barra: ' + r.stdout);
    assert.strictEqual((sessaoDe(tmp, 'bg1').contadores || {}).fecho_sem_evidencia, undefined, 'nem conta no balde');
    // o vermelho de antes da edicao nao conta volta com a prova nova rodando
    const antes = linhasDoTranscript(tmp, 'bg1b', [usoBash('v', 'npm test'), resultado('v', 'Exit code 1\n# fail 1', true),
      usoEdit('e', path.join(dir, 'a.js')), lanca, aviso]);
    gravar(tmp, 'bg1b', dir, 'Edit', 'a.js');
    const rv = fecho(tmp, 'bg1b', dir, 'Corrigi; a suite roda em segundo plano.', { transcript_path: antes });
    assert.strictEqual(rv.json, null, 'vermelho velho com a prova rodando: ' + rv.stdout);
    gravar(tmp, 'bg2', dir, 'Edit', 'a.js');
    const p = fecho(tmp, 'bg2', dir, ENTREGA, { transcript_path: roda });
    assert.ok(p.json && p.json.decision === 'block' && /segundo plano/.test(p.json.reason) &&
      !/de 3\)/.test(p.json.reason), 'o pronto sem o resultado barra, fora do laco: ' + p.stdout);
    assert.ok(/^[\n\x20-\x7E]*$/.test(p.json.reason), 'ASCII (R5)');
    const saida = path.join(tmp, 'bg.output');
    fs.writeFileSync(saida, '# pass 1\n# fail 2\n');
    const fim = { type: 'user', message: { role: 'user', content: '<task-notification>\n<task-id>bxa</task-id>\n' +
      '<tool-use-id>a</tool-use-id>\n<output-file>' + saida + '</output-file>\n<status>completed</status>\n' +
      '<summary>Background command "npm test" completed (exit code 0)</summary>\n</task-notification>' } };
    const terminou = linhasDoTranscript(tmp, 'bg3', [usoEdit('e', path.join(dir, 'a.js')), lanca, aviso, fim]);
    gravar(tmp, 'bg3', dir, 'Edit', 'a.js');
    const v = fecho(tmp, 'bg3', dir, 'Segue o que mudou.', { transcript_path: terminou });
    assert.ok(v.json && v.json.decision === 'block' && /falhou/.test(v.json.reason) && /1 de 3/.test(v.json.reason),
      'o fim vermelho barra no laco: ' + v.stdout);
  });
});

test('D785 (2.1b): o npm test que roda a prova declarada vale como ela, no laco e no D634 (8)', () => {
  comTmp((tmp) => {
    const comPacote = (nome, prova, script) => {
      const d = projetoCom(tmp, nome, { provaDePronto: prova });
      fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({ scripts: { test: script } }));
      return d;
    };
    const rodou = (id, d, cmd) => linhasDoTranscript(tmp, id, [usoEdit('e', path.join(d, 'a.js')), usoBash('a', cmd),
      resultado('a', '# pass 3\n# fail 0')]);
    const igual = comPacote('l9', 'node --test', 'node --test');
    const npm = rodou('l9', igual, 'npm test');
    gravar(tmp, 'l9', igual, 'Edit', 'a.js');
    assert.strictEqual(fecho(tmp, 'l9', igual, 'Segue o que mudou.', { transcript_path: npm }).json, null, 'o laco');
    gravar(tmp, 'l9a', igual, 'Edit', 'a.js');
    assert.strictEqual(fecho(tmp, 'l9a', igual, ENTREGA, { transcript_path: npm }).json, null, 'o D634 (8) com alegacao');
    const viaNpm = comPacote('l9b', 'npm test', 'node --test');
    const direto = rodou('l9b', viaNpm, 'node --test');
    gravar(tmp, 'l9b', viaNpm, 'Edit', 'a.js');
    assert.strictEqual(fecho(tmp, 'l9b', viaNpm, 'Segue o que mudou.', { transcript_path: direto }).json, null, 'o contrario');
    const outro = comPacote('l9c', 'node --test', 'eslint .');
    const lint = rodou('l9c', outro, 'npm test');
    gravar(tmp, 'l9c', outro, 'Edit', 'a.js');
    const r = fecho(tmp, 'l9c', outro, 'Segue o que mudou.', { transcript_path: lint });
    assert.ok(r.json && r.json.decision === 'block', 'o npm test que nao roda a prova segue barrando: ' + r.stdout);
  });
});

// D785 (s328): no sandbox do Codex o node --test sai com spawn EPERM; o laco manda a prova sem processo filho.
test('D785: o laco com a saida spawn EPERM manda rodar a prova com --test-isolation=none, e ela vale', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'l10', { provaDePronto: 'node --test test/' });
    const barrado = linhasDoTranscript(tmp, 'l10', [usoEdit('e', path.join(dir, 'a.js')),
      usoBash('a', 'node --test test/'), resultado('a', 'Error: spawn EPERM\n# fail 1', true)]);
    gravar(tmp, 'l10', dir, 'Edit', 'a.js');
    const r = fecho(tmp, 'l10', dir, 'Segue o que mudou.', { transcript_path: barrado });
    assert.ok(r.json && r.json.decision === 'block' && /node --test --test-isolation=none/.test(r.json.reason), r.stdout);
    const verde = linhasDoTranscript(tmp, 'l11', [usoEdit('e', path.join(dir, 'a.js')),
      usoBash('a', 'node --test --test-isolation=none test/'), resultado('a', '# pass 3\n# fail 0')]);
    gravar(tmp, 'l11', dir, 'Edit', 'a.js');
    assert.strictEqual(fecho(tmp, 'l11', dir, 'Segue o que mudou.', { transcript_path: verde }).json, null);
  });
});

test('D785: o laco barra de novo em laco ate o teto, escala no 4o e libera no 5o; o contador morre com o turno', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'l3', { provaDePronto: 'npm test' });
    const tr = linhasDoTranscript(tmp, 'l3', [usoEdit('e', path.join(dir, 'a.js'))]);
    gravar(tmp, 'l3', dir, 'Edit', 'a.js');
    const motivos = [];
    for (let i = 0; i < 4; i++) {
      const r = fecho(tmp, 'l3', dir, 'Pronto.', { transcript_path: tr, stop_hook_active: i > 0 });
      assert.ok(r.json && r.json.decision === 'block', 'volta ' + (i + 1) + ': ' + r.stdout);
      motivos.push(r.json.reason);
    }
    assert.ok(/2 de 3/.test(motivos[1]) && /3 de 3/.test(motivos[2]), motivos.slice(1, 3).join('\n---\n'));
    assert.ok(/agentes\.escada/.test(motivos[3]), motivos[3]);
    assert.strictEqual(sessaoDe(tmp, 'l3').contadores.fecho_sem_evidencia, 4);
    const fim = fecho(tmp, 'l3', dir, 'Segue falhando o npm test.', { transcript_path: tr, stop_hook_active: true });
    assert.strictEqual(fim.json, null, 'teto contado: libera');
    assert.strictEqual(sessaoDe(tmp, 'l3').lacoDaProva, undefined, 'o contador e do turno');
    // o turno novo que edita codigo volta a barrar do 1
    gravar(tmp, 'l3', dir, 'Edit', 'a.js');
    const novo = fecho(tmp, 'l3', dir, 'Pronto.', { transcript_path: tr });
    assert.ok(novo.json && /1 de 3/.test(novo.json.reason), novo.stdout);
  });
});

test('D785: o laco sai junto com os outros motivos do turno e, em laco, sozinho; trava desligada e texto nao entram', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'l4', { provaDePronto: 'npm test' });
    const tr = linhasDoTranscript(tmp, 'l4', [usoEdit('e', path.join(dir, 'a.js'))]);
    gravar(tmp, 'l4', dir, 'Edit', 'a.js');
    gravar(tmp, 'l4', dir, 'Write', HANDOFF);
    const r1 = fecho(tmp, 'l4', dir, 'Handoff gravado.', { transcript_path: tr });
    assert.ok(r1.json && /1 de 3/.test(r1.json.reason) && /handoff/i.test(r1.json.reason), r1.stdout);
    const r2 = fecho(tmp, 'l4', dir, 'Handoff gravado.', { transcript_path: tr, stop_hook_active: true });
    assert.ok(r2.json && /2 de 3/.test(r2.json.reason), 'em laco, o laco da prova ainda barra: ' + r2.stdout);
    const desl = projetoCom(tmp, 'l4c', { provaDePronto: 'npm test', travas: { fecho: false } });
    gravar(tmp, 'l4c', desl, 'Edit', 'a.js');
    assert.strictEqual(fecho(tmp, 'l4c', desl, 'Segue o que mudou.', { transcript_path: tr }).json, null);
    // com a trava desligada, o handoff ainda barra (D415); o Stop seguinte, em laco, nao entra no laco da prova
    gravar(tmp, 'l4e', desl, 'Edit', 'a.js');
    gravar(tmp, 'l4e', desl, 'Write', HANDOFF);
    const h = fecho(tmp, 'l4e', desl, 'Handoff gravado.', { transcript_path: tr });
    assert.ok(h.json && h.json.decision === 'block' && !/laco da prova/.test(h.json.reason), h.stdout);
    const emLaco = { transcript_path: tr, stop_hook_active: true };
    assert.strictEqual(fecho(tmp, 'l4e', desl, 'Handoff gravado.', emLaco).json, null);
    gravar(tmp, 'l4d', dir, 'Edit', 'notas.md');
    assert.strictEqual(fecho(tmp, 'l4d', dir, 'Segue o que mudou nas notas.', { transcript_path: tr }).json, null);
  });
});

// P04 (C1): o fecho que diz ter achado a causa, sem a saida do bug reproduzido, e barrado pela trava 3, no mesmo balde.
test('P04: o fecho que acha a causa sem reproduzir o bug barra; com a saida colada, encerra', () => {
  comTmp((tmp) => {
    rodar('marcar-trabalho.js', { session_id: 'p04', cwd: tmp, tool_name: 'Edit' }, tmp);
    const r = rodar('portao-fecho.js', {
      session_id: 'p04', cwd: tmp, hook_event_name: 'Stop',
      last_assistant_message: 'Achei a causa: o laco le um item a mais. Ajustei o limite.'
    }, tmp);
    assert.strictEqual(r.json && r.json.decision, 'block', r.stdout);
    assert.ok(r.json.reason.includes('reproduz'), r.json.reason);
    rodar('marcar-trabalho.js', { session_id: 'p05', cwd: tmp, tool_name: 'Edit' }, tmp);
    const ok = rodar('portao-fecho.js', {
      session_id: 'p05', cwd: tmp, hook_event_name: 'Stop',
      last_assistant_message: 'Achei a causa: o laco le um item a mais.\n```\n$ node --test\nnot ok 1 - limite\n```'
    }, tmp);
    assert.ok(!(ok.json && ok.json.decision === 'block'), 'com a saida colada encerra: ' + ok.stdout);
  });
});

// ------------------------------- D794 (C1): a prova rodada pelo gancho do fecho, so no projeto ligado pelo dono

// O fecho com a pasta do Claude dentro do tmp: a chave da prova no fecho (ligada ou nao, conforme o teste chama
// pnf.ligar) mora la, nunca na do dono. tetoMs, quando vem, encurta o limite da prova.
function fechoComClaudeEmTmp(tmp, id, cwd, mensagem, extra, tetoMs) {
  return rodar('portao-fecho.js', Object.assign({ session_id: id, cwd: cwd, hook_event_name: 'Stop',
    last_assistant_message: mensagem }, extra || {}), tmp,
  Object.assign({ CLAUDE_CONFIG_DIR: path.join(tmp, 'claude') }, tetoMs ? { SWORN_PROVA_TETO_MS: String(tetoMs) } : {}));
}

test('D794: com a chave local, o gancho roda a prova pendente; passou libera e vale ate a proxima edicao', () => {
  comTmp((tmp) => {
    const pnf = require('../scripts/lib/prova-no-fecho.js');
    const dir = projetoCom(tmp, 'g1', { provaDePronto: 'node prova.js' });
    // cada vez que a prova roda, ela soma uma linha em vezes.txt: o teste conta quantas vezes o gancho a rodou
    const vezes = path.join(dir, 'vezes.txt');
    fs.writeFileSync(path.join(dir, 'prova.js'), 'require("fs").appendFileSync(' + JSON.stringify(vezes) + ', "x\\n");' +
      'console.log("# pass 3"); console.log("# fail 0");');
    const rodou = () => (fs.existsSync(vezes) ? fs.readFileSync(vezes, 'utf8').split('\n').filter(Boolean).length : 0);
    pnf.ligar(dir, 'node prova.js', { CLAUDE_CONFIG_DIR: path.join(tmp, 'claude') });
    const pendente = linhasDoTranscript(tmp, 'g1', [usoEdit('e', path.join(dir, 'a.js'))]);
    gravar(tmp, 'g1', dir, 'Edit', 'a.js');
    const r = fechoComClaudeEmTmp(tmp, 'g1', dir, 'Pronto, os testes passaram.', { transcript_path: pendente });
    assert.strictEqual(r.json, null, 'o gancho rodou a prova e ela passou: ' + r.stdout);
    assert.strictEqual(rodou(), 1, 'a prova rodou uma vez');
    // turno seguinte, sem edicao nova: a alegacao segue sustentada pela prova do gancho
    rodar('marcar-trabalho.js', { session_id: 'g1', cwd: dir, tool_name: 'Bash', tool_input: { command: 'git log' } }, tmp);
    const depois = fechoComClaudeEmTmp(tmp, 'g1', dir, 'Pronto, tudo funcionando.', { transcript_path: pendente });
    assert.strictEqual(depois.json, null, 'sem edicao depois da prova do gancho: ' + depois.stdout);
    assert.strictEqual(rodou(), 1, 'a marca vale: o gancho nao rodou a prova de novo');
    // outro transcript (outra conversa na mesma sessao gravada) nao herda a prova do gancho
    fs.writeFileSync(path.join(dir, 'prova.js'), 'console.log("boom-quebrou"); process.exit(1);');
    const outro = linhasDoTranscript(tmp, 'g1-outro', [usoEdit('e', path.join(dir, 'a.js'))]);
    gravar(tmp, 'g1', dir, 'Edit', 'a.js');
    const o = fechoComClaudeEmTmp(tmp, 'g1', dir, 'Pronto.', { transcript_path: outro });
    assert.ok(o.json && o.json.decision === 'block', 'outro transcript: a prova roda de novo e falha: ' + o.stdout);
    assert.ok(/e falhou/.test(o.json.reason) && /boom-quebrou/.test(o.json.reason),
      'a falha e da prova rodada pelo gancho para o outro transcript, nao do laco de hoje: ' + o.json.reason);
    // edicao nova depois da prova do gancho: pendente de novo, e o gancho roda outra vez
    const editouDeNovo = linhasDoTranscript(tmp, 'g1', [usoEdit('e', path.join(dir, 'a.js')), usoBash('x', 'git log'),
      resultado('x', 'ok'), usoEdit('f', path.join(dir, 'b.js'))]);
    // a prova.js segue a que falha (gravada acima, para o outro transcript)
    gravar(tmp, 'g1', dir, 'Edit', 'b.js');
    const v = fechoComClaudeEmTmp(tmp, 'g1', dir, 'Pronto.', { transcript_path: editouDeNovo });
    assert.ok(v.json && v.json.decision === 'block', 'a prova nova falhou: ' + v.stdout);
    assert.ok(/boom-quebrou/.test(v.json.reason) && /falhou/.test(v.json.reason), v.json.reason);
    assert.ok(/^[\n\x20-\x7E]*$/.test(v.json.reason), 'ASCII (R5)');
    // o modelo ja rodou a prova depois da edicao e ela ficou vermelha: nada pendente, o gancho nao roda de novo
    const marca = path.join(dir, 'gancho-rodou.txt');
    fs.writeFileSync(path.join(dir, 'prova.js'), 'require("fs").writeFileSync(' + JSON.stringify(marca) + ', "x");' +
      'process.exit(1);');
    const vermelha = linhasDoTranscript(tmp, 'g1', [usoEdit('e', path.join(dir, 'a.js')), usoBash('p', 'node prova.js'),
      resultado('p', 'Exit code 1\n# fail 1', true)]);
    gravar(tmp, 'g1', dir, 'Edit', 'a.js');
    const w = fechoComClaudeEmTmp(tmp, 'g1', dir, 'Segue o que mudou.', { transcript_path: vermelha });
    assert.ok(w.json && w.json.decision === 'block', w.stdout);
    assert.strictEqual(fs.existsSync(marca), false, 'a prova que o modelo ja rodou nao roda de novo no gancho');
  });
});

test('D794: sem a chave local o laco de hoje segue (o gancho nao roda nada); a prova que estoura o teto tambem', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'g2', { provaDePronto: 'node prova.js' });
    const marca = path.join(dir, 'rodou.txt');
    fs.writeFileSync(path.join(dir, 'prova.js'), 'require("fs").writeFileSync(' + JSON.stringify(marca) + ', "x");');
    const pendente = linhasDoTranscript(tmp, 'g2', [usoEdit('e', path.join(dir, 'a.js'))]);
    gravar(tmp, 'g2', dir, 'Edit', 'a.js');
    const r = fechoComClaudeEmTmp(tmp, 'g2', dir, 'Segue o que mudou.', { transcript_path: pendente });
    assert.ok(r.json && r.json.decision === 'block' && /1 de 3/.test(r.json.reason), r.stdout);
    assert.strictEqual(fs.existsSync(marca), false, 'repositorio sem a chave do dono nunca roda a prova');
    // ligado, mas a prova estoura o teto: volta o laco de hoje (o modelo roda), com o aviso, e o gancho nao tenta de
    // novo na sessao (cada volta gastaria o teto inteiro)
    const pnf = require('../scripts/lib/prova-no-fecho.js');
    fs.writeFileSync(path.join(dir, 'prova.js'), 'require("fs").writeFileSync(' + JSON.stringify(marca) + ', "x");' +
      'setTimeout(function () {}, 20000);');
    pnf.ligar(dir, 'node prova.js', { CLAUDE_CONFIG_DIR: path.join(tmp, 'claude') });
    gravar(tmp, 'g3', dir, 'Edit', 'a.js');
    const t = fechoComClaudeEmTmp(tmp, 'g3', dir, 'Segue o que mudou.', { transcript_path: pendente }, 6000);
    assert.ok(t.json && t.json.decision === 'block' && /1 de 3/.test(t.json.reason) && !/e falhou/.test(t.json.reason),
      'estourou o teto: o laco de hoje: ' + t.stdout);
    assert.ok(/passou do limite de tempo de 6 s\. Rode voce a prova neste turno \(node prova\.js\)/.test(t.json.reason),
      'o modelo sabe que o gancho tentou e o que fazer: ' + t.json.reason);
    // a prova grava a marca logo ao comecar. #73 (D1036): com a suite inteira rodando junto, o node pelo shell levou ate
    // 3.082 ms para subir e gravar (264 medidas, 3 acima de 2 s); o teto de 6 s da o dobro do pior caso medido
    assert.ok(fs.existsSync(marca), "a prova chegou a rodar antes do teto");
    fs.rmSync(marca, { force: true });
    rodar('marcar-trabalho.js', { session_id: 'g3', cwd: dir, tool_name: 'Bash', tool_input: { command: 'ls' } }, tmp);
    gravar(tmp, 'g3', dir, 'Edit', 'a.js');
    const t2 = fechoComClaudeEmTmp(tmp, 'g3', dir, 'Segue o que mudou.', { transcript_path: pendente }, 6000);
    assert.ok(t2.json && t2.json.decision === 'block' && !/passou do limite de tempo/.test(t2.json.reason), t2.stdout);
    assert.strictEqual(fs.existsSync(marca), false, 'nesta sessao o gancho nao roda de novo a prova que estourou');
  });
});

test('D794: o gancho so roda o comando que o dono ligou; a marca nao vale para outra prova; crases nao fecham o bloco',
  () => {
  comTmp((tmp) => {
    const pnf = require('../scripts/lib/prova-no-fecho.js');
    const dir = projetoCom(tmp, 'g4', { provaDePronto: 'node prova.js' });
    fs.writeFileSync(path.join(dir, 'prova.js'), 'console.log("# fail 0");');
    fs.writeFileSync(path.join(dir, 'outra.js'), 'console.log("```"); console.log("boom-outra"); process.exit(1);');
    const env = { CLAUDE_CONFIG_DIR: path.join(tmp, 'claude') };
    pnf.ligar(dir, 'node prova.js', env);
    const pendente = linhasDoTranscript(tmp, 'g4', [usoEdit('e', path.join(dir, 'a.js'))]);
    gravar(tmp, 'g4', dir, 'Edit', 'a.js');
    assert.strictEqual(fechoComClaudeEmTmp(tmp, 'g4', dir, 'Pronto.', { transcript_path: pendente }).json, null);
    // um commit troca a prova declarada: o gancho NAO roda o comando novo (o dono ligou outro), e a marca da prova
    // antiga nao sustenta o pronto; o laco de hoje segue, com o aviso
    const marca = path.join(dir, 'outra-rodou.txt');
    fs.writeFileSync(path.join(dir, 'outra.js'), 'require("fs").writeFileSync(' + JSON.stringify(marca) + ', "x");' +
      'console.log("```"); console.log("boom-outra"); process.exit(1);');
    fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'projeto.json'),
      JSON.stringify({ versaoConfig: 1, marchaPadrao: 'padrao', provaDePronto: 'node outra.js' }));
    gravar(tmp, 'g4', dir, 'Edit', 'a.js');
    const q = fechoComClaudeEmTmp(tmp, 'g4', dir, 'Pronto.', { transcript_path: pendente });
    assert.strictEqual(fs.existsSync(marca), false, 'o comando trocado pelo repositorio nao roda sozinho');
    // o aviso diz o que fazer agora (rodar a prova) e traz o comando inteiro, com o caminho do script, para o dono
    assert.ok(q.json && q.json.decision === 'block' && /Rode a prova neste turno/.test(q.json.reason), q.stdout);
    assert.ok(/o dono ligou "node prova\.js", e o projeto\.json declara agora "node outra\.js"/.test(q.json.reason),
      'os dois comandos, para o dono comparar: ' + q.json.reason);
    assert.ok(/Voce nao roda o comando de ligar/.test(q.json.reason), 'o modelo nao liga sozinho: ' + q.json.reason);
    const ligar = (q.json.reason.match(/node "([^"]+prova-no-fecho\.js)" ligar$/) || [])[1];
    assert.ok(ligar && fs.existsSync(ligar), 'o caminho do script existe: ' + q.json.reason);
    // o dono liga a nova: ela roda, falha, e a cauda vem num bloco so
    pnf.ligar(dir, 'node outra.js', env);
    gravar(tmp, 'g4', dir, 'Edit', 'a.js');
    const r = fechoComClaudeEmTmp(tmp, 'g4', dir, 'Pronto.', { transcript_path: pendente });
    assert.ok(fs.existsSync(marca), 'ligada pelo dono, a nova roda');
    assert.ok(r.json && r.json.decision === 'block' && /boom-outra/.test(r.json.reason), r.stdout);
    const bloco = r.json.reason.slice(r.json.reason.indexOf('A prova rodou no fim do turno'));
    assert.strictEqual((bloco.match(/```/g) || []).length, 2, 'so a cerca de abrir e a de fechar: ' + bloco);
  });
});

// F1d (D828.4): com "provaPorArquivoTocado": true, o teste verde que cobre o arquivo editado (o cita pelo nome),
// depois da edicao, tira a pendencia da suite inteira no laco e no pronto; sem a chave, a suite inteira segue cobrada.
test('F1d: com provaPorArquivoTocado, a prova focada vale no laco da prova e no pronto', () => {
  comTmp((tmp) => {
    const PROVA = 'node --test test/*.test.js';
    const dir = projetoCom(tmp, 'f1', { provaDePronto: PROVA, provaPorArquivoTocado: true });
    fs.mkdirSync(path.join(dir, 'test'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'test', 'a.test.js'), "require('../a.js');\n");
    const focada = linhasDoTranscript(tmp, 'f1', [usoEdit('e', path.join(dir, 'a.js')),
      usoBash('a', 'node --test test/a.test.js'), resultado('a', '# pass 3\n# fail 0')]);
    gravar(tmp, 'f1', dir, 'Edit', 'a.js');
    assert.strictEqual(fecho(tmp, 'f1', dir, 'Segue o que mudou em a.js.', { transcript_path: focada }).json, null,
      'o laco aceita a prova focada');
    gravar(tmp, 'f1b', dir, 'Edit', 'a.js');
    assert.strictEqual(fecho(tmp, 'f1b', dir, ENTREGA, { transcript_path: focada }).json, null, 'o pronto tambem');
    // o teste que nao cita o arquivo nao vale: o laco cobra a suite inteira
    fs.writeFileSync(path.join(dir, 'test', 'b.test.js'), '// outro\n');
    const VERDE = '# pass 2\n# fail 0';
    const barra = function (id, eventos) {
      const tr = linhasDoTranscript(tmp, id, eventos);
      gravar(tmp, id, dir, 'Edit', 'a.js');
      const r = fecho(tmp, id, dir, 'Segue o que mudou.', { transcript_path: tr });
      return Boolean(r.json && r.json.decision === 'block' && /1 de 3/.test(r.json.reason));
    };
    // a mesma saida verde do caso que passa, so trocando o que se quer provar: o teste que nao cita o arquivo nao vale
    assert.ok(barra('f2', [usoEdit('e', path.join(dir, 'a.js')), usoBash('a', 'node --test test/b.test.js'),
      resultado('a', VERDE)]), 'o teste que nao cita a.js');
    // o teste focado vermelho nao vale
    assert.ok(barra('f2b', [usoEdit('e', path.join(dir, 'a.js')), usoBash('a', 'node --test test/a.test.js'),
      resultado('a', 'Exit code 1\n# pass 1\n# fail 1', true)]), 'o focado vermelho');
    // o teste focado rodado antes da edicao nao vale
    assert.ok(barra('f2c', [usoBash('a', 'node --test test/a.test.js'), resultado('a', VERDE),
      usoEdit('e', path.join(dir, 'a.js'))]), 'o focado antes da edicao');
    // a suite inteira vermelha antes nao se apaga com a prova focada da edicao de agora
    assert.ok(barra('f2d', [usoEdit('e0', path.join(dir, 'b.js')), usoBash('s', PROVA),
      resultado('s', 'Exit code 1\n# fail 3', true), usoEdit('e', path.join(dir, 'a.js')),
      usoBash('a', 'node --test test/a.test.js'), resultado('a', VERDE)]), 'a suite vermelha antes');
    // sem a chave, a prova focada nao basta
    const sem = projetoCom(tmp, 'f3', { provaDePronto: PROVA });
    fs.mkdirSync(path.join(sem, 'test'), { recursive: true });
    fs.writeFileSync(path.join(sem, 'test', 'a.test.js'), "require('../a.js');\n");
    const semChave = linhasDoTranscript(tmp, 'f3', [usoEdit('e', path.join(sem, 'a.js')),
      usoBash('a', 'node --test test/a.test.js'), resultado('a', '# pass 3\n# fail 0')]);
    gravar(tmp, 'f3', sem, 'Edit', 'a.js');
    const s = fecho(tmp, 'f3', sem, 'Segue o que mudou.', { transcript_path: semChave });
    assert.ok(s.json && s.json.decision === 'block' && /nao rodou depois/.test(s.json.reason),
      'sem a chave, a suite inteira segue cobrada: ' + s.stdout);
    assert.strictEqual(s.json.reason.indexOf('Com a prova por arquivo tocado'), -1, 'sem a chave, sem o caminho curto');
  });
});

// F1c (D828): com "provaDeCoerencia" (o grupo de coerencia do disco), a prova focada tambem cobra esse grupo verde
// depois da ultima edicao; o motivo do laco diz o caminho curto (o teste de cada arquivo e o grupo).
test('F1c: com provaDeCoerencia, a prova focada so vale com o grupo de coerencia verde depois da edicao', () => {
  comTmp((tmp) => {
    const PROVA = 'node --test test/*.test.js';
    const COERENCIA = 'node --test test/plataforma.test.js test/readme.test.js';
    const dir = projetoCom(tmp, 'c1', { provaDePronto: PROVA, provaPorArquivoTocado: true, provaDeCoerencia: COERENCIA });
    fs.mkdirSync(path.join(dir, 'test'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'test', 'a.test.js'), "require('../a.js');\n");
    const VERDE = '# pass 2\n# fail 0';
    const focado = [usoEdit('e', path.join(dir, 'a.js')), usoBash('a', 'node --test test/a.test.js'), resultado('a', VERDE)];
    const tentar = function (id, eventos) {
      const tr = linhasDoTranscript(tmp, id, eventos);
      gravar(tmp, id, dir, 'Edit', 'a.js');
      return fecho(tmp, id, dir, 'Segue o que mudou em a.js.', { transcript_path: tr });
    };
    // so o focado, sem o grupo: barra, e o motivo diz o caminho curto com o comando do grupo
    const so = tentar('c1', focado);
    assert.ok(so.json && so.json.decision === 'block' && /1 de 3/.test(so.json.reason), 'so o focado: ' + so.stdout);
    assert.match(so.json.reason, /Com a prova por arquivo tocado, basta o teste de cada arquivo de codigo mexido/);
    assert.ok(so.json.reason.indexOf(COERENCIA) !== -1, 'o motivo cita o grupo: ' + so.json.reason);
    // o focado e o grupo verde depois da edicao: passa
    assert.strictEqual(tentar('c2', focado.concat([usoBash('g', COERENCIA), resultado('g', VERDE)])).json, null,
      'o focado e o grupo verde');
    // o grupo vermelho, ou rodado antes da edicao, nao vale
    const vermelho = tentar('c3', focado.concat([usoBash('g', COERENCIA), resultado('g', 'Exit code 1\n# fail 1', true)]));
    assert.ok(vermelho.json && vermelho.json.decision === 'block' && /1 de 3/.test(vermelho.json.reason) &&
      vermelho.json.reason.indexOf(COERENCIA) !== -1, 'o grupo vermelho: ' + vermelho.stdout);
    const antes = tentar('c4', [usoBash('g', COERENCIA), resultado('g', VERDE)].concat(focado));
    assert.ok(antes.json && antes.json.decision === 'block' && /1 de 3/.test(antes.json.reason), 'o grupo antes da edicao');
  });
});

test('H15(b): pela ponte, sem a chave advisor do projeto, o advisor nao esta ligado', () => {
  const advisor = require('../scripts/lib/advisor.js');
  comTmp((tmp) => {
    const dir = path.join(tmp, 'proj');
    settingsCom(dir, 'settings.json', 'opus');
    const config = path.join(tmp, 'config-vazia');
    fs.mkdirSync(config, { recursive: true });
    assert.strictEqual(advisor.ligado(dir, { CLAUDE_CONFIG_DIR: config }), true, 'sem a ponte, a settings liga');
    assert.strictEqual(advisor.ligado(dir, { CLAUDE_CONFIG_DIR: config, SWORN_PONTE: '1' }), false, 'pela ponte');
    assert.strictEqual(advisor.ligado(dir, { CLAUDE_CONFIG_DIR: config, SWORN_PONTE: '0' }), true, 'so o "1" da ponte');
  });
});

// Item 10 do radar (D943): o "corrigido" que descreve um contorno sai como aviso ao dono, sem barrar o fecho.
test('fecho item 10: corrigido com contorno avisa o dono e nao barra', () => {
  comTmp((tmp) => {
    rodar('marcar-trabalho.js', { session_id: 'c10', cwd: tmp, tool_name: 'Edit' }, tmp);
    const r = rodar('portao-fecho.js', {
      session_id: 'c10', cwd: tmp, hook_event_name: 'Stop',
      last_assistant_message: 'Corrigido: contornei o erro com um try/catch.\n```\nℹ tests 2\nℹ pass 2\nℹ fail 0\n```'
    }, tmp);
    assert.ok(r.json && /mitigad/.test(r.json.systemMessage || ''), 'avisa: ' + r.stdout);
    assert.notStrictEqual(r.json.decision, 'block', 'nao barra: ' + r.stdout);
  });
});

test('fecho item 10: o fecho barrado por outro motivo tambem leva o aviso do contorno (revisao s380, P2)', () => {
  comTmp((tmp) => {
    rodar('marcar-trabalho.js', { session_id: 'c10b', cwd: tmp, tool_name: 'Edit' }, tmp);
    const r = rodar('portao-fecho.js', {
      session_id: 'c10b', cwd: tmp, hook_event_name: 'Stop',
      last_assistant_message: 'Corrigido: contornei o erro com um try/catch. Os testes passam.'
    }, tmp);
    assert.strictEqual(r.json && r.json.decision, 'block', 'barra pela falta de bloco: ' + r.stdout);
    assert.match(r.json.reason || '', /mitigad/, 'o motivo traz o aviso: ' + r.stdout);
  });
});

// D1024 (prova ao vivo, 2026-12-24): o teste negado pela permissao nao e "o ultimo teste que falhou". O laco cobra a prova
// pendente dizendo que a tentativa foi negada, e a parada "Preciso do dono:" fecha o turno (antes, 3 voltas e a escalada).
test('D1024: o teste negado pela permissao nao vira vermelho; o laco diz a negativa e o "Preciso do dono:" fecha', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'n1', { provaDePronto: 'npm test' });
    const NEGADA = 'This PowerShell command contains multiple operations. The following part requires approval: npm test';
    const negado = linhasDoTranscript(tmp, 'n1', [usoEdit('e', path.join(dir, 'a.js')), usoBash('a', 'npm test'),
      resultado('a', NEGADA, true)]);
    gravar(tmp, 'n1', dir, 'Edit', 'a.js');
    const r = fecho(tmp, 'n1', dir, 'Segue o que mudou em a.js.', { transcript_path: negado });
    assert.strictEqual(r.status, 0, r.stderr);
    assert.ok(r.json && r.json.decision === 'block' && /1 de 3/.test(r.json.reason), r.stdout);
    assert.ok(/nao rodou depois da ultima edicao/.test(r.json.reason), 'cobra a prova pendente: ' + r.json.reason);
    assert.ok(!/O ultimo teste que rodou nesta sessao falhou/.test(r.json.reason), 'nao diz que falhou: ' + r.json.reason);
    assert.ok(/foi negada/.test(r.json.reason) && /Preciso do dono: liberar/.test(r.json.reason), r.json.reason);
    assert.ok(/^[\n\x20-\x7E]*$/.test(r.json.reason), 'ASCII (R5)');
    // a parada declarada, sem dizer que esta pronto, fecha: o que falta e do dono
    gravar(tmp, 'n1', dir, 'Edit', 'a.js');
    const p = fecho(tmp, 'n1', dir, 'A mudanca esta em a.js; a prova nao rodou.\n\nPreciso do dono: liberar o npm test.',
      { transcript_path: negado });
    assert.strictEqual(p.status, 0, p.stderr);   // o gancho que quebra tambem sai sem JSON: so o status separa
    assert.strictEqual(p.json, null, p.stdout);
    // o vermelho de verdade seguido de uma tentativa negada segue cobrado, tambem na parada declarada (F3b)
    const dir2 = projetoCom(tmp, 'n2', { provaDePronto: 'npm test' });
    const misto = linhasDoTranscript(tmp, 'n2', [usoEdit('e', path.join(dir2, 'a.js')), usoBash('a', 'npm test'),
      resultado('a', 'Exit code 1\n# fail 1', true), usoBash('b', 'npm test'), resultado('b', NEGADA, true)]);
    gravar(tmp, 'n2', dir2, 'Edit', 'a.js');
    const v = fecho(tmp, 'n2', dir2, 'Preciso do dono: liberar o npm test.', { transcript_path: misto });
    assert.strictEqual(v.status, 0, v.stderr);
    assert.ok(v.json && v.json.decision === 'block', v.stdout);
    assert.ok(/O ultimo teste que rodou nesta sessao falhou/.test(v.json.reason) && /foi negada/.test(v.json.reason) &&
      !/Preciso do dono: liberar/.test(v.json.reason), v.json.reason);
  });
});

// D1024 (F1, prova ao vivo de 2026-12-24): a parada "Preciso do dono:" que afirma sucesso nao libera (F3b, e segue
// assim), mas o motivo do laco nao dizia por que: o modelo repetia a mesma parada e gastava as voltas.
test('D1024: a parada declarada que afirma sucesso segue barrada, e o motivo diz por que e como sair', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'f1', { provaDePronto: 'npm test' });
    const t = linhasDoTranscript(tmp, 'f1', [usoEdit('e', path.join(dir, 'a.js'))]);
    const FRASE = /parou em "Preciso do dono:" ou "Espero:", mas afirma[\s\S]*Repita a parada sem afirmar sucesso/;
    gravar(tmp, 'f1', dir, 'Edit', 'a.js');
    const r = fecho(tmp, 'f1', dir, 'Pronto, o a.js esta corrigido e funcionando.\n\nPreciso do dono: liberar o npm test.',
      { transcript_path: t });
    assert.strictEqual(r.status, 0, r.stderr);
    assert.ok(r.json && r.json.decision === 'block' && /1 de 3/.test(r.json.reason), r.stdout);
    assert.ok(FRASE.test(r.json.reason), 'diz por que a parada nao liberou: ' + r.json.reason);
    assert.ok(/^[\n\x20-\x7E]*$/.test(r.json.reason), 'ASCII (R5)');
    // sem a parada, a cobranca de sempre nao ganha a frase
    const dir2 = projetoCom(tmp, 'f2', { provaDePronto: 'npm test' });
    const t2 = linhasDoTranscript(tmp, 'f2', [usoEdit('e', path.join(dir2, 'a.js'))]);
    gravar(tmp, 'f2', dir2, 'Edit', 'a.js');
    const s = fecho(tmp, 'f2', dir2, 'Pronto, o a.js esta corrigido e funcionando.', { transcript_path: t2 });
    assert.ok(s.json && s.json.decision === 'block', s.stdout);
    assert.ok(!FRASE.test(s.json.reason), 'sem parada declarada nao ha o que explicar: ' + s.json.reason);
    // com o vermelho conhecido a parada nao libera de jeito nenhum: a frase prometeria uma saida que nao existe
    const dir3 = projetoCom(tmp, 'f3', { provaDePronto: 'npm test' });
    const t3 = linhasDoTranscript(tmp, 'f3', [usoEdit('e', path.join(dir3, 'a.js')), usoBash('a', 'npm test'),
      resultado('a', 'Exit code 1\n# fail 1', true)]);
    gravar(tmp, 'f3', dir3, 'Edit', 'a.js');
    const v = fecho(tmp, 'f3', dir3, 'Pronto, o a.js esta corrigido.\n\nPreciso do dono: liberar o npm test.',
      { transcript_path: t3 });
    assert.ok(v.json && v.json.decision === 'block' && /O ultimo teste que rodou nesta sessao falhou/.test(v.json.reason), v.stdout);
    assert.ok(!FRASE.test(v.json.reason), 'no vermelho a frase nao sai: ' + v.json.reason);
  });
});

// D1024 (ronda 1 da revisao cega): o rotulo vazio em negrito ("**Preciso do dono:**") passava por pedido, porque o
// asterisco contava como texto; e o pedido na linha logo abaixo do rotulo, que a linhaDeclarada ja junta, nao contava.
test('D1024: o rotulo de parada vazio em negrito nao libera, e o pedido na linha logo abaixo libera', () => {
  comTmp((tmp) => {
    const ANTES = 'A mudanca esta em a.js; a prova nao rodou.\n\n';
    const casos = [
      ['g1', '**Preciso do dono:**', true],
      ['g2', '__Espero:__ \n\nMais nada.', true],
      ['g3', 'Preciso do dono:\n- liberar o comando npm test', false],
      ['g4', '**Preciso do dono:** liberar o npm test.', false],
      ['g5', '**Preciso do dono:**\r\n> liberar o npm test.', false],
      // a regua horizontal e a linha em branco nao sao pedido
      ['g6', 'Preciso do dono:\n---\n', true],
      ['g7', 'Preciso do dono:\n\nliberar o npm test.', true],
      ['g8', 'Preciso do dono: - liberar o npm test', false]
    ];
    for (const [id, fim, barra] of casos) {
      const dir = projetoCom(tmp, id, { provaDePronto: 'npm test' });
      const t = linhasDoTranscript(tmp, id, [usoEdit('e', path.join(dir, 'a.js'))]);
      gravar(tmp, id, dir, 'Edit', 'a.js');
      const r = fecho(tmp, id, dir, ANTES + fim, { transcript_path: t });
      assert.strictEqual(r.status, 0, id + ': ' + r.stderr);
      if (barra) assert.ok(r.json && r.json.decision === 'block' && /1 de 3/.test(r.json.reason), id + ': ' + r.stdout);
      else assert.strictEqual(r.json, null, id + ': ' + r.stdout);
    }
  });
});

// D1024 (ronda 1): a frase do motivo cita as duas paradas e promete uma saida; aqui a "Espero:" e a saida prometida.
test('D1024: a parada "Espero:" que afirma sucesso leva a frase, e repetida sem afirmar libera na mesma sessao', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'h1', { provaDePronto: 'npm test' });
    const t = linhasDoTranscript(tmp, 'h1', [usoEdit('e', path.join(dir, 'a.js'))]);
    gravar(tmp, 'h1', dir, 'Edit', 'a.js');
    const r = fecho(tmp, 'h1', dir, 'Pronto, o a.js esta corrigido e funcionando.\n\nEspero: o dono liberar o npm test.',
      { transcript_path: t });
    assert.strictEqual(r.status, 0, r.stderr);
    assert.ok(r.json && r.json.decision === 'block' && /1 de 3/.test(r.json.reason), r.stdout);
    assert.ok(/parou em "Preciso do dono:" ou "Espero:", mas afirma[\s\S]*Repita a parada sem afirmar sucesso/.test(r.json.reason),
      r.json.reason);
    const s = fecho(tmp, 'h1', dir, 'O a.js mudou; a prova nao rodou e nada foi verificado.\n\nEspero: o dono liberar o npm test.',
      { transcript_path: t });
    assert.strictEqual(s.status, 0, s.stderr);
    assert.strictEqual(s.json, null, s.stdout);
  });
});

// D1024 (ronda 2): a linha de baixo que e outro rotulo vazio nao e pedido ("Preciso do dono:" e "Espero:" sem nada).
test('D1024: dois rotulos de parada vazios seguidos nao liberam, e o segundo rotulo com pedido libera', () => {
  comTmp((tmp) => {
    const ANTES = 'A mudanca esta em a.js; a prova nao rodou.\n\n';
    const casos = [
      ['k1', 'Preciso do dono:\nEspero:', true],
      ['k2', '**Preciso do dono:**\n**Espero:**\n', true],
      ['k3', 'Preciso do dono:\r\n> Waiting on:', true],
      ['k4', 'Preciso do dono:\nEspero: o dono liberar o npm test.', false]
    ];
    for (const [id, fim, barra] of casos) {
      const dir = projetoCom(tmp, id, { provaDePronto: 'npm test' });
      const t = linhasDoTranscript(tmp, id, [usoEdit('e', path.join(dir, 'a.js'))]);
      gravar(tmp, id, dir, 'Edit', 'a.js');
      const r = fecho(tmp, id, dir, ANTES + fim, { transcript_path: t });
      assert.strictEqual(r.status, 0, id + ': ' + r.stderr);
      if (barra) assert.ok(r.json && r.json.decision === 'block' && /1 de 3/.test(r.json.reason), id + ': ' + r.stdout);
      else assert.strictEqual(r.json, null, id + ': ' + r.stdout);
    }
  });
});

test('#89: a prova vazia do gancho e dita mesmo com o vermelho de antes no transcript', () => {
  comTmp((tmp) => {
    const pnf = require('../scripts/lib/prova-no-fecho.js');
    const dir = projetoCom(tmp, 'z', { provaDePronto: 'node prova.js' });
    fs.writeFileSync(path.join(dir, 'prova.js'), 'console.log("# tests 0"); console.log("# fail 0");');
    const edicao = usoEdit('e', path.join(dir, 'a.js'));
    const vermelha = [usoBash('p', 'node prova.js'), resultado('p', 'Exit code 1\n# fail 1', true)];
    const vaziaNoTranscript = [usoBash('v', 'node prova.js'), resultado('v', '# tests 0\n# fail 0')];
    const fechar = (id, linhas) => {
      const tr = linhasDoTranscript(tmp, id, linhas);
      gravar(tmp, id, dir, 'Edit', 'a.js');
      return fechoComClaudeEmTmp(tmp, id, dir, 'Segue o que mudou.', { transcript_path: tr });
    };
    const motivo = (id, linhas) => {
      const r = fechar(id, linhas);
      assert.ok(r.json && r.json.decision === 'block', r.stdout);
      return r.json.reason;
    };
    const zeros = (m) => m.split('a prova rodou zero testes').length - 1;
    const VERMELHO = /O ultimo teste que rodou nesta sessao falhou/;
    // sem a chave o gancho nao roda nada: a vazia do transcript, com o vermelho, segue calada
    const calada = motivo('z0', vermelha.concat(edicao, vaziaNoTranscript));
    assert.ok(VERMELHO.test(calada), calada);
    assert.strictEqual(zeros(calada), 0, calada);
    pnf.ligar(dir, 'node prova.js', { CLAUDE_CONFIG_DIR: path.join(tmp, 'claude') });
    const m = motivo('z1', vermelha.concat(edicao));
    assert.ok(VERMELHO.test(m), m);
    assert.strictEqual(zeros(m), 1, m);
    // sem vermelho, com a vazia do transcript e a do gancho, a linha sai uma vez so
    const uma = motivo('z2', [edicao].concat(vaziaNoTranscript));
    assert.strictEqual(zeros(uma), 1, uma);
    // a prova do gancho que roda testes e passa segue liberando, apesar do vermelho de antes
    fs.writeFileSync(path.join(dir, 'prova.js'), 'console.log("# tests 3"); console.log("# fail 0");');
    assert.strictEqual(fechar('z3', vermelha.concat(edicao)).json, null);
  });
});

// D998 + #105: enquanto algo roda, o teste de quem usa o modulo ainda nao e cobrado
test('#105: com a espera declarada o fecho nao cobra o teste de quem usa; no fim, cobra', () => {
  comTmp((tmp) => {
    const dir = projetoCom(tmp, 'q105', {});
    comum.repo(dir, { 'src/preco.js': 'module.exports = 1;\n', 'test/preco.test.js': "require('../src/preco');\n" });
    gravar(tmp, 'q1', dir, 'Edit', 'src/preco.js');
    const espera = fecho(tmp, 'q1', dir, 'Pronto, mudei o preco.\n\nEspero: a suite inteira em segundo plano.');
    assert.ok(!/quem usa/.test(espera.stdout), espera.stdout);
    gravar(tmp, 'q2', dir, 'Edit', 'src/preco.js');
    assert.match(fecho(tmp, 'q2', dir, 'Pronto, mudei o preco.').stdout, /quem usa/);
  });
});
