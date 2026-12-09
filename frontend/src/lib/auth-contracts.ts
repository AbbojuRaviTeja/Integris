import { z } from "zod";

export const loginRequestSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(12).max(128),
});

export const registerRequestSchema = loginRequestSchema.extend({
  name: z.string().trim().min(2).max(80),
});

export const authSessionSchema = z.object({
  user: z.object({
    id: z.string().uuid(),
    email: z.string().email(),
    name: z.string(),
  }),
  organization: z.object({
    id: z.string().uuid(),
    name: z.string(),
    slug: z.string(),
  }),
  role: z.enum(["OWNER", "ADMIN", "DEVELOPER", "VIEWER"]),
});

export const authTokenResponseSchema = authSessionSchema.extend({
  accessToken: z.string().min(1),
  expiresIn: z.number().int().positive(),
  refreshToken: z.string().min(1),
  refreshExpiresIn: z.number().int().positive(),
});

export type AuthSession = z.infer<typeof authSessionSchema>;
