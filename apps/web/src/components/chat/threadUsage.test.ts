import { UsageDay, type UsageBucket } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import { summarizeThreadUsage } from "./threadUsage";

const bucket = (overrides: Partial<UsageBucket> = {}): UsageBucket => ({
  day: UsageDay.make("2026-10-19"),
  provider: "codex",
  model: "test",
  agentRole: "main",
  totals: {
    uncachedInputTokens: 10,
    cachedInputTokens: 80,
    cacheCreationTokens: 10,
    outputTokens: 100,
    reasoningTokens: 50,
  },
  costUsd: 0.01,
  cacheSavingsUsd: 0,
  costSource: "modelPriced",
  records: 1,
  unpricedRecords: 0,
  sessions: 1,
  ...overrides,
});

describe("chat usage", () => {
  it("includes subagent costs and weights cache misses by input tokens", () => {
    const stats = summarizeThreadUsage([
      bucket(),
      bucket({
        agentRole: "subagent",
        costUsd: 0.02,
        totals: {
          uncachedInputTokens: 50,
          cachedInputTokens: 0,
          cacheCreationTokens: 50,
          outputTokens: 9000,
          reasoningTokens: 8000,
        },
      }),
    ]);
    expect(stats.mainCostUsd).toBe(0.01);
    expect(stats.subagentCostUsd).toBe(0.02);
    expect(stats.totalCostUsd).toBe(0.03);
    expect(stats.cacheMissRate).toBe(0.6);
  });
  it("does not invent a cache miss rate without input usage", () => {
    expect(summarizeThreadUsage([]).cacheMissRate).toBeNull();
    expect(
      summarizeThreadUsage([
        bucket({
          totals: {
            uncachedInputTokens: 0,
            cachedInputTokens: 0,
            cacheCreationTokens: 0,
            outputTokens: 500,
            reasoningTokens: 0,
          },
        }),
      ]).cacheMissRate,
    ).toBeNull();
  });
  it("keeps missing prices separate from known zero costs", () => {
    expect(summarizeThreadUsage([bucket({ costUsd: 0, unpricedRecords: 1 })]).unpricedRecords).toBe(
      1,
    );
    expect(summarizeThreadUsage([bucket({ costUsd: 0 })]).unpricedRecords).toBe(0);
    expect(summarizeThreadUsage([bucket({ costUsd: 0, unpricedRecords: 1 })]).costKnown).toBe(
      false,
    );
    expect(summarizeThreadUsage([bucket({ costUsd: 0 })]).costKnown).toBe(true);
    const mixed = summarizeThreadUsage([
      bucket(),
      bucket({ agentRole: "subagent", costUsd: 0, unpricedRecords: 1 }),
    ]);
    expect(mixed.costKnown).toBe(true);
    expect(mixed.mainCostKnown).toBe(true);
    expect(mixed.subagentCostKnown).toBe(false);
  });
});
