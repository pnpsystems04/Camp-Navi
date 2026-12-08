import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Archive, ArchiveRestore, ChevronDown, RefreshCw, Trash2, X } from "lucide-react";
import {
  parseAdminAccountInput,
  parseAdminAccountRemovalInput,
  parseOfficerAccessUpdate,
  type AdminAccount,
} from "../../contracts/adminAccounts";
import { staffRoleLabel, type StaffRole } from "../../contracts/staffAccess";
import SearchablePicker from "../SearchablePicker";
import DepartmentPicker from "./DepartmentPicker";
import { useSaveConfirmation } from "./useSaveConfirmation";

const editIcon = new URL("../../assets/profile/figma-edit.svg", import.meta.url).href;
const plusIcon = new URL("../../assets/profile/figma-plus.svg", import.meta.url).href;
const searchIcon = new URL("../../assets/profile/figma-search.svg", import.meta.url).href;

type FetchAsAdmin = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
type RoleFilter = "all" | StaffRole | "archived";
const accountsPath = "/api/admin/staff-accounts";
const accountsPerPage = 10;
const control = "admin-control";
const personnelName = (account: AdminAccount) => account.name.trim() || account.email.split("@")[0] || staffRoleLabel(account.role);
const accountInitials = (account: AdminAccount) =>
  personnelName(account)
    .split(/\s+/, 2)
    .map(part => Array.from(part)[0] ?? "")
    .join("")
    .toUpperCase() || "S";
const date = (value: string | null) =>
  value
    ? new Date(value).toLocaleString("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short" })
    : "Never signed in";

