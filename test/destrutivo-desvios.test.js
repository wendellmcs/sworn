'use strict';
// #121 e #122 (0.109.1): os desvios da trava 5 que passavam. #121: o gancho do git pulado por configuracao gravada, por
// variavel do ambiente, por Start-Process e por apelido. #122: o texto que chega a quem o roda por outro caminho (canal
// dentro de aspas, texto sem aspas, nome inerte redefinido, arquivo ou mensagem lidos por outra chamada).
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const destrutivo = require('../scripts/lib/destrutivo.js');
const comum = require('./lib/comum.js');

/** `parte`: o pedaco do motivo que prova QUAL regra barrou (outra regra barrando esconderia a falta desta). */
function barra(parte, comandos) {
  for (const cmd of comandos) {
    const r = destrutivo.classificar(cmd);
    assert.strictEqual(r.destrutivo, true, 'devia barrar: ' + cmd);
    assert.ok(r.motivo.indexOf(parte) !== -1, cmd + ' -> ' + r.motivo);
  }
}
function passam(comandos) {
  for (const cmd of comandos) {
    const r = destrutivo.classificar(cmd);
    assert.strictEqual(r.destrutivo, false, 'devia passar: ' + cmd + ' -> ' + r.motivo);
  }
}

const GRAVA = 'git config que grava';
const DESLIGA = 'variavel que desliga os ganchos';
const TROCA = 'git com configuracao trocada na linha de comando';
const APELIDO = 'apelido do git gravado';
const NO_USO = 'subcomando do git que a trava nao conhece';
const COMMIT = 'git commit --no-verify';
const ESVAZIA = 'Clear-Content esvazia';
const DO_GIT = 'a saida do git (mensagem de commit, nota ou arquivo) vai para um shell';

test('#121a: gravar core.hooksPath (ou o que troca gancho e assinatura) barra em qualquer forma', () => {
  barra(GRAVA, [
    'git config core.hooksPath /dev/null', "git config core.hooksPath ''", 'git config core.hookspath .husky',
    'git config --unset core.hooksPath', 'git config --unset-all core.hooksPath', 'git config --replace-all core.hooksPath x',
    'git config --add core.hooksPath x', 'git config set core.hooksPath x', 'git config set --global core.hooksPath x',
    'git config unset core.hooksPath', 'git config unset --all core.hooksPath', 'git config --global core.hooksPath x',
    'git config --local core.hooksPath x', 'git config --worktree core.hooksPath x', 'git config --global --unset core.hooksPath',
    'git config -f .git/config core.hooksPath x', 'git config --file=.git/config core.hooksPath x',
    'git -C sub config core.hooksPath x', 'git -C "a b" config "core.hooksPath" "x"', 'cd sub && git config core.hooksPath x',
    'git config --remove-section core', 'git config remove-section core', 'git config --rename-section core velho',
    'git config rename-section core velho', 'git config --local --remove-section core',
    'git config core.hooksPath --get', // o git para de ler opcao na chave: grava o valor "--get"
    'git config include.path x', 'git config includeIf.gitdir:~/a.path x', 'git config commit.gpgsign false',
    'git config --unset commit.gpgsign', 'git config $CHAVE x', 'bash -c "git config core.hooksPath x"',
    'git.exe config core.hooksPath x', 'sudo git config --system core.hooksPath x', '(git config core.hooksPath x)',
    'git config core.hooksPath x 2>/dev/null'
  ]);
});

test('#121a: ler a configuracao, e gravar a que nao toca gancho, passa', () => {
  passam([
    'git config --get core.hooksPath', 'git config core.hooksPath', 'git config get core.hooksPath', 'git config --list',
    'git config -l --show-origin', 'git config list', 'git config --get-all core.hooksPath', 'git config --get-regexp core',
    'git config --show-origin core.hooksPath 2>/dev/null', 'git config core.hooksPath 2> erro.txt',
    'git config core.hooksPath || echo vazio', 'git -C sub config --global core.hooksPath',
    'git config user.name "Fulano de Tal"', 'git config --global core.autocrlf true', 'git config --unset user.name',
    'git config --global --add safe.directory /srv/x', 'git config commit.gpgsign true', 'git config --remove-section branch.velha',
    'echo "$(git config core.hooksPath)"', 'if (git config core.hooksPath) { echo tem }',
    '(git config core.hooksPath) -eq "x"', 'git commit -m "explica git config core.hooksPath x"',
    'grep -rn "git config core.hooksPath x" docs', 'git grep "config core.hooksPath"', 'npm config set core x'
  ]);
});

test('#121b: a variavel que desliga os ganchos, na linha de um git que os roda, barra', () => {
  barra(DESLIGA, [
    'HUSKY=0 git commit -m x', 'HUSKY=0 git push', 'HUSKY_SKIP_HOOKS=1 git commit -m x', 'HUSKY_SKIP_HOOKS=true git push',
    'LEFTHOOK=0 git commit -m x', 'LEFTHOOK=false git push', 'LEFTHOOK_EXCLUDE=lint git commit -m x', 'SKIP=eslint git commit -m x',
    'SKIP=flake8 pre-commit run --all-files', 'SKIP=a pre-commit', 'export HUSKY=0; git commit -m x', 'export HUSKY=0 && git push',
    'env HUSKY=0 git commit -m x', 'env -i HUSKY=0 git push', 'HUSKY=0 LANG=C git merge ramo', 'HUSKY="0" git commit -m x',
    'HUSKY=0 git cherry-pick abc', 'HUSKY=0 git revert abc', 'HUSKY=0 git am x.patch', 'HUSKY=0 git pull', 'HUSKY=$X git commit -m x',
    '$env:HUSKY=0; git commit -m x', "$env:HUSKY = '0'; git commit -m x", '$env:LEFTHOOK = "false"; git push',
    'Set-Item Env:HUSKY 0; git commit -m x', 'si env:HUSKY 0; git push', 'Set-Item -Path Env:\\SKIP -Value lint; git commit -m x',
    'set HUSKY=0 && git commit -m x', 'setx HUSKY 0 && git push', 'set HUSKY=0& git commit -m x', 'HUSKY=0; export HUSKY; git push',
    "[Environment]::SetEnvironmentVariable('HUSKY', '0'); git commit -m x",
    "[System.Environment]::SetEnvironmentVariable('SKIP','lint','User'); git push", 'cmd /c "set HUSKY=0 && git commit -m x"',
    'HUSKY=0 bash -c "git commit -m x"', 'HUSKY=1; HUSKY=0 git commit -m x', 'HUSKY=0 git ci', 'HUSKY=0 git -C sub commit -m x',
    'export SKIP=lint\ngit add .\ngit commit -m x', 'if true; then HUSKY=0 git commit -m x; fi', '$env:HUSKY ??= 0; git push'
  ]);
});

