"use client";

import { useRef } from "react";

import { FormErrorMessage, FormField, SubmitButton, useActionForm, useActionToast } from "@/components/common/form";
import { Input } from "@/components/ui/input";
import { changePasswordAction } from "@/server/actions/accounts";

export function ChangePasswordForm() {
  const formRef = useRef<HTMLFormElement>(null);
  const { state, onSubmit, pending } = useActionForm(changePasswordAction);
  useActionToast(state, { onSuccess: () => formRef.current?.reset() });
  const errors = state.fieldErrors ?? {};

  return (
    <form ref={formRef} onSubmit={onSubmit} className="space-y-4" noValidate>
      <FormErrorMessage state={state} />
      <FormField label="今のパスワード" htmlFor="currentPassword" required errors={errors.currentPassword}>
        <Input id="currentPassword" name="currentPassword" type="password" autoComplete="current-password" maxLength={128} />
      </FormField>
      <FormField
        label="新しいパスワード"
        htmlFor="newPassword"
        required
        errors={errors.newPassword}
        hint="8文字以上。英字と数字を両方入れてください"
      >
        <Input id="newPassword" name="newPassword" type="password" autoComplete="new-password" maxLength={72} />
      </FormField>
      <FormField label="新しいパスワード（確認）" htmlFor="confirmPassword" required errors={errors.confirmPassword}>
        <Input id="confirmPassword" name="confirmPassword" type="password" autoComplete="new-password" maxLength={72} />
      </FormField>
      <div className="flex justify-end">
        <SubmitButton pending={pending} pendingLabel="変更中…" size="lg">
          パスワードを変更
        </SubmitButton>
      </div>
    </form>
  );
}
