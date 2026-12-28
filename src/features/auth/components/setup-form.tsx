"use client";

import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { PinInput } from "@/components/ui/pin-input";
import { setupApp } from "../actions";
import { setupSchema, type SetupInput } from "../schemas";

export function SetupForm() {
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<SetupInput, unknown, SetupInput>({
    resolver: zodResolver(setupSchema),
    defaultValues: { fullName: "", pin: "", confirmPin: "" },
  });

  const onSubmit = handleSubmit((values) => {
    setError(undefined);
    startTransition(async () => {
      const result = await setupApp(values);
      if (result && !result.ok) setError(result.error);
    });
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      {error ? <Alert tone="error">{error}</Alert> : null}
      <Field id="fullName" label="Seu nome" error={errors.fullName?.message}>
        <Input id="fullName" autoComplete="name" autoFocus aria-invalid={!!errors.fullName} {...register("fullName")} />
      </Field>
      <Field id="pin" label="Crie um PIN" error={errors.pin?.message} hint="De 4 a 8 números. Será pedido sempre que abrir o NexFin.">
        <PinInput id="pin" aria-invalid={!!errors.pin} {...register("pin")} />
      </Field>
      <Field id="confirmPin" label="Confirme o PIN" error={errors.confirmPin?.message}>
        <PinInput id="confirmPin" aria-invalid={!!errors.confirmPin} {...register("confirmPin")} />
      </Field>
      <Button type="submit" size="lg" className="w-full" loading={pending}>
        Criar PIN e começar
      </Button>
    </form>
  );
}
