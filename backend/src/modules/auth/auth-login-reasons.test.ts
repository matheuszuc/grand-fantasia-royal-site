import assert from "node:assert/strict";
import test from "node:test";

import { loginFailureReasonCode } from "./auth.service.js";

test("login failure reasons distinguish authentication paths without changing public errors", () => {
  assert.equal(loginFailureReasonCode({ userFound: false }), "USER_NOT_FOUND");
  assert.equal(loginFailureReasonCode({ userFound: true, passwordMatches: false }), "INVALID_PASSWORD");
  assert.equal(loginFailureReasonCode({ userFound: true, status: "pending_verification" }), "PENDING_VERIFICATION");
  assert.equal(loginFailureReasonCode({ userFound: true, locked: true }), "ACCOUNT_LOCKED");
  assert.equal(loginFailureReasonCode({ userFound: true, status: "suspended" }), "ACCOUNT_DISABLED");
  assert.equal(loginFailureReasonCode({ userFound: true }), "UNKNOWN_AUTH_FAILURE");
});
