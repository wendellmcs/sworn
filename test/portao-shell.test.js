'use strict';
// F3a (D828): o portao-shell.js e o depois-do-shell.js rodam varios ganchos num processo so (io.rodarJuntos) e
// juntam as saidas (io.juntarSaidas). A prova de equivalencia: com a mesma entrada, o processo unico da o mesmo que
// os ganchos antigos, cada um sozinho, juntados.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const io = require('../scripts/lib/io.js');
const { pasta, rodar, repo } = require('./lib/comum.js');

const IO = path.join(__dirname, '..', 'scripts', 'lib', 'io.js');
const negar = (m) => ({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: m } });
const contexto = (ev, m, extra) => ({ hookSpecificOutput: Object.assign({ hookEventName: ev, additionalContext: m }, extra) });

test('F3a: juntarSaidas - a 1a negacao vale e nada mais se soma a ela', () => {
  const j = io.juntarSaidas([contexto('PreToolUse', 'a'), negar('primeira'), negar('segunda')], 'PreToolUse');
  assert.deepStrictEqual(j, negar('primeira'));
});

test('F3a: juntarSaidas - contexto e aviso se somam, o updatedInput e o do 1o que o traz, sem nada e null', () => {
  const j = io.juntarSaidas([null, contexto('PreToolUse', 'um', { updatedInput: { command: 'x' } }),
    { systemMessage: 'ao dono' }, contexto('PreToolUse', 'dois', { updatedInput: { command: 'y' } }), 'torto'],
  'PreToolUse');
  assert.deepStrictEqual(j, { systemMessage: 'ao dono', hookSpecificOutput: { hookEventName: 'PreToolUse',
    additionalContext: 'um\n\ndois', updatedInput: { command: 'x' } } });
  assert.strictEqual(io.juntarSaidas([null, undefined, {}], 'PreToolUse'), null);
  assert.strictEqual(io.juntarSaidas([], 'PostToolUse'), null);
});

test('F3a: juntarSaidas - no PostToolUse o bloqueio vale e os motivos se somam', () => {
  const j = io.juntarSaidas([contexto('PostToolUse', 'marcou'), { decision: 'block', reason: 'voltou a.js',
    hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: 'voltou a.js' } }], 'PostToolUse');
  assert.deepStrictEqual(j, { decision: 'block', reason: 'voltou a.js',
    hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: 'marcou\n\nvoltou a.js' } });
});

// Ganchos de brinquedo, cada um um arquivo (o require carrega cada script uma vez so).
function ganchos(corpos) {
  const dir = pasta('ganchos-f3a');
  return corpos.map(function (corpo, i) {
    const f = path.join(dir, 'g' + i + '.js');
    fs.writeFileSync(f, "'use strict';\nconst io = require(" + JSON.stringify(IO) + ');\n' + corpo + '\n');
    return f;
  });
}

test('F3a: rodarJuntos - cada gancho le a mesma entrada (copia) e da a sua decisao, em ordem', () => {
  const fs2 = ganchos([
    // muda a propria copia: o seguinte nao ve
    'io.blindar(function () { io.lerEntrada(function (e) { e.tool_input.command = "mudado"; io.permitir(); }); });',
    'io.blindar(function () { io.lerEntrada(function (e) { io.negarFerramenta("viu " + e.tool_input.command); }); });',
    // sem decisao nenhuma: null, como o gancho sozinho que sai sem escrever
    'io.blindar(function () { io.lerEntrada(function () {}); });'
  ]);
  const saidas = io.rodarJuntos({ tool_input: { command: 'ls' } }, fs2);
  assert.deepStrictEqual(saidas, [null, negar('viu ls'), null]);
});

test('F3a: rodarJuntos - a 1a decisao vale mesmo com o gancho engolindo a parada', () => {
  const fs2 = ganchos([
    'io.blindar(function () { io.lerEntrada(function () { try { io.negarFerramenta("nega"); } catch (x) { /* engole */ } io.permitir({ systemMessage: "depois" }); }); });',
    'io.blindar(function () { io.lerEntrada(function () { io.permitir(' + JSON.stringify(contexto('PreToolUse', 'ok')) + '); }); });'
  ]);
  assert.deepStrictEqual(io.rodarJuntos({}, fs2), [negar('nega'), contexto('PreToolUse', 'ok')]);
});

