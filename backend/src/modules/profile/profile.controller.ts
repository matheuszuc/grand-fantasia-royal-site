import type { FastifyReply, FastifyRequest } from "fastify";

import { sessionCookieName } from "../../config/cookies.js";
import { authService } from "../auth/auth.service.js";
import { setAvatarSchema } from "./profile.schemas.js";
import { profileService } from "./profile.service.js";

function requestInfo(request: FastifyRequest) {
  return { ip: request.ip, userAgent: request.headers["user-agent"] };
}

async function getVerifiedUser(request: FastifyRequest) {
  const user = await authService.getCurrentUser(request.cookies[sessionCookieName], requestInfo(request));
  await authService.requireVerifiedUser(user, requestInfo(request));
  return user;
}

export async function putAvatarController(request: FastifyRequest, reply: FastifyReply) {
  const user = await getVerifiedUser(request);
  const input = setAvatarSchema.parse(request.body);
  reply.send(await profileService.setAvatar(user.id, input.avatarKey));
}

export async function getCharactersController(request: FastifyRequest, reply: FastifyReply) {
  const user = await getVerifiedUser(request);
  reply.send(await profileService.getCharacters(user.id));
}
