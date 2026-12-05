import React from 'react';
import {
  Church as ChurchIcon,
  ShieldCheck,
  FileText,
  Scale,
  ArrowLeft,
  Users,
  Receipt,
  BarChart3,
  Lock,
  CheckCircle2,
  Mail,
  ExternalLink,
  Wallet,
  FileSpreadsheet,
  MessageSquare,
  UserCheck,
  History,
  Trophy,
  Link2,
} from 'lucide-react';

export type PublicRoute = 'home' | 'privacy' | 'terms';

interface PublicPageProps {
  onNavigate: (path: string) => void;
  isAuthenticated?: boolean;
}

const PublicHeader: React.FC<{
  active: PublicRoute | 'auth';
  onNavigate: (path: string) => void;
  isAuthenticated?: boolean;
}> = ({ active, onNavigate, isAuthenticated }) => {
  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, path: string) => {
    e.preventDefault();
    onNavigate(path);
  };

  return (
    <header className="border-b border-slate-800/80 bg-slate-900/80 backdrop-blur sticky top-0 z-30">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-4">
        <a href="/home" onClick={(e) => handleLinkClick(e, '/home')} className="flex items-center gap-2.5 text-white font-semibold tracking-tight hover:opacity-90 transition-opacity">
          <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400"><ChurchIcon className="w-5 h-5" /></div>
          <div><span className="text-sm font-bold block leading-tight">Church Management System</span><span className="text-[10px] text-slate-400 font-normal block">Church operations, giving &amp; member care</span></div>
        </a>
        <nav className="flex items-center gap-2 sm:gap-3 text-xs">
          {([['home', '/home', 'Home'], ['privacy', '/privacy-policy', 'Privacy Policy'], ['terms', '/terms-of-service', 'Terms of Service']] as const).map(([route, path, label]) => (
            <a key={route} href={path} onClick={(e) => handleLinkClick(e, path)} className={`px-3 py-1.5 rounded-lg transition-colors ${active === route ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30 font-medium' : 'text-slate-300 hover:text-white hover:bg-slate-800'}`}>{label}</a>
          ))}
          <a href="/" onClick={(e) => handleLinkClick(e, '/')} className="px-3.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-semibold transition-colors shadow-sm">{isAuthenticated ? 'Open App' : 'Sign In'}</a>
        </nav>
      </div>
    </header>
  );
};

const PublicFooter: React.FC<{ onNavigate: (path: string) => void }> = ({ onNavigate }) => {
  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, path: string) => {
    e.preventDefault();
    onNavigate(path);
  };

  return (
    <footer className="border-t border-slate-800/80 bg-slate-950 py-8 px-4 sm:px-6 text-xs text-slate-400">
      <div className="max-w-5xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-2"><ChurchIcon className="w-4 h-4 text-sky-400" /><span>&copy; 2026 Church Management System. All rights reserved.</span></div>
        <div className="flex flex-wrap items-center gap-4">
          <a href="/home" onClick={(e) => handleLinkClick(e, '/home')} className="hover:text-white transition-colors">Application Home</a>
          <a href="/privacy-policy" onClick={(e) => handleLinkClick(e, '/privacy-policy')} className="hover:text-white transition-colors">Privacy Policy</a>
          <a href="/terms-of-service" onClick={(e) => handleLinkClick(e, '/terms-of-service')} className="hover:text-white transition-colors">Terms of Service</a>
          <a href="mailto:08bic019@gmail.com" className="hover:text-sky-300 transition-colors flex items-center gap-1"><Mail className="w-3.5 h-3.5" /><span>08bic019@gmail.com</span></a>
        </div>
      </div>
    </footer>
  );
};

const FeatureCard: React.FC<{ icon: React.ElementType; title: string; description: string; tint?: 'sky' | 'emerald' | 'amber' | 'violet' }> = ({ icon: Icon, title, description, tint = 'sky' }) => {
  const iconClasses: Record<string, string> = {
    sky: 'bg-sky-500/10 border-sky-500/20 text-sky-400',
    emerald: 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400',
    amber: 'bg-amber-500/10 border-amber-500/20 text-amber-400',
    violet: 'bg-violet-500/10 border-violet-500/20 text-violet-400',
  };
  return (
    <article className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-3">
      <div className={`w-10 h-10 rounded-xl border flex items-center justify-center ${iconClasses[tint]}`}><Icon className="w-5 h-5" /></div>
      <h2 class="text-base font-semibold text-white">{title}</h2>
      <p className="text-xs text-slate-400 leading-relaxed">{description}</p>
    </article>
  );
};

