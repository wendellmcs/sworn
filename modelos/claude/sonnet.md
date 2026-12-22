# Claude Sonnet - usage guide
model: claude-sonnet-5-6
source: https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-sonnet-5-6.md | read 2026-12-21 | fingerprint 927764803afd64ad
source: https://platform.claude.com/docs/en/models/sonnet-5-6/whats-new-sonnet-5-6.md | read 2026-12-21 | fingerprint 0211fa4c49364ff2
source: https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-sonnet-5-5.md | read 2026-12-21 | fingerprint b639c2aa671dd47e

## What it is for
- Pick it for well-scoped coding, agent and enterprise work, where speed counts as much as intelligence. [1]
- More thorough than Sonnet 5.5, and around 10 percent dearer at default levels in Claude Code. [2] [3]

## Recommended effort
- Start at medium, the default; Sonnet 5.5 defaulted to high. [4]
- When cost comes first, try low: it often still beats Sonnet 5.5. [5]
- Lower levels also check their work less. [6]
- Try max last: many more tokens, not always a better result. [7]

## What to ask
- Coding changes with a clear scope. [1]
- Research with a limit: a few searches at a time, and the answer once each part has a good source. [8]

## How to ask
- When you change code that can be run, built, or type-checked, run a real check that exercises the change before reporting it done. [9]
- Finish the whole task before you reply. If a detail is unclear, choose the most sensible option, keep going, and say what you chose. [10]
- Stop to ask only before a step that is risky or hard to undo and that the user has not approved. [11]
- Make the smallest change that fully does what was asked; suggest anything else instead of doing it. [12] [13]
- If only a question was asked, answer it without changing anything. [14]
- In the report, mention every change you made and anything important that failed, that you assumed, or that you did not read or test. [15]
- State as fact only what your tool results show. [16]

## What to avoid
- Do not ask for its reasoning in the response; it can trigger refusals. [17]
- Do not reuse old formatting rules unchecked: it follows them very closely. [18]
- Do not count on file paths surviving a compaction; keep them written down. [19]
- Do not let web research run open-ended: it can make many search calls for one question. [20]

## Citations
[1] source 2: "the best combination of speed and intelligence for well-scoped coding, agent, and enterprise workloads"
[2] source 1: "works more thoroughly than Claude Sonnet 5.5 and can use more tokens on the same task"
[3] source 1: "cost around 10 percent more at default levels in Claude Code"
[4] source 2: "is high on Claude Sonnet 5.5 and medium on Claude Sonnet 5.6"
[5] source 1: "it costs less than at medium and often still gives better results than Claude Sonnet 5.5"
[6] source 1: "Lower levels use fewer tokens, but the model also checks its work less"
[7] source 1: "Try max last, because it can use many more tokens without improving the result"
[8] source 1: "Run only a few searches at a time, and write your answer once each part of the question has a good source"
[9] source 3: "When you change code that can be run, built, or type-checked, run a real check that exercises the change before reporting it done"
[10] source 1: "Finish the whole task before you reply. If a detail is unclear, choose the most sensible option, keep going, and say what you chose"
[11] source 1: "Only stop to ask before a step that is risky or hard to undo and that the user hasn't approved"
[12] source 1: "Make the smallest change that fully does what the user asked"
[13] source 1: "suggest it instead of doing it"
[14] source 1: "If they only ask a question, answer it without changing anything"
[15] source 1: "mention every change you made and anything important that failed, that you assumed, or that you didn't read or test"
[16] source 1: "Only state as fact what your tool results show"
[17] source 1: "Remove instructions that ask the model to write its reasoning in the response"
[18] source 1: "follows formatting instructions very closely"
[19] source 1: "The model can lose full file paths when a long conversation is compacted"
[20] source 1: "sometimes makes many search and fetch calls to answer one question"
