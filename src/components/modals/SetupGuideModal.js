import React, { useState } from 'react';
import { X, Copy, Check, ShieldCheck, ExternalLink } from 'lucide-react';
import { GAS_URL } from '../../constants/theme';

export default function SetupGuideModal({ show, onClose }) {
  const [copiedDomains, setCopiedDomains] = useState(false);

  if (!show) return null;

  const bankDomains = '@ktc.co.th OR @linebk.com OR @uob.co.th OR @kasikornbank.com OR @ttbbank.com OR @cardx.co.th OR @scb.co.th';

  const handleCopyDomains = () => {
    navigator.clipboard.writeText(bankDomains);
    setCopiedDomains(true);
    setTimeout(() => setCopiedDomains(false), 2500);
  };

  return (
    <div className="fixed inset-0 bg-[#12161A]/70 backdrop-blur-sm z-[150] flex items-center justify-center p-4 animate-fadeIn" role="dialog" aria-modal="true" aria-labelledby="setup-guide-title">
      <div className="bg-white border-2 border-[#12161A] shadow-[8px_8px_0px_#12161A] w-full max-w-xl rounded-2xl p-5 sm:p-6 max-h-[90vh] overflow-y-auto custom-scrollbar modal-contain overscroll-contain">
        
        {/* Header */}
        <div className="flex justify-between items-start mb-4 pb-3 border-b-2 border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#2554FF] text-white border-2 border-[#12161A] shadow-[1.5px_1.5px_0px_#12161A] flex items-center justify-center" aria-hidden="true">
              <ShieldCheck size={20} />
            </div>
            <div>
              <h2 id="setup-guide-title" className="text-base sm:text-lg font-black text-[#12161A] tracking-tight">
                คู่มือส่งต่ออีเมลใบแจ้งหนี้ (e-Statement)
              </h2>
            </div>
          </div>
          <button 
            type="button"
            onClick={onClose} 
            aria-label="ปิดคู่มือ"
            className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 border border-[#12161A] flex items-center justify-center text-[#12161A] transition cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

          <div className="space-y-4 text-xs animate-fadeIn">
            {/* Overview Banner */}
            <div className="bg-[#ECFDF5] border-2 border-[#12161A] rounded-xl p-3.5 shadow-[2px_2px_0px_#12161A]">
              <span className="text-[10px] font-black uppercase text-[#065F46] tracking-wider block mb-0.5">
                💡 สะดวก ปลอดภัย ไม่ต้องมีเมลกลาง & ไม่ต้องให้รหัสผ่าน
              </span>
              <p className="text-slate-700 font-semibold leading-relaxed">
                สมาชิกแต่ละคนเพียงตั้งค่าใน Gmail ของตัวเองครั้งเดียว ให้<b>ส่งต่อเฉพาะอีเมลใบแจ้งหนี้จากธนาคาร</b>มาที่ Gmail ของเจ้าของบ้าน ระบบจะตรวจยอดและสร้างบิลรอชำระของแต่ละคนให้อัตโนมัติ
              </p>
            </div>

            {/* Step 1: Add Forwarding in Member's Gmail */}
            <div className="bg-[#F5F6F0] border-2 border-[#12161A] rounded-xl p-3.5 shadow-[1.5px_1.5px_0px_#12161A]">
              <h4 className="font-black text-[#12161A] flex items-center gap-1.5 mb-1.5 text-sm">
                <span className="w-5 h-5 rounded-full bg-[#12161A] text-white text-xs flex items-center justify-center font-bold">1</span>
                เพิ่มที่อยู่การส่งต่อใน Gmail ของสมาชิก
              </h4>
              <ol className="list-decimal pl-6 space-y-1.5 text-slate-700 leading-relaxed">
                <li>เปิด Gmail บนคอมพิวเตอร์ หรือเปิดผ่านเบราว์เซอร์มือถือ (เปิดโหมด Desktop Site)</li>
                <li>กดไอคอน <b>การตั้งค่า (รูปฟันเฟือง ⚙️)</b> มุมขวาบน ➔ เลือก <b>"ดูการตั้งค่าทั้งหมด (See all settings)"</b></li>
                <li>เลือกแท็บ <b>"การส่งต่อและ POP/IMAP (Forwarding and POP/IMAP)"</b></li>
                <li>กดปุ่ม <b>"เพิ่มที่อยู่การส่งต่อ (Add a forwarding address)"</b> แล้วใส่ <b>Gmail ของเจ้าของบ้าน</b></li>
                <li className="bg-white border border-[#12161A] rounded-lg p-2 font-bold text-slate-800">
                  ⚠️ <b>จุดสำคัญ:</b> Google จะส่งรหัสยืนยัน 6 หลักไปที่ Gmail ของเจ้าของบ้าน ให้นำรหัสนั้นมากรอกยืนยันในหน้านี้
                </li>
              </ol>
            </div>

            {/* Step 2: Create Bank Filter */}
            <div className="bg-[#F5F6F0] border-2 border-[#12161A] rounded-xl p-3.5 shadow-[1.5px_1.5px_0px_#12161A]">
              <h4 className="font-black text-[#12161A] flex items-center gap-1.5 mb-1.5 text-sm">
                <span className="w-5 h-5 rounded-full bg-[#12161A] text-white text-xs flex items-center justify-center font-bold">2</span>
                สร้างตัวกรองเฉพาะอีเมลธนาคาร (Bank Filter)
              </h4>
              <ol className="list-decimal pl-6 space-y-2 text-slate-700 leading-relaxed">
                <li>ในหน้าการตั้งค่า Gmail คลิกแท็บ <b>"ตัวกรองและที่อยู่ที่บล็อกไว้ (Filters and Blocked Addresses)"</b></li>
                <li>คลิกปุ่ม <b>"สร้างตัวกรองใหม่ (Create a new filter)"</b></li>
                <li>
                  ในช่อง <b>จาก (From):</b> ให้วางรายชื่อโดเมนธนาคารด้านล่างนี้:
                  <div className="flex gap-2 items-center mt-1">
                    <input 
                      type="text" 
                      readOnly 
                      value={bankDomains}
                      className="bg-white border border-[#12161A] text-slate-700 text-[10px] font-mono font-bold rounded-lg p-2 w-full select-all outline-none"
                    />
                    <button 
                      type="button"
                      onClick={handleCopyDomains}
                      className="bg-[#059669] hover:bg-[#047857] text-white border border-[#12161A] px-2.5 py-2 rounded-lg text-xs font-black shrink-0 flex items-center gap-1"
                    >
                      {copiedDomains ? <Check size={12} className="stroke-[3]" /> : <Copy size={12} />}
                      {copiedDomains ? 'คัดลอกแล้ว' : 'คัดลอก'}
                    </button>
                  </div>
                </li>
                <li>กด <b>"สร้างตัวกรอง (Create filter)"</b> ➔ ติ๊กถูกที่ช่อง <b>"ส่งต่อไปยัง: (Forward it to:)"</b> เลือกอีเมลเจ้าของบ้าน ➔ กดสร้างตัวกรอง เป็นอันเสร็จสิ้น!</li>
              </ol>
            </div>

            {/* Step 3: Testing Manual Scan */}
            <div className="bg-[#EEF2FF] border-2 border-[#12161A] rounded-xl p-3 shadow-[1.5px_1.5px_0px_#12161A]">
              <span className="text-[10px] font-black uppercase text-[#2554FF] tracking-wider block mb-1">
                🧪 วิธีทดสอบการอ่านอีเมล (สำหรับเจ้าของระบบ)
              </span>
              <p className="text-slate-700 font-medium leading-relaxed">
                คุณสามารถทดสอบสแกนอีเมลได้ทันทีโดยไม่ต้องรอรอบ 6 ชั่วโมง โดยเปิดลิงก์นี้ในเบราว์เซอร์:
              </p>
              <a 
                href={`${GAS_URL}&action=scanEmail`} 
                target="_blank" 
                rel="noreferrer"
                className="mt-1.5 inline-flex items-center gap-1 text-[#2554FF] font-mono font-bold text-[11px] underline break-all hover:text-[#1B40DF]"
              >
                กดทดสอบอ่านอีเมลทันที <ExternalLink size={12} />
              </a>
            </div>
          </div>

        {/* Close Button */}
        <div className="mt-5 pt-3 border-t-2 border-slate-100 flex justify-end">
          <button 
            type="button"
            onClick={onClose} 
            className="w-full py-2.5 bg-[#12161A] hover:bg-slate-800 text-white rounded-xl font-black text-xs transition cursor-pointer"
          >
            เข้าใจแล้ว ปิดหน้าต่าง
          </button>
        </div>
      </div>
    </div>
  );
}