// Num processo filho (no processo do teste, um process.exit levaria o relatorio junto): o gancho que quebra, dentro
// ou fora do blindar, libera sem opiniao, e nem encerra o processo nem leva a decisao dos outros.
test('F3a: rodarJuntos (processo) - o que quebra libera sem parar os outros nem apagar a negacao', () => {
  const gs = ganchos([
    'io.blindar(function () { io.lerEntrada(function () { io.negarFerramenta("nega"); }); });',
    'io.blindar(function () { io.lerEntrada(function () { throw new Error("quebrou"); }); });',
    'throw new Error("quebrou fora do blindar");',
    'io.blindar(function () { io.lerEntrada(function () { io.permitir(' + JSON.stringify(contexto('PreToolUse', 'ok')) + '); }); });'
  ]);
  const combinador = path.join(path.dirname(gs[0]), 'combinador.js');
  fs.writeFileSync(combinador, "'use strict';\nconst io = require(" + JSON.stringify(IO) + ');\n' +
    'io.blindar(function () { io.lerEntrada(function (e) { process.stdout.write(JSON.stringify(io.rodarJuntos(e, ' +
    JSON.stringify(gs) + '))); process.exit(0); }); });\n');
  const r = rodar(combinador, [], { entrada: {} });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.deepStrictEqual(JSON.parse(r.stdout), [negar('nega'), null, null, contexto('PreToolUse', 'ok')]);
  assert.match(r.stderr, /portao falhou e liberou por seguranca: Error: quebrou\n/);
  assert.match(r.stderr, /portao falhou e liberou por seguranca: Error: quebrou fora do blindar/);
});

// P4.1 (R5): a saida do processo unico so se escreve no fim. O portao lento depois de uma negacao segurava a negacao ate o
// prazo do gancho (40 s), e o Claude Code, sem saida nenhuma, deixava o comando passar.
test('P4.1: rodarJuntos - com `parar`, a fila acaba na saida que ele aceita; sem ele, roda todos', () => {
  const corpos = ['io.blindar(function () { io.lerEntrada(function () { io.permitir({ systemMessage: "um" }); }); });',
    'io.blindar(function () { io.lerEntrada(function () { io.negarFerramenta("nega"); }); });',
    'io.blindar(function () { io.lerEntrada(function () { io.permitir({ systemMessage: "tres" }); }); });'];
  assert.deepStrictEqual(io.rodarJuntos({}, ganchos(corpos), io.nega), [{ systemMessage: 'um' }, negar('nega')]);
  assert.strictEqual(io.rodarJuntos({}, ganchos(corpos)).length, 3);
  // so a negacao encerra: quem pergunta ou libera deixa os de tras falarem
  for (const d of ['ask', 'allow']) assert.strictEqual(io.nega({ hookSpecificOutput: { permissionDecision: d } }), false, d);
});

test('P4.1: o portao que lanca ou que demora depois do destrutivo nao derruba a negacao dele', () => {
  const copia = path.join(pasta('portao-shell-plantado'), 'scripts');
  fs.cpSync(path.join(__dirname, '..', 'scripts'), copia, { recursive: true });
  const dir = repo(pasta('portao-shell-plantado-repo'), { 'a.js': 'a\n' });
  const tmp = pasta('portao-shell-plantado-tmp');
  const plantas = { lanca: 'throw new Error("plantado");',
    demora: 'Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60000);' };
  for (const [nome, corpo] of Object.entries(plantas)) {
    fs.writeFileSync(path.join(copia, 'portao-estilo.js'), "'use strict';\n" + corpo + '\n');
    const r = rodar(path.join(copia, 'portao-shell.js'), [], { cwd: dir, prazo: 30000, env: { SWORN_TMP: tmp },
      entrada: { session_id: 'p41-' + nome, cwd: dir, hook_event_name: 'PreToolUse', tool_name: 'Bash',
        tool_input: { command: 'git reset --hard' } } });
    assert.strictEqual(r.status, 0, nome + ': ' + r.stderr);
    assert.match(r.stdout, /"permissionDecision":"deny"/, nome);
  }
});

// Ponta a ponta, pelo processo: o script novo contra os ganchos antigos, cada um sozinho, juntados. Cada lado com a
// sua sessao (o aviso do cd solto muda na 2a vez da mesma sessao) e o mesmo estado de partida (`antes`, por sessao).
// Alem da igualdade, cada caso confere o que tem de sair: o juntarSaidas dos dois lados nao prova a juncao sozinho.
function comparar(dir, tmp, script, antigos, casos) {
  return casos.map(function (caso, i) {
    const lado = function (sid, scripts) {
      if (caso.antes) caso.antes(sid);
      const rs = scripts.map((s) => rodar('scripts/' + s, [], { cwd: dir,
        entrada: Object.assign({}, caso.entrada, { session_id: sid }), env: { SWORN_TMP: tmp } }));
      for (const r of rs) assert.strictEqual(r.status, 0, r.stderr);
      if (caso.depois) caso.depois(sid);
      return rs.map((r) => (r.stdout.trim() ? JSON.parse(r.stdout) : null));
    };
    // o carimbo de hora (a pasta da copia do conferir-depois) muda de um lado para o outro
    const semHora = (o) => JSON.parse(JSON.stringify(o).replace(/\d{4}-\d\d-\d\dT[\d-]+Z/g, '<hora>'));
    const esperado = io.juntarSaidas(lado('f3a-v' + i, antigos), caso.entrada.hook_event_name);
    const [obtido] = lado('f3a-n' + i, [script]);
    assert.deepStrictEqual(semHora(obtido), semHora(esperado), caso.entrada.tool_input.command);
    return obtido;
  });
}

