/**
 * UTF-8 byte budget of a README Markdown preview rendered by `SafeReadme`: the
 * public release preview and Review's submission preview. Public previews of
 * published releases have used 64 KiB since launch; less would cut them.
 */
export const MAX_README_PREVIEW_BYTES = 64 * 1024;
/**
 * Node budget of the parsed tree of untrusted Markdown that `SafeMarkdown`
 * renders; README previews are cut at whole blocks within it.
 */
export const MAX_SAFE_MARKDOWN_AST_NODES = 2_000;
