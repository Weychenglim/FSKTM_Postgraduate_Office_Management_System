export interface RouteScrollSnapshot {
  pathname: string;
  search: string;
  hash: string;
  preserveScroll?: boolean;
}

export const shouldResetWindowScroll = (
  previous: RouteScrollSnapshot | null,
  next: RouteScrollSnapshot,
): boolean => {
  if (previous === null) return true;
  return previous.pathname !== next.pathname || (!next.preserveScroll && previous.search !== next.search);
};
