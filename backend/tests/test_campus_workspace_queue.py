import json

from fastapi.testclient import TestClient

from backend.app import create_app
from backend.auth_config import AuthSettings
from backend.demo_bootstrap import initialize_demo
from backend.repair_ai import RepairParser, UnavailableProvider


def test_queue_is_private_permission_filtered_and_tracks_processing(tmp_path):
    db, credentials = tmp_path/'demo.sqlite3', tmp_path/'accounts.json'
    initialize_demo(db, credentials)
    accounts = json.loads(credentials.read_text(encoding='utf-8'))['accounts']
    app = create_app(db, auth_settings=AuthSettings(), testing=True,
                     repair_parser=RepairParser(UnavailableProvider()))

    def login(client, name):
        result = client.post('/api/auth/login', headers={'X-SmartCampus-Client':'web'},
                             json={'username':name,'password':accounts[name]['password']})
        assert result.status_code == 200
        client.headers['X-CSRF-Token'] = result.json()['csrf_token']

    path = '/api/workspace/queue'
    with TestClient(app) as client:
        assert client.get(path).status_code == 401
        login(client,'demo_student_1')
        assert client.get(path).status_code == 403
        repair = client.post('/api/repairs', json={'device':'其他','location':'南湖3栋512',
            'description':'厕所无法正常冲水','phone':'13800000000','request_id':'workspace-test-repair'})
        material = client.post('/api/administration/applications', json={'material':'在读证明','language':'中文',
            'purpose':'参加校内交流活动','request_id':'workspace-test-material'})
        assert repair.status_code == material.status_code == 201
        login(client,'demo_repairs')
        queue = client.get(path)
        assert 'no-store' in queue.headers['Cache-Control']
        assert queue.json() == {'repair':{'pending':1,'working':0}}
        record = repair.json()
        transition = client.post(f"/api/repairs/{record['id']}/transitions",
            json={'expected_status':'pending','status':'working','note':'已安排处理'})
        assert transition.status_code == 200
        assert client.get(path).json() == {'repair':{'pending':0,'working':1}}
        login(client,'demo_materials')
        assert client.get(path).json() == {'material':{'pending':1}}
        record = material.json()
        review = client.post(f"/api/administration/applications/{record['id']}/reviews",
            json={'expected_version':record['version'],'expected_status':'review','status':'returned','note':'请补充用途'})
        assert review.status_code == 200
        assert client.get(path).json() == {'material':{'pending':0}}
        login(client,'demo_resources')
        assert client.get(path).json() == {}
