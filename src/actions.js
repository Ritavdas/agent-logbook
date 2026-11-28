import * as logbook from './logbook';
import { ISSUE_KEY_RE, UserError } from './jira';

// Rovo actions and MCP tools share these handlers. Inputs come from an LLM, so
// identity always comes from the invocation context, never from the payload.
function accountIdFrom(context) {
  return context?.principal?.accountId || context?.accountId || null;
}

// Prefer an explicit issue key from the input; fall back to the issue the user
// is currently viewing when Rovo passes one in the context.
function issueKeyFrom(payload) {
  const raw = String(payload?.issueKey || '').trim().toUpperCase();
  if (ISSUE_KEY_RE.test(raw)) return raw;
  const ctxKey = payload?.context?.jira?.issueKey;
  if (typeof ctxKey === 'string' && ISSUE_KEY_RE.test(ctxKey)) return ctxKey;
  return raw;
}

function wrap(fn, { needsIssue = true } = {}) {
  return async (payload, context) => {
    try {
      const input = { ...payload };
      delete input.context;
      if (needsIssue) input.issueKey = issueKeyFrom(payload);
      if (!input.projectKey && payload?.context?.jira?.projectKey) input.projectKey = payload.context.jira.projectKey;
      return await fn(input, accountIdFrom(context));
    } catch (err) {
      if (err instanceof UserError) return { ok: false, error: err.message };
      if (String(err?.name || err?.message || '').includes('NEEDS_AUTHENTICATION')) {
        return {
          ok: false,
          error:
            'Agent Logbook needs your one-time permission to read Jira as you. Open any Jira issue, ' +
            'open the Agent Logbook panel and choose "Allow access", then try again.',
        };
      }
      console.error('Action failed', err);
      return { ok: false, error: 'Agent Logbook hit an unexpected error. Try again in a moment.' };
    }
  };
}

export const getWorkBrief = wrap(logbook.getWorkBrief);
export const logEntry = wrap(logbook.logEntry);
export const askHuman = wrap(logbook.askHuman);
export const getAnswers = wrap(logbook.getAnswers);
export const finishHandoff = wrap(logbook.finishHandoff);
export const addHumanNote = wrap(logbook.addHumanNote);
export const listOpenQuestions = wrap(logbook.listOpenQuestions, { needsIssue: false });
export const answerQuestion = wrap(logbook.answerQuestion, { needsIssue: false });
export const reviewDecision = wrap(logbook.reviewDecision, { needsIssue: false });
export const summarizeActivity = wrap(logbook.summarizeActivity, { needsIssue: false });
