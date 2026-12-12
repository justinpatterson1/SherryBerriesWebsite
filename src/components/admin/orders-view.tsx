"use client";

import { useEffect, useState } from "react";
import type { AdminOrder } from "@/lib/queries/admin";
import type { OrdersPage } from "@/lib/queries/admin-lists";
import { ADMIN_PAGE_SIZE, ORDERS_TABS, type OrdersTab } from "@/lib/admin/list-filters";
import {
  AdminCard,
  DeliveryBadge,
  PreorderBadge,
  OrderStatusBadge,
  Pagination,
  ProductThumb,
  money,
  ICONS,
} from "@/components/admin/shared";
import { useAdminPage } from "@/components/admin/use-admin-page";

export type { OrdersTab };

/** What the Orders tab is showing. Held by the parent so it survives a trip to an order and back. */
export type OrdersListState = { tab: OrdersTab; query: string; page: number };

/** Wait this long after the last keystroke before searching. */
const SEARCH_DEBOUNCE_MS = 300;

function Thumbs({ items }: { items: AdminOrder["items"] }) {
  const shown = items.slice(0, 3);
  const extra = items.length - shown.length;
  return (
    <div className="flex items-center">
      <div className="flex -space-x-3">
        {shown.map((it) => (
          <span
            key={it.id}
            className="w-9 h-9 rounded-lg border border-white/12 bg-canvas-2 overflow-hidden ring-2 ring-card light:border-[rgba(26,13,18,0.1)]"
            title={it.name}
          >
            <ProductThumb src={it.img} alt={it.name} />
          </span>
        ))}
      </div>
      {extra > 0 && <span className="ml-2 font-sans text-[11px] text-ink-faint">+{extra}</span>}
    </div>
  );
}

