import { ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import { EmptyState, Spinner } from '@vizzly-testing/bear-den';
import { Route, Switch, useLocation } from 'wouter';
import BuildsView from './domains/builds/builds-view.jsx';
import SettingsView from './domains/config/settings-view.jsx';
import StatsView from './domains/reports/stats-view.jsx';
import WaitingForScreenshots from './domains/reports/waiting-for-screenshots.jsx';
import ComparisonDetailView from './domains/review/comparison-detail-view.jsx';
import ComparisonsView from './domains/review/comparisons-view.jsx';
import { useReportData } from './domains/review/review.queries.js';
import Layout from './layout/layout.jsx';
import { useSSEState } from './services/use-sse.js';

function LoadingState() {
  return (
    <div className="flex flex-col items-center justify-center py-32">
      <Spinner size="lg" className="text-[var(--accent-brand)] mb-4" />
      <p className="text-[var(--text-tertiary)] text-sm">
        Loading report data...
      </p>
    </div>
  );
}

function ErrorState({ error, onRetry }) {
  return (
    <EmptyState
      icon={ExclamationTriangleIcon}
      title="Failed to load report"
      description={
        error || 'An unexpected error occurred while loading the report data.'
      }
      action={
        <button
          type="button"
          onClick={onRetry}
          className="px-4 py-2 bg-[var(--accent-brand)] hover:bg-[var(--accent-brand-hover)] text-[var(--vz-bg)] font-medium rounded-lg transition-colors"
        >
          Try Again
        </button>
      }
    />
  );
}

export default function AppRouter() {
  const [location, setLocation] = useLocation();
  let { captureWarning } = useSSEState();

  // Settings and Builds can load independently without report-data polling/fetching
  const isManagementRoute = location === '/settings' || location === '/builds';

  const {
    data: reportData,
    isLoading,
    error,
    refetch,
  } = useReportData({
    enabled: !isManagementRoute,
    polling: !isManagementRoute,
  });

  // Check if we're on a comparison detail route (fullscreen)
  const isComparisonRoute = location.startsWith('/comparison/');

  // Determine current view based on route
  const currentView =
    location === '/stats'
      ? 'stats'
      : location === '/settings'
        ? 'settings'
        : location === '/builds'
          ? 'builds'
          : 'comparisons';

  const navigateTo = view => {
    if (view === 'stats') setLocation('/stats');
    else if (view === 'settings') setLocation('/settings');
    else if (view === 'builds') setLocation('/builds');
    else setLocation('/');
  };

  // Loading state (but not for management routes)
  if (isLoading && !reportData && !isManagementRoute) {
    return (
      <Layout
        currentView={currentView}
        onNavigate={navigateTo}
        loading={isLoading}
      >
        <LoadingState />
      </Layout>
    );
  }

  // Error state (but not for management routes)
  if (error && !reportData && !isManagementRoute) {
    return (
      <Layout
        currentView={currentView}
        onNavigate={navigateTo}
        loading={isLoading}
      >
        <ErrorState error={error.message} onRetry={refetch} />
      </Layout>
    );
  }

  let warning = captureWarning && (
    <div
      role="alert"
      className="mb-6 flex gap-3 rounded-xl border border-[var(--accent-warning)] bg-[var(--accent-warning-muted)] p-4"
    >
      <ExclamationTriangleIcon
        aria-hidden="true"
        className="h-5 w-5 shrink-0 text-[var(--accent-warning)]"
      />
      <div>
        <h2 className="font-semibold">Screenshot capture incomplete</h2>
        <p className="mt-1 whitespace-pre-line text-sm leading-relaxed">
          {captureWarning}
        </p>
      </div>
    </div>
  );

  if (
    !isManagementRoute &&
    (!reportData || (captureWarning && !reportData.comparisons?.length))
  ) {
    return (
      <Layout
        currentView={currentView}
        onNavigate={navigateTo}
        loading={isLoading}
      >
        {warning || <WaitingForScreenshots />}
      </Layout>
    );
  }

  // Fullscreen comparison view - no layout wrapper
  if (isComparisonRoute) {
    return (
      <Switch>
        <Route path="/comparison/:id">
          <ComparisonDetailView />
        </Route>
      </Switch>
    );
  }

  // Normal routes with layout
  return (
    <Layout
      currentView={currentView}
      onNavigate={navigateTo}
      loading={isLoading}
    >
      {warning}
      <Switch>
        <Route path="/stats">
          {reportData ? <StatsView /> : <WaitingForScreenshots />}
        </Route>

        <Route path="/settings">
          <SettingsView />
        </Route>

        <Route path="/builds">
          <BuildsView />
        </Route>

        {/* Comparisons list route */}
        <Route path="/">
          {reportData ? <ComparisonsView /> : <WaitingForScreenshots />}
        </Route>
      </Switch>
    </Layout>
  );
}
