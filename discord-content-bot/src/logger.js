import { appendFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";

export function createLogger(file) {
  async function log(level, message, details) {
    const line = JSON.stringify({ timestamp: new Date().toISOString(), level, message, ...(details ? { details } : {}) });
    console[level === "error" ? "error" : "log"](line);
    await mkdir(dirname(file), { recursive: true });
    await appendFile(file, `${line}\n`, "utf8");
  }
  return {
    info: (message, details) => log("info", message, details),
    warn: (message, details) => log("warn", message, details),
    error: (message, details) => log("error", message, details)
  };
}
