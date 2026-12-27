<?php
// ==============================================================================
// eSwathu Issue Tracker — MantisBT 2.28.4 REST API Live Sync
//
// Replaces manual expiring session cookies with a permanent API token
// (`eswathu-IssueTraker`). Keeps your token strictly server-side.
//
// Modes:
//   CLI / Cron: php api/mantis_sync.php
//   HTTP Test:  GET  api/mantis_sync.php?action=test   (header X-Import-Token)
//   HTTP Sync:  POST api/mantis_sync.php?action=sync   (header X-Import-Token)
//
// Writes:
//   - data/latest-dataset.json   (atomic write, same schema as save-dataset.php)
//   - data/live-sync-status.json (updates dashboard bell & health indicator)
// ==============================================================================

date_default_timezone_set('Asia/Kolkata');

$isCli = (PHP_SAPI === 'cli');

// Load server-only config (gitignored)
$configFile = __DIR__ . '/mantis_config.php';
if (file_exists($configFile)) {
    require_once $configFile;
}

if (!defined('MANTIS_API_TOKEN')) {
    define('MANTIS_API_TOKEN', (string)(getenv('MANTIS_API_TOKEN') ?: ''));
}
if (!defined('MANTIS_API_BASE')) {
    define('MANTIS_API_BASE', 'https://eswathu.karnataka.gov.in/eswathu_issues_tracker/api/rest');
}
if (!defined('MANTIS_SYNC_TRIGGER_TOKEN')) {
    define('MANTIS_SYNC_TRIGGER_TOKEN', (string)(getenv('MANTIS_SYNC_TRIGGER_TOKEN') ?: '96f742679dd756f1f6d107b069900bc8761cc7d83cf012b7'));
}
if (!defined('MANTIS_DATASET_PATH')) {
    define('MANTIS_DATASET_PATH', dirname(__DIR__) . '/data/latest-dataset.json');
}
if (!defined('MANTIS_STATUS_PATH')) {
    define('MANTIS_STATUS_PATH', dirname(__DIR__) . '/data/live-sync-status.json');
}

function mantisRespond(int $status, array $payload, bool $isCli): void {
    if ($isCli) {
        fwrite(($payload['ok'] ?? false) ? STDOUT : STDERR, json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . PHP_EOL);
        exit(($payload['ok'] ?? false) ? 0 : 1);
    }
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function mantisGetTriggerHeader(): string {
    if (!empty($_SERVER['HTTP_X_IMPORT_TOKEN'])) {
        return trim((string)$_SERVER['HTTP_X_IMPORT_TOKEN']);
    }
    if (function_exists('getallheaders')) {
        foreach (getallheaders() as $k => $v) {
            if (strtolower($k) === 'x-import-token') {
                return trim((string)$v);
            }
        }
    }
    return '';
}

function mantisWriteAtomic(string $path, array $data): bool {
    $dir = dirname($path);
    if (!is_dir($dir) && !@mkdir($dir, 0755, true)) {
        return false;
    }
    $tmp = $path . '.tmp.' . getmypid();
    $json = json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($json === false) {
        return false;
    }
    if (@file_put_contents($tmp, $json, LOCK_EX) === false) {
        return false;
    }
    return @rename($tmp, $path);
}

function mantisFetchJson(string $url, string $token): array {
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_TIMEOUT        => 45,
        CURLOPT_CONNECTTIMEOUT => 12,
        CURLOPT_HTTPHEADER     => [
            'Authorization: ' . $token,
            'Accept: application/json',
        ],
        CURLOPT_USERAGENT      => 'eSwathuCommandCenter/1.0 (MantisREST)',
        CURLOPT_SSL_VERIFYPEER => true,
    ]);
    $body = curl_exec($ch);
    $err  = curl_error($ch);
    $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    return ['code' => $code, 'body' => $body, 'error' => $err];
}

function mantisExtractLabel($obj): string {
    if (is_array($obj)) {
        return (string)($obj['label'] ?? $obj['name'] ?? $obj['real_name'] ?? '');
    }
    return (string)($obj ?? '');
}

