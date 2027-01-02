export interface DecisionOutcome {
  refreshFailed?: boolean;
  successMessage?: string;
  retryRefresh?: () => Promise<unknown>;
  refreshHandledInline?: boolean;
  refreshing?: Promise<DecisionOutcome>;
}

const REFRESH_WAIT_MS = 1000;

/** The result of a refresh when it is ready soon, otherwise undefined. */
export function soonOrUndefined<T>(refreshing: Promise<T>): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const slow = new Promise<undefined>(resolve => { timer = setTimeout(() => resolve(undefined), REFRESH_WAIT_MS); });
  return Promise.race([refreshing, slow]).finally(() => clearTimeout(timer));
}

export function savedDecisionFeedback(message: string, outcome?: DecisionOutcome | void) {
  if (outcome && outcome.refreshFailed) return {
    message: `${message} The latest record could not be loaded.`,
    tone: 'warning' as const,
    retryRefresh: outcome.retryRefresh,
  };
  return {message, tone: 'success' as const, retryRefresh: undefined};
}

/** Show a saved action, and show it again only when a slow refresh fails afterwards. */
export function publishSavedDecision(
  message: string,
  outcome: DecisionOutcome | void,
  publish: (notice: ReturnType<typeof savedDecisionFeedback>) => void,
) {
  publish(savedDecisionFeedback(message, outcome));
  if (outcome) void outcome.refreshing?.then(late => {
    if (late.refreshFailed) publish(savedDecisionFeedback(message, late));
  });
}

/** Refresh is secondary to the committed action: never offer to submit it again, or hold back its message. */
export async function completeDecision(save: () => Promise<unknown>, refresh?: () => Promise<unknown>): Promise<DecisionOutcome> {
  const route = typeof window === 'undefined' ? undefined : window.location.href;
  await save();
  if (!refresh) return {};
  const reload = async (): Promise<DecisionOutcome> => {
    try { await refresh(); return {}; }
    catch {
      let pendingRetry: Promise<unknown> | undefined;
      return {
        refreshFailed: true,
        retryRefresh: async () => {
          if (route !== undefined && window.location.href !== route) {
            throw new Error('Return to the original page to load the latest record.');
          }
          pendingRetry ??= Promise.resolve().then(refresh).finally(() => { pendingRetry = undefined; });
          await pendingRetry;
        },
      };
    }
  };
  const refreshing = reload();
  return await soonOrUndefined(refreshing) ?? {refreshing};
}

export function createDecisionSubmission() {
  let pending = false;
  let blocked = false;
  return {
    isBusy: () => pending,
    isBlocked: () => blocked,
    clearBlock: () => { blocked=false; },
    async run<T>(operation: () => Promise<T>): Promise<{started: false} | {started: true; value: T}> {
      if (pending || blocked) return { started: false };
      pending = true;
      try { return { started: true, value: await operation() }; }
      catch (failure) { if (decisionFailure(failure).blocked) blocked=true; throw failure; }
      finally { pending = false; }
    },
  };
}

export function decisionFailure(failure: unknown): {message: string; blocked: boolean} {
  const record = failure && typeof failure === 'object' ? failure as {status?: number; message?: string} : null;
  return {
    message: record?.message || 'The action could not be saved. Try again.',
    blocked: record?.status === 403 || record?.status === 409,
  };
}
