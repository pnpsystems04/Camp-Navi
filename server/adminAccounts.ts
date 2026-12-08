import type { Express } from "express";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { requireAdmin, type AuthenticatedRequest } from "./auth";
import {
  parseAdminAccountArchiveInput,
  parseAdminAccountInput,
  parseAdminAccountRemovalInput,
  parseOfficerAccessUpdate,
  readPhoneContact,
  type AdminAccount,
  type StaffAccountSummary,
} from "../src/contracts/adminAccounts";
import { getDirectoryStaffRole, isStaffUserArchived, type StaffRole } from "../src/contracts/staffAccess";
import { isUuid } from "./operationErrors";
import type { ServerLogger } from "./logging";

class InvalidFacilities extends Error {}

function staffAccountSummary(user: User): StaffAccountSummary {
  return {
    id: user.id,
    email: user.email || "",
    name: typeof user.user_metadata?.full_name === "string" ? user.user_metadata.full_name : "",
    department: typeof user.user_metadata?.department === "string" ? user.user_metadata.department.trim() : "",
    role: getDirectoryStaffRole(user)!,
    workPhone: readPhoneContact(user.user_metadata?.work_phone),
  };
}

function account(user: User): AdminAccount {
  return {
    ...staffAccountSummary(user),
    facilityIds: Array.isArray(user.app_metadata?.facility_ids)
      ? user.app_metadata.facility_ids.filter((id: unknown): id is string => typeof id === "string")
      : [],
    createdAt: user.created_at,
    lastSignInAt: user.last_sign_in_at || null,
    archived: isStaffUserArchived(user),
  };
}

async function findStaffUser(
  client: Pick<SupabaseClient, "auth">,
  id: string,
): Promise<{ user: User; role: StaffRole } | null> {
  const { data, error } = await client.auth.admin.getUserById(id);
  if (error || !data.user) return null;
  const role = getDirectoryStaffRole(data.user);
  if (!role) return null;
  return { user: data.user, role };
}

