-- NexFin 0.10.1 — grupo da regra 50/30/20 passa a ser opcional por categoria.
-- NULL = sem escolha: categoria principal conta como Despesas; subcategoria segue a categoria principal.
alter table categories alter column budget_group drop not null;
alter table categories alter column budget_group drop default;
update categories set budget_group = null where budget_group = 'essential';
