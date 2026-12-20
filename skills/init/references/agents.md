# Step 7b — filling in the project's agents

Read from Step 7b of [`SKILL.md`](../SKILL.md), only when question 6 brought agents. The commands are there.

**What is not asked again.** `nome` and `apelido` come from `projeto.json`. `escalaPara` is filled by the generator
from the order of the ladder (the rung above; on the last one, whoever decides), and an answer of yours for it is
ignored. `esforco` is not asked for a rung that question 6 saved with one: the rung's value wins.

**A rung saved without an effort:** ask it here, write it to that rung in `agentes.degraus` with `Edit`, and run the
Step 7 validator again: it must answer `OK` before you generate, so the map and the agent's file say the same. That
`Edit` needs `.claude/sworn/projeto.json` in "Dentro" of the scope: in a re-init Step 0b already declared it; in a
first init there is no scope yet, so declare it now the same way.

| Slice | What to ask |
|---|---|
| `quando` | *"In what situation should this agent be called, and in which should it not?"* |
| `papel` | What it does, in two or three lines |
| `decideSozinho` | What it resolves without asking — and where it stops |
| `naoFaz` | What it does **not** do, said now so it doesn't become a broken promise |
| `esforco` | Only for a rung saved without one. *"How much reasoning does this agent spend?"* — `low`, `medium`, `high`, `xhigh` or `max`. Independent of the model: when in doubt, go down, because without it the agent inherits the default and a search agent pays for deep reasoning to run `grep` |
| `ferramentas` | Only the ones the role needs, separated by commas (`Read, Grep`). An agent that only reads does not get a write tool |
| `maxTurns` | How many turns it may take before stopping and handing back — an integer from 1 up |

**An agent with `Edit` does not stay on the cheapest rung.** An edit that fails by text matching becomes an
escalation, and an escalation costs the whole task again.

`esforco`, `ferramentas` and `maxTurns` have their own format: the generator answers `RECUSADO` with the accepted
value. Explain to the person what was refused and ask again; do not pick a value for them.

**An agent that already exists is skipped, never overwritten.** If the output says `PULADOS` non-zero, **say which
ones**: those rungs keep the old content, including a `model:` or `effort:` that may differ from the map. The alias
check (`portao-apelido.js`) warns about the difference at dispatch and offers the fix in either direction
(`--corrigir <agente> --para arquivo` or `--para mapa`); which side is right is the owner's call.
