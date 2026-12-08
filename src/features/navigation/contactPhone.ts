/** Existing campus contacts use Metro Manila landlines and optional local extensions. */
export function isCampusPhoneNumber(value: string): boolean {
  const normalized = value.trim().replace(/[().\s-]/g, "");
  return /^(?:(?:\+63(?:0)?2|02|2)?\d{8}(?:(?:local|ext\.?|x)\d{1,6})?|(?:local|ext\.?|x)\d{1,6}|\d{3,6})$/i.test(normalized);
}
