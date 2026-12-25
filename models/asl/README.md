# ASL word model

The app needs two files in this folder. They are not included with the code.

| File | What it is |
|---|---|
| `model.tflite` | Trained model for 250 isolated ASL signs (about 11 MB) |
| `sign_to_prediction_index_map.json` | The 250 words and their numbers |

Source: https://huggingface.co/sign/kaggle-asl-signs-1st-place (published there under the MIT licence).
It is the first-place model of Google's "Isolated Sign Language Recognition" competition,
by Hoyeol Sohn: https://github.com/hoyso48/Google---Isolated-Sign-Language-Recognition-1st-place-solution
The competition data is under CC BY 4.0. Credit both if you publish or demonstrate the app.

1. Open the source page, go to "Files and versions" and download the two files.
2. Rename them to the names above if they differ, and place them here.
3. Run `pip install -r requirements.txt`, then restart the app.

To keep the files elsewhere, set the `ASL_MODEL_DIR` environment variable.
