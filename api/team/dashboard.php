<?php
// ==============================================================================
// eSwathu Team Activity Module - Team Dashboard Metrics API
// Aggregates real-time KPIs, charts, and compliance alerts directly from MySQL.
// ==============================================================================

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/auth_check.php';

header('Content-Type: application/json; charset=utf-8');

$pdo = getTeamDb();
$current = requireAuth();

$today = date('Y-m-d');
$startDate = trim($_GET['from'] ?? date('Y-m-01')); // Default to month-to-date
$endDate = trim($_GET['to'] ?? $today);
$filterMember = isset($_GET['member_id']) && $_GET['member_id'] !== '' ? (int)$_GET['member_id'] : null;

// Permission check: regular members see own stats if filtered or general team summary
$isAdminOrLeader = in_array($current['role'], ['SUPER_ADMIN', 'ADMIN', 'TEAM_LEADER']);

$whereActs = ["a.is_deleted = 0", "a.activity_date BETWEEN :start AND :end"];
$params = [':start' => $startDate, ':end' => $endDate];

if ($filterMember) {
    $whereActs[] = "a.member_id = :mid";
    $params[':mid'] = $filterMember;
}

$whereClause = implode(' AND ', $whereActs);

// 1. Primary KPIs
$totalMembers = (int)$pdo->query("SELECT COUNT(*) FROM `team_members` WHERE status = 'ACTIVE'")->fetchColumn();

