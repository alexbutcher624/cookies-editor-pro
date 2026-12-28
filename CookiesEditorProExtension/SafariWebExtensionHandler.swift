import SafariServices
import os.log

final class SafariWebExtensionHandler: NSObject, NSExtensionRequestHandling {
    private let logger = Logger(subsystem: "com.cookieseditor.pro.extension", category: "handler")

    func beginRequest(with context: NSExtensionContext) {
        let request = context.inputItems.first as? NSExtensionItem
        let message: Any?
        if #available(iOS 15.0, *) {
            message = request?.userInfo?[SFExtensionMessageKey]
        } else {
            message = request?.userInfo?["message"]
        }
        logger.debug("Received native message: \(String(describing: message), privacy: .public)")

        let response = NSExtensionItem()
        if #available(iOS 15.0, *) {
            response.userInfo = [SFExtensionMessageKey: ["status": "ok", "app": "Cookies Editor Pro", "version": "1.0.0"]]
        } else {
            response.userInfo = ["message": ["status": "ok", "app": "Cookies Editor Pro", "version": "1.0.0"]]
        }
        context.completeRequest(returningItems: [response], completionHandler: nil)
    }
}
