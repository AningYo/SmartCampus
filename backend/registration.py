"""Student-only anonymous registration input, with secret-safe validation."""
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, SecretStr, field_validator, model_validator


class RegistrationBody(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, hide_input_in_errors=True)
    username: str = Field(min_length=3, max_length=40, pattern=r"^[A-Za-z][A-Za-z0-9_-]+$")
    password: SecretStr = Field(min_length=12, max_length=128, repr=False)
    password_confirm: SecretStr = Field(min_length=12, max_length=128, repr=False)
    name: str = Field(min_length=1, max_length=40)
    gender: Literal["male", "female", "undisclosed"]
    class_id: str = Field(min_length=1, max_length=100)
    request_id: str = Field(min_length=16, max_length=100, pattern=r"^[A-Za-z0-9_-]+$")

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
