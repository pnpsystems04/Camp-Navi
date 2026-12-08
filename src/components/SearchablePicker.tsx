import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { ChevronDown, X } from "lucide-react";

const appearance = {
  staff: {
    input: "admin-control",
    clear: "admin-muted hover:bg-[var(--admin-soft)] focus-visible:outline-[var(--admin-focus)]",
    menu: "border-[var(--admin-line)] bg-[var(--admin-surface)]",
    hover: "hover:bg-[var(--admin-soft)]",
    active: "bg-[var(--admin-soft)]",
    muted: "admin-muted",
  },
  visitor: {
    input: "min-h-12 rounded-lg border border-slate-300 bg-white px-3 py-3 text-base outline-indigo-600 dark:border-slate-700 dark:bg-slate-950",
    clear: "text-slate-600 hover:bg-slate-100 focus-visible:outline-indigo-600 dark:text-slate-300 dark:hover:bg-slate-800",
    menu: "border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-950",
    hover: "hover:bg-slate-100 dark:hover:bg-slate-800",
    active: "bg-slate-100 dark:bg-slate-800",
    muted: "text-slate-600 dark:text-slate-300",
  },
  simulator: {
    input: "gps-lab-picker-input rounded-lg border border-slate-300/80 bg-[var(--lab-soft)] px-2.5 py-2 text-xs font-medium text-[var(--lab-ink)] placeholder:text-[var(--lab-muted)] focus-visible:outline-2 focus-visible:outline-blue-600 dark:border-slate-600/80 dark:focus-visible:outline-amber-400",
    clear: "gps-lab-picker-clear text-[var(--lab-muted)] hover:bg-slate-300/60 dark:hover:bg-slate-600/60 focus-visible:outline-blue-600",
    menu: "gps-lab-picker-menu border-[var(--civilian-glass-border)] bg-[var(--lab-surface)] text-[var(--lab-ink)]",
    hover: "hover:bg-[var(--lab-soft)]",
    active: "bg-[var(--lab-soft)]",
    muted: "text-[var(--lab-muted)]",
  },
};

export interface SearchablePickerOption {
  key: string;
  name: string;
  code?: string;
  aliases?: readonly string[];
}

export function filterSearchablePickerOptions<T extends SearchablePickerOption>(options: readonly T[], query: string): readonly T[] {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return options;
  return options.filter(({ name, code, aliases }) => {
    const text = [name, code, ...(aliases ?? [])].filter(Boolean).join(" ").toLowerCase();
    return terms.every(term => text.includes(term));
  });
}

export default function SearchablePicker({ label, listLabel, placeholder, clearLabel, emptyMessage, value, selectedLabel, options, onChange, required, theme = "staff" }: {
  label: string;
  listLabel: string;
  placeholder: string;
  clearLabel: string;
  emptyMessage: string;
  value: string;
  selectedLabel?: string;
  options: readonly SearchablePickerOption[];
  onChange: (value: string) => void;
  required?: boolean;
  theme?: keyof typeof appearance;
}) {
  const styles = appearance[theme];
  const compact = theme === "simulator";
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [search, setSearch] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(-1);
  const selectedOption = options.find(item => item.key === value);
  const selectedName = selectedOption?.name ?? selectedLabel ?? value;
  const open = search !== null;
  const matches = open ? filterSearchablePickerOptions(options, search) : options;

  function close() {
    setSearch(null);
    setActiveIndex(-1);
  }

  function select(key: string) {
    onChange(key);
    close();
  }

  useEffect(() => {
    if (activeIndex >= 0) list.current?.children[activeIndex]?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  useEffect(() => {
    // Search text is not a selection, and a selected value remains valid while searching.
    input.current?.setCustomValidity(required && !selectedOption ? "Please select an option from the list." : "");
  }, [required, selectedOption]);

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (open && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) setSearch("");
      if (!matches.length) return;
      setActiveIndex(index => event.key === "ArrowDown"
        ? Math.min(index + 1, matches.length - 1)
        : index <= 0 ? matches.length - 1 : index - 1);
    } else if (open && event.key === "Enter") {
      event.preventDefault();
      const match = matches[activeIndex] ?? (matches.length === 1 ? matches[0] : undefined);
      if (match) select(match.key);
    }
  }

  return <div className={`grid min-w-0 content-start gap-1 ${compact ? "text-xs" : "text-sm"}`} onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) close();
  }}>
    <label htmlFor={id} className="font-semibold">{label}</label>
    <div className="relative min-w-0">
      <input ref={input} id={id} type="text" role="combobox" autoComplete="off" required={required && !selectedOption}
        aria-autocomplete="list" aria-required={required} aria-expanded={open} aria-controls={open ? `${id}-options` : undefined}
        aria-activedescendant={open && activeIndex >= 0 ? `${id}-option-${activeIndex}` : undefined}
        placeholder={placeholder} className={`${styles.input} w-full ${value ? (compact ? "pr-14!" : "pr-20!") : (compact ? "pr-7!" : "pr-9!")}`}
        value={search ?? selectedName} onFocus={() => setSearch("")} onClick={() => { if (!open) setSearch(""); }}
        onChange={event => { setSearch(event.target.value); setActiveIndex(-1); }} onKeyDown={handleKeyDown} />
      <ChevronDown size={compact ? 14 : 16} aria-hidden="true" className={`pointer-events-none absolute ${compact ? "right-2" : "right-3"} top-1/2 -translate-y-1/2`} />
      {value && <button type="button"
        className={`${styles.clear} absolute inset-y-0.5 ${compact ? "right-6 w-7" : "right-8 w-10"} grid place-items-center rounded-md focus-visible:outline-2 disabled:opacity-50`}
        aria-label={clearLabel}
        onClick={() => { input.current?.focus(); select(""); }}><X size={compact ? 14 : 16} aria-hidden="true" /></button>}
      {open && <div className={`${styles.menu} absolute inset-x-0 top-full ${compact ? "z-40" : "z-20"} mt-1 min-w-0 rounded-lg border p-1 shadow-lg`}>
        <ul ref={list} id={`${id}-options`} role="listbox" aria-label={listLabel} className={`${compact ? "max-h-48" : "max-h-40"} overflow-y-auto overscroll-contain`}>
          {matches.map((item, index) => <li key={item.key} id={`${id}-option-${index}`} role="option" aria-selected={item.key === value}
            className={`${styles.hover} cursor-pointer rounded-md px-2 py-2 [overflow-wrap:anywhere] aria-selected:font-semibold ${index === activeIndex ? styles.active : ""}`}
            onMouseDown={event => event.preventDefault()} onClick={() => select(item.key)}>{item.name}</li>)}
        </ul>
        {!matches.length && <p role="status" className={`${styles.muted} px-2 py-2`}>{emptyMessage}</p>}
      </div>}
    </div>
  </div>;
}
