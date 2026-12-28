import { z } from "zod";
const id = z.string().regex(/^\d{13,19}$/);
export const repair = z.object({
  id,
  url: z.string().max(2048),
  apply: z.boolean(),
});
export const hub = z.object({ base: z.string().trim().max(1024) });
export const progress = z.object({
  value: z.number().min(0).max(1),
  at: z.number().int().nonnegative().optional(),
});
export const readChange = z.union([
  z.object({ entryIds: z.array(id).max(1000) }),
  z.object({ entryId: id }),
]);
export const sync = z.object({
  ids: z.array(id).max(200),
  since: z.string().datetime(),
  dedup: z.boolean().optional(),
  feedId: id.optional(),
  feedIdList: z.array(id).max(5000).optional(),
  read: z.boolean().optional(),
  isCollection: z.boolean().optional(),
});
export type Repair = z.input<typeof repair>;
export type Hub = z.input<typeof hub>;
export type Progress = z.input<typeof progress>;
export type SyncRequest = z.input<typeof sync>;
export type SyncPage = {
  added: number;
  states: { id: string; seen: number; star: string | null }[];
};
export const rules = z
  .object({
    paused: z.boolean(),
    pinned: z.boolean(),
    mode: z.enum(["inherit", "compact", "article", "card"]),
    reading: z.enum(["feed", "full", "original"]),
    ai: z.enum(["inherit", "off", "summary", "translate"]),
    mark: z.enum(["inherit", "off", "open", "scroll", "hover", "visible"]),
    exclude: z.array(z.string().trim().min(1).max(100)).max(32),
  })
  .partial();
export type Rules = z.infer<typeof rules>;
export const media = z
  .array(
    z.object({
      url: z
        .string()
        .url()
        .regex(/^https?:\/\//i)
        .max(2048),
      type: z.string().max(120),
      duration: z.number().nonnegative().optional(),
    }),
  )
  .max(24);
export type Attachment = z.infer<typeof media>[number];

export const offlineChanges = z
  .array(
    z.object({
      id,
      at: z.number().int().positive(),
      kind: z.enum(["read", "star", "opened"]),
      value: z.boolean(),
    }),
  )
  .min(1)
  .max(50);
export type OfflineChange = z.infer<typeof offlineChanges>[number];
export type OfflineIndex = {
  id: string;
  seen: number;
  star: string | null;
  revision: number;
  opened: number | null;
  progress: number | null;
  progress_at: number | null;
};
