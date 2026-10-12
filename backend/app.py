import secrets
import sqlite3
import threading
import time
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.responses import FileResponse
from fastapi.exceptions import RequestValidationError
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .schemas import DemoLogin, RepairCreate, Transition
from .store import RepairStore
from .repair_ai import CompatibleProvider, ParseRequest, RepairParser
from .auth import AUTH_COOKIE, AuthStore, LoginBody, csrf_token
from .auth_config import AuthSettings, load_auth_settings
from .booking import BookingCancel, BookingCreate, BookingStore, RESOURCES
from .learning import LearningStore, SubmissionCreate
from .learning_demo import initialize_home_demo_assignments
from .administration import AdministrationStore, AdministrationFields, ApplicationCreate, ApplicationResubmission, ApplicationReview
from .administration_ai import MatchRequest, ReadAI, match_material
from .unify import UnifiedQueries, match_entry
from .home_intent import HomeRequest, build_home_plan
from .home_fields import contact_fields
from .academic import AcademicStore
from .profile import ProfileStore, ProfilePatch
from .registration import RegistrationBody, HistoricalRegistrationReplay
from .avatar import AvatarUpload, avatar_catalog
from .assessment import AssessmentStore
from .assessment_api import register_assessment_routes
from .assessment_home import assessment_plan

COOKIE = "smartcampus_pilot_session"


