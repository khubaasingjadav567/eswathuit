// ==============================================================================
// eSwathu Team Management - Activity Settings View
// Spec Section 13: System configuration for daily submissions, deadlines,
// working days, holidays, approval workflows and attachment policies.
// ==============================================================================

import { TeamService } from '../../team/teamService.js?v=20261107a';
import { showToast } from '../../components/toast.js?v=20260917a';

export async function renderActivitySettingsView(root) {
  root.innerHTML = `
    <div class="team-container">
      <div class="team-header-row">
        <div>
          <h1>Activity Module Settings</h1>
          <p>Configure operational policies, deadlines, compliance rules, and review workflows.</p>
        </div>
        <div class="team-actions">
          <button class="btn-team-primary" id="btn-save-settings">
            <i class="bi bi-floppy-fill"></i> Save Settings
          </button>
        </div>
      </div>

      <div class="row g-4">
        <!-- Submission Policies -->
        <div class="col-lg-6">
          <div class="team-card h-100">
            <div class="team-card-header">
              <div class="team-card-title"><i class="bi bi-calendar-check text-primary"></i> Submission & Approval Rules</div>
            </div>
            <div class="team-card-body">
              <div class="mb-4">
                <label class="form-label fw-bold">Daily Submission Requirement</label>
                <div class="form-check form-switch">
                  <input class="form-check-input" type="checkbox" id="set-daily-req">
                  <label class="form-check-label" for="set-daily-req">Enforce mandatory daily activity logging for active team members</label>
                </div>
              </div>

              <div class="mb-4">
                <label class="form-label fw-bold">Daily Submission Deadline</label>
                <input type="time" class="form-control" id="set-deadline" style="max-width:200px;">
                <small class="text-muted">Expected cutoff time for daily activity submissions (default 19:30 IST).</small>
              </div>

              <div class="mb-4">
                <label class="form-label fw-bold">Mandatory Team Leader Approval</label>
                <div class="form-check form-switch">
                  <input class="form-check-input" type="checkbox" id="set-approval">
                  <label class="form-check-label" for="set-approval">Require Team Leader / Admin sign-off before submission is marked Approved</label>
                </div>
                <small class="text-muted">If disabled, submissions are auto-approved upon employee submit.</small>
              </div>

              <div class="mb-3">
                <label class="form-label fw-bold">Past-Date Activity Entry</label>
                <div class="form-check form-switch">
                  <input class="form-check-input" type="checkbox" id="set-past-entry">
                  <label class="form-check-label" for="set-past-entry">Allow members to log activities for previous dates</label>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Working Days & Working Hours -->
        <div class="col-lg-6">
          <div class="team-card h-100">
            <div class="team-card-header">
              <div class="team-card-title"><i class="bi bi-clock-history text-primary"></i> Working Schedule & Days</div>
            </div>
            <div class="team-card-body">
              <div class="mb-4">
                <label class="form-label fw-bold mb-2">Designated Working Days</label>
                <div class="d-flex flex-wrap gap-3">
                  <div class="form-check">
                    <input class="form-check-input wk-day-chk" type="checkbox" value="1" id="wk-1">
                    <label class="form-check-label" for="wk-1">Mon</label>
                  </div>
                  <div class="form-check">
                    <input class="form-check-input wk-day-chk" type="checkbox" value="2" id="wk-2">
                    <label class="form-check-label" for="wk-2">Tue</label>
                  </div>
                  <div class="form-check">
                    <input class="form-check-input wk-day-chk" type="checkbox" value="3" id="wk-3">
                    <label class="form-check-label" for="wk-3">Wed</label>
                  </div>
                  <div class="form-check">
                    <input class="form-check-input wk-day-chk" type="checkbox" value="4" id="wk-4">
                    <label class="form-check-label" for="wk-4">Thu</label>
                  </div>
                  <div class="form-check">
                    <input class="form-check-input wk-day-chk" type="checkbox" value="5" id="wk-5">
                    <label class="form-check-label" for="wk-5">Fri</label>
                  </div>
                  <div class="form-check">
                    <input class="form-check-input wk-day-chk" type="checkbox" value="6" id="wk-6">
                    <label class="form-check-label" for="wk-6">Sat</label>
                  </div>
                  <div class="form-check">
                    <input class="form-check-input wk-day-chk" type="checkbox" value="7" id="wk-7">
                    <label class="form-check-label" for="wk-7">Sun</label>
                  </div>
                </div>
                <small class="text-muted">Days outside this schedule will not flag missing submission compliance alerts.</small>
              </div>

              <div class="mb-4">
                <label class="form-label fw-bold">Attachment Policy</label>
                <div class="row g-2">
                  <div class="col-md-6">
                    <label class="form-label small text-muted">Max File Size (MB)</label>
                    <input type="number" class="form-control" id="set-max-size" min="1" max="50" value="10">
                  </div>
                  <div class="col-md-6">
                    <label class="form-label small text-muted">Allowed File Extensions</label>
                    <input type="text" class="form-control" id="set-extensions" value="pdf,png,jpg,jpeg,xlsx,docx">
                  </div>
                </div>
              </div>

              <div class="mb-3">
                <label class="form-label fw-bold">Official Holidays (JSON Format)</label>
                <textarea class="form-control font-monospace" id="set-holidays" rows="4" placeholder='[{"date":"2026-11-01","name":"Kannada Rajyotsava"}]'></textarea>
                <small class="text-muted">Enter list of official government holidays with <code>date</code> (YYYY-MM-DD) and <code>name</code>.</small>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  async function load() {
    try {
      const res = await TeamService.getSettings();
      const s = res.settings || {};

      document.getElementById('set-daily-req').checked = (s.daily_submission_required === 'true' || s.daily_submission_required === '1');
      document.getElementById('set-deadline').value = s.submission_deadline || '19:30';
      document.getElementById('set-approval').checked = (s.approval_mandatory === 'true' || s.approval_mandatory === '1');
      document.getElementById('set-past-entry').checked = (s.past_date_entry_allowed === 'true' || s.past_date_entry_allowed === '1');
      document.getElementById('set-max-size').value = s.max_attachment_size_mb || 10;
      document.getElementById('set-extensions').value = s.allowed_file_extensions || 'pdf,png,jpg,jpeg,xlsx,docx';
      document.getElementById('set-holidays').value = s.holidays || '[]';

      const workingDays = (s.working_days || '1,2,3,4,5,6').split(',').map((x) => x.trim());
      document.querySelectorAll('.wk-day-chk').forEach((chk) => {
        chk.checked = workingDays.includes(chk.value);
      });
    } catch (err) {
      showToast('Could not load settings: ' + err.message, 'danger');
    }
  }

  async function save() {
    const selectedDays = [];
    document.querySelectorAll('.wk-day-chk:checked').forEach((chk) => {
      selectedDays.push(chk.value);
    });

    const holidaysRaw = document.getElementById('set-holidays').value.trim();
    if (holidaysRaw) {
      try {
        JSON.parse(holidaysRaw);
      } catch (e) {
        showToast('Invalid JSON format in Holidays list: ' + e.message, 'warning');
        return;
      }
    }

    const payload = {
      daily_submission_required: document.getElementById('set-daily-req').checked ? 'true' : 'false',
      submission_deadline: document.getElementById('set-deadline').value,
      approval_mandatory: document.getElementById('set-approval').checked ? 'true' : 'false',
      past_date_entry_allowed: document.getElementById('set-past-entry').checked ? 'true' : 'false',
      working_days: selectedDays.join(','),
      max_attachment_size_mb: document.getElementById('set-max-size').value,
      allowed_file_extensions: document.getElementById('set-extensions').value.trim(),
      holidays: holidaysRaw || '[]',
    };

    try {
      await TeamService.saveSettings(payload);
      showToast('Activity settings saved successfully.', 'success');
    } catch (err) {
      showToast('Failed to save settings: ' + err.message, 'danger');
    }
  }

  document.getElementById('btn-save-settings')?.addEventListener('click', save);

  await load();
}

