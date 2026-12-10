// What's coming — the other half of the question Up next answers.
//
// This needs no new network call. Catalogues ship announced-but-unaired episodes in the same
// payload as the rest, air dates included, so everything here is a query over metadata the
// cache already holds. That also means it works offline.
//
// Pure functions over vault records plus cached metadata, like the rest of domain/.
import { episodeList } from "./progress.js";
import { hasAired, airMs, daysUntil, localDay } from "./dates.js";

/* When an episode starts, and which day that is for the person reading.
 *
 * Where the catalogue publishes the airing as an instant, that instant is the truth and the
 * day is the one it falls on locally — a show that goes out at nine on a Thursday night in New
 * York is a Friday morning in Belgrade, and filing it under Thursday there would put a heading
 * and a clock time on the same row that disagree. Where there is only a calendar date, nothing
 * changes: the date is read as written.
 *
 * Deliberately only the schedule. Whether an episode has aired, and so whether it can be
 * ticked off, still goes by the calendar date everywhere else — that question is about the
 * catalogue's record, not about the reader's clock. */
const airInstant = (ep) => (Number.isFinite(ep.airAt) ? ep.airAt : airMs(ep.air));
const airDay = (ep) => (Number.isFinite(ep.airAt) ? localDay(ep.airAt) : ep.air);

// How far ahead to look by default. Catalogues occasionally carry a placeholder date years
// out, and listing those as "coming up" is noise rather than news. Anything past the horizon
// is reported as a count instead of being silently dropped.
export const DEFAULT_HORIZON_DAYS = 120;

/* Which shows appear. Dropped shows are the only ones excluded: you said you're not watching
   them, so their schedule isn't news. A paused or planned show still is — knowing a show
   you've shelved comes back next week is exactly when you'd unpause it. */
const scheduled = (show) => show && show.st !== "dropped";

// Every unaired episode across the library, soonest first.
//
// Returns { rows, beyond } — `beyond` counts episodes scheduled past the horizon, so a
// truncated list can say so rather than pretending it's complete.
export function upcomingList(shows, metaOf, { specials = false, now = Date.now(), days = DEFAULT_HORIZON_DAYS } = {}) {
  const rows = [];
  let beyond = 0;

  for (const show of shows || []) {
    if (!scheduled(show)) continue;
    const meta = metaOf(show.id);
    if (!meta) continue;                       // metadata not fetched yet; appears once it is

    for (const ep of episodeList(meta, specials)) {
      if (hasAired(ep.air, now)) continue;
      const at = airInstant(ep);
      if (at === null) continue;               // announced but unscheduled — nothing to put on a date
      const air = airDay(ep);
      const inDays = daysUntil(air, now);
      if (inDays > days) { beyond++; continue; }
      rows.push({ show, meta, ep, air, at, inDays });
    }
  }

  rows.sort((a, b) => a.at - b.at || a.show.name.localeCompare(b.show.name) || a.ep.s - b.ep.s || a.ep.e - b.ep.e);
  return { rows, beyond };
}

// Group the queue by calendar day, because that's how a schedule is read: everything landing
// on one date belongs under one heading.
export function groupByDate(rows) {
  const days = new Map();
  for (const row of rows) {
    if (!days.has(row.air)) days.set(row.air, { date: row.air, at: row.at, inDays: row.inDays, rows: [] });
    days.get(row.air).rows.push(row);
  }
  return [...days.values()].sort((a, b) => a.at - b.at);
}

// The next unaired episode of one show, for a "returns in 12 days" line. Distinct from
// progress.upcoming() only in that it also reports how far away it is.
export function returnsIn(show, meta, { specials = false, now = Date.now() } = {}) {
  for (const ep of episodeList(meta, specials)) {
    if (hasAired(ep.air, now)) continue;
    const at = airInstant(ep);
    if (at === null) continue;
    const air = airDay(ep);
    return { ep, air, at, inDays: daysUntil(air, now) };
  }
  return null;
}

// A premiere is the first episode of a season — the arrival worth calling out, as opposed to
// the next instalment of a run already in progress.
export const isPremiere = (row) => row.ep.e === 1;
