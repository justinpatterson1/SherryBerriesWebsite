import "server-only";
import { prisma } from "@/lib/db";
import { sweepExpiredOrders } from "@/lib/checkout/expire-orders";
import {
  ADMIN_PAGE_SIZE,
  clampPage,
  NEEDS_ACTION_WHERE,
  OPEN_RETURNS_WHERE,
  ORDERS_TABS,
  orderSearchWhere,
  orderTabWhere,
  pageCountFor,
  paymentFilterWhere,
  returnFilterWhere,
  type OrdersTab,
  type PaymentFilter,
  type ReturnFilter,
} from "@/lib/admin/list-filters";
import {
  ORDER_INCLUDE,
  PAYMENT_SELECT,
  RETURN_INCLUDE,
  toAdminOrder,
  toAdminPayment,
  toAdminReturn,
  type AdminOrder,
  type AdminPayment,
  type AdminReturn,
} from "@/lib/queries/admin";

// One page at a time for the admin's order-related lists. The full admin load
// (getAdminData) carries only counts for these, so the screen stays fast and
// every order stays reachable however many there are.

type Page<T> = { rows: T[]; total: number; page: number; pageCount: number };

async function paged<T>(
  page: number,
  count: () => Promise<number>,
  find: (skip: number) => Promise<T[]>,
): Promise<Page<T>> {
  const total = await count();
  const served = clampPage(page, total);
  const rows = total === 0 ? [] : await find((served - 1) * ADMIN_PAGE_SIZE);
  return { rows, total, page: served, pageCount: pageCountFor(total) };
}

export type OrdersPage = Page<AdminOrder> & {
  /** Orders per tab, for the current search. */
  counts: Record<OrdersTab, number>;
  needsAction: number;
};

export async function getOrdersPage(opts: {
  tab: OrdersTab;
  query: string;
  page: number;
}): Promise<OrdersPage> {
  const search = orderSearchWhere(opts.query);
  const where = { AND: [search, orderTabWhere(opts.tab)] };

  const [list, tabCounts, needsAction] = await Promise.all([
    paged(
      opts.page,
      () => prisma.order.count({ where }),
      (skip) =>
        prisma.order.findMany({
          where,
          orderBy: { createdAt: "desc" },
          skip,
          take: ADMIN_PAGE_SIZE,
          include: ORDER_INCLUDE,
        }),
    ),
    // One count per tab. Eight small indexed counts beat pulling every
    // order's status into memory to tally them.
    Promise.all(
      ORDERS_TABS.map((t) => prisma.order.count({ where: { AND: [search, orderTabWhere(t)] } })),
    ),
    prisma.order.count({ where: NEEDS_ACTION_WHERE }),
  ]);

  return {
    ...list,
    rows: list.rows.map(toAdminOrder),
    counts: Object.fromEntries(ORDERS_TABS.map((t, i) => [t, tabCounts[i]])) as Record<
      OrdersTab,
      number
    >,
    needsAction,
  };
}

export type PaymentsPage = Page<AdminPayment> & { needsReview: number };

export async function getPaymentsPage(opts: {
  filter: PaymentFilter;
  page: number;
}): Promise<PaymentsPage> {
  // Settle lapsed transfers first, so nothing past its window shows as
  // Awaiting. getAdminData does the same on load; this keeps later pages honest.
  await sweepExpiredOrders(new Date());

  const where = paymentFilterWhere(opts.filter);
  const [list, needsReview] = await Promise.all([
    paged(
      opts.page,
      () => prisma.order.count({ where }),
      (skip) =>
        prisma.order.findMany({
          where,
          orderBy: { createdAt: "desc" },
          skip,
          take: ADMIN_PAGE_SIZE,
          select: PAYMENT_SELECT,
        }),
    ),
    prisma.order.count({ where: { paymentStatus: "PAYMENT_SUBMITTED" } }),
  ]);
  return { ...list, rows: list.rows.map(toAdminPayment), needsReview };
}

export type ReturnsPage = Page<AdminReturn> & { openCount: number };

export async function getReturnsPage(opts: {
  filter: ReturnFilter;
  page: number;
}): Promise<ReturnsPage> {
  const where = returnFilterWhere(opts.filter);
  const [list, openCount] = await Promise.all([
    paged(
      opts.page,
      () => prisma.returnRequest.count({ where }),
      (skip) =>
        prisma.returnRequest.findMany({
          where,
          orderBy: { createdAt: "desc" },
          skip,
          take: ADMIN_PAGE_SIZE,
          include: RETURN_INCLUDE,
        }),
    ),
    prisma.returnRequest.count({ where: OPEN_RETURNS_WHERE }),
  ]);
  return { ...list, rows: list.rows.map(toAdminReturn), openCount };
}