def create_app(db_path: Path, grants: dict[str, dict] | None = None, *, testing: bool = False,
               repair_parser: RepairParser | None = None, auth_settings: AuthSettings | None = None,
               booking_clock=None, learning_clock=None, entry_provider=None,
               assessment_clock=None, grading_provider=None) -> FastAPI:
    """Legacy grant injection is restricted to independent test harnesses."""
    if grants is not None and not testing:
        raise ValueError("Demo grants are only allowed in explicit testing mode")
    app = FastAPI(title="SmartCampus M04 local pilot", docs_url=None, redoc_url=None)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost", "[::1]"] + (["testserver"] if testing else []))
    store = RepairStore(db_path)
    bookings = BookingStore(store, clock=booking_clock)
    auth = None if grants is not None else AuthStore(store, auth_settings or load_auth_settings())
    learning = LearningStore(store, auth.settings, clock=learning_clock) if auth is not None else None
    academic = AcademicStore(store, auth.settings, clock=learning_clock) if auth is not None else None
    profiles = ProfileStore(store) if auth is not None else None
    if auth is not None:
        initialize_home_demo_assignments(learning, auth.settings)
        auth.grant_academic_permissions()
    assessments = AssessmentStore(store, settings=auth.settings, clock=assessment_clock or learning_clock,
                                  grading_provider=grading_provider) if auth is not None else None
    parser = repair_parser if repair_parser is not None else RepairParser(CompatibleProvider.from_env())
    administration = AdministrationStore(store) if auth is not None else None
    read_ai = ReadAI(parser, provider=entry_provider)
    unified = UnifiedQueries(store, bookings, learning, administration, assessments=assessments) if auth is not None else None
    sessions: dict[str, tuple[dict, float]] = {}
    attempts: dict[str, tuple[int, float]] = {}
    lock = threading.Lock()
    password_slots = threading.BoundedSemaphore(2)

    @app.middleware("http")
    async def local_write_boundary(request: Request, call_next):
        if auth is not None and auth.settings.environment == "production" and request.url.path.startswith("/api/") and request.url.scheme != "https":
            return JSONResponse({"detail": "账户服务要求 HTTPS"}, status_code=403)
        if request.url.path.startswith("/api/") and request.method not in {"GET", "HEAD", "OPTIONS"}:
            origin = request.headers.get("origin")
            if (origin and origin != str(request.base_url).rstrip("/")) or request.headers.get("sec-fetch-site") == "cross-site":
                return JSONResponse({"detail": "拒绝跨源写入"}, status_code=403)
            if request.headers.get("content-type", "").split(";")[0] != "application/json":
                return JSONResponse({"detail": "请使用 JSON 请求"}, status_code=415)
            if request.url.path == '/api/profile/avatar':
                # Bound the actual stream before JSON decoding, not just its header.
                parts, total = [], 0
                async for part in request.stream():
                    total += len(part)
                    if total > 3*1024*1024:
                        return JSONResponse({"detail":"图片请求超过容量限制"}, status_code=413)
                    parts.append(part)
                request._body = b''.join(parts)
            if auth is not None:
                if request.url.path in {"/api/auth/login", "/api/auth/register"}:
                    # Login-CSRF: non-simple header + JSON + strict origin, no CORS enabled.
                    if request.headers.get("x-smartcampus-client") != "web":
                        return JSONResponse({"detail": "登录请求来源无效"}, status_code=403)
                else:
                    token = request.cookies.get(AUTH_COOKIE, "")
                    try:
                        auth.current(token)
                    except HTTPException as error:
                        return JSONResponse({"detail": error.detail}, status_code=error.status_code)
                    supplied = request.headers.get("x-csrf-token", "")
                    if len(supplied) != 64 or not supplied.isascii() or not secrets.compare_digest(supplied, csrf_token(token)):
                        return JSONResponse({"detail": "会话校验失败，请刷新页面后重试"}, status_code=403)
        response = await call_next(request)
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        return response

    @app.exception_handler(RequestValidationError)
    async def safe_validation(request, error):
        if request.url.path in {"/api/auth/login", "/api/auth/register", "/api/profile", "/api/profile/avatar", "/api/unify/matches"}:
            return JSONResponse({"detail": "注册信息格式无效，请检查账号、密码、确认密码、姓名、性别、班级及可选联系资料" if request.url.path.endswith('register') else "请求信息格式不正确，请核对填写内容"}, status_code=422)
        return await request_validation_exception_handler(request, error)

    @app.exception_handler(sqlite3.OperationalError)
    async def database_unavailable(request, error):
        return JSONResponse({"detail": "数据存储暂不可用；请保留原请求标识重试"}, status_code=503)

    def actor(request: Request) -> dict:
        if auth is not None:
            identity = auth.current(request.cookies.get(AUTH_COOKIE, ""))
            return {**identity, "permissions": profiles.permissions(identity["account_id"]),
                    "profile": profiles.get(identity)}
        token = request.cookies.get(COOKIE, "")
        with lock:
            identity = sessions.get(token)
            if identity and identity[1] > time.monotonic():
                return identity[0].copy()
            sessions.pop(token, None)
        raise HTTPException(401, "请使用本次启动的演示码建立会话")

    def student(identity: dict = Depends(actor)) -> dict:
        if identity["role"] != "student":
            raise HTTPException(403, "仅学生账户可创建报修")
        return identity

    def staff(identity: dict = Depends(actor)) -> dict:
        if identity["role"] != "staff":
            raise HTTPException(403, "仅工作人员账户可处理工单")
        return identity

    @app.post("/api/demo/session")
    def login(data: DemoLogin, request: Request, response: Response):
        now, client = time.monotonic(), request.client.host if request.client else "local"
        with lock:
            count, started = attempts.get(client, (0, now))
            if now - started > 60:
                count, started = 0, now
            if count >= 20:
                raise HTTPException(429, "演示码尝试过多，请稍后重试")
            identity = next((value for code, value in grants.items() if secrets.compare_digest(code.encode("utf-8"), data.code.encode("utf-8"))), None)
            if identity is None:
                attempts[client] = (count + 1, started)
                raise HTTPException(401, "演示码无效")
            # Rotate the cookie and invalidate the previous session when switching roles.
            sessions.pop(request.cookies.get(COOKIE, ""), None)
            for key in [key for key, value in sessions.items() if value[1] <= now]:
                sessions.pop(key, None)
            token = secrets.token_urlsafe(32)
            sessions[token] = (identity.copy(), now + 7200)
        response.set_cookie(COOKIE, token, httponly=True, samesite="strict", path="/api", max_age=7200)
        return identity

    @app.get("/api/demo/session")
    def current(identity: dict = Depends(actor)):
        return identity

    @app.post("/api/demo/logout")
    def logout(request: Request, response: Response):
        with lock:
            sessions.pop(request.cookies.get(COOKIE, ""), None)
        response.delete_cookie(COOKIE, path="/api")
        return {"ok": True}

    if auth is not None:
        # Remove grant routes completely from the formal app; never a hidden alternative login.
        app.router.routes[:] = [r for r in app.router.routes if not getattr(r, "path", "").startswith("/api/demo/")]

        @app.post("/api/auth/login")
        def account_login(data: LoginBody, request: Request, response: Response):
            now, client = time.monotonic(), request.client.host if request.client else "local"
            with lock:
                for key in [key for key, value in attempts.items() if now - value[1] > 60]:
                    attempts.pop(key, None)
                count, started = attempts.get(client, (0, now))
                if count >= 20 or len(attempts) >= 10000:
                    raise HTTPException(429, "登录尝试过多，请稍后重试")
                attempts[client] = (count + 1, started)
            if not password_slots.acquire(blocking=False):
                raise HTTPException(429, "登录服务繁忙，请稍后重试")
            try:
                identity, token = auth.login(data.username, data.password.get_secret_value(), request.cookies.get(AUTH_COOKIE, ""))
            finally:
                password_slots.release()
            response.set_cookie(AUTH_COOKIE, token, httponly=True, samesite="strict", path="/",
                                secure=auth.settings.environment == "production", max_age=auth.settings.session_hours*3600)
            return {**identity, "permissions": profiles.permissions(identity["account_id"]),
                    "profile": profiles.get(identity), "csrf_token": csrf_token(token)}

        @app.get('/api/registration/classes')
        def registration_classes():
            return {"classes": academic.list_classes()}

        @app.get('/api/avatars')
        def avatars():
            return avatar_catalog()

        @app.post('/api/auth/register')
        def register_account(data: RegistrationBody | HistoricalRegistrationReplay, request: Request, response: Response):
            now, client = time.monotonic(), 'register:' + (request.client.host if request.client else 'local')
            with lock:
                for key in [key for key, value in attempts.items() if now-value[1]>60]:
                    attempts.pop(key, None)
                count, started = attempts.get(client, (0, now))
                if count >= 20 or len(attempts) >= 10000:
                    raise HTTPException(429, "注册尝试过多，请稍后重试")
                attempts[client] = (count+1, started)
            if not password_slots.acquire(blocking=False):
                raise HTTPException(429, "注册服务繁忙，请稍后用原信息重试")
            try:
                profile, created = profiles.register(data)
            finally:
                password_slots.release()
            response.status_code = 201 if created else 200
            return profile

        @app.get('/api/profile')
        def profile(identity: dict = Depends(actor)):
            return profiles.get(identity)

        @app.post('/api/profile')
        @app.patch('/api/profile')
        def profile_edit(data: ProfilePatch, identity: dict = Depends(actor)):
            return profiles.patch(data, identity)

        @app.post('/api/profile/avatar')
        def profile_avatar(data: AvatarUpload, identity: dict = Depends(actor)):
            return profiles.upload(data, identity)

        @app.get('/api/profile/avatar/{avatar_id}')
        def own_avatar(avatar_id: str, identity: dict = Depends(actor)):
            return FileResponse(profiles.avatar_path(avatar_id, identity), media_type='image/png', headers={"Cache-Control":"no-store"})

        @app.get('/api/academic/admin')
        def academic_admin(identity: dict = Depends(actor)):
            return academic.admin_snapshot(identity)

        @app.post('/api/academic/admin/{resource}')
        def academic_edit(resource: str, data: dict, identity: dict = Depends(actor)):
            return academic.save(resource, data, identity)

        @app.get("/api/auth/session")
        def account_current(request: Request, identity: dict = Depends(actor)):
            return {**identity, "csrf_token": csrf_token(request.cookies.get(AUTH_COOKIE, ""))}

        @app.post("/api/auth/logout")
        def account_logout(request: Request, response: Response, identity: dict = Depends(actor)):
            auth.logout(request.cookies.get(AUTH_COOKIE, ""))
            response.delete_cookie(AUTH_COOKIE, path="/", httponly=True, samesite="strict",
                                   secure=auth.settings.environment == "production")
            return {"ok": True}

        @app.get("/")
        @app.get("/index.html")
        def frontend():
            # Formal backend mode is server-owned; deleting URL flags cannot expose Mock controls.
            html = (Path(__file__).resolve().parents[1] / "dist/index.html").read_text(encoding="utf-8")
            return HTMLResponse(html.replace("</head>", '<meta name="smartcampus-backend" content="auth"></head>'), headers={"Cache-Control":"no-store"})

    @app.post("/api/repairs")
    def create(data: RepairCreate, response: Response, identity: dict = Depends(student)):
        record, created = store.create(data, identity)
        response.status_code = 201 if created else 200
        return record

    @app.get("/api/repairs")
    def list_repairs(identity: dict = Depends(actor)):
        return store.list(identity)

    @app.get("/api/repairs/{repair_id}")
    def detail(repair_id: str, identity: dict = Depends(actor)):
        return store.get(repair_id, identity)

    @app.post("/api/repairs/{repair_id}/transitions")
    def transition(repair_id: str, data: Transition, identity: dict = Depends(staff)):
        return store.transition(repair_id, data, identity)

    if auth is not None:
        # New reservations require unified accounts, never legacy grant-test sessions.
        def booking_student(identity: dict = Depends(actor)) -> dict:
            if identity["role"] != "student":
                raise HTTPException(403, "仅学生账户可管理自己的预约")
            return identity

        @app.get("/api/booking-resources")
        def booking_resources(identity: dict = Depends(actor)):
            return [resource.copy() for resource in RESOURCES]

        @app.get("/api/booking-resources/{resource_id}/slots")
        def booking_slots(resource_id: str, date: str | None = None, identity: dict = Depends(actor)):
            return bookings.slots(resource_id, date)

        @app.post("/api/bookings")
        def create_booking(data: BookingCreate, response: Response, identity: dict = Depends(booking_student)):
            record, created = bookings.create(data, identity["id"])
            response.status_code = 201 if created else 200
            return record

        @app.get("/api/bookings")
        def list_bookings(identity: dict = Depends(booking_student)):
            return bookings.list(identity["id"])

        @app.get("/api/bookings/{booking_id}")
        def booking_detail(booking_id: str, identity: dict = Depends(booking_student)):
            return bookings.get(booking_id, identity["id"])

        @app.post("/api/bookings/{booking_id}/cancel")
        def cancel_booking(booking_id: str, data: BookingCancel, identity: dict = Depends(booking_student)):
            return bookings.cancel(booking_id, identity["id"])

        def learning_student(identity: dict = Depends(actor)) -> dict:
            if identity["role"] != "student":
                raise HTTPException(403, "仅学生账户可查看或提交学习信息")
            return identity

        @app.get("/api/learning/courses")
        def learning_courses(identity: dict = Depends(learning_student)):
            return learning.list_courses(identity["account_id"])

        @app.get("/api/learning/courses/{course_id}")
        def learning_course(course_id: str, identity: dict = Depends(learning_student)):
            return learning.get_course(course_id, identity["account_id"])

        @app.get("/api/learning/assignments")
        def learning_assignments(identity: dict = Depends(learning_student)):
            return learning.list_assignments(identity["account_id"])

        @app.get("/api/learning/assignments/{assignment_id}")
        def learning_assignment(assignment_id: str, identity: dict = Depends(learning_student)):
            return learning.get_assignment(assignment_id, identity["account_id"])

        @app.post("/api/learning/assignments/{assignment_id}/submissions")
        def learning_submit(assignment_id: str, data: SubmissionCreate, response: Response,
                            identity: dict = Depends(learning_student)):
            receipt, created = learning.submit(assignment_id, data, identity["account_id"])
            response.status_code = 201 if created else 200
            return receipt

        @app.get("/api/learning/assignments/{assignment_id}/submission")
        def learning_submission(assignment_id: str, identity: dict = Depends(learning_student)):
            return learning.get_submission(assignment_id, identity["account_id"])

        @app.get("/api/learning/schedule")
        def learning_schedule(scope: str | None = None, start_date: str | None = None,
                              end_date: str | None = None, day_part: str | None = None,
                              course_id: str | None = None, minute_of_day: int | None = None,
                              identity: dict = Depends(learning_student)):
            if scope is not None:
                return learning.schedule_scope(identity["account_id"],scope=scope,start_date=start_date,
                    end_date=end_date,day_part=day_part,course_id=course_id,minute_of_day=minute_of_day)
            return learning.schedule(identity["account_id"])

    if auth is not None:
        @app.post('/api/administration/precheck')
        def administration_precheck(data: AdministrationFields, identity: dict = Depends(learning_student)):
            return administration.precheck(data)

        @app.post('/api/administration/applications')
        def administration_create(data: ApplicationCreate, response: Response, identity: dict = Depends(learning_student)):
            record, created = administration.create(data, identity)
            response.status_code = 201 if created else 200
            return record

        @app.get('/api/administration/applications')
        def administration_list(identity: dict = Depends(actor)):
            return administration.list(identity)

        @app.get('/api/administration/applications/{application_id}')
        def administration_detail(application_id: str, identity: dict = Depends(actor)):
            return administration.get(application_id, identity)

        @app.post('/api/administration/applications/{application_id}/resubmissions')
        def administration_resubmit(application_id: str, data: ApplicationResubmission, response: Response,
                                   identity: dict = Depends(learning_student)):
            record, created = administration.resubmit(application_id, data, identity)
            response.status_code = 201 if created else 200
            return record

        @app.post('/api/administration/applications/{application_id}/reviews')
        def administration_review(application_id: str, data: ApplicationReview, identity: dict = Depends(staff)):
            return administration.review(application_id, data, identity)

        @app.post('/api/administration/matches')
        async def administration_match(data: MatchRequest, identity: dict = Depends(learning_student)):
            return await match_material(data, read_ai, identity['id'])

        @app.post('/api/unify/matches')
        async def unify_match(data: HomeRequest, identity: dict = Depends(learning_student)):
            quiz_plan = assessment_plan(data, assessments, identity)
            if quiz_plan is not None:
                return quiz_plan
            return await build_home_plan(data, read_ai, identity, unified)

        @app.get('/api/unify/summary')
        def unify_summary(identity: dict = Depends(learning_student)):
            return unified.summary(identity)

        register_assessment_routes(app, assessments, learning_student, actor_dep=actor)

    @app.get("/api/{unknown:path}")
    def unknown_api(unknown: str):
        raise HTTPException(404, "未知试点接口")

    @app.post("/api/repair-parses")
    async def parse_repair(data: ParseRequest, identity: dict = Depends(student)):
        result = await parser.parse(data, identity["id"])
        contacts, uncertain = contact_fields(data.text)
        return {**result, 'contact_fields': contacts, 'contact_uncertain': uncertain}

    app.mount("/", StaticFiles(directory=Path(__file__).resolve().parents[1] / "dist", html=True), name="frontend")
    return app
