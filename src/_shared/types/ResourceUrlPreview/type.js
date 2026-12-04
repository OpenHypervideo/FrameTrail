/**
 * @module Shared
 */

/**
 * I am the type definition of a ResourceUrlPreview.
 * I serve as a generic fallback for platforms that don't support open embedding
 * (e.g. Instagram, Facebook) or when oEmbed requests fail.
 *
 * @class ResourceUrlPreview
 * @category TypeDefinition
 * @extends Resource
 */

FrameTrail.defineType(

    'ResourceUrlpreview',

    function (FrameTrail) {

        // Track which platform embed scripts have been injected (per page load)
        var _platformScriptInjected = {};

        function _platformIconClass(originalType) {
            var icons = {
                'flickr':     'icon-picture',
                'slideshare': 'icon-link',
                'default':    'icon-link'
            };
            return icons[originalType] || icons['default'];
        }

        function _loadPlatformScript(originalType, container) {
            var alreadyInjected = _platformScriptInjected[originalType];
            if (alreadyInjected) {
                // Script already injected — trigger re-processing if API available
                if (originalType === 'xtwitter' && window.twttr && window.twttr.widgets) {
                    window.twttr.widgets.load(container);
                }
                return;
            }
            _platformScriptInjected[originalType] = true;

            var scriptUrl = null;
            var onLoad = null;

            if (originalType === 'xtwitter') {
                scriptUrl = 'https://platform.twitter.com/widgets.js';
                onLoad = function() {
                    if (window.twttr && window.twttr.widgets) {
                        window.twttr.widgets.load(container);
                    }
                };
            } else if (originalType === 'tiktok') {
                scriptUrl = 'https://www.tiktok.com/embed.js';
            } else if (originalType === 'reddit') {
                scriptUrl = 'https://embed.reddit.com/widgets.js';
            } else if (originalType === 'flickr') {
                scriptUrl = 'https://embedr.flickr.com/assets/client-code.js';
            }
            // bluesky, slideshare: no extra script needed

            if (scriptUrl) {
                var tag = document.createElement('script');
                tag.src = scriptUrl;
                tag.async = true;
                if (onLoad) { tag.addEventListener('load', onLoad); }
                document.head.appendChild(tag);
            }
        }

        return {
            parent: 'Resource',
            constructor: function(resourceData){
                this.resourceData = resourceData;
            },
            prototype: {

                resourceData: {},
                iconClass: 'icon-link-ext',

                renderContent: function() {

                    var data = this.resourceData;
                    var attrs = data.attributes || {};
                    var src = (data.src || '').replace(/^\/\//, 'https://');

                    var container = document.createElement('div');
                    container.className = 'resourceDetail resourceUrlPreview';
                    container.dataset.type = data.type;
                    if (attrs.originalType) { container.dataset.originalType = attrs.originalType; }

                    var resourceContent = document.createElement('div');
                    resourceContent.className = 'resourceContent';
                    if (attrs.originalType) { resourceContent.dataset.originalType = attrs.originalType; }

                    // oEmbed HTML stored at creation time → render the embed
                    if (attrs.html && attrs.originalType) {
                        resourceContent.innerHTML = attrs.html;
                        _loadPlatformScript(attrs.originalType, resourceContent);
                        container.appendChild(resourceContent);
                        container.appendChild(this.buildResourceOptions({}));
                        return container;
                    }

                    // Flickr direct photo URL → render as image
                    if (attrs.originalType === 'flickr' && attrs.photoUrl) {
                        var img = document.createElement('img');
                        img.src = FrameTrailMarkup.mediaURL(attrs.photoUrl);
                        img.style.cssText = 'width:100%;height:100%;object-fit:contain;display:block;background:#000';
                        resourceContent.appendChild(img);
                        container.appendChild(resourceContent);
                        container.appendChild(this.buildResourceOptions({}));
                        return container;
                    }

                    // A page with little to show (no picture, a short description): the sparse card, one block in
                    // the middle of its place, with the site's name and icon where they were stored
                    var sparseCard = this.renderSparseCard({
                        image:    data.thumb,
                        icon:     _platformIconClass(attrs.originalType),
                        siteIcon: (typeof attrs.icon === 'string') ? attrs.icon : '',
                        site:     (typeof attrs.siteName === 'string') ? attrs.siteName.trim() : '',
                        title:    data.name,
                        text:     (typeof attrs.description === 'string') ? attrs.description : '',
                        url:      src
                    });
                    if (sparseCard) {
                        if (attrs.originalType) { sparseCard.dataset.originalType = attrs.originalType; }
                        resourceContent.appendChild(sparseCard);
                        container.appendChild(resourceContent);
                        container.appendChild(this.buildResourceOptions({ openInNewTabUrl: src }));
                        return container;
                    }

                    // Generic card fallback
                    var domain = '';
                    try { domain = new URL(src).hostname.replace(/^www\./, ''); } catch(e) { domain = src; }

                    var thumbSrc = '';
                    if (data.thumb) {
                        thumbSrc = /^(https?:)?\/\//.test(data.thumb)
                            ? data.thumb.replace(/^\/\//, 'https://')
                            : this.mediaURL(data.thumb);
                    }

                    var iconClass = _platformIconClass(attrs.originalType);

                    var card = document.createElement('div');
                    card.className = 'resourceCard';
                    if (attrs.originalType) { card.dataset.originalType = attrs.originalType; }

                    var cardHtml = '<div class="resourceCardHeader">'
                        + '<span class="resourceCardTypeIcon"><span class="' + iconClass + '"></span></span>'
                        + '<div class="resourceCardMeta">'
                        + '<div class="resourceCardTitle">' + FrameTrailMarkup.escapeText(data.name || domain || 'View Content') + '</div>'
                        + '<div class="resourceCardSubtitle">' + FrameTrailMarkup.escapeText(domain) + '</div>'
                        + '</div>'
                        + '</div>';

                    if (thumbSrc) {
                        cardHtml += '<div class="resourceCardThumb"><img src="' + FrameTrailMarkup.escapeAttribute(thumbSrc) + '" alt=""></div>';
                    }

                    if (attrs.description) {
                        cardHtml += '<div class="resourceCardContent"><p>' + FrameTrailMarkup.escapeText(attrs.description) + '</p></div>';
                    }

                    card.innerHTML = cardHtml;
                    resourceContent.appendChild(card);
                    container.appendChild(resourceContent);
                    container.appendChild(this.buildResourceOptions({ openInNewTabUrl: src }));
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
                    var originalTypeAttr = (this.resourceData.attributes && this.resourceData.attributes.originalType)
                        ? ' data-original-type="'+ FrameTrailMarkup.escapeAttribute(this.resourceData.attributes.originalType) +'"' : '';

                    var _thumbWrapper = document.createElement('div');
                    _thumbWrapper.innerHTML = '<div class="resourceThumb '+ tagList +'" data-license-type="'+ FrameTrailMarkup.escapeAttribute(this.resourceData.licenseType) +'" data-resourceID="'+ FrameTrailMarkup.escapeAttribute(String(trueID)) +'" data-type="'+ FrameTrailMarkup.escapeAttribute(this.resourceData.type) +'"'+ originalTypeAttr +' style="'+ thumbBackground +'">'
                        + '<div class="resourceOverlay"><div class="resourceIcon"><span class="icon-link"></span></div></div>'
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
