"""Synthetic configuration tests only; never read a user's local credentials."""
import asyncio
import subprocess
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend import repair_ai_config
from backend.app import create_app
from backend.repair_ai import CompatibleProvider, ParseFailure, UnavailableProvider
from backend.repair_ai_config import LocalConfigError, load_ai_settings

UNIT_KEY = "unit-secret-never-a-real-credential"


def write_config(path, text):
    path.write_text(text,encoding="utf-8")
    return path


def test_local_yaml_defaults_and_environment_priority(tmp_path):
    path=write_config(tmp_path/"config.yml",f'ai:\n  api_key: "{UNIT_KEY}"\n  model: local-model\n  timeout: 7\n  max_tokens: 512\n')
    config=load_ai_settings(path,{})
    assert config.provider=="deepseek" and config.base_url=="https://api.deepseek.com"
    assert config.model=="local-model" and config.timeout==7 and config.max_tokens==512
    assert UNIT_KEY not in repr(config) and UNIT_KEY not in config.model_dump_json()
    config=load_ai_settings(path,{"SMARTCAMPUS_AI_MODEL":"env-model","SMARTCAMPUS_AI_TIMEOUT":"12","SMARTCAMPUS_AI_MAX_TOKENS":"700","DEEPSEEK_API_KEY":"unit-env-key","SMARTCAMPUS_AI_API_KEY":"unit-priority-key"})
    assert config.model=="env-model" and config.timeout==12 and config.max_tokens==700
    assert config.api_key.get_secret_value()=="unit-priority-key"


def test_empty_environment_key_disables_yaml_key(tmp_path):
    path=write_config(tmp_path/"config.yml",f'ai: {{api_key: "{UNIT_KEY}"}}')
    with pytest.raises(LocalConfigError) as caught:
        load_ai_settings(path,{"SMARTCAMPUS_AI_API_KEY":"","DEEPSEEK_API_KEY":"unit-nonempty"})
    assert caught.value.code=="ai_key_missing"


@pytest.mark.parametrize('tokens',[2048,4096])
def test_private_config_path_override_and_bounded_output_tokens(tmp_path,tokens):
    path=write_config(tmp_path/'private-ai.yml',f'ai: {{api_key: "{UNIT_KEY}", max_tokens: {tokens}}}')
    settings=load_ai_settings(environ={'SMARTCAMPUS_AI_CONFIG':str(path)})
    assert settings.max_tokens==tokens and settings.api_key.get_secret_value()==UNIT_KEY


def test_absent_yaml_with_env_only_and_without_key(tmp_path):
    absent=tmp_path/"missing.yml"
    with pytest.raises(LocalConfigError) as caught: load_ai_settings(absent,{})
    assert caught.value.code=="ai_config_missing"
    config=load_ai_settings(absent,{"DEEPSEEK_API_KEY":UNIT_KEY})
    assert config.model=="deepseek-flash" and config.api_key.get_secret_value()==UNIT_KEY


@pytest.mark.parametrize("yaml_text,code",[
    ("ai: {}","ai_key_missing"),('ai: {api_key: ""}',"ai_key_missing"),
    ("ai:\n  api_key: null","ai_config_invalid"),
    ("ai:\n  api_key: 123","ai_config_invalid"),
    ("ai: [","ai_config_yaml_invalid"),
    ("","ai_config_shape"),("- ai","ai_config_shape"),
    ('ai: {api_key: unit, api_key: duplicate}',"ai_config_yaml_invalid"),
    ('ai: {api_key: unit, unexpected: true}',"ai_config_shape"),
    ('AI: {api_key: unit}',"ai_config_shape"),
    ('ai: {api_key: unit, provider: on}',"ai_config_invalid"),
    ('ai: {api_key: unit, timeout: 0}',"ai_config_invalid"),
    ('ai: {api_key: unit, max_tokens: 4097}',"ai_config_invalid"),
    ('ai: {api_key: unit, max_tokens: true}',"ai_config_invalid"),
    ('ai: &source {api_key: unit}\ncopy: *source',"ai_config_yaml_invalid"),
    ('ai: !!python/object/apply:builtins.print [unit]',"ai_config_yaml_invalid"),
    ('ai: {}\n---\nai: {}',"ai_config_yaml_invalid"),
])
def test_bad_configuration_has_only_sanitized_errors(tmp_path,yaml_text,code):
    path=write_config(tmp_path/"config.yml",yaml_text+f'\n# {UNIT_KEY}\n')
    with pytest.raises(LocalConfigError) as caught: load_ai_settings(path,{})
    assert caught.value.code==code
    assert UNIT_KEY not in str(caught.value)+repr(caught.value)+caught.value.message


