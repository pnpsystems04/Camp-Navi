/** Visitor-facing wording for live visit session failures. Raw backend codes never reach the screen. */
export interface LiveSessionNotice {
  code: string | null;
  title: string;
  detail: string;
  /** Present only when retrying can plausibly succeed. */
  actionLabel: string | null;
}

const NOTICES: Record<string, Omit<LiveSessionNotice, "code">> = {
  QR_TOKEN_REQUIRED: {
    title: "Visitor check-in required",
    detail: "Scan the gate QR code and complete visitor verification to enable live tracking.",
    actionLabel: null,
  },
  DUPLICATE_ACTIVE_SESSION: {
    title: "Live visit already active",
    detail: "Use here ends this account's previous live session, records its checkout, and starts tracking on this screen.",
    actionLabel: "Use here",
  },
  QR_TOKEN_USED: {
    title: "Visitor pass already used",
    detail: "Ask gate personnel for a new visitor QR pass.",
    actionLabel: null,
  },
  SESSION_EXPIRED: {
    title: "Visit expired",
    detail: "Check in again at Gate 2 to continue live navigation.",
    actionLabel: null,
  },
  SESSION_ENDED: {
    title: "Live visit ended",
    detail: "Tracking on this screen has ended. Check in again at Gate 2 if you need a new live visit.",
    actionLabel: null,
  },
};

const GENERIC: Omit<LiveSessionNotice, "code"> = {
  title: "Live tracking paused",
  detail: "You can still view the map. Retry to reconnect live tracking, or ask gate personnel for help.",
  actionLabel: "Retry",
};

/** Finds a known backend code anywhere in an error message (Supabase wraps codes in prose). */
export function liveSessionErrorCode(message: string | null | undefined): string | null {
  if (!message) return null;
  return message.split(/[^A-Z_]+/).find((token) => token in NOTICES) ?? null;
}

export function describeLiveSessionError(message: string | null | undefined): LiveSessionNotice {
  const code = liveSessionErrorCode(message);
  if (code) return { code, ...NOTICES[code] };
  // Wrapped internal codes must not appear in the visitor-facing detail either.
  const readable = message && !/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/.test(message) ? message.trim() : GENERIC.detail;
  return { code: null, ...GENERIC, detail: readable };
}
