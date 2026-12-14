// Shared TypeScript types for CleanCall MVP

import { EKITI_LGAS } from '@/lib/constants/lgas';
import { CUSTOMER_CATEGORIES } from '@/lib/constants/categories';
import { DISPOSAL_METHODS } from '@/lib/constants/disposal-methods';
import { COLLECTION_FREQUENCIES } from '@/lib/constants/frequencies';
import { WILLINGNESS_TO_PAY } from '@/lib/constants/willingness-to-pay';
import { PRICE_RANGES } from '@/lib/constants/price-ranges';
import { EXISTING_COLLECTION_OPTIONS } from '@/lib/constants/existing-collection';
import { SATISFACTION_OPTIONS } from '@/lib/constants/satisfaction';
import { CUSTOMER_STATUSES } from '@/lib/constants/customer-status';
import { PROVIDER_STATUSES } from '@/lib/constants/provider-status';
import { WANTS_MORE_CUSTOMERS } from '@/lib/constants/wants-more-customers';

// Phase 3 derived types from constants (re-exported for convenience)
import type { WasteType } from '@/lib/constants/waste-types';
import type { RequestStatus } from '@/lib/constants/request-status';
export type { WasteType, RequestStatus };

// Phase 4 derived types from constants (re-exported so they cannot drift)
import type { Role, NotificationType } from '@/lib/constants/auth';
export type { Role, NotificationType };

// Re-export derived types from constants for convenience
export type EkitiLGA = (typeof EKITI_LGAS)[number];
export type CustomerCategory = (typeof CUSTOMER_CATEGORIES)[number];
export type DisposalMethod = (typeof DISPOSAL_METHODS)[number];
export type CollectionFrequency = (typeof COLLECTION_FREQUENCIES)[number];

// Phase 2 derived types from new constants
export type WillingnessToPay = (typeof WILLINGNESS_TO_PAY)[number];
export type PriceRange = (typeof PRICE_RANGES)[number];
export type ExistingCollection = (typeof EXISTING_COLLECTION_OPTIONS)[number];
export type Satisfaction = (typeof SATISFACTION_OPTIONS)[number];
export type CustomerStatus = (typeof CUSTOMER_STATUSES)[number];
export type ProviderStatus = (typeof PROVIDER_STATUSES)[number];
export type WantsMoreCustomers = (typeof WANTS_MORE_CUSTOMERS)[number];

export interface CustomerRegistrationInput {
  full_name: string;
  phone: string;
  email?: string;
  address: string;
  lga: EkitiLGA;
  category: CustomerCategory;
  disposal_method: DisposalMethod;
  collection_frequency: CollectionFrequency;
  // Phase 2 optional market-research fields
  willingness_to_pay?: WillingnessToPay;
  preferred_price_range?: PriceRange;
  has_existing_collection?: ExistingCollection;
  satisfaction_with_existing?: Satisfaction;
}

export interface CollectorRegistrationInput {
  business_name: string;
  contact_person: string;
  phone: string;
  email: string;
  business_address: string;
  service_areas: EkitiLGA[];
  waste_types: string[];
  staff_count: number;
  vehicle_count: number;
  years_in_operation: number;
  cac_number?: string;
  // Phase 2 optional marketplace field
  wants_more_customers?: WantsMoreCustomers;
}

export interface Customer extends CustomerRegistrationInput {
  id: string;
  created_at: string;
  status: CustomerStatus;
  updated_at: string;
  /** Phase 4 additive Admin API fields; absent in older responses. */
  has_account?: boolean;
  account_state?: AccountState;
}

export interface Collector extends CollectorRegistrationInput {
  id: string;
  created_at: string;
  status: ProviderStatus;
  updated_at: string;
  /** Phase 4 additive Admin API fields; absent in older responses. */
  has_account?: boolean;
  account_state?: AccountState;
  account_phase?: 'PENDING_APPROVAL' | 'VERIFIED_ACTIVE' | null;
}

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface DashboardStats {
  // Phase 1 fields (retained for backward compatibility)
  customerCount: number;
  collectorCount: number;
  recentRegistrations: RecentRegistration[];
  lgaBreakdown: LGABreakdownItem[];
  // Phase 2 expanded stats
  totalUsers: number;
  activeProviders: number;
  pendingProviders: number;
  newRegistrationsThisWeek: number;
  customersInterestedInPaid: number;
  customersWithExistingCollection: number;
  customersWithoutExistingCollection: number;
}

export interface RecentRegistration {
  name: string;
  role: 'Customer' | 'Collector';
  lga: string;
  created_at: string;
}

export interface LGABreakdownItem {
  lga: EkitiLGA;
  customerCount: number;
  collectorCount: number;
}

