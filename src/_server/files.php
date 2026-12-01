<?php

require_once("./config.php");
require_once("./user.php");
include_once("./opengraph.php");

/**
 * I read the resource index from a locked file, decoded so that objects stay
 * objects: decoded as arrays, an empty {} (a resource's attributes) would be
 * written back as []. "resources" is always an object, also where the file
 * holds PHP's former [] for it, and "resources-increment" a number.
 *
 * @param sharedFile $file
 * @return stdClass
 */
function ftResourceIndexRead($file) {
    $res = json_decode((string)$file->read());
    if (!($res instanceof stdClass)) {
        $res = new stdClass();
    }
    if (!isset($res->resources) || !($res->resources instanceof stdClass)) {
        $res->resources = new stdClass();
    }
    if (empty($res->{"resources-increment"})) {
        $res->{"resources-increment"} = 0;
    }
    return $res;
}

/**
 * I add a resource to the resource index and return its new id.
 *
 * @param array $newResource
 * @return int
 */
function ftResourceIndexAdd($newResource) {
    global $conf;

    $file = new sharedFile($conf["dir"]["data"]."/resources/_index.json");
    $res = ftResourceIndexRead($file);
    $res->{"resources-increment"}++;
    $res->resources->{$res->{"resources-increment"}} = $newResource;
    $file->writeClose(json_encode($res, $conf["settings"]["json_flags"]));

    return $res->{"resources-increment"};
}

/**
 * The name a resource's file starts with: the user, the second, the sanitised
 * name ("file" where sanitize() leaves nothing of it, as for a name in another
 * script than Latin), 90 characters at most. ftFreeResourceName() makes a file
 * name of it that nothing has yet.
 *
 * @param string $name   the resource's name
 * @param int    $time
 * @param bool   $thumb  the name of its thumbnail
 * @return string
 */
function ftResourceBaseName($name, $time, $thumb = false) {
    $safeName = sanitize($name);
    if ($safeName === "") {
        $safeName = "file";
    }
    return substr($_SESSION["ohv"]["user"]["id"]."_".$time."_".($thumb ? "thumb_" : "").$safeName, 0, 90);
}

/**
 * The picture a client sends as a thumbnail (a data: URL, as browsers make
 * them from a canvas or a file), or null: anything that is no PNG, JPEG, GIF
 * or WebP once decoded. Whatever type the data: URL names: a FileReader names
 * a blob without a type application/octet-stream.
 *
 * @param mixed $value
 * @return string|null  the picture's bytes
 */
function ftThumbFromDataURL($value) {
    if (!is_string($value) || $value === "") {
        return null;
    }
    // A "+" that a form encoding made a space is a "+" again
    $data = base64_decode(str_replace(" ", "+", preg_replace('/^data:[^,]*;base64,/i', "", $value)), true);
    if ($data === false || !preg_match('/^(\x89PNG\r\n\x1A\n|\xFF\xD8\xFF|GIF8[79]a|RIFF....WEBP)/s', $data)) {
        return null;
    }
    return $data;
}

/**
 * I say whether CSS (a <style> element or a style attribute of an SVG) keeps
 * to the drawing: it loads nothing from elsewhere (@import, url() to anything
 * but a part of the drawing itself or an embedded picture or font) and uses
 * none of the old ways to run script from a stylesheet. Escapes are refused
 * altogether: "\75rl(" is url( to a browser.
 *
 * @param string $css
 * @return bool
 */
function ftSvgCssIsSafe($css) {
    $css = strtolower((string)$css);

    if (strpos($css, "\\") !== false) {
        return false;
    }
    foreach (array("@import", "expression(", "javascript:", "vbscript:", "-moz-binding", "image-set(", "src(") as $needle) {
        if (strpos($css, $needle) !== false) {
            return false;
        }
    }
    // Internet Explorer's "behavior: url(…)", not scroll-behavior
    if (preg_match('/(^|[^a-z-])behavior\s*:/', $css)) {
        return false;
    }

    preg_match_all('/url\(\s*[\'"]?\s*([^)\'"]*)/', $css, $targets);
    foreach ($targets[1] as $target) {
        if (strncmp($target, "#", 1) === 0) {
            continue;
        }
        if (!preg_match('#^data:(image/(png|jpe?g|gif|webp|avif)|font/[a-z0-9.+-]+|application/(x-)?font-[a-z0-9.+-]+|application/vnd\.ms-fontobject)[;,]#', $target)) {
            return false;
        }
    }

    return true;
}

/**
 * I say whether the entities an SVG declares are all plain text: a name and a
 * quoted value of at most 200 characters without "&", "%" or "<", so that none
 * is read from elsewhere (SYSTEM, PUBLIC), none is a parameter entity and none
 * contains another (which is how a few lines of entities become gigabytes). At
 * most 50 of them.
 *
 * @param string $source
 * @return bool
 */
function ftSvgEntitiesArePlain($source) {

    if (!preg_match_all('/<!ENTITY\b([^>]*)>/', (string)$source, $declarations) || count($declarations[1]) > 50) {
        return false;
    }

    foreach ($declarations[1] as $declaration) {
        if (!preg_match('/^\s+[A-Za-z_][\w.-]*\s+(["\'])([^"\'&%<]{0,200})\1\s*$/', $declaration)) {
            return false;
        }
    }

    return true;

}

/**
 * I return an uploaded SVG without anything that is not drawing, or null for a
 * file that is no SVG.
 *
 * An SVG is a document: opened by itself it runs the script it carries, in the
 * origin of this instance, with the session of whoever opens it. Removed are
 * <script>, <foreignObject> (HTML inside the drawing), <iframe>, <embed>,
 * <object>, every element of the HTML namespace, every event attribute (on…),
 * links to anything but a part of the drawing itself (href="#id"), an embedded
 * picture (data:image/…) or, for <image> and <a>, an http(s) address, anything
 * naming "javascript:", stylesheets that load from elsewhere, animations of a
 * link or an event attribute, processing instructions (<?xml-stylesheet?>) and
 * the document type with its entities. Gradients, <use href="#id">, <style>
 * and embedded pictures stay.
 *
 * Read without network access. Entities are not expanded, with one exception:
 * Illustrator writes the namespaces of its files as entities (xmlns="&ns_svg;"),
 * and such a file is no SVG until they are filled in. So entities are expanded
 * when every one the file declares is a short piece of plain text
 * (ftSvgEntitiesArePlain()): none that is read from a file or an address, none
 * that contains another. Otherwise a reference in text is removed, and a file
 * with one inside a tag is refused. Needs PHP's DOM extension; without it no
 * SVG is accepted.
 *
 * @param string $source
 * @return string|null
 */
function ftSanitizeSvg($source) {

    if (!class_exists("DOMDocument") || !is_string($source) || trim($source) === "") {
        return null;
    }

    $expand = strpos($source, "<!ENTITY") !== false && ftSvgEntitiesArePlain($source);

    // Unexpanded, a reference in text is removed below. In a tag (an attribute,
    // a namespace) libxml2 2.9 keeps it as it is, later versions fill it in
    // whatever the options say: such a file is refused before either happens.
    if (!$expand && preg_match_all('/<[A-Za-z_](?:[^<>"\']|"[^"]*"|\'[^\']*\')*>/', $source, $tags)) {
        foreach ($tags[0] as $tag) {
            if (preg_match('/&(?!(?:lt|gt|amp|quot|apos);|#)/', $tag)) {
                return null;
            }
        }
    }

    $document = new DOMDocument();
    $previous = libxml_use_internal_errors(true);
    if ($expand) {
        // Nothing is read from outside the file while it is parsed, whatever it declares.
        libxml_set_external_entity_loader(function () { return null; });
    }
    try {
        $loaded = $document->loadXML($source, $expand ? (LIBXML_NONET | LIBXML_NOENT) : LIBXML_NONET);
    } catch (\Throwable $e) {
        $loaded = false;
    }
    if ($expand) {
        libxml_set_external_entity_loader(null);
    }
    libxml_clear_errors();
    libxml_use_internal_errors($previous);

    $root = $loaded ? $document->documentElement : null;
    if (!$root || $root->localName !== "svg" || $root->namespaceURI !== "http://www.w3.org/2000/svg") {
        return null;
    }

    $activeElements = array("script", "foreignobject", "iframe", "embed", "object", "handler", "listener");
    $animations     = array("set", "animate", "animatetransform", "animatemotion", "animatecolor");
    $linkTakers     = array("image", "feimage", "a");

    $remove = array();

    $walk = function ($node) use (&$walk, &$remove, $activeElements, $animations, $linkTakers) {

        foreach (iterator_to_array($node->childNodes) as $child) {

            if (in_array($child->nodeType, array(XML_PI_NODE, XML_ENTITY_REF_NODE, XML_DOCUMENT_TYPE_NODE), true)) {
                $remove[] = $child;
                continue;
            }
            if ($child->nodeType !== XML_ELEMENT_NODE) {
                continue;
            }

            $element = strtolower((string)$child->localName);

            if (in_array($element, $activeElements, true)
                || $child->namespaceURI === "http://www.w3.org/1999/xhtml"
                || ($element === "style" && !ftSvgCssIsSafe($child->textContent))) {
                $remove[] = $child;
                continue;
            }
            if (in_array($element, $animations, true)) {
                $animated = strtolower(trim((string)$child->getAttribute("attributeName")));
                if (strncmp($animated, "on", 2) === 0 || preg_match('/(^|:)(href|src)$/', $animated)) {
                    $remove[] = $child;
                    continue;
                }
            }

            foreach (iterator_to_array($child->attributes) as $attribute) {

                $name  = strtolower((string)$attribute->localName);
                $value = (string)$attribute->value;
                // As a browser reads a URL: without the white space and control characters inside it.
                $compact = strtolower(preg_replace('/[\x00-\x20]+/', "", $value));
                $drop = false;

                if (strncmp($name, "on", 2) === 0 || ($name === "base" && $attribute->prefix === "xml")) {
                    $drop = true;
                } elseif ($name === "href" || $name === "src") {
                    $drop = !(strncmp($compact, "#", 1) === 0
                           || preg_match('#^data:image/(png|jpe?g|gif|webp|avif);base64,#', $compact)
                           || (in_array($element, $linkTakers, true) && preg_match('#^https?://#', $compact)));
                } elseif ($name === "style") {
                    $drop = !ftSvgCssIsSafe($value);
                } elseif (strpos($compact, "javascript:") !== false || strpos($compact, "vbscript:") !== false || strpos($compact, "data:text/html") !== false) {
                    $drop = true;
                } elseif (strpos($compact, "url(") !== false || strpos($compact, "\\") !== false) {
                    // fill="url(#gradient)" is the drawing's own; anything else is loaded from somewhere.
                    $drop = (strpos($compact, "\\") !== false && strpos($compact, "(") !== false)
                         || preg_match('/url\((?![\'"]?#)/', $compact) === 1;
                }

                if ($drop) {
                    $child->removeAttributeNode($attribute);
                }

            }

            $walk($child);

        }

    };

    $walk($document);

    foreach ($remove as $node) {
        if ($node->parentNode) {
            $node->parentNode->removeChild($node);
        }
    }

    $clean = $document->saveXML();

    return (is_string($clean) && $clean !== "") ? $clean : null;

}