const motivoDe = (s) => s && s.hookSpecificOutput && s.hookSpecificOutput.permissionDecision === 'deny' &&
  s.hookSpecificOutput.permissionDecisionReason;

test('F3a: portao-shell.js da o mesmo que os tres portoes sozinhos, e cada um decide la dentro', () => {
  const dir = repo(pasta('portao-shell'), { 'src/b.js': 'b\n' });
  const tmp = pasta('portao-shell-tmp');
  const sworn = path.join(dir, '.claude', 'sworn');
  fs.mkdirSync(sworn, { recursive: true });
  fs.writeFileSync(path.join(sworn, 'projeto.json'), JSON.stringify({ marchaPadrao: 'padrao' }));
  fs.writeFileSync(path.join(sworn, 'design.json'), JSON.stringify({ cores: ['#ff6600'], raios: ['4px'],
    espacos: ['4px'], sombras: [], antiReferencias: [] }));
  fs.writeFileSync(path.join(dir, 'src', 'b.js'), 'b mudado\n');
  const pre = (comando) => ({ hook_event_name: 'PreToolUse', cwd: dir, tool_name: 'Bash', tool_input: { command: comando } });
  // o commit so e negado na sessao que mexeu no codigo: cada lado marca o arquivo tocado na propria sessao
  const tocou = (sid) => assert.strictEqual(rodar('scripts/marcar-trabalho.js', [], { cwd: dir, env: { SWORN_TMP: tmp },
    entrada: { session_id: sid, cwd: dir, hook_event_name: 'PostToolUse', tool_name: 'Write',
      tool_input: { file_path: path.join(dir, 'src', 'b.js') } } }).status, 0);
  const [destrutivo, cd, passa, estilo, commit, dois, estiloECommit, destrutivoEEstilo] = comparar(dir, tmp, 'portao-shell.js',
    ['portao-destrutivo.js', 'portao-estilo.js', 'portao-commit.js'], [
      { entrada: pre('git reset --hard') },
      { entrada: pre('cd sub && ls') },
      { entrada: pre('ls') },
      { entrada: pre("cat > src/a.css <<'EOF'\n.x{color:#123456}\nEOF") },
      { entrada: pre('git commit -m x'), antes: tocou },
      // dois portoes negam o mesmo comando: vale o 1o da fila (destrutivo antes do commit)
      { entrada: pre('git commit -m x && git reset --hard'), antes: tocou },
      // o estilo e o commit negam o mesmo comando: vale o estilo, o 2o da fila, antes do commit
      { entrada: pre("git commit -m x && cat > src/a.css <<'EOF'\n.x{color:#123456}\nEOF"), antes: tocou },
      // o destrutivo e o estilo negam o mesmo comando: vale o destrutivo, o 1o da fila
      { entrada: pre("git reset --hard && cat > src/a.css <<'EOF'\n.x{color:#123456}\nEOF") }
    ]);
  assert.match(motivoDe(destrutivo), /git reset --hard/);
  assert.match(cd.hookSpecificOutput.updatedInput.command, /^\( cd sub && ls/);
  assert.strictEqual(passa, null);
  assert.match(motivoDe(estilo), /src\/a\.css/);
  assert.match(motivoDe(commit), /src\/b\.js/);
  assert.match(motivoDe(dois), /git reset --hard/);
  assert.doesNotMatch(motivoDe(dois), /src\/b\.js/);
  assert.match(motivoDe(estiloECommit), /src\/a\.css/);
  assert.doesNotMatch(motivoDe(estiloECommit), /src\/b\.js/);
  // o motivo do destrutivo cita o comando inteiro (com o .css): a marca dele e a trava 5
  assert.match(motivoDe(destrutivoEEstilo), /^sworn - comando destrutivo barrado \(trava 5\)/);
});

// Pendencia #6 (0.38.0): o escape do comandosLiberados decidia dentro de um try; no portao-shell.js o io.permitir lanca
// a PARADA, o catch a engolia e o portao-destrutivo seguia ate o fim: a decisao saia certa (a 1a vale), mas a marca do
// aviso do cd solto e o balde do destrutivo eram gravados para um comando que o dono liberou.
test('pendencia #6: no portao-shell.js o comando liberado para o portao, sem marcar o aviso do cd nem encher balde', () => {
  const dir = pasta('portao-shell-liberado');
  const tmp = pasta('portao-shell-liberado-tmp');
  fs.mkdirSync(path.join(dir, '.claude', 'sworn'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'projeto.json'), JSON.stringify({
    plataforma: { so: 'linux', shell: 'bash' }, comandosLiberados: ['^cd sub && git status$', '^rm -rf \\./build$'] }));
  const shell = (comando) => {
    const r = rodar('scripts/portao-shell.js', [], { cwd: dir, env: { SWORN_TMP: tmp },
      entrada: { session_id: 'p6', cwd: dir, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: comando } } });
    assert.strictEqual(r.status, 0, r.stderr);
    return r.stdout.trim() ? JSON.parse(r.stdout) : null;
  };
  const sessao = () => {
    const f = path.join(tmp, 'sworn', 'p6.json');
    return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
  };
  assert.strictEqual(shell('cd sub && git status'), null, 'o escape declarado libera calado');
  assert.strictEqual(shell('rm -rf ./build'), null, 'o escape declarado libera calado');
  assert.strictEqual(sessao(), null, 'o comando liberado nao grava nada na sessao: ' + JSON.stringify(sessao()));
  // o efeito que o dono ve: o 1o cd solto de verdade da sessao ainda traz o aviso inteiro
  const corrigido = shell('cd outra && git status');
  assert.ok(corrigido && corrigido.hookSpecificOutput, 'o cd solto nao liberado tinha de sair corrigido: ' + JSON.stringify(corrigido));
  assert.match(corrigido.hookSpecificOutput.updatedInput.command, /^\( cd outra && git status/);
  assert.match(corrigido.hookSpecificOutput.additionalContext || '', /cd solto/i, JSON.stringify(corrigido));
});

// P14 (A1-06): o Monitor do Claude Code roda o `command` no shell da ferramenta Bash, e o matcher do shell nao o
// casava: o apagar pelo Monitor nao passava pela trava 5. Agora casa, e os portoes o leem como Bash, tambem no Windows.
test('P14: o Monitor passa pelos portoes do shell, lido como Bash', () => {
  const hooks = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'hooks', 'hooks.json'), 'utf8')).hooks;
  const doShell = hooks.PreToolUse.find((g) => (g.hooks || []).some((h) => /portao-shell\.js$/.test((h.args || [])[0])));
  assert.ok(doShell, 'nenhum grupo PreToolUse chama o portao-shell.js');
  assert.ok(doShell.matcher.split('|').includes('Monitor'), doShell.matcher);
  const dir = pasta('portao-shell-monitor');
  const tmp = pasta('portao-shell-monitor-tmp');
  fs.mkdirSync(path.join(dir, '.claude', 'sworn'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'projeto.json'), JSON.stringify({
    plataforma: { so: 'win32', shell: 'powershell' } }));
  const monitor = (entradaDaFerramenta) => {
    const r = rodar('scripts/portao-shell.js', [], { cwd: dir, env: { SWORN_TMP: tmp },
      entrada: { session_id: 'p14', cwd: dir, hook_event_name: 'PreToolUse', tool_name: 'Monitor',
        tool_input: Object.assign({ description: 'ensaio', timeout_ms: 1000 }, entradaDaFerramenta) } });
    assert.strictEqual(r.status, 0, r.stderr);
    return r.stdout.trim() ? JSON.parse(r.stdout) : null;
  };
  const apagar = ['rm', '-rf', '/'].join(' ');
  assert.match(motivoDe(monitor({ command: apagar })) || '', /^sworn - comando destrutivo barrado \(trava 5\)/);
  // a armadilha do Bash (o grep -c antes do &&) vale no Monitor; lido como PowerShell, nao seria conferida
  assert.match(motivoDe(monitor({ command: 'grep -c x a.txt && ls' })) || '', /grep -c/);
  assert.strictEqual(monitor({ command: 'ls && pwd' }), null, 'no Windows, o && do Bash nao e erro do PowerShell');
  assert.strictEqual(monitor({ ws: { url: 'wss://ensaio.invalid/x' } }), null, 'o Monitor de WebSocket passa');
});

