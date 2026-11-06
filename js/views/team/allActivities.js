// ==============================================================================
// eSwathu Team Management - All Team Activities Monitoring & Review
// Spec Section 8 & 9: Centralized activity monitoring table, comprehensive
// multi-dimension filtering, pagination, Excel/CSV export, and Leader review actions.
// ==============================================================================

import { TeamService } from '../../team/teamService.js?v=20261107a';
import { ReportGenerator } from '../../team/reportGenerator.js?v=20261107a';
import { showToast } from '../../components/toast.js?v=20260917a';
import { getState } from '../../state.js?v=20260917a';

export async function renderAllActivitiesView(root) {
  const state = getState();
  const isAdminOrLeader = !state.session || ['SUPER_ADMIN', 'ADMIN', 'TEAM_LEADER'].includes(state.session.role);

  // Default date window: First day of current month to today
  const now = new Date();
  const firstDayOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().substring(0, 10);
  const todayStr = now.toISOString().substring(0, 10);

  root.innerHTML = `
    <div class="team-container">
      <div class="team-header-row">
        <div>
          <h1>All Team Activities</h1>
          <p>Supervise team performance, inspect detailed daily tasks, and conduct supervisor reviews.</p>
        </div>
        <div class="team-actions">
          <button class="btn-team-secondary" id="btn-export-excel">
            <i class="bi bi-file-earmark-excel-fill text-success"></i> Export Excel
          </button>
          <button class="btn-team-secondary" id="btn-export-csv">
            <i class="bi bi-file-earmark-text-fill text-primary"></i> Export CSV
          </button>
        </div>
      </div>

      <!-- Filters Bar -->
      <div class="team-filter-bar">
        <div class="team-filter-group">
          <label>From Date</label>
          <input type="date" id="filter-from-date" value="${firstDayOfMonth}">
        </div>
        <div class="team-filter-group">
          <label>To Date</label>
          <input type="date" id="filter-to-date" value="${todayStr}">
        </div>
        ${isAdminOrLeader ? `
          <div class="team-filter-group">
            <label>Team Member</label>
            <select id="filter-member">
              <option value="">All Members</option>
            </select>
          </div>
        ` : ''}
        <div class="team-filter-group">
          <label>Work Category</label>
          <select id="filter-category">
            <option value="">All Categories</option>
          </select>
        </div>
        <div class="team-filter-group">
          <label>Work Status</label>
          <select id="filter-work-status">
            <option value="">All Work Statuses</option>
            <option value="Completed">Completed</option>
            <option value="In Progress">In Progress</option>
            <option value="Pending">Pending</option>
            <option value="On Hold">On Hold</option>
          </select>
        </div>
        <div class="team-filter-group">
          <label>Submission</label>
          <select id="filter-sub-status">
            <option value="">All Submissions</option>
            <option value="SUBMITTED">Submitted (Pending Review)</option>
            <option value="APPROVED">Approved</option>
            <option value="DRAFT">Draft</option>
            <option value="REJECTED">Rejected</option>
          </select>
        </div>
        <div class="team-filter-group" style="flex:1; min-width:180px;">
          <label>Keyword Search</label>
          <input type="text" id="filter-search" placeholder="Search title, issue ID, notes...">
        </div>
        <div style="align-self:flex-end; padding-bottom:2px;">
          <button class="btn-team-primary" id="btn-apply-filters">
            <i class="bi bi-funnel-fill"></i> Filter
          </button>
        </div>
      </div>

      <!-- Table Card -->
      <div class="team-card">
        <div class="team-card-header">
          <div class="team-card-title"><i class="bi bi-table text-primary"></i> Activity Records</div>
          <div class="small text-muted" id="activity-records-count">Showing 0 records</div>
        </div>
        <div class="team-card-body" style="padding:0;">
          <div class="table-responsive">
            <table class="team-table" id="all-activities-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Member</th>
                  <th>Category</th>
                  <th>Activity Title & Details</th>
                  <th>Time Spent</th>
                  <th>Work Status</th>
                  <th>Submission</th>
                  <th>Issue ID</th>
                  <th style="text-align:right;">Actions</th>
                </tr>
              </thead>
              <tbody id="all-activities-tbody">
                <tr><td colspan="9" style="text-align:center; padding:30px; color:#64748b;"><i class="bi bi-hourglass-split"></i> Loading activities...</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>

    <!-- Review Modal -->
    <div class="modal fade" id="reviewModal" tabindex="-1" aria-hidden="true">
      <div class="modal-dialog modal-dialog-centered">
        <div class="modal-content">
          <div class="modal-header">
            <h5 class="modal-title" id="reviewModalTitle">Review Daily Submission</h5>
            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
          </div>
          <div class="modal-body">
            <input type="hidden" id="rev-submission-id">
            <p id="rev-summary-p" class="small text-muted"></p>
            <div class="mb-3">
              <label class="form-label fw-bold">Review Decision *</label>
              <select class="form-select" id="rev-action-select" required>
                <option value="APPROVED">Approve Submission</option>
                <option value="RETURNED">Return for Correction (Set to Draft)</option>
                <option value="REJECTED">Reject Submission</option>
              </select>
            </div>
            <div class="mb-3">
              <label class="form-label fw-bold">Supervisor Remarks</label>
              <textarea class="form-control" id="rev-remarks" rows="3" placeholder="Enter comments or instructions for the team member..."></textarea>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Cancel</button>
            <button type="button" class="btn btn-primary" id="btn-submit-review">Confirm Review</button>
          </div>
        </div>
      </div>
    </div>
  `;

  let currentRecords = [];
  let reviewModalInstance = null;

  async function loadDropdowns() {
    try {
      const [catsRes, memsRes] = await Promise.all([
        TeamService.getCategories(false),
        isAdminOrLeader ? TeamService.getMembers(true) : Promise.resolve({ members: [] }),
      ]);

      const catSel = document.getElementById('filter-category');
      if (catSel) {
        const cats = catsRes?.categories || catsRes?.data?.categories || [];
        cats.forEach((c) => {
          catSel.innerHTML += `<option value="${c.id}">${c.category_name}</option>`;
        });
      }

      const memSel = document.getElementById('filter-member');
      const mems = memsRes?.members || memsRes?.data?.members || [];
      if (memSel && mems.length > 0) {
        mems.forEach((m) => {
          memSel.innerHTML += `<option value="${m.id}">${m.member_name} (${m.login_id})</option>`;
        });
      }
    } catch (err) {
      console.warn('Dropdown loading error:', err);
    }
  }

  async function fetchActivities() {
    const tbody = document.getElementById('all-activities-tbody');
    tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding:30px; color:#64748b;"><i class="bi bi-hourglass-split"></i> Filtering activities...</td></tr>`;

    const params = {
      from: document.getElementById('filter-from-date').value,
      to: document.getElementById('filter-to-date').value,
      member_id: document.getElementById('filter-member')?.value || '',
      category_id: document.getElementById('filter-category').value,
      status: document.getElementById('filter-work-status').value,
      submission_status: document.getElementById('filter-sub-status').value,
      search: document.getElementById('filter-search').value.trim(),
      limit: 300,
    };

    try {
      const res = await TeamService.getFilteredActivities(params);
      currentRecords = res.rows || [];
      document.getElementById('activity-records-count').textContent = `Showing ${currentRecords.length} of ${res.total || currentRecords.length} records`;
      renderTable();
    } catch (err) {
      showToast('Error loading team activities: ' + err.message, 'danger');
      tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding:30px; color:#ef4444;"><i class="bi bi-exclamation-triangle"></i> Failed: ${err.message}</td></tr>`;
    }
  }

  function renderTable() {
    const tbody = document.getElementById('all-activities-tbody');
    if (!tbody) return;

    if (currentRecords.length === 0) {
      tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding:40px; color:#64748b;"><i class="bi bi-inbox" style="font-size:28px; display:block; margin-bottom:8px;"></i> No activities found matching the selected filter criteria.</td></tr>`;
      return;
    }

    tbody.innerHTML = currentRecords.map((a) => {
      const statusBadge = a.work_status === 'Completed' ? 'completed' : (a.work_status === 'In Progress' ? 'in-progress' : (a.work_status === 'Pending' ? 'pending' : 'on-hold'));
      const hours = (a.time_spent_minutes / 60).toFixed(2);
      const isSubPendingReview = a.submission_status === 'SUBMITTED' && isAdminOrLeader;

      return `
        <tr>
          <td><span style="font-weight:600; font-size:12px;">${a.activity_date}</span></td>
          <td>
            <div style="font-weight:600; color:#0f172a;">${a.member_name}</div>
            <small class="text-muted">${a.designation || a.login_id}</small>
          </td>
          <td><span class="badge bg-light text-dark border">${a.category_name}</span></td>
          <td>
            <div style="font-weight:600; color:#0f172a;">${a.title}</div>
            ${a.description ? `<div style="font-size:12px; color:#64748b;">${a.description}</div>` : ''}
          </td>
          <td>
            <span style="font-weight:600;">${hours} hrs</span>
            <div class="small text-muted">${a.start_time} - ${a.end_time}</div>
          </td>
          <td><span class="badge-status ${statusBadge}">${a.work_status}</span></td>
          <td><span class="badge-sub ${a.submission_status}">${a.submission_status}</span></td>
          <td>${a.related_issue_id ? `<code>${a.related_issue_id}</code>` : '<span class="text-muted">-</span>'}</td>
          <td style="text-align:right;">
            ${isSubPendingReview ? `
              <button class="btn btn-sm btn-outline-primary btn-review-sub" data-sid="${a.submission_id}" data-member="${a.member_name}" data-date="${a.activity_date}" title="Review Submission">
                <i class="bi bi-shield-check"></i> Review
              </button>
            ` : ''}
          </td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('.btn-review-sub').forEach((btn) => {
      btn.addEventListener('click', () => openReviewModal(parseInt(btn.dataset.sid, 10), btn.dataset.member, btn.dataset.date));
    });
  }

  function openReviewModal(submissionId, memberName, date) {
    const modalEl = document.getElementById('reviewModal');
    if (!reviewModalInstance) reviewModalInstance = new bootstrap.Modal(modalEl);

    document.getElementById('rev-submission-id').value = submissionId;
    document.getElementById('rev-summary-p').textContent = `Reviewing submission for ${memberName} on ${date}.`;
    document.getElementById('rev-action-select').value = 'APPROVED';
    document.getElementById('rev-remarks').value = '';
    reviewModalInstance.show();
  }

  async function submitReview() {
    const sid = parseInt(document.getElementById('rev-submission-id').value, 10);
    const action = document.getElementById('rev-action-select').value;
    const remarks = document.getElementById('rev-remarks').value.trim();

    try {
      await TeamService.reviewSubmission(sid, action, remarks);
      showToast(`Submission has been marked ${action}.`, 'success');
      reviewModalInstance.hide();
      await fetchActivities();
    } catch (err) {
      showToast('Review action failed: ' + err.message, 'danger');
    }
  }

  function exportExcel() {
    const startDate = document.getElementById('filter-from-date').value;
    const endDate = document.getElementById('filter-to-date').value;
    const exportPayload = {
      start_date: startDate,
      end_date: endDate,
      summary: {
        total_activities: currentRecords.length,
        total_members: new Set(currentRecords.map((r) => r.member_id)).size,
        total_hours: currentRecords.reduce((acc, r) => acc + (r.time_spent_minutes || 0) / 60, 0).toFixed(2),
        completed_activities: currentRecords.filter((r) => r.work_status === 'Completed').length,
        in_progress: currentRecords.filter((r) => r.work_status === 'In Progress').length,
        pending_activities: currentRecords.filter((r) => r.work_status === 'Pending').length,
      },
      detailed_activities: currentRecords,
    };
    ReportGenerator.exportToExcel(exportPayload, 'eSwathu_All_Activities');
  }

  function exportCsv() {
    const startDate = document.getElementById('filter-from-date').value;
    const endDate = document.getElementById('filter-to-date').value;
    ReportGenerator.exportToCsv({ detailed_activities: currentRecords, start_date: startDate, end_date: endDate });
  }

  document.getElementById('btn-apply-filters')?.addEventListener('click', fetchActivities);
  document.getElementById('btn-submit-review')?.addEventListener('click', submitReview);
  document.getElementById('btn-export-excel')?.addEventListener('click', exportExcel);
  document.getElementById('btn-export-csv')?.addEventListener('click', exportCsv);

  await loadDropdowns();
  await fetchActivities();
}

