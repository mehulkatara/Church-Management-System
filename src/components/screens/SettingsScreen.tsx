import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import type { Church } from '../../types/database';
import {
  buildAutoReceiptPrefix,
  buildChurchMemberPrefix,
  buildChurchPortalUrl,
  normalizeChurchSlugInput,
  validateChurchSlug,
  DEFAULT_ANDROID_SMS_GATEWAY_URL,
  validateAndroidSmsGatewayUrl,
  formatPhoneForSmsGateway,
  validateUrlVanishApiKey,
  DEFAULT_LEADERBOARD_PREFERENCES,
  normalizeLeaderboardPreferences,
} from '../../lib/domain-logic';
import {
  getPreviewChurches,
  savePreviewChurches,
  checkChurchSlugAvailability,
} from '../../lib/church-slug';
import {
  getChurchSmsGatewayStatus,
  upsertChurchSmsGateway,
  sendTestSms,
  getChurchTransactionSmsPreferences,
  saveChurchTransactionSmsPreferences,
} from '../../lib/sms-gateway';
import {
  getChurchUrlShortenerStatus,
  upsertChurchUrlShortener,
} from '../../lib/url-shortener';
import {
  getChurchLeaderboardPreferences,
  saveChurchLeaderboardPreferences,
} from '../../lib/leaderboard-settings';
import type {
  AndroidSmsGatewayStatus,
  ChurchUrlShortenerStatus,
  LeaderboardPreferences,
} from '../../types/database';
import {
  Settings,
  Receipt,
  MessageSquare,
  Link2,
  Copy,
  Check,
  Save,
  AlertCircle,
  CheckCircle2,
  Users,
  Send,
  Loader2,
  Server,
  KeyRound,
  Trash2,
  Trophy,
  ShieldAlert,
} from 'lucide-react';

