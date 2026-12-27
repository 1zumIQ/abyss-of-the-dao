import AppKit
import WebKit

// Runs a script in a page of Safari's own engine: safari URL WIDTH HEIGHT SCRIPT.js ANSWER.json
// The script is the body of an async function. It runs once the page is titled `ready`.

let words = CommandLine.arguments
guard words.count == 6, let url = URL(string: words[1]), let width = Double(words[2]),
  let height = Double(words[3])
else {
  print("safari URL WIDTH HEIGHT SCRIPT.js ANSWER.json")
  exit(64)
}

/// Prints what the page complains about.
final class Complaints: NSObject, WKScriptMessageHandler {
  func userContentController(_: WKUserContentController, didReceive message: WKScriptMessage) {
    print("page:", message.body)
  }
}
let complain = """
  const tell = (what) => window.webkit.messageHandlers.complaints.postMessage(String(what));
  const error = console.error; console.error = (...all) => { tell(all.join(' ')); error(...all); };
  addEventListener('error', ({ message }) => tell(message));
  addEventListener('unhandledrejection', ({ reason }) => tell(reason));
  """
let settings = WKWebViewConfiguration()
settings.userContentController.add(Complaints(), name: "complaints")
settings.userContentController.addUserScript(
  WKUserScript(source: complain, injectionTime: .atDocumentStart, forMainFrameOnly: false))

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let frame = NSRect(x: 0, y: 0, width: width, height: height)
let view = WKWebView(frame: frame, configuration: settings)
// It lies at the lower edge of the screen, with a little of it in sight and never in front: out of sight the engine
// would stop its animation frames.
let window = NSWindow(
  contentRect: frame, styleMask: [.borderless], backing: .buffered, defer: false)
window.contentView = view
window.setFrameOrigin(NSPoint(x: 0, y: 40 - height))
window.orderBack(nil)
view.load(URLRequest(url: url))

Task { @MainActor in
  do {
    let script = try String(contentsOfFile: words[4], encoding: .utf8)
    for _ in 0..<150 where view.title != "ready" { try await Task.sleep(for: .milliseconds(200)) }
    let result = try await view.callAsyncJavaScript(
      script, arguments: [:], in: nil, contentWorld: .page)
    try JSONSerialization.data(withJSONObject: result ?? NSNull(), options: .fragmentsAllowed)
      .write(to: URL(fileURLWithPath: words[5]))
    exit(0)
  } catch {
    print("page:", (error as NSError).userInfo["WKJavaScriptExceptionMessage"] ?? error)
    exit(1)
  }
}
app.run()
