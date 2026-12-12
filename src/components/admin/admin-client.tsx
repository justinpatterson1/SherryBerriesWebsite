"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  AdminCategory,
  AdminData,
  AdminOrder,
  AdminOrderStatus,
  AdminProduct,
  AdminPromo,
  AdminPopup,
  AdminSubscriber,
  AdminReturn,
} from "@/lib/queries/admin";
import type { CategoryFormData, ProductFormData } from "@/lib/admin/options";
import type { PromoFormData } from "@/lib/admin/promo-validate";
import type { PopupFormData } from "@/lib/admin/popup-validate";
import { ICONS } from "@/components/admin/shared";
import { OverviewView } from "@/components/admin/overview-view";
import {
  OrdersView,
  type OrdersListState,
  type OrdersTab,
} from "@/components/admin/orders-view";
import { OrderDetailView } from "@/components/admin/order-detail-view";
import { InventoryView } from "@/components/admin/inventory-view";
import { CategoriesView } from "@/components/admin/categories-view";
import { AdminReturnsView } from "@/components/admin/returns-view";
import { PromosView } from "@/components/admin/promos-view";
import { PopupsView } from "@/components/admin/popups-view";
import { SubscribersView } from "@/components/admin/subscribers-view";
import { PaymentsView } from "@/components/admin/payments-view";
import { AnalyticsView } from "@/components/admin/analytics-view";
import { ActivityView } from "@/components/admin/activity-view";
import { ConversationsView } from "@/components/admin/conversations-view";
import { useTheme } from "@/components/providers/use-theme";

type View =
  | "overview"
  | "orders"
  | "order-detail"
  | "inventory"
  | "categories"
  | "returns"
  | "promos"
  | "popups"
  | "subscribers"
  | "conversations"
  | "payments"
  | "analytics"
  | "activity";


const SIDEBAR: { view: View; label: string; icon: keyof typeof ICONS }[] = [
  { view: "overview", label: "Overview", icon: "overview" },
  { view: "orders", label: "Orders", icon: "orders" },
  { view: "inventory", label: "Inventory", icon: "inventory" },
  { view: "categories", label: "Categories", icon: "categories" },
  { view: "returns", label: "Returns", icon: "returns" },
  { view: "promos", label: "Promo codes", icon: "promos" },
  { view: "popups", label: "Popups", icon: "popups" },
  { view: "payments", label: "Payments", icon: "payments" },
  { view: "subscribers", label: "Newsletter", icon: "subscribers" },
  { view: "conversations", label: "Conversations", icon: "conversations" },
  { view: "analytics", label: "Analytics", icon: "analytics" },
  { view: "activity", label: "Activity", icon: "activity" },
];