/**
 * I store a media file in resources/, as every way a file comes in does: an
 * upload (fileUpload), and a file this server downloaded itself
 * (fileDownloadFromUrl, fileImportFromUrl in import.php).
 *
 * What the file is, is decided by its content (ftSniffMedia()), not by what the
 * client says: the MIME type a browser sends is a guess from the file's name,
 * and "application/octet-stream" for a file it knows nothing about.
 *
 * - image: stored under the extension of its format; JPEG and PNG are resized
 *   and compressed (GD), an SVG is stored without script (ftSanitizeSvg());
 * - pdf: must be one;
 * - audio: an MP3 is stored as it is, anything else is transcoded to MP3;
 * - video: an MP4 is stored as it is, anything else is transcoded to MP4; a
 *   scrub sprite is made beside it.
 *
 * Transcoding needs FFmpeg (code 6 without it). File names are reserved with
 * ftFreeResourceName(), so two files never get the same one.
 *
 * Options:
 *   name      the resource's name, which the file is named after ($originalName)
 *   time      the second the resource is made (now)
 *   uploaded  true for an entry of $_FILES: checked with is_uploaded_file() and
 *             moved with move_uploaded_file(). Any other file is renamed into
 *             place, or copied; what is left of it is the caller's to delete.
 *   thumb     false: no thumbnail is made here (the client sends its own)
 *   formats   the formats of ftSniffMedia() that are taken (null: all)
 *
 * @param string|null $type  "image" | "pdf" | "audio" | "video": what the file
 *                           is said to be. Refused when its content is
 *                           something else. null: whatever its content says.
 * @param string $tmpPath
 * @param string $originalName  the file's own name; its extension counts only
 *                              where the content can be sound or video
 * @param array  $options
 * @return array  { src, type, thumb (a file name, or null) }, or
 *                { error: { status, code, string } } with fileUpload's codes
 *                3, 4, 6 and 9
 */
function ftStoreMedia($type, $tmpPath, $originalName, $options = array()) {
    global $conf;

    $options = array_merge(array(
        "name"     => $originalName,
        "time"     => time(),
        "uploaded" => false,
        "thumb"    => true,
        "formats"  => null
    ), $options);

    $fail = function ($code, $string) {
        return array("error" => array("status" => "fail", "code" => $code, "string" => $string));
    };

    if (!is_string($tmpPath) || !is_file($tmpPath) || ($options["uploaded"] && !is_uploaded_file($tmpPath))) {
        return $fail(4, "No file to store");
    }

    $sniffed   = ftSniffMedia($tmpPath);
    $extension = strtolower(pathinfo((string)$originalName, PATHINFO_EXTENSION));

    if ($type === null) {
        if ($sniffed === null) {
            return $fail(9, "The file is not an image, a video, a sound or a PDF this server can store.");
        }
        $type = $sniffed["type"];
        // A container for sound as well as video: its name can say which.
        if (count($sniffed["kinds"]) > 1) {
            if (in_array($extension, array("mp3", "m4a", "m4b", "aac", "wav", "oga", "ogg", "opus", "weba", "flac"), true)) {
                $type = "audio";
            } elseif (in_array($extension, array("mp4", "m4v", "mov", "webm", "mkv", "ogv"), true)) {
                $type = "video";
            }
        }
    } elseif ($sniffed !== null && !in_array($type, $sniffed["kinds"], true)) {
        return $fail(9, "The file is not what it was sent as (" . $type . "): its content is " . $sniffed["mime"] . ".");
    }

    if (is_array($options["formats"]) && ($sniffed === null || !in_array($sniffed["format"], $options["formats"], true))) {
        return $fail(9, "Unsupported file type" . ($sniffed !== null ? ": " . $sniffed["mime"] : ""));
    }

    $resources = $conf["dir"]["data"]."/resources/";

    // The file itself, moved to its place.
    $place = function ($finalPath) use ($tmpPath, $options) {
        if ($options["uploaded"]) {
            return move_uploaded_file($tmpPath, $finalPath);
        }
        if (!@rename($tmpPath, $finalPath)) {
            if (!@copy($tmpPath, $finalPath)) {
                return false;
            }
            @unlink($tmpPath);
        }
        // A temporary file is readable by its owner only; an upload gets these rights from PHP.
        @chmod($finalPath, 0666 & ~umask());
        return true;
    };

    // A reserved name whose file was not written after all.
    $release = function ($filename) use ($resources) {
        if ($filename !== null) {
            @unlink($resources.$filename);
        }
        return null;
    };

    $thumbFilename = null;

    switch ($type) {

        case "image":
            if ($sniffed === null || $sniffed["type"] !== "image") {
                return $fail(9, "Unsupported image type");
            }
            $filename = ftFreeResourceName(ftResourceBaseName($options["name"], $options["time"]), $sniffed["ext"]);
            if ($filename === null) {
                return $fail(3, "Could not write to the resources folder");
            }
            $finalPath = $resources.$filename;

            if ($sniffed["format"] === "svg") {
                $svg = ftSanitizeSvg((string)file_get_contents($tmpPath));
                if ($svg === null || file_put_contents($finalPath, $svg) === false) {
                    $release($filename);
                    return $fail(9, "The SVG file could not be read" . (class_exists("DOMDocument") ? "." : " (PHP's DOM extension is missing on this server)."));
                }
                break;
            }

            // Optimize source file if GD is available
            if (extension_loaded('gd')) {
                $optimizeResult = optimizeImage($tmpPath, $finalPath, 1920, 85);
                if (isset($optimizeResult['error'])) {
                    if (in_array($sniffed["format"], array("jpeg", "png"), true)) {
                        error_log('FrameTrail: Image optimization failed: '.$optimizeResult['error'].', saving original');
                    }
                    if (!$place($finalPath)) {
                        $release($filename);
                        return $fail(3, "Could not write to the resources folder");
                    }
                }
                // Generate server-side thumbnail as fallback only when client provided none
                if ($options["thumb"]) {
                    $thumbFilename = ftFreeResourceName(ftResourceBaseName($options["name"], $options["time"], true), "png");
                    if ($thumbFilename !== null) {
                        $thumbResult = generateThumbnail($finalPath, $resources.$thumbFilename);
                        if (isset($thumbResult['error'])) {
                            $thumbFilename = $release($thumbFilename);
                        }
                    }
                }
            } elseif (!$place($finalPath)) {
                $release($filename);
                return $fail(3, "Could not write to the resources folder");
            }
        break;

        case "pdf":
            if ($sniffed === null || $sniffed["format"] !== "pdf") {
                return $fail(9, "Not a PDF file");
            }
            // Always .pdf: the extension decides how the web server treats the
            // file, and the client's file name is not ours to trust.
            $filename = ftFreeResourceName(ftResourceBaseName($options["name"], $options["time"]), "pdf");
            if ($filename === null || !$place($resources.$filename)) {
                $release($filename);
                return $fail(3, "Could not write to the resources folder");
            }
        break;

        case "audio":
            $filename = ftFreeResourceName(ftResourceBaseName($options["name"], $options["time"]), "mp3");
            if ($filename === null) {
                return $fail(3, "Could not write to the resources folder");
            }
            $finalPath = $resources.$filename;

            // By what the file is, not by the MIME type it was sent with: an MP3 sent as application/octet-stream is an MP3.
            if ($sniffed === null || $sniffed["format"] !== "mp3") {
                if (!detectFFmpegPath()) {
                    $release($filename);
                    return $fail(6, "Wrong audio file format. Only MP3 is supported. FFmpeg is not available on this server for transcoding other formats.");
                }
                $transcodeResult = transcodeAudioToMP3($tmpPath, $finalPath, 192);
                if (isset($transcodeResult['error'])) {
                    $release($filename);
                    return $fail(6, "Audio transcoding failed: ".$transcodeResult['error']);
                }
                error_log('FrameTrail: Audio transcoded to MP3');
            } elseif (!$place($finalPath)) {
                $release($filename);
                return $fail(3, "Could not write to the resources folder");
            }
        break;

        case "video":
            $filename = ftFreeResourceName(ftResourceBaseName($options["name"], $options["time"]), "mp4");
            if ($filename === null) {
                return $fail(3, "Could not write to the resources folder");
            }
            $finalPath = $resources.$filename;

            if ($sniffed === null || $sniffed["format"] !== "mp4") {
                if (!detectFFmpegPath()) {
                    $release($filename);
                    return $fail(6, "Wrong video file format. Only MP4 is supported. FFmpeg is not available on this server for transcoding other formats.");
                }
                $transcodeResult = transcodeVideoToMP4($tmpPath, $finalPath, 1920);
                if (isset($transcodeResult['error'])) {
                    $release($filename);
                    return $fail(6, "Video transcoding failed: ".$transcodeResult['error']);
                }
                error_log('FrameTrail: Video transcoded to MP4');
            } elseif (!$place($finalPath)) {
                $release($filename);
                return $fail(3, "Could not write to the resources folder");
            }

            // Generate server-side video thumbnail only when client did not provide one
            // (client cannot generate thumbnails for non-MP4 formats that required transcoding)
            if ($options["thumb"] && detectFFmpegPath()) {
                $thumbFilename = ftFreeResourceName(ftResourceBaseName($options["name"], $options["time"], true), "png");
                if ($thumbFilename !== null) {
                    $thumbResult = generateVideoThumbnail($finalPath, $resources.$thumbFilename);
                    if (isset($thumbResult['error'])) {
                        $thumbFilename = $release($thumbFilename);
                    } else {
                        error_log('FrameTrail: Video thumbnail generated: '.$thumbFilename);
                    }
                }
            }

            // Generate scrub preview sprite (silently skipped when FFmpeg is unavailable)
            generateScrubSprite($finalPath);
        break;

        default:
            return $fail(9, "Type was not correct");

    }

    return array("src" => $filename, "type" => $type, "thumb" => $thumbFilename);
}

/**
 * @param $type
 * @param $name
 * @param $description
 * @param $attributes
 * @param $files
 * @param $lat
 * @param $lon
 * @param $boundingBox
 * @return mixed
 *
 * Returning Code:
 *     0       =   Success. In $return["response"]["resource"] will the new JSON be returned. In $return["response"]["resId"] you can find the new ID
 *     1       =   failed. User is not logged in or not activated.
 *     3       =   failed. Could not find the resources folder
 *     4       =   failed. File type expected but file wasn't transferred.
 *     5       =   failed. No video file transferred.
 *     6       =   failed. File format not supported (FFmpeg unavailable for transcoding).
 *     7       =   failed. Type "map" was expected but $lat or $lon aren't numbers.
 *     8       =   failed. $type or $name have not been transferred.
 *     9       =   failed. $type was wrong, the file type was not recognized, or the file's content is not what it was sent as.
 *     10      =   failed. File size too big.
 *     11      =   failed. Type "url" was expected but url is empty, or no http(s) address.
 *     20      =   failed. Uploads not allowed in config.
 */
