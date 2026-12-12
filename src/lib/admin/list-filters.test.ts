import { describe, expect, it } from "vitest";
import {
  clampPage,
  orderSearchWhere,
  orderTabWhere,
  pageCountFor,
  parseOrdersTab,
  parsePage,
  parsePaymentFilter,
  parseReturnFilter,
  paymentFilterWhere,
  returnFilterWhere,
} from "./list-filters";

describe("paging", () => {
  it("parses a page number, falling back to 1", () => {
    expect(parsePage("3")).toBe(3);
    expect(parsePage(null)).toBe(1);
    expect(parsePage("0")).toBe(1);
    expect(parsePage("-2")).toBe(1);
    expect(parsePage("2.5")).toBe(1);
    expect(parsePage("abc")).toBe(1);
  });

  it("counts pages, with at least one", () => {
    expect(pageCountFor(0, 50)).toBe(1);
    expect(pageCountFor(50, 50)).toBe(1);
    expect(pageCountFor(51, 50)).toBe(2);
  });

  it("clamps a page past the end to the last page", () => {
    expect(clampPage(3, 120, 50)).toBe(3);
    expect(clampPage(4, 120, 50)).toBe(3);
    expect(clampPage(2, 0, 50)).toBe(1);
  });
});

describe("orderTabWhere", () => {
  it("matches the status derivation: a refund beats fulfilment", () => {
    expect(orderTabWhere("Refunded")).toEqual({ paymentStatus: "REFUNDED" });
    expect(orderTabWhere("Pending")).toEqual({
      fulfillmentStatus: "UNFULFILLED",
      paymentStatus: { not: "REFUNDED" },
    });
    expect(orderTabWhere("Shipped")).toEqual({
      fulfillmentStatus: "SHIPPED",
      paymentStatus: { not: "REFUNDED" },
    });
  });

  it("filters nothing on All and preorder lines on Preorders", () => {
    expect(orderTabWhere("All")).toEqual({});
    expect(orderTabWhere("Preorders")).toEqual({
      orderItems: { some: { isPreorder: true } },
    });
  });

  it("parses unknown tabs as All", () => {
    expect(parseOrdersTab("Shipped")).toBe("Shipped");
    expect(parseOrdersTab("shipped")).toBe("All");
    expect(parseOrdersTab(null)).toBe("All");
  });
});

describe("orderSearchWhere", () => {
  it("is empty for a blank query", () => {
    expect(orderSearchWhere("   ")).toEqual({});
  });

  it("needs every word to match order number, name or email", () => {
    const where = orderSearchWhere(" jane  doe ");
    expect(where.AND).toHaveLength(2);
    const first = (where.AND as { OR: unknown[] }[])[0];
    expect(first.OR).toContainEqual({ orderNumber: { contains: "jane", mode: "insensitive" } });
    expect(first.OR).toContainEqual({ user: { lastName: { contains: "jane", mode: "insensitive" } } });
  });

  it("caps the number of words", () => {
    expect(orderSearchWhere("a b c d e f g").AND).toHaveLength(5);
  });
});

describe("payments and returns filters", () => {
  it("treats Needs review as the submitted-receipt queue", () => {
    expect(paymentFilterWhere("review")).toEqual({ paymentStatus: "PAYMENT_SUBMITTED" });
    expect(paymentFilterWhere("EXPIRED")).toEqual({ paymentStatus: "EXPIRED" });
  });

  it("limits All to bank transfer statuses", () => {
    expect(paymentFilterWhere("all")).toEqual({
      paymentStatus: { in: ["AWAITING_PAYMENT", "PAYMENT_SUBMITTED", "REJECTED", "EXPIRED"] },
    });
  });

  it("falls back to the default filters", () => {
    expect(parsePaymentFilter("PAID")).toBe("review");
    expect(parseReturnFilter("nope")).toBe("open");
  });

  it("scopes returns to open requests or everything", () => {
    expect(returnFilterWhere("open")).toEqual({ status: { in: ["REQUESTED", "APPROVED"] } });
    expect(returnFilterWhere("all")).toEqual({});
  });
});
