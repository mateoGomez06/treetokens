'use client';

import React, { useState } from 'react';
import { UserPlus, X } from 'lucide-react';
import { useTreetokensStore } from '@/lib/store';
import type { UserRole } from '@/lib/types';

export function InviteUserModal() {
  const { isInviteUserModalOpen, setInviteUserModalOpen, merchants, inviteUser } =
    useTreetokensStore();

  const [fullName, setFullName] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [role, setRole] = useState<UserRole>('STA_OPERATOR');
  const [merchantId, setMerchantId] = useState<string>(merchants[0]?.id ?? '');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isInviteUserModalOpen) {
    return null;
  }

  const requiresMerchant = role === 'MERCHANT_ADMIN' || role === 'MERCHANT_VIEWER';

  const handleClose = () => {
    setFullName('');
    setEmail('');
    setRole('STA_OPERATOR');
    setErrorMsg(null);
    setInviteUserModalOpen(false);
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (fullName.trim().length < 2) {
      setErrorMsg('Ingresa el nombre completo del usuario.');
      return;
    }
    if (!email.includes('@')) {
      setErrorMsg('Ingresa un correo corporativo válido.');
      return;
    }
    inviteUser({
      fullName,
      email,
      role,
      merchantId: requiresMerchant ? (merchantId || merchants[0]?.id || null) : null,
    });
    handleClose();
  };

  return (
    <div
      aria-modal="true"
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/45 backdrop-blur-sm"
      onClick={handleClose}
      role="dialog"
    >
      <div
        className="w-full max-w-[460px] rounded-[22px] bg-white shadow-modal border border-slate-200/80 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 bg-[#F5F5F7] border-b border-slate-200/70 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#0F5132] text-white flex items-center justify-center">
              <UserPlus className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-headline text-sm font-semibold text-[#111315]">
                Invitar usuario RBAC
              </h3>
              <p className="text-[11px] text-slate-600">
                Credenciales cifradas con bcrypt y control estricto por rol
              </p>
            </div>
          </div>
          <button
            className="p-1.5 rounded-full text-slate-500 hover:bg-slate-200/70"
            onClick={handleClose}
            type="button"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form className="p-6 flex flex-col gap-4" onSubmit={handleSubmit}>
          {errorMsg && (
            <div className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800">
              {errorMsg}
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-[#111315]" htmlFor="inv-name">
              Nombre completo *
            </label>
            <input
              className="h-10 px-3 rounded-xl bg-[#F5F5F7] border border-slate-200/80 text-xs text-[#111315] focus:outline-none focus:bg-white focus:border-[#0F5132]"
              id="inv-name"
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Ej. Valentina Suárez"
              required
              type="text"
              value={fullName}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-[#111315]" htmlFor="inv-email">
              Correo electrónico *
            </label>
            <input
              className="h-10 px-3 rounded-xl bg-[#F5F5F7] border border-slate-200/80 font-mono text-xs text-[#111315] focus:outline-none focus:bg-white focus:border-[#0F5132]"
              id="inv-email"
              onChange={(e) => setEmail(e.target.value)}
              placeholder="valentina@savingtheamazon.org"
              required
              type="email"
              value={email}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-[#111315]" htmlFor="inv-role">
              Rol RBAC *
            </label>
            <select
              className="h-10 px-3 rounded-xl bg-[#F5F5F7] border border-slate-200/80 font-mono text-xs text-[#111315] focus:outline-none focus:bg-white focus:border-[#0F5132]"
              id="inv-role"
              onChange={(e) => setRole(e.target.value as UserRole)}
              value={role}
            >
              <option value="SUPERADMIN">SUPERADMIN · Saving The Amazon (Global)</option>
              <option value="STA_OPERATOR">STA_OPERATOR · Operación y Contingencia STA</option>
              <option value="MERCHANT_ADMIN">MERCHANT_ADMIN · Administrador de Comercio</option>
              <option value="MERCHANT_VIEWER">MERCHANT_VIEWER · Solo lectura de Comercio</option>
            </select>
          </div>

          {requiresMerchant && (
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-[#111315]" htmlFor="inv-merchant">
                Comercio asociado *
              </label>
              <select
                className="h-10 px-3 rounded-xl bg-[#F5F5F7] border border-slate-200/80 text-xs text-[#111315] focus:outline-none focus:bg-white focus:border-[#0F5132]"
                id="inv-merchant"
                onChange={(e) => setMerchantId(e.target.value)}
                value={merchantId}
              >
                {merchants.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.code})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              className="px-4 py-2 rounded-full bg-[#F5F5F7] text-xs font-medium text-slate-700 hover:bg-slate-200/70"
              onClick={handleClose}
              type="button"
            >
              Cancelar
            </button>
            <button
              className="px-5 py-2 rounded-full bg-[#111315] text-white text-xs font-semibold hover:opacity-90 shadow-sm"
              type="submit"
            >
              Enviar invitación
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
