import AppKit
import WebKit

private let appName = "Research Orchestra"
private let smokeTest = CommandLine.arguments.contains("--smoke-test")
private let codexCLI = Bundle.main.resourceURL?.appendingPathComponent("runtime/codex-cli/bin/codex")

private func stopChild(_ child: Process, gracePeriod: TimeInterval = 5) {
    guard child.isRunning else { return }
    child.terminate()
    let deadline = Date().addingTimeInterval(gracePeriod)
    while child.isRunning && Date() < deadline {
        RunLoop.current.run(until: Date().addingTimeInterval(0.025))
    }
    if child.isRunning {
        Darwin.kill(child.processIdentifier, SIGKILL)
        child.waitUntilExit()
    }
}

// The service supplies the launching window a one-time random loopback origin.
// Parse that URL from the child's pipe only. Never copy it to logs, workspace
// files, browser history, clipboard or the native window title.
private final class StudioService {
    private let child = Process()
    private let output = Pipe()
    private var stopping = false
    private var handshake = Data()
    private(set) var session: URL?
    private(set) var temporaryHome: URL?

    func start(ready: @escaping (URL) -> Void, failed: @escaping (String) -> Void) {
        guard let resources = Bundle.main.resourceURL else { return failed("找不到应用资源。") }
        let runtime = resources.appendingPathComponent("runtime")
        let project = resources.appendingPathComponent("orchestra")
        let deno = runtime.appendingPathComponent("deno")
        let python = runtime.appendingPathComponent("python/bin/python3")
        let main = project.appendingPathComponent("worker/server/main.ts")
        let files = FileManager.default
        guard files.isExecutableFile(atPath: deno.path), files.isExecutableFile(atPath: python.path),
              files.isReadableFile(atPath: main.path) else {
            return failed("应用资源不完整。请重新下载并打开完整的应用。")
        }

        var env = ProcessInfo.processInfo.environment
        if smokeTest {
            // Avoid existing Codex configuration, studies, jobs or Studio databases.
            let home = files.temporaryDirectory.appendingPathComponent("orchestra-test-" + UUID().uuidString)
            do {
                try files.createDirectory(at: home, withIntermediateDirectories: false, attributes: [.posixPermissions: 0o700])
            } catch { return failed("无法建立测试目录。") }
            temporaryHome = home
            env = ["HOME": home.path, "TMPDIR": home.path, "DENO_DIR": home.appendingPathComponent("deno").path,
                   "DS_WORKERS_HOME": home.appendingPathComponent("studies").path,
                   "DS_WORKERS_CODEX": home.appendingPathComponent("no-models").path,
                   "PAPER_ORCHESTRA_PLUGIN_DATA": home.appendingPathComponent("studio").path,
                   "PAPER_ORCHESTRA_DB": home.appendingPathComponent("test.db").path]
        }
        let home = env["HOME"] ?? NSHomeDirectory()
        var paths = [python.deletingLastPathComponent().path, runtime.path,
                     runtime.appendingPathComponent("codex-cli/bin").path, "/opt/homebrew/bin",
                     "/usr/local/bin", home + "/.local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"]
        if let inherited = env["PATH"] {
            paths += inherited.split(separator: ":").map(String.init).filter { $0.hasPrefix("/") }
        }
        env["PATH"] = paths.joined(separator: ":")
        env["ORCHESTRA_PYTHON"] = python.path
        if !smokeTest, let codexCLI {
            // Use the same executable and Codex profile for dispatch and native sign-in.
            env["DS_WORKERS_CODEX"] = codexCLI.path
        }
        env["DENO_NO_UPDATE_CHECK"] = "1"
        env["PYTHONDONTWRITEBYTECODE"] = "1"
        env["RO_CHATGPT_ONLY"] = "1"
        env["DS_WORKERS_PANEL_OPEN"] = "0"
        for key in ["OPENAI_API_KEY", "CODEX_API_KEY", "OPENAI_BASE_URL", "PYTHONHOME", "PYTHONPATH",
                    "DS_WORKERS_ENGINE", "DS_WORKERS_MODEL", "DS_WORKERS_CUSTOM_ENGINES", "DS_WORKERS_DEPTH"] {
            env.removeValue(forKey: key)
        }
        child.executableURL = deno
        child.arguments = ["run", "--no-config", "-A", main.path, "--studio"]
        child.currentDirectoryURL = project
        child.environment = env
        child.standardInput = FileHandle.nullDevice
        child.standardOutput = output
        child.standardError = FileHandle.nullDevice
        child.terminationHandler = { [weak self] _ in
            DispatchQueue.main.async { [weak self] in
                guard let self, !self.stopping else { return }
                failed(self.session == nil ? "工作台服务未能启动。请检查安装文件和本机数据目录权限。" : "本机工作台连接已中断。")
            }
        }
        output.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let data = handle.availableData
            guard !data.isEmpty else { handle.readabilityHandler = nil; return }
            DispatchQueue.main.async { [weak self] in
                guard let self, !self.stopping, self.session == nil else { return }
                self.handshake.append(data)
                if self.handshake.count > 8192 { return failed("服务返回了无效的启动信息。") }
                guard let lineEnd = self.handshake.firstIndex(of: 10) else { return }
                let line = String(decoding: self.handshake.prefix(upTo: lineEnd), as: UTF8.self)
                self.handshake.removeAll()
                guard let text = line.split(whereSeparator: { $0.isWhitespace }).last,
                      let url = URL(string: String(text)), url.host == "127.0.0.1", url.scheme == "http",
                      url.path == "/studio", let port = url.port, (1...65535).contains(port),
                      url.user == nil, url.password == nil, url.query == nil,
                      let hash = url.fragment, hash.hasPrefix("session="),
                      UUID(uuidString: String(hash.dropFirst(8))) != nil else {
                    return failed("无法确认本机工作台地址。")
                }
                self.session = url
                ready(url)
            }
        }
        do { try child.run() } catch { return failed("无法启动内置运行环境。请检查应用是否完整。") }
        DispatchQueue.main.asyncAfter(deadline: .now() + 30) { [weak self] in
            if let self, !self.stopping, self.session == nil { failed("本机工作台启动超时。") }
        }
    }

    func isLocal(_ url: URL) -> Bool {
        guard let session else { return false }
        return url.scheme == session.scheme && url.host == session.host && url.port == session.port
            && url.user == nil && url.password == nil
    }

    func stop() {
        guard !stopping else { return }
        stopping = true
        output.fileHandleForReading.readabilityHandler = nil
        stopChild(child) // Deno's SIGTERM handler gracefully closes its HTTP service and owned workers.
        if let temporaryHome { try? FileManager.default.removeItem(at: temporaryHome) }
    }
}

