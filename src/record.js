// Films from the camera, without sound, into a File with a length and an index so it can be cut exactly.
import { Input, Output, BlobSource, BufferTarget, Mp4OutputFormat, WebMOutputFormat, Conversion, ALL_FORMATS } from "./vendor/mediabunny.mjs";

const TYPES = ["video/mp4;codecs=avc1", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];

function cameraError(e) {
  if (e.name === "NotAllowedError" || e.name === "SecurityError") return new Error("The camera was not allowed. Allow it in the address bar, then try again.");
  if (e.name === "NotFoundError" || e.name === "OverconstrainedError") return new Error("No camera was found. Connect one, then try again.");
  if (e.name === "NotReadableError" || e.name === "AbortError") return new Error("The camera could not start. Another app may be using it.");
  return new Error(`The camera could not start: ${e.message}`);
}

// MediaRecorder writes no length and no index. Copying the same pictures into a new file adds both.
async function tidy(blob) {
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error("Nothing was recorded. Record for a little longer.");
    // VP8 stays in WebM: browsers don't play it from an MP4.
    const webm = (await track.getCodec()) === "vp8";
    const format = webm ? new WebMOutputFormat() : new Mp4OutputFormat({ fastStart: "in-memory" });
    const output = new Output({ format, target: new BufferTarget() });
    const conversion = await Conversion.init({ input, output, showWarnings: false });
    if (!conversion.isValid) throw new Error("This browser recorded a format that can't be edited. Try desktop Chrome.");
    await conversion.execute();
    const type = webm ? "video/webm" : "video/mp4";
    const stamp = new Date().toISOString().slice(0, 19).replaceAll(":", "-");
    return new File([output.target.buffer], `recording-${stamp}.${webm ? "webm" : "mp4"}`, { type });
  } finally {
    input.dispose();
  }
}

/**
 * Shows the camera in the video element. record() counts down, then films until stop().
 * close() releases the camera, also in the middle of a countdown or a recording.
 */
export async function openCamera(video) {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
    throw new Error("This browser can't record here. Use a current Chrome on https or on this computer.");
  }
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }, audio: false });
  } catch (e) {
    throw cameraError(e);
  }
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  video.play().catch(() => {});

  let closed = false, busy = false, recorder = null, endCountdown = null;
  const gone = () => new Error("The camera was closed.");

  function close() {
    closed = true;
    endCountdown?.();
    if (recorder?.state === "recording") recorder.stop();
    for (const t of stream.getTracks()) t.stop();
    video.srcObject = null;
  }

  async function record({ seconds = 3, onCount } = {}) {
    if (closed || stream.getVideoTracks()[0].readyState === "ended") throw gone();
    if (busy) throw new Error("A recording is already running.");
    busy = true;
    try {
      for (let left = Math.ceil(seconds); left > 0 && !closed; left--) {
        onCount?.(left);
        await new Promise((done) => {
          const timer = setTimeout(done, 1000);
          endCountdown = () => { clearTimeout(timer); done(); };
        });
      }
      if (closed) throw gone();
      onCount?.(0);
      const chunks = [];
      const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
      recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 5_000_000, videoKeyFrameIntervalDuration: 1000 });
      recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      // Also ends if the camera is unplugged; what was filmed until then is kept.
      const ended = new Promise((done) => { recorder.onstop = done; recorder.onerror = done; });
      recorder.start(1000);
      let file;
      return {
        stop: () => (file ??= (async () => {
          if (recorder.state !== "inactive") recorder.stop();
          await ended;
          busy = false;
          if (!chunks.length) throw new Error("Nothing was recorded. Record for a little longer.");
          return tidy(new Blob(chunks, { type: chunks[0].type }));
        })()),
      };
    } catch (e) {
      busy = false;
      throw e;
    }
  }

  return { record, close };
}