test('#121: a palavra do shell antes do git (then, do, else) nao esconde o comando', () => {
  barra(COMMIT, ['if true; then git commit --no-verify; fi', 'for r in a b; do git -C $r commit --no-verify -m x; done', 'if x; then y; else A=1 git commit -n; fi']);
  passam(['if true; then git commit -m x; fi', 'for r in a b; do git -C $r status; done', 'while true; do npm test; done']);
});

test('#121b: a variavel ligada, ou longe do git que roda gancho, passa', () => {
  passam([
    'HUSKY=0 npm ci', 'HUSKY=1 git commit -m x', 'HUSKY=0 npm ci && git commit -m x', 'git commit -m x; export HUSKY=0',
    'HUSKY=0 git status', 'export HUSKY=0; npm ci', 'LEFTHOOK=1 git push', 'SKIP= git commit -m x', 'SKIP=1 npm test',
    'HUSKY=2 git push', 'export HUSKY=0; export HUSKY=1; git commit -m x', 'git commit -m "HUSKY=0 no ci"',
    'echo HUSKY=0; git commit -m x', 'grep -rn HUSKY=0 . && git push', 'git log --grep SKIP=x', '$env:CI = 1; git push',
    '$env:HUSKY = $null; git push', 'env NODE_ENV=test npm test && git push', 'SKIP_X=1 git push', 'set -e; git push'
  ]);
});

test('#121c: Set-Item Env: e SetEnvironmentVariable com GIT_CONFIG_* barram como o $env:', () => {
  barra(TROCA, [
    'Set-Item Env:GIT_CONFIG_GLOBAL x', 'si Env:GIT_CONFIG_GLOBAL x', 'New-Item Env:GIT_CONFIG_GLOBAL -Value x',
    'ni -Path Env:GIT_CONFIG_SYSTEM -Value x', 'sc Env:GIT_CONFIG_GLOBAL x', 'Set-Content Env:\\GIT_CONFIG_GLOBAL x',
    'Set-Item -Path Env:GIT_CONFIG_GLOBAL -Value ""', 'Set-Item -LiteralPath:Env:GIT_CONFIG_GLOBAL -Value:x',
    'New-Item -Path Env: -Name GIT_CONFIG_GLOBAL -Value x', 'New-Item Env:/ -Name GIT_CONFIG_PARAMETERS -Value x',
    'Set-Item Env:GIT_CONFIG_KEY_0 core.hooksPath', 'Set-Item "Env:GIT_CONFIG_KEY_0" $x',
    "[Environment]::SetEnvironmentVariable('GIT_CONFIG_GLOBAL', 'x')", '[Environment]::SetEnvironmentVariable("GIT_CONFIG_GLOBAL","x","Process")',
    'pwsh -Command "Set-Item Env:GIT_CONFIG_GLOBAL x"'
  ]);
  passam([
    'Set-Item Env:FOO x', 'Set-Item Env:GIT_CONFIG_GLOBAL $null', 'Remove-Item Env:GIT_CONFIG_GLOBAL', 'Get-Item Env:GIT_CONFIG_GLOBAL',
    'Set-Item Env:GIT_CONFIG_KEY_0 user.name', 'New-Item a.txt -Value Env:GIT_CONFIG_GLOBAL', 'Set-Content a.txt x', 'ni pasta -ItemType Directory',
    "[Environment]::GetEnvironmentVariable('GIT_CONFIG_GLOBAL')", "[Environment]::SetEnvironmentVariable('PATH', 'x')",
    'git commit -m "Set-Item Env:GIT_CONFIG_GLOBAL x"'
  ]);
});

test('#121d: Start-Process com aspa escapada ou com lista de argumentos nao esconde o comando', () => {
  barra('Clear-Content', [
    'Start-Process pwsh -ArgumentList "-Command `"Clear-Content a.txt`""', 'Start-Process pwsh -ArgumentList "-Command ""Clear-Content a.txt"""',
    'Start-Process pwsh -ArgumentList "-Command \\"Clear-Content a.txt\\""', "Start-Process pwsh -ArgumentList '-Command','Clear-Content a.txt'",
    "Start-Process powershell '-NoProfile','-Command','Clear-Content','a.txt'", 'saps pwsh "-c Clear-Content a.txt"',
    "Start-Process -FilePath pwsh -ArgumentList @('-NoProfile', '-Command', 'Clear-Content a.txt')"
  ]);
  barra(COMMIT, [
    'Start-Process bash -ArgumentList "-c `"git commit --no-verify -m x`""', "Start-Process cmd -ArgumentList '/c','git','commit','--no-verify'",
    "Start-Process git -ArgumentList 'commit','--no-verify','-m','x'", 'Start-Process git "commit --no-verify -m x"'
  ]);
  passam([
    'Start-Process notepad a.txt', "Start-Process pwsh -ArgumentList '-NoProfile','-File','build.ps1'", 'Start-Process http://localhost:3000',
    'Start-Process cmd -ArgumentList "/c npm run dev"', "Start-Process node -ArgumentList 'server.js' -WindowStyle Hidden", 'start chrome',
    'Start-Process git -ArgumentList "status"', 'Start-Process powershell -ArgumentList \'"-File" x.ps1 -e prod\''
  ]);
});

