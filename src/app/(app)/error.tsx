"use client";

import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";

export default function AppError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <Card>
      <EmptyState
        icon={TriangleAlert}
        title="Algo deu errado"
        description="Não foi possível carregar esta tela. Seus dados não foram alterados. Tente novamente."
      >
        <Button variant="secondary" onClick={reset}>
          Tentar novamente
        </Button>
      </EmptyState>
    </Card>
  );
}
