

export enum DealStage {
  NEW = 'New',
  DISCOVERY = 'Discovery',
  QUALIFIED = 'Qualified',
  PROPOSAL = 'Proposal',
  NEGOTIATION = 'Negotiation',
  CLOSED_WON = 'Closed Won',
  CLOSED_LOST = 'Closed Lost',
}

export enum CustomerStatus {
  ACTIVE = 'Active',
  INACTIVE = 'Inactive',
  PROSPECTIVE = 'Prospective',
  VERIFIED_PROSPECT = 'Verified Prospect',
  BLACKLISTED = 'Blacklisted'
}

export enum SalesInquiryStatus {
  DRAFT = 'Pending',
  APPROVED = 'Submitted',
  CONVERTED_TO_ORDER = 'Converted',
  CANCELLED = 'Cancelled',
}

export enum SalesOrderStatus {
  PENDING = 'pending',
  CONFIRMED = 'confirmed',
  CONVERTED_TO_DOCUMENT = 'converted_to_document',
  CANCELLED = 'cancelled',
}

export enum OrderSlipStatus {
  DRAFT = 'draft',
  FINALIZED = 'finalized',
  CANCELLED = 'cancelled',
}

export enum InvoiceStatus {
  DRAFT = 'draft',
  SENT = 'sent',
  PAID = 'paid',
  OVERDUE = 'overdue',
  CANCELLED = 'cancelled',
}

export type NotificationType = 'info' | 'success' | 'warning' | 'error';
export type NotificationCategory = 'notification' | 'alert';

export interface StandardNotificationPayload {
  actor_id: string;
  actor_role: string;
  entity_type: string;
  entity_id: string;
  org_id?: string;
  tenant?: string;
  severity: NotificationType;
  category?: NotificationCategory;
  action: string;
  status?: string;
  action_url?: string;
  idempotency_key: string;
  correlation_id?: string;
  [key: string]: unknown;
}

export interface Notification {
  id: string;
  recipient_id: string;
  title: string;
  message: string;
  type: NotificationType;
  category?: NotificationCategory;
  action_url?: string;
  metadata?: Partial<StandardNotificationPayload>;
  is_read: boolean;
  created_at: string;
  read_at?: string;
  is_deleted?: boolean;
  deleted_at?: string;
}

export interface CreateNotificationInput {
  recipient_id: string;
  title: string;
  message: string;
  type: NotificationType;
  category?: NotificationCategory;
  action_url?: string;
  metadata?: StandardNotificationPayload;
}

export type ActionPermissionEntry = {
  can_view: boolean;
  can_approve: boolean;
  can_add: boolean;
  can_edit: boolean;
  can_delete: boolean;
  can_post: boolean;
  can_unpost: boolean;
  can_edit_invoice_number: boolean;
  can_edit_unit_price: boolean;
  can_view_all_records?: boolean;
};

export type PageActionPermissions = {
  /** Legacy account-wide values, retained as the migration fallback. */
  global?: Partial<ActionPermissionEntry>;
  /** Page labels map to independent action permissions. */
  pages?: Record<string, Partial<ActionPermissionEntry>>;
  /**
   * Account-wide Backdated posting permission (not per-page).
   * Defaults off; Master User is unrestricted.
   */
  can_backdate?: boolean;
  /** Legacy flat values from accounts saved before page-scoped permissions. */
  can_view?: boolean;
  can_approve?: boolean;
  can_add?: boolean;
  can_edit?: boolean;
  can_delete?: boolean;
  can_post?: boolean;
  can_unpost?: boolean;
  can_edit_invoice_number?: boolean;
  can_edit_unit_price?: boolean;
};

export interface UserProfile {
  id: string;
  email: string;
  main_id?: number;
  main_userid?: number;
  full_name?: string;
  avatar_url?: string;
  role?: string;
  /** Numeric account type from the API. 1 = owner/admin, 2 = sales, 4 = warehouse. */
  user_type?: string | number;
  access_rights?: string[]; // List of module IDs allowed
  access_override?: boolean;
  group_id?: string | null;
  team?: string;
  birthday?: string;
  mobile?: string;
  monthly_quota?: number;
  action_permissions?: PageActionPermissions; // Per-page action permissions, with legacy global fallback
}

export interface AccessGroup {
  id: string;
  main_id?: number;
  name: string;
  description?: string | null;
  access_rights: string[];
  action_permissions?: PageActionPermissions;
  created_at?: string;
  assigned_staff_count?: number;
  /** Built-in role group that the API recreates and will not permanently delete. */
  is_core?: boolean;
}

export interface ProfileRow extends UserProfile {
  created_at: string;
  updated_at: string;
}

export interface StaffAccountValidationError {
  fullName?: string;
  email?: string;
  password?: string;
  role?: string;
  accessRights?: string;
}

export interface SidebarPreferences {
  isExpanded: boolean;
  favorites: string[];
  recentlyUsed: string[];
}

export interface KeyboardShortcut {
  key: string;
  ctrl?: boolean;
  meta?: boolean;
  shift?: boolean;
  alt?: boolean;
  handler: () => void;
  description: string;
  allowInInput?: boolean;
}

export interface SidebarMenuItem {
  id: string;
  icon: any;
  label: string;
  group: string;
  badge?: number;
  shortcut?: string;
}

// Hierarchical sidebar navigation types
export type MenuLevel = 1 | 2 | 3;

export interface MenuItemLeaf {
  id: string;
  label: string;
  icon?: any;
  level: 3;
  parentId: string;
  /**
   * Route identifier used by the router (activeTab) and access control.
   * Follows the convention: {category}-{subcategory}-{page-name}
   * e.g. "warehouse-inventory-product-database".
   */
  route: string;
  isExpandable?: false;
}

export interface MenuSubCategory {
  id: string;
  label: string;
  icon?: any;
  level: 2;
  parentId: string;
  /**
   * Optional route when the submenu itself should be clickable.
   * Most submenus will only act as containers for leaf pages.
   */
  route?: string;
  isExpandable?: boolean;
  children: MenuItemLeaf[];
}

export interface MenuCategory {
  id: string;
  label: string;
  icon: any;
  level: 1;
  parentId?: null;
  /**
   * When present (e.g. for HOME), clicking the category navigates directly
   * to this route instead of expanding children.
   */
  route?: string;
  isExpandable?: boolean;
  children?: Array<MenuSubCategory | MenuItemLeaf>;
}

export type HierarchicalMenuItem = MenuCategory | MenuSubCategory | MenuItemLeaf;

export interface CreateStaffAccountInput {
  email: string;
  password: string;
  fullName: string;
  role?: string;
  groupId?: string;
  birthday?: string;
  mobile?: string;
  accessRights?: string[];
}

export interface CreateStaffAccountResult {
  success: boolean;
  error?: string;
  userId?: string;
  profile?: UserProfile;
  validationErrors?: StaffAccountValidationError;
}

export interface Task {
  id: string;
  title: string;
  description: string;
  assignedTo: string; // User full_name
  assigneeAvatar?: string;
  createdBy: string;
  dueDate: string;
  priority: 'High' | 'Medium' | 'Low';
  status: 'Todo' | 'In Progress' | 'Done';
  is_deleted?: boolean;
  deleted_at?: string;
  updated_at?: string;
}

export interface Interaction {
  id: string;
  date: string;
  type: 'Email' | 'Call' | 'Meeting' | 'SMS';
  notes: string;
  sentiment?: 'Positive' | 'Neutral' | 'Negative';
}

export interface Comment {
  id: string;
  author: string;
  role: string; // e.g., 'Owner', 'Sales Agent'
  text: string;
  timestamp: string;
  avatar?: string;
}

export interface SalesRecord {
  id: string;
  date: string;
  product: string;
  amount: number;
  status: 'Paid' | 'Pending';
}

export interface ContactPerson {
  id: string;
  enabled: boolean;
  name: string;
  position: string;
  birthday: string;
  telephone: string;
  mobile: string;
  email: string;
}

export type CustomerVatType = 'Exclusive' | 'Inclusive' | 'Zero-Rated';

export interface Contact {
  id: string;
  isStarred?: boolean;
  recordImage?: string;
  recordImagePosition?: string;
  // Core Identifiers
  company: string; // "customer_name"
  pastName?: string;
  searchContactNames?: string;
  searchPhoneNumbers?: string;
  customerSince: string; // "since"
  team: string;
  teamId?: string;
  salesman: string; // "salesman" (Assigned Agent)
  assignedAgentId?: string; // Staff account ID used for access filtering
  prospectCreatorId?: string;
  profileType?: string;
  verifiedInSystem?: boolean;
  referBy: string;

  // Location
  address: string; // Street/Building
  province: string;
  city: string;
  area: string;
  deliveryAddress: string;
  deliveryAddresses?: string[];

  // Financial / Legal
  tin: string;
  priceGroup: string; // "price_group"
  priceCode?: string; // Customer database price code
  discountCode?: 'regular' | 'vip silver' | 'vip gold' | 'vip platinum';
  businessLine: string; // "business_line"
  terms: string;
  transactionType: string;
  vatType: CustomerVatType;
  vatPercentage: string;

  // Dealership Specifics
  dealershipTerms: string;
  dealershipSince: string;
  dealershipQuota: number;
  creditLimit: number;
  preferredBrand?: string;
  ishinomotoDealerSince?: string;
  ishinomotoSignageSince?: string;
  signageSince?: string;
  codeText?: string;
  codeDate?: string;