function fileUpload($type, $name, $description="", $attributes, $files, $lat, $lon, $boundingBox) {
    global $conf;

    if ($err = requireLogin()) return $err;

    if (!is_dir($conf["dir"]["data"]."/resources")) {
        $return["status"] = "fail";
        $return["code"] = 3;
        $return["string"] = "Could not find the resources folder";
        return $return;
    }

    if ((!$type) || (!$name) || ($name == "")) {
        $return["status"] = "fail";
        $return["code"] = 8;
        $return["string"] = "Name or Type have not been submitted.";
        return $return;
    }

    if (!$attributes) {
        $attributes = new ArrayObject();
    }

    // If a unified file upload is present, auto-detect type from MIME type
    if (!empty($files["file"]) && $files["file"]["size"] > 0) {
        $uploadedMime = $files["file"]["type"];
        $uploadedName = strtolower($files["file"]["name"]);

        if (strpos($uploadedMime, 'image/') === 0 || preg_match('/\.(jpg|jpeg|png|gif)$/', $uploadedName)) {
            $type = 'image';
        } elseif ($uploadedMime === 'application/pdf' || preg_match('/\.pdf$/', $uploadedName)) {
            $type = 'pdf';
        } elseif (strpos($uploadedMime, 'video/') === 0 || preg_match('/\.(mp4|mov|avi|webm|m4v|mkv|flv)$/', $uploadedName)) {
            $type = 'video';
        } elseif (strpos($uploadedMime, 'audio/') === 0 || preg_match('/\.(mp3|wav|ogg|m4a|aac)$/', $uploadedName)) {
            $type = 'audio';
        } else {
            // Neither its MIME type nor its name says what the file is (sent as
            // application/octet-stream, without an extension that is known):
            // its content does, or nothing.
            $uploadedKind = ftSniffMedia($files["file"]["tmp_name"]);
            if ($uploadedKind === null) {
                $return["status"] = "fail";
                $return["code"] = 9;
                $return["string"] = "Unsupported file type: " . $uploadedMime;
                return $return;
            }
            $type = $uploadedKind["type"];
        }
    }

    // Check allowUploads for file types
    $configjson = file_get_contents($conf["dir"]["data"]."/config.json");
    $configDB = json_decode($configjson, true);
    $uploadsAllowed = $configDB["allowUploads"];

    if (in_array($type, ['image', 'pdf', 'audio', 'video']) && $uploadsAllowed === false) {
        $return["status"] = "fail";
        $return["code"] = 20;
        $return["string"] = "User not allowed to upload files";
        return $return;
    }

    $cTime = time();
    $newResource["name"] = $name;
    $newResource["creator"] = (string)$_SESSION["ohv"]["user"]["name"];
    $newResource["creatorId"] = (string)$_SESSION["ohv"]["user"]["id"];
    $newResource["created"] = (int)$cTime;
    $newResource["description"] = $description;

    switch ($type) {
        case "url":
            $urlAttr = json_decode($attributes, true);
            // A URL resource points somewhere else, never at a file here: src
            // must be an http(s) address (the client always adds the scheme),
            // and a thumb that is not a URL is dropped. fileDelete() unlinks src
            // and thumb, so a bare name — or "../config.json" — would otherwise
            // be deleted. Any other scheme is refused: src ends up in links and
            // frames, where "javascript:" is code.
            if (!is_string($urlAttr["src"]) || !preg_match('#^https?://[^\s/]#i', $urlAttr["src"])) {
                $return["status"] = "fail";
                $return["code"] = 11;
                $return["string"] = "Empty field: URL.";
                return $return;
            }
            if (!is_string($urlAttr["thumb"]) || !preg_match('#^(https?:)?//#i', $urlAttr["thumb"])) {
                unset($urlAttr["thumb"]);
            }
            $newResource["src"] = $urlAttr["src"];
            $newResource["type"] = $urlAttr["type"];
            // Decoded as objects: as an array, {} would be written as [].
            $urlObj = json_decode($attributes);
            $newResource["attributes"] = (isset($urlObj->attributes) && is_object($urlObj->attributes)) ? $urlObj->attributes : new stdClass();
            // A URL preview's site name and icon come from fileGetUrlInfo through the client: checked again, so
            // only text and a small PNG data URL are stored
            if ($urlAttr["type"] === 'urlpreview') {
                $urlAttributes = $newResource["attributes"];
                if (property_exists($urlAttributes, 'siteName')) {
                    $siteName = ftCleanSiteName($urlAttributes->siteName);
                    if ($siteName === null) { unset($urlAttributes->siteName); } else { $urlAttributes->siteName = $siteName; }
                }
                if (property_exists($urlAttributes, 'icon') && ftValidSiteIcon($urlAttributes->icon) === null) {
                    unset($urlAttributes->icon);
                }
            }
            // For webpage/urlpreview/wikipedia: download and cache thumbnail locally
            if (in_array($urlAttr["type"], ['webpage', 'urlpreview', 'wikipedia'])
                && !empty($urlAttr["thumb"])
                && filter_var($urlAttr["thumb"], FILTER_VALIDATE_URL)) {

                $cachedThumb = downloadAndCacheThumbnail($urlAttr["thumb"], $name);
                if (!isset($cachedThumb['error'])) {
                    $newResource["thumb"] = $cachedThumb['thumb'];
                } else {
                    // Download failed — store external URL as fallback
                    $newResource["thumb"] = $urlAttr["thumb"];
                    error_log('FrameTrail: Thumb cache failed (' . $cachedThumb['error'] . '), keeping external URL');
                }
            } else {
                $newResource["thumb"] = $urlAttr["thumb"];
            }
            if (!empty($urlAttr["licenseType"])) {
                $newResource["licenseType"] = $urlAttr["licenseType"];
            }
            if (isset($urlAttr["licenseAttribution"])) {
                $newResource["licenseAttribution"] = $urlAttr["licenseAttribution"];
            }
        break;

        case "image":
        case "pdf":
        case "audio":
        case "video":
            $uploadedFile = !empty($files["file"]) ? $files["file"] : null;
            if (!$uploadedFile || !$uploadedFile["size"]) {
                $missing = array("image" => "No image file to upload", "pdf" => "No PDF file to upload", "audio" => "No audio file to upload", "video" => "No video file to upload");
                $return["status"] = "fail";
                $return["code"] = ($type === "video") ? 5 : 4;
                $return["string"] = $missing[$type];
                return $return;
            }

            $sizeValidation = validateFileSize($uploadedFile["size"]);
            if (!$sizeValidation['valid']) {
                $return["status"] = "fail";
                $return["code"] = 10;
                $return["string"] = $sizeValidation['error'];
                return $return;
            }

            // Stored by what the file is (ftStoreMedia()); a thumbnail is made
            // on the server only when the client sends no picture for it.
            $stored = ftStoreMedia($type, $uploadedFile["tmp_name"], $uploadedFile["name"], array(
                "name"     => $name,
                "time"     => $cTime,
                "uploaded" => true,
                "thumb"    => ftThumbFromDataURL(isset($_REQUEST["thumb"]) ? $_REQUEST["thumb"] : null) === null
            ));
            if (isset($stored["error"])) {
                return $stored["error"];
            }

            $newResource["src"] = $stored["src"];
            $newResource["type"] = $type;
            $newResource["attributes"] = new stdClass();
            if ($stored["thumb"] !== null) {
                $newResource["thumb"] = $stored["thumb"];
            }
        break;

        case "map":
            // 0 is a coordinate too
            if (!is_numeric($lat) || !is_numeric($lon)) {
                $return["status"] = "fail";
                $return["code"] = 7;
                $return["string"] = "Lat or Lon are missing";
                return $return;
            }
            $newResource["type"] = "location";
            $newResource["src"] = "";
            // The map's other attributes (zoom, tileStyle, marker, controls) as sent, decoded
            // as objects: as an array, {} would be written as [].
            $mapAttr = is_string($attributes) ? json_decode($attributes) : null;
            $mapAttr = is_object($mapAttr) ? $mapAttr : new stdClass();
            $mapAttr->lat = $lat;
            $mapAttr->lon = $lon;
            // [south, north, west, east], or none
            $mapAttr->boundingBox = (is_array($boundingBox) && count($boundingBox) === 4 && count(array_filter($boundingBox, "is_numeric")) === 4)
                ? array_values($boundingBox)
                : [];
            $newResource["attributes"] = $mapAttr;
        break;

        default:
            $return["status"] = "fail";
            $return["code"] = 9;
            $return["string"] = "Type was not correct";
            return $return;
        break;
    }

    // Save client-provided thumbnail inline (overrides any server-generated thumb)
    // Client generates thumbnails for: images, MP4 video, PDFs (via PDF.js)
    // A picture the client sent as the thumbnail, stored as it comes.
    $decodedThumb = in_array($type, ['image', 'pdf', 'audio', 'video']) ? ftThumbFromDataURL(isset($_REQUEST["thumb"]) ? $_REQUEST["thumb"] : null) : null;
    if ($decodedThumb !== null) {
        $thumbFilename = ftFreeResourceName(ftResourceBaseName($name, $cTime, true), "png");
        if ($thumbFilename !== null) {
            file_put_contents($conf["dir"]["data"]."/resources/".$thumbFilename, $decodedThumb);
            $newResource["thumb"] = $thumbFilename;
        }
    }

    $newResourceID = ftResourceIndexAdd($newResource);

    $return["status"] = "success";
    $return["code"] = 0;
    $return["string"] = "File saved.";
    $return["response"]["resource"] = $newResource;
    $return["response"]["resId"] = $newResourceID;
    return $return;
}

/**
 * @param $resourcesID
 * @param $thumb
 * @return mixed
 *
 * Returning Code:
 * 0       =   Success. In $return["response"] will the full object of the manipulated resource be returned.
 * 1       =   failed. User is not logged in or not activated.
 * 3       =   failed. Could not find or write to the resources folder
 * 4       =   failed. resourcesID or thumb are not transferred
 * 5       =   failed. No valid resourcesID
 * 6       =   failed. Not permitted. It's not your resource and you're not an admin!
 * 9       =   failed. The thumbnail is not a picture (PNG, JPEG, GIF, WebP).
 */
function fileUploadThumb($resourcesID,$thumb) {
    global $conf;

    if ($err = requireLogin()) return $err;

    if (!is_dir($conf["dir"]["data"]."/resources")) {
        $return["status"] = "fail";
        $return["code"] = 3;
        $return["string"] = "Could not find the resources folder";
        return $return;
    }

    if ((!$resourcesID) || (!$thumb) || ($thumb == "")) {
        $return["status"] = "fail";
        $return["code"] = 4;
        $return["string"] = "resourcesID or thumb are not transferred";
        return $return;
    }
    $file = new sharedFile($conf["dir"]["data"]."/resources/_index.json");
    $res = ftResourceIndexRead($file);
    $resource = isset($res->resources->{$resourcesID}) ? $res->resources->{$resourcesID} : null;
    if (!($resource instanceof stdClass)) {
        $return["status"] = "fail";
        $return["code"] = 5;
        $return["string"] = "No valid resourcesID";
        $return["response"] = $res;
        $file->close();
        return $return;
    }
    if (($resource->creatorId != $_SESSION["ohv"]["user"]["id"]) && ($_SESSION["ohv"]["user"]["role"] != "admin")) {
        $return["status"] = "fail";
        $return["code"] = 6;
        $return["string"] = "Not permitted. It's not your resource and you're not an admin!";
        $file->close();
        return $return;
    }
    // A picture as browsers make them from a canvas, and nothing else (as fileUpload() takes them).
    $data = ftThumbFromDataURL($thumb);
    if ($data === null) {
        $return["status"] = "fail";
        $return["code"] = 9;
        $return["string"] = "The thumbnail is not a picture";
        $file->close();
        return $return;
    }

    // Annotations and overlays keep a copy of their resource's thumb, so the new
    // picture goes into the file they name: the resource's own thumbnail file,
    // written over in place. Unless another resource names that file too (two
    // resources made in one second with one name used to get one file name):
    // then a file of its own, and the shared one stays as it is.
    $formerThumb = isset($resource->thumb) ? $resource->thumb : null;
    $formerPath  = is_string($formerThumb) ? ftResourceFilePath($formerThumb) : null;
    if ($formerPath !== null) {
        foreach ($res->resources as $otherID => $other) {
            if ((string)$otherID !== (string)$resourcesID && ($other instanceof stdClass)
                && ((isset($other->thumb) && $other->thumb === $formerThumb) || (isset($other->src) && $other->src === $formerThumb))) {
                $formerPath = null;
                break;
            }
        }
    }

    if ($formerPath !== null) {
        $thumbFilename = $formerThumb;
        $thumbPath     = $formerPath;
    } else {
        $thumbFilename = ftFreeResourceName(ftResourceBaseName(isset($resource->name) ? $resource->name : "", isset($resource->created) ? $resource->created : time(), true), "png");
        $thumbPath     = ($thumbFilename !== null) ? $conf["dir"]["data"]."/resources/".$thumbFilename : null;
    }
    if ($thumbPath === null || file_put_contents($thumbPath, $data) === false) {
        $return["status"] = "fail";
        $return["code"] = 3;
        $return["string"] = "Could not write to the resources folder";
        $file->close();
        return $return;
    }

    $resource->thumb = $thumbFilename;
    $file->writeClose(json_encode($res, $conf["settings"]["json_flags"]));

    $return["status"] = "success";
    $return["code"] = 0;
    $return["string"] = "thumb saved";
    $return["response"] = $resource;
    return $return;
}

