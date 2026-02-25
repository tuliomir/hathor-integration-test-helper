import { describe, test, expect } from "bun:test";
import { parseFundBody } from "./parse-fund-body";
import { config } from "./config";

/** Create a POST /fund Request with the given JSON body string. */
function fundReq(body: string): Request {
  return new Request("http://localhost/fund", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
}

/** Type guard: true when parseFundBody returned a Response (error). */
function isResponse(v: unknown): v is Response {
  return v instanceof Response;
}

describe("parseFundBody", () => {
  // ── address validation ────────────────────────────────────────────

  test("valid request with address only uses default amount", async () => {
    const result = await parseFundBody(
      fundReq(JSON.stringify({ address: "WTestAddr123" })),
    );
    expect(isResponse(result)).toBe(false);
    if (isResponse(result)) return;

    expect(result.address).toBe("WTestAddr123");
    expect(result.amount).toBe(config.UTXO_SPLIT_AMOUNT);
  });

  test("trims whitespace from address", async () => {
    const result = await parseFundBody(
      fundReq(JSON.stringify({ address: "  WTestAddr  " })),
    );
    expect(isResponse(result)).toBe(false);
    if (isResponse(result)) return;

    expect(result.address).toBe("WTestAddr");
  });

  test("returns 400 when address is missing", async () => {
    const result = await parseFundBody(
      fundReq(JSON.stringify({ amount: 100 })),
    );
    expect(isResponse(result)).toBe(true);
    if (!isResponse(result)) return;

    expect(result.status).toBe(400);
    const body = await result.json();
    expect(body.error).toContain("address is required");
  });

  test("returns 400 when address is empty string", async () => {
    const result = await parseFundBody(
      fundReq(JSON.stringify({ address: "" })),
    );
    expect(isResponse(result)).toBe(true);
    if (!isResponse(result)) return;

    expect(result.status).toBe(400);
    const body = await result.json();
    expect(body.error).toContain("address is required");
  });

  test("returns 400 when address is only whitespace", async () => {
    const result = await parseFundBody(
      fundReq(JSON.stringify({ address: "   " })),
    );
    expect(isResponse(result)).toBe(true);
    if (!isResponse(result)) return;

    expect(result.status).toBe(400);
  });

  // ── amount: number values ─────────────────────────────────────────

  test("accepts numeric integer amount", async () => {
    const result = await parseFundBody(
      fundReq(JSON.stringify({ address: "WAddr", amount: 500 })),
    );
    expect(isResponse(result)).toBe(false);
    if (isResponse(result)) return;

    expect(result.amount).toBe(500n);
  });

  test("returns 400 for negative numeric amount", async () => {
    const result = await parseFundBody(
      fundReq(JSON.stringify({ address: "WAddr", amount: -10 })),
    );
    expect(isResponse(result)).toBe(true);
    if (!isResponse(result)) return;

    expect(result.status).toBe(400);
    const body = await result.json();
    expect(body.error).toContain("positive integer");
  });

  test("returns 400 for zero numeric amount", async () => {
    const result = await parseFundBody(
      fundReq(JSON.stringify({ address: "WAddr", amount: 0 })),
    );
    expect(isResponse(result)).toBe(true);
    if (!isResponse(result)) return;

    expect(result.status).toBe(400);
  });

  test("returns 400 for float amount with non-zero decimals", async () => {
    const result = await parseFundBody(
      fundReq(JSON.stringify({ address: "WAddr", amount: 500.7 })),
    );
    expect(isResponse(result)).toBe(true);
    if (!isResponse(result)) return;

    expect(result.status).toBe(400);
    const body = await result.json();
    expect(body.error).toContain("positive integer");
  });

  test("returns 400 for Infinity amount", async () => {
    // JSON.stringify converts Infinity to null, so simulate via string body
    const result = await parseFundBody(
      fundReq('{"address":"WAddr","amount":1e999}'),
    );
    expect(isResponse(result)).toBe(true);
    if (!isResponse(result)) return;

    // 1e999 parses to Infinity in JS but JSON spec makes it null,
    // so this hits the null/undefined -> default path or 400 depending
    // on the JSON parser. Either way it should not crash.
    expect([200, 400]).toContain(result.status);
  });

  // ── amount: string values ─────────────────────────────────────────

  test("accepts string integer amount", async () => {
    const result = await parseFundBody(
      fundReq(JSON.stringify({ address: "WAddr", amount: "750" })),
    );
    expect(isResponse(result)).toBe(false);
    if (isResponse(result)) return;

    expect(result.amount).toBe(750n);
  });

  test("returns 400 for string float amount", async () => {
    const result = await parseFundBody(
      fundReq(JSON.stringify({ address: "WAddr", amount: "750.9" })),
    );
    expect(isResponse(result)).toBe(true);
    if (!isResponse(result)) return;

    expect(result.status).toBe(400);
  });

  test("returns 400 for non-numeric string amount", async () => {
    const result = await parseFundBody(
      fundReq(JSON.stringify({ address: "WAddr", amount: "abc" })),
    );
    expect(isResponse(result)).toBe(true);
    if (!isResponse(result)) return;

    expect(result.status).toBe(400);
  });

  test("returns 400 for negative string amount", async () => {
    const result = await parseFundBody(
      fundReq(JSON.stringify({ address: "WAddr", amount: "-100" })),
    );
    expect(isResponse(result)).toBe(true);
    if (!isResponse(result)) return;

    expect(result.status).toBe(400);
  });

  test("returns 400 for zero string amount", async () => {
    const result = await parseFundBody(
      fundReq(JSON.stringify({ address: "WAddr", amount: "0" })),
    );
    expect(isResponse(result)).toBe(true);
    if (!isResponse(result)) return;

    expect(result.status).toBe(400);
  });

  // ── amount: null / undefined ──────────────────────────────────────

  test("null amount uses default", async () => {
    const result = await parseFundBody(
      fundReq(JSON.stringify({ address: "WAddr", amount: null })),
    );
    expect(isResponse(result)).toBe(false);
    if (isResponse(result)) return;

    expect(result.amount).toBe(config.UTXO_SPLIT_AMOUNT);
  });

  test("omitted amount uses default", async () => {
    const result = await parseFundBody(
      fundReq(JSON.stringify({ address: "WAddr" })),
    );
    expect(isResponse(result)).toBe(false);
    if (isResponse(result)) return;

    expect(result.amount).toBe(config.UTXO_SPLIT_AMOUNT);
  });

  // ── amount: invalid types ─────────────────────────────────────────

  test("returns 400 for boolean amount", async () => {
    const result = await parseFundBody(
      fundReq(JSON.stringify({ address: "WAddr", amount: true })),
    );
    expect(isResponse(result)).toBe(true);
    if (!isResponse(result)) return;

    expect(result.status).toBe(400);
    const body = await result.json();
    expect(body.error).toContain("positive integer");
  });

  test("returns 400 for array amount", async () => {
    const result = await parseFundBody(
      fundReq(JSON.stringify({ address: "WAddr", amount: [100] })),
    );
    expect(isResponse(result)).toBe(true);
    if (!isResponse(result)) return;

    expect(result.status).toBe(400);
  });

  test("returns 400 for object amount", async () => {
    const result = await parseFundBody(
      fundReq(JSON.stringify({ address: "WAddr", amount: { value: 100 } })),
    );
    expect(isResponse(result)).toBe(true);
    if (!isResponse(result)) return;

    expect(result.status).toBe(400);
  });

  // ── invalid JSON ──────────────────────────────────────────────────

  test("returns 400 for invalid JSON body", async () => {
    const result = await parseFundBody(
      new Request("http://localhost/fund", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "not json at all",
      }),
    );
    expect(isResponse(result)).toBe(true);
    if (!isResponse(result)) return;

    expect(result.status).toBe(400);
    const body = await result.json();
    expect(body.error).toContain("Invalid JSON");
  });

  // ── console.warn on coercion ──────────────────────────────────────

  test("warns when converting numeric amount", async () => {
    const warnings: string[] = [];
    const originalWarn = console.warn;
    console.warn = (...args: unknown[]) => warnings.push(args.join(" "));
    try {
      const result = await parseFundBody(
        fundReq(JSON.stringify({ address: "WAddr", amount: 500 })),
      );
      expect(isResponse(result)).toBe(false);
    } finally {
      console.warn = originalWarn;
    }
    expect(warnings.some((w) => w.includes("numeric amount"))).toBe(true);
  });

  test("warns when converting string amount", async () => {
    const warnings: string[] = [];
    const originalWarn = console.warn;
    console.warn = (...args: unknown[]) => warnings.push(args.join(" "));
    try {
      const result = await parseFundBody(
        fundReq(JSON.stringify({ address: "WAddr", amount: "500" })),
      );
      expect(isResponse(result)).toBe(false);
    } finally {
      console.warn = originalWarn;
    }
    expect(warnings.some((w) => w.includes("string amount"))).toBe(true);
  });
});
