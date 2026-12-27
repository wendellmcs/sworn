'use strict';
// Pendencia #105 (segunda metade): a convencao do codigo que ja existe. Origem da ideia: affaan-m/ECC (herdar o estilo do
// codigo legado); so a ideia, o codigo e daqui.
// O arquivo de codigo NOVO e comparado com os vizinhos da mesma pasta e extensao: recuo, e no JS e TS tambem require ou
// import, aspas e ponto e virgula das linhas de import. So avisa quando 3 ou mais vizinhos fazem todos igual e o novo faz
// diferente. Nao ha ficha gravada: ela envelhece, e a media do projeto inteiro erra na pasta que tem outro costume.
// Quem chama: marcar-trabalho.js (o Write que cria o arquivo). Quem ajuda: lib/saude.js (o que e codigo).
const fs = require('node:fs');
const path = require('node:path');
const { asciiEmUmaLinha } = require('./escopo.js');
const { causaDoErro } = require('./texto.js');

const MINIMO_DE_VIZINHOS = 3;
const TETO_DE_VIZINHOS = 20;
const TETO_DO_ARQUIVO = 64 * 1024;
const LINHA_LIDA = 300;
const JS = /\.[cm]?[jt]sx?$/i;
const IMPORTA = /^(?:import\b|\}\s?from\b|(?:const|let|var)\b.*\brequire\()[^'"]*(['"])[^'"]*['"]\)?(;?)\s*$/;

function maisComum(valores) {
  const conta = new Map();
  for (const v of valores) conta.set(v, (conta.get(v) || 0) + 1);
  return Array.from(conta).reduce(function (a, b) { return b[1] > a[1] ? b : a; }, [null, 0])[0];
}

// antes de uma barra, o que faz dela o comeco de uma regex, e nao divisao
const ANTES_DE_REGEX = /^(?:|[(,=:[!&|?{};+\-*%<>~^}]|return|typeof|case|yield|await|delete|void|throw|else|do|in|of|new)$/;

/** Os indices das linhas do JS que comecam dentro de uma template string. null na duvida: o texto acaba com template ou
 *  comentario aberto. A aspa e a regex nao passam da linha: a lida errada (texto de JSX) morre nela. */
function linhasDeTemplate(texto) {
  const dentro = new Set();
  const chaves = []; // um item por chave de template aberta: as chaves abertas dentro dela
  let modo = ''; // '' codigo; aspa, crase, // , /* ou / (regex)
  let antes = ''; // o ultimo sinal ou palavra do codigo
  let classe = false; // o [ ] da regex
  let linha = 0;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    const dois = c + texto[i + 1];
    if (c === '\n') {
      if (modo === '\x60') dentro.add(linha + 1);
      else if (modo !== '/*') modo = '';
      linha++;
    } else if (modo === '//') continue;
    else if (modo === '/*') { if (dois === '*/') { modo = ''; i++; } }
    else if (modo !== '' && c === '\\') {
      // a barra antes da quebra continua a string na linha de baixo
      if (texto[i + 1] === '\r') i++;
      if (texto[i + 1] === '\n') { linha++; if (modo === '\x60') dentro.add(linha); }
      i++;
    } else if (modo === '\x60') {
      if (c === '\x60') { modo = ''; antes = 'a'; } else if (dois === '$' + '{') { chaves.push(0); modo = ''; antes = '{'; i++; }
    } else if (modo === '/') {
      if (c === '[') classe = true; else if (c === ']') classe = false; else if (c === '/' && !classe) { modo = ''; antes = 'a'; }
    } else if (modo !== '') { if (c === modo) { modo = ''; antes = 'a'; } }
    else if (dois === '//' || dois === '/*') { modo = dois; i++; }
    else if (c === '"' || c === "'" || c === '\x60') modo = c;
    else if (c === '/' && ANTES_DE_REGEX.test(antes)) { modo = '/'; classe = false; }
    else if (/[\w$]/.test(c)) antes = /[\w$]/.test(texto[i - 1] || '') ? antes + c : c;
    else if (!/\s/.test(c)) {
      antes = c;
      if (chaves.length && c === '{') chaves[chaves.length - 1]++;
      else if (chaves.length && c === '}') { if (chaves[chaves.length - 1]-- === 0) { chaves.pop(); modo = '\x60'; } }
    }
  }
  return modo === '\x60' || modo === '/*' || chaves.length ? null : dentro;
}

/** O costume de um texto em cada sinal; null no sinal que ele nao mostra. */
function costume(texto, ehJs) {
  const linhas = texto.split(/\r?\n/);
  const recuos = [];
  const imports = [];
  const template = ehJs ? linhasDeTemplate(texto) : new Set(); // o texto entre crases tem o recuo dele
  linhas.forEach(function (l, i) {
    if ((template && template.has(i)) || l.length > LINHA_LIDA) return;
    const m = /^(\t| +)(?!\.(?!\.)|[?:&|+=<>,)\-\/%])[^\s*]/.exec(l); // a que comeca por operador continua a de cima
    // a linha de cima que acaba no meio da expressao alinha a seguinte, e nao abre nivel
    if (m && i && /^[^\s*/#]/.test(linhas[i - 1]) && !/[,+\-*\/=&|?.`\\]\s*$/.test(linhas[i - 1])) recuos.push(m[1] === '\t' ? 'tab' : m[1].length + ' espacos');
    const im = ehJs ? IMPORTA.exec(l) : null;
    if (im) imports.push({ modulos: /\brequire\(/.test(l) ? 'require' : 'import', aspas: im[1] === "'" ? 'simples' : 'duplas', fim: im[2] ? 'com' : 'sem' });
  });
  const dos = function (campo) { return maisComum(imports.map(function (x) { return x[campo]; })); };
  return { recuo: template && maisComum(recuos), modulos: dos('modulos'), aspas: dos('aspas'), 'ponto e virgula': dos('fim') };
}

/** O aviso do arquivo novo que foge dos vizinhos, ou null. Nunca lanca. */
function avisar(e) {
  try {
    const entrada = e.tool_input || {};
    if (!e.tool_response || e.tool_response.type !== 'create' || !require('./saude.js').ehArquivoDeCodigo(entrada.file_path) ||
      typeof entrada.content !== 'string') return null;
    const cwd = typeof e.cwd === 'string' && e.cwd ? e.cwd : process.cwd();
    const arquivo = path.resolve(cwd, entrada.file_path);
    const ext = path.extname(arquivo);
    const ehJs = JS.test(arquivo);
    const pasta = path.dirname(arquivo);
    const vizinhos = [];
    for (const n of fs.readdirSync(pasta)) {
      if (vizinhos.length === TETO_DE_VIZINHOS) break; // o grande demais e a pasta nao gastam vaga
      if (path.extname(n) !== ext || n === path.basename(arquivo)) continue;
      const a = path.join(pasta, n);
      const st = fs.statSync(a, { throwIfNoEntry: false });
      if (st && st.isFile() && st.size <= TETO_DO_ARQUIVO) vizinhos.push(costume(fs.readFileSync(a, 'utf8'), ehJs));
    }
    const novo = costume(entrada.content.slice(0, TETO_DO_ARQUIVO), ehJs);
    const fugas = Object.keys(novo).map(function (sinal) {
      const deles = vizinhos.map(function (v) { return v[sinal]; }).filter(Boolean);
      const unanime = deles.length >= MINIMO_DE_VIZINHOS && deles.every(function (v) { return v === deles[0]; });
      return unanime && novo[sinal] && novo[sinal] !== deles[0]
        ? sinal + ' - aqui ' + novo[sinal] + ', nos ' + deles.length + ' vizinhos ' + deles[0] : null;
    }).filter(Boolean);
    if (!fugas.length) return null;
    const rel = path.relative(cwd, arquivo).replace(/\\/g, '/');
    return 'sworn - convencao da pasta: o arquivo novo "' + asciiEmUmaLinha(rel).slice(-200) + '" foge do que os vizinhos fazem: ' +
      fugas.join('; ') + '.\nSiga os vizinhos, ou diga em uma linha por que este e diferente.';
  } catch (err) {
    process.stderr.write('sworn: a convencao da pasta nao foi conferida (' + asciiEmUmaLinha(causaDoErro(err)) + ').\n');
    return null;
  }
}

module.exports = { avisar, costume };
