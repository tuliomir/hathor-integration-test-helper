/** Per-route request counter and latency accumulator. */
type RouteMetric = {
  requests: number;
  errors: number;
  totalLatencyMs: number;
};

const routeMetrics = new Map<string, RouteMetric>();
let fundCount = 0;
let staleUtxoRescans = 0;
let splitCount = 0;
let splitFailures = 0;

function getRouteMetric(route: string): RouteMetric {
  const existing = routeMetrics.get(route);
  if (existing) return existing;

  const fresh: RouteMetric = {
    requests: 0,
    errors: 0,
    totalLatencyMs: 0,
  };
  routeMetrics.set(route, fresh);
  return fresh;
}

/** Record an HTTP request for a route, incrementing count and accumulating latency. */
export function recordHttpRequest(
  route: string,
  status: number,
  latencyMs: number,
): void {
  const metric = getRouteMetric(route);
  metric.requests += 1;
  metric.totalLatencyMs += latencyMs;
  if (status >= 400) {
    metric.errors += 1;
  }
}

/** Increment the successful fund transaction counter. */
export function recordFundSuccess(): void {
  fundCount += 1;
}

/** Record a UTXO split attempt, incrementing successes or failures. */
export function recordSplit(success: boolean): void {
  if (success) {
    splitCount += 1;
    return;
  }
  splitFailures += 1;
}

/** Increment the stale-UTXO rescan counter. */
export function recordRescan(): void {
  staleUtxoRescans += 1;
}

/** Return a point-in-time snapshot of all collected metrics. */
export function getMetricsSnapshot() {
  const routes: Record<string, { requests: number; errors: number; avgLatencyMs: number }> = {};

  for (const [route, metric] of routeMetrics.entries()) {
    routes[route] = {
      requests: metric.requests,
      errors: metric.errors,
      avgLatencyMs:
        metric.requests === 0
          ? 0
          : Number((metric.totalLatencyMs / metric.requests).toFixed(2)),
    };
  }

  return {
    routes,
    fundCount,
    staleUtxoRescans,
    splitCount,
    splitFailures,
  };
}

