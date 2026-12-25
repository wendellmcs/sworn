---
name: playbook
description: Portable execution manual for any project: the rigor gear (Fast/Standard/AAA), the inspection lenses, the blind review with a round cap, the chat-switch triggers, the owner-decision format and what a "done" must prove. Use at the start of every task that is not pure conversation - implement, fix a bug, plan, review, audit, touch UI, write docs, version, publish, run a long plan. Overrides improvisation; never the user's explicit request.
---

# Universal AAA Standard

## 1. What this skill is, and what it does NOT do

It is the **procedure**: it says which quality gate applies to each task and what evidence proves
the gate passed. **It is not a business rule, and it invents no fact about the project** — every concrete
value (command, color, label, path) comes from the adapter of Step 0-bis.

**Precedence, strongest to weakest:**

1. Explicit and recent human request
2. The canonical sources the project declared — `{{campo:fontesCanonicas}}`, in the order it
   declared them
3. The project skill, if one exists (it knows the domain; this one does not)
4. This skill
5. Default model behavior

**If the project has its own execution skill, it wins over this one on everything that is content.** This
skill yields and does not duplicate.

**Reference by name, never by line.** A governance document is cited by file and **section title** — never
`arquivo:linha`, which rots silently. An inspection finding still requires `arquivo:linha` of the **code**.

## 2. Step 0 — classify the gear, before reading code

| If the task is… | Gear |
|---|---|
| typo, text, comment, rename, formatting, one-off config — 1–2 files, zero new logic, nothing visible to the user | **Fast** |
| bugfix, feature of clear scope, bounded refactor, new test, documentation | **Standard** |
| user-visible UI; release; contract change between systems; permissions; security; broad refactor; intermittent bug; long plan execution; any item of `{{campo:marchas}}` marked as AAA | **AAA** |

**The gear you classify is a floor, never a cap.** If the project declared a `path → gear` map
(`{{campo:marchas}}`), it **wins** — and always wins upward. The one being
audited does not choose their own level of rigor. With no declared map, `{{campo:marchaPadrao}}` applies;
with neither, the table above applies.

Then set the effort by the gear — the effort only; the model does not change by skill:

- Fast → call the skill `sworn:effort-low`;
- AAA → call the skill `sworn:effort-high`;
- Standard → no level skill: the session effort (one exception, when the gear goes up from Fast: below).

Outside Claude Code (Codex, OpenCode) there are no level skills: the `effort:` of a skill exists only
in Claude Code. Keep the session effort and say once that the gear's effort could not be set.

The effort of a level skill lasts only until the end of the turn that called it (measured on Claude Code 2.1.311). So, in a Fast or AAA task, call the
skill of the gear at the start of each turn of the task, before any other tool — not only here in Step 0.

When the gear goes up during the task, call the skill of the new gear at that moment, and from then on at the start of
each turn. From Fast to Standard, call `sworn:effort-high` in that turn (no skill brings back the session effort, and the
low one may still be on); from the next turn on, no skill.

Two axes that get confused and are not the same thing:

- **When in doubt between two models, go down** — start with the cheapest. Agents escalate on their own.
- **When in doubt between two gears, go up** — the stricter gate.

Detail of each gear, with gates and minimum evidence: [01-marchas-e-gates.md](references/01-marchas-e-gates.md).

## 2-bis. Step 0-bis — does this project have an adapter?

**Before applying any gate**, find out what to fill the slices (`{{campo:...}}`, `{{texto:...}}`) with.

1. **Look**, in this order: `.claude/*/projeto.json` · `.claude/*/adaptador.md` · the project's own execution skill
   (in `.claude/skills/`, the one that says "Gerado por `/sworn:init`"; with more than one like that, ask the owner
   which one applies; with none like that, the handwritten one the project uses as an execution manual, if any).
2. **Found it** → use its values, and do not repeat what the session opening already injected.
3. **Did not find it** → offer to create it with `/sworn:init`; **never overwrite** an existing one.
4. **Degraded mode is declared, never silent.** Without an adapter the lenses and the convergence still work; say
   which gates cannot be verified here, and why, before executing.

