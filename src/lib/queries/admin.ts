import "server-only";
import { prisma } from "@/lib/db";
import { sweepExpiredOrders } from "@/lib/checkout/expire-orders";
import type {
  FulfillmentStatus,
  PaymentStatus,
  Prisma,
  ReturnStatus,
} from "@/generated/prisma/client";
import { NEEDS_ACTION_WHERE, OPEN_RETURNS_WHERE } from "@/lib/admin/list-filters";
import type { AdminOrderStatus } from "@/lib/admin/status";
import { resolveShipTo, type OrderShipTo } from "@/lib/account/ship-to";
import { customerName } from "@/lib/admin/customer-name";
import { deliveryFor, type DeliveryMethod } from "@/lib/admin/delivery";
import type { PopupFormData } from "@/lib/admin/popup-validate";

// -----------------------------------------------------------------------------
// Public shapes (everything the admin client renders)
// -----------------------------------------------------------------------------

export type { AdminOrderStatus };
export { ADMIN_STATUS_OPTIONS } from "@/lib/admin/status";

export type Kpi = {
  label: string;
  value: string;
  /** Signed percent change vs the prior period; null when there's no baseline. */
  delta: number | null;
  /** Small caption under the value (e.g. "month over month", "est."). */
  hint?: string;
};

export type TrendPoint = { label: string; full: string; revenue: number; orders: number };

export type CategorySale = { name: string; revenue: number; pct: number };

export type Channel = { label: string; value: number; color: string };

export type AdminOrderItem = {
  id: string;
  name: string;
  slug: string;
  variant: string | null;
  qty: number;
  price: number;
  lineTotal: number;
  img: string | null;
  /** Bought on preorder — snapshotted at checkout, so it outlasts the flag. */
  isPreorder: boolean;
};

export type AdminOrder = {
  id: string;
  orderNumber: string;
  status: AdminOrderStatus;
  date: string;
  customer: { name: string; email: string; initials: string };
  channel: string;
  /** How the order reaches the customer, read back from the checkout snapshot. */
  delivery: DeliveryMethod;
  paymentMethod: string;
  subtotal: number;
  shippingFee: number;
  discount: number;
  total: number;
  items: AdminOrderItem[];
  needsAction: boolean;
  /** Where the order ships, snapshotted at checkout. Null for legacy orders. */
  shipTo: OrderShipTo | null;
  /**
   * The raw payment state, which `status` does not carry: that collapses into a
   * six-value fulfilment vocabulary where PENDING and PAID look identical.
   * Needed to offer "Mark as paid" and to show whether a download is unlocked.
   */
  paymentStatus: PaymentStatus;
  /** The order holds at least one downloadable item. */
  hasDigital: boolean;
  /** The order is a preorder (preorders are never mixed with other items). */
  hasPreorder: boolean;
};

export type StockStatus = "In stock" | "Low stock" | "Out of stock" | "Digital" | "Preorder";

/**
 * One ProductVariant — a stock line — as the admin screens see it. Despite the
 * name it may be a colour or a colour × size combination; `value` is its label
 * either way ("Gold · 8mm").
 */
export type AdminSize = {
  id: string;
  value: string;
  /** The ProductColor this line is, or null when the product has no colours. */
  colorId: string | null;
  /** The size this line is, or null when the product has no sizes. */
  size: string | null;
  quantity: number;
  additionalPrice: number | null;
  /** Units of this size on live preorders. */
  preordered: number;
};

/** One ProductColor, as the admin screens see it. */
export type AdminColor = {
  id: string;
  name: string;
  swatch: string | null;
  imageUrl: string;
  additionalPrice: number | null;
};

export type AdminProduct = {
  id: string;
  name: string;
  sku: string;
  category: string;
  categoryId: string;
  img: string | null;
  price: number;
  compareAtPrice: number | null;
  stock: number;
  reorder: number;
  sold30: number;
  status: StockStatus;
  shortDescription: string;
  description: string;
  material: string | null;
  /** Per-product care copy; null falls back to the PDP house copy. */
  careInstructions: string | null;
  featured: boolean;
  active: boolean;
  /** A downloadable product: no stock, nothing to ship. */
  isDigital: boolean;
  /** Private R2 key for the file. Null unless isDigital. */
  digitalFileKey: string | null;
  digitalFileName: string | null;
  /**
   * The axis these sizes measure — all of a product's variants share it.
   * Null when the product has no sizes.
   */
  sizeLabel: string | null;
  /** Per-line stock. Empty for a product sold as a single item. */
  sizes: AdminSize[];
  /** Colours in display order. Empty for a product in one colour. */
  colors: AdminColor[];
  /** Sold before the stock exists; `stock` is 0 and means nothing. */
  isPreorder: boolean;
  /**
   * Units on live preorder lines — not failed, expired, rejected, refunded or
   * cancelled. Counted from the order lines, so it holds after the product
   * comes off preorder too.
   */
  preordered: number;
  /** The part of `preordered` that has been paid for. */
  preorderedPaid: number;
};

