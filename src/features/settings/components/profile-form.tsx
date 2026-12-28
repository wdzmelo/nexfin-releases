"use client";

import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { updateProfile } from "@/features/auth/actions";
import { profileSchema, type ProfileInput } from "@/features/auth/schemas";

export function ProfileForm({ fullName }: { fullName: string }) {
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; text: string }>();
  const [pending, startTransition] = useTransition();
  const {
    register,
    handleSubmit,
    formState: { errors, isDirty },
  } = useForm<ProfileInput, unknown, ProfileInput>({
    resolver: zodResolver(profileSchema),
    defaultValues: { fullName },
  });

  const onSubmit = handleSubmit((values) => {
    setFeedback(undefined);
    startTransition(async () => {
      const r = await updateProfile(values);
      setFeedback(r.ok ? { tone: "success", text: r.message ?? "Salvo." } : { tone: "error", text: r.error });
    });
  });

  return (
    <form onSubmit={onSubmit} noValidate className="max-w-md space-y-4">
      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}
      <Field id="fullName" label="Nome" error={errors.fullName?.message}>
        <Input id="fullName" autoComplete="name" aria-invalid={!!errors.fullName} {...register("fullName")} />
      </Field>
      <Button type="submit" loading={pending} disabled={!isDirty}>
        Salvar alterações
      </Button>
    </form>
  );
}
