import Image from "next/image";
import { cn } from "@/lib/utils";

/**
 * Marca NexFin. Usa os SVGs oficiais de `public/brand/nexfin` (nada é redesenhado em código).
 * `auto` renderiza as duas versões e deixa o CSS escolher pelo tema ativo (`html[data-theme]`),
 * então não há "flash" nem dependência de JavaScript para trocar o logotipo.
 */
export type NexFinLogoVariant = "auto" | "dark" | "light" | "mono-dark" | "mono-white" | "icon";

const FILES = {
  dark: { src: "/brand/nexfin/NexFin-dark.svg", ratio: 410 / 100 },
  light: { src: "/brand/nexfin/NexFin-light.svg", ratio: 410 / 100 },
  "mono-dark": { src: "/brand/nexfin/NexFin-mono-dark.svg", ratio: 410 / 100 },
  "mono-white": { src: "/brand/nexfin/NexFin-mono-white.svg", ratio: 410 / 100 },
  icon: { src: "/brand/nexfin/NexFin-icone.svg", ratio: 116 / 94 },
} as const;

type FileVariant = keyof typeof FILES;

function Img({ variant, width, alt, className, priority }: { variant: FileVariant; width: number; alt: string; className?: string; priority?: boolean }) {
  const { src, ratio } = FILES[variant];
  return (
    <Image
      src={src}
      alt={alt}
      width={width}
      height={Math.round(width / ratio)}
      unoptimized
      priority={priority}
      draggable={false}
      className={cn("nexfin-logo", className)}
    />
  );
}

export function NexFinLogo({
  variant = "auto",
  width = 160,
  className,
  decorative = false,
  priority,
}: {
  variant?: NexFinLogoVariant;
  width?: number;
  className?: string;
  /** Use quando o logotipo é só enfeite (o nome da marca já está no texto ao lado). */
  decorative?: boolean;
  priority?: boolean;
}) {
  const alt = decorative ? "" : "NexFin";
  const style = { width, height: "auto" } as const;
  if (variant === "auto") {
    return (
      <span className={cn("inline-flex", className)} style={{ width }}>
        <Img variant="dark" width={width} alt={alt} className="logo-on-dark" priority={priority} />
        <Img variant="light" width={width} alt={alt} className="logo-on-light" priority={priority} />
      </span>
    );
  }
  return (
    <span className={cn("inline-flex", className)} style={style}>
      <Img variant={variant} width={width} alt={alt} priority={priority} />
    </span>
  );
}

/** Compatibilidade: símbolo isolado. */
export function LogoMark({ className, width = 32 }: { className?: string; width?: number }) {
  return <NexFinLogo variant="icon" width={width} className={className} />;
}

/** Compatibilidade: logotipo horizontal conforme o tema. */
export function Logo({ className, width = 160 }: { className?: string; width?: number }) {
  return <NexFinLogo variant="auto" width={width} className={className} />;
}
