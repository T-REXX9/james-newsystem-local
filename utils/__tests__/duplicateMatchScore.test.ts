import { describe, expect, it } from 'vitest';
import type { Contact } from '../../types';
import { duplicateMatchLevel, scoreDuplicateMatch } from '../duplicateMatchScore';

const contact = (values: Partial<Contact>): Contact => ({ company: '', phone: '', mobile: '', address: '', city: '', province: '', tin: '', contactPersons: [], ...values }) as Contact;

describe('scoreDuplicateMatch', () => {
  it('scores identical identity details as a full match regardless of phone format', () => {
    const result = scoreDuplicateMatch(
      contact({ company: 'AGEO Auto Parts', mobile: '0956-887-3870', address: 'Rizal Ave, Bantay', province: 'Ilocos Sur' }),
      contact({ company: 'Ageo Auto Parts Inc.', mobile: '+63 956 887 3870', address: 'Rizal Ave, Bantay', province: 'Ilocos Sur' }),
    );
    expect(result.percent).toBe(100);
    expect(duplicateMatchLevel(result.percent).tone).toBe('high');
  });

  it('gives a partial score when only the name is similar', () => {
    const result = scoreDuplicateMatch(
      contact({ company: 'AGEO Auto Parts', mobile: '0956-887-3870', address: 'Rizal Ave, Bantay' }),
      contact({ company: 'Agdao Auto Parts', mobile: '0917-000-0000', address: 'Davao City' }),
    );
    expect(result.percent).toBeGreaterThan(0);
    expect(result.percent).toBeLessThan(50);
    expect(result.checks.find((check) => check.key === 'phone')?.score).toBe(0);
  });

  it('only counts details the submitter filled in', () => {
    const result = scoreDuplicateMatch(contact({ company: 'Gideon Calibration' }), contact({ company: 'Gideon Calibration Services', tin: '123' }));
    expect(result.checks.map((check) => check.key)).toEqual(['company']);
    expect(result.percent).toBeGreaterThanOrEqual(90);
  });
});