export type AdminPromo = {
  id: string;
  code: string;
  percentageOff: number | null;
  amountOff: number | null;
  active: boolean;
  usageLimit: number | null;
  /** Redemptions allowed per customer; null for unlimited. */
  perUserLimit: number | null;
  timesUsed: number;
  /** Categories this code never discounts; empty applies it to everything. */
  excludedCategoryIds: string[];
  /** ISO string, or null for no expiry. */
  expiresAt: string | null;
};

export type AdminPopup = PopupFormData & { id: string };

/** Every column the Popups view edits, shared with the admin popups route. */
export const POPUP_SELECT = {
  id: true,
  name: true,
  kind: true,
  layout: true,
  placement: true,
  imageUrl: true,
  headline: true,
  body: true,
  ctaLabel: true,
  productId: true,
  ctaUrl: true,
  showCountdown: true,
  promoCodeId: true,
  startsAt: true,
  endsAt: true,
  frequency: true,
  delaySeconds: true,
  priority: true,
  active: true,
} as const;

/** A popup row with its dates as ISO strings, the shape the client holds. */
export function toAdminPopup<
  R extends Omit<AdminPopup, "startsAt" | "endsAt"> & { startsAt: Date | null; endsAt: Date | null },
>(row: R): AdminPopup {
  return {
    ...row,
    startsAt: row.startsAt?.toISOString() ?? null,
    endsAt: row.endsAt?.toISOString() ?? null,
  };
}

export type AdminSubscriber = {
  id: string;
  email: string;
  /** Where the signup came from — "admin" for one added on this screen. */
  source: string | null;
  /** ISO string. */
  subscribedAt: string;
  /** ISO string, or null while they are still subscribed. */
  unsubscribedAt: string | null;
};

/** A bank transfer awaiting or having had review. */
export type AdminPayment = {
  orderId: string;
  orderNumber: string;
  customer: string;
  amount: number;
  paymentStatus: string;
  /** ISO, or null for a method with no window. */
  expiresAt: string | null;
  rejectionReason: string | null;
  placedLabel: string;
  receipts: { id: string; status: string; uploadedLabel: string }[];
};

export type AdminAuditEntry = {
  id: string;
  actorEmail: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  ip: string | null;
  /** "Sep 5, 2026, 3:04 PM" — audit needs the time, not just the date. */
  timeLabel: string;
};

export type AdminReturn = {
  id: string;
  reference: string;
  status: ReturnStatus;
  orderNumber: string;
  customerName: string;
  customerEmail: string;
  itemName: string;
  variant: string | null;
  reason: string;
  notes: string | null;
  resolution: string | null;
  dateLabel: string;
};

export type AdminCategory = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  imageUrl: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  /** Whether products here appear in the unfiltered Jewelry listing. */
  isJewelry: boolean;
};

export type TopProduct = {
  id: string;
  name: string;
  sku: string;
  img: string | null;
  revenue: number;
  units: number;
  pct: number;
};

export type AdminBadges = {
  ordersNeedingAction: number;
  paymentsToReview: number;
  openReturns: number;
};

export type AdminData = {
  overviewKpis: Kpi[];
  analyticsKpis: Kpi[];
  trend: TrendPoint[];
  categorySales: CategorySale[];
  channels: Channel[];
  /**
   * Orders waiting on the owner (Pending or Processing), newest first, for the
   * Overview. The Orders, Payments and Returns tabs page through their own
   * rows via the admin API instead of loading them here.
   */
  orders: AdminOrder[];
  products: AdminProduct[];
  topProducts: TopProduct[];
  categories: AdminCategory[];
  promos: AdminPromo[];
  popups: AdminPopup[];
  subscribers: AdminSubscriber[];
  /** Sidebar counts, from the database rather than any one page of rows. */
  badges: AdminBadges;
  /**
   * Admin activity log. Empty for a plain ADMIN — the owner restricted this to
   * SUPERADMIN, and it is filtered at the query rather than hidden in the UI so
   * the rows never reach a browser that should not have them.
   */
  auditLog: AdminAuditEntry[];
};

