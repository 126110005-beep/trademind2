import type { Metadata } from "next";
import { SignUpForm } from "@/components/account/auth-forms";
import { AuthPage } from "@/components/account/auth-page";
import { safeNext } from "@/lib/account/paths";

export const metadata: Metadata = { title: "Create an account", robots: { index: false } };

export default function SignUpPage({ searchParams }: PageProps<"/sign-up">) {
  return (
    <AuthPage title="Create an account" intro="Free. It keeps your watchlists on every device you sign in on.">
      <Form searchParams={searchParams} />
    </AuthPage>
  );
}

async function Form({ searchParams }: Pick<PageProps<"/sign-up">, "searchParams">) {
  return <SignUpForm next={safeNext((await searchParams).next)} />;
}
