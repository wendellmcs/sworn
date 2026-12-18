'use strict';

/**
 * D444/D449/D451: a regra de trabalho em paralelo que a abertura injeta em toda sessao, no molde do bloco de
 * qualidade de resposta (qualidade.js). Ela tambem esta na skill portatil, mas a skill so chega quando e chamada
 * (0 de 221 sessoes medidas): por isso o gancho. ASCII puro: sai por hook. O teto de agentes e o mesmo do
 * workflows/parallel.js (TETO_PADRAO), e um teste confere os dois.
 */
const CHAVE = 'paralelismo';
// A2-47: caracteres do BLOCO (o teste confere), nao o teto de agentes; o mesmo nome do qualidade.js, continuo.js e enxuto.js.
const TETO = 880;

const BLOCO = [
  '# sworn - trabalho em paralelo (toda sessao)',
  '',
  '1. Agente em segundo plano: siga com a proxima tarefa que nao depende dele; espere so quando a proxima precisar do resultado.',
  '2. Agentes que editam ao mesmo tempo: cada um isolado (isolation: worktree). Relatorio de agente e alegacao: confira o critico na fonte.',
  '3. Freio de custo: o modelo mais barato que resolve; no maximo 8 agentes por disparo.',
  // Plano 091 #5 (D557): direto, sem perguntar, em qualquer projeto (sem condicao de init); o texto e o do mock (D559).
  '4. 3 ou mais tarefas independentes: rode o /sworn:parallel direto, sem perguntar; diga numa linha quantos agentes, qual modelo e o custo. Teto de 8 agentes e o modelo mais barato que resolve seguem valendo.',
  // D974: a conta e por chamada (contexto lido de novo), nao por ferramenta.
  '5. Cada chamada rele a conversa inteira: junte na mesma resposta as leituras e os comandos que nao dependem um do outro; saida longa vai para arquivo e se le so o trecho.',
  '',
  'Desligar neste projeto: "' + CHAVE + '": false em .claude/sworn/projeto.json.'
].join('\n') + '\n';

/** O bloco, ou null quando o projeto desligou. So o booleano `false` desliga (D388/D415). */
function bloco(projeto) {
  const objeto = !!projeto && typeof projeto === 'object' && !Array.isArray(projeto);
  return objeto && projeto[CHAVE] === false ? null : BLOCO;
}

module.exports = { CHAVE, TETO, BLOCO, bloco };
