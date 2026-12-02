<?php

require_once("./config.php");
require_once("./user.php");

/**
 * I say whether a request value may name a subtitle file: a language code,
 * since it becomes "<key>.vtt" inside the hypervideo's subtitles/ folder, and
 * "../" there would reach any other hypervideo, or beyond.
 *
 * @param $key
 * @return Boolean
 */
function ftIsSubtitleKey($key) {

    return (is_string($key) || is_int($key)) && preg_match('/^[A-Za-z0-9_-]{1,32}$/', (string)$key) === 1;

}

/**
 * I check subtitle texts before anything is written: an array keyed by
 * language code, each value a WebVTT document (optional BOM, then "WEBVTT"
 * followed by the end, a space, a tab or a line break, as the format requires).
 *
 * @param $texts array|false
 * @return String|null  what is wrong, or null
 */
function ftSubtitleTextsProblem($texts) {

    if ($texts === false || $texts === null) {
        return null;
    }

    if (!is_array($texts)) {
        return "Subtitle texts must be an array keyed by language.";
    }

    foreach ($texts as $lang => $text) {
        if (!ftIsSubtitleKey($lang)) {
            return "\"" . $lang . "\" is not a language code.";
        }
        if (!is_string($text) || !preg_match('/^(\xEF\xBB\xBF)?WEBVTT([ \t\r\n]|$)/', $text)) {
            return "The subtitles for \"" . $lang . "\" are not WebVTT.";
        }
    }

    return null;

}

/**
 * I write and delete a hypervideo's subtitle files in its subtitles/ folder:
 * first the deletions, then uploaded files (a $_FILES entry keyed by language),
 * then texts (language => WebVTT, checked with ftSubtitleTextsProblem() first).
 * Keys that are no language code are skipped. The subtitles list in
 * hypervideo.json is the caller's to write, together with these files.
 *
 * @param $hypervideoDir String
 * @param $toDelete      array|false  language codes
 * @param $uploads       array|false
 * @param $texts         array|false
 */
function ftWriteSubtitleFiles($hypervideoDir, $toDelete = false, $uploads = false, $texts = false) {

    if ($toDelete) {
        foreach ((array)$toDelete as $lang) {
            if (!ftIsSubtitleKey($lang)) continue;
            if (file_exists($hypervideoDir."/subtitles/".$lang.".vtt")) {
                unlink($hypervideoDir."/subtitles/".$lang.".vtt");
            }
        }
    }

    if (!$uploads && !$texts) {
        return;
    }

    if (!is_dir($hypervideoDir."/subtitles")) {
        mkdir($hypervideoDir."/subtitles");
    }

    if ($uploads && isset($uploads["name"]) && is_array($uploads["name"])) {
        foreach ($uploads["name"] as $lang => $fileName) {
            // The key is a language code and becomes the file name.
            if (!ftIsSubtitleKey($lang)) continue;
            move_uploaded_file($uploads["tmp_name"][$lang], $hypervideoDir."/subtitles/".$lang.".vtt");
        }
    }

    if ($texts) {
        foreach ($texts as $lang => $text) {
            if (!ftIsSubtitleKey($lang) || !is_string($text)) continue;
            file_put_contents($hypervideoDir."/subtitles/".$lang.".vtt", $text, LOCK_EX);
        }
    }

}

/**
 * I read the hypervideo index from a locked file, decoded so that objects stay
 * objects: decoded as arrays, an empty {} (the overview map's markers) would be
 * written back as []. "hypervideos" is always an object, also where the file
 * holds PHP's former [] for it.
 *
 * @param sharedFile $file
 * @return stdClass
 */
function ftHypervideoIndexRead($file) {
    $hvi = json_decode((string)$file->read());
    if (!($hvi instanceof stdClass)) {
        $hvi = new stdClass();
    }
    if (!isset($hvi->hypervideos) || !($hvi->hypervideos instanceof stdClass)) {
        $hvi->hypervideos = new stdClass();
    }
    return $hvi;
}

/**
 * I decode a hypervideo document as a client sent it (the content of a
 * hypervideo.json), or return null for anything that is not a JSON object.
 * Decoded as objects, so that {} stays {} when it is encoded again.
 *
 * @param $src
 * @return stdClass|null
 */
