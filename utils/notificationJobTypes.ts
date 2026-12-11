// Job types for the notification bell (case 70). The API stores a notification's
// entity type in a legacy column capped at 24 characters, so long types such as
// "prospect_customer_comment" come back cut ("prospect_customer_commen").
const LEGACY_ENTITY_TYPE_LENGTH = 24;

const JOB_TYPE_LABELS: Record<string, string> = {
  sales_inquiry: 'Sales Inquiry',
  sales_order: 'Sales Order',
  order_slip: 'Order Slip',
  invoice: 'Invoice',
  daily_collection: 'Daily Collection Entry',
  purchase_request: 'Purchase Request',
  purchase_order: 'Purchase Order',
  receiving_report: 'Receiving Report',
  stock_adjustment: 'Stock Adjustment',
  transfer_stock: 'Transfer Stock',
  inventory_audit: 'Inventory Audit',
  inventory: 'Inventory Stock',
  product: 'Product',
  prospect: 'Customer Database',
  prospect_customer_comment: 'Prospect Verification',
  call_report: 'Call Report',
  call_report_reply: 'Agent Sales Report',
  customer_detail_update_request: 'Customer Detail Update',
  duplicate_prospect_request: 'Duplicate Prospect Approval',
  duplicate_approval: 'Duplicate Approval',
  customer_request_decision: 'Approval Decision',
  automatic_backup: 'Automatic Backup',
  system: 'Other',
};

const toTitleCase = (value: string): string =>
  value
    .split(/[_\s]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');

/** Full job type key, restoring types the API cut to the legacy column length. */
export const canonicalNotificationJobType = (value: unknown): string => {
  const raw = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!raw) return 'system';
  if (JOB_TYPE_LABELS[raw]) return raw;
  if (raw.length === LEGACY_ENTITY_TYPE_LENGTH) {
    const fullKey = Object.keys(JOB_TYPE_LABELS).find((key) => key.slice(0, LEGACY_ENTITY_TYPE_LENGTH) === raw);
    if (fullKey) return fullKey;
  }
  return raw;
};

export const notificationJobTypeLabel = (value: unknown): string => {
  const key = canonicalNotificationJobType(value);
  return JOB_TYPE_LABELS[key] || toTitleCase(key);
};

/** Every job type the bell has a name for (search suggestions). */
export const NOTIFICATION_JOB_TYPE_KEYS: string[] = Object.keys(JOB_TYPE_LABELS);
