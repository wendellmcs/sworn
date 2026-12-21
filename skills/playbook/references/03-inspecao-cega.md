# Blind inspection protocol

The rite that turns "review" into a verdict with evidence.

---

## 1. Prepare the material

**Baseline (the comparison standard).** Always two elements, named in the answer:

1. the literal values of the declared ruler — `{{texto:reguaDeComparacao}}`;
2. the sibling artifact with the best finish that is **already approved** — `{{texto:artefatoDeReferencia}}`.

If the project declared neither, **tell the inspector so**. It then judges internal consistency, and
the verdict comes out marked "no external ruler". An inspector with no baseline that doesn't know it
has none invents one, and its baseline is never yours.

**Artifacts.** For a visual change, generate the images per viewport before and after. For a code
change, the diff and the touched files.

### Artifact integrity — check BEFORE dispatching

A mutilated artifact produces an invalid verdict, and the inspector has no way to know it was
mutilated. It reports the cut as if it were a code defect, and its vote contaminates the whole round.

**Rule: hand over the whole file.** Comparing two versions? `git show HEAD:<path>` on one side, the
file on disk on the other. No slicing. The exception is the cut that `/sworn:review` makes by itself
on small bands: it marks each gap, keeps the line numbers and warns the inspector.

**If you need to slice** — file too big, or the target is an isolated stretch — then, before
dispatching:

- the slice starts and ends on a **function boundary**, never in the middle of one;
- the **same** logical boundary on both sides (not the same line: the new version is longer, and
  cutting both at `[224..350]` decapitates the new one);
- check that every function cited in the brief is **complete** in the slice;
- tell the inspector it is a cut, and of what scope — so it reports "can't see" instead of
  "absent".

**Blinding.** Before handing over to the inspector:

- rename to `A` and `B`, with no "before"/"after", no version number, no date in the name;
- **alternate the order** between inspectors — `A` is not always the same side;
- remove from the brief any mention of authorship ("I implemented", "my change", "the new one");
- don't say which result is expected.

An inspector that knows which side is the "new" one confirms the work instead of judging it.

### What blinding does not hide

Blinding is partial, and pretending it is total leads to trusting the score too much:

- **Line count.** The side that gained code is bigger. 667 against 631 gives the game away to whoever
  notices.
- **A comment that describes the fix.** A `// isso ficava girando para sempre` says which side is the
  after. It is not a reason to remove the comment from the code — it is a reason not to trust the
  vote blindly.
- **Reading the live repository.** If the inspector opens the file on disk, it sees which variant is
  there.

### The prohibition, and the exception that makes it useful

**Explicitly forbid:** opening the repository's code files, reading the commit history, opening the
plan, handoff or decision log. Doing any of these **invalidates its verdict**.

**Explicitly allow, and tell it to use:** the reference documents that define the ruler. The
inspector needs them to judge against something other than its own taste. Forbidding everything in
bulk produces an inspector with no criteria, which is the same as a useless inspector.

**Warn when the reference source is frozen on purpose.** If the ruler is deliberately behind the
code — because a migration is under way, for example — and nobody warns, the inspector reports the
whole lag as a finding, and the round turns into noise.

Practical consequence: the A/B score is a signal, **not proof**. What counts in the verdict is the
finding with `arquivo:linha`, which stands on its own. A "MELHOR: B" with no cited finding is worth
nothing — and a well-evidenced finding is worth something even if the inspector guessed the sides.

---

## 2. Dispatch the lenses

**One inspector per file, with every lens that applies**, never copies of the same reviewer. There are two
families: the eight screen lenses, with list and criteria in [02-rubrica-aaa.md](02-rubrica-aaa.md),
and the ten code lenses of `/sworn:review`. Only the lenses that apply to the type of change — table
at the end of that file.

The inspector receives: the A/B artifacts, its lenses, the named baseline, the prohibition
and the exception from §1, and the instruction to **try to fail it**. It answers every lens, one by one, and
its default is to find a problem, not to approve.

One agent per lens is not more rigor: measured on 14 closed reviews, one inspector with all the lenses found the
same real defects as eight, for an eighth of the cost. A second agent pays only when the work to read is really
separate: another file, or the screen next to the code.

---

## 3. Verdict format

One block per lens, all in the same answer:

```
LENTE: <nome>
VEREDITO: APROVADO | REPROVADO
MELHOR: A | B | empate  (só quando há comparação lado a lado)
ACHADOS:
  - [P0|P1|P2 erro|P2 melhoria] <descrição> — evidência: <arquivo:linha> ou <viewport + coordenada do print>
```

