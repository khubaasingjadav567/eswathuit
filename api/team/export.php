<?php
// ==============================================================================
// eSwathu Team Activity Module - CSV Data Export API
// Exports UTF-8 encoded CSV with Excel BOM for seamless opening on Windows Excel.
// ==============================================================================

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/auth_check.php';

$pdo = getTeamDb();
$current = requireAuth();

$startDate = trim($_GET['start_date'] ?? date('Y-m-01'));
$endDate   = trim($_GET['end_date'] ?? date('Y-m-d'));
$filterMember = isset($_GET['member_id']) && $_GET['member_id'] !== '' ? (int)$_GET['member_id'] : null;
$filterCategory = isset($_GET['category_id']) && $_GET['category_id'] !== '' ? (int)$_GET['category_id'] : null;
$filterWorkStatus = trim($_GET['work_status'] ?? '');
$filterSubStatus = trim($_GET['submission_status'] ?? '');

$isAdminOrLeader = in_array($current['role'], ['SUPER_ADMIN', 'ADMIN', 'TEAM_LEADER']);
if (!$isAdminOrLeader && $filterMember !== $current['id']) {
    $filterMember = $current['id'];
}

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

$sql = "
    SELECT 
        a.activity_date,
        m.member_name,
        m.login_id,
        m.designation,
        m.department,
        c.category_name,
        a.title,
        a.description,
        a.start_time,
        a.end_time,
        a.time_spent_minutes,
        ROUND(a.time_spent_minutes / 60, 2) AS time_spent_hours,
        a.work_status,
        a.related_issue_id,
        s.status AS submission_status,
        a.remarks
    FROM `team_daily_activities` a
    JOIN `team_daily_submissions` s ON a.submission_id = s.id
    JOIN `team_members` m ON a.member_id = m.id
    JOIN `team_activity_categories` c ON a.category_id = c.id
    WHERE $whereClause
    ORDER BY a.activity_date DESC, a.start_time ASC
";

$stmt = $pdo->prepare($sql);
$stmt->execute($params);

$filename = 'eSwathu_Team_Activities_' . $startDate . '_to_' . $endDate . '.csv';

header('Content-Type: text/csv; charset=utf-8');
header('Content-Disposition: attachment; filename="' . $filename . '"');
header('Pragma: no-cache');
header('Expires: 0');

$out = fopen('php://output', 'w');

// UTF-8 BOM for Windows Excel compatibility
fwrite($out, "\xEF\xBB\xBF");

// Header row
fputcsv($out, [
    'Activity Date',
    'Team Member',
    'Login ID',
    'Designation',
    'Department',
    'Category',
    'Activity Title',
    'Description',
    'Start Time',
    'End Time',
    'Time Spent (Mins)',
    'Time Spent (Hours)',
    'Work Status',
    'Related Issue ID',
    'Submission Status',
    'Remarks'
]);

while ($row = $stmt->fetch(PDO::FETCH_ASSOC)) {
    fputcsv($out, [
        $row['activity_date'],
        $row['member_name'],
        $row['login_id'],
        $row['designation'],
        $row['department'],
        $row['category_name'],
        $row['title'],
        $row['description'],
        $row['start_time'],
        $row['end_time'],
        $row['time_spent_minutes'],
        $row['time_spent_hours'],
        $row['work_status'],
        $row['related_issue_id'] ?? '',
        $row['submission_status'],
        $row['remarks'] ?? ''
    ]);
}

fclose($out);
exit;