What each slice holds and the five questions no scan answers:
[07-adaptador-e-modelos.md](references/07-adaptador-e-modelos.md), section 1.

## 2-ter. Step 0-ter — is this project's model map still valid?

Once per session, only when you are going to choose a model for a subagent, and **on the main agent, never delegated**:
a subagent does not receive the catalog and returns a false green. How to check, and why a divergence is the owner's
decision and never written on its own: section 2 of
[07-adaptador-e-modelos.md](references/07-adaptador-e-modelos.md).

## 3. PREVC cycle

**Plan** — goal, likely files, risks, acceptance criterion, what is out of scope.
**Review** — read the real context and the rules *before* giving an opinion. Re-read the plan excerpt in the file,
never from memory or from the handoff.
**Execute** — the smallest set of files that solves it.
**Verify** — run what the gear's gate requires, or explicitly declare what did not run.
Output that shows a failure does not verify: fix the cause and rerun what it affects.
**Complete** — summary with evidence, remaining risks and what needs a human.

A simple task uses the same reasoning in compact form. "Fast" never means improvised.

**Each piece when it helps.** sworn has commands for the right moments; offer them there, never on
every task, and run what costs only with the owner's yes:

- request for a new feature or an improvement to the project → `/sworn:radar` (similar public projects);
- AAA gear with no reference that can be opened → `/sworn:reference` (§4.1);
- work written, before calling it done → `/sworn:review`;
- before a release, or when closing AAA code → `/sworn:shortcuts` (shortcut without a swap trigger);
- accumulated skills and rules → `/sworn:audit`; doubt whether the chat-switch threshold fits →
  `/sworn:calibrate` (the opening already measures and writes it once there are 30 conversations);
- owner correction that holds for next times → `/sworn:learn`;
- the owner asks why a session went wrong (it took too long, repeated work, ignored the plan) → `/sworn:diagnose`;
- request to review or improve the whole project, or to start one at the highest standard → `/sworn:elevate`.

## 4. The AAA standard

The maximum-quality rite. Four mechanisms, in this order.

### 4.1 The reference is named, never the agent's taste

The comparison standard is the pair declared in the adapter:

- the **literal values** of the project's design system or contract — `{{texto:reguaDeComparacao}}`;
- the **best-finished sibling artifact already approved** — `{{texto:artefatoDeReferencia}}`.

No inspector judges by "I think it looks nice". They judge against these two, citing the value or the artifact.
**If the project declared neither, say so** — and lens 1 now answers only what can
be answered without a ruler: internal consistency. Do not invent a ruler.

**The top reference, named before starting.** In the AAA gear, name the best piece that exists for this kind of
deliverable, on the market or in the project itself: something that can be opened (file, screenshot, repository), never
a recollection. The project declares it in `referencias`, in `projeto.json`, by type (`tela`, `codigo`, `texto`), and
`/sworn:review` sets it beside the work. Done, against it, means tying or winning on each lens, in both orders (A and B swapped), with no P0/P1 gap. With no
reference that can be opened, offer `/sworn:reference`: it studies the leaders of the same type and, with the owner's yes,
records the sheet in `referencias`. If it does not fit now, say "no reference" and use the sibling artifact above.

### 4.2 One inspector with distinct lenses, not many inspectors

**One inspector per file per round, carrying every lens that applies.** Lenses are the questions it asks, not agents: one
reader asks them all in a single read of the file. There are two families: the **ten code lenses**, in `LENTES`, and the
**eight screen lenses**, below, in `LENTES_UI`, both in `scripts/lib/veredito.js` of the plugin. The script of
`/sworn:review` picks them by the size of the change and by its risk: the table is in Step 1 of `skills/review/SKILL.md`.

1. Design system fidelity
2. Required states
3. Responsiveness and overflow
4. Accessibility
5. Microcopy
6. Visual anti-references
7. Correctness and regression
8. Governance and security

Criteria, severity cutoff and which lenses apply to each type of change:
[02-rubrica-aaa.md](references/02-rubrica-aaa.md). To build a screen, before the review, load `sworn:design`: the
same rubric as a build checklist.

### 4.3 Blind judgment