**Two verdicts only.** There is no "approved with a caveat": a caveat is a finding. If it is a P0, P1 or P2 `erro`,
the verdict is REPROVADO; if it is a P2 `melhoria`, the verdict is APROVADO and the caveat goes in ACHADOS, where
the tally sees it.

**Anti-theater rule.** A verdict without a finding cited with evidence **does not count in the
round's tally**. Praise is not a result. If the inspector found nothing, it says what it looked for
and where it looked.

---

## 4. Convergence

- **Dry round** = no new finding of severity **P0, P1 or P2 `erro`**.
- **One dry round** → approved. The loop ends: round 1 with no error, or the round that checked the fix. A round run
  only to confirm a dry one almost never finds anything (a P0/P1 in fewer than 1 in 100 of 1,185 reviews).
- **Rounds 2 and 3 only verify**: a finding holds the round only on a line the fix touched or a line cited
  before (up to 2 lines away); anywhere else it becomes a record.
- **Cap of 3 rounds.**
- Third round with an **error open** → **do not ask**. Fix what is an error, each fix with a test that fails
  when the code is broken on purpose, run `{{campo:provaDePronto}}` until it is green, commit with the mark
  `# sworn: sem-revisao`, and record what is left in `{{texto:ondeRegistrar}}`.
- **A P2 `melhoria` never reopens a round.** It becomes a record, not a fix.

Between rounds: fix only P0, P1 and P2 `erro`, and only within the requested scope. Fixing a P2 `melhoria`
is the start of the scope creep that the guardrails forbid.

### When the fix becomes the defect

If the round N finding hits **the fix made in round N-1**, the loop stopped converging and turned
into a sequence of patches. Hard signal: it happened two rounds in a row.

**The way out is not one more round.** It is to stop fixing and run **a single adversarial sweep over
the cause** — enumerate the whole class of the defect before writing the next line of fix. A
3-round rite that becomes a 12-round one didn't discover more things: it discovered its own design,
late.

If it still doesn't close by the third round, the cap rule above applies, without asking: fix what is an
error, with its test, and record the class of the defect and what the sweep found in `{{texto:ondeRegistrar}}`.

### Narrow the following rounds

Round 1 runs **all** applicable lenses: it is the one that discovers. The following ones **verify**,
and verifying is cheaper than discovering.

**Round 2+ calls only the lenses that had a P0, P1 or P2 `erro` finding against the work itself.** A lens that only
reported a pre-existing defect, or that approved with no caveat, doesn't come back.

Order of magnitude: one agent per file per round, so 1 to 3 for a file. More than that means someone went back to one
agent per lens, or is running a round per fix: fix everything the round found, then run one round.

**Rewrite the brief of the lens that relapses.** If lens 4 found a stuck state attribute, its round 2
doesn't ask "inspect accessibility" again: it asks to **trace the attribute's lifecycle in every
execution path, with the line numbers of each set and each reset**. A specific question returns a
verifiable answer; a generic question returns the same opinion as the previous round.

**Declare the total to the user.** How many agents per round, and how many in total.

### A repeated finding does not reopen a round

A lens that restates in round 2 an **out-of-scope** finding already recorded in round 1 — same evidence, same
`arquivo:linha` — does **not** make the round wet. Without this rule the loop never converges: a finding correctly
recorded and correctly not fixed would reappear in every round and consume the cap of 3 by itself.

An error **of the work itself** that comes back the same is another matter: it is still open, and the review does not
approve while there is one.

A finding that **comes back with different evidence** is new.

---

## 5. The lens can get the measurement wrong, not just the judgment

A lens's opinion **does not beat your own measurement** — even an expensive lens, even a finding
marked P0.

An inspector that counts occurrences, measures width or asserts coverage is **measuring**, and a
lens's measurement has the same defect as any gauge: it may be counting the wrong thing. Before
accepting a number that comes from an opinion, reproduce the number. If it diverges, **the instrument
is the first suspect** — see the gauge rule in [04-verificacao.md](04-verificacao.md).

This is not distrust of the model: it is the same rule that applies to any new tool.

---

## 6. What to report to the user

- how many rounds ran and why it stopped (dry round / cap reached);
- **how many agents ran per round** — cost is information;
- P0, P1 and P2 `erro` findings fixed, with the diff;
- P2 `melhoria` findings recorded, with the path of the record;
- what was **not** inspected and why.

---

## 7. No script available

The rite doesn't depend on `/sworn:review`. Mandatory fallback: dispatch one subagent per file, with every lens that
applies, use the same blinding and convergence rules by hand, and **record that the loop ran in manual mode**.

If the harness forbids subagents without an explicit request, that is **not** the skill forbidding —
it is the environment. In that case: ask for authorization, or declare the loop **not run**. Never
declare approved a rite that didn't happen.
