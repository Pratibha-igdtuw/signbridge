import pytest

from app import create_app
from config import TestConfig
from database import db


def example(value=0.1):
    return [[value] * 86 for _ in range(24)]


def test_signs_page_needs_login(client):
    assert client.get('/signs').status_code in (302, 401)


def test_signs_page_has_export_and_import_and_no_word_model(registered_client):
    html = registered_client.get('/signs').get_data(as_text=True)
    assert 'Sign Words' in html and 'id="swExport"' in html and 'id="swImport"' in html
    assert '250' not in html and 'sign-store.js' in html


def test_word_model_endpoints_are_gone(registered_client):
    assert registered_client.get('/api/signs/asl/status').status_code == 404
    assert registered_client.post('/api/signs/asl/predict', json={'frames': []}).status_code == 404


def test_server_no_longer_stores_new_signs(registered_client):
    body = {'language': 'ASL', 'word': 'tea', 'frames': example()}
    assert registered_client.post('/api/signs/samples', json=body).status_code == 405


def test_old_server_signs_can_still_be_copied_to_the_browser(app, registered_client):
    import json
    from database import SignSample, User
    with app.app_context():
        user = User.query.first()
        db.session.add(SignSample(user_id=user.id, language='BSL', word='tea', frames=json.dumps(example())))
        db.session.commit()
    rows = registered_client.get('/api/signs/samples?language=BSL').get_json()
    assert rows[0]['word'] == 'tea' and len(rows[0]['frames']) == 24


def test_alphabet_page(registered_client):
    assert b'ASL Alphabet' in registered_client.get('/alphabet').data


@pytest.fixture
def guest_app():
    class GuestConfig(TestConfig):
        GUEST_MODE = True
    app = create_app(GuestConfig)
    yield app
    with app.app_context():
        db.session.remove()
        db.drop_all()


def test_guest_mode_needs_no_account(guest_app):
    client = guest_app.test_client()
    assert client.get('/signs').status_code == 200
    first = client.get('/api/auth/me').get_json()['user']
    assert first['name'] == 'Guest'
    assert client.get('/api/auth/me').get_json()['user']['id'] == first['id']
    other = guest_app.test_client().get('/api/auth/me').get_json()['user']
    assert other['id'] != first['id']


def test_guest_survives_a_fresh_server_instance(guest_app):
    client = guest_app.test_client()
    client.get('/signs')
    with guest_app.app_context():
        db.drop_all()
        db.create_all()          # what a new Vercel instance looks like
    assert client.get('/signs').status_code == 200
    assert client.post('/api/translate', json={'source': 'sign', 'text': 'hi', 'language': 'ASL'}).status_code in (200, 201)


def test_guest_mode_has_no_sign_up(guest_app):
    body = {'name': 'A', 'email': 'a@example.com', 'password': 'Password1'}
    assert guest_app.test_client().post('/api/auth/register', json=body).status_code == 403
