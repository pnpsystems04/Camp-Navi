import type { NavigationNetwork } from "./types";

/** Draft preview is explicit and never changes persisted review or access settings. */
export function draftRouteNetwork(network: NavigationNetwork): NavigationNetwork {
  const { review: _review, ...draft } = network;
  return draft;
}

export function invalidateNetworkReview(network: NavigationNetwork): NavigationNetwork {
  if (!network.review) return network;
  return { ...network, review: { status: "proposed", source: network.review.source, note: network.review.note } };
}

export function confirmNetworkReview(network: NavigationNetwork, reviewer: string, evidence: string, now = new Date()): NavigationNetwork {
  if (!reviewer.trim() || evidence.trim().length < 12) throw new Error("Record the field check or authorized source before confirming review.");
  return { ...network, review: { status: "verified", source: network.review?.source ?? "Administrator field review", note: evidence.trim(), reviewedBy: reviewer, reviewedAt: now.toISOString() } };
}
