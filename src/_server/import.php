<?php

/**
 * import.php — what the Import dialog asks of the server when it imports from an address: the text found there (importFetch), which the browser often may not read itself (no CORS), and a copy of a media file (fileImportFromUrl).
 *
 * Both make this server fetch an address a user names. So both are for signed-in users, POST only (ajaxServer.php), and fetch through ftFetchPublic() (functions.incl.php): http and https, public addresses only on every redirect hop, certificates verified, a limit on what is read.
 *
 * Every failure carries a "reason" beside its code, for the dialog to say what happened.
 *
 * importFetch — unlike every other action, "status" in its answer is the HTTP status of the address that was fetched (200), not "success": the answer stands in for a response the browser could not read itself. Failures that got no response have "status": "fail".
 *     0    success: { status, url (after redirects), contentType, text (UTF-8) }
 *     1    not signed in, or the account is not active (no reason; requireLogin())
 *     2    "refused"      no http(s) URL, or an address that is not on the public internet (also after a redirect)
 *     3    "dns"          the host does not resolve
 *     4    "tls"          the certificate or the encrypted connection is not in order (caBundle: true when this server has no CA certificates to check with)
 *     5    "timeout"
 *     6    "http"         the address answered with an error; "status" (and "remoteStatus") has its HTTP status. Its body is not passed on.
 *     7    "tooLarge"     more than 5 MB
 *     8    "notText"      not a kind of text that is passed on; "contentType" says what it is
 *     9    "rateLimited"  more than 600 fetches in 10 minutes (a discovery of a large instance makes up to 250); HTTP 429, Retry-After, and "retryAfter" (seconds)
 *     10   "network"      no connection, a broken transfer, too many redirects
 *     403  with a personal API token (tokens.php)
 *
 * fileImportFromUrl (fileUpload's codes, files.php)
 *     0    success: response { resource, resId }, as fileUpload answers
 *     1    not signed in, or the account is not active (no reason)
 *     3    "storage"       the resources folder is missing or cannot be written
 *     4    the download failed: "dns", "tls", "timeout", "network", or "http" with "remoteStatus"
 *     6    "transcoding"   the file would have to be transcoded (not MP4 / MP3) and FFmpeg is missing or failed
 *     8    "missing"       no url or no name
 *     9    "notMedia"      not an image, a video, a sound or a PDF (a page, a playlist, an SVG that cannot be read)
 *     10   "tooLarge"      larger than this server's upload limit
 *     11   "refused"       no http(s) URL, or an address that is not on the public internet
 *     20   "uploadsOff"    uploads are switched off (config.json → allowUploads)
 */

require_once("./config.php");
require_once("./user.php");
require_once("./files.php");

/**
 * The Accept headers importFetch sends, by what the dialog is looking for: data (FrameTrail's formats and IIIF manifests, which some servers only hand out when asked for JSON-LD with the IIIF profile), a page, or subtitles.
 */
function ftImportAcceptHeaders() {
    return array(
        "data" => 'application/ld+json;profile="http://iiif.io/api/presentation/3/context.json", application/ld+json;q=0.9, application/json;q=0.9, text/html;q=0.8, */*;q=0.5',
        "page" => 'text/html, application/xhtml+xml;q=0.9, */*;q=0.5',
        "vtt"  => 'text/vtt, text/plain;q=0.8, */*;q=0.5'
    );
}

/**
 * I say whether a content type is text that importFetch passes on: pages, JSON of every kind, subtitles, stylesheets and plain text. Not scripts, and nothing binary.
 *
 * @param string $contentType  as the server sent it ("text/html; charset=utf-8")
 * @return bool
 */
function ftImportIsTextType($contentType) {

    $type = strtolower(trim(explode(";", (string)$contentType)[0]));

    return in_array($type, array(
            "text/html", "application/xhtml+xml",
            "application/json", "application/ld+json", "application/activity+json",
            "text/vtt", "text/css", "text/plain"
        ), true)
        || preg_match('#^[a-z0-9.-]+/[a-z0-9.+-]*\+json$#', $type) === 1;

}

