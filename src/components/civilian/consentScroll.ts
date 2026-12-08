export function hasReachedConsentEnd(
  panel: Pick<HTMLElement, "clientHeight" | "scrollHeight" | "scrollTop">,
) {
  // Hidden panels have no layout, so they cannot establish that a document was read.
  return panel.clientHeight > 0 &&
    panel.scrollHeight - panel.clientHeight - panel.scrollTop <= 2;
}
