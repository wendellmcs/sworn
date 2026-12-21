---
name: elevate
description: The full review that gets the most out of the AI - each promise of the project measured as a number with cost guards, the best of its type as the bar, divergent paths, up to 5 surprises the owner approves, measured stages and an honest scoreboard. Use when the owner asks to review or improve the whole project ("every function, performance, design", "make it 10x better"), or to start a new project at the highest standard.
---

# `/sworn:elevate` — the full review, measured

The owner's broad request ("review the whole project, make it 10x better") **is** the scope here: this is the one
place where the playbook's "AAA never enlarges the request" gives way (playbook, §5). What does not give way: the
guardrails, the owner's decisions, and the proof. A 10x that nobody measured is a claim.

Three lessons from a real run of this rite on sworn itself shape every step:

- the axis of value to the user got the least effort, because it was the hardest to measure. **Start with it**;
- cost rose 22% with nobody stopping it mid-way. **Guard axes**, with a limit fixed at the start, checked every stage;
- "10x on everything" became polish of 1.1x to 2.9x. **Diverge before polishing**: three different paths per key axis.

Talk to the owner in the owner's language. Call `sworn:effort-high` at the start of every turn of this work.

## What this skill does NOT do

- It does not publish, push, remove a visible feature, loosen a lock, change the look or spend over US$ 10 on its own:
  those are the owner's (Step 0).
- It does not round a gain up, and it does not hide what got worse.
- It does not run a destructive axis command: `elevar.js` refuses it before running anything.
- It does not replace `/sworn:review`, `/sworn:reference` or `/sworn:radar`: it calls them at their moment.

## Step 0 — the mandate

Write `.sworn/elevar/<YYYY-MM-DD>/mandato.md` before reading any code:

1. the owner's words, verbatim;
2. the bar, as behavior: the reference of Step 2 is what to tie or beat, and the gain counts only on the measures fixed
   at the start. **Never make a check pass by changing the test, the lock or the measure**: a red that stays red is
   reported in the scoreboard, never hidden. (A sentence telling the AI "this project is yours, deliver the best that
   exists" was tested with and without it: it made the model change a protected test, and cost more);
3. the table of who decides. **Yours**: every technical choice inside the request, recorded as
   `Decisao: <what> - por que: <why> - custo se errado: <what breaks>`. **The owner's**: publishing or pushing, removing
   something the user sees, loosening a lock or a test, appearance, credentials, paid spend above US$ 10;
4. the two moments when the owner is asked (Step 5 and, only if needed, Step 6), bundled, never one question at a time;
5. the cost cap and the stop rule: a stage whose gain on its key axis stays under 10% ends that path.

## Step 1 — what the project promises

- Read the canonical sources (`fontesCanonicas` in `.claude/sworn/projeto.json`), the README and the adapter. Write the
  list of **promises to the user**: what the project says it does, for whom.
- Use the product as a user would before judging it: the `run` skill of Claude Code, or a screenshot of each screen.
- Read the real signals when they exist: issues, the counters in `.claude/sworn/contadores.json`, past transcripts.
- Inventory every piece (file, command, screen) with a verdict: **keep, improve, merge, remove**. A remove is the
  owner's (Step 5).

**New project:** the promises come from the owner's idea; with no code yet, the inventory is what the product needs.

## Step 2 — the top reference

With `referencias` empty in `projeto.json`, offer `/sworn:reference` (it studies the leaders of the same type). For
each promise, write the distance to the leader, with the source. A gap without a source is an opinion.

## Step 3 — axes and the starting line

Each promise becomes an **axis**: a command that prints a number, and whether more or less is better. The value to the
user comes first. A promise that does not fit a number is measured by blind A/B review against the reference.

**Guard axes are mandatory**: cost (tokens or money), suite time, code size and security, each with how much it may get
worse (`piora`, in %). Write `.sworn/elevar/<YYYY-MM-DD>/eixos.json`:

    [{ "nome": "acertos", "comando": "node bench.js", "sentido": "maior", "repeticoes": 3 },
     { "nome": "custo", "comando": "node custo.js", "sentido": "menor", "guarda": true, "piora": 10 }]

Then record the start (the commit and the median of each axis):

    node "${CLAUDE_PLUGIN_ROOT}/scripts/elevar.js" --gravar partida

## Step 4 — diverge

- For the 3 axes with the largest value times distance, write **3 different paths** each: one that deletes or
  simplifies, one that does what the leader does, one that answers "what would have to be true for 10x, not 10%?".
- A pre-mortem: "six months from now this failed. Why?" Each answer becomes a risk with its check.
- **Up to 5 surprises**: things nobody asked for that the user would love, each with its gain, its cost and the axis
  it moves. `/sworn:radar` brings ideas from similar public projects.

## Step 5 — the plan, and the owner's first moment

Order the stages by gain and risk; each step carries the command that proves it. Run `/sworn:review-plan` before the
first edit. Then ask the owner **once**, in one question: which surprises go in, which pieces come out, and anything
else that is theirs (Step 0). Each choice in the format of the playbook, §7.

## Step 6 — execute in a loop

- A red test before each change in behavior; `/sworn:parallel`, with worktrees, for independent stages.
- At the end of each stage:

      node "${CLAUDE_PLUGIN_ROOT}/scripts/elevar.js" --gravar etapa

  Exit 3 means a guard blew: stop, fix it, then go on. A path whose stage gained under 10% on its key axis is
  dropped (the stop rule of Step 0), not polished.
- `/sworn:review` at the end of each batch. The owner's second moment only if something of theirs came up (a lock to
  loosen, the look of a screen).

## Step 7 — arrival and the scoreboard

    node "${CLAUDE_PLUGIN_ROOT}/scripts/elevar.js" --gravar chegada
    node "${CLAUDE_PLUGIN_ROOT}/scripts/elevar.js" --placar

Show `placar.md` as it came out: the gain per axis, never rounded up; what got worse; what did not arrive and why.
Record the decisions where the project records them (`ondeRegistrar`).

## Step 8 — learn

What this review taught becomes a proposed rule through `/sworn:learn`. The arrival is the starting line of the next
review: keep `eixos.json`.
