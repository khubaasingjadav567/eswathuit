// ==============================================================================
// eSwathu Team Management - Activity Calendar & Event Scheduling Workbench
// Spec Section 10: Dual retrospective and prospective calendar hub:
//   - Monthly grid of historical logged activities, hours, and submission statuses
//   - Schedule upcoming events, meetings, GP trainings, field visits, deadlines
//   - Configurable automated reminder options (15m, 30m, 1h, 1d, 2d before)
//   - One-click conversion of completed events into daily activity logs
//   - Upcoming agenda cards and active reminders alert strip
// ==============================================================================

import { TeamService } from '../../team/teamService.js?v=20261107a';
import { showToast } from '../../components/toast.js?v=20260917a';
import { getState } from '../../state.js?v=20260917a';

const EVENT_TYPE_CONFIG = {
  MEETING: { label: 'Meeting / Sync', color: '#2563eb', icon: 'bi-camera-video' },
  TRAINING: { label: 'User Training', color: '#059669', icon: 'bi-mortarboard-fill' },
  FIELD_VISIT: { label: 'Field Visit', color: '#d97706', icon: 'bi-geo-alt-fill' },
  DEADLINE: { label: 'Report Deadline', color: '#dc2626', icon: 'bi-alarm-fill' },
  RELEASE: { label: 'Release / Deploy', color: '#7c3aed', icon: 'bi-rocket-takeoff-fill' },
  REVIEW: { label: 'Review & Audit', color: '#0284c7', icon: 'bi-clipboard-check-fill' },
  OTHER: { label: 'Other', color: '#64748b', icon: 'bi-calendar-event' },
};

const REMINDER_LABELS = {
  AT_TIME: 'At event time',
  '15_MIN': '15 minutes before',
  '30_MIN': '30 minutes before',
  '1_HOUR': '1 hour before',
  '1_DAY': '1 day before',
  '2_DAYS': '2 days before',
};

function cleanupBackdrops() {
  document.querySelectorAll('.modal-backdrop').forEach((el) => el.remove());
  document.body.classList.remove('modal-open');
  document.body.style.removeProperty('overflow');
  document.body.style.removeProperty('padding-right');
}