  // Status & Logic
  status: CustomerStatus; // "status_filter"
  verification?: string;
  customerStatus?: number;
  /** False for prospects without sales history; true for customers (case 182). */
  isCustomer?: boolean;
  isHidden: boolean; // "hide_unhide"
  debtType: 'Good' | 'Bad';
  comment: string; // General comment
  duplicateOverrideReason?: string;

  // Nested Data
  contactPersons: ContactPerson[];

  // Legacy / UI Helper Fields (kept for compatibility with existing components)
  name: string; // Primary Contact Name (from contactPersons[0] usually)
  title: string;
  email: string;
  phone: string;
  mobile?: string;
  avatar: string;
  dealValue: number;
  stage: DealStage;
  lastContactDate: string;
  interactions: Interaction[];
  comments: Comment[];
  salesHistory: SalesRecord[];
  topProducts: string[];
  assignedAgent?: string; // Sync with 'salesman'

  // AI Enriched Fields
  aiScore?: number;
  aiReasoning?: string;
  winProbability?: number;
  nextBestAction?: string;

  // Legacy address fields mapping
  officeAddress?: string;
  shippingAddress?: string;
  totalSales?: number;
  balance?: number;
  salesByYear?: Record<string, number>;

  // Soft delete fields
  is_deleted?: boolean;
  deleted_at?: string;
  updated_at?: string;
}

export interface LeadScoreResult {
  score: number;
  winProbability: number;
  reasoning: string;
  nextBestAction: string;
  riskFactors: string[];
}

export interface DashboardStats {
  totalRevenue: number;
  activeDeals: number;
  avgWinRate: number;
  pipelineValue: number;
}

// New types for Pipeline View
export interface PipelineDeal {
  id: string;
  title: string;
  company: string;
  pastName?: string;
  contactName: string;
  avatar: string; // Contact avatar
  value: number;
  currency: string;
  stageId: string;
  ownerName?: string;
  ownerId?: string;
  team?: string;
  customerType?: 'VIP1' | 'VIP2' | 'Regular';
  createdAt?: string;
  updatedAt?: string;
  daysInStage?: number;
  isOverdue?: boolean;
  isWarning?: boolean; // For pink background
  nextStep?: string;
  entryEvidence?: string;
  exitEvidence?: string;
  riskFlag?: string;
  is_deleted?: boolean;
  deleted_at?: string;
}

export interface PipelineColumn {
  id: string;
  title: string;
  color: string; // Tailwind text color class e.g. 'text-yellow-500'
  accentColor: string; // Hex for border/bg
  probability?: number; // Weighted forecast probability
  entryCriteria?: string;
  exitCriteria?: string;
  keyActivities?: string[];
  rootingDays?: number; // Max days before flagged as stalled
}

// Product Database Type
export interface Product {
  id: string;
  recordImage?: string;
  recordImagePosition?: string;
  part_no: string;
  oem_no: string;
  brand: string;
  barcode: string;
  no_of_pieces_per_box: number;
  item_code: string;
  description: string;
  packing?: string;
  specifications?: string;
  size: string;
  reorder_quantity: number;
  status: 'Active' | 'Inactive' | 'Discontinued';
  category: string;
  descriptive_inquiry: string;
  no_of_holes: string;
  replenish_quantity: number;
  original_pn_no: string;
  application: string;
  location?: string;
  no_of_cylinder: string;

  // Price Groups
  price_aa: number;
  price_bb: number;
  price_cc: number;
  price_dd: number;
  price_vip1: number;
  price_vip2: number;
  price_vip3: number;
  price_vip1_old?: number | null;
  price_vip2_old?: number | null;
  price_vip3_old?: number | null;
  price_baa?: number;
  price_bbb?: number;
  price_bcc?: number;
  price_bdd?: number;
  cost?: number;

  // Warehouse Stocks
  total_stock?: number;
  stock_wh1: number;
  stock_wh2: number;
  stock_wh3: number;
  stock_wh4: number;
  stock_wh5: number;
  stock_wh6: number;
  sales_by_year?: Record<string, number>;
  supplier_costs?: Array<{
    supplier_id: string;
    supplier_code?: string;
    supplier_name: string;
    cost: number;
    rank?: number;
    status?: string;
    is_blacklisted?: boolean;
    cost_updated_at?: string;
  }>;
  last_receive_quantity?: number;
  last_receive_date?: string;
  last_receive_reference?: string;
  last_receive_reference_id?: string;
  last_receive_created_at?: string;
  last_receive_created_at_source?: string;
  last_receive_is_backdated?: number | null;
  last_receive_status?: string;
  incident_report_count?: number;
  /** IRs with subject "Factory defect" (disapproved reports excluded). */
  factory_defect_count?: number;
  return_report_count?: number;
  last_price_update?: string;
  transaction_count?: number;

  // Soft delete fields
  is_deleted?: boolean;
  deleted_at?: string;
  updated_at?: string;
}

export interface InventoryLog {
  id: string;
  item_id: string;
  date: string;
  transaction_type: 'Purchase Order' | 'Invoice' | 'Order Slip' | 'Transfer Receipt' | 'Credit Memo' | 'Stock Adjustment' | string;
  reference_no: string;
  partner: string;
  warehouse_id: string;
  qty_in: number;
  qty_out: number;
  status_indicator: '+' | '-';
  unit_price: number;
  processed_by: string;
  notes?: string;
  created_at: string;
  updated_at?: string;
  is_deleted?: boolean;
  deleted_at?: string;
  balance?: number;
  document_number?: string;
  document_date?: string;
  reference_created_at?: string;
  reference_created_at_source?: string;
  reference_is_backdated?: number | null;
  document_status?: string;
}

export interface InventoryLogWithProduct extends InventoryLog {
  product?: Product;
}

export interface InventoryLogFilters {
  item_id?: string;
  warehouse_id?: string;
  date_from?: string;
  date_to?: string;
  transaction_type?: string;
}

export type ReorderStatus = 'critical' | 'low' | 'healthy';

export type MovementClassification = 'fast' | 'slow' | 'normal';

export interface ReorderReportEntry {
  id: string;
  product_id?: string;
  part_no: string;
  description?: string;
  brand?: string;
  reorder_point: number;
  total_stock: number;
  replenish_quantity: number;
  status: ReorderStatus;
  stock_snapshot: Record<string, number>;
  notes?: string;
  created_at: string;
  updated_at: string;
  // New fields for badges
  movement_classification?: MovementClassification;
  complaint_count?: number;
}

// --- Daily Call Monitoring Types ---
export type CallOutcome = 'follow_up' | 'positive' | 'negative' | 'note' | 'other';

export interface CallLogEntry {
  id: string;
  contact_id: string;
  agent_name: string;
  channel: 'call' | 'text';
  direction: 'inbound' | 'outbound';
  duration_seconds: number;
  notes?: string;
  outcome: CallOutcome;
  occurred_at: string;
  next_action?: string | null;
  next_action_due?: string | null;
  concern?: string;
  action?: string;
}

export type CustomerLogEntryType = 'Note' | 'Status';
export type CustomerLogTopic = 'Sales' | 'Payment' | 'Comment' | 'Status';
export type CustomerLogStatus = 'Note' | 'Call Back' | "Can't be Reach" | 'No Answer';

export interface CustomerLogEntry {
  id: string;
  contact_id: string;
  entry_type: CustomerLogEntryType;
  topic: CustomerLogTopic;
  status: string;
  note?: string;
  promise_to_pay?: string;
  comments?: string;
  attachment?: string | null;
  occurred_at: string;
  created_by: string;
  created_by_name: string;
}

export interface Inquiry {
  id: string;
  contact_id: string;
  title: string;
  channel: 'call' | 'text' | 'email' | 'chat';
  sentiment?: 'positive' | 'neutral' | 'negative';
  occurred_at: string;
  notes?: string;
}

export interface Purchase {
  id: string;
  contact_id: string;
  amount: number;
  status: 'paid' | 'pending' | 'cancelled';
  purchased_at: string;
  notes?: string;
}

export interface TeamMessage {
  id: string;
  sender_id: string;
  sender_name: string;
  sender_avatar?: string;
  message: string;
  created_at: string;
  is_from_owner: boolean;
}

export interface CallReportMessage {
  id: string;
  thread_id: string;
  sender_user_id: string;
  sender_name: string;
  sender_role: 'agent' | 'master';
  body: string;
  created_at: string;
  is_from_current_user: boolean;
  is_from_master: boolean;
  attachment_url?: string | null;
  attachment_mime?: string | null;
}

export type SalesReportMessageKind =
  | 'agent_report'
  | 'reply'
  | 'management_instruction'
  | 'staff_comment';

export interface SalesReportConversationMessage {
  id: string;
  thread_id?: string;
  contact_id: string;
  kind: SalesReportMessageKind;
  sender_user_id: string;
  sender_name: string;
  sender_role: 'agent' | 'master';
  body: string;
  attachment_url?: string | null;
  attachment_mime?: string | null;
  created_at: string;
  is_from_current_user: boolean;
  is_from_master: boolean;
  outcome?: CallOutcome;
  call_started_at?: string;
  call_ended_at?: string;
  duration_seconds?: number;
  replyable?: boolean;
  /** Present only in Master User conversations; history bodies are loaded separately on demand. */
  is_edited?: boolean;
}

