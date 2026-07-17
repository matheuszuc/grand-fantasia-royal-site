import { z } from "zod";

export const discordCallbackQuerySchema = z.object({
  code: z.string().min(1).optional(),
  state: z.string().min(32).optional(),
  error: z.string().optional()
});

export const discordConnectQuerySchema = z.object({
  returnTo: z.enum(["integrations", "daily-login", "battle-pass"]).default("integrations")
});

export const discordTokenResponseSchema = z.object({
  access_token: z.string().min(1),
  token_type: z.literal("Bearer")
});

export const discordUserSchema = z.object({
  id: z.string().regex(/^\d+$/),
  username: z.string().min(1).max(100),
  global_name: z.string().max(100).nullable(),
  avatar: z.string().regex(/^[a-zA-Z0-9_]+$/).max(255).nullable()
});

export type DiscordProfile = z.infer<typeof discordUserSchema>;
