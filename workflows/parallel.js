export const meta = {
  name: 'parallel',
  description: 'Runs independent tasks in parallel, with an agent cap, a cheap model and isolation for those that edit',
  whenToUse: 'Three or more tasks that do not depend on each other: run it directly, and say in one line how many agents, which model and the cost',
  phases: [{ title: 'Tasks', detail: 'one agent per task, up to the cap' }],
}

// args: lista de tarefas, ou { tarefas: [...], teto: N }. Cada tarefa e um texto ou
// { tarefa: 'texto', edita: true|false, modelo: 'haiku'|'sonnet'|'opus', esforco: 'low'|'medium'|'high',
//   papel: 'texto', donoDe: ['caminho', ...] }. `donoDe` (so em quem edita) declara o dono antes: o mesmo arquivo
// em duas tarefas para antes de gastar agente, e o que o agente editar fora da lista volta em `foraDoDono`.
// Freio de custo: teto de agentes por disparo (padrao 8, maximo 16), modelo mais barato que resolve
// (haiku quando so le, sonnet quando edita), quem edita roda isolado numa copia do repositorio (worktree).
// O resultado de cada agente volta como ALEGACAO: quem chamou confere o critico na fonte.
// Este arquivo chega com fim de linha LF (.gitattributes): com CR o VS Code recusa o script antes da janela.

const TETO_PADRAO = 8
const TETO_MAXIMO = 16
const MODELOS = ['haiku', 'sonnet', 'opus']
const ESFORCOS = ['low', 'medium', 'high']
// Chave com nome errado ("edit", "model") seria ignorada calada e a tarefa rodaria como leitura, sem copia isolada.
const CHAVES = ['tarefa', 'edita', 'modelo', 'esforco', 'papel', 'donoDe']
const USO = 'parallel: pass args as a list of tasks, for example ' +
  '[{"tarefa": "task text", "edita": false}] or ["task 1", "task 2"]; ' +
  'or {"tarefas": [...], "teto": 8}.'

const lista = Array.isArray(args) ? args : (args && Array.isArray(args.tarefas) ? args.tarefas : null)
if (!lista || !lista.length) throw new Error(USO)

let teto = TETO_PADRAO
if (args && !Array.isArray(args) && args.teto !== undefined) {
  if (!Number.isInteger(args.teto) || args.teto < 1) throw new Error('parallel: teto must be an integer from 1 to ' + TETO_MAXIMO + '. ' + USO)
  teto = Math.min(args.teto, TETO_MAXIMO)
}

