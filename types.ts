import type { Context, Hono } from "hono";
export interface ChatInput {
  messages: { role: "system" | "user"; content: string }[];
  temperature: number;
  max_tokens: number;
  chat_template_kwargs: { enable_thinking: boolean };
}
export interface ChatOutput {
  response?: string;
  choices?: { message?: { content?: string }; finish_reason?: string }[];
}
export interface Bindings {
  DB: D1Database;
  ASSETS?: Fetcher;
  AI_FALLBACK?: string;
  AI?: {
    models?: Ai["models"];
    run(model: string, input: ChatInput): Promise<ChatOutput>;
  };
  AI_MODEL?: string;
  ADMIN_EMAIL?: string;
  INITIAL_EMAIL?: string;
  INITIAL_PASSWORD?: string;
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_URL?: string;
  LEGACY_HOST?: string;
  PRIMARY_HOST?: string;
  WEB_ORIGIN?: string;
  RSSHUB_BASE?: string;
  FEED_HOSTS?: string;
  SHOW_IMAGES?: string;
}
export type Runtime = { Bindings: Bindings };
export type App = Hono<Runtime>;
export type Ctx = Context<Runtime>;
export type Bind = string | number | null | ArrayBuffer | Uint8Array;
export type * from "./models.ts";
