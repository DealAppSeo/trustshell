# Merge gate: where it stands

Opened 2026-12-20; updated 2026-12-21. Each fact was read on the date it names (the workflow run and the rehearsal below were read on 2026-12-21); check them again before relying on them.

## What is in place

- The `merge-gate` workflow (`.github/workflows/merge-gate.yml`) runs as its own GitHub App, `trustshell-merge-gate`, installed on this repository only.
- The repository variable `MERGE_GATE_CLIENT_ID` and the environment secret `MERGE_GATE_APP_KEY` (environment `merge-gate`) are set. A manual run of the workflow on 2026-12-21 (UTC) finished with success.
- The rules it applies are in `scripts/ci/merge-gate.cjs`: a PASS report from two model families on the exact commit, Strix green, the named checks green, nothing else red, and a 12-minute hold after the owner is told. A change classed MAJOR also needs the owner's signature.

## What is not in place

- `merge-gate` is **not** a required check. The branch rules still require only `Strix Security Review`, so a pull request can merge without it.
- It has not yet been shown that two family reviews on one commit are posted and counted by the gate. This page was added by the pull request that tests that.
- Agents share the owner's GitHub login, so a family review is evidence, not proof.

## What the first rehearsal showed (2026-12-21)

- On the first commit of this pull request three reviewers answered, from three families: Grok (xAI), Codex (OpenAI) and Qwen (Alibaba). Each posted a review comment in the format the gate reads, and each said NOT_CHECKED.
- The reason is the change, not the reviewers: a documentation-only change has no tests to run and no claims the files can settle, so two of the six checklist items cannot be checked.
- The gate counted 0 PASS reports from 0 families, which is the correct result for three NOT_CHECKED answers.
- Two of the fallback reviewers were broken that day (a model removed by its host, and a free model returning an error). The review loop was changed to try other free models instead.

A rehearsal that needs a PASS needs a change with tests and a description whose claims the diff can settle.

## Before `merge-gate` becomes required

1. A real pull request gets two review comments from two different model families on the same commit.
2. `node scripts/ci/merge-gate.cjs --dry <pr>` reports both families and no other blocker.
3. The owner decides to add it to the "main protection" ruleset.

Until all three are true, requiring it would leave every pull request waiting.
