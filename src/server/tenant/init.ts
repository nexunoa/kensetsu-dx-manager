/**
 * お客さま用の環境（空のデータベース）に、会社情報と最初の管理者を登録する。
 * scripts/tenant-init.ts（npm run tenant:init）とテストから使う。
 */
import type { LoginBackend } from "../accounts/core";
import { generateTemporaryPassword, issueLogin } from "../accounts/core";
import type { Database } from "../db/db";
import { sql } from "../db/sql";

export interface TenantInitInput {
  companyName: string;
  admin: { lastName: string; firstName: string; email: string };
  departments: string[];
}

export interface TenantInitResult {
  email: string;
  temporaryPassword: string;
}

export async function initializeTenant(
  database: Database,
  backend: LoginBackend,
  input: TenantInitInput,
  password: string = generateTemporaryPassword(),
): Promise<TenantInitResult> {
  const companyName = input.companyName.trim();
  if (!companyName || companyName.length > 100) throw new Error("会社名は1〜100文字で指定してください");
  const email = input.admin.email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("管理者のメールアドレスが正しくありません");

  const employeeId = await database.asSystem(async (db) => {
    const { count } = await db.one<{ count: number }>(sql`select count(*)::int as count from public.employees`);
    if (count > 0) {
      throw new Error("このデータベースには既に従業員が登録されています。新しいお客さま用の空のデータベースで実行してください。");
    }
    await db.execute(sql`
      insert into public.settings (id, company_name) values (1, ${companyName})
      on conflict (id) do update set company_name = excluded.company_name
    `);
    for (const [index, name] of input.departments.map((d) => d.trim()).filter(Boolean).entries()) {
      await db.execute(sql`
        insert into public.departments (name, sort_order) values (${name}, ${index + 1})
        on conflict (name) do nothing
      `);
    }
    const row = await db.one<{ id: string }>(sql`
      insert into public.employees (last_name, first_name, email, role, employment_status)
      values (${input.admin.lastName.trim()}, ${input.admin.firstName.trim()}, ${email}, 'admin', 'active')
      returning id
    `);
    await db.execute(sql`insert into public.employee_cost_rates (employee_id, hourly_cost) values (${row.id}, 0)`);
    return row.id;
  });

  await issueLogin(database, backend, employeeId, password);
  return { email, temporaryPassword: password };
}
