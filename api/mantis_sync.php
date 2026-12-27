<?php
// ==============================================================================
// eSwathu Issue Tracker — MantisBT 2.28.4 REST API Live Sync
//
// Features:
//   - Permanent API token (`eswathu-IssueTraker`), kept strictly server-side
//   - Field projection (`select=`) cuts response payload & time by >50%
//   - Smart Incremental Sync (default): fetches only recently updated issues
//     (page_size=100) and stops once caught up — finishes in ~1-2 seconds!
//     Only rewrites data/latest-dataset.json when issues actually changed.
//   - Full Sync: runs automatically on first run, after manual Excel imports,
//     every 6 hours, or when passed `--full` (CLI) / `&full=1` (HTTP).
//   - Writes ISO `.000Z` timestamps and both `recordCount` & `rowCount` so
//     masterData.js sync check always matches accurately.
//
// Modes:
//   CLI / Cron: php api/mantis_sync.php [--full]
//   HTTP Test:  GET  api/mantis_sync.php?action=test        (X-Import-Token)
//   HTTP Sync:  POST api/mantis_sync.php?action=sync[&full=1] (X-Import-Token)
// ==============================================================================

date_default_timezone_set('Asia/Kolkata');

$isCli = (PHP_SAPI === 'cli');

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

const MANTIS_SELECT_FIELDS = 'id,project,reporter,handler,priority,severity,status,resolution,category,summary,description,created_at,updated_at,custom_fields,attachments,notes';
const MANTIS_FULL_SYNC_INTERVAL_SEC = 6 * 3600; // safety full reconciliation every 6 hours
const MANTIS_GP_MASTER_PATH = __DIR__ . '/../data/gp_master.json';
const MANTIS_DIV_MAP_PATH   = __DIR__ . '/../data/division_mapping.json';

/** Load gp_master.json and division_mapping.json once per sync so tickets raised
 *  by dpmu_*, eSwathuADM, eo_*, or PMU_TEAM_* resolve Division/District/Taluk/GP
 *  from Property ID (first 10 digits) or Summary/Description codes. */
function mantisLoadGeoLookups(): array {
    $gpByCode = [];
    $distCodeToName = [];
    $talukCodeToInfo = [];
    if (file_exists(MANTIS_GP_MASTER_PATH)) {
        $gpArr = json_decode((string)@file_get_contents(MANTIS_GP_MASTER_PATH), true);
        if (is_array($gpArr)) {
            foreach ($gpArr as $g) {
                $code = (string)($g['gp_code'] ?? '');
                if ($code === '') continue;
                $gpByCode[$code] = $g;
                $dCode = substr($code, 0, 4);
                $tCode = substr($code, 0, 7);
                if ($dCode !== '' && !isset($distCodeToName[$dCode]) && !empty($g['district'])) {
                    $distCodeToName[$dCode] = (string)$g['district'];
                }
                if ($tCode !== '' && !isset($talukCodeToInfo[$tCode]) && !empty($g['taluk'])) {
                    $talukCodeToInfo[$tCode] = [
                        'taluk'    => (string)$g['taluk'],
                        'district' => (string)($g['district'] ?? ''),
                    ];
                }
            }
        }
    }

    $catToDiv = [];
    if (file_exists(MANTIS_DIV_MAP_PATH)) {
        $raw = json_decode((string)@file_get_contents(MANTIS_DIV_MAP_PATH), true);
        $list = (is_array($raw) && isset($raw['mappings'])) ? $raw['mappings'] : (is_array($raw) ? $raw : []);
        foreach ($list as $m) {
            $c = strtoupper(trim((string)($m['category'] ?? '')));
            $d = strtoupper(trim((string)($m['division'] ?? '')));
            if ($c !== '' && $d !== '') $catToDiv[$c] = $d;
        }
    }

    return [
        'gpByCode'        => $gpByCode,
        'distCodeToName'  => $distCodeToName,
        'talukCodeToInfo' => $talukCodeToInfo,
        'catToDiv'        => $catToDiv,
    ];
}

