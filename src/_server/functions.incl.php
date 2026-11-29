<?php
// HELPER FUNCTIONS


if ( !function_exists('mb_detect_encoding') ) {

// ----------------------------------------------------------------
    function mb_detect_encoding($string, $enc = null, $ret = null)
    {

        static $enclist = array(
            'UTF-8', 'ASCII',
            'ISO-8859-1', 'ISO-8859-2', 'ISO-8859-3', 'ISO-8859-4', 'ISO-8859-5',
            'ISO-8859-6', 'ISO-8859-7', 'ISO-8859-8', 'ISO-8859-9', 'ISO-8859-10',
            'ISO-8859-13', 'ISO-8859-14', 'ISO-8859-15', 'ISO-8859-16',
            'Windows-1251', 'Windows-1252', 'Windows-1254',
        );

        $result = false;

        foreach ($enclist as $item) {
            $sample = iconv($item, $item, $string);
            if (md5($sample) == md5($string)) {
                if ($ret === NULL) {
                    $result = $item;
                } else {
                    $result = true;
                }
                break;
            }
        }

        return $result;
    }
}


/**
 * Function: sanitize
 * Returns a sanitized string, typically for URLs.
 *
 * Parameters:
 *     $string - The string to sanitize.
 *     $force_lowercase - Force the string to lowercase?
 *     $anal - If set to *true*, will remove all non-alphanumeric characters.
 */
function sanitize($string, $force_lowercase = true, $anal = true)
{
    $strip = array("~", "`", "!", "@", "#", "$", "%", "^", "&", "*", "(", ")", "_", "=", "+", "[", "{", "]",
        "}", "\\", "|", ";", ":", "\"", "'", "&#8216;", "&#8217;", "&#8220;", "&#8221;", "&#8211;", "&#8212;",
        "â€”", "â€“", ",", "<", ".", ">", "/", "?");
    $clean = trim(str_replace($strip, "", strip_tags($string)));
    $clean = preg_replace('/[\s-]+/', "-", $clean);
    $clean = ($anal) ? preg_replace("/[^a-zA-Z0-9-]/", "", $clean) : $clean;
    return ($force_lowercase) ?
        (function_exists('mb_strtolower')) ?
            mb_strtolower($clean, 'UTF-8') :
            strtolower($clean) :
        $clean;
}

/**
 * Whether this instance is private (config.alwaysForceLogin), so that nothing in it may be read without a session. Strict, like every other reader of the key: only a real true counts.
 *
 * @return bool
 */
function ftInstanceIsPrivate() {
    global $conf;

    $configFile = $conf["dir"]["data"] . "/config.json";
    if (!file_exists($configFile)) {
        return false;
    }
    $cfg = json_decode(file_get_contents($configFile), true);

    return isset($cfg["alwaysForceLogin"]) && $cfg["alwaysForceLogin"] === true;
}

/**
 * Synchronise the "FrameTrail Private" access gate with config.alwaysForceLogin.
 *
 * The gate lives entirely inside the data directory as `_data/.htaccess`, an
 * Apache per-directory rewrite that routes every `_data/**` request through
 * `_server/serve.php` (which enforces a valid session). Keeping the gate inside
 * `_data/` means all instance-specific state stays in the (portable) data dir
 * and the shared app-root `.htaccess` is never touched.
 *
 * - Private (alwaysForceLogin === true): the file is written.
 * - Public: the file is deleted, so `_data/**` is served statically (no PHP
 *   overhead).
 *
 * The rewrite target is a root-relative URL derived from the current request,
 * so it works both at the document root and in a sub-directory install. Because
 * that URL encodes the app's base path, an external process that toggles privacy
 * without going through FrameTrail's PHP (e.g. linked.video's provisioning) must
 * write/delete this same `_data/.htaccess` with the correct base itself.
 *
 * Apache only (`.htaccess` is ignored by nginx). Requires `_data/` to be
 * writable — which it already is, since FrameTrail writes `config.json` there.
 *
 * @return bool True on success or when no change was needed; false on a
 *              write/delete failure.
 */
function ftSyncPrivacyRules() {
    global $conf;

    $configFile = $conf["dir"]["data"] . "/config.json";
    if (!file_exists($configFile)) {
        return false;
    }
    $cfg = json_decode(file_get_contents($configFile), true);
    $isPrivate = isset($cfg["alwaysForceLogin"]) && $cfg["alwaysForceLogin"] === true;

    // The gate file lives inside the data directory.
    $htaccessPath = $conf["dir"]["data"] . "/.htaccess";

    if (!$isPrivate) {
        // Public: remove the gate so _data/** is served statically.
        if (file_exists($htaccessPath)) {
            return @unlink($htaccessPath);
        }
        return true;
    }

    // Private: (re)write the gate. Derive the app's URL base from the current
    // request so the rewrite target is correct for sub-directory installs too.
    // ftSyncPrivacyRules() is always reached via _server/ajaxServer.php, so the
    // app base is two levels up from SCRIPT_NAME.
    $scriptName = isset($_SERVER["SCRIPT_NAME"]) ? $_SERVER["SCRIPT_NAME"] : "/_server/ajaxServer.php";
    $appBase    = str_replace("\\", "/", dirname(dirname($scriptName))); // "/" or "/subdir"
    $serveUrl   = rtrim($appBase, "/") . "/_server/serve.php";

    $content = "# This file is auto-generated by FrameTrail because this instance is\n"
             . "# private (config.alwaysForceLogin). It routes every _data request through\n"
             . "# a login gate. Delete this file (or set alwaysForceLogin=false) to make the\n"
             . "# instance public again — do not edit it by hand.\n"
             . "<IfModule mod_rewrite.c>\n"
             . "    RewriteEngine On\n"
             . "    RewriteRule ^(.*)$ " . $serveUrl . "?file=\$1 [L,QSA]\n"
             . "</IfModule>\n";

    // Idempotent: skip the write when the file is already identical.
    if (file_exists($htaccessPath) && file_get_contents($htaccessPath) === $content) {
        return true;
    }

    return file_put_contents($htaccessPath, $content) !== false;
}

