import type { CustomerVatType } from '../types';

// Keep valid VAT values centralized for customer database forms and API payloads.
export const DEFAULT_CUSTOMER_VAT_TYPE: CustomerVatType = 'Zero-Rated';

// Invoice customers are VAT Inclusive by default; Order Slip customers have no VAT.
export const DEFAULT_INVOICE_VAT_TYPE: CustomerVatType = 'Inclusive';
export const DEFAULT_INVOICE_VAT_PERCENTAGE = '12';
export const VAT_NOT_APPLICABLE_LABEL = 'Not applicable';

// Invoice customers can only be VAT Inclusive or VAT Exclusive.
export const INVOICE_VAT_TYPES: CustomerVatType[] = ['Inclusive', 'Exclusive'];

export const resolveInvoiceVatType = (vatType?: string | null): CustomerVatType =>
  INVOICE_VAT_TYPES.find((option) => option === vatType) ?? DEFAULT_INVOICE_VAT_TYPE;

export const isVatApplicableToTransactionType = (transactionType?: string | null): boolean =>
  String(transactionType || '').toLowerCase().includes('invoice');
