"""Routes reuse the caller's established authenticated/CSRF boundary."""
from fastapi import Depends, Response

from .assessment import DefinitionCreate, DefinitionEdit, DraftSave, FinalSubmission, RequestKey, VersionRequest, VersionClone
from .grading import GradingStore, ReferenceRequest, ReviewRequest


def register_assessment_routes(app, store, student_dep, actor_dep=None, admin_dep=None):
    admin_dep = admin_dep or actor_dep
    grading = GradingStore(store)

    @app.get('/api/assessments')
    def listing(identity=Depends(student_dep)):
        return store.list_for(identity)

    @app.get('/api/assessments/{assessment_id}')
    def detail(assessment_id: str, identity=Depends(student_dep)):
        return store.get(assessment_id, identity)

    @app.post('/api/assessments/{assessment_id}/attempts')
    def start(assessment_id: str, data: RequestKey, response: Response, identity=Depends(student_dep)):
        result, created = store.start(assessment_id, data, identity)
        response.status_code = 201 if created else 200
        return result

    @app.get('/api/assessment-attempts/{attempt_id}')
    def attempt(attempt_id: str, identity=Depends(student_dep)):
        return store.get_attempt(attempt_id, identity)

    @app.put('/api/assessment-attempts/{attempt_id}/draft')
    @app.post('/api/assessment-attempts/{attempt_id}/draft')
    def save(attempt_id: str, data: DraftSave, identity=Depends(student_dep)):
        return store.save(attempt_id, data, identity)

    @app.post('/api/assessment-attempts/{attempt_id}/submissions')
    def submit(attempt_id: str, data: FinalSubmission, response: Response, identity=Depends(student_dep)):
        result, created = store.submit(attempt_id, data, identity)
        response.status_code = 201 if created else 200
        return result

    @app.get('/api/academic/assessments')
    def admin_listing(identity=Depends(admin_dep)):
        return store.admin_list(identity)

    @app.post('/api/academic/assessments')
    def create(data: DefinitionCreate, response: Response, identity=Depends(admin_dep)):
        result, created = store.create(data, identity)
        response.status_code = 201 if created else 200
        return result

    @app.get('/api/academic/assessments/{assessment_id}')
    def admin_detail(assessment_id: str, identity=Depends(admin_dep)):
        return store.admin_get(assessment_id, identity)

    @app.put('/api/academic/assessments/{assessment_id}')
    @app.post('/api/academic/assessments/{assessment_id}')
    def edit(assessment_id: str, data: DefinitionEdit, identity=Depends(admin_dep)):
        return store.edit(assessment_id, data, identity)

    @app.post('/api/academic/assessments/{assessment_id}/versions')
    def version(assessment_id: str, data: VersionClone, response: Response, identity=Depends(admin_dep)):
        result, created = store.clone_version(assessment_id, data, identity)
        response.status_code = 201 if created else 200
        return result

    @app.post('/api/academic/assessments/{assessment_id}/publish')
    def publish(assessment_id: str, data: VersionRequest, identity=Depends(admin_dep)):
        return store.publication(assessment_id, data, identity)

    @app.post('/api/academic/assessments/{assessment_id}/close')
    def close(assessment_id: str, data: VersionRequest, identity=Depends(admin_dep)):
        return store.publication(assessment_id, data, identity, close=True)

    @app.get('/api/academic/assessment-attempts')
    def attempts(assessment_id: str | None = None, identity=Depends(admin_dep)):
        return store.admin_attempts(identity, assessment_id)

    @app.get('/api/academic/assessment-attempts/{attempt_id}')
    def admin_attempt(attempt_id: str, identity=Depends(admin_dep)):
        return store.get_attempt(attempt_id, identity, admin=True)

    @app.post('/api/academic/assessment-attempts/{attempt_id}/ai-reference')
    async def reference(attempt_id: str, data: ReferenceRequest, identity=Depends(admin_dep)):
        return await grading.reference(attempt_id, data, identity)

    @app.put('/api/academic/assessment-attempts/{attempt_id}/review')
    @app.post('/api/academic/assessment-attempts/{attempt_id}/review')
    def review(attempt_id: str, data: ReviewRequest, identity=Depends(admin_dep)):
        return grading.review(attempt_id, data, identity)

    @app.post('/api/academic/assessment-attempts/{attempt_id}/publish-result')
    def publish_result(attempt_id: str, data: VersionRequest, identity=Depends(admin_dep)):
        return grading.publish(attempt_id, data, identity)
