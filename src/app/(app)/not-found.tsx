import Link from "next/link";
import { Compass } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";

export default function NotFound() {
  return (
    <Card>
      <EmptyState icon={Compass} title="Página não encontrada" description="O endereço acessado não existe no NexFin.">
        <Button asChild>
          <Link href="/dashboard">Ir para o Dashboard</Link>
        </Button>
      </EmptyState>
    </Card>
  );
}