export interface SalesReportMessageEditHistoryEntry {
  body: string;
  actor_user_id: string;
  actor_name: string;
  edited_at: string;
}

export interface SalesReportConversation {
  contact_id: string;
  messages: SalesReportConversationMessage[];
  unread_count: number;
}

export interface CallReportThread {
  id: string;
  contact_id: string;
  call_log_entry_id: string;
  call_log_refno: string;
  agent_user_id: string;
  agent_name: string;
  outcome: CallOutcome;
  report_body: string;
  call_started_at?: string;
  call_ended_at?: string;
  duration_seconds: number;
  created_at: string;
  last_activity_at: string;
  unread_count: number;
  messages: CallReportMessage[];
  replyable?: boolean;
}

export type DailyCallCustomerFilterStatus = 'all' | 'active' | 'inactive' | 'prospective';

export interface DailyActivityRecord {
  id: string;
  contact_id: string;
  activity_date: string;
  activity_type: 'call' | 'text' | 'order' | 'none';
  activity_count: number;
  notes?: string;
  agent_name?: string;
}

export interface LBCRTORecord {
  id: string;
  contact_id: string;
  date: string;
  tracking_number: string;
  reason: string;
  status: 'pending' | 'in_transit' | 'resolved' | 'cancelled';
  notes?: string;
}

export interface DailyCallCustomerRow {
  id: string;
  doNotContact?: boolean;
  doNotContactReason?: string;
  isStarred?: boolean;
  source: string;
  assignedTo: string;
  assignedAgentId?: string;
  assignedTeamId?: string;
  assignedTeam?: string;
  assignedDate?: string;
  clientSince: string;
  province?: string;
  city: string;
  shopName: string;
  pastName?: string;
  contactNumber: string;
  contactPersonName?: string;
  contactPersonNames?: string;
  contactNumbers?: string;
  codeDate: string;
  dealerPriceGroup?: string;
  dealerPriceDate?: string;
  ishinomotoDealerSince: string;
  ishinomotoSignageSince: string;
  preferredBrand?: string;
  quota: number;
  terms?: string;
  modeOfPayment: string;
  courier: string;
  status: CustomerStatus;
  debtType?: string;
  customerStatus?: number;
  verification?: string;
  statusDate?: string;
  lastPurchaseDate?: string;
  outstandingBalance: number;
  averageMonthlyOrder: number;
  monthlyOrder: number;
  lastMonthOrder: number;
  weeklyRangeTotals: number[];
  dailyActivity: DailyActivityRecord[];
}

export interface DailyCallMasterCustomerRow {
  id: string;
  /** Active Priority List to Recovery List override, recorded in Agent Sales Report history. */
  isOverridden?: boolean;
  overrideReason?: string;
  doNotContact?: boolean;
  doNotContactReason?: string;
  shopName: string;
  isStarred?: boolean;
  pastName?: string;
  province: string;
  city: string;
  contactNumber: string;
  contactPersonName?: string;
  assignedTo: string;
  assignedAgentId?: string;
  assignedTeamId?: string;
  assignedTeam?: string;
  assignedAgentTeam?: string;
  assignedDate?: string;
  profileType?: string;
  verification?: string;
  customerStatus?: number;
  debtType?: 'Good' | 'Bad' | string;
  /** Posted sales exist but the active customer-master record is missing. */
  dataIntegrityException?: boolean;
  dataIntegrityMessage?: string;
  verifiedBy?: string;
  /** Prospect source, stored as "<staff name> - <source>" (tblpatient.lrefer_by). */
  prospectSource?: string;
  /** Staff who created the prospect (tblpatient.lencoded_by → account name). */
  prospectCreatedBy?: string;
  prospectCreatorId?: string;
  /** True only when a Verify Prospect audit entry was written by this system. */
  verifiedInSystem?: boolean;
  createdAt?: string;
    /** Duplicate prospect request - ID of the existing customer it matches */
    duplicateExistingProspectId?: number;
    /** Duplicate prospect request - Company name of the existing customer */
    duplicateExistingCompany?: string;
    /** Duplicate prospect request - Contact person of the existing customer */
    duplicateExistingContactPerson?: string;
    /** Duplicate prospect request - Phone of the existing customer */
    duplicateExistingPhone?: string;
    /** Duplicate prospect request - Fields that triggered the duplicate detection */
    duplicateMatchingFields?: string;
    /** Duplicate prospect request - Status (pending/approved/rejected/snoozed) */
    duplicateStatus?: string;
  latestSalesReportMessage?: string;
  latestSalesReportAuthor?: string;
  latestSalesReportSource?: string;
  latestSalesReportAt?: string;
  priceGroup?: string;
  /** Customer payment terms (tblpatient.lterms). */
  terms?: string;
  firstPurchaseDate?: string;
  firstPurchaseDateRaw?: string;
  lastPurchaseDate: string;
  lastPurchaseDateRaw: string;
  purchaseCount: number;
  priorityTransactionCount?: number;
  ledgerTransactionCount?: number;
  historicalTransactionCount?: number;
  listCategory?: 'priority' | 'recovery' | 'no_purchase';
  totalSales: number;
  currentMonthSales: number;
  /** Current-month posted sales before VIP discounts (VIP Silver/Gold progress basis). */
  currentMonthVipSpend?: number;
  lastMonthSales?: number;
  averageMonthlySales: number;
  averageMonthlySalesMonthCount: number;
  averageMonthlySalesYear?: number;
  recentThreeMonthSales: number;
  previousThreeMonthSales: number;
  salesTrendPercent: number;
  daysSinceLastPurchase: number;
  monthsSinceLastPurchase: number;
  purchaseAgeGroup: 'recent' | 'two_weeks_to_one_month' | 'over_one_month' | 'no_purchase';
}

/** Minimal identity data for the company-wide Daily Call do-not-contact list. */
export interface DailyCallDoNotContactCustomer {
  id: string;
  shopName: string;
  assignedTo: string;
  assignedTeam: string;
}

export interface DailyCallMasterListMeta {
  fromDate: string;
  toDate: string;
  count: number;
}

export type DailyCallSalesColor = 'green' | 'yellow' | 'purple' | 'white' | 'red';

export interface DailyCallSalesColorTotals {
  customer_count: number;
  sales: number;
}

export interface DailyCallSalesColorAgent {
  id: string;
  name: string;
  customer_count: number;
  sales: number;
  unclassified_sales: number;
  colors: Record<DailyCallSalesColor, DailyCallSalesColorTotals>;
}

export interface DailyCallSalesColorBreakdown {
  month: string;
  company_total: number;
  blocked_customers: {
    total: number;
    existing_client: number;
    verified_prospective: number;
    unverified_prospective: number;
  };
  agents: DailyCallSalesColorAgent[];
  unassigned: DailyCallSalesColorAgent;
}

export interface CustomerDetailExpansionState {
  isOpen: boolean;
  contactId: string | null;
  activeTab: 'sales' | 'incident' | 'returns' | 'lbc-rto' | 'purchase' | 'comments';
}

// --- Customer Database Enhancement Types ---

export interface PersonalComment {
  id: string;
  contact_id: string;
  author_id: string;
  author_name: string;
  author_avatar?: string;
  text: string;
  timestamp: string;
}

export interface SalesReport {
  id: string;
  contact_id: string;
  date: string;
  time: string;
  products: Array<{
    name: string;
    quantity: number;
    price: number;
  }>;
  totalAmount: number;
  currency: string;
  salesAgent: string;
  approvalStatus: 'pending' | 'approved' | 'rejected';
  approvedBy?: string;
  approvalDate?: string;
  notes?: string;
  created_at: string;
}

export interface DiscountRequest {
  id: string;
  contact_id: string;
  inquiry_id?: string;
  requestDate: string;
  discountPercentage: number;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  approvedBy?: string;
  approvalDate?: string;
  notes?: string;
}

export interface UpdatedContactDetails {
  id: string;
  contact_id: string;
  changedFields: Record<string, {
    oldValue: any;
    newValue: any;
  }>;
  submittedBy: string;
  submittedDate: string;
  approvalStatus: 'pending' | 'approved' | 'rejected';
  approvedBy?: string;
  approvalDate?: string;
  notes?: string;
}

export interface SalesProgress {
  id: string;
  contact_id: string;
  inquiryDate: string;
  inquiry: string;
  stage: DealStage;
  stageChangedDate: string;
  expectedClosureDate?: string;
  outcome?: 'closed_won' | 'closed_lost';
  outcomDate?: string;
  lostReason?: string;
  notes?: string;
}

export interface RelatedTransaction {
  transaction_type: 'invoice' | 'order_slip' | 'sales_order' | 'sales_inquiry' | 'purchase_history';
  transaction_id: string;
  transaction_number: string;
  transaction_date: string;
}

/** What the incident is about, picked when filing the report. */
export type IncidentReportSubject = 'factory_defect' | 'not_same_as_sample' | 'wrong_item' | 'others';

/** One dated "Explain the Incident" entry added after the report was filed. */
export interface IncidentReportExplanation {
  id: number;
  explanation: string;
  attachments: string[];
  created_by_name: string;
  created_at: string;
  /** Staff author (tblaccount id); null on entries without one. */
  created_by_user_id?: number | null;
  /** Still inside the 24-hour staff edit window. The Master User can edit any time. */
  within_edit_window?: boolean;
}

