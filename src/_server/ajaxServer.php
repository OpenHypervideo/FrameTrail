<?php

require_once("./config.php");

header('Cache-Control: no-cache, must-revalidate');
header('Expires: Mon, 26 Jul 2020 05:00:00 GMT');
header('Content-type: application/json');

$return["status"] = "fail";
$return["code"] = "404";
$return["string"] = "No action was taken";

// Actions that only read may be asked with GET. Every other action changes
// something, or makes the server do something, and is taken by POST only —
// also every name not listed here, such as the actions of server extensions. A
// GET is what a link, an image or a redirect on any other page makes a browser
// send, together with the session cookie (SameSite=Lax lets it through for
// links): with actions answering GET, visiting a page was enough to delete a
// hypervideo or change a password in the visitor's name.
$ftAction      = (isset($_REQUEST["a"]) && is_string($_REQUEST["a"])) ? $_REQUEST["a"] : "";
$ftReadActions = array(
    "userGet", "userCheckLogin", "userTokenList",
    "fileGetByFilter", "fileGetCapabilities",
    "tagUsage", "configVersions",
    "dataExport"
);
$ftIsRead = in_array($ftAction, $ftReadActions, true);
$ftMethod = isset($_SERVER["REQUEST_METHOD"]) ? strtoupper($_SERVER["REQUEST_METHOD"]) : "GET";

if ($ftMethod !== "POST" && !($ftIsRead && in_array($ftMethod, array("GET", "HEAD"), true))) {
    http_response_code(405);
    header("Allow: " . ($ftIsRead ? "GET, HEAD, POST" : "POST"));
    echo json_encode(array(
        "status" => "fail",
        "code"   => 405,
        "string" => "This action is taken by POST only."
    ), $conf["settings"]["json_flags"]);
    exit;
}

// Nor from another site with the visitor's session, by whatever method: a form
// or script on a page elsewhere (ftRequestIsCrossSite() in functions.incl.php).
// Requests without the session cookie and requests with a personal API token
// pass, and so does reading.
if (!$ftIsRead && ftRequestIsCrossSite()) {
    http_response_code(403);
    echo json_encode(array(
        "status" => "fail",
        "code"   => 403,
        "string" => "Requests from another site are not accepted."
    ), $conf["settings"]["json_flags"]);
    exit;
}

// A personal API token acts as its user for the work it is used for, never on
// the account itself (tokens.php).
if ($bearerRefusal = ftBearerRefusesAction(isset($_REQUEST["a"]) ? $_REQUEST["a"] : "")) {
    echo json_encode($bearerRefusal, $conf["settings"]["json_flags"]);
    exit;
}


