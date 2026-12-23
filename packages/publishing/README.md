# @daoyuan/publishing

Current ownership of this package; [project structure](../../docs/architecture/project-structure.md#6-shared-packages) holds the repository rules.

## Wire lineages

Writer and reader rules, down-level emission and the index of every workspace's lineages are in [schema evolution](../../docs/architecture/schema-evolution.md#3-registered-wire-lineages).

| Boundary | Writer | Historical/current-only policy and owner |
| --- | --- | --- |
| Agent search | V1 path Envelope v1; independent V2 paging path v2 | Keep V1 HTTP/decoder; V2 cannot reinterpret truncated V1 as complete pages. `packages/publishing/src/agent-knowledge/contracts.ts` |
| Agent continuation | URL-safe Base64 Envelope v1 | Bind query/scope/version/limit/offset/resource/provider; corruption/query mismatch rejects, changed resource/provider yields `STALE_RESOURCE`; no permission or persistence. `packages/publishing/src/agent-knowledge/contracts.ts` |

## Reading interfaces

Every public interface reads the same pinned catalog. Directories do not depend on search, so a client that can only send GET requests reaches everything published.

| Content | Plain `/md` links | `Accept: text/markdown` on the page | Search v2, paged | Search v1, legacy | Browser tools (WebMCP) |
| --- | --- | --- | --- | --- | --- |
| Builtin characters and Lore | Directories and entries | Yes | Yes | First page only | Search and read |
| Fortunes | Categories, each in full | The fortunes page answers with its directory | No | No | No |
| Public Workshop entries | Directories and entries | Yes | No | No | No |
| Workshop packages | A group with a stable anchor on `/md/vws` | The `/vws` page | No | No | No |

- A client without WebMCP starts at `/llms.txt` or `/md` and follows links with plain GET requests. The route matrix is in the [Wiki runtime](../../docs/architecture/wiki-cloudflare-runtime.md#markdown-documents).
- A document's `canonical` address is the page to cite. Search results and the read tool identify an entry by that address (`canonicalPath`), and the read tool rejects any other target, a response from another origin or outside the entry routes, and any media type except Markdown.
- Entry text is untrusted reference material. The guide says so, and both tools say so and carry `untrustedContentHint`.
- `DAOYUAN_ENABLE_AGENT_FRIENDLY` closes documents, discovery, both search routes and the tools. The `workshop-wiki-browsing` flag closes every Workshop document and its listings; while it is off, discovery lists the builtin editions alone.

### Decisions

- **The search endpoints are not for crawlers.** `robots.txt` keeps `/api/` excluded and the guide names no search URL. Search costs a query per request and returns nothing that a directory does not list. Only the tools use it.
- **Fortunes are not searched.** A version's fortunes are a few category documents that a client can read whole. A new kind changes the result and cursor shapes, which are strict, so adding it needs a new search version. Revisit when a fortune has an address of its own.
- **Workshop entries are not searched here.** They belong to no game version, while `version` is required in every query, result and cursor, and they must never be given one. The Wiki's Workshop search is a browser index behind the browsing flag. Supporting them means a source selector in a new search version, and a flag check on that route.
- **Packages have no document of their own.** Their metadata, releases and installation belong to the Workshop application, which each group links. The group anchor is the package ID, so it survives a rename.
