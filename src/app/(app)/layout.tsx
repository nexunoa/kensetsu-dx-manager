import { AppShell } from "@/components/layout/app-shell";
import { diffDays, todayJst } from "@/lib/date";
import { formatDate } from "@/lib/format";
import { requireUser, withUser } from "@/server/auth/session";
import { isDemoMode, isPublicDemo, serviceEndDate } from "@/server/env";
import { getSettings } from "@/server/queries/common";

const BADGE = isDemoMode
  ? { label: "デモモード", title: "データはサーバーのメモリ上にあり、再起動で初期化されます" }
  : isPublicDemo
    ? { label: "公開デモ", title: "デモデータは毎日 4:00（日本時間）に初期化されます" }
    : null;

/** ご利用期限の何日前から管理者にお知らせを出すか */
const NOTICE_DAYS = 14;

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  const settings = await withUser((db) => getSettings(db));
  const daysLeft = serviceEndDate ? diffDays(serviceEndDate, todayJst()) : null;
  const showNotice = user.role === "admin" && daysLeft !== null && daysLeft >= 0 && daysLeft < NOTICE_DAYS;

  return (
    <AppShell
      user={{ name: user.name, role: user.role, position: user.position, departmentName: user.departmentName }}
      companyName={settings.companyName}
      badge={BADGE}
    >
      {showNotice ? (
        <div role="status" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          ご利用期限は <span className="num font-semibold">{formatDate(serviceEndDate)}</span> までです
          {daysLeft === 0 ? "（今日まで）" : `（あと ${daysLeft} 日）`}。
          続けてお使いになる場合はご契約の窓口へご連絡ください。期限を過ぎても、管理者の方は登録したデータを書き出せます。
        </div>
      ) : null}
      {children}
    </AppShell>
  );
}
