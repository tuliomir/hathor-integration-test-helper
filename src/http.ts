export interface ApiErrorBody {
  error: string;
  code: string;
  message: string;
  details?: unknown;
}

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

export function ensureRequestId(req: Request): string {
  const incoming = req.headers.get("x-request-id");
  if (incoming && incoming.trim() !== "") {
    return incoming.trim();
  }
  return crypto.randomUUID();
}

export function withRequestIdHeader(res: Response, requestId: string): Response {
  const headers = new Headers(res.headers);
  headers.set("x-request-id", requestId);
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

