import AVFoundation
import MediaPlayer
import UIKit
import WebKit

struct SiteBookmark: Codable, Equatable {
    let name: String
    let url: String
}

final class NativeBridgeController: UIViewController, WKScriptMessageHandler, WKNavigationDelegate, UIGestureRecognizerDelegate {
    private static let homeURL = URL(string: "https://dailyplantlabs.github.io/ipodclassic/")!
    private static let bookmarksKey = "shell.bookmarks"
    private static let allowedHostsKey = "shell.allowedBridgeHosts"
    private static let lastURLKey = "shell.lastURL"
    private static let defaultAllowedHosts = ["dailyplantlabs.github.io", "localhost", "127.0.0.1"]

    private var webView: WKWebView!
    private var volumeView: MPVolumeView!
    private var volumeSlider: UISlider?
    private var volumeObservation: NSKeyValueObservation?
    private var suppressNextVolumeEcho = false
    private var useDarkStatusBar = true

    private let lightImpact = UIImpactFeedbackGenerator(style: .light)
    private let mediumImpact = UIImpactFeedbackGenerator(style: .medium)
    private let heavyImpact = UIImpactFeedbackGenerator(style: .heavy)
    private let notifyFeedback = UINotificationFeedbackGenerator()

    override var preferredStatusBarStyle: UIStatusBarStyle {
        useDarkStatusBar ? .darkContent : .lightContent
    }

    override var prefersStatusBarHidden: Bool {
        true
    }

    override var preferredStatusBarUpdateAnimation: UIStatusBarAnimation {
        .fade
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(hex: "#d4d7dc")

        if UserDefaults.standard.stringArray(forKey: Self.allowedHostsKey) == nil {
            UserDefaults.standard.set(Self.defaultAllowedHosts, forKey: Self.allowedHostsKey)
        }

        setupHiddenVolumeSlider()
        setupWebView()
        setupSiteSwitcherGesture()
        setupRemoteCommands()
        setupSystemObservers()

        lightImpact.prepare()
        mediumImpact.prepare()
        heavyImpact.prepare()
        notifyFeedback.prepare()
    }

    deinit {
        volumeObservation?.invalidate()
        NotificationCenter.default.removeObserver(self)
        webView?.configuration.userContentController.removeScriptMessageHandler(forName: "ipodNative")
    }

    private func setupHiddenVolumeSlider() {
        // Hidden MPVolumeView keeps native OS volume HUD off-screen while controlling real iPhone media volume
        volumeView = MPVolumeView(frame: CGRect(x: -2000, y: -2000, width: 100, height: 40))
        volumeView.alpha = 0.001
        volumeView.isUserInteractionEnabled = false
        view.addSubview(volumeView)
        volumeSlider = volumeView.subviews.first(where: { $0 is UISlider }) as? UISlider
    }

    private func setupWebView() {
        let contentController = WKUserContentController()
        contentController.add(self, name: "ipodNative")

        let config = WKWebViewConfiguration()
        config.userContentController = contentController
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.allowsAirPlayForMediaPlayback = true
        config.allowsPictureInPictureMediaPlayback = true

        webView = WKWebView(frame: view.bounds, configuration: config)
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        webView.navigationDelegate = self
        webView.scrollView.bounces = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.isOpaque = false
        webView.backgroundColor = view.backgroundColor
        webView.scrollView.backgroundColor = view.backgroundColor
        view.addSubview(webView)

        let startURL: URL
        if let saved = UserDefaults.standard.string(forKey: Self.lastURLKey),
           let parsed = URL(string: saved) {
            startURL = parsed
        } else {
            startURL = Self.homeURL
        }
        updateSwipeNavigationPolicy(for: startURL)
        webView.load(URLRequest(url: startURL))
    }

