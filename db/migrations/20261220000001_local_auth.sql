-- NexFin (versão desktop) — bloqueio local por PIN.
-- App de um único dono, sem e-mail nem serviço externo: o PIN fica como hash scrypt
-- e a recuperação usa uma chave gerada na criação do PIN (também só como hash).

create table local_credentials (
  user_id uuid primary key references auth.users (id) on delete cascade,
  pin_hash text not null,
  recovery_hash text not null,
  -- Aumenta a cada troca de PIN: invalida sessões antigas.
  credential_version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Tabela interna: nunca exposta a papéis de aplicação.
revoke all on local_credentials from anon, authenticated;
alter table local_credentials enable row level security;