export interface IncidentReport {
  id: string;
  ir_number?: string;
  record_source?: 'incident_report' | 'customer_log';
  contact_id: string;
  report_date: string;
  report_time: string;
  incident_date: string;
  incident_time: string;
  issue_type: 'product_quality' | 'service_quality' | 'delivery' | 'lbc_rto' | 'other';
  /** Empty on reports filed before subjects existed. */
  subject?: IncidentReportSubject | null;
  description: string;
  reported_by: string;
  done_by: string;
  attachments?: string[];
  related_transactions?: RelatedTransaction[];
  /** Later "Explain the Incident" entries, oldest first. */
  explanations?: IncidentReportExplanation[];
  approval_status: 'pending' | 'approved' | 'rejected';
  approved_by?: string;
  approval_date?: string;
  decision_note?: string;
  notes?: string;
  /** True while the report is pending and filed less than 24 hours ago (staff correction window). */
  message_editable?: boolean;
  product_id?: string;
  item_code?: string;
  part_no?: string;
  item_description?: string;
  affected_quantity?: number;
  supplier_id?: string;
  supplier_name?: string;
  customer_incident_count?: number;
  item_incident_count?: number;
  /** Case 189: every part recorded on the incident report (one order ref #, many parts). */
  items?: IncidentReportItem[];
  return_action?: {
    id: string;
    disposition: 'return_to_stock' | 'return_to_factory';
    status: 'authorized' | 'completed' | 'cancelled';
    authorized_by_name: string;
    authorized_at: string;
  } | null;
}

export interface IncidentReportItem {
  id: string;
  product_id?: string;
  item_code: string;
  part_no: string;
  description: string;
  quantity: number;
  supplier_name?: string;
  linv_refno?: string;
  brand?: string;
  unit_price?: number;
  unit?: string;
  order_refno?: string;
}

/** Case 189: one of the customer's DR / Invoice orders an incident report is filed against. */
export interface IncidentOrder {
  type: 'invoice' | 'order_slip';
  refno: string;
  doc_no: string;
  date: string;
}

export interface IncidentOrderLine {
  source_item_id: string;
  linv_refno: string;
  item_code: string;
  part_no: string;
  brand: string;
  description: string;
  unit_price: number;
  unit: string;
  qty: number;
}

export interface IncidentOrderSelection {
  order: { type: IncidentOrder['type']; refno: string };
  items: Array<{ linv_refno: string; item_code: string; quantity: number }>;
}

export interface CreateIncidentReportInput {
  id?: string;
  contact_id: string;
  report_date: string;
  report_time: string;
  incident_date: string;
  incident_time: string;
  issue_type: 'product_quality' | 'service_quality' | 'delivery' | 'lbc_rto' | 'other';
  subject: IncidentReportSubject;
  description: string;
  reported_by: string;
  done_by: string;
  attachments?: string[];
  related_transactions?: RelatedTransaction[];
  notes?: string;
  order?: IncidentOrderSelection['order'];
  items?: IncidentOrderSelection['items'];
}

export interface ContactTransaction {
  id: string;
  type: 'invoice' | 'order_slip' | 'sales_order' | 'sales_inquiry' | 'purchase_history';
  number: string;
  date: string;
  amount: number;
  label: string;
}

export interface IncidentReportWithCustomer extends IncidentReport {
  customer_company: string;
  customer_city: string;
  customer_salesman: string;
  contacts?: {
    company: string;
    city: string;
    salesman: string;
  };
}

export interface SalesReturn {
  id: string;
  contact_id: string;
  incident_report_id: string;
  returnDate: string;
  products: Array<{
    name: string;
    quantity: number;
    originalPrice: number;
    refundAmount: number;
  }>;
  totalRefund: number;
  currency: string;
  reason: string;
  status: 'processed' | 'pending';
  processedBy?: string;
  processedDate?: string;
  notes?: string;
}

export interface PurchaseHistory {
  id: string;
  contact_id: string;
  purchaseDate: string;
  products: Array<{
    name: string;
    quantity: number;
    price: number;
  }>;
  totalAmount: number;
  currency: string;
  paymentStatus: 'paid' | 'pending' | 'overdue';
  invoiceNumber?: string;
  notes?: string;
}

export interface InquiryHistory {
  id: string;
  contact_id: string;
  inquiryDate: string;
  product: string;
  quantity: number;
  status: 'converted' | 'pending' | 'cancelled';
  convertedToPurchase?: boolean;
  notes?: string;
}

export interface PaymentTerms {
  id: string;
  contact_id: string;
  termsType: 'cash' | 'credit' | 'installment';
  creditDays?: number;
  installmentMonths?: number;
  startDate: string;
  endDate?: string;
  status: 'active' | 'expired' | 'upgraded' | 'downgraded';
  previousTerms?: string;
  changedDate: string;
  changedBy?: string;
  reason?: string;
}

export interface CustomerMetrics {
  contact_id: string;
  averageMonthlyPurchase: number;
  purchaseFrequency: number; // Days between purchases
  outstandingBalance: number;
  totalPurchases: number;
  lastPurchaseDate?: string;
  averageOrderValue: number;
  currency: string;
}

// Management Page Types
export interface SalesPerformanceData {
  salesPersonName: string;
  currentMonthSales: number;
  previousMonthSales: number;
  salesChange: number;
  percentageChange: number;
  customerCount: number;
}

export interface CityPerformanceData {
  city: string;
  currentMonthSales: number;
  previousMonthSales: number;
  salesChange: number;
  percentageChange: number;
  customerCount: number;
}

export interface CustomerStatusPerformance {
  status: CustomerStatus;
  currentMonthSales: number;
  previousMonthSales: number;
  salesChange: number;
  percentageChange: number;
  customerCount: number;
}

export interface PaymentTypePerformance {
  paymentType: 'cash' | 'credit' | 'term';
  currentMonthSales: number;
  previousMonthSales: number;
  salesChange: number;
  percentageChange: number;
  customerCount: number;
}

export interface CustomerStatusNotification {
  id: string;
  contactId: string;
  company: string;
  city: string;
  salesman: string;
  status: CustomerStatus;
  notificationType: 'sales_increase' | 'sales_decrease' | 'inactive' | 'inactive_critical' | 'inquiry_only';
  lastPurchaseDate?: string;
  daysSinceLastPurchase?: number;
  currentMonthSales?: number;
  previousMonthSales?: number;
  salesChange?: number;
  inquiryToSalesRatio?: number;
  outstandingBalance?: number;
  severity: 'high' | 'medium' | 'low';
  createdAt: string;
}

export interface InquiryOnlyAlert {
  id: string;
  contactId: string;
  company: string;
  city: string;
  salesman: string;
  totalInquiries: number;
  totalPurchases: number;
  inquiryToPurchaseRatio: number;
  lastInquiryDate?: string;
  lastPurchaseDate?: string;
}

export interface MonthlyTeamPerformance {
  month: string;
  totalSales: number;
  activeSalesCount: number;
  totalCustomers: number;
  averageOrderValue: number;
}

// --- Sales Performance Leaderboard Types ---

export interface AgentSalesData {
  agent_id: string;
  agent_name: string;
  avatar_url?: string;
  total_sales: number;
  rank: number;
}

export interface TopCustomer {
  id: string;
  company: string;
  total_sales: number;
  last_purchase_date?: string;
}

export interface AgentPerformanceSummary {
  agent_id: string;
  agent_name: string;
  avatar_url?: string;
  monthly_quota: number;
  current_achievement: number;
  remaining_quota: number;
  achievement_percentage: number;
  prospective_count: number;
  active_count: number;
  inactive_count: number;
  // new fields for sales breakdown
  active_sales: number;
  prospective_sales: number;
  inactive_sales: number;
  top_customers: TopCustomer[];
}

// --- Sales Inquiry Types ---

export interface SalesInquiryItem {
  id: string;
  inquiry_id: string;
  item_id?: string;
  qty: number;
  part_no: string;
  item_code: string;
  location: string;
  description: string;
  brand?: string;
  unit_price: number;
  amount: number;
  remark?: string;
  approval_status: 'pending' | 'approved' | 'rejected';
}

export interface SalesInquiry {
  id: string;
  inquiry_no: string;
  contact_id: string;
  sales_date: string;
  sales_time: string;
  sales_person: string;
  delivery_address: string;
  reference_no: string;
  customer_reference: string;
  send_by: string;
  price_group: string;
  credit_limit: number;
  terms: string;
  promise_to_pay: string;
  po_number: string;
  remarks?: string;
  /** Discount history written by the system. Screen only: never print, export or send it. */
  discount_remarks?: string;
  inquiry_type: string;
  urgency: string;
  urgency_date?: string;
  grand_total: number;
  vip_applied?: boolean;
  vip_tier?: 'regular' | 'silver' | 'gold';
  /** Case 195: VIP discount switched off on the Sales Inquiry. */
  vip_disabled?: boolean;
  /** Case 195: referral discount on this document (after VIP). */
  referral_id?: number | null;
  referral_name?: string;
  referral_percentage?: number;
  referral_discount_amount?: number;
  vip_percentage?: number;
  vip_discount_amount?: number;
  total_to_pay?: number;
  created_by: string;
  created_by_name?: string;
  confirmed_at?: string;
  created_at: string;
  updated_at?: string;
  status: SalesInquiryStatus;
  is_deleted: boolean;
  deleted_at?: string;
  items?: SalesInquiryItem[];
  so_no?: string;
  so_refno?: string;
  invoice_no?: string;
  dr_no?: string;
  is_editable?: boolean;
  replacement_of_refno?: string;
  replaced_by_refno?: string;
  replacement_of_inquiry_no?: string;
  replaced_by_inquiry_no?: string;
  /** Case 183: why the inquiry did not push through (see utils/salesInquiryNoSaleReason). */
  no_sale_reason?: string;
  no_sale_reason_note?: string;
}

