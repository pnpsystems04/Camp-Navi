import { UserRound } from "lucide-react";

export default function AdminAccountShortcut({ name, email, active, compact = false, actionHint, onOpen }: {
  name: string;
  email: string;
  active: boolean;
  compact?: boolean;
  actionHint?: string;
  onOpen: () => void;
}) {
  const displayName = name.trim() || email.split("@")[0] || "Administrator";
  const content = <>
    <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"><UserRound size={16} aria-hidden="true" /></span>
    {!compact && <span className="min-w-0 text-left"><span className="block truncate font-semibold">{displayName}</span><span className="block truncate text-slate-500 dark:text-slate-400">{email || "Administrator"}</span></span>}
  </>;
  return <button type="button" aria-label={`Open profile for ${displayName}`} aria-current={active ? "page" : undefined} aria-description={actionHint} title={`${displayName} · Profile${actionHint ? ` · ${actionHint}` : ""}`} onClick={onOpen} className={`flex items-center gap-2 rounded-xl border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 ${compact ? "size-11 justify-center" : "min-h-11 w-full px-2 py-1.5 text-xs"} ${active ? "border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-600 dark:bg-indigo-950 dark:text-indigo-200" : "border-transparent hover:bg-slate-100 dark:hover:bg-slate-800"}`}>{content}</button>;
}