export function registerAdminAccountRoutes(app: Express, client: Pick<SupabaseClient, "auth"> & Partial<Pick<SupabaseClient, "rpc">>, logger: ServerLogger): void {
  async function listStaffAccounts(): Promise<AdminAccount[]> {
    const accounts: AdminAccount[] = [];
    const perPage = 1000;
    for (let page = 1; ; page++) {
      const { data, error } = await client.auth.admin.listUsers({ page, perPage });
      if (error) throw error;
      accounts.push(...data.users.filter(user => getDirectoryStaffRole(user) !== null).map(account));
      if (data.users.length < perPage) return accounts;
    }
  }
  async function validateFacilities(ids: string[]) {
    if (!ids.length) return;
    if (!client.rpc) throw new Error("Facility directory unavailable");
    const { data, error } = await client.rpc("staff_facilities_v1");
    if (error || !Array.isArray(data)) throw new Error("Facility directory unavailable");
    if (ids.some(id => !data.some((item: { id: string }) => item.id === id))) throw new InvalidFacilities("The assigned facility is unavailable. Refresh the facility list.");
    if (ids.length === 1) {
      const name = data.find((item: { id: string }) => item.id === ids[0])?.name;
      if (typeof name !== "string" || !name.trim() || name.trim().length > 200 || /[\u0000-\u001f\u007f]/.test(name)) {
        throw new InvalidFacilities("The selected department is unavailable. Refresh the department list.");
      }
      return name.trim();
    }
  }

  const path = "/api/admin/staff-accounts";
  app.use(path, requireAdmin(client), (_request, response, next) => {
    response.setHeader("Cache-Control", "no-store");
    next();
  });

  app.get(path, async (_request, response) => {
    try {
      const accounts = await listStaffAccounts();
      const directory = client.rpc ? await client.rpc("staff_facilities_v1") : { data: [], error: null };
      if (directory.error) throw directory.error;
      return response.json({ accounts, facilities: directory.data ?? [] });
    } catch {
      logger.error("admin_accounts_load_failed");
      return response.status(503).json({ code: "ACCOUNTS_UNAVAILABLE", message: "Staff accounts could not be loaded. Try again." });
    }
  });

  app.post(path, async (request: AuthenticatedRequest, response) => {
    let input;
    try { input = parseAdminAccountInput(request.body); }
    catch (error) { return response.status(400).json({ code: "INVALID_REQUEST", message: (error as Error).message }); }
    try {
      const department = await validateFacilities(input.facilityIds) ?? input.department;
      const origin = request.get("origin");
      const redirectTo = origin && /^https?:\/\//i.test(origin) ? `${origin.replace(/\/$/, "")}/` : undefined;
      const userMetadata = { full_name: input.name, ...(department ? { department } : {}) };
      const { data: invited, error: inviteError } = await client.auth.admin.inviteUserByEmail(input.email, {
        data: userMetadata,
        ...(redirectTo ? { redirectTo } : {}),
      });
      if (inviteError) {
        if (inviteError.code === "email_exists" || inviteError.code === "user_already_exists") return response.status(409).json({ code: "ACCOUNT_EXISTS", message: "This email already has an account. Choose a different email." });
        throw inviteError;
      }
      if (!invited.user) throw new Error("Missing created account");
      const { data, error } = await client.auth.admin.updateUserById(invited.user.id, {
        app_metadata: { ...invited.user.app_metadata, role: input.role, facility_ids: input.facilityIds },
        user_metadata: { ...invited.user.user_metadata, ...userMetadata },
      });
      if (error || !data.user) {
        await client.auth.admin.deleteUser(invited.user.id).catch(() => undefined);
        throw error ?? new Error("Missing created account");
      }
      logger.info("admin_account_created", { actorId: request.auth?.user.id, accountId: data.user.id });
      return response.status(201).json({ account: account(data.user) });
    } catch (error) {
      if (error instanceof InvalidFacilities) return response.status(400).json({ code: "INVALID_FACILITY", message: error.message });
      logger.error("admin_account_create_failed");
      return response.status(503).json({ code: "ACCOUNT_SAVE_FAILED", message: "The account could not be confirmed. Refresh the list before trying again." });
    }
  });

  app.patch(`${path}/:id`, async (request: AuthenticatedRequest, response) => {
    if (!isUuid(request.params.id)) return response.status(400).json({ code: "INVALID_REQUEST", message: "Invalid account ID." });
    let input;
    try { input = parseOfficerAccessUpdate(request.body); }
    catch (error) { return response.status(400).json({ code: "INVALID_REQUEST", message: (error as Error).message }); }
    try {
      const { data: target, error: lookupError } = await client.auth.admin.getUserById(request.params.id);
      if (lookupError || !target.user) return response.status(404).json({ code: "ACCOUNT_NOT_FOUND", message: "This admin account is unavailable. Refresh the list." });
      const targetRole = getDirectoryStaffRole(target.user);
      if (targetRole !== "editor" && targetRole !== "gate_officer" && targetRole !== "lobby_officer") return response.status(403).json({ code: "ACCOUNT_PROTECTED", message: "Only editor, gate officer, and lobby officer access can be edited here." });
      if (isStaffUserArchived(target.user)) return response.status(409).json({ code: "ACCOUNT_ARCHIVED", message: "Restore this archived account before editing its access." });
      const department = await validateFacilities(input.facilityIds);
      const { data, error } = await client.auth.admin.updateUserById(target.user.id, {
        app_metadata: { ...target.user.app_metadata, role: input.role, facility_ids: input.facilityIds },
        ...(department ? { user_metadata: { ...target.user.user_metadata, department } } : {}),
      });
      if (error) throw error;
      if (!data.user) throw new Error("Missing saved account");
      logger.info("admin_account_updated", { actorId: request.auth?.user.id, accountId: data.user.id });
      return response.json({ account: account(data.user) });
    } catch (error) {
      if (error instanceof InvalidFacilities) return response.status(400).json({ code: "INVALID_FACILITY", message: error.message });
      logger.error("admin_account_update_failed");
      return response.status(503).json({ code: "ACCOUNT_SAVE_FAILED", message: "The account could not be confirmed. Refresh the list before trying again." });
    }
  });

  app.patch(`${path}/:id/archive`, async (request: AuthenticatedRequest, response) => {
    if (!isUuid(request.params.id)) return response.status(400).json({ code: "INVALID_REQUEST", message: "Invalid account ID." });
    const parsed = parseAdminAccountArchiveInput(request.body);
    if ("error" in parsed) return response.status(400).json({ code: parsed.code, message: parsed.error });
    try {
      const target = await findStaffUser(client, request.params.id);
      if (!target) return response.status(404).json({ code: "ACCOUNT_NOT_FOUND", message: "This staff account is unavailable. Refresh the list." });
      if (target.user.id === request.auth?.user.id) {
        return response.status(403).json({ code: "ACCOUNT_PROTECTED", message: "You cannot archive or restore your own account." });
      }
      const { data, error } = await client.auth.admin.updateUserById(target.user.id, {
        ban_duration: parsed.value.archived ? "876000h" : "none",
        app_metadata: { ...target.user.app_metadata, role: target.role, archived: parsed.value.archived },
      });
      if (error) throw error;
      if (!data.user) throw new Error("Missing saved account");
      logger.info(parsed.value.archived ? "admin_account_archived" : "admin_account_restored", {
        actorId: request.auth?.user.id,
        accountId: data.user.id,
      });
      return response.json({ account: account(data.user) });
    } catch {
      logger.error("admin_account_archive_failed");
      return response.status(503).json({ code: "ACCOUNT_SAVE_FAILED", message: "The account could not be updated. Refresh the list before trying again." });
    }
  });

  app.delete(`${path}/:id`, async (request: AuthenticatedRequest, response) => {
    if (!isUuid(request.params.id)) return response.status(400).json({ code: "INVALID_REQUEST", message: "Invalid account ID." });
    try {
      const target = await findStaffUser(client, request.params.id);
      if (!target) return response.status(404).json({ code: "ACCOUNT_NOT_FOUND", message: "This staff account is unavailable. Refresh the list." });
      if (target.user.id === request.auth?.user.id) {
        return response.status(403).json({ code: "ACCOUNT_PROTECTED", message: "You cannot remove your own account." });
      }
      if (target.role === "admin") {
        return response.status(403).json({ code: "ACCOUNT_PROTECTED", message: "Administrator accounts cannot be removed. You may archive another administrator account instead." });
      }
      const parsed = parseAdminAccountRemovalInput(request.body, target.user.email ?? "");
      if ("error" in parsed) return response.status(400).json({ code: parsed.code, message: parsed.error });
      const { error } = await client.auth.admin.deleteUser(target.user.id);
      if (error) throw error;
      logger.info("admin_account_removed", { actorId: request.auth?.user.id, accountId: target.user.id });
      return response.json({ removedId: target.user.id });
    } catch {
      logger.error("admin_account_remove_failed");
      return response.status(503).json({ code: "ACCOUNT_REMOVE_FAILED", message: "The account could not be removed. Refresh the list before trying again." });
    }
  });
}
