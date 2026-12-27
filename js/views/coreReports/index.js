// ==========================================================================
// eSwathu Core Reports — View Router & Registry
// Mirrors js/views/team/index.js so adding future reports (Report_2,
// Report_4, Report_8, Report_10, Report_11, Report_17-19, Report_22, etc.)
// only takes one import + one switch case here and one sidebar entry.
// ==========================================================================

import { renderReport21View } from './report21.js?v=20261227o';

export async function renderCoreReportsView(root, reportId = 'report21', subId = null) {
  switch (reportId) {
    case 'report21':
    default:
      return await renderReport21View(root, subId);
  }
}
