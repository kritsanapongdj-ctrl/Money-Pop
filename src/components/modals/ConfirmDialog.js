import React from 'react';
import Dialog from '../common/Dialog';

export default function ConfirmDialog({ dialog, onAnswer }) {
  if (!dialog) return null;
  return (
    <Dialog
      zClass="z-[150]"
      labelledBy="confirm-title"
      onClose={() => onAnswer(false)}
      className="bg-white border-2 border-[#12161A] shadow-[8px_8px_0px_#12161A] w-full max-w-sm rounded-2xl p-5"
    >
      <h2 id="confirm-title" className="text-base font-black text-[#12161A] mb-2">ยืนยันก่อนทำต่อ</h2>
      <p className="text-sm font-semibold text-slate-700 whitespace-pre-line mb-5">{dialog.message}</p>
      <div className="flex gap-2.5">
        <button
          type="button"
          data-autofocus
          onClick={() => onAnswer(false)}
          className="flex-1 min-h-[48px] bg-white hover:bg-slate-100 text-[#12161A] rounded-xl font-black text-sm border-2 border-[#12161A] shadow-[2px_2px_0px_#12161A] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition cursor-pointer"
        >
          ไม่ทำ
        </button>
        <button
          type="button"
          onClick={() => onAnswer(true)}
          className="flex-1 min-h-[48px] bg-[#BE123C] hover:bg-[#9F1239] text-white rounded-xl font-black text-sm border-2 border-[#12161A] shadow-[2px_2px_0px_#12161A] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition cursor-pointer"
        >
          {dialog.confirmLabel || 'ยืนยัน'}
        </button>
      </div>
    </Dialog>
  );
}
