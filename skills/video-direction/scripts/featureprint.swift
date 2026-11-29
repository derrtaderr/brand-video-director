// skills/video-direction/scripts/featureprint.swift
// Image feature prints from Apple's Vision framework, for scene-similarity.mjs. A feature print
// is a learned embedding of what is in an image (objects, parts, their arrangement), so two
// renders of the same objects from another camera land close together, and the same craft
// (lights, floor, camera height) around different objects does not. scene-similarity.mjs feeds
// it grayscale (and inverted) copies, so palette is not part of the comparison.
// Usage: featureprint <image>...  -> JSON {"revision": n, "prints": {"<path>": [floats]}} on stdout
// Compiled once by scene-similarity.mjs with swiftc and cached; macOS only.
import Foundation
import Vision

var prints: [String: [Float]] = [:]
var revision = 0
for path in CommandLine.arguments.dropFirst() {
  let req = VNGenerateImageFeaturePrintRequest()
  // Pin the revision so scores stay comparable across macOS updates.
  if #available(macOS 14.0, *) { req.revision = VNGenerateImageFeaturePrintRequestRevision2 }
  revision = req.revision
  let handler = VNImageRequestHandler(url: URL(fileURLWithPath: path), options: [:])
  do {
    try handler.perform([req])
  } catch {
    FileHandle.standardError.write("featureprint: \(path): \(error)\n".data(using: .utf8)!)
    exit(1)
  }
  guard let o = req.results?.first else {
    FileHandle.standardError.write("featureprint: \(path): no result\n".data(using: .utf8)!)
    exit(1)
  }
  var v = [Float](repeating: 0, count: o.elementCount)
  o.data.withUnsafeBytes { raw in
    if o.elementType == .float {
      let p = raw.bindMemory(to: Float.self)
      for i in 0..<o.elementCount { v[i] = p[i] }
    } else {
      let p = raw.bindMemory(to: Double.self)
      for i in 0..<o.elementCount { v[i] = Float(p[i]) }
    }
  }
  prints[path] = v
}
let out: [String: Any] = ["revision": revision, "prints": prints]
FileHandle.standardOutput.write(try! JSONSerialization.data(withJSONObject: out))
