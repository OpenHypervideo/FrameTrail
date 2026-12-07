/**
 * @module Player
 */


/**
 * I am the AnnotationsList: the list of the user's own annotations in the edit panel of the editMode "annotations"
 * (the tab the mode opens with, ViewVideo.EditingList). A row looks like a row of a medium collection view in the
 * player's left and right areas (the picture, the title beside it), and has the annotation's time and tag labels,
 * a button for its properties and one to delete it, and (but a text's card) the preview button of its thumbnail.
 * Between the rows and at the end of the list an annotation is added at that place: a "+" chooses what in the Add
 * tab, a text button adds a text there and types into its card at once. A click on the list's ground clears the
 * selection, as a click on the timeline's ground does.
 *
 * The list and the annotation timeline show the same annotations, in the same selection, and each follows the other.
 * I only draw: the {{#crossLink "AnnotationsController"}}AnnotationsController{{/crossLink}} selects, adds and deletes,
 * and tells me when something changed (refresh, at the end of its stackTimelineView, where every change of the
 * annotations, their times and the timeline's filters ends). An annotation and its row point at each other
 * (annotation._listRow, row._annotation), so a change of one annotation changes one row.
 *
 * The order of the rows and the time of an annotation added at a place are rules of FrameTrailAnnotationList.
 *
 * @class AnnotationsList
 * @static
 */