export const PublicHomePage: React.FC<PublicPageProps> = ({ onNavigate, isAuthenticated }) => {
  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, path: string) => {
    e.preventDefault();
    onNavigate(path);
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      <PublicHeader active="home" onNavigate={onNavigate} isAuthenticated={isAuthenticated} />
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-10">
        <section className="relative overflow-hidden bg-gradient-to-br from-slate-900 via-slate-900 to-sky-950/60 border border-slate-800 rounded-3xl p-6 sm:p-10 shadow-2xl space-y-6">
          <div className="absolute -right-16 -top-20 w-72 h-72 rounded-full bg-sky-500/10 blur-3xl pointer-events-none" />
          <div className="relative space-y-5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-sky-500/10 border border-sky-500/20 text-sky-300 text-xs font-medium"><ChurchIcon className="w-4 h-4 text-sky-400" /><span>A shared workspace for church administration</span></div>
            <div className="space-y-3">
              <h1 className="text-3xl sm:text-5xl font-bold text-white tracking-tight max-w-3xl">Care for your community. Keep every record in view.</h1>
              <p className="text-sm sm:text-base text-slate-300 max-w-3xl leading-relaxed">Manage church members, donation receipts, expenses, approvals and financial-year reporting in one role-based workspace. Each church has its own records, people and operating settings.</p>
            </div>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <a href="/" onClick={(e) => handleLinkClick(e, '/')} className="bg-sky-600 hover:bg-sky-500 text-white font-semibold text-xs sm:text-sm px-5 py-3 rounded-xl transition-colors shadow-lg shadow-sky-600/20">{isAuthenticated ? 'Open your dashboard' : 'Sign in with Google'}</a>
              <a href="/privacy-policy" onClick={(e) => handleLinkClick(e, '/privacy-policy')} className="bg-slate-950/70 hover:bg-slate-800 text-slate-200 font-medium text-xs sm:text-sm px-4 py-3 rounded-xl border border-slate-700 transition-colors">How data is handled</a>
            </div>
            <p className="text-[11px] text-slate-400">Signing in verifies your identity; access to church records requires the appropriate church approval and role.</p>
          </div>
        </section>

        <section className="space-y-4" aria-labelledby="features-heading">
          <div className="max-w-2xl space-y-2"><p className="text-xs uppercase tracking-[0.18em] text-sky-400 font-semibold">One workspace, connected workflows</p><h2 id="features-heading" className="text-xl sm:text-2xl font-bold text-white">Tools for the people who serve your church</h2><p className="text-sm text-slate-400">Features and access are tailored to each user's responsibilities.</p></div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <FeatureCard icon={Users} title="Member directory & onboarding" description="Collect member profiles through Google sign-in and church-specific onboarding. Authorized staff review requests, link accounts to member records and manage membership status." />
            <FeatureCard icon={Receipt} title="Donation receipts & registry" description="Record contributions by member, date, category, receiving account and payment method. Search the church registry, review receipt details and track corrections or cancellations." tint="emerald" />
            <FeatureCard icon={Wallet} title="Church expense ledger" description="Record outgoing payments with payee, bill reference, category, account and payment method. Authorized finance staff can review, correct and cancel entries with a recorded reason." tint="amber" />
            <FeatureCard icon={BarChart3} title="Dashboards & financial-year insights" description="Review collections, expenses, net balance, member totals and trends, including month-by-month and year-over-year comparisons. Financial years follow the April–March calendar." />
            <FeatureCard icon={FileSpreadsheet} title="Reports & exports" description="Prepare member statements, donation and expense registers, category summaries, account transactions, member directories and income-versus-expense reports. Export supported reports to PDF or Excel." tint="violet" />
            <FeatureCard icon={UserCheck} title="Approvals, roles & staff" description="Accountants and administrators review access requests and manage staff permissions. Member, Collector, Accountant, Analytics and Platform Admin roles have distinct access." tint="emerald" />
            <FeatureCard icon={History} title="Record history & accountability" description="Donation and expense corrections require a reason and preserve revision history. Cancelled entries remain traceable and are excluded from active totals; authorized users can review audit history." tint="amber" />
            <FeatureCard icon={MessageSquare} title="Receipt confirmations" description="Prepare SMS receipt confirmations and, when configured by a Platform Admin, send them through the church's Android SMS Gateway integration." tint="violet" />
            <FeatureCard icon={Trophy} title="Member giving & leaderboard" description="Members can view their own donation history and statements. Optional giving leaderboards support church-configured visibility and name masking." tint="sky" />
            <FeatureCard icon={Link2} title="Church and member portals" description="Churches can use a dedicated sign-in URL. Staff can create view-only, single-use member links for profiles, giving history and—when enabled—leaderboard information." tint="emerald" />
            <FeatureCard icon={ShieldCheck} title="Church-scoped access" description="Church data is scoped by role and church membership. Google authentication alone never unlocks member directories or financial records; an authorized approval is required." tint="amber" />
            <FeatureCard icon={CheckCircle2} title="Church administration" description="Configure church details, portal URLs, member and receipt number formats, expense and donation categories, receiving accounts, SMS delivery and leaderboard preferences." tint="violet" />
          </div>
        </section>

        <section class="bg-slate-900 border border-slate-800 rounded-2xl p-6 sm:p-8 space-y-5">
          <div className="flex items-center gap-2.5"><Lock className="w-5 h-5 text-sky-400" /><h2 className="text-lg font-semibold text-white">Access is designed around responsibility</h2></div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-slate-300">
            <div className="bg-slate-950 p-4 rounded-xl border border-slate-800"><strong className="text-white block mb-1">Members</strong>See their linked profile, personal giving history and statements. Some member-facing leaderboard features depend on church settings.</div>
            <div className="bg-slate-950 p-4 rounded-xl border border-slate-800"><strong className="text-white block mb-1">Collectors</strong>Record donations and access the staff tools needed for receipt issuance.</div>
            <div className="bg-slate-950 p-4 rounded-xl border border-slate-800"><strong className="text-white block mb-1">Accountants &amp; Analytics</strong>Use church financial and member tools according to their assigned permissions; Analytics access is read-only where applicable.</div>
            <div className="bg-slate-950 p-4 rounded-xl border border-slate-800"><strong className="text-white block mb-1">Platform Admins</strong>Administer churches, staff access and church-wide configuration in addition to authorized operational tools.</div>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">New applicants provide profile details for church review. Google People API fields, if requested, are read-only and used with consent to pre-fill onboarding. See the <a href="/privacy-policy" onClick={(e) => handleLinkClick(e, '/privacy-policy')} className="text-sky-400 underline">Privacy Policy</a> for details about data use.</p>
        </section>

        <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-sky-500/5 border border-sky-500/20 rounded-2xl p-5 sm:p-6">
          <div><h2 className="text-base font-semibold text-white">Ready to continue?</h2><p className="text-xs text-slate-400 mt-1">Sign in to your church workspace or return to your dashboard.</p></div>
          <a href="/" onClick={(e) => handleLinkClick(e, '/')} className="inline-flex items-center justify-center bg-sky-600 hover:bg-sky-500 text-white font-semibold text-xs px-5 py-3 rounded-xl transition-colors whitespace-nowrap">{isAuthenticated ? 'Open the application' : 'Continue with Google'}</a>
        </section>
      </main>
      <PublicFooter onNavigate={onNavigate} />
    </div>
  );
};