    private func setupSiteSwitcherGesture() {
        let threeFingerTap = UITapGestureRecognizer(target: self, action: #selector(handleThreeFingerTap))
        threeFingerTap.numberOfTouchesRequired = 3
        threeFingerTap.cancelsTouchesInView = false
        threeFingerTap.delegate = self
        view.addGestureRecognizer(threeFingerTap)
    }

    func gestureRecognizer(
        _ gestureRecognizer: UIGestureRecognizer,
        shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer
    ) -> Bool {
        true
    }

    @objc private func handleThreeFingerTap() {
        presentSiteSwitcher()
    }

    private func allowedHosts() -> [String] {
        UserDefaults.standard.stringArray(forKey: Self.allowedHostsKey) ?? Self.defaultAllowedHosts
    }

    private func isBridgeAllowed(_ url: URL?) -> Bool {
        guard let host = url?.host?.lowercased(), !host.isEmpty else { return false }
        return allowedHosts().contains { $0.lowercased() == host }
    }

    private func setHostBridgeAllowed(_ host: String, allowed: Bool) {
        var hosts = allowedHosts().filter { $0.lowercased() != host.lowercased() }
        if allowed {
            hosts.append(host.lowercased())
        }
        UserDefaults.standard.set(hosts, forKey: Self.allowedHostsKey)
        if allowed {
            pushVolumeEvent(AVAudioSession.sharedInstance().outputVolume)
            pushBatteryEvent()
        }
    }

    private func updateSwipeNavigationPolicy(for url: URL?) {
        // Keep swipe-back disabled on iPod Classic so it never conflicts with Click Wheel dragging
        let isIPodHome = url?.host?.lowercased() == "dailyplantlabs.github.io" &&
            (url?.path.lowercased().hasPrefix("/ipodclassic") ?? false)
        webView?.allowsBackForwardNavigationGestures = !isIPodHome
    }

    private func loadBookmarks() -> [SiteBookmark] {
        if let data = UserDefaults.standard.data(forKey: Self.bookmarksKey),
           let decoded = try? JSONDecoder().decode([SiteBookmark].self, from: data),
           !decoded.isEmpty {
            return decoded
        }
        return [SiteBookmark(name: "iPod Classic", url: Self.homeURL.absoluteString)]
    }

    private func saveBookmarks(_ list: [SiteBookmark]) {
        if let data = try? JSONEncoder().encode(list) {
            UserDefaults.standard.set(data, forKey: Self.bookmarksKey)
        }
    }

    private func normalizeURL(_ raw: String) -> URL {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return Self.homeURL }
        if trimmed.lowercased().hasPrefix("http://") || trimmed.lowercased().hasPrefix("https://"),
           let url = URL(string: trimmed) {
            return url
        }
        return URL(string: "https://\(trimmed)") ?? Self.homeURL
    }

    private func loadSite(_ raw: String) {
        let target = normalizeURL(raw)
        UserDefaults.standard.set(target.absoluteString, forKey: Self.lastURLKey)
        updateSwipeNavigationPolicy(for: target)
        webView.load(URLRequest(url: target))
    }

    private func presentSiteSwitcher() {
        guard presentedViewController == nil else { return }
        let sheet = SiteSwitcherViewController(
            currentURL: webView.url?.absoluteString ?? Self.homeURL.absoluteString,
            currentTitle: webView.title ?? "",
            currentHost: webView.url?.host?.lowercased(),
            bridgeAllowed: isBridgeAllowed(webView.url),
            canGoBack: webView.canGoBack,
            canGoForward: webView.canGoForward,
            bookmarks: loadBookmarks()
        )
        sheet.onLoadURL = { [weak self] url in self?.loadSite(url) }
        sheet.onGoBack = { [weak self] in self?.webView.goBack() }
        sheet.onGoForward = { [weak self] in self?.webView.goForward() }
        sheet.onReload = { [weak self] in self?.webView.reload() }
        sheet.onHome = { [weak self] in self?.loadSite(Self.homeURL.absoluteString) }
        sheet.onToggleBridge = { [weak self] host, allowed in
            self?.setHostBridgeAllowed(host, allowed: allowed)
        }
        sheet.onSaveBookmarks = { [weak self] list in
            self?.saveBookmarks(list)
        }
        let nav = UINavigationController(rootViewController: sheet)
        if let p = nav.sheetPresentationController {
            p.detents = [.medium(), .large()]
            p.prefersGrabberVisible = true
        }
        present(nav, animated: true)
    }

    private func setupRemoteCommands() {
        let cc = MPRemoteCommandCenter.shared()
        cc.playCommand.addTarget { [weak self] _ in
            self?.pushMediaAction("play")
            return .success
        }
        cc.pauseCommand.addTarget { [weak self] _ in
            self?.pushMediaAction("pause")
            return .success
        }
        cc.togglePlayPauseCommand.addTarget { [weak self] _ in
            self?.pushMediaAction("toggle")
            return .success
        }
        cc.nextTrackCommand.addTarget { [weak self] _ in
            self?.pushMediaAction("next")
            return .success
        }
        cc.previousTrackCommand.addTarget { [weak self] _ in
            self?.pushMediaAction("prev")
            return .success
        }
    }

    private func pushMediaAction(_ action: String) {
        guard isBridgeAllowed(webView?.url) else { return }
        let js = "window.__IPOD_NATIVE_EVENT__?.({type:'mediaAction',action:'\(action)'});"
        webView?.evaluateJavaScript(js, completionHandler: nil)
    }

