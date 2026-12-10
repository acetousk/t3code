import type { ModelSelection } from "@t3tools/contracts";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { ProviderRegistry } from "./ProviderRegistry.ts";
import { ServerSettingsService } from "../serverSettings.ts";

export class CodexAccountFailover extends Context.Service<
  CodexAccountFailover,
  {
    readonly next: (current: ModelSelection) => Effect.Effect<ModelSelection | undefined>;
  }
>()("t3/provider/CodexAccountFailover") {}

const make = Effect.gen(function* () {
  const registry = yield* ProviderRegistry;
  const settings = yield* ServerSettingsService;
  const unavailableUntil = new Map<string, number>();
  const next = Effect.fn("CodexAccountFailover.next")(function* (current: ModelSelection) {
    const preferences = yield* settings.getSettings.pipe(Effect.orElseSucceed(() => undefined));
    if (!preferences?.codexAccountFailover) return;
    const providers = yield* registry.getProviders;
    const source = providers.find((provider) => provider.instanceId === current.instanceId);
    if (source?.driver !== "codex") return;
    const now = yield* Clock.currentTimeMillis;
    for (const [key, until] of unavailableUntil) {
      if (until <= now) unavailableUntil.delete(key);
    }
    const identity = (provider: (typeof providers)[number]) =>
      `${provider.driver}:${provider.auth.email?.trim().toLowerCase() || provider.instanceId}`;
    const resetTimes = (source.usageLimits?.windows ?? [])
      .filter((window) => window.usedPercent >= 100 && window.resetsAt)
      .map((window) => Date.parse(window.resetsAt!))
      .filter((reset) => Number.isFinite(reset) && reset > now);
    // Managed ChatGPT accounts do not always report a reset time. Keep them
    // out of this retry chain instead of cycling endlessly through empty accounts.
    unavailableUntil.set(
      identity(source),
      resetTimes.length ? Math.max(...resetTimes) : now + 3_600_000,
    );
    const available = (provider: (typeof providers)[number]) =>
      provider.enabled &&
      provider.status === "ready" &&
      provider.auth.status === "authenticated" &&
      !unavailableUntil.has(identity(provider)) &&
      !(provider.usageLimits?.windows ?? []).some(
        (window) =>
          window.usedPercent >= 100 &&
          (!window.resetsAt ||
            !Number.isFinite(Date.parse(window.resetsAt)) ||
            Date.parse(window.resetsAt) > now),
      );
    const target = providers.find(
      (provider) =>
        provider.driver === "codex" &&
        provider.instanceId !== source.instanceId &&
        identity(provider) !== identity(source) &&
        available(provider) &&
        provider.models.some((model) => model.slug === current.model),
    );
    return target ? { ...current, instanceId: target.instanceId } : undefined;
  });
  return CodexAccountFailover.of({ next });
});

export const layer = Layer.effect(CodexAccountFailover, make);
