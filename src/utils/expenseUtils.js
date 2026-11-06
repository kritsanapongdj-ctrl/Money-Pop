/**
 * Extract or resolve the installment series identifier for an expense.
 * Handles legacy fields (installmentGroupId), current fields (groupId),
 * and ID format conventions (e.g. "1776934758271-5").
 */
export const getExpenseGroupId = (exp) => {
  if (!exp) return null;
  if (exp.groupId) return String(exp.groupId);
  if (exp.installmentGroupId) return String(exp.installmentGroupId);
  
  // If paymentType is installment and id has format "prefix-number"
  if ((exp.paymentType === 'installment' || exp.installmentMonths) && typeof exp.id === 'string') {
    const parts = exp.id.split('-');
    if (parts.length === 2 && !isNaN(Number(parts[1]))) {
      return parts[0];
    }
  }
  return null;
};

/**
 * Checks whether an expense is an installment series item.
 */
export const isInstallmentExpense = (exp) => {
  if (!exp) return false;
  return exp.paymentType === 'installment' || Boolean(exp.installmentMonths) || Boolean(getExpenseGroupId(exp));
};

/**
 * Filter out an expense from the expense list.
 * If the expense is an installment, it deletes ALL installments in the series across all months,
 * preventing orphaned installments from reappearing in subsequent months.
 */
export const filterOutExpense = (expenses, targetExp) => {
  if (!Array.isArray(expenses) || !targetExp) return expenses || [];
  
  const targetGroupId = getExpenseGroupId(targetExp);
  const targetId = String(targetExp.id);
  
  return expenses.filter(item => {
    // If target belongs to an installment series
    if (targetGroupId) {
      const itemGroupId = getExpenseGroupId(item);
      if (itemGroupId && itemGroupId === targetGroupId) {
        return false;
      }
      const itemId = String(item.id);
      if (itemId === targetGroupId || itemId.startsWith(`${targetGroupId}-`)) {
        return false;
      }
    }
    
    // Direct ID match
    if (String(item.id) === targetId) {
      return false;
    }
    
    return true;
  });
};

/**
 * Compare two expense lists by id. The server only receives what changed,
 * so another device's edits are never overwritten by a stale full copy.
 */
export const diffExpenses = (prev = [], next = []) => {
  const before = new Map(prev.map((x) => [String(x.id), JSON.stringify(x)]));
  const upserts = next.filter((x) => before.get(String(x.id)) !== JSON.stringify(x));
  const kept = new Set(next.map((x) => String(x.id)));
  const deletes = prev.map((x) => String(x.id)).filter((id) => !kept.has(id));
  return { upserts, deletes };
};

/**
 * When an installment series is rebuilt by an edit, keep what was already paid
 * (status, paid month/time/payer, receipts) for the instalment that existed before.
 */
export const mergePaidState = (next, old) => {
  if (!old) return next;
  const merged = {
    ...next,
    status: old.status,
    paidMonth: old.paidMonth ?? null,
    paidAt: old.paidAt ?? null,
    paidBy: old.paidBy,
    createdAt: old.createdAt ?? next.createdAt
  };
  if (next.splitDetails) {
    merged.splitDetails = Object.fromEntries(Object.entries(next.splitDetails).map(([id, d]) => {
      const o = old.splitDetails?.[id];
      return [id, o ? { ...d, paid: o.paid, paidMonth: o.paidMonth ?? null, paidAt: o.paidAt ?? null, paidBy: o.paidBy } : d];
    }));
    merged.status = Object.values(merged.splitDetails).every((v) => v.paid) ? 'paid' : 'pending';
  }
  return merged;
};

/**
 * Split a baht amount into n shares in whole satang that add up exactly to the total
 * (the first shares take the leftover satang), so 1000 / 3 is 333.34 + 333.33 + 333.33.
 */
export const splitEvenly = (total, n) => {
  const cents = Math.round((parseFloat(total) || 0) * 100);
  const count = Math.max(1, n);
  const base = Math.floor(cents / count);
  const extra = cents - base * count;
  return Array.from({ length: count }, (_, i) => (base + (i < extra ? 1 : 0)) / 100);
};

/** "YYYY-MM" in the device's own time zone (toISOString would be UTC and a month behind in Thailand just after midnight). */
export const currentMonth = (now = new Date()) =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

/** Returns a Thai error message when an imported backup would break the app, otherwise null. */
export const validateImport = (data) => {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return 'ไฟล์ไม่ใช่ข้อมูลสำรองของ Money-Pop';
  if (!Array.isArray(data.expenses)) return 'ไม่พบรายการ expenses (ต้องเป็นรายการแบบ array)';
  if (data.expenses.some((x) => !x || typeof x !== 'object' || x.id === undefined || x.id === null)) {
    return 'มีรายการบิลที่ไม่มี id';
  }
  const bad = ['members', 'categories', 'sources'].find((k) => k in data && !Array.isArray(data[k]));
  if (bad) return `ข้อมูล ${bad} ต้องเป็นรายการแบบ array`;
  return null;
};
