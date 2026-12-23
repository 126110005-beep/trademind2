import type { Metadata } from "next";
import { SignInForm } from "@/components/account/auth-forms";
import { AuthPage } from "@/components/account/auth-page";
import { safeNext } from "@/lib/account/paths";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

export default function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  return (
    <AuthPage title="Sign in">
      <Form searchParams={searchParams} />
    </AuthPage>
  );
}

async function Form({ searchParams }: Pick<PageProps<"/sign-in">, "searchParams">) {
  const { next, notice } = await searchParams;
  return <SignInForm next={safeNext(next)} notice={typeof notice === "string" ? notice : undefined} />;
}
