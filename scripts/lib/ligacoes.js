'use strict';
// D1024: o mapa de quem chama quem no sworn, tirado do disco. Peca = skill, agente, workflow ou script. A peca conclui
// sozinha quando ha um caminho de chamadas de um gancho (ou da faixa do mod) ate ela, e nenhuma peca do caminho para
// na pessoa. O que falta fica em LACUNAS (com a etapa que resolve), e o que e da pessoa ou de quem mantem o sworn, em
// EXCECOES; peca fora dos tres e orfa, e o test/ligacao.test.js reprova. O docs/ligacoes.md sai daqui.
// atalho: a chamada se acha por forma do texto (require, processo filho, node x.js na skill), sem analisar o JS. limite: chamada de outra forma sai como orfa, nunca como ligada; e em RODAM_A_LISTA o nome solto entre os argumentos de uma funcao conta como item. trocar quando: uma das duas aparecer de verdade.
const fs = require('node:fs');
const path = require('node:path');
const ordens = require('./ordens.js');

const MANTEM = 'manutenção do próprio sworn: ';
const EXCECOES = {
  'script:apresentacao.js': 'faz parte de publicar, que é do dono',
  'script:exportar.js': 'faz parte de publicar, que é do dono',
  'script:sanitar.js': 'faz parte de publicar, que é do dono',
  'script:ligacoes.js': MANTEM + 'gera este mapa; a suíte cobra quando ele fica velho',
  'script:vigentes.js': MANTEM + 'gera o docs/vigentes.md; a suíte cobra quando ele fica velho',
  'script:plataforma.js': MANTEM + 'mostra a matriz de sistemas, que a suíte confere',
  'script:medir-qualidade.js': MANTEM + 'leva paga de medição, com gasto que o dono aprova',
  'script:medir-travas.js': MANTEM + 'leva paga de medição, com gasto que o dono aprova',
  'script:medir-portoes.js': MANTEM + 'mede os portões contra um corpus de casos; a suíte roda o corpus',
  'script:provar-apelidos.js': MANTEM + 'regrava a prova dos nomes de skill; a abertura avisa quando ela vence',
  'skill:init': 'a primeira edição já configura o projeto; mudar as respostas é da pessoa',
  'script:prova-no-fecho.js': 'a prova que passou já se liga sozinha; ligar e desligar à mão é da pessoa',
  'skill:calibrate': 'a abertura já mede e grava o limiar sozinha; escolher outro é da pessoa',
  'script:desfazer.js': 'desfaz uma automação, e só a pessoa decide desfazer',
  'script:recusar-init.js': 'grava o "nunca neste projeto", que só a pessoa diz'
};
// D1024 (etapa 6): vazia. As 3 ultimas (modelos.js, vigia-puxar.js, vigia-triar.js) viraram ordem de manutencao.
const LACUNAS = {};
// So desce: a etapa que resolve uma lacuna tira a linha e baixa o teto.
const TETO_DE_LACUNAS = 0;

