import { Link } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card } from "./ui";

export interface ColumnDef<T> {
  key: keyof T & string;
  label: string;
}

export function ChartWithTable<T extends Record<string, unknown>>({
  title,
  period,
  data,
  xKey,
  yKey,
  yLabel,
  columns,
  summaryLabel,
}: {
  title: string;
  period: string;
  data: T[];
  xKey: keyof T & string;
  yKey: keyof T & string;
  yLabel: string;
  columns: ColumnDef<T>[];
  summaryLabel: string;
}) {
  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold text-slate-900">{title}</h3>
          <p className="text-xs text-slate-500">Period: {period}</p>
        </div>
        <div className="rounded-md bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-800">{summaryLabel}</div>
      </div>

      {data.length > 0 ? (
        <div className="h-56 w-full" aria-hidden="true">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey={xKey} tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} />
              <Tooltip />
              <Bar dataKey={yKey} name={yLabel} fill="#4f46e5" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="rounded-md bg-slate-50 p-4 text-sm text-slate-500">No records in this report period.</div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">{title} data table ({summaryLabel})</caption>
          <thead>
            <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
              {columns.map((c) => (
                <th key={c.key} scope="col" className="py-2 pr-4 font-medium">
                  {c.label}
                </th>
              ))}
              <th scope="col" className="py-2 font-medium">Record</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.map((row, idx) => (
              <tr key={idx} className="hover:bg-slate-50">
                {columns.map((c) => (
                  <td key={c.key} className="py-2 pr-4 text-slate-800">
                    {String(row[c.key] ?? "—")}
                  </td>
                ))}
                <td className="py-2">
                  {typeof row.link_path === "string" && (
                    <Link to={row.link_path} className="text-xs font-medium text-indigo-600 hover:underline">
                      Open
                    </Link>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
