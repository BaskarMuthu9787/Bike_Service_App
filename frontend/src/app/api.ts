import { createApi, fetchBaseQuery } from "@reduxjs/toolkit/query/react";
import type {
  Bike,
  Booking,
  MechanicProfile,
  NotificationItem,
  Payment,
  Review,
  ServiceCategory,
  User,
  PartCategory,
  PartSearchOffer,
  BookingPartSuggestions,
  ShopOwnerProfile,
  ShopStockRow,
  ShopDiscountRule,
  ShopSale,
  MechanicLookup,
  ShopInventoryItem,
  ShopInventoryImportResult,
  ShopInventoryPreviewRow,
  SuperAdminOverview,
  SuperAdminActivityEvent,
  SuperAdminUserRow,
  SuperAdminShopRow,
  SuperAdminBookingRow,
  ReverseGeocodeResult,
  DrivingRouteResult,
} from "../types";
import type { RootState } from "./store";
import { logout, setCredentials } from "../features/auth/authSlice";

const API_TIMEOUT_MS = 8_000;
const GEO_REVERSE_TIMEOUT_MS = 20_000;
const GEO_ROUTE_TIMEOUT_MS = 15_000;

function requestTimeoutMs(input: RequestInfo | URL): number {
  const url =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : typeof input === "object" && "url" in input
          ? String(input.url)
          : "";
  if (url.includes("/geo/reverse")) return GEO_REVERSE_TIMEOUT_MS;
  if (url.includes("/geo/route")) return GEO_ROUTE_TIMEOUT_MS;
  return API_TIMEOUT_MS;
}

function fetchWithTimeout(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const timeoutController = new AbortController();
  const timeout = window.setTimeout(() => timeoutController.abort(), requestTimeoutMs(input));
  const upstream = init?.signal;
  if (upstream) {
    if (upstream.aborted) {
      timeoutController.abort();
    } else {
      upstream.addEventListener("abort", () => timeoutController.abort(), { once: true });
    }
  }
  return fetch(input, { ...init, signal: timeoutController.signal }).finally(() => {
    window.clearTimeout(timeout);
  });
}

function requestPath(args: string | { url?: string } | undefined): string {
  if (!args) return "";
  return typeof args === "string" ? args : args.url || "";
}

function isPublicRequest(args: string | { url?: string } | undefined): boolean {
  const path = requestPath(args);
  return (
    path.includes("/auth/login") ||
    path.includes("/auth/register") ||
    path.includes("/auth/otp/") ||
    path.includes("/auth/refresh/") ||
    path.includes("/health/")
  );
}

const rawBaseQuery = fetchBaseQuery({
  baseUrl: import.meta.env.VITE_API_URL || "/api/v1",
  prepareHeaders: (headers, { getState, arg }) => {
    // Never attach a stale Bearer token to login/register/refresh — Edge keeps old sessions.
    if (isPublicRequest(arg)) return headers;
    const token = (getState() as RootState).auth.access;
    if (token) headers.set("Authorization", `Bearer ${token}`);
    return headers;
  },
  fetchFn: fetchWithTimeout,
});

const baseQueryWithReauth: typeof rawBaseQuery = async (args, api, extra) => {
  let result = await rawBaseQuery(args, api, extra);
  if (result.error && result.error.status === 401 && !isPublicRequest(args)) {
    const refresh = (api.getState() as RootState).auth.refresh;
    if (refresh) {
      const refreshResult = await rawBaseQuery(
        { url: "/auth/refresh/", method: "POST", body: { refresh } },
        api,
        extra,
      );
      if (refreshResult.data) {
        const data = refreshResult.data as { access: string };
        const state = api.getState() as RootState;
        if (state.auth.user && state.auth.refresh) {
          api.dispatch(
            setCredentials({
              user: state.auth.user,
              access: data.access,
              refresh: state.auth.refresh,
            }),
          );
        }
        result = await rawBaseQuery(args, api, extra);
      } else {
        api.dispatch(logout());
      }
    }
  }
  return result;
};

