import { z } from "zod";
import {
  BoundingBox2DSchema,
  CaptureRegionSchema,
  ClientStateSchema,
  PROTOCOL_VERSION,
} from "./state.js";

export const PingParamsSchema = z.object({});
export const PingResultSchema = z.object({
  protocolVersion: z.string(),
  mcVersion: z.string(),
  modVersion: z.string(),
  inWorld: z.boolean(),
  serverAddress: z.string().nullable(),
  screenClass: z.string().nullable(),
});

export const ConnectParamsSchema = z.object({
  host: z.string().min(1),
  port: z.number().int().min(1).max(65535),
  timeoutMs: z.number().int().positive().default(30_000),
});
export const ConnectResultSchema = z.object({
  connected: z.boolean(),
  serverAddress: z.string(),
  playerName: z.string(),
});

export const DisconnectParamsSchema = z.object({
  reason: z.string().optional(),
});
export const DisconnectResultSchema = z.object({
  disconnected: z.boolean(),
});

export const SendCommandParamsSchema = z.object({
  command: z.string().min(1),
});
export const SendCommandResultSchema = z.object({
  sent: z.boolean(),
});

export const WaitReadyParamsSchema = z.object({
  waitForChunks: z.boolean().default(true),
  waitForResourcePack: z.boolean().default(true),
  settleFrames: z.number().int().min(0).max(120).default(3),
  timeoutMs: z.number().int().positive().default(20_000),
});
export const WaitReadyResultSchema = z.object({
  ready: z.boolean(),
  elapsedMs: z.number().nonnegative(),
  pendingChunkBuilds: z.number().int().nonnegative(),
});

export const CaptureParamsSchema = z.object({
  width: z.number().int().min(64).max(7680).optional(),
  height: z.number().int().min(64).max(4320).optional(),
  hideHud: z.boolean().default(false),
  hideHand: z.boolean().default(false),
  guiScale: z.number().int().min(0).max(6).optional(),
  region: CaptureRegionSchema.default("full"),
  settleTicks: z.number().int().min(0).max(60).default(2),
});
export const CaptureResultSchema = z.object({
  mimeType: z.literal("image/png"),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  guiScale: z.number().int().positive().optional(),
  base64: z.string().min(1),
  bounds: BoundingBox2DSchema.nullable().optional(),
  regions: z.record(BoundingBox2DSchema).optional(),
});

export const ClickSlotParamsSchema = z.object({
  slot: z.number().int().nonnegative(),
  button: z.enum(["left", "right", "shift_left", "shift_right", "middle", "drop"]).default("left"),
});
export const ClickSlotResultSchema = z.object({
  clicked: z.boolean(),
  slot: z.number().int().nonnegative(),
});

export const HoverSlotParamsSchema = z.object({
  slot: z.number().int().nonnegative(),
  shift: z.boolean().default(false),
  ctrl: z.boolean().default(false),
  alt: z.boolean().default(false),
});
export const HoverSlotResultSchema = z.object({
  hovered: z.boolean(),
  slot: z.number().int().nonnegative(),
  mouseX: z.number(),
  mouseY: z.number(),
  itemName: z.string().nullable().optional(),
  lore: z.array(z.string()).optional(),
});

export const ClearHoverParamsSchema = z.object({});
export const ClearHoverResultSchema = z.object({
  cleared: z.boolean(),
});

export const CloseScreenParamsSchema = z.object({});
export const CloseScreenResultSchema = z.object({
  closed: z.boolean(),
});

export const SetCameraParamsSchema = z.object({
  x: z.number(),
  y: z.number(),
  z: z.number(),
  yaw: z.number(),
  pitch: z.number(),
  roll: z.number().min(-180).max(180).optional(),
  fov: z.number().min(15).max(120).optional(),
  hideHand: z.boolean().default(true),
});
export const SetCameraResultSchema = z.object({
  active: z.boolean(),
  x: z.number(),
  y: z.number(),
  z: z.number(),
  yaw: z.number(),
  pitch: z.number(),
  roll: z.number().optional(),
  fov: z.number().nullable(),
});

export const ResetCameraParamsSchema = z.object({});
export const ResetCameraResultSchema = z.object({
  active: z.boolean(),
});

