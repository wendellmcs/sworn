'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const sanit = require('../scripts/lib/sanitacao.js');
// R3f: os repositorios temporarios assinam com um autor de ensaio, nao com a identidade global da maquina
const comum = require('./lib/comum.js');
comum.identidadeDeEnsaio();

const RAIZ = path.join(__dirname, '..');
// #126: num worktree ligado o vocabulario so existe na copia principal
const VOCABULARIO = sanit.acharVocabulario(RAIZ).arquivo;
const LOCAIS = sanit.classes(RAIZ, VOCABULARIO);

/**
 * D79: a sanitacao e um PORTAO, nao uma revisao. "Maestrosa, nao pode passar
 * nada" nao se garante com leitura manual no fim - se garante com um detector
 * que roda no `npm test` e REPROVA o repositorio.
 *
 * Este arquivo NAO escreve nenhum vazamento por extenso: as iscas vem das
 * proprias classes. Um teste que contivesse o vazamento de mentira se acusaria
 * na propria varredura.
 */

// ── o instrumento, antes do que ele mede ─────────────────────────────────

test('sanitacao: o autoteste passa - controle positivo E negativo por classe', () => {
  const r = sanit.autoteste(RAIZ);
  const detalhe = r.falhas.map((f) => f.classe + '/' + f.tipo + ': ' + f.porQue).join(' | ');
  assert.ok(r.ok, 'o detector nao se provou: ' + detalhe);
  assert.ok(r.genericas >= 7, 'menos classes genericas do que o desenho previa');
});

test('sanitacao: toda classe tem isca e controle - nenhuma entra sem prova', () => {
  LOCAIS.forEach((c) => {
    assert.ok(c.isca, c.chave + ' sem isca: seria classe que nunca se provou');
    assert.ok(c.controle, c.chave + ' sem controle negativo');
    assert.notStrictEqual(c.isca, c.controle, c.chave + ': isca igual ao controle nao testa nada');
  });
  assert.strictEqual(new Set(LOCAIS.map((c) => c.chave)).size, LOCAIS.length, 'chave de classe repetida');
});

test('sanitacao: o detector publicavel NAO carrega vocabulario privado', () => {
  // D133: nome de pessoa, empresa e projeto interno sao do dono. Se morassem no
  // modulo, ele iria ao repo publico levando o que existe para impedir.
  const fonte = require('node:fs').readFileSync(path.join(RAIZ, 'scripts/lib/sanitacao.js'), 'utf8');
  const achados = sanit.varrerTexto(fonte, 'scripts/lib/sanitacao.js', LOCAIS);
  assert.strictEqual(achados.length, 0,
    'o proprio detector vaza: ' + achados.map((a) => a.classe + ' -> ' + a.trecho).join(', '));
});

test('sanitacao: sem o arquivo local o detector ainda roda, e declara que roda assim', () => {
  const soGenericas = sanit.classes(path.join(RAIZ, 'test'));
  assert.strictEqual(soGenericas.length, sanit.CLASSES_GENERICAS.length);
  assert.ok(sanit.autoteste(path.join(RAIZ, 'test')).ok, 'modo degradado tem de continuar valido');
});

// ── controles negativos que a D79 pagou caro para aprender ───────────────

test('sanitacao: "task-completion" NAO e chave - o falso positivo da D79', () => {
  const r = sanit.varrerTexto('const x = "ta' + 'sk-completion";', 'a.js', LOCAIS);
  assert.strictEqual(r.filter((a) => a.classe === 'segredo').length, 0);
});

test('sanitacao: /mingw64/bin NAO e impressao de maquina, o uname e', () => {
  const caminho = sanit.varrerTexto('/ming' + 'w64/bin/git status', 'a.js', LOCAIS);
  assert.strictEqual(caminho.filter((a) => a.classe === 'impressao_de_maquina').length, 0);
  const uname = sanit.varrerTexto('MINGW64_NT-' + '10.0-26200', 'a.js', LOCAIS);
  assert.strictEqual(uname.filter((a) => a.classe === 'impressao_de_maquina').length, 1);
});

test('sanitacao: caminho generico nao e pessoal; pasta de usuario e', () => {
  assert.strictEqual(sanit.varrerTexto('rm -rf /tmp/build', 'a.js', LOCAIS).length, 0);
  const pessoal = sanit.varrerTexto('C:' + '\\Users\\' + 'fulano\\x', 'a.js', LOCAIS);
  assert.strictEqual(pessoal.filter((a) => a.classe === 'caminho_de_maquina').length, 1);
});

test('sanitacao: dominio reservado nao e vazamento, dominio real e', () => {
  assert.strictEqual(sanit.varrerTexto('x = "teste' + '@exemplo.com"', 'a.js', LOCAIS).length, 0);
  assert.strictEqual(sanit.varrerTexto('x = "alguem' + '@empresa.com.br"', 'a.js', LOCAIS).length, 1);
});

test('sanitacao: versao semantica nao e IP privado', () => {
  assert.strictEqual(sanit.varrerTexto('node 10.0.2 minimo', 'a.js', LOCAIS).length, 0);
  assert.strictEqual(sanit.varrerTexto('gw em 192.' + '168.0.1', 'a.js', LOCAIS).length, 1);
});

test('sanitacao: a excecao de atribuicao nao libera segredo no mesmo arquivo', () => {
  const segredo = sanit.CLASSES_GENERICAS.filter((c) => c.chave === 'segredo')[0].isca;
  const r = sanit.varrerTexto(segredo, '.claude-plugin/plugin.json', LOCAIS);
  assert.strictEqual(r.length, 1, 'excecao por arquivo inteiro deixaria um segredo passar');
});

test('sanitacao: todo achado cita arquivo e linha - regra anti-teatro', () => {
  const isca = sanit.CLASSES_GENERICAS[0].isca;
  const r = sanit.varrerTexto('linha 1\nlinha 2\n' + isca, 'x/y.js', LOCAIS);
  assert.ok(r.length >= 1);
  assert.strictEqual(r[0].arquivo, 'x/y.js');
  assert.strictEqual(r[0].linha, 3);
});

// D597 (revisao completa, A10-01): ID de sessao do Claude Code e dado do dono quando a sessao e desta maquina.
test('sanitacao: sessoesLocais le os IDs das transcricoes em <projects>/<projeto>/<id>.jsonl', () => {
  const fs = require('node:fs');
  const home = comum.temporaria('sworn sessoes-');
  try {
    const id = '0f0f0f0f-' + '1111-4222-8333-444444444444';
    const projetos = path.join(home, '.claude', 'projects');
    fs.mkdirSync(path.join(projetos, 'proj'), { recursive: true });
    fs.writeFileSync(path.join(projetos, 'proj', id + '.jsonl'), '{}\n');
    fs.writeFileSync(path.join(projetos, 'proj', 'notas.txt'), 'x');
    fs.writeFileSync(path.join(projetos, 'solto.txt'), 'arquivo fora de pasta de projeto nao e leitura que falhou');
    const r = sanit.sessoesLocais(projetos);
    assert.deepStrictEqual([...r.ids], [id]);
    assert.deepStrictEqual(r.naoLidas, []);
    const sem = sanit.sessoesLocais(path.join(home, 'nao-existe'));
    assert.strictEqual(sem.ids.size, 0, 'sem a pasta: nenhum ID, sem lancar');
    assert.deepStrictEqual(sem.naoLidas, [], 'pasta que nao existe e "nada a comparar", nao leitura que falhou');
  } finally { require('node:fs').rmSync(home, { recursive: true, force: true }); }
});

