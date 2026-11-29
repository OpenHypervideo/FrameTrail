/**
 * @module Shared
 */


/**
 * I am the type definition of a ResourceEntity.
 * * 
 *
 * @class ResourceEntity
 * @category TypeDefinition
 * @extends Resource
 */



FrameTrail.defineType(

    'ResourceEntity',

    function (FrameTrail) {
        return {
            parent: 'Resource',
            constructor: function(resourceData){
                this.resourceData = resourceData;
            },
            prototype: {
                /**
                 * I hold the data object of a custom ResourceEntity, which is not stored in the Database and doesn't appear in the resource's _index.json.
                 * @attribute resourceData
                 * @type {}
                 */
                resourceData:   {},
                iconClass:      'icon-tag-1',


                /**
                 * I render the content of myself, which is an &lt;iframe&gt; of an IRI wrapped in a &lt;div class="resourceDetail" ...&gt;
                 *
                 * @method renderContent
                 * @return HTMLElement
                 */
                renderContent: function() {

                    // Annotations carry the entity's IRI as uri (frametrail:uri); overlays
                    // and library resources only have src. Either stands in for the other.
                    var uri = this.resourceData.uri || this.resourceData.src || '',
                        src = this.resourceData.src || uri;

                    var iFrameSource = !uri
                        ? 'about:blank'
                        : (src.indexOf('//') != -1) ? uri.replace(/^\/\//, 'https://') : FrameTrail.module('RouteNavigation').getResourceURL(uri);
                    // An entity's page on the web or a file of the instance, never a javascript: or data: URL
                    iFrameSource = FrameTrailMarkup.safeURL(iFrameSource, { schemes: ['http', 'https', 'blob', 'file', 'about'], relative: false }) || 'about:blank';

                    var resourceDetail = document.createElement('div');
                    resourceDetail.className = 'resourceDetail';
                    resourceDetail.dataset.type = this.resourceData.type;

                    var resourceContent = document.createElement('div');
                    resourceContent.className = 'resourceContent';

                    if (this.resourceData.attributes.embed && this.resourceData.attributes.embed == 'forbidden') {

                        var thumbSource = '';
                        if (this.resourceData.thumb) {
                            if (/^(https?:)?\/\//.test(this.resourceData.thumb)) {
                                thumbSource = this.resourceData.thumb.replace(/^\/\//, 'https://');
                            } else {
                                thumbSource = this.mediaURL(this.resourceData.thumb);
                            }
                        }

                        var _fbWrapper = document.createElement('div');
                        _fbWrapper.innerHTML = '<div class="embedFallback">'
                            + '<div class="resourceDetailPreviewTitle">'+ FrameTrailMarkup.escapeText(this.resourceData.name) +'</div>'
                            + '<img class="resourceDetailPreviewThumb" src="'+ FrameTrailMarkup.escapeAttribute(thumbSource) +'"/>'
                            + '</div>';
                        resourceContent.append(_fbWrapper.firstElementChild);

                    } else {

                        // A page from another site keeps its own origin in the frame. A page of this origin (or a blob:
                        // or file: URL) must not: with scripts and the page's origin it could lift its own sandbox.
                        var keepsOrigin = false;
                        try {
                            var frameURL = new URL(iFrameSource, window.location.href);
                            keepsOrigin = /^https?:$/.test(frameURL.protocol) && frameURL.origin !== window.location.origin;
                        } catch (e) { keepsOrigin = false; }

                        var _iframeWrapper = document.createElement('div');
                        _iframeWrapper.innerHTML = '<iframe frameborder="0" webkitAllowFullScreen mozallowfullscreen allowFullScreen src="'
                            + FrameTrailMarkup.escapeAttribute(iFrameSource)
                            + '" sandbox="' + (keepsOrigin ? 'allow-same-origin ' : '') + 'allow-scripts allow-popups allow-forms"></iframe>';
                        var iFrame = _iframeWrapper.firstElementChild;
                        iFrame.addEventListener('error', function() { return true; });
                        iFrame.addEventListener('message', function() { return true; });

                        resourceContent.appendChild(iFrame);

                    }

                    resourceDetail.appendChild(resourceContent);
                    resourceDetail.appendChild(this.buildResourceOptions({
                        openInNewTabUrl: iFrameSource
                    }));

                    return resourceDetail;

                },

                /**
                 * Several modules need me to render a thumb of myself.
                 *
                 * These thumbs have a special structure of HTMLElements, where several data-attributes carry the information needed.
                 *
                 * @method renderThumb
                 * @return thumbElement
                 */
                renderThumb: function() {

                    var self = this,
                        unescapeHelper = document.createElement('div'),
                        child,
                        unescapedString;

                    var tagList = (this.resourceData.tags ? FrameTrailMarkup.classTokens(this.resourceData.tags) : '');
                    
                    var _thumbWrapper = document.createElement('div');
                    _thumbWrapper.innerHTML = '<div class="resourceThumb '+ tagList +'" data-license-type="'+ FrameTrailMarkup.escapeAttribute(this.resourceData.licenseType) +'" data-type="'+ FrameTrailMarkup.escapeAttribute(this.resourceData.type) +'">'
                        + '<div class="resourceOverlay"><div class="resourceIcon"><span class="icon-tag-1"></span></div></div>'
                        + '<div class="resourceTitle">'+ this.labels['ResourceCustomTextHTML'] +'</div>'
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

                    //var decoded_string = ...; var textOnly = ...; (removed double-decode)

                    // Decoded in an inert document: markup stored unescaped does not run here
                    var decoded_string = new DOMParser().parseFromString(self.resourceData.attributes.text || '', 'text/html').body.textContent;
                    thumbElement.insertAdjacentHTML('beforeend', '<div class="resourceTextPreview">'+ decoded_string +'</div>');

                    return thumbElement;

                },


                /**
                 * See {{#crossLink "Resource/renderBasicPropertiesControls:method"}}Resource/renderBasicPropertiesControls(){{/crossLink}}
                 * @method renderPropertiesControls
                 * @param {Overlay} overlay
                 * @return &#123; controlsContainer: HTMLElement, changeStart: Function, changeEnd: Function, changeDimensions: Function &#125;
                 */
                renderPropertiesControls: function(overlay) {

                    return this.renderBasicPropertiesControls(overlay);

                },


                /**
                 * See {{#crossLink "Resource/renderBasicTimeControls:method"}}Resource/renderBasicTimeControls(){{/crossLink}}
                 * @method renderTimeControls
                 * @param {Annotation} annotation
                 * @return &#123; controlsContainer: HTMLElement, changeStart: Function, changeEnd: Function &#125;
                 */
                renderTimeControls: function(annotation) {

                    return this.renderBasicTimeControls(annotation);

                },

                getDisplayLabel: function() {
                    if (this.resourceData.attributes && this.resourceData.attributes.text) {
                        var decoded = new DOMParser().parseFromString(this.resourceData.attributes.text, 'text/html').body.textContent;
                        return decoded.substring(0, 50) || this.resourceData.name || 'Entity';
                    }
                    return this.resourceData.name || 'Entity';
                }


            }



        }
    }


);