function ftHypervideoDecode($src) {

    if (!is_string($src)) {
        return null;
    }
    // As sharedFile::write() reads text that is not UTF-8.
    if (!mb_check_encoding($src, "UTF-8")) {
        $src = mb_convert_encoding($src, "UTF-8", "ISO-8859-1");
    }

    $hypervideo = json_decode($src);

    return ($hypervideo instanceof stdClass) ? $hypervideo : null;

}

/**
 * I encode a hypervideo document for its file, as the other data files are
 * written. Numbers keep their value: the shortest text that reads back as the
 * same number, whatever serialize_precision is set to on this server.
 *
 * @param stdClass $hypervideo
 * @return String
 */
function ftHypervideoEncode($hypervideo) {

    global $conf;

    $precision = ini_get("serialize_precision");
    ini_set("serialize_precision", "-1");
    $json = json_encode($hypervideo, $conf["settings"]["json_flags"]);
    ini_set("serialize_precision", $precision);

    return $json;

}

/**
 * I make the signed-in user the author of a hypervideo document: who made a
 * hypervideo decides who may change and delete it, and is not for the client
 * to say.
 *
 * @param stdClass $hypervideo
 */
function ftHypervideoSetCreator($hypervideo) {

    if (!isset($hypervideo->meta) || !($hypervideo->meta instanceof stdClass)) {
        $hypervideo->meta = new stdClass();
    }
    $hypervideo->meta->creator   = (string)$_SESSION["ohv"]["user"]["name"];
    $hypervideo->meta->creatorId = (string)$_SESSION["ohv"]["user"]["id"];

}

/**
 * The name of a hypervideo document, or "" when it has none.
 *
 * @param stdClass|null $hypervideo
 * @return String
 */
function ftHypervideoName($hypervideo) {

    return ($hypervideo !== null && isset($hypervideo->meta) && ($hypervideo->meta instanceof stdClass)
            && isset($hypervideo->meta->name) && is_scalar($hypervideo->meta->name))
        ? (string)$hypervideo->meta->name
        : "";

}

/**
 * @param $src
 * @param $subtitles      uploaded subtitle files, keyed by language
 * @param $subtitleTexts  (optional) WebVTT texts keyed by language, for callers
 *                        on the server (extensions), which have no uploads
 * @return mixed
 *
 * Returning Code:
 * 0       =   Success. Hypervideo has been added. Returns new object in response.
 * 1       =   failed. User not logged in or inactive. See resp["string"]
 * 4       =   failed. $src is not a JSON object, or its name (min 3 chars) has not been submitted.
 * 8       =   failed. $subtitleTexts is not WebVTT keyed by language code.
 */
/**
 * The signed-in user's id as the name of their annotation file (annotations/<id>.json), as annotationfileSave
 * names it.
 *
 * @return string
 */
function ftSessionUserFileId() {
    return (string)$_SESSION["ohv"]["user"]["id"];
}

/**
 * The index entry of the signed-in user's own annotation file in a hypervideo they make (hypervideoAdd,
 * hypervideoClone), with the fields annotationfileSave writes for it: their name, "<name>'s annotations",
 * created and lastchanged, owner and ownerId as in the session.
 *
 * @param int $time created and lastchanged (seconds)
 * @param stdClass|null $kept an entry of theirs to keep the other fields of
 * @return stdClass
 */
function ftOwnAnnotationEntry($time, $kept = null) {
    $entry = ($kept instanceof stdClass) ? clone $kept : new stdClass();
    $entry->name        = $_SESSION["ohv"]["user"]["name"];
    $entry->description = $_SESSION["ohv"]["user"]["name"] . "'s annotations";
    $entry->created     = $time;
    $entry->lastchanged = $time;
    $entry->hidden      = false;
    $entry->owner       = $_SESSION["ohv"]["user"]["name"];
    $entry->ownerId     = $_SESSION["ohv"]["user"]["id"];
    return $entry;
}