def test_existing_yaml_error_is_not_silently_ignored_with_environment_key(tmp_path):
    path=write_config(tmp_path/"config.yml","ai: [")
    with pytest.raises(LocalConfigError) as caught: load_ai_settings(path,{"DEEPSEEK_API_KEY":UNIT_KEY})
    assert caught.value.code=="ai_config_yaml_invalid"


def test_bad_yaml_value_can_be_overridden_by_valid_env_field(tmp_path):
    path=write_config(tmp_path/"config.yml",f'ai: {{api_key: "{UNIT_KEY}", max_tokens: invalid}}')
    assert load_ai_settings(path,{"SMARTCAMPUS_AI_MAX_TOKENS":"700"}).max_tokens==700


@pytest.mark.parametrize("name,value",[("SMARTCAMPUS_AI_TIMEOUT","nan"),("SMARTCAMPUS_AI_TIMEOUT","100"),("SMARTCAMPUS_AI_MAX_TOKENS","bad"),("SMARTCAMPUS_AI_MODEL",False)])
def test_environment_validation_never_echoes_values(tmp_path,name,value):
    with pytest.raises(LocalConfigError) as caught: load_ai_settings(tmp_path/"absent.yml",{"DEEPSEEK_API_KEY":UNIT_KEY,name:value})
    assert UNIT_KEY not in caught.value.message


def test_file_read_errors_bom_oversize_and_secret_header_guard(tmp_path,monkeypatch):
    path=write_config(tmp_path/"config.yml",f'\ufeffai: {{api_key: "{UNIT_KEY}"}}')
    assert load_ai_settings(path,{}).api_key.get_secret_value()==UNIT_KEY
    path.write_bytes(b'x'*16385)
    with pytest.raises(LocalConfigError) as caught: load_ai_settings(path,{})
    assert caught.value.code=="ai_config_yaml_invalid"
    write_config(path,'ai: {api_key: "unit\\nheader"}')
    with pytest.raises(LocalConfigError) as caught: load_ai_settings(path,{})
    assert caught.value.code=="ai_config_invalid"
    def deny(*args,**kwargs): raise PermissionError("sensitive OS error")
    monkeypatch.setattr(Path,"open",deny)
    with pytest.raises(LocalConfigError) as caught: load_ai_settings(path,{})
    assert caught.value.code=="ai_config_read" and "sensitive" not in caught.value.message


def test_load_is_relative_to_backend_not_current_directory(tmp_path,monkeypatch):
    expected=tmp_path/"backend"/"config.local.yml"; expected.parent.mkdir()
    write_config(expected,f'ai: {{api_key: "{UNIT_KEY}"}}')
    monkeypatch.setattr(repair_ai_config,"DEFAULT_CONFIG_PATH",expected)
    elsewhere=tmp_path/"elsewhere";elsewhere.mkdir();monkeypatch.chdir(elsewhere)
    assert CompatibleProvider.from_env().key.get_secret_value()==UNIT_KEY


def test_bad_optional_ai_configuration_preserves_manual_api_without_leaks(tmp_path,monkeypatch,capsys,caplog):
    config=write_config(tmp_path/"config.yml",f'ai:\n  api_key: "{UNIT_KEY}"\n  model: [broken\n')
    monkeypatch.setattr(repair_ai_config,"DEFAULT_CONFIG_PATH",config)
    adapter=CompatibleProvider.from_env()
    assert isinstance(adapter,UnavailableProvider)
    with pytest.raises(ParseFailure) as caught: asyncio.run(adapter.extract("寝室空调不制冷了"))
    assert caught.value.code=="ai_config_yaml_invalid"
    grants={"unit-student":{"id":"s1","role":"student"}}
    with TestClient(create_app(tmp_path/"manual.sqlite3",grants,testing=True)) as client:
        assert client.post("/api/demo/session",json={"code":"unit-student"}).status_code==200
        response=client.post("/api/repair-parses",json={"text":"寝室空调不制冷了","request_version":0})
        assert response.status_code==503 and response.headers["X-Repair-Parse-Error"]=="ai_config_yaml_invalid"
        assert UNIT_KEY not in response.text
        assert client.post("/api/repairs",json=dict(request_id="yaml-manual-01",device="空调",description="空调不制冷了",location="南湖 3 栋 512",phone="13800138000")).status_code==201
    output=capsys.readouterr()
    assert UNIT_KEY not in output.out+output.err+caplog.text


def test_example_is_key_free_and_local_file_is_git_ignored():
    root=Path(__file__).resolve().parents[2]
    config=load_ai_settings(root/"backend/config.example.yml",{"DEEPSEEK_API_KEY":UNIT_KEY})
    assert config.model=="deepseek-flash"
    check=subprocess.run(["git","check-ignore","--quiet","backend/config.local.yml"],cwd=root)
    assert check.returncode==0
