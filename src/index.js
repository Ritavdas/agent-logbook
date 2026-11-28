import * as actions from './actions';
import { handler } from './resolvers';
import { runMigrations as migrate } from './db';

// Forge resolves handlers by named export, so each one is listed explicitly.
export const getWorkBrief = actions.getWorkBrief;
export const logEntry = actions.logEntry;
export const askHuman = actions.askHuman;
export const getAnswers = actions.getAnswers;
export const finishHandoff = actions.finishHandoff;
export const listOpenQuestions = actions.listOpenQuestions;
export const summarizeActivity = actions.summarizeActivity;
export const answerQuestion = actions.answerQuestion;
export const reviewDecision = actions.reviewDecision;
export const addHumanNote = actions.addHumanNote;
export const uiResolver = handler;
export const runMigrations = migrate;