const erros = []
const tarefas = lista.map((t, i) => {
  // A7-37: a lista dentro da lista viraria o proprio objeto e sairia "unknown key \"0\""
  if (Array.isArray(t)) {
    erros.push('task ' + (i + 1) + ' is a list; a task is text or an object such as {"tarefa": "..."}')
    return { n: i + 1, tarefa: '', edita: false, modelo: 'haiku', esforco: 'medium', papel: '' }
  }
  const o = typeof t === 'string' ? { tarefa: t } : (t && typeof t === 'object' ? t : {})
  const texto = typeof o.tarefa === 'string' ? o.tarefa.trim() : ''
  if (!texto) erros.push('task ' + (i + 1) + ' has no text')
  for (const k of Object.keys(o)) {
    if (CHAVES.indexOf(k) === -1) erros.push('task ' + (i + 1) + ': unknown key ' + JSON.stringify(k) + '; the keys are ' + CHAVES.join(', '))
  }
  if (o.edita !== undefined && typeof o.edita !== 'boolean') {
    erros.push('task ' + (i + 1) + ': edita ' + JSON.stringify(o.edita) + ' must be true or false, without quotes')
  }
  const edita = o.edita === true
  const modelo = o.modelo === undefined ? (edita ? 'sonnet' : 'haiku') : o.modelo
  if (MODELOS.indexOf(modelo) === -1) erros.push('task ' + (i + 1) + ': modelo ' + JSON.stringify(modelo) + ' not in ' + MODELOS.join('/'))
  const esforco = o.esforco === undefined ? 'medium' : o.esforco
  if (ESFORCOS.indexOf(esforco) === -1) erros.push('task ' + (i + 1) + ': esforco ' + JSON.stringify(esforco) + ' not in ' + ESFORCOS.join('/'))
  const papel = typeof o.papel === 'string' ? o.papel.trim() : ''
  if (o.papel !== undefined && !papel) erros.push('task ' + (i + 1) + ': papel must be non-empty text')
  let donoDe
  if (o.donoDe !== undefined) {
    if (!Array.isArray(o.donoDe) || !o.donoDe.length || o.donoDe.some((a) => typeof a !== 'string' || !a.trim())) {
      erros.push('task ' + (i + 1) + ': donoDe must be a list of file paths, for example ["src/a.js"]')
    } else if (!edita) {
      erros.push('task ' + (i + 1) + ': donoDe is only for a task that edits ("edita": true)')
    } else {
      donoDe = o.donoDe.map(caminho)
      // R1 do H1v: `.` ou `a/..` passam no "nao vazio" acima, mas nao nomeiam arquivo nenhum depois de normalizados.
      // R2 do H1v: so a raiz (`/`, `/.`, `//`, `C:/`) tambem nao nomeia arquivo.
      const vazios = o.donoDe.filter((a, j) => !donoDe[j] || /^(?:[A-Za-z]:)?\/+$/.test(donoDe[j]))
      if (vazios.length) erros.push('task ' + (i + 1) + ': donoDe ' + JSON.stringify(vazios[0]) + ' names no file')
    }
  }
  return { n: i + 1, tarefa: texto, edita, modelo, esforco, papel, donoDe }
})
// Dono de arquivo: comparado sem caixa, com `\` virando `/` e o caminho normalizado (caminho(), abaixo).
const donos = new Map()
for (const t of tarefas) {
  for (const a of t.donoDe || []) {
    const n = donos.get(a.toLowerCase())
    if (n !== undefined && n !== t.n) erros.push('tasks ' + n + ' and ' + t.n + ' both own ' + a + '; two agents must not edit the same file')
    else donos.set(a.toLowerCase(), t.n)
  }
}
if (erros.length) throw new Error('parallel: ' + erros.join('; ') + '. ' + USO)

// A7-38: normalizado a mao (o script do workflow nao tem o `path`): `src//a.js`, `./src/a.js` e `src/../src/a.js`
// viram `src/a.js`, para o dono repetido nao escapar pela grafia. O `..` que sobe acima do comeco fica no relativo;
// no absoluto ele cai, como no path.resolve (R3 do H1v: `/../a.js` e `/a.js` sao o mesmo arquivo; `C:/../a.js` e
// `C:/a.js` tambem: a letra da unidade fica fora das partes, e o `..` nao a apaga).
function caminho(a) {
  const t = a.trim().replace(/\\/g, '/')
  const unidade = /^[A-Za-z]:\//.test(t) ? t.slice(0, 2) : ''
  const resto = t.slice(unidade.length)
  const absoluto = resto.startsWith('/')
  const partes = []
  for (const p of resto.split('/')) {
    if (p === '' || p === '.') continue
    if (p === '..' && partes.length && partes[partes.length - 1] !== '..') partes.pop()
    else if (p !== '..' || !absoluto) partes.push(p)
  }
  // R1 do H1v: o caminho de rede (`\\servidor\pasta`) guarda as duas barras do comeco; so a barra solta vira uma.
  return unidade + (!unidade && resto.startsWith('//') ? '//' : absoluto ? '/' : '') + partes.join('/')
}

const rodam = tarefas.slice(0, teto)
const fora = tarefas.slice(teto)
if (fora.length) {
  log('parallel: cap of ' + teto + ' agents on this run; ' + fora.length +
    ' task(s) did NOT run: ' + fora.map((t) => t.n).join(', ') + '. Run again with them.')
}

