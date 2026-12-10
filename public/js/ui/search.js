// Search — find a show in the active catalogue and start tracking it.
import { h, svg, ICON, mount, toast, posterFallback, poster } from "./dom.js";
import { state } from "../domain/store.js";
import * as cache from "../io/cache.js";
import { findShow, findLikeShow } from "../domain/schema.js";
import { fmtScore, isMovie } from "../domain/constants.js";
import { rankResults } from "../domain/relevance.js";
import * as meta from "../io/meta.js";
import { trackShow, trackMovie, markMovieNow } from "./actions.js";
import { empty } from "./upnext.js";
import { renderDiscover } from "./discover.js";

let query = "";
let open = false;        // the field is a button until asked for, as in the library
let results = [];
let status = "idle";     // idle | loading | done | error
let error = "";
let timer;
let inFlight = false;

/* Which search the rows on screen belong to.
 *
 * Every keystroke can start a request, and requests do not come back in the order they went
 * out: a catalogue answers "anora" in two seconds and "asdf" in two hundred milliseconds, so
 * the empty answer lands first and the old one lands on top of it. What you were left looking
 * at was the previous search's rows under the query you had just typed — and since the rows
 * were right for a question nobody could see, it read as the search ignoring you.
 *
 * So each run takes a number, and only the newest one is allowed to put anything on screen. */
let seq = 0;

/* Set from outside when a share arrives carrying a name and nothing else: the screen opens with
   the box already filled and the request already going. */
export function presetSearch(q) {
  query = q;
  open = true;
  status = "loading";
  results = [];
  forgetRows();
}

/* The toolbar's three nodes, built once and kept.
 *
 * A render used to build a new input and hand it to the toolbar, which meant the element the
 * caret was in got thrown away several times while a title was being typed: once when the
 * debounce fired, once when the answer came back. Focus was put back deliberately, but the
 * caret went to the end of the value, because that is all the old code knew how to aim at. So
 * going back into "Weak up dead man" to fix the first word moved the caret to the end of the
 * line as soon as the next render landed, and the correction was typed into the wrong place.
 *
 * Replacing an element also blurs it, and a blur mid-word is not only a caret: it closes a
 * phone keyboard and abandons whatever an input method was in the middle of composing.
 *
 * So the field is the same element for the life of the screen. Its handlers are reassigned on
 * every render, since they close over the render's own root and route helpers, but the node
 * itself — and the selection inside it — is never touched. The library screen has always
 * worked this way; this is the search screen catching up with it. */
let field = null;
let openBtn = null;
let closeBtn = null;

function theField(root, go, top) {
  if (!field) {
    field = h("input.field.lib-search", {
      type: "search",
      placeholder: "Search for a show",
      "aria-label": "Search for a show",
      autocomplete: "off",
    });
  }
  field.oninput = (e) => {
    query = e.target.value;
    clearTimeout(timer);
    // Debounced so typing a title is one request, not one per keystroke.
    timer = setTimeout(() => run(root, go, top), 320);
  };
  /* Only when it differs. Assigning value at all drops the selection to the end of the text,
     so writing the same string back over itself is the caret jump by another road. */
  if (field.value !== query) field.value = query;
  return field;
}

export function renderSearch(root, { go, top }) {
  /* Read before anything moves. Reusing the field means the restore at the bottom normally has
     nothing to do, but a caller that paints the box into a body rather than the toolbar still
     detaches it, and then the caret has to be put back where it was. */
  const wasFocused = !!field && document.activeElement === field;
  const at = wasFocused
    ? { start: field.selectionStart, end: field.selectionEnd, dir: field.selectionDirection || "none" }
    : null;

  const input = theField(root, go, top);

  /* The field lives in the toolbar, behind an icon, exactly as the library's does. Tapping
     the icon costs no more than tapping into an open field would, and it buys back the screen's
     name — which is worth more on the way in than an empty box is.

     No heading below it either: a search box explains itself, and a label above it only pushes
     the discovery rows further down. */
  if (!openBtn) {
    openBtn = h("button.btn.lib-btn", {
      type: "button",
      "aria-label": "Search for a show",
    }, [svg(ICON.search, "lib-btn-icon")]);
  }
  openBtn.onclick = () => {
    open = true;
    renderSearch(root, { go, top });
    field.focus();
  };

  if (!closeBtn) {
    closeBtn = h("button.btn.lib-btn", {
      type: "button",
      "aria-label": "Close search",
    }, [svg(ICON.x, "lib-btn-icon")]);
  }
  closeBtn.onclick = () => {
    open = false;
    query = "";
    results = [];
    status = "idle";
    forgetRows();
    renderSearch(root, { go, top });
  };

  const showing = open || !!query;
  if (top) {
    top.bar.classList.add("has-actions");
    top.bar.classList.toggle("is-searching", showing);
    /* Only when the slot does not already hold exactly this. replaceChildren takes every child
       out before putting any back, so handing it the field it is already holding would blur
       the field — which is the thing being avoided. */
    fill(top.actions, showing ? [input, closeBtn] : [openBtn]);
  }

  mount(root, top ? null : h("div.search-bar", [input]), body(root, go));

  // A query arriving from a share has had no keystroke to debounce, so it starts here.
  if (status === "loading" && !results.length && query.trim() && !inFlight) run(root, go, top);

  /* Focus, and the caret where it was rather than at the end — and equally when the box has
     just been emptied. The field's own clear button hands back an empty value, which used to
     mean the render that followed had no reason to focus anything and the keyboard went away
     mid-search. */
  if (showing && document.activeElement !== input && (wasFocused || query)) {
    input.focus();
    const max = input.value.length;
    input.setSelectionRange(
      at ? Math.min(at.start, max) : max,
      at ? Math.min(at.end, max) : max,
      at ? at.dir : "none",
    );
  }
}

