import { describe, it, expect } from 'vitest';
import {
  selectCustomerRequests,
  selectWasteManagerJobs,
  customerViewBucket,
  wasteManagerJobBucket,
  inCustomerView,
} from '@/lib/utils/request-views';

describe('ownership scoping', () => {
  it('customer sees only own rows, never NULL or other customers', () => {
    const rows = [
      { id: 'a', customer_id: 'c1' },
      { id: 'b', customer_id: 'c2' },
      { id: 'c', customer_id: null },
    ];
    expect(selectCustomerRequests(rows, 'c1').map((r) => r.id)).toEqual(['a']);
    expect(selectCustomerRequests(rows, null)).toEqual([]);
  });

  it('waste manager sees only own jobs, not unassigned or other collectors', () => {
    const rows = [
      { id: 'a', collector_id: 'w1' },
      { id: 'b', collector_id: 'w2' },
      { id: 'c', collector_id: null },
    ];
    expect(selectWasteManagerJobs(rows, 'w1').map((r) => r.id)).toEqual(['a']);
    expect(selectWasteManagerJobs(rows, undefined)).toEqual([]);
  });
});

describe('view bucketing', () => {
  it('customer buckets', () => {
    expect(customerViewBucket('UNDER_REVIEW')).toBe('Pending');
    expect(customerViewBucket('ASSIGNED')).toBe('Active');
    expect(customerViewBucket('COMPLETED')).toBe('Completed');
    expect(customerViewBucket('CANCELLED')).toBe('Cancelled');
  });

  it('DISPUTED appears only in All', () => {
    expect(customerViewBucket('DISPUTED')).toBe('All-only');
    expect(inCustomerView('DISPUTED', 'All')).toBe(true);
    for (const v of ['Pending', 'Active', 'Completed', 'Cancelled'] as const) {
      expect(inCustomerView('DISPUTED', v)).toBe(false);
    }
  });

  it('waste manager buckets, with ASSIGNED awaiting acceptance under Accepted', () => {
    expect(wasteManagerJobBucket('ASSIGNED')).toBe('Accepted');
    expect(wasteManagerJobBucket('ACCEPTED')).toBe('Accepted');
    expect(wasteManagerJobBucket('EN_ROUTE')).toBe('Active');
    expect(wasteManagerJobBucket('COMPLETED')).toBe('Completed');
    expect(wasteManagerJobBucket('CANCELLED')).toBe('Cancelled');
    expect(wasteManagerJobBucket('PENDING')).toBeNull();
  });
});
