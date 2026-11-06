// ==========================================================================
// Login gate — shown instead of the whole app shell whenever there is no
// active session. See auth.js for the (client-side) security model.
// ==========================================================================

import { attemptLogin } from '../auth.js?v=20260917a';
import { getState } from '../state.js?v=20260917a';

export function renderLoginView(root) {
  const state = getState();

  root.innerHTML = `
    <div class="login-page">
      <div class="login-card">
        <div class="login-brand">
          <div class="login-brand-mark"><i class="bi bi-activity"></i></div>
          <div>
            <div class="login-brand-title">eSwathu</div>
            <div class="login-brand-subtitle">Issue Tracking Reporter</div>
          </div>
        </div>

        <h1 class="login-heading">Sign in</h1>
        <p class="login-subheading">Enter your assigned username and password to continue.</p>

        <form id="login-form" autocomplete="off" novalidate>
          <div class="login-field">
            <label for="login-username">Username</label>
            <input type="text" id="login-username" name="username" autocomplete="username" placeholder="e.g. PMU_TEAM_1" ${!state.usersLoaded ? 'disabled' : ''}>
          </div>

          <div class="login-field">
            <label for="login-password">Password</label>
            <div class="login-password-wrap">
              <input type="password" id="login-password" name="password" autocomplete="current-password" placeholder="Enter your password" ${!state.usersLoaded ? 'disabled' : ''}>
              <button type="button" class="login-password-toggle" id="login-password-toggle" aria-label="Show password" tabindex="-1" ${!state.usersLoaded ? 'disabled' : ''}>
                <i class="bi bi-eye"></i>
              </button>
            </div>
          </div>

          <div class="login-error" id="login-error" hidden></div>

          <button type="submit" class="login-submit-btn" id="login-submit-btn" ${!state.usersLoaded ? 'disabled' : ''}>
            ${state.usersLoaded ? '<i class="bi bi-box-arrow-in-right"></i> Sign In' : '<span class="spinner-sm"></span> Loading user list…'}
          </button>
        </form>

        ${state.usersLoadError ? `
          <div class="login-error" style="display:block;margin-top:14px;">
            User list could not be loaded (${escapeHtmlLite(state.usersLoadError)}). Check that <code>data/users.json</code> exists next to this app.
          </div>
        ` : ''}

        <div class="login-footer-note">Access is scoped by role — Division and District accounts see only their assigned division's or district's data.</div>
      </div>
    </div>
  `;

  const form = document.getElementById('login-form');
  const errorBox = document.getElementById('login-error');
  const submitBtn = document.getElementById('login-submit-btn');
  const pwInput = document.getElementById('login-password');
  const toggleBtn = document.getElementById('login-password-toggle');

  toggleBtn?.addEventListener('click', () => {
    const showing = pwInput.type === 'text';
    pwInput.type = showing ? 'password' : 'text';
    toggleBtn.innerHTML = showing ? '<i class="bi bi-eye"></i>' : '<i class="bi bi-eye-slash"></i>';
    toggleBtn.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
    pwInput.focus();
  });

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorBox.hidden = true;
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<span class="spinner-sm"></span> Signing in…';

    const username = document.getElementById('login-username').value;
    const password = pwInput.value;
    const result = await attemptLogin(username, password);

    if (!result.ok) {
      errorBox.textContent = result.message;
      errorBox.hidden = false;
      submitBtn.disabled = false;
      submitBtn.innerHTML = '<i class="bi bi-box-arrow-in-right"></i> Sign In';
    }
    // On success, the central state's session change re-renders the whole
    // app (see app.js) — nothing else to do here.
  });

  document.getElementById('login-username')?.focus();
}

function escapeHtmlLite(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