// Children into a slot, left alone when they are already the children it has.
function fill(slot, want) {
  const have = slot.childNodes;
  if (have.length === want.length) {
    let same = true;
    for (let i = 0; i < want.length; i++) if (have[i] !== want[i]) { same = false; break; }
    if (same) return;
  }
  slot.replaceChildren(...want);
}

function body(root, go) {
  /* Typing does not empty the list. A catalogue takes a moment to answer, and clearing the
     results on every keystroke meant the screen spent most of the typing blank and then
     rebuilt itself — the rows that were about to be there anyway included.

     So a search in flight keeps whatever is on screen, and only a search with nothing behind
     it shows nothing. */
  if (status === "loading" && !results.length) return waiting();
  if (status === "error" && !results.length) return h("div.empty", [h("div.empty-title.t-title", { text: "Search failed" }), h("p", { text: error })]);
  if (status === "idle") {
    // An empty search box is a dead end. Offer something to look at instead.
    const host = h("div");
    renderDiscover(host, { go });
    return host;
  }
  if (!results.length) {
    return h("div.empty", [h("div.empty-title.t-title", { text: "No matches" }), h("p", { text: `Nothing matches “${query}”. Try the original-language title.` })]);
  }
  return resultList(results, go);
}

/* The shape of the answer, while the answer is on its way.
 *
 * A search with nothing behind it used to show an empty screen, and then rows appeared in it.
 * Between those two states there was nothing to look at and no reason to believe anything was
 * happening — on a slow answer it read as a search that had failed quietly.
 *
 * So the wait is drawn as what is being waited for: the same row, the same poster, the same
 * lines of text, in the same places. Nothing moves when the real rows replace these, because
 * they are the same size.
 *
 * `.pending` holds them back by a fifth of a second. Most answers are quicker than that, and a
 * skeleton that flashes for two frames reads as a fault rather than as patience.
 *
 * Hidden from a screen reader, which has no use for the shape of a thing: the container says
 * the one word that matters instead. */
const HOW_MANY = 5;

const waiting = () => h("div", { role: "status", "aria-label": "Searching" },
  Array.from({ length: HOW_MANY }, () => h("div.result.result-skel.pending", { "aria-hidden": "true" }, [
    h("div.result-poster.skeleton"),
    h("div.result-text", [
      h("span.skel-line.skeleton"),
      h("span.skel-line.skeleton"),
      h("span.skel-line.skeleton"),
      h("span.skel-line.skeleton"),
    ]),
    h("span.skel-act.skeleton"),
  ])));

/* The rows themselves, kept between one answer and the next.

   Half of what a catalogue returns for "break" is still there for "breaking", and rebuilding
   those rows throws away their pictures and builds them again — which is the flicker. A row is
   kept whenever the same show comes back, moved into its new place, and only a show that was
   not on screen before is built. */
const rows = new Map();

function resultList(list, go) {
  const box = h("div");
  const next = new Map();

  for (const r of list) {
    const had = rows.get(r.key);
    // Rebuilt only when what it says would change: whether it is tracked is the one thing
    // about a row that moves under it.
    const tracked = !!findLikeShow(state, r);
    const node = had && had.tracked === tracked ? had.node : result(r, go);
    next.set(r.key, { node, tracked });
    box.append(node);
  }

  rows.clear();
  for (const [k, v] of next) rows.set(k, v);
  return box;
}

// Nothing to keep once the screen is left or the query is dropped.
const forgetRows = () => rows.clear();

