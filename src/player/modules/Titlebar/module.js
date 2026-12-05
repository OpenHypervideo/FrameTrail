/**
 * @module Player
 */


/**
 * I am the Titlebar. I provide a place for a title text, and for two buttons (opening the
 * {{#crossLink "Sidebar"}}Sidebar{{/crossLink}} and – YET TO IMPLEMENT – the social sharing widgets).
 *
 * @class Titlebar
 * @static
 */



FrameTrail.defineModule('Titlebar', function(FrameTrail){

    var labels = FrameTrail.module('Localization').labels;

    var _tbWrapper = document.createElement('div');
    _tbWrapper.innerHTML = '<div class="titlebar">'
                            + '  <div class="titlebarViewMode">'
                            + '      <button data-viewmode="overview" data-tooltip-bottom-left="'+ labels['GenericOverview'] +'"><span class="icon-collapse-all"></span></button>'
                            + '  </div>'
                            + '  <div class="titlebarTitle"><button class="hypervideoEditButton" data-tooltip-bottom-right="'+ labels['SettingsHypervideoSettings'] +'"><span class="icon-pencil"></span></button><button class="hypervideoDeleteButton" data-tooltip-bottom-right="'+ labels['GenericDeleteHypervideo'] +'"><span class="icon-trash"></span></button></div>'
                            + '  <div class="titlebarActionButtonContainer">'
                            + '      <div class="collaborationPresence"></div>'
                            + '      <div class="titlebarSearch">'
                            + '          <button class="titlebarSearchButton" data-tooltip-bottom-right="'+ labels['GenericSearch'] +'"><span class="icon-search"></span></button>'
                            + '          <input type="text" class="titlebarSearchInput" placeholder="'+ labels['OverviewSearchPlaceholder'] +'">'
                            + '          <button class="titlebarSearchClearButton"><span class="icon-cancel"></span></button>'
                            + '      </div>'
                            + '      <button class="adminSettingsButton" data-tooltip-bottom-right="'+ labels['GenericAdministration'] +'"><span class="icon-cog"></span></button>'
                            + '      <button class="manageResourcesButton resourceManagerIcon" data-tooltip-bottom-right="'+ labels['ResourcesManage'] +'"><span class="icon-folder-open"></span></button>'
                            + '      <div class="userSettingsMenu">'
                            + '          <button class="userSettingsButton collaborationChip"></button>'
                            + '          <div class="ft-menu">'
                            + '              <div class="ft-menu-header userMenuName"></div>'
                            + '              <div class="ft-menu-list"></div>'
                            + '          </div>'
                            + '      </div>'
                            + '      <button class="startEditButton" data-tooltip-bottom-right="'+ labels['GenericEditStart'] +'"><span class="icon-edit"></span></button>'
                            + '      <button class="leaveEditModeButton" data-tooltip-bottom-right="'+ labels['GenericEditEnd'] +'"><span class="icon-ok-squared"></span></button>'
                            + '  </div>'
                            + '</div>';
    var domElement = _tbWrapper.firstElementChild;

    var TitlebarViewMode        = domElement.querySelector('.titlebarViewMode'),
        OverviewButton          = domElement.querySelector('.titlebarViewMode button[data-viewmode="overview"]'),
        TitlebarTitle           = domElement.querySelector('.titlebarTitle'),
        HypervideoEditButton    = domElement.querySelector('.hypervideoEditButton'),
        HypervideoDeleteButton  = domElement.querySelector('.hypervideoDeleteButton'),
        ManageResourcesButton   = domElement.querySelector('.manageResourcesButton'),
        AdminSettingsButton     = domElement.querySelector('.adminSettingsButton'),
        StartEditButton         = domElement.querySelector('.startEditButton'),
        LeaveEditModeButton     = domElement.querySelector('.leaveEditModeButton'),
        UserSettingsMenu        = domElement.querySelector('.userSettingsMenu'),
        UserSettingsButton      = domElement.querySelector('.userSettingsButton'),
        UserSettingsPanel       = domElement.querySelector('.userSettingsMenu .ft-menu'),
        UserSettingsName        = domElement.querySelector('.userSettingsMenu .userMenuName'),
        UserSettingsList        = domElement.querySelector('.userSettingsMenu .ft-menu-list'),
        CollaborationPresence   = domElement.querySelector('.collaborationPresence'),
        TitlebarSearch          = domElement.querySelector('.titlebarSearch'),
        TitlebarSearchButton    = domElement.querySelector('.titlebarSearchButton'),
        TitlebarSearchInput     = domElement.querySelector('.titlebarSearchInput'),
        TitlebarSearchClear     = domElement.querySelector('.titlebarSearchClearButton');


    /**
     * I show one avatar per other person currently editing this instance —
     * anywhere in it, not only in whatever hypervideo happens to be loaded.
     * That set is the presence scope's membership, which is why it needs no
     * filtering: joining it is what being in edit mode means.
     *
     * Drawing the loaded hypervideo's participants instead, as this used to,
     * made the row mean different things in different places. It kept naming a
     * video's viewers after you had switched to the overview, showed nothing at
     * all if you had opened the overview directly, and included people who were
     * only watching.
     *
     * The ring still means "and this is the one editing what you are looking
     * at", so it comes from the scope the current view is about — the
     * hypervideo in the video view, the library in the overview, since that is
     * the lock the overview map takes.
     *
     * The rendering itself lives in the Collaboration module, because the
     * settings dialogs show the same avatars for their own scopes.
     *
     * @method renderPresence
     */
    function renderPresence() {

        var Collaboration = FrameTrail.module('Collaboration');
        if (!CollaborationPresence || !Collaboration) return;

        var inVideo = FrameTrail.getState('viewMode') === 'video';

        Collaboration.renderAvatars(CollaborationPresence, 'presence', 'global', {
            lockScope:   inVideo ? null : 'library',   // null → primary (hypervideo)
            lockScopeId: inVideo ? null : 'global',
            tooltip:     'MessageCollabAlsoEditing',
            max:         4
        });

    }

    StartEditButton.addEventListener('click', function(){

        if (FrameTrail.module('RouteNavigation').environment.iframe) {
            FrameTrail.module('ViewVideo').toggleNativeFullscreenState(false, 'open');
        }

        // Named so it survives a sign-in that has to leave the page: whoever
        // comes back gets what they asked for rather than an unchanged page and
        // a second click. Harmless when nothing navigates, which — now that
        // ensureAuthenticated asks the platform in a frame first — is the usual
        // case.
        FrameTrail.module('UserManagement').rememberIntent('edit');

        FrameTrail.module('UserManagement').ensureAuthenticated(
            function(){

                FrameTrail.module('UserManagement').forgetIntent();

                FrameTrail.changeState('editMode', 'preview');

                FrameTrail.triggerEvent('userAction', {
                    action: 'EditStart'
                });

            },
            function(){
                /* Start edit mode canceled */
                if (FrameTrail.module('RouteNavigation').environment.iframe) {
                    FrameTrail.module('ViewVideo').toggleNativeFullscreenState(false, 'close');
                }
            }
        );
    });

    LeaveEditModeButton.addEventListener('click', function(){
        FrameTrail.module('HypervideoModel').leaveEditMode();
    });

    /**
     * I draw the user button as an avatar of the person who is logged in —
     * the same chip the presence row uses, so "you" and "everyone else" read
     * as one set rather than an icon next to a row of circles.
     *
     * The chip carries no tooltip: initials are ambiguous, so the full name is
     * the menu's first row, where it stays readable while the menu is open.
     *
     * @method renderUserChip
     */
    function renderUserChip() {

        var Collaboration = FrameTrail.module('Collaboration');
        if (!UserSettingsButton || !Collaboration) return;

        var name  = FrameTrail.getState('username') || '',
            color = FrameTrail.getState('userColor') || '';

        UserSettingsButton.textContent = Collaboration.initialsOf(name);

        if (color) {
            // Stored without a leading # in users.json.
            color = /^#/.test(color) ? color : '#' + color;
            UserSettingsButton.style.backgroundColor = color;
            UserSettingsButton.style.color = Collaboration.readableTextColor(color);
        } else {
            UserSettingsButton.style.backgroundColor = '';
            UserSettingsButton.style.color = '';
        }

        // Cleared first: this runs again whenever the name or colour changes,
        // and a picture left over from a previous identity would outlive it.
        UserSettingsButton.style.backgroundImage = '';
        Collaboration.applyChipAvatar(UserSettingsButton, FrameTrail.getState('userAvatar'));

    }


    /**
     * I build the user menu fresh on every open, so a role or name that changed
     * during the session is reflected without rebuilding the title bar.
     *
     * The first row is the name behind the chip's initials — a label, not a
     * command, so it gets no action and no icon.
     *
     * Logout is always here. It is the reason this whole control is shown to
     * guests at all — they have no settings of their own to edit, but they must
     * always be able to leave.
     *
     * @method renderUserMenu
     */
    function renderUserMenu() {

        var UserManagement = FrameTrail.module('UserManagement'),
            isGuest        = UserManagement.isGuestMode(),
            isAdmin        = UserManagement.userRole === 'admin' && !isGuest,
            external       = UserManagement.externalAuth(),
            settingsOwner  = UserManagement.externalSettings(),
            entries        = [];

        // The menu's header names the logged-in user (this replaced the chip's tooltip)
        var username = FrameTrail.getState('username') || '';

        UserSettingsName.textContent = username;
        UserSettingsName.hidden = !username;

        if (!isGuest) {
            entries.push({ label: labels['UserMySettings'], icon: 'icon-user', action: function() {
                FrameTrail.module('UserManagement').showMySettings();
            }});
        }

        // The roster belongs to whoever owns the accounts. On a platform-backed
        // instance that is the platform, so this becomes a way out to its own
        // page — and disappears entirely if it named none, because then there is
        // nothing here to open.
        if (isAdmin && (external ? !!external.manageUsersUrl : !!FrameTrail.module('ManageUsersDialog'))) {
            entries.push({ label: labels['UserAdministration'], icon: 'icon-users', action: function() {
                if (external) {
                    var manageUsersURL = FrameTrailMarkup.safeURL(String(external.manageUsersUrl), { schemes: ['http', 'https'] });
                    if (manageUsersURL) { window.open(manageUsersURL, '_blank', 'noopener'); }
                    return;
                }
                FrameTrail.module('ManageUsersDialog').open();
            }});
        }

        // The same for the settings, when the platform owns them: the dialog is
        // gone, so the way to them is a link to the platform's page for this
        // instance — and nothing at all if it named none. Tag management used
        // to be reached only through that dialog, so it moves here with it.
        if (isAdmin && settingsOwner) {
            if (settingsOwner.manageUrl) {
                entries.push({ label: labels['GenericAdministration'], icon: 'icon-cog', action: function() {
                    var manageURL = FrameTrailMarkup.safeURL(String(settingsOwner.manageUrl), { schemes: ['http', 'https'] });
                    if (manageURL) { window.open(manageURL, '_blank', 'noopener'); }
                }});
            }
            if (FrameTrail.module('ManageTagsDialog')) {
                entries.push({ label: labels['SettingsManageTags'], icon: 'icon-tag', action: function() {
                    FrameTrail.module('ManageTagsDialog').open();
                }});
            }
        }

        // Logout used to be unconditional — it is the reason this control is
        // shown to guests at all. But when the platform signs people in
        // transparently there is nothing to sign back in with, so the entry
        // would strand whoever used it: leaving means going back to the platform.
        if (!external || external.canLogout !== false) {
            entries.push({ label: labels['UserLogout'], icon: 'icon-logout', className: 'userMenuLogout', action: function() {
                // Not logout() directly: this is the path that offers to save
                // unsaved work before the session ends.
                FrameTrail.module('HypervideoModel').leaveEditMode(true);
            }});
        }

        UserSettingsList.innerHTML = '';

        entries.forEach(function(entry) {
            var item = document.createElement('div');
            item.className = 'ft-menu-item' + (entry.className ? ' ' + entry.className : '');
            if (entry.icon) {
                var icon = document.createElement('span');
                icon.className = entry.icon;
                item.appendChild(icon);
            }
            item.appendChild(document.createTextNode(entry.label));
            if (entry.action) {
                item.addEventListener('click', function() {
                    closeUserMenu();
                    entry.action();
                });
            }
            UserSettingsList.appendChild(item);
        });

    }


    function closeUserMenu() {
        UserSettingsMenu.classList.remove('active');
        UserSettingsPanel.classList.remove('active');
    }


    UserSettingsButton.addEventListener('click', function(evt){
        evt.stopPropagation();
        if (UserSettingsMenu.classList.contains('active')) {
            closeUserMenu();
            return;
        }
        renderUserMenu();
        UserSettingsMenu.classList.add('active');
        UserSettingsPanel.classList.add('active');
    });

    // Unlike the other context menus in the app, this one is not inside a panel
    // that gets torn down — it sits in the title bar for the whole session, so
    // it has to dismiss itself the way a menu is expected to.
    function closeUserMenuOnClickOutside(evt) {
        if (UserSettingsMenu.classList.contains('active') && !UserSettingsMenu.contains(evt.target)) {
            closeUserMenu();
        }
    }

    function closeUserMenuOnEscape(evt) {
        if (evt.key === 'Escape') closeUserMenu();
    }

    // Both are taken away again when the instance is destroyed (onUnload)
    document.addEventListener('click', closeUserMenuOnClickOutside);
    document.addEventListener('keydown', closeUserMenuOnEscape);

    OverviewButton.addEventListener('click', function() {
        // Through RouteNavigation rather than straight to the state: this is
        // the user navigating, and the address bar has to say which of the two
        // views they are looking at.
        FrameTrail.module('RouteNavigation').navigateToView('overview');
    });


    ManageResourcesButton.addEventListener('click', function() {
        FrameTrail.module('ViewResources').open();
    });

    AdminSettingsButton.addEventListener('click', function() {
        FrameTrail.module('AdminSettingsDialog').open();
    });

    // Use event delegation to handle clicks even if buttons are recreated
    domElement.addEventListener('click', function(evt) {
        if (evt.target.closest('.hypervideoEditButton')) {
            evt.preventDefault();
            evt.stopPropagation();
            var hypervideoID = FrameTrail.module('RouteNavigation').hypervideoID;
            if (hypervideoID) {
                FrameTrail.module('HypervideoSettingsDialog').open(hypervideoID);
            }
        } else if (evt.target.closest('.hypervideoDeleteButton')) {
            evt.preventDefault();
            evt.stopPropagation();
            var hypervideoID = FrameTrail.module('RouteNavigation').hypervideoID;
            if (hypervideoID) {
                FrameTrail.module('HypervideoSettingsDialog').openDeleteDialog(hypervideoID);
            }
        }
    });

    /**
     * I check if the current user can edit the current hypervideo.
     * User must be admin or the owner (creator) of the hypervideo.
     * @method canEditCurrentHypervideo
     * @return {Boolean}
     */
    function canEditCurrentHypervideo() {
        var userRole = FrameTrail.module('UserManagement').userRole;
        var userID = FrameTrail.module('UserManagement').userID;
        var creatorId = FrameTrail.module('HypervideoModel').creatorId;

        // Guests can edit hypervideo settings only if they can actually save (local mode);
        // server+guest and download mode cannot persist hypervideo settings changes
        if (FrameTrail.module('UserManagement').isGuestMode()) {
            return FrameTrail.module('StorageManager').canSave();
        }

        return userRole === 'admin' || String(creatorId) === String(userID);
    }


    /**
     * I hand the typed query to whoever is showing the overview.
     *
     * The query lives in the 'overviewSearchQuery' state rather than in here,
     * so that ViewOverview can filter without knowing about this bar, and so
     * that the map can drop a filter that would be in the way of arranging it —
     * neither of them has to reach into the title bar to do so.
     *
     * @method publishSearchQuery
     * @param {String} query
     */
    function publishSearchQuery(query) {

        TitlebarSearch.classList.toggle('hasQuery', query.length > 0);

        if (FrameTrail.getState('overviewSearchQuery') !== query) {
            FrameTrail.changeState('overviewSearchQuery', query);
        }

    }


    /**
     * I empty the field and collapse it back to an icon.
     *
     * @method clearSearch
     */
    function clearSearch() {

        TitlebarSearchInput.value = '';
        TitlebarSearch.classList.remove('active');
        publishSearchQuery('');

    }


    /**
     * I show the search control only where it does something: on the overview,
     * and only in an instance configured to offer it.
     *
     * Leaving the overview for a hypervideo merely hides the bar — the query
     * survives, so coming back finds the overview as it was left. Switching the
     * setting off is a different thing: the filter has to go with the bar, or
     * the overview would stay narrowed with nothing on screen to widen it again.
     *
     * @method updateSearchVisibility
     */
    function updateSearchVisibility() {

        var enabled = !!((FrameTrail.module('Database').config || {}).overviewShowSearchBar);

        if (!enabled && TitlebarSearchInput.value) {
            clearSearch();
        }

        TitlebarSearch.style.display = (enabled && FrameTrail.getState('viewMode') === 'overview') ? '' : 'none';

    }


    /**
     * I write the title bar's text — the hypervideo's name in video mode, the
     * overview's name in overview mode — and, where this instance owns the
     * page, the browser tab along with it.
     *
     * Every title change in the application passes through here, which is why
     * the document title needs no listener of its own: the view switches, the
     * initial render, a rename in the hypervideo settings and a changed
     * overview title all end up calling me.
     *
     * @method renderTitle
     * @param {String} aString
     */
    function renderTitle(aString) {

        lastTitle = aString;

        var titleText = aString;
        var editButton = TitlebarTitle.querySelector('.hypervideoEditButton');
        var deleteButton = TitlebarTitle.querySelector('.hypervideoDeleteButton');
        TitlebarTitle.innerHTML = '';

        // Show the folder's or project file's name before the title in local
        // and file mode; it opens the dialog for choosing another one.
        if (FrameTrail.module('StorageManager').isLocal()) {
            var adapter = FrameTrail.module('StorageManager').getAdapter(),
                isFile  = FrameTrail.getState('storageMode') === 'file',
                where   = adapter && (isFile ? adapter.fileName : adapter.folderName);
            if (where) {
                var folderIndicator = document.createElement('span');
                folderIndicator.className = 'localFolderIndicator';
                folderIndicator.textContent = (isFile ? '\ud83d\udcc4 ' : '\ud83d\udcc2 ') + where;
                TitlebarTitle.append(folderIndicator);
            }
            // A page that is its own project file shows another one by being
            // that page: there is nothing to reload into.
            if (where && !FrameTrail.module('StorageManager').isPageFile()) {
                folderIndicator.title = labels['StorageChange'];
                folderIndicator.addEventListener('click', function() {
                    // Another folder or file replaces everything open: unsaved changes are decided about first.
                    FrameTrail.module('HypervideoModel').confirmUnsaved({
                        reload: true,
                        proceed: function() {
                            FrameTrail.module('StorageManager').openStorageDialog({ closable: true }).then(function() {
                                // Clear hash so we reload to overview, not a hypervideo ID from the old folder
                                window.location.hash = '';
                                window.location.reload();
                            }).catch(function() {
                                // Closed without choosing
                            });
                        }
                    });
                });
            } else if (where) {
                folderIndicator.style.cursor = 'default';
            }
        }

        var titleSpan = document.createElement('span');
        titleSpan.textContent = titleText;
        TitlebarTitle.append(titleSpan);

        if (editButton) {
            TitlebarTitle.append(editButton);
        }
        if (deleteButton) {
            TitlebarTitle.append(deleteButton);
        }

        // Only an instance that is the whole page may name the browser tab —
        // an embedded player leaves that to its host (see the fullPage state in
        // frametrail-core). An empty string would blank the tab, so a
        // hypervideo without a name keeps whatever is there.
        if (FrameTrail.getState('fullPage') && titleText) {
            document.title = titleText;
        }

    }


    // The title as last rendered, so a change of storage (a project saved
    // into a file and edited there from now on) can show the file's name.
    var lastTitle = '';

    function rerenderTitle() {
        if (TitlebarTitle.childNodes.length) { renderTitle(lastTitle); }
    }


    /**
     * I react to a changed config: the search bar can be switched on or off
     * while the application runs, and so can the overview's title.
     *
     * The title needs re-rendering only where it is on screen. In video mode
     * the title bar shows the hypervideo, and returning to the overview renders
     * it again anyway.
     *
     * @method applyConfigChange
     */
    function applyConfigChange() {

        updateSearchVisibility();

        if (FrameTrail.getState('viewMode') === 'overview') {
            renderTitle(FrameTrail.module('Database').overviewTitle);
        }

    }


    /**
     * I bring the field in line with a query that was changed elsewhere — the
     * map clears it when it is about to be arranged.
     *
     * @method syncSearchInput
     * @param {String} query
     */
    function syncSearchInput(query) {

        query = query || '';

        if (TitlebarSearchInput.value === query) return;

        TitlebarSearchInput.value = query;
        TitlebarSearch.classList.toggle('hasQuery', query.length > 0);

        if (!query) {
            TitlebarSearch.classList.remove('active');
        }

    }


    TitlebarSearchButton.addEventListener('click', function() {
        TitlebarSearch.classList.add('active');
        TitlebarSearchInput.focus();
    });

    TitlebarSearchInput.addEventListener('input', function() {
        publishSearchQuery(this.value);
    });

    // Only an empty field collapses, and only once it is done being typed in:
    // deleting the last character to retype it must not shut the bar.
    TitlebarSearchInput.addEventListener('blur', function() {
        if (!this.value) TitlebarSearch.classList.remove('active');
    });

    TitlebarSearchInput.addEventListener('keydown', function(evt) {
        if (evt.key !== 'Escape') return;
        // Escape belongs to the field while the field has focus; the document
        // handler above would otherwise also read it as "close the user menu".
        evt.stopPropagation();
        clearSearch();
        this.blur();
    });

    TitlebarSearchClear.addEventListener('click', function() {
        clearSearch();
    });


    /**
     * I am called from {{#crossLink "Interface/create:method"}}Interface/create(){{/crossLink}}.
     *
     * I set up my interface elements.
     *
     * @method create
     */
    function create() {

        toggleSidebarOpen(FrameTrail.getState('sidebarOpen'));
        toggleViewMode(FrameTrail.getState('viewMode'));
        toggleEditMode(FrameTrail.getState('editMode'));

        if ( FrameTrail.getState('embed') ) {
        }

        document.querySelector(FrameTrail.getState('target')).append(domElement);

    }



    /**
     * I make changes to my CSS, when the global state "sidebarOpen" changes.
     * @method toggleSidebarOpen
     * @param {Boolean} opened
     */
    function toggleSidebarOpen(opened) {

        if (opened) {

            domElement.classList.add('sidebarOpen');

        } else {

            domElement.classList.remove('sidebarOpen');

        }

    }



    /**
     * I decide whether the way back to the overview is on screen.
     *
     * It is hidden in the overview itself, where it would lead nowhere, and in
     * a library of a single hypervideo, where the overview has nothing to
     * offer — except while editing, which is where a second one gets added.
     *
     * Both rules live here rather than half in CSS, which is how the edit-mode
     * exception used to be expressed. The class was also only ever added, so a
     * hypervideo created without a page reload left the button hidden for good.
     *
     * @method updateViewModeVisibility
     */
    function updateViewModeVisibility() {

        var singleHypervideo = Object.keys(FrameTrail.module('Database').hypervideos).length === 1,
            show = FrameTrail.getState('viewMode') !== 'overview'
                    && (!singleHypervideo || !!FrameTrail.getState('editMode'));

        TitlebarViewMode.classList.toggle('hidden', !show);

    }


    /**
     * I react to a change in the global state "viewMode"
     * @method toggleViewMode
     * @param {String} viewMode
     */
    function toggleViewMode(viewMode) {

        updateViewModeVisibility();

        // Show/hide hypervideo edit/delete buttons based on view mode, edit mode, and permission
        var showHvButtons = viewMode === 'video' && FrameTrail.getState('editMode') && FrameTrail.module('RouteNavigation').hypervideoID && canEditCurrentHypervideo();
        if (showHvButtons) {
            HypervideoEditButton.classList.add('active');
            HypervideoDeleteButton.classList.add('active');
        } else {
            HypervideoEditButton.classList.remove('active');
            HypervideoDeleteButton.classList.remove('active');
        }

        // The presence row keeps its membership across the switch, but the ring
        // is about the view — it has to be re-resolved against the scope we
        // just moved to. onChange takes one handler per state, so this cannot
        // be registered separately.
        renderPresence();

        // Same reason: the search bar belongs to the overview only.
        updateSearchVisibility();

    }


    /**
     * I react to a change in the global state "editMode"
     * @method toggleEditMode
     * @param {String} editMode
     * @param {String} oldEditMode
     */
    function toggleEditMode(editMode, oldEditMode){

        if (editMode) {

            domElement.classList.add('editActive');

            if (oldEditMode === false) {

                StartEditButton.style.display = 'none';
                LeaveEditModeButton.style.display = '';
                ManageResourcesButton.style.display = '';

                // Show hypervideo edit/delete buttons if in video view and user has permission
                if (FrameTrail.getState('viewMode') === 'video' && FrameTrail.module('RouteNavigation').hypervideoID && canEditCurrentHypervideo()) {
                    HypervideoEditButton.classList.add('active');
                    HypervideoDeleteButton.classList.add('active');
                }

                updateAdminSettingsButton();

                // Show the user menu for every logged-in user, guests included:
                // it carries Logout, which a guest needs as much as anyone. The
                // entries above it are gated when the menu is built.
                if (FrameTrail.getState('loggedIn')) {
                    UserSettingsMenu.style.display = '';
                    renderUserChip();
                }

            }

        } else {

            domElement.classList.remove('editActive');

            // Edit is always available — guest mode allows editing in all storage modes
            StartEditButton.style.display = '';

            LeaveEditModeButton.style.display = 'none';
            ManageResourcesButton.style.display = 'none';
            HypervideoEditButton.classList.remove('active');
            HypervideoDeleteButton.classList.remove('active');
            updateAdminSettingsButton();

            // Hide the user menu when leaving edit mode
            closeUserMenu();
            UserSettingsMenu.style.display = 'none';

        }

        // Joining and leaving the presence scope is what entering and leaving
        // edit mode *is*, so the row has to be redrawn on the transition. On the
        // way out this clears chips that would otherwise still be in the DOM,
        // hidden by CSS, and reappear for a moment on the way back in; on the
        // way in it draws an empty row that the first poll then fills.
        renderPresence();

        // A single-hypervideo library shows the way to the overview only while
        // editing, so the button follows this transition too.
        updateViewModeVisibility();

    }


    /**
     * I react to a change in the global state "loggedIn"
     * @method changeUserLogin
     * @param {Boolean} loggedIn
     */
    function changeUserLogin(loggedIn) {

        if (loggedIn) {

            // Only show buttons if in edit mode. The menu is shown to guests
            // too — Logout is in it, and the rest is gated when it is built.
            if (FrameTrail.getState('editMode')) {
                UserSettingsMenu.style.display = '';
                renderUserChip();
            }

        } else {

            closeUserMenu();
            UserSettingsMenu.style.display = 'none';

        }

        // Also on every heartbeat that re-confirms the session: that is how a
        // platform taking over the settings reaches an instance already open.
        updateAdminSettingsButton();

    }


    /**
     * I show the settings button exactly when it can do something: in edit
     * mode, for a server-authenticated administrator, on an instance that
     * manages its own settings. Under externalSettings the platform owns them
     * and the button is not drawn at all — the user menu links there instead.
     *
     * One place, because the button used to be shown from two state handlers
     * with two copies of the rule, and a third condition would have had to be
     * added to both.
     *
     * @method updateAdminSettingsButton
     */
    function updateAdminSettingsButton() {

        var UserManagement = FrameTrail.module('UserManagement'),
            show           = !!FrameTrail.getState('loggedIn')
                          && !!FrameTrail.getState('editMode')
                          && UserManagement.userRole === 'admin'
                          && !UserManagement.isGuestMode()
                          && !UserManagement.externalSettings();

        AdminSettingsButton.style.display = show ? '' : 'none';

    }


    /**
     * I react to a change in the global states "userColor" and "username",
     * both of which the user button now draws itself from.
     *
     * @method changeUserColor
     */
    function changeUserColor() {

        renderUserChip();

    }


    /**
     * I place a button of an extension among the action buttons, ahead of
     * FrameTrail's own (settings, resources, user menu, edit). The caller
     * owns the button: its look, its handler and when it is shown.
     *
     * @method addActionButton
     * @param {HTMLElement} button
     */
    function addActionButton(button) {

        var container = domElement.querySelector('.titlebarActionButtonContainer');

        container.insertBefore(button, AdminSettingsButton);

    }




    return {

        // The instance is destroyed (FrameTrail's destroy()): the listeners that close the user menu from anywhere in the page go
        onUnload: function() {
            document.removeEventListener('click', closeUserMenuOnClickOutside);
            document.removeEventListener('keydown', closeUserMenuOnEscape);
        },

        onChange: {
            sidebarOpen:    toggleSidebarOpen,
            viewMode:       toggleViewMode,
            editMode:       toggleEditMode,
            loggedIn:       changeUserLogin,
            userColor:      changeUserColor,
            username:       changeUserColor,
            collabState:    renderPresence,
            // The admin settings dialog re-reads config.json after Apply, which
            // republishes this state — so turning the search bar on or off, or
            // renaming the overview, takes effect without the page reload that a
            // grid/map switch needs.
            config:              applyConfigChange,
            overviewSearchQuery: syncSearchInput,
            storageMode:         rerenderTitle
        },

        /**
         * I am the text, which should be shown in the title bar.
         * @attribute title
         * @type String
         * @writeOnly
         */
        set title(aString) {
            renderTitle(aString);
        },

        /**
         * I am the height of the title bar in pixel.
         * @attribute height
         * @type Number
         * @readOnly
         */
        get height() {
            return FrameTrail.getState('fullscreen') ? 0 : domElement.offsetHeight;
        },

        create: create,
        addActionButton: addActionButton

    };


});