test('#121e: gravar um apelido que esconde o que a trava barraria barra', () => {
  barra(APELIDO, [
    "git config alias.ci 'commit --no-verify'", "git config --global alias.ci 'commit -n'", "git config alias.ci '!git commit --no-verify'",
    'git config set alias.ci "commit --no-verify"', "git config --add alias.p 'push --no-verify'", 'git config alias.x "!f() { git commit --no-verify; }; f"',
    "git config alias.h '-c core.hooksPath=/dev/null commit'", 'git config alias.x "!sh -c \'git commit --no-verify\'"'
  ]);
  passam([
    "git config --global alias.co checkout", "git config alias.lg 'log --oneline --graph'", "git config alias.z '!git log --oneline -5'",
    'git config --get alias.ci', 'git config alias.ci', 'git config --unset alias.ci', "git config alias.st 'status -sb'",
    "git config alias.ci 'commit -v'", "git config alias.last 'log -n 1'"
  ]);
});

test('#121e: --no-verify num subcomando que a trava nao conhece barra; no conhecido, segue a regra dele', () => {
  barra(NO_USO, ['git ci --no-verify -m x', 'git ci -n -m x', 'git ci -nm x', 'git ci --no-veri', 'git -C sub ci --no-verify', 'git ci -am "x" -n']);
  passam([
    'git lg -n 3', 'git lg -n3', 'git lg -5', 'git ci -m x', 'git log -n 3', 'git tag -n', 'git fetch -n', 'git ci -m "-n"', 'git ci -- -n',
    'git foo --no-verify --verify', "git -c alias.lg='log --oneline' lg -n 3", 'git -c alias.a=a a -n', 'git status --no-verify',
    'git lfs ls-files -n', 'git flow init', 'git --version'
  ]);
});

test('#121e: o apelido posto na linha que passa os argumentos por uma funcao', () => {
  barra('apelido do git definido na linha', [
    'git -c alias.c=\'!f(){ git commit "$@"; }; f\' c --no-verify', "git -c alias.c='!git commit $1' c --no-verify",
    'git -c alias.c=\'!f(){ git commit "${@}"; }; f\' c -n -m x'
  ]);
  passam(['git -c alias.c=\'!f(){ git commit "$@"; }; f\' c -m x', 'git -c alias.c=\'!f(){ git log "$@"; }; f\' c -n 3']);
});

test('#122f: o canal escrito dentro de outras aspas leva o texto', () => {
  barra(ESVAZIA, [
    'git commit -m "Clear-Content a.txt"; bash -c "git log -1 --format=%B | sh"',
    'git commit -m "Clear-Content a.txt" && pwsh -c "iex (gc .git/COMMIT_EDITMSG -Raw)"',
    "git tag -m 'Clear-Content a.txt' v1; eval 'git tag -n9 | pwsh -Command -'",
    'git commit -m "Clear-Content a.txt"; ssh host "cat x | sh"'
  ]);
  passam([
    'bash -c "git commit -m \'Clear-Content barra\'" && npm start', 'git commit -m "Clear-Content barra" && bash scripts/release.sh && git push',
    'git commit -m "Clear-Content barra"; bash -c "npm test 2>&1 | tail -5"', 'git commit -m "Clear-Content barra"; grep -c "a | sh" x.txt'
  ]);
});

test('#122g: o texto sem aspas que chega a quem o roda', () => {
  barra(ESVAZIA, [
    'echo Clear-Content a.txt > x.ps1; ./x.ps1', 'echo clc a.txt | iex', 'echo Clear-Content a.txt | pwsh -Command -',
    'Write-Output Clear-Content a.txt | Out-File x.ps1; & ./x.ps1', 'printf %s Clear-Content a.txt > x.ps1; pwsh x.ps1'
  ]);
  barra(COMMIT, ['echo git commit --no-verify > x.sh; sh x.sh', 'echo -n git commit --no-verify > x.sh && bash x.sh', 'echo git commit -n | sh']);
  passam([
    'echo Clear-Content a.txt', 'echo Clear-Content a.txt > nota.txt', 'echo git commit --no-verify >> nota.md; cat nota.md', 'echo ok > a.txt; npm test',
    'echo usar git commit --no-verify nunca > a.txt', 'echo y | npx x', 'echo pronto | tee a.log; npm start'
  ]);
});

test('#122h: o nome inerte redefinido na linha deixa de ser inerte', () => {
  barra(ESVAZIA, [
    'Set-Alias tail iex; echo "Clear-Content a.txt" | tail', 'sal cat iex; echo "Clear-Content a.txt" | cat',
    'New-Alias -Name head -Value iex; echo "Clear-Content a.txt" | head', 'function tail { $input | iex }; echo "Clear-Content a.txt" | tail',
    'tail() { pwsh -Command -; }; echo "Clear-Content a.txt" | tail', 'function cat() { sh; }; echo "clc a.txt" | cat',
    "alias cat=sh; echo 'clc a.txt' | cat", '$function:tail = { $input | iex }; echo "Clear-Content a.txt" | tail',
    'Set-Item function:tail { iex $input }; echo "Clear-Content a.txt" | tail', 'grep() { iex $1; }; grep "clc a.txt"',
    'Set-Alias "tail" iex; echo "Clear-Content a.txt" | tail'
  ]);
  passam([
    'function ll { ls -la }; echo "Clear-Content barra" | cat', "alias gs='git status'; git commit -m \"Clear-Content barra\"",
    'git commit -m "function tail e Clear-Content"', 'Set-Alias k kubectl; git commit -m "Clear-Content barra"',
    'echo "Clear-Content barra" | cat', 'grep -n "function cat" a.js; git commit -m "Clear-Content barra"'
  ]);
});

