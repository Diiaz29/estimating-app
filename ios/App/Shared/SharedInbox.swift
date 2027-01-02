import Foundation

/// The folder that both the app and its Share button can open. Files wait here until someone
/// opens SpotOn Bid and adds them to Receipts.
enum SharedInbox {
    static let group = "group.com.spotonbid.app"
    static let maxBytes = 25_000_000

    static var folder: URL? {
        guard let home = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) else { return nil }
        let folder = home.appendingPathComponent("SharedFiles", isDirectory: true)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true,
                                                 attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
        return folder
    }

    /// Oldest first. Each file is kept as "<when it was shared>_<short id>_<its own name>".
    static func files() -> [URL] {
        guard let folder else { return [] }
        let found = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []
        return found.sorted { $0.lastPathComponent < $1.lastPathComponent }
    }

    /// Only ever a file in the folder, whatever name is asked for.
    static func file(_ id: String) -> URL? { files().first { $0.lastPathComponent == id } }

    static func name(of file: URL) -> String {
        file.lastPathComponent.split(separator: "_", maxSplits: 2).last.map(String.init) ?? file.lastPathComponent
    }

    static func add(_ data: Data, named name: String) throws {
        guard let folder else { throw CocoaError(.fileNoSuchFile) }
        let safe = name.replacingOccurrences(of: "/", with: "-").suffix(80)
        let id = String(format: "%013.0f_%@_%@", Date().timeIntervalSince1970 * 1000, String(UUID().uuidString.prefix(8)), String(safe))
        try data.write(to: folder.appendingPathComponent(id), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }
}