private final class Desktop: NSObject, NSApplicationDelegate, NSWindowDelegate,
                             WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    private var service = StudioService()
    private var mainWindow: NSWindow!
    private var panel: NSWindow?
    private var studio: WKWebView!
    private var failed = false
    private var loginTask: Process?
    private var loginMenuItem: NSMenuItem?
    private var signals: [DispatchSourceSignal] = []
    private var smokeExported = false
    private var files: [ObjectIdentifier: (URL, String)] = [:]
    private let pages = [("概览", "home"), ("研究设计", "design"), ("数据分析", "compare"),
                         ("数学研究", "math"), ("运行与稿件", "history"), ("论文工作室", "paper")]

    func applicationDidFinishLaunching(_ notification: Notification) {
        installMenus()
        studio = makeView()
        mainWindow = window(title: appName, view: studio, size: NSSize(width: 1390, height: 900))
        let splash = NSStackView()
        splash.orientation = .vertical
        splash.spacing = 14
        let mark = NSImageView()
        if let url = Bundle.main.resourceURL?.appendingPathComponent("orchestra/worker/server/studio/assets/mark.png") {
            mark.image = NSImage(contentsOf: url)
        }
        mark.imageScaling = .scaleProportionallyUpOrDown
        mark.widthAnchor.constraint(equalToConstant: 110).isActive = true
        mark.heightAnchor.constraint(equalToConstant: 110).isActive = true
        let name = NSTextField(labelWithString: appName)
        name.font = .systemFont(ofSize: 22, weight: .semibold)
        let status = NSTextField(labelWithString: "正在启动本机工作台…")
        status.textColor = .secondaryLabelColor
        for view in [mark, name, status] { splash.addArrangedSubview(view) }
        splash.translatesAutoresizingMaskIntoConstraints = false
        studio.addSubview(splash)
        NSLayoutConstraint.activate([splash.centerXAnchor.constraint(equalTo: studio.centerXAnchor),
                                     splash.centerYAnchor.constraint(equalTo: studio.centerYAnchor)])
        splash.identifier = NSUserInterfaceItemIdentifier("startup")
        if !smokeTest {
            mainWindow.setFrameAutosaveName("ResearchOrchestraMain")
            mainWindow.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
        }
        startService()
        // A normal quit passes through AppKit. Also reap the owned service
        // when a terminal or the macOS session ends the host with a signal.
        for number in [SIGINT, SIGTERM] {
            Darwin.signal(number, SIG_IGN)
            let signal = DispatchSource.makeSignalSource(signal: number, queue: .main)
            signal.setEventHandler { [weak self] in
                self?.cleanup()
                Darwin.exit(128 + number)
            }
            signals.append(signal)
            signal.resume()
        }
    }

    private func startService() {
        failed = false
        service.start(ready: { [weak self] url in
            self?.studio.load(URLRequest(url: url))
        }, failed: { [weak self] message in self?.showFailure(message) })
        if smokeTest {
            DispatchQueue.main.asyncAfter(deadline: .now() + 60) { [weak self] in
                self?.showFailure("WebKit 离线检查超时。")
            }
        }
    }

    private func makeView() -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        let view = WKWebView(frame: .zero, configuration: config)
        view.uiDelegate = self
        view.navigationDelegate = self
        view.allowsBackForwardNavigationGestures = false
        return view
    }

    private func window(title: String, view: WKWebView, size: NSSize) -> NSWindow {
        let bounds = NSScreen.main?.visibleFrame.size ?? size
        let rect = NSRect(x: 0, y: 0, width: min(size.width, bounds.width - 30),
                          height: min(size.height, bounds.height - 52))
        let win = NSWindow(contentRect: rect, styleMask: [.titled, .closable, .miniaturizable, .resizable],
                           backing: .buffered, defer: false)
        win.isReleasedWhenClosed = false
        win.isRestorable = false
        win.contentMinSize = NSSize(width: 620, height: 460)
        win.title = title
        win.delegate = self
        win.contentView = view
        win.center()
        return win
    }

    @objc private func showPanel() {
        guard let session = service.session, !failed else { return }
        if panel == nil {
            let list = makeView()
            panel = window(title: "工人面板 · " + appName, view: list, size: NSSize(width: 1100, height: 810))
            if let url = URL(string: "/", relativeTo: session)?.absoluteURL { list.load(URLRequest(url: url)) }
        }
        if !smokeTest { panel?.makeKeyAndOrderFront(nil) }
    }

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        if sender === mainWindow {
            sender.orderOut(nil)
            return false // Reopen the same session via the Dock, including in-flight tasks and drafts.
        }
        return true
    }

    func windowWillClose(_ notification: Notification) {
        if let win = notification.object as? NSWindow, win === panel { panel = nil }
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        mainWindow.makeKeyAndOrderFront(nil)
        return true
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        if !smokeTest && !failed && service.session != nil {
            let alert = NSAlert()
            alert.messageText = "退出 Research Orchestra？"
            alert.informativeText = "退出将停止本次打开的工作台和它启动的任务，未保存的编辑会丢失。关闭窗口可以保留当前会话。"
            alert.addButton(withTitle: "取消")
            alert.addButton(withTitle: "退出")
            if alert.runModal() != .alertSecondButtonReturn { return .terminateCancel }
        }
        return .terminateNow
    }

    func applicationWillTerminate(_ notification: Notification) { cleanup() }

    private func cleanup() {
        cancelLogin()
        service.stop()
        for (file, _) in files.values { try? FileManager.default.removeItem(at: file.deletingLastPathComponent()) }
        files.removeAll()
    }

    private func showFailure(_ text: String) {
        guard !failed else { return }
        failed = true
        if smokeTest { return finishSmoke(false, text) }
        let alert = NSAlert()
        alert.messageText = text
        alert.informativeText = "重新启动本机服务会重载工作台并停止其任务。如需保留未保存的内容，请先复制到安全位置，再从“工作台”菜单重新连接。"
        alert.addButton(withTitle: "稍后")
        alert.addButton(withTitle: "重新启动")
        if alert.runModal() == .alertSecondButtonReturn { reconnect() }
    }

    @objc private func reconnect() {
        guard failed else { return }
        panel?.close()
        service.stop()
        service = StudioService()
        mainWindow.makeKeyAndOrderFront(nil)
        startService()
    }

    @objc func validateMenuItem(_ item: NSMenuItem) -> Bool {
        if item.action == #selector(reconnect) { return failed }
        if item.action == #selector(signIn) { return !smokeTest }
        return true
    }

    private func finishSmoke(_ passed: Bool, _ text: String) {
        service.stop()
        print((passed ? "PASS " : "FAIL ") + text)
        fflush(stdout)
        Darwin.exit(passed ? 0 : 1)
    }

    // Real WebKit + Python input preparation. The demo never dispatches workers.
    private func checkOffline() {
        let script = """
            const byID = id => document.getElementById(id);
            async function until(test) {
                for(let n = 0; n < 100; n++) {
                    if(test()) return true;
                    await new Promise(r => setTimeout(r,100));
                }
                return false;
            }
            if (!await until(() => !byID('inspect').disabled && !byID('recipe-paper').disabled)) return 'home';
            if (!byID('sample-result').textContent.includes('3') || !byID('venue-count').textContent) return 'analysis';
            byID('recipe-paper').click();
            if (!await until(() => !byID('paper-bundle').disabled && !byID('paper-work').hidden)) return 'preview';
            if (!byID('paper-draft').value.includes('3000') || byID('paper-venue').options.length < 1) return 'draft';
            return 'ready';
            """
        studio.callAsyncJavaScript(script, arguments: [:], in: nil, in: .page) { [weak self] result in
            guard let self else { return }
            guard case .success(let value) = result, (value as? String) == "ready" else {
                let stage: String
                if case .success(let value) = result { stage = value as? String ?? "unknown" } else { stage = "webview" }
                return self.finishSmoke(false, "Offline check stopped at " + stage)
            }
            self.studio.evaluateJavaScript("""
                document.getElementById('paper-bundle').click();
                document.getElementById('confirm-yes').click();
                """)
            DispatchQueue.main.asyncAfter(deadline: .now() + 16) { [weak self] in
                if let self, !self.smokeExported { self.finishSmoke(false, "ZIP download timed out") }
            }
        }
    }

    // Keep the private Studio session in its original window. External source
    // links are opened by macOS only in response to a deliberate link click.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url, let session = service.session else { return decisionHandler(.cancel) }
        if url.scheme == "blob", action.shouldPerformDownload,
           let source = URL(string: String(url.absoluteString.dropFirst("blob:".count))),
           service.isLocal(source) {
            return decisionHandler(.download)
        }
        if service.isLocal(url) {
            if url.path == "/" && webView === studio {
                showPanel()
                return decisionHandler(.cancel)
            }
            if url.path == "/studio" && webView !== studio {
                mainWindow.makeKeyAndOrderFront(nil)
                return decisionHandler(.cancel)
            }
            if (webView === studio && url == session) ||
                (webView !== studio && url.path == "/" && url.fragment == nil) {
                return decisionHandler(.allow)
            }
        } else if action.navigationType == .linkActivated, url.scheme == "https",
                  url.host != nil, url.user == nil, url.password == nil, !smokeTest {
            NSWorkspace.shared.open(url)
        }
        decisionHandler(.cancel)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if webView !== studio {
            if smokeTest && smokeExported {
                webView.evaluateJavaScript("!!document.querySelector('#connection-mode')") { [weak self] result, _ in
                    self?.finishSmoke(result as? Bool == true, "WebKit, paired analysis, Studio template preview, ZIP download and worker panel")
                }
            }
            return
        }
        studio.subviews.first { $0.identifier?.rawValue == "startup" }?.removeFromSuperview()
        if smokeTest { checkOffline() }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled, webView === studio {
            showFailure("无法连接到本机工作台。")
        }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        if webView === studio { showFailure("工作台页面已停止响应。") }
        else { panel?.close() }
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor ([URL]?) -> Void) {
        guard !smokeTest, let window = webView.window else { return completionHandler(nil) }
        let picker = NSOpenPanel()
        picker.allowsMultipleSelection = parameters.allowsMultipleSelection
        picker.canChooseFiles = true
        picker.canChooseDirectories = false
        picker.beginSheetModal(for: window) { response in
            completionHandler(response == .OK ? picker.urls : nil)
        }
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor () -> Void) {
        if !smokeTest {
            let notice = NSAlert()
            notice.messageText = message
            notice.runModal()
        }
        completionHandler()
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor (Bool) -> Void) {
        guard !smokeTest else { return completionHandler(false) }
        let alert = NSAlert()
        alert.messageText = message
        alert.addButton(withTitle: "取消")
        alert.addButton(withTitle: "确认")
        completionHandler(alert.runModal() == .alertSecondButtonReturn)
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
                  suggestedFilename: String, completionHandler: @escaping @MainActor (URL?) -> Void) {
        // WebKit requires a nonexistent file. Stage the Blob before prompting
        // for a destination, leaving an existing file intact until Save.
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("ro-" + UUID().uuidString)
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false,
                                                    attributes: [.posixPermissions: 0o700])
            let staged = folder.appendingPathComponent("item")
            let name = (suggestedFilename as NSString).lastPathComponent
            files[ObjectIdentifier(download)] = (staged, name)
            completionHandler(staged)
        } catch {
            completionHandler(nil)
            exportProblem()
        }
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard let (file, name) = files.removeValue(forKey: ObjectIdentifier(download)) else { return }
        defer { try? FileManager.default.removeItem(at: file.deletingLastPathComponent()) }
        if smokeTest {
            guard let data = try? Data(contentsOf: file), data.starts(with: [0x50, 0x4b, 0x03, 0x04]),
                  data.range(of: Data("data/manuscript.tex".utf8)) != nil else {
                return finishSmoke(false, "Invalid ZIP download")
            }
            smokeExported = true
            studio.evaluateJavaScript("document.querySelector('.worker-link').click()")
            return
        }
        let save = NSSavePanel()
        save.nameFieldStringValue = name
        save.canCreateDirectories = true
        guard save.runModal() == .OK, let url = save.url else { return }
        do {
            let data = try Data(contentsOf: file, options: .mappedIfSafe)
            try data.write(to: url, options: .atomic)
        } catch { exportProblem() }
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        if let (file, _) = files.removeValue(forKey: ObjectIdentifier(download)) {
            try? FileManager.default.removeItem(at: file.deletingLastPathComponent())
        }
        if (error as NSError).code != NSURLErrorCancelled { exportProblem() }
    }

    private func exportProblem() {
        if smokeTest { return finishSmoke(false, "download") }
        let alert = NSAlert()
        alert.messageText = "无法导出文件"
        alert.informativeText = "请检查目标目录和磁盘空间，再试一次。"
        alert.runModal()
    }

    // Sign-in is a native menu action, never a web message or a startup task.
    // The official CLI alone handles the browser callback and account storage.
    @objc private func signIn() {
        guard !smokeTest else { return }
        if loginTask != nil {
            cancelLogin()
            refreshSubscription()
            return
        }
        guard let cli = codexCLI, FileManager.default.isExecutableFile(atPath: cli.path) else {
            return loginNotice("找不到内置 Codex", "请检查应用是否完整，或重新下载应用。")
        }
        let confirm = NSAlert()
        confirm.messageText = "在浏览器中登录 ChatGPT？"
        confirm.informativeText = "本应用与本机 Codex CLI 共用登录状态。如果你当前使用 API Key 或其他账号，继续登录可能替换该登录状态。已使用 ChatGPT 登录时无需重复操作。"
        confirm.addButton(withTitle: "取消")
        confirm.addButton(withTitle: "继续登录")
        guard confirm.runModal() == .alertSecondButtonReturn else { return }

        let task = Process()
        task.executableURL = cli
        task.arguments = ["-c", "forced_login_method=\"chatgpt\"", "-c", "model_provider=\"openai\"", "login"]
        task.currentDirectoryURL = cli.deletingLastPathComponent()
        let keys = Set(["HOME", "USER", "LOGNAME", "CODEX_HOME", "TMPDIR", "LANG", "LC_ALL", "LC_CTYPE",
                        "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "SSL_CERT_FILE", "SSL_CERT_DIR"])
        var env = ProcessInfo.processInfo.environment.filter { keys.contains($0.key) }
        env["PATH"] = cli.deletingLastPathComponent().path + ":/usr/bin:/bin:/usr/sbin:/sbin"
        task.environment = env
        // OAuth URLs, codes and account details never pass through AppKit.
        task.standardInput = FileHandle.nullDevice
        task.standardOutput = FileHandle.nullDevice
        task.standardError = FileHandle.nullDevice
        task.terminationHandler = { [weak self] finished in
            DispatchQueue.main.async { [weak self] in
                guard let self, self.loginTask === finished else { return }
                self.setLoginTask(nil)
                self.refreshSubscription()
                if finished.terminationStatus == 0 {
                    self.loginNotice("ChatGPT 登录完成", "工作台正在重新检查本机 Codex 的登录状态。")
                } else {
                    self.loginNotice("未完成登录", "请检查默认浏览器与网络连接，然后从应用菜单重试。没有切换到 API。")
                }
            }
        }
        do {
            try task.run()
            setLoginTask(task)
        } catch {
            loginNotice("无法打开登录流程", "请检查内置 Codex 是否可用。")
            return
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 300) { [weak self, weak task] in
            guard let self, let task, self.loginTask === task, task.isRunning else { return }
            self.cancelLogin()
            self.refreshSubscription()
            self.loginNotice("登录等待超时", "如需重试，请从应用菜单重新发起登录。")
        }
    }

    private func setLoginTask(_ task: Process?) {
        loginTask = task
        loginMenuItem?.title = task == nil ? "使用 ChatGPT 登录…" : "取消 ChatGPT 登录"
        mainWindow.subtitle = task == nil ? "" : "请在默认浏览器中完成登录，可从应用菜单取消"
    }

    private func cancelLogin() {
        guard let task = loginTask else { return }
        setLoginTask(nil)
        stopChild(task, gracePeriod: 2)
    }

    private func refreshSubscription() {
        guard !failed, service.session != nil else { return }
        studio.evaluateJavaScript("document.getElementById('subscription-check')?.click()")
    }

    private func loginNotice(_ title: String, _ message: String) {
        let notice = NSAlert()
        notice.messageText = title
        notice.informativeText = message
        notice.runModal()
    }

    // Native shortcuts only access known UI actions. No arbitrary commands,
    // local paths or script bridges are exposed to the web document.
    @objc private func go(_ item: NSMenuItem) {
        mainWindow.makeKeyAndOrderFront(nil)
        let selector = item.tag < pages.count
            ? "nav [data-tab='\(pages[item.tag].1)']"
            : (item.tag == pages.count ? "#command-open" : "#about-open")
        studio.evaluateJavaScript("if (!document.querySelector('dialog[open]')) document.querySelector(\"\(selector)\")?.click()")
    }

    @objc private func scale(_ item: NSMenuItem) {
        guard let view = NSApp.keyWindow?.contentView as? WKWebView else { return }
        view.pageZoom = item.tag == 0 ? 1 : min(1.8, max(0.7, view.pageZoom + 0.1 * CGFloat(item.tag)))
    }

    private func installMenus() {
        let bar = NSMenu()
        NSApp.mainMenu = bar
        func menu(_ title: String) -> NSMenu {
            let submenu = NSMenu(title: title)
            let item = NSMenuItem()
            bar.addItem(item)
            item.submenu = submenu
            return submenu
        }
        func item(_ menu: NSMenu, _ title: String, _ action: Selector, _ key: String = "",
                  modifiers: NSEvent.ModifierFlags = .command, target: AnyObject? = nil, tag: Int = 0) {
            let item = menu.addItem(withTitle: title, action: action, keyEquivalent: key)
            item.keyEquivalentModifierMask = modifiers
            item.target = target
            item.tag = tag
        }
        let app = menu(appName)
        item(app, "关于 " + appName, #selector(NSApplication.orderFrontStandardAboutPanel(_:)))
        item(app, "使用 ChatGPT 登录…", #selector(signIn), target: self)
        loginMenuItem = app.items.last
        app.addItem(.separator())
        item(app, "隐藏 " + appName, #selector(NSApplication.hide(_:)), "h")
        item(app, "隐藏其他应用", #selector(NSApplication.hideOtherApplications(_:)), "h", modifiers: [.command, .option])
        item(app, "全部显示", #selector(NSApplication.unhideAllApplications(_:)))
        app.addItem(.separator())
        item(app, "退出 " + appName, #selector(NSApplication.terminate(_:)), "q")

        let edit = menu("编辑")
        item(edit, "撤销", Selector(("undo:")), "z")
        item(edit, "重做", Selector(("redo:")), "z", modifiers: [.command, .shift])
        edit.addItem(.separator())
        item(edit, "剪切", #selector(NSText.cut(_:)), "x")
        item(edit, "复制", #selector(NSText.copy(_:)), "c")
        item(edit, "粘贴", #selector(NSText.paste(_:)), "v")
        item(edit, "全选", #selector(NSText.selectAll(_:)), "a")

        let work = menu("工作台")
        item(work, "搜索功能与命令…", #selector(go(_:)), "k", target: self, tag: pages.count)
        work.addItem(.separator())
        for (i, page) in pages.enumerated() {
            item(work, page.0, #selector(go(_:)), String(i + 1), target: self, tag: i)
        }
        work.addItem(.separator())
        item(work, "工人面板", #selector(showPanel), "7", target: self)
        item(work, "重新连接已中断的工作台", #selector(reconnect), target: self)

        let window = menu("窗口")
        NSApp.windowsMenu = window
        item(window, "最小化", #selector(NSWindow.performMiniaturize(_:)), "m")
        item(window, "关闭窗口", #selector(NSWindow.performClose(_:)), "w")
        window.addItem(.separator())
        item(window, "放大", #selector(scale(_:)), "=", target: self, tag: 1)
        item(window, "缩小", #selector(scale(_:)), "-", target: self, tag: -1)
        item(window, "实际大小", #selector(scale(_:)), "0", target: self)
        item(window, "切换全屏", #selector(NSWindow.toggleFullScreen(_:)), "f", modifiers: [.command, .control])
        let help = menu("帮助")
        item(help, "使用指南", #selector(go(_:)), "/", target: self, tag: pages.count + 1)
    }
}

let app = NSApplication.shared
private let delegate = Desktop()
app.setActivationPolicy(smokeTest ? .accessory : .regular)
app.delegate = delegate
app.run()
