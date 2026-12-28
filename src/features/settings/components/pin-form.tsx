"use client";

import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { PinInput } from "@/components/ui/pin-input";
import { changePin } from "@/features/auth/actions";
import { changePinSchema, type ChangePinInput } from "@/features/auth/schemas";

export function PinForm() {
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; text: string }>();
  const [pending, startTransition] = useTransition();
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<ChangePinInput, unknown, ChangePinInput>({
    resolver: zodResolver(changePinSchema),
    defaultValues: { currentPin: "", pin: "", confirmPin: "" },
  });

  const onSubmit = handleSubmit((values) => {
    setFeedback(undefined);
    startTransition(async () => {
      const r = await changePin(values);
      if (r.ok) reset();
      setFeedback(r.ok ? { tone: "success", text: r.message ?? "PIN alterado." } : { tone: "error", text: r.error });
    });
  });

  return (
    <form onSubmit={onSubmit} noValidate className="max-w-md space-y-4">
      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}
      <Field id="currentPin" label="PIN atual" error={errors.currentPin?.message}>
        <PinInput id="currentPin" aria-invalid={!!errors.currentPin} {...register("currentPin")} />
      </Field>
      <Field id="newPin" label="Novo PIN" error={errors.pin?.message} hint="De 4 a 8 números.">
        <PinInput id="newPin" aria-invalid={!!errors.pin} {...register("pin")} />
      </Field>
      <Field id="confirmNewPin" label="Confirme o novo PIN" error={errors.confirmPin?.message}>
        <PinInput id="confirmNewPin" aria-invalid={!!errors.confirmPin} {...register("confirmPin")} />
      </Field>
      <Button type="submit" loading={pending}>
        Alterar PIN
      </Button>
    </form>
  );
}