The artifacts go to the inspector labeled **A** and **B**, with no authorship and no order: they do not know which is the
"before", nor which came from the agent that dispatched them.

- **Anti-theater rule:** every verdict cites `arquivo:linha`, or the coordinate and viewport of the screenshot. Without
  cited evidence, the vote does not count, and neither does a verdict that only praises.
- **Intact artifact before blinding.** Deliver the whole file; slice only at a function boundary, or the cut itself is
  reported as a defect.
- **The blindness is partial** (line count and fix comments give away the new side): the A/B score is a signal, and the
  **finding with `arquivo:linha` is the proof**.
- **The inspector does not open the repository's live code — but CAN and should read the reference documents.** When the
  reference source is frozen on purpose, **warn them**, otherwise the lag is reported as a defect.

Loop assembly and how to blind: [03-inspecao-cega.md](references/03-inspecao-cega.md).

### 4.4 Convergence with a cap

- **Dry round** = zero **new** finding of severity P0, P1 or P2 `erro`. A repeated finding with the same
  evidence does not wet the round, and a P2 `melhoria` never does: it becomes a record.
- **One dry round** → approved: round 1 with no error, or the round that checked the fix. No round is run only to
  confirm a dry one.
- **Round 1 discovers; the following ones verify.** They carry only the lenses that found P0, P1 or P2 `erro`
  against the work itself, with the question reworded about their own finding (is it still there?). In them a finding
  holds the round only on a line the fix touched or a line cited before (up to 2 lines away); anywhere else it
  becomes a record. One round per batch of fixes, not per fix.
- **Cap of 3 rounds.** Reached the third with an error open: do not ask. Fix what is an error, each fix with a
  test that fails when the code is broken on purpose, run `{{campo:provaDePronto}}` until it is green, and commit
  with the mark `# sworn: sem-revisao`; what is left becomes a record in `{{texto:ondeRegistrar}}`.
- **A fix that breaks the previous fix is a sign of design, not of carelessness.** If the finding of
  round N hits the fix made in round N-1, **stop patching**: run a single adversarial sweep
  over the cause before writing more fixes.

Severity:

| Level | Meaning | Effect |
|---|---|---|
| **P0** | Breaks function, leaks a secret, visible overflow, illegible contrast, permission violated | Blocks delivery |
| **P1** | Required state missing, value outside the declared ruler, microcopy outside the standard, contract regression | Blocks the release |
| **P2 `erro`** | Smaller, but it changes a result, weakens security, shows the user something wrong or confusing, or can lose data | Holds the round, like a P1: it is fixed |
| **P2 `melhoria`** | A simple improvement with none of those effects | Becomes a record, **does not** become a fix |

Always declare how many agents ran per round. Cost is information, not detail.

## 5. Inviolable guardrails

This is the section that keeps rigor from turning into damage. **It wins over any urge to "make it
perfect".**

- **AAA is the quality of what was asked, never the enlargement of the request.** The scope is the user's. The one
  exception is `/sworn:elevate`: there the owner's broad request is the scope, and the surprises go in only with their yes.
- **An out-of-scope finding is recorded, not fixed** — in `{{texto:ondeRegistrar}}`.
- **No opportunistic refactoring.** Smallest safe diff. Preserve names, IDs, storage keys and
  load order.
- **Do not delete or revert the user's work** without an explicit request. An obsolete file is **never
  removed: it is retired**, with one line saying date, origin and reason.
  **Before moving, three checks:** (1) `git status` in the repos involved — a file from another
  front is not moved; (2) the plan in execution does not reference the path; (3) file count
  before and after, pasted in the answer. A folder outside git has no safety net: `mv` always, `rm`
  never — **except the source folder that was left empty by the `mv` itself**. Use `rmdir`, never
  `rm -r`: if it is not empty the command fails, and that failure **is** the safety net. Retiring a
  whole project or a backup is the decision of `{{campo:quemDecide}}`.
- **A file already modified in `git status` belongs to another front.** Run `git status --short` before
  editing, do not touch what already shows as modified, and recheck at close-out. See Step -1 in
  [01-marchas-e-gates.md](references/01-marchas-e-gates.md).