/** Variants in a stable order, so the modal's rows do not shuffle on save. */
const SIZE_SELECT = {
  orderBy: { createdAt: "asc" },
  select: {
    id: true,
    name: true,
    value: true,
    colorId: true,
    size: true,
    inventory: true,
    additionalPrice: true,
  },
} as const;

const COLOR_SELECT = {
  orderBy: { position: "asc" },
  select: { id: true, name: true, swatch: true, imageUrl: true, additionalPrice: true },
} as const;

type SizeRowFromDb = {
  id: string;
  name: string;
  value: string;
  colorId: string | null;
  size: string | null;
  inventory: number;
  additionalPrice: unknown;
};

type ColorRowFromDb = {
  id: string;
  name: string;
  swatch: string | null;
  imageUrl: string;
  additionalPrice: unknown;
};

function toColors(rows: ColorRowFromDb[]): AdminColor[] {
  return rows.map((c) => ({
    id: c.id,
    name: c.name,
    swatch: c.swatch,
    imageUrl: c.imageUrl,
    additionalPrice: c.additionalPrice == null ? null : Number(c.additionalPrice),
  }));
}

function toSizes(rows: SizeRowFromDb[], preorders?: PreorderCount): AdminSize[] {
  return rows.map((v) => ({
    id: v.id,
    value: v.value,
    colorId: v.colorId,
    size: v.size,
    quantity: v.inventory,
    additionalPrice: v.additionalPrice == null ? null : Number(v.additionalPrice),
    preordered: preorders?.bySize.get(v.id) ?? 0,
  }));
}

type PreorderCount = { total: number; paid: number; bySize: Map<string, number> };

/**
 * Units on live preorder lines, per product and per size.
 *
 * Read off OrderItem.isPreorder, the snapshot taken at checkout, so the count
 * survives the product coming off preorder. A line whose payment failed,
 * lapsed or was refused, or whose order was cancelled, is not a preorder
 * anyone is waiting on.
 */
async function loadPreorderCounts(productId?: string): Promise<Map<string, PreorderCount>> {
  const rows = await prisma.orderItem.findMany({
    where: {
      isPreorder: true,
      ...(productId ? { productId } : {}),
      order: {
        paymentStatus: { notIn: ["FAILED", "EXPIRED", "REJECTED", "REFUNDED"] },
        fulfillmentStatus: { not: "CANCELLED" },
      },
    },
    select: { productId: true, variantId: true, quantity: true, order: { select: { paymentStatus: true } } },
  });
  const counts = new Map<string, PreorderCount>();
  for (const r of rows) {
    let c = counts.get(r.productId);
    if (!c) counts.set(r.productId, (c = { total: 0, paid: 0, bySize: new Map() }));
    c.total += r.quantity;
    if (r.order.paymentStatus === "PAID") c.paid += r.quantity;
    if (r.variantId) c.bySize.set(r.variantId, (c.bySize.get(r.variantId) ?? 0) + r.quantity);
  }
  return counts;
}

// -----------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------

// Estimated COGS ratio — Product has no `cost` column, so cost-basis figures
// (inventory value at cost) are approximated. Flagged "est." in the UI.
const COST_RATIO = 0.45;

