// ==========================================================================
// Generic modal shell used by the Import Center and other dialogs.
// ==========================================================================

let currentCloseHandler = null;

export function openModal({ title, bodyHtml, footerHtml = '', onMount = null, size = 'md', closable = true }) {
  closeModal();
  const root = document.getElementById('modal-root');
  const backdrop = document.createElement('div');
  backdrop.className = 'app-modal-backdrop';
  backdrop.innerHTML = `
    <div class="app-modal" style="${size === 'lg' ? 'width:880px;' : ''}" role="dialog" aria-modal="true" aria-label="${title}">
      <div class="app-modal-header">
        <h2>${title}</h2>
        ${closable ? '<button class="close-x" aria-label="Close" data-modal-close><i class="bi bi-x-lg"></i></button>' : ''}
      </div>
      <div class="app-modal-body">${bodyHtml}</div>
      ${footerHtml ? `<div class="app-modal-footer">${footerHtml}</div>` : ''}
    </div>
  `;
  root.appendChild(backdrop);

  const close = () => {
    backdrop.remove();
    document.removeEventListener('keydown', escHandler);
  };
  currentCloseHandler = close;

  if (closable) {
    backdrop.querySelector('[data-modal-close]')?.addEventListener('click', close);
    backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) close(); });
  }

  const escHandler = (e) => { if (e.key === 'Escape' && closable) close(); };
  document.addEventListener('keydown', escHandler);

  if (onMount) onMount(backdrop, close);
  return close;
}

export function closeModal() {
  if (currentCloseHandler) {
    currentCloseHandler();
    currentCloseHandler = null;
  }
}
