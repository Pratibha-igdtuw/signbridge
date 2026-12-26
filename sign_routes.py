"""
Sign Words and Alphabet pages.

Signs are recognised and stored in the browser (static/js/sign-words.js and sign-store.js).
The one API left here lets signs recorded by an earlier version be copied into the browser.
"""
import json

from flask import Blueprint, request, jsonify, render_template

from database import SignSample
from auth import login_required, current_user

sign_bp = Blueprint('signs', __name__)

OLD_LANGUAGES = ('ASL', 'BSL', 'ASL-ABC')


@sign_bp.route('/signs')
@login_required
def signs_page():
    return render_template('signs.html', user=current_user(), active='signs')


@sign_bp.route('/alphabet')
@login_required
def alphabet_page():
    return render_template('alphabet.html', user=current_user(), active='alphabet')


@sign_bp.route('/api/signs/samples', methods=['GET'])
@login_required
def list_samples():
    language = str(request.args.get('language') or '').upper()
    if language not in OLD_LANGUAGES:
        return jsonify({'error': 'Unsupported language'}), 400
    rows = SignSample.query.filter_by(user_id=current_user().id, language=language).all()
    return jsonify([{'word': r.word, 'frames': json.loads(r.frames)} for r in rows])