const RESULTADO = {
  type: 'object',
  properties: {
    feito: { type: 'boolean' },
    resumo: { type: 'string' },
    arquivos: { type: 'array', items: { type: 'string' } },
    evidencia: { type: 'string' },
    pendente: { type: 'string' },
    ondeFicou: { type: 'string' },
    // H9-5 (D881, curso Introduction to subagents): o que travou o agente vai a quem o chamou, para o proximo nao travar igual
    obstaculos: { type: 'string' },
  },
  required: ['feito', 'resumo', 'evidencia'],
}

function instrucao(t) {
  const partes = [
    'Do only this task, nothing beyond it:',
    t.tarefa,
    '',
    'Rules:',
    '- It was split off as independent of the others. If you find out it depends on another task or on a human decision, stop and say so in `pendente`.',
    '- Do not commit, push, publish or run destructive commands.',
    '- In `evidencia`, paste the command you ran and the output line that proves the result. Without evidence, `feito` is false.',
    '- In `arquivos`, list the paths you changed (empty if you only read).',
    '- In `obstaculos`, say what got in the way and how you got around it (a command that needed a flag, a quirk of the shell or the environment, a workaround), so the next agent does not hit it again. Leave it out if nothing did.',
  ]
  if (t.papel) partes.unshift('Your role: ' + t.papel + '.')
  if (t.edita) {
    partes.push('- You run in an isolated copy of the repository (worktree). When done, put in `ondeFicou` the absolute path of the copy and the branch, so whoever called you can review and bring in the change.')
    if (t.donoDe) partes.push('- You own only these files: ' + t.donoDe.join(', ') + '. Do not edit any other file; if the task needs one, stop and say which in `pendente`.')
  } else {
    // sem copia isolada: o agente roda na arvore viva, entao leitura nao pode virar edicao
    partes.push('- This task is read-only: do not create, edit or delete files. If it asks for a change, stop and say in `pendente` that it needs to run again with "edita": true.')
  }
  return partes.join('\n')
}

// parallel() troca a excecao por null e perde o porque: a excecao e pega aqui, por tarefa, com a mensagem.
// agent() devolve null quando o usuario pula o agente ou ele morre por erro de API depois das tentativas.
// A7-27 (D735): o motivo diz o porque e o passo seguinte. A7-57: sem o jargao "API error".
const SEM_RESPOSTA = 'the agent was skipped, or the model service failed on every retry, so there is no answer; ' +
  'run this task again if you still need it'
// A7-55: um stack trace enorme nao incha o resultado; o corte e por caractere.
const MAX_CAUSA = 300
function cortar(texto) {
  const c = [...texto]
  return c.length > MAX_CAUSA ? c.slice(0, MAX_CAUSA).join('') + '...' : texto
}
// A7-71: throw null, throw undefined e new Error('') sao "sem mensagem" (antes viravam 'null', 'undefined' e 'Error').
function mensagemDoErro(e) {
  if (e == null) return ''
  return typeof e === 'object' && typeof e.message === 'string' ? e.message : String(e)
}
// Quem so le abre no agente leve do plugin (agents/reader.md: sem CLAUDE.md, sem lista de skills, sem Edit/Write);
// o agente padrao abria com ~56 mil tokens por tarefa. Quem edita segue no padrao, com as regras do projeto.
const LEITOR = 'sworn:reader'
// o maxTurns do agents/reader.md (o script nao le disco; o teste cobra que os dois sejam iguais)
const TETO_DO_LEITOR = 15
phase('Tasks')
const saidas = await parallel(rodam.map((t) => () => agent(instrucao(t), Object.assign({
  label: 'task ' + t.n + (t.edita ? ' (edita)' : '') + (t.papel ? ' - ' + t.papel : ''),
  phase: 'Tasks',
  schema: RESULTADO,
  model: t.modelo,
  effort: t.esforco,
}, t.edita ? { isolation: 'worktree' } : { agentType: LEITOR })).catch((e) => ({ erroDoAgente: mensagemDoErro(e) }))))

