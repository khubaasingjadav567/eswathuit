<?php
// ==============================================================================
// eSwathu Team Activity Module - Activity Calendar API
// Returns:
//   - Monthly calendar grid of activities, recorded hours, and submission statuses
//   - Configurable working days & holidays detection
//   - Missing submission flags per member
// ==============================================================================

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/auth_check.php';

header('Content-Type: application/json; charset=utf-8');

$pdo = getTeamDb();
$current = requireAuth();

$monthParam = trim($_GET['month'] ?? date('Y-m')); // 'YYYY-MM'
if (!preg_match('/^\d{4}-\d{2}$/', $monthParam)) {
    $monthParam = date('Y-m');
}

$targetMemberId = isset($_GET['member_id']) && $_GET['member_id'] !== '' ? (int)$_GET['member_id'] : null;

// Normal members can only view their own calendar unless admin/leader
$isAdminOrLeader = in_array($current['role'], ['SUPER_ADMIN', 'ADMIN', 'TEAM_LEADER']);
if (!$isAdminOrLeader && $targetMemberId !== $current['id']) {
    $targetMemberId = $current['id'];
}

// 1. Fetch settings for calendar calculations
$settings = [];
$stStmt = $pdo->query("SELECT setting_key, setting_value FROM `team_activity_settings`");
while ($r = $stStmt->fetch()) {
    $settings[$r['setting_key']] = $r['setting_value'];
}

$dayNameToNum = [
    'monday' => 1, 'tuesday' => 2, 'wednesday' => 3, 'thursday' => 4,
    'friday' => 5, 'saturday' => 6, 'sunday' => 7
];
$rawWk = $settings['working_days'] ?? '1,2,3,4,5,6';
$workingDays = [];
if (strpos($rawWk, '[') === 0) {
    $decoded = json_decode($rawWk, true);
    if (is_array($decoded)) {
        foreach ($decoded as $d) {
            $lower = strtolower(trim((string)$d));
            if (isset($dayNameToNum[$lower])) {
                $workingDays[] = $dayNameToNum[$lower];
            } elseif (is_numeric($d)) {
                $workingDays[] = (int)$d;
            }
        }
    }
} else {
    foreach (explode(',', $rawWk) as $d) {
        $lower = strtolower(trim($d));
        if (isset($dayNameToNum[$lower])) {
            $workingDays[] = $dayNameToNum[$lower];
        } elseif (is_numeric($d)) {
            $workingDays[] = (int)$d;
        }
    }
}
if (empty($workingDays)) {
    $workingDays = [1, 2, 3, 4, 5, 6];
}
$workingDays = array_values(array_unique($workingDays));
$holidaysRaw = $settings['holidays'] ?? '';
$holidaysList = [];
if (!empty($holidaysRaw)) {
    $decoded = json_decode($holidaysRaw, true);
    if (is_array($decoded)) {
        foreach ($decoded as $h) {
            if (isset($h['date'])) $holidaysList[$h['date']] = $h['name'] ?? 'Holiday';
        }
    }
}

// 2. Determine date range for month
$firstDay = "$monthParam-01";
$lastDay = date('Y-m-t', strtotime($firstDay));
$today = date('Y-m-d');

// 3. Query submissions in month
$subWhere = ["s.submission_date BETWEEN :first AND :last"];
$subParams = [':first' => $firstDay, ':last' => $lastDay];
if ($targetMemberId) {
    $subWhere[] = "s.member_id = :mid";
    $subParams[':mid'] = $targetMemberId;
}

$subSql = "
    SELECT 
        s.id,
        s.member_id,
        s.submission_date,
        s.status,
        s.activity_count,
        s.total_hours,
        m.member_name,
        m.login_id
    FROM `team_daily_submissions` s
    JOIN `team_members` m ON s.member_id = m.id
    WHERE " . implode(' AND ', $subWhere) . "
    ORDER BY s.submission_date ASC
";
$subStmt = $pdo->prepare($subSql);
$subStmt->execute($subParams);
$submissions = $subStmt->fetchAll();

// Group submissions by date
$byDate = [];
foreach ($submissions as $sub) {
    $d = $sub['submission_date'];
    if (!isset($byDate[$d])) {
        $byDate[$d] = [
            'total_activities' => 0,
            'total_hours'      => 0,
            'submissions'      => []
        ];
    }
    $byDate[$d]['total_activities'] += (int)$sub['activity_count'];
    $byDate[$d]['total_hours']      += (float)$sub['total_hours'];
    $byDate[$d]['submissions'][]    = $sub;
}