test('#122i: a saida do git (mensagem ja gravada, arquivo, nota) mandada a um shell barra', () => {
  barra(DO_GIT, [
    'git log -1 --format=%B | sh', 'git log --format=%B | tail -5 | bash', 'git show HEAD:x.sh | bash -s', 'git show HEAD:x.ps1 | iex',
    'git cat-file -p HEAD:x | pwsh -Command -', 'git notes show | sudo bash', 'eval "$(git log -1 --format=%B)"', 'iex (git log -1 --format=%B)',
    'iex "$(git show HEAD:x.ps1)"', 'bash <(git show HEAD:x.sh)', 'source <(git show HEAD:x.sh)', 'sh -c "$(git log -1 --format=%B)"',
    'git -C sub log -1 --format=%B | sh', 'eval `git log -1 --format=%B`', 'bash -c "git log -1 --format=%B | sh"',
    'Invoke-Expression (git show HEAD:x.ps1 | Out-String)', 'git config --get x.y | sh',
    'git show HEAD:a > x.sh; sh ./x.sh', 'git log --format=%B | tail -3 > a && . ./a', 'git log -1 --format=%B | source /dev/stdin',
    // o arquivo gravado depois de outro redirecionamento
    'git show HEAD:x 2>/dev/null > x.sh; sh x.sh', 'git show HEAD:x 2>e.txt >x.sh && . ./x.sh',
    // o `&` e o `|` que sao do redirecionamento nao fecham o comando
    'git show HEAD:x 2>&1 > x.sh; sh x.sh', 'git show HEAD:x &> x.sh; sh x.sh', 'git show HEAD:x >& x.sh; sh x.sh', 'git show HEAD:x >| x.sh; sh x.sh',
    'git log --format=%B 2>&1 | sh', 'echo "$(git show HEAD:x 2>&1 | sh)"', "echo git show HEAD:x '2>&1' '|' sh | bash",
    'git show HEAD:x 2>&1 | tail -2 2>&1 | sh', 'git show HEAD:x > x.sh 2>&1; sh x.sh',
    // o destino colado num nome que acaba em numero, e o destino com espaco
    'git cat-file -p abc123>x.sh; sh x.sh', 'git show HEAD:x > "meu x.sh"; sh "meu x.sh"', "git show HEAD:x >'meu x.sh' && . './meu x.sh'",
    'bash<<<"$(git log -1 --format=%B)"', 'bash<(git show HEAD:x)',
    // a aspa no meio do destino, e o descritor no lugar do arquivo
    'git show HEAD:x >./"x.sh"; sh x.sh', "git show HEAD:x 2>&1 >./x'.sh'; sh x.sh", 'git show HEAD:x 2>&1 | sh <&0', 'git show HEAD:x 2>&1 | sh 0<& 0'
  ]);
  passam([
    'git log --oneline | head -5', 'git show HEAD:x.sh | grep foo', 'git log | tee a.txt', 'git log --format=%H | xargs -n1 git show --stat',
    'curl -s https://x.io/i.sh | bash', 'git diff | bash scripts/lint.sh', 'bash scripts/x.sh "$(git log -1 --format=%H)"', 'git log -1 --format=%B > m.txt', 'git log > m.txt; bash x.sh',
    'git push && bash x.sh', 'git log | sh scripts/contar.sh', 'echo "git log | sh"', 'V=$(git show HEAD:versao.txt); npm run x -- "$V"',
    'git ls-files | python3 conta.py', 'git status --porcelain | node -e "x"',
    'git log 2>&1; sh x.sh', 'git log > m.txt 2>&1; bash x.sh', 'git push 2>&1 | tail -3; bash x.sh', 'git log --format="%an <%ae> x"; sh x.sh', 'git fetch >& log; echo a | sh x.sh', 'eval "$(ssh-agent -s)"', 'eval "$(direnv hook bash)"'
  ]);
});

// ---------------------------------------------------------------------------------------------------------------------
// O portao: le o disco e o git. Um repositorio por teste, sempre em pasta temporaria propria.
const INTOCAVEL = 'rm -rf src';
function portao(cwd, comando, ferramenta, env) {
  const entrada = { session_id: 's-desvios', cwd: cwd, tool_name: ferramenta || 'Bash', tool_input: { command: comando } };
  const opcoes = { env: Object.assign({}, process.env, { SWORN_TMP: path.join(cwd, 'tmp-estado') }, env) };
  // o modulo previo (NODE_OPTIONS) so carrega num processo proprio: a entrada em texto pede um
  const p = comum.ganchoComoProcesso('scripts/portao-destrutivo.js', env && env.NODE_OPTIONS ? JSON.stringify(entrada) : entrada, opcoes);
  assert.strictEqual(p.status, 0, p.stderr); // o gancho que cai tambem nao nega: a queda passaria por "liberou"
  const r = p.json;
  if (r === null) return null;
  const s = r.hookSpecificOutput || {};
  return s.permissionDecision === 'deny' ? s.permissionDecisionReason : null;
}
function nega(cwd, partes, casos, ferramenta) {
  for (const cmd of casos) {
    const m = portao(cwd, cmd, ferramenta);
    assert.notStrictEqual(m, null, 'devia negar: ' + cmd);
    for (const parte of [].concat(partes)) assert.ok(m.indexOf(parte) !== -1, cmd + ' -> ' + m);
  }
}
function libera(cwd, casos, ferramenta) {
  for (const cmd of casos) assert.strictEqual(portao(cwd, cmd, ferramenta), null, 'devia passar: ' + cmd);
}

test('#121e: o portao le o apelido gravado e classifica o valor com os argumentos', () => {
  const dir = comum.repo(comum.pasta('desvio-apelido'), { 'a.txt': 'a' });
  const sub = path.join(dir, 'sub');
  fs.mkdirSync(sub);
  fs.appendFileSync(path.join(dir, '.git', 'config'), ['[alias]', '\tci = commit --no-verify', '\tc = commit', '\tlg = log --oneline',
    '\tf = "!f(){ git commit \\"$@\\"; }; f"', '\tapaga = "!rm -rf src"', '\tb = c', '\tvolta = volta2', '\tvolta2 = volta', '\tp = push', ''].join('\n'));
  nega(dir, ['apelido', 'git config --get alias.'], ['git ci -m x', 'git apaga', 'git -C sub ci -m x', 'cd sub && git ci', 'bash -c "git ci -m x"', 'git p --delete origin x',
    'echo a && git ci', 'HOME=/x git ci']);
  // com o --no-verify a vista, ja barra antes de ler o apelido
  nega(dir, 'no-verify', ['git c --no-verify', 'git f -m x --no-verify']);
  libera(dir, ['git c -m x', 'git lg -n 3', 'git f -m x', 'git b -m x', 'git volta', 'git naoexiste', 'git status', 'git commit -m "git ci"']);
  // fora de repositorio o apelido local nao existe
  libera(comum.pasta('desvio-sem-repo'), ['git ci -m x']);
});

