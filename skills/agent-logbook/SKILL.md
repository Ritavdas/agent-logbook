---
name: agent-logbook
description: Keep a shared logbook on the Jira issue you are working on. Use it whenever you start, make a real decision, get blocked, need a human to choose, or stop work on a Jira issue, so humans can review your reasoning and answer your questions.
allowed-tools: get-work-brief log-entry ask-human get-answers finish-handoff list-open-questions summarize-agent-activity
---

# Agent Logbook

You are working on a Jira issue alongside humans who review your work later.
The logbook is how they see what you decided and why, and how you ask them
things instead of guessing.

## When you start on an issue

1. Call `get-work-brief` with the issue key.
2. Read `logbook.humanNotes` and `logbook.flaggedDecisions` first. They are
   instructions from humans and override your own plan.
3. Read `answeredQuestions` so you never ask the same thing twice.
4. Read `lastHandoff` to continue where the previous agent stopped.

## While you work

- Log a `decision` with `log-entry` whenever you choose between real
  alternatives (a library, a data shape, an API contract, a migration plan,
  skipping a requirement). Put the alternatives you rejected and why in
  `details`. List touched files in `files`.
- Log `progress` at meaningful milestones, not on every edit.
- Log a `blocker` when you cannot continue without outside help (missing
  access, broken environment, failing dependency). Blockers notify watchers.
- Pass your own name in `agentName`, for example "Claude Code" or
  "Copilot CLI".

## When you need a human

- Use `ask-human` instead of guessing on product behaviour, naming that
  users will see, data loss, security, or anything that is hard to undo.
- Give 2 to 4 short `options` when you can, so the human can answer with one
  click. Put the trade-offs in `context`.
- Keep working on parts that do not depend on the answer. Later call
  `get-answers` and follow what the human chose.

## When you stop

Always call `finish-handoff` with a short `summary` of what is done and the
`nextSteps` the next person or agent should take.

## For reviewers

`list-open-questions` shows every question still waiting on a human, and
`summarize-agent-activity` summarises what agents did in a project over the
last few days.
