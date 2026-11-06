<?php
// ==============================================================================
// eSwathu Team Activity Module - Authentication & Role Verification Helper
// Validates caller against the team_members and users databases.
// ==============================================================================

require_once __DIR__ . '/config.php';

/**
 * Resolves the authenticated team member from HTTP headers or request session.
 */
function resolveCurrentMember(): ?array {
    static $currentMember = null;
    if ($currentMember !== null) {
        return $currentMember;
    }

    $loginId = trim($_SERVER['HTTP_X_USER_LOGIN'] ?? '');
    if ($loginId === '') {
        // Also check authorization header or GET parameter for downloads
        $loginId = trim($_GET['auth_user'] ?? '');
    }

    if ($loginId === '') {
        return null;
    }

    try {
        $pdo = getTeamDb();
        $stmt = $pdo->prepare("
            SELECT id, login_id, member_name, employee_id, designation, department, role, reports_to, status
            FROM `team_members`
            WHERE LOWER(login_id) = LOWER(:login) AND status = 'ACTIVE'
            LIMIT 1
        ");
        $stmt->execute([':login' => $loginId]);
        $row = $stmt->fetch();
        if ($row) {
            $currentMember = $row;
            return $currentMember;
        }

        // If user exists in users table as SUPER_ADMIN or Admin, auto-provision into team_members
        $userStmt = $pdo->prepare("
            SELECT id, username, role FROM `users` WHERE LOWER(username) = LOWER(:u) AND active = 1 LIMIT 1
        ");
        $userStmt->execute([':u' => $loginId]);
        $userRow = $userStmt->fetch();
        if ($userRow) {
            $isSuper = strtoupper($userRow['role']) === 'SUPER_ADMIN' || strtolower($loginId) === 'admin';
            $assignedRole = $isSuper ? 'SUPER_ADMIN' : 'TEAM_MEMBER';
            $ins = $pdo->prepare("
                INSERT INTO `team_members` (`login_id`, `member_name`, `designation`, `department`, `role`, `status`)
                VALUES (:login, :name, :desig, :dept, :role, 'ACTIVE')
            ");
            $ins->execute([
                ':login' => $loginId,
                ':name'  => ucwords(str_replace('_', ' ', $loginId)),
                ':desig' => $isSuper ? 'Super Administrator' : 'Support Engineer',
                ':dept'  => $isSuper ? 'State PMU' : 'eSwathu Operations',
                ':role'  => $assignedRole
            ]);
            $newId = (int)$pdo->lastInsertId();
            $currentMember = [
                'id'          => $newId,
                'login_id'    => $loginId,
                'member_name' => ucwords(str_replace('_', ' ', $loginId)),
                'designation' => $isSuper ? 'Super Administrator' : 'Support Engineer',
                'department'  => $isSuper ? 'State PMU' : 'eSwathu Operations',
                'role'        => $assignedRole,
                'reports_to'  => null,
                'status'      => 'ACTIVE'
            ];
            return $currentMember;
        }
    } catch (Exception $e) {
        error_log("[auth_check] Error resolving member: " . $e->getMessage());
    }

    return null;
}

/**
 * Ensures caller is an authenticated team member.
 */
function requireAuth(): array {
    $member = resolveCurrentMember();
    if (!$member) {
        sendError('Unauthorized. Please log in to eSwathu Command Center.', 401);
    }
    return $member;
}

/**
 * Ensures caller is a Super Admin or Administrator.
 */
function requireAdmin(): array {
    $member = requireAuth();
    if ($member['role'] !== 'SUPER_ADMIN' && $member['role'] !== 'ADMIN') {
        sendError('Access restricted to Administrators.', 403);
    }
    return $member;
}

/**
 * Ensures caller is a Team Leader, Admin, or Super Admin.
 */
function requireTeamLeaderOrAdmin(): array {
    $member = requireAuth();
    if (!in_array($member['role'], ['SUPER_ADMIN', 'ADMIN', 'TEAM_LEADER'])) {
        sendError('Access restricted to Team Leaders and Administrators.', 403);
    }
    return $member;
}

/**
 * Checks if a member can view or review another member's activities.
 */
function canAccessMemberData(array $currentMember, int $targetMemberId): bool {
    if (in_array($currentMember['role'], ['SUPER_ADMIN', 'ADMIN'])) {
        return true;
    }
    if ($currentMember['id'] == $targetMemberId) {
        return true;
    }
    if ($currentMember['role'] === 'TEAM_LEADER') {
        // Check if target member reports to this leader
        $pdo = getTeamDb();
        $stmt = $pdo->prepare("SELECT reports_to FROM `team_members` WHERE id = :mid");
        $stmt->execute([':mid' => $targetMemberId]);
        $reportsTo = $stmt->fetchColumn();
        return $reportsTo == $currentMember['id'];
    }
    return false;
}

