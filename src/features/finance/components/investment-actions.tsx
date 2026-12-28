import { FormDialog, type Option } from "@/components/form/form-dialog";
import { ConfirmAction } from "@/components/form/confirm-action";
import { todayISO } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import type { PlanRow } from "@/server/finance/investments";
import { removePlan, saveMovement, savePlan, saveValuation } from "@/features/finance/actions-more";

export const MOVE = [{ value: "contribution", label: "Aporte" }, { value: "withdrawal", label: "Resgate" }, { value: "yield", label: "Rendimento informado" }];
export const MOVE_LABEL: Record<string, string> = Object.fromEntries(MOVE.map((m) => [m.value, m.label]));

/** Os três botões de um investimento (Movimento, Aporte mensal, Avaliar), usados na lista e na tela do investimento. */
export function InvestmentActions({ assetId, name, accountOptions }: { assetId: string; name: string; accountOptions: Option[] }) {
  return (
    <>
      <FormDialog title={`Movimento: ${name}`} description="Aporte tira o valor da conta escolhida e resgate devolve para ela. Não é receita nem despesa." fields={[
        { name: "kind", label: "Tipo", type: "select", required: true, options: MOVE, defaultValue: "contribution", half: true },
        { name: "amount", label: "Valor (R$)", type: "money", required: true, half: true },
        { name: "accountId", label: "Conta", type: "select", required: true, options: accountOptions, showIf: [{ field: "kind", in: ["contribution", "withdrawal"] }], hint: "Aporte: de onde sai o dinheiro. Resgate: para onde ele volta." },
        { name: "date", label: "Data", type: "date", required: true, defaultValue: todayISO() },
        { name: "notes", label: "Observações", type: "text" },
      ]} action={saveMovement.bind(null, assetId)} triggerLabel="Movimento" triggerIcon="plus" triggerVariant="secondary" triggerSize="sm" />
      <FormDialog title={`Aporte mensal: ${name}`} description="Todo mês o valor sai da conta e entra no investimento, sozinho. Os aportes são lançados quando o NexFin abre, na data de cada mês." fields={[
        { name: "amount", label: "Valor por mês (R$)", type: "money", required: true, half: true },
        { name: "accountId", label: "Conta de onde sai", type: "select", required: true, options: accountOptions, half: true },
        { name: "startOn", label: "Primeiro aporte em", type: "date", required: true, defaultValue: todayISO(), half: true, hint: "O dia desta data se repete todo mês." },
        { name: "months", label: "Por quantos meses?", type: "number", placeholder: "Vazio = até cancelar", half: true },
      ]} action={savePlan.bind(null, assetId)} triggerLabel="Aporte mensal" triggerIcon="plus" triggerVariant="secondary" triggerSize="sm" />
      <FormDialog title={`Avaliação: ${name}`} description="Informe o valor do investimento em uma data (ex.: saldo do extrato da corretora)." fields={[
        { name: "date", label: "Data", type: "date", required: true, defaultValue: todayISO(), half: true },
        { name: "value", label: "Valor (R$)", type: "money", required: true, half: true },
      ]} action={saveValuation.bind(null, assetId)} triggerLabel="Avaliar" triggerIcon="check" triggerVariant="secondary" triggerSize="sm" />
    </>
  );
}

/** Linhas dos aportes mensais automáticos ativos, cada uma com o botão de cancelar. */
export function PlanLines({ plans }: { plans: PlanRow[] }) {
  return (
    <>
      {plans.map((p) => (
        <div key={p.id} className="mt-1 flex items-center gap-2 text-xs text-slate">
          <span>Aporte mensal automático: {formatBRL(p.amount)} no dia {Number(p.startOn.slice(8, 10))}, saindo de {p.accountName} · {p.months ? `${p.done} de ${p.months} feitos` : `${p.done} feitos, sem data final`}</span>
          <ConfirmAction label="Cancelar aporte mensal" icon="ban" title="Cancelar o aporte mensal?" description="Os próximos aportes não serão mais feitos. Os que já foram feitos continuam no investimento e na conta." confirmLabel="Cancelar aporte" danger action={removePlan.bind(null, p.id)} />
        </div>
      ))}
    </>
  );
}
