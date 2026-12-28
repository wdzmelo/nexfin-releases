-- NexFin — segurança: funções de acesso, RLS, cadastro de usuário, auditoria.

-- ─────────────────── Funções de acesso (security definer) ───────────────────
-- security definer + search_path fixo: leem workspace_members sem recursão de RLS.
create or replace function is_workspace_member(ws uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from workspace_members
    where workspace_id = ws and user_id = auth.uid()
  );
$$;

create or replace function workspace_role_of(ws uuid) returns workspace_role
language sql stable security definer set search_path = public as $$
  select role from workspace_members where workspace_id = ws and user_id = auth.uid();
$$;

-- Quem pode alterar dados financeiros: owner, admin, member. `viewer` só lê.
create or replace function can_write_workspace(ws uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(workspace_role_of(ws) in ('owner', 'admin', 'member'), false);
$$;

revoke all on function is_workspace_member(uuid), workspace_role_of(uuid), can_write_workspace(uuid) from public, anon;
grant execute on function is_workspace_member(uuid), workspace_role_of(uuid), can_write_workspace(uuid) to authenticated;

-- ─────────────────── Cadastro: perfil + workspace + categorias padrão ───────────────────
-- Categorias padrão são configuração inicial editável, não dados financeiros.
create or replace function seed_default_categories(ws uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into categories (workspace_id, name, kind, applies_to, color, is_system) values
    (ws, 'Salário',               'income',  'personal', '#18B981', true),
    (ws, 'Receitas de serviços',  'income',  'business', '#18B981', true),
    (ws, 'Vendas',                'income',  'business', '#18B981', true),
    (ws, 'Rendimentos',           'income',  'both',     '#19C6D2', true),
    (ws, 'Outras receitas',       'income',  'both',     '#94A3B8', true),
    (ws, 'Alimentação',           'expense', 'personal', '#F05B6E', true),
    (ws, 'Moradia',               'expense', 'personal', '#1769FF', true),
    (ws, 'Transporte',            'expense', 'both',     '#19C6D2', true),
    (ws, 'Saúde',                 'expense', 'personal', '#18B981', true),
    (ws, 'Educação',              'expense', 'personal', '#8B5CF6', true),
    (ws, 'Lazer',                 'expense', 'personal', '#F59E0B', true),
    (ws, 'Impostos e taxas',      'expense', 'both',     '#94A3B8', true),
    (ws, 'Despesas operacionais', 'expense', 'business', '#1769FF', true),
    (ws, 'Marketing',             'expense', 'business', '#19C6D2', true),
    (ws, 'Folha de pagamento',    'expense', 'business', '#F59E0B', true),
    (ws, 'Outras despesas',       'expense', 'both',     '#94A3B8', true)
  on conflict do nothing;
end $$;

create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  ws uuid;
  display_name text := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), '');
begin
  insert into workspaces (name, created_by)
  values (coalesce(display_name, 'Meu NexFin'), new.id)
  returning id into ws;

  insert into workspace_members (workspace_id, user_id, role) values (ws, new.id, 'owner');
  insert into profiles (id, full_name, active_workspace_id) values (new.id, display_name, ws);
  perform seed_default_categories(ws);
  return new;
end $$;

revoke all on function handle_new_user(), seed_default_categories(uuid) from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function handle_new_user();

-- ─────────────────── Regras de integridade que o CHECK não alcança ───────────────────
-- Cancelar um lançamento que já tem baixas deixaria o caixa inconsistente:
-- primeiro estorne (exclua) as baixas.
create or replace function guard_transaction_cancel() returns trigger
language plpgsql as $$
begin
  if new.canceled_at is not null and old.canceled_at is null
     and exists (select 1 from payments where transaction_id = new.id) then
    raise exception 'Estorne as baixas deste lançamento antes de cancelá-lo'
      using errcode = 'check_violation';
  end if;
  return new;
end $$;

create trigger transactions_guard_cancel
  before update on transactions
  for each row execute function guard_transaction_cancel();

-- Uma baixa não pode abater mais que o saldo em aberto do lançamento.
create or replace function guard_payment_overpay() returns trigger
language plpgsql as $$
declare
  tx_amount numeric(14,2);
  tx_canceled timestamptz;
  already numeric(14,2);
