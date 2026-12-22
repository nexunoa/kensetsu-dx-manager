import { DownloadIcon, LogOutIcon } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { Brand } from "@/components/layout/brand";
import { Button } from "@/components/ui/button";
import { todayJst } from "@/lib/date";
import { formatDate } from "@/lib/format";
import { logoutAction } from "@/server/actions/auth";
import { getCurrentUser } from "@/server/auth/session";
import { isServiceExpired, serviceEndDate } from "@/server/env";

export const metadata: Metadata = { title: "ご利用期限が過ぎました" };

/** ご利用期限（SERVICE_END_DATE）を過ぎた後に表示する画面。管理者は全データを書き出せる */
export default async function ExpiredPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!isServiceExpired(todayJst())) redirect("/");

  return (
    <div className="flex min-h-dvh items-center justify-center bg-muted/40 p-6">
      <div className="w-full max-w-lg space-y-6 rounded-xl border bg-background p-8 shadow-sm">
        <Brand />
        <div className="space-y-2">
          <h1 className="text-xl font-bold">ご利用期限が過ぎました</h1>
          <p className="text-sm text-muted-foreground">
            この環境のご利用期限は <span className="num font-medium text-foreground">{formatDate(serviceEndDate)}</span> まででした。
            続けてお使いになる場合は、ご契約の窓口までご連絡ください。
          </p>
        </div>
        {user.role === "admin" ? (
          <div className="space-y-2 rounded-lg bg-muted/60 p-4 text-sm">
            <p>登録したデータは、管理者の方がいつでも書き出せます（CSV を ZIP にまとめたファイル）。</p>
            <Button asChild>
              <a href="/api/export" download>
                <DownloadIcon aria-hidden />
                全データを書き出す
              </a>
            </Button>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">データの書き出しが必要な場合は、社内の管理者の方にご相談ください。</p>
        )}
        <form action={logoutAction}>
          <Button type="submit" variant="outline">
            <LogOutIcon aria-hidden />
            ログアウト
          </Button>
        </form>
      </div>
    </div>
  );
}
