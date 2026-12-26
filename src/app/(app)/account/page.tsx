import type { Metadata } from "next";
import { Suspense } from "react";
import { DeleteForm, NameForm, PasswordForm, SignOutForm } from "@/components/account/account-forms";
import { requireViewer } from "@/lib/account/viewer";
import { formatDate } from "@/lib/format";
import { createSupabase } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Your account", robots: { index: false } };

export default function AccountPage() {
  return (
    <>
      <h1 className="text-3xl">Your account</h1>
      <Suspense
        fallback={
          <div role="status" className="mt-8 grid max-w-md gap-5">
            <span className="sr-only">Loading your account</span>
            <span aria-hidden className="skeleton h-6" />
            <span aria-hidden className="skeleton h-11" />
            <span aria-hidden className="skeleton h-11" />
          </div>
        }
      >
        <Account />
      </Suspense>
    </>
  );
}

async function Account() {
  const viewer = await requireViewer("/account");
  const supabase = await createSupabase();
  const { data: profile, error } = await supabase
    .from("profiles")
    .select("display_name, created_at")
    .eq("id", viewer.id)
    .maybeSingle();
  if (error) throw new Error(`Profile did not load: ${error.message}`);

  return (
    <>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
        <p className="text-ink-2">
          Signed in as <span className="wrap-anywhere text-ink">{viewer.email}</span>
          {profile && `, a member since ${formatDate(profile.created_at.slice(0, 10))}`}.
        </p>
        <SignOutForm />
      </div>
      <div className="mt-10 divide-y divide-line border-y border-line [&>section]:grid [&>section]:gap-x-16 [&>section]:gap-y-5 [&>section]:py-8 md:[&>section]:grid-cols-[1fr_1.4fr]">
        <section aria-labelledby="name">
          <div>
            <h2 id="name" className="text-xl">
              Name
            </h2>
            <p className="mt-1.5 text-ink-2">Only you see it.</p>
          </div>
          <NameForm name={profile?.display_name ?? ""} />
        </section>
        <section aria-labelledby="password">
          <h2 id="password" className="text-xl">
            Password
          </h2>
          <PasswordForm email={viewer.email} />
        </section>
        <section aria-labelledby="delete">
          <div>
            <h2 id="delete" className="text-xl">
              Delete this account
            </h2>
            <p className="mt-1.5 text-ink-2">
              Removes your profile, watchlists, saved strategies, paper portfolio and alerts straight away. Nobody can bring them back.
            </p>
          </div>
          <DeleteForm email={viewer.email} />
        </section>
      </div>
    </>
  );
}