export const UseItemParamsSchema = z.object({
  hand: z.enum(["main", "off"]).default("main"),
  slot: z.number().int().min(0).max(8).optional(),
});
export const UseItemResultSchema = z.object({
  used: z.boolean(),
  result: z.string(),
});

export const ClearChatParamsSchema = z.object({});
export const ClearChatResultSchema = z.object({
  cleared: z.boolean(),
});

export const OpenSingleplayerParamsSchema = z.object({
  worldName: z.string().min(1).default("spyglass_test"),
  flat: z.boolean().default(true),
  reset: z.boolean().default(true),
  timeoutMs: z.number().int().positive().default(60_000),
});
export const OpenSingleplayerResultSchema = z.object({
  joined: z.boolean(),
  worldName: z.string(),
  playerName: z.string(),
});

export const ServerCommandParamsSchema = z.object({
  command: z.string().min(1),
});
export const ServerCommandResultSchema = z.object({
  executed: z.boolean(),
});

export const InteractBlockParamsSchema = z.object({
  x: z.number().int(),
  y: z.number().int(),
  z: z.number().int(),
  face: z.enum(["up", "down", "north", "south", "east", "west"]).default("up"),
  hand: z.enum(["main", "off"]).default("main"),
  slot: z.number().int().min(0).max(8).optional(),
});
export const InteractBlockResultSchema = z.object({
  interacted: z.boolean(),
  result: z.string(),
  screenClass: z.string().nullable().optional(),
});

export const ClickWidgetParamsSchema = z.object({
  index: z.number().int().nonnegative().optional(),
  label: z.string().min(1).optional(),
  x: z.number().optional(),
  y: z.number().optional(),
  button: z.enum(["left", "right", "middle"]).default("left"),
});
export const ClickWidgetResultSchema = z.object({
  clicked: z.boolean(),
  label: z.string().nullable().optional(),
  x: z.number(),
  y: z.number(),
});

export const TypeTextParamsSchema = z.object({
  text: z.string(),
  widgetIndex: z.number().int().nonnegative().optional(),
  widgetLabel: z.string().min(1).optional(),
  clearFirst: z.boolean().default(false),
  submit: z.boolean().default(false),
});
export const TypeTextResultSchema = z.object({
  typed: z.boolean(),
  value: z.string().nullable().optional(),
});

export const PressKeyParamsSchema = z.object({
  key: z.string().min(1),
  shift: z.boolean().default(false),
  ctrl: z.boolean().default(false),
  alt: z.boolean().default(false),
});
export const PressKeyResultSchema = z.object({
  pressed: z.boolean(),
  keyCode: z.number().int(),
});

export const PathPoseSchema = z.object({
  x: z.number(),
  y: z.number(),
  z: z.number(),
  yaw: z.number(),
  pitch: z.number(),
  roll: z.number().optional(),
  fov: z.number().optional(),
  timeTick: z.number().int().optional(),
});

