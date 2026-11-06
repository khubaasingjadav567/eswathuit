<?php
// ==============================================================================
// eSwathu Team Activity Module - Database Migration Runner
// Runs idempotent schema creation and seeds initial data.
// Safe to run repeatedly; preserves existing tables and records.
// ==============================================================================

require_once __DIR__ . '/config.php';

$isCli = (php_sapi_name() === 'cli');

const VALID_IMPORT_TOKEN = '96f742679dd756f1f6d107b069900bc8761cc7d83cf012b7';

if (!$isCli) {
    header('Content-Type: application/json; charset=utf-8');
    // Security check: require import token or super admin header
    $token = $_SERVER['HTTP_X_IMPORT_TOKEN'] ?? $_GET['token'] ?? '';
    $user = $_SERVER['HTTP_X_USER_LOGIN'] ?? '';

    if (!hash_equals(VALID_IMPORT_TOKEN, (string)$token) && strtolower($user) !== 'admin') {
        http_response_code(403);
        echo json_encode(['ok' => false, 'error' => 'Unauthorized migration request']);
        exit;
    }
}

try {
    $pdo = getTeamDb();

    // 1. Execute SQL schema definitions
    $schemaStatements = [
        // team_activity_settings
        "CREATE TABLE IF NOT EXISTS `team_activity_settings` (
          `setting_key` VARCHAR(60) NOT NULL PRIMARY KEY,
          `setting_value` TEXT NOT NULL,
          `updated_by` VARCHAR(100) DEFAULT NULL,
          `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",

        // team_members
        "CREATE TABLE IF NOT EXISTS `team_members` (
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
          INDEX `idx_team_members_status` (`status`),
          INDEX `idx_team_members_role` (`role`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",

        // team_activity_categories
        "CREATE TABLE IF NOT EXISTS `team_activity_categories` (
          `id` INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
          `category_name` VARCHAR(100) NOT NULL UNIQUE,
          `description` VARCHAR(255) DEFAULT NULL,
          `display_order` SMALLINT UNSIGNED NOT NULL DEFAULT 0,
          `is_active` TINYINT(1) NOT NULL DEFAULT 1,
          `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          INDEX `idx_categories_active` (`is_active`, `display_order`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",

        // team_daily_submissions
        "CREATE TABLE IF NOT EXISTS `team_daily_submissions` (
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
          INDEX `idx_sub_date_status` (`submission_date`, `status`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",

        // team_daily_activities
        "CREATE TABLE IF NOT EXISTS `team_daily_activities` (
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
          INDEX `idx_act_date` (`activity_date`),
          INDEX `idx_act_member_date` (`member_id`, `activity_date`),
          INDEX `idx_act_category` (`category_id`),
          INDEX `idx_act_status` (`work_status`),
          INDEX `idx_act_issue` (`related_issue_id`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",

        // team_activity_attachments
        "CREATE TABLE IF NOT EXISTS `team_activity_attachments` (
          `id` INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
          `activity_id` INT UNSIGNED NOT NULL,
          `original_filename` VARCHAR(255) NOT NULL,
          `stored_filename` VARCHAR(255) NOT NULL,
          `file_path` VARCHAR(255) NOT NULL,
          `file_size_bytes` INT UNSIGNED NOT NULL,
          `mime_type` VARCHAR(100) NOT NULL,
          `uploaded_by` VARCHAR(100) NOT NULL,
          `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",

        // team_activity_reviews
        "CREATE TABLE IF NOT EXISTS `team_activity_reviews` (
          `id` INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
          `submission_id` INT UNSIGNED NOT NULL,
          `reviewer_id` INT UNSIGNED NOT NULL,
          `action` ENUM('APPROVED', 'REJECTED', 'RETURNED') NOT NULL,
          `remarks` TEXT DEFAULT NULL,
          `reviewed_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          INDEX `idx_rev_sub` (`submission_id`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",

        // team_activity_audit_logs
        "CREATE TABLE IF NOT EXISTS `team_activity_audit_logs` (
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
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",

        // team_calendar_events (Scheduled Events & Reminders)
        "CREATE TABLE IF NOT EXISTS `team_calendar_events` (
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
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
    ];

    foreach ($schemaStatements as $sql) {
        $pdo->exec($sql);
    }

    // 2. Seed Initial Categories
    $categories = [
        ['eSwathu Technical Support', 'Level-1/Level-2 support for field PDO/GP users on eSwathu portal', 1],
        ['Issue Verification', 'Verifying reported issue data against live portal and databases', 2],
        ['Issue Resolution', 'Applying fixes, data corrections, and backend resolution steps', 3],
        ['Developer Coordination', 'Escalating and coordinating bugs/enhancements with NIC development team', 4],
        ['Data Analysis', 'Analyzing ticket trends, repeat issues, and geographic backlogs', 5],
        ['Report Preparation', 'Preparing daily, weekly, and monthly status reports for leadership', 6],
        ['Training & Meetings', 'Internal PMU meetings, state review meetings, and user training sessions', 7],
        ['Field Visit', 'Inspecting district/taluk field offices or on-site support', 8],
        ['Documentation', 'Writing SOPs, user manuals, release notes, and technical guides', 9],
        ['Administrative Work', 'User provisioning, permissions, compliance follow-ups, and internal admin', 10],
        ['Other Activities', 'Miscellaneous operational tasks not covered by other categories', 11],
    ];

    $catStmt = $pdo->prepare("
        INSERT IGNORE INTO `team_activity_categories`
        (`category_name`, `description`, `display_order`, `is_active`)
        VALUES (:name, :desc, :order, 1)
    ");
    foreach ($categories as $cat) {
        $catStmt->execute([':name' => $cat[0], ':desc' => $cat[1], ':order' => $cat[2]]);
    }

    // 3. Seed Default Settings
    $settings = [
        'submission_deadline'     => '20:00',
        'working_days'            => '["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"]',
        'holidays'                => '[]',
        'allow_past_date_entry'   => 'true',
        'past_date_limit_days'    => '3',
        'approval_mandatory'      => 'true',
        'reminder_enabled'        => 'true',
        'reminder_time'           => '18:00',
        'max_attachment_size_mb'  => '5',
        'allowed_attachment_types'=> '["pdf","png","jpg","jpeg","xlsx","docx"]',
    ];

    $setStmt = $pdo->prepare("
        INSERT IGNORE INTO `team_activity_settings` (`setting_key`, `setting_value`, `updated_by`)
        VALUES (:k, :v, 'system')
    ");
    foreach ($settings as $k => $v) {
        $setStmt->execute([':k' => $k, ':v' => $v]);
    }

    // 4. Auto-seed team_members from existing users table
    // 4. Provision / Sync Team Members from data/users.json (PMU_TEAM and DPMU accounts)
    $usersJsonPaths = [
        __DIR__ . '/../../data/users.json',
        '/home/u278446798/domains/khubaasing.in/public_html/eswathuit/data/users.json',
    ];
    $usersList = [];
    foreach ($usersJsonPaths as $p) {
        if (file_exists($p)) {
            $raw = file_get_contents($p);
            $parsed = json_decode($raw, true);
            if (isset($parsed['users']) && is_array($parsed['users'])) {
                $usersList = $parsed['users'];
                break;
            }
        }
    }

    if (empty($usersList)) {
        // Fallback to database users table
        $usersList = $pdo->query("SELECT * FROM `users` WHERE `active` = 1")->fetchAll();
    }

    $insMem = $pdo->prepare("
        INSERT INTO `team_members`
        (`login_id`, `member_name`, `employee_id`, `designation`, `department`, `role`, `status`)
        VALUES (:login, :name, :empid, :desig, :dept, :role, 'ACTIVE')
        ON DUPLICATE KEY UPDATE
          `member_name` = VALUES(`member_name`),
          `employee_id` = VALUES(`employee_id`),
          `designation` = VALUES(`designation`),
          `department`  = VALUES(`department`),
          `role`        = VALUES(`role`),
          `status`      = 'ACTIVE'
    ");

    $seededMembers = 0;
    foreach ($usersList as $u) {
        $loginId = $u['username'] ?? $u['login_id'] ?? '';
        if ($loginId === '') continue;

        $role = 'TEAM_MEMBER';
        $desig = 'Support Engineer';
        $dept = 'eSwathu Operations';
        $empId = null;
        $name = ucwords(str_replace('_', ' ', $loginId));

        if (strtolower($loginId) === 'admin' || (isset($u['role']) && strtoupper($u['role']) === 'SUPER_ADMIN')) {
            $role = 'SUPER_ADMIN';
            $name = 'Admin (State PMU)';
            $desig = 'Super Administrator';
            $dept = 'State PMU Karnataka';
        } elseif (preg_match('/^pmu_team_1$/i', $loginId)) {
            $div = $u['division'] ?? 'Kalaburagi';
            $role = 'TEAM_LEADER';
            $name = "PMU Team 1 ($div)";
            $empId = 'PMU-01';
            $desig = 'Team Lead';
            $dept = "$div Division PMU";
        } elseif (preg_match('/^pmu_team_6$/i', $loginId)) {
            $div = $u['division'] ?? 'Bengaluru';
            $role = 'TEAM_LEADER';
            $name = "PMU Team 6 ($div)";
            $empId = 'PMU-06';
            $desig = 'Team Lead';
            $dept = "$div Division PMU";
        } elseif (preg_match('/^pmu_team_(\d+)$/i', $loginId, $m)) {
            $div = $u['division'] ?? 'Operations';
            $role = 'TEAM_MEMBER';
            $num = $m[1];
            $name = "PMU Team $num ($div)";
            $empId = "PMU-0$num";
            $desig = 'Division Support Engineer';
            $dept = "$div Division PMU";
        } else {
            // Skip non-PMU users (e.g. dpmu_ will be mapped later)
            continue;
        }

        $insMem->execute([
            ':login' => $loginId,
            ':name'  => $name,
            ':empid' => $empId,
            ':desig' => $desig,
            ':dept'  => $dept,
            ':role'  => $role,
        ]);
        $seededMembers++;
    }

    // 6. Seed Sample Calendar Events (if table empty)
    $eventCount = (int)$pdo->query("SELECT COUNT(*) FROM `team_calendar_events`")->fetchColumn();
    if ($eventCount === 0) {
        $adminId = (int)$pdo->query("SELECT id FROM `team_members` WHERE LOWER(login_id) = 'admin' LIMIT 1")->fetchColumn() ?: 1;
        $leadId = (int)$pdo->query("SELECT id FROM `team_members` WHERE LOWER(login_id) = 'pmu_team_1' LIMIT 1")->fetchColumn() ?: 6;

        $sampleEvents = [
            [
                'title'           => 'State PMU Weekly Operations & Backlog Review',
                'event_type'      => 'MEETING',
                'start_date'      => date('Y-m-d', strtotime('+1 day')),
                'start_time'      => '10:30:00',
                'end_time'        => '12:00:00',
                'is_all_day'      => 0,
                'location'        => 'State PMU Conference Hall / Google Meet',
                'meeting_link'    => 'https://meet.google.com/pmu-state-sync',
                'description'     => 'Weekly operational review of open tickets, taluk backlog aging, and DPMU coordination.',
                'category_id'     => 7,
                'created_by'      => $adminId,
                'assigned_to'     => null,
                'target_scope'    => 'ALL_TEAM',
                'has_reminder'    => 1,
                'reminder_timing' => '1_HOUR',
                'priority'        => 'HIGH',
                'color_code'      => '#2563eb'
            ],
            [
                'title'           => 'eSwathu GP User Refresher Training (Belagavi Taluks)',
                'event_type'      => 'TRAINING',
                'start_date'      => date('Y-m-d', strtotime('+3 days')),
                'start_time'      => '14:00:00',
                'end_time'        => '16:30:00',
                'is_all_day'      => 0,
                'location'        => 'Zilla Panchayat Belagavi',
                'meeting_link'    => null,
                'description'     => 'Hands-on session for GP computer operators on property entry validation & mutation workflows.',
                'category_id'     => 7,
                'created_by'      => $leadId,
                'assigned_to'     => $leadId,
                'target_scope'    => 'DIVISION',
                'target_division' => 'Belagavi',
                'has_reminder'    => 1,
                'reminder_timing' => '1_DAY',
                'priority'        => 'NORMAL',
                'color_code'      => '#059669'
            ],
            [
                'title'           => 'NIC Development Team Sync - Bug Fixes & API Patch',
                'event_type'      => 'MEETING',
                'start_date'      => date('Y-m-d', strtotime('+5 days')),
                'start_time'      => '11:00:00',
                'end_time'        => '12:00:00',
                'is_all_day'      => 0,
                'location'        => 'NIC Center Bengaluru / VC',
                'meeting_link'    => 'https://meet.google.com/nic-eswathu-dev',
                'description'     => 'Coordination on recurring login timeout bugs, schema updates, and export performance.',
                'category_id'     => 4,
                'created_by'      => $adminId,
                'assigned_to'     => null,
                'target_scope'    => 'ALL_TEAM',
                'has_reminder'    => 1,
                'reminder_timing' => '30_MIN',
                'priority'        => 'URGENT',
                'color_code'      => '#7c3aed'
            ]
        ];

        $insEvt = $pdo->prepare("
            INSERT INTO `team_calendar_events`
            (`title`, `event_type`, `start_date`, `start_time`, `end_time`, `is_all_day`, `location`, 
             `meeting_link`, `description`, `category_id`, `created_by`, `assigned_to`, `target_scope`, 
             `target_division`, `has_reminder`, `reminder_timing`, `priority`, `color_code`)
            VALUES (:title, :event_type, :start_date, :start_time, :end_time, :is_all_day, :location,
                    :meeting_link, :description, :category_id, :created_by, :assigned_to, :target_scope,
                    :target_division, :has_reminder, :reminder_timing, :priority, :color_code)
        ");
        foreach ($sampleEvents as $se) {
            $insEvt->execute([
                ':title'           => $se['title'],
                ':event_type'      => $se['event_type'],
                ':start_date'      => $se['start_date'],
                ':start_time'      => $se['start_time'],
                ':end_time'        => $se['end_time'],
                ':is_all_day'      => $se['is_all_day'],
                ':location'        => $se['location'],
                ':meeting_link'    => $se['meeting_link'],
                ':description'     => $se['description'],
                ':category_id'     => $se['category_id'],
                ':created_by'      => $se['created_by'],
                ':assigned_to'     => $se['assigned_to'],
                ':target_scope'    => $se['target_scope'],
                ':target_division' => $se['target_division'] ?? null,
                ':has_reminder'    => $se['has_reminder'],
                ':reminder_timing' => $se['reminder_timing'],
                ':priority'        => $se['priority'],
                ':color_code'      => $se['color_code'],
            ]);
        }
    }

    // 5. Gather Counts for Verification
    $verification = [];
    $teamTables = [
        'team_activity_settings',
        'team_members',
        'team_activity_categories',
        'team_daily_submissions',
        'team_daily_activities',
        'team_activity_attachments',
        'team_activity_reviews',
        'team_activity_audit_logs',
        'team_calendar_events'
    ];
    foreach ($teamTables as $tbl) {
        $verification[$tbl] = (int)$pdo->query("SELECT COUNT(*) FROM `$tbl`")->fetchColumn();
    }

    $existingIntact = [];
    foreach (['users', 'settings', 'audit_log', 'gp_master'] as $tbl) {
        $existingIntact[$tbl] = (int)$pdo->query("SELECT COUNT(*) FROM `$tbl`")->fetchColumn();
    }

    $result = [
        'ok'             => true,
        'message'        => 'Team Daily Work Activity Module migration completed successfully.',
        'team_tables'    => $verification,
        'existing_tables'=> $existingIntact,
        'seeded_members' => $seededMembers,
        'timestamp'      => date('c')
    ];

    if ($isCli) {
        echo "=== MIGRATION COMPLETE ===\n";
        echo json_encode($result, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n";
    } else {
        echo json_encode($result, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
    }

} catch (Exception $e) {
    if ($isCli) {
        echo "Migration Error: " . $e->getMessage() . "\n";
    } else {
        http_response_code(500);
        echo json_encode(['ok' => false, 'error' => $e->getMessage()]);
    }
}
