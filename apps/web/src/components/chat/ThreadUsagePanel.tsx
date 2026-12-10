import {
  AuthDiagnosticsReadScope,
  UsageDay,
  type EnvironmentId,
  type ThreadId,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { RefreshCwIcon } from "lucide-react";
import { useEffect } from "react";
import { formatPercent } from "@t3tools/shared/usageFormat";
import { useClientSettings } from "../../hooks/useSettings";
import { useThreadProjection } from "../../state/entities";
import { useEnvironmentQuery } from "../../state/query";
import { useEnvironmentScope } from "../../state/session";
import { serverEnvironment } from "../../state/server";
import { Button } from "../ui/button";
import { ThreadDetailsSection } from "./ThreadDetailsSection";
import { summarizeThreadUsage } from "./threadUsage";

const currency = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});

export function ThreadUsagePanel(props: { environmentId: EnvironmentId; threadId: ThreadId }) {
  const projection = useThreadProjection(props)?.projection ?? null;
  const canRead = useEnvironmentScope(props.environmentId, AuthDiagnosticsReadScope);
  const enabled = useClientSettings((settings) => settings.threadUsagePanelEnabled);
  const active = enabled && canRead;
  const query = useEnvironmentQuery(
    active && projection
      ? serverEnvironment.usageSummary({
          environmentId: props.environmentId,
          input: {
            threadId: props.threadId,
            sinceDay: UsageDay.make(DateTime.formatIso(projection.thread.createdAt).slice(0, 10)),
            untilDay: UsageDay.make(new Date().toISOString().slice(0, 10)),
            timeZone: "UTC",
          },
        })
      : null,
  );
  const { refresh } = query;
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [active, refresh]);
  if (!active) return null;

  // Older servers ignore unknown input fields and would return account-wide totals.
  const summary = query.data?.threadId === props.threadId ? query.data : null;
  const stats = summary ? summarizeThreadUsage(summary.buckets) : null;
  const hasUsage = stats !== null && stats.records > 0;
  const partial = summary?.threadUsageIncomplete || (stats?.unpricedRecords ?? 0) > 0;
  return (
    <ThreadDetailsSection
      headingId="thread-details-usage-heading"
      title="Usage"
      actions={
        <Button
          variant="ghost"
          size="icon-tiny"
          aria-label="Refresh chat usage"
          onClick={refresh}
          disabled={query.isPending}
        >
          <RefreshCwIcon />
        </Button>
      }
    >
      <div
        className="space-y-1 px-1.5 text-xs tabular-nums"
        aria-live="polite"
        aria-busy={query.isPending}
      >
        <div className="flex justify-between gap-3">
          <span>Estimated API cost</span>
          <span>
            {hasUsage && stats.costKnown
              ? `${partial ? "≥ " : ""}${currency.format(stats.totalCostUsd)}`
              : "—"}
          </span>
        </div>
        <div className="flex justify-between gap-3 text-muted-foreground">
          <span>This chat</span>
          <span>{hasUsage && stats.mainCostKnown ? currency.format(stats.mainCostUsd) : "—"}</span>
        </div>
        <div className="flex justify-between gap-3 text-muted-foreground">
          <span>Subagents</span>
          <span>
            {hasUsage && stats.subagentCostKnown ? currency.format(stats.subagentCostUsd) : "—"}
          </span>
        </div>
        <div className="flex justify-between gap-3">
          <span>Cache miss</span>
          <span>{stats?.cacheMissRate == null ? "—" : formatPercent(stats.cacheMissRate)}</span>
        </div>
        <p className="pt-1 text-2xs text-muted-foreground">
          {query.error
            ? "Could not load usage. Refresh to retry."
            : query.isPending && !summary
              ? "Loading usage…"
              : !summary
                ? "Chat usage requires a newer server."
                : !hasUsage
                  ? partial
                    ? "Chat usage is unavailable for these sessions."
                    : "No recorded usage yet."
                  : partial
                    ? "Partial usage; some sessions or prices are unavailable."
                    : "Chat + subagents. Updates every 30 seconds."}
        </p>
        <p className="text-2xs text-muted-foreground">
          API-equivalent estimate. Cache miss counts uncached input and cache writes.
        </p>
      </div>
    </ThreadDetailsSection>
  );
}
