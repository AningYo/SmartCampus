"""Explicit public host allowlist; the app remains bound to a trusted local proxy."""
import os
import re
from pydantic import BaseModel, ConfigDict, Field, field_validator


class DeploymentSettings(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    allowed_hosts: list[str] = Field(default_factory=list, max_length=8)

    @field_validator('allowed_hosts')
    @classmethod
    def explicit_hosts(cls, hosts):
        for host in hosts:
            if '*' in host or not re.fullmatch(r'[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?', host):
                raise ValueError('Explicit domain names are required; wildcard hosts are forbidden')
        return list(dict.fromkeys(hosts))

    @classmethod
    def from_env(cls):
        hosts = [part.strip().lower() for part in os.environ.get('SMARTCAMPUS_ALLOWED_HOSTS', '').split(',') if part.strip()]
        return cls(allowed_hosts=hosts)
