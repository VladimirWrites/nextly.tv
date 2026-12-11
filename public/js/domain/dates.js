// Date helpers. Air dates arrive from TMDB as "YYYY-MM-DD" with no timezone, so they're
// treated as calendar dates in UTC — comparing them to a UTC "today" keeps an episode from
// looking unaired to a user who is merely west of the airing timezone.

export const DAY_MS = 86_400_000;

// "YYYY-MM-DD" -> epoch millis at UTC midnight, or null if absent/malformed.
export function airMs(d) {
  if (!d || typeof d !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  if (!m) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  return Number.isNaN(t) ? null : t;
}

// Has this episode aired as of `now`? An episode with no air date is treated as NOT aired:
// TMDB leaves the field empty for announced-but-unscheduled episodes, and showing those as
// "watch tonight" is worse than omitting a rare data gap.
export function hasAired(d, now = Date.now()) {
  const t = airMs(d);
  return t !== null && t <= now;
}

/* Still to come — which is not the same as "has not aired".

   An episode with no date on record has not aired by any test this app can make, and it is also
   not known to be in the future: the catalogue simply does not say. Treating the two alike meant
   an undated episode could not be ticked off in the list, while the same episode's own page
   would happily mark it — the person watching knows something the catalogue does not. */
export const isUpcoming = (d, now = Date.now()) => {
  const t = airMs(d);
  return t !== null && t > now;
};

/* ---- an episode, rather than a date ----
 *
 * The two above take a calendar date, which is all TMDB offers and all this app used to hold.
 * A calendar date becomes an instant at midnight UTC, so "has it aired" turned true the moment
 * the air date began anywhere east of London — twelve hours before a show that goes out at one
 * in the afternoon. The home page offered this week's Dexter as the next thing to watch from
 * one in the morning, the season counted it among what had aired, and it had already dropped
 * off Coming up.
 *
 * Where the catalogue publishes the airing to the minute, that is the answer. TVmaze does;
 * TMDB does not, and there the calendar date stands as before, because a date is still better
 * than nothing and guessing an hour would be inventing a fact.
 *
 * Still to come is not the opposite of has aired. An episode with no date has not aired by any
 * test this app can make, and is also not known to be in the future: the catalogue simply does
 * not say. Keeping the two apart is what lets somebody tick off an undated episode they have
 * watched — see isUpcoming above. */
export const airedYet = (ep, now = Date.now()) =>
  (ep && Number.isFinite(ep.airAt) ? ep.airAt <= now : hasAired(ep && ep.air, now));

export const stillToCome = (ep, now = Date.now()) =>
  (ep && Number.isFinite(ep.airAt) ? ep.airAt > now : isUpcoming(ep && ep.air, now));

/* The viewer's own calendar day, as the UTC midnight that stands for it. Air dates are held
   as calendar dates rather than instants, so the only way to compare one with "today" is to
   turn today into a calendar date too — the viewer's, off the clock they are reading. */
const todayMs = (now) => {
  const d = new Date(now);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
};

/* Whole calendar days from today to an air date, positive for the future.
 *
 * Days apart on a calendar, not hours divided by 24 and rounded. It was the latter, and the
 * rounding is the whole bug: an episode dated tomorrow is under twelve hours away from any
 * evening, so `Math.round` made it zero and the schedule announced "today" under a heading
 * that said Friday. Two midnights subtract to an exact number of days and nothing rounds. */
export const daysUntil = (d, now = Date.now()) => {
  const t = airMs(d);
  return t === null ? null : Math.round((t - todayMs(now)) / DAY_MS);
};

// "YYYY-MM-DD" for an instant, read off the viewer's own clock — the day they would say it is.
const pad = (n) => String(n).padStart(2, "0");
export const localDay = (ms) => {
  if (!Number.isFinite(ms)) return "";
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/* The time of day an episode starts where the viewer is, when the catalogue knows it to the
   minute. Written the way their own system writes times, so a reader in Belgrade gets 03:00
   and one in Chicago gets 8:00 PM. */
export const fmtClock = (ms) => {
  if (!Number.isFinite(ms)) return "";
  try {
    return new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  } catch (e) {
    return "";
  }
};

// Compact relative phrasing for air dates and sync times. Deliberately coarse: the exact
// minute never matters here, and vagueness reads better than false precision.
export function relTime(ms, now = Date.now()) {
  if (!ms) return "";
  const diff = ms - now;
  const abs = Math.abs(diff);
  const past = diff < 0;
  if (abs < 60_000) return past ? "just now" : "in a moment";
  const mins = Math.round(abs / 60_000);
  if (mins < 60) return past ? `${mins}m ago` : `in ${mins}m`;
  const hrs = Math.round(abs / 3_600_000);
  if (hrs < 24) return past ? `${hrs}h ago` : `in ${hrs}h`;
  const days = Math.round(abs / DAY_MS);
  if (days === 1) return past ? "yesterday" : "tomorrow";
  if (days < 7) return past ? `${days} days ago` : `in ${days} days`;
  if (days < 31) {
    const w = Math.round(days / 7);
    return past ? `${w}w ago` : `in ${w}w`;
  }
  if (days < 365) {
    const mo = Math.round(days / 30);
    return past ? `${mo}mo ago` : `in ${mo}mo`;
  }
  const y = Math.round(days / 365);
  return past ? `${y}y ago` : `in ${y}y`;
}

/* How far off something is, in the words a person would use, given a number of days. relTime
   above answers the same question from a moment; this one exists because the schedule already
   knows the gap in days and rounding a day count back into a timestamp to ask again would be
   a way of introducing an off-by-one.

   Coarser the further out it goes: eleven days is worth counting, eleven weeks is not, and
   nobody plans around "in 78 days". */
export function whenPhrase(inDays) {
  if (inDays <= 0) return "today";
  if (inDays === 1) return "tomorrow";
  if (inDays < 14) return `in ${inDays} days`;
  if (inDays < 60) return `in ${Math.round(inDays / 7)} weeks`;
  return `in ${Math.round(inDays / 30)} months`;
}

// "2024-03-11" -> "11 Mar 2024". Empty string for missing dates so callers can concatenate.
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function fmtDate(d) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || "");
  if (!m) return "";
  return `${+m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}`;
}

