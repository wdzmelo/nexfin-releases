/**
 * Base mínima que as migrations esperam encontrar (no Supabase vinha pronta):
 * papéis, schema `auth` com a tabela de usuários e `auth.uid()`.
 * Idempotente: roda a cada abertura do banco.
 */
export const BASE_SQL = `
  do $$
  begin
    if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  end $$;
  grant usage on schema public to anon, authenticated;

  create schema if not exists auth;
  grant usage on schema auth to anon, authenticated;

  create table if not exists auth.users (
    id uuid primary key default gen_random_uuid(),
    email text,
    raw_user_meta_data jsonb not null default '{}'::jsonb,
    created_at timestamptz not null default now()
  );

  create or replace function auth.uid() returns uuid language sql stable as $f$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $f$;
  grant execute on function auth.uid() to anon, authenticated;

  create table if not exists public._migrations (
    name text primary key,
    applied_at timestamptz not null default now()
  );
`;