function mantisMapIssue(array $issue): array {
    $customPropId = '';
    $customGpCode = '';
    if (!empty($issue['custom_fields']) && is_array($issue['custom_fields'])) {
        foreach ($issue['custom_fields'] as $cf) {
            $name = strtolower(trim((string)($cf['field']['name'] ?? '')));
            $val  = trim((string)($cf['value'] ?? ''));
            if ($val === '') continue;
            if ($customPropId === '' && (strpos($name, 'property') !== false || $name === 'pid')) {
                $customPropId = $val;
            }
            if ($customGpCode === '' && strpos($name, 'gp') !== false && strpos($name, 'code') !== false) {
                $customGpCode = $val;
            }
        }
    }

    $attached = '';
    if (!empty($issue['attachments']) && is_array($issue['attachments'])) {
        $names = [];
        foreach ($issue['attachments'] as $att) {
            if (!empty($att['filename'])) {
                $names[] = (string)$att['filename'];
            }
        }
        $attached = implode(', ', $names);
    }

    $history = '';
    if (!empty($issue['notes']) && is_array($issue['notes'])) {
        $lines = [];
        foreach ($issue['notes'] as $note) {
            $who  = mantisExtractLabel($note['reporter'] ?? []);
            $when = isset($note['created_at']) ? substr((string)$note['created_at'], 0, 16) : '';
            $txt  = trim((string)($note['text'] ?? ''));
            if ($txt !== '') {
                $lines[] = trim(($when ? "[$when] " : '') . ($who ? "$who: " : '') . $txt);
            }
        }
        $history = implode("\n", $lines);
    }

    $row = [
        'ID'             => (string)($issue['id'] ?? ''),
        'Project'        => mantisExtractLabel($issue['project'] ?? []),
        'Reporter'       => (string)($issue['reporter']['name'] ?? mantisExtractLabel($issue['reporter'] ?? [])),
        'Assigned To'    => (string)($issue['handler']['real_name'] ?? $issue['handler']['name'] ?? ''),
        'Priority'       => mantisExtractLabel($issue['priority'] ?? []),
        'Severity'       => mantisExtractLabel($issue['severity'] ?? []),
        'Status'         => mantisExtractLabel($issue['status'] ?? []),
        'Resolution'     => mantisExtractLabel($issue['resolution'] ?? []),
        'Category'       => mantisExtractLabel($issue['category'] ?? []),
        'Summary'        => (string)($issue['summary'] ?? ''),
        'Description'    => (string)($issue['description'] ?? ''),
        'Date Submitted' => (string)($issue['created_at'] ?? ''),
        'Updated'        => (string)($issue['updated_at'] ?? ''),
        'Property ID'    => $customPropId,
        'GP Code'        => $customGpCode,
    ];
    if ($attached !== '') $row['attachedFiles'] = $attached;
    if ($history !== '')  $row['issueHistory']  = $history;
    return $row;
}

// ---- Auth guard for HTTP calls ----
$action = $isCli ? 'sync' : (string)($_GET['action'] ?? 'test');
if (!$isCli) {
    $provided = mantisGetTriggerHeader();
    if ($provided === '' || !hash_equals(MANTIS_SYNC_TRIGGER_TOKEN, $provided)) {
        mantisRespond(403, ['ok' => false, 'error' => 'Unauthorized sync request.'], false);
    }
}

$token = trim(MANTIS_API_TOKEN);
if ($token === '' || strpos($token, 'PASTE_YOUR_') === 0) {
    mantisRespond(500, [
        'ok'    => false,
        'error' => 'MANTIS_API_TOKEN is not configured. Copy api/mantis_config.example.php to api/mantis_config.php and paste your eswathu-IssueTraker token.',
    ], $isCli);
}

$base = rtrim(MANTIS_API_BASE, '/');

// ---- Test mode (fast 1-issue verification) ----
if ($action === 'test') {
    $res = mantisFetchJson($base . '/issues?page_size=1&page=1', $token);
    if ($res['body'] === false || $res['code'] === 0) {
        mantisRespond(502, ['ok' => false, 'error' => 'Network error reaching MantisBT API: ' . $res['error']], $isCli);
    }
    if ($res['code'] === 401 || $res['code'] === 403) {
        mantisRespond($res['code'], ['ok' => false, 'error' => 'MantisBT rejected the API token (HTTP ' . $res['code'] . '). Verify eswathu-IssueTraker token.'], $isCli);
    }
    if ($res['code'] !== 200) {
        mantisRespond(502, ['ok' => false, 'error' => 'Unexpected HTTP ' . $res['code'] . ' from MantisBT REST API.'], $isCli);
    }
    $data = json_decode($res['body'], true);
    $sampleCount = isset($data['issues']) && is_array($data['issues']) ? count($data['issues']) : 0;
    mantisRespond(200, [
        'ok'          => true,
        'message'     => 'Connected to MantisBT REST API successfully.',
        'sampleCount' => $sampleCount,
        'sampleId'    => $sampleCount ? ($data['issues'][0]['id'] ?? null) : null,
        'checkedAt'   => gmdate('c'),
    ], $isCli);
}

