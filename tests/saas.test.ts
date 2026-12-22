/**
 * 商用提供に向けて追加した機能のテスト（実際の PostgreSQL = PGlite で検証）
 *   * お客さま用の環境の作成（会社・最初の管理者）
 *   * ログインの発行・パスワード変更
 *   * デモデータの投入が本番データを消さないこと
 *   * 全データの書き出し
 *   * ご利用期限
 */
import { unzipSync, strFromU8 } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { todayJst } from "@/lib/date";
import { changePasswordSchema, passwordSchema } from "@/lib/validation/account";
import { createLocalLoginBackend, generateTemporaryPassword, issueLogin, type LoginBackend } from "@/server/accounts/core";
import type { Database } from "@/server/db/db";
import { createPgliteDatabase } from "@/server/db/pglite";
import { sql } from "@/server/db/sql";
import { isServiceExpired } from "@/server/env";
import { EXPORT_TABLES, buildFullExport } from "@/server/export/tables";
import { RealDataExistsError, applySeed } from "@/server/seed/apply";
import { generateSeedData } from "@/server/seed/generate";
import { initializeTenant } from "@/server/tenant/init";

let database: Database;
let backend: LoginBackend;
let adminAuthId: string;

beforeAll(async () => {
  database = await createPgliteDatabase();
  backend = createLocalLoginBackend(database);
});

afterAll(async () => {
  await database?.close();
});

describe("お客さま用の環境の作成", () => {
  it("空の DB に会社名・部署・最初の管理者を登録し、仮パスワードでログインできる", async () => {
    const result = await initializeTenant(
      database,
      backend,
      { companyName: "株式会社テスト設備", admin: { lastName: "試験", firstName: "太郎", email: "Owner@Test.example" }, departments: ["工事部", "", "管理部"] },
      "Temp1234abcd",
    );
    expect(result.email).toBe("owner@test.example");
    expect(await backend.verifyPassword("owner@test.example", "Temp1234abcd")).toBe(true);

    const state = await database.asSystem(async (db) => ({
      settings: await db.one<{ companyName: string }>(sql`select company_name from public.settings`),
      departments: await db.many<{ name: string }>(sql`select name from public.departments order by sort_order`),
      admin: await db.one<{ role: string; authId: string }>(sql`
        select e.role, u.id as auth_id from public.employees e join public.users u on u.employee_id = e.id
      `),
    }));
    expect(state.settings.companyName).toBe("株式会社テスト設備");
    expect(state.departments.map((d) => d.name)).toEqual(["工事部", "管理部"]);
    expect(state.admin.role).toBe("admin");
    adminAuthId = state.admin.authId;

    // 管理者として RLS 越しに自分の会社のデータが見える
    const visible = await database.asUser(adminAuthId, (db) => db.one<{ count: number }>(sql`select count(*)::int as count from public.employees`));
    expect(visible.count).toBe(1);
  });

  it("従業員がいる DB では何もしない（既存データを守る）", async () => {
    await expect(
      initializeTenant(database, backend, { companyName: "別会社", admin: { lastName: "a", firstName: "b", email: "x@test.example" }, departments: [] }),
    ).rejects.toThrow("既に従業員が登録されています");
  });
});

describe("ログインの発行とパスワード", () => {
  let staffId: string;

  beforeAll(async () => {
    const row = await database.asUser(adminAuthId, (db) =>
      db.one<{ id: string }>(sql`
        insert into public.employees (last_name, first_name, email, role) values ('現場', '一郎', 'ichiro@test.example', 'staff') returning id
      `),
    );
    staffId = row.id;
  });

  it("従業員にログインを発行でき、二重には発行できない", async () => {
    const { authUserId } = await issueLogin(database, backend, staffId, "Abcd2345efgh");
    expect(await backend.verifyPassword("ichiro@test.example", "Abcd2345efgh")).toBe(true);
    const role = await database.asUser(authUserId, (db) => db.one<{ role: string }>(sql`select private.current_app_role()::text as role`));
    expect(role.role).toBe("staff");
    await expect(issueLogin(database, backend, staffId, "Other1234xyz")).rejects.toMatchObject({ code: "ALREADY_ISSUED" });
  });

  it("パスワードとログイン用メールアドレスを変更できる", async () => {
    const { id } = await database.asSystem((db) => db.one<{ id: string }>(sql`select id from public.users where employee_id = ${staffId}`));
    await backend.setPassword(id, "Newpass9876");
    expect(await backend.verifyPassword("ichiro@test.example", "Abcd2345efgh")).toBe(false);
    expect(await backend.verifyPassword("ichiro@test.example", "Newpass9876")).toBe(true);
    await backend.setEmail(id, "Ichiro2@test.example");
    expect(await backend.verifyPassword("ichiro2@test.example", "Newpass9876")).toBe(true);
  });

  it("退職者にはログインを発行しない", async () => {
    const row = await database.asUser(adminAuthId, (db) =>
      db.one<{ id: string }>(sql`
        insert into public.employees (last_name, first_name, email, role, employment_status)
        values ('退職', '花子', 'hanako@test.example', 'staff', 'retired') returning id
      `),
    );
    await expect(issueLogin(database, backend, row.id, "Abcd2345efgh")).rejects.toMatchObject({ code: "RETIRED" });
  });

  it("仮パスワードは12文字で、英大文字・小文字・数字を含み、パスワードのルールを満たす", () => {
    for (let i = 0; i < 50; i++) {
      const p = generateTemporaryPassword();
      expect(p).toHaveLength(12);
      expect(p).toMatch(/[a-z]/);
      expect(p).toMatch(/[A-Z]/);
      expect(p).toMatch(/[0-9]/);
      expect(passwordSchema.safeParse(p).success).toBe(true);
    }
  });

  it("パスワードのルール（8文字以上・英字と数字・確認一致・今と違う）", () => {
    expect(passwordSchema.safeParse("abc12345").success).toBe(true);
    expect(passwordSchema.safeParse("abcdefgh").success).toBe(false);
    expect(passwordSchema.safeParse("12345678").success).toBe(false);
    expect(passwordSchema.safeParse("ab1").success).toBe(false);
    expect(passwordSchema.safeParse("ぱすわーど1234a").success).toBe(false);
    expect(changePasswordSchema.safeParse({ currentPassword: "old12345", newPassword: "new12345", confirmPassword: "new12346" }).success).toBe(false);
    expect(changePasswordSchema.safeParse({ currentPassword: "new12345", newPassword: "new12345", confirmPassword: "new12345" }).success).toBe(false);
    expect(changePasswordSchema.safeParse({ currentPassword: "old12345", newPassword: "new12345", confirmPassword: "new12345" }).success).toBe(true);
  });
});

