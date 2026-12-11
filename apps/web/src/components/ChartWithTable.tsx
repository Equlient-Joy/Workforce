import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Badge, Card, EmptyState } from "./ui";

export interface ColumnDef<T> {
  key: keyof T & string;
  label: string;
  align?: "left" | "right";
  format?: (value: unknown, row: T) => ReactNode;
  total?: ReactNode;
}

export interface ChartSeriesDef {
  key: string;
  label: string;
  color?: string;
}

export interface SummaryMetric {
  label: string;
  value: string | number;
  tone?: "slate" | "indigo" | "green" | "amber" | "rose";
}

const DEFAULT_PALETTE = ["#145c4c", "#c89d54", "#a5323b", "#52625a"];

export function ChartWithTable<T extends Record<string, unknown>>({
  title,
  period,
  data,
  chartData,
  xKey,
  yKey,
  yLabel,
  series,
  valueFormatter,
  columns,
  summaryLabel,
  summaryMetrics,
  chartTotalLabel,
  totalRowLabel = "Total",
  emptyTitle = "No records in this report period",
  emptyDescription = "Adjust the report category or period month to inspect other records.",
}: {
  title: string;
  period: string;
  data: T[];
  chartData?: Record<string, unknown>[];
  xKey: string;
  yKey: string;
  yLabel: string;
  series?: ChartSeriesDef[];
  valueFormatter?: (value: number) => string;
  columns: ColumnDef<T>[];
  summaryLabel: string;
  summaryMetrics?: SummaryMetric[];
  chartTotalLabel?: string;
  totalRowLabel?: string;
  emptyTitle?: string;
  emptyDescription?: string;
}) {
  const activeSeries: ChartSeriesDef[] =
    series && series.length > 0 ? series : [{ key: yKey, label: yLabel, color: DEFAULT_PALETTE[0] }];
  const chartRows = chartData ?? data;
  const hasTotals = columns.some((c) => c.total !== undefined);

  return (
    <Card className="quick-card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="section-title text-ink">{title}</h2>
          <p className="mt-0.5 text-xs text-muted">Period: {period}</p>
        </div>

        {summaryMetrics && summaryMetrics.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {summaryMetrics.map((metric) => (
              <Badge key={metric.label} tone={metric.tone ?? "slate"}>
                {metric.label}: {metric.value}
              </Badge>
            ))}
          </div>
        ) : (
          <Badge tone="slate">{summaryLabel}</Badge>
        )}
      </div>

      {data.length === 0 ? (
        <EmptyState title={emptyTitle} description={emptyDescription} />
      ) : (
        <>
          <div className="rounded-xl border border-line bg-canvas/70 p-3 sm:p-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-muted">{yLabel}</span>
              {chartTotalLabel && (
                <span className="font-semibold text-ink tabular-nums">{chartTotalLabel}</span>
              )}
            </div>
            <div className="h-56 w-full" aria-hidden="true">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartRows} margin={{ top: 8, right: 12, left: 0, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e4d9" vertical={false} />
                  <XAxis
                    dataKey={xKey}
                    tick={{ fontSize: 12, fill: "#52625a" }}
                    axisLine={{ stroke: "#e2e4d9" }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 12, fill: "#52625a" }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={valueFormatter ? (v) => valueFormatter(Number(v)) : undefined}
                  />
                  <Tooltip
                    formatter={
                      valueFormatter
                        ? (val: unknown, name: string) => [valueFormatter(Number(val)), name]
                        : undefined
                    }
                    contentStyle={{
                      backgroundColor: "#fffefa",
                      borderColor: "#e2e4d9",
                      borderRadius: "0.65rem",
                      color: "#182924",
                      fontSize: "0.78rem",
                    }}
                  />
                  {activeSeries.length > 1 && (
                    <Legend wrapperStyle={{ fontSize: "0.75rem", color: "#52625a" }} />
                  )}
                  {activeSeries.map((s, idx) => (
                    <Bar
                      key={s.key}
                      dataKey={s.key}
                      name={s.label}
                      fill={s.color || DEFAULT_PALETTE[idx % DEFAULT_PALETTE.length]}
                      radius={[5, 5, 0, 0]}
                    />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="data-table">
            <table className="w-full text-left text-sm max-sm:block" role="table">
              <caption className="sr-only">
                {title} data table ({summaryLabel})
              </caption>
              <thead className="max-sm:hidden" role="rowgroup">
                <tr className="border-b border-line text-xs uppercase text-muted" role="row">
                  {columns.map((c) => (
                    <th
                      key={c.key}
                      scope="col"
                      role="columnheader"
                      className={`font-semibold ${c.align === "right" ? "text-right" : "text-left"}`}
                    >
                      {c.label}
                    </th>
                  ))}
                  <th scope="col" role="columnheader" className="text-right font-semibold">
                    Record
                  </th>
                </tr>
              </thead>
              <tbody
                className="divide-y divide-line max-sm:grid max-sm:gap-2.5 max-sm:divide-y-0"
                role="rowgroup"
              >
                {data.map((row, idx) => (
                  <tr
                    key={idx}
                    role="row"
                    className="transition-colors hover:bg-mint/45 max-sm:block max-sm:rounded-xl max-sm:border max-sm:border-line max-sm:bg-surface max-sm:p-2"
                  >
                    {columns.map((c) => {
                      const rendered = c.format ? c.format(row[c.key], row) : String(row[c.key] ?? "—");
                      return (
                        <td
                          key={c.key}
                          role="cell"
                          className={`text-ink ${c.align === "right" ? "sm:text-right tabular-nums" : ""} max-sm:flex max-sm:items-baseline max-sm:justify-between max-sm:gap-3 max-sm:border-b max-sm:border-slate-100 max-sm:last:border-b-0`}
                        >
                          <span className="text-xs font-semibold text-muted sm:hidden">{c.label}</span>
                          <span className="min-w-0 break-words">{rendered}</span>
                        </td>
                      );
                    })}
                    <td
                      role="cell"
                      className="sm:text-right max-sm:flex max-sm:items-center max-sm:justify-between max-sm:gap-3"
                    >
                      <span className="text-xs font-semibold text-muted sm:hidden">Record</span>
                      {typeof row.link_path === "string" ? (
                        <Link to={row.link_path} className="text-link">
                          Open
                        </Link>
                      ) : (
                        <span className="text-xs text-muted">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
              {hasTotals && (
                <tfoot className="max-sm:mt-2.5 max-sm:block" role="rowgroup">
                  <tr
                    role="row"
                    className="border-t-2 border-line bg-slate-50 font-semibold text-ink max-sm:block max-sm:rounded-xl max-sm:border max-sm:border-line max-sm:p-2"
                  >
                    {columns.map((c, idx) => (
                      <td
                        key={c.key}
                        role="cell"
                        className={`${c.align === "right" ? "sm:text-right tabular-nums" : ""} max-sm:flex max-sm:items-baseline max-sm:justify-between max-sm:gap-3`}
                      >
                        <span className="text-xs font-semibold text-muted sm:hidden">
                          {idx === 0 ? totalRowLabel : c.label}
                        </span>
                        <span>{idx === 0 ? c.total ?? totalRowLabel : c.total ?? "—"}</span>
                      </td>
                    ))}
                    <td role="cell" className="max-sm:hidden" />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </>
      )}
    </Card>
  );
}
