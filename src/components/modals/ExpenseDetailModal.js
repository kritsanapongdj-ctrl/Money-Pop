import React from 'react';
import { X } from 'lucide-react';
import Dialog from '../common/Dialog';
import { explainExpense } from '../../utils/expenseUtils';

export default function ExpenseDetailModal({ expense, members, expenses, onClose, onEdit }) {
  if (!expense) return null;
  const lines = explainExpense(expense, { members, expenses });
  const hasNote = Boolean(expense.note);

  return (
    <Dialog
      onClose={onClose}
      closeOnBackdrop
      labelledBy="expense-detail-title"
      className="bg-white border-2 border-[#12161A] shadow-[8px_8px_0px_#12161A] w-full max-w-md rounded-2xl p-5 max-h-[90dvh] overflow-y-auto"
    >
        <div className="flex justify-between items-start mb-3 pb-3 border-b-2 border-slate-100">
          <div className="min-w-0">
            <h2 id="expense-detail-title" className="text-lg font-black text-[#12161A]">ทำไมยอดนี้?</h2>
            <p className="text-sm font-semibold text-slate-600 truncate">{expense.title}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่าง"
            className="w-12 h-12 shrink-0 rounded-lg bg-slate-100 hover:bg-slate-200 border border-[#12161A] flex items-center justify-center cursor-pointer"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <ul className="space-y-2">
          {lines.map((line) => (
            <li key={line} className="text-sm font-semibold text-[#12161A] bg-[#F5F6F0] border border-slate-300 rounded-lg px-3 py-2">
              {line}
            </li>
          ))}
        </ul>

        <button
          type="button"
          onClick={() => onEdit(expense)}
          className="w-full mt-4 min-h-[48px] bg-[#2554FF] hover:bg-[#1B40DF] text-white font-black border-2 border-[#12161A] shadow-[3px_3px_0px_#12161A] rounded-xl text-sm cursor-pointer"
        >
          {hasNote ? 'แก้ไขบิล' : 'เพิ่มเหตุผลให้บิลนี้'}
        </button>
    </Dialog>
  );
}
