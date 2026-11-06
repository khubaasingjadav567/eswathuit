// ==============================================================================
// eSwathu Team Management - View Router & Orchestrator
// Dispatches to the 8 dedicated team sub-views based on route segments:
//   #/team/dashboard
//   #/team/my-activities
//   #/team/all-activities
//   #/team/calendar
//   #/team/reports
//   #/team/members
//   #/team/categories
//   #/team/settings
// ==============================================================================

import { renderTeamDashboardView } from './teamDashboard.js?v=20261107a';
import { renderMyActivitiesView } from './myActivities.js?v=20261107a';
import { renderAllActivitiesView } from './allActivities.js?v=20261107a';
import { renderActivityCalendarView } from './activityCalendar.js?v=20261107a';
import { renderActivityReportsView } from './activityReports.js?v=20261107a';
import { renderTeamMembersView } from './teamMembers.js?v=20261107a';
import { renderActivityCategoriesView } from './activityCategories.js?v=20261107a';
import { renderActivitySettingsView } from './activitySettings.js?v=20261107a';
import { showToast } from '../../components/toast.js?v=20260917a';
import { getState } from '../../state.js?v=20260917a';

export async function renderTeamView(root, subView = 'dashboard', id = null) {
  const session = getState().session;
  const isAdmin = !session || session.role === 'SUPER_ADMIN';

  // Admin-only protection for configuration views
  if (['members', 'categories', 'settings'].includes(subView) && !isAdmin) {
    showToast('This section is restricted to Administrator accounts.', 'warning');
    window.location.hash = '#/team/dashboard';
    return;
  }

  switch (subView) {
    case 'dashboard':
      await renderTeamDashboardView(root);
      break;
    case 'my-activities':
      await renderMyActivitiesView(root);
      break;
    case 'all-activities':
      await renderAllActivitiesView(root);
      break;
    case 'calendar':
      await renderActivityCalendarView(root);
      break;
    case 'reports':
      await renderActivityReportsView(root);
      break;
    case 'members':
      await renderTeamMembersView(root);
      break;
    case 'categories':
      await renderActivityCategoriesView(root);
      break;
    case 'settings':
      await renderActivitySettingsView(root);
      break;
    default:
      await renderTeamDashboardView(root);
      break;
  }
}

