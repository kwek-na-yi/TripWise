/* Shared API types. Money values are decimal strings as returned by Django. */

export type Money = string;

export interface UserSummary {
  id: number;
  name: string;
  email: string;
  avatar: string | null;
}

export interface Profile {
  home_currency: string;
  avatar: string | null;
  bio: string;
  phone: string;
  timezone: string;
}

export interface Me {
  id: number;
  /** Non-sequential account identifier, safe to show. */
  public_id: string;
  email: string;
  name: string;
  display_name: string;
  first_name: string;
  last_name: string;
  email_verified: boolean;
  date_joined: string;
  profile: Profile;
  google_linked: boolean;
  /** Created with Google and hasn't confirmed a display name yet. */
  needs_name: boolean;
  /** False for Google-only accounts. */
  has_password: boolean;
}

export interface Currency {
  code: string;
  name: string;
  symbol: string;
}

export interface Conversion {
  from: string;
  to: string;
  rate: string;
  inverse_rate: string;
  source: "SAMPLE" | "MANUAL" | "PROVIDER" | "IDENTITY";
  as_of: string | null;
  is_sample: boolean;
  amount: string;
  converted: string;
}

export interface RateOverride {
  id: number;
  base: string;
  quote: string;
  rate: string;
  as_of: string;
}

export type Role = "ADMIN" | "CO_ADMIN" | "MEMBER";
export type TripStatus = "UPCOMING" | "ONGOING" | "COMPLETED";

export interface Membership {
  id: number;
  user: UserSummary;
  role: Role;
  joined_at: string;
}

export interface Trip {
  id: number;
  name: string;
  destination: string;
  start_date: string;
  end_date: string;
  base_currency: string;
  destination_currency: string;
  budget: Money;
  description: string;
  cover_image: string | null;
  /** Freely licensed destination photo (Wikimedia Commons), used when no cover is uploaded. */
  destination_photo?: { url?: string; credit?: string; license?: string; license_url?: string; source_url?: string; reference_url?: string };
  destination_photo_checked?: boolean;
  status: TripStatus;
  duration_days: number;
  members: Membership[];
  my_role: Role | null;
  created_by: UserSummary | null;
  created_at: string;
  updated_at: string;
}

export interface Invitation {
  id: number;
  kind: "EMAIL" | "CODE";
  email: string;
  code: string | null;
  token: string;
  status: "PENDING" | "ACCEPTED" | "DECLINED" | "REVOKED";
  created_by: UserSummary | null;
  created_at: string;
  expires_at: string;
  accepted_by: UserSummary | null;
  accepted_at: string | null;
  use_count: number;
  is_expired: boolean;
  trip_name: string;
}

export interface InvitationPreview {
  token: string;
  kind: "EMAIL";
  email: string;
  status: Invitation["status"];
  expires_at: string;
  is_expired: boolean;
  created_by: UserSummary | null;
  already_member?: boolean;
  trip: { id: number; name: string; destination: string; start_date: string; end_date: string; member_count: number; cover_image: string | null };
}

export interface ActivityEntry {
  id: number;
  action: string;
  summary: string;
  target_type: string;
  target_id: string;
  data: Record<string, unknown>;
  actor: UserSummary | null;
  created_at: string;
}

export type ExpenseStatus = "PLANNED" | "PENDING" | "PAID";
export type EffectiveStatus = ExpenseStatus | "OVERDUE";
export type SplitMethod = "EQUAL" | "FIXED" | "PERCENTAGE";
export type ExpenseCategory = "ACCOMMODATION" | "FOOD" | "TRANSPORT" | "SHOPPING" | "ATTRACTIONS" | "ENTERTAINMENT" | "FLIGHTS" | "TICKETS" | "OTHER";
export type PaymentMethod = "" | "CASH" | "CARD" | "BANK_TRANSFER" | "E_WALLET" | "OTHER";

