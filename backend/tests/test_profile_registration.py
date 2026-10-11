import base64
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
import secrets
from pathlib import Path

import pytest
from fastapi import HTTPException
from PIL import Image
from pydantic import ValidationError

from backend.auth import AuthStore, password_matches
from backend.auth_config import AuthSettings
from backend.avatar import AvatarUpload, avatar_catalog, decode_avatar
from backend.profile import ProfilePatch, ProfileStore
from backend.registration import RegistrationBody
from backend.store import RepairStore


@pytest.fixture
def domain(tmp_path):
    store = RepairStore(tmp_path / "profile.sqlite3")
    AuthStore(store, AuthSettings())
    with store.connection() as db:
        db.execute("CREATE TABLE academic_classes(id TEXT PRIMARY KEY,name TEXT,active INTEGER,avatar_id TEXT,tutorial_group INTEGER)")
        db.execute("INSERT INTO academic_classes VALUES ('class-one','演示一班',1,'class-book',2)")
    return ProfileStore(store, tmp_path / "private-uploads")


def request(**changes):
    password = secrets.token_urlsafe(20)
    return RegistrationBody.model_validate(dict(username="studentone",password=password,password_confirm=password,
         name=" 新同学 ",gender="undisclosed",class_id="class-one",request_id="registration-request-001",**changes))


def actor(profile):
    return {"account_id":profile["account_id"],"role":"student","id":profile["account_id"]}


def image_body(version=1, width=40, height=30):
    buffer = BytesIO()
    Image.new("RGB",(width,height),"green").save(buffer,"PNG")
    return AvatarUpload(expected_version=version,content_base64=base64.b64encode(buffer.getvalue()).decode())


def test_registration_atomic_replay_concurrent_and_student_only(domain):
    data = request()
    with ThreadPoolExecutor(max_workers=2) as executor:
        results = list(executor.map(lambda _:domain.register(data),range(2)))
    assert sum(created for _,created in results)==1
    profile=results[0][0]
    assert profile["role"]=="student" and profile["class_id"]=="class-one"
    assert profile["name"]=="新同学" and profile["student_number"].startswith("DEMO-")
    assert profile["class_avatar"]=={"type":"preset","preset_id":"class-book","url":"/assets/avatars/class-book.png"}
    assert profile["class_active"] is True and profile["class_group"]==2
    with domain.store.connection() as db:
        assert db.execute("SELECT COUNT(*) FROM auth_accounts").fetchone()[0]==1
        saved=db.execute("SELECT password_hash FROM auth_accounts").fetchone()[0]
        assert password_matches(data.password.get_secret_value(),saved)
        assert data.password.get_secret_value() not in domain.store.path.read_bytes().decode(errors="ignore")
    for changes in ({"name":"其他"},{"password":"changed-secret-123","password_confirm":"changed-secret-123"}):
        with pytest.raises(HTTPException) as conflict:
            domain.register(RegistrationBody.model_validate({**data.model_dump(),**changes}))
        assert conflict.value.status_code==409
    with pytest.raises(ValidationError):
        RegistrationBody.model_validate({**data.model_dump(),"role":"staff"})
    with pytest.raises(HTTPException):
        domain.register(RegistrationBody.model_validate({**data.model_dump(),"request_id":"new-registration-key"}))


def test_invalid_class_no_partial_account_and_backfill_persistence(domain):
    data=request()
    with pytest.raises(HTTPException):
        domain.register(RegistrationBody.model_validate({**data.model_dump(),"class_id":"missing"}))
    with domain.store.connection() as db:
        assert db.execute("SELECT COUNT(*) FROM auth_accounts").fetchone()[0]==0
    profile,_=domain.register(data)
    domain.patch(ProfilePatch(expected_version=1,name="修改后",gender="female"),actor(profile))
    restarted=ProfileStore(domain.store,domain.upload_root)
    result=restarted.get(actor(profile))
    assert result["student_number"]==profile["student_number"] and result["name"]=="修改后"
    assert result["class_avatar"]==profile["class_avatar"]
    with pytest.raises(HTTPException) as error:
        domain.patch(ProfilePatch(expected_version=1,name="过期"),actor(profile))
    assert error.value.status_code==409
    for field in ("role","class_id","student_number","account_id"):
        with pytest.raises(ValidationError):
            ProfilePatch.model_validate({"expected_version":2,field:"forged"})


