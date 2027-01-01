'use strict';
// The scan that rewrites events.json runs every morning at 7. A list that was not
// refreshed still looks fine to every other check as long as its events are in the
// future, so the staleness guard has its own tests here.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { check } = require(path.join(__dirname, '..', 'scripts', 'check-events.js'));

const event = { id: 'luma-x', title: 'Build night', mode: 'blr', venue: 'Church Street', url: 'https://luma.com/x', start: '2027-01-10T10:00:00+05:30', end: '2027-01-10T18:00:00+05:30' };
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

test('a row that ended before the refresh is refused, even with a live one beside it', () => {
  const stale = { id: 'luma-old', title: 'Two days ago', mode: 'blr', venue: 'Indiranagar', url: 'https://luma.com/b', start: '2026-12-26T19:00:00+05:30', end: '2026-12-26T21:00:00+05:30' };
  const problems = check({ version: 1, updated: '2026-12-28T07:07:18+05:30', events: [event, stale] }, NOW);
  assert.strictEqual(problems.length, 1);
  assert.match(problems[0], /should have dropped it/);
});

test('a row that ended an hour before the refresh is still allowed', () => {
  const morning = { id: 'luma-am', title: 'Ended this morning', mode: 'blr', venue: 'Koramangala', url: 'https://luma.com/c', start: '2026-12-28T05:00:00+05:30', end: '2026-12-28T06:30:00+05:30' };
  assert.deepStrictEqual(check({ version: 1, updated: '2026-12-28T07:07:18+05:30', events: [event, morning] }, NOW), []);
});

test('a Bengaluru event with no venue is refused; an online one needs none', () => {
  const roomless = { ...event, id: 'luma-nowhere', venue: '', url: 'https://luma.com/nowhere' };
  const problems = check({ version: 1, updated: '2026-12-28T07:07:18+05:30', events: [event, roomless] }, NOW);
  assert.strictEqual(problems.length, 1);
  assert.match(problems[0], /needs a venue/);
  const online = { ...event, id: 'luma-web', mode: 'online', venue: undefined };
  assert.deepStrictEqual(check({ version: 1, updated: '2026-12-28T07:07:18+05:30', events: [online] }, NOW), []);
});

test('an event that ends when it starts is refused', () => {
  const flat = { id: 'luma-flat', title: 'Zero length', mode: 'blr', venue: 'Jayanagar', url: 'https://luma.com/z', start: '2027-01-10T10:00:00+05:30', end: '2027-01-10T10:00:00+05:30' };
  const problems = check({ version: 1, updated: '2026-12-28T07:07:18+05:30', events: [event, flat] }, NOW);
  assert.strictEqual(problems.length, 1);
  assert.match(problems[0], /no time range/);
});

test('a list whose version is missing or not a whole number is refused', () => {
  for (const version of [undefined, null, '1', 0, 1.5]) {
    const problems = check({ version, updated: '2026-12-28T07:07:18+05:30', events: [event] }, NOW);
    assert.ok(
      problems.some((p) => p.startsWith('version must be a whole number')),
      `version ${JSON.stringify(version)} should be refused, got ${JSON.stringify(problems)}`
    );
  }
});

test('a timestamp with no zone is still refused before the age is considered', () => {
  const problems = check(list('2026-12-28T07:05:00'), NOW);
  assert.ok(problems.some((p) => /zone offset/.test(p)));
});

test('the same event listed twice under two ids is refused', () => {
  const twin = { ...event, id: 'luma-x-copy' };
  const problems = check({ version: 1, updated: '2026-12-28T07:05:00+05:30', events: [event, twin] }, NOW);
  assert.strictEqual(problems.length, 1);
  assert.match(problems[0], /listed twice/);
});

test('one link can carry two events at different times', () => {
  // the live list has a workshop and the hackathon it leads to behind one Luma link
  const later = { ...event, id: 'luma-x-main', title: 'The hackathon itself', start: '2027-03-05T09:00:00+05:30', end: '2027-03-05T17:00:00+05:30' };
  assert.deepStrictEqual(check({ version: 1, updated: '2026-12-28T07:05:00+05:30', events: [event, later] }, NOW), []);
});

test('a stamp in the future is refused, because it turns off both guards', () => {
  // Two hours ahead of NOW. Nothing else is wrong with the list, and without this check it
  // passes: it is not old, and an event that ended this morning is not "before the refresh".
  const problems = check(list('2026-12-28T12:00:00+05:30'), NOW);
  assert.strictEqual(problems.length, 1);
  assert.match(problems[0], /in the future/);
});

test('a few minutes of clock skew is not a failure', () => {
  assert.deepStrictEqual(check(list('2026-12-28T10:05:00+05:30'), NOW), []);
});