// Os que rodam cada script da lista que trazem. Nos outros, o nome numa lista e citacao.
const RODAM_A_LISTA = ['depois-do-shell.js', 'ganchos-do-agente.js', 'portao-shell.js'];
const ENTRADAS_FORA_DOS_GANCHOS = [
  ['a faixa do mod', 'hooks/mods.tsx', /rodar\(\$, '([\w-]+\.js)'/g],
  ['plugin do OpenCode', 'opencode/sworn.mjs', /require\('\.\.\/scripts\/((?:lib\/)?[\w-]+\.js)'\)/g],
  ['painel do OpenCode', 'opencode/painel.mjs', /new URL\('\.\.\/scripts\/([\w-]+\.js)'/g]
];

function ler(arquivo) {
  try { return fs.readFileSync(arquivo, 'utf8').replace(/\r\n/g, '\n'); } catch (e) {
    if (e && (e.code === 'ENOENT' || e.code === 'ENOTDIR')) return '';
    throw e; // o arquivo que existe e nao se le faria o mapa mentir
  }
}

function listar(dir, filtro) {
  try { return fs.readdirSync(dir).filter(function (n) { return filtro.test(n); }).sort(); } catch (e) {
    if (e && (e.code === 'ENOENT' || e.code === 'ENOTDIR')) return [];
    throw e;
  }
}

function casos(texto, regra) {
  return Array.from(texto.matchAll(regra), function (m) { return m[1]; });
}

/** O codigo sem as linhas de comentario nem o comentario no fim da linha. */
function semComentario(texto) {
  return texto.split('\n').filter(function (l) { return !/^\s*(\/\/|\/\*|\*)/.test(l); })
    .map(function (l) { return l.replace(/\s\/\/\s.*$/, ''); }).join('\n');
}

/** Os scripts que `codigo` (de scripts/`de`) carrega ou roda: o require, o processo filho e, nos RODAM_A_LISTA,
 * o item da lista. O nome dentro de uma mensagem, ou de um path.join colado a um texto, e citacao. */
function chamadasDoCodigo(codigo, de) {
  const pasta = path.posix.dirname(de);
  const locais = casos(codigo, /require\(\s*'(\.[^'\n]+\.js)'\s*\)/g)
    .map(function (n) { return path.posix.join(pasta, n); });
  const filhos = casos(codigo, /\[\s*path\.join\(__dirname,(?:\s*'\.\.',)?\s*'([\w-]+\.js)'\)/g);
  const itens = RODAM_A_LISTA.indexOf(de) === -1 ? [] : casos(codigo, /(?<=[[,]\s*)'([\w-]+\.js)'(?=\s*[\],])/g);
  return locais.concat(filhos, itens);
}

/** Os tipos de ordem que o codigo da: o literal do marcarDada, e o roteador, que da os dele por variavel. */
function ordensDoCodigo(codigo, de) {
  const tipos = casos(codigo, /marcarDada\(\s*\w+,\s*'([\w-]+)'\s*\)/g);
  return de === 'lib/roteador.js' ? tipos.concat(require('./roteador.js').TIPOS) : tipos;
}

function textoDaSkill(raiz, nome) {
  const base = path.join(raiz, 'skills', nome);
  return [ler(path.join(base, 'SKILL.md'))].concat(listar(path.join(base, 'references'), /\.md$/)
    .map(function (n) { return ler(path.join(base, 'references', n)); })).join('\n');
}

function nomeCurto(id) { return id.replace(/^script:/, '').replace(/^(skill|agente|workflow):/, '$1 '); }

/** Le o disco: os nos (`script:x.js`, `lib/x.js`, `skill:x`, `agente:x`, `workflow:x`), quem chama quem e as entradas. */
function grafo(raiz) {
  const chama = new Map();
  const scripts = path.join(raiz, 'scripts');
  const dosScripts = listar(scripts, /\.js$/).concat(listar(path.join(scripts, 'lib'), /\.js$/)
    .map(function (n) { return 'lib/' + n; }));
  const idDe = function (rel) { return rel.startsWith('lib/') ? rel : 'script:' + rel; };
  for (const n of dosScripts) chama.set(idDe(n), []);
  const skills = listar(path.join(raiz, 'skills'), /^[\w-]+$/)
    .filter(function (n) { return fs.existsSync(path.join(raiz, 'skills', n, 'SKILL.md')); });
  for (const n of skills) chama.set('skill:' + n, []);
  for (const n of listar(path.join(raiz, 'agents'), /\.md$/)) chama.set('agente:' + n.slice(0, -3), []);
  for (const n of listar(path.join(raiz, 'workflows'), /\.js$/)) chama.set('workflow:' + n.slice(0, -3), []);

  const ligar = function (de, para) {
    const lista = chama.get(de);
    if (para !== de && chama.has(para) && lista.indexOf(para) === -1) lista.push(para);
  };
  for (const n of dosScripts) {
    const codigo = semComentario(ler(path.join(scripts, n)));
    for (const alvo of chamadasDoCodigo(codigo, n)) ligar(idDe(n), idDe(alvo));
    for (const tipo of ordensDoCodigo(codigo, n)) {
      const skill = tipo === 'manual' ? 'playbook' : ordens.SKILL_DA_ORDEM[tipo];
      if (skill) ligar(idDe(n), 'skill:' + skill);
      // a ordem de manutencao manda rodar um script (ordens.SCRIPT_DA_ORDEM): quem a da chama o script
      if (Object.prototype.hasOwnProperty.call(ordens.SCRIPT_DA_ORDEM, tipo)) ligar(idDe(n), 'script:' + ordens.SCRIPT_DA_ORDEM[tipo].script);
    }
  }
  const doTexto = function (de, texto) {
    for (const s of casos(texto, /\bnode\s+"?[^"\s]*\/scripts\/([\w-]+\.js)/g)) ligar(de, 'script:' + s);
    for (const a of casos(texto, /\bsworn:([\w-]+)/g)) { ligar(de, 'agente:' + a); ligar(de, 'workflow:' + a); }
  };
  for (const n of skills) doTexto('skill:' + n, textoDaSkill(raiz, n));
  for (const id of Array.from(chama.keys())) {
    if (id.startsWith('workflow:')) doTexto(id, semComentario(ler(path.join(raiz, 'workflows', id.slice(9) + '.js'))));
  }

  const entradas = [];
  const ganchos = ler(path.join(raiz, 'hooks', 'hooks.json'));
  const eventos = ganchos ? JSON.parse(ganchos).hooks : {};
  for (const evento of Object.keys(eventos)) {
    for (const s of casos(JSON.stringify(eventos[evento]), /\/scripts\/([\w-]+\.js)/g)) entradas.push([evento, 'script:' + s]);
  }
  for (const [nome, arquivo, regra] of ENTRADAS_FORA_DOS_GANCHOS) {
    for (const s of casos(semComentario(ler(path.join(raiz, arquivo))), regra)) entradas.push([nome, idDe(s)]);
  }
  return { chama: chama, entradas: entradas.filter(function (e) { return chama.has(e[1]); }) };
}

/** Em largura a partir das entradas: id -> caminho mais curto ate ele. `para` corta: a peca entra, mas nao segue. */
function alcancar(g, para) {
  const caminho = new Map();
  const fila = [];
  const entrar = function (id, trilha) {
    if (caminho.has(id)) return;
    caminho.set(id, trilha);
    if (!para(id)) fila.push(id);
  };
  for (const [nome, id] of g.entradas) entrar(id, [nome]);
  while (fila.length) {
    const id = fila.shift();
    for (const alvo of g.chama.get(id)) entrar(alvo, caminho.get(id).concat(nomeCurto(id)));
  }
  return caminho;
}

/** O mapa inteiro. `declaracoes` ({ excecoes, lacunas }) troca as deste arquivo, para o teste. */
function mapa(raiz, declaracoes) {
  const excecoes = declaracoes ? declaracoes.excecoes : EXCECOES;
  const lacunas = declaracoes ? declaracoes.lacunas : LACUNAS;
  const g = grafo(raiz);
  const tem = function (lista, id) { return Object.prototype.hasOwnProperty.call(lista, id); };
  const todos = alcancar(g, function () { return false; });
  const livres = alcancar(g, function (id) { return tem(lacunas, id) || tem(excecoes, id); });
  // O que so se alcanca a partir de uma peca declarada depende dela; o que nem assim se alcanca e orfao.
  const declaradas = Object.keys(excecoes).concat(Object.keys(lacunas));
  const pelasDeclaradas = alcancar({ chama: g.chama, entradas: declaradas.filter(function (id) { return g.chama.has(id); })
    .map(function (id) { return ['', id]; }) }, function () { return false; });
  const chamadores = new Map();
  g.chama.forEach(function (alvos, de) {
    alvos.forEach(function (a) { chamadores.set(a, (chamadores.get(a) || []).concat(de)); });
  });

  const pecas = Array.from(g.chama.keys()).filter(function (id) { return !id.startsWith('lib/'); }).map(function (id) {
    const p = { id: id, chamadaPor: (chamadores.get(id) || []).map(nomeCurto), chama: g.chama.get(id).map(nomeCurto),
      caminho: (livres.get(id) || todos.get(id) || []).join(' > '), estado: 'sozinha', falta: '' };
    if (tem(excecoes, id)) return Object.assign(p, { estado: 'pessoa', falta: String(excecoes[id]) });
    if (tem(lacunas, id)) {
      return Object.assign(p, { estado: 'lacuna', falta: lacunas[id].falta + ' (etapa ' + lacunas[id].etapa + ')' });
    }
    if (livres.has(id)) return p;
    if (!pelasDeclaradas.has(id)) return Object.assign(p, { estado: 'orfa' });
    return Object.assign(p, { estado: 'depende', falta: 'só chega por ' + p.chamadaPor.join(', ') });
  });
  return {
    pecas: pecas,
    total: pecas.filter(function (p) { return p.estado !== 'pessoa'; }).length,
    sozinhas: pecas.filter(function (p) { return p.estado === 'sozinha'; }),
    orfas: pecas.filter(function (p) { return p.estado === 'orfa'; }),
    mortas: declaradas.filter(function (id) { return !g.chama.has(id); }),
    semMotivo: Object.keys(excecoes).filter(function (id) { return !String(excecoes[id]).trim(); })
      .concat(Object.keys(lacunas).filter(function (id) { return !String(lacunas[id].falta || '').trim(); })),
    libsSoltas: Array.from(g.chama.keys()).filter(function (id) {
      return id.startsWith('lib/') && !todos.has(id) && !pelasDeclaradas.has(id);
    })
  };
}

const SITUACAO = { sozinha: 'sim', lacuna: '**não**', depende: 'não, depende de outra', pessoa: 'da pessoa', orfa: '**ÓRFÃ**' };
const GRUPOS = [['skill:', 'Skills'], ['agente:', 'Agentes'], ['workflow:', 'Workflows'], ['script:', 'Scripts']];

function celula(lista) { return lista.length ? lista.join(', ') : '-'; }

/** O docs/ligacoes.md. */
function texto(m) {
  const conta = function (e) { return m.pecas.filter(function (p) { return p.estado === e; }).length; };
  const linhas = ['# Mapa de ligações', '',
    'Gerado por `scripts/ligacoes.js` a partir do código. Não edite à mão: rode `node scripts/ligacoes.js --gravar`.',
    'Uma peça conclui sozinha quando um gancho chega até ela por chamadas, e nada nesse caminho para à espera de alguém.',
    'A etapa de cada lacuna é a ordem em que o trabalho da D1024 (`docs/decisoes.md`) as resolve: a menor vem antes.', '',
    '- Concluem sozinhas: ' + m.sozinhas.length + ' de ' + m.total,
    '- Com lacuna declarada: ' + conta('lacuna') + '; dependem de uma delas: ' + conta('depende'),
    '- Ficam com a pessoa ou com quem mantém o sworn: ' + conta('pessoa'),
    '- Órfãs: ' + m.orfas.length];
  for (const [prefixo, titulo] of GRUPOS) {
    const doGrupo = m.pecas.filter(function (p) { return p.id.startsWith(prefixo); });
    if (!doGrupo.length) continue;
    linhas.push('', '## ' + titulo, '', '| Peça | Conclui sozinha | Quando (caminho desde o gancho) | Quem a chama | Quem ela chama | O que falta |',
      '|---|---|---|---|---|---|');
    for (const p of doGrupo) {
      linhas.push('| ' + [p.id.slice(prefixo.length), SITUACAO[p.estado], p.caminho || '-', celula(p.chamadaPor),
        celula(p.chama.filter(function (n) { return !n.startsWith('lib/'); })), p.falta || '-'].join(' | ') + ' |');
    }
  }
  return linhas.join('\n') + '\n';
}

module.exports = { EXCECOES, LACUNAS, TETO_DE_LACUNAS, mapa, texto };
