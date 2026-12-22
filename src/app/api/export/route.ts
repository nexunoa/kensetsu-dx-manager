import { NextResponse } from "next/server";

import { todayJst } from "@/lib/date";
import { getCurrentUser } from "@/server/auth/session";
import { getDatabase } from "@/server/db";
import { buildFullExport } from "@/server/export/tables";

export const maxDuration = 60;

/** 全データの書き出し（管理者のみ。ZIP にまとめた CSV） */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return new NextResponse("Unauthorized", { status: 401 });
  if (user.role !== "admin") return new NextResponse("Forbidden", { status: 403 });

  const exportedAt = new Date().toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" });
  const database = await getDatabase();
  // 管理者の権限（RLS）で読む。管理者はすべての行を読める
  const { zip } = await database.asUser(user.authUserId, (db) => buildFullExport(db, exportedAt));

  return new NextResponse(Buffer.from(zip), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="kensetsu-dx-export-${todayJst()}.zip"`,
      "Cache-Control": "no-store",
    },
  });
}
