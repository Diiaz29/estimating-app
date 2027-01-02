import Capacitor
import UniformTypeIdentifiers

/// Hands the site the files that were shared into the app. src/lib/sharedFiles.ts is the other half.
@objc(SharedFilesPlugin)
public class SharedFilesPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SharedFilesPlugin"
    public let jsName = "SharedFiles"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "list", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "read", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "remove", returnType: CAPPluginReturnPromise)
    ]

    @objc func list(_ call: CAPPluginCall) {
        call.resolve(["files": SharedInbox.files().map { file in
            [
                "id": file.lastPathComponent,
                "name": SharedInbox.name(of: file),
                "type": UTType(filenameExtension: file.pathExtension)?.preferredMIMEType ?? ""
            ]
        }])
    }

    @objc func read(_ call: CAPPluginCall) {
        guard let file = SharedInbox.file(call.getString("id") ?? ""), let data = try? Data(contentsOf: file) else {
            return call.reject("That file is no longer on this phone.")
        }
        call.resolve(["data": data.base64EncodedString()])
    }

    @objc func remove(_ call: CAPPluginCall) {
        if let file = SharedInbox.file(call.getString("id") ?? "") { try? FileManager.default.removeItem(at: file) }
        call.resolve()
    }
}
