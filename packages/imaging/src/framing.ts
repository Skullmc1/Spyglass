export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface CameraPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll?: number;
  fov: number;
}

export type FramingAngle = "front_iso" | "back_iso" | "three_quarter" | "eye_level" | "top";

export interface FrameBoxInput {
  min: Vec3;
  max: Vec3;
  angle?: FramingAngle;
  fov?: number;
  padding?: number;
  aspectRatio?: number;
}

/**
 * Computes exact Minecraft camera yaw/pitch looking from `from` to `to`.
 * Minecraft convention: +Z = yaw 0, -X = yaw -90, -Z = yaw 180, +X = yaw 90.
 */
export function lookAtPose(from: Vec3, to: Vec3, fov = 50): CameraPose {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const horiz = Math.hypot(dx, dz);
  const yaw = (Math.atan2(-dx, dz) * 180) / Math.PI;
  const pitch = (-Math.atan2(dy, Math.max(horiz, 1e-6)) * 180) / Math.PI;
  return { x: from.x, y: from.y, z: from.z, yaw, pitch, fov };
}

const ANGLE_PRESETS: Record<FramingAngle, { azimuthDeg: number; elevationDeg: number }> = {
  front_iso: { azimuthDeg: 35, elevationDeg: 24 },
  back_iso: { azimuthDeg: 215, elevationDeg: 24 },
  three_quarter: { azimuthDeg: 28, elevationDeg: 14 },
  eye_level: { azimuthDeg: 0, elevationDeg: 3 },
  top: { azimuthDeg: 0, elevationDeg: 78 },
};

/**
 * Automatically computes a clean camera pose framing a 3D world bounding box.
 */
export function computeFramedPose(input: FrameBoxInput): CameraPose {
  const fov = input.fov ?? 50;
  const padding = input.padding ?? 0.35;
  const angle = input.angle ?? "three_quarter";
  const preset = ANGLE_PRESETS[angle];

  const cx = (input.min.x + input.max.x) / 2;
  const cy = (input.min.y + input.max.y) / 2;
  const cz = (input.min.z + input.max.z) / 2;

  const sx = Math.max(0.5, Math.abs(input.max.x - input.min.x));
  const sy = Math.max(0.5, Math.abs(input.max.y - input.min.y));
  const sz = Math.max(0.5, Math.abs(input.max.z - input.min.z));
  const radius = Math.hypot(sx, sy, sz) * 0.5;

  const halfFovRad = ((fov * Math.PI) / 180) * 0.5;
  const dist = Math.max(2.2, (radius * (1 + padding)) / Math.tan(halfFovRad));

  const az = (preset.azimuthDeg * Math.PI) / 180;
  const el = (preset.elevationDeg * Math.PI) / 180;

  // Place camera along azimuth/elevation offset from center (azimuth 0 sits at -Z looking +Z)
  const horiz = dist * Math.cos(el);
  const camPos: Vec3 = {
    x: cx + Math.sin(az) * horiz,
    y: cy + Math.sin(el) * dist,
    z: cz - Math.cos(az) * horiz,
  };

  return lookAtPose(camPos, { x: cx, y: cy, z: cz }, fov);
}

export interface OrbitPathInput {
  center: Vec3;
  radius: number;
  heightOffset?: number;
  startAngleDeg?: number;
  sweepDeg?: number;
  frames: number;
  fov?: number;
}

export function computeOrbitPath(input: OrbitPathInput): CameraPose[] {
  const count = Math.max(2, input.frames);
  const start = input.startAngleDeg ?? 0;
  const sweep = input.sweepDeg ?? 360;
  const heightOffset = input.heightOffset ?? 0.8;
  const fov = input.fov ?? 50;
  const fullCircle = Math.abs(sweep) >= 359.5;
  const denom = fullCircle ? count : count - 1;

  const poses: CameraPose[] = [];
  for (let i = 0; i < count; i++) {
    const deg = start + (sweep * i) / denom;
    const rad = (deg * Math.PI) / 180;
    const from: Vec3 = {
      x: input.center.x + Math.sin(rad) * input.radius,
      y: input.center.y + heightOffset,
      z: input.center.z - Math.cos(rad) * input.radius,
    };
    poses.push(lookAtPose(from, input.center, fov));
  }
  return poses;
}

