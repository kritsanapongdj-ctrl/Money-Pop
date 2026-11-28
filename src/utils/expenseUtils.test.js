import { explainExpense } from './expenseUtils';

const members = [{ id: 'a', name: 'ป๊อป' }, { id: 'b', name: 'มาย' }, { id: 'c', name: 'ฝน' }];

describe('explainExpense', () => {
  test('installment: shows math, end month and what is left', () => {
    const series = [1, 2, 3, 4].map((i) => ({
      id: `g-${i}`, groupId: 'g', paymentType: 'installment', installmentMonths: 4, currentInstallment: i,
      month: `2026-${String(10 + i - 1).padStart(2, '0')}`.replace('2026-13', '2027-01'),
      totalAmount: 1200, fullTotalAmount: 4800, status: i === 1 ? 'paid' : 'pending', payerType: 'single', payerId: 'a'
    }));
    series[3].month = '2027-01';
    const out = explainExpense(series[1], { members, expenses: series });
    expect(out).toContain('ยอดเต็ม 4,800 ÷ 4 งวด = 1,200/งวด');
    expect(out).toContain('งวดที่ 2 จาก 4 · งวดสุดท้ายเดือน 2027-01');
    expect(out).toContain('ยังไม่จ่ายอีก 3 งวด รวม 3,600');
  });

  test('split: lists each member share', () => {
    const out = explainExpense({
      id: '1', payerType: 'split', month: '2026-11', totalAmount: 1000,
      splitDetails: { a: { amount: 333.34 }, b: { amount: 333.33 }, c: { amount: 333.33 } }
    }, { members });
    expect(out).toContain('หาร 3 คน: ป๊อป 333.34 · มาย 333.33 · ฝน 333.33');
  });

  test('single payer and note', () => {
    const out = explainExpense({ id: '1', payerType: 'single', payerId: 'b', note: 'ซื้อให้แม่' }, { members });
    expect(out).toContain('ผู้จ่าย: มาย (จ่ายคนเดียว)');
    expect(out).toContain('เหตุผล: ซื้อให้แม่');
  });

  test('old bill without note says so', () => {
    const out = explainExpense({ id: '1', payerType: 'single', payerId: 'a' }, { members });
    expect(out.some((l) => l.startsWith('ยังไม่ได้จดเหตุผล'))).toBe(true);
  });
});
