import type { ThreadId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

/** Reads session identities without loading conversation history or excluding stopped agents. */
export const readThreadUsageScope = Effect.fn("readThreadUsageScope")(function* (
  threadId: ThreadId,
) {
  const sql = yield* SqlClient.SqlClient;
  return yield* sql<{
    readonly driver: string;
    readonly nativeId: string | null;
    readonly role: "main" | "subagent";
  }>`
    WITH RECURSIVE scoped_threads(thread_id) AS (
      SELECT thread_id FROM orchestration_v2_projection_threads WHERE thread_id = ${threadId}
      UNION
      SELECT child.thread_id FROM orchestration_v2_projection_threads AS child
      JOIN scoped_threads AS parent
        ON json_extract(child.payload_json, '$.lineage.parentThreadId') = parent.thread_id
      WHERE json_extract(child.payload_json, '$.lineage.relationshipToParent') = 'subagent'
      UNION
      SELECT agent.child_thread_id FROM orchestration_v2_projection_subagents AS agent
      JOIN scoped_threads AS parent ON agent.thread_id = parent.thread_id
      WHERE agent.child_thread_id IS NOT NULL
    )
    SELECT DISTINCT p.driver,
      json_extract(p.payload_json, '$.nativeThreadRef.nativeId') AS nativeId,
      CASE WHEN p.thread_id = ${threadId} AND NOT EXISTS (
        SELECT 1 FROM orchestration_v2_projection_subagents AS agent
        WHERE agent.provider_thread_id = p.provider_thread_id
      ) THEN 'main' ELSE 'subagent' END AS role
    FROM orchestration_v2_projection_provider_threads AS p
    WHERE p.thread_id IN (SELECT thread_id FROM scoped_threads)
      OR p.owner_node_id IN (
        SELECT node_id FROM orchestration_v2_projection_nodes
        WHERE thread_id IN (SELECT thread_id FROM scoped_threads)
      )
      OR p.provider_thread_id IN (
        SELECT provider_thread_id FROM orchestration_v2_projection_subagents
        WHERE thread_id IN (SELECT thread_id FROM scoped_threads)
      )
    UNION
    SELECT agent.driver, NULL AS nativeId, 'subagent' AS role
    FROM orchestration_v2_projection_subagents AS agent
    WHERE agent.thread_id IN (SELECT thread_id FROM scoped_threads)
      AND agent.child_thread_id IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM orchestration_v2_projection_provider_threads AS p
        WHERE p.provider_thread_id = agent.provider_thread_id
      )
  `;
});
