'use client';

import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import {
  extractInitials,
  formatCop,
  formatUtcShortNow,
  generateApiKeyPair,
  generateRandomHex,
  slugifyMerchantCode,
} from './format';
import {
  INITIAL_API_KEYS,
  INITIAL_COMPENSATIONS,
  INITIAL_DLQ_EVENTS,
  INITIAL_LEDGER,
  INITIAL_MERCHANTS,
  INITIAL_PROJECTS,
  INITIAL_USERS,
} from './mock-data';
import type {
  AdminUser,
  BillingPeriod,
  Compensation,
  CreatedMerchantCredentials,
  DlqEvent,
  EnvironmentMode,
  LedgerEntry,
  Merchant,
  MerchantApiKey,
  Project,
  RotatedKeyResult,
  ToastNotice,
  UserRole,
} from './types';

export interface CreateMerchantInput {
  name: string;
  code: string;
  contactEmail: string;
  costPerOffsetCop: number;
  webhookUrl: string;
}

export interface RegisterPaymentInput {
  merchantId: string;
  amountCop: number;
  referenceId: string;
}

export interface InviteUserInput {
  fullName: string;
  email: string;
  role: UserRole;
  merchantId: string | null;
}

export interface UpdateProjectInput {
  pricePerTon: number;
  availableTonsCo2: number;
  isDefault: boolean;
}

interface TreetokensStoreValue {
  environment: EnvironmentMode;
  setEnvironment: (env: EnvironmentMode) => void;
  period: BillingPeriod;
  setPeriod: (period: BillingPeriod) => void;
  merchants: readonly Merchant[];
  apiKeys: readonly MerchantApiKey[];
  compensations: readonly Compensation[];
  filteredCompensations: readonly Compensation[];
  ledger: readonly LedgerEntry[];
  dlqEvents: readonly DlqEvent[];
  unresolvedDlqCount: number;
  projects: readonly Project[];
  users: readonly AdminUser[];
  // Modals & UI coordination
  isSpotlightOpen: boolean;
  setSpotlightOpen: (open: boolean) => void;
  isNewMerchantModalOpen: boolean;
  setNewMerchantModalOpen: (open: boolean) => void;
  isInviteUserModalOpen: boolean;
  setInviteUserModalOpen: (open: boolean) => void;
  activeCertificateOrderId: string | null;
  setActiveCertificateOrderId: (orderId: string | null) => void;
  rotatedKeyModal: RotatedKeyResult | null;
  setRotatedKeyModal: (result: RotatedKeyResult | null) => void;
  toasts: readonly ToastNotice[];
  pushToast: (title: string, tone?: ToastNotice['tone']) => void;
  // Domain operations
  createMerchant: (input: CreateMerchantInput) => CreatedMerchantCredentials;
  toggleMerchantStatus: (merchantId: string) => void;
  updateMerchantRate: (merchantId: string, newRateCop: number) => void;
  updateMerchantWebhook: (merchantId: string, webhookUrl: string) => void;
  rotateApiKey: (merchantId: string, isTest: boolean) => RotatedKeyResult | null;
  registerPayment: (input: RegisterPaymentInput) => LedgerEntry | null;
  retryDlqEvent: (eventId: string) => void;
  markDlqEventResolved: (eventId: string) => void;
  retryAllUnresolvedDlq: () => void;
  toggleProjectActive: (projectId: string) => void;
  updateProject: (projectId: string, input: UpdateProjectInput) => void;
  inviteUser: (input: InviteUserInput) => AdminUser;
  toggleUserActive: (userId: string) => void;
}

const TreetokensStoreContext = createContext<TreetokensStoreValue | null>(null);

