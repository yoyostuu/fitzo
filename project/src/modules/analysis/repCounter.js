// Reusable rep-counting state machine driven by one joint-angle signal.
// States: top → descending → bottom → ascending → (back to top = rep completed).
// A rep counts only if the bottom threshold was reached, the cycle was not too fast, and the
// debounce window has passed. Holding any position never re-counts because only the return to
// `top` can complete a rep. Missing signal for too long aborts the rep instead of guessing.
import { REPS } from './config.js';

export class RepCounter {
  /** @param {keyof typeof REPS} exercise */
  constructor(exercise, cfg = REPS[exercise]) {
    this.exercise = exercise; this.cfg = cfg;
    this.reset();
  }

  /** Back to an un-armed idle state (used on pause, lost pose, exercise change). */
  reset() {
    this.state = 'top'; this.armed = false;
    this.startT = 0; this.minSig = Infinity; this.reachedBottom = false;
    this.lastCountT = -Infinity; this.gapStart = null;
  }

  /**
   * @param {number|null} signal smoothed angle, or null when unreliable
   * @param {number} t timestamp ms
   * @returns {null | {type:'start'|'rep'|'partial'|'aborted', ...}}
   */
  update(signal, t) {
    const c = this.cfg;
    if (signal == null) {
      if (this.state !== 'top') {
        if (this.gapStart == null) this.gapStart = t;
        if (t - this.gapStart > c.maxGapMs) return this._abort('lost-landmarks', t);
      }
      return null;
    }
    this.gapStart = null;

    if (this.state !== 'top' && t - this.startT > c.maxRepMs) return this._abort('timeout', t);

    switch (this.state) {
      case 'top':
        if (signal >= c.topAngle) { this.armed = true; return null; } // standing tall: ready
        if (this.armed && signal < c.startAngle) {
          this.state = 'descending'; this.startT = t; this.minSig = signal; this.reachedBottom = signal <= c.bottomAngle;
          if (this.reachedBottom) this.state = 'bottom';
          return { type: 'start', t };
        }
        return null;

      case 'descending':
        this.minSig = Math.min(this.minSig, signal);
        if (signal <= c.bottomAngle) { this.state = 'bottom'; this.reachedBottom = true; }
        else if (signal - this.minSig > c.reverseTol) this.state = 'ascending'; // turned around early
        return null;

      case 'bottom':
        this.minSig = Math.min(this.minSig, signal);
        if (signal - this.minSig > c.reverseTol) this.state = 'ascending';
        return null; // holding at the bottom changes nothing

      case 'ascending':
        if (signal < this.minSig - 2) { // went back down: keep the same rep going
          this.minSig = signal;
          this.state = signal <= c.bottomAngle ? 'bottom' : 'descending';
          if (signal <= c.bottomAngle) this.reachedBottom = true;
          return null;
        }
        if (signal >= c.returnAngle) return this._finish(t);
        return null;
    }
    return null;
  }

  _finish(t) {
    const c = this.cfg;
    const info = { minAngle: this.minSig, startT: this.startT, endT: t, durationMs: t - this.startT };
    const reached = this.reachedBottom;
    this._toTop();
    if (!reached) return { type: 'partial', reason: 'shallow', ...info };
    if (info.durationMs < c.minRepMs) return { type: 'partial', reason: 'too-fast', ...info };
    if (t - this.lastCountT < c.debounceMs) return { type: 'partial', reason: 'debounced', ...info };
    this.lastCountT = t;
    return { type: 'rep', ...info };
  }

  _abort(reason, t) {
    const info = { reason, minAngle: this.minSig, startT: this.startT, endT: t };
    this.reset(); // must re-arm by standing tall again
    return { type: 'aborted', ...info };
  }

  _toTop() { this.state = 'top'; this.minSig = Infinity; this.reachedBottom = false; this.armed = true; }
}
