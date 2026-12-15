import { test } from 'node:test';
import assert from 'node:assert/strict';
import pino from 'pino';
import { logMetadata } from '../src/config/log-metadata.ts';
import { progressReport } from '../src/modules/parent/progress-report.ts';
import { progressPayload } from '../src/modules/rewards/progress-payload.ts';
import { parentReadingState } from '../src/modules/ebooks/reader-privacy.ts';

test('structured logs exclude errors, credentials and content at all nesting levels', () => {
  const lines = [];
  const logger = pino({ formatters: { log: logMetadata } }, { write: line => lines.push(line) });
  logger.info({ phone: 'private', userId: 'private', otp: 'private', status: 202,
    payload: { data: { voiceUrl: 'private' } }, text: 'private' }, 'Sent');
  logger.error(new Error('private'), 'Operation failed');
  assert.equal(JSON.parse(lines[0]).status, 202);
  assert.doesNotMatch(lines.join(''), /private/);
});

test('reward events drop mood and private answers and keep engine inputs', () => {
  assert.deepEqual(progressPayload({ mood: 'private', diary: 'private', answer: 'private',
    activityId: 'story-1', page: 12, score: '7', correct: false, step: 'private text' }),
    { activityId: 'story-1', page: 12, score: 7, correct: false });
});

test('parent reader exposes only completed numeric pages', () => {
  assert.deepEqual(parentReadingState({ read: { 1: 1, 2: true, 3: 'private', name: 1 },
    st_circle: { code: 'private' }, moods: ['private'] }), { read: { 1: 1, 2: 1 } });
});

test('progress requires the exact family and learner and never queries private tables', async () => {
  const db = {
    learnerProfile: { findFirst: ({ where }) => where.parentId === 'family' && where.id === 'a'
      ? { id: 'a', name: 'A', periodStatus: 'private' } : null },
    parentLink: { findFirst: () => null },
    learnerLessonProgress: { findMany: ({ where }) => {
      assert.deepEqual(where, { learnerId: 'a', completedAt: { not: null } });
      return [{ lesson: { title: 'Unit', chapter: { worldName: 'Chapter' } }, answers: 'private' }];
    } },
    programEnrollment: { findMany: () => [] },
    expertSessionSchedule: { count: () => 0, findFirst: () => null },
    notificationHistory: { findFirst: ({ where }) => {
      assert.equal(where.userId, 'family');
      return { title: 'Safety alert' };
    } },
  };
  const result = await progressReport(db, 'family', 'a');
  assert.equal(result.journeyData.completedNodesCount, 1);
  assert.equal(result.recentCrisisAlert.title, 'Safety alert');
  assert.doesNotMatch(JSON.stringify(result), /private|mood|journal|cycle|phone|wellness/i);
  await assert.rejects(progressReport(db, 'other', 'a'), /not found/);
  await assert.rejects(progressReport(db, 'family', 'b'), /not found/);
});
