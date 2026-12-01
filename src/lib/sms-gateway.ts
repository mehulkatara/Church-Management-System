import { supabase, supabaseConfig } from './supabase';
import {
  DEFAULT_ANDROID_SMS_GATEWAY_URL,
  DEFAULT_TRANSACTION_SMS_PREFERENCES,
  normalizeTransactionSmsPreferences,
} from './domain-logic';
import type {
  AndroidSmsGatewayStatus,
  TransactionSmsPreferences,
} from '../types/database';

export const TRANSACTION_SMS_SETTINGS_KEY = 'transaction_sms_preferences';
export const TRANSACTION_SMS_PREFS_EVENT = 'cms:transaction-sms-preferences-changed';
const PREVIEW_TX_SMS_PREFS_PREFIX = 'cms_preview_tx_sms_prefs_';

export interface SmsDispatchResponse {
  ok: boolean;
  status:
    | 'submitted'
    | 'delivered'
    | 'failed'
    | 'not_configured'
    | 'disabled'
    | 'skipped_no_phone'
    | 'queued';
  jobId?: string;
  externalId?: string;
  gatewayState?: string;
  message: string;
}

const DEFAULT_STATUS: AndroidSmsGatewayStatus = {
  configured: false,
  enabled: false,
  provider: 'android_sms_gateway',
  api_url: DEFAULT_ANDROID_SMS_GATEWAY_URL,
  username: null,
  has_password: false,
  device_id: null,
  sim_number: null,
  updated_at: null,
};

async function extractFunctionError(error: unknown): Promise<string> {
  if (error && typeof error === 'object') {
    const errObj = error as { message?: string; context?: Response };
    if (errObj.context && typeof errObj.context.json === 'function') {
      try {
        const body = await errObj.context.json();
        if (body?.error) return String(body.error);
        if (body?.message) return String(body.message);
      } catch {
        // ignore JSON parse failure on non-JSON response
      }
    }
    if (errObj.message) {
      if (errObj.message.includes('Failed to send a request to the Edge Function')) {
        return 'Edge Function sms-gateway-dispatch is not deployed yet in Supabase. Deploy it with: supabase functions deploy sms-gateway-dispatch';
      }
      return errObj.message;
    }
  }
  return 'Unable to reach SMS Gateway dispatch service.';
}

export async function getChurchSmsGatewayStatus(
  churchId: string
): Promise<AndroidSmsGatewayStatus> {
  if (!supabase || !churchId) return DEFAULT_STATUS;

  const { data, error } = await supabase.rpc('get_church_sms_gateway_status', {
    p_church_id: churchId,
  });

  if (error || !data) {
    return DEFAULT_STATUS;
  }

  const res = data as Partial<AndroidSmsGatewayStatus>;
  return {
    configured: Boolean(res.configured),
    enabled: Boolean(res.enabled),
    provider: 'android_sms_gateway',
    api_url: res.api_url || DEFAULT_ANDROID_SMS_GATEWAY_URL,
    username: res.username ?? null,
    has_password: Boolean(res.has_password),
    device_id: res.device_id ?? null,
    sim_number: res.sim_number === 1 || res.sim_number === 2 ? res.sim_number : null,
    updated_at: res.updated_at ?? null,
  };
}

export async function upsertChurchSmsGateway(params: {
  churchId: string;
  enabled: boolean;
  apiUrl: string;
  username: string;
  password: string;
  deviceId?: string | null;
  simNumber?: 1 | 2 | null;
}): Promise<AndroidSmsGatewayStatus> {
  if (!supabase) {
    throw new Error('Supabase client is not configured.');
  }

  const { data, error } = await supabase.rpc('upsert_church_sms_gateway', {
    p_church_id: params.churchId,
    p_enabled: params.enabled,
    p_api_url: params.apiUrl.trim() || DEFAULT_ANDROID_SMS_GATEWAY_URL,
    p_username: params.username.trim(),
    p_password: params.password.trim(),
    p_device_id: params.deviceId?.trim() || null,
    p_sim_number: params.simNumber ?? null,
  });

  if (error) {
    throw new Error(error.message);
  }

  return data as AndroidSmsGatewayStatus;
}

