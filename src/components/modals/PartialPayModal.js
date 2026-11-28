import React from 'react';
import { DollarSign } from 'lucide-react';
import Dialog from '../common/Dialog';
import { theme } from '../../constants/theme';
import { formatCurrency } from '../../utils/currency';

export default function PartialPayModal({
  partialPayModal,
  setPartialPayModal,
  members,
  filters,
  onConfirm
}) {
  if (!partialPayModal.open || !partialPayModal.exp) return null;

  const { exp, amount, payerId } = partialPayModal;
  const maxAmount = exp.payerType === 'single'
    ? exp.totalAmount
    : (exp.splitDetails?.[payerId || filters.payer]?.amount || exp.totalAmount);

  return (
    <Dialog
      as="form"
      onSubmit={onConfirm}
      zClass="z-[110]"
      labelledBy="partial-pay-title"
      onClose={() => setPartialPayModal({ open: false, exp: null, amount: '', payerId: '' })}
      className="bg-white border-2 border-[#12161A] shadow-[8px_8px_0px_#12161A] w-full max-w-sm rounded-2xl p-6 max-h-[90dvh] overflow-y-auto"
    >
        <div className="flex items-center gap-2 mb-4 pb-2 border-b-2 border-slate-100">
          <div className="w-8 h-8 rounded-lg bg-[#D97706] text-white border-2 border-[#12161A] shadow-[1.5px_1.5px_0px_#12161A] flex items-center justify-center" aria-hidden="true">
            <DollarSign size={16} />
          </div>
          <div>
            <h3 id="partial-pay-title" className="text-base font-black text-[#12161A]">
              แบ่งจ่ายยอดบิล (Partial Pay)
            </h3>
            <p className="text-xs text-slate-600 font-medium">ยอดคงเหลือจะถูกตัดเป็นบิลใหม่</p>
          </div>
        </div>

        {exp.payerType === 'split' && !filters.payer && (
          <div className="mb-3">
            <label htmlFor="partial-pay-member" className="block text-xs font-black text-[#12161A] mb-1">เลือกผู้ที่แบ่งจ่าย</label>
            <select
              id="partial-pay-member"
              required
              value={payerId}
              onChange={(e) => setPartialPayModal({ ...partialPayModal, payerId: e.target.value })}
              className={theme.input}
            >
              <option value="">เลือกสมาชิก…</option>
              {Object.keys(exp.splitDetails || {})
                .filter((id) => !exp.splitDetails[id].paid)
                .map((id) => (
                  <option key={id} value={id}>
                    {members.find((m) => String(m.id) === String(id))?.name} (ยอด {formatCurrency(exp.splitDetails[id].amount)})
                  </option>
                ))}
            </select>
          </div>
        )}

        <div className="mb-5">
          <label htmlFor="partial-pay-amount" className="block text-xs font-black text-[#12161A] mb-1">
            จำนวนเงินที่ต้องการจ่าย (ไม่เกิน {formatCurrency(maxAmount)})
          </label>
          <input
            id="partial-pay-amount"
            data-autofocus
            type="number"
            inputMode="decimal"
            required
            min="0.01"
            max={maxAmount}
            step="0.01"
            placeholder="0.00"
            value={amount}
            onChange={(e) => setPartialPayModal({ ...partialPayModal, amount: e.target.value })}
            className={`${theme.input} font-mono`}
          />
        </div>

        <div className="flex gap-2.5">
          <button
            type="button"
            onClick={() => setPartialPayModal({ open: false, exp: null, amount: '', payerId: '' })}
            className="flex-1 min-h-[48px] bg-white hover:bg-slate-100 text-[#12161A] rounded-xl font-black text-sm border-2 border-[#12161A] shadow-[2px_2px_0px_#12161A] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition cursor-pointer"
          >
            ยกเลิก
          </button>
          <button
            type="submit"
            className="flex-1 min-h-[48px] bg-[#2554FF] hover:bg-[#1B40DF] text-white rounded-xl font-black text-sm border-2 border-[#12161A] shadow-[2px_2px_0px_#12161A] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition cursor-pointer"
          >
            ยืนยันแบ่งจ่าย
          </button>
        </div>
    </Dialog>
  );
}