test('F3a: depois-do-shell.js da o mesmo que o marcar-trabalho e o conferir-depois sozinhos, e os dois rodam', () => {
  const dir = repo(pasta('depois-shell'), { 'src/b.js': 'b\n', 'fora.txt': 'f\n' });
  const tmp = pasta('depois-shell-tmp');
  const sworn = path.join(dir, '.claude', 'sworn');
  fs.mkdirSync(sworn, { recursive: true });
  fs.writeFileSync(path.join(sworn, 'projeto.json'), JSON.stringify({ marchaPadrao: 'padrao' }));
  fs.writeFileSync(path.join(sworn, 'escopo.md'), '# Escopo\n**Objetivo:** F3a\n## Dentro\n- src/**\n');
  // cada lado abre o turno (o escopo da abertura) e o shell muda o versionado fora do escopo; o conferir-depois o
  // devolve pelo git e bloqueia com o aviso
  const abrirEMudar = (sid) => {
    assert.strictEqual(rodar('scripts/abrir-turno.js', [], { cwd: dir, env: { SWORN_TMP: tmp },
      entrada: { session_id: sid, cwd: dir, hook_event_name: 'UserPromptSubmit', prompt: 'mude o b' } }).status, 0);
    fs.writeFileSync(path.join(dir, 'fora.txt'), 'mudado\n');
  };
  const voltou = () => assert.strictEqual(fs.readFileSync(path.join(dir, 'fora.txt'), 'utf8'), 'f\n');
  const [saida] = comparar(dir, tmp, 'depois-do-shell.js', ['marcar-trabalho.js', 'conferir-depois.js'], [
    { entrada: { hook_event_name: 'PostToolUse', cwd: dir, tool_name: 'Bash', tool_input: { command: 'node muda.js' },
      tool_response: { stdout: '', stderr: '' } }, antes: abrirEMudar, depois: voltou }
  ]);
  assert.strictEqual(saida.decision, 'block');
  assert.match(saida.reason, /fora\.txt/);
  // e o marcar-trabalho rodou no processo junto: a sessao nova tem o trabalho do turno marcado
  const s = JSON.parse(fs.readFileSync(path.join(tmp, 'sworn', 'f3a-n0.json'), 'utf8'));
  assert.strictEqual(s.trabalhoReal, true);
});