/* The years a season aired in, from the episodes themselves — no request for a /seasons
   endpoint that would answer the same thing. "2024", "2024–2025", or null for a season
   nothing has aired in yet. */
export function seasonYears(episodes) {
  const years = [...new Set((episodes || []).map((ep) => {
    const m = /^(\d{4})-/.exec((ep && ep.air) || "");
    return m ? m[1] : null;
  }).filter(Boolean))].sort();
  if (!years.length) return null;
  return years.length > 1 ? `${years[0]}–${years[years.length - 1]}` : years[0];
}

// "2024-03-11" -> "Mon 11 Mar". The form a schedule wants: the weekday is the part you
// actually plan around, and the year is noise for anything within a few months. Read in UTC
// to match airMs, so the label can't disagree with the day the episode was filed under.
export function fmtDay(d) {
  const t = airMs(d);
  if (t === null) return "";
  const dt = new Date(t);
  return `${WEEKDAYS[dt.getUTCDay()]} ${dt.getUTCDate()} ${MONTHS[dt.getUTCMonth()]}`;
}

/* When an episode went out, or goes out, as one phrase.
 *
 * Where the catalogue knows the hour, the day is read off the same instant as the time, so the
 * two cannot disagree: nine on a Thursday night in New York is Friday morning in Belgrade, and
 * "Thu 10 Dec at 03:00" would be two facts taken from two different clocks. Where it knows
 * only the date, the phrase is what it has always been.
 *
 * `aired` is passed in rather than worked out here, so the wording agrees with whether the
 * episode can be ticked off — that question is settled by the calendar date everywhere in this
 * app, and a page that says "Airs Friday" beside a tick box is worse than a coarse phrase. */
export function airPhrase(air, airAt, aired) {
  if (!air) return "No date yet";
  const exact = Number.isFinite(airAt);
  const day = exact ? localDay(airAt) : air;
  const at = exact ? ` at ${fmtClock(airAt)}` : "";
  return aired ? `${fmtDate(day)}${at}` : `Airs ${fmtDay(day)}${at}`;
}

export const yearOf = (d) => {
  const m = /^(\d{4})/.exec(d || "");
  return m ? +m[1] : null;
};
