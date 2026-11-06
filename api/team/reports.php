<?php
// ==============================================================================
// eSwathu Team Activity Module - Activity Reports API
// Handles 11 comprehensive report types:
//   1. Daily Activity Report
//   2. Weekly Activity Report
//   3. Monthly Activity Report
//   4. Custom Date Range Report
//   5. Individual Member Report
//   6. Consolidated Team Report
//   7. Category-wise Report
//   8. Completed Activities Report
//   9. Pending Activities Report
//  10. Working Hours Report
//  11. Daily Submission Compliance Report
// ==============================================================================

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/auth_check.php';

header('Content-Type: application/json; charset=utf-8');

$pdo = getTeamDb();
$current = requireAuth();

$reportType = trim($_GET['report_type'] ?? 'custom'); // daily, weekly, monthly, custom, individual, consolidated, category, completed, pending, hours, compliance
$startDate  = trim($_GET['start_date'] ?? date('Y-m-d'));
$endDate    = trim($_GET['end_date'] ?? date('Y-m-d'));
$filterMember = isset($_GET['member_id']) && $_GET['member_id'] !== '' ? (int)$_GET['member_id'] : null;
$filterCategory = isset($_GET['category_id']) && $_GET['category_id'] !== '' ? (int)$_GET['category_id'] : null;
$filterWorkStatus = trim($_GET['work_status'] ?? '');
$filterSubStatus = trim($_GET['submission_status'] ?? '');

// Calculate date boundaries based on report type
if ($reportType === 'daily') {
    $endDate = $startDate;
} elseif ($reportType === 'weekly') {
    // Monday to Sunday of the selected week
    $ts = strtotime($startDate);
    $startDate = date('Y-m-d', strtotime('monday this week', $ts));
    $endDate   = date('Y-m-d', strtotime('sunday this week', $ts));
} elseif ($reportType === 'monthly') {
    // First to last day of month
    $ts = strtotime($startDate);
    $startDate = date('Y-m-01', $ts);
    $endDate   = date('Y-m-t', $ts);
}

// Special status overrides for convenience reports
if ($reportType === 'completed') {
    $filterWorkStatus = 'Completed';
} elseif ($reportType === 'pending') {
    $filterWorkStatus = 'Pending';
}

// Normal members can only view own individual report
$isAdminOrLeader = in_array($current['role'], ['SUPER_ADMIN', 'ADMIN', 'TEAM_LEADER']);
if (!$isAdminOrLeader) {
    $filterMember = $current['id'];
}

