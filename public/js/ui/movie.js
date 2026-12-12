// One movie.
//
// A show page is mostly its episode list — the barcode, the seasons, what to watch next. A movie
// has none of that, and building this out of the show page would have meant a screen with most
// of itself switched off. So it is its own page, and a short one: the artwork, what it is, and
// the one thing there is to say about it, which is whether you have seen it.
//
// Everything it reads is the same record shape a show uses, with no seasons. What it writes is
// one mark, keyed so it can never collide with an episode.
import { h, svg, ICON, mount, keepMedia, posterFallback } from "./dom.js";
import { state } from "../domain/store.js";
import { findShow, findSameShow } from "../domain/schema.js";
import { movieWatched, moviePlays, ratingOf } from "../domain/model.js";
import { fmtScore, fmtDuration, movieKey, releasedYet } from "../domain/constants.js";
import { fmtDate } from "../domain/dates.js";
import { anonBar } from "./anon.js";
import { confirmDialog } from "./overlay.js";
import { markMovieNow, trackMovie, ensureMovie, untrackShow } from "./actions.js";
import { empty } from "./upnext.js";
import * as cache from "../io/cache.js";
import { movieCredits, similarMovies } from "../io/meta.js";
import { castSection, stickyBar, watchTitle, skel, imdbChip, overviewBlock, expandable } from "./show-parts.js";
import { shelfScroller } from "./dom.js";
import { shelfCard } from "./shelf.js";
import { ratingSection } from "./rating.js";

