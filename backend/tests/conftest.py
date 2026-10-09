"""All automated backend tests isolate local secrets and accidental AI network calls."""
import pytest
from backend import repair_ai_config
from backend.repair_ai import CompatibleProvider


@pytest.fixture(autouse=True)
def isolated_ai_configuration(monkeypatch,tmp_path):
    monkeypatch.setattr(repair_ai_config,"DEFAULT_CONFIG_PATH",tmp_path/"absent-config.yml")
    for name in [*repair_ai_config.ENV_FIELDS.values(),"SMARTCAMPUS_AI_API_KEY","DEEPSEEK_API_KEY"]:
        monkeypatch.delenv(name,raising=False)
    original=CompatibleProvider.extract
    async def offline_only(self,text):
        if self.transport is None and self.key.get_secret_value():
            pytest.fail("Automated tests must not call a real AI provider")
        return await original(self,text)
    monkeypatch.setattr(CompatibleProvider,"extract",offline_only)
