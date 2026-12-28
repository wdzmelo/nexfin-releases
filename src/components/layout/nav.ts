import {
  ArrowLeftRight,
  ChartColumn,
  ChartLine,
  CreditCard,
  Landmark,
  LayoutDashboard,
  PiggyBank,
  ReceiptText,
  Settings,
  Tags,
  Target,
  TrendingDown,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";

export type NavItem = {
  slug: string;
  href: string;
  label: string;
  icon: LucideIcon;
  /** Fase do plano em que o módulo é entregue (ver docs/ARQUITETURA.md). */
  phase: 1 | 2 | 3 | 4 | 5;
  summary: string;
  /** O que o módulo vai oferecer, conforme o escopo do projeto. */
  features: string[];
};

/** Ordem oficial dos módulos do menu lateral. */
export const NAV_ITEMS: NavItem[] = [
  {
    slug: "dashboard",
    href: "/dashboard",
    label: "Dashboard",
    icon: LayoutDashboard,
    phase: 2,
    summary: "Visão consolidada da sua situação financeira.",
    features: [
      "Saldo total, receitas, despesas, resultado, previstos a pagar/receber e total investido",
      "Gráficos de receitas × despesas, fluxo de caixa e despesas por categoria",
      "Últimas movimentações, próximos vencimentos e comparativo com o mês anterior",
      "Filtros por período, conta, categoria, tipo e contexto",
    ],
  },
  {
    slug: "transacoes",
    href: "/transacoes",
    label: "Transações",
    icon: ReceiptText,
    phase: 2,
    summary: "Todas as movimentações financeiras em um só histórico.",
    features: [
      "Cadastrar, editar, excluir e duplicar lançamentos",
      "Busca por descrição e filtros por período, categoria, conta e situação",
      "Previsto × realizado, recorrências e comprovantes anexados",
    ],
  },
  {
    slug: "receitas",
    href: "/receitas",
    label: "Receitas",
    icon: TrendingUp,
    phase: 2,
    summary: "Entradas de dinheiro, previstas e recebidas.",
    features: ["Lançamento rápido de receitas", "Receitas por categoria e por conta", "Por categoria e por conta"],
  },
  {
    slug: "despesas",
    href: "/despesas",
    label: "Despesas",
    icon: TrendingDown,
    phase: 2,
    summary: "Saídas de dinheiro, previstas e pagas.",
    features: ["Lançamento rápido de despesas", "Despesas por categoria e por conta", "Pessoais e operacionais"],
  },
  {
    slug: "contas",
    href: "/contas",
    label: "Contas bancárias",
    icon: Landmark,
    phase: 2,
    summary: "Suas contas, com saldo individual e total.",
    features: ["Cadastro de múltiplas contas", "Saldo calculado a partir dos lançamentos", "Conciliação com o saldo do extrato"],
  },
  {
    slug: "cartoes",
    href: "/cartoes",
    label: "Cartões de crédito",
    icon: CreditCard,
    phase: 3,
    summary: "Limites, faturas e compras parceladas.",
    features: ["Limite total, comprometido e disponível", "Fechamento, vencimento e controle de faturas", "Compra no cartão e pagamento da fatura sem contar despesa em dobro"],
  },
  {
    slug: "transferencias",
    href: "/transferencias",
    label: "Transferências",
    icon: ArrowLeftRight,
    phase: 2,
    summary: "Movimentação entre as suas próprias contas.",
    features: ["Saída e entrada vinculadas", "Não contam como receita nem despesa no resultado"],
  },
  {
    slug: "categorias",
    href: "/categorias",
    label: "Categorias",
    icon: Tags,
    phase: 2,
    summary: "Organize receitas e despesas do seu jeito.",
    features: ["Categorias e subcategorias personalizadas"],
  },
  {
    slug: "planejamento",
    href: "/planejamento",
    label: "Planejamento financeiro",
    icon: Target,
    phase: 3,
    summary: "Orçamentos mensais por categoria.",
    features: ["Orçado × realizado, saldo disponível e % consumido", "Comparativo com meses anteriores", "Alertas com limites configuráveis"],
  },
  {
    slug: "investimentos",
    href: "/investimentos",
    label: "Investimentos",
    icon: ChartLine,
    phase: 4,
    summary: "Renda fixa, variável, fundos e criptomoedas.",
    features: ["Aportes, retiradas e rendimentos informados", "Sem rentabilidade presumida: só valores reais"],
  },
  {
    slug: "patrimonio",
    href: "/patrimonio",
    label: "Patrimônio",
    icon: PiggyBank,
    phase: 4,
    summary: "Ativos, passivos e patrimônio líquido.",
    features: ["Imóveis, veículos e outros ativos", "Passivos e dívidas", "Evolução patrimonial ao longo do tempo"],
  },
  {
    slug: "relatorios",
    href: "/relatorios",
    label: "Relatórios",
    icon: ChartColumn,
    phase: 4,
    summary: "Análises gerenciais e exportações.",
    features: ["DRE gerencial simplificada e fluxo de caixa", "Por categoria e por período", "Exportação para PDF e Excel"],
  },
  {
    slug: "configuracoes",
    href: "/configuracoes",
    label: "Configurações",
    icon: Settings,
    phase: 1,
    summary: "Seus dados, segurança e preferências.",
    features: [],
  },
];

export function findNavItem(slug: string) {
  return NAV_ITEMS.find((i) => i.slug === slug);
}
