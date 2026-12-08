import dotenv from "dotenv";
import { createClient, type User } from "@supabase/supabase-js";
import { adminSignInEmail } from "../src/contracts/adminAccounts";

dotenv.config({ path: [".env.local", ".env"] });

if (process.env.ADMIN_PROVISIONING_ENABLED !== "true") {
  throw new Error("Set ADMIN_PROVISIONING_ENABLED=true for this one-off setup command.");
}

const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const email = adminSignInEmail(process.env.ADMIN_EMAIL || "");
const configuredPassword = process.env.ADMIN_PASSWORD;

if (!url || !serviceRoleKey) {
  throw new Error("VITE_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.");
}
if (!email) {
  throw new Error("Set ADMIN_EMAIL to the administrator email address.");
}

const adminClient = createClient(url, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const { data: usersData, error: listError } = await adminClient.auth.admin.listUsers({
  page: 1,
  perPage: 1000,
});
if (listError) throw listError;

const users = (usersData?.users ?? []) as User[];
const existingUser = users.find(
  (user) => user.email?.toLowerCase() === email.toLowerCase(),
);

if (existingUser) {
  const attributes: Parameters<typeof adminClient.auth.admin.updateUserById>[1] = {
    email_confirm: true,
    app_metadata: { ...existingUser.app_metadata, role: "admin" },
  };
  if (process.env.ADMIN_RESET_PASSWORD === "true") {
    if (!configuredPassword || configuredPassword.length < 12) {
      throw new Error("ADMIN_PASSWORD must be at least 12 characters when ADMIN_RESET_PASSWORD=true.");
    }
    attributes.password = configuredPassword;
  }
  const { error } = await adminClient.auth.admin.updateUserById(existingUser.id, attributes);
  if (error) throw error;
  process.stdout.write(
    JSON.stringify({ email, userId: existingUser.id, created: false, passwordReset: Boolean(attributes.password) }, null, 2),
  );
} else {
  if (!configuredPassword || configuredPassword.length < 12) {
    throw new Error("ADMIN_PASSWORD must be at least 12 characters when creating an administrator.");
  }
  const { error } = await adminClient.auth.admin.createUser({
    email,
    password: configuredPassword,
    email_confirm: true,
    app_metadata: { role: "admin" },
  });
  if (error) throw error;
  process.stdout.write(JSON.stringify({ email, created: true, passwordReset: false }, null, 2));
}