export function renderMovie(root, key, { go, back, top, repaint }) {
  const held = findShow(state, key)
    /* The same movie under either catalogue's key. A record added from Cinemeta is keyed by its
       IMDb id and a TMDB link names a number, so an exact-key lookup finds nothing and the page
       offers to add a movie the library already holds. */
    || findSameShow(state, { ...(cache.getMeta(key) || {}), key, kind: "movie" });
  const m = cache.getMeta(key) || cache.getHint(key);
  const name = (held && held.name) || (m && m.name) || "";

  /* Asked once. Repainting on the failure is what draws the message below, and asking again on
     that repaint would fetch, fail, repaint and fetch for as long as the page is open. */
  if (!failed.has(key)) {
    ensureMovie(key).then((got) => {
      if (got || cache.has(key)) return;
      failed.add(key);
      repaint();
    });
  }

  /* The show page's own bar, over the cover, rather than the app's topbar — which is why this
     route takes none. A bar above the artwork puts it in a box; the cover has to start at the
     top of the screen and the bar has to float on it.

     Shared with the show page rather than rebuilt: what differs is where Back falls back to and
     what Share addresses. A movie is shared by an id every device can open, which is Cinemeta's
     form of the IMDb id — a tmdb:m key is a number only TMDB can read. */
  const imdb = (held && held.imdb) || (m && m.imdb) || null;
  const bar = stickyBar({ id: key, name }, back, {
    route: "movie",
    shareKey: imdb ? movieKey("cinemeta", imdb) : key,
  });

  if (!m) {
    return failed.has(key)
      ? mount(root, bar, unplaceable(go))
      // Spread rather than wrapped: the hero is full-bleed and reaches the top of the screen by
      // being a child of the page, so a div around it would box it in exactly as the old
      // skeleton was boxed in.
      : mount(root, bar, ...waiting());
  }

  const watched = movieWatched(held);
  const plays = moviePlays(held);
  const out = releasedYet(m);
  const facts = [
    m.year,
    m.runtime ? fmtDuration(m.runtime) : null,
    (m.genres || []).slice(0, 2).join(", ") || null,
    m.released && !m.year ? fmtDate(m.released) : null,
  ].filter(Boolean);

  const castBox = h("div");
  const likeBox = h("div");

  mount(
    root,
    bar,
    h("section.show-hero", [
      m.backdrop || m.poster
        ? keepMedia(`bg:${key}`, "div", {
            bg: m.backdrop || m.poster,
            class: m.backdrop ? "show-bg" : "show-bg is-poster",
          })
        : null,
      h("div.show-veil"),
      h("div.show-body", [
        h("div.show-art-col", [
          m.posterSm || m.poster
            ? keepMedia(`poster:${key}`, "img", { src: m.posterSm || m.poster, class: "show-poster" })
            : h("div.show-poster", [posterFallback(name, "md")]),
          h("div.row-gap.show-links", [imdbChip(imdb)]),
        ]),
        h("div", { style: { minWidth: 0 } }, [
          h("h1.t-display.show-name", { text: name }),
          facts.length
            ? h("div.show-facts.sep-row", facts.map((f) => h("span.sep-item", { text: String(f) })))
            : null,
          ...overviewBlock(key, m.overview),
        ]),
      ]),
    ]),

    h("div.show-rest", [
      h("div.panel", { style: { marginTop: "18px" } }, [
        h("div.panel-actions", { style: { marginTop: "0" } }, [
          /* Nothing that has not come out yet can have been watched, so the button that says so
             is not offered. Left out rather than disabled: a dead control invites a press and
             then explains itself, and there is nothing here to explain beyond the date, which
             the line beside it gives. Watch later is the whole of what an unreleased film can
             honestly offer. */
          out && held
            ? h("button.btn", {
                type: "button",
                class: watched ? "btn-ghost" : "btn-primary",
                onclick: () => markMovieNow(held.id, !watched),
              }, [svg(ICON.check, "btn-icon"), watched ? "Watched — undo" : "Mark watched"])
            /* Not tracked, so there is nothing to mark yet, and marking is the most likely reason
               somebody opened a movie they do not hold — so that button does both at once. */
            : out
              ? h("button.btn.btn-primary", {
                  type: "button",
                  onclick: () => markMovieNow(key, true),
                }, [svg(ICON.check, "btn-icon"), "Mark watched"])
              : null,

          /* The other reason to open a movie you do not hold: you want to see it later. That was
             only expressible by marking it watched, which is a lie about the past.

             A movie in the library with no mark against it is already exactly what "watch later"
             means — the Library files it under Planned — so this writes no new state and needs
             no new status. It is the same record, minus the mark.

             It leads for something unreleased, because there it is the only thing on offer. */
          !held
            ? h("button.btn", {
                type: "button",
                class: out ? "btn-ghost" : "btn-primary",
                onclick: () => trackMovie(key),
              }, [svg(ICON.plus, "btn-icon"), "Watch later"])
            : !watched
              /* Held and unmarked, which is to say already on the watchlist. Said rather than
                 offered again, so the button does not sit there doing nothing when pressed. */
              ? h("span.t-dim.act-note", { text: "On your watchlist." })
              : null,

          // What it is waiting for, where that is known. A date is more use than "not yet".
          !out
            ? h("span.t-dim.act-note", {
                text: m.released ? `Out ${fmtDate(m.released)}.` : "Not out yet.",
              })
            : null,

          plays > 1
            ? h("span.t-dim.act-note", { text: `Watched ${plays} times.` })
            : null,
        ]),
      ]),

      ratingSection(held, key),

      /* Whose number this is, said out loud. 7.5 on IMDb and 7.5 on TMDB are different claims by
         different crowds, and a score with no source is folklore. */
      (m.ratings || []).length
        ? h("div", [
            h("div.sect", [h("h2.t-label", { text: "Score" })]),
            h("div.panel", [
              h("div.score-row", (m.ratings || []).map((r) => h("div.score", [
                h("div.score-n", { text: fmtScore(r.score) }),
                h("div.score-src", { text: r.source }),
                r.votes ? h("div.score-votes", { text: `${r.votes.toLocaleString()} votes` }) : null,
              ]))),
            ]),
          ])
        : null,

      /* Filled after mount, and only where a TMDB key exists. Cinemeta lists a cast as names
         with no ids behind them — there is nobody to open — so a movie from there keeps the
         plain line below and gains no shelf. */
      castBox,
      likeBox,

      (m.director || []).length || (m.cast || []).length
        ? h("div", [
            h("div.sect", [h("h2.t-label", { text: "Who made it" })]),
            h("div.panel", [
              h("div.show-facts.sep-row", [
                (m.director || []).length
                  ? h("span.sep-item", { text: `Directed by ${(m.director || []).join(", ")}` })
                  : null,
                (m.cast || []).length
                  ? h("span.sep-item", { text: (m.cast || []).slice(0, 6).join(", ") })
                  : null,
              ].filter(Boolean)),
            ]),
          ])
        : null,

      held
        ? h("div.panel", { style: { marginTop: "18px" } }, [
            h("div.panel-actions", { style: { marginTop: "0" } }, [
              h("button.btn.btn-sm.btn-ghost", {
                type: "button",
                text: "Remove from library",
                /* Asked, the way a show asks. A movie carries less than a series does, but a
                   rating and the fact you watched it are still things nothing can rebuild —
                   and this button sat one stray tap away from taking them. */
                onclick: async () => {
                  const gone = [
                    plays ? `${plays} watch${plays === 1 ? "" : "es"}` : null,
                    ratingOf(held) ? "your rating" : null,
                  ].filter(Boolean);

                  const ok = await confirmDialog({
                    title: `Remove ${name}?`,
                    body: gone.length
                      ? `This deletes ${gone.join(" and ")}. You can add it again later, but that is gone.`
                      : "You can add it again at any time.",
                    confirm: "Remove",
                    tone: "danger",
                  });
                  if (!ok) return;
                  if (untrackShow(held.id)) go("library");
                },
              }),
            ]),
          ])
        : null,

      // Only ever drawn for somebody who arrived without a vault; returns null otherwise.
      anonBar(),
    ]),
  );

  watchTitle(bar, root.querySelector(".show-name"));
  // The blurb is clamped by the stylesheet; this is what unclamps it.
  expandable(root, key);
  castBox.replaceChildren(castSection(m, go, movieCredits));
  fillSimilar(likeBox, m, go);
}

