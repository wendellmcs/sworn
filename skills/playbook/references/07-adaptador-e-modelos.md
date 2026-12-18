# The project adapter and the model map

Read it when the project has no adapter yet, when a slice comes up empty, or before choosing a subagent's model.

---

## 1. Step 0-bis — the adapter, in full

**Before applying any gate**, find out what to fill the slices with.

1. **Look**, in this order: `.claude/*/projeto.json` · `.claude/*/adaptador.md` ·
   the project's own execution skill (in `.claude/skills/`, the one that says "Gerado por
   `/sworn:init`"; with more than one like that, ask the owner which one applies; with none like that, the
   handwritten one the project uses as an execution manual, if any — §1 applies to it the same way).
2. **Found it** → use its values. If the project re-injects a short rules file in every session,
   **do not repeat here what it already says** — repeated context is context paid for twice.
3. **Did not find it** → offer to create it, with the five questions no scan answers. Scan
   first, ask later; 3-option format of §7; **never overwrite** an existing adapter.

**The five questions** (the rest is discovered by scanning, and discovered better than by asking):

| # | Question | Fills |
|---|---|---|
| 1 | Is this project internal or public? | `{{campo:modeloDeAmeaca}}` |
| 2 | Which files really rule, and in what order? | `{{campo:fontesCanonicas}}` |
| 3 | Which command proves it is done? | `{{campo:provaDePronto}}` |
| 4 | What must not be touched? | `{{campo:intocaveis}}` |
| 5 | Who decides? | `{{campo:quemDecide}}` |

**The scan fills in on its own, without asking:** `{{campo:plataforma}}` (operating system and shell),
`{{campo:marchas}}` (the `path → gear` map) and `{{campo:marchaPadrao}}`. Asking what
is discovered by looking wastes the patience of whoever answers.

**Judgment slices**, which are not inferred from a scan and so are asked for when first used:

| Slice | What it fills |
|---|---|
| `{{texto:reguaDeComparacao}}` | the literal values to compare against |
| `{{texto:artefatoDeReferencia}}` | the best-finished piece already approved |
| `{{texto:rotulosCanonicos}}` | product names that do not change |
| `{{texto:viewports}}` | the widths the product really serves |
| `{{texto:pontoDeColapso}}` | the width at which the multi-column layout **must** collapse |
| `{{texto:antiReferencias}}` | what this product **must not** look like |
| `{{texto:guardaCorposDoProjeto}}` | guardrails that only apply here, including those that invert this skill's |
| `{{texto:sobreBloqueioAceito}}` | the false positive the owner prefers to a false negative |
| `{{texto:foraDeEscopo}}` | what never enters, by a decision already made |
| `{{texto:ondeRegistrar}}` | where out-of-scope findings and decisions made go |
| `{{texto:ondeHandoff}}` | where the handoff goes |

4. **Degraded mode is declared, never silent.** Without an adapter, this skill still runs: the lenses
   work by reading code, and convergence works the same. What it **cannot** do is
   compare against values nobody declared. **Say which gates cannot be verified here, and
   why, before executing.** The risk was never the absence of the gate — it is the silence about it.

---

## 2. Step 0-ter — the model map, in full

**This check runs on the main agent. Never delegate it to a subagent.**
It was measured: the subagent receives from the harness **its own identity**, and **not** the catalog of what
exists. A subagent that "checks" compares against nothing and returns a false green — which is worse than not
checking, because it looks checked.

1. **Read this project's map from disk, never from memory:**

       node "${CLAUDE_PLUGIN_ROOT}/scripts/portao-apelido.js" --mapa

2. **Compare it with the catalog the harness handed you in this session** — the list that arrived along
   with your instructions, not the one you remember having learned.

   ⚠️ **Do not take a model name from a project file.** This was already measured and went wrong: probes
   asked "did you receive the list?" answered yes and pasted the routing table from
   a file of the project itself. In a project whose files name models, the check lies with
   all the confidence in the world.

3. **A divergence here is a smoke detector, not a verdict.** The harness catalog is thin — families
   and identifiers, with no price and no context window — and an outdated catalog has already been measured
   **about the very model that was reading it**. What brings price and capability is a lookup of the manufacturer's
   page; what decides what the divergence means is the owner.

4. **Never write the conclusion into the configuration.** The result of a check is shown as cited
   evidence, never written on its own into `projeto.json`. Changing a nickname is the owner's decision, and goes in
   3 options with the recommended one marked.

5. **No harness catalog in this session? Say so** and carry on. Declared absence is degraded mode;
   silent absence is the hole this manual exists not to have.

**This check is an instruction, and instructions can be skipped.** The guaranteed guard of the ladder is the
gate that compares file with file and runs by itself on every dispatch. This one sees what
no gate sees — and is worth it precisely for that, even though it is not guaranteed.