export const api = createApi({
  reducerPath: "api",
  baseQuery: baseQueryWithReauth,
  tagTypes: ["Bike", "Booking", "Mechanic", "Payment", "Notification", "Me", "Shop", "ShopInventory"],
  endpoints: (builder) => ({
    login: builder.mutation<
      { access: string; refresh: string; user: User },
      { email: string; password: string }
    >({
      query: (body) => ({ url: "/auth/login/", method: "POST", body }),
    }),
    register: builder.mutation({
      query: (body) => ({ url: "/auth/register/", method: "POST", body }),
    }),
    requestOtp: builder.mutation({
      query: (body) => ({ url: "/auth/otp/request/", method: "POST", body }),
    }),
    verifyOtp: builder.mutation({
      query: (body) => ({ url: "/auth/otp/verify/", method: "POST", body }),
    }),
    getMe: builder.query<User, void>({
      query: () => "/auth/me/",
      providesTags: ["Me"],
    }),
    updateMe: builder.mutation<User, Partial<User>>({
      query: (body) => ({ url: "/auth/me/", method: "PATCH", body }),
      invalidatesTags: ["Me"],
    }),
    getBikes: builder.query<Bike[], void>({
      query: () => "/bikes/",
      providesTags: ["Bike"],
      transformResponse: (res: { results?: Bike[] } | Bike[]): Bike[] =>
        Array.isArray(res) ? res : res.results || [],
    }),
    createBike: builder.mutation<Bike, Partial<Bike>>({
      query: (body) => ({ url: "/bikes/", method: "POST", body }),
      invalidatesTags: ["Bike"],
    }),
    deleteBike: builder.mutation<void, number>({
      query: (id) => ({ url: `/bikes/${id}/`, method: "DELETE" }),
      invalidatesTags: ["Bike"],
    }),
    getCategories: builder.query<ServiceCategory[], void>({
      query: () => "/mechanics/categories/",
      transformResponse: (res: { results?: ServiceCategory[] } | ServiceCategory[]) =>
        Array.isArray(res) ? res : res.results || [],
    }),
    getBookings: builder.query<Booking[], void>({
      query: () => "/bookings/",
      providesTags: ["Booking"],
      transformResponse: (res: { results?: Booking[] } | Booking[]) =>
        Array.isArray(res) ? res : res.results || [],
    }),
    getBooking: builder.query<Booking, number>({
      query: (id) => `/bookings/${id}/`,
      providesTags: (_r, _e, id) => [{ type: "Booking", id }],
    }),
    createBooking: builder.mutation<Booking, FormData | Record<string, unknown>>({
      query: (body) => ({
        url: "/bookings/",
        method: "POST",
        body,
      }),
      invalidatesTags: ["Booking"],
    }),
    updateBookingStatus: builder.mutation<
      Booking,
      { id: number; status: string; note?: string }
    >({
      query: ({ id, ...body }) => ({
        url: `/bookings/${id}/status/`,
        method: "POST",
        body,
      }),
      invalidatesTags: ["Booking"],
    }),
    acceptBooking: builder.mutation<Booking, number>({
      query: (id) => ({ url: `/bookings/${id}/accept/`, method: "POST" }),
      invalidatesTags: ["Booking"],
    }),
    submitEstimate: builder.mutation<
      Booking,
      { id: number; items: { item_type: string; description: string; quantity: number; unit_price: number }[] }
    >({
      query: ({ id, items }) => ({
        url: `/bookings/${id}/estimate/`,
        method: "POST",
        body: { items },
      }),
      invalidatesTags: ["Booking"],
    }),
    cancelBooking: builder.mutation<Booking, { id: number; reason?: string }>({
      query: ({ id, reason }) => ({
        url: `/bookings/${id}/cancel/`,
        method: "POST",
        body: { reason },
      }),
      invalidatesTags: ["Booking"],
    }),
    nearbyMechanics: builder.query<
      MechanicProfile[],
      { lat: number; lng: number; radius_km?: number; service_mode?: "pickup" | "workshop_visit" }
    >({
      query: ({ lat, lng, radius_km = 10, service_mode = "pickup" }) =>
        `/mechanics/nearby/?lat=${lat}&lng=${lng}&radius_km=${radius_km}&service_mode=${service_mode}`,
    }),
    nearbyRequests: builder.query<Booking[], void>({
      query: () => "/bookings/nearby-requests/",
      providesTags: ["Booking"],
    }),
    getMechanicMe: builder.query<MechanicProfile, void>({
      query: () => "/mechanics/me/",
      providesTags: ["Mechanic"],
    }),
    updateMechanicMe: builder.mutation<MechanicProfile, Partial<MechanicProfile>>({
      query: (body) => ({ url: "/mechanics/me/", method: "PATCH", body }),
      invalidatesTags: ["Mechanic"],
    }),
    registerMechanic: builder.mutation({
      query: (body) => ({ url: "/mechanics/register/", method: "POST", body }),
      invalidatesTags: ["Mechanic", "Me"],
    }),
    setAvailability: builder.mutation<MechanicProfile, { is_online: boolean }>({
      query: (body) => ({ url: "/mechanics/availability/", method: "POST", body }),
      invalidatesTags: ["Mechanic"],
    }),
    updateLocation: builder.mutation({
      query: (body) => ({ url: "/mechanics/location/", method: "POST", body }),
    }),
    createPaymentOrder: builder.mutation({
      query: (body) => ({ url: "/payments/create-order/", method: "POST", body }),
    }),
    verifyPayment: builder.mutation({
      query: (body) => ({ url: "/payments/verify/", method: "POST", body }),
      invalidatesTags: ["Payment", "Booking"],
    }),
    initUpiPayment: builder.mutation<
      {
        payment: Payment;
        upi_id: string;
        payee_name: string;
        upi_uri: string;
        amount: string;
      },
      { booking_id: number; purpose: string; channel: string }
    >({
      query: (body) => ({ url: "/payments/upi/init/", method: "POST", body }),
      invalidatesTags: ["Payment", "Booking"],
    }),
    reportUpiPayment: builder.mutation<Payment, { payment_id: number }>({
      query: (body) => ({ url: "/payments/upi/report/", method: "POST", body }),
      invalidatesTags: ["Payment", "Booking"],
    }),
    confirmUpiPayment: builder.mutation<Payment, { payment_id: number }>({
      query: (body) => ({ url: "/payments/upi/confirm/", method: "POST", body }),
      invalidatesTags: ["Payment", "Booking"],
    }),
    pendingUpiPayment: builder.query<
      { payment: Payment | null },
      { booking_id: number; purpose?: string }
    >({
      query: ({ booking_id, purpose = "final" }) =>
        `/payments/upi/pending/?booking_id=${booking_id}&purpose=${purpose}`,
      providesTags: ["Payment"],
    }),
    paymentHistory: builder.query<Payment[], void>({
      query: () => "/payments/history/",
      providesTags: ["Payment"],
    }),
    getNotifications: builder.query<NotificationItem[], void>({
      query: () => "/notifications/",
      providesTags: ["Notification"],
    }),
    markNotificationRead: builder.mutation<NotificationItem, number>({
      query: (id) => ({ url: `/notifications/${id}/read/`, method: "POST" }),
      invalidatesTags: ["Notification"],
    }),
    getChat: builder.query({
      query: (bookingId: number) => `/chat/${bookingId}/`,
    }),
    sendChat: builder.mutation({
      query: ({ bookingId, body }: { bookingId: number; body: string }) => ({
        url: `/chat/${bookingId}/`,
        method: "POST",
        body: { body },
      }),
    }),
    createReview: builder.mutation({
      query: (body) => ({ url: "/reviews/", method: "POST", body }),
    }),
    mechanicReviews: builder.query<Review[], number>({
      query: (mechanicId) => `/reviews/mechanic/${mechanicId}/`,
    }),
    adminKpis: builder.query<Record<string, unknown>, void>({
      query: () => "/reports/kpis/",
    }),
    adminAnalytics: builder.query<
      {
        top_mechanics?: {
          id: number;
          user__first_name: string;
          user__last_name: string;
          jobs_completed: number;
          rating_avg: string;
          total_earnings: string;
        }[];
      },
      void
    >({
      query: () => "/reports/analytics/",
    }),
    adminMechanics: builder.query<MechanicProfile[], void>({
      query: () => "/mechanics/admin/",
      transformResponse: (res: { results?: MechanicProfile[] } | MechanicProfile[]) =>
        Array.isArray(res) ? res : res.results || [],
    }),
    approveMechanic: builder.mutation({
      query: ({ id, approve, reason }: { id: number; approve: boolean; reason?: string }) => ({
        url: `/mechanics/admin/${id}/approve/`,
        method: "POST",
        body: { approve, reason },
      }),
      invalidatesTags: ["Mechanic"],
    }),
    superAdminOverview: builder.query<SuperAdminOverview, void>({
      query: () => "/reports/super-admin/overview/",
    }),
    superAdminActivity: builder.query<{ events: SuperAdminActivityEvent[] }, { limit?: number } | void>({
      query: (params) => {
        const limit = params?.limit ?? 80;
        return `/reports/super-admin/activity/?limit=${limit}`;
      },
    }),
    superAdminUsers: builder.query<
      { users: SuperAdminUserRow[]; count: number },
      { role?: string; limit?: number } | void
    >({
      query: (params) => {
        const search = new URLSearchParams();
        if (params?.role) search.set("role", params.role);
        if (params?.limit) search.set("limit", String(params.limit));
        const q = search.toString();
        return q ? `/reports/super-admin/users/?${q}` : "/reports/super-admin/users/";
      },
    }),
    superAdminShops: builder.query<{ shops: SuperAdminShopRow[] }, void>({
      query: () => "/reports/super-admin/shops/",
    }),
    superAdminBookings: builder.query<
      { bookings: SuperAdminBookingRow[]; count: number },
      { status?: string; q?: string; limit?: number } | void
    >({
      query: (params) => {
        const search = new URLSearchParams();
        if (params?.status) search.set("status", params.status);
        if (params?.q) search.set("q", params.q);
        if (params?.limit) search.set("limit", String(params.limit ?? 100));
        const q = search.toString();
        return q ? `/reports/super-admin/bookings/?${q}` : "/reports/super-admin/bookings/";
      },
    }),
    partCategories: builder.query<PartCategory[], void>({
      query: () => "/parts/categories/",
    }),
    searchParts: builder.query<
      PartSearchOffer[],
      { lat: number; lng: number; q?: string; category?: string; sort?: string; radius_km?: number }
    >({
      query: ({ lat, lng, q = "", category, sort = "price", radius_km }) => {
        const params = new URLSearchParams({
          lat: String(lat),
          lng: String(lng),
          q,
          sort,
        });
        if (category) params.set("category", category);
        if (radius_km) params.set("radius_km", String(radius_km));
        return `/parts/search/?${params.toString()}`;
      },
    }),
    bookingPartSuggestions: builder.query<BookingPartSuggestions, number>({
      query: (bookingId) => `/parts/bookings/${bookingId}/suggestions/`,
    }),
    getShopMe: builder.query<ShopOwnerProfile, void>({
      query: () => "/parts/shop/me/",
      providesTags: ["Shop"],
    }),
    updateShopMe: builder.mutation<
      ShopOwnerProfile,
      Partial<{
        name: string;
        address_line: string;
        city: string;
        pincode: string;
        phone: string;
      }>
    >({
      query: (body) => ({ url: "/parts/shop/me/", method: "PATCH", body }),
      invalidatesTags: ["Shop"],
    }),
    shopOnboard: builder.mutation<
      ShopOwnerProfile,
      {
        shop_name: string;
        address_line: string;
        city?: string;
        pincode?: string;
        phone?: string;
        latitude: string;
        longitude: string;
      }
    >({
      query: (body) => ({ url: "/parts/shop/onboard/", method: "POST", body }),
      invalidatesTags: ["Shop"],
    }),
    shopStock: builder.query<ShopStockRow[], void>({
      query: () => "/parts/shop/stock/",
      providesTags: ["Shop"],
    }),
    addShopStock: builder.mutation<
      ShopStockRow,
      { product_id: number; price: string | number; quantity: number }
    >({
      query: (body) => ({ url: "/parts/shop/stock/", method: "POST", body }),
      invalidatesTags: ["Shop"],
    }),
    updateShopStock: builder.mutation<
      ShopStockRow,
      { id: number; price?: string; quantity?: number }
    >({
      query: ({ id, ...body }) => ({ url: `/parts/shop/stock/${id}/`, method: "PATCH", body }),
      invalidatesTags: ["Shop"],
    }),
    shopProducts: builder.query<
      { id: number; name: string; brand: string; unit: string; category: PartCategory }[],
      string
    >({
      query: (q) => `/parts/shop/products/?q=${encodeURIComponent(q)}`,
    }),
    shopDiscounts: builder.query<ShopDiscountRule[], void>({
      query: () => "/parts/shop/discounts/",
      providesTags: ["Shop"],
    }),
    createShopDiscount: builder.mutation({
      query: (body) => ({ url: "/parts/shop/discounts/", method: "POST", body }),
      invalidatesTags: ["Shop"],
    }),
    deleteShopDiscount: builder.mutation<void, number>({
      query: (id) => ({ url: `/parts/shop/discounts/${id}/`, method: "DELETE" }),
      invalidatesTags: ["Shop"],
    }),
    shopSales: builder.query<ShopSale[], void>({
      query: () => "/parts/shop/sales/",
      providesTags: ["Shop"],
    }),
    createShopSale: builder.mutation({
      query: (body) => ({ url: "/parts/shop/sales/", method: "POST", body }),
      invalidatesTags: ["Shop"],
    }),
    updateShopSalePayment: builder.mutation<
      ShopSale,
      { saleId: number; payment_method: string; payment_status?: string }
    >({
      query: ({ saleId, ...body }) => ({
        url: `/parts/shop/sales/${saleId}/`,
        method: "PATCH",
        body,
      }),
      invalidatesTags: ["Shop"],
    }),
    voidShopSale: builder.mutation<void, number>({
      query: (saleId) => ({ url: `/parts/shop/sales/${saleId}/`, method: "DELETE" }),
      invalidatesTags: ["Shop"],
    }),
    shopMechanicLookup: builder.query<MechanicLookup[], string>({
      query: (q) => `/parts/shop/mechanics/?q=${encodeURIComponent(q)}`,
    }),
    shopMechanicStats: builder.query<
      { purchase_count: number; total_spend: string; discount_percent: string },
      number
    >({
      query: (id) => `/parts/shop/mechanics/${id}/stats/`,
    }),
    shopInventory: builder.query<ShopInventoryItem[], void>({
      query: () => "/parts/shop/inventory/",
      providesTags: ["ShopInventory"],
    }),
    shopInventoryImports: builder.query<ShopInventoryImportResult[], void>({
      query: () => "/parts/shop/inventory/imports/",
      providesTags: ["ShopInventory"],
    }),
    shopInventoryImport: builder.query<ShopInventoryImportResult, number>({
      query: (importId) => `/parts/shop/inventory/import/${importId}/`,
      providesTags: (_result, _error, importId) => [{ type: "ShopInventory", id: importId }],
    }),
    uploadShopInventory: builder.mutation<ShopInventoryImportResult, File>({
      query: (file) => {
        const body = new FormData();
        body.append("file", file);
        return { url: "/parts/shop/inventory/import/", method: "POST", body };
      },
      invalidatesTags: ["ShopInventory"],
    }),
    submitShopInventoryImport: builder.mutation<
      ShopInventoryImportResult,
      { importId: number; rows?: ShopInventoryPreviewRow[] }
    >({
      query: ({ importId, rows }) => ({
        url: `/parts/shop/inventory/import/${importId}/submit/`,
        method: "POST",
        body: rows ? { rows } : {},
      }),
      invalidatesTags: ["ShopInventory", "Shop"],
    }),
    cancelShopInventoryImport: builder.mutation<void, number>({
      query: (importId) => ({
        url: `/parts/shop/inventory/import/${importId}/`,
        method: "DELETE",
      }),
      invalidatesTags: ["ShopInventory"],
    }),
    updateShopInventoryItem: builder.mutation<
      ShopInventoryItem,
      { id: number; name?: string; price?: string; quantity?: number; unit?: string }
    >({
      query: ({ id, ...body }) => ({
        url: `/parts/shop/inventory/${id}/`,
        method: "PATCH",
        body,
      }),
      invalidatesTags: ["ShopInventory", "Shop"],
    }),
    addShopInventoryItem: builder.mutation<
      ShopInventoryItem & { created?: boolean },
      {
        sku: string;
        name: string;
        brand?: string;
        price: string | number;
        quantity: number;
        unit?: string;
      }
    >({
      query: (body) => ({ url: "/parts/shop/inventory/", method: "POST", body }),
      invalidatesTags: ["ShopInventory", "Shop"],
    }),
    drivingRoute: builder.query<
      DrivingRouteResult,
      { from_lat: number; from_lng: number; to_lat: number; to_lng: number }
    >({
      query: ({ from_lat, from_lng, to_lat, to_lng }) => ({
        url: "/geo/route/",
        params: { from_lat, from_lng, to_lat, to_lng },
      }),
    }),
    reverseGeocode: builder.query<ReverseGeocodeResult, { lat: number; lng: number }>({
      async queryFn({ lat, lng }, api, _extra, baseQuery) {
        const state = api.getState() as RootState;
        const token = state.auth.access;
        const baseUrl = import.meta.env.VITE_API_URL || "/api/v1";
        const url = `${baseUrl.replace(/\/$/, "")}/geo/reverse/?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`;
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), GEO_REVERSE_TIMEOUT_MS);
        try {
          const headers: HeadersInit = { Accept: "application/json" };
          if (token) headers.Authorization = `Bearer ${token}`;
          const res = await fetch(url, { headers, signal: controller.signal });
          const body = await res.json().catch(() => ({}));
          if (!res.ok) {
            return {
              error: {
                status: res.status,
                data: body,
              },
            };
          }
          return { data: body as ReverseGeocodeResult };
        } catch (e) {
          return { error: { status: "FETCH_ERROR", error: String(e) } };
        } finally {
          window.clearTimeout(timer);
        }
      },
    }),
    platformShopInventory: builder.query<ShopInventoryItem[], { shop_id?: number; limit?: number } | void>({
      query: (params) => {
        const search = new URLSearchParams();
        if (params?.shop_id) search.set("shop_id", String(params.shop_id));
        if (params?.limit) search.set("limit", String(params.limit));
        const q = search.toString();
        return q ? `/parts/admin/inventory/?${q}` : "/parts/admin/inventory/";
      },
    }),
  }),
});

