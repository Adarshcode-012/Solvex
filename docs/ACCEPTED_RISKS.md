# Accepted security risks

## Local audit notes

The local Git exclude for `SOLVEX_AUDIT.md` keeps private working notes out of release commits. The tracked-file audit still rejects this path.

## ChromaDB 1.5.9 advisories

The earlier `pip-audit` report listed no fix version for these advisories. Recheck before release. SolveX uses
`chromadb.PersistentClient` in-process in `backend/memory/brain.py`; it does not
start or connect to a Chroma server. The affected HTTP API and server-side RBAC
paths are therefore not reachable in the current deployment. Keep Chroma
in-process, run one application worker, and do not expose Chroma to the network.

| Advisory | Applies here | Reason and mitigation |
| --- | --- | --- |
| CVE-2026-45829 (GHSA-f4j7-r4q5-qw2c; PYSEC-2026-311) | No, for the current deployment | The issue requires an unauthenticated request to Chroma's collection HTTP endpoint with `trust_remote_code=true`. SolveX uses an in-process `PersistentClient` and does not expose that endpoint. Keep Chroma in-process, use one worker, and do not expose it to the network. |
| CVE-2026-45830 (GHSA-2wm9-hf6c-p5cr; PYSEC-2026-3813) | No, for the current deployment | The issue requires authenticated access to Chroma's multi-tenant HTTP API. SolveX does not run a Chroma server or use its multi-tenant API. Keep Chroma in-process, use one worker, and do not expose it to the network. |
| CVE-2026-45831 (GHSA-xph7-9rjv-w5fr; PYSEC-2026-3815) | No, for the current deployment | The issue is in Chroma's `SimpleRBACAuthorizationProvider`; SolveX does not configure that server-side authorization provider. Keep Chroma in-process, use one worker, and do not expose it to the network. |
| CVE-2026-45833 (GHSA-36p7-vc44-83pf; PYSEC-2026-3814) | No, for the current deployment | The issue requires authenticated collection updates through Chroma's HTTP API and `UPDATE_COLLECTION` permission. SolveX uses local in-process collections and does not expose that API. Keep Chroma in-process, use one worker, and do not expose it to the network. |

## Pillow 13.0.0

[CVE-2026-137940](https://www.cve.org/CVERecord?id=CVE-2026-137940) concerns integer division and modulo in Pillow ImageMath. The installed-environment audit on 2026-12-23 listed no fixed version. The upload handler in `backend/main.py` checks PNG, JPEG and WebP and does not perform ImageMath operations. This exception covers only that use. Review it before adding image transformations or formats and remove it when a patched release is available.

## orjson 3.13.0 review, 2026-12-23

The installed-environment audit listed no fix for the four findings below. The configured Python package index reported 3.13.0 as the latest release. ChromaDB, langgraph-sdk and LangSmith require orjson. These exceptions cover the current use only. Indirect exposure through dependencies remains possible.

- [PYSEC-2026-4403](https://osv.dev/vulnerability/PYSEC-2026-4403) concerns object key reuse during decoding. Keep request parsing and authorization on the standard Python JSON path. SolveX does not deploy LiteLLM proxy endpoints.
- [PYSEC-2026-4404](https://osv.dev/vulnerability/PYSEC-2026-4404) concerns serialization of strings followed by numbers. The application uses standard JSON for job snapshots and does not select orjson for responses. Keep tracing and external callbacks disabled to limit indirect serialization of submitted content.
- [PYSEC-2026-4405](https://osv.dev/vulnerability/PYSEC-2026-4405) concerns decoding released memoryviews. The application does not supply these views to the decoder. Reassess before adding zero-copy input parsing.
- [PYSEC-2026-4406](https://osv.dev/vulnerability/PYSEC-2026-4406) concerns serialization of nested arrays. The application does not directly dump arrays with orjson. Keep the public memory backend on JSON and tracing off. Review nested payloads before enabling new exporters.

Recheck advisories on every dependency update. Remove exceptions when fixes are available. The dependency audit reads the identifiers in this file as explicit exceptions.
