import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Servidor autônomo (usado pelo app de desktop) e PGlite carregado direto do node_modules.
  output: "standalone",
  serverExternalPackages: ["@electric-sql/pglite"],
  // Cache Components fica desligado de propósito: toda tela do NexFin depende da
  // sessão e de dados por usuário, então não há "casca estática" a aproveitar.
  // Ver docs/ARQUITETURA.md (decisões técnicas).
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  poweredByHeader: false,
  // O app não usa <Image>; sem otimizador não precisa do binário nativo "sharp" no pacote.
  images: { unoptimized: true },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