/**
 * @param $resourcesID
 * @return mixed
 *
 * Returning Code:
 * 0       =   Success. Resource and its thumbnails have been deleted.
 * 1       =   failed. User is not logged in or is inactive
 * 2       =   failed. Could not find resources database (json)
 * 3       =   failed. resourcesID was not found. Missing or wrong ID
 * 4       =   failed. Not permitted. It's not your resource and you're not an admin!
 * 5       =   failed. Resource is in use. Check out $return["used"] for details: one entry per use,
 *             type an item's frametrail:type, "annotationsfile", "clip", "posterFrame" or "overviewMap"
 */
function fileDelete($resourcesID) {
    global $conf;
    if ($err = requireLogin()) return $err;

    if (!file_exists($conf["dir"]["data"]."/resources/_index.json")) {
        $return["status"] = "fail";
        $return["code"] = 2;
        $return["string"] = "Could not find resources database";
        return $return;
    }
    $file = new sharedFile($conf["dir"]["data"]."/resources/_index.json");
    $res = ftResourceIndexRead($file);
    $resource = isset($res->resources->{$resourcesID}) ? $res->resources->{$resourcesID} : null;
    if (!($resource instanceof stdClass)) {
        $return["status"] = "fail";
        $return["code"] = 3;
        $return["string"] = "No valid resourcesID";
        $file->close();
        return $return;
    }
    if (($resource->creatorId != $_SESSION["ohv"]["user"]["id"]) && ($_SESSION["ohv"]["user"]["role"] != "admin")) {
        $return["status"] = "fail";
        $return["code"] = 4;
        $return["string"] = "Not permitted. It's not your resource and you're not an admin!";
        $file->close();
        return $return;
    }


    // In use: items and clips that name its id, the map background and poster
    // frames that name its file (FrameTrailSerializer.resourceUses is the same rule).
    $resourceSrc = (isset($resource->src) && is_string($resource->src) && $resource->src !== "") ? $resource->src : null;
    $json = file_get_contents($conf["dir"]["data"]."/hypervideos/_index.json");
    $hv = json_decode($json,true);
    $usedcnt = 0;
    $used = array();
    foreach ($hv["hypervideos"] as $hvk=>$hvc) {
        $hvannotationJson = file_get_contents($conf["dir"]["data"]."/hypervideos/".$hvk."/annotations/_index.json");
        $hvannotationIndex = json_decode($hvannotationJson,true);
        foreach ($hvannotationIndex["annotationfiles"] as $hvak=>$hvac) {
            $hvannotationFileJson = file_get_contents($conf["dir"]["data"]."/hypervideos/".$hvk."/annotations/".$hvak.".json");
            $hvannotationFile = json_decode($hvannotationFileJson,true);
            foreach ($hvannotationFile as $hvannotationFileItem) {
                
                if ($hvannotationFileItem["body"]["frametrail:resourceId"] == $resourcesID) {
                    $usedcnt++;
                    $tmp = array();
                    $tmp["hypervideoId"] = $hvk;
                    $tmp["annotationfilesId"] = $hvak;
                    $tmp["annotationfilesName"] = $hvac["name"];
                    $tmp["type"] = "annotationsfile";
                    $tmp["owner"] = $hvac["owner"];
                    $tmp["ownerId"] = $hvac["ownerId"];
                    array_push($used, $tmp);
                }
                
            }
        }
        
        $hvJson = file_get_contents($conf["dir"]["data"]."/hypervideos/".$hvk."/hypervideo.json");
        $hvIndex = json_decode($hvJson,true);
        foreach ($hvIndex["contents"] as $hvcontentsKey=>$hvcontentsVal) {
            if ($hvcontentsVal["body"]["frametrail:resourceId"] == $resourcesID) {
                $usedcnt++;
                $tmp = array();
                $tmp["hypervideoId"] = $hvk;
                $tmp["type"] = $hvcontentsVal["frametrail:type"];
                $tmp["owner"] = $hvcontentsVal["creator"]["nickname"];
                $tmp["ownerId"] = $hvcontentsVal["creator"]["id"];
                array_push($used, $tmp);
            }
        }
        foreach ($hvIndex["clips"] as $hvclipsKey=>$hvclipsVal) {
            if ($hvclipsVal["resourceId"] == $resourcesID) {
                $usedcnt++;
                $tmp = array();
                $tmp["hypervideoId"] = $hvk;
                $tmp["type"] = "clip";
                $tmp["obj"] = $hvclipsVal;
                array_push($used, $tmp);
            }
        }

        // A poster frame names the resource's file, not its id.
        if ($resourceSrc !== null && isset($hvIndex["meta"]["posterFrame"]) && $hvIndex["meta"]["posterFrame"] === $resourceSrc) {
            $usedcnt++;
            array_push($used, array("hypervideoId" => $hvk, "type" => "posterFrame"));
        }

    }

    // The overview map's background names the resource's file too: in the
    // hypervideos index, or still in config.json where older versions kept it.
    if ($resourceSrc !== null) {
        $configJson = @file_get_contents($conf["dir"]["data"]."/config.json");
        $configData = $configJson ? json_decode($configJson, true) : null;
        if ((isset($hv["overviewMap"]["background"]) && $hv["overviewMap"]["background"] === $resourceSrc)
                || (isset($configData["overviewMap"]["background"]) && $configData["overviewMap"]["background"] === $resourceSrc)) {
            $usedcnt++;
            array_push($used, array("type" => "overviewMap"));
        }
    }

    
    if ($usedcnt > 0) {
        $return["status"] = "fail";
        $return["code"] = 5;
        $return["string"] = "Resource is used";
        $return["usedCount"] = $usedcnt;
        $return["used"] = $used;
        $file->close();
        return $return;
    }

    // Uploaded types own their src file; every type may own a thumb. Each name
    // goes through ftResourceFilePath(): a resource entry is data a user wrote,
    // and only a plain file directly inside resources/ may be deleted for it.
    $ownedFiles = array("thumb");
    if (isset($resource->type) && in_array($resource->type, array("video", "image", "pdf"), true)) {
        $ownedFiles[] = "src";
    }
    foreach ($ownedFiles as $field) {
        $path = isset($resource->{$field}) ? ftResourceFilePath($resource->{$field}) : null;
        if ($path !== null) {
            unlink($path);
        }
    }
    unset($res->resources->{$resourcesID});
    $file->writeClose(json_encode($res, $conf["settings"]["json_flags"]));
    //$file->close();
    $return["status"] = "success";
    $return["code"] = 0;
    $return["string"] = "Resource deleted";
    return $return;
}

/**
 * @param $resourcesID
 * @param $name
 * @param $licenseType
 * @param $licenseAttribution
 * @return mixed
 *
 * Returning Code:
 * 0       =   Success. Resource has been updated
 * 1       =   failed. Not logged in
 * 2       =   failed. Could not find resources database
 * 3       =   failed. No valid resourcesID
 * 4       =   failed. Not permitted
 */
function fileUpdate($resourcesID, $name, $licenseType, $licenseAttribution) {
    global $conf;
    if ($err = requireLogin()) return $err;

    if (!file_exists($conf["dir"]["data"]."/resources/_index.json")) {
        $return["status"] = "fail";
        $return["code"] = 2;
        $return["string"] = "Could not find resources database";
        return $return;
    }
    $file = new sharedFile($conf["dir"]["data"]."/resources/_index.json");
    $res = ftResourceIndexRead($file);
    $resource = isset($res->resources->{$resourcesID}) ? $res->resources->{$resourcesID} : null;
    if (!($resource instanceof stdClass)) {
        $return["status"] = "fail";
        $return["code"] = 3;
        $return["string"] = "No valid resourcesID";
        $file->close();
        return $return;
    }
    if (($resource->creatorId != $_SESSION["ohv"]["user"]["id"]) && ($_SESSION["ohv"]["user"]["role"] != "admin")) {
        $return["status"] = "fail";
        $return["code"] = 4;
        $return["string"] = "Not permitted. It's not your resource and you're not an admin!";
        $file->close();
        return $return;
    }

    $resource->name = $name;
    $resource->licenseType = $licenseType;
    $resource->licenseAttribution = $licenseAttribution;

    $file->writeClose(json_encode($res, $conf["settings"]["json_flags"]));
    $return["status"] = "success";
    $return["code"] = 0;
    $return["string"] = "Resource updated";
    $return["resource"] = $resource;
    return $return;
}

/**
 * @param $key
 * @param $condition
 * @param $values
 * @return mixed
 *
 * Returning Code:
 * 0       =   Success. Resources matching the filter have been found
 * 1       =   failed. Missing parameter
 */
function fileGetByFilter($key,$condition,$values) {
    global $conf;
    // On a public instance the resource index is a static file anyway. On a private one that file is gated, and this must not be the way around it.
    if (ftInstanceIsPrivate() && ($err = requireLogin())) return $err;
    if ((!$key) || (!$condition) || (!$values)) {
        $return["status"] = "fail";
        $return["code"] = 1;
        $return["string"] = "Parameter missing!";
        return $return;
    }
    // allow string as values param
    if (is_string($values)) {
        $values = array($values);
    }
    $json = file_get_contents($conf["dir"]["data"]."/resources/_index.json");
    $res = json_decode($json,true);
    $return["result"] = Array();
    $return["resultCount"] = 0;
    foreach ($res["resources"] as $k=>$v) {
        $map = array(
            "==" => in_array($v[$key],$values),
            "!=" => !in_array($v[$key],$values),
            "<=" => $v[$key] <= $values[0],
            ">=" => $v[$key] >= $values[0],
            "contains" => array_search($v[$key], $values) !== false
        );
        if ($map[$condition]) {
            $return["result"][$k] = $v;
            $return["resultCount"]++;
        }
    }
    $return["status"] = "success";
    $return["code"] = 0;
    $return["string"] = "see result";
    return $return;
}

/**
 * @param $url
 * @return mixed
 *
 * Returning Code:
 * 0       =   Success. URL info successfully retrieved
 * 1       =   failed: the user is not logged in, or the page could not be fetched (see resp["string"]).
 */
/**
 * Download an image from a URL and save it as a local thumbnail.
 * Uses the same generateThumbnail() pipeline as direct uploads.
 *
 * @param string $imageUrl     Full URL to the image
 * @param string $resourceName Resource display name (for filename generation)
 * @return array ['thumb' => localFilename] on success, ['error' => message] on failure
 */
