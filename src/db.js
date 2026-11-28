import { kvs } from '@forge/kvs';

// Storage layout (Forge Key-Value Store, strongly consistent get/set):
//   issue:<ISSUE-KEY>   -> { projectKey, entries: [...] }   newest entry last
//   project:<KEY>       -> { issues: [issueKey, ...] }       most recently active first
//   projects            -> [projectKey, ...]
//   loc:<id>            -> issueKey                          find an entry by its number
//   seq                 -> last entry number handed out
const MAX_ENTRIES_PER_ISSUE = 150;
const MAX_ISSUES_PER_PROJECT = 300;
const MAX_VALUE_BYTES = 200 * 1024;

async function nextId() {
  // Read-increment-write. Collisions need two writes in the same few
  // milliseconds; the retry loop below re-checks the slot is still free.
  for (let attempt = 0; attempt < 5; attempt++) {
    const current = (await kvs.get('seq')) || 0;
    const id = current + 1 + attempt;
    if (!(await kvs.get(`loc:${id}`))) {
      await kvs.set('seq', id);
      return id;
    }
  }
  return Date.now() % 2000000000;
}

async function loadIssue(issueKey) {
  return (await kvs.get(`issue:${issueKey}`)) || null;
}

function fitIssueDoc(doc) {
  // Keep the newest entries, but never drop open questions or human notes.
  while (doc.entries.length > MAX_ENTRIES_PER_ISSUE || JSON.stringify(doc).length > MAX_VALUE_BYTES) {
    const idx = doc.entries.findIndex((e) => e.kind !== 'note' && !(e.kind === 'question' && e.status === 'open'));
    if (idx === -1) break;
    doc.entries.splice(idx, 1);
  }
  return doc;
}

async function touchProject(projectKey, issueKey) {
  const project = (await kvs.get(`project:${projectKey}`)) || { issues: [] };
  project.issues = [issueKey, ...project.issues.filter((k) => k !== issueKey)].slice(0, MAX_ISSUES_PER_PROJECT);
  await kvs.set(`project:${projectKey}`, project);
  const projects = (await kvs.get('projects')) || [];
  if (!projects.includes(projectKey)) await kvs.set('projects', [...projects, projectKey]);
}

export async function insertEntry(e) {
  const id = await nextId();
  const entry = {
    id,
    issueKey: e.issueKey,
    projectKey: e.projectKey,
    kind: e.kind,
    authorType: e.authorType,
    agentName: e.agentName || null,
    accountId: e.accountId || null,
    title: e.title,
    body: e.body || '',
    files: e.files || [],
    options: e.options || [],
    status: e.status,
    answer: null,
    answeredBy: null,
    answeredAt: null,
    createdAt: Date.now(),
  };
  const doc = (await loadIssue(e.issueKey)) || { projectKey: e.projectKey, entries: [] };
  doc.projectKey = e.projectKey;
  doc.entries.push(entry);
  await kvs.set(`issue:${e.issueKey}`, fitIssueDoc(doc));
  await kvs.set(`loc:${id}`, e.issueKey);
  await touchProject(e.projectKey, e.issueKey);
  return entry;
}

export async function getEntry(id) {
  const issueKey = await kvs.get(`loc:${id}`);
  if (!issueKey) return null;
  const doc = await loadIssue(issueKey);
  return doc?.entries.find((e) => e.id === Number(id)) || null;
}

function newestFirst(entries) {
  return entries.slice().sort((a, b) => b.createdAt - a.createdAt || b.id - a.id);
}

export async function listByIssue(issueKey, limit = 100) {
  const doc = await loadIssue(issueKey);
  return doc ? newestFirst(doc.entries).slice(0, limit) : [];
}

async function projectEntries(projectKey, maxIssues = 100) {
  const project = (await kvs.get(`project:${projectKey}`)) || { issues: [] };
  const docs = await Promise.all(project.issues.slice(0, maxIssues).map(loadIssue));
  return docs.filter(Boolean).flatMap((d) => d.entries);
}

export async function listByProject(projectKey, { status, kinds, limit = 100 } = {}) {
  let entries = await projectEntries(projectKey);
  if (status) entries = entries.filter((e) => e.status === status);
  if (kinds?.length) entries = entries.filter((e) => kinds.includes(e.kind));
  return newestFirst(entries).slice(0, limit);
}

export async function listOpenQuestionsEverywhere(limit = 100) {
  const projects = (await kvs.get('projects')) || [];
  const all = (await Promise.all(projects.map((p) => projectEntries(p, 50)))).flat();
  return all
    .filter((e) => e.kind === 'question' && e.status === 'open')
    .sort((a, b) => a.createdAt - b.createdAt)
    .slice(0, limit);
}

async function updateEntry(id, patch) {
  const issueKey = await kvs.get(`loc:${id}`);
  if (!issueKey) return null;
  const doc = await loadIssue(issueKey);
  const entry = doc?.entries.find((e) => e.id === Number(id));
  if (!entry) return null;
  Object.assign(entry, patch);
  await kvs.set(`issue:${issueKey}`, doc);
  await touchProject(doc.projectKey, issueKey);
  return entry;
}

export function answerEntry(id, answer, accountId) {
  return updateEntry(id, { status: 'answered', answer, answeredBy: accountId, answeredAt: Date.now() });
}

export function setStatus(id, status, accountId, note) {
  return updateEntry(id, { status, answer: note || null, answeredBy: accountId, answeredAt: Date.now() });
}
