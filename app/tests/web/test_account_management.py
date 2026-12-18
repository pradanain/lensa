import json
import time

import pytest
from fastapi.testclient import TestClient
from se2026.common import sha256
from se2026.web.database import token_hash

from .conftest import PASSWORD, sign_in


def account_id(admin, username):
    return next(row['id'] for row in admin.get('/api/v1/auth/users').json()['rows'] if row['username'] == username)


def login(client, username, password=PASSWORD):
    client.headers['X-CSRF-Token'] = client.get('/api/v1/auth/session').json()['csrf_token']
    return client.post('/api/v1/auth/login', json={'username': username, 'password': password})


def test_rename_preserves_password_and_identity_and_revokes_sessions(portal, viewer):
    app, admin, settings = portal
    target = account_id(admin, 'viewer')
    census_hash = sha256(settings.census_db)
    with app.state.app_db.connection() as con:
        before = dict(con.execute('SELECT * FROM users WHERE id=?', (target,)).fetchone())
    assert admin.patch(f'/api/v1/auth/users/{target}', json={'username': 'renamed.user'}).status_code == 200
    assert viewer.get('/api/v1/analytics/business-summary').status_code == 401
    assert login(TestClient(app), 'viewer').status_code == 401
    result = login(TestClient(app), 'renamed.user')
    assert result.status_code == 200 and not result.json()['password_change_required']
    with app.state.app_db.connection() as con:
        after = dict(con.execute('SELECT * FROM users WHERE id=?', (target,)).fetchone())
    assert after == {**before, 'username': 'renamed.user'}
    assert sha256(settings.census_db) == census_hash


def test_admin_reset_unlocks_only_target_and_requires_new_password_onboarding(portal, viewer):
    app, admin, _ = portal
    target = account_id(admin, 'viewer')
    outsider = TestClient(app)
    for _ in range(5):
        assert login(outsider, 'viewer', 'Wrong1!').status_code == 401
    assert login(outsider, 'viewer').status_code == 429
    old_token = viewer.cookies['portal_session']
    assert admin.patch(f'/api/v1/auth/users/{target}', json={'password': 'temporary synthetic'}).status_code == 200
    assert viewer.get('/api/v1/analytics/business-summary').status_code == 401
    assert login(outsider, 'viewer').status_code == 401
    result = login(outsider, 'viewer', 'temporary synthetic')
    assert result.status_code == 200 and result.json()['password_change_required']
    outsider.headers['X-CSRF-Token'] = result.json()['csrf_token']
    assert outsider.get('/api/v1/analytics/business-summary').json()['detail'] == 'PASSWORD_CHANGE_REQUIRED'
    assert outsider.post('/api/v1/auth/change-password', json={
        'current_password': 'temporary synthetic', 'new_password': 'Fresh1!A', 'confirm_password': 'Fresh1!A',
    }).status_code == 200
    assert outsider.get('/api/v1/analytics/business-summary').json()['detail'] == 'COMMITMENT_REQUIRED'
    with app.state.app_db.connection() as con:
        assert not con.execute('SELECT 1 FROM session_commitments WHERE token_hash=?', (token_hash(old_token),)).fetchone()
        evidence = json.dumps([dict(row) for row in con.execute('SELECT * FROM activity_events')])
        assert 'temporary synthetic' not in evidence and 'Fresh1!A' not in evidence
        assert con.execute('PRAGMA foreign_key_check').fetchall() == []
        assert con.execute('PRAGMA quick_check').fetchone()[0] == 'ok'


def test_delete_revokes_all_sessions_keeps_history_and_never_reuses_id(portal, analyst):
    app, admin, _ = portal
    other_session = sign_in(TestClient(app), 'analyst')
    target = account_id(admin, 'analyst')  # Highest existing ID exercises SQLite ROWID reuse.
    with app.state.app_db.connection() as con:
        history = [tuple(row) for row in con.execute('SELECT * FROM activity_events WHERE user_id=?', (target,))]
    assert admin.delete(f'/api/v1/auth/users/{target}').status_code == 200
    for client in [analyst, other_session]:
        assert client.get('/api/v1/analytics/business-summary').status_code == 401
    assert login(TestClient(app), 'analyst').status_code == 401
    assert admin.delete(f'/api/v1/auth/users/{target}').status_code == 404
    assert admin.post('/api/v1/auth/users', json={'username': 'analyst', 'password': PASSWORD, 'role': 'viewer'}).status_code == 200
    assert account_id(admin, 'analyst') > target
    with app.state.app_db.connection() as con:
        assert not con.execute('SELECT 1 FROM sessions WHERE user_id=?', (target,)).fetchone()
        assert [tuple(row) for row in con.execute('SELECT * FROM activity_events WHERE user_id=?', (target,))] == history
        assert con.execute("SELECT COUNT(*) FROM activity_events WHERE action='USER_DELETE' AND status=200").fetchone()[0] == 1
        assert con.execute('PRAGMA foreign_key_check').fetchall() == []
        assert con.execute('PRAGMA quick_check').fetchone()[0] == 'ok'
    assert admin.get('/api/v1/activity/integrity').json()['valid']


def test_duplicate_username_rolls_back_password_and_sessions(portal, viewer):
    app, admin, _ = portal
    target = account_id(admin, 'viewer')
    assert admin.patch(f'/api/v1/auth/users/{target}', json={'username': 'admin', 'password': 'temporary'}).status_code == 409
    assert viewer.get('/api/v1/analytics/business-summary').status_code == 200
    assert login(TestClient(app), 'viewer').status_code == 200


