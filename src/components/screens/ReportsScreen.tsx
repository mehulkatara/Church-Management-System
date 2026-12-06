import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import type {
  Donation,
  Expense,
  Member,
  DonationCategory,
  ExpenseCategory,
  ReceivingAccount,
  AccountOpeningBalance,
} from '../../types/database';
import {
  getFinancialYear,
  buildDynamicFinancialYearOptions,
  resolveActiveFinancialYearSelection,
  formatINR,
  formatReceiptDisplay,
  sanitizeExcelCell,
  buildCategoryBreakdown,
  buildExpenseCategoryBreakdown,
  buildMonthlyCashFlowTrend,
  isDateWithinRange,
  formatIndianDisplayDate,
  resolveReportDateRange,
  canGenerateBulkFinancialReports,
  getEarliestOpeningBalanceDate,
  computeAccountFundBalances,
} from '../../lib/domain-logic';
import { fetchAccountOpeningBalances } from '../../lib/opening-balances';
import { fetchAllPages } from '../../lib/supabase-pagination';
import {
  discoverDonationFinancialYearInputs,
  discoverExpenseFinancialYearInputs,
} from '../../lib/financial-year-discovery';
import {
  exportFinancialReportPdf,
  type PdfTableColumn,
} from '../../lib/pdf-report-renderer';
import * as XLSX from 'xlsx';
import {
  FileSpreadsheet,
  Download,
  CheckCircle,
  AlertCircle,
  Loader2,
} from 'lucide-react';

type ReportType =
  | 'member_statement'
  | 'account_transactions'
  | 'category_donations'
  | 'transaction_register'
  | 'fy_summary'
  | 'account_fund_balances'
  | 'member_directory'
  | 'expense_register'
  | 'category_expenses'
  | 'income_vs_expense';

