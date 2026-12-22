/**
 * お客さまの全データ（CSV ＋ 現場写真の画像ファイル）をフォルダに書き出す。
 * 解約時のお渡しや、手元での控えに使う。データベースは読むだけで、何も変更しない。
 *
 *   npm run export:all -- --out ./export-〇〇設備
 *
 * 必要な環境変数: DATABASE_URL / NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";

import { createClient } from "@supabase/supabase-js";

import { createPostgresDatabase } from "../src/server/db/postgres";
import { sql } from "../src/server/db/sql";
import { buildFullExport } from "../src/server/export/tables";

const PHOTO_BUCKET = "project-photos";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} を設定してください`);
  return value;
}

async function main() {
  const { values } = parseArgs({ options: { out: { type: "string" } } });
  if (!values.out) throw new Error("--out に書き出し先のフォルダを指定してください");
  const outDir = path.resolve(values.out);
  await mkdir(path.join(outDir, "photos"), { recursive: true });

  const database = createPostgresDatabase(requireEnv("DATABASE_URL"));
  try {
    const exportedAt = new Date().toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" });
    const { files, photos } = await database.asSystem(async (db) => ({
      ...(await buildFullExport(db, exportedAt)),
      photos: await db.many<{ storagePath: string }>(sql`select storage_path from public.project_photos order by created_at`),
    }));
    for (const [name, text] of Object.entries(files)) await writeFile(path.join(outDir, name), text);
    console.log(`CSV を ${Object.keys(files).length} ファイル書き出しました`);

    const storage = createClient(requireEnv("NEXT_PUBLIC_SUPABASE_URL"), requireEnv("SUPABASE_SERVICE_ROLE_KEY"), {
      auth: { persistSession: false, autoRefreshToken: false },
    }).storage.from(PHOTO_BUCKET);
    let saved = 0;
    for (const { storagePath } of photos) {
      if (storagePath.startsWith("seed/")) continue; // デモ用のサンプル画像
      const { data, error } = await storage.download(storagePath);
      if (error || !data) {
        console.warn(`写真を取得できませんでした: ${storagePath}`);
        continue;
      }
      const target = path.join(outDir, "photos", ...storagePath.split("/"));
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, new Uint8Array(await data.arrayBuffer()));
      saved++;
    }
    console.log(`写真を ${saved} 枚書き出しました（photos/案件ID/写真ID.拡張子。11_project_photos.csv の storage_path と対応）`);
    console.log(`書き出し先: ${outDir}`);
  } finally {
    await database.close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
