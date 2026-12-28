-- NexFin — schema inicial
-- Princípios:
--   * Toda tabela de negócio tem workspace_id (isolamento + futuros times).
--   * Dinheiro sempre numeric(14,2). Nunca float.
--   * Referências entre tabelas de negócio são FKs COMPOSTAS (workspace_id, id):
--     impedem que uma linha de um workspace aponte para dados de outro.
--   * Saldos e situação (pago/parcial/atrasado) são DERIVADOS por views a partir
--     dos lançamentos e baixas, nunca contadores mutáveis (permite conciliação).


-- ───────────────────────────── Tipos ─────────────────────────────
create type workspace_role as enum ('owner', 'admin', 'member', 'viewer');
create type finance_context as enum ('personal', 'business');
create type account_type as enum ('checking', 'savings', 'cash', 'investment', 'digital_wallet', 'other');
create type category_kind as enum ('income', 'expense');
create type transaction_kind as enum ('income', 'expense');
create type invoice_status as enum ('open', 'closed', 'paid');
create type recurrence_frequency as enum ('weekly', 'monthly', 'yearly');
create type asset_class as enum ('fixed_income', 'variable_income', 'fund', 'crypto', 'real_estate', 'vehicle', 'other');
create type investment_movement_kind as enum ('contribution', 'withdrawal', 'yield');

-- ───────────────────────── Utilitários ─────────────────────────
create or replace function set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ───────────────────────── Identidade ──────────────────────────
create table profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  locale text not null default 'pt-BR',
  currency char(3) not null default 'BRL',
  date_format text not null default 'DD/MM/YYYY',
  theme text not null default 'dark' check (theme in ('dark', 'light', 'system')),
  notify_due_days smallint not null default 3 check (notify_due_days between 0 and 30),
  notify_budget_alerts boolean not null default true,
  notify_overdue boolean not null default true,
  active_workspace_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 80),
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table workspace_members (
  workspace_id uuid not null references workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role workspace_role not null default 'member',
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index workspace_members_user_idx on workspace_members (user_id);

alter table profiles
  add constraint profiles_active_workspace_fk
  foreign key (active_workspace_id) references workspaces (id) on delete set null;

-- ─────────────────────── Estrutura financeira ───────────────────────
create table companies (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  legal_name text,
  tax_id text check (tax_id is null or tax_id ~ '^[0-9./-]{11,18}$'),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id)
);

create table cost_centers (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  company_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 80),
  code text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, company_id) references companies (workspace_id, id) on delete cascade
);

create table accounts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  context finance_context not null default 'personal',
  company_id uuid,
  name text not null check (length(btrim(name)) between 1 and 80), -- instituição
  type account_type not null default 'checking',
  agency text,
  account_number text,
  opening_balance numeric(14,2) not null default 0,
  opened_on date,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, company_id) references companies (workspace_id, id),
  check ((context = 'personal' and company_id is null) or (context = 'business' and company_id is not null))
);

create table credit_cards (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  context finance_context not null default 'personal',
  company_id uuid,
  name text not null check (length(btrim(name)) between 1 and 80),
  brand text,
  credit_limit numeric(14,2) not null check (credit_limit >= 0),
  closing_day smallint not null check (closing_day between 1 and 31),
  due_day smallint not null check (due_day between 1 and 31),
  default_payment_account_id uuid,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, company_id) references companies (workspace_id, id),
  foreign key (workspace_id, default_payment_account_id) references accounts (workspace_id, id),
  check ((context = 'personal' and company_id is null) or (context = 'business' and company_id is not null))
);

create table invoices (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  card_id uuid not null,
  reference_month date not null check (reference_month = date_trunc('month', reference_month)::date),
  closing_date date not null,
  due_date date not null,
  status invoice_status not null default 'open',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  unique (card_id, reference_month),
  foreign key (workspace_id, card_id) references credit_cards (workspace_id, id) on delete cascade
);

