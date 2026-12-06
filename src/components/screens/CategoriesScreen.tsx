import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { supabase, supabaseConfig } from '../../lib/supabase';
import type {
  DonationCategory,
  ExpenseCategory,
  ReceivingAccount,
  AccountOpeningBalance,
  AccountType,
} from '../../types/database';
import {
  extractSupabaseErrorMessage,
  validateReceivingAccountInput,
  validateAccountOpeningBalanceInput,
  computeAccountFundBalances,
  formatINR,
  formatIndianDisplayDate,
  getFinancialYear,
  type FundDonationInput,
  type FundExpenseInput,
} from '../../lib/domain-logic';
import { fetchAllPages } from '../../lib/supabase-pagination';
import {
  fetchAccountOpeningBalances,
  saveAccountOpeningBalance,
} from '../../lib/opening-balances';
import { Modal } from '../common/Modals';
import { FolderTree, Plus, Landmark, Wallet, AlertCircle, Pencil, Lock, IndianRupee } from 'lucide-react';

function isMissingRpcError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const obj = err as Record<string, unknown>;
  const code = typeof obj.code === 'string' ? obj.code : '';
  const message = typeof obj.message === 'string' ? obj.message.toLowerCase() : '';
  return (
    code === 'PGRST202' ||
    code === '42883' ||
    message.includes('could not find the function') ||
    (message.includes('function') && message.includes('does not exist'))
  );
}

function isPreviewModeSession(): boolean {
  if (typeof window !== 'undefined' && window.sessionStorage.getItem('cms_preview_persona')) {
    return true;
  }
  return !supabaseConfig.isConfigured || !supabaseConfig.hasAnonKey;
}

