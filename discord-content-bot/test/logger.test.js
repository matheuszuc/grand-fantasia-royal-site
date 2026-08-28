import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { createLogger } from "../src/logger.js";

test("rotaciona o log ao atingir o limite de tamanho", async (context) => {
  const directory = await mkdtemp(join(tmpdir(), "gf-logs-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, "bot.log");
  const logger = createLogger(file, { maxBytes: 150, maxFiles: 2 });

  await logger.info("primeira mensagem com tamanho suficiente para rotacao");
  await logger.info("segunda mensagem com tamanho suficiente para rotacao");

  assert.match(await readFile(`${file}.1`, "utf8"), /primeira mensagem/);
  assert.match(await readFile(file, "utf8"), /segunda mensagem/);
});
