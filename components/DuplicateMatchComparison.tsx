import React from 'react';
import { CheckCircle2, XCircle, MinusCircle } from 'lucide-react';
import type { Contact } from '../types';
import { duplicateMatchLevel, scoreDuplicateMatch, type DuplicateMatchCheck } from '../utils/duplicateMatchScore';

/** Plain words for why a submitted prospect looks like an existing customer. */
const DUPLICATE_MATCH_LABELS: Record<string, string> = {
  company_exact: 'Same name',
  company_similar: 'Similar name',
  phone: 'Same phone',
  address: 'Same address',
  contact_person: 'Same contact person',
  tin: 'Same TIN',
};
export const duplicateMatchLabel = (field: string): string => DUPLICATE_MATCH_LABELS[field] || field.replace(/_/g, ' ');

const duplicateComparisonFields: Array<[string, (contact: Contact) => unknown]> = [
  ['Company name', contact => contact.company],
  ['Previous company name', contact => contact.pastName],
  ['Customer since', contact => contact.customerSince],
  ['Team', contact => contact.team],
  ['Sales assignment', contact => contact.salesman || contact.assignedAgent],
  ['Referred by', contact => contact.referBy],
  ['Contact persons', contact => contact.contactPersons?.map(person => [person.name, person.position, person.telephone, person.mobile, person.email].filter(Boolean).join(' · ')).join('\n')],
  ['Email', contact => contact.email],
  ['Phone', contact => [contact.phone, contact.mobile].filter(Boolean).join(' · ')],
  ['Address', contact => [contact.address, contact.city, contact.province].filter(Boolean).join(', ')],
  ['Area', contact => contact.area],
  ['Delivery addresses', contact => [contact.deliveryAddress, ...(contact.deliveryAddresses || [])].filter(Boolean).join('\n')],
  ['TIN', contact => contact.tin],
  ['Business line', contact => contact.businessLine],
  ['Payment terms', contact => contact.terms],
  ['Transaction type', contact => contact.transactionType],
  ['VAT type', contact => contact.vatType],
  ['VAT percentage', contact => contact.vatPercentage],
  ['Price group', contact => contact.priceGroup],
  ['Price code', contact => contact.priceCode],
  ['Discount code', contact => contact.discountCode],
  ['Credit limit', contact => contact.creditLimit],
  ['Dealership terms', contact => contact.dealershipTerms],
  ['Dealership since', contact => contact.dealershipSince],
  ['Dealership quota', contact => contact.dealershipQuota],
  ['Preferred brand', contact => contact.preferredBrand],
  ['Ishinomoto dealer since', contact => contact.ishinomotoDealerSince],
  ['Ishinomoto signage since', contact => contact.ishinomotoSignageSince],
  ['Signage since', contact => contact.signageSince],
  ['Customer code', contact => contact.codeText],
  ['Customer code date', contact => contact.codeDate],
  ['Status', contact => contact.status],
  ['Verification', contact => contact.verification],
  ['Customer status', contact => contact.customerStatus],
  ['Debt type', contact => contact.debtType],
  ['Hidden from lists', contact => contact.isHidden ? 'Yes' : 'No'],
  ['Customer note', contact => contact.comment],
  ['Recorded comments', contact => contact.comments?.map(comment => comment.text).join('\n')],
  ['Duplicate override reason', contact => contact.duplicateOverrideReason],
];

const comparisonText = (value: unknown): string => {
  if (value === null || value === undefined || String(value).trim() === '') return '—';
  return String(value);
};

export interface DuplicateMatchCandidate {
  sessionId: string;
  company: string;
  matchedFields?: string[];
}

interface DuplicateMatchComparisonProps {
  /** The prospect the agent submitted. */
  submitted: Contact;
  /** Possible matches, in the order the profiles were loaded. */
  candidates: DuplicateMatchCandidate[];
  /** Full profiles aligned with `candidates`; null when a profile failed to load. */
  customers: Array<Contact | null>;
  error?: string;
}

const TONE_STYLES = {
  high: 'border-rose-200 bg-rose-50 text-rose-700',
  medium: 'border-amber-200 bg-amber-50 text-amber-800',
  low: 'border-slate-200 bg-slate-50 text-slate-600',
} as const;

