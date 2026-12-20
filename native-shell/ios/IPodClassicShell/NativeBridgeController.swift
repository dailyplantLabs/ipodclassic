import AVFoundation
import MediaPlayer
import UIKit
import WebKit

final class NativeBridgeController: UIViewController, WKScriptMessageHandler, WKNavigationDelegate {
    private let targetURL = URL(string: "https://dailyplantlabs.github.io/ipodclassic/")!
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

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(hex: "#d4d7dc")

        setupHiddenVolumeSlider()
        setupWebView()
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

        webView.load(URLRequest(url: targetURL))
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
        let clamped = max(0, min(1, level))
        let js = String(format: "window.__IPOD_NATIVE_EVENT__?.({type:'volume',level:%.3f});", clamped)
        webView?.evaluateJavaScript(js, completionHandler: nil)
    }

    private func pushBatteryEvent() {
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
        pushVolumeEvent(AVAudioSession.sharedInstance().outputVolume)
        pushBatteryEvent()
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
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

        default:
            break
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