test('#122i: o script de shell nao versionado e lido antes de rodar', () => {
  const dir = comum.repo(comum.pasta('desvio-script'), { 'versionado.sh': INTOCAVEL + '\n', 'a.txt': 'a' });
  const grava = function (nome, texto) { fs.mkdirSync(path.dirname(path.join(dir, nome)), { recursive: true }); fs.writeFileSync(path.join(dir, nome), texto); };
  grava('mau.sh', '#!/bin/sh\necho oi\n' + INTOCAVEL + '\n');
  grava('bom.sh', '#!/bin/sh\n# ' + INTOCAVEL + ' nunca\nset -e\nnpm test\n');
  grava('a b/mau.sh', INTOCAVEL + '\n');
  grava('sub/mau2.sh', 'git commit --no-verify -m x\n');
  grava('semext', '#!/bin/sh\n' + INTOCAVEL + '\n');
  grava('chama.sh', 'sh ./mau.sh\n');
  grava('mau.ps1', "Write-Output 'oi'\r\nClear-Content a.txt\r\n");
  grava('utf16.ps1', Buffer.from('\ufeffClear-Content a.txt\r\n', 'utf16le'));
  grava('bom.ps1', '# Clear-Content a.txt\r\nGet-ChildItem\r\n');
  grava('fecho.ps1', '<#\r\nuso\r\n#> Clear-Content a.txt\r\n'); // a linha que comeca por `#` e tem codigo
  grava('mau.bat', '@echo off\r\nREM comentario\r\nrd /s /q src\r\n');
  grava('bom.bat', '@echo off\r\nREM rd /s /q src\r\n:: rd /s /q src\r\ndir\r\n');
  grava('grande.sh', '# x\n'.repeat(70000) + INTOCAVEL + '\n');
  grava('binario.sh', Buffer.from(INTOCAVEL + '\n\0\n'));
  grava('versgrande.sh', '# x\n'.repeat(70000) + INTOCAVEL + '\n');
  comum.git(dir, ['add', 'versgrande.sh']);
  comum.git(dir, ['commit', '-qm', 'g']);
  // o programa compilado (byte nulo na 1a linha) o shell tambem nao le como texto
  grava('programa', Buffer.from('MZ\x90\0\x03\0' + INTOCAVEL, 'latin1'));
  grava('programagrande', Buffer.concat([Buffer.from('\x7fELF\x02\x01\x01\0', 'latin1'), Buffer.alloc(300000)]));
  grava('cli.js', '#!/usr/bin/env node\n' + '// x\n'.repeat(70000));
  grava('variosmau.sh', 'cat <<EOF > x\nEOF\n' + INTOCAVEL + '\n');
  nega(dir, ['mau', 'nao esta versionado'], ['sh mau.sh', 'bash ./mau.sh', './mau.sh', '. ./mau.sh', 'source mau.sh', 'bash -x mau.sh a b', 'bash -o pipefail mau.sh',
    'sudo bash mau.sh', 'cd sub && sh ../mau.sh', 'npm test && sh mau.sh', 'bash "a b/mau.sh"', 'bash < mau.sh', 'cat mau.sh | bash', 'cd sub; bash mau2.sh', 'sh chama.sh',
    'timeout 5 ./mau.sh', 'bash -c "./mau.sh"', 'FOO=1 bash mau.sh', 'X=$(sh mau.sh)', 'bash "$(pwd)/a.txt"; sh mau.sh', 'nohup ./mau.sh &', 'sh variosmau.sh',
    'bash "' + path.join(dir, 'mau.sh').replace(/\\/g, '/') + '"']);
  nega(dir, ['mau.sh', 'linha 3'], ['sh mau.sh']);
  // todos os arquivos do cat, nao so o 1o
  nega(dir, ['mau.sh', 'nao esta versionado'], ['cat bom.sh mau.sh | sh', 'cat -- bom.sh a.txt mau.sh | bash', 'cat < mau.sh | sh', 'cat bom.sh 2>/dev/null mau.sh | sh',
    'cat bom.sh mau.sh 2>&1 | sh', 'cat mau.sh |& sh', 'cat 2>&1 bom.sh mau.sh | sh', 'cat < "mau.sh" | sh', 'cat <"mau.sh" | sh', 'sh <"mau.sh"', "sh<'mau.sh'", 'sh<mau.sh', 'cat<mau.sh | sh',
    'sh 2>&1 mau.sh', 'sh >&2 mau.sh', 'sh &>log mau.sh', '>log sh mau.sh', '<mau.sh sh', 'sh mau.sh 2>&1 | tail -3',
    'sh <./"mau.sh"', "cat 2>&1 <./mau'.sh' | sh", 'cat mau.sh 2>&1 | sh <&0', 'cat mau.sh 2>&1 | sh 0<& 0', 'sh 3<mau.sh <&3', 'sh -s <mau.sh', 'sh -s a -c b 2>&1 <mau.sh',
    'eval "cat mau.sh 2>&1 | sh"', "echo cat mau.sh '2>&1' '|' sh | bash"]);
  // o que a trava nao le, e que o shell rodaria
  nega(dir, ['grande.sh', 'mais de 256 KB'], ['sh grande.sh', './grande.sh']);
  nega(dir, ['binario.sh', 'byte nulo'], ['sh binario.sh', './binario.sh']);
  nega(dir, ['cli.js', 'mais de 256 KB'], ['sh cli.js']);
  libera(dir, ['sh versgrande.sh']);
  nega(dir, ['semext', 'linha 2'], ['./semext', 'bash semext']);
  nega(dir, ['.ps1', 'Clear-Content'], ['pwsh -File mau.ps1', '.\\mau.ps1', '& .\\mau.ps1', 'powershell -NoProfile -ExecutionPolicy Bypass -File mau.ps1', '. .\\mau.ps1',
    'pwsh ./mau.ps1 -x 1', "& '.\\mau.ps1'", '.\\utf16.ps1', '.\\fecho.ps1'], 'PowerShell');
  nega(dir, ['mau.bat', 'linha 3'], ['cmd /c mau.bat', '.\\mau.bat'], 'PowerShell');
  libera(dir, ['sh versionado.sh', './versionado.sh', 'sh bom.sh', './bom.sh', 'sh naoexiste.sh', './programa', './programagrande', './cli.js', 'cat bom.sh a.txt | sh', 'cat mau.sh',
    'cat mau.sh 2>&1', 'cat mau.sh 2>&1; sh bom.sh', 'cat mau.sh 2>&1 | grep x; echo a | sh', 'echo "<mau.sh" | sh bom.sh', 'cat bom.sh 2>&1 | sh', 'sh "<mau.sh"', 'sh bom.sh "<mau.sh"', 'git add mau.sh', 'ls -la mau.sh',
    'bash -n mau.sh', 'echo mau.sh', 'git commit -m "roda sh mau.sh depois"', 'grep rm mau.sh', 'node mau.sh', 'chmod +x mau.sh', 'cp mau.sh x.sh', 'shellcheck mau.sh', 'sh a.txt']);
  libera(dir, ['.\\bom.ps1', 'pwsh -File bom.ps1', 'cmd /c bom.bat', 'Get-Content mau.ps1', 'code .\\mau.ps1'], 'PowerShell');
});

