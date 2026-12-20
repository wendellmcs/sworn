'use strict';
// P4.1 (D1001): o comando que so le dispensa os dois `git status` do conferir-depois.js. Um falso "so le" deixa passar a
// obra do comando, entao a tabela do que NAO so le e a que importa; a do que so le guarda o ganho.
const test = require('node:test');
const assert = require('node:assert');
const { soLe } = require('../scripts/lib/so-le.js');

test('P4.1: so le - as formas comuns de leitura', () => {
  for (const c of [
    'ls', 'ls -la src && pwd', 'cat a.txt | head -5', 'cd "C:/x y" && grep -rn "a\\|b" src/*.js | head',
    'grep -n x a.js 2>/dev/null; echo "--- b"', 'ls scripts 2>&1 | wc -l', 'echo a >/dev/null',
    'git status --short', 'git -C ../outro log --oneline -5', 'git --no-pager diff HEAD~1 -- a.js', 'git branch --show-current',
    'git show HEAD@{1}:a.js', 'S="C:/x"; git diff $S/a.js', 'S=C:/x; grep -n a "$S/b.txt"',
    "sed -n '1,30p' a.js", 'sed -n 5p a.js', "sed -n '$p' a.js", "sed 's/[a-z]/?/g' a.js", "sed -n -e 1p -e '3,4p' a.js",
    'sort -u a | uniq -c | sort -rn', 'rg -n foo src', 'find . -name "*.js" -not -name "*.test.js" | head',
    'for f in a b; do echo "== $f"; sed -n 1,12p scripts/$f.js; done', 'F=$(grep -rln x test | head -1); grep -n y "$F"',
    'for i in {1..3}; do git show HEAD~$i:a.js; done', 'if [ -f a ]; then cat a; else echo nao; fi', '( cd src && ls )', 'ls # rm x', "echo 'a > b; rm c'"
  ]) assert.strictEqual(soLe(c), true, c);
});

test('P4.1: nao so le - o que grava, o que roda outro programa e o que aqui nao se ve', () => {
  for (const c of [
    '', '   ', undefined, 'qualquer', 'rm a', 'ls; rm a', 'ls && node x.js', 'ls\nrm a', 'ls & rm a', 'cat a | tee b', 'cat a | sh',
    // redirecionamento, heredoc e substituicao
    'echo a > b', 'echo a >> b', 'echo a 2>b', 'echo a>b', 'echo a >/dev/null/../b', 'echo a > /dev/nullo', 'echo \\>/dev/null; rm a', 'cat <<EOF\na\nEOF',
    'echo "$(rm a)"', 'echo $(rm a)', 'echo `rm a`', 'echo "`rm a`"', "echo $'\\'' ; rm a ; echo '", 'cat <(rm a)',
    'echo ${a:=b}', 'echo "${x@P}"', 'echo $[a]',
    // git
    'git add a', 'git checkout a', 'git commit -m a', 'git branch nova', 'git branch -D a', 'git stash', 'git -c a.b=c status',
    'git diff --output=a', 'git diff --outp a', 'git log --ext-diff', 'git grep -Orm a', 'git grep -nOrm a', "git grep -lO'sed -i s/a/b/' a", 'git grep --open-files-in-pager=rm a',
    'git cat-file --filters HEAD:a', 'git diff --\\output=a', 'git diff "--out"put=a', 'git',
    // opcao que grava trazida por variavel, substituicao ou chave
    'X=--output=a; git diff $X', 'X="b --output=a"; git diff $X', 'X=\\--output=a; git diff $X', 'X=output; git diff --$X=a',
    'git diff $(echo --output=a)', 'X=$(echo --output=a); git diff $X', 'git diff {--output=a,b}', 'X="b "; sort $X-oa',
    // a variavel vazia antes do traco (de nome ou especial) e a chave do `for` entregam a opcao inteira
    'X=$Y--output=a; git diff $X', 'X=${Y}--output=a; git diff $X', 'X=$@--output=a; git diff $X', 'git diff $@--output=a',
    'git diff $*--output=a', 'git diff $!--output=a', 'for X in $Y--output=a; do git diff $X; done',
    'for X in {-,}-output=a; do git diff $X; done', 'for X in {--output=a,b}; do git diff $X; done',
    'for X in {${Y},--output=a}; do git diff $X; done', 'git diff {${Y},--output=a}', 'git diff {{b,c},--output=a}', 'sort -{n..p} a',
    'for x in --output=a; do git diff $x; done', 'for x in "b -oa"; do sort $x; done',
    // sed, sort, uniq, find, rg
    'sed -i s/a/b/ f', 'sed -n -i 1p f', 'sed -ni 1p f', 'sed --in-place 1p f', 'sed 1p f -i', 'sed 1p \\-i f', "sed 's/a/b/w c' f",
    "sed 's/a/rm b/e' f", "sed '1w c' f", "sed -n '1e rm a' f", 'sed -n "$X" f', 'sed -f a b', 'p="1w c"; sed -n "$p" f', 'sed -e 1p -e "w c" f', 'sed',
    'sort -o a a', 'sort -uoa a', 'sort --output=a a', 'sort --compress-program=x a', 'uniq a b', 'uniq $X', 'uniq a*',
    'find . -delete', 'find . -exec rm {} +', 'find . -ok rm {} +', 'find . -fprint a', 'find . -fls a', 'rg --pre x a',
    'rg --hostname-bin=x a',
    // variavel que troca o programa, e o indice que o bash calcula
    'PATH=.; ls', 'export PATH=.; ls', 'PATH=. ls', 'for PATH in .; do ls; done', 'GIT_EXTERNAL_DIFF=x; git diff', 'A=1 ls',
    "printf -v 'a[$(rm b)]' x", "[[ 'a[$(rm b)]' -eq 0 ]]", "test -v 'a[$(rm b)]'",
    'ls() { rm a; }; ls', 'xargs rm', 'command -v a', 'awk 1 a', 'alias ls=rm', 'eval ls'
  ]) assert.strictEqual(soLe(c), false, String(c));
});