function downloadAndCacheThumbnail($imageUrl, $resourceName) {
    global $conf;

    if (!extension_loaded('gd')) {
        return ['error' => 'GD library not available'];
    }

    if (empty($imageUrl) || !filter_var($imageUrl, FILTER_VALIDATE_URL)) {
        return ['error' => 'Invalid image URL'];
    }

    // Public http(s) addresses only, checked on every redirect hop.
    $fetched = ftFetchPublicUrl($imageUrl, 15, 10 * 1024 * 1024);
    $httpCode = $fetched === null ? 0 : $fetched['status'];

    if ($fetched === null || $httpCode !== 200) {
        return ['error' => 'Failed to download image (HTTP ' . $httpCode . ')'];
    }
    $imageData = $fetched['body'];

    $tempPath = tempnam(sys_get_temp_dir(), 'ft_thumb_');
    file_put_contents($tempPath, $imageData);

    $imageInfo = @getimagesize($tempPath);
    if (!$imageInfo || !in_array($imageInfo['mime'], ['image/jpeg', 'image/png', 'image/gif', 'image/webp'])) {
        unlink($tempPath);
        return ['error' => 'Not a valid image'];
    }

    if ($imageInfo[0] < 32 || $imageInfo[1] < 32) {
        unlink($tempPath);
        return ['error' => 'Image too small'];
    }

    $thumbFilename = ftFreeResourceName(ftResourceBaseName($resourceName, time(), true), "png");
    if ($thumbFilename === null) {
        unlink($tempPath);
        return ['error' => 'Could not write to the resources folder'];
    }
    $thumbPath = $conf["dir"]["data"] . "/resources/" . $thumbFilename;

    $result = generateThumbnail($tempPath, $thumbPath);
    unlink($tempPath);

    if (isset($result['error'])) {
        @unlink($thumbPath);
        return ['error' => 'Thumbnail generation failed: ' . $result['error']];
    }

    error_log('FrameTrail: Cached URL thumbnail locally: ' . $thumbFilename);
    return ['thumb' => $thumbFilename];
}


function fileGetUrlInfo($url) {

    // For signed-in users only (the dialog that adds a resource asks): this
    // makes the server fetch an address somebody names. Without a login anyone
    // could use the instance to make requests in its name.
    if ($err = requireLogin()) return $err;

    // The fetch can take seconds: let this session's other requests (the
    // heartbeat, a save) go on meanwhile.
    if (session_status() === PHP_SESSION_ACTIVE) {
        session_write_close();
    }

    // One request for both the page and its framing headers, made only to a
    // public http(s) address (ftFetchPublicUrl() via OpenGraph::fetch).
    // Header names arrive lowercased.
    $siteInfo = OpenGraph::fetch($url);
    $headers = isset($siteInfo["headers"]) ? $siteInfo["headers"] : array();

    $embedForbidden = false;

    if (isset($headers["x-frame-options"])) {
        $xfo = is_array($headers["x-frame-options"]) ? end($headers["x-frame-options"]) : $headers["x-frame-options"];
        $xfo = strtolower((string)$xfo);
        if ($xfo === 'sameorigin' || $xfo === 'deny') {
            $embedForbidden = true;
        }
    }

    if (!$embedForbidden && isset($headers["content-security-policy"])) {
        $csp = is_array($headers["content-security-policy"]) ? implode(' ', $headers["content-security-policy"]) : $headers["content-security-policy"];
        // If frame-ancestors is present and not set to *, embedding is restricted to specific origins
        if (preg_match('/frame-ancestors\s+([^;]+)/i', $csp, $m) && trim($m[1]) !== '*') {
            $embedForbidden = true;
        }
    }

    if ($embedForbidden || $siteInfo["status"] == "error") {
        $return["embed"] = "forbidden";
    } else {
        $return["embed"] = "allowed";
    }

    if ($siteInfo["status"] == "error") {
        $return["status"] = "error";
        $return["code"] = 1;
        $return["string"] = $siteInfo["string"];
        $return["urlInfo"] = false;
        return $return;
    } else {

        // No result: a page without any meta tags
        $page = $siteInfo["result"] ? $siteInfo["result"] : null;

        $return["status"] = "success";
        $return["code"] = 0;
        $return["string"] = "URL Info successfully retrieved";
        $return["urlInfo"] = Array();
        $return["urlInfo"]["title"] = $page ? $page->title : null;
        $return["urlInfo"]["image"] = $page ? ftResolveUrl($siteInfo["url"], $page->image) : null;
        $return["urlInfo"]["description"] = $page ? $page->description : null;
        $return["urlInfo"]["siteName"] = $page ? ftCleanSiteName(isset($page->site_name) ? $page->site_name : $page->applicationName()) : null;
        // The site's icon only for a page that may not be framed: only such a page is added as a URL preview,
        // whose card shows it (a page that may be framed is added as a webpage, which shows the page itself)
        $return["urlInfo"]["icon"] = ($page && $embedForbidden) ? ftSiteIcon($siteInfo["url"], $page->icons()) : null;
        return $return;
    }
}


/**
 * A site's name as a card shows it: text (no tags, one line), at most 100
 * characters; null for anything else.
 *
 * @param mixed $value
 * @return string|null
 */
function ftCleanSiteName($value) {

    if (!is_string($value)) {
        return null;
    }
    $name = trim(preg_replace('/\s+/u', ' ', strip_tags(html_entity_decode($value, ENT_QUOTES | ENT_HTML5, 'UTF-8'))));
    if ($name === '') {
        return null;
    }
    return function_exists('mb_substr') ? mb_substr($name, 0, 100, 'UTF-8') : substr($name, 0, 100);

}


/**
 * A site's icon as a PNG data URL of at most 64 × 64 pixels, made from the
 * icons a page names (the largest apple-touch-icon first, then the largest
 * icon), else from /favicon.ico. Stored with the resource, so a card never
 * asks the site for it: viewers make no request to the site. Null when no
 * icon could be read (SVG icons are not drawn).
 *
 * @param string $pageUrl  the page's URL after redirects
 * @param array  $icons    OpenGraph::icons()
 * @return string|null
 */
function ftSiteIcon($pageUrl, $icons) {

    if (!extension_loaded('gd') || !is_string($pageUrl)) {
        return null;
    }

    $candidates = array();
    foreach ((array)$icons as $index => $icon) {
        if ($icon['type'] === 'image/svg+xml' || preg_match('/\.svg(\?|#|$)/i', $icon['href']) || $icon['sizes'] === 'any') {
            continue;
        }
        $url = ftResolveUrl($pageUrl, $icon['href']);
        if ($url === null) {
            continue;
        }
        $size = 0;
        if (preg_match_all('/(\d+)x(\d+)/', $icon['sizes'], $sizes)) {
            $size = max(array_map('intval', $sizes[1]));
        }
        // apple-touch-icons are 180px when they say nothing; plain icons are taken as 16px
        if ($size === 0) {
            $size = ($icon['rel'] === 'apple-touch-icon') ? 180 : 16;
        }
        $candidates[] = array('url' => $url, 'size' => $size, 'order' => $index);
    }
    // The smallest at least 64px wide, else the largest; in doubt the page's order
    usort($candidates, function($a, $b) {
        $aFits = $a['size'] >= 64;
        $bFits = $b['size'] >= 64;
        if ($aFits !== $bFits) return $aFits ? -1 : 1;
        if ($a['size'] !== $b['size']) return $aFits ? $a['size'] - $b['size'] : $b['size'] - $a['size'];
        return $a['order'] - $b['order'];
    });

    $urls = array_map(function($candidate) { return $candidate['url']; }, array_slice($candidates, 0, 2));
    $favicon = ftResolveUrl($pageUrl, '/favicon.ico');
    if ($favicon !== null && !in_array($favicon, $urls, true)) {
        $urls[] = $favicon;
    }

    foreach ($urls as $url) {
        $fetched = ftFetchPublic($url, array("timeout" => 5, "maxBytes" => 256 * 1024, "accept" => "image/*"));
        if ($fetched["error"] !== null || $fetched["status"] !== 200 || !is_string($fetched["body"])) {
            continue;
        }
        $dataURL = ftSiteIconFromBytes($fetched["body"]);
        if ($dataURL !== null) {
            return $dataURL;
        }
    }

    return null;

}


/**
 * An icon's bytes (PNG, JPEG, GIF, WebP, BMP or ICO) as a PNG data URL of at
 * most 64 × 64 pixels, keeping its transparency; null when it cannot be read,
 * is smaller than 16 pixels or comes out larger than 16 KB.
 *
 * @param string $bytes
 * @return string|null
 */
function ftSiteIconFromBytes($bytes) {

    $image = null;
    if (substr($bytes, 0, 4) === "\x00\x00\x01\x00") {
        $image = ftIcoImage($bytes);
    } else {
        $image = @imagecreatefromstring($bytes);
    }
    if (!$image) {
        return null;
    }

    $width  = imagesx($image);
    $height = imagesy($image);
    if ($width < 16 || $height < 16) {
        imagedestroy($image);
        return null;
    }

    $scale  = min(1, 64 / max($width, $height));
    $outW   = max(1, (int)round($width * $scale));
    $outH   = max(1, (int)round($height * $scale));
    $out    = imagecreatetruecolor($outW, $outH);
    imagealphablending($out, false);
    imagesavealpha($out, true);
    imagefill($out, 0, 0, imagecolorallocatealpha($out, 0, 0, 0, 127));
    imagecopyresampled($out, $image, 0, 0, 0, 0, $outW, $outH, $width, $height);
    imagedestroy($image);

    ob_start();
    imagepng($out, null, 9);
    $png = ob_get_clean();
    imagedestroy($out);

    if (!is_string($png) || $png === '' || strlen($png) > 16384) {
        return null;
    }
    return 'data:image/png;base64,' . base64_encode($png);

}


/**
 * The largest picture of an ICO file: an embedded PNG, or a 32-bit bitmap
 * (the kinds favicons are made of today). Null for anything else.
 *
 * @param string $bytes
 * @return resource|GdImage|null
 */
function ftIcoImage($bytes) {

    $length = strlen($bytes);
    if ($length < 6) return null;
    $count = unpack('v', substr($bytes, 4, 2))[1];
    if ($count < 1 || $count > 64 || $length < 6 + 16 * $count) return null;

    $best = null;
    for ($i = 0; $i < $count; $i++) {
        $entry = unpack('Cwidth/Cheight/Ccolors/Creserved/vplanes/vbpp/Vsize/Voffset', substr($bytes, 6 + 16 * $i, 16));
        $size  = ($entry['width'] === 0) ? 256 : $entry['width'];
        if ($entry['offset'] + $entry['size'] > $length || $entry['size'] < 40) continue;
        if ($best === null || $size > $best['px']) {
            $best = array('px' => $size, 'offset' => $entry['offset'], 'size' => $entry['size']);
        }
    }
    if ($best === null) return null;

    $data = substr($bytes, $best['offset'], $best['size']);

    if (substr($data, 0, 8) === "\x89PNG\r\n\x1a\n") {
        $image = @imagecreatefromstring($data);
        return $image ? $image : null;
    }

    // A bitmap: its header, then the pixels bottom up (the height counts the mask below them too)
    $header = unpack('VheaderSize/lwidth/lheight/vplanes/vbpp/Vcompression', substr($data, 0, 20));
    $width  = $header['width'];
    $height = intdiv(abs($header['height']), 2);
    if ($header['bpp'] !== 32 || $header['compression'] !== 0 || $width < 1 || $width > 256 || $height < 1 || $height > 256) {
        return null;
    }
    $pixels = $header['headerSize'];
    if (strlen($data) < $pixels + $width * $height * 4) return null;

    $image = imagecreatetruecolor($width, $height);
    imagealphablending($image, false);
    imagesavealpha($image, true);
    for ($y = 0; $y < $height; $y++) {
        $row = $pixels + ($height - 1 - $y) * $width * 4;
        for ($x = 0; $x < $width; $x++) {
            $p = $row + $x * 4;
            $alpha = 127 - (ord($data[$p + 3]) >> 1);
            imagesetpixel($image, $x, $y, imagecolorallocatealpha($image, ord($data[$p + 2]), ord($data[$p + 1]), ord($data[$p]), $alpha));
        }
    }
    return $image;

}


