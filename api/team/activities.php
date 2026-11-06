<?php
// ==============================================================================
// eSwathu Team Activity Module - Daily Activities & Submissions API
// Handles:
//   - Daily activity entries with automatic time calculation
//   - Draft saving & day submission workflow
//   - Filterable activities for monitoring & workbench
// ==============================================================================

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/auth_check.php';

header('Content-Type: application/json; charset=utf-8');

$pdo = getTeamDb();
$method = $_SERVER['REQUEST_METHOD'];

/**
 * Calculates duration in minutes from start and end times (HH:MM format).
 */
function calculateMinutes(string $start, string $end): int {
    $s = strtotime("1970-01-01 $start");
    $e = strtotime("1970-01-01 $end");
    if ($s === false || $e === false || $e <= $s) {
        return 0;
    }
    return (int)round(($e - $s) / 60);
}

/**
 * Recalculates and updates total hours and activity count on team_daily_submissions.
 */
function updateSubmissionTotals(PDO $pdo, int $submissionId): array {
    $stmt = $pdo->prepare("
        SELECT COUNT(*) AS cnt, COALESCE(SUM(time_spent_minutes), 0) AS total_mins
        FROM `team_daily_activities`
        WHERE submission_id = :sid AND is_deleted = 0
    ");
    $stmt->execute([':sid' => $submissionId]);
    $res = $stmt->fetch();
    $cnt = (int)$res['cnt'];
    $totalHours = round($res['total_mins'] / 60, 2);

    $upd = $pdo->prepare("
        UPDATE `team_daily_submissions`
        SET activity_count = :cnt, total_hours = :hrs, updated_at = NOW()
        WHERE id = :sid
    ");
    $upd->execute([':cnt' => $cnt, ':hrs' => $totalHours, ':sid' => $submissionId]);
    return ['count' => $cnt, 'total_hours' => $totalHours];
}

if ($method === 'GET') {
    $current = requireAuth();

    // 1. Single Day Mode: Fetch day submission & activities for a member
    if (isset($_GET['date'])) {
        $date = trim($_GET['date']);
        $targetMemberId = isset($_GET['member_id']) ? (int)$_GET['member_id'] : $current['id'];

        if (!canAccessMemberData($current, $targetMemberId)) {
            sendError('Access denied to this member data.', 403);
        }

        // Get submission header
        $subStmt = $pdo->prepare("
            SELECT s.*, m.member_name, m.designation, m.department
            FROM `team_daily_submissions` s
            JOIN `team_members` m ON s.member_id = m.id
            WHERE s.member_id = :mid AND s.submission_date = :dt
            LIMIT 1
        ");
        $subStmt->execute([':mid' => $targetMemberId, ':dt' => $date]);
        $submission = $subStmt->fetch();

        $activities = [];
        $reviews = [];
        if ($submission) {
            $actStmt = $pdo->prepare("
                SELECT a.*, c.category_name
                FROM `team_daily_activities` a
                JOIN `team_activity_categories` c ON a.category_id = c.id
                WHERE a.submission_id = :sid AND a.is_deleted = 0
                ORDER BY a.start_time ASC
            ");
            $actStmt->execute([':sid' => $submission['id']]);
            $activities = $actStmt->fetchAll();

            // Fetch reviews if any
            $revStmt = $pdo->prepare("
                SELECT r.*, m.member_name AS reviewer_name
                FROM `team_activity_reviews` r
                JOIN `team_members` m ON r.reviewer_id = m.id
                WHERE r.submission_id = :sid
                ORDER BY r.reviewed_at DESC
            ");
            $revStmt->execute([':sid' => $submission['id']]);
            $reviews = $revStmt->fetchAll();
        }

        sendJson([
            'date'       => $date,
            'member_id'  => $targetMemberId,
            'submission' => $submission,
            'activities' => $activities,
            'reviews'    => $reviews
        ]);
    }

    // 2. Filterable List Mode: All Team Activities or Member History
    $fromDate = trim($_GET['from'] ?? '');
    $toDate = trim($_GET['to'] ?? '');
    $filterMember = isset($_GET['member_id']) && $_GET['member_id'] !== '' ? (int)$_GET['member_id'] : null;
    $filterCategory = isset($_GET['category_id']) && $_GET['category_id'] !== '' ? (int)$_GET['category_id'] : null;
    $filterStatus = trim($_GET['status'] ?? '');
    $filterSubmissionStatus = trim($_GET['submission_status'] ?? '');
    $search = trim($_GET['search'] ?? '');
    $limit = min(500, max(1, (int)($_GET['limit'] ?? 100)));
    $offset = max(0, (int)($_GET['offset'] ?? 0));

    // Permission check for viewing team data
    $isAdminOrLeader = in_array($current['role'], ['SUPER_ADMIN', 'ADMIN', 'TEAM_LEADER']);
    if (!$isAdminOrLeader && $filterMember !== $current['id']) {
        $filterMember = $current['id']; // Force own records
    }

    $where = ["a.is_deleted = 0"];
    $params = [];

    if ($fromDate !== '') {
        $where[] = "a.activity_date >= :from";
        $params[':from'] = $fromDate;
    }
    if ($toDate !== '') {
        $where[] = "a.activity_date <= :to";
        $params[':to'] = $toDate;
    }
    if ($filterMember) {
        $where[] = "a.member_id = :mid";
        $params[':mid'] = $filterMember;
    }
    if ($filterCategory) {
        $where[] = "a.category_id = :cid";
        $params[':cid'] = $filterCategory;
    }
    if ($filterStatus !== '') {
        $where[] = "a.work_status = :ws";
        $params[':ws'] = $filterStatus;
    }
    if ($filterSubmissionStatus !== '') {
        $where[] = "s.status = :ss";
        $params[':ss'] = $filterSubmissionStatus;
    }
    if ($search !== '') {
        $where[] = "(a.title LIKE :srch OR a.description LIKE :srch OR a.related_issue_id LIKE :srch OR a.remarks LIKE :srch)";
        $params[':srch'] = "%$search%";
    }

    $whereClause = implode(' AND ', $where);

    // Count query
    $countStmt = $pdo->prepare("
        SELECT COUNT(*)
        FROM `team_daily_activities` a
        JOIN `team_daily_submissions` s ON a.submission_id = s.id
        WHERE $whereClause
    ");
    $countStmt->execute($params);
    $totalCount = (int)$countStmt->fetchColumn();

    // Data query
    $sql = "
        SELECT 
            a.*,
            c.category_name,
            m.member_name,
            m.login_id,
            m.designation,
            s.status AS submission_status,
            s.total_hours AS day_total_hours
        FROM `team_daily_activities` a
        JOIN `team_daily_submissions` s ON a.submission_id = s.id
        JOIN `team_members` m ON a.member_id = m.id
        JOIN `team_activity_categories` c ON a.category_id = c.id
        WHERE $whereClause
        ORDER BY a.activity_date DESC, a.start_time DESC
        LIMIT $limit OFFSET $offset
    ";

    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $rows = $stmt->fetchAll();

    sendJson([
        'total'  => $totalCount,
        'limit'  => $limit,
        'offset' => $offset,
        'rows'   => $rows
    ]);
}

if ($method === 'POST') {
    $current = requireAuth();
    $body = getJsonBody();
    $action = $body['action'] ?? 'save_activity';

    // 1. SAVE ACTIVITY
    if ($action === 'save_activity') {
        $id = isset($body['id']) ? (int)$body['id'] : null;
        $date = trim($body['activity_date'] ?? date('Y-m-d'));
        $categoryId = (int)($body['category_id'] ?? 0);
        $title = trim($body['title'] ?? '');
        $description = trim($body['description'] ?? '');
        $startTime = trim($body['start_time'] ?? '');
        $endTime = trim($body['end_time'] ?? '');
        $workStatus = trim($body['work_status'] ?? 'In Progress');
        $relatedIssueId = trim($body['related_issue_id'] ?? '') ?: null;
        $remarks = trim($body['remarks'] ?? '') ?: null;
        $targetMemberId = isset($body['member_id']) && in_array($current['role'], ['SUPER_ADMIN', 'ADMIN']) 
            ? (int)$body['member_id'] 
            : $current['id'];

        if ($title === '' || $categoryId === 0 || $startTime === '' || $endTime === '') {
            sendError('Date, Title, Category, Start Time and End Time are required.');
        }

        $mins = calculateMinutes($startTime, $endTime);
        if ($mins <= 0) {
            sendError('End Time must be after Start Time.');
        }

        // Ensure or create submission header
        $subStmt = $pdo->prepare("
            INSERT INTO `team_daily_submissions` (`member_id`, `submission_date`, `status`)
            VALUES (:mid, :dt, 'DRAFT')
            ON DUPLICATE KEY UPDATE `id` = LAST_INSERT_ID(`id`)
        ");
        $subStmt->execute([':mid' => $targetMemberId, ':dt' => $date]);
        $submissionId = (int)$pdo->lastInsertId();

        // Check if submission is locked. Automatically revert to DRAFT so new activities can be added/edited.
        $chk = $pdo->prepare("SELECT status FROM `team_daily_submissions` WHERE id = :sid");
        $chk->execute([':sid' => $submissionId]);
        $subStatus = $chk->fetchColumn();

        if (in_array($subStatus, ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED'])) {
            $resetStmt = $pdo->prepare("UPDATE `team_daily_submissions` SET status = 'DRAFT', updated_at = NOW() WHERE id = :sid");
            $resetStmt->execute([':sid' => $submissionId]);
        }

        if ($id) {
            // Update
            $oldStmt = $pdo->prepare("SELECT * FROM `team_daily_activities` WHERE id = :id AND is_deleted = 0");
            $oldStmt->execute([':id' => $id]);
            $old = $oldStmt->fetch();
            if (!$old) sendError('Activity record not found.');

            $stmt = $pdo->prepare("
                UPDATE `team_daily_activities`
                SET category_id = :cid, title = :title, description = :desc, start_time = :st, 
                    end_time = :et, time_spent_minutes = :mins, work_status = :ws, 
                    related_issue_id = :issue, remarks = :rem, updated_at = NOW()
                WHERE id = :id
            ");
            $stmt->execute([
                ':cid'   => $categoryId,
                ':title' => $title,
                ':desc'  => $description,
                ':st'    => $startTime,
                ':et'    => $endTime,
                ':mins'  => $mins,
                ':ws'    => $workStatus,
                ':issue' => $relatedIssueId,
                ':rem'   => $remarks,
                ':id'    => $id
            ]);
            $totals = updateSubmissionTotals($pdo, $submissionId);
            logAudit($pdo, 'activity', $id, 'UPDATE', $old, $body, $current['login_id']);
            sendJson(['message' => 'Activity updated.', 'id' => $id, 'totals' => $totals]);
        } else {
            // Insert
            $stmt = $pdo->prepare("
                INSERT INTO `team_daily_activities`
                (`submission_id`, `member_id`, `activity_date`, `category_id`, `title`, `description`, 
                 `start_time`, `end_time`, `time_spent_minutes`, `work_status`, `related_issue_id`, `remarks`)
                VALUES (:sid, :mid, :dt, :cid, :title, :desc, :st, :et, :mins, :ws, :issue, :rem)
            ");
            $stmt->execute([
                ':sid'   => $submissionId,
                ':mid'   => $targetMemberId,
                ':dt'    => $date,
                ':cid'   => $categoryId,
                ':title' => $title,
                ':desc'  => $description,
                ':st'    => $startTime,
                ':et'    => $endTime,
                ':mins'  => $mins,
                ':ws'    => $workStatus,
                ':issue' => $relatedIssueId,
                ':rem'   => $remarks
            ]);
            $newId = (int)$pdo->lastInsertId();
            $totals = updateSubmissionTotals($pdo, $submissionId);
            logAudit($pdo, 'activity', $newId, 'CREATE', null, $body, $current['login_id']);
            sendJson(['message' => 'Activity added.', 'id' => $newId, 'totals' => $totals]);
        }
    }

    // 2. DELETE ACTIVITY (Soft delete)
    if ($action === 'delete_activity') {
        $id = (int)($body['id'] ?? 0);
        if (!$id) sendError('Invalid activity ID.');

        $actStmt = $pdo->prepare("SELECT * FROM `team_daily_activities` WHERE id = :id AND is_deleted = 0");
        $actStmt->execute([':id' => $id]);
        $act = $actStmt->fetch();
        if (!$act) sendError('Activity not found.');

        if (!canAccessMemberData($current, (int)$act['member_id'])) {
            sendError('Access denied.', 403);
        }

        $stmt = $pdo->prepare("UPDATE `team_daily_activities` SET is_deleted = 1, updated_at = NOW() WHERE id = :id");
        $stmt->execute([':id' => $id]);
        $totals = updateSubmissionTotals($pdo, (int)$act['submission_id']);
        logAudit($pdo, 'activity', $id, 'DELETE', $act, null, $current['login_id']);
        sendJson(['message' => 'Activity deleted.', 'totals' => $totals]);
    }

    // 3. SUBMIT DAY
    if ($action === 'submit_day') {
        $date = trim($body['activity_date'] ?? date('Y-m-d'));
        $targetMemberId = isset($body['member_id']) && in_array($current['role'], ['SUPER_ADMIN', 'ADMIN'])
            ? (int)$body['member_id']
            : $current['id'];

        $subStmt = $pdo->prepare("SELECT * FROM `team_daily_submissions` WHERE member_id = :mid AND submission_date = :dt");
        $subStmt->execute([':mid' => $targetMemberId, ':dt' => $date]);
        $sub = $subStmt->fetch();
        if (!$sub) sendError('No activities found for this date.');

        if ($sub['activity_count'] <= 0) {
            sendError('Cannot submit day with zero activities.');
        }

        // Check if approval is mandatory in settings
        $apprMandatory = $pdo->query("SELECT setting_value FROM `team_activity_settings` WHERE setting_key = 'approval_mandatory'")->fetchColumn();
        $newStatus = ($apprMandatory === 'false' || $apprMandatory === '0') ? 'APPROVED' : 'SUBMITTED';

        $upd = $pdo->prepare("
            UPDATE `team_daily_submissions`
            SET status = :st, submitted_at = NOW(), updated_at = NOW()
            WHERE id = :id
        ");
        $upd->execute([':st' => $newStatus, ':id' => $sub['id']]);
        logAudit($pdo, 'submission', (int)$sub['id'], 'SUBMIT', $sub, ['status' => $newStatus], $current['login_id']);
        sendJson(['message' => 'Day activities submitted successfully.', 'status' => $newStatus]);
    }

    // 3.5 REOPEN DAY
    if ($action === 'reopen_day') {
        $date = trim($body['activity_date'] ?? date('Y-m-d'));
        $targetMemberId = isset($body['member_id']) && in_array($current['role'], ['SUPER_ADMIN', 'ADMIN'])
            ? (int)$body['member_id']
            : $current['id'];

        $subStmt = $pdo->prepare("SELECT * FROM `team_daily_submissions` WHERE member_id = :mid AND submission_date = :dt");
        $subStmt->execute([':mid' => $targetMemberId, ':dt' => $date]);
        $sub = $subStmt->fetch();
        if (!$sub) sendError('No submission found for this date.');

        $upd = $pdo->prepare("
            UPDATE `team_daily_submissions`
            SET status = 'DRAFT', updated_at = NOW()
            WHERE id = :id
        ");
        $upd->execute([':id' => $sub['id']]);
        logAudit($pdo, 'submission', (int)$sub['id'], 'REOPEN', $sub, ['status' => 'DRAFT'], $current['login_id']);
        sendJson(['message' => 'Day reopened for editing. Status is now Draft.', 'status' => 'DRAFT']);
    }

    // 4. REVIEW SUBMISSION (Leader / Admin only)
    if ($action === 'review_submission') {
        requireTeamLeaderOrAdmin();
        $submissionId = (int)($body['submission_id'] ?? 0);
        $reviewAction = strtoupper(trim($body['review_action'] ?? '')); // APPROVED, REJECTED, RETURNED
        $remarks = trim($body['remarks'] ?? '');

        if (!in_array($reviewAction, ['APPROVED', 'REJECTED', 'RETURNED'])) {
            sendError('Invalid review action. Must be APPROVED, REJECTED, or RETURNED.');
        }

        $subStmt = $pdo->prepare("SELECT * FROM `team_daily_submissions` WHERE id = :id");
        $subStmt->execute([':id' => $submissionId]);
        $sub = $subStmt->fetch();
        if (!$sub) sendError('Submission not found.');

        $targetStatus = ($reviewAction === 'APPROVED') ? 'APPROVED' : (($reviewAction === 'REJECTED') ? 'REJECTED' : 'DRAFT');

        $upd = $pdo->prepare("UPDATE `team_daily_submissions` SET status = :st, updated_at = NOW() WHERE id = :id");
        $upd->execute([':st' => $targetStatus, ':id' => $submissionId]);

        $insRev = $pdo->prepare("
            INSERT INTO `team_activity_reviews` (`submission_id`, `reviewer_id`, `action`, `remarks`, `reviewed_at`)
            VALUES (:sid, :rid, :act, :rem, NOW())
        ");
        $insRev->execute([
            ':sid' => $submissionId,
            ':rid' => $current['id'],
            ':act' => $reviewAction,
            ':rem' => $remarks
        ]);

        logAudit($pdo, 'submission', $submissionId, "REVIEW_$reviewAction", $sub, ['status' => $targetStatus, 'remarks' => $remarks], $current['login_id']);
        sendJson(['message' => "Submission $reviewAction successfully.", 'status' => $targetStatus]);
    }

    sendError('Invalid action specified.');
}

sendError('Method not allowed.', 405);

