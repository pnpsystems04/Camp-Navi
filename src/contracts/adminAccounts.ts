import type { StaffRole } from "./staffAccess";
import { isCampusPhoneNumber } from "../features/navigation/contactPhone";

export function readPhoneContact(value: unknown): string {
  const phone = typeof value === "string" ? value.trim() : "";
  const phoneDigits = phone.replace(/[(). -]/g, "");
  return phone.length <= 40 && !/[\u0000-\u001f\u007f]/.test(phone)
    && (isCampusPhoneNumber(phone) || /^\+?\d{7,15}$/.test(phoneDigits)) ? phone : "";
}

const DEMO_SIGN_IN_EMAILS: Record<string, string> = {
  superadmindemo: "superadmindemo@campnavi.local",
  demolobby: "demolobby@campnavi.local",
  demogate: "demogate@campnavi.local",
  demoeditor: "demoeditor@campnavi.local",
};

export function adminSignInEmail(value: string): string {
  const login = value.trim();
  return DEMO_SIGN_IN_EMAILS[login.toLowerCase()] ?? login;
}

export interface StaffAccountSummary {
  id: string;
  email: string;
  name: string;
  department: string;
  role: StaffRole;
  workPhone: string;
}

export interface AdminAccount extends StaffAccountSummary {
  facilityIds: string[];
  createdAt: string;
  lastSignInAt: string | null;
  archived: boolean;
}

export interface AdminAccountInput {
  email: string;
  name: string;
  department?: string;
  role: StaffRole;
  facilityIds: string[];
}

function readAccountFields(value: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Enter the account details.");
  const input = value as Record<string, unknown>;
  if (Object.keys(input).some(key => !allowed.includes(key))) throw new Error("Unsupported account fields.");
  return input;
}

function readFacilityIds(value: unknown, role: StaffRole): string[] {
  const ids = value ?? [];
  if (!Array.isArray(ids) || ids.length > 50 || !ids.every(id => typeof id === "string" && /^(?:[a-zA-Z0-9_-]{1,100}|legacy:[1-9][0-9]{0,15})$/.test(id)) || new Set(ids).size !== ids.length) throw new Error("Choose valid facilities without duplicates.");
  if (role === "lobby_officer" && !ids.length) throw new Error("Assign at least one facility to this lobby officer.");
  if (role !== "lobby_officer" && ids.length) throw new Error("Facility assignments apply to lobby officers only.");
  return ids;
}

export function parseAdminAccountInput(value: unknown): AdminAccountInput {
  const input = readAccountFields(value, ["email", "name", "department", "role", "facilityIds"]);
  const role = input.role ?? "admin";
  if (role !== "admin" && role !== "editor" && role !== "gate_officer" && role !== "lobby_officer") throw new Error("Choose an admin, editor, gate officer, or lobby officer role.");
  const facilityIds = readFacilityIds(input.facilityIds, role);
  if (typeof input.email !== "string" || input.email.trim().length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) throw new Error("Enter a valid email address.");
  const email = input.email.trim().toLowerCase();
  if (email.endsWith(".local")) throw new Error("Enter a real email address that can receive the password setup link.");
  if (typeof input.name !== "string" || !input.name.trim() || input.name.trim().length > 100 || /[\u0000-\u001f\u007f]/.test(input.name)) throw new Error("Enter a name with 1–100 characters.");
  const department = input.department === undefined ? "" : input.department;
  if (typeof department !== "string" || department.trim().length > 200 || /[\u0000-\u001f\u007f]/.test(department)) {
    throw new Error("Choose a valid department of up to 200 characters.");
  }
  return { email, name: input.name.trim(), role, facilityIds,
    ...(department.trim() ? { department: department.trim() } : {}) };
}

export function parseOfficerAccessUpdate(value: unknown) {
  const input = readAccountFields(value, ["role", "facilityIds"]);
  const { role } = input;
  if (role !== "editor" && role !== "gate_officer" && role !== "lobby_officer") throw new Error("Choose an editor, gate officer, or lobby officer role.");
  return { role, facilityIds: readFacilityIds(input.facilityIds, role) };
}

export interface AdminAccountArchiveInput {
  archived: boolean;
}

export interface AdminAccountRemovalInput {
  confirmEmail: string;
}

export type AdminAccountParseResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: "INVALID_ACCOUNT_INPUT" | "CONFIRMATION_MISMATCH"; error: string };

export function parseAdminAccountArchiveInput(
  body: unknown,
): AdminAccountParseResult<AdminAccountArchiveInput> {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return {
      ok: false,
      code: "INVALID_ACCOUNT_INPUT",
      error: "Choose whether to archive or restore this account.",
    };
  }
  const input = body as Record<string, unknown>;
  if (Object.keys(input).some(key => key !== "archived") || typeof input.archived !== "boolean") {
    return {
      ok: false,
      code: "INVALID_ACCOUNT_INPUT",
      error: "Choose whether to archive or restore this account.",
    };
  }
  return { ok: true, value: { archived: input.archived } };
}

export function parseAdminAccountRemovalInput(
  body: unknown,
  expectedEmail: string,
): AdminAccountParseResult<AdminAccountRemovalInput> {
  const normalizedExpected = adminSignInEmail(expectedEmail).toLowerCase();
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return {
      ok: false,
      code: "CONFIRMATION_MISMATCH",
      error: "Type the account's exact email address to confirm permanent removal.",
    };
  }
  const input = body as Record<string, unknown>;
  if (Object.keys(input).some(key => key !== "confirmEmail") || typeof input.confirmEmail !== "string") {
    return {
      ok: false,
      code: "CONFIRMATION_MISMATCH",
      error: "Type the account's exact email address to confirm permanent removal.",
    };
  }
  const normalizedConfirm = adminSignInEmail(input.confirmEmail).toLowerCase();
  if (!normalizedExpected || !normalizedConfirm || normalizedConfirm !== normalizedExpected) {
    return {
      ok: false,
      code: "CONFIRMATION_MISMATCH",
      error: "Type the account's exact email address to confirm permanent removal.",
    };
  }
  return { ok: true, value: { confirmEmail: normalizedConfirm } };
}
