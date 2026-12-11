export interface RingBornEvent {
  id: number;
  x: number;
  y: number;
  xNorm: number;
  yNorm: number;
  freq: number;
  isQuiet: boolean;
  bornAt: number;
}

export interface RingsCrossedEvent {
  lowerFreq: number;
  yNorm: number;
  handled: boolean;
}

export interface TrackEventPayload {
  name: string;
  props?: Record<string, unknown>;
}

export interface RippleEvents {
  ringBorn: RingBornEvent;
  ringsCrossed: RingsCrossedEvent;
  ecoChanged: { isLowDetail: boolean };
  track: TrackEventPayload;
}

type Handler<T> = (payload: T) => void;

export interface TypedEventBus<TEvents extends object> {
  on<K extends keyof TEvents>(event: K, handler: Handler<TEvents[K]>): () => void;
  emit<K extends keyof TEvents>(event: K, payload: TEvents[K]): void;
  clear(): void;
}

export function createEventBus<TEvents extends object>(): TypedEventBus<TEvents> {
  const listeners = new Map<keyof TEvents, Set<Handler<unknown>>>();

  return {
    on(event, handler) {
      let set = listeners.get(event);
      if (!set) {
        set = new Set();
        listeners.set(event, set);
      }
      set.add(handler as Handler<unknown>);
      return () => {
        set?.delete(handler as Handler<unknown>);
      };
    },
    emit(event, payload) {
      const set = listeners.get(event);
      if (!set) return;
      for (const fn of set) {
        fn(payload);
      }
    },
    clear() {
      listeners.clear();
    },
  };
}

export const rippleEvents = createEventBus<RippleEvents>();