function rrmdir($dir) {
    if (is_dir($dir)) {
        $objects = scandir($dir);
        foreach ($objects as $object) {
            if ($object != "." && $object != "..") {
                if (filetype($dir."/".$object) == "dir") rrmdir($dir."/".$object); else unlink($dir."/".$object);
            }
        }
        reset($objects);
        rmdir($dir);
    }
}

/**
 * @param $source
 * @param $dest
 * Recursive copy of a dir
 */
function copyr($source, $dest) {
    if (is_dir($source)) {
        $dir_handle = opendir($source);
        while ($file = readdir($dir_handle)) {
            if ($file != "." && $file != "..") {
                if (is_dir($source."/".$file)) {
                    if (!is_dir($dest."/".$file)) {
                        mkdir($dest."/".$file);
                    }
                    copyr($source."/".$file, $dest."/".$file);
                } else {
                    copy($source."/".$file, $dest."/".$file);
                }
            }
        }
        closedir($dir_handle);
    } else {
        copy($source, $dest);
    }
}

/**
 * I return the absolute path of a file in resources/, or null.
 *
 * Resource entries name their files (src, thumb), and those names end up in
 * unlink() when a resource is deleted. So a name is only trusted as a plain
 * file name that resolves to a file directly inside resources/ — never a path,
 * a dotfile or the resource index itself.
 *
 * @param $name
 * @return String|null
 */
function ftResourceFilePath($name) {

    global $conf;

    if (!is_string($name) || $name === "" || $name !== basename($name)
        || strpos($name, "\\") !== false || $name[0] === "." || $name === "_index.json") {
        return null;
    }

    $dir  = realpath($conf["dir"]["data"]."/resources");
    $path = ($dir === false) ? false : realpath($dir."/".$name);

    if ($path === false || dirname($path) !== $dir || !is_file($path)) {
        return null;
    }

    return $path;

}

/**
 * How FrameTrail names itself in requests to other sites: with a URL and a
 * contact, as Wikimedia's User-Agent policy asks (without them its APIs and
 * media servers may count a request as unidentified and throttle or block it).
 */
define("FT_USER_AGENT", "FrameTrail (https://frametrail.org; code@frametrail.org)");

/**
 * I resolve a host name to its addresses, IPv4 first: the A and AAAA records,
 * or the address itself when the host is one already ("[::1]" without its
 * brackets). Nothing is judged here; see ftAddressIsPublic().
 *
 * @param $host
 * @return Array  of address strings, empty when the name does not resolve
 */
function ftResolveHost($host) {

    $host = trim((string)$host);
    if (strlen($host) > 2 && $host[0] === "[" && substr($host, -1) === "]") {
        $host = substr($host, 1, -1);
    }
    if ($host === "") {
        return array();
    }
    if (filter_var($host, FILTER_VALIDATE_IP)) {
        return array($host);
    }

    $v4 = array();
    $v6 = array();
    foreach (array(DNS_A, DNS_AAAA) as $type) {
        foreach ((array)@dns_get_record($host, $type) as $record) {
            if (isset($record["ip"]))   $v4[] = $record["ip"];
            if (isset($record["ipv6"])) $v6[] = $record["ipv6"];
        }
    }

    // A resolver that answers no record queries (some containers): the system's own lookup. What it finds is judged like any other address, so a name from the hosts file that points at this machine is still refused.
    if (!$v4 && !$v6) {
        $v4 = (array)@gethostbynamel($host);
    }

    return array_values(array_unique(array_merge(array_filter($v4), array_filter($v6))));

}

/**
 * I say whether a packed address lies in a block ("10.0.0.0/8", "fc00::/7").
 *
 * @param $packed  inet_pton() of the address
 * @param $block
 * @return Boolean
 */
function ftAddressInBlock($packed, $block) {

    list($net, $bits) = explode("/", $block);
    $net  = inet_pton($net);
    $bits = (int)$bits;

    if ($net === false || strlen($net) !== strlen($packed)) {
        return false;
    }

    $bytes = intdiv($bits, 8);
    if ($bytes && strncmp($packed, $net, $bytes) !== 0) {
        return false;
    }

    $rest = $bits % 8;
    if ($rest === 0) {
        return true;
    }
    $mask = (0xff << (8 - $rest)) & 0xff;

    return (ord($packed[$bytes]) & $mask) === (ord($net[$bytes]) & $mask);

}

/**
 * I say whether an address is one of the public internet: not this machine, not a private or shared network (10/8, 172.16/12, 192.168/16, the carrier's 100.64/10), not link-local (169.254/16, where cloud metadata lives), not a block reserved for protocols, documentation, benchmarking (198.18/15) or multicast. An IPv6 address must be a global unicast one (2000::/3) outside the blocks that wrap something else (6to4, Teredo, documentation); NAT64 (64:ff9b::/96), unique local and link-local addresses lie outside 2000::/3 anyway. An IPv4 address written as IPv6 (::ffff:10.0.0.1) is judged as the IPv4 address it is.
 *
 * PHP's own FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE is asked as well, but it does not know several of these blocks (100.64/10, 64:ff9b::/96, IPv4-mapped addresses), and which it knows differs between PHP versions.
 *
 * @param $address
 * @return Boolean
 */
function ftAddressIsPublic($address) {

    $packed = @inet_pton((string)$address);
    if ($packed === false) {
        return false;
    }

    if (strlen($packed) === 16 && substr($packed, 0, 12) === str_repeat("\0", 10) . "\xff\xff") {
        $packed  = substr($packed, 12);
        $address = inet_ntop($packed);
    }

    if (!filter_var($address, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE)) {
        return false;
    }

    if (strlen($packed) === 4) {
        $blocks = array(
            "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12",
            "192.0.0.0/24", "192.0.2.0/24", "192.88.99.0/24", "192.168.0.0/16", "198.18.0.0/15",
            "198.51.100.0/24", "203.0.113.0/24", "224.0.0.0/3"
        );
    } else {
        if (!ftAddressInBlock($packed, "2000::/3")) {
            return false;
        }
        $blocks = array("2001::/23", "2001:db8::/32", "2002::/16", "3fff::/20");
    }

    foreach ($blocks as $block) {
        if (ftAddressInBlock($packed, $block)) {
            return false;
        }
    }

    return true;

}