export const CategoriesScreen: React.FC = () => {
  const { activeChurch, activeRole, isPlatformAdmin } = useAuth();
  const canManageCategories = isPlatformAdmin || activeRole === 'accountant';

  const [categories, setCategories] = useState<DonationCategory[]>([]);
  const [expenseCategories, setExpenseCategories] = useState<ExpenseCategory[]>([]);
  const [accounts, setAccounts] = useState<ReceivingAccount[]>([]);
  const [openingBalances, setOpeningBalances] = useState<AccountOpeningBalance[]>([]);
  const [openingSchemaMissing, setOpeningSchemaMissing] = useState(false);
  const [fundDonations, setFundDonations] = useState<FundDonationInput[]>([]);
  const [fundExpenses, setFundExpenses] = useState<FundExpenseInput[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);

  // Donation Category Modal
  const [isCatModalOpen, setIsCatModalOpen] = useState(false);
  const [catName, setCatName] = useState('');

  // Expense Category Modal
  const [isExpCatModalOpen, setIsExpCatModalOpen] = useState(false);
  const [expCatName, setExpCatName] = useState('');

  const defaultFyStartDate = React.useMemo(() => getFinancialYear(new Date()).startDate, []);

  // Account Modal (Add & Edit)
  const [isAccModalOpen, setIsAccModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<ReceivingAccount | null>(null);
  const [accName, setAccName] = useState('');
  const [accType, setAccType] = useState<AccountType>('cash');
  const [bankName, setBankName] = useState('');
  const [accountNumberMask, setAccountNumberMask] = useState('');
  const [newAccOpeningBalance, setNewAccOpeningBalance] = useState('');
  const [newAccOpeningDate, setNewAccOpeningDate] = useState(defaultFyStartDate);
  const [newAccOpeningNotes, setNewAccOpeningNotes] = useState('');

  // Opening Balance Modal (Per Account)
  const [isBalanceModalOpen, setIsBalanceModalOpen] = useState(false);
  const [balanceTargetAccount, setBalanceTargetAccount] = useState<ReceivingAccount | null>(null);
  const [openingBalanceInput, setOpeningBalanceInput] = useState('');
  const [openingDateInput, setOpeningDateInput] = useState(defaultFyStartDate);
  const [openingNotesInput, setOpeningNotesInput] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isPreview = isPreviewModeSession();

  const fetchData = async () => {
    if (!activeChurch) {
      setIsLoading(false);
      return;
    }

    if (isPreview) {
      const now = new Date().toISOString();
      setCategories((prev) =>
        prev.length > 0
          ? prev
          : [
              { id: 'preview-cat-1', church_id: activeChurch.id, name: 'Tithe', is_active: true, created_at: now },
              { id: 'preview-cat-2', church_id: activeChurch.id, name: 'Building Fund', is_active: true, created_at: now },
            ]
      );
      setExpenseCategories((prev) =>
        prev.length > 0
          ? prev
          : [
              { id: 'preview-exp-1', church_id: activeChurch.id, name: 'Utilities & Electricity', is_active: true, created_at: now },
              { id: 'preview-exp-2', church_id: activeChurch.id, name: 'Building Maintenance', is_active: true, created_at: now },
            ]
      );
      setAccounts((prev) =>
        prev.length > 0
          ? prev
          : [
              {
                id: 'preview-acc-1',
                church_id: activeChurch.id,
                account_name: 'Church General Cash',
                account_type: 'cash',
                bank_name: null,
                account_number_mask: null,
                is_active: true,
                created_at: now,
              },
              {
                id: 'preview-acc-2',
                church_id: activeChurch.id,
                account_name: 'SBI Main Church Account',
                account_type: 'bank',
                bank_name: 'State Bank of India',
                account_number_mask: '•••• 8912',
                is_active: true,
                created_at: now,
              },
            ]
      );
      const { balances: previewBalances } = await fetchAccountOpeningBalances(null, activeChurch.id, {
        isPreview: true,
      });
      setOpeningBalances(previewBalances);
      setOpeningSchemaMissing(false);
      setFundDonations([]);
      setFundExpenses([]);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setPageError(null);

    try {
      const [
        { data: catData, error: catError },
        { data: expCatData, error: expCatError },
        { data: accData, error: accError },
        openingResult,
        allDonations,
        allExpenses,
      ] = await Promise.all([
        supabase
          .from('donation_categories')
          .select('*')
          .eq('church_id', activeChurch.id)
          .order('name'),
        supabase
          .from('expense_categories')
          .select('*')
          .eq('church_id', activeChurch.id)
          .order('name'),
        supabase
          .from('receiving_accounts')
          .select('*')
          .eq('church_id', activeChurch.id)
          .order('account_name'),
        fetchAccountOpeningBalances(supabase, activeChurch.id),
        fetchAllPages<FundDonationInput>((from, to) =>
          supabase
            .from('donations')
            .select('amount, donation_date, receiving_account_id, deleted_at')
            .eq('church_id', activeChurch.id)
            .is('deleted_at', null)
            .order('donation_date', { ascending: true })
            .order('id', { ascending: true })
            .range(from, to)
        ),
        fetchAllPages<FundExpenseInput>((from, to) =>
          supabase
            .from('expenses')
            .select('amount, expense_date, paid_from_account_id, deleted_at')
            .eq('church_id', activeChurch.id)
            .is('deleted_at', null)
            .order('expense_date', { ascending: true })
            .order('id', { ascending: true })
            .range(from, to)
        ),
      ]);

      if (catError) throw catError;
      if (expCatError) throw expCatError;
      if (accError) throw accError;

      setCategories((catData || []) as DonationCategory[]);
      setExpenseCategories((expCatData || []) as ExpenseCategory[]);
      setAccounts((accData || []) as ReceivingAccount[]);
      setOpeningBalances(openingResult.balances);
      setOpeningSchemaMissing(openingResult.schemaMissing);
      setFundDonations(allDonations);
      setFundExpenses(allExpenses);
    } catch (err: unknown) {
      console.error('Error fetching categories & accounts:', err);
      setPageError(extractSupabaseErrorMessage(err, 'Unable to load categories and accounts.'));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void fetchData();
  }, [activeChurch?.id]);

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageCategories) return;
    if (!activeChurch) {
      setErrorMsg('No active church is selected.');
      return;
    }

    const trimmed = catName.trim();
    if (!trimmed) {
      setErrorMsg('Category name is required.');
      return;
    }

    if (categories.some((c) => c.name.trim().toLowerCase() === trimmed.toLowerCase())) {
      setErrorMsg(`A donation category named "${trimmed}" already exists for this church.`);
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      if (isPreview) {
        const created: DonationCategory = {
          id: `preview-cat-${Date.now()}`,
          church_id: activeChurch.id,
          name: trimmed,
          is_active: true,
          created_at: new Date().toISOString(),
        };
        setCategories((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
        setIsCatModalOpen(false);
        setCatName('');
        return;
      }

      const { error } = await supabase.from('donation_categories').insert({
        church_id: activeChurch.id,
        name: trimmed,
        is_active: true,
      });

      if (error) throw error;

      setIsCatModalOpen(false);
      setCatName('');
      await fetchData();
    } catch (err: unknown) {
      setErrorMsg(extractSupabaseErrorMessage(err, 'Failed to add donation category.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCreateExpenseCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageCategories) return;
    if (!activeChurch) {
      setErrorMsg('No active church is selected.');
      return;
    }

    const trimmed = expCatName.trim();
    if (!trimmed) {
      setErrorMsg('Expense category name is required.');
      return;
    }

    if (expenseCategories.some((c) => c.name.trim().toLowerCase() === trimmed.toLowerCase())) {
      setErrorMsg(`An expense category named "${trimmed}" already exists for this church.`);
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      if (isPreview) {
        const created: ExpenseCategory = {
          id: `preview-exp-${Date.now()}`,
          church_id: activeChurch.id,
          name: trimmed,
          is_active: true,
          created_at: new Date().toISOString(),
        };
        setExpenseCategories((prev) =>
          [...prev, created].sort((a, b) => a.name.localeCompare(b.name))
        );
        setIsExpCatModalOpen(false);
        setExpCatName('');
        return;
      }

      const { error } = await supabase.from('expense_categories').insert({
        church_id: activeChurch.id,
        name: trimmed,
        is_active: true,
      });

      if (error) throw error;

      setIsExpCatModalOpen(false);
      setExpCatName('');
      await fetchData();
    } catch (err: unknown) {
      const msg = extractSupabaseErrorMessage(err, 'Failed to add expense category.');
      if (msg.includes('uq_expense_categories_church_name') || msg.toLowerCase().includes('duplicate')) {
        setErrorMsg(`An expense category named "${trimmed}" already exists for this church.`);
      } else {
        setErrorMsg(msg);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const openAddAccountModal = () => {
    if (!canManageCategories) return;
    setErrorMsg(null);
    setEditingAccount(null);
    setAccName('');
    setAccType('cash');
    setBankName('');
    setAccountNumberMask('');
    setNewAccOpeningBalance('');
    setNewAccOpeningDate(defaultFyStartDate);
    setNewAccOpeningNotes('');
    setIsAccModalOpen(true);
  };

  const openEditAccountModal = (account: ReceivingAccount) => {
    if (!canManageCategories) return;
    setErrorMsg(null);
    setEditingAccount(account);
    setAccName(account.account_name);
    setAccType(account.account_type);
    setBankName(account.bank_name || '');
    setAccountNumberMask(account.account_number_mask || '');
    setIsAccModalOpen(true);
  };

  const openOpeningBalanceModal = (account: ReceivingAccount) => {
    if (!canManageCategories) return;
    const existing = openingBalances.find((b) => b.receiving_account_id === account.id);
    setErrorMsg(null);
    setBalanceTargetAccount(account);
    setOpeningBalanceInput(existing ? String(existing.opening_balance) : '');
    setOpeningDateInput(existing?.opening_date || defaultFyStartDate);
    setOpeningNotesInput(existing?.notes || '');
    setIsBalanceModalOpen(true);
  };

  const handleSaveOpeningBalance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageCategories || !balanceTargetAccount || !activeChurch) return;

    const validation = validateAccountOpeningBalanceInput({
      openingBalance: openingBalanceInput,
      openingDate: openingDateInput,
      notes: openingNotesInput,
      defaultOpeningDate: defaultFyStartDate,
    });

    if (!validation.valid) {
      setErrorMsg(validation.error || 'Please check the opening balance details.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      const saved = await saveAccountOpeningBalance(isPreview ? null : supabase, {
        churchId: activeChurch.id,
        receivingAccountId: balanceTargetAccount.id,
        openingBalance: validation.normalized.opening_balance,
        openingDate: validation.normalized.opening_date,
        notes: validation.normalized.notes,
        isPreview,
      });

      setOpeningBalances((prev) => {
        const exists = prev.some((b) => b.receiving_account_id === saved.receiving_account_id);
        return exists
          ? prev.map((b) => (b.receiving_account_id === saved.receiving_account_id ? saved : b))
          : [...prev, saved];
      });
      setOpeningSchemaMissing(false);
      setIsBalanceModalOpen(false);
      setBalanceTargetAccount(null);
    } catch (err: unknown) {
      setErrorMsg(extractSupabaseErrorMessage(err, 'Failed to save opening balance.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageCategories) return;
    if (!activeChurch) {
      setErrorMsg('No active church is selected. Please select a church and try again.');
      return;
    }

    const validation = validateReceivingAccountInput({
      accountName: accName,
      accountType: accType,
      bankName,
      accountNumberMask,
      existingAccounts: accounts,
      editingAccountId: editingAccount?.id || null,
    });

    if (!validation.valid) {
      setErrorMsg(validation.error || 'Please verify the account details.');
      return;
    }

    const hasInitialOpeningInput =
      !editingAccount &&
      (newAccOpeningBalance.trim() !== '' || newAccOpeningNotes.trim() !== '');
    const openingValidation = hasInitialOpeningInput
      ? validateAccountOpeningBalanceInput({
          openingBalance: newAccOpeningBalance,
          openingDate: newAccOpeningDate,
          notes: newAccOpeningNotes,
          defaultOpeningDate: defaultFyStartDate,
        })
      : null;

    if (openingValidation && !openingValidation.valid) {
      setErrorMsg(openingValidation.error || 'Please verify the opening balance amount and date.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      const { account_name, account_type, bank_name, account_number_mask } = validation.normalized;

      if (isPreview) {
        if (editingAccount) {
          setAccounts((prev) =>
            prev
              .map((a) =>
                a.id === editingAccount.id
                  ? { ...a, account_name, account_type, bank_name, account_number_mask }
                  : a
              )
              .sort((a, b) => a.account_name.localeCompare(b.account_name))
          );
        } else {
          const createdId = `preview-acc-${Date.now()}`;
          const created: ReceivingAccount = {
            id: createdId,
            church_id: activeChurch.id,
            account_name,
            account_type,
            bank_name,
            account_number_mask,
            is_active: true,
            created_at: new Date().toISOString(),
          };
          setAccounts((prev) =>
            [...prev, created].sort((a, b) => a.account_name.localeCompare(b.account_name))
          );

          if (openingValidation && openingValidation.normalized.opening_balance > 0) {
            const savedOb = await saveAccountOpeningBalance(null, {
              churchId: activeChurch.id,
              receivingAccountId: createdId,
              openingBalance: openingValidation.normalized.opening_balance,
              openingDate: openingValidation.normalized.opening_date,
              notes: openingValidation.normalized.notes,
              isPreview: true,
            });
            setOpeningBalances((prev) => [...prev, savedOb]);
          }
        }

        setIsAccModalOpen(false);
        setEditingAccount(null);
        setAccName('');
        setAccType('cash');
        setBankName('');
        setAccountNumberMask('');
        setNewAccOpeningBalance('');
        setNewAccOpeningDate(defaultFyStartDate);
        setNewAccOpeningNotes('');
        return;
      }

      if (editingAccount) {
        const { error: rpcError } = await supabase.rpc('update_receiving_account', {
          p_account_id: editingAccount.id,
          p_account_name: account_name,
          p_account_type: account_type,
          p_bank_name: bank_name,
          p_account_number_mask: account_number_mask,
        });

        if (rpcError) {
          if (isMissingRpcError(rpcError)) {
            const { error: updateError } = await supabase
              .from('receiving_accounts')
              .update({
                account_name,
                account_type,
                bank_name,
                account_number_mask,
              })
              .eq('id', editingAccount.id);

            if (updateError) throw updateError;
          } else {
            throw rpcError;
          }
        }
      } else {
        let createdAccountId: string | null = null;
        const { data: rpcData, error: rpcError } = await supabase.rpc('create_receiving_account', {
          p_church_id: activeChurch.id,
          p_account_name: account_name,
          p_account_type: account_type,
          p_bank_name: bank_name,
          p_account_number_mask: account_number_mask,
        });

        if (rpcError) {
          if (isMissingRpcError(rpcError)) {
            const { data: insertedRow, error: insertError } = await supabase
              .from('receiving_accounts')
              .insert({
                church_id: activeChurch.id,
                account_name,
                account_type,
                bank_name,
                account_number_mask,
                is_active: true,
              })
              .select('id')
              .single();

            if (insertError) throw insertError;
            createdAccountId = (insertedRow as { id?: string } | null)?.id || null;
          } else {
            throw rpcError;
          }
        } else if (rpcData && typeof rpcData === 'object') {
          createdAccountId = (rpcData as { id?: string }).id || null;
        }

        if (createdAccountId && openingValidation) {
          await saveAccountOpeningBalance(supabase, {
            churchId: activeChurch.id,
            receivingAccountId: createdAccountId,
            openingBalance: openingValidation.normalized.opening_balance,
            openingDate: openingValidation.normalized.opening_date,
            notes: openingValidation.normalized.notes,
          });
        }
      }

      setIsAccModalOpen(false);
      setEditingAccount(null);
      setAccName('');
      setAccType('cash');
      setBankName('');
      setAccountNumberMask('');
      setNewAccOpeningBalance('');
      setNewAccOpeningDate(defaultFyStartDate);
      setNewAccOpeningNotes('');
      await fetchData();
    } catch (err: unknown) {
      setErrorMsg(
        extractSupabaseErrorMessage(
          err,
          editingAccount ? 'Failed to update account.' : 'Failed to add account.'
        )
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const toggleCategoryStatus = async (category: DonationCategory) => {
    if (!canManageCategories) return;
    setPageError(null);
    if (isPreview) {
      setCategories((prev) =>
        prev.map((c) => (c.id === category.id ? { ...c, is_active: !c.is_active } : c))
      );
      return;
    }
    setTogglingId(category.id);
    try {
      const { error } = await supabase
        .from('donation_categories')
        .update({ is_active: !category.is_active })
        .eq('id', category.id);
      if (error) throw error;
      await fetchData();
    } catch (err: unknown) {
      setPageError(extractSupabaseErrorMessage(err, 'Failed to update donation category status.'));
    } finally {
      setTogglingId(null);
    }
  };

  const toggleExpenseCategoryStatus = async (category: ExpenseCategory) => {
    if (!canManageCategories) return;
    setPageError(null);
    if (isPreview) {
      setExpenseCategories((prev) =>
        prev.map((c) => (c.id === category.id ? { ...c, is_active: !c.is_active } : c))
      );
      return;
    }
    setTogglingId(category.id);
    try {
      const { error } = await supabase
        .from('expense_categories')
        .update({ is_active: !category.is_active })
        .eq('id', category.id);
      if (error) throw error;
      await fetchData();
    } catch (err: unknown) {
      setPageError(extractSupabaseErrorMessage(err, 'Failed to update expense category status.'));
    } finally {
      setTogglingId(null);
    }
  };

  const toggleAccountStatus = async (account: ReceivingAccount) => {
    if (!canManageCategories) return;
    setPageError(null);
    const nextActive = !account.is_active;
    if (isPreview) {
      setAccounts((prev) =>
        prev.map((a) => (a.id === account.id ? { ...a, is_active: nextActive } : a))
      );
      return;
    }
    setTogglingId(account.id);
    try {
      const { error: rpcError } = await supabase.rpc('toggle_receiving_account_status', {
        p_account_id: account.id,
        p_is_active: nextActive,
      });

      if (rpcError) {
        if (isMissingRpcError(rpcError)) {
          const { error: updateError } = await supabase
            .from('receiving_accounts')
            .update({ is_active: nextActive })
            .eq('id', account.id);
          if (updateError) throw updateError;
        } else {
          throw rpcError;
        }
      }
      await fetchData();
    } catch (err: unknown) {
      setPageError(extractSupabaseErrorMessage(err, 'Failed to update account status.'));
    } finally {
      setTogglingId(null);
    }
  };

  const formatAccountDetail = (account: ReceivingAccount): string => {
    if (account.account_type === 'bank') {
      if (account.bank_name && account.account_number_mask) {
        return `${account.bank_name} (${account.account_number_mask})`;
      }
      if (account.bank_name) return account.bank_name;
      if (account.account_number_mask) return `Bank (${account.account_number_mask})`;
      return 'Bank Account';
    }
    return 'Cash Box';
  };

  const liveFundSummary = React.useMemo(
    () =>
      computeAccountFundBalances({
        accounts,
        openingBalances,
        donations: fundDonations,
        expenses: fundExpenses,
        periodStart: '0001-01-01',
        periodEnd: '9999-12-31',
      }),
    [accounts, openingBalances, fundDonations, fundExpenses]
  );

  const accountSummaryById = React.useMemo(() => {
    const map = new Map<string, (typeof liveFundSummary.accounts)[number]>();
    for (const row of liveFundSummary.accounts) {
      map.set(row.accountId, row);
    }
    return map;
  }, [liveFundSummary]);

  return (
    <div className="space-y-8">
      {!canManageCategories && (
        <div className="bg-indigo-950/30 border border-indigo-500/20 rounded-2xl p-4 text-xs text-slate-300 flex items-start gap-2.5">
          <Lock className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
          <div>
            <strong className="text-white block">View-Only Categories &amp; Accounts</strong>
            <span className="text-[11px] text-slate-400">
              Only Platform Admins and Accountants can add, edit, or activate/deactivate categories and accounts.
            </span>
          </div>
        </div>
      )}

      {pageError && (
        <div className="flex items-start gap-2.5 bg-red-500/10 border border-red-500/30 text-red-300 text-xs p-3.5 rounded-xl">
          <AlertCircle className="w-4 h-4 shrink-0 text-red-400 mt-0.5" />
          <span className="flex-1">{pageError}</span>
          <button
            type="button"
            onClick={() => setPageError(null)}
            className="text-red-200 hover:text-white underline text-[11px] cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 1. DONATION CATEGORIES */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-white tracking-tight flex items-center gap-2">
              <FolderTree className="w-5 h-5 text-sky-400" />
              <span>Donation Categories</span>
            </h2>
            <p className="text-xs text-slate-400">
              Only active categories can be chosen for new donations in{' '}
              <strong className="text-slate-200">{activeChurch?.name}</strong>. Deactivation preserves historical references.
            </p>
          </div>

          {canManageCategories && (
            <button
              type="button"
              onClick={() => {
                setErrorMsg(null);
                setCatName('');
                setIsCatModalOpen(true);
              }}
              className="bg-sky-600 hover:bg-sky-500 text-white font-semibold text-xs py-2 px-3.5 rounded-xl flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap self-start sm:self-auto"
            >
              <Plus className="w-4 h-4" />
              <span>Add Donation Category</span>
            </button>
          )}
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-950/60 text-slate-400 font-medium">
                <th className="py-2.5 px-4">Category Name</th>
                <th className="py-2.5 px-4 text-center">Status</th>
                {canManageCategories && <th className="py-2.5 px-4 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-slate-300">
              {isLoading ? (
                <tr>
                  <td colSpan={canManageCategories ? 3 : 2} className="py-6 text-center text-slate-500">
                    Loading donation categories...
                  </td>
                </tr>
              ) : categories.length === 0 ? (
                <tr>
                  <td colSpan={canManageCategories ? 3 : 2} className="py-6 text-center text-slate-500">
                    No donation categories created for this church yet.
                  </td>
                </tr>
              ) : (
                categories.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-800/40">
                    <td className="py-2.5 px-4 font-semibold text-white">{c.name}</td>
                    <td className="py-2.5 px-4 text-center font-mono text-[11px] font-semibold">
                      <span className={c.is_active ? 'text-emerald-400' : 'text-slate-500'}>
                        {c.is_active ? 'ACTIVE' : 'INACTIVE'}
                      </span>
                    </td>
                    {canManageCategories && (
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          disabled={togglingId === c.id}
                          onClick={() => toggleCategoryStatus(c)}
                          className="text-xs text-sky-400 hover:text-sky-300 underline font-medium cursor-pointer disabled:opacity-50"
                        >
                          {togglingId === c.id ? 'Updating...' : c.is_active ? 'Deactivate' : 'Activate'}
                        </button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 2. EXPENSE CATEGORIES (PER-CHURCH) */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-white tracking-tight flex items-center gap-2">
              <Wallet className="w-5 h-5 text-amber-400" />
              <span>Expense Categories</span>
            </h2>
            <p className="text-xs text-slate-400">
              Church-specific expense categories for{' '}
              <strong className="text-slate-200">{activeChurch?.name}</strong> (e.g., Utilities, Staff Salaries, Maintenance).
            </p>
          </div>

          {canManageCategories && (
            <button
              type="button"
              onClick={() => {
                setErrorMsg(null);
                setExpCatName('');
                setIsExpCatModalOpen(true);
              }}
              className="bg-amber-600 hover:bg-amber-500 text-white font-semibold text-xs py-2 px-3.5 rounded-xl flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap self-start sm:self-auto"
            >
              <Plus className="w-4 h-4" />
              <span>Add Expense Category</span>
            </button>
          )}
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-950/60 text-slate-400 font-medium">
                <th className="py-2.5 px-4">Expense Category Name</th>
                <th className="py-2.5 px-4 text-center">Status</th>
                {canManageCategories && <th className="py-2.5 px-4 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-slate-300">
              {isLoading ? (
                <tr>
                  <td colSpan={canManageCategories ? 3 : 2} className="py-6 text-center text-slate-500">
                    Loading expense categories...
                  </td>
                </tr>
              ) : expenseCategories.length === 0 ? (
                <tr>
                  <td colSpan={canManageCategories ? 3 : 2} className="py-6 text-center text-slate-500">
                    No expense categories defined for this church yet.
                  </td>
                </tr>
              ) : (
                expenseCategories.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-800/40">
                    <td className="py-2.5 px-4 font-semibold text-white">{c.name}</td>
                    <td className="py-2.5 px-4 text-center font-mono text-[11px] font-semibold">
                      <span className={c.is_active ? 'text-emerald-400' : 'text-slate-500'}>
                        {c.is_active ? 'ACTIVE' : 'INACTIVE'}
                      </span>
                    </td>
                    {canManageCategories && (
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          disabled={togglingId === c.id}
                          onClick={() => toggleExpenseCategoryStatus(c)}
                          className="text-xs text-sky-400 hover:text-sky-300 underline font-medium cursor-pointer disabled:opacity-50"
                        >
                          {togglingId === c.id ? 'Updating...' : c.is_active ? 'Deactivate' : 'Activate'}
                        </button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 3. CASH & BANK ACCOUNTS + OPENING BALANCES */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-white tracking-tight flex items-center gap-2">
              <Landmark className="w-5 h-5 text-emerald-400" />
              <span>Cash &amp; Bank Accounts &amp; Opening Balances</span>
            </h2>
            <p className="text-xs text-slate-400">
              Manage cash boxes, bank accounts, and baseline opening fund balances for{' '}
              <strong className="text-slate-200">{activeChurch?.name}</strong>.
            </p>
          </div>

          {canManageCategories && (
            <button
              type="button"
              onClick={openAddAccountModal}
              className="bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs py-2 px-3.5 rounded-xl flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap self-start sm:self-auto shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Add Account</span>
            </button>
          )}
        </div>

        {openingSchemaMissing && (
          <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3.5 text-xs text-amber-200 flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span>
              The <code className="font-mono text-amber-100">account_opening_balances</code> database
              table is not yet installed. Apply the SQL schema update in Supabase to save opening
              balances.
            </span>
          </div>
        )}

        {/* Fund Summary Bar */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-800">
          <div className="p-4 space-y-1">
            <span className="text-[11px] text-slate-400 font-medium block">
              Total Opening Balances
            </span>
            <div className="text-base font-bold font-mono tabular-nums text-white">
              {isLoading ? '—' : formatINR(liveFundSummary.totals.openingBalance)}
            </div>
          </div>
          <div className="p-4 space-y-1">
            <span className="text-[11px] text-slate-400 font-medium block">
              Collections (Since Opening)
            </span>
            <div className="text-base font-bold font-mono tabular-nums text-emerald-400">
              {isLoading ? '—' : formatINR(liveFundSummary.totals.collections)}
            </div>
          </div>
          <div className="p-4 space-y-1">
            <span className="text-[11px] text-slate-400 font-medium block">
              Expenses (Since Opening)
            </span>
            <div className="text-base font-bold font-mono tabular-nums text-amber-400">
              {isLoading ? '—' : formatINR(liveFundSummary.totals.expenses)}
            </div>
          </div>
          <div className="p-4 space-y-1">
            <span className="text-[11px] text-slate-400 font-medium block">
              Current Available Fund
            </span>
            <div
              className={`text-base font-bold font-mono tabular-nums ${
                liveFundSummary.totals.closingBalance >= 0 ? 'text-sky-400' : 'text-rose-400'
              }`}
            >
              {isLoading ? '—' : formatINR(liveFundSummary.totals.closingBalance)}
            </div>
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/60 text-slate-400 font-medium">
                  <th className="py-2.5 px-4">Account Name</th>
                  <th className="py-2.5 px-4">Type</th>
                  <th className="py-2.5 px-4">Bank / Mask</th>
                  <th className="py-2.5 px-4 text-right">Opening Balance</th>
                  <th className="py-2.5 px-4 text-right">Current Fund Balance</th>
                  <th className="py-2.5 px-4 text-center">Status</th>
                  {canManageCategories && <th className="py-2.5 px-4 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-slate-300">
                {isLoading ? (
                  <tr>
                    <td colSpan={canManageCategories ? 7 : 6} className="py-6 text-center text-slate-500">
                      Loading church accounts...
                    </td>
                  </tr>
                ) : accounts.length === 0 ? (
                  <tr>
                    <td colSpan={canManageCategories ? 7 : 6} className="py-6 text-center text-slate-500">
                      No cash or bank accounts configured for this church yet.
                    </td>
                  </tr>
                ) : (
                  accounts.map((a) => {
                    const fundRow = accountSummaryById.get(a.id);
                    const openingAmt = fundRow?.baseOpeningBalance ?? 0;
                    const closingAmt = fundRow?.closingBalance ?? 0;
                    return (
                      <tr key={a.id} className="hover:bg-slate-800/40">
                        <td className="py-2.5 px-4">
                          <div className="font-semibold text-white">{a.account_name}</div>
                          {fundRow?.openingNotes && (
                            <div className="text-[11px] text-slate-400 truncate max-w-xs">
                              {fundRow.openingNotes}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-4 uppercase font-mono text-slate-400">
                          {a.account_type}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-slate-300">
                          {formatAccountDetail(a)}
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <div className="font-mono tabular-nums font-semibold text-white">
                            {formatINR(openingAmt)}
                          </div>
                          <div className="text-[10px] text-slate-400 font-mono tabular-nums">
                            {fundRow?.baseOpeningDate
                              ? `As of ${formatIndianDisplayDate(fundRow.baseOpeningDate)}`
                              : 'Not set'}
                          </div>
                        </td>
                        <td
                          className={`py-2.5 px-4 text-right font-mono tabular-nums font-bold whitespace-nowrap ${
                            closingAmt >= 0 ? 'text-sky-400' : 'text-rose-400'
                          }`}
                        >
                          {formatINR(closingAmt)}
                        </td>
                        <td className="py-2.5 px-4 text-center font-mono text-[11px] font-semibold">
                          <span className={a.is_active ? 'text-emerald-400' : 'text-slate-500'}>
                            {a.is_active ? 'ACTIVE' : 'INACTIVE'}
                          </span>
                        </td>
                        {canManageCategories && (
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() => openOpeningBalanceModal(a)}
                                className="text-xs text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-1 font-medium cursor-pointer whitespace-nowrap"
                                title="Set or update opening balance"
                              >
                                <IndianRupee className="w-3 h-3" />
                                <span>{fundRow?.hasOpeningRecord ? 'Edit Balance' : 'Set Balance'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditAccountModal(a)}
                                className="text-xs text-slate-300 hover:text-white inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                title="Edit Account"
                              >
                                <Pencil className="w-3 h-3" />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                disabled={togglingId === a.id}
                                onClick={() => toggleAccountStatus(a)}
                                className="text-xs text-sky-400 hover:text-sky-300 underline font-medium cursor-pointer disabled:opacity-50 whitespace-nowrap"
                              >
                                {togglingId === a.id
                                  ? 'Updating...'
                                  : a.is_active
                                  ? 'Deactivate'
                                  : 'Activate'}
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* CREATE DONATION CATEGORY MODAL */}
      {isCatModalOpen && (
        <Modal
          isOpen={isCatModalOpen}
          onClose={() => setIsCatModalOpen(false)}
          title="Add Donation Category"
          maxWidth="sm"
        >
          <form onSubmit={handleCreateCategory} className="space-y-4 text-xs">
            {errorMsg && (
              <div className="p-3 bg-red-500/10 border border-red-500/30 text-red-300 rounded-xl">
                {errorMsg}
              </div>
            )}
            <div>
              <label className="block text-slate-300 font-medium mb-1">Category Name</label>
              <input
                type="text"
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                required
                placeholder="e.g. Building Fund"
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-sky-500"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setIsCatModalOpen(false)}
                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-3.5 py-1.5 bg-sky-600 hover:bg-sky-500 text-white font-semibold rounded-lg cursor-pointer disabled:opacity-50"
              >
                {isSubmitting ? 'Saving...' : 'Add Category'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* CREATE EXPENSE CATEGORY MODAL */}
      {isExpCatModalOpen && (
        <Modal
          isOpen={isExpCatModalOpen}
          onClose={() => setIsExpCatModalOpen(false)}
          title={`Add Expense Category · ${activeChurch?.code || 'Church'}`}
          maxWidth="sm"
        >
          <form onSubmit={handleCreateExpenseCategory} className="space-y-4 text-xs">
            {errorMsg && (
              <div className="p-3 bg-red-500/10 border border-red-500/30 text-red-300 rounded-xl">
                {errorMsg}
              </div>
            )}
            <p className="text-[11px] text-slate-400">
              This category will belong strictly to <strong className="text-slate-200">{activeChurch?.name}</strong>.
            </p>
            <div>
              <label className="block text-slate-300 font-medium mb-1">Expense Category Name</label>
              <input
                type="text"
                value={expCatName}
                onChange={(e) => setExpCatName(e.target.value)}
                required
                placeholder="e.g. Utilities & Electricity"
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-amber-500"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setIsExpCatModalOpen(false)}
                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-500 text-white font-semibold rounded-lg cursor-pointer disabled:opacity-50"
              >
                {isSubmitting ? 'Saving...' : 'Add Expense Category'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* CREATE / EDIT ACCOUNT MODAL */}
      {isAccModalOpen && (
        <Modal
          isOpen={isAccModalOpen}
          onClose={() => {
            setIsAccModalOpen(false);
            setEditingAccount(null);
          }}
          title={editingAccount ? 'Edit Cash / Bank Account' : 'Add Cash / Bank Account'}
          maxWidth="sm"
        >
          <form onSubmit={handleSaveAccount} className="space-y-4 text-xs">
            {errorMsg && (
              <div className="p-3 bg-red-500/10 border border-red-500/30 text-red-300 rounded-xl leading-relaxed">
                {errorMsg}
              </div>
            )}
            <div>
              <label className="block text-slate-300 font-medium mb-1">
                Account Name <span className="text-red-400">*</span>
              </label>
              <input
                type="text"
                value={accName}
                onChange={(e) => {
                  setAccName(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                required
                placeholder="e.g. SBI Main Account or Cash Box"
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label className="block text-slate-300 font-medium mb-1">Account Type</label>
              <select
                value={accType}
                onChange={(e) => setAccType(e.target.value as AccountType)}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-sky-500"
              >
                <option value="cash">Cash Box</option>
                <option value="bank">Bank Account</option>
              </select>
            </div>
            {accType === 'bank' && (
              <>
                <div>
                  <label className="block text-slate-300 font-medium mb-1">Bank Name</label>
                  <input
                    type="text"
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                    placeholder="e.g. State Bank of India"
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-sky-500"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-medium mb-1">Account Number Mask</label>
                  <input
                    type="text"
                    value={accountNumberMask}
                    onChange={(e) => setAccountNumberMask(e.target.value)}
                    placeholder="e.g. •••• 8912"
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white font-mono focus:outline-none focus:border-sky-500"
                  />
                </div>
              </>
            )}
            {!editingAccount && (
              <div className="pt-3 border-t border-slate-800 space-y-3">
                <div className="text-[11px] font-semibold text-slate-200">
                  Initial Opening Balance (Optional)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-300 font-medium mb-1">
                      Opening Balance (₹)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={newAccOpeningBalance}
                      onChange={(e) => {
                        setNewAccOpeningBalance(e.target.value);
                        if (errorMsg) setErrorMsg(null);
                      }}
                      placeholder="0.00"
                      className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white font-mono tabular-nums focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-300 font-medium mb-1">
                      Effective From Date
                    </label>
                    <input
                      type="date"
                      value={newAccOpeningDate}
                      onChange={(e) => setNewAccOpeningDate(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white font-mono focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-slate-300 font-medium mb-1">
                    Opening Notes (Optional)
                  </label>
                  <input
                    type="text"
                    value={newAccOpeningNotes}
                    onChange={(e) => setNewAccOpeningNotes(e.target.value)}
                    placeholder="e.g. Carried forward from FY 2025-26"
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>
            )}
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setIsAccModalOpen(false);
                  setEditingAccount(null);
                }}
                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold rounded-lg cursor-pointer disabled:opacity-50"
              >
                {isSubmitting ? 'Saving...' : editingAccount ? 'Save Changes' : 'Add Account'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* MANAGE ACCOUNT OPENING BALANCE MODAL */}
      {isBalanceModalOpen && balanceTargetAccount && (
        <Modal
          isOpen={isBalanceModalOpen}
          onClose={() => {
            setIsBalanceModalOpen(false);
            setBalanceTargetAccount(null);
          }}
          title={`Opening Balance · ${balanceTargetAccount.account_name}`}
          maxWidth="sm"
        >
          <form onSubmit={handleSaveOpeningBalance} className="space-y-4 text-xs">
            {errorMsg && (
              <div className="p-3 bg-red-500/10 border border-red-500/30 text-red-300 rounded-xl leading-relaxed">
                {errorMsg}
              </div>
            )}
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Enter the starting cash or bank balance as of the effective date. Collections and
              expenses recorded on or after this date automatically carry forward into future
              Financial Years.
            </p>
            <div>
              <label className="block text-slate-300 font-medium mb-1">
                Opening Balance (₹) <span className="text-red-400">*</span>
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={openingBalanceInput}
                onChange={(e) => {
                  setOpeningBalanceInput(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                required
                placeholder="0.00"
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white font-mono tabular-nums focus:outline-none focus:border-emerald-500"
              />
            </div>
            <div>
              <label className="block text-slate-300 font-medium mb-1">
                Effective As Of Date <span className="text-red-400">*</span>
              </label>
              <input
                type="date"
                value={openingDateInput}
                onChange={(e) => {
                  setOpeningDateInput(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                required
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white font-mono focus:outline-none focus:border-emerald-500"
              />
            </div>
            <div>
              <label className="block text-slate-300 font-medium mb-1">
                Reference Notes <span className="text-slate-500 font-normal">(Optional)</span>
              </label>
              <input
                type="text"
                value={openingNotesInput}
                onChange={(e) => setOpeningNotesInput(e.target.value)}
                placeholder="e.g. FY 2025-26 audited closing cash balance"
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-emerald-500"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setIsBalanceModalOpen(false);
                  setBalanceTargetAccount(null);
                }}
                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold rounded-lg cursor-pointer disabled:opacity-50"
              >
                {isSubmitting ? 'Saving...' : 'Save Opening Balance'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};