def test_unchanged_edit_preserves_legacy_role_hash_and_session(portal, viewer):
    app, admin, _ = portal
    target = account_id(admin, 'viewer')
    with app.state.app_db.connection() as con:
        con.execute("UPDATE users SET role='aggregate_viewer' WHERE id=?", (target,))
        before = tuple(con.execute('SELECT * FROM users WHERE id=?', (target,)).fetchone())
    assert admin.patch(f'/api/v1/auth/users/{target}', json={'username': 'viewer', 'role': 'viewer', 'active': True}).status_code == 200
    assert viewer.get('/api/v1/analytics/business-summary').status_code == 200
    with app.state.app_db.connection() as con:
        assert tuple(con.execute('SELECT * FROM users WHERE id=?', (target,)).fetchone()) == before


def test_existing_inactive_account_can_be_reactivated_in_edit(portal):
    app, admin, _ = portal
    target = account_id(admin, 'viewer')
    with app.state.app_db.connection() as con:
        con.execute('UPDATE users SET active=0 WHERE id=?', (target,))
    assert login(TestClient(app), 'viewer').status_code == 401
    assert admin.patch(f'/api/v1/auth/users/{target}', json={'active': True}).status_code == 200
    assert login(TestClient(app), 'viewer').status_code == 200


def test_matcher_role_is_rejected_and_deleted_account_id_is_not_reused(portal):
    app, admin, _ = portal
    retired = account_id(admin, 'analyst')
    assert admin.delete(f'/api/v1/auth/users/{retired}').status_code == 200
    assert admin.post('/api/v1/auth/users', json={'username': 'synthetic.matcher', 'password': PASSWORD, 'role': 'matcher'}).status_code == 422
    assert admin.post('/api/v1/auth/users', json={'username': 'synthetic.viewer', 'password': PASSWORD, 'role': 'viewer'}).status_code == 200
    assert account_id(admin, 'synthetic.viewer') > retired
    assert admin.get('/api/v1/activity/integrity').json()['valid']


@pytest.mark.parametrize('payload', [{}, {'password': ''}, {'password': 'x' * 257}, {'username': None}, {'active': None}, {'username': 'has space'}, {'role': 'unknown'}, {'must_change_password': False}])
def test_account_edit_rejects_invalid_updates(portal, payload):
    admin = portal[1]
    assert admin.patch(f'/api/v1/auth/users/{account_id(admin, "viewer")}', json=payload).status_code == 422


def test_self_credentials_can_change_but_self_delete_and_demotion_are_rejected(portal):
    app, admin, _ = portal
    target = account_id(admin, 'admin')
    assert admin.delete(f'/api/v1/auth/users/{target}').json()['detail'] == 'SELF_DELETE_NOT_ALLOWED'
    assert admin.patch(f'/api/v1/auth/users/{target}', json={'role': 'viewer'}).status_code == 422
    assert admin.patch(f'/api/v1/auth/users/{target}', json={'active': False}).status_code == 422
    result = admin.patch(f'/api/v1/auth/users/{target}', json={'username': 'new.admin', 'password': 'temporary'})
    assert result.status_code == 200 and result.json()['session_revoked']
    assert admin.get('/api/v1/auth/users').status_code == 401
    assert login(TestClient(app), 'new.admin', 'temporary').json()['password_change_required']


def test_only_admin_with_csrf_can_edit_or_delete(portal, viewer):
    app, admin, _ = portal
    target = account_id(admin, 'analyst')
    for client in [TestClient(app), viewer]:
        assert client.patch(f'/api/v1/auth/users/{target}', json={'username': 'changed'}).status_code in (401, 403)
        assert client.delete(f'/api/v1/auth/users/{target}').status_code in (401, 403)
    csrf = admin.headers.pop('X-CSRF-Token')
    assert admin.patch(f'/api/v1/auth/users/{target}', json={'username': 'changed'}).status_code == 403
    assert admin.delete(f'/api/v1/auth/users/{target}').status_code == 403
    admin.headers['X-CSRF-Token'] = csrf
    assert admin.patch('/api/v1/auth/users/9999', json={'username': 'changed'}).status_code == 404


def test_rate_limit_is_scoped_to_account_and_connection_and_expires(portal):
    app, _, _ = portal
    client = TestClient(app)
    for _ in range(5):
        assert login(client, 'viewer', 'wrong').status_code == 401
    blocked = login(client, 'viewer')
    assert blocked.status_code == 429 and 0 < int(blocked.headers['Retry-After']) <= 300
    assert login(client, 'analyst').status_code == 200
    assert login(client, 'viewer').status_code == 429  # Another account cannot clear the lock.
    with app.state.app_db.connection() as con:
        con.execute('UPDATE login_attempts SET window_start=?', (int(time.time()) - 301,))
    assert login(client, 'viewer').status_code == 200


def test_expired_session_and_legacy_proxy_lock_do_not_reject_correct_password(portal, viewer):
    app, _, _ = portal
    with app.state.app_db.connection() as con:
        con.execute('UPDATE sessions SET expires_at=? WHERE token_hash=?', (int(time.time()) - 1, token_hash(viewer.cookies['portal_session'])))
        con.execute('INSERT INTO login_attempts VALUES(?,5,?)', (token_hash('testclient'), int(time.time())))
    assert login(viewer, 'viewer').status_code == 200


def test_stale_csrf_is_rejected_without_password_failure_and_can_be_refreshed(portal):
    app, _, _ = portal
    client = TestClient(app)
    client.headers['X-CSRF-Token'] = 'outdated-token'
    failed = client.post('/api/v1/auth/login', json={'username': 'viewer', 'password': PASSWORD})
    assert failed.status_code == 403 and failed.json()['detail'] == 'CSRF_REQUIRED'
    with app.state.app_db.connection() as con:
        assert con.execute('SELECT COUNT(*) FROM login_attempts').fetchone()[0] == 0
    assert login(client, 'viewer').status_code == 200
