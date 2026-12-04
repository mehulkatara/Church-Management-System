import React, { createContext, useContext, useEffect, useState, useMemo, useCallback } from 'react';
import type { User, Session } from '@supabase/supabase-js';
import { supabase, supabaseConfig, parseOAuthCallback, parseTokenString } from '../lib/supabase';
import { fetchAllPages } from '../lib/supabase-pagination';
import type {
  Church,
  Profile,
  ChurchAccess,
  AccessRequest,
  UserRole,
  LeaderboardPreferences,
} from '../types/database';
import {
  getHighestChurchRole,
  extractChurchSlugFromPath,
  buildChurchPortalUrl,
  canSwitchActiveChurch,
  DEFAULT_LEADERBOARD_PREFERENCES,
  normalizeLeaderboardPreferences,
} from '../lib/domain-logic';
import {
  getChurchLeaderboardPreferences,
  LEADERBOARD_SETTINGS_KEY,
  LEADERBOARD_PREFS_EVENT,
} from '../lib/leaderboard-settings';
import {
  DEFAULT_PREVIEW_CHURCHES,
  resolveActiveChurchBySlug,
  persistScopedChurchSlug,
  consumeOAuthScopedChurchSlug,
  SCOPED_CHURCH_SLUG_SESSION_KEY,
} from '../lib/church-slug';

