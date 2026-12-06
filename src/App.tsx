import React, { useState, useEffect, useCallback } from 'react';
import { supabaseConfig, hasOAuthCallback } from './lib/supabase';
import { extractChurchSubdomainFromHost, canAccessPersonalDonationView } from './lib/domain-logic';
import { getConfiguredRootDomain } from './lib/church-slug';
import { AuthProvider, useAuth } from './context/AuthContext';
import { SetupRequiredScreen } from './components/common/SetupRequiredScreen';
import { Navbar } from './components/common/Navbar';
import { Sidebar, ScreenId } from './components/common/Sidebar';
import { AuthScreen } from './components/screens/AuthScreen';
import { CompleteProfileScreen } from './components/screens/CompleteProfileScreen';
import { ApprovalStatusScreen } from './components/screens/ApprovalStatusScreen';
import { DashboardScreen } from './components/screens/DashboardScreen';
import { MyDonationsScreen } from './components/screens/MyDonationsScreen';
import { RecordDonationScreen } from './components/screens/RecordDonationScreen';
import { DonationsScreen } from './components/screens/DonationsScreen';
import { ExpensesScreen } from './components/screens/ExpensesScreen';
import { MembersScreen } from './components/screens/MembersScreen';
import { AccessApprovalsScreen } from './components/screens/AccessApprovalsScreen';
import { CategoriesScreen } from './components/screens/CategoriesScreen';
import { ReportsScreen } from './components/screens/ReportsScreen';
import { LeaderboardScreen } from './components/screens/LeaderboardScreen';
import { AuditHistoryScreen } from './components/screens/AuditHistoryScreen';
import { NotificationStatusScreen } from './components/screens/NotificationStatusScreen';
import { ChurchManagementScreen } from './components/screens/ChurchManagementScreen';
import { StaffManagementScreen } from './components/screens/StaffManagementScreen';
import { MyProfileScreen } from './components/screens/MyProfileScreen';
import { SettingsScreen } from './components/screens/SettingsScreen';
import { MemberPortalScreen } from './components/screens/MemberPortalScreen';
import {
  PublicHomePage,
  PrivacyPolicyPage,
  TermsOfServicePage,
  PublicRoute,
} from './components/screens/PublicPages';
import { Eye } from 'lucide-react';

function resolvePublicRoute(pathname: string): PublicRoute | null {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/home') return 'home';
  if (clean === '/privacy-policy' || clean === '/privacy') return 'privacy';
  if (clean === '/terms-of-service' || clean === '/terms') return 'terms';
  return null;
}

function isMemberPortalRoute(pathname: string): boolean {
  const clean = pathname.replace(/\/+$/, '') || '/';
  return clean === '/member-portal';
}

