import type { ServerLogger } from "./logging";

export type OperationalAlertCode = "READINESS_FAILED" | "RETENTION_JOB_FAILED";
export type OperationalAlertSeverity = "warning" | "critical";

export interface OperationalAlertEvent {
  code: OperationalAlertCode;
  severity: OperationalAlertSeverity;
  requestId?: string;
}

export type AlertDeliveryResult = "logged" | "delivered" | "suppressed" | "delivery_failed";

export interface OperationalAlerter {
  notify(event: OperationalAlertEvent): Promise<AlertDeliveryResult>;
}

type AlertFetch = (
  input: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<{ ok: boolean; status: number }>;

export interface OperationalAlerterOptions {
  logger: ServerLogger;
  webhookUrl: string | null;
  webhookToken: string | null;
  minimumIntervalMs: number;
  now?: () => Date;
  fetch?: AlertFetch;
}

/**
 * Emits a deliberately small operational alert envelope. Error details,
 * database schema, credentials, session identifiers, and locations are never
 * sent to the external alert target.
 */
export function createOperationalAlerter({
  logger,
  webhookUrl,
  webhookToken,
  minimumIntervalMs,
  now = () => new Date(),
  fetch = globalThis.fetch as unknown as AlertFetch,
}: OperationalAlerterOptions): OperationalAlerter {
  const lastDeliveredAt = new Map<OperationalAlertCode, number>();

  return {
    async notify(event) {
      const observedAt = now();
      const previous = lastDeliveredAt.get(event.code);
      if (previous !== undefined && observedAt.getTime() - previous < minimumIntervalMs) {
        logger.debug("operational_alert_suppressed", {
          code: event.code,
          requestId: event.requestId,
        });
        return "suppressed";
      }
      lastDeliveredAt.set(event.code, observedAt.getTime());

      logger.error("operational_alert_raised", {
        code: event.code,
        severity: event.severity,
        requestId: event.requestId,
      });
      if (!webhookUrl) return "logged";

      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (webhookToken) headers.Authorization = `Bearer ${webhookToken}`;
      const payload = JSON.stringify({
        contractVersion: 1,
        service: "camp-navi",
        code: event.code,
        severity: event.severity,
        observedAt: observedAt.toISOString(),
        correlationId: event.requestId ?? null,
      });

      try {
        const response = await fetch(webhookUrl, {
          method: "POST",
          headers,
          body: payload,
        });
        if (!response.ok) {
          logger.error("operational_alert_delivery_failed", {
            code: event.code,
            statusCode: response.status,
          });
          return "delivery_failed";
        }
        logger.info("operational_alert_delivered", { code: event.code });
        return "delivered";
      } catch {
        logger.error("operational_alert_delivery_failed", { code: event.code });
        return "delivery_failed";
      }
    },
  };
}