export const VideoFinishResultSchema = z.object({
  outputPath: z.string(),
  format: z.string(),
  frameCount: z.number().int().nonnegative(),
  fps: z.number().int().positive(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  sizeBytes: z.number().int().nonnegative(),
  elapsedMs: z.number().nonnegative(),
});

export const RenderPathParamsSchema = z.object({
  outputPath: z.string().min(1),
  format: z.enum(["mp4", "webp", "gif"]).default("mp4"),
  fps: z.number().int().min(1).max(60).default(30),
  maxWidth: z.number().int().min(160).max(3840).optional(),
  hideHud: z.boolean().default(true),
  hideHand: z.boolean().default(true),
  settleFrames: z.number().int().min(1).max(10).default(1),
  lockSimulation: z.boolean().default(false),
  simulationSpeed: z.number().min(0.05).max(10).default(1.0),
  ffmpegPath: z.string().optional(),
  poses: z.array(PathPoseSchema).min(1),
});

export const StartVideoParamsSchema = z.object({
  outputPath: z.string().min(1),
  format: z.enum(["mp4", "webp", "gif"]).default("mp4"),
  fps: z.number().int().min(1).max(60).default(30),
  maxWidth: z.number().int().min(160).max(3840).optional(),
  hideHud: z.boolean().default(false),
  hideHand: z.boolean().default(false),
  ffmpegPath: z.string().optional(),
});
export const StartVideoResultSchema = z.object({
  recording: z.boolean(),
  outputPath: z.string(),
  fps: z.number().int().positive(),
});

export const StopVideoParamsSchema = z.object({});

export const LensMethodMap = {
  ping: { params: PingParamsSchema, result: PingResultSchema },
  connect: { params: ConnectParamsSchema, result: ConnectResultSchema },
  disconnect: { params: DisconnectParamsSchema, result: DisconnectResultSchema },
  open_singleplayer: { params: OpenSingleplayerParamsSchema, result: OpenSingleplayerResultSchema },
  server_command: { params: ServerCommandParamsSchema, result: ServerCommandResultSchema },
  get_state: { params: z.object({}), result: ClientStateSchema },
  send_command: { params: SendCommandParamsSchema, result: SendCommandResultSchema },
  wait_ready: { params: WaitReadyParamsSchema, result: WaitReadyResultSchema },
  capture: { params: CaptureParamsSchema, result: CaptureResultSchema },
  render_path: { params: RenderPathParamsSchema, result: VideoFinishResultSchema },
  start_video: { params: StartVideoParamsSchema, result: StartVideoResultSchema },
  stop_video: { params: StopVideoParamsSchema, result: VideoFinishResultSchema },
  click_slot: { params: ClickSlotParamsSchema, result: ClickSlotResultSchema },
  hover_slot: { params: HoverSlotParamsSchema, result: HoverSlotResultSchema },
  clear_hover: { params: ClearHoverParamsSchema, result: ClearHoverResultSchema },
  close_screen: { params: CloseScreenParamsSchema, result: CloseScreenResultSchema },
  set_camera: { params: SetCameraParamsSchema, result: SetCameraResultSchema },
  reset_camera: { params: ResetCameraParamsSchema, result: ResetCameraResultSchema },
  use_item: { params: UseItemParamsSchema, result: UseItemResultSchema },
  interact_block: { params: InteractBlockParamsSchema, result: InteractBlockResultSchema },
  click_widget: { params: ClickWidgetParamsSchema, result: ClickWidgetResultSchema },
  type_text: { params: TypeTextParamsSchema, result: TypeTextResultSchema },
  press_key: { params: PressKeyParamsSchema, result: PressKeyResultSchema },
  clear_chat: { params: ClearChatParamsSchema, result: ClearChatResultSchema },
} as const;

export type LensMethod = keyof typeof LensMethodMap;
export type LensParams<M extends LensMethod> = z.input<(typeof LensMethodMap)[M]["params"]>;
export type LensResult<M extends LensMethod> = z.output<(typeof LensMethodMap)[M]["result"]>;

export const RpcRequestSchema = z.object({
  id: z.string().min(1),
  protocolVersion: z.string().default(PROTOCOL_VERSION),
  method: z.string().min(1),
  params: z.record(z.unknown()).default({}),
});
export type RpcRequest = z.infer<typeof RpcRequestSchema>;

export const RpcErrorPayloadSchema = z.object({
  code: z.string().min(1),
  message: z.string(),
  details: z.unknown().optional(),
});
export type RpcErrorPayload = z.infer<typeof RpcErrorPayloadSchema>;

export const RpcResponseSchema = z.union([
  z.object({
    id: z.string().min(1),
    ok: z.literal(true),
    result: z.unknown(),
  }),
  z.object({
    id: z.string().min(1),
    ok: z.literal(false),
    error: RpcErrorPayloadSchema,
  }),
]);
export type RpcResponse = z.infer<typeof RpcResponseSchema>;

export const RpcEventSchema = z.object({
  event: z.enum([
    "ready",
    "connected",
    "disconnected",
    "chat",
    "title",
    "actionbar",
    "gui_open",
    "gui_close",
    "resource_pack",
    "warning",
  ]),
  timestamp: z.number(),
  payload: z.record(z.unknown()).default({}),
});
export type RpcEvent = z.infer<typeof RpcEventSchema>;
