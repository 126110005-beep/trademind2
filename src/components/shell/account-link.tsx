import { CircleUserRound } from "lucide-react";
import Link from "next/link";
import { getViewer } from "@/lib/account/viewer";

const shape =
  "grid size-10 shrink-0 place-items-center rounded-control text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink [&_svg]:size-[18px]";

/** Reads the session, so it streams in after the rest of the header. */
export async function AccountLink() {
  const viewer = await getViewer();
  if (viewer) {
    return (
      <Link href="/account" aria-label="Your account" title={viewer.email} className={shape}>
        <CircleUserRound aria-hidden />
      </Link>
    );
  }
  return (
    <Link
      href="/sign-in"
      className="grid h-10 shrink-0 place-items-center rounded-control px-3 text-sm font-medium text-accent transition-colors hover:bg-surface-2"
    >
      Sign in
    </Link>
  );
}
