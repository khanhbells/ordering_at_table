import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type VisibilityDocumentLike,
  createVisibilityPollingController,
} from "./useVisibilityPolling.js";

function createMockDocument(initialHidden = false) {
  const listeners = new Set<() => void>();
  let hidden = initialHidden;

  const doc: VisibilityDocumentLike & {
    setHidden(nextHidden: boolean): void;
    listenerCount(): number;
  } = {
    get hidden() {
      return hidden;
    },
    get visibilityState() {
      return hidden ? "hidden" : "visible";
    },
    addEventListener(_type, listener) {
      listeners.add(listener);
    },
    removeEventListener(_type, listener) {
      listeners.delete(listener);
    },
    setHidden(nextHidden: boolean) {
      hidden = nextHidden;
      for (const listener of listeners) {
        listener();
      }
    },
    listenerCount() {
      return listeners.size;
    },
  };

  return doc;
}

describe("createVisibilityPollingController", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("skips overlapping ticks while a previous poll is still in flight", async () => {
    const doc = createMockDocument(false);
    let resolveFirst: (() => void) | undefined;
    const poll = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveFirst = resolve;
        }),
    );

    const controller = createVisibilityPollingController(poll, {
      intervalMs: 5000,
      documentTarget: doc,
    });
    controller.start();

    vi.advanceTimersByTime(5000);
    expect(poll).toHaveBeenCalledTimes(1);
    expect(controller.isInFlight()).toBe(true);

    // Next two intervals should be skipped because first request is still pending.
    vi.advanceTimersByTime(10000);
    expect(poll).toHaveBeenCalledTimes(1);

    resolveFirst?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(controller.isInFlight()).toBe(false);

    // Once resolved, the next tick runs normally.
    vi.advanceTimersByTime(5000);
    expect(poll).toHaveBeenCalledTimes(2);

    controller.stop();
  });

  it("pauses ticks while the document is hidden", () => {
    const doc = createMockDocument(true);
    const poll = vi.fn(() => Promise.resolve());

    const controller = createVisibilityPollingController(poll, {
      intervalMs: 8000,
      documentTarget: doc,
    });
    controller.start();

    vi.advanceTimersByTime(24000);
    expect(poll).toHaveBeenCalledTimes(0);

    controller.stop();
  });

  it("refreshes immediately when the tab becomes visible again unless in-flight", async () => {
    const doc = createMockDocument(true);
    let resolvePoll: (() => void) | undefined;
    const poll = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolvePoll = resolve;
        }),
    );

    const controller = createVisibilityPollingController(poll, {
      intervalMs: 8000,
      documentTarget: doc,
    });
    controller.start();

    expect(poll).toHaveBeenCalledTimes(0);

    // Tab becomes visible -> immediate refresh
    doc.setHidden(false);
    expect(poll).toHaveBeenCalledTimes(1);
    expect(controller.isInFlight()).toBe(true);

    // Flickering hidden -> visible while still in-flight must NOT overlap
    doc.setHidden(true);
    doc.setHidden(false);
    expect(poll).toHaveBeenCalledTimes(1);

    resolvePoll?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(controller.isInFlight()).toBe(false);

    // Next hidden -> visible transition triggers another immediate refresh
    doc.setHidden(true);
    doc.setHidden(false);
    expect(poll).toHaveBeenCalledTimes(2);

    controller.stop();
  });

  it("clears interval and removes visibilitychange listener on stop", () => {
    const doc = createMockDocument(false);
    const poll = vi.fn(() => Promise.resolve());

    const controller = createVisibilityPollingController(poll, {
      intervalMs: 5000,
      documentTarget: doc,
    });
    controller.start();
    expect(doc.listenerCount()).toBe(1);

    controller.stop();
    expect(doc.listenerCount()).toBe(0);

    vi.advanceTimersByTime(15000);
    doc.setHidden(true);
    doc.setHidden(false);
    expect(poll).toHaveBeenCalledTimes(0);
  });

  it("resets in-flight state even when the poll promise rejects", async () => {
    const doc = createMockDocument(false);
    const poll = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error("Network offline"))
      .mockResolvedValueOnce(undefined);

    const controller = createVisibilityPollingController(poll, {
      intervalMs: 5000,
      documentTarget: doc,
    });
    controller.start();

    vi.advanceTimersByTime(5000);
    expect(poll).toHaveBeenCalledTimes(1);

    await Promise.resolve();
    await Promise.resolve();
    expect(controller.isInFlight()).toBe(false);

    vi.advanceTimersByTime(5000);
    expect(poll).toHaveBeenCalledTimes(2);

    controller.stop();
  });
});
