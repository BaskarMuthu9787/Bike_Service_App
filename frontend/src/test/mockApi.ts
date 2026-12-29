import { vi } from "vitest";

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function requestUrl(input: RequestInfo | URL) {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

export function stubAppFetch() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = requestUrl(input);
      if (url.includes("/health")) return json({ status: "ok" });
      if (url.includes("/auth/me")) {
        return json({
          id: 1,
          email: "c@test.com",
          phone: "9000000001",
          first_name: "Cust",
          last_name: "Omer",
          full_name: "Cust Omer",
          role: "customer",
          is_verified: true,
        });
      }
      if (url.includes("/mechanics/me")) {
        return json({
          id: 9,
          bio: "Workshop",
          approval_status: "approved",
          is_online: true,
          serves_bike: true,
          serves_car: true,
          rating_avg: 0,
          rating_count: 0,
          jobs_completed: 0,
          total_earnings: 0,
          service_radius_km: 10,
          user: { full_name: "Phase Mechanic", role: "mechanic" },
        });
      }
      if (url.includes("/mechanics/workshop/context")) {
        return json({ workshop_role: "owner", owner_name: "Phase Mechanic" });
      }
      if (url.includes("/parts/shop/me")) {
        return json({ detail: "Complete shop onboarding" }, 404);
      }
      if (url.includes("/reports/kpis")) {
        return json({
          bookings_today: 0,
          active_bookings: 0,
          revenue_total: 0,
          pending_mechanic_approvals: 0,
          total_customers: 0,
          total_mechanics: 0,
          revenue_week: 0,
          avg_rating: 0,
          status_breakdown: [],
        });
      }
      if (url.includes("/reports/analytics")) {
        return json({ bookings_by_day: [], revenue_by_day: [] });
      }
      if (url.includes("/reports/super-admin/overview")) {
        return json({
          users_by_role: {},
          total_users: 0,
          total_customers: 0,
          total_mechanics: 0,
          total_bikes: 0,
          total_shops: 0,
          pending_mechanic_approvals: 0,
          pending_shop_approvals: 0,
          bookings_today: 0,
          bookings_week: 0,
          active_bookings: 0,
          completed_week: 0,
          lost_week: 0,
          revenue_total: 0,
          revenue_week: 0,
          shop_sales_week: 0,
          status_breakdown: [],
        });
      }
      if (url.includes("/bookings/") && /\/bookings\/\d+/.test(url)) {
        return json({ detail: "Not found" }, 404);
      }
      if (
        url.includes("/bikes") ||
        url.includes("/cars") ||
        url.includes("/bookings") ||
        url.includes("/payments/history") ||
        url.includes("/mechanics/nearby") ||
        url.includes("/mechanics/admin") ||
        url.includes("/mechanics/team") ||
        url.includes("/parts/categories") ||
        url.includes("/notifications")
      ) {
        return json([]);
      }
      if (url.includes("/parts/admin/inventory") || url.includes("/mechanics/categories")) {
        return json([]);
      }
      return json([]);
    }),
  );
}