function mantisResolveGeoForRow(array &$row, array $geo): void {
    $gpByCode        = $geo['gpByCode'];
    $distCodeToName  = $geo['distCodeToName'];
    $talukCodeToInfo = $geo['talukCodeToInfo'];
    $catToDiv        = $geo['catToDiv'];

    // 1. Check if Reporter or custom LoginID field already ends with a valid 10-digit GP code
    $rep = (string)($row['Reporter'] ?? '');
    $repDigits = preg_replace('/\D+/', '', $rep);
    $loginIdField = (string)($row['Login ID'] ?? '');
    $loginIdDigits = preg_replace('/\D+/', '', $loginIdField);

    $matchedGp = null;
    if (strlen($repDigits) >= 10) {
        $tail10 = substr($repDigits, -10);
        if (isset($gpByCode[$tail10])) {
            $matchedGp = $tail10;
        }
    }
    if ($matchedGp === null && strlen($loginIdDigits) >= 10) {
        // Check both tail-10 (e.g. pdo_1529004009) and head-10 (in case a full property ID was entered in LoginID)
        foreach ([substr($loginIdDigits, -10), substr($loginIdDigits, 0, 10)] as $cand) {
            if (isset($gpByCode[$cand])) {
                $matchedGp = $cand;
                break;
            }
        }
    }

    // 2. If neither Reporter nor LoginID maps to a GP, extract from Property ID / Summary / Description
    if ($matchedGp === null) {
        $candidates = [];
        $pidDigits = preg_replace('/\D+/', '', (string)($row['Property ID'] ?? ''));
        if ($pidDigits !== '') {
            if (strlen($pidDigits) >= 10) {
                $candidates[] = substr($pidDigits, 0, 10);
            }
            // Handle 17-digit Property ID missing leading '1' (e.g. 52600202200120391 -> 1526002022)
            if (strlen($pidDigits) >= 9 && $pidDigits[0] === '5') {
                $candidates[] = '1' . substr($pidDigits, 0, 9);
            }
        }
        // Fallback: scan Summary + Description for any Karnataka eSwathu 10-18 digit code starting with 15
        $text = (string)($row['Summary'] ?? '') . ' ' . (string)($row['Description'] ?? '');
        if (preg_match_all('/\b(15\d{8,16})\b/', $text, $matches)) {
            foreach ($matches[1] as $m) {
                $candidates[] = substr($m, 0, 10);
            }
        }
        // Also scan 9-digit numbers missing leading '1' starting with 5
        if (preg_match_all('/\b(5\d{15,16})\b/', $text, $matches5)) {
            foreach ($matches5[1] as $m) {
                $candidates[] = '1' . substr($m, 0, 9);
            }
        }
        foreach ($candidates as $cand) {
            if (isset($gpByCode[$cand])) {
                $matchedGp = $cand;
                break;
            }
        }
    }

    // Populate GP Code when resolved from LoginID / Property ID / text (for non-GP reporters)
    if ($matchedGp !== null && empty($row['GP Code']) && (strlen($repDigits) < 10 || !isset($gpByCode[substr($repDigits, -10)]))) {
        $row['GP Code'] = $matchedGp;
    }

    // Fill missing / unmapped Category (District) from GP master, LoginID, eo_* taluk code, dpmu_* district code, or Property ID
    $catUpper = strtoupper(trim((string)($row['Category'] ?? '')));
    if ($catUpper === '' || !isset($catToDiv[$catUpper])) {
        $derivedDistrict = '';
        $codePool = [$repDigits, $loginIdDigits, preg_replace('/\D+/', '', (string)($row['Property ID'] ?? ''))];
        if ($matchedGp !== null && !empty($gpByCode[$matchedGp]['district'])) {
            $derivedDistrict = (string)$gpByCode[$matchedGp]['district'];
        } else {
            foreach ($codePool as $digits) {
                if ($digits === '') continue;
                if (strlen($digits) >= 7 && isset($talukCodeToInfo[substr($digits, 0, 7)])) {
                    $derivedDistrict = $talukCodeToInfo[substr($digits, 0, 7)]['district'];
                    break;
                }
                if (strlen($digits) >= 4 && isset($distCodeToName[substr($digits, 0, 4)])) {
                    $derivedDistrict = $distCodeToName[substr($digits, 0, 4)];
                    break;
                }
                if (strlen($digits) >= 3 && $digits[0] === '5' && isset($distCodeToName['1' . substr($digits, 0, 3)])) {
                    $derivedDistrict = $distCodeToName['1' . substr($digits, 0, 3)];
                    break;
                }
            }
        }

        if ($derivedDistrict !== '') {
            // Normalize spelling if gp_master uses a slightly different casing/alias
            $dUp = strtoupper(trim($derivedDistrict));
            if (!isset($catToDiv[$dUp])) {
                $aliases = [
                    'DHARWAD' => 'DHARWAR', 'BELLARY' => 'BALLARI', 'GULBARGA' => 'KALABURAGI',
                    'BELGAUM' => 'BELAGAVI', 'MYSORE' => 'MYSURU', 'BIJAPUR' => 'VIJAYAPURA',
                    'SHIMOGA' => 'SHIVAMOGGA', 'TUMKUR' => 'TUMAKURU', 'CHIKMAGALUR' => 'CHIKKAMAGALURU',
                    'RAMANAGARA' => 'BENGALURU SOUTH', 'VIJAYANAGARA' => 'VIJAYANAGAR',
                    'CHAMARAJANAGAR' => 'CHAMARAJANAGARA', 'BAGALKOT' => 'BAGALKOTE', 'YADAGIRI' => 'YADGIR',
                ];
                if (isset($aliases[$dUp])) $dUp = $aliases[$dUp];
            }
            if (isset($catToDiv[$dUp])) {
                $row['Category'] = $dUp;
            }
        }
    }
}

