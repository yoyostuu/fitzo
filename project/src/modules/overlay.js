// Draws pose landmarks + skeleton on a canvas that sits exactly over the (object-contain) video.
import { POSE_CONNECTIONS } from './pose.js';

const LINE = '#B8FF00';
const JOINT_STROKE = '#111316';
const MIN_VIS = 0.4;

export class PoseOverlay {
  /** @param {HTMLCanvasElement} canvas @param {HTMLVideoElement} video */
  constructor(canvas, video) {
    this.canvas = canvas;
    this.video = video;
    this.ctx = canvas.getContext('2d');
    this.cssW = 0; this.cssH = 0;
    this.visible = true;
    this.mirrored = true; // preview is CSS-mirrored for front/webcams; text must be counter-flipped
    this._ro = new ResizeObserver(() => this.resize());
    this._ro.observe(canvas);
    this.resize();
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.cssW = w; this.cssH = h;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /** Clears the whole backing store regardless of the current transform or a pending resize. */
  clear() {
    const { ctx, canvas } = this;
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
  }

  /** Rectangle the video actually occupies inside the canvas (object-contain letterboxing). */
  _videoRect() {
    const vw = this.video.videoWidth, vh = this.video.videoHeight;
    if (!vw || !vh) return null;
    const scale = Math.min(this.cssW / vw, this.cssH / vh);
    const w = vw * scale, h = vh * scale;
    return { x: (this.cssW - w) / 2, y: (this.cssH - h) / 2, w, h };
  }

  /**
   * @param {{x:number,y:number,visibility?:number}[]|null} landmarks normalised 0–1 in video space
   * @param {{a:number,b:number,c:number,text:string,color?:string}[]} [angles] joint-angle indicators (landmark indices)
   */
  draw(landmarks, angles = []) {
    this.clear();
    if (!landmarks || !this.visible) return;
    const r = this._videoRect();
    if (!r) return;
    const ctx = this.ctx;
    const px = (p) => r.x + p.x * r.w;
    const py = (p) => r.y + p.y * r.h;
    const ok = (p) => (p.visibility ?? 1) >= MIN_VIS;
    const lw = Math.max(2, Math.min(5, r.w / 320));

    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = LINE; ctx.lineWidth = lw; ctx.globalAlpha = 0.95;
    ctx.beginPath();
    for (const { start, end } of POSE_CONNECTIONS) {
      const a = landmarks[start], b = landmarks[end];
      if (!a || !b || !ok(a) || !ok(b)) continue;
      ctx.moveTo(px(a), py(a));
      ctx.lineTo(px(b), py(b));
    }
    ctx.stroke();

    ctx.fillStyle = LINE; ctx.strokeStyle = JOINT_STROKE; ctx.lineWidth = Math.max(1.5, lw * 0.5);
    landmarks.forEach((p, i) => {
      if (!ok(p)) return;
      const base = i <= 10 ? 0.8 : 1.4; // smaller face dots
      ctx.globalAlpha = Math.min(1, 0.45 + (p.visibility ?? 1) * 0.55);
      ctx.beginPath();
      ctx.arc(px(p), py(p), lw * base + 1.5, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
    });
    ctx.globalAlpha = 1;
    for (const an of angles) this._angleBadge(landmarks, an, r, ok);
  }

  /** Small arc at the joint + a text badge. The canvas is CSS-mirrored, so text is drawn counter-flipped. */
  _angleBadge(lm, { a, b, c, text, color = LINE }, r, ok) {
    const A = lm[a], B = lm[b], C = lm[c];
    if (!A || !B || !C || !ok(A) || !ok(B) || !ok(C)) return;
    const ctx = this.ctx;
    const bx = r.x + B.x * r.w, by = r.y + B.y * r.h;
    const a1 = Math.atan2(r.y + A.y * r.h - by, r.x + A.x * r.w - bx);
    const a2 = Math.atan2(r.y + C.y * r.h - by, r.x + C.x * r.w - bx);
    let sweep = a2 - a1;
    while (sweep > Math.PI) sweep -= 2 * Math.PI;
    while (sweep < -Math.PI) sweep += 2 * Math.PI;
    const rad = Math.max(16, r.w / 40);
    ctx.save();
    ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.setLineDash([4, 3]);
    ctx.beginPath(); ctx.arc(bx, by, rad, a1, a1 + sweep, sweep < 0); ctx.stroke();
    ctx.setLineDash([]);
    ctx.translate(bx, by); if (this.mirrored) ctx.scale(-1, 1); // undo the CSS mirror so the text reads normally
    const fs = Math.max(11, Math.min(15, r.w / 70));
    ctx.font = `700 ${fs}px "Fira Code", ui-monospace, monospace`;
    const tw = ctx.measureText(text).width;
    ctx.fillStyle = 'rgba(12,14,17,0.9)'; ctx.strokeStyle = color; ctx.lineWidth = 1.5;
    const x = rad + 8, y = -fs;
    ctx.beginPath(); ctx.roundRect(x, y - 4, tw + 16, fs + 12, 6); ctx.fill(); ctx.stroke();
    ctx.fillStyle = color; ctx.textBaseline = 'middle'; ctx.fillText(text, x + 8, y + fs / 2 + 2);
    ctx.restore();
  }

  destroy() { this._ro.disconnect(); this.clear(); }
}