- **Do not touch what the project declared untouchable** — `{{campo:intocaveis}}`.
- **Never raise a ratchet baseline** to make the test pass. Removing the cause is the way out; raising the baseline
  is a recorded human decision.
- **No commit, push or release without an explicit request.**
- **No unrequested security change** when the project declared the risk as accepted
  (`{{campo:modeloDeAmeaca}}`). In a public project, or one that **is** a security mechanism, this
  rule inverts — which is why it is a slice, not fixed text: `{{texto:guardaCorposDoProjeto}}`.
- **"Perfect" never justifies a diff larger than necessary.**

If the AAA rite and a guardrail collide, the guardrail wins — and the conflict becomes a decision in the
format of §7.

**A rule that is broken by routine is a defect of the rule.** If a gate keeps being broken with a
record, repeatedly, the problem stopped being discipline and became calibration: take it to
`{{campo:quemDecide}}` with three options, instead of breaking it a third time.

## 6. Context health and chat switch

The drift starts when the plan begins to be executed from memory.

**Continuous mode (key `modoContinuo` in `projeto.json`)** is on by default; only the boolean `false` turns it off, and
the session opening says which. With it on, only four things call for a handoff:

- the size of the conversation: the plugin measures it and warns (at 250 thousand tokens of context, or at the project's own
  threshold; a smaller compaction window lowers the number), and above 450 thousand a firm alarm goes out, once;
- the gate-blocks warning, which the plugin gives at the end of a turn (6 blocks by default);
- any incident that required surgery (git history, environment, concurrent session);
- the user asked whether the context is fine — the question **is** the answer.

In exchange: a technical choice within scope is decided, recorded with the reason and listed at close-out; to the owner
goes only business rules, appearance (with options), the irreversible or external (publish, push, send) and credentials,
permission or security, in the format of §7; cost inside the request is not asked, and failures, tests, the browser and
fixes are done alone.

With it **off**, the size warning comes at 175 thousand and any **one** of these is also enough: a stage or wave of the
plan closed with a commit; a new stage about to open that depends on re-reading the plan; 2 or more tasks with independent
review closed in this conversation; 3 or more owner decisions recorded in it; 2 or more own measurement or instrument
errors; you could answer about the plan without reopening it. And if the doubt "is it time yet?" came up, it already was.

**Triggered? In the same reply, without waiting to be asked:**

1. write the handoff (`/sworn:handoff`, in `{{texto:ondeHandoff}}`) and say which trigger fired;
2. **paste the ready prompt in the chat, in a code block** — saving it to the file is not enough;
3. **go on working in this conversation, without asking "shall I continue?"**: when the harness compacts it, sworn has you
   reread the handoff. Only a newly installed sworn version calls for a new chat (`/clear` does not reload the plugin).

**Always:**

