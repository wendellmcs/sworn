'use strict';
// C2 (R-EGM, google/elephant-goldfish-model): a conferencia mecanica do plano antes de codar. O original so pede ao
// modelo "Check every one" (agents/codebase_details.md:48); aqui o script le o que o plano cita e confere no disco:
// o caminho entre crases existe (ou a linha diz que ele sera criado), o simbolo citado logo depois do caminho aparece
// no arquivo, o script do comando `node ...`/`npm run ...` existe, e cada caixa aberta traz um comando de prova. O
// achado "nao existe" sai daqui, com a linha; o revisor cego julga o resto.
const fs = require('node:fs');
const path = require('node:path');

const CRASE = /`([^`\n]+)`/g;
// a linha que diz que o arquivo ainda vai nascer
const CRIAR = /\b(?:cri(?:ar|a|ado|ada|ados|adas)|nov[oa]s?|new|create[sd]?)\b/i;
const COMANDO = /^(?:node|npm|npx|pnpm|yarn|git|python3?|pytest|cargo|go|make|bash|sh)(?:\s|$)/;
const SIMBOLO = /^[A-Za-z_$][\w$]*(?:\(\))?$/;
// so separador entre o caminho e o simbolo: `a.js` -> `f`, `a.js`: `f`, `a.js` (`f`)
const ENTRE_CAMINHO_E_SIMBOLO = /^\s*(?:->|\u2192|:|#|\(|\.)?\s*$/;
const CAIXA_ABERTA = /^(\s*)- \[ \]\s/;
const ITEM = /^\s*[-*]\s/;

// a extensao de arquivo de verdade: sem ela, `os.remove` e `x-ai/grok-4.7` nao sao arquivo
const EXTENSAO = new RegExp('\\.(?:[cm]?js|jsx|tsx?|json|md|txt|ya?ml|toml|py|sh|ps1|css|scss|html?|svg|png|jpe?g|' +
  'lock|ini|cfg|xml|csv|sql|go|rs|java|rb|php|vue|astro|c|h|cpp)$', 'i');

/**
 * A linha que abre ou fecha um bloco de codigo: o novo estado da cerca (o marcador aberto, ou null ao fechar), ou
 * undefined se a linha nao mexe nela. Como no CommonMark: 3 ou mais ``` ou ~~~; fecha so o mesmo caractere, com o
 * comprimento igual ou maior e nada depois (a cerca de 4 crases mostra um bloco de 3 dentro dela).
 */