    private func setupSystemObservers() {
        UIDevice.current.isBatteryMonitoringEnabled = true
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleBatteryChange),
            name: UIDevice.batteryLevelDidChangeNotification,
            object: nil
        )
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleBatteryChange),
            name: UIDevice.batteryStateDidChangeNotification,
            object: nil
        )

        let session = AVAudioSession.sharedInstance()
        try? session.setActive(true)
        volumeObservation = session.observe(\.outputVolume, options: [.new]) { [weak self] _, change in
            guard let self = self, let newVal = change.newValue else { return }
            DispatchQueue.main.async {
                if self.suppressNextVolumeEcho {
                    self.suppressNextVolumeEcho = false
                    return
                }
                self.pushVolumeEvent(Float(newVal))
            }
        }
    }

    @objc private func handleBatteryChange() {
        pushBatteryEvent()
    }

    private func pushVolumeEvent(_ level: Float) {
        guard isBridgeAllowed(webView?.url) else { return }
        let clamped = max(0, min(1, level))
        let js = String(format: "window.__IPOD_NATIVE_EVENT__?.({type:'volume',level:%.3f});", clamped)
        webView?.evaluateJavaScript(js, completionHandler: nil)
    }

    private func pushBatteryEvent() {
        guard isBridgeAllowed(webView?.url) else { return }
        let rawLevel = UIDevice.current.batteryLevel
        let level = rawLevel < 0 ? 0.85 : max(0, min(1, rawLevel))
        let state = UIDevice.current.batteryState
        let charging = (state == .charging || state == .full)
        let js = String(
            format: "window.__IPOD_NATIVE_EVENT__?.({type:'battery',level:%.3f,charging:%@});",
            level,
            charging ? "true" : "false"
        )
        webView?.evaluateJavaScript(js, completionHandler: nil)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if let url = webView.url {
            UserDefaults.standard.set(url.absoluteString, forKey: Self.lastURLKey)
            updateSwipeNavigationPolicy(for: url)
        }
        if isBridgeAllowed(webView.url) {
            pushVolumeEvent(AVAudioSession.sharedInstance().outputVolume)
            pushBatteryEvent()
        }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        // Security: enforce domain allowlist before accepting any native bridge command
        let sourceURL = message.frameInfo.request.url ?? webView.url
        guard isBridgeAllowed(sourceURL) else { return }

        guard let body = message.body as? [String: Any],
              let action = body["action"] as? String else { return }

        switch action {
        case "setSystemVolume":
            if let num = body["level"] as? Double {
                let target = max(0, min(1, Float(num)))
                DispatchQueue.main.async {
                    if self.volumeSlider == nil {
                        self.volumeSlider = self.volumeView.subviews.first(where: { $0 is UISlider }) as? UISlider
                    }
                    self.suppressNextVolumeEcho = true
                    self.volumeSlider?.value = target
                    self.volumeSlider?.sendActions(for: .valueChanged)
                }
            }

        case "triggerHaptic":
            let level = (body["level"] as? String) ?? "medium"
            let kind = (body["kind"] as? String) ?? "tick"
            DispatchQueue.main.async {
                if kind == "confirm" {
                    self.notifyFeedback.notificationOccurred(.success)
                    self.notifyFeedback.prepare()
                    return
                }
                let intensity: CGFloat = (kind == "tick") ? 0.72 : 1.0
                switch level {
                case "light":
                    self.lightImpact.impactOccurred(intensity: intensity)
                    self.lightImpact.prepare()
                case "strong":
                    self.heavyImpact.impactOccurred(intensity: intensity)
                    self.heavyImpact.prepare()
                default:
                    self.mediumImpact.impactOccurred(intensity: intensity)
                    self.mediumImpact.prepare()
                }
            }

        case "setThemeColor":
            if let hex = body["hex"] as? String, let isLight = body["isLight"] as? Bool {
                DispatchQueue.main.async {
                    let color = UIColor(hex: hex)
                    self.view.backgroundColor = color
                    self.webView.backgroundColor = color
                    self.webView.scrollView.backgroundColor = color
                    self.useDarkStatusBar = isLight
                    self.setNeedsStatusBarAppearanceUpdate()
                }
            }

        case "requestSync":
            DispatchQueue.main.async {
                self.pushVolumeEvent(AVAudioSession.sharedInstance().outputVolume)
                self.pushBatteryEvent()
            }

        case "openSiteSwitcher":
            DispatchQueue.main.async {
                self.presentSiteSwitcher()
            }

        case "setPlaybackState":
            let isPlaying = (body["isPlaying"] as? Bool) ?? false
            let title = (body["title"] as? String) ?? ""
            let artist = (body["artist"] as? String) ?? ""
            let album = (body["album"] as? String) ?? ""
            DispatchQueue.main.async {
                if title.isEmpty {
                    MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
                    return
                }
                MPNowPlayingInfoCenter.default().nowPlayingInfo = [
                    MPMediaItemPropertyTitle: title,
                    MPMediaItemPropertyArtist: artist,
                    MPMediaItemPropertyAlbumTitle: album,
                    MPNowPlayingInfoPropertyPlaybackRate: isPlaying ? 1.0 : 0.0,
                ]
            }

        default:
            break
        }
    }
}

