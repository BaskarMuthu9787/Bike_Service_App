import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  DarkMode,
  Home,
  LightMode,
  Logout,
  Notifications,
  Payment,
  ReceiptLong,
  AddCircleOutlined,
} from "@mui/icons-material";
import { IconButton, Tooltip } from "@mui/material";
import { useEffect, useRef, useState } from "react";
import { useMechanicPresence } from "../hooks/useMechanicPresence";
import { useAppDispatch, useAppSelector } from "../hooks/redux";
import { logout } from "../features/auth/authSlice";
import {
  useGetNotificationsQuery,
  useGetWorkshopContextQuery,
  useMarkNotificationReadMutation,
} from "../app/api";
import { notificationPath } from "../lib/notificationLink";
import { customerHome, verticalPaths } from "../lib/verticalPaths";
import type { ServiceVertical } from "../types";
import { setVertical } from "../features/vertical/verticalSlice";

function customerLinksFor(vertical: ServiceVertical) {
  const v = vertical;
  return [
    { to: verticalPaths.dashboard(v), label: "Home" },
    { to: verticalPaths.vehicles(v), label: v === "bike" ? "My bikes" : "My cars" },
    { to: verticalPaths.newBooking(v), label: "Book service" },
    { to: verticalPaths.bookings(v), label: "Bookings" },
    { to: verticalPaths.payments(v), label: "Payments" },
    { to: verticalPaths.parts(v), label: "Parts nearby" },
  ];
}

const mechanicLinks = [
  { to: "/mechanic", label: "Dashboard" },
  { to: "/mechanic/requests", label: "Nearby jobs" },
  { to: "/bookings", label: "My jobs" },
  { to: "/parts", label: "Parts nearby" },
];

/** Colleagues only run pickups and returns: they have no jobs of their own. */
const colleagueLinks = [
  { to: "/mechanic", label: "My runs" },
  { to: "/parts", label: "Parts nearby" },
];

const shopOwnerLinks = [
  { to: "/shop", label: "My shop" },
  { to: "/shop?tab=stock", label: "Stock & CSV import" },
];

const adminLinks = [
  { to: "/admin", label: "Dashboard" },
  { to: "/admin/mechanics", label: "Mechanics" },
  { to: "/admin/disputes", label: "Disputes" },
  { to: "/bookings", label: "Bookings" },
];

const superAdminLinks = [
  { to: "/super-admin", label: "Platform monitor" },
  { to: "/bookings", label: "All bookings" },
];

function customerBottomNavFor(vertical: ServiceVertical) {
  const v = vertical;
  return [
    { to: verticalPaths.dashboard(v), label: "Home", icon: Home },
    { to: verticalPaths.newBooking(v), label: "Book", icon: AddCircleOutlined },
    { to: verticalPaths.bookings(v), label: "Bookings", icon: ReceiptLong },
    { to: verticalPaths.payments(v), label: "Payments", icon: Payment },
  ];
}

/** Pages whose address is the start of another menu item's address. */
const exactOnly = (to: string) => to.endsWith("/bookings") || ["/mechanic", "/admin", "/shop"].includes(to);

