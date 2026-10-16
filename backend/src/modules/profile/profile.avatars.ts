// Avatares do CAP 70 que o jogador pode escolher no painel. As imagens ficam no
// front (public/assets/cap70/avatars/<key>.webp); o back so guarda a chave.
export const PROFILE_AVATAR_KEYS = ["cristal", "sombra", "rubi", "imperador", "royal"] as const;

export type ProfileAvatarKey = (typeof PROFILE_AVATAR_KEYS)[number];

export function isProfileAvatarKey(value: unknown): value is ProfileAvatarKey {
  return typeof value === "string" && (PROFILE_AVATAR_KEYS as readonly string[]).includes(value);
}
