export type Role = "customer" | "mechanic" | "shop_owner" | "admin" | "super_admin";

export interface ReverseGeocodeResult {
  address_line: string;
  city: string;
  pincode: string;
  landmark: string;
  display_name?: string;
  found?: boolean;
}

export interface DrivingRouteResult {
  found: boolean;
  distance_km: number | null;
  duration_min: number | null;
  positions: [number, number][];
}

export interface SuperAdminOverview {
  users_by_role: Record<string, number>;
  total_users: number;
  total_customers: number;
  total_mechanics: number;
  total_bikes: number;
  total_shops: number;
  pending_mechanic_approvals: number;
  pending_shop_approvals: number;
  bookings_today: number;
  bookings_week: number;
  active_bookings: number;
  completed_week: number;
  lost_week: number;
  revenue_total: number | string;
  revenue_week: number | string;
  shop_sales_week: number;
  status_breakdown: { status: string; count: number }[];
}

export interface SuperAdminActivityEvent {
  kind: "status_change" | "booking_created";
  at: string;
  booking_id: number;
  booking_number: string;
  customer: string | null;
  mechanic: string | null;
  from_status: string | null;
  to_status: string;
  changed_by: string | null;
  note: string;
}

export interface SuperAdminUserRow {
  id: number;
  email: string | null;
  phone: string | null;
  full_name: string;
  role: Role;
  city: string;
  is_active: boolean;
  is_verified: boolean;
  created_at: string;
  extra: Record<string, unknown>;
}

export interface SuperAdminShopRow {
  id: number;
  name: string;
  city: string;
  phone: string;
  is_active: boolean;
  stock_lines: number;
  sales_count: number;
  owner: {
    profile_id: number;
    user_id: number;
    email: string | null;
    full_name: string;
    approval_status: string;
  } | null;
}

export interface SuperAdminBookingRow {
  id: number;
  booking_number: string;
  status: string;
  outcome: "in_progress" | "completed" | "lost";
  service_type: string;
  customer: string | null;
  customer_name: string;
  mechanic: string | null;
  bike: string | null;
  total_amount: string;
  city: string;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  paid_at: string | null;
  last_update: { at: string; to_status: string; note: string } | null;
}

export interface User {
  id: number;
  email: string | null;
  phone: string | null;
  first_name: string;
  last_name: string;
  full_name: string;
  role: Role;
  avatar?: string | null;
  is_verified: boolean;
  address_line?: string;
  city?: string;
  state?: string;
  pincode?: string;
  latitude?: number | null;
  longitude?: number | null;
  fcm_token?: string;
  created_at?: string;
}

export interface Bike {
  id: number;
  brand: string;
  model: string;
  year: number;
  registration_number: string;
  color?: string;
  fuel_type?: string;
  odometer_km?: number | null;
  photo?: string | null;
  is_primary: boolean;
  notes?: string;
}

export type BookingServiceMode = "pickup" | "workshop_visit";

export const SERVICE_MODE_LABELS: Record<BookingServiceMode, string> = {
  pickup: "Pickup — mechanic comes to you",
  workshop_visit: "Workshop visit — you go to the mechanic",
};

export type BookingStatus =
  | "requested"
  | "accepted"
  | "on_the_way"
  | "vehicle_picked_up"
  | "in_service"
  | "waiting_approval"
  | "completed"
  | "payment_pending"
  | "paid"
  | "closed"
  | "rejected"
  | "cancelled";

export interface Booking {
  id: number;
  booking_number: string;
  customer: number;
  bike: number;
  bike_detail?: Bike;
  mechanic?: number | null;
  mechanic_detail?: MechanicProfile;
  service_type: string;
  issue_description: string;
  status: BookingStatus;
  address_line: string;
  landmark?: string;
  city: string;
  pincode?: string;
  latitude: number;
  longitude: number;
  scheduled_at?: string | null;
  service_mode?: BookingServiceMode;
  is_immediate: boolean;
  requires_pickup: boolean;
  labour_amount: string;
  parts_amount: string;
  gst_amount: string;
  platform_fee: string;
  discount_amount: string;
  advance_paid: string;
  total_amount: string;
  amount_due: string;
  customer_notes?: string;
  mechanic_notes?: string;
  estimate_items?: EstimateItem[];
  media?: { id: number; file: string; media_type: string }[];
  distance_km?: number;
  created_at: string;
}

export interface EstimateItem {
  id?: number;
  item_type: "labour" | "part" | "other";
  description: string;
  quantity: number;
  unit_price: string | number;
  total_price?: string;
}

export interface MechanicProfile {
  id: number;
  user: User;
  experience_years: number;
  bio: string;
  specialties: string[];
  service_areas: string[];
  service_radius_km: number;
  current_latitude?: number | null;
  current_longitude?: number | null;
  base_latitude?: number | null;
  base_longitude?: number | null;
  upi_id?: string;
  upi_display_name?: string;
  is_online: boolean;
  approval_status: string;
  rating_avg: string;
  rating_count: number;
  jobs_completed: number;
  total_earnings: string;
  distance_km?: number;
}

export interface ServiceCategory {
  id: number;
  name: string;
  code: string;
  description: string;
  base_price: string;
  estimated_minutes: number;
  requires_pickup: boolean;
}

export interface Review {
  id: number;
  booking: number;
  customer: number;
  customer_name?: string;
  mechanic: number;
  rating: number;
  comment: string;
  created_at: string;
}