export default function AppLayout() {
  const user = useAppSelector((s) => s.auth.user);
  const vertical = useAppSelector((s) => s.vertical.current) ?? "bike";
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  /** The shop's two menu items share one page and differ only by tab. */
  const isCurrent = (to: string, isActive: boolean) =>
    pathname === "/shop" ? isActive && (to.split("?")[1] === "tab=stock") === (new URLSearchParams(search).get("tab") === "stock") : isActive;
  const { data: notifications = [] } = useGetNotificationsQuery(undefined, {
    skip: !user,
    pollingInterval: 30000,
  });
  const { data: workshopCtx } = useGetWorkshopContextQuery(undefined, {
    skip: user?.role !== "mechanic",
  });
  useMechanicPresence(user?.role === "mechanic");
  const [markRead] = useMarkNotificationReadMutation();
  const [dark, setDark] = useState(() => localStorage.getItem("theme") === "dark");
  const [notifOpen, setNotifOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    localStorage.setItem("theme", dark ? "dark" : "light");
  }, [dark]);

  useEffect(() => {
    if (!notifOpen) return;
    const onDoc = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [notifOpen]);

  const home =
    user?.role === "super_admin"
      ? "/super-admin"
      : user?.role === "admin"
        ? "/admin"
        : user?.role === "mechanic"
          ? "/mechanic"
          : user?.role === "shop_owner"
            ? "/shop"
            : user?.role === "customer"
              ? customerHome(vertical)
              : "/dashboard";

  const links =
    user?.role === "super_admin"
      ? superAdminLinks
      : user?.role === "admin"
        ? adminLinks
        : user?.role === "mechanic"
          ? workshopCtx?.workshop_role === "colleague"
            ? colleagueLinks
            : mechanicLinks
          : user?.role === "shop_owner"
            ? shopOwnerLinks
            : customerLinksFor(vertical);

  const unread = notifications.filter((n) => !n.is_read).length;
  const isCustomer = user?.role === "customer";
  const isShopOwner = user?.role === "shop_owner";

  return (
    <div className="flex min-h-screen min-w-0 flex-col overflow-x-hidden">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-2 focus:rounded-lg focus:bg-[var(--color-amber)] focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-40 border-b border-[var(--color-border)] bg-[var(--color-surface)]">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2.5">
          <div className="flex items-center gap-2 min-w-0">
          <Link to={home} className="flex items-center gap-2 no-underline text-[var(--color-ink)] shrink-0">
            <span className="brand-plate max-[400px]:!text-base">
              {isCustomer && vertical === "car" ? "Chennai CarCare" : "Chennai BikeCare"}
            </span>
          </Link>
          {isCustomer && (
            <div className="flex items-center rounded-lg border border-[var(--color-border)] p-0.5 text-sm font-semibold sm:ml-1">
              <button
                type="button"
                className={`min-h-8 px-2.5 rounded-md border-0 cursor-pointer text-[var(--color-ink)] ${
                  vertical === "bike" ? "!bg-[var(--color-forest)] !text-white" : "bg-transparent"
                }`}
                onClick={() => {
                  dispatch(setVertical("bike"));
                  navigate(verticalPaths.dashboard("bike"));
                }}
              >
                Bike
              </button>
              <button
                type="button"
                className={`min-h-8 px-2.5 rounded-md border-0 cursor-pointer text-[var(--color-ink)] ${
                  vertical === "car" ? "!bg-[var(--color-forest)] !text-white" : "bg-transparent"
                }`}
                onClick={() => {
                  dispatch(setVertical("car"));
                  navigate(verticalPaths.dashboard("car"));
                }}
              >
                Car
              </button>
            </div>
          )}
          </div>
          <nav className="hidden lg:flex items-center gap-1" aria-label="Primary">
            {links.map((l) => (
              <NavLink
                key={l.to}
                to={l.to}
                end={exactOnly(l.to)}
                className={({ isActive }) =>
                  `whitespace-nowrap px-2.5 py-2 font-semibold no-underline border-b-[3px] ${
                    isCurrent(l.to, isActive)
                      ? "border-[var(--color-forest)] text-[var(--color-ink)] dark:border-[var(--color-amber)]"
                      : "border-transparent text-muted hover:text-[var(--color-ink)]"
                  }`
                }
              >
                {l.label}
              </NavLink>
            ))}
          </nav>
          <div className="flex items-center gap-1 relative text-[var(--color-ink)]" ref={panelRef}>
            <Tooltip title="Notifications">
              <IconButton
                size="small"
                color="inherit"
                aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}
                aria-expanded={notifOpen}
                aria-haspopup="true"
                onClick={() => setNotifOpen((o) => !o)}
              >
                <Notifications fontSize="small" />
                {unread > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 h-4 min-w-4 rounded-full bg-[var(--color-danger)] text-xs font-bold text-white px-1">
                    {unread}
                  </span>
                )}
              </IconButton>
            </Tooltip>
            {notifOpen && (
              <div
                className="absolute right-0 top-10 w-80 max-w-[90vw] rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-lg z-50"
                role="dialog"
                aria-label="Notifications"
              >
                <div className="flex items-center justify-between px-3 py-2 border-b border-[var(--color-border)]">
                  <p className="text-sm font-semibold">Notifications</p>
                  <button
                    type="button"
                    className="text-xs text-[var(--color-leaf)] bg-transparent border-0 cursor-pointer"
                    onClick={() => setNotifOpen(false)}
                  >
                    Close
                  </button>
                </div>
                <ul className="max-h-80 overflow-y-auto divide-y divide-[var(--color-border)]">
                  {notifications.length === 0 && (
                    <li className="px-3 py-6 text-sm text-center opacity-60">No notifications yet</li>
                  )}
                  {notifications.slice(0, 20).map((n) => (
                    <li key={n.id}>
                      <button
                        type="button"
                        className={`w-full text-left px-3 py-3 bg-transparent border-0 cursor-pointer hover:bg-black/[0.03] dark:hover:bg-white/[0.04] ${
                          n.is_read ? "opacity-70" : ""
                        }`}
                        onClick={async () => {
                          if (!n.is_read) await markRead(n.id);
                          const path = notificationPath(n);
                          if (path) {
                            setNotifOpen(false);
                            navigate(path);
                          }
                        }}
                      >
                        <p className="text-sm font-semibold flex items-center gap-2">
                          {!n.is_read && (
                            <span className="h-2 w-2 rounded-full bg-[var(--color-amber)]" aria-hidden />
                          )}
                          {n.title}
                        </p>
                        <p className="text-xs mt-0.5 opacity-70 line-clamp-2">{n.body}</p>
                        <p className="text-xs mt-1 text-muted">
                          {new Date(n.created_at).toLocaleString("en-IN")}
                        </p>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <Tooltip title={dark ? "Light mode" : "Dark mode"}>
              <IconButton size="small" color="inherit" onClick={() => setDark((d) => !d)} aria-label="Toggle theme">
                {dark ? <LightMode fontSize="small" /> : <DarkMode fontSize="small" />}
              </IconButton>
            </Tooltip>
            <span className="hidden xl:inline text-sm text-muted ml-1">
              {user?.full_name || user?.email}
            </span>
            <Tooltip title="Logout">
              <IconButton
                size="small"
                color="inherit"
                onClick={() => {
                  dispatch(logout());
                  navigate("/login");
                }}
                aria-label="Logout"
              >
                <Logout fontSize="small" />
              </IconButton>
            </Tooltip>
          </div>
        </div>
        {!isShopOwner && (
          <nav className={`${isCustomer ? "hidden md:flex" : "flex"} lg:hidden gap-1 overflow-x-auto px-3 pb-2 [scrollbar-width:none]`} aria-label="Sections">
            {links.map((l) => (
              <NavLink
                key={l.to}
                to={l.to}
                end={exactOnly(l.to)}
                className={({ isActive }) =>
                  `whitespace-nowrap px-3 py-1.5 rounded-lg text-sm font-semibold no-underline ${
                    isActive ? "bg-[var(--color-forest)] text-white" : "bg-[var(--color-border)]/50"
                  }`
                }
              >
                {l.label}
              </NavLink>
            ))}
          </nav>
        )}
      </header>
      <main
        id="main-content"
        className={`mx-auto w-full min-w-0 max-w-6xl flex-1 overflow-x-hidden px-4 py-6 ${isCustomer ? "pb-24 md:pb-6" : ""}`}
      >
        <Outlet />
      </main>
      {isCustomer && (
        <nav
          className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-[var(--color-border)] bg-[var(--color-surface)] safe-area-pb"
          aria-label="Primary mobile"
        >
          <div className="flex justify-around items-stretch max-w-lg mx-auto">
            {customerBottomNavFor(vertical).map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={exactOnly(item.to)}
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center gap-0.5 flex-1 py-2 text-[13px] font-semibold no-underline min-h-[56px] ${
                    isActive ? "text-[var(--color-forest)] shadow-[inset_0_3px_0_var(--color-forest)]" : "text-muted"
                  }`
                }
              >
                <item.icon />
                {item.label}
              </NavLink>
            ))}
          </div>
        </nav>
      )}
      <footer
        className={`border-t border-[var(--color-border)] py-5 text-center text-sm text-muted ${isCustomer ? "hidden md:block" : ""}`}
      >
        Bike and car service with pickup and return, across Chennai.
      </footer>
    </div>
  );
}