export const {
  useLoginMutation,
  useRegisterMutation,
  useRequestOtpMutation,
  useVerifyOtpMutation,
  useGetMeQuery,
  useUpdateMeMutation,
  useGetBikesQuery,
  useCreateBikeMutation,
  useDeleteBikeMutation,
  useGetCategoriesQuery,
  useGetBookingsQuery,
  useGetBookingQuery,
  useCreateBookingMutation,
  useLazyReverseGeocodeQuery,
  useDrivingRouteQuery,
  useUpdateBookingStatusMutation,
  useAcceptBookingMutation,
  useSubmitEstimateMutation,
  useCancelBookingMutation,
  useNearbyMechanicsQuery,
  useNearbyRequestsQuery,
  useGetMechanicMeQuery,
  useUpdateMechanicMeMutation,
  useRegisterMechanicMutation,
  useSetAvailabilityMutation,
  useUpdateLocationMutation,
  useCreatePaymentOrderMutation,
  useVerifyPaymentMutation,
  useInitUpiPaymentMutation,
  useReportUpiPaymentMutation,
  useConfirmUpiPaymentMutation,
  usePendingUpiPaymentQuery,
  usePaymentHistoryQuery,
  useGetNotificationsQuery,
  useMarkNotificationReadMutation,
  useGetChatQuery,
  useSendChatMutation,
  useCreateReviewMutation,
  useMechanicReviewsQuery,
  useAdminKpisQuery,
  useAdminAnalyticsQuery,
  useAdminMechanicsQuery,
  useApproveMechanicMutation,
  usePartCategoriesQuery,
  useSearchPartsQuery,
  useLazySearchPartsQuery,
  useBookingPartSuggestionsQuery,
  useGetShopMeQuery,
  useUpdateShopMeMutation,
  useShopOnboardMutation,
  useShopStockQuery,
  useAddShopStockMutation,
  useUpdateShopStockMutation,
  useShopProductsQuery,
  useShopDiscountsQuery,
  useCreateShopDiscountMutation,
  useDeleteShopDiscountMutation,
  useShopSalesQuery,
  useCreateShopSaleMutation,
  useUpdateShopSalePaymentMutation,
  useVoidShopSaleMutation,
  useShopMechanicLookupQuery,
  useShopMechanicStatsQuery,
  useShopInventoryQuery,
  useShopInventoryImportsQuery,
  useShopInventoryImportQuery,
  useUploadShopInventoryMutation,
  useSubmitShopInventoryImportMutation,
  useCancelShopInventoryImportMutation,
  useUpdateShopInventoryItemMutation,
  useAddShopInventoryItemMutation,
  usePlatformShopInventoryQuery,
  useSuperAdminOverviewQuery,
  useSuperAdminActivityQuery,
  useSuperAdminUsersQuery,
  useSuperAdminShopsQuery,
  useSuperAdminBookingsQuery,
} = api;
