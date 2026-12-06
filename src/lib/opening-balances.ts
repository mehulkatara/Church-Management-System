import type { SupabaseClient } from '@supabase/supabase-js';
import type { AccountOpeningBalance } from '../types/database';
import { getFinancialYear } from './domain-logic';

const PREVIEW_OPENING_BALANCES_KEY_PREFIX = 'cms_preview_opening_balances_';

function isMissingSchemaObjectError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const obj = err as Record<string, unknown>;
  const code = typeof obj.code === 'string' ? obj.code : '';
  const message = typeof obj.message === 'string' ? obj.message.toLowerCase() : '';
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    code === 'PGRST202' ||
    code === '42883' ||
    message.includes('does not exist') ||
    message.includes('could not find the table') ||
    message.includes('could not find the function')
  );
}

export function getPreviewOpeningBalances(churchId: string): AccountOpeningBalance[] {
  if (typeof window === 'undefined' || !churchId) return [];
  try {
    const raw = window.localStorage.getItem(`${PREVIEW_OPENING_BALANCES_KEY_PREFIX}${churchId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AccountOpeningBalance[]) : [];
  } catch {
    return [];
  }
}

export function savePreviewOpeningBalances(
  churchId: string,
  balances: AccountOpeningBalance[]
): void {
  if (typeof window === 'undefined' || !churchId) return;
  try {
    window.localStorage.setItem(
      `${PREVIEW_OPENING_BALANCES_KEY_PREFIX}${churchId}`,
      JSON.stringify(balances)
    );
  } catch {
    // ignore storage errors
  }
}

export function upsertPreviewOpeningBalance(params: {
  churchId: string;
  receivingAccountId: string;
  openingBalance: number;
  openingDate: string;
  notes: string | null;
}): AccountOpeningBalance[] {
  const existing = getPreviewOpeningBalances(params.churchId);
  const now = new Date().toISOString();
  const idx = existing.findIndex((b) => b.receiving_account_id === params.receivingAccountId);
  let next: AccountOpeningBalance[];

  if (idx >= 0) {
    next = existing.map((b, i) =>
      i === idx
        ? {
            ...b,
            opening_balance: params.openingBalance,
            opening_date: params.openingDate,
            notes: params.notes,
            updated_at: now,
          }
        : b
    );
  } else {
    const created: AccountOpeningBalance = {
      id: `preview-ob-${params.receivingAccountId}`,
      church_id: params.churchId,
      receiving_account_id: params.receivingAccountId,
      opening_balance: params.openingBalance,
      opening_date: params.openingDate,
      notes: params.notes,
      created_at: now,
      updated_at: now,
      updated_by: null,
    };
    next = [...existing, created];
  }

  savePreviewOpeningBalances(params.churchId, next);
  return next;
}

export async function fetchAccountOpeningBalances(
  client: SupabaseClient | null,
  churchId: string,
  options?: { isPreview?: boolean }
): Promise<{ balances: AccountOpeningBalance[]; schemaMissing: boolean }> {
  if (!churchId) {
    return { balances: [], schemaMissing: false };
  }

  if (options?.isPreview || !client) {
    return {
      balances: getPreviewOpeningBalances(churchId),
      schemaMissing: false,
    };
  }

  const { data, error } = await client
    .from('account_opening_balances')
    .select('*')
    .eq('church_id', churchId);

  if (error) {
    if (isMissingSchemaObjectError(error)) {
      return { balances: [], schemaMissing: true };
    }
    throw error;
  }

  return {
    balances: (data || []).map((row) => ({
      ...(row as AccountOpeningBalance),
      opening_balance: Number((row as AccountOpeningBalance).opening_balance) || 0,
    })),
    schemaMissing: false,
  };
}

export async function saveAccountOpeningBalance(
  client: SupabaseClient | null,
  params: {
    churchId: string;
    receivingAccountId: string;
    openingBalance: number;
    openingDate?: string;
    notes?: string | null;
    actorUserId?: string | null;
    isPreview?: boolean;
  }
): Promise<AccountOpeningBalance> {
  const effectiveDate = params.openingDate || getFinancialYear(new Date()).startDate;
  const cleanNotes = params.notes?.trim() || null;

  if (params.isPreview || !client) {
    const updated = upsertPreviewOpeningBalance({
      churchId: params.churchId,
      receivingAccountId: params.receivingAccountId,
      openingBalance: params.openingBalance,
      openingDate: effectiveDate,
      notes: cleanNotes,
    });
    const matched = updated.find((b) => b.receiving_account_id === params.receivingAccountId);
    if (!matched) {
      throw new Error('Unable to save opening balance in preview storage.');
    }
    return matched;
  }

  const { data, error: rpcError } = await client.rpc('upsert_account_opening_balance', {
    p_receiving_account_id: params.receivingAccountId,
    p_opening_balance: params.openingBalance,
    p_opening_date: effectiveDate,
    p_notes: cleanNotes,
  });

  if (!rpcError && data) {
    const row = data as AccountOpeningBalance;
    return {
      ...row,
      opening_balance: Number(row.opening_balance) || 0,
    };
  }

  if (rpcError && !isMissingSchemaObjectError(rpcError)) {
    throw rpcError;
  }

  // Fallback direct upsert if RPC isn't deployed yet
  const now = new Date().toISOString();
  const { data: upserted, error: tableError } = await client
    .from('account_opening_balances')
    .upsert(
      {
        church_id: params.churchId,
        receiving_account_id: params.receivingAccountId,
        opening_balance: params.openingBalance,
        opening_date: effectiveDate,
        notes: cleanNotes,
        updated_by: params.actorUserId || null,
        updated_at: now,
      },
      { onConflict: 'receiving_account_id' }
    )
    .select('*')
    .single();

  if (tableError) {
    if (isMissingSchemaObjectError(tableError)) {
      throw new Error(
        'The account_opening_balances table is not yet created in your Supabase database. Please run the opening-balances SQL migration first.'
      );
    }
    throw tableError;
  }

  const saved = upserted as AccountOpeningBalance;
  return {
    ...saved,
    opening_balance: Number(saved.opening_balance) || 0,
  };
}