def test_upload_private_original_crop_and_restore(domain):
    profile,_=domain.register(request())
    original=domain.get(actor(profile))
    updated=domain.upload(image_body(),actor(profile))
    identifier=updated["avatar"]["url"].split("/")[-1]
    path=domain.avatar_path(identifier,actor(profile))
    assert Image.open(path).size==(512,512)
    assert (domain.upload_root/(identifier+".original")).is_file()
    assert updated["version"]==2
    second,_=domain.register(RegistrationBody.model_validate({**request().model_dump(),"username":"studenttwo","request_id":"registration-request-002"}))
    with pytest.raises(HTTPException) as error:
        domain.avatar_path(identifier,actor(second))
    assert error.value.status_code==404
    restored=domain.patch(ProfilePatch(expected_version=2,avatar_preset="student-parrot"),actor(profile))
    assert restored["avatar"]["type"]=="preset" and restored["avatar"]["preset_id"]=="student-parrot"
    assert path.is_file() # Original and previous upload retained, not destructively removed.
    assert original["avatar"]["type"]=="preset"


def test_upload_rejects_fake_svg_oversize_dimensions_crop(domain):
    for content in (b"<svg></svg>",b"not-an-image"):
        with pytest.raises(HTTPException) as error:
            decode_avatar(AvatarUpload(expected_version=1,content_base64=base64.b64encode(content).decode()))
        assert error.value.status_code==422
    with pytest.raises(HTTPException):
        decode_avatar(image_body(width=4097,height=1))
    with pytest.raises(ValidationError):
        AvatarUpload(expected_version=1,content_base64="A"*2_800_000)
    bad=image_body()
    with pytest.raises(HTTPException):
        decode_avatar(AvatarUpload.model_validate({**bad.model_dump(),"crop":{"x":0.9,"y":0.9,"size":1.0}}))
    assert len(avatar_catalog()["personal"])==9 and len(avatar_catalog()["classes"])==4


def test_registration_same_username_distinct_requests_never_duplicate(domain):
    data=request()
    another=RegistrationBody.model_validate({**data.model_dump(),"request_id":"registration-second-key"})
    def attempt(item):
        try:
            return domain.register(item)[1]
        except HTTPException as error:
            return error.status_code
    with ThreadPoolExecutor(max_workers=2) as executor:
        results=list(executor.map(attempt,[data,another]))
    assert results.count(True)==1 and results.count(409)==1
    with domain.store.connection() as db:
        for table in ("auth_accounts","account_profiles","registration_requests"):
            assert db.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]==1


def test_original_backfill_never_changes_credentials_owner_or_profile(domain):
    data=request()
    profile,_=domain.register(data)
    with domain.store.connection() as db:
        before=dict(db.execute("SELECT * FROM auth_accounts").fetchone())
    domain.patch(ProfilePatch(expected_version=1,name="新名称",avatar_preset="student-parrot"),actor(profile))
    ProfileStore(domain.store,domain.upload_root).backfill()
    with domain.store.connection() as db:
        after=dict(db.execute("SELECT * FROM auth_accounts").fetchone())
    assert after["password_hash"]==before["password_hash"] and after["repair_owner_id"]==before["repair_owner_id"]
    assert domain.get(actor(profile))["avatar"]["preset_id"]=="student-parrot"
    # The stored original registration password permits original-request recovery,
    # independently of subsequent profile edits.
    assert domain.register(data)[1] is False


