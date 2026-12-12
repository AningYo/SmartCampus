"""Academic assignment routes inherit the app's authenticated CSRF dependency."""
from fastapi import Depends, Response

from .assignment_admin import AssignmentCreate, AssignmentEdit, Mutation


def register_assignment_routes(app, store, actor_dep):
    @app.get('/api/academic/assignments')
    def listing(course_id: str | None = None, class_id: str | None = None, identity=Depends(actor_dep)):
        return store.admin_list(identity, course_id, class_id)

    @app.post('/api/academic/assignments')
    def create(data: AssignmentCreate, response: Response, identity=Depends(actor_dep)):
        result, created = store.create(data, identity)
        response.status_code = 201 if created else 200
        return result

    @app.get('/api/academic/assignments/{assignment_id}')
    def detail(assignment_id: str, identity=Depends(actor_dep)):
        return store.admin_get(assignment_id, identity)

    @app.post('/api/academic/assignments/{assignment_id}/edit')
    @app.put('/api/academic/assignments/{assignment_id}')
    def edit(assignment_id: str, data: AssignmentEdit, identity=Depends(actor_dep)):
        return store.edit(assignment_id, data, identity)

    @app.post('/api/academic/assignments/{assignment_id}/publish')
    def publish(assignment_id: str, data: Mutation, identity=Depends(actor_dep)):
        return store.publication(assignment_id, data, identity)

    @app.post('/api/academic/assignments/{assignment_id}/close')
    def close(assignment_id: str, data: Mutation, identity=Depends(actor_dep)):
        return store.publication(assignment_id, data, identity, close=True)

    @app.post('/api/academic/assignments/{assignment_id}/versions')
    def versions(assignment_id: str, data: Mutation, response: Response, identity=Depends(actor_dep)):
        result, created = store.clone_version(assignment_id, data, identity)
        response.status_code = 201 if created else 200
        return result

    @app.get('/api/academic/assignments/{assignment_id}/submissions')
    def submissions(assignment_id: str, identity=Depends(actor_dep)):
        return store.submissions(assignment_id, identity)
