<?php
// ==============================================================================
// eSwathu Team Activity Module - Database Configuration & Helpers
// Reuses the root database credentials and PDO connection.
// ==============================================================================

date_default_timezone_set('Asia/Kolkata');

// Locate existing config file
$configCandidates = [
    __DIR__ . '/../../eswathu-live-sync/config/config.php',
    '/home/u278446798/domains/khubaasing.in/public_html/eswathu-live-sync/config/config.php',
    __DIR__ . '/../config.php',
    __DIR__ . '/config.local.php'
];

$configLoaded = false;
foreach ($configCandidates as $candidate) {
    if (file_exists($candidate)) {
        require_once $candidate;
        $configLoaded = true;
        break;
    }
}

if (!$configLoaded) {
    // Fallback defaults if running in standalone testing environment
    if (!defined('DB_HOST')) define('DB_HOST', 'localhost');
    if (!defined('DB_NAME')) define('DB_NAME', 'u278446798_eswathu');
    if (!defined('DB_USER')) define('DB_USER', 'u278446798_eswathu');
    if (!defined('DB_PASS')) define('DB_PASS', 'eSwathudata@#0026');
}

/**
 * Returns a shared PDO instance with strict error handling and UTF-8 collation.
 */
function getTeamDb(): PDO {
    static $pdo = null;
    if ($pdo === null) {
        $dsn = "mysql:host=" . DB_HOST . ";dbname=" . DB_NAME . ";charset=utf8mb4";
        $options = [
            PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES   => false,
        ];
        $pdo = new PDO($dsn, DB_USER, DB_PASS, $options);
    }
    return $pdo;
}

/**
 * Sends a standardized JSON success response.
 */
function sendJson(mixed $data, int $statusCode = 200): void {
    http_response_code($statusCode);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['ok' => true, 'data' => $data], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

/**
 * Sends a standardized JSON error response.
 */
function sendError(string $message, int $statusCode = 400, array $extra = []): void {
    http_response_code($statusCode);
    header('Content-Type: application/json; charset=utf-8');
    $payload = array_merge(['ok' => false, 'error' => $message], $extra);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

/**
 * Writes an audit record to team_activity_audit_logs.
 */
function logAudit(
    PDO $pdo,
    string $entityType,
    int $entityId,
    string $action,
    mixed $oldValues,
    mixed $newValues,
    string $performedBy
): void {
    try {
        $stmt = $pdo->prepare("
            INSERT INTO `team_activity_audit_logs`
            (`entity_type`, `entity_id`, `action`, `old_values`, `new_values`, `performed_by`, `ip_address`, `created_at`)
            VALUES (:type, :id, :action, :old, :new, :by, :ip, NOW())
        ");
        $stmt->execute([
            ':type'   => $entityType,
            ':id'     => $entityId,
            ':action' => $action,
            ':old'    => $oldValues !== null ? json_encode($oldValues, JSON_UNESCAPED_UNICODE) : null,
            ':new'    => $newValues !== null ? json_encode($newValues, JSON_UNESCAPED_UNICODE) : null,
            ':by'     => $performedBy,
            ':ip'     => $_SERVER['REMOTE_ADDR'] ?? '127.0.0.1'
        ]);
    } catch (Exception $e) {
        error_log("[team_audit] Failed to write audit log: " . $e->getMessage());
    }
}

/**
 * Parses and returns the JSON payload from the request body.
 */
function getJsonBody(): array {
    $raw = file_get_contents('php://input');
    if (!$raw) return [];
    $data = json_decode($raw, true);
    return is_array($data) ? $data : [];
}