create table categories (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  parent_id uuid,
  name text not null check (length(btrim(name)) between 1 and 60),
  kind category_kind not null,
  applies_to text not null default 'both' check (applies_to in ('personal', 'business', 'both')),
  color text check (color is null or color ~ '^#[0-9a-fA-F]{6}$'),
  is_system boolean not null default false,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, parent_id) references categories (workspace_id, id)
);
create unique index categories_unique_name
  on categories (workspace_id, kind, lower(name), coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- ───────────────────── Parcelamento e recorrência ─────────────────────
create table installment_plans (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  description text not null,
  total_amount numeric(14,2) not null check (total_amount > 0),
  installments smallint not null check (installments between 2 and 480),
  created_at timestamptz not null default now(),
  unique (workspace_id, id)
);

create table recurrence_rules (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  frequency recurrence_frequency not null,
  every smallint not null default 1 check (every between 1 and 60),
  anchor_date date not null,
  end_date date,
  max_occurrences smallint check (max_occurrences is null or max_occurrences > 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  check (end_date is null or end_date >= anchor_date)
);

-- ───────────────────────── Lançamentos ─────────────────────────
-- Um lançamento é o compromisso/fato econômico (competência).
-- O dinheiro que de fato se move é registrado em `payments` (caixa).
create table transactions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  context finance_context not null default 'personal',
  company_id uuid,
  cost_center_id uuid,
  kind transaction_kind not null,
  description text not null check (length(btrim(description)) between 1 and 200),
  amount numeric(14,2) not null check (amount > 0),
  category_id uuid,
  account_id uuid,        -- conta prevista para a liquidação (opcional até a baixa)
  card_id uuid,           -- compra no cartão (então account_id fica nulo)
  invoice_id uuid,
  competence_date date not null,
  due_date date not null,
  installment_plan_id uuid,
  installment_number smallint check (installment_number is null or installment_number >= 1),
  recurrence_rule_id uuid,
  reversal_of uuid,       -- estorno aponta para o lançamento original
  idempotency_key text,
  notes text,
  canceled_at timestamptz,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, company_id) references companies (workspace_id, id),
  foreign key (workspace_id, cost_center_id) references cost_centers (workspace_id, id),
  foreign key (workspace_id, category_id) references categories (workspace_id, id),
  foreign key (workspace_id, account_id) references accounts (workspace_id, id),
  foreign key (workspace_id, card_id) references credit_cards (workspace_id, id),
  foreign key (workspace_id, invoice_id) references invoices (workspace_id, id),
  foreign key (workspace_id, installment_plan_id) references installment_plans (workspace_id, id),
  foreign key (workspace_id, recurrence_rule_id) references recurrence_rules (workspace_id, id),
  foreign key (workspace_id, reversal_of) references transactions (workspace_id, id),
  check ((context = 'personal' and company_id is null) or (context = 'business' and company_id is not null)),
  check (cost_center_id is null or context = 'business'),
  check (not (account_id is not null and card_id is not null)),
  check (invoice_id is null or card_id is not null),
  check ((installment_plan_id is null) = (installment_number is null))
);
create index transactions_ws_competence_idx on transactions (workspace_id, competence_date);
create index transactions_ws_due_idx on transactions (workspace_id, due_date);
create index transactions_account_idx on transactions (account_id);
create index transactions_category_idx on transactions (category_id);
create unique index transactions_idempotency_uq
  on transactions (workspace_id, idempotency_key) where idempotency_key is not null;
create unique index transactions_recurrence_uq
  on transactions (recurrence_rule_id, competence_date) where recurrence_rule_id is not null;
create unique index transactions_installment_uq
  on transactions (installment_plan_id, installment_number) where installment_plan_id is not null;

-- ─────────────────────── Caixa: baixas e transferências ───────────────────────
-- Baixa (pagamento/recebimento) de um lançamento OU pagamento de uma fatura.
--   amount = principal_applied + interest + penalty - discount
-- `principal_applied` abate o valor original; juros/multa/desconto ficam registrados
-- à parte, então o saldo em aberto = amount do lançamento - Σ principal_applied.
create table payments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  transaction_id uuid,
  invoice_id uuid,
  account_id uuid not null,
  paid_on date not null,
  principal_applied numeric(14,2) not null check (principal_applied > 0),
  interest numeric(14,2) not null default 0 check (interest >= 0),
  penalty numeric(14,2) not null default 0 check (penalty >= 0),
  discount numeric(14,2) not null default 0 check (discount >= 0),
  amount numeric(14,2) generated always as (principal_applied + interest + penalty - discount) stored,
  notes text,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, transaction_id) references transactions (workspace_id, id) on delete cascade,
  foreign key (workspace_id, invoice_id) references invoices (workspace_id, id),
  foreign key (workspace_id, account_id) references accounts (workspace_id, id),
  check ((transaction_id is not null) <> (invoice_id is not null)),
  check (principal_applied + interest + penalty - discount >= 0)
);
create index payments_account_idx on payments (account_id, paid_on);
create index payments_transaction_idx on payments (transaction_id);

