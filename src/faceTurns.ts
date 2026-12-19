/**
 * Hands-free page turns: watch the front camera and turn the page when the
 * player turns their head to the right (next page) or left (previous page).
 *
 * Face tracking runs on the device with the tiny face detector and 68-point
 * landmark models from @vladmandic/face-api, loaded only when this is switched on.
 */

export type FaceStatus = 'loading' | 'watching' | 'no-face';

/**
 * Turns a stream of head-yaw readings into page turns. A turn needs the head to
 * swing well past its resting angle for two readings in a row, then come back
 * towards the screen before another turn can fire.
 */
export function createTurnDetector(threshold = 0.2) {
  let baseline: number | null = null;
  const warmup: number[] = [];
  let armed = true;
  let streak = 0;
  let lastAt = -Infinity;
  return (yaw: number, now: number): 1 | -1 | 0 => {
    if (baseline === null) {
      warmup.push(yaw);
      if (warmup.length >= 5) baseline = [...warmup].sort((a, b) => a - b)[2];
      return 0;
    }
    const delta = yaw - baseline;
    if (Math.abs(delta) < threshold * 0.45) {
      // Facing the screen: follow slow drift in how the tablet or player sits.
      baseline = baseline * 0.9 + yaw * 0.1;
      armed = true;
      streak = 0;
      return 0;
    }
    if (!armed || Math.abs(delta) < threshold) {
      streak = 0;
      return 0;
    }
    streak++;
    if (streak < 2 || now - lastAt < 700) return 0;
    armed = false;
    streak = 0;
    lastAt = now;
    // The camera image is not mirrored: turning to your right moves your nose to the image's left.
    return delta < 0 ? 1 : -1;
  };
}

interface Point {
  x: number;
  y: number;
}

const centre = (pts: Point[]) => ({ x: pts.reduce((a, p) => a + p.x, 0) / pts.length, y: pts.reduce((a, p) => a + p.y, 0) / pts.length });

/** Head yaw as the nose tip's sideways offset from between the eyes, relative to eye distance. */
export function yawFromLandmarks(nose: Point[], leftEye: Point[], rightEye: Point[]) {
  const l = centre(leftEye);
  const r = centre(rightEye);
  const tip = nose[3] ?? centre(nose);
  const dist = Math.hypot(r.x - l.x, r.y - l.y) || 1;
  return (tip.x - (l.x + r.x) / 2) / dist;
}

export async function startFaceTurns(onTurn: (dir: 1 | -1) => void, onStatus: (status: FaceStatus) => void): Promise<() => void> {
  onStatus('loading');
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot use the camera.');
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 320 }, height: { ideal: 240 } }, audio: false });
  } catch {
    throw new Error('The camera is not available. Allow camera access for this app, then try again.');
  }
  let stopped = false;
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  const stop = () => {
    stopped = true;
    stream.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
  };
  try {
    await video.play();
    const faceapi = await import('@vladmandic/face-api');
    // The bundled TensorFlow.js has these at runtime; the published types leave them out.
    const tf = faceapi.tf as unknown as { setBackend(name: string): Promise<boolean>; ready(): Promise<void> };
    if (!(await tf.setBackend('webgl').catch(() => false))) await tf.setBackend('cpu');
    await tf.ready();
    const models = new URL('models/', document.baseURI).href;
    await Promise.all([faceapi.nets.tinyFaceDetector.loadFromUri(models), faceapi.nets.faceLandmark68TinyNet.loadFromUri(models)]);
    if (stopped) return stop;
    const options = new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.4 });
    const detect = createTurnDetector();
    let lastStatus: FaceStatus | null = null;
    const status = (s: FaceStatus) => {
      if (s !== lastStatus) onStatus((lastStatus = s));
    };
    let misses = 0;
    const loop = async () => {
      while (!stopped) {
        const started = performance.now();
        if (video.readyState >= 2) {
          const result = await faceapi.detectSingleFace(video, options).withFaceLandmarks(true);
          if (stopped) break;
          if (result) {
            misses = 0;
            status('watching');
            const lm = result.landmarks;
            const dir = detect(yawFromLandmarks(lm.getNose(), lm.getLeftEye(), lm.getRightEye()), performance.now());
            if (dir) onTurn(dir);
          } else if (++misses > 8) status('no-face');
        }
        // About eight checks a second is plenty and keeps the tablet cool.
        await new Promise((r) => setTimeout(r, Math.max(30, 120 - (performance.now() - started))));
      }
    };
    void loop();
  } catch (error) {
    stop();
    throw error instanceof Error && error.message.startsWith('The camera') ? error : new Error('Head tracking could not start on this device.');
  }
  return stop;
}
