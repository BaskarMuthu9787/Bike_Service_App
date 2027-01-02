export type Role = "customer" | "mechanic" | "shop_owner" | "car_showroom" | "admin" | "super_admin";

export type ServiceVertical = "bike" | "car";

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

export interface CancelQuote {
  cancellation_fee: string;
  other_charges: string;
  /** Cars: what the customer pays for, GST as the last line. Empty for bikes. */
  lines?: { label: string; amount: string }[];
  total: string;
  advance_paid: string;
  amount_due: string;
  refund: string;
}

export interface BookingPricePreview {
  cancellation_fee?: string;
  service_mode: string;
  rate_per_km: string;
  min_trip_fee?: string;
  pickup_distance_km: string;
  pickup_fee: string;
  distance_source: "road" | "straight" | "none" | string;
  fee_estimated: boolean;
  gst_amount: string;
  platform_fee: string;
  estimated_total: string;
  advance_amount: string;
  gst_percent: string;
  platform_fee_percent: string;
}

export interface SuperAdminOverview {
  users_by_role: Record<string, number>;
  total_users: number;
  total_customers: number;
  total_mechanics: number;
  total_bikes: number;
  total_cars: number;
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
  vertical: ServiceVertical;
  vehicle: string | null;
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
  preferred_vertical?: ServiceVertical;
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

export interface Car {
  id: number;
  brand: string;
  model: string;
  variant?: string;
  /** Chassis number, 17 letters and digits. */
  vin?: string;
  year: number;
  registration_number: string;
  color?: string;
  segment?: string;
  fuel_type?: string;
  odometer_km?: number | null;
  photo?: string | null;
  is_primary: boolean;
  notes?: string;
}

export type BookingServiceMode = "pickup" | "workshop_visit";

export type DropMode = "workshop_pickup" | "return_to_pickup" | "return_to_custom";

export const DROP_MODE_LABELS: Record<DropMode, string> = {
  workshop_pickup: "Collect from workshop",
  return_to_pickup: "Drop at original pickup address",
  return_to_custom: "Drop at another address",
};

export const SERVICE_MODE_LABELS: Record<BookingServiceMode, string> = {
  pickup: "Pickup — mechanic comes to you",
  workshop_visit: "Workshop visit — you go to the mechanic",
};

export type BookingStatus =
  | "requested"
  | "accepted"
  | "on_the_way"
  | "vehicle_picked_up"
  | "on_the_way_to_workshop"
  | "in_service"
  | "awaiting_repair_approval"
  | "repair_finished"
  | "waiting_approval"
  | "completed"
  | "payment_pending"
  | "paid"
  | "return_from_workshop"
  | "return_on_the_way"
  | "return_delivered"
  | "closed"
  | "rejected"
  | "timed_out"
  | "cancelled";

export type BookingLeg = "pickup_inbound" | "return_outbound" | "parts_collect";

export type LegAssignmentStatus = "pending" | "active" | "completed" | "cancelled";

export interface BookingLegAssignment {
  id: number;
  leg: BookingLeg;
  leg_label: string;
  status: LegAssignmentStatus;
  assigned_user: number;
  assigned_user_name: string;
  /** Null for customers. */
  expected_payout?: string | null;
  payout_amount?: string;
  payout_paid_at?: string | null;
  completed_at?: string | null;
  created_at: string;
}

export interface ColleagueLegHistoryRow {
  id: number;
  booking_id: number;
  booking_number: string;
  leg: BookingLeg;
  leg_label: string;
  status: LegAssignmentStatus;
  expected_payout?: string | null;
  payout_amount: string;
  payout_paid_at?: string | null;
  completed_at?: string | null;
  created_at: string;
}

export interface ColleagueLegSummary {
  pending_requests: number;
  active_legs: number;
  completed_legs: number;
  total_earnings: string;
  pending_payout?: string;
}

export interface BookingFieldRunner {
  name: string;
  phone: string;
  leg: "pickup" | "return";
  workshop_name: string;
  is_on_trip: boolean;
}

export interface WorkshopContext {
  workshop_role: "none" | "owner" | "colleague";
  owner_profile_id: number | null;
  owner_name: string;
  member_id?: number | null;
  available_for_runs?: boolean;
  has_workshop_team?: boolean;
  assignable_colleagues_count?: number;
  leg_summary?: ColleagueLegSummary;
}

export interface WorkshopTeamMember {
  id: number;
  display_name: string;
  phone: string;
  is_active: boolean;
  available_for_runs: boolean;
  member_user_id: number;
  email?: string;
  created_at: string;
}

export type CarPartStatus = "asking" | "ordered" | "collected" | "arrived" | "cancelled";

/** Who brings the part. A car owner who collects it also pays the showroom. */
export type CollectBy = "garage" | "customer" | "delivery";

export interface NearbyShowrooms {
  brand: string;
  garage: { lat: number; lng: number } | null;
  showrooms: {
    id: number;
    name: string;
    phone: string;
    address: string;
    lat: number;
    lng: number;
    approximate: boolean;
    km: number;
    collect_fee: string;
    hours: string;
    photo: string | null;
    /** Its staff answer in the app. */
    has_login: boolean;
  }[];
}

export interface ShowroomDetails {
  id: number;
  name: string;
  brand: string;
  phone: string;
  address: string;
  hours: string;
  latitude: string;
  longitude: string;
  photo: string | null;
  approximate: boolean;
}

export interface MyShowroom {
  approval_status: "pending" | "approved" | "rejected" | null;
  rejection_reason?: string;
  showroom: ShowroomDetails | null;
}

export interface ShowroomStaffRow extends MyShowroom {
  id: number;
  person: string;
  email: string | null;
  phone: string | null;
  on_our_map: boolean;
}

interface ShowroomPart {
  part: number;
  name: string;
  part_number: string;
  quantity: number;
  has_photo: boolean;
  reference: string;
  car: string;
  year: number;
  fuel: string;
  vin: string;
  garage: { name: string; phone: string; lat: number | null; lng: number | null };
}

export interface ShowroomRequest extends ShowroomPart {
  id: number;
  status: "waiting" | "answered" | "no_stock" | "closed";
  asked_at: string;
  can_change: boolean;
  answer: { price: string; kind: "genuine" | "other_brand"; ready_on: string | null; note: string } | null;
}

export interface ShowroomOrder extends ShowroomPart {
  status: CarPartStatus;
  ready: boolean;
  price: string;
  total: string;
  collect_by: CollectBy;
  collector: string;
  ordered_at: string;
  expected_on: string | null;
  bill_number: string;
  has_bill_photo: boolean;
}

/** A showroom part on the repair list, as everybody on the booking sees it. */
export interface ListedCarPart {
  id: number;
  repair_option: number;
  name: string;
  part_number: string;
  quantity: number;
  status: CarPartStatus;
  showroom: string;
  kind_label: string;
  /** One piece, GST included. */
  price: string;
  /** One piece, before GST: the bill adds GST itself. */
  bill_price: string;
  bill_description: string;
  ready_on: string | null;
  expected_on: string | null;
  collect_by: CollectBy;
  collect_km: string;
  /** The garage's trip to the showroom, before GST. */
  collect_fee: string;
  trip_description: string;
  phone: string;
  place: { address: string; lat: number; lng: number } | null;
  /** The colleague's run that brings it. */
  run: number | null;
  ready: boolean;
  has_photo: boolean;
  has_bill_photo: boolean;
}

export interface CarPartQuote {
  id: number;
  place: number | null;
  showroom: string;
  phone: string;
  price: string;
  kind: "genuine" | "other_brand";
  kind_label: string;
  ready_on: string | null;
  note: string;
}

/** The garage's own view, with every showroom's price. */
export interface GaragePart {
  id: number;
  name: string;
  part_number: string;
  quantity: number;
  status: CarPartStatus;
  chosen_quote: number | null;
  listed_quote: number | null;
  repair_option: number | null;
  decision: RepairCustomerDecision | null;
  expected_on: string | null;
  bill_number: string;
  collect_by: CollectBy;
  listed_collect_by: CollectBy | "";
  collect_fee: string;
  run_status: LegAssignmentStatus | null;
  run_name: string;
  ready: boolean;
  has_photo: boolean;
  has_bill_photo: boolean;
  asks: { showroom: number; name: string; status: ShowroomRequest["status"]; status_label: string }[];
  quotes: CarPartQuote[];
}

export type GarageParts = { vin: string; parts: GaragePart[] };

export type RepairCustomerDecision = "pending" | "approved" | "deferred";

export interface BookingRepairOption {
  id: number;
  work_type: string;
  work_type_label?: string;
  description: string;
  display_label?: string;
  labour_amount: string;
  parts_amount: string;
  line_total: string;
  customer_decision: RepairCustomerDecision;
  decided_at?: string | null;
}

export type HandoverLeg = "pickup" | "return";

export type FuelLevel = "empty" | "quarter" | "half" | "three_quarter" | "full";

export interface HandoverRecord {
  id: number;
  leg: HandoverLeg;
  leg_label: string;
  odometer_km: number;
  fuel_level: FuelLevel;
  fuel_level_label: string;
  photo_ids: number[];
  otp_sent_at?: string | null;
  otp_expires_at?: string | null;
  verified_at?: string | null;
}

export interface RefundRequest {
  id: number;
  booking: number;
  booking_number: string;
  payer: "workshop" | "platform";
  amount: string;
  status: "due" | "sent" | "confirmed" | "admin_refunded";
  reference?: string;
  sent_at?: string | null;
  confirmed_at?: string | null;
  /** Set once the refund was chased because nobody acted, or reported missing. */
  escalated_at?: string | null;
  created_at: string;
}

export interface BookingMediaRow {
  id: number;
  /** Signed-in download address. */
  file: string;
  filename?: string;
  media_type: string;
  caption?: string;
  created_at?: string;
}

export interface Booking {
  id: number;
  status_history?: { from_status: string; to_status: string; created_at: string }[];
  booking_number: string;
  customer: number;
  vertical?: ServiceVertical;
  bike?: number | null;
  bike_detail?: Bike;
  car?: number | null;
  car_detail?: Car;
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
  estimated_days?: number | null;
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
  cancellation_reason?: string;
  cancellation_fee?: string;
  cancellation_return_pending?: boolean;
  inspection_only?: boolean;
  inspection_fee?: string;
  bill_change_pending?: boolean;
  paid_at?: string | null;
  handovers?: HandoverRecord[];
  refund_requests?: RefundRequest[];
  rejection_reason?: string;
  request_expires_at?: string | null;
  estimate_items?: EstimateItem[];
  media?: BookingMediaRow[];
  /** Sent only to the colleague on a run; the phone is empty until they accept. */
  customer_contact?: { name: string; phone: string } | null;
  car_parts?: ListedCarPart[];
  repair_options?: BookingRepairOption[];
  distance_km?: number;
  pickup_distance_km?: string | number;
  drop_distance_km?: string | number;
  pickup_fee?: string;
  drop_fee?: string;
  drop_mode?: DropMode | "";
  drop_address_line?: string;
  drop_landmark?: string;
  drop_city?: string;
  drop_pincode?: string;
  drop_latitude?: number | null;
  drop_longitude?: number | null;
  drop_contact_name?: string;
  drop_contact_phone?: string;
  return_trip_started_at?: string | null;
  trip_share_url?: string;
  trip_share_leg?: "pickup" | "return" | "";
  trip_share_updated_at?: string | null;
  leg_assignments?: BookingLegAssignment[];
  field_runner?: BookingFieldRunner | null;
  created_at: string;
}

export type ChatMessageType = "text" | "image" | "video" | "audio" | "document";

export interface ChatMessage {
  id: number;
  sender: number;
  sender_name: string;
  body: string;
  message_type: ChatMessageType;
  mime_type?: string;
  original_filename?: string;
  file_size?: number | null;
  attachment?: string | null;
  attachment_url?: string | null;
  is_read: boolean;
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
  location_updated_at?: string | null;
  approval_status: string;
  rating_avg: string;
  rating_count: number;
  jobs_completed: number;
  total_earnings: string;
  serves_bike?: boolean;
  serves_car?: boolean;
  /** What an approved mechanic asked to repair too. Waits for the admin. */
  requested_vehicle?: "" | ServiceVertical;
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
  confirm_due_at?: string | null;
  dispute_status?: "open" | "confirmed" | "rejected" | null;
  razorpay_order_id: string;
  invoice_number?: string;
  invoice_pdf?: string | null;
  created_at: string;
}

export interface PaymentDispute {
  id: number;
  status: "open" | "confirmed" | "rejected";
  payment: Payment;
  booking_id: number;
  booking_number: string;
  booking_status: BookingStatus;
  customer_name: string;
  customer_phone?: string | null;
  mechanic_name?: string | null;
  mechanic_phone?: string | null;
  resolution_note?: string;
  resolved_at?: string | null;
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
  /** Text while the owner is correcting it on the review screen. */
  quantity: number | string;
  unit: string;
  extra_attributes?: Record<string, unknown>;
  confidence?: number;
  /** Line number in the uploaded file. */
  row_number?: number;
  error?: string;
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

export type ShopOfferAudience = "mechanic" | "customer" | "all";

export interface ShopDiscountRule {
  id: number;
  name: string;
  audience: ShopOfferAudience;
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

export interface ShopSalesFilter {
  q?: string;
  type?: ShopSaleType | "";
  status?: "paid" | "pending" | "";
  from?: string;
  to?: string;
  mechanic?: number;
  phone?: string;
  page?: number;
}

export interface ShopSalesHistory {
  count: number;
  page: number;
  pages: number;
  paid_total: string;
  unpaid_total: string;
  discount_total: string;
  results: ShopSale[];
}

export interface ShopSalesSummary {
  sales_count: number;
  sales_this_week: number;
  revenue: string;
  unpaid: string;
}

export interface ShopBuyer {
  type: ShopSaleType;
  mechanic: number | null;
  name: string;
  phone: string;
  purchases: number;
  spent: string;
  unpaid: string;
  last_purchase: string;
}

export interface ShopCustomer {
  phone: string;
  returning: boolean;
  name: string;
  purchase_count: number;
  total_spend: string;
  unpaid: string;
  last_purchase: string | null;
  discount_percent: string;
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

export const CAR_SERVICE_TYPES = [
  { value: "periodic_service", label: "Periodic / General Service" },
  { value: "ac_service", label: "AC Service" },
  { value: "car_breakdown", label: "Breakdown / Tow" },
  { value: "brake", label: "Brake Service" },
  { value: "engine", label: "Engine / Diagnostics" },
  { value: "battery", label: "Battery" },
  { value: "oil_change", label: "Oil Change" },
  { value: "denting_painting", label: "Denting & Painting" },
  { value: "car_electrical", label: "Electrical" },
  { value: "tyre_alignment", label: "Tyre & Wheel Alignment" },
  { value: "accident_repair", label: "Accident Repair" },
  { value: "custom", label: "Other" },
] as const;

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
  on_the_way: "On the way",
  vehicle_picked_up: "Vehicle picked up",
  on_the_way_to_workshop: "On the way to workshop",
  in_service: "In service",
  awaiting_repair_approval: "Repair approval",
  repair_finished: "Repair finished",
  waiting_approval: "Bill approval",
  completed: "Completed",
  payment_pending: "Payment due",
  paid: "Paid",
  return_from_workshop: "Collecting from workshop",
  return_on_the_way: "Returning to customer",
  return_delivered: "Handed over to customer",
  closed: "Closed",
  rejected: "Rejected",
  timed_out: "Timed out",
  cancelled: "Cancelled",
};
