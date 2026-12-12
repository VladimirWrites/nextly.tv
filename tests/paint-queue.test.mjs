// When the screen is allowed to redraw itself.
//
// The fault: a hydrate lands dozens of records and each one redrew the whole screen, so a button
// pressed a moment earlier no longer existed by the time the press became a click. Marking an
// episode on Up next was impossible for as long as the loading ran.
import test from "node:test";
import assert from "node:assert/strict";
import { makePaintQueue } from "../public/js/ui/paint-queue.js";

// A timer we drive by hand, so the tests are about the rules rather than about waiting.
const fake = () => {
  const due = [];
  const timer = (fn) => due.push(fn);
  return { timer, tick: () => due.splice(0).forEach((fn) => fn()) };
};

test("nothing is drawn until the wait is up", () => {
  let painted = 0;
  const { timer, tick } = fake();
  const q = makePaintQueue(() => painted++, { timer });
  q.soon();
  assert.equal(painted, 0);
  tick();
  assert.equal(painted, 1);
});

/* Forty records landing in a burst is one screen worth drawing, not forty. */
test("a burst of records is one redraw", () => {
  let painted = 0;
  const { timer, tick } = fake();
  const q = makePaintQueue(() => painted++, { timer });
  for (let i = 0; i < 40; i++) q.soon();
  tick();
  assert.equal(painted, 1);
});

/* The one that matters: whatever is under a finger has to still be there when it lifts. */
test("nothing is drawn while a pointer is down", () => {
  let painted = 0;
  const { timer, tick } = fake();
  const q = makePaintQueue(() => painted++, { timer });
  q.press();
  q.soon();
  tick();
  assert.equal(painted, 0, "the button somebody is pressing must not be replaced");
});

/* Not in the same breath as the press, though. The click comes after pointerup, so a redraw
   taken inside the pointerup handler destroys the button the click is addressed to. */
test("the redraw waits for the tap to have landed", () => {
  let painted = 0;
  const { timer, tick } = fake();
  const q = makePaintQueue(() => painted++, { timer });
  q.press();
  q.soon();
  tick();
  q.release();
  assert.equal(painted, 0, "the click has not been dispatched yet");
  tick();
  assert.equal(painted, 1, "and then the screen catches up");
});

/* A press that is cancelled — a drag off the window, a gesture the browser takes over — still
   ends the press hold, or the screen would stay frozen until the next press. Whether a redraw
   then happens is a separate question, and the scroll hold below is the one that answers it. */
test("a cancelled press still releases the hold", () => {
  let painted = 0;
  const { timer, tick } = fake();
  const q = makePaintQueue(() => painted++, { timer });
  q.press();
  q.soon();
  tick();
  q.release();                       // pointercancel is wired to the same call
  tick();                            // a beat later, once a tap would have landed
  assert.equal(painted, 1);
});

test("letting go with nothing waiting draws nothing", () => {
  let painted = 0;
  const { timer } = fake();
  const q = makePaintQueue(() => painted++, { timer });
  q.press();
  q.release();
  assert.equal(painted, 0);
});

test("a redraw held through a press is still only one redraw", () => {
  let painted = 0;
  const { timer, tick } = fake();
  const q = makePaintQueue(() => painted++, { timer });
  q.press();
  for (let i = 0; i < 12; i++) { q.soon(); tick(); }
  q.release();
  tick();
  assert.equal(painted, 1);
});

test("it goes back to normal after a press", () => {
  let painted = 0;
  const { timer, tick } = fake();
  const q = makePaintQueue(() => painted++, { timer });
  q.press(); q.soon(); tick(); q.release(); tick();
  assert.equal(painted, 1);
  q.soon(); tick();
  assert.equal(painted, 2);
});

/* Typing is the other way somebody is in the middle of something. The search box does put focus
   and the caret back after a redraw, which is why one redraw was survivable — but a hydrate
   redraws every tenth of a second, so the field was destroyed and restored over and over, and
   keystrokes typed in the gap went nowhere. */
test("nothing is drawn while somebody is typing", () => {
  let painted = 0;
  let caret = true;
  const { timer, tick } = fake();
  const q = makePaintQueue(() => painted++, { timer, busy: () => caret });
  q.soon();
  tick();
  assert.equal(painted, 0);
});

test("the redraw arrives when the caret leaves", () => {
  let painted = 0;
  let caret = true;
  const { timer, tick } = fake();
  const q = makePaintQueue(() => painted++, { timer, busy: () => caret });
  q.soon();
  tick();
  caret = false;
  q.resume();                        // what focusout calls
  assert.equal(painted, 1);
});

