-- NexFin 0.10.0 — regra 50/30/20 sobre a receita prevista do mês.
-- • budget_rules: percentuais do workspace (Despesas / Investir-poupar / Livre); a soma é sempre 100.
-- • categories.budget_group: a que grupo a categoria de despesa pertence ('essential' = Despesas, 'free' = Livre).
--   Subcategoria herda o grupo da categoria pai.

alter table categories add column budget_group text not null default 'essential' check (budget_group in ('essential', 'free'));

create table budget_rules (
  workspace_id uuid primary key references workspaces (id) on delete cascade,
  essential_pct smallint not null check (essential_pct between 0 and 100),
  invest_pct smallint not null check (invest_pct between 0 and 100),
  free_pct smallint not null check (free_pct between 0 and 100),
  updated_at timestamptz not null default now(),
  check (essential_pct + invest_pct + free_pct = 100)
);

alter table budget_rules enable row level security;
grant select, insert, update, delete on budget_rules to authenticated;
create policy budget_rules_select on budget_rules for select to authenticated using (is_workspace_member(workspace_id));
create policy budget_rules_insert on budget_rules for insert to authenticated with check (can_write_workspace(workspace_id));
create policy budget_rules_update on budget_rules for update to authenticated using (can_write_workspace(workspace_id)) with check (can_write_workspace(workspace_id));
create policy budget_rules_delete on budget_rules for delete to authenticated using (can_write_workspace(workspace_id));