function hypervideoAdd($src, $subtitles = false, $subtitleTexts = false) {

    global $conf;

    if ($err = requireLogin()) return $err;

    if ($problem = ftSubtitleTextsProblem($subtitleTexts)) {
        $return["status"] = "fail";
        $return["code"] = 8;
        $return["string"] = $problem;
        return $return;
    }

    if (!is_dir($conf["dir"]["data"]."/resources")) {
        $return["status"] = "fail";
        $return["code"] = 3;
        $return["string"] = "Could not find the project's resources folder";
        return $return;
    }

    // The document, not the text: what is written below is this object encoded
    // again, with the signed-in user as its author. The text used to be written
    // as it came, and with it whatever author it named: anyone signed in could
    // add a hypervideo in another user's name.
    $newHV = ftHypervideoDecode($src);

    if (strlen(ftHypervideoName($newHV)) < 3) {
        $return["status"] = "fail";
        $return["code"] = 4;
        $return["string"] = "Name (min 3 chars) has not been submitted.";
        return $return;
    }

    ftHypervideoSetCreator($newHV);
    $src = ftHypervideoEncode($newHV);

    $file = new sharedFile($conf["dir"]["data"]."/hypervideos/_index.json");
    $hvi = ftHypervideoIndexRead($file);
    // BUGFIX: First video won't be linked as the initial value is null.
    if (empty($hvi->{"hypervideo-increment"})) {
        $hvi->{"hypervideo-increment"} = 0;
    }
    $hvi->{"hypervideo-increment"}++;
    $newID = $hvi->{"hypervideo-increment"};
    $hvi->hypervideos->{$newID} = "./".$newID;
    $file->writeClose(json_encode($hvi, $conf["settings"]["json_flags"]));
    $newHVdir = $conf["dir"]["data"]."/hypervideos/".$newID;

    mkdir($newHVdir);
    mkdir($newHVdir."/annotations");
    mkdir($newHVdir."/subtitles");

    $time = time();
    $uid  = ftSessionUserFileId();

    // The maker's own annotation file, empty, under their user id: where annotationfileSave writes it.
    $newAi = new stdClass();
    $newAi->mainAnnotation  = $uid;
    $newAi->annotationfiles = new stdClass();
    $newAi->annotationfiles->{$uid} = ftOwnAnnotationEntry($time);

    file_put_contents($newHVdir."/annotations/_index.json",json_encode($newAi,$conf["settings"]["json_flags"]));
    file_put_contents($newHVdir."/annotations/".$uid.".json","[]");

    ftWriteSubtitleFiles($newHVdir, false, $subtitles, $subtitleTexts);

    //file_put_contents($newHVdir."/hypervideo.json", json_encode(json_decode($src,true), $conf["settings"]["json_flags"]));
    file_put_contents($newHVdir."/hypervideo.json", $src);


    $return["status"] = "success";

    include_once("collaboration.php");
    collabRecordWrite("library", "global",
                      $_SESSION["ohv"]["user"]["id"], $_SESSION["ohv"]["user"]["name"]);

    $return["code"] = 0;
    $return["string"] = "Hypervideo has been added. Look at response.";
    $return["response"] = $src;
    $return["newHypervideoID"] = $newID;
    return $return;
}

/**
 * @param $hypervideoID
 * @param $src:json
 * @return mixed
 *
 * Returning Code:
 * 0       =   Success. Hypervideo has been cloned. Returns new object in response.
 * 1       =   failed. User not logged in or inactive
 * 3       =   failed. Could not find the resources folder
 * 4       =   failed. $src is not a JSON object, or its name (min 3 chars) has not been submitted.
 * 5       =   failed. hypervideoID has not been found
 */
