import type { Contact } from '../types';

/**
 * Scores how likely a submitted prospect is the same business as an existing
 * customer, so a reviewer can see "80% match" and exactly which details agree.
 *
 * Only details the submitter actually filled in count toward the score; a detail
 * missing on the existing customer counts as "no match" for that detail.
 */
export interface DuplicateMatchCheck {
    key: 'company' | 'phone' | 'contact_person' | 'address' | 'tin';
    label: string;
    submitted: string;
    existing: string;
    /** 0 to 1. */
    score: number;
    weight: number;
}

export interface DuplicateMatchResult {
    percent: number;
    checks: DuplicateMatchCheck[];
}

const COMPANY_FILLER_WORDS = new Set(['inc', 'incorporated', 'corp', 'corporation', 'co', 'company', 'ltd', 'the', 'and', 'enterprise', 'enterprises']);

const normalizeWords = (value: string): string[] => value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

const normalizeCompany = (value: string) => normalizeWords(value).filter((word) => !COMPANY_FILLER_WORDS.has(word)).join(' ');

const bigrams = (value: string): string[] => {
    const compact = value.replace(/\s+/g, '');
    const result: string[] = [];
    for (let i = 0; i < compact.length - 1; i++) result.push(compact.slice(i, i + 2));
    return result;
};

/** Dice coefficient over character pairs; tolerant of typos and word order. */
const textSimilarity = (left: string, right: string): number => {
    if (!left || !right) return 0;
    if (left === right) return 1;
    const a = bigrams(left);
    const b = bigrams(right);
    if (!a.length || !b.length) return 0;
    const counts = new Map<string, number>();
    a.forEach((pair) => counts.set(pair, (counts.get(pair) || 0) + 1));
    let shared = 0;
    b.forEach((pair) => {
        const count = counts.get(pair) || 0;
        if (count > 0) {
            shared += 1;
            counts.set(pair, count - 1);
        }
    });
    return (2 * shared) / (a.length + b.length);
};

const companySimilarity = (left: string, right: string): number => {
    const a = normalizeCompany(left);
    const b = normalizeCompany(right);
    if (!a || !b) return 0;
    if (a === b) return 1;
    const similarity = textSimilarity(a, b);
    // "Gideon Calibration" vs "Gideon Calibration Services": one name contains the other.
    const shorter = a.length <= b.length ? a : b;
    const longer = shorter === a ? b : a;
    return shorter.length >= 6 && longer.includes(shorter) ? Math.max(similarity, 0.9) : similarity;
};

const wordOverlap = (left: string, right: string): number => {
    const a = new Set(normalizeWords(left));
    const b = new Set(normalizeWords(right));
    if (!a.size || !b.size) return 0;
    let shared = 0;
    a.forEach((word) => { if (b.has(word)) shared += 1; });
    return shared / Math.min(a.size, b.size);
};

/** Philippine numbers: +63 917…, 63917…, 0917… all compare as the last 10 digits. */
const phoneKeys = (values: Array<string | undefined>): string[] => values
    .flatMap((value) => String(value || '').split(/[\/,;]| or /i))
    .map((value) => value.replace(/\D/g, ''))
    .filter((digits) => digits.length >= 7)
    .map((digits) => digits.slice(-10));

const contactPhones = (contact: Contact): string[] => phoneKeys([
    contact.phone,
    contact.mobile,
    ...(contact.contactPersons || []).flatMap((person) => [person.mobile, person.telephone]),
]);

const contactPeople = (contact: Contact): string => (contact.contactPersons || [])
    .map((person) => person.name)
    .filter(Boolean)
    .join(', ');

const fullAddress = (contact: Contact): string => [contact.address, contact.city, contact.province]
    .map((part) => String(part || '').trim())
    .filter(Boolean)
    .join(', ');

const display = (values: string[]) => Array.from(new Set(values.filter(Boolean))).join(' · ');

export const scoreDuplicateMatch = (submitted: Contact, existing: Contact): DuplicateMatchResult => {
    const checks: DuplicateMatchCheck[] = [];

    if (String(submitted.company || '').trim()) {
        checks.push({
            key: 'company', label: 'Company name', weight: 35,
            submitted: submitted.company, existing: existing.company || '',
            score: companySimilarity(submitted.company, existing.company || ''),
        });
    }

    const submittedPhones = contactPhones(submitted);
    if (submittedPhones.length) {
        const existingPhones = contactPhones(existing);
        checks.push({
            key: 'phone', label: 'Phone / mobile', weight: 25,
            submitted: display([submitted.mobile || '', submitted.phone || '', ...(submitted.contactPersons || []).map((p) => p.mobile)]),
            existing: display([existing.mobile || '', existing.phone || '', ...(existing.contactPersons || []).map((p) => p.mobile)]),
            score: submittedPhones.some((phone) => existingPhones.includes(phone)) ? 1 : 0,
        });
    }

    const submittedPeople = contactPeople(submitted);
    if (submittedPeople) {
        const existingPeople = contactPeople(existing);
        checks.push({
            key: 'contact_person', label: 'Contact person', weight: 15,
            submitted: submittedPeople, existing: existingPeople,
            score: wordOverlap(submittedPeople, existingPeople),
        });
    }

    const submittedAddress = fullAddress(submitted);
    if (submittedAddress) {
        const existingAddress = fullAddress(existing);
        checks.push({
            key: 'address', label: 'Address', weight: 15,
            submitted: submittedAddress, existing: existingAddress,
            score: wordOverlap(submittedAddress, existingAddress),
        });
    }

    const submittedTin = String(submitted.tin || '').replace(/[\s-]/g, '');
    if (submittedTin) {
        const existingTin = String(existing.tin || '').replace(/[\s-]/g, '');
        checks.push({
            key: 'tin', label: 'TIN', weight: 10,
            submitted: submitted.tin, existing: existing.tin || '',
            score: existingTin !== '' && existingTin === submittedTin ? 1 : 0,
        });
    }

    const totalWeight = checks.reduce((sum, check) => sum + check.weight, 0);
    const earned = checks.reduce((sum, check) => sum + check.score * check.weight, 0);
    return {
        percent: totalWeight ? Math.round((earned / totalWeight) * 100) : 0,
        checks,
    };
};

export const duplicateMatchLevel = (percent: number): { label: string; tone: 'high' | 'medium' | 'low' } => {
    if (percent >= 80) return { label: 'Very likely the same customer', tone: 'high' };
    if (percent >= 50) return { label: 'Possibly the same customer', tone: 'medium' };
    return { label: 'Probably a different customer', tone: 'low' };
};
