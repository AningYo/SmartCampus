"""Local-only bootstrap settings; no secrets in validation errors or repr."""
import os
from pathlib import Path
from typing import Literal, Mapping

from pydantic import BaseModel, ConfigDict, Field, SecretStr, ValidationError, model_validator

from .repair_ai_config import DEFAULT_CONFIG_PATH, LocalConfigError, read_local_config


class DevelopmentAccount(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, hide_input_in_errors=True)
    username: str = Field(pattern=r"^[a-z][a-z0-9_-]{2,39}$")
    display_name: str = Field(min_length=1, max_length=40)
    role: Literal["student", "staff"]
    password: SecretStr = Field(repr=False)
    permissions: list[Literal['academic_admin', 'resource_admin', 'repair_staff', 'material_staff', 'account_admin']] = Field(default_factory=list, max_length=5)
    legacy_student_id: str | None = Field(default=None, pattern=r"^[A-Za-z0-9_-]{1,80}$")

    @model_validator(mode="after")
    def valid_bootstrap(self):
        if self.role != "student" and self.legacy_student_id is not None:
            raise ValueError("Legacy ownership is only for students")
        if self.permissions and self.role != 'staff':
            raise ValueError('Work capabilities are only for explicitly configured staff')
        if len(self.permissions) != len(set(self.permissions)):
            raise ValueError('Duplicate work capabilities')
        return self


class AuthSettings(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, hide_input_in_errors=True)
    environment: Literal["local", "production"] = "local"
    bootstrap_development_accounts: bool = False
    session_hours: int = Field(default=8, ge=1, le=72)
    accounts: list[DevelopmentAccount] = Field(default_factory=list, repr=False, max_length=10)
    academic_admin_usernames: list[str] = Field(default_factory=list, max_length=10)

    @model_validator(mode="after")
    def explicit_local_init(self):
        if self.academic_admin_usernames:
            if self.environment != "local" or not self.bootstrap_development_accounts:
                raise ValueError("Academic permissions require explicit local bootstrap")
            if any(name not in {a.username for a in self.accounts} for name in self.academic_admin_usernames):
                raise ValueError("Academic administrator must be an explicitly configured account")
        if self.bootstrap_development_accounts:
            if self.environment != "local" or not self.accounts:
                raise ValueError("Bootstrap requires explicit local mode and accounts")
            if len({a.username for a in self.accounts}) != len(self.accounts):
                raise ValueError("Duplicate usernames")
            for account in self.accounts:
                if not 12 <= len(account.password.get_secret_value()) <= 128:
                    raise ValueError("Bootstrap password must have 12–128 characters")
        return self


def load_auth_settings(path: Path | None = None, environ: Mapping[str, str] | None = None) -> AuthSettings:
    env = os.environ if environ is None else environ
    try:
        document, _ = read_local_config(DEFAULT_CONFIG_PATH if path is None else Path(path))
    except LocalConfigError:
        raise LocalConfigError("auth_config_read", "本地 YAML 无法读取或格式无效；请检查文件权限及配置格式。") from None
    local = document.get("auth", {})
    if not isinstance(local, dict):
        raise LocalConfigError("auth_config_invalid", "账户配置格式无效；请检查 auth 对象。")
    merged = local.copy()
    for field, name in (("environment", "SMARTCAMPUS_AUTH_ENVIRONMENT"),
                        ("session_hours", "SMARTCAMPUS_AUTH_SESSION_HOURS"),
                        ("bootstrap_development_accounts", "SMARTCAMPUS_AUTH_BOOTSTRAP")):
        if name not in env:
            continue
        value = env[name]
        try:
            if field == "session_hours":
                value = int(value)
            elif field == "bootstrap_development_accounts":
                if value not in {"true", "false"}:
                    raise ValueError()
                value = value == "true"
        except (TypeError, ValueError):
            raise LocalConfigError("auth_config_invalid", "账户环境配置参数无效。") from None
        merged[field] = value
    try:
        return AuthSettings.model_validate(merged)
    except ValidationError:
        raise LocalConfigError("auth_config_invalid", "账户配置字段无效；初始化只允许显式本地模式，密码须为 12–128 字。") from None