function hypervideoClone($hypervideoID, $src) {

    global $conf;
    if ($err = requireLogin()) return $err;

    if (!is_dir($conf["dir"]["data"]."/resources")) {
        $return["status"] = "fail";
        $return["code"] = 3;
        $return["string"] = "Could not find the resources folder";
        return $return;
    }

    // As in hypervideoAdd(): the document encoded again, its author the
    // signed-in user, who makes the clone.
    $cloneHV = ftHypervideoDecode($src);

    if (strlen(ftHypervideoName($cloneHV)) < 3) {
        $return["status"] = "fail";
        $return["code"] = 4;
        $return["string"] = "Name (min 3 chars) has not been submitted.";
        return $return;
    }

    ftHypervideoSetCreator($cloneHV);
    $src = ftHypervideoEncode($cloneHV);

    $file = new sharedFile($conf["dir"]["data"]."/hypervideos/_index.json");
    $hvi = ftHypervideoIndexRead($file);
    if (!property_exists($hvi->hypervideos, (string)$hypervideoID)) {
        $return["status"] = "fail";
        $return["code"] = 5;
        $return["string"] = "hypervideoID seems to be wrong.";
        $file->close();
        return $return;
    }
    $hvi->{"hypervideo-increment"}++;
    $newID = $hvi->{"hypervideo-increment"};
    mkdir($conf["dir"]["data"]."/hypervideos/".$newID);
    copyr($conf["dir"]["data"]."/hypervideos/".$hvi->hypervideos->{$hypervideoID}, $conf["dir"]["data"]."/hypervideos/".$newID);
    $hvi->hypervideos->{$newID} = "./".$newID;
    $file->writeClose(json_encode($hvi, $conf["settings"]["json_flags"]));

    $file = new sharedFile($conf["dir"]["data"]."/hypervideos/".$newID."/hypervideo.json");
    $json = $file->read();
    $newHV = json_decode($json,true);

    $time = time();

    /*
    $newHV["meta"]["creator"] = $_SESSION["ohv"]["projects"][$projectID]["user"]["name"];
    $newHV["meta"]["creatorId"] = (string)$_SESSION["ohv"]["projects"][$projectID]["user"]["id"];
    $newHV["meta"]["created"] = $time;
    $newHV["meta"]["lastchanged"] = $time;
    */

    $annotationsDir = $conf["dir"]["data"]."/hypervideos/".$newID."/annotations";
    $fileA = new sharedFile($annotationsDir."/_index.json");
    $jsonA = $fileA->read();
    // Decoded as objects, so that an entry kept below keeps its {} as {}.
    $annotationIndex = json_decode($jsonA);
    $oldEntries = (isset($annotationIndex->annotationfiles) && is_object($annotationIndex->annotationfiles)) ? (array)$annotationIndex->annotationfiles : array();
    $uid = ftSessionUserFileId();

    // The clone keeps its maker's annotations only, in their own file (<uid>.json, where annotationfileSave
    // writes it). A file of theirs under another key (an earlier clone moved its maker's annotations to "1")
    // is taken over.
    $ownKey = null;
    if (isset($oldEntries[$uid]) && is_file($annotationsDir."/".$uid.".json")) {
        $ownKey = $uid;
    } else {
        foreach ($oldEntries as $k => $v) {
            if (!preg_match('/^[A-Za-z0-9_-]+$/', (string)$k)) continue;
            if ($v instanceof stdClass && isset($v->ownerId) && (string)$v->ownerId === $uid && is_file($annotationsDir."/".$k.".json")) {
                $ownKey = (string)$k;
                break;
            }
        }
    }
    if ($ownKey === null) {
        file_put_contents($annotationsDir."/".$uid.".json", "[]");
    } elseif ($ownKey !== $uid) {
        rename($annotationsDir."/".$ownKey.".json", $annotationsDir."/".$uid.".json");
    }

    // Every other user's file goes: the files the folder holds (also those no entry names), never keys of the
    // index, which once reached unlink() as paths.
    foreach (scandir($annotationsDir) as $name) {
        if ($name === "_index.json" || $name === $uid.".json" || substr($name, -5) !== ".json") continue;
        if (is_file($annotationsDir."/".$name)) {
            unlink($annotationsDir."/".$name);
        }
    }

    $newIndex = new stdClass();
    $newIndex->mainAnnotation  = $uid;
    $newIndex->annotationfiles = new stdClass();
    $newIndex->annotationfiles->{$uid} = ftOwnAnnotationEntry($time, ($ownKey !== null && $oldEntries[$ownKey] instanceof stdClass) ? $oldEntries[$ownKey] : null);
    $fileA->writeClose(json_encode($newIndex, $conf["settings"]["json_flags"]));


    //$file->writeClose(json_encode(json_decode($src,true), $conf["settings"]["json_flags"]));
    $file->writeClose($src);
    /* TODO: How to handle annotation files? */


    include_once("collaboration.php");
    collabRecordWrite("library", "global",
                      $_SESSION["ohv"]["user"]["id"], $_SESSION["ohv"]["user"]["name"]);

    $return["status"] = "success";
    $return["code"] = 0;
    $return["string"] = "Hypervideo has been cloned. Look at response.";
    $return["response"] = $newHV;
    $return["newHypervideoID"] = $newID;
    $return["clonedFrom"] = $hypervideoID;
    return $return;
}

