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
import { runWithTestName } from "./log-context";

/** A route handler that returns a Response, sync or async. */
type Handler = (req: Request) => Response | Promise<Response>;

/**
 * Read the X-Test-Name header, trim whitespace, default to "unknown" per
 * the RFC's "Request correlation via test name" section.
 */
function resolveTestName(req: Request): string {
  const raw = req.headers.get("x-test-name");
  if (!raw) return "unknown";
  const trimmed = raw.trim();
  return trimmed === "" ? "unknown" : trimmed;
}

/**
 * Wrap a route handler with request-id propagation, latency tracking,
 * structured logging, and catch-all error handling.
 */
function withObservability(route: string, handler: Handler): Handler {
  return (req: Request) => {
    const testName = resolveTestName(req);
    return runWithTestName(testName, () => runHandler(route, req, handler));
  };
}

async function runHandler(
  route: string,
  req: Request,
  handler: Handler,
): Promise<Response> {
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
      jsonError(500, "UNHANDLED_ERROR", "Internal Server Error", false),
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

