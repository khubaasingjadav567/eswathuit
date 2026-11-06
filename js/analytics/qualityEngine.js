// ==========================================================================
// Thin view-facing wrapper around the data-quality summary produced during
// processing (js/processing/index.js). Kept separate so views never reach
// into processing internals directly.
// ==========================================================================

export function getDataQuality(state) {
  return state.dataQuality;
}

export function ticketsForFlag(tickets, flagType) {
  return tickets.filter((t) => t.dataQualityFlags.includes(flagType));
}

export function severityBadgeClass(severity) {
  if (severity === 'high') return 'badge-red';
  if (severity === 'medium') return 'badge-amber';
  return 'badge-gray';
}
