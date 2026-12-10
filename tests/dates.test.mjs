import test from "node:test";
import assert from "node:assert/strict";
import { airMs, hasAired, daysUntil, localDay, airPhrase, relTime, fmtDate, yearOf, DAY_MS } from "../public/js/domain/dates.js";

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