const dollars0 = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const dollars2 = (n: number) =>
  `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const shortDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
});
const monthShort = new Intl.DateTimeFormat("en-US", { month: "short" });
const monthFull = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" });

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  const a = parts[0]?.[0] ?? "";
  const b = parts.length > 1 ? parts[parts.length - 1][0] : "";
  return (a + b || a || "♡").toUpperCase();
}

function deriveStatus(f: FulfillmentStatus, p: PaymentStatus): AdminOrderStatus {
  if (p === "REFUNDED") return "Refunded";
  switch (f) {
    case "PROCESSING":
      return "Processing";
    case "SHIPPED":
      return "Shipped";
    case "DELIVERED":
      return "Delivered";
    case "CANCELLED":
      return "Cancelled";
    default:
      return "Pending"; // UNFULFILLED
  }
}

// An order contributes to revenue unless it was cancelled or refunded.
function countsAsRevenue(f: FulfillmentStatus, p: PaymentStatus): boolean {
  return f !== "CANCELLED" && p !== "REFUNDED";
}

function channelFor(paymentMethod: string | null): string {
  const m = (paymentMethod ?? "").toLowerCase();
  if (m.includes("cod") || m.includes("cash")) return "COD";
  if (m.includes("card") || m.includes("credit") || m.includes("wipay")) return "Card";
  return "Online";
}

function pctChange(current: number, prior: number): number | null {
  if (prior <= 0) return current > 0 ? 100 : null;
  return Number((((current - prior) / prior) * 100).toFixed(1));
}

// -----------------------------------------------------------------------------
// Row shapes shared by the full admin load and the paged lists (admin-lists.ts)
// -----------------------------------------------------------------------------

export const ORDER_INCLUDE = {
  user: { select: { name: true, firstName: true, lastName: true, email: true } },
  orderItems: {
    include: {
      product: {
        select: {
          name: true,
          slug: true,
          isDigital: true,
          images: { orderBy: { position: "asc" }, take: 1, select: { imageUrl: true } },
        },
      },
      variant: { select: { value: true } },
    },
  },
} satisfies Prisma.OrderInclude;

export function toAdminOrder(
  o: Prisma.OrderGetPayload<{ include: typeof ORDER_INCLUDE }>,
): AdminOrder {
  const subtotal = Number(o.subtotal);
  const shippingFee = Number(o.shippingCost);
  const total = Number(o.total);
  const discount = Math.max(0, Number((subtotal + shippingFee - total).toFixed(2)));
  const status = deriveStatus(o.fulfillmentStatus, o.paymentStatus);
  const name = customerName(o.user);

  return {
    id: o.id,
    orderNumber: o.orderNumber,
    status,
    date: shortDate.format(o.createdAt),
    customer: { name, email: o.user.email, initials: initials(name) },
    shipTo: resolveShipTo(o),
    channel: channelFor(o.paymentMethod),
    delivery: deliveryFor(o.notes),
    paymentMethod: o.paymentMethod ?? "Not recorded",
    subtotal,
    shippingFee,
    discount,
    total,
    needsAction: status === "Pending" || status === "Processing",
    paymentStatus: o.paymentStatus,
    hasDigital: o.orderItems.some((it) => it.product.isDigital),
    hasPreorder: o.orderItems.some((it) => it.isPreorder),
    items: o.orderItems.map((it) => {
      const price = Number(it.price);
      return {
        id: it.id,
        name: it.product.name,
        slug: it.product.slug,
        variant: it.variant?.value ?? null,
        qty: it.quantity,
        price,
        lineTotal: Number((price * it.quantity).toFixed(2)),
        img: it.product.images[0]?.imageUrl ?? null,
        isPreorder: it.isPreorder,
      };
    }),
  };
}

export const PAYMENT_SELECT = {
  id: true,
  orderNumber: true,
  total: true,
  paymentStatus: true,
  paymentExpiresAt: true,
  paymentRejectionReason: true,
  createdAt: true,
  shipName: true,
  user: { select: { name: true, firstName: true, lastName: true } },
  paymentReceipts: {
    orderBy: { uploadedAt: "desc" },
    select: { id: true, status: true, uploadedAt: true },
  },
} satisfies Prisma.OrderSelect;

export function toAdminPayment(
  o: Prisma.OrderGetPayload<{ select: typeof PAYMENT_SELECT }>,
): AdminPayment {
  return {
    orderId: o.id,
    orderNumber: o.orderNumber,
    // The name the order actually shipped under, falling back to the
    // account — an order placed for someone else shows the right person.
    customer:
      o.shipName ||
      o.user?.name ||
      [o.user?.firstName, o.user?.lastName].filter(Boolean).join(" ") ||
      "Not recorded",
    amount: Number(o.total),
    paymentStatus: o.paymentStatus,
    expiresAt: o.paymentExpiresAt ? o.paymentExpiresAt.toISOString() : null,
    rejectionReason: o.paymentRejectionReason,
    placedLabel: o.createdAt.toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }),
    receipts: o.paymentReceipts.map((r) => ({
      id: r.id,
      status: r.status,
      uploadedLabel: r.uploadedAt.toLocaleString("en-GB", {
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
      }),
    })),
  };
}

export const RETURN_INCLUDE = {
  order: { select: { orderNumber: true } },
  user: { select: { name: true, firstName: true, lastName: true, email: true } },
  orderItem: {
    select: {
      product: { select: { name: true } },
      variant: { select: { value: true } },
    },
  },
} satisfies Prisma.ReturnRequestInclude;

export function toAdminReturn(
  r: Prisma.ReturnRequestGetPayload<{ include: typeof RETURN_INCLUDE }>,
): AdminReturn {
  return {
    id: r.id,
    reference: r.reference,
    status: r.status,
    orderNumber: r.order.orderNumber,
    customerName: customerName(r.user),
    customerEmail: r.user.email,
    itemName: r.orderItem.product.name,
    variant: r.orderItem.variant?.value ?? null,
    reason: r.reason,
    notes: r.notes,
    resolution: r.resolution,
    dateLabel: shortDate.format(r.createdAt),
  };
}

// -----------------------------------------------------------------------------
// Main query
// -----------------------------------------------------------------------------

/** Most recent audit rows shown on the Activity screen. */
const AUDIT_PAGE_SIZE = 200;

/** The Overview lists at most this many orders needing attention. */
const OVERVIEW_ATTENTION_LIMIT = 6;

const dateTime = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

export async function getAdminData(
  /** SUPERADMIN unlocks the audit log; anything else gets an empty array. */
  role: "ADMIN" | "SUPERADMIN" = "ADMIN",
): Promise<AdminData> {
  const now = new Date();
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 864e5);

  // Settle lapsed bank transfers before reading anything. This is the one
  // place worth doing it in bulk: the payload below already includes every
  // bank transfer order AND the stock figures the releases change, so a stale
  // sweep would show an admin reserved stock that is actually free. Awaited
  // rather than fired in the background, because an un-awaited promise here
  // can be killed when the response finishes.
  const expired = await sweepExpiredOrders(now);
  if (expired > 0) {
    console.log(`[bank-transfer] expired ${expired} lapsed order(s) on admin load`);
  }
  // First day of the month, 11 months back → start of a trailing-12-month window.
  const trendStart = new Date(now.getFullYear(), now.getMonth() - 11, 1);

  const [
    lightOrders,
    attentionOrderRows,
    itemRows,
    productRows,
    sold30Rows,
    categoryRows,
    promoRows,
    ordersNeedingAction,
    paymentsToReview,
    openReturns,
    subscriberRows,
    auditRows,
    preorderCounts,
    popupRows,
  ] = await Promise.all([
    // Light pass over every order — powers all-time totals + the monthly trend.
    prisma.order.findMany({
      select: {
        createdAt: true,
        total: true,
        fulfillmentStatus: true,
        paymentStatus: true,
      },
    }),
    // Orders waiting on the owner, for the Overview's attention list. The
    // Orders tab pages through everything itself (admin-lists.ts).
    prisma.order.findMany({
      where: NEEDS_ACTION_WHERE,
      orderBy: { createdAt: "desc" },
      take: OVERVIEW_ATTENTION_LIMIT,
      include: ORDER_INCLUDE,
    }),
    // Every line item — powers category sales, top products, units, product revenue.
    prisma.orderItem.findMany({
      select: {
        quantity: true,
        price: true,
        productId: true,
        product: {
          select: {
            name: true,
            sku: true,
            category: { select: { name: true } },
            images: { orderBy: { position: "asc" }, take: 1, select: { imageUrl: true } },
          },
        },
        order: { select: { fulfillmentStatus: true, paymentStatus: true } },
      },
    }),
    // Catalog for the Inventory view.
    prisma.product.findMany({
      orderBy: { name: "asc" },
      select: {
        variants: SIZE_SELECT,
        colors: COLOR_SELECT,
        id: true,
        name: true,
        sku: true,
        price: true,
        compareAtPrice: true,
        inventory: true,
        lowStockThreshold: true,
        active: true,
        featured: true,
        material: true,
        careInstructions: true,
        isDigital: true,
        digitalFileKey: true,
        digitalFileName: true,
        isPreorder: true,
        shortDescription: true,
        description: true,
        categoryId: true,
        category: { select: { name: true } },
        images: { orderBy: { position: "asc" }, take: 1, select: { imageUrl: true } },
      },
    }),
    // Units sold per product over the trailing 30 days.
    prisma.orderItem.groupBy({
      by: ["productId"],
      where: { order: { createdAt: { gte: thirtyDaysAgo } } },
      _sum: { quantity: true },
    }),
    // Category options for the add/edit product form, and the rows the
    // Categories view manages. Product counts are derived client-side from the
    // catalog above — it is every product, unfiltered, so the two always agree.
    prisma.category.findMany({
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        slug: true,
        description: true,
        imageUrl: true,
        seoTitle: true,
        seoDescription: true,
        isJewelry: true,
      },
    }),
    // Promo codes for the Promos view. Newest first: the one just created is
    // the one you want to see.
    prisma.discountCode.findMany({
      orderBy: { createdAt: "desc" },
      include: { excludedCategories: { select: { id: true } } },
    }),
    // Sidebar badges. Counted in the database so they hold however many
    // orders there are; the lists themselves are paged (admin-lists.ts).
    prisma.order.count({ where: NEEDS_ACTION_WHERE }),
    prisma.order.count({ where: { paymentStatus: "PAYMENT_SUBMITTED" } }),
    prisma.returnRequest.count({ where: OPEN_RETURNS_WHERE }),
    // Newsletter list for the Subscribers view. Newest first, and unsubscribed
    // rows are included — the view has to show them so an address can be
    // resubscribed or cleared out.
    prisma.newsletterSubscriber.findMany({
      orderBy: { subscribedAt: "desc" },
      select: {
        id: true,
        email: true,
        source: true,
        subscribedAt: true,
        unsubscribedAt: true,
      },
    }),
    // Audit log — only queried at all for a SUPERADMIN.
    role === "SUPERADMIN"
      ? prisma.adminAuditLog.findMany({
          orderBy: { createdAt: "desc" },
          take: AUDIT_PAGE_SIZE,
        })
      : Promise.resolve([]),
    loadPreorderCounts(),
    // Popups for the Popups view, newest first.
    prisma.popup.findMany({ orderBy: { createdAt: "desc" }, select: POPUP_SELECT }),
  ]);

  // --- All-time + monthly trend ---------------------------------------------
  const monthKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}`;
  const buckets = new Map<string, { revenue: number; orders: number; date: Date }>();
  for (let i = 0; i < 12; i++) {
    const d = new Date(trendStart.getFullYear(), trendStart.getMonth() + i, 1);
    buckets.set(monthKey(d), { revenue: 0, orders: 0, date: d });
  }

  let allTimeRevenue = 0;
  const totalOrders = lightOrders.length;
  // Month-over-month: current calendar month vs the previous one.
  const curKey = monthKey(new Date(now.getFullYear(), now.getMonth(), 1));
  const prevKey = monthKey(new Date(now.getFullYear(), now.getMonth() - 1, 1));
  let curRev = 0;
  let prevRev = 0;
  let curOrders = 0;
  let prevOrders = 0;

  for (const o of lightOrders) {
    const revenue = countsAsRevenue(o.fulfillmentStatus, o.paymentStatus)
      ? Number(o.total)
      : 0;
    allTimeRevenue += revenue;

    const k = monthKey(o.createdAt);
    const bucket = buckets.get(k);
    if (bucket) {
      bucket.revenue += revenue;
      bucket.orders += 1;
    }
    if (k === curKey) {
      curRev += revenue;
      curOrders += 1;
    } else if (k === prevKey) {
      prevRev += revenue;
      prevOrders += 1;
    }
  }

  const trend: TrendPoint[] = [...buckets.values()].map((b) => ({
    label: monthShort.format(b.date),
    full: monthFull.format(b.date),
    revenue: Number(b.revenue.toFixed(2)),
    orders: b.orders,
  }));

  const aov = totalOrders > 0 ? allTimeRevenue / totalOrders : 0;
  const curAov = curOrders > 0 ? curRev / curOrders : 0;
  const prevAov = prevOrders > 0 ? prevRev / prevOrders : 0;

  const overviewKpis: Kpi[] = [
    {
      label: "Revenue",
      value: dollars0(allTimeRevenue),
      delta: pctChange(curRev, prevRev),
      hint: "all-time · MoM delta",
    },
    {
      label: "Orders",
      value: totalOrders.toLocaleString("en-US"),
      delta: pctChange(curOrders, prevOrders),
      hint: "all-time · MoM delta",
    },
    {
      label: "Avg Order Value",
      value: dollars2(aov),
      delta: pctChange(curAov, prevAov),
      hint: "month over month",
    },
    {
      label: "Conversion",
      value: "3.2%",
      delta: 0.4,
      hint: "est., no traffic data",
    },
  ];

  // --- Category sales, top products, units, product revenue -----------------
  const catMap = new Map<string, number>();
  const prodMap = new Map<
    string,
    { name: string; sku: string; img: string | null; revenue: number; units: number }
  >();
  let unitsSold = 0;
  let productRevenue = 0;

  for (const it of itemRows) {
    if (!countsAsRevenue(it.order.fulfillmentStatus, it.order.paymentStatus)) continue;
    const line = Number(it.price) * it.quantity;
    unitsSold += it.quantity;
    productRevenue += line;

    const cat = it.product.category?.name ?? "Uncategorized";
    catMap.set(cat, (catMap.get(cat) ?? 0) + line);

    const existing = prodMap.get(it.productId);
    if (existing) {
      existing.revenue += line;
      existing.units += it.quantity;
    } else {
      prodMap.set(it.productId, {
        name: it.product.name,
        sku: it.product.sku,
        img: it.product.images[0]?.imageUrl ?? null,
        revenue: line,
        units: it.quantity,
      });
    }
  }

  const catTotal = [...catMap.values()].reduce((a, b) => a + b, 0) || 1;
  const categorySales: CategorySale[] = [...catMap.entries()]
    .map(([name, revenue]) => ({
      name,
      revenue: Number(revenue.toFixed(2)),
      pct: Math.round((revenue / catTotal) * 100),
    }))
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 6);

  const topTotal = productRevenue || 1;
  const topProducts: TopProduct[] = [...prodMap.entries()]
    .map(([id, p]) => ({
      id,
      name: p.name,
      sku: p.sku,
      img: p.img,
      revenue: Number(p.revenue.toFixed(2)),
      units: p.units,
      pct: Math.round((p.revenue / topTotal) * 100),
    }))
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 8);

  // --- Inventory ------------------------------------------------------------
  const sold30Map = new Map<string, number>();
  for (const r of sold30Rows) sold30Map.set(r.productId, r._sum.quantity ?? 0);

  let inventoryValueCost = 0;
  let activeSkus = 0;

  const products: AdminProduct[] = productRows.map((p) => {
    const stock = p.inventory;
    const reorder = p.lowStockThreshold;
    const price = Number(p.price);
    // Neither a download nor a preorder has stock to run out of, so the usual
    // thresholds would brand it "Out of stock" forever.
    const status: StockStatus = p.isDigital
      ? "Digital"
      : p.isPreorder
        ? "Preorder"
        : stock <= 0
        ? "Out of stock"
        : stock <= reorder
          ? "Low stock"
          : "In stock";
    inventoryValueCost += stock * price * COST_RATIO;
    if (p.active) activeSkus += 1;

    return {
      id: p.id,
      name: p.name,
      sku: p.sku,
      category: p.category?.name ?? "Uncategorized",
      categoryId: p.categoryId,
      img: p.images[0]?.imageUrl ?? null,
      price,
      compareAtPrice: p.compareAtPrice == null ? null : Number(p.compareAtPrice),
      stock,
      reorder,
      sold30: sold30Map.get(p.id) ?? 0,
      status,
      shortDescription: p.shortDescription,
      description: p.description,
      material: p.material,
      careInstructions: p.careInstructions,
      featured: p.featured,
      active: p.active,
      isDigital: p.isDigital,
      digitalFileKey: p.digitalFileKey,
      digitalFileName: p.digitalFileName,
      sizeLabel: p.variants[0]?.name || null,
      sizes: toSizes(p.variants, preorderCounts.get(p.id)),
      colors: toColors(p.colors),
      isPreorder: p.isPreorder,
      preordered: preorderCounts.get(p.id)?.total ?? 0,
      preorderedPaid: preorderCounts.get(p.id)?.paid ?? 0,
    };
  });

  const analyticsKpis: Kpi[] = [
    {
      label: "Units Sold",
      value: unitsSold.toLocaleString("en-US"),
      delta: null,
      hint: "all-time",
    },
    {
      label: "Product Revenue",
      value: dollars0(productRevenue),
      delta: null,
      hint: "all-time line items",
    },
    {
      label: "Inventory Value",
      value: dollars0(inventoryValueCost),
      delta: null,
      hint: "est. at cost",
    },
    {
      label: "Active SKUs",
      value: activeSkus.toLocaleString("en-US"),
      delta: null,
      hint: `of ${productRows.length} products`,
    },
  ];

  // --- Overview attention list --------------------------------------------
  const orders: AdminOrder[] = attentionOrderRows.map(toAdminOrder);

  // --- Acquisition channels (est. — no traffic source) ----------------------
  const channels: Channel[] = [
    { label: "Instagram", value: 38, color: "var(--color-pink)" },
    { label: "Direct", value: 24, color: "var(--color-gold)" },
    { label: "Google", value: 22, color: "var(--color-blush)" },
    { label: "Referral", value: 16, color: "var(--color-pink-deep)" },
  ];

  return {
    overviewKpis,
    analyticsKpis,
    trend,
    categorySales,
    channels,
    orders,
    products,
    topProducts,
    categories: categoryRows,
    promos: promoRows.map((p) => ({
      id: p.id,
      code: p.code,
      percentageOff: p.percentageOff,
      amountOff: p.amountOff == null ? null : Number(p.amountOff),
      active: p.active,
      usageLimit: p.usageLimit,
      perUserLimit: p.perUserLimit,
      timesUsed: p.timesUsed,
      excludedCategoryIds: p.excludedCategories.map((c) => c.id),
      expiresAt: p.expiresAt ? p.expiresAt.toISOString() : null,
    })),
    badges: { ordersNeedingAction, paymentsToReview, openReturns },
    popups: popupRows.map(toAdminPopup),
    subscribers: subscriberRows.map((s) => ({
      id: s.id,
      email: s.email,
      source: s.source,
      subscribedAt: s.subscribedAt.toISOString(),
      unsubscribedAt: s.unsubscribedAt ? s.unsubscribedAt.toISOString() : null,
    })),
    auditLog: auditRows.map((a) => ({
      id: a.id,
      actorEmail: a.actorEmail,
      action: a.action,
      entityType: a.entityType,
      entityId: a.entityId,
      summary: a.summary,
      ip: a.ip,
      timeLabel: dateTime.format(a.createdAt),
    })),
  };
}

