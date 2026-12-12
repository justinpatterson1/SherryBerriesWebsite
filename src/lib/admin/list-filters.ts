import type { Prisma } from "@/generated/prisma/client";
import { ADMIN_STATUS_OPTIONS, type AdminOrderStatus } from "@/lib/admin/status";

// What the paged admin lists (Orders, Payments, Returns) send to the database.
// Pure — no Prisma client — so the filter logic is unit-tested on its own.

export const ADMIN_PAGE_SIZE = 50;

// --- Paging ------------------------------------------------------------------

/** A page number from a query string: a positive whole number, else 1. */
export function parsePage(raw: string | null): number {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : 1;
}

export function pageCountFor(total: number, pageSize = ADMIN_PAGE_SIZE): number {
  return Math.max(1, Math.ceil(total / pageSize));
}

/**
 * The page to actually serve: a page past the end (the last order on it was
 * just cancelled out of this tab, say) falls back to the last one that exists.
 */
export function clampPage(page: number, total: number, pageSize = ADMIN_PAGE_SIZE): number {
  return Math.min(page, pageCountFor(total, pageSize));
}

// --- Orders ------------------------------------------------------------------

// "Preorders" cuts across the status tabs: a preorder can be in any of them.
export type OrdersTab = AdminOrderStatus | "All" | "Preorders";

export const ORDERS_TABS: OrdersTab[] = ["All", ...ADMIN_STATUS_OPTIONS, "Preorders"];

export function parseOrdersTab(raw: string | null): OrdersTab {
  return ORDERS_TABS.find((t) => t === raw) ?? "All";
}

const FULFILLMENT_FOR: Record<Exclude<AdminOrderStatus, "Refunded">, Prisma.OrderWhereInput> = {
  Pending: { fulfillmentStatus: "UNFULFILLED" },
  Processing: { fulfillmentStatus: "PROCESSING" },
  Shipped: { fulfillmentStatus: "SHIPPED" },
  Delivered: { fulfillmentStatus: "DELIVERED" },
  Cancelled: { fulfillmentStatus: "CANCELLED" },
};

/**
 * The orders in one status tab. Mirrors deriveStatus in queries/admin.ts: a
 * refund wins over every fulfilment state, so the fulfilment tabs exclude
 * refunded orders and "Refunded" ignores fulfilment.
 */
export function orderTabWhere(tab: OrdersTab): Prisma.OrderWhereInput {
  if (tab === "All") return {};
  if (tab === "Preorders") return { orderItems: { some: { isPreorder: true } } };
  if (tab === "Refunded") return { paymentStatus: "REFUNDED" };
  return { ...FULFILLMENT_FOR[tab], paymentStatus: { not: "REFUNDED" } };
}

/** Orders that need the owner: Pending or Processing. The sidebar badge. */
export const NEEDS_ACTION_WHERE: Prisma.OrderWhereInput = {
  fulfillmentStatus: { in: ["UNFULFILLED", "PROCESSING"] },
  paymentStatus: { not: "REFUNDED" },
};

/** Longest search the server will run, and the most words it matches on. */
export const SEARCH_MAX_LENGTH = 100;
const SEARCH_MAX_TERMS = 5;

/**
 * Order number, customer name or email. Each word must match one of them, so
 * "jane doe" finds Jane Doe even though first and last name are stored apart.
 */
export function orderSearchWhere(query: string): Prisma.OrderWhereInput {
  const terms = query
    .trim()
    .slice(0, SEARCH_MAX_LENGTH)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, SEARCH_MAX_TERMS);
  if (terms.length === 0) return {};
  return {
    AND: terms.map((t) => {
      const has = { contains: t, mode: "insensitive" as const };
      return {
        OR: [
          { orderNumber: has },
          { user: { email: has } },
          { user: { name: has } },
          { user: { firstName: has } },
          { user: { lastName: has } },
        ],
      };
    }),
  };
}

// --- Payments ----------------------------------------------------------------

/** The statuses only a bank transfer reaches — the Payments queue's scope. */
export const BANK_TRANSFER_STATUSES = [
  "AWAITING_PAYMENT",
  "PAYMENT_SUBMITTED",
  "REJECTED",
  "EXPIRED",
] as const;

export const PAYMENT_FILTERS = ["review", ...BANK_TRANSFER_STATUSES, "all"] as const;
export type PaymentFilter = (typeof PAYMENT_FILTERS)[number];

export function parsePaymentFilter(raw: string | null): PaymentFilter {
  return PAYMENT_FILTERS.find((f) => f === raw) ?? "review";
}

export function paymentFilterWhere(filter: PaymentFilter): Prisma.OrderWhereInput {
  if (filter === "all") return { paymentStatus: { in: [...BANK_TRANSFER_STATUSES] } };
  // "Needs review" is the uploaded-receipt queue: the same rows as Submitted.
  if (filter === "review") return { paymentStatus: "PAYMENT_SUBMITTED" };
  return { paymentStatus: filter };
}

// --- Returns -----------------------------------------------------------------

export const RETURN_FILTERS = ["open", "all"] as const;
export type ReturnFilter = (typeof RETURN_FILTERS)[number];

export function parseReturnFilter(raw: string | null): ReturnFilter {
  return RETURN_FILTERS.find((f) => f === raw) ?? "open";
}

/** Requests still waiting on the owner. The sidebar badge. */
export const OPEN_RETURNS_WHERE: Prisma.ReturnRequestWhereInput = {
  status: { in: ["REQUESTED", "APPROVED"] },
};

export function returnFilterWhere(filter: ReturnFilter): Prisma.ReturnRequestWhereInput {
  return filter === "open" ? OPEN_RETURNS_WHERE : {};
}