export const PrivacyPolicyPage: React.FC<PublicPageProps> = ({ onNavigate, isAuthenticated }) => {
  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, path: string) => { e.preventDefault(); onNavigate(path); };
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      <PublicHeader active="privacy" onNavigate={onNavigate} isAuthenticated={isAuthenticated} />
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-10 space-y-6">
        <a href="/home" onClick={(e) => handleLinkClick(e, '/home')} className="inline-flex items-center gap-1.5 text-xs text-sky-400 hover:text-sky-300 transition-colors"><ArrowLeft className="w-3.5 h-3.5" /><span>Back to Application Home</span></a>
        <article className="bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-10 shadow-2xl space-y-6 text-xs sm:text-sm text-slate-300 leading-relaxed">
          <div className="border-b border-slate-800 pb-5 space-y-2"><div className="flex items-center gap-2 text-sky-400 text-xs font-mono"><FileText className="w-4 h-4" /><span>Effective Date: November 14, 2026</span></div><h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">Privacy Policy — Church Management System</h1><p className="text-xs text-slate-400">This policy explains how information provided to the application, including information obtained through Google Sign-In and the Google People API, is used and protected.</p></div>
          <section className="space-y-2"><h2 className="text-base font-semibold text-white">1. Information We Collect</h2><p>With your consent, we use your Google account identity to authenticate you. If you request Google People API access, read-only profile fields such as name, date of birth, address, gender and phone number may be used to pre-fill your member onboarding application. We also process information you provide or edit, your selected church, and church records such as membership status, donation amounts, categories, receipt numbers and expenses.</p></section>
          <section className="space-y-2"><h2 className="text-base font-semibold text-white">2. How Information Is Used</h2><p>Information is used to sign you in, support member onboarding and church review, show approved members their own profile and giving records, and let authorized staff manage church records, receipts, expenses and reports. Google profile data is not used for advertising or generalized AI training, and is not sold.</p><div className="bg-slate-950 border border-sky-500/20 rounded-xl p-4 text-xs text-sky-100"><strong>Google API Services User Data Policy:</strong> Our use and transfer of information received from Google APIs complies with the <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer" className="text-sky-400 underline inline-flex items-center gap-0.5">Google API Services User Data Policy <ExternalLink className="w-3 h-3" /></a>, including its Limited Use requirements.</div></section>
          <section className="space-y-2"><h2 className="text-base font-semibold text-white">3. Data Security &amp; Church Isolation</h2><p>Application records are stored in Supabase PostgreSQL. Row-Level Security policies and role-based access controls are used to scope records to churches and authorized roles. Authentication by itself does not grant access to church records; an authorized church approval is required. Google OAuth provider access tokens used for the People API are held in browser memory during the active session and cleared when you sign out.</p></section>
          <section className="space-y-2"><h2 className="text-base font-semibold text-white">4. Sharing, Retention &amp; Your Choices</h2><p>Onboarding information is available to authorized administrators and accountants of the church you select. We do not sell, rent or trade personal information. Financial and receipt audit records may be retained for church accounting and legal compliance. You can review or update permitted profile details in My Profile and revoke app access through <a href="https://myaccount.google.com/permissions" target="_blank" rel="noopener noreferrer" className="text-sky-400 underline">Google Account Permissions</a>.</p><p>For privacy questions or data deletion requests, contact <a href="mailto:08bic019@gmail.com" className="text-sky-400 underline">08bic019@gmail.com</a>.</p></section>
        </article>
      </main>
      <PublicFooter onNavigate={onNavigate} />
    </div>
  );
};