begin
  if new.transaction_id is null then
    return new;
  end if;
  select amount, canceled_at into tx_amount, tx_canceled
    from transactions where id = new.transaction_id for update;
  if tx_canceled is not null then
    raise exception 'Lançamento cancelado não pode receber baixa' using errcode = 'check_violation';
  end if;
  select coalesce(sum(principal_applied), 0) into already
    from payments where transaction_id = new.transaction_id and id is distinct from new.id;
  if already + new.principal_applied > tx_amount then
    raise exception 'Baixa maior que o saldo em aberto do lançamento' using errcode = 'check_violation';
  end if;
  return new;
end $$;

create trigger payments_guard_overpay
  before insert or update on payments
  for each row execute function guard_payment_overpay();

-- ─────────────────────────── Auditoria ───────────────────────────
create or replace function audit_row_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  rec jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
begin
  insert into audit_log (workspace_id, user_id, table_name, record_id, action, old_data, new_data)
  values (
    nullif(rec ->> 'workspace_id', '')::uuid,
    auth.uid(),
    tg_table_name,
    rec ->> 'id',
    tg_op,
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return null;
end $$;

revoke all on function audit_row_change() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array[
    'companies','accounts','credit_cards','invoices','categories','transactions',
    'payments','transfers','budgets','assets','liabilities','investment_movements'
  ] loop
    execute format(
      'create trigger %I after insert or update or delete on %I for each row execute function audit_row_change()',
      t || '_audit', t);
  end loop;
end $$;

-- ─────────────────────────── Privilégios ───────────────────────────
revoke all on all tables in schema public from anon;
revoke all on all tables in schema public from authenticated;

-- ─────────────────────────── RLS ───────────────────────────
alter table profiles           enable row level security;
alter table workspaces         enable row level security;
alter table workspace_members  enable row level security;
alter table audit_log          enable row level security;

-- profiles: cada um vê e edita só o próprio perfil.
grant select, update on profiles to authenticated;
create policy profiles_select on profiles for select to authenticated
  using (id = auth.uid());
create policy profiles_update on profiles for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid() and (active_workspace_id is null or is_workspace_member(active_workspace_id)));

-- workspaces: membros leem; owner/admin editam; owner exclui. Criação só via cadastro.
grant select, update, delete on workspaces to authenticated;
create policy workspaces_select on workspaces for select to authenticated
  using (is_workspace_member(id));
create policy workspaces_update on workspaces for update to authenticated
  using (workspace_role_of(id) in ('owner', 'admin'))
  with check (workspace_role_of(id) in ('owner', 'admin'));
create policy workspaces_delete on workspaces for delete to authenticated
  using (workspace_role_of(id) = 'owner');

-- workspace_members: membros leem a lista; só o owner gerencia.
grant select, insert, update, delete on workspace_members to authenticated;
create policy members_select on workspace_members for select to authenticated
  using (is_workspace_member(workspace_id));
create policy members_insert on workspace_members for insert to authenticated
  with check (workspace_role_of(workspace_id) = 'owner');
create policy members_update on workspace_members for update to authenticated
  using (workspace_role_of(workspace_id) = 'owner')
  with check (workspace_role_of(workspace_id) = 'owner');
create policy members_delete on workspace_members for delete to authenticated
  using (workspace_role_of(workspace_id) = 'owner');

-- audit_log: somente leitura para owner/admin; gravação só pelos triggers.
grant select on audit_log to authenticated;
create policy audit_select on audit_log for select to authenticated
  using (workspace_id is not null and workspace_role_of(workspace_id) in ('owner', 'admin'));

-- Tabelas de negócio: leitura para membros, escrita para owner/admin/member.
do $$
declare t text;
begin
  foreach t in array array[
    'companies','cost_centers','accounts','credit_cards','invoices','categories',
    'installment_plans','recurrence_rules','transactions','payments','transfers',
    'attachments','budgets','assets','asset_valuations','investment_movements',
    'liabilities','liability_balances'
  ] loop
    execute format('alter table %I enable row level security', t);
    execute format('grant select, insert, update, delete on %I to authenticated', t);
    execute format('create policy %I on %I for select to authenticated using (is_workspace_member(workspace_id))', t || '_select', t);
    execute format('create policy %I on %I for insert to authenticated with check (can_write_workspace(workspace_id))', t || '_insert', t);
    execute format('create policy %I on %I for update to authenticated using (can_write_workspace(workspace_id)) with check (can_write_workspace(workspace_id))', t || '_update', t);
    execute format('create policy %I on %I for delete to authenticated using (can_write_workspace(workspace_id))', t || '_delete', t);
  end loop;
end $$;