export interface InquiryReportFilters {
  dateFrom: string;
  dateTo: string;
  customerId?: string;
  reportType: 'today' | 'week' | 'month' | 'year' | 'custom';
}

export interface InquiryReportData extends SalesInquiry {
  customer_company: string;
  formatted_date: string;
  formatted_time: string;
}

export interface SalesInquiryDTO {
  contact_id: string;
  sales_date: string;
  sales_time: string;
  sales_person: string;
  sales_person_id?: string;
  delivery_address: string;
  reference_no: string;
  customer_reference: string;
  send_by: string;
  price_group: string;
  credit_limit: number;
  terms: string;
  promise_to_pay: string;
  po_number: string;
  remarks?: string;
  inquiry_type: string;
  urgency: string;
  urgency_date?: string;
  status?: SalesInquiryStatus;
  vip_applied?: boolean;
  vip_tier?: 'regular' | 'silver' | 'gold';
  /** Case 195: VIP discount switched off on the Sales Inquiry. */
  vip_disabled?: boolean;
  /** Case 195: referral discount on this document (after VIP). */
  referral_id?: number | null;
  referral_name?: string;
  referral_percentage?: number;
  referral_discount_amount?: number;
  vip_percentage?: number;
  vip_discount_amount?: number;
  total_to_pay?: number;
  replacement_of_refno?: string;
  items: Omit<SalesInquiryItem, 'id' | 'inquiry_id'>[];
}

export interface SalesOrderItem {
  id: string;
  order_id: string;
  item_id?: string;
  qty: number;
  part_no: string;
  item_code: string;
  location: string;
  description: string;
  brand?: string;
  unit_price: number;
  amount: number;
  remark?: string;
  approval_status?: 'pending' | 'approved' | 'rejected';
}

export interface SalesOrder {
  id: string;
  order_no: string;
  inquiry_id?: string;
  contact_id: string;
  sales_date: string;
  sales_person: string;
  delivery_address: string;
  reference_no: string;
  customer_reference: string;
  send_by: string;
  price_group: string;
  credit_limit: number;
  terms: string;
  promise_to_pay: string;
  po_number: string;
  remarks?: string;
  /** Discount history written by the system. Screen only: never print, export or send it. */
  discount_remarks?: string;
  inquiry_type: string;
  urgency: string;
  urgency_date?: string;
  grand_total: number;
  vip_applied?: boolean;
  vip_tier?: 'regular' | 'silver' | 'gold';
  /** Case 195: VIP discount switched off on the Sales Inquiry. */
  vip_disabled?: boolean;
  /** Case 195: referral discount on this document (after VIP). */
  referral_id?: number | null;
  referral_name?: string;
  referral_percentage?: number;
  referral_discount_amount?: number;
  vip_percentage?: number;
  vip_discount_amount?: number;
  total_to_pay?: number;
  status: SalesOrderStatus;
  can_approve?: boolean;
  approved_by?: string;
  approved_at?: string;
  created_by: string;
  submitter_profile_id?: string;
  submitter_legacy_user_id?: string;
  created_at: string;
  updated_at?: string;
  items: SalesOrderItem[];
  is_deleted?: boolean;
  deleted_at?: string;
  inquiry_no?: string;
  order_slip_no?: string;
  invoice_no?: string;
  /** A linked Order Slip or Invoice must be unposted before the order can change. */
  is_editable?: boolean;
}

export interface SalesOrderDTO {
  inquiry_id?: string;
  contact_id: string;
  sales_date: string;
  sales_person: string;
  delivery_address: string;
  reference_no: string;
  customer_reference: string;
  send_by: string;
  price_group: string;
  credit_limit: number;
  terms: string;
  promise_to_pay: string;
  po_number: string;
  remarks?: string;
  inquiry_type: string;
  urgency: string;
  urgency_date?: string;
  status?: SalesOrderStatus;
  approved_by?: string;
  approved_at?: string;
  items: Omit<SalesOrderItem, 'id' | 'order_id'>[];
}

export interface OrderSlipItem {
  id: string;
  order_slip_id: string;
  item_id?: string;
  qty: number;
  part_no: string;
  item_code: string;
  location: string;
  description: string;
  brand?: string;
  unit_price: number;
  amount: number;
  remark?: string;
}

export interface OrderSlip {
  id: string;
  slip_no: string;
  order_id: string;
  sales_no?: string;
  contact_id: string;
  customer_name?: string;
  sales_date: string;
  sales_person: string;
  delivery_address: string;
  reference_no: string;
  customer_reference: string;
  send_by: string;
  delivered_to?: string;
  product_type?: string;
  price_group: string;
  credit_limit: number;
  terms: string;
  promise_to_pay: string;
  po_number: string;
  remarks?: string;
  /** Discount history written by the system. Screen only: never print, export or send it. */
  discount_remarks?: string;
  inquiry_type: string;
  urgency: string;
  urgency_date?: string;
  grand_total: number;
  vip_applied?: boolean;
  vip_tier?: 'regular' | 'silver' | 'gold';
  /** Case 195: VIP discount switched off on the Sales Inquiry. */
  vip_disabled?: boolean;
  /** Case 195: referral discount on this document (after VIP). */
  referral_id?: number | null;
  referral_name?: string;
  referral_percentage?: number;
  referral_discount_amount?: number;
  vip_percentage?: number;
  vip_discount_amount?: number;
  total_to_pay?: number;
  status: OrderSlipStatus;
  printed_at?: string;
  printed_by?: string;
  created_by: string;
  created_at: string;
  updated_at?: string;
  debit_memo_no?: string;
  tracking_no?: string;
  tracking_options?: string[];
  items: OrderSlipItem[];
  is_deleted?: boolean;
  deleted_at?: string;
}

export interface OrderSlipDTO {
  order_id: string;
  contact_id: string;
  sales_date: string;
  sales_person: string;
  delivery_address: string;
  reference_no: string;
  customer_reference: string;
  send_by: string;
  price_group: string;
  credit_limit: number;
  terms: string;
  promise_to_pay: string;
  po_number: string;
  remarks?: string;
  inquiry_type: string;
  urgency: string;
  urgency_date?: string;
  status?: OrderSlipStatus;
  printed_at?: string;
  printed_by?: string;
  items: Omit<OrderSlipItem, 'id' | 'order_slip_id'>[];
}

export interface InvoiceItem {
  id: string;
  invoice_id: string;
  item_id?: string;
  qty: number;
  part_no: string;
  item_code: string;
  description: string;
  brand?: string;
  unit_price: number;
  amount: number;
  location?: string;
  remark?: string;
  // Optional per-line VAT rate; manual invoices may populate this
  // but it is not derived when converting sales orders, which use a global VAT rule.
  vat_rate?: number;
}

export interface Invoice {
  id: string;
  invoice_no: string;
  order_id: string;
  sales_no?: string;
  contact_id: string;
  sales_date: string;
  sales_person: string;
  delivery_address: string;
  reference_no: string;
  customer_reference: string;
  send_by: string;
  price_group: string;
  credit_limit: number;
  terms: string;
  promise_to_pay: string;
  po_number: string;
  remarks?: string;
  /** Discount history written by the system. Screen only: never print, export or send it. */
  discount_remarks?: string;
  debit_memo_no?: string;
  tracking_no?: string;
  inquiry_type: string;
  urgency: string;
  urgency_date?: string;
  grand_total: number;
  vip_applied?: boolean;
  vip_tier?: 'regular' | 'silver' | 'gold';
  /** Case 195: VIP discount switched off on the Sales Inquiry. */
  vip_disabled?: boolean;
  /** Case 195: referral discount on this document (after VIP). */
  referral_id?: number | null;
  referral_name?: string;
  referral_percentage?: number;
  referral_discount_amount?: number;
  vip_percentage?: number;
  vip_discount_amount?: number;
  total_to_pay?: number;
  status: InvoiceStatus;
  due_date?: string;
  payment_date?: string;
  payment_method?: string;
  printed_at?: string;
  sent_at?: string;
  created_by: string;
  created_at: string;
  updated_at?: string;
  items: InvoiceItem[];
  is_deleted?: boolean;
  deleted_at?: string;
}

export interface InvoiceDTO {
  order_id: string;
  contact_id: string;
  sales_date: string;
  sales_person: string;
  delivery_address: string;
  reference_no: string;
  customer_reference: string;
  send_by: string;
  price_group: string;
  credit_limit: number;
  terms: string;
  promise_to_pay: string;
  po_number: string;
  remarks?: string;
  inquiry_type: string;
  urgency: string;
  urgency_date?: string;
  status?: InvoiceStatus;
  due_date?: string;
  payment_date?: string;
  payment_method?: string;
  printed_at?: string;
  sent_at?: string;
  items: Omit<InvoiceItem, 'id' | 'invoice_id'>[];
}

