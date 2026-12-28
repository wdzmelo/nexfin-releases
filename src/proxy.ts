import { NextResponse, type NextRequest } from "next/server";
import { getSessionSecret, SESSION_COOKIE, verifySession } from "@/server/auth/token";

/** Rotas acessíveis sem sessão. */
const PUBLIC_PATHS = ["/login", "/cadastro"];
/** Rotas que só fazem sentido para quem NÃO está autenticado. */
const GUEST_ONLY_PATHS = ["/login", "/cadastro"];

const matches = (pathname: string, paths: string[]) =>
  paths.some((p) => pathname === p || pathname.startsWith(`${p}/`));

// No Next.js 16 o antigo "middleware" chama-se "proxy".
// Checagem otimista (assinatura + validade). A autorização definitiva é refeita
// no servidor pelo DAL, que confere o usuário e a versão da senha no banco.
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  let authenticated = false;
  try {
    const session = await verifySession(request.cookies.get(SESSION_COOKIE)?.value, getSessionSecret());
    authenticated = session !== null;
  } catch {
    authenticated = false; // sem segredo configurado: falha "fechada"
  }

  if (!authenticated && !matches(pathname, PUBLIC_PATHS)) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    if (pathname !== "/") url.searchParams.set("next", pathname + request.nextUrl.search);
    return NextResponse.redirect(url);
  }

  if (authenticated && matches(pathname, GUEST_ONLY_PATHS)) {
    const url = request.nextUrl.clone();
    url.pathname = "/dashboard";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff2?)$).*)",
  ],
};
