"""Bounded private avatar decoding; uploads never become executable public files."""
import base64
import binascii
from io import BytesIO
from pathlib import Path
from uuid import uuid4

from fastapi import HTTPException
from PIL import Image, ImageOps, UnidentifiedImageError
from pydantic import BaseModel, ConfigDict, Field

PERSONAL_PRESETS = {
    "student-villager": "村民", "student-villager-bachelor": "学士村民",
    "student-villager-master": "硕士村民", "student-villager-doctor": "博士村民",
    "student-steve": "冒险者", "student-steve-glasses": "眼镜冒险者",
    "student-slime": "史莱姆", "student-parrot": "蓝白鹦鹉", "student-goblin-v2": "哥布林",
}
CLASS_PRESETS = {"class-rocket": "火箭", "class-circuit": "电路", "class-campus": "校园", "class-book": "书本"}
DEFAULT_AVATAR = "student-villager"
MAX_BYTES = 2 * 1024 * 1024


def avatar_catalog():
    def entries(presets):
        return [{"id": key, "name": name, "url": f"/assets/avatars/{key}.png"} for key, name in presets.items()]
    return {"personal": entries(PERSONAL_PRESETS), "classes": entries(CLASS_PRESETS)}


class Crop(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, hide_input_in_errors=True)
    x: float = Field(ge=0, le=1)
    y: float = Field(ge=0, le=1)
    size: float = Field(gt=0, le=1)


class AvatarUpload(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, hide_input_in_errors=True)
    expected_version: int = Field(ge=1)
    content_base64: str = Field(min_length=4, max_length=((MAX_BYTES+2)//3)*4, repr=False)
    crop: Crop | None = None


def decode_avatar(data: AvatarUpload) -> tuple[bytes, bytes]:
    try:
        raw = base64.b64decode(data.content_base64, validate=True)
        if len(raw) > MAX_BYTES:
            raise ValueError("size")
        with Image.open(BytesIO(raw)) as source:
            if source.format not in {"PNG", "JPEG", "WEBP"}:
                raise ValueError("format")
            if max(source.size) > 4096 or source.width*source.height > 16_000_000:
                raise ValueError("dimensions")
            if getattr(source, "is_animated", False):
                raise ValueError("animated")
            source.load()
            image = ImageOps.exif_transpose(source).convert("RGBA")
        width, height = image.size
        if data.crop:
            side = round(min(width, height) * data.crop.size)
            left, top = round(width*data.crop.x), round(height*data.crop.y)
            if side < 1 or left+side > width or top+side > height:
                raise ValueError("crop")
        else:
            side = min(width, height)
            left, top = (width-side)//2, (height-side)//2
        image = image.crop((left, top, left+side, top+side)).resize((512,512), Image.Resampling.LANCZOS)
        background = Image.new("RGB", image.size, "#f3f0e4")
        background.paste(image, mask=image.getchannel("A"))
        output = BytesIO()
        background.save(output, "PNG", optimize=True)
        return raw, output.getvalue()
    except (ValueError, binascii.Error, OSError, UnidentifiedImageError, Image.DecompressionBombError):
        raise HTTPException(422, "头像须为完整 PNG、JPEG 或 WebP 图片，最多 2MiB、4096 边长及 1600 万像素；裁切区域须在原图内。") from None


def save_avatar(root: Path, original: bytes, derived: bytes) -> tuple[str, Path, Path]:
    root.mkdir(parents=True, exist_ok=True)
    identifier = uuid4().hex
    original_path, derived_path = root / (identifier+".original"), root / (identifier+".png")
    original_created, derived_created = False, False
    try:
        with original_path.open("xb") as file:
            original_created = True
            file.write(original)
        with derived_path.open("xb") as file:
            derived_created = True
            file.write(derived)
    except Exception:
        if original_created:
            original_path.unlink(missing_ok=True)
        if derived_created:
            derived_path.unlink(missing_ok=True)
        raise
    return identifier, original_path, derived_path
