import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { GAS_URL } from '../constants/theme';
import { filterOutExpense, isInstallmentExpense, diffExpenses, currentMonth, validateImport } from '../utils/expenseUtils';

const KEY_STORAGE = 'moneyPopKey';
const FILTERS_STORAGE = 'moneyPopFilters';
const SYNCED_FIELDS = ['members', 'categories', 'sources', 'savings'];

export function useMoneyPop() {
  const [dbData, setDbData] = useState({ 
    expenses: [], 
    members: [], 
    categories: [], 
    sources: [], 
    savings: { currentAmount: 0, transactions: [] } 
  });
  
  const [isLoading, setIsLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  // Month always opens on the current month; who/what you were looking at is remembered.
  const [filters, setFilters] = useState(() => {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(FILTERS_STORAGE)) || {}; } catch (e) { /* ignore */ }
    return { month: currentMonth(), payer: saved.payer || '', category: saved.category || '' };
  });
  
  const [selectedForPay, setSelectedForPay] = useState({});
  const [splitModal, setSplitModal] = useState({ open: false, expId: null, members: [], sel: [], avail: [] });
  const [partialPayModal, setPartialPayModal] = useState({ open: false, exp: null, amount: '', payerId: '' });
  const [receiptModal, setReceiptModal] = useState({ 
    open: false, 
    items: [], 
    total: 0, 
    date: null, 
    isHistory: false, 
    rawExp: [] 
  });
  
  const [currentUser, setCurrentUser] = useState(localStorage.getItem('moneyPopUser') || '');
  const [showUserModal, setShowUserModal] = useState(!localStorage.getItem('moneyPopUser'));
  const [expenseTab, setExpenseTab] = useState('pending');
  const [toast, setToast] = useState('');

  // Local writes bump writeSeq and queue behind saveChain, so a slow GET started before an edit can never
  // overwrite it and saves reach the server in order.
  const dbRef = useRef(dbData);
  const writeSeq = useRef(0);
  const pendingSaves = useRef(0);
  const saveChain = useRef(Promise.resolve());

  useEffect(() => {
    localStorage.setItem(FILTERS_STORAGE, JSON.stringify({ payer: filters.payer, category: filters.category }));
  }, [filters.payer, filters.category]);

  // A remembered member or category that no longer exists would silently hide every bill.
  const { members, categories } = dbData;
  useEffect(() => {
    setFilters((f) => {
      const payer = f.payer && members.length && !members.some((m) => String(m.id) === f.payer) ? '' : f.payer;
      const category = f.category && categories.length && !categories.some((c) => String(c.id) === f.category) ? '' : f.category;
      return payer === f.payer && category === f.category ? f : { ...f, payer, category };
    });
  }, [members, categories]);

  const showToast = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3000);
  }, []);

  // In-app replacement for window.confirm: callers describe what to ask and what to do on "yes".
  const [confirmDialog, setConfirmDialog] = useState(null);
  const askConfirm = (message, onYes, confirmLabel) => setConfirmDialog({ message, onYes, confirmLabel });
  const answerConfirm = (ok) => {
    const d = confirmDialog;
    setConfirmDialog(null);
    if (ok && d) d.onYes();
  };

  const fetchData = useCallback(async (silent = false, retried = false) => {
    if (!silent) setIsLoading(true);
    if (!GAS_URL) return;
    if (silent && pendingSaves.current > 0) return;
    const seq = writeSeq.current;
    try {
      if (!silent) setIsSyncing(true);
      const key = localStorage.getItem(KEY_STORAGE) || '';
      const res = await fetch(`${GAS_URL}?t=${Date.now()}&key=${encodeURIComponent(key)}`);
      const data = await res.json();
      if (data && data.error === 'unauthorized') {
        const entered = !silent && !retried && window.prompt('กรุณากรอกรหัสครอบครัวเพื่อเข้าใช้งาน');
        if (entered) {
          localStorage.setItem(KEY_STORAGE, entered.trim());
          return fetchData(silent, true);
        }
        throw new Error('unauthorized');
      }
      if (seq !== writeSeq.current || pendingSaves.current > 0) return;
      if (data && (
        (data.members && data.members.length > 0) || 
        (data.expenses && data.expenses.length > 0) || 
        (data.categories && data.categories.length > 0)
      )) {
        dbRef.current = { ...dbRef.current, ...data };
        setDbData(dbRef.current);
        localStorage.setItem("moneyPopDB", JSON.stringify(data));
      } else {
        const local = localStorage.getItem("moneyPopDB");
        if (local) {
          try {
            const parsed = JSON.parse(local);
            if (parsed && (parsed.members?.length > 0 || parsed.expenses?.length > 0)) {
              setDbData(parsed);
            }
          } catch (err) {}
        }
      }
    } catch (e) {
      const local = localStorage.getItem("moneyPopDB");
      if (local) {
        try {
          setDbData(JSON.parse(local));
        } catch (err) {}
      }
    } finally {
      if (!silent) setIsLoading(false);
      setIsSyncing(pendingSaves.current > 0);
    }
  }, []);

  useEffect(() => {
    fetchData();
    const onFocus = () => fetchData(true);
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [fetchData]);

  const updateDB = (newDataFields) => {
    const prev = dbRef.current;
    const updated = { ...prev, ...newDataFields };
    if (!Array.isArray(updated.expenses)) updated.expenses = prev.expenses;
    const seen = new Set();
    updated.expenses = updated.expenses.filter((x) => !seen.has(String(x.id)) && seen.add(String(x.id)));
    dbRef.current = updated;
    writeSeq.current += 1;
    setDbData(updated);
    localStorage.setItem("moneyPopDB", JSON.stringify(updated));

    if (!GAS_URL) return;
    // Send only what changed so another device's edits are never overwritten
    const fields = {};
    SYNCED_FIELDS.forEach((k) => {
      if (JSON.stringify(updated[k]) !== JSON.stringify(prev[k])) fields[k] = updated[k];
    });
    const expenses = diffExpenses(prev.expenses, updated.expenses);
    if (!Object.keys(fields).length && !expenses.upserts.length && !expenses.deletes.length) return;

    pendingSaves.current += 1;
    setIsSyncing(true);
    const body = JSON.stringify({ op: 'patch', key: localStorage.getItem(KEY_STORAGE) || '', fields, expenses });
    saveChain.current = saveChain.current.then(async () => {
      try {
        const res = await fetch(GAS_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body
        });
        const result = await res.json();
        if (!result.success) throw new Error(result.error || 'save failed');
      } catch (e) {
        console.error("Failed to sync to GAS:", e);
        showToast("⚠️ บันทึกขึ้นเซิร์ฟเวอร์ไม่สำเร็จ ข้อมูลอาจย้อนกลับเมื่อรีเฟรช");
      } finally {
        pendingSaves.current -= 1;
        setIsSyncing(pendingSaves.current > 0);
      }
    });
  };

  /**
   * Delete an expense permanently from the database.
   * If it is an installment bill, purge all installments in the series across all months.
   */
  const deleteExpense = (exp) => {
    if (!exp) return;
    const isInst = isInstallmentExpense(exp);
    const confirmMsg = isInst
      ? `คุณต้องการลบรายการผ่อนชำระ "${exp.title}" ทั้งหมดใช่หรือไม่?\n(ระบบจะลบทุกงวด ทุกเดือนออกจากฐานข้อมูลอย่างถาวร)`
      : `คุณต้องการลบรายการ "${exp.title}" ออกจากฐานข้อมูลใช่หรือไม่?`;

    askConfirm(confirmMsg, () => {
      const newExpenses = filterOutExpense(dbRef.current.expenses, exp);
      updateDB({ expenses: newExpenses });
      showToast(`ลบรายการ "${exp.title}" ออกจากฐานข้อมูลเรียบร้อยแล้ว`);
    }, 'ลบเลย');
  };

  // Filtered expenses based on month, payer, category, and rollover
  const filteredExps = useMemo(() => {
    return dbData.expenses.filter((exp) => {
      if (filters.category && String(exp.categoryId) !== String(filters.category)) return false;
      if (filters.payer && (exp.payerType === 'single' ? String(exp.payerId) !== String(filters.payer) : !exp.splitDetails?.[filters.payer])) return false;

      if (!filters.month || exp.month === filters.month) return true;
      if (exp.month < filters.month) {
        if (exp.payerType === 'single') {
          const pMonth = (exp.status === 'paid' && !exp.paidMonth) ? exp.month : exp.paidMonth;
          return !pMonth || pMonth >= filters.month;
        } else if (exp.splitDetails) {
          return Object.values(exp.splitDetails).some((d) => {
            const pMonth = (d.paid && !d.paidMonth) ? exp.month : d.paidMonth;
            return !pMonth || pMonth >= filters.month;
          });
        }
      }
      return false;
    });
  }, [dbData.expenses, filters]);

  // Historical receipts grouping by paid timestamp
  const receiptHistory = useMemo(() => {
    const receipts = {};
    dbData.expenses.forEach((e) => {
      if (e.payerType === 'single' && e.status === 'paid' && e.paidAt) {
        if (!receipts[e.paidAt]) {
          receipts[e.paidAt] = { date: e.paidAt, items: [], total: 0, by: e.paidBy, rawExp: [] };
        }
        receipts[e.paidAt].items.push({ title: e.title, amount: parseFloat(e.totalAmount) || 0 });
        receipts[e.paidAt].total += parseFloat(e.totalAmount) || 0;
        receipts[e.paidAt].rawExp.push({ id: e.id, type: 'single' });
        if (!receipts[e.paidAt].by && e.paidBy) receipts[e.paidAt].by = e.paidBy;
      } else if (e.payerType === 'split' && e.splitDetails) {
        Object.entries(e.splitDetails).forEach(([id, d]) => {
          if (d.paid && d.paidAt) {
            if (!receipts[d.paidAt]) {
              receipts[d.paidAt] = { date: d.paidAt, items: [], total: 0, by: d.paidBy, rawExp: [] };
            }
            const mName = dbData.members.find((m) => String(m.id) === String(id))?.name || '';
            receipts[d.paidAt].items.push({ title: `${e.title} (${mName})`, amount: parseFloat(d.amount) || 0 });
            receipts[d.paidAt].total += parseFloat(d.amount) || 0;
            receipts[d.paidAt].rawExp.push({ id: e.id, type: 'split', splitId: id });
            if (!receipts[d.paidAt].by && d.paidBy) receipts[d.paidAt].by = d.paidBy;
          }
        });
      }
    });
    return Object.values(receipts).sort((a, b) => b.date - a.date);
  }, [dbData.expenses, dbData.members]);

  const togglePay = (exp) => {
    if (selectedForPay[exp.id]) {
      const n = { ...selectedForPay };
      delete n[exp.id];
      setSelectedForPay(n);
    } else {
      if (exp.payerType === 'single') {
        setSelectedForPay({ ...selectedForPay, [exp.id]: { amount: parseFloat(exp.totalAmount) || 0, type: 'single' } });
      } else if (exp.splitDetails) {
        if (filters.payer) {
          if (!exp.splitDetails[filters.payer]?.paid) {
            setSelectedForPay({
              ...selectedForPay,
              [exp.id]: { amount: parseFloat(exp.splitDetails[filters.payer].amount) || 0, type: 'split', ids: [filters.payer] }
            });
          }
        } else {
          const unpaid = Object.keys(exp.splitDetails).filter((id) => !exp.splitDetails[id].paid);
          if (unpaid.length > 0) {
            setSplitModal({ open: true, expId: exp.id, exp, sel: unpaid.length === 1 ? unpaid : [], avail: unpaid });
          }
        }
      }
    }
  };

  const confirmSplitPay = () => {
    if (!splitModal.sel || splitModal.sel.length === 0) return;
    const amt = splitModal.sel.reduce(
      (sum, id) => sum + (parseFloat(splitModal.exp.splitDetails[id].amount) || 0),
      0
    );
    setSelectedForPay({
      ...selectedForPay,
      [splitModal.expId]: { amount: amt, type: 'split', ids: splitModal.sel }
    });
    setSplitModal({ open: false, expId: null, members: [], sel: [], avail: [] });
  };

  const bulkPay = () => {
    if (!currentUser) return showToast("⚠️ กรุณาเลือกชื่อ 'ผู้ทำรายการ' ก่อนทำรายการ");
    const pMonth = filters.month || currentMonth();
    const pAt = Date.now();
    const paidItems = [];
    let totalPaid = 0;

    const newExps = dbData.expenses.map((e) => {
      if (!selectedForPay[e.id]) return e;
      const pd = selectedForPay[e.id];
      const ne = { ...e };

      let itemTitle = ne.title;
      if (pd.type === 'single') {
        ne.status = 'paid';
        ne.paidMonth = pMonth;
        ne.paidAt = pAt;
        ne.paidBy = currentUser;
      } else {
        const ns = { ...ne.splitDetails };
        const payerNames = pd.ids.map((id) => dbData.members.find((m) => String(m.id) === String(id))?.name).join(', ');
        itemTitle = `${ne.title} (${payerNames})`;
        pd.ids.forEach((id) => {
          if (ns[id]) {
            ns[id].paid = true;
            ns[id].paidMonth = pMonth;
            ns[id].paidAt = pAt;
            ns[id].paidBy = currentUser;
          }
        });
        ne.splitDetails = ns;
        ne.status = Object.values(ns).every((v) => v.paid) ? 'paid' : 'pending';
      }
      paidItems.push({ title: itemTitle, amount: pd.amount });
      totalPaid += pd.amount;
      return ne;
    });

    updateDB({ expenses: newExps });
    setSelectedForPay({});
    setReceiptModal({ open: true, items: paidItems, total: totalPaid, date: pAt, isHistory: false });
  };

  const handleUndoPay = (exp) => {
    if (!currentUser) return showToast("⚠️ กรุณาเลือกชื่อ 'ผู้ทำรายการ' ก่อนทำรายการ");
    askConfirm("คุณต้องการยกเลิกการชำระเงินสำหรับรายการนี้ใช่หรือไม่? (เปลี่ยนกลับเป็น รอชำระ)", () => undoPay(exp), 'ยกเลิกการชำระ');
  };

  const undoPay = (exp) => {
    const ne = { ...exp };
    if (ne.payerType === 'single') {
      ne.status = 'pending';
      ne.paidMonth = null;
      ne.paidAt = null;
      ne.paidBy = null;
    } else {
      const ns = { ...ne.splitDetails };
      if (filters.payer) {
        if (ns[filters.payer]) {
          ns[filters.payer].paid = false;
          ns[filters.payer].paidMonth = null;
          ns[filters.payer].paidAt = null;
          ns[filters.payer].paidBy = null;
        }
      } else {
        Object.keys(ns).forEach((id) => {
          ns[id].paid = false;
          ns[id].paidMonth = null;
          ns[id].paidAt = null;
          ns[id].paidBy = null;
        });
      }
      ne.splitDetails = ns;
      ne.status = Object.values(ns).every((v) => v.paid) ? 'paid' : 'pending';
    }
    updateDB({ expenses: dbRef.current.expenses.map((x) => String(x.id) === String(ne.id) ? ne : x) });
    showToast("ยกเลิกการชำระเงินแล้ว");
  };

  const handleUndoReceipt = (receipt) => {
    if (!currentUser) return showToast("⚠️ กรุณาเลือกชื่อ 'ผู้ทำรายการ' ก่อน");
    askConfirm("คุณต้องการยกเลิกใบเสร็จนี้ และเปลี่ยนบิลทั้งหมดกลับไปเป็น 'รอชำระ' ใช่หรือไม่?", () => undoReceipt(receipt), 'ยกเลิกสลิป');
  };

  const undoReceipt = (receipt) => {
    const newExps = dbRef.current.expenses.map((e) => {
      const ne = { ...e };
      const match = (receipt.rawExp || []).filter((re) => String(re.id) === String(e.id));
      if (match.length > 0) {
        match.forEach((m) => {
          if (m.type === 'single') {
            ne.status = 'pending';
            ne.paidMonth = null;
            ne.paidAt = null;
            ne.paidBy = null;
          } else if (m.type === 'split') {
            const ns = { ...ne.splitDetails };
            if (ns[m.splitId]) {
              ns[m.splitId].paid = false;
              ns[m.splitId].paidMonth = null;
              ns[m.splitId].paidAt = null;
              ns[m.splitId].paidBy = null;
            }
            ne.splitDetails = ns;
            ne.status = Object.values(ns).every((v) => v.paid) ? 'paid' : 'pending';
          }
        });
      }
      return ne;
    });
    updateDB({ expenses: newExps });
    setReceiptModal({ open: false, items: [], total: 0, date: null });
    showToast("ยกเลิกใบเสร็จเรียบร้อย");
  };

  const confirmPartialPay = (e) => {
    e.preventDefault();
    if (!currentUser) return showToast("⚠️ กรุณาเลือกชื่อ 'ผู้ทำรายการ' ก่อนทำรายการ");
    const { exp, amount, payerId } = partialPayModal;
    const splitAmount = parseFloat(amount);
    if (!splitAmount || splitAmount <= 0) return showToast('⚠️ ยอดเงินไม่ถูกต้อง');

    let originalAmount = 0;
    if (exp.payerType === 'single') {
      originalAmount = parseFloat(exp.totalAmount);
    } else {
      originalAmount = parseFloat(exp.splitDetails?.[payerId]?.amount) || 0;
    }

    const pMonth = filters.month || currentMonth();
    const pAt = Date.now();

    if (splitAmount >= originalAmount) {
      const ne = { ...exp };
      if (ne.payerType === 'single') {
        ne.status = 'paid';
        ne.paidMonth = pMonth;
        ne.paidAt = pAt;
        ne.paidBy = currentUser;
      } else {
        const ns = { ...ne.splitDetails };
        ns[payerId] = { ...ns[payerId], paid: true, paidMonth: pMonth, paidAt: pAt, paidBy: currentUser };
        ne.splitDetails = ns;
        ne.status = Object.values(ns).every((v) => v.paid) ? 'paid' : 'pending';
      }
      updateDB({ expenses: dbData.expenses.map((x) => String(x.id) === String(ne.id) ? ne : x) });
    } else {
      const bill1 = { ...exp, updatedAt: Date.now() };
      const bill2 = { 
        ...exp, 
        id: Date.now().toString() + '-rem', 
        createdAt: Date.now(), 
        updatedAt: Date.now(), 
        title: exp.title + ' (ยอดคงเหลือ)' 
      };
      // The remainder is its own bill: keeping the series fields would make deleting it wipe the whole instalment series
      ['groupId', 'installmentGroupId', 'installmentMonths', 'currentInstallment', 'fullTotalAmount', 'isMonthlyAmount']
        .forEach((k) => delete bill2[k]);
      bill2.paymentType = 'normal';

      if (exp.payerType === 'single') {
        bill1.totalAmount = splitAmount;
        bill1.status = 'paid';
        bill1.paidMonth = pMonth;
        bill1.paidAt = pAt;
        bill1.paidBy = currentUser;
        
        bill2.totalAmount = originalAmount - splitAmount;
        bill2.status = 'pending';
        bill2.paidMonth = null;
        bill2.paidAt = null;
      } else {
        const b1Split = {};
        const b2Split = {};
        Object.keys(exp.splitDetails).forEach((id) => {
          if (String(id) === String(payerId)) {
            b1Split[id] = { ...exp.splitDetails[id], amount: splitAmount, paid: true, paidMonth: pMonth, paidAt: pAt, paidBy: currentUser };
            b2Split[id] = { ...exp.splitDetails[id], amount: originalAmount - splitAmount, paid: false, paidMonth: null, paidAt: null };
          } else {
            b1Split[id] = { ...exp.splitDetails[id], amount: 0, paid: true, paidMonth: pMonth, paidAt: pAt, paidBy: currentUser };
            b2Split[id] = { ...exp.splitDetails[id] };
          }
        });
        bill1.splitDetails = b1Split;
        bill1.status = 'paid';
        bill2.splitDetails = b2Split;
        bill2.status = 'pending';
      }
      updateDB({ expenses: [...dbData.expenses.filter((x) => String(x.id) !== String(exp.id)), bill1, bill2] });
    }

    setPartialPayModal({ open: false, exp: null, amount: '', payerId: '' });
    setReceiptModal({ 
      open: true, 
      items: [{ title: `${exp.title} (แบ่งจ่าย)`, amount: splitAmount }], 
      total: splitAmount, 
      date: pAt, 
      isHistory: false 
    });
  };

  const downloadBackup = (data, prefix) => {
    const dataBlob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(dataBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${prefix}_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportData = () => {
    downloadBackup(dbRef.current, 'MoneyPop_Backup');
    showToast("ดาวน์โหลดข้อมูล Backup สำเร็จ");
  };

  const handleImportData = (event) => {
    const file = event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const importedData = JSON.parse(e.target.result);
        const problem = validateImport(importedData);
        if (problem) {
          showToast(`⚠️ นำเข้าไม่ได้: ${problem} (ใช้ไฟล์ JSON ที่ได้จากการ Backup ของ Money-Pop)`);
          return;
        }
        askConfirm("คุณต้องการนำเข้าข้อมูลนี้มาแทนที่ข้อมูลปัจจุบันใช่หรือไม่? ระบบจะดาวน์โหลดไฟล์สำรองของข้อมูลปัจจุบันให้ก่อน", () => {
          downloadBackup(dbRef.current, 'MoneyPop_BeforeImport');
          updateDB(importedData);
          showToast("นำเข้าข้อมูลและอัปเดตระบบสำเร็จ");
        }, 'นำเข้าแทนที่');
      } catch (err) {
        showToast("⚠️ อ่านไฟล์ไม่ได้: " + err.message);
      }
    };
    reader.readAsText(file);
    event.target.value = null;
  };

  const handleSelectUser = (userId) => {
    setCurrentUser(String(userId));
    localStorage.setItem('moneyPopUser', String(userId));
    setShowUserModal(false);
  };

  return {
    dbData,
    isLoading,
    isSyncing,
    filters,
    setFilters,
    filteredExps,
    expenseTab,
    setExpenseTab,
    selectedForPay,
    splitModal,
    setSplitModal,
    partialPayModal,
    setPartialPayModal,
    receiptModal,
    setReceiptModal,
    receiptHistory,
    currentUser,
    showUserModal,
    setShowUserModal,
    toast,
    showToast,
    confirmDialog,
    answerConfirm,
    fetchData,
    updateDB,
    deleteExpense,
    togglePay,
    confirmSplitPay,
    bulkPay,
    handleUndoPay,
    handleUndoReceipt,
    confirmPartialPay,
    handleExportData,
    handleImportData,
    handleSelectUser
  };
}
