import test from "node:test";
import assert from "node:assert/strict";
import { airMs, hasAired, daysUntil, localDay, airPhrase, relTime, fmtDate, yearOf, DAY_MS, airedYet, stillToCome } from "../public/js/domain/dates.js";

const NOW = Date.UTC(2024, 5, 15);

test("airMs parses a calendar date as UTC midnight", () => {
  assert.equal(airMs("2024-01-02"), Date.UTC(2024, 0, 2));
  assert.equal(airMs(""), null);
  assert.equal(airMs(null), null);
  assert.equal(airMs("2024-1-2"), null, "TMDB and TVmaze both zero-pad; anything else is malformed");
  assert.equal(airMs(20240102), null);
});

test("hasAired treats a missing air date as not aired", () => {
  assert.equal(hasAired("2024-01-01", NOW), true);
  assert.equal(hasAired("2030-01-01", NOW), false);
  assert.equal(hasAired(null, NOW), false, "an unscheduled episode must never show up as watchable");
});

test("an episode airing today counts as aired", () => {
  assert.equal(hasAired("2024-06-15", NOW), true);
});

/* Built from local parts on purpose. "Today" is the viewer's calendar day, so a `now` written
   as a UTC instant tests the machine's timezone rather than the function. */
const todayAt = (h) => new Date(2024, 5, 15, h, 0).getTime();

test("daysUntil counts whole calendar days from today", () => {
  assert.equal(daysUntil("2024-06-18", todayAt(12)), 3);
  assert.equal(daysUntil("2024-06-12", todayAt(12)), -3);
  assert.equal(daysUntil(null, todayAt(12)), null);
});

/* The reported fault. At a quarter to seven in the evening, tomorrow's midnight is six hours
   off — under half a day — and dividing by 24 and rounding made that nought, so the schedule
   said "today" beneath a heading that said Friday. */
test("an episode dated tomorrow stays tomorrow all evening", () => {
  assert.equal(daysUntil("2024-06-16", todayAt(18)), 1);
  assert.equal(daysUntil("2024-06-16", new Date(2024, 5, 15, 23, 59).getTime()), 1);
  assert.equal(daysUntil("2024-06-15", todayAt(23)), 0, "and today is still today at the end of it");
});

test("localDay writes the day the viewer's own clock is on", () => {
  assert.equal(localDay(new Date(2024, 5, 16, 3, 0).getTime()), "2024-06-16");
  assert.equal(localDay(new Date(2024, 11, 1, 0, 30).getTime()), "2024-12-01");
  assert.equal(localDay(null), "");
});

test("relTime phrases both directions coarsely", () => {
  assert.equal(relTime(NOW - 30_000, NOW), "just now");
  assert.equal(relTime(NOW - 5 * 60_000, NOW), "5m ago");
  assert.equal(relTime(NOW - 3 * 3_600_000, NOW), "3h ago");
  assert.equal(relTime(NOW - DAY_MS, NOW), "yesterday");
  assert.equal(relTime(NOW + DAY_MS, NOW), "tomorrow");
  assert.equal(relTime(NOW - 3 * DAY_MS, NOW), "3 days ago");
  assert.equal(relTime(NOW - 14 * DAY_MS, NOW), "2w ago");
  assert.equal(relTime(NOW - 400 * DAY_MS, NOW), "1y ago");
  assert.equal(relTime(0, NOW), "", "never synced renders as nothing, not as 1970");
});

test("fmtDate renders a readable date and tolerates junk", () => {
  assert.equal(fmtDate("2024-03-11"), "11 Mar 2024");
  assert.equal(fmtDate("2024-12-01"), "1 Dec 2024");
  assert.equal(fmtDate(""), "");
  assert.equal(fmtDate("nope"), "");
});

test("yearOf pulls the year out of an air date", () => {
  assert.equal(yearOf("2008-01-20"), 2008);
  assert.equal(yearOf(null), null);
});

/* ---- the airing, in one phrase ---- */

