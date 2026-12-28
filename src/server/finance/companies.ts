import { DomainError, type Q } from "./common";

export type CompanyRow = { id: string; name: string; legalName: string | null; taxId: string | null; archived: boolean };
export type CostCenterRow = { id: string; companyId: string; companyName: string; name: string; code: string | null; archived: boolean };

export async function listCompanies(q: Q, ws: string, includeArchived = false): Promise<CompanyRow[]> {
  const r = await q.query<Record<string, string | boolean | null>>(
    `select id, name, legal_name, tax_id, (archived_at is not null) as archived from companies
      where workspace_id=$1 ${includeArchived ? "" : "and archived_at is null"} order by archived_at is not null, lower(name)`,
    [ws],
  );
  return r.rows.map((x) => ({ id: x.id as string, name: x.name as string, legalName: x.legal_name as string | null, taxId: x.tax_id as string | null, archived: Boolean(x.archived) }));
}

export async function createCompany(q: Q, ws: string, input: { name: string; legalName?: string | null; taxId?: string | null }): Promise<string> {
  const r = await q.query<{ id: string }>(
    "insert into companies (workspace_id, name, legal_name, tax_id) values ($1,$2,$3,$4) returning id",
    [ws, input.name, input.legalName || null, input.taxId || null],
  );
  return r.rows[0].id;
}

export async function updateCompany(q: Q, ws: string, id: string, input: { name: string; legalName?: string | null; taxId?: string | null }): Promise<void> {
  const r = await q.query("update companies set name=$3, legal_name=$4, tax_id=$5 where workspace_id=$1 and id=$2", [ws, id, input.name, input.legalName || null, input.taxId || null]);
  if (r.affectedRows === 0) throw new DomainError("Empresa não encontrada.");
}

export async function setCompanyArchived(q: Q, ws: string, id: string, archived: boolean): Promise<void> {
  await q.query("update companies set archived_at = case when $3 then now() else null end where workspace_id=$1 and id=$2", [ws, id, archived]);
}

export async function listCostCenters(q: Q, ws: string): Promise<CostCenterRow[]> {
  const r = await q.query<Record<string, string | boolean | null>>(
    `select cc.id, cc.company_id, c.name as company_name, cc.name, cc.code, (cc.archived_at is not null) as archived
       from cost_centers cc join companies c on c.id = cc.company_id
      where cc.workspace_id=$1 and cc.archived_at is null order by lower(c.name), lower(cc.name)`,
    [ws],
  );
  return r.rows.map((x) => ({ id: x.id as string, companyId: x.company_id as string, companyName: x.company_name as string, name: x.name as string, code: x.code as string | null, archived: Boolean(x.archived) }));
}

export async function createCostCenter(q: Q, ws: string, input: { companyId: string; name: string; code?: string | null }): Promise<string> {
  const ok = await q.query("select 1 from companies where workspace_id=$1 and id=$2", [ws, input.companyId]);
  if (!ok.rows.length) throw new DomainError("Empresa não encontrada.");
  const r = await q.query<{ id: string }>("insert into cost_centers (workspace_id, company_id, name, code) values ($1,$2,$3,$4) returning id", [ws, input.companyId, input.name, input.code || null]);
  return r.rows[0].id;
}

export async function archiveCostCenter(q: Q, ws: string, id: string): Promise<void> {
  await q.query("update cost_centers set archived_at = now() where workspace_id=$1 and id=$2", [ws, id]);
}