FrameTrail.defineModule('AnnotationsList', function(FrameTrail){

    var labels = FrameTrail.module('Localization').labels;

    var listElement     = null,   // .annotationsList, in ViewVideo.EditingList
        rows            = [],     // the rows shown, in the list's order
        unsubscribeTags = null,
        cutObserver     = null;   // marks the text cards whose text is higher than a card shows


    function editing() {
        return FrameTrail.getState('editMode') === 'annotations';
    }


    /**
     * I return the list's element, and make it when the edit panel does not have it (yet, or a new ViewVideo).
     *
     * @method ensureList
     * @return {HTMLElement}
     * @private
     */
    function ensureList() {

        var container = FrameTrail.module('ViewVideo').EditingList;

        if (listElement && listElement.parentElement === container) {
            return listElement;
        }

        forgetRows();

        listElement = document.createElement('div');
        listElement.className = 'annotationsList';
        listElement.innerHTML = '<div class="message annotationListEmpty"><span class="icon-annotations"></span> <span class="annotationListEmptyText"></span></div>'
                              + '<div class="annotationListRows"></div>'
                              + '<div class="annotationListEnd">'
                              + '    <button type="button" class="annotationListAdd"><span class="annotationListAddText"></span> <span class="icon-plus"></span></button>'
                              + '    <button type="button" class="annotationListText"><span class="annotationListTextLabel"></span> <span class="icon-doc-text"></span></button>'
                              + '</div>';
        listElement.querySelector('.annotationListEmptyText').textContent = labels['AnnotationListEmpty'];
        listElement.querySelector('.annotationListAddText').textContent   = labels['AnnotationListAdd'];
        listElement.querySelector('.annotationListTextLabel').textContent = labels['AnnotationListAddNote'];

        listElement.addEventListener('click', onClick);
        listElement.addEventListener('dblclick', onDoubleClick);

        container.textContent = '';
        container.appendChild(listElement);

        // A tag's label or colour changed in Manage Tags
        if (!unsubscribeTags) {
            unsubscribeTags = FrameTrail.module('TagModel').subscribe(function() {
                rows.forEach(writeTags);
            });
        }

        return listElement;

    }


    // The rows no longer belong to their annotations.
    function forgetRows() {

        rows.forEach(function(row) {
            endTyping(row._annotation);
            if (row._annotation && row._annotation._listRow === row) { delete row._annotation._listRow; }
        });
        rows = [];

    }


    /**
     * One listener for the whole list: a row selects its annotation and seeks to its start, its buttons open the
     * properties and delete, a "+" starts choosing what to add at its place, a text button adds a text there. The
     * list fills its tab: a click on its ground (no row, no button) clears the selection.
     *
     * @method onClick
     * @param {Event} evt
     * @private
     */
    function onClick(evt) {

        var Controller = FrameTrail.module('AnnotationsController'),
            row        = evt.target.closest('.annotationListItem'),
            annotation = row && row._annotation,
            // The place of a "+" or a text button: above its row, or below the last row for those at the end
            index      = annotation ? rows.indexOf(row) : rows.length;

        if (evt.target.closest('.annotationListInsert, .annotationListAdd')) {
            Controller.startPlacing(slotAt(index));
            return;
        }

        if (evt.target.closest('.annotationListText')) {
            Controller.addText(slotAt(index));
            return;
        }

        if (!evt.target.closest('.collectionElement, button')) {
            // (not while a card is typed into: a text selection dragged out of the card ends with a click here,
            // a press on the ground has ended the typing already)
            if (!isTyping()) { Controller.selectAnnotation(null); }
            return;
        }

        if (!annotation) { return; }

        // A card whose text is being typed into takes its clicks itself
        if (isTyping(annotation) && evt.target.closest('.collectionElement')) { return; }

        if (evt.target.closest('.annotationListEdit')) {
            Controller.openProperties(annotation);
        } else if (evt.target.closest('.annotationListDelete')) {
            Controller.deleteAnnotation(annotation);
        } else if (evt.target.closest('.collectionElement')) {
            // A link in a text card is not followed from the editor's list: the click is the row's
            if (evt.target.closest('a')) { evt.preventDefault(); }
            Controller.selectAnnotation(annotation);
            FrameTrail.module('HypervideoController').currentTime = annotation.data.start;
        }

    }


    /**
     * A double-click on a text's card edits its text there (TextInlineEditor.startCard), as a double-click on a
     * text overlay does on the video.
     *
     * @method onDoubleClick
     * @param {Event} evt
     * @private
     */
    function onDoubleClick(evt) {

        var row        = evt.target.closest('.annotationListItem'),
            annotation = row && row._annotation,
            Editor     = FrameTrail.module('TextInlineEditor');

        if (!annotation || !Editor || annotation.data.type !== 'text' || !evt.target.closest('.collectionElement') || isTyping(annotation)) {
            return;
        }

        Editor.startCard(annotation, { point: { x: evt.clientX, y: evt.clientY } });

    }


    // Whether the text of an annotation (of any, without one) is being typed into in its card.
    function isTyping(annotation) {

        var Editor = FrameTrail.module('TextInlineEditor');

        return !!Editor && Editor.isEditing(annotation) && (!!annotation || !!listElement.querySelector('.collectionElement.inlineEditing'));

    }


    // Typing into a card ends without a trace when its card is about to go or to be drawn again from the data.
    function endTyping(annotation) {

        if (annotation && isTyping(annotation)) {
            FrameTrail.module('TextInlineEditor').stop({ discard: true });
        }

    }


    // The clip and the playhead, in absolute seconds.
    function range() {

        var HypervideoModel = FrameTrail.module('HypervideoModel');

        return {
            start:    HypervideoModel.offsetIn,
            end:      HypervideoModel.offsetIn + HypervideoModel.duration,
            playhead: FrameTrail.module('HypervideoController').currentTime
        };

    }


    /**
     * I return the time of an annotation added above the row at an index (below the last row for the index after
     * it), or null where there is no room above the first row.
     *
     * @method slotAt
     * @param {Number} index
     * @return {Object} { start, end } or null
     * @private
     */
    function slotAt(index) {

        var spanOf = function(row) {
            return row ? { start: row._annotation.data.start, end: row._annotation.data.end } : null;
        };

        return window.FrameTrailAnnotationList.slot(spanOf(rows[index - 1]), spanOf(rows[index]), range());

    }


    /**
     * I make the row of an annotation.
     *
     * @method buildRow
     * @param {Annotation} annotation
     * @return {HTMLElement}
     * @private
     */
    function buildRow(annotation) {

        var row = document.createElement('div');

        row.className = 'annotationListItem';
        row.innerHTML = '<div class="annotationListSlot">'
                      + '    <button type="button" class="annotationListInsert"><span class="icon-plus-circled"></span></button>'
                      + '    <button type="button" class="annotationListText"><span class="icon-doc-text"></span></button>'
                      + '</div>'
                      + '<div class="collectionElement"></div>'
                      + '<div class="annotationListActions">'
                      + '    <button type="button" class="annotationListEdit"><span class="icon-pencil"></span></button>'
                      + '    <button type="button" class="annotationListDelete"><span class="icon-trash"></span></button>'
                      + '</div>';

        [['.annotationListInsert', 'AnnotationListAddHere', 'data-tooltip-top'],
         ['.annotationListText',   'AnnotationListAddNoteHere', 'data-tooltip-top'],
         ['.annotationListEdit',   'GenericProperties',     'data-tooltip-left'],
         ['.annotationListDelete', 'GenericDelete',         'data-tooltip-left']].forEach(function(button) {
            var element = row.querySelector(button[0]);
            element.setAttribute('aria-label', labels[button[1]]);
            element.setAttribute(button[2], labels[button[1]]);
        });

        row._annotation = annotation;
        annotation._listRow = row;

        fillRow(row);

        return row;

    }


    /**
     * I draw what a row shows of its annotation: the thumbnail its type renders, reduced to picture, type icon,
     * title (the bar's label in the timeline) and preview button (which opens the preview and stops its click), with
     * the tag labels above the title and the time below it.
     *
     * A text is a card, as in a medium view of the player's left and right areas: its title (attributes.title)
     * and its whole text, as high as they are, without a picture; the time stands below the text. A text higher
     * than a card shows is cut (.cut on the thumbnail, see watchCut). A card has no preview button: it shows the
     * text, and has no picture for the button to lie on.
     *
     * @method fillRow
     * @param {HTMLElement} row
     * @private
     */
    function fillRow(row) {

        var annotation  = row._annotation,
            element     = row.querySelector('.collectionElement'),
            contentView = FrameTrail.type('ContentView').prototype,
            isCard      = annotation.data.type === 'text',
            title       = null;

        // (the Edit API or an undo changed the text that was being typed into: what the data says now counts)
        endTyping(annotation);

        var thumb = annotation.resourceItem.renderThumb();

        Array.from(thumb.children).forEach(function(child) {
            var classes = child.classList,
                keep    = classes.contains('resourceOverlay') || (isCard
                    ? (classes.contains('resourceTextPreview') || classes.contains('resourceTextPreviewTitle'))
                    : (classes.contains('resourceTitle') || classes.contains('resourcePreviewButton')));
            if (!keep) {
                child.remove();
            } else if (!isCard && classes.contains('resourceTitle')) {
                title = child;
            }
        });

        if (!isCard) {

            if (!title) {
                title = document.createElement('div');
                title.className = 'resourceTitle';
                thumb.appendChild(title);
            }
            title.textContent = annotation.resourceItem.getDisplayLabel();

            // No picture: the type's icon on a quiet pane, as the player's lists draw it
            contentView._markThumb(thumb);

        }

        var time = document.createElement('div');
        time.className = 'annotationListTime';
        thumb.appendChild(time);

        unwatchCut(element);
        element.textContent = '';
        element.appendChild(thumb);

        if (isCard) {
            // A text without text yet (just added) is named as its bar is, where its text will be
            var text = thumb.querySelector(':scope > .resourceTextPreview');
            if (text && !text.textContent.trim() && !thumb.querySelector(':scope > .resourceTextPreviewTitle')) {
                text.textContent = '';
                text.setAttribute('data-placeholder', annotation.resourceItem.getDisplayLabel());
            }
            watchCut(thumb);
        }

        writeTags(row);
        writeTime(row, annotation.data.start, annotation.data.end);

    }


    /**
     * I keep .cut on a text card whose text is higher than the card shows (the stylesheet's --text-card-max): the
     * text then fades out at the bottom. Its height changes with the panel's width, so an observer watches it.
     *
     * @method watchCut
     * @param {HTMLElement} thumb
     * @private
     */
    function watchCut(thumb) {

        var text = thumb.querySelector(':scope > .resourceTextPreview');

        if (!text || !window.ResizeObserver) { return; }

        if (!cutObserver) {
            cutObserver = new ResizeObserver(function(entries) {
                entries.forEach(function(entry) {
                    var card = entry.target.parentElement;
                    if (card) {
                        card.classList.toggle('cut', entry.target.scrollHeight > entry.target.clientHeight + 1);
                    }
                });
            });
        }

        cutObserver.observe(text);

    }


    // The text of the card a row showed so far is watched no longer.
    function unwatchCut(element) {

        var text = element.querySelector('.resourceThumb > .resourceTextPreview');

        if (text && cutObserver) {
            cutObserver.unobserve(text);
        }

    }


    function writeTags(row) {

        var thumb = row.querySelector('.collectionElement > .resourceThumb');

        if (thumb) {
            FrameTrail.type('ContentView').prototype._tagLine(thumb, row._annotation.data.tags || []);
        }

    }


    // A row's time as the timeline's ruler shows time: from the clip's start.
    function writeTime(row, start, end) {

        var element  = row.querySelector('.annotationListTime'),
            offsetIn = FrameTrail.module('HypervideoModel').offsetIn,
            format   = FrameTrail.module('TimelineController').formatTime,
            text     = format(Math.max(0, start - offsetIn)) + ' – ' + format(Math.max(0, end - offsetIn));

        if (element && element.textContent !== text) {
            element.textContent = text;
        }

    }


    /**
     * I bring the list in line with the user's annotations: the rows of those the timeline shows (its filters
     * leave some out), in time order. Rows that exist stay as they are and only move when their place changed,
     * so pictures are not loaded again and the list keeps its scroll position. I do nothing outside the editMode
     * "annotations" (the Edit API changes annotations in every mode).
     *
     * @method refresh
     */
    function refresh() {

        if (!editing()) { return; }

        var Controller         = FrameTrail.module('AnnotationsController'),
            TimelineController = FrameTrail.module('TimelineController'),
            rowsElement        = ensureList().querySelector('.annotationListRows'),
            own                = Controller.ownAnnotations(),
            shown              = own.filter(function(annotation) {
                return !TimelineController.isFilteredOut(annotation, 'annotations');
            }).sort(function(a, b) {
                return window.FrameTrailAnnotationList.compare(a.data, b.data);
            });

        rows.forEach(function(row) {
            if (shown.indexOf(row._annotation) === -1) {
                endTyping(row._annotation);
                row.remove();
                if (row._annotation._listRow === row) { delete row._annotation._listRow; }
            }
        });

        var previous = null;

        rows = shown.map(function(annotation) {

            var row = annotation._listRow;

            if (!row || row._annotation !== annotation || row.parentElement !== rowsElement) {
                row = buildRow(annotation);
            } else {
                writeTime(row, annotation.data.start, annotation.data.end);
            }

            var place = previous ? previous.nextElementSibling : rowsElement.firstElementChild;
            if (place !== row) {
                rowsElement.insertBefore(row, place);
            }
            previous = row;

            return row;

        });

        // Above the first row only where there is room before its annotation (both buttons need the place)
        rows.forEach(function(row, index) {
            row.querySelector('.annotationListSlot').hidden = (index === 0 && !slotAt(0));
        });

        listElement.querySelector('.annotationListEmpty').classList.toggle('active', own.length === 0);

        select(Controller.annotationInFocus);
        updateActive(FrameTrail.module('HypervideoController').currentTime);

    }


    /**
     * I draw the row of an annotation again: its label, picture or tags changed (Annotation.updateLabel).
     *
     * @method updateRow
     * @param {Annotation} annotation
     */
    function updateRow(annotation) {

        if (annotation && annotation._listRow && rows.indexOf(annotation._listRow) !== -1) {
            fillRow(annotation._listRow);
        }

    }


    /**
     * I show a time in the row of an annotation while it changes: its bar is dragged or resized, a time is typed
     * (the row goes to its place when the change is done, with refresh). Without times: the annotation's own.
     *
     * @method syncTime
     * @param {Annotation} annotation
     * @param {Number} start
     * @param {Number} end
     */
    function syncTime(annotation, start, end) {

        if (!annotation || !annotation._listRow || rows.indexOf(annotation._listRow) === -1) { return; }

        writeTime(
            annotation._listRow,
            (typeof start === 'number') ? start : annotation.data.start,
            (typeof end === 'number') ? end : annotation.data.end
        );

    }


    /**
     * I mark the row of the selected annotation (none for null) and bring it into view.
     *
     * @method select
     * @param {Annotation} annotation
     */
    function select(annotation) {

        if (!listElement) { return; }

        rows.forEach(function(row) {
            row.querySelector('.collectionElement').classList.toggle('highlighted', row._annotation === annotation);
        });

        revealSelected();

    }


    /**
     * I scroll the list so that the selected annotation's row is in view (also when the list's tab is shown
     * again: nothing can be scrolled while it is hidden). Only the list scrolls, never what it lies in. The row is
     * the controller's selection, not the one marked .highlighted: a new selection shows its properties (and asks
     * for this) before select() moves the mark, so the mark would bring the row selected before into view.
     *
     * @method revealSelected
     */
    function revealSelected() {

        var focus    = FrameTrail.module('AnnotationsController').annotationInFocus,
            row      = focus && focus._listRow,
            selected = listElement && row && rows.indexOf(row) !== -1 && row.querySelector('.collectionElement'),
            scroller = listElement && listElement.parentElement;

        if (!selected || !scroller || !scroller.clientHeight) { return; }

        var rowRect  = selected.getBoundingClientRect(),
            viewRect = scroller.getBoundingClientRect(),
            air      = 10;

        if (rowRect.top < viewRect.top + air) {
            scroller.scrollTop -= (viewRect.top + air) - rowRect.top;
        } else if (rowRect.bottom > viewRect.bottom - air) {
            scroller.scrollTop += rowRect.bottom - (viewRect.bottom - air);
        }

    }


    /**
     * I mark the rows of the annotations at the playhead, as a collection view marks its active items. The list
     * does not follow the playback: it scrolls for a selection only.
     *
     * @method updateActive
     * @param {Number} currentTime
     */
    function updateActive(currentTime) {

        if (!listElement || !rows.length || !editing()) { return; }

        rows.forEach(function(row) {
            var element = row.querySelector('.collectionElement'),
                active  = row._annotation.data.start <= currentTime && row._annotation.data.end >= currentTime;
            if (element.classList.contains('active') !== active) {
                element.classList.toggle('active', active);
            }
        });

    }


    /**
     * I remove the list (the editMode "annotations" is left).
     *
     * @method clear
     */
    function clear() {

        forgetRows();

        if (listElement) {
            listElement.removeEventListener('click', onClick);
            listElement.removeEventListener('dblclick', onDoubleClick);
            listElement.remove();
            listElement = null;
        }

        if (unsubscribeTags) {
            unsubscribeTags();
            unsubscribeTags = null;
        }

        if (cutObserver) {
            cutObserver.disconnect();
            cutObserver = null;
        }

    }


    return {

        // The TagModel outlives a hypervideo and an instance's modules: its subscription goes with the list
        onUnload: clear,

        refresh:        refresh,
        updateRow:      updateRow,
        syncTime:       syncTime,
        select:         select,
        revealSelected: revealSelected,
        updateActive:   updateActive,
        clear:          clear

    };

});
