<?php
// ==============================================================================
// Copy this file to `api/mantis_config.php` on Hostinger and paste your real
// MantisBT API token (`eswathu-IssueTraker`). NEVER commit `mantis_config.php`
// to GitHub!
// ==============================================================================

// Permanent API token from:
// https://eswathu.karnataka.gov.in/eswathu_issues_tracker/ -> My Account -> API Tokens
define('MANTIS_API_TOKEN', 'PASTE_YOUR_eswathu-IssueTraker_TOKEN_HERE');

// Optional override (defaults to the official tracker REST API)
define('MANTIS_API_BASE', 'https://eswathu.karnataka.gov.in/eswathu_issues_tracker/api/rest');

// Matches IMPORT_TOKEN in js/persistence.js so browser "Sync Now" requests are gated
define('MANTIS_SYNC_TRIGGER_TOKEN', '96f742679dd756f1f6d107b069900bc8761cc7d83cf012b7');

// Path where the dashboard reads its shared dataset & status
define('MANTIS_DATASET_PATH', dirname(__DIR__) . '/data/latest-dataset.json');
define('MANTIS_STATUS_PATH', dirname(__DIR__) . '/data/live-sync-status.json');
