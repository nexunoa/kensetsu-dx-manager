/**
 * ログインアカウント（認証ユーザー）の作成・パスワード変更。
 *   * デモモード: PGlite 内の auth.users（scrypt ハッシュ）
 *   * Supabase モード: Supabase Auth の Admin API（service_role キー）
 *
 * Next.js 以外（scripts/tenant-init.ts）からも使うため server-only は付けない。
 * 呼び出し側で「管理者であること」などの認可を済ませてから使うこと。
 */
import { randomInt } from "node:crypto";

import { createClient } from "@supabase/supabase-js";

import { hashPassword, verifyPassword } from "../auth/password";
import type { Database } from "../db/db";
import { sql } from "../db/sql";

export interface LoginBackend {
  /** 認証ユーザーを作成して ID を返す。同じメールの認証ユーザーが既にあれば、それを使いパスワードを設定し直す */
  createOrReuse(email: string, password: string): Promise<string>;
  setPassword(authUserId: string, password: string): Promise<void>;
  setEmail(authUserId: string, email: string): Promise<void>;
  verifyPassword(email: string, password: string): Promise<boolean>;
}

/** デモモード（PGlite）用 */
export function createLocalLoginBackend(database: Database): LoginBackend {
  return {
    async createOrReuse(email, password) {
      const hash = await hashPassword(password);
      return database.asSystem(async (db) => {
        const row = await db.one<{ id: string }>(sql`
          insert into auth.users (email, encrypted_password) values (lower(${email}), ${hash})
          on conflict (email) do update set encrypted_password = excluded.encrypted_password
          returning id
        `);
        return row.id;
      });
    },
    async setPassword(authUserId, password) {
      const hash = await hashPassword(password);
      await database.asSystem((db) => db.execute(sql`update auth.users set encrypted_password = ${hash} where id = ${authUserId}`));
    },
    async setEmail(authUserId, email) {
      await database.asSystem((db) => db.execute(sql`update auth.users set email = lower(${email}) where id = ${authUserId}`));
    },
    async verifyPassword(email, password) {
      const row = await database.asSystem((db) =>
        db.maybeOne<{ encryptedPassword: string }>(sql`select encrypted_password from auth.users where lower(email) = lower(${email})`),
      );
      return !!row && (await verifyPassword(password, row.encryptedPassword));
    },
  };
}

/** Supabase モード用 */
export function createSupabaseLoginBackend(env: { url: string; anonKey: string; serviceRoleKey: string }): LoginBackend {
  const options = { auth: { persistSession: false, autoRefreshToken: false } } as const;
  const admin = createClient(env.url, env.serviceRoleKey, options).auth.admin;

  async function findByEmail(email: string): Promise<string | null> {
    for (let page = 1; page <= 50; page++) {
      const { data, error } = await admin.listUsers({ page, perPage: 200 });
      if (error) throw error;
      const found = data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
      if (found) return found.id;
      if (data.users.length < 200) return null;
    }
    return null;
  }

  return {
    async createOrReuse(email, password) {
      const existing = await findByEmail(email);
      if (existing) {
        const { error } = await admin.updateUserById(existing, { password, email_confirm: true });
        if (error) throw error;
        return existing;
      }
      const { data, error } = await admin.createUser({ email, password, email_confirm: true });
      if (error || !data.user) throw error ?? new Error("ログインアカウントの作成に失敗しました");
      return data.user.id;
    },
    async setPassword(authUserId, password) {
      const { error } = await admin.updateUserById(authUserId, { password });
      if (error) throw error;
    },
    async setEmail(authUserId, email) {
      const { error } = await admin.updateUserById(authUserId, { email, email_confirm: true });
      if (error) throw error;
    },
    async verifyPassword(email, password) {
      // Cookie を持たない使い捨てクライアントで確認する（ログイン中のセッションには影響しない）
      const client = createClient(env.url, env.anonKey, options);
      const { error } = await client.auth.signInWithPassword({ email, password });
      if (!error) await client.auth.signOut({ scope: "local" });
      return !error;
    },
  };
}

// 読み間違えやすい文字（0/O, 1/l/I）を除いた文字
const LOWER = "abcdefghijkmnpqrstuvwxyz";
const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const DIGITS = "23456789";

/** 仮パスワード（12文字・英大文字/小文字/数字を必ず含む） */
export function generateTemporaryPassword(length = 12): string {
  const all = LOWER + UPPER + DIGITS;
  const pick = (chars: string) => chars[randomInt(chars.length)];
  const chars = [pick(LOWER), pick(UPPER), pick(DIGITS)];
  while (chars.length < length) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

/**
 * 従業員にログインを発行する（認証ユーザーの作成と public.users への紐付け）。
 * 既に発行済みの場合は ALREADY_ISSUED を投げる。
 */
export async function issueLogin(
  database: Database,
  backend: LoginBackend,
  employeeId: string,
  password: string,
): Promise<{ email: string; authUserId: string }> {
  const employee = await database.asSystem((db) =>
    db.maybeOne<{ email: string; hasLogin: boolean; status: string }>(sql`
      select e.email, e.employment_status as status,
             exists (select 1 from public.users u where u.employee_id = e.id) as has_login
      from public.employees e where e.id = ${employeeId}
    `),
  );
  if (!employee) throw Object.assign(new Error("employee not found"), { code: "EMPLOYEE_NOT_FOUND" });
  if (employee.hasLogin) throw Object.assign(new Error("already issued"), { code: "ALREADY_ISSUED" });
  if (employee.status === "retired") throw Object.assign(new Error("retired"), { code: "RETIRED" });

  const authUserId = await backend.createOrReuse(employee.email, password);
  await database.asSystem(async (db) => {
    const linked = await db.maybeOne<{ employeeId: string }>(sql`select employee_id from public.users where id = ${authUserId}`);
    if (linked && linked.employeeId !== employeeId) {
      throw Object.assign(new Error("auth user linked to another employee"), { code: "EMAIL_IN_USE" });
    }
    await db.execute(sql`
      insert into public.users (id, employee_id) values (${authUserId}, ${employeeId})
      on conflict (id) do nothing
    `);
  });
  return { email: employee.email, authUserId };
}

/** 従業員に紐付いた認証ユーザーの ID（未発行なら null） */
export async function findAuthUserId(database: Database, employeeId: string): Promise<string | null> {
  const row = await database.asSystem((db) =>
    db.maybeOne<{ id: string }>(sql`select id from public.users where employee_id = ${employeeId}`),
  );
  return row?.id ?? null;
}