export const ReportsScreen: React.FC = () => {
  const { activeChurch, activeRole, isPlatformAdmin, user } = useAuth();

  const isStaff = canGenerateBulkFinancialReports(activeRole) || isPlatformAdmin;
  const isMember = !isStaff;

  const activeCurrentFy = useMemo(() => getFinancialYear(new Date()), []);
  const [discoveredDonationFys, setDiscoveredDonationFys] = useState<string[]>([]);
  const [discoveredExpenseFys, setDiscoveredExpenseFys] = useState<string[]>([]);
  const [selectedFy, setSelectedFy] = useState(() => getFinancialYear(new Date()).fyCode);
  const [dateFrom, setDateFrom] = useState(() => getFinancialYear(new Date()).startDate);
  const [dateTo, setDateTo] = useState(() => getFinancialYear(new Date()).endDate);
  const hasUserSelectedFyRef = useRef(false);
  const [reportType, setReportType] = useState<ReportType>(
    isMember ? 'member_statement' : 'transaction_register'
  );

  useEffect(() => {
    if (isMember && reportType !== 'member_statement') {
      setReportType('member_statement');
    }
  }, [isMember, reportType]);

  const [openingBalances, setOpeningBalances] = useState<AccountOpeningBalance[]>([]);
  const [carryDonations, setCarryDonations] = useState<
    Array<{
      amount: number;
      donation_date: string;
      receiving_account_id: string | null;
      deleted_at: string | null;
    }>
  >([]);
  const [carryExpenses, setCarryExpenses] = useState<
    Array<{
      amount: number;
      expense_date: string;
      paid_from_account_id: string | null;
      deleted_at: string | null;
    }>
  >([]);

  const relevantFyInputs = useMemo(() => {
    if (reportType === 'expense_register' || reportType === 'category_expenses') {
      return discoveredExpenseFys;
    }
    if (
      reportType === 'transaction_register' ||
      reportType === 'member_statement' ||
      reportType === 'category_donations' ||
      reportType === 'account_transactions'
    ) {
      return discoveredDonationFys;
    }
    const openingDateInputs = openingBalances.map((b) => b.opening_date);
    return Array.from(
      new Set([...discoveredDonationFys, ...discoveredExpenseFys, ...openingDateInputs])
    );
  }, [reportType, discoveredDonationFys, discoveredExpenseFys, openingBalances]);

  const fyOptions = useMemo(
    () => buildDynamicFinancialYearOptions(relevantFyInputs),
    [relevantFyInputs]
  );

  // Filters
  const [selectedMemberId, setSelectedMemberId] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState('');
  const [selectedExpenseCategoryId, setSelectedExpenseCategoryId] = useState('');
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [statusFilter] = useState<'all' | 'active' | 'inactive'>('all');

  // Master Data, Donations & Expenses
  const [donations, setDonations] = useState<Donation[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [categories, setCategories] = useState<DonationCategory[]>([]);
  const [expenseCategories, setExpenseCategories] = useState<ExpenseCategory[]>([]);
  const [accounts, setAccounts] = useState<ReceivingAccount[]>([]);
  const [linkedMemberId, setLinkedMemberId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);

  const currentFyInfo = useMemo(
    () => fyOptions.find((f) => f.fyCode === selectedFy) || fyOptions[0] || activeCurrentFy,
    [fyOptions, selectedFy, activeCurrentFy]
  );

  const activeDateRange = useMemo(
    () => resolveReportDateRange(currentFyInfo, dateFrom, dateTo),
    [currentFyInfo, dateFrom, dateTo]
  );

  const handleFinancialYearChange = (nextFyCode: string) => {
    hasUserSelectedFyRef.current = true;
    setSelectedFy(nextFyCode);
    const matched = fyOptions.find((f) => f.fyCode === nextFyCode);
    if (matched) {
      setDateFrom(matched.startDate);
      setDateTo(matched.endDate);
    }
  };

  const handleResetToFullFy = () => {
    setDateFrom(currentFyInfo.startDate);
    setDateTo(currentFyInfo.endDate);
  };

  // Keep selected FY + dateFrom/dateTo aligned with dynamic DB options for current reportType
  useEffect(() => {
    const nextFyCode = resolveActiveFinancialYearSelection({
      currentSelection: selectedFy,
      hasUserSelected: hasUserSelectedFyRef.current,
      fyOptions,
      discoveredFyInputs: relevantFyInputs,
    });
    if (nextFyCode !== selectedFy) {
      const matched = fyOptions.find((f) => f.fyCode === nextFyCode);
      setSelectedFy(nextFyCode);
      if (matched) {
        setDateFrom(matched.startDate);
        setDateTo(matched.endDate);
      }
    }
  }, [fyOptions, relevantFyInputs, selectedFy]);

  // 1. Load church master lookups & discover exact active FYs per table
  useEffect(() => {
    hasUserSelectedFyRef.current = false;
    setSelectedFy(activeCurrentFy.fyCode);
    setDateFrom(activeCurrentFy.startDate);
    setDateTo(activeCurrentFy.endDate);
    setDiscoveredDonationFys([]);
    setDiscoveredExpenseFys([]);

    if (!supabase || !activeChurch) {
      setMembers([]);
      setCategories([]);
      setExpenseCategories([]);
      setAccounts([]);
      setOpeningBalances([]);
      setLinkedMemberId(null);
      return;
    }

    const client = supabase;
    let cancelled = false;

    const loadMasterAndFyBounds = async () => {
      try {
        let memberLinkId: string | null = null;
        if (isMember && user) {
          const { data: linkData } = await client
            .from('member_account_links')
            .select('member_id')
            .eq('user_id', user.id)
            .eq('church_id', activeChurch.id)
            .maybeSingle();

          memberLinkId = linkData?.member_id || null;
          if (!cancelled) {
            setLinkedMemberId(memberLinkId);
            setSelectedMemberId(memberLinkId || '');
          }
        } else if (!cancelled) {
          setLinkedMemberId(null);
        }

        const donationFyPromise =
          isMember && !memberLinkId
            ? Promise.resolve<string[]>([])
            : discoverDonationFinancialYearInputs(client, activeChurch.id, {
                includeCancelled: false,
                memberId: isMember ? memberLinkId : null,
              });

        if (isStaff) {
          const [
            allMembers,
            { data: catData },
            { data: expCatData },
            { data: accData },
            obRes,
            donationFys,
            expenseFys,
          ] = await Promise.all([
            fetchAllPages<Member>((from, to) =>
              client
                .from('members')
                .select('*')
                .eq('church_id', activeChurch.id)
                .order('full_name')
                .order('id')
                .range(from, to)
            ),
            client
              .from('donation_categories')
              .select('*')
              .eq('church_id', activeChurch.id)
              .order('name'),
            client
              .from('expense_categories')
              .select('*')
              .eq('church_id', activeChurch.id)
              .order('name'),
            client
              .from('receiving_accounts')
              .select('*')
              .eq('church_id', activeChurch.id)
              .order('account_name'),
            fetchAccountOpeningBalances(client, activeChurch.id),
            donationFyPromise,
            discoverExpenseFinancialYearInputs(client, activeChurch.id, {
              includeCancelled: false,
            }),
          ]);

          if (!cancelled) {
            setMembers(allMembers);
            setCategories((catData || []) as DonationCategory[]);
            setExpenseCategories((expCatData || []) as ExpenseCategory[]);
            setAccounts((accData || []) as ReceivingAccount[]);
            setOpeningBalances(obRes.balances);
            setDiscoveredDonationFys(donationFys);
            setDiscoveredExpenseFys(expenseFys);
          }
        } else {
          const donationFys = await donationFyPromise;
          if (!cancelled) {
            setOpeningBalances([]);
            setDiscoveredDonationFys(donationFys);
            setDiscoveredExpenseFys([]);
          }
        }
      } catch (err) {
        console.error('Error loading report lookups:', err);
      }
    };

    void loadMasterAndFyBounds();

    return () => {
      cancelled = true;
    };
  }, [activeChurch, isStaff, isMember, user, activeCurrentFy]);

  // 2. Fetch paginated donations & expenses strictly scoped to the selected Financial Year
  useEffect(() => {
    if (!supabase || !activeChurch) {
      setIsLoading(false);
      return;
    }

    const client = supabase;
    let cancelled = false;

    const fetchFyRecords = async () => {
      setIsLoading(true);
      setLoadError(null);

      try {
        let memberFilterId: string | null = linkedMemberId;
        if (isMember && user && !memberFilterId) {
          const { data: linkData } = await client
            .from('member_account_links')
            .select('member_id')
            .eq('user_id', user.id)
            .eq('church_id', activeChurch.id)
            .maybeSingle();

          memberFilterId = linkData?.member_id || null;
          if (!memberFilterId) {
            if (!cancelled) {
              setDonations([]);
              setExpenses([]);
              setIsLoading(false);
            }
            return;
          }
        }

        const donationRows = await fetchAllPages<Donation>((from, to) => {
          let query = client
            .from('donations')
            .select(`
              *,
              member:members(*),
              category:donation_categories(*),
              receiving_account:receiving_accounts(*)
            `)
            .eq('church_id', activeChurch.id)
            .is('deleted_at', null)
            .gte('donation_date', activeDateRange.startDate)
            .lte('donation_date', activeDateRange.endDate)
            .order('donation_date', { ascending: true })
            .order('id', { ascending: true })
            .range(from, to);

          if (isMember && memberFilterId) {
            query = query.eq('member_id', memberFilterId);
          }

          return query;
        });

        let expenseRows: Expense[] = [];
        let priorDonRows: Array<{
          amount: number;
          donation_date: string;
          receiving_account_id: string | null;
          deleted_at: string | null;
        }> = [];
        let priorExpRows: Array<{
          amount: number;
          expense_date: string;
          paid_from_account_id: string | null;
          deleted_at: string | null;
        }> = [];

        if (isStaff) {
          const earliestOpening = getEarliestOpeningBalanceDate(openingBalances);
          const needsCarryForward = Boolean(
            earliestOpening && earliestOpening < activeDateRange.startDate
          );

          const [fetchedExpenses, fetchedCarryDon, fetchedCarryExp] = await Promise.all([
            fetchAllPages<Expense>((from, to) =>
              client
                .from('expenses')
                .select(`
                  *,
                  category:expense_categories(*),
                  paid_from_account:receiving_accounts(*)
                `)
                .eq('church_id', activeChurch.id)
                .is('deleted_at', null)
                .gte('expense_date', activeDateRange.startDate)
                .lte('expense_date', activeDateRange.endDate)
                .order('expense_date', { ascending: true })
                .order('id', { ascending: true })
                .range(from, to)
            ),
            needsCarryForward && earliestOpening
              ? fetchAllPages<{
                  amount: number;
                  donation_date: string;
                  receiving_account_id: string | null;
                  deleted_at: string | null;
                }>((from, to) =>
                  client
                    .from('donations')
                    .select('amount, donation_date, receiving_account_id, deleted_at')
                    .eq('church_id', activeChurch.id)
                    .is('deleted_at', null)
                    .gte('donation_date', earliestOpening)
                    .lt('donation_date', activeDateRange.startDate)
                    .order('donation_date', { ascending: true })
                    .order('id', { ascending: true })
                    .range(from, to)
                )
              : Promise.resolve([]),
            needsCarryForward && earliestOpening
              ? fetchAllPages<{
                  amount: number;
                  expense_date: string;
                  paid_from_account_id: string | null;
                  deleted_at: string | null;
                }>((from, to) =>
                  client
                    .from('expenses')
                    .select('amount, expense_date, paid_from_account_id, deleted_at')
                    .eq('church_id', activeChurch.id)
                    .is('deleted_at', null)
                    .gte('expense_date', earliestOpening)
                    .lt('expense_date', activeDateRange.startDate)
                    .order('expense_date', { ascending: true })
                    .order('id', { ascending: true })
                    .range(from, to)
                )
              : Promise.resolve([]),
          ]);

          expenseRows = fetchedExpenses;
          priorDonRows = fetchedCarryDon;
          priorExpRows = fetchedCarryExp;
        }

        if (!cancelled) {
          setDonations(donationRows);
          setExpenses(expenseRows);
          setCarryDonations(priorDonRows);
          setCarryExpenses(priorExpRows);
        }
      } catch (err) {
        console.error('Error fetching report data:', err);
        if (!cancelled) {
          setLoadError('Unable to load financial records for the selected financial year.');
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    void fetchFyRecords();

    return () => {
      cancelled = true;
    };
  }, [
    activeChurch,
    isStaff,
    isMember,
    user,
    linkedMemberId,
    activeDateRange.startDate,
    activeDateRange.endDate,
    openingBalances,
  ]);

  const fyDonations = useMemo(
    () =>
      donations.filter((d) =>
        isDateWithinRange(d.donation_date, activeDateRange.startDate, activeDateRange.endDate)
      ),
    [donations, activeDateRange.startDate, activeDateRange.endDate]
  );

  const filteredDonations = useMemo(
    () =>
      fyDonations.filter((d) => {
        if (selectedMemberId && d.member_id !== selectedMemberId) return false;
        if (selectedCategoryId && d.category_id !== selectedCategoryId) return false;
        if (selectedAccountId && d.receiving_account_id !== selectedAccountId) return false;
        return true;
      }),
    [fyDonations, selectedMemberId, selectedCategoryId, selectedAccountId]
  );

  const fyExpenses = useMemo(
    () =>
      expenses.filter((e) =>
        isDateWithinRange(e.expense_date, activeDateRange.startDate, activeDateRange.endDate)
      ),
    [expenses, activeDateRange.startDate, activeDateRange.endDate]
  );

  const filteredExpenses = useMemo(
    () =>
      fyExpenses.filter((e) => {
        if (selectedExpenseCategoryId && e.category_id !== selectedExpenseCategoryId) return false;
        if (selectedAccountId && e.paid_from_account_id !== selectedAccountId) return false;
        return true;
      }),
    [fyExpenses, selectedExpenseCategoryId, selectedAccountId]
  );

  const donationCategorySummary = useMemo(
    () => buildCategoryBreakdown(filteredDonations),
    [filteredDonations]
  );

  const expenseCategorySummary = useMemo(
    () => buildExpenseCategoryBreakdown(filteredExpenses),
    [filteredExpenses]
  );

  const incomeVsExpenseMonthly = useMemo(
    () => buildMonthlyCashFlowTrend(fyDonations, fyExpenses, currentFyInfo.startYear),
    [fyDonations, fyExpenses, currentFyInfo.startYear]
  );

  const totalDonationAmount = useMemo(
    () => filteredDonations.reduce((sum, d) => sum + Number(d.amount), 0),
    [filteredDonations]
  );

  const totalExpenseAmount = useMemo(
    () => filteredExpenses.reduce((sum, e) => sum + Number(e.amount), 0),
    [filteredExpenses]
  );

  const totalFyCollections = useMemo(
    () => fyDonations.reduce((sum, d) => sum + Number(d.amount), 0),
    [fyDonations]
  );

  const totalFyExpenses = useMemo(
    () => fyExpenses.reduce((sum, e) => sum + Number(e.amount), 0),
    [fyExpenses]
  );

  const allDonationsForFund = useMemo(
    () => [...carryDonations, ...donations],
    [carryDonations, donations]
  );

  const allExpensesForFund = useMemo(
    () => [...carryExpenses, ...expenses],
    [carryExpenses, expenses]
  );

  const fundBalancesSummary = useMemo(
    () =>
      isStaff
        ? computeAccountFundBalances({
            accounts: selectedAccountId
              ? accounts.filter((a) => a.id === selectedAccountId)
              : accounts,
            openingBalances,
            donations: allDonationsForFund,
            expenses: allExpensesForFund,
            periodStart: activeDateRange.startDate,
            periodEnd: activeDateRange.endDate,
          })
        : null,
    [
      isStaff,
      accounts,
      selectedAccountId,
      openingBalances,
      allDonationsForFund,
      allExpensesForFund,
      activeDateRange.startDate,
      activeDateRange.endDate,
    ]
  );

  const directoryMembers = useMemo(
    () =>
      members.filter((m) =>
        statusFilter === 'all' ? true : m.membership_status === statusFilter
      ),
    [members, statusFilter]
  );

  const isExpenseMode =
    reportType === 'expense_register' ||
    reportType === 'category_expenses' ||
    reportType === 'income_vs_expense';

  function getReportTitle(type: ReportType): string {
    switch (type) {
      case 'member_statement':
        return 'Member-Wise Donation Statement';
      case 'account_transactions':
        return 'Receiving-Account Transactions';
      case 'category_donations':
        return 'Category-Wise Donations';
      case 'transaction_register':
        return 'Detailed Donation Register';
      case 'fy_summary':
        return 'Financial-Year Summary';
      case 'account_fund_balances':
        return 'Account Opening & Closing Fund Balances';
      case 'member_directory':
        return 'Church Member Directory';
      case 'expense_register':
        return 'Detailed Expense Register';
      case 'category_expenses':
        return 'Category-Wise Expenses';
      case 'income_vs_expense':
        return 'Income vs. Expense Summary';
    }
  }

  // 1. GENERATE REAL PDF REPORT WITH FULL GUJARATI OPENTYPE SHAPING
  const handleExportPDF = async () => {
    setIsExporting(true);
    setExportMessage(null);

    try {
      const churchName = activeChurch?.name || 'Church';
      const genDate = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });

      let columns: PdfTableColumn[] = [];
      let rows: string[][] = [];
      let footerRow: string[] | undefined;

      if (reportType === 'member_directory') {
        columns = [
          { header: 'Member #', widthMm: 28, align: 'left' },
          { header: 'Full Name', widthMm: 62, align: 'left' },
          { header: 'Village', widthMm: 44, align: 'left' },
          { header: 'Phone', widthMm: 30, align: 'left' },
          { header: 'Status', widthMm: 22, align: 'center' },
        ];
        rows = directoryMembers.map((m) => [
          m.member_number,
          m.full_name,
          m.village_name || '-',
          m.contact_phone || '-',
          m.membership_status.toUpperCase(),
        ]);
      } else if (reportType === 'expense_register') {
        columns = [
          { header: 'Date', widthMm: 23, align: 'left' },
          { header: 'Payee', widthMm: 42, align: 'left' },
          { header: 'Bill Ref', widthMm: 25, align: 'left' },
          { header: 'Category', widthMm: 34, align: 'left' },
          { header: 'Paid From', widthMm: 36, align: 'left' },
          { header: 'Amount (INR)', widthMm: 26, align: 'right' },
        ];
        rows = filteredExpenses.map((e) => [
          e.expense_date,
          e.payee_name,
          e.bill_reference || '-',
          e.category?.name || 'Category',
          `${e.payment_method} (${e.paid_from_account?.account_name || 'Account'})`,
          Number(e.amount).toFixed(2),
        ]);
        footerRow = ['Total Expenses', '', '', '', '', Number(totalExpenseAmount).toFixed(2)];
      } else if (reportType === 'category_expenses') {
        columns = [
          { header: 'Expense Category', widthMm: 92, align: 'left' },
          { header: 'Payments', widthMm: 28, align: 'right' },
          { header: 'Share', widthMm: 28, align: 'right' },
          { header: 'Total Amount (INR)', widthMm: 38, align: 'right' },
        ];
        rows = expenseCategorySummary.map((c) => [
          c.categoryName,
          String(c.entryCount),
          `${c.percentage.toFixed(1)}%`,
          Number(c.totalAmount).toFixed(2),
        ]);
        footerRow = [
          'Total Expenses',
          String(filteredExpenses.length),
          '100.0%',
          Number(totalExpenseAmount).toFixed(2),
        ];
      } else if (reportType === 'category_donations') {
        columns = [
          { header: 'Donation Category', widthMm: 92, align: 'left' },
          { header: 'Receipts', widthMm: 28, align: 'right' },
          { header: 'Share', widthMm: 28, align: 'right' },
          { header: 'Total Amount (INR)', widthMm: 38, align: 'right' },
        ];
        rows = donationCategorySummary.map((c) => [
          c.categoryName,
          String(c.receiptCount),
          `${c.percentage.toFixed(1)}%`,
          Number(c.totalAmount).toFixed(2),
        ]);
        footerRow = [
          'Total Donations',
          String(filteredDonations.length),
          '100.0%',
          Number(totalDonationAmount).toFixed(2),
        ];
      } else if (reportType === 'account_fund_balances') {
        columns = [
          { header: 'Account Name', widthMm: 46, align: 'left' },
          { header: 'Type', widthMm: 18, align: 'left' },
          { header: 'Opening (INR)', widthMm: 30, align: 'right' },
          { header: 'Collections (INR)', widthMm: 31, align: 'right' },
          { header: 'Expenses (INR)', widthMm: 30, align: 'right' },
          { header: 'Closing (INR)', widthMm: 31, align: 'right' },
        ];
        const summaryAccounts = fundBalancesSummary?.accounts || [];
        rows = summaryAccounts.map((a) => [
          a.accountName,
          a.accountType === 'cash' ? 'Cash' : 'Bank',
          Number(a.openingBalance).toFixed(2),
          Number(a.periodCollections).toFixed(2),
          Number(a.periodExpenses).toFixed(2),
          Number(a.closingBalance).toFixed(2),
        ]);
        footerRow = [
          'Total Fund Balance',
          '',
          Number(fundBalancesSummary?.totals.openingBalance || 0).toFixed(2),
          Number(fundBalancesSummary?.totals.collections || 0).toFixed(2),
          Number(fundBalancesSummary?.totals.expenses || 0).toFixed(2),
          Number(fundBalancesSummary?.totals.closingBalance || 0).toFixed(2),
        ];
      } else if (reportType === 'income_vs_expense' || reportType === 'fy_summary') {
        columns = [
          { header: 'Month (Apr–Mar)', widthMm: 46, align: 'left' },
          { header: 'Receipts', widthMm: 22, align: 'right' },
          { header: 'Collections (INR)', widthMm: 34, align: 'right' },
          { header: 'Payments', widthMm: 22, align: 'right' },
          { header: 'Expenses (INR)', widthMm: 31, align: 'right' },
          { header: 'Net Balance (INR)', widthMm: 31, align: 'right' },
        ];
        rows = incomeVsExpenseMonthly.map((m) => [
          m.fullLabel,
          String(m.donationCount),
          Number(m.collectionsAmount).toFixed(2),
          String(m.expenseCount),
          Number(m.expensesAmount).toFixed(2),
          Number(m.netAmount).toFixed(2),
        ]);
        footerRow = [
          'FY Total (Apr–Mar)',
          String(fyDonations.length),
          Number(totalFyCollections).toFixed(2),
          String(fyExpenses.length),
          Number(totalFyExpenses).toFixed(2),
          Number(totalFyCollections - totalFyExpenses).toFixed(2),
        ];
      } else {
        columns = [
          { header: 'Receipt #', widthMm: 20, align: 'left' },
          { header: 'Date', widthMm: 22, align: 'left' },
          { header: 'Member', widthMm: 56, align: 'left' },
          { header: 'Category', widthMm: 41, align: 'left' },
          { header: 'Method', widthMm: 22, align: 'left' },
          { header: 'Amount (INR)', widthMm: 25, align: 'right' },
        ];
        rows = filteredDonations.map((d) => [
          formatReceiptDisplay(d.receipt_number),
          d.donation_date,
          d.member?.full_name || 'Member',
          d.category?.name || 'Category',
          d.payment_method,
          Number(d.amount).toFixed(2),
        ]);
        footerRow = ['Total', '', '', '', '', Number(totalDonationAmount).toFixed(2)];
      }

      const fileName = `${churchName.replace(/\s+/g, '_')}_${reportType}_${selectedFy}.pdf`;

      await exportFinancialReportPdf({
        churchName,
        reportTitle: getReportTitle(reportType),
        periodLabel: `${currentFyInfo.label} (${formatIndianDisplayDate(activeDateRange.startDate)} to ${formatIndianDisplayDate(activeDateRange.endDate)})`,
        generatedAt: genDate,
        columns,
        rows,
        footerRow,
        fileName,
      });

      setExportMessage(`Successfully generated PDF: ${fileName}`);
    } catch (err: unknown) {
      console.error('PDF export error:', err);
      setExportMessage('Failed to generate PDF statement.');
    } finally {
      setIsExporting(false);
    }
  };

  // 2. GENERATE REAL EXCEL (.xlsx) REPORT WITH INJECTION SANITIZATION
  const handleExportExcel = () => {
    setIsExporting(true);
    setExportMessage(null);

    try {
      const churchName = activeChurch?.name || 'Church';
      let exportRows: Record<string, unknown>[] = [];

      if (reportType === 'member_directory') {
        exportRows = directoryMembers.map((m) => ({
          'Member Number': sanitizeExcelCell(m.member_number),
          'Full Name': sanitizeExcelCell(m.full_name),
          'Village Name': sanitizeExcelCell(m.village_name || ''),
          'Contact Phone': sanitizeExcelCell(m.contact_phone || ''),
          'Membership Status': sanitizeExcelCell(m.membership_status.toUpperCase()),
          'Joining Date': sanitizeExcelCell(m.joining_date),
        }));
      } else if (reportType === 'expense_register') {
        exportRows = filteredExpenses.map((e) => ({
          'Expense Date': sanitizeExcelCell(e.expense_date),
          'Payee / Vendor': sanitizeExcelCell(e.payee_name),
          'Bill / Voucher Ref': sanitizeExcelCell(e.bill_reference || ''),
          'Expense Category': sanitizeExcelCell(e.category?.name || ''),
          'Amount (INR)': Number(e.amount),
          'Payment Method': sanitizeExcelCell(e.payment_method),
          'Paid-From Account': sanitizeExcelCell(e.paid_from_account?.account_name || ''),
          'Notes': sanitizeExcelCell(e.notes || ''),
        }));
      } else if (reportType === 'category_expenses') {
        exportRows = expenseCategorySummary.map((c) => ({
          'Expense Category': sanitizeExcelCell(c.categoryName),
          'Payment Entries': Number(c.entryCount),
          'Share (%)': Number(c.percentage.toFixed(1)),
          'Total Amount (INR)': Number(c.totalAmount),
        }));
      } else if (reportType === 'category_donations') {
        exportRows = donationCategorySummary.map((c) => ({
          'Donation Category': sanitizeExcelCell(c.categoryName),
          'Receipts': Number(c.receiptCount),
          'Share (%)': Number(c.percentage.toFixed(1)),
          'Total Amount (INR)': Number(c.totalAmount),
        }));
      } else if (reportType === 'account_fund_balances') {
        const summaryAccounts = fundBalancesSummary?.accounts || [];
        exportRows = summaryAccounts.map((a) => ({
          'Account Name': sanitizeExcelCell(a.accountName),
          'Account Type': sanitizeExcelCell(a.accountType === 'cash' ? 'Cash' : 'Bank'),
          'Opening Effective Date': sanitizeExcelCell(a.baseOpeningDate || 'Not set'),
          'Opening Balance (INR)': Number(a.openingBalance),
          'Period Collections (INR)': Number(a.periodCollections),
          'Period Expenses (INR)': Number(a.periodExpenses),
          'Closing Balance (INR)': Number(a.closingBalance),
          'Notes': sanitizeExcelCell(a.openingNotes || ''),
        }));
        exportRows.push({
          'Account Name': sanitizeExcelCell('Total Fund Balance'),
          'Account Type': sanitizeExcelCell(`${summaryAccounts.length} accounts`),
          'Opening Effective Date': '',
          'Opening Balance (INR)': Number(fundBalancesSummary?.totals.openingBalance || 0),
          'Period Collections (INR)': Number(fundBalancesSummary?.totals.collections || 0),
          'Period Expenses (INR)': Number(fundBalancesSummary?.totals.expenses || 0),
          'Closing Balance (INR)': Number(fundBalancesSummary?.totals.closingBalance || 0),
          'Notes': '',
        });
      } else if (reportType === 'income_vs_expense' || reportType === 'fy_summary') {
        exportRows = incomeVsExpenseMonthly.map((m) => ({
          'Month (Apr–Mar)': sanitizeExcelCell(m.fullLabel),
          'Valid Receipts': Number(m.donationCount),
          'Collections (INR)': Number(m.collectionsAmount),
          'Expense Payments': Number(m.expenseCount),
          'Expenses (INR)': Number(m.expensesAmount),
          'Net Balance (INR)': Number(m.netAmount),
        }));
        exportRows.push({
          'Month (Apr–Mar)': sanitizeExcelCell(`FY ${currentFyInfo.fyCode} Total (Apr–Mar)`),
          'Valid Receipts': Number(fyDonations.length),
          'Collections (INR)': Number(totalFyCollections),
          'Expense Payments': Number(fyExpenses.length),
          'Expenses (INR)': Number(totalFyExpenses),
          'Net Balance (INR)': Number(totalFyCollections - totalFyExpenses),
        });
      } else {
        exportRows = filteredDonations.map((d) => ({
          'Receipt Number': sanitizeExcelCell(formatReceiptDisplay(String(d.receipt_number))),
          'Donation Date': sanitizeExcelCell(d.donation_date),
          'Member Number': sanitizeExcelCell(d.member?.member_number || ''),
          'Member Name': sanitizeExcelCell(d.member?.full_name || ''),
          'Category': sanitizeExcelCell(d.category?.name || ''),
          'Amount (INR)': Number(d.amount),
          'Payment Method': sanitizeExcelCell(d.payment_method),
          'Receiving Account': sanitizeExcelCell(d.receiving_account?.account_name || ''),
          'Reference': sanitizeExcelCell(d.payment_reference || ''),
        }));
      }

      const ws = XLSX.utils.json_to_sheet(exportRows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Report');

      const fileName = `${churchName.replace(/\s+/g, '_')}_${reportType}_${selectedFy}.xlsx`;
      XLSX.writeFile(wb, fileName);
      setExportMessage(`Successfully generated Excel spreadsheet: ${fileName}`);
    } catch (err: unknown) {
      console.error('Excel export error:', err);
      setExportMessage('Failed to generate Excel spreadsheet.');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
            <FileSpreadsheet className="w-5 h-5 text-sky-400" />
            <span>{isMember ? 'My Financial Statements' : 'Financial Reports & Exports'}</span>
          </h1>
          <p className="text-xs text-slate-400">
            Church: <strong className="text-slate-200">{activeChurch?.name}</strong> &bull; Indian
            Financial Year: 1 April – 31 March
          </p>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleExportPDF()}
            disabled={isExporting || isLoading}
            className="bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white font-semibold text-xs py-2 px-3.5 rounded-xl flex items-center gap-2 transition-colors shadow-lg shadow-sky-600/20 cursor-pointer whitespace-nowrap"
          >
            {isExporting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            <span>{isExporting ? 'Generating PDF...' : 'Download PDF'}</span>
          </button>

          {isStaff && (
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={isExporting || isLoading}
              className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-semibold text-xs py-2 px-3.5 rounded-xl flex items-center gap-2 transition-colors shadow-lg shadow-emerald-600/20 cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Export Excel (.xlsx)</span>
            </button>
          )}
        </div>
      </div>

      {/* Load error alert */}
      {loadError && (
        <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-rose-300 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {/* Export notification message */}
      {exportMessage && (
        <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-xl text-emerald-300 text-xs flex items-center gap-2">
          <CheckCircle className="w-4 h-4 shrink-0" />
          <span>{exportMessage}</span>
        </div>
      )}

      {/* Report Controls & Filters Card */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          {/* Report Type (Admin / Accountant only) */}
          {isStaff ? (
            <div>
              <label className="block text-slate-400 font-medium mb-1">Report Type</label>
              <select
                value={reportType}
                onChange={(e) => setReportType(e.target.value as ReportType)}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-sky-500"
              >
                <option value="transaction_register">Detailed Donation Register</option>
                <option value="member_statement">Member-Wise Statement</option>
                <option value="category_donations">Category-Wise Donations</option>
                <option value="account_transactions">Receiving-Account Transactions</option>
                <option value="expense_register">Detailed Expense Register</option>
                <option value="category_expenses">Category-Wise Expenses</option>
                <option value="income_vs_expense">Income vs. Expense Summary</option>
                <option value="fy_summary">Financial-Year Summary</option>
                <option value="account_fund_balances">Account Fund Balances (Opening → Closing)</option>
                <option value="member_directory">Current Member Directory</option>
              </select>
            </div>
          ) : (
            <div>
              <label className="block text-slate-400 font-medium mb-1">Report</label>
              <div className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white font-medium">
                Personal Donation Statement
              </div>
            </div>
          )}

          {/* Financial Year Selector */}
          <div>
            <label className="block text-slate-400 font-medium mb-1">
              Financial Year (Apr–Mar)
            </label>
            <select
              value={selectedFy}
              onChange={(e) => handleFinancialYearChange(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white font-mono focus:outline-none focus:border-sky-500"
            >
              {fyOptions.map((fy) => (
                <option key={fy.fyCode} value={fy.fyCode}>
                  {fy.label} ({formatIndianDisplayDate(fy.startDate)} – {formatIndianDisplayDate(fy.endDate)})
                </option>
              ))}
            </select>
          </div>

          {/* From Date (Auto-synced to 1 April) */}
          <div>
            <label className="block text-slate-400 font-medium mb-1">From Date</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white font-mono focus:outline-none focus:border-sky-500"
            />
          </div>

          {/* To Date (Auto-synced to 31 March) */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-slate-400 font-medium">To Date</label>
              {activeDateRange.isCustomRange && (
                <button
                  type="button"
                  onClick={handleResetToFullFy}
                  className="text-[10px] text-sky-400 hover:text-sky-300 font-medium cursor-pointer"
                >
                  Reset Full FY
                </button>
              )}
            </div>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white font-mono focus:outline-none focus:border-sky-500"
            />
          </div>

          {/* Member Selector */}
          {isStaff && reportType === 'member_statement' && (
            <div>
              <label className="block text-slate-400 font-medium mb-1">Member</label>
              <select
                value={selectedMemberId}
                onChange={(e) => setSelectedMemberId(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-sky-500"
              >
                <option value="">All Members</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.full_name} ({m.member_number})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Donation Category Filter */}
          {isStaff && (reportType === 'transaction_register' || reportType === 'category_donations') && (
            <div>
              <label className="block text-slate-400 font-medium mb-1">Donation Category</label>
              <select
                value={selectedCategoryId}
                onChange={(e) => setSelectedCategoryId(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-sky-500"
              >
                <option value="">All Donation Categories</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Expense Category Filter */}
          {isStaff && (reportType === 'expense_register' || reportType === 'category_expenses') && (
            <div>
              <label className="block text-slate-400 font-medium mb-1">Expense Category</label>
              <select
                value={selectedExpenseCategoryId}
                onChange={(e) => setSelectedExpenseCategoryId(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-amber-500"
              >
                <option value="">All Expense Categories</option>
                {expenseCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Cash / Bank Account Filter */}
          {isStaff &&
            (reportType === 'transaction_register' ||
              reportType === 'account_transactions' ||
              reportType === 'expense_register' ||
              reportType === 'account_fund_balances') && (
              <div>
                <label className="block text-slate-400 font-medium mb-1">
                  {reportType === 'expense_register' ? 'Paid-From Account' : 'Cash / Bank Account'}
                </label>
                <select
                  value={selectedAccountId}
                  onChange={(e) => setSelectedAccountId(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-sky-500"
                >
                  <option value="">All Accounts</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.account_name}
                    </option>
                  ))}
                </select>
              </div>
            )}
        </div>

        {/* Totals Summary */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-800 text-xs">
          {reportType === 'member_directory' ? (
            <>
              <span className="text-slate-400 font-mono">
                Church Member Directory
              </span>
              <span className="font-mono text-sm text-white">
                Members: <strong className="text-sky-400">{directoryMembers.length}</strong>
              </span>
            </>
          ) : reportType === 'account_fund_balances' && fundBalancesSummary ? (
            <>
              <span className="text-slate-400 font-mono tabular-nums">
                Opening: <strong className="text-white">{formatINR(fundBalancesSummary.totals.openingBalance)}</strong>{' '}
                &bull; Collections: <strong className="text-emerald-400">{formatINR(fundBalancesSummary.totals.collections)}</strong>{' '}
                &bull; Expenses: <strong className="text-amber-400">{formatINR(fundBalancesSummary.totals.expenses)}</strong>
              </span>
              <span className="font-mono tabular-nums text-sm text-white">
                Closing Fund Balance:{' '}
                <strong
                  className={
                    fundBalancesSummary.totals.closingBalance >= 0 ? 'text-sky-400' : 'text-rose-400'
                  }
                >
                  {formatINR(fundBalancesSummary.totals.closingBalance)}
                </strong>
              </span>
            </>
          ) : reportType === 'income_vs_expense' || reportType === 'fy_summary' ? (
            <>
              <span className="text-slate-400 font-mono tabular-nums">
                {fundBalancesSummary?.hasAnyOpeningRecord && (
                  <>
                    Opening: <strong className="text-white">{formatINR(fundBalancesSummary.totals.openingBalance)}</strong>{' '}
                    &bull;{' '}
                  </>
                )}
                Collections: <strong className="text-emerald-400">{formatINR(totalFyCollections)}</strong>{' '}
                &bull; Expenses: <strong className="text-amber-400">{formatINR(totalFyExpenses)}</strong>
              </span>
              <span className="font-mono tabular-nums text-sm text-white">
                Net Balance:{' '}
                <strong
                  className={
                    totalFyCollections - totalFyExpenses >= 0 ? 'text-sky-400' : 'text-rose-400'
                  }
                >
                  {formatINR(totalFyCollections - totalFyExpenses)}
                </strong>
                {fundBalancesSummary?.hasAnyOpeningRecord && (
                  <span className="ml-3 text-xs text-slate-300">
                    &bull; Closing Fund:{' '}
                    <strong className="text-sky-300">
                      {formatINR(fundBalancesSummary.totals.closingBalance)}
                    </strong>
                  </span>
                )}
              </span>
            </>
          ) : isExpenseMode ? (
            <>
              <span className="text-slate-400 font-mono tabular-nums">
                Period: {currentFyInfo.label} ({formatIndianDisplayDate(activeDateRange.startDate)} – {formatIndianDisplayDate(activeDateRange.endDate)}) &bull; Filtered Payments: {filteredExpenses.length}
              </span>
              <span className="font-mono tabular-nums text-sm text-white">
                Total Expenses: <strong className="text-amber-400">{formatINR(totalExpenseAmount)}</strong>
              </span>
            </>
          ) : (
            <>
              <span className="text-slate-400 font-mono tabular-nums">
                Period: {currentFyInfo.label} ({formatIndianDisplayDate(activeDateRange.startDate)} – {formatIndianDisplayDate(activeDateRange.endDate)}) &bull; Filtered Entries: {filteredDonations.length}
              </span>
              <span className="font-mono tabular-nums text-sm text-white">
                Total Credits: <strong className="text-emerald-400">{formatINR(totalDonationAmount)}</strong>
              </span>
            </>
          )}
        </div>
      </div>

      {/* Preview Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        <div className="px-5 py-3 border-b border-slate-800 bg-slate-950/60 flex items-center justify-between">
          <span className="text-xs font-semibold text-white tracking-tight">
            {getReportTitle(reportType)} Preview
          </span>
          <span className="text-[11px] text-slate-400 font-mono tabular-nums">
            {formatIndianDisplayDate(activeDateRange.startDate)} &rarr; {formatIndianDisplayDate(activeDateRange.endDate)}
          </span>
        </div>

        <div className="overflow-x-auto max-h-96">
          {reportType === 'member_directory' ? (
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/30 text-slate-400 font-medium">
                  <th className="py-2.5 px-4 font-mono">Member #</th>
                  <th className="py-2.5 px-4">Full Name</th>
                  <th className="py-2.5 px-4">Village</th>
                  <th className="py-2.5 px-4">Phone</th>
                  <th className="py-2.5 px-4 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-slate-300">
                {isLoading ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500">
                      Loading report preview...
                    </td>
                  </tr>
                ) : directoryMembers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500">
                      No members found.
                    </td>
                  </tr>
                ) : (
                  directoryMembers.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-800/40">
                      <td className="py-2.5 px-4 font-mono text-sky-400">{m.member_number}</td>
                      <td className="py-2.5 px-4 font-medium text-white">{m.full_name}</td>
                      <td className="py-2.5 px-4 text-slate-300">{m.village_name || '—'}</td>
                      <td className="py-2.5 px-4 font-mono text-slate-400">{m.contact_phone || '—'}</td>
                      <td className="py-2.5 px-4 text-center font-mono text-[11px] font-semibold">
                        <span className={m.membership_status === 'active' ? 'text-emerald-400' : 'text-slate-500'}>
                          {m.membership_status.toUpperCase()}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          ) : reportType === 'expense_register' ? (
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/30 text-slate-400 font-medium">
                  <th className="py-2.5 px-4">Date</th>
                  <th className="py-2.5 px-4">Payee</th>
                  <th className="py-2.5 px-4 font-mono">Bill Ref</th>
                  <th className="py-2.5 px-4">Category</th>
                  <th className="py-2.5 px-4">Method / Paid From</th>
                  <th className="py-2.5 px-4 text-right">Amount (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-slate-300">
                {isLoading ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      Loading expense preview...
                    </td>
                  </tr>
                ) : filteredExpenses.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      No expenses recorded for the selected period.
                    </td>
                  </tr>
                ) : (
                  filteredExpenses.map((e) => (
                    <tr key={e.id} className="hover:bg-slate-800/40">
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-400">{e.expense_date}</td>
                      <td className="py-2.5 px-4 font-medium text-white">{e.payee_name}</td>
                      <td className="py-2.5 px-4 font-mono text-slate-400">{e.bill_reference || '—'}</td>
                      <td className="py-2.5 px-4 text-slate-300">{e.category?.name || 'Category'}</td>
                      <td className="py-2.5 px-4 text-slate-400">
                        {e.payment_method} &bull; {e.paid_from_account?.account_name || 'Account'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold text-amber-400">
                        {formatINR(Number(e.amount))}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          ) : reportType === 'category_expenses' ? (
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/30 text-slate-400 font-medium">
                  <th className="py-2.5 px-4">Expense Category</th>
                  <th className="py-2.5 px-4 text-right">Payments</th>
                  <th className="py-2.5 px-4 text-right">Share</th>
                  <th className="py-2.5 px-4 text-right">Total Amount (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-slate-300">
                {isLoading ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-slate-500">
                      Loading category summary...
                    </td>
                  </tr>
                ) : expenseCategorySummary.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-slate-500">
                      No expenses recorded for the selected period.
                    </td>
                  </tr>
                ) : (
                  expenseCategorySummary.map((c) => (
                    <tr key={c.categoryName} className="hover:bg-slate-800/40">
                      <td className="py-2.5 px-4 font-medium text-white">{c.categoryName}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-400">
                        {c.entryCount}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-300">
                        {c.percentage.toFixed(1)}%
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold text-amber-400">
                        {formatINR(c.totalAmount)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          ) : reportType === 'category_donations' ? (
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/30 text-slate-400 font-medium">
                  <th className="py-2.5 px-4">Donation Category</th>
                  <th className="py-2.5 px-4 text-right">Receipts</th>
                  <th className="py-2.5 px-4 text-right">Share</th>
                  <th className="py-2.5 px-4 text-right">Total Amount (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-slate-300">
                {isLoading ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-slate-500">
                      Loading category summary...
                    </td>
                  </tr>
                ) : donationCategorySummary.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-slate-500">
                      No donations recorded for the selected period.
                    </td>
                  </tr>
                ) : (
                  donationCategorySummary.map((c) => (
                    <tr key={c.categoryName} className="hover:bg-slate-800/40">
                      <td className="py-2.5 px-4 font-medium text-white">{c.categoryName}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-400">
                        {c.receiptCount}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-300">
                        {c.percentage.toFixed(1)}%
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold text-emerald-400">
                        {formatINR(c.totalAmount)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          ) : reportType === 'account_fund_balances' && fundBalancesSummary ? (
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/30 text-slate-400 font-medium">
                  <th className="py-2.5 px-4">Account</th>
                  <th className="py-2.5 px-4">Type</th>
                  <th className="py-2.5 px-4">Opening Date</th>
                  <th className="py-2.5 px-4 text-right">Opening Balance (₹)</th>
                  <th className="py-2.5 px-4 text-right">Collections (₹)</th>
                  <th className="py-2.5 px-4 text-right">Expenses (₹)</th>
                  <th className="py-2.5 px-4 text-right">Closing Balance (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-slate-300">
                {isLoading ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      Loading fund balances...
                    </td>
                  </tr>
                ) : fundBalancesSummary.accounts.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      No Cash or Bank accounts configured yet.
                    </td>
                  </tr>
                ) : (
                  fundBalancesSummary.accounts.map((acc) => (
                    <tr key={acc.accountId} className="hover:bg-slate-800/40">
                      <td className="py-2.5 px-4">
                        <span className="font-medium text-white block">{acc.accountName}</span>
                        {acc.openingNotes && (
                          <span className="text-[11px] text-slate-500 block">{acc.openingNotes}</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-slate-300">
                        {acc.accountType === 'cash' ? 'Cash' : 'Bank'}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-400 whitespace-nowrap">
                        {acc.baseOpeningDate ? formatIndianDisplayDate(acc.baseOpeningDate) : 'Not set'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-200 whitespace-nowrap">
                        {formatINR(acc.openingBalance)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-emerald-400 whitespace-nowrap">
                        {formatINR(acc.periodCollections)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-amber-400 whitespace-nowrap">
                        {formatINR(acc.periodExpenses)}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono tabular-nums font-bold whitespace-nowrap ${
                          acc.closingBalance >= 0 ? 'text-sky-400' : 'text-rose-400'
                        }`}
                      >
                        {formatINR(acc.closingBalance)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              {!isLoading && fundBalancesSummary.accounts.length > 0 && (
                <tfoot>
                  <tr className="border-t border-slate-700 bg-slate-950/60 text-white font-semibold">
                    <td className="py-2.5 px-4" colSpan={3}>
                      Total Fund Balance
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                      {formatINR(fundBalancesSummary.totals.openingBalance)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-400 whitespace-nowrap">
                      {formatINR(fundBalancesSummary.totals.collections)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-amber-400 whitespace-nowrap">
                      {formatINR(fundBalancesSummary.totals.expenses)}
                    </td>
                    <td
                      className={`py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap ${
                        fundBalancesSummary.totals.closingBalance >= 0 ? 'text-sky-400' : 'text-rose-400'
                      }`}
                    >
                      {formatINR(fundBalancesSummary.totals.closingBalance)}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          ) : reportType === 'income_vs_expense' || reportType === 'fy_summary' ? (
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/30 text-slate-400 font-medium">
                  <th className="py-2.5 px-4">Month (Apr–Mar)</th>
                  <th className="py-2.5 px-4 text-right">Receipts</th>
                  <th className="py-2.5 px-4 text-right">Collections (₹)</th>
                  <th className="py-2.5 px-4 text-right">Payments</th>
                  <th className="py-2.5 px-4 text-right">Expenses (₹)</th>
                  <th className="py-2.5 px-4 text-right">Net Balance (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-slate-300">
                {isLoading ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      Loading cash-flow summary...
                    </td>
                  </tr>
                ) : (
                  incomeVsExpenseMonthly.map((m) => (
                    <tr key={m.monthKey} className="hover:bg-slate-800/40">
                      <td className="py-2.5 px-4 font-mono text-white">{m.fullLabel}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-400">
                        {m.donationCount}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-emerald-400">
                        {formatINR(m.collectionsAmount)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-400">
                        {m.expenseCount}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-amber-400">
                        {formatINR(m.expensesAmount)}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono tabular-nums font-bold ${
                          m.netAmount >= 0 ? 'text-sky-400' : 'text-rose-400'
                        }`}
                      >
                        {formatINR(m.netAmount)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/30 text-slate-400 font-medium">
                  <th className="py-2.5 px-4 font-mono">Receipt #</th>
                  <th className="py-2.5 px-4">Date</th>
                  <th className="py-2.5 px-4">Member</th>
                  <th className="py-2.5 px-4">Category</th>
                  <th className="py-2.5 px-4">Account / Method</th>
                  <th className="py-2.5 px-4 text-right">Amount (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-slate-300">
                {isLoading ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      Loading report preview...
                    </td>
                  </tr>
                ) : filteredDonations.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      No transactions recorded for the selected period.
                    </td>
                  </tr>
                ) : (
                  filteredDonations.map((d) => (
                    <tr key={d.id} className="hover:bg-slate-800/40">
                      <td className="py-2.5 px-4 font-mono font-medium text-sky-400 whitespace-nowrap">
                        {formatReceiptDisplay(d.receipt_number)}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-400">
                        {d.donation_date}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-white">
                        {d.member?.full_name || 'Member'}
                      </td>
                      <td className="py-2.5 px-4 text-slate-300">
                        {d.category?.name || 'Category'}
                      </td>
                      <td className="py-2.5 px-4 text-slate-400">
                        {d.payment_method} &bull; {d.receiving_account?.account_name}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold text-emerald-400">
                        {formatINR(Number(d.amount))}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};

