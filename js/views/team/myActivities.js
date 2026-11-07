// ==============================================================================
// eSwathu Team Management - My Daily Activities Workbench
// Spec Section 5: Daily activity logging, automatic time spent calculation,
// draft saving, day submission, activity cards, and review audit trail.
// ==============================================================================

import { TeamService } from '../../team/teamService.js?v=20261107a';
import { showToast } from '../../components/toast.js?v=20260917a';
import { getState } from '../../state.js?v=20260917a';

const DEFAULT_CATEGORIES = [
  { id: 1, category_name: 'eSwathu Technical Support' },
  { id: 2, category_name: 'Issue Verification' },
  { id: 3, category_name: 'Issue Resolution' },
  { id: 4, category_name: 'Developer Coordination' },
  { id: 5, category_name: 'Data Analysis' },
  { id: 6, category_name: 'Report Preparation' },
  { id: 7, category_name: 'Training & Meetings' },
  { id: 8, category_name: 'Field Visit' },
  { id: 9, category_name: 'Documentation' },
  { id: 10, category_name: 'Administrative Work' },
  { id: 11, category_name: 'Other Activities' },
];

export async function renderMyActivitiesView(root) {
  const todayStr = new Date().toISOString().substring(0, 10);

  root.innerHTML = `
    <div class="team-container">
      <div class="team-header-row">
        <div>
          <h1>My Daily Activities</h1>
          <p>Record your work tasks, issue resolutions, developer meetings, and submit your daily log.</p>
        </div>
        <div class="team-actions">
          <div style="display:flex; align-items:center; gap:8px;">
            <label class="small text-muted fw-bold">Date:</label>
            <input type="date" id="activity-selected-date" class="form-control" value="${todayStr}" style="max-width:160px;">
          </div>
          <button class="btn-team-primary" id="btn-open-add-activity">
            <i class="bi bi-plus-circle-fill"></i> Add Activity
          </button>
        </div>
      </div>

      <!-- Day Status Banner -->
      <div class="team-card" id="day-status-card" style="margin-bottom:20px;">
        <div class="team-card-body" style="padding:16px 20px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:16px;">
          <div style="display:flex; align-items:center; gap:16px;">
            <div style="font-size:24px; color:#2563eb;" id="day-icon"><i class="bi bi-calendar-event"></i></div>
            <div>
              <div style="display:flex; align-items:center; gap:10px;">
                <h4 style="margin:0; font-size:16px; font-weight:700;" id="day-date-title">Date: ${todayStr}</h4>
                <span class="badge-sub DRAFT" id="day-status-badge">DRAFT</span>
              </div>
              <div class="small text-muted" id="day-summary-text">0 activities recorded · 0.0 hrs total</div>
            </div>
          </div>
          <div style="display:flex; gap:10px; align-items:center;" id="day-actions-box">
            <button class="btn btn-outline-secondary btn-sm" id="btn-reopen-day" style="display:none;" type="button">
              <i class="bi bi-unlock-fill"></i> Reopen Day
            </button>
            <button class="btn-team-success" id="btn-submit-day" type="button">
              <i class="bi bi-send-check-fill"></i> Submit Day's Work
            </button>
          </div>
        </div>
      </div>

      <!-- Review Feedback Callout (if returned or rejected) -->
      <div id="review-alert-box" style="display:none; margin-bottom:20px;"></div>

      <!-- Activities List / Table -->
      <div class="team-card">
        <div class="team-card-header">
          <div class="team-card-title"><i class="bi bi-list-task text-primary"></i> Activities for Selected Day</div>
          <span class="badge bg-light text-dark border" id="act-count-badge">0 items</span>
        </div>
        <div class="team-card-body" style="padding:0;">
          <div class="table-responsive">
            <table class="team-table" id="my-activities-table">
              <thead>
                <tr>
                  <th>Time Range</th>
                  <th>Duration</th>
                  <th>Category</th>
                  <th>Activity Title & Description</th>
                  <th>Work Status</th>
                  <th>Related Issue</th>
                  <th>Remarks</th>
                  <th style="text-align:right;">Actions</th>
                </tr>
              </thead>
              <tbody id="my-activities-tbody">
                <tr><td colspan="8" style="text-align:center; padding:30px; color:#64748b;"><i class="bi bi-hourglass-split"></i> Loading activities...</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>

    <!-- Activity Entry Modal -->
    <div class="modal fade" id="activityModal" tabindex="-1" aria-hidden="true">
      <div class="modal-dialog modal-lg modal-dialog-centered">
        <div class="modal-content">
          <div class="modal-header">
            <h5 class="modal-title" id="activityModalTitle">Log Daily Activity</h5>
            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
          </div>
          <div class="modal-body">
            <form id="activity-form">
              <input type="hidden" id="act-id">
              <div class="row">
                <div class="col-md-4 mb-3">
                  <label class="form-label">Date *</label>
                  <input type="date" class="form-control" id="act-date" required value="${todayStr}">
                </div>
                <div class="col-md-8 mb-3">
                  <label class="form-label">Work Category *</label>
                  <select class="form-select" id="act-category" required>
                    <option value="">-- Select Category --</option>
                    ${DEFAULT_CATEGORIES.map((c) => `<option value="${c.id}">${c.category_name}</option>`).join('')}
                  </select>
                </div>
              </div>

              <div class="mb-3">
                <label class="form-label">Activity Title *</label>
                <input type="text" class="form-control" id="act-title" required placeholder="e.g. Resolved GP login failure in Hassan taluk">
              </div>

              <div class="row">
                <div class="col-md-4 mb-3">
                  <label class="form-label">Start Time *</label>
                  <input type="time" class="form-control" id="act-start" required>
                </div>
                <div class="col-md-4 mb-3">
                  <label class="form-label">End Time *</label>
                  <input type="time" class="form-control" id="act-end" required>
                </div>
                <div class="col-md-4 mb-3">
                  <label class="form-label">Time Spent (Calculated)</label>
                  <input type="text" class="form-control bg-light" id="act-time-spent" readonly placeholder="0 mins (0.0 hrs)">
                </div>
              </div>

              <div class="row">
                <div class="col-md-6 mb-3">
                  <label class="form-label">Work Status *</label>
                  <select class="form-select" id="act-work-status" required>
                    <option value="Completed" selected>Completed</option>
                    <option value="In Progress">In Progress</option>
                    <option value="Pending">Pending</option>
                    <option value="On Hold">On Hold</option>
                  </select>
                </div>
                <div class="col-md-6 mb-3">
                  <label class="form-label">Related Issue ID (Optional)</label>
                  <input type="text" class="form-control" id="act-issue-id" placeholder="e.g. #76 or 1042">
                  <small class="text-muted">Link this activity to an eSwathu issue ticket if applicable.</small>
                </div>
              </div>

              <div class="mb-3">
                <label class="form-label">Work Description</label>
                <textarea class="form-control" id="act-desc" rows="3" placeholder="Provide details of work executed, actions taken, callers or officers coordinated with..."></textarea>
              </div>

              <div class="mb-2">
                <label class="form-label">Remarks / Follow-up Notes</label>
                <input type="text" class="form-control" id="act-remarks" placeholder="Optional notes for supervisor or next steps">
              </div>
            </form>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Cancel</button>
            <button type="button" class="btn btn-primary" id="btn-save-activity">Save Activity</button>
          </div>
        </div>
      </div>
    </div>
  `;

  let categoriesList = [...DEFAULT_CATEGORIES];
  let dayData = { submission: null, activities: [], reviews: [] };
  let modalInstance = null;

  function calculateAutoTime() {
    const s = document.getElementById('act-start').value;
    const e = document.getElementById('act-end').value;
    const out = document.getElementById('act-time-spent');
    if (!s || !e) {
      out.value = '0 mins (0.0 hrs)';
      return;
    }
    const [sh, sm] = s.split(':').map(Number);
    const [eh, em] = e.split(':').map(Number);
    const sMins = sh * 60 + sm;
    const eMins = eh * 60 + em;
    if (eMins <= sMins) {
      out.value = 'Invalid (End must be after Start)';
      return;
    }
    const diff = eMins - sMins;
    const hrs = (diff / 60).toFixed(2);
    out.value = `${diff} mins (${hrs} hrs)`;
  }

  async function loadCategories() {
    try {
      const res = await TeamService.getCategories(false);
      const raw = res?.categories || res?.data?.categories || [];
      categoriesList = (Array.isArray(raw) && raw.length > 0) ? raw : DEFAULT_CATEGORIES;
    } catch (err) {
      console.warn('Could not load categories:', err);
      categoriesList = DEFAULT_CATEGORIES;
    }
    const sel = document.getElementById('act-category');
    if (sel) {
      sel.innerHTML = '<option value="">-- Select Category --</option>' + categoriesList.map((c) => `<option value="${c.id}">${c.category_name}</option>`).join('');
    }
  }

  async function loadDayActivities() {
    const date = document.getElementById('activity-selected-date').value;
    const tbody = document.getElementById('my-activities-tbody');
    tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding:30px; color:#64748b;"><i class="bi bi-hourglass-split"></i> Loading activities for ${date}...</td></tr>`;

    try {
      const res = await TeamService.getDayActivities(date);
      dayData = res || { submission: null, activities: [], reviews: [] };
      renderDayView();
    } catch (err) {
      showToast('Could not load daily activities: ' + err.message, 'danger');
      tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding:30px; color:#ef4444;"><i class="bi bi-exclamation-triangle"></i> Failed to load: ${err.message}</td></tr>`;
    }
  }

  function renderDayView() {
    const date = document.getElementById('activity-selected-date').value;
    const sub = dayData.submission;
    const status = sub?.status || 'DRAFT';
    const acts = dayData.activities || [];
    const reviews = dayData.reviews || [];

    // Header updates
    document.getElementById('day-date-title').textContent = `Date: ${date}`;
    const badge = document.getElementById('day-status-badge');
    badge.className = `badge-sub ${status}`;
    badge.textContent = status;

    const totalHours = sub?.total_hours || acts.reduce((acc, a) => acc + (a.time_spent_minutes || 0) / 60, 0).toFixed(2);
    document.getElementById('day-summary-text').textContent = `${acts.length} activities recorded · ${totalHours} hrs total recorded`;
    document.getElementById('act-count-badge').textContent = `${acts.length} items`;

    // Action button state
    const submitBtn = document.getElementById('btn-submit-day');
    const addBtn = document.getElementById('btn-open-add-activity');
    const reopenBtn = document.getElementById('btn-reopen-day');

    // Add Activity button is ALWAYS enabled so user can always log activities
    if (addBtn) addBtn.disabled = false;

    if (in_array(status, ['SUBMITTED', 'APPROVED'])) {
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = status === 'APPROVED' ? '<i class="bi bi-check-all"></i> Approved' : '<i class="bi bi-check2"></i> Submitted';
      }
      if (reopenBtn) reopenBtn.style.display = 'inline-flex';
    } else {
      if (submitBtn) {
        submitBtn.disabled = acts.length === 0;
        submitBtn.innerHTML = '<i class="bi bi-send-check-fill"></i> Submit Day\'s Work';
      }
      if (reopenBtn) reopenBtn.style.display = 'none';
    }

    // Review Callout
    const revAlert = document.getElementById('review-alert-box');
    if (reviews.length > 0) {
      const latest = reviews[0];
      if (latest.action === 'RETURNED' || latest.action === 'REJECTED') {
        revAlert.style.display = 'block';
        revAlert.className = `alert alert-${latest.action === 'RETURNED' ? 'warning' : 'danger'}`;
        revAlert.innerHTML = `
          <div style="font-weight:700;"><i class="bi bi-exclamation-octagon-fill"></i> Supervisor Review (${latest.action})</div>
          <div><b>Reviewer:</b> ${latest.reviewer_name} · <small>${latest.reviewed_at}</small></div>
          <div><b>Remarks:</b> ${latest.remarks || 'No remarks provided.'}</div>
        `;
      } else {
        revAlert.style.display = 'none';
      }
    } else {
      revAlert.style.display = 'none';
    }

    // Render Table
    const tbody = document.getElementById('my-activities-tbody');
    if (acts.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="8" style="text-align:center; padding:40px; color:#64748b;">
            <i class="bi bi-journal-plus" style="font-size:32px; color:#cbd5e1; display:block; margin-bottom:8px;"></i>
            No activities recorded for this date.<br>
            <button class="btn-team-primary" style="margin-top:12px;" id="btn-empty-log" type="button">
              <i class="bi bi-plus-circle"></i> Log Your First Activity
            </button>
          </td>
        </tr>
      `;
      document.getElementById('btn-empty-log')?.addEventListener('click', () => openActivityModal());
      return;
    }

    tbody.innerHTML = acts.map((a) => {
      const statusBadge = a.work_status === 'Completed' ? 'completed' : (a.work_status === 'In Progress' ? 'in-progress' : (a.work_status === 'Pending' ? 'pending' : 'on-hold'));
      const hours = (a.time_spent_minutes / 60).toFixed(2);
      return `
        <tr>
          <td><span style="font-weight:600; font-size:12px;">${a.start_time} - ${a.end_time}</span></td>
          <td><b>${a.time_spent_minutes}m</b> <span class="text-muted small">(${hours}h)</span></td>
          <td><span class="badge bg-light text-dark border">${a.category_name}</span></td>
          <td>
            <div style="font-weight:600; color:#0f172a;">${a.title}</div>
            ${a.description ? `<div style="font-size:12px; color:#64748b; margin-top:2px;">${a.description}</div>` : ''}
          </td>
          <td><span class="badge-status ${statusBadge}">${a.work_status}</span></td>
          <td>${a.related_issue_id ? `<code>${a.related_issue_id}</code>` : '<span class="text-muted">-</span>'}</td>
          <td><small class="text-muted">${a.remarks || '-'}</small></td>
          <td style="text-align:right;">
            <div class="btn-group btn-group-sm">
              <button class="btn btn-outline-primary btn-edit-act" data-id="${a.id}" title="Edit Activity">
                <i class="bi bi-pencil"></i>
              </button>
              <button class="btn btn-outline-danger btn-del-act" data-id="${a.id}" title="Delete Activity">
                <i class="bi bi-trash"></i>
              </button>
            </div>
          </td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('.btn-edit-act').forEach((btn) => {
      btn.addEventListener('click', () => openActivityModal(parseInt(btn.dataset.id, 10)));
    });

    tbody.querySelectorAll('.btn-del-act').forEach((btn) => {
      btn.addEventListener('click', () => deleteActivity(parseInt(btn.dataset.id, 10)));
    });
  }

  function in_array(val, arr) {
    return arr.includes(val);
  }

  function cleanupBackdrops() {
    document.querySelectorAll('.modal-backdrop, .app-modal-backdrop, #activity-modal-backdrop').forEach((el) => el.remove());
    document.body.classList.remove('modal-open');
    document.body.style.removeProperty('overflow');
    document.body.style.removeProperty('padding-right');
  }

  function openActivityModal(id = null) {
    cleanupBackdrops();
    const modalEl = document.getElementById('activityModal');
    if (!modalEl) {
      console.error('activityModal element not found');
      return;
    }

    const titleEl = document.getElementById('activityModalTitle');
    const form = document.getElementById('activity-form');
    if (form) form.reset();

    const selectedDate = document.getElementById('activity-selected-date')?.value || new Date().toISOString().substring(0, 10);
    const dateInput = document.getElementById('act-date');
    if (dateInput) dateInput.value = selectedDate;

    // Ensure category dropdown options are populated
    const sel = document.getElementById('act-category');
    if (sel && sel.options.length <= 1) {
      sel.innerHTML = '<option value="">-- Select Category --</option>' + (categoriesList.length ? categoriesList : DEFAULT_CATEGORIES).map((c) => `<option value="${c.id}">${c.category_name}</option>`).join('');
    }

    if (id) {
      const a = (dayData.activities || []).find((x) => x.id === id);
      if (!a) return;
      if (titleEl) titleEl.textContent = 'Edit Activity';
      document.getElementById('act-id').value = a.id;
      document.getElementById('act-date').value = a.activity_date;
      document.getElementById('act-category').value = a.category_id;
      document.getElementById('act-title').value = a.title;
      document.getElementById('act-start').value = a.start_time ? a.start_time.substring(0, 5) : '';
      document.getElementById('act-end').value = a.end_time ? a.end_time.substring(0, 5) : '';
      document.getElementById('act-work-status').value = a.work_status;
      document.getElementById('act-issue-id').value = a.related_issue_id || '';
      document.getElementById('act-desc').value = a.description || '';
      document.getElementById('act-remarks').value = a.remarks || '';
      calculateAutoTime();
    } else {
      if (titleEl) titleEl.textContent = 'Log Daily Activity';
      document.getElementById('act-id').value = '';
      document.getElementById('act-time-spent').value = '0 mins (0.0 hrs)';
      document.getElementById('act-work-status').value = 'Completed';
    }

    // Try Bootstrap modal getOrCreateInstance first
    let bsShown = false;
    if (typeof window.bootstrap !== 'undefined' && window.bootstrap.Modal) {
      try {
        const bsModal = window.bootstrap.Modal.getOrCreateInstance(modalEl);
        if (bsModal) {
          bsModal.show();
          bsShown = true;
        }
      } catch (e) {
        console.warn('Bootstrap modal show error:', e);
      }
    }

    if (!bsShown) {
      modalEl.style.display = 'block';
      modalEl.classList.add('show');
      modalEl.setAttribute('aria-modal', 'true');
      modalEl.removeAttribute('aria-hidden');

      let backdrop = document.getElementById('activity-modal-backdrop');
      if (!backdrop) {
        backdrop = document.createElement('div');
        backdrop.id = 'activity-modal-backdrop';
        backdrop.className = 'modal-backdrop fade show';
        document.body.appendChild(backdrop);
      }
      document.body.classList.add('modal-open');
    }
  }

  function closeActivityModal() {
    const modalEl = document.getElementById('activityModal');
    if (typeof window.bootstrap !== 'undefined' && window.bootstrap.Modal) {
      try {
        const bsModal = window.bootstrap.Modal.getInstance(modalEl);
        if (bsModal) bsModal.hide();
      } catch (e) {}
    }
    if (modalEl) {
      modalEl.style.display = 'none';
      modalEl.classList.remove('show');
      modalEl.setAttribute('aria-hidden', 'true');
      modalEl.removeAttribute('aria-modal');
    }
    cleanupBackdrops();
  }

  async function saveActivity() {
    const saveBtn = document.getElementById('btn-save-activity');
    const title = document.getElementById('act-title')?.value.trim();
    const categoryId = document.getElementById('act-category')?.value;
    const start = document.getElementById('act-start')?.value;
    const end = document.getElementById('act-end')?.value;

    if (!title || !categoryId || !start || !end) {
      showToast('Title, Category, Start Time and End Time are required.', 'warning');
      return;
    }

    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.innerHTML = '<i class="bi bi-hourglass-split"></i> Saving...';
    }

    const payload = {
      id: document.getElementById('act-id').value ? parseInt(document.getElementById('act-id').value, 10) : null,
      activity_date: document.getElementById('act-date').value,
      category_id: parseInt(categoryId, 10),
      title,
      start_time: start,
      end_time: end,
      work_status: document.getElementById('act-work-status').value,
      related_issue_id: document.getElementById('act-issue-id').value.trim() || null,
      description: document.getElementById('act-desc').value.trim(),
      remarks: document.getElementById('act-remarks').value.trim() || null,
    };

    try {
      const res = await TeamService.saveActivity(payload);
      showToast(res?.message || 'Activity logged successfully.', 'success');
      closeActivityModal();
      await loadDayActivities();
    } catch (err) {
      showToast('Error saving activity: ' + err.message, 'danger');
    } finally {
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.innerHTML = '<i class="bi bi-check-circle-fill"></i> Save Activity';
      }
    }
  }

  async function deleteActivity(id) {
    if (!confirm('Are you sure you want to delete this activity record?')) return;
    try {
      await TeamService.deleteActivity(id);
      showToast('Activity deleted.', 'success');
      await loadDayActivities();
    } catch (err) {
      showToast('Error deleting activity: ' + err.message, 'danger');
    }
  }

  async function submitDay() {
    const date = document.getElementById('activity-selected-date').value;
    if (!confirm(`Are you ready to submit your activities for ${date}? Submitted records will be locked for supervisor review.`)) return;

    try {
      const res = await TeamService.submitDay(date);
      showToast(res.message || 'Day submitted successfully.', 'success');
      await loadDayActivities();
    } catch (err) {
      showToast('Submission failed: ' + err.message, 'danger');
    }
  }

  async function reopenDay() {
    const date = document.getElementById('activity-selected-date').value;
    if (!confirm(`Reopen activities for ${date}? The day status will revert to Draft so you can add or edit activities.`)) return;

    try {
      const res = await TeamService.reopenDay(date);
      showToast(res.message || 'Day reopened successfully.', 'success');
      await loadDayActivities();
    } catch (err) {
      showToast('Reopening failed: ' + err.message, 'danger');
    }
  }

  // Event wiring
  document.getElementById('act-start')?.addEventListener('input', calculateAutoTime);
  document.getElementById('act-end')?.addEventListener('input', calculateAutoTime);
  document.getElementById('btn-open-add-activity')?.addEventListener('click', (e) => {
    e.preventDefault();
    openActivityModal();
  });
  document.getElementById('btn-save-activity')?.addEventListener('click', saveActivity);
  document.getElementById('btn-submit-day')?.addEventListener('click', submitDay);
  document.getElementById('btn-reopen-day')?.addEventListener('click', reopenDay);
  document.getElementById('activity-selected-date')?.addEventListener('change', loadDayActivities);

  document.getElementById('activity-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    saveActivity();
  });

  const modalEl = document.getElementById('activityModal');
  if (modalEl) {
    modalEl.addEventListener('click', (e) => {
      if (e.target === modalEl) closeActivityModal();
    });
    modalEl.addEventListener('hidden.bs.modal', closeActivityModal);
  }

  document.querySelectorAll('#activityModal [data-bs-dismiss="modal"]').forEach((btn) => {
    btn.addEventListener('click', closeActivityModal);
  });

  await loadCategories();
  await loadDayActivities();
}