function virarCerca(aberta, l) {
  const c = /^\s*(`{3,}|~{3,})(.*)$/.exec(l);
  if (!c) return undefined;
  // a abertura com crase nao leva crase no resto da linha: `````a` `` e codigo em linha, nao bloco
  if (aberta === null) return c[1][0] === '`' && c[2].indexOf('`') !== -1 ? undefined : c[1];
  return c[1][0] === aberta[0] && c[1].length >= aberta.length && !c[2].trim() ? null : undefined;
}

/**
 * O texto entre crases e um caminho do repositorio: relativo, sem espaco nem curinga, e com a extensao de arquivo ou
 * (com barra) a pasta de cima existindo na raiz.
 */
function ehCaminho(t, raiz) {
  // a letra com acento conta (`ação.md`); espaco, curinga e marcador nao
  if (!/^[\p{L}\p{N}_./-]+$/u.test(t)) return false;
  if (/^(?:-|\.\.?$|\/)/.test(t) || /:\/\//.test(t)) return false;
  // o caminho que sobe ("..") sai da raiz: nao e do repositorio, e nao se le
  if (/(?:^|\/)\.\.(?:\/|$)/.test(t)) return false;
  if (EXTENSAO.test(t)) return true;
  const topo = t.split('/')[0];
  return t.indexOf('/') !== -1 && Boolean(topo) && fs.existsSync(path.join(raiz, topo));
}

/**
 * Onde o caminho citado existe: na raiz, na pasta do proprio plano, ou como sufixo de um arquivo do repositorio (o
 * nome curto); null se em nenhum.
 */
function ondeExiste(t, raiz, opcoes) {
  if (fs.existsSync(path.join(raiz, t))) return path.join(raiz, t);
  if (opcoes.pasta && fs.existsSync(path.join(opcoes.pasta, t))) return path.join(opcoes.pasta, t);
  const f = (opcoes.arquivos || []).filter(function (a) { return a === t || a.endsWith('/' + t); })[0];
  return f ? path.join(raiz, f) : null;
}

function lerOuNull(arquivo) {
  try { return fs.readFileSync(arquivo, 'utf8'); } catch (e) { return null; }
}

/** O comando citado: o script do `node <script>` e o do `npm run <x>`/`npm test` existem; os outros so contam. O
 * script node que a linha diz que sera criado (criar) conta, como o caminho: o teste vermelho antes cita um teste
 * novo (P6 item 3, s378). O npm segue conferido: o "criar" da linha nao diz que o package.json ganha o script. */
function conferirComando(t, raiz, criar) {
  // marcador (<x>) ou curinga: o comando so conta, nao se confere
  if (/[<>*?]/.test(t)) return null;
  const partes = t.split(/\s+/);
  if (partes[0] === 'node') {
    const script = partes.slice(1).filter(function (p) { return !p.startsWith('-'); })[0];
    if (!script || !/\.[cm]?js$/.test(script)) return null;
    return fs.existsSync(path.resolve(raiz, script)) || criar ? null
      : 'o script ' + script + ' nao existe e a linha nao diz que sera criado: corrija o comando ou escreva "criar" na linha';
  }
  if (partes[0] === 'npm') {
    const nome = partes[1] === 'run' ? partes[2] : ['test', 'start'].indexOf(partes[1]) !== -1 ? partes[1] : null;
    if (!nome) return null;
    // cada falha do package.json diz a sua causa: "nao tem o script" so quando ele foi lido de verdade
    const arquivo = path.join(raiz, 'package.json');
    if (!fs.existsSync(arquivo)) return 'nao ha package.json na pasta: o npm nao acha o script ' + nome;
    const bruto = lerOuNull(arquivo);
    if (bruto === null) return 'nao consegui ler o package.json (pasta ou sem permissao): confira o arquivo';
    let scripts;
    try {
      scripts = (JSON.parse(bruto) || {}).scripts || {};
    } catch (e) {
      return 'o package.json nao e JSON valido: confira o arquivo';
    }
    return Object.prototype.hasOwnProperty.call(scripts, nome) ? null
      : 'o package.json nao tem o script ' + nome + ': corrija o comando';
  }
  return null;
}

// H9-13 (D881, curso AI-native SDLC): os requisitos numerados. A definicao e a linha que comeca por "R<n>:" (ou
// "R<n>." / "R<n> -"), com marcador de lista (tambem numerada), citacao, titulo ou negrito opcionais: "- **R1:** o
// login expira em 30 min". O "." e o "-" so separam com espaco depois: "R2.0 sai em maio" e "R2-D2" nao definem nada.
// O passo e a caixa (- [ ] ou - [x]); a citacao e o "R<n>" na linha dela ou na continuacao, fora de crase (o
// `docs/R2.md` e caminho, nao citacao).
const DEF_REQUISITO = /^R(\d+)\s*(?:[:—]|[.-](?=\s))\s*\S/;
// a citacao segue a regra da definicao: "R2.0" e "R2-D2" nao citam o R2; "R2." e "R2," no fim da frase citam, e a
// faixa "R1-R3" cita as duas pontas
const CITA_REQUISITO = /\bR(\d+)(?!\w|\.\w|-(?!R\d)\w)/g;
const CAIXA = /^(\s*)- \[([ xX])\]\s/;
// R3 (D939, do reversa: dependencia explicita e sem ciclo): a linha do requisito diz de quem ele depende, fora de
// crase: "depende de R1 e R2" (ou "dos"/"das"), "depois de R1", "apos R1", "after R1", "depends on R1"
const DEPENDE = /\b(?:depende(?:\s+d[eoa]s?)?|depois\s+d[eoa]s?|ap[oó]s|after|depends\s+on)\s+(R\d+(?:\s*(?:,|\be\b|\band\b|\/)\s*R\d+)*)/gi;

/**
 * Os requisitos do plano e as caixas que os citam, fora dos blocos de codigo: { definidos: { n: linha }, duplicados:
 * [{ n, linha }], caixas: [{ linha, estado: 'aberta' | 'feita', refs: [n] }], dependencias: { n: [m] } }. Usado pela conferencia (R sem passo, passo sem R) e pelo
 * drift (R com todos os passos feitos e nenhum arquivo deles mudado).
 */
function requisitos(texto) {
  const linhas = String(texto).replace(/\r\n?/g, '\n').split('\n');
  const definidos = {};
  const duplicados = [];
  const caixas = [];
  const dependencias = {};
  // o numero sem zero a esquerda: "R01" e "R1" sao o mesmo requisito
  const num = function (s) { return String(parseInt(s, 10)); };
  let cerca = null;
  let caixa = null;
  linhas.forEach(function (l, i) {
    const nova = virarCerca(cerca, l);
    if (nova !== undefined) { cerca = nova; caixa = null; return; }
    if (cerca !== null) return;
    const m = CAIXA.exec(l);
    if (m) {
      caixa = { recuo: m[1].length, linha: i + 1, estado: m[2] === ' ' ? 'aberta' : 'feita', refs: [] };
      caixas.push(caixa);
    } else if (caixa && (!l.trim() || ITEM.test(l) || l.search(/\S/) <= caixa.recuo)) caixa = null;
    if (caixa) {
      let r;
      const semCrase = l.replace(/`[^`]*`/g, '');
      CITA_REQUISITO.lastIndex = 0;
      while ((r = CITA_REQUISITO.exec(semCrase)) !== null) if (caixa.refs.indexOf(num(r[1])) === -1) caixa.refs.push(num(r[1]));
      return;
    }
    const corpo = l.replace(/^\s*(?:>\s*)*(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+)?/, '').replace(/[*_]/g, '');
    const d = DEF_REQUISITO.exec(corpo);
    if (!d) return;
    // a segunda definicao do mesmo numero nao some calada: vira achado, e a primeira e a que vale
    if (Object.prototype.hasOwnProperty.call(definidos, num(d[1]))) { duplicados.push({ n: num(d[1]), linha: i + 1 }); return; }
    definidos[num(d[1])] = i + 1;
    const deps = [];
    const semCrase = corpo.replace(/`[^`]*`/g, '');
    let dep;
    DEPENDE.lastIndex = 0;
    while ((dep = DEPENDE.exec(semCrase)) !== null) {
      (dep[1].match(/R\d+/gi) || []).forEach(function (r) { if (deps.indexOf(num(r.slice(1))) === -1) deps.push(num(r.slice(1))); });
    }
    if (deps.length) dependencias[num(d[1])] = deps;
  });
  return { definidos: definidos, duplicados: duplicados, caixas: caixas, dependencias: dependencias };
}

/**
 * Os achados dos requisitos: plano-sem-requisitos, requisito-duplicado, requisito-sem-passo, passo-sem-requisito,
 * requisito-inexistente; R3: dependencia-inexistente, dependencia-em-ciclo e, com `anterior` (o texto da versao
 * anterior do plano), requisito-reciclado.
 */
function conferirRequisitos(texto, anterior) {
  const r = requisitos(texto);
  const nums = Object.keys(r.definidos);
  const achados = [];
  if (!r.caixas.length && !nums.length) return achados;
  if (!nums.length) {
    achados.push({ tipo: 'plano-sem-requisitos', valor: 'R<n>', linha: r.caixas[0].linha,
      motivo: 'o plano nao numera os requisitos: escreva cada um numa linha "R<n>: <o que tem de valer>" e ponha em ' +
        'cada passo o R<n> do requisito que ele cumpre' });
    return achados;
  }
  r.duplicados.forEach(function (d) {
    achados.push({ tipo: 'requisito-duplicado', valor: 'R' + d.n, linha: d.linha,
      motivo: 'o requisito ja foi definido na linha ' + r.definidos[d.n] + ': use outro numero neste, ou junte os dois' });
  });
  nums.forEach(function (n) {
    if (r.caixas.some(function (c) { return c.refs.indexOf(n) !== -1; })) return;
    achados.push({ tipo: 'requisito-sem-passo', valor: 'R' + n, linha: r.definidos[n],
      motivo: 'nenhum passo cita o requisito: cite-o na caixa que o cumpre, ou tire-o do plano' });
  });
  // o valor e o texto do passo, como no caixa-sem-prova: a linha ja vai no campo linha
  const linhasDoPlano = String(texto).replace(/\r\n?/g, '\n').split('\n');
  r.caixas.forEach(function (c) {
    if (c.estado === 'aberta' && !c.refs.length) {
      achados.push({ tipo: 'passo-sem-requisito', valor: linhasDoPlano[c.linha - 1].trim(), linha: c.linha,
        motivo: 'o passo nao diz qual requisito cumpre: ponha o R<n> dele na linha' });
    }
    c.refs.forEach(function (n) {
      if (Object.prototype.hasOwnProperty.call(r.definidos, n)) return;
      achados.push({ tipo: 'requisito-inexistente', valor: 'R' + n, linha: c.linha,
        motivo: 'o passo cita um requisito que o plano nao define: defina-o numa linha "R' + n + ': ..." ou corrija o numero' });
    });
  });
  Array.prototype.push.apply(achados, conferirDependencias(r));
  if (anterior !== undefined && anterior !== null) Array.prototype.push.apply(achados, conferirReciclados(r, anterior));
  return achados;
}

/** R3: a dependencia de requisito que o plano nao define, e cada ciclo uma vez, pelo menor numero dele. */
function conferirDependencias(r) {
  const achados = [];
  const deps = r.dependencias;
  const tem = function (n) { return Object.prototype.hasOwnProperty.call(r.definidos, n); };
  Object.keys(deps).forEach(function (n) {
    deps[n].forEach(function (m) {
      if (tem(m)) return;
      achados.push({ tipo: 'dependencia-inexistente', valor: 'R' + m, linha: r.definidos[n],
        motivo: 'o R' + n + ' depende de um requisito que o plano nao define: defina-o ou corrija o numero' });
    });
  });
  // busca em profundidade: a aresta para um no cinza (ainda na pilha) fecha um ciclo; cada no entra na pilha uma vez
  // so, entao cada aresta dessas da um ciclo diferente. Iterativa, com os quadros na mao: a recursiva estourava a
  // pilha do Node numa cadeia de ~3000 requisitos (RangeError em vez de achado)
  const cor = {};
  const pilha = [];
  const quadros = [];
  function entrar(n) {
    cor[n] = 'cinza';
    pilha.push(n);
    quadros.push({ n: n, filhos: (deps[n] || []).filter(tem), i: 0 });
  }
  function visitar(inicio) {
    entrar(inicio);
    while (quadros.length) {
      const q = quadros[quadros.length - 1];
      if (q.i === q.filhos.length) {
        quadros.pop();
        pilha.pop();
        cor[q.n] = 'preto';
        continue;
      }
      const m = q.filhos[q.i++];
      if (cor[m] === 'cinza') {
        const ciclo = pilha.slice(pilha.indexOf(m));
        // o caminho comeca pelo menor numero do ciclo, e a linha e a dele
        const menor = ciclo.reduce(function (a, b) { return Number(b) < Number(a) ? b : a; });
        const k = ciclo.indexOf(menor);
        const ordem = ciclo.slice(k).concat(ciclo.slice(0, k), [menor]);
        achados.push({ tipo: 'dependencia-em-ciclo', valor: ordem.map(function (x) { return 'R' + x; }).join(' -> '),
          linha: r.definidos[menor],
          motivo: 'os requisitos dependem um do outro em roda, e nenhum pode vir primeiro: tire uma das dependencias' });
      } else if (!cor[m]) entrar(m);
    }
  }
  Object.keys(r.definidos).sort(function (a, b) { return a - b; }).forEach(function (n) { if (!cor[n]) visitar(n); });
  return achados;
}

/**
 * R3 (D939, do reversa: "IDs jamais sao reciclados"): o numero de requisito que nao estava na versao anterior do plano
 * e fica abaixo do maior dela foi tirado e voltou com outro sentido (ou pulou um buraco): os passos feitos e os
 * commits que citam o numero velho passam a apontar o novo.
 */
function conferirReciclados(r, anterior) {
  const antes = requisitos(anterior).definidos;
  const nums = Object.keys(antes).map(Number);
  if (!nums.length) return [];
  const teto = Math.max.apply(null, nums);
  // cada reciclado ganha o seu numero livre: seguir a dica de dois nao os junta num duplicado
  let proximo = Math.max.apply(null, nums.concat(Object.keys(r.definidos).map(Number))) + 1;
  return Object.keys(r.definidos).filter(function (n) {
    return !Object.prototype.hasOwnProperty.call(antes, n) && Number(n) < teto;
  }).map(function (n) {
    return { tipo: 'requisito-reciclado', valor: 'R' + n, linha: r.definidos[n],
      motivo: 'a versao anterior do plano ja ia ate R' + teto + ' sem este numero: numero abaixo do maior nao se reusa (os ' +
        'passos e commits que citavam o antigo passariam a apontar este); use para este o numero livre R' + (proximo++) };
  });
}

// R3 (D939): a marca do passo que roda em paralelo com os vizinhos ([//] do reversa, ou "(paralelo)"), e o teto de
// arquivos de um passo (o passo atomico do reversa "cabe num turno"; o "proporcao" do superpowers)
const PARALELO = /\[\/\/\]|\((?:em\s+)?paralel[oa]\)|\(parallel\)/i;
const LIMITE_ARQUIVOS = 8;

/**
 * R3: os achados entre passos abertos. paralelo-arquivo-comum: dois passos marcados em paralelo, irmaos seguidos (o
 * mesmo recuo, sem outra linha nesse recuo entre eles), citam o mesmo caminho; passo-grande: o passo (a linha e a
 * continuacao) cita mais de LIMITE_ARQUIVOS caminhos diferentes.
 */
function conferirPassos(linhas, naCerca, tokens, raiz) {
  const achados = [];
  // os grupos abertos, do de fora para o de dentro: o subpasso em paralelo nao apaga o grupo dos irmaos de fora
  const grupos = [];
  const fechar = function (recuo) { while (grupos.length && grupos[grupos.length - 1].recuo >= recuo) grupos.pop(); };
  linhas.forEach(function (l, i) {
    if (naCerca[i] || !l.trim()) return;
    const recuo = l.search(/\S/);
    const m = CAIXA.exec(l);
    if (!m) {
      fechar(recuo);
      return;
    }
    const caminhos = [];
    const juntar = function (j) {
      tokens[j].forEach(function (k) {
        const c = k.t.replace(/^\.\//, '');
        if (ehCaminho(c, raiz) && !COMANDO.test(c) && caminhos.indexOf(c) === -1) caminhos.push(c);
      });
    };
    juntar(i);
    for (let j = i + 1; j < linhas.length; j++) {
      const c = linhas[j];
      if (naCerca[j] || !c.trim() || ITEM.test(c) || c.search(/\S/) <= m[1].length) break;
      juntar(j);
    }
    const aberta = m[2] === ' ';
    if (aberta && caminhos.length > LIMITE_ARQUIVOS) {
      achados.push({ tipo: 'passo-grande', valor: caminhos.length + ' arquivos', linha: i + 1,
        motivo: 'o passo cita mais de ' + LIMITE_ARQUIVOS + ' arquivos: divida-o em passos de ate ' + LIMITE_ARQUIVOS + ' arquivos, cada um com a sua prova' });
    }
    if (!aberta || !PARALELO.test(l)) {
      fechar(recuo);
      return;
    }
    fechar(recuo + 1);
    if (!grupos.length || grupos[grupos.length - 1].recuo !== recuo) grupos.push({ recuo: recuo, passos: [] });
    const grupo = grupos[grupos.length - 1];
    caminhos.forEach(function (c) {
      const antes = grupo.passos.find(function (p) { return p.caminhos.indexOf(c) !== -1; });
      if (!antes) return;
      achados.push({ tipo: 'paralelo-arquivo-comum', valor: c, linha: i + 1,
        motivo: 'o passo da linha ' + antes.linha + ', em paralelo com este, tambem cita ' + c + ': ponha os dois em ' +
          'sequencia (tire a marca de paralelo de um), ou separe o que cada um muda em arquivos diferentes' });
    });
    grupo.passos.push({ linha: i + 1, caminhos: caminhos });
  });
  return achados;
}

/**
 * Confere o plano contra o disco da raiz. { citados, conferidos, achados: [{ tipo, valor, linha, motivo }] }; tipos:
 * caminho-inexistente, simbolo-ausente, comando-sem-script, caixa-sem-prova, os dos passos (conferirPassos) e os dos
 * requisitos (conferirRequisitos).
 * O bloco de codigo (```) fica de fora.
 * opcoes: { pasta } (a do plano: o plano irmao citado so pelo nome) e { arquivos } (os do repositorio, para o nome
 * curto como `saude.js` ou o caminho de fixture como `saida/util.js`), e { anterior } (o texto da versao anterior do
 * plano, para o requisito reciclado).
 */
