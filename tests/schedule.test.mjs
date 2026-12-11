// The "coming up" query. Everything here reads metadata the cache already holds, so the
// tests are pure — no network, no stubs.
import test from "node:test";
import assert from "node:assert/strict";
import { upcomingList, groupByDate, returnsIn, isPremiere, DEFAULT_HORIZON_DAYS } from "../public/js/domain/schedule.js";
import { showFixture, metaFixture } from "./helpers.mjs";

/* Midday on the fixture's date, read off whatever clock the suite is running on.
 *
 * The schedule counts days from the reader's own calendar date — "tomorrow" is a statement
 * about the day their phone says it is — so a `now` written as a UTC instant makes these
 * tests assert the machine's timezone instead of the behaviour. Noon keeps a day's arithmetic
 * clear of both midnights and of the hour that daylight saving moves. */
const NOW = new Date(2024, 5, 1, 12, 0).getTime();

// The fixture's unaired episodes at NOW (2024-06-01): 2x2 airs 2030-01-01, 2x3 has no date.
const at = { now: NOW };

const pad = (n) => String(n).padStart(2, "0");
const dayString = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

// A show with episodes at known distances from "now", for horizon and ordering tests.
function scheduleMeta(offsetsInDays, { name = "Sched" } = {}) {
  const day = 86_400_000;
  return {
    key: "tvmaze:9",
    src: "tvmaze",
    ref: 9,
    name,
    status: "Running",
    seasons: [{
      n: 1,
      episodes: offsetsInDays.map((d, i) => ({
        e: i + 1,
        name: `Ep ${i + 1}`,
        air: dayString(NOW + d * day),
      })),
    }],
  };
}

test("upcomingList returns only episodes that haven't aired", () => {
  const show = showFixture([]);
  // A wide window, so this tests airing status rather than the horizon.
  const { rows } = upcomingList([show], () => metaFixture(), { now: NOW, days: 9999 });
  assert.deepEqual(rows.map((r) => r.ep.key), ["2x2"], "2x3 has no air date, and the rest are out");
});

/* Where the catalogue publishes the airing to the minute, the row belongs to the day that
   instant falls on for whoever is reading it — nine on a Thursday night in New York is Friday
   morning in Belgrade, and a heading and a clock time on one row must not disagree. */
test("an episode is filed under the day it lands on for the reader", () => {
  const now = new Date(2026, 11, 14, 12, 0).getTime();     // Mon 14 Dec, on the reader's clock
  const airAt = new Date(2026, 11, 18, 3, 0).getTime();    // Fri 18 Dec, 3am, on the same clock
  const meta = metaFixture({
    status: "Running",
    seasons: [{ n: 1, episodes: [{ e: 1, name: "Game On", air: "2026-12-17", airAt }] }],
  });
  const { rows } = upcomingList([showFixture([])], () => meta, { now, days: 9999 });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].air, "2026-12-18", "the network's Thursday is the reader's Friday");
  assert.equal(rows[0].at, airAt);
  assert.equal(rows[0].inDays, 4);
});

test("with no hour on record the calendar date stands as written", () => {
  const now = new Date(2026, 11, 14, 12, 0).getTime();
  const meta = metaFixture({
    status: "Running",
    seasons: [{ n: 1, episodes: [{ e: 1, name: "Game On", air: "2026-12-17" }] }],
  });
  const { rows } = upcomingList([showFixture([])], () => meta, { now, days: 9999 });
  assert.equal(rows[0].air, "2026-12-17");
  assert.equal(rows[0].inDays, 3);
});

test("an episode with no air date is never scheduled", () => {
  const meta = metaFixture({ seasons: [{ n: 1, episodes: [{ e: 1, name: "TBA", air: null }] }] });
  const { rows } = upcomingList([showFixture([])], () => meta, at);
  assert.equal(rows.length, 0, "there is no date to file it under");
});

test("episodes are ordered soonest first, across shows", () => {
  const a = showFixture([], { id: "tvmaze:a", name: "A" });
  const b = showFixture([], { id: "tvmaze:b", name: "B" });
  const metaOf = (id) => (id === "tvmaze:a" ? scheduleMeta([10, 3], { name: "A" }) : scheduleMeta([5], { name: "B" }));
  const { rows } = upcomingList([a, b], metaOf, at);
  assert.deepEqual(rows.map((r) => r.inDays), [3, 5, 10]);
});

test("each row carries how many days away it is", () => {
  const { rows } = upcomingList([showFixture([])], () => scheduleMeta([45]), at);
  assert.equal(rows[0].inDays, 45);
  assert.equal(rows[0].air, dayString(NOW + 45 * 86_400_000));
});

test("an episode airing today counts as out, not coming up", () => {
  const { rows } = upcomingList([showFixture([])], () => scheduleMeta([0]), at);
  assert.equal(rows.length, 0);
});

test("dropped shows are left off the schedule; paused and planned stay on it", () => {
  const metaOf = () => scheduleMeta([7]);
  const of = (st) => upcomingList([showFixture([], { st })], metaOf, at).rows.length;
  assert.equal(of("active"), 1);
  assert.equal(of("paused"), 1, "knowing a shelved show is back is exactly when you'd unpause it");
  assert.equal(of("planned"), 1);
  assert.equal(of("dropped"), 0);
});

