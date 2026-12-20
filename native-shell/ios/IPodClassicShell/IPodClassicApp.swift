import AVFoundation
import SwiftUI

@main
struct IPodClassicApp: App {
    init() {
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playback, mode: .default, options: [])
            try session.setActive(true)
        } catch {
            print("[IPodClassicShell] Audio session setup failed: \(error)")
        }
    }

    var body: some Scene {
        WindowGroup {
            IPodWebViewContainer()
                .ignoresSafeArea()
                .statusBarHidden(true)
        }
    }
}

struct IPodWebViewContainer: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> NativeBridgeController {
        NativeBridgeController()
    }

    func updateUIViewController(_ uiViewController: NativeBridgeController, context: Context) {}
}