describe("デモデータの投入の安全装置", () => {
  it("お客さまの従業員が入っている DB にはデモデータを入れない（データは消えない）", async () => {
    const data = generateSeedData({ today: todayJst() });
    await expect(database.asSystem((db) => applySeed(db, data, { localAuthUsers: null }))).rejects.toBeInstanceOf(RealDataExistsError);
    const { count } = await database.asSystem((db) => db.one<{ count: number }>(sql`select count(*)::int as count from public.employees`));
    expect(count).toBe(3);
  });

  it("公開デモで閲覧者が従業員を追加していても、デモの初期化は止まらない", async () => {
    const demo = await createPgliteDatabase();
    try {
      const data = generateSeedData({ today: todayJst() });
      const seed = () => demo.asSystem((db) => applySeed(db, data, { localAuthUsers: data.authUsers.map((u) => ({ id: u.id, email: u.email, passwordHash: "x" })) }));
      await seed();
      await demo.asSystem((db) => db.execute(sql`insert into public.employees (last_name, first_name, email) values ('閲覧', '者', 'visitor@example.com')`));
      await seed();
      const { count } = await demo.asSystem((db) => db.one<{ count: number }>(sql`select count(*)::int as count from public.employees where email = 'visitor@example.com'`));
      expect(count).toBe(0);
    } finally {
      await demo.close();
    }
  });
});

describe("全データの書き出し", () => {
  it("管理者の権限で、すべての表を CSV にして ZIP にまとめる", async () => {
    await database.asUser(adminAuthId, async (db) => {
      await db.execute(sql`insert into public.customers (name) values ('=HYPERLINK("x")')`);
    });
    const { zip, files } = await database.asUser(adminAuthId, (db) => buildFullExport(db, "2026/12/22 10:00:00"));
    const unzipped = unzipSync(zip);
    for (const t of EXPORT_TABLES) expect(Object.keys(unzipped)).toContain(t.file);
    expect(Object.keys(unzipped)).toContain("README.txt");

    const employees = strFromU8(unzipped["03_employees.csv"]);
    expect(Array.from(unzipped["03_employees.csv"].slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]); // UTF-8 BOM
    expect(employees.split("\r\n")[0]).toContain("email");
    expect(employees).toContain("owner@test.example");
    expect(employees.split("\r\n")).toHaveLength(4); // 見出し＋3人

    // 中身が空の表も見出しは出る
    expect(files["13_materials.csv"].split("\r\n")[0]).toContain("unit_price");
    // CSV インジェクション対策
    expect(files["05_customers.csv"]).toContain(`"'=HYPERLINK(""x"")"`);
  });

  it("管理者以外は自分の見える範囲しか書き出せない（RLS がそのまま効く）", async () => {
    const { id } = await database.asSystem((db) =>
      db.one<{ id: string }>(sql`select u.id from public.users u join public.employees e on e.id = u.employee_id where e.role = 'staff'`),
    );
    const { files } = await database.asUser(id, (db) => buildFullExport(db, "x"));
    expect(files["04_employee_cost_rates.csv"].split("\r\n")).toHaveLength(1); // 見出しのみ
  });
});

describe("ご利用期限", () => {
  it("最終日までは使え、翌日から期限切れになる", () => {
    expect(isServiceExpired("2027-01-31", null)).toBe(false);
    expect(isServiceExpired("2027-01-31", "2027-01-31")).toBe(false);
    expect(isServiceExpired("2027-02-01", "2027-01-31")).toBe(true);
  });
});
