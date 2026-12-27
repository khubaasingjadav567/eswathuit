<?php
// ==============================================================================
// eSwathu Notice Proxy (CORS relay for citizenblz/notice-generated)
//
// Strictly relays 4 read/verify actions to:
//   https://eswathu.karnataka.gov.in/citizen_blz_api_live/
//
// Does NOT bypass or solve CAPTCHAs — the human user reads the official SVG
// CAPTCHA image and submits it manually via ?action=unlock. No tokens, passes,
// or cookies are stored on the server.
// ==============================================================================

header('X-Content-Type-Options: nosniff');

const CITIZEN_API_BASE = 'https://eswathu.karnataka.gov.in/citizen_blz_api_live';

$action = $_GET['action'] ?? '';

function respondJson(int $status, array $payload): void {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function getSearchPassHeader(): string {
    if (!empty($_SERVER['HTTP_X_SEARCH_PASS'])) {
        return trim((string)$_SERVER['HTTP_X_SEARCH_PASS']);
    }
    if (function_exists('getallheaders')) {
        foreach (getallheaders() as $k => $v) {
            if (strtolower($k) === 'x-search-pass') {
                return trim((string)$v);
            }
        }
    }
    return '';
}

function upstreamRequest(string $method, string $url, ?string $jsonBody = null, array $extraHeaders = []): array {
    $ch = curl_init($url);
    $headers = array_merge([
        'Accept: application/json, application/pdf',
        'Referer: https://eswathu.karnataka.gov.in/citizenblz/notice-generated',
        'Origin: https://eswathu.karnataka.gov.in',
    ], $extraHeaders);

    curl_setopt_array($ch, [
        CURLOPT_CUSTOMREQUEST  => $method,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_TIMEOUT        => 25,
        CURLOPT_CONNECTTIMEOUT => 10,
        CURLOPT_HTTPHEADER     => $headers,
        CURLOPT_USERAGENT      => 'Mozilla/5.0 (compatible; eSwathuCommandCenter/1.0)',
        CURLOPT_SSL_VERIFYPEER => true,
    ]);

    if ($jsonBody !== null) {
        curl_setopt($ch, CURLOPT_POSTFIELDS, $jsonBody);
    }

    $body = curl_exec($ch);
    $err  = curl_error($ch);
    $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $ct   = (string)curl_getinfo($ch, CURLINFO_CONTENT_TYPE);

    return ['code' => $code, 'body' => $body, 'error' => $err, 'contentType' => $ct];
}

if ($action === 'captcha') {
    $res = upstreamRequest('GET', CITIZEN_API_BASE . '/api/citizen-login/captcha?purpose=search');
    if ($res['body'] === false || $res['code'] === 0) {
        respondJson(502, ['success' => false, 'message' => 'Could not reach eSwathu CAPTCHA service.']);
    }
    http_response_code($res['code']);
    header('Content-Type: application/json; charset=utf-8');
    echo $res['body'];
    exit;
}

if ($action === 'unlock') {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        respondJson(405, ['success' => false, 'message' => 'POST required.']);
    }
    $raw = file_get_contents('php://input');
    $in  = json_decode($raw ?: '{}', true);
    $captchaId = trim((string)($in['captchaId'] ?? ''));
    $captcha   = trim((string)($in['captcha'] ?? ''));
    if ($captchaId === '' || $captcha === '') {
        respondJson(400, ['success' => false, 'message' => 'captchaId and captcha are required.']);
    }
    $payload = json_encode(['captchaId' => $captchaId, 'captcha' => $captcha]);
    $res = upstreamRequest(
        'POST',
        CITIZEN_API_BASE . '/api/property-search/guest-unlock',
        $payload,
        ['Content-Type: application/json']
    );
    if ($res['body'] === false || $res['code'] === 0) {
        respondJson(502, ['success' => false, 'message' => 'Could not reach eSwathu unlock service.']);
    }
    http_response_code($res['code']);
    header('Content-Type: application/json; charset=utf-8');
    echo $res['body'];
    exit;
}

