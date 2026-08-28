import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { CheckpointStore } from "../src/checkpoint.js";

test("serializa checkpoints concorrentes sem perder canais ou corromper o arquivo", async (context) => {
  const directory = await mkdtemp(join(tmpdir(), "gf-checkpoints-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, "checkpoints.json");
  const store = new CheckpointStore(file);

  await Promise.all([
    store.set("channel-a", "101"),
    store.set("channel-b", "202"),
    store.set("channel-c", "303")
  ]);

  assert.deepEqual(JSON.parse(await readFile(file, "utf8")), {
    "channel-a": "101",
    "channel-b": "202",
    "channel-c": "303"
  });
});