/**
 * I return the addresses of a host when every one of them is on the public
 * internet, or null: for a name that does not resolve, and for one with any
 * address that is not public.
 *
 * Resolved rather than pattern-matched: "localhost" and "127.0.0.1" are the
 * obvious spellings, but a hostname an attacker controls can simply have an A
 * record pointing at a private address, so the name tells us nothing and the
 * answer does. Whoever connects afterwards must connect to one of the addresses
 * returned here (ftFetchPublic() pins them): asking the resolver a second time
 * can give another answer.
 *
 * @param $host
 * @return Array|null  address strings, IPv4 first (IPv4-mapped ones as IPv4)
 */
function ftPublicAddresses($host) {

    $addresses = ftResolveHost($host);
    if (!$addresses) {
        return null;
    }

    $public = array();
    foreach ($addresses as $address) {
        if (!ftAddressIsPublic($address)) {
            return null;
        }
        $packed = inet_pton($address);
        if (strlen($packed) === 16 && substr($packed, 0, 12) === str_repeat("\0", 10) . "\xff\xff") {
            $address = inet_ntop(substr($packed, 12));
        }
        $public[] = $address;
    }

    return $public;

}

/**
 * For the tests only: "host:port" pairs that ftFetchPublic() may fetch from although they are not public, from the environment variable FT_TEST_FETCH_ALLOW ("127.0.0.1:8123,127.0.0.1:8124"). The test runner (tests/run-php.mjs) cannot reach the public network, and a listener on its own machine is not public by design. Read only under PHP's built-in web server (php -S, which no deployment runs on), so the variable does nothing on Apache, FPM or the command line.
 *
 * @param $host  without brackets
 * @param $port
 * @return Boolean
 */
function ftFetchAllowedForTests($host, $port) {

    if (PHP_SAPI !== "cli-server") {
        return false;
    }

    $allowed = getenv("FT_TEST_FETCH_ALLOW");
    if (!is_string($allowed) || $allowed === "") {
        return false;
    }

    return in_array(strtolower($host) . ":" . $port, array_map("trim", explode(",", strtolower($allowed))), true);

}

/**
 * I fetch a URL on behalf of a request, and only from the public internet.
 *
 * Redirects are followed here rather than by curl (at most five), so every hop
 * is checked the same way:
 *
 * - its scheme is one of the allowed ones (http and https unless told
 *   otherwise), and it carries no user name or password;
 * - its host is resolved once, every address must be public
 *   (ftPublicAddresses()), and curl is told to connect to exactly those
 *   addresses (CURLOPT_RESOLVE). Checking the name and then letting curl resolve
 *   it again would leave a gap in which the name can change its answer to a
 *   private address (DNS rebinding);
 * - certificates are verified. A server without CA certificates for curl
 *   (curl.cainfo) cannot fetch https at all and reports "tls".
 *
 * Otherwise any URL a visitor can type would reach whatever this server can —
 * localhost, the private network, a cloud metadata endpoint — or, through
 * curl's other protocols, the file system.
 *
 * The body is counted while it arrives and abandoned beyond maxBytes, whatever
 * Content-Length says; only the last response's body is kept (a redirect's own
 * body is dropped). With a sink it is written to that file instead of being held
 * in memory, and the transfer has no short total timeout: it is given up when
 * it stays below 1 KB/s for the timeout's seconds.
 *
 * Options:
 *   timeout    seconds per hop (15). With a sink: seconds of a stalled transfer.
 *   maxTime    with a sink: seconds per hop at most (3600)
 *   maxBytes   the body is abandoned beyond this (10 MB)
 *   userAgent  (FT_USER_AGENT)
 *   accept     value of the Accept header, or null
 *   sink       null: the body is returned; a file path: it is written there
 *   schemes    allowed URL schemes (array("http", "https"))
 *
 * @param $url
 * @param $options
 * @return Array  {
 *     error        null when a response arrived (whatever its status), else
 *                  "refused" (a URL that is not allowed: scheme, credentials,
 *                  an address that is not public, also after a redirect),
 *                  "dns" (the host does not resolve), "tls" (certificate or
 *                  handshake; caBundle says whether curl lacks CA certificates),
 *                  "timeout", "tooLarge" or "network" (no connection, a broken
 *                  transfer, too many redirects)
 *     detail       what went wrong, for logs
 *     caBundle     true when error is "tls" because curl has no CA certificates
 *     status       HTTP status of the last response (0 without one)
 *     url          the URL of the last hop
 *     headers      of the last response, names lowercased (a header sent more
 *                  than once is an array)
 *     contentType
 *     body         the last response's body (null with a sink, or on an error)
 *     bytes        its length
 * }
 */
