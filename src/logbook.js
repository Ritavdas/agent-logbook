import * as db from './db';
import { adfToText, addComment, getIssue, issueSummaries, requireIssue, visibleIssueKeys, PROJECT_KEY_RE, UserError } from './jira';

export const AGENT_KINDS = ['decision', 'progress', 'blocker'];
const MAX_TEXT = 4000;

function clip(text, max = MAX_TEXT) {
  const s = String(text ?? '').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

// Agents send lists as JSON arrays, comma lists or pipe lists. Accept all three.
export function parseList(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value.map((v) => clip(v, 200)).filter(Boolean);
  const s = String(value).trim();
  if (s.startsWith('[')) {
    try {
      const arr = JSON.parse(s);
      if (Array.isArray(arr)) return arr.map((v) => clip(v, 200)).filter(Boolean);
    } catch {
      // fall through to delimiter parsing
    }
  }
  const sep = s.includes('|') ? '|' : s.includes('\n') ? '\n' : ',';
  return s
    .split(sep)
    .map((v) => clip(v, 200))
    .filter(Boolean)
    .slice(0, 20);
}

function agentLabel(name) {
  return clip(name || 'AI agent', 100);
}

function ago(ms) {
  const mins = Math.max(0, Math.round((Date.now() - ms) / 60000));
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
}

function brief(entry) {
  const out = {
    id: entry.id,
    kind: entry.kind,
    by: entry.authorType === 'human' ? 'human' : entry.agentName || 'agent',
    title: entry.title,
    when: ago(entry.createdAt),
  };
  if (entry.body) out.details = clip(entry.body, 600);
  if (entry.files?.length) out.files = entry.files;
  if (entry.kind === 'question') {
    out.status = entry.status;
    if (entry.options?.length) out.options = entry.options;
    if (entry.answer) out.answer = entry.answer;
  }
  if (entry.status === 'flagged') out.humanFlag = entry.answer || 'A human flagged this decision. Reconsider it before continuing.';
  if (entry.status === 'approved') out.humanApproved = true;
  return out;
}

// Pull the "Acceptance criteria" section out of a description, if there is one.
// Headings come through adfToText as "## Title"; plain "Acceptance criteria:" lines work too.
function acceptanceCriteria(text) {
  const start = text.match(/(^|\n)(##\s*)?acceptance criteria:?\s*\n/i);
  if (!start) return null;
  const rest = text.slice(start.index + start[0].length);
  const end = rest.search(/\n##\s|\n\s*\n(?=\S[^\n]{0,60}:?\s*\n)/);
  return (end === -1 ? rest : rest.slice(0, end)).trim() || null;
}

export async function getWorkBrief({ issueKey }) {
  const issue = await getIssue(issueKey);
  if (!issue) throw new UserError(`Issue ${issueKey} was not found, or you don't have permission to see it.`);
  const f = issue.fields;
  const description = clip(adfToText(f.description), 6000);
  const entries = await db.listByIssue(issueKey, 200);

  const links = (f.issuelinks || []).map((link) => {
    const other = link.outwardIssue || link.inwardIssue;
    return {
      relation: link.outwardIssue ? link.type.outward : link.type.inward,
      key: other.key,
      summary: other.fields?.summary,
      status: other.fields?.status?.name,
    };
  });
  const comments = (f.comment?.comments || []).slice(-5).map((c) => ({
    author: c.author?.displayName,
    text: clip(adfToText(c.body), 500),
  }));

  const notes = entries.filter((e) => e.kind === 'note');
  const questions = entries.filter((e) => e.kind === 'question');
  const flagged = entries.filter((e) => e.status === 'flagged');
  const handoff = entries.find((e) => e.kind === 'handoff');

  return {
    issue: {
      key: issue.key,
      summary: f.summary,
      type: f.issuetype?.name,
      status: f.status?.name,
      priority: f.priority?.name,
      assignee: f.assignee?.displayName || 'Unassigned',
      labels: f.labels || [],
      parent: f.parent ? { key: f.parent.key, summary: f.parent.fields?.summary } : null,
      description,
      acceptanceCriteria: acceptanceCriteria(description),
    },
    linkedIssues: links,
    subtasks: (f.subtasks || []).map((s) => ({ key: s.key, summary: s.fields?.summary, status: s.fields?.status?.name })),
    recentComments: comments,
    logbook: {
      humanNotes: notes.map(brief),
      flaggedDecisions: flagged.map(brief),
      openQuestions: questions.filter((q) => q.status === 'open').map(brief),
      answeredQuestions: questions.filter((q) => q.status === 'answered').map(brief),
      lastHandoff: handoff ? brief(handoff) : null,
      recentEntries: entries.filter((e) => AGENT_KINDS.includes(e.kind)).slice(0, 20).map(brief),
    },
    guidance:
      'Follow humanNotes and fix flaggedDecisions first. Do not re-ask answered questions. ' +
      'Log each real decision with log-entry, ask a human with ask-human instead of guessing, ' +
      'and call finish-handoff when you stop working.',
  };
}

export async function logEntry({ issueKey, kind, title, details, files, agentName }, accountId) {
  const k = String(kind || '').toLowerCase().trim();
  if (!AGENT_KINDS.includes(k)) throw new UserError(`kind must be one of: ${AGENT_KINDS.join(', ')}.`);
  if (!title || !String(title).trim()) throw new UserError('title is required: one line saying what happened.');
  const issue = await requireIssue(issueKey);
  const entry = await db.insertEntry({
    issueKey,
    projectKey: issue.fields.project.key,
    kind: k,
    authorType: 'agent',
    agentName: agentLabel(agentName),
    accountId,
    title: clip(title, 250),
    body: clip(details),
    files: parseList(files),
    status: 'logged',
  });
  if (k === 'blocker') {
    await addComment(issueKey, [
      `Blocker reported by ${entry.agentName} (Agent Logbook): ${entry.title}`,
      entry.body,
    ]);
  }
  return { ok: true, entryId: entry.id, message: `Logged ${k} #${entry.id} on ${issueKey}.` };
}

export async function askHuman({ issueKey, question, options, context, agentName }, accountId) {
  if (!question || !String(question).trim()) throw new UserError('question is required.');
  const issue = await requireIssue(issueKey);
  const opts = parseList(options);
  const entry = await db.insertEntry({
    issueKey,
    projectKey: issue.fields.project.key,
    kind: 'question',
    authorType: 'agent',
    agentName: agentLabel(agentName),
    accountId,
    title: clip(question, 250),
    body: clip(context),
    options: opts,
    status: 'open',
  });
  await addComment(issueKey, [
    `Question from ${entry.agentName} (Agent Logbook, #${entry.id}): ${entry.title}`,
    opts.length ? `Options: ${opts.join(' / ')}` : '',
    'Answer it in the Agent Logbook panel on this issue, or ask Rovo.',
  ]);
  return {
    ok: true,
    questionId: entry.id,
    message: `Question #${entry.id} posted on ${issueKey}. Watchers were notified.`,
    next: 'Keep working on parts that do not depend on this answer, then call get-answers.',
  };
}

export async function getAnswers({ issueKey }) {
  await requireIssue(issueKey);
  const entries = await db.listByIssue(issueKey, 200);
  const questions = entries.filter((e) => e.kind === 'question');
  return {
    issueKey,
    answered: questions.filter((q) => q.status === 'answered').map(brief),
    stillOpen: questions.filter((q) => q.status === 'open').map(brief),
    humanNotes: entries.filter((e) => e.kind === 'note').map(brief),
    flaggedDecisions: entries.filter((e) => e.status === 'flagged').map(brief),
  };
}

export async function finishHandoff({ issueKey, summary, nextSteps, agentName }, accountId) {
  if (!summary || !String(summary).trim()) throw new UserError('summary is required.');
  const issue = await requireIssue(issueKey);
  const steps = parseList(nextSteps);
  const entry = await db.insertEntry({
    issueKey,
    projectKey: issue.fields.project.key,
    kind: 'handoff',
    authorType: 'agent',
    agentName: agentLabel(agentName),
    accountId,
    title: clip(summary, 250),
    body: steps.length ? steps.map((s) => `- ${s}`).join('\n') : '',
    files: [],
    status: 'logged',
  });
  const open = (await db.listByIssue(issueKey, 200)).filter((e) => e.kind === 'question' && e.status === 'open');
  await addComment(issueKey, [
    `Handoff from ${entry.agentName} (Agent Logbook): ${entry.title}`,
    steps.length ? `Next steps: ${steps.join('; ')}` : '',
    open.length ? `${open.length} question(s) still wait for a human.` : '',
  ]);
  return { ok: true, entryId: entry.id, openQuestions: open.length, message: `Handoff saved on ${issueKey}.` };
}

async function withIssueInfo(entries) {
  const keys = entries.map((e) => e.issueKey);
  const visible = await visibleIssueKeys(keys);
  const filtered = entries.filter((e) => visible.has(e.issueKey));
  const summaries = await issueSummaries(filtered.map((e) => e.issueKey));
  return filtered.map((e) => ({ ...e, issueSummary: summaries[e.issueKey]?.summary || '' }));
}

export async function listOpenQuestions({ projectKey } = {}) {
  let entries;
  if (projectKey) {
    const pk = String(projectKey).toUpperCase().trim();
    if (!PROJECT_KEY_RE.test(pk)) throw new UserError(`"${projectKey}" is not a valid project key.`);
    entries = await db.listByProject(pk, { status: 'open', kinds: ['question'] });
  } else {
    entries = await db.listOpenQuestionsEverywhere();
  }
  const visible = await withIssueInfo(entries);
  return {
    count: visible.length,
    questions: visible.map((e) => ({ ...brief(e), issueKey: e.issueKey, issueSummary: e.issueSummary, waiting: ago(e.createdAt) })),
  };
}

async function loadVisibleEntry(id) {
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) throw new UserError('Give the numeric entry id, for example 12.');
  const entry = await db.getEntry(n);
  if (!entry) throw new UserError(`Entry #${n} does not exist.`);
  await requireIssue(entry.issueKey);
  return entry;
}

export async function answerQuestion({ questionId, answer }, accountId) {
  if (!answer || !String(answer).trim()) throw new UserError('answer is required.');
  const entry = await loadVisibleEntry(questionId);
  if (entry.kind !== 'question') throw new UserError(`#${entry.id} is a ${entry.kind}, not a question.`);
  const updated = await db.answerEntry(entry.id, clip(answer, 2000), accountId);
  return { ok: true, message: `Answered question #${entry.id} on ${entry.issueKey}.`, question: brief(updated) };
}

export async function reviewDecision({ entryId, verdict, reason }, accountId) {
  const v = String(verdict || '').toLowerCase().trim();
  if (!['approve', 'flag', 'clear'].includes(v)) throw new UserError('verdict must be approve, flag or clear.');
  const entry = await loadVisibleEntry(entryId);
  if (!AGENT_KINDS.includes(entry.kind)) throw new UserError(`#${entry.id} is a ${entry.kind}; only agent entries can be reviewed.`);
  const status = v === 'approve' ? 'approved' : v === 'flag' ? 'flagged' : 'logged';
  const note = v === 'flag' ? clip(reason || 'Reconsider this decision.', 1000) : null;
  const updated = await db.setStatus(entry.id, status, accountId, note);
  return { ok: true, message: `Entry #${entry.id} is now ${status}.`, entry: brief(updated) };
}

export async function addHumanNote({ issueKey, note }, accountId) {
  if (!note || !String(note).trim()) throw new UserError('note is required.');
  const issue = await requireIssue(issueKey);
  const entry = await db.insertEntry({
    issueKey,
    projectKey: issue.fields.project.key,
    kind: 'note',
    authorType: 'human',
    accountId,
    title: clip(note, 250),
    body: clip(note).length > 250 ? clip(note) : '',
    status: 'active',
  });
  return { ok: true, entryId: entry.id, message: `Note #${entry.id} added. Agents will see it in their work brief.` };
}

export async function summarizeActivity({ projectKey, days }) {
  const pk = String(projectKey || '').toUpperCase().trim();
  if (!PROJECT_KEY_RE.test(pk)) throw new UserError('projectKey is required, for example ABC.');
  const span = Math.min(Math.max(Number(days) || 7, 1), 90);
  const since = Date.now() - span * 24 * 3600 * 1000;
  const recent = (await db.listByProject(pk, { limit: 500 })).filter((e) => e.createdAt >= since);
  const entries = await withIssueInfo(recent);
  const byIssue = {};
  for (const e of entries) {
    byIssue[e.issueKey] ||= { issueKey: e.issueKey, summary: e.issueSummary, decisions: [], blockers: [], openQuestions: [], handoffs: [], flagged: [] };
    const bucket = byIssue[e.issueKey];
    if (e.kind === 'decision') bucket.decisions.push(brief(e));
    if (e.kind === 'blocker') bucket.blockers.push(brief(e));
    if (e.kind === 'question' && e.status === 'open') bucket.openQuestions.push(brief(e));
    if (e.kind === 'handoff') bucket.handoffs.push(brief(e));
    if (e.status === 'flagged') bucket.flagged.push(brief(e));
  }
  const count = (k) => entries.filter((e) => e.kind === k).length;
  return {
    projectKey: pk,
    days: span,
    totals: {
      entries: entries.length,
      decisions: count('decision'),
      progress: count('progress'),
      blockers: count('blocker'),
      questionsAsked: count('question'),
      questionsOpen: entries.filter((e) => e.kind === 'question' && e.status === 'open').length,
      handoffs: count('handoff'),
      flagged: entries.filter((e) => e.status === 'flagged').length,
      agents: [...new Set(entries.filter((e) => e.authorType === 'agent').map((e) => e.agentName))],
    },
    issues: Object.values(byIssue),
  };
}

// UI helpers: full entries for the issue panel and the project inbox.
export async function panelData(issueKey) {
  await requireIssue(issueKey);
  return db.listByIssue(issueKey, 200);
}

export async function inboxData(projectKey) {
  const open = await withIssueInfo(await db.listByProject(projectKey, { status: 'open', kinds: ['question'] }));
  const recent = await withIssueInfo(await db.listByProject(projectKey, { limit: 60 }));
  return { open, recent };
}