/**
 * @param $hypervideoID
 * @param $hypervideoName
 * @return mixed
 *
 * Returning Code:
 * 0       =   Success. Hypervideo deleted.
 * 1       =   failed. Not logged in or user not active. See resp["string"]
 * 3       =   failed. Could not find the hypervideoID folder
 * 4       =   failed. hypervideoID could not be found in database.
 * 5       =   failed. hypervideoName is not correct.
 * 6       =   failed. Permission denied! The user is not an admin, nor is it their own hypervideo.
 */
function hypervideoDelete($hypervideoID,$hypervideoName) {
    global $conf;

    if ($err = requireLogin()) return $err;

    if (!is_dir($conf["dir"]["data"]."/hypervideos/".$hypervideoID)) {
        $return["status"] = "fail";
        $return["code"] = 3;
        $return["string"] = "Could not find the hypervideoID folder";
        return $return;
    }
    $file = new sharedFile($conf["dir"]["data"]."/hypervideos/_index.json");
    $hvi = ftHypervideoIndexRead($file);

    if (!property_exists($hvi->hypervideos, (string)$hypervideoID)) {
        $return["status"] = "fail";
        $return["code"] = 4;
        $return["string"] = "hypervideoID could not be found in database.";
        $file->close();
        return $return;
    }

    $hv = json_decode(file_get_contents($conf["dir"]["data"]."/hypervideos/".$hvi->hypervideos->{$hypervideoID}."/hypervideo.json"),true);

    if (strtolower($hv["meta"]["name"]) != strtolower($hypervideoName)) {
        $return["status"] = "fail";
        $return["code"] = 5;
        $return["string"] = "Hypervideo Name is not correct.";
        $file->close();
        return $return;
    }

    if (($_SESSION["ohv"]["user"]["role"] != "admin") && ($_SESSION["ohv"]["user"]["id"] != $hv["meta"]["creatorId"])) {
        $return["status"] = "fail";
        $return["code"] = 6;
        $return["string"] = "Permission denied! The User is not an admin, nor is it his own hypervideo.";
        $file->close();
        return $return;
    }

    rrmdir($conf["dir"]["data"]."/hypervideos/".$hvi->hypervideos->{$hypervideoID});
    unset($hvi->hypervideos->{$hypervideoID});
    $file->writeClose(json_encode($hvi, $conf["settings"]["json_flags"]));

    include_once("collaboration.php");
    collabRecordWrite("library", "global",
                      $_SESSION["ohv"]["user"]["id"], $_SESSION["ohv"]["user"]["name"]);
    // Nobody can be present in a hypervideo that no longer exists.
    collabForgetScope("hypervideo", $hypervideoID);

    $return["status"] = "success";
    $return["code"] = 0;
    $return["string"] = "Hypervideo deleted.";
    return $return;
}



/**
 * @param $hypervideoID
 * @param $src:json
 * @param $subtitlesToDelete:array
 * @param $subtitles:file
 * @param $baseVersion  the meta.lastchanged the writer loaded (compare-and-swap)
 * @param $subtitleTexts:array  (optional) WebVTT texts keyed by language, for
 *                              callers on the server (extensions), which have
 *                              no uploads. Written together with $src, like
 *                              uploads, so open editors are told.
 * @return mixed
 *
 * Returning Code:
 * 0       =   Success. File has been written.
 * 1       =   failed. Not logged in or user not active. See resp["string"]
 * 3       =   failed. Type not correct.
 * 4       =   failed. HypervideoID not found.
 * 5       =   failed. Permission denied! The user is not an admin, nor is it their own hypervideo; or $src names another author (meta.creatorId) and the user is not an admin.
 * 6       =   failed. $src too short (< 10 chars), or not a JSON object
 * 7       =   failed. The hypervideo was changed by someone else (baseVersion).
 * 8       =   failed. $subtitleTexts is not WebVTT keyed by language code.
 */
