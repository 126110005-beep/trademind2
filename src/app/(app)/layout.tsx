import type { ReactNode } from "react";

/** The pages below the header. They are centred like the home page, so every page has the same margins. */
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <main id="content" className="flex-1 px-4 py-8 md:px-8 md:py-10">
      <div className="mx-auto max-w-[78rem]">{children}</div>
    </main>
  );
}
