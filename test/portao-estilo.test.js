'use strict';
// T11-1 = R-T20-09 [P0]: o `.css` escrito por comando de shell escapava do portao de design, que so
// olhava Write|Edit. O portao novo (portao-estilo.js) e o segundo gancho da entrada Bash|PowerShell do
// PreToolUse. Nao e trava: o botao de desligar dele e nao ter `.claude/sworn/design.json`.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const comum = require('./lib/comum.js');

const RAIZ = path.join(__dirname, '..');
const design = require('../scripts/lib/design.js');
const estiloShell = require('../scripts/lib/estilo-shell.js');

const SISTEMA = {
  cores: ['#ff6600', '#1a1a1a', '#ffffff'],
  raios: ['4px', '8px'],
  espacos: ['4px', '8px', '16px'],
  sombras: [],
  antiReferencias: ['gradiente']
};

/** Projeto de teste. `semDesign` / `semProjeto` desligam o modulo; `extra` entra no projeto.json. */
function montar(opcoes) {
  const o = opcoes || {};
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-estilo-'));
  const pasta = path.join(dir, '.claude', 'sworn');
  fs.mkdirSync(pasta, { recursive: true });
  if (!o.semProjeto) {
    fs.writeFileSync(path.join(pasta, 'projeto.json'), JSON.stringify(Object.assign({ marchaPadrao: 'padrao' }, o.extra || {})), 'utf8');
  }
  if (!o.semDesign) fs.writeFileSync(path.join(pasta, 'design.json'), JSON.stringify(SISTEMA), 'utf8');
  return dir;
}

// F1 (s372): em processo (comum.ganchoComoProcesso); o portao que falha e libera volta com status 1
function chamar(dir, ferramenta, comando, id) {
  const r = comum.ganchoComoProcesso('scripts/portao-estilo.js', { session_id: id || 'pe1', cwd: dir,
    hook_event_name: 'PreToolUse', tool_name: ferramenta, tool_input: { command: comando } },
  { cwd: dir, env: Object.assign({}, process.env, { SWORN_TMP: path.join(dir, '_sessoes') }) });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.ok(!/portao falhou/.test(r.stderr || ''), 'o portao caiu e liberou por inercia: ' + r.stderr);
  return r;
}

function motivoDe(r) {
  try { return JSON.parse(r.stdout).hookSpecificOutput.permissionDecisionReason; } catch (e) { return null; }
}

function sessao(dir, id) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, '_sessoes', 'sworn', (id || 'pe1') + '.json'), 'utf8')); } catch (e) { return null; }
}

/** Cada item e [ferramenta, comando]: todos tem de ser negados / permitidos. */
function todosNegados(dir, casos) {
  for (const [ferramenta, comando] of casos) {
    const r = chamar(dir, ferramenta, comando);
    assert.ok(motivoDe(r), 'tinha de negar (' + ferramenta + '): ' + JSON.stringify(comando) + ' -> stdout ' + JSON.stringify(r.stdout));
  }
}

function todosPermitidos(dir, casos) {
  for (const [ferramenta, comando] of casos) {
    const r = chamar(dir, ferramenta, comando);
    assert.strictEqual(r.stdout, '', 'tinha de permitir (' + ferramenta + '): ' + JSON.stringify(comando) + ' -> ' + r.stdout);
  }
}

// --------------------------------------------------------------- coluna "deve NEGAR"