/**
 * I return a fetched body as UTF-8 text: converted from the character set its content type names (or a byte order mark, or a page's own <meta charset>), without a byte order mark, and with anything that is no character replaced. The answer is JSON, which takes nothing else.
 *
 * @param string $body
 * @param string $contentType
 * @return string
 */
function ftImportToUtf8($body, $contentType) {

    $body    = (string)$body;
    $charset = "";

    if (strncmp($body, "\xEF\xBB\xBF", 3) === 0) {
        $body    = substr($body, 3);
        $charset = "utf-8";
    } elseif (strncmp($body, "\xFF\xFE", 2) === 0) {
        $body    = substr($body, 2);
        $charset = "utf-16le";
    } elseif (strncmp($body, "\xFE\xFF", 2) === 0) {
        $body    = substr($body, 2);
        $charset = "utf-16be";
    } elseif (preg_match('/charset\s*=\s*["\']?([A-Za-z0-9._:-]+)/i', (string)$contentType, $match)) {
        $charset = strtolower($match[1]);
    } elseif (!mb_check_encoding($body, "UTF-8")) {
        // Nothing says what it is, and it is not UTF-8: what a page says of itself, else the usual guess for old pages.
        $charset = preg_match('/<meta[^>]+charset\s*=\s*["\']?([A-Za-z0-9._:-]+)/i', substr($body, 0, 4096), $match)
            ? strtolower($match[1])
            : "windows-1252";
    }

    if ($charset !== "" && $charset !== "utf-8" && $charset !== "utf8") {
        $converted = false;
        try {
            // An encoding mbstring does not know is an error in PHP 8 and a warning before.
            $converted = @mb_convert_encoding($body, "UTF-8", $charset);
        } catch (\Throwable $e) {
            $converted = false;
        }
        if (!is_string($converted) && function_exists("iconv")) {
            $converted = @iconv($charset, "UTF-8//IGNORE", $body);
        }
        if (is_string($converted)) {
            $body = $converted;
        }
    }

    if (!mb_check_encoding($body, "UTF-8")) {
        $body = function_exists("mb_scrub") ? mb_scrub($body, "UTF-8") : mb_convert_encoding($body, "UTF-8", "UTF-8");
    }

    return $body;

}

/**
 * I answer a failed fetch (ftFetchPublic()) in the shape both actions use.
 *
 * @param array $fetched
 * @param array $codes    reason => code
 * @return array
 */
function ftImportFetchFailure($fetched, $codes) {

    $strings = array(
        "refused"  => "This address cannot be fetched: only http(s) addresses on the public internet are.",
        "dns"      => "The host of this address was not found.",
        "tls"      => "The secure connection to this address could not be verified.",
        "timeout"  => "The address took too long to answer.",
        "tooLarge" => "What is at this address is too large.",
        "network"  => "The address could not be reached."
    );

    $reason = isset($strings[$fetched["error"]]) ? $fetched["error"] : "network";

    $return = array(
        "status" => "fail",
        "code"   => $codes[$reason],
        "string" => $strings[$reason],
        "reason" => $reason
    );
    if ($reason === "tls") {
        $return["caBundle"] = !empty($fetched["caBundle"]);
        if ($return["caBundle"]) {
            $return["string"] = "This server cannot verify secure connections: it has no CA certificates (php.ini: curl.cainfo).";
        }
    }

    return $return;

}

/**
 * I fetch the text at an address for the Import dialog of a signed-in user.
 *
 * @param string $url
 * @param string $accept  "data" | "page" | "vtt": what is asked for (the Accept header); anything else is "data"
 * @return array  see the codes at the top of this file
 */