// -----------------------------------------------------------------------------
// 1. COMPLIANCE REPORT MODE
// -----------------------------------------------------------------------------
if ($reportType === 'compliance') {
    // Fetch working days & holidays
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
        $dec = json_decode($holidaysRaw, true);
        if (is_array($dec)) {
            foreach ($dec as $h) {
                if (isset($h['date'])) $holidaysList[$h['date']] = $h['name'] ?? 'Holiday';
            }
        }
    }

    // Active members
    $mWhere = ["status = 'ACTIVE'"];
    $mParams = [];
    if ($filterMember) {
        $mWhere[] = "id = :mid";
        $mParams[':mid'] = $filterMember;
    }
    $mStmt = $pdo->prepare("SELECT id, member_name, login_id, designation, department FROM `team_members` WHERE " . implode(' AND ', $mWhere) . " ORDER BY member_name ASC");
    $mStmt->execute($mParams);
    $activeMembers = $mStmt->fetchAll();

    // Fetch all submissions in range
    $subSql = "
        SELECT member_id, submission_date, status, activity_count, total_hours
        FROM `team_daily_submissions`
        WHERE submission_date BETWEEN :s AND :e
    ";
    $subStmt = $pdo->prepare($subSql);
    $subStmt->execute([':s' => $startDate, ':e' => $endDate]);
    $subMap = [];
    while ($s = $subStmt->fetch()) {
        $subMap[$s['member_id'] . '_' . $s['submission_date']] = $s;
    }

    $dates = [];
    $cur = strtotime($startDate);
    $last = strtotime($endDate);
    $today = date('Y-m-d');
    while ($cur <= $last) {
        $dStr = date('Y-m-d', $cur);
        $dow = (int)date('N', $cur);
        $isWk = in_array($dow, $workingDays, true);
        $isHol = isset($holidaysList[$dStr]);
        $dates[] = [
            'date'           => $dStr,
            'day_name'       => date('D', $cur),
            'is_working_day' => $isWk,
            'is_holiday'     => $isHol,
            'holiday_name'   => $isHol ? $holidaysList[$dStr] : null,
            'is_past'        => ($dStr <= $today)
        ];
        $cur = strtotime('+1 day', $cur);
    }

    $complianceData = [];
    foreach ($activeMembers as $m) {
        $mRow = [
            'member_id'     => $m['id'],
            'member_name'   => $m['member_name'],
            'login_id'      => $m['login_id'],
            'designation'   => $m['designation'],
            'expected_days' => 0,
            'submitted_days'=> 0,
            'approved_days' => 0,
            'missing_days'  => 0,
            'compliance_pct'=> 0.0,
            'day_records'   => []
        ];

        foreach ($dates as $d) {
            $key = $m['id'] . '_' . $d['date'];
            $sub = $subMap[$key] ?? null;
            $status = $sub ? $sub['status'] : 'NO_RECORD';
            $isExpected = $d['is_working_day'] && !$d['is_holiday'] && $d['is_past'];

            if ($isExpected) {
                $mRow['expected_days']++;
                if ($sub && in_array($sub['status'], ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED'])) {
                    $mRow['submitted_days']++;
                    if ($sub['status'] === 'APPROVED') {
                        $mRow['approved_days']++;
                    }
                } else {
                    $mRow['missing_days']++;
                }
            }

            $mRow['day_records'][$d['date']] = [
                'status'         => $status,
                'activity_count' => $sub ? (int)$sub['activity_count'] : 0,
                'total_hours'    => $sub ? (float)$sub['total_hours'] : 0.0,
                'is_missing'     => ($isExpected && (!$sub || !in_array($sub['status'], ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED'])))
            ];
        }

        if ($mRow['expected_days'] > 0) {
            $mRow['compliance_pct'] = round(($mRow['submitted_days'] / $mRow['expected_days']) * 100, 1);
        } else {
            $mRow['compliance_pct'] = 100.0;
        }

        $complianceData[] = $mRow;
    }

    sendJson([
        'report_type' => 'compliance',
        'start_date'  => $startDate,
        'end_date'    => $endDate,
        'dates'       => $dates,
        'compliance'  => $complianceData
    ]);
}

// -----------------------------------------------------------------------------
// 2. STANDARD / ACTIVITY-BASED REPORT MODES
// -----------------------------------------------------------------------------

$where = ["a.is_deleted = 0", "a.activity_date BETWEEN :s AND :e"];
$params = [':s' => $startDate, ':e' => $endDate];

if ($filterMember) {
    $where[] = "a.member_id = :mid";
    $params[':mid'] = $filterMember;
}
if ($filterCategory) {
    $where[] = "a.category_id = :cid";
    $params[':cid'] = $filterCategory;
}
if ($filterWorkStatus !== '') {
    $where[] = "a.work_status = :ws";
    $params[':ws'] = $filterWorkStatus;
}
if ($filterSubStatus !== '') {
    $where[] = "s.status = :ss";
    $params[':ss'] = $filterSubStatus;
}

$whereClause = implode(' AND ', $where);

// Summary KPI counts
$kpiSql = "
    SELECT 
        COUNT(DISTINCT a.id) AS total_activities,
        COUNT(DISTINCT a.member_id) AS total_members_active,
        COALESCE(SUM(a.time_spent_minutes), 0) AS total_minutes,
        COUNT(CASE WHEN a.work_status = 'Completed' THEN 1 END) AS completed_count,
        COUNT(CASE WHEN a.work_status = 'In Progress' THEN 1 END) AS in_progress_count,
        COUNT(CASE WHEN a.work_status = 'Pending' THEN 1 END) AS pending_count,
        COUNT(CASE WHEN a.work_status = 'On Hold' THEN 1 END) AS on_hold_count
    FROM `team_daily_activities` a
    JOIN `team_daily_submissions` s ON a.submission_id = s.id
    WHERE $whereClause
";
$kpiStmt = $pdo->prepare($kpiSql);
$kpiStmt->execute($params);
$kpi = $kpiStmt->fetch();

$summary = [
    'total_activities'    => (int)$kpi['total_activities'],
    'total_members'       => (int)$kpi['total_members_active'],
    'total_hours'         => round(((int)$kpi['total_minutes']) / 60, 2),
    'completed_activities'=> (int)$kpi['completed_count'],
    'in_progress'         => (int)$kpi['in_progress_count'],
    'pending_activities'  => (int)$kpi['pending_count'],
    'on_hold'             => (int)$kpi['on_hold_count']
];

// Member-wise aggregation
$memSql = "
    SELECT 
        m.id AS member_id,
        m.member_name,
        m.login_id,
        m.designation,
        m.department,
        COUNT(a.id) AS activity_count,
        COALESCE(SUM(a.time_spent_minutes), 0) AS total_minutes,
        COUNT(CASE WHEN a.work_status = 'Completed' THEN 1 END) AS completed_count,
        COUNT(CASE WHEN a.work_status = 'In Progress' THEN 1 END) AS in_progress_count,
        COUNT(CASE WHEN a.work_status = 'Pending' THEN 1 END) AS pending_count
    FROM `team_daily_activities` a
    JOIN `team_daily_submissions` s ON a.submission_id = s.id
    JOIN `team_members` m ON a.member_id = m.id
    WHERE $whereClause
    GROUP BY m.id, m.member_name, m.login_id, m.designation, m.department
    ORDER BY total_minutes DESC
";
$memStmt = $pdo->prepare($memSql);
$memStmt->execute($params);
$memberSummary = [];
while ($row = $memStmt->fetch()) {
    $row['total_hours'] = round(((int)$row['total_minutes']) / 60, 2);
    $memberSummary[] = $row;
}

// Category-wise aggregation
$catSql = "
    SELECT 
        c.id AS category_id,
        c.category_name,
        COUNT(a.id) AS activity_count,
        COALESCE(SUM(a.time_spent_minutes), 0) AS total_minutes,
        COUNT(CASE WHEN a.work_status = 'Completed' THEN 1 END) AS completed_count
    FROM `team_daily_activities` a
    JOIN `team_daily_submissions` s ON a.submission_id = s.id
    JOIN `team_activity_categories` c ON a.category_id = c.id
    WHERE $whereClause
    GROUP BY c.id, c.category_name
    ORDER BY total_minutes DESC
";
$catStmt = $pdo->prepare($catSql);
$catStmt->execute($params);
$categorySummary = [];
while ($crow = $catStmt->fetch()) {
    $crow['total_hours'] = round(((int)$crow['total_minutes']) / 60, 2);
    $categorySummary[] = $crow;
}

// Detailed activities
$detSql = "
    SELECT 
        a.id,
        a.activity_date,
        m.member_name,
        m.login_id,
        c.category_name,
        a.title,
        a.description,
        a.start_time,
        a.end_time,
        a.time_spent_minutes,
        ROUND(a.time_spent_minutes / 60, 2) AS time_spent_hours,
        a.work_status,
        a.related_issue_id,
        a.remarks,
        s.status AS submission_status
    FROM `team_daily_activities` a
    JOIN `team_daily_submissions` s ON a.submission_id = s.id
    JOIN `team_members` m ON a.member_id = m.id
    JOIN `team_activity_categories` c ON a.category_id = c.id
    WHERE $whereClause
    ORDER BY a.activity_date DESC, a.start_time ASC
    LIMIT 2000
";
$detStmt = $pdo->prepare($detSql);
$detStmt->execute($params);
$detailedActivities = $detStmt->fetchAll();

sendJson([
    'report_type'        => $reportType,
    'start_date'         => $startDate,
    'end_date'           => $endDate,
    'summary'            => $summary,
    'member_summary'     => $memberSummary,
    'category_summary'   => $categorySummary,
    'detailed_activities'=> $detailedActivities
]);

