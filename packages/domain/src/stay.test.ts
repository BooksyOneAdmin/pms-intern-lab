import { describe, expect, it } from "vitest"
import { overlaps } from "./stay"

const stay = (from: string, to: string) => ({ from, to })

describe("overlaps — half-open stays", () => {
  it("detects a genuine clash", () => {
    expect(overlaps(stay("2026-01-10", "2026-01-12"), stay("2026-01-11", "2026-01-13"))).toBe(true)
  })

  it("treats a same-day turnaround as free", () => {
    // Guest A checks out on the 12th; guest B checks in on the 12th. Legal.
    expect(overlaps(stay("2026-01-10", "2026-01-12"), stay("2026-01-12", "2026-01-14"))).toBe(false)
  })

  it("treats back-to-back stays in the other order as free", () => {
    expect(overlaps(stay("2026-01-12", "2026-01-14"), stay("2026-01-10", "2026-01-12"))).toBe(false)
  })

  it("treats disjoint stays as free", () => {
    expect(overlaps(stay("2026-01-10", "2026-01-12"), stay("2026-01-14", "2026-01-16"))).toBe(false)
  })
})
