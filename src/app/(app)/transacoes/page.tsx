import type { Metadata } from "next";
import { TransactionsView, type SearchParams } from "@/features/finance/components/transactions-view";

export const metadata: Metadata = { title: "Transações" };

export default async function Page({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return (
    <TransactionsView
      title="Transações"
      description="Todos os lançamentos de receitas e despesas."
     
      basePath="/transacoes"
      searchParams={await searchParams}
    />
  );
}
