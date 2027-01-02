import UIKit
import UniformTypeIdentifiers

/// What opens when someone picks SpotOn Bid from the phone's Share button. It keeps the photos or
/// PDFs for the app, which asks about them the next time it is opened. Nothing is sent from here.
class ShareViewController: UIViewController {
    private let message = UILabel()
    private let done = UIButton(configuration: .filled())

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(named: "Canvas")
        message.text = "Saving…"
        message.font = .preferredFont(forTextStyle: .title3)
        message.adjustsFontForContentSizeCategory = true
        message.textColor = UIColor(named: "Ink")
        message.numberOfLines = 0
        message.textAlignment = .center
        done.configuration?.title = "Done"
        done.configuration?.cornerStyle = .capsule
        done.configuration?.baseBackgroundColor = UIColor(named: "Button")
        done.configuration?.baseForegroundColor = UIColor(named: "ButtonText")
        done.isHidden = true
        done.addAction(UIAction { [weak self] _ in self?.extensionContext?.completeRequest(returningItems: nil) }, for: .touchUpInside)

        let stack = UIStackView(arrangedSubviews: [message, done])
        stack.axis = .vertical
        stack.spacing = 24
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.centerYAnchor.constraint(equalTo: view.safeAreaLayoutGuide.centerYAnchor),
            stack.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            stack.widthAnchor.constraint(equalTo: view.widthAnchor, constant: -48).withPriority(.defaultHigh),
            stack.widthAnchor.constraint(lessThanOrEqualToConstant: 360),
            done.heightAnchor.constraint(greaterThanOrEqualToConstant: 48)
        ])
        Task { await saveAll() }
    }

    @MainActor private func saveAll() async {
        let items = (extensionContext?.inputItems as? [NSExtensionItem] ?? []).flatMap { $0.attachments ?? [] }
        var saved = 0
        for item in items { if await save(item) { saved += 1 } }
        let failed = items.count - saved
        if saved == 0 {
            message.text = "That could not be saved. SpotOn Bid takes photos and PDFs up to 25 MB."
        } else {
            message.text = "\(saved == 1 ? "Saved" : "\(saved) files saved"). Open SpotOn Bid to add \(saved == 1 ? "it" : "them") to Receipts."
                + (failed > 0 ? " \(failed) could not be saved." : "")
        }
        done.isHidden = false
        UIAccessibility.post(notification: .screenChanged, argument: message)
    }

    private func save(_ item: NSItemProvider) async -> Bool {
        guard let type = [UTType.pdf, .image].first(where: { item.hasItemConformingToTypeIdentifier($0.identifier) }) else { return false }
        return await withCheckedContinuation { answer in
            // The file is only there until this block ends, so it is copied inside it.
            item.loadFileRepresentation(forTypeIdentifier: type.identifier) { file, _ in
                guard let file, let size = try? file.resourceValues(forKeys: [.fileSizeKey]).fileSize, size <= SharedInbox.maxBytes,
                      let data = try? Data(contentsOf: file) else { return answer.resume(returning: false) }
                let ending = file.pathExtension.isEmpty ? (type == .pdf ? "pdf" : "jpg") : file.pathExtension
                let name = item.suggestedName.map { ($0 as NSString).deletingPathExtension } ?? file.deletingPathExtension().lastPathComponent
                answer.resume(returning: (try? SharedInbox.add(data, named: "\(name).\(ending)")) != nil)
            }
        }
    }
}

private extension NSLayoutConstraint {
    func withPriority(_ priority: UILayoutPriority) -> NSLayoutConstraint {
        self.priority = priority
        return self
    }
}