// 3.5 Query scheduled events for month
$eventsByDate = [];
$monthEvents = [];
try {
    $evtWhere = ["e.start_date <= :elast AND (e.end_date IS NULL OR e.end_date >= :efirst)"];
    $evtParams = [':efirst' => $firstDay, ':elast' => $lastDay];
    if (!$isAdminOrLeader) {
        $evtWhere[] = "(e.target_scope = 'ALL_TEAM' OR e.assigned_to = :m1 OR e.created_by = :m2)";
        $evtParams[':m1'] = $current['id'];
        $evtParams[':m2'] = $current['id'];
    } elseif ($targetMemberId) {
        $evtWhere[] = "(e.assigned_to = :m1 OR e.created_by = :m2)";
        $evtParams[':m1'] = $targetMemberId;
        $evtParams[':m2'] = $targetMemberId;
    }

    $evtSql = "
        SELECT 
            e.id, e.title, e.event_type, e.start_date, e.end_date, e.start_time, e.end_time,
            e.is_all_day, e.location, e.meeting_link, e.description, e.color_code,
            e.has_reminder, e.reminder_timing, e.priority, e.is_completed,
            c.category_name, m.member_name AS assignee_name
        FROM `team_calendar_events` e
        LEFT JOIN `team_activity_categories` c ON e.category_id = c.id
        LEFT JOIN `team_members` m ON e.assigned_to = m.id
        WHERE " . implode(' AND ', $evtWhere) . "
        ORDER BY e.start_date ASC, e.start_time ASC
    ";
    $eventsStmt = $pdo->prepare($evtSql);
    $eventsStmt->execute($evtParams);
    $monthEvents = $eventsStmt->fetchAll();

    foreach ($monthEvents as $ev) {
        $d = $ev['start_date'];
        if (!isset($eventsByDate[$d])) {
            $eventsByDate[$d] = [];
        }
        $eventsByDate[$d][] = $ev;
    }
} catch (Exception $e) {
    // If team_calendar_events does not exist yet during migration rollout, fail gracefully
    $eventsByDate = [];
    $monthEvents = [];
}

// 4. Construct complete daily grid for the month
$daysInMonth = (int)date('t', strtotime($firstDay));
$grid = [];

for ($dayNum = 1; $dayNum <= $daysInMonth; $dayNum++) {
    $dateStr = sprintf('%s-%02d', $monthParam, $dayNum);
    $dayOfWeek = (int)date('N', strtotime($dateStr)); // 1 (Mon) to 7 (Sun)
    $isWorkingDay = in_array($dayOfWeek, $workingDays, true);
    $isHoliday = isset($holidaysList[$dateStr]);
    $holidayName = $isHoliday ? $holidaysList[$dateStr] : null;

    $dayData = $byDate[$dateStr] ?? [
        'total_activities' => 0,
        'total_hours'      => 0,
        'submissions'      => []
    ];

    // Determine missing submission if viewing single member
    $isMissing = false;
    $status = null;
    if ($targetMemberId) {
        $hasApprovedOrSubmitted = false;
        foreach ($dayData['submissions'] as $sub) {
            $status = $sub['status'];
            if (in_array($sub['status'], ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED'])) {
                $hasApprovedOrSubmitted = true;
                break;
            }
        }
        if ($dateStr <= $today && $isWorkingDay && !$isHoliday && !$hasApprovedOrSubmitted) {
            $isMissing = true;
        }
    }

    $grid[] = [
        'date'             => $dateStr,
        'day'              => $dayNum,
        'day_of_week'      => $dayOfWeek,
        'day_name'         => date('D', strtotime($dateStr)),
        'is_working_day'   => $isWorkingDay,
        'is_holiday'       => $isHoliday,
        'holiday_name'     => $holidayName,
        'is_past_or_today' => ($dateStr <= $today),
        'is_today'         => ($dateStr === $today),
        'is_missing'       => $isMissing,
        'status'           => $status,
        'total_activities' => $dayData['total_activities'],
        'total_hours'      => round($dayData['total_hours'], 2),
        'submissions'      => $dayData['submissions'],
        'events'           => $eventsByDate[$dateStr] ?? []
    ];
}

$upcomingAgenda = array_values(array_filter($monthEvents, fn($ev) => $ev['start_date'] >= $today && !(int)$ev['is_completed']));
$activeReminders = array_values(array_filter($monthEvents, fn($ev) => (int)$ev['has_reminder'] === 1 && !(int)$ev['is_completed'] && ($ev['start_date'] === $today || ($ev['start_date'] < $today))));

sendJson([
    'month'            => $monthParam,
    'member_id'        => $targetMemberId,
    'working_days'     => $workingDays,
    'holidays'         => $holidaysList,
    'days_in_month'    => $daysInMonth,
    'days'             => $grid,
    'upcoming_agenda'  => $upcomingAgenda,
    'active_reminders' => $activeReminders
]);

