import { sql, migrationRunner } from '@forge/sql';

// One row per logbook entry. Questions are entries too: they start "open" and
// become "answered" when a human replies.
const CREATE_ENTRIES = `CREATE TABLE IF NOT EXISTS entries (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  issue_key VARCHAR(64) NOT NULL,
  project_key VARCHAR(32) NOT NULL,
  kind VARCHAR(16) NOT NULL,
  author_type VARCHAR(8) NOT NULL,
  agent_name VARCHAR(100),
  account_id VARCHAR(128),
  title VARCHAR(255) NOT NULL,
  body TEXT,
  files TEXT,
  options TEXT,
  status VARCHAR(16) NOT NULL,
  answer TEXT,
  answered_by VARCHAR(128),
  answered_at BIGINT,
  created_at BIGINT NOT NULL
)`;
const INDEX_ISSUE = 'CREATE INDEX idx_entries_issue ON entries (issue_key, created_at)';
const INDEX_PROJECT = 'CREATE INDEX idx_entries_project ON entries (project_key, status, created_at)';

const migrations = migrationRunner
  .enqueue('v001_create_entries', CREATE_ENTRIES)
  .enqueue('v002_index_issue', INDEX_ISSUE)
  .enqueue('v003_index_project', INDEX_PROJECT);

let migrated = false;

// Migrations are idempotent, so we run them lazily on the first call in each
// function instance instead of waiting for a scheduled trigger after install.
export async function ensureSchema() {
  if (migrated) return;
  await migrations.run();
  migrated = true;
}

// Scheduled trigger entry point (keeps the schema current on every install).
export async function runMigrations() {
  await ensureSchema();
  return { statusCode: 200 };
}

function parseJson(value, fallback) {
  if (!value) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function toEntry(row) {
  return {
    id: Number(row.id),
    issueKey: row.issue_key,
    projectKey: row.project_key,
    kind: row.kind,
    authorType: row.author_type,
    agentName: row.agent_name || null,
    accountId: row.account_id || null,
    title: row.title,
    body: row.body || '',
    files: parseJson(row.files, []),
    options: parseJson(row.options, []),
    status: row.status,
    answer: row.answer || null,
    answeredBy: row.answered_by || null,
    answeredAt: row.answered_at ? Number(row.answered_at) : null,
    createdAt: Number(row.created_at),
  };
}

export async function insertEntry(e) {
  await ensureSchema();
  const result = await sql
    .prepare(
      `INSERT INTO entries (issue_key, project_key, kind, author_type, agent_name, account_id,
        title, body, files, options, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bindParams(
      e.issueKey,
      e.projectKey,
      e.kind,
      e.authorType,
      e.agentName || null,
      e.accountId || null,
      e.title,
      e.body || '',
      JSON.stringify(e.files || []),
      JSON.stringify(e.options || []),
      e.status,
      Date.now()
    )
    .execute();
  return getEntry(result.rows.insertId);
}

export async function getEntry(id) {
  await ensureSchema();
  const result = await sql.prepare('SELECT * FROM entries WHERE id = ?').bindParams(id).execute();
  return result.rows.length ? toEntry(result.rows[0]) : null;
}

export async function listByIssue(issueKey, limit = 100) {
  await ensureSchema();
  const result = await sql
    .prepare('SELECT * FROM entries WHERE issue_key = ? ORDER BY created_at DESC, id DESC LIMIT ?')
    .bindParams(issueKey, limit)
    .execute();
  return result.rows.map(toEntry);
}

export async function listByProject(projectKey, { status, kinds, limit = 100 } = {}) {
  await ensureSchema();
  let query = 'SELECT * FROM entries WHERE project_key = ?';
  const params = [projectKey];
  if (status) {
    query += ' AND status = ?';
    params.push(status);
  }
  if (kinds && kinds.length) {
    query += ` AND kind IN (${kinds.map(() => '?').join(', ')})`;
    params.push(...kinds);
  }
  query += ' ORDER BY created_at DESC, id DESC LIMIT ?';
  params.push(limit);
  const result = await sql.prepare(query).bindParams(...params).execute();
  return result.rows.map(toEntry);
}

export async function listOpenQuestionsEverywhere(limit = 100) {
  await ensureSchema();
  const result = await sql
    .prepare("SELECT * FROM entries WHERE kind = 'question' AND status = 'open' ORDER BY created_at ASC LIMIT ?")
    .bindParams(limit)
    .execute();
  return result.rows.map(toEntry);
}

export async function answerEntry(id, answer, accountId) {
  await ensureSchema();
  await sql
    .prepare("UPDATE entries SET status = 'answered', answer = ?, answered_by = ?, answered_at = ? WHERE id = ?")
    .bindParams(answer, accountId, Date.now(), id)
    .execute();
  return getEntry(id);
}

export async function setStatus(id, status, accountId, note) {
  await ensureSchema();
  await sql
    .prepare('UPDATE entries SET status = ?, answer = ?, answered_by = ?, answered_at = ? WHERE id = ?')
    .bindParams(status, note || null, accountId, Date.now(), id)
    .execute();
  return getEntry(id);
}
