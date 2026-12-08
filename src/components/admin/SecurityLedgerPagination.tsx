import { ChevronLeft, ChevronRight } from "lucide-react";

export default function SecurityLedgerPagination({ page, totalPages, total, first, last, onPageChange }: {
  page: number; totalPages: number; total: number; first: number; last: number; onPageChange: (page: number) => void;
}) {
  const button = "inline-flex min-h-11 items-center gap-1 rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800";
  return <nav aria-label="Visitor activity pages" className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 py-3 dark:border-slate-800">
    <p role="status" className="text-xs text-slate-600 dark:text-slate-400">{first}–{last} of {total} events · Page {page} of {totalPages}</p>
    <div className="flex gap-2">
      <button type="button" className={button} disabled={page <= 1} onClick={() => onPageChange(page - 1)}><ChevronLeft size={14} aria-hidden="true" />Previous</button>
      <button type="button" className={button} disabled={page >= totalPages} onClick={() => onPageChange(page + 1)}>Next<ChevronRight size={14} aria-hidden="true" /></button>
    </div>
  </nav>;
}
