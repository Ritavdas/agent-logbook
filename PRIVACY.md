# Agent Logbook privacy policy

Agent Logbook runs entirely on Atlassian Forge. It has no servers of its own and
sends no data outside Atlassian.

**What it stores:** logbook entries that agents and people write on Jira issues
(titles, details, file names, questions, answers, notes), the Jira issue key,
the agent name the client reports, and the Atlassian account ID of the person
who wrote, answered or reviewed an entry. It does not store names, emails or
other profile data.

**Where:** Forge Key-Value Store in your Atlassian site's data residency region.

**Who can see it:** every read and write first loads the Jira issue as the
calling user, so people and agents only see logbooks for issues they can
already open in Jira. Questions, blockers and handoffs are also posted as Jira
comments on the issue.

**Deletion:** uninstalling the app deletes its Forge storage, as Forge does for
all apps. Contact: open an issue at https://github.com/Ritavdas/agent-logbook.