export async function renderActivityCalendarView(root) {
  const state = getState();
  const session = state.session || {};
  const isAdminOrLeader = !session || ['SUPER_ADMIN', 'ADMIN', 'TEAM_LEADER'].includes(session.role);

  let currentYear = new Date().getFullYear();
  let currentMonth = new Date().getMonth() + 1; // 1-12
  let currentCalendarData = null;
  let membersList = [];
  let categoriesList = [];
  let selectedEvent = null;

  root.innerHTML = `
    <div class="team-container">
      <!-- Header Row -->
      <div class="team-header-row">
        <div>
          <h1>Activity Calendar & Scheduled Events</h1>
          <p>Monthly overview of daily task logging, team submissions, scheduled meetings, field visits & automated reminders.</p>
        </div>
        <div class="team-actions">
          <button class="btn-team-primary" id="btn-open-schedule-modal" type="button">
            <i class="bi bi-calendar-plus-fill"></i> Schedule Event / Reminder
          </button>
          <div class="btn-group">
            <button class="btn btn-outline-secondary" id="cal-prev-btn" type="button"><i class="bi bi-chevron-left"></i> Prev</button>
            <button class="btn btn-outline-primary" id="cal-today-btn" type="button">Current Month</button>
            <button class="btn btn-outline-secondary" id="cal-next-btn" type="button">Next <i class="bi bi-chevron-right"></i></button>
          </div>
        </div>
      </div>

      <!-- Filter Controls Strip -->
      <div class="team-card" style="margin-bottom:16px;">
        <div class="team-card-body" style="padding:12px 20px; display:flex; gap:16px; align-items:center; flex-wrap:wrap; justify-content:space-between;">
          <div style="display:flex; gap:12px; align-items:center; flex-wrap:wrap;">
            <div style="display:flex; align-items:center; gap:8px;">
              <label class="small text-muted fw-bold">View:</label>
              <select id="cal-view-filter" class="form-select form-select-sm" style="min-width:180px;">
                <option value="ALL">All (Activities & Events)</option>
                <option value="EVENTS">Scheduled Events Only</option>
                <option value="ACTIVITIES">Logged Activities Only</option>
                <option value="REMINDERS">Active Reminders Only</option>
              </select>
            </div>
            ${isAdminOrLeader ? `
              <div style="display:flex; align-items:center; gap:8px;">
                <label class="small text-muted fw-bold">Member:</label>
                <select id="cal-member-filter" class="form-select form-select-sm" style="min-width:190px;">
                  <option value="">All Team Members</option>
                </select>
              </div>
            ` : ''}
          </div>
          <div style="display:flex; gap:12px; font-size:12px; align-items:center; flex-wrap:wrap;">
            <span style="display:inline-flex; align-items:center; gap:4px;"><span style="width:10px; height:10px; background:#dcfce7; border:1px solid #86efac; border-radius:2px; display:inline-block;"></span> Approved</span>
            <span style="display:inline-flex; align-items:center; gap:4px;"><span style="width:10px; height:10px; background:#e0f2fe; border:1px solid #7dd3fc; border-radius:2px; display:inline-block;"></span> Submitted</span>
            <span style="display:inline-flex; align-items:center; gap:4px;"><span style="width:10px; height:10px; background:#fee2e2; border:1px solid #fca5a5; border-radius:2px; display:inline-block;"></span> Missing</span>
            <span style="display:inline-flex; align-items:center; gap:4px;"><span style="width:10px; height:10px; background:#2563eb; border-radius:2px; display:inline-block;"></span> Event</span>
            <span style="display:inline-flex; align-items:center; gap:4px;">🔔 Reminder</span>
          </div>
        </div>
      </div>

      <!-- Active Reminders Alert Strip (Shown dynamically when active reminders exist) -->
      <div id="active-reminders-banner" style="display:none; margin-bottom:16px;"></div>

      <!-- Month Calendar Grid Card -->
      <div class="team-card" style="margin-bottom:24px;">
        <div class="team-card-header">
          <div class="team-card-title">
            <i class="bi bi-calendar3 text-primary"></i>
            <span id="cal-month-title">Loading...</span>
          </div>
          <div class="small text-muted" id="cal-month-stats"></div>
        </div>
        <div class="team-card-body" style="padding:16px;">
          <div class="calendar-grid" id="calendar-unified-grid">
            <div style="grid-column: 1 / -1; text-align:center; padding:50px; color:#64748b;">
              <i class="bi bi-hourglass-split"></i> Loading calendar grid...
            </div>
          </div>
        </div>
      </div>

      <!-- Upcoming Agenda & Scheduled Reminders Panel -->
      <div class="team-card" id="upcoming-agenda-card">
        <div class="team-card-header">
          <div class="team-card-title">
            <i class="bi bi-clock-history text-primary"></i>
            <span>Upcoming Agenda & Scheduled Reminders</span>
          </div>
          <span class="badge bg-light text-dark border" id="agenda-count-badge">0 upcoming</span>
        </div>
        <div class="team-card-body" id="upcoming-agenda-body">
          <div style="text-align:center; padding:30px; color:#64748b;">
            <i class="bi bi-calendar2-check"></i> No upcoming events scheduled for this month.
          </div>
        </div>
      </div>
    </div>

    <!-- 1. Schedule Event / Reminder Modal -->
    <div class="modal fade" id="scheduleEventModal" tabindex="-1" aria-hidden="true">
      <div class="modal-dialog modal-lg modal-dialog-centered">
        <div class="modal-content">
          <div class="modal-header">
            <h5 class="modal-title" id="scheduleModalTitle"><i class="bi bi-calendar-plus text-primary"></i> Schedule Event & Reminder</h5>
            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
          </div>
          <div class="modal-body">
            <form id="schedule-event-form">
              <input type="hidden" id="evt-id">

              <div class="mb-3">
                <label class="form-label">Event Title *</label>
                <input type="text" class="form-control" id="evt-title" required placeholder="e.g. eSwathu GP User Refresher Training (Hassan)">
              </div>

              <div class="row">
                <div class="col-md-6 mb-3">
                  <label class="form-label">Event Type *</label>
                  <select class="form-select" id="evt-type" required>
                    <option value="MEETING">Meeting / Sync</option>
                    <option value="TRAINING">User Training</option>
                    <option value="FIELD_VISIT">Field Visit</option>
                    <option value="DEADLINE">Report Deadline</option>
                    <option value="RELEASE">Release / Deploy</option>
                    <option value="REVIEW">Review & Audit</option>
                    <option value="OTHER">Other Operational Event</option>
                  </select>
                </div>
                <div class="col-md-6 mb-3">
                  <label class="form-label">Work Category (for Activity Log)</label>
                  <select class="form-select" id="evt-category">
                    <option value="">-- Optional Category Mapping --</option>
                  </select>
                </div>
              </div>

              <div class="row">
                <div class="col-md-6 mb-3">
                  <label class="form-label">Start Date *</label>
                  <input type="date" class="form-control" id="evt-start-date" required>
                </div>
                <div class="col-md-6 mb-3">
                  <label class="form-label">End Date (Optional for multi-day)</label>
                  <input type="date" class="form-control" id="evt-end-date">
                </div>
              </div>

              <div class="row align-items-center mb-3">
                <div class="col-md-4">
                  <div class="form-check form-switch mt-2">
                    <input class="form-check-input" type="checkbox" id="evt-all-day">
                    <label class="form-check-label" for="evt-all-day">All-Day Event</label>
                  </div>
                </div>
                <div class="col-md-4" id="box-start-time">
                  <label class="form-label small">Start Time</label>
                  <input type="time" class="form-control" id="evt-start-time" value="10:00">
                </div>
                <div class="col-md-4" id="box-end-time">
                  <label class="form-label small">End Time</label>
                  <input type="time" class="form-control" id="evt-end-time" value="11:30">
                </div>
              </div>

              <div class="row">
                <div class="col-md-6 mb-3">
                  <label class="form-label">Location / Venue</label>
                  <div class="input-group">
                    <span class="input-group-text"><i class="bi bi-geo-alt"></i></span>
                    <input type="text" class="form-control" id="evt-location" placeholder="e.g. Zilla Panchayat Conference Hall">
                  </div>
                </div>
                <div class="col-md-6 mb-3">
                  <label class="form-label">Meeting / Video Link</label>
                  <div class="input-group">
                    <span class="input-group-text"><i class="bi bi-link-45deg"></i></span>
                    <input type="url" class="form-control" id="evt-link" placeholder="e.g. https://meet.google.com/xyz-abc">
                  </div>
                </div>
              </div>

              <div class="row">
                <div class="col-md-4 mb-3">
                  <label class="form-label">Target Audience / Scope *</label>
                  <select class="form-select" id="evt-scope">
                    <option value="ALL_TEAM">All Team Members</option>
                    <option value="DIVISION">Specific Division</option>
                    <option value="INDIVIDUAL">Specific Member</option>
                  </select>
                </div>
                <div class="col-md-4 mb-3" id="box-evt-division" style="display:none;">
                  <label class="form-label">Division</label>
                  <select class="form-select" id="evt-division">
                    <option value="Kalaburagi">Kalaburagi</option>
                    <option value="Belagavi">Belagavi</option>
                    <option value="Bengaluru">Bengaluru</option>
                    <option value="Mysuru">Mysuru</option>
                  </select>
                </div>
                <div class="col-md-4 mb-3" id="box-evt-assignee" style="display:none;">
                  <label class="form-label">Assignee</label>
                  <select class="form-select" id="evt-assignee">
                    <option value="">-- Select Member --</option>
                  </select>
                </div>
                <div class="col-md-4 mb-3">
                  <label class="form-label">Priority</label>
                  <select class="form-select" id="evt-priority">
                    <option value="NORMAL">Normal</option>
                    <option value="HIGH">High Priority</option>
                    <option value="URGENT">Urgent / Critical</option>
                  </select>
                </div>
              </div>

              <!-- Reminder Config Box -->
              <div class="p-3 mb-3" style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:6px;">
                <div class="row align-items-center">
                  <div class="col-md-6">
                    <div class="form-check form-switch">
                      <input class="form-check-input" type="checkbox" id="evt-has-reminder" checked>
                      <label class="form-check-label fw-bold" for="evt-has-reminder">
                        <i class="bi bi-bell-fill text-warning"></i> Enable Automated Reminder
                      </label>
                    </div>
                  </div>
                  <div class="col-md-6" id="box-reminder-timing">
                    <label class="form-label small text-muted">Notify Me / Team:</label>
                    <select class="form-select form-select-sm" id="evt-reminder-timing">
                      <option value="AT_TIME">At event time</option>
                      <option value="15_MIN">15 minutes before</option>
                      <option value="30_MIN">30 minutes before</option>
                      <option value="1_HOUR" selected>1 hour before (Default)</option>
                      <option value="1_DAY">1 day before</option>
                      <option value="2_DAYS">2 days before</option>
                    </select>
                  </div>
                </div>
              </div>

              <div class="mb-3">
                <label class="form-label">Description & Agenda Notes</label>
                <textarea class="form-control" id="evt-desc" rows="3" placeholder="Key objectives, agenda items, participant instructions, or expected outcomes..."></textarea>
              </div>

              <div class="mb-3">
                <label class="form-label">Color Accent</label>
                <div style="display:flex; gap:10px; align-items:center;">
                  <input type="color" class="form-control form-control-color" id="evt-color" value="#2563eb" title="Choose color">
                  <button type="button" class="btn btn-sm btn-outline-secondary" onclick="document.getElementById('evt-color').value='#2563eb'">Blue</button>
                  <button type="button" class="btn btn-sm btn-outline-secondary" onclick="document.getElementById('evt-color').value='#059669'">Emerald</button>
                  <button type="button" class="btn btn-sm btn-outline-secondary" onclick="document.getElementById('evt-color').value='#d97706'">Amber</button>
                  <button type="button" class="btn btn-sm btn-outline-secondary" onclick="document.getElementById('evt-color').value='#dc2626'">Red</button>
                  <button type="button" class="btn btn-sm btn-outline-secondary" onclick="document.getElementById('evt-color').value='#7c3aed'">Purple</button>
                </div>
              </div>
            </form>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Cancel</button>
            <button type="button" class="btn-team-primary" id="btn-save-event">
              <i class="bi bi-check-circle-fill"></i> Save Event & Reminder
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- 2. Event Detail & Quick Action Modal -->
    <div class="modal fade" id="eventDetailModal" tabindex="-1" aria-hidden="true">
      <div class="modal-dialog modal-dialog-centered">
        <div class="modal-content">
          <div class="modal-header" id="detail-modal-header" style="border-bottom: 2px solid #2563eb;">
            <div style="display:flex; align-items:center; gap:8px;">
              <span id="detail-event-icon" style="font-size:20px;"></span>
              <h5 class="modal-title" id="detail-event-title" style="margin:0;">Event Details</h5>
            </div>
            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
          </div>
          <div class="modal-body" id="detail-modal-body" style="padding:20px;">
            <!-- Dynamically populated -->
          </div>
          <div class="modal-footer" style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:8px;">
            <div style="display:flex; gap:8px;">
              <button type="button" class="btn btn-outline-danger btn-sm" id="btn-delete-event">
                <i class="bi bi-trash"></i> Delete
              </button>
              <button type="button" class="btn btn-outline-secondary btn-sm" id="btn-edit-event">
                <i class="bi bi-pencil"></i> Edit
              </button>
            </div>
            <div style="display:flex; gap:8px;">
              <button type="button" class="btn btn-outline-primary btn-sm" id="btn-toggle-complete-event">
                <i class="bi bi-check2"></i> Toggle Status
              </button>
              <button type="button" class="btn-team-success btn-sm" id="btn-convert-event">
                <i class="bi bi-journal-plus"></i> Log as Daily Activity
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  // ----------------------------------------------------------------------------
  // Helper: Open / Close Bootstrap Modals safely
  // ----------------------------------------------------------------------------
  function showModalById(id) {
    cleanupBackdrops();
    const el = document.getElementById(id);
    if (!el) return;
    if (typeof window.bootstrap !== 'undefined' && window.bootstrap.Modal) {
      try {
        const m = window.bootstrap.Modal.getOrCreateInstance(el);
        m.show();
        return;
      } catch (err) {
        console.warn('Bootstrap modal show failed, fallback to CSS:', err);
      }
    }
    el.style.display = 'block';
    el.classList.add('show');
    document.body.classList.add('modal-open');
  }

  function hideModalById(id) {
    const el = document.getElementById(id);
    if (el) {
      if (typeof window.bootstrap !== 'undefined' && window.bootstrap.Modal) {
        try {
          const m = window.bootstrap.Modal.getInstance(el);
          if (m) m.hide();
        } catch (_) {}
      }
      el.style.display = 'none';
      el.classList.remove('show');
    }
    cleanupBackdrops();
  }

  // ----------------------------------------------------------------------------
  // Data Loading: Members & Work Categories
  // ----------------------------------------------------------------------------
  async function loadInitialLookups() {
    try {
      const [memRes, catRes] = await Promise.all([
        TeamService.getMembers(true).catch(() => ({ members: [] })),
        TeamService.getCategories(false).catch(() => ({ categories: [] }))
      ]);

      membersList = memRes?.members || [];
      const calMemSel = document.getElementById('cal-member-filter');
      const evtAssigneeSel = document.getElementById('evt-assignee');

      if (calMemSel && membersList.length > 0) {
        membersList.forEach((m) => {
          calMemSel.innerHTML += `<option value="${m.id}">${m.member_name} (${m.role})</option>`;
        });
      }
      if (evtAssigneeSel && membersList.length > 0) {
        evtAssigneeSel.innerHTML = '<option value="">-- Select Member --</option>';
        membersList.forEach((m) => {
          evtAssigneeSel.innerHTML += `<option value="${m.id}">${m.member_name}</option>`;
        });
      }

      categoriesList = catRes?.categories || [];
      const catSel = document.getElementById('evt-category');
      if (catSel && categoriesList.length > 0) {
        categoriesList.forEach((c) => {
          catSel.innerHTML += `<option value="${c.id}">${c.category_name}</option>`;
        });
      }
    } catch (err) {
      console.warn('Could not load lookup dropdowns:', err);
    }
  }

  // ----------------------------------------------------------------------------
  // Calendar Month Loading & Grid Rendering
  // ----------------------------------------------------------------------------
  async function loadMonth() {
    const monthStr = `${currentYear}-${String(currentMonth).padStart(2, '0')}`;
    const dateObj = new Date(currentYear, currentMonth - 1, 1);
    const monthName = dateObj.toLocaleString('default', { month: 'long', year: 'numeric' });
    document.getElementById('cal-month-title').textContent = monthName;

    const memberId = document.getElementById('cal-member-filter')?.value || '';
    const gridEl = document.getElementById('calendar-unified-grid');
    gridEl.innerHTML = '<div style="grid-column:1 / -1; text-align:center; padding:40px; color:#64748b;"><i class="bi bi-hourglass-split"></i> Loading calendar data...</div>';

    try {
      const res = await TeamService.getCalendar(monthStr, memberId);
      currentCalendarData = res || { days: [], upcoming_agenda: [], active_reminders: [] };
      renderGrid();
      renderActiveRemindersBanner();
      renderUpcomingAgenda();
    } catch (err) {
      showToast('Error loading calendar: ' + err.message, 'danger');
      gridEl.innerHTML = `<div style="grid-column:1 / -1; text-align:center; padding:40px; color:#ef4444;"><i class="bi bi-exclamation-triangle"></i> Failed: ${err.message}</div>`;
    }
  }

  function renderGrid() {
    const gridEl = document.getElementById('calendar-unified-grid');
    if (!gridEl || !currentCalendarData) return;

    const days = currentCalendarData.days || [];
    if (days.length === 0) return;

    const viewFilter = document.getElementById('cal-view-filter')?.value || 'ALL';

    // Summary stats
    let totalActsMonth = 0;
    let totalHoursMonth = 0;
    let totalEventsMonth = 0;
    days.forEach((d) => {
      totalActsMonth += d.total_activities || 0;
      totalHoursMonth += d.total_hours || 0;
      totalEventsMonth += (d.events || []).length;
    });
    document.getElementById('cal-month-stats').textContent = 
      `${totalActsMonth} activities (${totalHoursMonth.toFixed(1)}h) · ${totalEventsMonth} scheduled events`;

    // Row 1: The 7 Day Headers (Mon - Sun) in the exact same grid
    let cellsHtml = `
      <div class="calendar-header-day">Mon</div>
      <div class="calendar-header-day">Tue</div>
      <div class="calendar-header-day">Wed</div>
      <div class="calendar-header-day">Thu</div>
      <div class="calendar-header-day">Fri</div>
      <div class="calendar-header-day">Sat</div>
      <div class="calendar-header-day">Sun</div>
    `;

    const firstDayDow = days[0].day_of_week; // 1 (Mon) to 7 (Sun)

    // Empty lead cells for day offset
    for (let i = 1; i < firstDayDow; i++) {
      cellsHtml += '<div class="calendar-day-cell is-empty" style="opacity:0.25; background:#f8fafc; cursor:default;"></div>';
    }

    days.forEach((d) => {
      let cellClasses = ['calendar-day-cell'];
      if (d.is_today) cellClasses.push('is-today');
      if (d.is_holiday) cellClasses.push('is-holiday');
      if (d.is_missing && viewFilter !== 'EVENTS') cellClasses.push('is-missing');

      // Top badges: Holiday, Missing, or Weekend
      let topBadgeHtml = '';
      if (d.is_holiday) {
        topBadgeHtml = `<div class="calendar-day-badge" style="background:#fee2e2; color:#b91c1c;">🎉 ${escapeHtml(d.holiday_name || 'Holiday')}</div>`;
      } else if (d.is_missing && viewFilter !== 'EVENTS') {
        topBadgeHtml = `<div class="calendar-day-badge" style="background:#fee2e2; color:#b91c1c;"><i class="bi bi-exclamation-circle"></i> Missing</div>`;
      } else if (!d.is_working_day) {
        topBadgeHtml = '<div class="calendar-day-badge" style="color:#94a3b8; font-size:9px; background:#f1f5f9;">Weekend</div>';
      }

      // Historical logged activities badge
      let actBadgeHtml = '';
      if (viewFilter !== 'EVENTS' && viewFilter !== 'REMINDERS' && d.total_activities > 0) {
        actBadgeHtml = `
          <div class="calendar-day-badge btn-go-activities" data-date="${d.date}" style="background:#eff6ff; color:#1d4ed8; cursor:pointer;" title="Click to view daily log (${d.total_activities} acts, ${d.total_hours}h)">
            <b>${d.total_activities}</b> acts · ${d.total_hours}h
          </div>
        `;
      }

      // Scheduled Events Pills
      let eventsHtml = '';
      if (viewFilter !== 'ACTIVITIES' && Array.isArray(d.events) && d.events.length > 0) {
        const filteredEvents = d.events.filter((ev) => {
          if (viewFilter === 'REMINDERS') return (intval(ev.has_reminder) === 1 && !intval(ev.is_completed));
          return true;
        });

        if (filteredEvents.length > 0) {
          eventsHtml = '<div class="calendar-events-container">';
          filteredEvents.forEach((ev) => {
            const conf = EVENT_TYPE_CONFIG[ev.event_type] || EVENT_TYPE_CONFIG.OTHER;
            const isComp = intval(ev.is_completed) === 1;
            const hasRem = intval(ev.has_reminder) === 1;
            const timeLabel = ev.is_all_day ? 'All Day' : (ev.start_time ? ev.start_time.substring(0, 5) : '');
            const color = ev.color_code || conf.color;

            eventsHtml += `
              <div class="calendar-event-pill ${isComp ? 'is-completed' : ''}" 
                   data-event-id="${ev.id}" 
                   style="border-left: 3px solid ${color};" 
                   title="${escapeHtml(ev.title)} (${conf.label} - ${timeLabel || 'Scheduled'})">
                <i class="bi ${conf.icon}" style="color:${color}; font-size:10px; flex-shrink:0;"></i>
                ${hasRem ? '<span class="bell-reminder-badge">🔔</span>' : ''}
                ${timeLabel ? `<span class="event-time">${timeLabel}</span>` : ''}
                <span class="event-title">${escapeHtml(ev.title)}</span>
                ${isComp ? '<i class="bi bi-check2 text-success" style="font-weight:bold; flex-shrink:0;"></i>' : ''}
              </div>
            `;
          });
          eventsHtml += '</div>';
        }
      }

      cellsHtml += `
        <div class="${cellClasses.join(' ')}" data-date="${d.date}">
          <div style="display:flex; justify-content:space-between; align-items:center; width:100%;">
            <span class="calendar-day-num">${d.day}</span>
            ${d.status && viewFilter !== 'EVENTS' ? `<span class="badge-sub ${d.status}" style="font-size:9px; padding:1px 5px; flex-shrink:0;">${d.status}</span>` : ''}
          </div>
          ${topBadgeHtml}
          ${actBadgeHtml}
          ${eventsHtml}
        </div>
      `;
    });

    // Trailing empty cells to complete the 7-column rectangle
    const totalRendered = (firstDayDow - 1) + days.length;
    const trailingEmpty = (7 - (totalRendered % 7)) % 7;
    for (let j = 0; j < trailingEmpty; j++) {
      cellsHtml += '<div class="calendar-day-cell is-empty" style="opacity:0.25; background:#f8fafc; cursor:default;"></div>';
    }

    gridEl.innerHTML = cellsHtml;

    // Wire clicks on event pills
    gridEl.querySelectorAll('.calendar-event-pill').forEach((pill) => {
      pill.addEventListener('click', (e) => {
        e.stopPropagation();
        const evtId = parseInt(pill.dataset.eventId, 10);
        openEventDetail(evtId);
      });
    });

    // Wire clicks on activity badges
    gridEl.querySelectorAll('.btn-go-activities').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const dt = btn.dataset.date;
        window.location.hash = `#/team/my-activities?date=${dt}`;
      });
    });

    // Wire clicks on date cells (Quick schedule for selected date)
    gridEl.querySelectorAll('.calendar-day-cell[data-date]').forEach((cell) => {
      cell.addEventListener('click', () => {
        const dt = cell.dataset.date;
        openScheduleModal(null, dt);
      });
    });
  }

  // ----------------------------------------------------------------------------
  // Active Reminders Banner Strip
  // ----------------------------------------------------------------------------
  function renderActiveRemindersBanner() {
    const banner = document.getElementById('active-reminders-banner');
    if (!banner) return;

    const reminders = currentCalendarData?.active_reminders || [];
    if (reminders.length === 0) {
      banner.style.display = 'none';
      banner.innerHTML = '';
      return;
    }

    let itemsHtml = reminders.slice(0, 3).map((r) => {
      const conf = EVENT_TYPE_CONFIG[r.event_type] || EVENT_TYPE_CONFIG.OTHER;
      const timeStr = r.is_all_day ? 'All Day' : (r.start_time ? r.start_time.substring(0, 5) : '');
      return `
        <div style="display:inline-flex; align-items:center; gap:6px; background:#ffffff; border:1px solid #fde68a; padding:4px 10px; border-radius:4px; font-size:12px; margin-right:8px; margin-top:4px;">
          <span style="color:#d97706; font-weight:bold;">🔔 ${r.start_date} ${timeStr}</span>:
          <span style="font-weight:600; color:#1e293b;">${escapeHtml(r.title)}</span>
          <button class="btn btn-sm btn-link p-0 text-primary btn-quick-view-rem" data-event-id="${r.id}" style="text-decoration:none; font-size:11px;">View</button>
        </div>
      `;
    }).join('');

    banner.innerHTML = `
      <div class="reminder-alert-strip">
        <div style="font-size:22px; color:#d97706;"><i class="bi bi-bell-fill"></i></div>
        <div style="flex:1;">
          <div class="reminder-alert-title">
            Scheduled Reminders Alert (${reminders.length} event${reminders.length > 1 ? 's' : ''} upcoming / pending)
          </div>
          <div style="margin-top:4px;">${itemsHtml}</div>
        </div>
      </div>
    `;
    banner.style.display = 'block';

    banner.querySelectorAll('.btn-quick-view-rem').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        openEventDetail(parseInt(btn.dataset.eventId, 10));
      });
    });
  }

  // ----------------------------------------------------------------------------
  // Upcoming Agenda Panel (Cards list below calendar)
  // ----------------------------------------------------------------------------
  function renderUpcomingAgenda() {
    const body = document.getElementById('upcoming-agenda-body');
    const badge = document.getElementById('agenda-count-badge');
    if (!body || !currentCalendarData) return;

    const agenda = currentCalendarData.upcoming_agenda || [];
    badge.textContent = `${agenda.length} upcoming`;

    if (agenda.length === 0) {
      body.innerHTML = `
        <div style="text-align:center; padding:30px; color:#64748b;">
          <i class="bi bi-calendar2-check" style="font-size:24px;"></i>
          <p style="margin-top:8px; margin-bottom:0;">No upcoming events scheduled for this month. Click <b>"Schedule Event / Reminder"</b> to add one.</p>
        </div>
      `;
      return;
    }

    let cardsHtml = '<div class="agenda-grid">';
    agenda.forEach((ev) => {
      const conf = EVENT_TYPE_CONFIG[ev.event_type] || EVENT_TYPE_CONFIG.OTHER;
      const isToday = ev.start_date === new Date().toISOString().substring(0, 10);
      const timeStr = ev.is_all_day ? 'All-Day Event' : `${ev.start_time ? ev.start_time.substring(0, 5) : '00:00'} - ${ev.end_time ? ev.end_time.substring(0, 5) : '00:00'}`;
      const color = ev.color_code || conf.color;

      cardsHtml += `
        <div class="agenda-card-item ${isToday ? 'is-today-item' : ''}">
          <div class="agenda-card-header">
            <span class="agenda-badge-date" style="background:#eff6ff; color:#1d4ed8; padding:3px 8px; border-radius:4px;">
              <i class="bi bi-calendar-event"></i> ${ev.start_date} ${isToday ? '<b>(Today)</b>' : ''}
            </span>
            <span class="badge" style="background:${color}; color:#fff; font-size:10px;">
              <i class="bi ${conf.icon}"></i> ${conf.label}
            </span>
          </div>

          <div class="agenda-title" style="margin-top:10px;">${escapeHtml(ev.title)}</div>

          <div class="agenda-meta" style="margin-top:6px;">
            <div><i class="bi bi-clock"></i> ${timeStr}</div>
            ${ev.location ? `<div><i class="bi bi-geo-alt"></i> ${escapeHtml(ev.location)}</div>` : ''}
            ${ev.meeting_link ? `<div><i class="bi bi-link-45deg"></i> <a href="${escapeHtml(ev.meeting_link)}" target="_blank" rel="noopener">Join Link</a></div>` : ''}
            ${intval(ev.has_reminder) ? `<div style="color:#d97706;"><i class="bi bi-bell-fill"></i> Reminder: ${REMINDER_LABELS[ev.reminder_timing] || ev.reminder_timing}</div>` : ''}
          </div>

          <div class="agenda-actions" style="margin-top:14px; border-top:1px solid #f1f5f9; padding-top:10px;">
            <button class="btn btn-outline-secondary btn-sm btn-agenda-view" data-event-id="${ev.id}" type="button">
              <i class="bi bi-eye"></i> View Details
            </button>
            <button class="btn btn-outline-success btn-sm btn-agenda-convert" data-event-id="${ev.id}" type="button">
              <i class="bi bi-journal-plus"></i> Log as Activity
            </button>
          </div>
        </div>
      `;
    });
    cardsHtml += '</div>';

    body.innerHTML = cardsHtml;

    body.querySelectorAll('.btn-agenda-view').forEach((btn) => {
      btn.addEventListener('click', () => {
        openEventDetail(parseInt(btn.dataset.eventId, 10));
      });
    });

    body.querySelectorAll('.btn-agenda-convert').forEach((btn) => {
      btn.addEventListener('click', () => {
        convertEventToActivity(parseInt(btn.dataset.eventId, 10));
      });
    });
  }

  // ----------------------------------------------------------------------------
  // Schedule Event Modal Handling (Create / Edit)
  // ----------------------------------------------------------------------------
  function openScheduleModal(eventData = null, defaultDate = null) {
    const form = document.getElementById('schedule-event-form');
    if (form) form.reset();

    const titleEl = document.getElementById('scheduleModalTitle');
    const todayStr = new Date().toISOString().substring(0, 10);

    if (eventData) {
      if (titleEl) titleEl.innerHTML = '<i class="bi bi-pencil-square text-primary"></i> Edit Scheduled Event';
      document.getElementById('evt-id').value = eventData.id;
      document.getElementById('evt-title').value = eventData.title;
      document.getElementById('evt-type').value = eventData.event_type;
      document.getElementById('evt-start-date').value = eventData.start_date;
      document.getElementById('evt-end-date').value = eventData.end_date || '';
      document.getElementById('evt-all-day').checked = intval(eventData.is_all_day) === 1;
      document.getElementById('evt-start-time').value = eventData.start_time ? eventData.start_time.substring(0, 5) : '10:00';
      document.getElementById('evt-end-time').value = eventData.end_time ? eventData.end_time.substring(0, 5) : '11:30';
      document.getElementById('evt-location').value = eventData.location || '';
      document.getElementById('evt-link').value = eventData.meeting_link || '';
      document.getElementById('evt-desc').value = eventData.description || '';
      document.getElementById('evt-category').value = eventData.category_id || '';
      document.getElementById('evt-scope').value = eventData.target_scope || 'ALL_TEAM';
      document.getElementById('evt-division').value = eventData.target_division || 'Kalaburagi';
      document.getElementById('evt-assignee').value = eventData.assigned_to || '';
      document.getElementById('evt-priority').value = eventData.priority || 'NORMAL';
      document.getElementById('evt-color').value = eventData.color_code || '#2563eb';
      document.getElementById('evt-has-reminder').checked = intval(eventData.has_reminder) === 1;
      document.getElementById('evt-reminder-timing').value = eventData.reminder_timing || '1_HOUR';
    } else {
      if (titleEl) titleEl.innerHTML = '<i class="bi bi-calendar-plus text-primary"></i> Schedule Event & Reminder';
      document.getElementById('evt-id').value = '';
      document.getElementById('evt-start-date').value = defaultDate || todayStr;
      document.getElementById('evt-end-date').value = '';
      document.getElementById('evt-all-day').checked = false;
      document.getElementById('evt-start-time').value = '10:00';
      document.getElementById('evt-end-time').value = '11:30';
      document.getElementById('evt-scope').value = 'ALL_TEAM';
      document.getElementById('evt-priority').value = 'NORMAL';
      document.getElementById('evt-color').value = '#2563eb';
      document.getElementById('evt-has-reminder').checked = true;
      document.getElementById('evt-reminder-timing').value = '1_HOUR';
    }

    handleScopeChange();
    handleAllDayToggle();
    showModalById('scheduleEventModal');
  }

  function handleScopeChange() {
    const scope = document.getElementById('evt-scope').value;
    const divBox = document.getElementById('box-evt-division');
    const assBox = document.getElementById('box-evt-assignee');
    if (divBox) divBox.style.display = (scope === 'DIVISION') ? 'block' : 'none';
    if (assBox) assBox.style.display = (scope === 'INDIVIDUAL') ? 'block' : 'none';
  }

  function handleAllDayToggle() {
    const isAllDay = document.getElementById('evt-all-day').checked;
    const sBox = document.getElementById('box-start-time');
    const eBox = document.getElementById('box-end-time');
    if (sBox) sBox.style.display = isAllDay ? 'none' : 'block';
    if (eBox) eBox.style.display = isAllDay ? 'none' : 'block';
  }

  async function saveScheduledEvent() {
    const title = document.getElementById('evt-title').value.trim();
    const startDate = document.getElementById('evt-start-date').value;
    if (!title || !startDate) {
      showToast('Event title and start date are required.', 'warning');
      return;
    }

    const isAllDay = document.getElementById('evt-all-day').checked;
    const eventPayload = {
      id: document.getElementById('evt-id').value ? parseInt(document.getElementById('evt-id').value, 10) : null,
      title,
      event_type: document.getElementById('evt-type').value,
      start_date: startDate,
      end_date: document.getElementById('evt-end-date').value || null,
      is_all_day: isAllDay ? 1 : 0,
      start_time: isAllDay ? null : document.getElementById('evt-start-time').value,
      end_time: isAllDay ? null : document.getElementById('evt-end-time').value,
      location: document.getElementById('evt-location').value.trim() || null,
      meeting_link: document.getElementById('evt-link').value.trim() || null,
      description: document.getElementById('evt-desc').value.trim() || null,
      category_id: document.getElementById('evt-category').value ? parseInt(document.getElementById('evt-category').value, 10) : null,
      target_scope: document.getElementById('evt-scope').value,
      target_division: document.getElementById('evt-division').value,
      assigned_to: document.getElementById('evt-assignee').value ? parseInt(document.getElementById('evt-assignee').value, 10) : null,
      priority: document.getElementById('evt-priority').value,
      color_code: document.getElementById('evt-color').value,
      has_reminder: document.getElementById('evt-has-reminder').checked ? 1 : 0,
      reminder_timing: document.getElementById('evt-reminder-timing').value
    };

    const saveBtn = document.getElementById('btn-save-event');
    saveBtn.disabled = true;
    saveBtn.innerHTML = '<i class="bi bi-hourglass-split"></i> Saving...';

    try {
      const res = await TeamService.saveCalendarEvent(eventPayload);
      showToast(res.message || 'Event scheduled successfully.', 'success');
      hideModalById('scheduleEventModal');
      await loadMonth();
    } catch (err) {
      showToast('Failed to schedule event: ' + err.message, 'danger');
    } finally {
      saveBtn.disabled = false;
      saveBtn.innerHTML = '<i class="bi bi-check-circle-fill"></i> Save Event & Reminder';
    }
  }

  // ----------------------------------------------------------------------------
  // Event Detail Modal & Conversion Workflow
  // ----------------------------------------------------------------------------
  function openEventDetail(eventId) {
    if (!currentCalendarData) return;

    // Search across all days and upcoming agenda
    let found = null;
    for (const d of (currentCalendarData.days || [])) {
      if (Array.isArray(d.events)) {
        found = d.events.find((x) => intval(x.id) === eventId);
        if (found) break;
      }
    }
    if (!found && Array.isArray(currentCalendarData.upcoming_agenda)) {
      found = currentCalendarData.upcoming_agenda.find((x) => intval(x.id) === eventId);
    }
    if (!found) {
      showToast('Event information not found.', 'warning');
      return;
    }

    selectedEvent = found;
    const conf = EVENT_TYPE_CONFIG[found.event_type] || EVENT_TYPE_CONFIG.OTHER;
    const isComp = intval(found.is_completed) === 1;
    const color = found.color_code || conf.color;

    const header = document.getElementById('detail-modal-header');
    if (header) header.style.borderBottom = `3px solid ${color}`;

    document.getElementById('detail-event-icon').innerHTML = `<i class="bi ${conf.icon}" style="color:${color};"></i>`;
    document.getElementById('detail-event-title').textContent = found.title;

    const timeStr = found.is_all_day ? 'All-Day Event' : `${found.start_time ? found.start_time.substring(0, 5) : ''} - ${found.end_time ? found.end_time.substring(0, 5) : ''}`;
    const scopeLabel = found.target_scope === 'ALL_TEAM' ? 'All Team Members' : (found.target_scope === 'DIVISION' ? `Division (${found.target_division})` : `Individual (${found.assignee_name || 'Assigned Member'})`);

    const bodyHtml = `
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px; flex-wrap:wrap; gap:8px;">
        <span class="badge" style="background:${color}; color:#fff; font-size:11px; padding:4px 8px;">
          <i class="bi ${conf.icon}"></i> ${conf.label}
        </span>
        <span class="badge bg-${found.priority === 'URGENT' ? 'danger' : (found.priority === 'HIGH' ? 'warning text-dark' : 'secondary')}">
          ${found.priority} Priority
        </span>
        <span class="badge bg-${isComp ? 'success' : 'light text-dark border'}">
          ${isComp ? '✓ Completed' : 'Pending'}
        </span>
      </div>

      <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:6px; padding:12px; margin-bottom:14px;">
        <div style="margin-bottom:6px;"><b><i class="bi bi-calendar-event text-primary"></i> Date:</b> ${found.start_date} ${found.end_date ? `to ${found.end_date}` : ''}</div>
        <div style="margin-bottom:6px;"><b><i class="bi bi-clock text-primary"></i> Time:</b> ${timeStr}</div>
        <div style="margin-bottom:6px;"><b><i class="bi bi-people text-primary"></i> Scope:</b> ${scopeLabel}</div>
        ${found.location ? `<div style="margin-bottom:6px;"><b><i class="bi bi-geo-alt text-danger"></i> Location:</b> ${escapeHtml(found.location)}</div>` : ''}
        ${found.meeting_link ? `<div style="margin-bottom:6px;"><b><i class="bi bi-link-45deg text-success"></i> Meeting Link:</b> <a href="${escapeHtml(found.meeting_link)}" target="_blank" rel="noopener" style="font-weight:600;">${escapeHtml(found.meeting_link)}</a></div>` : ''}
        ${intval(found.has_reminder) ? `<div style="color:#d97706;"><b><i class="bi bi-bell-fill"></i> Automated Reminder:</b> ${REMINDER_LABELS[found.reminder_timing] || found.reminder_timing}</div>` : ''}
      </div>

      ${found.description ? `
        <div style="margin-bottom:12px;">
          <label class="small text-muted fw-bold">Agenda & Description:</label>
          <div style="background:#ffffff; border:1px solid #e2e8f0; border-radius:4px; padding:10px; font-size:13px; white-space:pre-wrap; color:#334155;">${escapeHtml(found.description)}</div>
        </div>
      ` : ''}

      <div class="small text-muted" style="border-top:1px solid #f1f5f9; padding-top:8px;">
        ${found.category_name ? `Mapped Category: <b>${escapeHtml(found.category_name)}</b>` : 'Category: General Team Event'}
      </div>
    `;

    document.getElementById('detail-modal-body').innerHTML = bodyHtml;

    // Toggle status button label
    const toggleBtn = document.getElementById('btn-toggle-complete-event');
    if (toggleBtn) {
      toggleBtn.innerHTML = isComp ? '<i class="bi bi-arrow-counterclockwise"></i> Mark Pending' : '<i class="bi bi-check2-circle"></i> Mark Completed';
    }

    showModalById('eventDetailModal');
  }

  async function convertEventToActivity(eventId) {
    if (!confirm('Log this scheduled event into your Daily Activities workbench? Duration will be calculated automatically.')) return;

    try {
      const res = await TeamService.convertEventToActivity(eventId);
      showToast(res.message || 'Event converted into your Daily Activity log.', 'success');
      hideModalById('eventDetailModal');
      await loadMonth();
    } catch (err) {
      showToast('Conversion failed: ' + err.message, 'danger');
    }
  }

  async function toggleCompleteSelected() {
    if (!selectedEvent) return;
    try {
      const res = await TeamService.toggleEventComplete(selectedEvent.id);
      showToast(res.message || 'Status updated.', 'success');
      hideModalById('eventDetailModal');
      await loadMonth();
    } catch (err) {
      showToast('Failed to update status: ' + err.message, 'danger');
    }
  }

  async function deleteSelectedEvent() {
    if (!selectedEvent) return;
    if (!confirm(`Are you sure you want to delete "${selectedEvent.title}"?`)) return;

    try {
      const res = await TeamService.deleteCalendarEvent(selectedEvent.id);
      showToast(res.message || 'Event deleted successfully.', 'success');
      hideModalById('eventDetailModal');
      await loadMonth();
    } catch (err) {
      showToast('Delete failed: ' + err.message, 'danger');
    }
  }

  // ----------------------------------------------------------------------------
  // Utility helpers
  // ----------------------------------------------------------------------------
  function intval(val) {
    return parseInt(val, 10) || 0;
  }

  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // ----------------------------------------------------------------------------
  // Event Listeners & Wiring
  // ----------------------------------------------------------------------------
  document.getElementById('btn-open-schedule-modal')?.addEventListener('click', () => {
    openScheduleModal();
  });

  document.getElementById('cal-prev-btn')?.addEventListener('click', () => {
    currentMonth--;
    if (currentMonth < 1) {
      currentMonth = 12;
      currentYear--;
    }
    loadMonth();
  });

  document.getElementById('cal-next-btn')?.addEventListener('click', () => {
    currentMonth++;
    if (currentMonth > 12) {
      currentMonth = 1;
      currentYear++;
    }
    loadMonth();
  });

  document.getElementById('cal-today-btn')?.addEventListener('click', () => {
    currentYear = new Date().getFullYear();
    currentMonth = new Date().getMonth() + 1;
    loadMonth();
  });

  document.getElementById('cal-view-filter')?.addEventListener('change', renderGrid);
  document.getElementById('cal-member-filter')?.addEventListener('change', loadMonth);

  document.getElementById('evt-scope')?.addEventListener('change', handleScopeChange);
  document.getElementById('evt-all-day')?.addEventListener('change', handleAllDayToggle);
  document.getElementById('btn-save-event')?.addEventListener('click', saveScheduledEvent);

  document.getElementById('btn-edit-event')?.addEventListener('click', () => {
    if (!selectedEvent) return;
    hideModalById('eventDetailModal');
    openScheduleModal(selectedEvent);
  });

  document.getElementById('btn-delete-event')?.addEventListener('click', deleteSelectedEvent);
  document.getElementById('btn-toggle-complete-event')?.addEventListener('click', toggleCompleteSelected);
  document.getElementById('btn-convert-event')?.addEventListener('click', () => {
    if (selectedEvent) convertEventToActivity(selectedEvent.id);
  });

  document.querySelectorAll('#scheduleEventModal [data-bs-dismiss="modal"]').forEach((btn) => {
    btn.addEventListener('click', () => hideModalById('scheduleEventModal'));
  });

  document.querySelectorAll('#eventDetailModal [data-bs-dismiss="modal"]').forEach((btn) => {
    btn.addEventListener('click', () => hideModalById('eventDetailModal'));
  });

  // Initialize
  await loadInitialLookups();
  await loadMonth();
}
