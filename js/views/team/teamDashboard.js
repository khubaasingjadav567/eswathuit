// ==============================================================================
// eSwathu Team Management - Team Performance Dashboard View
// Spec Section 7: Comprehensive KPI metrics, trend charts, member-wise
// comparison, category distribution, awaiting reviews, and compliance missing list.
// ==============================================================================

import { TeamService } from '../../team/teamService.js?v=20261107a';
import { showToast } from '../../components/toast.js?v=20260917a';
import { getState } from '../../state.js?v=20260917a';

export async function renderTeamDashboardView(root) {
  const state = getState();
  const isAdminOrLeader = !state.session || ['SUPER_ADMIN', 'ADMIN', 'TEAM_LEADER'].includes(state.session.role);

  const now = new Date();
  const firstDayOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().substring(0, 10);
  const todayStr = now.toISOString().substring(0, 10);

  root.innerHTML = `
    <div class="team-container">
      <div class="team-header-row">
        <div>
          <h1>Team Performance Dashboard</h1>
          <p>Real-time analytics on daily operations, technical resolutions, and member work output.</p>
        </div>
        <div class="team-actions">
          <div style="display:flex; align-items:center; gap:8px;">
            <label class="small text-muted fw-bold">From:</label>
            <input type="date" id="dash-from-date" value="${firstDayOfMonth}" class="form-control form-control-sm" style="width:140px;">
            <label class="small text-muted fw-bold">To:</label>
            <input type="date" id="dash-to-date" value="${todayStr}" class="form-control form-control-sm" style="width:140px;">
          </div>
          ${isAdminOrLeader ? `
            <select id="dash-member-filter" class="form-select form-select-sm" style="width:180px;">
              <option value="">All Team Members</option>
            </select>
          ` : ''}
          <button class="btn-team-primary" id="btn-refresh-dash">
            <i class="bi bi-arrow-clockwise"></i> Refresh
          </button>
        </div>
      </div>

      <!-- KPI Cards Grid -->
      <div class="team-kpi-grid">
        <div class="team-kpi-card kpi-blue" data-route="#/team/members">
          <div class="team-kpi-icon blue"><i class="bi bi-people-fill"></i></div>
          <div class="team-kpi-val" id="kpi-total-members">-</div>
          <div class="team-kpi-label">Active / Total Members</div>
        </div>

        <div class="team-kpi-card kpi-purple" data-route="#/team/all-activities?from=${todayStr}&to=${todayStr}">
          <div class="team-kpi-icon purple"><i class="bi bi-calendar-check-fill"></i></div>
          <div class="team-kpi-val" id="kpi-today-acts">-</div>
          <div class="team-kpi-label">Today's Activities</div>
        </div>

        <div class="team-kpi-card kpi-green" data-route="#/team/all-activities?status=Completed">
          <div class="team-kpi-icon green"><i class="bi bi-check-circle-fill"></i></div>
          <div class="team-kpi-val" id="kpi-completed-acts">-</div>
          <div class="team-kpi-label">Completed Tasks</div>
        </div>

        <div class="team-kpi-card kpi-blue" data-route="#/team/all-activities?status=In Progress">
          <div class="team-kpi-icon blue"><i class="bi bi-arrow-repeat"></i></div>
          <div class="team-kpi-val" id="kpi-inprogress-acts">-</div>
          <div class="team-kpi-label">In Progress</div>
        </div>

        <div class="team-kpi-card kpi-amber" data-route="#/team/all-activities?status=Pending">
          <div class="team-kpi-icon amber"><i class="bi bi-hourglass-top"></i></div>
          <div class="team-kpi-val" id="kpi-pending-acts">-</div>
          <div class="team-kpi-label">Pending / On Hold</div>
        </div>

        <div class="team-kpi-card kpi-blue" data-route="#/team/reports?report_type=hours">
          <div class="team-kpi-icon blue"><i class="bi bi-clock-history"></i></div>
          <div class="team-kpi-val" id="kpi-total-hours">-</div>
          <div class="team-kpi-label">Total Recorded Hours</div>
        </div>

        <div class="team-kpi-card kpi-rose" data-route="#/team/all-activities?submission_status=SUBMITTED">
          <div class="team-kpi-icon rose"><i class="bi bi-shield-exclamation"></i></div>
          <div class="team-kpi-val" id="kpi-pending-reviews">-</div>
          <div class="team-kpi-label">Awaiting Review</div>
        </div>
      </div>

      <!-- Charts Row -->
      <div class="row g-4 mb-4">
        <div class="col-lg-8">
          <div class="team-card h-100">
            <div class="team-card-header">
              <div class="team-card-title"><i class="bi bi-graph-up text-primary"></i> Daily Activity & Hours Trend</div>
            </div>
            <div class="team-card-body">
              <div style="height:280px; position:relative;">
                <canvas id="chart-daily-trend"></canvas>
              </div>
            </div>
          </div>
        </div>

        <div class="col-lg-4">
          <div class="team-card h-100">
            <div class="team-card-header">
              <div class="team-card-title"><i class="bi bi-pie-chart-fill text-primary"></i> Category Distribution</div>
            </div>
            <div class="team-card-body">
              <div style="height:280px; position:relative;">
                <canvas id="chart-category-dist"></canvas>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Member Comparison & Status Row -->
      <div class="row g-4 mb-4">
        <div class="col-lg-8">
          <div class="team-card h-100">
            <div class="team-card-header">
              <div class="team-card-title"><i class="bi bi-bar-chart-fill text-primary"></i> Member-wise Output Comparison</div>
            </div>
            <div class="team-card-body">
              <div style="height:280px; position:relative;">
                <canvas id="chart-member-comparison"></canvas>
              </div>
            </div>
          </div>
        </div>

        <div class="col-lg-4">
          <div class="team-card h-100">
            <div class="team-card-header">
              <div class="team-card-title"><i class="bi bi-pie-chart text-primary"></i> Work Status Split</div>
            </div>
            <div class="team-card-body">
              <div style="height:280px; position:relative;">
                <canvas id="chart-status-dist"></canvas>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Bottom Details: Awaiting Reviews & Missing Submissions -->
      <div class="row g-4">
        <div class="col-lg-6">
          <div class="team-card h-100">
            <div class="team-card-header">
              <div class="team-card-title"><i class="bi bi-shield-check text-warning"></i> Activities Awaiting Review</div>
              <a href="#/team/all-activities?submission_status=SUBMITTED" class="small text-primary text-decoration-none">View All</a>
            </div>
            <div class="team-card-body" style="padding:0;">
              <div class="table-responsive">
                <table class="team-table" id="table-awaiting-reviews">
                  <thead>
                    <tr><th>Date</th><th>Member</th><th>Activities</th><th>Hours</th><th style="text-align:right;">Action</th></tr>
                  </thead>
                  <tbody id="tbody-awaiting-reviews">
                    <tr><td colspan="5" style="text-align:center; padding:20px; color:#64748b;">Loading...</td></tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>

        <div class="col-lg-6">
          <div class="team-card h-100">
            <div class="team-card-header">
              <div class="team-card-title"><i class="bi bi-exclamation-triangle-fill text-danger"></i> Missing Submissions (Today)</div>
              <span class="badge bg-danger" id="badge-missing-count">0</span>
            </div>
            <div class="team-card-body" style="padding:0;">
              <div class="table-responsive">
                <table class="team-table" id="table-missing-submissions">
                  <thead>
                    <tr><th>Member Name</th><th>Login ID</th><th>Designation</th><th>Department</th></tr>
                  </thead>
                  <tbody id="tbody-missing-submissions">
                    <tr><td colspan="4" style="text-align:center; padding:20px; color:#64748b;">Loading...</td></tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  // Attach card click handlers
  root.querySelectorAll('.team-kpi-card[data-route]').forEach((card) => {
    card.addEventListener('click', () => {
      window.location.hash = card.dataset.route;
    });
  });

  let trendChartInstance = null;
  let catChartInstance = null;
  let memChartInstance = null;
  let statusChartInstance = null;

  async function loadDropdown() {
    if (!isAdminOrLeader) return;
    try {
      const res = await TeamService.getMembers(true);
      const sel = document.getElementById('dash-member-filter');
      const mems = res?.members || res?.data?.members || [];
      if (sel && mems.length > 0) {
        mems.forEach((m) => {
          sel.innerHTML += `<option value="${m.id}">${m.member_name}</option>`;
        });
      }
    } catch (err) {
      console.warn('Dashboard members dropdown load failed:', err);
    }
  }

  async function loadDashboard() {
    const params = {
      from: document.getElementById('dash-from-date').value,
      to: document.getElementById('dash-to-date').value,
      member_id: document.getElementById('dash-member-filter')?.value || '',
    };

    try {
      const res = await TeamService.getDashboardMetrics(params);
      renderKPIs(res);
      renderCharts(res);
      renderAwaitingReviews(res.awaiting_review || []);
      renderMissing(res.missing_submissions_today || []);
    } catch (err) {
      showToast('Error loading dashboard: ' + err.message, 'danger');
    }
  }

  function renderKPIs(data) {
    const mem = data.members || {};
    const kpi = data.kpis || {};

    document.getElementById('kpi-total-members').textContent = `${mem.active_members || 0} / ${mem.total_members || 0}`;
    document.getElementById('kpi-today-acts').textContent = kpi.today_activities || 0;
    document.getElementById('kpi-completed-acts').textContent = kpi.completed_activities || 0;
    document.getElementById('kpi-inprogress-acts').textContent = kpi.in_progress_activities || 0;
    document.getElementById('kpi-pending-acts').textContent = (kpi.pending_activities || 0) + (kpi.on_hold_activities || 0);
    document.getElementById('kpi-total-hours').textContent = `${kpi.total_recorded_hours || 0}h`;
    document.getElementById('kpi-pending-reviews').textContent = data.awaiting_review ? data.awaiting_review.length : 0;
  }

  function renderCharts(data) {
    if (typeof window.Chart === 'undefined') return;

    // 1. Daily Trend
    const dailyData = data.daily_trend || [];
    const trendCtx = document.getElementById('chart-daily-trend')?.getContext('2d');
    if (trendCtx) {
      if (trendChartInstance) trendChartInstance.destroy();
      trendChartInstance = new window.Chart(trendCtx, {
        type: 'line',
        data: {
          labels: dailyData.map((d) => d.activity_date),
          datasets: [
            {
              label: 'Activities',
              data: dailyData.map((d) => d.activity_count),
              borderColor: '#2563eb',
              backgroundColor: 'rgba(37, 99, 235, 0.1)',
              fill: true,
              tension: 0.3,
              yAxisID: 'y',
            },
            {
              label: 'Hours',
              data: dailyData.map((d) => d.total_hours),
              borderColor: '#10b981',
              backgroundColor: 'transparent',
              borderDash: [5, 5],
              tension: 0.3,
              yAxisID: 'y1',
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          scales: {
            y: { position: 'left', beginAtZero: true, title: { display: true, text: 'Activities' } },
            y1: { position: 'right', beginAtZero: true, grid: { drawOnChartArea: false }, title: { display: true, text: 'Hours' } },
          },
        },
      });
    }

    // 2. Category Distribution
    const catData = data.category_distribution || [];
    const catCtx = document.getElementById('chart-category-dist')?.getContext('2d');
    if (catCtx) {
      if (catChartInstance) catChartInstance.destroy();
      catChartInstance = new window.Chart(catCtx, {
        type: 'doughnut',
        data: {
          labels: catData.map((c) => c.category_name),
          datasets: [{
            data: catData.map((c) => c.count),
            backgroundColor: catData.map((c) => c.color_code || '#3b82f6'),
          }],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 10 } } } },
        },
      });
    }

    // 3. Member Comparison
    const memData = data.member_comparison || [];
    const memCtx = document.getElementById('chart-member-comparison')?.getContext('2d');
    if (memCtx) {
      if (memChartInstance) memChartInstance.destroy();
      memChartInstance = new window.Chart(memCtx, {
        type: 'bar',
        data: {
          labels: memData.map((m) => m.member_name),
          datasets: [
            { label: 'Completed', data: memData.map((m) => m.completed_count), backgroundColor: '#10b981' },
            { label: 'In Progress', data: memData.map((m) => m.in_progress_count), backgroundColor: '#3b82f6' },
            { label: 'Pending', data: memData.map((m) => m.pending_count), backgroundColor: '#f59e0b' },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          scales: { x: { stacked: true }, y: { stacked: true, beginAtZero: true } },
          plugins: { legend: { position: 'bottom' } },
        },
      });
    }

    // 4. Status Distribution
    const statusData = data.status_distribution || [];
    const statusCtx = document.getElementById('chart-status-dist')?.getContext('2d');
    if (statusCtx) {
      if (statusChartInstance) statusChartInstance.destroy();
      const statusColors = {
        Completed: '#10b981',
        'In Progress': '#3b82f6',
        Pending: '#f59e0b',
        'On Hold': '#94a3b8',
      };
      statusChartInstance = new window.Chart(statusCtx, {
        type: 'pie',
        data: {
          labels: statusData.map((s) => s.work_status),
          datasets: [{
            data: statusData.map((s) => s.count),
            backgroundColor: statusData.map((s) => statusColors[s.work_status] || '#cbd5e1'),
          }],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { position: 'bottom' } },
        },
      });
    }
  }

  function renderAwaitingReviews(list) {
    const tbody = document.getElementById('tbody-awaiting-reviews');
    if (!tbody) return;

    if (list.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; padding:20px; color:#10b981;"><i class="bi bi-check-circle"></i> All submissions have been reviewed!</td></tr>';
      return;
    }

    tbody.innerHTML = list.slice(0, 10).map((s) => `
      <tr>
        <td><b>${s.submission_date}</b></td>
        <td>${s.member_name}</td>
        <td><span class="badge bg-light text-dark border">${s.activity_count}</span></td>
        <td>${s.total_hours} hrs</td>
        <td style="text-align:right;">
          <a href="#/team/all-activities?from=${s.submission_date}&to=${s.submission_date}&member_id=${s.member_id}" class="btn btn-sm btn-outline-primary">
            Review
          </a>
        </td>
      </tr>
    `).join('');
  }

  function renderMissing(missing) {
    const tbody = document.getElementById('tbody-missing-submissions');
    const badge = document.getElementById('badge-missing-count');
    if (badge) badge.textContent = missing.length;
    if (!tbody) return;

    if (missing.length === 0) {
      tbody.innerHTML = '<tr><td colspan="4" style="text-align:center; padding:20px; color:#10b981;"><i class="bi bi-check-circle"></i> 100% submission compliance today!</td></tr>';
      return;
    }

    tbody.innerHTML = missing.map((m) => `
      <tr>
        <td><b>${m.member_name}</b></td>
        <td><code>${m.login_id}</code></td>
        <td>${m.designation || '-'}</td>
        <td>${m.department || '-'}</td>
      </tr>
    `).join('');
  }

  document.getElementById('btn-refresh-dash')?.addEventListener('click', loadDashboard);
  document.getElementById('dash-member-filter')?.addEventListener('change', loadDashboard);
  document.getElementById('dash-from-date')?.addEventListener('change', loadDashboard);
  document.getElementById('dash-to-date')?.addEventListener('change', loadDashboard);

  await loadDropdown();
  await loadDashboard();
}