function ftFetchPublic($url, $options = array()) {

    $options = array_merge(array(
        "timeout"   => 15,
        "maxTime"   => 3600,
        "maxBytes"  => 10485760,
        "userAgent" => FT_USER_AGENT,
        "accept"    => null,
        "sink"      => null,
        "schemes"   => array("http", "https")
    ), is_array($options) ? $options : array());

    $result = array(
        "error" => null, "detail" => "", "caBundle" => false, "status" => 0, "url" => (string)$url,
        "headers" => array(), "contentType" => "", "body" => null, "bytes" => 0
    );
    $fail = function ($error, $detail) use (&$result) {
        $result["error"]  = $error;
        $result["detail"] = $detail;
        $result["body"]   = null;
        return $result;
    };

    if (!function_exists("curl_init")) {
        return $fail("network", "PHP's curl extension is not available.");
    }

    $maxBytes  = ($options["maxBytes"] > 0) ? $options["maxBytes"] : PHP_INT_MAX;
    $timeout   = max(1, (int)$options["timeout"]);
    $protocols = 0;
    foreach ((array)$options["schemes"] as $allowedScheme) {
        if ($allowedScheme === "http")  $protocols |= CURLPROTO_HTTP;
        if ($allowedScheme === "https") $protocols |= CURLPROTO_HTTPS;
    }

    $sink = null;
    if ($options["sink"] !== null) {
        $sink = @fopen($options["sink"], "wb");
        if ($sink === false) {
            return $fail("network", "The file to download into could not be opened.");
        }
    }

    $url = (string)$url;

    for ($hop = 0; $hop <= 5; $hop++) {

        $result["url"] = $url;

        $parts  = parse_url($url);
        $scheme = (is_array($parts) && isset($parts["scheme"])) ? strtolower($parts["scheme"]) : "";
        $host   = (is_array($parts) && isset($parts["host"])) ? strtolower($parts["host"]) : "";

        if (!$protocols || !in_array($scheme, array("http", "https"), true) || !in_array($scheme, (array)$options["schemes"], true)) {
            if ($sink) fclose($sink);
            return $fail("refused", "Not an allowed kind of URL: " . ($scheme === "" ? "no scheme" : $scheme));
        }
        if ($host === "" || isset($parts["user"]) || isset($parts["pass"])) {
            if ($sink) fclose($sink);
            return $fail("refused", "A URL needs a host, and may not carry a user name or password.");
        }

        $bareHost = (strlen($host) > 2 && $host[0] === "[") ? substr($host, 1, -1) : $host;
        $port     = isset($parts["port"]) ? (int)$parts["port"] : ($scheme === "https" ? 443 : 80);

        if (ftFetchAllowedForTests($bareHost, $port)) {
            $addresses = array($bareHost);
        } else {
            $addresses = ftResolveHost($bareHost);
            if (!$addresses) {
                if ($sink) fclose($sink);
                return $fail("dns", "The host " . $host . " does not resolve.");
            }
            $addresses = ftPublicAddresses($bareHost);
            if ($addresses === null) {
                if ($sink) fclose($sink);
                return $fail("refused", "The host " . $host . " is not on the public internet.");
            }
        }

        // The addresses curl connects to: the ones just checked, never a second lookup.
        $pinned = array();
        foreach ($addresses as $address) {
            $pinned[] = (strpos($address, ":") !== false) ? "[" . $address . "]" : $address;
        }

        $headers  = array();
        $body     = "";
        $bytes    = 0;
        $tooLarge = false;
        $redirect = null;   // decided when the first byte of the body arrives

        if ($sink) {
            ftruncate($sink, 0);
            rewind($sink);
        }

        $ch = curl_init($url);

        $curlOptions = array(
            CURLOPT_FOLLOWLOCATION  => false,
            CURLOPT_PROTOCOLS       => $protocols,
            CURLOPT_REDIR_PROTOCOLS => $protocols,
            CURLOPT_CONNECTTIMEOUT  => min(10, $timeout),
            CURLOPT_SSL_VERIFYPEER  => true,
            CURLOPT_SSL_VERIFYHOST  => 2,
            CURLOPT_USERAGENT       => (string)$options["userAgent"],
            CURLOPT_HEADERFUNCTION  => function ($ch, $line) use (&$headers) {
                // A new status line starts a new response (after "100 Continue").
                if (strncasecmp($line, "HTTP/", 5) === 0) {
                    $headers = array();
                    return strlen($line);
                }
                $parts = explode(":", $line, 2);
                if (count($parts) === 2) {
                    $name  = strtolower(trim($parts[0]));
                    $value = trim($parts[1]);
                    if (isset($headers[$name])) {
                        $headers[$name] = array_merge((array)$headers[$name], array($value));
                    } else {
                        $headers[$name] = $value;
                    }
                }
                return strlen($line);
            },
            CURLOPT_WRITEFUNCTION   => function ($ch, $data) use (&$headers, &$body, &$bytes, &$tooLarge, &$redirect, $maxBytes, $sink) {
                if ($redirect === null) {
                    $status   = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
                    $redirect = ($status >= 300 && $status < 400 && isset($headers["location"]));
                    // What the server announces is believed only when it is too much.
                    $announced = isset($headers["content-length"]) ? $headers["content-length"] : null;
                    if (!$redirect && is_string($announced) && ctype_digit($announced) && (float)$announced > $maxBytes) {
                        $tooLarge = true;
                        return 0;
                    }
                }
                $length = strlen($data);
                $bytes += $length;
                if ($bytes > $maxBytes) {
                    $tooLarge = true;
                    return 0;
                }
                if ($redirect) {
                    return $length;
                }
                if ($sink) {
                    return (fwrite($sink, $data) === $length) ? $length : 0;
                }
                $body .= $data;
                return $length;
            }
        );

        if ($sink) {
            $curlOptions[CURLOPT_TIMEOUT]         = max($timeout, (int)$options["maxTime"]);
            $curlOptions[CURLOPT_LOW_SPEED_LIMIT] = 1024;
            $curlOptions[CURLOPT_LOW_SPEED_TIME]  = $timeout;
        } else {
            $curlOptions[CURLOPT_TIMEOUT]  = $timeout;
            // Compressed transfers; the bytes counted are the ones after decompression.
            $curlOptions[CURLOPT_ENCODING] = "";
        }
        // An address is connected to as it is; a name only to the addresses just checked. "example.org." under both spellings: older curls look the name up without its trailing dot, and would resolve it themselves when only the other spelling is pinned.
        if (!filter_var($bareHost, FILTER_VALIDATE_IP)) {
            $curlOptions[CURLOPT_RESOLVE] = array_values(array_unique(array(
                $bareHost . ":" . $port . ":" . implode(",", $pinned),
                rtrim($bareHost, ".") . ":" . $port . ":" . implode(",", $pinned)
            )));
        }
        if ($options["accept"] !== null && $options["accept"] !== "") {
            $curlOptions[CURLOPT_HTTPHEADER] = array("Accept: " . preg_replace('/[\r\n]+/', " ", (string)$options["accept"]));
        }

        curl_setopt_array($ch, $curlOptions);

        curl_exec($ch);
        $errno  = curl_errno($ch);
        $error  = curl_error($ch);
        $status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $type   = (string)curl_getinfo($ch, CURLINFO_CONTENT_TYPE);
        $next   = (string)curl_getinfo($ch, CURLINFO_REDIRECT_URL);
        curl_close($ch);

        $result["status"]      = $status;
        $result["headers"]     = $headers;
        $result["contentType"] = $type;

        if ($tooLarge) {
            if ($sink) fclose($sink);
            return $fail("tooLarge", "More than " . $maxBytes . " bytes.");
        }

        if ($errno !== 0) {
            if ($sink) fclose($sink);
            // 35 handshake, 51 and 60 certificate not verified, 53/54/58/59/66/82/83/90/91/98 certificates, engines and ciphers, 77 the CA certificates could not be read
            if (in_array($errno, array(35, 51, 53, 54, 58, 59, 60, 64, 66, 77, 80, 82, 83, 90, 91, 98), true)) {
                // No CA certificates to check with: curl says so itself (77), or it finds no issuer for any certificate (60) on a server where neither php.ini nor OpenSSL names a file of them.
                $noIssuer = ($errno === 60 && stripos($error, "local issuer") !== false
                             && !ini_get("curl.cainfo") && !ini_get("openssl.cafile") && function_exists("openssl_get_cert_locations"));
                if ($noIssuer) {
                    $locations = openssl_get_cert_locations();
                    $noIssuer  = !(isset($locations["default_cert_file"]) && @is_file($locations["default_cert_file"]))
                              && !(isset($locations["default_cert_dir"]) && @is_dir($locations["default_cert_dir"]) && count((array)@scandir($locations["default_cert_dir"])) > 2);
                }
                $result["caBundle"] = ($errno === 77 || $noIssuer);
                if ($result["caBundle"]) {
                    error_log("FrameTrail: curl has no CA certificates to verify with (php.ini: curl.cainfo), so nothing can be fetched over https: " . $error);
                }
                return $fail("tls", $error);
            }
            if ($errno === 28) {
                return $fail("timeout", $error);
            }
            if ($errno === 6) {
                return $fail("dns", $error);
            }
            if ($errno === 1 || $errno === 3) {
                return $fail("refused", $error);
            }
            return $fail("network", $error);
        }

        if ($status >= 300 && $status < 400 && isset($headers["location"])) {
            $location = is_array($headers["location"]) ? end($headers["location"]) : $headers["location"];
            if ($next === "") {
                $next = (string)ftResolveUrl($url, $location);
            }
            if ($next === "") {
                if ($sink) fclose($sink);
                return $fail("refused", "A redirect to something that is no http(s) URL.");
            }
            $url = $next;
            continue;
        }

        if ($sink) {
            fclose($sink);
        } else {
            $result["body"] = $body;
        }
        $result["bytes"] = $bytes;

        return $result;

    }

    if ($sink) fclose($sink);

    return $fail("network", "Too many redirects.");

}

