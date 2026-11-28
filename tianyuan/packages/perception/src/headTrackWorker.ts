import { PERCEPTION_F32, PERCEPTION_I32 } from "@tianyuan/shared-abi";
import { Vec3OneEuroFilter, estimateEyeFromFaceLandmarks } from "./kooimaHeadTrack.ts";

interface InitMsg {
  readonly type: "init";
  readonly sab: SharedArrayBuffer;
  readonly minCutoff: number;
  readonly beta: number;
  readonly modelAssetPath: string;
  readonly wasmRoot: string;
}

interface FrameMsg {
  readonly type: "frame";
  readonly bitmap: ImageBitmap;
  readonly timestampMs: number;
}

interface SyntheticPoseMsg {
  readonly type: "synthetic_pose";
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly timestampMs: number;
}

type InboundMsg = InitMsg | FrameMsg | SyntheticPoseMsg;

let sabI32: Int32Array | null = null;
let sabF32: Float32Array | null = null;
let filter = new Vec3OneEuroFilter({ minCutoff: 1.0, beta: 0.05 });

interface FaceLandmarkerLike {
  detectForVideo(
    image: ImageBitmap,
    timestampMs: number,
  ): {
    readonly faceLandmarks?: readonly (readonly { readonly x: number; readonly y: number; readonly z?: number }[])[];
  };
  close?(): void;
}

let landmarker: FaceLandmarkerLike | null = null;
const posScratch = new Float32Array(3);
const velScratch = new Float32Array(3);

function publishPose(x: number, y: number, z: number, timestampMs: number, confidence: number): void {
  if (sabI32 === null || sabF32 === null) return;
  filter.filterInto(x, y, z, timestampMs * 0.001, posScratch, velScratch);
  const seq0 = Atomics.load(sabI32, PERCEPTION_I32.SEQ);
  Atomics.store(sabI32, PERCEPTION_I32.SEQ, (seq0 + 1) | 0);
  sabI32[PERCEPTION_I32.STATUS] = 1;
  sabI32[PERCEPTION_I32.TIMESTAMP_LO] = timestampMs >>> 0;
  sabF32[PERCEPTION_F32.EYE_X] = posScratch[0] ?? 0;
  sabF32[PERCEPTION_F32.EYE_Y] = posScratch[1] ?? 0;
  sabF32[PERCEPTION_F32.EYE_Z] = posScratch[2] ?? 0.6;
  sabF32[PERCEPTION_F32.VEL_X] = velScratch[0] ?? 0;
  sabF32[PERCEPTION_F32.VEL_Y] = velScratch[1] ?? 0;
  sabF32[PERCEPTION_F32.VEL_Z] = velScratch[2] ?? 0;
  sabF32[PERCEPTION_F32.CONFIDENCE] = confidence;
  Atomics.store(sabI32, PERCEPTION_I32.SEQ, (seq0 + 2) | 0);
}

async function initMediaPipe(msg: InitMsg): Promise<void> {
  try {
    const mp = await import("@mediapipe/tasks-vision");
    const wasmRoot =
      msg.wasmRoot ||
      new URL("../node_modules/@mediapipe/tasks-vision/wasm", import.meta.url).href;
    const vision = await mp.FilesetResolver.forVisionTasks(wasmRoot);
    landmarker = await mp.FaceLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: msg.modelAssetPath,
        delegate: "GPU",
      },
      runningMode: "VIDEO",
      numFaces: 1,
    });
    self.postMessage({ type: "ready" });
  } catch (err) {
    landmarker = null;
    self.postMessage({
      type: "degraded",
      reason: err instanceof Error ? err.message : "offline mediapipe fallback",
    });
  }
}

self.onmessage = (ev: MessageEvent<InboundMsg>) => {
  const msg = ev.data;
  if (!msg || typeof msg !== "object") return;

  if (msg.type === "init") {
    sabI32 = new Int32Array(msg.sab);
    sabF32 = new Float32Array(msg.sab);
    filter = new Vec3OneEuroFilter({ minCutoff: msg.minCutoff, beta: msg.beta });
    void initMediaPipe(msg);
    return;
  }

  if (msg.type === "synthetic_pose") {
    publishPose(msg.x, msg.y, msg.z, msg.timestampMs, 1.0);
    return;
  }

  if (msg.type === "frame") {
    try {
      if (landmarker !== null) {
        const res = landmarker.detectForVideo(msg.bitmap, msg.timestampMs);
        const firstFace = res.faceLandmarks?.[0];
        if (firstFace) {
          const eye = estimateEyeFromFaceLandmarks(firstFace);
          if (eye !== null) {
            publishPose(eye.x, eye.y, eye.z, msg.timestampMs, 1.0);
          }
        }
      }
    } finally {
      msg.bitmap.close();
    }
  }
};
