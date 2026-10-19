# Tauri external authentication: remaining device acceptance

The external relay was released with Wiki V5.2-0726. Its current behavior and
security contracts belong to the
[Discord authentication specification](../architecture/discord-auth-spec.md),
[Applause widget specification](../architecture/applause-iframe-widget-spec.md),
[Applause integration guide](../guides/daoyuan-applause.md), and
[term-widget guide](../guides/tavern-term-widget.md).

Remaining validation:

- Installed macOS TauriTavern: the explicit login action opens the system browser
  without crashing or creating a sized embedded WebView; returning completes
  the original iframe session.
- Real iOS device: the system browser opens, returning completes login, and a
  reload recovers the session in the same top-level partition.
- Target WKWebView: verify actual Partitioned Cookie support. Report platform
  limitations without introducing JS-readable bearer tokens or weakening
  HttpOnly, origin, source or URL validation.
- Confirm the external Redis provider CAS/KEEPTTL/GETDEL contract through the
  existing opt-in runner in an explicitly authorized disposable namespace.

Playwright fixtures and WebKit scripting tests do not substitute for these
installed-device journeys. Related CSP/device acceptance is recorded in
[TauriTavern embed acceptance](../archive/ios-tauritavern.md). Wiki routes must
be deployed before explicit applause/term-widget Scripts releases; ordinary
builds do not publish CDN assets. This note does not authorize remote writes,
pushes, deployments or changes to the TauriTavern repository.
