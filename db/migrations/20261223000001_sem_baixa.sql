-- NexFin 0.6.0 — fim da baixa/estorno de lançamentos.
-- Um lançamento passa a valer o valor cheio na data dele: data de hoje ou passada = já entrou/saiu da conta;
-- data futura = previsto (entra sozinho quando a data chegar). Só o pagamento de fatura de cartão continua usando `payments`.

-- 1) Lançamentos sem conta e sem cartão que tinham baixa: herdam a conta da baixa.
update transactions t set account_id = (
  select p.account_id from payments p where p.transaction_id = t.id order by p.paid_on limit 1)
 where t.account_id is null and t.card_id is null
   and exists (select 1 from payments p where p.transaction_id = t.id);

-- 2) Cancelados deixam de existir (agora só há exclusão) e as baixas antigas são descartadas.
delete from transactions where canceled_at is not null;
delete from payments where transaction_id is not null;

-- 3a) Ocorrência de recorrência excluída à mão não pode ser recriada pela geração automática.
alter table recurrence_rules add column if not exists skipped_dates date[] not null default '{}';

-- 3) Triggers que protegiam baixa/cancelamento deixam de ter sentido.
drop trigger if exists transactions_guard_cancel on transactions;
drop trigger if exists payments_guard_overpay on payments;
drop function if exists guard_transaction_cancel();
drop function if exists guard_payment_overpay();

-- 4) Views derivadas pela data.
drop view if exists v_account_balances;
drop view if exists v_transactions;

create view v_transactions with (security_invoker = true) as
select
  t.*,
  (case
     when t.card_id is not null then (case when i.status = 'paid' then t.amount else 0 end)
     when t.due_date <= br_today() then t.amount
     else 0
   end)::numeric(14,2) as paid_principal,
  (case
     when t.card_id is not null then (case when i.status = 'paid' then 0 else t.amount end)
     when t.due_date <= br_today() then 0
     else t.amount
   end)::numeric(14,2) as open_amount,
  (case when t.card_id is null and t.due_date <= br_today() then t.due_date else null end) as last_paid_on,
  (case
     when t.card_id is not null then (case when i.status = 'paid' then 'paid' else 'pending' end)
     when t.due_date <= br_today() then (case when t.kind = 'income' then 'received' else 'paid' end)
     else 'pending'
   end) as status,
  false as is_overdue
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
  where t.account_id = a.id and t.card_id is null and t.canceled_at is null and t.due_date <= br_today()
) tx on true
left join lateral (select sum(-p.amount) as net from payments p where p.account_id = a.id and p.invoice_id is not null) inv on true
left join lateral (select sum(amount) as total from transfers where to_account_id = a.id) tin on true
left join lateral (select sum(amount) as total from transfers where from_account_id = a.id) tout on true;

grant select on v_transactions, v_account_balances to authenticated;
