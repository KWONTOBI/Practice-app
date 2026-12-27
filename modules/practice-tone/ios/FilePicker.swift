// 📂 맥에서 쓰는 파일 창 (아이패드 앱을 애플 실리콘 맥에서 돌릴 때만. 아이폰·아이패드·안드로이드는 Expo 것 그대로)
// 왜 따로 있나: Expo의 파일 창은 '창이 닫혔다'는 알림만 와도 취소로 보고 조용히 끝냄. 맥은 창을 시스템이 따로 띄워서 그 순서를
// 믿을 수 없고, 왜 안 됐는지도 알 수 없음. 여기서는 '골랐음'과 '취소 누름'만 믿고, 못 받아 온 까닭도 알려 줌
import UIKit
import UniformTypeIdentifiers

/// 화면 스레드에서만 씀. 한 번에 창 하나
final class FilePicker: NSObject, UIDocumentPickerDelegate {
  /// 고른 파일 하나: 앱 임시 폴더로 복사해 온 주소, 원래 이름, 못 받아 왔으면 까닭
  struct Picked {
    let url: URL?
    let name: String
    let problem: String?
  }

  private var done: (([URL]) -> Void)?
  /// 지금 열어 둔 폴더 (다른 폴더를 고를 때까지 드나들 수 있게 붙잡고 있음)
  private var held: URL?

  private static var inbox: URL { FileManager.default.temporaryDirectory.appendingPathComponent("Picked", isDirectory: true) }

  /// 파일 고르기 (여러 개). 취소하면 빈 목록
  func open(from top: UIViewController, done: @escaping ([Picked]) -> Void) {
    // 종류를 가리지 않음: 알 수 없는 파일이 회색으로 막히지 않게 하고, 쓸 수 있는 파일인지는 고른 뒤에 검사
    let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.item], asCopy: true)
    picker.allowsMultipleSelection = true
    show(picker, from: top) { urls in
      // 큰 파일도 있으니 복사는 뒤에서
      DispatchQueue.global(qos: .userInitiated).async {
        if !urls.isEmpty { try? FileManager.default.removeItem(at: Self.inbox) }  // 지난번에 받아 둔 것
        let files = urls.map(Self.bring)
        DispatchQueue.main.async { done(files) }
      }
    }
  }

  /// 폴더 고르기. 취소하면 nil
  func folder(from top: UIViewController, done: @escaping (URL?) -> Void) {
    let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.folder], asCopy: false)
    show(picker, from: top) { urls in
      if let url = urls.first {
        self.held?.stopAccessingSecurityScopedResource()
        self.held = url.startAccessingSecurityScopedResource() ? url : nil  // false여도 들어갈 수 있는 폴더일 수 있음
      }
      done(urls.first)
    }
  }

  /// 파일 저장하기 (어디에 둘지 고르는 창). 저장했으면 true
  func save(_ url: URL, from top: UIViewController, done: @escaping (Bool) -> Void) {
    show(UIDocumentPickerViewController(forExporting: [url], asCopy: true), from: top) { done(!$0.isEmpty) }
  }

  /// 앞서 띄운 창이 답 없이 사라졌으면 그건 취소로 끝내고 새로 띄움 (버튼이 먹통이 되지 않게)
  private func show(_ picker: UIDocumentPickerViewController, from top: UIViewController, done: @escaping ([URL]) -> Void) {
    finish([])
    self.done = done
    picker.delegate = self
    top.present(picker, animated: true)
  }

  func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
    finish(urls)
  }

  func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
    finish([])
  }

  /// 답은 한 번만
  private func finish(_ urls: [URL]) {
    let d = done
    done = nil
    d?(urls)
  }

  /// 앱 임시 폴더로 복사. 하나가 안 돼도 나머지는 그대로
  private static func bring(_ url: URL) -> Picked {
    let name = url.lastPathComponent
    let scoped = url.startAccessingSecurityScopedResource()
    defer { if scoped { url.stopAccessingSecurityScopedResource() } }
    var made: URL?
    var problem: Error?
    var waiting: NSError?
    // 아이클라우드에만 있는 파일이면 내려받기를 기다림
    NSFileCoordinator().coordinate(readingItemAt: url, options: .withoutChanges, error: &waiting) { from in
      do {
        try FileManager.default.createDirectory(at: inbox, withIntermediateDirectories: true)
        // 이름에 이상한 글자가 있어도 되게 새 이름으로 (확장자만 그대로)
        var to = inbox.appendingPathComponent(UUID().uuidString)
        if !url.pathExtension.isEmpty { to.appendPathExtension(url.pathExtension) }
        try FileManager.default.copyItem(at: from, to: to)
        made = to
      } catch {
        problem = error
      }
    }
    return Picked(url: made, name: name, problem: made == nil ? (problem ?? waiting)?.localizedDescription ?? "copy" : nil)
  }
}
