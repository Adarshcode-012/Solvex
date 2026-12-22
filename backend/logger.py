
import structlog
import logging
import re
from credentials import current
from config import settings

logging.basicConfig(
    level=getattr(logging, settings.log_level.upper(), logging.INFO),
    format="%(message)s",
)

_SECRET = re.compile(r"(?i)(?:sk-|AIza|bearer\s+)[a-z0-9._~+/=-]{6,}")


def redact(text):
    credentials = current.get()
    if credentials:
        for key in credentials.secrets:
            if key:
                text = text.replace(key, "[redacted]")
    return _SECRET.sub("[redacted]", text)


def scrub_event(_, __, event):
    return {key: redact(str(value)) if not isinstance(value, (bool, float, int)) else value
            for key, value in event.items()}


class CredentialFilter(logging.Filter):
    def filter(self, record):
        if record.name == "uvicorn.access" and isinstance(record.args, tuple):
            # AccessFormatter unpacks the original five positional arguments.
            record.args = tuple(redact(arg) if isinstance(arg, str) else arg for arg in record.args)
        else:
            record.msg = redact(record.getMessage())
            record.args = ()
        record.exc_info = record.exc_text = record.stack_info = None
        return True


credential_filter = CredentialFilter()
for name in ("", "uvicorn", "uvicorn.access", "LiteLLM", "LiteLLM Proxy", "LiteLLM Router",
             "httpx", "httpcore", "openai", "anthropic"):
    logger = logging.getLogger(name)
    logger.addFilter(credential_filter)
    for handler in logger.handlers:
        handler.addFilter(credential_filter)
    if settings.byok_mode and name and not name.startswith("uvicorn"):
        logger.setLevel(logging.WARNING)


structlog.configure(
    processors=[
        scrub_event,
        structlog.processors.add_log_level,
        structlog.processors.TimeStamper(fmt="%H:%M:%S"),
        structlog.dev.ConsoleRenderer(exception_formatter=structlog.dev.plain_traceback),
    ],
    wrapper_class=structlog.make_filtering_bound_logger(
        getattr(logging, settings.log_level.upper(), logging.INFO)
    ),
    context_class=dict,
    logger_factory=structlog.PrintLoggerFactory(),
)

log = structlog.get_logger("solvex")
