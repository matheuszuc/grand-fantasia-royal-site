import assert from "node:assert/strict";
import test from "node:test";

import { decodeIniText } from "./read-ini-text.js";

test("ini com linha latin1 antiga e linha UTF-8 nova decodifica cada uma no seu encoding", () => {
  const latin1Line = Buffer.from("100|Poção de Vida|\r\n", "latin1");
  const utf8Line = Buffer.from("62734|Caixa de Núcleos|\r\n", "utf8");

  const text = decodeIniText(Buffer.concat([latin1Line, utf8Line]));
  const lines = text.split(/\r?\n/);

  assert.equal(lines[0], "100|Poção de Vida|");
  assert.equal(lines[1], "62734|Caixa de Núcleos|");
  assert.equal(text.includes("Ã"), false);
});

test("linha so ASCII e linha final sem quebra continuam intactas", () => {
  assert.equal(decodeIniText(Buffer.from("a|b\nc|ção", "utf8")), "a|b\nc|ção");
});