/**
 * I fetch an http(s) URL from the public internet and return its body:
 * ftFetchPublic() for the callers that need no more than "it worked or not".
 *
 * @param $url
 * @param $timeout      seconds per hop
 * @param $maxBytes     the body is abandoned beyond this
 * @param $userAgent
 * @return Array|null   { status, body, contentType, headers, url } for the
 *                      final hop (header names lowercased), or null
 */
function ftFetchPublicUrl($url, $timeout = 15, $maxBytes = 10485760, $userAgent = FT_USER_AGENT) {

    $fetched = ftFetchPublic($url, array("timeout" => $timeout, "maxBytes" => $maxBytes, "userAgent" => $userAgent));

    if ($fetched["error"] !== null) {
        return null;
    }

    return array(
        "status"      => $fetched["status"],
        "body"        => $fetched["body"],
        "contentType" => $fetched["contentType"],
        "headers"     => $fetched["headers"],
        "url"         => $fetched["url"]
    );

}

/**
 * I say whether a request that would act with this instance's session comes from another site: a form or script on a page somewhere else that the browser sends along with the visitor's session cookie (cross-site request forgery).
 *
 * Browsers say where a request comes from: Sec-Fetch-Site ("cross-site" is refused; "same-origin" and "none", a request the visitor made themselves, pass), and Origin, whose host must be this request's host (Host, or behind a proxy X-Forwarded-Host or the host of Forwarded). Origin decides for "same-site" (another subdomain or another port of this site: the session cookie goes there too, but FrameTrail's own requests are always same-origin) and where Sec-Fetch-Site is missing (older browsers).
 *
 * Never cross-site in this sense: a request without the session cookie (it acts as nobody, there is nothing to forge) and one made with a personal API token (a script, which sends no cookie and whose token no other site knows).
 *
 * @return Boolean
 */
