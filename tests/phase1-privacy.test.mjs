import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { withoutWorryClouds } from '../src/modules/ebooks/reader-privacy.ts';
import { requestLogger } from '../src/common/middleware/requestLogger.ts';

test('legacy cloud text is discarded without losing completion', () => {
  const progress = { page: 2, done: { storm: 1 } };
  const old = { ...progress, st_storm: { w: [{ t: 'private marker' }] } };
  assert.deepEqual(withoutWorryClouds(old), progress);
  assert.deepEqual(withoutWorryClouds(progress), progress);
});

test('request log contains only metadata and the route template', (t) => {
  const log = t.mock.method(console, 'log', () => {});
  const res = Object.assign(new EventEmitter(), { statusCode: 200 });
  const req = { method: 'POST', path: '/private', originalUrl: '/private?q=private',
    body: { text: 'private' }, route: { path: '/:id' } };
  requestLogger(req, res, () => res.emit('finish'));
  const [entry] = log.mock.calls[0].arguments;
  assert.doesNotMatch(entry, /private/);
  assert.equal(JSON.parse(entry).route, '/:id');
});