// D945 (pedido 286, estudo A): no modo auto, o comando que o gancho reescreve tira o veredito do modo auto dele e de
// todas as chamadas da mesma resposta. No modo auto o cd solto nega com a forma certa (so aquela chamada volta), e o cd
// para a propria pasta da chamada (o cwd), em qualquer ponto do comando (D984), nao e solto: a pasta que fica e a mesma.
test('D945: no modo auto o cd solto nega sem reescrever; o cd para a pasta atual passa nos dois modos', () => {
  const dir = pasta('portao-shell-auto');
  const tmp = pasta('portao-shell-auto-tmp');
  fs.mkdirSync(path.join(dir, '.claude', 'sworn'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'projeto.json'), JSON.stringify({ plataforma: { so: 'linux', shell: 'bash' } }));
  const shell = (comando, modo) => {
    const r = rodar('scripts/portao-shell.js', [], { cwd: dir, env: { SWORN_TMP: tmp, CLAUDE_PROJECT_DIR: '' }, entrada: { session_id: 'd945',
      cwd: dir, permission_mode: modo, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: comando } } });
    assert.strictEqual(r.status, 0, r.stderr);
    return r.stdout.trim() ? JSON.parse(r.stdout) : null;
  };
  const auto = shell('cd outra && git status', 'auto');
  assert.match(motivoDe(auto) || '', /cd solto/, JSON.stringify(auto));
  assert.match(motivoDe(auto), /modo auto/);
  assert.match(motivoDe(auto), /\( cd "<pasta>" && <comando> \)/, 'a forma certa vem no motivo');
  assert.strictEqual(auto.hookSpecificOutput.updatedInput, undefined);
  // fora do modo auto, a reescrita de antes (D486)
  assert.match(shell('cd outra && git status', 'default').hookSpecificOutput.updatedInput.command, /^\( cd outra && git status/);
  // o cd para a pasta atual, em cada grafia, passa calado nos dois modos
  const barra = dir.replace(/\\/g, '/');
  const formas = ['"' + barra + '"', '"' + barra + '/"', "'" + dir + "'", '.', './'];
  if (/^[A-Za-z]:/.test(barra)) {
    formas.push('"' + barra.replace(/^([A-Za-z]):/, (m, d) => '/' + d.toLowerCase()) + '"');
    formas.push('"' + barra.toUpperCase() + '"');
  }
  for (const forma of formas) {
    for (const modo of ['auto', 'default']) {
      assert.strictEqual(shell('cd ' + forma + ' && git status', modo), null, forma + ' ' + modo);
    }
  }
  // o que nao e a pasta atual, ou nao se le como texto puro, segue solto
  for (const c of ['cd "' + barra + '" && cd outra && ls', 'cd "' + barra + '/sub" && ls', 'cd "$HOME" && ls',
    'cd ~ && ls', 'cd - && ls', 'cd outra; ls; true && cd "' + barra + '"']) {
    assert.ok(motivoDe(shell(c, 'auto')), c);
  }
  // D984: em qualquer ponto do comando, e a volta garantida para ela desfaz o cd de antes
  for (const c of ['cd "' + barra + '"; ls', 'ls && cd "' + barra + '" && ls', 'cd outra; ls; cd "' + barra + '" && ls']) {
    assert.strictEqual(shell(c, 'auto'), null, c);
  }
  // revisao cega da D945: fora do Windows a caixa conta e o `/a/` nao e unidade
  const solto = (c, cwd, windows) => !!require('../scripts/lib/shell.js').cdSolto(c, 'Bash', null, cwd, windows);
  assert.strictEqual(solto('cd /a/repo && x', '/a/Repo', false), true);
  assert.strictEqual(solto('cd /a/Repo/ && x', '/a/Repo', false), false);
  assert.strictEqual(solto('cd /c/obra/X && y', 'C:\\obra\\x', true), false);
  assert.strictEqual(solto('cd C:/a && y', 'C:\\a', false), true, 'barra invertida e nome no Linux');
});