test("shows whose metadata hasn't loaded yet are skipped rather than crashing", () => {
  assert.deepEqual(upcomingList([showFixture([])], () => null, at).rows, []);
});

test("episodes past the horizon are counted, not silently dropped", () => {
  const { rows, beyond } = upcomingList([showFixture([])], () => scheduleMeta([10, 400]), at);
  assert.deepEqual(rows.map((r) => r.inDays), [10]);
  assert.equal(beyond, 1, "a truncated list has to be able to say so");
});

test("the horizon is adjustable", () => {
  const metaOf = () => scheduleMeta([10, 400]);
  const wide = upcomingList([showFixture([])], metaOf, { now: NOW, days: 500 });
  assert.equal(wide.rows.length, 2);
  assert.equal(wide.beyond, 0);
  assert.equal(DEFAULT_HORIZON_DAYS, 120);
});

test("specials stay off the schedule unless they're switched on", () => {
  const meta = {
    key: "tvmaze:9", src: "tvmaze", ref: 9, name: "S", status: "Running",
    seasons: [{ n: 1, episodes: [{ e: 1, air: "2030-01-01", special: true }] }],
  };
  assert.equal(upcomingList([showFixture([])], () => meta, { now: NOW, days: 9999 }).rows.length, 0);
  assert.equal(upcomingList([showFixture([])], () => meta, { now: NOW, days: 9999, specials: true }).rows.length, 1);
});

test("groupByDate collects everything landing on one day under one heading", () => {
  const a = showFixture([], { id: "tvmaze:a", name: "A" });
  const b = showFixture([], { id: "tvmaze:b", name: "B" });
  const metaOf = (id) => (id === "tvmaze:a" ? scheduleMeta([7], { name: "A" }) : scheduleMeta([7, 14], { name: "B" }));
  const days = groupByDate(upcomingList([a, b], metaOf, at).rows);

  assert.equal(days.length, 2);
  assert.equal(days[0].rows.length, 2, "two shows air the same day");
  assert.deepEqual(days[0].rows.map((r) => r.show.name), ["A", "B"], "same day sorts by name");
  assert.equal(days[0].inDays, 7);
  assert.equal(days[1].inDays, 14);
});

test("returnsIn reports the next episode and its distance", () => {
  const r = returnsIn(showFixture([]), scheduleMeta([45]), at);
  assert.equal(r.inDays, 45);
  assert.equal(r.ep.e, 1);
});

test("returnsIn is null when nothing is scheduled", () => {
  const meta = metaFixture({ seasons: [{ n: 1, episodes: [{ e: 1, air: "2020-01-01" }] }] });
  assert.equal(returnsIn(showFixture([]), meta, at), null);
});

test("returnsIn skips an undated episode to find a dated one", () => {
  const meta = {
    key: "tvmaze:9", src: "tvmaze", ref: 9, name: "S", status: "Running",
    seasons: [{ n: 2, episodes: [{ e: 1, air: null }, { e: 2, air: "2030-01-01" }] }],
  };
  assert.equal(returnsIn(showFixture([]), meta, at).ep.e, 2);
});

test("a first episode reads as a premiere", () => {
  const { rows } = upcomingList([showFixture([])], () => scheduleMeta([7, 14]), at);
  assert.equal(isPremiere(rows[0]), true);
  assert.equal(isPremiere(rows[1]), false);
});

/* ---- the hour, not the day ----
 *
 * Coming up dropped an episode at midnight UTC on its air date, hours before it went out — the
 * other half of the same fault that had the home page calling it aired. */
const localAt = (y, mo, d, h, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();

const airingAtOne = () => metaFixture({
  key: "tvmaze:9", status: "Running",
  seasons: [{ n: 2, episodes: [
    { e: 7, name: "Today, at one", air: "2026-12-11", airAt: localAt(2026, 12, 11, 13), runtime: 55 },
    { e: 8, name: "Next week", air: "2026-12-18", airAt: localAt(2026, 12, 18, 13), runtime: 55 },
  ] }],
});

test("an episode airing later today is still coming up", () => {
  const meta = airingAtOne();
  const out = upcomingList([showFixture()], () => meta, { now: localAt(2026, 12, 11, 9) });
  assert.deepEqual(out.rows.map((r) => r.ep.key), ["2x7", "2x8"]);
});

test("and has left coming up once it has gone out", () => {
  const meta = airingAtOne();
  const out = upcomingList([showFixture()], () => meta, { now: localAt(2026, 12, 11, 14) });
  assert.deepEqual(out.rows.map((r) => r.ep.key), ["2x8"]);
});

/* The boundary is the minute itself, not the day either side of it. */
test("it leaves at the minute it starts", () => {
  const meta = airingAtOne();
  const held = upcomingList([showFixture()], () => meta, { now: localAt(2026, 12, 11, 12, 59) });
  assert.ok(held.rows.some((r) => r.ep.key === "2x7"), "a minute before");
  const gone = upcomingList([showFixture()], () => meta, { now: localAt(2026, 12, 11, 13) });
  assert.ok(!gone.rows.some((r) => r.ep.key === "2x7"), "and on the minute");
});
