import Capacitor
import UIKit

// SwiftUI owns the window, and a scene delegate that implements scene(_:openURLContexts:) would
// take URL delivery away from App.swift's .onOpenURL, so this only handles the shortcuts that show
// when someone holds the app's icon. They are listed in Info.plist.
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        if let shortcut = connectionOptions.shortcutItem { _ = follow(shortcut) }
    }

    func windowScene(_ windowScene: UIWindowScene, performActionFor shortcutItem: UIApplicationShortcutItem,
                     completionHandler: @escaping (Bool) -> Void) {
        completionHandler(follow(shortcutItem))
    }

    /// Passed on as spotonbid://open/<page>, which src/lib/appShortcuts.ts turns into a page. The
    /// address is only used inside the app: it isn't registered, so no other app can send one.
    private func follow(_ shortcut: UIApplicationShortcutItem) -> Bool {
        guard let url = URL(string: "spotonbid://open/\(shortcut.type)") else { return false }
        SceneDelegateProxy.shared.handle(openURL: url)
        return true
    }
}