function ftRequestIsCrossSite() {

    if (isset($GLOBALS["ftBearer"]) || !isset($_COOKIE[session_name()])) {
        return false;
    }

    $fetchSite = isset($_SERVER["HTTP_SEC_FETCH_SITE"]) ? strtolower(trim($_SERVER["HTTP_SEC_FETCH_SITE"])) : "";
    if ($fetchSite === "cross-site") {
        return true;
    }
    if ($fetchSite === "same-origin" || $fetchSite === "none") {
        return false;
    }

    if (!isset($_SERVER["HTTP_ORIGIN"]) || trim($_SERVER["HTTP_ORIGIN"]) === "") {
        return false;
    }

    // host[:port], without a default port: "example.org:443" and "example.org" are the same place.
    $normalize = function ($host) {
        return preg_replace('/:(80|443)$/', "", strtolower(trim((string)$host)));
    };

    $origin = parse_url(trim($_SERVER["HTTP_ORIGIN"]));
    if (!is_array($origin) || empty($origin["host"])) {
        // "null" (a sandboxed frame, a file) or something unreadable
        return true;
    }
    $originHost = $normalize($origin["host"] . (isset($origin["port"]) ? ":" . $origin["port"] : ""));

    $own = array();
    if (!empty($_SERVER["HTTP_HOST"])) {
        $own[] = $normalize($_SERVER["HTTP_HOST"]);
    }
    if (!empty($_SERVER["HTTP_X_FORWARDED_HOST"])) {
        // A chain of proxies lists several, the first is the one the browser asked.
        foreach (explode(",", $_SERVER["HTTP_X_FORWARDED_HOST"]) as $forwarded) {
            $own[] = $normalize($forwarded);
        }
    }
    // The same, as the standard header writes it: Forwarded: for=…;host=example.org;proto=https
    if (!empty($_SERVER["HTTP_FORWARDED"]) && preg_match_all('/(?:^|[;,])\s*host\s*=\s*"?([^";,\s]+)/i', $_SERVER["HTTP_FORWARDED"], $forwardedHosts)) {
        foreach ($forwardedHosts[1] as $forwarded) {
            $own[] = $normalize($forwarded);
        }
    }

    return !in_array($originHost, $own, true);

}

/**
 * I count a use of something that is limited per key (a user, an address) and say how long the caller has to wait: 0 when this use is within the limit, otherwise the seconds until the window ends (and the use is not counted).
 *
 * Fixed windows, like the failed token attempts in tokens.php: the first use opens a window of $window seconds, in which $limit uses are let through. The counts live with the other auth state in _data/.auth/ratelimit/, which is never served or exported. When the count cannot be kept (the folder cannot be written), the use is let through.
 *
 * @param $bucket  what is limited ("importFetch"): letters, digits, "-", "_"
 * @param $key     who (a user id, an address)
 * @param $limit   uses per window
 * @param $window  seconds
 * @return Number  seconds to wait, 0 when the use may go ahead
 */
function ftRateLimit($bucket, $key, $limit, $window) {

    $dir  = ftAuthStateDir() . "/ratelimit/" . preg_replace('/[^A-Za-z0-9_-]/', "", (string)$bucket);
    $file = $dir . "/" . substr(hash("sha256", (string)$key), 0, 32);

    if (!is_dir($dir) && !@mkdir($dir, 0700, true) && !is_dir($dir)) {
        return 0;
    }

    $handle = @fopen($file, "c+");
    if ($handle === false) {
        return 0;
    }

    flock($handle, LOCK_EX);

    $now   = time();
    $state = json_decode((string)stream_get_contents($handle), true);
    if (!is_array($state) || !isset($state["since"], $state["count"]) || (int)$state["since"] + $window <= $now) {
        $state = array("since" => $now, "count" => 0);
    }

    $wait = 0;
    if ((int)$state["count"] >= $limit) {
        $wait = max(1, (int)$state["since"] + $window - $now);
    } else {
        $state["count"] = (int)$state["count"] + 1;
        ftruncate($handle, 0);
        rewind($handle);
        fwrite($handle, json_encode($state));
        fflush($handle);
    }

    flock($handle, LOCK_UN);
    fclose($handle);

    // Swept rarely and opportunistically, like the failed token attempts.
    if (mt_rand(1, 50) === 1) {
        foreach ((array)glob($dir . "/*") as $old) {
            if (@filemtime($old) < $now - $window) {
                @unlink($old);
            }
        }
    }

    return $wait;

}

/**
 * I reserve a file name in resources/ that nothing has yet, and return it (the name, not the path).
 *
 * Uploaded files are named after their user, the second they arrived and their sanitised name. Two uploads of one user in one second with the same name had the same file name, and the second overwrote the first; so had every upload whose name sanitize() empties (a name in another script than Latin). The name is reserved by creating the file (fopen "x": exactly one caller can create it), so two requests at the same moment cannot both get it; the caller writes over the empty file, or deletes it when it has nothing to write.
 *
 * @param $base  the name without extension; "file" when empty
 * @param $ext   the extension, without the dot
 * @return String|null  null when resources/ cannot be written
 */
function ftFreeResourceName($base, $ext) {

    global $conf;

    $dir  = $conf["dir"]["data"] . "/resources";
    $base = preg_replace('/[^A-Za-z0-9_-]/', "", (string)$base);
    $ext  = preg_replace('/[^A-Za-z0-9]/', "", (string)$ext);
    if ($base === "") {
        $base = "file";
    }

    for ($try = 1; $try <= 60; $try++) {
        if ($try === 1) {
            $name = $base;
        } elseif ($try <= 50) {
            $name = $base . "-" . $try;
        } else {
            $name = $base . "-" . bin2hex(random_bytes(4));
        }
        $name  .= "." . $ext;
        $handle = @fopen($dir . "/" . $name, "x");
        if ($handle !== false) {
            fclose($handle);
            return $name;
        }
        if (!is_dir($dir) || !is_writable($dir)) {
            return null;
        }
    }

    return null;

}

/**
 * I name the kind of media a file holds by its first bytes, or null when it is none FrameTrail stores.
 *
 * What a client says a file is (its MIME type, its name) is a claim; the bytes are the file. An upload is stored, and transcoded or not, by what this says.
 *
 * Containers that hold sound alone as well as pictures (MP4, WebM / Matroska, Ogg) are named by what they usually hold, and "kinds" lists both.
 *
 * @param $path
 * @return Array|null  {
 *     type    "image" | "video" | "audio" | "pdf"
 *     kinds   the types the container can be (array("video", "audio") for an MP4)
 *     format  "jpeg" "png" "gif" "webp" "avif" "svg" | "pdf" | "mp4" "mov" "3gp" "webm" "mkv" "avi" "flv" "asf" "mpeg" | "mp3" "wav" "ogg" "m4a" "aac" "flac"
 *     ext     the extension such a file is stored under
 *     mime
 * }
 */
