import type { Metadata } from "next";
import { TransactionsView, type SearchParams } from "@/features/finance/components/transactions-view";

export const metadata: Metadata = { title: "Receitas" };

export default async function Page({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return (
    <TransactionsView
      title="Receitas"
      description="Entradas de dinheiro, por competência e recebimento."
      kind="income"
      basePath="/receitas"
      searchParams={await searchParams}
    />
  );
}
