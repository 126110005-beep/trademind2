import type { Metadata } from "next";
import { ResetForm } from "@/components/account/auth-forms";
import { AuthPage } from "@/components/account/auth-page";

export const metadata: Metadata = { title: "Reset your password", robots: { index: false } };

export default function ResetPage({ searchParams }: PageProps<"/reset-password">) {
  return (
    <AuthPage title="Reset your password" intro="We email you a link for choosing a new one.">
      <Form searchParams={searchParams} />
    </AuthPage>
  );
}

async function Form({ searchParams }: Pick<PageProps<"/reset-password">, "searchParams">) {
  const { notice } = await searchParams;
  return <ResetForm notice={typeof notice === "string" ? notice : undefined} />;
}