export function OrdersView({
  state,
  onStateChange,
  onOpenOrder,
  onNeedsAction,
}: {
  state: OrdersListState;
  onStateChange: (next: OrdersListState) => void;
  onOpenOrder: (order: AdminOrder) => void;
  /** Reports the live "needs action" count, for the sidebar badge. */
  onNeedsAction: (count: number) => void;
}) {
  const { tab, query, page } = state;
  // The box updates as you type; the search itself waits for a pause.
  const [draft, setDraft] = useState(query);
  useEffect(() => {
    if (draft.trim() === query.trim()) return;
    const t = setTimeout(() => onStateChange({ tab, query: draft, page: 1 }), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [draft, query, tab, onStateChange]);

  const params = new URLSearchParams({ tab, page: String(page) });
  if (query.trim()) params.set("q", query.trim());
  const { data, loading, failed, reload } = useAdminPage<OrdersPage>(
    `/api/admin/orders?${params}`,
  );

  useEffect(() => {
    if (data) onNeedsAction(data.needsAction);
  }, [data, onNeedsAction]);

  const rows = data?.rows ?? [];
  const goToPage = (p: number) => {
    onStateChange({ ...state, page: p });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="font-display text-[30px] leading-none text-ink">Orders</h1>
        <p className="mt-2 font-sans text-[13px] text-ink-dim">
          {data ? `${data.counts.All.toLocaleString("en-US")} orders` : "Loading orders…"}
          {query.trim() ? " match your search" : ""}. Click any row to manage it.
        </p>
      </header>

      <div className="flex flex-col gap-4">
        {/* Search */}
        <div className="relative max-w-[420px]">
          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-faint [&_svg]:w-[18px] [&_svg]:h-[18px]">
            {ICONS.search}
          </span>
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={100}
            placeholder="Search order #, customer, or email"
            aria-label="Search all orders"
            className="w-full h-11 pl-11 pr-3.5 rounded-full border border-white/12 bg-white/[0.03] font-sans text-[13px] text-ink placeholder:text-ink-faint outline-none transition-[border-color] duration-200 focus:border-pink light:bg-white light:border-[rgba(26,13,18,0.12)]"
          />
        </div>

        {/* Tabs */}
        <div className="flex gap-2 overflow-x-auto pb-1">
          {ORDERS_TABS.map((t) => {
            const active = tab === t;
            const count = data?.counts[t] ?? 0;
            return (
              <button
                key={t}
                type="button"
                onClick={() => onStateChange({ ...state, tab: t, page: 1 })}
                className={
                  "inline-flex items-center gap-2 py-2 px-3.5 rounded-full whitespace-nowrap cursor-pointer " +
                  "font-sans text-[12px] font-bold tracking-[0.08em] uppercase border transition-colors duration-200 " +
                  (active
                    ? "bg-ink text-canvas border-ink"
                    : "bg-transparent text-ink-dim border-white/12 hover:text-ink hover:border-blush light:border-[rgba(26,13,18,0.12)]")
                }
              >
                {t}
                <span
                  className={
                    "grid place-items-center min-w-[18px] h-[18px] px-1 rounded-full text-[10px] " +
                    (active ? "bg-canvas/20 text-canvas" : "bg-white/[0.08] text-ink-faint light:bg-[rgba(26,13,18,0.08)]")
                  }
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <AdminCard bodyClassName="p-0">
        <div className="overflow-x-auto">
          <div className="min-w-[860px]">
            {/* Head */}
            <div className="grid grid-cols-[1.6fr_1fr_0.8fr_0.8fr_0.9fr_0.8fr] gap-4 px-5 py-3 border-b border-white/[0.06] font-sans text-[10px] font-bold tracking-[0.14em] uppercase text-ink-faint light:border-[rgba(26,13,18,0.06)]">
              <span>Customer</span>
              <span>Items</span>
              <span>Channel</span>
              <span>Delivery</span>
              <span>Status</span>
              <span className="text-right">Total</span>
            </div>
            {failed && !data ? (
              <p className="p-8 text-center font-sans text-[13px] text-ink-faint">
                Couldn&apos;t load orders.{" "}
                <button type="button" onClick={reload} className="text-blush underline cursor-pointer bg-transparent border-0 p-0">
                  Try again
                </button>
              </p>
            ) : !data ? (
              <p className="p-8 text-center font-sans text-[13px] text-ink-faint">Loading orders…</p>
            ) : rows.length === 0 ? (
              <p className="p-8 text-center font-sans text-[13px] text-ink-faint">
                No orders match your filters.
              </p>
            ) : (
              <ul aria-busy={loading} className={loading ? "opacity-50 transition-opacity" : "transition-opacity"}>
                {rows.map((o) => (
                  <li key={o.id}>
                    <button
                      type="button"
                      onClick={() => onOpenOrder(o)}
                      className="w-full grid grid-cols-[1.6fr_1fr_0.8fr_0.8fr_0.9fr_0.8fr] gap-4 items-center px-5 py-3.5 text-left cursor-pointer border-b border-white/[0.04] transition-colors duration-150 hover:bg-white/[0.04] last:border-0 light:border-[rgba(26,13,18,0.04)] light:hover:bg-[rgba(26,13,18,0.04)]"
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <span className="w-9 h-9 grid place-items-center rounded-full bg-gradient-to-br from-pink to-pink-deep text-white font-sans text-[11px] font-bold shrink-0">
                          {o.customer.initials}
                        </span>
                        <span className="min-w-0">
                          <span className="block font-sans text-[13px] font-medium text-ink truncate">
                            {o.customer.name}
                          </span>
                          <span className="block font-sans text-[11px] text-ink-faint truncate">
                            {o.orderNumber} · {o.customer.email}
                          </span>
                        </span>
                      </span>
                      <span>
                        <Thumbs items={o.items} />
                      </span>
                      <span className="font-sans text-[12px] text-ink-dim">{o.channel}</span>
                      <span className="flex flex-col items-start gap-1.5">
                        <DeliveryBadge delivery={o.delivery} />
                        {o.hasPreorder && <PreorderBadge />}
                      </span>
                      <span>
                        <OrderStatusBadge status={o.status} />
                      </span>
                      <span className="font-display text-[15px] text-ink text-right">{money(o.total)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </AdminCard>

      {data && (
        <Pagination
          page={data.page}
          pageCount={data.pageCount}
          total={data.total}
          pageSize={ADMIN_PAGE_SIZE}
          noun="orders"
          onPage={goToPage}
          disabled={loading}
        />
      )}
      {failed && data && (
        <p className="font-sans text-[12px] text-pink m-0">
          Couldn&apos;t load that page.{" "}
          <button type="button" onClick={reload} className="text-blush underline cursor-pointer bg-transparent border-0 p-0">
            Try again
          </button>
        </p>
      )}
    </div>
  );
}