def test_preprofile_legacy_student_migrates_without_altering_account_or_session(domain):
    from backend.auth import password_hash
    password=secrets.token_urlsafe(20)
    with domain.store.transaction() as db:
        db.execute("INSERT INTO auth_accounts VALUES (?,?,?,?,?,?,?)",("legacy-account","legacyuser","原同学","student",password_hash(password),"old-repair-owner",123))
        db.execute("INSERT INTO auth_sessions VALUES (?,?,?)",("old-token-hash","legacy-account",9999999999))
        before=dict(db.execute("SELECT * FROM auth_accounts WHERE id='legacy-account'").fetchone())
    migrated=ProfileStore(domain.store,domain.upload_root)
    result=migrated.get({"account_id":"legacy-account"})
    assert result["class_id"] is None and result["student_number"].startswith("DEMO-")
    assert result["class_avatar"] is None and result["class_active"] is None
    with domain.store.connection() as db:
        assert dict(db.execute("SELECT * FROM auth_accounts WHERE id='legacy-account'").fetchone())==before
        assert db.execute("SELECT account_id FROM auth_sessions WHERE token_digest='old-token-hash'").fetchone()[0]=="legacy-account"
    assert ProfileStore(domain.store,domain.upload_root).get({"account_id":"legacy-account"})["student_number"]==result["student_number"]


def test_upload_version_conflict_cannot_leave_new_file_or_metadata(domain):
    profile,_=domain.register(request())
    domain.patch(ProfilePatch(expected_version=1,name="更新姓名"),actor(profile))
    with pytest.raises(HTTPException) as error:
        domain.upload(image_body(version=1),actor(profile))
    assert error.value.status_code==409
    assert not domain.upload_root.exists()
    for malicious_id in ("../secret", "a"*32, "A"*32):
        with pytest.raises(HTTPException) as inaccessible:
            domain.avatar_path(malicious_id,actor(profile))
        assert inaccessible.value.status_code==404


def test_preset_original_bytes_dimensions_and_manifest():
    import hashlib
    import json
    assets=Path(__file__).resolve().parents[2]/"dist/assets/avatars"
    manifest=json.loads((assets/"manifest.json").read_text(encoding="utf-8"))
    assert manifest["version"]=="avatars-original-v1"
    assert len(manifest["assets"])==13
    for entry in [*avatar_catalog()["personal"],*avatar_catalog()["classes"]]:
        identifier=entry["id"]
        target=assets/(identifier+".png")
        assert Image.open(target).size==(1254,1254)
        recorded=manifest["assets"][identifier]
        assert recorded["source_file"]==identifier+".png"
        assert recorded["original_size"]==[1254,1254]
        # The approved source digest is committed; the private planning directory
        # is only needed for the independent source comparison, never for CI.
        assert recorded["sha256"]==recorded["source_sha256"]==hashlib.sha256(target.read_bytes()).hexdigest()


def test_avatar_filename_collision_never_deletes_existing_files(tmp_path,monkeypatch):
    from backend import avatar
    identifier="f"*32
    class FixedID:
        hex=identifier
    monkeypatch.setattr(avatar,"uuid4",lambda:FixedID())
    original=tmp_path/(identifier+".original")
    original.write_bytes(b"existing user original")
    with pytest.raises(FileExistsError):
        avatar.save_avatar(tmp_path,b"new",b"new")
    assert original.read_bytes()==b"existing user original"


def test_contacts_register_atomically_replay_and_survive_restart(domain):
    data = request(phone=" 13800138000 ", email=" learner+demo@example.test ", dorm=" 南4-203 ")
    with ThreadPoolExecutor(max_workers=2) as executor:
        results = list(executor.map(lambda _: domain.register(data), range(2)))
    assert sum(created for _, created in results) == 1
    profile = results[0][0]
    assert {field: profile[field] for field in ("phone", "email", "dorm")} == {
        "phone": "13800138000", "email": "learner+demo@example.test", "dorm": "南4-203"}
    restart = ProfileStore(domain.store, domain.upload_root)
    assert restart.get(actor(profile)) == profile
    with pytest.raises(HTTPException) as conflict:
        restart.register(RegistrationBody.model_validate({**data.model_dump(), "phone": "13900139000"}))
    assert conflict.value.status_code == 409
    with domain.store.connection() as db:
        assert db.execute("SELECT COUNT(*) FROM auth_accounts").fetchone()[0] == 1


