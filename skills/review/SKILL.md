---
name: review
description: Blind A/B review of a changed file. Labels the two sides without authorship, sends one inspector with every lens and a default of reject, and tallies by script with a cap of 3 rounds. Use when the work is written and before calling it done.
argument-hint: "<path of the changed file>"
---

# `/sworn:review` — the blind review

Original failure: **I am optimistic when judging my own code.** When I review what I wrote, I re-derive the reasoning
that produced it, and the reasoning that produced the bug reproduces the bug.

**The cost rule: one inspector per file per round, with every lens.** It reads the file once and costs about the same
as each of the eight that one-per-lens used to send (measured on 14 closed reviews). Never add inspectors "to be safe".

**Review once, at the end.** Finish the change, see its test fail and pass, run the mutation, then review. Each round
over half-done work is paid again.

## Step 1 — prepare the blind package

    node "${CLAUDE_PLUGIN_ROOT}/scripts/preparar-revisao.js" --arquivo '<path>' [--completa]

One file at a time: each has its own base, its own rounds and its own cap of 3. The script writes `A.txt`, `B.txt`, the
briefing and `mapa.json` in `.claude/sworn/revisao/<file>/<round>/`. Use the paths of the output, don't rebuild them.

**You don't open `mapa.json`, `detector.json` or `inventario.json`, and no inspector receives their path**: they tell
the two sides apart. Don't slice the file by hand either: when the change is small the script already cut the excerpt
(`trecho` in the output; `[fora do trecho: linhas a-b]` marks each gap).

The output brings `faixa`, the size band of the change, and `lentes`, what the inspector looks for:

| `faixa` | When | Lenses |
|---|---|---|
| `uma` | up to 3 changed lines: only a comment, a number or a short phrase | **1**: `correcao` |
| `duas` | up to 40 lines of logic, with a red test and mutation already run | **2**: `correcao` and `borda` |
| `texto` | text the model reads as instructions (skill, agent, rule, prompt, `CLAUDE.md`) or the README, more than 3 lines | **2**: `correcao` and `microcopy` |
| `doc` | any other text (changelog, guide, docs), more than 3 lines: the facts against the code | **1**: `correcao` |
| `completa` | new file, more than 40 lines of logic, style, equal to HEAD or unmeasured | chosen by risk, in `scripts/lib/veredito.js` |

The script measures lines, not meaning. **You can move up a band, never down**, with `--completa`: 3 lines that change
logic, `duas` with no red test and mutation, or a change that builds a screen. More lenses cost almost nothing: it is
still one inspector (two with code and screen together). A round already prepared without a verdict is redone with `--completa --refazer`.

Cases that need more than this (read the section in [references/details.md](references/details.md) only when it applies):

- **the change touches a screen**: `--tela-depois <url>` and `--tela-antes <url>` (photos of each side), and
  `conferir-tela.js` against a reference page;
- **the inspector cannot run isolated**, or a screen change has no photos: `--degradado "<reason>"`;
- **the output brings `referencia`, `semPedido`, `semRegua`, `arquivada` or `herdados`**.

## Step 2 — dispatch

Dispatch one `sworn:inspector` for each item of `despachos`, with its `prompt` **copied untouched**. It is one item
(two with code and screen together). The whole briefing (lenses, ruler, contract, photos, what to check in a later
round) is already in the file the prompt names: write nothing on top of it (the one exception: the lines of
Step 2 of `/sworn:review-plan`), and don't read it into this conversation.

**With a reference** the cost doubles: `despachos` also brings the 2nd pass (`"passada": 2`, A and B swapped, against
`R.txt`). Dispatch both passes in the same burst.

Outside Claude Code the agent is `sworn-inspector`: `spawn_agent` with `agent_type` in Codex (then `wait_agent`),
`agent` in Qwen Code (load it with `tool_search` first), `task` with `subagent_type` in OpenCode. agy and dsh have only
the default agent: put the body of `agents/inspector.md` before the prompt.

**The hook writes** the verdict (`scripts/gravar-veredito.js`): it splits the answer into one file per lens in
`vereditos/`, and never overwrites. What it warns it did not write, write by hand with the JSON the inspector returned.
If the scope gate denies that `Write`, add `.claude/sworn/revisao/**` to "Dentro" of the scope in force and take the line
out when the review closes. If that scope belongs to another task or session, ask its owner first; if the edit is denied
too, stop and tell the owner which verdicts were left out. Never go around the gate through the shell.

**Tell the user how many agents ran.** Cost is their information, not your detail.

## Step 3 — tally by script, never by judgment

    node "${CLAUDE_PLUGIN_ROOT}/scripts/apurar-ronda.js" --arquivo '<path>'

The script decides whether the round was dry, not you. What each field asks of you:

- `achadosNovosP0P1`: the errors that hold the round, a P0, P1 or P2 `erro` on the new side. Fix each one, or refute it (below).
- `pendentes` (a suspicion, with the missing fact in `falta`) and `trechoNaoConfere`/`vereditosDescartados` (the quoted
  text is not in the file, or the format is wrong): they do not hold the round. Read both lists and check each at the
  source; one that proves real gets fixed like any P1, and the fix needs a round: prepare the next one even if this one
  approved.
