import type { ReactNode } from "react";

export function AnalyticsVisitorAvatar({ name }: { name: string }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map(part => Array.from(part)[0] || "").join("").toUpperCase() || "?";
  return <span className="admin-analytics-avatar" aria-hidden="true">{initials}</span>;
}

export default function AnalyticsRecordTable<RecordType extends { id: string }>({ caption, records, fields, className = "" }: {
  caption: ReactNode;
  records: readonly RecordType[];
  fields: readonly { label: string; render: (record: RecordType) => ReactNode }[];
  className?: string;
}) {
  return <table className={`admin-analytics-records w-full min-w-[720px] bg-[var(--admin-surface)] text-left text-sm ${className}`}>
    <caption className="admin-muted px-4 py-3 text-left text-xs">{caption}</caption>
    <thead className="admin-table-head text-xs">
      <tr>{fields.map(({ label }) => <th key={label} scope="col" className="p-4">{label}</th>)}</tr>
    </thead>
    <tbody>
      {records.map(record => <tr key={record.id}>
        {fields.map(({ label, render }) => <td key={label} className="p-4 [overflow-wrap:anywhere]">
          {render(record)}
        </td>)}
      </tr>)}
    </tbody>
  </table>;
}