function isPreviewContext(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    !supabaseConfig.isConfigured ||
    Boolean(window.sessionStorage.getItem('cms_preview_persona'))
  );
}

export function loadPreviewTransactionSmsPreferences(
  churchId: string
): TransactionSmsPreferences {
  if (typeof window === 'undefined' || !churchId) {
    return { ...DEFAULT_TRANSACTION_SMS_PREFERENCES };
  }
  try {
    const raw = window.localStorage.getItem(`${PREVIEW_TX_SMS_PREFS_PREFIX}${churchId}`);
    if (!raw) return { ...DEFAULT_TRANSACTION_SMS_PREFERENCES };
    return normalizeTransactionSmsPreferences(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_TRANSACTION_SMS_PREFERENCES };
  }
}

export async function getChurchTransactionSmsPreferences(
  churchId: string
): Promise<TransactionSmsPreferences> {
  if (!churchId) return { ...DEFAULT_TRANSACTION_SMS_PREFERENCES };

  if (isPreviewContext() || !supabase) {
    return loadPreviewTransactionSmsPreferences(churchId);
  }

  const { data, error } = await supabase
    .from('church_settings')
    .select('setting_value')
    .eq('church_id', churchId)
    .eq('setting_key', TRANSACTION_SMS_SETTINGS_KEY)
    .maybeSingle();

  if (error || !data) {
    return { ...DEFAULT_TRANSACTION_SMS_PREFERENCES };
  }

  return normalizeTransactionSmsPreferences(data.setting_value);
}

export async function saveChurchTransactionSmsPreferences(params: {
  churchId: string;
  transactionSmsEnabled: boolean;
}): Promise<TransactionSmsPreferences> {
  const normalized = normalizeTransactionSmsPreferences({
    transaction_sms_enabled: params.transactionSmsEnabled,
  });

  if (isPreviewContext() || !supabase) {
    if (typeof window !== 'undefined' && params.churchId) {
      try {
        window.localStorage.setItem(
          `${PREVIEW_TX_SMS_PREFS_PREFIX}${params.churchId}`,
          JSON.stringify(normalized)
        );
        window.dispatchEvent(
          new CustomEvent(TRANSACTION_SMS_PREFS_EVENT, {
            detail: { churchId: params.churchId, preferences: normalized },
          })
        );
      } catch {
        // ignore storage errors in preview
      }
    }
    return normalized;
  }

  const { data, error } = await supabase.rpc('upsert_church_transaction_sms_setting', {
    p_church_id: params.churchId,
    p_enabled: normalized.transaction_sms_enabled,
  });

  if (error) {
    throw new Error(error.message || 'Failed to save transaction SMS setting.');
  }

  const saved = normalizeTransactionSmsPreferences(data);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(TRANSACTION_SMS_PREFS_EVENT, {
        detail: { churchId: params.churchId, preferences: saved },
      })
    );
  }
  return saved;
}

export async function dispatchDonationSms(params: {
  churchId: string;
  donationId: string;
}): Promise<SmsDispatchResponse> {
  if (!supabase) {
    return {
      ok: false,
      status: 'not_configured',
      message: 'Preview mode active: SMS Gateway dispatch runs when connected to Supabase.',
    };
  }

  const { data, error } = await supabase.functions.invoke('sms-gateway-dispatch', {
    body: {
      action: 'dispatch_donation',
      churchId: params.churchId,
      donationId: params.donationId,
    },
  });

  if (error) {
    const errMsg = await extractFunctionError(error);
    return {
      ok: false,
      status: 'failed',
      message: errMsg,
    };
  }

  return {
    ok: Boolean(data?.ok),
    status: data?.status || (data?.ok ? 'submitted' : 'failed'),
    jobId: data?.jobId,
    externalId: data?.externalId,
    gatewayState: data?.gatewayState,
    message: data?.message || (data?.ok ? 'Submitted to Android SMS Gateway.' : 'SMS dispatch failed.'),
  };
}