switch($ftAction) {


    /*#########################################
     ############ User Handling
     #########################################*/

    case "userGet":
        include_once("user.php");
        $return = userGet($_REQUEST["userID"]);
        break;


    case "userRegister":
        include_once("user.php");
        $return = userRegister($_REQUEST["name"], $_REQUEST["mail"], $_REQUEST["passwd"]);
        break;


    case "userLogin":
        include_once("user.php");
        $return = userLogin($_REQUEST["mail"], $_REQUEST["passwd"]);
        break;


    case "userLogout":
        include_once("user.php");
        $return = userLogout();
        break;


    case "userCheckLogin":
        include_once("user.php");
        $return = userCheckLogin($_REQUEST["role"]);
        // Only in the heartbeat, not in userCheckLogin() itself, which every
        // gated action and every file serve.php hands out calls too.
        if ($return["code"] == 1) {
            // Whether this person can manage personal API tokens in My
            // Settings (config.json → apiTokens, never under external
            // authentication, where the platform owns them). Asked of the
            // server rather than worked out in the browser, so the rule lives
            // in one place (tokens.php).
            $return["apiTokens"] = ftApiTokensSelfService();
            // What the server parts of the enabled extensions offer and what
            // keeps any of them from working (a missing PHP extension, a broken
            // manifest), for admins only, so it shows up without breaking
            // anything else.
            if ($_SESSION["ohv"]["user"]["role"] == "admin") {
                include_once("extensionloader.php");
                $return["serverExtensions"] = ftExtensionStatus();
            }
        }
        break;

    case "userDelete":
        include_once("user.php");
        $return = userDelete($_REQUEST["userID"]);
        break;

    case "userChange":
        include_once("user.php");
        $return = userChange($_REQUEST["userID"],$_REQUEST["mail"],$_REQUEST["name"],$_REQUEST["passwd"],$_REQUEST["color"],$_REQUEST["role"],$_REQUEST["active"],$_REQUEST["avatar"]);
        break;

    // Personal API tokens of the signed-in user, when config.json → apiTokens
    // offers them (tokens.php).
    case "userTokenList":
        $return = userTokenList();
        break;

    case "userTokenCreate":
        $return = userTokenCreate(isset($_REQUEST["label"]) ? $_REQUEST["label"] : "", isset($_REQUEST["expiresInDays"]) ? $_REQUEST["expiresInDays"] : "");
        break;

    case "userTokenRevoke":
        $return = userTokenRevoke(isset($_REQUEST["tokenID"]) ? $_REQUEST["tokenID"] : "");
        break;

    // A grant for the phones paired with this player, so they can load the
    // media of a private instance (pairing.incl.php, docs/PAIRING.md).
    case "pairingGrant":
        include_once("user.php");
        $return = pairingGrant();
        break;


    /*#########################################
     ############ File Handling
     #########################################*/

    case "fileUpload":
        include_once("files.php");
        $return = fileUpload($_REQUEST["type"],$_REQUEST["name"],$_REQUEST["description"],$_REQUEST["attributes"],$_FILES,$_REQUEST["lat"], $_REQUEST["lon"], $_REQUEST["boundingBox"]);
        break;

    case "fileUploadThumb":
        include_once("files.php");
        $return = fileUploadThumb($_REQUEST["resourcesID"],$_REQUEST["thumb"]);
        break;

    case "fileDelete":
        include_once("files.php");
        $return = fileDelete($_REQUEST["resourcesID"]);
        break;

    case "fileUpdate":
        include_once("files.php");
        $return = fileUpdate(
            $_REQUEST["resourcesID"],
            $_REQUEST["name"],
            $_REQUEST["licenseType"],
            $_REQUEST["licenseAttribution"]
        );
        break;

    case "fileDownloadFromUrl":
        include_once("files.php");
        $return = fileDownloadFromUrl($_REQUEST["url"], $_REQUEST["name"], $_REQUEST["licenseType"], $_REQUEST["licenseAttribution"]);
        break;

    case "fileGetByFilter":
        include_once("files.php");
        $return = fileGetByFilter($_REQUEST["key"],$_REQUEST["condition"],$_REQUEST["values"]);
        break;

    case "fileGetCapabilities":
        include_once("files.php");
        $return = fileGetCapabilities();
        break;

    case "fileGetUrlInfo":
        include_once("files.php");
        $return = fileGetUrlInfo($_REQUEST["url"]);
        break;


    /*#########################################
     ############ Hypervideo Handling
     #########################################*/

    case "hypervideoAdd":
        include_once("hypervideos.php");
        $return = hypervideoAdd($_REQUEST["src"], $_FILES["subtitles"]);
        break;

    case "hypervideoClone":
        include_once("hypervideos.php");
        $return = hypervideoClone($_REQUEST["hypervideoID"],$_REQUEST["src"]);
        break;

    case "hypervideoDelete":
        include_once("hypervideos.php");
        $return = hypervideoDelete($_REQUEST["hypervideoID"],$_REQUEST["hypervideoName"]);
        break;

    case "hypervideoChange":
    case "hypervideoChangeFile":

        include_once("hypervideos.php");
        $return = hypervideoChange($_REQUEST["hypervideoID"], $_REQUEST["src"], $_REQUEST["SubtitlesToDelete"], $_FILES["subtitles"], isset($_REQUEST["baseVersion"]) ? $_REQUEST["baseVersion"] : null);
        break;

    case "overviewMapChange":
        include_once("hypervideos.php");
        $return = overviewMapChange($_REQUEST["src"], isset($_REQUEST["baseVersion"]) ? $_REQUEST["baseVersion"] : null);
        break;


    /*#########################################
     ############ Collaboration Handling
     #########################################*/

    case "collabSync":
        include_once("collaboration.php");
        if (isset($_REQUEST["sessions"])) {
            $return = collabSync(json_decode($_REQUEST["sessions"], true));
        } else {
            // Pre-batch client (a build/ bundle updated without _server/, say).
            // Translating here keeps collaboration.php down to one code path.
            $return = collabSync(array(array(
                "scope"        => $_REQUEST["scope"],
                "scopeId"      => $_REQUEST["scopeId"],
                "editing"      => !empty($_REQUEST["editing"]) && $_REQUEST["editing"] !== "false",
                "unsaved"      => !empty($_REQUEST["unsaved"]) && $_REQUEST["unsaved"] !== "false",
                "knownVersion" => isset($_REQUEST["knownVersion"]) ? $_REQUEST["knownVersion"] : null
            )), true);
        }
        break;

    case "collabLock":
        include_once("collaboration.php");
        $return = collabLock($_REQUEST["scope"], $_REQUEST["scopeId"], $_REQUEST["op"]);
        break;





    /*#########################################
     ############ Annotation Handling
     #########################################*/
    case "annotationfileSave":
        include_once("annotationfiles.php");
        $return = annotationfileSave($_REQUEST["hypervideoID"],$_REQUEST["annotationfileID"],$_REQUEST["action"],$_REQUEST["name"],$_REQUEST["description"],$_REQUEST["hidden"],$_REQUEST["src"], isset($_REQUEST["baseVersion"]) ? $_REQUEST["baseVersion"] : null);
        break;

    case "updateAnnotationSources":
        include_once("annotationfiles.php");
        $return = updateAnnotationSources($_REQUEST["hypervideoID"],$_REQUEST["newSourcePath"]);
        break;

    case "annotationfileDelete":
        include_once("annotationfiles.php");
        $return = annotationfileDelete($_REQUEST["hypervideoID"], isset($_REQUEST["baseVersion"]) ? $_REQUEST["baseVersion"] : null);
        break;






    /*#########################################
     ############ Tag Handling
     #########################################*/

    case "tagAdd":
        include_once("tags.php");
        $return = tagAdd($_REQUEST["tagName"] ?? null, $_REQUEST["label"] ?? "", $_REQUEST["description"] ?? "", $_REQUEST);
        break;

    case "tagSet":
        include_once("tags.php");
        $return = tagSet($_REQUEST["tagName"] ?? null, $_REQUEST["label"] ?? "", $_REQUEST["description"] ?? "", $_REQUEST);
        break;

    case "tagDelete":
        include_once("tags.php");
        $return = tagDelete($_REQUEST["tagName"] ?? null, $_REQUEST["force"] ?? false);
        break;

    case "tagUsage":
        include_once("tags.php");
        $return = tagUsage();
        break;

    /*#########################################
     ############ Viewer Variables
     #########################################*/

    case "variableAdd":
        include_once("variables.php");
        $return = variableAdd($_REQUEST["name"] ?? null, $_REQUEST["entry"] ?? null);
        break;

    case "variableSet":
        include_once("variables.php");
        $return = variableSet($_REQUEST["name"] ?? null, $_REQUEST["entry"] ?? null);
        break;

    case "variableDelete":
        include_once("variables.php");
        $return = variableDelete($_REQUEST["name"] ?? null);
        break;

    /*#########################################
     ############ Config File Handling
     #########################################*/

    case "configChange":
        include_once("files.php");
        $return = updateConfigFile($_REQUEST["src"], isset($_REQUEST["baseVersion"]) ? $_REQUEST["baseVersion"] : null);
        break;

    case "configVersions":
        include_once("files.php");
        $return = getConfigVersions();
        break;

    /*#########################################
     ############ CSS File Handling
     #########################################*/

    case "globalCSSChange":
        include_once("files.php");
        $return = updateCSSFile($_REQUEST["src"], isset($_REQUEST["baseVersion"]) ? $_REQUEST["baseVersion"] : null);
        break;

    /*#########################################
     ############ Setup Handling
     #########################################*/

    case "setupCheck":

        if ( version_compare(phpversion(), '8.3.36', '<') ) {
            $return["status"] = "fail";
            $return["code"] = 2;
            $return["string"] = "Server does not meet the requirements. PHP version needs to be 8.3.36 or later (".phpversion()." is installed)";
            echo json_encode($return);
            exit;
        }
        
        if ( !file_exists($conf["dir"]["data"]) && !is_writable("../") ) {
            chmod("../", 0755);
            if ( !is_writable("../") ) {
                $return["status"] = "fail";
                $return["code"] = 3;
                $return["string"] = "Root directory not writable. Please change permissions (755) or create '_data' directory manually.";
                echo json_encode($return);
                exit;
            }
        }

        if ( !is_writable($conf["dir"]["data"]) ) {
            chmod($conf["dir"]["data"], 0755);
            if ( !is_writable($conf["dir"]["data"]) ) {
                $return["status"] = "fail";
                $return["code"] = 4;
                $return["string"] = "Data directory not writable or missing. Please change permissions (755).";
                echo json_encode($return);
                exit;
            }
        }

        if (
                !  (file_exists($conf["dir"]["data"]."/users.json"))
                || (!file_exists($conf["dir"]["data"]."/config.json"))
                || (!file_exists($conf["dir"]["data"]."/tagdefinitions.json"))
            ) {
            $return["status"] = "fail";
            $return["code"] = 5;
            $return["string"] = "Setup not correct. Server was not able to write needed database files. Please retry.";
            echo json_encode($return);
            exit;
        }

        $usrTmp = json_decode(file_get_contents($conf["dir"]["data"]."/users.json"),true);
        $tmpAdminAvailable = 0;
        foreach ($usrTmp["user"] as $tmpUser) {
            if ($tmpUser["role"] == "admin") {
                $tmpAdminAvailable++;
            }
        }
        if ($tmpAdminAvailable == 0) {
            $return["status"] = "fail";
            $return["code"] = 6;
            $return["string"] = "Setup not correct. No admin has been set.";
            echo json_encode($return);
            exit;
        }

        $return["status"] = "success";
        $return["code"] = 1;
        $return["string"] = "Setup finished.";

        break;

    case "setupCheckDetailed":

        // Only available before setup is complete. An instance a platform has
        // taken over counts as set up whatever files it has: setup would
        // rewrite custom.css and the indexes, which are the platform's now.
        $alreadySetup = (file_exists($conf["dir"]["data"]."/users.json")
                     && file_exists($conf["dir"]["data"]."/config.json")
                     && file_exists($conf["dir"]["data"]."/tagdefinitions.json"))
                     || ftExternalSettingsEnabled()
                     || ftExternalAuthEnabled();

        if ($alreadySetup) {
            $return["status"] = "success";
            $return["alreadySetup"] = true;
            $return["checks"] = array();
            break;
        }

        $checks = array();

        // PHP version
        $phpOk = version_compare(phpversion(), '8.3.36', '>=');
        $checks["php"] = array(
            "pass"   => $phpOk,
            "label"  => "PHP Version",
            "detail" => $phpOk
                ? "PHP " . phpversion()
                : "PHP " . phpversion() . " found — 8.3.36+ required"
        );

        // Data directory: writable if it exists already (a Docker volume, a folder made by hand), otherwise creatable, which means its parent is writable.
        if (file_exists($conf["dir"]["data"])) {
            $dataWritable = is_writable($conf["dir"]["data"]);
            $checks["data_dir"] = array(
                "pass"   => $dataWritable,
                "label"  => "Data Directory",
                "detail" => $dataWritable
                    ? "Writable"
                    : "Not writable. Run: chmod -R 775 " . realpath($conf["dir"]["data"])
            );
        } else {
            $rootWritable = is_writable("../");
            $checks["data_dir"] = array(
                "pass"   => $rootWritable,
                "label"  => "Data Directory",
                "detail" => $rootWritable
                    ? "Will be created during setup"
                    : "Cannot be created. Run: chmod 755 " . realpath("../")
            );
        }

        // Upload limits — check whether .user.ini / .htaccess values took effect
        $iniToBytes = function($v) {
            $v = trim($v);
            $n = (int) $v;
            switch (strtolower(substr($v, -1))) {
                case 'g': return $n * 1073741824;
                case 'm': return $n * 1048576;
                case 'k': return $n * 1024;
            }
            return $n;
        };
        $actualUpload  = ini_get('upload_max_filesize');
        $actualPost    = ini_get('post_max_size');
        $uploadOk      = $iniToBytes($actualUpload) >= $iniToBytes('400M')
                      && $iniToBytes($actualPost)   >= $iniToBytes('900M');
        $checks["upload_limits"] = array(
            "pass"   => true,   // non-blocking — low limits don't prevent installation
            "warn"   => !$uploadOk,
            "label"  => "Upload Limits",
            "detail" => $uploadOk
                ? "upload_max_filesize=" . $actualUpload . ", post_max_size=" . $actualPost
                : "upload_max_filesize=" . $actualUpload . " (need 400M), post_max_size=" . $actualPost . " (need 900M) — the .user.ini / .htaccess settings haven't taken effect. Set these values in your server's php.ini or ask your hosting provider."
        );

        $allPass = true;
        foreach ($checks as $c) {
            if (!$c["pass"]) { $allPass = false; break; }
        }

        $_SESSION["setup_csrf"] = bin2hex(random_bytes(16));
        $return["status"]       = $allPass ? "success" : "fail";
        $return["checks"]       = $checks;
        $return["alreadySetup"] = false;
        $return["csrf"]         = $_SESSION["setup_csrf"];
        break;

    case "setupInit":
        // Guard: reject if setup has already been completed, or if a platform
        // manages this instance (see setupCheckDetailed).
        $alreadySetup = (file_exists($conf["dir"]["data"]."/users.json")
                     && file_exists($conf["dir"]["data"]."/config.json")
                     && file_exists($conf["dir"]["data"]."/tagdefinitions.json"))
                     || ftExternalSettingsEnabled()
                     || ftExternalAuthEnabled();
        if ($alreadySetup) {
            $return["status"] = "fail";
            $return["code"]   = 0;
            $return["string"] = "Already installed";
            break;
        }
        // CSRF validation — token was issued by setupCheckDetailed and stored in session
        if (empty($_SESSION["setup_csrf"]) || $_REQUEST["csrf"] !== $_SESSION["setup_csrf"]) {
            $return["status"] = "fail";
            $return["code"]   = 0;
            $return["string"] = "Invalid request";
            break;
        }
        unset($_SESSION["setup_csrf"]); // one-time token — consume immediately
        // Input length limits
        if (strlen(isset($_REQUEST["passwd"]) ? $_REQUEST["passwd"] : '') > 1024
            || strlen(isset($_REQUEST["name"]) ? $_REQUEST["name"] : '') > 200) {
            $return["status"] = "fail";
            $return["code"]   = 2;
            $return["string"] = "Input too long";
            break;
        }
        $errorCnt = 0;
        if (!file_exists($conf["dir"]["data"]) && !is_dir($conf["dir"]["data"])) {
            if (!mkdir($conf["dir"]["data"])) {
                $errorCnt++;
            } else {
                chmod($conf["dir"]["data"], 0755);
            }
        }
        if ((!$_REQUEST["passwd"]) || (!filter_var($_REQUEST["mail"], FILTER_VALIDATE_EMAIL)) || (!$_REQUEST["name"])) {
            $return["status"] = "fail";
            $return["code"] = 2;
            $return["string"] = "Fill out all fields";
            echo json_encode($return);
            exit;
        }
        
        if (!file_exists($conf["dir"]["data"]."/config.json")) {
            $tmpConf = array(
                "updateServiceURL"=> "https://update.frametrail.org",
                "autoUpdate"=> false,
                "allowCaching"=> false,
                "captureUserTraces"=> false,
                "userTracesStartAction"=> "UserLogin",
                "userTracesEndAction"=> "UserLogout",
                "userNeedsConfirmation"=> true,
                "alwaysForceLogin"=> false,
                "allowUploads"=> true,
                "theme"=> "",
                "videoFit"=> "contain",
                "defaultLanguage"=> "en",
                // Off by default: the modes that render a picture at all are a
                // decision about whose servers a visitor's browser talks to, and
                // that is not a default anyone should inherit by accident.
                "userAvatars"=> "off"
            );
            // Apply optional config overrides sent by the setup wizard
            $configOverrides = array("userNeedsConfirmation",
                                     "alwaysForceLogin", "allowUploads", "theme",
                                     "defaultLanguage", "overviewMode");
            foreach ($configOverrides as $key) {
                if (isset($_REQUEST[$key])) {
                    $val = $_REQUEST[$key];
                    if ($val === "true")  $val = true;
                    if ($val === "false") $val = false;
                    // overviewMode: only the two presentations the overview knows. Anything else leaves the key out, which means grid.
                    if ($key === "overviewMode" && $val !== "grid" && $val !== "map") { continue; }
                    // Sanitize theme: allow only safe identifier characters
                    if ($key === "theme") { $val = preg_replace('/[^a-z0-9_-]/', '', strtolower((string)$val)); }
                    // Sanitize defaultLanguage: allow only 2-character lowercase codes
                    if ($key === "defaultLanguage") {
                        $val = preg_replace('/[^a-z]/', '', strtolower((string)$val));
                        if (strlen($val) !== 2) { $val = "en"; }
                    }
                    $tmpConf[$key] = $val;
                }
            }

            if (!file_put_contents($conf["dir"]["data"]."/config.json", json_encode($tmpConf,$conf["settings"]["json_flags"]))) {
                $errorCnt++;
            } else {
                // Write the _data/.htaccess privacy gate if the wizard set the
                // instance private (alwaysForceLogin), otherwise leave it off.
                ftSyncPrivacyRules();
            }
        }

        mkdir($conf["dir"]["data"]."/hypervideos");
        mkdir($conf["dir"]["data"]."/resources");
        file_put_contents($conf["dir"]["data"]."/hypervideos/_index.json", json_encode(array("hypervideo-increment"=>0,"hypervideos"=>new stdClass()),$conf["settings"]["json_flags"]));
        file_put_contents($conf["dir"]["data"]."/resources/_index.json", json_encode(array("resources-increment"=>0,"resources"=>new stdClass()),$conf["settings"]["json_flags"]));
        file_put_contents($conf["dir"]["data"]."/tagdefinitions.json", "{}");
        file_put_contents($conf["dir"]["data"]."/custom.css", "");
        include_once("user.php");
        $userSuccess = userRegister($_REQUEST["name"],$_REQUEST["mail"],$_REQUEST["passwd"]);
        if ($userSuccess["code"] != 0) {
            $errorCnt++;
        }

        /*if (!file_exists($conf["dir"]["data"]."/users.json") && !is_dir($conf["dir"]["data"])) {
            if (!mkdir($conf["dir"]["data"])) {
                $errorCnt++;
            } else {
                chmod($conf["dir"]["data"], 0755);
            }
        }*/


        if ($errorCnt > 0) {
            $return["status"] = "fail";
            $return["code"] = 0;
            $return["string"] = "An error occurred. Please try again";
            rmdir($conf["dir"]["data"]);
        } else {
            $return["status"] = "success";
            $return["code"] = 1;
            $return["string"] = "Installation successful";
        }
        break;
    /*#########################################
     ############ oEmbed Proxy
     #########################################*/

    case "oembedProxy":
        // Proxy oEmbed requests for endpoints that allow no other site to read them
        // (Bluesky, Flickr, SlideShare, Reddit). For signed-in users (the dialog that
        // adds a resource asks), https only, the hosts listed here only — also after
        // redirects —, fetched as every address a user names is (ftFetchPublic()),
        // and no more than 1 MB.
        include_once("user.php");
        if ($err = requireLogin()) {
            $return = $err;
            break;
        }
        if (session_status() === PHP_SESSION_ACTIVE) {
            session_write_close();
        }
        $allowedHosts = array("embed.bsky.app", "www.flickr.com", "www.slideshare.net", "www.reddit.com");
        $oembedUrl = (isset($_REQUEST["url"]) && is_string($_REQUEST["url"])) ? $_REQUEST["url"] : "";
        $oembedAllowed = function ($url) use ($allowedHosts) {
            $parts = parse_url($url);
            return is_array($parts) && isset($parts["scheme"], $parts["host"])
                && strtolower($parts["scheme"]) === "https"
                && in_array(strtolower($parts["host"]), $allowedHosts, true);
        };
        if (!$oembedUrl || !$oembedAllowed($oembedUrl)) {
            $return["status"] = "error";
            $return["code"] = 403;
            $return["string"] = "URL not allowed";
        } else {
            $fetched = ftFetchPublic($oembedUrl, array(
                "timeout"  => 5,
                "maxBytes" => 1048576,
                "schemes"  => array("https"),
                "accept"   => "application/json"
            ));
            if ($fetched["error"] !== null || $fetched["status"] !== 200 || !$oembedAllowed($fetched["url"])) {
                $return["status"] = "error";
                $return["code"] = 502;
                $return["string"] = "Failed to fetch oEmbed URL";
            } else {
                $decoded = json_decode($fetched["body"], true);
                if (is_array($decoded) && $decoded) {
                    $return = $decoded;
                    $return["status"] = "success";
                } else {
                    $return["status"] = "error";
                    $return["code"] = 500;
                    $return["string"] = "Invalid JSON from oEmbed endpoint";
                }
            }
        }
        break;

    /*#########################################
     ############ Import from a URL
     #########################################*/

    case "importFetch":
        include_once("import.php");
        $return = importFetch(isset($_REQUEST["url"]) ? $_REQUEST["url"] : "", isset($_REQUEST["accept"]) ? $_REQUEST["accept"] : "");
        break;

    case "fileImportFromUrl":
        include_once("import.php");
        $return = fileImportFromUrl(
            isset($_REQUEST["url"]) ? $_REQUEST["url"] : "",
            isset($_REQUEST["name"]) ? $_REQUEST["name"] : "",
            isset($_REQUEST["description"]) ? $_REQUEST["description"] : "",
            isset($_REQUEST["licenseType"]) ? $_REQUEST["licenseType"] : "",
            isset($_REQUEST["licenseAttribution"]) ? $_REQUEST["licenseAttribution"] : ""
        );
        break;

    /*#########################################
     ############ Data Export (ZIP)
     #########################################*/

    case "dataExport":
        // Public by default (excludes users.json). When the instance is private
        // (config.alwaysForceLogin), require a valid session — otherwise this is
        // a trivial bypass of the _data read gate.
        $exportConfigFile = $conf["dir"]["data"] . "/config.json";
        $exportPrivate = false;
        if (file_exists($exportConfigFile)) {
            $exportCfg = json_decode(file_get_contents($exportConfigFile), true);
            $exportPrivate = isset($exportCfg["alwaysForceLogin"]) && $exportCfg["alwaysForceLogin"] === true;
        }
        if ($exportPrivate) {
            include_once("user.php");
            if ($err = requireLogin()) {
                http_response_code(403);
                echo json_encode($err, $conf["settings"]["json_flags"]);
                exit;
            }
        }
        if (!class_exists('ZipArchive')) {
            $return["status"] = "error";
            $return["code"]   = 500;
            $return["string"] = "ZipArchive not available on this server";
            break;
        }
        $dataDir = realpath($conf["dir"]["data"]);
        if (!$dataDir || !is_dir($dataDir)) {
            $return["status"] = "error";
            $return["code"]   = 500;
            $return["string"] = "Data directory not found";
            break;
        }
        $tmpFile = tempnam(sys_get_temp_dir(), "ft_export_");
        $zip = new ZipArchive();
        $zip->open($tmpFile, ZipArchive::CREATE | ZipArchive::OVERWRITE);
        $iterator = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($dataDir, RecursiveDirectoryIterator::SKIP_DOTS));
        foreach ($iterator as $file) {
            if ($file->isFile()) {
                $relativePath = substr($file->getPathname(), strlen($dataDir) + 1);
                if (basename($relativePath) === "users.json") { continue; }
                // Nothing inside a dot-directory: collaboration state (.collab/) is
                // ephemeral, .auth/ holds secrets and external-auth state, and
                // .extensions/ is server extensions' private storage. SKIP_DOTS
                // skips "." and ".." only, not dot-directories, and this export is
                // public on an instance that does not force login — so without this
                // an .auth/config.php holding an HMAC secret would be handed to
                // anyone who asked. Nor any dotfile directly in a folder
                // (_data/.htaccess, a .DS_Store, an editor's or a tool's leftovers):
                // none of them is data, and what they hold nobody chose to publish.
                $exportParts = explode("/", str_replace(DIRECTORY_SEPARATOR, "/", $relativePath));
                $hasDotPart = false;
                foreach ($exportParts as $exportPart) {
                    if ($exportPart !== "" && $exportPart[0] === ".") { $hasDotPart = true; break; }
                }
                if ($hasDotPart) { continue; }
                $zip->addFile($file->getPathname(), "_data/" . str_replace(DIRECTORY_SEPARATOR, "/", $relativePath));
            }
        }
        $zip->close();
        header("Content-Type: application/zip");
        header("Content-Disposition: attachment; filename=\"frametrail-data-export.zip\"");
        header("Content-Length: " . filesize($tmpFile));
        header("Cache-Control: no-cache");
        readfile($tmpFile);
        unlink($tmpFile);
        exit;

    case "exportZip":
        // Export → ZIP Archive with media files. The browser makes the folder
        // (files: { path: JSON value or text }) with what the export chose —
        // unsaved changes, annotations given to their authors' names, with or
        // without the resource library — and names the media files it refers
        // to (media: file names in resources/), which only the server has.
        // Read access as for dataExport: public unless the instance is private.
        if (ftInstanceIsPrivate()) {
            include_once("user.php");
            if ($err = requireLogin()) {
                http_response_code(403);
                echo json_encode($err, $conf["settings"]["json_flags"]);
                exit;
            }
        }
        // Objects stay objects ({} is not written back as []).
        $exportFiles = isset($_POST["files"]) ? json_decode($_POST["files"]) : null;
        $exportMedia = isset($_POST["media"]) ? json_decode($_POST["media"], true) : array();
        if (!is_object($exportFiles) || !is_array($exportMedia)) {
            $return["status"] = "fail";
            $return["code"]   = 400;
            $return["string"] = "Nothing to export, or more than this server takes in one request (post_max_size).";
            break;
        }
        if (!class_exists('ZipArchive')) {
            $return["status"] = "error";
            $return["code"]   = 500;
            $return["string"] = "ZipArchive not available on this server";
            break;
        }
        $tmpFile = tempnam(sys_get_temp_dir(), "ft_export_");
        $zip = new ZipArchive();
        $zip->open($tmpFile, ZipArchive::CREATE | ZipArchive::OVERWRITE);
        foreach ($exportFiles as $exportPath => $exportContent) {
            // Paths inside the folder only: nothing absolute, no "..", nothing hidden.
            $exportPath = (string)$exportPath;
            $exportBad  = ($exportPath === "" || strpos($exportPath, "\\") !== false);
            foreach (explode("/", $exportPath) as $exportPart) {
                if ($exportPart === "" || $exportPart[0] === ".") { $exportBad = true; }
            }
            if ($exportBad) { continue; }
            $zip->addFromString($exportPath, is_string($exportContent) ? $exportContent : json_encode($exportContent, $conf["settings"]["json_flags"]));
        }
        $exportMissing = array();
        foreach ($exportMedia as $exportName) {
            $exportSource = ftResourceFilePath($exportName);
            if ($exportSource === null) {
                $exportMissing[] = (string)$exportName;
                continue;
            }
            $zip->addFile($exportSource, "resources/" . $exportName);
            // Media files are compressed already; storing them is much faster.
            if (method_exists($zip, "setCompressionName")) {
                $zip->setCompressionName("resources/" . $exportName, ZipArchive::CM_STORE);
            }
        }
        $zip->close();
        header("Content-Type: application/zip");
        header("Content-Disposition: attachment; filename=\"frametrail-export.zip\"");
        header("Content-Length: " . filesize($tmpFile));
        header("Cache-Control: no-cache");
        // The media files it does not have (ASCII: json_encode escapes the rest).
        header("X-FrameTrail-Missing: " . json_encode(array_slice($exportMissing, 0, 50), JSON_UNESCAPED_SLASHES));
        readfile($tmpFile);
        unlink($tmpFile);
        exit;

    default:
        // An action FrameTrail does not know may belong to a server extension
        // (_server/extensions/<name>/, switched on in config.json → extensions).
        // Reached only for unknown names, so FrameTrail's own actions always win.
        include_once("extensionloader.php");
        $extensionAction = ftExtensionFindAction(isset($_REQUEST["a"]) ? $_REQUEST["a"] : "");
        if ($extensionAction !== null) {
            $extensionResult = ftExtensionCall($extensionAction["manifest"], $extensionAction["handler"]);
            if (!$extensionResult["ok"]) {
                $return = $extensionResult["answer"];
            } elseif (is_array($extensionResult["value"])) {
                $return = $extensionResult["value"];
            } else {
                $return = array(
                    "status" => "fail",
                    "code"   => 500,
                    "string" => "The extension \"" . $extensionAction["manifest"]["name"] . "\" gave no answer."
                );
            }
            break;
        }
        $return["status"] = "success";
        $return["code"] = 0;
        $return["string"] = "No question? No answer!";
        break;
}

echo json_encode($return,$conf["settings"]["json_flags"]);