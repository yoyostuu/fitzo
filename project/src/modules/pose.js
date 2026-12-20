// MediaPipe Pose Landmarker wrapper. Everything runs locally in the browser (WASM + local .task model).
import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';

const BASE = import.meta.env.BASE_URL;
export const MODEL_URL = `${BASE}models/pose_landmarker_lite.task`;
export const WASM_URL = `${BASE}mediapipe/wasm`;
export const POSE_CONNECTIONS = PoseLandmarker.POSE_CONNECTIONS;

export class PoseEngine {
  constructor() {
    this.landmarker = null;
    this._loading = null;
    this.delegate = null;
  }

  get ready() { return !!this.landmarker; }

  /** Load the model once (idempotent). Tries the GPU delegate, falls back to CPU. */
  load() {
    if (this.landmarker) return Promise.resolve();
    if (this._loading) return this._loading;
    this._loading = (async () => {
      const fileset = await FilesetResolver.forVisionTasks(WASM_URL);
      const make = (delegate) => PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate },
        runningMode: 'VIDEO',
        numPoses: 1,
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
      try {
        this.landmarker = await make('GPU');
        this.delegate = 'GPU';
      } catch (gpuErr) {
        console.warn('[pose] GPU delegate unavailable, using CPU:', gpuErr);
        this.landmarker = await make('CPU');
        this.delegate = 'CPU';
      }
    })().catch((e) => { this._loading = null; throw e; });
    return this._loading;
  }

  /** Synchronous inference on the current video frame. Returns the first pose’s landmarks or null. */
  detect(video, timestampMs) {
    // Test seam, removed from production builds: lets automated UI tests feed scripted landmarks.
    if (import.meta.env.DEV && window.__fitzaDetectOverride) return window.__fitzaDetectOverride(timestampMs);
    if (!this.landmarker) return null;
    const result = this.landmarker.detectForVideo(video, timestampMs);
    return result.landmarks?.[0] ?? null;
  }

  close() {
    this.landmarker?.close();
    this.landmarker = null;
    this._loading = null;
  }
}
