// Redrawing behind somebody's back, without taking the screen out from under them.
//
// A record landing from the catalogue redraws the screen, and a hydrate lands dozens of them.
// Every redraw replaces the whole tree, so a button pressed a moment ago is gone by the time the
// press becomes a click — and the click dies with the node it was aimed at. Marking an episode on
// Up next was impossible for as long as the loading ran, not because anything refused it but
// because the target kept being taken away.
//
// Kept apart from the actions that use it so the rules can be tested without a browser: what is
// worth being sure about here is when a redraw happens, not what it draws.

/* Two rules, and they are both about somebody else's hands.
 *
 * Coalesced: forty records landing in a burst is one screen worth drawing, not forty.
 *
 * And never while a finger or a mouse button is down. Whatever is under it is the thing somebody
 * is in the middle of using, and it has to still be there when they let go. The redraw happens on
 * release, a moment later and nobody's loss.
 *
 * Anything somebody just did is not routed through here: that redraw is the answer to their own
 * action and has to be immediate. */
export function makePaintQueue(paint, { wait = 120, settle = 300, timer = setTimeout, busy = () => false } = {}) {
  let queued = false;
  let holding = false;
  let moving = false;
  let moveRun = 0;

  /* Held for a press, and held for a caret.
   *
   * Rebuilding the screen while somebody is typing replaces the field under their hands. The
   * search box does put focus and caret back afterwards, which is why this was survivable at one
   * redraw — but a hydrate redraws every tenth of a second, so the field was being destroyed and
   * restored over and over: keystrokes typed in the gap went nowhere, the caret jumped to the
   * end of what was already there, and on a phone the keyboard flickered.
   *
   * `busy` is asked rather than assumed, so what counts as typing lives with the DOM and this
   * file stays testable without one. */
  /* And held while the screen is moving.
   *
   * A press was the only thing being waited for, and a scroll is not a press: the moment a
   * finger starts to move, the browser takes the gesture over and sends pointercancel, which
   * read as "the press is over, go ahead and redraw". So the redraw landed in the middle of the
   * scroll — rebuilding the whole tree, every cover in the grid included, under a thumb that
   * was still moving. That is the glitchiness: not a slow frame, a screen being rebuilt while
   * somebody is using it.
   *
   * Momentum is part of the gesture too. The hold therefore ends a moment after the scrolling
   * stops rather than when the finger leaves, since the finger leaves at the start of a fling,
   * not at the end of one. */
  const held = () => holding || moving || busy();

  const flush = () => {
    if (held() || !queued) return;
    queued = false;
    paint();
  };

  return {
    // A redraw the reader did not ask for, and will not miss by a tenth of a second.
    soon() {
      if (queued) return;
      queued = true;
      timer(flush, wait);
    },

    // A pointer went down: hold everything until it comes back up.
    press() {
      holding = true;
    },

    /* Up again, or cancelled — a cancelled press still ends the hold, or a drag that leaves the
       window would freeze the screen until the next one.

       The hold ends here, but the redraw does not happen here.

       A press becomes a click after the pointer comes up, not when it does: the browser sends
       pointerup, and only then — in the same breath, but after it — the click. Redrawing inside
       the pointerup handler therefore replaced the button in the gap between the two, and the
       click was dispatched at a node that had just been taken out of the page. Nothing refused
       the tap; there was simply nothing left to deliver it to, which is why a tab lit up under
       the finger and then did nothing at all.

       So the queue waits one more beat, long enough for the tap to have landed. It is the same
       beat a redraw nobody asked for already waits, and nobody's loss. */
    release() {
      holding = false;
      timer(flush, wait);
    },

    /* The screen moved. Re-armed by every scroll event, so a long flick is one hold rather
       than one per event, and the queue only lets go once the movement has stopped. */
    scrolled() {
      moving = true;
      const mine = ++moveRun;
      timer(() => {
        if (mine !== moveRun) return;      // overtaken: a later scroll owns the hold now
        moving = false;
        flush();
      }, settle);
    },

    /* Whatever was waiting, now that the caret has gone. Called on blur — the queue cannot see
       focus leave by itself, and a redraw owed from ten seconds ago should not wait for the next
       record to land. */
    resume() {
      flush();
    },

    pending: () => queued,
    holding: () => held(),
  };
}