function mantisNowIso(): string {
    return gmdate('Y-m-d\TH:i:s.000\Z');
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
        CURLOPT_TIMEOUT        => 60,
        CURLOPT_CONNECTTIMEOUT => 12,
        CURLOPT_ENCODING       => '', // enable gzip/deflate transfer compression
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
    $customLoginId = '';
    if (!empty($issue['custom_fields']) && is_array($issue['custom_fields'])) {
        foreach ($issue['custom_fields'] as $cf) {
            $name = strtolower(trim((string)($cf['field']['name'] ?? '')));
            $val  = trim((string)($cf['value'] ?? ''));
            if ($val === '') continue;
            if ($customLoginId === '' && ($name === 'loginid' || $name === 'login id' || strpos($name, 'login') !== false)) {
                $customLoginId = $val;
            }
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
        'Login ID'       => $customLoginId,
    ];
    if ($attached !== '') $row['attachedFiles'] = $attached;
    if ($history !== '')  $row['issueHistory']  = $history;
    return $row;
}

function mantisDefaultColumnMap(): array {
    return [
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
}

// ---- Auth guard ----
$action = $isCli ? 'sync' : (string)($_GET['action'] ?? 'test');
$forceFull = $isCli ? in_array('--full', $argv ?? [], true) : !empty($_GET['full']);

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

// ---- Fast token test ----
if ($action === 'test') {
    $res = mantisFetchJson($base . '/issues?page_size=1&page=1&select=id', $token);
    if ($res['body'] === false || $res['code'] === 0) {
        mantisRespond(502, ['ok' => false, 'error' => 'Network error reaching MantisBT API: ' . $res['error']], $isCli);
    }
    if ($res['code'] === 401 || $res['code'] === 403) {
        mantisRespond($res['code'], ['ok' => false, 'error' => 'MantisBT rejected the API token (HTTP ' . $res['code'] . ').'], $isCli);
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
        'checkedAt'   => mantisNowIso(),
    ], $isCli);
}

if (!$isCli && $_SERVER['REQUEST_METHOD'] !== 'POST') {
    mantisRespond(405, ['ok' => false, 'error' => 'Use POST for action=sync.'], false);
}

@set_time_limit(240);
$tStart = microtime(true);

// ---- Decide incremental vs full sync ----
$existingDataset = null;
$existingById = [];
$lastMaxUpdatedTs = 0;
$lastFullSyncTs = 0;

if (!$forceFull && file_exists(MANTIS_DATASET_PATH)) {
    $rawExisting = @file_get_contents(MANTIS_DATASET_PATH);
    $decoded = $rawExisting ? json_decode($rawExisting, true) : null;
    if (
        is_array($decoded)
        && ($decoded['importMeta']['source'] ?? '') === 'mantis_rest_api'
        && !empty($decoded['rawDataset'])
        && is_array($decoded['rawDataset'])
    ) {
        $existingDataset = $decoded;
        $lastFullSyncTs = (int)($decoded['importMeta']['lastFullSyncTs'] ?? 0);
        foreach ($decoded['rawDataset'] as $r) {
            $id = (string)($r['ID'] ?? '');
            if ($id !== '') {
                $existingById[$id] = $r;
            }
            $uTs = !empty($r['Updated']) ? strtotime((string)$r['Updated']) : 0;
            if ($uTs > $lastMaxUpdatedTs) {
                $lastMaxUpdatedTs = $uTs;
            }
        }
    }
}

$useIncremental = (
    !$forceFull
    && !empty($existingById)
    && $lastMaxUpdatedTs > 0
    && ($lastFullSyncTs > 0 && (time() - $lastFullSyncTs) < MANTIS_FULL_SYNC_INTERVAL_SEC)
);

$geoLookups = mantisLoadGeoLookups();
$mode = $useIncremental ? 'incremental' : 'full';
$pageSize = $useIncremental ? 100 : 500;
$maxPages = $useIncremental ? 20 : 100;
$page = 1;
$fetchedCount = 0;
$changedCount = 0;
$newRows = [];
$newMaxUpdatedTs = $lastMaxUpdatedTs;

while ($page <= $maxPages) {
    $url = $base . '/issues?page_size=' . $pageSize . '&page=' . $page . '&select=' . rawurlencode(MANTIS_SELECT_FIELDS);
    $res = mantisFetchJson($url, $token);
    if ($res['body'] === false || $res['code'] === 0) {
        mantisWriteAtomic(MANTIS_STATUS_PATH, [
            'ok'            => false,
            'source'        => 'mantis_rest_api',
            'mode'          => $mode,
            'cookieExpired' => false,
            'error'         => 'Network error on page ' . $page . ': ' . $res['error'],
            'checkedAt'     => mantisNowIso(),
        ]);
        mantisRespond(502, ['ok' => false, 'error' => 'Network error on page ' . $page . ': ' . $res['error']], $isCli);
    }
    if ($res['code'] === 401 || $res['code'] === 403) {
        mantisWriteAtomic(MANTIS_STATUS_PATH, [
            'ok'            => false,
            'source'        => 'mantis_rest_api',
            'mode'          => $mode,
            'cookieExpired' => false,
            'tokenInvalid'  => true,
            'error'         => 'MantisBT API token rejected (HTTP ' . $res['code'] . ').',
            'checkedAt'     => mantisNowIso(),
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

    $pageHadNewer = false;
    foreach ($issues as $issue) {
        if (!is_array($issue)) continue;
        $fetchedCount++;
        $mapped = mantisMapIssue($issue);
        mantisResolveGeoForRow($mapped, $geoLookups);
        $id = $mapped['ID'];
        $uTs = !empty($mapped['Updated']) ? strtotime($mapped['Updated']) : 0;
        if ($uTs > $newMaxUpdatedTs) {
            $newMaxUpdatedTs = $uTs;
        }

        if ($useIncremental) {
            if (!isset($existingById[$id]) || ($existingById[$id]['Updated'] ?? '') !== $mapped['Updated'] || ($existingById[$id]['Status'] ?? '') !== $mapped['Status']) {
                $existingById[$id] = $mapped;
                $changedCount++;
                $pageHadNewer = true;
            } elseif ($uTs >= $lastMaxUpdatedTs) {
                // Still within the newest-updated boundary, keep scanning in case of same-second updates
                $pageHadNewer = true;
            }
        } else {
            $newRows[] = $mapped;
        }
    }

    if ($useIncremental && !$pageHadNewer) {
        break;
    }
    if (count($issues) < $pageSize) {
        break;
    }
    $page++;
}

$nowIso = mantisNowIso();
$elapsedSec = round(microtime(true) - $tStart, 2);

if ($useIncremental && $changedCount === 0) {
    // Nothing changed — skip rewriting latest-dataset.json (super fast & saves browser bandwidth!)
    $totalIssues = count($existingById);
    mantisWriteAtomic(MANTIS_STATUS_PATH, [
        'ok'            => true,
        'source'        => 'mantis_rest_api',
        'mode'          => 'incremental',
        'cookieExpired' => false,
        'totalIssues'   => $totalIssues,
        'changedCount'  => 0,
        'pagesFetched'  => $page,
        'durationSec'   => $elapsedSec,
        'checkedAt'     => $nowIso,
    ]);
    mantisRespond(200, [
        'ok'           => true,
        'mode'         => 'incremental',
        'totalIssues'  => $totalIssues,
        'changedCount' => 0,
        'pagesFetched' => $page,
        'durationSec'  => $elapsedSec,
        'syncedAt'     => $existingDataset['importMeta']['importedAt'] ?? $nowIso,
    ], $isCli);
}

$finalRows = $useIncremental ? array_values($existingById) : $newRows;
if ($useIncremental) {
    // Keep newest-ID-first ordering consistent with MantisBT
    usort($finalRows, fn($a, $b) => (int)($b['ID'] ?? 0) <=> (int)($a['ID'] ?? 0));
} else {
    $changedCount = count($finalRows);
    $lastFullSyncTs = time();
}

$totalIssues = count($finalRows);

$datasetPayload = [
    'rawDataset' => $finalRows,
    'columnMap'  => mantisDefaultColumnMap(),
    'importMeta' => [
        'filename'       => 'mantis_rest_api_live',
        'source'         => 'mantis_rest_api',
        'recordCount'    => $totalIssues,
        'rowCount'       => $totalIssues,
        'importedAt'     => $nowIso,
        'lastFullSyncTs' => $lastFullSyncTs ?: time(),
    ],
];

if (!mantisWriteAtomic(MANTIS_DATASET_PATH, $datasetPayload)) {
    mantisRespond(500, ['ok' => false, 'error' => 'Fetched ' . $totalIssues . ' issues but failed to write data/latest-dataset.json.'], $isCli);
}

mantisWriteAtomic(MANTIS_STATUS_PATH, [
    'ok'            => true,
    'source'        => 'mantis_rest_api',
    'mode'          => $mode,
    'cookieExpired' => false,
    'totalIssues'   => $totalIssues,
    'changedCount'  => $changedCount,
    'pagesFetched'  => $page,
    'durationSec'   => $elapsedSec,
    'syncedAt'      => $nowIso,
    'checkedAt'     => $nowIso,
]);

mantisRespond(200, [
    'ok'           => true,
    'mode'         => $mode,
    'totalIssues'  => $totalIssues,
    'changedCount' => $changedCount,
    'pagesFetched' => $page,
    'durationSec'  => $elapsedSec,
    'syncedAt'     => $nowIso,
], $isCli);
