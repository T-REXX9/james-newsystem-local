// Case 183: why a sales inquiry did not push through. Values match the API
// (SalesInquiryNoSaleReasonStore::REASONS).
export const NO_SALE_REASON_OPTIONS = [
  { value: 'price_high', label: 'Price too high' },
  { value: 'undecided', label: "Haven't decided" },
  { value: 'adding_items', label: 'Will add more items' },
  { value: 'others', label: 'Others' },
] as const;

export type NoSaleReason = (typeof NO_SALE_REASON_OPTIONS)[number]['value'];

export const formatNoSaleReason = (reason?: string | null, note?: string | null): string => {
  const option = NO_SALE_REASON_OPTIONS.find((entry) => entry.value === reason);
  if (!option) return '';
  const trimmedNote = String(note || '').trim();
  return option.value === 'others' && trimmedNote ? `Others: ${trimmedNote}` : option.label;
};