// --- Developer Cockpit Types ---

export enum LogType {
  SYSTEM = 'system',
  SECURITY = 'security',
  PERFORMANCE = 'performance',
  ERROR = 'error',
  WARNING = 'warning',
  INFO = 'info'
}

export enum LogLevel {
  DEBUG = 'debug',
  INFO = 'info',
  WARN = 'warn',
  ERROR = 'error',
  FATAL = 'fatal'
}

export interface SystemLog {
  id: string;
  log_type: LogType;
  log_level: LogLevel;
  message: string;
  details: Record<string, any>;
  user_id: string;
  ip_address: string;
  user_agent: string;
  created_at: string;
  is_deleted: boolean;
  deleted_at: string | null;
}

export interface SystemMetric {
  id: string;
  metric_name: string;
  metric_value: Record<string, any>;
  timestamp: string;
  is_deleted: boolean;
  deleted_at: string | null;
}

export enum DeploymentType {
  API = 'api',
  FRONTEND = 'frontend',
  DATABASE = 'database',
  INFRASTRUCTURE = 'infrastructure'
}

export enum DeploymentStatus {
  PENDING = 'pending',
  IN_PROGRESS = 'in_progress',
  SUCCESS = 'success',
  FAILED = 'failed',
  ROLLBACK = 'rollback'
}

export interface DeploymentRecord {
  id: string;
  deployment_type: DeploymentType;
  deployment_version: string;
  deployment_description: string;
  deployment_status: DeploymentStatus;
  deployment_start: string;
  deployment_end: string | null;
  deployment_log: string;
  is_deleted: boolean;
  deleted_at: string | null;
}

export interface SystemSetting {
  id: string;
  setting_key: string;
  setting_value: Record<string, any>;
  description: string;
  is_deleted: boolean;
  deleted_at: string | null;
}

// --- Recycle Bin Types ---

export enum RecycleBinItemType {
  CONTACT = 'contact',
  INQUIRY = 'inquiry',
  ORDER = 'order',
  ORDERSLIP = 'orderslip',
  INVOICE = 'invoice',
  TASK = 'task',
  PRODUCT = 'product',
  TEAM_MESSAGE = 'team_message',
  COMMENT = 'comment',
  NOTIFICATION = 'notification',
  DEAL = 'deal'
}

export interface RecycleBinItem {
  id: string;
  item_type: RecycleBinItemType;
  item_id: string;
  original_data: Record<string, any>;
  deleted_by: string;
  deleted_at: string;
  restore_token: string;
  expires_at: string;
  is_restored: boolean;
  restored_at: string | null;
  restored_by: string | null;
  permanent_delete_at: string;
}

// Purchase Order types
export interface PurchaseOrderItem {
  id: string;
  po_id: string;
  item_id: string;
  qty: number;
  unit_price: number;
  amount: number;
  notes?: string;
}

export interface PurchaseOrder {
  id: string;
  po_no: string;
  supplier_id: string;
  order_date: string;
  delivery_date?: string;
  warehouse_id: string;
  status: 'draft' | 'ordered' | 'delivered' | 'cancelled';
  grand_total: number;
  created_by: string;
  created_at: string;
  updated_at: string;
  is_deleted: boolean;
  deleted_at?: string;
  items?: PurchaseOrderItem[];
}

export interface PurchaseOrderDTO {
  po_no: string;
  supplier_id: string;
  order_date: string;
  delivery_date?: string;
  warehouse_id: string;
  items: Omit<PurchaseOrderItem, 'id' | 'po_id' | 'amount'>[];
}

export enum PurchaseOrderStatus {
  DRAFT = 'draft',
  ORDERED = 'ordered',
  DELIVERED = 'delivered',
  CANCELLED = 'cancelled'
}

// Stock Adjustment types
export interface StockAdjustmentItem {
  id: string;
  adjustment_id: string;
  item_id: string;
  system_qty: number;
  physical_qty: number;
  difference: number;
  reason?: string;
  location?: string;
}

export interface StockAdjustment {
  id: string;
  adjustment_no: string;
  adjustment_date: string;
  warehouse_id: string;
  adjustment_type: 'physical_count' | 'damage' | 'correction';
  notes?: string;
  status: 'draft' | 'finalized';
  processed_by?: string;
  created_at: string;
  updated_at: string;
  items?: StockAdjustmentItem[];
}

export interface StockAdjustmentDTO {
  adjustment_no: string;
  adjustment_date: string;
  warehouse_id: string;
  adjustment_type: 'physical_count' | 'damage' | 'correction';
  notes?: string;
  items: Omit<StockAdjustmentItem, 'id' | 'adjustment_id' | 'difference'>[];
}

export enum StockAdjustmentType {
  PHYSICAL_COUNT = 'physical_count',
  DAMAGE = 'damage',
  CORRECTION = 'correction'
}

export interface TransferStockItem {
  id: string;
  transfer_id: string;
  item_id: string;
  part_no?: string;
  item_code?: string;
  brand?: string;
  description?: string;
  location?: string;
  from_item_session?: string;
  from_original_qty?: number;
  to_item_session?: string;
  to_original_qty?: number;
  edited?: number;
  from_warehouse_id: string;
  to_warehouse_id: string;
  transfer_qty: number;
  notes?: string;
  created_at: string;
}

export interface TransferStock {
  id: string;
  transfer_no: string;
  transfer_date: string;
  status: 'pending' | 'submitted' | 'approved' | 'deleted';
  notes?: string;
  processed_by?: string;
  processed_by_profile_id?: string;
  processed_by_legacy_user_id?: string;
  approved_by?: string;
  approved_at?: string;
  created_at: string;
  updated_at: string;
  is_deleted: boolean;
  deleted_at?: string;
  items?: TransferStockItem[];
}

export interface TransferStockDTO {
  transfer_no: string;
  transfer_date: string;
  notes?: string;
  items: Omit<TransferStockItem, 'id' | 'transfer_id' | 'created_at'>[];
}

export enum TransferStockStatus {
  PENDING = 'pending',
  SUBMITTED = 'submitted',
  APPROVED = 'approved',
  DELETED = 'deleted'
}

export enum DeliveryReceiptStatus {
  DRAFT = 'draft',
  DELIVERED = 'delivered',
  CANCELLED = 'cancelled',
}

export interface DeliveryReceiptItem {
  id: string;
  dr_id: string;
  item_id?: string;
  qty: number;
  part_no?: string;
  item_code?: string;
  location?: string;
  description?: string;
  unit_price: number;
  amount: number;
  remark?: string;
  created_at?: string;
  updated_at?: string;
}

export interface DeliveryReceipt {
  id: string;
  dr_no: string;
  order_id?: string;
  contact_id?: string;
  sales_date: string;
  sales_person?: string;
  delivery_address?: string;
  reference_no?: string;
  customer_reference?: string;
  send_by?: string;
  price_group?: string;
  credit_limit?: number;
  terms?: string;
  promise_to_pay?: string;
  po_number?: string;
  remarks?: string;
  inquiry_type?: string;
  urgency?: string;
  urgency_date?: string;
  grand_total: number;
  status: DeliveryReceiptStatus;
  printed_at?: string;
  printed_by?: string;
  created_by?: string;
  created_at: string;
  updated_at: string;
  is_deleted: boolean;
  deleted_at?: string;
  items?: DeliveryReceiptItem[];
  contact?: { company: string };
  sales_order?: { order_no: string };
}

export interface DeliveryReceiptDTO {
  order_id?: string;
  contact_id: string;
  sales_date: string;
  sales_person?: string;
  delivery_address?: string;
  reference_no?: string;
  customer_reference?: string;
  send_by?: string;
  price_group?: string;
  credit_limit?: number;
  terms?: string;
  promise_to_pay?: string;
  po_number?: string;
  remarks?: string;
  inquiry_type?: string;
  urgency?: string;
  urgency_date?: string;
  status?: DeliveryReceiptStatus;
  items: Omit<DeliveryReceiptItem, 'id' | 'dr_id' | 'created_at' | 'updated_at'>[];
}

export interface SalesReportFilters {
  dateFrom: string;
  dateTo: string;
  customerId: string | 'all';
  dateType?: 'all' | 'today' | 'week' | 'month' | 'year' | 'custom';
  agentId?: string;
}

export interface SalesReportTransaction {
  id: string;
  isStarred?: boolean;
  date: string;
  customer: string;
  customerId: string;
  terms: string;
  refNo: string;
  soNo: string;
  soAmount: number;
  reportAmount?: number;
  drAmount: number;
  invoiceAmount: number;
  grossInvoiceAmount?: number;
  vipDiscountAmount?: number;
  reportInvoiceAmount?: number;
  salesperson: string;
  currentAgentId?: string;
  customerType?: 'new' | 'old' | 'unclassified';
  category: string;
  vatType: 'exclusive' | 'inclusive' | null;
  type: 'invoice' | 'dr' | 'so';
  orderSlipAmount?: number;
}

export interface CategoryTotal {
  category: string;
  soAmount: number;
  drAmount: number;
  invoiceAmount: number;
}

