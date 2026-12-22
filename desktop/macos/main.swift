import AppKit
import WebKit

private let appName = "Research Orchestra"
private let smokeTest = CommandLine.arguments.contains("--smoke-test")
private let codexCLI = Bundle.main.resourceURL?.appendingPathComponent("runtime/codex-cli/bin/codex")

private enum InterfaceLanguage: String {
    case chinese = "zh-CN", english = "en"
    static let preference = "ResearchOrchestraLanguage"
    static var current: InterfaceLanguage = {
        guard !smokeTest, let saved = UserDefaults.standard.string(forKey: preference) else { return .chinese }
        return InterfaceLanguage(rawValue: saved) ?? .chinese
    }()
}

private func localized(_ zh: String, _ en: String) -> String {
    InterfaceLanguage.current == .english ? en : zh
}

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
        guard let resources = Bundle.main.resourceURL else { return failed(localized("找不到应用资源。", "Application resources could not be located.")) }
        let runtime = resources.appendingPathComponent("runtime")
        let project = resources.appendingPathComponent("orchestra")
        let deno = runtime.appendingPathComponent("deno")
        let python = runtime.appendingPathComponent("python/bin/python3")
        let main = project.appendingPathComponent("worker/server/main.ts")
        let files = FileManager.default
        guard files.isExecutableFile(atPath: deno.path), files.isExecutableFile(atPath: python.path),
              files.isReadableFile(atPath: main.path) else {
            return failed(localized("应用资源不完整。请重新下载并打开完整的应用。", "The app is incomplete. Download the full app and try again."))
        }

        var env = ProcessInfo.processInfo.environment
        if smokeTest {
            // Avoid existing Codex configuration, studies, jobs or Studio databases.
            let home = files.temporaryDirectory.appendingPathComponent("orchestra-test-" + UUID().uuidString)
            do {
                try files.createDirectory(at: home, withIntermediateDirectories: false, attributes: [.posixPermissions: 0o700])
            } catch { return failed(localized("无法建立测试目录。", "Could not create an isolated test directory.")) }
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
                failed(self.session == nil ? localized("工作台服务未能启动。请检查安装文件和本机数据目录权限。", "The workbench failed to start. Check the installation and local data directory permissions.") : localized("本机工作台连接已中断。", "The local workbench disconnected."))
            }
        }
        output.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let data = handle.availableData
            guard !data.isEmpty else { handle.readabilityHandler = nil; return }
            DispatchQueue.main.async { [weak self] in
                guard let self, !self.stopping, self.session == nil else { return }
                self.handshake.append(data)
                if self.handshake.count > 8192 { return failed(localized("服务返回了无效的启动信息。", "The service returned invalid startup information.")) }
                guard let lineEnd = self.handshake.firstIndex(of: 10) else { return }
                let line = String(decoding: self.handshake.prefix(upTo: lineEnd), as: UTF8.self)
                self.handshake.removeAll()
                guard let text = line.split(whereSeparator: { $0.isWhitespace }).last,
                      let url = URL(string: String(text)), url.host == "127.0.0.1", url.scheme == "http",
                      url.path == "/studio", let port = url.port, (1...65535).contains(port),
                      url.user == nil, url.password == nil, url.query == nil,
                      let hash = url.fragment, hash.hasPrefix("session="),
                      UUID(uuidString: String(hash.dropFirst(8))) != nil else {
                    return failed(localized("无法确认本机工作台地址。", "Could not confirm the local workbench address."))
                }
                self.session = url
                ready(url)
            }
        }
        do { try child.run() } catch { return failed(localized("无法启动内置运行环境。请检查应用是否完整。", "Could not start the bundled runtime. Verify the app installation.")) }
        DispatchQueue.main.asyncAfter(deadline: .now() + 30) { [weak self] in
            if let self, !self.stopping, self.session == nil { failed(localized("本机工作台启动超时。", "The local workbench timed out during startup.")) }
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

private enum WorkbenchTheme: String {
    case system, light, dark
    static let preference = "ResearchOrchestraTheme"
    static var current: WorkbenchTheme = {
        guard !smokeTest, let saved = UserDefaults.standard.string(forKey: preference) else { return .system }
        return WorkbenchTheme(rawValue: saved) ?? .system
    }()
}

// Web content may only change enumerated display preferences. Neither file
// operations, sign-in nor model calls are exposed to page scripts.
private final class PreferenceHandler: NSObject, WKScriptMessageHandler {
    weak var owner: Desktop?
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let origin = message.frameInfo.request.url,
              let value = message.body as? String else { return }
        if message.name == "orchestraLanguage", let language = InterfaceLanguage(rawValue: value) {
            owner?.changeLanguage(language, from: origin)
        } else if message.name == "orchestraTheme", let theme = WorkbenchTheme(rawValue: value) {
            owner?.changeTheme(theme, from: origin)
        }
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
    private var quitting = false
    private var files: [ObjectIdentifier: (URL, String)] = [:]
    private var pages: [(String, String)] { [(localized("概览", "Overview"), "home"), (localized("研究设计", "Study design"), "design"), (localized("数据分析", "Data analysis"), "compare"),
                         (localized("数学研究", "Mathematics"), "math"), (localized("运行与稿件", "Runs & drafts"), "history"), (localized("论文工作室", "Paper studio"), "paper")] }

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
        let status = NSTextField(labelWithString: localized("正在启动本机工作台…", "Starting your local workbench…"))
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
                self?.showFailure(localized("WebKit 离线检查超时。", "WebKit offline check timed out."))
            }
        }
    }

    private func makeView() -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        let handler = PreferenceHandler()
        handler.owner = self
        config.userContentController.add(handler, name: "orchestraLanguage")
        config.userContentController.add(handler, name: "orchestraTheme")
        configurePreferences(config.userContentController)
        let view = WKWebView(frame: .zero, configuration: config)
        view.uiDelegate = self
        view.navigationDelegate = self
        view.allowsBackForwardNavigationGestures = false
        return view
    }

    private func configurePreferences(_ scripts: WKUserContentController) {
        scripts.removeAllUserScripts()
        let code = """
            globalThis.orchestraLocale = '\(InterfaceLanguage.current.rawValue)'
            globalThis.orchestraTheme = '\(WorkbenchTheme.current.rawValue)'
            """
        scripts.addUserScript(WKUserScript(source: code, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }

    fileprivate func changeTheme(_ theme: WorkbenchTheme, from url: URL) {
        guard service.isLocal(url), url.path == "/studio" else { return }
        WorkbenchTheme.current = theme
        if !smokeTest { UserDefaults.standard.set(theme.rawValue, forKey: WorkbenchTheme.preference) }
        configurePreferences(studio.configuration.userContentController)
        studio.evaluateJavaScript("globalThis.orchestraTheme = '\(theme.rawValue)'")
    }

    fileprivate func changeLanguage(_ language: InterfaceLanguage, from url: URL) {
        guard service.isLocal(url), ["/studio", "/"].contains(url.path) else { return }
        useLanguage(language)
    }

    @objc private func toggleLanguage() {
        useLanguage(InterfaceLanguage.current == .english ? .chinese : .english)
    }

    private func useLanguage(_ language: InterfaceLanguage) {
        guard language != InterfaceLanguage.current else { return }
        InterfaceLanguage.current = language
        if !smokeTest { UserDefaults.standard.set(language.rawValue, forKey: InterfaceLanguage.preference) }
        installMenus()
        setLoginTask(loginTask)
        panel?.title = localized("工人面板 · ", "Worker panel · ") + appName
        for view in [studio, panel?.contentView as? WKWebView].compactMap({ $0 }) {
            configurePreferences(view.configuration.userContentController)
            view.evaluateJavaScript("""
                globalThis.orchestraLocale = '\(language.rawValue)';
                window.dispatchEvent(new CustomEvent("orchestra-native-locale", {detail: globalThis.orchestraLocale}));
                """)
        }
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
            panel = window(title: localized("工人面板 · ", "Worker panel · ") + appName, view: list, size: NSSize(width: 1100, height: 810))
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
        guard !quitting else { return .terminateLater }
        guard !smokeTest, service.session != nil else { return .terminateNow }
        quitting = true
        let alert = NSAlert()
        alert.messageText = localized("退出 Research Orchestra？", "Quit Research Orchestra?")
        alert.informativeText = localized("退出会停止工作台及其启动的任务。若已开启自动保存，将先尝试保存恢复副本。未保存的编辑可能丢失。关闭窗口可以保留当前会话。", "Quitting stops the workbench and its tasks. If autosave is on, we'll try to save a recovery copy first. Unsaved edits may be lost. Close the window to keep this session running.")
        alert.addButton(withTitle: localized("取消", "Cancel"))
        alert.addButton(withTitle: localized("退出", "Quit"))
        mainWindow.makeKeyAndOrderFront(nil)
        alert.beginSheetModal(for: mainWindow) { response in
            guard response == .alertSecondButtonReturn else { return self.replyToQuit(false) }
            self.flushBeforeQuit()
        }
        return .terminateLater
    }

    private func replyToQuit(_ quit: Bool) {
        quitting = false
        NSApp.reply(toApplicationShouldTerminate: quit)
    }

    private func flushBeforeQuit() {
        // The timeout and WebKit completion run on the main queue. Only the
        // first can answer this quit request, even after cancellation and retry.
        var finished = false
        func finish(_ saved: Bool) {
            guard !finished else { return }
            finished = true
            if saved { return replyToQuit(true) }
            let alert = NSAlert()
            alert.messageText = localized("无法确认最新改动已保存", "Could not confirm that your edits were saved")
            alert.informativeText = localized("取消退出可返回工作台，手动保存或复制内容。仍要退出可能会丢失最新编辑。", "Cancel to save or copy your work in the workbench. Quitting now may lose recent edits.")
            alert.addButton(withTitle: localized("取消退出", "Cancel Quit"))
            alert.addButton(withTitle: localized("仍要退出", "Quit Anyway"))
            alert.beginSheetModal(for: mainWindow) { response in
                self.replyToQuit(response == .alertSecondButtonReturn)
            }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 5) { finish(false) }
        studio.callAsyncJavaScript("return await globalThis.orchestraFlushRecovery()",
                                   arguments: [:], in: nil, in: .page) { result in
            guard case .success(let value) = result else { return finish(false) }
            finish(value as? Bool == true)
        }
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
        alert.informativeText = localized("重新启动本机服务会重载工作台并停止其任务。如需保留未保存的内容，请先复制到安全位置，再从“工作台”菜单重新连接。", "Restarting reloads the workbench and stops its tasks. Copy unsaved edits to a safe location first, then reconnect from the Workbench menu.")
        alert.addButton(withTitle: localized("稍后", "Later"))
        alert.addButton(withTitle: localized("重新启动", "Restart"))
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
            byID('theme-toggle').click();
            if (!await until(() => window.orchestraTheme !== 'system' &&
                window.orchestraTheme === document.documentElement.dataset.theme)) return 'native theme';
            byID('theme-auto').click();
            if (!await until(() => window.orchestraTheme === 'system')) return 'system theme';
            byID('reference-paste').click();
            byID('batch-input').value = '10.1234/sample';
            byID('batch-check').click();
            if (!await until(() => !byID('batch-commit').disabled)) return 'local references';
            byID('reference-batch').close();
            document.querySelector('nav [data-tab="compare"]').click();
            if (!await until(() => !byID('comparison-open').hidden)) return 'comparison';
            byID('comparison-open').click();
            if (!byID('comparison-dialog').open || !byID('comparison-grid').querySelector('tbody tr')) return 'sample comparison';
            byID('comparison-dialog').close();
            document.querySelector('nav [data-tab="home"]').click();
            byID('walk-start').click();
            if (!await until(() => document.querySelector('[data-sample="QC-05"]'))) return 'sample exercise';
            document.querySelector('[data-sample="QC-05"]').click();
            byID('walk-actions').querySelector('.primary').click();
            if (!await until(() => byID('walk-step').textContent.includes('3 / 3'))) return 'check sample';
            byID('walkthrough').close();
            byID('recipe-paper').click();
            if (!await until(() => !byID('paper-bundle').disabled && !byID('paper-work').hidden)) return 'preview';
            if (!byID('paper-draft').value.includes('3000') || byID('paper-venue').options.length < 1) return 'draft';
            const draft = byID('paper-draft').value, digest = byID('paper-sha').textContent;
            byID('writing-find').click();
            byID('writing-query').value = '3000';
            byID('writing-query').dispatchEvent(new Event('input'));
            if (byID('writing-context').hidden || byID('paper-draft').value !== draft) return 'draft search';
            byID('writing-find').click();
            byID('save-paper').click();
            byID('save-copy').click();
            if (!await until(() => byID('drafts-count').textContent === '1')) return 'save local copy';
            byID('paper-reset').click();
            byID('drafts-open').click();
            if (!await until(() => document.querySelector('.draft-open'))) return 'find local copy';
            document.querySelector('.draft-open').click();
            if (!await until(() => !byID('paper-work').hidden && !byID('paper-bundle').disabled)) return 'restore local copy';
            document.querySelector('[data-language]').click();
            if (!await until(() => window.orchestraLocale === 'en')) return 'native preference';
            if (byID('paper-heading').textContent !== 'Paper studio' || byID('paper-draft').value !== draft ||
                byID('paper-sha').textContent !== digest) return 'language switch';
            byID('paper-read').click();
            byID('paper-reader').querySelector('.reader-ref')?.click();
            if (!byID('case-dialog').open || byID('case-dialog').querySelectorAll('[data-case]').length !== 6) return 'case index';
            byID('case-dialog').close();
            return 'ready';
            """
        studio.callAsyncJavaScript(script, arguments: [:], in: nil, in: .page) { [weak self] result in
            guard let self else { return }
            guard case .success(let value) = result, (value as? String) == "ready" else {
                let stage: String
                if case .success(let value) = result { stage = value as? String ?? "unknown" } else { stage = "webview" }
                return self.finishSmoke(false, "Offline check stopped at " + stage)
            }
            guard InterfaceLanguage.current == .english, NSApp.mainMenu?.items.contains(where: {
                $0.submenu?.title == "Workbench"
            }) == true else {
                return self.finishSmoke(false, "Native menu language")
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
                webView.callAsyncJavaScript("""
                    for (let n = 0; n < 50; n++) {
                        if (document.querySelector('#connection-mode') &&
                            document.documentElement.lang === 'en' &&
                            document.querySelector('h1')?.textContent === 'Worker panel') return 'ready';
                        await new Promise(r => setTimeout(r, 100));
                    }
                    return [document.readyState, document.documentElement.lang, window.orchestraLocale,
                            document.querySelector('h1')?.textContent, Boolean(document.querySelector('#connection-mode'))].join(' / ');
                    """, arguments: [:], in: nil, in: .page) { [weak self] result in
                    guard case .success(let status) = result else {
                        return self?.finishSmoke(false, "Worker panel script") ?? ()
                    }
                    guard status as? String == "ready" else {
                        return self?.finishSmoke(false, "Worker panel · " + String(describing: status)) ?? ()
                    }
                    self?.finishSmoke(true, "WebKit, theme, references, sample comparison, draft search, guided exercise, local draft restore, recovery write and readback, bilingual menus and worker panel, observation index, ZIP export and verified reopen")
                }
            }
            return
        }
        studio.subviews.first { $0.identifier?.rawValue == "startup" }?.removeFromSuperview()
        if smokeTest { checkOffline() }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled, webView === studio {
            showFailure(localized("无法连接到本机工作台。", "Could not connect to the local workbench."))
        }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        if webView === studio { showFailure(localized("工作台页面已停止响应。", "The workbench stopped responding.")) }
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
        alert.addButton(withTitle: localized("取消", "Cancel"))
        alert.addButton(withTitle: localized("确认", "Confirm"))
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
            // Exercise the same file-input boundary as the native picker using
            // the just-downloaded example. No filesystem path enters the page.
            studio.callAsyncJavaScript("""
                const byID = id => document.getElementById(id);
                const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
                const transfer = new DataTransfer();
                transfer.items.add(new File([bytes], 'study.zip', { type: 'application/zip' }));
                byID('paper-reopen').click();
                byID('archive-pin').value = byID('paper-sha').textContent;
                byID('archive-file').files = transfer.files;
                byID('archive-file').dispatchEvent(new Event('change'));
                for (let n = 0; n < 100; n++) {
                    if (!byID('paper-receipt').hidden && !byID('paper-bundle').disabled &&
                        byID('paper-original-sha').textContent === byID('archive-pin').value) return true;
                    await new Promise(r => setTimeout(r, 100));
                }
                return false;
                """, arguments: ["encoded": data.base64EncodedString()], in: nil, in: .page) { [weak self] result in
                guard let self else { return }
                guard case .success(let ready) = result, ready as? Bool == true else {
                    return self.finishSmoke(false, "Reopening the checked archive")
                }
                self.smokeExported = true
                self.checkRecovery()
            }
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

    // Exercise the quit hook after all ZIP and manifest checks. Only a Boolean
    // crosses back to Swift. The private session stays inside the test page.
    private func checkRecovery() {
        studio.callAsyncJavaScript(#"""
            const editor = document.getElementById('paper-draft');
            const expected = editor.value + '\n\nWebKit recovery ' + crypto.randomUUID();
            editor.value = expected;
            editor.dispatchEvent(new Event('input', {bubbles: true}));
            if (!await globalThis.orchestraFlushRecovery()) return false;
            const session = new URLSearchParams(location.hash.slice(1)).get('session');
            async function read(action, body) {
                const response = await fetch('/studio/api/' + action, {
                    method: 'POST', body: JSON.stringify(body),
                    headers: {'Content-Type': 'application/json', 'X-Study-Request': '1', 'X-Study-Session': session}
                });
                if (!response.ok) throw new Error('recovery read failed');
                return response.json();
            }
            const {drafts} = await read('recovery-list', {});
            for (const {id, kind} of drafts) {
                if (kind === 'paper' && (await read('recovery-read', {id})).data.draft === expected) return true;
            }
            return false;
            """#, arguments: [:], in: nil, in: .page) { [weak self] result in
            guard let self else { return }
            guard case .success(let saved) = result, saved as? Bool == true else {
                return self.finishSmoke(false, "Saving and reading the recovery copy")
            }
            self.studio.evaluateJavaScript("document.querySelector('.worker-link').click()")
        }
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
        alert.messageText = localized("无法导出文件", "Could not export file")
        alert.informativeText = localized("请检查目标目录和磁盘空间，再试一次。", "Check the destination and available disk space, then try again.")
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
            return loginNotice(localized("找不到内置 Codex", "Bundled Codex not found"), localized("请检查应用是否完整，或重新下载应用。", "Verify the installation or download the app again."))
        }
        let confirm = NSAlert()
        confirm.messageText = localized("在浏览器中登录 ChatGPT？", "Sign in to ChatGPT in your browser?")
        confirm.informativeText = localized("本应用与本机 Codex CLI 共用登录状态。如果你当前使用 API Key 或其他账号，继续登录可能替换该登录状态。已使用 ChatGPT 登录时无需重复操作。", "This app shares sign-in with the local Codex CLI. Continuing may replace a different account or API key sign-in. Skip this step if you are already signed in with ChatGPT.")
        confirm.addButton(withTitle: localized("取消", "Cancel"))
        confirm.addButton(withTitle: localized("继续登录", "Continue sign-in"))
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
                    self.loginNotice(localized("ChatGPT 登录完成", "Signed in to ChatGPT"), localized("工作台正在重新检查本机 Codex 的登录状态。", "The workbench is checking your local Codex sign-in."))
                } else {
                    self.loginNotice(localized("未完成登录", "Sign-in incomplete"), localized("请检查默认浏览器与网络连接，然后从应用菜单重试。没有切换到 API。", "Check your network and default browser, then retry from the app menu. No API fallback was used."))
                }
            }
        }
        do {
            try task.run()
            setLoginTask(task)
        } catch {
            loginNotice(localized("无法打开登录流程", "Could not start sign-in"), localized("请检查内置 Codex 是否可用。", "Check that the bundled Codex is available."))
            return
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 300) { [weak self, weak task] in
            guard let self, let task, self.loginTask === task, task.isRunning else { return }
            self.cancelLogin()
            self.refreshSubscription()
            self.loginNotice(localized("登录等待超时", "Sign-in timed out"), localized("如需重试，请从应用菜单重新发起登录。", "Start sign-in from the app menu to try again."))
        }
    }

    private func setLoginTask(_ task: Process?) {
        loginTask = task
        loginMenuItem?.title = task == nil ? localized("使用 ChatGPT 登录…", "Sign in with ChatGPT…") : localized("取消 ChatGPT 登录", "Cancel ChatGPT sign-in")
        mainWindow.subtitle = task == nil ? "" : localized("请在默认浏览器中完成登录，可从应用菜单取消", "Finish signing in via the browser. Cancel from the app menu.")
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

    @objc private func draftAction(_ item: NSMenuItem) {
        guard !failed else { return }
        mainWindow.makeKeyAndOrderFront(nil)
        let name = ["orchestra-open-drafts", "orchestra-save-draft", "orchestra-recovery"][item.tag]
        studio.evaluateJavaScript("window.dispatchEvent(new Event('\(name)'))")
    }

    @objc private func archiveAction(_ item: NSMenuItem) {
        guard !failed else { return }
        mainWindow.makeKeyAndOrderFront(nil)
        let action = ["paper-reopen", "paper-bundle", "paper-save"][item.tag]
        studio.evaluateJavaScript("""
            if (!document.querySelector('dialog[open]')) {
                const byId = id => document.getElementById(id);
                if (byId('paper')?.hidden) document.querySelector('nav [data-tab="paper"]')?.click();
                byId('\(action)')?.click();
            }
            """)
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
        item(app, localized("关于 ", "About ") + appName, #selector(NSApplication.orderFrontStandardAboutPanel(_:)))
        item(app, localized("使用 ChatGPT 登录…", "Sign in with ChatGPT…"), #selector(signIn), target: self)
        loginMenuItem = app.items.last
        item(app, localized("切换到 English", "切换到中文 · Chinese"), #selector(toggleLanguage), target: self)
        app.addItem(.separator())
        item(app, localized("隐藏 ", "Hide ") + appName, #selector(NSApplication.hide(_:)), "h")
        item(app, localized("隐藏其他应用", "Hide Others"), #selector(NSApplication.hideOtherApplications(_:)), "h", modifiers: [.command, .option])
        item(app, localized("全部显示", "Show All"), #selector(NSApplication.unhideAllApplications(_:)))
        app.addItem(.separator())
        item(app, localized("退出 ", "Quit ") + appName, #selector(NSApplication.terminate(_:)), "q")

        let file = menu(localized("文件", "File"))
        item(file, localized("自动保存与恢复…", "Autosave & Recovery…"), #selector(draftAction(_:)), "r",
             modifiers: [.command, .option], target: self, tag: 2)
        item(file, localized("本机草稿…", "Local Drafts…"), #selector(draftAction(_:)), "o",
             modifiers: [.command, .shift], target: self)
        item(file, localized("存为本机草稿…", "Save Local Draft…"), #selector(draftAction(_:)), "s",
             modifiers: [.command, .option], target: self, tag: 1)
        file.addItem(.separator())
        item(file, localized("打开研究包…", "Open Study Archive…"), #selector(archiveAction(_:)), "o", target: self)
        item(file, localized("导出研究包…", "Export Study Archive…"), #selector(archiveAction(_:)), "s",
             modifiers: [.command, .shift], target: self, tag: 1)
        item(file, localized("保存正文…", "Save Manuscript…"), #selector(archiveAction(_:)), "s", target: self, tag: 2)

        let edit = menu(localized("编辑", "Edit"))
        item(edit, localized("撤销", "Undo"), Selector(("undo:")), "z")
        item(edit, localized("重做", "Redo"), Selector(("redo:")), "z", modifiers: [.command, .shift])
        edit.addItem(.separator())
        item(edit, localized("剪切", "Cut"), #selector(NSText.cut(_:)), "x")
        item(edit, localized("复制", "Copy"), #selector(NSText.copy(_:)), "c")
        item(edit, localized("粘贴", "Paste"), #selector(NSText.paste(_:)), "v")
        item(edit, localized("全选", "Select All"), #selector(NSText.selectAll(_:)), "a")

        let work = menu(localized("工作台", "Workbench"))
        item(work, localized("搜索功能与命令…", "Find a command…"), #selector(go(_:)), "k", target: self, tag: pages.count)
        work.addItem(.separator())
        for (i, page) in pages.enumerated() {
            item(work, page.0, #selector(go(_:)), String(i + 1), target: self, tag: i)
        }
        work.addItem(.separator())
        item(work, localized("工人面板", "Worker panel"), #selector(showPanel), "7", target: self)
        item(work, localized("重新连接已中断的工作台", "Reconnect to workbench"), #selector(reconnect), target: self)

        let window = menu(localized("窗口", "Window"))
        NSApp.windowsMenu = window
        item(window, localized("最小化", "Minimize"), #selector(NSWindow.performMiniaturize(_:)), "m")
        item(window, localized("关闭窗口", "Close Window"), #selector(NSWindow.performClose(_:)), "w")
        window.addItem(.separator())
        item(window, localized("放大", "Zoom In"), #selector(scale(_:)), "=", target: self, tag: 1)
        item(window, localized("缩小", "Zoom Out"), #selector(scale(_:)), "-", target: self, tag: -1)
        item(window, localized("实际大小", "Actual Size"), #selector(scale(_:)), "0", target: self)
        item(window, localized("切换全屏", "Toggle Full Screen"), #selector(NSWindow.toggleFullScreen(_:)), "f", modifiers: [.command, .control])
        let help = menu(localized("帮助", "Help"))
        item(help, localized("使用指南", "User guide"), #selector(go(_:)), "/", target: self, tag: pages.count + 1)
    }
}

let app = NSApplication.shared
private let delegate = Desktop()
app.setActivationPolicy(smokeTest ? .accessory : .regular)
app.delegate = delegate
app.run()