export const SettingsScreen: React.FC = () => {
  const {
    activeChurch,
    activeRole,
    isPlatformAdmin,
    leaderboardPreferences,
    refreshUserData,
    updateScopedChurchInState,
    updateLeaderboardPreferencesInState,
  } = useAuth();

  const [slugInput, setSlugInput] = useState(activeChurch?.slug || '');
  const [isSavingSlug, setIsSavingSlug] = useState(false);
  const [slugSuccess, setSlugSuccess] = useState<string | null>(null);
  const [slugError, setSlugError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  // Leaderboard Privacy & Visibility State (Platform Admin only)
  const [lbPrefs, setLbPrefs] = useState<LeaderboardPreferences>({
    ...DEFAULT_LEADERBOARD_PREFERENCES,
  });
  const [isLoadingLbPrefs, setIsLoadingLbPrefs] = useState(false);
  const [isSavingLbPrefs, setIsSavingLbPrefs] = useState(false);
  const [lbSuccess, setLbSuccess] = useState<string | null>(null);
  const [lbError, setLbError] = useState<string | null>(null);

  // Android SMS Gateway & Transaction SMS State
  const [gwStatus, setGwStatus] = useState<AndroidSmsGatewayStatus | null>(null);
  const [isLoadingGw, setIsLoadingGw] = useState(false);
  const [gwEnabled, setGwEnabled] = useState(true);
  const [gwUrl, setGwUrl] = useState(DEFAULT_ANDROID_SMS_GATEWAY_URL);
  const [gwUsername, setGwUsername] = useState('');
  const [gwPassword, setGwPassword] = useState('');
  const [gwDeviceId, setGwDeviceId] = useState('');
  const [gwSimNumber, setGwSimNumber] = useState<'' | '1' | '2'>('');
  const [isSavingGw, setIsSavingGw] = useState(false);
  const [gwSuccess, setGwSuccess] = useState<string | null>(null);
  const [gwError, setGwError] = useState<string | null>(null);
  const [testPhone, setTestPhone] = useState('');
  const [isSendingTest, setIsSendingTest] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [txSmsEnabled, setTxSmsEnabled] = useState(true);
  const [isLoadingTxSms, setIsLoadingTxSms] = useState(false);
  const [isSavingTxSms, setIsSavingTxSms] = useState(false);
  const [txSmsSuccess, setTxSmsSuccess] = useState<string | null>(null);
  const [txSmsError, setTxSmsError] = useState<string | null>(null);

  // UrlVanish Member Link Shortener State (Platform Admin only)
  const [urlShortenerStatus, setUrlShortenerStatus] =
    useState<ChurchUrlShortenerStatus | null>(null);
  const [isLoadingUrlShortener, setIsLoadingUrlShortener] = useState(false);
  const [urlShortenerEnabled, setUrlShortenerEnabled] = useState(true);
  const [urlShortenerApiKey, setUrlShortenerApiKey] = useState('');
  const [isSavingUrlShortener, setIsSavingUrlShortener] = useState(false);
  const [urlShortenerSuccess, setUrlShortenerSuccess] = useState<string | null>(null);
  const [urlShortenerError, setUrlShortenerError] = useState<string | null>(null);

  useEffect(() => {
    setSlugInput(activeChurch?.slug || '');
    setSlugSuccess(null);
    setSlugError(null);
  }, [activeChurch?.id, activeChurch?.slug]);

  const canEditChurchSettings = isPlatformAdmin;
  const canConfigureUrlShortener = canEditChurchSettings;
  const canViewSmsStatus = canEditChurchSettings;

  useEffect(() => {
    if (!activeChurch?.id || !canViewSmsStatus) {
      setGwStatus(null);
      return;
    }

    let cancelled = false;
    const loadGateway = async () => {
      setIsLoadingGw(true);
      setGwSuccess(null);
      setGwError(null);
      setTestResult(null);
      setGwPassword('');
      try {
        const status = await getChurchSmsGatewayStatus(activeChurch.id);
        if (cancelled) return;
        setGwStatus(status);
        setGwEnabled(status.configured ? status.enabled : true);
        setGwUrl(status.api_url || DEFAULT_ANDROID_SMS_GATEWAY_URL);
        setGwUsername(status.username || '');
        setGwDeviceId(status.device_id || '');
        setGwSimNumber(
          status.sim_number === 1 ? '1' : status.sim_number === 2 ? '2' : ''
        );
      } finally {
        if (!cancelled) setIsLoadingGw(false);
      }
    };

    void loadGateway();
    return () => {
      cancelled = true;
    };
  }, [activeChurch?.id, canViewSmsStatus]);

  useEffect(() => {
    if (!activeChurch?.id || !canViewSmsStatus) {
      setTxSmsEnabled(true);
      return;
    }

    let cancelled = false;
    const loadTxSmsPrefs = async () => {
      setIsLoadingTxSms(true);
      setTxSmsSuccess(null);
      setTxSmsError(null);
      try {
        const prefs = await getChurchTransactionSmsPreferences(activeChurch.id);
        if (!cancelled) {
          setTxSmsEnabled(prefs.transaction_sms_enabled);
        }
      } catch {
        if (!cancelled) {
          setTxSmsEnabled(true);
        }
      } finally {
        if (!cancelled) setIsLoadingTxSms(false);
      }
    };

    void loadTxSmsPrefs();
    return () => {
      cancelled = true;
    };
  }, [activeChurch?.id, canViewSmsStatus]);

  const handleSaveTransactionSmsSetting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChurch || !canEditChurchSettings) return;

    setTxSmsSuccess(null);
    setTxSmsError(null);
    setIsSavingTxSms(true);
    try {
      const saved = await saveChurchTransactionSmsPreferences({
        churchId: activeChurch.id,
        transactionSmsEnabled: txSmsEnabled,
      });
      setTxSmsEnabled(saved.transaction_sms_enabled);
      setTxSmsSuccess(
        saved.transaction_sms_enabled
          ? 'Transaction SMS on Record New Donation is now enabled.'
          : 'Transaction SMS on Record New Donation is now disabled (Member Broadcast SMS remains unaffected).'
      );
    } catch (err: unknown) {
      setTxSmsError(
        err instanceof Error ? err.message : 'Failed to save transaction SMS setting.'
      );
    } finally {
      setIsSavingTxSms(false);
    }
  };

  useEffect(() => {
    if (!activeChurch?.id || !canConfigureUrlShortener) {
      setUrlShortenerStatus(null);
      return;
    }

    let cancelled = false;
    const loadUrlShortener = async () => {
      setIsLoadingUrlShortener(true);
      setUrlShortenerSuccess(null);
      setUrlShortenerError(null);
      setUrlShortenerApiKey('');
      try {
        const status = await getChurchUrlShortenerStatus(activeChurch.id);
        if (cancelled) return;
        setUrlShortenerStatus(status);
        setUrlShortenerEnabled(status.configured ? status.enabled : true);
      } finally {
        if (!cancelled) setIsLoadingUrlShortener(false);
      }
    };

    void loadUrlShortener();
    return () => {
      cancelled = true;
    };
  }, [activeChurch?.id, canConfigureUrlShortener]);

  useEffect(() => {
    if (!activeChurch?.id) {
      setLbPrefs({ ...DEFAULT_LEADERBOARD_PREFERENCES });
      return;
    }

    let cancelled = false;
    const loadLeaderboardPrefs = async () => {
      setIsLoadingLbPrefs(true);
      setLbSuccess(null);
      setLbError(null);
      try {
        const prefs = await getChurchLeaderboardPreferences(activeChurch.id);
        if (!cancelled) {
          setLbPrefs(normalizeLeaderboardPreferences(prefs));
        }
      } catch {
        if (!cancelled) {
          setLbPrefs(normalizeLeaderboardPreferences(leaderboardPreferences));
        }
      } finally {
        if (!cancelled) setIsLoadingLbPrefs(false);
      }
    };

    void loadLeaderboardPrefs();
    return () => {
      cancelled = true;
    };
  }, [activeChurch?.id]);

  const handleSaveLeaderboardSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChurch || !canEditChurchSettings) return;

    setLbSuccess(null);
    setLbError(null);
    setIsSavingLbPrefs(true);
    try {
      const saved = await saveChurchLeaderboardPreferences({
        churchId: activeChurch.id,
        preferences: lbPrefs,
      });
      setLbPrefs(saved);
      updateLeaderboardPreferencesInState(saved);
      setLbSuccess('Leaderboard privacy and visibility settings saved.');
    } catch (err: unknown) {
      setLbError(
        err instanceof Error ? err.message : 'Failed to save leaderboard settings.'
      );
    } finally {
      setIsSavingLbPrefs(false);
    }
  };

  const canEditSlug = canEditChurchSettings;
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const livePortalUrl = buildChurchPortalUrl(
    origin,
    slugInput || activeChurch?.slug || 'church'
  );
  const sampleAutoPrefix = buildAutoReceiptPrefix(activeChurch?.code, new Date());
  const sampleMemberPrefix = buildChurchMemberPrefix(activeChurch?.code);

  const handleCopyUrl = async () => {
    if (!activeChurch) return;
    const savedUrl = buildChurchPortalUrl(origin, activeChurch.slug);
    try {
      await navigator.clipboard.writeText(savedUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleSaveSlug = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChurch || !canEditSlug) return;

    setIsSavingSlug(true);
    setSlugSuccess(null);
    setSlugError(null);

    try {
      const validation = validateChurchSlug(slugInput);
      if (!validation.valid) {
        setSlugError(validation.error || 'Please enter a valid church URL slug.');
        setIsSavingSlug(false);
        return;
      }

      const availability = await checkChurchSlugAvailability(
        validation.normalized,
        activeChurch.id
      );
      if (!availability.available) {
        setSlugError(availability.reason || 'This URL slug is already used by another church.');
        setIsSavingSlug(false);
        return;
      }

      if (!supabase) {
        const updatedList = getPreviewChurches().map((c) =>
          c.id === activeChurch.id
            ? { ...c, slug: availability.normalizedSlug, updated_at: new Date().toISOString() }
            : c
        );
        savePreviewChurches(updatedList);
        const updatedTarget = updatedList.find((c) => c.id === activeChurch.id);
        if (updatedTarget) updateScopedChurchInState(updatedTarget);
      } else {
        const { data, error } = await supabase
          .from('churches')
          .update({ slug: availability.normalizedSlug })
          .eq('id', activeChurch.id)
          .select()
          .single();

        if (error) throw error;
        if (data) updateScopedChurchInState(data as Church);
        await refreshUserData();
      }

      setSlugInput(availability.normalizedSlug);
      setSlugSuccess(
        `Church URL updated to /${availability.normalizedSlug}`
      );
    } catch (err: unknown) {
      setSlugError(err instanceof Error ? err.message : 'Failed to update church URL slug.');
    } finally {
      setIsSavingSlug(false);
    }
  };

  const handleSaveSmsGateway = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChurch || !canEditChurchSettings) return;

    setGwSuccess(null);
    setGwError(null);
    setTestResult(null);

    const urlCheck = validateAndroidSmsGatewayUrl(gwUrl);
    if (!urlCheck.valid) {
      setGwError(urlCheck.error || 'Please enter a valid HTTPS Gateway URL.');
      return;
    }

    if (!gwUsername.trim()) {
      setGwError('Gateway username is required.');
      return;
    }

    if (!gwStatus?.has_password && !gwPassword.trim()) {
      setGwError('Gateway password is required for initial setup.');
      return;
    }

    setIsSavingGw(true);
    try {
      const updated = await upsertChurchSmsGateway({
        churchId: activeChurch.id,
        enabled: gwEnabled,
        apiUrl: urlCheck.normalized,
        username: gwUsername.trim(),
        password: gwPassword.trim(),
        deviceId: gwDeviceId.trim() || null,
        simNumber: gwSimNumber === '1' ? 1 : gwSimNumber === '2' ? 2 : null,
      });

      setGwStatus(updated);
      setGwUrl(updated.api_url);
      setGwPassword('');
      setGwSuccess(
        updated.enabled
          ? 'Android SMS Gateway saved and enabled for automatic donation receipts.'
          : 'Android SMS Gateway saved (automatic dispatch is currently paused).'
      );
    } catch (err: unknown) {
      setGwError(
        err instanceof Error ? err.message : 'Failed to save Android SMS Gateway configuration.'
      );
    } finally {
      setIsSavingGw(false);
    }
  };

  const handleSendTestSms = async () => {
    if (!activeChurch || !canEditChurchSettings) return;

    setTestResult(null);
    const e164 = formatPhoneForSmsGateway(testPhone);
    if (!e164) {
      setTestResult({
        ok: false,
        text: 'Enter a valid 10-digit Indian mobile number (or E.164 number with +) to test.',
      });
      return;
    }

    setIsSendingTest(true);
    try {
      const res = await sendTestSms({
        churchId: activeChurch.id,
        phone: e164,
      });
      setTestResult({ ok: res.ok, text: res.message });
    } catch (err: unknown) {
      setTestResult({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to send test SMS.',
      });
    } finally {
      setIsSendingTest(false);
    }
  };

  const handleSaveUrlShortener = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChurch || !canConfigureUrlShortener) return;

    setUrlShortenerSuccess(null);
    setUrlShortenerError(null);

    const keyValidation = validateUrlVanishApiKey(urlShortenerApiKey);
    if (!keyValidation.valid) {
      setUrlShortenerError(keyValidation.error || 'Please enter a valid UrlVanish API key.');
      return;
    }

    setIsSavingUrlShortener(true);
    try {
      const updated = await upsertChurchUrlShortener({
        churchId: activeChurch.id,
        enabled: urlShortenerEnabled,
        apiKey: keyValidation.normalized,
        clearApiKey: false,
      });
      setUrlShortenerStatus(updated);
      setUrlShortenerEnabled(updated.enabled);
      setUrlShortenerApiKey('');
      if (updated.has_api_key && updated.enabled) {
        setUrlShortenerSuccess(
          'UrlVanish API key saved and active for member portal link shortening.'
        );
      } else if (updated.has_api_key && !updated.enabled) {
        setUrlShortenerSuccess(
          'Saved UrlVanish API key is paused; member links will use the UrlVanish free tier.'
        );
      } else {
        setUrlShortenerSuccess(
          'UrlVanish settings saved. No API key configured — using the free tier automatically.'
        );
      }
    } catch (err: unknown) {
      setUrlShortenerError(
        err instanceof Error ? err.message : 'Failed to save UrlVanish configuration.'
      );
    } finally {
      setIsSavingUrlShortener(false);
    }
  };

  const handleClearUrlShortenerKey = async () => {
    if (!activeChurch || !canConfigureUrlShortener || !urlShortenerStatus?.has_api_key) return;

    setUrlShortenerSuccess(null);
    setUrlShortenerError(null);
    setIsSavingUrlShortener(true);
    try {
      const updated = await upsertChurchUrlShortener({
        churchId: activeChurch.id,
        enabled: true,
        apiKey: '',
        clearApiKey: true,
      });
      setUrlShortenerStatus(updated);
      setUrlShortenerEnabled(updated.enabled);
      setUrlShortenerApiKey('');
      setUrlShortenerSuccess(
        'Saved UrlVanish API key cleared. Member links will continue shortening on the free tier.'
      );
    } catch (err: unknown) {
      setUrlShortenerError(
        err instanceof Error ? err.message : 'Failed to clear UrlVanish API key.'
      );
    } finally {
      setIsSavingUrlShortener(false);
    }
  };

  if (!canEditChurchSettings) {
    return (
      <div className="max-w-xl mx-auto bg-slate-900 border border-slate-800 rounded-3xl p-8 text-center space-y-3 shadow-2xl">
        <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-400 flex items-center justify-center mx-auto">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h1 className="text-lg font-bold text-white">Platform Admin Access Required</h1>
        <p className="text-xs text-slate-400 leading-relaxed">
          Church Administration Settings are restricted to{' '}
          <strong className="text-slate-200">Platform Admins</strong>.
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div>
        <h1 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
          <Settings className="w-5 h-5 text-sky-400" />
          <span>Church Administration Settings</span>
        </h1>
        <p className="text-xs text-slate-400">
          Operational configuration for{' '}
          <strong className="text-slate-200">{activeChurch?.name}</strong>
        </p>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-6 text-xs">
        {/* Dedicated Church Sign-In & Onboarding URL */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-white font-semibold">
              <Link2 className="w-4 h-4 text-sky-400" />
              <span>Dedicated Church Sign-In &amp; Onboarding URL</span>
            </div>
            {activeChurch && (
              <button
                type="button"
                onClick={handleCopyUrl}
                className="px-3 py-1.5 rounded-lg bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/20 text-sky-300 font-medium text-[11px] flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {copiedLink ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedLink ? 'Copied!' : 'Copy Church URL'}</span>
              </button>
            )}
          </div>

          <p className="text-slate-400 text-[11px] leading-relaxed">
            Share this link with members and new applicants. It displays{' '}
            <strong className="text-slate-200">{activeChurch?.name}</strong> details on the login
            screen, auto-selects this church during onboarding, and prevents members from switching
            to any other church.
          </p>

          {slugSuccess && (
            <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 rounded-xl text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{slugSuccess}</span>
            </div>
          )}

          {slugError && (
            <div className="p-3 bg-red-500/10 border border-red-500/20 text-red-300 rounded-xl text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{slugError}</span>
            </div>
          )}

          <form onSubmit={handleSaveSlug} className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="flex-1 flex items-stretch bg-slate-950 border border-slate-700 rounded-xl overflow-hidden focus-within:border-sky-500">
                <span className="px-3 py-2 bg-slate-900 border-r border-slate-800 text-slate-400 font-mono flex items-center select-none">
                  /
                </span>
                <input
                  type="text"
                  value={slugInput}
                  onChange={(e) => {
                    setSlugInput(normalizeChurchSlugInput(e.target.value));
                    if (slugError) setSlugError(null);
                    if (slugSuccess) setSlugSuccess(null);
                  }}
                  readOnly={!canEditSlug}
                  disabled={!canEditSlug}
                  placeholder="grace-bethel"
                  className="flex-1 bg-transparent px-3 py-2 text-white font-mono focus:outline-none disabled:opacity-70"
                />
              </div>

              {canEditSlug && (
                <button
                  type="submit"
                  disabled={isSavingSlug}
                  className="bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white font-semibold px-4 py-2 rounded-xl flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isSavingSlug ? 'Saving...' : 'Save URL Slug'}</span>
                </button>
              )}
            </div>

            <div className="p-3 bg-slate-950 rounded-xl border border-slate-800 font-mono text-sky-300 text-[11px] flex items-center justify-between gap-2">
              <span className="text-slate-400 shrink-0">Active Link Preview</span>
              <span className="truncate">{livePortalUrl}</span>
            </div>
          </form>
        </div>

        {/* Automatic Member ID Format (Read-only explanation) */}
        <div className="pt-4 border-t border-slate-800 space-y-2">
          <div className="flex items-center gap-2 text-white font-semibold">
            <Users className="w-4 h-4 text-sky-400" />
            <span>Automatic Member ID Series</span>
          </div>
          <p className="text-slate-400 text-[11px] leading-relaxed">
            Newly created or approved members automatically receive sequential IDs prefixed with
            your church code starting at 1. Existing historical member IDs remain unchanged, and your
            church code is locked once members exist.
          </p>
          <div className="p-3 bg-slate-950 rounded-xl border border-slate-800 font-mono text-sky-300 flex items-center justify-between gap-2">
            <span>New Member ID Sequence</span>
            <span className="font-semibold tabular-nums">
              {sampleMemberPrefix}1, {sampleMemberPrefix}2, ...
            </span>
          </div>
        </div>

        {/* Automatic Receipt Format (Read-only explanation) */}
        <div className="pt-4 border-t border-slate-800 space-y-2">
          <div className="flex items-center gap-2 text-white font-semibold">
            <Receipt className="w-4 h-4 text-sky-400" />
            <span>Automatic Receipt Number Format</span>
          </div>
          <p className="text-slate-400 text-[11px] leading-relaxed">
            Manual receipt prefix configuration is disabled. Receipt prefixes are automatically
            generated from your church code and the donation date&apos;s financial year (1 April
            &ndash; 31 March). Staff only enter the numeric receipt number.
          </p>
          <div className="p-3 bg-slate-950 rounded-xl border border-slate-800 font-mono text-sky-300 flex items-center justify-between gap-2">
            <span>Current Financial Year Format</span>
            <span className="font-semibold tabular-nums">{sampleAutoPrefix}142</span>
          </div>
        </div>

        {/* Leaderboard Privacy & Visibility (Platform Admin only) */}
        <div className="pt-4 border-t border-slate-800 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-white font-semibold">
              <Trophy className="w-4 h-4 text-amber-400" />
              <span>Leaderboard Privacy &amp; Visibility</span>
            </div>
            <span className="text-[11px] font-mono text-slate-400">
              {isLoadingLbPrefs
                ? 'Loading preferences...'
                : lbPrefs.mask_member_names
                ? 'Names Masked (R*** K***)'
                : 'Full Names Shown'}
            </span>
          </div>

          <p className="text-slate-400 text-[11px] leading-relaxed">
            Control whether donor names are partially masked and whether the leaderboard appears in
            the signed-in Member view and single-use Member Portal links. Church staff (Platform
            Admins, Accountants, and Collectors) always retain full unmasked access.
          </p>

          {!canEditChurchSettings ? (
            <div className="p-3 bg-slate-950 rounded-xl border border-slate-800 text-[11px] text-slate-400">
              Only Platform Admins can update leaderboard visibility and name masking preferences.
            </div>
          ) : (
            <div className="space-y-4">
              {lbSuccess && (
                <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 rounded-xl text-xs flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{lbSuccess}</span>
                </div>
              )}

              {lbError && (
                <div className="p-3 bg-red-500/10 border border-red-500/20 text-red-300 rounded-xl text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{lbError}</span>
                </div>
              )}

              <form
                onSubmit={handleSaveLeaderboardSettings}
                className="space-y-3.5 bg-slate-950 p-4 rounded-2xl border border-slate-800"
              >
                <label className="flex items-center justify-between gap-3 cursor-pointer pb-3 border-b border-slate-800/80">
                  <div>
                    <span className="block text-xs font-semibold text-white">
                      Mask Donor Names for Members &amp; Share Links
                    </span>
                    <span className="text-[11px] text-slate-400">
                      Displays peer names as partial initials (for example,{' '}
                      <span className="font-mono text-slate-200">&quot;Rajan Kumar&quot;</span>{' '}
                      &rarr;{' '}
                      <span className="font-mono text-sky-300">&quot;R*** K***&quot;</span>). Staff
                      still see full names.
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={lbPrefs.mask_member_names}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setLbPrefs((prev) => ({ ...prev, mask_member_names: checked }));
                      if (lbSuccess) setLbSuccess(null);
                      if (lbError) setLbError(null);
                    }}
                    className="w-4 h-4 accent-sky-500 rounded cursor-pointer shrink-0"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 cursor-pointer pb-3 border-b border-slate-800/80">
                  <div>
                    <span className="block text-xs font-semibold text-white">
                      Show Leaderboard to Signed-In Members
                    </span>
                    <span className="text-[11px] text-slate-400">
                      When turned off, the Leaderboard section is hidden from signed-in
                      members&apos; dashboard (staff still keep access).
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={lbPrefs.show_to_members}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setLbPrefs((prev) => ({ ...prev, show_to_members: checked }));
                      if (lbSuccess) setLbSuccess(null);
                      if (lbError) setLbError(null);
                    }}
                    className="w-4 h-4 accent-sky-500 rounded cursor-pointer shrink-0"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 cursor-pointer pb-1">
                  <div>
                    <span className="block text-xs font-semibold text-white">
                      Show Leaderboard on Single-Use Member Links
                    </span>
                    <span className="text-[11px] text-slate-400">
                      When turned off, one-time view-only portal links show only the member&apos;s
                      profile and donation history.
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={lbPrefs.show_in_share_links}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setLbPrefs((prev) => ({ ...prev, show_in_share_links: checked }));
                      if (lbSuccess) setLbSuccess(null);
                      if (lbError) setLbError(null);
                    }}
                    className="w-4 h-4 accent-sky-500 rounded cursor-pointer shrink-0"
                  />
                </label>

                <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[11px] text-slate-500">
                    Members: {lbPrefs.show_to_members ? 'Visible' : 'Hidden'} &middot; Share Links:{' '}
                    {lbPrefs.show_in_share_links ? 'Visible' : 'Hidden'}
                  </span>
                  <button
                    type="submit"
                    disabled={isSavingLbPrefs || isLoadingLbPrefs}
                    className="bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white font-semibold px-4 py-2 rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {isSavingLbPrefs ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {isSavingLbPrefs ? 'Saving...' : 'Save Leaderboard Settings'}
                    </span>
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>

        {/* Android SMS Gateway & Transaction SMS Configuration */}
        <div className="pt-4 border-t border-slate-800 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-white font-semibold">
              <MessageSquare className="w-4 h-4 text-sky-400" />
              <span>SMS Delivery (Android SMS Gateway)</span>
            </div>
            <span
              className={`text-[11px] font-mono font-medium ${
                gwStatus?.configured && gwStatus.enabled
                  ? 'text-emerald-400'
                  : gwStatus?.configured
                  ? 'text-amber-300'
                  : 'text-slate-400'
              }`}
            >
              {isLoadingGw
                ? 'Checking gateway...'
                : gwStatus?.configured && gwStatus.enabled
                ? 'Active · Cloud Server'
                : gwStatus?.configured
                ? 'Configured · Paused'
                : 'Not Configured'}
            </span>
          </div>

          <p className="text-slate-400 text-[11px] leading-relaxed">
            Automatically dispatches receipt confirmations and member broadcasts through your Android
            phone running <strong className="text-slate-200">capcom6 Android SMS Gateway</strong> in
            Cloud Server mode (<span className="font-mono text-sky-300">api.sms-gate.app</span>).
            Credentials stay isolated on the server and are never readable by members or browser
            scripts.
          </p>

          {!canViewSmsStatus ? (
            <div className="p-3 bg-slate-950 rounded-xl border border-slate-800 text-[11px] text-slate-400">
              Automatic receipt SMS is managed by your Platform Admin.
            </div>
          ) : !canEditChurchSettings ? (
            <div className="p-3.5 bg-slate-950 rounded-xl border border-slate-800 space-y-1.5 text-[11px]">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Gateway Endpoint</span>
                <span className="font-mono text-sky-300 truncate max-w-[260px]">
                  {gwStatus?.api_url || DEFAULT_ANDROID_SMS_GATEWAY_URL}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Transaction SMS (Record New Donation)</span>
                <span className="font-medium text-white">
                  {txSmsEnabled ? 'Enabled' : 'Disabled'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Gateway Connection</span>
                <span className="font-medium text-white">
                  {gwStatus?.configured && gwStatus.enabled
                    ? 'Active'
                    : gwStatus?.configured
                    ? 'Paused by Admin'
                    : 'Not configured yet'}
                </span>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {txSmsSuccess && (
                <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 rounded-xl text-xs flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{txSmsSuccess}</span>
                </div>
              )}

              {txSmsError && (
                <div className="p-3 bg-red-500/10 border border-red-500/20 text-red-300 rounded-xl text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{txSmsError}</span>
                </div>
              )}

              <form
                onSubmit={handleSaveTransactionSmsSetting}
                className="space-y-3 bg-slate-950 p-4 rounded-2xl border border-slate-800"
              >
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <div>
                    <span className="block text-xs font-semibold text-white">
                      Enable Transaction SMS on Record New Donation
                    </span>
                    <span className="text-[11px] text-slate-400">
                      Automatically sends a receipt confirmation SMS when staff record a donation.
                      Turning this off pauses receipt SMS while keeping Member Broadcast SMS active.
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={txSmsEnabled}
                    disabled={isLoadingTxSms || isSavingTxSms}
                    onChange={(e) => {
                      setTxSmsEnabled(e.target.checked);
                      if (txSmsSuccess) setTxSmsSuccess(null);
                      if (txSmsError) setTxSmsError(null);
                    }}
                    className="w-4 h-4 accent-sky-500 rounded cursor-pointer shrink-0"
                  />
                </label>

                <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[11px] text-slate-500">
                    Record New Donation SMS: {txSmsEnabled ? 'Enabled' : 'Disabled'}
                  </span>
                  <button
                    type="submit"
                    disabled={isSavingTxSms || isLoadingTxSms}
                    className="bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white font-semibold px-4 py-2 rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {isSavingTxSms ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {isSavingTxSms ? 'Saving...' : 'Save Transaction SMS Setting'}
                    </span>
                  </button>
                </div>
              </form>

              {gwSuccess && (
                <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 rounded-xl text-xs flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{gwSuccess}</span>
                </div>
              )}

              {gwError && (
                <div className="p-3 bg-red-500/10 border border-red-500/20 text-red-300 rounded-xl text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{gwError}</span>
                </div>
              )}

              <form onSubmit={handleSaveSmsGateway} className="space-y-3.5 bg-slate-950 p-4 rounded-2xl border border-slate-800">
                <label className="flex items-center justify-between gap-3 cursor-pointer pb-2 border-b border-slate-800/80">
                  <div>
                    <span className="block text-xs font-semibold text-white">
                      Enable Android SMS Gateway Connection
                    </span>
                    <span className="text-[11px] text-slate-400">
                      Master connection switch used for both Transaction SMS and Member Broadcast
                      campaigns; failures never undo saved donations.
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={gwEnabled}
                    onChange={(e) => setGwEnabled(e.target.checked)}
                    className="w-4 h-4 accent-sky-500 rounded cursor-pointer"
                  />
                </label>

                <div>
                  <label htmlFor="sms-gw-url" className="block text-[11px] font-medium text-slate-300 mb-1">
                    Cloud Server API URL <span className="text-red-400">*</span>
                  </label>
                  <div className="relative">
                    <Server className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-2.5" />
                    <input
                      id="sms-gw-url"
                      type="url"
                      value={gwUrl}
                      onChange={(e) => setGwUrl(e.target.value)}
                      required
                      placeholder={DEFAULT_ANDROID_SMS_GATEWAY_URL}
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl pl-9 pr-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-sky-500"
                    />
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="sms-gw-user" className="block text-[11px] font-medium text-slate-300 mb-1">
                      Gateway Username <span className="text-red-400">*</span>
                    </label>
                    <input
                      id="sms-gw-user"
                      type="text"
                      autoComplete="off"
                      value={gwUsername}
                      onChange={(e) => setGwUsername(e.target.value)}
                      required
                      placeholder="Username from Android app"
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-sky-500"
                    />
                  </div>

                  <div>
                    <label htmlFor="sms-gw-pass" className="block text-[11px] font-medium text-slate-300 mb-1">
                      Gateway Password{' '}
                      {gwStatus?.has_password ? (
                        <span className="text-slate-400 font-normal">(Saved)</span>
                      ) : (
                        <span className="text-red-400">*</span>
                      )}
                    </label>
                    <input
                      id="sms-gw-pass"
                      type="password"
                      autoComplete="new-password"
                      value={gwPassword}
                      onChange={(e) => setGwPassword(e.target.value)}
                      required={!gwStatus?.has_password}
                      placeholder={
                        gwStatus?.has_password
                          ? 'Leave blank to keep saved password'
                          : 'Password from Android app'
                      }
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-sky-500"
                    />
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="sms-gw-sim" className="block text-[11px] font-medium text-slate-300 mb-1">
                      SIM Slot <span className="text-slate-400 font-normal">(Optional)</span>
                    </label>
                    <select
                      id="sms-gw-sim"
                      value={gwSimNumber}
                      onChange={(e) => setGwSimNumber(e.target.value as '' | '1' | '2')}
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-500"
                    >
                      <option value="">Automatic (Phone Default SIM)</option>
                      <option value="1">SIM 1</option>
                      <option value="2">SIM 2</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="sms-gw-device" className="block text-[11px] font-medium text-slate-300 mb-1">
                      Device ID <span className="text-slate-400 font-normal">(Optional)</span>
                    </label>
                    <input
                      id="sms-gw-device"
                      type="text"
                      value={gwDeviceId}
                      onChange={(e) => setGwDeviceId(e.target.value)}
                      placeholder="Only needed for multi-device accounts"
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-sky-500"
                    />
                  </div>
                </div>

                <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[11px] text-slate-500 font-mono">
                    POST /messages &middot; HTTP Basic Auth
                  </span>
                  <button
                    type="submit"
                    disabled={isSavingGw}
                    className="bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white font-semibold px-4 py-2 rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {isSavingGw ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    <span>{isSavingGw ? 'Saving...' : 'Save SMS Gateway'}</span>
                  </button>
                </div>
              </form>

              {gwStatus?.configured && (
                <div className="bg-slate-950 p-4 rounded-2xl border border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-white">Send Test SMS</span>
                    <span className="text-[11px] text-slate-400">Uses saved gateway settings</span>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="tel"
                      value={testPhone}
                      onChange={(e) => setTestPhone(e.target.value)}
                      placeholder="10-digit mobile (e.g. 9840012345)"
                      className="flex-1 bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-sky-500"
                    />
                    <button
                      type="button"
                      onClick={handleSendTestSms}
                      disabled={isSendingTest}
                      className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-semibold px-4 py-2 rounded-xl flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {isSendingTest ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Send className="w-3.5 h-3.5" />
                      )}
                      <span>{isSendingTest ? 'Sending...' : 'Send Test SMS'}</span>
                    </button>
                  </div>

                  {testResult && (
                    <div
                      className={`p-2.5 rounded-xl border text-[11px] flex items-center gap-2 ${
                        testResult.ok
                          ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-300'
                          : 'bg-red-500/10 border-red-500/20 text-red-300'
                      }`}
                    >
                      {testResult.ok ? (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>{testResult.text}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Member Link Shortener (UrlVanish) Configuration */}
        <div className="pt-4 border-t border-slate-800 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-white font-semibold">
              <KeyRound className="w-4 h-4 text-sky-400" />
              <span>Member Link Shortener (UrlVanish)</span>
            </div>
            {canConfigureUrlShortener && (
              <span
                className={`text-[11px] font-mono font-medium ${
                  urlShortenerStatus?.has_api_key && urlShortenerStatus.enabled
                    ? 'text-emerald-400'
                    : urlShortenerStatus?.has_api_key
                    ? 'text-amber-300'
                    : 'text-sky-300'
                }`}
              >
                {isLoadingUrlShortener
                  ? 'Checking configuration...'
                  : urlShortenerStatus?.has_api_key && urlShortenerStatus.enabled
                  ? 'API Key Active · 1,000 req/hr'
                  : urlShortenerStatus?.has_api_key
                  ? 'Key Paused · Free Tier Active'
                  : 'Using Free Tier · 100 req/hr'}
              </span>
            )}
          </div>

          <p className="text-slate-400 text-[11px] leading-relaxed">
            Automatically shortens long single-use Member Portal links via{' '}
            <strong className="text-slate-200">UrlVanish</strong> before copying or sharing on
            WhatsApp. Works out of the box on the free tier (up to 100 links/hr), or add a
            church API key for up to 1,000 links/hr. API keys remain hidden on the server.
          </p>

          {!canConfigureUrlShortener ? (
            <div className="p-3 bg-slate-950 rounded-xl border border-slate-800 text-[11px] text-slate-400">
              Only Platform Admins can configure or manage the UrlVanish API key.
              Member portal links still shorten automatically when generated.
            </div>
          ) : (
            <div className="space-y-4">
              {urlShortenerSuccess && (
                <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 rounded-xl text-xs flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{urlShortenerSuccess}</span>
                </div>
              )}

              {urlShortenerError && (
                <div className="p-3 bg-red-500/10 border border-red-500/20 text-red-300 rounded-xl text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{urlShortenerError}</span>
                </div>
              )}

              <form
                onSubmit={handleSaveUrlShortener}
                className="space-y-3.5 bg-slate-950 p-4 rounded-2xl border border-slate-800"
              >
                <label className="flex items-center justify-between gap-3 cursor-pointer pb-2 border-b border-slate-800/80">
                  <div>
                    <span className="block text-xs font-semibold text-white">
                      Use Saved UrlVanish API Key
                    </span>
                    <span className="text-[11px] text-slate-400">
                      Sends authenticated requests when a key is saved; falls back to free tier
                      automatically if unchecked or blank.
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={urlShortenerEnabled}
                    onChange={(e) => setUrlShortenerEnabled(e.target.checked)}
                    className="w-4 h-4 accent-sky-500 rounded cursor-pointer"
                  />
                </label>

                <div>
                  <label
                    htmlFor="urlvanish-api-key"
                    className="block text-[11px] font-medium text-slate-300 mb-1"
                  >
                    UrlVanish API Key{' '}
                    {urlShortenerStatus?.has_api_key ? (
                      <span className="text-emerald-400 font-normal">(Saved on server)</span>
                    ) : (
                      <span className="text-slate-400 font-normal">(Optional)</span>
                    )}
                  </label>
                  <input
                    id="urlvanish-api-key"
                    type="password"
                    autoComplete="new-password"
                    value={urlShortenerApiKey}
                    onChange={(e) => {
                      setUrlShortenerApiKey(e.target.value);
                      if (urlShortenerError) setUrlShortenerError(null);
                      if (urlShortenerSuccess) setUrlShortenerSuccess(null);
                    }}
                    placeholder={
                      urlShortenerStatus?.has_api_key
                        ? 'Leave blank to keep saved API key, or paste a new key'
                        : 'Paste API key from urlvanish.com (leave empty for free tier)'
                    }
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-sky-500"
                  />
                </div>

                <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[11px] text-slate-500 font-mono">
                    {urlShortenerStatus?.updated_at
                      ? `Updated ${new Date(urlShortenerStatus.updated_at).toLocaleDateString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        })}`
                      : 'GET urlvanish.com/api/shorten · Bearer Auth'}
                  </span>

                  <div className="flex flex-wrap items-center gap-2">
                    {urlShortenerStatus?.has_api_key && (
                      <button
                        type="button"
                        onClick={handleClearUrlShortenerKey}
                        disabled={isSavingUrlShortener}
                        className="bg-slate-900 hover:bg-red-500/10 border border-slate-700 hover:border-red-500/30 disabled:opacity-60 text-slate-300 hover:text-red-300 font-medium px-3 py-2 rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Clear Saved Key</span>
                      </button>
                    )}

                    <button
                      type="submit"
                      disabled={isSavingUrlShortener}
                      className="bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white font-semibold px-4 py-2 rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {isSavingUrlShortener ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Save className="w-3.5 h-3.5" />
                      )}
                      <span>{isSavingUrlShortener ? 'Saving...' : 'Save UrlVanish Settings'}</span>
                    </button>
                  </div>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