export interface ActivityLogEntry {
  id: string;
  action_type: string;
  description: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface ActionResult {
  success: boolean;
  error?: string;
  fieldErrors?: Record<string, string>;
  // Phase 3: optionally carried on successful public submission (confirmation page)
  request_number?: string;
  tracking_token?: string;
}

// ---------------------------------------------------------------------------
// Phase 3 — Collection Request types
// ---------------------------------------------------------------------------

/** Full DB row. */
export interface CollectionRequest {
  id: string;
  request_number: string;
  tracking_token: string;
  full_name: string;
  phone: string;
  email: string | null;
  customer_id: string | null;
  pickup_address: string;
  lga: string;
  waste_type: WasteType;
  estimated_quantity: string;
  bin_bag_count: number | null;
  preferred_pickup_date: string;
  preferred_pickup_time: string;
  additional_notes: string | null;
  photo_url: string | null;
  willingness_to_pay: WillingnessToPay | null;
  price_range: PriceRange | null;
  collector_id: string | null;
  status: RequestStatus;
  internal_notes: string | null;
  created_at: string;
  updated_at: string;
  reviewed_at: string | null;
  assigned_at: string | null;
  accepted_at: string | null;
  en_route_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
}

/** Validated public submission input (no privileged columns). */
export interface CollectionRequestInput {
  full_name: string;
  phone: string;
  email?: string;
  pickup_address: string;
  lga: string;
  waste_type: WasteType;
  estimated_quantity: string;
  bin_bag_count?: number;
  preferred_pickup_date: string;
  preferred_pickup_time: string;
  additional_notes?: string;
  willingness_to_pay?: WillingnessToPay;
  price_range?: PriceRange;
}

/** A suggested collector for the assign control. */
export interface CandidateCollector {
  id: string;
  business_name: string;
  service_areas: string[];
  waste_types: string[];
  status: string; // Provider_Status; candidates are Active only
}

/** The public-safe projection returned to the tracking view (no internal_notes/token). */
export interface PublicRequestView {
  request_number: string;
  status: RequestStatus;
  lga: string;
  waste_type: WasteType;
  preferred_pickup_date: string;
  preferred_pickup_time: string;
  created_at: string;
  reviewed_at: string | null;
  assigned_at: string | null;
  accepted_at: string | null;
  en_route_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
}

// ---------------------------------------------------------------------------
// Phase 4 — Authentication and self-service types
// ---------------------------------------------------------------------------

/** Server-derived session identity. Never built from browser-supplied values. */
export interface SessionContext {
  userId: string; // auth.users.id
  role: Role | null; // null = no determinable role
  customerId: string | null; // set only when role === 'CUSTOMER'
  collectorId: string | null; // set only when role === 'WASTE_MANAGER'
  collectorStatus: ProviderStatus | null; // set only when role === 'WASTE_MANAGER'
}

/** Whether a legacy registration record has an activated account. */
export type AccountState = 'REGISTERED_WITHOUT_ACCOUNT' | 'ACCOUNT_ACTIVATED';

export interface AccountLink {
  id: string;
  auth_user_id: string;
  role: 'CUSTOMER' | 'WASTE_MANAGER';
  customer_id: string | null;
  collector_id: string | null;
  created_at: string;
}

export interface ClaimCode {
  id: string;
  record_kind: 'CUSTOMER' | 'COLLECTOR';
  customer_id: string | null;
  collector_id: string | null;
  expires_at: string;
  used_at: string | null;
  created_at: string;
}

export interface CollectionRequestResponse {
  id: string;
  request_id: string;
  collector_id: string;
  decision: 'DECLINED';
  created_at: string;
}

export interface Notification {
  id: string;
  recipient_user_id: string;
  type: NotificationType;
  title: string;
  message: string;
  request_id: string | null;
  read_at: string | null;
  created_at: string;
}

/**
 * Safe projection of an Eligible_Request shown to a Waste_Manager before
 * acceptance. Excludes internal_notes, tracking_token, and customer identifiers
 * (name, phone, email, customer_id, exact address).
 */
export interface EligibleRequestView {
  id: string;
  request_number: string;
  lga: string;
  waste_type: WasteType;
  estimated_quantity: string;
  bin_bag_count: number | null;
  preferred_pickup_date: string;
  preferred_pickup_time: string;
  additional_notes: string | null;
  status: RequestStatus;
  created_at: string;
}

/** A Customer_User's view of their own request. Excludes internal_notes and tracking_token. */
export interface CustomerRequestView {
  id: string;
  request_number: string;
  pickup_address: string;
  lga: string;
  waste_type: WasteType;
  estimated_quantity: string;
  bin_bag_count: number | null;
  preferred_pickup_date: string;
  preferred_pickup_time: string;
  additional_notes: string | null;
  status: RequestStatus;
  created_at: string;
  reviewed_at: string | null;
  assigned_at: string | null;
  accepted_at: string | null;
  en_route_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
}

/** A Waste_Manager's view of a job assigned to them. Excludes internal_notes and tracking_token. */
export interface WasteManagerJobView {
  id: string;
  request_number: string;
  /** null unless the status is ACCEPTED, EN_ROUTE or COMPLETED (Requirement 16.4). */
  full_name: string | null;
  /** null unless the status is ACCEPTED, EN_ROUTE or COMPLETED (Requirement 16.4). */
  phone: string | null;
  pickup_address: string;
  lga: string;
  waste_type: WasteType;
  estimated_quantity: string;
  bin_bag_count: number | null;
  preferred_pickup_date: string;
  preferred_pickup_time: string;
  additional_notes: string | null;
  status: RequestStatus;
  assigned_at: string | null;
  accepted_at: string | null;
  en_route_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
}