export async function retrySmsJob(jobId: string): Promise<SmsDispatchResponse> {
  if (!supabase) {
    return {
      ok: false,
      status: 'not_configured',
      message: 'Supabase client is not configured.',
    };
  }

  const { data, error } = await supabase.functions.invoke('sms-gateway-dispatch', {
    body: {
      action: 'retry_job',
      jobId,
    },
  });

  if (error) {
    const errMsg = await extractFunctionError(error);
    return {
      ok: false,
      status: 'failed',
      jobId,
      message: errMsg,
    };
  }

  return {
    ok: Boolean(data?.ok),
    status: data?.status || (data?.ok ? 'submitted' : 'failed'),
    jobId: data?.jobId || jobId,
    externalId: data?.externalId,
    message: data?.message || 'Retry processed.',
  };
}

export async function syncSmsJobStatus(jobId: string): Promise<SmsDispatchResponse> {
  if (!supabase) {
    return {
      ok: false,
      status: 'failed',
      message: 'Supabase client is not configured.',
    };
  }

  const { data, error } = await supabase.functions.invoke('sms-gateway-dispatch', {
    body: {
      action: 'sync_status',
      jobId,
    },
  });

  if (error) {
    const errMsg = await extractFunctionError(error);
    return {
      ok: false,
      status: 'failed',
      jobId,
      message: errMsg,
    };
  }

  return {
    ok: Boolean(data?.ok),
    status: data?.status || 'submitted',
    jobId: data?.jobId || jobId,
    gatewayState: data?.gatewayState,
    message: data?.message || 'Status synced.',
  };
}

export async function sendTestSms(params: {
  churchId: string;
  phone: string;
}): Promise<SmsDispatchResponse> {
  if (!supabase) {
    return {
      ok: false,
      status: 'not_configured',
      message: 'Supabase client is not configured.',
    };
  }

  const { data, error } = await supabase.functions.invoke('sms-gateway-dispatch', {
    body: {
      action: 'send_test',
      churchId: params.churchId,
      phone: params.phone,
    },
  });

  if (error) {
    const errMsg = await extractFunctionError(error);
    return {
      ok: false,
      status: 'failed',
      message: errMsg,
    };
  }

  return {
    ok: Boolean(data?.ok),
    status: data?.status || (data?.ok ? 'submitted' : 'failed'),
    jobId: data?.jobId,
    externalId: data?.externalId,
    message: data?.message || 'Test SMS processed.',
  };
}

export interface BroadcastDispatchResponse {
  ok: boolean;
  status: 'completed' | 'partial' | 'failed' | 'not_configured';
  campaignId?: string;
  totalTargeted: number;
  sentCount: number;
  failedCount: number;
  skippedNoPhoneCount: number;
  message: string;
}

export async function sendMemberBroadcastSms(params: {
  churchId: string;
  title: string;
  messageTemplate: string;
  audienceMode: 'all_active' | 'village' | 'selected';
  villageFilter?: string | null;
  memberIds?: string[];
}): Promise<BroadcastDispatchResponse> {
  if (!supabase) {
    return {
      ok: false,
      status: 'not_configured',
      totalTargeted: 0,
      sentCount: 0,
      failedCount: 0,
      skippedNoPhoneCount: 0,
      message: 'Preview mode active: live SMS broadcast requires a Supabase connection.',
    };
  }

  const { data, error } = await supabase.functions.invoke('sms-gateway-dispatch', {
    body: {
      action: 'send_broadcast',
      churchId: params.churchId,
      title: params.title,
      messageTemplate: params.messageTemplate,
      audienceMode: params.audienceMode,
      villageFilter: params.villageFilter ?? null,
      memberIds: params.memberIds ?? [],
    },
  });

  if (error) {
    const errMsg = await extractFunctionError(error);
    return {
      ok: false,
      status: 'failed',
      totalTargeted: 0,
      sentCount: 0,
      failedCount: 0,
      skippedNoPhoneCount: 0,
      message: errMsg,
    };
  }

  return {
    ok: Boolean(data?.ok),
    status: data?.status || (data?.ok ? 'completed' : 'failed'),
    campaignId: data?.campaignId,
    totalTargeted: Number(data?.totalTargeted || 0),
    sentCount: Number(data?.sentCount || 0),
    failedCount: Number(data?.failedCount || 0),
    skippedNoPhoneCount: Number(data?.skippedNoPhoneCount || 0),
    message: data?.message || 'Broadcast processed.',
  };
}
