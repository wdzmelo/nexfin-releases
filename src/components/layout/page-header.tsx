export function PageHeader({ title, description }: { title: string; description?: string }) {
  return (
    <header className="mb-8">
      <h1 className="font-display text-2xl font-semibold tracking-tight text-snow sm:text-3xl">{title}</h1>
      {description ? <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate">{description}</p> : null}
    </header>
  );
}
