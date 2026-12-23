import { afterEach, describe, expect, it, vi } from "vitest";
import { parseReply } from "@/lib/market/nse-mcp";
import { nseProvider } from "@/lib/market/providers/nse";
import { mockNseFetch } from "../support/mock-nse";

afterEach(() => vi.unstubAllGlobals());

describe("NSE provider", () => {
  it("reads JSON and event-stream replies", () => {
    expect(parseReply('{"id":1,"result":{}}', "application/json", 1)?.id).toBe(1);
    const stream = 'event: message\ndata: {"id":7}\n\ndata: {"id":2,"result":{}}\n\n';
    expect(parseReply(stream, "text/event-stream", 2)?.id).toBe(2);
    expect(parseReply(": ping\n\n", "text/event-stream", 2)).toBeNull();
  });

  it("pages through a year of history and labels it delayed", async () => {
    vi.stubGlobal("fetch", mockNseFetch());
    const dataset = await nseProvider.loadDataset(new Date("2026-12-23T18:00:00Z"));
    expect(dataset.status).toBe("DELAYED");
    expect(dataset.stocks).toHaveLength(48);
    expect(dataset.dates.at(-1)).toBe("2026-12-23");
    expect(dataset.dates[0] <= "2025-12-23").toBe(true);
    expect(dataset.asOf).toBe("2026-12-23T10:00:00.000Z");
    expect(dataset.stocks.every((stock) => stock.sharesCr !== null)).toBe(true);
  });

  it("reports stocks it could not load, and fails when too many are missing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", mockNseFetch({ unknown: ["TMPV"] }));
    const dataset = await nseProvider.loadDataset(new Date("2026-12-23T18:00:00Z"));
    expect(dataset.missing).toEqual(["TMPV"]);

    vi.stubGlobal("fetch", async () => new Response("bad gateway", { status: 502 }));
    await expect(nseProvider.loadDataset(new Date("2026-12-23T18:00:00Z"))).rejects.toThrow();
  }, 30_000);

  it("turns quotes into sessions with India timestamps", async () => {
    vi.stubGlobal("fetch", mockNseFetch());
    const board = await nseProvider.loadQuotes(new Date("2026-12-23T18:00:00Z"));
    expect(board?.quotes).toHaveLength(48);
    expect(board?.quotes[0]).toMatchObject({ session: "2026-12-23", at: "2026-12-23T10:30:27.000Z" });
  });
});
