"use client";

import * as React from "react";
import { PasswordInput } from "./password-input";

/** Campo de PIN: só números, até 8 dígitos, com opção de mostrar/ocultar. */
export const PinInput = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ onInput, ...props }, ref) => (
    <PasswordInput
      ref={ref}
      inputMode="numeric"
      autoComplete="off"
      maxLength={8}
      onInput={(e) => {
        e.currentTarget.value = e.currentTarget.value.replace(/\D/g, "");
        onInput?.(e);
      }}
      {...props}
    />
  ),
);
PinInput.displayName = "PinInput";