export interface LocationRef {
  id: number;
  name: string;
  address: string;
  latitude: string | null;
  longitude: string | null;
  category: string;
  photo_url?: string;
  photo_credit?: string;
  photo_license?: string;
}

export interface ExpenseSplit {
  user: UserSummary;
  share_amount: Money;
  base_share_amount: Money;
  percentage: string | null;
}

export interface VendorPayment {
  id: number;
  paid_by: UserSummary;
  amount: Money;
  currency: string;
  method: PaymentMethod;
  paid_at: string;
  reversed: boolean;
}

export interface Expense {
  id: number;
  description: string;
  category: ExpenseCategory;
  category_label: string;
  status: ExpenseStatus;
  effective_status: EffectiveStatus;
  amount: Money;
  currency: string;
  exchange_rate: string;
  rate_source: string;
  rate_as_of: string | null;
  base_amount: Money;
  home_currency: string;
  home_rate: string | null;
  home_rate_source: string;
  home_rate_as_of: string | null;
  expense_date: string;
  payment_deadline: string | null;
  payment_method: PaymentMethod;
  booking_url: string;
  booking_reference: string;
  payer: UserSummary | null;
  split_method: SplitMethod;
  splits: ExpenseSplit[];
  location: LocationRef | null;
  notes: string;
  paid_at: string | null;
  has_receipt: boolean;
  receipt_name: string | null;
  can_edit: boolean;
  vendor_payments: VendorPayment[];
  created_by: UserSummary | null;
  modified_by: UserSummary | null;
  created_at: string;
  updated_at: string;
}

export interface ParsedExpense {
  description: string;
  amount: string | null;
  currency: string;
  category: ExpenseCategory;
  payer: number | null;
  participants: number[];
  split_method: SplitMethod;
  expense_date: string;
  notes: string[];
  parser: string;
}

export interface SavedLocation extends Omit<LocationRef, "category"> {
  category: LocationCategory;
  category_label: string;
  description: string;
  notes: string;
  estimated_duration_minutes: number | null;
  preferred_visit_time: string | null;
  external_place_id: string;
  data_source: "USER" | "EXTERNAL";
  coordinate_source: "" | "SEARCH" | "PIN" | "MANUAL";
  approximate: boolean;
  provider: string;
  days: { id: number; date: string; index: number; stop_id: number }[];
  /** Freely licensed photo of this place (Wikimedia Commons); empty strings when none. */
  photo_url?: string;
  photo_credit?: string;
  photo_license?: string;
  photo_license_url?: string;
  photo_source_url?: string;
  reference_url?: string;
  photo_checked_at?: string | null;
  /** OpenStreetMap opening_hours, from the places provider (never AI-written); empty when unknown. */
  opening_hours?: string;
  website?: string;
  details_checked_at?: string | null;
  visited: boolean;
  added_by: UserSummary | null;
  is_restaurant: boolean;
  restaurant_id: number | null;
  created_at: string;
  updated_at: string;
}

/** A place on the group's Discovery Board. */
export interface BoardPlace extends SavedLocation {
  keen: UserSummary[];
  keen_count: number;
  i_am_keen: boolean;
  comment_count: number;
}

export interface Board {
  places: BoardPlace[];
  members: number;
}

export interface PlaceComment {
  id: number;
  author: UserSummary | null;
  body: string;
  created_at: string;
}

export interface SpendingGoal {
  id: number;
  category: ExpenseCategory | "";
  category_label: string;
  amount: Money;
  created_at: string;
}

export type PairStatus = "UNPAID" | "PARTIALLY_PAID" | "AWAITING_CONFIRMATION" | "SETTLED" | "REJECTED";
export type ReimbursementStatus = "AWAITING_CONFIRMATION" | "CONFIRMED" | "REJECTED" | "CANCELLED";
export type ReimbursementMethod = "CASH" | "BANK_TRANSFER" | "E_WALLET" | "CARD" | "OTHER";

