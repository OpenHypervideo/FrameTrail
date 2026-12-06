/**
 * @module Shared
 */


/**
 * I am the type definition of a ResourceAudio. I represent a audio file resource on the server.
 *
 * @class ResourceAudio
 * @category TypeDefinition
 * @extends Resource
 */


FrameTrail.defineType(

    'ResourceAudio',

    function (FrameTrail) {
        return {
            parent: 'Resource',
            constructor: function(resourceData){
                this.resourceData = resourceData;
            },
            prototype: {

                /**
                 * I hold the data object of a ResourceAudio, which is stored in the {{#crossLink "Database"}}Database{{/crossLink}} and saved in the resource's _index.json.
                 * @attribute resourceData
                 * @type {}
                 */
                resourceData:   {},
                iconClass:      'icon-volume-up',


                /**
                 * Hook of the Overlay (updateClickThrough()): played in sync with the
                 * hypervideo I have no controls and only show something, so I take no
                 * clicks: a click on me goes to what lies beneath (another overlay, or
                 * the video, which plays or pauses). Otherwise my controls take them.
                 * @method takesNoClicks
                 * @param {Object} context { synced }: whether the Overlay plays me in sync
                 * @return {Boolean}
                 */
                takesNoClicks: function(context) {
                    return !!(context && context.synced);
                },


                /**
                 * I render the content of myself, which is a &lt;audio&gt; wrapped in a &lt;div class="resourceDetail" ...&gt;
                 *
                 * @method renderContent
                 * @return HTMLElement
                 */
                renderContent: function() {

                    var _wrapper = document.createElement('div');
                    _wrapper.innerHTML = '<div class="resourceDetail" data-type="'+ FrameTrailMarkup.escapeAttribute(this.resourceData.type) +'">'
                        + '<div class="resourceContent">'
                        + '<audio controls autobuffer>'
                        + '    <source src="'+ FrameTrailMarkup.escapeAttribute(this.mediaURL(this.resourceData.src)) +'" type="audio/mp3">'
                        + '</audio>'
                        + '</div>'
                        + '</div>';
                    var resourceDetail = _wrapper.firstElementChild;

                    resourceDetail.appendChild(this.buildResourceOptions({
                        downloadUrl: FrameTrail.module('RouteNavigation').getResourceURL(this.resourceData.src),
                        licenseType: this.resourceData.licenseType,
                        licenseAttribution: this.resourceData.licenseAttribution
                    }));

                    return resourceDetail;

                },

                /**
                 * Several modules need me to render a thumb of myself.
                 *
                 * These thumbs have a special structure of HTMLElements, where several data-attributes carry the information needed by e.g. the {{#crossLink "ResourceManager"}}ResourceManager{{/crossLink}}.
                 *
                 * The id parameter is optional. If it is not passed, the Database tries to find the resource object in its storage.
                 *
                 * @method renderThumb
                 * @param {} id
                 * @return thumbElement
                 */
                renderThumb: function(id) {

                    var trueID,
                        self = this;

                    if (!id) {
                        trueID = FrameTrail.module('Database').getIdOfResource(this.resourceData);
                    } else {
                        trueID = id;
                    }

                    var thumbBackground = (this.resourceData.thumb ?
                            '--thumb-bg: '+ FrameTrailMarkup.cssURL(FrameTrail.module('RouteNavigation').getResourceURL(this.resourceData.thumb)) +'; background-image: var(--thumb-bg);' : '' );

                    var tagList = (this.resourceData.tags ? FrameTrailMarkup.classTokens(this.resourceData.tags) : '');
                    
                    var _thumbWrapper = document.createElement('div');
                    _thumbWrapper.innerHTML = '<div class="resourceThumb '+ tagList +'" data-license-type="'+ FrameTrailMarkup.escapeAttribute(this.resourceData.licenseType) +'" data-resourceID="'+ FrameTrailMarkup.escapeAttribute(String(trueID)) +'" data-type="'+ FrameTrailMarkup.escapeAttribute(this.resourceData.type) +'" style="'+ thumbBackground +'">'
                        + '<div class="resourceOverlay"><div class="resourceIcon"><span class="icon-volume-up"></span></div></div>'
                        + '<div class="resourceTitle">'+ FrameTrailMarkup.escapeText(this.resourceData.name) +'</div>'
                        + '</div>';
                    var thumbElement = _thumbWrapper.firstElementChild;

                    var previewButton = document.createElement('div');
                    previewButton.className = 'resourcePreviewButton';
                    previewButton.innerHTML = '<span class="icon-eye"></span>';
                    previewButton.addEventListener('click', function(evt) {
                        // call the openPreview method (defined in abstract type: Resource)
                        self.openPreview(this.parentElement);
                        evt.stopPropagation();
                        evt.preventDefault();
                    });
                    thumbElement.append(previewButton);

                    return thumbElement;

                },

                /**
                 * See also {{#crossLink "Resource/renderBasicPropertiesControls:method"}}Resource/renderBasicPropertiesControls(){{/crossLink}}
                 *
                 * I extend the PropertiesControls user interface element with special controls for an audio overlay.
                 * This special control is an radio button chooser, to choose, wether the audio overlay should be synchronized with the main video.
                 *
                 * @method renderPropertiesControls
                 * @param {Overlay} overlay
                 * @return &#123; controlsContainer: HTMLElement, changeStart: Function, changeEnd: Function, changeDimensions: Function &#125;
                 */
                renderPropertiesControls: function(overlay) {

                    var basicControls = this.renderBasicPropertiesControls(overlay);

                    /* Add Audio Type  Controls */

                    var checkboxRow = document.createElement('div');
                    checkboxRow.className = 'checkboxRow';

                    var syncedLabel = document.createElement('label');
                    syncedLabel.setAttribute('for', 'syncedCheckbox');
                    syncedLabel.textContent = this.labels['SettingsSynchronization'];

                    var _switchWrapper = document.createElement('div');
                    _switchWrapper.innerHTML = '<label class="switch">'
                        + '    <input id="syncedCheckbox" class="syncedCheckbox" type="checkbox" autocomplete="off" '+ ((overlay.data.attributes.autoPlay) ? 'checked' : '') +'>'
                        + '    <span class="slider round"></span>'
                        + '</label>';
                    var syncedCheckbox = _switchWrapper.firstElementChild;

                    var self = this;
                    syncedCheckbox.querySelector('input[type="checkbox"]').addEventListener('change', function () {
                        var wasChecked = !this.checked; // opposite of current state
                        if (this.checked) {
                            overlay.data.attributes.autoPlay = true;
                            overlay.syncedMedia = true;
                            overlay.setSyncedMedia(true);
                        } else {
                            overlay.data.attributes.autoPlay = false;
                            overlay.syncedMedia = false;
                            overlay.setSyncedMedia(false);
                        }

                        FrameTrail.module('HypervideoModel').newUnsavedChange('overlays');
                        
                        // Register undo for autoPlay toggle
                        (function(overlayId, oldVal, newVal, labels) {
                            var findOverlay = function() {
                                var overlays = FrameTrail.module('HypervideoModel').overlays;
                                for (var i = 0; i < overlays.length; i++) {
                                    if (overlays[i].data.created === overlayId) {
                                        return overlays[i];
                                    }
                                }
                                return null;
                            };
                            FrameTrail.module('UndoManager').register({
                                category: 'overlays',
                                description: labels['SidebarOverlays'] + ' ' + labels['SettingsSynchronization'],
                                undo: function() {
                                    var o = findOverlay();
                                    if (!o) return;
                                    o.data.attributes.autoPlay = oldVal;
                                    o.syncedMedia = oldVal;
                                    o.setSyncedMedia(oldVal);
                                    FrameTrail.module('HypervideoModel').newUnsavedChange('overlays');
                                },
                                redo: function() {
                                    var o = findOverlay();
                                    if (!o) return;
                                    o.data.attributes.autoPlay = newVal;
                                    o.syncedMedia = newVal;
                                    o.setSyncedMedia(newVal);
                                    FrameTrail.module('HypervideoModel').newUnsavedChange('overlays');
                                }
                            });
                        })(overlay.data.created, wasChecked, this.checked, self.labels);
                    });

                    checkboxRow.append(syncedCheckbox, syncedLabel);

                    basicControls.controlsContainer.querySelector('#OverlayOptions').prepend(checkboxRow);

                    return basicControls;

                },


                /**
                 * See {{#crossLink "Resource/renderBasicTimeControls:method"}}Resource/renderBasicTimeControls(){{/crossLink}}
                 * @method renderTimeControls
                 * @param {Annotation} annotation
                 * @return &#123; controlsContainer: HTMLElement, changeStart: Function, changeEnd: Function &#125;
                 */
                renderTimeControls: function(annotation) {

                    return this.renderBasicTimeControls(annotation);

                }


            }



        }
    }

);
