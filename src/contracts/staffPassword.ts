export const staffPasswordMinLength = 12;
export const staffPasswordMaxLength = 128;
export const staffPasswordRequirements =
  `Use ${staffPasswordMinLength}–${staffPasswordMaxLength} characters with at least one uppercase letter (A–Z) and one number (0–9).`;

export function generateStaffInitialPassword(name: string): string {
  if (!name.trim()) return "";
  const prefix = name.normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^a-zA-Z0-9]/g, "").slice(0, 20) || "Staff";
  const suffix = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("");
  return `${prefix}-A7${suffix}`;
}

export function isValidStaffPassword(value: unknown): value is string {
  return typeof value === "string"
    && value.length >= staffPasswordMinLength
    && value.length <= staffPasswordMaxLength
    && /[A-Z]/.test(value)
    && /[0-9]/.test(value);
}
