import { renderHook, act, waitFor } from '@testing-library/react';
import { useMoneyPop } from './useMoneyPop';

// Run against the Google Apps Script path with a fake fetch: no network, no Firestore.
jest.mock('../utils/firebase', () => ({ isFirebaseEnabled: false }));
jest.mock('firebase/firestore', () => ({}));

const seed = {
  members: [{ id: 'a', name: 'A' }],
  categories: [{ id: 'c1', name: 'food' }],
  sources: [],
  expenses: [
    { id: '1', title: 'keep', month: '2026-11', totalAmount: 10, payerType: 'single', payerId: 'a', status: 'pending' },
    { id: '2', title: 'gone', month: '2026-11', totalAmount: 20, payerType: 'single', payerId: 'a', status: 'pending' }
  ]
};

const jsonRes = (body) => ({ json: () => Promise.resolve(body) });

describe('useMoneyPop UI helpers', () => {
  beforeEach(() => {
    localStorage.clear();
    global.fetch = jest.fn((url, opts) => Promise.resolve(jsonRes(opts && opts.method === 'POST' ? { success: true } : seed)));
  });

  test('delete asks in the app first; no keeps the bill, yes removes it', async () => {
    const { result } = renderHook(() => useMoneyPop());
    await waitFor(() => expect(result.current.dbData.expenses).toHaveLength(2));

    act(() => { result.current.deleteExpense(seed.expenses[1]); });
    expect(result.current.confirmDialog.message).toContain('gone');
    act(() => { result.current.answerConfirm(false); });
    expect(result.current.confirmDialog).toBeNull();
    expect(result.current.dbData.expenses).toHaveLength(2);

    act(() => { result.current.deleteExpense(seed.expenses[1]); });
    act(() => { result.current.answerConfirm(true); });
    expect(result.current.dbData.expenses.map((e) => e.id)).toEqual(['1']);
  });

  test('remembers payer/category filters and drops ones that no longer exist', async () => {
    localStorage.setItem('moneyPopFilters', JSON.stringify({ payer: 'a', category: 'gone' }));
    const { result } = renderHook(() => useMoneyPop());
    expect(result.current.filters.payer).toBe('a');

    await waitFor(() => expect(result.current.dbData.expenses).toHaveLength(2));
    await waitFor(() => expect(result.current.filters.category).toBe(''));

    act(() => { result.current.setFilters({ ...result.current.filters, category: 'c1' }); });
    expect(JSON.parse(localStorage.getItem('moneyPopFilters'))).toEqual({ payer: 'a', category: 'c1' });
  });

  test('a broken import file shows a message and asks nothing', async () => {
    const { result } = renderHook(() => useMoneyPop());
    await waitFor(() => expect(result.current.dbData.expenses).toHaveLength(2));

    const file = new File(['not json'], 'b.json', { type: 'application/json' });
    act(() => { result.current.handleImportData({ target: { files: [file], value: '' } }); });
    await waitFor(() => expect(result.current.toast).toContain('อ่านไฟล์ไม่ได้'));
    expect(result.current.confirmDialog).toBeNull();
  });
});
