import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ProfileForm } from "@/features/settings/components/profile-form";
import { PinForm } from "@/features/settings/components/pin-form";
import { FeedbackCard } from "@/features/settings/components/feedback-card";
import { UpdateCard } from "@/features/settings/components/update-card";
import { Button } from "@/components/ui/button";
import { Download } from "lucide-react";
import { getAppSession } from "@/lib/auth/dal";

export const metadata: Metadata = { title: "Configurações" };

const ROLE_LABELS = { owner: "Proprietário", admin: "Administrador", member: "Membro", viewer: "Somente leitura" } as const;

export default async function SettingsPage() {
  const session = await getAppSession();

  return (
    <>
      <PageHeader title="Configurações" description="Seus dados, segurança e espaço de trabalho." />
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Seus dados</CardTitle>
            <CardDescription>Como você aparece no NexFin.</CardDescription>
          </CardHeader>
          <CardContent>
            <ProfileForm fullName={session.profile.fullName ?? ""} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>PIN de acesso</CardTitle>
            <CardDescription>Trava de tela do NexFin. Para trocar, confirme o PIN atual.</CardDescription>
          </CardHeader>
          <CardContent>
            <PinForm />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Backup dos dados</CardTitle>
            <CardDescription>
              Seus dados ficam apenas neste computador. Baixe uma cópia completa e guarde-a em outro lugar (pendrive ou
              nuvem pessoal).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild variant="secondary">
              <a href="/api/backup" download>
                <Download /> Baixar backup completo
              </a>
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Ajuda e sugestões</CardTitle>
            <CardDescription>Encontrou um problema ou tem uma ideia? Escreva aqui e envie por e-mail, direto do app. O NexFin só envia quando você clica, e nunca manda seus dados financeiros.</CardDescription>
          </CardHeader>
          <CardContent>
            <FeedbackCard />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Atualização do aplicativo</CardTitle>
            <CardDescription>Busca uma versão nova do NexFin, baixa e instala por cima. Seus dados são mantidos.</CardDescription>
          </CardHeader>
          <CardContent>
            <UpdateCard />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Espaço de trabalho</CardTitle>
            <CardDescription>Todos os seus dados financeiros pertencem a este espaço.</CardDescription>
          </CardHeader>
          <CardContent>
            {session.workspace ? (
              <dl className="grid max-w-md grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
                <dt className="text-slate">Nome</dt>
                <dd className="text-snow">{session.workspace.name}</dd>
                <dt className="text-slate">Seu papel</dt>
                <dd className="text-snow">{ROLE_LABELS[session.workspace.role]}</dd>
              </dl>
            ) : (
              <p className="text-sm text-slate">Nenhum espaço de trabalho encontrado para a sua conta.</p>
            )}
          </CardContent>
        </Card>

        <p className="text-sm text-slate">
          Moeda, formato de data, tema, categorias personalizadas e notificações serão liberados junto com os
          respectivos módulos (Fases 2 a 3).
        </p>
      </div>
    </>
  );
}