interface AuthContextType {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  isPlatformAdmin: boolean;
  authorizedChurches: Church[];
  activeChurch: Church | null;
  scopedChurch: Church | null;
  isScopedChurchLoading: boolean;
  isChurchLocked: boolean;
  activeRole: UserRole | 'none';
  churchAccessList: ChurchAccess[];
  pendingRequests: AccessRequest[];
  churchPendingRequests: AccessRequest[];
  userRequests: AccessRequest[];
  activeRequest: AccessRequest | null;
  leaderboardPreferences: LeaderboardPreferences;
  googleProviderToken: string | null;
  isLoading: boolean;
  error: string | null;
  setActiveChurchId: (churchId: string) => void;
  updateScopedChurchInState: (church: Church) => void;
  updateLeaderboardPreferencesInState: (prefs: LeaderboardPreferences) => void;
  clearScopedChurch: () => void;
  refreshUserData: () => Promise<void>;
  refreshPendingApprovals: () => Promise<void>;
  signOut: () => Promise<void>;
  loginAsPersona: (persona: string) => void;
  authenticateWithToken: (tokenOrUrl: string) => boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const SAMPLE_CHURCH: Church = DEFAULT_PREVIEW_CHURCHES[0];

const KNOWN_NON_CHURCH_ROUTES = new Set([
  '/',
  '/home',
  '/privacy',
  '/privacy-policy',
  '/terms',
  '/terms-of-service',
  '/member-portal',
]);

function isKnownNonChurchRoute(pathname: string): boolean {
  const clean = (pathname || '').replace(/\/+$/, '') || '/';
  return KNOWN_NON_CHURCH_ROUTES.has(clean);
}

export const AuthProvider: React.FC<{
  children: React.ReactNode;
  pathname?: string;
  onReplacePath?: (path: string) => void;
}> = ({ children, pathname = '/', onReplacePath }) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [isPlatformAdmin, setIsPlatformAdmin] = useState<boolean>(false);
  const [churchAccessList, setChurchAccessList] = useState<ChurchAccess[]>([]);
  const [authorizedChurches, setAuthorizedChurches] = useState<Church[]>([]);
  const [activeChurch, setActiveChurch] = useState<Church | null>(null);
  const [scopedChurch, setScopedChurch] = useState<Church | null>(null);
  const [isScopedChurchLoading, setIsScopedChurchLoading] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      !isKnownNonChurchRoute(window.location.pathname) ||
      Boolean(window.sessionStorage.getItem(SCOPED_CHURCH_SLUG_SESSION_KEY))
    );
  });
  const [userRequests, setUserRequests] = useState<AccessRequest[]>([]);
  const [churchPendingRequests, setChurchPendingRequests] = useState<AccessRequest[]>([]);
  const [leaderboardPreferences, setLeaderboardPreferences] = useState<LeaderboardPreferences>({
    ...DEFAULT_LEADERBOARD_PREFERENCES,
  });
  const [googleProviderToken, setGoogleProviderToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Resolve church scope from root /<slug> URL or persisted OAuth/session handoff
  useEffect(() => {
    let isCancelled = false;

    const resolveScope = async () => {
      const currentPath =
        pathname || (typeof window !== 'undefined' ? window.location.pathname : '/');
      const isCandidateOrUnknownRoute = !isKnownNonChurchRoute(currentPath);
      const pathSlug = extractChurchSlugFromPath(currentPath);

      if (isCandidateOrUnknownRoute && !pathSlug) {
        // Legacy /c/<slug>, multi-segment, reserved, or malformed path -> silently redirect to standard login
        persistScopedChurchSlug(null);
        if (!isCancelled) {
          setScopedChurch(null);
          setIsScopedChurchLoading(false);
          if (onReplacePath) onReplacePath('/');
        }
        return;
      }

      const fallbackSlug = !isCandidateOrUnknownRoute ? consumeOAuthScopedChurchSlug() : null;
      const targetSlug = pathSlug || fallbackSlug;

      if (!targetSlug) {
        if (!isCancelled) {
          setScopedChurch(null);
          setIsScopedChurchLoading(false);
        }
        return;
      }

      if (!isCancelled) setIsScopedChurchLoading(true);
      const resolved = await resolveActiveChurchBySlug(targetSlug);

      if (isCancelled) return;

      if (resolved) {
        persistScopedChurchSlug(resolved.slug, false);
        setScopedChurch(resolved);
        // Restore canonical /<slug> path if returned to "/" after OAuth redirect
        if (!isCandidateOrUnknownRoute && onReplacePath && currentPath === '/') {
          onReplacePath(`/${resolved.slug}`);
        }
      } else {
        // Unrecognized or inactive church slug -> silently redirect to standard multi-church login
        persistScopedChurchSlug(null);
        setScopedChurch(null);
        if (isCandidateOrUnknownRoute && onReplacePath) {
          onReplacePath('/');
        }
      }

      setIsScopedChurchLoading(false);
    };

    resolveScope();
    return () => {
      isCancelled = true;
    };
  }, [pathname, onReplacePath]);

  // Setup synthetic persona for preview mode if selected in sessionStorage
  const applyPersona = useCallback(
    (persona: string, targetChurchOverride?: Church | null): boolean => {
      const baseDate = new Date().toISOString();
      const targetChurch = targetChurchOverride ?? scopedChurch ?? SAMPLE_CHURCH;

      if (persona === 'applicant_new') {
        const mockUser = {
          id: 'u-app-new-1234',
          email: 'applicant.new@gmail.com',
          user_metadata: { full_name: 'Abraham Lincoln Raj' },
          created_at: baseDate,
          app_metadata: { provider: 'google' },
        } as unknown as User;
        setUser(mockUser);
        setProfile({
          id: mockUser.id,
          email: mockUser.email || '',
          full_name: 'Abraham Lincoln Raj',
          phone: null,
          created_at: baseDate,
          updated_at: baseDate,
        });
        setIsPlatformAdmin(false);
        setChurchAccessList([]);
        setAuthorizedChurches([]);
        setActiveChurch(null);
        setUserRequests([]);
        setIsLoading(false);
        return true;
      }

      if (persona === 'applicant_draft') {
        const mockUser = {
          id: 'u-app-draft-5678',
          email: 'draft.applicant@gmail.com',
          user_metadata: { full_name: 'John Peter' },
          created_at: baseDate,
          app_metadata: { provider: 'google' },
        } as unknown as User;
        setUser(mockUser);
        setProfile({
          id: mockUser.id,
          email: mockUser.email || '',
          full_name: 'John Peter',
          phone: '+919840123456',
          created_at: baseDate,
          updated_at: baseDate,
        });
        setIsPlatformAdmin(false);
        setChurchAccessList([]);
        setAuthorizedChurches([]);
        setActiveChurch(null);
        setUserRequests([
          {
            id: 'req-draft-1',
            church_id: targetChurch.id,
            user_id: mockUser.id,
            applicant_name: 'John Peter',
            applicant_email: 'draft.applicant@gmail.com',
            applicant_phone: '+919840123456',
            date_of_birth: '1994-06-15',
            gender: 'male',
            village_name: 'Tambaram',
            submission_version: 1,
            is_draft: true,
            status: 'draft',
            requested_at: baseDate,
            decided_at: null,
            decided_by: null,
            decision_reason: null,
            linked_member_id: null,
            church: targetChurch,
          },
        ]);
        setIsLoading(false);
        return true;
      }

      if (persona === 'applicant_returned') {
        const mockUser = {
          id: 'u-app-ret-9999',
          email: 'applicant.returned@gmail.com',
          user_metadata: { full_name: 'Stephen Joseph' },
          created_at: baseDate,
          app_metadata: { provider: 'google' },
        } as unknown as User;
        setUser(mockUser);
        setProfile({
          id: mockUser.id,
          email: mockUser.email || '',
          full_name: 'Stephen Joseph',
          phone: '+919840999999',
          created_at: baseDate,
          updated_at: baseDate,
        });
        setIsPlatformAdmin(false);
        setChurchAccessList([]);
        setAuthorizedChurches([]);
        setActiveChurch(null);
        setUserRequests([
          {
            id: 'req-returned-1',
            church_id: targetChurch.id,
            user_id: mockUser.id,
            applicant_name: 'Stephen Joseph',
            applicant_email: 'applicant.returned@gmail.com',
            applicant_phone: '+919840999999',
            date_of_birth: '1992-11-04',
            gender: 'male',
            village_name: 'Kallakurichi',
            submission_version: 2,
            is_draft: false,
            status: 'returned_for_correction',
            requested_at: baseDate,
            decided_at: baseDate,
            decided_by: 'accountant-uuid',
            decision_reason:
              'Please verify your date of birth against your Aadhaar/church baptism record (year appears to be 1993, not 1992).',
            linked_member_id: null,
            church: targetChurch,
          },
        ]);
        setIsLoading(false);
        return true;
      }

      if (persona === 'applicant_pending') {
        const mockUser = {
          id: 'u-app-pend-7777',
          email: 'applicant.pending@gmail.com',
          user_metadata: { full_name: 'Mary Magdalene' },
          created_at: baseDate,
          app_metadata: { provider: 'google' },
        } as unknown as User;
        setUser(mockUser);
        setProfile({
          id: mockUser.id,
          email: mockUser.email || '',
          full_name: 'Mary Magdalene',
          phone: '+919884111222',
          created_at: baseDate,
          updated_at: baseDate,
        });
        setIsPlatformAdmin(false);
        setChurchAccessList([]);
        setAuthorizedChurches([]);
        setActiveChurch(null);
        setUserRequests([
          {
            id: 'req-pending-1',
            church_id: targetChurch.id,
            user_id: mockUser.id,
            applicant_name: 'Mary Magdalene',
            applicant_email: 'applicant.pending@gmail.com',
            applicant_phone: '+919884111222',
            date_of_birth: '1996-08-19',
            gender: 'female',
            village_name: 'Guindy',
            submission_version: 1,
            is_draft: false,
            status: 'pending',
            requested_at: baseDate,
            decided_at: null,
            decided_by: null,
            decision_reason: null,
            linked_member_id: null,
            church: targetChurch,
          },
        ]);
        setChurchPendingRequests([]);
        setIsLoading(false);
        return true;
      }

      if (persona === 'accountant') {
        const mockUser = {
          id: 'u-accountant-001',
          email: 'accountant@bethel.org',
          user_metadata: { full_name: 'Grace Thomas (Accountant)' },
          created_at: baseDate,
          app_metadata: { provider: 'google' },
        } as unknown as User;
        setUser(mockUser);
        setProfile({
          id: mockUser.id,
          email: 'accountant@bethel.org',
          full_name: 'Grace Thomas (Accountant)',
          phone: '+919840000001',
          created_at: baseDate,
          updated_at: baseDate,
        });
        setIsPlatformAdmin(false);
        const access: ChurchAccess = {
          id: 'acc-1',
          church_id: targetChurch.id,
          user_id: mockUser.id,
          role: 'accountant',
          status: 'approved',
          granted_at: baseDate,
          granted_by: 'platform_admin',
          notes: 'Assigned Church Accountant',
          church: targetChurch,
        };
        setChurchAccessList([access]);
        setAuthorizedChurches([targetChurch]);
        setActiveChurch(targetChurch);
        setUserRequests([]);
        setChurchPendingRequests([]);
        setIsLoading(false);
        return true;
      }

      if (persona === 'analytics') {
        const mockUser = {
          id: 'u-analytics-004',
          email: 'analytics@bethel.org',
          user_metadata: { full_name: 'Hannah Mathew (Analytics)' },
          created_at: baseDate,
          app_metadata: { provider: 'google' },
        } as unknown as User;
        setUser(mockUser);
        setProfile({
          id: mockUser.id,
          email: 'analytics@bethel.org',
          full_name: 'Hannah Mathew (Analytics)',
          phone: '+919840000004',
          created_at: baseDate,
          updated_at: baseDate,
        });
        setIsPlatformAdmin(false);
        const access: ChurchAccess = {
          id: 'acc-analytics-1',
          church_id: targetChurch.id,
          user_id: mockUser.id,
          role: 'analytics',
          status: 'approved',
          granted_at: baseDate,
          granted_by: 'accountant',
          notes: 'Assigned Read-Only Church Analytics',
          church: targetChurch,
        };
        setChurchAccessList([access]);
        setAuthorizedChurches([targetChurch]);
        setActiveChurch(targetChurch);
        setUserRequests([]);
        setChurchPendingRequests([]);
        setIsLoading(false);
        return true;
      }

      if (persona === 'collector') {
        const mockUser = {
          id: 'u-collector-005',
          email: 'collector@bethel.org',
          user_metadata: { full_name: 'Samuel Raj (Collector)' },
          created_at: baseDate,
          app_metadata: { provider: 'google' },
        } as unknown as User;
        setUser(mockUser);
        setProfile({
          id: mockUser.id,
          email: 'collector@bethel.org',
          full_name: 'Samuel Raj (Collector)',
          phone: '+919840000005',
          created_at: baseDate,
          updated_at: baseDate,
        });
        setIsPlatformAdmin(false);
        const access: ChurchAccess = {
          id: 'acc-collector-1',
          church_id: targetChurch.id,
          user_id: mockUser.id,
          role: 'collector',
          status: 'approved',
          granted_at: baseDate,
          granted_by: 'accountant',
          notes: 'Assigned Church Collector',
          church: targetChurch,
        };
        setChurchAccessList([access]);
        setAuthorizedChurches([targetChurch]);
        setActiveChurch(targetChurch);
        setUserRequests([]);
        setChurchPendingRequests([]);
        setIsLoading(false);
        return true;
      }

      if (persona === 'member') {
        const mockUser = {
          id: 'u-member-002',
          email: 'member@bethel.org',
          user_metadata: { full_name: 'David Paul (Member)' },
          created_at: baseDate,
          app_metadata: { provider: 'google' },
        } as unknown as User;
        setUser(mockUser);
        setProfile({
          id: mockUser.id,
          email: 'member@bethel.org',
          full_name: 'David Paul (Member)',
          phone: '+919840000002',
          created_at: baseDate,
          updated_at: baseDate,
        });
        setIsPlatformAdmin(false);
        const allDemoChurches = DEFAULT_PREVIEW_CHURCHES;
        const accessList: ChurchAccess[] = allDemoChurches.map((ch, idx) => ({
          id: `acc-member-${idx + 1}`,
          church_id: ch.id,
          user_id: mockUser.id,
          role: 'member',
          status: 'approved',
          granted_at: baseDate,
          granted_by: 'accountant',
          notes: 'Verified Member',
          church: ch,
        }));
        setChurchAccessList(accessList);
        setAuthorizedChurches(allDemoChurches);
        setActiveChurch(targetChurch);
        setUserRequests([]);
        setChurchPendingRequests([]);
        setIsLoading(false);
        return true;
      }

      if (persona === 'admin' || persona === 'platform_admin') {
        const mockUser = {
          id: 'u-admin-003',
          email: 'admin@bethel.org',
          user_metadata: { full_name: 'Platform Administrator' },
          created_at: baseDate,
          app_metadata: { provider: 'google' },
        } as unknown as User;
        setUser(mockUser);
        setProfile({
          id: mockUser.id,
          email: 'admin@bethel.org',
          full_name: 'Platform Administrator',
          phone: '+919840000003',
          created_at: baseDate,
          updated_at: baseDate,
        });
        setIsPlatformAdmin(true);
        setChurchAccessList([]);
        setAuthorizedChurches(DEFAULT_PREVIEW_CHURCHES);
        setActiveChurch(targetChurch);
        setUserRequests([]);
        setChurchPendingRequests([]);
        setIsLoading(false);
        return true;
      }

      return false;
    },
    [scopedChurch]
  );

  // Keep activeChurch synced to scopedChurch whenever scopedChurch resolves for an authenticated session
  useEffect(() => {
    if (!scopedChurch || !user) return;
    const matchInAuthorized = authorizedChurches.find((c) => c.id === scopedChurch.id);
    if (matchInAuthorized) {
      setActiveChurch(matchInAuthorized);
    }
  }, [scopedChurch, authorizedChurches, user]);

  const fetchUserData = async (currentUser: User) => {
    // If a preview persona is stored, apply it directly
    const storedPersona = window.sessionStorage.getItem('cms_preview_persona');
    if (storedPersona && applyPersona(storedPersona)) {
      return;
    }

    // Initialize immediate profile from user Google metadata
    const initialFullName =
      currentUser.user_metadata?.full_name ||
      currentUser.user_metadata?.name ||
      currentUser.email?.split('@')[0] ||
      'User';

    const defaultProfile: Profile = {
      id: currentUser.id,
      email: currentUser.email || '',
      full_name: initialFullName,
      phone: currentUser.user_metadata?.phone || null,
      created_at: currentUser.created_at,
      updated_at: currentUser.created_at,
    };
    setProfile(defaultProfile);

    // Check for cached access requests for this user
    try {
      const cachedReqs = localStorage.getItem(`cms_requests_${currentUser.id}`);
      if (cachedReqs) {
        const parsed = JSON.parse(cachedReqs);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setUserRequests(parsed as AccessRequest[]);
        }
      }
    } catch {
      // ignore
    }

    if (!supabase) {
      setIsLoading(false);
      return;
    }

    try {
      setError(null);

      // 1. Fetch Profile
      const { data: profileData } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', currentUser.id)
        .maybeSingle();

      if (profileData) {
        setProfile(profileData as Profile);
      }

      // 2. Check Platform Admin
      const { data: adminData } = await supabase
        .from('platform_admins')
        .select('user_id')
        .eq('user_id', currentUser.id)
        .maybeSingle();

      const isAdmin = Boolean(adminData);
      setIsPlatformAdmin(isAdmin);

      // 3. Fetch Church Access (only approved status grants church access)
      const { data: accessData } = await supabase
        .from('church_access')
        .select('*, church:churches(*)')
        .eq('user_id', currentUser.id)
        .eq('status', 'approved');

      const approvedAccess = (accessData || []) as ChurchAccess[];
      setChurchAccessList(approvedAccess);

      // 4. Fetch All User Access Requests (including draft, pending, returned_for_correction, rejected)
      const { data: requestsData } = await supabase
        .from('access_requests')
        .select('*, church:churches(*)')
        .eq('user_id', currentUser.id)
        .order('requested_at', { ascending: false });

      if (requestsData && requestsData.length > 0) {
        setUserRequests(requestsData as AccessRequest[]);
        try {
          localStorage.setItem(`cms_requests_${currentUser.id}`, JSON.stringify(requestsData));
        } catch {
          // ignore
        }
      }

      // 5. Determine Authorized Churches list
      if (isAdmin) {
        const { data: allChurches } = await supabase
          .from('churches')
          .select('*')
          .eq('is_active', true)
          .order('name');
        const churches = (allChurches || []) as Church[];
        setAuthorizedChurches(churches);
        if (churches.length > 0) {
          const scopedMatch = scopedChurch ? churches.find((c) => c.id === scopedChurch.id) : null;
          if (scopedMatch) {
            setActiveChurch(scopedMatch);
          } else if (!activeChurch) {
            setActiveChurch(churches[0]);
          }
        }
      } else {
        const churchesMap = new Map<string, Church>();
        for (const item of approvedAccess) {
          if (item.church && item.church.is_active) {
            churchesMap.set(item.church.id, item.church);
          }
        }
        const userChurches = Array.from(churchesMap.values());
        setAuthorizedChurches(userChurches);

        if (userChurches.length > 0) {
          const scopedMatch = scopedChurch ? churchesMap.get(scopedChurch.id) : null;
          if (scopedMatch) {
            setActiveChurch(scopedMatch);
          } else if (!activeChurch || !churchesMap.has(activeChurch.id)) {
            setActiveChurch(userChurches[0]);
          }
        } else {
          setActiveChurch(null);
        }
      }
    } catch (err: unknown) {
      console.warn('Notice loading database permissions (authenticated profile active):', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    // Check if test persona is active in sessionStorage
    const storedPersona = window.sessionStorage.getItem('cms_preview_persona');
    if (storedPersona) {
      applyPersona(storedPersona);
      return;
    }

    let isMounted = true;
    let authSubscription: { unsubscribe: () => void } | null = null;

    const persistOAuthStorage = (nextUser: User, nextSession: Session | null) => {
      try {
        localStorage.setItem('cms_oauth_user', JSON.stringify(nextUser));
        if (nextSession) {
          localStorage.setItem('cms_oauth_session', JSON.stringify(nextSession));
        }
      } catch {
        // ignore
      }
    };

    const clearOAuthStorage = () => {
      try {
        localStorage.removeItem('cms_oauth_user');
        localStorage.removeItem('cms_oauth_session');
      } catch {
        // ignore
      }
    };

    const syncSupabaseAndFetch = async () => {
      // A. Check for OAuth callback token in the URL hash fragment
      const oauthData = parseOAuthCallback();
      if (oauthData) {
        const payload = oauthData.payload;
        const oauthUser: User = {
          id: payload.sub,
          app_metadata: payload.app_metadata || { provider: 'google', providers: ['google'] },
          user_metadata: payload.user_metadata || {},
          aud: payload.aud || 'authenticated',
          confirmation_sent_at: '',
          recovery_sent_at: '',
          email_change_sent_at: '',
          new_email: '',
          invited_at: '',
          action_link: '',
          email: payload.email || '',
          phone: payload.phone || '',
          created_at: payload.iat ? new Date(payload.iat * 1000).toISOString() : new Date().toISOString(),
          confirmed_at: payload.iat ? new Date(payload.iat * 1000).toISOString() : new Date().toISOString(),
          email_confirmed_at: payload.iat ? new Date(payload.iat * 1000).toISOString() : new Date().toISOString(),
          phone_confirmed_at: '',
          last_sign_in_at: payload.iat ? new Date(payload.iat * 1000).toISOString() : new Date().toISOString(),
          role: payload.role || 'authenticated',
          updated_at: new Date().toISOString(),
          identities: [],
          factors: [],
        };

        const oauthSession: Session = {
          access_token: oauthData.accessToken,
          refresh_token: oauthData.refreshToken || '',
          expires_in: oauthData.expiresIn || 3600,
          expires_at: payload.exp || Math.floor(Date.now() / 1000) + 3600,
          token_type: 'bearer',
          user: oauthUser,
        };

        try {
          window.history.replaceState(null, '', window.location.pathname + window.location.search);
        } catch {
          // ignore
        }

        persistOAuthStorage(oauthUser, oauthSession);

        if (supabase && oauthData.accessToken && oauthData.refreshToken) {
          try {
            const { data } = await supabase.auth.setSession({
              access_token: oauthData.accessToken,
              refresh_token: oauthData.refreshToken,
            });
            if (data?.session) {
              persistOAuthStorage(data.session.user, data.session);
            }
          } catch (err) {
            console.warn('Supabase setSession notice:', err);
          }
        }

        if (!isMounted) return;
        if (oauthData.providerToken) {
          setGoogleProviderToken(oauthData.providerToken);
        }
        setUser(oauthUser);
        setSession(oauthSession);
        await fetchUserData(oauthUser);
        return;
      }

      // B. Restore from stored OAuth session or standard Supabase session
      let savedUser: User | null = null;
      let savedSession: Session | null = null;
      try {
        const savedUserStr = localStorage.getItem('cms_oauth_user');
        const savedSessionStr = localStorage.getItem('cms_oauth_session');
        if (savedUserStr) {
          savedUser = JSON.parse(savedUserStr) as User;
          savedSession = savedSessionStr ? (JSON.parse(savedSessionStr) as Session) : null;
        }
      } catch {
        clearOAuthStorage();
      }

      if (!supabaseConfig.isConfigured || !supabase) {
        if (savedUser) {
          setUser(savedUser);
          setSession(savedSession);
          await fetchUserData(savedUser);
        } else {
          setIsLoading(false);
        }
        return;
      }

      const {
        data: { session: existingSession },
      } = await supabase.auth.getSession();

      if (!isMounted) return;

      if (existingSession?.user) {
        persistOAuthStorage(existingSession.user, existingSession);
        setSession(existingSession);
        setUser(existingSession.user);
        if (existingSession.provider_token) {
          setGoogleProviderToken(existingSession.provider_token);
        }
        await fetchUserData(existingSession.user);
      } else if (savedUser) {
        if (savedSession?.access_token && savedSession?.refresh_token) {
          try {
            const { data } = await supabase.auth.setSession({
              access_token: savedSession.access_token,
              refresh_token: savedSession.refresh_token,
            });
            if (data?.session?.user) {
              persistOAuthStorage(data.session.user, data.session);
              if (!isMounted) return;
              setSession(data.session);
              setUser(data.session.user);
              await fetchUserData(data.session.user);
              return;
            }
          } catch (err) {
            console.warn('Stored OAuth session refresh notice:', err);
          }
        }

        if (!isMounted) return;
        setUser(savedUser);
        setSession(savedSession);
        await fetchUserData(savedUser);
      } else {
        setIsLoading(false);
      }
    };

    void syncSupabaseAndFetch();

    if (supabaseConfig.isConfigured && supabase) {
      const {
        data: { subscription },
      } = supabase.auth.onAuthStateChange((event, nextSession) => {
        if (!isMounted) return;
        if (event === 'SIGNED_OUT') {
          clearOAuthStorage();
          setGoogleProviderToken(null);
          setProfile(null);
          setIsPlatformAdmin(false);
          setChurchAccessList([]);
          setAuthorizedChurches([]);
          setActiveChurch(null);
          setUserRequests([]);
          setSession(null);
          setUser(null);
          setIsLoading(false);
          return;
        }
        if (nextSession?.user) {
          persistOAuthStorage(nextSession.user, nextSession);
          setSession(nextSession);
          setUser(nextSession.user);
          if (nextSession.provider_token) {
            setGoogleProviderToken(nextSession.provider_token);
          }
          if (event === 'SIGNED_IN') {
            void fetchUserData(nextSession.user);
          }
        }
      });
      authSubscription = subscription;
    }

    return () => {
      isMounted = false;
      authSubscription?.unsubscribe();
    };
  }, []);

  // Compute active role strictly from database assignment using role precedence
  const activeRole = useMemo<UserRole | 'none'>(() => {
    if (isPlatformAdmin) return 'platform_admin';
    if (!activeChurch) return 'none';

    const approvedRoles = churchAccessList
      .filter((a) => a.church_id === activeChurch.id && a.status === 'approved')
      .map((a) => a.role);

    return getHighestChurchRole(approvedRoles);
  }, [isPlatformAdmin, activeChurch, churchAccessList]);

  // Church switching is exclusively allowed for Platform Admins; other roles navigate via dedicated /<slug> links
  const isChurchLocked = useMemo<boolean>(() => {
    return !canSwitchActiveChurch(activeRole, isPlatformAdmin);
  }, [activeRole, isPlatformAdmin]);

  const setActiveChurchId = (churchId: string) => {
    if (!canSwitchActiveChurch(activeRole, isPlatformAdmin)) {
      return;
    }
    const target = authorizedChurches.find((c) => c.id === churchId);
    if (target) {
      setActiveChurch(target);
    }
  };

  const updateScopedChurchInState = useCallback(
    (updatedChurch: Church) => {
      setAuthorizedChurches((prev) =>
        prev.map((c) => (c.id === updatedChurch.id ? updatedChurch : c))
      );
      if (scopedChurch && scopedChurch.id === updatedChurch.id) {
        setScopedChurch(updatedChurch);
        persistScopedChurchSlug(updatedChurch.slug, false);
        if (onReplacePath && extractChurchSlugFromPath(pathname) !== null) {
          onReplacePath(`/${updatedChurch.slug}`);
        }
      }
      if (activeChurch && activeChurch.id === updatedChurch.id) {
        setActiveChurch(updatedChurch);
      }
    },
    [scopedChurch, activeChurch, onReplacePath, pathname]
  );

  const clearScopedChurch = useCallback(() => {
    persistScopedChurchSlug(null);
    setScopedChurch(null);
    if (onReplacePath && extractChurchSlugFromPath(pathname) !== null) {
      onReplacePath('/');
    }
  }, [onReplacePath, pathname]);

  const canReviewAccessApprovals = useMemo<boolean>(() => {
    if (!activeChurch || !user) return false;
    return isPlatformAdmin || activeRole === 'accountant' || activeRole === 'analytics';
  }, [activeChurch, user, isPlatformAdmin, activeRole]);

  const refreshPendingApprovals = useCallback(async () => {
    const storedPersona =
      typeof window !== 'undefined'
        ? window.sessionStorage.getItem('cms_preview_persona')
        : null;
    if (storedPersona) {
      return;
    }

    if (!supabase || !activeChurch || !canReviewAccessApprovals) {
      setChurchPendingRequests([]);
      return;
    }

    const client = supabase;
    try {
      const pendingRows = await fetchAllPages<AccessRequest>((from, to) =>
        client
          .from('access_requests')
          .select('*, church:churches(*)')
          .eq('church_id', activeChurch.id)
          .eq('status', 'pending')
          .order('requested_at', { ascending: false })
          .order('id', { ascending: true })
          .range(from, to)
      );
      setChurchPendingRequests(pendingRows);
    } catch (err) {
      console.error('Error loading church pending approval requests:', err);
    }
  }, [activeChurch, canReviewAccessApprovals]);

  useEffect(() => {
    void refreshPendingApprovals();

    const storedPersona =
      typeof window !== 'undefined'
        ? window.sessionStorage.getItem('cms_preview_persona')
        : null;
    if (storedPersona || !supabase || !activeChurch || !canReviewAccessApprovals) {
      return;
    }

    const client = supabase;
    const channel = client
      .channel(`church-pending-approvals-${activeChurch.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'access_requests',
          filter: `church_id=eq.${activeChurch.id}`,
        },
        () => {
          void refreshPendingApprovals();
        }
      )
      .subscribe();

    return () => {
      void client.removeChannel(channel);
    };
  }, [activeChurch, canReviewAccessApprovals, refreshPendingApprovals]);

  const updateLeaderboardPreferencesInState = useCallback(
    (prefs: LeaderboardPreferences) => {
      setLeaderboardPreferences(normalizeLeaderboardPreferences(prefs));
    },
    []
  );

  useEffect(() => {
    const churchId = activeChurch?.id;
    if (!churchId) {
      setLeaderboardPreferences({ ...DEFAULT_LEADERBOARD_PREFERENCES });
      return;
    }

    let cancelled = false;

    const loadPrefs = async () => {
      try {
        const prefs = await getChurchLeaderboardPreferences(churchId);
        if (!cancelled) {
          setLeaderboardPreferences(prefs);
        }
      } catch {
        if (!cancelled) {
          setLeaderboardPreferences({ ...DEFAULT_LEADERBOARD_PREFERENCES });
        }
      }
    };

    void loadPrefs();

    const handleLocalUpdate = (ev: Event) => {
      const detail = (ev as CustomEvent<{ churchId?: string; preferences?: LeaderboardPreferences }>)
        ?.detail;
      if (detail?.churchId === churchId && detail.preferences) {
        setLeaderboardPreferences(normalizeLeaderboardPreferences(detail.preferences));
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener(LEADERBOARD_PREFS_EVENT, handleLocalUpdate);
    }

    const storedPersona =
      typeof window !== 'undefined'
        ? window.sessionStorage.getItem('cms_preview_persona')
        : null;

    if (storedPersona || !supabase) {
      return () => {
        cancelled = true;
        if (typeof window !== 'undefined') {
          window.removeEventListener(LEADERBOARD_PREFS_EVENT, handleLocalUpdate);
        }
      };
    }

    const client = supabase;
    const channel = client
      .channel(`church-leaderboard-prefs-${churchId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'church_settings',
          filter: `church_id=eq.${churchId}`,
        },
        (payload) => {
          const record = (payload.new || payload.old) as
            | { setting_key?: string; setting_value?: unknown }
            | undefined;
          if (!record || record.setting_key === LEADERBOARD_SETTINGS_KEY) {
            void loadPrefs();
          }
        }
      )
      .subscribe();

    return () => {
      cancelled = true;
      if (typeof window !== 'undefined') {
        window.removeEventListener(LEADERBOARD_PREFS_EVENT, handleLocalUpdate);
      }
      void client.removeChannel(channel);
    };
  }, [activeChurch?.id]);

  const refreshUserData = async () => {
    if (user) {
      await fetchUserData(user);
      await refreshPendingApprovals();
    }
  };

  const signOut = async () => {
    window.sessionStorage.removeItem('cms_preview_persona');
    try {
      localStorage.removeItem('cms_oauth_user');
      localStorage.removeItem('cms_oauth_session');
      localStorage.removeItem('cms_oauth_scoped_church_slug');
    } catch {
      // ignore
    }
    if (supabase) {
      try {
        await supabase.auth.signOut();
      } catch (err) {
        console.warn('Signout warning:', err);
      }
    }
    setUser(null);
    setSession(null);
    setGoogleProviderToken(null);
    setProfile(null);
    setActiveChurch(null);
    setChurchAccessList([]);
    setAuthorizedChurches([]);
    setUserRequests([]);
    setChurchPendingRequests([]);

    // Keep user on /<slug> branded login page if they signed out from a church link
    if (scopedChurch && onReplacePath) {
      persistScopedChurchSlug(scopedChurch.slug, false);
      onReplacePath(`/${scopedChurch.slug}`);
    }
  };

  // Active request: prefer matching scopedChurch when entered via church-specific link
  const activeRequest = useMemo<AccessRequest | null>(() => {
    if (userRequests.length === 0) return null;
    if (scopedChurch) {
      const scopedReqs = userRequests.filter((r) => r.church_id === scopedChurch.id);
      if (scopedReqs.length === 0) return null;
      const prioritized = scopedReqs.find(
        (r) =>
          r.status === 'returned_for_correction' ||
          r.status === 'pending' ||
          r.status === 'draft'
      );
      return prioritized || scopedReqs[0];
    }
    const prioritized = userRequests.find(
      (r) =>
        r.status === 'returned_for_correction' ||
        r.status === 'pending' ||
        r.status === 'draft'
    );
    return prioritized || userRequests[0];
  }, [userRequests, scopedChurch]);

  // Backward compatibility for components consuming pendingRequests
  const pendingRequests = useMemo(() => {
    return userRequests.filter((r) => r.status === 'pending');
  }, [userRequests]);

  const loginAsPersona = (persona: string) => {
    window.sessionStorage.setItem('cms_preview_persona', persona);
    applyPersona(persona);
  };

  const authenticateWithToken = (tokenOrUrl: string): boolean => {
    const oauthData = parseTokenString(tokenOrUrl);
    if (!oauthData) return false;

    const payload = oauthData.payload;
    const oauthUser: User = {
      id: payload.sub,
      app_metadata: payload.app_metadata || { provider: 'google', providers: ['google'] },
      user_metadata: payload.user_metadata || {},
      aud: payload.aud || 'authenticated',
      confirmation_sent_at: '',
      recovery_sent_at: '',
      email_change_sent_at: '',
      new_email: '',
      invited_at: '',
      action_link: '',
      email: payload.email || '',
      phone: payload.phone || '',
      created_at: payload.iat ? new Date(payload.iat * 1000).toISOString() : new Date().toISOString(),
      confirmed_at: payload.iat ? new Date(payload.iat * 1000).toISOString() : new Date().toISOString(),
      email_confirmed_at: payload.iat ? new Date(payload.iat * 1000).toISOString() : new Date().toISOString(),
      phone_confirmed_at: '',
      last_sign_in_at: payload.iat ? new Date(payload.iat * 1000).toISOString() : new Date().toISOString(),
      role: payload.role || 'authenticated',
      updated_at: new Date().toISOString(),
      identities: [],
      factors: [],
    };

    const oauthSession: Session = {
      access_token: oauthData.accessToken,
      refresh_token: oauthData.refreshToken || '',
      expires_in: oauthData.expiresIn || 3600,
      expires_at: payload.exp || Math.floor(Date.now() / 1000) + 3600,
      token_type: 'bearer',
      user: oauthUser,
    };

    try {
      localStorage.setItem('cms_oauth_user', JSON.stringify(oauthUser));
      localStorage.setItem('cms_oauth_session', JSON.stringify(oauthSession));
    } catch {
      // ignore
    }

    if (oauthData.providerToken) {
      setGoogleProviderToken(oauthData.providerToken);
    }
    setUser(oauthUser);
    setSession(oauthSession);

    if (supabase && oauthData.accessToken && oauthData.refreshToken) {
      void supabase.auth
        .setSession({
          access_token: oauthData.accessToken,
          refresh_token: oauthData.refreshToken,
        })
        .catch((err) => {
          console.warn('Supabase setSession notice:', err);
        })
        .finally(() => {
          void fetchUserData(oauthUser);
        });
    } else {
      void fetchUserData(oauthUser);
    }
    return true;
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        profile,
        isPlatformAdmin,
        authorizedChurches,
        activeChurch,
        scopedChurch,
        isScopedChurchLoading,
        isChurchLocked,
        activeRole,
        churchAccessList,
        pendingRequests,
        churchPendingRequests,
        userRequests,
        activeRequest,
        leaderboardPreferences,
        googleProviderToken,
        isLoading,
        error,
        setActiveChurchId,
        updateScopedChurchInState,
        updateLeaderboardPreferencesInState,
        clearScopedChurch,
        refreshUserData,
        refreshPendingApprovals,
        signOut,
        loginAsPersona,
        authenticateWithToken,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

export { buildChurchPortalUrl };
