"use client";

import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { PinInput } from "@/components/ui/pin-input";
import { unlockApp } from "../actions";
import { unlockSchema, type UnlockInput } from "../schemas";

export function UnlockForm({ next }: { next?: string }) {
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<UnlockInput, unknown, UnlockInput>({
    resolver: zodResolver(unlockSchema),
    defaultValues: { pin: "", next },
  });

  const onSubmit = handleSubmit((values) => {
    setError(undefined);
    startTransition(async () => {
      const result = await unlockApp({ ...values, next });
      if (result && !result.ok) {
        setError(result.error);
        setValue("pin", "");
      }
    });
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      {error ? <Alert tone="error">{error}</Alert> : null}
      <Field id="pin" label="PIN" error={errors.pin?.message}>
        <PinInput id="pin" autoFocus aria-invalid={!!errors.pin} {...register("pin")} />
      </Field>
      <Button type="submit" size="lg" className="w-full" loading={pending}>
        Desbloquear
      </Button>
    </form>
  );
}
