import { z } from "zod";

import { PROFILE_AVATAR_KEYS } from "./profile.avatars.js";

export const setAvatarSchema = z.object({
  avatarKey: z.enum(PROFILE_AVATAR_KEYS).nullable()
});
