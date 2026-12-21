import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";

export async function createRunLogger({ enabled, logPath, fileEnabled = true }) {
  if (fileEnabled) {
    await mkdir(path.dirname(logPath), { recursive: true });
  }
  const write = async (level, message) => {
    const timestamp = new Date().toISOString();
    const line = `[${timestamp}] ${level.padEnd(5)} ${message}`;
    if (fileEnabled) {
      await appendFile(logPath, `${line}\n`, "utf8");
    }
    if (enabled) {
      (level === "ERROR" ? console.error : console.log)(line);
    }
  };

  return {
    info: message => write("INFO", message),
    error: message => write("ERROR", message),
  };
}
