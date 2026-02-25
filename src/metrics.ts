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

export function recordFundSuccess(): void {
  fundCount += 1;
}

export function recordSplit(success: boolean): void {
  if (success) {
    splitCount += 1;
    return;
  }
  splitFailures += 1;
}

export function recordRescan(): void {
  staleUtxoRescans += 1;
}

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

