import { describe, test, expect } from "bun:test";
import { setupSignalHandlers } from "../../src/signal-handlers";

describe("setupSignalHandlers", () => {
  test("registers SIGINT and SIGTERM handlers", () => {
    const handlers: Partial<Record<"SIGINT" | "SIGTERM", () => void>> = {};
    const processRef = {
      on(event: "SIGINT" | "SIGTERM", listener: () => void) {
        handlers[event] = listener;
      },
    };

    setupSignalHandlers(
      { stop: () => {} },
      {
        processRef,
        setTimeoutRef: ((fn: () => void) => {
          fn();
          return 0 as unknown as ReturnType<typeof setTimeout>;
        }) as typeof setTimeout,
        exitRef: () => {},
      },
    );

    expect(handlers.SIGINT).toBeDefined();
    expect(handlers.SIGTERM).toBeDefined();
  });

  test("stops and exits only once even on repeated signals", () => {
    const handlers: Partial<Record<"SIGINT" | "SIGTERM", () => void>> = {};
    let stopCalls = 0;
    let exitCalls = 0;

    const processRef = {
      on(event: "SIGINT" | "SIGTERM", listener: () => void) {
        handlers[event] = listener;
      },
    };

    setupSignalHandlers(
      {
        stop: () => {
          stopCalls += 1;
        },
      },
      {
        processRef,
        setTimeoutRef: ((fn: () => void) => {
          fn();
          return 0 as unknown as ReturnType<typeof setTimeout>;
        }) as typeof setTimeout,
        exitRef: () => {
          exitCalls += 1;
        },
      },
    );

    expect(handlers.SIGTERM).toBeDefined();
    expect(handlers.SIGINT).toBeDefined();
    handlers.SIGTERM!();
    handlers.SIGINT!();
    handlers.SIGTERM!();

    expect(stopCalls).toBe(1);
    expect(exitCalls).toBe(1);
  });
});

