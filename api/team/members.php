<?php
// ==============================================================================
// eSwathu Team Activity Module - Team Members API
// Endpoints:
//   GET  - List team members (with leader info and status)
//   POST - Add / Edit / Toggle active status / Assign roles & leaders (Admin only)
// ==============================================================================

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/auth_check.php';

header('Content-Type: application/json; charset=utf-8');

$pdo = getTeamDb();
$method = $_SERVER['REQUEST_METHOD'];

if ($method === 'GET') {
    $current = requireAuth();

    $sql = "
        SELECT 
            m.id, 
            m.login_id, 
            m.member_name, 
            m.employee_id, 
            m.designation, 
            m.department, 
            m.role, 
            m.reports_to,
            l.member_name AS leader_name,
            m.status,
            m.created_at,
            (SELECT COUNT(*) FROM `team_daily_submissions` s WHERE s.member_id = m.id) AS total_submissions,
            (SELECT COALESCE(SUM(total_hours), 0) FROM `team_daily_submissions` s WHERE s.member_id = m.id) AS total_recorded_hours
        FROM `team_members` m
        LEFT JOIN `team_members` l ON m.reports_to = l.id
    ";

    // Non-admins can only see active members
    if (!in_array($current['role'], ['SUPER_ADMIN', 'ADMIN'])) {
        $sql .= " WHERE m.status = 'ACTIVE'";
    }

    $sql .= " ORDER BY m.status ASC, m.role ASC, m.member_name ASC";

    $stmt = $pdo->query($sql);
    $members = $stmt->fetchAll();

    // Leaders list for dropdown selection
    $leaders = array_values(array_filter($members, fn($m) => in_array($m['role'], ['SUPER_ADMIN', 'ADMIN', 'TEAM_LEADER']) && $m['status'] === 'ACTIVE'));

    sendJson([
        'members'        => $members,
        'leaders'        => $leaders,
        'current_member' => $current
    ]);
}

if ($method === 'POST') {
    $admin = requireAdmin();
    $body = getJsonBody();
    $action = $body['action'] ?? 'save';

    if ($action === 'save' || $action === 'save_member') {
        $id = isset($body['id']) ? (int)$body['id'] : null;
        $loginId = trim($body['login_id'] ?? '');
        $name = trim($body['member_name'] ?? '');
        $empId = trim($body['employee_id'] ?? '') ?: null;
        $desig = trim($body['designation'] ?? '') ?: 'Support Engineer';
        $dept = trim($body['department'] ?? '') ?: 'eSwathu Operations';
        $role = $body['role'] ?? 'TEAM_MEMBER';
        $reportsTo = !empty($body['reports_to']) ? (int)$body['reports_to'] : null;
        $status = (isset($body['status']) && $body['status'] === 'INACTIVE') || (isset($body['is_active']) && !$body['is_active']) ? 'INACTIVE' : 'ACTIVE';

        $validRoles = ['SUPER_ADMIN', 'ADMIN', 'TEAM_LEADER', 'TEAM_MEMBER'];
        if (!in_array($role, $validRoles)) {
            sendError('Invalid role specified.');
        }

        if ($loginId === '' || $name === '') {
            sendError('Login ID and Member Name are required.');
        }

        if ($id) {
            // Update
            $oldStmt = $pdo->prepare("SELECT * FROM `team_members` WHERE id = :id");
            $oldStmt->execute([':id' => $id]);
            $old = $oldStmt->fetch();
            if (!$old) sendError('Team member not found.');

            // Verify unique login_id
            $chk = $pdo->prepare("SELECT id FROM `team_members` WHERE LOWER(login_id) = LOWER(:login) AND id != :id");
            $chk->execute([':login' => $loginId, ':id' => $id]);
            if ($chk->fetch()) {
                sendError('A team member with this Login ID already exists.');
            }

            $stmt = $pdo->prepare("
                UPDATE `team_members`
                SET login_id = :login, member_name = :name, employee_id = :empid, designation = :desig, 
                    department = :dept, role = :role, reports_to = :leader, status = :status
                WHERE id = :id
            ");
            $stmt->execute([
                ':login'  => $loginId,
                ':name'   => $name,
                ':empid'  => $empId,
                ':desig'  => $desig,
                ':dept'   => $dept,
                ':role'   => $role,
                ':leader' => $reportsTo,
                ':status' => $status,
                ':id'     => $id
            ]);
            logAudit($pdo, 'team_member', $id, 'UPDATE', $old, $body, $admin['login_id']);
            sendJson(['message' => 'Team member updated successfully.', 'id' => $id]);
        } else {
            // Insert
            $chk = $pdo->prepare("SELECT id FROM `team_members` WHERE LOWER(login_id) = LOWER(:login)");
            $chk->execute([':login' => $loginId]);
            if ($chk->fetch()) {
                sendError('A team member with this Login ID already exists.');
            }

            $stmt = $pdo->prepare("
                INSERT INTO `team_members`
                (`login_id`, `member_name`, `employee_id`, `designation`, `department`, `role`, `reports_to`, `status`)
                VALUES (:login, :name, :empid, :desig, :dept, :role, :leader, :status)
            ");
            $stmt->execute([
                ':login'  => $loginId,
                ':name'   => $name,
                ':empid'  => $empId,
                ':desig'  => $desig,
                ':dept'   => $dept,
                ':role'   => $role,
                ':leader' => $reportsTo,
                ':status' => $status
            ]);
            $newId = (int)$pdo->lastInsertId();
            logAudit($pdo, 'team_member', $newId, 'CREATE', null, $body, $admin['login_id']);
            sendJson(['message' => 'Team member added successfully.', 'id' => $newId]);
        }
    }

    if ($action === 'toggle_status') {
        $id = (int)($body['id'] ?? 0);
        if (!$id) sendError('Invalid member ID.');
        $status = (isset($body['status']) && $body['status'] === 'INACTIVE') || (isset($body['is_active']) && !$body['is_active']) ? 'INACTIVE' : 'ACTIVE';

        $stmt = $pdo->prepare("UPDATE `team_members` SET status = :status WHERE id = :id");
        $stmt->execute([':status' => $status, ':id' => $id]);
        logAudit($pdo, 'team_member', $id, 'STATUS_CHANGE', null, ['status' => $status], $admin['login_id']);
        sendJson(['message' => "Member status updated to $status.", 'id' => $id, 'status' => $status]);
    }

    sendError('Invalid action specified.');
}

sendError('Method not allowed.', 405);