final class SiteSwitcherViewController: UIViewController, UITableViewDataSource, UITableViewDelegate {
    private let currentURL: String
    private let currentTitle: String
    private let currentHost: String?
    private var bridgeAllowed: Bool
    private let canGoBack: Bool
    private let canGoForward: Bool
    private var bookmarks: [SiteBookmark]

    var onLoadURL: ((String) -> Void)?
    var onGoBack: (() -> Void)?
    var onGoForward: (() -> Void)?
    var onReload: (() -> Void)?
    var onHome: (() -> Void)?
    var onToggleBridge: ((String, Bool) -> Void)?
    var onSaveBookmarks: (([SiteBookmark]) -> Void)?

    private let urlField = UITextField()
    private let tableView = UITableView(frame: .zero, style: .insetGrouped)

    init(
        currentURL: String,
        currentTitle: String,
        currentHost: String?,
        bridgeAllowed: Bool,
        canGoBack: Bool,
        canGoForward: Bool,
        bookmarks: [SiteBookmark]
    ) {
        self.currentURL = currentURL
        self.currentTitle = currentTitle
        self.currentHost = currentHost
        self.bridgeAllowed = bridgeAllowed
        self.canGoBack = canGoBack
        self.canGoForward = canGoForward
        self.bookmarks = bookmarks
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        title = "Universal WebView Shell"
        view.backgroundColor = .systemGroupedBackground
        navigationItem.rightBarButtonItem = UIBarButtonItem(
            title: "닫기",
            style: .done,
            target: self,
            action: #selector(closeSheet)
        )

        let stack = UIStackView()
        stack.axis = .vertical
        stack.spacing = 10
        stack.translatesAutoresizingMaskIntoConstraints = false

        // URL Input row
        urlField.text = currentURL
        urlField.placeholder = "https://example.com"
        urlField.borderStyle = .roundedRect
        urlField.keyboardType = .URL
        urlField.autocapitalizationType = .none
        urlField.autocorrectionType = .no
        urlField.clearButtonMode = .whileEditing

        let goButton = UIButton(type: .system)
        goButton.setTitle("이동", for: .normal)
        goButton.titleLabel?.font = .boldSystemFont(ofSize: 14)
        goButton.setContentHuggingPriority(.required, for: .horizontal)
        goButton.addTarget(self, action: #selector(handleGo), for: .touchUpInside)

        let urlRow = UIStackView(arrangedSubviews: [urlField, goButton])
        urlRow.axis = .horizontal
        urlRow.spacing = 8

        // Navigation toolbar
        let backBtn = makeNavButton("← 뒤로", enabled: canGoBack, action: #selector(handleBack))
        let fwdBtn = makeNavButton("→ 앞으로", enabled: canGoForward, action: #selector(handleForward))
        let reloadBtn = makeNavButton("↻ 새로고침", enabled: true, action: #selector(handleReload))
        let homeBtn = makeNavButton("iPod 홈", enabled: true, action: #selector(handleHome))
        let navRow = UIStackView(arrangedSubviews: [backBtn, fwdBtn, reloadBtn, homeBtn])
        navRow.axis = .horizontal
        navRow.distribution = .fillEqually
        navRow.spacing = 6

        stack.addArrangedSubview(urlRow)
        stack.addArrangedSubview(navRow)

        if let host = currentHost {
            let label = UILabel()
            label.text = "네이티브 브릿지 허용 (\(host))"
            label.font = .systemFont(ofSize: 13, weight: .medium)
            let toggle = UISwitch()
            toggle.isOn = bridgeAllowed
            toggle.addTarget(self, action: #selector(handleToggleBridge(_:)), for: .valueChanged)
            let row = UIStackView(arrangedSubviews: [label, toggle])
            row.axis = .horizontal
            row.alignment = .center
            stack.addArrangedSubview(row)
        }

        let addBtn = UIButton(type: .system)
        addBtn.setTitle("+ 현재 사이트 북마크 추가", for: .normal)
        addBtn.contentHorizontalAlignment = .leading
        addBtn.titleLabel?.font = .systemFont(ofSize: 13, weight: .semibold)
        addBtn.addTarget(self, action: #selector(handleAddBookmark), for: .touchUpInside)
        stack.addArrangedSubview(addBtn)

        let hint = UILabel()
        hint.text = "팁: 어느 사이트에서든 화면을 3손가락으로 탭하면 이 메뉴가 열립니다."
        hint.font = .systemFont(ofSize: 11)
        hint.textColor = .secondaryLabel
        hint.numberOfLines = 0
        stack.addArrangedSubview(hint)

        tableView.translatesAutoresizingMaskIntoConstraints = false
        tableView.dataSource = self
        tableView.delegate = self

        view.addSubview(stack)
        view.addSubview(tableView)

        NSLayoutConstraint.activate([
            stack.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 12),
            stack.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 16),
            stack.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -16),
            tableView.topAnchor.constraint(equalTo: stack.bottomAnchor, constant: 8),
            tableView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            tableView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            tableView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])
    }

    private func makeNavButton(_ title: String, enabled: Bool, action: Selector) -> UIButton {
        let btn = UIButton(type: .system)
        btn.setTitle(title, for: .normal)
        btn.titleLabel?.font = .systemFont(ofSize: 12, weight: .semibold)
        btn.isEnabled = enabled
        btn.backgroundColor = .secondarySystemGroupedBackground
        btn.layer.cornerRadius = 8
        btn.heightAnchor.constraint(equalToConstant: 34).isActive = true
        btn.addTarget(self, action: action, for: .touchUpInside)
        return btn
    }

    @objc private func closeSheet() { dismiss(animated: true) }
    @objc private func handleGo() {
        onLoadURL?(urlField.text ?? "")
        dismiss(animated: true)
    }
    @objc private func handleBack() { onGoBack?(); dismiss(animated: true) }
    @objc private func handleForward() { onGoForward?(); dismiss(animated: true) }
    @objc private func handleReload() { onReload?(); dismiss(animated: true) }
    @objc private func handleHome() { onHome?(); dismiss(animated: true) }

    @objc private func handleToggleBridge(_ sender: UISwitch) {
        guard let host = currentHost else { return }
        bridgeAllowed = sender.isOn
        onToggleBridge?(host, sender.isOn)
    }

    @objc private func handleAddBookmark() {
        guard !bookmarks.contains(where: { $0.url == currentURL }) else { return }
        let name = currentTitle.isEmpty ? (currentHost ?? currentURL) : String(currentTitle.prefix(32))
        bookmarks.append(SiteBookmark(name: name, url: currentURL))
        onSaveBookmarks?(bookmarks)
        tableView.reloadData()
    }

    func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int {
        bookmarks.count
    }

    func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
        let cell = tableView.dequeueReusableCell(withIdentifier: "bm") ??
            UITableViewCell(style: .subtitle, reuseIdentifier: "bm")
        let item = bookmarks[indexPath.row]
        cell.textLabel?.text = item.name
        cell.detailTextLabel?.text = item.url
        cell.detailTextLabel?.textColor = .secondaryLabel
        cell.accessoryType = .disclosureIndicator
        return cell
    }

    func tableView(_ tableView: UITableView, didSelectRowAt indexPath: IndexPath) {
        let item = bookmarks[indexPath.row]
        onLoadURL?(item.url)
        dismiss(animated: true)
    }

    func tableView(
        _ tableView: UITableView,
        commit editingStyle: UITableViewCell.EditingStyle,
        forRowAt indexPath: IndexPath
    ) {
        if editingStyle == .delete {
            bookmarks.remove(at: indexPath.row)
            onSaveBookmarks?(bookmarks)
            tableView.deleteRows(at: [indexPath], with: .automatic)
        }
    }
}

private extension UIColor {
    convenience init(hex: String) {
        let cleaned = hex.trimmingCharacters(in: CharacterSet.alphanumerics.inverted)
        var int: UInt64 = 0
        Scanner(string: cleaned).scanHexInt64(&int)
        let r = CGFloat((int >> 16) & 0xFF) / 255.0
        let g = CGFloat((int >> 8) & 0xFF) / 255.0
        let b = CGFloat(int & 0xFF) / 255.0
        self.init(red: r, green: g, blue: b, alpha: 1.0)
    }
}
