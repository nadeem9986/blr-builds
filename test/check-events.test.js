'use strict';
// The scan that rewrites events.json runs every morning at 7. A list that was not
// refreshed still looks fine to every other check as long as its events are in the
// future, so the staleness guard has its own tests here.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { check } = require(path.join(__dirname, '..', 'scripts', 'check-events.js'));

const event = { id: 'luma-x', title: 'Build night', mode: 'blr', url: 'https://luma.com/x', start: '2027-01-10T10:00:00+05:30', end: '2027-01-10T18:00:00+05:30' };
const list = (updated) => ({ version: 1, updated, events: [event] });
const NOW = Date.parse('2026-12-28T10:00:00+05:30');

test('a list refreshed this morning passes', () => {
  assert.deepStrictEqual(check(list('2026-12-28T07:05:00+05:30'), NOW), []);
});

test('a list left over from yesterday fails, even with a live event', () => {
  const problems = check(list('2026-12-27T07:07:43+05:30'), NOW);
  assert.strictEqual(problems.length, 1);
  assert.match(problems[0], /has not refreshed this list/);
});

test('a list from last week fails and names how old it is', () => {
  const problems = check(list('2026-12-20T07:56:32+05:30'), NOW);
  assert.strictEqual(problems.length, 1);
  assert.match(problems[0], /194 hours old/);
});

test('a timestamp with no zone is still refused before the age is considered', () => {
  const problems = check(list('2026-12-28T07:05:00'), NOW);
  assert.ok(problems.some((p) => /zone offset/.test(p)));
});