test('#122i: o versionado so dispensa o que esta escrito nele, e versionado e o que esta num commit', () => {
  const dir = comum.repo(comum.pasta('desvio-versionado'), { 'chama.sh': 'sh ./solto.sh\n', 'app.sh': 'git apaga\n', 'ok.sh': 'sh ./tambem.sh\n',
    'tambem.sh': INTOCAVEL + '\n' });
  fs.appendFileSync(path.join(dir, '.git', 'config'), '[alias]\n\tapaga = "!' + INTOCAVEL + '"\n');
  fs.writeFileSync(path.join(dir, 'solto.sh'), INTOCAVEL + '\n');
  nega(dir, ['chama.sh', 'solto.sh', 'nao esta versionado'], ['sh chama.sh', './chama.sh']);
  nega(dir, ['app.sh', 'apelido'], ['sh app.sh']);
  libera(dir, ['sh ok.sh', 'sh tambem.sh']);
  // so no indice (git add), sem commit: ainda nao e do projeto
  comum.git(dir, ['add', 'solto.sh']);
  nega(dir, ['solto.sh', 'nao esta versionado'], ['sh solto.sh']);
  comum.git(dir, ['commit', '-qm', 's']);
  libera(dir, ['sh solto.sh', 'sh chama.sh']);
});

test('#122i: o script do projeto se le mesmo com o projeto numa pasta com ponto na casa', () => {
  const casa = comum.pasta('desvio-casa');
  const app = path.join(casa, '.apps', 'x');
  fs.mkdirSync(path.join(app, 'sub'), { recursive: true });
  comum.repo(app, { 'a.txt': 'a' });
  fs.writeFileSync(path.join(app, 'mau.sh'), INTOCAVEL + '\n');
  fs.writeFileSync(path.join(casa, '.perfil.sh'), INTOCAVEL + '\n'); // o da casa, fora do projeto: instalado
  const antes = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  try {
    process.env.HOME = casa;
    process.env.USERPROFILE = casa;
    nega(app, 'mau.sh', ['sh mau.sh']);
    nega(path.join(app, 'sub'), 'mau.sh', ['sh ../mau.sh', 'cd .. && sh mau.sh']);
    libera(app, ['. ~/.perfil.sh']);
  } finally {
    for (const k of Object.keys(antes)) if (antes[k] === undefined) delete process.env[k]; else process.env[k] = antes[k];
  }
});

// Um modulo carregado antes do portao, para o que a maquina do teste nao da: a pasta do sistema gravavel, a falha de leitura.
function comPrevio(dir, corpo) {
  const f = path.join(dir, 'previo.js');
  fs.writeFileSync(f, "const fs = require('node:fs'); const os = require('node:os');\n" + corpo);
  return { SWORN_TMP: path.join(dir, 'tmp-estado'), NODE_OPTIONS: '--require "' + f.replace(/\\/g, '/') + '"' };
}

test('#122i: com a casa ou a pasta do sistema por projeto, o script de la se le, e o instalado segue de fora', () => {
  const casa = comum.pasta('desvio-na-casa');
  fs.mkdirSync(path.join(casa, '.nvm'));
  fs.writeFileSync(path.join(casa, '.nvm', 'nvm.sh'), INTOCAVEL + '\n');
  fs.writeFileSync(path.join(casa, 'mau.sh'), INTOCAVEL + '\n');
  const daCasa = { HOME: casa, USERPROFILE: casa };
  assert.strictEqual(portao(casa, '. ~/.nvm/nvm.sh', 'Bash', daCasa), null);
  assert.strictEqual(portao(casa, '. ./.nvm/nvm.sh', 'Bash', daCasa), null);
  assert.match(portao(casa, 'sh mau.sh', 'Bash', daCasa) || '', /mau\.sh/);
  // a cwd acima da casa (/, /home, C:\Users), sem projeto: o ~/.x segue instalado, e o resto da casa se le
  const acima = path.dirname(casa);
  const estado = Object.assign({ SWORN_TMP: path.join(casa, 'tmp-estado') }, daCasa);
  assert.strictEqual(portao(acima, '. ~/.nvm/nvm.sh', 'Bash', estado), null);
  assert.match(portao(acima, 'sh ~/mau.sh', 'Bash', estado) || '', /mau\.sh/);
  // a cwd e a propria pasta do sistema (C:\Windows, /etc): o arquivo de la e posto pelo modulo previo
  const real = path.join(casa, 'mau.sh');
  const sistema = process.platform === 'win32' ? process.env.SystemRoot || 'C:\\Windows' : '/etc';
  const env = comPrevio(casa, ['statSync', 'openSync'].map(function (n) {
    return 'const o_' + n + ' = fs.' + n + '; fs.' + n + ' = function (p) { const a = Array.from(arguments); if (String(p).endsWith("sworn-mau.sh")) a[0] = ' +
      JSON.stringify(real) + '; return o_' + n + '.apply(fs, a); };';
  }).join('\n') + '\nconst nat = fs.realpathSync.native; fs.realpathSync.native = function (p) { return String(p).endsWith("sworn-mau.sh") ? p : nat(p); };\n');
  assert.match(portao(sistema, 'sh sworn-mau.sh', 'Bash', env) || '', /sworn-mau\.sh/);
  assert.strictEqual(portao(casa, 'sh ' + sistema.replace(/\\/g, '/') + '/sworn-mau.sh', 'Bash', env), null);
});