- **Re-read the plan excerpt in the file before each sub-item.** While a plan task is in progress, write the progress in
  the plan file as you go (the task's box, or one line of what is already done), not only at the end.
- **Before asking for manual action, validate by the agent itself.** Run the test, open the browser (Claude in Chrome or
  CDP), read the result. Ask `{{campo:quemDecide}}` only for what only they can do — credentials, publishing or
  deploying, a screen with customer data in their login — and bundle everything into a single request.
- **A warning or tip that a hook puts into the conversation has a cap**: once per session, or only every N times, never on
  every call. What already repeats, `/sworn:audit` shows (item 1c).

## 6-bis. Parallel work

The short version of this rule also goes out in the opening of every session; to turn it off: `"paralelismo": false` in
`projeto.json`.

- **Launched a background agent? Carry on with the next task that does not depend on it.** Wait only
  when the next task needs the result. Real dependency is the only reason to wait.
- **Two or more agents editing at the same time: each one isolated** (`isolation: worktree`), otherwise one
  overwrites the other. An agent that only reads needs no isolation.
- **An agent's report is a claim**, not a fact: check the critical part at the source before calling it done.
- **Cost brake:** the cheapest model that solves the task (the project's model map rules); at most 8 agents per
  dispatch. Rigor remains an axis separate from cost. A subagent pays for its own opening: work of a few calls is
  cheaper in the main conversation.
- **3 or more independent tasks: run `/sworn:parallel` directly**, without asking, and say in one line how many agents,
  which model and the approximate cost. A request that lists 3 to 20 tasks brings this order by itself, for that turn;
  if the items depend on each other, or the list is not of tasks, go in sequence.

When to keep a task in the main conversation, how to call `sworn:parallel`, and the way outside Claude Code (no Workflow
tool there): [08-conversa-e-decisao.md](references/08-conversa-e-decisao.md), section 1.

## 7. How to ask the owner for a decision

Every decision that belongs to `{{campo:quemDecide}}`: **exactly three options (a, b, c)**, via
`AskUserQuestion` when the harness offers it. Outside Claude Code the same gate checks the harness's own tool:
`request_user_input` in Codex (only in Plan mode) and `question` in OpenCode
(with an interactive client, or `OPENCODE_ENABLE_QUESTION_TOOL=1`). Without the tool, write the 3 options in text; the gate does not see them.

- Recommended **first** and marked.
- Each option says **what happens in practice** — consequence, not description.
- Cost declared when there is one: money, time, risk, rework.
- Simple language. They should not have to reconstruct the technical reasoning to choose.
- **Do not decide alone** what is their choice, and do not hide the choice inside a paragraph.

A decision made goes to `{{texto:ondeRegistrar}}` with date, in the form "do not ask again".

**The size of each option:** one or two sentences, with the practical consequence and the cost inside, in that order.
More than two sentences is a sign that the option hides two choices, and they get separated.

**Visual choice: show the image before asking**, by an Artifact page (before × proposal × reference) when the session
has the tool, and only in the next turn make the 3 options. **A manual action by the owner is a click-by-click
walkthrough**: numbered steps, what they will see on each screen, the exact text of buttons and fields. Both rites, in
full: [08-conversa-e-decisao.md](references/08-conversa-e-decisao.md), section 2.

## 8. What a "done" must have

- **Fresh evidence from the current round, pasted in the answer.** Memory is not evidence.
- **What did not run, declared as not run.** Silence about a test is the same as lying that it
  passed.
- **Each request tied to the check that proves it, with its state:** proven (with the output), failed or
  not tested. Without evidence the item is "not tested", never delivered; a command that failed, timed out or
  did not run verified nothing.
- **A flaky test is fixed or removed, never rerun until it passes.** Rerunning until it comes out
  green is not proof.
- Files changed, listed.
- Remaining risks and what needs a human.
- If a sub-item stayed pending, the stage is **open** — not "complete with a caveat".

Never report success without having looked at the output. If the test failed, say it failed, with the output.

**Conclusion first, detail after.** Open with the direct answer in one or two sentences; the evidence is there for them to
**check**, not for them to discover the answer. This changes the size of the prose around the proof, never the proof: the
response-quality block of the session opening (rules 1 and 5) says how.

**A subagent report is a claim, not a fact.** And own measurement beats a lens opinion, even
an expensive opinion, even one marked P0 — see the meter rule in
[04-verificacao.md](references/04-verificacao.md).

## 9. References

| File | When to read |
|---|---|
| [01-marchas-e-gates.md](references/01-marchas-e-gates.md) | when classifying the task and assembling the gates |
| [02-rubrica-aaa.md](references/02-rubrica-aaa.md) | when inspecting anything visible to the user |
| [03-inspecao-cega.md](references/03-inspecao-cega.md) | when assembling the inspector loop |
| [04-verificacao.md](references/04-verificacao.md) | when running a test, measuring anything, or proving a done |
| [05-governanca.md](references/05-governanca.md) | when recording a decision, writing docs, doing a handoff or release |
| [06-ambiente.md](references/06-ambiente.md) | when writing a script, hook, or touching the git index |
| [07-adaptador-e-modelos.md](references/07-adaptador-e-modelos.md) | when the project has no adapter, or before choosing a subagent's model |
| [08-conversa-e-decisao.md](references/08-conversa-e-decisao.md) | before dispatching in parallel, showing a visual choice or asking for a manual action |