// -----------------------------------------------------------------------------
// Single product → AdminProduct (used by the create/update API routes to return
// a fully-shaped row the client can merge into state).
// -----------------------------------------------------------------------------

export async function getAdminProduct(id: string): Promise<AdminProduct | null> {
  const thirtyDaysAgo = new Date(Date.now() - 30 * 864e5);
  const [p, sold, preorderCounts] = await Promise.all([
    prisma.product.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        sku: true,
        price: true,
        compareAtPrice: true,
        inventory: true,
        lowStockThreshold: true,
        active: true,
        featured: true,
        material: true,
        careInstructions: true,
        isDigital: true,
        digitalFileKey: true,
        digitalFileName: true,
        isPreorder: true,
        shortDescription: true,
        description: true,
        categoryId: true,
        category: { select: { name: true } },
        images: { orderBy: { position: "asc" }, take: 1, select: { imageUrl: true } },
        variants: SIZE_SELECT,
        colors: COLOR_SELECT,
      },
    }),
    prisma.orderItem.aggregate({
      where: { productId: id, order: { createdAt: { gte: thirtyDaysAgo } } },
      _sum: { quantity: true },
    }),
    loadPreorderCounts(id),
  ]);
  if (!p) return null;

  const stock = p.inventory;
  const reorder = p.lowStockThreshold;
  let status: StockStatus;
  // Neither a download nor a preorder has stock to run out of.
  if (p.isDigital) status = "Digital";
  else if (p.isPreorder) status = "Preorder";
  else if (stock <= 0) status = "Out of stock";
  else if (stock <= reorder) status = "Low stock";
  else status = "In stock";

  return {
    id: p.id,
    name: p.name,
    sku: p.sku,
    category: p.category?.name ?? "Uncategorized",
    categoryId: p.categoryId,
    img: p.images[0]?.imageUrl ?? null,
    price: Number(p.price),
    compareAtPrice: p.compareAtPrice == null ? null : Number(p.compareAtPrice),
    stock,
    reorder,
    sold30: sold._sum.quantity ?? 0,
    status,
    shortDescription: p.shortDescription,
    description: p.description,
    material: p.material,
    careInstructions: p.careInstructions,
    featured: p.featured,
    active: p.active,
    isDigital: p.isDigital,
    digitalFileKey: p.digitalFileKey,
    digitalFileName: p.digitalFileName,
    sizeLabel: p.variants[0]?.name || null,
    sizes: toSizes(p.variants, preorderCounts.get(p.id)),
    colors: toColors(p.colors),
    isPreorder: p.isPreorder,
    preordered: preorderCounts.get(p.id)?.total ?? 0,
    preorderedPaid: preorderCounts.get(p.id)?.paid ?? 0,
  };
}
