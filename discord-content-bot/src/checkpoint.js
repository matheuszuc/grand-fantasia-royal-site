import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";

export class CheckpointStore {
  constructor(file) {
    this.file = file;
    this.data = {};
    this.pendingWrite = Promise.resolve();
  }

  async load() {
    try {
      this.data = JSON.parse(await readFile(this.file, "utf8"));
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
      this.data = {};
    }
  }

  get(channelId) { return this.data[channelId] ?? null; }

  async set(channelId, messageId) {
    const write = this.pendingWrite.then(async () => {
      this.data[channelId] = messageId;
      await mkdir(dirname(this.file), { recursive: true });
      const temporary = `${this.file}.${process.pid}.${randomUUID()}.tmp`;
      try {
        await writeFile(temporary, `${JSON.stringify(this.data, null, 2)}\n`, "utf8");
        await rename(temporary, this.file);
      } catch (error) {
        await rm(temporary, { force: true }).catch(() => undefined);
        throw error;
      }
    });
    this.pendingWrite = write.catch(() => undefined);
    return write;
  }

  async flush() { await this.pendingWrite; }
}
