/**
 * Entry point: initializes the wallet cache, bootstraps the genesis
 * wallet and UTXO pool, then starts the HTTP server on the configured port.
 */
import { config } from "./src/config";
import { initializeCache } from "./src/wallet.cache";
import { bootstrapFunding } from "./src/startup";
import { applyWalletLibBigIntPatch } from "./src/bigint-patch";
import { createRoutes } from "./src/app";
import { logger } from "./src/logger";
import { setupSignalHandlers } from "./src/signal-handlers";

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
setupSignalHandlers(server);