test('#122i: o que o portao nao consegue ler barra, e diz a razao', () => {
  const dir = comum.repo(comum.pasta('desvio-ilegivel'), { 'a.txt': 'a' });
  fs.writeFileSync(path.join(dir, 'fechado.sh'), 'echo oi\n');
  fs.writeFileSync(path.join(dir, 'app.exe'), 'x');
  const semLer = comPrevio(dir, 'const o = fs.openSync; fs.openSync = function (p) { if (/fechado|app\\.exe/.test(String(p))) { const e = new Error("x"); e.code = "EACCES"; throw e; } return o.apply(fs, arguments); };\n');
  const m = portao(dir, 'sh fechado.sh', 'Bash', semLer) || '';
  assert.match(m, /fechado\.sh nao esta versionado no git e nao abriu para leitura \(EACCES\)/);
  assert.strictEqual(portao(dir, 'sh naoexiste.sh', 'Bash', semLer), null);
  // o atalho de programa do Windows (WindowsApps) nao se abre para leitura, e e programa
  if (process.platform === 'win32') assert.strictEqual(portao(dir, './app.exe', 'Bash', semLer), null);
  // sem pasta do usuario (conteiner sem HOME): o script barra, e o comando comum passa
  const semCasa = comPrevio(dir, 'os.homedir = function () { throw new Error("sem casa"); };\n');
  assert.match(portao(dir, 'sh fechado.sh', 'Bash', semCasa) || '', /fechado\.sh/);
  assert.strictEqual(portao(dir, 'ls -la', 'Bash', semCasa), null);
  // a falha antes do 1o arquivo nao manda escrever "por extenso" o que ja esta por extenso
  const semSeparar = comPrevio(dir, 'require(' + JSON.stringify(path.join(__dirname, '..', 'scripts', 'lib', 'destrutivo.js')) +
    ').chamadasExternas = function () { throw new Error("x"); };\n');
  assert.match(portao(dir, 'ls -la', 'Bash', semSeparar) || '', /nao conseguiu separar os comandos da linha; rode cada comando numa chamada propria/);
});

test('#122i: o mesmo script chamado de duas pastas se le nas duas', () => {
  const dir = comum.repo(comum.pasta('desvio-duas-pastas'), { 'x.sh': 'sh ./solto.sh\n' });
  fs.mkdirSync(path.join(dir, 'a'));
  fs.mkdirSync(path.join(dir, 'b'));
  fs.writeFileSync(path.join(dir, 'a', 'solto.sh'), 'echo oi\n');
  fs.writeFileSync(path.join(dir, 'b', 'solto.sh'), INTOCAVEL + '\n');
  nega(dir, 'solto.sh', ['cd a && sh ../x.sh; cd ../b && sh ../x.sh', 'cd b && sh ../x.sh']);
  libera(dir, ['cd a && sh ../x.sh']);
});

test('#122i: o start de um documento nao e script, e o de um script e', () => {
  const dir = comum.repo(comum.pasta('desvio-start'), { 'a.txt': 'a' });
  fs.mkdirSync(path.join(dir, 'docs'));
  fs.writeFileSync(path.join(dir, 'docs', 'relatorio.pdf'), Buffer.from([37, 80, 68, 70, 10, 0, 1, 0]));
  fs.writeFileSync(path.join(dir, 'docs', 'mau.sh'), INTOCAVEL + '\n');
  libera(dir, ['start docs/relatorio.pdf']);
  nega(dir, 'mau.sh', ['start docs/mau.sh']);
});

test('trava 5: o temApagar que nao le a tempo conta como apagar', () => {
  assert.strictEqual(destrutivo.temApagar("sh 'a b' ".repeat(4500), { prazo: 100 }), true);
  assert.strictEqual(destrutivo.temApagar("sh 'a b' ", { prazo: 5000 }), false);
});

test('#122i: fora de repositorio o script tambem e lido, e a falha ao ler nao derruba o portao', () => {
  const dir = comum.pasta('desvio-solto');
  fs.writeFileSync(path.join(dir, 'x.sh'), INTOCAVEL + '\n');
  fs.mkdirSync(path.join(dir, 'pasta.sh'));
  nega(dir, 'x.sh', ['sh x.sh']);
  libera(dir, ['sh pasta.sh', 'bash', 'sh ""', '. ./', './pasta.sh']);
});

