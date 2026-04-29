import { describe, test, expect, beforeEach, afterEach, mock } from "bun:test";
import { createRoutes } from "../../src/app";
import { logger } from "../../src/logger";

mock.module("../../src/routes", () => ({
  handleSimpleWallet: () => {
    logger.info({ event: "handler.simpleWallet" });
    return Response.json({ ok: true });
  },
  handleMultisigWallet: () => Response.json({ ok: true }),
  handleFund: async () => {
    logger.info({ event: "handler.fund" });
    // Schedule a deferred log to verify async propagation
    await new Promise<void>((resolve) =>
      setTimeout(() => {
        logger.info({ event: "handler.fund.deferred" });
        resolve();
      }, 5),
    );
    return Response.json({ ok: true });
  },
  handleStatus: () => Response.json({ ok: true }),
  handleLive: () => Response.json({ ok: true }),
  handleReady: () => Response.json({ ok: true }),
  handleMetrics: () => Response.json({ ok: true }),
}));

type Captured = { payload: Record<string, unknown> };
let captured: Captured[] = [];
let originalLog: typeof console.log;

beforeEach(() => {
  captured = [];
  originalLog = console.log;
  console.log = mock((line: unknown) => {
    captured.push({ payload: JSON.parse(String(line)) as Record<string, unknown> });
  });
});

afterEach(() => {
  console.log = originalLog;
});

describe("withObservability binds X-Test-Name into log context", () => {
  test("logs from handler include testName from header", async () => {
    const routes = createRoutes();
    const req = new Request("http://localhost/simpleWallet", {
      headers: { "X-Test-Name": "my-test-1" },
    });
    await routes["/simpleWallet"].GET(req);

    const handlerLog = captured.find((c) => c.payload.event === "handler.simpleWallet");
    const httpLog = captured.find((c) => c.payload.event === "http.request");
    expect(handlerLog?.payload.testName).toBe("my-test-1");
    expect(httpLog?.payload.testName).toBe("my-test-1");
  });

  test("missing header defaults to 'unknown'", async () => {
    const routes = createRoutes();
    const req = new Request("http://localhost/simpleWallet");
    await routes["/simpleWallet"].GET(req);

    const handlerLog = captured.find((c) => c.payload.event === "handler.simpleWallet");
    expect(handlerLog?.payload.testName).toBe("unknown");
  });

  test("empty header value falls back to 'unknown'", async () => {
    const routes = createRoutes();
    const req = new Request("http://localhost/simpleWallet", {
      headers: { "X-Test-Name": "   " },
    });
    await routes["/simpleWallet"].GET(req);

    const handlerLog = captured.find((c) => c.payload.event === "handler.simpleWallet");
    expect(handlerLog?.payload.testName).toBe("unknown");
  });

  test("propagates testName to logs from setTimeout-scheduled background ops", async () => {
    const routes = createRoutes();
    const req = new Request("http://localhost/fund", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Test-Name": "deferred-test",
      },
      body: JSON.stringify({}),
    });
    await routes["/fund"].POST(req);

    const deferredLog = captured.find((c) => c.payload.event === "handler.fund.deferred");
    expect(deferredLog?.payload.testName).toBe("deferred-test");
  });

  test("trims whitespace from header value", async () => {
    const routes = createRoutes();
    const req = new Request("http://localhost/simpleWallet", {
      headers: { "X-Test-Name": "  trimmed  " },
    });
    await routes["/simpleWallet"].GET(req);

    const handlerLog = captured.find((c) => c.payload.event === "handler.simpleWallet");
    expect(handlerLog?.payload.testName).toBe("trimmed");
  });
});
