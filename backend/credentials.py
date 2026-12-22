from contextvars import ContextVar
from dataclasses import dataclass

from fastapi import HTTPException, Request

ALIASES = {"gemini": ("gemini",), "anthropic": ("claude",), "openai": ("gpt4o", "gpt4o_mini")}
KEY_HEADERS = {name: f"X-LLM-{name}-Key" for name in ALIASES}
GEMINI_FLASH = "gemini-3.8-flash"


@dataclass(frozen=True, repr=False)
class Credentials:
    provider: str
    key: str
    judge: str | None
    model: str | None = None
    additional: tuple[tuple[str, str], ...] = ()

    @property
    def keys(self) -> dict[str, str]:
        return {self.provider: self.key, **dict(self.additional)}

    @property
    def secrets(self) -> tuple[str, ...]:
        values = list(self.keys.values())
        if self.judge:
            values.append(self.judge)
        return tuple(sorted(values, key=len, reverse=True))


current: ContextVar[Credentials | None] = ContextVar("credentials", default=None)


async def generation_credentials(request: Request):
    from config import settings

    if not settings.byok_mode:
        yield
        return

    headers = request.headers
    provider = headers.get("X-LLM-Provider")
    model = headers.get("X-LLM-Model")
    key = headers.get("X-LLM-Key")
    judge = headers.get("X-Judge0-Key")
    if not key or not provider:
        raise HTTPException(401, "Choose a provider and enter your API key.")
    if provider not in ALIASES or any(
        len(headers.getlist(name)) > 1 for name in (
            "X-LLM-Key", "X-LLM-Provider", "X-LLM-Model", "X-Judge0-Key", *KEY_HEADERS.values()
        )
    ):
        raise HTTPException(422, "Invalid provider or duplicate credential headers.")
    additional = {p: headers[h] for p, h in KEY_HEADERS.items() if h in headers}
    if provider in additional:
        raise HTTPException(422, "Duplicate provider credentials.")
    if model is not None and (model != GEMINI_FLASH or (provider != "gemini" and "gemini" not in additional)):
        raise HTTPException(422, "Unsupported model for this provider.")
    for value in (key, judge, *additional.values()):
        if value is not None and not (
            8 <= len(value) <= 512 and value.isascii() and value.isprintable() and " " not in value
        ):
            raise HTTPException(422, "Invalid API key format.")
    token = current.set(Credentials(provider, key, judge, model, tuple(additional.items())))
    try:
        yield
    finally:
        current.reset(token)


def judge_key(settings):
    if settings.byok_mode:
        credentials = current.get()
        return credentials.judge if credentials else None
    return settings.judge0_api_key