// Revisao cega do L1, ronda 1 (estados, manutencao): so a pasta AUSENTE e "nada a comparar". A que existe e nao abre
// (aqui um arquivo no lugar dela: ENOTDIR, portavel) e leitura que falhou - e a classe sessao_local procurou no vazio.
function comConfig(dir, fn) {
  const antes = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = dir;
  try { return fn(); } finally {
    if (antes === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = antes;
  }
}

test('sanitacao: sessoesLocais separa a pasta que nao existe da que nao abre', () => {
  const fs = require('node:fs');
  const dir = comum.temporaria('sworn sessoes-ruim-');
  try {
    const arquivo = path.join(dir, 'projects');
    fs.writeFileSync(arquivo, 'nao sou pasta');
    const r = sanit.sessoesLocais(arquivo);
    assert.strictEqual(r.ids.size, 0);
    assert.strictEqual(r.naoLidas.length, 1, 'pasta que existe e nao abre tem de aparecer como nao lida');
    assert.strictEqual(r.naoLidas[0].pasta, arquivo);
    assert.ok(r.naoLidas[0].porQue, 'sem o motivo o dono nao sabe o que consertar');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('sanitacao: a classe sessao_local le as transcricoes de CLAUDE_CONFIG_DIR, como o resto do plugin', () => {
  const fs = require('node:fs');
  const cfg = comum.temporaria('sworn cfg-');
  try {
    const id = '0e0e0e0e-' + '1111-4222-8333-555555555555';
    fs.mkdirSync(path.join(cfg, 'projects', 'proj'), { recursive: true });
    fs.writeFileSync(path.join(cfg, 'projects', 'proj', id + '.jsonl'), '{}\n');
    const achados = comConfig(cfg, () => sanit.varrerTexto('id: ' + id, 'a.js', sanit.CLASSES_GENERICAS));
    assert.strictEqual(achados.filter((a) => a.classe === 'sessao_local').length, 1,
      'com CLAUDE_CONFIG_DIR a transcricao nao mora em ~/.claude: o ID da sessao passava como UUID qualquer');
  } finally { fs.rmSync(cfg, { recursive: true, force: true }); }
});

test('sanitacao: pasta de transcricoes que nao abre reprova o autoteste e tira o limpo do auditar', () => {
  const fs = require('node:fs');
  const cfg = comum.temporaria('sworn cfg-ruim-');
  const dir = repo();
  try {
    fs.writeFileSync(path.join(cfg, 'projects'), 'nao sou pasta');
    comConfig(cfg, () => {
      const prova = sanit.autoteste(dir);
      assert.strictEqual(prova.ok, false, 'o autoteste dava ok com a isca sozinha no conjunto');
      assert.ok(prova.falhas.some((f) => f.classe === 'sessao_local'), JSON.stringify(prova.falhas));
      const r = sanit.auditar(dir);
      assert.ok(r !== null, 'git nao respondeu');
      assert.strictEqual(r.achados.length, 0);
      assert.strictEqual(r.limpo, false, 'limpo sobre IDs de sessao que nao foram procurados');
      assert.strictEqual(r.sessoes.naoLidas.length, 1);
    });
    assert.ok(sanit.autoteste(dir).ok, 'sem a sobreposicao o autoteste volta a passar');
  } finally {
    fs.rmSync(cfg, { recursive: true, force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('sanitacao: UUID qualquer nao acusa; o da isca de sessao local acusa', () => {
  const classe = sanit.CLASSES_GENERICAS.filter((c) => c.chave === 'sessao_local')[0];
  assert.ok(classe, 'falta a classe sessao_local');
  assert.strictEqual(sanit.varrerTexto('id: ' + classe.isca, 'a.js', LOCAIS).filter((a) => a.classe === 'sessao_local').length, 1);
  assert.strictEqual(sanit.varrerTexto('id: ' + classe.controle, 'a.js', LOCAIS).filter((a) => a.classe === 'sessao_local').length, 0);
});

// D599 (ronda 3 do L1): o `_` e caractere de palavra, entao o `\b` nao separa o ID de `sessao_<id>`; e a conferencia
// mostrou que borda nenhuma serve - `code<id>` e `<id>7` vazam o ID inteiro. Sem borda, quem filtra e o soSe (so ID
// desta maquina acusa), e por isso UUID qualquer segue sem acusar.
test('sanitacao: ID de sessao colado a qualquer caractere tambem acusa', () => {
  const classe = sanit.CLASSES_GENERICAS.filter((c) => c.chave === 'sessao_local')[0];
  const acusa = (t) => sanit.varrerTexto(t, 'a.js', LOCAIS).filter((a) => a.classe === 'sessao_local').length;
  ['sessao_' + classe.isca, classe.isca + '_copia', 'x' + classe.isca, classe.isca.toUpperCase(),
    'code' + classe.isca, classe.isca + '7', 'a' + classe.isca + 'abc'].forEach((t) => {
    assert.strictEqual(acusa(t), 1, t);
  });
  assert.strictEqual(acusa('a' + classe.controle + '7'), 0, 'UUID que nao e sessao desta maquina, colado ou nao, nao acusa');
});

// ── as TRES superficies do repositorio de verdade ────────────────────────

test('sanitacao: docs/ fica fora da superficie publicavel (D132 §1.3)', () => {
  const s = sanit.superficiePublicavel(RAIZ);
  assert.ok(s !== null, 'git nao respondeu - varredura sem veredito nao vale');
  assert.strictEqual(s.filter((a) => a.indexOf('docs/') === 0).length, 0);
  assert.ok(s.length > 50, 'superficie pequena demais: o ls-files provavelmente falhou');
});

test('superficie 1: o CONTEUDO publicavel nao vaza', () => {
  const arquivos = sanit.superficiePublicavel(RAIZ);
  assert.ok(arquivos !== null, 'git nao respondeu');
  const achados = sanit.varrerArquivos(RAIZ, arquivos, LOCAIS);
  const lista = achados.map((a) => a.classe + ' ' + a.arquivo + ':' + a.linha + ' -> ' + a.trecho);
  assert.strictEqual(achados.length, 0, 'vazamento no conteudo:\n  ' + lista.join('\n  '));
});

/**
 * As superficies 2 e 3 sao do HISTORICO, e historico nao se exporta junto: o
 * repositorio publico nasce com commit inicial proprio (D133 §2). Logo elas
 * valem no repositorio PUBLICADO, nao no de trabalho.
 *
 * Como se distingue um do outro sem marcador novo: o repositorio de trabalho e o
 * unico que tem `.sanitacao-local.json` - o vocabulario privado do dono, que o
 * .gitignore mantem fora do git e que por definicao nunca chega ao publico.
 *
 * Isto NAO e afrouxar a catraca para o teste passar. E medir a superficie certa:
 * no export, sem arquivo local, os dois testes rodam e TEM de passar - foi assim
 * que o commit inicial foi conferido antes de existir remoto.
 */
const REPO_DE_TRABALHO = sanit.lerVocabularioLocal(RAIZ, VOCABULARIO).termos.length > 0;

test('superficie 2: a AUTORIA do historico nao carrega e-mail pessoal (D132 §3)', (t) => {
  if (REPO_DE_TRABALHO) {
    t.skip('repositorio de trabalho: o historico daqui vai para o repo PRIVADO, nunca para o publico');
    return;
  }
  const autores = sanit.autoresDoHistorico(RAIZ);
  assert.ok(autores !== null, 'git log nao respondeu');
  const achados = sanit.varrerAutores(autores);
  assert.strictEqual(achados.length, 0,
    'e-mail em metadado de commit:\n  ' + achados.map((a) => a.trecho).join('\n  '));
});

test('superficie 3: as MENSAGENS de commit nao vazam (D133)', (t) => {
  if (REPO_DE_TRABALHO) {
    t.skip('repositorio de trabalho: as mensagens daqui vao para o repo PRIVADO');
    return;
  }
  const msgs = sanit.mensagensDoHistorico(RAIZ);
  assert.ok(msgs !== null, 'git log nao respondeu');
  const achados = sanit.varrerMensagens(msgs, LOCAIS);
  const lista = achados.map((a) => a.classe + ' ' + a.arquivo + ' -> ' + a.trecho);
  assert.strictEqual(achados.length, 0, 'vazamento na mensagem:\n  ' + lista.join('\n  '));
});

test('superficie 2 e 3: o detector das duas ainda se prova, mesmo aqui', () => {
  // O skip acima cala a ASSERCAO sobre este repositorio, nunca o instrumento.
  // Sem isto, um detector de historico quebrado passaria despercebido no repo de
  // trabalho e so falharia no export - depois de ja ter dito "limpo".
  assert.strictEqual(sanit.varrerAutores(['F <f' + '@gmail.com>']).length, 1);
  assert.strictEqual(sanit.varrerAutores(['F <1+f' + '@users.noreply.github.com>']).length, 0);
  const isca = [{ sha: 'abc', texto: 'toca ' + 'C:' + '\\Users\\' + 'fulano\\x' }];
  assert.ok(sanit.varrerMensagens(isca, LOCAIS).length >= 1);
});

// == T45 ==================================================================
// O portao das TRES superficies, e o comando que faltava. Ate aqui o modulo
// tinha mais de trezentas linhas e NADA o executava inteiro: so o autoteste e a
// superficie 1 eram chamados. Lib sem comando e codigo que ninguem roda.
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');

const SCRIPT = path.join(RAIZ, 'scripts', 'sanitar.js');

// F1g (8a fatia): o .git de ensaio pelo comum.repo (copiado, com a config no arquivo e sem a manutencao automatica do
// commit) no lugar do `git init`; o commit segue com a identidade de cada teste, por -c. A config do comum.repo assina
// ensaio@ensaio, que a superficie 2 acusa como identidade do proximo commit: troca pelo e-mail da identidadeDeEnsaio
// no proprio arquivo, com um valor so na chave (o `git config user.email X` de um teste abaixo recusa chave com dois).
function gitDeEnsaio(dir) {
  comum.repo(dir);
  const config = path.join(dir, '.git', 'config');
  const antes = fs.readFileSync(config, 'utf8');
  const depois = antes.replace('email = ensaio' + '@ensaio\n', 'email = ensaio' + '@exemplo.com\n');
  assert.notStrictEqual(depois, antes, 'o comum.repo mudou a forma do e-mail de ensaio no .git/config: ' + antes);
  fs.writeFileSync(config, depois);
}

// P4.2: um molde por conteudo do a.txt; os testes seguintes com o mesmo conteudo copiam a pasta, sem add nem commit.
const moldesDoRepo = new Map();
function repo(comLeitura) {
  const conteudo = comLeitura || 'nada aqui\n';
  if (!moldesDoRepo.has(conteudo)) moldesDoRepo.set(conteudo, montarRepo(conteudo));
  const dir = comum.temporaria('sworn sanitar-');
  fs.cpSync(moldesDoRepo.get(conteudo), dir, { recursive: true });
  return dir;
}

function montarRepo(conteudo) {
  const dir = comum.temporaria('sworn sanitar-molde-');
  const g = (args) => spawnSync('git', args, { cwd: dir, encoding: 'utf8', shell: false });
  gitDeEnsaio(dir);
  fs.writeFileSync(path.join(dir, 'a.txt'), conteudo, 'utf8');
  g(['add', '-A']);
  spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t' + '@exemplo.com',
    'commit', '-qm', 'inicial'], { cwd: dir, encoding: 'utf8', shell: false });
  return dir;
}

function repoComMensagemSuja() {
  const dir = comum.temporaria('sworn msg-');
  const g = (args) => spawnSync('git', args, { cwd: dir, encoding: 'utf8', shell: false });
  gitDeEnsaio(dir);
  fs.writeFileSync(path.join(dir, 'a.txt'), 'nada aqui\n', 'utf8');
  g(['add', '-A']);
  // Suja nas DUAS superficies do historico - o e-mail do autor e a mensagem -
  // e limpa no conteudo: o --so-conteudo tem de ignorar as duas, nao so uma.
  spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t' + '@empresa.com.br',
    'commit', '-qm', 'ajusta o que alguem' + '@empresa.com.br pediu'],
    { cwd: dir, encoding: 'utf8', shell: false });
  return dir;
}

function sanitar(raiz, extra) {
  // F1g (8a fatia): no proprio processo de teste, com o ambiente isolado (comum.scriptComoProcesso)
  return comum.scriptComoProcesso(SCRIPT, ['--raiz', raiz].concat(extra || []));
}

test('F1g: o sanitar deste arquivo roda no processo do teste, num repositorio limpo de ensaio', () => {
  const dir = repo();
  try {
    const r = sanitar(dir);
    assert.strictEqual(r.status, 0, r.stdout + r.stderr);
    // o spawnSync traz o pid do processo filho; o scriptComoProcesso nao abre processo
    assert.strictEqual(r.pid, undefined, 'o sanitar tinha de rodar no processo do teste');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ── a correcao que a D133 §7 ja tinha pago, e o codigo nao absorveu ──────

test('sanitacao: a superficie inclui o arquivo NOVO que ainda nao foi adicionado', () => {
  const dir = repo();
  const isca = sanit.CLASSES_GENERICAS.filter((c) => c.chave === 'segredo')[0].isca;
  fs.writeFileSync(path.join(dir, 'recem-escrito.js'), 'const k = "' + isca + '";\n', 'utf8');

  const s = sanit.superficiePublicavel(dir);
  assert.ok(s !== null, 'git nao respondeu');
  assert.ok(s.indexOf('recem-escrito.js') !== -1,
    'com `ls-files` puro o arquivo recem-escrito fica invisivel: foi assim que o ' +
    'export saiu com 92 de 95 arquivos, e os que faltavam eram o proprio detector');

  const achados = sanit.varrerArquivos(dir, s, sanit.CLASSES_GENERICAS);
  assert.strictEqual(achados.length, 1, 'o vazamento no arquivo novo tinha de ser pego');
  assert.strictEqual(achados[0].arquivo, 'recem-escrito.js');
});

test('sanitacao: arquivo ignorado pelo .gitignore fica FORA da superficie', () => {
  const dir = repo();
  fs.writeFileSync(path.join(dir, '.gitignore'), 'privado.json\n', 'utf8');
  fs.writeFileSync(path.join(dir, 'privado.json'), '{"x":1}\n', 'utf8');
  const s = sanit.superficiePublicavel(dir);
  assert.strictEqual(s.indexOf('privado.json'), -1,
    'sem --exclude-standard o proprio ' + sanit.ARQUIVO_LOCAL + ' entraria na varredura, ' +
    'e o vocabulario privado se acusaria inteiro');
});

test('sanitacao: todo achado diz de QUE superficie veio', () => {
  const isca = sanit.CLASSES_GENERICAS.filter((c) => c.chave === 'segredo')[0].isca;
  const dir = repo('const k = "' + isca + '";\n');
  const r = sanit.auditar(dir);
  assert.ok(r !== null, 'git nao respondeu');
  r.achados.forEach((a) => {
    assert.ok([1, 2, 3].indexOf(a.superficie) !== -1,
      'achado sem superficie: a decisao 13 depende de separar o conteudo do resto');
  });
  assert.strictEqual(r.porSuperficie[1], 1);
  assert.ok(sanit.varrerAutores(['F <f' + '@empresa.com>'])[0].superficie === 2);
  assert.ok(sanit.varrerMensagens([{ sha: 'a', texto: 'k ' + isca }], sanit.CLASSES_GENERICAS)[0]
    .superficie === 3);
});

// ── o comando, exercido como processo ────────────────────────────────────

test('sanitar: repositorio limpo -> saida 0 e veredito nas tres superficies', () => {
  const r = sanitar(repo());
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.ok(/SUPERFICIE 1 conteudo/.test(r.stdout), r.stdout);
  assert.ok(/SUPERFICIE 2 autoria/.test(r.stdout), r.stdout);
  assert.ok(/SUPERFICIE 3 mensagens/.test(r.stdout), r.stdout);
  assert.ok(/LIMPO nas tres superficies/.test(r.stdout), r.stdout);
  // A4-03 (pedido 12, microcopy): diz que o ignorado nao foi lido e o que fazer, sem "superficie"
  assert.ok(r.stdout.indexOf('Nao verificados: os arquivos que o .gitignore manda o git ignorar.') !== -1, r.stdout);
  assert.ok(r.stdout.indexOf('Se um deles vai ser publicado, tire-o do .gitignore e rode de novo.') !== -1, r.stdout);
  assert.ok(r.stdout.indexOf('Fora da superficie') === -1, r.stdout);
});

test('sanitar: vazamento no conteudo -> saida 1, com arquivo, linha e superficie', () => {
  const isca = sanit.CLASSES_GENERICAS.filter((c) => c.chave === 'segredo')[0].isca;
  const r = sanitar(repo('const k = "' + isca + '";\n'));
  assert.strictEqual(r.status, 1, 'vazou e o comando devolveu ' + r.status);
  assert.ok(/VAZOU - 1 trecho\(s\) que nao pode\(m\) ir a publico:/.test(r.stdout), r.stdout);
  assert.ok(/S1\s+segredo\s+a\.txt:1/.test(r.stdout), r.stdout);
  // A4-04 (pedido 12, microcopy): o S1 e a palavra do meio explicados na propria saida
  assert.ok(r.stdout.indexOf('S1, S2 e S3 sao as superficies acima: 1 o conteudo e o nome dos arquivos, 2 a autoria') !== -1,
    r.stdout);
  assert.ok(r.stdout.indexOf('Depois do S vem o tipo do que vazou (segredo, email...) e onde ele esta; linha 0 quer dizer que o vazamento') !== -1,
    r.stdout);
  assert.ok(r.stdout.indexOf('e o conserto e renomear; o .sanitacao-local.json na linha 0 vai\npara o .gitignore.') !== -1 ||
    r.stdout.indexOf('e o conserto e renomear; o .sanitacao-local.json na linha 0 vai\r\npara o .gitignore.') !== -1, r.stdout);
  assert.ok(r.stdout.indexOf('achado') === -1, r.stdout);
});

/**
 * A saida deste comando existe para ser colada em relatorio. Imprimir o trecho
 * mudaria o vazamento de lugar em vez de resolve-lo.
 */
test('sanitar: o comando NAO imprime o trecho vazado', () => {
  const isca = sanit.CLASSES_GENERICAS.filter((c) => c.chave === 'segredo')[0].isca;
  const r = sanitar(repo('const k = "' + isca + '";\n'));
  assert.strictEqual(r.stdout.indexOf(isca), -1, 'o segredo saiu no terminal');
  assert.strictEqual(r.stderr.indexOf(isca), -1, 'o segredo saiu no stderr');
});

/**
 * A saida tambem e evidencia colada. Um comando que caca caminho de maquina nao
 * pode abrir a propria saida com o caminho absoluto desta maquina - defeito
 * pego no ensaio, corrigido na origem.
 */
test('sanitar: a raiz sai COMO FOI PEDIDA, nunca resolvida', () => {
  const dir = repo();
  const r = sanitar(dir);
  assert.ok(r.stdout.indexOf('Sanitacao de ' + dir) !== -1, r.stdout.slice(0, 120));
  const comPonto = comum.nodeSync(process.execPath, [SCRIPT], { cwd: dir, encoding: 'utf8', timeout: 60000 });
  assert.ok(/^Sanitacao de \.$/m.test(comPonto.stdout),
    'sem --raiz a primeira linha tinha de ser um ponto, nao o caminho absoluto:\n' +
    comPonto.stdout.split('\n')[0]);
});

test('sanitar: sem git NAO devolve 0 - devolve 2, e diz que nao mediu', () => {
  const dir = comum.temporaria('sworn sem git-');
  const r = sanitar(dir);
  assert.strictEqual(r.status, 2, 'dizer "limpo" sobre o que nao leu e o silencio que isto quebra');
  assert.ok(/NAO DEU PARA MEDIR/.test(r.stderr), r.stderr);
});

test('sanitar: sem o vocabulario local o comando DECLARA que roda assim', () => {
  const r = sanitar(repo());
  assert.ok(r.stdout.indexOf('SEM ' + sanit.ARQUIVO_LOCAL) !== -1, r.stdout);
  assert.ok(/NAO estao sendo procurados/.test(r.stdout),
    'rodar so com as genericas e legitimo; nao dizer que rodou assim, nao');

  // Controle: COM vocabulario, o aviso some e a conta diz quantas classes
  // locais rodaram. Aviso impresso sempre e o mesmo silencio, ao contrario.
  const dir = repo();
  fs.writeFileSync(path.join(dir, '.gitignore'), sanit.ARQUIVO_LOCAL + '\n', 'utf8');
  fs.writeFileSync(path.join(dir, sanit.ARQUIVO_LOCAL), JSON.stringify({
    termos: [{ chave: 'sintetica', nome: 'sintetica', padrao: 'MARCA-INTERNA',
               isca: 'x MARCA-INTERNA y', controle: 'outra coisa' }]
  }), 'utf8');
  const com = sanitar(dir);
  assert.strictEqual(com.stdout.indexOf('SEM ' + sanit.ARQUIVO_LOCAL), -1, com.stdout);
  assert.ok(com.stdout.indexOf(sanit.CLASSES_GENERICAS.length +
    ' classes genericas + 1 do vocabulario local') !== -1, com.stdout);
});

/**
 * Decisao 13: so o CONTEUDO reprova a suite. Este e o teste que a prova - e ele
 * precisa de um repositorio que vaze nas superficies 2 e 3 e NAO no conteudo, senao
 * as duas saidas seriam 0 por coincidencia e o --so-conteudo nao mediria nada.
 */
test('sanitar: --so-conteudo julga a superficie 1 e ignora as outras duas', () => {
  const dir = repoComMensagemSuja();
  const tudo = sanitar(dir);
  assert.strictEqual(tudo.status, 1, 'a mensagem suja tinha de reprovar a rodada inteira');
  assert.ok(/SUPERFICIE 3 mensagens\s+1 commits\s+-> 1/.test(tudo.stdout), tudo.stdout);
  // O placar e a lista sao a leitura do relatorio: cada linha diz a SUA
  // superficie, e o achado do historico nao pode sair rotulado como conteudo.
  assert.ok(/SUPERFICIE 1 conteudo\s+1 arquivos\s+-> 0/.test(tudo.stdout), tudo.stdout);
  assert.ok(/SUPERFICIE 2 autoria\s+historico\s+-> 1/.test(tudo.stdout), tudo.stdout);
  assert.ok(/VAZOU - 2 trecho\(s\)/.test(tudo.stdout), tudo.stdout);
  assert.ok(/^ {2}S2 {2}autoria_do_historico /m.test(tudo.stdout), tudo.stdout);
  assert.ok(/^ {2}S3 {2}email /m.test(tudo.stdout), tudo.stdout);

  const so1 = sanitar(dir, ['--so-conteudo']);
  assert.strictEqual(so1.status, 0,
    'a suite roda em copia SEM historico: mensagem de commit nao pode reprova-la');
  assert.ok(/LIMPO no conteudo/.test(so1.stdout), so1.stdout);
});

/**
 * O instrumento antes do que ele mede. Se o autoteste do detector falha, nao ha
 * veredito nenhum a dar - e dar 'limpo' seria a pior saida possivel, porque e a
 * que ninguem confere.
 */
test('sanitar: detector que nao se prova NAO da veredito - saida 2', () => {
  const dir = repo();
  fs.writeFileSync(path.join(dir, sanit.ARQUIVO_LOCAL), JSON.stringify({
    termos: [{ chave: 'quebrada', nome: 'classe quebrada', padrao: 'NUNCA_CASA_ISTO',
               isca: 'uma isca que o padrao nao acha', controle: 'outra coisa' }]
  }), 'utf8');
  const r = sanitar(dir);
  assert.strictEqual(r.status, 2, 'detector sem prova nao pode devolver 0 nem 1');
  assert.ok(/O DETECTOR NAO SE PROVOU/.test(r.stderr), r.stderr);
  assert.ok(/controle positivo/.test(r.stderr), r.stderr);
});

// ── a superficie AUTORIA: nenhuma excecao carregando peso ────────────────

/**
 * Decisao 20 do plano: publica-se sob o usuario, nao sob o nome civil. A
 * consequencia mecanica e esta - com o nome trocado, NENHUMA excecao precisa
 * existir. Excecao que segura um achado de verdade e um buraco declarado, e um
 * buraco declarado que ninguem relê vira um buraco esquecido.
 */
test('sanitacao: nenhuma excecao esta carregando peso', () => {
  const carregando = [];
  LOCAIS.filter((c) => Array.isArray(c.excecaoEm) && c.excecaoEm.length > 0).forEach((c) => {
    const semExcecao = Object.assign({}, c, { excecaoEm: undefined });
    c.excecaoEm.forEach((rel) => {
      let conteudo;
      try { conteudo = fs.readFileSync(path.join(RAIZ, rel), 'utf8'); } catch (e) { return; }
      const achados = sanit.varrerTexto(conteudo, rel, [semExcecao]);
      if (achados.length > 0) carregando.push(c.chave + ' em ' + rel + ' (' + achados.length + ')');
    });
  });
  assert.deepStrictEqual(carregando, [],
    'ha excecao segurando achado de verdade - o arquivo publicado depende dela: ' +
    carregando.join(' | '));
});

/** Controle: o teste acima passa por vacuidade se o instrumento for cego. */
test('sanitacao: o teste acima SABE reconhecer excecao que carrega peso', () => {
  const classe = { chave: 'sintetica', nome: 'sintetica', padrao: /MARCA-INTERNA/g,
                   excecaoEm: ['a/b.txt'] };
  assert.strictEqual(sanit.varrerTexto('x MARCA-INTERNA y', 'a/b.txt', [classe]).length, 0,
    'a excecao tinha de calar o achado');
  const sem = Object.assign({}, classe, { excecaoEm: undefined });
  assert.strictEqual(sanit.varrerTexto('x MARCA-INTERNA y', 'a/b.txt', [sem]).length, 1,
    'sem a excecao tinha de acusar - senao o teste acima nao mede nada');
});

/**
 * O export e auditado ANTES do primeiro commit - e so ali a auditoria ainda
 * serve para alguma coisa, porque depois do push o historico e publico. Um
 * detector que devolvesse 'nao sei' nesse estado empurraria a conferencia para
 * depois do ato irreversivel.
 */
test('sanitar: repositorio SEM commit nenhum e medivel - 0 nao e o mesmo que nao sei', () => {
  const dir = comum.temporaria('sworn sem commit-');
  spawnSync('git', ['init', '-q'], { cwd: dir, encoding: 'utf8', shell: false });
  fs.writeFileSync(path.join(dir, 'a.txt'), 'nada aqui\n', 'utf8');
  spawnSync('git', ['add', '-A'], { cwd: dir, encoding: 'utf8', shell: false });

  assert.strictEqual(sanit.semCommits(dir), true);
  assert.strictEqual(sanit.semCommits(repo()), false,
    'com commit tinha de ser false: um git log que falhasse passaria por historico vazio');
  assert.deepStrictEqual(sanit.autoresDoHistorico(dir), []);
  assert.deepStrictEqual(sanit.mensagensDoHistorico(dir), []);

  const r = sanitar(dir);
  assert.strictEqual(r.status, 0, 'sem historico nao ha o que vazar: ' + r.stdout + r.stderr);
  assert.ok(/SUPERFICIE 3 mensagens\s+0 commits/.test(r.stdout), r.stdout);
});

/** Controle: pasta que NAO e repositorio continua sendo 'nao sei', nao 'limpo'. */
test('sanitar: pasta que nao e repositorio segue sendo NAO SEI, nao vazio', () => {
  const dir = comum.temporaria('sworn nao repo-');
  assert.strictEqual(sanit.semCommits(dir), false,
    'sem isto, qualquer pasta do disco passaria por repositorio limpo');
  assert.strictEqual(sanit.autoresDoHistorico(dir), null);
});

/**
 * R3f (pedido do dono, 2026-11-12: "isso nao pode acontecer mais de ir com meu nome"): a 0.24.0 saiu com o nome do
 * dono no autor porque a superficie 2 so lia o historico, e o export e auditado ANTES do primeiro commit. A
 * identidade que vai assinar o proximo commit (`git var GIT_AUTHOR_IDENT` e `GIT_COMMITTER_IDENT`: a variavel de
 * ambiente, a config local ou a global) passa pelas mesmas classes, inclusive o vocabulario local.
 */
test('sanitar: a identidade que vai assinar o proximo commit passa pela superficie 2 (R3f)', () => {
  const dir = repo();
  const g = (args) => {
    const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8', shell: false });
    assert.strictEqual(r.status, 0, 'git ' + args.join(' ') + ': ' + r.stderr);
  };
  const rodar = (env) => comum.nodeSync(process.execPath, [SCRIPT, '--raiz', dir],
    { encoding: 'utf8', timeout: 60000, env: Object.assign({}, process.env, env) });
  const daIdentidade = (r) => /SUPERFICIE 2 autoria\s+\S+\s+-> [1-9]/.test(r.stdout) &&
    r.stdout.indexOf('(identidade do proximo commit)') !== -1;
  const LIMPO = { GIT_AUTHOR_NAME: 'outro', GIT_AUTHOR_EMAIL: 'o' + '@exemplo.com' };
  const LIMPO_C = { GIT_COMMITTER_NAME: 'outro', GIT_COMMITTER_EMAIL: 'o' + '@exemplo.com' };
  fs.writeFileSync(path.join(dir, '.gitignore'), sanit.ARQUIVO_LOCAL + '\n', 'utf8');
  fs.writeFileSync(path.join(dir, sanit.ARQUIVO_LOCAL), JSON.stringify({
    termos: [{ chave: 'dono', nome: 'nome do dono', padrao: 'Fulano Sicrano',
               isca: 'x Fulano Sicrano y', controle: 'outra coisa' }]
  }), 'utf8');
  // o nome do vocabulario com o e-mail noreply: o historico esta limpo, a identidade do proximo commit nao
  g(['config', 'user.name', 'Fulano Sicrano']);
  g(['config', 'user.email', '1234+fulano' + '@users.noreply.github.com']);
  const r = rodar({});
  assert.strictEqual(r.status, 1, r.stdout);
  assert.ok(daIdentidade(r), r.stdout);
  // o trecho vazado nao e impresso, nem na saida nem no erro
  for (const vazado of ['Fulano Sicrano', '1234+fulano']) {
    assert.strictEqual((r.stdout + r.stderr).indexOf(vazado), -1, vazado);
  }
  // o e-mail pessoal tambem, mesmo com o nome limpo, e pela identidade (nao por outra superficie)
  g(['config', 'user.name', 'fulano']);
  g(['config', 'user.email', 'fulano' + '@gmail.com']);
  const email = rodar({});
  assert.strictEqual(email.status, 1, email.stdout);
  assert.ok(daIdentidade(email), email.stdout);
  assert.strictEqual((email.stdout + email.stderr).indexOf('fulano' + '@gmail'), -1);
  const ident = sanit.identidadeDoProximoCommit(dir);
  assert.ok(ident.length >= 1 && ident.every((l) => /^fulano <fulano@gmail\.com>$/.test(l)), JSON.stringify(ident));
  // a variavel de ambiente vence a config, como no commit de verdade: o autor e o committer, cada um por si
  const soAutor = rodar(LIMPO);
  assert.ok(daIdentidade(soAutor) && soAutor.status === 1, 'o committer da config segue sujo: ' + soAutor.stdout);
  const soCommitter = rodar(LIMPO_C);
  assert.ok(daIdentidade(soCommitter) && soCommitter.status === 1, 'o autor da config segue sujo: ' + soCommitter.stdout);
  assert.strictEqual(rodar(Object.assign({}, LIMPO, LIMPO_C)).status, 0, 'os dois pelo ambiente: a config suja nao assina');
  // o git que nao responde no formato e NAO SEI (saida 2), nunca limpo
  const torto = rodar({ GIT_AUTHOR_DATE: 'data que nao existe' });
  assert.strictEqual(torto.status, 2, torto.stdout + torto.stderr);
  // a recusa por identidade desconhecida (`user.useConfigOnly` sem nada configurado) nao assina nada: o commit tambem
  // nao sai, e a sanitacao segue (nem achado, nem NAO SEI). Aqui faltam o nome e o e-mail; nao ha caso "so sem o nome":
  // com o e-mail posto, o git desta maquina tirou o nome da conta do sistema mesmo com `useConfigOnly` e nao recusou.
  // As GIT_AUTHOR_* e GIT_COMMITTER_* do ambiente ja sairam (identidadeDeEnsaio), entao nada da identidade por fora.
  const vazio = path.join(dir, 'gitconfig-vazio');
  fs.writeFileSync(vazio, '', 'utf8');
  const semNada = { GIT_CONFIG_GLOBAL: vazio, GIT_CONFIG_NOSYSTEM: '1' };
  g(['config', 'user.useConfigOnly', 'true']);
  g(['config', '--unset', 'user.name']);
  g(['config', '--unset', 'user.email']);
  const recusa = rodar(semNada);
  assert.strictEqual(recusa.status, 0, 'sem e-mail nem nome: ' + recusa.stdout + recusa.stderr);
  g(['config', '--unset', 'user.useConfigOnly']);
  g(['config', 'user.name', 'fulano']);
  // controle: o apelido publico com o noreply passa limpo
  g(['config', 'user.email', '1234+fulano' + '@users.noreply.github.com']);
  const limpo = rodar({});
  assert.strictEqual(limpo.status, 0, limpo.stdout);
  assert.deepStrictEqual(sanit.identidadeDoProximoCommit(dir), ['fulano <1234+fulano' + '@users.noreply.github.com>']);
});


// == D419/D420: defeitos do detector, achados IN-01 a IN-05 ====================
// Cada isca abaixo e montada por concatenacao: o detector varre este arquivo.

const CAMINHO_PESSOAL = 'C:' + '\\Users\\' + 'fulano\\x';
const MAC = '/Us' + 'ers/';

function lerVocabulario(dir, objeto, comBom) {
  const json = typeof objeto === 'string' ? objeto : JSON.stringify(objeto);
  fs.writeFileSync(path.join(dir, sanit.ARQUIVO_LOCAL), (comBom ? '﻿' : '') + json, 'utf8');
}

const TERMO_SINTETICO = {
  chave: 'sintetica', nome: 'sintetica', padrao: 'MARCA-INTERNA',
  isca: 'x MARCA-INTERNA y', controle: 'outra coisa'
};

// ── IN-01: nome com acento nao pode fazer o arquivo sumir da superficie ──

test('IN-01: arquivo com acento no nome entra na superficie e e lido', () => {
  const dir = repo();
  const nome = 'instala' + 'ção.md';
  fs.writeFileSync(path.join(dir, nome), 'veja ' + CAMINHO_PESSOAL + '\n', 'utf8');
  spawnSync('git', ['add', '-A'], { cwd: dir, encoding: 'utf8', shell: false });

  const s = sanit.superficiePublicavel(dir);
  assert.ok(s !== null && s.indexOf(nome) !== -1,
    'sem `-z` o git devolve o nome entre aspas com escape octal e o arquivo some: ' + JSON.stringify(s));
  const achados = sanit.varrerArquivos(dir, s, sanit.CLASSES_GENERICAS);
  assert.strictEqual(achados.length, 1);
  assert.strictEqual(achados[0].arquivo, nome);

  const r = sanitar(dir);
  assert.strictEqual(r.status, 1, 'o unico arquivo sujo tem acento no nome e o comando disse: ' + r.stdout);
  assert.ok(r.stdout.indexOf(nome) !== -1, r.stdout);
});

// ── IN-01: arquivo da superficie que nao abre nao some calado ────────────

test('IN-01: varrerArquivos DIZ o arquivo que nao conseguiu abrir', () => {
  const dir = repo();
  const ilegiveis = [];
  // caminho com NUL: o Node recusa a abertura em qualquer sistema, sem ENOENT
  const achados = sanit.varrerArquivos(dir, ['a.txt', 'quebrado\0.txt'], sanit.CLASSES_GENERICAS, ilegiveis);
  assert.strictEqual(achados.length, 0);
  assert.strictEqual(ilegiveis.length, 1, 'o arquivo que nao abriu tinha de ser declarado');
  assert.ok(ilegiveis[0].arquivo.indexOf('quebrado') !== -1);
  // arquivo apagado do disco mas ainda no indice nao e "ilegivel": nao ha o que publicar
  const apagado = [];
  sanit.varrerArquivos(dir, ['nao-existe.txt'], sanit.CLASSES_GENERICAS, apagado);
  assert.strictEqual(apagado.length, 0);
});

test('IN-01: sanitar com arquivo que nao abre devolve 2, nunca LIMPO', (t) => {
  const dir = repo();
  const alvo = path.join(dir, 'fechado.txt');
  fs.writeFileSync(alvo, 'nada aqui\n', 'utf8');
  spawnSync('git', ['add', '-A'], { cwd: dir, encoding: 'utf8', shell: false });
  if (process.platform === 'win32') {
    spawnSync('icacls', [alvo, '/deny', '*S-1-1-0:(R)'], { encoding: 'utf8' });
  } else {
    fs.chmodSync(alvo, 0);
  }
  try {
    let abre = true;
    try { fs.readFileSync(alvo); } catch (e) { abre = false; }
    if (abre) { t.skip('este ambiente nao consegue tornar um arquivo ilegivel'); return; }
    const r = sanitar(dir);
    assert.strictEqual(r.status, 2, 'arquivo que nao abriu e "nao deu para medir": ' + r.stdout + r.stderr);
    assert.ok(/NAO DEU PARA MEDIR/.test(r.stdout + r.stderr), r.stdout + r.stderr);
    assert.ok((r.stdout + r.stderr).indexOf('fechado.txt') !== -1, 'tinha de nomear o arquivo');
    assert.ok(!/LIMPO/.test(r.stdout), r.stdout);
  } finally {
    if (process.platform === 'win32') {
      spawnSync('icacls', [alvo, '/remove:d', '*S-1-1-0'], { encoding: 'utf8' });
    } else {
      try { fs.chmodSync(alvo, 0o644); } catch (e) { /* sem permissao para desfazer */ }
    }
  }
});

// ── IN-02: UTF-16 (o que o PowerShell 5.1 grava com `>`) tambem e lido ───

test('IN-02: arquivo UTF-16 com BOM e acusado como o UTF-8', () => {
  const dir = comum.temporaria('sworn utf16-');
  const corpo = 'veja ' + CAMINHO_PESSOAL + '\r\n';
  const le = Buffer.concat([Buffer.from([0xFF, 0xFE]), Buffer.from(corpo, 'utf16le')]);
  const be = Buffer.concat([Buffer.from([0xFE, 0xFF]), Buffer.from(corpo, 'utf16le').swap16()]);
  const u8 = Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF]), Buffer.from(MAC + 'fulano/x\n', 'utf8')]);
  fs.writeFileSync(path.join(dir, 'le.txt'), le);
  fs.writeFileSync(path.join(dir, 'be.txt'), be);
  fs.writeFileSync(path.join(dir, 'u8.txt'), u8);
  const achados = sanit.varrerArquivos(dir, ['le.txt', 'be.txt', 'u8.txt'], sanit.CLASSES_GENERICAS);
  assert.deepStrictEqual(achados.map((a) => a.arquivo).sort(), ['be.txt', 'le.txt', 'u8.txt']);
  assert.ok(achados.every((a) => a.linha === 1), JSON.stringify(achados));
});

// ── IN-03: flag sem `g` num termo local travava o processo ───────────────

test('IN-03: termo local com flags "i" (sem g) nao pendura a varredura', () => {
  const dir = comum.temporaria('sworn flags-');
  lerVocabulario(dir, { termos: [Object.assign({}, TERMO_SINTETICO, { flags: 'i' })] });
  const codigo = 'const s = require(' + JSON.stringify(path.join(RAIZ, 'scripts', 'lib', 'sanitacao.js')) + ');' +
    'const c = s.classes(' + JSON.stringify(dir) + ');' +
    'process.stdout.write(String(s.varrerTexto("x marca-interna y", "a.txt", c)' +
    '.filter((a) => a.classe === "sintetica").length));';
  const r = comum.nodeSync(process.execPath, ['-e', codigo], { encoding: 'utf8', timeout: 10000 });
  assert.ifError(r.error);
  assert.strictEqual(r.stdout, '1', 'o termo sem g tinha de achar UMA vez e terminar');
});

// ── IN-04: vocabulario privado nao some calado ───────────────────────────

test('IN-04: vocabulario local gravado com BOM e lido', () => {
  const dir = comum.temporaria('sworn bom-');
  lerVocabulario(dir, { termos: [TERMO_SINTETICO] }, true);
  assert.strictEqual(sanit.termosLocais(dir).length, 1, 'o BOM do PowerShell zerava o vocabulario');
  assert.strictEqual(sanit.lerVocabularioLocal(dir).estado, 'ok');
});

test('IN-04: ausente, presente e valido, presente e invalido sao tres estados', () => {
  const dir = comum.temporaria('sworn vocab-');
  assert.strictEqual(sanit.lerVocabularioLocal(dir).estado, 'ausente');
  lerVocabulario(dir, { termos: [TERMO_SINTETICO] });
  assert.strictEqual(sanit.lerVocabularioLocal(dir).estado, 'ok');
  lerVocabulario(dir, '{ isto nao e json');
  assert.strictEqual(sanit.lerVocabularioLocal(dir).estado, 'invalido');
  lerVocabulario(dir, { termos: 'nao e lista' });
  assert.strictEqual(sanit.lerVocabularioLocal(dir).estado, 'invalido');
});

test('IN-04: sanitar com vocabulario local quebrado devolve 2, nunca LIMPO', () => {
  const dir = repo();
  lerVocabulario(dir, '{ isto nao e json');
  const r = sanitar(dir);
  assert.strictEqual(r.status, 2, 'JSON quebrado calava o vocabulario e o veredito saia LIMPO: ' + r.stdout);
  assert.ok(r.stderr.indexOf(sanit.ARQUIVO_LOCAL) !== -1, r.stderr);
  assert.ok(!/LIMPO/.test(r.stdout), r.stdout);
});

test('IN-04: termo descartado por regex invalida e dito, com a chave, e a saida e 2', () => {
  const dir = repo();
  lerVocabulario(dir, { termos: [TERMO_SINTETICO,
    { chave: 'regex_quebrada', nome: 'x', padrao: '(', isca: 'a', controle: 'b' }] });
  const v = sanit.lerVocabularioLocal(dir);
  assert.strictEqual(v.termos.length, 1, 'o termo bom segue valendo');
  assert.strictEqual(v.descartados.length, 1);
  assert.strictEqual(v.descartados[0].chave, 'regex_quebrada');
  const r = sanitar(dir);
  assert.strictEqual(r.status, 2, r.stdout + r.stderr);
  assert.ok(r.stderr.indexOf('regex_quebrada') !== -1, r.stderr);
});

// ── IN-05: /Users/<nome> do macOS no meio de uma linha ───────────────────

test('IN-05: pasta pessoal do macOS e acusada em qualquer contexto, nao so apos espaco', () => {
  const deve = [
    'veja `' + MAC + 'joao/proj` no mac',
    'PATH=' + MAC + 'joao/bin',
    '[' + MAC + 'joao/x]',
    'a,' + MAC + 'joao/x',
    '<code>' + MAC + 'joao/x</code>',
    'cd ' + MAC + 'joao/proj',
    MAC + 'joao/no-comeco'
  ];
  deve.forEach((linha) => {
    const n = sanit.varrerTexto(linha, 'a.md', sanit.CLASSES_GENERICAS)
      .filter((a) => a.classe === 'caminho_de_maquina').length;
    assert.strictEqual(n, 1, 'nao acusou: ' + linha);
  });
});

test('IN-05: rota /Users/ no meio de outro caminho segue sendo permitida', () => {
  ['rota src/api' + MAC + 'listar', 'GET https://exemplo.com/api' + MAC + 'listar'].forEach((linha) => {
    assert.strictEqual(sanit.varrerTexto(linha, 'a.md', sanit.CLASSES_GENERICAS).length, 0,
      'falso positivo: ' + linha);
  });
});

// s62/D430: a letra de unidade nao pode vir colada em outra letra - o `p:` de `http:` nao e disco.
test('D430: URL com users nao e pasta pessoal; caminho do Windows em qualquer caixa segue acusado', () => {
  const U = 'sers';
  ['http://u' + U + '/42', 'veja https://u' + U + '/42 no doc'].forEach((linha) => {
    assert.strictEqual(sanit.varrerTexto(linha, 'a.md', sanit.CLASSES_GENERICAS).length, 0,
      'falso positivo: ' + linha);
  });
  ['C:' + '\\u' + U + '\\fulano', 'em c:' + '/U' + U + '/fulano', 'file:///C:' + '/U' + U + '/fulano',
    '"D:' + '\\U' + U + '\\x"'].forEach((linha) => {
    assert.ok(sanit.varrerTexto(linha, 'a.md', sanit.CLASSES_GENERICAS).length > 0, 'devia acusar: ' + linha);
  });
});

// == D419: sub-bloco S3 do sworn-review-aaa, achados L1-11/12/14/16/17 ======

// ── L1-11: e-mail sem ancora era quadratico em linha longa sem '@' ───────

test('L1-11: linha longa sem arroba nao leva segundos (e-mail sem ancora era O(n^2))', () => {
  const linhas = ['a.'.repeat(50000), 'a'.repeat(100000), 'a@'.repeat(30000)];
  linhas.forEach((linha) => {
    const t0 = process.cpuUsage();
    const achados = sanit.varrerTexto(linha, 'a.txt', sanit.CLASSES_GENERICAS);
    const ms = comum.cpuDesde(t0);
    assert.ok(ms < 1000, 'varrerTexto levou ' + ms + ' ms numa linha de ' + linha.length + ' caracteres');
    assert.strictEqual(achados.length, 0);
  });
});

test('L1-11: a ancora nao muda o que casa - e-mail no meio, colado e apos falha segue acusado', () => {
  const dominio = '@empresa.com.br';
  const deve = [
    'fala com ana.souza' + dominio + ' ok',
    '<ana' + dominio + '>',
    'a@b ana' + dominio,
    'x@y' + '@zz.com'
  ];
  deve.forEach((linha) => {
    const n = sanit.varrerTexto(linha, 'a.md', sanit.CLASSES_GENERICAS)
      .filter((a) => a.classe === 'email').length;
    assert.strictEqual(n, 1, 'nao acusou: ' + linha);
  });
});

// ── L1-12: saida grande do git nao pode virar "git mudo" ─────────────────

test('L1-12: indice grande (saida do git > 1 MiB) nao vira null', () => {
  const dir = comum.temporaria('sworn grande-');
  const git = (args, entrada) => spawnSync('git', args, { cwd: dir, encoding: 'utf8', shell: false, input: entrada });
  git(['init', '-q']);
  const blob = git(['hash-object', '-w', '--stdin'], '').stdout.trim();
  const linhas = [];
  for (let i = 0; i < 12000; i++) {
    linhas.push('100644 ' + blob + ' 0\tpasta-de-nome-comprido-para-encher-a-saida/' + 'x'.repeat(100) + '-' + i);
  }
  const r = git(['update-index', '--add', '--index-info'], linhas.join('\n') + '\n');
  assert.strictEqual(r.status, 0, r.stderr);
  const s = sanit.superficiePublicavel(dir);
  assert.ok(s !== null, 'a saida do ls-files passou do maxBuffer padrao e a auditoria virou "nao sei"');
  assert.strictEqual(s.length, 12000);
});

// ── L1-14: caminho de maquina nao depende da caixa ───────────────────────

test('L1-14: pasta pessoal do Windows e acusada em qualquer caixa', () => {
  const deve = [
    'c:' + '\\users\\' + 'fulano\\x',
    'C:' + '\\USERS\\' + 'fulano',
    'd:' + '/uSeRs/' + 'fulano/x'
  ];
  deve.forEach((linha) => {
    const n = sanit.varrerTexto(linha, 'a.md', sanit.CLASSES_GENERICAS)
      .filter((a) => a.classe === 'caminho_de_maquina').length;
    assert.strictEqual(n, 1, 'nao acusou: ' + linha);
  });
});

test('L1-14: a caixa solta nao cria falso positivo - rota /users/ e /home de documentacao seguem de fora', () => {
  ['GET /us' + 'ers/42', 'rota /api/us' + 'ers/listar', 'o prefixo /Ho' + 'me/ nao e pasta'].forEach((linha) => {
    const n = sanit.varrerTexto(linha, 'a.md', sanit.CLASSES_GENERICAS)
      .filter((a) => a.classe === 'caminho_de_maquina').length;
    assert.strictEqual(n, 0, 'falso positivo: ' + linha);
  });
});

// ── L1-16: excecaoEm e padrao vazio do vocabulario local ─────────────────

test('L1-16: excecaoEm que nao e lista e rejeitado com mensagem, nao lanca em varrerTexto', () => {
  const dir = comum.temporaria('sworn exc-');
  lerVocabulario(dir, { termos: [Object.assign({}, TERMO_SINTETICO, { excecaoEm: 'docs/nota.md' })] });
  const v = sanit.lerVocabularioLocal(dir);
  assert.strictEqual(v.termos.length, 0);
  assert.strictEqual(v.descartados.length, 1);
  assert.ok(/excecaoEm/.test(v.descartados[0].porQue), v.descartados[0].porQue);
  assert.doesNotThrow(() => sanit.varrerTexto('x MARCA-INTERNA y', 'a.txt', sanit.classes(dir)));
});

test('L1-16: excecaoEm com item que nao e texto tambem e rejeitado; lista valida segue valendo', () => {
  const dir = comum.temporaria('sworn exc2-');
  lerVocabulario(dir, { termos: [
    Object.assign({}, TERMO_SINTETICO, { chave: 'ruim', excecaoEm: ['ok.md', 7] }),
    Object.assign({}, TERMO_SINTETICO, { chave: 'boa', excecaoEm: ['ok.md'] })
  ] });
  const v = sanit.lerVocabularioLocal(dir);
  assert.deepStrictEqual(v.descartados.map((d) => d.chave), ['ruim']);
  assert.deepStrictEqual(v.termos.map((t) => t.chave), ['boa']);
});

test('L1-16: padrao que casa vazio e rejeitado, nao acusa toda linha', () => {
  const dir = comum.temporaria('sworn vazio-');
  lerVocabulario(dir, { termos: [Object.assign({}, TERMO_SINTETICO, { chave: 'casa_vazio', padrao: 'x*' })] });
  const v = sanit.lerVocabularioLocal(dir);
  assert.strictEqual(v.termos.length, 0, 'o padrao x* entrou e casa em toda linha');
  assert.deepStrictEqual(v.descartados.map((d) => d.chave), ['casa_vazio']);
  assert.ok(/vazio/.test(v.descartados[0].porQue), v.descartados[0].porQue);
});

test('L1-16: sanitar com excecaoEm invalido devolve 2, nunca LIMPO nem excecao nao tratada', () => {
  const dir = repo();
  lerVocabulario(dir, { termos: [Object.assign({}, TERMO_SINTETICO, { excecaoEm: 'docs/nota.md' })] });
  const r = sanitar(dir);
  assert.strictEqual(r.status, 2, r.stdout + r.stderr);
  assert.ok(r.stderr.indexOf('excecaoEm') !== -1, r.stderr);
});

// ── L1-17: arquivo com NUL que nao decodifica nao passa limpo ────────────

// D429/2: o dono decidiu que binario (NUL) PULA com aviso "nao conferido" em vez de
// travar o sanitizador com saida 2. O que antes ia a `ilegiveis` (L1-17) agora vai
// a `naoConferidos`; `ilegiveis` fica so para o que nao abriu.
test('L1-17/D429-2: UTF-16 sem BOM e UTF-32 (NUL) vao a naoConferidos com motivo, nao a ilegiveis', () => {
  const dir = comum.temporaria('sworn nul-');
  const corpo = 'veja ' + CAMINHO_PESSOAL + '\r\n';
  fs.writeFileSync(path.join(dir, 'semBom.txt'), Buffer.from(corpo, 'utf16le'));
  const u32 = Buffer.alloc(corpo.length * 4);
  for (let i = 0; i < corpo.length; i++) u32.writeUInt32LE(corpo.charCodeAt(i), i * 4);
  fs.writeFileSync(path.join(dir, 'u32.txt'), Buffer.concat([Buffer.from([0xFF, 0xFE, 0, 0]), u32]));
  fs.writeFileSync(path.join(dir, 'limpo.txt'), 'nada aqui\n', 'utf8');
  const ilegiveis = [];
  const naoConferidos = [];
  const achados = sanit.varrerArquivos(dir, ['semBom.txt', 'u32.txt', 'limpo.txt'], sanit.CLASSES_GENERICAS, ilegiveis, naoConferidos);
  assert.strictEqual(achados.length, 0);
  assert.strictEqual(ilegiveis.length, 0, 'binario nao e mais ilegivel: ' + JSON.stringify(ilegiveis));
  assert.deepStrictEqual(naoConferidos.map((i) => i.arquivo).sort(), ['semBom.txt', 'u32.txt']);
  assert.ok(naoConferidos.every((i) => /binario/.test(i.porQue) && /UTF-16 sem marca de inicio/.test(i.porQue) &&
    /salve de novo em UTF-8/.test(i.porQue)), JSON.stringify(naoConferidos));
});

test('L1-17: UTF-16 com BOM (o que o PowerShell grava) segue lido e nao e declarado ilegivel', () => {
  const dir = comum.temporaria('sworn nul2-');
  fs.writeFileSync(path.join(dir, 'le.txt'),
    Buffer.concat([Buffer.from([0xFF, 0xFE]), Buffer.from('veja ' + CAMINHO_PESSOAL + '\r\n', 'utf16le')]));
  const ilegiveis = [];
  const achados = sanit.varrerArquivos(dir, ['le.txt'], sanit.CLASSES_GENERICAS, ilegiveis);
  assert.strictEqual(achados.length, 1);
  assert.strictEqual(ilegiveis.length, 0);
});

test('L1-17/D429-2: sanitar com UTF-16 sem BOM da LIMPO com o aviso "nao conferido", saida 0', () => {
  const dir = repo();
  fs.writeFileSync(path.join(dir, 'ps.txt'), Buffer.from('veja ' + CAMINHO_PESSOAL + '\r\n', 'utf16le'));
  spawnSync('git', ['add', '-A'], { cwd: dir, encoding: 'utf8', shell: false });
  const r = sanitar(dir);
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.ok(/nao conferido/.test(r.stdout), 'o aviso tinha de sair no relatorio: ' + r.stdout);
  assert.ok(/salve de novo em UTF-8/.test(r.stdout), 'o que fazer tambem chega ao relatorio: ' + r.stdout);
  assert.ok(r.stdout.indexOf('ps.txt') !== -1, 'tinha de nomear o arquivo');
  assert.ok(!/NAO LI/.test(r.stdout + r.stderr), 'binario nao e mais "NAO LI": ' + r.stdout);
});

// ── D429/2: binario pula com aviso ───────────────────────────────────────

test('D429/2: binario com NUL nao esta em ilegiveis, esta em naoConferidos com o motivo', () => {
  const dir = comum.temporaria('sworn bin-');
  fs.writeFileSync(path.join(dir, 'img.bin'), Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x00, 0x00, 0x1A, 0x0A]));
  const ilegiveis = [];
  const naoConferidos = [];
  sanit.varrerArquivos(dir, ['img.bin'], sanit.CLASSES_GENERICAS, ilegiveis, naoConferidos);
  assert.deepStrictEqual(ilegiveis, []);
  assert.strictEqual(naoConferidos.length, 1);
  assert.strictEqual(naoConferidos[0].arquivo, 'img.bin');
  assert.ok(/binario/.test(naoConferidos[0].porQue), naoConferidos[0].porQue);
});

test('D429/2: erro de leitura continua em ilegiveis, nao em naoConferidos', () => {
  const dir = comum.temporaria('sworn bin2-');
  const ilegiveis = [];
  const naoConferidos = [];
  sanit.varrerArquivos(dir, ['quebrado\0.txt'], sanit.CLASSES_GENERICAS, ilegiveis, naoConferidos);
  assert.strictEqual(ilegiveis.length, 1);
  assert.strictEqual(naoConferidos.length, 0);
});

test('D429/2: auditar devolve naoConferidos e o binario sozinho nao tira o limpo', () => {
  const dir = repo();
  fs.writeFileSync(path.join(dir, 'img.bin'), Buffer.from([0x00, 0x01, 0x02, 0x00]));
  spawnSync('git', ['add', '-A'], { cwd: dir, encoding: 'utf8', shell: false });
  const r = sanit.auditar(dir);
  assert.deepStrictEqual(r.naoConferidos.map((i) => i.arquivo), ['img.bin']);
  assert.strictEqual(r.ilegiveis.length, 0);
  assert.strictEqual(r.limpo, true);
});

test('D429/2: vazamento em outro arquivo ainda da 1 mesmo com binario ao lado', () => {
  const dir = repo();
  fs.writeFileSync(path.join(dir, 'img.bin'), Buffer.from([0x00, 0x01, 0x02, 0x00]));
  fs.writeFileSync(path.join(dir, 'vaza.txt'), 'veja ' + CAMINHO_PESSOAL + '\n', 'utf8');
  spawnSync('git', ['add', '-A'], { cwd: dir, encoding: 'utf8', shell: false });
  const r = sanitar(dir);
  assert.strictEqual(r.status, 1, r.stdout + r.stderr);
  assert.ok(/nao conferido/.test(r.stdout), r.stdout);
});

// ── T-1a (lote1 #13): auditar() direto, sem o autoteste na frente ────────

test('T-1a #13: auditar() direto nao diz LIMPO com vocabulario local quebrado', () => {
  const quebrado = repo();
  lerVocabulario(quebrado, '{ isto nao e json');
  const r = sanit.auditar(quebrado);
  assert.strictEqual(r.vocabulario.estado, 'invalido');
  assert.strictEqual(r.limpo, false, 'o vocabulario privado nao foi procurado e o veredito saiu LIMPO');

  const descartado = repo();
  lerVocabulario(descartado, { termos: [{ chave: 'regex_quebrada', nome: 'x', padrao: '(' }] });
  const d = sanit.auditar(descartado);
  assert.deepStrictEqual(d.vocabulario.descartados.map((x) => x.chave), ['regex_quebrada']);
  assert.strictEqual(d.limpo, false, 'termo descartado nao e procurado: o veredito nao pode ser LIMPO');

  // o arquivo pedido que nao existe nao e a falta legitima: o nome errado nao pode sair LIMPO
  const semEle = repo();
  const errado = path.join(semEle, 'nome-errado.json');
  assert.strictEqual(sanit.auditar(semEle, errado).limpo, false, 'o vocabulario pedido nao existe e o veredito saiu LIMPO');
  assert.ok(sanit.autoteste(semEle, errado).falhas.some((f) => f.classe === 'vocabulario_local' && /nao existe/.test(f.porQue)));
  assert.match(sanit.problemaDoVocabulario(semEle, errado).problema, /nao existe/);

  // controle: vocabulario valido (e ausente) segue limpo. O .gitignore tira o arquivo local da
  // superficie, como no repositorio real (senao o vocabulario se acusaria inteiro).
  const bom = repo();
  fs.writeFileSync(path.join(bom, '.gitignore'), sanit.ARQUIVO_LOCAL + '\n', 'utf8');
  lerVocabulario(bom, { termos: [TERMO_SINTETICO] });
  assert.strictEqual(sanit.auditar(bom).limpo, true);
  assert.strictEqual(sanit.auditar(repo()).limpo, true);
});

// ── T-1a (lote1 #15): termo local sem `chave` ────────────────────────────

test('T-1a #15: termo local valido sem chave acusa com a classe "(termo N)", nao "undefined"', () => {
  const dir = repo();
  lerVocabulario(dir, { termos: [Object.assign({}, TERMO_SINTETICO, { chave: undefined, nome: undefined })] });
  const lista = sanit.classes(dir);
  assert.strictEqual(lista[lista.length - 1].chave, '(termo 1)');
  const achados = sanit.varrerTexto('x MARCA-INTERNA y', 'a.txt', lista);
  assert.strictEqual(achados.length, 1);
  assert.strictEqual(achados[0].classe, '(termo 1)');
  assert.strictEqual(achados[0].nome, '(termo 1)');
  assert.ok(sanit.autoteste(dir).ok, 'o termo sem chave tem de se provar com isca e controle como os demais');
});

// ── A4-02 (revisao completa, L4): o NOME do autor e publico como o e-mail ──

test('A4-02: varrerAutores varre o nome do autor pelas classes, nao so o e-mail', () => {
  const caminho = 'C:' + '\\Users\\' + 'fulano';
  const achados = sanit.varrerAutores([caminho + ' <1+f' + '@users.noreply.github.com>']);
  assert.deepStrictEqual(achados.map((a) => [a.superficie, a.classe, a.linha]), [[2, 'caminho_de_maquina', 1]]);
  // controle: nome comum com o noreply segue limpo
  assert.strictEqual(sanit.varrerAutores(['Fulano de Tal <1+f' + '@users.noreply.github.com>']).length, 0);
  // o vocabulario local entra pela lista de classes, como na superficie 3
  const dir = repo();
  lerVocabulario(dir, { termos: [TERMO_SINTETICO] });
  const comLocal = sanit.varrerAutores(['MARCA-INTERNA Silva <1+f' + '@users.noreply.github.com>'], sanit.classes(dir));
  assert.deepStrictEqual(comLocal.map((a) => [a.superficie, a.classe]), [[2, 'sintetica']]);
});

test('A4-02: sanitar acusa o nome do autor do vocabulario local, com e-mail noreply', () => {
  const dir = repo();
  fs.writeFileSync(path.join(dir, '.gitignore'), sanit.ARQUIVO_LOCAL + '\n', 'utf8');
  lerVocabulario(dir, { termos: [TERMO_SINTETICO] });
  spawnSync('git', ['add', '-A'], { cwd: dir, encoding: 'utf8', shell: false });
  spawnSync('git', ['-c', 'user.name=MARCA-INTERNA da Silva', '-c', 'user.email=1+x' + '@users.noreply.github.com',
    'commit', '-qm', 'segundo'], { cwd: dir, encoding: 'utf8', shell: false });
  const r = sanitar(dir);
  assert.strictEqual(r.status, 1, r.stdout + r.stderr);
  assert.ok(/SUPERFICIE 2 autoria\s+historico\s+-> [1-9]/.test(r.stdout), r.stdout);
  assert.ok(/S2\s+sintetica\s+\(historico do git\):/.test(r.stdout), r.stdout);
});

// ── A4-03 (revisao completa, L4): `docs/` fora e regra do export do sworn, nao de todo projeto ──

test('A4-03: sanitar num projeto qualquer varre docs/ e nao diz que deixou docs/ de fora', () => {
  const dir = repo();
  fs.mkdirSync(path.join(dir, 'docs'));
  fs.writeFileSync(path.join(dir, 'docs', 'guia.md'), 'veja C:' + '\\Users\\' + 'jose\\proj\n', 'utf8');
  const r = sanitar(dir);
  assert.strictEqual(r.status, 1, r.stdout + r.stderr);
  assert.ok(/S1\s+caminho_de_maquina\s+docs\/guia\.md:1/.test(r.stdout), r.stdout);
  assert.ok(r.stdout.indexOf('Fora da superficie: docs/') === -1, r.stdout);
  // o export do sworn segue sem docs/ (D132 §1.3): a superficie publicavel e a do exportar.js
  assert.strictEqual(sanit.superficiePublicavel(dir).indexOf('docs/guia.md'), -1);
  assert.ok(sanit.auditar(dir).achados.some((a) => a.arquivo === 'docs/guia.md'));
});

// A4-san-1 (pedido 12, borda): `--raiz` sem valor (ultima da linha, vazia ou seguida de --so-conteudo) caia calada em
// '.' e o comando media a pasta de onde foi chamado. Agora e erro de uso, saida 2, sem veredito (molde: plataforma.js).
test('A4-san-1: --raiz sem valor e erro de uso, nunca a pasta atual calada', () => {
  const dir = repo();
  [['--raiz'], ['--raiz', ''], ['--raiz', '--so-conteudo']].forEach((args) => {
    const r = comum.nodeSync(process.execPath, [SCRIPT].concat(args), { cwd: dir, encoding: 'utf8', timeout: 60000 });
    assert.strictEqual(r.status, 2, args.join(' ') + ': ' + r.stdout + r.stderr);
    assert.ok(/--raiz pede um valor/.test(r.stderr) && /uso: sanitar\.js/.test(r.stderr), args.join(' ') + ': ' + r.stderr);
    assert.strictEqual(r.stdout.indexOf('Sanitacao de'), -1, 'erro de uso nao mede: ' + r.stdout);
  });
});

// ── H1w (0.78.0): os achados antigos do detector (triagem-antigos do H1) ──

const GENERICAS = sanit.CLASSES_GENERICAS;

test('A4-20: vocabulario local gravado em UTF-16 com marca de inicio (o > do PowerShell 5.1, e o big-endian) e lido', () => {
  const dir = repo();
  try {
    const json = JSON.stringify({ termos: [TERMO_SINTETICO] });
    const le = Buffer.from(json, 'utf16le');
    const be = Buffer.from(le).swap16();
    [Buffer.concat([Buffer.from([0xFF, 0xFE]), le]), Buffer.concat([Buffer.from([0xFE, 0xFF]), be])].forEach((bytes, i) => {
      fs.writeFileSync(path.join(dir, sanit.ARQUIVO_LOCAL), bytes);
      const v = sanit.lerVocabularioLocal(dir);
      assert.strictEqual(v.estado, 'ok', (i ? 'big-endian: ' : 'little-endian: ') + v.motivo);
      assert.strictEqual(v.termos.length, 1);
    });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('A4-20: JSON quebrado e padrao que nao compila dizem a causa, nao so que estao errados', () => {
  const dir = repo();
  try {
    lerVocabulario(dir, '{"termos": [');
    assert.ok(/^o arquivo nao e JSON valido \(SyntaxError: /.test(sanit.lerVocabularioLocal(dir).motivo), sanit.lerVocabularioLocal(dir).motivo);
    lerVocabulario(dir, { termos: [{ chave: 'q', padrao: '(abc', isca: 'a', controle: 'b' }] });
    const d = sanit.lerVocabularioLocal(dir).descartados;
    assert.ok(/^o "padrao" nao e uma expressao regular valida \(SyntaxError: /.test(d[0].porQue), JSON.stringify(d));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('A4-20: a causa do erro do vocabulario nao copia o termo do dono (o V8 poe o padrao e o trecho na mensagem)', () => {
  const dir = repo();
  const marca = 'Zq' + 'xwv';
  try {
    lerVocabulario(dir, '{\n"termos": [\n{"chave": "p", "padrao": ' + marca + '}]}');
    const m = sanit.lerVocabularioLocal(dir).motivo;
    assert.strictEqual(m, 'o arquivo nao e JSON valido (SyntaxError: o JSON quebra perto da linha 3; corrija essa linha)', m);
    assert.strictEqual(m.indexOf(marca), -1, m);
    assert.strictEqual(m.indexOf("'Z'"), -1, 'nem a letra do token inesperado: ' + m);
    // o Node 18 escreve a letra sem aspas e a posicao: troca o JSON.parse so durante a leitura
    const parse = JSON.parse;
    JSON.parse = () => { throw new SyntaxError('Unexpected token Z in JSON at position 30'); };
    let antigo;
    try { antigo = sanit.lerVocabularioLocal(dir).motivo; } finally { JSON.parse = parse; }
    assert.strictEqual(antigo, 'o arquivo nao e JSON valido (SyntaxError: o JSON quebra perto da linha 3; corrija essa linha)', antigo);
    // o fim antes da hora nao tem linha: diz o que pode ser
    lerVocabulario(dir, '{"termos": [');
    assert.strictEqual(sanit.lerVocabularioLocal(dir).motivo,
      'o arquivo nao e JSON valido (SyntaxError: o JSON termina antes da hora ou tem um caractere fora do lugar)');
    lerVocabulario(dir, { termos: [{ chave: 'q', padrao: marca + '(abc: d', isca: 'a', controle: 'b' }] });
    const d = sanit.lerVocabularioLocal(dir).descartados;
    assert.ok(/\(SyntaxError: Unterminated group\)$/.test(d[0].porQue), JSON.stringify(d));
    assert.strictEqual(d[0].porQue.indexOf(marca), -1, JSON.stringify(d));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('A4-22: termo local e texto passam pela mesma forma Unicode (acento junto ou separado da letra)', () => {
  const dir = repo();
  try {
    // os dois se escrevem igual na tela; o codigo do caractere deixa a diferenca visivel e a protege de um editor que
    // normalize o arquivo
    const junto = 'Jos' + String.fromCharCode(0xE9); // e com acento, uma letra so (NFC)
    const separado = 'Jose' + String.fromCharCode(0x301); // e + acento solto (NFD)
    assert.notStrictEqual(junto, separado);
    lerVocabulario(dir, { termos: [{ chave: 'pessoa', padrao: junto, isca: 'x ' + junto, controle: 'Josefa' }] });
    const termos = sanit.termosLocais(dir);
    assert.strictEqual(sanit.varrerTexto('por ' + separado + ' ontem', 'a.md', termos).length, 1, 'texto com o acento separado');
    lerVocabulario(dir, { termos: [{ chave: 'pessoa', padrao: separado, isca: 'x ' + separado, controle: 'Josefa' }] });
    const outro = sanit.termosLocais(dir);
    assert.strictEqual(sanit.varrerTexto('por ' + junto + ' ontem', 'a.md', outro).length, 1, 'padrao com o acento separado');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('A4-23: /home/ colado a nome de pasta (rota) nao e pasta pessoal; solto, entre aspas, em /var ou /usr e', () => {
  const casa = '/ho' + 'me/fulano';
  const acusa = (t) => sanit.varrerTexto(t, 'a.md', GENERICAS).filter((a) => a.classe === 'caminho_de_maquina').length;
  assert.strictEqual(acusa('GET /api' + casa + '/fotos'), 0);
  assert.strictEqual(acusa('GET /v1.2' + casa), 0);
  assert.strictEqual(acusa('cd ' + casa + '/proj'), 1);
  assert.strictEqual(acusa('"' + casa + '"'), 1);
  assert.strictEqual(acusa(casa), 1);
  assert.strictEqual(acusa('cd /var' + casa), 1, 'pasta pessoal do Fedora Silverblue');
  assert.strictEqual(acusa('cd /usr' + casa), 1, 'pasta pessoal do FreeBSD');
});

test('A4-27: os outros tokens (GitHub, Google, npm, JWT, Bearer) acusam; os quase-acertos e o valor de exemplo nao', () => {
  const acusa = (t) => sanit.varrerTexto(t, 'a.md', GENERICAS).filter((a) => a.classe === 'segredo').length;
  const base = 'a1B2c3D4e5';
  ['gh' + 'o_', 'gh' + 's_', 'gh' + 'u_', 'gh' + 'p_'].forEach((p) => assert.strictEqual(acusa('t=' + p + base + base), 1, p));
  assert.strictEqual(acusa('key=AI' + 'za' + base + base + base + 'f6G7h'), 1, 'chave do Google');
  assert.strictEqual(acusa('//registry/:_authToken=np' + 'm_' + base + base + base + 'f6G7h8'), 1, 'token do npm');
  assert.strictEqual(acusa('ey' + 'JhbGciOiJIUzI1NiJ9.' + 'ey' + 'JzdWIiOiIxMjM0In0.' + 'abcdefghijKLMNOP'), 1, 'JWT');
  assert.strictEqual(acusa('Authorization: Bea' + 'rer ' + 'abcDEF123456ghiJKL789'), 1, 'Bearer');
  assert.strictEqual(acusa('Authorization: Bea' + 'rer ' + 'ABCDEF123456GHIJKL789.x'), 1, 'Bearer em maiusculas com outro caractere e valor');
  assert.strictEqual(acusa('Authorization: Bea' + 'rer ' + '9F86D081884C7D65' + '9A2FEAE0C55AD015'), 1, 'token real em hexadecimal maiusculo');
  assert.strictEqual(acusa('Authorization: Bea' + 'rer ' + 'ABC_DEFghijklmnop123456'), 1, 'maiusculas com _ seguidas de minusculas sao token');
  // quase-acertos: palavra comum, prefixo sem valor, JWT de uma parte so, o valor de exemplo da documentacao
  ['Bearer token', 'npm_config_cache=x', 'ghost_town', 'o header Bearer <token>', 'ey' + 'JhbGciOiJIUzI1NiJ9 sozinho',
    'AIza curta', 'Authorization: Bea' + 'rer SEU_TOKEN_DE_ACESSO_AQUI_123',
    'Envie Authorization: Bea' + 'rer SEU_TOKEN_DE_ACESSO_AQUI_123. Depois', 'Bea' + 'rer SEU_TOKEN_DE_ACESSO_AQUI_123/x'].forEach((t) => assert.strictEqual(acusa(t), 0, t));
  // o autoteste prova cada forma, nao so a do sk-
  const segredo = GENERICAS.filter((c) => c.chave === 'segredo')[0];
  assert.ok(segredo.iscasExtras.length >= 5 && segredo.controlesExtras.length >= 1);
});

test('A4-25: commit em outro ramo tambem passa pelas superficies 2 e 3', () => {
  const dir = repo();
  try {
    const g = (args) => spawnSync('git', args, { cwd: dir, encoding: 'utf8', shell: false });
    g(['checkout', '-q', '-b', 'outro']);
    spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=beltrano' + '@empresa.com.br', 'commit', '-q', '--allow-empty',
      '-m', 'pedido de fulano' + '@empresa.com.br'], { cwd: dir, encoding: 'utf8', shell: false });
    g(['checkout', '-q', '-']);
    const msgs = sanit.mensagensDoHistorico(dir);
    assert.strictEqual(msgs.length, 2, 'o commit do ramo outro ficou de fora: ' + JSON.stringify(msgs));
    assert.ok(sanit.autoresDoHistorico(dir).some((a) => a.indexOf('beltrano' + '@') !== -1), 'o autor do ramo outro ficou de fora');
    const r = sanit.auditar(dir);
    assert.ok(r.achados.some((a) => a.superficie === 3 && a.classe === 'email'), JSON.stringify(r.achados));
    assert.ok(r.achados.some((a) => a.superficie === 2 && a.classe === 'autoria_do_historico'), JSON.stringify(r.achados));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('A4-26: nome de arquivo e nome de ramo ou tag tambem sao varridos, na linha 0', () => {
  const dir = repo();
  try {
    const g = (args) => spawnSync('git', args, { cwd: dir, encoding: 'utf8', shell: false });
    const nome = 'relatorio-fulano' + '@empresa.com.br.md';
    const ramo = 'pedido-de-fulano' + '@empresa.com.br';
    fs.writeFileSync(path.join(dir, nome), 'nada aqui\n', 'utf8');
    assert.strictEqual(g(['branch', ramo]).status, 0);
    assert.strictEqual(g(['tag', 'v1-' + 'sk-' + 'ant-api03-' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4']).status, 0);
    const r = sanit.auditar(dir);
    const noNome = r.achados.filter((a) => a.superficie === 1 && a.arquivo === nome);
    assert.strictEqual(noNome.length, 1, JSON.stringify(r.achados));
    assert.strictEqual(noNome[0].linha, 0);
    assert.ok(/no nome do arquivo/.test(noNome[0].nome));
    const refs = r.achados.filter((a) => a.superficie === 3 && /^\(nome de ramo ou tag /.test(a.arquivo));
    assert.deepStrictEqual(refs.map((a) => a.classe).sort(), ['email', 'segredo'], JSON.stringify(refs));
    assert.ok(refs.every((a) => a.linha === 0), JSON.stringify(refs));
    assert.ok(refs.some((a) => a.arquivo === '(nome de ramo ou tag ' + ramo + ')'), 'o nome curto do ramo, sem refs/heads/');
    assert.strictEqual(r.limpo, false);
    // o ramo do repo(), o ramo e a tag criados acima
    assert.strictEqual(sanit.refsDoRepositorio(dir).length, 3, JSON.stringify(sanit.refsDoRepositorio(dir)));
    assert.strictEqual(sanit.refsDoRepositorio(path.join(dir, 'nao-existe')), null, 'git que nao responde e NAO SEI');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('A4-30: o vocabulario privado dentro da superficie publica e achado, nunca tirado calado', () => {
  const dir = repo();
  try {
    lerVocabulario(dir, { termos: [TERMO_SINTETICO] });
    const r = sanit.auditar(dir);
    assert.ok(sanit.superficiePublicavel(dir, []).indexOf(sanit.ARQUIVO_LOCAL) !== -1, 'o vocabulario sem .gitignore entra na superficie');
    const a = r.achados.filter((x) => x.classe === 'vocabulario_local_publico');
    assert.strictEqual(a.length, 1, JSON.stringify(r.achados));
    assert.strictEqual(a[0].arquivo, sanit.ARQUIVO_LOCAL);
    assert.strictEqual(r.limpo, false);
    fs.writeFileSync(path.join(dir, '.gitignore'), sanit.ARQUIVO_LOCAL + '\n', 'utf8');
    assert.strictEqual(sanit.auditar(dir).achados.filter((x) => x.classe === 'vocabulario_local_publico').length, 0);
    // a copia num subpacote, com o .gitignore que so ignora a da raiz, vaza igual
    fs.mkdirSync(path.join(dir, 'pacote'));
    fs.copyFileSync(path.join(dir, sanit.ARQUIVO_LOCAL), path.join(dir, 'pacote', sanit.ARQUIVO_LOCAL));
    fs.writeFileSync(path.join(dir, '.gitignore'), '/' + sanit.ARQUIVO_LOCAL + '\n', 'utf8');
    const sub = sanit.auditar(dir).achados.filter((x) => x.classe === 'vocabulario_local_publico');
    assert.deepStrictEqual(sub.map((x) => x.arquivo), ['pacote/' + sanit.ARQUIVO_LOCAL], JSON.stringify(sub));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('L4-s106-5: superficiePublicavel com fora null vale lista vazia, nao quebra', () => {
  const dir = repo();
  try {
    fs.mkdirSync(path.join(dir, 'docs'));
    fs.writeFileSync(path.join(dir, 'docs', 'g.md'), 'x\n', 'utf8');
    assert.ok(sanit.superficiePublicavel(dir, null).indexOf('docs/g.md') !== -1);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('L1-s101-4: so nome com forma de UUID conta como sessao, em qualquer caixa', () => {
  const home = comum.temporaria('sworn sessoes-uuid-');
  try {
    const id = '0d0d0d0d-' + '1111-4222-8333-666666666666';
    // outro UUID, em maiusculas: no NTFS um nome que so muda a caixa seria o mesmo arquivo do primeiro
    const outro = '0b0b0b0b-' + '1111-4222-8333-888888888888';
    const pasta = path.join(home, 'projects', 'proj');
    fs.mkdirSync(pasta, { recursive: true });
    ['notas.jsonl', 'agent-a1b2c3.jsonl', id + '.jsonl', outro.toUpperCase() + '.JSONL'].forEach((n) => fs.writeFileSync(path.join(pasta, n), '{}\n'));
    assert.deepStrictEqual([...sanit.sessoesLocais(path.join(home, 'projects')).ids].sort(), [outro, id]);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('L1-s102-1 e L4-s106-1: o cache dos IDs de sessao rele depois de uma falha e depois de um minuto', () => {
  const cfg = comum.temporaria('sworn cfg-cache-');
  const dir = repo();
  const relogio = Date.now;
  try {
    const projetos = path.join(cfg, 'projects');
    fs.writeFileSync(projetos, 'nao sou pasta');
    let agora = relogio();
    Date.now = () => agora;
    // o autoteste usa o cache como a varredura (o auditar sempre rele no comeco, testado abaixo)
    const leituras = () => sanit.autoteste(dir).falhas.filter((f) => f.tipo === 'leitura do disco').length;
    comConfig(cfg, () => {
      assert.strictEqual(sanit.auditar(dir).sessoes.naoLidas.length, 1);
      fs.unlinkSync(projetos);
      fs.mkdirSync(path.join(projetos, 'proj'), { recursive: true });
      assert.strictEqual(leituras(), 1, 'a falha vale uns segundos: nao rele a cada UUID');
      agora += 6 * 1000;
      assert.strictEqual(leituras(), 0, 'passados os segundos, a pasta que ja abre e relida');
      const id = '0c0c0c0c-' + '1111-4222-8333-777777777777';
      const acusa = () => sanit.varrerTexto('id ' + id, 'a.js', GENERICAS).filter((a) => a.classe === 'sessao_local').length;
      assert.strictEqual(acusa(), 0);
      fs.writeFileSync(path.join(projetos, 'proj', id + '.jsonl'), '{}\n');
      assert.strictEqual(acusa(), 0, 'dentro do minuto o cache vale (nao rele a pasta a cada UUID)');
      agora += 61 * 1000;
      assert.strictEqual(acusa(), 1, 'passado o minuto, a sessao nova tem de aparecer');
      agora -= 200 * 1000;
      fs.unlinkSync(path.join(projetos, 'proj', id + '.jsonl'));
      assert.strictEqual(acusa(), 0, 'relogio que volta (fuso, ajuste) tambem rele');
      // a sessao aberta entre duas auditorias do mesmo processo: o cache ainda vale para a varredura, mas a
      // auditoria seguinte parte de uma leitura fresca e a acusa
      fs.writeFileSync(path.join(projetos, 'proj', id + '.jsonl'), '{}\n');
      assert.strictEqual(acusa(), 0);
      const comId = repo('id ' + id + '\n');
      try {
        const r = sanit.auditar(comId);
        assert.strictEqual(r.limpo, false, 'a auditoria usou o cache velho');
        assert.ok(r.achados.some((a) => a.classe === 'sessao_local'), JSON.stringify(r.achados));
      } finally { fs.rmSync(comId, { recursive: true, force: true }); }
    });
  } finally {
    Date.now = relogio;
    fs.rmSync(cfg, { recursive: true, force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('L1-s102-1: a leitura que falha no meio da varredura tambem tira o limpo, nao so a primeira', () => {
  const gasto = require('../scripts/lib/gasto.js');
  const original = gasto.pastaDosProjetos;
  const relogio = Date.now;
  const cfg = comum.temporaria('sworn cfg-meio-');
  const id = '0a0a0a0a-' + '1111-4222-8333-999999999999';
  const dir = repo('id ' + id + '\n');
  try {
    fs.mkdirSync(path.join(cfg, 'projects'));
    const arquivo = path.join(cfg, 'nao-sou-pasta');
    fs.writeFileSync(arquivo, 'x');
    let agora = relogio() + 3600 * 1000;
    Date.now = () => { agora += 61 * 1000; return agora; };
    // a 1a leitura (no comeco do auditar) da certo; a do meio da varredura, com o cache vencido, falha: ou nem
    // descobre a pasta, ou a pasta nao abre
    [['nem descobre', () => { throw new Error('sumiu no meio'); }, /sumiu no meio/],
      ['nao abre', () => arquivo, /ENOTDIR|not a directory/i]].forEach(([caso, depois, motivo]) => {
      let chamadas = 0;
      gasto.pastaDosProjetos = () => { chamadas++; return chamadas > 1 ? depois() : path.join(cfg, 'projects'); };
      const r = sanit.auditar(dir);
      assert.ok(chamadas > 1, caso + ': o UUID do arquivo tinha de fazer a classe reler a pasta');
      assert.strictEqual(r.limpo, false, caso + ': a falha da releitura sumia, o limpo usava so a primeira leitura');
      assert.ok(r.sessoes.naoLidas.some((n) => motivo.test(n.porQue)), caso + ': ' + JSON.stringify(r.sessoes));
    });
  } finally {
    gasto.pastaDosProjetos = original;
    Date.now = relogio;
    fs.rmSync(cfg, { recursive: true, force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('L1-s102-3: pasta das transcricoes que nem se descobre vira naoLidas, nao excecao', () => {
  const gasto = require('../scripts/lib/gasto.js');
  const original = gasto.pastaDosProjetos;
  const dir = repo();
  try {
    gasto.pastaDosProjetos = () => { throw new Error('sem casa'); };
    const prova = sanit.autoteste(dir);
    assert.strictEqual(prova.ok, false);
    assert.ok(prova.falhas.some((f) => f.classe === 'sessao_local' && /sem casa/.test(f.porQue) && /^nao consegui ler /.test(f.porQue)),
      JSON.stringify(prova.falhas));
    const r = sanit.auditar(dir);
    assert.strictEqual(r.limpo, false);
    assert.strictEqual(r.sessoes.naoLidas.length, 1);
    const classe = GENERICAS.filter((c) => c.chave === 'sessao_local')[0];
    assert.strictEqual(sanit.varrerTexto('id ' + classe.isca, 'a.js', GENERICAS).filter((a) => a.classe === 'sessao_local').length, 1,
      'a isca segue no conjunto mesmo sem a pasta');
    gasto.pastaDosProjetos = original;
    assert.ok(sanit.autoteste(dir).falhas.every((f) => f.classe !== 'sessao_local'), 'sem a troca, a pasta volta a ser lida');
  } finally {
    gasto.pastaDosProjetos = original;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('L1-s102-2: CLAUDE_CONFIG_DIR sem a pasta projects vira aviso que nao trava o veredito', () => {
  const cfg = comum.temporaria('sworn cfg-sem-projects-');
  const dir = repo();
  try {
    comConfig(cfg, () => {
      const r = sanit.auditar(dir);
      assert.strictEqual(r.sessoes.avisos.length, 1, JSON.stringify(r.sessoes));
      assert.ok(r.sessoes.avisos[0].indexOf('CLAUDE_CONFIG_DIR') !== -1 && r.sessoes.avisos[0].indexOf('Corrija a variavel') !== -1,
        r.sessoes.avisos[0]);
      assert.strictEqual(r.limpo, true, 'o aviso nao tira o limpo');
      // o ambiente isolado do comum troca o CLAUDE_CONFIG_DIR: aqui ele vai explicito, para o caminho poder aparecer
      const env = Object.assign({}, process.env, { CLAUDE_CONFIG_DIR: cfg, CLAUDE_CODE_SESSION_ID: '' });
      const s = comum.scriptComoProcesso(SCRIPT, ['--raiz', dir], { env: env });
      assert.strictEqual(s.status, 0, s.stdout + s.stderr);
      assert.ok(/AVISO - CLAUDE_CONFIG_DIR aponta para .*Corrija a variavel/.test(s.stdout), s.stdout);
      assert.strictEqual(s.stdout.indexOf(cfg), -1, 'o aviso nao repete o caminho da variavel: ' + s.stdout);
    });
    fs.mkdirSync(path.join(cfg, 'projects'));
    comConfig(cfg, () => assert.deepStrictEqual(sanit.auditar(dir).sessoes.avisos, [], 'criada a pasta, o aviso some'));
  } finally {
    fs.rmSync(cfg, { recursive: true, force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('A4-27: o autoteste prova cada isca e cada controle extra, nao so os primeiros', () => {
  const segredo = GENERICAS.filter((c) => c.chave === 'segredo')[0];
  const dir = repo();
  try {
    assert.ok(sanit.autoteste(dir).ok);
    segredo.iscasExtras.push('nada que pareca segredo');
    try {
      const falha = sanit.autoteste(dir).falhas.filter((f) => f.classe === 'segredo' && f.tipo === 'controle positivo');
      const n = segredo.iscasExtras.length + 1;
      assert.strictEqual(falha.length, 1, JSON.stringify(falha));
      assert.ok(falha[0].porQue.indexOf('(a ' + n + 'a das ' + n + ' iscas da classe)') !== -1, 'diz qual isca falhou: ' + falha[0].porQue);
    } finally { segredo.iscasExtras.pop(); }
    segredo.controlesExtras.push(segredo.isca);
    try {
      assert.ok(sanit.autoteste(dir).falhas.some((f) => f.classe === 'segredo' && f.tipo === 'controle negativo'));
    } finally { segredo.controlesExtras.pop(); }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ── #126: o vocabulario achado sem copia manual ───────────────────────────

/** Um repositorio com o vocabulario ignorado no topo, o termo dele num arquivo da subpasta e um worktree ligado. */
function repoComVocabulario(vocabulario) {
  const dir = repo();
  const g = (args) => spawnSync('git', args, { cwd: dir, encoding: 'utf8', shell: false });
  fs.writeFileSync(path.join(dir, '.gitignore'), sanit.ARQUIVO_LOCAL + '\n', 'utf8');
  fs.mkdirSync(path.join(dir, 'sub'));
  fs.writeFileSync(path.join(dir, 'sub', 'b.txt'), 'x MARCA-INTERNA y\n', 'utf8');
  g(['add', '-A']);
  g(['commit', '-qm', 'sub']);
  lerVocabulario(dir, vocabulario || { termos: [TERMO_SINTETICO] });
  const wt = path.join(comum.temporaria('sworn wt-'), 'wt');
  g(['worktree', 'add', '-q', '--detach', wt]);
  assert.ok(fs.existsSync(path.join(wt, 'sub', 'b.txt')), 'a fixture precisa do worktree');
  return { dir: dir, sub: path.join(dir, 'sub'), wt: wt };
}

test('#126: acharVocabulario procura na pasta pedida, no topo e na copia principal, e separa o ausente do git mudo', () => {
  const r = repoComVocabulario();
  const real = (a) => fs.realpathSync.native(a);
  [[r.dir, 'na pasta pedida'], [r.sub, 'no topo do repositorio'], [r.wt, 'na copia principal do repositorio']].forEach(([raiz, onde]) => {
    const a = sanit.acharVocabulario(raiz);
    assert.strictEqual(a.onde, onde);
    assert.strictEqual(real(a.arquivo), real(path.join(r.dir, sanit.ARQUIVO_LOCAL)));
    assert.strictEqual(a.outro, null);
    assert.strictEqual(a.semGit, false);
  });
  assert.deepStrictEqual(sanit.acharVocabulario(repo()), { arquivo: null, onde: null, outro: null, semGit: false });
  assert.deepStrictEqual(sanit.acharVocabulario(comum.temporaria('sworn sem git-')), { arquivo: null, onde: null, outro: null, semGit: true });
});

test('#126: sanitar numa subpasta ou num worktree ligado usa o vocabulario do repositorio e diz de onde ele veio', () => {
  const r = repoComVocabulario();
  [[r.sub, 'no topo do repositorio'], [r.wt, 'na copia principal do repositorio']].forEach(([raiz, onde]) => {
    const s = sanitar(raiz);
    assert.strictEqual(s.status, 1, onde + ': ' + s.stdout + s.stderr);
    assert.match(s.stdout, /S1 {2}sintetica {2}(sub\/)?b\.txt:1/);
    assert.ok(s.stdout.includes('Vocabulario local: ' + onde + '.'), s.stdout);
    assert.ok(!s.stdout.includes('SEM ' + sanit.ARQUIVO_LOCAL), s.stdout);
    assert.ok(!s.stdout.includes('MARCA-INTERNA'), s.stdout);
  });
  const quebrado = repoComVocabulario('{ "termos": [ MARCA-INTERNA');
  [quebrado.sub, quebrado.wt].forEach((raiz) => {
    const s = sanitar(raiz);
    assert.strictEqual(s.status, 2, s.stdout + s.stderr);
    assert.ok(!(s.stdout + s.stderr).includes('MARCA-INTERNA'), s.stderr);
  });
});

test('#126: sanitar --vocabulario procura os termos do arquivo pedido; ausente, quebrado ou sem valor sai 2', () => {
  const r = repoComVocabulario();
  const alvo = repo('x MARCA-INTERNA y\n'); // como a pasta exportada: repositorio proprio, sem o vocabulario
  const com = (arquivo) => sanitar(alvo, ['--vocabulario', arquivo]);
  const s = com(path.join(r.dir, sanit.ARQUIVO_LOCAL));
  assert.strictEqual(s.status, 1, s.stdout + s.stderr);
  assert.match(s.stdout, /S1 {2}sintetica {2}a\.txt:1/);
  assert.match(s.stdout, / classes genericas \+ 1 do vocabulario local/);
  assert.ok(!s.stdout.includes('MARCA-INTERNA') && !s.stdout.includes(r.dir), 'nem o termo nem o caminho da maquina saem: ' + s.stdout);

  const nada = com(path.join(r.dir, 'nao-existe.json'));
  assert.strictEqual(nada.status, 2, nada.stdout + nada.stderr);
  assert.match(nada.stderr, /ERRO: o arquivo de --vocabulario nao existe/);

  const ruim = path.join(comum.temporaria('sworn vocab-'), 'ruim.json');
  for (const conteudo of ['', 'null', '{ MARCA-INTERNA']) {
    fs.writeFileSync(ruim, conteudo);
    const q = com(ruim);
    assert.strictEqual(q.status, 2, conteudo + ': ' + q.stdout);
    assert.ok(!(q.stdout + q.stderr).includes('MARCA-INTERNA'), q.stderr);
  }
  [['--vocabulario'], ['--vocabulario', '--so-conteudo']].forEach((args) => {
    const u = sanitar(alvo, args);
    assert.strictEqual(u.status, 2, args.join(' ') + ': ' + u.stdout);
    assert.match(u.stderr, /--vocabulario pede um valor/);
  });
});

test('#126: sanitar diz o vocabulario que existe perto e nao foi usado, e cala quando nao ha', () => {
  const r = repoComVocabulario();
  const alvo = repo();
  const rodar = (raiz, cwd) => comum.scriptComoProcesso(SCRIPT, ['--raiz', raiz], { cwd: cwd }).stdout;
  assert.match(rodar(alvo, r.sub), /AVISO - ha um \.sanitacao-local\.json perto da pasta atual \(no topo do repositorio\) e ele NAO foi usado\. Rode de novo com --vocabulario/);
  assert.doesNotMatch(rodar(alvo, repo()), /NAO foi usado/, 'sem vocabulario perto, sem aviso');
  assert.doesNotMatch(rodar(r.sub, r.dir), /NAO foi usado/, 'o que foi usado nao e avisado');
  lerVocabulario(r.wt, { termos: [] });
  assert.match(rodar(r.wt, r.dir), /AVISO - ha outro \.sanitacao-local\.json, diferente, na copia principal do repositorio, e ele NAO foi usado/);
});

test('#126: o vocabulario que existe e nao abre conta como achado, e nao da lugar ao de outra pasta', () => {
  const r = repoComVocabulario();
  fs.mkdirSync(path.join(r.sub, sanit.ARQUIVO_LOCAL)); // pasta com o nome do arquivo: existe, e a leitura falha
  assert.strictEqual(sanit.acharVocabulario(r.sub).onde, 'na pasta pedida');
  const s = sanitar(r.sub);
  assert.strictEqual(s.status, 2, s.stdout + s.stderr);
});

test('#126: quando o git nao diz onde fica o repositorio, nem o sanitar nem o exportar seguem sem o vocabulario', () => {
  const r = repoComVocabulario();
  const cp = require('node:child_process');
  const original = cp.spawnSync;
  const destino = path.join(comum.temporaria('sworn destino-'), 'novo');
  let s; let e;
  cp.spawnSync = function (cmd, args) {
    if (cmd === 'git' && args.includes('--show-toplevel')) return { status: 128, stdout: '', stderr: 'fatal' };
    return original.apply(this, arguments);
  };
  try {
    s = sanitar(r.sub);
    e = comum.scriptComoProcesso('scripts/exportar.js', ['--raiz', r.sub, '--destino', destino, '--gravar']);
  } finally { cp.spawnSync = original; }
  assert.strictEqual(s.status, 2, s.stdout + s.stderr);
  assert.match(s.stderr, /NAO DEU PARA MEDIR/);
  assert.strictEqual(e.status, 2, e.stdout + e.stderr);
  assert.match(e.stderr, /NAO DEU PARA MONTAR: o git nao disse onde fica o repositorio/);
  assert.strictEqual(fs.existsSync(destino), false);
});

test('A4-san-1: argumento desconhecido e erro de uso, nunca a pasta atual calada', () => {
  const dir = repo();
  [['--raiz=' + dir], [dir], ['--vocabulario=x.json'], ['--so-conteudo', 'sobra']].forEach((args) => {
    const r = comum.nodeSync(process.execPath, [SCRIPT].concat(args), { cwd: dir, encoding: 'utf8', timeout: 60000 });
    assert.strictEqual(r.status, 2, args.join(' ') + ': ' + r.stdout + r.stderr);
    assert.ok(/argumento nao reconhecido/.test(r.stderr) && /uso: sanitar\.js/.test(r.stderr), r.stderr);
    assert.strictEqual(r.stdout.indexOf('Sanitacao de'), -1, 'erro de uso nao mede: ' + r.stdout);
  });
});

// ── revisao: flags do termo local e o controle que acusa ──────────────────

test('termo local com a flag y acha no meio da linha; flags invalidas nao culpam o JSON; o controle acusado nao sai', () => {
  const dir = repo();
  lerVocabulario(dir, { termos: [
    { chave: 'com_y', padrao: 'sintetico', flags: 'iy', isca: 'sintetico', controle: 'outro' },
    { chave: 'flags_ruins', padrao: 'abc', flags: 'gx', isca: 'abc', controle: 'def' },
    { chave: 'controle_ruim', padrao: 'PRIVADO', isca: 'PRIVADO', controle: 'o PRIVADO vazou' }
  ] });
  const achados = sanit.varrerTexto('cliente SINTETICO', 'a.js', sanit.classes(dir));
  assert.strictEqual(achados.filter((a) => a.classe === 'com_y').length, 1);
  const falhas = sanit.autoteste(dir).falhas;
  const ruim = falhas.find((f) => f.classe === 'flags_ruins');
  assert.match(ruim.porQue, /"flags"/);
  assert.doesNotMatch(ruim.porQue, /JSON/);
  const controle = falhas.find((f) => f.classe === 'controle_ruim' && f.tipo === 'controle negativo');
  assert.ok(controle, JSON.stringify(falhas));
  assert.ok(!controle.porQue.includes('PRIVADO'), controle.porQue);
});