test("a whole burst of records typed through is still one redraw", () => {
  let painted = 0;
  let caret = true;
  const { timer, tick } = fake();
  const q = makePaintQueue(() => painted++, { timer, busy: () => caret });
  for (let i = 0; i < 30; i++) { q.soon(); tick(); }
  caret = false;
  q.resume();
  assert.equal(painted, 1);
});

test("leaving a field with nothing owed draws nothing", () => {
  let painted = 0;
  const { timer } = fake();
  const q = makePaintQueue(() => painted++, { timer, busy: () => false });
  q.resume();
  assert.equal(painted, 0);
});

/* Both holds are real and independent: letting go of a button while still typing must not let
   the screen rebuild under the caret. */
test("a press ending does not override a caret still in a field", () => {
  let painted = 0;
  const { timer, tick } = fake();
  const q = makePaintQueue(() => painted++, { timer, busy: () => true });
  q.press();
  q.soon();
  tick();
  q.release();
  assert.equal(painted, 0);
});

/* ---- the screen moving ----
 *
 * A scroll is not a press. The browser takes the gesture over the moment a finger moves and
 * sends pointercancel, which used to read as "the press is over" and let a redraw through — so
 * the whole tree, every cover in the grid included, was rebuilt under a moving thumb. */
test("nothing is drawn while the screen is scrolling", () => {
  let painted = 0;
  // Driven by hand: the point is the redraw's own wait being up while the screen still moves,
  // which means firing that one timer and not the settle behind it.
  const due = [];
  const q = makePaintQueue(() => painted++, { timer: (fn) => due.push(fn) });
  q.scrolled();
  q.soon();
  due.find((fn, i) => i === 1)();    // the redraw's wait, not the settle
  assert.equal(painted, 0, "the screen must not be rebuilt under a moving thumb");
});

test("the redraw arrives once the scrolling has stopped", () => {
  let painted = 0;
  const { timer, tick } = fake();
  const q = makePaintQueue(() => painted++, { timer });
  q.scrolled();
  q.soon();
  tick();                            // the wait is up, and the settle with it
  assert.equal(painted, 1);
});

/* Momentum is part of the gesture: the finger leaves at the start of a fling, not the end of
   one, so the hold has to outlast the finger. */
test("a flick is one hold however many scroll events it fires", () => {
  let painted = 0;
  const { timer, tick } = fake();
  const q = makePaintQueue(() => painted++, { timer });
  q.soon();
  for (let i = 0; i < 20; i++) q.scrolled();
  tick();
  assert.equal(painted, 1, "one redraw, after the movement, not one per event");
});

/* Only the newest movement owns the hold. An earlier settle firing late must not declare the
   screen still while a later scroll is running. */
test("an overtaken settle does not let go on the newest scroll's behalf", () => {
  let painted = 0;
  const due = [];
  const q = makePaintQueue(() => painted++, { timer: (fn) => due.push(fn) });
  q.soon();
  q.scrolled();                      // due: flush, settleA
  q.scrolled();                      // due: flush, settleA, settleB
  due[0]();                          // the wait is up, but the screen is moving
  assert.equal(painted, 0);
  due[1]();                          // settleA, overtaken — must change nothing
  assert.equal(painted, 0, "an overtaken settle must not release the hold");
  due[2]();                          // settleB owns it
  assert.equal(painted, 1);
});

test("scrolling with nothing owed draws nothing", () => {
  let painted = 0;
  const { timer, tick } = fake();
  const q = makePaintQueue(() => painted++, { timer });
  q.scrolled();
  tick();
  assert.equal(painted, 0);
});

/* The wiring on pointercancel, in the order it runs: the movement is declared before the press
   is released, or release would flush the queue on its way past. */
test("a press becoming a scroll does not let a redraw through", () => {
  let painted = 0;
  const { timer, tick } = fake();
  const q = makePaintQueue(() => painted++, { timer });
  q.press();
  q.soon();
  tick();
  q.scrolled();                      // what pointercancel calls first
  q.release();                       // and then
  assert.equal(painted, 0, "the flick has only just started");
  tick();
  assert.equal(painted, 1, "and lands once it is over");
});

test("the screen moving is reported as a hold", () => {
  const { timer, tick } = fake();
  const q = makePaintQueue(() => {}, { timer });
  assert.equal(q.holding(), false);
  q.scrolled();
  assert.equal(q.holding(), true);
  tick();
  assert.equal(q.holding(), false);
});

test("it goes back to normal after a scroll", () => {
  let painted = 0;
  const { timer, tick } = fake();
  const q = makePaintQueue(() => painted++, { timer });
  q.scrolled(); q.soon(); tick();
  assert.equal(painted, 1);
  q.soon(); tick();
  assert.equal(painted, 2);
});
