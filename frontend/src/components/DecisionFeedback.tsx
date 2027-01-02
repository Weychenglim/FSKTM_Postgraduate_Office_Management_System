import React, {createContext, useContext, useEffect, useMemo, useRef, useState} from 'react';
import {PortalToast} from './PortalPrimitives';

export type FeedbackTone = 'info' | 'success' | 'warning' | 'danger';
export type PublishDecisionFeedback = (message: string, tone: FeedbackTone, operationId?: string, retryRefresh?: () => Promise<unknown>) => void;
const DecisionFeedback = createContext<PublishDecisionFeedback | null>(null);
type Notice = {eventId: number; at: number; message: string; tone: FeedbackTone; retryRefresh?: () => Promise<unknown>};

/** The native top layer makes body portals inert. Wait until their output is usable. */
function useFeedbackSuspended() {
  const [suspended, setSuspended] = useState(false);
  useEffect(() => {
    const inspect = () => setSuspended(document.body.inert || document.documentElement.inert || !!document.querySelector('dialog:modal'));
    inspect();
    const observer = new MutationObserver(inspect);
    observer.observe(document.documentElement, {subtree: true, childList: true, attributes: true, attributeFilter: ['open', 'inert']});
    return () => observer.disconnect();
  }, []);
  return suspended;
}

/** A newer outcome takes over once this one has had its second on screen. Outcomes published together take turns. */
function lifetime([notice, ...waiting]: Notice[], shownAt: number) {
  const newer = waiting.filter(item => item.at - notice.at > 200).length;
  if (newer) return Math.max(0, 1000 / newer - (performance.now() - shownAt));
  return notice.tone === 'success' || notice.tone === 'info' ? 4000 : undefined;
}

/** A keyed owner gives each authenticated session its own queue and callback lifetime. */
function FeedbackOwner({children}: {children: React.ReactNode}) {
  const [queue, setQueue] = useState<Notice[]>([]);
  const mounted = useRef(true);
  const nextEvent = useRef(0);
  const operations = useRef(new Set<string>());
  const shown = useRef({eventId: 0, at: 0});
  const suspended = useFeedbackSuspended();
  useEffect(() => {mounted.current = true; return () => {mounted.current = false;};}, []);
  const publish = useMemo<PublishDecisionFeedback>(() => (message, tone, operationId, retryRefresh) => {
    if (!mounted.current || !message) return;
    if (operationId !== undefined) {
      if (operations.current.has(operationId)) return;
      operations.current.add(operationId);
    }
    const notice = {eventId: ++nextEvent.current, at: performance.now(), message, tone, retryRefresh};
    setQueue(current => [...current, notice]);
  }, []);
  const notice = suspended ? undefined : queue[0];
  if (shown.current.eventId !== (notice?.eventId ?? 0)) shown.current = {eventId: notice?.eventId ?? 0, at: performance.now()};
  return <DecisionFeedback.Provider value={publish}>
    {children}
    {notice && <PortalToast eventId={notice.eventId} message={notice.message} tone={notice.tone} retryRefresh={notice.retryRefresh}
      durationMs={lifetime(queue, shown.current.at)}
      onClose={() => setQueue(current => current[0]?.eventId === notice.eventId ? current.slice(1) : current)}/>}
  </DecisionFeedback.Provider>;
}

/** Outcomes survive routes, while nested page providers reuse the shell's single owner. */
export function DecisionFeedbackProvider({scopeKey, children}: {scopeKey: string; children: React.ReactNode}) {
  const ancestor = useContext(DecisionFeedback);
  return ancestor ? <>{children}</> : <FeedbackOwner key={scopeKey}>{children}</FeedbackOwner>;
}

export const useDecisionFeedback = () => useContext(DecisionFeedback);
