// ==============================================================================
// eSwathu Team Activity Module - Report Generator & Exporter
// Produces:
//   1. Multi-tab Excel workbook (.xlsx) via SheetJS (XLSX):
//      - Sheet 1: Executive Summary
//      - Sheet 2: Detailed Activities
//      - Sheet 3: Member-wise Summary
//      - Sheet 4: Category-wise Summary
//   2. High-fidelity printable / downloadable PDF document
//   3. UTF-8 CSV with Excel BOM for clean Windows Excel display
// ==============================================================================

/**
 * Downloads a file to the client's browser.
 */
function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 300);
}

export const ReportGenerator = {
  /**
   * Generates a 4-sheet Excel (.xlsx) workbook strictly matching specification section 12.
   */
  exportToExcel(reportData, filenamePrefix = 'eSwathu_Team_Activity_Report') {
    if (typeof window.XLSX === 'undefined') {
      alert('Excel export library (XLSX) is still loading. Please try again.');
      return;
    }

    const { summary, member_summary = [], category_summary = [], detailed_activities = [], start_date, end_date } = reportData;
    const wb = window.XLSX.utils.book_new();

    // -------------------------------------------------------------
    // SHEET 1: Executive Summary
    // -------------------------------------------------------------
    const execSummaryRows = [
      ['eSwathu Command Center - Team Activity Executive Summary'],
      ['Reporting Period', `${start_date} to ${end_date}`],
      ['Generated At', new Date().toLocaleString()],
      [],
      ['METRIC', 'VALUE'],
      ['Total Active Team Members', summary.total_members || 0],
      ['Total Activities Logged', summary.total_activities || 0],
      ['Completed Activities', summary.completed_activities || 0],
      ['In Progress Activities', summary.in_progress || 0],
      ['Pending Activities', summary.pending_activities || 0],
      ['On Hold Activities', summary.on_hold || 0],
      ['Total Recorded Working Hours', summary.total_hours || 0],
      [],
      ['MEMBER-WISE SNAPSHOT'],
      ['Member Name', 'Login ID', 'Designation', 'Activities', 'Total Hours', 'Completed'],
      ...member_summary.map((m) => [m.member_name, m.login_id, m.designation, m.activity_count, m.total_hours, m.completed_count]),
      [],
      ['CATEGORY-WISE SNAPSHOT'],
      ['Category Name', 'Activities', 'Total Hours', 'Completed'],
      ...category_summary.map((c) => [c.category_name, c.activity_count, c.total_hours, c.completed_count]),
    ];
    const ws1 = window.XLSX.utils.aoa_to_sheet(execSummaryRows);
    window.XLSX.utils.book_append_sheet(wb, ws1, 'Executive Summary');

    // -------------------------------------------------------------
    // SHEET 2: Detailed Activities
    // -------------------------------------------------------------
    const detailedHeaders = [
      'Activity Date',
      'Member Name',
      'Login ID',
      'Category',
      'Activity Title',
      'Description',
      'Start Time',
      'End Time',
      'Time Spent (Mins)',
      'Time Spent (Hours)',
      'Work Status',
      'Related Issue ID',
      'Submission Status',
      'Remarks',
    ];
    const detailedRows = detailed_activities.map((a) => [
      a.activity_date,
      a.member_name,
      a.login_id,
      a.category_name,
      a.title,
      a.description,
      a.start_time,
      a.end_time,
      a.time_spent_minutes,
      a.time_spent_hours,
      a.work_status,
      a.related_issue_id || '',
      a.submission_status,
      a.remarks || '',
    ]);
    const ws2 = window.XLSX.utils.aoa_to_sheet([detailedHeaders, ...detailedRows]);
    window.XLSX.utils.book_append_sheet(wb, ws2, 'Detailed Activities');

    // -------------------------------------------------------------
    // SHEET 3: Member-wise Summary
    // -------------------------------------------------------------
    const memberHeaders = [
      'Member ID',
      'Member Name',
      'Login ID',
      'Designation',
      'Department',
      'Total Activities',
      'Total Hours',
      'Completed',
      'In Progress',
      'Pending',
    ];
    const memberRows = member_summary.map((m) => [
      m.member_id,
      m.member_name,
      m.login_id,
      m.designation,
      m.department,
      m.activity_count,
      m.total_hours,
      m.completed_count,
      m.in_progress_count,
      m.pending_count,
    ]);
    const ws3 = window.XLSX.utils.aoa_to_sheet([memberHeaders, ...memberRows]);
    window.XLSX.utils.book_append_sheet(wb, ws3, 'Member Summary');

    // -------------------------------------------------------------
    // SHEET 4: Category-wise Summary
    // -------------------------------------------------------------
    const catHeaders = ['Category ID', 'Category Name', 'Total Activities', 'Total Hours', 'Completed'];
    const catRows = category_summary.map((c) => [c.category_id, c.category_name, c.activity_count, c.total_hours, c.completed_count]);
    const ws4 = window.XLSX.utils.aoa_to_sheet([catHeaders, ...catRows]);
    window.XLSX.utils.book_append_sheet(wb, ws4, 'Category Summary');

    const filename = `${filenamePrefix}_${start_date}_to_${end_date}.xlsx`;
    window.XLSX.writeFile(wb, filename);
  },

  /**
   * Exports detailed activities as UTF-8 CSV with Windows Excel BOM.
   */
  exportToCsv(reportData, filenamePrefix = 'eSwathu_Team_Activities') {
    const { detailed_activities = [], start_date, end_date } = reportData;
    const headers = [
      'Activity Date',
      'Member Name',
      'Login ID',
      'Category',
      'Activity Title',
      'Description',
      'Start Time',
      'End Time',
      'Time Spent (Mins)',
      'Time Spent (Hours)',
      'Work Status',
      'Related Issue ID',
      'Submission Status',
      'Remarks',
    ];

    const escapeCsv = (val) => {
      if (val === null || val === undefined) return '""';
      const str = String(val).replace(/"/g, '""');
      return `"${str}"`;
    };

    const lines = [headers.map(escapeCsv).join(',')];
    detailed_activities.forEach((a) => {
      lines.push(
        [
          a.activity_date,
          a.member_name,
          a.login_id,
          a.category_name,
          a.title,
          a.description,
          a.start_time,
          a.end_time,
          a.time_spent_minutes,
          a.time_spent_hours,
          a.work_status,
          a.related_issue_id || '',
          a.submission_status,
          a.remarks || '',
        ]
          .map(escapeCsv)
          .join(',')
      );
    });

    const csvContent = '\uFEFF' + lines.join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const filename = `${filenamePrefix}_${start_date}_to_${end_date}.csv`;
    triggerDownload(blob, filename);
  },

  /**
   * Generates a clean, professional PDF print preview matching specification section 12.
   */
  exportToPdf(reportData) {
    const { summary, member_summary = [], category_summary = [], detailed_activities = [], start_date, end_date } = reportData;

    const printWin = window.open('', '_blank');
    if (!printWin) {
      alert('Please allow popups to open the PDF report window.');
      return;
    }

    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <title>eSwathu Team Activity Report - ${start_date} to ${end_date}</title>
        <meta charset="utf-8">
        <style>
          @page { size: A4 portrait; margin: 15mm; }
          body { font-family: 'Segoe UI', Arial, sans-serif; font-size: 11px; line-height: 1.4; color: #1e293b; margin: 0; padding: 20px; }
          .header { border-bottom: 2px solid #2563eb; padding-bottom: 12px; margin-bottom: 16px; display: flex; justify-content: space-between; align-items: flex-end; }
          .header h1 { margin: 0; font-size: 20px; color: #0f172a; }
          .header .subtitle { color: #64748b; font-size: 12px; margin-top: 4px; }
          .meta-pill { background: #f1f5f9; padding: 6px 12px; border-radius: 6px; font-weight: 600; font-size: 11px; }
          .section-title { font-size: 13px; font-weight: 700; color: #1e293b; margin-top: 18px; margin-bottom: 8px; text-transform: uppercase; letter-spacing: 0.5px; border-left: 3px solid #2563eb; padding-left: 8px; }
          .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 16px; }
          .kpi-card { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 10px; text-align: center; }
          .kpi-val { font-size: 18px; font-weight: 700; color: #0f172a; margin-bottom: 2px; }
          .kpi-lbl { font-size: 10px; color: #64748b; text-transform: uppercase; font-weight: 600; }
          table { width: 100%; border-collapse: collapse; margin-bottom: 16px; font-size: 10px; }
          th { background: #f1f5f9; color: #334155; font-weight: 600; text-align: left; padding: 6px 8px; border: 1px solid #e2e8f0; }
          td { padding: 6px 8px; border: 1px solid #e2e8f0; vertical-align: top; }
          tr:nth-child(even) td { background: #fcfcfc; }
          .badge { display: inline-block; padding: 2px 6px; border-radius: 4px; font-size: 9px; font-weight: 600; }
          .badge-comp { background: #dcfce7; color: #15803d; }
          .badge-prog { background: #dbeafe; color: #1d4ed8; }
          .badge-pend { background: #fef3c7; color: #b45309; }
          .footer { text-align: center; color: #94a3b8; font-size: 10px; margin-top: 24px; border-top: 1px solid #e2e8f0; padding-top: 8px; }
          @media print {
            .no-print { display: none !important; }
            body { padding: 0; }
          }
        </style>
      </head>
      <body>
        <div class="no-print" style="margin-bottom: 16px; text-align: right;">
          <button onclick="window.print()" style="padding: 8px 16px; background: #2563eb; color: #fff; border: none; border-radius: 6px; font-weight: 600; cursor: pointer;">
            Print / Save to PDF
          </button>
        </div>

        <div class="header">
          <div>
            <h1>eSwathu Issue Tracking Reporter</h1>
            <div class="subtitle">Team Daily Work Activity Management Report</div>
          </div>
          <div class="meta-pill">Period: ${start_date} to ${end_date}</div>
        </div>

        <div class="kpi-grid">
          <div class="kpi-card"><div class="kpi-val">${summary.total_members || 0}</div><div class="kpi-lbl">Active Members</div></div>
          <div class="kpi-card"><div class="kpi-val">${summary.total_activities || 0}</div><div class="kpi-lbl">Total Activities</div></div>
          <div class="kpi-card"><div class="kpi-val">${summary.completed_activities || 0}</div><div class="kpi-lbl">Completed</div></div>
          <div class="kpi-card"><div class="kpi-val">${summary.total_hours || 0}h</div><div class="kpi-lbl">Total Hours</div></div>
        </div>

        <div class="section-title">Member-wise Summary</div>
        <table>
          <thead><tr><th>Member Name</th><th>Login ID</th><th>Designation</th><th>Activities</th><th>Total Hours</th><th>Completed</th></tr></thead>
          <tbody>
            ${member_summary.map((m) => `<tr><td><b>${m.member_name}</b></td><td>${m.login_id}</td><td>${m.designation || '-'}</td><td>${m.activity_count}</td><td>${m.total_hours} hrs</td><td>${m.completed_count}</td></tr>`).join('')}
          </tbody>
        </table>

        <div class="section-title">Category-wise Summary</div>
        <table>
          <thead><tr><th>Category</th><th>Activities</th><th>Total Hours</th><th>Completed</th></tr></thead>
          <tbody>
            ${category_summary.map((c) => `<tr><td><b>${c.category_name}</b></td><td>${c.activity_count}</td><td>${c.total_hours} hrs</td><td>${c.completed_count}</td></tr>`).join('')}
          </tbody>
        </table>

        <div class="section-title">Detailed Activities (${detailed_activities.length} records)</div>
        <table>
          <thead>
            <tr>
              <th>Date</th><th>Member</th><th>Category</th><th>Activity Title</th><th>Time</th><th>Status</th><th>Issue ID</th>
            </tr>
          </thead>
          <tbody>
            ${detailed_activities.slice(0, 300).map((a) => {
              const bClass = a.work_status === 'Completed' ? 'badge-comp' : (a.work_status === 'In Progress' ? 'badge-prog' : 'badge-pend');
              return `
                <tr>
                  <td>${a.activity_date}</td>
                  <td>${a.member_name}</td>
                  <td>${a.category_name}</td>
                  <td><b>${a.title}</b>${a.description ? `<br><span style="color:#64748b;">${a.description.substring(0, 100)}</span>` : ''}</td>
                  <td>${a.start_time} - ${a.end_time} (${a.time_spent_hours}h)</td>
                  <td><span class="badge ${bClass}">${a.work_status}</span></td>
                  <td>${a.related_issue_id || '-'}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
        ${detailed_activities.length > 300 ? `<div style="color:#64748b; font-style:italic;">Showing first 300 of ${detailed_activities.length} activities. Download Excel for full records.</div>` : ''}

        <div class="footer">
          Generated automatically by eSwathu Issue Tracking Reporter · Government of Karnataka · Confidential
        </div>
      </body>
      </html>
    `;

    printWin.document.open();
    printWin.document.write(html);
    printWin.document.close();
  },
};

