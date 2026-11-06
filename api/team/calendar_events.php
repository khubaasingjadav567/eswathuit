<?php
// ==============================================================================
// eSwathu Team Activity Module - Scheduled Calendar Events & Reminders API
// Spec § 10 Calendar Extension:
//   - Schedule upcoming events, meetings, GP trainings, field visits, deadlines
//   - Configurable reminder options (15m, 30m, 1h, 1d, 2d before)
//   - Agenda & active reminder retrieval
//   - One-click conversion of completed events into daily activity logs
// ==============================================================================

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/auth_check.php';

header('Content-Type: application/json; charset=utf-8');

$pdo = getTeamDb();
$method = $_SERVER['REQUEST_METHOD'];

if ($method === 'GET') {
    $current = requireAuth();

    $startDate = trim($_GET['start_date'] ?? date('Y-m-01'));
    $endDate   = trim($_GET['end_date'] ?? date('Y-m-t', strtotime('+1 month')));
    $memberId  = isset($_GET['member_id']) && $_GET['member_id'] !== '' ? (int)$_GET['member_id'] : null;
    $eventType = trim($_GET['event_type'] ?? '');
    $status    = trim($_GET['status'] ?? 'all'); // 'all', 'upcoming', 'completed'
    $remindersOnly = (isset($_GET['reminders_only']) && ($_GET['reminders_only'] === '1' || $_GET['reminders_only'] === 'true'));

    $where = ["e.start_date <= :end_date AND (e.end_date IS NULL OR e.end_date >= :start_date)"];
    $params = [':start_date' => $startDate, ':end_date' => $endDate];

    // Scope check: Admins and Leaders see all team/division events. Members see public events + events assigned to them.
    $isAdminOrLeader = in_array($current['role'], ['SUPER_ADMIN', 'ADMIN', 'TEAM_LEADER']);
    if (!$isAdminOrLeader) {
        $where[] = "(e.target_scope = 'ALL_TEAM' OR e.assigned_to = :my_id OR e.created_by = :my_id2)";
        $params[':my_id'] = $current['id'];
        $params[':my_id2'] = $current['id'];
    } elseif ($memberId) {
        $where[] = "(e.assigned_to = :filter_mid OR e.created_by = :filter_mid2)";
        $params[':filter_mid'] = $memberId;
        $params[':filter_mid2'] = $memberId;
    }

    if ($eventType !== '') {
        $where[] = "e.event_type = :etype";
        $params[':etype'] = $eventType;
    }

    if ($status === 'completed') {
        $where[] = "e.is_completed = 1";
    } elseif ($status === 'upcoming') {
        $where[] = "e.is_completed = 0 AND e.start_date >= CURDATE()";
    }

    if ($remindersOnly) {
        $where[] = "e.has_reminder = 1 AND e.is_completed = 0";
    }

    $whereClause = implode(' AND ', $where);

    $sql = "
        SELECT 
            e.id,
            e.title,
            e.event_type,
            e.start_date,
            e.end_date,
            e.start_time,
            e.end_time,
            e.is_all_day,
            e.location,
            e.meeting_link,
            e.description,
            e.category_id,
            c.category_name,
            e.created_by,
            creator.member_name AS creator_name,
            e.assigned_to,
            assignee.member_name AS assignee_name,
            e.target_scope,
            e.target_division,
            e.has_reminder,
            e.reminder_timing,
            e.priority,
            e.color_code,
            e.is_completed,
            e.completed_at,
            e.created_at,
            CASE 
                WHEN e.start_date = CURDATE() THEN 1 
                ELSE 0 
            END AS is_today,
            CASE 
                WHEN e.is_completed = 0 AND e.start_date < CURDATE() THEN 1 
                ELSE 0 
            END AS is_overdue
        FROM `team_calendar_events` e
        LEFT JOIN `team_activity_categories` c ON e.category_id = c.id
        LEFT JOIN `team_members` creator ON e.created_by = creator.id
        LEFT JOIN `team_members` assignee ON e.assigned_to = assignee.id
        WHERE $whereClause
        ORDER BY e.start_date ASC, e.start_time ASC, e.priority DESC
    ";

    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $events = $stmt->fetchAll();

    // Active reminders for Today and upcoming within 24 hours
    $activeReminders = array_values(array_filter($events, function($evt) {
        return (int)$evt['has_reminder'] === 1 && (int)$evt['is_completed'] === 0 && ((int)$evt['is_today'] === 1 || (int)$evt['is_overdue'] === 1);
    }));

    sendJson([
        'events'           => $events,
        'active_reminders' => $activeReminders,
        'total_count'      => count($events),
        'start_date'       => $startDate,
        'end_date'         => $endDate
    ]);
}