function ftSniffMedia($path) {

    $handle = @fopen($path, "rb");
    if ($handle === false) {
        return null;
    }
    $head = (string)fread($handle, 8192);
    fclose($handle);

    $make = function ($type, $format, $ext, $mime, $kinds = null) {
        return array("type" => $type, "kinds" => $kinds ? $kinds : array($type), "format" => $format, "ext" => $ext, "mime" => $mime);
    };
    $both = array("video", "audio");

    if (strlen($head) < 4) {
        return null;
    }

    if (strncmp($head, "\xFF\xD8\xFF", 3) === 0) {
        return $make("image", "jpeg", "jpg", "image/jpeg");
    }
    if (strncmp($head, "\x89PNG\r\n\x1A\n", 8) === 0) {
        return $make("image", "png", "png", "image/png");
    }
    if (strncmp($head, "GIF87a", 6) === 0 || strncmp($head, "GIF89a", 6) === 0) {
        return $make("image", "gif", "gif", "image/gif");
    }
    if (strncmp($head, "RIFF", 4) === 0 && strlen($head) >= 12) {
        $riff = substr($head, 8, 4);
        if ($riff === "WEBP") return $make("image", "webp", "webp", "image/webp");
        if ($riff === "WAVE") return $make("audio", "wav", "wav", "audio/wav");
        if ($riff === "AVI ") return $make("video", "avi", "avi", "video/x-msvideo");
        return null;
    }

    // PDF: the marker may come after a few bytes of something else.
    if (strpos(substr($head, 0, 1024), "%PDF-") !== false && strncmp(ltrim($head), "<", 1) !== 0) {
        return $make("pdf", "pdf", "pdf", "application/pdf");
    }

    // ISO base media (MP4, MOV, M4A, AVIF): a box "ftyp" with the brands the file follows.
    if (strlen($head) >= 12 && substr($head, 4, 4) === "ftyp") {
        $size   = unpack("N", substr($head, 0, 4));
        $size   = max(16, min((int)$size[1], strlen($head)));
        $major  = substr($head, 8, 4);
        $brands = array($major);
        for ($at = 16; $at + 4 <= $size; $at += 4) {
            $brands[] = substr($head, $at, 4);
        }
        if (array_intersect($brands, array("avif", "avis"))) {
            return $make("image", "avif", "avif", "image/avif");
        }
        if (array_intersect($brands, array("heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"))) {
            // HEIF pictures: nothing a browser shows
            return null;
        }
        if ($major === "qt  ") {
            return $make("video", "mov", "mov", "video/quicktime", $both);
        }
        if ($major === "M4A " || $major === "M4B ") {
            return $make("audio", "m4a", "m4a", "audio/mp4", array("audio", "video"));
        }
        if (strncmp($major, "3g", 2) === 0) {
            // Phones' 3GPP: the container of an MP4, with codecs browsers do not play
            return $make("video", "3gp", "3gp", "video/3gpp", $both);
        }
        return $make("video", "mp4", "mp4", "video/mp4", $both);
    }
    // QuickTime from before the "ftyp" box: the file starts with one of its other atoms.
    if (strlen($head) >= 12 && in_array(substr($head, 4, 4), array("moov", "mdat", "wide", "free", "skip", "pnot"), true)) {
        return $make("video", "mov", "mov", "video/quicktime", $both);
    }

    // EBML: WebM and Matroska, told apart by the document type in the header.
    if (strncmp($head, "\x1A\x45\xDF\xA3", 4) === 0) {
        if (strpos(substr($head, 0, 128), "webm") !== false) {
            return $make("video", "webm", "webm", "video/webm", $both);
        }
        return $make("video", "mkv", "mkv", "video/x-matroska", $both);
    }

    if (strncmp($head, "OggS", 4) === 0) {
        if (strpos($head, "theora") !== false) {
            return $make("video", "ogg", "ogv", "video/ogg", $both);
        }
        return $make("audio", "ogg", "ogg", "audio/ogg", array("audio", "video"));
    }
    if (strncmp($head, "fLaC", 4) === 0) {
        return $make("audio", "flac", "flac", "audio/flac");
    }
    if (strncmp($head, "FLV\x01", 4) === 0) {
        return $make("video", "flv", "flv", "video/x-flv");
    }
    if (strncmp($head, "\x30\x26\xB2\x75\x8E\x66\xCF\x11", 8) === 0) {
        return $make("video", "asf", "wmv", "video/x-ms-asf", $both);
    }
    if (strncmp($head, "\x00\x00\x01\xBA", 4) === 0) {
        return $make("video", "mpeg", "mpg", "video/mpeg");
    }
    if (strncmp($head, "ID3", 3) === 0) {
        return $make("audio", "mp3", "mp3", "audio/mpeg");
    }

    // MPEG audio frames start with eleven set bits. AAC (ADTS) has the layer bits 00, MP3 has not.
    $b0 = ord($head[0]);
    $b1 = ord($head[1]);
    if ($b0 === 0xFF && ($b1 & 0xF6) === 0xF0) {
        return $make("audio", "aac", "aac", "audio/aac");
    }
    if ($b0 === 0xFF && ($b1 & 0xE0) === 0xE0 && ($b1 & 0x06) !== 0 && ($b1 & 0x18) !== 0x08
        && (ord($head[2]) & 0xF0) !== 0xF0 && (ord($head[2]) & 0x0C) !== 0x0C) {
        return $make("audio", "mp3", "mp3", "audio/mpeg");
    }

    // SVG: XML whose first element is <svg>, after an XML declaration and other processing instructions, comments and a doctype. A page of HTML with a drawing in it is not one.
    $text = $head;
    if (strncmp($text, "\xEF\xBB\xBF", 3) === 0) {
        $text = substr($text, 3);
    }
    $text = preg_replace('/^(\s*(<\?.*?\?>|<!--.*?-->|<!DOCTYPE\s+svg\b[^>\[]*(\[.*?\])?\s*>))*\s*/is', "", $text, 1);
    if (is_string($text) && preg_match('/^<([A-Za-z_][\w.-]*:)?svg[\s>\/]/', $text)) {
        return $make("image", "svg", "svg", "image/svg+xml");
    }

    return null;

}

