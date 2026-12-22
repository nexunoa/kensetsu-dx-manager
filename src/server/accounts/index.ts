import "server-only";

import { getDatabase } from "../db";
import { appMode, getSupabaseEnv, isDemoMode, isPublicDemo } from "../env";
import { EMPLOYEES } from "../seed/master-data";
import { createLocalLoginBackend, createSupabaseLoginBackend, type LoginBackend } from "./core";

export { findAuthUserId, generateTemporaryPassword, issueLogin } from "./core";

/** 動作モードに合わせたログイン管理 */
export async function getLoginBackend(): Promise<LoginBackend> {
  if (appMode === "supabase") {
    const env = getSupabaseEnv();
    return createSupabaseLoginBackend({ url: env.url, anonKey: env.anonKey, serviceRoleKey: env.serviceRoleKey });
  }
  return createLocalLoginBackend(await getDatabase());
}

const DEMO_EMAILS = new Set(EMPLOYEES.map((e) => e.email.toLowerCase()));

/**
 * デモ環境で、デモアカウント（ログイン画面に載せている共用アカウント）のパスワードは変えさせない。
 * 閲覧者がパスワードを変えると、ほかの閲覧者がログインできなくなるため。
 */
export function isProtectedDemoAccount(email: string): boolean {
  return (isDemoMode || isPublicDemo) && DEMO_EMAILS.has(email.toLowerCase());
}
