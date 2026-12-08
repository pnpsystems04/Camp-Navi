import type { CivilianVisitorActivation } from "../contracts/visitorSession";

export async function fetchVisitorSession(accessToken: string): Promise<CivilianVisitorActivation | null> {
  const response = await fetch("/api/live/visitor-session", {
    headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store",
  });
  if (!response.ok) throw new Error("Unable to restore your visit. Retry before starting a new visit.");
  const { activation } = await response.json() as { activation: CivilianVisitorActivation | null };
  return activation;
}
