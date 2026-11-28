import React from 'react';
import { X } from 'lucide-react';
import { explainExpense } from '../../utils/expenseUtils';

export default function ExpenseDetailModal({ expense, members, expenses, onClose, onEdit }) {
  if (!expense) return null;
  const lines = explainExpense(expense, { members, expenses });
  const hasNote = Boolean(expense.note);

  return (
    <div
      className="fixed inset-0 bg-[#12161A]/70 backdrop-blur-sm z-50 flex items-end sm:items-center justify-center p-4 animate-fadeIn modal-contain"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="expense-detail-title"
        onClick={(e) => e.stopPropagation()}
        className="bg-white border-2 border-[#12161A] shadow-[8px_8px_0px_#12161A] w-full max-w-md rounded-2xl p-5"
      >
        <div className="flex justify-between items-start mb-3 pb-3 border-b-2 border-slate-100">
          <div className="min-w-0">
            <span className="text-[10px] font-black tracking-widest text-[#2554FF] uppercase">ทำไมยอดนี้?</span>
            <h2 id="expense-detail-title" className="text-lg font-black text-[#12161A] truncate">{expense.title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่าง"
            className="w-9 h-9 shrink-0 rounded-lg bg-slate-100 hover:bg-slate-200 border border-[#12161A] flex items-center justify-center cursor-pointer"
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
      </div>
    </div>
  );
}