export function AdminClient({
  data,
  admin,
}: {
  data: AdminData;
  admin: { name: string; email: string; role: "ADMIN" | "SUPERADMIN" };
}) {
  // The Activity tab is SUPERADMIN-only. The rows are already withheld at the
  // query for anyone else, so this hides a tab that would always be empty
  // rather than being the thing that enforces the restriction.
  const canSeeActivity = admin.role === "SUPERADMIN";
  const sidebarItems = canSeeActivity
    ? SIDEBAR
    : SIDEBAR.filter((i) => i.view !== "activity");
  const [view, setView] = useState<View>("overview");
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const { theme, toggleTheme } = useTheme();
  const [confirmDiscard, setConfirmDiscard] = useState<null | (() => void)>(null);

  // Live, editable copies so status updates + inventory edits re-render in place.
  // `orders` starts as the Overview's attention list and gains every order
  // opened from a page of the Orders tab, so the detail view can find it.
  const [orders, setOrders] = useState<AdminOrder[]>(data.orders);
  const [products, setProducts] = useState<AdminProduct[]>(data.products);
  // Held in state, not read from `data`, so a category added here is selectable
  // in the product form immediately — without a page reload.
  const [categories, setCategories] = useState<AdminCategory[]>(data.categories);
  const [promos, setPromos] = useState<AdminPromo[]>(data.promos);
  const [popups, setPopups] = useState<AdminPopup[]>(data.popups);
  const [subscribers, setSubscribers] = useState<AdminSubscriber[]>(data.subscribers);
  // Seeded from database counts; each list reports fresh ones as it loads.
  const [badges, setBadges] = useState(data.badges);
  const setOrdersBadge = useCallback(
    (n: number) => setBadges((b) => ({ ...b, ordersNeedingAction: n })),
    [],
  );
  const setPaymentsBadge = useCallback(
    (n: number) => setBadges((b) => ({ ...b, paymentsToReview: n })),
    [],
  );
  const setReturnsBadge = useCallback(
    (n: number) => setBadges((b) => ({ ...b, openReturns: n })),
    [],
  );

  // Toast
  const [toast, setToast] = useState<{ msg: string; id: number } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = useCallback((msg: string) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ msg, id: Date.now() });
    toastTimer.current = setTimeout(() => setToast(null), 2600);
  }, []);

  // Theme now lives in one place. The navbar renders on /admin too (there is no
  // admin layout), so both toggles are on screen at once and have to agree —
  // the shared hook keeps them in step and does the persisting.

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [view]);

  // What the Orders tab shows. Every way into Orders goes through goto, which
  // starts it fresh, so a link that asked for Preorders does not leave the next
  // visit filtered. Back from an order keeps it, so you land on the same page.
  const [ordersList, setOrdersList] = useState<OrdersListState>({
    tab: "All",
    query: "",
    page: 1,
  });
  // Remounts the Orders view on goto, so its search box clears with the state.
  const [ordersKey, setOrdersKey] = useState(0);
  const goto = useCallback((v: View, tab: OrdersTab = "All") => {
    setOrdersList({ tab, query: "", page: 1 });
    setOrdersKey((k) => k + 1);
    setView(v);
  }, [setOrdersList, setOrdersKey, setView]);

  const openOrder = useCallback((order: AdminOrder) => {
    setOrders((prev) =>
      prev.some((o) => o.id === order.id)
        ? prev.map((o) => (o.id === order.id ? order : o))
        : [...prev, order],
    );
    setSelectedOrderId(order.id);
    setView("order-detail");
  }, [setOrders, setSelectedOrderId, setView]);

  // --- Mutations ------------------------------------------------------------
  const updateOrderStatus = useCallback(
    async (id: string, status: AdminOrderStatus): Promise<boolean> => {
      try {
        const res = await fetch("/api/admin/orders", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ orderId: id, status }),
        });
        if (!res.ok) throw new Error();
        const needsAction = status === "Pending" || status === "Processing";
        const before = orders.find((o) => o.id === id);
        if (before && before.needsAction !== needsAction) {
          setBadges((b) => ({
            ...b,
            ordersNeedingAction: b.ordersNeedingAction + (needsAction ? 1 : -1),
          }));
        }
        setOrders((prev) =>
          prev.map((o) => (o.id === id ? { ...o, status, needsAction } : o)),
        );
        showToast(`Order updated to ${status}`);
        return true;
      } catch {
        showToast("Couldn't update the order. Try again.");
        return false;
      }
    },
    [showToast, orders],
  );

  const markOrderPaid = useCallback(
    async (id: string): Promise<boolean> => {
      try {
        const res = await fetch("/api/admin/orders", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ orderId: id, action: "markPaid" }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || "");
        setOrders((prev) =>
          prev.map((o) => (o.id === id ? { ...o, paymentStatus: "PAID" as const } : o)),
        );
        const order = orders.find((o) => o.id === id);
        showToast(
          order?.hasDigital
            ? "Payment recorded. The download is unlocked and the buyer has been emailed."
            : "Payment recorded.",
        );
        return true;
      } catch (e) {
        showToast(
          e instanceof Error && e.message
            ? e.message
            : "Couldn't record the payment. Try again.",
        );
        return false;
      }
    },
    [showToast, orders],
  );

  const saveInventory = useCallback(
    async (edits: { id: string; price: number; stock: number }[]): Promise<boolean> => {
      try {
        const res = await fetch("/api/admin/inventory", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ edits }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error();
        const map = new Map<string, { price: number; stock: number; status: AdminProduct["status"] }>(
          json.products.map((p: { id: string; price: number; stock: number; status: AdminProduct["status"] }) => [
            p.id,
            p,
          ]),
        );
        setProducts((prev) =>
          prev.map((p) => {
            const u = map.get(p.id);
            return u ? { ...p, price: u.price, stock: u.stock, status: u.status } : p;
          }),
        );
        showToast(`Saved ${edits.length} change${edits.length === 1 ? "" : "s"}`);
        return true;
      } catch {
        showToast("Couldn't save changes. Try again.");
        return false;
      }
    },
    [showToast],
  );

  const createProduct = useCallback(
    async (data: ProductFormData): Promise<boolean> => {
      try {
        const res = await fetch("/api/admin/products", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        });
        const json = await res.json();
        if (!res.ok || !json.product) throw new Error(json.error);
        const created = json.product as AdminProduct;
        setProducts((prev) => [created, ...prev].sort((a, b) => a.name.localeCompare(b.name)));
        showToast(`Added “${created.name}”`);
        return true;
      } catch (e) {
        showToast(e instanceof Error && e.message ? e.message : "Couldn't add the product.");
        return false;
      }
    },
    [showToast],
  );

  const updateProduct = useCallback(
    async (id: string, data: ProductFormData): Promise<boolean> => {
      try {
        const res = await fetch("/api/admin/products", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id, ...data }),
        });
        const json = await res.json();
        if (!res.ok || !json.product) throw new Error(json.error);
        const next = json.product as AdminProduct;
        setProducts((prev) => prev.map((p) => (p.id === id ? next : p)));
        showToast(`Updated “${next.name}”`);
        return true;
      } catch (e) {
        showToast(e instanceof Error && e.message ? e.message : "Couldn't update the product.");
        return false;
      }
    },
    [showToast],
  );

  const deleteProduct = useCallback(
    async (id: string): Promise<boolean> => {
      try {
        const res = await fetch(`/api/admin/products?id=${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error);
        setProducts((prev) => prev.filter((p) => p.id !== id));
        showToast("Product deleted");
        return true;
      } catch (e) {
        showToast(e instanceof Error && e.message ? e.message : "Couldn't delete the product.");
        return false;
      }
    },
    [showToast],
  );

  const createCategory = useCallback(
    async (data: CategoryFormData): Promise<boolean> => {
      try {
        const res = await fetch("/api/admin/categories", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        });
        const json = await res.json();
        if (!res.ok || !json.category) throw new Error(json.error);
        setCategories((prev) =>
          [json.category as AdminCategory, ...prev].sort((a, b) => a.name.localeCompare(b.name)),
        );
        showToast(`Added “${json.category.name}”`);
        return true;
      } catch (e) {
        showToast(e instanceof Error && e.message ? e.message : "Couldn't add the category.");
        return false;
      }
    },
    [showToast],
  );

  const updateCategory = useCallback(
    async (id: string, data: CategoryFormData): Promise<boolean> => {
      try {
        const res = await fetch("/api/admin/categories", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id, ...data }),
        });
        const json = await res.json();
        if (!res.ok || !json.category) throw new Error(json.error);
        const next = json.category as AdminCategory;
        setCategories((prev) =>
          prev.map((c) => (c.id === id ? next : c)).sort((a, b) => a.name.localeCompare(b.name)),
        );
        // A renamed category is stamped on every product row that shows it.
        setProducts((prev) =>
          prev.map((p) => (p.categoryId === id ? { ...p, category: next.name } : p)),
        );
        showToast(`Updated “${next.name}”`);
        return true;
      } catch (e) {
        showToast(e instanceof Error && e.message ? e.message : "Couldn't update the category.");
        return false;
      }
    },
    [showToast],
  );

  const deleteCategory = useCallback(
    async (id: string): Promise<boolean> => {
      try {
        const res = await fetch(`/api/admin/categories?id=${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error);
        setCategories((prev) => prev.filter((c) => c.id !== id));
        showToast("Category deleted");
        return true;
      } catch (e) {
        showToast(e instanceof Error && e.message ? e.message : "Couldn't delete the category.");
        return false;
      }
    },
    [showToast],
  );

  const createPopup = useCallback(
    async (data: PopupFormData): Promise<boolean> => {
      try {
        const res = await fetch("/api/admin/popups", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        });
        const json = await res.json();
        if (!res.ok || !json.popup) throw new Error(json.error);
        setPopups((prev) => [json.popup as AdminPopup, ...prev]);
        showToast(`Created “${json.popup.name}”`);
        return true;
      } catch (e) {
        showToast(e instanceof Error && e.message ? e.message : "Couldn't create the popup.");
        return false;
      }
    },
    [showToast],
  );

  const updatePopup = useCallback(
    async (id: string, data: PopupFormData): Promise<boolean> => {
      try {
        const res = await fetch("/api/admin/popups", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id, ...data }),
        });
        const json = await res.json();
        if (!res.ok || !json.popup) throw new Error(json.error);
        const next = json.popup as AdminPopup;
        setPopups((prev) => prev.map((p) => (p.id === id ? next : p)));
        showToast(`Updated “${next.name}”`);
        return true;
      } catch (e) {
        showToast(e instanceof Error && e.message ? e.message : "Couldn't update the popup.");
        return false;
      }
    },
    [showToast],
  );

  const deletePopup = useCallback(
    async (id: string): Promise<boolean> => {
      try {
        const res = await fetch(`/api/admin/popups?id=${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error);
        setPopups((prev) => prev.filter((p) => p.id !== id));
        showToast("Popup deleted");
        return true;
      } catch (e) {
        showToast(e instanceof Error && e.message ? e.message : "Couldn't delete the popup.");
        return false;
      }
    },
    [showToast],
  );

  const updateReturn = useCallback(
    async (
      id: string,
      status: AdminReturn["status"],
      resolution: string,
    ): Promise<{ status: AdminReturn["status"]; resolution: string | null } | null> => {
      try {
        const res = await fetch("/api/admin/returns", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id, status, resolution }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error);
        showToast(`${json.request.reference} marked ${String(json.request.status).toLowerCase()}`);
        return { status: json.request.status, resolution: json.request.resolution };
      } catch (e) {
        showToast(e instanceof Error && e.message ? e.message : "Couldn't update the return.");
        return null;
      }
    },
    [showToast],
  );

  const createPromo = useCallback(
    async (data: PromoFormData): Promise<boolean> => {
      try {
        const res = await fetch("/api/admin/promos", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        });
        const json = await res.json();
        if (!res.ok || !json.promo) throw new Error(json.error);
        setPromos((prev) => [json.promo as AdminPromo, ...prev]);
        showToast(`Created ${json.promo.code}`);
        return true;
      } catch (e) {
        showToast(e instanceof Error && e.message ? e.message : "Couldn't create the code.");
        return false;
      }
    },
    [showToast],
  );

  const updatePromo = useCallback(
    async (id: string, data: PromoFormData): Promise<boolean> => {
      try {
        const res = await fetch("/api/admin/promos", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id, ...data }),
        });
        const json = await res.json();
        if (!res.ok || !json.promo) throw new Error(json.error);
        const next = json.promo as AdminPromo;
        setPromos((prev) => prev.map((p) => (p.id === id ? next : p)));
        showToast(`${next.code} ${next.active ? "is live" : "switched off"}`);
        return true;
      } catch (e) {
        showToast(e instanceof Error && e.message ? e.message : "Couldn't update the code.");
        return false;
      }
    },
    [showToast],
  );

  // --- Bank transfers -------------------------------------------------------

  // Resolves to the new payment status; the Payments view patches its row with
  // it rather than refetching, since the queue is otherwise unchanged.
  const reviewPayment = useCallback(
    async (
      orderId: string,
      action: "confirm" | "reject",
      reason?: string,
      notes?: string,
    ): Promise<string | null> => {
      try {
        const res = await fetch("/api/admin/payments", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ orderId, action, reason, notes }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error);
        const next = json.paymentStatus as string;
        // The order's fulfilment status moved too, so keep the Orders tab honest.
        if (action === "confirm") {
          setOrders((prev) =>
            prev.map((o) =>
              o.id === orderId ? { ...o, status: "Processing" as AdminOrder["status"] } : o,
            ),
          );
        }
        showToast(action === "confirm" ? "Payment confirmed" : "Payment rejected");
        return next;
      } catch (e) {
        showToast(
          e instanceof Error && e.message ? e.message : "Couldn't update that payment.",
        );
        return null;
      }
    },
    [showToast],
  );

  // --- Newsletter -----------------------------------------------------------

  const addSubscriber = useCallback(
    async (email: string): Promise<boolean> => {
      try {
        const res = await fetch("/api/admin/subscribers", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email }),
        });
        const json = await res.json();
        if (!res.ok || !json.subscriber) throw new Error(json.error);
        const next = json.subscriber as AdminSubscriber;
        // Resubscribing an existing address returns the same row, so replace
        // it in place rather than adding a duplicate to the list.
        setSubscribers((prev) =>
          prev.some((s) => s.id === next.id)
            ? prev.map((s) => (s.id === next.id ? next : s))
            : [next, ...prev],
        );
        showToast(`${next.email} added`);
        return true;
      } catch (e) {
        showToast(e instanceof Error && e.message ? e.message : "Couldn't add that address.");
        return false;
      }
    },
    [showToast],
  );

  const setSubscribed = useCallback(
    async (id: string, subscribed: boolean): Promise<boolean> => {
      try {
        const res = await fetch("/api/admin/subscribers", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id, subscribed }),
        });
        const json = await res.json();
        if (!res.ok || !json.subscriber) throw new Error(json.error);
        const next = json.subscriber as AdminSubscriber;
        setSubscribers((prev) => prev.map((s) => (s.id === id ? next : s)));
        showToast(`${next.email} ${subscribed ? "resubscribed" : "unsubscribed"}`);
        return true;
      } catch (e) {
        showToast(e instanceof Error && e.message ? e.message : "Couldn't update that address.");
        return false;
      }
    },
    [showToast],
  );

  const deleteSubscriber = useCallback(
    async (id: string): Promise<boolean> => {
      try {
        const res = await fetch(`/api/admin/subscribers?id=${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error);
        setSubscribers((prev) => prev.filter((s) => s.id !== id));
        showToast("Address deleted");
        return true;
      } catch (e) {
        showToast(e instanceof Error && e.message ? e.message : "Couldn't delete that address.");
        return false;
      }
    },
    [showToast],
  );

  const deletePromo = useCallback(
    async (id: string): Promise<boolean> => {
      try {
        const res = await fetch(`/api/admin/promos?id=${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error);
        setPromos((prev) => prev.filter((p) => p.id !== id));
        showToast("Code deleted");
        return true;
      } catch (e) {
        showToast(e instanceof Error && e.message ? e.message : "Couldn't delete the code.");
        return false;
      }
    },
    [showToast],
  );

  // Derived, not stored: `products` is the whole catalog, so these counts stay
  // correct as products are added or moved without any bookkeeping.
  const productCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of products) counts[p.categoryId] = (counts[p.categoryId] ?? 0) + 1;
    return counts;
  }, [products]);

  const sidebarActive: View = view === "order-detail" ? "orders" : view;
  const ordersBadge = badges.ordersNeedingAction;
  // Only what needs restocking: preorder and digital products hold no stock.
  const lowStockBadge = products.filter(
    (p) => p.status === "Low stock" || p.status === "Out of stock",
  ).length;
  // Receipts a customer has uploaded and an admin has not yet checked against
  // the bank account — the same set the Payments view's "review" filter shows.
  const paymentsBadge = badges.paymentsToReview;
  const returnsBadge = badges.openReturns;
  const selectedOrder = orders.find((o) => o.id === selectedOrderId) ?? null;

  return (
    <div className="min-h-screen bg-canvas text-ink font-sans">
      {/* Floating pill nav */}
      <header className="fixed top-[18px] inset-x-0 z-50 flex justify-center pointer-events-none px-4">
        <div className="pointer-events-auto w-full max-w-[1320px] flex items-center justify-between gap-4 py-3 pl-7 pr-3 rounded-full border border-white/[0.06] bg-[rgba(15,12,13,0.78)] backdrop-blur-[20px] backdrop-saturate-150 shadow-[0_12px_40px_rgba(0,0,0,0.45),0_0_0_1px_rgba(255,79,163,0.08)_inset] light:border-[rgba(26,13,18,0.08)] light:bg-[rgba(253,247,244,0.82)]">
          <Link
            href="/"
            aria-label="SherryBerries home"
            className="font-display text-[26px] tracking-[0.02em] text-ink no-underline leading-none whitespace-nowrap"
          >
            Sherry<span className="font-serif italic text-pink ml-px">Berries</span>
          </Link>

          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              onClick={toggleTheme}
              className="w-10 h-10 grid place-items-center rounded-full border border-white/[0.08] text-ink-dim cursor-pointer transition-colors duration-200 hover:text-ink hover:border-blush [&_svg]:w-[18px] [&_svg]:h-[18px] light:border-[rgba(26,13,18,0.1)]"
            >
              {theme === "dark" ? ICONS.sun : ICONS.moon}
            </button>
            <Link
              href="/products"
              className="hidden sm:inline-flex items-center gap-2 py-2 px-4 rounded-full border border-white/12 text-ink-dim no-underline font-sans text-[11px] font-bold tracking-[0.12em] uppercase transition-colors duration-200 hover:text-ink hover:border-blush light:border-[rgba(26,13,18,0.12)]"
            >
              View Store
            </Link>
            <span
              title={admin.email}
              className="w-10 h-10 grid place-items-center rounded-full bg-gradient-to-br from-pink to-pink-deep text-white font-sans text-[12px] font-bold tracking-[0.08em] shadow-[0_6px_16px_rgba(255,79,163,0.4)]"
            >
              SA
            </span>
          </div>
        </div>
      </header>

      {/* Shell */}
      <div className="mx-auto w-full max-w-[1320px] px-4 pt-[104px] pb-20 grid grid-cols-1 min-[940px]:grid-cols-[250px_1fr] gap-7">
        {/* Sidebar */}
        <aside className="min-[940px]:sticky min-[940px]:top-[104px] min-[940px]:self-start">
          <div className="rounded-[20px] border border-white/[0.06] bg-card p-5 light:border-[rgba(26,13,18,0.08)]">
            <div className="mb-5 pb-5 border-b border-white/[0.06] light:border-[rgba(26,13,18,0.06)]">
              <div className="font-sans text-[10px] font-bold tracking-[0.22em] uppercase text-ink-faint">
                Admin
              </div>
              <div className="font-display text-[22px] leading-tight text-ink mt-1">
                Control <span className="text-pink">Room</span>
              </div>
              <div className="font-sans text-[11px] text-ink-faint mt-1.5 truncate">{admin.name}</div>
            </div>

            <nav className="flex min-[940px]:flex-col gap-1.5 overflow-x-auto min-[940px]:overflow-visible">
              {sidebarItems.map((item) => (
                <SideLink
                  key={item.view}
                  active={sidebarActive === item.view}
                  onClick={() => goto(item.view)}
                  icon={ICONS[item.icon]}
                  label={item.label}
                  badge={
                    item.view === "orders"
                      ? ordersBadge
                      : item.view === "inventory"
                        ? lowStockBadge
                        : item.view === "returns"
                          ? returnsBadge
                          : item.view === "payments"
                            ? paymentsBadge
                            : undefined
                  }
                />
              ))}
              <Link
                href="/"
                className="flex items-center gap-3 py-2.5 px-3 rounded-xl text-left whitespace-nowrap no-underline font-sans text-[13px] font-medium text-ink-dim border border-transparent transition-colors duration-200 hover:text-ink hover:bg-white/[0.04] [&_svg]:w-[18px] [&_svg]:h-[18px] light:hover:bg-[rgba(26,13,18,0.04)]"
              >
                <span className="grid place-items-center">{ICONS.store}</span>
                View Store
              </Link>
            </nav>
          </div>
        </aside>

        {/* Content */}
        <main className="min-w-0">
          {view === "overview" && (
            <OverviewView
              data={data}
              orders={orders}
              onOpenOrder={openOrder}
              onSeeAll={() => goto("orders")}
              onSeePreorders={() => goto("orders", "Preorders")}
            />
          )}
          {view === "orders" && (
            <OrdersView
              key={ordersKey}
              state={ordersList}
              onStateChange={setOrdersList}
              onOpenOrder={openOrder}
              onNeedsAction={setOrdersBadge}
            />
          )}
          {view === "order-detail" && (
            <OrderDetailView
              order={selectedOrder}
              onBack={() => setView("orders")}
              onUpdateStatus={updateOrderStatus}
              onMarkPaid={markOrderPaid}
            />
          )}
          {view === "inventory" && (
            <InventoryView
              products={products}
              categories={categories}
              onSave={saveInventory}
              onConfirmDiscard={(fn) => setConfirmDiscard(() => fn)}
              onCreateProduct={createProduct}
              onUpdateProduct={updateProduct}
              onDeleteProduct={deleteProduct}
            />
          )}
          {view === "categories" && (
            <CategoriesView
              categories={categories}
              productCounts={productCounts}
              onCreate={createCategory}
              onUpdate={updateCategory}
              onDelete={deleteCategory}
            />
          )}
          {view === "returns" && (
            <AdminReturnsView onUpdate={updateReturn} onOpenCount={setReturnsBadge} />
          )}
          {view === "promos" && (
            <PromosView
              promos={promos}
              categories={categories}
              onCreate={createPromo}
              onUpdate={updatePromo}
              onDelete={deletePromo}
            />
          )}
          {view === "popups" && (
            <PopupsView
              popups={popups}
              products={products}
              promos={promos}
              onCreate={createPopup}
              onUpdate={updatePopup}
              onDelete={deletePopup}
            />
          )}
          {view === "payments" && (
            <PaymentsView
              onNeedsReview={setPaymentsBadge}
              onConfirm={(orderId) => reviewPayment(orderId, "confirm")}
              onReject={(orderId, reason, notes) =>
                reviewPayment(orderId, "reject", reason, notes)
              }
            />
          )}
          {view === "subscribers" && (
            <SubscribersView
              subscribers={subscribers}
              onAdd={addSubscriber}
              onSetSubscribed={setSubscribed}
              onDelete={deleteSubscriber}
            />
          )}
          {view === "conversations" && <ConversationsView />}
          {view === "analytics" && <AnalyticsView data={data} />}
          {view === "activity" && canSeeActivity && (
            <ActivityView entries={data.auditLog} />
          )}
        </main>
      </div>

      {/* Confirm-discard modal */}
      {confirmDiscard && (
        <div
          onClick={() => setConfirmDiscard(null)}
          className="fixed inset-0 z-[300] grid place-items-center p-6 bg-black/60 backdrop-blur-[6px]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            className="w-full max-w-[440px] rounded-[22px] border border-line-pink bg-canvas-elev p-7 shadow-[0_30px_80px_rgba(0,0,0,0.6)] light:bg-card"
          >
            <h3 className="font-display text-[20px] text-ink">Discard changes?</h3>
            <p className="mt-2 font-sans text-[13px] text-ink-dim leading-relaxed">
              Your unsaved price and stock edits will be reverted to the last saved values.
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmDiscard(null)}
                className="py-2.5 px-4 rounded-full border border-white/14 bg-transparent text-ink-dim font-sans text-[11px] font-bold tracking-[0.12em] uppercase cursor-pointer transition-colors hover:text-ink hover:border-blush light:border-[rgba(26,13,18,0.14)]"
              >
                Keep editing
              </button>
              <button
                type="button"
                onClick={() => {
                  confirmDiscard();
                  setConfirmDiscard(null);
                }}
                className="py-2.5 px-4 rounded-full border-0 bg-[rgba(255,141,141,0.16)] text-[#ff8d8d] font-sans text-[11px] font-bold tracking-[0.12em] uppercase cursor-pointer transition-colors hover:bg-[rgba(255,141,141,0.26)]"
              >
                Discard
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast */}
      <div
        role="status"
        aria-live="polite"
        className={
          "fixed bottom-8 left-1/2 -translate-x-1/2 z-[200] py-3.5 px-[22px] rounded-full " +
          "bg-[rgba(15,12,13,0.92)] border border-pink/[0.28] text-white font-sans text-[13px] font-medium tracking-[0.04em] " +
          "backdrop-blur-[20px] shadow-[0_18px_40px_rgba(0,0,0,0.5)] transition-[opacity,transform] duration-[240ms] pointer-events-none " +
          (toast ? "opacity-100 translate-y-0" : "opacity-0 translate-y-5")
        }
      >
        {toast?.msg}
      </div>
    </div>
  );
}

function SideLink({
  active,
  onClick,
  icon,
  label,
  badge,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  badge?: number;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={
        "flex items-center gap-3 py-2.5 px-3 rounded-xl cursor-pointer text-left whitespace-nowrap " +
        "font-sans text-[13px] font-medium transition-[color,background-color,border-color] duration-200 " +
        "[&_svg]:w-[18px] [&_svg]:h-[18px] border " +
        (active
          ? "text-blush border-pink/30 bg-[linear-gradient(120deg,rgba(255,79,163,0.16),rgba(255,79,163,0.04))]"
          : "text-ink-dim border-transparent hover:text-ink hover:bg-white/[0.04] light:hover:bg-[rgba(26,13,18,0.04)]")
      }
    >
      <span className="grid place-items-center">{icon}</span>
      <span className="flex-1">{label}</span>
      {badge !== undefined && badge > 0 && (
        <span className="grid place-items-center min-w-[20px] h-5 px-1.5 rounded-full bg-pink text-white font-sans text-[10px] font-bold">
          {badge}
        </span>
      )}
    </button>
  );
}
