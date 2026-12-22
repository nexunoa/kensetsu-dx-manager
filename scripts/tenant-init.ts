/**
 * 新しいお客さま用の環境を作る（会社名・部署・最初の管理者ログイン）。デモデータは入れない。
 *
 *   npm run db:migrate
 *   npm run tenant:init -- --company "株式会社〇〇設備" --last 山田 --first 太郎 --email taro@example.co.jp \
 *     [--departments "工事部,営業部,管理部"]
 *
 * 必要な環境変数: NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY / DATABASE_URL
 * 従業員が1人でも登録済みの DB では何もせずに止まります（既存データは消しません）。
 */
import { parseArgs } from "node:util";

import { createSupabaseLoginBackend } from "../src/server/accounts/core";
import { createPostgresDatabase } from "../src/server/db/postgres";
import { initializeTenant } from "../src/server/tenant/init";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} を設定してください`);
  return value;
}

async function main() {
  const { values } = parseArgs({
    options: {
      company: { type: "string" },
      last: { type: "string" },
      first: { type: "string" },
      email: { type: "string" },
      departments: { type: "string", default: "" },
    },
  });
  if (!values.company || !values.last || !values.first || !values.email) {
    throw new Error("--company --last --first --email を指定してください（使い方は scripts/tenant-init.ts の先頭を参照）");
  }

  const database = createPostgresDatabase(requireEnv("DATABASE_URL"));
  try {
    const backend = createSupabaseLoginBackend({
      url: requireEnv("NEXT_PUBLIC_SUPABASE_URL"),
      anonKey: requireEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
      serviceRoleKey: requireEnv("SUPABASE_SERVICE_ROLE_KEY"),
    });
    const result = await initializeTenant(database, backend, {
      companyName: values.company,
      admin: { lastName: values.last, firstName: values.first, email: values.email },
      departments: values.departments.split(/[,、]/),
    });
    console.log(`「${values.company}」の環境を作りました。`);
    console.log(`管理者ログイン: ${result.email}`);
    console.log(`仮パスワード: ${result.temporaryPassword}`);
    console.log("仮パスワードはお客さまに直接伝え、ログイン後に「パスワード変更」で変えてもらってください。");
  } finally {
    await database.close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
