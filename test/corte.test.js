'use strict';
// D1024 (etapa 3): o que a auditoria corta sozinha. So sai o que o script prova: regra repetida letra por letra, skill
// igual a outra e skill que so manda para arquivo apagado. O resto segue no relatorio.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const comum = require('./lib/comum.js');
// O estado das sessoes e so desta rodada: o id leva o pid, o Windows reusa o pid, e na Temp comum o estado de uma rodada
// velha (fica ate 7 dias) ja trazia as tentativas gastas. Foi o "0 !== 5" do teto do corte na suite inteira (2026-12-25).
process.env.SWORN_TMP = comum.pasta('corte-estado');
const automatico = require('../scripts/lib/automatico.js');
const ap = require('../scripts/lib/auditoria-periodica.js');
const corte = require('../scripts/lib/corte.js');

const REGRAS = '.claude/sworn/regras.md';
const LIMPO = { peso: { total: 1, teto: 200, estourou: false }, skills: [], sobreposicoes: [], contradicoes: [] };

function escrever(dir, rel, texto) {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), texto, 'utf8');
}
function ler(dir, rel) { return fs.readFileSync(path.join(dir, rel), 'utf8'); }
function ha(dir, rel) { return fs.existsSync(path.join(dir, rel)); }
function skill(nome, corpo) { return '---\nname: ' + nome + '\ndescription: d\n---\n' + corpo + '\n'; }
function doProjeto(nome) { return '.claude/skills/' + nome + '/SKILL.md'; }
function guardada(nome) { return '.claude/sworn/arquivo/skills/' + nome + '/SKILL.md'; }

let conta = 0;
function sessao() { return 'corte-' + process.pid + '-' + (++conta); }