function result(r, go) {
  // Matched on the portable ids, and failing those on title and year, so a show already
  // held under the other catalogue's numbering reads as tracked rather than offering to add
  // a second copy of itself and then refusing.
  const held = findLikeShow(state, r);
  const tracked = !!held;
  // A movie opens a different page and is added by a different path; everything else about the
  // row is the same, which is the point of holding both in one list.
  const movie = isMovie(r);
  const route = movie ? "movie" : "show";
  // Everything drawn here is worth keeping: opening this row should not have to fetch the
  // picture the user is already looking at.
  cache.putHint(r);
  const src = r.poster;
  return h("div.result", [
    src ? poster("result-poster", src)
        : h("div.result-poster", [posterFallback(r.name, "sm")]),
    h("button.result-text", {
      type: "button",
      onclick: () => go(route, r.key),
      "aria-label": `Open ${r.name}`,
    }, [
      h("div.result-name.t-title", { text: r.name + (r.year ? ` (${r.year})` : "") }),
      r.rating ? h("div.result-score", { text: `${fmtScore(r.rating)} · ${r.ratingSource || ""}`.trim() }) : null,
      r.overview ? h("p.result-overview", { text: r.overview }) : null,
    ]),
    tracked
      ? h("button.btn.btn-sm.btn-ghost", { type: "button", text: "In library", onclick: () => go(route, held.id) })
      : movie ? movieActions(r, go) : h("button.btn.btn-sm.btn-primary", {
        type: "button",
        onclick: async (e) => {
          const btn = e.currentTarget;
          btn.disabled = true;
          try {
            const sh = await trackShow(r.key);
            // Adding can turn out to be a show already held under the other catalogue's
            // numbering. Opening it is the thing wanted; a refusal on its own is a dead end.
            if (sh && sh.id !== r.key) go(route, sh.id);
          } catch (err) {
            toast(err.message);
            btn.disabled = false;
          }
        },
      }, [svg(ICON.plus), "Track"]),
  ]);
}

/* What a film offers, which is not what a series offers.
 *
 * "Track" is a sentence about a series: it means follow this, and tell me when the next episode
 * lands. A film has no next episode. There are only two things anybody does with one — say they
 * have seen it, or put it aside for later — and a single button labelled Track answered neither
 * of them, then filed the film as planned and hoped that was the one meant.
 *
 * The same two words and the same two icons the film's own page uses, so the row and the page it
 * opens do not name the same action differently. */
function movieActions(r, go) {
  const act = (label, icon, run, primary) => h(`button.btn.btn-sm${primary ? ".btn-primary" : ""}.act`, {
    type: "button",
    // Carried whether or not the label is drawn: below the desktop width these are icons alone,
    // and an icon alone is unreadable to anything that does not have eyes.
    "aria-label": label,
    title: label,
    onclick: async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        const sh = await run();
        if (sh && sh.id !== r.key) go("movie", sh.id);
      } catch (err) {
        toast(err.message);
        btn.disabled = false;
      }
    },
  }, [svg(icon, "btn-icon"), h("span.act-label", { text: label })]);

  return h("div.result-acts", [
    act("Watch later", ICON.plus, () => trackMovie(r.key), false),
    act("Mark watched", ICON.check, () => markMovieNow(r.key, true), true),
  ]);
}

// The toolbar slots travel with every redraw, or the field it owns ends up rendered nowhere.
/* The toolbar slots travel with every redraw, or the field this owns ends up rendered nowhere.

   inFlight is what stops the render below from starting a second search while this one is
   still out — and it has to be cleared on every way out of here, including the early one. A
   request that returned by that path used to leave the flag set, and nothing could start a
   search again for the rest of the session. */
async function run(root, go, top) {
  const mine = ++seq;
  const mineStill = () => mine === seq;
  inFlight = true;
  try {
    const q = query.trim();
    if (!q) {
      status = "idle";
      results = [];
      forgetRows();
      return;
    }
    /* Nothing is asked while the last word is a stub and there is already an answer on screen.
       The catalogue in use says whether that matters — TVmaze's matcher wants finished words,
       TMDB's does not — so this costs nothing anywhere else. */
    const p = meta.activeProvider();
    if (results.length && p.looksIncomplete && p.looksIncomplete(q)) {
      status = "done";
      return;
    }

    status = "loading";
    renderSearch(root, { go, top });
    try {
      /* Both at once when movies are on, and the two catalogues answering are not the same one:
         television comes from whichever is chosen, movies from TMDB or Cinemeta. Asked together
         and settled together, so the list does not arrive in two jumps.

         Movies after shows rather than interleaved. This is a television tracker with movies in
         it, and a search for a title that is both should offer the series first.

         Then ranked across both, because that order only holds up between answers that are
         equally good answers. Neither catalogue can see the other's, so a title the television
         one merely resembled used to bury an exact movie match underneath it. */
      const wantMovies = !!(state.settings || {}).movies;
      const [shows, movies] = await Promise.all([
        meta.search(q),
        wantMovies ? meta.searchMovies(q).catch(() => []) : Promise.resolve([]),
      ]);
      // Somebody typed while this was out: these rows answer a question that is no longer
      // being asked, and the run that replaced this one will bring the ones that do.
      if (!mineStill()) return;
      results = rankResults([...shows, ...movies], q);
      status = "done";
    } catch (e) {
      if (!mineStill()) return;
      error = e.message;
      status = "error";
      // The rows on screen are kept, so the failure has to say itself somewhere.
      if (results.length) toast(error);
    }
  } finally {
    // Only the newest run owns the flag; an overtaken one clearing it would let a second
    // request start beside the one still out.
    if (mineStill()) {
      inFlight = false;
      renderSearch(root, { go, top });
    }
  }
}