function hypervideoChange($hypervideoID, $src, $subtitlesToDelete = false, $subtitles = false, $baseVersion = null, $subtitleTexts = false) {

    global $conf;
    if ($err = requireLogin()) return $err;

    // The file is hypervideo.json, a JSON object: anything else is refused
    // before it is touched. It used to be written as it came.
    $newHV = (is_string($src) && strlen($src) >= 10) ? ftHypervideoDecode($src) : null;

    if ($newHV === null) {
        $return["status"] = "fail";
        $return["code"] = 6;
        $return["string"] = "Hypervideo JSON has not been sent.";
        return $return;
    }

    if ($problem = ftSubtitleTextsProblem($subtitleTexts)) {
        $return["status"] = "fail";
        $return["code"] = 8;
        $return["string"] = $problem;
        return $return;
    }

    $json = file_get_contents($conf["dir"]["data"]."/hypervideos/_index.json");
    $hvi = json_decode($json,true);

    if ((!array_key_exists($hypervideoID,$hvi["hypervideos"])) || (!is_dir(realpath($conf["dir"]["data"]."/hypervideos/".$hvi["hypervideos"][$hypervideoID])))) {
        $return["status"] = "fail";
        $return["code"] = 4;
        $return["string"] = "HypervideoID not found.";
        return $return;
    }

    $file = new sharedFile($conf["dir"]["data"]."/hypervideos/".$hvi["hypervideos"][$hypervideoID]."/hypervideo.json");
    $json = $file->read();
    $hv = json_decode($json,true);

    if (($hv["meta"]["creatorId"] != $_SESSION["ohv"]["user"]["id"]) && ($_SESSION["ohv"]["user"]["role"] != "admin")) {
        $return["status"] = "fail";
        $return["code"] = 5;
        $return["string"] = "Permission denied! The User is not an admin, nor is it his own hypervideo.";
        return $return;
    }

    // Whose hypervideo it is, is not its author's to change: meta.creatorId
    // decides who may write and delete it, so a document that names another
    // author would hand the hypervideo to that user (or take it from its
    // author's reach). Only an admin may do that.
    $storedCreator = (isset($hv["meta"]["creatorId"]) && is_scalar($hv["meta"]["creatorId"])) ? (string)$hv["meta"]["creatorId"] : null;
    $sentCreator   = (isset($newHV->meta) && ($newHV->meta instanceof stdClass)
                      && isset($newHV->meta->creatorId) && is_scalar($newHV->meta->creatorId)) ? (string)$newHV->meta->creatorId : null;
    if ($sentCreator !== $storedCreator && $_SESSION["ohv"]["user"]["role"] != "admin") {
        $file->close();
        $return["status"] = "fail";
        $return["code"] = 5;
        $return["string"] = "Permission denied! Only an admin can give a hypervideo to another user.";
        return $return;
    }

    // Compare-and-swap: the client sends the meta.lastchanged it loaded. If the
    // file has moved on since then, someone else saved in the meantime and
    // writing $src verbatim would silently erase their work. A missing
    // baseVersion skips the check, so older clients keep working.
    if ($baseVersion !== null && $baseVersion !== "" && $hv["meta"]["lastchanged"] != $baseVersion) {
        $file->close();
        $return["status"]   = "fail";
        $return["code"]     = 7;
        $return["string"]   = "Hypervideo was changed by someone else.";
        // Who wrote it last, for the conflict dialog: the person who changed
        // it, not the one who created it.
        include_once("collaboration.php");
        $lastWriter = collabLastWriter("hypervideo", (string)$hypervideoID);
        $return["response"] = array(
            "lastchanged" => $hv["meta"]["lastchanged"],
            "creator"     => $hv["meta"]["creator"],
            "lastWriter"  => ($lastWriter && isset($lastWriter["name"])) ? $lastWriter["name"] : null
        );
        return $return;
    }

    // The folder the index names, like the hypervideo.json path above.
    $hypervideoDir = $conf["dir"]["data"]."/hypervideos/".$hvi["hypervideos"][$hypervideoID];

    ftWriteSubtitleFiles($hypervideoDir, $subtitlesToDelete, $subtitles, $subtitleTexts);

    //$file->writeClose(json_encode(json_decode($src,true), $conf["settings"]["json_flags"]));
    $hypervideoPath = $conf["dir"]["data"]."/hypervideos/".$hvi["hypervideos"][$hypervideoID]."/hypervideo.json";

    $file->writeClose($src);

    // Hand the writer the post-write version token. Without this the client
    // would keep the version it read before saving, immediately consider itself
    // stale, and notify the user about their own change.
    clearstatcache(true, $hypervideoPath);
    $newVersion = @filemtime($hypervideoPath);

    // Name the actual writer, so the staleness notice does not misattribute the
    // change to whoever happens to hold the lock.
    include_once("collaboration.php");
    collabRecordWrite("hypervideo", $hypervideoID,
                      $_SESSION["ohv"]["user"]["id"], $_SESSION["ohv"]["user"]["name"]);

    // The library token spans every hypervideo.json, because a rename shows
    // up in the overview but never touches _index.json. Record there as well,
    // or the self-write suppression misses and authors are told about their
    // own save the moment they look at the overview.
    collabRecordWrite("library", "global",
                      $_SESSION["ohv"]["user"]["id"], $_SESSION["ohv"]["user"]["name"]);

    $return["status"] = "success";
    $return["code"] = 0;
    $return["string"] = "Hypervideo #".$hypervideoID." has been changed.";
    $return["response"] = array("version" => ($newVersion === false) ? null : $newVersion);
    return $return;
}

