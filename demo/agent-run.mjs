// Scripted coding agent for the demo video. Every tool call is a live call to the
// Agent Logbook tools on the Atlassian MCP server; only the agent's "thinking" lines are scripted.
// Usage: node agent-run.mjs <ISSUE-KEY> start|resume
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const APP = 'https://mcp.atlassian.com/forge/9b555006-5062-4250-86d5-11b67b93cd70';
const [issueKey, mode] = process.argv.slice(2);
const AGENT = 'editor-agent';
const c = { dim: '\x1b[2m', b: '\x1b[1m', cyan: '\x1b[36m', green: '\x1b[32m', yellow: '\x1b[33m', mag: '\x1b[35m', red: '\x1b[31m', r: '\x1b[0m' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wrap = (s, w = 92, ind = '    ') => String(s).replace(new RegExp(`(.{1,${w}})(\\s+|$)`, 'g'), `${ind}$1\n`).trimEnd();
const say = async (s = '', ms = 350) => { console.log(s); await sleep(ms); };
const think = (s) => say(`  ${c.dim}${c.mag}thinking:${c.r}${c.dim} ${wrap(s, 96, '    ').trimStart()}${c.r}`, 1400);

const transport = new StdioClientTransport({ command: new URL('./node_modules/.bin/mcp-remote', import.meta.url).pathname, args: [APP], env: { ...process.env }, stderr: 'ignore' });
const client = new Client({ name: 'editor-agent', version: '1.0.0' });
process.stdout.write(`${c.dim}connecting to the Atlassian MCP server...${c.r}`);
await client.connect(transport);
const { tools } = await client.listTools();
const byBase = Object.fromEntries(tools.map((t) => [t.name.replace(/_development$/, ''), t.name]));
console.log(` ${c.green}connected${c.r} ${c.dim}(${tools.length} Agent Logbook tools)${c.r}\n`);

async function call(base, args, label = '') {
  console.log(`${c.cyan}${c.b}● ${base}${c.r} ${c.dim}${label}${c.r}`);
  if (args.title || args.question || args.summary) console.log(`  ${c.dim}"${args.title || args.question || args.summary}"${c.r}`);
  if (args.options) console.log(`  ${c.dim}options:\n${args.options.split('|').map((o, n) => `    ${n + 1}. ${o}`).join('\n')}${c.r}`);
  const r = await client.callTool({ name: byBase[base], arguments: args });
  const text = (r.content || []).map((x) => x.text).join('');
  if (r.isError) { console.log(`${c.red}  error: ${text}${c.r}`); process.exit(1); }
  try { return JSON.parse(text); } catch { return text; }
}
const ok = (s) => say(`  ${c.green}✓${c.r} ${s}`, 900);

if (mode === 'start') {
  await say(`${c.b}${AGENT}${c.r} picked up ${c.b}${issueKey}${c.r}\n`, 600);
  const brief = await call('get-work-brief', { issueKey }, issueKey);
  const i = brief.issue;
  await say(`  ${c.b}${i.summary}${c.r}  ${c.dim}${i.type} · ${i.status} · ${i.priority}${c.r}`);
  await say(wrap(i.description), 1200);
  const lb = brief.logbook;
  await say(`  ${c.dim}logbook: ${lb.humanNotes.length} human notes, ${lb.flaggedDecisions.length} flagged decisions, ${lb.openQuestions.length} open questions${c.r}\n`, 1200);

  await think('Per-key limiter. A token bucket allows short bursts and holds the average; a fixed window lets a client double up at the window edge.');
  const d = await call('log-entry', {
    issueKey, agentName: AGENT, kind: 'decision',
    title: 'Token bucket limiter per API key, counters kept in gateway memory',
    details: 'Allows short bursts but holds the per-minute average. Rejected a fixed window counter: a client can send double the limit across a window edge. In-memory counters need no new infrastructure.',
    files: 'services/gateway/ratelimit.ts, services/gateway/middleware.ts',
  }, 'decision');
  await ok(`logged decision #${d.entryId}`);
  await say();

  await think('The story does not say whether partner keys get a higher limit. That is a product call, so ask instead of guessing.');
  const q = await call('ask-human', {
    issueKey, agentName: AGENT,
    question: 'Should partner API keys get a higher limit than regular keys?',
    options: '60 per minute for every key|120 per minute for partner keys|No limit for partners during rollout',
    context: 'Partner nightly exports peak around 90 requests per minute today.',
  }, 'question');
  await ok(`asked question #${q.questionId}, Jira comment sent to watchers`);
  await say(`\n  ${c.yellow}waiting on a human. Working on the 429 response in the meantime.${c.r}`, 2500);
} else if (mode === 'resume') {
  await say(`${c.b}${AGENT}${c.r} back on ${c.b}${issueKey}${c.r}\n`, 600);
  const a = await call('get-answers', { issueKey }, issueKey);
  for (const q of a.answered) await say(`  ${c.green}answered${c.r} #${q.id}: ${q.title}\n    ${c.b}→ ${q.answer}${c.r}`, 1200);
  for (const f of a.flaggedDecisions) await say(`  ${c.red}flagged${c.r} #${f.id}: ${f.title}\n    ${c.b}→ ${f.humanFlag}${c.r}`, 1200);
  for (const n of a.humanNotes) await say(`  ${c.yellow}note for agents${c.r}: ${c.b}${n.title}${c.r}`, 1200);
  for (const q of a.stillOpen) await say(`  ${c.dim}still open #${q.id}: ${q.title}${c.r}`, 600);
  await say();

  const ans = a.answered[0]?.answer || '';
  await think('Apply the answer, fix the flagged decision, follow the note.');
  if (a.flaggedDecisions.length) {
    const e = await call('log-entry', {
      issueKey, agentName: AGENT, kind: 'decision',
      title: 'Moved rate-limit counters to the shared cache',
      details: `Fixes flagged decision #${a.flaggedDecisions[0].id}: counters in gateway memory would give each gateway instance its own limit. All instances now read one counter per API key.`,
      files: 'services/gateway/ratelimit.ts',
    }, 'decision');
    await ok(`logged decision #${e.entryId}`);
  }
  if (ans) {
    const e = await call('log-entry', {
      issueKey, agentName: AGENT, kind: 'progress',
      title: `Limits set per the answer: ${ans}`,
      details: 'Limit values live in config so they can change without a deploy.',
      files: 'services/gateway/limits.config.ts',
    }, 'progress');
    await ok(`logged progress #${e.entryId}`);
  }
  await say();
  const h = await call('finish-handoff', {
    issueKey, agentName: AGENT,
    summary: `Per-key token bucket limiter in the gateway with shared counters. ${ans ? `Limits: ${ans}. ` : ''}Over the limit returns 429 with Retry-After${a.humanNotes.length ? ', plus the rate-limit headers from the note' : ''}.`,
    nextSteps: 'Document the limits in the developer docs|Load test with a partner-sized nightly export',
  }, 'handoff');
  await ok(`handoff #${h.entryId} saved and posted to Jira`);
}
await client.close();
process.exit(0);