const MainAppContent: React.FC<{
  previewMode?: boolean;
  onExitPreview?: () => void;
  publicRoute: PublicRoute | null;
  onNavigatePath: (path: string) => void;
}> = ({ previewMode = false, onExitPreview, publicRoute, onNavigatePath }) => {
  const {
    user,
    isLoading,
    isScopedChurchLoading,
    authorizedChurches,
    scopedChurch,
    activeRequest,
    isPlatformAdmin,
    activeRole,
  } = useAuth();
  const [currentScreen, setCurrentScreen] = useState<ScreenId>('dashboard');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isEditingProfile, setIsEditingProfile] = useState(false);

  const canAccessAccountantView =
    isPlatformAdmin || activeRole === 'accountant' || activeRole === 'analytics';

  const canAccessStaffScreens =
    canAccessAccountantView || activeRole === 'collector';

  const canRecordDonation =
    isPlatformAdmin || activeRole === 'accountant' || activeRole === 'collector';

  const canAccessMyDonations = canAccessPersonalDonationView(activeRole);

  const canViewLeaderboard = canAccessStaffScreens;

  const canAccessChurchSettings = isPlatformAdmin;

  useEffect(() => {
    if (!canAccessMyDonations && currentScreen === 'my_donations') {
      setCurrentScreen('dashboard');
    }
  }, [canAccessMyDonations, currentScreen]);

  useEffect(() => {
    if (!canViewLeaderboard && currentScreen === 'leaderboard') {
      setCurrentScreen('dashboard');
    }
  }, [canViewLeaderboard, currentScreen]);

  useEffect(() => {
    if (!canRecordDonation && currentScreen === 'record_donation') {
      setCurrentScreen('dashboard');
    }
  }, [canRecordDonation, currentScreen]);

  useEffect(() => {
    if (
      !canAccessAccountantView &&
      (currentScreen === 'expenses' ||
        currentScreen === 'approvals' ||
        currentScreen === 'categories' ||
        currentScreen === 'audit' ||
        currentScreen === 'staff')
    ) {
      setCurrentScreen('dashboard');
    }
  }, [canAccessAccountantView, currentScreen]);

  useEffect(() => {
    if (
      !canAccessStaffScreens &&
      (currentScreen === 'donations' ||
        currentScreen === 'members' ||
        currentScreen === 'notifications')
    ) {
      setCurrentScreen('dashboard');
    }
  }, [canAccessStaffScreens, currentScreen]);

  useEffect(() => {
    if (!canAccessChurchSettings && (currentScreen === 'settings' || currentScreen === 'churches')) {
      setCurrentScreen('dashboard');
    }
  }, [canAccessChurchSettings, currentScreen]);

  if (publicRoute && !hasOAuthCallback()) {
    if (publicRoute === 'home') {
      return <PublicHomePage onNavigate={onNavigatePath} isAuthenticated={Boolean(user)} />;
    }
    if (publicRoute === 'privacy') {
      return <PrivacyPolicyPage onNavigate={onNavigatePath} isAuthenticated={Boolean(user)} />;
    }
    return <TermsOfServicePage onNavigate={onNavigatePath} isAuthenticated={Boolean(user)} />;
  }

  if (isScopedChurchLoading || (isLoading && !previewMode)) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center text-slate-400 text-xs font-mono">
        Loading church portal...
      </div>
    );
  }

  // Not logged in -> Show Google Sign-in Auth Screen (branded if scopedChurch is present)
  if (!user && !previewMode) {
    return <AuthScreen onNavigate={onNavigatePath} />;
  }

  // Check if user lacks approved access to the target church (or has 0 authorized churches)
  const hasScopedAccess =
    !scopedChurch ||
    isPlatformAdmin ||
    authorizedChurches.some((c) => c.id === scopedChurch.id);

  if (!previewMode && !isPlatformAdmin && (authorizedChurches.length === 0 || !hasScopedAccess)) {
    const matchingRequest =
      activeRequest && (!scopedChurch || activeRequest.church_id === scopedChurch.id)
        ? activeRequest
        : null;

    // 1. If user clicked "Edit & Resubmit Profile", or has no request for target church, or has an incomplete draft:
    if (isEditingProfile || !matchingRequest || matchingRequest.status === 'draft') {
      return (
        <CompleteProfileScreen
          existingRequest={matchingRequest}
          onSubmitted={() => setIsEditingProfile(false)}
        />
      );
    }

    // 2. If user's request is pending, returned_for_correction, or rejected:
    return <ApprovalStatusScreen onEditProfile={() => setIsEditingProfile(true)} />;
  }

  const renderScreen = () => {
    switch (currentScreen) {
      case 'dashboard':
        return <DashboardScreen onNavigate={setCurrentScreen} />;
      case 'my_donations':
        return <MyDonationsScreen />;
      case 'record_donation':
        return <RecordDonationScreen />;
      case 'donations':
        return <DonationsScreen />;
      case 'expenses':
        return <ExpensesScreen onNavigate={setCurrentScreen} />;
      case 'members':
        return <MembersScreen />;
      case 'approvals':
        return <AccessApprovalsScreen />;
      case 'categories':
        return <CategoriesScreen />;
      case 'reports':
        return <ReportsScreen />;
      case 'leaderboard':
        return <LeaderboardScreen />;
      case 'audit':
        return <AuditHistoryScreen />;
      case 'notifications':
        return <NotificationStatusScreen />;
      case 'churches':
        return <ChurchManagementScreen />;
      case 'staff':
        return <StaffManagementScreen />;
      case 'profile':
        return <MyProfileScreen />;
      case 'settings':
        return <SettingsScreen />;
      default:
        return <DashboardScreen onNavigate={setCurrentScreen} />;
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans">
      {previewMode && (
        <div className="bg-amber-500/20 border-b border-amber-500/30 px-4 py-2 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Eye className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              <strong>UI Design Architecture Preview:</strong> Showing component layouts &amp; forms.
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11px] text-slate-300 font-medium">Jump to Screen:</span>
            <select
              value={currentScreen}
              onChange={(e) => setCurrentScreen(e.target.value as ScreenId)}
              className="bg-slate-900 border border-slate-700 text-amber-200 rounded-lg px-2.5 py-1 text-xs focus:outline-none focus:border-amber-400"
            >
              <option value="dashboard">Dashboard</option>
              {canAccessMyDonations && <option value="my_donations">My Donations (Member View)</option>}
              {canRecordDonation && <option value="record_donation">Record Donation</option>}
              {canAccessStaffScreens && <option value="donations">Donation Registry</option>}
              {canAccessAccountantView && <option value="expenses">Church Expenses</option>}
              {canAccessStaffScreens && <option value="members">Member Directory</option>}
              {canAccessAccountantView && (
                <option value="approvals">Access Approvals (Side-by-Side)</option>
              )}
              {canAccessAccountantView && (
                <option value="categories">Categories &amp; Accounts</option>
              )}
              <option value="reports">Financial Reports</option>
              {canViewLeaderboard && <option value="leaderboard">Leaderboard</option>}
              {canAccessStaffScreens && <option value="notifications">SMS Confirmations</option>}
              {canAccessAccountantView && <option value="audit">Audit History</option>}
              {isPlatformAdmin && <option value="churches">Churches</option>}
              {canAccessAccountantView && <option value="staff">Staff Management</option>}
              <option value="profile">My Profile</option>
              {canAccessChurchSettings && <option value="settings">Settings</option>}
            </select>

            {onExitPreview && (
              <button
                onClick={onExitPreview}
                className="text-xs bg-slate-900 hover:bg-slate-800 text-white font-medium px-3 py-1 rounded-lg border border-slate-700 transition-colors cursor-pointer"
              >
                Exit to Setup Screen
              </button>
            )}
          </div>
        </div>
      )}

      <Navbar
        isMobileMenuOpen={isMobileMenuOpen}
        onMobileMenuToggle={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
        onNavigateToProfile={() => setCurrentScreen('profile')}
      />

      <div className="flex flex-1 overflow-hidden">
        <Sidebar
          currentScreen={currentScreen}
          onSelectScreen={setCurrentScreen}
          isMobileOpen={isMobileMenuOpen}
          onCloseMobile={() => setIsMobileMenuOpen(false)}
        />

        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
          <div className="max-w-6xl mx-auto">{renderScreen()}</div>
        </main>
      </div>
    </div>
  );
};