- `registros`: a P2 `melhoria`, a `linha nova` in a later round, or a finding outside the change. They need no fix: copy
  them to the record of the plan in the close-out.
- `achadosDoLadoAntigo`: what already existed. Information.
- `achadosAindaAbertos`: an error that came back the same. The review does not approve while there is one.
- `eixos`: show the code standard (`padrao`) and the fidelity to the request (`pedido`) apart, never as one score.
- `detector`, `inventario`, `telas`, `referencia`: see [references/details.md](references/details.md).

**Every confirmed P2 says its `tipo`.** When a verdict is refused for a missing one, complete the field yourself with
`"erro"`, the value that holds the round. Never write `"melhoria"` yourself: that mark is the inspector's. Any other
`ERRO` says what is missing: dispatch the same prompt again, or fix the file it names.

**Refuting a finding.** In `refutados.json`, in the `base` folder of the output of Step 1:

    [{ "ronda": 1, "lente": "borda", "arquivo": "B.txt", "linha": 471, "severidade": "P1",
       "prova": "<why, citing file:line of the repository>", "simbolo": "<text on that line>" }]

The script checks the proof (`simbolo` on the cited line; or `comando`, when the proof is a command you ran). A finding
of the 2nd pass adds `"passada": 2`. A P2 outside the request adds `foraDoPedido` with the reason: `prova` stays, `simbolo` and `comando` are not needed.
**A P0/P1 of the new side also needs one `sworn:refuter`**, and the finding stays unless it answers `refutado`. Its
briefing is in [references/details.md](references/details.md). When fixing is cheaper than refuting, fix.

## Step 4 — following rounds

Fix what the round found, run the tests, and run Step 1 again: the new `despachos` already carries the previous
defects and the lines the fix changed, only with the lenses that found something.

- **Round 1 discovers; the following ones verify.** A finding holds a later round only on a line the fix changed or a
  line cited before (up to 2 lines away); anywhere else it goes to `registros`.
- **An open P2 `erro` holds the review, like a P1; a P2 `melhoria` never does.** Fix it or refute it, never in silence.
- Fix everything the round found before preparing the next one: one round per batch of fixes, not per fix.

## Step 5 — stopping

**One dry round approves**: round 1 with no error on the new side, or the round that checked the fix. No round is run
"to confirm" a dry one: in 1,185 reviews that did it, the second round found a P0/P1 in fewer than 1 in 100.
With a reference, it can only approve when every lens ties or beats the reference in both orders, with no P0/P1 gap
(`referencia.pronta`). A base with no band in `mapa.json` (an old version) still needs two dry rounds.

Three possible outcomes:

| `motivo` | What you do |
|---|---|
| `aprovado` | Close: how many agents, how many rounds, and `registros` copied to the record of the plan |
| cap of 3 rounds with P0, P1 or P2 `erro` open, or the reference not reached | **Do not ask, and do not open a new review.** Fix what is an error, each fix with a test that fails when the code is broken on purpose. Run the whole suite and wait for green. Then commit with `# sworn: sem-revisao` at the end of the command, and write what stays open in the record of the plan |
| `ronda N chama...` | Fix and go back to Step 1 |

Optional at the cap, once per review: `preparar-revisao.js --arquivo <file> --conferencia` sends one inspector to
check only the open findings, by `id`; the tally approves when all are fixed.

Preparing again a file whose review closed starts a new one; the old goes to `.claude/sworn/revisao-fechada/`.

## Step 5b — the change as a whole

When 2 or more code files of the change are approved, one more inspector reads the changed parts of all of them
together, with one lens, `contrato`: a defect between files (a caller that did not follow a new signature) is in no
per-file package. From the project root:

    node "${CLAUDE_PLUGIN_ROOT}/scripts/conjunto.js" --preparar <file> <file> [...]

Dispatch one `sworn:inspector` with the `prompt` it prints, exactly as printed, then run the same command with
`--apurar`. A finding is fixed and the pair runs again, up to 3 rounds, with the same cap as Step 5. With fewer than
2 changed files it prints `"pular": true` and there is nothing to dispatch. The close-out gate asks for this step.

## Step 6 — what was not inspected

The close-out lists **every changed file in scope that did not go through this review**, and why (cost choice,
generated file). A new file goes through with one side empty: say that in it there is no blindness. Rename with
`git mv`, or the old side comes out missing. Before a release, `/sworn:shortcuts` lists the declared shortcuts.

## What this review does not do

- **It doesn't judge whether the interface came out nice.** Without photos, the visual lens answers "does it overflow?",
  not "is it good?"; with them it sees one width and one state.
- **The blindness is partial.** Line count and a fix comment give away the new side: the A/B score is a **signal**, the
  finding with `arquivo:linha` is the **proof**.
- **It doesn't expand the request.** A P2 `erro` is fixed when it is part of what was requested; maximum quality applies
  to what was asked, never to asking for more.
