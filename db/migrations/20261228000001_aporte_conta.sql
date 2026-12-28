-- NexFin 0.9.0 — aporte/resgate como transferência entre conta e investimento.
-- • investment_movements.account_id (já existia, sem uso) passa a valer: aporte tira da conta, resgate devolve.
--   Movimentos antigos têm account_id nulo e continuam sem mexer em nenhuma conta.
-- • investment_plans: aporte mensal automático (os movimentos são gerados quando o app abre).

create table investment_plans (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  asset_id uuid not null,
  account_id uuid not null,
  amount numeric(14,2) not null check (amount > 0),
  start_on date not null,
  months smallint check (months is null or months between 1 and 600),
  active boolean not null default true,
  skipped_dates date[] not null default '{}',
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, asset_id) references assets (workspace_id, id) on delete cascade,
  foreign key (workspace_id, account_id) references accounts (workspace_id, id)
);

alter table investment_movements add column plan_id uuid;
alter table investment_movements
  add foreign key (workspace_id, plan_id) references investment_plans (workspace_id, id) on delete set null (plan_id);
create unique index investment_movements_plan_day on investment_movements (plan_id, occurred_on) where plan_id is not null;
alter table investment_movements
  add constraint investment_movements_account_kind check (account_id is null or kind in ('contribution', 'withdrawal'));

alter table investment_plans enable row level security;
grant select, insert, update, delete on investment_plans to authenticated;
create policy investment_plans_select on investment_plans for select to authenticated using (is_workspace_member(workspace_id));
create policy investment_plans_insert on investment_plans for insert to authenticated with check (can_write_workspace(workspace_id));
create policy investment_plans_update on investment_plans for update to authenticated using (can_write_workspace(workspace_id)) with check (can_write_workspace(workspace_id));
create policy investment_plans_delete on investment_plans for delete to authenticated using (can_write_workspace(workspace_id));

drop view if exists v_account_balances;
create view v_account_balances with (security_invoker = true) as
select
  a.id as account_id,
  a.workspace_id,
  a.context,
  a.company_id,
  a.opening_balance,
  (coalesce(tx.net, 0) + coalesce(inv.net, 0) + coalesce(tin.total, 0) - coalesce(tout.total, 0) + coalesce(im.net, 0))::numeric(14,2) as movements,
  (a.opening_balance + coalesce(tx.net, 0) + coalesce(inv.net, 0) + coalesce(tin.total, 0) - coalesce(tout.total, 0) + coalesce(im.net, 0))::numeric(14,2) as current_balance
from accounts a
left join lateral (
  select sum(case when t.kind = 'income' then t.amount else -t.amount end) as net
  from transactions t
  where t.account_id = a.id and t.card_id is null and t.canceled_at is null and t.paid_on is not null
) tx on true
left join lateral (select sum(-p.amount) as net from payments p where p.account_id = a.id and p.invoice_id is not null) inv on true
left join lateral (select sum(amount) as total from transfers where to_account_id = a.id) tin on true
left join lateral (select sum(amount) as total from transfers where from_account_id = a.id) tout on true
left join lateral (
  select sum(case m.kind when 'withdrawal' then m.amount else -m.amount end) as net
  from investment_movements m where m.account_id = a.id
) im on true;

grant select on v_account_balances to authenticated;