/**
 * I resolve a URL found in a page (its og:image, say) against the page's own
 * URL, as a browser would: an absolute http(s) URL as it is, "//host/…" with
 * the page's scheme, "/path" on the page's host, anything else beside the
 * page, with "." and ".." segments collapsed.
 *
 * @param $base     the page's URL, after redirects
 * @param $ref
 * @return String|null  null for an empty reference, or one that is not http(s)
 */
function ftResolveUrl($base, $ref) {

    $ref = trim((string)$ref);
    if ($ref === "") {
        return null;
    }
    if (preg_match('#^[a-z][a-z0-9+.-]*:#i', $ref)) {
        return preg_match('#^https?://#i', $ref) ? $ref : null;
    }

    $parts = parse_url($base);
    if (empty($parts["scheme"]) || empty($parts["host"])) {
        return null;
    }
    $scheme = strtolower($parts["scheme"]);
    if (substr($ref, 0, 2) === "//") {
        return $scheme . ":" . $ref;
    }

    $basePath = isset($parts["path"]) ? $parts["path"] : "/";
    $path = ($ref[0] === "/") ? $ref : substr($basePath, 0, strrpos($basePath, "/") + 1) . $ref;

    $rest = "";
    $end = strcspn($path, "?#");
    if ($end < strlen($path)) {
        $rest = substr($path, $end);
        $path = substr($path, 0, $end);
    }

    $segments = explode("/", $path);
    $resolved = array();
    foreach ($segments as $segment) {
        if ($segment === ".") {
            continue;
        }
        if ($segment === "..") {
            if (count($resolved) > 1) {
                array_pop($resolved);
            }
            continue;
        }
        $resolved[] = $segment;
    }
    if (in_array(end($segments), array(".", ".."), true)) {
        $resolved[] = "";
    }

    return $scheme . "://" . $parts["host"] . (isset($parts["port"]) ? ":" . $parts["port"] : "")
         . implode("/", $resolved) . $rest;

}

/**
 * A file held under an exclusive lock for a read-modify-write cycle.
 *
 * Opening takes the lock — creating the file first if it does not exist — and
 * keeps it until close(), writeClose() or the end of the object, so whatever is
 * read can be written back without losing a change made in between. The lock is
 * advisory (flock): it only excludes other writers that use this class, which is
 * why every shared data file is written through it.
 *
 * Writes replace the content in place (truncate, then write) instead of writing
 * a temporary file and renaming it over the old one: a rename would swap the
 * file out from under a process that is still waiting for the old file's lock.
 */
class sharedFile {

    /** @var resource|null */
    private $handle = null;

    /** @var string */
    private $path;

    /** @var bool Whether the file was there before it was opened here. */
    private $existed;

    /** @var bool */
    private $locked = false;

    /**
     * Open the file, creating it if needed, and wait for its exclusive lock.
     *
     * @param string $path
     */
    public function __construct($path) {

        $this->path    = $path;
        $this->existed = file_exists($path);

        if (!$this->existed) {
            @touch($path);
        }

        $handle = @fopen($path, "rb+");
        if ($handle !== false) {
            $this->handle = $handle;
            $this->locked = flock($handle, LOCK_EX);
        }

    }

    public function __destruct() {
        $this->close();
    }

    /**
     * @return bool Whether the file existed before this object opened it
     */
    public function exists() {
        return $this->existed;
    }

    /**
     * @return string
     */
    public function getFilename() {
        return $this->path;
    }

    /**
     * @return bool Whether the exclusive lock is held
     */
    public function isLocked() {
        return $this->locked;
    }

    /**
     * The whole content of the file.
     *
     * @return string|false false when the file could not be opened
     */
    public function read() {

        if ($this->handle === null) {
            return false;
        }

        rewind($this->handle);

        return stream_get_contents($this->handle);

    }

    /**
     * Same as read().
     *
     * @return string|false
     */
    public function get() {
        return $this->read();
    }

    /**
     * Replace the whole content of the file. Text that is not valid UTF-8 is
     * read as ISO-8859-1 and converted, so the data files stay UTF-8.
     *
     * @param string $data
     * @return bool Whether all of it was written
     */
    public function write($data) {

        if ($this->handle === null) {
            return false;
        }

        $data = (string)$data;
        if (!mb_check_encoding($data, "UTF-8")) {
            $data = mb_convert_encoding($data, "UTF-8", "ISO-8859-1");
        }

        if (!ftruncate($this->handle, 0) || !rewind($this->handle)) {
            return false;
        }

        $length  = strlen($data);
        $written = 0;
        while ($written < $length) {
            $bytes = fwrite($this->handle, substr($data, $written));
            if (!$bytes) {
                return false;
            }
            $written += $bytes;
        }

        fflush($this->handle);

        return true;

    }

    /**
     * Same as write().
     *
     * @param string $data
     * @return bool
     */
    public function set($data) {
        return $this->write($data);
    }

    /**
     * Write, then release the file.
     *
     * @param string $data
     * @return bool Whether all of it was written
     */
    public function writeClose($data) {
        $written = $this->write($data);
        $this->close();
        return $written;
    }

    /**
     * Release the lock and the file. Safe to call more than once.
     */
    public function close() {

        if ($this->handle === null) {
            return;
        }

        if ($this->locked) {
            flock($this->handle, LOCK_UN);
            $this->locked = false;
        }

        fclose($this->handle);
        $this->handle = null;

    }

}


?>