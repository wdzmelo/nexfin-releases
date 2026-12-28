export function PageHeader({ title, description }: { title: string; description?: string }) {
  return (
    <header className="mb-6">
      <h1 className="font-display text-xl font-bold tracking-wide text-snow sm:text-2xl">{title}</h1>
      {description ? <p className="mt-1.5 text-sm text-slate">{description}</p> : null}
    </header>
  );
}
