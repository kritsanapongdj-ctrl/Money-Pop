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

const num = (n) => (parseFloat(n) || 0).toLocaleString('th-TH', { maximumFractionDigits: 2 });

const addMonths = (ym, n) => {
  const [y, m] = ym.split('-').map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
};

/**
 * Plain-Thai lines that answer "why is this bill like this?" using only what is already stored.
 */
export const explainExpense = (exp, { members = [], expenses = [] } = {}) => {
  if (!exp) return [];
  const name = (id) => members.find((m) => String(m.id) === String(id))?.name || 'ไม่ระบุ';
  const lines = [];

  if (isInstallmentExpense(exp) && exp.installmentMonths) {
    const n = parseInt(exp.installmentMonths, 10);
    const i = parseInt(exp.currentInstallment, 10) || 1;
    const monthly = parseFloat(exp.totalAmount) || 0;
    const full = parseFloat(exp.fullTotalAmount) || monthly * n;
    lines.push(`ยอดเต็ม ${num(full)} ÷ ${n} งวด = ${num(monthly)}/งวด`);
    lines.push(`งวดที่ ${i} จาก ${n}${exp.month ? ` · งวดสุดท้ายเดือน ${addMonths(exp.month, n - i)}` : ''}`);
    const gid = getExpenseGroupId(exp);
    const left = expenses.filter((x) => getExpenseGroupId(x) === gid && x.status !== 'paid');
    if (left.length) {
      lines.push(`ยังไม่จ่ายอีก ${left.length} งวด รวม ${num(left.reduce((s, x) => s + (parseFloat(x.totalAmount) || 0), 0))}`);
    }
  }

  if (exp.payerType === 'split' && exp.splitDetails) {
    const parts = Object.entries(exp.splitDetails).map(([id, d]) => `${name(id)} ${num(d.amount)}`);
    lines.push(`หาร ${parts.length} คน: ${parts.join(' · ')}`);
  } else {
    lines.push(`ผู้จ่าย: ${name(exp.payerId)} (จ่ายคนเดียว)`);
  }

  lines.push(exp.note ? `เหตุผล: ${exp.note}` : 'ยังไม่ได้จดเหตุผล — กดแก้ไขเพื่อเพิ่มโน้ต');
  return lines;
};
