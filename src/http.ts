/** Standard JSON error body returned by all error responses. */
export interface ApiErrorBody {
  error: string;
  code: string;
  message: string;
  details?: unknown;
}

/** Build a JSON error Response with the given status, code, and message. */
export function jsonError(
  status: number,
  code: string,
  message: string,
  details?: unknown,
): Response {
  const body: ApiErrorBody = {
    error: message,
    code,
    message,
  };

  if (details !== undefined) {
    body.details = details;
  }

  return Response.json(body, { status });
}

/** Extract the x-request-id header from the request, or generate a UUID if absent. */
export function ensureRequestId(req: Request): string {
  const incoming = req.headers.get("x-request-id");
  if (incoming && incoming.trim() !== "") {
    return incoming.trim();
  }
  return crypto.randomUUID();
}

/** Clone a Response with the x-request-id header set for tracing. */
export function withRequestIdHeader(res: Response, requestId: string): Response {
  const headers = new Headers(res.headers);
  headers.set("x-request-id", requestId);
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

