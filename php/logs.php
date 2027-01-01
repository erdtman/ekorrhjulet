<?php
/**
 * Read-only access to the app's log, for troubleshooting. Apache runs this, not
 * the app, so it also works when the app is down. README.md shows how to use it.
 *
 * The caller proves who they are with a token in a header: in the URL it would
 * end up in other logs. Only the token's hash is on this server, outside the
 * public folder. Until the deploy has put one there, the log is closed.
 *
 *   start, end  show only what was logged from and until these times, such as
 *               2027-01-01T18:00:00Z or 2027-01-01T19:00+01:00
 *   lines       without start: how many of the latest lines to show (200)
 *   follow=1    then keep sending new lines as they are logged, until end or
 *               for 5 minutes, whichever comes first. Lines arrive at once over
 *               HTTP/2 without compression, which is what curl asks for. Apache may
 *               otherwise hold them back until it has enough to send.
 */
declare(strict_types=1);

const APP_DIR = __DIR__ . '/../ekorrhjulet-server';
const FOLLOW_SECONDS = 300;
const KEEP_ALIVE_SECONDS = 15;

function refuse(int $status, string $reason): void
{
    http_response_code($status);
    exit("$reason\n");
}

header('Content-Type: text/plain; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');

if (in_array($_SERVER['HTTPS'] ?? '', ['', 'off'], true)) {
    refuse(403, 'Use https. If you just sent the token over http, replace it.');
}
$hash = trim((string) @file_get_contents(APP_DIR . '/log-token.sha256'));
if (!preg_match('/^[0-9a-f]{64}$/', $hash)) {
    refuse(503, 'The log is closed: no token has been set up.');
}
$token = $_SERVER['HTTP_X_LOG_TOKEN'] ?? '';
if ($token === '' || !hash_equals($hash, hash('sha256', $token))) {
    refuse(401, 'Send the right token in the X-Log-Token header.');
}

/** A time from the query, written the way the log writes it, so that the two compare as text. */
function timeParam(string $name): ?string
{
    $value = $_GET[$name] ?? null;
    if ($value === null) {
        return null;
    }
    if (is_string($value)) {
        $value = str_replace(' ', '+', $value); // a + that wasn't encoded arrives as a space
        if (preg_match('/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d{1,3})?)?(Z|[+-]\d\d:\d\d)$/D', $value)) {
            try {
                $time = new DateTimeImmutable($value);
                return $time->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d\TH:i:s.v\Z');
            } catch (Exception $e) {
                // Not a real time, such as 25:00.
            }
        }
    }
    refuse(400, "$name must be a time with a time zone, such as 2027-01-01T18:00:00Z or 2027-01-01T19:00+01:00.");
}

$start = timeParam('start');
$end = timeParam('end');
$limit = filter_var($_GET['lines'] ?? 200, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => 10000]]);
if ($limit === false) {
    refuse(400, 'lines must be a number from 1 to 10000.');
}
$follow = ($_GET['follow'] ?? '') === '1';

/** One file per day, oldest first: the name holds the date. */
function logFiles(): array
{
    return glob(APP_DIR . '/data/logs/app-????-??-??.log') ?: [];
}

/** The wanted lines after $offset, which moves along. Leaves a line that is still being written for next time. */
function newLines(string $file, int &$offset, ?string $start, ?string $end): Generator
{
    $handle = @fopen($file, 'rb');
    if (!$handle) {
        return; // the app just deleted it for being too old
    }
    fseek($handle, $offset);
    while (($line = fgets($handle)) !== false && substr($line, -1) === "\n") {
        $offset += strlen($line);
        $time = substr($line, 0, 24);
        if (($start === null || strcmp($time, $start) >= 0) && ($end === null || strcmp($time, $end) <= 0)) {
            yield $line;
        }
    }
    fclose($handle);
}

// Send every line at once instead of collecting them.
ini_set('zlib.output_compression', '0');
while (ob_get_level() > 0) {
    ob_end_clean();
}

$files = logFiles();
$offsets = array_fill_keys($files, 0);
if ($start !== null) {
    foreach ($files as $file) {
        foreach (newLines($file, $offsets[$file], $start, $end) as $line) {
            echo $line;
        }
    }
} else {
    $latest = [];
    foreach (array_reverse($files) as $file) {
        $lines = iterator_to_array(newLines($file, $offsets[$file], null, $end), false);
        $latest = array_slice(array_merge($lines, $latest), -$limit);
        if (count($latest) === $limit) {
            break;
        }
    }
    echo implode('', $latest);
}
flush();

$current = $files ? end($files) : '';
$stopAt = time() + FOLLOW_SECONDS;
$sentAt = time();
while ($follow) {
    // Decided before reading, so that the last read is after the end.
    $follow = time() < $stopAt && ($end === null || strcmp(gmdate('Y-m-d\TH:i:s.000\Z'), $end) <= 0);
    usleep(500000);
    foreach (logFiles() as $file) {
        if (strcmp($file, $current) < 0) {
            continue;
        }
        $current = $file; // a new day starts a new file
        $offsets[$file] = $offsets[$file] ?? 0;
        foreach (newLines($file, $offsets[$file], $start, $end) as $line) {
            echo $line;
            $sentAt = time();
        }
    }
    // An empty line now and then keeps the connection open, and ends this script when nobody listens any more.
    if (time() - $sentAt >= KEEP_ALIVE_SECONDS) {
        echo "\n";
        $sentAt = time();
    }
    flush();
}
