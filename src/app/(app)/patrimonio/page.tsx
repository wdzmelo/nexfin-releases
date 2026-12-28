import type { Metadata } from "next";
import Link from "next/link";
import { PiggyBank } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableWrap, Td, Th } from "@/components/ui/table";
import { FormDialog } from "@/components/form/form-dialog";
import { ConfirmAction } from "@/components/form/confirm-action";
import { LineSeriesChart } from "@/components/charts/charts";
import { getFinanceContext, requireWorkspace } from "@/lib/auth/dal";
import { getDb } from "@/server/db";
import { ensureInvestmentPlans } from "@/server/finance/investments";
import { ACCOUNT_TYPE_LABELS, listAccounts } from "@/server/finance/accounts";
import { listCards } from "@/server/finance/cards";
import { ASSET_CLASS_LABELS, listAssets, listLiabilities } from "@/server/finance/investments";
import { patrimony, patrimonyEvolution } from "@/server/finance/reports";
import { formatDateBR, todayISO } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { reais } from "@/features/finance/forms";
import { monthShort } from "@/lib/labels";
import { editAsset, editLiability, eraseAsset, eraseLiability, removeAsset, removeLiability, saveAsset, saveLiability, saveLiabilityBalance, saveValuation } from "@/features/finance/actions-more";

export const metadata: Metadata = { title: "Patrimônio" };

