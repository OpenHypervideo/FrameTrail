/**
 * @module Shared
 */

/**
 * I am the type definition of a ResourceMastodon.
 *
 * @class ResourceMastodon
 * @category TypeDefinition
 * @extends Resource
 */

FrameTrail.defineType(

    'ResourceMastodon',

    function (FrameTrail) {
        return {
            parent: 'Resource',
            constructor: function(resourceData){
                this.resourceData = resourceData;
            },
            prototype: {

                resourceData: {},
                iconClass: 'icon-share',

                renderContent: function() {

                    var container = document.createElement('div');
                    container.className = 'resourceDetail';
                    container.dataset.type = this.resourceData.type;

                    var resourceContent = document.createElement('div');
                    resourceContent.className = 'resourceContent';

                    if (this.resourceData.attributes.html) {
                        resourceContent.innerHTML = this.resourceData.attributes.html;
                    } else {
                        // Use resolved canonical embed URL for cross-instance posts, or append /embed to src
                        var embedUrl = this.resourceData.attributes.embedUrl || (this.resourceData.src.replace(/^\/\//, 'https://') + '/embed');
                        resourceContent.innerHTML =
                            '<iframe src="' + FrameTrailMarkup.escapeAttribute(FrameTrailMarkup.safeURL(embedUrl, { relative: false }) || 'about:blank') + '" class="mastodon-embed" '
                            + 'frameborder="0" allowfullscreen></iframe>';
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
                        + '<div class="resourceOverlay"><div class="resourceIcon"><span class="icon-share"></span></div></div>'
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
