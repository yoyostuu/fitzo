// Camera handling: getUserMedia lifecycle + friendly error classification.
// Frames never leave the browser: the stream is attached to a <video> element only.

const SIZE = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } };
const constraintsFor = (deviceId) => ({
  audio: false,
  video: deviceId ? { deviceId: { exact: deviceId }, ...SIZE } : { facingMode: 'user', ...SIZE },
});
const RELAXED = { audio: false, video: true };

/** Map a getUserMedia / playback failure to { code, title, message, retryable }. */
export function describeCameraError(err) {
  const name = err?.name || '';
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return { code: 'denied', title: 'Camera access blocked',
        message: 'FITZA needs your camera to track your pose. Allow camera access for this site in your browser’s address bar or site settings, then press Try again.', retryable: true };
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return { code: 'not-found', title: 'No camera found',
        message: 'We couldn’t find a camera on this device. Connect a webcam (or enable your built-in camera) and press Try again.', retryable: true };
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return { code: 'in-use', title: 'Camera is unavailable',
        message: 'Your camera may be in use by another app or browser tab (video calls, other camera apps). Close it and press Try again.', retryable: true };
    case 'OverconstrainedError':
    case 'ConstraintNotSatisfiedError':
      return { code: 'constraints', title: 'Camera settings not supported',
        message: 'Your camera doesn’t support the requested video settings. Press Try again to use its default settings.', retryable: true };
    case 'SecurityError':
      return { code: 'insecure', title: 'Camera blocked by browser security',
        message: 'Camera access is only allowed on secure pages (https:// or localhost) and may be blocked by a permissions policy.', retryable: false };
    case 'UNSUPPORTED':
      return { code: 'unsupported', title: 'Camera not supported',
        message: err.message, retryable: false };
    case 'DISCONNECTED':
      return { code: 'disconnected', title: 'Camera disconnected',
        message: 'The camera stream stopped (device unplugged, or access was revoked). Reconnect it and press Try again.', retryable: true };
    default:
      return { code: 'unknown', title: 'Camera error',
        message: `Something went wrong starting the camera${err?.message ? ` (${err.message})` : ''}. Press Try again.`, retryable: true };
  }
}

export class CameraController {
  /**
   * @param {HTMLVideoElement} video
   * @param {{ onEnded?: () => void }} [opts] onEnded fires if the stream dies on its own (unplugged / revoked).
   */
  constructor(video, { onEnded } = {}) {
    this.video = video;
    this.onEnded = onEnded;
    this.stream = null;
    this._starting = false;
    this._handleTrackEnded = () => { if (this.stream) { this.stop(); this.onEnded?.(); } };
  }

  get active() { return !!this.stream; }
  /** facingMode reported by the active track ('user' | 'environment' | undefined for most webcams). */
  get facing() { return this.stream?.getVideoTracks()[0]?.getSettings?.().facingMode; }
  get deviceId() { return this.stream?.getVideoTracks()[0]?.getSettings?.().deviceId; }
  get size() { return { width: this.video.videoWidth, height: this.video.videoHeight }; }

  /** @param {{deviceId?:string}} [opts] a specific camera; unknown/unplugged ids fall back to any camera */
  async start({ deviceId } = {}) {
    if (this._starting) return;
    if (this.stream) return;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      const e = new Error(window.isSecureContext
        ? 'This browser doesn’t support camera access (getUserMedia). Try a current version of Chrome, Edge, Firefox or Safari.'
        : 'Camera access needs a secure page. Open FITZA over https:// or from http://localhost.');
      e.name = 'UNSUPPORTED';
      throw e;
    }
    this._starting = true;
    try {
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia(constraintsFor(deviceId));
      } catch (err) {
        if (err?.name !== 'OverconstrainedError' && err?.name !== 'ConstraintNotSatisfiedError') throw err;
        stream = await navigator.mediaDevices.getUserMedia(RELAXED); // retry with any camera
      }
      this.stream = stream;
      stream.getVideoTracks().forEach((t) => t.addEventListener('ended', this._handleTrackEnded));
      this.video.srcObject = stream;
      this.video.muted = true;
      this.video.playsInline = true;
      await this.video.play();
      if (!this.video.videoWidth) {
        await new Promise((res) => this.video.addEventListener('loadedmetadata', res, { once: true }));
      }
    } catch (err) {
      this.stop();
      throw err;
    } finally {
      this._starting = false;
    }
  }

  /** Freeze the last frame but keep the camera permission/stream open. */
  pause() { this.video.pause(); }
  async resume() { if (this.stream) await this.video.play(); }

  /** Release the camera: stops every track so the browser’s camera indicator turns off. */
  stop() {
    const s = this.stream;
    this.stream = null;
    if (s) s.getTracks().forEach((t) => { t.removeEventListener('ended', this._handleTrackEnded); t.stop(); });
    this.video.pause();
    this.video.srcObject = null;
    this.video.removeAttribute('src');
  }
}

/** Video inputs (labels are only available after camera permission was granted). */
export async function listCameras() {
  try {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((d) => d.kind === 'videoinput').map((d, i) => ({ id: d.deviceId, label: d.label || `Camera ${i + 1}` }));
  } catch { return []; }
}