-- Transferência entre contas próprias: NÃO é receita nem despesa.
create table transfers (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  from_account_id uuid not null,
  to_account_id uuid not null,
  amount numeric(14,2) not null check (amount > 0),
  transferred_on date not null,
  description text,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, from_account_id) references accounts (workspace_id, id),
  foreign key (workspace_id, to_account_id) references accounts (workspace_id, id),
  check (from_account_id <> to_account_id)
);
create index transfers_from_idx on transfers (from_account_id);
create index transfers_to_idx on transfers (to_account_id);

create table attachments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  transaction_id uuid not null,
  storage_path text not null,
  file_name text not null,
  mime_type text,
  size_bytes bigint check (size_bytes is null or size_bytes >= 0),
  uploaded_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, transaction_id) references transactions (workspace_id, id) on delete cascade
);

-- ───────────────────────── Planejamento ─────────────────────────
create table budgets (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  context finance_context not null default 'personal',
  company_id uuid,
  category_id uuid not null,
  month date not null check (month = date_trunc('month', month)::date),
  amount numeric(14,2) not null check (amount >= 0),
  alert_threshold_pct smallint not null default 80 check (alert_threshold_pct between 1 and 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, company_id) references companies (workspace_id, id),
  foreign key (workspace_id, category_id) references categories (workspace_id, id) on delete cascade,
  check ((context = 'personal' and company_id is null) or (context = 'business' and company_id is not null))
);
create unique index budgets_unique
  on budgets (workspace_id, context, coalesce(company_id, '00000000-0000-0000-0000-000000000000'::uuid), category_id, month);

-- ───────────────────── Investimentos e patrimônio ─────────────────────
-- Rentabilidade NUNCA é presumida: só existem valores informados pelo usuário
-- (avaliações e movimentos do tipo 'yield').
create table assets (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  context finance_context not null default 'personal',
  company_id uuid,
  class asset_class not null,
  name text not null check (length(btrim(name)) between 1 and 100),
  acquired_on date,
  notes text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, company_id) references companies (workspace_id, id),
  check ((context = 'personal' and company_id is null) or (context = 'business' and company_id is not null))
);

create table asset_valuations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  asset_id uuid not null,
  valued_on date not null,
  value numeric(14,2) not null check (value >= 0),
  created_at timestamptz not null default now(),
  unique (asset_id, valued_on),
  foreign key (workspace_id, asset_id) references assets (workspace_id, id) on delete cascade
);

create table investment_movements (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  asset_id uuid not null,
  kind investment_movement_kind not null,
  amount numeric(14,2) not null check (amount > 0),
  occurred_on date not null,
  account_id uuid,
  notes text,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, asset_id) references assets (workspace_id, id) on delete cascade,
  foreign key (workspace_id, account_id) references accounts (workspace_id, id)
);

create table liabilities (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  context finance_context not null default 'personal',
  company_id uuid,
  name text not null check (length(btrim(name)) between 1 and 100),
  original_amount numeric(14,2) not null check (original_amount >= 0),
  contracted_on date,
  notes text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, company_id) references companies (workspace_id, id),
  check ((context = 'personal' and company_id is null) or (context = 'business' and company_id is not null))
);

create table liability_balances (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  liability_id uuid not null,
  balance_on date not null,
  balance numeric(14,2) not null check (balance >= 0),
  created_at timestamptz not null default now(),
  unique (liability_id, balance_on),
  foreign key (workspace_id, liability_id) references liabilities (workspace_id, id) on delete cascade
);

-- ───────────────────────── Auditoria ─────────────────────────
create table audit_log (
  id bigint generated always as identity primary key,
  workspace_id uuid,
  user_id uuid,
  table_name text not null,
  record_id text,
  action text not null check (action in ('INSERT', 'UPDATE', 'DELETE')),
  old_data jsonb,
  new_data jsonb,
  created_at timestamptz not null default now()
);
create index audit_log_ws_idx on audit_log (workspace_id, created_at desc);

-- updated_at automático
do $$
declare t text;
begin
  foreach t in array array[
    'profiles','workspaces','companies','cost_centers','accounts','credit_cards','invoices',
    'categories','recurrence_rules','transactions','budgets','assets','liabilities'
  ] loop
    execute format('create trigger %I before update on %I for each row execute function set_updated_at()', t || '_updated_at', t);
  end loop;
end $$;
