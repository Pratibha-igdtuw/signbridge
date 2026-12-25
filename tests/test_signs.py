import json

import numpy as np
import pytest

import sign_routes


def hand(n=21):
    return [[0.5, 0.5, 0.0]] * n


def example(value=0.1):
    return [[value] * 86 for _ in range(24)]


@pytest.fixture
def fake_model(app, tmp_path, monkeypatch):
    """A stand-in runner, so the tests need neither the real model nor its runtime."""
    (tmp_path / 'model.tflite').write_bytes(b'x')
    (tmp_path / 'sign_to_prediction_index_map.json').write_text(json.dumps({'water': 1, 'hello': 0}))
    app.config['ASL_MODEL_DIR'] = str(tmp_path)
    seen = []

    def runner(inputs):
        seen.append(inputs)
        return {'outputs': np.array([5.0, 0.0])}

    monkeypatch.setitem(sign_routes._loaded, str(tmp_path / 'model.tflite'), (runner, ['hello', 'water']))
    return seen


def test_signs_page_needs_login(client):
    assert client.get('/signs').status_code in (302, 401)


def test_signs_page_renders(registered_client):
    assert b'Sign Words' in registered_client.get('/signs').data


def test_missing_model_is_reported(app, registered_client, tmp_path):
    app.config['ASL_MODEL_DIR'] = str(tmp_path)
    assert registered_client.get('/api/signs/asl/status').get_json()['ready'] is False
    res = registered_client.post('/api/signs/asl/predict', json={'frames': [{}] * 5})
    assert res.status_code == 503


def test_predict_places_landmarks_as_the_model_expects(registered_client, fake_model):
    res = registered_client.post('/api/signs/asl/predict', json={'frames': [{'r': hand()}] * 5})
    top = res.get_json()['predictions'][0]
    assert top['word'] == 'hello' and top['probability'] > 0.9
    data = fake_model[0]
    assert data.shape == (5, 543, 3) and data.dtype == np.float32
    assert np.isfinite(data[:, 522:543]).all()      # right hand filled
    assert np.isnan(data[:, :522]).all()            # everything unseen is NaN


@pytest.mark.parametrize('frames', [[], [{}] * 200, 'x', [{'r': hand(5)}] * 5, [{'l': 'abc'}] * 5])
def test_predict_rejects_bad_input(registered_client, fake_model, frames):
    assert registered_client.post('/api/signs/asl/predict', json={'frames': frames}).status_code == 400


def test_teach_list_and_delete(registered_client):
    body = {'language': 'BSL', 'word': '  Thank   You ', 'frames': example()}
    assert registered_client.post('/api/signs/samples', json=body).get_json() == {'word': 'thank you', 'count': 1}
    rows = registered_client.get('/api/signs/samples?language=BSL').get_json()
    assert rows[0]['word'] == 'thank you' and len(rows[0]['frames']) == 24
    res = registered_client.delete('/api/signs/samples?language=BSL&word=thank you')
    assert res.get_json() == {'deleted': 1}


def test_teach_rejects_bad_sample(registered_client):
    body = {'language': 'BSL', 'word': 'x', 'frames': [[1] * 3]}
    assert registered_client.post('/api/signs/samples', json=body).status_code == 400


def test_samples_are_private_to_each_user(app, registered_client):
    registered_client.post('/api/signs/samples', json={'language': 'BSL', 'word': 'tea', 'frames': example()})
    other = app.test_client()
    other.post('/api/auth/register', json={'name': 'B User', 'email': 'b@example.com', 'password': 'Password1'})
    assert other.get('/api/signs/samples?language=BSL').get_json() == []
