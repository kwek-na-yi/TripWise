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
  email: string;
  name: string;
  display_name: string;
  first_name: string;
  last_name: string;
  email_verified: boolean;
  date_joined: string;
  profile: Profile;
  google_linked: boolean;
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
  base_amount: Money;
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

export interface SavedLocation extends LocationRef {
  category_label: string;
  description: string;
  notes: string;
  estimated_duration_minutes: number | null;
  preferred_visit_time: string | null;
  external_place_id: string;
  data_source: "USER" | "EXTERNAL";
  visited: boolean;
  added_by: UserSummary | null;
  is_restaurant: boolean;
  created_at: string;
  updated_at: string;
}

export interface SpendingGoal {
  id: number;
  category: ExpenseCategory | "";
  category_label: string;
  amount: Money;
  created_at: string;
}
