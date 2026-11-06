// ==========================================================================
// Generic operational data table: search, sort, pagination, page-size,
// empty/loading states. Local UI state (sort/page/search) persists across
// re-renders via `tableId`, and re-rendering a single table does NOT
// trigger a full app re-render, so focus/scroll position is preserved.
// ==========================================================================

import { escapeHtml, debounce, extractDescription } from '../utils.js?v=20260917a';
import { exportRowsToCsv, exportRowsToXlsx } from '../exportEngine.js?v=20260917a';

const tableState = new Map();

/*
 * FIXED 2026-09-11: alternating row color, requested globally across every
 * table in the app. Injected once as a real <style> rule (not an inline
 * style on each row) specifically so it stays LOWER precedence than any
 * existing hover rule this site's stylesheet already has (an inline style
 * would win over a class + :hover selector regardless of source order and
 * silently kill the row-hover effect). Guarded so re-importing this module
 * across re-renders never inserts it twice.
 */
if (!document.getElementById('data-table-zebra-style')) {
  const style = document.createElement('style');
  style.id = 'data-table-zebra-style';
  style.textContent = `.data-table tbody tr.row-alt { background: rgba(0, 0, 0, 0.025); }`;
  document.head.appendChild(style);
}

function getTableState(tableId, opts) {
  if (!tableState.has(tableId)) {
    tableState.set(tableId, {
      sortKey: opts.defaultSortKey || null,
      sortDir: opts.defaultSortDir || 'desc',
      page: 1,
      // Default changed 10 -> was 25. Single default here applies to every
      // table in the app; a call site only needs opts.pageSize if it wants
      // something OTHER than 10.
      pageSize: opts.pageSize || 10,
      search: '',
    });
  }
  return tableState.get(tableId);
}

export function resetTableState(tableId) {
  tableState.delete(tableId);
}

/**
 * @param {HTMLElement} container
 * @param {string} tableId unique id for this table instance (persists local UI state)
 * @param {object[]} rows
 * @param {{key:string,label:string,sortable?:boolean,searchable?:boolean,render?:(row)=>string,className?:string}[]} columns
 * @param {object} opts { onRowClick, emptyTitle, emptyMessage, exportFilename, toolbarExtraHtml, rowKey }
 */
