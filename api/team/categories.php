<?php
// ==============================================================================
// eSwathu Team Activity Module - Work Categories API
// Endpoints:
//   GET  - List categories (active for members, all for admin)
//   POST - Add / Edit / Toggle active status (Admin only)
// ==============================================================================

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/auth_check.php';

header('Content-Type: application/json; charset=utf-8');

$pdo = getTeamDb();
$method = $_SERVER['REQUEST_METHOD'];

if ($method === 'GET') {
    $member = resolveCurrentMember();
    $isAdmin = $member && in_array($member['role'], ['SUPER_ADMIN', 'ADMIN']);
    $includeInactive = $isAdmin && isset($_GET['all']) && $_GET['all'] === '1';

    $sql = "SELECT id, category_name, description, display_order, is_active FROM `team_activity_categories`";
    if (!$includeInactive) {
        $sql .= " WHERE is_active = 1";
    }
    $sql .= " ORDER BY display_order ASC, category_name ASC";

    $stmt = $pdo->query($sql);
    $categories = $stmt->fetchAll();
    sendJson(['categories' => $categories]);
}

if ($method === 'POST') {
    $admin = requireAdmin();
    $body = getJsonBody();
    $action = $body['action'] ?? 'save';

    if ($action === 'save' || $action === 'save_category') {
        $id = isset($body['id']) ? (int)$body['id'] : null;
        $name = trim($body['category_name'] ?? '');
        $desc = trim($body['description'] ?? '');
        $order = isset($body['display_order']) ? (int)$body['display_order'] : 0;
        $isActive = isset($body['is_active']) ? (int)(bool)$body['is_active'] : 1;

        if ($name === '') {
            sendError('Category name is required.');
        }

        if ($id) {
            // Update existing
            $oldStmt = $pdo->prepare("SELECT * FROM `team_activity_categories` WHERE id = :id");
            $oldStmt->execute([':id' => $id]);
            $old = $oldStmt->fetch();

            $stmt = $pdo->prepare("
                UPDATE `team_activity_categories`
                SET category_name = :name, description = :desc, display_order = :order, is_active = :active
                WHERE id = :id
            ");
            $stmt->execute([':name' => $name, ':desc' => $desc, ':order' => $order, ':active' => $isActive, ':id' => $id]);
            logAudit($pdo, 'category', $id, 'UPDATE', $old, ['category_name' => $name, 'is_active' => $isActive], $admin['login_id']);
            sendJson(['message' => 'Category updated successfully.', 'id' => $id]);
        } else {
            // Insert new
            $stmt = $pdo->prepare("
                INSERT INTO `team_activity_categories` (category_name, description, display_order, is_active)
                VALUES (:name, :desc, :order, :active)
            ");
            $stmt->execute([':name' => $name, ':desc' => $desc, ':order' => $order, ':active' => $isActive]);
            $newId = (int)$pdo->lastInsertId();
            logAudit($pdo, 'category', $newId, 'CREATE', null, ['category_name' => $name], $admin['login_id']);
            sendJson(['message' => 'Category added successfully.', 'id' => $newId]);
        }
    }

    if ($action === 'toggle_status') {
        $id = (int)($body['id'] ?? 0);
        if (!$id) sendError('Invalid category ID.');
        $active = (int)(bool)($body['is_active'] ?? 0);

        $stmt = $pdo->prepare("UPDATE `team_activity_categories` SET is_active = :active WHERE id = :id");
        $stmt->execute([':active' => $active, ':id' => $id]);
        logAudit($pdo, 'category', $id, $active ? 'ACTIVATE' : 'DEACTIVATE', null, ['is_active' => $active], $admin['login_id']);
        sendJson(['message' => 'Category status updated.', 'id' => $id, 'is_active' => $active]);
    }

    sendError('Invalid action specified.');
}

sendError('Method not allowed.', 405);

