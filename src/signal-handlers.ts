import { logger } from "./logger";

interface StoppableServer {
  stop: () => void;
}

interface ProcessLike {
  on(event: "SIGINT" | "SIGTERM", listener: () => void): unknown;
}

interface SignalHandlerOptions {
  processRef?: ProcessLike;
  setTimeoutRef?: typeof setTimeout;
  exitRef?: (code?: number) => void;
}

/**
 * Register graceful shutdown handlers for SIGINT/SIGTERM.
 *
 * Extracted for testability and to keep `index.ts` side effects small.
 */
export function setupSignalHandlers(
  server: StoppableServer,
  options: SignalHandlerOptions = {},
) {
  const processRef = options.processRef ?? process;
  const setTimeoutRef = options.setTimeoutRef ?? setTimeout;
  const exitRef = options.exitRef ?? process.exit;

  let shuttingDown = false;

  const shutdown = (signal: "SIGINT" | "SIGTERM") => {
    if (shuttingDown) return;
    shuttingDown = true;

    logger.info({ event: "server.shutdown_requested", signal });
    try {
      server.stop();
    } catch (error) {
      logger.error({
        event: "server.shutdown_failed",
        signal,
        error: String(error),
      });
      exitRef(1);
      return;
    }

    setTimeoutRef(() => {
      logger.info({ event: "server.stopped", signal });
      exitRef(0);
    }, 200);
  };

  processRef.on("SIGINT", () => shutdown("SIGINT"));
  processRef.on("SIGTERM", () => shutdown("SIGTERM"));

  return { shutdown };
}

