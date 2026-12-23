import Link from "next/link";
import { REPO_URL, SITE_NAME } from "@/lib/site";

export function Footer() {
  return (
    <footer className="border-t border-line px-4 py-10 text-sm text-ink-2 md:px-6">
      <div className="mx-auto flex max-w-6xl flex-wrap justify-between gap-x-16 gap-y-6">
        <p className="max-w-xl">
          {SITE_NAME} is for learning and research. It is not investment advice, it is not affiliated with NSE or BSE, and
          it cannot place real orders.
        </p>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-2">
          <Link href="/stocks" className="hover:text-ink">
            Stocks
          </Link>
          <Link href="/data" className="hover:text-ink">
            Data and methods
          </Link>
          <a href={REPO_URL} className="hover:text-ink">
            Source code
          </a>
        </nav>
      </div>
    </footer>
  );
}