export type PaymentMethod =
  | "razorpay"
  | "upi_gpay"
  | "upi_phonepe"
  | "upi_paytm";

export interface Payment {
  id: number;
  booking: number;
  amount: string;
  purpose: string;
  method?: PaymentMethod;
  status: string;
  customer_reported_at?: string | null;
  razorpay_order_id: string;
  invoice_number?: string;
  invoice_pdf?: string | null;
  created_at: string;
}

export interface PartCategory {
  id: number;
  name: string;
  code: string;
  description: string;
}

export interface PartSearchOffer {
  shop_id: number;
  shop_name: string;
  shop_address: string;
  shop_city: string;
  shop_phone: string;
  shop_latitude: string;
  shop_longitude: string;
  product_id: number;
  product_name: string;
  product_brand: string;
  product_unit: string;
  category_code: string;
  category_name: string;
  price: string;
  list_price?: string;
  discount_percent?: string;
  quantity: number;
  in_stock: boolean;
  distance_km: number;
  last_updated: string | null;
}

export interface BookingPartSuggestionLine {
  description: string;
  mechanic_quoted_price: string | null;
  lowest_shop_price: string | null;
  offers: PartSearchOffer[];
}

export interface BookingPartSuggestions {
  booking_id: number;
  booking_number: string;
  latitude: string;
  longitude: string;
  lines: BookingPartSuggestionLine[];
}

export interface ShopOwnerProfile {
  id: number;
  approval_status: string;
  rejection_reason: string;
  shop: {
    id: number;
    name: string;
    address_line: string;
    city: string;
    pincode: string;
    phone: string;
    latitude: string;
    longitude: string;
    is_active: boolean;
  };
  user_name: string;
}

export interface ShopInventoryItem {
  id: number;
  shop_id?: number;
  shop_name?: string;
  sku: string;
  name: string;
  price: string;
  quantity: number;
  unit: string;
  extra_attributes: Record<string, unknown>;
  updated_at?: string;
  created_at?: string;
}

export interface ShopInventoryPreviewRow {
  sku: string;
  name: string;
  price: string;
  quantity: number;
  unit: string;
  extra_attributes?: Record<string, unknown>;
  confidence?: number;
}

export interface ShopInventoryImportResult {
  id: number;
  shop_name?: string;
  original_filename: string;
  source_type?: "csv" | "xlsx" | "pdf" | "image";
  source_file_url?: string | null;
  status: string;
  rows_total: number;
  rows_imported: number;
  rows_failed: number;
  error_details: { row?: number; sku?: string; error: string }[];
  preview_rows?: ShopInventoryPreviewRow[];
  extraction_metadata?: Record<string, unknown>;
  catalog_count?: number;
  created_at: string;
}

export interface ShopStockRow {
  id: number;
  sku?: string;
  price: string;
  quantity: number;
  updated_at: string;
  product: {
    id: number;
    name: string;
    brand: string;
    unit: string;
    category?: { name: string; code: string };
  };
}

export interface ShopDiscountRule {
  id: number;
  name: string;
  mechanic: number | null;
  mechanic_name: string | null;
  min_purchase_count: number;
  min_total_spend: string;
  discount_percent: string;
  is_active: boolean;
}

export interface ShopSaleLine {
  id: number;
  product: number;
  product_name: string;
  quantity: number;
  unit_price: string;
  discount_percent: string;
  line_total: string;
}

export type ShopSaleType = "mechanic" | "walk_in";

export type ShopPaymentStatus = "pending" | "paid" | "cancelled";

export type ShopPaymentMethod = "cash" | "gpay" | "phonepe" | "paytm" | "card" | "account";

export interface ShopSale {
  id: number;
  sale_type: ShopSaleType;
  mechanic: number | null;
  mechanic_name: string | null;
  buyer_name: string;
  customer_name: string;
  customer_phone: string;
  subtotal: string;
  discount_amount: string;
  total: string;
  notes: string;
  payment_status: ShopPaymentStatus;
  payment_method: ShopPaymentMethod | "";
  created_at: string;
  lines?: ShopSaleLine[];
}

export interface MechanicLookup {
  id: number;
  full_name: string;
  phone: string | null;
  jobs_completed: number;
  rating_avg: string;
}

export interface NotificationItem {
  id: number;
  title: string;
  body: string;
  is_read: boolean;
  created_at: string;
  data?: { booking_id?: number; booking_number?: string; [key: string]: unknown };
}

export const SERVICE_TYPES = [
  { value: "general_service", label: "General Service" },
  { value: "breakdown", label: "Breakdown" },
  { value: "puncture", label: "Puncture" },
  { value: "battery", label: "Battery" },
  { value: "engine", label: "Engine" },
  { value: "brake", label: "Brake" },
  { value: "oil_change", label: "Oil Change" },
  { value: "chain", label: "Chain" },
  { value: "clutch", label: "Clutch" },
  { value: "accident_repair", label: "Accident Repair" },
  { value: "pickup_service", label: "Pickup Service" },
  { value: "custom", label: "Custom" },
] as const;

export const STATUS_LABELS: Record<BookingStatus, string> = {
  requested: "Requested",
  accepted: "Accepted",
  on_the_way: "On The Way",
  vehicle_picked_up: "Vehicle Picked Up",
  in_service: "In Service",
  waiting_approval: "Waiting Approval",
  completed: "Completed",
  payment_pending: "Payment Pending",
  paid: "Paid",
  closed: "Closed",
  rejected: "Rejected",
  cancelled: "Cancelled",
};