if ($method === 'POST') {
    $current = requireAuth();
    $body = getJsonBody();
    $action = $body['action'] ?? 'save_event';

    // 1. SAVE EVENT (Create or Update)
    if ($action === 'save_event' || $action === 'save') {
        requireTeamLeaderOrAdmin();

        $id = isset($body['id']) && $body['id'] !== '' ? (int)$body['id'] : null;
        $title = trim($body['title'] ?? '');
        $eventType = strtoupper(trim($body['event_type'] ?? 'MEETING'));
        $startDate = trim($body['start_date'] ?? date('Y-m-d'));
        $endDate = !empty($body['end_date']) ? trim($body['end_date']) : null;
        $startTime = !empty($body['start_time']) ? trim($body['start_time']) : null;
        $endTime = !empty($body['end_time']) ? trim($body['end_time']) : null;
        $isAllDay = !empty($body['is_all_day']) ? 1 : 0;
        $location = trim($body['location'] ?? '') ?: null;
        $meetingLink = trim($body['meeting_link'] ?? '') ?: null;
        $description = trim($body['description'] ?? '') ?: null;
        $categoryId = !empty($body['category_id']) ? (int)$body['category_id'] : null;
        $assignedTo = !empty($body['assigned_to']) ? (int)$body['assigned_to'] : null;
        $targetScope = strtoupper(trim($body['target_scope'] ?? 'ALL_TEAM'));
        $targetDivision = trim($body['target_division'] ?? '') ?: null;
        $hasReminder = isset($body['has_reminder']) ? (int)(bool)$body['has_reminder'] : 1;
        $reminderTiming = strtoupper(trim($body['reminder_timing'] ?? '1_HOUR'));
        $priority = strtoupper(trim($body['priority'] ?? 'NORMAL'));
        $colorCode = trim($body['color_code'] ?? '#2563eb');

        if ($title === '' || $startDate === '') {
            sendError('Event Title and Start Date are required.');
        }

        $validTypes = ['MEETING', 'TRAINING', 'FIELD_VISIT', 'DEADLINE', 'RELEASE', 'REVIEW', 'OTHER'];
        if (!in_array($eventType, $validTypes)) {
            $eventType = 'MEETING';
        }

        $validPriorities = ['NORMAL', 'HIGH', 'URGENT'];
        if (!in_array($priority, $validPriorities)) {
            $priority = 'NORMAL';
        }

        $validTimings = ['AT_TIME', '15_MIN', '30_MIN', '1_HOUR', '1_DAY', '2_DAYS'];
        if (!in_array($reminderTiming, $validTimings)) {
            $reminderTiming = '1_HOUR';
        }

        if ($id) {
            // Update
            $oldStmt = $pdo->prepare("SELECT * FROM `team_calendar_events` WHERE id = :id");
            $oldStmt->execute([':id' => $id]);
            $old = $oldStmt->fetch();
            if (!$old) sendError('Scheduled event not found.');

            $stmt = $pdo->prepare("
                UPDATE `team_calendar_events`
                SET title = :title, event_type = :etype, start_date = :sdate, end_date = :edate,
                    start_time = :stime, end_time = :etime, is_all_day = :allday, location = :loc,
                    meeting_link = :mlink, description = :desc, category_id = :cid, assigned_to = :assigned,
                    target_scope = :scope, target_division = :div, has_reminder = :hrem,
                    reminder_timing = :rtiming, priority = :prio, color_code = :color, updated_at = NOW()
                WHERE id = :id
            ");
            $stmt->execute([
                ':title'    => $title,
                ':etype'    => $eventType,
                ':sdate'    => $startDate,
                ':edate'    => $endDate,
                ':stime'    => $startTime,
                ':etime'    => $endTime,
                ':allday'   => $isAllDay,
                ':loc'      => $location,
                ':mlink'    => $meetingLink,
                ':desc'     => $description,
                ':cid'      => $categoryId,
                ':assigned' => $assignedTo,
                ':scope'    => $targetScope,
                ':div'      => $targetDivision,
                ':hrem'     => $hasReminder,
                ':rtiming'  => $reminderTiming,
                ':prio'     => $priority,
                ':color'    => $colorCode,
                ':id'       => $id
            ]);
            logAudit($pdo, 'calendar_event', $id, 'UPDATE', $old, $body, $current['login_id']);
            sendJson(['message' => 'Event updated successfully.', 'id' => $id]);
        } else {
            // Insert
            $stmt = $pdo->prepare("
                INSERT INTO `team_calendar_events`
                (`title`, `event_type`, `start_date`, `end_date`, `start_time`, `end_time`, `is_all_day`,
                 `location`, `meeting_link`, `description`, `category_id`, `created_by`, `assigned_to`,
                 `target_scope`, `target_division`, `has_reminder`, `reminder_timing`, `priority`, `color_code`)
                VALUES (:title, :etype, :sdate, :edate, :stime, :etime, :allday, :loc, :mlink, :desc,
                        :cid, :creator, :assigned, :scope, :div, :hrem, :rtiming, :prio, :color)
            ");
            $stmt->execute([
                ':title'    => $title,
                ':etype'    => $eventType,
                ':sdate'    => $startDate,
                ':edate'    => $endDate,
                ':stime'    => $startTime,
                ':etime'    => $endTime,
                ':allday'   => $isAllDay,
                ':loc'      => $location,
                ':mlink'    => $meetingLink,
                ':desc'     => $description,
                ':cid'      => $categoryId,
                ':creator'  => $current['id'],
                ':assigned' => $assignedTo,
                ':scope'    => $targetScope,
                ':div'      => $targetDivision,
                ':hrem'     => $hasReminder,
                ':rtiming'  => $reminderTiming,
                ':prio'     => $priority,
                ':color'    => $colorCode,
            ]);
            $newId = (int)$pdo->lastInsertId();
            logAudit($pdo, 'calendar_event', $newId, 'CREATE', null, $body, $current['login_id']);
            sendJson(['message' => 'Event scheduled successfully.', 'id' => $newId]);
        }
    }

    // 2. DELETE EVENT
    if ($action === 'delete_event') {
        requireTeamLeaderOrAdmin();
        $id = (int)($body['id'] ?? 0);
        if (!$id) sendError('Invalid event ID.');

        $evtStmt = $pdo->prepare("SELECT * FROM `team_calendar_events` WHERE id = :id");
        $evtStmt->execute([':id' => $id]);
        $evt = $evtStmt->fetch();
        if (!$evt) sendError('Event not found.');

        $del = $pdo->prepare("DELETE FROM `team_calendar_events` WHERE id = :id");
        $del->execute([':id' => $id]);
        logAudit($pdo, 'calendar_event', $id, 'DELETE', $evt, null, $current['login_id']);
        sendJson(['message' => 'Scheduled event deleted successfully.', 'id' => $id]);
    }

    // 3. TOGGLE COMPLETED
    if ($action === 'toggle_complete') {
        $id = (int)($body['id'] ?? 0);
        if (!$id) sendError('Invalid event ID.');

        $evtStmt = $pdo->prepare("SELECT * FROM `team_calendar_events` WHERE id = :id");
        $evtStmt->execute([':id' => $id]);
        $evt = $evtStmt->fetch();
        if (!$evt) sendError('Event not found.');

        $newCompleted = (int)$evt['is_completed'] === 1 ? 0 : 1;
        $completedAt = $newCompleted ? date('Y-m-d H:i:s') : null;

        $upd = $pdo->prepare("UPDATE `team_calendar_events` SET is_completed = :c, completed_at = :cat, updated_at = NOW() WHERE id = :id");
        $upd->execute([':c' => $newCompleted, ':cat' => $completedAt, ':id' => $id]);

        logAudit($pdo, 'calendar_event', $id, 'STATUS_CHANGE', $evt, ['is_completed' => $newCompleted], $current['login_id']);
        sendJson(['message' => $newCompleted ? 'Event marked as completed.' : 'Event marked as pending.', 'is_completed' => $newCompleted]);
    }

    // 4. CONVERT COMPLETED EVENT TO DAILY ACTIVITY (One-Click Log)
    if ($action === 'convert_to_activity') {
        $id = (int)($body['id'] ?? 0);
        if (!$id) sendError('Invalid event ID.');

        $evtStmt = $pdo->prepare("SELECT * FROM `team_calendar_events` WHERE id = :id");
        $evtStmt->execute([':id' => $id]);
        $evt = $evtStmt->fetch();
        if (!$evt) sendError('Event not found.');

        $actDate = $evt['start_date'];
        $startTime = $evt['start_time'] ? substr($evt['start_time'], 0, 5) : '10:00';
        $endTime = $evt['end_time'] ? substr($evt['end_time'], 0, 5) : '11:00';

        $sMins = strtotime("1970-01-01 $startTime");
        $eMins = strtotime("1970-01-01 $endTime");
        $durationMins = ($eMins && $sMins && $eMins > $sMins) ? (int)round(($eMins - $sMins) / 60) : 60;

        $categoryId = (int)($evt['category_id'] ?: 7); // Default to Training & Meetings (7)
        $title = $evt['title'];
        $desc = trim(($evt['description'] ?? '') . ($evt['location'] ? " | Venue: " . $evt['location'] : ''));

        // Ensure daily submission header exists for member on this date
        $subStmt = $pdo->prepare("
            INSERT INTO `team_daily_submissions` (`member_id`, `submission_date`, `status`)
            VALUES (:mid, :dt, 'DRAFT')
            ON DUPLICATE KEY UPDATE `id` = LAST_INSERT_ID(`id`)
        ");
        $subStmt->execute([':mid' => $current['id'], ':dt' => $actDate]);
        $submissionId = (int)$pdo->lastInsertId();

        // Insert into team_daily_activities
        $insAct = $pdo->prepare("
            INSERT INTO `team_daily_activities`
            (`submission_id`, `member_id`, `activity_date`, `category_id`, `title`, `description`, 
             `start_time`, `end_time`, `time_spent_minutes`, `work_status`, `remarks`)
            VALUES (:sid, :mid, :dt, :cid, :title, :desc, :st, :et, :mins, 'Completed', 'Logged from scheduled calendar event')
        ");
        $insAct->execute([
            ':sid'   => $submissionId,
            ':mid'   => $current['id'],
            ':dt'    => $actDate,
            ':cid'   => $categoryId,
            ':title' => $title,
            ':desc'  => $desc,
            ':st'    => $startTime,
            ':et'    => $endTime,
            ':mins'  => $durationMins
        ]);
        $newActId = (int)$pdo->lastInsertId();

        // Mark the event completed as well
        $pdo->prepare("UPDATE `team_calendar_events` SET is_completed = 1, completed_at = NOW() WHERE id = :id")->execute([':id' => $id]);

        // Update totals
        $totStmt = $pdo->prepare("
            SELECT COUNT(*) AS cnt, COALESCE(SUM(time_spent_minutes), 0) AS total_mins
            FROM `team_daily_activities`
            WHERE submission_id = :sid AND is_deleted = 0
        ");
        $totStmt->execute([':sid' => $submissionId]);
        $tot = $totStmt->fetch();
        $hrs = round($tot['total_mins'] / 60, 2);

        $pdo->prepare("UPDATE `team_daily_submissions` SET activity_count = :cnt, total_hours = :hrs, updated_at = NOW() WHERE id = :sid")
            ->execute([':cnt' => (int)$tot['cnt'], ':hrs' => $hrs, ':sid' => $submissionId]);

        logAudit($pdo, 'activity', $newActId, 'CONVERT_FROM_EVENT', ['event_id' => $id], null, $current['login_id']);

        sendJson([
            'message'     => 'Event converted and logged as daily activity.',
            'activity_id' => $newActId,
            'date'        => $actDate,
            'total_hours' => $hrs
        ]);
    }

    sendError('Invalid action specified.');
}

sendError('Method not allowed.', 405);
