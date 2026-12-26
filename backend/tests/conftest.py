import os

import pytest


# Test modules import LiteLLM during collection, before fixtures run.
os.environ.setdefault("LITELLM_LOCAL_MODEL_COST_MAP", "True")


@pytest.fixture(autouse=True)
def local_model_cost_map(monkeypatch):
    monkeypatch.setenv("LITELLM_LOCAL_MODEL_COST_MAP", "True")


@pytest.fixture(autouse=True)
def synthetic_provider_keys(monkeypatch):
    from config import PROVIDER_KEY_NAMES, settings

    for provider, field in PROVIDER_KEY_NAMES.items():
        value = "fake-key-for-tests-0123456789" if provider == "gemini" else ""
        monkeypatch.setenv(field.upper(), value)
        monkeypatch.setattr(settings, field, value)
