import type { LiveSafetyV1 } from "./liveOperationsV1";

export interface CivilianVisitorActivation {
  userName: string;
  visitorVisitId: string;
  sessionId: string;
  userId: string;
  gateCode?: string;
  safety: LiveSafetyV1;
  destinationKey: string;
  destinationName?: string;
}
