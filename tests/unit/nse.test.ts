import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readNewestStore, updateStore } from "@/lib/market/nse-history";
import { NseRefusedError, parseReply, resetPacing } from "@/lib/market/nse-mcp";
import { nseProvider } from "@/lib/market/providers/nse";
import { mockNseFetch, type MockOptions } from "../support/mock-nse";

const disk = vi.hoisted(() => new Map<string, string>());
vi.mock("node:fs/promises", () => ({
  mkdir: async () => undefined,
  writeFile: async (file: string, text: string) => void disk.set(file, text),
  readFile: async (file: string) => {
    const text = disk.get(file);
    if (text === undefined) throw new Error("ENOENT");
    return text;
  },
}));
vi.mock("next/cache", () => ({ cacheLife: () => undefined }));

const EVENING = new Date("2026-12-23T18:00:00Z");

/** Stands in for NSE and counts what it is asked. */
function connect(options: MockOptions = {}, refuseAfter = Infinity) {
  const tools: string[] = [];
  const answer = mockNseFetch(options);
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const { method, params } = JSON.parse(String(init.body));
    tools.push(params?.name ?? method);
    return tools.length > refuseAfter ? new Response("Access denied", { status: 403 }) : answer(url, init);
  });
  return tools;
}

/** Saves history that ends on `end`, as a build on that evening would. */
async function build(end: string, options: MockOptions = {}) {
  vi.setSystemTime(new Date(`${end}T18:00:00Z`));
  connect({ ...options, end });
  await updateStore(await readNewestStore(), new Date());
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: EVENING });
  vi.stubEnv("NSE_REQUEST_INTERVAL_MS", "0");
  vi.spyOn(console, "error").mockImplementation(() => {});
  disk.clear();
  resetPacing();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("NSE provider", () => {
  it("reads JSON and event-stream replies", () => {
    expect(parseReply('{"id":1,"result":{}}', "application/json", 1)?.id).toBe(1);
    const stream = 'event: message\ndata: {"id":7}\n\ndata: {"id":2,"result":{}}\n\n';
    expect(parseReply(stream, "text/event-stream", 2)?.id).toBe(2);
    expect(parseReply(": ping\n\n", "text/event-stream", 2)).toBeNull();
  });

  it("serves the saved year without asking NSE again right after a build", async () => {
    await build("2026-12-23");
    const tools = connect();
    const dataset = await nseProvider.loadDataset(new Date());
    expect(tools).toHaveLength(0);
    expect(dataset.status).toBe("DELAYED");
    expect(dataset.stocks).toHaveLength(48);
    expect(dataset.dates.at(-1)).toBe("2026-12-23");
    expect(dataset.dates[0] <= "2025-12-23").toBe(true);
    expect(dataset.asOf).toBe("2026-12-23T10:00:00.000Z");
    expect(dataset.stocks.every((stock) => stock.sharesCr !== null)).toBe(true);
    expect(dataset.indices.map(({ id }) => id)).toEqual(["NIFTY 50", "NIFTY MIDCAP 100", "NIFTY BANK", "NIFTY IT", "INDIA VIX"]);
    for (const { close } of dataset.indices) expect(close).toHaveLength(dataset.dates.length);
    for (const { open, high, low, close } of dataset.stocks) {
      expect(high.every((value, i) => value >= Math.max(open[i], close[i]))).toBe(true);
      expect(low.every((value, i) => value <= Math.min(open[i], close[i]))).toBe(true);
    }
  });

  it("checks for a new session with one request, and fetches only the sessions it lacks", async () => {
    await build("2026-12-17");
    vi.setSystemTime(EVENING);
    const idle = connect({ end: "2026-12-17" });
    expect((await nseProvider.loadDataset(new Date())).dates.at(-1)).toBe("2026-12-17");
    expect(idle.filter((tool) => tool.startsWith("get_"))).toEqual(["get_bulk_quote"]);

    const busy = connect();
    const dataset = await nseProvider.loadDataset(new Date());
    expect(dataset.dates.slice(-5)).toEqual(["2026-12-17", "2026-12-18", "2026-12-21", "2026-12-22", "2026-12-23"]);
    expect(dataset.stocks).toHaveLength(48);
    expect(busy.filter((tool) => tool === "get_stock_history")).toHaveLength(48);
    expect(busy.filter((tool) => tool === "get_index_history")).toHaveLength(5);
    expect(dataset.indices).toHaveLength(5);
  });

  it("adjusts saved prices for a split that happens after the build", async () => {
    const splits = { TCS: "2026-12-18" };
    await build("2026-12-17", { splits });
    vi.setSystemTime(EVENING);
    connect({ splits });
    const split = (await nseProvider.loadDataset(new Date())).stocks.find((stock) => stock.symbol === "TCS")!;
    const moves = split.close.slice(1).map((close, index) => Math.abs(close / split.close[index] - 1));
    expect(Math.max(...moves)).toBeLessThan(0.05);
    expect(split.notes).toEqual([expect.stringContaining("Face value split")]);
  });

  it("stops at the first refusal, keeps what it has, and carries on later", async () => {
    const refused = connect({}, 100);
    await expect(updateStore(await readNewestStore(), new Date())).rejects.toThrow(NseRefusedError);
    // Requests already on their way may still arrive, but nothing is retried.
    expect(refused.length).toBeLessThanOrEqual(104);
    const saved = Object.keys((await readNewestStore()).stocks).length;
    expect(saved).toBeGreaterThan(10);

    const during = connect();
    await expect(nseProvider.loadQuotes(new Date())).rejects.toThrow(NseRefusedError);
    expect(during).toHaveLength(0);

    vi.setSystemTime(EVENING.getTime() + 3 * 60_000);
    const resumed = connect();
    await updateStore(await readNewestStore(), new Date());
    expect(Object.keys((await readNewestStore()).stocks)).toHaveLength(48);
    expect(resumed.filter((tool) => tool === "get_stock_history").length).toBeLessThanOrEqual((48 - saved) * 5);
  });

  it("names stocks it could not load, and fails when too many are missing", async () => {
    await build("2026-12-23", { unknown: ["TMPV"] });
    expect((await nseProvider.loadDataset(new Date())).missing).toEqual(["TMPV"]);

    disk.clear();
    await expect(nseProvider.loadDataset(new Date())).rejects.toThrow("npm run data:history");
    vi.stubGlobal("fetch", async () => new Response("bad gateway", { status: 502 }));
    await expect(updateStore(await readNewestStore(), new Date())).rejects.toThrow("502");
  });

  it("turns quotes into sessions with India timestamps", async () => {
    connect();
    const board = await nseProvider.loadQuotes(new Date());
    expect(board?.quotes).toHaveLength(48);
    expect(board?.quotes[0]).toMatchObject({ session: "2026-12-23", at: "2026-12-23T10:30:27.000Z" });
    expect(board?.indices).toHaveLength(5);
    expect(board?.indices[0]).toMatchObject({ id: "NIFTY 50", session: "2026-12-23", at: "2026-12-23T10:20:00.000Z" });
  });
});
