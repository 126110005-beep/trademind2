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
  const id = `00000000-0000-4000-8000-0000000010${String(nextUser).padStart(2, "0")}`;
  await db.query("insert into auth.users (id, email) values ($1, $2)", [id, `batch1-${nextUser}@example.test`]);
  return id;
}

async function revision(user: string): Promise<number> {
  const rows = await asService<{ revision: number }>("select revision from public.paper_portfolios where user_id = $1", [user]);
  return Number(rows[0].revision);
}

async function createLimit(user: string, side: "buy" | "sell", quantity: number, limitPrice: number, session = "2026-01-05") {
  await asService("select public.create_paper_limit_order($1, 'TCS', $2, $3, $4, $5, $6)", [user, side, quantity, limitPrice, session, await revision(user)]);
  const rows = await asService<{ id: string; status: string }>("select id, status from public.paper_limit_orders where user_id = $1 order by created_at", [user]);
  return rows.at(-1)!;
}

async function processLimit(
  user: string,
  id: string,
  session: string,
  price: number,
  quantityFees = 0,
  dailyPnl: number | null = null,
  validationProblem: string | null = null,
  expectedRevision?: number,
) {
  const rows = await asService<{ result: { status: string; reason?: string } }>(
    "select public.process_paper_limit_order($1, $2, $3, $4, $5, $6, $7, $8) as result",
    [user, id, session, price, quantityFees, expectedRevision ?? await revision(user), dailyPnl, validationProblem],
  );
  return rows[0].result;
}

async function manualBuy(user: string, session: string, quantity: number, price: number, requestId: string) {
  await asService(
    "select public.place_paper_order($1, 'TCS', 'buy', $2, $3, 0, $4, $5, $6, null, null, null)",
    [user, quantity, price, session, requestId, `${session}T10:00:00Z`],
  );
}

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(PLATFORM);
  for (const file of readdirSync("supabase/migrations").sort()) await db.exec(readFileSync(path.join("supabase/migrations", file), "utf8"));
}, 60_000);

afterAll(async () => {
  await db.close();
});

