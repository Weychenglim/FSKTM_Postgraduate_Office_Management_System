const WAIT_MS = 1500;

const openAlerts = () =>
  [...document.querySelectorAll<HTMLElement>('[role="alert"]')].filter(
    (alert) => alert.textContent?.trim() && alert.getClientRects().length > 0,
  );

/** After a change is refused, scroll to its error message when the page shows it off screen. */
export function revealNextError(): void {
  if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
  const earlier = new Map(openAlerts().map((alert) => [alert, alert.textContent]));
  const observer = new MutationObserver(() => {
    const alert = openAlerts().find((item) => earlier.get(item) !== item.textContent);
    if (!alert) return;
    observer.disconnect();
    alert.scrollIntoView({ block: 'nearest' });
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  setTimeout(() => observer.disconnect(), WAIT_MS);
}