export interface PairBalance {
  debtor: UserSummary;
  creditor: UserSummary;
  owed: Money;
  paid: Money;
  awaiting: Money;
  remaining: Money;
  available_to_pay: Money;
  status: PairStatus;
  involves_me: boolean;
}

export interface MemberBalance {
  user: UserSummary;
  is_member: boolean;
  paid_for_group: Money;
  personal_share: Money;
  net: Money;
}

export interface Balances {
  currency: string;
  pairs: PairBalance[];
  members: MemberBalance[];
  suggestions: { from: UserSummary; to: UserSummary; amount: Money }[];
  totals: { outstanding: Money; awaiting: Money };
  me: { net: Money; owe: Money; owed: Money; to_confirm: number };
}

export interface Reimbursement {
  id: number;
  payer: UserSummary;
  recipient: UserSummary;
  amount: Money;
  method: ReimbursementMethod;
  method_label: string;
  is_digital: boolean;
  reference: string;
  note: string;
  status: ReimbursementStatus;
  rejection_reason: string;
  created_by: UserSummary | null;
  created_at: string;
  responded_at: string | null;
  history: { id: number; action: string; note: string; actor: UserSummary | null; created_at: string }[];
}

export interface CategoryTotal {
  category: ExpenseCategory;
  label: string;
  actual: Money;
  expected: Money;
  count: number;
  share: Money | null;
}

export interface GoalProgress {
  id: number;
  category: ExpenseCategory | "";
  label: string;
  target: Money;
  current: Money;
  expected: Money;
  remaining: Money;
  utilisation: Money | null;
  on_track: boolean;
}

export interface HealthFlag {
  level: "critical" | "serious" | "warning" | "info";
  message: string;
  /** Present on current servers: lets the client phrase the flag in the display currency. */
  code?: "overdue" | "forecast_over" | "near_budget" | "outstanding" | "pending";
  amount?: Money;
  count?: number;
}

export interface MemberContribution {
  user: UserSummary;
  paid_for_group: Money;
  personal_share: Money;
  paid_on_behalf_of_others: Money;
  net_balance: Money;
}

export interface DailyPoint {
  date: string | null;
  label: string;
  amount: Money;
  cumulative: Money;
  is_future?: boolean;
}

export interface TripAnalytics {
  currency: string;
  timeline: { today: string; total_days: number; elapsed_days: number; remaining_days: number; days_until_start: number };
  budget: Money;
  actual: Money;
  pending: Money;
  pending_count: number;
  overdue: Money;
  overdue_count: number;
  planned: Money;
  expected: Money;
  forecast: Money;
  forecast_method: string;
  daily_run_rate: Money | null;
  projected_additional: Money;
  remaining_budget: Money;
  remaining_after_expected: Money;
  forecast_overrun: Money;
  budget_utilisation: Money | null;
  expected_utilisation: Money | null;
  forecast_utilisation: Money | null;
  outstanding_reimbursements: Money;
  awaiting_confirmation: Money;
  average_daily: Money | null;
  recommended_daily_allowance: Money | null;
  categories: CategoryTotal[];
  health: { state: "no_budget" | "over" | "watch" | "on_track"; label: string; flags: HealthFlag[] };
  goals: GoalProgress[];
  daily: DailyPoint[];
  members: MemberContribution[];
  insights: { kind: string; title: string; detail: string }[];
  me: { personal_share: Money; paid_for_group: Money; owe: Money; owed: Money; upcoming_share: Money };
}

export interface OverviewTripRow {
  trip: Trip;
  finance: {
    currency: string;
    budget: Money;
    actual: Money;
    expected: Money;
    pending: Money;
    outstanding: Money;
    my_owe: Money;
    my_owed: Money;
    my_share: Money;
    budget_utilisation: Money | null;
  };
}