def test_contacts_omission_clear_and_version_conflict_keep_other_profile_values(domain):
    profile, _ = domain.register(request(phone="13800138000", email="learner@example.test", dorm="南4-203"))
    original_number = profile["student_number"]
    current = domain.patch(ProfilePatch(expected_version=1, name="新姓名", avatar_preset="student-parrot"), actor(profile))
    assert (current["phone"], current["email"], current["dorm"]) == ("13800138000", "learner@example.test", "南4-203")
    with pytest.raises(HTTPException) as conflict:
        domain.patch(ProfilePatch(expected_version=1, phone=None, email="", dorm=""), actor(profile))
    assert conflict.value.status_code == 409
    assert domain.get(actor(profile)) == current
    cleared = domain.patch(ProfilePatch(expected_version=2, phone="  ", email=None), actor(profile))
    assert cleared["phone"] is None and cleared["email"] is None and cleared["dorm"] == "南4-203"
    assert cleared["student_number"] == original_number and cleared["name"] == "新姓名"
    assert cleared["avatar"]["preset_id"] == "student-parrot" and cleared["class_id"] == "class-one"
    assert ProfileStore(domain.store, domain.upload_root).get(actor(profile)) == cleared


@pytest.mark.parametrize("field,value", [("phone", "02345678901"), ("phone", "13800138000\nextra"),
    ("phone", 13800138000), ("email", "student@invalid"), ("email", ".student@example.test"),
    ("email", "student..one@example.test"), ("email", "student@example.test\r\nBcc: other@example.test"),
    ("email", "student@-example.test"), ("dorm", "教学楼A203"), ("dorm", "寝室\x00南4-203"),
    ("dorm", "<script>invalid</script>"), ("dorm", "南\u202e4-203"), ("dorm", "南" * 61)])
def test_invalid_contacts_rejected_without_echoing_private_value(field, value):
    for model, body in ((RegistrationBody, request().model_dump()), (ProfilePatch, {"expected_version": 1})):
        with pytest.raises(ValidationError) as invalid:
            model.model_validate({**body, field: value})
        assert str(value) not in str(invalid.value)


def test_contact_migration_preserves_legacy_rows_and_original_request_digest(domain):
    import hashlib
    import json
    data = request()
    profile, _ = domain.register(data)
    # Build the previous release's table shape in this isolated test database.
    with domain.store.transaction() as db:
        for field in ("phone", "email", "dorm"):
            db.execute(f"ALTER TABLE account_profiles DROP COLUMN {field}")
        old = dict(db.execute("SELECT * FROM account_profiles").fetchone())
        credentials = dict(db.execute("SELECT * FROM auth_accounts").fetchone())
        legacy_payload = data.model_dump(exclude={"password", "password_confirm", "request_id", "phone", "email", "dorm"})
        digest = hashlib.sha256(json.dumps(legacy_payload, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode()).hexdigest()
        db.execute("UPDATE registration_requests SET payload_digest=?", (digest,))
    migrated = ProfileStore(domain.store, domain.upload_root)
    result = migrated.get(actor(profile))
    assert all(result[field] is None for field in ("phone", "email", "dorm"))
    with domain.store.connection() as db:
        saved = dict(db.execute("SELECT * FROM account_profiles").fetchone())
        assert {key: saved[key] for key in old} == old
        assert dict(db.execute("SELECT * FROM auth_accounts").fetchone()) == credentials
    assert migrated.register(data)[1] is False
    changed = migrated.patch(ProfilePatch(expected_version=1, phone="13800138000"), actor(profile))
    migrated.backfill()
    assert ProfileStore(domain.store, domain.upload_root).get(actor(profile)) == changed
