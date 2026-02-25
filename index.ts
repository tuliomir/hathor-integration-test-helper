import { config } from "./src/config";
import { initializeCache } from "./src/wallet.cache";
import { bootstrapFunding } from "./src/startup";
import { applyWalletLibBigIntPatch } from "./src/bigint-patch";
import { createRoutes } from "./src/app";
import { logger } from "./src/logger";

applyWalletLibBigIntPatch();
initializeCache();
void bootstrapFunding();

const server = Bun.serve({
  port: config.PORT,
  routes: createRoutes(),
  fetch() {
    return new Response("Not Found", { status: 404 });
  },
});

logger.info({
  event: "server.started",
  port: config.PORT,
  baseUrl: `http://localhost:${config.PORT}`,
});

let shuttingDown = false;

function setupSignalHandlers(): void {
  const shutdown = (signal: NodeJS.Signals) => {
    if (shuttingDown) return;
    shuttingDown = true;

    logger.info({ event: "server.shutdown_requested", signal });
    server.stop();

    setTimeout(() => {
      logger.info({ event: "server.stopped", signal });
      process.exit(0);
    }, 200);
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

setupSignalHandlers();