function conferir(texto, raiz, opcoes) {
  const op = opcoes || {};
  const linhas = String(texto).replace(/\r\n?/g, '\n').split('\n');
  const achados = [];
  let citados = 0;
  let conferidos = 0;
  // o que fica no bloco de codigo nao e citacao nem passo
  let cerca = null;
  const tokens = [];
  const naCerca = [];
  linhas.forEach(function (l, i) {
    const nova = virarCerca(cerca, l);
    if (nova !== undefined) {
      cerca = nova;
      tokens.push([]);
      naCerca.push(true);
      return;
    }
    naCerca.push(cerca !== null);
    if (cerca !== null) { tokens.push([]); return; }
    const daLinha = [];
    let m;
    CRASE.lastIndex = 0;
    while ((m = CRASE.exec(l)) !== null) daLinha.push({ t: m[1], ini: m.index, fim: m.index + m[0].length });
    tokens.push(daLinha);
    const criar = CRIAR.test(l);
    // P6 r1 (s378): o "criar" do comando vem do texto fora das crases; dentro delas, `node scripts/new.js` se isentava
    // pelo proprio nome. O caminho segue com a linha inteira, como antes (D936).
    const criarForaDasCrases = CRIAR.test(l.replace(/`[^`\n]+`/g, ' '));
    daLinha.forEach(function (k, j) {
      if (COMANDO.test(k.t)) {
        citados++;
        const motivo = conferirComando(k.t, raiz, criarForaDasCrases);
        if (motivo) achados.push({ tipo: 'comando-sem-script', valor: k.t, linha: i + 1, motivo: motivo });
        else conferidos++;
        return;
      }
      if (!ehCaminho(k.t, raiz)) return;
      citados++;
      const arquivo = ondeExiste(k.t, raiz, op);
      if (!arquivo && !criar) {
        achados.push({ tipo: 'caminho-inexistente', valor: k.t, linha: i + 1,
          motivo: 'nao existe e a linha nao diz que sera criado: corrija o caminho ou escreva "criar" na linha' });
        return;
      }
      conferidos++;
      const prox = daLinha[j + 1];
      if (!prox || !SIMBOLO.test(prox.t) || !ENTRE_CAMINHO_E_SIMBOLO.test(l.slice(k.fim, prox.ini))) return;
      citados++;
      const nome = prox.t.replace(/\(\)$/, '');
      // o arquivo que vai nascer: o simbolo nasce com ele
      if (!arquivo) { conferidos++; return; }
      const corpo = lerOuNull(arquivo);
      if (corpo === null) {
        // existe e nao se le (uma pasta, sem permissao): o simbolo nao foi conferido, e isso nao passa calado
        achados.push({ tipo: 'simbolo-ausente', valor: nome, linha: i + 1,
          motivo: 'nao consegui ler ' + k.t + ' (pasta ou sem permissao): aponte o arquivo que tem o simbolo' });
        return;
      }
      if (new RegExp('(^|[^\\w$])' + nome.replace(/\$/g, '\\$') + '([^\\w$]|$)').test(corpo)) conferidos++;
      else {
        achados.push({ tipo: 'simbolo-ausente', valor: nome, linha: i + 1,
          motivo: 'nao aparece em ' + k.t + ': corrija o nome no plano ou aponte o arquivo certo' });
      }
    });
  });
  // cada caixa aberta com um comando de prova, na linha ou na continuacao (mais recuada, ate o proximo item)
  linhas.forEach(function (l, i) {
    const m = naCerca[i] ? null : CAIXA_ABERTA.exec(l);
    if (!m) return;
    let prova = tokens[i].some(function (k) { return COMANDO.test(k.t); });
    for (let j = i + 1; !prova && j < linhas.length; j++) {
      const c = linhas[j];
      if (!c.trim() || ITEM.test(c) || c.search(/\S/) <= m[1].length) break;
      prova = tokens[j].some(function (k) { return COMANDO.test(k.t); });
    }
    if (!prova) {
      achados.push({ tipo: 'caixa-sem-prova', valor: l.trim(), linha: i + 1,
        motivo: 'o passo nao traz o comando que o prova: ponha o comando entre crases na linha' });
    }
  });
  Array.prototype.push.apply(achados, conferirPassos(linhas, naCerca, tokens, raiz));
  Array.prototype.push.apply(achados, conferirRequisitos(texto, op.anterior));
  achados.sort(function (a, b) { return a.linha - b.linha; });
  return { citados: citados, conferidos: conferidos, achados: achados };
}

// #99 (ideia de affaan-m/ECC): o plano maior que isto nao se compara, e o aviso cita ate MAX_TROCAS caixas.
const TETO_DO_PLANO = 1024 * 1024;
const MAX_TROCAS = 3;

/** Cada caixa do plano fora de cerca: { linha, aberta, passo (o texto sem o que vai entre crases), provas }. */
function caixasComProva(texto) {
  const caixas = [];
  let cerca = null;
  let atual = null;
  texto.split(/\r?\n/).forEach(function (l, i) {
    const vira = virarCerca(cerca, l);
    if (vira !== undefined) { cerca = vira; return; }
    if (cerca !== null) return;
    const m = CAIXA.exec(l);
    if (m) {
      atual = { linha: i + 1, aberta: m[2] === ' ', recuo: m[1].length, provas: [],
        passo: l.slice(m[0].length).replace(CRASE, '').replace(/\s+/g, ' ').trim() };
      caixas.push(atual);
    } else if (!l.trim() || ITEM.test(l) || (atual && l.search(/\S/) <= atual.recuo)) atual = null;
    if (!atual) return;
    for (const c of l.matchAll(CRASE)) if (COMANDO.test(c[1].trim())) atual.provas.push(c[1].trim().replace(/\s+/g, ' '));
  });
  return caixas;
}

/** Quantos caracteres do comeco os dois textos tem iguais. */
function comecoIgual(a, b) {
  let d = 0;
  while (d < a.length && a[d] === b[d]) d++;
  return d;
}

/** #99: as caixas abertas em `antes` que perderam um comando de prova em `depois`: [{ linha, antes, agora }]. A caixa casa
 *  pelo texto do passo; o passo reescrito e o repetido no plano nao casam. Prova so acrescentada nao conta. O `agora` comeca pela prova nova
 *  mais parecida com a que sumiu, para os dois lados do aviso ficarem alinhados; as mantidas vao no fim. */
function provasTrocadas(antes, depois) {
  const novas = caixasComProva(depois);
  const velhas = caixasComProva(antes);
  const unica = function (lista, passo) {
    const iguais = lista.filter(function (c) { return c.passo === passo; });
    return iguais.length === 1 ? iguais[0] : null;
  };
  return velhas.filter(function (v) { return v.aberta && v.provas.length && unica(velhas, v.passo); }).map(function (v) {
    const n = unica(novas, v.passo);
    const sumiram = n ? v.provas.filter(function (p) { return n.provas.indexOf(p) === -1; }) : [];
    if (!sumiram.length) return null;
    const mantida = function (p) { return v.provas.indexOf(p) !== -1; };
    const novasProvas = n.provas.filter(function (p) { return !mantida(p); })
      .sort(function (a, b) { return comecoIgual(b, sumiram[0]) - comecoIgual(a, sumiram[0]); });
    return { linha: n.linha, antes: sumiram, agora: novasProvas.concat(n.provas.filter(mantida)) };
  }).filter(Boolean);
}

/** O plano de antes da edicao: o que o harness devolveu, o desfazer do Edit de trecho unico ou o ultimo commit. */
function textoDeAntes(e, arquivo, depois) {
  const r = e.tool_response || {};
  if (typeof r.originalFile === 'string') return r.originalFile;
  const de = e.tool_input.old_string;
  const para = e.tool_input.new_string;
  if (typeof de === 'string' && para && depois.split(para).length === 2) return depois.split(para).join(de);
  return require('./git.js').correr(path.dirname(arquivo), ['show', 'HEAD:./' + path.basename(arquivo)]);
}

/** #99: o aviso da prova trocada numa caixa aberta, ou null. Quem chama: marcar-trabalho.js. Nunca lanca. */
function avisoDaProvaTrocada(e) {
  const { asciiEmUmaLinha } = require('./escopo.js');
  try {
    const entrada = e.tool_input || {};
    const cwd = typeof e.cwd === 'string' && e.cwd ? e.cwd : process.cwd();
    if (typeof entrada.file_path !== 'string' || (e.tool_response || {}).type === 'create') return null;
    const arquivo = path.resolve(cwd, entrada.file_path);
    const rel = path.relative(cwd, arquivo).replace(/\\/g, '/');
    if (!require('./roteador.js').ehPlano(rel)) return null;
    if (fs.statSync(arquivo).size > TETO_DO_PLANO) throw new Error('o plano passa de 1 MiB');
    const depois = fs.readFileSync(arquivo, 'utf8').replace(/\r\n/g, '\n');
    const antes = textoDeAntes(e, arquivo, depois);
    if (antes === null) throw new Error('nao achei o plano de antes da edicao');
    const trocas = provasTrocadas(antes, depois);
    if (!trocas.length) return null;
    const junto = function (provas) {
      return provas.length ? provas.map(function (p) { return '`' + p + '`'; }).join(', ') : 'nenhum comando';
    };
    // o corte e marcado e guarda o comeco, o fim e o ponto em que o texto difere do outro lado
    const citar = function (provas, outras) {
      const t = junto(provas);
      if (t.length <= 200) return t;
      const d = comecoIgual(t, junto(outras));
      return d < 100 || d >= t.length - 93 ? t.slice(0, 100) + ' [...] ' + t.slice(-93)
        : t.slice(0, 40) + ' [...] ' + t.slice(d - 40, d + 60) + ' [...] ' + t.slice(-46);
    };
    return ['sworn - a prova de uma caixa aberta do plano mudou:'].concat(trocas.slice(0, MAX_TROCAS).map(function (t) {
      return asciiEmUmaLinha('  - ' + rel.slice(-200) + ':' + t.linha + ' antes ' + citar(t.antes, t.agora) + '; agora ' + citar(t.agora, t.antes));
    }), trocas.length > MAX_TROCAS ? ['  e mais ' + (trocas.length - MAX_TROCAS) + ' caixa(s) com a prova mudada'] : [], ['A prova nova tem de cobrar pelo ' +
      'menos o mesmo que a antiga. Se a antiga estava errada, diga em uma linha por que; se a nova e mais facil, volte a antiga.']).join('\n');
  } catch (err) {
    process.stderr.write('sworn: a prova das caixas do plano nao foi comparada (' +
      asciiEmUmaLinha(require('./texto.js').causaDoErro(err)) + ').\n');
    return null;
  }
}

module.exports = { conferir, requisitos, EXTENSAO, virarCerca, provasTrocadas, avisoDaProvaTrocada };
