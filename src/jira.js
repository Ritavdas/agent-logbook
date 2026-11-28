import api, { route } from '@forge/api';

export const ISSUE_KEY_RE = /^[A-Z][A-Z0-9_]+-\d+$/;
export const PROJECT_KEY_RE = /^[A-Z][A-Z0-9_]+$/;

// Flatten Atlassian Document Format into plain text an LLM can read.
export function adfToText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.type === 'text') return node.text || '';
  if (node.type === 'hardBreak') return '\n';
  if (node.type === 'mention') return node.attrs?.text || '@someone';
  if (node.type === 'inlineCard') return node.attrs?.url || '';
  const inner = (node.content || []).map(adfToText).join('');
  switch (node.type) {
    case 'heading':
      return `\n## ${inner.trim()}\n`;
    case 'paragraph':
    case 'codeBlock':
    case 'blockquote':
    case 'rule':
      return `${inner}\n`;
    case 'listItem':
      return `- ${inner.trim()}\n`;
    case 'taskItem':
      return `[${node.attrs?.state === 'DONE' ? 'x' : ' '}] ${inner.trim()}\n`;
    default:
      return inner;
  }
}

function paragraph(text) {
  return { type: 'paragraph', content: text ? [{ type: 'text', text }] : [] };
}

// Fetch an issue as the calling user. A non-200 here means the user can't see
// the issue, so every logbook read and write goes through this check first.
export async function getIssue(issueKey, fields) {
  const fieldList = fields || 'summary,status,issuetype,priority,assignee,reporter,labels,description,issuelinks,subtasks,parent,comment,project';
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}?fields=${fieldList}`);
  if (!res.ok) return null;
  return res.json();
}

export async function requireIssue(issueKey) {
  if (!issueKey || !ISSUE_KEY_RE.test(issueKey)) {
    throw new UserError(`"${issueKey || ''}" is not a valid Jira issue key (expected something like ABC-123).`);
  }
  const issue = await getIssue(issueKey, 'summary,project,status');
  if (!issue) throw new UserError(`Issue ${issueKey} was not found, or you don't have permission to see it.`);
  return issue;
}

// Returns the subset of issue keys the calling user may browse.
export async function visibleIssueKeys(keys) {
  const unique = [...new Set(keys)].filter((k) => ISSUE_KEY_RE.test(k));
  if (!unique.length) return new Set();
  const visible = new Set();
  for (let i = 0; i < unique.length; i += 50) {
    const chunk = unique.slice(i, i + 50);
    const res = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ jql: `key in (${chunk.join(',')})`, fields: ['summary'], maxResults: 50 }),
    });
    if (!res.ok) continue;
    const data = await res.json();
    (data.issues || []).forEach((issue) => visible.add(issue.key));
  }
  return visible;
}

export async function issueSummaries(keys) {
  const unique = [...new Set(keys)].filter((k) => ISSUE_KEY_RE.test(k));
  const out = {};
  for (let i = 0; i < unique.length; i += 50) {
    const chunk = unique.slice(i, i + 50);
    const res = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ jql: `key in (${chunk.join(',')})`, fields: ['summary', 'status'], maxResults: 50 }),
    });
    if (!res.ok) continue;
    const data = await res.json();
    (data.issues || []).forEach((issue) => {
      out[issue.key] = { summary: issue.fields.summary, status: issue.fields.status?.name };
    });
  }
  return out;
}

// Post a plain-text comment as the calling user so issue watchers get notified.
export async function addComment(issueKey, lines) {
  const body = { type: 'doc', version: 1, content: lines.map(paragraph) };
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ body }),
  });
  if (!res.ok) {
    console.warn(`Could not comment on ${issueKey}: ${res.status} ${await res.text()}`);
    return false;
  }
  return true;
}

export async function getProjectName(projectKey) {
  const res = await api.asUser().requestJira(route`/rest/api/3/project/${projectKey}`);
  if (!res.ok) return null;
  const project = await res.json();
  return project.name;
}

// Errors meant to be shown to the agent or user verbatim.
export class UserError extends Error {}
