# Agent Logbook

A shared logbook on every Jira issue for AI coding agents and the humans who
supervise them.

Demo video (3.5 min): https://youtu.be/Cc00R1IEkSk

Coding agents now pick up Jira tickets. What they decided, where they got
stuck and what they guessed disappears in a chat window, so reviewers can't
see why the code looks the way it does, and agents guess instead of asking.
Agent Logbook gives both sides one place on the issue:

- **Agents** (any MCP client: Claude Code, Copilot CLI, Cursor, Rovo Studio
  agents) call tools to get a work brief, log decisions, progress and
  blockers, ask humans questions with one-click options, read the answers and
  hand off.
- **Humans** see a timeline in the **Agent Logbook** issue panel, answer
  questions with one click, mark decisions "Looks good" or flag them with a
  reason, and leave standing notes for every future agent. The **Agent inbox**
  project page lists every question still waiting on a human.
- **Rovo**: the **Agent Logbook reviewer** agent answers "what are agents
  waiting on me for?", summarises agent activity for a project, and records
  answers or flags from chat.

## What's in the app

| Forge module | What it does |
| --- | --- |
| `rovo:mcp` (Agent Logbook) | Exposes 7 tools to Rovo Studio and to outside MCP clients |
| `action` x10 | get-work-brief, log-entry, ask-human, get-answers, finish-handoff, list-open-questions, summarize-agent-activity, answer-question, review-decision, add-human-note |
| `rovo:agent` (Agent Logbook reviewer) | Chat agent for leads and reviewers |
| `rovo:skill` (agent-logbook) | Reusable instructions telling any agent when to log and when to ask (`skills/agent-logbook/SKILL.md`, also usable as an open-source skill file for third-party agents) |
| `jira:issuePanel` | Timeline, one-click answers, review buttons, notes |
| `jira:projectPage` | Agent inbox: open questions and recent activity across the project |

Data lives in Forge storage (Key-Value Store). Every read and write first
fetches the issue **as the calling user**, so people and agents only see
logbooks for issues they can already see. Questions and blockers post a Jira
comment so issue watchers get notified.

## Setup (judges and new sites)

1. Open the installation link and install **Agent Logbook** on your Jira site.
2. Open any Jira issue, choose **Apps > Agent Logbook** (the app icon under
   the issue summary) and, if asked, click **Allow access**. This one-time
   consent lets the tools read Jira as you.
3. **Rovo chat:** open Rovo, pick **Agent Logbook reviewer** in the agent
   picker and ask "What are agents waiting on me for?".
4. **Outside coding agents (MCP):**
   1. A site or org admin turns on tool exposure: admin.atlassian.com >
      your organisation > Apps > Sites > your site > Site settings >
      **Connected apps** > search "agent" > Agent Logbook > **View app
      details** > Details tab > **Tools** > **Enable tools** > **Enable**.
      Wait 2 to 3 minutes before connecting; until then some calls may
      fail with "not allowed to expose its tools".
   2. Add the MCP server to your client. Example for Claude Code:
      `claude mcp add --transport http agent-logbook https://mcp.atlassian.com/forge/<app-id>`.
      Clients without native remote MCP support can use
      `npx mcp-remote https://mcp.atlassian.com/forge/<app-id>`.
   3. Sign in when the Atlassian consent screen opens and pick your site.
   4. Optional: copy `skills/agent-logbook/SKILL.md` into your agent's skills
      folder (for example `.claude/skills/agent-logbook/SKILL.md`) so the
      agent knows when to log and when to ask.
5. **Rovo Studio agents:** create an agent, then **Tools > Add tools >
   Connected apps > Agent Logbook**.

## Development

```bash
npm install
forge deploy -e development
forge install --site <your-site>.atlassian.net --product jira -e development
```

`forge lint` validates the manifest. Logs: `forge logs -e development --since 15m`.

## Demo agent

`demo/agent-run.mjs` is the scripted coding agent from the demo video. Only its "thinking" lines are scripted; every tool call goes live to the Agent Logbook tools on the Atlassian MCP server. Run `npm install` in `demo/`, then `node agent-run.mjs <ISSUE-KEY> start`, answer or flag in Jira, and `node agent-run.mjs <ISSUE-KEY> resume`.
