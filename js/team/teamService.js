// ==============================================================================
// eSwathu Team Activity Module - Frontend API Service Layer
// Communicates with api/team/*.php endpoints with session headers and error handling.
// ==============================================================================

import { getState } from '../state.js?v=20260917a';

const API_BASE = 'api/team';

/**
 * Returns common request headers including current authenticated user identity.
 */
function getHeaders(customHeaders = {}) {
  const session = getState().session || {};
  return {
    'Content-Type': 'application/json',
    'X-User-Login': session.username || 'admin',
    'X-User-Role': session.role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'TEAM_MEMBER',
    ...customHeaders,
  };
}

/**
 * Common fetch wrapper with JSON parsing and standardized error handling.
 */
async function request(endpoint, options = {}) {
  const url = `${API_BASE}/${endpoint}`;
  const config = {
    ...options,
    headers: getHeaders(options.headers || {}),
  };

  try {
    const res = await fetch(url, config);
    const data = await res.json().catch(() => null);

    if (!res.ok || (data && data.ok === false)) {
      const msg = data?.error || `Server request failed with status ${res.status}`;
      throw new Error(msg);
    }

    if (data && data.ok === true && data.data !== undefined) {
      return data.data;
    }

    return data;
  } catch (err) {
    console.error(`[teamService] Request to ${endpoint} failed:`, err);
    throw err;
  }
}

export const TeamService = {
  // -------------------------------- Categories --------------------------------
  async getCategories(includeInactive = false) {
    const q = includeInactive ? '?all=1' : '';
    return request(`categories.php${q}`, { method: 'GET' });
  },

  async saveCategory(category) {
    return request('categories.php', {
      method: 'POST',
      body: JSON.stringify({ action: 'save_category', ...category }),
    });
  },

  async toggleCategory(id, isActive) {
    return request('categories.php', {
      method: 'POST',
      body: JSON.stringify({ action: 'toggle_status', id, is_active: isActive ? 1 : 0 }),
    });
  },

  // -------------------------------- Settings --------------------------------
  async getSettings() {
    return request('settings.php', { method: 'GET' });
  },

  async saveSettings(settingsObj) {
    return request('settings.php', {
      method: 'POST',
      body: JSON.stringify({ settings: settingsObj }),
    });
  },

  // -------------------------------- Members --------------------------------
  async getMembers(includeInactive = false) {
    const q = includeInactive ? '?all=1' : '';
    return request(`members.php${q}`, { method: 'GET' });
  },

  async saveMember(member) {
    return request('members.php', {
      method: 'POST',
      body: JSON.stringify({ action: 'save_member', ...member }),
    });
  },

  async toggleMember(id, isActive) {
    return request('members.php', {
      method: 'POST',
      body: JSON.stringify({
        action: 'toggle_status',
        id,
        is_active: isActive ? 1 : 0,
        status: isActive ? 'ACTIVE' : 'INACTIVE',
      }),
    });
  },

  // -------------------------------- Activities & Day Submissions --------------------------------
  async getDayActivities(date, memberId = null) {
    let q = `?date=${encodeURIComponent(date)}`;
    if (memberId) q += `&member_id=${encodeURIComponent(memberId)}`;
    return request(`activities.php${q}`, { method: 'GET' });
  },

  async saveActivity(activity) {
    return request('activities.php', {
      method: 'POST',
      body: JSON.stringify({ action: 'save_activity', ...activity }),
    });
  },

  async deleteActivity(id) {
    return request('activities.php', {
      method: 'POST',
      body: JSON.stringify({ action: 'delete_activity', id }),
    });
  },

  async submitDay(date, memberId = null) {
    return request('activities.php', {
      method: 'POST',
      body: JSON.stringify({ action: 'submit_day', activity_date: date, member_id: memberId }),
    });
  },

  async reopenDay(date, memberId = null) {
    return request('activities.php', {
      method: 'POST',
      body: JSON.stringify({ action: 'reopen_day', activity_date: date, member_id: memberId }),
    });
  },

  async reviewSubmission(submissionId, reviewAction, remarks = '') {
    return request('activities.php', {
      method: 'POST',
      body: JSON.stringify({
        action: 'review_submission',
        submission_id: submissionId,
        review_action: reviewAction, // 'APPROVED', 'REJECTED', 'RETURNED'
        remarks,
      }),
    });
  },

  async getFilteredActivities(params = {}) {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== null && v !== undefined && v !== '') query.append(k, v);
    });
    return request(`activities.php?${query.toString()}`, { method: 'GET' });
  },

  // -------------------------------- Dashboard --------------------------------
  async getDashboardMetrics(params = {}) {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== null && v !== undefined && v !== '') query.append(k, v);
    });
    return request(`dashboard.php?${query.toString()}`, { method: 'GET' });
  },

  // -------------------------------- Calendar --------------------------------
  async getCalendar(month, memberId = null) {
    let q = `?month=${encodeURIComponent(month)}`;
    if (memberId) q += `&member_id=${encodeURIComponent(memberId)}`;
    return request(`calendar.php${q}`, { method: 'GET' });
  },

  // -------------------------------- Calendar Events & Reminders --------------------------------
  async getCalendarEvents(params = {}) {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== null && v !== undefined && v !== '') query.append(k, v);
    });
    return request(`calendar_events.php?${query.toString()}`, { method: 'GET' });
  },

  async saveCalendarEvent(event) {
    return request('calendar_events.php', {
      method: 'POST',
      body: JSON.stringify({ action: 'save_event', ...event }),
    });
  },

  async deleteCalendarEvent(id) {
    return request('calendar_events.php', {
      method: 'POST',
      body: JSON.stringify({ action: 'delete_event', id }),
    });
  },

  async toggleEventComplete(id) {
    return request('calendar_events.php', {
      method: 'POST',
      body: JSON.stringify({ action: 'toggle_complete', id }),
    });
  },

  async convertEventToActivity(id) {
    return request('calendar_events.php', {
      method: 'POST',
      body: JSON.stringify({ action: 'convert_to_activity', id }),
    });
  },

  // -------------------------------- Reports --------------------------------
  async getReportData(reportType, params = {}) {
    const query = new URLSearchParams({ report_type: reportType });
    Object.entries(params).forEach(([k, v]) => {
      if (v !== null && v !== undefined && v !== '') query.append(k, v);
    });
    return request(`reports.php?${query.toString()}`, { method: 'GET' });
  },
};

