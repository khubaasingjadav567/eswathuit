<?php
// ==============================================================================
// eSwathu Team Activity Module - Settings API
// Endpoints:
//   GET  - Read settings (submission deadline, working days, holidays, etc.)
//   POST - Update settings (Admin only)
// ==============================================================================

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/auth_check.php';

header('Content-Type: application/json; charset=utf-8');

$pdo = getTeamDb();
$method = $_SERVER['REQUEST_METHOD'];

if ($method === 'GET') {
    $stmt = $pdo->query("SELECT setting_key, setting_value FROM `team_activity_settings`");
    $raw = $stmt->fetchAll(PDO::FETCH_KEY_PAIR);
    
    // Parse JSON values
    $settings = [];
    foreach ($raw as $k => $v) {
        $decoded = json_decode($v, true);
        $settings[$k] = (json_last_error() === JSON_ERROR_NONE) ? $decoded : $v;
    }

    sendJson(['settings' => $settings]);
}

if ($method === 'POST') {
    $admin = requireAdmin();
    $body = getJsonBody();
    $updates = $body['settings'] ?? [];

    if (!is_array($updates) || empty($updates)) {
        sendError('Settings payload must be a non-empty object.');
    }

    $stmt = $pdo->prepare("
        INSERT INTO `team_activity_settings` (`setting_key`, `setting_value`, `updated_by`)
        VALUES (:key, :val, :by)
        ON DUPLICATE KEY UPDATE `setting_value` = VALUES(`setting_value`), `updated_by` = VALUES(`updated_by`), `updated_at` = NOW()
    ");

    $oldSettings = $pdo->query("SELECT setting_key, setting_value FROM `team_activity_settings`")->fetchAll(PDO::FETCH_KEY_PAIR);

    foreach ($updates as $key => $val) {
        $key = trim($key);
        if ($key === '') continue;
        $valStr = is_array($val) || is_bool($val) || is_numeric($val) ? json_encode($val) : (string)$val;
        $stmt->execute([':key' => $key, ':val' => $valStr, ':by' => $admin['login_id']]);
    }

    logAudit($pdo, 'settings', 1, 'UPDATE', $oldSettings, $updates, $admin['login_id']);
    sendJson(['message' => 'Settings saved successfully.']);
}

sendError('Method not allowed.', 405);