function importFetch($url, $accept = "data") {

    global $conf;

    if ($err = requireLogin()) return $err;

    $userID = (string)$_SESSION["ohv"]["user"]["id"];

    // A fetch can take seconds, and a discovery makes several at once: PHP holds a session's file for as long as a request has it open, so the page's heartbeat and its saves would wait behind each of them. Nothing below writes the session.
    if (session_status() === PHP_SESSION_ACTIVE) {
        session_write_close();
    }

    $wait = ftRateLimit("importFetch", $userID, 600, 600);
    if ($wait > 0) {
        http_response_code(429);
        header("Retry-After: " . (int)$wait);
        return array(
            "status"     => "fail",
            "code"       => 9,
            "string"     => "Too many addresses were fetched. Try again in a few minutes.",
            "reason"     => "rateLimited",
            "retryAfter" => (int)$wait
        );
    }

    $codes = array("refused" => 2, "dns" => 3, "tls" => 4, "timeout" => 5, "tooLarge" => 7, "network" => 10);

    $url = is_string($url) ? trim($url) : "";
    if ($url === "" || !preg_match('#^https?://[^\s/]#i', $url)) {
        return ftImportFetchFailure(array("error" => "refused"), $codes);
    }

    $acceptHeaders = ftImportAcceptHeaders();
    $acceptHeader  = (is_string($accept) && isset($acceptHeaders[$accept])) ? $acceptHeaders[$accept] : $acceptHeaders["data"];

    $fetched = ftFetchPublic($url, array(
        "timeout"  => 15,
        "maxBytes" => 5 * 1024 * 1024,
        "accept"   => $acceptHeader
    ));

    if ($fetched["error"] !== null) {
        return ftImportFetchFailure($fetched, $codes);
    }

    if ($fetched["status"] < 200 || $fetched["status"] >= 300) {
        return array(
            "status"       => $fetched["status"],
            "remoteStatus" => $fetched["status"],
            "code"         => 6,
            "string"       => "The address answered with an error (HTTP " . $fetched["status"] . ").",
            "reason"       => "http",
            "url"          => $fetched["url"]
        );
    }

    $contentType = (string)$fetched["contentType"];
    $bareType    = strtolower(trim(explode(";", $contentType)[0]));
    $body        = (string)$fetched["body"];

    // A server that does not say what it sends, or says "some file" (static hosts do, for .vtt and .json files they have no type for): passed on when it is text by its content, with no NUL byte in it and UTF-8 throughout.
    $untyped = in_array($bareType, array("", "application/octet-stream", "binary/octet-stream"), true)
            && strpos($body, "\0") === false
            && mb_check_encoding($body, "UTF-8");

    if (!ftImportIsTextType($contentType) && !$untyped) {
        return array(
            "status"      => "fail",
            "code"        => 8,
            "string"      => "What is at this address is not text" . ($bareType !== "" ? " (" . $bareType . ")." : "."),
            "reason"      => "notText",
            "contentType" => $contentType,
            "url"         => $fetched["url"]
        );
    }

    return array(
        "status"      => $fetched["status"],
        "code"        => 0,
        "string"      => "Fetched.",
        "url"         => $fetched["url"],
        "contentType" => $contentType,
        "text"        => ftImportToUtf8($body, $contentType)
    );

}

/**
 * I copy a media file from an address into resources/ and add it to the resource library: for imports that take their media along instead of linking to them. The file is downloaded into a temporary file (never into memory), is what its content says it is (an image, a video, a sound or a PDF; ftSniffMedia()), and goes the way of an uploaded file from there (ftStoreMedia(): an SVG without script, other formats than MP4 and MP3 transcoded where FFmpeg is installed, thumbnails).
 *
 * As uploads, also with a personal API token.
 *
 * @param string $url
 * @param string $name                the resource's name
 * @param string $description
 * @param string $licenseType
 * @param string $licenseAttribution
 * @return array  see the codes at the top of this file
 */
