# OCR models

`text-detection.onnx` finds the words in a picture. It is the pre-trained model of the
[ocrs](https://github.com/robertknight/ocrs) OCR engine, from
[ocrs-models](https://github.com/robertknight/ocrs-models) (trained on HierText, CC-BY-SA 4.0). It is
bundled because ocrs asks apps that ship it to carry their own copy rather than download from its
bucket. Downloaded 2026-12-18 from https://ocrs-models.s3-accelerate.amazonaws.com/ .

`text-recognition.onnx` reads them. It is `en_PP-OCRv5_mobile_rec` of
[PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) (Apache-2.0), and `recognition-chars.txt` is
the list of characters it knows, in its order (built into the app). Downloaded 2026-12-26 from
https://github.com/GreatV/oar-ocr/releases/tag/v0.3.0 , where they are called
`en_pp-ocrv5_mobile_rec.onnx` and `ppocrv5_en_dict.txt`.

Both run in src-tauri/src/ocr.rs. SHA-256:

    a917b23dbd9524b465df7e922641b3ff2981623df4ded5a0234004ef2fee7cfe  text-detection.onnx
    8307465d3c9ef2ba4055c3bd0be55aafe11f518630212b7598b70ccb376028ac  text-recognition.onnx
    e025a66d31f327ba0c232e03f407ae8d105e1e709e7ccb3f408aa778c24e70d6  recognition-chars.txt