function comPasta(f) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sworn-corte-'));
  try { return f(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

function git(dir, args) {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false'].concat(args),
    { cwd: dir, encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr || String(r.error));
}

/** Um repositorio em que `velho` foi apagado (ou renomeado para `novo`) num commit. */
function comApagado(dir, velho, novo) {
  comum.repo(dir);
  escrever(dir, velho, 'um\ndois\ntres\nquatro\ncinco\n');
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-qm', 'a']);
  if (novo) { fs.mkdirSync(path.dirname(path.join(dir, novo)), { recursive: true }); git(dir, ['mv', velho, novo]); }
  else git(dir, ['rm', '-q', velho]);
  git(dir, ['commit', '-qm', 'b']);
}

test('D1024: a regra repetida letra por letra sai, a primeira fica, e o desfazer devolve o arquivo', () => {
  comPasta((dir) => {
    const antes = '# regras\r\n- ao a -> b\r\n- ao c -> d\r\n- ao a -> b\r\n\r\ntexto\r\n';
    escrever(dir, REGRAS, antes);
    const linhas = corte.cortar(dir, {}, sessao());
    assert.strictEqual(ler(dir, REGRAS), '# regras\r\n- ao a -> b\r\n- ao c -> d\r\n\r\ntexto\r\n');
    assert.strictEqual(linhas.length, 1);
    assert.match(linhas[0], /^sworn \(automatico\): tirei 1 regra repetida de \.claude\/sworn\/regras\.md .*Desfazer: .*Desligar: "auditar": false/);
    assert.strictEqual(automatico.desfazer(dir, 1).ok, true);
    assert.strictEqual(ler(dir, REGRAS), antes);
    assert.deepStrictEqual(corte.cortar(dir, {}, sessao()), [], 'o que a pessoa desfez voltou a sair');
  });
});

test('D1024: regra parecida, repetida em outra secao, com texto preso a ela ou dentro de bloco de codigo fica', () => {
  const casos = {
    parecida: '- ao a -> b\n- ao a -> b.\n',
    secao: '## tela\n- ao a -> b\n## servidor\n- ao a -> b\n',
    presa: '- ao a -> b\n- ao a -> b\n  menos no fim do mes\n',
    presaDepoisDeVazia: '- ao a -> b\n- ao a -> b\n\n  menos no fim do mes\n',
    continuacao: '- ao a -> b\n- ao a -> b\nmenos no fim do mes\n',
    presaNaPrimeira: '- ao a -> b\n  so na tela\n- ao a -> b\n',
    rotulo: 'Na tela:\n- ao a -> b\n\nNo servidor:\n- ao a -> b\n',
    rotuloEmComentario: '- ao a -> b\n<!-- no servidor -->\n- ao a -> b\n',
    cercaMaior: '- ao a -> b\n````\n```\n- ao c -> d\n- ao c -> d\n\n````\n',
    cercaDeOutroTipo: '~~~\n```\n- ao c -> d\n- ao c -> d\n\n~~~\n',
    cercaComTexto: '```\n``` js\n- ao c -> d\n- ao c -> d\n\n```\n',
    recuada: '- um\n  - ao a -> b\n- dois\n  - ao a -> b\n',
    bloco: '```\n- ao a -> b\n- ao a -> b\n\n```\n',
    comentario: '<!--\n- ao a -> b\n- ao a -> b\n\n-->\n',
    naoRegra: '- a\n- a\n'
  };
  for (const nome of Object.keys(casos)) {
    comPasta((dir) => {
      escrever(dir, REGRAS, casos[nome]);
      assert.deepStrictEqual(corte.cortar(dir, {}, sessao()), [], nome);
      assert.strictEqual(ler(dir, REGRAS), casos[nome], nome);
    });
  }
});

test('D1024: skill identica a outra vai para o arquivo do sworn; fica a que tem o nome da pasta', () => {
  comPasta((dir) => {
    escrever(dir, doProjeto('revisar'), skill('revisar', 'corpo'));
    escrever(dir, doProjeto('copia'), skill('revisar', 'corpo').replace(/\n/g, '\r\n'));
    const linhas = corte.cortar(dir, {}, sessao());
    assert.strictEqual(linhas.length, 1);
    assert.match(linhas[0], /movi a skill copia para \.claude\/sworn\/arquivo\/skills\/copia\/SKILL\.md: ela e igual a skill revisar/);
    assert.ok(ha(dir, doProjeto('revisar')) && !ha(dir, '.claude/skills/copia'), 'a pasta vazia ficou, ou saiu a errada');
    assert.strictEqual(ler(dir, guardada('copia')), skill('revisar', 'corpo').replace(/\n/g, '\r\n'));
    assert.strictEqual(automatico.desfazer(dir, 1).ok, true);
    assert.strictEqual(ler(dir, doProjeto('copia')), skill('revisar', 'corpo').replace(/\n/g, '\r\n'));
    assert.ok(!ha(dir, guardada('copia')));
  });
});

test('D1024: a regra que a pessoa devolveu nao sai de novo quando aparece outra repetida', () => {
  comPasta((dir) => {
    escrever(dir, REGRAS, '- ao a -> b\n- ao a -> b\n');
    assert.strictEqual(corte.cortar(dir, {}, sessao()).length, 1);
    assert.strictEqual(automatico.desfazer(dir, 1).ok, true);
    escrever(dir, REGRAS, '- ao a -> b\n- ao a -> b\n- ao c -> d\n- ao c -> d\n');
    assert.match(corte.cortar(dir, {}, sessao())[0], /tirei 1 regra repetida/);
    assert.strictEqual(ler(dir, REGRAS), '- ao a -> b\n- ao a -> b\n- ao c -> d\n');
  });
});

test('D1024: a skill que nao e UTF-8 se move byte a byte, e so e copia se os bytes batem', () => {
  comPasta((dir) => {
    const bytes = Buffer.from(skill('r', 'a\u00e7\u00e3o'), 'latin1');
    const outros = Buffer.from(skill('r', 'a\u00e9\u00ea' + 'o'), 'latin1');
    for (const [nome, b] of [['r', bytes], ['copia', bytes], ['parecida', outros]]) {
      escrever(dir, doProjeto(nome), '');
      fs.writeFileSync(path.join(dir, doProjeto(nome)), b);
    }
    assert.strictEqual(corte.cortar(dir, {}, sessao()).length, 1);
    assert.ok(fs.readFileSync(path.join(dir, guardada('copia'))).equals(bytes));
    assert.ok(ha(dir, doProjeto('parecida')));
  });
});

test('D1024: pasta de skills que nao se le vira erro dito, e nao "nenhuma skill"', () => {
  comPasta((dir) => {
    escrever(dir, '.claude/skills', 'um arquivo no lugar da pasta');
    assert.throws(() => corte.cortar(dir, {}, sessao()), /ENOTDIR|ENOENT.*skills|not a directory/);
  });
});

test('D1024: skill igual fica quando nao da para saber qual e a original, ou quando a pasta tem mais arquivos', () => {
  comPasta((dir) => {
    escrever(dir, doProjeto('a'), skill('x', 'corpo'));
    escrever(dir, doProjeto('b'), skill('x', 'corpo'));
    escrever(dir, doProjeto('c'), skill('c', 'outro'));
    escrever(dir, doProjeto('d'), skill('c', 'outro'));
    escrever(dir, '.claude/skills/d/z.js', '1');
    escrever(dir, doProjeto('e'), skill('e', 'mais'));
    escrever(dir, '.claude/skills/e/z.js', '1');
    escrever(dir, doProjeto('f'), skill('e', 'mais'));
    escrever(dir, doProjeto('g'), skill('g', 'um'));
    escrever(dir, doProjeto('h'), skill('g', 'dois'));
    assert.deepStrictEqual(corte.cortar(dir, {}, sessao()), []);
  });
});

test('D1024: skill que so manda para arquivo apagado no git sai, com o nome dele na linha', () => {
  comPasta((dir) => {
    comApagado(dir, 'ferramentas/publica.js');
    escrever(dir, doProjeto('publicar'), skill('publicar', 'Rode `node ferramentas/publica.js`:\n\n```\nnode ./ferramentas/publica.js --ja\n```'));
    const linhas = corte.cortar(dir, {}, sessao());
    assert.strictEqual(linhas.length, 1);
    assert.match(linhas[0], /movi a skill publicar para .*: ela so manda para arquivo que foi apagado \(ferramentas\/publica\.js\)/);
    assert.ok(!ha(dir, doProjeto('publicar')) && ha(dir, guardada('publicar')));
  });
});

test('D1024: a skill fica quando o arquivo existe, foi renomeado, nunca existiu, ou quando ela manda outra coisa', () => {
  const casos = {
    existe: [null, 'Rode `node ferramentas/publica.js` e `node vivo/a.js`'],
    renomeado: ['ferramentas/outro.js', 'Rode `node ferramentas/publica.js`'],
    nunca: [null, 'Rode `node ferramentas/publica.js` e `node nunca/houve.js`'],
    outraOrdem: [null, 'Rode `node ferramentas/publica.js` e `npm test`'],
    voltou: [null, 'Rode `node ferramentas/publica.js`', 'ferramentas/publica.js'],
    blocoSo: [null, 'Rode `node ferramentas/publica.js`:\n```\nnpm test\n```'],
    blocoComOutra: [null, 'Rode:\n```\nnode ferramentas/publica.js\nnpm test\n```'],
    soProsa: [null, 'O ferramentas/publica.js saiu; publique pelo painel.'],
    prosaViva: [null, 'Rode `node ferramentas/publica.js`\n\nDepois avise o time e confira a tela.'],
    prosaNaMesmaLinha: [null, 'Rode `node ferramentas/publica.js`, avise o time e confira a tela.'],
    encadeado: [null, 'Rode `cat ferramentas/publica.js && ls`'],
    semExtensao: [null, 'Rode `bin/deploy ferramentas/publica.js`'],
    comAcento: [null, 'Rode `node ferramentas/publica.js a\u00e7\u00e3o/v\u00e1.js`', 'a\u00e7\u00e3o/v\u00e1.js'],
    daRaiz: [null, 'Rode `node ferramentas/publica.js package.json`', 'package.json'],
    foraDoProjeto: [null, 'Rode `node ~/ferramentas/publica.js`'],
    ignorado: [null, 'Rode `node ferramentas/publica.js`', '.gitignore']
  };
  for (const nome of Object.keys(casos)) {
    comPasta((dir) => {
      comApagado(dir, 'ferramentas/publica.js', casos[nome][0]);
      escrever(dir, 'vivo/a.js', '1');
      if (casos[nome][2]) escrever(dir, casos[nome][2], 'ferramentas/\n');
      escrever(dir, doProjeto('publicar'), skill('publicar', casos[nome][1]));
      assert.deepStrictEqual(corte.cortar(dir, {}, sessao()), [], nome);
      assert.ok(ha(dir, doProjeto('publicar')), nome);
    });
  }
});

test('D1024: arquivo apagado com acento ou na raiz tambem prova que a skill morreu', () => {
  for (const rel of ['a\u00e7\u00e3o/v\u00e1.js', 'publica.js']) {
    comPasta((dir) => {
      comApagado(dir, rel);
      escrever(dir, doProjeto('publicar'), skill('publicar', '## Passo\n\nRode `node ' + rel + '`.'));
      assert.strictEqual(corte.cortar(dir, {}, sessao()).length, 1, rel);
    });
  }
});

test('D1024: citar o arquivo apagado sem mandar rodar nada nao prova que a skill morreu', () => {
  comPasta((dir) => {
    comApagado(dir, 'publica.js');
    escrever(dir, doProjeto('publicar'), skill('publicar', 'publica.js'));
    assert.deepStrictEqual(corte.cortar(dir, {}, sessao()), []);
  });
});

test('D1024: fora do git, arquivo que falta nao prova que a skill morreu', () => {
  comPasta((dir) => {
    escrever(dir, doProjeto('publicar'), skill('publicar', 'Rode `node ferramentas/publica.js`'));
    assert.deepStrictEqual(corte.cortar(dir, {}, sessao()), []);
  });
});

test('D1024: o corte nao toca intocavel, fonte canonica nem peca desligada', () => {
  const casos = [
    { intocaveis: ['.claude/skills/**', REGRAS] }, { fontesCanonicas: ['.claude/skills/copia/SKILL.md', REGRAS] },
    { automatico: false }, { automatico: { auditar: false } }, null
  ];
  for (const projeto of casos) {
    comPasta((dir) => {
      escrever(dir, REGRAS, '- ao a -> b\n- ao a -> b\n');
      escrever(dir, doProjeto('r'), skill('r', 'corpo'));
      escrever(dir, doProjeto('copia'), skill('r', 'corpo'));
      assert.deepStrictEqual(corte.cortar(dir, projeto, sessao()), [], JSON.stringify(projeto));
      assert.ok(ha(dir, doProjeto('copia')) && ler(dir, REGRAS) === '- ao a -> b\n- ao a -> b\n', JSON.stringify(projeto));
    });
  }
});

test('D1024: o corte nao escreve por cima do que ja esta no arquivo, e para no teto da sessao', () => {
  comPasta((dir) => {
    escrever(dir, doProjeto('r'), skill('r', 'corpo'));
    escrever(dir, doProjeto('copia'), skill('r', 'corpo'));
    escrever(dir, guardada('copia'), 'o de antes');
    assert.match(corte.cortar(dir, {}, sessao())[0], /arquivo\/skills\/copia-2\/SKILL\.md/);
    assert.strictEqual(ler(dir, guardada('copia')), 'o de antes');
    for (let i = 0; i < corte.TETO + 2; i++) escrever(dir, doProjeto('n' + i), skill('r', 'corpo'));
    const id = sessao();
    assert.strictEqual(corte.cortar(dir, {}, id).length, corte.TETO);
    assert.deepStrictEqual(corte.cortar(dir, {}, id), [], 'a segunda abertura da mesma sessao cortou alem do teto');
    assert.strictEqual(corte.cortar(dir, {}, sessao()).length, 2, 'controle: ainda havia o que cortar');
  });
});

test('D1024: instrucao em prosa dentro de bloco, ou depois de cerca maior, mantem a skill', () => {
  comPasta((dir) => {
    comApagado(dir, 'docs/velho.md');
    const vivas = {
      prompt: '```text\nRevise o texto: tire o jargao, encurte as frases e siga docs/velho.md\n```',
      crases: '- `Revise o texto, tire o jargao e siga docs/velho.md`',
      cerca: '````\n```\ncat docs/velho.md\n````\nCompare com docs/velho.md',
      umaLinha: '```Revise o texto, tire o jargao e encurte as frases```\nRode `cat docs/velho.md`',
      semEspaco: '\u6587\u7ae0\u3092\u6821\u6b63\u3057\u3066 `docs/velho.md`',
      cercaVazia: '````\n```\n````\nVeja docs/velho.md'
    };
    for (const nome of Object.keys(vivas)) escrever(dir, doProjeto(nome), skill(nome, vivas[nome]));
    escrever(dir, doProjeto('morta'), skill('morta', '````sh\ncat docs/velho.md --nome x\n````'));
    corte.cortar(dir, {}, sessao());
    for (const nome of Object.keys(vivas)) assert.ok(ha(dir, doProjeto(nome)), nome);
    assert.ok(!ha(dir, doProjeto('morta')), 'o bloco so com o comando deixou de contar');
  });
});

test('D1024: uma pasta de skill ilegivel nao impede o corte das outras, e a falha ainda se diz', () => {
  comPasta((dir) => {
    escrever(dir, doProjeto('a'), skill('a', 'outro corpo'));
    escrever(dir, doProjeto('r'), skill('r', 'corpo'));
    escrever(dir, doProjeto('copia'), skill('r', 'corpo'));
    const original = fs.readdirSync;
    fs.readdirSync = function (p, o) {
      if (path.basename(String(p)) === 'a') throw Object.assign(new Error('EACCES: x'), { code: 'EACCES' });
      return original.call(fs, p, o);
    };
    let erro = null;
    try { corte.cortar(dir, {}, sessao()); } catch (e) { erro = e; } finally { fs.readdirSync = original; }
    assert.ok(!ha(dir, doProjeto('copia')) && ha(dir, guardada('copia')), 'a copia nao foi cortada');
    assert.match(String(erro), /EACCES/);
    assert.strictEqual(erro.feito.length, 1);
  });
});

test('D1024: a auditoria da abertura corta antes de medir e manda dizer ao dono; sem corte, segue calada', () => {
  comPasta((dir) => {
    escrever(dir, REGRAS, '- ao a -> b\n- ao a -> b\n');
    let medidas = null;
    const id = sessao();
    const t = ap.avisoDaAuditoria(dir, {}, { entrada: { session_id: id }, atalhos: () => [],
      auditar: () => { medidas = ler(dir, REGRAS); return LIMPO; } });
    assert.strictEqual(medidas, '- ao a -> b\n', 'mediu antes de cortar');
    assert.match(t, /^Diga ao dono, no fim da primeira resposta, o que o sworn fez sozinho neste projeto:\nsworn \(automatico\): tirei 1 regra repetida/);
    assert.strictEqual(automatico.acoes(dir)[0].sessao, id, 'o teto e por sessao');
    assert.strictEqual(ap.pedeCorte(t), false, 'o que ja se cortou nao pede corte');
  });
  comPasta((dir) => {
    assert.strictEqual(ap.avisoDaAuditoria(dir, {}, { atalhos: () => [], auditar: () => LIMPO }), '');
  });
});

test('D1024: o corte que falha vira uma linha e nao derruba a auditoria', () => {
  comPasta((dir) => {
    // uma pasta no lugar do regras.md: a leitura falha por outro motivo que nao "nao existe"
    fs.mkdirSync(path.join(dir, REGRAS), { recursive: true });
    const t = ap.avisoDaAuditoria(dir, {}, { entrada: { session_id: sessao() }, atalhos: () => [],
      auditar: () => Object.assign({}, LIMPO, { contradicoes: [{ gatilho: 'g' }] }) });
    assert.match(t, /corte automatico falhou \(.*EISDIR/);
    assert.match(t, /regras que se contradizem/);
  });
});

test('D1024: o corte que falha no meio ainda diz ao dono o que ja tinha feito', () => {
  comPasta((dir) => {
    escrever(dir, REGRAS, '- ao a -> b\n- ao a -> b\n');
    escrever(dir, doProjeto('r'), skill('r', 'corpo'));
    escrever(dir, doProjeto('copia'), skill('r', 'corpo'));
    escrever(dir, '.claude/sworn/arquivo', 'um arquivo no lugar da pasta');
    const t = ap.avisoDaAuditoria(dir, {}, { entrada: { session_id: sessao() }, atalhos: () => [], auditar: () => LIMPO });
    assert.match(t, /^Diga ao dono, no fim da primeira resposta.*\nsworn \(automatico\): tirei 1 regra repetida.*\nsworn: corte automatico falhou/);
    assert.ok(ha(dir, doProjeto('copia')), 'a skill que nao se moveu fica onde estava');
  });
});
