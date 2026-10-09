from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class StrictBody(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, str_strip_whitespace=True)


class RepairCreate(StrictBody):
    request_id: str = Field(min_length=8, max_length=80, pattern=r"^[A-Za-z0-9_-]+$")
    device: Literal["空调", "照明", "水电", "网络", "其他"]
    location: str = Field(min_length=1, max_length=60)
    description: str = Field(min_length=4, max_length=500)
    phone: str = Field(pattern=r"^1[0-9]{10}$")

    @field_validator("location")
    @classmethod
    def dorm_only(cls, value: str) -> str:
        import re

        if re.search(r"教室|实验室|办公室|图书馆|教学楼|食堂|体育馆|校外", value):
            raise ValueError("目前仅支持寝室设施报修")
        if not re.fullmatch(r"(?:[\u4e00-\u9fff]+\s*)?[0-9]+\s*栋\s*[0-9]{3,4}(?:室|寝室)?", value):
            raise ValueError("请填写寝室楼栋及房间号，如南湖 3 栋 512")
        return value


class Transition(StrictBody):
    expected_status: Literal["pending", "working", "done"]
    status: Literal["working", "done"]
    note: str = Field(min_length=1, max_length=500)


class DemoLogin(StrictBody):
    code: str = Field(min_length=1, max_length=100)
