// ==============================================================================
// eSwathu Team Management - Activity Categories View
// Spec Section 6: Category management, add/edit, activate/deactivate,
// color code pill, preserving historical data integrity.
// ==============================================================================

import { TeamService } from '../../team/teamService.js?v=20261107a';
import { showToast } from '../../components/toast.js?v=20260917a';

export async function renderActivityCategoriesView(root) {
  root.innerHTML = `
    <div class="team-container">
      <div class="team-header-row">
        <div>
          <h1>Activity Work Categories</h1>
          <p>Configure work classifications for daily activity reporting and performance analytics.</p>
        </div>
        <div class="team-actions">
          <button class="btn-team-primary" id="btn-add-category">
            <i class="bi bi-tag-fill"></i> Add Category
          </button>
        </div>
      </div>

      <div class="team-card">
        <div class="team-card-header">
          <div class="team-card-title"><i class="bi bi-tags-fill text-primary"></i> Categories List</div>
          <div style="display:flex; gap:10px; align-items:center;">
            <input type="text" id="cat-search" placeholder="Search categories..." class="form-control form-control-sm" style="width:220px;">
            <select id="cat-status-filter" class="form-select form-select-sm" style="width:140px;">
              <option value="all">All Categories</option>
              <option value="1" selected>Active Only</option>
              <option value="0">Inactive Only</option>
            </select>
          </div>
        </div>
        <div class="team-card-body" style="padding:0;">
          <div class="table-responsive">
            <table class="team-table" id="team-categories-table">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Category Name</th>
                  <th>Color Tag</th>
                  <th>Description</th>
                  <th>Status</th>
                  <th style="text-align:right;">Actions</th>
                </tr>
              </thead>
              <tbody id="team-categories-tbody">
                <tr><td colspan="6" style="text-align:center; padding:30px; color:#64748b;"><i class="bi bi-hourglass-split"></i> Loading categories...</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>

    <!-- Category Modal -->
    <div class="modal fade" id="categoryModal" tabindex="-1" aria-hidden="true">
      <div class="modal-dialog modal-dialog-centered">
        <div class="modal-content">
          <div class="modal-header">
            <h5 class="modal-title" id="catModalTitle">Add Work Category</h5>
            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
          </div>
          <div class="modal-body">
            <form id="cat-form">
              <input type="hidden" id="c-id">
              <div class="mb-3">
                <label class="form-label">Category Name *</label>
                <input type="text" class="form-control" id="c-name" required placeholder="e.g. Issue Verification">
              </div>
              <div class="row">
                <div class="col-md-6 mb-3">
                  <label class="form-label">Color Code</label>
                  <input type="color" class="form-control form-control-color w-100" id="c-color" value="#2563eb">
                </div>
                <div class="col-md-6 mb-3">
                  <label class="form-label">Display Order</label>
                  <input type="number" class="form-control" id="c-order" value="10" min="0">
                </div>
              </div>
              <div class="mb-3">
                <label class="form-label">Description</label>
                <textarea class="form-control" id="c-desc" rows="3" placeholder="Explain the purpose of this work category..."></textarea>
              </div>
              <div class="form-check form-switch mb-2">
                <input class="form-check-input" type="checkbox" id="c-active" checked>
                <label class="form-check-label" for="c-active">Active</label>
              </div>
            </form>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Cancel</button>
            <button type="button" class="btn btn-primary" id="btn-save-cat">Save Category</button>
          </div>
        </div>
      </div>
    </div>
  `;

  let categoriesData = [];
  let modalInstance = null;

  async function load() {
    try {
      const res = await TeamService.getCategories(true);
      const raw = res?.categories || res?.data?.categories || [];
      categoriesData = raw.map((c) => ({
        ...c,
        is_active: c.is_active === 1 || c.is_active === true || c.is_active === '1' || c.status === 'ACTIVE',
      }));
      renderTable();
    } catch (err) {
      showToast('Could not load categories: ' + err.message, 'danger');
      const tbody = document.getElementById('team-categories-tbody');
      if (tbody) tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:30px; color:#ef4444;"><i class="bi bi-exclamation-triangle"></i> Failed to load categories: ${err.message}</td></tr>`;
    }
  }

  function renderTable() {
    const tbody = document.getElementById('team-categories-tbody');
    if (!tbody) return;

    const query = (document.getElementById('cat-search')?.value || '').toLowerCase().trim();
    const statusVal = document.getElementById('cat-status-filter')?.value || '1';

    let filtered = categoriesData.filter((c) => {
      if (statusVal === '1' && !c.is_active) return false;
      if (statusVal === '0' && c.is_active) return false;
      if (query) {
        const text = `${c.category_name} ${c.description || ''}`.toLowerCase();
        if (!text.includes(query)) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:30px; color:#64748b;"><i class="bi bi-info-circle"></i> No categories found.</td></tr>`;
      return;
    }

    tbody.innerHTML = filtered.map((c) => {
      const color = c.color_code || '#64748b';
      const statusBadge = c.is_active ? '<span class="badge bg-success">Active</span>' : '<span class="badge bg-secondary">Inactive</span>';
      return `
        <tr>
          <td><span class="text-muted">${c.display_order}</span></td>
          <td><b>${c.category_name}</b></td>
          <td>
            <span style="display:inline-flex; align-items:center; gap:6px; font-size:12px;">
              <span style="width:14px; height:14px; border-radius:3px; background-color:${color}; display:inline-block; border:1px solid rgba(0,0,0,0.1);"></span>
              <code>${color}</code>
            </span>
          </td>
          <td><small class="text-muted">${c.description || 'No description provided.'}</small></td>
          <td>${statusBadge}</td>
          <td style="text-align:right;">
            <div class="btn-group btn-group-sm">
              <button class="btn btn-outline-primary btn-edit-cat" data-id="${c.id}" title="Edit Category">
                <i class="bi bi-pencil"></i>
              </button>
              <button class="btn ${c.is_active ? 'btn-outline-warning' : 'btn-outline-success'} btn-toggle-cat" data-id="${c.id}" data-active="${c.is_active}" title="${c.is_active ? 'Deactivate' : 'Activate'}">
                <i class="bi ${c.is_active ? 'bi-toggle-on' : 'bi-toggle-off'}"></i>
              </button>
            </div>
          </td>
        </tr>
      `;
    }).join('');

    // Attach listeners
    tbody.querySelectorAll('.btn-edit-cat').forEach((btn) => {
      btn.addEventListener('click', () => openEditModal(parseInt(btn.dataset.id, 10)));
    });

    tbody.querySelectorAll('.btn-toggle-cat').forEach((btn) => {
      btn.addEventListener('click', () => toggleCategory(parseInt(btn.dataset.id, 10), btn.dataset.active === '1' || btn.dataset.active === 'true'));
    });
  }

  function cleanupBackdrops() {
    document.querySelectorAll('.modal-backdrop').forEach((b) => b.remove());
    document.body.classList.remove('modal-open');
    document.body.style.removeProperty('overflow');
    document.body.style.removeProperty('padding-right');
  }

  function closeEditModal() {
    const modalEl = document.getElementById('categoryModal');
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
    const modalEl = document.getElementById('categoryModal');
    if (!modalEl) return;

    const titleEl = document.getElementById('catModalTitle');
    const form = document.getElementById('cat-form');
    if (form) form.reset();

    if (id) {
      const c = categoriesData.find((x) => x.id === id);
      if (!c) return;
      if (titleEl) titleEl.textContent = 'Edit Work Category';
      document.getElementById('c-id').value = c.id;
      document.getElementById('c-name').value = c.category_name;
      document.getElementById('c-color').value = c.color_code || '#2563eb';
      document.getElementById('c-order').value = c.display_order || 10;
      document.getElementById('c-desc').value = c.description || '';
      document.getElementById('c-active').checked = !!c.is_active;
    } else {
      if (titleEl) titleEl.textContent = 'Add Work Category';
      document.getElementById('c-id').value = '';
      document.getElementById('c-color').value = '#2563eb';
      document.getElementById('c-order').value = categoriesData.length * 10 + 10;
      document.getElementById('c-active').checked = true;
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

  async function saveCategory() {
    const name = document.getElementById('c-name').value.trim();
    if (!name) {
      showToast('Category name is required.', 'warning');
      return;
    }

    const payload = {
      id: document.getElementById('c-id').value ? parseInt(document.getElementById('c-id').value, 10) : null,
      category_name: name,
      color_code: document.getElementById('c-color').value,
      display_order: parseInt(document.getElementById('c-order').value, 10) || 10,
      description: document.getElementById('c-desc').value.trim(),
      is_active: document.getElementById('c-active').checked ? 1 : 0,
    };

    try {
      await TeamService.saveCategory(payload);
      showToast('Work category saved successfully.', 'success');
      closeEditModal();
      await load();
    } catch (err) {
      showToast('Error saving category: ' + err.message, 'danger');
    }
  }

  async function toggleCategory(id, currentActive) {
    const action = currentActive ? 'deactivate' : 'activate';
    if (!confirm(`Are you sure you want to ${action} this work category? Historical activities will be safely preserved.`)) return;

    try {
      await TeamService.toggleCategory(id, !currentActive);
      showToast(`Category ${action}d successfully.`, 'success');
      await load();
    } catch (err) {
      showToast('Failed to change category status: ' + err.message, 'danger');
    }
  }

  document.getElementById('btn-add-category')?.addEventListener('click', () => openEditModal());
  document.getElementById('btn-save-cat')?.addEventListener('click', saveCategory);
  document.getElementById('cat-search')?.addEventListener('input', renderTable);
  document.getElementById('cat-status-filter')?.addEventListener('change', renderTable);

  document.querySelectorAll('#categoryModal [data-bs-dismiss="modal"]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      closeEditModal();
    });
  });

  cleanupBackdrops();
  await load();
}