// ---- Full paginated sync ----
if (!$isCli && $_SERVER['REQUEST_METHOD'] !== 'POST') {
    mantisRespond(405, ['ok' => false, 'error' => 'Use POST for action=sync.'], false);
}

@set_time_limit(240);

$pageSize = 200;
$maxPages = 200; // safety cap: 40,000 issues
$rawRows  = [];
$page     = 1;

while ($page <= $maxPages) {
    $url = $base . '/issues?page_size=' . $pageSize . '&page=' . $page;
    $res = mantisFetchJson($url, $token);
    if ($res['body'] === false || $res['code'] === 0) {
        mantisWriteAtomic(MANTIS_STATUS_PATH, [
            'ok'            => false,
            'source'        => 'mantis_rest_api',
            'cookieExpired' => false,
            'error'         => 'Network error on page ' . $page . ': ' . $res['error'],
            'checkedAt'     => gmdate('c'),
        ]);
        mantisRespond(502, ['ok' => false, 'error' => 'Network error on page ' . $page . ': ' . $res['error']], $isCli);
    }
    if ($res['code'] === 401 || $res['code'] === 403) {
        mantisWriteAtomic(MANTIS_STATUS_PATH, [
            'ok'            => false,
            'source'        => 'mantis_rest_api',
            'cookieExpired' => false,
            'tokenInvalid'  => true,
            'error'         => 'MantisBT API token rejected (HTTP ' . $res['code'] . ').',
            'checkedAt'     => gmdate('c'),
        ]);
        mantisRespond($res['code'], ['ok' => false, 'error' => 'MantisBT API token rejected (HTTP ' . $res['code'] . ').'], $isCli);
    }
    if ($res['code'] !== 200) {
        mantisRespond(502, ['ok' => false, 'error' => 'HTTP ' . $res['code'] . ' on page ' . $page], $isCli);
    }

    $json   = json_decode($res['body'], true);
    $issues = isset($json['issues']) && is_array($json['issues']) ? $json['issues'] : [];
    if (!$issues) {
        break;
    }

    foreach ($issues as $issue) {
        if (is_array($issue)) {
            $rawRows[] = mantisMapIssue($issue);
        }
    }

    if (count($issues) < $pageSize) {
        break;
    }
    $page++;
}

$nowIso = gmdate('c');

$columnMap = [
    'ticketId'     => 'ID',
    'project'      => 'Project',
    'loginId'      => 'Reporter',
    'assignedTo'   => 'Assigned To',
    'priority'     => 'Priority',
    'severity'     => 'Severity',
    'status'       => 'Status',
    'resolution'   => 'Resolution',
    'category'     => 'Category',
    'summary'      => 'Summary',
    'description'  => 'Description',
    'raisedDate'   => 'Date Submitted',
    'updatedDate'  => 'Updated',
    'propertyId'   => 'Property ID',
    'gpCodeDirect' => 'GP Code',
];

$datasetPayload = [
    'rawDataset' => $rawRows,
    'columnMap'  => $columnMap,
    'importMeta' => [
        'filename'   => 'mantis_rest_api_live',
        'source'     => 'mantis_rest_api',
        'rowCount'   => count($rawRows),
        'importedAt' => $nowIso,
    ],
];

if (!mantisWriteAtomic(MANTIS_DATASET_PATH, $datasetPayload)) {
    mantisRespond(500, ['ok' => false, 'error' => 'Fetched ' . count($rawRows) . ' issues but failed to write data/latest-dataset.json. Check folder permissions.'], $isCli);
}

mantisWriteAtomic(MANTIS_STATUS_PATH, [
    'ok'            => true,
    'source'        => 'mantis_rest_api',
    'cookieExpired' => false,
    'totalIssues'   => count($rawRows),
    'pagesFetched'  => $page,
    'syncedAt'      => $nowIso,
    'checkedAt'     => $nowIso,
]);

mantisRespond(200, [
    'ok'           => true,
    'totalIssues'  => count($rawRows),
    'pagesFetched' => $page,
    'syncedAt'     => $nowIso,
], $isCli);
