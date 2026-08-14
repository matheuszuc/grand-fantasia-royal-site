import type { FastifyReply, FastifyRequest } from "fastify";

import { sessionCookieName } from "../../config/cookies.js";
import { authService } from "../auth/auth.service.js";
import { invitationsService } from "./invitations.service.js";

function requestInfo(request: FastifyRequest) {
  return { ip: request.ip, userAgent: request.headers["user-agent"] };
}

export async function postInvitationCodeController(request: FastifyRequest, reply: FastifyReply) {
  const user = await authService.getCurrentUser(request.cookies[sessionCookieName], requestInfo(request));
  await authService.requireVerifiedUser(user, requestInfo(request));
  const record = await invitationsService.getOrCreateCode(user.id);
  reply.send({ code: record.code, invitationUrl: invitationsService.buildInvitationUrl(record.code) });
}

export async function getAdminInvitationsController(_request: FastifyRequest, reply: FastifyReply) {
  reply.send(await invitationsService.getAdminSummary());
}
