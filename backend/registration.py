"""Student-only anonymous registration input, with secret-safe validation."""
import re
import unicodedata
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, SecretStr, field_validator, model_validator


def normalize_contact(field, value):
    """Optional contacts never fall back to mock defaults; errors do not echo input."""
    if value is None:
        return None
    if not isinstance(value, str):
        raise ValueError("联系资料须为文字或空值")
    value = value.strip()
    if not value:
        return None
    if any(unicodedata.category(char) in {"Cc", "Cf", "Cs"} for char in value):
        raise ValueError("联系资料不能包含控制字符")
    if field == "phone" and not re.fullmatch(r"1[0-9]{10}", value):
        raise ValueError("电话须为大陆 11 位手机号码")
    if field == "email":
        local, separator, domain = value.partition("@")
        if (not separator or len(local) > 64 or local.startswith(".") or local.endswith(".")
                or ".." in local or not re.fullmatch(r"[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+", local)
                or not re.fullmatch(r"(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}", domain)):
            raise ValueError("请填写有效的邮箱地址")
    if field == "dorm" and (any(char in "<>" for char in value)
                             or re.search(r"教室|教学楼|办公室|实验室|图书馆", value)):
        raise ValueError("寝室资料仅用于寝室地点，请填写可显示的寝室信息")
    return value


class RegistrationBody(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, hide_input_in_errors=True)
    username: str = Field(min_length=3, max_length=40, pattern=r"^[A-Za-z][A-Za-z0-9_-]+$")
    password: SecretStr = Field(min_length=12, max_length=128, repr=False)
    password_confirm: SecretStr = Field(min_length=12, max_length=128, repr=False)
    name: str = Field(min_length=1, max_length=40)
    gender: Literal["male", "female"]
    class_id: str = Field(min_length=1, max_length=100)
    request_id: str = Field(min_length=16, max_length=100, pattern=r"^[A-Za-z0-9_-]+$")
    phone: str | None = Field(default=None, max_length=11, repr=False)
    email: str | None = Field(default=None, max_length=254, repr=False)
    dorm: str | None = Field(default=None, max_length=60, repr=False)

    @field_validator("phone", "email", "dorm", mode="before")
    @classmethod
    def optional_contacts(cls, value, info):
        return normalize_contact(info.field_name, value)

    @field_validator("username")
    @classmethod
    def normalize_username(cls, value):
        return value.lower()

    @field_validator("name")
    @classmethod
    def clean_name(cls, value):
        value = value.strip()
        if not value or any(ord(char) < 32 for char in value):
            raise ValueError("姓名须为 1–40 个可显示字符")
        return value

    @model_validator(mode="after")
    def confirmed_password(self):
        if self.password.get_secret_value() != self.password_confirm.get_secret_value():
            raise ValueError("两次密码不一致")
        return self


class HistoricalRegistrationReplay(RegistrationBody):
    """Read an exact completed legacy request; never create a new legacy profile."""
    gender: Literal["undisclosed"]
