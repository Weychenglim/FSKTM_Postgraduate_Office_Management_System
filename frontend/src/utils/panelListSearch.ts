import { useLayoutEffect, useRef } from 'react';
import { useLocation, useSearchParams } from 'react-router';

type PanelListValue = string | number | null;

const panelListKeys = ['view', 'q', 'programme', 'semester', 'status', 'from', 'to', 'type', 'sort', 'projectStage', 'page', 'size'] as const;

const panelListKey = (prefix: string, key: typeof panelListKeys[number]) =>
  prefix ? prefix + key[0].toUpperCase() + key.slice(1) : key;

function readPanelListSearch(params: URLSearchParams, prefix: string) {
  return Object.fromEntries(panelListKeys.map(key => [key, params.get(panelListKey(prefix, key)) ?? ''])) as Record<typeof panelListKeys[number], string>;
}

export function patchPanelListSearch(params: URLSearchParams, prefix: string, patch: Partial<Record<typeof panelListKeys[number], PanelListValue>>) {
  const next = new URLSearchParams(params);
  for (const key of panelListKeys) {
    if (!(key in patch)) continue;
    const param = panelListKey(prefix, key);
    const value = patch[key];
    if (value) next.set(param, String(value));
    else next.delete(param);
  }
  return next;
}

export function panelListPage(value: string) {
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 ? page : 1;
}

export const clearPanelListFilters = {
  q: '', programme: '', semester: '', status: '', from: '', to: '', type: '', sort: '', projectStage: '', page: null,
} as const;

export function usePanelListSearch(prefix: string) {
  const { state } = useLocation();
  const [params, setParams] = useSearchParams();
  const pending = useRef(params);
  useLayoutEffect(() => { pending.current = params; }, [params]);

  const update = (patch: Parameters<typeof patchPanelListSearch>[2], replace = true) => {
    // A select or search event can follow a view change before the router renders the new URL.
    const current = pending.current;
    const next = patchPanelListSearch(current, prefix, patch);
    if (next.toString() === current.toString()) return;
    pending.current = next;
    setParams(next, { replace, preventScrollReset: true, state: {...state, preserveScroll: true} });
  };

  return {fields: readPanelListSearch(params, prefix), update};
}