// Active members in period
$actMembersStmt = $pdo->prepare("
    SELECT COUNT(DISTINCT member_id) FROM `team_daily_activities` a WHERE $whereClause
");
$actMembersStmt->execute($params);
$activeMembersInPeriod = (int)$actMembersStmt->fetchColumn();

// Today's activities count
$todayStmt = $pdo->prepare("
    SELECT COUNT(*) FROM `team_daily_activities` WHERE activity_date = :td AND is_deleted = 0
" . ($filterMember ? " AND member_id = $filterMember" : ""));
$todayStmt->execute([':td' => $today]);
$todayActivitiesCount = (int)$todayStmt->fetchColumn();

// Status counts in selected date range
$statusCountsStmt = $pdo->prepare("
    SELECT 
        work_status, 
        COUNT(*) AS cnt,
        COALESCE(SUM(time_spent_minutes), 0) AS total_mins
    FROM `team_daily_activities` a
    WHERE $whereClause
    GROUP BY work_status
");
$statusCountsStmt->execute($params);
$statusRows = $statusCountsStmt->fetchAll();

$completedCount = 0;
$inProgressCount = 0;
$pendingCount = 0;
$totalMins = 0;

foreach ($statusRows as $sr) {
    $totalMins += (int)$sr['total_mins'];
    if ($sr['work_status'] === 'Completed') $completedCount = (int)$sr['cnt'];
    elseif ($sr['work_status'] === 'In Progress') $inProgressCount = (int)$sr['cnt'];
    elseif ($sr['work_status'] === 'Pending') $pendingCount = (int)$sr['cnt'];
}
$totalRecordedHours = round($totalMins / 60, 1);

// Pending Reviews count
$pendingReviewsCount = (int)$pdo->query("
    SELECT COUNT(*) FROM `team_daily_submissions` WHERE status IN ('SUBMITTED', 'UNDER_REVIEW')
")->fetchColumn();

// 2. Charts Data
// A. Daily Trend (last 14 days or date range)
$trendStmt = $pdo->prepare("
    SELECT 
        a.activity_date,
        COUNT(*) AS activity_count,
        ROUND(COALESCE(SUM(a.time_spent_minutes), 0) / 60, 1) AS hours
    FROM `team_daily_activities` a
    WHERE $whereClause
    GROUP BY a.activity_date
    ORDER BY a.activity_date ASC
");
$trendStmt->execute($params);
$dailyTrend = $trendStmt->fetchAll();

// B. Category Distribution
$catStmt = $pdo->prepare("
    SELECT 
        c.category_name,
        COUNT(a.id) AS count,
        ROUND(COALESCE(SUM(a.time_spent_minutes), 0) / 60, 1) AS hours
    FROM `team_activity_categories` c
    LEFT JOIN `team_daily_activities` a ON c.id = a.category_id AND $whereClause
    GROUP BY c.id, c.category_name
    HAVING count > 0
    ORDER BY count DESC
");
$catStmt->execute($params);
$categoryDistribution = $catStmt->fetchAll();

// C. Working Hours by Member (Top 10)
$memHoursStmt = $pdo->prepare("
    SELECT 
        m.id,
        m.member_name,
        m.designation,
        COUNT(a.id) AS activity_count,
        ROUND(COALESCE(SUM(a.time_spent_minutes), 0) / 60, 1) AS hours
    FROM `team_members` m
    JOIN `team_daily_activities` a ON m.id = a.member_id AND $whereClause
    GROUP BY m.id, m.member_name, m.designation
    ORDER BY hours DESC
    LIMIT 10
");
$memHoursStmt->execute($params);
$memberHours = $memHoursStmt->fetchAll();

// 3. Actionable Sections
// A. Today's Member Summary
$todaySubStmt = $pdo->prepare("
    SELECT 
        m.id,
        m.member_name,
        m.designation,
        s.status AS submission_status,
        s.activity_count,
        s.total_hours
    FROM `team_members` m
    LEFT JOIN `team_daily_submissions` s ON m.id = s.member_id AND s.submission_date = :td
    WHERE m.status = 'ACTIVE'
    ORDER BY s.activity_count DESC, m.member_name ASC
");
$todaySubStmt->execute([':td' => $today]);
$todaySummary = $todaySubStmt->fetchAll();

// B. Members who have NOT submitted activities today
$missingMembers = array_values(array_filter($todaySummary, function($m) {
    return empty($m['submission_status']) || $m['submission_status'] === 'DRAFT' || (int)$m['activity_count'] === 0;
}));

// C. Submissions awaiting review (for leader/admin)
$awaitingReviewStmt = $pdo->query("
    SELECT 
        s.id AS submission_id,
        s.submission_date,
        s.total_hours,
        s.activity_count,
        s.status,
        s.submitted_at,
        m.id AS member_id,
        m.member_name,
        m.designation
    FROM `team_daily_submissions` s
    JOIN `team_members` m ON s.member_id = m.id
    WHERE s.status IN ('SUBMITTED', 'UNDER_REVIEW')
    ORDER BY s.submitted_at ASC
    LIMIT 10
");
$awaitingReview = $awaitingReviewStmt->fetchAll();

// D. Recently completed activities
$recentCompletedStmt = $pdo->query("
    SELECT 
        a.id,
        a.title,
        a.activity_date,
        a.time_spent_minutes,
        a.related_issue_id,
        c.category_name,
        m.member_name
    FROM `team_daily_activities` a
    JOIN `team_members` m ON a.member_id = m.id
    JOIN `team_activity_categories` c ON a.category_id = c.id
    WHERE a.work_status = 'Completed' AND a.is_deleted = 0
    ORDER BY a.activity_date DESC, a.created_at DESC
    LIMIT 8
");
$recentCompleted = $recentCompletedStmt->fetchAll();

sendJson([
    'kpis' => [
        'total_members'         => $totalMembers,
        'active_members'        => $activeMembersInPeriod,
        'today_activities'      => $todayActivitiesCount,
        'completed_activities'  => $completedCount,
        'in_progress_activities'=> $inProgressCount,
        'pending_activities'    => $pendingCount,
        'total_recorded_hours'  => $totalRecordedHours,
        'pending_reviews'       => $pendingReviewsCount
    ],
    'charts' => [
        'daily_trend'           => $dailyTrend,
        'category_distribution' => $categoryDistribution,
        'status_distribution'   => $statusRows,
        'member_hours'          => $memberHours
    ],
    'sections' => [
        'today_summary'         => $todaySummary,
        'missing_members'       => $missingMembers,
        'awaiting_review'       => $awaitingReview,
        'recent_completed'      => $recentCompleted
    ]
]);

