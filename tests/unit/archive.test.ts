import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { adjustBars, type DailyBar } from "@/lib/market/adjust";
import { readArchive, readNewestArchive, updateArchive } from "@/lib/market/archive";
import { readNewestStore, toDailyBars, updateStore } from "@/lib/market/nse-history";
import { NseRefusedError, resetPacing } from "@/lib/market/nse-mcp";
import { afterLastHole, joinBars } from "@/lib/strategy/history";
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

/** Saves the year and the archive as a build on that evening would, and says which tools the archive asked for. */
async function build(end: string, options: MockOptions = {}, refuseAfter = Infinity) {
  vi.setSystemTime(new Date(`${end}T18:00:00Z`));
  const answer = mockNseFetch({ ...options, end });
  const tools: string[] = [];
  let counting = false;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const { params } = JSON.parse(String(init.body));
    if (counting && params?.name) tools.push(params.name);
    return tools.length > refuseAfter ? new Response("Access denied", { status: 403 }) : answer(url, init);
  });
  const store = await readNewestStore();
  await updateStore(store, new Date());
  counting = true;
  const outcome = await updateArchive(await readNewestArchive(), store, new Date()).catch((error: unknown) => error);
  return { tools, outcome, stocks: (await readArchive())!.stocks };
}

const largestMove = (bars: DailyBar[]) => Math.max(...bars.slice(1).map(({ open }, i) => Math.abs(open / bars[i].close - 1)));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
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

describe("five-year archive", () => {
  it("covers five years, joins a renamed stock and lets late ones start late", async () => {
    const { stocks, outcome } = await build("2026-12-23", { listed: { TCS: "2024-03-04" } });
    expect(outcome).toEqual({ missing: [] });
    expect(Object.keys(stocks)).toHaveLength(48);
    const dates = stocks.SBIN.bars.map(([date]) => date);
    expect([dates[0], dates.at(-1)]).toEqual(["2021-12-23", "2026-12-23"]);
    expect(dates).toHaveLength(1305);
    // Filed under TATAMOTORS until October 2025, and one unbroken series here.
    expect(stocks.TMPV.bars.map(([date]) => date)).toEqual(dates);
    expect(stocks.TCS.bars[0][0]).toBe("2024-03-04");
  }, 20_000);

  it("only asks for corporate actions once the years are there", async () => {
    await build("2026-12-17");
    const { tools, stocks } = await build("2026-12-23");
    expect(new Set(tools)).toEqual(new Set(["get_corporate_actions"]));
    expect(tools).toHaveLength(48);
    expect(stocks.SBIN.bars.at(-1)![0]).toBe("2026-12-23");
    expect(new Set(stocks.SBIN.bars.map(([date]) => date)).size).toBe(stocks.SBIN.bars.length);
    // On a day without a new session there is nothing to ask.
    expect((await build("2026-12-23")).tools).toEqual([]);
  }, 20_000);

  it("notices a small demerger, also one between two builds", async () => {
    const demergers = { ITC: { on: "2025-01-06", keeps: 0.94 }, SBIN: { on: "2026-12-21", keeps: 0.93 } };
    await build("2026-12-17", { demergers });
    const { stocks } = await build("2026-12-23", { demergers });
    for (const symbol of ["ITC", "SBIN"]) {
      const bars = toDailyBars(stocks[symbol]);
      expect(largestMove(bars), symbol).toBeGreaterThan(0.05);
      expect(largestMove(adjustBars(bars, stocks[symbol].actions).bars), symbol).toBeLessThan(0.001);
    }
  }, 20_000);

  it("never takes a bond for the share", async () => {
    // As NSE's server has it for NTPC (more than a year) and HDFC Bank (less than a month).
    const bonds: MockOptions["bonds"] = { NTPC: [["2022-03-14", "2023-08-24"]], HDFCBANK: [["2023-07-17", "2023-08-09"]] };
    const { stocks } = await build("2026-12-23", { bonds });
    const [ntpc, hdfc, sbin] = ["NTPC", "HDFCBANK", "SBIN"].map((symbol) => toDailyBars(stocks[symbol]));
    expect(ntpc.some(({ date }) => date >= "2022-03-14" && date <= "2023-08-24")).toBe(false);
    expect(hdfc).toHaveLength(sbin.length - 18);
    expect(adjustBars(ntpc, stocks.NTPC.actions)).toEqual({ bars: ntpc, notes: [] });
    expect(afterLastHole(ntpc)[0].date).toBe("2023-08-25");
    expect(afterLastHole(hdfc)).toEqual(hdfc);
  }, 20_000);

  it("keeps what it has when NSE refuses, and carries on later", async () => {
    const first = await build("2026-12-23", {}, 300);
    expect(first.outcome).toBeInstanceOf(NseRefusedError);
    const saved = Object.keys(first.stocks).length;
    expect(saved).toBeGreaterThan(5);
    expect(saved).toBeLessThan(48);
    resetPacing();
    const second = await build("2026-12-23");
    expect(Object.keys(second.stocks)).toHaveLength(48);
    // Stocks that were half done when the refusal came may still finish, so a few can be asked for twice.
    expect(second.tools.filter((tool) => tool === "get_corporate_actions").length).toBeLessThanOrEqual(48 - saved + 4);
  }, 20_000);
});

const bar = (date: string, price: number, volume = 100): DailyBar => ({ date, open: price, high: price, low: price, close: price, volume });

describe("joining the archive with newer prices", () => {
  it("scales the archive after a later split", () => {
    const archive = [bar("2026-12-14", 90), bar("2026-12-15", 100), bar("2026-12-16", 110)];
    const recent = [bar("2026-12-15", 50, 200), bar("2026-12-16", 55, 200), bar("2026-12-17", 56, 210)];
    expect(joinBars(archive, recent)).toEqual([bar("2026-12-14", 45, 200), ...recent]);
  });

  it("does not trust the last archived day, which may have been cut short", () => {
    const archive = [bar("2026-12-14", 90), bar("2026-12-15", 100), bar("2026-12-16", 108, 40)];
    const recent = [bar("2026-12-15", 100), bar("2026-12-16", 110), bar("2026-12-17", 111)];
    expect(joinBars(archive, recent)).toEqual([archive[0], ...recent]);
  });

  it("starts with the newer prices when there would be a hole", () => {
    const recent = [bar("2026-12-16", 110)];
    expect(joinBars([bar("2026-12-14", 90)], recent)).toEqual(recent);
    expect(joinBars([], recent)).toEqual(recent);
  });
});

describe("afterLastHole", () => {
  it("starts a stock after its last long hole, and passes over short ones", () => {
    // HDFC Bank lacked four weeks in 2023; NTPC lacked more than a year, and then again some months.
    const dates = ["2022-02-01", "2023-08-25", "2023-08-28", "2024-03-14", "2024-03-15", "2024-04-12", "2024-04-15"];
    const bars = dates.map((date) => bar(date, 100));
    expect(afterLastHole(bars).map(({ date }) => date)).toEqual(dates.slice(3));
    expect(afterLastHole(bars.slice(3))).toEqual(bars.slice(3));
    expect(afterLastHole([])).toEqual([]);
  });
});
