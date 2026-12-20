// All tunable thresholds in one place. Angles are in degrees, times in milliseconds, ratios unitless.
// Everything is derived from 2D MediaPipe landmarks, so values are deliberately tolerant.
//
// CALIBRATION STATUS: these defaults come from common biomechanics rules of thumb and were exercised
// only against simulated skeletons. They have NOT been validated on recordings of real people.
// To adjust them without editing code, store a JSON object in localStorage key "fitza.thresholds.v1",
// e.g. {"FORM":{"squat":{"depthKnee":110}},"REPS":{"squat":{"bottomAngle":120}}}; only existing numeric
// keys are accepted (see applyOverrides below). Remove the key to return to the defaults.

/** Landmark indices (MediaPipe Pose, 33 points). Left/right are the *person's* left/right. */
export const LM = {
  nose: 0, lSh: 11, rSh: 12, lEl: 13, rEl: 14, lWr: 15, rWr: 16,
  lHip: 23, rHip: 24, lKn: 25, rKn: 26, lAn: 27, rAn: 28, lToe: 31, rToe: 32,
};

export const VISIBILITY = {
  min: 0.55,        // a landmark below this is treated as missing (value shown as “—”, never guessed)
  sideGap: 0.25,    // if one side is this much less visible than the other, use only the better side
};

export const SMOOTHING = {
  angleTauMs: 90,   // exponential smoothing time-constant for angles (higher = steadier, laggier)
  gapResetMs: 300,  // a landmark missing for this long clears the smoother (no stale values)
};

/** Camera-view classification from shoulder width ÷ torso length (2D). */
export const VIEW = {
  sideMax: 0.45,    // below → side-on view (shoulders overlap)
  frontMin: 0.8,    // above → facing the camera (knees/elbows bend toward the lens: angles unreliable)
  kneeAlignMin: 0.5, // knee-cave check needs at least a diagonal view (both knees separable)
};

export const RECOGNITION = {
  uprightTiltMax: 45,   // torso tilt from vertical below this = standing-type exercise
  horizontalTiltMin: 50, // above this = body roughly horizontal (push-up position)
  leanSquatTiltMax: 75, // with bent knees, a torso lean up to this is still a squat/lunge (not a push-up)
  kneeBentMax: 140,     // a knee angle below this counts as “bending” (informative for squat/lunge)
  staggerLunge: 0.55,   // ankle x-gap ÷ leg length above this = split stance (lunge)
  staggerSquatMax: 0.55,// below this = feet roughly side by side (squat)
  ankleDropLunge: 0.08, // front-view lunge: front foot appears lower by this fraction of leg length
  asymLunge: 30,        // knee-angle difference (deg) that suggests a lunge rather than a squat
  evidenceTauMs: 350,   // how quickly evidence accumulates
  acceptAt: 0.5,        // evidence needed to announce an exercise
  releaseAt: 0.30,      // below this the current exercise is dropped
  switchMargin: 0.2,    // a different exercise must lead by this much (and persist) to replace the current one
  switchHoldMs: 700,
  lostPoseMs: 3000,     // no usable pose for this long → recognition resets
};

/**
 * Rep state machines. `signal` is the joint angle that drives each exercise:
 *  squat → mean knee angle, push-up → elbow angle, lunge → most-bent knee angle.
 *  topAngle    : at/above this the person is “up” (standing / arms locked); also re-arms the counter
 *  startAngle  : dropping below this starts a descent
 *  bottomAngle : reaching this (or lower) means the movement was deep enough to COUNT as a rep
 *  returnAngle : coming back above this completes the rep
 *  reverseTol  : angle rise from the lowest point needed to call it “ascending” (noise guard)
 */
export const REPS = {
  squat:  { topAngle: 160, startAngle: 150, bottomAngle: 115, returnAngle: 155, reverseTol: 10, minRepMs: 600, maxRepMs: 15000, debounceMs: 350, maxGapMs: 500 },
  pushup: { topAngle: 155, startAngle: 145, bottomAngle: 110, returnAngle: 150, reverseTol: 10, minRepMs: 500, maxRepMs: 15000, debounceMs: 350, maxGapMs: 500 },
  lunge:  { topAngle: 160, startAngle: 150, bottomAngle: 115, returnAngle: 155, reverseTol: 10, minRepMs: 700, maxRepMs: 15000, debounceMs: 400, maxGapMs: 500 },
};

/** Form rules. A counted rep is “valid” only if every reliable check passes. */
export const FORM = {
  squat: {
    depthKnee: 105,        // knee angle at the bottom must be ≤ this (thighs ~parallel)
    torsoLeanMax: 60,      // torso tilt from vertical at the bottom (side/diagonal view only)
    kneeCaveMin: 0.75,     // knee gap ÷ ankle gap at the bottom; lower = knees collapsing inward
  },
  pushup: {
    depthElbow: 95,        // elbow angle at the bottom must be ≤ this
    bodyLineMin: 160,      // shoulder–hip–ankle angle must stay ≥ this (straight line)
    sagMax: 0.06,          // hip offset from the shoulder–ankle line, ÷ line length
    sideViewMax: 0.6,      // alignment is only judged from a side-ish camera angle
  },
  lunge: {
    depthKnee: 100,        // front-knee angle at the bottom must be ≤ this
    torsoLeanMax: 25,      // torso tilt from vertical during the rep
    kneeOverToeMax: 0.18,  // front knee ahead of ankle, ÷ leg length (side view only)
    steadyMax: 20,         // torso-lean range during the rep; larger = wobbling / not controlled
    sideViewMax: 0.6,
  },
  minVisibleFraction: 0.8, // share of frames in the rep that needed the key landmarks to be visible
  liveCueFrames: 6,        // a live issue must persist this many frames before being shown
  messageCooldownMs: 4000, // the same message is not repeated within this time
};

/** Groups that may be overridden at runtime. */
const TUNABLE = { VISIBILITY, SMOOTHING, VIEW, RECOGNITION, REPS, FORM };

/**
 * Merge user overrides into the live thresholds. Unknown keys and non-finite numbers are ignored so a bad
 * override can never break the analysis. Returns { applied: string[], rejected: string[] } (dotted paths).
 */
export function applyOverrides(overrides, target = TUNABLE) {
  const applied = [], rejected = [];
  const walk = (src, dst, path) => {
    if (!src || typeof src !== 'object') return;
    for (const [k, v] of Object.entries(src)) {
      const p = path ? `${path}.${k}` : k;
      if (!(k in dst)) { rejected.push(p); continue; }
      if (dst[k] && typeof dst[k] === 'object') walk(v, dst[k], p);
      else if (typeof dst[k] === 'number' && typeof v === 'number' && Number.isFinite(v)) { dst[k] = v; applied.push(p); }
      else rejected.push(p);
    }
  };
  walk(overrides, target, '');
  return { applied, rejected };
}

/** Flat list of every tunable threshold with its current value (for docs / debugging). */
export function listThresholds(target = TUNABLE) {
  const out = {};
  const walk = (o, path) => { for (const [k, v] of Object.entries(o)) { const p = path ? `${path}.${k}` : k; if (v && typeof v === 'object') walk(v, p); else out[p] = v; } };
  walk(target, '');
  return out;
}
