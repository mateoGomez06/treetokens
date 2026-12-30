'use client';

import React, { useState } from 'react';
import {
  CheckCircle2,
  Globe2,
  Leaf,
  Plus,
  Save,
  Shield,
  Star,
  UserCheck,
  UserX,
} from 'lucide-react';
import { DashboardShell } from '@/components/DashboardShell';
import { formatInt, formatProjectPrice } from '@/lib/format';
import { useTreetokensStore } from '@/lib/store';
import type { Project, UserRole } from '@/lib/types';

function getRoleBadgeStyle(role: UserRole): string {
  switch (role) {
    case 'SUPERADMIN':
      return 'bg-[#111315] text-white';
    case 'STA_OPERATOR':
      return 'bg-[#EAF6EF] text-[#0F5132]';
    case 'MERCHANT_ADMIN':
      return 'bg-amber-50 text-amber-900 border border-amber-200/80';
    case 'MERCHANT_VIEWER':
      return 'bg-[#F3F3F5] text-slate-700';
  }
}

export default function ConfiguracionPage() {
  const {
    projects,
    users,
    toggleProjectActive,
    updateProject,
    toggleUserActive,
    setInviteUserModalOpen,
  } = useTreetokensStore();

  const [editingProjectId, setEditingProjectId] = useState<string | null>(null);
  const [priceDraft, setPriceDraft] = useState<string>('');
  const [tonsDraft, setTonsDraft] = useState<string>('');
  const [defaultDraft, setDefaultDraft] = useState<boolean>(false);

  const startEditProject = (project: Project) => {
    setEditingProjectId(project.id);
    setPriceDraft(String(project.pricePerTon));
    setTonsDraft(String(project.availableTonsCo2));
    setDefaultDraft(project.isDefault);
  };

  const handleSaveProject = (projectId: string) => {
    const parsedPrice = Number.parseFloat(priceDraft);
    const parsedTons = Number.parseFloat(tonsDraft);
    if (Number.isNaN(parsedPrice) || parsedPrice <= 0 || Number.isNaN(parsedTons) || parsedTons < 0) {
      return;
    }
    updateProject(projectId, {
      pricePerTon: parsedPrice,
      availableTonsCo2: parsedTons,
      isDefault: defaultDraft,
    });
    setEditingProjectId(null);
  };

  return (
    <DashboardShell>
      <div className="max-w-[1360px] mx-auto space-y-5">
        {/* Heading */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-headline text-[22px] font-bold tracking-tight text-[#111315]">
              Ajustes: Proyectos ClimateTrade y Usuarios RBAC
            </h1>
            <p className="text-xs text-[#5A655D] mt-0.5">
              Catálogo certificado de proyectos de bonos de carbono y control de acceso por roles.
            </p>
          </div>
          <button
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#111315] text-white text-xs font-medium hover:opacity-90 transition-opacity shadow-sm"
            onClick={() => setInviteUserModalOpen(true)}
            type="button"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Invitar usuario</span>
          </button>
        </div>

        {/* Section 1: ClimateTrade Carbon Projects */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-headline text-sm font-bold text-[#111315] flex items-center gap-2">
              <Leaf className="w-4 h-4 text-[#0F5132]" />
              <span>Proyectos de bonos de carbono (ClimateTrade API)</span>
            </h2>
            <span className="text-[11px] text-[#5A655D]">
              Monedas soportadas por proveedor: USD / EUR
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {projects.map((project) => {
              const isEditing = editingProjectId === project.id;
              return (
                <div
                  className="bg-white rounded-[20px] border border-slate-200/70 shadow-card p-5 flex flex-col justify-between gap-4"
                  key={project.id}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-2 py-0.5 rounded-full bg-[#F3F3F5] font-mono text-[10px] font-bold text-[#111315]">
                          CT #{project.climatetradeProjectId}
                        </span>
                        {project.isDefault && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#EAF6EF] text-[#0F5132] text-[10px] font-semibold">
                            <Star className="w-3 h-3" />
                            <span>Proyecto por defecto</span>
                          </span>
                        )}
                      </div>
                      <button
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold transition-colors ${
                          project.isActive
                            ? 'bg-[#EAF6EF] text-[#0F5132] hover:bg-[#D5EFE0]'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                        onClick={() => toggleProjectActive(project.id)}
                        type="button"
                      >
                        {project.isActive ? 'Activo' : 'Pausado'}
                      </button>
                    </div>

                    <h3 className="font-headline text-base font-bold text-[#111315] mt-2.5">
                      {project.name}
                    </h3>
                    <p className="text-xs text-[#5A655D] mt-1 leading-relaxed">
                      {project.description}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-2 flex items-center gap-1.5">
                      <Globe2 className="w-3.5 h-3.5 text-[#0F5132]" />
                      <span>
                        {project.region} · Compra mínima {project.minPurchaseKgCo2} kg CO₂e
                      </span>
                    </p>
                  </div>

                  {isEditing ? (
                    <div className="pt-3 border-t border-slate-100 space-y-3">
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[10px] font-semibold uppercase text-slate-500 mb-1">
                            Precio / tCO₂ ({project.priceCurrency})
                          </label>
                          <input
                            className="w-full h-9 px-3 rounded-xl bg-[#F5F5F7] border border-slate-200 text-xs font-semibold tabular-nums"
                            onChange={(e) => setPriceDraft(e.target.value)}
                            step="0.5"
                            type="number"
                            value={priceDraft}
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold uppercase text-slate-500 mb-1">
                            Inventario (tCO₂e)
                          </label>
                          <input
                            className="w-full h-9 px-3 rounded-xl bg-[#F5F5F7] border border-slate-200 text-xs font-semibold tabular-nums"
                            onChange={(e) => setTonsDraft(e.target.value)}
                            type="number"
                            value={tonsDraft}
                          />
                        </div>
                      </div>
                      <label className="flex items-center gap-2 text-xs text-[#111315] cursor-pointer">
                        <input
                          checked={defaultDraft}
                          className="rounded border-slate-300 text-[#0F5132] focus:ring-[#0F5132]"
                          onChange={(e) => setDefaultDraft(e.target.checked)}
                          type="checkbox"
                        />
                        <span>Usar como proyecto por defecto para nuevas compensaciones</span>
                      </label>
                      <div className="flex items-center justify-end gap-2">
                        <button
                          className="px-3 py-1.5 rounded-full bg-[#F3F3F5] text-xs font-medium text-slate-700"
                          onClick={() => setEditingProjectId(null)}
                          type="button"
                        >
                          Cancelar
                        </button>
                        <button
                          className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-[#111315] text-white text-xs font-semibold"
                          onClick={() => handleSaveProject(project.id)}
                          type="button"
                        >
                          <Save className="w-3.5 h-3.5" />
                          <span>Guardar cambios</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-5 text-xs">
                        <div>
                          <p className="text-[10px] text-slate-500">Precio tonelada</p>
                          <p className="font-headline font-bold text-[#111315] tabular-nums">
                            {formatProjectPrice(project.pricePerTon, project.priceCurrency)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] text-slate-500">Disponible</p>
                          <p className="font-headline font-bold text-[#0F5132] tabular-nums">
                            {formatInt(project.availableTonsCo2)} tCO₂e
                          </p>
                        </div>
                      </div>
                      <button
                        className="px-3 py-1.5 rounded-full bg-[#F3F3F5] hover:bg-[#E8E8EC] text-xs font-semibold text-[#111315] transition-colors"
                        onClick={() => startEditProject(project)}
                        type="button"
                      >
                        Editar proyecto
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Section 2: Team & RBAC Users */}
        <section className="bg-white rounded-[20px] border border-slate-200/70 shadow-card overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200/70 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-[#0F5132]" />
              <div>
                <h2 className="font-headline text-sm font-bold text-[#111315]">
                  Equipo y control de acceso (RBAC)
                </h2>
                <p className="text-[11px] text-[#5A655D]">
                  Roles soportados: SUPERADMIN, STA_OPERATOR, MERCHANT_ADMIN y MERCHANT_VIEWER.
                </p>
              </div>
            </div>
            <span className="text-xs font-semibold text-[#5A655D] tabular-nums">
              {users.filter((u) => u.isActive).length} activos / {users.length} total
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse studio-table">
              <thead>
                <tr className="bg-[#FAFAFB] text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-2.5 px-3.5">Usuario</th>
                  <th className="py-2.5 px-3">Rol</th>
                  <th className="py-2.5 px-3">Alcance / Comercio</th>
                  <th className="py-2.5 px-3">Estado</th>
                  <th className="py-2.5 px-3 text-right">Acción</th>
                </tr>
              </thead>
              <tbody className="text-xs">
                {users.map((user) => (
                  <tr className="hover:bg-[#FAFAFC] transition-colors" key={user.id}>
                    <td className="py-3 px-3.5">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-full bg-[#EAF6EF] text-[#0F5132] flex items-center justify-center text-[11px] font-bold shrink-0">
                          {user.initials}
                        </div>
                        <div>
                          <p className="font-semibold text-[#111315]">{user.fullName}</p>
                          <p className="font-mono text-[11px] text-slate-500">{user.email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded-full font-mono text-[10px] font-semibold ${getRoleBadgeStyle(
                          user.role,
                        )}`}
                      >
                        {user.role}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-[#404942]">{user.merchantLabel}</td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      {user.isActive ? (
                        <span className="inline-flex items-center gap-1 text-[#0F5132] font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Activo</span>
                        </span>
                      ) : (
                        <span className="text-slate-400 font-medium">Inactivo</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right">
                      <button
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors ${
                          user.isActive
                            ? 'bg-[#F3F3F5] text-slate-700 hover:bg-rose-50 hover:text-rose-700'
                            : 'bg-[#EAF6EF] text-[#0F5132] hover:bg-[#D5EFE0]'
                        }`}
                        onClick={() => toggleUserActive(user.id)}
                        type="button"
                      >
                        {user.isActive ? (
                          <>
                            <UserX className="w-3 h-3" />
                            <span>Desactivar</span>
                          </>
                        ) : (
                          <>
                            <UserCheck className="w-3 h-3" />
                            <span>Activar</span>
                          </>
                        )}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </DashboardShell>
  );
}
