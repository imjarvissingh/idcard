# Libraries, models and test photos

Everything here is free to use. Nothing needs an account or a key.

| What | Used for | Licence |
| --- | --- | --- |
| [YuNet](https://github.com/ShiqiYu/libfacedetection.train) `yunet_n_dynamic.onnx`, commit `3e238d4` | Finding faces | BSD 3-Clause |
| [MediaPipe Face Landmarker](https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker) (landmark and blendshape models, converted) | Measuring the face, closed eyes | Apache 2.0 |
| [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) | Running the models | MIT |
| [libheif-js](https://github.com/catdad-experiments/libheif-js) | Reading iPhone HEIC photos | LGPL 3.0 |
| [client-zip](https://github.com/Touffy/client-zip) | Making the ZIP | MIT |
| [Preact](https://preactjs.com) | Screens | MIT |
| [faker-js/assets-person-portrait](https://github.com/faker-js/assets-person-portrait) | Made-up test faces | CC0 1.0 |

YuNet's licence text is in `public/models/LICENSE-yunet.txt`.

## Why not MediaPipe's own web package

`@mediapipe/tasks-vision` 1.5.0 contains code that sends usage records to a Google address. For photos of
children, a library that calls out at all is the wrong choice, so its models run here on ONNX Runtime instead.

## Rebuilding the MediaPipe models

```sh
curl -O https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task
unzip face_landmarker.task
pip install tensorflow tf2onnx
python -m tf2onnx.convert --opset 17 --tflite face_landmarks_detector.tflite --output public/models/face-landmarks.onnx
python -m tf2onnx.convert --opset 17 --tflite face_blendshapes.tflite --output public/models/face-expression.onnx
```
