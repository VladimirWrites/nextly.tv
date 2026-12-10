// Which cached records get asked for again.
//
// This rule decides whether a field added to the app ever reaches the people already using it.
// It got that wrong once — see wantsRefetch — and the symptom was a feature that worked in
// every test and appeared for nobody.
import test from "node:test";
import assert from "node:assert/strict";
import { wantsRefetch, wrongShape, isStale, SHAPE } from "../public/js/io/cache.js";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 10);
const held = (over = {}) => ({ shape: SHAPE, status: "Running", ...over });

test("a record written before a field existed is incomplete, whatever its age", () => {
  assert.equal(wrongShape({ shape: SHAPE - 1 }), true);
  assert.equal(wrongShape({ shape: SHAPE }), false);
  assert.equal(wrongShape({}), true, "a record with no shape at all predates the idea");
  assert.equal(wrongShape(null), true);
});

/* The fault. The feed says this show has not changed upstream — which is true, and beside the
   point: the record is missing a field the app has started carrying, and no feed will ever
   report that. */
test("the shape is asked before the catalogue's feed, not after it", () => {
  const behind = held({ shape: SHAPE - 1 });
  assert.equal(
    wantsRefetch(behind, NOW - 60_000, { known: true, upstreamAt: NOW - DAY * 400, now: NOW }),
    true,
    "fetched a minute ago, unchanged upstream for a year, and still owed a field",
  );
});

test("a current record the feed reports as unchanged is left alone", () => {
  assert.equal(
    wantsRefetch(held(), NOW - 60_000, { known: true, upstreamAt: NOW - DAY * 400, now: NOW }),
    false,
  );
});

test("a current record the feed reports as changed is refetched", () => {
  assert.equal(
    wantsRefetch(held(), NOW - DAY, { known: true, upstreamAt: NOW - 60_000, now: NOW }),
    true,
  );
});

test("a show the feed says nothing about falls back to its age", () => {
  assert.equal(wantsRefetch(held(), NOW - 60_000, { known: true, upstreamAt: null, now: NOW }), false,
    "the feed covers this catalogue and did not list it: nothing has changed");
  assert.equal(wantsRefetch(held(), NOW - 2 * DAY, { known: false, now: NOW }), true,
    "no feed at all, and a running show a day old is worth asking about");
  assert.equal(wantsRefetch(held(), NOW - 60_000, { known: false, now: NOW }), false);
});

test("nothing held is always fetched", () => {
  assert.equal(wantsRefetch(null, 0, { known: true, upstreamAt: NOW, now: NOW }), true);
  assert.equal(isStale(null, NOW, NOW), true);
});

test("a finished show is asked about rarely, a running one often", () => {
  const ended = held({ status: "Ended" });
  assert.equal(isStale(ended, NOW - 2 * DAY, NOW), false);
  assert.equal(isStale(ended, NOW - 40 * DAY, NOW), true);
  assert.equal(isStale(held(), NOW - 2 * DAY, NOW), true);
});