export interface Overview {
  home_currency: string;
  counts: { total: number; ongoing: number; upcoming: number; completed: number };
  personal: { currency: string; owe: Money; owed: Money; net: Money; total_share: Money; unconverted_currencies: string[]; rate_note: string; converted?: boolean };
  trips: OverviewTripRow[];
  next_trip: OverviewTripRow | null;
  next_up: {
    day_id: number;
    date: string;
    is_today: boolean;
    title: string;
    remaining: number;
    stops: { id: number; title: string; kind: StopKind; start_time: string | null; duration_minutes: number; place: string }[];
  } | null;
  /** Planned activities on the next trip, and its first date from today with nothing planned. */
  itinerary_summary?: { planned: number; open_day: { id: number | null; date: string; index: number; is_today: boolean } | null } | null;
  deadlines: {
    id: number;
    trip: { id: number; name: string };
    description: string;
    amount: Money;
    currency: string;
    base_amount: Money;
    base_currency: string;
    payment_deadline: string;
    overdue: boolean;
    days_left: number;
    payer: UserSummary | null;
  }[];
  activity: (ActivityEntry & { trip: { id: number; name: string } })[];
  invitations: InvitationPreview[];
}

export type StopKind = "ACTIVITY" | "MEAL" | "TRANSPORT" | "REST" | "STAY";

export interface ItineraryStop {
  id: number;
  day: number;
  position: number;
  title: string;
  kind: StopKind;
  location: LocationRef | null;
  start_time: string | null;
  starts_next_day: boolean;
  /** Local date-times at the destination; the end may be on a later date. */
  starts_at: string | null;
  ends_at: string | null;
  end_time: string | null;
  ends_on_later_day: boolean;
  duration_minutes: number;
  travel_minutes: number | null;
  travel_mode: string;
  is_locked: boolean;
  visited: boolean;
  notes: string;
  updated_by: UserSummary | null;
  updated_at: string;
  /** A member's own per-person estimate; never filled in by the app. */
  estimated_cost?: Money | null;
  estimated_cost_currency?: string;
}

export interface DaySpending {
  currency: string;
  members: number;
  estimated: {
    per_person: Money;
    group: Money;
    categories: { category: string; label: string; per_person: Money }[];
    with_estimate: number;
    without: string[];
    converted_at_todays_rate: boolean;
  };
  recorded: { group: Money; count: number; categories: { category: string; label: string; amount: Money }[] };
}

export interface ItineraryIssue {
  level: "critical" | "warning" | "info";
  code: string;
  message: string;
  stop_ids: number[];
}

export interface ItineraryDay {
  id: number;
  date: string;
  title: string;
  notes: string;
  day_start: string;
  index: number;
  in_trip: boolean;
  stops: ItineraryStop[];
  /** Activities from earlier days still running after this day's midnight (shown once, on their own day). */
  spending?: DaySpending;
  carry_in?: { stop_id: number; title: string; day: number; kind: StopKind; starts_at: string; ends_at: string }[];
  analysis: {
    stops: Record<string, { end: number | null; straight_line_km: number | null; travel_known: boolean }>;
    issues: ItineraryIssue[];
    clusters: number[][];
    free_time: { after_stop: number; from: string; to: string; minutes: number }[];
    scheduled_minutes: number;
    packed: boolean;
  };
}

export interface Itinerary {
  days: ItineraryDay[];
  totals: { stops: number; visited: number; issues: number };
  notes: string;
  schedule_issues?: ItineraryIssue[];
}

export type FoodCategory = "RESTAURANT" | "CAFE" | "NIGHT_MARKET";
export type RestaurantStatus = "IDEA" | "SHORTLIST" | "BOOKED" | "SKIPPED";

