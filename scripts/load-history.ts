/**
 * Downloads NSE prices before the site starts, slowly enough that NSE does not refuse. First the year that
 * every page needs, then, with `--archive`, the four years before it that strategy tests use. Later runs only
 * fetch the sessions that are new. Runs as part of `npm run dev` and `npm run build`.
 *
 * It never fails the build: without NSE, the site shows what was saved before, or the labelled sample.
 */
import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

async function main() {
  if ((process.env.MARKET_DATA_PROVIDER || "nse") !== "nse") return;
  // Loaded after the settings above, because these modules read them on import.
  const { readNewestStore, updateStore, writeStore } = await import("../src/lib/market/nse-history");
  const { coolDownLeft, NseRefusedError, wait } = await import("../src/lib/market/nse-mcp");
  const { readNewestArchive, updateArchive } = await import("../src/lib/market/archive");

  const count = (every: number) => (done: number, total: number) => {
    if (done % every === 0) console.log(`  ${done} of ${total} stocks`);
  };

  /** Waits out a refusal and carries on from what was saved. Gives up quietly after a few of them. */
  async function patiently(what: string, pauses: number, job: () => Promise<string>, saved: () => number) {
    for (let taken = 0; ; taken += 1) {
      try {
        console.log(await job());
        return;
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        if (!(error instanceof NseRefusedError) || taken === pauses) {
          console.warn(`${what} was not updated: ${reason}. ${saved()} stocks are saved.`);
          return;
        }
        console.warn(`${reason}. ${saved()} stocks saved so far; continuing in ${Math.ceil(coolDownLeft() / 1000)} seconds.`);
        await wait(coolDownLeft());
      }
    }
  }

  const except = (missing: string[]) => (missing.length ? `, except ${missing.join(", ")}` : "");

  const store = await readNewestStore();
  if (Date.now() - Date.parse(store.checkedAt) < 60 * 60_000) {
    await writeStore(store);
    console.log("NSE history was checked within the last hour.");
  } else {
    if (!Object.keys(store.stocks).length) {
      console.log("Downloading one year of NSE prices. The first run takes about two minutes.");
    }
    await patiently(
      "NSE history",
      2,
      async () => {
        const { latest, missing } = await updateStore(store, new Date(), count(8));
        return `NSE history is complete up to ${latest}${except(missing)}.`;
      },
      () => Object.keys(store.stocks).length,
    );
  }

  if (!process.argv.includes("--archive")) return;
  const archive = await readNewestArchive();
  if (!Object.keys(archive.stocks).length) {
    console.log("Downloading four more years for strategy tests. The first run takes about six minutes.");
  }
  await patiently(
    "The long history",
    4,
    async () => `The long history is complete${except((await updateArchive(archive, store, new Date(), count(8))).missing)}.`,
    () => Object.keys(archive.stocks).length,
  );
}

void main();
