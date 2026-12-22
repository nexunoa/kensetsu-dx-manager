import { z } from "zod";

/**
 * ログインパスワードのルール。
 *   * 8〜72文字（Supabase Auth の上限が 72 バイトのため、半角英数記号のみ）
 *   * 英字と数字を両方含む
 */
export const passwordSchema = z
  .string({ error: "パスワードを入力してください" })
  .min(8, "パスワードは8文字以上にしてください")
  .max(72, "パスワードは72文字以内にしてください")
  .regex(/^[\x21-\x7e]+$/, "パスワードは半角の英字・数字・記号で入力してください")
  .regex(/[A-Za-z]/, "パスワードには英字を含めてください")
  .regex(/[0-9]/, "パスワードには数字を含めてください");

export const changePasswordSchema = z
  .object({
    currentPassword: z.string({ error: "今のパスワードを入力してください" }).min(1, "今のパスワードを入力してください").max(128),
    newPassword: passwordSchema,
    confirmPassword: z.string({ error: "確認のためもう一度入力してください" }),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "確認用のパスワードが一致しません",
  })
  .refine((v) => v.newPassword !== v.currentPassword, {
    path: ["newPassword"],
    message: "今と違うパスワードにしてください",
  });
