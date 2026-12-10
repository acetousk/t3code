import {
  ProviderDriverKind,
  ProviderInstanceId,
  type ModelSelection,
  type ServerProvider,
} from "@t3tools/contracts";
import { it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import { assert } from "vite-plus/test";
import * as Failover from "./CodexAccountFailover.ts";
import { ProviderRegistry } from "./ProviderRegistry.ts";
import { ServerSettingsService } from "../serverSettings.ts";

function account(id: string, overrides: Partial<ServerProvider> = {}): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make(id),
    driver: ProviderDriverKind.make("codex"),
    continuation: { groupKey: "codex:home:/shared" },
    enabled: true,
    installed: true,
    version: "0.163.0",
    status: "ready",
    auth: { status: "authenticated", email: `${id}@example.com` },
    checkedAt: "2026-01-01T00:00:00Z",
    models: [{ slug: "gpt-5-codex", name: "Codex", isCustom: false, capabilities: {} }],
    slashCommands: [],
    skills: [],
    ...overrides,
  };
}

function testLayer(providers: ServerProvider[], enabled = true) {
  const unused = () => Effect.die("Unexpected registry operation");
  return Failover.layer.pipe(
    Layer.provide(ServerSettingsService.layerTest({ codexAccountFailover: enabled })),
    Layer.provide(
      Layer.succeed(
        ProviderRegistry,
        ProviderRegistry.of({
          getProviders: Effect.succeed(providers),
          refresh: unused,
          refreshInstance: unused,
          refreshWorkspaceSnapshot: unused,
          getProviderMaintenanceCapabilitiesForInstance: unused,
          setProviderMaintenanceActionState: unused,
          streamChanges: Stream.empty,
        }),
      ),
    ),
  );
}
const selection: ModelSelection = {
  instanceId: ProviderInstanceId.make("a1"),
  model: "gpt-5-codex",
  options: [{ id: "effort", value: "high" }],
};

it.effect("rotates a1 to a2 to a3 and stops when every account is exhausted", () =>
  Effect.gen(function* () {
    const failover = yield* Failover.CodexAccountFailover;
    const second = yield* failover.next(selection);
    assert.deepEqual(second, { ...selection, instanceId: "a2" });
    const third = yield* failover.next(second!);
    assert.deepEqual(third, { ...selection, instanceId: "a3" });
    assert.isUndefined(yield* failover.next(third!));
    assert.isUndefined(yield* failover.next(selection));
  }).pipe(Effect.provide(testLayer([account("a1"), account("a2"), account("a3")]))),
);

it.effect(
  "rotates accounts without email instead of treating shared history as account identity",
  () =>
    Effect.gen(function* () {
      const failover = yield* Failover.CodexAccountFailover;
      const second = yield* failover.next(selection);
      assert.equal(second?.instanceId, "a2");
      const third = yield* failover.next(second!);
      assert.equal(third?.instanceId, "a3");
      assert.isUndefined(yield* failover.next(third!));
    }).pipe(
      Effect.provide(
        testLayer(
          ["a1", "a2", "a3"].map((id) => account(id, { auth: { status: "authenticated" } })),
        ),
      ),
    ),
);

it.effect("does not switch unless enabled", () =>
  Effect.gen(function* () {
    assert.isUndefined(yield* (yield* Failover.CodexAccountFailover).next(selection));
  }).pipe(Effect.provide(testLayer([account("a1"), account("a2")], false))),
);

it.effect.each([
  { enabled: false },
  { status: "error" as const },
  { auth: { status: "unauthenticated" as const } },
  { auth: { status: "authenticated" as const, email: "a1@example.com" } },
  { auth: { status: "authenticated" as const, email: " A1@EXAMPLE.COM " } },
  { models: [] },
  { driver: ProviderDriverKind.make("claudeAgent") },
  {
    usageLimits: {
      checkedAt: "2026-01-01T00:00:00Z",
      windows: [{ id: "primary", kind: "session" as const, label: "Session", usedPercent: 100 }],
    },
  },
])("skips unavailable, incompatible, duplicate, and exhausted accounts: %j", (overrides) =>
  Effect.gen(function* () {
    const next = yield* (yield* Failover.CodexAccountFailover).next(selection);
    assert.equal(next?.instanceId, "a3");
  }).pipe(Effect.provide(testLayer([account("a1"), account("a2", overrides), account("a3")]))),
);

it.effect("switches between Codex accounts with separate homes", () =>
  Effect.gen(function* () {
    const next = yield* (yield* Failover.CodexAccountFailover).next(selection);
    assert.deepEqual(next, { ...selection, instanceId: ProviderInstanceId.make("a2") });
  }).pipe(
    Effect.provide(
      testLayer([
        account("a1"),
        account("a2", { continuation: { groupKey: "codex:home:/other" } }),
      ]),
    ),
  ),
);

it.effect("never switches a Codex thread to Claude when all Codex accounts are exhausted", () =>
  Effect.gen(function* () {
    const next = yield* (yield* Failover.CodexAccountFailover).next(selection);
    assert.isUndefined(next);
  }).pipe(
    Effect.provide(
      testLayer([
        account("a1"),
        account("claude", { driver: ProviderDriverKind.make("claudeAgent") }),
      ]),
    ),
  ),
);

it.effect("does not move Claude threads to Codex", () =>
  Effect.gen(function* () {
    assert.isUndefined(
      yield* (yield* Failover.CodexAccountFailover).next({
        ...selection,
        instanceId: ProviderInstanceId.make("claude"),
      }),
    );
  }).pipe(
    Effect.provide(
      testLayer([
        account("claude", { driver: ProviderDriverKind.make("claudeAgent") }),
        account("a2"),
      ]),
    ),
  ),
);
