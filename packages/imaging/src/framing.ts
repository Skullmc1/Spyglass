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
