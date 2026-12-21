'use strict';
// D1016 (pedido 283, item 3 do plano Lacos & Grafos: "confirme que cada edicao entrou"). Depois de um Edit ou Write, o
// texto novo tem de estar no arquivo como foi pedido. O caso real: o Edit gravou o acento como \u00e9 porque a linha
// vizinha usava escapes, e o agente seguiu achando que a edicao era a pedida. So aviso, nunca bloqueio: a escrita ja
// aconteceu e a correcao e reler o trecho.
// Nao conta como diferenca: CRLF x LF (o Edit preserva o fim de linha do arquivo), o BOM e as aspas curvas (o Edit
// preserva o estilo de aspas do arquivo).

// O arquivo maior que isso nao se confere: ler 5 MB a cada edicao pesa mais que o aviso vale.
const TETO = 5 * 1024 * 1024;

function normalizar(texto) {
  return String(texto)
    .replace(/^\ufeff/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"');
}

/**
 * A 1a linha nao vazia onde o texto pedido deixa de aparecer no arquivo, contado do comeco (o pedaco ate ela, inteiro):
 * uma linha curta ("}", ");") sozinha casa em qualquer lugar do arquivo e esconderia a que faltou. Sem nenhuma, null.
 * Busca binaria: se o pedaco ate a linha i nao esta no arquivo, o ate i+1 tambem nao; poucas buscas, nunca uma por linha.
 */
function linhaQueFaltou(pedido, arquivo) {
  const linhas = pedido.split('\n');
  const esta = function (i) { return arquivo.indexOf(linhas.slice(0, i + 1).join('\n')) !== -1; };
  if (esta(linhas.length - 1)) return null;
  let de = 0;
  let ate = linhas.length - 1;
  while (de < ate) {
    const meio = (de + ate) >> 1;
    if (esta(meio)) de = meio + 1; else ate = meio;
  }
  for (let j = de; j < linhas.length; j++) if (linhas[j].trim()) return linhas[j];
  return null;
}

/**
 * O aviso, ou null. `conteudo` e o arquivo lido depois da ferramenta (null quando nao se le).
 * Edit: o new_string inteiro tem de estar no arquivo. Write: o arquivo tem de ser o content.
 */
function avisoDeEdicao(ferramenta, entrada, conteudo) {
  if (!entrada || typeof entrada !== 'object' || typeof conteudo !== 'string') return null;
  const nome = String(ferramenta || '').toLowerCase();
  const arquivo = normalizar(conteudo);
  let pedido;
  if (nome === 'edit') {
    if (typeof entrada.new_string !== 'string' || !entrada.new_string) return null;
    pedido = normalizar(entrada.new_string);
    if (arquivo.indexOf(pedido) !== -1) return null;
  } else if (nome === 'write') {
    if (typeof entrada.content !== 'string') return null;
    pedido = normalizar(entrada.content);
    if (arquivo === pedido) return null;
  } else {
    return null;
  }
  const falta = linhaQueFaltou(pedido, arquivo);
  const alvo = typeof entrada.file_path === 'string' ? entrada.file_path : '(arquivo)';
  return 'sworn: a edicao em ' + alvo + ' nao entrou como pedida: o texto novo nao aparece literal no arquivo' +
    (falta ? ' (a 1a linha que falta: ' + JSON.stringify(falta.trim().slice(0, 160)) + ')' : '') +
    '. Causa comum: acento gravado como \\u ao lado de linha com escapes. Releia o trecho com Read e corrija antes de seguir.';
}

/** Le o arquivo da ferramenta e devolve o aviso; qualquer falha devolve null (o aviso nunca derruba o gancho). */
function conferir(ferramenta, entrada, base) {
  try {
    const nome = String(ferramenta || '').toLowerCase();
    if ((nome !== 'edit' && nome !== 'write') || !entrada || typeof entrada.file_path !== 'string') return null;
    const fs = require('node:fs');
    const alvo = require('node:path').resolve(base || process.cwd(), entrada.file_path);
    const st = fs.statSync(alvo);
    if (!st.isFile() || st.size > TETO) return null;
    return avisoDeEdicao(ferramenta, entrada, fs.readFileSync(alvo, 'utf8'));
  } catch (e) {
    return null;
  }
}

module.exports = { avisoDeEdicao, conferir, normalizar };