function fileImportFromUrl($url, $name, $description = "", $licenseType = "", $licenseAttribution = "") {

    global $conf;

    if ($err = requireLogin()) return $err;

    $fail = function ($code, $reason, $string, $more = array()) {
        return array_merge(array("status" => "fail", "code" => $code, "string" => $string, "reason" => $reason), $more);
    };

    if (!is_dir($conf["dir"]["data"]."/resources")) {
        return $fail(3, "storage", "Could not find the resources folder");
    }

    $url  = is_string($url) ? trim($url) : "";
    $name = is_string($name) ? trim($name) : "";
    if ($url === "" || $name === "") {
        return $fail(8, "missing", "URL and name are required");
    }

    if (!preg_match('#^https?://[^\s/]#i', $url)) {
        return $fail(11, "refused", "Invalid URL: only http and https are supported");
    }

    // Check allowUploads config
    $configDB = json_decode(file_get_contents($conf["dir"]["data"]."/config.json"), true);
    if (isset($configDB["allowUploads"]) && $configDB["allowUploads"] === false) {
        return $fail(20, "uploadsOff", "User not allowed to upload files");
    }

    // A download can take minutes: this session's other requests go on meanwhile. $_SESSION stays readable.
    if (session_status() === PHP_SESSION_ACTIVE) {
        session_write_close();
    }

    $maxBytes = ftUploadLimitBytes();
    $tempPath = tempnam(sys_get_temp_dir(), "ft_import_");
    if ($tempPath === false) {
        return $fail(3, "storage", "Could not make a temporary file");
    }

    // Given up when it stalls for 60 seconds, not after a fixed time: a large video takes as long as it takes.
    $fetched = ftFetchPublic($url, array(
        "timeout"  => 60,
        "maxTime"  => 6 * 3600,
        "maxBytes" => ($maxBytes > 0) ? $maxBytes : PHP_INT_MAX,
        "sink"     => $tempPath
    ));

    if ($fetched["error"] !== null) {
        @unlink($tempPath);
        $failure = ftImportFetchFailure($fetched, array("refused" => 11, "dns" => 4, "tls" => 4, "timeout" => 4, "tooLarge" => 10, "network" => 4));
        if ($failure["reason"] === "tooLarge") {
            $failure["string"] = "The file exceeds the maximum upload size (" . formatBytes($maxBytes) . ")";
        }
        return $failure;
    }
    if ($fetched["status"] < 200 || $fetched["status"] >= 300) {
        @unlink($tempPath);
        return $fail(4, "http", "The address answered with an error (HTTP " . $fetched["status"] . ").", array("remoteStatus" => $fetched["status"]));
    }
    if ($fetched["bytes"] === 0) {
        @unlink($tempPath);
        return $fail(9, "notMedia", "There is no file at this address.");
    }

    // What it is, by its content. Where that can be sound as well as video (MP4, WebM, Ogg), the address's file name says which, else the server's content type.
    $fileName = basename((string)parse_url($fetched["url"], PHP_URL_PATH));
    $sniffed  = ftSniffMedia($tempPath);
    $type     = null;
    if ($sniffed !== null && count($sniffed["kinds"]) > 1
        && !preg_match('/\.(mp3|m4a|m4b|aac|wav|oga|ogg|opus|weba|flac|mp4|m4v|mov|webm|mkv|ogv)$/i', $fileName)) {
        $said = strtolower(substr((string)$fetched["contentType"], 0, 6));
        if ($said === "audio/" || $said === "video/") {
            $type = substr($said, 0, 5);
        }
    }

    $cTime  = time();
    $stored = ftStoreMedia($type, $tempPath, $fileName, array("name" => $name, "time" => $cTime));
    @unlink($tempPath);

    if (isset($stored["error"])) {
        $reasons = array(3 => "storage", 4 => "storage", 6 => "transcoding", 9 => "notMedia");
        $stored["error"]["reason"] = isset($reasons[$stored["error"]["code"]]) ? $reasons[$stored["error"]["code"]] : "notMedia";
        return $stored["error"];
    }

    $newResource = array(
        "name"        => $name,
        "creator"     => (string)$_SESSION["ohv"]["user"]["name"],
        "creatorId"   => (string)$_SESSION["ohv"]["user"]["id"],
        "created"     => (int)$cTime,
        "description" => is_string($description) ? $description : "",
        "src"         => $stored["src"],
        "type"        => $stored["type"],
        "attributes"  => new stdClass()
    );
    if ($stored["thumb"] !== null) {
        $newResource["thumb"] = $stored["thumb"];
    }
    if (is_string($licenseType) && $licenseType !== "") {
        $newResource["licenseType"] = $licenseType;
    }
    if (is_string($licenseAttribution) && $licenseAttribution !== "") {
        $newResource["licenseAttribution"] = $licenseAttribution;
    }

    $newResourceID = ftResourceIndexAdd($newResource);

    return array(
        "status"   => "success",
        "code"     => 0,
        "string"   => "File saved.",
        "response" => array("resource" => $newResource, "resId" => $newResourceID)
    );

}

?>