export interface SalespersonTotal {
  id?: string;
  salesperson: string;
  categories: CategoryTotal[];
  total: number;
}

export interface SalesReportProductTotal {
  itemCode: string;
  partNo: string;
  brand: string;
  product: string;
  total: number;
}

export interface GrandTotal {
  soAmount: number;
  drAmount: number;
  invoiceAmount: number;
  total: number;
}

export interface SalesReportSummary {
  categoryTotals: CategoryTotal[];
  salespersonTotals: SalespersonTotal[];
  grandTotal: GrandTotal;
  starredCustomerSales?: {
    total: number;
    customerCount: number;
  };
  productTotals?: SalesReportProductTotal[];
}

export interface SalesReportData {
  transactions: SalesReportTransaction[];
  summary: SalesReportSummary;
  error?: string;
}

export interface CustomerOption {
  id: string;
  company: string;
}

export type MovementCategory = 'fast' | 'slow';

export interface FastSlowMovementItem {
  item_id: string;
  part_no: string;
  item_code: string;
  description: string;
  vip1_price: number;
  first_arrival_date: string | null;
  total_purchased: number;
  total_sold: number;
  month1_sales: number;
  month2_sales: number;
  month3_sales: number;
  month1_label: string;
  month2_label: string;
  month3_label: string;
  last_price_update: string | null;
  category: MovementCategory;
}

export interface FastSlowReportFilters {
  sortBy: 'part_no' | 'item_code' | 'description' | 'last_arrived' | 'total_purchase' | 'total_sold';
  sortDirection: 'asc' | 'desc';
}

export interface FastSlowReportData {
  fastMovingItems: FastSlowMovementItem[];
  slowMovingItems: FastSlowMovementItem[];
  generatedAt: string;
}

export type InventoryAuditTimePeriod = 'all' | 'today' | 'week' | 'month' | 'year' | 'custom';

export interface InventoryAuditFilters {
  timePeriod: InventoryAuditTimePeriod;
  dateFrom?: string;
  dateTo?: string;
  partNo?: string;
  itemCode?: string;
}

export interface InventoryAuditRecord {
  id: string;
  item_id: string;
  item_code: string;
  part_no: string;
  description: string;
  brand: string;
  adjustment_date: string;
  adjustment_type: 'physical_count' | 'damage' | 'correction';
  adjustment_no: string;
  warehouse_id: string;
  system_qty: number;
  physical_qty: number;
  difference: number;
  reason: string;
  processed_by: string;
  processor_name?: string;
  notes?: string;
}

export interface InventoryAuditReportData {
  records: InventoryAuditRecord[];
  totalAdjustments: number;
  totalPositive: number;
  totalNegative: number;
  generatedAt: string;
  filters: InventoryAuditFilters;
}

// ============================================================================
// Product Promotion Management Types
// ============================================================================

export type PromotionStatus = 'Draft' | 'Active' | 'Expired' | 'Cancelled';
export type PostingStatus = 'Not Posted' | 'Pending Review' | 'Approved' | 'Rejected';

export interface Promotion {
  id: string;
  campaign_title: string;
  description?: string;
  start_date?: string;
  end_date: string;
  status: PromotionStatus;
  created_by: string;
  assigned_to: string[];  // Empty array = all sales persons
  target_platforms: string[];
  // Client/City Targeting
  target_all_clients: boolean;  // When true, applies to all clients
  target_client_ids: string[];  // Specific client IDs when target_all_clients is false
  target_cities: string[];      // Optional city filter
  created_at: string;
  updated_at: string;
  deleted_at?: string;
  is_deleted: boolean;
  // Joined data
  creator?: UserProfile;
  products?: PromotionProduct[];
  postings?: PromotionPosting[];
}

export interface PromotionProduct {
  id: string;
  promotion_id: string;
  product_id: string;
  promo_price_aa?: number;
  promo_price_bb?: number;
  promo_price_cc?: number;
  promo_price_dd?: number;
  promo_price_vip1?: number;
  promo_price_vip2?: number;
  created_at: string;
  // Joined product data
  product?: Product;
}

export interface PromotionPosting {
  id: string;
  promotion_id: string;
  platform_name: string;
  posted_by?: string;
  post_url?: string;
  screenshot_url?: string;
  status: PostingStatus;
  reviewed_by?: string;
  reviewed_at?: string;
  rejection_reason?: string;
  created_at: string;
  updated_at: string;
  // Joined data
  poster?: UserProfile;
  reviewer?: UserProfile;
}

export interface CreatePromotionDTO {
  campaign_title: string;
  description?: string;
  start_date?: string;
  end_date: string;
  assigned_to: string[];  // Empty = all sales persons
  target_platforms: string[];
  // Client/City Targeting
  target_all_clients?: boolean;  // Default true = all clients
  target_client_ids?: string[];  // Specific client IDs
  target_cities?: string[];      // Optional city filter
  products: Array<{
    product_id: string;
    promo_price_aa?: number;
    promo_price_bb?: number;
    promo_price_cc?: number;
    promo_price_dd?: number;
    promo_price_vip1?: number;
    promo_price_vip2?: number;
  }>;
}

export interface UpdatePromotionDTO {
  campaign_title?: string;
  description?: string;
  start_date?: string;
  end_date?: string;
  status?: PromotionStatus;
  assigned_to?: string[];
  target_platforms?: string[];
  target_all_clients?: boolean;
  target_client_ids?: string[];
  target_cities?: string[];
}

export interface PromotionFilters {
  status?: PromotionStatus | PromotionStatus[];
  created_by?: string;
  assigned_to?: string;
  expiring_within_days?: number;
  search?: string;
}

export interface PromotionPerformance {
  promotion_id: string;
  total_sales: number;
  total_orders: number;
  products_sold: Array<{
    product_id: string;
    product_name: string;
    quantity: number;
    revenue: number;
  }>;
  date_range: {
    start: string;
    end: string;
  };
}

export interface PromotionStats {
  total_active: number;
  pending_reviews: number;
  expiring_soon: number;
}

// --- AI Customer Service Types ---

export type AIConversationChannel = 'sms';
export type AIConversationPurpose = 'lead_gen' | 'inquiry' | 'complaint' | 'delivery' | 'sales';
export type AIConversationStatus = 'active' | 'completed' | 'escalated' | 'abandoned';
export type AIConversationOutcome = 'resolved' | 'escalated' | 'follow_up' | 'converted';
export type AIMessageRole = 'customer' | 'ai' | 'agent';
export type AIEscalationReason = 'low_confidence' | 'customer_request' | 'complex_issue' | 'vip_customer';
export type AIEscalationPriority = 'urgent' | 'high' | 'normal' | 'low';
export type AIEscalationStatus = 'pending' | 'in_progress' | 'resolved';

export interface AIStandardAnswer {
  id: string;
  category: string;
  trigger_keywords: string[];
  question_template: string;
  answer_template: string;
  variables?: Record<string, string>;
  is_active: boolean;
  priority: number;
  created_by?: string;
  created_at: string;
  updated_at?: string;
}

export interface AIConversation {
  id: string;
  contact_id?: string;
  phone_number?: string;
  channel: AIConversationChannel;
  purpose: AIConversationPurpose;
  status: AIConversationStatus;
  started_at: string;
  ended_at?: string;
  duration_seconds?: number;
  outcome?: AIConversationOutcome;
  sentiment?: 'positive' | 'neutral' | 'negative';
  summary?: string;
  assigned_agent_id?: string;
  metadata?: Record<string, any>;
  created_at: string;
  updated_at?: string;
  // Joined fields
  contact?: Contact;
  assigned_agent?: UserProfile;
  messages?: AIConversationMessage[];
}

export interface AIConversationMessage {
  id: string;
  conversation_id: string;
  role: AIMessageRole;
  content: string;
  timestamp: string;
  standard_answer_id?: string;
  confidence_score?: number;
}

export interface AIEscalation {
  id: string;
  conversation_id: string;
  reason: AIEscalationReason;
  priority: AIEscalationPriority;
  assigned_to?: string;
  status: AIEscalationStatus;
  created_at: string;
  resolved_at?: string;
  resolution_notes?: string;
  // Joined fields
  conversation?: AIConversation;
  assigned_agent?: UserProfile;
}

export interface CreateAIStandardAnswerInput {
  category: string;
  trigger_keywords: string[];
  question_template: string;
  answer_template: string;
  variables?: Record<string, string>;
  priority?: number;
}

export interface UpdateAIStandardAnswerInput {
  category?: string;
  trigger_keywords?: string[];
  question_template?: string;
  answer_template?: string;
  variables?: Record<string, string>;
  priority?: number;
  is_active?: boolean;
}

export interface AIConversationFilters {
  status?: AIConversationStatus;
  purpose?: AIConversationPurpose;
  contact_id?: string;
  date_from?: string;
  date_to?: string;
}

export interface AIEscalationWithDetails extends AIEscalation {
  conversation: AIConversation & {
    contact?: Contact;
  };
  assigned_agent?: UserProfile;
}

export interface AIDashboardStats {
  active_conversations: number;
  today_conversations: number;
  escalation_rate: number;
  avg_response_time_seconds: number;
  sentiment_breakdown: {
    positive: number;
    neutral: number;
    negative: number;
  };
  purpose_breakdown: Record<AIConversationPurpose, number>;
}

// ============================================================================
// Loyalty Discount (Regular Buyer Discount) Types
// ============================================================================

