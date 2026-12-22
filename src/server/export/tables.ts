/**
 * 全データの書き出し（解約時・バックアップ用）。
 * すべての業務テーブルを、そのまま1テーブル1ファイルの CSV にする。
 * Next.js 以外（scripts/export-all.ts）からも使うため server-only は付けない。
 */
import { strToU8, zipSync } from "fflate";

import { toCsv } from "@/lib/csv";

import type { Db } from "../db/db";
import { sql } from "../db/sql";

/** 書き出すテーブルとファイル名（並び順は読みやすさ優先） */
export const EXPORT_TABLES: ReadonlyArray<{ table: string; file: string; label: string }> = [
  { table: "public.settings", file: "01_settings.csv", label: "会社設定" },
  { table: "public.departments", file: "02_departments.csv", label: "部署" },
  { table: "public.employees", file: "03_employees.csv", label: "従業員" },
  { table: "public.employee_cost_rates", file: "04_employee_cost_rates.csv", label: "従業員の時間原価" },
  { table: "public.customers", file: "05_customers.csv", label: "顧客" },
  { table: "public.projects", file: "06_projects.csv", label: "案件" },
  { table: "public.project_members", file: "07_project_members.csv", label: "案件メンバー" },
  { table: "public.daily_reports", file: "08_daily_reports.csv", label: "現場日報" },
  { table: "public.daily_report_workers", file: "09_daily_report_workers.csv", label: "日報の作業者" },
  { table: "public.daily_report_materials", file: "10_daily_report_materials.csv", label: "日報の使用材料" },
  { table: "public.project_photos", file: "11_project_photos.csv", label: "現場写真（一覧）" },
  { table: "public.attendance", file: "12_attendance.csv", label: "勤怠" },
  { table: "public.materials", file: "13_materials.csv", label: "材料費" },
  { table: "public.outsourcing_costs", file: "14_outsourcing_costs.csv", label: "外注費" },
  { table: "public.expenses", file: "15_expenses.csv", label: "その他経費" },
  { table: "public.v_project_costs", file: "16_project_costs_summary.csv", label: "案件別の原価・利益（集計）" },
];

async function tableToCsv(db: Db, table: string): Promise<string> {
  const columns = await db.many<{ columnName: string }>(sql`
    select column_name from information_schema.columns
    where table_schema = ${table.split(".")[0]} and table_name = ${table.split(".")[1]}
    order by ordinal_position
  `);
  const names = columns.map((c) => c.columnName);
  // テーブル名は上の定数のみ（ユーザー入力は含まない）
  const rows = await db.many<Record<string, unknown>>(sql`select * from ${sql.raw(table)}`);
  const camel = names.map((n) => n.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase()));
  return toCsv([names, ...rows.map((r) => camel.map((k) => r[k]))]);
}

function readme(companyName: string, exportedAt: string): string {
  return [
    `${companyName} 建設DX Manager の全データ`,
    `書き出し日時: ${exportedAt}`,
    "",
    "1つのテーブルを1つの CSV（UTF-8・BOM 付き、Excel でそのまま開けます）にしています。",
    "各表の id 列と、ほかの表の 〜_id 列で、データ同士がつながっています。",
    "",
    ...EXPORT_TABLES.map((t) => `${t.file}\t${t.label}`),
    "",
    "現場写真の画像ファイルそのものは含まれていません（11_project_photos.csv は写真の一覧です）。",
  ].join("\r\n");
}

/** すべての CSV を ZIP にまとめる。db はすべての行を読める権限（管理者または system）で渡すこと */
export async function buildFullExport(db: Db, exportedAt: string): Promise<{ zip: Uint8Array; files: Record<string, string> }> {
  const settings = await db.maybeOne<{ companyName: string }>(sql`select company_name from public.settings where id = 1`);
  const files: Record<string, string> = {};
  for (const t of EXPORT_TABLES) files[t.file] = await tableToCsv(db, t.table);
  files["README.txt"] = "\uFEFF" + readme(settings?.companyName ?? "", exportedAt);
  const zip = zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)])), { level: 6 });
  return { zip, files };
}
