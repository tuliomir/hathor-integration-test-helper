/** Severity levels supported by the structured logger. */
type LogLevel = "info" | "warn" | "error";

/** Structured log entry. Every entry must include an `event` name. */
interface LogPayload {
  event: string;
  requestId?: string;
  [key: string]: unknown;
}

function write(level: LogLevel, payload: LogPayload): void {
  let entry: string;
  try {
    entry = JSON.stringify(
      { ts: new Date().toISOString(), level, ...payload },
      (_k, v) => (typeof v === "bigint" ? v.toString() : v),
    );
  } catch {
    entry = JSON.stringify({
      ts: new Date().toISOString(),
      level,
      event: "logger.serialization_failed",
      originalEvent: payload.event,
    });
  }

  if (level === "error") {
    console.error(entry);
    return;
  }
  if (level === "warn") {
    console.warn(entry);
    return;
  }
  console.log(entry);
}

/**
 * Structured JSON logger. Writes one JSON line per entry to stdout/stderr.
 * All entries include `ts` (ISO timestamp) and `level`.
 */
export const logger = {
  info(payload: LogPayload): void {
    write("info", payload);
  },
  warn(payload: LogPayload): void {
    write("warn", payload);
  },
  error(payload: LogPayload): void {
    write("error", payload);
  },
};

