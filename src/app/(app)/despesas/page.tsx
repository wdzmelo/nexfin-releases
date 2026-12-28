import type { Metadata } from "next";
import { TransactionsView, type SearchParams } from "@/features/finance/components/transactions-view";

export const metadata: Metadata = { title: "Despesas" };

export default async function Page({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return (
    <TransactionsView
      title="Despesas"
      description="Saídas de dinheiro, por competência e pagamento."
      kind="expense"
      basePath="/despesas"
      searchParams={await searchParams}
    />
  );
}