function resultado(t, saida) {
  const base = { n: t.n, tarefa: t.tarefa, edita: t.edita, modelo: t.modelo }
  if (t.papel) base.papel = t.papel
  if (!saida) return Object.assign(base, { respondeu: false, motivo: SEM_RESPOSTA })
  if (saida.erroDoAgente !== undefined) {
    // A mensagem vai entre aspas, como do agente (o ponto final dela nao encosta no ';'); vazia, diz que veio vazia.
    // A7-57: o passo diz onde esta a causa: na mensagem, ou, sem ela, no registro do agente no /workflows. A7-76:
    // com mensagem que nao aponta nada, rodar de novo; se parar igual, o /workflows mostra onde parou.
    const causa = String(saida.erroDoAgente).trim()
    const cortada = cortar(causa)
    const parou = 'the agent stopped on an error (' + JSON.stringify(cortada) + '); '
    // #81: o leitor cortado no teto de turnos chega so com este erro, que nao fala do teto
    if (!t.edita && /without calling StructuredOutput/i.test(cortada)) {
      return Object.assign(base, { respondeu: false, motivo: parou + 'most likely the reader hit its limit of ' +
        TETO_DO_LEITOR + ' turns, which ends with not even a partial result: split the task into smaller ones (fewer ' +
        'files each) and run them again' })
    }
    return Object.assign(base, { respondeu: false, motivo: causa.length
      ? parou + 'fix the cause if the message names one, ' +
        'then run this task again; if it stops the same way, open /workflows, which lists each agent run, to see ' +
        'where it stopped'
      : 'the agent stopped on an error with no message; open /workflows, which lists each agent run, to see where it ' +
        'stopped, then run this task again' })
  }
  const r = Object.assign(base, { respondeu: true }, saida)
  const alheios = foraDoDono(t, saida)
  if (alheios.length) r.foraDoDono = alheios
  return r
}

// O agente roda na copia isolada e pode devolver o caminho absoluto dela: a raiz da worktree sai; o relativo vale
// inteiro, e so o absoluto de outra copia vale pelo fim.
function foraDoDono(t, saida) {
  if (!t.donoDe || !Array.isArray(saida.arquivos)) return []
  const meus = t.donoDe.map((d) => d.toLowerCase())
  return saida.arquivos.filter((a) => {
    const c = caminho(String(a)).toLowerCase().replace(/^.*\/\.claude\/worktrees\/[^/]+\//, '')
    const absoluto = /^([a-z]:)?\//.test(c)
    return !meus.some((d) => c === d || (absoluto && c.endsWith('/' + d)))
  })
}

// H9-5 (D881): os obstaculos de todas as tarefas num lugar so, para quem chamou passar adiante no proximo briefing
// "None", "nenhum", "n/a" e "-" sao o agente dizendo que nao houve obstaculo: nao viram aviso para o proximo briefing
const SEM_OBSTACULO = /^(none|nenhum|nenhuma|nada|n\/?a|-+)\.?$/i
const obstaculos = rodam.map((t, i) => ({ n: t.n, saida: saidas[i] }))
  .filter((o) => o.saida && typeof o.saida.obstaculos === 'string' && o.saida.obstaculos.trim() &&
    !SEM_OBSTACULO.test(o.saida.obstaculos.trim()))
  .map((o) => {
    return { n: o.n, obstaculos: cortar(o.saida.obstaculos.trim()) }
  })

const resultados = rodam.map((t, i) => resultado(t, saidas[i]))
// #81: rodar nao e responder
const mudas = resultados.filter((r) => !r.respondeu).map((r) => r.n)
if (mudas.length) {
  log('parallel: ' + mudas.length + ' of ' + rodam.length + ' task(s) came back with NO result: ' + mudas.join(', ') +
    '. Each `motivo` says why.')
}

return {
  aviso: 'an agent result is a claim: check the critical part at the source before calling it done' +
    (obstaculos.length ? '; pass each of `obstaculos` on in the briefing of the next agent that does the same kind of task' : ''),
  obstaculos,
  rodaram: rodam.length,
  responderam: rodam.length - mudas.length,
  semResultado: mudas.length,
  naoRodaram: fora.map((t) => ({ n: t.n, tarefa: t.tarefa })),
  resultados,
}
