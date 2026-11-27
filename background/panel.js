// Toolbar button → sidebar. The analysis UI (popup/popup.html) lives in the
// browser's side panel instead of a popup, so it stays open while you browse
// and follows the active tab (see initTabFollow in popup.js).
//
// Chrome: the sidePanel API opens it on the action click by itself.
// Firefox: sidebar_action in the manifest; the action click toggles it. The
// toggle must run synchronously inside the click handler (user gesture), so
// nothing is awaited before it.

const panelApi = (typeof browser !== 'undefined') ? browser : chrome;

if (panelApi.sidePanel && panelApi.sidePanel.setPanelBehavior) {
  panelApi.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
} else if (panelApi.sidebarAction && panelApi.action) {
  panelApi.action.onClicked.addListener(() => { panelApi.sidebarAction.toggle(); });
}
