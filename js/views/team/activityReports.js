// ==============================================================================
// eSwathu Team Management - Activity Reports View
// Spec Section 11 & 12: 11 distinct report types, dynamic date windowing,
// compliance matrix, and multi-sheet Excel, PDF, and CSV downloads.
// ==============================================================================

import { TeamService } from '../../team/teamService.js?v=20261107a';
import { ReportGenerator } from '../../team/reportGenerator.js?v=20261107a';
import { showToast } from '../../components/toast.js?v=20260917a';
import { getState } from '../../state.js?v=20260917a';

export async function renderActivityReportsView(root) {
  const state = getState();
  const isAdminOrLeader = !state.session || ['SUPER_ADMIN', 'ADMIN', 'TEAM_LEADER'].includes(state.session.role);

  const now = new Date();
  const firstDayOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().substring(0, 10);
  const todayStr = now.toISOString().substring(0, 10);

  root.innerHTML = `
    <div class="team-container">
      <div class="team-header-row">
        <div>
          <h1>Activity & Performance Reports</h1>
          <p>Generate, analyze, and download executive summaries, member audit logs, and compliance records.</p>
        </div>
        <div class="team-actions">
          <button class="btn-team-secondary" id="btn-rep-excel">
            <i class="bi bi-file-earmark-excel-fill text-success"></i> Download Excel (.xlsx)
          </button>
          <button class="btn-team-secondary" id="btn-rep-pdf">
            <i class="bi bi-file-earmark-pdf-fill text-danger"></i> Download PDF
          </button>
          <button class="btn-team-secondary" id="btn-rep-csv">
            <i class="bi bi-file-earmark-text-fill text-primary"></i> Download CSV
          </button>
        </div>
      </div>

      <!-- Report Type Selector & Filters -->
      <div class="team-filter-bar">
        <div class="team-filter-group" style="min-width:220px;">
          <label>Report Format / Type</label>
          <select id="rep-type-select">
            <option value="custom">4. Custom Date Range Report</option>
            <option value="daily">1. Daily Activity Report</option>
            <option value="weekly">2. Weekly Activity Report</option>
            <option value="monthly">3. Monthly Activity Report</option>
            <option value="individual">5. Individual Member Report</option>
            <option value="consolidated">6. Consolidated Team Report</option>
            <option value="category">7. Category-wise Report</option>
            <option value="completed">8. Completed Activities Report</option>
            <option value="pending">9. Pending Activities Report</option>
            <option value="hours">10. Working Hours Report</option>
            <option value="compliance">11. Daily Submission Compliance Report</option>
          </select>
        </div>

        <div class="team-filter-group">
          <label>Start Date</label>
          <input type="date" id="rep-start-date" value="${firstDayOfMonth}">
        </div>

        <div class="team-filter-group">
          <label>End Date</label>
          <input type="date" id="rep-end-date" value="${todayStr}">
        </div>

        ${isAdminOrLeader ? `
          <div class="team-filter-group">
            <label>Team Member</label>
            <select id="rep-member-select">
              <option value="">All Members</option>
            </select>
          </div>
        ` : ''}

        <div class="team-filter-group">
          <label>Category</label>
          <select id="rep-category-select">
            <option value="">All Categories</option>
          </select>
        </div>

        <div class="team-filter-group">
          <label>Work Status</label>
          <select id="rep-work-status">
            <option value="">All Statuses</option>
            <option value="Completed">Completed</option>
            <option value="In Progress">In Progress</option>
            <option value="Pending">Pending</option>
            <option value="On Hold">On Hold</option>
          </select>
        </div>

        <div style="align-self:flex-end; padding-bottom:2px;">
          <button class="btn-team-primary" id="btn-generate-report">
            <i class="bi bi-play-fill"></i> Generate Report
          </button>
        </div>
      </div>

      <!-- Report Output Display Card -->
      <div class="team-card">
        <div class="team-card-header">
          <div class="team-card-title"><i class="bi bi-file-earmark-bar-graph text-primary"></i> <span id="rep-result-title">Report Results</span></div>
          <div class="small text-muted" id="rep-period-subtitle"></div>
        </div>
        <div class="team-card-body" id="rep-results-container">
          <div style="text-align:center; padding:40px; color:#64748b;">
            <i class="bi bi-hourglass-split"></i> Click "Generate Report" to fetch data...
          </div>
        </div>
      </div>
    </div>
  `;

  let currentReportData = null;

  async function loadDropdowns() {
    try {
      const [catsRes, memsRes] = await Promise.all([
        TeamService.getCategories(false),
        isAdminOrLeader ? TeamService.getMembers(true) : Promise.resolve({ members: [] }),
      ]);

      const catSel = document.getElementById('rep-category-select');
      const cats = catsRes?.categories || catsRes?.data?.categories || [];
      if (catSel) {
        cats.forEach((c) => {
          catSel.innerHTML += `<option value="${c.id}">${c.category_name}</option>`;
        });
      }

      const memSel = document.getElementById('rep-member-select');
      const mems = memsRes?.members || memsRes?.data?.members || [];
      if (memSel && mems.length > 0) {
        mems.forEach((m) => {
          memSel.innerHTML += `<option value="${m.id}">${m.member_name} (${m.login_id})</option>`;
        });
      }
    } catch (err) {
      console.warn('Error loading report dropdowns:', err);
    }
  }

  async function generate() {
    const rType = document.getElementById('rep-type-select').value;
    const sDate = document.getElementById('rep-start-date').value;
    const eDate = document.getElementById('rep-end-date').value;
    const mid = document.getElementById('rep-member-select')?.value || '';
    const cid = document.getElementById('rep-category-select').value;
    const ws = document.getElementById('rep-work-status').value;

    const container = document.getElementById('rep-results-container');
    container.innerHTML = '<div style="text-align:center; padding:40px; color:#64748b;"><i class="bi bi-hourglass-split"></i> Generating report data...</div>';

    try {
      const res = await TeamService.getReportData(rType, {
        start_date: sDate,
        end_date: eDate,
        member_id: mid,
        category_id: cid,
        work_status: ws,
      });

      currentReportData = res;
      document.getElementById('rep-period-subtitle').textContent = `Period: ${res.start_date} to ${res.end_date}`;

      if (rType === 'compliance') {
        renderComplianceView(res);
      } else {
        renderStandardReportView(res);
      }
    } catch (err) {
      showToast('Error generating report: ' + err.message, 'danger');
      container.innerHTML = `<div style="text-align:center; padding:40px; color:#ef4444;"><i class="bi bi-exclamation-triangle"></i> Failed to generate report: ${err.message}</div>`;
    }
  }

  function renderStandardReportView(data) {
    const container = document.getElementById('rep-results-container');
    const s = data.summary || {};
    const mems = data.member_summary || [];
    const cats = data.category_summary || [];
    const acts = data.detailed_activities || [];

    container.innerHTML = `
      <!-- Executive Summary Snapshot -->
      <div class="team-kpi-grid" style="margin-bottom:24px;">
        <div class="team-kpi-card kpi-blue">
          <div class="team-kpi-val">${s.total_members || 0}</div>
          <div class="team-kpi-label">Active Members</div>
        </div>
        <div class="team-kpi-card kpi-purple">
          <div class="team-kpi-val">${s.total_activities || 0}</div>
          <div class="team-kpi-label">Total Activities</div>
        </div>
        <div class="team-kpi-card kpi-green">
          <div class="team-kpi-val">${s.completed_activities || 0}</div>
          <div class="team-kpi-label">Completed Tasks</div>
        </div>
        <div class="team-kpi-card kpi-blue">
          <div class="team-kpi-val">${s.in_progress || 0}</div>
          <div class="team-kpi-label">In Progress</div>
        </div>
        <div class="team-kpi-card kpi-amber">
          <div class="team-kpi-val">${s.pending_activities || 0}</div>
          <div class="team-kpi-label">Pending</div>
        </div>
        <div class="team-kpi-card kpi-blue">
          <div class="team-kpi-val">${s.total_hours || 0}h</div>
          <div class="team-kpi-label">Total Recorded Hours</div>
        </div>
      </div>

      <!-- Member & Category Summaries -->
      <div class="row g-4 mb-4">
        <div class="col-lg-6">
          <h5 style="font-size:14px; font-weight:700; margin-bottom:10px;">Member Performance Breakdown</h5>
          <div class="table-responsive" style="max-height:260px; overflow-y:auto; border:1px solid #e2e8f0; border-radius:6px;">
            <table class="team-table">
              <thead><tr><th>Member</th><th>Activities</th><th>Hours</th><th>Completed</th></tr></thead>
              <tbody>
                ${mems.map((m) => `<tr><td><b>${m.member_name}</b></td><td>${m.activity_count}</td><td>${m.total_hours}h</td><td><span class="badge bg-success">${m.completed_count}</span></td></tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="col-lg-6">
          <h5 style="font-size:14px; font-weight:700; margin-bottom:10px;">Category Allocation Breakdown</h5>
          <div class="table-responsive" style="max-height:260px; overflow-y:auto; border:1px solid #e2e8f0; border-radius:6px;">
            <table class="team-table">
              <thead><tr><th>Category</th><th>Activities</th><th>Hours</th><th>Completed</th></tr></thead>
              <tbody>
                ${cats.map((c) => `<tr><td><b>${c.category_name}</b></td><td>${c.activity_count}</td><td>${c.total_hours}h</td><td><span class="badge bg-success">${c.completed_count}</span></td></tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <!-- Detailed Activities Table -->
      <h5 style="font-size:14px; font-weight:700; margin-bottom:10px;">Detailed Activity Records (${acts.length} records)</h5>
      <div class="table-responsive" style="border:1px solid #e2e8f0; border-radius:6px;">
        <table class="team-table">
          <thead>
            <tr><th>Date</th><th>Member</th><th>Category</th><th>Title</th><th>Time</th><th>Status</th><th>Issue</th></tr>
          </thead>
          <tbody>
            ${acts.slice(0, 200).map((a) => {
              const bClass = a.work_status === 'Completed' ? 'completed' : (a.work_status === 'In Progress' ? 'in-progress' : 'pending');
              return `
                <tr>
                  <td>${a.activity_date}</td>
                  <td>${a.member_name}</td>
                  <td><span class="badge bg-light text-dark border">${a.category_name}</span></td>
                  <td><b>${a.title}</b>${a.description ? `<br><small class="text-muted">${a.description.substring(0, 80)}</small>` : ''}</td>
                  <td>${a.start_time} - ${a.end_time} (${a.time_spent_hours}h)</td>
                  <td><span class="badge-status ${bClass}">${a.work_status}</span></td>
                  <td>${a.related_issue_id || '-'}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
      ${acts.length > 200 ? `<div class="small text-muted mt-2">Showing first 200 of ${acts.length} records. Download Excel for complete dataset.</div>` : ''}
    `;
  }

  function renderComplianceView(data) {
    const container = document.getElementById('rep-results-container');
    const comp = data.compliance || [];
    const dates = data.dates || [];

    container.innerHTML = `
      <div class="table-responsive" style="border:1px solid #e2e8f0; border-radius:6px;">
        <table class="team-table" style="font-size:12px;">
          <thead>
            <tr>
              <th>Member Name</th>
              <th>Designation</th>
              <th>Compliance %</th>
              <th>Expected</th>
              <th>Submitted</th>
              <th>Approved</th>
              <th>Missing</th>
              ${dates.slice(-14).map((d) => `<th style="text-align:center; min-width:45px;">${d.date.substring(5)}<br><small>${d.day_name}</small></th>`).join('')}
            </tr>
          </thead>
          <tbody>
            ${comp.map((m) => {
              const compClass = m.compliance_pct >= 90 ? 'bg-success' : (m.compliance_pct >= 75 ? 'bg-warning text-dark' : 'bg-danger');
              const dayCells = dates.slice(-14).map((d) => {
                const rec = m.day_records[d.date];
                if (!d.is_working_day) return '<td style="background:#f8fafc; text-align:center; color:#cbd5e1;">-</td>';
                if (d.is_holiday) return '<td style="background:#fef2f2; text-align:center; color:#ef4444;">🎉</td>';
                if (!d.is_past) return '<td style="text-align:center; color:#cbd5e1;">·</td>';
                if (rec.is_missing) return '<td style="background:#fee2e2; text-align:center; color:#b91c1c; font-weight:700;">✗</td>';
                return `<td style="background:#dcfce7; text-align:center; color:#15803d; font-weight:700;">✓</td>`;
              }).join('');

              return `
                <tr>
                  <td><b>${m.member_name}</b></td>
                  <td>${m.designation || '-'}</td>
                  <td><span class="badge ${compClass}">${m.compliance_pct}%</span></td>
                  <td>${m.expected_days}</td>
                  <td>${m.submitted_days}</td>
                  <td>${m.approved_days}</td>
                  <td>${m.missing_days > 0 ? `<b style="color:#ef4444;">${m.missing_days}</b>` : '0'}</td>
                  ${dayCells}
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function handleExportExcel() {
    if (!currentReportData) {
      showToast('Please generate a report first.', 'warning');
      return;
    }
    ReportGenerator.exportToExcel(currentReportData, 'eSwathu_Report');
  }

  function handleExportPdf() {
    if (!currentReportData) {
      showToast('Please generate a report first.', 'warning');
      return;
    }
    ReportGenerator.exportToPdf(currentReportData);
  }

  function handleExportCsv() {
    if (!currentReportData) {
      showToast('Please generate a report first.', 'warning');
      return;
    }
    ReportGenerator.exportToCsv(currentReportData, 'eSwathu_Report');
  }

  document.getElementById('btn-generate-report')?.addEventListener('click', generate);
  document.getElementById('btn-rep-excel')?.addEventListener('click', handleExportExcel);
  document.getElementById('btn-rep-pdf')?.addEventListener('click', handleExportPdf);
  document.getElementById('btn-rep-csv')?.addEventListener('click', handleExportCsv);

  await loadDropdowns();
  await generate();
}

