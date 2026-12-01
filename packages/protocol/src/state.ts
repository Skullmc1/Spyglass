import { z } from "zod";

export const PROTOCOL_VERSION = "0.1.0";

export const CaptureRegionSchema = z.enum([
  "full",
  "gui",
  "chat",
  "scoreboard",
  "tablist",
  "bossbar",
  "actionbar",
  "title",
  "hotbar",
]);
export type CaptureRegion = z.infer<typeof CaptureRegionSchema>;

export const BoundingBox2DSchema = z.object({
  x: z.number().int(),
  y: z.number().int(),
  width: z.number().int().nonnegative(),
  height: z.number().int().nonnegative(),
});
export type BoundingBox2D = z.infer<typeof BoundingBox2DSchema>;

export const SlotItemSchema = z.object({
  slot: z.number().int().nonnegative(),
  itemId: z.string(),
  count: z.number().int().nonnegative(),
  displayName: z.string().nullable(),
  lore: z.array(z.string()),
  customModelData: z.number().nullable().optional(),
  itemModel: z.string().nullable().optional(),
  x: z.number().int().optional(),
  y: z.number().int().optional(),
});
export type SlotItem = z.infer<typeof SlotItemSchema>;

export const ScreenWidgetSchema = z.object({
  index: z.number().int().nonnegative(),
  className: z.string(),
  label: z.string(),
  x: z.number().int(),
  y: z.number().int(),
  width: z.number().int().nonnegative(),
  height: z.number().int().nonnegative(),
  active: z.boolean(),
  visible: z.boolean(),
  isEditBox: z.boolean().default(false),
  value: z.string().optional(),
});
export type ScreenWidget = z.infer<typeof ScreenWidgetSchema>;

export const ScreenStateSchema = z.object({
  className: z.string(),
  title: z.string(),
  isContainer: z.boolean(),
  slotCount: z.number().int().nonnegative(),
  slots: z.array(SlotItemSchema),
  widgets: z.array(ScreenWidgetSchema).optional(),
  bounds: BoundingBox2DSchema.nullable().optional(),
});
export type ScreenState = z.infer<typeof ScreenStateSchema>;

export const ScoreboardStateSchema = z.object({
  title: z.string(),
  lines: z.array(z.string()),
});
export type ScoreboardState = z.infer<typeof ScoreboardStateSchema>;

export const BossbarStateSchema = z.object({
  id: z.string(),
  name: z.string(),
  progress: z.number(),
  color: z.string(),
  overlay: z.string(),
});
export type BossbarState = z.infer<typeof BossbarStateSchema>;

export const TitleStateSchema = z.object({
  title: z.string().nullable(),
  subtitle: z.string().nullable(),
});
export type TitleState = z.infer<typeof TitleStateSchema>;

export const DisplayEntitySchema = z.object({
  type: z.enum(["text_display", "item_display", "block_display", "armor_stand"]),
  uuid: z.string(),
  x: z.number(),
  y: z.number(),
  z: z.number(),
  distance: z.number(),
  text: z.string().nullable(),
});
export type DisplayEntity = z.infer<typeof DisplayEntitySchema>;

export const PlayerStateSchema = z.object({
  name: z.string(),
  uuid: z.string(),
  x: z.number(),
  y: z.number(),
  z: z.number(),
  yaw: z.number(),
  pitch: z.number(),
  dimension: z.string(),
  selectedHotbarSlot: z.number().int().min(0).max(8),
});
export type PlayerState = z.infer<typeof PlayerStateSchema>;

export const ClientStateSchema = z.object({
  protocolVersion: z.string(),
  mcVersion: z.string(),
  modVersion: z.string(),
  inWorld: z.boolean(),
  serverAddress: z.string().nullable(),
  resourcePackLoading: z.boolean(),
  pendingChunkBuilds: z.number().int().nonnegative(),
  fps: z.number().int().nonnegative(),
  windowWidth: z.number().int().nonnegative(),
  windowHeight: z.number().int().nonnegative(),
  guiScale: z.number().int().nonnegative().default(1),
  player: PlayerStateSchema.nullable(),
  screen: ScreenStateSchema.nullable(),
  scoreboard: ScoreboardStateSchema.nullable(),
  bossbars: z.array(BossbarStateSchema),
  title: TitleStateSchema.nullable().default(null),
  actionbar: z.string().nullable().default(null),
  recentChat: z.array(z.string()),
  nearbyDisplays: z.array(DisplayEntitySchema).default([]),
  warnings: z.array(z.string()),
});
export type ClientState = z.infer<typeof ClientStateSchema>;
