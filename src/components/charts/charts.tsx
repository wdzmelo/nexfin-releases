"use client";

import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const brl = (cents: number) => BRL.format(cents / 100);
const compact = (cents: number) => new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 }).format(cents / 100);

const AXIS = { fill: "var(--slate)", fontSize: 12 };
const TOOLTIP = { background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 10, color: "var(--snow)" };

/** Receitas x despesas por mês (valores em centavos). */
export function IncomeExpenseChart({ data }: { data: { label: string; income: number; expense: number }[] }) {
  return (
    <div className="h-64 w-full" role="img" aria-label="Gráfico de receitas e despesas por mês">
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="var(--line)" strokeOpacity={0.45} strokeDasharray="3 4" vertical={false} />
          <XAxis dataKey="label" tick={AXIS} axisLine={false} tickLine={false} />
          <YAxis tick={AXIS} axisLine={false} tickLine={false} tickFormatter={compact} width={52} />
          <Tooltip formatter={(v) => brl(Number(v))} contentStyle={TOOLTIP} cursor={{ fill: "var(--surface-2)" }} />
          <Legend wrapperStyle={{ color: "var(--slate)", fontSize: 12 }} />
          <Bar dataKey="income" name="Receitas" fill="var(--success)" radius={[4, 4, 0, 0]} />
          <Bar dataKey="expense" name="Despesas" fill="var(--danger)" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

const PALETTE = ["#1769FF", "#19C6D2", "#18B981", "#F59E0B", "#8B5CF6", "#F05B6E", "#94A3B8"];

export function CategoryPie({ data, label = "Gráfico de despesas por categoria" }: { data: { name: string; value: number; color?: string | null }[]; label?: string }) {
  return (
    <div className="h-64 w-full" role="img" aria-label={label}>
      <ResponsiveContainer>
        <PieChart>
          <Pie data={data} dataKey="value" nameKey="name" innerRadius={55} outerRadius={90} paddingAngle={2} stroke="var(--surface)">
            {data.map((d, i) => <Cell key={d.name} fill={d.color || PALETTE[i % PALETTE.length]} />)}
          </Pie>
          <Tooltip formatter={(v) => brl(Number(v))} contentStyle={TOOLTIP} />
          <Legend wrapperStyle={{ color: "var(--slate)", fontSize: 12 }} />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}

export function LineSeriesChart({ data, lines }: { data: Record<string, string | number>[]; lines: { key: string; name: string; color: string }[] }) {
  return (
    <div className="h-64 w-full" role="img" aria-label="Gráfico de evolução">
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="var(--line)" strokeOpacity={0.45} strokeDasharray="3 4" vertical={false} />
          <XAxis dataKey="label" tick={AXIS} axisLine={false} tickLine={false} />
          <YAxis tick={AXIS} axisLine={false} tickLine={false} tickFormatter={compact} width={52} />
          <Tooltip formatter={(v) => brl(Number(v))} contentStyle={TOOLTIP} />
          <Legend wrapperStyle={{ color: "var(--slate)", fontSize: 12 }} />
          {lines.map((l) => <Line key={l.key} type="monotone" dataKey={l.key} name={l.name} stroke={l.color} strokeWidth={2} dot={false} />)}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
