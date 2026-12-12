"""Local-only AI settings; never expose YAML/parser/validation input in errors."""
import os
from pathlib import Path
from typing import Literal, Mapping

import yaml
from pydantic import BaseModel, ConfigDict, Field, SecretStr, ValidationError, field_validator

DEFAULT_CONFIG_PATH = Path(__file__).resolve().parent / "config.local.yml"
ENV_FIELDS = {
    "provider":"SMARTCAMPUS_AI_PROVIDER", "base_url":"SMARTCAMPUS_AI_BASE_URL",
    "model":"SMARTCAMPUS_AI_MODEL", "timeout":"SMARTCAMPUS_AI_TIMEOUT",
    "max_tokens":"SMARTCAMPUS_AI_MAX_TOKENS",
}


class LocalConfigError(Exception):
    def __init__(self, code: str, message: str):
        self.code, self.message = code, message
        super().__init__(code)


class AISettings(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, hide_input_in_errors=True)
    provider: Literal["deepseek","openai_compatible"] = "deepseek"
    base_url: str = "https://api.deepseek.com"
    model: str = "deepseek-flash"
    api_key: SecretStr = Field(default_factory=lambda:SecretStr(""), repr=False)
    timeout: float = Field(default=15, ge=1, le=30)
    max_tokens: int = Field(default=700, ge=128, le=4096)

    @field_validator("api_key")
    @classmethod
    def safe_header(cls, value: SecretStr):
        secret = value.get_secret_value()
        if len(secret)>512 or "\r" in secret or "\n" in secret: raise ValueError("Invalid credential format")
        return SecretStr(secret.strip())


class LocalSafeLoader(yaml.SafeLoader):
    """SafeLoader only; reject aliases and duplicate keys instead of guessing."""
    def compose_node(self, parent, index):
        if self.check_event(yaml.AliasEvent): raise yaml.YAMLError("YAML aliases are unsupported")
        return super().compose_node(parent,index)

    def construct_mapping(self, node, deep=False):
        seen = set()
        for key_node, _ in node.value:
            key = self.construct_object(key_node,deep=deep)
            if not isinstance(key,str) or key in seen: raise yaml.YAMLError("Invalid or duplicate mapping key")
            seen.add(key)
        return super().construct_mapping(node,deep=deep)


def read_local_config(path: Path) -> tuple[dict, bool]:
    document = {}; exists = False
    try:
        with path.open("rb") as stream: content = stream.read(16385)
        exists = True
    except FileNotFoundError: pass
    except OSError:
        raise LocalConfigError("ai_config_read", "本地 AI 配置无法读取；请检查文件权限，普通表单仍可用。") from None
    if exists:
        try:
            if len(content)>16384: raise yaml.YAMLError("oversized config")
            document = yaml.load(content.decode("utf-8-sig"),Loader=LocalSafeLoader)
        except (yaml.YAMLError,UnicodeError,RecursionError):
            raise LocalConfigError("ai_config_yaml_invalid", "本地 AI YAML 格式无效；请检查配置格式，普通表单仍可用。") from None
        if not isinstance(document,dict) or not document or set(document)-{"ai","auth"} or ("ai" in document and not isinstance(document["ai"],dict)):
            raise LocalConfigError("ai_config_shape", "本地 AI 配置须包含 ai 对象；请参照 config.example.yml，普通表单仍可用。")
    return document, exists


def load_ai_settings(path: Path | None = None, environ: Mapping[str,str] | None = None) -> AISettings:
    env = os.environ if environ is None else environ
    path = (Path(env['SMARTCAMPUS_AI_CONFIG']).expanduser() if env.get('SMARTCAMPUS_AI_CONFIG') else DEFAULT_CONFIG_PATH) if path is None else Path(path)
    document, exists = read_local_config(path)
    local = document.get("ai", {}).copy()
    if "ai" in document:
        if set(local)-set(AISettings.model_fields):
            raise LocalConfigError("ai_config_shape", "本地 AI 配置包含未知字段；请参照模板，普通表单仍可用。")
    # Presence, not truthiness: an explicitly empty env key disables the YAML key.
    merged = local
    for field, name in ENV_FIELDS.items():
        if name in env:
            value = env[name]
            try:
                if field=="timeout": value=float(value)
                elif field=="max_tokens": value=int(value)
            except (ValueError,TypeError,OverflowError):
                raise LocalConfigError("ai_config_invalid", "AI 环境配置参数无效；请检查格式与范围，普通表单仍可用。") from None
            merged[field]=value
    for name in ("SMARTCAMPUS_AI_API_KEY","DEEPSEEK_API_KEY"):
        if name in env:
            merged["api_key"]=env[name]; break
    try: settings=AISettings.model_validate(merged)
    except ValidationError:
        raise LocalConfigError("ai_config_invalid", "AI 配置字段类型或范围无效；请检查服务端配置，普通表单仍可用。") from None
    if not settings.api_key.get_secret_value():
        if not exists and "SMARTCAMPUS_AI_API_KEY" not in env and "DEEPSEEK_API_KEY" not in env:
            raise LocalConfigError("ai_config_missing", "未找到本地 AI 配置或环境密钥；请配置 config.local.yml，普通表单仍可用。")
        raise LocalConfigError("ai_key_missing", "AI API Key 缺失或为空；请检查本地配置及环境覆盖，普通表单仍可用。")
    return settings
