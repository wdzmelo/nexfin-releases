-- NexFin 0.7.0 — "Pago"/"Recebido" volta como marcação simples (marcar/desmarcar), sem baixa parcial nem estorno.
-- `paid_on` = dia em que o lançamento foi marcado como pago/recebido (nulo = não efetivado). Só vale sem cartão.
alter table transactions add column if not exists paid_on date;
alter table transactions drop constraint if exists transactions_paid_on_no_card;
alter table transactions add constraint transactions_paid_on_no_card check (card_id is null or paid_on is null);

-- Quem já valia pela data na 0.6.x continua valendo: lançamentos de hoje ou do passado ficam marcados como pagos/recebidos.
update transactions set paid_on = due_date
 where paid_on is null and card_id is null and canceled_at is null and due_date <= br_today();

drop view if exists v_account_balances;
drop view if exists v_transactions;

create view v_transactions with (security_invoker = true) as
select
  t.*,
  (case
     when t.card_id is not null then (case when i.status = 'paid' then t.amount else 0 end)
     when t.paid_on is not null then t.amount
     else 0
   end)::numeric(14,2) as paid_principal,
  (case
     when t.card_id is not null then (case when i.status = 'paid' then 0 else t.amount end)
     when t.paid_on is not null then 0
     else t.amount
   end)::numeric(14,2) as open_amount,
  t.paid_on as last_paid_on,
  (case
     when t.card_id is not null then (case when i.status = 'paid' then 'paid' else 'pending' end)
     when t.paid_on is not null then (case when t.kind = 'income' then 'received' else 'paid' end)
     when t.due_date < br_today() then 'overdue'
     else 'pending'
   end) as status,
  (t.card_id is null and t.paid_on is null and t.due_date < br_today()) as is_overdue
from transactions t
left join invoices i on i.id = t.invoice_id
where t.canceled_at is null;

create view v_account_balances with (security_invoker = true) as
select
  a.id as account_id,
  a.workspace_id,
  a.context,
  a.company_id,
  a.opening_balance,
  (coalesce(tx.net, 0) + coalesce(inv.net, 0) + coalesce(tin.total, 0) - coalesce(tout.total, 0))::numeric(14,2) as movements,
  (a.opening_balance + coalesce(tx.net, 0) + coalesce(inv.net, 0) + coalesce(tin.total, 0) - coalesce(tout.total, 0))::numeric(14,2) as current_balance
from accounts a
left join lateral (
  select sum(case when t.kind = 'income' then t.amount else -t.amount end) as net
  from transactions t
  where t.account_id = a.id and t.card_id is null and t.canceled_at is null and t.paid_on is not null
) tx on true
left join lateral (select sum(-p.amount) as net from payments p where p.account_id = a.id and p.invoice_id is not null) inv on true
left join lateral (select sum(amount) as total from transfers where to_account_id = a.id) tin on true
left join lateral (select sum(amount) as total from transfers where from_account_id = a.id) tout on true;

grant select on v_transactions, v_account_balances to authenticated;
