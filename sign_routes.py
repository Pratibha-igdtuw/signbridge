"""
Real sign (word) recognition.

ASL: the browser sends MediaPipe Holistic landmarks for one sign (no video), and a trained
250-word model scores them here. The model files are not part of this repository; see
models/asl/README.md.

BSL: there is no ready-made model, so signers record examples of each word. The matching
happens in the browser (static/js/sign-words.js); this module only stores the examples.
"""
import json
import math
import os
import threading

from flask import Blueprint, request, jsonify, render_template, current_app

from database import db, SignSample
from auth import login_required, current_user

sign_bp = Blueprint('signs', __name__)

# Landmark order the model was trained on: (request key, first row, row count)
PARTS = (('f', 0, 468), ('l', 468, 21), ('p', 489, 33), ('r', 522, 21))
TOTAL_POINTS = 543
MIN_FRAMES, MAX_FRAMES = 4, 150
MAX_BODY_BYTES = 8 * 1024 * 1024

SAMPLE_FRAMES, SAMPLE_WIDTH = 24, 86   # must match FRAMES / FRAME_WIDTH in sign-words.js
MAX_PER_WORD, MAX_PER_USER = 10, 600
TAUGHT_LANGUAGES = ('BSL',)

_lock = threading.Lock()   # the interpreter is not thread-safe
_loaded = {}               # model folder -> (runner, words)


def _model_paths():
    folder = current_app.config['ASL_MODEL_DIR']
    return (os.path.join(folder, 'model.tflite'),
            os.path.join(folder, 'sign_to_prediction_index_map.json'))


def _load_words(path):
    with open(path, encoding='utf-8') as fh:
        mapping = json.load(fh)
    words = [None] * len(mapping)
    for word, index in mapping.items():
        words[index] = word
    return words


def _load_model():
    """Returns (runner, words). Raises if files or libraries are missing."""
    model_path, words_path = _model_paths()
    if model_path not in _loaded:
        from ai_edge_litert.interpreter import Interpreter  # imported late: optional
        words = _load_words(words_path)
        interpreter = Interpreter(model_path=model_path)
        _loaded[model_path] = (interpreter.get_signature_runner('serving_default'), words)
    return _loaded[model_path]


def _asl_problem():
    """None if the ASL model can be used, otherwise a message for the user."""
    model_path, words_path = _model_paths()
    if not (os.path.isfile(model_path) and os.path.isfile(words_path)):
        return 'The ASL word model is not installed yet. See models/asl/README.md.'
    try:
        with _lock:
            _load_model()
    except ImportError:
        return ('The model runtime is not installed on the server. Run pip install -r requirements.txt '
                '(needs Python 3.10 or newer; Intel Macs are not supported).')
    except Exception:
        current_app.logger.exception('Could not load the ASL model')
        return 'The ASL model could not be loaded. The server log has the details.'
    return None


def _frames_to_array(frames):
    import numpy as np
    data = np.full((len(frames), TOTAL_POINTS, 3), np.nan, dtype=np.float32)
    for i, frame in enumerate(frames):
        for key, start, count in PARTS:
            points = frame.get(key)
            if points is None:
                continue                       # not visible: stays NaN, as in training
            block = np.asarray(points, dtype=np.float32)
            if block.shape != (count, 3) or not np.isfinite(block).all():
                raise ValueError(f'bad landmark block "{key}"')
            data[i, start:start + count] = block
    return data


def _probabilities(scores):
    import numpy as np
    scores = np.asarray(scores, dtype=np.float64).reshape(-1)
    if scores.min() >= 0 and abs(scores.sum() - 1) < 1e-3:
        return scores                          # already probabilities
    exp = np.exp(scores - scores.max())
    return exp / exp.sum()


@sign_bp.route('/signs')
@login_required
def signs_page():
    return render_template('signs.html', user=current_user(), active='signs')


@sign_bp.route('/api/signs/asl/status')
@login_required
def asl_status():
    problem = _asl_problem()
    if problem:
        return jsonify({'ready': False, 'message': problem, 'words': []})
    return jsonify({'ready': True, 'words': sorted(_loaded[_model_paths()[0]][1])})


@sign_bp.route('/api/signs/asl/predict', methods=['POST'])
@login_required
def asl_predict():
    if (request.content_length or 0) > MAX_BODY_BYTES:
        return jsonify({'error': 'Recording is too large'}), 413
    frames = (request.get_json(silent=True) or {}).get('frames')
    if not (isinstance(frames, list) and MIN_FRAMES <= len(frames) <= MAX_FRAMES
            and all(isinstance(f, dict) for f in frames)):
        return jsonify({'error': f'Send between {MIN_FRAMES} and {MAX_FRAMES} frames'}), 400
    problem = _asl_problem()
    if problem:
        return jsonify({'error': problem}), 503
    try:
        data = _frames_to_array(frames)
    except (ValueError, TypeError):
        return jsonify({'error': 'Landmark data is not in the expected shape'}), 400
    with _lock:
        runner, words = _load_model()
        probs = _probabilities(runner(inputs=data)['outputs'])
    top = probs.argsort()[::-1][:3]
    return jsonify({'predictions': [{'word': words[i], 'probability': float(probs[i])} for i in top]})


def _valid_sample(frames):
    return (isinstance(frames, list) and len(frames) == SAMPLE_FRAMES and all(
        isinstance(row, list) and len(row) == SAMPLE_WIDTH and all(
            type(v) in (int, float) and math.isfinite(v) and abs(v) < 100 for v in row)
        for row in frames))


def _language(value):
    language = str(value or '').upper()
    return language if language in TAUGHT_LANGUAGES else None


@sign_bp.route('/api/signs/samples', methods=['GET'])
@login_required
def list_samples():
    language = _language(request.args.get('language'))
    if not language:
        return jsonify({'error': 'Unsupported language'}), 400
    rows = SignSample.query.filter_by(user_id=current_user().id, language=language).all()
    return jsonify([{'word': r.word, 'frames': json.loads(r.frames)} for r in rows])


@sign_bp.route('/api/signs/samples', methods=['POST'])
@login_required
def add_sample():
    user = current_user()
    data = request.get_json(silent=True) or {}
    language = _language(data.get('language'))
    word = ' '.join(str(data.get('word') or '').split()).lower()
    frames = data.get('frames')
    if not language or not word or len(word) > 60 or not _valid_sample(frames):
        return jsonify({'error': 'A language, a word and one recorded sign are required'}), 400
    mine = SignSample.query.filter_by(user_id=user.id, language=language)
    if mine.filter_by(word=word).count() >= MAX_PER_WORD:
        return jsonify({'error': f'"{word}" already has {MAX_PER_WORD} samples'}), 409
    if mine.count() >= MAX_PER_USER:
        return jsonify({'error': 'Sample limit reached'}), 409
    db.session.add(SignSample(user_id=user.id, language=language, word=word,
                              frames=json.dumps(frames)))
    db.session.commit()
    return jsonify({'word': word, 'count': mine.filter_by(word=word).count()}), 201


@sign_bp.route('/api/signs/samples', methods=['DELETE'])
@login_required
def delete_word():
    language = _language(request.args.get('language'))
    word = (request.args.get('word') or '').strip().lower()
    if not language or not word:
        return jsonify({'error': 'language and word are required'}), 400
    deleted = SignSample.query.filter_by(
        user_id=current_user().id, language=language, word=word).delete()
    db.session.commit()
    return jsonify({'deleted': deleted})
