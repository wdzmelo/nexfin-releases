import { AppShell } from "@/components/layout/app-shell";
import { LastPageTracker } from "@/components/layout/last-page-tracker";
import { cookies } from "next/headers";
import { getAppSession, getSidebarCollapsed } from "@/lib/auth/dal";
import { THEME_COOKIE, parseTheme } from "@/lib/preferences";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const [session, collapsed] = await Promise.all([getAppSession(), getSidebarCollapsed()]);
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);

  return (
    <AppShell
      initialCollapsed={collapsed}
      user={{ name: session.profile.fullName }}
      theme={theme}
    >
      <LastPageTracker />
      {children}
    </AppShell>
  );
}