if ($action === 'lookup') {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        respondJson(405, ['success' => false, 'message' => 'POST required.']);
    }
    $pass = getSearchPassHeader();
    if ($pass === '') {
        respondJson(428, ['success' => false, 'errorCode' => 'SearchCaptchaRequired', 'message' => 'CAPTCHA verification required.']);
    }
    $raw = file_get_contents('php://input');
    $in  = json_decode($raw ?: '{}', true);
    $districtCode = (int)($in['districtCode'] ?? 0);
    $talukCode    = preg_replace('/[^0-9]/', '', (string)($in['talukCode'] ?? ''));
    $gpCode       = preg_replace('/[^0-9]/', '', (string)($in['gpCode'] ?? ''));
    $villageCode  = preg_replace('/[^0-9]/', '', (string)($in['villageCode'] ?? ''));
    $propertyId   = preg_replace('/[^0-9A-Za-z]/', '', (string)($in['propertyId'] ?? ''));
    $byPropertyId = !empty($in['byPropertyId']);

    if ($districtCode <= 0 || $talukCode === '' || $gpCode === '') {
        respondJson(400, ['success' => false, 'message' => 'districtCode, talukCode, and gpCode are required.']);
    }

    $payload = json_encode([
        'districtCode' => $districtCode,
        'talukCode'    => $talukCode,
        'gpCode'       => $gpCode,
        'villageCode'  => $villageCode,
        'propertyId'   => $propertyId,
        'byPropertyId' => $byPropertyId,
    ]);

    $res = upstreamRequest(
        'POST',
        CITIZEN_API_BASE . '/api/property-search/notice-generated',
        $payload,
        ['Content-Type: application/json', 'x-search-pass: ' . $pass]
    );
    if ($res['body'] === false || $res['code'] === 0) {
        respondJson(502, ['success' => false, 'message' => 'Could not reach eSwathu notice service.']);
    }
    http_response_code($res['code']);
    header('Content-Type: application/json; charset=utf-8');
    echo $res['body'];
    exit;
}

if ($action === 'pdf') {
    $pass = getSearchPassHeader();
    if ($pass === '') {
        respondJson(428, ['success' => false, 'errorCode' => 'SearchCaptchaRequired', 'message' => 'CAPTCHA verification required.']);
    }
    $propertyCode  = preg_replace('/[^0-9]/', '', (string)($_GET['propertyCode'] ?? ''));
    $applicationNo = preg_replace('/[^0-9]/', '', (string)($_GET['applicationNo'] ?? ''));
    $propertyId    = preg_replace('/[^0-9A-Za-z]/', '', (string)($_GET['propertyId'] ?? ''));
    if ($propertyCode === '' || $applicationNo === '' || $propertyId === '') {
        respondJson(400, ['success' => false, 'message' => 'propertyCode, applicationNo, and propertyId are required.']);
    }
    $url = CITIZEN_API_BASE . '/api/property-search/notice-generated/pdf?' . http_build_query([
        'propertyCode'  => $propertyCode,
        'applicationNo' => $applicationNo,
        'propertyId'    => $propertyId,
    ]);
    $res = upstreamRequest('GET', $url, null, ['x-search-pass: ' . $pass]);
    if ($res['body'] === false || $res['code'] === 0) {
        respondJson(502, ['success' => false, 'message' => 'Could not fetch Notice PDF.']);
    }
    if ($res['code'] !== 200 || stripos($res['contentType'], 'pdf') === false) {
        http_response_code($res['code'] ?: 502);
        header('Content-Type: application/json; charset=utf-8');
        echo $res['body'] ?: json_encode(['success' => false, 'message' => 'PDF not available.']);
        exit;
    }
    header('Content-Type: application/pdf');
    header('Content-Disposition: inline; filename="notice-' . $propertyId . '.pdf"');
    header('Cache-Control: no-store');
    echo $res['body'];
    exit;
}

respondJson(400, ['success' => false, 'message' => 'Invalid action. Use captcha, unlock, lookup, or pdf.']);