export function TreetokensStoreProvider({ children }: { children: React.ReactNode }) {
  const [environment, setEnvironmentState] = useState<EnvironmentMode>('PRODUCTION');
  const [period, setPeriod] = useState<BillingPeriod>('Dic 2026');
  const [merchants, setMerchants] = useState<readonly Merchant[]>(INITIAL_MERCHANTS);
  const [apiKeys, setApiKeys] = useState<readonly MerchantApiKey[]>(INITIAL_API_KEYS);
  const [compensations, setCompensations] = useState<readonly Compensation[]>(INITIAL_COMPENSATIONS);
  const [ledger, setLedger] = useState<readonly LedgerEntry[]>(INITIAL_LEDGER);
  const [dlqEvents, setDlqEvents] = useState<readonly DlqEvent[]>(INITIAL_DLQ_EVENTS);
  const [projects, setProjects] = useState<readonly Project[]>(INITIAL_PROJECTS);
  const [users, setUsers] = useState<readonly AdminUser[]>(INITIAL_USERS);

  // Global modal & toast state
  const [isSpotlightOpen, setSpotlightOpen] = useState<boolean>(false);
  const [isNewMerchantModalOpen, setNewMerchantModalOpen] = useState<boolean>(false);
  const [isInviteUserModalOpen, setInviteUserModalOpen] = useState<boolean>(false);
  const [activeCertificateOrderId, setActiveCertificateOrderId] = useState<string | null>(null);
  const [rotatedKeyModal, setRotatedKeyModal] = useState<RotatedKeyResult | null>(null);
  const [toasts, setToasts] = useState<readonly ToastNotice[]>([]);

  const pushToast = useCallback(
    (title: string, tone: ToastNotice['tone'] = 'success') => {
      const id = `toast-${Date.now()}-${generateRandomHex(4)}`;
      setToasts((prev) => [...prev.slice(-2), { id, title, tone }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, 3200);
    },
    [],
  );

  const setEnvironment = useCallback(
    (env: EnvironmentMode) => {
      setEnvironmentState(env);
      pushToast(
        env === 'SANDBOX'
          ? 'Entorno cambiado a Sandbox (sin cobros reales)'
          : 'Entorno activo: Producción en vivo',
        env === 'SANDBOX' ? 'warning' : 'info',
      );
    },
    [pushToast],
  );

  const createMerchant = useCallback(
    (input: CreateMerchantInput): CreatedMerchantCredentials => {
      const nowIso = new Date().toISOString();
      const safeCode = slugifyMerchantCode(input.code || input.name) || `comercio-${generateRandomHex(4)}`;
      const safeRate = Math.max(0, Math.round(input.costPerOffsetCop));
      const newMerchantId = `m-${generateRandomHex(6)}`;

      const tones: ReadonlyArray<Merchant['avatarTone']> = [
        'forest',
        'mint',
        'sage',
        'burgundy',
      ];
      const avatarTone = tones[merchants.length % tones.length] ?? 'forest';

      const newMerchant: Merchant = {
        id: newMerchantId,
        code: safeCode,
        name: input.name.trim(),
        initials: extractInitials(input.name),
        avatarTone,
        contactEmail: input.contactEmail.trim(),
        billingCurrency: 'COP',
        costPerOffsetCop: safeRate,
        currentBalanceCop: 0,
        monthlyBonosCount: 0,
        monthlyCutCop: 0,
        status: 'ACTIVE',
        webhookUrl: input.webhookUrl.trim().length > 0 ? input.webhookUrl.trim() : null,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const livePair = generateApiKeyPair(safeCode, false);
      const sandboxPair = generateApiKeyPair(safeCode, true);

      const newLiveKey: MerchantApiKey = {
        id: `key-${generateRandomHex(6)}`,
        merchantId: newMerchantId,
        apiKey: livePair.apiKey,
        secretMasked: livePair.secretMasked,
        isActive: true,
        isTest: false,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const newSandboxKey: MerchantApiKey = {
        id: `key-${generateRandomHex(6)}`,
        merchantId: newMerchantId,
        apiKey: sandboxPair.apiKey,
        secretMasked: sandboxPair.secretMasked,
        isActive: true,
        isTest: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      setMerchants((prev) => [newMerchant, ...prev]);
      setApiKeys((prev) => [newLiveKey, newSandboxKey, ...prev]);
      pushToast(`Comercio ${newMerchant.name} creado con llaves Live y Sandbox`);

      return {
        merchant: newMerchant,
        liveKey: {
          apiKey: livePair.apiKey,
          secretPlaintext: livePair.secretPlaintext,
        },
        sandboxKey: {
          apiKey: sandboxPair.apiKey,
          secretPlaintext: sandboxPair.secretPlaintext,
        },
      };
    },
    [merchants.length, pushToast],
  );

  const toggleMerchantStatus = useCallback(
    (merchantId: string) => {
      const target = merchants.find((m) => m.id === merchantId);
      if (!target) return;
      const nextStatus: Merchant['status'] =
        target.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
      const nowIso = new Date().toISOString();

      setMerchants((prev) =>
        prev.map((m) =>
          m.id === merchantId ? { ...m, status: nextStatus, updatedAt: nowIso } : m,
        ),
      );
      setApiKeys((prev) =>
        prev.map((k) =>
          k.merchantId === merchantId && !k.isTest
            ? { ...k, isActive: nextStatus === 'ACTIVE', updatedAt: nowIso }
            : k,
        ),
      );

      pushToast(
        nextStatus === 'SUSPENDED'
          ? `${target.name} suspendido manualmente (API retorna 403)`
          : `${target.name} reactivado en producción`,
        nextStatus === 'SUSPENDED' ? 'warning' : 'success',
      );
    },
    [merchants, pushToast],
  );

  const updateMerchantRate = useCallback(
    (merchantId: string, newRateCop: number) => {
      const safeRate = Math.max(0, Math.round(newRateCop));
      const target = merchants.find((m) => m.id === merchantId);
      if (!target) return;

      setMerchants((prev) =>
        prev.map((m) =>
          m.id === merchantId
            ? { ...m, costPerOffsetCop: safeRate, updatedAt: new Date().toISOString() }
            : m,
        ),
      );
      pushToast(`Tarifa de ${target.name} actualizada a ${formatCop(safeRate)}`);
    },
    [merchants, pushToast],
  );

  const updateMerchantWebhook = useCallback(
    (merchantId: string, webhookUrl: string) => {
      const target = merchants.find((m) => m.id === merchantId);
      if (!target) return;
      const cleaned = webhookUrl.trim();
      setMerchants((prev) =>
        prev.map((m) =>
          m.id === merchantId
            ? { ...m, webhookUrl: cleaned.length > 0 ? cleaned : null, updatedAt: new Date().toISOString() }
            : m,
        ),
      );
      pushToast(`Webhook actualizado para ${target.name}`);
    },
    [merchants, pushToast],
  );

  const rotateApiKey = useCallback(
    (merchantId: string, isTest: boolean): RotatedKeyResult | null => {
      const target = merchants.find((m) => m.id === merchantId);
      if (!target) return null;
      const pair = generateApiKeyPair(target.code, isTest);
      const nowIso = new Date().toISOString();

      setApiKeys((prev) => {
        const exists = prev.some((k) => k.merchantId === merchantId && k.isTest === isTest);
        if (exists) {
          return prev.map((k) =>
            k.merchantId === merchantId && k.isTest === isTest
              ? {
                  ...k,
                  apiKey: pair.apiKey,
                  secretMasked: pair.secretMasked,
                  updatedAt: nowIso,
                }
              : k,
          );
        }
        return [
          {
            id: `key-${generateRandomHex(6)}`,
            merchantId,
            apiKey: pair.apiKey,
            secretMasked: pair.secretMasked,
            isActive: true,
            isTest,
            createdAt: nowIso,
            updatedAt: nowIso,
          },
          ...prev,
        ];
      });

      const result: RotatedKeyResult = {
        merchantName: target.name,
        isTest,
        apiKey: pair.apiKey,
        secretPlaintext: pair.secretPlaintext,
      };
      setRotatedKeyModal(result);
      pushToast(
        `Llave ${isTest ? 'Sandbox' : 'Producción'} rotada para ${target.name}`,
        'info',
      );
      return result;
    },
    [merchants, pushToast],
  );

  const registerPayment = useCallback(
    (input: RegisterPaymentInput): LedgerEntry | null => {
      const target = merchants.find((m) => m.id === input.merchantId);
      const safeAmount = Math.round(input.amountCop);
      if (!target || safeAmount <= 0) return null;

      const newBalance = target.currentBalanceCop - safeAmount;
      const nowIso = new Date().toISOString();
      const entry: LedgerEntry = {
        id: `led-${generateRandomHex(6)}`,
        merchantId: target.id,
        merchantName: target.name,
        entryType: 'CREDIT_PAYMENT',
        amountCop: safeAmount,
        currency: 'COP',
        resultingBalanceCop: newBalance,
        referenceId: input.referenceId.trim() || `RECIBO-${generateRandomHex(4).toUpperCase()}`,
        direction: 'CREDIT',
        metadata: {
          operator: 'María Gómez',
          trigger: 'trg_apply_ledger_entry',
        },
        displayTime: formatUtcShortNow(),
        createdAt: nowIso,
      };

      setMerchants((prev) =>
        prev.map((m) =>
          m.id === target.id
            ? { ...m, currentBalanceCop: newBalance, updatedAt: nowIso }
            : m,
        ),
      );
      setLedger((prev) => [entry, ...prev]);
      pushToast(
        `Asiento CREDIT_PAYMENT (${formatCop(safeAmount)}) registrado para ${target.name}`,
      );
      return entry;
    },
    [merchants, pushToast],
  );

  const retryDlqEvent = useCallback(
    (eventId: string) => {
      const targetEvent = dlqEvents.find((ev) => ev.id === eventId);
      if (!targetEvent || targetEvent.isResolved) return;
      const nowIso = new Date().toISOString();

      setDlqEvents((prev) =>
        prev.map((ev) =>
          ev.id === eventId
            ? {
                ...ev,
                isResolved: true,
                resolvedAt: nowIso,
                resolvedByName: 'María Gómez',
                lastAttemptAgo: 'ahora mismo',
              }
            : ev,
        ),
      );

      const generatedTxId = `CT-${Math.floor(90500 + Math.random() * 400)}`;
      const generatedHash = `0x${generateRandomHex(40)}`;

      setCompensations((prev) =>
        prev.map((cmp) =>
          cmp.externalOrderId === targetEvent.orderId
            ? {
                ...cmp,
                status: 'COMPLETED',
                emailStatus: 'SENT',
                climatetradeTxId: cmp.climatetradeTxId ?? generatedTxId,
                climatetradeTxHash: cmp.climatetradeTxHash ?? generatedHash,
                certificateUrl:
                  cmp.certificateUrl ??
                  `https://certificates.climatetrade.com/sta/${cmp.climatetradeTxId ?? generatedTxId}.pdf`,
                brevoMessageId: `brevo-retry-${generateRandomHex(6)}`,
                lastError: null,
              }
            : cmp,
        ),
      );

      // Respect anti-double-debit constraint (uq_ledger_debit_per_order)
      const alreadyDebited = ledger.some(
        (l) =>
          l.merchantId === targetEvent.merchantId &&
          l.referenceId === targetEvent.orderId &&
          l.entryType === 'DEBIT_OFFSET',
      );
      const merchant = merchants.find((m) => m.id === targetEvent.merchantId);

      if (!alreadyDebited && merchant) {
        const nextBalance = merchant.currentBalanceCop + targetEvent.amountCop;
        const debitEntry: LedgerEntry = {
          id: `led-${generateRandomHex(6)}`,
          merchantId: merchant.id,
          merchantName: merchant.name,
          entryType: 'DEBIT_OFFSET',
          amountCop: targetEvent.amountCop,
          currency: 'COP',
          resultingBalanceCop: nextBalance,
          referenceId: targetEvent.orderId,
          direction: 'DEBIT',
          metadata: {
            bonos: targetEvent.bonosQuantity,
            recovered_from_dlq: true,
          },
          displayTime: formatUtcShortNow(),
          createdAt: nowIso,
        };
        setMerchants((prev) =>
          prev.map((m) =>
            m.id === merchant.id
              ? {
                  ...m,
                  currentBalanceCop: nextBalance,
                  monthlyBonosCount: m.monthlyBonosCount + targetEvent.bonosQuantity,
                  monthlyCutCop: m.monthlyCutCop + targetEvent.amountCop,
                  updatedAt: nowIso,
                }
              : m,
          ),
        );
        setLedger((prev) => [debitEntry, ...prev]);
      }

      pushToast(
        `Orden ${targetEvent.orderId} recuperada: certificado emitido y correo enviado`,
      );
    },
    [dlqEvents, ledger, merchants, pushToast],
  );

  const markDlqEventResolved = useCallback(
    (eventId: string) => {
      const targetEvent = dlqEvents.find((ev) => ev.id === eventId);
      if (!targetEvent || targetEvent.isResolved) return;
      const nowIso = new Date().toISOString();

      setDlqEvents((prev) =>
        prev.map((ev) =>
          ev.id === eventId
            ? {
                ...ev,
                isResolved: true,
                resolvedAt: nowIso,
                resolvedByName: 'María Gómez',
                lastAttemptAgo: 'resuelto manualmente',
              }
            : ev,
        ),
      );
      pushToast(`Incidente ${targetEvent.orderId} marcado como resuelto`, 'info');
    },
    [dlqEvents, pushToast],
  );

  const retryAllUnresolvedDlq = useCallback(() => {
    const unresolved = dlqEvents.filter((ev) => !ev.isResolved);
    if (unresolved.length === 0) return;
    unresolved.forEach((ev) => {
      retryDlqEvent(ev.id);
    });
  }, [dlqEvents, retryDlqEvent]);

  const toggleProjectActive = useCallback(
    (projectId: string) => {
      const target = projects.find((p) => p.id === projectId);
      if (!target) return;
      const nextActive = !target.isActive;
      setProjects((prev) =>
        prev.map((p) => (p.id === projectId ? { ...p, isActive: nextActive } : p)),
      );
      pushToast(
        `Proyecto CT #${target.climatetradeProjectId} ${nextActive ? 'activado' : 'pausado'}`,
        nextActive ? 'success' : 'warning',
      );
    },
    [projects, pushToast],
  );

  const updateProject = useCallback(
    (projectId: string, input: UpdateProjectInput) => {
      const target = projects.find((p) => p.id === projectId);
      if (!target) return;
      setProjects((prev) =>
        prev.map((p) => {
          if (p.id === projectId) {
            return {
              ...p,
              pricePerTon: input.pricePerTon,
              availableTonsCo2: input.availableTonsCo2,
              isDefault: input.isDefault,
            };
          }
          return input.isDefault ? { ...p, isDefault: false } : p;
        }),
      );
      pushToast(`Proyecto CT #${target.climatetradeProjectId} actualizado`);
    },
    [projects, pushToast],
  );

  const inviteUser = useCallback(
    (input: InviteUserInput): AdminUser => {
      const linkedMerchant = input.merchantId
        ? merchants.find((m) => m.id === input.merchantId)
        : null;
      const isStaRole = input.role === 'SUPERADMIN' || input.role === 'STA_OPERATOR';
      const newUser: AdminUser = {
        id: `usr-${generateRandomHex(6)}`,
        fullName: input.fullName.trim(),
        initials: extractInitials(input.fullName),
        avatarTone: isStaRole ? 'mint' : 'sage',
        email: input.email.trim().toLowerCase(),
        role: input.role,
        merchantId: isStaRole ? null : (linkedMerchant?.id ?? null),
        merchantLabel: isStaRole
          ? 'Saving The Amazon (Global)'
          : (linkedMerchant?.name ?? 'Comercio Aliado'),
        isActive: true,
        createdAt: new Date().toISOString(),
      };
      setUsers((prev) => [newUser, ...prev]);
      pushToast(`Invitación enviada a ${newUser.email} (${newUser.role})`);
      return newUser;
    },
    [merchants, pushToast],
  );

  const toggleUserActive = useCallback(
    (userId: string) => {
      const target = users.find((u) => u.id === userId);
      if (!target) return;
      const nextActive = !target.isActive;
      setUsers((prev) =>
        prev.map((u) => (u.id === userId ? { ...u, isActive: nextActive } : u)),
      );
      pushToast(
        `${target.fullName} ${nextActive ? 'activado' : 'desactivado'}`,
        nextActive ? 'success' : 'warning',
      );
    },
    [users, pushToast],
  );

  const filteredCompensations = useMemo(() => {
    const wantTest = environment === 'SANDBOX';
    return compensations.filter((c) => c.isTest === wantTest);
  }, [compensations, environment]);

  const unresolvedDlqCount = useMemo(
    () => dlqEvents.filter((ev) => !ev.isResolved).length,
    [dlqEvents],
  );

  const value: TreetokensStoreValue = useMemo(
    () => ({
      environment,
      setEnvironment,
      period,
      setPeriod,
      merchants,
      apiKeys,
      compensations,
      filteredCompensations,
      ledger,
      dlqEvents,
      unresolvedDlqCount,
      projects,
      users,
      isSpotlightOpen,
      setSpotlightOpen,
      isNewMerchantModalOpen,
      setNewMerchantModalOpen,
      isInviteUserModalOpen,
      setInviteUserModalOpen,
      activeCertificateOrderId,
      setActiveCertificateOrderId,
      rotatedKeyModal,
      setRotatedKeyModal,
      toasts,
      pushToast,
      createMerchant,
      toggleMerchantStatus,
      updateMerchantRate,
      updateMerchantWebhook,
      rotateApiKey,
      registerPayment,
      retryDlqEvent,
      markDlqEventResolved,
      retryAllUnresolvedDlq,
      toggleProjectActive,
      updateProject,
      inviteUser,
      toggleUserActive,
    }),
    [
      environment,
      setEnvironment,
      period,
      merchants,
      apiKeys,
      compensations,
      filteredCompensations,
      ledger,
      dlqEvents,
      unresolvedDlqCount,
      projects,
      users,
      isSpotlightOpen,
      isNewMerchantModalOpen,
      isInviteUserModalOpen,
      activeCertificateOrderId,
      rotatedKeyModal,
      toasts,
      pushToast,
      createMerchant,
      toggleMerchantStatus,
      updateMerchantRate,
      updateMerchantWebhook,
      rotateApiKey,
      registerPayment,
      retryDlqEvent,
      markDlqEventResolved,
      retryAllUnresolvedDlq,
      toggleProjectActive,
      updateProject,
      inviteUser,
      toggleUserActive,
    ],
  );

  return (
    <TreetokensStoreContext.Provider value={value}>
      {children}
    </TreetokensStoreContext.Provider>
  );
}

export function useTreetokensStore(): TreetokensStoreValue {
  const ctx = useContext(TreetokensStoreContext);
  if (!ctx) {
    throw new Error('useTreetokensStore must be used inside TreetokensStoreProvider');
  }
  return ctx;
}
