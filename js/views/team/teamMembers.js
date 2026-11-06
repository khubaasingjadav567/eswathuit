// ==============================================================================
// eSwathu Team Management - Team Members View
// Spec Section 4: Member directory, role management, activate/deactivate,
// and historical activity links.
// ==============================================================================

import { TeamService } from '../../team/teamService.js?v=20261107a';
import { showToast } from '../../components/toast.js?v=20260917a';
import { getState } from '../../state.js?v=20260917a';

export async function renderTeamMembersView(root) {
  root.innerHTML = `
    <div class="team-container">
      <div class="team-header-row">
        <div>
          <h1>Team Member Directory</h1>
          <p>Manage team members, designations, role assignments and reporting hierarchy.</p>
        </div>
        <div class="team-actions">
          <button class="btn-team-primary" id="btn-add-member">
            <i class="bi bi-person-plus-fill"></i> Add Team Member
          </button>
        </div>
      </div>

      <div class="team-card">
        <div class="team-card-header">
          <div class="team-card-title"><i class="bi bi-people-fill text-primary"></i> Team Members List</div>
          <div style="display:flex; gap:10px; align-items:center;">
            <input type="text" id="member-search" placeholder="Search members..." class="form-control form-control-sm" style="width:220px;">
            <select id="member-status-filter" class="form-select form-select-sm" style="width:140px;">
              <option value="all">All Statuses</option>
              <option value="1" selected>Active Only</option>
              <option value="0">Inactive Only</option>
            </select>
          </div>
        </div>
        <div class="team-card-body" style="padding:0;">
          <div class="table-responsive">
            <table class="team-table" id="team-members-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Member Name</th>
                  <th>Login ID</th>
                  <th>Role</th>
                  <th>Designation</th>
                  <th>Department</th>
                  <th>Status</th>
                  <th>Created</th>
                  <th style="text-align:right;">Actions</th>
                </tr>
              </thead>
              <tbody id="team-members-tbody">
                <tr><td colspan="9" style="text-align:center; padding:30px; color:#64748b;"><i class="bi bi-hourglass-split"></i> Loading team members...</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>

    <!-- Member Modal -->
    <div class="modal fade" id="memberModal" tabindex="-1" aria-hidden="true">
      <div class="modal-dialog modal-dialog-centered">
        <div class="modal-content">
          <div class="modal-header">
            <h5 class="modal-title" id="memberModalTitle">Add Team Member</h5>
            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
          </div>
          <div class="modal-body">
            <form id="member-form">
              <input type="hidden" id="mem-id">
              <div class="mb-3">
                <label class="form-label">Full Name *</label>
                <input type="text" class="form-control" id="mem-name" required placeholder="e.g. Anand Kumar">
              </div>
              <div class="mb-3">
                <label class="form-label">Login ID / Username *</label>
                <input type="text" class="form-control" id="mem-login" required placeholder="e.g. anand_k">
                <small class="text-muted">Must correspond to an existing system user login.</small>
              </div>
              <div class="row">
                <div class="col-md-6 mb-3">
                  <label class="form-label">Role *</label>
                  <select class="form-select" id="mem-role" required>
                    <option value="TEAM_MEMBER">Team Member</option>
                    <option value="TEAM_LEADER">Team Leader</option>
                    <option value="ADMIN">Administrator</option>
                    <option value="SUPER_ADMIN">Super Administrator</option>
                  </select>
                </div>
                <div class="col-md-6 mb-3">
                  <label class="form-label">Employee ID</label>
                  <input type="text" class="form-control" id="mem-empid" placeholder="e.g. EMP-1042">
                </div>
              </div>
              <div class="row">
                <div class="col-md-6 mb-3">
                  <label class="form-label">Designation</label>
                  <input type="text" class="form-control" id="mem-designation" placeholder="e.g. Technical Support Engineer">
                </div>
                <div class="col-md-6 mb-3">
                  <label class="form-label">Department / Team</label>
                  <input type="text" class="form-control" id="mem-department" placeholder="e.g. eSwathu PMU Support">
                </div>
              </div>
              <div class="row">
                <div class="col-md-6 mb-3">
                  <label class="form-label">Email</label>
                  <input type="email" class="form-control" id="mem-email" placeholder="name@domain.gov.in">
                </div>
                <div class="col-md-6 mb-3">
                  <label class="form-label">Phone</label>
                  <input type="text" class="form-control" id="mem-phone" placeholder="98XXXXXXXX">
                </div>
              </div>
              <div class="mb-3">
                <label class="form-label">Reports To (Team Leader)</label>
                <select class="form-select" id="mem-reports-to">
                  <option value="">-- None / Direct --</option>
                </select>
              </div>
              <div class="form-check form-switch mb-2">
                <input class="form-check-input" type="checkbox" id="mem-active" checked>
                <label class="form-check-label" for="mem-active">Account Active</label>
              </div>
            </form>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Cancel</button>
            <button type="button" class="btn btn-primary" id="btn-save-member">Save Member</button>
          </div>
        </div>
      </div>
    </div>
  `;

  let membersData = [];
  let modalInstance = null;

  async function load() {
    try {
      const statusVal = document.getElementById('member-status-filter').value;
      const res = await TeamService.getMembers(true);
      const raw = res?.members || res?.data?.members || [];
      membersData = raw.map((m) => ({
        ...m,
        is_active: m.status === 'ACTIVE' || m.is_active === 1 || m.is_active === true,
      }));
      populateLeadersSelect(membersData);
      renderTable();
    } catch (err) {
      showToast('Could not load team members: ' + err.message, 'danger');
      const tbody = document.getElementById('team-members-tbody');
      if (tbody) tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding:30px; color:#ef4444;"><i class="bi bi-exclamation-triangle"></i> Failed to load members: ${err.message}</td></tr>`;
    }
  }

  function populateLeadersSelect(members) {
    const sel = document.getElementById('mem-reports-to');
    if (!sel) return;
    sel.innerHTML = '<option value="">-- None / Direct --</option>';
    members.filter((m) => m.is_active && in_array(m.role, ['SUPER_ADMIN', 'ADMIN', 'TEAM_LEADER'])).forEach((m) => {
      sel.innerHTML += `<option value="${m.id}">${m.member_name} (${m.role})</option>`;
    });
  }

  function in_array(val, arr) {
    return arr.includes(val);
  }

  function renderTable() {
    const tbody = document.getElementById('team-members-tbody');
    if (!tbody) return;

    const query = (document.getElementById('member-search')?.value || '').toLowerCase().trim();
    const statusVal = document.getElementById('member-status-filter')?.value || '1';

    let filtered = membersData.filter((m) => {
      if (statusVal === '1' && !m.is_active) return false;
      if (statusVal === '0' && m.is_active) return false;
      if (query) {
        const text = `${m.member_name} ${m.login_id} ${m.designation || ''} ${m.department || ''} ${m.role}`.toLowerCase();
        if (!text.includes(query)) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding:30px; color:#64748b;"><i class="bi bi-info-circle"></i> No team members found matching your search.</td></tr>`;
      return;
    }

    tbody.innerHTML = filtered.map((m) => {
      const roleBadge = m.role === 'SUPER_ADMIN' ? 'bg-danger' : (m.role === 'ADMIN' ? 'bg-primary' : (m.role === 'TEAM_LEADER' ? 'bg-info text-dark' : 'bg-secondary'));
      const statusBadge = m.is_active ? '<span class="badge bg-success">Active</span>' : '<span class="badge bg-secondary">Inactive</span>';
      return `
        <tr>
          <td><span class="text-muted">#${m.id}</span></td>
          <td><b>${m.member_name}</b>${m.employee_id ? `<br><small class="text-muted">ID: ${m.employee_id}</small>` : ''}</td>
          <td><code>${m.login_id}</code></td>
          <td><span class="badge ${roleBadge}">${m.role}</span></td>
          <td>${m.designation || '<span class="text-muted">-</span>'}</td>
          <td>${m.department || '<span class="text-muted">-</span>'}</td>
          <td>${statusBadge}</td>
          <td><small class="text-muted">${(m.created_at || '').substring(0, 10)}</small></td>
          <td style="text-align:right;">
            <div class="btn-group btn-group-sm">
              <a href="#/team/all-activities?member_id=${m.id}" class="btn btn-outline-secondary" title="View Activities">
                <i class="bi bi-clock-history"></i>
              </a>
              <button class="btn btn-outline-primary btn-edit-mem" data-id="${m.id}" title="Edit Member">
                <i class="bi bi-pencil"></i>
              </button>
              <button class="btn ${m.is_active ? 'btn-outline-warning' : 'btn-outline-success'} btn-toggle-mem" data-id="${m.id}" data-active="${m.is_active}" title="${m.is_active ? 'Deactivate' : 'Activate'}">
                <i class="bi ${m.is_active ? 'bi-person-x' : 'bi-person-check'}"></i>
              </button>
            </div>
          </td>
        </tr>
      `;
    }).join('');

    // Attach listeners
    tbody.querySelectorAll('.btn-edit-mem').forEach((btn) => {
      btn.addEventListener('click', () => openEditModal(parseInt(btn.dataset.id, 10)));
    });

    tbody.querySelectorAll('.btn-toggle-mem').forEach((btn) => {
      btn.addEventListener('click', () => toggleMember(parseInt(btn.dataset.id, 10), btn.dataset.active === '1' || btn.dataset.active === 'true'));
    });
  }

  function cleanupBackdrops() {
    document.querySelectorAll('.modal-backdrop').forEach((b) => b.remove());
    document.body.classList.remove('modal-open');
    document.body.style.removeProperty('overflow');
    document.body.style.removeProperty('padding-right');
  }

  function closeEditModal() {
    const modalEl = document.getElementById('memberModal');
    if (typeof window.bootstrap !== 'undefined' && window.bootstrap.Modal) {
      try {
        const inst = window.bootstrap.Modal.getInstance(modalEl);
        if (inst) inst.hide();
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

  function openEditModal(id = null) {
    cleanupBackdrops();
    const modalEl = document.getElementById('memberModal');
    if (!modalEl) return;

    const titleEl = document.getElementById('memberModalTitle');
    const form = document.getElementById('member-form');
    if (form) form.reset();

    if (id) {
      const m = membersData.find((x) => x.id === id);
      if (!m) return;
      if (titleEl) titleEl.textContent = 'Edit Team Member';
      document.getElementById('mem-id').value = m.id;
      document.getElementById('mem-name').value = m.member_name;
      document.getElementById('mem-login').value = m.login_id;
      document.getElementById('mem-role').value = m.role;
      document.getElementById('mem-empid').value = m.employee_id || '';
      document.getElementById('mem-designation').value = m.designation || '';
      document.getElementById('mem-department').value = m.department || '';
      document.getElementById('mem-email').value = m.email || '';
      document.getElementById('mem-phone').value = m.phone || '';
      document.getElementById('mem-reports-to').value = m.reports_to || '';
      document.getElementById('mem-active').checked = !!m.is_active;
    } else {
      if (titleEl) titleEl.textContent = 'Add Team Member';
      document.getElementById('mem-id').value = '';
      document.getElementById('mem-active').checked = true;
    }

    let bsShown = false;
    if (typeof window.bootstrap !== 'undefined' && window.bootstrap.Modal) {
      try {
        const inst = window.bootstrap.Modal.getOrCreateInstance(modalEl);
        if (inst) {
          inst.show();
          bsShown = true;
        }
      } catch (e) {
        console.warn('Bootstrap modal error:', e);
      }
    }

    if (!bsShown) {
      modalEl.style.display = 'block';
      modalEl.classList.add('show');
      modalEl.setAttribute('aria-modal', 'true');
      modalEl.removeAttribute('aria-hidden');
      const backdrop = document.createElement('div');
      backdrop.className = 'modal-backdrop fade show';
      document.body.appendChild(backdrop);
      document.body.classList.add('modal-open');
    }
  }

  async function saveMember() {
    const name = document.getElementById('mem-name').value.trim();
    const login = document.getElementById('mem-login').value.trim();
    const role = document.getElementById('mem-role').value;
    if (!name || !login) {
      showToast('Name and Login ID are required.', 'warning');
      return;
    }

    const payload = {
      id: document.getElementById('mem-id').value ? parseInt(document.getElementById('mem-id').value, 10) : null,
      member_name: name,
      login_id: login,
      role,
      employee_id: document.getElementById('mem-empid').value.trim() || null,
      designation: document.getElementById('mem-designation').value.trim() || null,
      department: document.getElementById('mem-department').value.trim() || null,
      email: document.getElementById('mem-email').value.trim() || null,
      phone: document.getElementById('mem-phone').value.trim() || null,
      reports_to: document.getElementById('mem-reports-to').value ? parseInt(document.getElementById('mem-reports-to').value, 10) : null,
      is_active: document.getElementById('mem-active').checked ? 1 : 0,
      status: document.getElementById('mem-active').checked ? 'ACTIVE' : 'INACTIVE',
    };

    try {
      await TeamService.saveMember(payload);
      showToast('Team member saved successfully.', 'success');
      closeEditModal();
      await load();
    } catch (err) {
      showToast('Error saving member: ' + err.message, 'danger');
    }
  }

  async function toggleMember(id, currentActive) {
    const action = currentActive ? 'deactivate' : 'activate';
    if (!confirm(`Are you sure you want to ${action} this team member?`)) return;

    try {
      await TeamService.toggleMember(id, !currentActive);
      showToast(`Member ${action}d successfully.`, 'success');
      await load();
    } catch (err) {
      showToast('Failed to change member status: ' + err.message, 'danger');
    }
  }

  document.getElementById('btn-add-member')?.addEventListener('click', () => openEditModal());
  document.getElementById('btn-save-member')?.addEventListener('click', saveMember);
  document.getElementById('member-search')?.addEventListener('input', renderTable);
  document.getElementById('member-status-filter')?.addEventListener('change', renderTable);

  document.querySelectorAll('#memberModal [data-bs-dismiss="modal"]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      closeEditModal();
    });
  });

  cleanupBackdrops();
  await load();
}

