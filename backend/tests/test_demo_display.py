"""English display provenance never matches arbitrary user titles."""
from backend.assignment_admin import AssignmentStore,DEMO_DEFINITIONS
from backend.store import RepairStore
from backend.tests.test_workspace_accounts import workspace_environment,workspace_seed,NOW,login


def test_explicit_seed_display_metadata_is_visible_without_changing_definition(workspace_environment):
    client,path,passwords,_=workspace_environment
    login(client,passwords,'demo_admin')
    rows=client.get('/api/academic/assignments').json()['assignments']
    assert {row['display_id'] for row in rows}=={'demo_assignment.workspace-1','demo_assignment.workspace-2'}
    login(client,passwords,'demo_student_1')
    visible=client.get('/api/learning/assignments').json()
    seeded=next(row for row in visible if row.get('display_id')=='demo_assignment.workspace-1')
    assert seeded['title']==DEMO_DEFINITIONS[0]['title']
    assert seeded['description']==DEMO_DEFINITIONS[0]['description']
    assert client.get('/api/unify/summary').json()['assignments'][0]['display_id']=='demo_assignment.workspace-1'


def test_user_created_identical_title_has_no_seed_display_identity(workspace_environment):
    client,path,passwords,_=workspace_environment
    login(client,passwords,'demo_admin')
    original=DEMO_DEFINITIONS[0]
    created=client.post('/api/academic/assignments',json={k:v for k,v in original.items() if k!='display_id'}|{'request_id':'user-identical-copy-test'})
    assert created.status_code==201 and created.json()['display_id'] is None
    store=AssignmentStore(RepairStore(path),clock=lambda:NOW)
    seeded=next(r for r in client.get('/api/academic/assignments').json()['assignments'] if r.get('display_id')=='demo_assignment.workspace-1')
    with store.store.transaction() as db:
        import json
        definition={**seeded['definition'],'title':'管理员改名，保持原文'}
        db.execute('UPDATE assignment_definitions SET definition=? WHERE assignment_id=?',(json.dumps(definition,ensure_ascii=False),seeded['id']))
    changed=client.get('/api/academic/assignments/'+seeded['id']).json()
    assert changed['title']=='管理员改名，保持原文' and changed['display_id'] is None


def test_imported_missing_location_label_requires_unchanged_source_provenance(workspace_environment):
    from backend.academic import AcademicStore
    client,path,passwords,_=workspace_environment
    login(client,passwords,'demo_student_1')
    account=client.get('/api/auth/session').json()['id']
    store=RepairStore(path)
    with store.connection() as db:
        rows=AcademicStore.session_rows(db,account)
        pending=[r for r in rows if r.get('location_display_id')=='app.location.pending']
        assert pending and all(r['location']=='地点待管理员核对' for r in pending)
        assert all('display_source' not in r and 'display_pattern_id' not in r for r in rows)
    with store.transaction() as db:
        db.execute('UPDATE academic_patterns SET version=version+1 WHERE id IN (SELECT pattern_id FROM academic_instances WHERE id=?)',(pending[0]['id'],))
    with store.connection() as db:
        changed=next(r for r in AcademicStore.session_rows(db,account) if r['id']==pending[0]['id'])
        assert changed['location']=='地点待管理员核对' and 'location_display_id' not in changed