async function fillSimilar(box, m, go) {
  const like = await similarMovies(m).catch(() => []);
  if (!like.length || !box.isConnected) return;
  box.replaceChildren(
    h("div.sect", [h("h2.t-label", { text: "If you liked this" })]),
    shelfScroller(h("div.shelf", like.map((f) => shelfCard(
      { ...f, kind: "movie" },
      { caption: f.year ? String(f.year) : null, go },
    ))), `like:${m.key}`),
  );
}

/* Either it is on its way or it is not coming. The two look the same for a moment, which is
   why the skeleton is what is drawn first and the honest sentence replaces it — a page that
   says "couldn't find this" while the answer is still in flight is worse than a blank one. */
const failed = new Set();

function unplaceable(go) {
  return empty(
    "Couldn't find that movie",
    "The catalogue that link names can't be reached from this device. Searching for it by name may still find it.",
    "Search", () => go("search"),
  );
}

/* The record arrives in a moment; hold the shape it will take.
 *
 * Three grey bars in a bare div, which is what this was, is not that shape. It had none of the
 * page's own structure, so it sat against the very top of the screen underneath the floating
 * bar, in a place no part of the finished page ever occupies, and then the whole layout jumped
 * when the record landed.
 *
 * The same bones as the page below: the hero, the poster column, the title, the facts, the
 * blurb, and one panel of actions. Built the same way the show page builds its own waiting
 * state, so the two screens hold still in the same way.
 *
 * Returned as a list because these are siblings of the bar rather than one box: the hero is
 * full-bleed and only reaches the top of the screen while it is a child of the page. */
const waiting = () => [
  h("section.show-hero", [
    h("div.show-veil"),
    h("div.show-body", [
      h("div.show-art-col", [h("div.show-poster.skeleton")]),
      h("div", { style: { minWidth: 0, flex: "1 1 0" } }, [
        skel("62%", "30px"),
        h("div.show-facts", { style: { marginTop: "12px" } }, [skel("42px", "13px"), skel("62px", "13px")]),
        h("div.show-overview", { style: { display: "grid", gap: "7px" } }, [
          skel("100%", "13px"), skel("88%", "13px"), skel("54%", "13px"),
        ]),
      ]),
    ]),
  ]),

  /* Held back by .pending until the wait is long enough to be worth showing, the way the show
     page holds its own back. A skeleton that flashes for eighty milliseconds is just a flicker. */
  h("div.show-rest", [
    h("div.panel.pending", { style: { marginTop: "18px" } }, [
      h("div.panel-actions", { style: { marginTop: "0" } }, [
        skel("150px", "40px", "999px"),
        skel("128px", "40px", "999px"),
      ]),
    ]),
  ]),
];

