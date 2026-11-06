import { filterOutExpense, getExpenseGroupId, isInstallmentExpense, diffExpenses, mergePaidState } from './utils/expenseUtils';
import { formatCurrency } from './utils/currency';

describe('Money-Pop Utilities & Business Logic Tests', () => {
  describe('formatCurrency', () => {
    test('formats positive amounts correctly in Thai Baht', () => {
      const formatted = formatCurrency(1250);
      expect(formatted).toContain('1,250');
      expect(formatted).toContain('฿');
    });

    test('handles zero and decimals correctly', () => {
      const formatted = formatCurrency(0);
      expect(formatted).toContain('0');
    });
  });

  describe('isInstallmentExpense & getExpenseGroupId', () => {
    test('identifies installment items with groupId', () => {
      const item = { id: '1787837237727-1', groupId: '1787837237727', paymentType: 'installment' };
      expect(isInstallmentExpense(item)).toBe(true);
      expect(getExpenseGroupId(item)).toBe('1787837237727');
    });

    test('identifies legacy installment items with installmentGroupId', () => {
      const item = { id: '1776934758271-5', installmentGroupId: '1776934758271', installmentMonths: 12 };
      expect(isInstallmentExpense(item)).toBe(true);
      expect(getExpenseGroupId(item)).toBe('1776934758271');
    });

    test('identifies installment items with ID prefix', () => {
      const item = { id: '1776934758271-10', paymentType: 'installment' };
      expect(isInstallmentExpense(item)).toBe(true);
      expect(getExpenseGroupId(item)).toBe('1776934758271');
    });

    test('returns null for normal single expenses', () => {
      const item = { id: 'single-123', paymentType: 'normal' };
      expect(isInstallmentExpense(item)).toBe(false);
      expect(getExpenseGroupId(item)).toBeNull();
    });
  });

  describe('filterOutExpense (Permanent Deletion)', () => {
    test('deletes a normal single expense', () => {
      const expenses = [
        { id: '1', title: 'Coffee' },
        { id: '2', title: 'Lunch' },
        { id: '3', title: 'Dinner' }
      ];

      const result = filterOutExpense(expenses, { id: '2' });
      expect(result.length).toBe(2);
      expect(result.find(e => e.id === '2')).toBeUndefined();
    });

    test('deletes ALL installments across all months when deleting an installment item with groupId', () => {
      const expenses = [
        { id: 'unrelated-1', title: 'Netflix' },
        { id: 'chair-1', groupId: 'chair-group', month: '2026-08', paymentType: 'installment' },
        { id: 'chair-2', groupId: 'chair-group', month: '2026-09', paymentType: 'installment' },
        { id: 'chair-3', groupId: 'chair-group', month: '2026-10', paymentType: 'installment' }
      ];

      // User deletes installment 1 in month 2026-08
      const target = expenses[1]; // chair-1
      const result = filterOutExpense(expenses, target);

      // Must delete all 3 chair installments!
      expect(result.length).toBe(1);
      expect(result[0].id).toBe('unrelated-1');
      expect(result.find(e => e.groupId === 'chair-group')).toBeUndefined();
    });

    test('deletes ALL legacy installments with installmentGroupId across months', () => {
      const expenses = [
        { id: 'house-1', installmentGroupId: 'house-999', month: '2026-04', paymentType: 'installment' },
        { id: 'house-2', installmentGroupId: 'house-999', month: '2026-05', paymentType: 'installment' },
        { id: 'house-3', installmentGroupId: 'house-999', month: '2026-06', paymentType: 'installment' },
        { id: 'grocery', id_num: 1, title: 'Supermarket' }
      ];

      const result = filterOutExpense(expenses, { id: 'house-1', installmentGroupId: 'house-999' });
      expect(result.length).toBe(1);
      expect(result[0].title).toBe('Supermarket');
    });

    test('deletes installments matching ID prefix convention', () => {
      const expenses = [
        { id: 'phone-1', paymentType: 'installment', month: '2026-07' },
        { id: 'phone-2', paymentType: 'installment', month: '2026-08' },
        { id: 'other-1', paymentType: 'normal' }
      ];

      const result = filterOutExpense(expenses, { id: 'phone-1', paymentType: 'installment' });
      expect(result.length).toBe(1);
      expect(result[0].id).toBe('other-1');
    });
  });

  describe('diffExpenses (send only what changed)', () => {
    test('reports edited, added and removed ids and ignores untouched rows', () => {
      const prev = [{ id: '1', t: 'a' }, { id: '2', t: 'b' }, { id: '3', t: 'c' }];
      const next = [{ id: '1', t: 'a' }, { id: '2', t: 'B' }, { id: '4', t: 'd' }];
      const { upserts, deletes } = diffExpenses(prev, next);
      expect(upserts.map((x) => x.id)).toEqual(['2', '4']);
      expect(deletes).toEqual(['3']);
    });
  });

  describe('mergePaidState (editing an instalment series)', () => {
    test('keeps what was already paid and its receipt time', () => {
      const old = { id: 'g-1', status: 'paid', paidMonth: '2026-10', paidAt: 111, paidBy: 'a', createdAt: 5 };
      const next = { id: 'g-1', title: 'renamed', status: 'pending', paidMonth: null, paidAt: null, createdAt: 9 };
      expect(mergePaidState(next, old)).toMatchObject({
        title: 'renamed', status: 'paid', paidMonth: '2026-10', paidAt: 111, paidBy: 'a', createdAt: 5
      });
    });

    test('keeps per-member paid flags on split instalments', () => {
      const old = { splitDetails: { a: { paid: true, paidMonth: '2026-10', paidAt: 1, paidBy: 'a' }, b: { paid: false } } };
      const next = { splitDetails: { a: { amount: 5, paid: false }, b: { amount: 5, paid: false } } };
      const merged = mergePaidState(next, old);
      expect(merged.splitDetails.a).toMatchObject({ amount: 5, paid: true, paidAt: 1 });
      expect(merged.splitDetails.b.paid).toBe(false);
      expect(merged.status).toBe('pending');
    });

    test('a new instalment with nothing before it is unchanged', () => {
      const next = { id: 'g-9', status: 'pending' };
      expect(mergePaidState(next, undefined)).toBe(next);
    });
  });
});
