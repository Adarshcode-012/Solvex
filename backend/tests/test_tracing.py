import os
from pathlib import Path
import subprocess
import sys

import pytest


@pytest.mark.parametrize("opt_in", [None, "false", "1", "true"])
def test_tracing_requires_explicit_opt_in(tmp_path, opt_in):
    # Run startup in isolation so neither the developer's dotenv file nor
    # a cached LangSmith setting can determine this test's result.
    source = Path(__file__).resolve().parents[1] / "config.py"
    (tmp_path / "config.py").write_bytes(source.read_bytes())
    env = {
        k: v for k, v in os.environ.items()
        if k.upper() in {"PATH", "SYSTEMROOT", "TEMP", "TMP", "WINDIR"}
    }
    env.update(APP_ENV="test", LANGSMITH_TRACING="true", LANGCHAIN_TRACING_V2="true",
               LANGSMITH_TRACING_V2="true", LANGCHAIN_TRACING="true")
    if opt_in is not None:
        env["ALLOW_TRACING"] = opt_in
    probe = """
import os
import config
from langsmith.utils import tracing_is_enabled
for name in ("LANGSMITH_TRACING", "LANGCHAIN_TRACING_V2",
             "LANGSMITH_TRACING_V2", "LANGCHAIN_TRACING"):
    print(os.environ[name])
print(str(tracing_is_enabled()).lower())
"""
    result = subprocess.run(
        [sys.executable, "-c", probe], cwd=tmp_path, env=env,
        capture_output=True, text=True, check=True,
    )
    expected = "true" if opt_in == "true" else "false"
    assert result.stdout.splitlines() == [expected] * 5