function MatchCheckChip({ check }: { check: DuplicateMatchCheck }) {
  const percent = Math.round(check.score * 100);
  const strong = percent >= 80;
  const partial = !strong && percent > 0;
  const Icon = strong ? CheckCircle2 : partial ? MinusCircle : XCircle;
  const tone = strong ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : partial ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-slate-200 bg-white text-slate-500';
  return (
    <li className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${tone}`}>
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{check.label}</span>
      <span className="tabular-nums">{strong ? (percent === 100 ? 'match' : `${percent}%`) : partial ? `${percent}%` : 'no match'}</span>
    </li>
  );
}

/**
 * Side-by-side review of a submitted prospect against each existing customer
 * it may duplicate, ranked by how closely the identifying details match.
 */
export default function DuplicateMatchComparison({ submitted, candidates, customers, error }: DuplicateMatchComparisonProps) {
  const normalized = (value: string) => value.trim().toLocaleLowerCase().replace(/\s+/g, ' ');
  const ranked = candidates
    .map((candidate, index) => {
      const customer = customers[index] || null;
      return { candidate, index, customer, match: customer ? scoreDuplicateMatch(submitted, customer) : null };
    })
    .sort((a, b) => (b.match?.percent ?? -1) - (a.match?.percent ?? -1));

  return (
    <div className="space-y-5">
      {ranked.map(({ candidate, index, customer, match }) => {
        if (!customer || !match) return (
          <p key={candidate.sessionId || index} className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Customer profile {index + 1} could not be loaded. {error}</p>
        );
        const level = duplicateMatchLevel(match.percent);
        return (
          <section key={candidate.sessionId || `${candidate.company}-${index}`} aria-label={`Possible match ${customer.company || candidate.company}`} className="overflow-hidden rounded-lg border border-slate-200">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Matches existing customer</p>
                <p className="break-words text-base font-bold text-slate-900">{customer.company || candidate.company}</p>
                {customer.status && <p className="text-xs text-slate-500">{[customer.status, customer.salesman || customer.assignedAgent].filter(Boolean).join(' · ')}</p>}
              </div>
              <div className={`shrink-0 rounded-lg border px-3 py-1.5 text-right ${TONE_STYLES[level.tone]}`}>
                <p className="text-2xl font-black tabular-nums leading-none">{match.percent}%</p>
                <p className="mt-0.5 text-[11px] font-semibold">{level.label}</p>
              </div>
            </div>
            {match.checks.length > 0 && (
              <ul aria-label="Matching details" className="flex flex-wrap gap-1.5 border-b border-slate-100 bg-slate-50/60 px-4 py-2.5">
                {match.checks.map((check) => <MatchCheckChip key={check.key} check={check} />)}
              </ul>
            )}
            <div className="overflow-x-auto">
              <div className="min-w-[760px]">
                <div className="grid grid-cols-[150px_minmax(0,1fr)_minmax(0,1fr)] border-b border-slate-200 bg-slate-50 text-sm font-bold text-slate-800">
                  <div className="border-r border-slate-200 px-3 py-3 text-xs font-semibold text-slate-500">Detail</div>
                  <div className="border-r border-slate-200 px-3 py-3">Customer A · {submitted.company || 'Submitted prospect'}</div>
                  <div className="px-3 py-3">Customer B · {customer.company || `Possible match ${index + 1}`}</div>
                </div>
                {duplicateComparisonFields.map(([label, getValue]) => {
                  const submittedValue = comparisonText(getValue(submitted));
                  const existing = comparisonText(getValue(customer));
                  const submittedMissing = submittedValue === '—';
                  const existingMissing = existing === '—';
                  const matches = !submittedMissing && !existingMissing && normalized(submittedValue) === normalized(existing);
                  const comparisonLabel = submittedMissing && existingMissing
                    ? 'Missing on both'
                    : submittedMissing || existingMissing
                      ? 'Missing on one side'
                      : matches ? 'Same' : 'Different';
                  return (
                    <div key={label} className="grid grid-cols-[150px_minmax(0,1fr)_minmax(0,1fr)] border-b border-slate-100 text-sm last:border-b-0">
                      <div className="border-r border-slate-100 bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-600">{label}</div>
                      <div className={`whitespace-pre-line border-r border-slate-100 px-3 py-2.5 break-words ${matches ? 'font-semibold text-emerald-800' : 'text-slate-900'}`}>{submittedValue}</div>
                      <div className={`whitespace-pre-line px-3 py-2.5 break-words ${matches ? 'font-semibold text-emerald-800' : 'text-slate-900'}`}>
                        <span>{existing}</span>
                        <span className={`ml-2 inline-flex rounded px-1.5 py-0.5 align-middle text-[10px] font-bold ${matches ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>{comparisonLabel}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            <p className="border-t border-slate-100 bg-slate-50 px-3 py-2 text-xs text-slate-600">Matched on: {candidate.matchedFields?.length ? candidate.matchedFields.map(duplicateMatchLabel).join(', ') : 'duplicate review rules'}.</p>
          </section>
        );
      })}
    </div>
  );
}