export type CameraEasing = "linear" | "ease_in_out" | "ease_out";
export type CameraInterpolation = "catmull_rom" | "linear";

export interface CameraKeyframe {
  x: number;
  y: number;
  z: number;
  lookAt?: Vec3;
  yaw?: number;
  pitch?: number;
  roll?: number;
  fov?: number;
}

export interface CameraPathInput {
  keyframes: CameraKeyframe[];
  lookAt?: Vec3;
  frames: number;
  fov?: number;
  easing?: CameraEasing;
  interpolation?: CameraInterpolation;
  closed?: boolean;
}

function applyEasing(t: number, easing: CameraEasing): number {
  const clamped = Math.max(0, Math.min(1, t));
  if (easing === "ease_in_out") {
    return 0.5 - 0.5 * Math.cos(Math.PI * clamped);
  }
  if (easing === "ease_out") {
    return 1 - (1 - clamped) * (1 - clamped);
  }
  return clamped;
}

function catmullRom1D(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function sampleScalarSeries(
  values: number[],
  segIndex: number,
  localT: number,
  interp: CameraInterpolation,
  closed: boolean,
): number {
  const n = values.length;
  const at = (idx: number) => {
    if (closed) {
      return values[((idx % n) + n) % n]!;
    }
    return values[Math.max(0, Math.min(n - 1, idx))]!;
  };
  const p1 = at(segIndex);
  const p2 = at(segIndex + 1);
  if (interp === "linear") {
    return p1 + (p2 - p1) * localT;
  }
  const p0 = at(segIndex - 1);
  const p3 = at(segIndex + 2);
  return catmullRom1D(p0, p1, p2, p3, localT);
}

function unwrapAnglesDeg(angles: number[]): number[] {
  if (angles.length === 0) return [];
  const out: number[] = [angles[0]!];
  for (let i = 1; i < angles.length; i++) {
    let delta = ((angles[i]! - out[i - 1]! + 180) % 360 + 360) % 360 - 180;
    if (delta === -180 && angles[i]! > out[i - 1]!) delta = 180;
    out.push(out[i - 1]! + delta);
  }
  return out;
}

/**
 * Generates a smooth multi-keyframe camera flythrough using Catmull-Rom spline
 * (or linear) interpolation with easing, FOV blending, and shortest-angle yaw unwrapping.
 */
export function computeCameraPath(input: CameraPathInput): CameraPose[] {
  if (input.keyframes.length < 2) {
    throw new Error("computeCameraPath requires at least 2 keyframes");
  }
  const count = Math.max(2, input.frames);
  const defaultFov = input.fov ?? 50;
  const easing = input.easing ?? "ease_in_out";
  const interp = input.interpolation ?? "catmull_rom";
  const closed = Boolean(input.closed);

  const kfs = input.keyframes;
  const segments = closed ? kfs.length : kfs.length - 1;
  const xs = kfs.map((k) => k.x);
  const ys = kfs.map((k) => k.y);
  const zs = kfs.map((k) => k.z);
  const fovs = kfs.map((k) => k.fov ?? defaultFov);
  const rolls = kfs.map((k) => k.roll ?? 0);
  const hasAnyRoll = kfs.some((k) => k.roll !== undefined && Math.abs(k.roll) > 1e-4);

  const anyPerKfLookAt = kfs.some((k) => k.lookAt !== undefined);
  const hasAnyLookAt = anyPerKfLookAt || input.lookAt !== undefined;
  const hasExplicitAngles = !hasAnyLookAt && kfs.some((k) => k.yaw !== undefined || k.pitch !== undefined);

  const lookXs = anyPerKfLookAt
    ? kfs.map((k) => k.lookAt?.x ?? input.lookAt?.x ?? kfs[0]!.lookAt?.x ?? 0)
    : [];
  const lookYs = anyPerKfLookAt
    ? kfs.map((k) => k.lookAt?.y ?? input.lookAt?.y ?? kfs[0]!.lookAt?.y ?? 0)
    : [];
  const lookZs = anyPerKfLookAt
    ? kfs.map((k) => k.lookAt?.z ?? input.lookAt?.z ?? kfs[0]!.lookAt?.z ?? 0)
    : [];

  const yaws = hasExplicitAngles ? unwrapAnglesDeg(kfs.map((k) => k.yaw ?? 0)) : [];
  const pitches = hasExplicitAngles ? kfs.map((k) => k.pitch ?? 0) : [];

  const denom = closed ? count : count - 1;
  const positions: Vec3[] = [];
  const sampledFovs: number[] = [];
  const sampledRolls: number[] = [];
  const sampledTargets: Vec3[] = [];
  const sampledYaws: number[] = [];
  const sampledPitches: number[] = [];

  for (let i = 0; i < count; i++) {
    const rawT = i / denom;
    const easedT = applyEasing(rawT, easing);
    const scaled = easedT * segments;
    const segIdx = Math.min(segments - 1, Math.floor(scaled));
    const localT = scaled - segIdx;

    const pos: Vec3 = {
      x: sampleScalarSeries(xs, segIdx, localT, interp, closed),
      y: sampleScalarSeries(ys, segIdx, localT, interp, closed),
      z: sampleScalarSeries(zs, segIdx, localT, interp, closed),
    };
    const fov = Math.max(15, Math.min(120, sampleScalarSeries(fovs, segIdx, localT, interp, closed)));
    const roll = hasAnyRoll
      ? Math.max(-180, Math.min(180, sampleScalarSeries(rolls, segIdx, localT, interp, closed)))
      : 0;
    positions.push(pos);
    sampledFovs.push(fov);
    sampledRolls.push(roll);

    if (anyPerKfLookAt) {
      sampledTargets.push({
        x: sampleScalarSeries(lookXs, segIdx, localT, interp, closed),
        y: sampleScalarSeries(lookYs, segIdx, localT, interp, closed),
        z: sampleScalarSeries(lookZs, segIdx, localT, interp, closed),
      });
    } else if (input.lookAt) {
      sampledTargets.push(input.lookAt);
    } else if (hasExplicitAngles) {
      sampledYaws.push(sampleScalarSeries(yaws, segIdx, localT, interp, closed));
      sampledPitches.push(sampleScalarSeries(pitches, segIdx, localT, interp, closed));
    }
  }

  const poses: CameraPose[] = [];
  for (let i = 0; i < count; i++) {
    const pos = positions[i]!;
    const fov = sampledFovs[i]!;
    const roll = sampledRolls[i]!;
    if (hasAnyLookAt) {
      const base = lookAtPose(pos, sampledTargets[i]!, fov);
      poses.push(hasAnyRoll ? { ...base, roll } : base);
    } else if (hasExplicitAngles) {
      poses.push({
        x: pos.x,
        y: pos.y,
        z: pos.z,
        yaw: sampledYaws[i]!,
        pitch: sampledPitches[i]!,
        ...(hasAnyRoll ? { roll } : {}),
        fov,
      });
    } else {
      // Auto-orient along flight tangent
      const next = positions[Math.min(count - 1, i + 1)]!;
      const prev = positions[Math.max(0, i - 1)]!;
      const target = {
        x: pos.x + (next.x - prev.x),
        y: pos.y + (next.y - prev.y),
        z: pos.z + (next.z - prev.z),
      };
      const base = lookAtPose(pos, target, fov);
      poses.push(hasAnyRoll ? { ...base, roll } : base);
    }
  }

  return poses;
}
