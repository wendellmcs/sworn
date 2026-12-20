# Radar in maintainer mode: what only the plugin's own repository does

Read this file only at the root of the plugin's own repository (Step 1.1 of the skill). The rest of the skill still holds.

## The week's list, without the novelties card or with an old one (Step 2)

1. Read `https://github.com/trending?since=weekly` by WebFetch, asking for the literal and complete list, in the order of
   the page (`dono/repo`, total stars, stars this week). Note the time of the reading and count how many came.
2. Page that doesn't open, returns an error or comes empty: write "não consegui ler: trending — <reason>" and stop the
   search. Then tell the maintainer the next step: run the radar again later, or pass their own list of repositories,
   which is read with the same rules.

## sworn makes its own version and never takes a dependency (Step 3, owner's decision)

Stricter than the license rule: whatever the license, an adopted candidate is rewritten inside the plugin, with the gaps
the study found closed. No code copied, and no package, binary or backend of the third party that sworn installs or
calls. What the user already runs (Node, git, their browser) is the environment, not a dependency. The third-party
product is installed only to test it against sworn's version, with the owner's yes, in a temporary folder outside the
repository, and removed afterwards.

`test/sem-terceiros.test.js` fails when the plugin imports a third-party module or `package.json` declares a dependency:
remove it, and rewrite what it did inside the plugin. Each adopted idea gets a row in `ORIGENS.md`, at the repository root
(the source, what came, the file that carries it, its trigger and the mark), and the file's origin comment cites that
mark; `test/origens.test.js` fails when a listed file is gone or when none of the row's files still carries its mark.

## The mark of the week's card (Step 6)

Run the command of Step 6 once the owner has chosen option 1 or 2; option 3 goes back to Step 3, and the mark waits for
the next pass. Until the mark, the session opening repeats, once a day, that the week's card was not triaged.

`--semana` is the `semana:` of the card on disk. `--como` is one line in the owner's language: the option number, the repo
taken (or "nada a adotar") and the decision number when there is one, e.g. `opção 2: nada a adotar` or
`opção 1: dono/repo, D###`.

- Exit 0: the mark is written.
- Exit 1 says why nothing was written (no card, a week that is not the card's, a `--como` without letters): fix what it
  names and run once more. A second exit 1, or "no card", stops here: tell the owner the reason and that the reminder
  goes on.
- Exit 2 is a command typed wrong: fix the command.

This marks only the radar card; the vigia's weekly news is triaged on its own, when the owner reads it (`--vigia` with
that news's week).
