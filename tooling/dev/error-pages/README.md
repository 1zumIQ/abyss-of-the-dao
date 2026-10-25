# Error page fixture

Run from the repository root:

```sh
pnpm preview:error-pages
```

Open `http://127.0.0.1:4389`. Override the port with
`DAOYUAN_ERROR_FIXTURE_PORT` when necessary. Restart the command after changing
source files; this fixture compiles once at startup.

The overview shows 46 scenarios: 13 Wiki cases and 33 Workshop cases, including
each app's root error document. It includes every distinct `global-error.tsx`,
`error.tsx` and `not-found.tsx` presentation plus representative search,
authentication, data, Registry and partial-refresh failures. Routes that share
the same not-found component share one example.

Select a case in the sidebar or use **Inspect** for a full-size view. Controls
switch interface language, theme and a 390px phone viewport. **Open page** opens
the isolated case directly. URL parameters preserve the selected case and
controls.

Each app's tooling entry imports its actual components and typed translations;
the launcher compiles its production styles separately. Views show isolated
error content without mounting unrelated application headers or live providers.
Fixture state supplies errors and inert authentication. Retry and navigation
actions stay local, diagnostic copying works, and reporting uses a sample ID.
Route errors report through one module per app (Wiki's
`@daoyuan/wiki-observability/client/route-failure` and Workshop's
`@daoyuan/workshop-observability/route-failure-reporting`), which the fixture replaces with a typed stub that
emulates a reporting deployment: diagnostics show the upload switch, and turning it on sends nothing
and reports a simulated outcome. Add
`upload=failed` (or, for Workshop, `upload=recorded`) to a case URL to preview
the other outcomes. The preview requires no backend credentials or application
servers.
