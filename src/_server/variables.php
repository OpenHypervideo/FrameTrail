<?php

require_once("./config.php");
require_once("./user.php");
require_once("./hypervideos.php");

/**
 * Viewer variables: the "variables" key of _data/hypervideos/_index.json,
 * { "<name>": { "label": …, "description": …, "values": [{ "value": …,
 * "label": … }], "default": …, "remember": … } }, and the library's "id"
 * beside it (docs/DATA-MODEL.md, "Viewer variables").
 *
 * As with tags: any signed-in user may declare a variable (variableAdd), so
 * whoever builds a hypervideo that adapts can make the variable it needs;
 * only admins change or delete one (variableSet, variableDelete). A name
 * never changes: conditions and sets name variables by it.
 *
 * Only the two keys are touched, under the index file's own lock: adding,
 * cloning and deleting hypervideos and the overview map write other keys of
 * the same file, and none can clobber another however stale a client's copy
 * is. Every write is recorded for the collaboration scope library/global, so
 * other pages read the index again.
 */


/**
 * A name as conditions may use it: lowercase letters and digits, in parts
 * joined by a dot or a dash, starting with a letter, at most 64 characters
 * (FrameTrailVariables.NAME_PATTERN).
 *
 * @param mixed $name
 * @return bool
 */
function ftVariableNameValid($name) {
    return is_string($name) && strlen($name) <= 64 && preg_match('/^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/', $name) === 1;
}

/**
 * A value of a variable: a text of at most 500 characters, a number, true or
 * false; null is "no value".
 *
 * @param mixed $value
 * @return bool
 */
function ftVariableValueValid($value) {
    if ($value === null || is_bool($value) || is_int($value) || is_float($value)) return true;
    return is_string($value) && mb_strlen($value, "UTF-8") <= 500;
}

/**
 * The declaration a request sends (its "entry", JSON), checked: an object
 * with a label of 1 to 80 characters, and optionally a description of at
 * most 1000, values (at most 200, each { value: a text that is not blank, of
 * at most 500 characters; label: a text }, no value twice), a default that
 * is a value the variable can have, and remember as true or false. Returned
 * as the stdClass to store (keys the client sent beyond these are kept), or
 * as the answer refusing it.
 *
 * @param mixed $src
 * @return stdClass|array
 */
function ftVariableEntry($src) {

    $fail = function($string) { return [ "status" => "fail", "code" => 4, "string" => $string ]; };

    $entry = is_string($src) ? json_decode($src) : null;
    if (!($entry instanceof stdClass)) return $fail("The declaration is not a JSON object");

    if (!isset($entry->label) || !is_string($entry->label)) return $fail("The variable needs a label");
    $entry->label = trim($entry->label);
    $length = mb_strlen($entry->label, "UTF-8");
    if ($length < 1 || $length > 80) return $fail("The label needs 1 to 80 characters");

    if (property_exists($entry, "description")) {
        if (!is_string($entry->description) || mb_strlen($entry->description, "UTF-8") > 1000) {
            return $fail("The description is a text of at most 1000 characters");
        }
    }

    $allowed = null;
    if (property_exists($entry, "values")) {
        if (!is_array($entry->values) || count($entry->values) > 200) return $fail("The values are a list of at most 200");
        $allowed = [];
        foreach ($entry->values as $declared) {
            if (!($declared instanceof stdClass) || !isset($declared->value) || !is_string($declared->value)
                    || trim($declared->value) === "" || mb_strlen($declared->value, "UTF-8") > 500) {
                return $fail("A value is a text that is not blank, of at most 500 characters");
            }
            if (property_exists($declared, "label") && (!is_string($declared->label) || mb_strlen($declared->label, "UTF-8") > 200)) {
                return $fail("A value's label is a text of at most 200 characters");
            }
            if (in_array($declared->value, $allowed, true)) return $fail("A value is listed twice");
            $allowed[] = $declared->value;
        }
    }

    if (property_exists($entry, "default")) {
        if (!ftVariableValueValid($entry->default)) return $fail("The default is a text, a number, true, false or null");
        if ($entry->default !== null && $allowed !== null && !in_array((string)$entry->default, $allowed, true)) {
            return $fail("The default is not one of the variable's values");
        }
    }

    if (property_exists($entry, "remember") && !is_bool($entry->remember)) return $fail("remember is true or false");

    return $entry;

}

/**
 * The index file, locked, and its variables as an object (missing, or PHP's
 * former [] for none, is {}).
 *
 * @return array [sharedFile, stdClass index]
 */
function ftVariablesOpen() {
    global $conf;
    $file = new sharedFile($conf["dir"]["data"]."/hypervideos/_index.json");
    $hvi  = ftHypervideoIndexRead($file);
    if (!isset($hvi->variables) || !($hvi->variables instanceof stdClass)) {
        $hvi->variables = new stdClass();
    }
    return [ $file, $hvi ];
}