describe("paper batch 1 database execution", () => {
  it("fills a limit once at the supplied first eligible session and returns the original fill on retry", async () => {
    const user = await makeUser();
    const request = await createLimit(user, "buy", 1, 100);
    const expectedRevision = await revision(user);
    const filled = await processLimit(user, request.id, "2026-01-07", 90, 0, null, null, expectedRevision);
    expect(filled.status).toBe("filled");
    const rows = await asService<{ session: string; request_id: string }>("select session::text, request_id from public.paper_orders where user_id = $1", [user]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ session: "2026-01-07", request_id: request.id });
    const again = await processLimit(user, request.id, "2026-01-07", 90, 0, null, null, expectedRevision);
    expect(again.status).toBe("filled");
    expect((await asService("select * from public.paper_orders where user_id = $1", [user]))).toHaveLength(1);
  });

  it("returns the original limit request when its request id is retried", async () => {
    const user = await makeUser();
    const requestId = "00000000-0000-4000-8000-000000000001";
    const call = async (quantity: number, limitPrice: number, expectedRevision: number) => {
      const rows = await asService<{ result: { status: string; order: { id: string; quantity: number; limit_price: number } } }>(
        "select public.create_paper_limit_order($1, 'TCS', 'buy', $2, $3, '2026-01-05', $4, $5) as result",
        [user, quantity, limitPrice, expectedRevision, requestId],
      );
      return rows[0].result;
    };

    const first = await call(1, 100, await revision(user));
    const retry = await call(2, 999, 999_999);
    expect(first.status).toBe("pending");
    expect(retry.status).toBe("pending");
    expect(retry.order.id).toBe(requestId);
    expect(retry.order).toMatchObject({ id: requestId, quantity: 1, limit_price: 100 });
    expect(await asService("select * from public.paper_limit_orders where user_id = $1", [user])).toHaveLength(1);
  });

  it("returns the original market fill when its request id is retried", async () => {
    const user = await makeUser();
    const requestId = "00000000-0000-4000-8000-000000000002";
    await manualBuy(user, "2026-01-06", 1, 100, requestId);
    const before = await asService<{ id: string }>("select id from public.paper_orders where user_id = $1", [user]);
    await manualBuy(user, "2026-01-06", 1, 100, requestId);
    const after = await asService<{ id: string }>("select id from public.paper_orders where user_id = $1", [user]);
    expect(after).toEqual(before);
    expect(after).toHaveLength(1);
  });

  it("marks cash, holdings, position-size and daily-loss checks rejected with a reason", async () => {
    const cashUser = await makeUser();
    const cashRequest = await createLimit(cashUser, "buy", 1001, 1000);
    expect((await processLimit(cashUser, cashRequest.id, "2026-01-06", 100)).reason).toBe("Not enough simulated cash for this buy.");

    const holdingsUser = await makeUser();
    const holdingsRequest = await createLimit(holdingsUser, "sell", 1, 100);
    expect((await processLimit(holdingsUser, holdingsRequest.id, "2026-01-06", 100)).reason).toBe("You do not hold that many simulated shares to sell.");

    const sizeUser = await makeUser();
    const sizeRequest = await createLimit(sizeUser, "buy", 300, 1000);
    expect((await processLimit(sizeUser, sizeRequest.id, "2026-01-06", 100)).reason).toBe("Maximum position size exceeded for TCS.");

    const lossUser = await makeUser();
    const lossRequest = await createLimit(lossUser, "buy", 1, 50);
    const loss = await processLimit(lossUser, lossRequest.id, "2026-01-06", 40, 0, -6000);
    expect(loss).toMatchObject({ status: "rejected", reason: "Daily loss limit reached; new buys are blocked." });

    for (const user of [cashUser, holdingsUser, sizeUser, lossUser]) {
      expect(await asService("select * from public.paper_orders where user_id = $1", [user])).toEqual([]);
      const rows = await asService<{ status: string; rejection_reason: string }>("select status, rejection_reason from public.paper_limit_orders where user_id = $1", [user]);
      expect(rows[0].status).toBe("rejected");
      expect(rows[0].rejection_reason).toBeTruthy();
    }
  });

  it("does not let a backdated fill invalidate a newer manual order", async () => {
    const user = await makeUser();
    await asUser(user, "select public.update_paper_risk_settings(1000000, 1000000, null)");
    const request = await createLimit(user, "buy", 500, 1000, "2026-01-04");
    await manualBuy(user, "2026-01-06", 900, 100, "00000000-0000-4000-8000-000000009999");
    const result = await processLimit(user, request.id, "2026-01-05", 100);
    expect(result).toMatchObject({ status: "rejected", reason: "Not enough simulated cash for this buy." });
    const rows = await asService<{ session: string; quantity: number }>("select session::text, quantity from public.paper_orders where user_id = $1", [user]);
    expect(rows).toEqual([{ session: "2026-01-06", quantity: 900 }]);
    const portfolio = await asService<{ cash: number }>("select cash from public.paper_portfolios where user_id = $1", [user]);
    expect(Number(portfolio[0].cash)).toBe(10_000);
  });

  it("stores snapshots and reset clears fills, limit requests and snapshots but keeps risk settings", async () => {
    const user = await makeUser();
    const request = await createLimit(user, "buy", 1, 100);
    await asService(
      "select public.record_paper_snapshots($1, $2, $3::jsonb)",
      [user, await revision(user), JSON.stringify([{ session: "2026-01-05", cash: 100000, invested: 0, value: 100000, realized: 0, unrealized: 0, daily_pnl: 0 }])],
    );
    expect(await asService("select * from public.paper_portfolio_snapshots where user_id = $1", [user])).toHaveLength(1);
    await asUser(user, "select public.reset_paper_portfolio()");
    expect(await asService("select * from public.paper_orders where user_id = $1", [user])).toEqual([]);
    expect(await asService("select * from public.paper_limit_orders where user_id = $1", [user])).toEqual([]);
    expect(await asService("select * from public.paper_portfolio_snapshots where user_id = $1", [user])).toEqual([]);
    const portfolio = await asService<{ cash: number; max_position_value: number; daily_loss_limit: number }>("select cash, max_position_value, daily_loss_limit from public.paper_portfolios where user_id = $1", [user]);
    expect(Number(portfolio[0].cash)).toBe(100_000);
    expect(Number(portfolio[0].max_position_value)).toBe(25_000);
    expect(Number(portfolio[0].daily_loss_limit)).toBe(5_000);
    expect(request.status).toBe("pending");
  });
});
