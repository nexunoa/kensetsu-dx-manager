import type { Metadata } from "next";

import { ChangePasswordForm } from "@/components/account/change-password-form";
import { PageHeader } from "@/components/common/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/server/auth/session";

export const metadata: Metadata = { title: "パスワード変更" };

export default async function AccountPage() {
  const user = await requireUser();

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <PageHeader title="パスワード変更" description={`${user.name} さん（${user.email}）のログインパスワードを変更します。`} />
      <Card>
        <CardHeader>
          <CardTitle>新しいパスワード</CardTitle>
          <CardDescription>仮パスワードを受け取った方は、ここで自分だけが知っているパスワードに変えてください。</CardDescription>
        </CardHeader>
        <CardContent>
          <ChangePasswordForm />
        </CardContent>
      </Card>
    </div>
  );
}