// D1033 (#72): o Claude Code 2.1.353 consertou o modo auto que recusava a chamada mudada por gancho. Dele em diante o
// cd solto volta a se consertar sozinho no modo auto (a reescrita da D486); antes dele, ou sem a versao lida na
// transcricao, a negacao da D945.
test('D1033: no modo auto do Claude Code 2.1.353 ou mais novo o cd solto volta a ser consertado; antes, nega', () => {
  const dir = pasta('portao-shell-d1033');
  const tmp = pasta('portao-shell-d1033-tmp');
  fs.mkdirSync(path.join(dir, '.claude', 'sworn'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'projeto.json'), JSON.stringify({ plataforma: { so: 'linux', shell: 'bash' } }));
  const transcricao = (versao) => {
    const arquivo = path.join(tmp, 'sessao-' + versao + '.jsonl');
    fs.mkdirSync(tmp, { recursive: true });
    fs.writeFileSync(arquivo, JSON.stringify({ type: 'user', version: versao, message: { content: 'oi' } }) + '\n' +
      JSON.stringify({ type: 'assistant', version: versao, message: { model: 'claude-haiku-5-5', content: [] } }) + '\n');
    return arquivo;
  };
  let n = 0;
  const shell = (comando, versao, extra) => {
    const r = rodar('scripts/portao-shell.js', [], { cwd: dir, env: { SWORN_TMP: tmp, CLAUDE_PROJECT_DIR: '' },
      entrada: Object.assign({ session_id: 'd1033-' + (++n), cwd: dir, permission_mode: 'auto', hook_event_name: 'PreToolUse',
        tool_name: 'Bash', tool_input: { command: comando, timeout: 5000 },
        transcript_path: versao ? transcricao(versao) : undefined }, extra) });
    assert.strictEqual(r.status, 0, r.stderr);
    return r.stdout.trim() ? JSON.parse(r.stdout) : null;
  };
  const contadores = () => {
    const f = path.join(tmp, 'sworn', 'd1033-' + n + '.json');
    return fs.existsSync(f) ? (JSON.parse(fs.readFileSync(f, 'utf8')).contadores || {}) : {};
  };
  for (const versao of ['2.1.353', '2.1.358', '2.2.0']) {
    const novo = shell('cd outra && git status', versao);
    assert.ok(novo && !motivoDe(novo), versao + ': nada se nega: ' + JSON.stringify(novo));
    assert.match(novo.hookSpecificOutput.updatedInput.command, /^\( cd outra && git status/, versao);
    assert.strictEqual(novo.hookSpecificOutput.updatedInput.timeout, 5000, 'o resto da chamada segue igual');
    assert.strictEqual(novo.hookSpecificOutput.permissionDecision, undefined, 'a permissao de sempre segue');
    assert.strictEqual(contadores().cd_solto, undefined, 'o conserto nao enche o balde de bloqueio');
  }
  for (const versao of ['2.1.352', '2.1.296', null]) {
    const velho = shell('cd outra && git status', versao);
    assert.match(motivoDe(velho) || '', /cd solto/, versao + ': ' + JSON.stringify(velho));
    assert.match(motivoDe(velho), /modo auto/);
    assert.match(motivoDe(velho), /2\.1\.353/, 'o motivo diz de que versao em diante o sworn conserta sozinho');
    assert.strictEqual(velho.hookSpecificOutput.updatedInput, undefined, versao + ': nada se reescreve');
    assert.strictEqual(contadores().cd_solto, 1);
  }
  // o que nao da para envolver segue negado no Claude Code consertado, sem a linha do modo auto (nada a reenviar "igual")
  const ps = shell('Set-Location outra; git status', '2.1.358', { tool_name: 'PowerShell' });
  assert.match(motivoDe(ps) || '', /cd solto/, JSON.stringify(ps));
  assert.doesNotMatch(motivoDe(ps), /modo auto/);
  // sem cd solto nada muda nem se le
  assert.strictEqual(shell('git status', '2.1.358'), null);
  assert.strictEqual(shell('git status', '2.1.100'), null);
});

// D996 (decisao do dono, 2026-12-19): o `cd` para fora do projeto passa; dentro dele a trava continua.
test('D996: o cd para fora do projeto passa; o de dentro, o que nao se le e o atalho seguem soltos', (t) => {
  const base = fs.realpathSync.native(pasta('portao-shell-fora'));
  const dir = path.join(base, 'proj');
  const fora = path.join(base, 'fora');
  const tmp = pasta('portao-shell-fora-tmp');
  [path.join(dir, '.claude', 'sworn'), path.join(dir, 'sub'), path.join(fora, 'sub'), path.join(base, 'proj-2')].forEach((p) => {
    fs.mkdirSync(p, { recursive: true });
  });
  fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'projeto.json'), JSON.stringify({ plataforma: { so: 'linux', shell: 'bash' } }));
  const shell = (comando, cwd, harness) => {
    const env = { SWORN_TMP: tmp, CLAUDE_PROJECT_DIR: harness || '' };
    const r = rodar('scripts/portao-shell.js', [], { cwd: dir, env, entrada: { session_id: 'd996', cwd: cwd || dir,
      permission_mode: 'auto', hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: comando } } });
    assert.strictEqual(r.status, 0, r.stderr);
    // so a saida vazia e passar: o comando reescrito ou um aviso volta como veio
    return r.stdout.trim() ? motivoDe(JSON.parse(r.stdout)) || r.stdout : 'passa';
  };
  const b = (p) => p.replace(/\\/g, '/');
  const F = b(fora);
  const D = b(dir);
  const passam = ['cd "' + F + '" && ls', "cd '" + F + "/sub'; ls", 'cd .. && ls', 'cd ../fora && ls', 'cd sub/../.. && ls',
    'cd "' + b(base) + '/proj-2" && ls', 'ls; cd "' + F + '"', 'cd "' + F + '"; ls; cd "' + D + '" && ls'];
  if (process.platform === 'win32') passam.push('cd "' + F.replace(/^([A-Za-z]):/, (m, d) => '/' + d.toLowerCase()) + '" && ls');
  for (const c of passam) assert.strictEqual(shell(c), 'passa', c);
  const soltos = ['cd sub && ls', 'cd "' + D + '/sub" && ls', 'cd "' + F + '/../proj/sub" && ls', 'cd "' + F + '" && cd sub && ls',
    'cd "' + F + '" && cd ../proj/sub && ls', 'cd sub && cd "' + F + '" && ls', 'cd "$X" && ls', 'cd ../fo* && ls', 'cd && ls',
    'pushd "' + F + '" && ls'];
  // no Windows //srv/x e a rede, que segue solta; fora dele e a pasta /srv/x desta maquina, de fora do projeto
  if (process.platform === 'win32') soltos.push('cd //srv/x && ls');
  else assert.strictEqual(shell('cd //srv/x && ls'), 'passa', 'fora do Windows, //srv/x e pasta de fora');
  for (const c of soltos) assert.match(shell(c), /cd solto/, c);
  // a pasta que o harness diz e projeto mesmo sem projeto.json, e de fora so a volta para a propria raiz passa
  assert.match(shell('cd "' + F + '/sub" && ls', dir, fora), /cd solto/);
  assert.match(shell('cd "' + D + '/sub" && ls', fora, dir), /cd solto/);
  assert.strictEqual(shell('cd "' + D + '" && ls', fora, dir), 'passa', 'de fora, a volta para a raiz');
  assert.match(shell('cd "' + D + '" && ls', path.join(dir, 'sub'), dir), /cd solto/, 'de dentro, a raiz ainda e outra pasta');
  assert.strictEqual(shell('cd sub && ls', fora, dir), 'passa', 'de fora para fora');
  assert.match(shell('cd sub && ls', fora), /cd solto/, 'sem projeto dito por ninguem, a pasta do comando conta como ele');
  const solto = (c, cwd, windows, raizes) => !!require('../scripts/lib/shell.js').cdSolto(c, 'Bash', null, cwd, windows, raizes);
  assert.strictEqual(solto('cd /a/Repo && x', '/a/repo', false, ['/a/repo']), false, 'fora do Windows a caixa conta');
  assert.strictEqual(solto('cd ../repo/x && x', '/a/repo', false, ['/a/repo']), true);
  assert.strictEqual(solto('cd D:x && x', 'C:\\a', true, ['C:\\a']), true, 'o disco sem barra depende da pasta atual dele');
  assert.strictEqual(solto('cd ../fora && x', null, false, ['/a/repo']), true, 'relativo sem cwd');
  assert.strictEqual(solto('cd ..x && x', '/a/repo', false, ['/a/repo']), true, 'a pasta ..x fica dentro do projeto');
  assert.strictEqual(solto('cd D:/x && x', 'C:\\a', true, ['C:\\a']), false, 'outro disco e fora');
  assert.strictEqual(solto('cd //srv/x && x', 'C:\\a', true, ['C:\\a']), true, 'no Windows, a pasta de rede segue solta');
  assert.strictEqual(solto('cd //srv/x && x', '/a/repo', false, ['/a/repo']), false, 'fora do Windows, a mesma forma e pasta de fora');
  assert.strictEqual(solto('cd /a/b/c && cd ../../repo/x && y', '/a/repo', false, ['/a/repo']), true,
    'depois de um cd, o relativo nao parte mais da pasta da chamada');
  // o atalho conta dos dois lados
  try { fs.symlinkSync(path.join(dir, 'sub'), path.join(fora, 'entra'), 'junction'); } catch (e) {
    t.skip('nao deu para criar atalho neste disco ou usuario (' + e.code + ')');
    return;
  }
  fs.symlinkSync(path.join(fora, 'sub'), path.join(dir, 'sai'), 'junction');
  assert.match(shell('cd "' + F + '/entra" && ls'), /cd solto/);
  assert.match(shell('cd sai && ls'), /cd solto/);
  // a pasta que o proprio comando cria atras do atalho: o nome fica fora, e ela nasce dentro do projeto
  assert.match(shell('mkdir -p "' + F + '/entra/nova/x"; cd "' + F + '/entra/nova/x" && ls'), /cd solto/);
  assert.strictEqual(shell('cd "' + F + '/nova/x" && ls'), 'passa', 'a que ainda nao existe, fora de verdade');
  // o atalho em roda nao diz onde cai: segue solto
  fs.symlinkSync(path.join(fora, 'roda-b'), path.join(fora, 'roda-a'), 'junction');
  fs.symlinkSync(path.join(fora, 'roda-a'), path.join(fora, 'roda-b'), 'junction');
  assert.match(shell('cd "' + F + '/roda-a" && ls'), /cd solto/);
});