export function renderDataTable(container, tableId, rows, columns, opts = {}) {
  const st = getTableState(tableId, opts);

  const searchableCols = columns.filter((c) => c.searchable !== false);
  let filtered = rows;
  if (st.search.trim()) {
    const q = st.search.trim().toLowerCase();
    filtered = rows.filter((r) => searchableCols.some((c) => String(c.render ? stripTags(c.render(r)) : (r[c.key] ?? '')).toLowerCase().includes(q)));
  }

  if (st.sortKey) {
    const col = columns.find((c) => c.key === st.sortKey);
    filtered = [...filtered].sort((a, b) => {
      let av = a[st.sortKey], bv = b[st.sortKey];
      if (av instanceof Date || bv instanceof Date) { av = av ? av.getTime() : -Infinity; bv = bv ? bv.getTime() : -Infinity; }
      if (typeof av === 'string') av = av.toLowerCase();
      if (typeof bv === 'string') bv = bv.toLowerCase();
      if (av === bv) return 0;
      if (av === null || av === undefined) return 1;
      if (bv === null || bv === undefined) return -1;
      return (av > bv ? 1 : -1) * (st.sortDir === 'asc' ? 1 : -1);
    });
  }

  const total = filtered.length;
  const pageCount = Math.max(1, Math.ceil(total / st.pageSize));
  st.page = Math.min(st.page, pageCount);
  const startIdx = (st.page - 1) * st.pageSize;
  const pageRows = filtered.slice(startIdx, startIdx + st.pageSize);

  /*
   * Export files should include Description even on tables that don't
   * show it as an on-screen column (keeping the grid from getting wider
   * than it already is). Detected automatically from the row shape
   * rather than requiring every view to opt in: any table whose rows are
   * actual tickets (have a `.description` property, from
   * processing/cleaner.js) gets it appended for CSV/XLSX only.
   * Aggregate/summary tables (Division Report, Assignment workload,
   * Repeated-Issues group list, etc.) have no single description to
   * show and are left alone.
   */
  const isTicketRow = (r) => Boolean(
    r && (
      r.ticketId !== undefined ||
      r.ticket_id !== undefined ||
      r.description !== undefined ||
      (r.raw && (
        r.raw.Description !== undefined ||
        r.raw['Description Details'] !== undefined ||
        r.raw['Discription Details'] !== undefined ||
        r.raw['Issue Description'] !== undefined ||
        r.raw.Summary !== undefined ||
        r.raw.Id !== undefined
      ))
    )
  );
  const rowsHaveDescription =
    rows.length > 0 && (
      Object.prototype.hasOwnProperty.call(rows[0], 'description') ||
      isTicketRow(rows[0])
    );
  const alreadyHasDescriptionColumn = columns.some((c) => c.key === 'description');
  const exportColumns =
    rowsHaveDescription && !alreadyHasDescriptionColumn
      ? [...columns, { key: 'description', label: 'Description', exportValue: (r) => extractDescription(r) }]
      : columns;

  const rerender = () => renderDataTable(container, tableId, rows, columns, opts);

  if (!rows.length) {
    container.innerHTML = emptyStateHtml(opts.emptyTitle || 'No records', opts.emptyMessage || 'No data available.');
    return;
  }

  container.innerHTML = `
    <div class="table-toolbar">
      <div class="table-search">
        <i class="bi bi-search"></i>
        <input type="text" id="${tableId}-search" placeholder="Search..." value="${escapeHtml(st.search)}">
      </div>
      ${opts.toolbarExtraHtml || ''}
      <div class="spacer"></div>
      <button class="btn-outline-sm" data-export="csv"><i class="bi bi-filetype-csv"></i> CSV</button>
      <button class="btn-outline-sm" data-export="xlsx"><i class="bi bi-file-earmark-excel"></i> XLSX</button>
    </div>
    <div class="table-scroll">
      ${total === 0 ? emptyStateHtml('No matching records', 'No records match the selected filters.') : `
      <table class="data-table">
        <thead><tr>
          ${columns.map((c) => `
            <th data-sort-key="${c.sortable === false ? '' : c.key}" class="${c.className || ''}">
              ${c.label}${st.sortKey === c.key ? `<i class="bi bi-caret-${st.sortDir === 'asc' ? 'up' : 'down'}-fill"></i>` : ''}
            </th>
          `).join('')}
        </tr></thead>
        <tbody>
          ${pageRows.map((r, i) => `
            <tr class="${opts.onRowClick ? 'clickable-row' : ''} ${i % 2 === 1 ? 'row-alt' : ''}" data-row-key="${escapeHtml(opts.rowKey ? r[opts.rowKey] : '')}">
              ${columns.map((c) => `<td class="${c.className || ''}">${c.render ? c.render(r) : escapeHtml(r[c.key] ?? '—')}</td>`).join('')}
            </tr>
          `).join('')}
        </tbody>
      </table>`}
    </div>
    <div class="table-footer">
      <span class="text-muted-sm">Showing ${total === 0 ? 0 : startIdx + 1}–${Math.min(startIdx + st.pageSize, total)} of ${total}</span>
      <div style="display:flex;align-items:center;gap:12px;">
        <select class="page-size-select" id="${tableId}-pagesize">
          ${[10, 25, 50, 100].map((n) => `<option value="${n}" ${n === st.pageSize ? 'selected' : ''}>${n} / page</option>`).join('')}
        </select>
        <div class="table-pagination" id="${tableId}-pagination"></div>
      </div>
    </div>
  `;

  // Search
  const searchInput = container.querySelector(`#${tableId}-search`);
  const debouncedSearch = debounce((val) => { st.search = val; st.page = 1; rerender(); focusSearch(); }, 260);
  searchInput?.addEventListener('input', (e) => debouncedSearch(e.target.value));
  function focusSearch() {
    const el = container.querySelector(`#${tableId}-search`);
    if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
  }
  if (st._focusSearch) { focusSearch(); st._focusSearch = false; }

  // Sort
  container.querySelectorAll('[data-sort-key]').forEach((th) => {
    if (!th.dataset.sortKey) return;
    th.addEventListener('click', () => {
      if (st.sortKey === th.dataset.sortKey) st.sortDir = st.sortDir === 'asc' ? 'desc' : 'asc';
      else { st.sortKey = th.dataset.sortKey; st.sortDir = 'desc'; }
      rerender();
    });
  });

  // Row click — ignore clicks on an in-cell link (e.g. the Ticket ID deep
  // link to the official tracker) so the link's own navigation applies
  // instead of also opening the row's details popup. Clicking anywhere
  // else in the row still opens the popup as before.
  if (opts.onRowClick) {
    container.querySelectorAll('tbody tr').forEach((tr, i) => {
      tr.addEventListener('click', (e) => {
        if (e.target.closest('a')) return;
        opts.onRowClick(pageRows[i]);
      });
    });
  }

  // Pagination
  renderPagination(container.querySelector(`#${tableId}-pagination`), st.page, pageCount, (p) => { st.page = p; rerender(); });

  // Page size
  container.querySelector(`#${tableId}-pagesize`)?.addEventListener('change', (e) => {
    st.pageSize = Number(e.target.value); st.page = 1; rerender();
  });

  // Export
  container.querySelector('[data-export="csv"]')?.addEventListener('click', () => exportRowsToCsv(filtered, exportColumns, opts.exportFilename || 'export'));
  container.querySelector('[data-export="xlsx"]')?.addEventListener('click', () => exportRowsToXlsx(filtered, exportColumns, opts.exportFilename || 'export'));
}

function renderPagination(el, page, pageCount, onPage) {
  if (!el) return;
  const pages = [];
  const add = (p) => pages.push(p);
  add(1);
  for (let p = page - 1; p <= page + 1; p++) if (p > 1 && p < pageCount) add(p);
  if (pageCount > 1) add(pageCount);
  const unique = Array.from(new Set(pages)).sort((a, b) => a - b);

  let html = `<button ${page === 1 ? 'disabled' : ''} data-page="${page - 1}"><i class="bi bi-chevron-left"></i></button>`;
  let prev = 0;
  for (const p of unique) {
    if (p - prev > 1) html += `<span class="text-muted-sm" style="padding:0 4px;">…</span>`;
    html += `<button class="${p === page ? 'active' : ''}" data-page="${p}">${p}</button>`;
    prev = p;
  }
  html += `<button ${page === pageCount ? 'disabled' : ''} data-page="${page + 1}"><i class="bi bi-chevron-right"></i></button>`;
  el.innerHTML = html;
  el.querySelectorAll('[data-page]').forEach((btn) => btn.addEventListener('click', () => onPage(Number(btn.dataset.page))));
}

function emptyStateHtml(title, message) {
  return `
    <div class="empty-state">
      <i class="bi bi-inbox"></i>
      <h3>${escapeHtml(title)}</h3>
      <p>${escapeHtml(message)}</p>
    </div>
  `;
}

function stripTags(html) {
  return String(html ?? '').replace(/<[^>]*>/g, ' ');
}
