// Every word on a page image with its pixel box, using macOS's built-in text recognition
// (Vision framework). Used to place highlights on document scans from any archive.
//
//   swiftc -O tools/assets/ocr.swift -o tools/assets/ocr     (once; search.mjs does this itself)
//   tools/assets/ocr <image>  ->  JSON: { width, height, lines: [{ text, words: [{ text, box: [l, t, r, b] }] }] }
import Foundation
import Vision
import AppKit

guard CommandLine.arguments.count > 1, let image = NSImage(contentsOfFile: CommandLine.arguments[1]),
      let cg = image.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
  FileHandle.standardError.write("usage: ocr <image>\n".data(using: .utf8)!)
  exit(1)
}
let W = Double(cg.width), H = Double(cg.height)
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.usesLanguageCorrection = false // old print: keep the page's own spelling
try VNImageRequestHandler(cgImage: cg, options: [:]).perform([request])

// Vision boxes are normalised with the origin at the bottom left; convert to pixels from the top left.
func pixels(_ r: CGRect) -> [Int] {
  [Int(r.minX * W), Int((1 - r.maxY) * H), Int(r.maxX * W), Int((1 - r.minY) * H)]
}
var lines: [[String: Any]] = []
for obs in request.results ?? [] {
  guard let cand = obs.topCandidates(1).first else { continue }
  let s = cand.string
  var words: [[String: Any]] = []
  s.enumerateSubstrings(in: s.startIndex..<s.endIndex, options: .byWords) { word, range, _, _ in
    guard let word = word, let box = try? cand.boundingBox(for: range)?.boundingBox else { return }
    words.append(["text": word, "box": pixels(box)])
  }
  lines.append(["text": s, "box": pixels(obs.boundingBox), "words": words])
}
let out: [String: Any] = ["width": Int(W), "height": Int(H), "lines": lines]
FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: out))
