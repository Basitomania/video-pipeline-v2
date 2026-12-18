// Lifts the main subject of a photo off its background with macOS's own on-device model (macOS 14 or later); nothing
// leaves the machine. Writes a transparent PNG cropped to the subject and prints its box in the photo as
// "x y width height photoWidth photoHeight"; exits 2 if it finds no subject.
//   cutout photo.jpg out.png
import AppKit
import CoreImage
import Vision

let a = CommandLine.arguments
guard a.count == 3, let input = CIImage(contentsOf: URL(fileURLWithPath: a[1]), options: [.applyOrientationProperty: true]) else { FileHandle.standardError.write("usage: cutout photo out.png\n".data(using: .utf8)!); exit(1) }
let handler = VNImageRequestHandler(ciImage: input), request = VNGenerateForegroundInstanceMaskRequest()
do {
  try handler.perform([request])
  guard let found = request.results?.first, !found.allInstances.isEmpty else { exit(2) }
  let mask = CIImage(cvPixelBuffer: try found.generateScaledMaskForImage(forInstances: found.allInstances, from: handler))
  let cut = input.applyingFilter("CIBlendWithMask", parameters: [kCIInputBackgroundImageKey: CIImage.empty(), kCIInputMaskImageKey: mask])
  let context = CIContext()
  guard let full = context.createCGImage(cut, from: input.extent) else { exit(1) }
  // The subject's box, from the cut-out's own transparency.
  let w = full.width, h = full.height
  var px = [UInt8](repeating: 0, count: w * h * 4)
  CGContext(data: &px, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!.draw(full, in: CGRect(x: 0, y: 0, width: w, height: h))
  var x0 = w, y0 = h, x1 = -1, y1 = -1
  for y in 0..<h { for x in 0..<w where px[(y * w + x) * 4 + 3] > 40 { x0 = min(x0, x); x1 = max(x1, x); y0 = min(y0, y); y1 = max(y1, y) } }
  guard x1 > x0, y1 > y0, let crop = full.cropping(to: CGRect(x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1)) else { exit(2) }
  try NSBitmapImageRep(cgImage: crop).representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: a[2]))
  print("\(x0) \(y0) \(x1 - x0 + 1) \(y1 - y0 + 1) \(w) \(h)")
} catch { FileHandle.standardError.write("\(error.localizedDescription)\n".data(using: .utf8)!); exit(1) }