/**
 * @param $src:json  the complete overviewMap document
 * @param $baseVersion  the overviewMap.lastchanged the client loaded
 * @return mixed
 *
 * I write the overview map document into the hypervideo index.
 *
 * The map is content, not configuration: which hypervideos are on it and where
 * they sit belongs to the library, so it lives in _index.json next to the
 * hypervideos it places. Only the "overviewMap" key is replaced, under the
 * index file's own lock — hypervideoAdd/Clone/Delete touch "hypervideos" and
 * the increment, so the two can never clobber each other however stale either
 * client's copy of the file is.
 *
 * Returning Code:
 * 0       =   Success. Overview map has been written.
 * 1       =   failed. Not logged in, inactive, or not an admin.
 * 3       =   failed. $src is not a JSON object.
 * 7       =   failed. The map was changed by someone else.
 */
function overviewMapChange($src, $baseVersion = null) {

    global $conf;

    // Same gate as the config file: placing hypervideos on the shared overview
    // is an instance-wide act, not something a hypervideo's own author may do.
    if ($err = requireLogin("admin")) return $err;

    // Decoded as objects, so that {} stays {} (see ftHypervideoIndexRead()).
    $newMap = json_decode($src);

    if (!($newMap instanceof stdClass)) {
        $return["status"] = "fail";
        $return["code"] = 3;
        $return["string"] = "Overview map JSON has not been sent.";
        return $return;
    }

    $indexPath = $conf["dir"]["data"]."/hypervideos/_index.json";

    $file = new sharedFile($indexPath);
    $hvi = ftHypervideoIndexRead($file);

    // Compare-and-swap on the map's own token, not on the index file as a
    // whole: a hypervideo added since we loaded is no reason to refuse a
    // marker drag.
    $currentChanged = isset($hvi->overviewMap->lastchanged) ? $hvi->overviewMap->lastchanged : null;

    if ($baseVersion !== null && $baseVersion !== ""
        && $currentChanged !== null && $currentChanged != $baseVersion) {
        $file->close();
        $return["status"]   = "fail";
        $return["code"]     = 7;
        $return["string"]   = "Overview map was changed by someone else.";
        $return["response"] = array("overviewMap" => $hvi->overviewMap);
        return $return;
    }

    $newMap->lastchanged = round(microtime(true) * 1000);

    // No markers, or none as PHP's former [], are an empty object.
    if (!isset($newMap->markers) || $newMap->markers === array()
        || !(is_array($newMap->markers) || $newMap->markers instanceof stdClass)) {
        $newMap->markers = new stdClass();
    }

    $hvi->overviewMap = $newMap;

    $file->writeClose(json_encode($hvi, $conf["settings"]["json_flags"]));

    clearstatcache(true, $indexPath);

    include_once("collaboration.php");
    collabRecordWrite("library", "global",
                      $_SESSION["ohv"]["user"]["id"], $_SESSION["ohv"]["user"]["name"]);

    $return["status"] = "success";
    $return["code"] = 0;
    $return["string"] = "Overview map has been changed.";
    // lastchanged is the compare-and-swap token for the map itself;
    // version is the mtime the collaboration poll compares against.
    $return["response"] = array(
        "lastchanged" => $newMap->lastchanged,
        "version"     => @filemtime($indexPath)
    );
    return $return;
}
?>