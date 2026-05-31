import { mkdir, appendFile } from "node:fs/promises";
import path from "node:path";
import { config } from "./config.js";

function serializeError(error) {
  // Turn an Error object into a JSON-friendly shape.
  if (!error) return undefined;
  return {
    message: error.message,
    stack: error.stack
  };
}

async function writeLogFile(filename, record) {
  // Append one JSON line to the requested log file.
  await mkdir(config.logDir, { recursive: true });
  const logPath = path.join(config.logDir, filename);
  await appendFile(logPath, `${JSON.stringify(record)}\n`, "utf8");
}

async function writeLog(level, message, context = {}, error) {
  // Format a log record, print it, and persist it to disk.
  const record = {
    level,
    message,
    time: new Date().toISOString(),
    ...context
  };

  if (error) {
    record.error = serializeError(error);
  }

  const line = JSON.stringify(record);

  if (level === "info") {
    console.log(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.error(line);
  }

  await writeLogFile("app.log", record);
  if (level === "error") {
    await writeLogFile("error.log", record);
  }
}

export const logger = {
  info(message, context = {}) {
    // Write an informational log entry.
    void writeLog("info", message, context);
  },
  warn(message, context = {}) {
    // Write a warning log entry.
    void writeLog("warn", message, context);
  },
  error(message, error, context = {}) {
    // Write an error log entry with serialized error details.
    void writeLog("error", message, context, error);
  }
};
