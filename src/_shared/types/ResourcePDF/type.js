/**
 * @module Shared
 */


/**
 * I am the type definition of a ResourcePdf. I represent a PDF document.
 *
 * @class ResourcePdf
 * @category TypeDefinition
 * @extends Resource
 */



FrameTrail.defineType(

    'ResourcePdf',

    function (FrameTrail) {
        return {
            parent: 'Resource',
            constructor: function(resourceData){

                this.resourceData = resourceData;

            },
            prototype: {

                /**
                 * I hold the data object of a ResourcePdf, which is stored in the {{#crossLink "Database"}}Database{{/crossLink}} and saved in the resource's _index.json.
                 * @attribute resourceData
                 * @type {}
                 */
                resourceData:   {},
                iconClass:      'icon-file-pdf',


                /**
                 * I render the content of myself, which is a PDF wrapped in a &lt;div class="resourceDetail" ...&gt;
                 *
                 * @method renderContent
                 * @return HTMLElement
                 */
                renderContent: function() {

                    var resourceDetail = document.createElement('div');
                    resourceDetail.className = 'resourceDetail';
                    resourceDetail.dataset.type = this.resourceData.type;

                    var src            = String(this.resourceData.src || ''),
                        documentSource = (src.indexOf('//') != -1) ? src.replace('http:', 'https:') : FrameTrail.module('RouteNavigation').getResourceURL(src);
                    // A file of the instance or a PDF on the web, never a javascript: or data: URL
                    documentSource = FrameTrailMarkup.safeURL(documentSource, { schemes: ['http', 'https', 'blob', 'file'] });

                    // A document of this origin (also a blob: or file: URL, a local folder's file) is shown only when it
                    // is a PDF: <object> and the frame would show any other file as a document of the page's origin (an
                    // SVG's script ran there). One from another site stays in its own origin.
                    var otherSite = false;
                    try {
                        var documentURL = new URL(documentSource, window.location.href);
                        otherSite = /^https?:$/.test(documentURL.protocol) && documentURL.origin !== window.location.origin;
                    } catch (e) { otherSite = false; }
                    if (documentSource && !otherSite && !/\.pdf$/i.test(src.replace(/[?#].*$/, ''))) {
                        documentSource = '';
                    }
                    var documentAttribute = FrameTrailMarkup.escapeAttribute(documentSource || 'about:blank');

                    var resourceContent = document.createElement('div');
                    resourceContent.className = 'resourceContent';

                    // On a phone: a card, with a link that opens the PDF in the phone's own viewer. Phone browsers
                    // show a PDF inside a page poorly or not at all, and the phone's page allows no <object>
                    // (companion.html: object-src 'none').
                    if (FrameTrail.getState('companion')) {
                        resourceContent.appendChild(this.renderPhoneCard(documentSource));
                        resourceDetail.appendChild(resourceContent);
                        resourceDetail.appendChild(this.buildResourceOptions({
                            licenseType: this.resourceData.licenseType,
                            licenseAttribution: this.resourceData.licenseAttribution
                        }));
                        return resourceDetail;
                    }

                    var _pdfWrapper = document.createElement('div');
                    _pdfWrapper.innerHTML = '<object'
                        + ' data="'+ documentAttribute +'"'
                        + ' type="application/pdf"'
                        + ' width="100%"'
                        + ' height="100%">'
                        + ' <iframe webkitAllowFullScreen mozallowfullscreen allowFullScreen '
                        + ' src="'+ documentAttribute +'"'
                        + ' width="100%"'
                        + ' height="100%"'
                        + ' sandbox="' + (otherSite ? 'allow-same-origin ' : '') + 'allow-scripts allow-popups allow-forms"'
                        + ' frameborder="0"'
                        + ' style="border: none;">'
                        + ' <p>Your browser does not support PDFs.'
                        + ' <a href="'+ documentAttribute +'">'+ this.labels['GenericDownload'] +'</a>.</p>'
                        + ' </iframe>'
                        + '</object>';
                    resourceContent.append(_pdfWrapper.firstElementChild);
                    resourceDetail.appendChild(resourceContent);

                    resourceDetail.appendChild(this.buildResourceOptions({
                        downloadUrl: documentSource,
                        licenseType: this.resourceData.licenseType,
                        licenseAttribution: this.resourceData.licenseAttribution
                    }));

                    return resourceDetail;

                },

                /**
                 * I render myself for a phone: a card (Resource.renderSparseCard) with my page (drawn as my
                 * thumbnail is, or my picture), my name, my description where it is short, and "Open PDF", a link
                 * that opens me in a new tab, where the phone's own viewer shows me. No link where documentSource
                 * is empty (a file of the instance that is not a PDF) or not on the web (a local folder's file).
                 *
                 * @method renderPhoneCard
                 * @param {String} documentSource  the address renderContent has checked
                 * @return HTMLElement  .resourceCard.sparse
                 */
                renderPhoneCard: function(documentSource) {

                    var options = {
                            icon:     'icon-file-pdf',
                            site:     this.labels['ResourceTypePDF'],
                            title:    this.resourceData.name,
                            url:      documentSource,
                            linkText: this.labels['ResourceOpenPDF']
                        },
                        description = this.resourceData.description;

                    // A description too long for the card leaves it out
                    var card = (description && this.renderSparseCard(Object.assign({ text: String(description) }, options)))
                            || this.renderSparseCard(options);

                    var page = document.createElement('div');
                    page.className = 'pdfCardPage';
                    if (this.resourceData.thumb) {
                        page.style.setProperty('--thumb-bg', FrameTrailMarkup.cssURL(FrameTrail.module('RouteNavigation').getResourceURL(this.resourceData.thumb)));
                    }
                    card.querySelector('.sparseCardBody').prepend(page);

                    return card;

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
                        + '<div class="resourceOverlay"><div class="resourceIcon"><span class="icon-file-pdf"></span></div></div>'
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

                }


            }



        }
    }


);
