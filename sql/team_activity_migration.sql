-- ==============================================================================
-- eSwathu Issue Tracking Reporter - Team Activity Management Module Migration
-- Target Database: u278446798_eswathu
-- Tables Created:
--   1. team_activity_settings
--   2. team_members
--   3. team_activity_categories
--   4. team_daily_submissions
--   5. team_daily_activities
--   6. team_activity_attachments
--   7. team_activity_reviews
--   8. team_activity_audit_logs
-- ==============================================================================

-- 1. Configuration & Rules
CREATE TABLE IF NOT EXISTS `team_activity_settings` (
  `setting_key` VARCHAR(60) NOT NULL PRIMARY KEY,
  `setting_value` TEXT NOT NULL,
  `updated_by` VARCHAR(100) DEFAULT NULL,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Team Members (linked to login_id from users table)
CREATE TABLE IF NOT EXISTS `team_members` (
  `id` INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  `login_id` VARCHAR(100) NOT NULL UNIQUE,
  `member_name` VARCHAR(150) NOT NULL,
  `employee_id` VARCHAR(50) DEFAULT NULL,
  `designation` VARCHAR(100) NOT NULL,
  `department` VARCHAR(100) NOT NULL DEFAULT 'eSwathu Operations',
  `role` ENUM('SUPER_ADMIN', 'ADMIN', 'TEAM_LEADER', 'TEAM_MEMBER') NOT NULL DEFAULT 'TEAM_MEMBER',
  `reports_to` INT UNSIGNED DEFAULT NULL,
  `status` ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `fk_team_member_leader` FOREIGN KEY (`reports_to`) REFERENCES `team_members` (`id`) ON DELETE SET NULL,
  INDEX `idx_team_members_status` (`status`),
  INDEX `idx_team_members_role` (`role`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Work Categories
CREATE TABLE IF NOT EXISTS `team_activity_categories` (
  `id` INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  `category_name` VARCHAR(100) NOT NULL UNIQUE,
  `description` VARCHAR(255) DEFAULT NULL,
  `display_order` SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX `idx_categories_active` (`is_active`, `display_order`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Daily Submissions (Header record for a member's daily activities)
CREATE TABLE IF NOT EXISTS `team_daily_submissions` (
  `id` INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  `member_id` INT UNSIGNED NOT NULL,
  `submission_date` DATE NOT NULL,
  `total_hours` DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  `activity_count` SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  `status` ENUM('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED') NOT NULL DEFAULT 'DRAFT',
  `submitted_at` DATETIME DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY `uk_member_date` (`member_id`, `submission_date`),
  CONSTRAINT `fk_submission_member` FOREIGN KEY (`member_id`) REFERENCES `team_members` (`id`) ON DELETE CASCADE,
  INDEX `idx_sub_date_status` (`submission_date`, `status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Daily Activities (Line items)
CREATE TABLE IF NOT EXISTS `team_daily_activities` (
  `id` INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  `submission_id` INT UNSIGNED NOT NULL,
  `member_id` INT UNSIGNED NOT NULL,
  `activity_date` DATE NOT NULL,
  `category_id` INT UNSIGNED NOT NULL,
  `title` VARCHAR(255) NOT NULL,
  `description` TEXT NOT NULL,
  `start_time` TIME NOT NULL,
  `end_time` TIME NOT NULL,
  `time_spent_minutes` INT UNSIGNED NOT NULL,
  `work_status` ENUM('Completed', 'In Progress', 'Pending', 'On Hold') NOT NULL DEFAULT 'In Progress',
  `related_issue_id` VARCHAR(50) DEFAULT NULL,
  `remarks` TEXT DEFAULT NULL,
  `is_deleted` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `fk_act_submission` FOREIGN KEY (`submission_id`) REFERENCES `team_daily_submissions` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_act_member` FOREIGN KEY (`member_id`) REFERENCES `team_members` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_act_category` FOREIGN KEY (`category_id`) REFERENCES `team_activity_categories` (`id`) ON DELETE RESTRICT,
  INDEX `idx_act_date` (`activity_date`),
  INDEX `idx_act_member_date` (`member_id`, `activity_date`),
  INDEX `idx_act_category` (`category_id`),
  INDEX `idx_act_status` (`work_status`),
  INDEX `idx_act_issue` (`related_issue_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. Attachments
CREATE TABLE IF NOT EXISTS `team_activity_attachments` (
  `id` INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  `activity_id` INT UNSIGNED NOT NULL,
  `original_filename` VARCHAR(255) NOT NULL,
  `stored_filename` VARCHAR(255) NOT NULL,
  `file_path` VARCHAR(255) NOT NULL,
  `file_size_bytes` INT UNSIGNED NOT NULL,
  `mime_type` VARCHAR(100) NOT NULL,
  `uploaded_by` VARCHAR(100) NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT `fk_att_activity` FOREIGN KEY (`activity_id`) REFERENCES `team_daily_activities` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. Reviews & Approvals
CREATE TABLE IF NOT EXISTS `team_activity_reviews` (
  `id` INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  `submission_id` INT UNSIGNED NOT NULL,
  `reviewer_id` INT UNSIGNED NOT NULL,
  `action` ENUM('APPROVED', 'REJECTED', 'RETURNED') NOT NULL,
  `remarks` TEXT DEFAULT NULL,
  `reviewed_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT `fk_rev_submission` FOREIGN KEY (`submission_id`) REFERENCES `team_daily_submissions` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_rev_reviewer` FOREIGN KEY (`reviewer_id`) REFERENCES `team_members` (`id`) ON DELETE CASCADE,
  INDEX `idx_rev_sub` (`submission_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8. Audit Logs
CREATE TABLE IF NOT EXISTS `team_activity_audit_logs` (
  `id` BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  `entity_type` VARCHAR(50) NOT NULL,
  `entity_id` INT UNSIGNED NOT NULL,
  `action` VARCHAR(50) NOT NULL,
  `old_values` LONGTEXT DEFAULT NULL,
  `new_values` LONGTEXT DEFAULT NULL,
  `performed_by` VARCHAR(100) NOT NULL,
  `ip_address` VARCHAR(45) DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_audit_entity` (`entity_type`, `entity_id`),
  INDEX `idx_audit_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9. Scheduled Calendar Events & Reminders
CREATE TABLE IF NOT EXISTS `team_calendar_events` (
  `id` INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  `title` VARCHAR(200) NOT NULL,
  `event_type` ENUM('MEETING', 'TRAINING', 'FIELD_VISIT', 'DEADLINE', 'RELEASE', 'REVIEW', 'OTHER') NOT NULL DEFAULT 'MEETING',
  `start_date` DATE NOT NULL,
  `end_date` DATE DEFAULT NULL,
  `start_time` TIME DEFAULT NULL,
  `end_time` TIME DEFAULT NULL,
  `is_all_day` TINYINT(1) NOT NULL DEFAULT 0,
  `location` VARCHAR(255) DEFAULT NULL,
  `meeting_link` VARCHAR(500) DEFAULT NULL,
  `description` TEXT DEFAULT NULL,
  `category_id` INT UNSIGNED DEFAULT NULL,
  `created_by` INT UNSIGNED NOT NULL,
  `assigned_to` INT UNSIGNED DEFAULT NULL,
  `target_scope` ENUM('ALL_TEAM', 'DIVISION', 'INDIVIDUAL') NOT NULL DEFAULT 'ALL_TEAM',
  `target_division` VARCHAR(100) DEFAULT NULL,
  `has_reminder` TINYINT(1) NOT NULL DEFAULT 1,
  `reminder_timing` ENUM('AT_TIME', '15_MIN', '30_MIN', '1_HOUR', '1_DAY', '2_DAYS') NOT NULL DEFAULT '1_HOUR',
  `priority` ENUM('NORMAL', 'HIGH', 'URGENT') NOT NULL DEFAULT 'NORMAL',
  `color_code` VARCHAR(20) NOT NULL DEFAULT '#2563eb',
  `is_completed` TINYINT(1) NOT NULL DEFAULT 0,
  `completed_at` DATETIME DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX `idx_events_date` (`start_date`, `end_date`),
  INDEX `idx_events_assigned` (`assigned_to`),
  INDEX `idx_events_scope` (`target_scope`),
  INDEX `idx_events_completed` (`is_completed`),
  CONSTRAINT `fk_events_created_by` FOREIGN KEY (`created_by`) REFERENCES `team_members` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ==============================================================================
-- SEED DATA
-- ==============================================================================

-- Initial 11 Work Categories
INSERT IGNORE INTO `team_activity_categories` (`id`, `category_name`, `description`, `display_order`, `is_active`) VALUES
(1, 'eSwathu Technical Support', 'Level-1/Level-2 support for field PDO/GP users on eSwathu portal', 1, 1),
(2, 'Issue Verification', 'Verifying reported issue data against live portal and databases', 2, 1),
(3, 'Issue Resolution', 'Applying fixes, data corrections, and backend resolution steps', 3, 1),
(4, 'Developer Coordination', 'Escalating and coordinating bugs/enhancements with NIC development team', 4, 1),
(5, 'Data Analysis', 'Analyzing ticket trends, repeat issues, and geographic backlogs', 5, 1),
(6, 'Report Preparation', 'Preparing daily, weekly, and monthly status reports for leadership', 6, 1),
(7, 'Training & Meetings', 'Internal PMU meetings, state review meetings, and user training sessions', 7, 1),
(8, 'Field Visit', 'Inspecting district/taluk field offices or on-site support', 8, 1),
(9, 'Documentation', 'Writing SOPs, user manuals, release notes, and technical guides', 9, 1),
(10, 'Administrative Work', 'User provisioning, permissions, compliance follow-ups, and internal admin', 10, 1),
(11, 'Other Activities', 'Miscellaneous operational tasks not covered by other categories', 11, 1);

-- Default Activity Settings
INSERT IGNORE INTO `team_activity_settings` (`setting_key`, `setting_value`, `updated_by`) VALUES
('submission_deadline', '20:00', 'system'),
('working_days', '[\"Monday\",\"Tuesday\",\"Wednesday\",\"Thursday\",\"Friday\",\"Saturday\"]', 'system'),
('holidays', '[]', 'system'),
('allow_past_date_entry', 'true', 'system'),
('past_date_limit_days', '3', 'system'),
('approval_mandatory', 'true', 'system'),
('reminder_enabled', 'true', 'system'),
('reminder_time', '18:00', 'system'),
('max_attachment_size_mb', '5', 'system'),
('allowed_attachment_types', '[\"pdf\",\"png\",\"jpg\",\"jpeg\",\"xlsx\",\"docx\"]', 'system');

