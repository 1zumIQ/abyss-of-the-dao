# TauriTavern embed acceptance

The 2026-09-13 investigation found that `frame-ancestors *` did not match the
custom `tauri://localhost` parent. Workshop character/lore embeds and the Wiki
applause embed could not send their ready handshake and reached the Widget
load-timeout fallback. The image-based exit-IP surface still loaded.

Both apps explicitly permit `frame-ancestors * tauri://localhost` through their
existing response-header configuration. Admin embedding restrictions, auth,
message validation and ordinary host behavior remain unchanged. The
[CSP source matching specification](https://www.w3.org/TR/CSP/#match-url-to-source-expression)
explains the custom-scheme boundary.

The original four focused header/admin-boundary tests passed. A standalone
macOS WKWebView comparison used a `tauri://localhost` parent, identical iframe
sandbox and two local pages differing only in CSP: the old policy prevented the
handshake; the new policy returned it. Both platform builds and changed-file lint
passed. This is CSP evidence, not installed-device or Production acceptance.

Outstanding acceptance requires installed macOS TauriTavern and a real iOS
journey for character/lore embeds and login after both Wiki and Workshop releases.
Scripts assets do not need a release for this header change. The independent
`status.daoyuan.mayuworld.com` badge has separate CSP ownership outside this
repository; its host policy must be validated independently. Deployment status
must be checked from the actual target environment rather than inferred from
this retained acceptance note.
