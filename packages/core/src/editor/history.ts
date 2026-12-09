export interface HistoryState<T> {
  past: readonly T[];
  present: T;
  future: readonly T[];
  maxSize: number;
}

const DEFAULT_MAX_HISTORY = 100;

export function createHistory<T>(
  initial: T,
  maxSize: number = DEFAULT_MAX_HISTORY,
): HistoryState<T> {
  if (!Number.isInteger(maxSize) || maxSize < 1) {
    throw new RangeError(`maxSize must be a positive integer, got ${maxSize}`);
  }
  return {
    past: [],
    present: initial,
    future: [],
    maxSize,
  };
}

export function pushHistory<T>(
  state: HistoryState<T>,
  next: T,
): HistoryState<T> {
  if (Object.is(state.present, next)) {
    return state;
  }
  const nextPast = [...state.past, state.present];
  const trimmedPast =
    nextPast.length > state.maxSize
      ? nextPast.slice(nextPast.length - state.maxSize)
      : nextPast;

  return {
    past: trimmedPast,
    present: next,
    future: [],
    maxSize: state.maxSize,
  };
}

export function canUndo<T>(state: HistoryState<T>): boolean {
  return state.past.length > 0;
}

export function canRedo<T>(state: HistoryState<T>): boolean {
  return state.future.length > 0;
}

export function undoHistory<T>(state: HistoryState<T>): HistoryState<T> {
  if (!canUndo(state)) {
    return state;
  }
  const previous = state.past[state.past.length - 1]!;
  return {
    past: state.past.slice(0, -1),
    present: previous,
    future: [state.present, ...state.future],
    maxSize: state.maxSize,
  };
}

export function redoHistory<T>(state: HistoryState<T>): HistoryState<T> {
  if (!canRedo(state)) {
    return state;
  }
  const [next, ...restFuture] = state.future;
  return {
    past: [...state.past, state.present],
    present: next!,
    future: restFuture,
    maxSize: state.maxSize,
  };
}
