import type { UsageBucket } from "@t3tools/contracts";

export function summarizeThreadUsage(buckets: readonly UsageBucket[]) {
  let mainCostUsd = 0;
  let subagentCostUsd = 0;
  let inputTokens = 0;
  let missedTokens = 0;
  let unpricedRecords = 0;
  let records = 0;
  let mainRecords = 0;
  let mainUnpricedRecords = 0;
  let subagentRecords = 0;
  let subagentUnpricedRecords = 0;
  for (const bucket of buckets) {
    if (bucket.agentRole === "subagent") {
      subagentCostUsd += bucket.costUsd;
      subagentRecords += bucket.records;
      subagentUnpricedRecords += bucket.unpricedRecords;
    } else {
      mainCostUsd += bucket.costUsd;
      mainRecords += bucket.records;
      mainUnpricedRecords += bucket.unpricedRecords;
    }
    const missed = bucket.totals.uncachedInputTokens + bucket.totals.cacheCreationTokens;
    missedTokens += missed;
    inputTokens += missed + bucket.totals.cachedInputTokens;
    unpricedRecords += bucket.unpricedRecords;
    records += bucket.records;
  }
  return {
    mainCostUsd,
    subagentCostUsd,
    totalCostUsd: mainCostUsd + subagentCostUsd,
    costKnown: records > unpricedRecords,
    mainCostKnown: mainRecords === 0 || mainRecords > mainUnpricedRecords,
    subagentCostKnown: subagentRecords === 0 || subagentRecords > subagentUnpricedRecords,
    cacheMissRate: inputTokens === 0 ? null : missedTokens / inputTokens,
    unpricedRecords,
    records,
  };
}
