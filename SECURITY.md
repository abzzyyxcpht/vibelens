# Security Policy

## Intentionally vulnerable fixtures

`src/samples/**` contains deliberately vulnerable multi-file demo projects used to validate 码镜 VibeLens's AST parsing, rule engine, blast-radius calculation and TRAE contract pipeline. They include hardcoded placeholder credentials, XSS sinks, `eval`, permissive `postMessage` targets and deployment misconfiguration.

- These files are **not production code** and must never be deployed.
- Every credential is a non-functional placeholder: `sample-not-real`, JWTs signed with `vibelens-fixture-signature-not-valid`, and `sk-proj-sample-fixture-*`.
- `npm run audit:samples` asserts the expected findings; removing the vulnerabilities would break the product's validation baseline.
- The application, server handler and tests do not contain real secrets. `DEEP_AUDIT_API_KEY` is read from server-side environment variables only and is never bundled into the frontend.

## Network boundaries

- User source code is parsed in the browser and is never uploaded.
- Public repository import reads GitHub on request. Supply-chain checks send package coordinates to OSV.dev, deps.dev and the npm Registry. The optional endpoint probe contacts the selected endpoint when explicitly run.
- GitHub ingestion accepts only `https` and the official `api.github.com` / `raw.githubusercontent.com` hosts; repository names and refs are validated before any request.
- The optional semantic audit proxy is same-origin and reads its key from the server environment. A user-initiated audit forwards project and path names, topology counts, call types and rule locations to the configured model provider. Source text, excerpts, literals and free-text rule details stay on the client. Model recommendations are identified separately and excluded from baseline health snapshots.

## Reporting

If you believe a real secret was committed, open a private security advisory or contact the maintainer. Do not open a public issue containing the value.
