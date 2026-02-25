import { config } from "./config";

/**
 * Successful result of parsing a /fund request body.
 */
export interface ParsedFundBody {
  address: string;
  amount: bigint;
}

/**
 * Parse and validate the JSON body of a POST /fund request.
 *
 * Returns either a {@link ParsedFundBody} on success or an error
 * `Response` (status 400) that the caller can return directly.
 *
 * Rules:
 * - `address` is required, must be a non-empty string (whitespace-trimmed).
 * - `amount`:
 *   - undefined/null -> default `config.UTXO_SPLIT_AMOUNT`
 *   - number -> must be finite, positive, integer; converted to BigInt (warns)
 *   - string -> parsed as Number with same checks; converted to BigInt (warns)
 *   - anything else -> 400
 */
export async function parseFundBody(
  req: Request,
): Promise<ParsedFundBody | Response> {
  let body: { address?: string; amount?: unknown };
  try {
    body = await req.json();
  } catch {
    return Response.json(
      { error: "Invalid JSON body" },
      { status: 400 },
    );
  }

  const { address, amount: rawAmount } = body;

  if (!address || typeof address !== "string" || address.trim() === "") {
    return Response.json(
      { error: "address is required and must be a non-empty string" },
      { status: 400 },
    );
  }

  let amount: bigint;
  if (rawAmount === undefined || rawAmount === null) {
    amount = config.UTXO_SPLIT_AMOUNT;
  } else if (typeof rawAmount === "number") {
    if (
      !Number.isFinite(rawAmount) ||
      rawAmount <= 0 ||
      !Number.isInteger(rawAmount)
    ) {
      return Response.json(
        { error: "amount must be a positive integer" },
        { status: 400 },
      );
    }
    console.warn(
      `[/fund] Received numeric amount ${rawAmount}, converting to BigInt`,
    );
    amount = BigInt(rawAmount);
  } else if (typeof rawAmount === "string") {
    const parsed = Number(rawAmount);
    if (
      !Number.isFinite(parsed) ||
      parsed <= 0 ||
      !Number.isInteger(parsed)
    ) {
      return Response.json(
        { error: "amount must be a positive integer" },
        { status: 400 },
      );
    }
    console.warn(
      `[/fund] Received string amount "${rawAmount}", converting to ${parsed}`,
    );
    amount = BigInt(parsed);
  } else {
    return Response.json(
      { error: "amount must be a positive integer" },
      { status: 400 },
    );
  }

  return { address: address.trim(), amount };
}