// P4.1 (R5): no comando de shell que nao pede nada, cada modulo carregado a toa custa em toda chamada. A sonda, posta
// antes do gancho, grava na saida do processo os arquivos que ele carregou.
test('P4.1: o comando simples de shell nao carrega os modulos que so servem a outros casos', () => {
  const base = pasta('carga');
  const dir = path.join(base, 'proj');
  fs.mkdirSync(path.join(dir, '.claude', 'sworn'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'projeto.json'), JSON.stringify({ versao: 1,
    provaDePronto: 'node --test test/a.test.js', plataforma: { shell: 'bash' } }));
  const sonda = path.join(base, 'sonda.js');
  fs.writeFileSync(sonda, 'process.on("exit", function () { require("node:fs").writeFileSync(process.env.SONDA_DA_CARGA, ' +
    'JSON.stringify(Object.keys(require.cache))); });\n');
  const carrega = (script, entrada) => {
    const lista = path.join(base, 'lista.json');
    fs.rmSync(lista, { force: true });
    const r = rodar(script, [], { cwd: dir, entrada: Object.assign({ session_id: 'p41', cwd: dir, permission_mode: 'auto',
      tool_name: 'Bash' }, entrada), env: { SWORN_TMP: path.join(base, 'tmp'), CLAUDE_PROJECT_DIR: dir,
      SONDA_DA_CARGA: lista, NODE_OPTIONS: '--require "' + sonda.replace(/\\/g, '/') + '"' } });
    assert.strictEqual(r.status, 0, r.stderr);
    return JSON.parse(fs.readFileSync(lista, 'utf8')).map((f) => path.basename(f));
  };
  const semNenhum = (carregados, nomes, onde) => {
    assert.ok(carregados.includes('io.js'), onde + ': a sonda viu o gancho: ' + carregados);
    assert.deepStrictEqual(carregados.filter((n) => nomes.includes(n)), [], onde);
  };
  const ls = { tool_input: { command: 'ls -la src' } };
  const antes = carrega('scripts/portao-shell.js', Object.assign({ hook_event_name: 'PreToolUse' }, ls));
  assert.ok(antes.includes('portao-destrutivo.js') && antes.includes('portao-commit.js'), 'os portoes rodaram');
  semNenhum(antes, ['reinjecao.js', 'plano.js', 'continuo.js', 'harness.js', 'transcricoes.js', 'saude.js', 'guias-modelo.js',
    'efetivo.js', 'calibracao.js', 'veredito.js', 'briefing.js', 'dividir-veredito.js', 'diff-linhas.js', 'design.js',
    'medicao.js', 'qualidade.js', 'modo-auto.js'], 'antes do shell');
  // no depois, o saude.js serve mesmo: o contador do turno (marcar-trabalho.js) le o tamanho da conversa
  const depois = carrega('scripts/depois-do-shell.js', Object.assign({ hook_event_name: 'PostToolUse',
    tool_response: { stdout: 'a', stderr: '', interrupted: false } }, ls));
  assert.ok(depois.includes('recibo-da-prova.js'), 'o recibo rodou');
  semNenhum(depois, ['retomar.js', 'captura.js', 'sanitacao.js', 'volta.js', 'medidor.js', 'calibracao.js', 'medicao.js',
    'qualidade.js'], 'depois do shell');
  const falhou = carrega('scripts/recibo-da-prova.js', Object.assign({ hook_event_name: 'PostToolUseFailure', error: 'Exit code 1' }, ls));
  semNenhum(falhou, ['saude.js', 'retomar.js', 'captura.js'], 'comando que falhou');
});