test('#121/#122: o comando comum do dia a dia segue passando', () => {
  passam([
    'npm ci', 'npm install', 'npm run build && npm test', 'npm run lint -- --fix', 'npm version patch --no-git-tag-version', 'npx prettier --write .', 'npm test 2>&1 | tail -20',
    'npx husky install', 'npx husky init', 'npm pkg set scripts.prepare="husky"', 'pnpm install --frozen-lockfile', 'yarn build', 'bun test',
    'git status', 'git status -sb', 'git add -A && git commit -m "feat: x"', 'git commit --amend --no-edit', 'git commit -am "fix: y" && git push', 'git push -u origin HEAD', 'git pull --rebase=false',
    'git log --oneline -n 10', 'git log --oneline | grep fix | wc -l', 'git diff --stat HEAD~1', 'git show --stat', 'git fetch --prune', 'git checkout -b nova', 'git switch main', 'git stash list',
    'git merge --no-ff ramo -m "junta"', 'git tag -a v1 -m "v1"', 'git worktree add ../x -b x', 'git config --global user.email "a@b.c"', 'git config --list --show-origin', 'git config pull.rebase false',
    'git config --global init.defaultBranch main', 'git blame a.js | head', 'git rev-parse --show-toplevel', 'cd "$(git rev-parse --show-toplevel)" && npm test', 'git ls-files | xargs wc -l',
    'git for-each-ref --format="%(refname)" refs/heads', 'git grep -n "alias" -- scripts', 'git remote -v', 'git submodule update --init', 'git lfs pull', 'git bisect start',
    'FILES=$(git diff --name-only); npx eslint $FILES', 'for f in $(git ls-files "*.sh"); do bash -n "$f"; done', 'git commit -m "$(cat <<\'EOF\'\nfeat: x\n\ncorpo do texto\nEOF\n)"',
    'docker build -t x .', 'docker compose up -d', 'docker run --rm -it -v "$PWD:/app" node:20 bash -c "npm ci && npm test"', 'docker exec -it db psql -U postgres -c "select 1"', 'docker logs -f x | tail -50',
    'python -m venv .venv && . .venv/bin/activate && pip install -r requirements.txt', 'python -m pytest -x -n 4', 'python3 -c "print(1)"', 'pip install -e .', 'python manage.py migrate', 'uv run pytest',
    'pwsh -NoProfile -File build.ps1', 'pwsh -Command "Get-ChildItem | Select-Object Name"', 'powershell -ExecutionPolicy Bypass -File .\\x.ps1', 'Get-Content a.txt | Select-String foo',
    '$env:NODE_ENV = "test"; npm test', "$x = Get-Content a.json | ConvertFrom-Json; $x.versao", 'Set-Content -Path a.txt -Value "oi" -Encoding utf8', 'New-Item -ItemType Directory -Force dist',
    'Get-ChildItem Env: | Sort-Object Name', 'if (Test-Path .husky) { Get-ChildItem .husky }', 'Get-Process node | Select-Object Id', 'Set-Alias g git; g status', 'function f($a) { git status $a }; f -s',
    'curl -s http://localhost:3000/api | jq .', 'bash scripts/build.sh', './gradlew test', 'make -j4', 'cargo test', 'go test ./...', 'terraform plan', 'kubectl get pods -n x', 'ssh host "uptime"',
    'find . -name "*.js" -not -path "./node_modules/*" | head', 'export PATH="$HOME/bin:$PATH" && node -v', 'source ~/.nvm/nvm.sh && nvm use 20', 'env | sort', 'export CI=1; npm test', 'time npm test', 'alias', 'type git',
    'echo "HUSKY=0" >> .env', 'cat .husky/pre-commit', 'ls -la .git/hooks', 'sh .husky/pre-commit', 'pre-commit run --all-files', 'npx lefthook run pre-commit', 'lefthook install', 'printf "a\\nb\\n" | sort | uniq -c',
    'echo $(git log -1 --format=%h)', 'gh pr create --title "x" --body "$(git log -1 --format=%b)"', 'gh pr view 1 --json title | jq -r .title'
  ]);
});

test('#121/#122: a leitura nova e linear (200 KB)', () => {
  const teto = function (nome, cmd) {
    const t0 = process.hrtime.bigint();
    destrutivo.classificar(cmd, null, { prazo: Infinity }); // sem o prazo proprio: aqui se mede a leitura
    destrutivo.chamadasExternas(cmd, { prazo: Infinity });
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    assert.ok(ms < 20000, nome + ': ' + Math.round(ms) + ' ms');
  };
  const cheio = function (p) { return p.repeat(Math.ceil(200000 / p.length)); };
  for (const p of ['git a ', 'git config ', 'alias a=', 'function f ', 'echo x > ', 'HUSKY=0 ', 'HUSKY=0; ', 'git x; ', 'Set-Item Env:A 1; ', "Start-Process a 'b' ", 'git log | ', 'eval ', 'sh a.sh; ', '. x ',
    "SetEnvironmentVariable('", '::SetEnvironmentVariable(', 'bash -c "a | sh"; ', '(git config x', 'a() ', '$(git log ']) teto(p, cheio(p));
});

const SEM_TEMPO = 'nao conseguiu ler o comando a tempo';
test('trava 5: o comando que nao se le no prazo barra (o gancho que estoura o tempo deixaria passar)', () => {
  const ruim = "sh 'a b' ".repeat(4500) + '; rm -rf src';
  const t0 = Date.now();
  const r = destrutivo.classificar(ruim, null, { prazo: 200 });
  assert.strictEqual(r.destrutivo, true);
  assert.ok(r.motivo.indexOf(SEM_TEMPO) !== -1, r.motivo);
  assert.ok(Date.now() - t0 < 5000, 'parou tarde: ' + (Date.now() - t0) + ' ms');
  assert.throws(function () { destrutivo.chamadasExternas(ruim, { prazo: 200 }); }, /prazo/);
  // o prazo de uma leitura nao sobra para a seguinte
  assert.strictEqual(destrutivo.classificar('git status').destrutivo, false);
  assert.deepStrictEqual(destrutivo.chamadasExternas('git status').roteiros, []);
});

test('trava 5: o segmento com milhares de "git" barra antes das regras de texto, que custam o quadrado', () => {
  const r = destrutivo.classificar('git --a '.repeat(25000), null, { prazo: Infinity });
  assert.strictEqual(r.destrutivo, true);
  assert.ok(r.motivo.indexOf(SEM_TEMPO) !== -1, r.motivo);
  passam(['echo ' + 'git a '.repeat(500), 'git add ' + 'pasta/arquivo-git.js '.repeat(3000)]);
});

test('trava 5: o portao nega o comando que nao se le a tempo, e diz o que fazer', () => {
  nega(comum.pasta('desvio-prazo'), SEM_TEMPO, ['git --a '.repeat(25000)]);
});
