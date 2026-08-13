import assert from "node:assert/strict";
import test from "node:test";

import { TimeoutResend } from "./email.service.js";

test("cliente Resend aplica deadline explicito a requisicao HTTP", async () => {
  const previousFetch = globalThis.fetch;
  let capturedSignal: AbortSignal | null | undefined;

  globalThis.fetch = async (_input, init) => {
    capturedSignal = init?.signal;
    return new Response(JSON.stringify({ id: "email-test" }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });
  };

  try {
    const client = new TimeoutResend("re_test", 1000);
    const result = await client.fetchRequest<{ id: string }>("/emails", { method: "POST" });

    assert.equal(result.data?.id, "email-test");
    assert.ok(capturedSignal instanceof AbortSignal);
  } finally {
    globalThis.fetch = previousFetch;
  }
});