export default function App() {
  const [isPreviewActive, setIsPreviewActive] = useState(false);
  const [enteredAuthFromRoute, setEnteredAuthFromRoute] = useState(false);
  const [pathname, setPathname] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );

  useEffect(() => {
    const handlePopState = () => {
      setPathname(window.location.pathname);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigateTo = useCallback((path: string) => {
    if (typeof window !== 'undefined') {
      if (window.location.pathname !== path) {
        window.history.pushState({}, '', path);
      }
      setPathname(path);
      window.scrollTo(0, 0);
    }
  }, []);

  const replacePath = useCallback((path: string) => {
    if (typeof window !== 'undefined') {
      if (window.location.pathname !== path) {
        window.history.replaceState({}, '', path);
      }
      setPathname(path);
    }
  }, []);

  const publicRoute = resolvePublicRoute(pathname);

  // Unauthenticated single-use Member Portal link route (bypasses auth & setup gates)
  if (isMemberPortalRoute(pathname) && !hasOAuthCallback()) {
    return (
      <MemberPortalScreen
        onNavigatePath={(path) => {
          setEnteredAuthFromRoute(true);
          navigateTo(path);
        }}
      />
    );
  }

  // Always allow public Home, Privacy Policy, and Terms of Service routes without login or DB setup
  if (publicRoute && !hasOAuthCallback()) {
    if (!supabaseConfig.isConfigured && !isPreviewActive) {
      if (publicRoute === 'home') {
        return <PublicHomePage onNavigate={navigateTo} isAuthenticated={false} />;
      }
      if (publicRoute === 'privacy') {
        return <PrivacyPolicyPage onNavigate={navigateTo} isAuthenticated={false} />;
      }
      return <TermsOfServicePage onNavigate={navigateTo} isAuthenticated={false} />;
    }
  }

  // If the user arrived with an OAuth callback fragment (#access_token=), an active OAuth user,
  // or directly opened a church-specific subdomain URL, allow AuthProvider to mount so branded sign-in
  // and onboarding render seamlessly.
  const hasOAuthActivity =
    hasOAuthCallback() ||
    (typeof window !== 'undefined' &&
      Boolean(localStorage.getItem('cms_oauth_user') || sessionStorage.getItem('cms_preview_persona')));

  const hasExplicitSubdomainRoute = Boolean(
    typeof window !== 'undefined' &&
      extractChurchSubdomainFromHost(window.location.href, getConfiguredRootDomain())
  );

  // If Supabase credentials are not set, show the SetupRequiredScreen by default on root domain
  if (
    !supabaseConfig.isConfigured &&
    !isPreviewActive &&
    !hasOAuthActivity &&
    !hasExplicitSubdomainRoute &&
    !enteredAuthFromRoute
  ) {
    return (
      <div className="relative">
        <SetupRequiredScreen />
        <div className="fixed bottom-4 right-4 z-50">
          <button
            onClick={() => setIsPreviewActive(true)}
            className="bg-sky-600 hover:bg-sky-500 text-white font-semibold text-xs px-4 py-2.5 rounded-xl shadow-2xl flex items-center gap-2 transition-all cursor-pointer border border-sky-400/30"
          >
            <Eye className="w-4 h-4" />
            <span>Inspect UI Architecture Preview</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <AuthProvider pathname={pathname} onReplacePath={replacePath}>
      <MainAppContent
        previewMode={isPreviewActive}
        onExitPreview={() => setIsPreviewActive(false)}
        publicRoute={publicRoute}
        onNavigatePath={navigateTo}
      />
    </AuthProvider>
  );
}
