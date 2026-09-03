import { appendFile, mkdir, rename, rm, stat } from "node:fs/promises";
import { dirname } from "node:path";

const DEFAULT_MAX_BYTES = 10 * 1024 * 1024;
const DEFAULT_MAX_FILES = 5;

async function fileSize(file) {
  try {
    return (await stat(file)).size;
  } catch (error) {
    if (error?.code === "ENOENT") return 0;
    throw error;
  }
}

async function rotate(file, maxFiles) {
  await rm(`${file}.${maxFiles}`, { force: true });
  for (let index = maxFiles - 1; index >= 1; index -= 1) {
    try {
      await rename(`${file}.${index}`, `${file}.${index + 1}`);
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
  }
  try {
    await rename(file, `${file}.1`);
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
}

export function createLogger(file, { maxBytes = DEFAULT_MAX_BYTES, maxFiles = DEFAULT_MAX_FILES } = {}) {
  let pendingWrite = Promise.resolve();

  async function log(level, message, details) {
    const line = JSON.stringify({ timestamp: new Date().toISOString(), level, message, ...(details ? { details } : {}) });
    console[level === "error" ? "error" : "log"](line);
    const serialized = `${line}\n`;
    const write = pendingWrite.then(async () => {
      await mkdir(dirname(file), { recursive: true });
      if (await fileSize(file) + Buffer.byteLength(serialized) > maxBytes) {
        await rotate(file, maxFiles);
      }
      await appendFile(file, serialized, "utf8");
    });
    pendingWrite = write.catch(() => undefined);
    return write;
  }
  return {
    info: (message, details) => log("info", message, details),
    warn: (message, details) => log("warn", message, details),
    error: (message, details) => log("error", message, details),
    flush: async () => { await pendingWrite; }
  };
}
