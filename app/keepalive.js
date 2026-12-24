// Keeps an AR session drawing. three.js asks for the next frame only after the current one has
// finished, so one error, or one frame the headset drops while its room scan is open, would
// otherwise leave the view blank and the controls dead for good.

const LATE = 2, LOST = 5, GIVE_UP = 16, CALM = 20; // checks in a row, at two a second

export class KeepAlive {
  // onError(error): a frame failed. After expectTrouble() only, onLost(): frames arrive, but not
  // where the player is, and onGiveUp(): nothing brought the game back.
  constructor(session, { onError = () => {}, onLost = () => {}, onGiveUp = () => {} } = {}) {
    Object.assign(this, { session, onError, onLost, onGiveUp, next: null, turn: 0, id: 0, frames: 0, good: 0, late: 0, lost: 0, calm: 0, trouble: false, over: false });
    this.ask = session.requestAnimationFrame.bind(session);
    this.drop = session.cancelAnimationFrame.bind(session);
    session.requestAnimationFrame = callback => { this.next = callback; return this.request(); };
    session.cancelAnimationFrame = () => { this.next = null; this.turn++; this.drop(this.id); };
  }

  // Only the newest request counts, so asking twice never makes the game run twice as fast.
  request() {
    if (this.over) return 0;
    const turn = ++this.turn;
    return this.id = this.ask((time, frame) => {
      if (turn !== this.turn || !this.next) return;
      const callback = this.next; this.next = null; this.frames++;
      try { callback(time, frame); } catch (error) {
        this.onError(error);
        if (!this.next && !this.over) { this.next = callback; this.request(); }
      }
    });
  }

  expectTrouble() { this.trouble = true; this.late = this.lost = this.calm = 0; }
  // Call on every frame that was drawn from the player's own position.
  ok() { this.good++; }

  // Call twice a second.
  check() {
    if (this.over) return;
    const { frames, good } = this; this.frames = this.good = 0;
    const visible = this.session.visibilityState !== 'hidden';
    this.late = frames ? 0 : this.late + 1; this.lost = good || !visible ? 0 : this.lost + 1;
    this.calm = good && visible ? this.calm + 1 : 0; if (this.calm >= CALM) this.trouble = false;
    if (this.late && this.late % LATE === 0 && this.next) this.request();
    if (!visible || !this.trouble) return;
    if (frames && this.lost && this.lost % LOST === 0) this.onLost();
    if (this.lost >= GIVE_UP) { this.stop(); this.onGiveUp(); }
  }

  stop() { this.over = true; }
}
