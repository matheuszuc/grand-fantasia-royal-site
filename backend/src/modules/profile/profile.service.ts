import { prisma } from "../../database/prisma.js";
import { gfDatabaseService } from "../game-delivery/gf-database.service.js";
import { getClassName } from "../ranking/class-map.js";
import { isProfileAvatarKey, type ProfileAvatarKey } from "./profile.avatars.js";

export type ProfileCharacter = {
  id: number;
  name: string;
  level: number | null;
  className: string | null;
};

export class ProfileService {
  async setAvatar(userId: string, avatarKey: ProfileAvatarKey | null) {
    const user = await prisma.user.update({
      where: { id: userId },
      data: { avatarKey },
      select: { avatarKey: true }
    });
    return { avatarKey: user.avatarKey };
  }

  // Personagens das contas do jogo vinculadas ao usuario. Sem conta vinculada (ou com
  // o banco do jogo fora do ar) devolve lista vazia e linked=false/available=false para
  // o painel mostrar a mensagem certa em vez de quebrar.
  async getCharacters(userId: string): Promise<{ linked: boolean; available: boolean; characters: ProfileCharacter[] }> {
    const logins = await this.findLinkedLogins(userId);
    if (logins.length === 0) return { linked: false, available: true, characters: [] };

    try {
      const rows = await gfDatabaseService.getCharacterProfilesByAccountLogins(logins);
      return {
        linked: true,
        available: true,
        characters: rows
          .map((row) => ({
            id: row.id,
            name: row.name,
            level: row.level,
            className: row.classId === null ? null : getClassName(row.classId)
          }))
          .sort((a, b) => (b.level ?? 0) - (a.level ?? 0))
      };
    } catch (error) {
      console.warn("Falha ao carregar personagens do jogador", { code: (error as { code?: unknown })?.code });
      return { linked: true, available: false, characters: [] };
    }
  }

  // Avatar de cada personagem do ranking, via conta do jogo -> usuario do site. Falha
  // aqui nunca derruba o Hall da Fama: o chamador trata o mapa vazio como "sem avatar".
  async getAvatarsByCharacterIds(characterIds: number[]): Promise<Map<number, ProfileAvatarKey>> {
    const result = new Map<number, ProfileAvatarKey>();
    if (characterIds.length === 0) return result;

    const accountByCharacter = await gfDatabaseService.getAccountNamesByCharacterIds(characterIds);
    const logins = [...new Set(accountByCharacter.values())];
    if (logins.length === 0) return result;

    const avatarByLogin = await this.findAvatarsByLogins(logins);

    for (const [characterId, login] of accountByCharacter) {
      const avatar = avatarByLogin.get(login);
      if (isProfileAvatarKey(avatar)) result.set(characterId, avatar);
    }
    return result;
  }

  async findLinkedLogins(userId: string): Promise<string[]> {
    const accounts = await prisma.gameAccount.findMany({
      where: { userId, status: "linked" },
      select: { gameLogin: true }
    });
    return accounts.map((account) => account.gameLogin);
  }

  async findAvatarsByLogins(logins: string[]): Promise<Map<string, string | null>> {
    const links = await prisma.gameAccount.findMany({
      where: { gameLogin: { in: logins }, status: "linked" },
      select: { gameLogin: true, user: { select: { avatarKey: true } } }
    });
    return new Map(links.map((link) => [link.gameLogin, link.user.avatarKey]));
  }
}

export const profileService = new ProfileService();