/**
 * A site icon as stored with a URL preview: a PNG data URL of at most 64 ×
 * 64 pixels and 16 KB that is a picture. What a client sends back is checked
 * again; null for anything else.
 *
 * @param mixed $value
 * @return string|null
 */
function ftValidSiteIcon($value) {

    if (!is_string($value) || strlen($value) > 22000 || !preg_match('#^data:image/png;base64,([A-Za-z0-9+/]+=*)$#', $value, $match)) {
        return null;
    }
    $bytes = base64_decode($match[1], true);
    if ($bytes === false || strlen($bytes) > 16384) {
        return null;
    }
    $info = @getimagesizefromstring($bytes);
    if (!$info || $info[2] !== IMAGETYPE_PNG || $info[0] < 1 || $info[1] < 1 || $info[0] > 64 || $info[1] > 64) {
        return null;
    }
    return $value;

}


/**
 * The upload limit as a status response, for callers that check
 * $response["maxuploadbytes"].
 *
 * @return array
 */
function fileGetMaxUploadSize() {

    $return["maxuploadbytes"] = ftUploadLimitBytes();
    $return["status"] = "success";
    $return["code"] = 0;
    $return["string"] = "Max Upload Bytes received";
    return $return;

}

/**
 * The largest upload PHP accepts, in bytes: the smaller of upload_max_filesize
 * and post_max_size. A value of 0 sets no limit and is left out, so the result
 * is 0 only when neither setting limits uploads.
 *
 * @return int
 */
function ftUploadLimitBytes() {

    $limits = array_filter(array(
        ftIniBytes(ini_get("upload_max_filesize")),
        ftIniBytes(ini_get("post_max_size"))
    ), function($bytes) { return $bytes > 0; });

    return $limits ? min($limits) : 0;

}

/**
 * A php.ini size such as "400M", "64k" or "1048576", in bytes. PHP knows the
 * suffixes K, M and G; anything it cannot read counts as 0.
 *
 * @param string $value
 * @return int
 */
function ftIniBytes($value) {

    if (!preg_match('/^\s*(\d+)\s*([kmg]?)/i', (string)$value, $match)) {
        return 0;
    }

    $exponent = array("" => 0, "k" => 1, "m" => 2, "g" => 3);

    return (int)$match[1] * pow(1024, $exponent[strtolower($match[2])]);

}

/**
 * Get server capabilities: max upload size and FFmpeg availability.
 * FFmpeg is auto-detected at runtime — no config flag needed.
 *
 * @return array Capabilities response
 */
function fileGetCapabilities() {
    $return["status"] = "success";
    $return["code"] = 0;
    $return["string"] = "Capabilities retrieved";
    $return["maxUploadBytes"] = ftUploadLimitBytes();
    $return["ffmpegAvailable"] = (detectFFmpegPath() !== null);
    return $return;
}

/**
 * @param $configstring
 * @return mixed
 *
 * Returning Code:
 * 0    =   Success. Config file saved.
 * 1    =   failed. User is not logged in or is inactive or not admin (see resp["string"])
 * 2    =   failed. Config file not found or not writable
 * 3    =   failed. Config string must be > 3 characters, and a JSON object
 * 7    =   failed. Config was changed by someone else since baseVersion
 * 8    =   failed. Settings are managed by the platform hosting this instance (externalsettings.php)
 *
 */
function updateConfigFile($configstring, $baseVersion = null) {

    global $conf;
    if ($err = requireLogin("admin")) return $err;

    // The platform owns the settings: nothing inside the instance writes them.
    if (ftExternalSettingsEnabled()) return ftExternalSettingsRefusal();

    if (!is_writable($conf["dir"]["data"]."/config.json")) {
        $return["status"] = "fail";
        $return["code"] = 2;
        $return["string"] = "Config file (config.json) not writable.";
        return $return;
    }

    if ((strlen($_REQUEST["src"]) <3)) {
        $return["status"] = "fail";
        $return["code"] = 3;
        $return["string"] = "Config string length must be > 3 characters.";
        return $return;
    }

    // Anything that does not decode to an object is refused before the file is
    // touched. It used to decode to null and be written back as a config
    // holding nothing but a timestamp — externalAuth and every setting gone.
    // Decoded as objects, so that {} (an extension's settings) stays {}.
    $src = json_decode($configstring);
    if (!($src instanceof stdClass)) {
        $return["status"] = "fail";
        $return["code"] = 3;
        $return["string"] = "Config must be a JSON object.";
        return $return;
    }

    $file = new sharedFile($conf["dir"]["data"]."/config.json");

    // Compare-and-swap against the lastchanged we stamped on the previous write.
    // Without this, two admins in the settings dialog silently erase each other.
    $current = json_decode($file->read());
    if ($baseVersion !== null && $baseVersion !== ""
        && isset($current->lastchanged) && $current->lastchanged != $baseVersion) {
        $file->close();
        $return["status"]   = "fail";
        $return["code"]     = 7;
        $return["string"]   = "Config was changed by someone else.";
        $return["response"] = array("lastchanged" => $current->lastchanged);
        return $return;
    }

    // The integrator's keys are the file's, not the request's: whatever arrived
    // is replaced by what is on disk, and dropped if the disk has none. So a
    // settings save — or a crafted request — can neither remove external
    // authentication nor switch on external settings.
    foreach (ftReservedConfigKeys() as $reservedKey) {
        if (($current instanceof stdClass) && property_exists($current, $reservedKey)) {
            $src->{$reservedKey} = $current->{$reservedKey};
        } else {
            unset($src->{$reservedKey});
        }
    }

    $src->lastchanged = round(microtime(true) * 1000);
    $jsonsrc = json_encode($src,$conf["settings"]["json_flags"]);
    $file->writeClose($jsonsrc);

    // Keep the _data/.htaccess privacy gate in sync with the saved
    // config.alwaysForceLogin value (writes/removes the serve.php rewrite).
    ftSyncPrivacyRules();

    // Name the actual writer so a stale collaborator is told who changed it.
    include_once("collaboration.php");
    collabRecordWrite("settings", "global",
                      $_SESSION["ohv"]["user"]["id"], $_SESSION["ohv"]["user"]["name"]);

    clearstatcache(true, $conf["dir"]["data"]."/config.json");

    $return["status"] = "success";
    $return["code"] = 0;
    $return["string"] = "Config successfully saved.";
    // lastchanged is the compare-and-swap token for config.json itself;
    // version is the mtime the collaboration poll compares against.
    $return["response"] = array(
        "lastchanged" => $src->lastchanged,
        "version"     => @filemtime($conf["dir"]["data"]."/config.json")
    );
    return $return;
}

/**
 * @param $cssstring
 * @return mixed
 *
 * Returning Code:
 * 0    =   Success. CSS file saved.
 * 1    =   failed. User is not logged in or is inactive or not admin (see resp["string"])
 * 2    =   failed. CSS file not found or not writable
 * 7    =   failed. Global CSS was changed by someone else since baseVersion
 * 8    =   failed. Settings are managed by the platform hosting this instance (externalsettings.php)
 *
 */
function updateCSSFile($cssstring, $baseVersion = null) {

    global $conf;
    if ($err = requireLogin("admin")) return $err;

    // custom.css is a setting like any other once the platform owns them.
    if (ftExternalSettingsEnabled()) return ftExternalSettingsRefusal();

    if (!is_writable($conf["dir"]["data"]."/custom.css")) {
        $return["status"] = "fail";
        $return["code"] = 2;
        $return["string"] = "CSS file (custom.css) not writable.";
        return $return;
    }

    $file = new sharedFile($conf["dir"]["data"]."/custom.css");

    // Plain CSS carries no version field, so its content is the token: a hash
    // of it. The modification time used to be, which has a resolution of one
    // second — two writes within it compared equal, and the second went over
    // the first unseen.
    $currentVersion = ftCSSVersion($conf["dir"]["data"]."/custom.css");

    if ($baseVersion !== null && $baseVersion !== "" && $currentVersion != $baseVersion) {
        $file->close();
        $return["status"]   = "fail";
        $return["code"]     = 7;
        $return["string"]   = "Global CSS was changed by someone else.";
        $return["response"] = array("lastchanged" => $currentVersion);
        return $return;
    }

    $file->writeClose($cssstring);

    clearstatcache(true, $conf["dir"]["data"]."/custom.css");

    include_once("collaboration.php");
    collabRecordWrite("settings", "global",
                      $_SESSION["ohv"]["user"]["id"], $_SESSION["ohv"]["user"]["name"]);

    // lastchanged: the compare-and-swap token of the next write; version: the
    // modification time, as the settings collaboration scope counts versions.
    $return["status"] = "success";
    $return["code"] = 0;
    $return["string"] = "CSS file successfully saved.";
    $return["response"] = array(
        "lastchanged" => ftCSSVersion($conf["dir"]["data"]."/custom.css"),
        "version"     => filemtime($conf["dir"]["data"]."/custom.css")
    );
    return $return;
}

/**
 * I am the compare-and-swap token of custom.css: a hash of its content (0 when
 * there is no file).
 *
 * @param String $path
 * @return String|Integer
 */
function ftCSSVersion($path) {
    clearstatcache(true, $path);
    $hash = @sha1_file($path);
    return ($hash === false) ? 0 : $hash;
}

/**
 * The compare-and-swap tokens for the two files the settings dialog writes.
 *
 * config.json carries its own lastchanged, so a client that loaded it already
 * holds that token. Plain CSS has nowhere to carry one, which used to leave
 * the first save of every session unguarded — long enough for one admin to
 * silently overwrite another's stylesheet. Asking for the token up front
 * closes that window.
 *
 * @return mixed
 *
 * Returning Code:
 * 0    =   Success. In $return["response"]: { config, css }.
 * 1    =   failed. User is not logged in or is inactive.
 *
 */
function getConfigVersions() {

    global $conf;
    if ($err = requireLogin()) return $err;

    clearstatcache();

    $configPath = $conf["dir"]["data"]."/config.json";
    $cssPath    = $conf["dir"]["data"]."/custom.css";

    $current = json_decode(@file_get_contents($configPath), true);

    $return["status"] = "success";
    $return["code"] = 0;
    $return["string"] = "Config versions read.";
    $return["response"] = array(
        "config" => isset($current["lastchanged"]) ? $current["lastchanged"] : null,
        "css"    => ftCSSVersion($cssPath)
    );
    return $return;
}

/**
 * Optimize an uploaded image
 * - Resize if larger than maxWidth
 * - Compress to specified quality
 * - Preserve format (JPEG, PNG, GIF)
 *
 * @param string $sourcePath Path to source image
 * @param string $destPath Path to save optimized image
 * @param int $maxWidth Maximum width (default 1920)
 * @param int $quality JPEG quality 0-100 (default 85), PNG compression 0-9 (default 6)
 * @return array Success/error response
 */