/**
 * Write the index, release the lock and record the write. A library that
 * declares a variable gets an id, once: what its viewers' values are kept
 * under where the data has no address of its own (the folder copied to a
 * disk and opened there).
 *
 * @param sharedFile $file
 * @param stdClass $hvi
 * @return array the answer's response: { variables, id }
 */
function ftVariablesWrite($file, $hvi) {
    global $conf;

    if ((!isset($hvi->id) || !is_string($hvi->id) || $hvi->id === "") && count(get_object_vars($hvi->variables))) {
        $hvi->id = "p-".bin2hex(random_bytes(10));
    }

    $file->writeClose(json_encode($hvi, $conf["settings"]["json_flags"]));
    clearstatcache(true, $conf["dir"]["data"]."/hypervideos/_index.json");

    include_once("collaboration.php");
    collabRecordWrite("library", "global",
                      $_SESSION["ohv"]["user"]["id"], $_SESSION["ohv"]["user"]["name"]);

    return [ "variables" => $hvi->variables, "id" => isset($hvi->id) ? $hvi->id : null ];
}

function ftVariablesAnswer($hvi) {
    return [ "variables" => $hvi->variables, "id" => isset($hvi->id) ? $hvi->id : null ];
}


/**
 * Declare a variable. Open to every signed-in user; never changes one that
 * is declared.
 *
 * @param string $name
 * @param string $entry the declaration, JSON
 * @return array
 *
 * Returning Code:
 * 0       =   Success. In $return["response"] you will find { variables, id }.
 * 1       =   failed. User is not logged in.
 * 3       =   failed. The name cannot name a variable.
 * 4       =   failed. The declaration is not valid.
 * 5       =   failed. A variable of this name is declared. In $return["response"] you will find { variables, id }.
 */
function variableAdd($name, $entry) {

    if ($err = requireLogin()) return $err;

    if (!ftVariableNameValid($name)) {
        return [ "status" => "fail", "code" => 3, "string" => "The name cannot name a variable" ];
    }

    $entry = ftVariableEntry($entry);
    if (is_array($entry)) return $entry;

    list($file, $hvi) = ftVariablesOpen();

    if (property_exists($hvi->variables, $name)) {
        $file->close();
        return [ "status" => "fail", "code" => 5, "string" => "A variable of this name is declared", "response" => ftVariablesAnswer($hvi) ];
    }

    $hvi->variables->{$name} = $entry;

    return [ "status" => "success", "code" => 0, "string" => "Variable has been declared", "response" => ftVariablesWrite($file, $hvi) ];

}


/**
 * Change a variable's declaration, declaring it when it is not there (an
 * import, a name conditions already use). Admins only.
 *
 * @param string $name
 * @param string $entry the whole declaration, JSON
 * @return array
 *
 * Returning Code:
 * 0       =   Success. In $return["response"] you will find { variables, id }.
 * 1       =   failed. User is not logged in as admin.
 * 3       =   failed. The name cannot name a variable.
 * 4       =   failed. The declaration is not valid.
 */
function variableSet($name, $entry) {

    if ($err = requireLogin("admin")) return $err;

    if (!ftVariableNameValid($name)) {
        return [ "status" => "fail", "code" => 3, "string" => "The name cannot name a variable" ];
    }

    $entry = ftVariableEntry($entry);
    if (is_array($entry)) return $entry;

    list($file, $hvi) = ftVariablesOpen();

    $hvi->variables->{$name} = $entry;

    return [ "status" => "success", "code" => 0, "string" => "Variable has been changed", "response" => ftVariablesWrite($file, $hvi) ];

}


/**
 * Delete a variable's declaration. Admins only. Conditions and sets that name
 * it are left as they are: the variable is then one nobody declared (it can
 * still be set by code, and is never remembered).
 *
 * @param string $name
 * @return array
 *
 * Returning Code:
 * 0       =   Success. In $return["response"] you will find { variables, id }.
 * 1       =   failed. User is not logged in as admin.
 * 3       =   failed. No variable of this name is declared.
 */
function variableDelete($name) {

    if ($err = requireLogin("admin")) return $err;

    list($file, $hvi) = ftVariablesOpen();

    if (!is_string($name) || !property_exists($hvi->variables, $name)) {
        $file->close();
        return [ "status" => "fail", "code" => 3, "string" => "No variable of this name is declared" ];
    }

    unset($hvi->variables->{$name});

    return [ "status" => "success", "code" => 0, "string" => "Variable has been deleted", "response" => ftVariablesWrite($file, $hvi) ];

}

?>
