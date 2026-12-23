import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { NewPasswordForm } from "@/components/account/auth-forms";
import { AuthPage } from "@/components/account/auth-page";
import { RECOVERY_COOKIE } from "@/lib/account/recovery";
import { getViewer } from "@/lib/account/viewer";

export const metadata: Metadata = { title: "Choose a new password", robots: { index: false } };

export default function NewPasswordPage() {
  return (
    <AuthPage title="Choose a new password">
      <Form />
    </AuthPage>
  );
}

async function Form() {
  const [viewer, jar] = await Promise.all([getViewer(), cookies()]);
  if (!viewer || !jar.has(RECOVERY_COOKIE)) redirect("/reset-password?notice=expired");
  return <NewPasswordForm />;
}
