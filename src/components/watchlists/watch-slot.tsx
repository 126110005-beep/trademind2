import { Bookmark } from "lucide-react";
import Link from "next/link";
import { signInPath } from "@/lib/account/paths";
import { stockPath } from "@/lib/market/universe";
import { tryWatchlists } from "@/lib/watchlists/data";
import { buttonClass } from "../ui/button";
import { WatchButton } from "./watch-button";

/** Reads the session, so it streams in after the rest of a stock's page. */
export async function WatchSlot({ symbol }: { symbol: string }) {
  const lists = await tryWatchlists();
  if (lists === "failed") return <p className="text-sm text-ink-2">Watchlists did not load.</p>;
  if (lists === null) {
    return (
      <Link href={signInPath(stockPath(symbol))} className={buttonClass("quiet")}>
        <Bookmark aria-hidden /> Watch
      </Link>
    );
  }
  return <WatchButton symbol={symbol} saved={lists} />;
}
