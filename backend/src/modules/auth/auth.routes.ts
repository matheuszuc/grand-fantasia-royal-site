import type { FastifyInstance } from "fastify";

import { requireJsonContentType } from "../../middlewares/content-type.js";
import { requireAllowedOrigin } from "../../middlewares/origin-check.js";
import { authRequired } from "../../middlewares/auth-required.js";
import { requireCsrf } from "../../middlewares/require-csrf.js";
import {
  emailVerificationRateLimit,
  loginRateLimit,
  passwordResetRateLimit,
  recaptchaFallbackRateLimit,
  registerRateLimit
} from "../security/rate-limit.js";
import {
  csrfController,
  changePasswordController,
  forgotPasswordController,
  getMeController,
  loginController,
  logoutController,
  recaptchaFallbackController,
  registerController,
  resendVerificationController,
  resetPasswordController,
  verifyEmailCodeController,
  verifyEmailController
} from "./auth.controller.js";

export async function authRoutes(app: FastifyInstance) {
  app.post(
    "/register",
    {
      preHandler: [requireAllowedOrigin, requireJsonContentType, registerRateLimit]
    },
    registerController
  );
  app.post(
    "/login",
    {
      preHandler: [requireAllowedOrigin, requireJsonContentType, loginRateLimit]
    },
    loginController
  );
  app.post(
    "/logout",
    {
      preHandler: [requireAllowedOrigin]
    },
    logoutController
  );
  app.post(
    "/csrf",
    {
      preHandler: [requireAllowedOrigin]
    },
    csrfController
  );
  app.post(
    "/resend-verification",
    {
      preHandler: [requireAllowedOrigin, requireJsonContentType, emailVerificationRateLimit]
    },
    resendVerificationController
  );
  app.post(
    "/resend-verification-email",
    {
      preHandler: [requireAllowedOrigin, requireJsonContentType, emailVerificationRateLimit]
    },
    resendVerificationController
  );
  app.post(
    "/verify-email",
    {
      preHandler: [requireAllowedOrigin, requireJsonContentType, emailVerificationRateLimit]
    },
    verifyEmailController
  );
  app.post(
    "/verify-email-code",
    {
      preHandler: [requireAllowedOrigin, requireJsonContentType, emailVerificationRateLimit]
    },
    verifyEmailCodeController
  );
  app.post(
    "/recaptcha-fallback",
    {
      preHandler: [requireAllowedOrigin, requireJsonContentType, recaptchaFallbackRateLimit]
    },
    recaptchaFallbackController
  );
  app.post(
    "/forgot-password",
    {
      preHandler: [requireAllowedOrigin, requireJsonContentType, passwordResetRateLimit]
    },
    forgotPasswordController
  );
  app.post(
    "/reset-password",
    {
      preHandler: [requireAllowedOrigin, requireJsonContentType, passwordResetRateLimit]
    },
    resetPasswordController
  );
  app.post(
    "/change-password",
    {
      preHandler: [authRequired, requireAllowedOrigin, requireJsonContentType, requireCsrf, passwordResetRateLimit]
    },
    changePasswordController
  );
  // Era a unica rota autenticada por cookie sem verificacao de origem. Leitura,
  // entao nao leva CSRF (nao ha mutacao), mas alinha com as demais no origin check.
  app.get("/me", { preHandler: [requireAllowedOrigin] }, getMeController);
}