export interface Restaurant {
  id: number;
  photo?: { url: string; credit: string; license: string; license_url: string; source_url: string; reference_url: string } | null;
  location_id: number;
  name: string;
  address: string;
  latitude: string | null;
  longitude: string | null;
  category: FoodCategory;
  description: string;
  notes: string;
  visited: boolean;
  estimated_duration_minutes: number | null;
  preferred_visit_time: string | null;
  cuisine: string;
  price_level: number | null;
  price_note: string;
  hours_note: string;
  must_try: string;
  dietary: string;
  source_url: string;
  reservation_needed: boolean;
  status: RestaurantStatus;
  verified_rating: string | null;
  verified_source: string;
  data_source: "USER" | "EXTERNAL";
  added_by: UserSummary | null;
  votes: { up: number; down: number; score: number; mine: -1 | 0 | 1 };
  wishlist: { count: number; mine: boolean };
  planned_stops: { id: number; date: string }[];
  can_edit: boolean;
  created_at: string;
  updated_at: string;
}

export type LocationCategory = "ATTRACTION" | "RESTAURANT" | "CAFE" | "NIGHT_MARKET" | "SHOPPING" | "ENTERTAINMENT" | "ACCOMMODATION" | "TRANSPORT" | "OTHER";

export interface ChatMessage {
  id: number;
  kind: "MESSAGE" | "ANNOUNCEMENT";
  body: string;
  author: UserSummary | null;
  created_at: string;
  edited_at: string | null;
  is_deleted: boolean;
}

export interface ChatPage {
  results: ChatMessage[];
  has_more: boolean;
  unread: number;
}

export type NotificationKind =
  | "EXPENSE_NEW"
  | "EXPENSE_ASSIGNED"
  | "EXPENSE_UPDATED"
  | "PAYMENT_DUE_SOON"
  | "PAYMENT_OVERDUE"
  | "REIMBURSEMENT_SUBMITTED"
  | "REIMBURSEMENT_CONFIRMED"
  | "REIMBURSEMENT_REJECTED"
  | "INVITATION"
  | "MEMBER_JOINED"
  | "ITINERARY_UPDATED"
  | "ANNOUNCEMENT";

export interface AppNotification {
  id: number;
  kind: NotificationKind;
  kind_label: string;
  title: string;
  body: string;
  link: string;
  is_read: boolean;
  created_at: string;
  trip: { id: number; name: string } | null;
  actor: UserSummary | null;
}

export interface NotificationPage {
  results: AppNotification[];
  has_more: boolean;
  unread: number;
}

export type AICapability = "assistant" | "expenses" | "insights" | "itinerary" | "food";

export interface AIStatus {
  provider: string;
  connected: boolean;
  message: string;
  services: { key: AICapability; name: string; description: string; interface: string; connected: boolean }[];
  usage: { used_today: number; daily_limit: number; remaining_today: number; model: string } | null;
}

export type PlanItemKind = "ACTIVITY" | "MEAL" | "TRANSPORT" | "REST" | "STAY";

export interface PlanItem {
  ref: string;
  source: "ai" | "user" | "existing";
  start_time: string | null;
  end_time: string | null;
  duration_minutes: number;
  title: string;
  kind: PlanItemKind;
  place_name: string;
  place_id: number | null;
  existing_stop_id: number | null;
  reason: string;
  notes: string;
  warnings: string[];
  computed: string[];
  distance_km: number | null;
  accepted: boolean;
  /** How to get here from the previous kept item (provider routes only). */
  leg?: PlanLeg | null;
  /** Opening hours check for this visit (OpenStreetMap via Geoapify), or null for generic items. */
  hours?: PlanHours | null;
}

export interface TravelOption {
  mode: "walk" | "transit" | "drive";
  minutes: number;
  distance_km: number;
  approximate: boolean;
  steps: { kind: "walk" | "ride"; text: string; minutes: number; distance_m: number }[];
}

export interface PlanLeg {
  from: string;
  gap_minutes: number | null;
  options: TravelOption[];
  best: TravelOption["mode"] | null;
  status: "ok" | "unavailable" | "no_location" | "same_place";
  straight_km: number | null;
  directions_url: string;
}

