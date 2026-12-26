import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const PLATFORM = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
  create schema auth;
  grant usage on schema auth to anon, authenticated, service_role;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'sub', '')::uuid $$;
`;

let db: PGlite;
let nextUser = 0;
let nextRequest = 0;

async function asService<T = Record<string, unknown>>(sql: string, values: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "service_role" })]);
    await tx.exec("set local role service_role");
    return (await tx.query<T>(sql, values)).rows;
  });
}

async function asUser<T = Record<string, unknown>>(user: string, sql: string, values: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: user })]);
    await tx.exec("set local role authenticated");
    return (await tx.query<T>(sql, values)).rows;
  });
}

async function makeUser(): Promise<string> {
  nextUser += 1;
  const id = `00000000-0000-4000-8000-0000000020${String(nextUser).padStart(2, "0")}`;
  await db.query("insert into auth.users (id, email) values ($1, $2)", [id, `automation-${nextUser}@example.test`]);
  return id;
}

async function makeStrategy(user: string): Promise<string> {
  const rows = await asUser<{ id: string }>(
    user,
    "insert into public.strategies (name, rules) values ($1, $2::jsonb) returning id",
    [`Automation ${nextUser}-${Math.random()}`, JSON.stringify({ test: true })],
  );
  return rows[0].id;
}

async function revision(user: string): Promise<number> {
  const rows = await asService<{ revision: number }>("select revision from public.paper_portfolios where user_id = $1", [user]);
  return Number(rows[0].revision);
}

async function setup(user: string, startsAt = "2026-01-05T09:00:00+05:30") {
  const strategy = await makeStrategy(user);
  await asUser(user, "select public.set_strategy_automation($1, 'enabled')", [strategy]);
  await asService("update public.strategy_automation_periods set starts_at = $2 where strategy_id = $1", [strategy, startsAt]);
  await asService("update public.strategy_automation_state set starts_at = $2 where strategy_id = $1", [strategy, startsAt]);
  const claimed = await asService<{ result: { claimed: boolean; run_id: string } }>(
    "select public.claim_strategy_automation_run($1, $2, '2026-01-06', '2026-01-06T14:00:00Z') as result",
    [user, strategy],
  );
  return { strategy, run: claimed[0].result.run_id };
}

async function place(input: {
  user: string;
  strategy: string;
  run: string;
  requestId?: string;
  signal?: string;
  fill?: string;
  side?: "buy" | "sell";
  quantity?: number;
  price?: number;
  requestedAt?: string;
  expectedRevision?: number;
  problem?: string | null;
}) {
  nextRequest += 1;
  const requestId = input.requestId ?? `00000000-0000-4000-8000-0000000030${String(nextRequest).padStart(2, "0")}`;
  const rows = await asService<{ result: { status: string; reason?: string; order_id?: string; duplicate?: boolean } }>(
    `select public.place_strategy_automation_order(
      $1, $2, $3, $4, $5, $6, 'TCS', $7, $8, $9, 0, $10, $11, null, $12
    ) as result`,
    [
      input.run,
      input.user,
      input.strategy,
      requestId,
      input.signal ?? "2026-01-05",
      input.fill ?? "2026-01-06",
      input.side ?? "buy",
      input.quantity ?? 1,
      input.price ?? 100,
      input.requestedAt ?? "2026-01-06T10:00:00+05:30",
      input.expectedRevision ?? await revision(input.user),
      input.problem ?? null,
    ],
  );
  return rows[0].result;
}

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(PLATFORM);
  for (const file of readdirSync("supabase/migrations").sort()) await db.exec(readFileSync(path.join("supabase/migrations", file), "utf8"));
}, 60_000);

afterAll(async () => db.close());

describe("paper automation database safety", () => {
  it("is off by default and only the owner can change state", async () => {
    const user = await makeUser();
    const other = await makeUser();
    const strategy = await makeStrategy(user);
    expect(await asService("select * from public.strategy_automation_state where strategy_id = $1", [strategy])).toEqual([]);
    await asUser(user, "select public.set_strategy_automation($1, 'enabled')", [strategy]);
    expect(await asUser<{ status: string }>(other, "select status from public.strategy_automation_state where strategy_id = $1", [strategy])).toEqual([]);
    await expect(asUser(other, "select public.set_strategy_automation($1, 'paused')", [strategy])).rejects.toThrow();
    await asUser(user, "select public.set_strategy_automation($1, 'enabled')", [strategy]);
    expect(await asService("select * from public.strategy_automation_periods where strategy_id = $1", [strategy])).toHaveLength(1);
    await asUser(user, "select public.set_strategy_automation($1, 'paused')", [strategy]);
    await asUser(user, "select public.set_strategy_automation($1, 'enabled')", [strategy]);
    await asUser(user, "select public.set_strategy_automation($1, 'stopped')", [strategy]);
    const states = await asService<{ status: string }>("select status from public.strategy_automation_state where strategy_id = $1", [strategy]);
    expect(states[0].status).toBe("stopped");
  });

  it("claims a daily run once, persists its cursor, and prevents a second live claim", async () => {
    const user = await makeUser();
    const { strategy, run } = await setup(user);
    const again = await asService<{ result: { claimed: boolean; reason: string } }>(
      "select public.claim_strategy_automation_run($1, $2, '2026-01-06', '2026-01-06T14:00:00Z') as result",
      [user, strategy],
    );
    expect(again[0].result).toMatchObject({ claimed: false, reason: "already_running" });
    await asService("select public.finish_strategy_automation_run($1, $2, 'succeeded', '2026-01-06')", [run, user]);
    const cursor = await asService<{ cursor_session: string }>("select cursor_session::text from public.strategy_automation_state where strategy_id = $1", [strategy]);
    expect(cursor[0].cursor_session).toBe("2026-01-06");
    const completed = await asService<{ result: { claimed: boolean; reason: string } }>(
      "select public.claim_strategy_automation_run($1, $2, '2026-01-06', '2026-01-06T14:00:00Z') as result",
      [user, strategy],
    );
    expect(completed[0].result).toMatchObject({ claimed: false, reason: "already_succeeded" });
  });

  it("fills once with deterministic metadata and returns the original order on retry", async () => {
    const user = await makeUser();
    const { strategy, run } = await setup(user);
    const requestId = "00000000-0000-4000-8000-000000000401";
    const first = await place({ user, strategy, run, requestId });
    expect(first.status).toBe("filled");
    const retry = await place({ user, strategy, run, requestId, expectedRevision: 999 });
    expect(retry).toMatchObject({ status: "filled", duplicate: true, order_id: first.order_id });
    const differentId = await place({ user, strategy, run });
    expect(differentId).toMatchObject({ status: "filled", duplicate: true, order_id: first.order_id });
    const orders = await asService<{ request_id: string; automation_strategy_id: string; automation_run_id: string; automation_signal_session: string; session: string }>(
      "select request_id, automation_strategy_id, automation_run_id, automation_signal_session::text, session::text from public.paper_orders where user_id = $1",
      [user],
    );
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({ request_id: requestId, automation_strategy_id: strategy, automation_run_id: run, automation_signal_session: "2026-01-05", session: "2026-01-06" });
  });

  it("enforces paper risk limits and logs the rejection without a fill", async () => {
    const user = await makeUser();
    const { strategy, run } = await setup(user);
    await asService("update public.paper_portfolios set max_position_value = 50 where user_id = $1", [user]);
    const result = await place({ user, strategy, run });
    expect(result).toMatchObject({ status: "rejected", reason: "Maximum position size exceeded for TCS." });
    expect(await asService("select * from public.paper_orders where user_id = $1", [user])).toEqual([]);
    await asService("select public.record_strategy_automation_event($1, $2, $3, 'order', 'rejected', '2026-01-06', '2026-01-05', null, null, 'risk')", [run, user, strategy]);
    expect(await asService("select * from public.strategy_automation_events where run_id = $1", [run])).toHaveLength(1);
  });

  it("refuses signals before enablement and orders while paused or after re-enabling", async () => {
    const user = await makeUser();
    const { strategy, run } = await setup(user, "2026-01-05T16:00:00+05:30");
    const early = await place({ user, strategy, run });
    expect(early.status).toBe("skipped");
    expect(early.reason).toContain("continuously enabled");
    await asUser(user, "select public.set_strategy_automation($1, 'paused')", [strategy]);
    const paused = await place({ user, strategy, run });
    expect(paused.status).toBe("skipped");
    await asUser(user, "select public.set_strategy_automation($1, 'enabled')", [strategy]);
    const reenabled = await place({ user, strategy, run });
    expect(reenabled.status).toBe("skipped");
    expect(await asService("select * from public.paper_orders where user_id = $1", [user])).toEqual([]);
  });

  it("stops automation when the saved rules change", async () => {
    const user = await makeUser();
    const { strategy, run } = await setup(user);
    await asUser(user, "update public.strategies set rules = $2::jsonb where id = $1", [strategy, JSON.stringify({ changed: true })]);
    const state = await asService<{ status: string }>("select status from public.strategy_automation_state where strategy_id = $1", [strategy]);
    const runRow = await asService<{ status: string }>("select status from public.strategy_automation_runs where id = $1", [run]);
    expect(state[0].status).toBe("stopped");
    expect(runRow[0].status).toBe("stopped");
    expect((await place({ user, strategy, run })).status).toBe("skipped");
    expect(await asService("select * from public.paper_orders where user_id = $1", [user])).toEqual([]);
  });

  it("recovers an expired run lease as a new attempt", async () => {
    const user = await makeUser();
    const { strategy, run } = await setup(user);
    await asService("update public.strategy_automation_runs set lease_expires_at = now() - interval '1 minute' where id = $1", [run]);
    const claimed = await asService<{ result: { claimed: boolean; attempt: number } }>(
      "select public.claim_strategy_automation_run($1, $2, '2026-01-06', '2026-01-06T14:00:00Z') as result",
      [user, strategy],
    );
    expect(claimed[0].result).toMatchObject({ claimed: true, attempt: 2 });
  });

  it("does not let one user claim another user's run, order, or event", async () => {
    const first = await makeUser();
    const second = await makeUser();
    const a = await setup(first);
    const b = await setup(second);
    const crossOrder = await place({ user: second, strategy: a.strategy, run: a.run });
    expect(crossOrder.status).toBe("error");
    await expect(asService("select public.record_strategy_automation_event($1, $2, $3, 'run', 'failed')", [a.run, second, a.strategy])).rejects.toThrow();
    expect(await asService("select * from public.paper_orders where user_id = $1", [first])).toEqual([]);
    expect(await asService("select * from public.paper_orders where user_id = $1", [second])).toEqual([]);
    expect(await asService("select * from public.strategy_automation_events where user_id = $1", [second])).toEqual([]);
    expect(b.run).not.toBe(a.run);
  });
});
