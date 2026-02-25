type LogLevel = "info" | "warn" | "error";

interface LogPayload {
  event: string;
  requestId?: string;
  [key: string]: unknown;
}

function write(level: LogLevel, payload: LogPayload): void {
  const entry = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    ...payload,
  });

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

