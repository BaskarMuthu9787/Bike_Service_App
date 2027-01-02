import { createApi, fetchBaseQuery } from "@reduxjs/toolkit/query/react";
import type {
  Bike,
  Car,
  GarageParts,
  NearbyShowrooms,
  MyShowroom,
  ShowroomOrder,
  ShowroomRequest,
  ShowroomStaffRow,
  Booking,
  MechanicProfile,
  NotificationItem,
  Payment,
  PaymentDispute,
  RefundRequest,
  Review,
  ServiceCategory,
  User,
  PartCategory,
  PartSearchOffer,
  BookingPartSuggestions,
  ShopOwnerProfile,
  ShopStockRow,
  ShopDiscountRule,
  ShopBuyer,
  ShopCustomer,
  ShopSale,
  ShopSalesFilter,
  ShopSalesHistory,
  ShopSalesSummary,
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
  BookingPricePreview,
  ServiceVertical,
  ChatMessage,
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
  if (/\/chat\/\d+/.test(url)) return 60_000;
  // Vehicle photos over mobile data.
  if (/\/bookings\/\d+\/handover\/$/.test(url)) return 60_000;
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

const RETRY_AFTER_MS = [1_000, 3_000, 6_000];

function connectionLost(status: unknown): boolean {
  return status === "FETCH_ERROR" || status === 502 || status === 503 || status === 504;
}

/** Reading again is always safe; a change is never sent twice. */
const baseQueryWithRetry: typeof rawBaseQuery = async (args, api, extra) => {
  let result = await baseQueryWithReauth(args, api, extra);
  for (const delay of RETRY_AFTER_MS) {
    if (api.type !== "query" || !connectionLost(result.error?.status) || api.signal.aborted) break;
    await new Promise((resolve) => setTimeout(resolve, delay));
    result = await baseQueryWithReauth(args, api, extra);
  }
  return result;
};

export const api = createApi({
  reducerPath: "api",
  baseQuery: baseQueryWithRetry,
  tagTypes: ["Bike", "Car", "CarParts", "Showroom", "Booking", "Mechanic", "MechanicTeam", "Payment", "Notification", "Me", "Shop", "ShopInventory"],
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
    getCars: builder.query<Car[], void>({
      query: () => "/cars/",
      providesTags: ["Car"],
      transformResponse: (res: { results?: Car[] } | Car[]): Car[] =>
        Array.isArray(res) ? res : res.results || [],
    }),
    createCar: builder.mutation<Car, Partial<Car>>({
      query: (body) => ({ url: "/cars/", method: "POST", body }),
      invalidatesTags: ["Car"],
    }),
    deleteCar: builder.mutation<void, number>({
      query: (id) => ({ url: `/cars/${id}/`, method: "DELETE" }),
      invalidatesTags: ["Car"],
    }),
    getCategories: builder.query<ServiceCategory[], void>({
      query: () => "/mechanics/categories/",
      transformResponse: (res: { results?: ServiceCategory[] } | ServiceCategory[]) =>
        Array.isArray(res) ? res : res.results || [],
    }),
    getBookings: builder.query<Booking[], { vertical?: ServiceVertical } | void>({
      query: (arg) => {
        const vertical =
          arg && typeof arg === "object" && arg.vertical ? `?vertical=${arg.vertical}` : "";
        return `/bookings/${vertical}`;
      },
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
      invalidatesTags: ["Booking", "MechanicTeam"],
    }),
    acceptBooking: builder.mutation<Booking, number>({
      query: (id) => ({ url: `/bookings/${id}/accept/`, method: "POST" }),
      invalidatesTags: ["Booking"],
    }),
    rejectBooking: builder.mutation<Booking, { id: number; reason: string }>({
      query: ({ id, reason }) => ({
        url: `/bookings/${id}/reject/`,
        method: "POST",
        body: { reason },
      }),
      invalidatesTags: ["Booking"],
    }),
    setReturnPreference: builder.mutation<
      Booking,
      {
        id: number;
        drop_mode: string;
        drop_address_line?: string;
        drop_landmark?: string;
        drop_city?: string;
        drop_pincode?: string;
        drop_latitude?: number | null;
        drop_longitude?: number | null;
        drop_contact_name?: string;
        drop_contact_phone?: string;
      }
    >({
      query: ({ id, ...body }) => ({
        url: `/bookings/${id}/return-preference/`,
        method: "POST",
        body,
      }),
      invalidatesTags: (_r, _e, { id }) => [{ type: "Booking", id }],
    }),
    startReturnTrip: builder.mutation<Booking, number>({
      query: (id) => ({ url: `/bookings/${id}/start-return-trip/`, method: "POST" }),
      invalidatesTags: ["Booking"],
    }),
    shareTrip: builder.mutation<
      Booking,
      { id: number; latitude?: number; longitude?: number }
    >({
      query: ({ id, ...body }) => ({
        url: `/bookings/${id}/share-trip/`,
        method: "POST",
        body,
      }),
      invalidatesTags: (_r, _e, { id }) => [{ type: "Booking", id }],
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
    adjustBill: builder.mutation<
      Booking,
      {
        id: number;
        items?: { item_type: string; description: string; quantity: number; unit_price: number }[];
        pickup_fee?: number;
        drop_fee?: number;
        discount_amount?: number;
      }
    >({
      query: ({ id, ...body }) => ({
        url: `/bookings/${id}/adjust-bill/`,
        method: "POST",
        body,
      }),
      invalidatesTags: (_r, _e, { id }) => [{ type: "Booking", id }, "Booking"],
    }),
    approveChangedBill: builder.mutation<Booking, number>({
      query: (id) => ({ url: `/bookings/${id}/approve-bill/`, method: "POST" }),
      invalidatesTags: ["Booking", "Payment"],
    }),
    submitHandover: builder.mutation<
      Booking,
      { id: number; odometer_km: string; fuel_level: string; photos: File[] }
    >({
      query: ({ id, odometer_km, fuel_level, photos }) => {
        const body = new FormData();
        body.append("odometer_km", odometer_km);
        body.append("fuel_level", fuel_level);
        photos.forEach((photo) => body.append("photos", photo));
        return { url: `/bookings/${id}/handover/`, method: "POST", body };
      },
      invalidatesTags: ["Booking"],
    }),
    resendHandoverOtp: builder.mutation<Booking, number>({
      query: (id) => ({ url: `/bookings/${id}/handover/resend-otp/`, method: "POST" }),
      invalidatesTags: ["Booking"],
    }),
    verifyHandoverOtp: builder.mutation<Booking, { id: number; otp: string }>({
      query: ({ id, otp }) => ({
        url: `/bookings/${id}/handover/verify/`,
        method: "POST",
        body: { otp },
      }),
      invalidatesTags: ["Booking"],
    }),
    markRefundSent: builder.mutation<RefundRequest, { id: number; reference?: string }>({
      query: ({ id, reference = "" }) => ({
        url: `/payments/refunds/${id}/sent/`,
        method: "POST",
        body: { reference },
      }),
      invalidatesTags: ["Booking", "Payment"],
    }),
    confirmRefundReceived: builder.mutation<RefundRequest, number>({
      query: (id) => ({ url: `/payments/refunds/${id}/received/`, method: "POST" }),
      invalidatesTags: ["Booking", "Payment"],
    }),
    reportRefundMissing: builder.mutation<RefundRequest, number>({
      query: (id) => ({ url: `/payments/refunds/${id}/not-received/`, method: "POST" }),
      invalidatesTags: ["Booking", "Payment"],
    }),
    refundByAdmin: builder.mutation<RefundRequest, { id: number; reference: string }>({
      query: ({ id, reference }) => ({
        url: `/payments/refunds/${id}/admin/`,
        method: "POST",
        body: { reference },
      }),
      invalidatesTags: ["Payment", "Booking"],
    }),
    adminOpenRefunds: builder.query<RefundRequest[], void>({
      query: () => "/payments/refunds/",
      providesTags: ["Payment"],
    }),
    adminDisputes: builder.query<PaymentDispute[], void>({
      query: () => "/payments/disputes/",
      providesTags: ["Payment"],
    }),
    decideDispute: builder.mutation<
      PaymentDispute,
      { id: number; decision: "confirm" | "reject"; note?: string }
    >({
      query: ({ id, ...body }) => ({
        url: `/payments/disputes/${id}/decide/`,
        method: "POST",
        body,
      }),
      invalidatesTags: ["Payment", "Booking"],
    }),
    submitRepairProposal: builder.mutation<
      Booking,
      {
        id: number;
        items: {
          work_type: string;
          description?: string;
          labour_amount: number;
          parts_amount: number;
          car_part_ids?: number[];
        }[];
      }
    >({
      query: ({ id, items }) => ({
        url: `/bookings/${id}/repair-proposal/`,
        method: "POST",
        body: { items },
      }),
      invalidatesTags: ["Booking", "CarParts"],
    }),
    carParts: builder.query<GarageParts, number>({
      query: (id) => `/bookings/${id}/car-parts/`,
      providesTags: (_r, _e, id) => [{ type: "CarParts", id }],
    }),
    /** Every change to the garage's parts: path is what comes after /car-parts/. */
    changeCarPart: builder.mutation<
      GarageParts,
      { id: number; path?: string; method?: "POST" | "DELETE"; body?: Record<string, unknown> }
    >({
      query: ({ id, path = "", method = "POST", body }) => ({
        url: `/bookings/${id}/car-parts/${path}`,
        method,
        body: method === "POST" ? (body ?? {}) : undefined,
      }),
      invalidatesTags: (_r, _e, { id }) => [{ type: "CarParts", id }, "Booking"],
    }),
    /** The person who fetches the part: garage owner, colleague or car owner. */
    moveCarPart: builder.mutation<
      { id: number; status: string },
      { id: number; partId: number; step: "collected" | "handed-over" }
    >({
      query: ({ id, partId, step }) => ({ url: `/bookings/${id}/car-parts/${partId}/${step}/`, method: "POST" }),
      invalidatesTags: (_r, _e, { id }) => [{ type: "CarParts", id }, "Booking", "MechanicTeam"],
    }),
    showrooms: builder.query<NearbyShowrooms, number>({
      query: (id) => `/bookings/${id}/showrooms/`,
      providesTags: (_r, _e, id) => [{ type: "CarParts", id: `places-${id}` }],
    }),
    addShowroom: builder.mutation<
      NearbyShowrooms,
      { id: number; name: string; phone: string; address: string; latitude: number; longitude: number }
    >({
      query: ({ id, ...body }) => ({ url: `/bookings/${id}/showrooms/`, method: "POST", body }),
      invalidatesTags: (_r, _e, { id }) => [{ type: "CarParts", id: `places-${id}` }],
    }),
    addCarPartPhoto: builder.mutation<GarageParts, { id: number; partId: number; kind: "photo" | "bill-photo"; photo: File }>({
      query: ({ id, partId, kind, photo }) => {
        const body = new FormData();
        body.append("photo", photo);
        return { url: `/bookings/${id}/car-parts/${partId}/${kind}/`, method: "POST", body };
      },
      invalidatesTags: (_r, _e, { id }) => [{ type: "CarParts", id }, "Booking"],
    }),
    myShowroom: builder.query<MyShowroom, void>({
      query: () => "/car-showroom/me/",
      providesTags: ["Showroom"],
    }),
    joinShowroom: builder.mutation<MyShowroom, Record<string, unknown>>({
      query: (body) => ({ url: "/car-showroom/me/", method: "POST", body }),
      invalidatesTags: ["Showroom"],
    }),
    updateShowroom: builder.mutation<MyShowroom, FormData>({
      query: (body) => ({ url: "/car-showroom/me/", method: "PATCH", body }),
      invalidatesTags: ["Showroom"],
    }),
    showroomChoices: builder.query<{ id: number; name: string; address: string }[], string>({
      query: (brand) => `/car-showroom/choices/?brand=${encodeURIComponent(brand)}`,
    }),
    showroomRequests: builder.query<ShowroomRequest[], void>({
      query: () => "/car-showroom/requests/",
      providesTags: ["Showroom"],
    }),
    answerRequest: builder.mutation<ShowroomRequest, { id: number } & Record<string, unknown>>({
      query: ({ id, ...body }) => ({ url: `/car-showroom/requests/${id}/answer/`, method: "POST", body }),
      invalidatesTags: ["Showroom"],
    }),
    showroomOrders: builder.query<ShowroomOrder[], void>({
      query: () => "/car-showroom/orders/",
      providesTags: ["Showroom"],
    }),
    changeOrder: builder.mutation<
      ShowroomOrder,
      { part: number; action: "ready" | "date" | "bill"; body?: Record<string, unknown> | FormData }
    >({
      query: ({ part, action, body }) => ({
        url: `/car-showroom/orders/${part}/${action}/`,
        method: "POST",
        body: body ?? {},
      }),
      invalidatesTags: ["Showroom"],
    }),
    adminShowrooms: builder.query<ShowroomStaffRow[], void>({
      query: () => "/car-showroom/admin/",
      providesTags: ["Showroom"],
    }),
    decideShowroom: builder.mutation<MyShowroom, { id: number; approve: boolean; reason?: string }>({
      query: ({ id, ...body }) => ({ url: `/car-showroom/admin/${id}/decide/`, method: "POST", body }),
      invalidatesTags: ["Showroom"],
    }),
    settleBooking: builder.mutation<Booking, number>({
      query: (id) => ({ url: `/bookings/${id}/settle/`, method: "POST" }),
      invalidatesTags: ["Booking", "Payment"],
    }),
    decideRepairs: builder.mutation<
      Booking,
      { id: number; decisions: { id: number; decision: "approve" | "defer" }[]; self_collect_part_ids?: number[] }
    >({
      query: ({ id, ...body }) => ({
        url: `/bookings/${id}/decide-repairs/`,
        method: "POST",
        body,
      }),
      invalidatesTags: ["Booking", "CarParts"],
    }),
    /** Status, advance and parts are only part of the cache key: each one changes the cost. */
    cancelQuote: builder.query<
      import("../types").CancelQuote,
      { id: number; status: string; advancePaid?: string; parts?: string }
    >({
      query: ({ id }) => `/bookings/${id}/cancel-quote/`,
    }),
    cancelBooking: builder.mutation<Booking, { id: number; reason?: string; agreedTotal?: string }>({
      query: ({ id, reason, agreedTotal }) => ({
        url: `/bookings/${id}/cancel/`,
        method: "POST",
        body: { reason, agreed_total: agreedTotal },
      }),
      invalidatesTags: ["Booking", "CarParts"],
    }),
    completeCancelReturn: builder.mutation<Booking, number>({
      query: (id) => ({
        url: `/bookings/${id}/complete-cancel-return/`,
        method: "POST",
      }),
      invalidatesTags: ["Booking"],
    }),
    bookingPricePreview: builder.query<
      BookingPricePreview,
      { mechanic_id: number; lat: number; lng: number; service_mode: string; vertical?: ServiceVertical }
    >({
      query: ({ mechanic_id, lat, lng, service_mode, vertical = "bike" }) => ({
        url: "/bookings/price-preview/",
        params: { mechanic_id, lat, lng, service_mode, vertical },
      }),
    }),
    nearbyMechanics: builder.query<
      MechanicProfile[],
      {
        lat: number;
        lng: number;
        radius_km?: number;
        service_mode?: "pickup" | "workshop_visit";
        vertical?: ServiceVertical;
      }
    >({
      query: ({ lat, lng, radius_km, service_mode = "pickup", vertical = "bike" }) =>
        // Without a radius the server uses 10 km for bikes and 25 km for cars.
        `/mechanics/nearby/?lat=${lat}&lng=${lng}${radius_km ? `&radius_km=${radius_km}` : ""}&service_mode=${service_mode}&vertical=${vertical}`,
    }),
    nearbyRequests: builder.query<Booking[], void>({
      query: () => "/bookings/nearby-requests/",
      providesTags: ["Booking"],
    }),
    getMechanicMe: builder.query<MechanicProfile, void>({
      query: () => "/mechanics/me/",
      providesTags: ["Mechanic"],
    }),
    getWorkshopContext: builder.query<import("../types").WorkshopContext, void>({
      query: () => "/mechanics/workshop/context/",
      providesTags: ["MechanicTeam"],
    }),
    getWorkshopTeam: builder.query<import("../types").WorkshopTeamMember[], void>({
      query: () => "/mechanics/team/members/",
      providesTags: ["MechanicTeam"],
    }),
    createWorkshopMember: builder.mutation<
      import("../types").WorkshopTeamMember,
      { display_name: string; phone: string; email?: string; password?: string }
    >({
      query: (body) => ({ url: "/mechanics/team/members/", method: "POST", body }),
      invalidatesTags: ["MechanicTeam"],
    }),
    updateWorkshopMember: builder.mutation<
      import("../types").WorkshopTeamMember,
      { id: number; is_active?: boolean; display_name?: string; available_for_runs?: boolean }
    >({
      query: ({ id, ...body }) => ({
        url: `/mechanics/team/members/${id}/`,
        method: "PATCH",
        body,
      }),
      invalidatesTags: ["MechanicTeam"],
    }),
    assignBookingLeg: builder.mutation<
      Booking,
      { id: number; leg: import("../types").BookingLeg; member_id: number }
    >({
      query: ({ id, leg, member_id }) => ({
        url: `/bookings/${id}/assign-leg/`,
        method: "POST",
        body: { leg, member_id },
      }),
      invalidatesTags: ["Booking", "MechanicTeam"],
    }),
    respondBookingLeg: builder.mutation<Booking, { id: number; action: "accept" | "decline" }>({
      query: ({ id, action }) => ({
        url: `/bookings/${id}/respond-leg/`,
        method: "POST",
        body: { action },
      }),
      invalidatesTags: ["Booking", "MechanicTeam"],
    }),
    getWorkshopMyLegs: builder.query<import("../types").ColleagueLegHistoryRow[], void>({
      query: () => "/mechanics/workshop/my-legs/",
      providesTags: ["MechanicTeam"],
    }),
    confirmLegPayout: builder.mutation<Booking, { id: number; assignment_id: number }>({
      query: ({ id, assignment_id }) => ({
        url: `/bookings/${id}/confirm-leg-payout/`,
        method: "POST",
        body: { assignment_id },
      }),
      invalidatesTags: ["Booking", "MechanicTeam"],
    }),
    selfRunBookingLeg: builder.mutation<
      Booking,
      { id: number; leg: import("../types").BookingLeg }
    >({
      query: ({ id, leg }) => ({
        url: `/bookings/${id}/self-run-leg/`,
        method: "POST",
        body: { leg },
      }),
      invalidatesTags: ["Booking", "MechanicTeam"],
    }),
    updateColleagueRunAvailability: builder.mutation<
      import("../types").WorkshopTeamMember,
      { available_for_runs: boolean }
    >({
      query: (body) => ({
        url: "/mechanics/workshop/my-availability/",
        method: "PATCH",
        body,
      }),
      invalidatesTags: ["MechanicTeam"],
    }),
    updateMechanicMe: builder.mutation<MechanicProfile, Partial<MechanicProfile>>({
      query: (body) => ({ url: "/mechanics/me/", method: "PATCH", body }),
      invalidatesTags: ["Mechanic"],
    }),
    setMechanicVehicles: builder.mutation<MechanicProfile, { bike: boolean; car: boolean }>({
      query: (body) => ({ url: "/mechanics/me/vehicles/", method: "POST", body }),
      invalidatesTags: ["Mechanic"],
    }),
    decideVehicleRequest: builder.mutation<MechanicProfile, { id: number; approve: boolean }>({
      query: ({ id, approve }) => ({
        url: `/mechanics/admin/${id}/vehicle-request/`,
        method: "POST",
        body: { approve },
      }),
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
    mechanicHeartbeat: builder.mutation<void, void>({
      query: () => ({ url: "/mechanics/heartbeat/", method: "POST" }),
    }),
    updateLocation: builder.mutation({
      query: (body) => ({ url: "/mechanics/location/", method: "POST", body }),
      invalidatesTags: ["Mechanic"],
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
      invalidatesTags: ["Payment", "Booking", "Mechanic"],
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
    getChat: builder.query<ChatMessage[], number>({
      query: (bookingId) => `/chat/${bookingId}/`,
      providesTags: (_r, _e, bookingId) => [{ type: "Booking", id: `chat-${bookingId}` }],
    }),
    getOlderChat: builder.query<ChatMessage[], { bookingId: number; before: number }>({
      query: ({ bookingId, before }) => `/chat/${bookingId}/?before=${before}`,
      keepUnusedDataFor: 0,
    }),
    sendChat: builder.mutation<
      ChatMessage,
      { bookingId: number; body?: string; file?: File }
    >({
      query: ({ bookingId, body, file }) => {
        const fd = new FormData();
        if (body?.trim()) fd.append("body", body.trim());
        if (file) fd.append("file", file);
        return {
          url: `/chat/${bookingId}/`,
          method: "POST",
          body: fd,
        };
      },
      invalidatesTags: (_r, _e, { bookingId }) => [{ type: "Booking", id: `chat-${bookingId}` }],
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
      invalidatesTags: ["Shop", "ShopInventory"],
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
    shopSalesHistory: builder.query<ShopSalesHistory, ShopSalesFilter>({
      query: (filter) => ({
        url: "/parts/shop/sales/history/",
        params: Object.fromEntries(Object.entries(filter).filter(([, value]) => value)),
      }),
      providesTags: ["Shop"],
    }),
    shopSalesSummary: builder.query<ShopSalesSummary, void>({
      query: () => "/parts/shop/sales/summary/",
      providesTags: ["Shop"],
    }),
    shopBuyers: builder.query<ShopBuyer[], void>({
      query: () => "/parts/shop/buyers/",
      providesTags: ["Shop"],
    }),
    shopCustomerLookup: builder.query<ShopCustomer, string>({
      query: (phone) => ({ url: "/parts/shop/customers/lookup/", params: { phone } }),
      providesTags: ["Shop"],
    }),
    createShopSale: builder.mutation({
      query: (body) => ({ url: "/parts/shop/sales/", method: "POST", body }),
      // A sale also changes the quantity in the SKU catalog.
      invalidatesTags: ["Shop", "ShopInventory"],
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
      invalidatesTags: ["Shop", "ShopInventory"],
    }),
    shopMechanicLookup: builder.query<MechanicLookup[], string>({
      query: (q) => `/parts/shop/mechanics/?q=${encodeURIComponent(q)}`,
    }),
    shopMechanicStats: builder.query<
      { purchase_count: number; total_spend: string; unpaid: string; discount_percent: string },
      number
    >({
      query: (id) => `/parts/shop/mechanics/${id}/stats/`,
      providesTags: ["Shop"],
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
      { importId: number; rows?: ShopInventoryPreviewRow[]; mode?: "replace" | "add" }
    >({
      query: ({ importId, rows, mode }) => ({
        url: `/parts/shop/inventory/import/${importId}/submit/`,
        method: "POST",
        body: { ...(rows ? { rows } : {}), mode },
      }),
      invalidatesTags: ["ShopInventory", "Shop"],
    }),
    chooseShopImportColumns: builder.mutation<
      ShopInventoryImportResult,
      { importId: number; columns: Record<string, string>; unit: string }
    >({
      query: ({ importId, ...body }) => ({
        url: `/parts/shop/inventory/import/${importId}/columns/`,
        method: "POST",
        body,
      }),
      invalidatesTags: ["ShopInventory"],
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
  useGetCarsQuery,
  useCreateCarMutation,
  useDeleteCarMutation,
  useGetCategoriesQuery,
  useGetBookingsQuery,
  useGetBookingQuery,
  useCreateBookingMutation,
  useLazyReverseGeocodeQuery,
  useDrivingRouteQuery,
  useBookingPricePreviewQuery,
  useUpdateBookingStatusMutation,
  useAcceptBookingMutation,
  useRejectBookingMutation,
  useSetReturnPreferenceMutation,
  useStartReturnTripMutation,
  useShareTripMutation,
  useSubmitEstimateMutation,
  useAdjustBillMutation,
  useApproveChangedBillMutation,
  useSubmitHandoverMutation,
  useResendHandoverOtpMutation,
  useVerifyHandoverOtpMutation,
  useMarkRefundSentMutation,
  useRefundByAdminMutation,
  useReportRefundMissingMutation,
  useConfirmRefundReceivedMutation,
  useAdminOpenRefundsQuery,
  useAdminDisputesQuery,
  useDecideDisputeMutation,
  useSubmitRepairProposalMutation,
  useDecideRepairsMutation,
  useCarPartsQuery,
  useChangeCarPartMutation,
  useMoveCarPartMutation,
  useShowroomsQuery,
  useAddShowroomMutation,
  useAddCarPartPhotoMutation,
  useMyShowroomQuery,
  useJoinShowroomMutation,
  useUpdateShowroomMutation,
  useShowroomChoicesQuery,
  useShowroomRequestsQuery,
  useAnswerRequestMutation,
  useShowroomOrdersQuery,
  useChangeOrderMutation,
  useAdminShowroomsQuery,
  useDecideShowroomMutation,
  useSettleBookingMutation,
  useSetMechanicVehiclesMutation,
  useDecideVehicleRequestMutation,
  useCancelBookingMutation,
  useCompleteCancelReturnMutation,
  useNearbyMechanicsQuery,
  useNearbyRequestsQuery,
  useGetMechanicMeQuery,
  useGetWorkshopContextQuery,
  useGetWorkshopTeamQuery,
  useCreateWorkshopMemberMutation,
  useUpdateWorkshopMemberMutation,
  useAssignBookingLegMutation,
  useRespondBookingLegMutation,
  useGetWorkshopMyLegsQuery,
  useConfirmLegPayoutMutation,
  useSelfRunBookingLegMutation,
  useUpdateColleagueRunAvailabilityMutation,
  useUpdateMechanicMeMutation,
  useRegisterMechanicMutation,
  useSetAvailabilityMutation,
  useUpdateLocationMutation,
  useMechanicHeartbeatMutation,
  useCancelQuoteQuery,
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
  useLazyGetOlderChatQuery,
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
  useShopSalesHistoryQuery,
  useShopSalesSummaryQuery,
  useShopBuyersQuery,
  useShopCustomerLookupQuery,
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
  useChooseShopImportColumnsMutation,
  useUpdateShopInventoryItemMutation,
  useAddShopInventoryItemMutation,
  usePlatformShopInventoryQuery,
  useSuperAdminOverviewQuery,
  useSuperAdminActivityQuery,
  useSuperAdminUsersQuery,
  useSuperAdminShopsQuery,
  useSuperAdminBookingsQuery,
} = api;
