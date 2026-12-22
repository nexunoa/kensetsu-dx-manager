"use server";

import { revalidatePath } from "next/cache";

import { isUuid } from "@/lib/search-params";
import { changePasswordSchema } from "@/lib/validation/account";
import { formDataToObject, validationFailed, type ActionResult } from "@/lib/validation/common";

import { findAuthUserId, generateTemporaryPassword, getLoginBackend, isProtectedDemoAccount, issueLogin } from "../accounts";
import { requireUser, withUser } from "../auth/session";
import { getDatabase, sql } from "../db";
import { toActionError } from "./helpers";

export interface TemporaryPasswordResult extends ActionResult {
  email?: string;
  temporaryPassword?: string;
}

const ERROR_MESSAGES: Record<string, string> = {
  EMPLOYEE_NOT_FOUND: "対象の従業員が見つかりません",
  ALREADY_ISSUED: "この従業員のログインは発行済みです。パスワードを忘れた場合は「仮パスワードを再発行」を使ってください。",
  RETIRED: "退職した従業員にはログインを発行できません",
  EMAIL_IN_USE: "このメールアドレスは別の従業員のログインで使われています",
  NO_LOGIN: "この従業員のログインはまだ発行されていません",
  DEMO_ACCOUNT: "デモアカウントのパスワードは変更できません（ほかの方がログインできなくなるため）",
};

function toAccountError(error: unknown): ActionResult {
  const code = (error as { code?: string }).code;
  if (code && ERROR_MESSAGES[code]) return { ok: false, message: ERROR_MESSAGES[code] };
  return toActionError(error);
}

/** 管理者だけが、RLS の範囲で見える従業員について操作できる */
async function getEmployeeForAdmin(employeeId: string) {
  return withUser(
    (db) =>
      db.maybeOne<{ id: string; email: string }>(sql`select id, email from public.employees where id = ${employeeId}`),
    { roles: ["admin"] },
  );
}

/** 従業員にログインを発行し、仮パスワードを返す（画面に一度だけ表示） */
export async function issueLoginAction(employeeId: string): Promise<TemporaryPasswordResult> {
  if (!isUuid(employeeId)) return { ok: false, message: ERROR_MESSAGES.EMPLOYEE_NOT_FOUND };
  try {
    const employee = await getEmployeeForAdmin(employeeId);
    if (!employee) return { ok: false, message: ERROR_MESSAGES.EMPLOYEE_NOT_FOUND };
    const temporaryPassword = generateTemporaryPassword();
    const { email } = await issueLogin(await getDatabase(), await getLoginBackend(), employeeId, temporaryPassword);
    revalidatePath(`/employees/${employeeId}`);
    revalidatePath("/employees");
    return { ok: true, message: "ログインを発行しました", email, temporaryPassword };
  } catch (error) {
    return toAccountError(error);
  }
}

/** 仮パスワードを再発行する（パスワードを忘れた従業員向け） */
export async function resetPasswordAction(employeeId: string): Promise<TemporaryPasswordResult> {
  if (!isUuid(employeeId)) return { ok: false, message: ERROR_MESSAGES.EMPLOYEE_NOT_FOUND };
  try {
    const employee = await getEmployeeForAdmin(employeeId);
    if (!employee) return { ok: false, message: ERROR_MESSAGES.EMPLOYEE_NOT_FOUND };
    if (isProtectedDemoAccount(employee.email)) return { ok: false, message: ERROR_MESSAGES.DEMO_ACCOUNT };
    const authUserId = await findAuthUserId(await getDatabase(), employeeId);
    if (!authUserId) return { ok: false, message: ERROR_MESSAGES.NO_LOGIN };
    const temporaryPassword = generateTemporaryPassword();
    await (await getLoginBackend()).setPassword(authUserId, temporaryPassword);
    return { ok: true, message: "仮パスワードを再発行しました", email: employee.email, temporaryPassword };
  } catch (error) {
    return toAccountError(error);
  }
}

/** ログイン中の本人がパスワードを変更する */
export async function changePasswordAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const parsed = changePasswordSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) return validationFailed(parsed.error);
  const { currentPassword, newPassword } = parsed.data;

  try {
    const user = await requireUser();
    if (isProtectedDemoAccount(user.email)) return { ok: false, message: ERROR_MESSAGES.DEMO_ACCOUNT };
    const backend = await getLoginBackend();
    const loginEmail = await getLoginEmail(user.authUserId);
    if (!loginEmail || !(await backend.verifyPassword(loginEmail, currentPassword))) {
      return { ok: false, fieldErrors: { currentPassword: ["今のパスワードが正しくありません"] } };
    }
    await backend.setPassword(user.authUserId, newPassword);
  } catch (error) {
    return toAccountError(error);
  }
  return { ok: true, message: "パスワードを変更しました" };
}

/** ログインに使うメールアドレス（従業員のメール。変更時は認証側にも反映している） */
async function getLoginEmail(authUserId: string): Promise<string | null> {
  const database = await getDatabase();
  const row = await database.asSystem((db) =>
    db.maybeOne<{ email: string }>(sql`
      select e.email from public.users u join public.employees e on e.id = u.employee_id where u.id = ${authUserId}
    `),
  );
  return row?.email ?? null;
}