function optimizeImage($sourcePath, $destPath, $maxWidth = 1920, $quality = 85) {
    global $conf;

    // Check if GD library is available
    if (!function_exists('imagecreatefromjpeg')) {
        error_log('FrameTrail: GD library not available for image optimization');
        return ['error' => 'GD library not available'];
    }

    // Get image info
    $imageInfo = @getimagesize($sourcePath);
    if (!$imageInfo) {
        return ['error' => 'Invalid image file'];
    }

    $sourceImage = null;
    $imageType = $imageInfo['mime'];

    // Load source image based on type
    switch ($imageType) {
        case 'image/jpeg':
            $sourceImage = @imagecreatefromjpeg($sourcePath);
            break;
        case 'image/png':
            $sourceImage = @imagecreatefrompng($sourcePath);
            break;
        case 'image/gif':
            // Don't process GIFs - they may be animated
            // Just copy the original file
            copy($sourcePath, $destPath);
            return ['success' => true, 'resized' => false, 'preserved' => 'GIF (may be animated)'];
        default:
            return ['error' => 'Unsupported image type: ' . $imageType];
    }

    if (!$sourceImage) {
        return ['error' => 'Failed to load image'];
    }

    $width = imagesx($sourceImage);
    $height = imagesy($sourceImage);

    // Calculate new dimensions if resizing needed
    if ($width > $maxWidth) {
        $newWidth = $maxWidth;
        $newHeight = (int)(($height / $width) * $newWidth);

        // Create new image with calculated dimensions
        $destImage = imagecreatetruecolor($newWidth, $newHeight);

        // Preserve transparency for PNG
        if ($imageType === 'image/png') {
            imagealphablending($destImage, false);
            imagesavealpha($destImage, true);
            $transparent = imagecolorallocatealpha($destImage, 0, 0, 0, 127);
            imagefill($destImage, 0, 0, $transparent);
        }

        // Resample image
        imagecopyresampled($destImage, $sourceImage, 0, 0, 0, 0, $newWidth, $newHeight, $width, $height);

        // Save in original format
        $saved = false;
        if ($imageType === 'image/jpeg') {
            $saved = imagejpeg($destImage, $destPath, $quality);
        } else if ($imageType === 'image/png') {
            // PNG compression level 0-9 (9 = maximum compression)
            $pngCompression = 6;
            $saved = imagepng($destImage, $destPath, $pngCompression);
        }

        imagedestroy($destImage);
        imagedestroy($sourceImage);

        if ($saved) {
            return ['success' => true, 'resized' => true, 'originalSize' => [$width, $height], 'newSize' => [$newWidth, $newHeight]];
        } else {
            return ['error' => 'Failed to save optimized image'];
        }
    } else {
        // Image is already small enough, just optimize compression
        $saved = false;
        if ($imageType === 'image/jpeg') {
            // Re-save JPEG with specified quality
            $saved = imagejpeg($sourceImage, $destPath, $quality);
        } else if ($imageType === 'image/png') {
            // Re-save PNG with compression
            $pngCompression = 6;
            $saved = imagepng($sourceImage, $destPath, $pngCompression);
        }

        imagedestroy($sourceImage);

        if ($saved) {
            return ['success' => true, 'resized' => false];
        } else {
            return ['error' => 'Failed to save optimized image'];
        }
    }
}

/**
 * Generate thumbnail for an image
 * - Scales to max 600px wide, height auto (maintains aspect ratio)
 * - Saves as PNG to preserve transparency
 *
 * @param string $sourcePath Path to source image
 * @param string $thumbPath Path to save thumbnail
 * @return array Success/error response
 */
function generateThumbnail($sourcePath, $thumbPath) {
    global $conf;

    // Check if GD library is available
    if (!function_exists('imagecreatefromjpeg')) {
        error_log('FrameTrail: GD library not available for thumbnail generation');
        return ['error' => 'GD library not available'];
    }

    // Get image info
    $imageInfo = @getimagesize($sourcePath);
    if (!$imageInfo) {
        return ['error' => 'Invalid image file'];
    }

    $sourceImage = null;
    $imageType = $imageInfo['mime'];

    // Load source image based on type
    switch ($imageType) {
        case 'image/jpeg':
            $sourceImage = @imagecreatefromjpeg($sourcePath);
            break;
        case 'image/png':
            $sourceImage = @imagecreatefrompng($sourcePath);
            break;
        case 'image/gif':
            $sourceImage = @imagecreatefromgif($sourcePath);
            break;
        default:
            return ['error' => 'Unsupported image type: ' . $imageType];
    }

    if (!$sourceImage) {
        return ['error' => 'Failed to load image'];
    }

    $sourceWidth = imagesx($sourceImage);
    $sourceHeight = imagesy($sourceImage);

    // Scale to max 600px wide, height auto (maintains aspect ratio)
    $maxWidth = 600;
    $newWidth = min($sourceWidth, $maxWidth);
    $newHeight = (int)($sourceHeight * ($newWidth / $sourceWidth));

    // Create thumbnail canvas
    $thumbImage = imagecreatetruecolor($newWidth, $newHeight);

    // Preserve transparency
    imagealphablending($thumbImage, false);
    imagesavealpha($thumbImage, true);
    $transparent = imagecolorallocatealpha($thumbImage, 0, 0, 0, 127);
    imagefill($thumbImage, 0, 0, $transparent);

    // Resample image to thumbnail size
    imagecopyresampled($thumbImage, $sourceImage, 0, 0, 0, 0, $newWidth, $newHeight, $sourceWidth, $sourceHeight);

    // Save as PNG (preserves transparency)
    $saved = imagepng($thumbImage, $thumbPath, 6);

    imagedestroy($thumbImage);
    imagedestroy($sourceImage);

    if ($saved) {
        return ['success' => true, 'thumbSize' => [$newWidth, $newHeight]];
    } else {
        return ['error' => 'Failed to save thumbnail'];
    }
}

/**
 * How FFmpeg is told to read an uploaded file, before every -i: from the file
 * and nothing else. A media file can name other sources (a playlist's
 * segments, a "concat" script, an address to fetch), and FFmpeg follows them
 * through its protocols: http, other files via "subfile" or "concat", pipes.
 * With the whitelist it opens local files only; a playlist (HLS) is refused,
 * as it needs more than that. -nostdin: it never waits for a key.
 */
define("FT_FFMPEG_INPUT", "-nostdin -protocol_whitelist file");

/**
 * Generate video thumbnail using FFmpeg
 * Extracts a frame at 50% of video duration (like client-side generation)
 *
 * @param string $videoPath Path to video file
 * @param string $thumbPath Path for output thumbnail
 * @return array Success/error response
 */
function generateVideoThumbnail($videoPath, $thumbPath) {
    $ffmpegPath = detectFFmpegPath();

    if (!$ffmpegPath) {
        return ['error' => 'FFmpeg not available for thumbnail generation'];
    }

    // First, get video duration using ffprobe or ffmpeg
    $durationCommand = sprintf(
        '%s ' . FT_FFMPEG_INPUT . ' -i %s 2>&1 | grep "Duration"',
        escapeshellcmd($ffmpegPath),
        escapeshellarg($videoPath)
    );

    exec($durationCommand, $durationOutput, $returnCode);

    // Parse duration from output like: "Duration: 00:01:30.45"
    $timeOffset = 2.0; // Default fallback
    if (!empty($durationOutput) && preg_match('/Duration: (\d{2}):(\d{2}):(\d{2}\.\d{2})/', $durationOutput[0], $matches)) {
        $hours = (int)$matches[1];
        $minutes = (int)$matches[2];
        $seconds = (float)$matches[3];
        $totalSeconds = ($hours * 3600) + ($minutes * 60) + $seconds;

        // Extract frame at 50% of video duration
        $timeOffset = $totalSeconds / 2.0;
        error_log('FrameTrail: Video duration: ' . $totalSeconds . 's, extracting thumbnail at ' . $timeOffset . 's (50%)');
    }

    // Extract a single frame from the video at 50% duration
    // -ss: seek to time position
    // -i: input file
    // -vframes 1: extract only 1 frame
    // -vf scale: scale to max 600px width, height auto (maintains aspect ratio)
    // Client-side draws video on canvas maintaining aspect ratio, no black bars
    $command = sprintf(
        '%s ' . FT_FFMPEG_INPUT . ' -ss %F -i %s -vframes 1 -vf "scale=\'min(600,iw)\':-2" -y %s 2>&1',
        escapeshellcmd($ffmpegPath),
        $timeOffset,
        escapeshellarg($videoPath),
        escapeshellarg($thumbPath)
    );

    error_log('FrameTrail: Generating video thumbnail: ' . $command);

    exec($command, $output, $returnCode);

    // Not empty: the caller may have reserved the name with an empty file
    clearstatcache(true, $thumbPath);
    if ($returnCode === 0 && file_exists($thumbPath) && filesize($thumbPath) > 0) {
        error_log('FrameTrail: Video thumbnail generated successfully');
        return ['success' => true, 'path' => $thumbPath];
    } else {
        $errorMsg = 'Thumbnail generation failed: ' . implode("\n", $output);
        error_log('FrameTrail: ' . $errorMsg);
        return ['error' => $errorMsg];
    }
}

/**
 * Generate a scrub preview sprite sheet next to the video file.
 *
 * Convention (shared with the client-side scrub preview in HypervideoController):
 * 25 frames sampled evenly across the video, tiled 5x5, each tile 320x180
 * (letterboxed), saved as {videoBasename}_scrub.jpg. The sprite is NOT a
 * resource entry — the client probes for the file by naming convention and
 * degrades gracefully when it does not exist.
 *
 * Only the grid (5x5, 25 frames) is part of the contract — the client addresses
 * tiles by percentage, so sheets written at the earlier 160x90 tile size keep
 * working and simply stay softer. There is no regeneration path for videos that
 * were already uploaded; re-uploading produces the newer sheet.
 *
 * Because the frame count is fixed, the sheet's size does not grow with the
 * video's length: 1600x900 at -q:v 5 is ~124KB for any duration (the previous
 * 800x450 was ~46KB). -q:v is the knob if that ever matters (7 ~ 106KB, 9 ~ 92KB).
 *
 * @param string $videoPath
 * @return array Success/error response
 */
function generateScrubSprite($videoPath) {
    $ffmpegPath = detectFFmpegPath();

    if (!$ffmpegPath) {
        return ['error' => 'FFmpeg not available for scrub sprite generation'];
    }

    $durationCommand = sprintf(
        '%s ' . FT_FFMPEG_INPUT . ' -i %s 2>&1 | grep "Duration"',
        escapeshellcmd($ffmpegPath),
        escapeshellarg($videoPath)
    );
    exec($durationCommand, $durationOutput, $returnCode);

    $totalSeconds = 0;
    if (!empty($durationOutput) && preg_match('/Duration: (\d{2}):(\d{2}):(\d{2}\.\d{2})/', $durationOutput[0], $matches)) {
        $totalSeconds = ((int)$matches[1] * 3600) + ((int)$matches[2] * 60) + (float)$matches[3];
    }
    if ($totalSeconds <= 0) {
        return ['error' => 'Could not determine video duration for scrub sprite'];
    }

    $tiles = 25;
    $fps = $tiles / $totalSeconds;
    $spritePath = preg_replace('/\.[^.]+$/', '', $videoPath) . '_scrub.jpg';

    $command = sprintf(
        '%s ' . FT_FFMPEG_INPUT . ' -y -i %s -vf "fps=%F,scale=320:180:force_original_aspect_ratio=decrease,pad=320:180:(ow-iw)/2:(oh-ih)/2,tile=5x5" -frames:v 1 -update 1 -q:v 5 %s 2>&1',
        escapeshellcmd($ffmpegPath),
        escapeshellarg($videoPath),
        $fps,
        escapeshellarg($spritePath)
    );

    exec($command, $output, $returnCode);

    if ($returnCode === 0 && file_exists($spritePath)) {
        error_log('FrameTrail: Scrub sprite generated: '.$spritePath);
        return ['success' => true, 'path' => $spritePath];
    }

    $errorMsg = 'Scrub sprite generation failed: ' . implode("\n", $output);
    error_log('FrameTrail: ' . $errorMsg);
    return ['error' => $errorMsg];
}

