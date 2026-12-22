"use client";

import { CheckIcon, CopyIcon, KeyRoundIcon, Loader2Icon, UserPlusIcon } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { issueLoginAction, resetPasswordAction, type TemporaryPasswordResult } from "@/server/actions/accounts";

/** 従業員詳細（管理者）: ログインの発行・仮パスワードの再発行 */
export function LoginAccountPanel({
  employeeId,
  hasLogin,
  retired,
}: {
  employeeId: string;
  hasLogin: boolean;
  retired: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [issued, setIssued] = useState<TemporaryPasswordResult | null>(null);
  const [copied, setCopied] = useState(false);

  const run = (action: (id: string) => Promise<TemporaryPasswordResult>, confirmText: string) => {
    if (!window.confirm(confirmText)) return;
    startTransition(async () => {
      const result = await action(employeeId);
      if (!result.ok) {
        toast.error(result.message ?? "処理に失敗しました");
        return;
      }
      setCopied(false);
      setIssued(result);
    });
  };

  const copy = async () => {
    if (!issued?.temporaryPassword) return;
    try {
      await navigator.clipboard.writeText(issued.temporaryPassword);
      setCopied(true);
    } catch {
      toast.error("コピーできませんでした。表示されている文字を書き写してください。");
    }
  };

  return (
    <div className="space-y-2">
      <p>{hasLogin ? "発行済み" : "未発行"}</p>
      {retired ? (
        <p className="text-xs text-muted-foreground">退職した従業員はログインできません。</p>
      ) : hasLogin ? (
        <Button
          variant="outline"
          size="sm"
          disabled={pending}
          onClick={() =>
            run(resetPasswordAction, "仮パスワードを再発行しますか？今のパスワードは使えなくなります。")
          }
        >
          {pending ? <Loader2Icon className="animate-spin" aria-hidden /> : <KeyRoundIcon aria-hidden />}
          仮パスワードを再発行
        </Button>
      ) : (
        <Button
          size="sm"
          disabled={pending}
          onClick={() => run(issueLoginAction, "この従業員のログインを発行しますか？登録済みのメールアドレスがログインIDになります。")}
        >
          {pending ? <Loader2Icon className="animate-spin" aria-hidden /> : <UserPlusIcon aria-hidden />}
          ログインを発行
        </Button>
      )}

      <Dialog open={!!issued} onOpenChange={(open) => (open ? null : setIssued(null))}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{issued?.message}</DialogTitle>
            <DialogDescription>
              この画面を閉じると仮パスワードは二度と表示されません。本人に直接伝え、ログイン後に右上のメニュー「パスワード変更」で変えてもらってください。
            </DialogDescription>
          </DialogHeader>
          <dl className="space-y-3 rounded-lg border bg-muted/40 p-4 text-sm">
            <div>
              <dt className="text-muted-foreground">ログインID（メールアドレス）</dt>
              <dd className="break-all font-medium">{issued?.email}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">仮パスワード</dt>
              <dd className="flex items-center gap-2">
                <code className="num text-lg font-bold tracking-wider">{issued?.temporaryPassword}</code>
                <Button variant="ghost" size="sm" onClick={copy} aria-label="仮パスワードをコピー">
                  {copied ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />}
                  {copied ? "コピーしました" : "コピー"}
                </Button>
              </dd>
            </div>
          </dl>
          <DialogFooter>
            <Button onClick={() => setIssued(null)}>伝えたので閉じる</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
