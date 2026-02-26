import {
  handleSimpleWallet,
  handleMultisigWallet,
  handleFund,
  handleStatus,
  handleLive,
  handleReady,
  handleMetrics,
} from "./routes";
import { ensureRequestId, jsonError, withRequestIdHeader } from "./http";
import { logger } from "./logger";
import { recordHttpRequest } from "./metrics";

/** A route handler that returns a Response, sync or async. */
type Handler = (req: Request) => Response | Promise<Response>;

/**
 * Wrap a route handler with request-id propagation, latency tracking,
 * structured logging, and catch-all error handling.
 */
function withObservability(route: string, handler: Handler): Handler {
  return async (req: Request) => {
    const requestId = ensureRequestId(req);
    const startedAt = performance.now();
    let status = 500;

    try {
      const res = await handler(req);
      status = res.status;
      return withRequestIdHeader(res, requestId);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      logger.error({
        event: "http.unhandled_error",
        route,
        requestId,
        error: message,
      });
      status = 500;
      return withRequestIdHeader(
        jsonError(500, "UNHANDLED_ERROR", "Internal Server Error"),
        requestId,
      );
    } finally {
      const latencyMs = Number((performance.now() - startedAt).toFixed(2));
      recordHttpRequest(route, status, latencyMs);
      logger.info({
        event: "http.request",
        route,
        method: req.method,
        requestId,
        status,
        latencyMs,
      });
    }
  };
}

/** Build the route table for Bun.serve(), wrapping each handler with observability. */
export function createRoutes() {
  return {
    "/simpleWallet": { GET: withObservability("/simpleWallet", handleSimpleWallet) },
    "/multisigWallet": { GET: withObservability("/multisigWallet", handleMultisigWallet) },
    "/fund": { POST: withObservability("/fund", handleFund) },
    "/status": { GET: withObservability("/status", handleStatus) },
    "/live": { GET: withObservability("/live", handleLive) },
    "/ready": { GET: withObservability("/ready", handleReady) },
    "/metrics": { GET: withObservability("/metrics", handleMetrics) },
  };
}

