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
    window.confirm = jest.fn(() => true);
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
    expect(result.current.dbData.expenses.map((e) => e.id)).toEqual(['1']);

    await act(async () => {
      staleGet.resolve(jsonRes(seed));
      await pendingFetch;
    });

    expect(result.current.dbData.expenses.map((e) => e.id)).toEqual(['1']);
  });

  test('saves are sent one at a time in order', async () => {
    const posts = [];
    const firstPost = deferred();
    global.fetch = jest.fn((url, opts) => {
      if (opts && opts.method === 'POST') {
        posts.push(JSON.parse(opts.body).expenses.length);
        return posts.length === 1 ? firstPost.promise : Promise.resolve(jsonRes({ success: true }));
      }
      return Promise.resolve(jsonRes(seed));
    });

    const { result } = renderHook(() => useMoneyPop());
    await waitFor(() => expect(result.current.dbData.expenses).toHaveLength(2));

    act(() => { result.current.deleteExpense(seed.expenses[1]); });
    act(() => { result.current.deleteExpense(seed.expenses[0]); });
    await waitFor(() => expect(posts).toEqual([1]));

    await act(async () => { firstPost.resolve(jsonRes({ success: true })); });
    await waitFor(() => expect(posts).toEqual([1, 0]));
  });
});
