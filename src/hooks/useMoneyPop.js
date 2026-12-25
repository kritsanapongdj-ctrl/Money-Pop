import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { GAS_URL } from '../constants/theme';
import { onSnapshot, setDoc, deleteDoc, writeBatch } from 'firebase/firestore';
import { isFirebaseEnabled, ensureAuth, expensesCol, expenseDoc, metaDoc, db as firestoreDb } from '../utils/firebase';
import { filterOutExpense, isInstallmentExpense } from '../utils/expenseUtils';

const FILTERS_STORAGE = 'moneyPopFilters';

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
    return { month: new Date().toISOString().slice(0, 7), payer: saved.payer || '', category: saved.category || '' };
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

  // In-app replacement for window.confirm: callers describe what to ask and what to do on "yes".
  const [confirmDialog, setConfirmDialog] = useState(null);
  const askConfirm = (message, onYes, confirmLabel) => setConfirmDialog({ message, onYes, confirmLabel });
  const answerConfirm = (ok) => {
    const d = confirmDialog;
    setConfirmDialog(null);
    if (ok && d) d.onYes();
  };

  const showToast = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3000);
  }, []);

  const fetchData = useCallback(async (silent = false) => {
    if (isFirebaseEnabled) return;
    if (!silent) setIsLoading(true);
    if (!GAS_URL) return;
    try {
      if (!silent) setIsSyncing(true);
      const res = await fetch(`${GAS_URL}?t=${Date.now()}`);
      const data = await res.json();
      if (data && (
        (data.members && data.members.length > 0) || 
        (data.expenses && data.expenses.length > 0) || 
        (data.categories && data.categories.length > 0)
      )) {
        setDbData((prev) => ({ ...prev, ...data }));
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
      setIsSyncing(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
    const onFocus = () => fetchData(true);
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [fetchData]);

  // JSON of each expense as last seen in Firestore (id -> string). Used to detect changes
  // without depending on objects that UI code may have mutated in place.
  const syncedRef = useRef({ expenses: new Map(), meta: {} });

  // Firestore realtime sync (one document per expense + one meta document)
  useEffect(() => {
    if (!isFirebaseEnabled) return undefined;
    let unsubs = [];
    let cancelled = false;
    const latest = { expenses: null, meta: null };
    const META_KEYS = ['members', 'categories', 'sources', 'savings'];

    const push = () => {
      if (latest.expenses === null || latest.meta === null) return;
      setDbData((prev) => ({ ...prev, ...latest.meta, expenses: latest.expenses }));
      setIsLoading(false);
    };

    // One-time import of legacy data. Meta and expenses are seeded independently,
    // so a partial/failed earlier import can be repaired on the next load.
    // Sources: the Google Apps Script backend first, then this device's cached copy.
    let seeding = false;
    const loadLegacy = async () => {
      let data = null;
      if (GAS_URL) {
        try {
          const res = await fetch(`${GAS_URL}?t=${Date.now()}`);
          data = await res.json();
        } catch (err) {
          console.error('Legacy fetch failed:', err);
        }
      }
      if (!data || !data.expenses || data.expenses.length === 0) {
        try {
          const local = JSON.parse(localStorage.getItem('moneyPopDB') || 'null');
          if (local && local.expenses && local.expenses.length > 0) data = local;
        } catch (err) { /* ignore */ }
      }
      return data;
    };

    const seedLegacy = async ({ needMeta, needExpenses }) => {
      if (seeding) return;
      seeding = true;
      try {
        const data = await loadLegacy();
        if (!data) return;
        if (needMeta) {
          const meta = {};
          META_KEYS.forEach((k) => { if (data[k] !== undefined) meta[k] = data[k]; });
          await setDoc(metaDoc(), meta, { merge: true });
        }
        if (needExpenses && data.expenses && data.expenses.length > 0) {
          for (let i = 0; i < data.expenses.length; i += 400) {
            const batch = writeBatch(firestoreDb);
            data.expenses.slice(i, i + 400).forEach((e) => {
              batch.set(expenseDoc(e.id), JSON.parse(JSON.stringify(e)));
            });
            await batch.commit();
          }
          console.info(`Imported ${data.expenses.length} expenses into Firestore`);
        }
      } catch (err) {
        console.error('Legacy import failed:', err);
      } finally {
        seeding = false;
      }
    };

    ensureAuth().then(() => {
      if (cancelled) return;
      unsubs.push(onSnapshot(expensesCol(), (snap) => {
        latest.expenses = snap.docs.map((d) => d.data());
        syncedRef.current.expenses = new Map(latest.expenses.map((e) => [String(e.id), JSON.stringify(e)]));
        if (snap.empty && !snap.metadata.fromCache) seedLegacy({ needMeta: false, needExpenses: true });
        push();
      }, (err) => console.error('expenses listener:', err)));
      unsubs.push(onSnapshot(metaDoc(), (snap) => {
        if (!snap.exists() && !snap.metadata.fromCache) seedLegacy({ needMeta: true, needExpenses: false });
        latest.meta = snap.exists() ? snap.data() : {};
        syncedRef.current.meta = Object.fromEntries(Object.entries(latest.meta).map(([k, v]) => [k, JSON.stringify(v)]));
        push();
      }, (err) => console.error('meta listener:', err)));
    }).catch((err) => {
      console.error('Firebase auth failed:', err);
      setIsLoading(false);
    });

    return () => { cancelled = true; unsubs.forEach((u) => u()); };
  }, []);

  const updateDBFirestore = async (updated) => {
    setIsSyncing(true);
    try {
      await ensureAuth();
      const ops = [];
      const synced = syncedRef.current;
      const newIds = new Set();
      updated.expenses.forEach((e) => {
        const id = String(e.id);
        newIds.add(id);
        const json = JSON.stringify(e);
        if (synced.expenses.get(id) !== json) {
          synced.expenses.set(id, json);
          ops.push(setDoc(expenseDoc(id), e));
        }
      });
      Array.from(synced.expenses.keys()).forEach((id) => {
        if (!newIds.has(id)) {
          synced.expenses.delete(id);
          ops.push(deleteDoc(expenseDoc(id)));
        }
      });
      const meta = {};
      ['members', 'categories', 'sources', 'savings'].forEach((k) => {
        if (updated[k] === undefined) return;
        const json = JSON.stringify(updated[k]);
        if (synced.meta[k] !== json) {
          synced.meta[k] = json;
          meta[k] = updated[k];
        }
      });
      if (Object.keys(meta).length) ops.push(setDoc(metaDoc(), meta, { merge: true }));
      await Promise.all(ops);
    } catch (e) {
      console.error('Failed to sync to Firestore:', e);
      showToast('⚠️ บันทึกข้อมูลไม่สำเร็จ กรุณาลองใหม่');
    } finally {
      setIsSyncing(false);
    }
  };

  const updateDB = async (newDataFields) => {
    const updated = { ...dbData, ...newDataFields };
    setDbData(updated);
    localStorage.setItem("moneyPopDB", JSON.stringify(updated));

    if (isFirebaseEnabled) return updateDBFirestore(updated);
    if (!GAS_URL) return;
    setIsSyncing(true);
    try {
      await fetch(GAS_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(updated)
      });
    } catch (e) {
      console.error("Failed to sync to GAS:", e);
    } finally {
      setIsSyncing(false);
    }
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
      const newExpenses = filterOutExpense(dbData.expenses, exp);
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
        if (exp.month < '2026-06') return false; // Ignore before June 2026 for rollover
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
    const pMonth = filters.month || new Date().toISOString().slice(0, 7);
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
        const ns = JSON.parse(JSON.stringify(ne.splitDetails || {}));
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
      const ns = JSON.parse(JSON.stringify(ne.splitDetails || {}));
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
    updateDB({ expenses: dbData.expenses.map((x) => String(x.id) === String(ne.id) ? ne : x) });
    showToast("ยกเลิกการชำระเงินแล้ว");
  };

  const handleUndoReceipt = (receipt) => {
    if (!currentUser) return showToast("⚠️ กรุณาเลือกชื่อ 'ผู้ทำรายการ' ก่อน");
    askConfirm("คุณต้องการยกเลิกใบเสร็จนี้ และเปลี่ยนบิลทั้งหมดกลับไปเป็น 'รอชำระ' ใช่หรือไม่?", () => undoReceipt(receipt), 'ยกเลิกสลิป');
  };

  const undoReceipt = (receipt) => {
    const newExps = dbData.expenses.map((e) => {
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
            const ns = JSON.parse(JSON.stringify(ne.splitDetails || {}));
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

    const pMonth = filters.month || new Date().toISOString().slice(0, 7);
    const pAt = Date.now();

    if (splitAmount >= originalAmount) {
      const ne = { ...exp };
      if (ne.payerType === 'single') {
        ne.status = 'paid';
        ne.paidMonth = pMonth;
        ne.paidAt = pAt;
        ne.paidBy = currentUser;
      } else {
        const ns = JSON.parse(JSON.stringify(ne.splitDetails || {}));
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

  const handleExportData = () => {
    const dataStr = JSON.stringify(dbData, null, 2);
    const dataBlob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(dataBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `MoneyPop_Backup_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast("ดาวน์โหลดข้อมูล Backup สำเร็จ");
  };

  const handleImportData = (event) => {
    const file = event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const importedData = JSON.parse(e.target.result);
        if (importedData && typeof importedData === 'object' && ('expenses' in importedData || 'categories' in importedData)) {
          askConfirm("คุณต้องการนำเข้าข้อมูลนี้มาแทนที่ข้อมูลปัจจุบันใช่หรือไม่? ข้อมูลเดิมจะถูกเขียนทับ", () => {
            updateDB(importedData);
            showToast("นำเข้าข้อมูลและอัปเดตระบบสำเร็จ");
          }, 'นำเข้าแทนที่');
        } else {
          showToast("⚠️ รูปแบบไฟล์ไม่ถูกต้อง กรุณาใช้ไฟล์ JSON ที่ได้จากการ Backup ของ Money-Pop");
        }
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
