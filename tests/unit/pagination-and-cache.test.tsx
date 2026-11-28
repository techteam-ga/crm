import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

afterEach(() => cleanup());
import { Pagination } from "@/components/ui";
import { TruncationNote } from "@/components/ui/truncation-note";
import { cachedGet, clearFetchCache, invalidateCached, peekCached } from "@/lib/fetch-cache";

describe("Pagination (Stream E)", () => {
  const href = (p: number) => `/x?q=a&page=${p}`;
  it("shows 'Showing a–b of N' and First / Previous / Next / Last links that keep the query", () => {
    render(<Pagination total={60} page={2} pages={3} pageSize={25} noun="booking" href={href} />);
    expect(screen.getByTestId("pagination-summary").textContent).toBe("Showing 26–50 of 60 bookings");
    expect(screen.getByRole("link", { name: "First page" }).getAttribute("href")).toBe("/x?q=a&page=1");
    expect(screen.getByRole("link", { name: "Previous page" }).getAttribute("href")).toBe("/x?q=a&page=1");
    expect(screen.getByRole("link", { name: "Next page" }).getAttribute("href")).toBe("/x?q=a&page=3");
    expect(screen.getByRole("link", { name: "Last page" }).getAttribute("href")).toBe("/x?q=a&page=3");
  });
  it("the last page is clamped and has no forward links; one page shows no nav", () => {
    const { unmount } = render(<Pagination total={60} page={3} pages={3} pageSize={25} noun="booking" href={href} />);
    expect(screen.getByTestId("pagination-summary").textContent).toBe("Showing 51–60 of 60 bookings");
    expect(screen.queryByRole("link", { name: "Next page" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Last page" })).toBeNull();
    unmount();
    render(<Pagination total={1} page={1} pages={1} pageSize={25} noun="user" href={href} />);
    expect(screen.getByTestId("pagination-summary").textContent).toBe("Showing 1–1 of 1 user");
    expect(screen.queryByRole("navigation")?.querySelectorAll("a")).toHaveLength(0);
  });
  it("without pageSize falls back to 'N items · page X of Y'", () => {
    render(<Pagination total={30} page={1} pages={2} noun="refund" href={href} />);
    expect(screen.getByTestId("pagination-summary").textContent).toBe("30 refunds · page 1 of 2");
  });
});

describe("TruncationNote", () => {
  it("renders only for a list flagged truncated", () => {
    const list = Object.assign([1, 2], { truncated: true });
    const { container, unmount } = render(<TruncationNote list={[1, 2]} limit={2} noun="bookings" />);
    expect(container.textContent).toBe("");
    unmount();
    render(<TruncationNote list={list} limit={2} noun="bookings" />);
    expect(screen.getByTestId("truncation-note").textContent).toContain("Showing the first 2 bookings");
  });
});

describe("fetch-cache", () => {
  beforeEach(() => clearFetchCache());
  it("de-duplicates concurrent calls and serves repeats from memory within the TTL", async () => {
    const fn = vi.fn(async () => ({ n: 1 }));
    const [a, b] = await Promise.all([cachedGet("k", fn, 1000), cachedGet("k", fn, 1000)]);
    await cachedGet("k", fn, 1000);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(a).toBe(b);
    expect(peekCached("k")).toEqual({ n: 1 });
  });
  it("expires after the TTL, never caches a failure, and invalidates by key or prefix", async () => {
    vi.useFakeTimers();
    try {
      const fn = vi.fn(async () => "v");
      await cachedGet("a:1", fn, 50);
      vi.advanceTimersByTime(60);
      await cachedGet("a:1", fn, 50);
      expect(fn).toHaveBeenCalledTimes(2);
      const bad = vi.fn(async () => {
        throw new Error("x");
      });
      await expect(cachedGet("b", bad, 1000)).rejects.toThrow("x");
      await expect(cachedGet("b", bad, 1000)).rejects.toThrow("x");
      expect(bad).toHaveBeenCalledTimes(2);
      await cachedGet("a:2", fn, 1000);
      invalidateCached("a:*");
      expect(peekCached("a:1")).toBeUndefined();
      expect(peekCached("a:2")).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });
});