export type LoyaltyEvaluationPeriod = 'calendar_month' | 'rolling_30_days';
export type LoyaltyEligibilityStatus = 'eligible' | 'partially_used' | 'fully_used' | 'expired';
export type LoyaltyDiscountType = 'purchase_threshold' | 'customer_specific' | 'date_range';

export interface LoyaltyDiscountRule {
  id: string;
  name: string;
  description?: string;
  discount_type: LoyaltyDiscountType;
  min_purchase_amount: number;
  discount_percentage: number;
  evaluation_period: LoyaltyEvaluationPeriod;
  is_active: boolean;
  priority: number;
  target_customer_ids?: string[];
  target_customer_names?: string[];
  start_date?: string | null;
  end_date?: string | null;
  created_by?: string;
  created_at: string;
  updated_at?: string;
  is_deleted: boolean;
  deleted_at?: string;
}

export interface ClientMonthlyPurchase {
  id: string;
  client_id: string;
  year_month: string;  // e.g., '2026-01'
  total_amount: number;
  order_count: number;
  last_order_date?: string;
  created_at: string;
  updated_at?: string;
  // Joined data
  client?: Contact;
}

export interface ClientDiscountEligibility {
  id: string;
  client_id: string;
  rule_id: string;
  eligible_month: string;
  qualifying_month: string;
  qualifying_amount: number;
  discount_percentage: number;
  status: LoyaltyEligibilityStatus;
  total_discount_applied?: number;
  usage_count?: number;
  created_at: string;
  expires_at: string;
  // Joined data
  client?: Contact;
  rule?: LoyaltyDiscountRule;
}

export interface DiscountUsageLog {
  id: string;
  eligibility_id: string;
  order_id?: string;
  invoice_id?: string;
  order_amount: number;
  discount_amount: number;
  applied_by?: string;
  applied_at: string;
  notes?: string;
  // Joined data
  eligibility?: ClientDiscountEligibility;
  applier?: UserProfile;
}

export interface CreateLoyaltyDiscountRuleDTO {
  name: string;
  description?: string;
  discount_type?: LoyaltyDiscountType;
  min_purchase_amount: number;
  discount_percentage: number;
  evaluation_period?: LoyaltyEvaluationPeriod;
  priority?: number;
  target_customer_ids?: string[];
  target_customer_names?: string[];
  start_date?: string | null;
  end_date?: string | null;
}

export interface UpdateLoyaltyDiscountRuleDTO {
  name?: string;
  description?: string;
  discount_type?: LoyaltyDiscountType;
  min_purchase_amount?: number;
  discount_percentage?: number;
  evaluation_period?: LoyaltyEvaluationPeriod;
  priority?: number;
  is_active?: boolean;
  target_customer_ids?: string[];
  target_customer_names?: string[];
  start_date?: string | null;
  end_date?: string | null;
}

export interface LoyaltyDiscountStats {
  total_active_rules: number;
  clients_eligible_this_month: number;
  total_discount_given_this_month: number;
  top_qualifying_clients: Array<{
    client_id: string;
    client_name: string;
    qualifying_amount: number;
    discount_percentage: number;
  }>;
}

export interface ClientActiveDiscount {
  eligibility_id: string;
  discount_percentage: number;
  qualifying_amount: number;
  expires_at: string;
}

// ============================================================================
// Profit Protection & System Settings Types
// ============================================================================

export type OverrideType = 'price_adjustment' | 'full_approval' | 'discount_override' | 'discount_rule' | 'profit_threshold';

// Note: SystemSetting interface is already defined above (line ~1204)

export interface ProfitThresholdConfig {
  percentage: number;
  enforce_approval: boolean;
  allow_override: boolean;
}

export interface VipTierConfig {
  one_time_discount_threshold: number;
  unlimited_discount_threshold: number;
  discount_percentage: number;
}

export interface AISalesAgentConfig {
  default_language: 'tagalog' | 'english';
  fallback_language: 'tagalog' | 'english';
  max_retries: number;
  response_timeout_seconds: number;
}

export interface ProfitOverrideLog {
  id: string;
  order_id?: string;
  invoice_id?: string;
  item_id: string;
  original_price: number;
  override_price: number;
  cost: number;
  original_profit_pct: number;
  override_profit_pct: number;
  reason?: string;
  override_type: OverrideType;
  approved_by: string;
  created_at: string;
  // Joined data
  approver?: UserProfile;
  item?: Product;
}

export interface AdminOverrideLog {
  id: string;
  override_type: string;
  entity_type: string;
  entity_id: string;
  original_value?: Record<string, any>;
  override_value?: Record<string, any>;
  reason?: string;
  performed_by: string;
  created_at: string;
  // Joined data
  performer?: UserProfile;
}

export interface LowProfitItem {
  product_id: string;
  product_name: string;
  item_code: string;
  cost: number;
  selling_price: number;
  discount: number;
  net_price: number;
  profit_amount: number;
  profit_percentage: number;
  threshold_percentage: number;
  below_threshold: boolean;
}

export interface ProfitCalculation {
  selling_price: number;
  cost: number;
  discount: number;
  net_price: number;
  profit_amount: number;
  profit_percentage: number;
  is_below_threshold: boolean;
  suggested_price?: number;
}

export interface CreateProfitOverrideDTO {
  order_id?: string;
  invoice_id?: string;
  item_id: string;
  original_price: number;
  override_price: number;
  cost: number;
  original_profit_pct: number;
  override_profit_pct: number;
  reason?: string;
  override_type: OverrideType;
}

export interface CreateAdminOverrideDTO {
  override_type: string;
  entity_type: string;
  entity_id: string;
  original_value?: Record<string, any>;
  override_value?: Record<string, any>;
  reason?: string;
}

// ============================================================================
// AI Sales Agent Types
// ============================================================================

export type AIOutreachType = 'sms' | 'call' | 'chat';
export type AIOutreachStatus = 'pending' | 'sent' | 'delivered' | 'failed' | 'responded';
export type AIOutreachOutcome = 'interested' | 'not_interested' | 'no_response' | 'converted' | 'escalated';
export type AIFeedbackType = 'objection' | 'interest' | 'question' | 'conversion' | 'complaint' | 'positive';
export type AISentiment = 'positive' | 'neutral' | 'negative';
export type AIMessageLanguage = 'tagalog' | 'english';

export interface AICampaignOutreach {
  id: string;
  campaign_id: string;
  client_id: string;
  outreach_type: AIOutreachType;
  status: AIOutreachStatus;
  language: AIMessageLanguage;
  message_content?: string;
  scheduled_at?: string;
  sent_at?: string;
  response_received: boolean;
  response_content?: string;
  outcome?: AIOutreachOutcome;
  conversation_id?: string;
  error_message?: string;
  retry_count: number;
  created_by?: string;
  created_at: string;
  updated_at?: string;
  // Joined data
  campaign?: Promotion;
  client?: Contact;
  conversation?: AIConversation;
}

export interface AICampaignFeedback {
  id: string;
  campaign_id: string;
  outreach_id?: string;
  client_id?: string;
  feedback_type: AIFeedbackType;
  content: string;
  sentiment?: AISentiment;
  tags?: string[];
  ai_analysis?: Record<string, any>;
  created_at: string;
  // Joined data
  campaign?: Promotion;
  outreach?: AICampaignOutreach;
  client?: Contact;
}

export interface AIMessageTemplate {
  id: string;
  name: string;
  language: AIMessageLanguage;
  template_type: string;
  content: string;
  variables: string[];
  is_active: boolean;
  created_by?: string;
  created_at: string;
  updated_at?: string;
}

export interface CreateAIMessageTemplateDTO {
  name: string;
  language: AIMessageLanguage;
  template_type: string;
  content: string;
  variables: string[];
  is_active?: boolean;
}

export interface CreateAICampaignOutreachDTO {
  campaign_id: string;
  client_ids: string[];
  outreach_type: AIOutreachType;
  language: AIMessageLanguage;
  scheduled_at?: string;
  message_template_id?: string;
  custom_message?: string;
}

export interface AICampaignStats {
  total_outreach: number;
  pending_count: number;
  sent_count: number;
  delivered_count: number;
  responded_count: number;
  failed_count: number;
  conversion_rate: number;
  response_rate: number;
  sentiment_breakdown: {
    positive: number;
    neutral: number;
    negative: number;
  };
  outcome_breakdown: Record<AIOutreachOutcome, number>;
}

export interface AIAgentCapabilities {
  can_handle_inbound: boolean;
  can_handle_outbound: boolean;
  supported_languages: AIMessageLanguage[];
  supported_channels: AIOutreachType[];
  can_offer_discount: boolean;
  max_discount_percentage: number;
  requires_human_approval_for: string[];
}

export interface PendingDuplicateConflict {
  sessionId: string;
  company: string;
  mobile: string;
  phone: string;
  address: string;
  verification: string;
  profileType: string;
  matchedFields?: string[];
}

export interface PendingDuplicateProspect {
  requestId: string;
  contactId: string;
  submittedAt: string;
  submittedBy: number;
  submittedByName: string;
  company: string;
  mobile: string;
  phone: string;
  address: string;
  referBy: string;
  salesPersonId: string;
  duplicateOverrideReason: string;
  conflictingCustomers: PendingDuplicateConflict[];
}
