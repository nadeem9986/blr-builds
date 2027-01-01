#!/usr/bin/env node
'use strict';

/**
 * Checks the bundled event list before it is published.
 *
 * events.json is rewritten by the 7 AM scan, so the mistakes that reach the
 * widget are the ones a generator makes: a naive timestamp the widget reads in
 * the phone's zone, an id that repeats so a slot is lost, an end before its
 * start, or a list where every event has already ended and the widget goes blank.
 *
 *   node scripts/check-events.js [path]
 *
 * Exit 0 when the list can be shipped, 1 with one line per problem otherwise.
 */

const fs = require('fs');
const path = require('path');

const OFFSET = /(?:Z|[+-]\d\d:\d\d)$/;
const MODES = new Set(['blr', 'online']);
// One daily refresh plus slack for a late scan.
const STALE_HOURS = 26;

function check(list, now) {
  const problems = [];
  const fail = (message) => problems.push(message);

  if (!list || typeof list !== 'object' || Array.isArray(list)) {
    fail('the file is not an object with updated, version and events');
    return problems;
  }
  // The message above promises a version, and the widget reads it, but nothing checked it:
  // a list with no version, or a version that is a string, passed every other check and
  // shipped. A whole number from 1 is the only shape the widget can read.
  if (!Number.isInteger(list.version) || list.version < 1) {
    fail(`version must be a whole number of 1 or more, got ${JSON.stringify(list.version)}`);
  }
  if (typeof list.updated !== 'string' || !OFFSET.test(list.updated) || Number.isNaN(Date.parse(list.updated))) {
    fail(`updated must be a timestamp with a zone offset, got ${JSON.stringify(list.updated)}`);
  }
  if (!Array.isArray(list.events) || !list.events.length) {
    fail('events must be a non-empty array');
    return problems;
  }

  // events.json is rewritten by the 7 AM scan. A list stamped more than a day ago means
  // that scan has not run: the events in it may still be in the future, so every other
  // check passes and the widget serves a stale calendar with no warning.
  const stamped = Date.parse(list.updated);
  if (!Number.isNaN(stamped) && now - stamped > STALE_HOURS * 3600 * 1000) {
    const hours = Math.round((now - stamped) / 3600000);
    fail(`updated is ${hours} hours old, so the daily scan has not refreshed this list`);
  }
  // A stamp in the future turns off both guards: the list is never old, and the "ended before
  // the refresh" check below compares against a moment that has not happened, so rows that
  // have already finished pass it. A clock wrong by a day, or a zone written the wrong way
  // round, is worth stopping for. Ten minutes of skew is allowed.
  if (!Number.isNaN(stamped) && stamped - now > 10 * 60 * 1000) {
    fail(`updated is in the future (${list.updated}), so the scan's clock is wrong and this list cannot be trusted`);
  }

  const seen = new Map();
  const seenUrls = new Map(); // url + start time -> first index
  let live = 0;

  list.events.forEach((event, index) => {
    const where = event && event.id ? event.id : `events[${index}]`;
    if (!event || typeof event !== 'object') {
      fail(`${where}: not an object`);
      return;
    }
    if (typeof event.id !== 'string' || !event.id.trim()) fail(`${where}: no id`);
    else if (seen.has(event.id)) fail(`${where}: id repeats, first used at events[${seen.get(event.id)}]`);
    else seen.set(event.id, index);

    if (typeof event.title !== 'string' || !event.title.trim()) fail(`${where}: no title`);
    if (!MODES.has(event.mode)) fail(`${where}: mode is ${JSON.stringify(event.mode)}, not blr or online`);
    // A Bengaluru event with no venue is not something anyone can go to, and the card
    // renders it as a title with a dangling separator after it.
    else if (event.mode === 'blr' && (typeof event.venue !== 'string' || !event.venue.trim())) {
      fail(`${where}: a blr event needs a venue, got ${JSON.stringify(event.venue)}`);
    }
    if (typeof event.url !== 'string' || !/^https?:\/\//.test(event.url)) fail(`${where}: url is not a link`);
    // The scan adds a row per link. When the same event comes back under a new id it is
    // in the list twice, and the widget shows the same meetup in two slots.
    // The same link can carry two related events (a workshop and the hackathon it leads
    // to), so only a row that repeats a link *and* a start time is the same listing twice.
    else {
      const key = `${event.url}|${event.start}`;
      if (seenUrls.has(key)) fail(`${where}: the same link at the same start time is listed twice, first at events[${seenUrls.get(key)}]`);
      else seenUrls.set(key, index);
    }

    const start = Date.parse(event.start);
    const end = Date.parse(event.end);
    if (typeof event.start !== 'string' || !OFFSET.test(event.start) || Number.isNaN(start)) {
      fail(`${where}: start must be a timestamp with a zone offset, got ${JSON.stringify(event.start)}`);
    }
    if (typeof event.end !== 'string' || !OFFSET.test(event.end) || Number.isNaN(end)) {
      fail(`${where}: end must be a timestamp with a zone offset, got ${JSON.stringify(event.end)}`);
    }
    if (!Number.isNaN(start) && !Number.isNaN(end) && end < start) fail(`${where}: ends before it starts`);
    // An event that ends in the minute it starts has no time range for the widget to show:
    // it prints the same clock twice, which reads as a broken row rather than an instant.
    else if (!Number.isNaN(start) && !Number.isNaN(end) && end === start) {
      fail(`${where}: starts and ends at the same moment, so there is no time range to show`);
    }

    if (event.deadline !== undefined) {
      if (typeof event.deadline !== 'string' || !OFFSET.test(event.deadline) || Number.isNaN(Date.parse(event.deadline))) {
        fail(`${where}: deadline must be a timestamp with a zone offset, got ${JSON.stringify(event.deadline)}`);
      }
    }

    if (!Number.isNaN(end) && end >= now) live += 1;
    // The scan drops the events that have ended, so a list stamped at 07:07 should not
    // carry one that finished before that. A single stale row among live ones used to
    // pass every other check, and the widget showed an event that had already happened.
    if (!Number.isNaN(end) && !Number.isNaN(stamped) && end < stamped - 3600000) {
      fail(`${where}: ended before this list was refreshed (${event.end}), so the scan should have dropped it`);
    }
  });

  if (!live) fail('every event has already ended, so the widget would have nothing to show');
  return problems;
}

if (require.main === module) {
  const file = process.argv[2] || path.join(__dirname, '..', 'events.json');
  let list;
  try {
    list = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    console.error(`${file}: ${error.message}`);
    process.exit(1);
  }
  const problems = check(list, Date.now());
  if (problems.length) {
    problems.forEach((problem) => console.error(problem));
    console.error(`\n${problems.length} problem(s) in ${file}`);
    process.exit(1);
  }
  console.log(`${file}: ${list.events.length} events, all renderable`);
}

module.exports = { check };
