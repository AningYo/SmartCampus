"""Routes use the host application's existing authenticated/CSRF actor dependency."""
from fastapi import Depends, HTTPException
from pydantic import ValidationError
from .resources import ResourceEdit, MaintenanceEdit, MappingEdit


def register_resource_routes(app, resources, academic, actor_dep):
    @app.get('/api/resources/admin')
    def snapshot(identity=Depends(actor_dep)):
        return resources.snapshot(identity)

    @app.post('/api/resources/admin/{kind}')
    def save(kind: str, body: dict, identity=Depends(actor_dep)):
        model = {'resources': ResourceEdit, 'maintenance': MaintenanceEdit, 'mappings': MappingEdit}.get(kind)
        if model is None:
            raise HTTPException(404, '未找到管理资源')
        try:
            edit = model.model_validate(body)
        except ValidationError:
            raise HTTPException(422, '请核对资源字段、版本和日期范围') from None
        return resources.save(kind, edit, identity, academic)
