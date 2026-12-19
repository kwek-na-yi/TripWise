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
