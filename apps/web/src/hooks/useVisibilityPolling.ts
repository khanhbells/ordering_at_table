import { useEffect, useRef } from "react";

export interface VisibilityDocumentLike {
  readonly hidden?: boolean;
  readonly visibilityState?: string;
  addEventListener(type: "visibilitychange", listener: () => void): void;
  removeEventListener(type: "visibilitychange", listener: () => void): void;
}

export interface VisibilityPollingControllerOptions {
  intervalMs: number;
  documentTarget?: VisibilityDocumentLike | null;
}

export interface VisibilityPollingController {
  start(): void;
  stop(): void;
  triggerNow(): void;
  isInFlight(): boolean;
}

function isDocumentHidden(target: VisibilityDocumentLike | null | undefined): boolean {
  if (!target) {
    return false;
  }
  if (target.hidden === true) {
    return true;
  }
  if (typeof target.visibilityState === "string") {
    return target.visibilityState !== "visible";
  }
  return false;
}

function getDefaultDocumentTarget(): VisibilityDocumentLike | null {
  if (typeof document === "undefined") {
    return null;
  }
  return document;
}

export function createVisibilityPollingController(
  callback: () => unknown,
  options: VisibilityPollingControllerOptions,
): VisibilityPollingController {
  const target =
    options.documentTarget !== undefined ? options.documentTarget : getDefaultDocumentTarget();

  let timerId: ReturnType<typeof setInterval> | null = null;
  let inFlight = false;
  let active = false;

  const runPoll = () => {
    if (!active || inFlight || isDocumentHidden(target)) {
      return;
    }

    inFlight = true;
    try {
      const result = callback();
      Promise.resolve(result)
        .catch(() => {
          // Callback is responsible for handling its own UI/error state.
        })
        .finally(() => {
          inFlight = false;
        });
    } catch {
      inFlight = false;
    }
  };

  const handleVisibilityChange = () => {
    if (!active || isDocumentHidden(target)) {
      return;
    }
    runPoll();
  };

  return {
    start() {
      if (active || options.intervalMs <= 0) {
        return;
      }
      active = true;
      timerId = setInterval(runPoll, options.intervalMs);
      target?.addEventListener("visibilitychange", handleVisibilityChange);
    },
    stop() {
      if (!active) {
        return;
      }
      active = false;
      if (timerId !== null) {
        clearInterval(timerId);
        timerId = null;
      }
      target?.removeEventListener("visibilitychange", handleVisibilityChange);
    },
    triggerNow() {
      runPoll();
    },
    isInFlight() {
      return inFlight;
    },
  };
}

export interface UseVisibilityPollingOptions {
  intervalMs: number;
  enabled: boolean;
}

export function useVisibilityPolling(
  callback: () => unknown,
  { intervalMs, enabled }: UseVisibilityPollingOptions,
): void {
  const callbackRef = useRef(callback);
  callbackRef.current = callback;

  useEffect(() => {
    if (!enabled || intervalMs <= 0) {
      return;
    }

    const controller = createVisibilityPollingController(() => callbackRef.current(), {
      intervalMs,
    });
    controller.start();

    return () => {
      controller.stop();
    };
  }, [enabled, intervalMs]);
}
