import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Archive,
  Check,
  Loader2,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Save,
  X,
} from "lucide-react";
import { supabase } from "../../lib/supabase";
import { isCampusPhoneNumber } from "../../features/navigation/contactPhone";

interface LobbyContactsPanelProps {
  onClose: () => void;
  canManage?: boolean;
}

interface LobbyContact {
  id: number;
  office_name: string;
  phone_number: string;
  display_order: number;
  is_active: boolean;
}

const lobbyContactColumns =
  "id, office_name, phone_number, display_order, is_active";

function errorMessage(error: { message?: string } | null, fallback: string) {
  return error?.message || fallback;
}

export default function LobbyContactsPanel({ onClose, canManage = true }: LobbyContactsPanelProps) {
  const [contacts, setContacts] = useState<LobbyContact[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [busyContactId, setBusyContactId] = useState<number | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [editingContactId, setEditingContactId] = useState<number | null>(null);
  const [officeName, setOfficeName] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [displayOrder, setDisplayOrder] = useState("");
  const [isManageMode, setIsManageMode] = useState(false);

  const nextDisplayOrder = useMemo(
    () => contacts.reduce((highest, contact) => Math.max(highest, contact.display_order), 0) + 1,
    [contacts],
  );

  const loadContacts = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);

    const { data, error } = await supabase
      .from("lobby_contacts")
      .select(lobbyContactColumns)
      .eq("is_active", true)
      .order("display_order")
      .order("office_name");

    if (error) {
      setContacts([]);
      setLoadError(errorMessage(error, "Unable to load lobby contacts."));
    } else {
      setContacts((data as LobbyContact[] | null) ?? []);
    }

    setIsLoading(false);
  }, []);

  useEffect(() => {
    void loadContacts();
  }, [loadContacts]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const resetForm = () => {
    setEditingContactId(null);
    setOfficeName("");
    setPhoneNumber("");
    setDisplayOrder("");
    setFormError(null);
  };

  const toggleManageMode = () => {
    if (isManageMode) resetForm();
    setIsManageMode((isActive) => !isActive);
  };

  const startEditing = (contact: LobbyContact) => {
    setIsManageMode(true);
    setEditingContactId(contact.id);
    setOfficeName(contact.office_name);
    setPhoneNumber(contact.phone_number);
    setDisplayOrder(String(contact.display_order));
    setFormError(null);
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const normalizedOfficeName = officeName.trim();
    const normalizedPhoneNumber = phoneNumber.trim();
    const orderValue = displayOrder.trim() === "" ? nextDisplayOrder : Number(displayOrder);

    if (!normalizedOfficeName || !normalizedPhoneNumber) {
      setFormError("Enter both the lobby name and its landline number.");
      return;
    }

    if (!isCampusPhoneNumber(normalizedPhoneNumber)) {
      setFormError("Enter a landline such as 02 8723-0401 local 123, or a 3–6 digit local extension.");
      return;
    }

    if (!Number.isInteger(orderValue) || orderValue < 0) {
      setFormError("Display order must be a whole number of zero or greater.");
      return;
    }

    setIsSaving(true);
    setFormError(null);

    const result = editingContactId === null
      ? await supabase.from("lobby_contacts").insert({
          office_name: normalizedOfficeName,
          phone_number: normalizedPhoneNumber,
          display_order: orderValue,
          is_active: true,
        })
      : await supabase
          .from("lobby_contacts")
          .update({
            office_name: normalizedOfficeName,
            phone_number: normalizedPhoneNumber,
            display_order: orderValue,
            updated_at: new Date().toISOString(),
          })
          .eq("id", editingContactId);

    if (result.error) {
      setFormError(errorMessage(result.error, "Unable to save this lobby contact."));
    } else {
      resetForm();
      await loadContacts();
    }

    setIsSaving(false);
  };

  const handleDeactivate = async (contact: LobbyContact) => {
    if (!window.confirm(`Hide ${contact.office_name} from the Lobby list?`)) return;

    setBusyContactId(contact.id);
    setLoadError(null);

    const { error } = await supabase
      .from("lobby_contacts")
      .update({
        is_active: false,
        updated_at: new Date().toISOString(),
      })
      .eq("id", contact.id);

    if (error) {
      setLoadError(errorMessage(error, "Unable to hide this lobby contact."));
    } else {
      if (editingContactId === contact.id) resetForm();
      await loadContacts();
    }

    setBusyContactId(null);
  };

  return (
    <div
      className="fixed inset-0 z-[1200] flex items-center justify-center bg-slate-950/45 p-3 backdrop-blur-[2px] sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      role="presentation"
    >
      <section
        className="flex max-h-[calc(100vh-1.5rem)] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900 sm:max-h-[calc(100vh-3rem)]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="lobby_contacts_title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-4 py-4 dark:border-slate-800 sm:px-5">
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-100 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300">
              <Phone size={19} />
            </div>
            <div className="min-w-0">
              <h2 id="lobby_contacts_title" className="text-base font-black text-slate-900 dark:text-slate-100 sm:text-lg">
                Lobby Contacts
              </h2>
              <p className="mt-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 sm:text-xs">
                Manage the call numbers shown to administrators.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            aria-label="Close Lobby Contacts"
          >
            <X size={18} />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:space-y-5 sm:p-5">
          <section className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-700 dark:bg-slate-950/40 sm:p-4">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-xs font-black uppercase tracking-wide text-slate-700 dark:text-slate-200">
                  Active lobby numbers
                </h3>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  {contacts.length} {contacts.length === 1 ? "contact" : "contacts"} available
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void loadContacts()}
                  disabled={isLoading}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-bold text-slate-600 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <RefreshCw size={13} className={isLoading ? "animate-spin" : ""} />
                  Refresh
                </button>
{canManage &&                 <button
                  type="button"
                  onClick={toggleManageMode}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 text-[11px] font-extrabold text-indigo-700 transition-colors hover:bg-indigo-100 dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-950"
                >
                  {isManageMode ? <Check size={13} /> : <Pencil size={13} />}
                  {isManageMode ? "Done" : "Edit"}
                </button>}
              </div>
            </div>

            {loadError && (
              <div className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-[11px] font-semibold text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300">
                {loadError}
              </div>
            )}

            {isLoading ? (
              <div className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 px-3 py-8 text-xs font-semibold text-slate-500 dark:border-slate-700 dark:text-slate-400">
                <Loader2 size={15} className="animate-spin" />
                Loading lobby contacts…
              </div>
            ) : contacts.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-300 px-3 py-8 text-center text-xs font-semibold text-slate-500 dark:border-slate-700 dark:text-slate-400">
                No active lobby contacts yet. Select Edit to add the first number.
              </div>
            ) : (
              <div className="space-y-2">
                {contacts.map((contact) => (
                  <div
                    key={contact.id}
                    className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white px-3 py-3 dark:border-slate-700 dark:bg-slate-900 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Phone size={15} className="shrink-0 text-indigo-600 dark:text-indigo-400" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-extrabold text-slate-800 dark:text-slate-100">
                          {contact.office_name}
                        </p>
                        <p className="truncate text-xs font-medium text-slate-500 dark:text-slate-400">
                          {contact.phone_number}
                        </p>
                      </div>
                    </div>
                    {isManageMode && (
                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          onClick={() => startEditing(contact)}
                          className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-[11px] font-bold text-slate-600 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          <Pencil size={13} />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeactivate(contact)}
                          disabled={busyContactId === contact.id}
                          className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-rose-200 px-2.5 text-[11px] font-bold text-rose-700 transition-colors hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-rose-900 dark:text-rose-300 dark:hover:bg-rose-950/50"
                        >
                          {busyContactId === contact.id ? <Loader2 size={13} className="animate-spin" /> : <Archive size={13} />}
                          Hide
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {isManageMode && <form
            onSubmit={(event) => void handleSubmit(event)}
            className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3.5 dark:border-indigo-900 dark:bg-indigo-950/30 sm:p-4"
          >
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <h3 className="text-xs font-black uppercase tracking-wide text-indigo-900 dark:text-indigo-200">
                  {editingContactId === null ? "Add a lobby number" : "Edit lobby number"}
                </h3>
                <p className="mt-1 text-[11px] text-indigo-700/80 dark:text-indigo-300/80">
                  Save the name and landline number used by the lobby.
                </p>
              </div>
              {editingContactId !== null && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="inline-flex min-h-8 items-center gap-1 rounded-lg px-2 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100 dark:text-indigo-300 dark:hover:bg-indigo-950/70"
                >
                  <X size={13} />
                  Cancel edit
                </button>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-[1fr_1.2fr_6.5rem]">
              <label className="block">
                <span className="mb-1.5 block text-[11px] font-bold text-slate-700 dark:text-slate-300">Lobby name</span>
                <input
                  value={officeName}
                  onChange={(event) => setOfficeName(event.target.value)}
                  placeholder="ITMS"
                  className="min-h-10 w-full rounded-lg border border-indigo-200 bg-white px-3 text-xs font-semibold text-slate-800 outline-none ring-indigo-500 placeholder:text-slate-400 focus:ring-2 dark:border-indigo-900 dark:bg-slate-900 dark:text-slate-100"
                  maxLength={120}
                />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-[11px] font-bold text-slate-700 dark:text-slate-300">Landline number</span>
                <input
                  value={phoneNumber}
                  onChange={(event) => setPhoneNumber(event.target.value)}
                  placeholder="02 8723-0401 local 123"
                  className="min-h-10 w-full rounded-lg border border-indigo-200 bg-white px-3 text-xs font-semibold text-slate-800 outline-none ring-indigo-500 placeholder:text-slate-400 focus:ring-2 dark:border-indigo-900 dark:bg-slate-900 dark:text-slate-100"
                  inputMode="tel"
                  maxLength={80}
                />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-[11px] font-bold text-slate-700 dark:text-slate-300">Order</span>
                <input
                  value={displayOrder}
                  onChange={(event) => setDisplayOrder(event.target.value)}
                  placeholder={String(nextDisplayOrder)}
                  className="min-h-10 w-full rounded-lg border border-indigo-200 bg-white px-3 text-xs font-semibold text-slate-800 outline-none ring-indigo-500 placeholder:text-slate-400 focus:ring-2 dark:border-indigo-900 dark:bg-slate-900 dark:text-slate-100"
                  inputMode="numeric"
                  min={0}
                  step={1}
                  type="number"
                />
              </label>
            </div>

            {formError && (
              <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-semibold text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300">
                {formError}
              </p>
            )}

            <button
              type="submit"
              disabled={isSaving}
              className="mt-3 inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-3 text-xs font-extrabold text-white transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSaving ? <Loader2 size={15} className="animate-spin" /> : editingContactId === null ? <Plus size={15} /> : <Save size={15} />}
              {isSaving ? "Saving…" : editingContactId === null ? "Add lobby number" : "Save changes"}
            </button>
          </form>}
        </div>

      </section>
    </div>
  );
}
