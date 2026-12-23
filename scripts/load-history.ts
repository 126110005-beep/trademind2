/**
 * Downloads one year of NSE prices before the site starts, slowly enough that NSE does not refuse.
 * Later runs only fetch the sessions that are new. Runs as part of `npm run dev` and `npm run build`.
 *
 * It never fails the build: without NSE, the site shows what was saved before, or the labelled sample.
 */
import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

const MAX_PAUSES = 2;

async function main() {
  if ((process.env.MARKET_DATA_PROVIDER || "nse") !== "nse") return;
  // Loaded after the settings above, because these modules read them on import.
  const { readNewestStore, updateStore, writeStore } = await import("../src/lib/market/nse-history");
  const { coolDownLeft, NseRefusedError, wait } = await import("../src/lib/market/nse-mcp");

  const store = await readNewestStore();
  if (Date.now() - Date.parse(store.checkedAt) < 60 * 60_000) {
    await writeStore(store);
    console.log("NSE history was checked within the last hour.");
    return;
  }
  if (!Object.keys(store.stocks).length) {
    console.log("Downloading one year of NSE prices. The first run takes about two minutes.");
  }

  for (let pauses = 0; ; pauses += 1) {
    try {
      const { latest, missing } = await updateStore(store, new Date(), (done, total) => {
        if (done % 8 === 0) console.log(`  ${done} of ${total} stocks`);
      });
      console.log(`NSE history is complete up to ${latest}${missing.length ? `, except ${missing.join(", ")}` : ""}.`);
      return;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      const saved = Object.keys(store.stocks).length;
      if (!(error instanceof NseRefusedError) || pauses === MAX_PAUSES) {
        console.warn(`NSE history was not updated: ${reason}. ${saved} stocks are saved from before.`);
        return;
      }
      const seconds = Math.ceil(coolDownLeft() / 1000);
      console.warn(`${reason}. ${saved} stocks saved so far; continuing in ${seconds} seconds.`);
      await wait(coolDownLeft());
    }
  }
}

void main();
