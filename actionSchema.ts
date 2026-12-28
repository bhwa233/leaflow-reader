import { z } from "zod";
export const condition = z.object({
  group: z.number().int().min(0).optional(),
  field: z.enum([
    "status",
    "siteUrl",
    "feedUrl",
    "mediaCount",
    "duration",
    "title",
    "description",
    "content",
    "author",
    "feed",
    "group",
    "url",
    "domain",
    "type",
    "hours",
    "length",
    "published",
    "sourceId",
    "view",
  ]),
  op: z.enum([
    "contains",
    "excludes",
    "equals",
    "notEquals",
    "starts",
    "ends",
    "regex",
    "gt",
    "lt",
  ]),
  value: z.string().trim().min(1).max(256),
});
export const replacements = z
  .array(
    z.object({ from: z.string().min(1).max(256), to: z.string().max(256) }),
  )
  .max(30);
export const rule = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
  name: z.string().trim().min(1).max(80),
  enabled: z.boolean(),
  match: z.enum(["all", "any"]),
  feeds: z.array(z.string().regex(/^\d{18}$/)),
  conditions: z.array(condition).min(1),
  actions: z.array(
    z.enum([
      "read",
      "star",
      "hide",
      "summary",
      "translate",
      "classify",
      "full",
      "original",
      "notify",
    ]),
  ),
  tags: z.array(z.string().trim().min(1).max(40)),
  rewrites: replacements.optional(),
  webhooks: z.array(z.string().max(2048)).max(15).optional(),
  extended: z.boolean().optional(),
  webhook: z.string().max(2048),
  language: z.string().regex(/^[A-Za-z]{2,8}(-[A-Za-z0-9]{2,8}){0,2}$/),
});
export const minutes = z.number().int().min(1).max(20160);
export const settings = z.object({
  minutes,
  capacity: z.number().int().min(1).max(30),
  rules: z.array(rule),
  revision: z.number().int().min(0),
});
export type Rule = z.infer<typeof rule>;
export type Config = z.infer<typeof settings>;
