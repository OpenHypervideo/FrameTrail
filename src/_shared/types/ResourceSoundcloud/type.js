/**
 * @module Shared
 */

/**
 * I am the type definition of a ResourceSoundcloud.
 *
 * @class ResourceSoundcloud
 * @category TypeDefinition
 * @extends Resource
 */

FrameTrail.defineType(

    'ResourceSoundcloud',

    function (FrameTrail) {
        return {
            parent: 'Resource',
            constructor: function(resourceData){
                this.resourceData = resourceData;
            },
            prototype: {

                resourceData: {},
                iconClass: 'icon-soundcloud',

                renderContent: function() {

                    var container = document.createElement('div');
                    container.className = 'resourceDetail';
                    container.dataset.type = this.resourceData.type;

                    var resourceContent = document.createElement('div');
                    resourceContent.className = 'resourceContent';

                    if (this.resourceData.attributes.html) {
                        resourceContent.innerHTML = this.resourceData.attributes.html;
                    } else {
                        var src = this.resourceData.src.replace(/^\/\//, 'https://'),
                            widgetURL;
                        if (/^https:\/\/w\.soundcloud\.com\/player\//.test(src)) {
                            // already a widget URL (what the Resource Manager stores)
                            widgetURL = src;
                        } else {
                            widgetURL = 'https://w.soundcloud.com/player/?url=' + encodeURIComponent(src)
                                + '&color=%23ff5500&auto_play=false&hide_related=true&show_comments=false&show_user=true&show_reposts=false&show_teaser=false';
                        }
                        var iframe = document.createElement('iframe');
                        iframe.setAttribute('scrolling', 'no');
                        iframe.setAttribute('frameborder', 'no');
                        iframe.setAttribute('src', FrameTrailMarkup.safeURL(widgetURL, { relative: false }) || 'about:blank');
                        resourceContent.appendChild(iframe);
                    }

                    container.appendChild(resourceContent);
                    container.appendChild(this.buildResourceOptions({}));
                    return container;

                },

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
                        + '<div class="resourceOverlay"><div class="resourceIcon"><span class="icon-soundcloud"></span></div></div>'
                        + '<div class="resourceTitle">'+ FrameTrailMarkup.escapeText(this.resourceData.name) +'</div>'
                        + '</div>';
                    var thumbElement = _thumbWrapper.firstElementChild;

                    var previewButton = document.createElement('div');
                    previewButton.className = 'resourcePreviewButton';
                    previewButton.innerHTML = '<span class="icon-eye"></span>';
                    previewButton.addEventListener('click', function(evt) {
                        self.openPreview(this.parentElement);
                        evt.stopPropagation();
                        evt.preventDefault();
                    });
                    thumbElement.append(previewButton);

                    return thumbElement;

                },

                renderPropertiesControls: function(overlay) {
                    return this.renderBasicPropertiesControls(overlay);
                },

                renderTimeControls: function(annotation) {
                    return this.renderBasicTimeControls(annotation);
                }

            }
        }
    }

);