test('T11-1 nega: heredoc com cor crua escrito em .css (cat > e cat >>)', () => {
  const dir = montar();
  try {
    todosNegados(dir, [
      ['Bash', "cat > src/a.css <<'EOF'\n.x { color: #123456; }\nEOF"],
      ['Bash', "cat >> src/a.css <<'EOF'\n.x { color: #123456; }\nEOF"],
      ['Bash', 'cat <<EOF > src/a.css\n.x { color: #123456; }\nEOF'],
      ['Bash', "cat <<-'FIM' >src/a.css\n\t.x { color: #123456; }\nFIM"],
      ['Bash', 'cat>src/a.css']
    ]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('T11-1 nega: echo/printf redirecionado para .scss, .less, .sass, .styl (>, >>, >|, &>, 2>)', () => {
  const dir = montar();
  try {
    todosNegados(dir, [
      ['Bash', 'echo ".x{}" >> estilos/b.scss'],
      ['Bash', 'echo ".x{}" > estilos/b.less'],
      ['Bash', "printf '.x{}' > estilos/b.sass"],
      ['Bash', 'echo x >| estilos/b.styl'],
      ['Bash', 'echo x &> estilos/b.css'],
      ['Bash', 'echo x 2> estilos/b.css'],
      ['Bash', 'echo x >> "estilos/com aspas.css"'],
      ['Bash', "echo x > 'estilos/com aspas.css'"],
      ['Bash', 'echo x > ./estilos/B.CSS'],
      ['PowerShell', "'.x{}' > estilos\\b.css"],
      ['PowerShell', '".x{}" >> estilos\\b.css']
    ]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('T11-1 nega: tee e tee -a no fim de um cano', () => {
  const dir = montar();
  try {
    todosNegados(dir, [
      ['Bash', "printf '.x{}' | tee src/a.css"],
      ['Bash', "printf '.x{}' | tee -a src/a.css"],
      ['Bash', "printf '.x{}' | tee saida.txt src/a.css"],
      ['Bash', "printf '.x{}' | tee src/a.css > /dev/null"],
      ['Bash', "printf '.x{}' | sudo tee src/a.css"],
      ['PowerShell', "'.x{}' | Tee-Object -FilePath src\\a.css"]
    ]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('T11-1 nega: sed -i (e perl -pi) em arquivo de estilo, com ou sem sufixo de copia', () => {
  const dir = montar();
  try {
    todosNegados(dir, [
      ['Bash', "sed -i 's/#fff/#000/' src/a.css"],
      ['Bash', "sed -i.bak 's/#fff/#000/' src/a.css"],
      ['Bash', "sed -ni 's/#fff/#000/p' src/a.css"],
      ['Bash', "sed -E -i -e 's/#fff/#000/' src/a.css"],
      ['Bash', "sed --in-place 's/#fff/#000/' src/a.css"],
      ['Bash', "sed -i 's/a/b/' README.md src/a.scss"],
      ['Bash', "perl -pi -e 's/#fff/#000/' src/a.css"]
    ]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('T11-1 nega: cp e mv cujo destino e arquivo de estilo (e o diretorio de destino com fonte de estilo)', () => {
  const dir = montar();
  try {
    todosNegados(dir, [
      ['Bash', 'cp novo.css src/a.css'],
      ['Bash', 'mv x.css src/a.css'],
      ['Bash', 'cp -f novo.txt src/a.css'],
      ['Bash', 'install -m 644 novo.css src/a.css'],
      ['Bash', 'cp novo.css src/'],
      ['Bash', 'cp -t src novo.css'],
      ['PowerShell', 'cp novo.css src\\a.css'],
      ['PowerShell', 'Copy-Item x.css src\\a.css'],
      ['PowerShell', 'Copy-Item -Path x.css -Destination src\\a.css -Force'],
      ['PowerShell', 'Copy-Item -Destination src\\a.css x.txt'],
      ['PowerShell', 'Move-Item x.css src\\a.css']
    ]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('T11-1 nega: Set-Content, Add-Content, Out-File e New-Item do PowerShell em arquivo de estilo', () => {
  const dir = montar();
  try {
    todosNegados(dir, [
      ['PowerShell', "Set-Content -Path src\\a.css -Value '.x { color: #123456 }'"],
      ['PowerShell', "Set-Content src\\a.css '.x { color: #123456 }'"],
      ['PowerShell', "Set-Content -LiteralPath src\\a.css -Value 'x' -Encoding utf8"],
      ['PowerShell', "Set-Content -Encoding utf8 -Force src\\a.css 'x'"],
      ['PowerShell', "sc src\\a.css 'x'"],
      ['PowerShell', "Add-Content -Path src\\a.css -Value 'x'"],
      ['PowerShell', "ac src\\a.css 'x'"],
      ['PowerShell', "'.x { color: #123456 }' | Out-File src\\a.css"],
      ['PowerShell', "'.x { color: #123456 }' | Out-File -FilePath src/a.css -Encoding utf8"],
      ['PowerShell', "Get-Content base.txt | Set-Content src\\a.css"],
      ['PowerShell', 'New-Item -ItemType File -Path src -Name a.css -Value x'],
      ['PowerShell', 'New-Item src\\a.css -ItemType File'],
      ['PowerShell', "Set-Content -Path src\\a.css -Value @'\n.x { color: #123456 }\n'@"],
      ['PowerShell', "[System.IO.File]::WriteAllText('src/a.css', '.x { color: #123456 }')"],
      ['PowerShell', "[IO.File]::AppendAllText(\"src\\a.css\", 'x')"]
    ]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('T11-1 nega: node -e que escreve arquivo de estilo (writeFileSync, appendFileSync, copyFileSync, heredoc)', () => {
  const dir = montar();
  try {
    todosNegados(dir, [
      ['Bash', 'node -e "require(\'fs\').writeFileSync(\'src/a.css\',\'.x{color:#123456}\')"'],
      ['Bash', "node -e \"require('fs').appendFileSync('src/a.css', 'x')\""],
      ['Bash', "node --eval \"require('fs').copyFileSync('novo.css', 'src/a.css')\""],
      ['Bash', "node -e 'require(\"fs\").writeFileSync(\"src/a.css\", \"x\")'"],
      ['Bash', "node -p \"require('fs').writeFileSync('src/a.css','x')\""],
      ['Bash', "node <<'EOF'\nrequire('fs').writeFileSync('src/a.css', '.x{color:#123456}');\nEOF"],
      ['Bash', "node -e \"const f='src/a.css'; require('fs').writeFileSync(f, 'x')\""],
      ['Bash', "node -e \"require('fs').renameSync('novo.txt', 'src/a.css')\""],
      ['PowerShell', 'node -e "require(\'fs\').writeFileSync(\'src/a.css\',\'x\')"']
    ]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('T11-1 nega: caminho declarado em projeto.design.caminhosDeEstilo (nao .css) escrito por >, tee, cp e Set-Content', () => {
  const dir = montar({ extra: { design: { caminhosDeEstilo: ['src/tema/**', 'tokens.ts'] } } });
  try {
    todosNegados(dir, [
      ['Bash', "echo 'export const cor = \"#123456\"' > src/tema/cores.ts"],
      ['Bash', 'echo x >> tokens.ts'],
      ['Bash', "printf x | tee src/tema/espacos.ts"],
      ['Bash', 'cp novo.ts src/tema/cores.ts'],
      ['PowerShell', "Set-Content -Path src\\tema\\cores.ts -Value 'x'"]
    ]);
    // controle: fora dos caminhos declarados, o mesmo .ts passa
    todosPermitidos(dir, [['Bash', 'echo x > src/app.ts'], ['Bash', 'echo x > src/tema-antigo/cores.ts']]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('T11-1 nega: o comando embrulhado em bash -c, sh -c, eval e powershell -Command', () => {
  const dir = montar();
  try {
    todosNegados(dir, [
      ['Bash', "bash -c 'echo x > src/a.css'"],
      ['Bash', 'sh -c "cat > src/a.css"'],
      ['Bash', "eval 'echo x > src/a.css'"],
      ['Bash', "pwsh -Command \"Set-Content src/a.css 'x'\""],
      ['Bash', "powershell -NoProfile -Command \"'x' | Out-File src/a.css\""],
      ['PowerShell', "powershell -Command \"Set-Content src/a.css 'x'\""]
    ]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('T11-1 nega: caminho com variavel mas com o nome terminando em extensao de estilo (o resto nao se sabe, a extensao sim)', () => {
  const dir = montar();
  try {
    todosNegados(dir, [
      ['Bash', 'for f in a b; do echo x > "$f.css"; done'],
      ['Bash', 'for f in a b; do echo x > $f.css; done'],
      ['Bash', 'echo x > $OUT/styles.scss'],
      ['Bash', 'echo x | tee "${DIR}/a.less"'],
      ['PowerShell', 'Set-Content -Path "$dir\\a.css" -Value x'],
      ['PowerShell', "Get-ChildItem | ForEach-Object { 'x' | Set-Content \"$($_.Name).css\" }"]
    ]);
    // controle: variavel sem extensao de estilo no fim nao se sabe, e passa
    todosPermitidos(dir, [
      ['Bash', 'echo x > "$f"'],
      ['Bash', 'echo x > $f.txt'],
      ['Bash', 'echo x > "$HOME/.css-cache/lista"'],
      ['PowerShell', 'Set-Content -Path $f -Value x']
    ]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('T11-1 nega: cmd /c (o Windows), com o redirecionamento dentro do texto', () => {
  const dir = montar();
  try {
    todosNegados(dir, [
      ['PowerShell', 'cmd /c "echo x > src\\a.css"'],
      ['Bash', 'cmd /c "echo x > src/a.css"'],
      ['PowerShell', 'cmd.exe /c echo x > src\\a.css']
    ]);
    todosPermitidos(dir, [['PowerShell', 'cmd /c "echo x > nota.txt"']]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('T11-1 nega: no meio de uma lista (&&, ;, |, subshell, quebra de linha, comentario antes)', () => {
  const dir = montar();
  try {
    todosNegados(dir, [
      ['Bash', 'npm run build && echo x > src/a.css'],
      ['Bash', 'echo a; echo x > src/a.css; echo b'],
      ['Bash', 'false || echo x > src/a.css'],
      ['Bash', '( echo x > src/a.css )'],
      ['Bash', 'echo $(echo x > src/a.css)'],
      ['Bash', 'echo oi\n# um comentario\necho x > src/a.css'],
      ['Bash', 'FOO=1 echo x > src/a.css'],
      ['Bash', 'git status\ncat > src/a.css <<EOF\nx\nEOF\ngit diff'],
      ['Bash', 'cat src/a.css | tee src/b.css']
    ]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('T11-1 nega: caminho absoluto dentro do projeto, com barra normal ou invertida; fora do projeto passa', () => {
  const dir = montar();
  try {
    const dentro = path.join(dir, 'src', 'a.css');
    const fora = path.join(os.tmpdir(), 'sworn-estilo-fora-do-projeto', 'a.css');
    todosNegados(dir, [
      ['Bash', 'echo x > "' + dentro.replace(/\\/g, '/') + '"'],
      ['PowerShell', "Set-Content -Path '" + dentro + "' -Value x"]
    ]);
    if (process.platform === 'win32') {
      // Git Bash escreve o disco como /c/pasta/arquivo
      const gitBash = dentro.replace(/^([A-Za-z]):/, function (m, d) { return '/' + d.toLowerCase(); }).replace(/\\/g, '/');
      todosNegados(dir, [['Bash', 'echo x > "' + gitBash + '"']]);
    }
    // o portao de Write/Edit tambem deixa passar o que esta fora do projeto (relativoAoProjeto devolve null)
    todosPermitidos(dir, [['Bash', 'echo x > "' + fora.replace(/\\/g, '/') + '"']]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ------------------------------------------------- 0.5.2 (D396): P2 n. 2-7 e 14 do plano secao 2.1

test('D396 n. 2: variavel definida no proprio comando vira o valor dela; fora do projeto passa, dentro nega', () => {
  const dir = montar();
  try {
    const fora = path.join(os.tmpdir(), 'sworn-estilo-fora-do-projeto');
    const foraBarra = fora.replace(/\\/g, '/');
    todosPermitidos(dir, [
      ['Bash', 'OUT="' + foraBarra + '"; echo x > "$OUT/styles.scss"'],
      ['Bash', 'export OUT=' + foraBarra + '\ncat > "${OUT}/a.css" <<EOF\nx\nEOF'],
      ['PowerShell', "$out = '" + fora + "'; Set-Content -Path \"$out\\a.css\" -Value x"],
      ['PowerShell', "$env:OUT = '" + fora + "'; Set-Content -Path \"$env:OUT\\a.css\" -Value x"]
    ]);
    todosNegados(dir, [
      ['Bash', 'OUT=src; echo x > "$OUT/a.css"'],
      ['PowerShell', "$Out = 'src'; Set-Content -Path \"$out\\a.css\" -Value x"],
      // a variavel que o comando nao define continua sem pasta conhecida: a extensao basta para negar
      ['Bash', 'OUT=src; echo x > "$OUTRA/a.css"']
    ]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('D396 n. 3: (Join-Path ...) como argumento do PowerShell e o caminho, nao o fim do comando', () => {
  const dir = montar();
  try {
    todosNegados(dir, [
      ['PowerShell', "Set-Content -Path (Join-Path src 'a.css') -Value x"],
      ['PowerShell', 'Set-Content (Join-Path -Path src -ChildPath a.css) x'],
      ['PowerShell', "'x' | Out-File (Join-Path $dir 'a.css')"]
    ]);
    todosPermitidos(dir, [['PowerShell', "Set-Content -Path (Join-Path src 'notas.txt') -Value x"]]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  // o `)` so se procura numa janela: muitos `(Join-Path` sem fechar nao viram conta quadratica
  // tempo de CPU deste processo, nao o relogio: a suite cheia em paralelo inflava o relogio (2896 ms) sem conta a mais
  const t0 = process.cpuUsage();
  assert.ok(Array.isArray(estiloShell.alvosDeEstiloNoShell('x (Join-Path '.repeat(20000), null, { ferramenta: 'PowerShell' })));
  const ms = comum.cpuDesde(t0);
  assert.ok(ms < 2000, 'gastou ' + ms + ' ms de CPU');
});

test('D396 n. 4: -InputObject leva valor e nao e o alvo', () => {
  const dir = montar();
  try {
    todosNegados(dir, [['PowerShell', 'Out-File -InputObject $css src\\a.css']]);
    todosPermitidos(dir, [['PowerShell', "Out-File -InputObject 'tema.css' notas.txt"]]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('D396 n. 5: New-Item -Name se junta ao -Path (ou a pasta solta)', () => {
  assert.deepStrictEqual(estiloShell.alvosDeEstiloNoShell('New-Item -ItemType File -Path src -Name a.css -Value x', null, { ferramenta: 'PowerShell' }),
    ['src/a.css']);
  assert.deepStrictEqual(estiloShell.alvosDeEstiloNoShell('New-Item src -Name a.css', null, { ferramenta: 'PowerShell' }), ['src/a.css']);
  assert.deepStrictEqual(estiloShell.alvosDeEstiloNoShell('New-Item -Name a.css -ItemType File', null, { ferramenta: 'PowerShell' }), ['a.css']);
  const dir = montar({ extra: { design: { caminhosDeEstilo: ['tokens/*.ts'] } } });
  try {
    todosNegados(dir, [['PowerShell', 'New-Item -Path tokens -Name cores.ts -ItemType File']]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('D396 n. 6: cp/Copy-Item para pasta sem barra no fim (destino sem extensao) e escrita dentro da pasta', () => {
  assert.deepStrictEqual(estiloShell.alvosDeEstiloNoShell('cp novo.css src', null, { ferramenta: 'Bash' }), ['src/novo.css']);
  assert.deepStrictEqual(estiloShell.alvosDeEstiloNoShell('cp a.css b.scss estilos', null, { ferramenta: 'Bash' }), ['estilos/a.css', 'estilos/b.scss']);
  assert.deepStrictEqual(estiloShell.alvosDeEstiloNoShell('Copy-Item x.css src', null, { ferramenta: 'PowerShell' }), ['src/x.css']);
  const dir = montar();
  try {
    todosNegados(dir, [['Bash', 'cp novo.css src'], ['Bash', 'mv x.css .'], ['PowerShell', 'Copy-Item x.css src']]);
    // controle: destino com extensao e arquivo; ~ e $ seguem como antes (pasta que nao se sabe)
    todosPermitidos(dir, [['Bash', 'cp notas.txt docs'], ['Bash', 'cp a.css ~'], ['Bash', 'cp a.css $DEST'], ['Bash', 'cp a.css b.txt']]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('D396 n. 7: bash/sh sem -c le o heredoc como o roteiro', () => {
  const dir = montar();
  try {
    todosNegados(dir, [
      ['Bash', "bash <<'EOF'\necho x > src/a.css\nEOF"],
      ['Bash', 'sh -s <<EOF\ncat > src/a.css\nEOF']
    ]);
    // controle: com arquivo de roteiro, o heredoc e a entrada dele, nao comandos
    todosPermitidos(dir, [['Bash', "bash <<'EOF'\necho x > notas.txt\nEOF"], ['Bash', "bash gerar.sh <<'EOF'\necho x > src/a.css\nEOF"]]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('D396 n. 14: a mensagem do shell diz por que nega (o conteudo do comando nao se le antes de rodar)', () => {
  const m = estiloShell.motivoShell(['src/a.css']);
  assert.ok(/Por que:/.test(m) && /conteudo/.test(m), m);
});

test('F5b: a mensagem do shell lista ate 12 arquivos e conta o resto', () => {
  const alvos = Array.from({ length: 14 }, function (_, i) { return 'src/a' + i + '.css'; });
  const m = estiloShell.motivoShell(alvos);
  assert.ok(m.includes('"src/a11.css"') && !m.includes('"src/a12.css"'), m);
  assert.ok(m.includes('  - ... e mais 2'), m);
  // as bordas do corte: 12 cabem sem a linha do resto, 13 contam 1
  const doze = estiloShell.motivoShell(alvos.slice(0, 12));
  assert.ok(doze.includes('"src/a11.css"') && !doze.includes('e mais'), doze);
  const treze = estiloShell.motivoShell(alvos.slice(0, 13));
  assert.ok(!treze.includes('"src/a12.css"') && treze.includes('  - ... e mais 1'), treze);
});

// -------------------------------------------------------------- coluna "deve PERMITIR"

test('T11-1 permite: ler arquivo de estilo (cat, grep, git diff, sed -n, head, Get-Content)', () => {
  const dir = montar();
  try {
    todosPermitidos(dir, [
      ['Bash', 'cat src/a.css'],
      ['Bash', 'grep -n color src/a.css'],
      ['Bash', 'git diff src/a.css'],
      ['Bash', "sed -n '1,5p' src/a.css"],
      ['Bash', 'head -20 src/a.css | grep color'],
      ['Bash', 'grep -rn "color" --include=*.css src'],
      ['Bash', 'git log -p -- src/a.css'],
      ['Bash', "node -e \"console.log(require('fs').readFileSync('src/a.css','utf8'))\""],
      ['PowerShell', 'Get-Content src\\a.css'],
      ['PowerShell', 'Get-Content src\\a.css | Select-String color'],
      ['PowerShell', 'Select-String -Path src\\a.css -Pattern color']
    ]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('T11-1 permite: o arquivo de estilo e o que se le; o alvo do > nao e estilo', () => {
  const dir = montar();
  try {
    todosPermitidos(dir, [
      ['Bash', 'cat src/a.css > saida.txt'],
      ['Bash', 'diff a.css b.css > out.patch'],
      ['Bash', 'git log -p -- src/a.css > historico.txt'],
      ['Bash', 'cat src/a.css >> lista.txt 2>&1'],
      ['Bash', 'npm test 2>&1 | tee log.txt'],
      ['Bash', 'echo oi > /dev/null'],
      ['Bash', 'ls src > lista.css.txt'],
      ['PowerShell', 'Get-Content src\\a.css | Out-File saida.txt'],
      ['PowerShell', 'Get-Content src\\a.css > saida.txt']
    ]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('T11-1 permite: npm run build e comandos sem relacao com estilo', () => {
  const dir = montar();
  try {
    todosPermitidos(dir, [
      ['Bash', 'npm run build'],
      ['Bash', 'npm test'],
      ['Bash', 'git status'],
      ['Bash', 'ls -la'],
      ['Bash', 'echo x > notas.txt'],
      ['Bash', 'echo x >> README.md'],
      ['PowerShell', 'npm run build'],
      ['PowerShell', "Set-Content -Path notas.txt -Value 'x'"]
    ]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('T11-1 permite: git checkout, restore, mv, add, commit e rm citando arquivo de estilo', () => {
  const dir = montar();
  try {
    todosPermitidos(dir, [
      ['Bash', 'git checkout -- src/a.css'],
      ['Bash', 'git restore src/a.css'],
      ['Bash', 'git restore --staged --worktree src/a.css'],
      ['Bash', 'git mv a.css b.css'],
      ['Bash', 'git add src/a.css'],
      ['Bash', 'git commit -m "feat: ajusta a.css e b.scss"'],
      ['Bash', 'git stash push -- src/a.css'],
      ['Bash', 'rm src/a.css'],
      ['Bash', 'rm -f src/a.css src/b.scss'],
      ['PowerShell', 'git restore src\\a.css'],
      ['PowerShell', 'Remove-Item src\\a.css'],
      ['PowerShell', 'Remove-Item -Path src\\a.css -Force']
    ]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('T11-1 permite: o estilo so aparece como fonte, como texto citado, ou no corpo de um heredoc de outro arquivo', () => {
  const dir = montar();
  try {
    todosPermitidos(dir, [
      ['Bash', 'cp src/a.css backup.txt'],
      ['Bash', 'mv a.css a.old'],
      ['Bash', "sed -i 's/a/b/' README.md"],
      ['Bash', "sed -i 's/a.css/b.css/' README.md"],
      ['Bash', 'echo "a > b.css"'],
      ['Bash', "echo 'cat > src/a.css'"],
      ['Bash', 'echo "edite o a.css" > nota.txt'],
      ['Bash', "cat > nota.md <<'EOF'\nrode: echo x > src/a.css\nEOF"],
      ['Bash', "node -e \"require('fs').writeFileSync('nota.txt','veja src/a.css')\""],
      ['Bash', "node -e \"require('fs').writeFileSync('nota.txt','a.css')\""],
      ['Bash', "node -e \"const fs = require('fs'); fs.writeFileSync('out.txt', fs.readFileSync('src/a.css','utf8').replace(/a/g,'b'))\""],
      ['Bash', "node -e \"require('fs').copyFileSync('src/a.css', 'backup.txt')\""],
      ['Bash', "bash -c 'echo x > nota.txt'"],
      ['PowerShell', "Set-Content -Path notas.txt -Value 'veja a.css'"],
      ['PowerShell', 'Copy-Item src\\a.css backup.txt'],
      ['PowerShell', 'Copy-Item -Path src\\a.css -Destination backup.txt'],
      ['PowerShell', "Set-Content -Path nota.md -Value @'\nSet-Content src\\a.css x\n'@"],
      ['PowerShell', "[System.IO.File]::WriteAllText('nota.txt', 'a.css')"],
      ['PowerShell', 'New-Item -ItemType Directory -Path estilos.css.d']
    ]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('T11-1 permite sem design.json: qualquer escrita de .css (o modulo e opcional), sem estado', () => {
  const dir = montar({ semDesign: true });
  try {
    todosPermitidos(dir, [
      ['Bash', "cat > src/a.css <<'EOF'\n.x{color:#123456}\nEOF"],
      ['Bash', 'echo x >> estilos/b.scss'],
      ['Bash', "printf x | tee src/a.css"],
      ['Bash', "sed -i 's/#fff/#000/' src/a.css"],
      ['Bash', 'cp novo.css src/a.css'],
      ['Bash', 'node -e "require(\'fs\').writeFileSync(\'src/a.css\',\'x\')"'],
      ['PowerShell', "Set-Content -Path src\\a.css -Value 'x'"]
    ]);
    assert.strictEqual(sessao(dir), null, 'permitir nao enche balde de contador');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('T11-1 permite sem projeto.json: qualquer escrita de .css, mesmo com design.json solto na pasta', () => {
  const dir = montar({ semProjeto: true });
  try {
    todosPermitidos(dir, [
      ['Bash', "cat > src/a.css <<'EOF'\n.x{color:#123456}\nEOF"],
      ['PowerShell', "Set-Content -Path src\\a.css -Value 'x'"]
    ]);
    assert.strictEqual(sessao(dir), null);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('T11-1 permite: pasta sem .claude nenhum', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-estilo-vazio-'));
  try {
    todosPermitidos(dir, [['Bash', 'echo x > src/a.css']]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ------------------------------------------------------- o que acontece quando nega

test('T11-1: negar enche o balde estilo_por_shell, uma vez por negacao, e nada mais', () => {
  const dir = montar();
  try {
    chamar(dir, 'Bash', 'echo x > src/a.css');
    assert.strictEqual(sessao(dir).contadores.estilo_por_shell, 1, JSON.stringify(sessao(dir)));
    chamar(dir, 'PowerShell', "Set-Content src\\a.css 'x'");
    const s = sessao(dir);
    assert.strictEqual(s.contadores.estilo_por_shell, 2, JSON.stringify(s));
    assert.deepStrictEqual(Object.keys(s.contadores), ['estilo_por_shell'], 'outro balde encheu: ' + JSON.stringify(s));
    // permitir depois nao mexe no balde
    chamar(dir, 'Bash', 'cat src/a.css');
    assert.strictEqual(sessao(dir).contadores.estilo_por_shell, 2);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('T11-1: a mensagem diz que o sworn confere o design.json no Write e no Edit, cita o arquivo e nao ensina desvio', () => {
  const dir = montar();
  try {
    const m = motivoDe(chamar(dir, 'Bash', "cat > src/a.css <<'EOF'\n.x{color:#123456}\nEOF"));
    assert.ok(m, 'tinha de negar');
    assert.ok(/design\.json/.test(m), m);
    assert.ok(/Write/.test(m) && /Edit/.test(m), 'tem de mandar usar Write ou Edit: ' + m);
    assert.ok(m.indexOf('src/a.css') !== -1, 'tem de citar o arquivo: ' + m);
    assert.ok(/^[\x20-\x7E\n]+$/.test(m), 'motivo tem de ser ASCII: ' + JSON.stringify(m));
    assert.ok(!/\bdesligar|\bcontorn|\bburl|\bevit|\bescap|\bpassa\b/i.test(m), 'a mensagem fala em desvio: ' + m);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('T11-1: nem a mensagem nova nem a do Write/Edit ensinam desvio - sem comando alternativo, sem "outro lugar"', () => {
  const motivoShell = estiloShell.motivoShell(['src/a.css', 'src/b.scss']);
  const r = design.conferir('.a{color:#00ff00;}', SISTEMA);
  const motivoWrite = design.motivo('src/a.css', r.fora, SISTEMA);
  const proibido = /\b(cat|echo|printf|tee|sed|awk|perl|python|node|cp|mv|heredoc|redirecion\w*|Set-Content|Out-File|Add-Content|copiar|copie|outro (lugar|arquivo|caminho|diretorio|pasta)|outra pasta|depois|renomei\w*|mover|mova)\b/i;
  for (const [nome, texto] of [['motivoShell', motivoShell], ['motivo', motivoWrite]]) {
    assert.ok(!proibido.test(texto), nome + ' ensina um desvio: ' + (texto.match(proibido) || [])[0] + '\n' + texto);
  }
  assert.ok(motivoShell.indexOf('src/a.css') !== -1 && motivoShell.indexOf('src/b.scss') !== -1, 'tem de listar todos os arquivos');
  assert.ok(!/\bde shell\b|\bshell\b/i.test(motivoWrite), 'a mensagem do Write/Edit nao fala de shell: ' + motivoWrite);
});

test('T11-1: negar nao depende das travas do destrutivo - travas.destrutivo:false e comandosLiberados:[".*"] seguem negando', () => {
  const dir = montar({ extra: { travas: { destrutivo: false }, comandosLiberados: ['.*'] } });
  try {
    todosNegados(dir, [['Bash', 'echo x > src/a.css'], ['PowerShell', "Set-Content src\\a.css 'x'"]]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('T11-1: o portao-destrutivo continua igual - nao nega a escrita de .css (quem nega e o portao novo)', () => {
  const dir = montar({ extra: { plataforma: { so: 'linux', shell: 'bash' } } });
  try {
    const r = comum.nodeSync(process.execPath, [path.join(RAIZ, 'scripts', 'portao-destrutivo.js')], {
      cwd: dir, encoding: 'utf8',
      input: JSON.stringify({ session_id: 'pd', cwd: dir, tool_name: 'Bash', tool_input: { command: 'echo x > src/a.css' } }),
      env: Object.assign({}, process.env, { SWORN_TMP: path.join(dir, '_sessoes') })
    });
    assert.strictEqual(r.status, 0, r.stderr);
    assert.strictEqual(r.stdout, '', 'o destrutivo nao pode ganhar regra de estilo: ' + r.stdout);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ----------------------------------------------------------- entrada quebrada (io.blindar)

test('T11-1: entrada quebrada, vazia ou sem comando sai 0, calado e sem estado', () => {
  const dir = montar();
  try {
    const brutos = ['', '   ', '{isso nao fecha', 'null', '42', '[]', '"texto"', '{}',
      JSON.stringify({ session_id: 'q', cwd: dir, tool_name: 'Bash' }),
      JSON.stringify({ session_id: 'q', cwd: dir, tool_name: 'Bash', tool_input: null }),
      JSON.stringify({ session_id: 'q', cwd: dir, tool_name: 'Bash', tool_input: { command: '' } }),
      JSON.stringify({ session_id: 'q', cwd: dir, tool_name: 'Bash', tool_input: { command: 42 } }),
      JSON.stringify({ session_id: 'q', cwd: dir, tool_name: 'Bash', tool_input: { command: { x: 1 } } }),
      JSON.stringify({ session_id: 'q', cwd: dir, tool_name: 'Bash', tool_input: { command: ['echo x > a.css'] } }),
      JSON.stringify({ session_id: 'q', cwd: 12345, tool_name: 'Bash', tool_input: { command: 'echo x > a.css' } })];
    for (const bruto of brutos) {
      const r = comum.nodeSync(process.execPath, [path.join(RAIZ, 'scripts', 'portao-estilo.js')], {
        cwd: dir, encoding: 'utf8', input: bruto,
        env: Object.assign({}, process.env, { SWORN_TMP: path.join(dir, '_sessoes') })
      });
      assert.strictEqual(r.status, 0, JSON.stringify(bruto) + ': ' + r.stderr);
      assert.ok(!/portao falhou/.test(r.stderr || ''), JSON.stringify(bruto) + ' estourou: ' + r.stderr);
      assert.strictEqual(r.stdout, '', JSON.stringify(bruto) + ' -> ' + r.stdout);
    }
    assert.strictEqual(sessao(dir, 'q'), null);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('T11-1: design.json ou projeto.json quebrados desligam o modulo (sem estourar, sem negar)', () => {
  const dir = montar();
  try {
    fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'design.json'), '{isso nao fecha', 'utf8');
    todosPermitidos(dir, [['Bash', 'echo x > src/a.css']]);
    fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'design.json'), JSON.stringify(SISTEMA), 'utf8');
    fs.writeFileSync(path.join(dir, '.claude', 'sworn', 'projeto.json'), '{isso nao fecha', 'utf8');
    todosPermitidos(dir, [['Bash', 'echo x > src/a.css']]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ----------------------------------------------------------------------- a funcao da lib

test('estiloShell.alvosDeEstiloNoShell: devolve os caminhos de estilo escritos, normalizados, sem repetir e na ordem', () => {
  const projeto = { design: { caminhosDeEstilo: ['src/tema/**'] } };
  assert.deepStrictEqual(estiloShell.alvosDeEstiloNoShell('echo x > src\\a.css && echo y >> ./src/a.css', projeto, { ferramenta: 'PowerShell' }),
    ['src/a.css']);
  assert.deepStrictEqual(estiloShell.alvosDeEstiloNoShell('echo x > src/a.css && echo y >> ./src/a.css', projeto, { ferramenta: 'Bash' }),
    ['src/a.css']);
  assert.deepStrictEqual(estiloShell.alvosDeEstiloNoShell('echo x > a.css; echo y > src/tema/c.ts; echo z > notas.txt', projeto),
    ['a.css', 'src/tema/c.ts']);
  assert.deepStrictEqual(estiloShell.alvosDeEstiloNoShell('cat a.css', projeto), []);
  assert.deepStrictEqual(estiloShell.alvosDeEstiloNoShell('', projeto), []);
  assert.deepStrictEqual(estiloShell.alvosDeEstiloNoShell(undefined, null), []);
  assert.deepStrictEqual(estiloShell.alvosDeEstiloNoShell(42, null), []);
  assert.deepStrictEqual(estiloShell.alvosDeEstiloNoShell({ x: 1 }, null), []);
});

test('estiloShell.alvosDeEstiloNoShell: texto absurdo nao estoura nem trava (aspas abertas, aninhamento fundo, muito comprido)', () => {
  const casos = ["echo 'aberta > a.css", 'echo "aberta > a.css', 'cat <<EOF\nsem fim > a.css', '$(' .repeat(300) + 'echo x > a.css' + ')'.repeat(300),
    'echo x > ', '>', '>>', '<<', '<<<', '2>', '&>', 'tee', 'sed -i', 'cp', 'node -e', 'bash -c', 'Set-Content', '@\'', "@'\n",
    'a'.repeat(200000) + ' > b.css', 'echo ' + 'x > a.css; '.repeat(5000)];
  for (const c of casos) {
    const t0 = process.cpuUsage();
    const r = estiloShell.alvosDeEstiloNoShell(c, null, { ferramenta: 'Bash' });
    assert.ok(Array.isArray(r), 'nao devolveu lista para ' + JSON.stringify(c.slice(0, 40)));
    assert.ok(comum.cpuDesde(t0) < 2000, 'demorou ' + comum.cpuDesde(t0) + ' ms para ' + JSON.stringify(c.slice(0, 40)));
  }
});

// ----------------------------------------------------------------------------- a fiacao

test('hooks.json: o portao-estilo e o SEGUNDO portao do shell (no portao-shell.js), depois do portao-destrutivo', () => {
  const hooks = JSON.parse(fs.readFileSync(path.join(RAIZ, 'hooks', 'hooks.json'), 'utf8')).hooks;
  const grupo = hooks.PreToolUse.filter(function (g) { return g.matcher === 'Bash|PowerShell|Monitor'; });
  assert.strictEqual(grupo.length, 1, 'tem de haver uma entrada Bash|PowerShell|Monitor so');
  const scripts = grupo[0].hooks.map(function (h) { return h.args[0]; });
  // F3a (D828): os tres rodam num processo so, o portao-shell.js, nesta ordem.
  assert.deepStrictEqual(scripts, ['${CLAUDE_PLUGIN_ROOT}/scripts/portao-shell.js']);
  const fila = /const PORTOES = (\[[^\]]*\])/.exec(fs.readFileSync(path.join(RAIZ, 'scripts', 'portao-shell.js'), 'utf8'));
  // Plano 091 (#1): o portao do commit vem por ultimo entre os que negam (so ele roda git, e so no comando de
  // commit). H6b: o de pacote, que so avisa, vem depois dele. #30: a foto fecha a fila.
  assert.deepStrictEqual(JSON.parse(fila[1].replace(/'/g, '"')),
    ['portao-destrutivo.js', 'portao-estilo.js', 'portao-commit.js', 'portao-pacote.js', 'conferir-depois.js']);
  for (const h of grupo[0].hooks) {
    assert.strictEqual(h.type, 'command');
    assert.strictEqual(h.command, 'node');
    assert.strictEqual(typeof h.timeout, 'number');
  }
  // o Write|Edit segue com o portao-escopo sozinho
  const we = hooks.PreToolUse.filter(function (g) { return g.matcher === 'Write|Edit|NotebookEdit'; });
  assert.deepStrictEqual(we[0].hooks.map(function (h) { return h.args[0]; }), ['${CLAUDE_PLUGIN_ROOT}/scripts/portao-escopo.js']);
  assert.ok(fs.existsSync(path.join(RAIZ, 'scripts', 'portao-estilo.js')));
});

test('saude.js: estilo_por_shell e balde de bloqueio (nega), como o token_fora_do_sistema', () => {
  const saude = require('../scripts/lib/saude.js');
  assert.ok(saude.BALDES_DE_BLOQUEIO.indexOf('estilo_por_shell') !== -1);
  assert.ok(saude.BALDES_DE_BLOQUEIO.indexOf('token_fora_do_sistema') !== -1);
});

// D420/SH-02: o contador `estilo_por_shell` rodava ANTES da negacao sem protecao. Com o diretorio de
// estado nao gravavel (SWORN_TMP apontando para um ARQUIVO) o incrementar lancava, `io.blindar`
// liberava e a escrita de estilo por shell PASSAVA. O contador e acessorio: a negacao vem primeiro.
test('D420/SH-02: estado nao gravavel nao libera a escrita de estilo por shell', () => {
  const dir = montar();
  const arquivo = path.join(dir, 'e-um-arquivo');
  fs.writeFileSync(arquivo, 'x');
  try {
    const r = comum.nodeSync(process.execPath, [path.join(RAIZ, 'scripts', 'portao-estilo.js')], {
      cwd: dir,
      encoding: 'utf8',
      input: JSON.stringify({ session_id: 'pe-sh02', cwd: dir, hook_event_name: 'PreToolUse', tool_name: 'Bash',
        tool_input: { command: "cat > src/a.css <<'EOF'\n.x { color: #123456; }\nEOF" } }),
      env: Object.assign({}, process.env, { SWORN_TMP: arquivo })
    });
    assert.ok(motivoDe(r), 'tinha de negar com o estado fora do ar; stdout ' + JSON.stringify(r.stdout) + ' stderr ' + r.stderr);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// F5b r1 (correcao, borda, seguranca, manutencao): escritores que o leitor do shell deixava passar.
test('F5b r1: o leitor do shell acha o escritor depois de continuacao, env, atribuicao com aspas, -Type, aspa e traco Unicode e -EncodedCommand', () => {
  const bash = (c) => estiloShell.alvosDeEstiloNoShell(c, null, {});
  const ps = (c) => estiloShell.alvosDeEstiloNoShell(c, null, { ferramenta: 'PowerShell' });
  const alvo = ['src/a.css'];
  // a continuacao de linha (barra + quebra) nao e palavra: antes virava a palavra vazia e o nome do programa
  assert.deepStrictEqual(bash("echo 'a{}' | \\\n  tee src/a.css"), alvo, 'continuacao no comeco da palavra');
  assert.deepStrictEqual(bash('sudo \\\n  tee src/a.css'), alvo, 'continuacao depois do prefixo');
  assert.deepStrictEqual(bash('sudo \\\r\n  tee src/a.css'), alvo, 'continuacao com CRLF');
  assert.deepStrictEqual(bash('FOO=1 \\\n tee src/a.css'), alvo, 'continuacao depois da atribuicao');
  assert.deepStrictEqual(bash('cp x.css \\\n  src/a.css'), alvo, 'a continuacao nao fecha o comando: o destino segue nele');
  // env roda o programa seguinte, como sudo e nice
  assert.deepStrictEqual(bash('env cp x.css src/a.css'), alvo, 'env');
  assert.deepStrictEqual(bash('echo x | env FOO=1 tee src/a.css'), alvo, 'env com atribuicao');
  // a aspa so no valor ainda e atribuicao; a palavra toda entre aspas e o nome de um programa
  assert.deepStrictEqual(bash("LC_ALL='C' tee src/a.css"), alvo, 'atribuicao com aspa simples no valor');
  assert.deepStrictEqual(bash('X="1" sed -i s/a/b/ src/a.css'), alvo, 'atribuicao com aspa dupla no valor');
  assert.deepStrictEqual(bash("'FOO=1' tee src/a.css"), [], 'a palavra toda entre aspas e programa, nao atribuicao');
  assert.deepStrictEqual(ps("$out='src/a.css'; Set-Content $out 'x'"), alvo, 'variavel do PowerShell com aspa no valor');
  // -Type e o apelido de -ItemType: o valor dele nao e o caminho
  assert.deepStrictEqual(ps("New-Item -Type File src/a.css -Value 'x'"), alvo, '-Type');
  // o PowerShell aceita o traco e as aspas tipograficas
  assert.deepStrictEqual(ps('Set-Content \u2013Path src/a.css -Value x'), alvo, 'traco curto no parametro');
  assert.deepStrictEqual(ps('Set-Content \u2014Path src/a.css -Value x'), alvo, 'traco longo no parametro');
  assert.deepStrictEqual(ps('Set-Content \u2018src/a.css\u2019 x'), alvo, 'aspas simples tipograficas');
  assert.deepStrictEqual(ps('Set-Content \u201Csrc/a.css\u201D x'), alvo, 'aspas duplas tipograficas');
  assert.deepStrictEqual(bash('Set-Content \u2018src/a.css\u2019 x'), [], 'no bash a aspa tipografica e letra');
  // -EncodedCommand: o roteiro vem em base64 (UTF-16LE)
  const enc = Buffer.from("Set-Content src/a.css 'x'", 'utf16le').toString('base64');
  for (const op of ['-EncodedCommand', '-enc', '-en', '-e', '-ec', '-EncodedC']) {
    assert.deepStrictEqual(bash('pwsh ' + op + ' ' + enc), alvo, 'pwsh ' + op);
  }
  assert.deepStrictEqual(ps('powershell.exe -NoProfile -EncodedCommand ' + enc), alvo, 'no PowerShell');
  assert.deepStrictEqual(bash('pwsh -ExecutionPolicy Bypass -File x.ps1'), [], '-ex e outro parametro');
  assert.deepStrictEqual(bash('pwsh -enc %%%'), [], 'base64 invalido nao lanca');
});

// #120: a chave com barra e as opcoes de sudo e env antes do programa passam a ser lidas
test('#120: -EncodedCommand e -Command com barra, e sudo ou env com opcoes antes do powershell', () => {
  const bash = (c) => estiloShell.alvosDeEstiloNoShell(c, null, {});
  const ps = (c) => estiloShell.alvosDeEstiloNoShell(c, null, { ferramenta: 'PowerShell' });
  const alvo = ['src/a.css'];
  const enc = Buffer.from("Set-Content src/a.css 'x'", 'utf16le').toString('base64');
  for (const c of ['powershell.exe /enc ' + enc, 'powershell /EncodedCommand ' + enc, 'powershell /e ' + enc,
    'powershell /c "Set-Content src/a.css x"', 'pwsh /Command "Set-Content src/a.css x"']) {
    assert.deepStrictEqual(ps(c), alvo, c);
  }
  for (const c of ['sudo -u root pwsh -enc ' + enc, 'sudo -E -u root pwsh -c "Set-Content src/a.css x"',
    'sudo --user root pwsh -enc ' + enc, 'sudo --user=root pwsh -enc ' + enc, 'sudo -uroot pwsh -enc ' + enc,
    'sudo -nu root -- pwsh -enc ' + enc, 'env -i pwsh -enc ' + enc, 'env -u X FOO=1 powershell /enc ' + enc,
    'env --unset X pwsh -enc ' + enc, 'sudo -n env -i bash -c "echo x > src/a.css"', 'sudo -u root tee src/a.css']) {
    assert.deepStrictEqual(bash(c), alvo, c);
  }
  // o valor da opcao nao vira o programa, e a barra de um caminho nao vira chave
  for (const c of ['pwsh /srv/u/x.ps1', 'env -i', 'sudo -l', 'sudo -u tee src/a.css', 'env -u cp ls a.css b.css']) {
    assert.deepStrictEqual(bash(c), [], c);
  }
});

test('#120 nega pelo portao: powershell /enc depois de sudo com opcao', () => {
  const dir = montar();
  const enc = Buffer.from("Set-Content src/a.css 'x'", 'utf16le').toString('base64');
  try {
    todosNegados(dir, [
      ['Bash', 'sudo -u root powershell /enc ' + enc],
      ['PowerShell', 'powershell.exe -NoProfile /EncodedCommand ' + enc]
    ]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('F5b r2: continuacao depois de > e de <<, traco curto e longo no Join-Path e aspa tipografica no [IO.File]', () => {
  const bash = (c) => estiloShell.alvosDeEstiloNoShell(c, null, {});
  const ps = (c) => estiloShell.alvosDeEstiloNoShell(c, null, { ferramenta: 'PowerShell' });
  const alvo = ['src/a.css'];
  // o alvo da redirecao e a marca do heredoc podem vir na linha de baixo, depois de barra e quebra
  assert.deepStrictEqual(bash("echo 'a{}' > \\\n  src/a.css"), alvo, 'continuacao depois de >');
  assert.deepStrictEqual(bash("echo 'a{}' >> \\\r\n  src/a.css"), alvo, 'continuacao com CRLF depois de >>');
  assert.deepStrictEqual(bash('cat << \\\n  FIM > src/a.css\na{}\nFIM'), alvo, 'continuacao depois de <<');
  // o parametro com traco curto ou longo sai do caminho, como o com hifen
  assert.deepStrictEqual(ps('Set-Content (Join-Path src \u2013ChildPath a.css) x'), alvo, 'Join-Path com traco curto');
  assert.deepStrictEqual(ps('Set-Content (Join-Path src \u2014ChildPath a.css) x'), alvo, 'Join-Path com traco longo');
  assert.deepStrictEqual(ps('Set-Content (Join-Path src -ChildPath a.css) x'), alvo, 'Join-Path com hifen');
  // [IO.File] le a aspa tipografica, como o resto do PowerShell
  assert.deepStrictEqual(ps("[IO.File]::WriteAllText(\u2018src/a.css\u2019, 'x')"), alvo, '[IO.File] com aspa simples tipografica');
  assert.deepStrictEqual(ps("[IO.File]::WriteAllText(\u201Csrc/a.css\u201D, 'x')"), alvo, '[IO.File] com aspa dupla tipografica');
});

// A2-10/A2-20 (H1): o leitor de shell daqui e o do commit.js e do push.js: comentarios guardados, os comandos de
// dentro em ordem e a continuacao de linha do PowerShell.
test('A2-10: lerShell guarda os comentarios do primeiro nivel; aspa, heredoc e palavra colada nao sao comentario', () => {
  const ler = function (c, ps) { return estiloShell.lerShell(c, ps).comentarios; };
  assert.deepStrictEqual(ler('echo a # um\necho b #dois\r\n'), ['# um', '#dois']);
  assert.deepStrictEqual(ler('echo "a # b" a#b'), []);
  assert.deepStrictEqual(ler("cat <<'EOF'\n# corpo\nEOF\n# depois"), ['# depois']);
  assert.deepStrictEqual(ler("echo 'a # b' # c", true), ['# c']);
});

test('A2-10: comandosSimples poe os comandos de dentro logo depois de quem os roda, ate a profundidade lida', () => {
  const nomes = function (c, ps) {
    return estiloShell.comandosSimples(c, ps).map(function (x) { return x.profundidade + ':' + x.palavras.map(function (w) { return w.t; }).join(' '); });
  };
  assert.deepStrictEqual(nomes('a; bash -c "b; eval c d"; e'), ['0:a', '0:bash -c b; eval c d', '1:b', '1:eval c d', '2:c d', '0:e']);
  assert.deepStrictEqual(nomes('powershell -Command "x y"').slice(1), ['1:x y']);
  // do 4o nivel em diante nao se le (PROFUNDIDADE_MAXIMA = 3)
  const fundo = nomes("eval eval eval eval z");
  assert.deepStrictEqual(fundo, ['0:eval eval eval eval z', '1:eval eval eval z', '2:eval eval z', '3:eval z']);
  assert.ok(Array.isArray(estiloShell.comandosSimples('a # b').comentarios));
  assert.deepStrictEqual(estiloShell.programa({ palavras: [{ t: 'sudo' }, { t: 'X=1' }, { t: 'C:/bin/Git.EXE' }, { t: 'a' }] }),
    { nome: 'git', args: [{ t: 'a' }] });
  assert.strictEqual(estiloShell.programa({ palavras: [{ t: 'then' }] }), null);
});

test('A2-10: a continuacao de linha do PowerShell (crase e quebra) nao entra na palavra', () => {
  assert.deepStrictEqual(estiloShell.alvosDeEstiloNoShell('Set-Content -Path `\n  a.css -Value x', {}, { ferramenta: 'PowerShell' }), ['a.css']);
  assert.deepStrictEqual(estiloShell.lerShell('a `\r\nb', true)[0].palavras.map(function (w) { return w.t; }), ['a', 'b']);
  // tambem entre o operador e o alvo da redirecao
  assert.deepStrictEqual(estiloShell.alvosDeEstiloNoShell('echo x > `\n  a.css', {}, { ferramenta: 'PowerShell' }), ['a.css']);
  // colada na palavra de antes, ela separa (no PowerShell e espaco); no bash a barra e quebra juntam os lados
  assert.deepStrictEqual(estiloShell.lerShell('Set-Content`\na.css x', true)[0].palavras.map(function (w) { return w.t; }),
    ['Set-Content', 'a.css', 'x']);
  assert.deepStrictEqual(estiloShell.alvosDeEstiloNoShell("Set-Content`\na.css 'x'", {}, { ferramenta: 'PowerShell' }), ['a.css']);
  assert.deepStrictEqual(estiloShell.alvosDeEstiloNoShell("Set-Content -Path`\r\na.css 'x'", {}, { ferramenta: 'PowerShell' }), ['a.css']);
  assert.deepStrictEqual(estiloShell.lerShell('ab\\\ncd', false)[0].palavras.map(function (w) { return w.t; }), ['abcd']);
});

test('A2-10: a palavra do (Join-Path ...) cumpre a forma das outras: qi -1, sem aspa', () => {
  const w = estiloShell.lerShell('Set-Content (Join-Path a b.css) x', true)[0].palavras[1];
  assert.deepStrictEqual(w, { t: 'a/b.css', q: false, qi: -1 });
});

test('env -S: o texto da opcao e o proprio comando que roda', () => {
  const alvos = function (c) { return estiloShell.alvosDeEstiloNoShell(c, {}, {}); };
  ['env -S "cp x a.css"', 'env -vS "cp x a.css"', 'env --split-string="cp x a.css"', 'env --split-string "cp x a.css"',
    'env "-Scp x a.css"', 'env -S "FOO=1 cp" x a.css', 'env --split="cp x a.css"', 'env --s "cp x a.css"', 'env --uns cp cp x a.css',
    'env -S "-S \'cp x a.css\'"'].forEach(function (c) { assert.deepStrictEqual(alvos(c), ['a.css'], c); });
  const git = estiloShell.comandosSimples('env -S "git commit" -m x', false)[0];
  assert.deepStrictEqual([estiloShell.programa(git).nome, estiloShell.programa(git).args.map(function (a) { return a.t; })],
    ['git', ['commit', '-m', 'x']]);
  assert.deepStrictEqual(alvos('env -a nome cp x a.css'), ['a.css']);
});

test('env -S repetido: a releitura tem teto, e o gancho nao estoura o tempo', () => {
  for (const c of ['env ' + '-S'.repeat(50000), 'env ' + '-S "" '.repeat(50000)]) {
    const t0 = Date.now();
    estiloShell.alvosDeEstiloNoShell(c, {}, {});
    assert.ok(Date.now() - t0 < 3000, c.slice(0, 12) + ': ' + (Date.now() - t0) + ' ms');
  }
});

test('powershell: a chave que vem depois do comando sem chave e do comando, e nao do powershell', () => {
  const dentro = function (c) { return estiloShell.comandosSimples(c, false).slice(1).map(function (x) { return x.palavras.map(function (w) { return w.t; }).join(' '); }); };
  assert.deepStrictEqual(dentro('powershell git -c user.name=x commit -m y'), ['git -c user.name=x commit -m y']);
  assert.deepStrictEqual(dentro('powershell -NoProfile git -c a=b push'), ['git -c a=b push']);
  assert.deepStrictEqual(estiloShell.alvosDeEstiloNoShell('powershell sed -i -e s/a/b/ a.css', {}, {}), ['a.css']);
  // o pwsh le como arquivo o que vem sem chave, e o que segue o -File e do arquivo
  assert.deepStrictEqual(dentro('pwsh x.ps1 -c "git push"'), []);
  assert.deepStrictEqual(dentro('powershell -File x.ps1 -c "git push"'), []);
  // a chave sem valor, ou que se nao conhece, nao esconde o -Command que vem depois
  for (const c of ['pwsh -Interactive -Command "git push"', 'pwsh -i -c "git push"', 'pwsh -wd x -c "git push"', 'powershell -Version 2 -NoLogo -c "git push"', 'pwsh -CustomPipeName n -c "git push"',
    'pwsh -SettingsFile a.json -c "git push"', 'powershell -InputFormat Text -Outp Text -c "git push"', 'pwsh -Login -nop -c "git push"']) {
    assert.deepStrictEqual(dentro(c), ['git push'], c);
  }
});

test('a chave entre aspas, com dois tracos, e o powershell sem -Command rodam o roteiro', () => {
  const alvos = function (c, f) { return estiloShell.alvosDeEstiloNoShell(c, {}, { ferramenta: f }); };
  ['bash "-c" "cp x a.css"', 'cmd "/c" "echo x > a.css"', 'powershell "-Command" "Set-Content a.css x"',
    'pwsh --command "Set-Content a.css x"', 'powershell "Set-Content a.css x"',
    'powershell -NoProfile -ExecutionPolicy Bypass Set-Content a.css x', 'bash "-s" <<EOF\ncp x a.css\nEOF']
    .forEach(function (c) { assert.deepStrictEqual(alvos(c), ['a.css'], c); });
  ['powershell -File x.ps1 "Set-Content a.css x"', 'pwsh "Set-Content a.css x"']
    .forEach(function (c) { assert.deepStrictEqual(alvos(c), [], c); });
});
