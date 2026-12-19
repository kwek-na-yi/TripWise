# Database schema

PostgreSQL 16, managed by Django migrations (`backend/apps/*/migrations`). Money columns are
`numeric(14,2)`; rates are `numeric(20,10)`. Integrity rules that matter for correctness are enforced
as database constraints, not only in Python.

```
User ─1:1─ UserProfile
User ─< TripMembership >─ Trip ─< TripInvitation
                          │
                          ├─< SavedLocation ─1:1─ Restaurant ─< RestaurantVote / RestaurantWish
                          ├─< Expense ─< ExpenseSplit, ─< VendorPayment      (Expense → SavedLocation?)
                          ├─< SpendingGoal
                          ├─< Reimbursement ─< PaymentConfirmation
                          ├─< ItineraryDay ─< ItineraryStop                  (Stop → SavedLocation?)
                          ├─< ChatMessage, ChatReadState
                          ├─< Notification (also per User)
                          ├─< AIConversation ─< AIMessage
                          └─< AuditLog
Currency ─< CurrencyRate
```

## Accounts

| Table | Key columns | Constraints / notes |
|---|---|---|
| `accounts_user` | `email` (login, unique), `display_name`, `email_verified`, Django auth fields | No username |
| `accounts_userprofile` | `user` 1:1, `home_currency`, `avatar`, `bio`, `phone`, `timezone`, `google_sub` | |

## Currencies

| Table | Key columns | Constraints / notes |
|---|---|---|
| `currencies_currency` | `code` (PK, ISO 4217), `name`, `symbol`, `is_active` | Seeded by `seed_currencies` |
| `currencies_currencyrate` | `base`, `quote`, `rate`, `source` (PROVIDER, SAMPLE, MANUAL), `provider`, `as_of`, `created_by` | `currency_rate_positive`; `unique_manual_override_per_user` |

## Trips

| Table | Key columns | Constraints / notes |
|---|---|---|
| `trips_trip` | `name`, `destination`, `start_date`, `end_date`, `base_currency`, `destination_currency`, `budget`, `description`, `cover_image`, `created_by` | `trip_end_after_start`, `trip_budget_non_negative` |
| `trips_tripmembership` | `trip`, `user`, `role` (ADMIN, CO_ADMIN, MEMBER), `joined_at` | `unique_trip_member`; at least one admin enforced in services |
| `trips_tripinvitation` | `trip`, `kind` (CODE, EMAIL), `email`, `code` (8 chars, unique), `token` (UUID), `status`, `expires_at`, `accepted_by`, `use_count` | Codes expire after 30 min, email invites after 7 days |
| `trips_auditlog` | `trip`, `actor`, `action`, `target_type`, `target_id`, `summary`, `data` (JSON), `created_at` | Feeds the activity view |

## Places

| Table | Key columns | Constraints / notes |
|---|---|---|
| `locations_savedlocation` | `trip`, `name`, `address`, `latitude`, `longitude`, `category`, `description`, `notes`, `estimated_duration_minutes`, `preferred_visit_time`, `external_place_id`, `data_source` (USER or EXTERNAL), `visited`, `added_by` | `location_lat_range`, `location_lng_range`, `location_coords_together` |

## Expenses

| Table | Key columns | Constraints / notes |
|---|---|---|
| `expenses_expense` | `trip`, `description`, `category`, `status` (PLANNED, PENDING, PAID), `amount`, `currency`, `exchange_rate`, `rate_source`, `base_amount`, `expense_date`, `payment_deadline`, `payment_method`, `booking_url`, `booking_reference`, `payer`, `split_method`, `receipt`, `location`, `notes`, `paid_at`, `created_by`, `modified_by` | `expense_amount_positive`, `expense_rate_positive`, `paid_expense_has_payer`. OVERDUE is derived (PENDING and deadline passed) |
| `expenses_expensesplit` | `expense`, `user`, `share_amount` (expense currency), `base_share_amount` (trip currency), `percentage` | `unique_split_per_user`, `split_share_non_negative`. Shares sum exactly to the amount |
| `expenses_vendorpayment` | `expense`, `paid_by`, `amount`, `currency`, `method`, `paid_at`, `recorded_by`, `reversed` | Record of who paid the vendor; reversed when unpaid |
| `expenses_spendinggoal` | `trip`, `category`, `amount`, `created_by` | `unique_goal_per_category`, `goal_amount_positive` |

## Settlements

| Table | Key columns | Constraints / notes |
|---|---|---|
| `settlements_reimbursement` | `trip`, `payer`, `recipient`, `amount`, `method`, `reference`, `note`, `status` (AWAITING_CONFIRMATION, CONFIRMED, REJECTED, CANCELLED), `rejection_reason`, `created_by`, `responded_at` | `reimbursement_amount_positive`, `reimbursement_distinct_parties`. Not expenditure |
| `settlements_paymentconfirmation` | `reimbursement`, `actor`, `action` (SUBMITTED, RECORDED, CONFIRMED, REJECTED, CANCELLED), `note` | Immutable trail |

## Itinerary

| Table | Key columns | Constraints / notes |
|---|---|---|
| `itinerary_itineraryday` | `trip`, `date`, `title`, `notes`, `day_start` | `itinerary_day_unique` (trip, date) |
| `itinerary_itinerarystop` | `day`, `position`, `title`, `kind`, `location`, `start_time`, `duration_minutes`, `travel_minutes` (nullable = unknown), `travel_mode`, `is_locked`, `visited`, `notes` | `stop_duration_positive` |

## Food

| Table | Key columns | Constraints / notes |
|---|---|---|
| `restaurants_restaurant` | `location` 1:1, `cuisine`, `price_level` (1–4, member estimate), `price_note`, `hours_note`, `must_try`, `dietary`, `source_url`, `reservation_needed`, `status` (IDEA, SHORTLIST, BOOKED, SKIPPED), `verified_rating`, `verified_source` | Verified fields are only written by a verified provider |
| `restaurants_restaurantvote` | `restaurant`, `user`, `value` (+1 or −1) | `one_vote_per_member` |
| `restaurants_restaurantwish` | `restaurant`, `user` | `one_wish_per_member` |

## Chat, notifications, AI

| Table | Key columns | Constraints / notes |
|---|---|---|
| `chat_chatmessage` | `trip`, `author`, `kind` (MESSAGE, ANNOUNCEMENT), `body`, `created_at`, `edited_at`, `deleted_at` | Soft delete; index (trip, id) |
| `chat_chatreadstate` | `trip`, `user`, `last_read_id` | `chat_read_state_unique` |
| `notifications_notification` | `user`, `trip`, `actor`, `kind`, `title`, `body`, `link`, `is_read`, `dedupe_key` | `unique_notification_dedupe` (user, dedupe_key) makes reminders idempotent |
| `ai_aiconversation` | `trip`, `user`, `title` | Private to `user` |
| `ai_aimessage` | `conversation`, `role` (USER, ASSISTANT), `content`, `status` (NOT_SENT, PENDING, COMPLETE, FAILED), `capability`, `provider` | v1 stores only USER messages with NOT_SENT |

Also present: Django's auth/admin/session tables and SimpleJWT's token blacklist tables.
