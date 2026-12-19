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