export const TermsOfServicePage: React.FC<PublicPageProps> = ({ onNavigate, isAuthenticated }) => {
  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, path: string) => { e.preventDefault(); onNavigate(path); };
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      <PublicHeader active="terms" onNavigate={onNavigate} isAuthenticated={isAuthenticated} />
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-10 space-y-6">
        <a href="/home" onClick={(e) => handleLinkClick(e, '/home')} className="inline-flex items-center gap-1.5 text-xs text-sky-400 hover:text-sky-300 transition-colors"><ArrowLeft className="w-3.5 h-3.5" /><span>Back to Application Home</span></a>
        <article className="bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-10 shadow-2xl space-y-6 text-xs sm:text-sm text-slate-300 leading-relaxed">
          <div className="border-b border-slate-800 pb-5 space-y-2"><div className="flex items-center gap-2 text-sky-400 text-xs font-mono"><Scale className="w-4 h-4" /><span>Effective Date: November 14, 2026</span></div><h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">Terms of Service — Church Management System</h1><p class="text-xs text-slate-400">By accessing or using the application, you agree to these terms.</p></div>
          <section className="space-y-2"><h2 className="text-base font-semibold text-white">1. Authentication &amp; Eligibility</h2><p>Access requires signing in with a valid Google account. Authentication verifies identity only and does not automatically grant access to any church's directory, donation records or reports.</p></section>
          <section className="space-y-2"><h2 className="text-base font-semibold text-white">2. Church Approval &amp; Roles</h2><p>Applicants must provide accurate profile details for review by authorized church staff. Access is limited to approved, church-scoped roles. Members may access their linked profile and personal donation history; Collectors may record donations; Accountants and Administrators manage authorized church operations, approvals and reports. Analytics access is subject to its assigned permissions.</p></section>
          <section className="space-y-2"><h2 className="text-base font-semibold text-white">3. Accuracy &amp; Record Integrity</h2><p>Users and church staff are responsible for accurate information. Donations and expenses may be corrected or cancelled only through authorized workflows; these actions require a reason and are retained in revision or audit history. Attempts to falsify records or bypass church access controls are prohibited and may result in access revocation.</p></section>
          <section className="space-y-2"><h2 className="text-base font-semibold text-white">4. Privacy &amp; Availability</h2><p>Your use is also governed by our <a href="/privacy-policy" onClick={(e) => handleLinkClick(e, '/privacy-policy')} className="text-sky-400 underline">Privacy Policy</a>. The application is provided on an "as-is" and "as-available" basis. Uninterrupted availability is not guaranteed.</p></section>
          <section className="space-y-2"><h2 className="text-base font-semibold text-white">5. Contact</h2><p>For questions about these terms, contact <a href="mailto:08bic019@gmail.com" className="text-sky-400 underline">08bic019@gmail.com</a>.</p></section>
        </article>
      </main>
      <PublicFooter onNavigate={onNavigate} />
    </div>
  );
};
