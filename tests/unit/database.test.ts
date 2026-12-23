import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";

const MIGRATIONS = "supabase/migrations";
const ASHA = "00000000-0000-4000-8000-00000000000a";
const RAVI = "00000000-0000-4000-8000-00000000000b";

/** The parts of a hosted Supabase database that the migrations build on, including its open default rights. */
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

/** Runs SQL the way the API does for that person. Null means signed out. */
async function as<T = Record<string, unknown>>(user: string | null, sql: string, values: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(user ? { sub: user } : {})]);
    await tx.exec(`set local role ${user ? "authenticated" : "anon"}`);
    return (await tx.query<T>(sql, values)).rows;
  });
}

const signUp = (id: string, email: string, meta: object = {}) =>
  db.query("insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)", [id, email, meta]);

const listOf = async (user: string) => (await as<{ id: string }>(user, "select id from watchlists order by created_at"))[0].id;

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(PLATFORM);
  for (const file of readdirSync(MIGRATIONS).sort()) await db.exec(readFileSync(path.join(MIGRATIONS, file), "utf8"));
  await signUp(ASHA, "asha@example.test", { display_name: "  Asha Rao " });
  await signUp(RAVI, "ravi@example.test");
}, 60_000);

describe("database", () => {
  it("gives every new account a profile and a first watchlist", async () => {
    expect(await as(ASHA, "select display_name from profiles")).toEqual([{ display_name: "Asha Rao" }]);
    expect(await as(RAVI, "select display_name from profiles")).toEqual([{ display_name: "ravi" }]);
    expect(await as(ASHA, "select name from watchlists")).toEqual([{ name: "My watchlist" }]);
  });

  it("accepts any sign-up name without failing", async () => {
    const names = ["", "   ", "x".repeat(500), `${"y".repeat(59)}   z`, null, 7];
    for (const [i, display_name] of names.entries())
      await signUp(`00000000-0000-4000-8000-0000000001${i}0`, `n${i}@example.test`, { display_name });
    const { rows } = await db.query<{ name: string }>(
      "select display_name as name from profiles where id::text like '%0001_0' order by id",
    );
    expect(rows.map(({ name }) => name)).toEqual(["n0", "n1", "x".repeat(60), "y".repeat(59), "n4", "7"]);
  });

  it("has row level security on every table", async () => {
    const { rows } = await db.query("select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity");
    expect(rows).toEqual([]);
  });

  it("lets signed-out visitors run no function", async () => {
    const { rows } = await db.query(
      "select oid::regprocedure::text as name from pg_proc where pronamespace in ('public'::regnamespace, 'private'::regnamespace) and has_function_privilege('anon', oid, 'execute')",
    );
    expect(rows).toEqual([]);
  });

  it("gives signed-out visitors no rights at all", async () => {
    for (const table of ["profiles", "watchlists", "watchlist_stocks"])
      await expect(as(null, `select * from ${table}`)).rejects.toThrow("permission denied");
    await expect(as(null, "select delete_own_account()")).rejects.toThrow("permission denied");
    await expect(as(null, "insert into watchlists (name) values ('x')")).rejects.toThrow("permission denied");
  });

  it("keeps people out of each other's rows", async () => {
    const mine = await listOf(ASHA);
    await as(ASHA, "insert into watchlist_stocks (watchlist_id, symbol) values ($1, 'TCS')", [mine]);

    expect(await as(RAVI, "select * from watchlists where id = $1", [mine])).toEqual([]);
    expect(await as(RAVI, "select * from watchlist_stocks")).toEqual([]);
    expect(await as(RAVI, "select id from profiles where id = $1", [ASHA])).toEqual([]);
    expect(await as(RAVI, "update watchlists set name = 'taken' where id = $1 returning id", [mine])).toEqual([]);
    expect(await as(RAVI, "delete from watchlists where id = $1 returning id", [mine])).toEqual([]);
    expect(await as(RAVI, "delete from watchlist_stocks returning symbol")).toEqual([]);
    await expect(as(RAVI, "insert into watchlist_stocks (watchlist_id, symbol) values ($1, 'INFY')", [mine])).rejects.toThrow("foreign key");
    expect(await as(ASHA, "select symbol from watchlist_stocks")).toEqual([{ symbol: "TCS" }]);
  });

  it("lets nobody set owners, ids or dates", async () => {
    const mine = await listOf(ASHA);
    await expect(as(ASHA, "insert into watchlists (name, user_id) values ('x', $1)", [RAVI])).rejects.toThrow("permission denied");
    await expect(as(ASHA, "update watchlists set user_id = $1", [RAVI])).rejects.toThrow("permission denied");
    await expect(as(ASHA, "insert into watchlist_stocks (watchlist_id, symbol, user_id) values ($1, 'SBIN', $2)", [mine, RAVI])).rejects.toThrow("permission denied");
    await expect(as(ASHA, "update profiles set created_at = now()")).rejects.toThrow("permission denied");
    await expect(as(ASHA, "insert into profiles (id, display_name) values ($1, 'x')", [ASHA])).rejects.toThrow("permission denied");
    await expect(as(ASHA, "delete from profiles")).rejects.toThrow("permission denied");
  });

  it("checks names and symbols", async () => {
    const mine = await listOf(ASHA);
    const add = (symbol: string) => as(ASHA, "insert into watchlist_stocks (watchlist_id, symbol) values ($1, $2)", [mine, symbol]);
    await add("M&M");
    await add("BAJAJ-AUTO");
    await expect(add("TCS")).rejects.toThrow("duplicate");
    for (const wrong of ["tcs", "", "A B", "'; drop table profiles; --"]) await expect(add(wrong)).rejects.toThrow("check constraint");
    await expect(as(ASHA, "insert into watchlists (name) values ('my WATCHLIST')")).rejects.toThrow("duplicate");
    for (const wrong of ["", "  ", " padded", "x".repeat(41)])
      await expect(as(ASHA, "insert into watchlists (name) values ($1)", [wrong])).rejects.toThrow("check constraint");
    await expect(as(ASHA, "update profiles set display_name = ''")).rejects.toThrow("check constraint");
  });

  it("updates the change date", async () => {
    await as(RAVI, "update profiles set display_name = 'Ravi K'");
    const [{ later }] = await as<{ later: boolean }>(RAVI, "select updated_at > created_at as later from profiles");
    expect(later).toBe(true);
  });

  it("limits how much one account can store", async () => {
    await as(RAVI, "insert into watchlists (name) select 'List ' || n from generate_series(1, 19) n");
    await expect(as(RAVI, "insert into watchlists (name) values ('One more')")).rejects.toThrow("up to 20 watchlists");
    const list = await listOf(RAVI);
    await as(RAVI, "insert into watchlist_stocks (watchlist_id, symbol) select $1, 'S' || n from generate_series(1, 200) n", [list]);
    await expect(as(RAVI, "insert into watchlist_stocks (watchlist_id, symbol) values ($1, 'S201')", [list])).rejects.toThrow("up to 200 stocks");
  });

  it("deletes only the caller's account, with everything in it", async () => {
    await as(RAVI, "select delete_own_account()");
    const { rows } = await db.query("select email from auth.users where id = any($1)", [[ASHA, RAVI]]);
    expect(rows).toEqual([{ email: "asha@example.test" }]);
    expect((await db.query("select 1 from watchlists where user_id = $1", [RAVI])).rows).toEqual([]);
    expect((await db.query("select 1 from watchlist_stocks where user_id = $1", [RAVI])).rows).toEqual([]);
    expect(await as(ASHA, "select name from watchlists")).toEqual([{ name: "My watchlist" }]);
  });
});
