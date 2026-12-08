# Local visitor scanning assets

These files are served from Camp-Navi's own origin. ID OCR and face-landmark inference run on the visitor's device. Only the selected registration photos are sent to private visitor storage; neither scanning library receives them through an external scanning API.

- `ocr/worker.min.js`: `tesseract.js` 7.0.0, copied from the pinned npm dependency.
- `ocr/tesseract-core-*-lstm.wasm.js`: the three supported LSTM runtime variants from the lockfile-pinned `tesseract.js-core` dependency. Each embeds its WASM binary.
- `ocr/eng.traineddata.gz`: English fast language data, downloaded from `https://tessdata.projectnaptha.com/4.0.0_fast/eng.traineddata.gz`.
- `vision/vision_wasm*`: browser runtime variants from `@mediapipe/tasks-vision` 1.2.2.
- `vision/face_landmarker.task`: Google's float16 Face Landmarker model, version 1, downloaded from `https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task`.

License texts accompany the runtime and language-data files. MediaPipe's model documentation is at `https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker`.

The JavaScript libraries are dynamically imported and models load only when their capture/scan feature is opened. Keep these assets in the production `public` directory when deploying. Updating a package requires refreshing its matching runtime files and retesting browser capture and OCR.

OCR is text-reading assistance. The face prompts are capture checks. Neither is document-authenticity verification, automatic identity matching, or guaranteed anti-spoofing.