export default function AdminAccountsPanel({
  fetchAsAdmin,
  currentUserId,
  refreshKey = 0,
  departmentFacilities,
}: {
  fetchAsAdmin: FetchAsAdmin;
  currentUserId: string;
  refreshKey?: number;
  departmentFacilities?: readonly { name: string; code?: string }[];
}) {
  const [accounts, setAccounts] = useState<AdminAccount[]>([]);
  const [facilities, setFacilities] = useState<Array<{ id: string; name: string }>>([]);
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("all");
  const [facilityFilter, setFacilityFilter] = useState<"all" | string>("all");
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [form, setForm] = useState<{
    id: string | null;
    name: string;
    email: string;
    department: string;
    role: StaffRole;
    facilityIds: string[];
  } | null>(null);
  const [removingTarget, setRemovingTarget] = useState<AdminAccount | null>(null);
  const [removeConfirmEmail, setRemoveConfirmEmail] = useState("");
  const [removeError, setRemoveError] = useState("");
  const [openOptionsId, setOpenOptionsId] = useState<string | null>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const dialogHeading = useRef<HTMLHeadingElement>(null);
  const accountDialog = useRef<HTMLDialogElement>(null);
  const removeDialog = useRef<HTMLDialogElement>(null);
  const removeEmailInput = useRef<HTMLInputElement>(null);
  const { ask, confirmation } = useSaveConfirmation();

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void fetchAsAdmin(accountsPath, { signal: controller.signal, cache: "no-store" })
      .then(async response => {
        const body = await response.json();
        if (response.status === 403 && !controller.signal.aborted) setAccounts([]);
        if (!response.ok) throw new Error(body.message || "Staff accounts could not be loaded.");
        if (!controller.signal.aborted) {
          setAccounts(body.accounts);
          setFacilities(body.facilities ?? []);
          setPage(1);
        }
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) {
          setError(failure instanceof Error ? failure.message : "Staff accounts could not be loaded.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [fetchAsAdmin, revision, refreshKey]);

  const editingId = form?.id;
  const formOpen = form !== null;
  const removeOpen = removingTarget !== null;

  useEffect(() => {
    if (!formOpen) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = accountDialog.current;
    if (dialog && !dialog.open) dialog.showModal();
    if (editingId) dialogHeading.current?.focus();
    else nameInput.current?.focus();
    return () => {
      dialog?.close();
      if (previous?.isConnected) previous.focus();
    };
  }, [formOpen, editingId]);

  useEffect(() => {
    if (!removeOpen) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = removeDialog.current;
    if (dialog && !dialog.open) dialog.showModal();
    removeEmailInput.current?.focus();
    return () => {
      dialog?.close();
      if (previous?.isConnected) previous.focus();
    };
  }, [removeOpen]);

  useEffect(() => {
    if (!openOptionsId) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest(".admin-personnel-options")) return;
      setOpenOptionsId(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenOptionsId(null);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [openOptionsId]);

  const facilityNameById = useMemo(
    () => new Map(facilities.map(facility => [facility.id, facility.name])),
    [facilities],
  );

  const facilityOptions = useMemo(
    () => [...facilities].sort((a, b) => a.name.localeCompare(b.name)),
    [facilities],
  );

  const open = (account?: AdminAccount) => {
    if (account?.role === "admin" || account?.archived) return;
    setOpenOptionsId(null);
    setMessage("");
    setError("");
    setForm({
      id: account?.id || null,
      name: account ? personnelName(account) : "",
      email: account?.email || "",
      department: account?.department || "",
      role: account?.role ?? "admin",
      facilityIds: account?.facilityIds ?? [],
    });
  };

  const toggleArchiveAccount = async (target: AdminAccount) => {
    if (saving || target.id === currentUserId) return;
    const nextArchived = !target.archived;
    const targetName = personnelName(target);
    const confirmed = await ask(
      nextArchived
        ? `Archive ${targetName} (${target.email})? They will be blocked from signing in until restored.`
        : `Restore ${targetName} (${target.email}) and re-enable their sign-in access?`,
    );
    if (!confirmed) return;
    setError("");
    setMessage("");
    setSaving(true);
    try {
      const response = await fetchAsAdmin(
        `${accountsPath}/${encodeURIComponent(target.id)}/archive`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ archived: nextArchived }),
          cache: "no-store",
        },
      );
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || "The account could not be updated.");
      setAccounts(current => [...current.filter(item => item.id !== body.account.id), body.account]);
      if (nextArchived && form?.id === target.id) setForm(null);
      setMessage(
        nextArchived
          ? `${personnelName(body.account)} (${body.account.email}) was archived.`
          : `${personnelName(body.account)} (${body.account.email}) was restored.`,
      );
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The account could not be updated.");
    } finally {
      setSaving(false);
    }
  };

  const openRemovalDialog = (target: AdminAccount) => {
    if (saving || target.id === currentUserId || target.role === "admin") return;
    setError("");
    setMessage("");
    setRemoveError("");
    setRemoveConfirmEmail("");
    setRemovingTarget(target);
  };

  const confirmRemoveAccount = async (event: FormEvent) => {
    event.preventDefault();
    if (!removingTarget || saving) return;
    const parsed = parseAdminAccountRemovalInput(
      { confirmEmail: removeConfirmEmail },
      removingTarget.email,
    );
    if ("error" in parsed) {
      setRemoveError(parsed.error);
      return;
    }
    setSaving(true);
    setRemoveError("");
    try {
      const response = await fetchAsAdmin(
        `${accountsPath}/${encodeURIComponent(removingTarget.id)}`,
        {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(parsed.value),
          cache: "no-store",
        },
      );
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || "The account could not be removed.");
      setAccounts(current => current.filter(item => item.id !== body.removedId));
      if (form?.id === removingTarget.id) setForm(null);
      setMessage(`${personnelName(removingTarget)} (${removingTarget.email}) was permanently removed.`);
      setRemovingTarget(null);
      setRemoveConfirmEmail("");
    } catch (failure) {
      setRemoveError(failure instanceof Error ? failure.message : "The account could not be removed.");
    } finally {
      setSaving(false);
    }
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!form || saving) return;
    setError("");
    setMessage("");
    let input;
    const access = { role: form.role, facilityIds: form.facilityIds };
    try {
      input = form.id
        ? parseOfficerAccessUpdate(access)
        : parseAdminAccountInput({
            ...access,
            name: form.name,
            email: form.email,
            department: form.department,
          });
    } catch (failure) {
      setError((failure as Error).message);
      return;
    }
    if (form.id && !(await ask("Save these access changes for " + form.name + "?"))) return;
    setSaving(true);
    try {
      const response = await fetchAsAdmin(
        form.id ? `${accountsPath}/${encodeURIComponent(form.id)}` : accountsPath,
        {
          method: form.id ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
          cache: "no-store",
        },
      );
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || "The account could not be saved.");
      setAccounts(current => [...current.filter(item => item.id !== body.account.id), body.account]);
      setMessage(
        form.id
          ? "Officer access updated."
          : `Staff account created. A password setup link was emailed to ${body.account.email}.`,
      );
      setForm(null);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The account could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  const archivedCount = useMemo(
    () => accounts.filter(item => item.archived).length,
    [accounts],
  );
  const search = query.trim().toLowerCase();
  const filtered = accounts
    .filter(item => {
      if (roleFilter === "archived") {
        if (!item.archived) return false;
      } else if (roleFilter !== "all" && item.role !== roleFilter) {
        return false;
      }
      if (facilityFilter !== "all" && !item.facilityIds.includes(facilityFilter)) return false;
      if (!search) return true;
      return [item.name, item.email, item.workPhone, item.department, ...item.facilityIds.map(id => facilityNameById.get(id))]
        .some(value => value?.toLowerCase().includes(search));
    })
    .sort((a, b) => Number(a.archived) - Number(b.archived) || a.email.localeCompare(b.email));
  const hasActiveFilters = Boolean(search) || roleFilter !== "all" || facilityFilter !== "all";
  const pageCount = Math.max(1, Math.ceil(filtered.length / accountsPerPage));
  const currentPage = Math.min(page, pageCount);
  const start = (currentPage - 1) * accountsPerPage;
  const visibleAccounts = filtered.slice(start, start + accountsPerPage);

  function clearFilters() {
    setQuery("");
    setRoleFilter("all");
    setFacilityFilter("all");
    setPage(1);
  }

  return (
    <section className="admin-personnel-section flex min-w-0 flex-1 flex-col" aria-labelledby="admin-accounts-title">
      {confirmation}

      <header className="admin-personnel-header">
        <div className="admin-personnel-heading">
          <h2 id="admin-accounts-title" className="admin-personnel-title">
            Personnel directory
          </h2>
          <span className="admin-personnel-count">
            {loading ? "Loading…" : `${accounts.length} ${accounts.length === 1 ? "account" : "accounts"}`}
          </span>
        </div>

        <div className="admin-personnel-header-actions">
          <button
            type="button"
            className="admin-personnel-refresh-btn"
            disabled={loading || saving}
            onClick={() => setRevision(value => value + 1)}
          >
            <RefreshCw size={14} aria-hidden="true" />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            className="admin-personnel-new-btn"
            disabled={saving}
            onClick={() => open()}
          >
            <img src={plusIcon} alt="" aria-hidden="true" width={16} height={16} />
            <span>New account</span>
          </button>
        </div>
      </header>

      <div className="admin-personnel-toolbar">
        <label className="admin-personnel-search">
          <img src={searchIcon} alt="" aria-hidden="true" width={16} height={16} className="shrink-0" />
          <input
            className="admin-personnel-search-input"
            type="search"
            aria-label="Search personnel"
            placeholder="Search staff accounts…"
            value={query}
            onChange={event => {
              setQuery(event.target.value);
              setPage(1);
            }}
          />
        </label>

        <label className="admin-personnel-filter">
          <span className="admin-personnel-filter-prefix">Role</span>
          <select
            aria-label="Filter by role"
            className="admin-personnel-filter-select"
            value={roleFilter}
            onChange={event => {
              setRoleFilter(event.target.value as RoleFilter);
              setPage(1);
            }}
          >
            <option value="all">All Roles</option>
            <option value="admin">Admin</option>
            <option value="editor">Editor</option>
            <option value="gate_officer">Gate officer</option>
            <option value="lobby_officer">Lobby officer</option>
            <option value="archived">Archived ({archivedCount})</option>
          </select>
        </label>

        <label className="admin-personnel-filter">
          <span className="admin-personnel-filter-prefix">Facility</span>
          <select
            aria-label="Filter by facility"
            className="admin-personnel-filter-select"
            value={facilityFilter}
            onChange={event => {
              setFacilityFilter(event.target.value);
              setPage(1);
            }}
          >
            <option value="all">All Facilities</option>
            {facilityOptions.map(facility => (
              <option key={facility.id} value={facility.id}>
                {facility.name}
              </option>
            ))}
          </select>
        </label>

        <button
          type="button"
          aria-pressed={roleFilter === "archived"}
          className="admin-personnel-archived-filter"
          onClick={() => {
            setRoleFilter(current => (current === "archived" ? "all" : "archived"));
            setPage(1);
          }}
        >
          <Archive size={13} aria-hidden="true" />
          <span>Archived ({archivedCount})</span>
        </button>
      </div>

      {error && !form && !removingTarget && (
        <p role="alert" className="admin-personnel-alert admin-profile-feedback-error">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="admin-personnel-alert admin-profile-feedback-success">
          {message}
        </p>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        {form && (
          <dialog
            ref={accountDialog}
            aria-labelledby="admin-account-dialog-title"
            aria-modal="true"
            className="admin-personnel-dialog m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-xl backdrop:bg-slate-950/50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            onCancel={event => {
              event.preventDefault();
              if (!saving) setForm(null);
            }}
          >
            <form onSubmit={event => void save(event)} aria-label={form.id ? "Edit officer access" : "Create staff account"}>
              <div className="mb-4 flex items-center justify-between">
                <h2 ref={dialogHeading} id="admin-account-dialog-title" tabIndex={-1} className="text-lg font-bold">
                  {form.id ? "Edit officer access" : "New account"}
                </h2>
                <button
                  type="button"
                  className="flex size-11 items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                  disabled={saving}
                  aria-label="Close account form"
                  onClick={() => setForm(null)}
                >
                  <X size={17} />
                </button>
              </div>
              {error && (
                <p role="alert" className="mb-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-800 dark:bg-rose-950 dark:text-rose-200">
                  {error}
                </p>
              )}
              <fieldset disabled={saving} className="space-y-4">
                {form.id ? (
                  <div className="min-w-0 text-sm [overflow-wrap:anywhere]">
                    <p className="font-semibold">{form.name}</p>
                    <p className="admin-muted">{form.email}</p>
                  </div>
                ) : (
                  <>
                    <label className="block text-sm font-medium">
                      Name
                      <input
                        ref={nameInput}
                        className={`${control} mt-1 block w-full`}
                        autoComplete="name"
                        required
                        maxLength={100}
                        value={form.name}
                        onChange={event => setForm({ ...form, name: event.target.value })}
                      />
                    </label>
                    <label className="block text-sm font-medium">
                      Email
                      <input
                        className={`${control} mt-1 block w-full`}
                        type="email"
                        autoComplete="off"
                        required
                        maxLength={254}
                        value={form.email}
                        onChange={event => setForm({ ...form, email: event.target.value })}
                      />
                    </label>
                    <p className="admin-muted text-xs leading-5">
                      An invitation link will be emailed to this address so the staff member can set their own password.
                    </p>
                  </>
                )}
                <label className="block text-sm font-medium">
                  Role
                  <select
                    className={`${control} admin-profile-select mt-1 w-full`}
                    value={form.role}
                    onChange={event => {
                      const role = event.target.value as StaffRole;
                      const matching = facilities.filter(item => item.name === form.department);
                      setForm({ ...form, role, facilityIds: role === "lobby_officer" && matching.length === 1 ? [matching[0].id] : [] });
                    }}
                  >
                    {!form.id && <option value="admin">Admin — system and maps</option>}
                    <option value="editor">Editor — map builder and operations</option>
                    <option value="gate_officer">Gate officer — visitor operations</option>
                    <option value="lobby_officer">Lobby officer — assigned facility visitors</option>
                  </select>
                </label>
                {form.role === "lobby_officer" ? <div className="space-y-2">
                  <SearchablePicker label="Department" listLabel="Assignable departments" placeholder="Search departments"
                    clearLabel="Clear department" emptyMessage="No assignable departments match your search."
                    required value={form.facilityIds[0] || ""} options={facilityOptions.map(item => ({ key: item.id, name: item.name }))}
                    onChange={id => setForm({ ...form, facilityIds: id ? [id] : [], department: facilityNameById.get(id) || "" })} />
                  <p className="admin-muted text-xs leading-5">The lobby officer can view visitors assigned to this department.</p>
                  {form.facilityIds.length > 1 && <p className="admin-muted text-xs leading-5">This account has multiple assignments. Choosing a department replaces them with that department.</p>}
                  {!facilities.length && <p role="status" className="admin-muted text-xs leading-5">No assignable departments are available. Save a map with facilities, then refresh accounts.</p>}
                </div> : !form.id && <DepartmentPicker value={form.department} facilities={departmentFacilities}
                  onChange={department => setForm({ ...form, department })} />}
                <p className="text-xs leading-5 text-slate-600 dark:text-slate-300">
                  Admins have full access including staff accounts. Editors can also build maps. Gate and lobby officers access Visitor Map, Visitor arrivals, Analytics, and GPS Simulator.
                </p>
                <button className="admin-profile-save-btn w-full justify-center" type="submit">
                  {saving ? "Saving…" : form.id ? "Save access" : "Create account"}
                </button>
              </fieldset>
            </form>
          </dialog>
        )}

        {removingTarget && (
          <dialog
            ref={removeDialog}
            aria-labelledby="admin-remove-dialog-title"
            aria-modal="true"
            className="admin-personnel-dialog m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl border border-rose-200 bg-white p-6 text-slate-900 shadow-xl backdrop:bg-slate-950/50 dark:border-rose-900/60 dark:bg-slate-900 dark:text-slate-100"
            onCancel={event => {
              event.preventDefault();
              if (!saving) setRemovingTarget(null);
            }}
          >
            <form onSubmit={event => void confirmRemoveAccount(event)} aria-label="Remove staff account">
              <div className="mb-4 flex items-center justify-between gap-2">
                <h2 id="admin-remove-dialog-title" className="text-lg font-bold text-rose-700 dark:text-rose-300">
                  Remove staff account
                </h2>
                <button
                  type="button"
                  className="flex size-11 items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                  disabled={saving}
                  aria-label="Close removal dialog"
                  onClick={() => setRemovingTarget(null)}
                >
                  <X size={17} />
                </button>
              </div>
              {removeError && (
                <p role="alert" className="mb-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-800 dark:bg-rose-950 dark:text-rose-200">
                  {removeError}
                </p>
              )}
              <div className="space-y-4">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-sm dark:border-slate-700 dark:bg-slate-800/60">
                  <p className="font-semibold [overflow-wrap:anywhere]">{personnelName(removingTarget)}</p>
                  <p className="admin-muted mt-0.5 [overflow-wrap:anywhere]">{removingTarget.email}</p>
                  <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">
                    {staffRoleLabel(removingTarget.role)}
                    {removingTarget.department ? ` · ${removingTarget.department}` : ""}
                  </p>
                </div>
                <p className="rounded-xl border border-rose-200 bg-rose-50/70 p-3 text-xs leading-5 text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-200">
                  Permanent removal deletes this officer account and revokes all access immediately. If you only need to suspend sign-in temporarily, use <strong>Archive</strong> instead.
                </p>
                <label className="block text-sm font-medium">
                  Type <span className="font-semibold [overflow-wrap:anywhere]">{removingTarget.email}</span> to confirm
                  <input
                    ref={removeEmailInput}
                    className={`${control} mt-1.5 block w-full`}
                    type="email"
                    aria-label="Confirm account email"
                    autoComplete="off"
                    required
                    disabled={saving}
                    placeholder={removingTarget.email}
                    value={removeConfirmEmail}
                    onChange={event => {
                      setRemoveConfirmEmail(event.target.value);
                      if (removeError) setRemoveError("");
                    }}
                  />
                </label>
                <div className="flex flex-wrap justify-end gap-2 pt-1">
                  <button
                    type="button"
                    className="admin-profile-secondary-btn"
                    disabled={saving}
                    onClick={() => setRemovingTarget(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="admin-personnel-danger-submit"
                    disabled={
                      saving ||
                      removeConfirmEmail.trim().toLowerCase() !== removingTarget.email.toLowerCase()
                    }
                  >
                    {saving ? "Removing…" : "Permanently remove account"}
                  </button>
                </div>
              </div>
            </form>
          </dialog>
        )}

        <div
          className="admin-personnel-table-wrap min-w-0 flex-1 overflow-x-auto"
          role="region"
          aria-label="Personnel table"
          tabIndex={0}
          aria-busy={loading}
        >
          <table className="admin-personnel-table w-full min-w-[1000px] text-left">
            <caption className="admin-personnel-caption">
              {loading
                ? "Loading personnel…"
                : `${filtered.length} of ${accounts.length} personnel · Times shown in Philippine time`}
            </caption>
            <thead className="admin-table-head">
              <tr>
                <th scope="col">Personnel</th>
                <th scope="col">Email</th>
                <th scope="col">Department</th>
                <th scope="col">Access type</th>
                <th scope="col">Phone Contact</th>
                <th scope="col">Last sign-in</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {visibleAccounts.map((item, index) => {
                const assignedFacilities =
                  item.role === "lobby_officer"
                    ? item.facilityIds
                        .map(id => facilityNameById.get(id))
                        .filter((value): value is string => Boolean(value))
                    : [];
                const rowClassName =
                  item.id === currentUserId
                    ? "admin-personnel-self-row"
                    : item.archived
                      ? "admin-personnel-archived-row"
                      : undefined;
                const optionsOpen = openOptionsId === item.id;
                const placeMenuTop = visibleAccounts.length > 1 && index >= visibleAccounts.length - 1;
                return (
                  <tr key={item.id} className={rowClassName}>
                    <td>
                      <div className="admin-personnel-person">
                        <span className="admin-personnel-avatar" data-role={item.role} aria-hidden="true">
                          {accountInitials(item)}
                        </span>
                        <span className="admin-personnel-name [overflow-wrap:anywhere]">{personnelName(item)}</span>
                      </div>
                    </td>
                    <td className="admin-personnel-email [overflow-wrap:anywhere]">{item.email || "Not set"}</td>
                    <td className="min-w-40 max-w-64 [overflow-wrap:anywhere]">{item.department || assignedFacilities.join(", ") || "Not set"}</td>
                    <td>
                      <div className="admin-personnel-access">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="admin-role-badge" data-role={item.role}>
                            {staffRoleLabel(item.role)}
                          </span>
                          {item.archived && (
                            <span className="admin-account-state-pill" data-state="archived">
                              Archived
                            </span>
                          )}
                        </div>
                        {assignedFacilities.length > 0 && (
                          <span className="admin-personnel-facilities [overflow-wrap:anywhere]">
                            {assignedFacilities.join(", ")}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="admin-personnel-phone [overflow-wrap:anywhere]">{item.workPhone || "Not set"}</td>
                    <td className="admin-personnel-signin">{date(item.lastSignInAt)}</td>
                    <td>
                      {item.id === currentUserId ? (
                        <span className="admin-account-state-pill" data-state="self">
                          Your account
                        </span>
                      ) : (
                        <div className="admin-personnel-options">
                          <button
                            type="button"
                            className="admin-personnel-options-btn"
                            aria-haspopup="menu"
                            aria-expanded={optionsOpen}
                            aria-label={`Options for ${personnelName(item)}`}
                            disabled={saving}
                            onClick={() => setOpenOptionsId(current => (current === item.id ? null : item.id))}
                          >
                            <span>Options</span>
                            <ChevronDown size={12} aria-hidden="true" />
                          </button>
                          {optionsOpen && (
                            <div
                              role="menu"
                              aria-label={`Actions for ${personnelName(item)}`}
                              data-placement={placeMenuTop ? "top" : "bottom"}
                              className="admin-personnel-options-menu"
                            >
                              {item.role !== "admin" && !item.archived && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  className="admin-personnel-options-item"
                                  aria-label={`Edit access for ${personnelName(item)}`}
                                  onClick={() => {
                                    setOpenOptionsId(null);
                                    open(item);
                                  }}
                                >
                                  <img src={editIcon} alt="" aria-hidden="true" width={12} height={12} />
                                  <span>Edit access</span>
                                </button>
                              )}
                              <button
                                type="button"
                                role="menuitem"
                                className="admin-personnel-options-item"
                                aria-label={`${item.archived ? "Restore" : "Archive"} ${personnelName(item)}`}
                                onClick={() => {
                                  setOpenOptionsId(null);
                                  void toggleArchiveAccount(item);
                                }}
                              >
                                {item.archived ? <ArchiveRestore size={13} aria-hidden="true" /> : <Archive size={13} aria-hidden="true" />}
                                <span>{item.archived ? "Restore account" : "Archive account"}</span>
                              </button>
                              {item.role !== "admin" && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  className="admin-personnel-options-item admin-personnel-options-item-danger"
                                  aria-label={`Remove ${personnelName(item)}`}
                                  onClick={() => {
                                    setOpenOptionsId(null);
                                    openRemovalDialog(item);
                                  }}
                                >
                                  <Trash2 size={13} aria-hidden="true" />
                                  <span>Remove account</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {!loading && !filtered.length && (
            <div role="status" className="admin-personnel-empty">
              <p>
                {error
                  ? "Refresh to retry loading personnel."
                  : hasActiveFilters
                    ? "No personnel match the active filters."
                    : "No personnel found."}
              </p>
              {hasActiveFilters && !error && (
                <button type="button" className="admin-profile-secondary-btn mt-2" onClick={clearFilters}>
                  Clear filters
                </button>
              )}
            </div>
          )}
        </div>

        {!loading && pageCount > 1 && (
          <nav aria-label="Personnel pagination" className="admin-personnel-pagination">
            <p className="admin-muted text-xs" aria-live="polite">
              {start + 1}–{start + visibleAccounts.length} of {filtered.length} · Page {currentPage} of {pageCount}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                className="admin-profile-secondary-btn"
                disabled={currentPage === 1}
                onClick={() => setPage(currentPage - 1)}
              >
                Previous
              </button>
              <button
                type="button"
                className="admin-profile-secondary-btn"
                disabled={currentPage === pageCount}
                onClick={() => setPage(currentPage + 1)}
              >
                Next
              </button>
            </div>
          </nav>
        )}
      </div>
    </section>
  );
}