test("with only a date, the phrase is the date", () => {
  assert.equal(airPhrase("2026-12-11", null, false), "Airs Fri 11 Dec");
  assert.equal(airPhrase("2026-12-11", null, true), "11 Dec 2026");
  assert.equal(airPhrase(null, null, false), "No date yet");
  assert.equal(airPhrase("", 123, true), "No date yet", "an instant with no date behind it says nothing");
});

test("with an hour, the day and the hour come off the same clock", () => {
  // Built from local parts, so the assertion holds wherever the suite runs. The network's date
  // is deliberately the day before: that is the case the phrase exists to keep honest.
  const airAt = new Date(2026, 11, 11, 3, 0).getTime();
  const said = airPhrase("2026-12-10", airAt, false);
  assert.ok(said.startsWith("Airs Fri 11 Dec at "), `the reader's Friday, not the network's Thursday: ${said}`);
  assert.ok(/\d/.test(said.split(" at ")[1]), "and a time of day after it");

  const past = airPhrase("2026-12-10", airAt, true);
  assert.ok(past.startsWith("11 Dec 2026 at "), past);
});

/* ---- an episode's own hour ----
 *
 * The fault: a calendar date becomes an instant at midnight UTC, so an episode that goes out at
 * one in the afternoon counted as aired from one in the morning for a reader an hour east of
 * London. The home page offered it as the next thing to watch, and Coming up had already
 * dropped it. */
const at = (y, mo, d, h, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();

test("an episode with an hour on record has not aired before that hour", () => {
  const ep = { air: "2026-12-11", airAt: at(2026, 12, 11, 13) };
  assert.equal(airedYet(ep, at(2026, 12, 11, 9)), false, "four hours before it starts");
  assert.equal(stillToCome(ep, at(2026, 12, 11, 9)), true);
});

test("and has aired once the hour has passed", () => {
  const ep = { air: "2026-12-11", airAt: at(2026, 12, 11, 13) };
  assert.equal(airedYet(ep, at(2026, 12, 11, 14)), true);
  assert.equal(stillToCome(ep, at(2026, 12, 11, 14)), false);
});

test("the minute itself counts as out", () => {
  const ep = { air: "2026-12-11", airAt: at(2026, 12, 11, 13) };
  assert.equal(airedYet(ep, at(2026, 12, 11, 13)), true);
  assert.equal(stillToCome(ep, at(2026, 12, 11, 13)), false);
});

/* No hour on record is most of the catalogue: TMDB publishes none. The calendar date stands,
   exactly as it did before, because a date beats nothing and an invented hour is a lie.
 *
 * Asserted a clear day either side of the date rather than on it. A date-only air time is
 * midnight UTC by the oldest rule in this file, so which side of it a given local hour falls on
 * depends on the reader's offset — that is the behaviour being preserved here, not the one being
 * pinned down. */
test("with no hour on record the calendar date decides, as it always did", () => {
  const ep = { air: "2026-12-11", airAt: null };
  assert.equal(airedYet(ep, at(2026, 12, 13, 12)), true, "two days later");
  assert.equal(stillToCome(ep, at(2026, 12, 13, 12)), false);
  assert.equal(airedYet(ep, at(2026, 12, 9, 12)), false, "two days earlier");
  assert.equal(stillToCome(ep, at(2026, 12, 9, 12)), true);
});

/* An undated episode is neither out nor known to be coming — the catalogue has not said. That
   is what lets somebody tick off an episode they have watched and the catalogue has not dated. */
test("an undated episode is neither aired nor still to come", () => {
  const ep = { air: null, airAt: null };
  assert.equal(airedYet(ep, at(2026, 12, 11, 9)), false);
  assert.equal(stillToCome(ep, at(2026, 12, 11, 9)), false);
});

test("nothing at all is handled rather than thrown at", () => {
  assert.equal(airedYet(null, at(2026, 12, 11, 9)), false);
  assert.equal(stillToCome(undefined, at(2026, 12, 11, 9)), false);
});
