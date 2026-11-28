import { renderHook, act, waitFor } from '@testing-library/react';
import { useMoneyPop } from './useMoneyPop';

const seed = {
  members: [{ id: 'a', name: 'A' }],
  categories: [],
  sources: [],
  expenses: [
    { id: '1', title: 'keep', month: '2026-11', totalAmount: 10, payerType: 'single', status: 'pending' },
    { id: '2', title: 'gone', month: '2026-11', totalAmount: 20, payerType: 'single', status: 'pending' }
  ]
};

const jsonRes = (body) => ({ json: () => Promise.resolve(body) });
const deferred = () => {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
};

describe('useMoneyPop sync', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  test('a GET that was in flight during a delete does not bring the item back', async () => {
    const staleGet = deferred();
    let getCount = 0;
    global.fetch = jest.fn((url, opts) => {
      if (opts && opts.method === 'POST') return Promise.resolve(jsonRes({ success: true }));
      getCount += 1;
      return getCount === 1 ? Promise.resolve(jsonRes(seed)) : staleGet.promise;
    });

    const { result } = renderHook(() => useMoneyPop());
    await waitFor(() => expect(result.current.dbData.expenses).toHaveLength(2));

    let pendingFetch;
    act(() => { pendingFetch = result.current.fetchData(true); });
    act(() => { result.current.deleteExpense(seed.expenses[1]); });
    act(() => { result.current.answerConfirm(true); });
    expect(result.current.dbData.expenses.map((e) => e.id)).toEqual(['1']);

    await act(async () => {
      staleGet.resolve(jsonRes(seed));
      await pendingFetch;
    });

    expect(result.current.dbData.expenses.map((e) => e.id)).toEqual(['1']);
  });

  test('saves are sent one at a time in order, carrying only the changed ids', async () => {
    const posts = [];
    const firstPost = deferred();
    global.fetch = jest.fn((url, opts) => {
      if (opts && opts.method === 'POST') {
        posts.push(JSON.parse(opts.body).expenses.deletes);
        return posts.length === 1 ? firstPost.promise : Promise.resolve(jsonRes({ success: true }));
      }
      return Promise.resolve(jsonRes(seed));
    });

    const { result } = renderHook(() => useMoneyPop());
    await waitFor(() => expect(result.current.dbData.expenses).toHaveLength(2));

    act(() => { result.current.deleteExpense(seed.expenses[1]); });
    act(() => { result.current.answerConfirm(true); });
    act(() => { result.current.deleteExpense(seed.expenses[0]); });
    act(() => { result.current.answerConfirm(true); });
    await waitFor(() => expect(posts).toEqual([['2']]));

    await act(async () => { firstPost.resolve(jsonRes({ success: true })); });
    await waitFor(() => expect(posts).toEqual([['2'], ['1']]));
  });

  test('a save sends only what changed, with the access key', async () => {
    localStorage.setItem('moneyPopKey', 'secret');
    let sent;
    global.fetch = jest.fn((url, opts) => {
      if (opts && opts.method === 'POST') {
        sent = JSON.parse(opts.body);
        return Promise.resolve(jsonRes({ success: true }));
      }
      return Promise.resolve(jsonRes(seed));
    });

    const { result } = renderHook(() => useMoneyPop());
    await waitFor(() => expect(result.current.dbData.expenses).toHaveLength(2));
    act(() => { result.current.deleteExpense(seed.expenses[1]); });
    act(() => { result.current.answerConfirm(true); });
    await waitFor(() => expect(sent).toBeDefined());

    expect(sent.key).toBe('secret');
    expect(sent.op).toBe('patch');
    expect(sent.expenses).toEqual({ upserts: [], deletes: ['2'] });
    expect(sent.fields).toEqual({});
  });

  test('deleting the remainder of a part-paid instalment keeps the series', async () => {
    localStorage.setItem('moneyPopUser', 'a');
    const series = ['1', '2'].map((n) => ({
      id: 'g1-' + n, groupId: 'g1', installmentGroupId: 'g1', paymentType: 'installment',
      installmentMonths: 2, currentInstallment: Number(n), title: 'phone', month: '2026-1' + n,
      totalAmount: 500, payerType: 'single', payerId: 'a', status: 'pending'
    }));
    global.fetch = jest.fn((url, opts) => (
      opts && opts.method === 'POST'
        ? Promise.resolve(jsonRes({ success: true }))
        : Promise.resolve(jsonRes({ ...seed, expenses: series }))
    ));

    const { result } = renderHook(() => useMoneyPop());
    await waitFor(() => expect(result.current.dbData.expenses).toHaveLength(2));

    act(() => { result.current.setPartialPayModal({ open: true, exp: series[0], amount: '100', payerId: '' }); });
    act(() => { result.current.confirmPartialPay({ preventDefault() {} }); });
    const remainder = result.current.dbData.expenses.find((e) => e.id.endsWith('-rem'));
    expect(remainder.groupId).toBeUndefined();
    expect(remainder.paymentType).toBe('normal');

    act(() => { result.current.deleteExpense(remainder); });
    act(() => { result.current.answerConfirm(true); });
    expect(result.current.dbData.expenses.map((e) => e.id).sort()).toEqual(['g1-1', 'g1-2']);
  });

  test('answering no to the delete question keeps the bill and saves nothing', async () => {
    const posts = [];
    global.fetch = jest.fn((url, opts) => {
      if (opts && opts.method === 'POST') posts.push(opts.body);
      return Promise.resolve(jsonRes(seed));
    });
    const { result } = renderHook(() => useMoneyPop());
    await waitFor(() => expect(result.current.dbData.expenses).toHaveLength(2));

    act(() => { result.current.deleteExpense(seed.expenses[0]); });
    expect(result.current.confirmDialog.message).toContain('keep');
    act(() => { result.current.answerConfirm(false); });

    expect(result.current.confirmDialog).toBeNull();
    expect(result.current.dbData.expenses).toHaveLength(2);
    expect(posts).toHaveLength(0);
  });

  test('remembers the payer and category filters but always opens on the current month', async () => {
    localStorage.setItem('moneyPopFilters', JSON.stringify({ payer: 'a', category: 'gone' }));
    global.fetch = jest.fn(() => Promise.resolve(jsonRes({ ...seed, categories: [{ id: 'c1', name: 'food' }] })));

    const { result } = renderHook(() => useMoneyPop());
    expect(result.current.filters.payer).toBe('a');
    expect(result.current.filters.month).toMatch(/^\d{4}-\d{2}$/);
    await waitFor(() => expect(result.current.dbData.expenses).toHaveLength(2));
    // 'gone' is not a category any more, so it is dropped instead of hiding every bill
    await waitFor(() => expect(result.current.filters.category).toBe(''));

    act(() => { result.current.setFilters({ ...result.current.filters, category: 'c1' }); });
    expect(JSON.parse(localStorage.getItem('moneyPopFilters'))).toEqual({ payer: 'a', category: 'c1' });
  });

  test('an old unpaid bill rolls over into later months', async () => {
    const old = { id: 'old', title: 'old debt', month: '2026-03', totalAmount: 5, payerType: 'single', payerId: 'a', status: 'pending' };
    const paid = { ...old, id: 'paid', status: 'paid', paidMonth: '2026-03' };
    global.fetch = jest.fn(() => Promise.resolve(jsonRes({ ...seed, expenses: [old, paid] })));

    const { result } = renderHook(() => useMoneyPop());
    await waitFor(() => expect(result.current.dbData.expenses).toHaveLength(2));
    act(() => { result.current.setFilters({ month: '2026-11', payer: '', category: '' }); });

    expect(result.current.filteredExps.map((e) => e.id)).toEqual(['old']);
  });

  describe('importing a backup', () => {
    const importFile = (text) => {
      const file = new File([text], 'backup.json', { type: 'application/json' });
      return { target: { files: [file], value: '' } };
    };

    beforeEach(() => {
        URL.createObjectURL = jest.fn(() => 'blob:x');
      URL.revokeObjectURL = jest.fn();
      jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    });
    afterEach(() => jest.restoreAllMocks());

    test('a broken file is refused and nothing is saved', async () => {
      const posts = [];
      global.fetch = jest.fn((url, opts) => {
        if (opts && opts.method === 'POST') posts.push(opts.body);
        return Promise.resolve(jsonRes(seed));
      });
      const { result } = renderHook(() => useMoneyPop());
      await waitFor(() => expect(result.current.dbData.expenses).toHaveLength(2));

      act(() => { result.current.handleImportData(importFile('{"expenses": null}')); });
      await waitFor(() => expect(result.current.toast).toContain('นำเข้าไม่ได้'));

      expect(result.current.confirmDialog).toBeNull();
      expect(posts).toHaveLength(0);
      expect(result.current.dbData.expenses).toHaveLength(2);
    });

    test('a good file downloads a backup of the current data first, then replaces it', async () => {
      global.fetch = jest.fn((url, opts) => Promise.resolve(jsonRes(opts && opts.method === 'POST' ? { success: true } : seed)));
      const { result } = renderHook(() => useMoneyPop());
      await waitFor(() => expect(result.current.dbData.expenses).toHaveLength(2));

      const incoming = { ...seed, expenses: [{ id: '7', title: 'imported', month: '2026-11', totalAmount: 1, payerType: 'single', status: 'pending' }] };
      act(() => { result.current.handleImportData(importFile(JSON.stringify(incoming))); });
      await waitFor(() => expect(result.current.confirmDialog).not.toBeNull());
      act(() => { result.current.answerConfirm(true); });
      await waitFor(() => expect(result.current.dbData.expenses.map((e) => e.id)).toEqual(['7']));

      expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);
    });
  });
});
