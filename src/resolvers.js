import Resolver from '@forge/resolver';
import * as logbook from './logbook';
import { getProjectName, UserError } from './jira';

const resolver = new Resolver();

// The issue/project come from the trusted extension context, not from the UI payload.
function issueKeyOf(context) {
  return context.extension?.issue?.key;
}
function projectKeyOf(context) {
  return context.extension?.project?.key;
}

function safe(fn) {
  return async (req) => {
    try {
      return { ok: true, data: await fn(req) };
    } catch (err) {
      if (err instanceof UserError) return { ok: false, error: err.message };
      console.error('Resolver failed', err);
      return { ok: false, error: 'Something went wrong loading the logbook.' };
    }
  };
}

resolver.define('panel:load', safe(({ context }) => logbook.panelData(issueKeyOf(context))));

resolver.define(
  'panel:answer',
  safe(({ payload, context }) => logbook.answerQuestion({ questionId: payload.id, answer: payload.answer }, context.accountId))
);

resolver.define(
  'panel:review',
  safe(({ payload, context }) =>
    logbook.reviewDecision({ entryId: payload.id, verdict: payload.verdict, reason: payload.reason }, context.accountId)
  )
);

resolver.define(
  'panel:note',
  safe(({ payload, context }) => logbook.addHumanNote({ issueKey: issueKeyOf(context), note: payload.note }, context.accountId))
);

resolver.define(
  'inbox:load',
  safe(async ({ context }) => {
    const projectKey = projectKeyOf(context);
    const [data, name] = await Promise.all([logbook.inboxData(projectKey), getProjectName(projectKey)]);
    return { ...data, projectKey, projectName: name };
  })
);

resolver.define(
  'inbox:answer',
  safe(({ payload, context }) => logbook.answerQuestion({ questionId: payload.id, answer: payload.answer }, context.accountId))
);

export const handler = resolver.getDefinitions();
