import { Suspense, type ReactNode } from "react";
import { accountsEnabled } from "@/lib/supabase/config";

/** Frame for sign-in and its neighbours. The form waits for the address bar, so it streams in. */
export function AuthPage({ title, intro, children }: { title: string; intro?: string; children: ReactNode }) {
  return (
    <main id="content" className="flex-1 px-4 py-12 md:py-20">
      <div id="form" className="mx-auto max-w-sm scroll-mt-20">
        <h1 className="text-3xl">{title}</h1>
        {intro && <p className="mt-2.5 text-ink-2">{intro}</p>}
        <div className="mt-8">
          {accountsEnabled ? (
            <Suspense fallback={<FormSkeleton />}>{children}</Suspense>
          ) : (
            <p className="text-ink-2">
              Accounts are not connected on this copy of the site. Stocks, sectors and charts work without one.
            </p>
          )}
        </div>
      </div>
    </main>
  );
}

function FormSkeleton() {
  return (
    <div role="status" className="grid gap-5">
      <span className="sr-only">Loading the form</span>
      <span aria-hidden className="skeleton h-[4.25rem]" />
      <span aria-hidden className="skeleton h-[4.25rem]" />
      <span aria-hidden className="skeleton h-11" />
    </div>
  );
}
