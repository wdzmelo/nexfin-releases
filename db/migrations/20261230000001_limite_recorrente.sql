-- Limite do cartão: lançamento recorrente (seguro, assinatura) só ocupa o limite
-- a partir do dia em que a cobrança acontece; as ocorrências futuras já geradas
-- não reservam limite. Parcelamento continua reservando o total até a fatura ser paga.
create or replace view v_card_limits with (security_invoker = true) as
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
    and (t.recurrence_rule_id is null or t.competence_date <= br_today())
) u on true;
