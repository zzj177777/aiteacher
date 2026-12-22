import Foundation
import ImageIO
import UniformTypeIdentifiers
import Vision

@main
struct ExamVision {
    static func main() async {
        let data = FileHandle.standardInput.readDataToEndOfFile()
        let acceptedTypes = [UTType.jpeg.identifier, UTType.png.identifier, UTType.webP.identifier]
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
              let type = CGImageSourceGetType(source) as String?,
              acceptedTypes.contains(type),
              CGImageSourceGetCount(source) == 1,
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let width = properties[kCGImagePropertyPixelWidth] as? Int,
              let height = properties[kCGImagePropertyPixelHeight] as? Int,
              width > 0, height > 0, width <= 48_000_000 / height,
              let image = CGImageSourceCreateThumbnailAtIndex(source, 0, [
                  kCGImageSourceCreateThumbnailFromImageAlways: true,
                  kCGImageSourceCreateThumbnailWithTransform: true,
                  kCGImageSourceThumbnailMaxPixelSize: 6000,
              ] as CFDictionary) else {
            exit(2)
        }

        if #available(macOS 26.0, *) {
            var request = RecognizeDocumentsRequest()
            request.textRecognitionOptions.automaticallyDetectLanguage = true
            request.textRecognitionOptions.useLanguageCorrection = false
            request.barcodeDetectionOptions.enabled = false
            do {
                let observations = try await request.perform(on: image)
                print(observations.map { $0.document.text.transcript }.joined(separator: "\n\n"))
                return
            } catch {
                exit(1)
            }
        }
        exit(1)
    }
}