/**
 * Validate file size against upload limits
 *
 * @param int $fileSize File size in bytes
 * @return array Valid/error response
 */
function validateFileSize($fileSize) {
    $maxUploadSize = fileGetMaxUploadSize();

    // 0: PHP sets no limit (ftUploadLimitBytes())
    if ($maxUploadSize['maxuploadbytes'] > 0 && $fileSize > $maxUploadSize['maxuploadbytes']) {
        return [
            'valid' => false,
            'error' => 'File size (' . formatBytes($fileSize) . ') exceeds maximum upload size (' . formatBytes($maxUploadSize['maxuploadbytes']) . ')'
        ];
    }

    return ['valid' => true];
}

/**
 * Format bytes to human-readable format
 *
 * @param int $bytes
 * @param int $precision
 * @return string
 */
function formatBytes($bytes, $precision = 2) {
    $units = ['B', 'KB', 'MB', 'GB', 'TB'];

    $bytes = max($bytes, 0);
    $pow = floor(($bytes ? log($bytes) : 0) / log(1024));
    $pow = min($pow, count($units) - 1);

    $bytes /= pow(1024, $pow);

    return round($bytes, $precision) . ' ' . $units[$pow];
}

/**
 * Detect FFmpeg installation on server
 *
 * @return string|null FFmpeg path if found, null otherwise
 */
function detectFFmpegPath() {
    // Asked several times per upload; looked for once per request
    static $found = false;
    if ($found !== false) {
        return $found;
    }

    // Try common paths where FFmpeg might be installed
    $paths = [
        '/usr/bin/ffmpeg',
        '/usr/local/bin/ffmpeg',
        '/opt/homebrew/bin/ffmpeg', // macOS Homebrew
        'ffmpeg' // System PATH
    ];

    foreach ($paths as $path) {
        // Try to execute FFmpeg version check
        @exec(escapeshellcmd($path) . ' -version 2>&1', $output, $returnCode);
        if ($returnCode === 0 && !empty($output)) {
            // Verify it's actually FFmpeg by checking output
            if (stripos(implode(' ', $output), 'ffmpeg') !== false) {
                error_log('FrameTrail: FFmpeg found at: ' . $path);
                $found = $path;
                return $path;
            }
        }
        // Clear output for next iteration
        $output = [];
    }

    error_log('FrameTrail: FFmpeg not found in common locations');
    $found = null;
    return null;
}

/**
 * Transcode video to MP4 format with H.264/AAC codecs
 *
 * @param string $sourcePath Path to source video file
 * @param string $destPath Path for output MP4 file
 * @param int $maxWidth Maximum width (default 1920)
 * @return array Success/error response with details
 */
function transcodeVideoToMP4($sourcePath, $destPath, $maxWidth = 1920) {
    $ffmpegPath = detectFFmpegPath();

    if (!$ffmpegPath) {
        return ['error' => 'FFmpeg not available on this server'];
    }

    // Good defaults for web video
    $crf = 23; // Quality (0-51, 23 = default, lower = better quality but larger file)

    // Build FFmpeg command
    // -i: input file
    // -c:v libx264: H.264 video codec
    // -crf 23: Constant Rate Factor quality
    // -vf "scale=...": Scale video maintaining aspect ratio
    // -c:a aac: AAC audio codec
    // -b:a 192k: Audio bitrate 192 kbps
    // -movflags +faststart: Enable streaming before complete download
    // -y: Overwrite output file if exists
    $command = sprintf(
        '%s ' . FT_FFMPEG_INPUT . ' -i %s -c:v libx264 -crf %d -vf "scale=\'min(%d,iw)\':-2" -c:a aac -b:a 192k -movflags +faststart -y %s 2>&1',
        escapeshellcmd($ffmpegPath),
        escapeshellarg($sourcePath),
        $crf,
        $maxWidth,
        escapeshellarg($destPath)
    );

    error_log('FrameTrail: Running FFmpeg command: ' . $command);

    exec($command, $output, $returnCode);

    clearstatcache(true, $destPath);
    if ($returnCode === 0 && file_exists($destPath) && filesize($destPath) > 0) {
        $outputSize = filesize($destPath);
        $inputSize = filesize($sourcePath);
        error_log('FrameTrail: Video transcoding successful. Input: ' . formatBytes($inputSize) . ', Output: ' . formatBytes($outputSize));
        return [
            'success' => true,
            'path' => $destPath,
            'inputSize' => $inputSize,
            'outputSize' => $outputSize
        ];
    } else {
        $errorMsg = 'Transcoding failed: ' . implode("\n", $output);
        error_log('FrameTrail: ' . $errorMsg);
        return ['error' => $errorMsg];
    }
}

/**
 * Transcode audio to MP3 format
 *
 * @param string $sourcePath Path to source audio file
 * @param string $destPath Path for output MP3 file
 * @param int $bitrate Audio bitrate in kbps (default 192)
 * @return array Success/error response with details
 */
function transcodeAudioToMP3($sourcePath, $destPath, $bitrate = 192) {
    $ffmpegPath = detectFFmpegPath();

    if (!$ffmpegPath) {
        return ['error' => 'FFmpeg not available on this server'];
    }

    // Build FFmpeg command
    // -i: input file
    // -c:a libmp3lame: MP3 audio codec
    // -b:a: Audio bitrate
    // -y: Overwrite output file if exists
    $command = sprintf(
        '%s ' . FT_FFMPEG_INPUT . ' -i %s -c:a libmp3lame -b:a %dk -y %s 2>&1',
        escapeshellcmd($ffmpegPath),
        escapeshellarg($sourcePath),
        $bitrate,
        escapeshellarg($destPath)
    );

    error_log('FrameTrail: Running FFmpeg command: ' . $command);

    exec($command, $output, $returnCode);

    clearstatcache(true, $destPath);
    if ($returnCode === 0 && file_exists($destPath) && filesize($destPath) > 0) {
        $outputSize = filesize($destPath);
        $inputSize = filesize($sourcePath);
        error_log('FrameTrail: Audio transcoding successful. Input: ' . formatBytes($inputSize) . ', Output: ' . formatBytes($outputSize));
        return [
            'success' => true,
            'path' => $destPath,
            'inputSize' => $inputSize,
            'outputSize' => $outputSize
        ];
    } else {
        $errorMsg = 'Transcoding failed: ' . implode("\n", $output);
        error_log('FrameTrail: ' . $errorMsg);
        return ['error' => $errorMsg];
    }
}


/**
 * Download an image from a URL and store it as a local resource.
 * Used by the Openverse image search tab to avoid hotlinking.
 * Applies the same optimizeImage() / generateThumbnail() pipeline as direct uploads.
 *
 * @param $url              Full image URL to download (must be http/https)
 * @param $name             Resource display name
 * @param $licenseType      License identifier (e.g. "CC-BY-SA")
 * @param $licenseAttribution  Attribution text (creator name)
 * @return array
 *
 * Return codes:
 *   0   Success
 *   1   Not logged in
 *   3   Resources folder missing
 *   4   Download failed
 *   8   Missing url or name
 *   9   Not a valid image
 *   10  File too large
 *   11  Invalid URL scheme
 *   20  Uploads disabled
 */
function fileDownloadFromUrl($url, $name, $licenseType, $licenseAttribution) {
    global $conf;

    if ($err = requireLogin()) return $err;

    if (!is_dir($conf["dir"]["data"]."/resources")) {
        return ["status" => "fail", "code" => 3, "string" => "Could not find the resources folder"];
    }

    if (!$url || !$name || $name === "") {
        return ["status" => "fail", "code" => 8, "string" => "URL and name are required"];
    }

    // Validate scheme to prevent SSRF (the host, on every hop, is checked by
    // ftFetchPublic() below)
    $parsed = parse_url($url);
    $scheme = strtolower($parsed['scheme'] ?? '');
    if (!$parsed || !in_array($scheme, ['http', 'https'])) {
        return ["status" => "fail", "code" => 11, "string" => "Invalid URL: only http and https are supported"];
    }

    // Check allowUploads config
    $configDB = json_decode(file_get_contents($conf["dir"]["data"]."/config.json"), true);
    if ($configDB["allowUploads"] === false) {
        return ["status" => "fail", "code" => 20, "string" => "User not allowed to upload files"];
    }

    // Download the image into a temporary file, abandoning it past the upload
    // limit (0 means no limit). Public addresses only, on every redirect hop.
    $maxBytes = ftUploadLimitBytes();
    $tempPath = tempnam(sys_get_temp_dir(), 'ft_ov_');
    $fetched = ftFetchPublic($url, array(
        "timeout"  => 30,
        "maxBytes" => ($maxBytes > 0) ? $maxBytes : PHP_INT_MAX,
        "sink"     => $tempPath
    ));
    if ($fetched["error"] === "tooLarge") {
        @unlink($tempPath);
        return ["status" => "fail", "code" => 10, "string" => "The image exceeds the maximum upload size (" . formatBytes($maxBytes) . ")"];
    }
    if ($fetched["error"] !== null || $fetched["status"] !== 200 || $fetched["bytes"] === 0) {
        @unlink($tempPath);
        return ["status" => "fail", "code" => 4, "string" => "Could not download image from URL"];
    }

    // Verify it's a valid image
    $imageInfo = @getimagesize($tempPath);
    if (!$imageInfo) {
        unlink($tempPath);
        return ["status" => "fail", "code" => 9, "string" => "Downloaded file is not a valid image"];
    }

    // Stored like an uploaded image (ftStoreMedia(): resized to at most 1920px
    // wide and compressed if GD is available, with a thumbnail), under the
    // extension of what it is.
    $cTime = time();
    $stored = ftStoreMedia("image", $tempPath, basename((string)parse_url($url, PHP_URL_PATH)), array(
        "name"    => $name,
        "time"    => $cTime,
        "formats" => array("jpeg", "png", "gif", "webp")
    ));
    @unlink($tempPath);
    if (isset($stored["error"])) {
        if ($stored["error"]["code"] === 9) {
            $stored["error"]["string"] = "Unsupported image type: " . $imageInfo['mime'];
        }
        return $stored["error"];
    }

    $newResource = [
        "name"       => $name,
        "creator"    => (string)$_SESSION["ohv"]["user"]["name"],
        "creatorId"  => (string)$_SESSION["ohv"]["user"]["id"],
        "created"    => (int)$cTime,
        "src"        => $stored["src"],
        "type"       => "image",
        "attributes" => new stdClass(),
    ];

    if (!empty($licenseType)) {
        $newResource["licenseType"] = $licenseType;
    }
    if ($licenseAttribution !== null && $licenseAttribution !== '') {
        $newResource["licenseAttribution"] = $licenseAttribution;
    }
    if ($stored["thumb"] !== null) {
        $newResource["thumb"] = $stored["thumb"];
    }

    // Save to _index.json
    $newResourceID = ftResourceIndexAdd($newResource);

    return [
        "status"   => "success",
        "code"     => 0,
        "string"   => "Image downloaded and saved.",
        "response" => ["resource" => $newResource, "resId" => $newResourceID],
    ];
}

?>