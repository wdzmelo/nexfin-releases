-- NexFin — views derivadas (saldos, situação, faturas, limite).
-- security_invoker: as views respeitam a RLS de quem consulta.
--
-- "Hoje" é calculado no fuso de Brasília. Quando existir fuso por usuário
-- (profiles.timezone), estas views passam a receber o dia como parâmetro.

create or replace function br_today() returns date
language sql stable as $$ select (now() at time zone 'America/Sao_Paulo')::date $$;

-- Valor pago (principal abatido) por lançamento.
create view v_transactions with (security_invoker = true) as
select
  t.*,
  coalesce(p.paid_principal, 0)::numeric(14,2) as paid_principal,
  case
    when t.canceled_at is not null then 0
    when t.card_id is not null then (case when i.status = 'paid' then 0 else t.amount end)
    else t.amount - coalesce(p.paid_principal, 0)
  end::numeric(14,2) as open_amount,
  p.last_paid_on,
  case
    when t.canceled_at is not null then 'canceled'
    when t.card_id is not null then (case when i.status = 'paid' then 'paid' else 'pending' end)
    when coalesce(p.paid_principal, 0) >= t.amount then (case when t.kind = 'income' then 'received' else 'paid' end)
    when coalesce(p.paid_principal, 0) > 0 then 'partial'
    when t.due_date < br_today() then 'overdue'
    else 'pending'
  end as status,
  (t.canceled_at is null
    and t.card_id is null
    and t.amount - coalesce(p.paid_principal, 0) > 0
    and t.due_date < br_today()) as is_overdue
from transactions t
left join invoices i on i.id = t.invoice_id
left join lateral (
  select sum(principal_applied) as paid_principal, max(paid_on) as last_paid_on
  from payments where transaction_id = t.id
) p on true;

-- Saldo por conta: saldo inicial + baixas + transferências recebidas − enviadas.
-- Tudo é derivado dos registros: conciliação = comparar este saldo ao do extrato.
create view v_account_balances with (security_invoker = true) as
select
  a.id as account_id,
  a.workspace_id,
  a.context,
  a.company_id,
  a.opening_balance,
  (coalesce(pay.net, 0) + coalesce(tin.total, 0) - coalesce(tout.total, 0))::numeric(14,2) as movements,
  (a.opening_balance + coalesce(pay.net, 0) + coalesce(tin.total, 0) - coalesce(tout.total, 0))::numeric(14,2) as current_balance
from accounts a
left join lateral (
  select sum(
    case
      when p.invoice_id is not null then -p.amount
      when t.kind = 'income' then p.amount
      else -p.amount
    end
  ) as net
  from payments p
  left join transactions t on t.id = p.transaction_id
  where p.account_id = a.id
) pay on true
left join lateral (select sum(amount) as total from transfers where to_account_id = a.id) tin on true
left join lateral (select sum(amount) as total from transfers where from_account_id = a.id) tout on true;

-- Total de cada fatura: compras vinculadas (não canceladas) e o que já foi pago.
create view v_invoice_totals with (security_invoker = true) as
select
  i.id as invoice_id,
  i.workspace_id,
  i.card_id,
  i.reference_month,
  i.closing_date,
  i.due_date,
  i.status,
  coalesce(pur.total, 0)::numeric(14,2) as total_amount,
  coalesce(pay.total, 0)::numeric(14,2) as paid_amount,
  (coalesce(pur.total, 0) - coalesce(pay.total, 0))::numeric(14,2) as open_amount
from invoices i
left join lateral (
  select sum(amount) as total from transactions
  where invoice_id = i.id and canceled_at is null
) pur on true
left join lateral (
  select sum(principal_applied) as total from payments where invoice_id = i.id
) pay on true;

-- Limite do cartão: comprometido = compras em faturas ainda não pagas.
create view v_card_limits with (security_invoker = true) as
select
  c.id as card_id,
  c.workspace_id,
  c.credit_limit,
  coalesce(u.committed, 0)::numeric(14,2) as committed,
  (c.credit_limit - coalesce(u.committed, 0))::numeric(14,2) as available
from credit_cards c
left join lateral (
  select sum(t.amount) as committed
  from transactions t
  left join invoices i on i.id = t.invoice_id
  where t.card_id = c.id and t.canceled_at is null and coalesce(i.status, 'open') <> 'paid'
) u on true;

grant select on v_transactions, v_account_balances, v_invoice_totals, v_card_limits to authenticated;