export interface PlanHours {
  status: "open" | "closed" | "conflict" | "unverified";
  message: string;
  today: string;
  source: string;
  checked_at: string | null;
}

export interface PlanFeasibility {
  fits: boolean;
  reasons: { code: string; text: string; place_id?: number }[];
  suggestions: { action: string; text: string }[];
}

export interface PlanAnalysis {
  mode?: "only" | "mix" | "suggest";
  selected_place_ids?: number[];
  not_included?: { place_id: number; name: string; reason: string }[];
  feasibility?: PlanFeasibility;
  repaired?: string[];
  provider_note?: string;
}

export interface AIDayPlan {
  id: number;
  day: number;
  date: string;
  request: string;
  preferences: { start_time: string; end_time: string; pace: "relaxed" | "balanced" | "packed"; budget: "budget" | "moderate" | "splurge"; include_meals: boolean };
  status: "DRAFT" | "APPLIED" | "DISCARDED";
  title: string;
  summary: string;
  rationale: string;
  items: PlanItem[];
  analysis?: PlanAnalysis;
  version: number;
  batch: string;
  model: string;
  can_undo: boolean;
  created_at: string;
  updated_at: string;
}

export interface ActivityIdea {
  title: string;
  category: LocationCategory;
  area: string;
  why: string;
  best_time: string;
  duration_minutes: number | null;
  pairs_with: string;
  check: string;
  /** The real place this idea was matched to by the places provider, or null when not found. */
  place?: { name: string; address: string; latitude: number; longitude: number; external_id: string; provider: string; source: string } | null;
  /** Already saved to this trip. */
  saved_place_id?: number | null;
}
export interface FoodIdeas {
  intro: string;
  picks: { restaurant_id: number; name: string; why: string; fits_when: string }[];
  ideas: { dish: string; why: string; where_to_look: string }[];
}
export interface BudgetExplanation {
  headline: string;
  points: string[];
  tips: string[];
}

export interface AIMessage {
  id: number;
  role: "USER" | "ASSISTANT";
  content: string;
  status: "NOT_SENT" | "PENDING" | "COMPLETE" | "FAILED";
  status_label: string;
  capability: AICapability | "";
  provider: string;
  created_at: string;
}

export interface AIConversation {
  id: number;
  title: string;
  created_at: string;
  updated_at: string;
  message_count: number;
  last_message: string;
}

export interface AIConversationDetail extends AIConversation {
  messages: AIMessage[];
}

export interface MapStatus {
  search: boolean;
  routing: boolean;
  provider: string | null;
  attribution: string;
  route_modes: ("walk" | "drive")[];
  setup_hint: string;
  credits_today: number;
  daily_limit: number;
  weather: boolean;
  center: { latitude: number; longitude: number; zoom: number; label: string } | null;
}

export interface PlaceSearchResult {
  external_id: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  category: LocationCategory;
  provider: string;
  precise: boolean;
  result_type: string;
  area_note: string;
}

export interface DayRoute {
  day: number;
  available: boolean;
  reason?: "not_configured" | "too_few_places";
  message?: string;
  stop_ids: number[];
  skipped_stop_ids: number[];
  mode?: "walk" | "drive";
  distance_m?: number;
  duration_s?: number;
  legs?: { from_stop: number; to_stop: number; distance_m: number; duration_s: number }[];
  geometry?: { type: "MultiLineString"; coordinates: [number, number][][] };
  provider?: string;
  attribution?: string;
  cached?: boolean;
}

export interface TripWeather {
  available: boolean;
  source: string;
  attribution: string;
  message?: string;
  location: { latitude: number; longitude: number; label: string; basis: string } | null;
  fetched_at: string | null;
  days: { date: string; code: number | null; summary: string; temp_max: number | null; temp_min: number | null; precip_probability: number | null; precip_mm: number | null; wet: boolean }[];
}