export default async function PatrimonyPage() {
  const [{ workspaceId: ws }, ctx] = await Promise.all([requireWorkspace(), getFinanceContext()]);
  const db = await getDb();
  await ensureInvestmentPlans(db, ws, todayISO());
  const [p, evolution, goods, liabilities, accounts, investments, cards] = await Promise.all([
    patrimony(db, ws, ctx), patrimonyEvolution(db, ws, ctx, 12), listAssets(db, ws, ctx, "goods"), listLiabilities(db, ws, ctx),
    listAccounts(db, ws, ctx, { includeArchived: true }), listAssets(db, ws, ctx, "investments"), listCards(db, ws, ctx, true),
  ]);
  const openCards = cards.filter((c) => c.committed > 0);
  const rows: [string, number, boolean?][] = [["Contas e carteiras", p.accounts], ["Investimentos", p.investments], ["Bens (imóveis, veículos, outros)", p.otherAssets], ["Total de ativos", p.assets, true], ["Faturas de cartão em aberto", -p.cardDebt], ["Dívidas e financiamentos", -p.liabilities], ["Patrimônio líquido", p.netWorth, true]];
  const hasData = p.assets !== 0 || p.debts !== 0;

  return (
    <>
      <PageHeader title="Patrimônio" description="O painel central do que você tem e do que deve: o resumo no topo e, logo abaixo, cada item que compõe o valor. Bens e dívidas dependem de valores que você informa e atualiza." />
      <div className="mb-4 flex flex-wrap gap-3">
        <FormDialog title="Novo bem" fields={[
          { name: "name", label: "Nome", type: "text", required: true, placeholder: "Ex.: Apartamento, Carro" },
          { name: "class", label: "Tipo", type: "select", required: true, options: (["real_estate", "vehicle", "other"] as const).map((c) => ({ value: c, label: ASSET_CLASS_LABELS[c] })), half: true },
          { name: "initialValue", label: "Valor atual (R$)", type: "money", half: true }, { name: "acquiredOn", label: "Data de aquisição", type: "date", half: true },
        ]} action={saveAsset} triggerLabel="Novo bem" triggerIcon="plus" submitLabel="Cadastrar" />
        <FormDialog title="Nova dívida" fields={[
          { name: "name", label: "Nome", type: "text", required: true, placeholder: "Ex.: Financiamento do carro" },
          { name: "original", label: "Valor contratado (R$)", type: "money", required: true, half: true }, { name: "contractedOn", label: "Data de contratação", type: "date", half: true },
        ]} action={saveLiability} triggerLabel="Nova dívida" triggerIcon="plus" triggerVariant="secondary" submitLabel="Cadastrar" />
      </div>

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        {([["Patrimônio líquido", p.netWorth, "Ativos − dívidas"], ["Total de ativos", p.assets, "Contas + investimentos + bens"], ["Total de dívidas", p.debts, "Financiamentos + faturas de cartão em aberto"]] as const).map(([label, v, hint]) => (
          <div key={label} className="rounded-card border border-line bg-surface px-4 py-3"><p className="text-xs text-slate">{label}</p><p className={`mt-1 font-display text-xl font-semibold ${label === "Patrimônio líquido" ? (v < 0 ? "text-danger" : "text-snow") : label === "Total de dívidas" && v > 0 ? "text-danger" : "text-snow"}`}>{formatBRL(label === "Total de dívidas" ? -v : v)}</p><p className="mt-0.5 text-xs text-slate">{hint}</p></div>
        ))}
      </div>

      {!hasData ? <Card><EmptyState icon={PiggyBank} title="Seu patrimônio aparece aqui" description="Ele é montado com o saldo das contas, seus investimentos, bens e dívidas cadastrados. Comece cadastrando contas e investimentos." /></Card> : (
        <div className="grid gap-4 lg:grid-cols-5">
          <Card className="lg:col-span-2"><CardHeader><CardTitle>Composição</CardTitle></CardHeader><CardContent className="pt-3"><dl className="divide-y divide-line/60">{rows.map(([label, v, strong]) => (<div key={label} className={`flex justify-between py-2.5 text-sm ${strong ? "font-semibold text-snow" : "text-slate"}`}><dt>{label}</dt><dd className={`tabular-nums ${v < 0 ? "text-danger" : strong ? "text-snow" : ""}`}>{formatBRL(v)}</dd></div>))}</dl></CardContent></Card>
          <Card className="lg:col-span-3"><CardHeader><CardTitle>Evolução (12 meses)</CardTitle></CardHeader><CardContent><LineSeriesChart data={evolution.map((e) => ({ label: monthShort(e.month), netWorth: e.netWorth, assets: e.assets, debts: e.debts }))} lines={[{ key: "netWorth", name: "Patrimônio líquido", color: "#1769FF" }, { key: "assets", name: "Ativos", color: "#18B981" }, { key: "debts", name: "Dívidas", color: "#F05B6E" }]} /></CardContent></Card>
        </div>
      )}

      <h2 className="mb-2 mt-6 font-display text-base font-semibold text-snow">O que compõe o patrimônio</h2>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card><CardHeader><CardTitle>Contas bancárias · {formatBRL(p.accounts)}</CardTitle></CardHeader><CardContent className="pt-3">
          {accounts.length === 0 ? <p className="text-sm text-slate">Nenhuma conta cadastrada.</p> : <ul className="divide-y divide-line/60 text-sm">{accounts.map((a) => (<li key={a.id} className="flex items-center justify-between gap-3 py-2"><span className="min-w-0 truncate">{a.name} <span className="text-xs text-slate">· {ACCOUNT_TYPE_LABELS[a.type]}</span></span><span className={`tabular-nums ${a.currentBalance < 0 ? "text-danger" : ""}`}>{formatBRL(a.currentBalance)}</span></li>))}</ul>}
          <a href="/contas" className="mt-2 inline-block text-xs text-cyan hover:underline">Gerenciar contas</a>
        </CardContent></Card>
        <Card><CardHeader><CardTitle>Investimentos · {formatBRL(p.investments)}</CardTitle></CardHeader><CardContent className="pt-3">
          {investments.length === 0 ? <p className="text-sm text-slate">Nenhum investimento cadastrado.</p> : <ul className="divide-y divide-line/60 text-sm">{investments.map((a) => (<li key={a.id} className="flex items-center justify-between gap-3 py-2"><span className="min-w-0 truncate">{a.name} <span className="text-xs text-slate">· {ASSET_CLASS_LABELS[a.class]}</span></span><span className="tabular-nums">{formatBRL(a.currentValue)}</span></li>))}</ul>}
          <Link href="/investimentos" className="mt-2 inline-block text-xs text-cyan hover:underline">Gerenciar investimentos</Link>
        </CardContent></Card>
      </div>

      <Card className="mt-4"><CardHeader><CardTitle>Bens · {formatBRL(p.otherAssets)}</CardTitle></CardHeader><CardContent className="pt-3">
        {goods.length === 0 ? <p className="text-sm text-slate">Nenhum bem cadastrado.</p> : <TableWrap><Table><thead><tr><Th>Bem</Th><Th>Tipo</Th><Th align="right">Valor atual</Th><Th>Ações</Th></tr></thead><tbody>{goods.map((g) => (<tr key={g.id}><Td><div className="font-medium">{g.name}</div><div className="text-xs text-slate">{g.hasValuation ? `Avaliado em ${formatDateBR(g.valuedOn!)}` : "Sem avaliação"}</div></Td><Td className="text-slate">{ASSET_CLASS_LABELS[g.class]}</Td><Td align="right">{formatBRL(g.currentValue)}</Td><Td><div className="flex gap-1"><FormDialog title={`Atualizar valor: ${g.name}`} fields={[{ name: "date", label: "Data", type: "date", required: true, defaultValue: todayISO(), half: true }, { name: "value", label: "Valor (R$)", type: "money", required: true, half: true }]} action={saveValuation.bind(null, g.id)} triggerLabel="Atualizar valor" triggerIcon="check" triggerVariant="secondary" triggerSize="sm" /><ConfirmAction label="Arquivar" icon="archive" title="Arquivar bem?" description="O bem deixa de contar no patrimônio." confirmLabel="Arquivar" action={removeAsset.bind(null, g.id)} /><FormDialog title="Editar bem" fields={[{ name: "name", label: "Nome", type: "text", required: true, defaultValue: g.name }, { name: "class", label: "Tipo", type: "select", required: true, options: (["real_estate", "vehicle", "other"] as const).map((c) => ({ value: c, label: ASSET_CLASS_LABELS[c] })), defaultValue: g.class, half: true }, { name: "acquiredOn", label: "Data de aquisição", type: "date", defaultValue: g.acquiredOn ?? "", half: true }, { name: "notes", label: "Observações", type: "textarea", defaultValue: g.notes ?? "" }]} action={editAsset.bind(null, g.id)} triggerLabel="Editar" triggerIcon="pencil" triggerVariant="ghost" iconOnly /><ConfirmAction label="Excluir" icon="trash" title="Excluir bem?" description="Apaga o bem com todas as avaliações dele. Não dá para desfazer. Para só tirar do patrimônio mantendo o histórico, use Arquivar." confirmLabel="Excluir" danger action={eraseAsset.bind(null, g.id)} /></div></Td></tr>))}</tbody></Table></TableWrap>}
      </CardContent></Card>

      <Card className="mt-4"><CardHeader><CardTitle>Faturas de cartão em aberto · {formatBRL(p.cardDebt)}</CardTitle></CardHeader><CardContent className="pt-3">
        {openCards.length === 0 ? <p className="text-sm text-slate">Nenhuma fatura em aberto.</p> : <ul className="divide-y divide-line/60 text-sm">{openCards.map((c) => (<li key={c.id} className="flex items-center justify-between gap-3 py-2"><a href={`/cartoes/${c.id}`} className="hover:underline">{c.name}</a><span className="tabular-nums text-danger">{formatBRL(c.committed)}</span></li>))}</ul>}
      </CardContent></Card>

      <Card className="mt-4"><CardHeader><CardTitle>Dívidas e financiamentos · {formatBRL(p.liabilities)}</CardTitle></CardHeader><CardContent className="pt-3">
        {liabilities.length === 0 ? <p className="text-sm text-slate">Nenhuma dívida cadastrada. As faturas de cartão em aberto já entram automaticamente.</p> : <TableWrap><Table><thead><tr><Th>Dívida</Th><Th align="right">Contratado</Th><Th align="right">Saldo devedor</Th><Th>Ações</Th></tr></thead><tbody>{liabilities.map((d) => (<tr key={d.id}><Td><div className="font-medium">{d.name}</div><div className="text-xs text-slate">{d.balanceOn ? `Saldo de ${formatDateBR(d.balanceOn)}` : "Usando o valor contratado (sem saldo informado)"}</div></Td><Td align="right" className="text-slate">{formatBRL(d.original)}</Td><Td align="right">{formatBRL(d.current)}</Td><Td><div className="flex gap-1"><FormDialog title={`Saldo devedor: ${d.name}`} fields={[{ name: "date", label: "Data", type: "date", required: true, defaultValue: todayISO(), half: true }, { name: "balance", label: "Saldo devedor (R$)", type: "money", required: true, half: true }]} action={saveLiabilityBalance.bind(null, d.id)} triggerLabel="Atualizar saldo" triggerIcon="check" triggerVariant="secondary" triggerSize="sm" /><ConfirmAction label="Arquivar" icon="archive" title="Arquivar dívida?" description="Use quando a dívida for quitada. Ela deixa de contar no patrimônio." confirmLabel="Arquivar" action={removeLiability.bind(null, d.id)} /><FormDialog title="Editar dívida" fields={[{ name: "name", label: "Nome", type: "text", required: true, defaultValue: d.name }, { name: "original", label: "Valor contratado (R$)", type: "money", required: true, defaultValue: reais(d.original), half: true }, { name: "contractedOn", label: "Data de contratação", type: "date", defaultValue: d.contractedOn ?? "", half: true }, { name: "notes", label: "Observações", type: "textarea", defaultValue: d.notes ?? "" }]} action={editLiability.bind(null, d.id)} triggerLabel="Editar" triggerIcon="pencil" triggerVariant="ghost" iconOnly /><ConfirmAction label="Excluir" icon="trash" title="Excluir dívida?" description="Apaga a dívida e o histórico de saldos. Não dá para desfazer. Se foi quitada, prefira Arquivar." confirmLabel="Excluir" danger action={eraseLiability.bind(null, d.id)} /></div></Td></tr>))}</tbody></Table></TableWrap>}
      </CardContent></Card>
    </>
  );
}
