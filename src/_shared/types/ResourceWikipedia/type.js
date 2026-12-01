/**
 * @module Shared
 */


/**
 * I am the type definition of a ResourceWikipedia. I represent an Article from Wikipedia.org which is shown in an iframe.
 *
 * @class ResourceWikipedia
 * @category TypeDefinition
 * @extends Resource
 */



FrameTrail.defineType(

    'ResourceWikipedia',

    function (FrameTrail) {
        return {
            parent: 'Resource',
            constructor: function(resourceData){

                this.resourceData = resourceData;

            },
            prototype: {

                /**
                 * I hold the data object of a ResourceWikipedia, which is stored in the {{#crossLink "Database"}}Database{{/crossLink}} and saved in the resource's _index.json.
                 * @attribute resourceData
                 * @type {}
                 */
                resourceData:   {},
                iconClass:      'icon-wikipedia-w',


                /**
                 * I render the content of myself, which is a &lt;iframe&gt; containing the Wikipedia.org webpage and with class="resourceDetail".
                 *
                 * @method renderContent
                 * @return HTMLElement
                 */
                renderContent: function() {

                    var data = this.resourceData;
                    var src = data.src.replace(/^\/\//, 'https://');

                    // Legacy fallback: if no API data stored, use the old iframe approach
                    if (!data.attributes || !data.attributes.extract) {
                        var splitUri = src.split('://'),
                            mobileUri = 'https://' + splitUri[1].substr(0, 3) + 'm.' + splitUri[1].substr(3),
                            hash = (mobileUri.indexOf('#') != -1) ? '' : '#section_0';

                        var legacyDetail = document.createElement('div');
                        legacyDetail.className = 'resourceDetail';
                        legacyDetail.dataset.type = data.type;

                        var legacyContent = document.createElement('div');
                        legacyContent.className = 'resourceContent';

                        var _iframeWrapper = document.createElement('div');
                        _iframeWrapper.innerHTML = '<iframe src="'
                            +    FrameTrailMarkup.escapeAttribute(FrameTrailMarkup.safeURL(mobileUri + hash, { relative: false }) || 'about:blank')
                            +    '" frameborder="0" webkitAllowFullScreen mozallowfullscreen allowFullScreen>'
                            +    '</iframe>';
                        var legacyIframe = _iframeWrapper.firstElementChild;
                        legacyIframe.addEventListener('error', function() { return true; });

                        legacyContent.appendChild(legacyIframe);
                        legacyDetail.appendChild(legacyContent);
                        legacyDetail.appendChild(this.buildResourceOptions({ openInNewTabUrl: src }));
                        return legacyDetail;
                    }

                    // Rich card rendering
                    var articleUrl = data.attributes.articleUrl || src;
                    var dir = data.attributes.dir || 'ltr';
                    var lang = data.attributes.wikiLang || 'en';

                    var thumbSrc = '';
                    if (data.thumb) {
                        thumbSrc = /^(https?:)?\/\//.test(data.thumb)
                            ? data.thumb
                            : this.mediaURL(data.thumb);
                    }

                    // extract_html comes from Wikipedia's API, but imported data can hold anything there: its formatting is
                    // built anew (FrameTrailMarkup.sanitizeFormatted), never taken as it is. A check of what is in it was not
                    // enough: markup a browser reads otherwise than it looks ("<!-->…") passed it.
                    var extractHtml = (typeof data.attributes.extract_html === 'string') ? FrameTrailMarkup.sanitizeFormatted(data.attributes.extract_html) : '';
                    if (!extractHtml.replace(/<[^>]*>/g, '').trim()) {
                        extractHtml = '<p>' + FrameTrailMarkup.escapeText(data.attributes.extract || '') + '</p>';
                    }
                    var description = data.attributes.description || '';

                    // An article with little to show (no picture, a short extract): the sparse card, one block in
                    // the middle of its place
                    var languageName = FrameTrail.module('Localization').languageName(lang),
                        sparseCard = this.renderSparseCard({
                            image:    thumbSrc,
                            icon:     'icon-wikipedia-w',
                            site:     'Wikipedia' + (languageName ? ' · ' + languageName : ''),
                            title:    data.name,
                            subtitle: (typeof description === 'string') ? description : '',
                            html:     extractHtml,
                            url:      articleUrl,
                            license:  'CC-BY-SA',
                            dir:      (dir === 'rtl') ? 'rtl' : 'ltr',
                            lang:     lang
                        });
                    if (sparseCard) {
                        var sparseDetail = document.createElement('div');
                        sparseDetail.className = 'resourceDetail resourceWikipediaCard';
                        sparseDetail.dataset.type = data.type;
                        var sparseContent = document.createElement('div');
                        sparseContent.className = 'resourceContent';
                        sparseContent.appendChild(sparseCard);
                        sparseDetail.appendChild(sparseContent);
                        sparseDetail.appendChild(this.buildResourceOptions({ openInNewTabUrl: articleUrl }));
                        return sparseDetail;
                    }

                    var card = document.createElement('div');
                    card.className = 'resourceCard';

                    var cardHtml = '<div class="resourceCardHeader">'
                        + '<span class="resourceCardTypeIcon"><span class="icon-wikipedia-w"></span></span>'
                        + '<div class="resourceCardMeta">'
                        + '<div class="resourceCardTitle">' + FrameTrailMarkup.escapeText(data.name || '') + '</div>'
                        + (description ? '<div class="resourceCardSubtitle">' + FrameTrailMarkup.escapeText(description) + '</div>' : '')
                        + '</div>'
                        + '</div>';

                    if (thumbSrc) {
                        cardHtml += '<div class="resourceCardThumb"><img src="' + FrameTrailMarkup.escapeAttribute(thumbSrc) + '" alt=""></div>';
                    }

                    cardHtml += '<div class="resourceCardContent" dir="' + FrameTrailMarkup.escapeAttribute(dir) + '" lang="' + FrameTrailMarkup.escapeAttribute(lang) + '">'
                        + extractHtml
                        + '</div>';

                    card.innerHTML = cardHtml;

                    // Wikipedia's text is under CC BY-SA: the article's address and the license, "<address> (CC-BY-SA)",
                    // on one line, where the address gives way (Resource/style.css)
                    var address = this.addressOf(articleUrl);
                    if (address) {
                        var footer = document.createElement('div'),
                            source = document.createElement('a'),
                            license = document.createElement('span');
                        footer.className = 'resourceCardFooter';
                        source.href = address.href;
                        source.target = '_blank';
                        source.rel = 'noopener';
                        source.title = address.full;
                        source.textContent = address.host + address.path;
                        license.className = 'resourceCardLicense';
                        license.textContent = '(CC-BY-SA)';
                        footer.appendChild(source);
                        footer.appendChild(license);
                        card.appendChild(footer);
                    }

                    var resourceDetail = document.createElement('div');
                    resourceDetail.className = 'resourceDetail resourceWikipediaCard';
                    resourceDetail.dataset.type = data.type;

                    var resourceContent = document.createElement('div');
                    resourceContent.className = 'resourceContent';
                    resourceContent.appendChild(card);
                    resourceDetail.appendChild(resourceContent);
                    resourceDetail.appendChild(this.buildResourceOptions({ openInNewTabUrl: articleUrl }));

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
                        + '<div class="resourceOverlay"><div class="resourceIcon"><span class="icon-wikipedia-w"></span></div></div>'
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
