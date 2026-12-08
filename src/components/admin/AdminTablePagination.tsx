export const adminTablePageSize = 10;

export default function AdminTablePagination({ label, page, total, onPageChange, pageSize = adminTablePageSize }: {
  label: string;
  page: number;
  total: number;
  onPageChange: (page: number) => void;
  pageSize?: number;
}) {
  const pageCount = Math.ceil(total / pageSize);
  if (pageCount <= 1) return null;

  return <nav aria-label={label} className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--admin-line)] px-4 py-2">
    <p className="admin-muted text-sm" aria-live="polite">
      {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total} · Page {page} of {pageCount}
    </p>
    <div className="flex gap-2">
      <button type="button" className="admin-control" disabled={page === 1} onClick={() => onPageChange(page - 1)}>Previous</button>
      <button type="button" className="admin-control" disabled={page === pageCount} onClick={() => onPageChange(page + 1)}>Next</button>
    </div>
  </nav>;
}
